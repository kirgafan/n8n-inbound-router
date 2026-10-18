// Decides whether the team gets an instant Telegram alert:
//   🔥 hot lead · 🚨 urgent support · 👀 needs a human (or the AI failed).
// Returns no items (= no message) for everything else.
// @include lib/text.js

const row = $('Prepare CRM row').first().json;
const { settings, brands } = $('Match brand').first().json;

const reasons = [];
if (row.hot) reasons.push('hot');
if (row.type === 'support' && row.urgency === 'high') reasons.push('urgent');
if (row.needs_human && row.type !== 'spam') reasons.push('review');
if (!reasons.length || !settings.telegramChatId) return [];

const brandName = brands.find((brand) => brand.brand_id === row.brand)?.name || row.brand;
const [icon, title] = reasons.includes('hot')
  ? ['🔥', 'Hot lead']
  : reasons.includes('urgent')
    ? ['🚨', 'Urgent support']
    : ['👀', 'Needs a human'];

const who = [row.from_name, row.company].filter(Boolean).join(' · ') || row.from_email || 'unknown sender';
const facts = [
  row.budget ? `💶 ${row.budget}` : '',
  row.type === 'lead' ? `score ${row.lead_score}` : row.type,
  row.language ? row.language.toUpperCase() : '',
]
  .filter(Boolean)
  .join(' · ');
const links = [
  row.thread_link ? `<a href="${escapeHtml(row.thread_link)}">open email</a>` : '',
  row.drafts_link ? `<a href="${escapeHtml(row.drafts_link)}">draft ready</a>` : 'no draft',
].filter(Boolean);

const text = [
  `${icon} <b>${title}</b> · ${escapeHtml(brandName)}`,
  `<b>${escapeHtml(who)}</b>`,
  escapeHtml(row.summary),
  escapeHtml(facts),
  row.from_email ? `✉️ ${escapeHtml(row.from_email)}` : '',
  links.join(' · '),
  reasons.includes('review') && row.notes ? `<i>${escapeHtml(truncate(row.notes, 400))}</i>` : '',
]
  .filter(Boolean)
  .join('\n');

return [{ json: { chat_id: settings.telegramChatId, text } }];
