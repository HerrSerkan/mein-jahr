// Nach jeder Änderung ausführen: node tests/version.mjs  (mit --check nur prüfen)
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const root = new URL('../', import.meta.url), sw = readFileSync(new URL('sw.js', root), 'utf8');
const files = ['index.html', ...sw.match(/FILES = \[(.*?)\]/s)[1].match(/'([^']+)'/g).map((s) => s.slice(1, -1)).filter((f) => f !== './')];
const h = createHash('sha256'); for (const f of files) h.update(readFileSync(new URL(f, root)));
const v = h.digest('hex').slice(0, 10), next = sw.replace(/VERSION = '[^']*'/, `VERSION = '${v}'`);
if (process.argv.includes('--check')) { if (next !== sw) { console.error('Version veraltet: node tests/version.mjs ausführen'); process.exit(1); } }
else writeFileSync(new URL('sw.js', root), next);
console.log('Version', v);
