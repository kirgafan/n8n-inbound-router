// Builds workflows/*.json from src/workflows/*.mjs + src/code/**/*.js.
//   node scripts/build.mjs          write the files
//   node scripts/build.mjs --check  fail if workflows/ is out of date (CI)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT } from './lib/code.mjs';
import { buildAll, checkNodeReferences } from './lib/build-workflows.mjs';

const check = process.argv.includes('--check');
const outDir = join(ROOT, 'workflows');
mkdirSync(outDir, { recursive: true });

const problems = [];
let stale = 0;
for (const { file, workflow, json } of buildAll()) {
  problems.push(...checkNodeReferences(workflow));
  const path = join(outDir, file);
  const current = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : '';
  if (check) {
    if (current !== json) {
      stale += 1;
      console.error(`✗ ${file} is out of date, run: npm run build`);
    }
  } else {
    writeFileSync(path, json);
    console.log(`✓ ${file}  (${workflow.nodes.length} nodes)`);
  }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
if (stale) process.exit(1);
if (check) console.log('✓ workflows/ is up to date');
