// One row for the "Inbox" tab (mini-CRM). Column order = key order below;
// the first row ever written also creates the header line.
// Reached from three branches: with a draft, draft failed, or no draft needed.
// @include lib/text.js
// @include lib/gmail-links.js

const context = $input.first().json;
const { message, classification: c, settings } = context;
const draftId = context.gmail_draft?.id || '';

// Anything that went wrong on the way to a draft needs a person, and the
// alert step tells the team about it.
const problems = [
  context.draft_error ? `Draft not created: ${context.draft_error}` : '',
  context.gmail_draft?.error ? `Gmail refused the draft: ${context.gmail_draft.error}` : '',
  context.next?.draft && context.knowledge_base_loaded === false ? 'Knowledge base could not be loaded.' : '',
].filter(Boolean);
const notes = [c.reason, context.draft?.notes, ...problems].filter(Boolean).join(' · ');

return [
  {
    json: {
      received_at: message.received_at,
      brand: c.brand,
      type: c.type,
      urgency: c.urgency,
      language: c.language,
      lead_score: c.lead_score,
      hot: c.hot,
      needs_human: c.needs_human || problems.length > 0,
      summary: c.summary,
      from_name: c.contact.name || message.from_name,
      from_email: message.from_email,
      company: c.contact.company,
      website: c.contact.website,
      budget: c.contact.budget,
      phone: c.contact.phone,
      subject: message.subject || message.form_name,
      source: message.source,
      status: c.type === 'spam' ? 'ignored' : 'new',
      draft: draftId ? 'yes' : 'no',
      thread_link: gmailThreadLink(message.thread_id, settings.gmailAddress),
      drafts_link: draftId ? gmailDraftsLink(settings.gmailAddress) : '',
      notes: truncate(notes, 1000),
      model: c.model,
      message_id: message.message_id,
    },
  },
];
