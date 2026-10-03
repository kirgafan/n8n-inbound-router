// Reads Claude's triage JSON, applies routing rules and decides whether a
// reply draft should be written. If the AI call failed, the message is still
// logged (flagged for a human) instead of being lost.
// @include lib/text.js
// @include lib/anthropic.js
// @include lib/prompts.js

const { anthropic, ...context } = $('Build classify request').first().json;
const { settings, brands, brand_match: brandMatch, message } = context;
const reply = readJsonReply($input.first().json);

function pick(value, allowed, fallback) {
  return allowed.includes(value) ? value : fallback;
}

function contactField(value) {
  return value === null || value === undefined ? '' : clean(value);
}

let classification;
if (reply.ok) {
  const data = reply.data;
  const type = pick(data.type, MESSAGE_TYPES, 'other');
  const score = Math.round(Number(data.lead_score));
  classification = {
    brand: data.brand,
    type,
    urgency: pick(data.urgency, URGENCIES, 'normal'),
    language: pick(data.language, LANGUAGES, 'other'),
    summary: truncate(clean(data.summary), 300),
    lead_score: type === 'lead' && Number.isFinite(score) ? Math.min(100, Math.max(0, score)) : 0,
    contact: {
      name: contactField(data.contact?.name),
      company: contactField(data.contact?.company),
      website: contactField(data.contact?.website),
      budget: contactField(data.contact?.budget),
      phone: contactField(data.contact?.phone),
    },
    needs_human: Boolean(data.needs_human),
    reason: clean(data.reason),
  };
} else {
  classification = {
    brand: 'unknown',
    type: 'other',
    urgency: 'normal',
    language: 'other',
    summary: truncate(clean(message.subject || message.text), 120),
    lead_score: 0,
    contact: { name: '', company: '', website: '', budget: '', phone: '' },
    needs_human: true,
    reason: `AI triage failed (${reply.error}). Please classify it manually.`,
  };
}

// Brand: the AI decides with the address/form hint; if it could not tell,
// the deterministic match is used.
const knownIds = brands.map((brand) => brand.brand_id);
if (!knownIds.includes(classification.brand)) classification.brand = brandMatch.brand_id || 'unknown';
classification.brand_source =
  brandMatch.brand_id && brandMatch.brand_id === classification.brand ? brandMatch.method : 'ai';
classification.hot = classification.type === 'lead' && classification.lead_score >= settings.hotLeadScore;
classification.ai_ok = reply.ok;
classification.model = reply.model;

const brand = brands.find((candidate) => candidate.brand_id === classification.brand) || null;
const replyTo = message.reply_to || message.from_email;
const wantsDraft =
  reply.ok && Boolean(brand) && Boolean(replyTo) && ['lead', 'support', 'partnership'].includes(classification.type);

return [{ json: { ...context, classification, brand, next: { draft: wantsDraft } } }];
