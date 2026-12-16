// Search: finds events by title, place, notes or people, first in what's saved on this device
// (instant, works offline), then in Google, which also reaches events outside the saved months.
import { $, el } from './dom.mjs';
import { detail } from './detail.mjs';
import { searchGoogle } from './google.mjs';
import { placeOf, setFocus } from './render.mjs';
import { rt, state } from './store.mjs';

const words = q => q.toLowerCase().split(/\s+/).filter(Boolean);
const text = e =>
  [e.title, e.loc, e.desc, ...(e.people || []).flatMap(p => [p.n, p.m])]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
const matches = (e, ws) => {
  const t = text(e);
  return ws.every(w => t.includes(w));
};
function saved() {
  const seen = new Set(),
    all = [];
  const hidden = new Set((state.pendingDeletes || []).map(x => x.id));
  for (const e of state.events) if (!seen.has(e.id)) seen.add(e.id), all.push(e);
  for (const w of Object.values(state.cache || {}))
    for (const e of w.events || [])
      if (!seen.has(e.id) && !hidden.has(e.id) && !e.task) seen.add(e.id), all.push(e);
  return all;
}

let found = new Map(),
  query = '',
  timer = 0,
  asked = 0;

const fmtDate = d =>
  new Date(d + 'T12:00:00Z').toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: d.slice(0, 4) === String(new Date().getFullYear()) ? undefined : 'numeric',
    timeZone: 'UTC',
  });

function show(searching) {
  const box = $('#searchResults'),
    today = new Date().toISOString().slice(0, 10);
  const rows = [...found.values()]
    .map(e => ({ e, p: placeOf(e) }))
    .sort((a, b) => (a.p.date + a.p.time).localeCompare(b.p.date + b.p.time));
  // Coming up first, soonest at the top; then past events, most recent first.
  const next = rows.filter(r => r.p.date >= today),
    past = rows.filter(r => r.p.date < today).reverse();
  const item = ({ e, p }) => {
    const b = el('button', 'search-hit' + (e.declined ? ' declined' : ''));
    b.type = 'button';
    b.append(
      el('span', 'search-when', fmtDate(p.date) + (p.time ? ' · ' + p.time : ' · all day')),
      el('span', 'search-title', e.title || '(no title)'),
    );
    if (e.loc) b.append(el('span', 'search-where', e.loc));
    b.onclick = () => {
      $('#search').close();
      setFocus(p.date);
      detail(e, p.date);
    };
    return b;
  };
  const parts = [];
  if (next.length) parts.push(...next.map(item));
  if (past.length) parts.push(el('h3', 'search-head', 'Past'), ...past.map(item));
  if (!rows.length && query)
    parts.push(el('p', 'sub', searching ? 'Searching…' : 'Nothing found for “' + query + '”.'));
  else if (searching) parts.push(el('p', 'sub', 'Searching Google as well…'));
  box.replaceChildren(...parts);
}

function run() {
  query = $('#searchBox').value.trim();
  const ws = words(query);
  found = new Map();
  if (ws.length) for (const e of saved()) if (matches(e, ws)) found.set(e.id, e);
  clearTimeout(timer);
  const online = ws.length && rt.session.connected && query.length >= 2;
  show(online);
  if (!online) return;
  const mine = ++asked,
    q = query;
  timer = setTimeout(async () => {
    const more = await searchGoogle(q).catch(() => []);
    if (mine !== asked) return;
    const hidden = new Set((state.pendingDeletes || []).map(x => x.id));
    for (const e of more) if (!hidden.has(e.id) && !found.has(e.id)) found.set(e.id, e);
    show(false);
  }, 400);
}

export function openSearch() {
  const d = $('#search');
  if (!d.open) d.showModal();
  const box = $('#searchBox');
  box.select();
  box.focus();
  run();
}
$('#searchBox').addEventListener('input', run);
$('#searchClose').onclick = () => $('#search').close();
$('#searchOpen').onclick = openSearch;
