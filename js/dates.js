// Datumshelfer. Ein Tag ist immer ein Text "JJJJ-MM-TT" in Ortszeit, ein Monat "JJJJ-MM".
const Dates = (() => {
  const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
  const DAYS = ['Montag', 'Dienstag', 'Mittwoch', 'Donnerstag', 'Freitag', 'Samstag', 'Sonntag'];
  const DAYS2 = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const p2 = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate());
  // Mittags rechnen, damit die Zeitumstellung keinen Tag verschiebt
  const parse = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d || 1, 12); };
  const today = () => iso(new Date());
  const add = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return iso(d); };
  const dow = (s) => (parse(s).getDay() + 6) % 7;
  const monday = (s) => add(s, -dow(s));
  const ym = (s) => s.slice(0, 7);
  const dim = (m) => { const [y, k] = m.split('-').map(Number); return new Date(y, k, 0).getDate(); };
  const addMonth = (m, n) => { const [y, k] = m.split('-').map(Number); return iso(new Date(y, k - 1 + n, 1, 12)).slice(0, 7); };
  const inMonth = (m, day) => m + '-' + p2(Math.min(day, dim(m)));
  const range = (from, to) => { const r = []; for (let d = from; d <= to; d = add(d, 1)) r.push(d); return r; };
  const week = (s) => { const m = monday(s); return range(m, add(m, 6)); };
  const diff = (a, b) => Math.round((parse(b) - parse(a)) / 864e5); // Tage von a bis b
  const kw = (s) => { // ISO-Kalenderwoche
    const th = parse(add(monday(s), 3)), first = new Date(th.getFullYear(), 0, 1, 12);
    return 1 + Math.floor(Math.round((th - first) / 864e5) / 7);
  };
  const dayMonth = (s) => parse(s).getDate() + '. ' + MONTHS[parse(s).getMonth()];
  const long = (s) => DAYS[dow(s)] + ', ' + dayMonth(s);
  const short = (s) => { const d = parse(s), m = MONTHS[d.getMonth()]; return d.getDate() + '. ' + (m.length > 4 ? m.slice(0, 3) + '.' : m) + ' ' + d.getFullYear(); };
  const month = (m) => MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4);
  return { MONTHS, DAYS, DAYS2, iso, parse, today, add, dow, monday, ym, dim, addMonth, inMonth, range, week, diff, kw, dayMonth, long, short, month };
})();
