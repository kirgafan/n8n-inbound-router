import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runCode, json } from '../scripts/lib/run-code.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../fixtures/${name}`, import.meta.url), 'utf8'));

test('Gmail message is normalized and the quoted reply is cut off', async () => {
  const [out] = json(await runCode('intake/normalize-email.js', { input: [fixture('gmail-message.json')] }));
  const m = out.message;
  assert.equal(m.message_id, 'gmail:18d4c2f0a7b31e55');
  assert.equal(m.source, 'gmail');
  assert.equal(m.channel, 'email');
  assert.equal(m.from_email, 'jonas.weber@example.com');
  assert.equal(m.from_name, 'Jonas Weber');
  assert.equal(m.thread_id, '18d4c2f0a7b31e55');
  assert.equal(m.received_at, '2026-11-27T09:42:07.000Z');
  assert.deepEqual(m.to, ['hello@pixelfaehre.example', 'router.demo+pixelfaehre@gmail.example']);
  assert.match(m.text, /Budget ca\. 60-80 TEUR/);
  assert.match(m.text, /Geschäftsführer, Weber Logistik GmbH/);
  assert.doesNotMatch(m.text, /schrieb Mara/);
  assert.doesNotMatch(m.text, /vielen Dank für Ihr Interesse/);
});

test('auto-replies and bounces are dropped before any AI call', async () => {
  const autoReply = structuredClone(fixture('gmail-message.json'));
  autoReply.headers['auto-submitted'] = 'Auto-Submitted: auto-replied';
  const bounce = structuredClone(fixture('gmail-message.json'));
  bounce.from.value[0].address = 'MAILER-DAEMON@googlemail.example';
  const bulk = structuredClone(fixture('gmail-message.json'));
  bulk.headers.precedence = 'Precedence: bulk';
  const out = await runCode('intake/normalize-email.js', { input: [autoReply, bounce, bulk] });
  assert.equal(out.length, 0);
});

test('HTML-only mail falls back to text extracted from HTML', async () => {
  const mail = structuredClone(fixture('gmail-message.json'));
  delete mail.text;
  const [out] = json(await runCode('intake/normalize-email.js', { input: [mail] }));
  assert.match(out.message.text, /Logistik-Startup aus Halle/);
  assert.doesNotMatch(out.message.text, /<p>/);
});

test('attachment-only mail gets an empty body, not the word "false"', async () => {
  const mail = structuredClone(fixture('gmail-message.json'));
  delete mail.text;
  mail.html = false; // what mailparser sets when there is no HTML part
  const [out] = json(await runCode('intake/normalize-email.js', { input: [mail] }));
  assert.equal(out.message.text, '');
});

test('forwarded mail keeps the forwarded content', async () => {
  const forward = (text, subject = 'Fwd: Anfrage Relaunch') => {
    const mail = structuredClone(fixture('gmail-message.json'));
    mail.subject = subject;
    mail.text = text;
    return mail;
  };
  const forwarded = [
    '---------- Forwarded message ---------',
    'From: Kunde <kunde@example.com>',
    'Date: Fri, 27 Nov 2026 at 10:42',
    'Subject: Anfrage Relaunch',
    '',
    'Wir brauchen ein Angebot für 40 Seiten, Budget 20k.',
  ].join('\n');

  const gmailStyle = json(await runCode('intake/normalize-email.js', { input: [forward(forwarded, 'Anfrage')] }))[0];
  assert.match(gmailStyle.message.text, /Budget 20k/, 'marker on the first line');

  const withNote = json(await runCode('intake/normalize-email.js', { input: [forward(`Kannst du das übernehmen?\n\n${forwarded}`, 'Anfrage')] }))[0];
  assert.match(withNote.message.text, /übernehmen\?[\s\S]*Budget 20k/, 'note plus forwarded mail');

  const outlook = forward('Bitte übernehmen.\n\nVon: Kunde <kunde@example.com>\nGesendet: Freitag\nBetreff: Anfrage\n\nBudget 20k.', 'WG: Anfrage');
  const outlookOut = json(await runCode('intake/normalize-email.js', { input: [outlook] }))[0];
  assert.match(outlookOut.message.text, /Budget 20k/, 'Outlook forward recognised by the WG: subject');
});

const webhookRequest = (body, headers = {}) => ({ headers, query: {}, params: {}, body });
const TOKEN = { env: { ROUTER_WEBHOOK_TOKEN: 'secret' }, header: { 'x-router-token': 'secret' } };

test('Tally form response is mapped to the common message format', async () => {
  const [out] = json(
    await runCode('intake/normalize-webhook.js', {
      input: [webhookRequest(fixture('tally-form-response.json'), { 'x-router-token': 'secret' })],
      env: { ROUTER_WEBHOOK_TOKEN: 'secret' },
    }),
  );
  assert.equal(out.accepted, true);
  assert.equal(out.status, 202);
  const m = out.message;
  assert.equal(m.message_id, 'tally:Aw3kLp');
  assert.equal(m.source, 'tally');
  assert.equal(m.form_id, 'pF9rJq');
  assert.equal(m.form_name, 'Projektanfrage');
  assert.equal(m.from_name, 'Svenja Krüger');
  assert.equal(m.from_email, 's.krueger@example.org');
  assert.match(m.text, /Shopware 5/);
  assert.equal(m.fields.company, 'Krüger & Söhne Feinkost');
  assert.equal(m.fields.website, 'https://kruegerfeinkost.example');
  assert.equal(m.fields.budget, '30.000 - 60.000 €', 'dropdown option id is resolved to its text');
  assert.equal(m.fields.Zeitrahmen, 'in den nächsten 3 Monaten');
  assert.ok(!Object.values(m.fields).includes('true'), 'per-option checkbox booleans are skipped');
});

test('generic JSON payload (used by the simulator) is accepted', async () => {
  const body = {
    id: 'demo-1',
    channel: 'email',
    from_name: 'Ana',
    from_email: 'ANA@example.net',
    to: 'shop@mokkatal.example',
    subject: 'Order 1042',
    text: 'Where is my order?',
    fields: { phone: '' },
  };
  const [out] = json(
    await runCode('intake/normalize-webhook.js', { input: [webhookRequest(body, TOKEN.header)], env: TOKEN.env }),
  );
  assert.equal(out.accepted, true);
  assert.equal(out.message.message_id, 'webhook:demo-1');
  assert.equal(out.message.channel, 'email');
  assert.equal(out.message.from_email, 'ana@example.net');
  assert.deepEqual(out.message.to, ['shop@mokkatal.example']);
  assert.deepEqual(out.message.fields, {}, 'empty fields are dropped');
});

test('without an id, repeated or fields-only submissions are new messages, not duplicates', async () => {
  const send = async (body) =>
    json(await runCode('intake/normalize-webhook.js', { input: [webhookRequest(body, TOKEN.header)], env: TOKEN.env }))[0].message
      .message_id;
  const form = { from_email: 'ana@example.net', form_id: 'mK3wHs', fields: { company: 'Cafe A', kg_per_month: '12' } };
  const first = await send({ ...form, received_at: '2026-11-30T09:00:00Z' });
  const second = await send({ ...form, received_at: '2026-11-30T15:30:00Z' });
  const otherFields = await send({ ...form, fields: { company: 'Cafe B' }, received_at: '2026-11-30T09:00:00Z' });
  const retry = await send({ ...form, received_at: '2026-11-30T09:00:00Z' });
  assert.notEqual(first, second, 'same form later is a new message');
  assert.notEqual(first, otherFields, 'different answers are a different message');
  assert.equal(first, retry, 'an identical retry keeps its id');
});

test('webhook rejects everything when no token is configured (fails closed)', async () => {
  const body = { from_email: 'a@example.com', text: 'hi', id: 'x' };
  const [noToken] = json(await runCode('intake/normalize-webhook.js', { input: [webhookRequest(body, TOKEN.header)] }));
  assert.equal(noToken.status, 503);
  assert.equal(noToken.accepted, false);
  assert.match(noToken.response.error, /ROUTER_WEBHOOK_TOKEN/);
});

test('webhook rejects a wrong or missing token', async () => {
  const body = { from_email: 'a@example.com', text: 'hi' };
  const env = { ROUTER_WEBHOOK_TOKEN: 'secret' };
  const [wrong] = json(await runCode('intake/normalize-webhook.js', { input: [webhookRequest(body, { 'x-router-token': 'nope' })], env }));
  const [missing] = json(await runCode('intake/normalize-webhook.js', { input: [webhookRequest(body)], env }));
  const [viaQuery] = json(
    await runCode('intake/normalize-webhook.js', { input: [{ ...webhookRequest(body), query: { token: 'secret' } }], env }),
  );
  assert.equal(wrong.status, 401);
  assert.equal(wrong.accepted, false);
  assert.equal(missing.status, 401);
  assert.equal(viaQuery.status, 202);
});

test('webhook answers 400 for an empty message', async () => {
  const [out] = json(
    await runCode('intake/normalize-webhook.js', {
      input: [webhookRequest({ from_email: 'a@example.com' }, TOKEN.header)],
      env: TOKEN.env,
    }),
  );
  assert.equal(out.status, 400);
  assert.equal(out.accepted, false);
});
