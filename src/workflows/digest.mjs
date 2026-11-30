// Inbound Router · Daily digest: every morning it sends counts per brand and
// type, hot leads, urgent tickets and the open backlog to Telegram.
import { CREDENTIALS, IDS, SHEETS_RETRY, createWorkflow, sheetDoc, sheetTab } from '../../scripts/lib/workflow.mjs';

const SHEET_ID = "={{ $('Load settings').first().json.settings.sheetId }}";

export default function digest() {
  const wf = createWorkflow({
    id: IDS.digest,
    name: 'Inbound Router · Daily digest',
    settings: { errorWorkflow: IDS.errors },
  });

  wf.note(
    'digest',
    '## Daily digest\nRuns every day at 08:00 in the instance timezone (`TIMEZONE` in `.env`). It reads the Inbox tab and posts the last 24 hours to Telegram: counts per brand and type, hot leads, urgent support and rows still in status `new`.\n\nTo change the time, edit the trigger node.',
    [-80, -260],
    { width: 560, height: 220, color: 5 },
  );

  wf.add('Every morning', 'n8n-nodes-base.scheduleTrigger', 1.4, [0, 0], {
    rule: { interval: [{ field: 'days', daysInterval: 1, triggerAtHour: 8, triggerAtMinute: 0 }] },
  });
  wf.codeNode('Load settings', 'shared/load-settings.js', [220, 0]);
  wf.add(
    'Read brands',
    'n8n-nodes-base.googleSheets',
    4.7,
    [440, 0],
    { documentId: sheetDoc('={{ $json.settings.sheetId }}'), sheetName: sheetTab('Brands'), options: {} },
    { credentials: CREDENTIALS.sheets, alwaysOutputData: true, ...SHEETS_RETRY },
  );
  wf.add(
    'Read CRM',
    'n8n-nodes-base.googleSheets',
    4.7,
    [660, 0],
    { documentId: sheetDoc(SHEET_ID), sheetName: sheetTab('Inbox'), options: {} },
    { credentials: CREDENTIALS.sheets, executeOnce: true, alwaysOutputData: true, ...SHEETS_RETRY },
  );
  wf.codeNode('Build digest', 'digest/build-digest.js', [880, 0]);
  wf.add(
    'Send digest',
    'n8n-nodes-base.telegram',
    1.2,
    [1100, 0],
    {
      resource: 'message',
      operation: 'sendMessage',
      chatId: '={{ $json.chat_id }}',
      text: '={{ $json.text }}',
      additionalFields: { parse_mode: 'HTML', appendAttribution: false, disable_web_page_preview: true },
    },
    { credentials: CREDENTIALS.telegram },
  );

  wf.chain('Every morning', 'Load settings', 'Read brands', 'Read CRM', 'Build digest', 'Send digest');
  return wf.toJSON();
}
