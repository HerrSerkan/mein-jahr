// Abgleich zwischen den Geräten. Zwei Wege, gleiche Regel: Stand holen, zusammenführen, Neueres hochladen.
//  - GitHubSync: eine Datei in einem privaten GitHub-Repository (eigenständige Web-App)
//  - ClaudeSync: die Datenbank der Claude-Seite (nur wenn die App als Claude-Artifact läuft)
// Ohne Netz bleibt alles auf dem Gerät und wird nachgeholt.

class SyncBase {
  constructor(store, onStatus) { this.store = store; this.onStatus = onStatus; this.remote = new Map(); this.state = 'connecting'; this.msg = ''; this.last = 0; this.stopped = false; }
  set(state, msg = '') {
    if (this.stopped) return;
    if (state === 'ok') this.last = Date.now();
    const changed = state !== this.state || msg !== this.msg;
    this.state = state; this.msg = msg;
    if (changed) this.onStatus();
  }
  pending() { return [...this.store.recs.values()].filter((r) => r.u > (this.remote.get(r.id) || 0)); }
}

class GitHubSync extends SyncBase {
  static FILE = 'mein-jahr-daten.json';
  static POLL = 10000;
  static DEBOUNCE = 1200;

  constructor(store, cfg, onStatus) { super(store, onStatus); this.cfg = cfg; this.etag = null; this.sha = null; this.mode = 'github'; }

  static async api(cfg, path, opt = {}) {
    return fetch('https://api.github.com/repos/' + cfg.repo + path, {
      ...opt, cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', Authorization: 'Bearer ' + cfg.token, 'X-GitHub-Api-Version': '2022-11-28', ...opt.headers }
    });
  }

  // Vor dem Verbinden prüfen. Ein öffentliches Repository wird abgelehnt: dort könnte jeder mitlesen.
  static async check(cfg) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new Error('Das Repository bitte als name/repository eingeben.');
    if (!cfg.token) throw new Error('Es fehlt noch der Zugangsschlüssel.');
    let res;
    try { res = await GitHubSync.api(cfg, ''); } catch (e) { throw new Error('GitHub ist gerade nicht erreichbar. Bist du online?'); }
    if (res.status === 401) throw new Error('Der Zugangsschlüssel ist falsch oder abgelaufen.');
    if (!res.ok) throw new Error('Das Repository wurde nicht gefunden, oder der Schlüssel darf nicht darauf zugreifen.');
    if (!(await res.json()).private) throw new Error('Dieses Repository ist öffentlich. Bitte nimm ein privates, sonst könnte jeder deine Einträge lesen.');
  }

  static encode(obj) { const b = new TextEncoder().encode(JSON.stringify(obj)); let s = ''; for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(s); }
  static decode(b64) { return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, '')), (c) => c.charCodeAt(0)))); }

  start() {
    this.onVis = () => this.run();
    this.onOff = () => this.set('offline');
    document.addEventListener('visibilitychange', this.onVis);
    addEventListener('online', this.onVis);
    addEventListener('offline', this.onOff);
    this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.run(); }, GitHubSync.POLL);
    this.run();
  }
  stop() {
    this.stopped = true;
    clearInterval(this.timer); clearTimeout(this.soon);
    document.removeEventListener('visibilitychange', this.onVis);
    removeEventListener('online', this.onVis); removeEventListener('offline', this.onOff);
  }
  kick() { clearTimeout(this.soon); this.soon = setTimeout(() => this.run(), GitHubSync.DEBOUNCE); }

  async run() {
    if (this.stopped) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      let tries = 0;
      do {
        this.again = false;
        if (await this.once() === 'conflict') {
          if (++tries > 5) throw new Error('Der Abgleich klappt gerade nicht. Nächster Versuch läuft gleich.');
          this.again = true;
          await new Promise((r) => setTimeout(r, 300 * tries + Math.random() * 400));
        }
      } while (this.again && !this.stopped);
      this.set('ok');
    } catch (e) {
      if (e instanceof TypeError) this.set('offline'); // fetch ohne Netz
      else this.set('error', e.message);
    } finally { this.busy = false; }
  }

  async fail(res) {
    if (res.status === 401) throw new Error('Der Zugangsschlüssel ist abgelaufen. Bitte neu verbinden.');
    if (res.status === 403 || res.status === 429) throw new Error('GitHub lehnt den Zugriff gerade ab. Darf der Schlüssel Inhalte lesen und schreiben?');
    throw new Error('GitHub meldet Fehler ' + res.status + '.');
  }

  async once() {
    const path = '/contents/' + GitHubSync.FILE;
    const res = await GitHubSync.api(this.cfg, path, this.etag ? { headers: { 'If-None-Match': this.etag } } : {});
    if (res.status === 404) {
      if (!(await GitHubSync.api(this.cfg, '')).ok) throw new Error('Das Repository ist nicht mehr erreichbar.');
      this.sha = null; this.etag = null; this.remote = new Map();
    } else if (res.status !== 304) {
      if (!res.ok) await this.fail(res);
      const f = await res.json();
      let b64 = f.content;
      if (!b64 && f.size > 0) { // ab 1 MB liefert GitHub den Inhalt nur über die Blob-Adresse
        const r2 = await GitHubSync.api(this.cfg, '/git/blobs/' + f.sha);
        if (!r2.ok) await this.fail(r2);
        b64 = (await r2.json()).content;
      }
      let data;
      try { data = GitHubSync.decode(b64); if (!Array.isArray(data.records)) throw 0; } catch (e) { throw new Error('Die Datei auf GitHub ist nicht lesbar. Es wurde nichts überschrieben.'); }
      if (this.stopped) return;
      this.sha = f.sha; this.etag = res.headers.get('etag');
      this.remote = new Map(data.records.filter(Store.valid).map((r) => [r.id, r.u]));
      this.store.merge(data.records);
    }
    if (!this.pending().length || this.stopped) return;
    this.set('busy');
    const records = [...this.store.recs.values()];
    const put = await GitHubSync.api(this.cfg, path, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Abgleich', content: GitHubSync.encode({ app: 'mein-jahr', version: 1, records }), ...(this.sha ? { sha: this.sha } : {}) })
    });
    if (put.status === 409 || put.status === 422) { this.etag = null; return 'conflict'; }
    if (!put.ok) await this.fail(put);
    this.sha = (await put.json()).content.sha; this.etag = null;
    this.remote = new Map(records.map((r) => [r.id, r.u]));
  }
}

class ClaudeSync extends SyncBase {
  constructor(store, onStatus) { super(store, onStatus); this.mode = 'claude'; this.docs = new Set(); this.ready = false; }

  // Datensätze bündeln: Journaleinträge einzeln, alles andere je Art und Monat
  static bucket(id) { return id[0] === 'j' ? id : id.slice(0, 9); }

  async start() {
    const slow = setTimeout(() => { if (!this.ready) this.set('offline'); }, 10000);
    const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
    const uid = db && user ? await user.id() : null;
    if (!uid) { clearTimeout(slow); this.set('error', 'Melde dich bei Claude an, damit deine Einträge auf allen Geräten erscheinen.'); return; }
    this.col = db.collection('data/users/' + uid); // privat, auch wenn die Seite geteilt würde
    this.col.onSnapshot((snap) => {
      const list = [];
      for (const d of snap.docs) {
        const recs = Object.values(d.data()?.r || {}).filter(Store.valid);
        if (!d.metadata.hasPendingWrites) { if (!snap.metadata.fromCache) this.docs.add(d.id); for (const r of recs) this.remote.set(r.id, r.u); }
        list.push(...recs.map((r) => JSON.parse(JSON.stringify(r))));
      }
      if (!snap.metadata.fromCache) { clearTimeout(slow); this.ready = true; }
      this.store.merge(list);
      if (this.ready) this.push();
    }, (e) => { clearTimeout(slow); this.ready = false; this.set('error', 'Die Verbindung zum Speicher wurde getrennt. Bitte lade die Seite neu.'); });
  }
  stop() {}
  run() { this.push(); }
  kick() { clearTimeout(this.soon); this.soon = setTimeout(() => this.push(), 400); }

  async push() {
    if (!this.ready) return;
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    try {
      do {
        this.again = false;
        const groups = new Map();
        for (const r of this.pending()) { const b = ClaudeSync.bucket(r.id); if (!groups.has(b)) groups.set(b, []); groups.get(b).push(r); }
        if (groups.size) this.set('busy');
        for (const [b, list] of groups) {
          const doc = this.col.doc(b), pack = (x) => ({ r: Object.fromEntries(x.map((y) => [y.id, y])) });
          // update ergänzt nur diese Einträge und lässt die der anderen Geräte stehen
          if (this.docs.has(b)) {
            try { await doc.update(pack(list)); } catch (e) { if (e?.code === 'invalid_argument') this.docs.delete(b); throw e; }
          } else { await doc.set(pack([...this.store.recs.values()].filter((x) => ClaudeSync.bucket(x.id) === b))); this.docs.add(b); }
          for (const x of list) this.remote.set(x.id, x.u);
        }
      } while (this.again);
      this.set('ok');
    } catch (e) {
      if (e?.code === 'quota_exceeded') this.set('error', 'Der Speicher ist voll.');
      else { this.set('offline'); clearTimeout(this.soon); this.soon = setTimeout(() => this.push(), 6000); }
    } finally { this.busy = false; }
  }
}
