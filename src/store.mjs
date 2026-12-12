// What the app keeps: saved state in the browser, shared runtime values (rt), the week cache, and date formatting.
// Where everything is saved in the browser.
import { add, hm, parts, week } from '../core.mjs';
import { $ } from './dom.mjs';
export const key = 'flat-calendar.v1';
export let saved = {};
try {
  saved = JSON.parse(localStorage.getItem(key) || '{}');
} catch {}
export const base = {
  demo: false,
  events: [],
  clientId: '',
  cache: {},
  calendars: [],
  selected: [],
  writePreferred: false,
  writeTarget: '',
  pendingWrite: null,
};
export const state = {
  ...base,
  ...saved,
  demo: false,
};
if (state.wasConnected === undefined) state.wasConnected = state.calendars.length > 0;
// Google OAuth client IDs identify a browser app; they are not client secrets.
export const now = () => parts(Date.now(), Intl.DateTimeFormat().resolvedOptions().timeZone).date;
export const rt = {};
rt.focus = (() => {
  try {
    const f = sessionStorage.getItem('pc-focus');
    return /^\d{4}-\d{2}-\d{2}$/.test(f || '') ? f : now();
  } catch {
    return now();
  }
})();
rt.monday = week(rt.focus);
rt.miniMonth = rt.focus.slice(0, 7);
rt.token = '';
rt.expires = 0;
rt.writeGranted = false;
rt.writing = false;
rt.pendingWrite = state.pendingWrite;
rt.syncing = false;
rt.syncEpoch = 0;
rt.session = {
  connected: false,
  email: '',
  write: false,
};
rt.installPrompt = undefined;
rt.syncMessage = '';
document.documentElement.dataset.density = 'compact';
export const dates = () =>
  $('#calendarView').value === 'day'
    ? [rt.focus]
    : Array.from(
        {
          length: 7,
        },
        (_, i) => add(rt.monday, i),
      );
export const persist = () => {
  try {
    localStorage.setItem(key, JSON.stringify(state));
    return true;
  } catch {
    rt.syncMessage = 'Device storage is full or disabled; new changes won’t survive a reload.';
    return false;
  }
};
export const dateFmt = new Intl.DateTimeFormat('en-AU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
export const dayFmt = new Intl.DateTimeFormat('en-AU', {
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
export const format = (d, f = dateFmt) => f.format(new Date(d + 'T12:00Z'));
export const span = (a, b) => hm(a) + '–' + hm(b);
// Like Google, a timed event lasting a day or more sits in the all-day row on each day it covers.
// "Day 2/7" for anything spanning several days, counted on the clock the event is shown on.
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
// Where you are on a date: the zone most of that day's in-person events use (sessions, hotel stays,
// flights, events saved here with a city). With none, the phone's own zone.
// The clocks a day's in-person events are on, in the order they happen ("Quito → Galapagos" on a travel day).
export const isAuth = () => !!rt.token && Date.now() < rt.expires;
export const cache = () => state.cache[rt.monday];
// Hover card (computers only): the full title, real times, place and notes for an event.
export const calZone = id => state.calendars.find(c => c.id === id)?.tz || '';
export function cacheRows(fn) {
  for (const k of Object.keys(state.cache)) state.cache[k].events = fn(state.cache[k].events);
}
export const cityOf = z => (z || '').split('/').pop().replaceAll('_', ' ');
// A duration as "2 h 05 m".
export const hm2 = m => Math.floor(m / 60) + ' h ' + String(m % 60).padStart(2, '0') + ' m';
