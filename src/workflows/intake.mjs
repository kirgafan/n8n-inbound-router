// Inbound Router · Intake: the two entry points, Gmail and the form webhook.
// Every message is normalised to one format and handed to "Process message",
// one sub-execution per message.
import { CREDENTIALS, IDS, createWorkflow } from '../../scripts/lib/workflow.mjs';

export default function intake() {
  const wf = createWorkflow({
    id: IDS.intake,
    name: 'Inbound Router · Intake',
    settings: { errorWorkflow: IDS.errors, callerPolicy: 'workflowsFromSameOwner' },
  });

  wf.note(
    'intake',
    '## Intake\nGmail is checked every minute. Auto-replies, bounces and bulk mail are dropped before any AI call.\n\nThe form webhook takes `POST /webhook/inbound` with an `X-Router-Token` header and accepts Tally payloads or the generic JSON format. It answers in under a second (Tally waits at most 10 s) and the processing continues after that.\n\nBoth paths produce the same message format, and each message runs as its own execution of Process message.',
    [-460, -140],
    { width: 400, height: 380, color: 5 },
  );

  wf.add(
    'New email',
    'n8n-nodes-base.gmailTrigger',
    1.4,
    [0, 0],
    {
      pollTimes: { item: [{ mode: 'everyMinute' }] },
      simple: false,
      filters: { labelIds: ['INBOX'], readStatus: 'both' },
      options: {},
    },
    { credentials: CREDENTIALS.gmail },
  );
  wf.codeNode('Normalize email', 'intake/normalize-email.js', [240, 0]);

  wf.add(
    'Form webhook',
    'n8n-nodes-base.webhook',
    2.2,
    [0, 300],
    { httpMethod: 'POST', path: 'inbound', responseMode: 'responseNode', options: {} },
    { webhookId: '6f1d3c2a-8b54-4e0f-9c71-2d8e5a4b7f10' },
  );
  wf.codeNode('Check token & normalize', 'intake/normalize-webhook.js', [240, 300]);
  wf.add('Respond to sender', 'n8n-nodes-base.respondToWebhook', 1.5, [480, 300], {
    respondWith: 'json',
    responseBody: '={{ JSON.stringify($json.response) }}',
    options: { responseCode: '={{ $json.status }}' },
  });
  wf.ifTrue('Accepted?', [700, 300], '={{ $json.accepted }}');

  wf.add(
    'Process each message',
    'n8n-nodes-base.executeWorkflow',
    1.3,
    [960, 120],
    {
      source: 'database',
      workflowId: {
        __rl: true,
        mode: 'id',
        value: IDS.process,
        cachedResultName: 'Inbound Router · Process message',
      },
      workflowInputs: {
        mappingMode: 'defineBelow',
        value: {},
        matchingColumns: [],
        schema: [],
        attemptToConvertTypes: false,
        convertFieldsToString: true,
      },
      mode: 'each',
      options: { waitForSubWorkflow: true },
    },
    // One failing message must not stop the others; the failed sub-execution
    // reports itself through the error workflow.
    { onError: 'continueRegularOutput' },
  );

  wf.chain('New email', 'Normalize email', 'Process each message');
  wf.chain('Form webhook', 'Check token & normalize', 'Respond to sender', 'Accepted?');
  wf.connect('Accepted?', 'Process each message', { output: 0 });

  return wf.toJSON();
}
