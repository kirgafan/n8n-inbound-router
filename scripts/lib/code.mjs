// Assembles the JavaScript of an n8n Code node from src/code/<file>.
// Two directives keep shared helpers in one place:
//   // @include lib/text.js                       inlines src/code/lib/text.js
//   // @include-json config/brands.json as BRANDS   becomes `const BRANDS = [...];`
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CODE_DIR = join(ROOT, 'src', 'code');

export function assembleCode(file, seen = new Set()) {
  const path = join(CODE_DIR, file);
  if (seen.has(path)) return '';
  seen.add(path);
  const source = readFileSync(path, 'utf8').replace(/\r\n/g, '\n');
  return source
    .split('\n')
    .map((line) => {
      const include = line.match(/^\s*\/\/ @include (\S+)\s*$/);
      if (include) return assembleCode(include[1], seen).trimEnd();
      const json = line.match(/^\s*\/\/ @include-json (\S+) as (\w+)\s*$/);
      if (json) {
        const data = JSON.parse(readFileSync(join(ROOT, json[1]), 'utf8'));
        return `// from ${json[1]}\nconst ${json[2]} = ${JSON.stringify(data, null, 2)};`;
      }
      return line;
    })
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .concat('\n');
}
