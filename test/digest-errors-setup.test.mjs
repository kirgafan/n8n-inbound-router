import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runCode, json } from '../scripts/lib/run-code.mjs';

const settings = { telegramChatId: '-100200300', timezone: 'Europe/Berlin' };
const brands = [
  { brand_id: 'noctaro', name: 'Noctaro' },
  { brand_id: 'mokkatal', name: 'Mokkatal Coffee Roasters' },
];
const hoursAgo = (h) => new Date(Date.now() - h * 3600 * 1000).toISOString();
const row = (over) => ({
  received_at: hoursAgo(2),
  brand: 'noctaro',
  type: 'lead',
  urgency: 'normal',
  lead_score: 40,
  hot: false,
  summary: 'Someone asks something',
  from_email: 'x@example.com',
  status: 'new',
  message_id: `id-${Math.random()}`,
  ...over,
});

async function digest(rows) {
  const [out] = json(
    await runCode('digest/build-digest.js', {
      input: rows,
      nodes: { 'Load settings': [{ settings }], 'Read brands': brands },
    }),
  );
  return out;
}

test('digest counts the last 24 h per brand and lists hot leads', async () => {
  const out = await digest([
    row({ hot: true, lead_score: 91, company: 'Acme GmbH', summary: 'Acme wants 120 seats' }),
    row({ type: 'support', urgency: 'high', summary: 'Charged twice' }),
    row({ brand: 'mokkatal', type: 'spam', status: 'ignored' }),
    row({ brand: 'mokkatal', type: 'lead', received_at: hoursAgo(30) }), // older than 24 h, still "new"
  ]);
  assert.equal(out.chat_id, '-100200300');
  assert.match(out.text, /<b>3<\/b> new · 🔥 1 hot · 🚨 1 urgent/);
  assert.match(out.text, /<b>Noctaro<\/b> - 2: 1 lead \(1 🔥\) · 1 support/);
  assert.match(out.text, /<b>Mokkatal Coffee Roasters<\/b> - 1: 1 spam/);
  assert.match(out.text, /Noctaro · Acme GmbH - Acme wants 120 seats \(91\)/);
  assert.match(out.text, /Charged twice/);
  assert.match(out.text, /⏳ 1 older message\(s\) still in status "new"/);
  assert.ok(out.text.length <= 4000, 'fits into one Telegram message');
});

test('digest on an empty CRM (alwaysOutputData gives one empty item)', async () => {
  const out = await digest([{}]);
  assert.match(out.text, /No new messages/);
});

test('an empty TELEGRAM_CHAT_ID turns the digest off quietly instead of failing every morning', async () => {
  const out = await runCode('digest/build-digest.js', {
    input: [{}],
    nodes: { 'Load settings': [{ settings: { ...settings, telegramChatId: '' } }], 'Read brands': brands },
  });
  assert.equal(out.length, 0);
});

test('error alert formatting', async () => {
  const payload = {
    execution: {
      id: '231',
      url: 'http://localhost:5678/workflow/routerProcess001/executions/231',
      error: { message: 'Request failed with status code 401 <unauthorized>' },
      lastNodeExecuted: 'Log to CRM',
      mode: 'integrated',
    },
    workflow: { id: 'routerProcess001', name: 'Inbound Router · Process message' },
  };
  const [out] = json(await runCode('errors/format-error.js', { input: [payload], env: { TELEGRAM_CHAT_ID: '42' } }));
  assert.equal(out.chat_id, '42');
  assert.match(out.text, /Workflow failed<\/b> · Inbound Router · Process message/);
  assert.match(out.text, /Node: <b>Log to CRM<\/b>/);
  assert.match(out.text, /&lt;unauthorized&gt;/);
  assert.equal((await runCode('errors/format-error.js', { input: [payload] })).length, 0, 'no chat id means no message');
});

test('setup: knowledge-base files become docs and brand rows', async () => {
  const brandsConfig = JSON.parse(readFileSync(new URL('../config/brands.json', import.meta.url), 'utf8'));
  const files = brandsConfig.map((brand) => ({
    json: { data: `# ${brand.name} knowledge base\n...` },
    binary: { data: { fileName: `${brand.brand_id}.md`, mimeType: 'text/markdown' } },
  }));
  files.push({ json: { data: 'notes' }, binary: { data: { fileName: 'README.md' } } });

  const docs = json(await runCode('setup/prepare-faq-docs.js', { input: files }));
  assert.equal(docs.length, 3, 'files without a matching brand are skipped');
  assert.equal(docs[0].title, 'Noctaro knowledge base (Inbound Router)');

  const created = docs.map((doc, i) => ({ kind: 'drive#file', id: `doc${i}`, name: doc.title }));
  const rows = json(
    await runCode('setup/build-brand-rows.js', {
      nodes: { 'Prepare FAQ docs': docs, 'Create FAQ doc': created },
    }),
  );
  assert.equal(rows.length, 3);
  assert.equal(rows[0].faq_doc, 'https://docs.google.com/document/d/doc0/edit');
  assert.equal(rows[0].inbound_addresses, 'hello@noctaro.example, teams@noctaro.example, +noctaro');
  assert.equal(rows[0].active, true);

  const [result] = json(
    await runCode('setup/setup-result.js', {
      nodes: { 'Create CRM spreadsheet': [{ spreadsheetId: 'sheet-9' }], 'Build brand rows': rows },
    }),
  );
  assert.equal(result.spreadsheet_id, 'sheet-9');
  assert.match(result.next_step, /ROUTER_SHEET_ID=sheet-9/);
});
