// Verschlüsselt Einträge für die App und hängt sie an post.json an. Die Eingabe muss außerhalb des Repositorys liegen.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url)), src = resolve(process.argv[2] || '');
if (!process.argv[2] || src.startsWith(root)) { console.error('Datei außerhalb des Repositorys angeben, sonst landet Klartext in der Öffentlichkeit.'); process.exit(1); }
const Post = new Function(readFileSync(root + 'js/post.js', 'utf8') + ';return Post')();
const data = JSON.parse(readFileSync(src, 'utf8')), box = JSON.parse(readFileSync(root + 'post.json', 'utf8'));
box.items.push(await Post.seal(readFileSync(root + 'post-code.txt', 'utf8'), { records: data.records || [], patches: data.patches || [] }));
writeFileSync(root + 'post.json', JSON.stringify(box, null, 1) + '\n');
console.log('Eingeworfen:', (data.records || []).length, 'Einträge,', (data.patches || []).length, 'Änderungen');
