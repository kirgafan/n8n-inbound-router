// Inbound Router · Setup: run once by hand. Creates the CRM spreadsheet
// (tabs Inbox and Brands), one Google Doc per brand from knowledge-base/*.md,
// and fills the Brands tab from config/brands.json.
import { CREDENTIALS, IDS, createWorkflow, sheetDoc, sheetTab } from '../../scripts/lib/workflow.mjs';

export default function setup() {
  const wf = createWorkflow({ id: IDS.setup, name: 'Inbound Router · Setup (run once)' });

  wf.note(
    'setup',
    '## Setup (run once)\n1. Connect the Google credentials (Sheets, Docs).\n2. Click Execute workflow.\n3. Copy `spreadsheet_id` from the last node into `.env` as `ROUTER_SHEET_ID`, then run `docker compose up -d`.\n\nThe knowledge base comes from `knowledge-base/*.md`, which is mounted into the container. Every run creates a new spreadsheet.',
    [-80, -300],
    { width: 560, height: 260, color: 4 },
  );

  wf.add('Run setup', 'n8n-nodes-base.manualTrigger', 1, [0, 0], {});
  wf.add(
    'Create CRM spreadsheet',
    'n8n-nodes-base.googleSheets',
    4.7,
    [220, 0],
    {
      resource: 'spreadsheet',
      operation: 'create',
      title: 'Inbound Router CRM',
      sheetsUi: { sheetValues: [{ title: 'Inbox' }, { title: 'Brands' }] },
      options: {},
    },
    { credentials: CREDENTIALS.sheets },
  );
  wf.add('Read knowledge base files', 'n8n-nodes-base.readWriteFile', 1.1, [440, 0], {
    operation: 'read',
    fileSelector: '/home/node/.n8n-files/knowledge-base/*.md',
    options: {},
  });
  wf.add('Extract text', 'n8n-nodes-base.extractFromFile', 1.2, [660, 0], {
    operation: 'text',
    binaryPropertyName: 'data',
    destinationKey: 'data',
    options: { keepSource: 'both' },
  });
  wf.codeNode('Prepare FAQ docs', 'setup/prepare-faq-docs.js', [880, 0]);
  wf.add(
    'Create FAQ doc',
    'n8n-nodes-base.googleDocs',
    2,
    [1100, 0],
    { operation: 'create', driveId: 'myDrive', folderId: 'default', title: '={{ $json.title }}' },
    { credentials: CREDENTIALS.docs },
  );
  wf.add(
    'Write FAQ text',
    'n8n-nodes-base.googleDocs',
    2,
    [1320, 0],
    {
      operation: 'update',
      documentURL: '={{ $json.id }}',
      simple: true,
      actionsUi: {
        actionFields: [
          {
            object: 'text',
            action: 'insert',
            locationChoice: 'endOfSegmentLocation',
            text: "={{ $('Prepare FAQ docs').all().find((doc) => doc.json.title === $json.name).json.text }}",
          },
        ],
      },
    },
    { credentials: CREDENTIALS.docs },
  );
  wf.codeNode('Build brand rows', 'setup/build-brand-rows.js', [1540, 0]);
  wf.add(
    'Write Brands tab',
    'n8n-nodes-base.googleSheets',
    4.7,
    [1760, 0],
    {
      operation: 'append',
      documentId: sheetDoc("={{ $('Create CRM spreadsheet').first().json.spreadsheetId }}"),
      sheetName: sheetTab('Brands'),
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
  wf.codeNode('Setup result', 'setup/setup-result.js', [1980, 0]);

  wf.chain(
    'Run setup',
    'Create CRM spreadsheet',
    'Read knowledge base files',
    'Extract text',
    'Prepare FAQ docs',
    'Create FAQ doc',
    'Write FAQ text',
    'Build brand rows',
    'Write Brands tab',
    'Setup result',
  );
  return wf.toJSON();
}
