// Runs the JavaScript of an n8n Code node outside n8n, with the globals the
// node uses mocked: $input, $('Node name'), $env. Used by the tests and the
// eval script, so they exercise exactly the code that ships in the workflows.
import { assembleCode } from './code.mjs';

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function toItems(list) {
  return (list ?? []).map((entry) => (entry && typeof entry === 'object' && 'json' in entry ? entry : { json: entry }));
}

function accessor(list) {
  const all = toItems(list);
  return {
    all: () => all,
    first: () => all[0],
    last: () => all[all.length - 1],
  };
}

/**
 * @param {string} file  path under src/code, e.g. "process/match-brand.js"
 * @param {object} opts
 * @param {Array}  opts.input     items arriving at the node (plain objects or {json})
 * @param {object} opts.nodes     outputs of earlier nodes: { 'Node name': [items] }
 * @param {object} opts.env       environment variables visible through $env
 * @param {boolean} opts.blockEnv simulate N8N_BLOCK_ENV_ACCESS_IN_NODE=true
 * @param {object} opts.staticData workflow static data, mutated in place like in n8n
 * @returns {Promise<Array<{json: object}>>}
 */
export async function runCode(file, { input = [], nodes = {}, env = {}, blockEnv = false, staticData = {} } = {}) {
  const $input = accessor(input);
  const $ = (name) => {
    if (!(name in nodes)) throw new Error(`Code references node "${name}" which the caller did not provide`);
    return accessor(nodes[name]);
  };
  const $env = blockEnv
    ? new Proxy({}, { get: () => { throw new Error('access to env vars denied'); } })
    : { ...env };
  const $getWorkflowStaticData = () => staticData;
  const run = new AsyncFunction('$input', '$', '$env', '$getWorkflowStaticData', assembleCode(file));
  const output = await run($input, $, $env, $getWorkflowStaticData);
  if (!Array.isArray(output)) throw new Error(`${file} must return an array of items`);
  return output;
}

export const json = (items) => items.map((item) => item.json);
