// Oberfläche. Jede Änderung baut das HTML des Bereichs neu und gleicht nur die Unterschiede in die Seite ab.
(() => {
  const YEAR = '2027';
  const IN_CLAUDE = !!self.claude?.use;
  const $ = (s, el = document) => el.querySelector(s);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const keep = { // kleine Merkzettel nur für dieses Gerät
    get(k) { try { return JSON.parse(localStorage.getItem('mj.' + k)); } catch (e) { return null; } },
    set(k, v) { try { v == null ? localStorage.removeItem('mj.' + k) : localStorage.setItem('mj.' + k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  };

  const store = new Store(), L = new Logic(store);
  const post = new Post(store, (n) => toast(n === 1 ? 'Claude hat 1 Eintrag gemacht' : 'Claude hat ' + n + ' Einträge gemacht'));
  let sync = null, downloads = null, today = Dates.today(), hiddenAt = 0, dragging = false;
  const ui = {
    tab: 'heute', day: today, cal: 'w', range: 0, anchor: today, j: 0, per: 'm', refM: Dates.ym(today),
    refY: today.slice(5, 7) === '01' ? String(today.slice(0, 4) - 1) : today.slice(0, 4),
    f: keep.get('f') || {}, r: keep.get('r') || {}, sheets: []
  };

  // ---------- Symbole ----------
  const I = {
    heute: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8 12.3l2.8 2.8L16 9.6',
    woche: 'M5 5h14a1.5 1.5 0 0 1 1.5 1.5v12A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5v-12A1.5 1.5 0 0 1 5 5M3.5 10h17M8 3v4M16 3v4',
    ziele: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 7.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9M12 12h.01',
    stat: 'M4 4v16h16M7.5 15l3.5-4 3 2.5L19 8',
    journal: 'M6 3.5h12v17H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2M8.5 3.5v17M11.5 8h3.5',
    gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4M9 14.8a2.2 2.2 0 1 0 0 4.4a2.2 2.2 0 0 0 0-4.4',
    left: 'M15 5l-7 7 7 7', right: 'M9 5l7 7-7 7', plus: 'M12 5v14M5 12h14', minus: 'M5 12h14',
    info: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v5M12 8h.01', grip: 'M5 9h14M5 15h14',
    star: 'M12 4l2.4 5 5.6.7-4.1 3.8 1.1 5.5-5-2.8-5 2.8 1.1-5.5L4 9.7 9.600 9z'
  };
  const icon = (n, s = 24) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${I[n]}"></path></svg>`;
  const TICK = '<span class="chk"><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 8.5l3.2 3.2L13 5"></path></svg></span>';

  // ---------- Bausteine ----------
  const iconBtn = (n, act, label, attrs = '') => `<button type="button" class="icon" data-act="${act}" aria-label="${esc(label)}" ${attrs}>${icon(n)}</button>`;
  const seg = (act, items, cur, cls = '') => `<div class="seg ${cls}">${items.map(([v, l]) => `<button type="button" data-act="${act}" data-v="${v}" aria-pressed="${String(v) === String(cur)}">${esc(l)}</button>`).join('')}</div>`;
  const head = (sub, title, right = '') => `<header class="head"><div>${sub ? `<p class="sub">${esc(sub)}</p>` : ''}<h1>${esc(title)}</h1></div>${right}</header>`;
  const group = (title, body, right = '', k = '') => `<section class="group" ${k ? `data-k="${k}"` : ''}><div class="gh"><h2>${esc(title)}</h2>${right}</div>${body}</section>`;
  const empty = (t) => `<p class="empty">${esc(t)}</p>`;
  const list = (rows, none) => `<div class="list">${rows.length ? rows.join('') : empty(none)}</div>`;
  const pager = (act, label, nextOff) => `<div class="pager">${iconBtn('left', act, 'Zurück', 'data-n="-1"')}<b>${esc(label)}</b>${iconBtn('right', act, 'Weiter', `data-n="1" ${nextOff ? 'disabled' : ''}`)}</div>`;
  const opts = (items, cur) => items.map(([v, l]) => `<option value="${esc(v)}" ${v === (cur || '') ? 'selected' : ''}>${esc(l)}</option>`).join('');
  const goalOpts = (cur) => opts([['', 'Ohne Jahresziel'], ...L.goals().filter((g) => !g.done || g.id === cur).map((g) => [g.id, g.title])], cur);

  const days = (n) => n + (n === 1 ? ' Tag' : ' Tage');
  const dueText = (g) => { // Countdown eines Ziels
    if (!g.due || g.done) return '';
    const n = Dates.diff(today, g.due);
    return (n > 0 ? 'Noch ' + days(n) : n === 0 ? 'Heute ist der letzte Tag' : 'Seit ' + n * -1 + (n === -1 ? ' Tag' : ' Tagen') + ' fällig') + ' · bis ' + Dates.short(g.due);
  };
  const habitRow = ({ h, on, week, counts }, date, right) => `<button type="button" class="row ${counts ? '' : 'dim'}" data-k="${h.id}" data-act="habit" data-id="${h.id}" data-date="${date}" aria-pressed="${on}">${TICK}<span class="tx"><b>${esc(h.name)}</b>${h.extra ? `<small>${esc(h.extra)}</small>` : ''}${h.freq === 'week' ? `<small>${week} von ${h.times} diese Woche${week >= h.times ? ' – geschafft' : ''}</small>` : `<small>${h.freq === 'days' ? `${week} von ${h.days.length}` : week + '×'} diese Woche</small>`}</span>${right ? `<span class="val">${right}</span>` : ''}</button>`;
  const todoRow = (t) => { const g = t.goal && store.get(t.goal); return `<div class="row" data-k="${t.id}"><button type="button" class="tap ${t.done ? 'done' : ''}" data-act="todo" data-id="${t.id}" aria-pressed="${!!t.done}">${TICK}<span class="tx"><b>${esc(t.title)}</b>${g ? `<small>${esc(g.title)}</small>` : ''}</span></button>${iconBtn('info', 'editTodo', t.title + ' bearbeiten', `data-id="${t.id}"`)}</div>`; };
  // Vorbereitung für den nächsten Schultag: eine Aufgabe, darunter die Fächer
  const prepRow = (p) => `<div class="row col prep" data-k="prep"><button type="button" class="tap ${p.done ? 'done' : ''}" data-act="prepAll" data-date="${p.date}" aria-pressed="${p.done}">${TICK}<span class="tx"><b>Vorbereitung für ${Dates.DAYS[Dates.dow(p.next)]}</b><small>${p.items.filter((i) => i.on).length} von ${p.items.length} Fächern</small></span></button>${p.items.map((i) => `<button type="button" class="sub ${i.on ? 'done' : ''}" data-k="${i.f.id}" data-act="prepOne" data-date="${p.date}" data-id="${i.f.id}" aria-pressed="${i.on}">${TICK}<b>${esc(i.f.name)}</b></button>`).join('')}</div>`;
  const dayTasks = (date) => { const p = L.prep(date), t = L.todos(date); return { rows: [...(p ? [prepRow(p)] : []), ...t.map(todoRow)], all: [...(p ? [p] : []), ...t] }; };
  const hours = (l) => l.len > 1 ? `${l.n}.–${l.n + l.len - 1}. Stunde` : l.n + '. Stunde';
  const clock = (l) => { const t = L.times(), a = t[l.n]?.[0], b = t[l.n + l.len - 1]?.[1]; return a ? a + (b ? '–' + b : '') : ''; };
  const todoCount = (ts) => { // wie viele Aufgaben des Tages erledigt sind
    const n = ts.filter((t) => t.done).length;
    return ts.length ? `<div class="count" data-k="count"><p class="left"><span>Aufgaben</span><b>${n === ts.length ? 'Alle ' + n + ' erledigt' : n + ' von ' + ts.length + ' erledigt'}</b></p><div class="segs" aria-hidden="true">${ts.map((_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join('')}</div></div>` : '';
  };
  const eventRow = (e) => `<button type="button" class="row" data-k="${e.id}" data-act="editEvent" data-id="${e.id}"><span class="time">${e.from ? esc(e.from) : 'Ganzer Tag'}</span><span class="tx"><b>${esc(e.title)}</b>${e.to || e.note || e.rep ? `<small>${esc([e.to && 'bis ' + e.to, { w: 'jede Woche', m: 'jeden Monat', y: 'jedes Jahr' }[e.rep], e.note].filter(Boolean).join(' · '))}</small>` : ''}</span></button>`;

  // ---------- Bereiche ----------
  const pages = {
    heute() {
      const left = L.yearLeft(today, YEAR), d = L.day(today), plan = dayTasks(today), evs = L.events(today), loading = !store.recs.size && sync?.state === 'connecting';
      const segs = d.rows.filter((r) => r.counts).map((r) => `<i class="${r.on ? 'on' : ''}"></i>`).join('') || '<i></i>';
      return `<header class="hero"><div class="top"><h1>Heute, ${Dates.dayMonth(today)}</h1>${iconBtn('gear', 'settings', 'Einstellungen')}</div>
        <div class="nums"><div class="big" role="img" aria-label="${d.done} von ${d.total} geschafft">${d.done}<span>/${d.total}</span></div><div class="streak"><b>${L.streak(today)}</b>Tage in Folge</div></div>
        <div class="segs" aria-hidden="true">${segs}</div>${left ? `<p class="left"><span>${left.text}</span><b>${left.pre ? 'Start in ' + (left.left === 1 ? '1 Tag' : left.left + ' Tagen') : left.left ? 'Noch ' + days(left.left) : 'Letzter Tag'}</b></p>` : ''}</header>
      ${sync?.state === 'error' ? `<button type="button" class="card entry" data-act="settings"><h3 class="danger">Abgleich gestoppt</h3><p>${esc(sync.msg)}</p></button>` : ''}
      ${group('Checkliste', d.rows.length ? `<div class="list">${d.rows.map((r) => habitRow(r, today, L.count(r.h.id, YEAR + '-01-01', YEAR + '-12-31') + '× ' + YEAR)).join('')}</div>`
        : `<div class="card"><p class="sm">${loading ? 'Deine Einträge werden geladen …' : 'Noch keine Gewohnheiten. Leg deine erste an, dann kannst du sie hier jeden Tag abhaken.'}</p>${loading ? '' : '<button type="button" class="btn" data-act="newHabit">Gewohnheit anlegen</button>'}${!sync && !IN_CLAUDE ? '<button type="button" class="btn grey" data-act="join">Mit anderem Gerät verbinden</button>' : ''}</div>`,
        L.current().length ? '<button type="button" class="link" data-act="habits">Bearbeiten</button>' : '', 'check')}
      ${group('Heute geplant', todoCount(plan.all) + list([...evs.map(eventRow), ...plan.rows], 'Noch nichts geplant.'), '<button type="button" class="link" data-act="planToday">Planen</button>', 'plan')}`;
    },

    woche() {
      if (ui.cal === 's') return timetable();
      const w = Dates.week(ui.day), m = Dates.ym(ui.day), month = ui.cal === 'm', name = ui.day === today ? 'heute' : Dates.DAYS[Dates.dow(ui.day)];
      const has = (d) => ({ e: L.events(d).length, t: L.todos(d).some((t) => !t.done) });
      const dots = (d) => { const x = has(d); return `<span class="dots">${x.e ? '<i></i>' : ''}${x.t ? '<i class="t"></i>' : ''}</span>`; };
      const dayLabel = (d) => { const x = has(d); return `aria-label="${Dates.long(d)}${x.e ? ', Termine' : ''}${x.t ? ', offene Tagesziele' : ''}"`; };
      const weekGrid = `<div class="week">${w.map((d, i) => `<button type="button" data-act="day" data-v="${d}" class="${d === today ? 'now' : ''}" aria-pressed="${d === ui.day}" ${dayLabel(d)}>${Dates.DAYS2[i]}<b>${+d.slice(8)}</b>${dots(d)}</button>`).join('')}</div>`;
      const first = Dates.monday(m + '-01'), last = Dates.add(Dates.monday(Dates.inMonth(m, 31)), 6);
      const monthGrid = () => `<div class="card"><div class="month">${Dates.DAYS2.map((d) => `<span>${d}</span>`).join('')}${Dates.range(first, last).map((d) => `<button type="button" data-act="day" data-v="${d}" class="${d === today ? 'now' : ''} ${Dates.ym(d) === m ? '' : 'out'}" aria-pressed="${d === ui.day}" ${dayLabel(d)}>${+d.slice(8)}${dots(d)}</button>`).join('')}</div></div>`;
      const tasks = dayTasks(ui.day), school = L.school(ui.day), free = L.breakOn(ui.day);
      const hs = ui.day <= today ? L.day(ui.day).rows : [];
      const plan = group('Tagesziele', `<div class="card"><label for="todo">Neues Tagesziel für ${name}</label><input id="todo" data-f="todo" data-enter="addTodo" enterkeyhint="done" autocomplete="off" value="${esc(ui.f.todo)}" placeholder="Was willst du schaffen?">
          <div class="inline"><select id="todoGoal" data-f="todoGoal" aria-label="Jahresziel zuordnen">${goalOpts(ui.f.todoGoal)}</select><button type="button" class="btn flat" data-act="addTodo">Hinzufügen</button></div></div>
          ${todoCount(tasks.all)}${list(tasks.rows, 'Für ' + name + ' ist noch nichts geplant.')}`, '', 'todos');
      const evs = group('Termine', list(L.events(ui.day).map(eventRow), 'Keine Termine.'), '<button type="button" class="link" data-act="newEvent">Termin anlegen</button>', 'events');
      return `${head(month ? 'KW ' + Dates.kw(ui.day) : Dates.dayMonth(w[0]) + ' – ' + Dates.dayMonth(w[6]), month ? 'Kalender' : 'Woche', ui.day === today ? '' : '<button type="button" class="link" data-act="goToday">Heute</button>')}
        ${calSeg()}
        <div class="group" data-k="cal-${ui.cal}">${pager('move', month ? Dates.month(m) : 'KW ' + Dates.kw(ui.day))}${month ? monthGrid() : weekGrid}<div class="legend"><span><i></i>Termin</span><span><i class="t"></i>offenes Tagesziel</span></div></div>
        ${head(Dates.short(ui.day), Dates.DAYS[Dates.dow(ui.day)]).replace('<h1>', '<h2 class="dayname">').replace('</h1>', '</h2>')}
        ${month ? evs + plan : plan + evs}
        ${school.length || (free && L.lessons().length) ? group('Schule', list(school.map((l) => `<div class="row" data-k="${l.id}"><span class="tx"><b>${esc(L.s.get(l.f).name)}</b>${clock(l) || l.room ? `<small>${esc([clock(l), l.room].filter(Boolean).join(' · '))}</small>` : ''}</span><span class="val">${hours(l)}</span></div>`), 'Frei: ' + (free?.title || '')), '', 'school') : ''}
        ${hs.length ? group('Gewohnheiten', `<div class="list">${hs.map((r) => habitRow(r, ui.day)).join('')}</div>`, '', 'habits') : ''}`;
    },

    ziele() {
      const goals = L.goals(), cats = L.cats(), todos = store.all('d'), top = L.top3();
      const row = (g, lead = '') => {
        const mine = todos.filter((t) => t.goal === g.id), done = mine.filter((t) => t.done).length;
        return `<button type="button" class="row ${g.done ? 'done' : ''}" data-k="${lead ? 'top-' : ''}${g.id}" data-act="editGoal" data-id="${g.id}">${lead}<span class="tx"><b>${esc(g.title)}</b>${dueText(g) ? `<small class="due">${dueText(g)}</small>` : ''}${g.note ? `<small>${esc(g.note)}</small>` : ''}${mine.length ? `<small>${done} von ${mine.length} Tageszielen erledigt</small>` : ''}</span>${g.done ? '<span class="val">Erreicht</span>' : ''}${g.top && !lead ? `<span class="val" role="img" aria-label="Top 3">${icon('star', 21)}</span>` : ''}</button>`;
      };
      const num = (n) => `<span class="time num">${n}</span>`;
      const slots = [];
      for (let n = 1; n <= 3; n++) {
        const here = top.filter((g) => g.top === n);
        slots.push(...here.map((g) => row(g, num(n))));
        if (!here.length) slots.push(`<button type="button" class="row" data-k="slot-${n}" data-act="pickTop" data-n="${n}">${num(n)}<span class="tx"><span class="sm">Noch frei</span></span></button>`);
      }
      const orphan = goals.filter((g) => !cats.some((c) => c.id === g.cat));
      const plus = (id, name) => iconBtn('plus', 'newGoal', 'Ziel in ' + name + ' anlegen', `data-cat="${id}"`);
      const cur = cats.some((c) => c.id === ui.f.cat) ? ui.f.cat : '';
      return `${head('Was ich mir vornehme', 'Ziele ' + YEAR)}
        ${group('Meine Top 3', `<div class="list">${slots.join('')}</div>`, '', 'top')}
        <div class="card"><label for="goal">Ziel hinzufügen</label><input id="goal" data-f="goal" data-enter="addGoal" enterkeyhint="done" autocomplete="off" value="${esc(ui.f.goal)}" placeholder="Neues Ziel">
          ${catChips(cats, cur, 'pickCat')}<button type="button" class="btn" data-act="addGoal">Ziel speichern</button></div>
        ${cats.map((c) => { const gs = goals.filter((g) => g.cat === c.id); return group(c.name, list(gs.map((g) => row(g)), 'Noch kein Ziel.'), plus(c.id, c.name), c.id); }).join('')}
        ${orphan.length ? group('Ohne Kategorie', list(orphan.map((g) => row(g)), ''), '', 'orphan') : ''}
        <button type="button" class="btn grey" data-act="cats">Kategorien bearbeiten</button>`;
    },

    stat() {
      const s = L.stats(ui.range, ui.anchor, today), y = ui.anchor.slice(0, 4);
      const label = [Dates.dayMonth(s.from) + ' – ' + Dates.dayMonth(s.to), Dates.month(Dates.ym(ui.anchor)), y][ui.range];
      const gs = store.all('g'), line = (a, b) => `<div class="row"><span class="tx"><b>${a}</b></span><span class="val">${b}</span></div>`;
      return `${head('KW ' + Dates.kw(today) + ', ' + y, 'Übersicht')}
        ${seg('range', [[0, 'Woche'], [1, 'Monat'], [2, 'Jahr']], ui.range)}
        ${pager('movePeriod', label, s.to >= today)}
        <div class="card"><p class="sm">Gewohnheiten</p><p class="sum">${s.total}× <span>abgehakt</span></p>${chart(s.points)}</div>
        ${list(s.rows.map((r) => `<div class="row col" data-k="${r.h.id}"><div class="between"><b>${esc(r.h.name)}</b><span class="val">${r.n} von ${r.goal}</span></div><div class="bar"><i style="width:${r.pct}%"></i></div><small class="small">Insgesamt ${r.all}×</small></div>`), 'Sobald du Gewohnheiten abhakst, siehst du hier, wie oft.')}
        <div class="list">${line('Vollständige Tage', s.days)}${line('Längste Serie', s.best + (s.best === 1 ? ' Tag' : ' Tage'))}${line('Tagesziele erledigt', s.todos.filter((t) => t.done).length + ' von ' + s.todos.length)}${line('Jahresziele erreicht', gs.filter((g) => g.done).length + ' von ' + gs.length)}</div>`;
    },

    journal() {
      const J = JOURNAL[ui.j];
      return `${head('', 'Journal')}${seg('j', [...JOURNAL.map((x, i) => [i, x.tab]), [3, 'Reflexion']], ui.j, 'four')}${J ? journalList(J) : reflection()}`;
    }
  };

  const calSeg = () => seg('cal', [['w', 'Woche'], ['m', 'Monat'], ['s', 'Stundenplan']], ui.cal);
  const timetable = () => {
    const ls = L.lessons(), cols = ls.some((l) => l.day === 6) ? 7 : ls.some((l) => l.day === 5) ? 6 : 5, rows = Math.max(6, ...ls.map((l) => l.n + l.len - 1)), t = L.times(), now = Dates.dow(today);
    const taken = new Set(ls.flatMap((l) => Array.from({ length: l.len }, (_, i) => l.day + '-' + (l.n + i))));
    const cells = [];
    for (let n = 1; n <= rows; n++) {
      cells.push(`<div class="hr" style="grid-area:${n + 1}/1"><b>${n}</b>${t[n]?.[0] ? `<small>${esc(t[n][0])}</small>` : ''}</div>`);
      for (let d = 0; d < cols; d++) if (!taken.has(d + '-' + n)) cells.push(`<button type="button" class="slot" style="grid-area:${n + 1}/${d + 2}" data-act="newLesson" data-day="${d}" data-n="${n}" aria-label="${Dates.DAYS[d]}, ${n}. Stunde: Fach eintragen"></button>`);
    }
    for (const l of ls) cells.push(`<button type="button" class="les ${l.day === now ? 'now' : ''}" style="grid-area:${l.n + 1}/${l.day + 2}/span ${l.len}" data-act="editLesson" data-id="${l.id}" aria-label="${Dates.DAYS[l.day]}, ${hours(l)}: ${esc(store.get(l.f).name)}"><b lang="de">${esc(store.get(l.f).name)}</b>${l.room ? `<small>${esc(l.room)}</small>` : ''}</button>`);
    const br = L.breakOn(today);
    return `${head(br ? 'Gerade frei: ' + br.title : 'KW ' + Dates.kw(today), 'Stundenplan')}${calSeg()}
      <div class="tt" data-k="tt" style="grid-template-columns:34px repeat(${cols},minmax(0,1fr))">${Array.from({ length: cols }, (_, d) => `<span class="${d === now ? 'now' : ''}" style="grid-area:1/${d + 2}">${Dates.DAYS2[d]}</span>`).join('')}${cells.join('')}</div>
      <p class="small">Tippe auf ein leeres Feld, um ein Fach einzutragen. Am Tag davor steht unter „Heute geplant“ automatisch die Vorbereitung.</p>
      <div class="list"><button type="button" class="row" data-act="subjects"><span class="tx"><b>Fächer</b><small>Welche du vorbereiten musst</small></span><span class="val">${icon('right', 21)}</span></button><button type="button" class="row" data-act="hoursEdit"><span class="tx"><b>Uhrzeiten</b><small>Wann jede Stunde beginnt und endet</small></span><span class="val">${icon('right', 21)}</span></button><button type="button" class="row" data-act="breaks"><span class="tx"><b>Ferien und freie Tage</b><small>Dann gibt es keine Vorbereitung</small></span><span class="val">${icon('right', 21)}</span></button></div>`;
  };

  const JOURNAL = [
    { kind: 'lektion', tab: 'Lektionen', neu: 'Neue Lektion', ask: 'Was habe ich daraus gelernt und wie wende ich es an?' },
    { kind: 'erkenntnis', tab: 'Erkenntnis', neu: 'Neue Erkenntnis', ask: 'Was habe ich erkannt?' },
    { kind: 'idee', tab: 'Ideen', neu: 'Neue Idee', ask: 'Worum geht es?' }
  ];
  const journalList = (J) => {
    const es = store.all('j').filter((e) => e.kind === J.kind).sort((a, b) => b.date.localeCompare(a.date) || (b.made || 0) - (a.made || 0));
    return `<div class="card" data-k="new-${J.kind}"><div class="between"><label for="jt-${J.kind}">${J.neu}</label><span class="val">${Dates.short(today)}</span></div>
      <input id="jt-${J.kind}" data-f="jt-${J.kind}" autocomplete="off" value="${esc(ui.f['jt-' + J.kind])}" placeholder="Überschrift"><textarea id="jb-${J.kind}" data-f="jb-${J.kind}" aria-label="${J.ask}" placeholder="${J.ask}">${esc(ui.f['jb-' + J.kind])}</textarea>
      <button type="button" class="btn" data-act="addEntry">Speichern</button></div>
      ${es.length ? es.map((e) => `<button type="button" class="card entry" data-k="${e.id}" data-act="editEntry" data-id="${e.id}"><span class="small">${Dates.short(e.date)}</span><h3>${esc(e.title)}</h3>${e.text ? `<p>${esc(e.text)}</p>` : ''}</button>`).join('') : '<p class="empty" data-k="none">Noch keine Einträge.</p>'}`;
  };

  // Fragen der Reflexion: erfolge = Anzahl einzelner Zeilen
  const QUESTIONS = {
    m: [['gut', 'Was habe ich diesen Monat gut gemacht?'], ['besser', 'Was kann ich nächsten Monat besser machen?'], ['erfolg', 'Meine 3 größten Erfolge', 3], ['lektion', 'Meine größte Lektion diesen Monat'], ['dank', 'Wofür bin ich diesen Monat dankbar?'], ['schwer', 'Das Schwerste an diesem Monat war …']],
    y: [['gut', 'Was habe ich dieses Jahr gut gemacht?'], ['besser', 'Was kann ich nächstes Jahr besser machen?'], ['werden', 'Wie kann ich selbst besser werden?'], ['erfolg', 'Meine 6 größten Erfolge', 6], ['lektion', 'Meine größte Lektion dieses Jahr'], ['dank', 'Wofür bin ich dieses Jahr dankbar?'], ['schwer', 'Das Schwerste an diesem Jahr war …']]
  };
  const refText = (id) => ui.r[id] ?? store.get(id)?.text ?? '';
  const reflection = () => {
    const m = ui.per === 'm', key = m ? ui.refM : ui.refY + '-00';
    const area = (id, label) => `<textarea id="${id}" data-r="${id}" aria-label="${esc(label)}" placeholder="Schreib los">${esc(refText(id))}</textarea>`;
    const line = (id, n) => `<input id="${id}" data-r="${id}" autocomplete="off" aria-label="Erfolg ${n}" placeholder="${n}." value="${esc(refText(id))}">`;
    const wins = m ? [] : Dates.MONTHS.map((name, i) => { const p = ui.refY + '-' + String(i + 1).padStart(2, '0'); return [name, [1, 2, 3].map((n) => refText(`r_${p}_erfolg${n}`).trim()).filter(Boolean)]; }).filter((x) => x[1].length);
    return `${seg('per', [['m', 'Monat'], ['y', 'Jahr']], ui.per)}${pager('moveRef', m ? Dates.month(ui.refM) : ui.refY, m ? ui.refM >= Dates.ym(today) : ui.refY >= today.slice(0, 4))}
      ${QUESTIONS[ui.per].map(([k, l, n]) => `<section class="card" data-k="${key}-${k}"><h2 class="lab">${l}</h2>${k === 'erfolg' && wins.length ? `<p class="sm">Aus deinen Monaten: ${wins.map(([name, w]) => `${name}: ${esc(w.join(', '))}`).join(' · ')}</p>` : ''}${n ? Array.from({ length: n }, (_, i) => line(`r_${key}_${k}${i + 1}`, i + 1)).join('') : area(`r_${key}_${k}`, l)}</section>`).join('')}
      <p class="small" data-k="auto">Wird beim Schreiben automatisch gespeichert.</p>`;
  };

  const catChips = (cats, cur, act) => `<div class="chips">${cats.map((c) => `<button type="button" class="chip" data-act="${act}" data-v="${c.id}" aria-pressed="${c.id === cur}">${esc(c.name)}</button>`).join('')}<button type="button" class="chip" data-act="newCat">+ Kategorie</button></div>`;

  function chart(pts) {
    const W = Math.min(640, innerWidth) - 68, H = 176, top = 34, base = 144, max = Math.max(1, ...pts.map((p) => p.v || 0));
    const x = (i) => Math.round(21 + i * (W - 42) / (pts.length - 1)), y = (v) => Math.round(base - v / max * (base - top));
    const known = pts.map((p, i) => ({ ...p, i })).filter((p) => p.v !== null);
    return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="${H}" role="img" aria-label="${esc('Abgehakt: ' + known.map((p) => p.l + ' ' + p.v).join(', '))}">
      <path d="M0 ${top}H${W}M0 ${(top + base) / 2}H${W}M0 ${base}H${W}" stroke="#38383A" fill="none"></path>
      <polyline points="${known.map((p) => x(p.i) + ',' + y(p.v)).join(' ')}" fill="none" stroke="#FF9F0A" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></polyline>
      ${pts.map((p, i) => `<g>${p.v === null ? '' : `<circle cx="${x(i)}" cy="${y(p.v)}" r="4.5" fill="#FF9F0A"></circle><text x="${x(i)}" y="${y(p.v) - 11}" text-anchor="middle" font-size="12" font-weight="600" fill="#FFFFFF">${p.v}</text>`}<text x="${x(i)}" y="${H - 8}" text-anchor="middle" font-size="12" fill="#A1A1A8">${esc(p.l)}</text></g>`).join('')}</svg>`;
  }

  // ---------- Blätter ----------
  const vfield = (id, label, html) => `<div class="field"><label class="sm" for="${id}">${label}</label>${html}</div>`;
  const vin = (v, k, label, attrs = '') => vfield('v-' + k, label, `<input id="v-${k}" data-v="${k}" autocomplete="off" value="${esc(v[k])}" ${attrs}>`);
  const varea = (v, k, label, ph = '') => vfield('v-' + k, label, `<textarea id="v-${k}" data-v="${k}" placeholder="${esc(ph)}">${esc(v[k])}</textarea>`);
  const del = (act, label) => `<button type="button" class="btn danger" data-act="${act}">${label}</button>`;
  const stepper = (label, k, val) => `<div class="between"><span class="step"><span>${label}</span></span><span class="step"><button type="button" data-act="bump" data-key="${k}" data-n="-1" aria-label="${label}: weniger">${icon('minus', 21)}</button><b>${val}</b><button type="button" data-act="bump" data-key="${k}" data-n="1" aria-label="${label}: mehr">${icon('plus', 21)}</button></span></div>`;
  const sheets = {
    habits: { title: 'Gewohnheiten', body: () => `<div class="list" data-sort="h">${L.current().map((h) => `<div class="row" data-k="${h.id}" data-id="${h.id}"><button type="button" class="tap" data-act="editHabit" data-id="${h.id}"><span class="tx"><b>${esc(h.name)}</b><small>${L.rhythm(h)}</small></span></button><button type="button" class="icon drag" aria-label="${esc(h.name)} verschieben, mit Pfeiltasten hoch oder runter">${icon('grip')}</button></div>`).join('') || empty('Noch keine Gewohnheiten.')}</div><button type="button" class="btn" data-act="newHabit">Neue Gewohnheit</button>` },
    habit: {
      title: (v) => v.id ? 'Gewohnheit' : 'Neue Gewohnheit', save: 'saveHabit', body: (v) => `<div class="card">${vin(v, 'name', 'Name', 'placeholder="Name der Gewohnheit"')}${vin(v, 'extra', 'Zusatz (freiwillig)', 'placeholder="z. B. Uhrzeit, Menge oder Notiz"')}</div>
        <div class="card"><p class="sm">Wie oft?</p>${seg('freq', [['day', 'Täglich'], ['days', 'Feste Tage'], ['week', 'Pro Woche']], v.freq, 'four')}${v.freq === 'days' ? `<div class="wdays">${Dates.DAYS2.map((n, i) => `<button type="button" class="chip" data-act="wday" data-v="${i}" aria-label="${Dates.DAYS[i]}" aria-pressed="${v.days.includes(i)}">${n}</button>`).join('')}</div>` : ''}${v.freq === 'week' ? `<div class="between"><span class="step"><span>Pro Woche</span></span><span class="step"><button type="button" data-act="times" data-n="-1" aria-label="Weniger">${icon('minus', 21)}</button><b>${v.times}</b><button type="button" data-act="times" data-n="1" aria-label="Mehr">${icon('plus', 21)}</button></span></div>` : ''}</div>
        <div class="card">${vin(v, 'start', 'Zählt ab', 'type="date"')}</div>${v.id ? del('delHabit', 'Gewohnheit löschen') : ''}`
    },
    event: {
      title: (v) => v.id ? 'Termin' : 'Neuer Termin', save: 'saveEvent', body: (v) => `<div class="card">${vin(v, 'title', 'Titel', 'placeholder="Was steht an?"')}${vin(v, 'date', 'Datum', 'type="date"')}<div class="two">${vin(v, 'from', 'Von (leer = ganzer Tag)', 'type="time"')}${vin(v, 'to', 'Bis', 'type="time"')}</div></div>
        <div class="card">${vfield('v-rep', 'Wiederholen', `<select id="v-rep" data-v="rep">${opts([['', 'Nie'], ['w', 'Jede Woche'], ['m', 'Jeden Monat'], ['y', 'Jedes Jahr']], v.rep)}</select>`)}${v.rep ? vin(v, 'until', 'Endet am (leer = nie)', 'type="date"') : ''}</div><div class="card">${varea(v, 'note', 'Notiz')}</div>${v.id ? del('delEvent', v.rep ? 'Alle Wiederholungen löschen' : 'Termin löschen') : ''}`
    },
    todo: { title: () => 'Tagesziel', save: 'saveTodo', body: (v) => `<div class="card">${vin(v, 'title', 'Tagesziel')}${vin(v, 'date', 'Datum', 'type="date"')}${vfield('v-goal', 'Jahresziel', `<select id="v-goal" data-v="goal">${goalOpts(v.goal)}</select>`)}</div>${del('delTodo', 'Tagesziel löschen')}` },
    goal: {
      title: (v) => v.id ? 'Ziel' : 'Neues Ziel', save: 'saveGoal', body: (v) => `<div class="card">${vin(v, 'title', 'Ziel', 'placeholder="Neues Ziel"')}${vin(v, 'due', 'Bis wann? (leer = ohne Countdown)', 'type="date"')}${varea(v, 'note', 'Notiz (freiwillig)')}</div><div class="card"><p class="sm">Kategorie</p>${catChips(L.cats(), v.cat, 'vCat')}</div>
        <div class="list"><button type="button" class="row" data-act="vTop" aria-pressed="${!!v.top}">${TICK}<span class="tx"><b>Gehört zu meinen Top 3</b></span></button><button type="button" class="row" data-act="vDone" aria-pressed="${!!v.done}">${TICK}<span class="tx"><b>Ziel erreicht</b></span></button></div>
        <div class="field"><button type="button" class="btn grey" data-act="ideas">Vorschläge holen</button><p class="small">Kopiert dieses Ziel mit Notiz und Tageszielen und den Stand deiner Gewohnheiten als Frage für Claude.</p></div>
        ${v.id ? group('Tagesziele dazu', list(store.all('d').filter((t) => t.goal === v.id).sort((a, b) => b.date.localeCompare(a.date)).map((t) => `<div class="row ${t.done ? 'done' : ''}" data-k="${t.id}"><span class="tx"><b>${esc(t.title)}</b></span><span class="val">${Dates.short(t.date)}</span></div>`), 'Noch keine. Im Bereich Woche kannst du Tagesziele diesem Ziel zuordnen.')) + del('delGoal', 'Ziel löschen') : ''}`
    },
    lesson: {
      title: (v) => v.id ? 'Stunde' : 'Neue Stunde', save: 'saveLesson', body: (v) => `<div class="card"><p class="sm">Fach</p><div class="chips">${L.subjects().map((f) => `<button type="button" class="chip" data-act="vSub" data-v="${f.id}" aria-pressed="${f.id === v.f}">${esc(f.name)}</button>`).join('')}<button type="button" class="chip" data-act="newSubject">+ Fach</button></div></div>
        <div class="card"><p class="sm">Tag</p><div class="wdays">${Dates.DAYS2.map((n, i) => `<button type="button" class="chip" data-act="vDay" data-v="${i}" aria-label="${Dates.DAYS[i]}" aria-pressed="${i === v.day}">${n}</button>`).join('')}</div>${stepper('Beginnt in Stunde', 'n', v.n)}${stepper('Wie viele Stunden', 'len', v.len)}</div>
        <div class="card">${vin(v, 'room', 'Raum (freiwillig)')}</div>${v.id ? del('delLesson', 'Stunde löschen') : ''}`
    },
    subjects: { title: 'Fächer', body: () => `${list(L.subjects().map((f) => `<button type="button" class="row" data-k="${f.id}" data-act="editSubject" data-id="${f.id}"><span class="tx"><b>${esc(f.name)}</b><small>${f.prep === false ? 'Ohne Vorbereitung' : 'Mit Vorbereitung'}</small></span><span class="val">${icon('right', 21)}</span></button>`), 'Noch keine Fächer.')}<button type="button" class="btn" data-act="newSubject">Neues Fach</button>` },
    subject: { title: (v) => v.id ? 'Fach' : 'Neues Fach', save: 'saveSubject', body: (v) => `<div class="card">${vin(v, 'name', 'Name', 'data-enter="saveSubject" enterkeyhint="done" placeholder="Name des Fachs"')}</div><div class="list"><button type="button" class="row" data-act="vPrep" aria-pressed="${v.prep}">${TICK}<span class="tx"><b>Muss ich vorbereiten</b><small>Erscheint am Tag davor in der Vorbereitung</small></span></button></div>${v.id ? del('delSubject', 'Fach löschen') : ''}` },
    hours: { title: 'Uhrzeiten', save: 'saveHours', body: (v) => `<div class="card">${Array.from({ length: 12 }, (_, i) => i + 1).map((n) => `<div class="hours"><b>${n}.</b><input type="time" id="v-a${n}" data-v="a${n}" aria-label="${n}. Stunde, Beginn" value="${esc(v['a' + n])}"><input type="time" id="v-b${n}" data-v="b${n}" aria-label="${n}. Stunde, Ende" value="${esc(v['b' + n])}"></div>`).join('')}</div>` },
    breaks: { title: 'Ferien und freie Tage', body: () => `${list(L.breaks().map((x) => `<button type="button" class="row" data-k="${x.id}" data-act="editBreak" data-id="${x.id}"><span class="tx"><b>${esc(x.title)}</b><small>${Dates.short(x.from)}${x.to !== x.from ? ' – ' + Dates.short(x.to) : ''}</small></span><span class="val">${icon('right', 21)}</span></button>`), 'Noch nichts eingetragen.')}<button type="button" class="btn" data-act="newBreak">Hinzufügen</button>` },
    brk: { title: 'Ferien oder freier Tag', save: 'saveBreak', body: (v) => `<div class="card">${vin(v, 'title', 'Name', 'placeholder="z. B. Osterferien"')}<div class="two">${vin(v, 'from', 'Erster freier Tag', 'type="date"')}${vin(v, 'to', 'Letzter freier Tag', 'type="date"')}</div></div>${v.id ? del('delBreak', 'Löschen') : ''}` },
    pickTop: { title: 'Top 3 wählen', body: (v) => `${list(L.goals().filter((g) => !g.top && !g.done).map((g) => `<button type="button" class="row" data-k="${g.id}" data-act="setTop" data-id="${g.id}" data-n="${v.n}"><span class="tx"><b>${esc(g.title)}</b></span></button>`), 'Leg zuerst ein Ziel an, dann kannst du es hier auswählen.')}<button type="button" class="btn" data-act="newGoal" data-top="${v.n}">Neues Ziel</button>` },
    frage: { title: 'Für Claude', body: (v) => `<div class="card">${varea(v, 'text', 'Text markieren, kopieren und bei Claude einfügen')}</div>` },
    cats: { title: 'Kategorien', body: () => `${list(L.cats().map((c) => `<button type="button" class="row" data-k="${c.id}" data-act="editCat" data-id="${c.id}"><span class="tx"><b>${esc(c.name)}</b></span><span class="val">${icon('right', 21)}</span></button>`), 'Noch keine Kategorien.')}<button type="button" class="btn" data-act="newCat">Neue Kategorie</button>` },
    cat: { title: (v) => v.id ? 'Kategorie' : 'Neue Kategorie', save: 'saveCat', body: (v) => `<div class="card">${vin(v, 'name', 'Name', 'data-enter="saveCat" enterkeyhint="done" placeholder="Name der Kategorie"')}</div>${v.id ? del('delCat', 'Kategorie löschen') : ''}` },
    entry: { title: 'Eintrag', save: 'saveEntry', body: (v) => `<div class="card">${vin(v, 'title', 'Überschrift')}${varea(v, 'text', 'Text')}${vin(v, 'date', 'Datum', 'type="date"')}</div>${del('delEntry', 'Eintrag löschen')}` },
    settings: {
      title: 'Einstellungen', body: () => {
        const [a, b] = syncText();
        return `${group('Alle Geräte', `<div class="list"><div class="row"><span class="tx"><b>${esc(a)}</b><small>${esc(b)}</small></span></div>${sync ? '<button type="button" class="row link" data-act="syncNow">Jetzt abgleichen</button>' : ''}${IN_CLAUDE ? '' : sync ? '<button type="button" class="row link" data-act="addDevice">Weiteres Gerät hinzufügen</button><button type="button" class="row link" data-act="widget">Widget für den Home-Bildschirm</button><button type="button" class="row danger" data-act="unlink">Verbindung auf diesem Gerät trennen</button>' : '<button type="button" class="row link" data-act="join">Mit Code verbinden</button><button type="button" class="row link" data-act="link">Erstes Gerät einrichten</button>'}</div>`)}
        ${IN_CLAUDE ? '' : group('Claude trägt ein', `<div class="list"><div class="row"><span class="tx"><b>${post.key ? 'Freigeschaltet' : 'Noch nicht freigeschaltet'}</b><small>${post.key ? 'Was du Claude im Chat sagst, erscheint hier von selbst. Claude kann deine Einträge nicht lesen.' : 'Claude kann dann im Chat für dich eintragen, aber nichts lesen.'}</small></span></div><button type="button" class="row link" data-act="postCode">${post.key ? 'Code noch einmal zeigen' : 'Claude freischalten'}</button>${post.key ? '<button type="button" class="row danger" data-act="postOff">Claude sperren</button>' : ''}</div>`)}
        ${group('Backup', `<div class="list">${IN_CLAUDE && !downloads ? '' : '<button type="button" class="row link" data-act="export">Alles als Datei sichern</button>'}<button type="button" class="row link" data-act="import">Backup einlesen</button></div>`)}
        ${IN_CLAUDE || matchMedia('(display-mode: standalone)').matches || navigator.standalone ? '' : group('Als App auf iPhone und iPad', '<div class="card"><ol class="steps"><li>Diese Seite in Safari öffnen.</li><li>Auf Teilen tippen.</li><li>„Zum Home-Bildschirm“ wählen.</li></ol></div>')}
        ${store.persistent || IN_CLAUDE ? '' : '<p class="small danger">Dieser Browser speichert gerade nichts dauerhaft auf dem Gerät. Schalte den privaten Modus aus.</p>'}<p class="small">${[...store.recs.values()].filter((r) => !r.del && r.id[0] !== 's').length} Datensätze gespeichert</p>`;
      }
    },
    link: {
      title: 'Erstes Gerät', save: 'doLink', saveLabel: 'Verbinden', body: (v) => `${v.err ? `<div class="card"><p class="danger" role="alert">${esc(v.err)}</p></div>` : ''}
        <div class="card"><p class="sm">Deine Einträge liegen in einem privaten Repository in deinem GitHub-Konto. Nur du kannst sie lesen.</p><ol class="steps"><li><a href="https://github.com/new" target="_blank" rel="noopener">Neues Repository anlegen</a>, unbedingt „Private“ wählen.</li><li><a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">Zugangsschlüssel erstellen</a>: nur dieses Repository auswählen, bei „Contents“ „Read and write“ erlauben.</li><li>Beides hier eintragen.</li></ol>${vin(v, 'repo', 'Repository', 'autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="name/repository"')}${vin(v, 'token', 'Zugangsschlüssel', 'type="password" autocapitalize="none" autocorrect="off" spellcheck="false"')}</div>`
    },
    widget: {
      title: 'Widget', body: (v) => `<div class="card"><p class="sm">Zeigt deinen Stand von heute auf dem Home-Bildschirm. Abhaken geht weiter nur in der App.</p><ol class="steps"><li>Lade die kostenlose App <a href="https://apps.apple.com/app/scriptable/id1405459188" target="_blank" rel="noopener">Scriptable</a>.</li><li>Kopiere hier das Skript. Tippe in Scriptable oben rechts auf +, füge es ein und nenn es „Mein Jahr“.</li></ol><button type="button" class="btn" data-act="copyWidget" ${v.code ? '' : 'disabled'}>${v.code ? 'Skript kopieren' : v.err || 'Wird geladen …'}</button></div>
        <div class="card"><ol class="steps" start="3"><li>Kopiere den Code. Starte das Skript in Scriptable mit dem Dreieck und füge den Code dort ein. Er ist geheim wie ein Passwort.</li></ol><button type="button" class="btn grey" data-act="copyCode">Code kopieren</button></div>
        <div class="card"><ol class="steps" start="4"><li>Halte den Home-Bildschirm gedrückt und füge ein Widget von Scriptable hinzu.</li><li>Halte das neue Widget gedrückt, tippe auf „Widget bearbeiten“ und wähle bei „Script“ „Mein Jahr“.</li></ol></div>`
    },
    join: {
      title: 'Mit Code verbinden', save: 'doLink', saveLabel: 'Verbinden', body: (v) => `${v.err ? `<div class="card"><p class="danger" role="alert">${esc(v.err)}</p></div>` : ''}
        <div class="card"><ol class="steps"><li>Öffne die App auf dem Gerät, das schon verbunden ist.</li><li>Tippe dort auf Einstellungen, dann auf „Weiteres Gerät hinzufügen“ und kopiere den Code.</li><li>Tippe hier auf „Code einfügen“.</li></ol>${vin(v, 'code', 'Code', 'type="password" autocapitalize="none" autocorrect="off" spellcheck="false"')}<button type="button" class="btn grey" data-act="pasteCode">Code einfügen</button></div>`
    },
    addDevice: {
      title: 'Weiteres Gerät', body: () => `${group('1. Hier', '<div class="card"><p class="sm">Kopiere den Code. Er öffnet alle deine Einträge: Behandle ihn wie ein Passwort und schick ihn niemandem.</p><button type="button" class="btn" data-act="copyCode">Code kopieren</button></div>')}
        ${group('2. Auf dem neuen Gerät', `<div class="card"><ol class="steps"><li>Öffne ${esc(location.host + location.pathname.replace(/index\.html$/, ''))} im Browser, auf iPhone und iPad in Safari.</li><li>iPhone und iPad: Teilen → „Zum Home-Bildschirm“. Öffne die App dann über das neue Icon.</li><li>Einstellungen → „Mit Code verbinden“ → „Code einfügen“.</li></ol><p class="sm">Zwischen Geräten mit derselben Apple-ID wandert der kopierte Code meist von selbst mit. Das funktioniert nur kurz nach dem Kopieren.</p></div>`)}`
    }
  };
  const syncText = () => {
    if (!sync) return ['Nur auf diesem Gerät gespeichert', 'Verbinde deine Geräte, damit iPhone, iPad und Computer denselben Stand zeigen.'];
    const where = sync.mode === 'claude' ? 'Gespeichert in deinem Claude-Konto, auf allen Geräten gleich.' : 'Gespeichert in ' + sync.cfg.repo + '.';
    return { ok: ['Alles abgeglichen', where], busy: ['Wird abgeglichen …', where], connecting: ['Verbindung wird aufgebaut …', where], offline: ['Gerade nicht verbunden', 'Auf diesem Gerät ist alles gespeichert. Der Abgleich folgt, sobald du online bist.'], error: ['Abgleich gestoppt', sync.msg] }[sync.state];
  };

  const sheetHtml = (s, i) => {
    if (s.kind === 'ask') return `<div class="wrap" data-k="s${s.n}" data-act="backdrop"><div class="ask" role="alertdialog" aria-modal="true" aria-label="${esc(s.title)}"><div class="card"><b>${esc(s.title)}</b>${s.text ? `<span>${esc(s.text)}</span>` : ''}</div>${s.buttons.map((b, k) => `<button type="button" class="btn ${b.danger ? 'danger' : ''}" data-act="answer" data-n="${k}">${esc(b.label)}</button>`).join('')}<button type="button" class="btn grey" data-act="close">${s.buttons.length ? 'Abbrechen' : 'OK'}</button></div></div>`;
    const S = sheets[s.kind], t = typeof S.title === 'function' ? S.title(s.v) : S.title;
    return `<div class="wrap" data-k="s${s.n}" data-act="backdrop"><div class="sheet" role="dialog" aria-modal="true" aria-label="${esc(t)}"><div class="bar0"><button type="button" class="link" data-act="close">${S.save ? 'Abbrechen' : ''}</button><h2>${esc(t)}</h2><button type="button" class="link" data-act="${S.save || 'close'}" ${s.busy ? 'disabled' : ''}>${S.save ? S.saveLabel || 'Sichern' : 'Fertig'}</button></div><div class="body">${S.body(s.v)}</div></div></div>`;
  };

  // ---------- Zeichnen ----------
  function morph(par, src) {
    const keyed = new Map();
    for (const c of par.children) if (c.dataset.k) keyed.set(c.dataset.k, c);
    let cur = par.firstChild;
    for (const n of [...src.childNodes]) {
      const k = n.dataset?.k;
      const m = k ? keyed.get(k) : cur && !cur.dataset?.k && cur.nodeName === n.nodeName ? cur : null;
      if (m && m.nodeName === n.nodeName) {
        if (m === cur) cur = cur.nextSibling; else par.insertBefore(m, cur);
        keyed.delete(k); patch(m, n);
      } else par.insertBefore(n, cur);
    }
    while (cur) { const x = cur.nextSibling; cur.remove(); cur = x; }
  }
  function patch(m, n) {
    if (m.nodeType !== 1) { if (m.nodeValue !== n.nodeValue) m.nodeValue = n.nodeValue; return; }
    for (const a of [...m.attributes]) if (!n.hasAttribute(a.name)) m.removeAttribute(a.name);
    for (const a of n.attributes) if (m.getAttribute(a.name) !== a.value) m.setAttribute(a.name, a.value);
    if (m.nodeName === 'TEXTAREA') { if (m.value !== n.value) m.value = n.value; return; }
    morph(m, n);
    if ((m.nodeName === 'INPUT' || m.nodeName === 'SELECT') && m.value !== n.value) m.value = n.value;
  }
  const into = (el, html) => { const t = document.createElement('template'); t.innerHTML = html; morph(el, t.content); };

  const TABS = [['heute', 'Heute'], ['woche', 'Woche'], ['ziele', 'Ziele'], ['stat', 'Übersicht'], ['journal', 'Journal']];
  function render() {
    if (dragging) return;
    into($('#main'), `<div class="page" data-k="${ui.tab}">${pages[ui.tab]()}</div>`);
    into($('#nav'), `<div>${TABS.map(([k, l]) => `<button type="button" data-act="tab" data-v="${k}" ${ui.tab === k ? 'aria-current="page"' : ''}>${icon(k, 25)}<span>${l}</span></button>`).join('')}</div>`);
    $('#topbar span').textContent = ui.tab === 'ziele' ? 'Ziele ' + YEAR : TABS.find((t) => t[0] === ui.tab)[1];
    const box = $('#sheets'), live = new Set(ui.sheets.map((s) => 's' + s.n));
    for (const w of [...box.children]) if (!live.has(w.dataset.k)) { // schließendes Blatt ausblenden
      w.classList.add('bye'); w.removeAttribute('data-k'); w.inert = true; w.setAttribute('aria-hidden', 'true'); document.body.append(w); setTimeout(() => w.remove(), 260);
    }
    into(box, ui.sheets.map(sheetHtml).join(''));
    $('#app').inert = ui.sheets.length > 0;
    [...box.children].forEach((w, i, all) => { w.inert = i < all.length - 1; });
    grow(document.querySelectorAll('textarea'));
  }
  // Textfelder wachsen mit; neuere Browser können das selbst (field-sizing)
  const grow = (els) => { if (!CSS.supports('field-sizing', 'content')) for (const t of els) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; } };
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; render(); }); } };

  let sheetNo = 0, toastTimer;
  const open = (kind, v = {}) => { ui.sheets.push({ kind, v: { ...v }, v0: JSON.stringify(v), n: ++sheetNo }); render(); $('#sheets').lastElementChild?.querySelector('.bar0 h2, .ask button')?.focus?.(); };
  const ask = (title, text, ...buttons) => { ui.sheets.push({ kind: 'ask', title, text, buttons, n: ++sheetNo }); render(); };
  const close = () => { ui.sheets.pop(); render(); };
  const top = () => ui.sheets[ui.sheets.length - 1];
  const toast = (t) => { const el = $('#toast'); el.textContent = t; el.classList.add('show'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2200); };
  const saveDraft = () => keep.set('f', ui.f);
  const pick = (v, keys) => Object.fromEntries(keys.map((k) => [k, typeof v[k] === 'string' ? v[k].trim() : v[k] ?? null]));
  const need = (v, k, msg) => { if (String(v[k] || '').trim()) return true; toast(msg); document.getElementById('v-' + k)?.focus(); return false; };
  const nextSort = (kind) => Math.max(0, ...store.all(kind).map((r) => r.sort || 0)) + 1;
  const askDelete = (title, text, fn) => ask(title, text, { label: 'Löschen', danger: true, fn: () => { ui.sheets.pop(); fn(); render(); } });

  // Frage für Claude: nur das Ziel, seine Tagesziele und die Gewohnheiten. Journal und Termine bleiben draußen.
  function ideaText(v) {
    const mine = v.id ? store.all('d').filter((t) => t.goal === v.id).sort((a, b) => b.date.localeCompare(a.date)) : [], name = (t) => t.map((x) => x.title).slice(0, 10).join(', ');
    const open = mine.filter((t) => !t.done), done = mine.filter((t) => t.done), cat = L.cats().find((c) => c.id === v.cat), left = L.yearLeft(today, YEAR);
    const habits = L.current().map((h) => `- ${h.name}${h.extra ? ` (${h.extra})` : ''}: ${h.freq === 'day' ? 'täglich' : L.rhythm(h)}, diese Woche ${L.weekCount(h.id, today)}×, insgesamt ${L.checks.get(h.id)?.size || 0}×`);
    return [
      `Hilf mir bei meinem Ziel für ${YEAR}: ${v.title.trim()}`,
      cat && 'Kategorie: ' + cat.name,
      v.done ? 'Stand: schon erreicht' : dueText(v) ? 'Zeit: ' + dueText(v) : left && !left.pre && `Zeit: noch ${days(left.left)} in ${YEAR}`,
      v.note.trim() && 'Notiz: ' + v.note.trim(),
      done.length && `Erledigte Tagesziele (${done.length}): ${name(done)}`,
      open.length && `Offene Tagesziele (${open.length}): ${name(open)}`,
      habits.length && 'Meine Gewohnheiten:\n' + habits.join('\n'),
      '\nMach mir konkrete Vorschläge: 3 passende Gewohnheiten (täglich oder wie oft pro Woche) und 3 Tagesziele für diese Woche. Sag mir auch ehrlich, ob das Ziel in der Zeit realistisch ist. Wenn dir etwas Wichtiges fehlt, frag zuerst nach.'
    ].filter(Boolean).join('\n');
  }

  // ---------- Reflexion speichern ----------
  let refTimer;
  const flushRef = () => {
    clearTimeout(refTimer);
    const ids = Object.keys(ui.r); if (!ids.length) return;
    const todo = ui.r; ui.r = {}; keep.set('r', null);
    for (const id of ids) if (todo[id] !== (store.get(id)?.text ?? '')) store.put({ id, text: todo[id] });
  };

  // ---------- Aktionen ----------
  const act = {
    tab(d) { flushRef(); if (ui.tab === d.v) $('#main').scrollTo({ top: 0, behavior: 'smooth' }); else { ui.tab = d.v; render(); $('#main').scrollTop = 0; } },
    settings: () => open('settings'),
    habit: (d) => L.toggle(d.id, d.date),
    planToday() { ui.day = today; act.tab({ v: 'woche' }); },
    close() {
      const s = top();
      if (s && s.kind !== 'ask' && sheets[s.kind].save && s.kind !== 'link' && s.kind !== 'join' && JSON.stringify(s.v) !== s.v0) ask('Änderungen verwerfen?', '', { label: 'Verwerfen', danger: true, fn: close });
      else close();
    },
    backdrop(d, el, e) { if (e.target === el) act.close(); },
    answer(d) { const b = top().buttons[d.n]; ui.sheets.pop(); b.fn(); render(); },

    habits: () => open('habits'),
    newHabit: () => open('habit', { name: '', extra: '', freq: 'day', times: 3, days: [], start: today }),
    editHabit: (d) => { const h = store.get(d.id); open('habit', { id: h.id, name: h.name, extra: h.extra || '', freq: h.freq, times: h.times || 3, days: [...(h.days || [])], start: h.start }); },
    freq(d) { top().v.freq = d.v; render(); },
    wday(d) { const v = top().v, i = +d.v; v.days = v.days.includes(i) ? v.days.filter((x) => x !== i) : [...v.days, i].sort(); render(); },
    times(d) { const v = top().v; v.times = Math.min(7, Math.max(1, v.times + +d.n)); render(); },
    saveHabit() {
      const v = top().v; if (!need(v, 'name', 'Gib der Gewohnheit einen Namen.')) return;
      if (v.freq === 'days' && !v.days.length) { toast('Wähle mindestens einen Tag.'); return; }
      const r = { ...pick(v, ['name', 'extra', 'freq', 'times', 'days']), start: v.start || today };
      store.put(v.id ? { id: v.id, ...r } : { id: store.newId('h'), ...r, sort: nextSort('h'), end: null }); close();
    },
    delHabit() {
      const id = top().v.id, used = store.all('c').some((c) => c.h === id && c.on);
      askDelete('Gewohnheit löschen?', used ? 'Ab heute erscheint sie nicht mehr. Was du schon abgehakt hast, bleibt in der Übersicht.' : '', () => { if (used) store.put({ id, end: today }); else store.remove(id); });
    },

    day(d) { ui.day = d.v; render(); },
    cal(d) { ui.cal = d.v; render(); },
    goToday() { ui.day = today; render(); },
    move(d) {
      if (ui.cal === 'w') ui.day = Dates.add(ui.day, 7 * d.n);
      else { const m = Dates.addMonth(Dates.ym(ui.day), +d.n); ui.day = m === Dates.ym(today) ? today : m + '-01'; }
      render();
    },
    addTodo() {
      const title = (ui.f.todo || '').trim(); if (!title) { $('#todo').focus(); return; }
      store.put({ id: store.newId('d'), title, date: ui.day, goal: store.get(ui.f.todoGoal) ? ui.f.todoGoal : '', done: false, made: Date.now() });
      ui.f.todo = ''; saveDraft(); render();
    },
    todo: (d) => { const t = store.get(d.id); if (t) store.put({ id: t.id, done: !t.done }); },
    editTodo: (d) => { const t = store.get(d.id); open('todo', { id: t.id, title: t.title, date: t.date, goal: t.goal || '' }); },
    saveTodo() { const v = top().v; if (!need(v, 'title', 'Das Tagesziel braucht einen Text.') || !need(v, 'date', 'Wähle ein Datum.')) return; store.put({ id: v.id, ...pick(v, ['title', 'date', 'goal']) }); close(); },
    delTodo() { const id = top().v.id; askDelete('Tagesziel löschen?', '', () => store.remove(id)); },

    newEvent: () => open('event', { title: '', date: ui.day, from: '', to: '', rep: '', until: '', note: '' }),
    editEvent: (d) => { const e = store.get(d.id); open('event', { id: e.id, title: e.title, date: e.date, from: e.from || '', to: e.to || '', rep: e.rep || '', until: e.until || '', note: e.note || '' }); },
    saveEvent() {
      const v = top().v; if (!need(v, 'title', 'Gib dem Termin einen Titel.') || !need(v, 'date', 'Wähle ein Datum.')) return;
      if (v.to && !v.from) { toast('Trag auch eine Startzeit ein.'); return; }
      if (v.to && v.to < v.from) { toast('Das Ende liegt vor dem Anfang.'); return; }
      if (v.rep && v.until && v.until < v.date) { toast('Das Ende der Wiederholung liegt vor dem Termin.'); return; }
      store.put({ id: v.id || store.newId('e'), ...pick(v, ['title', 'date', 'from', 'to', 'rep', 'note']), until: v.rep ? v.until : '' });
      if (!v.rep) ui.day = v.date;
      close();
    },
    delEvent() { const id = top().v.id; askDelete('Termin löschen?', top().v.rep ? 'Alle Wiederholungen verschwinden, auch vergangene.' : '', () => store.remove(id)); },

    prepOne: (d) => L.setPrep(d.date, d.id, !store.get('p_' + d.date + '_' + d.id)?.on),
    prepAll(d) { const p = L.prep(d.date); for (const i of p.items) if (i.on === p.done) L.setPrep(d.date, i.f.id, !p.done); },
    newLesson: (d) => open('lesson', { f: '', day: +d.day, n: +d.n, len: 1, room: '' }),
    editLesson: (d) => { const l = store.get(d.id); open('lesson', { id: l.id, f: l.f, day: l.day, n: l.n, len: l.len, room: l.room || '' }); },
    vSub(d) { top().v.f = d.v; render(); },
    vDay(d) { top().v.day = +d.v; render(); },
    bump(d) { const v = top().v, max = d.key === 'n' ? 12 : 13 - v.n; v[d.key] = Math.max(1, Math.min(max, v[d.key] + +d.n)); v.len = Math.min(v.len, 13 - v.n); render(); },
    saveLesson() {
      const v = top().v; if (!store.get(v.f)) { toast('Wähle ein Fach.'); return; }
      const clash = L.lessons().find((l) => l.id !== v.id && l.day === v.day && l.n < v.n + v.len && v.n < l.n + l.len);
      if (clash) { toast('Dort steht schon ' + store.get(clash.f).name + '.'); return; }
      store.put({ id: v.id || store.newId('l'), ...pick(v, ['f', 'day', 'n', 'len', 'room']) }); close();
    },
    delLesson() { const id = top().v.id; askDelete('Stunde löschen?', '', () => store.remove(id)); },
    subjects: () => open('subjects'),
    newSubject: () => open('subject', { name: '', prep: true }),
    editSubject: (d) => { const f = store.get(d.id); open('subject', { id: f.id, name: f.name, prep: f.prep !== false }); },
    vPrep() { const v = top().v; v.prep = !v.prep; render(); },
    saveSubject() {
      const v = top().v; if (!need(v, 'name', 'Gib dem Fach einen Namen.')) return;
      const id = v.id || store.newId('f'); store.put({ id, name: v.name.trim(), prep: v.prep }); ui.sheets.pop();
      if (!v.id && top()?.kind === 'lesson') top().v.f = id;
      render();
    },
    delSubject() { const id = top().v.id, ls = store.all('l').filter((l) => l.f === id); askDelete('Fach löschen?', ls.length ? 'Seine Stunden verschwinden auch aus dem Stundenplan.' : '', () => store.remove(id, ...ls.map((l) => l.id))); },
    hoursEdit() { const t = L.times(), v = {}; for (let n = 1; n <= 12; n++) { v['a' + n] = t[n]?.[0] || ''; v['b' + n] = t[n]?.[1] || ''; } open('hours', v); },
    saveHours() { const v = top().v, times = {}; for (let n = 1; n <= 12; n++) times[n] = [v['a' + n], v['b' + n]]; store.put({ id: Logic.TIMES, times }); close(); },
    breaks: () => open('breaks'),
    newBreak: () => open('brk', { title: '', from: today, to: today }),
    editBreak: (d) => { const x = store.get(d.id); open('brk', { id: x.id, title: x.title, from: x.from, to: x.to }); },
    saveBreak() { const v = top().v; if (!need(v, 'title', 'Gib einen Namen ein.') || !need(v, 'from', 'Wähle den ersten Tag.')) return; const to = v.to || v.from; if (to < v.from) { toast('Der letzte Tag liegt vor dem ersten.'); return; } store.put({ id: v.id || store.newId('x'), title: v.title.trim(), from: v.from, to }); close(); },
    delBreak() { const id = top().v.id; askDelete('Löschen?', '', () => store.remove(id)); },

    pickCat(d) { ui.f.cat = ui.f.cat === d.v ? '' : d.v; saveDraft(); render(); },
    addGoal() {
      const title = (ui.f.goal || '').trim(); if (!title) { $('#goal').focus(); return; }
      if (!L.cats().some((c) => c.id === ui.f.cat)) { toast('Wähle noch eine Kategorie.'); return; }
      store.put({ id: store.newId('g'), title, note: '', cat: ui.f.cat, top: 0, done: false, sort: nextSort('g') });
      ui.f.goal = ''; saveDraft(); toast('Ziel gespeichert'); render();
    },
    newGoal(d) { if (top()?.kind === 'pickTop') ui.sheets.pop(); open('goal', { title: '', due: '', note: '', cat: d.cat || '', top: +d.top || 0, done: false }); },
    editGoal: (d) => { const g = store.get(d.id); open('goal', { id: g.id, title: g.title, due: g.due || '', note: g.note || '', cat: g.cat || '', top: g.top || 0, done: !!g.done }); },
    vCat(d) { top().v.cat = d.v; render(); },
    vTop() { const v = top().v, own = store.get(v.id)?.top; if (v.top) v.top = 0; else { v.top = own || L.freeTop(); if (!v.top) ask('Deine Top 3 sind voll', 'Nimm zuerst eines der drei Ziele heraus.'); } render(); },
    vDone() { const v = top().v; v.done = !v.done; render(); },
    saveGoal() {
      const v = top().v; if (!need(v, 'title', 'Gib deinem Ziel einen Namen.')) return;
      store.put({ id: v.id || store.newId('g'), ...pick(v, ['title', 'due', 'note', 'cat', 'top', 'done']), ...(v.id ? {} : { sort: nextSort('g') }) }); close();
    },
    delGoal() { const id = top().v.id; askDelete('Ziel löschen?', 'Zugeordnete Tagesziele bleiben erhalten.', () => store.remove(id)); },
    async ideas() {
      const v = top().v; if (!need(v, 'title', 'Gib deinem Ziel zuerst einen Namen.')) return;
      const text = ideaText(v);
      try { await navigator.clipboard.writeText(text); } catch (e) { open('frage', { text }); return; }
      ask('Frage kopiert', 'Füge sie bei Claude in ein neues Gespräch ein. Was dir gefällt, trägst du hier ein.', { label: 'Claude öffnen', fn: () => window.open('https://claude.ai/new', '_blank', 'noopener') });
    },
    pickTop: (d) => open('pickTop', { n: +d.n }),
    setTop(d) { store.put({ id: d.id, top: +d.n }); close(); },
    cats: () => open('cats'),
    newCat: () => open('cat', { name: '' }),
    editCat: (d) => { const c = L.cats().find((x) => x.id === d.id); open('cat', { id: c.id, name: c.name }); },
    saveCat() {
      const v = top().v; if (!need(v, 'name', 'Gib der Kategorie einen Namen.')) return;
      const base = Logic.CATS.find((c) => c.id === v.id), id = v.id || store.newId('k');
      store.put({ id, name: v.name.trim(), ...(v.id ? (base ? { sort: base.sort } : {}) : { sort: nextSort('k') }) });
      ui.sheets.pop();
      if (!v.id) { if (top()?.kind === 'goal') top().v.cat = id; else if (!top()) { ui.f.cat = id; saveDraft(); } }
      render();
    },
    delCat() { const id = top().v.id, n = store.all('g').filter((g) => g.cat === id).length; askDelete('Kategorie löschen?', n ? 'Die Ziele darin bleiben und stehen dann unter „Ohne Kategorie“.' : '', () => store.remove(id)); },

    range(d) { ui.range = +d.v; ui.anchor = today; render(); },
    movePeriod(d) { const n = +d.n; ui.anchor = ui.range === 0 ? Dates.add(ui.anchor, 7 * n) : Dates.addMonth(Dates.ym(ui.anchor), ui.range === 1 ? n : 12 * n) + '-01'; render(); },

    j(d) { flushRef(); ui.j = +d.v; render(); },
    addEntry() {
      const k = JOURNAL[ui.j].kind, text = (ui.f['jb-' + k] || '').trim(), title = (ui.f['jt-' + k] || '').trim();
      if (!title && !text) { document.getElementById('jt-' + k).focus(); return; }
      store.put({ id: store.newId('j'), kind: k, title: title || text.split('\n')[0].slice(0, 60), text, date: today, made: Date.now() });
      ui.f['jt-' + k] = ui.f['jb-' + k] = ''; saveDraft(); toast('Gespeichert'); render();
    },
    editEntry: (d) => { const e = store.get(d.id); open('entry', { id: e.id, title: e.title, text: e.text || '', date: e.date }); },
    saveEntry() { const v = top().v; if (!need(v, 'title', 'Der Eintrag braucht eine Überschrift.')) return; store.put({ id: v.id, ...pick(v, ['title', 'text']), date: v.date || today }); close(); },
    delEntry() { const id = top().v.id; askDelete('Eintrag löschen?', '', () => store.remove(id)); },
    per(d) { flushRef(); ui.per = d.v; render(); },
    moveRef(d) { flushRef(); if (ui.per === 'm') ui.refM = Dates.addMonth(ui.refM, +d.n); else ui.refY = String(+ui.refY + +d.n); render(); },

    async export() {
      flushRef();
      const name = 'mein-jahr-backup-' + today + '.json', text = JSON.stringify(store.exportData(), null, 1);
      try {
        if (downloads) { await downloads.save({ filename: name, data: text }); return; }
        const file = new File([text], name, { type: 'application/json' });
        if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file] }); return; }
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
      } catch (e) { if (e?.name !== 'AbortError') toast('Das Backup wurde nicht gespeichert.'); }
    },
    import() {
      const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json';
      i.onchange = async () => {
        const f = i.files[0]; if (!f) return;
        try {
          const d = Store.readBackup(await f.text());
          const fin = (n) => toast(n === 1 ? '1 Datensatz eingelesen' : n + ' Datensätze eingelesen');
          ask('Backup einlesen', d.records.length + ' Datensätze' + (d.exportedAt ? ' vom ' + Dates.short(Dates.iso(new Date(d.exportedAt))) : ''), { label: 'Zu meinen Einträgen hinzufügen', fn: () => fin(store.importData(d, false)) }, { label: 'Alles durch das Backup ersetzen', danger: true, fn: () => fin(store.importData(d, true)) });
        } catch (e) { ask('Das hat nicht geklappt', e.message); }
      };
      i.click();
    },

    async postCode() {
      let code; try { code = post.key?.code || await post.create(); } catch (e) { toast('Das klappt in diesem Browser nicht.'); return; }
      ask('Code für Claude', 'Kopiere ihn und füge ihn im Chat ein. Er ist kein Passwort: Man kann damit nur etwas einwerfen, nichts lesen.', { label: 'Code kopieren', fn: () => { navigator.clipboard.writeText(code).then(() => toast('Code kopiert'), () => open('frage', { text: code })); } });
    },
    postOff() { ask('Claude sperren?', 'Claude kann dann nichts mehr eintragen. Was schon da ist, bleibt.', { label: 'Sperren', danger: true, fn: () => store.remove(Post.KEY) }); },
    syncNow() { flushRef(); sync?.run(); },
    link: () => open('link', { repo: '', token: '', code: '', err: '' }),
    join: () => open('join', { repo: '', token: '', code: '', err: '' }),
    addDevice: () => open('addDevice'),
    async widget() {
      open('widget', { code: '', err: '' }); const s = top();
      try { const r = await fetch('widget/mein-jahr-widget.js'); if (!r.ok) throw 0; s.v.code = await r.text(); } catch (e) { s.v.err = 'Dafür brauchst du Internet'; }
      render();
    },
    copyWidget() { const t = top().v.code; navigator.clipboard.writeText(t).then(() => toast('Skript kopiert'), () => open('frage', { text: t })); },
    async pasteCode() {
      const s = top();
      try { s.v.code = (await navigator.clipboard.readText()).trim(); s.v.err = ''; } catch (e) { toast('Halte das Feld gedrückt und tippe auf „Einsetzen“.'); document.getElementById('v-code')?.focus(); return; }
      if (s.v.code) act.doLink(); else toast('Es ist noch nichts kopiert.');
    },
    async doLink() {
      const s = top(), v = s.v; if (s.busy) return;
      let cfg = { repo: v.repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token: v.token.trim() };
      s.busy = true; v.err = ''; render();
      try {
        if (s.kind === 'join' && !v.code.trim()) throw new Error('Füge zuerst den Code ein.');
        if (v.code.trim().startsWith('MJ1.')) throw new Error('Das ist der Code für Claude. Du brauchst den Code aus „Weiteres Gerät hinzufügen“.');
        if (v.code.trim()) { try { const c = JSON.parse(atob(v.code.trim())); cfg = { repo: String(c.repo), token: String(c.token) }; } catch (e) { throw new Error('Der Code ist nicht vollständig. Kopiere ihn bitte noch einmal.'); } }
        await GitHubSync.check(cfg);
        if (!keep.set('github', cfg)) throw new Error('Dieser Browser kann die Verbindung nicht speichern.');
        connect(cfg); ui.sheets = ui.sheets.filter((x) => x !== s); render(); toast('Verbunden');
      } catch (e) { s.busy = false; v.err = e.message; render(); }
    },
    async copyCode() {
      try { await navigator.clipboard.writeText(btoa(JSON.stringify(sync.cfg))); toast('Code kopiert'); } catch (e) { toast('Kopieren hat nicht geklappt.'); }
    },
    unlink() { ask('Verbindung trennen?', 'Deine Einträge bleiben auf diesem Gerät und auf GitHub.', { label: 'Trennen', danger: true, fn: () => { sync?.stop(); sync = null; keep.set('github', null); } }); }
  };

  // ---------- Eingaben ----------
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (el && !el.disabled) act[el.dataset.act](el.dataset, el, e);
  });
  document.addEventListener('input', (e) => {
    const el = e.target, d = el.dataset;
    if (el.nodeName === 'TEXTAREA') grow([el]);
    if (d.f) { ui.f[d.f] = el.value; saveDraft(); }
    else if (d.v && top()?.v) { top().v[d.v] = el.value; if (el.nodeName === 'SELECT') render(); }
    else if (d.r) { ui.r[d.r] = el.value; keep.set('r', ui.r); clearTimeout(refTimer); refTimer = setTimeout(flushRef, 700); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.dataset?.enter && !e.isComposing) { e.preventDefault(); act[e.target.dataset.enter]({}); }
    if (e.key === 'Escape' && ui.sheets.length) act.close();
    const row = e.target.closest?.('.drag')?.closest('[data-id]');
    if (row && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
      e.preventDefault();
      const ids = [...row.parentNode.querySelectorAll(':scope > [data-id]')].map((r) => r.dataset.id), i = ids.indexOf(row.dataset.id), to = i + (e.key === 'ArrowUp' ? -1 : 1);
      if (to >= 0 && to < ids.length) { ids.splice(to, 0, ...ids.splice(i, 1)); reorder(ids); $('.drag', row).focus(); }
    }
  });
  const reorder = (ids) => { ids.forEach((id, i) => { if (store.get(id).sort !== i + 1) store.put({ id, sort: i + 1 }); }); render(); };

  // Sortieren per Ziehen am Griff, Blatt schließen per Herunterziehen am Kopf
  document.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.drag'), bar = e.target.closest('.bar0');
    if (grip) {
      const row = grip.closest('[data-id]'), rows = [...row.parentNode.querySelectorAll(':scope > [data-id]')], i = rows.indexOf(row), h = row.offsetHeight, y0 = e.clientY; let to = i;
      dragging = true; row.classList.add('lift'); grip.setPointerCapture(e.pointerId);
      grip.onpointermove = (m) => {
        const dy = m.clientY - y0; to = Math.min(rows.length - 1, Math.max(0, i + Math.round(dy / h)));
        rows.forEach((r, k) => { r.style.transform = r === row ? `translateY(${dy}px)` : k > i && k <= to ? `translateY(${-h}px)` : k < i && k >= to ? `translateY(${h}px)` : ''; r.style.transition = r === row ? '' : 'transform .2s'; });
      };
      grip.onpointerup = grip.onpointercancel = (u) => {
        grip.onpointermove = grip.onpointerup = grip.onpointercancel = null; dragging = false;
        rows.forEach((r) => r.removeAttribute('style')); row.classList.remove('lift');
        const ids = rows.map((r) => r.dataset.id); if (u.type === 'pointerup' && to !== i) ids.splice(to, 0, ...ids.splice(i, 1));
        reorder(ids);
      };
    } else if (bar && !e.target.closest('button') && e.pointerType !== 'mouse') {
      const sh = bar.parentNode, y0 = e.clientY; let dy = 0;
      bar.setPointerCapture(e.pointerId);
      bar.onpointermove = (m) => { dy = Math.max(0, m.clientY - y0); sh.style.transform = `translateY(${dy}px)`; };
      bar.onpointerup = bar.onpointercancel = () => { bar.onpointermove = bar.onpointerup = bar.onpointercancel = null; sh.style.transition = 'transform .25s'; sh.style.transform = ''; setTimeout(() => sh.removeAttribute('style'), 260); if (dy > 89) act.close(); };
    }
  });
  $('#main').addEventListener('scroll', () => $('#topbar').classList.toggle('show', $('#main').scrollTop > 89), { passive: true });
  addEventListener('resize', later);

  // ---------- Tag und Start ----------
  const checkDay = () => {
    const now = Dates.today(), away = hiddenAt && Date.now() - hiddenAt > 30 * 60000;
    if (now !== today) { if (ui.day === today) ui.day = now; if (ui.anchor === today) ui.anchor = now; if (ui.refM === Dates.ym(today)) ui.refM = Dates.ym(now); today = now; }
    else if (!away) return;
    if (!ui.sheets.length && !/^(INPUT|TEXTAREA)$/.test(document.activeElement?.nodeName)) { ui.tab = 'heute'; ui.day = today; $('#main').scrollTop = 0; }
    render();
  };
  setInterval(checkDay, 20000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { hiddenAt = Date.now(); flushRef(); } else { checkDay(); hiddenAt = 0; } });
  addEventListener('pagehide', flushRef);

  function connect(cfg) { sync?.stop(); sync = new GitHubSync(store, cfg, later); sync.start(); }
  store.onChange = (local) => { later(); if (local) sync?.kick(); };

  async function start() {
    await store.load();
    const hot = self.claude?.hot;
    try { // Claude lädt offene Seiten bei einer neuen Version neu: offenes Blatt behalten
      hot?.snapshot?.(() => ({ tab: ui.tab, day: ui.day, sheets: ui.sheets.filter((s) => s.kind !== 'ask' && s.kind !== 'link' && s.kind !== 'join') }));
      const back = (d) => { if (d?.tab) { ui.tab = d.tab; ui.day = d.day; ui.sheets = d.sheets || []; sheetNo = Math.max(0, ...ui.sheets.map((s) => s.n)); render(); } };
      if (hot?.ready) hot.ready(back); else back(hot?.data);
    } catch (e) {}
    flushRef();
    if (IN_CLAUDE) {
      sync = new ClaudeSync(store, later);
      sync.start().catch(() => sync.set('error', 'Der Speicher ist gerade nicht erreichbar. Bitte lade die Seite neu.'));
      claude.use('downloads').then((d) => { downloads = d; later(); }).catch(() => {});
    } else { const cfg = keep.get('github'); if (cfg) connect(cfg); post.start(); }
    render();
    document.documentElement.dataset.ready = '1';
  }
  start();

  if (!IN_CLAUDE) try {
    if ('serviceWorker' in navigator && location.protocol !== 'file:') {
      const had = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') r?.update().catch(() => {}); })).catch(() => {});
      let once = false; // neue Version: neu laden, sobald gerade nichts offen ist
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!had || once) return; once = true;
        const go = () => { if (ui.sheets.length || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.nodeName)) setTimeout(go, 3000); else { flushRef(); setTimeout(() => location.reload(), 300); } };
        go();
      });
    }
  } catch (e) {}
})();
