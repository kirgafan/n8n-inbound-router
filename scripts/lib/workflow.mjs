// Tiny builder for n8n workflow JSON, so workflow definitions stay readable
// and node ids / connections are generated consistently.
import { createHash } from 'node:crypto';
import { assembleCode } from './code.mjs';

export const IDS = {
  intake: 'routerIntake0001',
  process: 'routerProcess001',
  digest: 'routerDigest0001',
  errors: 'routerErrors0001',
  setup: 'routerSetup00001',
};

// Credentials created by `npm run provision` (scripts/provision.mjs) use these
// fixed ids, so imported workflows are wired to them without clicking around.
export const CREDENTIALS = {
  gmail: { gmailOAuth2: { id: 'rtrGmail00000001', name: 'Gmail · Inbound Router' } },
  sheets: { googleSheetsOAuth2Api: { id: 'rtrSheets0000001', name: 'Google Sheets · Inbound Router' } },
  docs: { googleDocsOAuth2Api: { id: 'rtrDocs000000001', name: 'Google Docs · Inbound Router' } },
  anthropic: { anthropicApi: { id: 'rtrAnthropic0001', name: 'Anthropic · Inbound Router' } },
  telegram: { telegramApi: { id: 'rtrTelegram00001', name: 'Telegram · Inbound Router' } },
};

function uuidFrom(text) {
  const hex = createHash('sha256').update(text).digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function createWorkflow({ id, name, settings = {} }) {
  const nodes = [];
  const connections = {};

  function add(nodeName, type, typeVersion, position, parameters = {}, extra = {}) {
    if (nodes.some((node) => node.name === nodeName)) throw new Error(`duplicate node name: ${nodeName}`);
    nodes.push({
      parameters,
      id: uuidFrom(`${id}:${nodeName}`),
      name: nodeName,
      type,
      typeVersion,
      position,
      ...extra,
    });
    return nodeName;
  }

  function codeNode(nodeName, file, position, extra = {}) {
    return add(
      nodeName,
      'n8n-nodes-base.code',
      2,
      position,
      { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: assembleCode(file) },
      extra,
    );
  }

  function note(key, content, position, { width = 320, height = 200, color = 7 } = {}) {
    return add(`Note · ${key}`, 'n8n-nodes-base.stickyNote', 1, position, { content, width, height, color });
  }

  // IF node that routes on a boolean expression (output 0 = true, 1 = false).
  function ifTrue(nodeName, position, expression) {
    return add(nodeName, 'n8n-nodes-base.if', 2.4, position, {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 4 },
        conditions: [
          {
            id: uuidFrom(`${id}:${nodeName}:condition`),
            leftValue: expression,
            rightValue: '',
            operator: { type: 'boolean', operation: 'true', singleValue: true },
          },
        ],
        combinator: 'and',
      },
      looseTypeValidation: false,
      options: {},
    });
  }

  function connect(from, to, { output = 0, input = 0 } = {}) {
    for (const nodeName of [from, to]) {
      if (!nodes.some((node) => node.name === nodeName)) throw new Error(`unknown node in connection: ${nodeName}`);
    }
    connections[from] ??= { main: [] };
    const outputs = connections[from].main;
    while (outputs.length <= output) outputs.push([]);
    outputs[output].push({ node: to, type: 'main', index: input });
  }

  function chain(...names) {
    for (let i = 0; i < names.length - 1; i += 1) connect(names[i], names[i + 1]);
  }

  function toJSON() {
    return {
      id,
      name,
      nodes,
      connections,
      settings: { executionOrder: 'v1', ...settings },
      pinData: {},
      active: false,
      meta: { templateCredsSetupCompleted: false },
      tags: [],
    };
  }

  return { add, codeNode, note, ifTrue, connect, chain, toJSON };
}

// Google Sheets answers 429 when the per-minute quota is used up, and the
// Sheets node does not retry that on its own.
export const SHEETS_RETRY = { retryOnFail: true, maxTries: 5, waitBetweenTries: 5000 };

// Google Sheets helpers (resource locators by id / by tab name).
export const sheetDoc = (expression) => ({ __rl: true, mode: 'id', value: expression });
export const sheetTab = (tabName) => ({ __rl: true, mode: 'name', value: tabName });
