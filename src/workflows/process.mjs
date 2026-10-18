// Inbound Router · Process message: one execution per inbound message.
// Steps: dedup, brand, Claude triage, then the FAQ, a Claude draft and a Gmail
// draft when a reply is needed, and finally the CRM row and the alert.
import { CREDENTIALS, IDS, createWorkflow, sheetDoc, sheetTab } from '../../scripts/lib/workflow.mjs';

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
    '## Dedup and brand\nSkips messages that are already in the CRM (same `message_id`), loads the Brands tab and matches the brand by recipient address or form id. Claude gets the match as a hint and can override it.',
    [180, -200],
    { width: 900, height: 360, color: 7 },
  );
  wf.note(
    'triage',
    '## Triage with Claude\nOne call returns JSON in a fixed schema (structured outputs): brand, type, urgency, language, a one-line summary, the lead score and contact data. The model and the hot-lead threshold come from `.env`.',
    [1100, -200],
    { width: 900, height: 360, color: 6 },
  );
  wf.note(
    'draft',
    "## Reply draft\nRuns for leads, support requests and partnerships. Loads the brand's FAQ from Google Docs, Claude writes the reply in the customer's language, and the reply is saved as a Gmail draft for a person to send.",
    [2020, -560],
    { width: 1700, height: 380, color: 4 },
  );
  wf.note(
    'log',
    '## CRM and alert\nEvery message becomes a row in the Inbox tab. Hot leads, urgent support and anything that needs a person also go to Telegram right away.',
    [3760, -200],
    { width: 920, height: 360, color: 5 },
  );

  // 1. Dedup and brand
  wf.add('When called by Intake', 'n8n-nodes-base.executeWorkflowTrigger', 1.1, [0, 0], {
    inputSource: 'passthrough',
  });
  wf.codeNode('Load settings', 'shared/load-settings.js', [220, 0]);
  wf.add(
    'Find in CRM',
    'n8n-nodes-base.googleSheets',
    4.7,
    [440, 0],
    {
      documentId: sheetDoc('={{ $json.settings.sheetId }}'),
      sheetName: sheetTab('Inbox'),
      filtersUI: { values: [{ lookupColumn: 'message_id', lookupValue: '={{ $json.message.message_id }}' }] },
      options: { returnFirstMatch: true },
    },
    { credentials: CREDENTIALS.sheets, alwaysOutputData: true },
  );
  wf.codeNode('Skip if already processed', 'process/skip-duplicate.js', [660, 0]);
  wf.add(
    'Load brands',
    'n8n-nodes-base.googleSheets',
    4.7,
    [880, 0],
    { documentId: sheetDoc(SHEET_ID), sheetName: sheetTab('Brands'), options: {} },
    { credentials: CREDENTIALS.sheets },
  );

  // 2. Triage
  wf.codeNode('Match brand', 'process/match-brand.js', [1140, 0]);
  wf.codeNode('Build classify request', 'process/build-classify-request.js', [1360, 0]);
  claudeRequest(wf, 'Claude · classify', [1580, 0]);
  wf.codeNode('Parse classification', 'process/parse-classification.js', [1800, 0]);
  wf.ifTrue('Draft needed?', [2060, 0], '={{ $json.next.draft }}');

  // 3. Draft
  wf.add(
    'Load brand FAQ',
    'n8n-nodes-base.googleDocs',
    2,
    [2300, -340],
    { operation: 'get', documentURL: '={{ $json.brand.faq_doc }}', simple: true },
    { credentials: CREDENTIALS.docs, onError: 'continueRegularOutput' },
  );
  wf.codeNode('Build draft request', 'process/build-draft-request.js', [2520, -340]);
  claudeRequest(wf, 'Claude · draft reply', [2740, -340]);
  wf.codeNode('Parse draft', 'process/parse-draft.js', [2960, -340]);
  wf.ifTrue('Draft ok?', [3180, -340], '={{ Boolean($json.draft) }}');
  wf.add(
    'Create Gmail draft',
    'n8n-nodes-base.gmail',
    2.2,
    [3400, -420],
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
  wf.codeNode('Remember draft', 'process/remember-draft.js', [3600, -420]);

  // 4. CRM and alert
  wf.codeNode('Prepare CRM row', 'process/prepare-crm-row.js', [3820, 0]);
  wf.add(
    'Log to CRM',
    'n8n-nodes-base.googleSheets',
    4.7,
    [4040, 0],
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
      options: { cellFormat: 'RAW' },
    },
    { credentials: CREDENTIALS.sheets },
  );
  wf.codeNode('Build alert', 'process/build-alert.js', [4260, 0]);
  wf.add(
    'Telegram alert',
    'n8n-nodes-base.telegram',
    1.2,
    [4480, 0],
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
  wf.chain(
    'When called by Intake',
    'Load settings',
    'Find in CRM',
    'Skip if already processed',
    'Load brands',
    'Match brand',
    'Build classify request',
    'Claude · classify',
    'Parse classification',
    'Draft needed?',
  );
  wf.connect('Draft needed?', 'Load brand FAQ', { output: 0 });
  wf.connect('Draft needed?', 'Prepare CRM row', { output: 1 });
  wf.chain('Load brand FAQ', 'Build draft request', 'Claude · draft reply', 'Parse draft', 'Draft ok?');
  wf.connect('Draft ok?', 'Create Gmail draft', { output: 0 });
  wf.connect('Draft ok?', 'Prepare CRM row', { output: 1 });
  wf.chain('Create Gmail draft', 'Remember draft', 'Prepare CRM row');
  wf.chain('Prepare CRM row', 'Log to CRM', 'Build alert', 'Telegram alert');

  return wf.toJSON();
}
