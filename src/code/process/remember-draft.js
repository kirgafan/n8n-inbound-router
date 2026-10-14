// Keeps the Gmail draft id (or the error, if Gmail refused the draft).
const context = $('Parse draft').first().json;
const result = $input.first().json;
const error = result && result.error ? String(result.error.message || result.error) : '';

return [
  {
    json: {
      ...context,
      gmail_draft: {
        id: error ? '' : String(result.id ?? ''),
        message_id: error ? '' : String(result.message?.id ?? ''),
        error,
      },
    },
  },
];
