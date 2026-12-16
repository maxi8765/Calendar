// Drawing the calendar: day and week grids, the all-day row, stay marks, each day's clock, the mini month and hover cards.
// Like Google, a timed event lasting a day or more sits in the all-day row on each day it covers.
// "Day 2/7" for anything spanning several days, counted on the clock the event is shown on.
import { add, at, hm, min, parts, stayKind, stayLabels, validZone, view, week } from '../core.mjs';
import { detail, whenText } from './detail.mjs';
import { $, button, el, iconButton } from './dom.mjs';
import { openEvent } from './event-form.mjs';
import { drag, suppressClick } from './gestures.mjs';
import { connectGoogle, syncWeek } from './google.mjs';
import {
  cache,
  calZone,
  cityOf,
  dates,
  dayFmt,
  deviceZone,
  format,
  now,
  persist,
  rt,
  span,
  state,
} from './store.mjs';
import { showSync } from './sync-panel.mjs';
export function withDayCount(v, e, d, dz) {
  if (!v.all) return v;
  let first, last;
  if (e.date) {
    first = e.date;
    last = add(e.endDate || add(e.date, 1), -1);
  } else if (Number.isFinite(e.start) && Number.isFinite(e.end)) {
    const dayAt = ms =>
      e.floating || !(e.z || e.offsetMinutes != null)
        ? parts(ms, dz).date
        : e.z
          ? parts(ms, e.z).date
          : new Date(ms + e.offsetMinutes * 60000).toISOString().slice(0, 10);
    first = dayAt(e.start);
    last = dayAt(e.end - 1);
  } else return v;
  const n = (a, b) => Math.round((Date.parse(b + 'T12:00Z') - Date.parse(a + 'T12:00Z')) / 86400000) + 1;
  const total = n(first, last),
    at = n(first, d);
  return total > 1 && at >= 1 && at <= total
    ? {
        ...v,
        dayCount: [at, total],
      }
    : v;
}
export const longAsAllDay = v =>
  !v.all && Number.isFinite(v.start) && Number.isFinite(v.end) && v.end - v.start >= 86400000
    ? {
        ...v,
        all: true,
      }
    : v;
export const foldWords = t =>
  (t || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
// Where you are on a date: the zone most of that day's in-person events use (sessions, hotel stays,
// flights, events saved here with a city). With none, the phone's own zone.
// The clocks a day's in-person events are on, in the order they happen ("Quito → Galapagos" on a travel day).
export function dayZoneLabel(rows, d) {
  // Each clock is named after a place an event is at (Quito), falling back to the zone's own city (Guayaquil).
  const seq = [],
    name = {},
    push = (z, n) => {
      if (!z || !validZone(z)) return;
      if (n && !name[z]) name[z] = n.split(',')[0].trim();
      if (seq[seq.length - 1] !== z) seq.push(z);
    };
  const timed = rows
    .filter(e => !e.floating && !e.date && !e.task && e.z && Number.isFinite(e.start) && view(e, d, 'UTC'))
    .sort((x, y) => x.start - y.start);
  for (const e of timed) {
    push(e.z, e.place || e.zName);
    if (e.arr?.z) push(e.arr.z, e.arr.name);
  }
  if (!seq.length)
    for (const e of rows)
      if (e.date && !e.task && e.placeZ && d >= e.date && d < (e.endDate || add(e.date, 1))) push(e.placeZ);
  const names = [...new Set(seq.map(z => name[z] || cityOf(z)))];
  return names.length > 3 ? names.slice(0, 2).join(' → ') + ' → …' : names.join(' → ');
}
// Where you'll be when a call starts, read from the calendar, never from the phone's location.
// Signals are in-person timed events (a flight moves you to its arrival place once it lands) and
// all-day stays with a place (a hotel puts you in its town from check-in to check-out, ~15:00 to ~11:00
// unless the booking gives times). The latest signal that started before the call wins. A timed event
// more than a day old is stale, but a stay counts for as long as it lasts. Then the next event within a
// day, then wherever your last event left you, then the day's own events. With nothing at all, the call
// stays on the clock it was entered in. The answer depends only on the call, never on which day is drawn.
export function zoneAt(rows, t, d, home) {
  return whereAt(rows, t, d, home).z;
}
// The same, with the place's name and the reason, so the app can show the user what it assumed.
const clean = s => (s || '').replace(/^(Stay(\s+at|:)|Hotel:|Car hire:?|Car rental:?)\s*/i, '').trim();
// On the day, the phone itself confirms a guess: if its clock is on the same time as the guessed
// place, the "?" goes. Only the phone's time zone setting is read, never its location.
export function hereNow(z, t) {
  if (!z || !Number.isFinite(t) || Math.abs(t - Date.now()) > 18 * 3600000) return false;
  try {
    const a = parts(t, z),
      b = parts(t, deviceZone());
    return a.date === b.date && a.time === b.time;
  } catch {
    return false;
  }
}
// Where a floating event goes and when. A call keeps its moment (agreed with other people) and is shown
// on the clock of where you'll be. A personal entry keeps the clock time you wrote, local to where you'll
// be: like a paper diary, "8:00 snorkel" on the 14th is 8:00 there, whatever zone Google stamped.
export function settle(rows, e) {
  const home = e.z && validZone(e.z) ? e.z : '';
  const w0 = whereAt(rows, e.start, home ? parts(e.start, home).date : now(), home);
  if (!e.wall || !home) return w0;
  const wrote = parts(e.start, home),
    len = (e.end || e.start) - e.start;
  // Where you'll be at that clock time decides the clock; once more in case that moved the place.
  let z = w0.z,
    t = at(wrote.date, wrote.time, z);
  const w1 = whereAt(rows, t, wrote.date, home);
  // Unless the calendar clearly puts you somewhere, the zone the entry was made in stands.
  if (!w1.sure) {
    const t0 = at(wrote.date, wrote.time, home);
    return { z: home, start: t0, end: t0 + len, kept: wrote.time, why: 'nothing in your calendar says where you’ll be, so the time zone it was entered in' };
  }
  if (w1.z !== z) {
    z = w1.z;
    t = at(wrote.date, wrote.time, z);
  }
  return { ...w1, start: t, end: t + len, kept: wrote.time };
}
export function whereAt(rows, t, d, home) {
  const signals = [];
  for (const e of rows) {
    if (e.floating || e.task || e.declined) continue;
    if (e.date) {
      const z = e.placeZ;
      if (!z || !validZone(z) || e.mark) continue;
      const isStay = stayKind(e.title, e.desc) === 'stay',
        last = isStay ? e.endDate || add(e.date, 1) : add(e.endDate || add(e.date, 1), -1),
        inDate = e.stay?.in?.date || e.date,
        outDate = e.stay?.out?.date || last;
      const oneDay = inDate === outDate && !e.stay;
      const start = at(inDate, oneDay ? '00:00' : e.stay?.in?.time || '15:00', z),
        end = oneDay ? at(add(outDate, 1), '00:00', z) : at(outDate, e.stay?.out?.time || '11:00', z);
      if (end > start) signals.push({ start, end, z, stay: true, name: e.zName, title: clean(e.title) });
    } else if (e.z && !e.zoneGuess && Number.isFinite(e.start) && validZone(e.z))
      signals.push({
        start: e.start,
        end: e.end,
        z: e.z,
        arr: e.arr,
        name: e.place || e.zName,
        title: e.title,
      });
  }
  let prev = null,
    next = null;
  for (const g of signals)
    if (g.start <= t) {
      if (!prev || g.start > prev.start) prev = g;
    } else if (!next || g.start < next.start) next = g;
  const fresh = g => (g.stay ? t < g.end : t - g.end < 86400000);
  const staying = g => ({ z: g.z, name: g.name, sure: true, why: 'you’ll be staying at ' + g.title });
  if (prev && fresh(prev)) {
    if (prev.stay) return staying(prev);
    if (prev.arr?.z && t >= prev.end)
      return { z: prev.arr.z, name: prev.arr.name, sure: true, why: 'you’ll have landed (' + prev.title + ')' };
    if (prev.arr?.z) return { z: prev.z, name: prev.name, sure: true, why: 'you’ll still be on ' + prev.title };
    return { z: prev.z, name: prev.name, sure: true, why: 'your last event before it is ' + prev.title };
  }
  const stay = signals.filter(g => g.stay && g.start <= t && t < g.end).sort((x, y) => y.start - x.start)[0];
  if (stay) return staying(stay);
  if (next && next.start - t < 86400000)
    return { z: next.z, name: next.name, sure: true, why: 'your next event after it is ' + next.title };
  // Nothing close by: you're still wherever your last event left you.
  if (prev && !prev.stay) {
    if (prev.arr?.z && t >= prev.end)
      return { z: prev.arr.z, name: prev.arr.name, why: 'you’ll have landed (' + prev.title + ')' };
    return { z: prev.z, name: prev.name, why: 'your last event before it is ' + prev.title };
  }
  const z = dayZone(rows, d, '');
  if (z) return { z, why: 'your other events that day' };
  if (home && validZone(home))
    return { z: home, why: 'nothing in your calendar says where you’ll be, so the time it was entered in' };
  return { z: deviceZone(), why: 'nothing in your calendar says where you’ll be, so this phone’s time zone' };
}
const safeWhere = (fn, e) => {
  try {
    return fn(e).z;
  } catch {
    return '';
  }
};
// The first day on screen an event belongs on, worked out the same way the drawing does, or ''.
export function shownOn(e, ds, where) {
  const inView = (a, b) => ds.find(d => d >= a && d <= b) || '';
  if (e.date) return inView(e.date, add(e.endDate || add(e.date, 1), -1));
  if (!Number.isFinite(e.start)) return '';
  const end = Math.max(e.start, (e.end || e.start) - 1);
  if (e.floating) {
    let w = null;
    try {
      w = e.callZ ? null : where(e);
    } catch {}
    const z = e.callZ || w?.z || e.z || 'UTC',
      st = w?.start ?? e.start,
      en = w?.start != null ? Math.max(w.start, w.end - 1) : end;
    return inView(parts(st, z).date, parts(en, z).date);
  }
  if (e.z) return inView(parts(e.start, e.z).date, parts(end, e.arr?.z || e.z).date);
  if (e.offsetMinutes != null) {
    const s = m => new Date(m + e.offsetMinutes * 60000).toISOString().slice(0, 10);
    return inView(s(e.start), s(end));
  }
  return inView(parts(e.start, 'UTC').date, parts(end, 'UTC').date);
}
export function dayZone(rows, d, none = deviceZone()) {
  const n = {};
  const count = z => {
    if (z && validZone(z)) n[z] = (n[z] || 0) + 1;
  };
  for (const e of rows) {
    if (e.floating || e.declined) continue;
    if (e.date) {
      if (d >= e.date && d < (e.endDate || add(e.date, 1))) count(e.placeZ || (e.date === d ? e.z : ''));
    } else if (e.z && view(e, d, 'UTC')) count(e.z);
  }
  return Object.entries(n).sort((x, y) => y[1] - x[1])[0]?.[0] || none;
}
export const nowMinutes = () => min(parts(Date.now(), deviceZone()).time);
export const monthFmt = new Intl.DateTimeFormat('en-AU', {
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
});
export function renderMini(shown) {
  const box = $('#mini'),
    first = rt.miniMonth + '-01';
  box.replaceChildren();
  const head = el('div', 'mini-head');
  head.append(
    el('span', 'mini-title', monthFmt.format(new Date(first + 'T12:00Z'))),
    iconButton('/assets/calendar/icons/chevron-back.svg', 'Previous month', () => {
      rt.miniMonth = add(first, -1).slice(0, 7);
      renderMini(shown);
    }),
    iconButton('/assets/calendar/icons/chevron-forward.svg', 'Next month', () => {
      rt.miniMonth = add(first, 31).slice(0, 7);
      renderMini(shown);
    }),
  );
  const grid = el('div', 'mini-grid');
  for (const x of ['M', 'T', 'W', 'T', 'F', 'S', 'S']) grid.append(el('span', 'mini-wd', x));
  const start = week(first);
  for (let i = 0; i < 42; i++) {
    const d = add(start, i);
    const b = button(
      String(Number(d.slice(-2))),
      () => setFocus(d),
      'mini-day' + (d.slice(0, 7) !== rt.miniMonth ? ' out' : '') + (shown.includes(d) ? ' sel' : ''),
    );
    b.setAttribute('aria-label', format(d, dayFmt));
    if (d === now()) b.setAttribute('aria-current', 'date');
    grid.append(b);
  }
  box.append(head, grid);
}
setInterval(() => {
  const l = document.querySelector('.now-line');
  if (l) l.style.top = (100 * nowMinutes()) / 1440 + '%';
}, 60000);
// Hover card (computers only): the full title, real times, place and notes for an event.
export const canHover = matchMedia('(hover:hover) and (pointer:fine)');
export const card = el('div', 'hover-card');
card.hidden = true;
document.body.append(card);
export function hoverable(node, e, d) {
  if (!canHover.matches) return;
  node.removeAttribute('title');
  node.addEventListener('mouseenter', () => {
    if (drag?.active) return;
    card.replaceChildren(el('b', '', e.title), el('div', 'when', whenText(e, d)));
    if (e.loc) card.append(el('div', 'loc', e.loc));
    if (e.reversed) card.append(el('div', 'note', 'Lands before it takes off on the clock.'));
    if (e.desc)
      card.append(
        el(
          'div',
          'desc',
          e.desc.split('\n').slice(0, 6).join('\n') + (e.desc.split('\n').length > 6 ? '\n…' : ''),
        ),
      );
    card.hidden = false;
    const r = node.getBoundingClientRect(),
      cw = card.offsetWidth,
      ch = card.offsetHeight;
    let x = r.right + 8;
    if (x + cw > innerWidth - 8) x = Math.max(8, r.left - cw - 8);
    let y = Math.min(Math.max(8, r.top), innerHeight - ch - 8);
    card.style.left = x + 'px';
    card.style.top = y + 'px';
  });
  node.addEventListener('mouseleave', () => {
    card.hidden = true;
  });
}
document.addEventListener(
  'scroll',
  () => {
    card.hidden = true;
  },
  true,
);
// Keyboard shortcuts, like Google: T today, D day, W week, J/N/→ next, K/P/← previous, C new event, ? help.
document.addEventListener('keydown', ev => {
  if (ev.ctrlKey || ev.metaKey || ev.altKey || document.querySelector('dialog[open]')) return;
  const t = ev.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  const k = ev.key,
    view = v => {
      const sel = $('#calendarView');
      if (sel.value !== v) {
        sel.value = v;
        sel.dispatchEvent(new Event('change'));
      }
    };
  const act =
    {
      t: () => $('#today').click(),
      d: () => view('day'),
      w: () => view('week'),
      j: () => $('#next').click(),
      n: () => $('#next').click(),
      ArrowRight: () => $('#next').click(),
      k: () => $('#prev').click(),
      p: () => $('#prev').click(),
      ArrowLeft: () => $('#prev').click(),
      c: () => openEvent(rt.focus),
      '?': () => $('#help').showModal(),
    }[k.length === 1 ? k.toLowerCase() : k] || (k === '?' ? () => $('#help').showModal() : null);
  if (act) {
    ev.preventDefault();
    card.hidden = true;
    act();
  }
});
export const narrowMq = matchMedia('(max-width:700px)');
narrowMq.addEventListener('change', () => render());
export function render() {
  const ds = dates(),
    list = $('#days'),
    banner = $('#banner'),
    cached = cache();
  const scrollTop = list.scrollTop,
    scrollLeft = list.scrollLeft;
  list.replaceChildren();
  banner.replaceChildren();
  $('#jump').value = rt.focus;
  const dayView = ds.length === 1;
  list.classList.toggle('single-day', dayView);
  for (const [id, label] of [
    ['prev', 'Previous'],
    ['next', 'Next'],
  ])
    $('#' + id).setAttribute('aria-label', label + (dayView ? ' day' : ' week'));
  const narrow = narrowMq.matches,
    sameMonth = !dayView && ds[0].slice(0, 7) === ds[6].slice(0, 7);
  $('#range').textContent = narrow
    ? dayView
      ? format(rt.focus, dayFmt)
      : sameMonth
        ? Number(ds[0].slice(8)) + '–' + format(ds[6])
        : format(ds[0]) + '–' + format(ds[6])
    : dayView
      ? format(rt.focus, dayFmt) + ' ' + rt.focus.slice(0, 4)
      : format(ds[0]) + ' – ' + format(ds[6]) + ' ' + ds[6].slice(0, 4);
  if (rt.syncMessage && rt.syncMessage.startsWith('Device storage')) banner.append(' ' + rt.syncMessage);
  if (/sign-in (ended|\.)|no longer has your Google sign-in/.test(rt.syncMessage)) {
    banner.append(' ' + rt.syncMessage + ' ');
    banner.append(button('Connect Google', connectGoogle));
  }
  const today = now(),
    carried = ds.includes(today)
      ? (state.pendingTasks || []).map(t => ({
          ...t,
          date: today,
          endDate: add(today, 1),
        }))
      : [];
  const hidden = new Set([...(state.hiddenGoogle || []), ...(state.pendingDeletes || []).map(x => x.id)]);
  // A zone the phone doesn't know can't break the page: that event falls back to the time Google gave.
  const sane = e => {
    if (e.z && !validZone(e.z)) e = { ...e, z: undefined, zoneGuess: true, zoneFrom: 'offset', offsetMinutes: e.offsetMinutes ?? 0 };
    if (e.arr?.z && !validZone(e.arr.z)) e = { ...e, arr: undefined };
    if (e.callZ && !validZone(e.callZ)) e = { ...e, callZ: undefined };
    if (e.placeZ && !validZone(e.placeZ)) e = { ...e, placeZ: undefined };
    return e;
  };
  const rows0 = [...state.events, ...(cached?.events || []).filter(r => !hidden.has(r.id)), ...carried].map(sane);
  // Stays with check-in or check-out times get a small mark at that local time, like a diary note.
  // No mark when that day already has your own event for it ("Hotel check-in: Angermeyer Waterfront Inn").
  const sig = t =>
    new Set(
      foldWords(t).filter(w => w.length >= 4 && !/^(stay|hotel|check|estimated|time|from|with)$/.test(w)),
    );
  function hasOwnMark(rows, stay, date, label, name) {
    const want = new RegExp(label.replace(/-/, '[\\s-]?'), 'i'),
      words = sig(name);
    return rows.some(
      o =>
        o !== stay &&
        !o.mark &&
        want.test(o.title) &&
        (o.date === date ||
          (Number.isFinite(o.start) &&
            parts(o.start, o.z || calZone(o.calendar) || deviceZone()).date === date)) &&
        (!words.size || [...sig(o.title)].some(w => words.has(w))),
    );
  }
  // A timed booking lasting a day or more (a stay, car hire or cruise) gets marks from its own start and end.
  const marks = [];
  for (const r of rows0) {
    let info = r.stay;
    if (
      !info &&
      !r.date &&
      Number.isFinite(r.start) &&
      Number.isFinite(r.end) &&
      r.end - r.start >= 86400000
    ) {
      const kind = stayKind(r.title, r.desc);
      if (kind) {
        const z = r.z || calZone(r.calendar) || deviceZone(),
          ez = r.arr?.z || z,
          p0 = parts(r.start, z),
          p1 = parts(r.end, ez);
        info = {
          kind,
          in: {
            date: p0.date,
            time: p0.time,
          },
          out: {
            date: p1.date,
            time: p1.time,
          },
        };
      }
    }
    // A stay with no times written down gets the usual hotel times, marked with ~ so it's clear they're assumed.
    if (r.task) continue;
    if (r.date && (!info || info.kind === 'stay') && stayKind(r.title, r.desc) === 'stay') {
      // An all-day stay covers the nights, so check-out is the morning after its last day.
      const last = r.endDate || add(r.date, 1);
      info = {
        kind: 'stay',
        ...(info || {}),
      };
      if (!info.in)
        info.in = {
          date: r.date,
          time: '15:00',
          assumed: true,
        };
      if (!info.out && last > r.date)
        info.out = {
          date: last,
          time: '11:00',
          assumed: true,
        };
    }
    if (!info) continue;
    const [lin, lout] = stayLabels(info.kind),
      name = r.title.replace(/^(Stay at|Stay:|Car hire:?|Car rental:?)\s*/i, '');
    for (const [k, label] of [
      ['in', lin],
      ['out', lout],
    ]) {
      const t = info[k];
      if (!t || hasOwnMark(rows0, r, t.date, label, name)) continue;
      const a = min(t.time);
      marks.push({
        id: r.id + '#' + k,
        title: label + ' ' + (t.assumed ? '~' : '') + t.time + ' · ' + name,
        date: t.date,
        endDate: add(t.date, 1),
        a,
        b: Math.min(1440, a + 30),
        busy: false,
        source: r.source,
        stayOf: r,
        mark: true,
      });
    }
  }
  // A call's clock is worked out once, from every saved week, so a flight home last week still counts
  // and the call lands on the same day whichever day is being drawn.
  const everything = () => {
    const seen = new Set(),
      all = [];
    for (const w of Object.values(state.cache || {}))
      for (const e of w.events || [])
        if (!seen.has(e.id) && !hidden.has(e.id)) {
          seen.add(e.id);
          all.push(e);
        }
    return [...state.events, ...all];
  };
  let allRows = null;
  const whereMemo = new Map();
  const callWhere = e => {
    if (!whereMemo.has(e.id)) {
      allRows ||= everything();
      const home = e.z || '';
      whereMemo.set(e.id, settle(allRows, e));
    }
    return whereMemo.get(e.id);
  };
  const rows = [...rows0, ...marks];
  const headings = el('div', 'week-head'),
    allDay = el('div', 'all-day'),
    grid = el('div', 'time-grid');
  headings.append(el('span', 'axis', 'Local time'));
  allDay.append(el('span', 'axis', 'All day'));
  const clock = el('div', 'clock axis');
  for (let hour = 0; hour < 24; hour++) clock.append(el('div', 'hour', hm(hour * 60)));
  grid.append(clock);
  let hasAllDay = false;
  const spanMode = !narrow && !dayView,
    spans = new Map(),
    drawn = new Set(),
    bands = new Map();
  for (const [di, d] of ds.entries()) {
    const head = el('div', 'dayhead'),
      band = el('div', 'all-cell'),
      column = el('div', 'time-column');
    const weekday = new Intl.DateTimeFormat('en-AU', {
      weekday: 'short',
      timeZone: 'UTC',
    });
    const dateButton = button(
      String(Number(d.slice(-2))),
      () => {
        $('#calendarView').value = 'day';
        state.view = 'day';
        persist();
        setFocus(d);
      },
      'date-number',
    );
    dateButton.setAttribute('aria-label', 'Show ' + format(d, dayFmt));
    if (d === now()) dateButton.setAttribute('aria-current', 'date');
    head.append(el('span', 'weekday', format(d, weekday)), dateButton);
    {
      const zl = dayZoneLabel(rows, d);
      if (zl) {
        const s = el('span', 'dayzone', zl);
        s.title = 'Times on this day are local to ' + zl;
        head.append(s);
      }
    }
    headings.append(head);
    bands.set(d, band);
    band.style.gridColumn = String(di + 2);
    band.style.gridRow = '1';
    allDay.append(band);
    grid.append(column);
    if (d === now()) {
      head.classList.add('today');
      const line = el('div', 'now-line');
      line.style.top = (100 * nowMinutes()) / 1440 + '%';
      column.append(line);
    }
    let entries;
    {
      let dz;
      try {
        dz = dayZone(rows, d);
      } catch {
        dz = deviceZone();
      }
      entries = rows
        .map(e => {
         try {
          // A call's clock is assumed, so it carries the place and the reason, shown on the block and in details.
          const where = e.floating
            ? e.callZ
              ? { z: e.callZ, sure: true, why: 'you set this call in that time zone' }
              : callWhere(e)
            : null;
          const v = e.floating
            ? view(
                {
                  ...e,
                  ...(where.start != null ? { start: where.start, end: where.end } : {}),
                  zHome: e.z,
                  z: undefined,
                  offsetMinutes: undefined,
                  // Your calendar either pins down where you'll be or it doesn't: "?" when it doesn't.
                  zoneGuess: !where.sure && !hereNow(where.z, where.start ?? e.start),
                  where: { ...where, name: where.name ? where.name.split(',')[0].trim() : cityOf(where.z) },
                },
                d,
                where.z,
              )
            : view(e, d, 'UTC');
          return v && withDayCount(longAsAllDay(v), e, d, dz);
         } catch {
          return null;
         }
        })
        .filter(Boolean)
        .sort((a, b) => a.a - b.a || b.b - a.b);
    }
    for (const v of entries) drawn.add(v.id ?? v.stayOf?.id);
    column.dataset.date = d;
    let group = [],
      ends = [];
    function finishGroup() {
      for (const { block, lane } of group) {
        block.style.left = (100 * lane) / ends.length + '%';
        block.style.width = 100 / ends.length + '%';
      }
      group = [];
      ends = [];
    }
    for (const e of entries) {
      const block = button(
        '',
        () => {
          if (suppressClick) return;
          detail(e.stayOf || e, d);
        },
        'row ' + (e.busy === false ? 'note' : 'event') + (e.mark ? ' mark' : '') + (e.declined ? ' declined' : ''),
      );
      const arrives = e.reversed
        ? 'Takes off ' +
          parts(e.start, e.z).time +
          ' ' +
          cityOf(e.z) +
          ', lands ' +
          parts(e.end, e.arr.z).time +
          ' ' +
          e.arr.name +
          ' time. Lands before it takes off on the clock.'
        : e.arr && !e.all && parts(e.end, e.arr.z).time !== parts(e.end, e.z).time
          ? 'Arrives ' + parts(e.end, e.arr.z).time + ' ' + e.arr.name + ' time'
          : '';
      block.title =
        (e.all ? 'All day' : span(e.a, e.b) + (e.where ? ' ' + e.where.name + ' time' : '')) +
        ' · ' +
        e.title +
        (arrives ? ' · ' + arrives : '');
      block.setAttribute('aria-label', block.title);
      if (e.all) {
        hasAllDay = true;
        if (spanMode) {
          const k = (e.calendar || '') + '|' + (e.id || e.title),
            sp = spans.get(k);
          if (sp) {
            sp.last = di;
            sp.lastCount = e.dayCount;
          } else
            spans.set(k, {
              e,
              d,
              first: di,
              last: di,
              firstCount: e.dayCount,
              lastCount: e.dayCount,
            });
          continue;
        }
        if (e.task) block.classList.add('task', ...(e.done ? ['done'] : []));
        block.textContent =
          e.title + (e.dayCount ? ' (Day ' + e.dayCount[0] + '/' + e.dayCount[1] + ')' : '');
        hoverable(block, e, d);
        band.append(block);
        continue;
      }
      if (ends.every(end => end <= e.a)) finishGroup();
      let lane = ends.findIndex(end => end <= e.a);
      if (lane < 0) lane = ends.length;
      ends[lane] = e.b;
      group.push({
        block,
        lane,
      });
      block.style.top = (100 * e.a) / 1440 + '%';
      block.style.height = (100 * (e.b - e.a)) / 1440 + '%';
      block.append(
        el('b', '', e.title),
        document.createTextNode(span(e.a, e.b) + (e.where ? ' ' + e.where.name : '')),
      );
      if (e.mark) block.replaceChildren(el('b', '', e.title));
      if (e.reversed) {
        block.classList.add('reversed');
        block.replaceChildren(
          el('b', '', e.title),
          el(
            'span',
            'arrives',
            '↑ Lands ' +
              parts(e.end, e.arr.z).time +
              ' ' +
              e.arr.name +
              ', took off ' +
              parts(e.start, e.z).time +
              ' ' +
              cityOf(e.z),
          ),
        );
        block.append(el('span', 'rev-arrow'));
      } else if (arrives) block.append(el('span', 'arrives', arrives));
      if (e.zoneGuess) {
        const g = el('span', 'guess-mark', '?');
        g.title = 'Time zone guessed';
        // On the title's line, so the text sits to its right.
        const title = block.querySelector('b');
        if (title) title.prepend(g, ' ');
        else block.prepend(g);
      }
      {
        const txt = el('span', 'txt');
        txt.append(...block.childNodes);
        const arrow = txt.querySelector('.rev-arrow');
        if (arrow) block.append(arrow);
        block.prepend(txt);
      }
      block._entry = e;
      hoverable(block, e, d);
      if (movable(e)) {
        block.classList.add('movable');
        block.append(el('span', 'resize-handle'));
      }
      column.append(block);
    }
    finishGroup();
  }
  // Checksum: every event that falls on a day on screen must be drawn. If the usual drawing missed one,
  // it goes in that day's all-day row with its time, so no Google event is ever silently left out.
  for (const e of rows0) {
    if (!e.id || drawn.has(e.id)) continue;
    let d, z;
    try {
      d = shownOn(e, ds, callWhere);
      z = e.floating ? e.callZ || safeWhere(callWhere, e) || e.z : e.z;
      if (z) parts(0, z);
    } catch {
      // Its clock is unusable, so fall back to the time Google gave, in UTC.
      z = '';
      d = shownOn({ ...e, z: undefined, floating: false, arr: undefined }, ds, callWhere);
    }
    if (!d) continue;
    console.warn('Paper Calendar: drawing a missed event', e.title, e.id);
    const t = Number.isFinite(e.start) ? parts(e.start, z || 'UTC').time + ' ' + (z ? cityOf(z) : 'UTC') + ' · ' : '';
    const b = button(t + e.title, () => detail(e, d), 'row event rescue' + (e.declined ? ' declined' : ''));
    bands.get(d).append(b);
    hasAllDay = true;
    drawn.add(e.id);
  }
  // On a computer's week view, events covering several days are one bar across those days, like Google.
  if (spanMode && spans.size) {
    allDay.firstElementChild.style.gridRow = '1';
    allDay.firstElementChild.style.gridColumn = '1';
    const layer = el('div', 'span-layer'),
      lanes = [];
    for (const sp of [...spans.values()].sort(
      (a, b) => a.first - b.first || b.last - b.first - (a.last - a.first),
    )) {
      let lane = lanes.findIndex(end => end < sp.first);
      if (lane < 0) lane = lanes.length;
      lanes[lane] = sp.last;
      const before = sp.firstCount && sp.firstCount[0] > 1,
        after = sp.lastCount && sp.lastCount[0] < sp.lastCount[1];
      const bar = button(
        (before ? '← ' : '') + sp.e.title + (after ? ' →' : ''),
        () => detail(sp.e, sp.d),
        'row event span-bar' +
          (sp.e.busy === false ? ' note' : '') +
          (sp.e.task ? ' task' + (sp.e.done ? ' done' : '') : ''),
      );
      bar.style.gridColumn = sp.first + 1 + ' / ' + (sp.last + 2);
      bar.style.gridRow = String(lane + 1);
      bar.setAttribute('aria-label', sp.e.title + ', ' + whenText(sp.e, sp.d));
      hoverable(bar, sp.e, sp.d);
      layer.append(bar);
    }
    allDay.append(layer);
  }
  const pinned = el('div', 'pinned-days');
  pinned.append(headings);
  if (hasAllDay) pinned.append(allDay);
  list.append(pinned);
  list.append(grid);
  if (!list.dataset.initialised) {
    list.scrollTop = 8 * clock.firstElementChild.offsetHeight;
    list.dataset.initialised = 'true';
  } else {
    list.scrollTop = scrollTop;
    list.scrollLeft = scrollLeft;
  }
  renderMini(ds);
  showSync();
  const vt = $('#viewToggle'),
    dv = $('#calendarView').value === 'day';
  vt.dataset.view = dv ? 'day' : 'week';
  vt.setAttribute('aria-label', dv ? 'Switch to week view' : 'Switch to day view');
  $('#today').dataset.day = String(Number(now().slice(-2)));
  for (const k of document.querySelectorAll('.ki-today')) k.dataset.day = $('#today').dataset.day;
  $('#prev').setAttribute('aria-label', dv ? 'Previous day' : 'Previous week');
  $('#next').setAttribute('aria-label', dv ? 'Next day' : 'Next week');
  fitHeader();
  fitBlocks();
}
// Show only whole lines in short events, so text is never cut through the middle.
export function fitBlocks() {
  requestAnimationFrame(() => {
    for (const t of document.querySelectorAll('.time-column .row:not(.mark) .txt')) {
      const r = t.parentElement,
        cs = getComputedStyle(r),
        lh = parseFloat(getComputedStyle(t).lineHeight) || 12;
      const room = r.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      t.style.webkitLineClamp = String(Math.max(1, Math.floor(room / lh + 0.05)));
    }
  });
}
// On a phone the header must fit on one row. A larger phone font setting enlarges the text,
// so shrink the header text step by step until nothing is cut off.
export function fitHeader() {
  const top = $('.top');
  top.style.setProperty('--hs', '1');
  if (!narrowMq.matches) return;
  for (let s = 1; top.scrollWidth > top.clientWidth + 1 && s > 0.55;) {
    s = Math.round((s - 0.05) * 100) / 100;
    top.style.setProperty('--hs', String(s));
  }
}
window.addEventListener('resize', () => {
  fitHeader();
  fitBlocks();
});
// Where and when the app draws an event: its day and clock time, worked out the same way the
// calendar does, so a search result opens on the day the event is actually shown.
export function placeOf(e) {
  if (e.date) return { date: e.date, time: '' };
  let z = e.z || '';
  if (e.floating) {
    if (e.callZ) z = e.callZ;
    else {
      const seen = new Set(),
        all = [...state.events];
      const hidden = new Set([...(state.hiddenGoogle || []), ...(state.pendingDeletes || []).map(x => x.id)]);
      for (const w of Object.values(state.cache || {}))
        for (const x of w.events || [])
          if (!seen.has(x.id) && !hidden.has(x.id)) {
            seen.add(x.id);
            all.push(x);
          }
      try {
        const w = settle(all, e);
        z = w.z;
        if (w.start != null) return { ...parts(w.start, z), z };
      } catch {}
    }
  }
  if (z && validZone(z)) return { ...parts(e.start, z), z };
  const s = new Date(e.start + (e.offsetMinutes || 0) * 60000).toISOString();
  return { date: s.slice(0, 10), time: s.slice(11, 16) };
}
export function setFocus(d) {
  if (!d) return;
  rt.focus = d;
  try {
    sessionStorage.setItem('pc-focus', d);
  } catch {}
  rt.miniMonth = d.slice(0, 7);
  const w = week(d),
    changed = w !== rt.monday;
  rt.monday = w;
  render();
  if (changed && rt.session.connected) syncWeek();
}
document.querySelectorAll('dialog .close').forEach(x => (x.onclick = () => x.closest('dialog').close()));
export const periodLength = () => ($('#calendarView').value === 'day' ? 1 : 7);
if (state.view === 'day') $('#calendarView').value = 'day';
$('#calendarView').onchange = () => {
  state.view = $('#calendarView').value;
  persist();
  render();
};
$('#prev').onclick = () => setFocus(add(rt.focus, -periodLength()));
$('#next').onclick = () => setFocus(add(rt.focus, periodLength()));
$('#today').onclick = () => setFocus(now());
$('#jump').onchange = e => setFocus(e.target.value);
export const wholeDay = e => e.source !== 'Google' || Math.round((e.end - e.start) / 60000) === e.b - e.a;
export const movable = e =>
  !e.all &&
  (e.source === 'Flat Calendar' ||
    (e.source === 'Google' &&
      !!e.gid &&
      !e.locked &&
      wholeDay(e) &&
      !!state.calendars.find(c => c.id === e.calendar)?.canWrite));
