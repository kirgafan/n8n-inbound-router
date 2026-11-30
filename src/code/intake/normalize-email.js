// Turns Gmail Trigger items (Simplify off) into { message } in the router's common format.
// Auto-replies, bounces and bulk mail are dropped here, before any AI call.
// @include lib/text.js

const MAX_TEXT = 12000;

function addresses(field) {
  // mailparser address object: { value: [{ address, name, group? }], text }
  const out = [];
  const groups = Array.isArray(field) ? field : field ? [field] : [];
  for (const group of groups) {
    for (const entry of group?.value ?? []) {
      if (entry.address) out.push({ address: entry.address.toLowerCase(), name: clean(entry.name) });
      for (const member of entry.group ?? []) {
        if (member.address) out.push({ address: member.address.toLowerCase(), name: clean(member.name) });
      }
    }
  }
  return out;
}

function header(headers, name) {
  // The Gmail node keeps raw header lines: { "auto-submitted": "Auto-Submitted: auto-replied" }
  const line = headers?.[name];
  if (!line) return '';
  const text = String(line);
  const colon = text.indexOf(':');
  return clean(colon >= 0 ? text.slice(colon + 1) : text);
}

function headerAddresses(headers, name) {
  return (header(headers, name).match(/[^\s<>,;"']+@[^\s<>,;"']+/g) ?? []).map((a) => a.toLowerCase());
}

function automatedReason(headers, fromAddress) {
  const autoSubmitted = header(headers, 'auto-submitted').toLowerCase();
  if (autoSubmitted && autoSubmitted !== 'no') return `auto-submitted: ${autoSubmitted}`;
  const precedence = header(headers, 'precedence').toLowerCase();
  if (['bulk', 'junk', 'auto_reply'].includes(precedence)) return `precedence: ${precedence}`;
  if (header(headers, 'x-autoreply') || header(headers, 'x-autorespond')) return 'auto-reply header';
  if (/^(mailer-daemon|postmaster)@/i.test(fromAddress)) return 'bounce';
  return '';
}

function htmlToText(html) {
  return String(html ?? '')
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr|h[1-6])>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n\s*\n\s*\n+/g, '\n\n')
    .trim();
}

// Replies: keep the newest message only and drop the quoted history.
const REPLY_HEADER = [
  /^on\b.*\bwrote:?$/i, // On Mon, 28 Nov 2026, Jana <...> wrote:
  /^am\b.*\bschrieb\b.*:?$/i, // Am 28.11.2026 um 09:14 schrieb Jana <...>:
  /^le\b.*\ba écrit\s*:?$/i,
  /^-{2,}\s*(original message|ursprüngliche nachricht)\s*-{2,}$/i,
  /^(von|from):\s.+/i,
];
// Forwards: the forwarded mail is the message the team needs, so it stays.
const FORWARD_MARKER = /^(-{2,}\s*(forwarded message|weitergeleitete nachricht)\s*-{2,}|begin forwarded message:?|anfang der weitergeleiteten nachricht:?)$/i;
const FORWARD_SUBJECT = /^(fwd?|wg)\s*:/i;

function stripQuoted(text, isForward) {
  const normalized = String(text ?? '').replace(/\r\n?/g, '\n');
  if (isForward) return normalized.replace(/\n{3,}/g, '\n\n').trim();
  const lines = normalized.split('\n');
  const kept = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (FORWARD_MARKER.test(line)) {
      kept.push(...lines.slice(i));
      break;
    }
    const joined = `${line} ${(lines[i + 1] ?? '').trim()}`.trim(); // attribution lines are often wrapped
    const hasContent = kept.some((l) => l.trim());
    if (hasContent && REPLY_HEADER.some((re) => re.test(line) || (/^(on|am)\b/i.test(line) && re.test(joined)))) break;
    if (line.startsWith('>')) continue;
    kept.push(lines[i]);
  }
  return kept.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

const results = [];
for (const item of $input.all()) {
  const mail = item.json;
  const headers = mail.headers ?? {};
  const from = addresses(mail.from)[0] ?? { address: '', name: '' };
  const skip = automatedReason(headers, from.address);
  if (skip) continue; // not worth a classification

  const recipients = [
    ...addresses(mail.to).map((a) => a.address),
    ...addresses(mail.cc).map((a) => a.address),
    ...headerAddresses(headers, 'delivered-to'),
    ...headerAddresses(headers, 'x-original-to'),
  ];
  const replyTo = addresses(mail.replyTo)[0]?.address ?? '';
  // mailparser sets html to false when there is no HTML part (e.g. attachment only).
  const body = mail.text ? String(mail.text) : htmlToText(mail.html || '');

  results.push({
    json: {
      message: {
        message_id: `gmail:${mail.id}`,
        source: 'gmail',
        channel: 'email',
        received_at: isoOrNow(mail.date),
        from_name: from.name,
        from_email: from.address,
        reply_to: replyTo && replyTo !== from.address ? replyTo : '',
        to: [...new Set(recipients)],
        subject: clean(mail.subject),
        text: truncate(stripQuoted(body, FORWARD_SUBJECT.test(clean(mail.subject))), MAX_TEXT),
        thread_id: String(mail.threadId ?? ''),
        external_id: String(mail.id ?? ''),
        form_id: '',
        form_name: '',
        fields: {},
      },
    },
  });
}
return results;
