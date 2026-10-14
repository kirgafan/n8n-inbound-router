// Reads the draft JSON. Email replies keep the original subject ("Re: ...")
// so Gmail threads the draft under the customer's message.
// @include lib/text.js
// @include lib/anthropic.js

const { anthropic, ...context } = $('Build draft request').first().json;
const reply = readJsonReply($input.first().json);
const { message } = context;

function replySubject(subject) {
  const original = clean(subject);
  if (!original) return '';
  return /^(re|aw|antw|sv|wg)\s*:/i.test(original) ? original : `Re: ${original}`;
}

let draft = null;
let draftError = '';
if (reply.ok && clean(reply.data.body)) {
  const isEmailReply = message.channel === 'email' && message.subject;
  draft = {
    subject: (isEmailReply ? replySubject(message.subject) : clean(reply.data.subject)) || clean(reply.data.subject),
    body: String(reply.data.body).trim(),
    notes: clean(reply.data.notes),
    to: message.reply_to || message.from_email,
    thread_id: message.thread_id || '',
    model: reply.model,
  };
} else {
  draftError = reply.ok ? 'empty draft' : reply.error;
}

return [{ json: { ...context, draft, draft_error: draftError } }];
