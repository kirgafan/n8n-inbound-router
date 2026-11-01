// Daily digest: what came in during the last 24 hours, per brand and type,
// plus hot leads and the backlog of rows still in status "new".
// @include lib/text.js

const { settings } = $('Load settings').first().json;
if (!settings.telegramChatId) throw new Error('TELEGRAM_CHAT_ID is not set, so there is nowhere to send the digest.');

const brandNames = {};
for (const item of $('Read brands').all()) {
  if (item.json.brand_id) brandNames[item.json.brand_id] = item.json.name || item.json.brand_id;
}
const rows = $input.all().map((item) => item.json).filter((row) => row && row.message_id);

const now = new Date();
const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
const time = (row) => new Date(row.received_at).getTime();
const isTrue = (value) => value === true || /^(true|yes|1)$/i.test(String(value));

const recent = rows.filter((row) => time(row) >= since.getTime() && time(row) <= now.getTime() + 5 * 60 * 1000);
const backlog = rows.filter((row) => String(row.status).toLowerCase() === 'new' && time(row) < since.getTime());

const TYPES = [
  ['lead', 'lead', 'leads'],
  ['support', 'support', 'support'],
  ['partnership', 'partnership', 'partnerships'],
  ['spam', 'spam', 'spam'],
  ['other', 'other', 'other'],
];
const byBrand = {};
for (const row of recent) {
  const key = row.brand || 'unknown';
  byBrand[key] ??= { total: 0, hot: 0 };
  byBrand[key].total += 1;
  byBrand[key][row.type] = (byBrand[key][row.type] ?? 0) + 1;
  if (isTrue(row.hot)) byBrand[key].hot += 1;
}

const dateLabel = new Intl.DateTimeFormat('en-GB', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: settings.timezone || 'Europe/Berlin',
}).format(now);

const hotLeads = recent
  .filter((row) => isTrue(row.hot))
  .sort((a, b) => Number(b.lead_score) - Number(a.lead_score));
const urgent = recent.filter((row) => row.type === 'support' && row.urgency === 'high');

const lines = [`📬 <b>Inbound digest</b> · last 24 h · ${escapeHtml(dateLabel)}`];
if (!recent.length) {
  lines.push('', 'No new messages.');
} else {
  lines.push(`<b>${recent.length}</b> new · 🔥 ${hotLeads.length} hot · 🚨 ${urgent.length} urgent`, '');
  const brandKeys = Object.keys(byBrand).sort((a, b) => byBrand[b].total - byBrand[a].total);
  for (const key of brandKeys) {
    const stats = byBrand[key];
    const parts = TYPES.filter(([type]) => stats[type]).map(([type, one, many]) => {
      const hot = type === 'lead' && stats.hot ? ` (${stats.hot} 🔥)` : '';
      return `${stats[type]} ${stats[type] === 1 ? one : many}${hot}`;
    });
    lines.push(`<b>${escapeHtml(brandNames[key] || key)}</b> - ${stats.total}: ${parts.join(' · ')}`);
  }
  if (hotLeads.length) {
    lines.push('', '🔥 <b>Hot leads</b>');
    for (const row of hotLeads.slice(0, 8)) {
      const who = row.company || row.from_name || row.from_email;
      lines.push(
        `• ${escapeHtml(brandNames[row.brand] || row.brand)} · ${escapeHtml(who)} - ${escapeHtml(truncate(row.summary, 140))} (${row.lead_score})`,
      );
    }
  }
  if (urgent.length) {
    lines.push('', '🚨 <b>Urgent support</b>');
    for (const row of urgent.slice(0, 5)) {
      lines.push(`• ${escapeHtml(brandNames[row.brand] || row.brand)} - ${escapeHtml(truncate(row.summary, 140))}`);
    }
  }
}
if (backlog.length) lines.push('', `⏳ ${backlog.length} older message(s) still in status "new".`);

return [{ json: { chat_id: settings.telegramChatId, text: truncate(lines.join('\n'), 4000) } }];
