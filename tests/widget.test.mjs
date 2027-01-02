// Prüft das Scriptable-Widget mit nachgebauten Scriptable-Bausteinen (kein Ersatz für einen Test auf dem iPhone).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
const root = new URL('../', import.meta.url), AsyncFn = (async () => {}).constructor;
const code = readFileSync(new URL('widget/mein-jahr-widget.js', root), 'utf8');
const day = new Date(), iso = (d) => [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'), T = iso(day), next = new Date(day); next.setDate(next.getDate() + 1);
const records = [
  { id: 'h_2027-01_aaaa', u: 1, name: 'HHH', freq: 'day', start: '2026-01-01', end: null, sort: 1 }, { id: 'h_2027-01_bbbb', u: 1, name: 'III', freq: 'day', start: '2026-01-01', end: null, sort: 2 },
  { id: `c_${T}_h_2027-01_aaaa`, u: 1, h: 'h_2027-01_aaaa', date: T, on: true }, { id: 'd_2027-01_tttt', u: 1, title: 'TTT', date: T, done: true },
  { id: 'f_2027-01_mmmm', u: 1, name: 'MMM', prep: true }, { id: 'l_2027-01_llll', u: 1, day: (next.getDay() + 6) % 7, n: 1, len: 1, f: 'f_2027-01_mmmm' }
];
async function run({ family, inWidget = true, key = '{"repo":"a/b","token":"t"}', status = 200, paste } = {}) {
  const out = { texts: [], auth: null, shown: null }, keys = new Map(key ? [['mein-jahr-zugang', key]] : []), files = new Map();
  const stack = () => new Proxy({ addText: (t) => { out.texts.push(t); return { centerAlignText() {} }; }, addStack: stack, addSpacer() {}, presentMedium: async () => { out.shown = 'vorschau'; } }, { get: (o, k) => k in o ? o[k] : () => {}, set: () => true });
  const S = {
    Color: class {}, Size: class { constructor(w, h) { assert.ok(Number.isFinite(w) && w >= 0 && Number.isFinite(h)); } }, ListWidget: function () { return stack(); }, Font: new Proxy({}, { get: () => () => ({}) }),
    FileManager: { local: () => ({ joinPath: (a, b) => a + '/' + b, documentsDirectory: () => '', fileExists: (f) => files.has(f), createDirectory() {}, writeString: (f, t) => files.set(f, t), readString: (f) => files.get(f) }) },
    Keychain: { contains: (k) => keys.has(k), get: (k) => keys.get(k), set: (k, v) => keys.set(k, v), remove: (k) => keys.delete(k) }, Data: { fromBase64String: (s) => ({ toRawString: () => Buffer.from(s, 'base64').toString() }) },
    Request: class { constructor(u) { this.url = u; } async loadString() { const api = this.url.startsWith('https://api.github.com/'); this.response = { statusCode: api ? status : 200 }; if (api) { out.auth = this.headers.Authorization; return JSON.stringify({ records }); } const f = new URL(this.url.replace('https://herrserkan.github.io/mein-jahr/', ''), root); assert.ok(existsSync(f)); return readFileSync(f, 'utf8'); } },
    Alert: class { addSecureTextField() {} addAction() {} addCancelAction() {} async presentAlert() { return 0; } textFieldValue() { return paste; } },
    config: { runsInWidget: inWidget, widgetFamily: family }, Script: { setWidget: () => { out.shown = 'widget'; }, complete() {} }
  };
  await new AsyncFn(...Object.keys(S), code)(...Object.values(S)); out.keys = keys; return out;
}
test('Widget zeigt in allen Größen den Stand von heute', async () => {
  for (const family of ['small', 'medium', 'large']) { const o = await run({ family }), t = o.texts.join('|'); assert.equal(o.shown, 'widget'); assert.match(t, /1\|\/2/); assert.match(t, /1 von 2 Aufgaben/); assert.equal(o.auth, 'Bearer t'); if (family !== 'small') { assert.match(t, /Vorbereitung: MMM/); assert.match(t, /III/); assert.ok(!t.includes('HHH') && !t.includes('TTT')); } }
  assert.match((await run({ family: 'accessoryRectangular' })).texts.join(), /1 von 2 geschafft/); assert.match((await run({ family: 'accessoryCircular' })).texts.join(), /1\/2/);
});
test('Widget verbinden, falscher Code, abgelaufener Zugang', async () => {
  const good = await run({ inWidget: false, key: null, paste: btoa('{"repo":"a/b","token":"neu"}') }); assert.equal(good.auth, 'Bearer neu'); assert.equal(good.shown, 'vorschau');
  assert.equal((await run({ inWidget: false, key: null, paste: 'MJ1.abc' })).keys.size, 0);
  const old = await run({ family: 'small', status: 401 }); assert.match(old.texts.join(), /Zugang abgelaufen/); assert.equal(old.keys.size, 0);
  assert.match((await run({ family: 'small', key: null })).texts.join(), /starte das Skript/);
});
