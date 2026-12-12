// Adding a travel itinerary from an .ics file: the AI prompt, preview, duplicate checks and saving.
// Travel itineraries: an AI chat turns the agent's itinerary into an .ics file, which is read here,
// checked, and saved to Google. Each event keeps its UID, so importing a revised file updates it.
import { add, calendarError, parseICS, parts } from '../core.mjs';
import { $, el, err, flash } from './dom.mjs';
import { canWrite, writable } from './event-form.mjs';
import { gcall, syncWeek } from './google.mjs';
import { setFocus } from './render.mjs';
import { cityOf, dayFmt, format, hm2, persist, rt, state } from './store.mjs';
export const tripD = $('#trip');
export let tripEvents = [];
export const flightNo = t => {
  const m = (t || '').match(/\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?0*(\d{1,4})\b/);
  return m ? m[1] + Number(m[2]) : '';
};
export function allCachedRows() {
  return Object.values(state.cache).flatMap(w => w.events || []);
}
export function tripStatus(ev) {
  const rows = allCachedRows();
  if (ev.uid && rows.some(r => r.id && r.id.split('|')[0] === ev.uid)) return 'update';
  if (ev.allDay)
    return rows.some(r => r.date === ev.date && r.title.toLowerCase() === ev.title.toLowerCase())
      ? 'duplicate'
      : 'new';
  const no = flightNo(ev.title),
    near = (x, y) => Math.abs(x - y) <= 5 * 60000;
  const same = r => (no ? flightNo(r.title) === no : r.title.toLowerCase() === ev.title.toLowerCase());
  // A duplicate leaves and arrives at the same times. One that only overlaps is noted but still added.
  if (rows.some(r => Number.isFinite(r.start) && near(r.start, ev.start) && near(r.end, ev.end) && same(r)))
    return 'duplicate';
  const over = rows.find(
    r => Number.isFinite(r.start) && !r.date && r.start < ev.end && r.end > ev.start && same(r),
  );
  if (over) {
    ev.overlaps = over.title;
    return 'overlap';
  }
  return 'new';
}
export function renderTrip() {
  const list = $('#tripList');
  list.replaceChildren();
  for (const ev of tripEvents) {
    const row = el('label', 'trip-row'),
      box = el('input');
    box.type = 'checkbox';
    box.checked = ev.pick;
    box.onchange = () => {
      ev.pick = box.checked;
      tripButtons();
    };
    const info = el('div');
    info.append(el('b', '', ev.title));
    if (ev.allDay)
      info.append(
        el(
          'div',
          'sub',
          format(ev.date, dayFmt) + ' to ' + format(add(ev.endDate, -1), dayFmt) + ' · all day',
        ),
      );
    else {
      const a = parts(ev.start, ev.startZone),
        b = parts(ev.end, ev.endZone);
      info.append(
        el(
          'div',
          'sub',
          format(a.date, dayFmt) +
            ' ' +
            a.time +
            ' ' +
            cityOf(ev.startZone) +
            ' → ' +
            (b.date !== a.date ? format(b.date, dayFmt) + ' ' : '') +
            b.time +
            ' ' +
            cityOf(ev.endZone),
        ),
      );
      info.append(
        el(
          'div',
          'sub',
          'Duration ' +
            hm2(Math.round((ev.end - ev.start) / 60000)) +
            (ev.location ? ' · ' + ev.location : ''),
        ),
      );
      if (ev.guessedZone)
        info.append(el('div', 'warn', 'Time zone worked out from the location. Check the times.'));
    }
    if (ev.status === 'duplicate')
      info.append(el('div', 'warn', 'Looks like this is already in your calendar.'));
    if (ev.status === 'update') info.append(el('div', 'sub', 'Already imported. Saving updates it.'));
    if (ev.status === 'overlap')
      info.append(
        el(
          'div',
          'warn',
          'Overlaps “' +
            ev.overlaps +
            '”, already in your calendar, but the times differ. Added unless you untick it.',
        ),
      );
    row.append(box, info);
    list.append(row);
  }
  const sel = $('#tripCal');
  sel.replaceChildren();
  for (const c of writable()) {
    const o = el('option', '', c.name);
    o.value = c.id;
    sel.append(o);
  }
  sel.value =
    state.writeTarget && writable().some(c => c.id === state.writeTarget)
      ? state.writeTarget
      : (writable().find(c => c.primary) || writable()[0])?.id || '';
  $('#tripCalLabel').hidden = !tripEvents.length || writable().length < 2;
  tripButtons();
}
export function tripButtons() {
  const n = tripEvents.filter(e => e.pick).length,
    b = $('#tripSave');
  b.hidden = !tripEvents.length;
  b.disabled = !n || rt.writing;
  b.textContent = !canWrite()
    ? 'Connect Google to save'
    : n
      ? 'Save ' + n + ' here and to Google'
      : 'Save here and to Google';
}
export function loadICS(text) {
  err(tripD, '');
  try {
    const evs = parseICS(text);
    if (!evs.length) {
      tripEvents = [];
      renderTrip();
      err(tripD, 'No events found. Check it is the whole .ics file, from BEGIN:VCALENDAR to END:VCALENDAR.');
      return;
    }
    tripEvents = evs.map(ev => {
      const status = tripStatus(ev);
      return {
        ...ev,
        status,
        pick: status !== 'duplicate' && Number.isFinite(ev.start ?? 0),
      };
    });
    renderTrip();
  } catch (x) {
    tripEvents = [];
    renderTrip();
    err(tripD, 'Couldn’t read that file: ' + x.message);
  }
}
export async function openTrip() {
  for (const d of ['#event', '#sync']) if ($(d).open) $(d).close();
  err(tripD, '');
  $('#icsText').value = '';
  $('#icsFile').value = '';
  tripEvents = [];
  renderTrip();
  tripD.showModal();
  if (!$('#promptText').textContent) {
    try {
      const r = await fetch('./itinerary-prompt.txt', {
        cache: 'no-cache',
      });
      if (!r.ok) throw 0;
      $('#promptText').textContent = (await r.text()).trim();
    } catch {
      $('#promptText').textContent = '';
      err(tripD, 'Couldn’t load the prompt. Check your connection and try again.');
    }
  }
}
$('#tripOpen').onclick = openTrip;
$('#tripFromEvent').onclick = openTrip;
$('#copyPrompt').onclick = async () => {
  const t = $('#promptText').textContent;
  if (!t) return;
  const b = $('#copyPrompt');
  try {
    await navigator.clipboard.writeText(t);
  } catch {
    const r = document.createRange();
    r.selectNodeContents($('#promptText'));
    const sel = getSelection();
    sel.removeAllRanges();
    sel.addRange(r);
    document.execCommand('copy');
    $('details.prompt').open = true;
  }
  b.textContent = 'Copied';
  setTimeout(() => {
    b.textContent = 'Copy prompt';
  }, 2000);
};
$('#icsFile').onchange = async e => {
  const f = e.target.files?.[0];
  if (!f) return;
  if (f.size > 2e6) {
    err(tripD, 'That file is too big to be an itinerary.');
    return;
  }
  loadICS(await f.text());
};
$('#icsText').oninput = () => {
  const t = $('#icsText').value;
  if (/END:VCALENDAR|END:VEVENT/i.test(t)) loadICS(t);
};
$('#tripSave').onclick = async () => {
  if (rt.writing) return;
  if (!canWrite()) {
    err(tripD, 'Connect Google first: open the Google panel and select Connect Google.');
    return;
  }
  const cal = writable().find(c => c.id === $('#tripCal').value);
  if (!cal) {
    err(tripD, 'Choose a calendar you can change.');
    return;
  }
  const picked = tripEvents.filter(e => e.pick);
  rt.writing = true;
  tripButtons();
  err(tripD, 'Saving…');
  let done = 0;
  const failed = [];
  for (const ev of picked) {
    const uid =
      ev.uid ||
      'trip-' +
        (flightNo(ev.title) || ev.title.replace(/\W+/g, '').slice(0, 30)) +
        '-' +
        (ev.allDay ? ev.date : new Date(ev.start).toISOString().slice(0, 16).replace(/\D/g, '')) +
        '@papercalendar.win';
    const t = (ms, z) => ({
      dateTime: new Date(ms).toISOString(),
      ...(z && z !== 'UTC'
        ? {
            timeZone: z,
          }
        : {}),
    });
    const body = {
      iCalUID: uid,
      summary: ev.title,
      location: ev.location || undefined,
      description: ev.description || undefined,
      start: ev.allDay
        ? {
            date: ev.date,
          }
        : t(ev.start, ev.startZone),
      end: ev.allDay
        ? {
            date: ev.endDate,
          }
        : t(ev.end, ev.endZone),
      ...(!ev.allDay && ev.startZone && ev.startZone !== 'UTC'
        ? {
            extendedProperties: {
              private: {
                paperCalendarZone: ev.startZone,
              },
            },
          }
        : {}),
    };
    try {
      const r = await gcall('calendars/' + encodeURIComponent(cal.id) + '/events/import', {
        method: 'POST',
        body: JSON.stringify(body),
      });
      if (!r.ok) throw await calendarError(r, 'Save event', '');
      done++;
    } catch (x) {
      failed.push(ev.title + ': ' + x.message);
    }
  }
  rt.writing = false;
  state.writeTarget = cal.id;
  persist();
  if (failed.length) {
    err(tripD, 'Saved ' + done + ' of ' + picked.length + '. Not saved: ' + failed.join('; '));
    tripButtons();
    syncWeek();
    return;
  }
  tripD.close();
  flash('Added ' + done + ' to ' + cal.name + '.');
  const first = picked.map(e => (e.allDay ? e.date : parts(e.start, e.startZone).date)).sort()[0];
  if (first) setFocus(first);
  syncWeek();
};
