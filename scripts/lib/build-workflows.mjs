// Shared by scripts/build.mjs and the tests: builds every workflow in memory.
import setup from '../../src/workflows/setup.mjs';
import intake from '../../src/workflows/intake.mjs';
import processMessage from '../../src/workflows/process.mjs';
import digest from '../../src/workflows/digest.mjs';
import errors from '../../src/workflows/errors.mjs';

export const WORKFLOWS = [
  ['00-setup.json', setup],
  ['01-intake.json', intake],
  ['02-process-message.json', processMessage],
  ['03-daily-digest.json', digest],
  ['04-error-alerts.json', errors],
];

export function buildAll() {
  return WORKFLOWS.map(([file, build]) => {
    const workflow = build();
    return { file, workflow, json: `${JSON.stringify(workflow, null, 2)}\n` };
  });
}

// Every $('Node name') used in code or expressions must exist in the workflow.
export function checkNodeReferences(workflow) {
  const names = new Set(workflow.nodes.map((node) => node.name));
  const problems = [];
  for (const node of workflow.nodes) {
    const text = JSON.stringify(node.parameters);
    for (const match of text.matchAll(/\$\(\\?['"]([^'"\\]+)\\?['"]\)/g)) {
      if (!names.has(match[1])) problems.push(`${workflow.name} › ${node.name}: unknown node $('${match[1]}')`);
    }
  }
  return problems;
}
