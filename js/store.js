// Speicher: alle Einträge liegen als einzelne Datensätze {id, u, ...} auf dem Gerät.
// u = Zeitpunkt der letzten Änderung. Beim Abgleich gewinnt je Datensatz die neuere Änderung.
// Gelöschtes bleibt als leere Markierung {id, u, del} stehen, damit es auf allen Geräten verschwindet.
//
// Art steht am Anfang der id: h Gewohnheit, c Häkchen, e Termin, d Tagesziel, g Jahresziel,
// f Schulfach, l Unterrichtsstunde, x Ferien, p Häkchen der Vorbereitung,
// k Kategorie, j Journaleintrag, r Reflexion, s Schlüssel des Briefkastens (nie im Backup).
class Store {
  constructor(name = 'mein-jahr') {
    this.name = name;
    this.recs = new Map();
    this.onChange = () => {};   // (lokal: bool)
    this.rev = 0;
    this.db = null;
    this.persistent = true;
    this.chan = null;
  }

  async load() {
    try {
      this.db = await new Promise((ok, no) => {
        const q = indexedDB.open(this.name, 1);
        q.onupgradeneeded = () => q.result.createObjectStore('recs', { keyPath: 'id' });
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
        q.onblocked = () => no(new Error('blockiert'));
      });
      const list = await new Promise((ok, no) => {
        const q = this.db.transaction('recs').objectStore('recs').getAll();
        q.onsuccess = () => ok(q.result);
        q.onerror = () => no(q.error);
      });
      for (const r of list) this.recs.set(r.id, r);
    } catch (e) {
      this.db = null;
      this.persistent = false;
    }
    this.rev++;
    try { navigator.storage?.persist?.().catch(() => {}); } catch (e) {}
    try { // weitere Fenster auf demselben Gerät
      this.chan = new BroadcastChannel(this.name);
      this.chan.onmessage = (e) => this.merge(e.data, true);
    } catch (e) {}
  }

  static valid(r) {
    return !!r && typeof r === 'object' && typeof r.id === 'string' && /^[hcedgkjrsflxp]_[\w.-]{4,80}$/.test(r.id) && Number.isFinite(r.u);
  }

  get(id) { const r = this.recs.get(id); return r && !r.del ? r : null; }
  all(kind) { const out = []; for (const r of this.recs.values()) if (!r.del && r.id[0] === kind) out.push(r); return out; }
  newId(kind) { return kind + '_' + Dates.ym(Dates.today()) + '_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }
  stamp(id) { return Math.max(Date.now(), (this.recs.get(id)?.u || 0) + 1); }

  put(rec) { const r = { ...this.recs.get(rec.id), ...rec, u: this.stamp(rec.id) }; if (r.del) r.del = 0; this.save([r]); return r; }

  tomb(id) { const r = {}; for (const k of Object.keys(this.recs.get(id) || {})) r[k] = null; return { ...r, id, del: 1, u: this.stamp(id) }; }
  remove(...ids) { this.save(ids.map((i) => this.tomb(i))); }

  save(list, local = true, quiet = false) {
    if (!list.length) return;
    for (const r of list) this.recs.set(r.id, r);
    this.rev++;
    if (this.db) {
      try {
        const tx = this.db.transaction('recs', 'readwrite'), os = tx.objectStore('recs');
        for (const r of list) os.put(r);
        tx.onerror = tx.onabort = () => { this.persistent = false; this.onChange(false); };
      } catch (e) { this.persistent = false; }
    }
    if (!quiet) this.chan?.postMessage(list);
    this.onChange(local);
  }

  // Fremde Datensätze übernehmen, wenn sie neuer sind
  merge(list, quiet = false) {
    const fresh = (Array.isArray(list) ? list : []).filter((r) => Store.valid(r) && r.u > (this.recs.get(r.id)?.u || 0));
    this.save(fresh, false, quiet);
    return fresh.length;
  }

  exportData() {
    return { app: 'mein-jahr', version: 1, exportedAt: new Date().toISOString(), records: [...this.recs.values()].filter((r) => !r.del && r.id[0] !== 's') };
  }

  static readBackup(text) {
    let d;
    try { d = JSON.parse(text); } catch (e) { throw new Error('Das ist keine lesbare Backup-Datei.'); }
    if (d?.app !== 'mein-jahr' || !Array.isArray(d.records)) throw new Error('Diese Datei ist kein Backup dieser App.');
    const ok = d.records.filter((r) => Store.valid(r) && r.id[0] !== 's');
    if (ok.length !== d.records.length) throw new Error('Das Backup ist beschädigt. Es wurde nichts geändert.');
    return d;
  }

  // replace: genau den Stand des Backups herstellen; sonst nur Fehlendes und Neueres ergänzen
  importData(d, replace) {
    if (!replace) { const n = this.merge(d.records); if (n) this.onChange(true); return n; }
    const ids = new Set(d.records.map((r) => r.id));
    const gone = [...this.recs.values()].filter((r) => !r.del && r.id[0] !== 's' && !ids.has(r.id)).map((r) => this.tomb(r.id));
    this.save([...gone, ...d.records.map((r) => ({ ...r, del: 0, u: this.stamp(r.id) }))]);
    return d.records.length;
  }
}
