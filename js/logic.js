// Rechenregeln: Gewohnheiten, Serie, Kalender, Auswertung.
class Logic {
  constructor(store) { this.s = store; this.rev = -1; }

  // Häkchen je Gewohnheit, neu aufgebaut nur nach Änderungen
  get checks() {
    if (this.rev !== this.s.rev) {
      this.map = new Map();
      for (const r of this.s.all('c')) {
        if (!r.on) continue;
        if (!this.map.has(r.h)) this.map.set(r.h, new Set());
        this.map.get(r.h).add(r.date);
      }
      this.rev = this.s.rev;
    }
    return this.map;
  }

  // Sechs feste Startkategorien; umbenennen oder löschen legt einen Datensatz mit derselben id an
  static CATS = [['persoenliches', 'Persönliches'], ['gesundheit', 'Gesundheit'], ['karriere', 'Karriere'], ['finanzen', 'Finanzen'], ['beziehungen', 'Beziehungen'], ['wachstum', 'Persönliches Wachstum']]
    .map(([id, name], i) => ({ id: 'k_2027-00_' + id, name, sort: i - 100 }));
  cats() {
    const base = Logic.CATS.filter((c) => !this.s.recs.get(c.id)?.del).map((c) => ({ ...c, ...this.s.get(c.id) }));
    return [...base, ...this.sorted('k').filter((k) => !Logic.CATS.some((c) => c.id === k.id))];
  }
  goals() { return this.sorted('g').sort((a, b) => !!a.done - !!b.done); }
  top3() { return this.s.all('g').filter((g) => g.top).sort((a, b) => a.top - b.top || (a.id < b.id ? -1 : 1)); }
  freeTop() { const used = new Set(this.top3().map((g) => g.top)); return [1, 2, 3].find((n) => !used.has(n)) || 0; }

  sorted(kind) { return this.s.all(kind).sort((a, b) => (a.sort ?? 0) - (b.sort ?? 0) || (a.id < b.id ? -1 : 1)); }
  habits() { return this.sorted('h'); }
  current() { const t = Dates.today(); return this.habits().filter((h) => !h.end || h.end > t); }
  habitsOn(date) { return this.habits().filter((h) => h.start <= date && (!h.end || date < h.end)); }

  // Rhythmus: 'day' täglich, 'days' an festen Wochentagen (days: 0 = Mo … 6 = So), 'week' x-mal pro Woche
  due(h, date) { return h.freq !== 'days' || (h.days || []).includes(Dates.dow(date)); }
  rhythm(h) { return h.freq === 'week' ? h.times + '-mal pro Woche' : h.freq === 'days' ? (h.days || []).map((d) => Dates.DAYS2[d]).join(', ') : 'Täglich'; }

  isOn(h, date) { return !!this.checks.get(h)?.has(date); }
  toggle(h, date) { const id = 'c_' + date + '_' + h; this.s.put({ id, h, date, on: !this.isOn(h, date) }); }
  count(h, from, to) { let n = 0; for (const d of this.checks.get(h) || []) if (d >= from && d <= to) n++; return n; }
  weekCount(h, date) { const m = Dates.monday(date); return this.count(h, m, Dates.add(m, 6)); }

  // Tagesstand. Eine x-mal-pro-Woche-Gewohnheit zählt mit, solange ihr Wochenziel noch offen ist.
  day(date) {
    const rows = this.habitsOn(date).filter((h) => this.due(h, date) || this.isOn(h.id, date)).map((h) => {
      const on = this.isOn(h.id, date), week = this.weekCount(h.id, date);
      return { h, on, week, counts: on || h.freq !== 'week' || week < h.times };
    });
    const c = rows.filter((r) => r.counts);
    return { rows, done: c.filter((r) => r.on).length, total: c.length };
  }

  // Ein Tag zählt für die Serie, wenn alle täglichen Gewohnheiten erledigt sind
  // (gibt es keine täglichen: wenn mindestens eine abgehakt ist).
  complete(date) {
    const hs = this.habitsOn(date), daily = hs.filter((h) => h.freq !== 'week' && h.freq !== 'days');
    return daily.length ? daily.every((h) => this.isOn(h.id, date)) : hs.some((h) => this.isOn(h.id, date));
  }
  streak(today) {
    let n = this.complete(today) ? 1 : 0;
    for (let d = Dates.add(today, -1); this.complete(d); d = Dates.add(d, -1)) n++;
    return n;
  }
  streakStats(from, to) {
    let best = 0, run = 0, days = 0;
    for (const d of Dates.range(from, to)) { if (this.complete(d)) { days++; best = Math.max(best, ++run); } else run = 0; }
    return { best, days };
  }

  // Countdown: wie viele Tage vom Jahr noch übrig sind
  yearLeft(today, year) {
    const from = year + '-01-01', to = year + '-12-31', all = Dates.diff(from, to) + 1;
    if (today < from) return { text: 'Noch nicht gestartet', left: Dates.diff(today, from), pre: true };
    if (today > to) return null;
    return { text: `Tag ${Dates.diff(from, today) + 1} von ${all}`, left: Dates.diff(today, to) };
  }

  // Kalender
  occurs(e, date) {
    if (date < e.date) return false;
    if (!e.rep) return date === e.date;
    if (e.until && date > e.until) return false;
    if (e.rep === 'w') return Dates.dow(date) === Dates.dow(e.date);
    const day = +e.date.slice(8);
    if (e.rep === 'm') return date === Dates.inMonth(Dates.ym(date), day);
    return date.slice(5, 7) === e.date.slice(5, 7) && date === Dates.inMonth(Dates.ym(date), day);
  }
  events(date) { return this.s.all('e').filter((e) => this.occurs(e, date)).sort((a, b) => (a.from || '').localeCompare(b.from || '') || (a.id < b.id ? -1 : 1)); }
  todos(date) { return this.s.all('d').filter((t) => t.date === date).sort((a, b) => (a.made ?? 0) - (b.made ?? 0) || (a.id < b.id ? -1 : 1)); }

  // Stundenplan. Stunde: { day 0-6, n erste Stunde, len Anzahl, f Fach, room }. Fach: { name, prep }.
  static TIMES = 'l_2027-00_zeiten';
  lessons() { return this.s.all('l').filter((l) => l.id !== Logic.TIMES && this.s.get(l.f)).sort((a, b) => a.day - b.day || a.n - b.n); }
  subjects() { return this.s.all('f').sort((a, b) => a.name.localeCompare(b.name, 'de')); }
  times() { return this.s.get(Logic.TIMES)?.times || {}; }
  breaks() { return this.s.all('x').sort((a, b) => a.from.localeCompare(b.from)); }
  breakOn(date) { return this.breaks().find((x) => x.from <= date && date <= x.to); }
  school(date) { return this.breakOn(date) ? [] : this.lessons().filter((l) => l.day === Dates.dow(date)); }
  // Vorbereitung am Tag davor: jedes Fach des nächsten Tages einmal, ohne Fächer wie Sport
  prep(date) {
    const next = Dates.add(date, 1), ids = [...new Set(this.school(next).map((l) => l.f))];
    const items = ids.map((f) => this.s.get(f)).filter((f) => f.prep !== false).map((f) => ({ f, on: !!this.s.get('p_' + date + '_' + f.id)?.on }));
    return items.length ? { date, next, items, done: items.every((i) => i.on) } : null;
  }
  setPrep(date, f, on) { this.s.put({ id: 'p_' + date + '_' + f, date, f, on }); }

  // Zeitraum für die Übersicht: [{l, from, to}]
  period(range, anchor) {
    if (range === 0) { const w = Dates.week(anchor); return { from: w[0], to: w[6], parts: w.map((d, i) => ({ l: Dates.DAYS2[i], from: d, to: d })) }; }
    if (range === 1) {
      const m = Dates.ym(anchor), from = m + '-01', to = Dates.inMonth(m, 31), parts = [];
      for (let d = from; d <= to; d = Dates.add(Dates.monday(d), 7)) { const e = Dates.add(Dates.monday(d), 6); parts.push({ l: 'KW ' + Dates.kw(d), from: d, to: e > to ? to : e }); }
      return { from, to, parts };
    }
    const y = anchor.slice(0, 4);
    return { from: y + '-01-01', to: y + '-12-31', parts: Dates.MONTHS.map((n, i) => { const m = y + '-' + String(i + 1).padStart(2, '0'); return { l: n[0], from: m + '-01', to: Dates.inMonth(m, 31) }; }) };
  }
  stats(range, anchor, today) {
    const p = this.period(range, anchor), hs = this.habits(), all = Dates.range(p.from, p.to), days = all.length;
    const sum = (a, b) => hs.reduce((n, h) => n + this.count(h.id, a, b), 0);
    const rows = hs.map((h) => {
      const n = this.count(h.id, p.from, p.to), goal = h.freq === 'week' ? Math.max(1, Math.round(h.times * days / 7)) : Math.max(1, all.filter((d) => this.due(h, d)).length);
      return { h, n, goal, all: this.checks.get(h.id)?.size || 0, pct: Math.min(100, Math.round(n / goal * 100)) };
    }).filter((r) => r.n || ((!r.h.end || r.h.end > p.from) && r.h.start <= p.to));
    const to = p.to > today ? today : p.to;
    return {
      ...p, rows, total: sum(p.from, p.to), points: p.parts.map((x) => ({ l: x.l, v: x.from > today ? null : sum(x.from, x.to) })),
      ...this.streakStats(p.from, to), todos: this.s.all('d').filter((t) => t.date >= p.from && t.date <= p.to)
    };
  }
}
