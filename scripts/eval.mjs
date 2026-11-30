// Measures the triage step against the labelled fixtures. It uses the same
// Code-node JavaScript and prompt that run inside n8n, called straight against
// the API. Each run costs real money (a few cents with the default model).
//
//   npm run eval
//   npm run eval -- --model claude-haiku-5-5 --concurrency 4 --only some-id
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/code.mjs';
import { loadEnv } from './lib/env.mjs';
import { json, runCode } from './lib/run-code.mjs';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index >= 0 && args[index + 1] ? args[index + 1] : fallback;
};

const env = loadEnv();
if (!env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_API_KEY) {
  console.error('Set ANTHROPIC_API_KEY in .env (or the environment) to run the eval.');
  process.exit(1);
}
const apiKey = process.env.ANTHROPIC_API_KEY || env.ANTHROPIC_API_KEY;
const model = option('model', env.CLAUDE_MODEL_CLASSIFY || 'claude-opus-5-5');
const concurrency = Math.max(1, Number(option('concurrency', '4')));
const only = option('only', '');

// USD per million tokens (input, output), used only for the cost estimate.
const PRICES = {
  'claude-opus-5-5': [4, 20],
  'claude-sonnet-5-5': [2, 10],
  'claude-haiku-5-5': [0.1, 0.5],
  'claude-fable-5-2': [8, 40],
};

const brandRows = JSON.parse(readFileSync(join(ROOT, 'config', 'brands.json'), 'utf8')).map((brand) => ({
  ...brand,
  active: true,
  inbound_addresses: brand.inbound_addresses.join(', '),
  form_ids: brand.form_ids.join(', '),
}));
const fixtures = JSON.parse(readFileSync(join(ROOT, 'fixtures', 'messages.json'), 'utf8')).filter(
  (fixture) => !only || fixture.id === only,
);

async function classify(fixture) {
  // The webhook code rejects requests without a token, so the eval brings its own.
  const request = {
    headers: { 'x-router-token': 'eval' },
    query: {},
    body: { ...fixture, id: fixture.id, to: fixture.to ?? '', expected: undefined },
  };
  const [normalized] = json(
    await runCode('intake/normalize-webhook.js', { input: [request], env: { ROUTER_WEBHOOK_TOKEN: 'eval' } }),
  );
  if (!normalized.accepted) throw new Error(`fixture rejected: ${normalized.response.error}`);
  const [context] = json(
    await runCode('shared/load-settings.js', {
      input: [{ message: normalized.message }],
      env: { ...env, ROUTER_SHEET_ID: 'eval', CLAUDE_MODEL_CLASSIFY: model },
    }),
  );
  const matched = json(await runCode('process/match-brand.js', { input: [{ ...context, brand_rows: brandRows }] }));
  const built = json(await runCode('process/build-classify-request.js', { input: matched }));
  const { headers, body } = built[0].anthropic;

  const started = Date.now();
  const response = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json', 'x-api-key': apiKey },
    body: JSON.stringify(body),
  });
  const reply = await response.json();
  const ms = Date.now() - started;
  if (!response.ok) {
    // A failed call is an error to report, not a classification to score.
    const detail = reply.error ? `${reply.error.type ?? 'error'}: ${reply.error.message ?? ''}` : 'request failed';
    return { fixture, error: new Error(`HTTP ${response.status} ${detail}`.trim()), ms };
  }
  const [parsed] = json(
    await runCode('process/parse-classification.js', {
      input: [reply],
      nodes: { 'Build classify request': built },
    }),
  );
  if (!parsed.classification.ai_ok) {
    return { fixture, error: new Error(parsed.classification.reason), usage: reply.usage, ms };
  }
  return { fixture, result: parsed.classification, usage: reply.usage, ms };
}

async function pool(items, worker) {
  const results = [];
  let next = 0;
  async function run() {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index]).catch((error) => ({ fixture: items[index], error }));
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, run));
  return results;
}

console.log(`Eval: ${fixtures.length} fixtures · model ${model} · concurrency ${concurrency}\n`);
const results = await pool(fixtures, classify);

const FIELDS = ['brand', 'type', 'language', 'urgency', 'hot'];
const hits = Object.fromEntries(FIELDS.map((field) => [field, 0]));
let inputTokens = 0;
let outputTokens = 0;
let errors = 0;

for (const { fixture, result, usage, ms, error } of results) {
  if (error || !result) {
    errors += 1;
    console.log(`✗ ${fixture.id.padEnd(36)} ${error?.message ?? 'no result'}`);
    continue;
  }
  inputTokens += usage?.input_tokens ?? 0;
  outputTokens += usage?.output_tokens ?? 0;
  const expected = { ...fixture.expected, hot: fixture.expected.hot_lead };
  const misses = [];
  for (const field of FIELDS) {
    if (expected[field] === undefined) continue;
    if (result[field] === expected[field]) hits[field] += 1;
    else misses.push(`${field}: ${result[field]} ≠ ${expected[field]}`);
  }
  const mark = misses.length ? '•' : '✓';
  console.log(`${mark} ${fixture.id.padEnd(36)} ${`${(ms / 1000).toFixed(1)}s`.padStart(6)}  ${misses.join(' · ') || result.summary}`);
}

const scored = results.length - errors;
if (scored) {
  console.log('\nAccuracy');
  for (const field of FIELDS) {
    const pct = Math.round((hits[field] / scored) * 100);
    console.log(`  ${field.padEnd(9)} ${String(hits[field]).padStart(2)}/${scored}  ${String(pct).padStart(3)}%`);
  }
} else {
  console.log('\nNo successful classifications to score.');
}
const [priceIn, priceOut] = PRICES[model] ?? [0, 0];
const cost = (inputTokens * priceIn + outputTokens * priceOut) / 1e6;
console.log(`\nTokens: ${inputTokens} in / ${outputTokens} out${priceIn ? ` · about $${cost.toFixed(4)} total` : ''}`);
// exitCode instead of process.exit(): open fetch sockets still need to close,
// and exiting early trips a libuv assertion on Windows.
if (errors) process.exitCode = 1;
