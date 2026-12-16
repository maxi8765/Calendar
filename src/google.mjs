// Google sign-in, fetching calendars, events and tasks, saving changes, offline storage and quiet retrying.
import { add, calendarError, googleEvent, googlePatch, week } from '../core.mjs';
import { $, flash } from './dom.mjs';
import { canWrite, eventButtons } from './event-form.mjs';
import { cities } from './places-ui.mjs';
import { render } from './render.mjs';
import { cache, cacheRows, format, isAuth, now, persist, rt, state } from './store.mjs';
import { showSync } from './sync-panel.mjs';
export async function gcall(path, opt = {}) {
  if (!(await ensureToken())) throw Error(rt.syncMessage || 'Connect Google again.');
  return fetch('https://www.googleapis.com/calendar/v3/' + path, {
    ...opt,
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
    headers: {
      Authorization: 'Bearer ' + rt.token,
      ...(opt.body
        ? {
            'Content-Type': 'application/json',
          }
        : {}),
    },
    signal: AbortSignal.timeout(60000),
  });
}
export async function updateGoogle(e, data) {
  const { title, start, end, z } = data;
  if (!canWrite()) throw Error('Connect Google in the Google panel to change Google events.');
  const cal = state.calendars.find(c => c.id === e.calendar);
  if (!cal?.canWrite) throw Error('You can’t change events in ' + (cal?.name || 'this calendar') + '.');
  const body = googlePatch(data);
  const before = JSON.stringify(state.cache);
  if (!data.allDay && !e.date)
    cacheRows(rows =>
      rows.map(r =>
        r.id === e.id
          ? {
              ...r,
              title,
              start,
              end,
              ...(z
                ? {
                    z,
                    offsetMinutes: undefined,
                  }
                : {}),
            }
          : r,
      ),
    );
  render();
  try {
    const r = await gcall(
      'calendars/' + encodeURIComponent(cal.id) + '/events/' + encodeURIComponent(e.gid),
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
    if (r.status === 401) {
      rt.token = '';
      rt.expires = 0;
    }
    if (!r.ok)
      throw await calendarError(
        r,
        'Update event',
        r.status === 401 ? 'Reconnect to Google and try again.' : '',
      );
    const row = googleEvent(await r.json(), cal.id, cal.primary, cal.tz, cities);
    cacheRows(rows => rows.filter(x => x.id !== e.id));
    if (row && state.cache[rt.monday]) state.cache[rt.monday].events.push(row);
    persist();
    render();
    flash('Updated in ' + cal.name + '.');
    syncWeek();
  } catch (x) {
    state.cache = JSON.parse(before);
    render();
    throw x;
  }
}
// Delete straight away: the event disappears now and Google is told in the background. Without a
// connection the delete is kept on this device and sent when the app can reach Google again.
export function deleteGoogle(e) {
  state.pendingDeletes = [
    ...(state.pendingDeletes || []).filter(x => x.id !== e.id),
    { id: e.id, gid: e.gid, calendar: e.calendar },
  ];
  persist();
  render();
  sendDeletes();
}
let sendingDeletes = false;
export async function sendDeletes() {
  if (sendingDeletes || !(state.pendingDeletes || []).length) return;
  sendingDeletes = true;
  try {
    for (const d of [...state.pendingDeletes]) {
      let r;
      try {
        r = await gcall('calendars/' + encodeURIComponent(d.calendar) + '/events/' + encodeURIComponent(d.gid), {
          method: 'DELETE',
        });
      } catch {
        retryLater();
        return;
      }
      if (r.status === 401) {
        rt.token = '';
        rt.expires = 0;
        retryLater();
        return;
      }
      if (r.status >= 500 || r.status === 429) {
        retryLater();
        return;
      }
      state.pendingDeletes = state.pendingDeletes.filter(x => x.id !== d.id);
      if (r.ok || r.status === 404 || r.status === 410) cacheRows(rows => rows.filter(x => x.id !== d.id));
      else flash('Google wouldn’t delete that event, so it’s back.');
      persist();
      render();
    }
  } finally {
    sendingDeletes = false;
  }
}
// Dragging: drag on empty space to create, drag an event to move it, drag its bottom edge to resize.
// With touch, hold still for a moment first so normal scrolling still works.
export function offlineText() {
  const c = cache();
  if (!c) return 'Offline. This week hasn’t been saved on this device.';
  const d = new Date(c.checked);
  return (
    'Offline. Showing events saved ' +
    (now() === d.toLocaleDateString('en-CA')
      ? ''
      : d.toLocaleDateString(undefined, {
          day: 'numeric',
          month: 'short',
        }) + ' ') +
    d.toLocaleTimeString(undefined, {
      hour: '2-digit',
      minute: '2-digit',
    }) +
    '.'
  );
}
// Google sign-in runs through this site's /auth service, which keeps people connected.
// The app asks it for a fresh access token whenever the current one is missing or about to expire.
// A failed attempt (no signal, Google or the site briefly down) never stops the app trying again:
// it returns false and schedules a quiet retry, keeping you signed in.
export async function getToken() {
  try {
    return await getToken0();
  } catch {
    if (state.wasConnected) retryLater();
    return false;
  }
}
async function getToken0() {
  try {
    const r = await fetch('/auth/token', {
      method: 'POST',
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(60000),
    });
    if (r.status === 401) {
      const why = (await r.json().catch(() => ({}))).why;
      if (state.wasConnected)
        rt.syncMessage =
          why === 'no_cookie'
            ? 'This phone or browser no longer has your Google sign-in. Connect again.'
            : 'Your Google sign-in ended. Connect again.';
      state.wasConnected = false;
      persist();
      rt.session = {
        connected: false,
        email: '',
        write: false,
      };
      rt.token = '';
      rt.expires = 0;
      rt.writeGranted = false;
      return false;
    }
    if (!r.ok)
      throw Error(
        r.status === 503
          ? 'Google sign-in isn’t set up on this site yet.'
          : 'Google is unavailable right now. Try again soon.',
      );
    const j = await r.json();
    rt.token = j.access_token;
    rt.expires = Date.now() + j.expires_in * 1000 - 60000;
    rt.writeGranted = !!j.write;
    rt.session = {
      connected: true,
      email: j.email || '',
      write: !!j.write,
      tasks: !!j.tasks,
    };
    rt.retryDelay = 15000;
    if (!state.wasConnected) {
      state.wasConnected = true;
      persist();
    }
    if (rt.syncMessage.startsWith('Offline') || rt.syncMessage.startsWith('Can’t reach')) rt.syncMessage = '';
    return true;
  } catch (e) {
    // Couldn't reach the sign-in check (no internet, slow connection, Google or the server down).
    // That isn't a disconnection: keep the saved events and try again shortly.
    const offline = e instanceof TypeError || !navigator.onLine;
    rt.syncMessage = offline
      ? offlineText()
      : state.wasConnected
        ? 'Can’t reach Google right now. You’re still connected; trying again.'
        : e.message;
    if (state.wasConnected) retryLater();
    return false;
  }
}
export let retryTimer = 0;
// Quietly try again while the app is open; when it's in the background, wait until it's opened again.
rt.retryDelay = 15000;
export let needRetry = false;
export function retryLater() {
  needRetry = true;
  clearTimeout(retryTimer);
  if (document.hidden) return;
  retryTimer = setTimeout(retryNow, rt.retryDelay);
}
export async function retryNow() {
  if (document.hidden) return;
  rt.retryDelay = Math.min(rt.retryDelay * 2, 300000);
  needRetry = false;
  sendDeletes();
  if (!rt.session.connected) {
    if (await getToken()) {
      if (!state.calendars.length) await loadCalendars();
      else syncWeek();
    } else render();
  } else syncWeek();
}
export const ensureToken = async () => isAuth() || getToken();
export function connectGoogle() {
  location.href = '/auth/start';
}
export async function loadCalendars() {
  const prior = state.calendars,
    previousSelection = state.selected,
    epoch = rt.syncEpoch;
  rt.syncMessage = 'Loading calendar list…';
  rt.syncing = true;
  showSync();
  try {
    const items = await getAll('users/me/calendarList', {
      maxResults: 250,
      fields: 'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,selected,timeZone)',
    });
    if (epoch !== rt.syncEpoch) return;
    state.calendars = items
      .filter(x => x.accessRole !== 'freeBusyReader' && x.id)
      .map(x => ({
        id: x.id,
        name: x.summaryOverride || x.summary || 'Calendar',
        primary: x.primary === true,
        default: x.selected === true,
        canWrite: x.accessRole === 'owner' || x.accessRole === 'writer',
        tz: x.timeZone,
      }));
    const same =
      prior.find(x => x.primary)?.id === state.calendars.find(x => x.primary)?.id &&
      prior.some(x => x.primary);
    state.selected = state.calendars
      .filter(x => (same ? previousSelection.includes(x.id) : x.primary || x.default))
      .map(x => x.id);
    if (!same) {
      state.cache = {};
      state.writeTarget = '';
    }
    state.demo = false;
    rt.syncMessage = '';
    rt.syncing = false;
    persist();
    syncWeek();
    if ($('#event').open) eventButtons();
  } catch (e) {
    if (epoch !== rt.syncEpoch) return;
    rt.syncing = false;
    rt.syncMessage = e.message;
    render();
  }
}
export async function getAll(path, q = {}) {
  if (!(await ensureToken())) throw Error(rt.syncMessage || 'Connect Google again.');
  const out = [];
  let page,
    count = 0,
    retried = false,
    auth = rt.token;
  do {
    if (++count > 40) throw Error('Too many calendar pages. Select fewer calendars or try a different week.');
    const u = new URL('https://www.googleapis.com/calendar/v3/' + path);
    Object.entries({
      ...q,
      ...(page
        ? {
            pageToken: page,
          }
        : {}),
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u, {
      headers: {
        Authorization: 'Bearer ' + auth,
      },
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(90000),
    });
    if (r.status === 401 && !retried) {
      retried = true;
      rt.token = '';
      rt.expires = 0;
      if (await getToken()) {
        auth = rt.token;
        count--;
        continue;
      }
    }
    if (!r.ok)
      throw await calendarError(
        r,
        path === 'users/me/calendarList' ? 'Load calendar list' : 'Load events',
        r.status === 401 ? 'Reconnect to Google.' : '',
      );
    const json = await r.json();
    out.push(...(json.items || []));
    page = json.nextPageToken;
  } while (page);
  return out;
}
// Fetch one week of events from the chosen calendars.
// Weeks from first to last (their Mondays), fetched in one go per calendar.
// Search Google for events matching the words, across your ticked calendars, from two years back onwards.
export async function searchGoogle(text) {
  const ids = [...state.selected];
  if (!text || !ids.length || !rt.session.connected) return [];
  const from = new Date(Date.now() - 730 * 86400000).toISOString();
  const q = {
    q: text,
    timeMin: from,
    singleEvents: true,
    orderBy: 'startTime',
    maxResults: 100,
    fields: FIELDS,
  };
  const out = new Map();
  await Promise.all(
    ids.map(async id => {
      const c = state.calendars.find(x => x.id === id);
      const items = await getAll('calendars/' + encodeURIComponent(id) + '/events', q).catch(() => []);
      for (const e of items) {
        const row = googleEvent(e, id, c?.primary, c?.tz, cities);
        if (row && (!out.has(row.id) || c?.primary)) out.set(row.id, row);
      }
    }),
  );
  return [...out.values()];
}
const FIELDS =
  'nextPageToken,items(id,iCalUID,originalStartTime,start,end,status,extendedProperties/private,attendees(self,responseStatus,email,displayName,organizer,optional,resource),summary,description,location,hangoutLink,conferenceData(entryPoints(entryPointType,uri,label,pin),conferenceSolution/name),organizer(self,email,displayName),creator(self,email,displayName),eventType,guestsCanModify,transparency,htmlLink)';
export async function fetchRange(first, last, ids) {
  const q = {
    timeMin: add(first, -1) + 'T00:00:00Z',
    timeMax: add(last, 8) + 'T00:00:00Z',
    singleEvents: true,
    maxResults: 2500,
    fields:
      'nextPageToken,items(id,iCalUID,originalStartTime,start,end,status,extendedProperties/private,attendees(self,responseStatus,email,displayName,organizer,optional,resource),summary,description,location,hangoutLink,conferenceData(entryPoints(entryPointType,uri,label,pin),conferenceSolution/name),organizer(self,email,displayName),creator(self,email,displayName),eventType,guestsCanModify,transparency,htmlLink)',
  };
  const unique = new Map();
  for (let i = 0; i < ids.length; i += 4) {
    const batch = await Promise.all(
      ids.slice(i, i + 4).map(async id => ({
        id,
        events: await getAll('calendars/' + encodeURIComponent(id) + '/events', q),
      })),
    );
    for (const { id, events } of batch) {
      const c = state.calendars.find(x => x.id === id),
        p = c?.primary;
      for (const e of events) {
        const row = googleEvent(e, id, p, c?.tz, cities);
        if (row && (!unique.has(row.id) || p)) unique.set(row.id, row);
      }
    }
  }
  if (rt.session.tasks) for (const row of await fetchTasks(first, last)) unique.set(row.id, row);
  return [...unique.values()];
}
// Google Tasks live in their own service. Google only gives a task's due date, not a time, so tasks sit in the all-day row.
export let tasksNote = '';
export async function tasksGet(path, q = {}) {
  const out = [];
  let page,
    count = 0;
  do {
    const u = new URL('https://www.googleapis.com/tasks/v1/' + path);
    Object.entries({
      ...q,
      ...(page
        ? {
            pageToken: page,
          }
        : {}),
    }).forEach(([k, v]) => u.searchParams.set(k, v));
    const r = await fetch(u, {
      headers: {
        Authorization: 'Bearer ' + rt.token,
      },
      cache: 'no-store',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(60000),
    });
    if (!r.ok) {
      const e = Error('tasks ' + r.status);
      e.status = r.status;
      throw e;
    }
    const j = await r.json();
    out.push(...(j.items || []));
    page = j.nextPageToken;
  } while (page && ++count < 20);
  return out;
}
export async function fetchTasks(first, last) {
  try {
    const lists = await tasksGet('users/@me/lists', {
        maxResults: 100,
      }),
      rows = [],
      pending = [],
      today = now();
    for (const l of lists) {
      // Unfinished tasks that are overdue or have no date stay on today's date until they're done.
      for (const t of await tasksGet('lists/' + encodeURIComponent(l.id) + '/tasks', {
        showCompleted: false,
        maxResults: 100,
      })) {
        if (t.deleted || !t.title || t.status === 'completed') continue;
        const due = t.due ? t.due.slice(0, 10) : '';
        if (due && due >= today) continue;
        pending.push({
          id: 'carry:' + t.id,
          task: {
            list: l.id,
            id: t.id,
            title: t.title,
            listName: l.title,
            due,
          },
          done: false,
          title: '○ ' + t.title + (due ? ' · due ' + format(due) : ''),
          busy: false,
          source: 'Google Tasks',
          ...(t.notes
            ? {
                desc: t.notes.slice(0, 2000),
              }
            : {}),
          ...(t.webViewLink
            ? {
                url: t.webViewLink,
              }
            : {}),
        });
      }
      const items = await tasksGet('lists/' + encodeURIComponent(l.id) + '/tasks', {
        dueMin: add(first, -1) + 'T00:00:00Z',
        dueMax: add(last, 8) + 'T00:00:00Z',
        showCompleted: true,
        showHidden: true,
        maxResults: 100,
      });
      for (const t of items) {
        if (!t.due || t.deleted || !t.title) continue;
        const date = t.due.slice(0, 10),
          done = t.status === 'completed';
        rows.push({
          id: 'task:' + t.id,
          task: {
            list: l.id,
            id: t.id,
            title: t.title,
            listName: l.title,
          },
          done,
          title: (done ? '✓ ' : '○ ') + t.title,
          date,
          endDate: add(date, 1),
          busy: false,
          source: 'Google Tasks',
          ...(t.notes
            ? {
                desc: t.notes.slice(0, 2000),
              }
            : {}),
          ...(t.webViewLink
            ? {
                url: t.webViewLink,
              }
            : {}),
        });
      }
    }
    state.pendingTasks = pending;
    tasksNote = '';
    return rows;
  } catch (e) {
    tasksNote =
      e.status === 403 ? 'Google Tasks isn’t turned on for this app yet.' : 'Couldn’t load Google Tasks.';
    return [];
  }
}
export async function setTaskDone(e, done) {
  if (!(await ensureToken())) throw Error(rt.syncMessage || 'Connect Google again.');
  const r = await fetch(
    'https://www.googleapis.com/tasks/v1/lists/' +
      encodeURIComponent(e.task.list) +
      '/tasks/' +
      encodeURIComponent(e.task.id),
    {
      method: 'PATCH',
      headers: {
        Authorization: 'Bearer ' + rt.token,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        done
          ? {
              status: 'completed',
            }
          : {
              status: 'needsAction',
              completed: null,
            },
      ),
      signal: AbortSignal.timeout(60000),
    },
  );
  if (!r.ok) throw Error('Google Tasks didn’t save that. Try again.');
  cacheRows(rows =>
    rows.map(x =>
      x.task?.id === e.task.id
        ? {
            ...x,
            done,
            title: (done ? '✓ ' : '○ ') + x.task.title,
          }
        : x,
    ),
  );
  if (done) state.pendingTasks = (state.pendingTasks || []).filter(x => x.task.id !== e.task.id);
  else if (e.task.due !== undefined || (e.date && e.date < now()))
    state.pendingTasks = [
      ...(state.pendingTasks || []).filter(x => x.task.id !== e.task.id),
      {
        ...e,
        id: 'carry:' + e.task.id,
        done: false,
        title: '○ ' + e.task.title + (e.date ? ' · due ' + format(e.date) : ''),
      },
    ];
  persist();
  render();
}
export const fetchWeek = (k, ids) => fetchRange(k, k, ids);
// The rows that belong in one week's snapshot (same window fetchWeek uses).
export function inWeek(r, k) {
  const lo = add(k, -1),
    hi = add(k, 8);
  if (r.date) return r.date < hi && (r.endDate || add(r.date, 1)) > lo;
  return r.start < Date.parse(hi + 'T00:00:00Z') && r.end > Date.parse(lo + 'T00:00:00Z');
}
// Weeks kept on this device so the calendar can be read without internet.
export const BACK = 8,
  AHEAD = 26;
export const pruneCache = () => {
  for (const k of Object.keys(state.cache)
    .sort((a, b) => state.cache[b].checked - state.cache[a].checked)
    .slice(BACK + AHEAD + 20))
    delete state.cache[k];
};
// After the week on screen, quietly save the 8 weeks before and 26 weeks after this week to the device,
// in one request per calendar, at most every half hour.
export let prefetching = false,
  savedAround = {
    centre: '',
    at: 0,
  };
export async function prefetchAround(centre, epoch) {
  if (prefetching) return;
  const home = week(now());
  if (savedAround.centre === home && Date.now() - savedAround.at < 30 * 60000) return;
  const ids = [...state.selected];
  if (!ids.length || !rt.session.connected) return;
  prefetching = true;
  try {
    // Stamp the data with when it was asked for, and never let it overwrite a week refreshed since then.
    const at = Date.now();
    const first = add(home, -7 * BACK),
      last = add(home, 7 * AHEAD),
      rows = await fetchRange(first, last, ids);
    if (epoch !== rt.syncEpoch) return;
    for (let k = first; k <= last; k = add(k, 7))
      if (!(state.cache[k]?.checked > at))
        state.cache[k] = {
          checked: at,
          events: rows.filter(r => inWeek(r, k)),
        };
    savedAround = {
      centre: home,
      at,
    };
    pruneCache();
    persist();
    render();
  } catch {
  } finally {
    prefetching = false;
  }
}
export async function syncWeek() {
  if (rt.syncing || !rt.session.connected) return;
  if (!(await ensureToken())) {
    render();
    return;
  }
  sendDeletes();
  const keep = rt.monday,
    epoch = rt.syncEpoch,
    ids = [...state.selected];
  if (!ids.length) {
    rt.syncMessage = 'Choose at least one calendar.';
    render();
    return;
  }
  rt.syncing = true;
  rt.syncMessage = 'Refreshing calendar events…';
  render();
  try {
    const asked = Date.now();
    const rows = await fetchWeek(keep, ids);
    if (epoch !== rt.syncEpoch) return;
    state.cache[keep] = {
      checked: asked,
      events: rows,
    };
    pruneCache();
    rt.syncMessage = '';
    rt.retryDelay = 15000;
    needRetry = false;
    persist();
    prefetchAround(keep, epoch);
  } catch (e) {
    if (epoch !== rt.syncEpoch) return;
    rt.syncMessage =
      e instanceof TypeError || !navigator.onLine || e.name === 'TimeoutError'
        ? offlineText()
        : e.message + ' Saved events are still shown.';
    retryLater();
  } finally {
    if (epoch === rt.syncEpoch) {
      rt.syncing = false;
      render();
      if (rt.monday !== keep && rt.session.connected) syncWeek();
    }
  }
}
export function clearGoogle() {
  rt.syncEpoch++;
  state.wasConnected = false;
  clearTimeout(retryTimer);
  rt.syncing = false;
  rt.token = '';
  rt.expires = 0;
  rt.writeGranted = false;
  state.writePreferred = false;
  state.writeTarget = '';
  state.cache = {};
  state.pendingTasks = [];
  state.calendars = [];
  state.selected = [];
  rt.syncMessage = 'Disconnected. Google Calendar itself was not changed.';
  persist();
  render();
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(retryTimer);
    return;
  }
  if (needRetry) {
    rt.retryDelay = 15000;
    retryNow();
  } else if (!rt.session.connected && state.wasConnected) {
    rt.retryDelay = 15000;
    retryNow();
  } else if (rt.session.connected && Date.now() - (cache()?.checked || 0) > 120000) syncWeek();
});
setInterval(() => {
  if (document.hidden) return;
  if (rt.session.connected) syncWeek();
  else if (state.wasConnected) retryNow();
}, 300000);
