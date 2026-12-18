// The event details popup and the time line shown for each event.
// The time line for an event, as the popup and the hover card show it.
import { add, hm, parts } from '../core.mjs';
import { $, button, el } from './dom.mjs';
import { openEvent } from './event-form.mjs';
import { deleteGoogle, setTaskDone } from './google.mjs';
import { render, wholeDay } from './render.mjs';
import { cityOf, dayFmt, deviceZone, format, hm2, persist, span, state } from './store.mjs';
export function whenText(e, d) {
  return whenText0(e, d) + clockNote(e);
}
// Which clock an event is shown on and why, so a wrong assumption is easy to catch.
export function clockNote(e) {
  if (e.date || e.mark || e.task) return '';
  if (e.where)
    return (
      '\nShown on ' +
      e.where.name +
      ' time, assumed because ' +
      e.where.why +
      (e.wall
        ? '. It’s your own entry, so it keeps the time you wrote, on that place’s clock.'
        : e.loc
          ? '. A call has no place of its own.'
          : '. It has no place written, so it’s shown where you’ll be.')
    );
  const c = e.z ? cityOf(e.z) : '',
    place = e.place || e.zName || c;
  if (e.arr?.z)
    return '\nLeaves on ' + (place || c) + ' time, lands on ' + (e.arr.name || cityOf(e.arr.z)) + ' time.';
  switch (e.zoneFrom) {
    case 'saved':
      return '\nShown on ' + place + ' time, the place you entered.';
    case 'google':
      return '\nShown on ' + c + ' time, the time zone set on this event in Google.';
    case 'location':
      return '\nShown on ' + place + ' time, read from the location.';
    case 'label':
      return (
        '\nTime zone guessed: ' +
        (e.loc ? 'the location didn’t say where this is' : 'no location was given') +
        ', so it’s shown on ' +
        c +
        ' time, the zone it was entered in. Add its city to the location to fix it.'
      );
    case 'organiser':
      return (
        '\nTime zone guessed: ' +
        (e.loc ? 'the location didn’t say where this is' : 'no location was given') +
        ', so it’s shown on ' +
        c +
        ' time, the time zone of ' +
        (e.by || 'the organiser') +
        ', who sent the invitation.'
      );
    case 'offset':
      return '\nShown at the time offset Google gave, with no time zone named.';
  }
  return '';
}
export function whenText0(e, d) {
  const src = e.source === 'Flat Calendar' ? 'Paper Calendar' : e.source;
  if (e.date && e.all) {
    const last = add(e.endDate || add(e.date, 1), -1);
    return (
      (last > e.date ? format(e.date, dayFmt) + ' – ' + format(last, dayFmt) : format(e.date, dayFmt)) +
      ' · All day · ' +
      src
    );
  }
  if (
    !e.floating &&
    e.z &&
    Number.isFinite(e.start) &&
    Number.isFinite(e.end) &&
    (e.arr || e.all || !wholeDay(e))
  ) {
    const az = e.arr?.z || e.z,
      s0 = parts(e.start, e.z),
      s1 = parts(e.end, az);
    return (
      format(s0.date, dayFmt) +
      ' ' +
      s0.time +
      ' ' +
      cityOf(e.z) +
      ' → ' +
      (s1.date !== s0.date ? format(s1.date, dayFmt) + ' ' : '') +
      s1.time +
      ' ' +
      cityOf(az) +
      ' · ' +
      hm2(Math.round((e.end - e.start) / 60000))
    );
  }
  if (e.floating && e.all && Number.isFinite(e.start)) {
    const z = e.zHome || deviceZone(),
      s0 = parts(e.start, z),
      s1 = parts(e.end, z);
    return (
      format(s0.date, dayFmt) +
      ' ' +
      s0.time +
      ' → ' +
      format(s1.date, dayFmt) +
      ' ' +
      s1.time +
      ' ' +
      cityOf(z)
    );
  }
  return (
    (e.all ? 'All day' : span(e.a, e.b)) +
    ' · ' +
    format(d, dayFmt) +
    (e.place || e.z ? ' · ' + (e.place || cityOf(e.z)) : '') +
    ' · ' +
    src
  );
}
// Notes as text with any https:// web addresses made into links, and a map link for events with an address.
export function linkedText(box, text) {
  box.replaceChildren();
  let last = 0;
  for (const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gi)) {
    box.append(text.slice(last, m.index));
    let ok = false;
    try {
      const u = new URL(m[0]);
      ok = u.protocol === 'https:' || u.protocol === 'http:';
    } catch {}
    if (ok) {
      const a = el('a', '', m[0]);
      a.href = m[0];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      box.append(a);
    } else box.append(m[0]);
    last = m.index + m[0].length;
  }
  box.append(text.slice(last));
}
export function detail(e, d) {
  $('#detailTitle').textContent = e.task ? e.task.title : e.title;
  {
    const box = $('#detailDesc');
    linkedText(box, e.desc || '');
    box.hidden = !e.desc;
  }
  {
    // Join links for a call: the meeting link, a phone number that dials the PIN too, and other numbers.
    const box = $('#detailJoin'),
      j = e.join || {},
      link = (href, text) => {
        // An invitation can come from anyone, so only web, phone and SIP addresses become links.
        if (!/^(https:|tel:|sip:)/i.test(String(href || ''))) return el('span', 'join-link', text);
        const l = el('a', 'join-link', text);
        l.href = href;
        if (/^https:/i.test(href)) {
          l.target = '_blank';
          l.rel = 'noopener noreferrer';
        }
        return l;
      };
    box.replaceChildren();
    const locUrl = /^https:\/\/\S+$/i.test((e.loc || '').trim()) ? e.loc.trim() : '';
    if (j.video) box.append(link(j.video, 'Join with ' + (j.name || 'Google Meet')));
    else if (locUrl) box.append(link(locUrl, 'Join the call'));
    if (j.phone) {
      const digits = j.phone.uri.replace(/^tel:/i, '').replace(/[^\d+]/g, ''),
        pin = (j.phone.pin || '').replace(/\D/g, '');
      box.append(
        link(
          'tel:' + digits + (pin ? ',,' + pin + '#' : ''),
          'Join by phone: ' + j.phone.label + (j.phone.pin ? ' · PIN ' + j.phone.pin + '#' : ''),
        ),
      );
    }
    if (j.more) box.append(link(j.more, 'More phone numbers'));
    box.hidden = !box.childElementCount;
  }
  {
    // Everyone on the invitation, with their reply, so you can see who's coming.
    const box = $('#detailPeople'),
      list = e.people || [];
    box.replaceChildren(
      ...list.map(p => {
        const li = el('li', '', p.me ? p.n + ' (you)' : p.n);
        const note = [p.o ? 'organiser' : '', p.opt ? 'optional' : '', p.r].filter(Boolean).join(' · ');
        if (note) li.append(el('span', 'people-note', ' · ' + note));
        if (p.m) li.title = p.m;
        return li;
      }),
    );
    box.hidden = !list.length;
  }
  {
    const m = $('#detailMap');
    const where = e.loc && !/https?:\/\/|zoom\.us|meet\.google|teams\.microsoft/i.test(e.loc) ? e.loc : '';
    m.hidden = !where;
    if (where) {
      m.href = 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(where);
      m.textContent = 'Map: ' + where;
    }
  }
  $('#detailTime').textContent = whenText(e, d);
  const a = $('#detailActions');
  a.replaceChildren();
  if (e.source === 'Flat Calendar') {
    a.append(
      button('Edit or save to Google', () => {
        $('#detail').close();
        openEvent(d, hm(e.a ?? 540), hm(Math.min(e.b ?? 600, 1439)), e);
      }),
      button('Delete', () => {
        state.events = state.events.filter(x => x.id !== e.id);
        if (e.replaces) state.hiddenGoogle = (state.hiddenGoogle || []).filter(x => x !== e.replaces);
        persist();
        $('#detail').close();
        render();
      }),
    );
  } else if (e.source === 'Google') {
    if (e.gid && !state.calendars.find(c => c.id === e.calendar)?.canWrite)
      a.append(
        el(
          'span',
          'sub',
          'View only: ' +
            (state.calendars.find(c => c.id === e.calendar)?.name || 'this calendar') +
            ' can’t be changed from your account.',
        ),
      );
    if (e.gid && e.locked)
      a.append(el('span', 'sub', 'Only ' + (e.by || 'the organiser') + ' can change this invitation.'));
    if (e.gid && state.calendars.find(c => c.id === e.calendar)?.canWrite) {
      if (!e.locked)
        a.append(
          button('Edit', () => {
            $('#detail').close();
            openEvent(d, hm(e.a), hm(Math.min(e.b, 1439)), e);
          }),
        );
      a.append(
        button('Delete', () => {
          $('#detail').close();
          deleteGoogle(e);
        }),
      );
    }
  }
  if (e.task) {
    a.append(
      button(
        e.done ? 'Mark not done' : 'Mark done',
        async () => {
          try {
            await setTaskDone(e, !e.done);
            $('#detail').close();
          } catch (x) {
            $('#detailTime').textContent = x.message;
          }
        },
        e.done ? '' : 'primary',
      ),
    );
    if (e.url) {
      try {
        const u = new URL(e.url);
        if (u.protocol === 'https:' && /(^|\.)google\.com$/.test(u.hostname)) {
          const l = el('a', '', 'Open in Google Tasks');
          l.href = u.href;
          l.target = '_blank';
          l.rel = 'noopener noreferrer';
          a.append(l);
        }
      } catch {}
    }
  }
  if (e.source === 'Google' && e.url) {
    try {
      const u = new URL(e.url);
      if (u.protocol === 'https:' && ['calendar.google.com', 'www.google.com'].includes(u.hostname)) {
        const l = el('a', '', 'View in Google Calendar');
        l.href = u.href;
        l.target = '_blank';
        l.rel = 'noopener noreferrer';
        a.append(l);
      }
    } catch {}
  }
  $('#detail').showModal();
}
