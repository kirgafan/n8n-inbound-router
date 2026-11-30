// Sends the test messages from fixtures/messages.json to the form webhook,
// so the whole pipeline (Claude, Gmail drafts, CRM, Telegram) can be tried
// without writing real emails.
//
//   npm run simulate                         sends all fixtures to http://localhost:5678/webhook/inbound
//   npm run simulate -- --only hot-lead-de   one fixture (by id)
//   npm run simulate -- --fresh              new ids, so already-logged fixtures run again
//   npm run simulate -- --test               editor test URL (/webhook-test/inbound)
//   npm run simulate -- --url <full webhook url> --delay 5000
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/code.mjs';
import { loadEnv } from './lib/env.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] && !args[index + 1].startsWith('--') ? args[index + 1] : fallback;
};
const flag = (name) => args.includes(`--${name}`);

const env = loadEnv();
const url = option('url', `http://localhost:5678/${flag('test') ? 'webhook-test' : 'webhook'}/inbound`);
// 3 s between messages keeps a full run (20 messages in about a minute) well
// inside Google Sheets' 60 reads per minute.
const delay = Number(option('delay', '3000'));
const only = option('only', '');
const suffix = flag('fresh') ? `-${Date.now().toString(36)}` : '';

const fixtures = JSON.parse(readFileSync(join(ROOT, 'fixtures', 'messages.json'), 'utf8')).filter(
  (fixture) => !only || fixture.id === only,
);
if (!fixtures.length) {
  console.error(only ? `No fixture with id "${only}".` : 'fixtures/messages.json is empty.');
  process.exit(1);
}

const headers = { 'content-type': 'application/json' };
if (env.ROUTER_WEBHOOK_TOKEN) headers['x-router-token'] = env.ROUTER_WEBHOOK_TOKEN;

console.log(`Sending to ${url} (${fixtures.length} message${fixtures.length === 1 ? '' : 's'})\n`);
let failed = 0;
for (const [index, fixture] of fixtures.entries()) {
  const payload = {
    id: `fixture-${fixture.id}${suffix}`,
    channel: fixture.channel,
    received_at: new Date().toISOString(), // "now", so the daily digest picks them up
    from_name: fixture.from_name,
    from_email: fixture.from_email,
    to: fixture.to ?? '',
    subject: fixture.subject ?? '',
    text: fixture.text,
    form_id: fixture.form_id ?? '',
    form_name: fixture.form_name ?? '',
    fields: fixture.fields ?? {},
  };
  try {
    const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload) });
    const body = await response.text();
    const ok = response.status >= 200 && response.status < 300;
    if (!ok) failed += 1;
    console.log(`${ok ? '✓' : '✗'} ${String(response.status).padEnd(4)} ${fixture.id.padEnd(34)} ${body.slice(0, 90)}`);
  } catch (error) {
    failed += 1;
    console.log(`✗ ---  ${fixture.id.padEnd(34)} ${error.cause?.code || error.message}`);
  }
  if (index < fixtures.length - 1) await new Promise((resolve) => setTimeout(resolve, delay));
}

// exitCode instead of process.exit(): open fetch sockets still need to close,
// and exiting early trips a libuv assertion on Windows.
if (failed) {
  console.log(`\n${failed} request(s) failed. Is the Intake workflow published (or listening, with --test)?`);
  process.exitCode = 1;
} else {
  console.log('\nDone. Watch the executions in n8n, the Inbox tab, Gmail drafts and Telegram.');
}
