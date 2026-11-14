// Final output of the setup run: what to put into .env next.
const sheet = $('Create CRM spreadsheet').first().json;
const docs = $('Build brand rows').all().map((item) => `${item.json.brand_id}: ${item.json.faq_doc || '(no doc)'}`);

return [
  {
    json: {
      spreadsheet_id: sheet.spreadsheetId,
      spreadsheet_url: sheet.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${sheet.spreadsheetId}/edit`,
      faq_docs: docs,
      next_step: `Add ROUTER_SHEET_ID=${sheet.spreadsheetId} to .env, then run: docker compose up -d`,
    },
  },
];
