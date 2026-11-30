import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildAll, checkNodeReferences } from '../scripts/lib/build-workflows.mjs';
import { CREDENTIALS, IDS } from '../scripts/lib/workflow.mjs';

const built = buildAll();

// Node types and versions verified against n8n 2.49 (see docker-compose.yml).
const KNOWN_NODES = {
  'n8n-nodes-base.code': [2],
  'n8n-nodes-base.stickyNote': [1],
  'n8n-nodes-base.gmailTrigger': [1.4],
  'n8n-nodes-base.gmail': [2.2],
  'n8n-nodes-base.webhook': [2.2],
  'n8n-nodes-base.respondToWebhook': [1.5],
  'n8n-nodes-base.if': [2.4],
  'n8n-nodes-base.executeWorkflow': [1.3],
  'n8n-nodes-base.executeWorkflowTrigger': [1.1],
  'n8n-nodes-base.googleSheets': [4.7],
  'n8n-nodes-base.googleDocs': [2],
  'n8n-nodes-base.removeDuplicates': [2],
  'n8n-nodes-base.httpRequest': [4.5],
  'n8n-nodes-base.telegram': [1.2],
  'n8n-nodes-base.scheduleTrigger': [1.4],
  'n8n-nodes-base.errorTrigger': [1],
  'n8n-nodes-base.manualTrigger': [1],
  'n8n-nodes-base.readWriteFile': [1.1],
  'n8n-nodes-base.extractFromFile': [1.2],
};

test('workflows/*.json are up to date with src/ (run `npm run build`)', () => {
  for (const { file, json } of built) {
    const onDisk = readFileSync(new URL(`../workflows/${file}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
    assert.equal(onDisk, json, `${file} is stale`);
  }
});

test('only known node types and versions are used', () => {
  for (const { workflow } of built) {
    for (const node of workflow.nodes) {
      assert.ok(KNOWN_NODES[node.type], `${workflow.name} › ${node.name}: unexpected node type ${node.type}`);
      assert.ok(
        KNOWN_NODES[node.type].includes(node.typeVersion),
        `${workflow.name} › ${node.name}: ${node.type} v${node.typeVersion}`,
      );
    }
  }
});

test('connections and $() references point at existing nodes', () => {
  for (const { workflow } of built) {
    assert.deepEqual(checkNodeReferences(workflow), []);
    const names = new Set(workflow.nodes.map((node) => node.name));
    for (const [from, outputs] of Object.entries(workflow.connections)) {
      assert.ok(names.has(from), `${workflow.name}: connection from unknown node ${from}`);
      for (const targets of outputs.main) for (const target of targets) assert.ok(names.has(target.node));
    }
  }
});

test('every non-note node is connected; the error workflow is set', () => {
  for (const { workflow } of built) {
    const linked = new Set();
    for (const [from, outputs] of Object.entries(workflow.connections)) {
      linked.add(from);
      for (const targets of outputs.main) for (const target of targets) linked.add(target.node);
    }
    for (const node of workflow.nodes) {
      if (node.type === 'n8n-nodes-base.stickyNote') continue;
      assert.ok(linked.has(node.name), `${workflow.name} › ${node.name} is not connected`);
    }
    if (workflow.id !== IDS.errors && workflow.id !== IDS.setup) {
      assert.equal(workflow.settings.errorWorkflow, IDS.errors, `${workflow.name} has no error workflow`);
    }
  }
});

test('Code nodes are fully assembled and parse as JavaScript', () => {
  const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
  for (const { workflow } of built) {
    for (const node of workflow.nodes.filter((n) => n.type === 'n8n-nodes-base.code')) {
      const code = node.parameters.jsCode;
      assert.doesNotMatch(code, /@include/, `${node.name} still contains an @include directive`);
      assert.doesNotThrow(() => new AsyncFunction('$input', '$', '$env', code), `${node.name} has a syntax error`);
    }
  }
});

test('Google Sheets: rows are appended server-side and every routine Sheets call retries', () => {
  const processFlow = built.find(({ workflow }) => workflow.id === IDS.process).workflow;
  const node = (name) => processFlow.nodes.find((n) => n.name === name);
  // Without useAppend n8n writes to a precomputed row, and parallel runs overwrite each other.
  assert.equal(node('Log to CRM').parameters.options.useAppend, true);
  for (const { workflow } of built.filter(({ workflow: w }) => [IDS.process, IDS.digest].includes(w.id))) {
    for (const sheets of workflow.nodes.filter((n) => n.type === 'n8n-nodes-base.googleSheets')) {
      assert.equal(sheets.retryOnFail, true, `${workflow.name} › ${sheets.name} retries a 429`);
    }
  }
});

test('process: duplicates stop before any Sheets read or Claude call', () => {
  const processFlow = built.find(({ workflow }) => workflow.id === IDS.process).workflow;
  const dedup = processFlow.nodes.find((n) => n.name === 'Skip if already processed');
  assert.equal(dedup.type, 'n8n-nodes-base.removeDuplicates');
  assert.equal(dedup.parameters.operation, 'removeItemsSeenInPreviousExecutions');
  assert.equal(dedup.parameters.dedupeValue, '={{ $json.message.message_id }}');
  assert.deepEqual(processFlow.connections['Load settings'].main[0].map((c) => c.node), ['Skip if already processed']);
  assert.deepEqual(processFlow.connections['Skip if already processed'].main[0].map((c) => c.node), ['Brands from cache']);
});

test('credentials reference the ids created by `npm run provision`', () => {
  const known = new Map(Object.values(CREDENTIALS).map((entry) => Object.entries(entry)[0]).map(([type, ref]) => [type, ref.id]));
  for (const { workflow } of built) {
    for (const node of workflow.nodes) {
      for (const [type, ref] of Object.entries(node.credentials ?? {})) {
        assert.equal(ref.id, known.get(type), `${workflow.name} › ${node.name}: ${type}`);
      }
    }
  }
});

test('no secrets or personal ids are baked into the workflows', () => {
  for (const { file, json } of built) {
    assert.doesNotMatch(json, /sk-ant-[A-Za-z0-9]/, `${file} contains an API key`);
    assert.doesNotMatch(json, /\d{8,10}:[A-Za-z0-9_-]{30,}/, `${file} contains a Telegram bot token`);
    assert.doesNotMatch(json, /docs\.google\.com\/spreadsheets\/d\/[A-Za-z0-9_-]{20,}/, `${file} contains a sheet id`);
  }
});
