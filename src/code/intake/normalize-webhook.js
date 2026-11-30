// Turns a webhook request into { accepted, status, response, message }.
// Accepts Tally "FORM_RESPONSE" payloads and a small generic JSON format:
//   { "from_email", "from_name"?, "text", "subject"?, "channel"?: "form" | "email",
//     "to"?, "form_id"?, "form_name"?, "fields"?: {...}, "id"?, "received_at"? }
// Requests must carry the header `X-Router-Token: <ROUTER_WEBHOOK_TOKEN>`
// (or `?token=` in the URL). Without a configured token every request is
// rejected, so a forgotten setting can't leave the webhook open.
// @include lib/settings.js
// @include lib/text.js

const MAX_TEXT = 12000;

function sameSecret(a, b) {
  const x = String(a ?? '');
  const y = String(b ?? '');
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) diff |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return diff === 0;
}

// Tally
function tallyValue(field) {
  const { value } = field;
  if (value === null || value === undefined) return '';
  if (Array.isArray(value)) {
    const options = Array.isArray(field.options) ? field.options : [];
    return value
      .map((entry) => {
        if (entry && typeof entry === 'object') return entry.name || entry.url || '';
        const option = options.find((o) => o.id === entry);
        return option ? option.text : String(entry);
      })
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value).trim();
}

function tallyKey(label, type) {
  const l = label.toLowerCase();
  if (type === 'INPUT_EMAIL' || /e-?mail/.test(l)) return 'email';
  if (type === 'INPUT_PHONE_NUMBER' || /(phone|telefon|handy|mobil)/.test(l)) return 'phone';
  if (/(company|firma|unternehmen|organi[sz]ation|agentur|agency)/.test(l)) return 'company';
  if (/(budget|preisrahmen|price range)/.test(l)) return 'budget';
  if (type === 'INPUT_LINK' || /(website|webseite|url|link|app store|play store|domain)/.test(l)) return 'website';
  if (/(last name|surname|nachname)/.test(l)) return 'last_name';
  if (/(first name|vorname)/.test(l)) return 'first_name';
  if (/(message|nachricht|anfrage|anliegen|beschreib|describe|details|how can we help|wie können wir|comment|kommentar|projekt|project)/.test(l)) return 'message';
  if (/name/.test(l)) return 'name';
  return '';
}

function fromTally(body) {
  const data = body.data ?? {};
  const found = {};
  const fields = {};
  for (const field of Array.isArray(data.fields) ? data.fields : []) {
    if (typeof field.value === 'boolean' && field.type === 'CHECKBOXES') continue; // per-option duplicates
    const label = clean(field.label || field.key);
    const value = tallyValue(field);
    if (!label || !value) continue;
    const key = tallyKey(label, field.type);
    if (key && !found[key]) {
      found[key] = value;
      if (['company', 'website', 'budget', 'phone'].includes(key)) fields[key] = value;
    } else {
      fields[label] = value;
    }
  }
  const name = found.name || [found.first_name, found.last_name].filter(Boolean).join(' ');
  const id = data.responseId || data.submissionId || body.eventId || shortHash(JSON.stringify(data));
  return {
    message_id: `tally:${id}`,
    source: 'tally',
    channel: 'form',
    received_at: isoOrNow(data.createdAt || body.createdAt),
    from_name: clean(name),
    from_email: clean(found.email).toLowerCase(),
    reply_to: '',
    to: [],
    subject: '',
    text: truncate(String(found.message ?? '').trim(), MAX_TEXT),
    thread_id: '',
    external_id: String(id),
    form_id: String(data.formId ?? ''),
    form_name: clean(data.formName),
    fields,
  };
}

// Generic JSON
function fromGeneric(body) {
  const text = String(body.text ?? body.message ?? '').trim();
  const fromEmail = clean(body.from_email ?? body.email).toLowerCase();
  const fields = {};
  for (const [key, value] of Object.entries(body.fields && typeof body.fields === 'object' ? body.fields : {})) {
    if (value !== null && value !== undefined && String(value).trim()) fields[key] = clean(value);
  }
  const to = (Array.isArray(body.to) ? body.to : String(body.to ?? '').split(','))
    .map((address) => clean(address).toLowerCase())
    .filter(Boolean);
  // `id` is the sender's idempotency key. Without it, the content and the
  // time make the id, so a repeated or fields-only submission is a new
  // message instead of being skipped as a duplicate.
  const receivedAt = isoOrNow(body.received_at);
  const id = clean(body.id) || `${shortHash(JSON.stringify([fromEmail, body.subject ?? '', text, fields]))}-${Date.parse(receivedAt).toString(36)}`;
  return {
    message_id: `webhook:${id}`,
    source: 'webhook',
    channel: body.channel === 'email' ? 'email' : 'form',
    received_at: receivedAt,
    from_name: clean(body.from_name ?? body.name),
    from_email: fromEmail,
    reply_to: '',
    to,
    subject: clean(body.subject),
    text: truncate(text, MAX_TEXT),
    thread_id: '',
    external_id: id,
    form_id: clean(body.form_id),
    form_name: clean(body.form_name),
    fields,
  };
}

function reject(status, error) {
  return { json: { accepted: false, status, response: { ok: false, error } } };
}

const expectedToken = readSetting('ROUTER_WEBHOOK_TOKEN');
const results = [];
for (const item of $input.all()) {
  const request = item.json;
  const headers = request.headers ?? {};
  const given = headers['x-router-token'] ?? request.query?.token ?? '';
  if (!expectedToken) {
    results.push(reject(503, 'webhook is not configured: set ROUTER_WEBHOOK_TOKEN on the server'));
    continue;
  }
  if (!sameSecret(given, expectedToken)) {
    results.push(reject(401, 'invalid or missing X-Router-Token header'));
    continue;
  }

  const body = request.body && typeof request.body === 'object' ? request.body : {};
  let message;
  if (body.eventType === 'FORM_RESPONSE' && body.data) message = fromTally(body);
  else message = fromGeneric(body);

  if (!message.text && !Object.keys(message.fields).length) {
    results.push(reject(400, 'empty message: send "text" (generic format) or a Tally FORM_RESPONSE'));
    continue;
  }
  results.push({
    json: {
      accepted: true,
      status: 202,
      response: { ok: true, id: message.message_id },
      message,
    },
  });
}
return results;
