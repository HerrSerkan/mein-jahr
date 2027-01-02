// Widget „Mein Jahr“ für die App Scriptable (iPhone und iPad). Zeigt nur an, abgehakt wird in der App.
// Einmal in Scriptable starten und den Code aus „Weiteres Gerät hinzufügen“ einfügen. Er liegt danach im Schlüsselbund.
const SITE = 'https://herrserkan.github.io/mein-jahr/';
const KEY = 'mein-jahr-zugang';
const C = { bg: new Color('#000000'), fill: new Color('#2C2C2E'), ink: new Color('#FFFFFF'), mut: new Color('#A1A1A8'), acc: new Color('#FF9F0A') };

const fm = FileManager.local(), dir = fm.joinPath(fm.documentsDirectory(), 'mein-jahr');
if (!fm.fileExists(dir)) fm.createDirectory(dir);
// Laden mit Zwischenspeicher: ohne Netz gilt der letzte Stand
async function cached(name, url, headers) {
  const f = fm.joinPath(dir, name);
  try {
    const r = new Request(url); r.headers = headers || {}; r.timeoutInterval = 12;
    const text = await r.loadString();
    if (r.response.statusCode === 200) { fm.writeString(f, text); return text; }
    if (r.response.statusCode === 401) throw new Error('Zugang abgelaufen');
  } catch (e) { if (e.message === 'Zugang abgelaufen') throw e; }
  if (fm.fileExists(f)) return fm.readString(f);
  throw new Error('Keine Daten');
}

async function setup() {
  const a = new Alert(); a.title = 'Mein Jahr verbinden'; a.message = 'In der App: Einstellungen → Weiteres Gerät hinzufügen → Code kopieren. Dann hier einfügen.';
  a.addSecureTextField('Code', ''); a.addAction('Verbinden'); a.addCancelAction('Abbrechen');
  if (await a.presentAlert() !== 0) return false;
  let cfg = null;
  try { cfg = JSON.parse(Data.fromBase64String(a.textFieldValue(0).trim()).toRawString()); } catch (e) {}
  if (!cfg || !cfg.repo || !cfg.token) { const b = new Alert(); b.title = 'Das war nicht der richtige Code'; b.message = 'Du brauchst den Code aus „Weiteres Gerät hinzufügen“, nicht den mit MJ1.'; b.addAction('OK'); await b.presentAlert(); return false; }
  Keychain.set(KEY, JSON.stringify(cfg)); return true;
}

async function load() {
  const cfg = JSON.parse(Keychain.get(KEY));
  const src = []; for (const n of ['dates', 'store', 'logic']) src.push(await cached(n + '.js', SITE + 'js/' + n + '.js')); // dieselben Rechenregeln wie in der App
  const raw = await cached('daten.json', 'https://api.github.com/repos/' + cfg.repo + '/contents/mein-jahr-daten.json', { Authorization: 'Bearer ' + cfg.token, Accept: 'application/vnd.github.raw+json', 'X-GitHub-Api-Version': '2022-11-28' });
  const { Dates, Store, Logic } = new Function(src.join('\n') + '\n;return { Dates, Store, Logic };')();
  const store = new Store(); for (const r of JSON.parse(raw).records) if (Store.valid(r)) store.recs.set(r.id, r);
  store.rev++;
  const L = new Logic(store), today = Dates.today(), d = L.day(today), p = L.prep(today), tasks = L.todos(today).map((t) => ({ title: t.title, done: !!t.done }));
  if (p) tasks.unshift({ title: 'Vorbereitung: ' + p.items.filter((i) => !i.on).map((i) => i.f.name).join(', '), done: p.done });
  return { done: d.done, total: d.total, streak: L.streak(today), left: L.yearLeft(today, '2027'), habits: d.rows.filter((r) => r.counts && !r.on).map((r) => r.h.name), tasks, events: L.events(today).map((e) => (e.from ? e.from + ' ' : '') + e.title) };
}

const text = (s, t, font, color) => { const x = s.addText(t); x.font = font; x.textColor = color; x.lineLimit = 1; return x; };
function bar(s, done, total, width) {
  const row = s.addStack(), n = Math.max(1, total), gap = 3, w = (width - gap * (n - 1)) / n; row.spacing = gap;
  for (let i = 0; i < n; i++) { const b = row.addStack(); b.size = new Size(w, 8); b.cornerRadius = 4; b.backgroundColor = i < done ? C.acc : C.fill; }
}
function numbers(s, x, width) {
  const top = s.addStack(); top.size = new Size(width, 0); top.bottomAlignContent();
  text(top, String(x.done), Font.heavySystemFont(55), C.ink); text(top, '/' + x.total, Font.heavySystemFont(28), C.mut);
  top.addSpacer(); const r = top.addStack(); r.layoutVertically(); text(r, String(x.streak), Font.boldSystemFont(21), C.acc); text(r, x.streak === 1 ? 'Tag' : 'Tage', Font.systemFont(11), C.mut);
  s.addSpacer(5); bar(s, x.done, x.total, width); s.addSpacer(8);
  const n = x.tasks.filter((t) => t.done).length;
  text(s, x.tasks.length ? n + ' von ' + x.tasks.length + ' Aufgaben' : 'Nichts geplant', Font.semiboldSystemFont(13), C.ink);
  if (x.left && !x.left.pre) text(s, 'Noch ' + x.left.left + (x.left.left === 1 ? ' Tag' : ' Tage'), Font.systemFont(13), C.mut);
}
function open(s, x, max) {
  const items = [...x.events.map((t) => ['–', t]), ...x.tasks.filter((t) => !t.done).map((t) => ['□', t.title]), ...x.habits.map((t) => ['□', t])];
  text(s, items.length ? 'Noch offen' : 'Alles geschafft', Font.boldSystemFont(13), C.acc); s.addSpacer(3);
  for (const [m, t] of items.slice(0, max)) { const r = s.addStack(); r.spacing = 5; text(r, m, Font.systemFont(13), C.mut); text(r, t, Font.systemFont(13), C.ink); s.addSpacer(3); }
  if (items.length > max) text(s, '+ ' + (items.length - max) + ' weitere', Font.systemFont(11), C.mut);
}

function build(x, family) {
  const w = new ListWidget(); w.refreshAfterDate = new Date(Date.now() + 15 * 60000);
  if (/^accessory/.test(family)) { // Sperrbildschirm
    if (family === 'accessoryCircular') { w.addAccessoryWidgetBackground = true; const t = w.addText(x.done + '/' + x.total); t.font = Font.boldSystemFont(17); t.centerAlignText(); }
    else { text(w, x.done + ' von ' + x.total + ' geschafft', Font.boldSystemFont(15), C.ink); if (family !== 'accessoryInline') text(w, x.streak + (x.streak === 1 ? ' Tag' : ' Tage') + ' in Folge', Font.systemFont(13), C.ink); }
    return w;
  }
  w.backgroundColor = C.bg; w.setPadding(13, 13, 13, 13);
  if (family === 'small') { w.addSpacer(); numbers(w, x, 126); w.addSpacer(); return w; }
  if (family === 'medium') {
    const row = w.addStack(); row.spacing = 21; row.centerAlignContent();
    const a = row.addStack(); a.layoutVertically(); a.size = new Size(126, 0); numbers(a, x, 126);
    const b = row.addStack(); b.layoutVertically(); open(b, x, 4); row.addSpacer(); return w;
  }
  numbers(w, x, 300); w.addSpacer(13); open(w, x, 9); w.addSpacer(); return w;
}
function note(title, sub) { const w = new ListWidget(); w.backgroundColor = C.bg; text(w, title, Font.boldSystemFont(15), C.acc); const t = text(w, sub, Font.systemFont(13), C.ink); t.lineLimit = 5; w.refreshAfterDate = new Date(Date.now() + 15 * 60000); return w; }

if (!Keychain.contains(KEY) && !config.runsInWidget && !config.runsInAccessoryWidget) await setup();
let widget;
if (!Keychain.contains(KEY)) widget = note('Mein Jahr', 'Öffne Scriptable und starte das Skript einmal, um es zu verbinden.');
else try { widget = build(await load(), config.widgetFamily || 'medium'); } catch (e) {
  if (e.message === 'Zugang abgelaufen') Keychain.remove(KEY);
  widget = note(e.message, e.message === 'Keine Daten' ? 'Prüfe die Internetverbindung.' : 'Starte das Skript in Scriptable, um neu zu verbinden.');
}
if (config.runsInWidget || config.runsInAccessoryWidget) Script.setWidget(widget); else if (Keychain.contains(KEY)) await widget.presentMedium();
Script.complete();
