// Builds the Telegram message for the team from the Error Trigger payload.
// @include lib/settings.js
// @include lib/text.js

const settings = loadSettings({ requireSheet: false });
if (!settings.telegramChatId) return [];

const { execution = {}, workflow = {}, trigger } = $input.first().json;
const error = execution.error ?? trigger?.error ?? {};
const lines = [
  `⚠️ <b>Workflow failed</b> · ${escapeHtml(workflow.name || 'unknown workflow')}`,
  execution.lastNodeExecuted ? `Node: <b>${escapeHtml(execution.lastNodeExecuted)}</b>` : '',
  `<code>${escapeHtml(truncate(error.message || error.description || 'no error message', 600))}</code>`,
  execution.url ? `<a href="${escapeHtml(execution.url)}">Open execution</a>` : '',
].filter(Boolean);

return [{ json: { chat_id: settings.telegramChatId, text: lines.join('\n') } }];
