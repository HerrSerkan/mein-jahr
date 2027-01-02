// Aufruf: node --test tests/   (braucht Playwright mit Chromium)
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');

const root = new URL('../', import.meta.url);
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', png: 'image/png', webmanifest: 'application/manifest+json' };
let srv, base, br;
before(async () => {
  srv = http.createServer((q, r) => {
    const p = decodeURIComponent(q.url.split('?')[0]).slice(1) || 'index.html';
    try { const b = readFileSync(new URL(p, root)); r.writeHead(200, { 'Content-Type': TYPES[p.split('.').pop()] || 'text/plain' }); r.end(b); } catch (e) { r.writeHead(404); r.end(); }
  });
  await new Promise((ok) => srv.listen(0, ok)); base = 'http://localhost:' + srv.address().port + '/';
  br = await chromium.launch();
});
after(async () => { await br.close(); srv.close(); assert.deepEqual(errors, [], 'Skriptfehler'); });

const errors = [];
async function device({ time = '2027-01-01T10:00:00', init, github, sw = 'block' } = {}) {
  const ctx = await br.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'Europe/Berlin', serviceWorkers: sw, hasTouch: true });
  if (github) await ctx.route('https://api.github.com/**', (route) => github.handle(route));
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  if (time) await p.clock.install({ time: new Date(time + '+01:00') });
  if (init) await p.addInitScript(init);
  await p.goto(base); await p.waitForSelector('html[data-ready]');
  return p;
}
const tab = (p, n) => p.locator('#nav').getByRole('button', { name: n, exact: true }).click();
const btn = (p, n) => p.getByRole('button', { name: n, exact: true });
async function habit(p, name, week) {
  const first = btn(p, 'Gewohnheit anlegen');
  await first.or(btn(p, 'Bearbeiten')).waitFor(); // erst nach dem Laden
  if (await first.count()) await first.click(); else { await btn(p, 'Bearbeiten').click(); await btn(p, 'Neue Gewohnheit').click(); }
  await p.getByLabel('Name').fill(name);
  if (week) { await btn(p, 'Pro Woche').click(); for (let i = 3; i > week; i--) await btn(p, 'Weniger').click(); }
  await btn(p, 'Sichern').click();
  if (await btn(p, 'Fertig').count()) await btn(p, 'Fertig').click();
}
const big = (p) => p.locator('.big').innerText();
const streak = (p) => p.locator('.streak b').innerText();
const shows = async (p, want, why) => { for (let i = 0; i < 40; i++) { if ((await big(p)).replace(/\s/g, '') === want) return; await p.waitForTimeout(50); } assert.equal((await big(p)).replace(/\s/g, ''), want, why); };

// GitHub-Nachbau: eine Datei mit sha, ETag und Konflikt
function fakeGitHub({ priv = true } = {}) {
  const g = { file: null, sha: 0, offline: false, puts: 0, conflicts: 0, async handle(route) {
    const q = route.request(), cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': 'etag' };
    const send = (status, body, h = {}) => route.fulfill({ status, headers: { ...cors, ...h }, body: body === undefined ? '' : JSON.stringify(body) });
    if (g.offline) return route.abort();
    if (q.method() === 'OPTIONS') return send(204);
    if (q.headers().authorization !== 'Bearer schluessel') return send(401, {});
    if (!q.url().includes('/contents/')) return send(200, { private: priv });
    if (q.method() === 'GET') {
      if (!g.file) return send(404, {});
      if (q.headers()['if-none-match'] === `"${g.sha}"`) return send(304);
      return send(200, { sha: String(g.sha), size: g.file.length, content: g.file }, { etag: `"${g.sha}"` });
    }
    const b = q.postDataJSON();
    if (g.file ? b.sha !== String(g.sha) : b.sha) { g.conflicts++; return send(409, {}); }
    g.file = b.content; g.sha++; g.puts++; return send(200, { content: { sha: String(g.sha) } });
  } };
  return g;
}
async function link(p) {
  await p.evaluate(() => { GitHubSync.POLL = 500; GitHubSync.DEBOUNCE = 100; }); // sonst 10 s und 1,2 s
  await btn(p, 'Einstellungen').click(); await btn(p, 'Erstes Gerät einrichten').click();
  await p.getByLabel('Repository').fill('ich/daten'); await p.getByLabel('Zugangsschlüssel').fill('schluessel'); await btn(p, 'Verbinden').click();
}

describe('App', { concurrency: 4 }, () => {
test('Abstände nur 2, 3, 5, 8, 13, 21, 34 px; keine fremden Farben für Flächen', () => {
  const css = readFileSync(new URL('app.css', root), 'utf8').replace(/\/\*.*?\*\//gs, '').replace(/url\("data.*?"\)/g, '');
  const bad = [];
  for (const m of css.matchAll(/(?:^|[;{\s])(padding|margin|gap|(?:padding|margin)-\w+)\s*:\s*([^;}]+)/g)) for (const n of m[2].matchAll(/(\d+)px/g)) if (![0, 2, 3, 5, 8, 13, 21, 34].includes(+n[1])) bad.push(m[0].trim());
  assert.deepEqual(bad, []);
});

test('Start leer: keine erfundenen Inhalte', async () => {
  const p = await device();
  await shows(p, '0/0'); assert.equal(await streak(p), '0');
  assert.match(await p.locator('h1').innerText(), /Heute, 1\. Januar/);
  await tab(p, 'Ziele');
  const t = await p.locator('#main').innerText();
  for (const c of ['Meine Top 3', 'Persönliches', 'Gesundheit', 'Karriere', 'Finanzen', 'Beziehungen', 'Persönliches Wachstum']) assert.ok(t.includes(c), c);
  assert.ok((await btn(p, 'Ziel speichern').boundingBox()).height >= 44);
});

test('Gewohnheiten: abhaken, rückgängig, Serie, x-mal pro Woche, bleibt nach Neuladen, Löschen behält Verlauf', async () => {
  const p = await device();
  await habit(p, 'AAA'); await habit(p, 'BBB'); await habit(p, 'CCC', 1);
  const c = p.locator('[data-act=habit]');
  await c.nth(0).click(); await shows(p, '1/3');
  await c.nth(0).click(); await shows(p, '0/3');
  for (const i of [0, 1, 2]) await c.nth(i).click();
  await shows(p, '3/3'); assert.equal(await streak(p), '1');
  await p.reload(); await p.waitForSelector('.segs i.on');
  await shows(p, '3/3');
  await p.clock.setSystemTime(new Date('2027-01-02T08:00:00+01:00')); await p.clock.runFor(21000);
  assert.match(await p.locator('h1').innerText(), /2\. Januar/);
  await shows(p, '0/2', 'Wochenziel erreicht zählt nicht mehr'); assert.equal(await streak(p), '1');
  await c.nth(0).click(); await c.nth(1).click(); await shows(p, '2/2'); assert.equal(await streak(p), '2');
  await btn(p, 'Bearbeiten').click(); await p.locator('[data-act=editHabit]').first().click(); await btn(p, 'Gewohnheit löschen').click(); await btn(p, 'Löschen').click(); await btn(p, 'Fertig').click();
  assert.equal(await c.count(), 2);
  await tab(p, 'Übersicht'); assert.match(await p.locator('#main').innerText(), /AAA/);
});

test('Gewohnheit an festen Tagen: nur dann sichtbar, Serie bleibt unberührt, Übersicht zählt nur diese Tage', async () => {
  const p = await device({ time: '2027-01-07T10:00:00' }); // Donnerstag
  await habit(p, 'AAA'); await btn(p, 'Bearbeiten').click(); await btn(p, 'Neue Gewohnheit').click(); await p.getByLabel('Name').fill('BBB'); await btn(p, 'Feste Tage').click(); await btn(p, 'Sichern').click();
  await p.getByText('Wähle mindestens einen Tag.').waitFor();
  for (const d of ['Sonntag', 'Montag', 'Dienstag', 'Mittwoch', 'Donnerstag']) await btn(p, d).click(); await btn(p, 'Sichern').click(); await p.getByText('Mo, Di, Mi, Do, So').waitFor(); await btn(p, 'Fertig').click();
  await shows(p, '0/2'); await p.locator('[data-act=habit]', { hasText: 'AAA' }).click(); await shows(p, '1/2'); assert.equal(await streak(p), '1');
  await p.clock.setSystemTime(new Date('2027-01-08T10:00:00+01:00')); await p.clock.runFor(21000); await shows(p, '0/1');
  await p.clock.setSystemTime(new Date('2027-01-10T10:00:00+01:00')); await p.clock.runFor(21000); await shows(p, '0/2');
  await tab(p, 'Übersicht'); assert.match(await p.locator('#main').innerText(), /BBB\s*0 von 5/);
});

test('Stundenplan: Vorbereitung am Tag davor, Sport nicht, Ferien frei, Haken einzeln und zusammen', async () => {
  const p = await device({ time: '2027-01-10T10:00:00' }); // Sonntag
  await tab(p, 'Woche'); await btn(p, 'Stundenplan').click();
  const lesson = async (day, n, name, noPrep) => {
    await btn(p, `${day}, ${n}. Stunde: Fach eintragen`).click(); const chip = p.locator('#sheets .sheet').getByRole('button', { name, exact: true });
    if (!(await chip.count())) { await btn(p, '+ Fach').click(); await p.locator('#v-name').fill(name); if (noPrep) await p.getByRole('button', { name: 'Muss ich vorbereiten' }).click(); await btn(p, 'Sichern').last().click(); } else await chip.click();
    await btn(p, 'Sichern').click(); await p.locator('#sheets .sheet').waitFor({ state: 'detached' });
  };
  await lesson('Montag', 1, 'MMM'); await lesson('Montag', 2, 'SSS', true); await lesson('Montag', 3, 'MMM'); await lesson('Montag', 4, 'KKK'); await lesson('Dienstag', 1, 'SSS');
  assert.equal(await p.locator('.les').count(), 5);
  await btn(p, 'Montag, 2. Stunde: SSS').click(); await btn(p, 'Beginnt in Stunde: weniger').click(); await btn(p, 'Sichern').click(); await p.getByText('Dort steht schon MMM.').waitFor(); await btn(p, 'Abbrechen').click(); await btn(p, 'Verwerfen').click();
  await tab(p, 'Heute'); await p.getByText('Vorbereitung für Montag').waitFor();
  assert.deepEqual(await p.locator('.prep .sub b').allInnerTexts(), ['MMM', 'KKK']); await p.getByText('0 von 1 erledigt').waitFor();
  await p.locator('.prep .sub').first().click(); await p.getByText('1 von 2 Fächern').waitFor(); await p.getByText('0 von 1 erledigt').waitFor();
  await p.locator('[data-act=prepAll]').click(); await p.getByText('Alle 1 erledigt').waitFor(); await p.locator('[data-act=prepAll]').click(); await p.getByText('0 von 2 Fächern').waitFor();
  await p.clock.setSystemTime(new Date('2027-01-11T10:00:00+01:00')); await p.clock.runFor(21000); assert.match(await p.locator('h1').innerText(), /11/); assert.equal(await p.locator('.prep').count(), 0, 'Dienstag nur Sport');
  await p.clock.setSystemTime(new Date('2027-01-17T10:00:00+01:00')); await p.clock.runFor(21000); await p.getByText('Vorbereitung für Montag').waitFor();
  await tab(p, 'Woche'); await btn(p, 'Stundenplan').click(); await p.getByText('Ferien und freie Tage').click(); await btn(p, 'Hinzufügen').click(); await p.locator('#v-title').fill('FFF'); await p.locator('#v-from').fill('2027-01-18'); await p.locator('#v-to').fill('2027-01-22'); await btn(p, 'Sichern').click(); await btn(p, 'Fertig').click();
  await tab(p, 'Heute'); await p.locator('.prep').waitFor({ state: 'detached' });
});

test('Gewohnheiten sortieren durch Ziehen', async () => {
  const p = await device();
  for (const n of ['AAA', 'BBB', 'CCC']) await habit(p, n);
  await btn(p, 'Bearbeiten').click(); await p.waitForTimeout(500); await p.clock.runFor(500);
  const a = await p.locator('.drag').nth(0).boundingBox(), z = await p.locator('.drag').nth(2).boundingBox();
  await p.mouse.move(a.x + 20, a.y + 20); await p.mouse.down(); await p.mouse.move(a.x + 20, a.y + 60); await p.mouse.move(z.x + 20, z.y + 24); await p.mouse.up();
  await btn(p, 'Fertig').click();
  assert.deepEqual(await p.locator('[data-act=habit] b').allInnerTexts(), ['BBB', 'CCC', 'AAA']);
});

test('Kalender: Termin mit Wiederholung, Monatsansicht, Tagesziel mit Jahresziel, Anzeige unter Heute', async () => {
  const p = await device();
  await tab(p, 'Ziele'); await p.getByLabel('Ziel hinzufügen').fill('ZZZ <b>'); await btn(p, 'Ziel speichern').click();
  assert.equal(await p.locator('[data-act=editGoal]').count(), 0, 'ohne Kategorie nicht speichern');
  await btn(p, 'Gesundheit').click(); await btn(p, 'Ziel speichern').click();
  await p.locator('[data-k=slot-1]').click(); await p.locator('[data-act=setTop]').click();
  assert.equal(await p.locator('[data-k=top] [data-act=editGoal]').count(), 1);
  await tab(p, 'Woche'); assert.match(await p.locator('.head .sub').first().innerText(), /28\. Dezember – 3\. Januar/);
  await p.getByLabel('Neues Tagesziel').fill('TTT'); await p.getByLabel('Jahresziel zuordnen').selectOption({ label: 'ZZZ <b>' }); await btn(p, 'Hinzufügen').click();
  assert.equal(await p.getByLabel('Neues Tagesziel').inputValue(), '');
  await btn(p, 'Termin anlegen').click(); await p.getByLabel('Titel').fill('EEE'); await p.getByLabel('Von').fill('09:30'); await p.getByLabel('Wiederholen').selectOption('w'); await btn(p, 'Sichern').click();
  await btn(p, 'Monat').click(); assert.match(await p.locator('#main').innerText(), /Januar 2027/);
  assert.equal(await p.locator('.month .dots i:not(.t)').count(), 5);
  await tab(p, 'Heute'); const t = await p.locator('[data-k=plan]').innerText(); assert.match(t, /09:30[\s\S]*EEE[\s\S]*TTT/);
  await p.getByText('0 von 1 erledigt').waitFor(); await p.locator('[data-act=todo]').click(); await p.getByText('Alle 1 erledigt').waitFor(); await tab(p, 'Ziele'); assert.match(await p.locator('#main').innerText(), /1 von 1 Tageszielen erledigt/);
});

test('Countdown fürs Jahr und für Ziele, Zähler pro Woche und insgesamt', async () => {
  const p = await device({ time: '2027-01-03T10:00:00' });
  assert.match(await p.locator('.left').innerText(), /Tag 3 von 365\s*Noch 362 Tage/);
  await habit(p, 'AAA');
  await p.evaluate(async () => { const s = new Store(); await s.load(); const h = s.all('h')[0].id; s.put({ id: 'c_2027-01-02_' + h, h, date: '2027-01-02', on: true }); s.put({ id: h, start: '2027-01-01' }); await new Promise((r) => setTimeout(r, 200)); });
  await p.locator('[data-act=habit]').click(); await p.getByText('2× diese Woche').waitFor();
  await p.clock.setSystemTime(new Date('2027-01-04T10:00:00+01:00')); await p.clock.runFor(21000); // Montag: neue Woche
  await p.getByText('0× diese Woche').waitFor();
  await tab(p, 'Übersicht'); assert.match(await p.locator('#main').innerText(), /0 von 7[\s\S]*Insgesamt 2×/);
  await tab(p, 'Ziele'); await btn(p, 'Ziel in Finanzen anlegen').click(); await p.locator('#v-title').fill('ZZZ'); await p.locator('#v-due').fill('2027-01-14'); await btn(p, 'Sichern').click();
  await p.getByText('Noch 10 Tage · bis 14. Jan. 2027').waitFor();
  await p.clock.setSystemTime(new Date('2027-01-15T10:00:00+01:00')); await p.clock.runFor(21000); await tab(p, 'Ziele');
  await p.getByText('Seit 1 Tag fällig').waitFor();
  await p.clock.setSystemTime(new Date('2027-12-31T10:00:00+01:00')); await p.clock.runFor(21000); assert.match(await p.locator('.left').innerText(), /Tag 365 von 365\s*Letzter Tag/);
});

test('Vorschläge holen: kopiert Ziel und Stand, aber kein Journal; ohne Zwischenablage erscheint der Text', async () => {
  const p = await device({ init: () => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { if (window.noClip) throw 0; window.clip = t; } } }); window.open = (u) => { window.opened = u; }; } });
  await habit(p, 'AAA'); await p.locator('[data-act=habit]').click();
  await tab(p, 'Journal'); await p.getByPlaceholder('Überschrift').fill('GEHEIM'); await btn(p, 'Speichern').click();
  await tab(p, 'Ziele'); await btn(p, 'Ziel in Finanzen anlegen').click(); await btn(p, 'Vorschläge holen').click(); assert.equal(await p.evaluate(() => window.clip), undefined);
  await p.locator('#v-title').fill('ZZZ'); await p.locator('#v-due').fill('2027-01-11'); await btn(p, 'Vorschläge holen').click(); await btn(p, 'Claude öffnen').click();
  const t = await p.evaluate(() => window.clip); assert.match(t, /ZZZ\nKategorie: Finanzen\nZeit: Noch 10 Tage[\s\S]*AAA: täglich, diese Woche 1×, insgesamt 1×/); assert.ok(!/GEHEIM|null|undefined/.test(t));
  assert.equal(await p.evaluate(() => window.opened), 'https://claude.ai/new');
  await p.evaluate(() => { window.noClip = true; }); await btn(p, 'Vorschläge holen').click(); assert.match(await p.locator('#v-text').inputValue(), /ZZZ/); await btn(p, 'Fertig').click();
  await btn(p, 'Sichern').click(); await p.locator('[data-act=editGoal]', { hasText: 'ZZZ' }).waitFor();
});

test('Briefkasten: nur diese App liest mit, nichts doppelt, Eigenes und Gelöschtes bleibt, Reflexion wird ergänzt', async () => {
  const box = { items: [] }, Post = new Function(readFileSync(new URL('js/post.js', root), 'utf8') + ';return Post')();
  const p = await device({ time: null, init: () => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.clip = t; } } }); } });
  await p.route('**/post.json*', (r) => r.fulfill({ json: box }));
  const day = await p.evaluate(() => Dates.today()), look = async () => { await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await p.waitForTimeout(400); };
  await habit(p, 'Eigene');
  await btn(p, 'Einstellungen').click(); await btn(p, 'Claude freischalten').click(); await btn(p, 'Code kopieren').click(); await p.getByText('Freigeschaltet', { exact: true }).waitFor(); await btn(p, 'Fertig').click();
  const code = await p.evaluate(() => window.clip); assert.match(code, /^MJ1\.[\w-]{87}$/);
  const u = Date.now(), H = (id, name) => ({ id: 'h_2027-01_' + id, u, name, extra: '', freq: 'day', times: 3, start: day, end: null, sort: 9 });
  box.items.push(await Post.seal(code, { records: [H('aaaa', 'Neu'), H('bbbb', 'eigene '), { id: 'r_2026-00_gut', u, text: 'TTT' }, { id: 's_2027-00_post', u: u + 1e6, code: 'x' }] }));
  box.items.push(await Post.seal((await Post.newKey()).code, { records: [H('cccc', 'Fremd')] }));
  assert.ok(!JSON.stringify(box).includes('Neu'));
  await look(); await p.locator('[data-act=habit]', { hasText: 'Neu' }).waitFor();
  assert.deepEqual(await p.locator('[data-act=habit] b').allInnerTexts(), ['Eigene', 'Neu']);
  box.items.push(await Post.seal(code, { patches: [{ id: 'h_2027-01_aaaa', u: u + 1, set: { name: 'Anders' } }], records: [{ id: 'r_2026-00_gut', u: u + 1, text: 'ZZZ' }] }));
  await look(); await p.locator('[data-act=habit]', { hasText: 'Anders' }).waitFor();
  assert.equal(await p.evaluate(async () => { const s = new Store(); await s.load(); return s.get('r_2026-00_gut').text; }), 'TTT\nZZZ');
  await btn(p, 'Bearbeiten').click(); await p.locator('[data-act=editHabit]', { hasText: 'Anders' }).click(); await btn(p, 'Gewohnheit löschen').click(); await btn(p, 'Löschen').click(); await btn(p, 'Fertig').click();
  await p.reload(); await p.waitForSelector('html[data-ready]'); await look(); await p.waitForTimeout(300);
  assert.deepEqual(await p.locator('[data-act=habit] b').allInnerTexts(), ['Eigene']);
  assert.ok(!(await p.evaluate(async () => { const s = new Store(); await s.load(); return JSON.stringify(s.exportData()); })).includes('s_2027'), 'Schlüssel nicht im Backup');
});

test('Top 3 ist auf drei begrenzt, Kategorien umbenennen, anlegen, löschen', async () => {
  const p = await device(); await tab(p, 'Ziele');
  for (const n of ['1a', '2b', '3c', '4d']) { await p.getByLabel('Ziel hinzufügen').fill(n); if (n === '1a') await btn(p, 'Karriere').click(); await btn(p, 'Ziel speichern').click(); }
  for (const n of [1, 2, 3]) { await p.locator(`[data-k=slot-${n}]`).click(); await p.locator('[data-act=setTop]').first().click(); }
  await p.locator('[data-act=editGoal]', { hasText: '4d' }).click(); await p.getByRole('button', { name: 'Gehört zu meinen Top 3' }).click();
  assert.ok(await p.getByText('Deine Top 3 sind voll').isVisible()); await btn(p, 'OK').click(); await btn(p, 'Abbrechen').click();
  await btn(p, 'Kategorien bearbeiten').click(); await btn(p, 'Karriere').last().click(); await p.getByLabel('Name').fill('KKK'); await btn(p, 'Sichern').click();
  await p.locator('.sheet').getByRole('button', { name: 'KKK' }).click(); await btn(p, 'Kategorie löschen').click(); await btn(p, 'Löschen').click();
  await btn(p, 'Neue Kategorie').click(); await p.getByLabel('Name').fill('NNN'); await btn(p, 'Sichern').click(); await btn(p, 'Fertig').click();
  const t = await p.locator('#main').innerText(); assert.ok(t.includes('Ohne Kategorie') && t.includes('NNN') && !t.includes('KKK'));
});

test('Journal und Reflexion: Entwurf überlebt Neuladen, automatisch gespeichert, Erfolge aus Monaten', async () => {
  const p = await device(); await tab(p, 'Journal');
  await p.getByPlaceholder('Überschrift').fill('LLL'); await p.reload(); await p.waitForSelector('html[data-ready]'); await tab(p, 'Journal');
  assert.equal(await p.getByPlaceholder('Überschrift').inputValue(), 'LLL'); await btn(p, 'Speichern').click(); assert.equal(await p.locator('.entry').count(), 1);
  await btn(p, 'Reflexion').click(); assert.equal(await p.locator('#main input').count(), 3);
  await p.getByLabel('Erfolg 1').fill('WWW'); await p.clock.runFor(1000);
  await btn(p, 'Jahr').click(); assert.match(await p.locator('.pager b').innerText(), /2026/); assert.equal(await p.locator('#main input').count(), 6);
  await p.clock.setSystemTime(new Date('2027-12-31T10:00:00+01:00')); await p.clock.runFor(21000); await tab(p, 'Journal'); await btn(p, 'Weiter').click();
  assert.match(await p.locator('#main').innerText(), /Januar: WWW/);
  for (const q of ['gut gemacht', 'besser machen', 'besser werden', '6 größten Erfolge', 'Lektion', 'dankbar', 'Das Schwerste']) assert.match(await p.locator('#main').innerText(), new RegExp(q));
});

test('Backup: sichern, alles löschen, ersetzen, kaputte Datei ablehnen', async () => {
  const p = await device(); await habit(p, 'AAA');
  const data = await p.evaluate(async () => { const s = new Store(); await s.load(); return JSON.stringify(s.exportData()); });
  const q = await device(); await habit(q, 'XXX');
  const load = async (text) => { const f = q.waitForEvent('filechooser'); await btn(q, 'Backup einlesen').click(); await (await f).setFiles({ name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(text) }); };
  await btn(q, 'Einstellungen').click(); await load('{"nix":1}'); await q.getByText('kein Backup dieser App').waitFor(); await btn(q, 'OK').click();
  await load(data); await btn(q, 'Alles durch das Backup ersetzen').click(); await btn(q, 'Fertig').click();
  assert.deepEqual(await q.locator('[data-act=habit] b').allInnerTexts(), ['AAA']);
});

test('GitHub-Abgleich: zwei Geräte, offline, gleichzeitige Änderungen, Löschen', async () => {
  const g = fakeGitHub(), a = await device({ github: g, time: null }), b = await device({ github: g, time: null });
  await habit(a, 'AAA'); await link(a); await a.getByText('Alles abgeglichen').waitFor(); await btn(a, 'Fertig').click();
  await link(b); await b.getByText('Alles abgeglichen').waitFor(); await btn(b, 'Fertig').click(); await b.locator('[data-act=habit]').waitFor();
  const syncB = async () => { await btn(b, 'Einstellungen').click(); await btn(b, 'Jetzt abgleichen').click(); await b.waitForTimeout(900); await btn(b, 'Fertig').click(); };
  await a.locator('[data-act=habit]').click(); await a.waitForTimeout(500); await syncB(); await shows(b, '1/1');
  g.offline = true; await habit(a, 'vonA'); await habit(b, 'vonB'); await a.waitForTimeout(700); g.offline = false;
  await a.getByText('vonB').waitFor(); await b.getByText('vonA').waitFor();
  for (const p of [a, b]) assert.deepEqual((await p.locator('[data-act=habit] b').allInnerTexts()).sort(), ['AAA', 'vonA', 'vonB']);
  await btn(b, 'Bearbeiten').click(); await b.locator('[data-act=editHabit]', { hasText: 'vonA' }).click(); await btn(b, 'Gewohnheit löschen').click(); await btn(b, 'Löschen').click(); await btn(b, 'Fertig').click();
  await a.getByText('vonA').waitFor({ state: 'detached', timeout: 20000 });
  await a.waitForTimeout(700); const puts = g.puts; await a.waitForTimeout(2500); assert.equal(g.puts, puts, 'kein Dauerschreiben ohne Änderung');
});

test('Zweites Gerät: Code kopieren, auf leerem Gerät einfügen, falscher Code wird erklärt', async () => {
  const g = fakeGitHub(), clip = () => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: async (t) => { window.clip = t; }, readText: async () => window.clip || '' } }); };
  const a = await device({ github: g, time: null, init: clip }), b = await device({ github: g, time: null, init: clip });
  await habit(a, 'AAA'); await link(a); await a.getByText('Alles abgeglichen').waitFor();
  await btn(a, 'Widget für den Home-Bildschirm').click(); await btn(a, 'Skript kopieren').click(); assert.match(await a.evaluate(() => window.clip), /^\/\/ Widget „Mein Jahr“/); await btn(a, 'Fertig').last().click();
  await btn(a, 'Weiteres Gerät hinzufügen').click(); await btn(a, 'Code kopieren').click(); const code = await a.evaluate(() => window.clip);
  await btn(b, 'Mit anderem Gerät verbinden').click();
  await b.evaluate(() => { window.clip = 'MJ1.abc'; }); await btn(b, 'Code einfügen').click(); await b.getByText('Das ist der Code für Claude').waitFor();
  await b.evaluate((c) => { window.clip = c; }, code); await btn(b, 'Code einfügen').click();
  await b.locator('[data-act=habit]', { hasText: 'AAA' }).waitFor();
});

test('Lange Texte sind auch ohne field-sizing ganz sichtbar', async () => {
  const p = await device({ init: () => { const f = CSS.supports.bind(CSS); CSS.supports = (...a) => a[0] !== 'field-sizing' && f(...a); document.addEventListener('DOMContentLoaded', () => { const s = document.createElement('style'); s.textContent = 'textarea{field-sizing:fixed!important}'; document.head.append(s); }); } });
  await tab(p, 'Journal'); await btn(p, 'Reflexion').click(); const t = p.locator('#main textarea').first();
  await t.fill('Zeile\n'.repeat(12)); const fits = () => t.evaluate((e) => e.clientHeight >= e.scrollHeight && e.clientHeight > 200);
  assert.ok(await fits()); await p.clock.runFor(1500); await btn(p, 'Jahr').click(); await btn(p, 'Monat').click(); assert.ok(await fits());
});

test('Öffentliches Repository wird abgelehnt', async () => {
  const g = fakeGitHub({ priv: false }), a = await device({ github: g, time: null }); await link(a);
  await a.getByText('Dieses Repository ist öffentlich').waitFor(); assert.equal(g.puts, 0);
});

test('Claude-Abgleich: schreibt gebündelt in den privaten Bereich und übernimmt fremde Änderungen', async () => {
  const p = await device({ time: null, init: () => {
    const docs = {}; let cb; const merge = (a, b) => { for (const k in b) if (b[k] && typeof b[k] === 'object' && a[k] && typeof a[k] === 'object') merge(a[k], b[k]); else a[k] = b[k]; };
    const fire = () => cb?.({ metadata: { fromCache: false }, docs: Object.entries(docs).map(([id, d]) => ({ id, data: () => structuredClone(d), metadata: { hasPendingWrites: false } })) });
    const col = (path) => ({ onSnapshot: (f) => { window.path = path; cb = f; setTimeout(fire, 20); }, doc: (id) => ({
      async set(d) { docs[id] = structuredClone(d); fire(); }, async update(d) { if (!docs[id]) throw { code: 'invalid_argument' }; merge(docs[id], structuredClone(d)); fire(); } }) });
    window.docs = docs; window.fire = fire;
    window.claude = { use: async (n) => ({ db: { collection: col }, user: { id: async () => 'u1' }, downloads: { save: async (x) => { window.saved = x; } } })[n] || null };
  } });
  await habit(p, 'AAA'); await p.locator('[data-act=habit]').click(); await p.waitForTimeout(900);
  const keys = await p.evaluate(() => [window.path, ...Object.keys(window.docs)]); assert.equal(keys[0], 'data/users/u1'); assert.equal(keys.length, 3);
  await p.evaluate(() => { const d = Object.values(window.docs).find((x) => Object.keys(x.r)[0][0] === 'h'); const r = Object.values(d.r)[0]; r.name = 'NEU'; r.u = Date.now() + 5; window.fire(); });
  await p.locator('[data-act=habit]', { hasText: 'NEU' }).waitFor();
  await btn(p, 'Einstellungen').click(); await btn(p, 'Alles als Datei sichern').click(); assert.match(await p.evaluate(() => window.saved.filename), /^mein-jahr-backup-/);
});

test('Startet offline', async () => {
  const p = await device({ time: null, sw: 'allow' }); await habit(p, 'AAA');
  await p.evaluate(() => navigator.serviceWorker.ready); await p.waitForTimeout(500); await p.reload(); await p.waitForTimeout(300);
  await p.context().setOffline(true); await p.reload(); await p.locator('[data-act=habit]').waitFor();
});

});
