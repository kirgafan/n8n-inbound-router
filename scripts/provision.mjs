// Imports credentials (from .env) and workflows into the n8n container.
//
//   npm run provision               credentials + workflows
//   npm run provision -- --publish  also publishes (activates) the router
//                                   workflows; a running n8n picks that up
//                                   within seconds
//
// Credentials get fixed ids that the workflow JSON already references, so no
// node needs to be wired by hand. Google credentials are only created when
// missing, so re-running never wipes an OAuth sign-in.
import { spawnSync } from 'node:child_process';
import { ROOT } from './lib/code.mjs';
import { loadEnv } from './lib/env.mjs';
import { CREDENTIALS, IDS } from './lib/workflow.mjs';

const publish = process.argv.includes('--publish');
const env = loadEnv();

function compose(args, { input, quiet = false } = {}) {
  const result = spawnSync('docker', ['compose', ...args], { cwd: ROOT, input, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0 && !quiet) {
    process.stderr.write(result.stdout + result.stderr);
    throw new Error(`docker compose ${args.join(' ')} failed (exit ${result.status})`);
  }
  return result;
}

const n8n = (args, options) => compose(['exec', '-T', 'n8n', 'n8n', ...args], options);
const shell = (script, options) => compose(['exec', '-T', 'n8n', 'sh', '-c', script], options);

function ref(key) {
  const [type, { id, name }] = Object.entries(CREDENTIALS[key])[0];
  return { id, name, type };
}

function existingCredentialIds() {
  const exported = shell('n8n export:credentials --all --output=/tmp/router-existing.json >/dev/null 2>&1; cat /tmp/router-existing.json 2>/dev/null; rm -f /tmp/router-existing.json', { quiet: true });
  try {
    return new Set(JSON.parse(exported.stdout || '[]').map((credential) => credential.id));
  } catch {
    return new Set();
  }
}

// 0. Is n8n running?
const running = compose(['ps', '--status', 'running', '-q', 'n8n'], { quiet: true }).stdout.trim();
if (!running) {
  console.error('n8n is not running. Start it first:  docker compose up -d');
  process.exit(1);
}

// 1. Credentials
const existing = existingCredentialIds();
const credentials = [];
const skipped = [];

if (env.ANTHROPIC_API_KEY) {
  credentials.push({ ...ref('anthropic'), data: { apiKey: env.ANTHROPIC_API_KEY, url: 'https://api.anthropic.com' } });
} else skipped.push('Anthropic (ANTHROPIC_API_KEY is empty)');

if (env.TELEGRAM_BOT_TOKEN) {
  credentials.push({ ...ref('telegram'), data: { accessToken: env.TELEGRAM_BOT_TOKEN } });
} else skipped.push('Telegram (TELEGRAM_BOT_TOKEN is empty)');

if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
  for (const key of ['gmail', 'sheets', 'docs']) {
    const credential = ref(key);
    if (existing.has(credential.id)) {
      skipped.push(`${credential.name} (exists, kept so the Google sign-in survives)`);
      continue;
    }
    credentials.push({ ...credential, data: { clientId: env.GOOGLE_CLIENT_ID, clientSecret: env.GOOGLE_CLIENT_SECRET } });
  }
} else skipped.push('Google (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET are empty)');

if (credentials.length) {
  // The file holds secrets in plain text only for the moment of the import.
  shell('umask 077 && cat > /tmp/router-credentials.json', { input: JSON.stringify(credentials) });
  try {
    n8n(['import:credentials', '--input=/tmp/router-credentials.json']);
  } finally {
    shell('rm -f /tmp/router-credentials.json', { quiet: true });
  }
}
for (const credential of credentials) console.log(`✓ credential  ${credential.name}`);
for (const note of skipped) console.log(`- skipped     ${note}`);

// 2. Workflows
n8n(['import:workflow', '--separate', '--input=/workflows']);
console.log('✓ workflows   imported from ./workflows (imported workflows start unpublished)');

// 3. Publish
if (publish) {
  // n8n refuses to publish a workflow whose credentials don't exist, with an
  // error that doesn't say which setting is missing. Check first.
  const available = new Set([...existing, ...credentials.map((credential) => credential.id)]);
  const missing = Object.keys(CREDENTIALS).map(ref).filter((credential) => !available.has(credential.id));
  if (missing.length) {
    console.error('\nNot published: every workflow needs these credentials first:');
    for (const credential of missing) console.error(`  - ${credential.name}`);
    console.error('Fill in ANTHROPIC_API_KEY, TELEGRAM_BOT_TOKEN, GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env');
    console.error('(or create these credentials in n8n by hand), then run: npm run provision -- --publish');
    process.exit(1);
  }
  // Order matters: the error workflow and the sub-workflow must be live
  // before the triggers start handing work to them.
  for (const id of [IDS.errors, IDS.process, IDS.intake, IDS.digest]) {
    n8n(['publish:workflow', `--id=${id}`]);
    console.log(`✓ published   ${id}`);
  }
  console.log('✓ live: n8n applies the published versions within a few seconds');
} else {
  console.log('\nNext: sign in the Google credentials in n8n, run "Inbound Router · Setup (run once)",');
  console.log('put ROUTER_SHEET_ID into .env, then:  docker compose up -d && npm run provision -- --publish');
}
