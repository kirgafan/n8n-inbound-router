// Inbound Router · Error alerts: the error workflow of the other router
// workflows. Posts failed executions to Telegram.
import { CREDENTIALS, IDS, createWorkflow } from '../../scripts/lib/workflow.mjs';

export default function errors() {
  const wf = createWorkflow({ id: IDS.errors, name: 'Inbound Router · Error alerts' });

  wf.note(
    'errors',
    '## Error alerts\nThe other router workflows use this one as their error workflow. Each failed execution becomes a Telegram message with the node, the error and a link to the execution.',
    [-80, -240],
    { width: 480, height: 200, color: 3 },
  );
  wf.add('On workflow error', 'n8n-nodes-base.errorTrigger', 1, [0, 0], {});
  wf.codeNode('Format error', 'errors/format-error.js', [220, 0]);
  wf.add(
    'Send alert',
    'n8n-nodes-base.telegram',
    1.2,
    [440, 0],
    {
      resource: 'message',
      operation: 'sendMessage',
      chatId: '={{ $json.chat_id }}',
      text: '={{ $json.text }}',
      additionalFields: { parse_mode: 'HTML', appendAttribution: false, disable_web_page_preview: true },
    },
    { credentials: CREDENTIALS.telegram },
  );
  wf.chain('On workflow error', 'Format error', 'Send alert');
  return wf.toJSON();
}
