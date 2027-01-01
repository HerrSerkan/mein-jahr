// Briefkasten: Claude legt neue Einträge verschlüsselt in post.json ab, nur diese App kann sie öffnen.
// Der private Schlüssel entsteht in der App und verlässt sie nur über den eigenen Geräteabgleich.
// Der öffentliche Schlüssel (der "Code") kann nur verschlüsseln, nicht lesen.
class Post {
  static KEY = 's_2027-00_post';
  static EC = { name: 'ECDH', namedCurve: 'P-256' };
  static POLL = 30000;
  static b64(buf) { return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
  static bytes(s) { return Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)); }

  static async newKey() {
    const k = await crypto.subtle.generateKey(Post.EC, true, ['deriveKey']);
    return { code: 'MJ1.' + Post.b64(await crypto.subtle.exportKey('raw', k.publicKey)), priv: JSON.stringify(await crypto.subtle.exportKey('jwk', k.privateKey)) };
  }
  static secret(priv, pub, use) { return crypto.subtle.deriveKey({ name: 'ECDH', public: pub }, priv, { name: 'AES-GCM', length: 256 }, false, [use]); }

  static async seal(code, data) {
    const raw = Post.bytes(code.trim().replace(/^MJ1\./, '')), pub = await crypto.subtle.importKey('raw', raw, Post.EC, false, []);
    const once = await crypto.subtle.generateKey(Post.EC, true, ['deriveKey']), iv = crypto.getRandomValues(new Uint8Array(12));
    let plain = JSON.stringify(data); plain = plain.padEnd(Math.ceil((plain.length + 1) / 2048) * 2048); // Länge verschleiern
    const buf = new TextEncoder().encode(plain), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await Post.secret(once.privateKey, pub, 'encrypt'), buf);
    let s = ''; for (const b of new Uint8Array(c)) s += String.fromCharCode(b);
    return { n: Post.b64(crypto.getRandomValues(new Uint8Array(9))), e: Post.b64(await crypto.subtle.exportKey('raw', once.publicKey)), i: Post.b64(iv), c: btoa(s) };
  }
  static async open(priv, item) {
    const key = await crypto.subtle.importKey('jwk', JSON.parse(priv), Post.EC, false, ['deriveKey']), pub = await crypto.subtle.importKey('raw', Post.bytes(item.e), Post.EC, false, []);
    return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Post.bytes(item.i) }, await Post.secret(key, pub, 'decrypt'), Post.bytes(item.c))));
  }

  constructor(store, onNew) { this.store = store; this.onNew = onNew; this.seen = new Set(); }
  get key() { return this.store.get(Post.KEY); }
  async create() { const k = await Post.newKey(); this.store.put({ id: Post.KEY, ...k }); return k.code; }
  start() {
    const go = () => { if (document.visibilityState === 'visible') this.check(); };
    document.addEventListener('visibilitychange', go); addEventListener('online', go); setInterval(go, Post.POLL); go();
  }

  async check() {
    const key = this.key; if (!key || this.busy) return;
    if (this.code !== key.code) { this.code = key.code; this.seen.clear(); }
    this.busy = true;
    try {
      const res = await fetch('post.json?t=' + Date.now(), { cache: 'no-store' }); if (!res.ok) return;
      let n = 0;
      for (const item of (await res.json()).items || []) {
        if (this.seen.has(item.n)) continue;
        try { n += this.apply(await Post.open(key.priv, item)); } catch (e) { /* für einen früheren Schlüssel */ }
        this.seen.add(item.n);
      }
      if (n) this.onNew(n);
    } catch (e) { /* offline: nächster Versuch kommt */ } finally { this.busy = false; }
  }

  // Mehrfaches Anwenden ändert nichts. Eigene Einträge und Löschungen gehen immer vor.
  apply({ records = [], patches = [] }) {
    const S = this.store, norm = (s) => String(s || '').trim().toLowerCase(), add = []; let n = 0;
    for (const r of records) {
      if (!Store.valid(r) || r.id[0] === 's') continue;
      const old = S.recs.get(r.id);
      if (r.id[0] === 'r') { // Reflexion: eigenen Text ergänzen, nie ersetzen
        if (old?.pu >= r.u || norm(old?.text).includes(norm(r.text))) continue;
        if (old?.text && /_erfolg\d$/.test(r.id)) continue;
        S.put({ id: r.id, text: old?.text ? old.text + '\n' + r.text : r.text, pu: r.u }); n++; continue;
      }
      if (old) continue; // schon da, bearbeitet oder gelöscht
      const title = norm(r.title ?? r.name);
      if ('hgdek'.includes(r.id[0]) && S.all(r.id[0]).some((x) => norm(x.title ?? x.name) === title && (x.date || '') === (r.date || ''))) continue;
      add.push(r);
    }
    S.save(add); n += add.length;
    for (const { id, u, set } of patches) { const r = S.get(id); if (!r || r.pu >= u || id[0] === 's') continue; S.put({ ...set, id, pu: u }); n++; }
    return n;
  }
}
