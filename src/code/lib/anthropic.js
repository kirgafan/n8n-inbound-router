// Shared: helpers for Claude Messages API requests and responses.
// The request is sent by an HTTP Request node (credential: "Anthropic"), so
// these helpers only build the JSON body + headers and read the reply.
const ANTHROPIC_VERSION = '2026-10-21';
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

// Models that support server-side refusal fallbacks (`fallbacks: "default"`).
// If a safety classifier declines, the API re-runs the request on a fallback
// model inside the same call instead of returning an empty refusal.
function supportsRefusalFallback(model) {
  return /^claude-(opus-5-5|opus-5|sonnet-5-5|fable-5-1|fable-5-2)$/.test(String(model));
}

function anthropicHeaders(model) {
  const headers = { 'anthropic-version': ANTHROPIC_VERSION };
  if (supportsRefusalFallback(model)) headers['anthropic-beta'] = FALLBACK_BETA;
  return headers;
}

function anthropicBody({ model, maxTokens, effort, system, user, schema }) {
  const body = {
    model,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
    output_config: {
      effort,
      format: { type: 'json_schema', schema },
    },
  };
  if (supportsRefusalFallback(model)) body.fallbacks = 'default';
  return body;
}

// Reads a structured-output reply. Never throws: failures come back as
// { ok: false, error } so the message still lands in the CRM for a human.
function readJsonReply(response) {
  const base = {
    model: String(response?.model ?? ''),
    stopReason: String(response?.stop_reason ?? ''),
    usage: response?.usage ?? null,
  };
  if (!response || response.error) {
    const error = response?.error;
    const detail = typeof error === 'string' ? error : error?.message || error?.description || 'request failed';
    return { ...base, ok: false, error: `API error: ${detail}` };
  }
  if (base.stopReason === 'refusal') return { ...base, ok: false, error: 'the model declined this message' };
  if (base.stopReason === 'max_tokens') return { ...base, ok: false, error: 'reply was cut off (max_tokens)' };
  const text = (response.content ?? [])
    .filter((block) => block && block.type === 'text')
    .map((block) => block.text)
    .join('')
    .trim();
  if (!text) return { ...base, ok: false, error: 'empty reply' };
  try {
    return { ...base, ok: true, data: JSON.parse(text) };
  } catch (error) {
    return { ...base, ok: false, error: 'reply was not valid JSON' };
  }
}
