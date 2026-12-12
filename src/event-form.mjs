// The add and edit event form, and saving events to Google.
import { add, at, googleEvent, googlePayload, parts, saveGoogleEvent, validZone, week } from '../core.mjs';
import { $, el, err } from './dom.mjs';
import { ensureToken, syncWeek, updateGoogle } from './google.mjs';
import { attachSuggest, cities, loadPlaces, place, placeNote } from './places-ui.mjs';
import { setFocus } from './render.mjs';
import { calZone, deviceZone, persist, rt, state } from './store.mjs';
import { showSync } from './sync-panel.mjs';
export const ef = $('#eventForm'),
  f = ef.elements;
rt.editId = undefined;
export const canWrite = () => rt.session.connected && rt.session.write;
export const writable = () => state.calendars.filter(c => c.canWrite);
export function eventButtons() {
  const enabled = canWrite() && writable().length > 0;
  const target = $('#saveTarget'),
    value = rt.pendingWrite?.calendar || target.value || state.writeTarget;
  target.replaceChildren();
  for (const c of writable()) {
    const o = el('option', '', c.name);
    o.value = c.id;
    target.append(o);
  }
  if (writable().some(c => c.id === value)) target.value = value;
  else if (writable().find(c => c.primary)) target.value = writable().find(c => c.primary).id;
  $('#saveTargetLabel').hidden = !enabled;
  $('#saveEvent').textContent = enabled
    ? 'Save here and to Google'
    : canWrite()
      ? 'Choose a writable calendar'
      : 'Connect Google to save';
  $('#toGoogle').hidden = enabled;
  if (rt.editGoogle) {
    $('#saveTargetLabel').hidden = true;
    $('#toGoogle').hidden = true;
    $('#saveEvent').textContent = canWrite() ? 'Save here and to Google' : 'Connect Google to save';
  }
  for (const x of [$('#saveEvent'), $('#toGoogle'), target]) x.disabled = rt.writing;
}
rt.editGoogle = null;
export function openEvent(d, a = '09:00', b = '10:00', ev) {
  rt.editGoogle = ev?.source === 'Google' ? ev : null;
  const pending = !ev && canWrite() ? rt.pendingWrite : null;
  if (pending) {
    ({ d, a, b } = pending.fields);
  }
  if (b === '24:00') b = '23:59';
  rt.editId = ev?.id || pending?.localId;
  ef.reset();
  f.title.value = ev?.title || pending?.fields.title || '';
  let allDay = false,
    ed = pending?.fields.ed || d,
    where =
      ev?.place ||
      ev?.z ||
      ev?.zHome ||
      (rt.editGoogle ? calZone(ev.calendar) : '') ||
      pending?.fields.place ||
      pending?.fields.z ||
      '',
    endWhere = pending?.fields.endPlace || '';
  if (ev?.date && (ev.all || ev.a == null)) {
    allDay = true;
    d = ev.date;
    ed = add(ev.endDate || add(ev.date, 1), -1);
  } else if (ev?.date) {
    d = ev.date;
    ed = ev.date;
  } else if (rt.editGoogle && Number.isFinite(ev.start)) {
    const zs = ev.z || ev.zHome || calZone(ev.calendar) || deviceZone(),
      ez = ev.arr?.z || zs,
      s0 = parts(ev.start, zs),
      s1 = parts(ev.end, ez);
    d = s0.date;
    a = s0.time;
    ed = s1.date;
    b = s1.time;
    where = ev.z || ev.zHome || where;
    endWhere = ev.arr?.z || '';
  }
  const nice = z => {
    if (!z || !validZone(z)) return z || '';
    const c = z.split('/').pop().replaceAll('_', ' ');
    return cities[c] === z ? c : z;
  };
  f.allDay.checked = allDay;
  f.date.value = d;
  f.endDate.value = ed;
  f.start.value = a;
  f.end.value = b;
  f.eventPlace.value = nice(where);
  f.endPlace.value = nice(endWhere);
  ef.classList.toggle('all-day', allDay);
  ef.classList.toggle('editing', !!ev);
  placeNote(f.eventPlace);
  placeNote(f.endPlace);
  loadPlaces().then(() => {
    placeNote(f.eventPlace);
    placeNote(f.endPlace);
  });
  ef.querySelector('h2').textContent = ev ? 'Edit event' : 'Add an event';
  err(ef, pending ? 'An earlier Google save wasn’t confirmed. Save again to check it first.' : '');
  eventButtons();
  $('#event').showModal();
}
f.allDay.onchange = () => ef.classList.toggle('all-day', f.allDay.checked);
// Under each place box, say which place and time zone the app has understood, and any others with that name.

for (const inp of [f.eventPlace, f.endPlace]) inp.addEventListener('input', () => placeNote(inp));
// Place suggestions under the box as you type (the browser's own list is unreliable on phones).

attachSuggest(f.eventPlace);
attachSuggest(f.endPlace);
f.date.onchange = () => {
  if (!f.endDate.value || f.endDate.value < f.date.value) f.endDate.value = f.date.value;
};
$('#eventOpen').onclick = () => openEvent(rt.focus);
$('#newEvent').onclick = () => openEvent(rt.focus);
$('#viewToggle').onclick = () => {
  const v = $('#calendarView');
  v.value = v.value === 'day' ? 'week' : 'day';
  v.dispatchEvent(new Event('change'));
};
export function eventData() {
  const title = f.title.value.trim(),
    d = f.date.value,
    ed = f.endDate.value || d,
    allDay = f.allDay.checked;
  if (!title) throw Error('Enter an event title.');
  if (!d) throw Error('Choose a start date.');
  if (ed < d) throw Error('The end date can’t be before the start date.');
  if (allDay)
    return {
      title,
      allDay: true,
      d,
      ed,
      date: d,
      endDate: add(ed, 1),
    };
  const a = f.start.value,
    b = f.end.value;
  if (!a || !b) throw Error('Enter a start and end time.');
  const location = f.eventPlace.value.trim(),
    endPlace = f.endPlace.value.trim();
  if (!location) throw Error('Enter the city where this event happens before saving to Google.');
  const z = location ? place(location).z : undefined,
    endZ = endPlace ? place(endPlace).z : z;
  const start = at(d, a, z),
    end = at(ed, b, endZ);
  if (end <= start)
    throw Error(
      endZ !== z
        ? 'The arrival must be after the departure. Check the end date.'
        : 'The end must be after the start. For an overnight event, change the end date.',
    );
  return {
    title,
    d,
    a,
    b,
    ed,
    place: location,
    z,
    endPlace,
    endZ,
    start,
    end,
  };
}
ef.onsubmit = async e => {
  e.preventDefault();
  if (rt.writing) return;
  if (!canWrite()) {
    err(ef, 'Connect Google first: open the Google panel and select Connect Google.');
    return;
  }
  if (!(await ensureToken())) {
    err(ef, rt.syncMessage || 'Google needs you to connect again.');
    return;
  }
  if (rt.editGoogle) {
    let data;
    try {
      data = eventData();
    } catch (x) {
      err(ef, x.message);
      return;
    }
    rt.writing = true;
    eventButtons();
    err(ef, '');
    try {
      await updateGoogle(rt.editGoogle, data);
      $('#event').close();
      setFocus(data.d);
    } catch (x) {
      err(ef, x.message);
    } finally {
      rt.writing = false;
      eventButtons();
    }
    return;
  }
  const cal = writable().find(x => x.id === $('#saveTarget').value);
  if (!cal) {
    err(
      ef,
      'This account has no writable calendar available. Reconnect Google with an account that can create events.',
    );
    return;
  }
  let data;
  try {
    data = eventData();
  } catch (x) {
    err(ef, x.message);
    return;
  }
  const signature = JSON.stringify([cal.id, data.title, data.start, data.end, data.z]);
  if (rt.pendingWrite && (rt.pendingWrite.signature !== signature || rt.pendingWrite.localId !== rt.editId)) {
    err(
      ef,
      'The earlier Google save is unconfirmed. Restore its title, time and calendar and retry before creating another event.',
    );
    return;
  }
  const retry = !!rt.pendingWrite;
  rt.pendingWrite ??= {
    signature,
    id: 'flat' + crypto.randomUUID().replaceAll('-', ''),
    account: state.calendars.find(c => c.primary)?.id,
    calendar: cal.id,
    localId: rt.editId,
    fields: data,
  };
  if (rt.pendingWrite.account !== state.calendars.find(c => c.primary)?.id) {
    err(ef, 'Reconnect the same Google account to check the earlier save.');
    return;
  }
  state.pendingWrite = rt.pendingWrite;
  persist();
  const auth = rt.token;
  rt.writing = true;
  eventButtons();
  err(ef, '');
  try {
    const payload = googlePayload(data, rt.pendingWrite.id);
    const result = await saveGoogleEvent({
      path: 'calendars/' + encodeURIComponent(cal.id) + '/events',
      payload,
      retry,
      request: (path, opt) =>
        fetch('https://www.googleapis.com/calendar/v3/' + path, {
          ...opt,
          cache: 'no-store',
          referrerPolicy: 'no-referrer',
          headers: {
            Authorization: 'Bearer ' + auth,
            ...(opt.body
              ? {
                  'Content-Type': 'application/json',
                }
              : {}),
          },
          signal: AbortSignal.timeout(15000),
        }),
    });
    if (rt.pendingWrite.localId)
      state.events = state.events.filter(row => row.id !== rt.pendingWrite.localId);
    rt.pendingWrite = null;
    state.pendingWrite = null;
    state.writeTarget = cal.id;
    if (!state.selected.includes(cal.id)) state.selected.push(cal.id);
    state.demo = false;
    const w = week(data.d),
      prev = state.cache[w];
    if (prev) {
      const row = googleEvent(result, cal.id, cal.primary, cal.tz, cities);
      if (row) prev.events = [...prev.events.filter(e => e.id !== row.id), row];
    }
    persist();
    $('#event').close();
    setFocus(data.d);
    rt.syncMessage = 'Saved to ' + cal.name + '.';
    showSync();
    const message = 'Saved to ' + cal.name + '.';
    $('#savedStatus').textContent = message;
    setTimeout(() => {
      if ($('#savedStatus').textContent === message) $('#savedStatus').textContent = '';
    }, 9000);
    syncWeek();
  } catch (x) {
    err(
      ef,
      x.message === 'Failed to fetch' || x.name === 'TimeoutError'
        ? 'Google did not confirm the save. Retry without changing the event to check for a duplicate.'
        : x.message,
    );
  } finally {
    rt.writing = false;
    eventButtons();
  }
};
$('#toGoogle').onclick = () => {
  if (!ef.reportValidity()) return;
  try {
    const e = eventData(),
      stamp = x => new Date(x).toISOString().replace(/[-:]|\.\d{3}/g, '');
    const q = new URLSearchParams({
      action: 'TEMPLATE',
      text: e.title,
      dates: e.allDay
        ? e.date.replaceAll('-', '') + '/' + e.endDate.replaceAll('-', '')
        : stamp(e.start) + '/' + stamp(e.end),
      ...(e.allDay
        ? {}
        : {
            ctz: e.z,
          }),
    });
    window.open('https://calendar.google.com/calendar/render?' + q, '_blank', 'noopener,noreferrer');
  } catch (e) {
    err(ef, e.message);
  }
};
// The time line for an event, as the popup and the hover card show it.
