// Inbound Router · Process message: one execution per inbound message.
// Steps: dedup, brand, Claude triage, then the FAQ, a Claude draft and a Gmail
// draft when a reply is needed, and finally the CRM row and the alert.
import { CREDENTIALS, IDS, SHEETS_RETRY, createWorkflow, sheetDoc, sheetTab } from '../../scripts/lib/workflow.mjs';

const SHEET_ID = "={{ $('Load settings').first().json.settings.sheetId }}";

function claudeRequest(wf, name, position) {
  return wf.add(
    name,
    'n8n-nodes-base.httpRequest',
    4.5,
    position,
    {
      method: 'POST',
      url: 'https://api.anthropic.com/v1/messages',
      authentication: 'predefinedCredentialType',
      nodeCredentialType: 'anthropicApi',
      sendHeaders: true,
      specifyHeaders: 'json',
      jsonHeaders: '={{ JSON.stringify($json.anthropic.headers) }}',
      sendBody: true,
      contentType: 'json',
      specifyBody: 'json',
      jsonBody: '={{ JSON.stringify($json.anthropic.body) }}',
      options: { timeout: 180000 },
    },
    {
      credentials: CREDENTIALS.anthropic,
      retryOnFail: true,
      maxTries: 3,
      waitBetweenTries: 5000,
      // A failed call must not lose the message: the next Code node turns the
      // error into "needs a human" and the message is still logged.
      onError: 'continueRegularOutput',
    },
  );
}

export default function processMessage() {
  const wf = createWorkflow({
    id: IDS.process,
    name: 'Inbound Router · Process message',
    settings: { errorWorkflow: IDS.errors, callerPolicy: 'workflowsFromSameOwner' },
  });

  // Sticky notes
  wf.note(
    'dedup',
    '## Dedup and brand\nSkips message ids n8n has already seen (it keeps the last 10,000), so the same message never costs two Claude calls. The Brands tab is read at most every 5 minutes to save Google Sheets quota, and the brand is matched by recipient address or form id. Claude gets the match as a hint and can override it.',
    [180, -200],
    { width: 1280, height: 500, color: 7 },
  );
  wf.note(
    'triage',
    '## Triage with Claude\nOne call returns JSON in a fixed schema (structured outputs): brand, type, urgency, language, a one-line summary, the lead score and contact data. The model and the hot-lead threshold come from `.env`.',
    [1500, -200],
    { width: 900, height: 360, color: 6 },
  );
  wf.note(
    'draft',
    "## Reply draft\nRuns for leads, support requests and partnerships. Loads the brand's FAQ from Google Docs, Claude writes the reply in the customer's language, and the reply is saved as a Gmail draft for a person to send.",
    [2420, -560],
    { width: 1760, height: 380, color: 4 },
  );
  wf.note(
    'log',
    '## CRM and alert\nEvery message becomes a row in the Inbox tab, appended on the Google side so parallel runs never overwrite each other. Hot leads, urgent support and anything that needs a person also go to Telegram right away.',
    [4160, -200],
    { width: 920, height: 360, color: 5 },
  );

  // 1. Dedup and brand
  wf.add('When called by Intake', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, [0, 0], {
    inputSource: 'passthrough',
  });
  wf.codeNode('Load settings', 'shared/load-settings.js', [220, 0]);
  wf.add('Skip if already processed', 'n8n-nodes-base.removeDuplicates', 2, [440, 0], {
    operation: 'removeItemsSeenInPreviousExecutions',
    logic: 'removeItemsWithAlreadySeenKeyValues',
    dedupeValue: '={{ $json.message.message_id }}',
    options: { historySize: 10000 },
  });
  wf.codeNode('Brands from cache', 'process/brands-from-cache.js', [660, 0]);
  wf.ifTrue('Brands cached?', [880, 0], '={{ Array.isArray($json.brand_rows) }}');
  wf.add(
    'Load brands',
    'n8n-nodes-base.googleSheets',
    4.7,
    [1100, 180],
    { documentId: sheetDoc(SHEET_ID), sheetName: sheetTab('Brands'), options: {} },
    { credentials: CREDENTIALS.sheets, alwaysOutputData: true, ...SHEETS_RETRY },
  );
  wf.codeNode('Remember brands', 'process/remember-brands.js', [1320, 180]);

  // 2. Triage
  wf.codeNode('Match brand', 'process/match-brand.js', [1540, 0]);
  wf.codeNode('Build classify request', 'process/build-classify-request.js', [1760, 0]);
  claudeRequest(wf, 'Claude · classify', [1980, 0]);
  wf.codeNode('Parse classification', 'process/parse-classification.js', [2200, 0]);
  wf.ifTrue('Draft needed?', [2440, 0], '={{ $json.next.draft }}');

  // 3. Draft
  wf.add(
    'Load brand FAQ',
    'n8n-nodes-base.googleDocs',
    2,
    [2680, -340],
    { operation: 'get', documentURL: '={{ $json.brand.faq_doc }}', simple: true },
    { credentials: CREDENTIALS.docs, onError: 'continueRegularOutput' },
  );
  wf.codeNode('Build draft request', 'process/build-draft-request.js', [2900, -340]);
  claudeRequest(wf, 'Claude · draft reply', [3120, -340]);
  wf.codeNode('Parse draft', 'process/parse-draft.js', [3340, -340]);
  wf.ifTrue('Draft ok?', [3560, -340], '={{ Boolean($json.draft) }}');
  wf.add(
    'Create Gmail draft',
    'n8n-nodes-base.gmail',
    2.2,
    [3780, -420],
    {
      resource: 'draft',
      operation: 'create',
      subject: '={{ $json.draft.subject }}',
      emailType: 'text',
      message: '={{ $json.draft.body }}',
      options: { sendTo: '={{ $json.draft.to }}', threadId: '={{ $json.draft.thread_id }}' },
    },
    { credentials: CREDENTIALS.gmail, onError: 'continueRegularOutput' },
  );
  wf.codeNode('Remember draft', 'process/remember-draft.js', [4000, -420]);

  // 4. CRM and alert
  wf.codeNode('Prepare CRM row', 'process/prepare-crm-row.js', [4220, 0]);
  wf.add(
    'Log to CRM',
    'n8n-nodes-base.googleSheets',
    4.7,
    [4440, 0],
    {
      operation: 'append',
      documentId: sheetDoc(SHEET_ID),
      sheetName: sheetTab('Inbox'),
      columns: {
        mappingMode: 'autoMapInputData',
        value: {},
        matchingColumns: [],
        schema: [],
        attemptToConvertTypes: false,
        convertFieldsToString: false,
      },
      // useAppend: Google appends the row itself (values:append). Without it
      // n8n writes to a row number it computed earlier, and two runs at the
      // same moment would overwrite each other.
      options: { cellFormat: 'RAW', useAppend: true },
    },
    { credentials: CREDENTIALS.sheets, ...SHEETS_RETRY },
  );
  wf.codeNode('Build alert', 'process/build-alert.js', [4660, 0]);
  wf.add(
    'Telegram alert',
    'n8n-nodes-base.telegram',
    1.2,
    [4880, 0],
    {
      resource: 'message',
      operation: 'sendMessage',
      chatId: '={{ $json.chat_id }}',
      text: '={{ $json.text }}',
      additionalFields: { parse_mode: 'HTML', appendAttribution: false, disable_web_page_preview: true },
    },
    { credentials: CREDENTIALS.telegram },
  );

  // Wiring
  wf.chain('When called by Intake', 'Load settings', 'Skip if already processed', 'Brands from cache', 'Brands cached?');
  wf.connect('Brands cached?', 'Match brand', { output: 0 });
  wf.connect('Brands cached?', 'Load brands', { output: 1 });
  wf.chain('Load brands', 'Remember brands', 'Match brand');
  wf.chain('Match brand', 'Build classify request', 'Claude · classify', 'Parse classification', 'Draft needed?');
  wf.connect('Draft needed?', 'Load brand FAQ', { output: 0 });
  wf.connect('Draft needed?', 'Prepare CRM row', { output: 1 });
  wf.chain('Load brand FAQ', 'Build draft request', 'Claude · draft reply', 'Parse draft', 'Draft ok?');
  wf.connect('Draft ok?', 'Create Gmail draft', { output: 0 });
  wf.connect('Draft ok?', 'Prepare CRM row', { output: 1 });
  wf.chain('Create Gmail draft', 'Remember draft', 'Prepare CRM row');
  wf.chain('Prepare CRM row', 'Log to CRM', 'Build alert', 'Telegram alert');

  return wf.toJSON();
}
