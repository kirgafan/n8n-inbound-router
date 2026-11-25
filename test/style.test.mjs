import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { ROOT } from '../scripts/lib/code.mjs';

// House style: plain hyphens everywhere. Em dashes and en dashes read as
// machine-written text, in docs as much as in the drafts customers receive.
const DASHES = /[\u2013\u2014]/;

function textFiles(dir) {
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (['.git', 'node_modules'].includes(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files.push(...textFiles(path));
    else files.push(path);
  }
  return files;
}

test('project text uses plain hyphens, never em or en dashes', () => {
  const offenders = [];
  for (const file of textFiles(ROOT)) {
    readFileSync(file, 'utf8')
      .split('\n')
      .forEach((line, index) => {
        if (DASHES.test(line)) offenders.push(`${relative(ROOT, file)}:${index + 1}`);
      });
  }
  assert.deepEqual(offenders, [], `replace these dashes with "-": ${offenders.join(', ')}`);
});
