// Shared: links into Gmail.
// With GMAIL_ADDRESS set, links open the right account even when several
// Google accounts are signed in; otherwise they open the first one (u/0).
function gmailBase(gmailAddress) {
  return gmailAddress
    ? `https://mail.google.com/mail/?authuser=${encodeURIComponent(gmailAddress)}`
    : 'https://mail.google.com/mail/u/0/';
}

function gmailThreadLink(threadId, gmailAddress) {
  return threadId ? `${gmailBase(gmailAddress)}#all/${threadId}` : '';
}

function gmailDraftsLink(gmailAddress) {
  return `${gmailBase(gmailAddress)}#drafts`;
}
