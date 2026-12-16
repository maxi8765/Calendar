import { airports } from './airports.mjs';
import { places } from './places.mjs';
export const dayMS = 86400000;
export const add = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * dayMS).toISOString().slice(0, 10);
export const week = d => add(d, -((new Date(d + 'T12:00Z').getUTCDay() + 6) % 7));
const fmt = new Map();
export function parts(t, z) {
  if (!fmt.has(z))
    fmt.set(
      z,
      new Intl.DateTimeFormat('en-CA', {
        timeZone: z,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    );
  const p = Object.fromEntries(
    fmt
      .get(z)
      .formatToParts(t)
      .map(x => [x.type, x.value]),
  );
  return { date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute, sec: p.second };
}
export const validZone = z => {
  try {
    parts(0, z);
    return true;
  } catch {
    return false;
  }
};
export const min = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
export const hm = m =>
  m === 1440 ? '24:00' : String((m / 60) | 0).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export function at(d, h, z) {
  const nominal = Date.parse(d + 'T' + h + ':00Z'),
    round = t => {
      const p = parts(t, z);
      return Date.parse(p.date + 'T' + p.time + ':' + p.sec + 'Z');
    };
  const offsets = new Set([nominal - dayMS, nominal, nominal + dayMS].map(t => round(t) - t));
  const hits = [...offsets]
    .map(o => nominal - o)
    .filter(t => round(t) === nominal)
    .sort((a, b) => a - b);
  if (!hits.length) throw Error('That local time does not exist on this date.');
  return hits[0];
}
export function view(ev, d, z) {
  if (ev.date)
    return d >= ev.date && d < (ev.endDate || add(ev.date, 1))
      ? { ...ev, a: ev.a ?? 0, b: ev.b ?? 1440, all: ev.a == null }
      : null;
  // A flight into another time zone is drawn as a diary would show it: from the local take-off time
  // to the local landing time. If it lands earlier on the clock than it took off, the block runs
  // from landing up to take-off and is marked reversed.
  if (ev.arr?.z && ev.z && !ev.floating && Number.isFinite(ev.start) && Number.isFinite(ev.end)) {
    const wall = (ms, zone) => {
      const p = parts(ms, zone);
      return Date.parse(p.date + 'T' + p.time + ':00Z');
    };
    const ws = wall(ev.start, ev.z),
      we = wall(ev.end, ev.arr.z),
      reversed = we < ws;
    const lo = Date.parse(d + 'T00:00:00Z'),
      hi = lo + 86400000,
      p = Math.min(ws, we),
      q = Math.max(ws, we);
    if (q <= lo || p >= hi || (q === p && (p < lo || p >= hi))) return null;
    const a = p <= lo ? 0 : (p - lo) / 60000,
      b = q >= hi ? 1440 : (q - lo) / 60000;
    return { ...ev, a, b: Math.max(a + 1, b), ...(reversed ? { reversed: true } : {}) };
  }
  if (ev.z) z = ev.z;
  if (!ev.z && ev.offsetMinutes != null) {
    const shift = ev.offsetMinutes * 60000;
    return view({ ...ev, start: ev.start + shift, end: ev.end + shift, offsetMinutes: undefined }, d, 'UTC');
  }
  const lo = at(d, '00:00', z),
    hi = at(add(d, 1), '00:00', z);
  if (ev.end <= lo || ev.start >= hi) return null;
  const a = ev.start <= lo ? 0 : min(parts(ev.start, z).time);
  const b = ev.end >= hi ? 1440 : min(parts(ev.end, z).time);
  return { ...ev, a, b: Math.max(a + 1, b) };
}
// Work out where an event takes place from its Location text. Google stamps events it creates
// from booking emails with the calendar's home zone, so the location is the only reliable clue.
// An airport code counts when it is in brackets, next to "airport", or in a short location such as "Cusco CUZ".
// Otherwise the last city name in the text wins, since addresses end with the city.
const zoneCities = {};
for (const z of Intl.supportedValuesOf?.('timeZone') || [])
  zoneCities[z.split('/').pop().replaceAll('_', ' ').toLowerCase()] = z;
export function zoneFromLocation(loc, cities = {}, out = {}) {
  if (!loc) return '';
  const words = loc.trim().split(/\s+/).length,
    airporty = /airport|aeropuerto|aeroporto|a[eé]roport|flughafen|terminal/i.test(loc);
  for (const m of loc.matchAll(/(^|[^A-Za-z])([A-Z]{3})(?=$|[^A-Za-z])/g)) {
    const code = m[2],
      z = airports[code];
    if (!z) continue;
    const bracketed = new RegExp('[(\\[]\\s*' + code + '\\s*[)\\]]').test(loc);
    if (bracketed || airporty || words <= 3) return z;
  }
  return placeFromText(loc, cities, out);
}
// Reading a place from free text (an address or venue). A country, state or province in the text
// (Canada, Nova Scotia, NS, NSW, QLD...) decides between places that share a name, and for a small town
// that isn't listed, a country with a single time zone (Peru) gives that zone. Without such a hint only
// major cities count, so ordinary words that happen to be place names ("Orange Theory gym") are ignored.
const foldT = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const regionAbbr = {
  NSW: ['new south wales', 'AU'],
  QLD: ['queensland', 'AU'],
  VIC: ['victoria', 'AU'],
  TAS: ['tasmania', 'AU'],
  ACT: ['australian capital territory', 'AU'],
  NT: ['northern territory', 'AU'],
  NS: ['nova scotia', 'CA'],
  NB: ['new brunswick', 'CA'],
  QC: ['quebec', 'CA'],
  ON: ['ontario', 'CA'],
  MB: ['manitoba', 'CA'],
  SK: ['saskatchewan', 'CA'],
  AB: ['alberta', 'CA'],
  BC: ['british columbia', 'CA'],
  NL: ['newfoundland', 'CA'],
  PE: ['prince edward island', 'CA'],
  YT: ['yukon', 'CA'],
  AL: ['alabama', 'US'],
  AK: ['alaska', 'US'],
  AZ: ['arizona', 'US'],
  AR: ['arkansas', 'US'],
  CA: ['california', 'US'],
  CO: ['colorado', 'US'],
  CT: ['connecticut', 'US'],
  DE: ['delaware', 'US'],
  FL: ['florida', 'US'],
  GA: ['georgia', 'US'],
  HI: ['hawaii', 'US'],
  ID: ['idaho', 'US'],
  IL: ['illinois', 'US'],
  IN: ['indiana', 'US'],
  IA: ['iowa', 'US'],
  KS: ['kansas', 'US'],
  KY: ['kentucky', 'US'],
  LA: ['louisiana', 'US'],
  ME: ['maine', 'US'],
  MD: ['maryland', 'US'],
  MA: ['massachusetts', 'US'],
  MI: ['michigan', 'US'],
  MN: ['minnesota', 'US'],
  MS: ['mississippi', 'US'],
  MO: ['missouri', 'US'],
  MT: ['montana', 'US'],
  NE: ['nebraska', 'US'],
  NV: ['nevada', 'US'],
  NH: ['new hampshire', 'US'],
  NJ: ['new jersey', 'US'],
  NM: ['new mexico', 'US'],
  NY: ['new york', 'US'],
  NC: ['north carolina', 'US'],
  ND: ['north dakota', 'US'],
  OH: ['ohio', 'US'],
  OK: ['oklahoma', 'US'],
  OR: ['oregon', 'US'],
  PA: ['pennsylvania', 'US'],
  RI: ['rhode island', 'US'],
  SC: ['south carolina', 'US'],
  SD: ['south dakota', 'US'],
  TN: ['tennessee', 'US'],
  TX: ['texas', 'US'],
  UT: ['utah', 'US'],
  VT: ['vermont', 'US'],
  VA: ['virginia', 'US'],
  WV: ['west virginia', 'US'],
  WI: ['wisconsin', 'US'],
  WY: ['wyoming', 'US'],
  DC: ['district of columbia', 'US'],
};
let placeIndex = null,
  countryIndex = null,
  regionIndex = null,
  countryZones = null,
  regionZones = null;
function buildIndexes() {
  placeIndex = new Map();
  countryIndex = new Map();
  regionIndex = new Set();
  countryZones = new Map();
  regionZones = new Map();
  const add = (k, v) => {
    k = foldT(k);
    if (!placeIndex.has(k)) placeIndex.set(k, []);
    placeIndex.get(k).push(v);
  };
  let dn = null;
  try {
    dn = new Intl.DisplayNames(['en'], { type: 'region' });
  } catch {}
  for (const p of places) {
    add(p.name, {
      z: p.z,
      cc: p.cc,
      region: p.region ? foldT(p.region) : '',
      major: foldT(p.z.split('/').pop().replaceAll('_', ' ')) === foldT(p.name),
    });
    if (p.region) {
      regionIndex.add(foldT(p.region));
      const rk = foldT(p.region);
      if (!regionZones.has(rk)) regionZones.set(rk, new Set());
      regionZones.get(rk).add(p.z);
    }
    if (!countryZones.has(p.cc)) countryZones.set(p.cc, new Set());
    countryZones.get(p.cc).add(p.z);
    if (!countryIndex.has(p.cc)) {
      let n = '';
      try {
        n = dn?.of(p.cc) || '';
      } catch {}
      if (n) countryIndex.set(p.cc, foldT(n));
    }
  }
  for (const [name, z] of Object.entries(zoneCities)) add(name, { z, cc: null, region: '', major: true });
  const extra = {
    usa: 'US',
    'united states of america': 'US',
    uk: 'GB',
    england: 'GB',
    scotland: 'GB',
    wales: 'GB',
    'great britain': 'GB',
    peru: 'PE',
    brasil: 'BR',
    mexico: 'MX',
    espana: 'ES',
    deutschland: 'DE',
    nz: 'NZ',
  };
  for (const [n, cc] of Object.entries(extra)) countryIndex.set(cc + '|' + n, n);
}
// out.name is set to the place name as written, when one was recognised.
export function placeFromText(loc, cities = {}, out = {}) {
  if (!loc) return '';
  if (!placeIndex) buildIndexes();
  const extraCities = new Map(Object.entries(cities).map(([k, z]) => [foldT(k), z]));
  const orig = [...loc.matchAll(/[\p{L}]+/gu)].map(m => ({ w: m[0], i: m.index }));
  const words = orig.map(o => foldT(o.w)),
    text = ' ' + words.join(' ') + ' ';
  // hints: countries, regions and capitalised state abbreviations
  const cc = new Set(),
    regions = new Set();
  for (const [k, name] of countryIndex)
    if (name.length > 2 && text.includes(' ' + name + ' ')) cc.add(k.split('|')[0]);
  for (const r of regionIndex) if (r.length > 3 && text.includes(' ' + r + ' ')) regions.add(r);
  for (const o of orig)
    if (regionAbbr[o.w] && o.w === o.w.toUpperCase()) {
      regions.add(regionAbbr[o.w][0]);
      cc.add(regionAbbr[o.w][1]);
    }
  const hinted = cc.size || regions.size;
  // place names found in the text, rightmost first, longer names first
  const found = [];
  for (let a = 0; a < words.length; a++)
    for (let n = Math.min(4, words.length - a); n >= 1; n--) {
      const name = words.slice(a, a + n).join(' ');
      if (name.length < 3) continue;
      const list = [
        ...(placeIndex.get(name) || []),
        ...(extraCities.has(name) ? [{ z: extraCities.get(name), cc: null, region: '', major: true }] : []),
      ];
      if (!list.length) continue;
      if (n === 1 && !/^\p{Lu}/u.test(orig[a].w)) continue;
      found.push({ a, n, list });
    }
  found.sort((x, y) => y.a + y.n - (x.a + x.n) || y.n - x.n);
  const pick = list => {
    const zs = [...new Set(list.map(e => e.z))];
    if (zs.length === 1) return zs[0];
    const m = [...new Set(list.filter(e => e.major).map(e => e.z))];
    return m.length === 1 ? m[0] : '';
  };
  for (const f of found) {
    if (hinted) {
      const keep = f.list.filter(e => (e.cc && cc.has(e.cc)) || (e.region && regions.has(e.region)));
      const byRegion = keep.filter(e => e.region && regions.has(e.region));
      const z = pick(byRegion.length ? byRegion : keep);
      if (z) {
        out.name = orig
          .slice(f.a, f.a + f.n)
          .map(o => o.w)
          .join(' ');
        return z;
      }
      if (!keep.length && !f.list.some(e => e.cc)) continue;
    } else {
      const z = pick(f.list.filter(e => e.major));
      if (z) {
        out.name = orig
          .slice(f.a, f.a + f.n)
          .map(o => o.w)
          .join(' ');
        return z;
      }
    }
  }
  // A region or state named in the text that has a single time zone (Galapagos, Queensland) gives that zone,
  // even for a town that isn't listed (Puerto Ayora).
  if (regions.size) {
    const zs = new Set([...regions].flatMap(r => [...(regionZones.get(r) || [])]));
    if (zs.size === 1) return [...zs][0];
  }
  if (cc.size === 1) {
    const zs = countryZones.get([...cc][0]);
    if (zs && zs.size === 1) return [...zs][0];
  }
  return '';
}
// For a flight between time zones, find the destination from the title, as you'd write
// "arrive Quito 15:45" in a diary. Titles look like "Flight to Lima (LA 2014)" or "Flight LA2382: Lima to Quito".
export function arrivalPlace(summary, cities = {}) {
  // A flight: the word "flight", a plane symbol, or a flight number at the start ("QF15: Brisbane to Los Angeles").
  if (
    !/\bflight\b|✈/i.test(summary || '') &&
    !/^\s*([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?\d{1,4}\b/.test(summary || '')
  )
    return null;
  const m = summary.match(/\bto\s+([^()\-–,:|]+?)(?:\s*[(\-–,:|]|$)/gi);
  if (!m) return null;
  const name = m[m.length - 1]
    .replace(/^to\s+/i, '')
    .replace(/[\s(\-–,:|]+$/, '')
    .replace(/\s+(T\s?[0-9A-Z]{1,2}|Terminal\s+\S+)$/i, '')
    .trim();
  // In a flight title the destination is a place name, so a smaller city (San José del Cabo) counts too.
  const z = zoneFromLocation(name, cities) || cityZone(name);
  return z ? { name, z } : null;
}
// The zone of a place name on its own: unique, or the major city of that name.
export function cityZone(name) {
  if (!placeIndex) buildIndexes();
  const list = placeIndex.get(foldT(name).replace(/\s+/g, ' ').trim()) || [];
  const zs = [...new Set(list.map(e => e.z))];
  if (zs.length === 1) return zs[0];
  const m = [...new Set(list.filter(e => e.major).map(e => e.z))];
  return m.length === 1 ? m[0] : '';
}
// Google descriptions can be plain text or simple HTML. Keep the text and its line breaks.
export function plainText(s) {
  if (!/<[a-z!/]/i.test(s)) return s.trim();
  return s
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
// How to join a call: the Google Meet link, a dial-in number with its PIN, and the page of other numbers.
export function joinInfo(e) {
  const eps = e.conferenceData?.entryPoints || [],
    https = u => (/^https:\/\//i.test(u || '') ? u : '');
  const video = https(eps.find(x => x.entryPointType === 'video')?.uri) || https(e.hangoutLink);
  const ph = eps.find(x => x.entryPointType === 'phone' && /^tel:/i.test(x.uri || ''));
  const more = https(eps.find(x => x.entryPointType === 'more')?.uri);
  const join = {};
  if (video) join.video = video;
  if (ph)
    join.phone = {
      uri: ph.uri,
      label: ph.label || ph.uri.replace(/^tel:/i, ''),
      ...(ph.pin ? { pin: ph.pin } : {}),
    };
  if (more) join.more = more;
  if (video || ph) join.name = e.conferenceData?.conferenceSolution?.name || 'Google Meet';
  return Object.keys(join).length ? { join } : {};
}
// Everyone invited, organiser first, with their reply. Meeting rooms are left out.
const REPLY = { accepted: 'going', declined: 'not going', tentative: 'maybe', needsAction: 'no reply' };
function people(e) {
  const list = (e.attendees || [])
    .filter(p => !p.resource && (p.email || p.displayName))
    .map(p => ({
      n: p.displayName || p.email,
      ...(p.displayName && p.email ? { m: p.email } : {}),
      r: REPLY[p.responseStatus] || '',
      ...(p.organizer ? { o: 1 } : {}),
      ...(p.self ? { me: 1 } : {}),
      ...(p.optional ? { opt: 1 } : {}),
    }))
    .sort((a, b) => (b.o || 0) - (a.o || 0));
  // Someone else's event with no guest list still shows who made it.
  const o = e.organizer;
  if (!list.length && o && !o.self && o.email && !/unknownorganizer@|@group\.calendar\.google\.com/i.test(o.email))
    list.push({ n: o.displayName || o.email, ...(o.displayName ? { m: o.email } : {}), r: '', o: 1 });
  // Just you on the list says nothing.
  return list.some(p => !p.me) ? { people: list } : {};
}
// The date and clock time as typed into Google: in the event's own zone stamp, or failing that the
// literal time in its timestamp.
function typedTime(st, instant, zone) {
  if (zone && validZone(zone)) return parts(instant, zone);
  const m = (st?.dateTime || '').match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  return m ? { date: m[1], time: m[2] } : null;
}
export function googleEvent(e, cal, primary, calZone = '', cities = {}) {
  // Cancelled events are gone from Google too. Declined ones still show in Google, so they show here, crossed out.
  if (e.status === 'cancelled') return null;
  const declined = !!e.attendees?.some(a => a.self && a.responseStatus === 'declined');
  const id =
    (e.iCalUID || cal + ':' + e.id) +
    '|' +
    (e.originalStartTime?.dateTime || e.originalStartTime?.date || e.start?.dateTime || e.start?.date);
  const a = {
    id,
    gid: e.id,
    title: e.summary || 'Busy',
    ...(e.location ? { loc: e.location.slice(0, 300) } : {}),
    ...(e.description ? { desc: plainText(e.description).slice(0, 2000) } : {}),
    busy: e.transparency !== 'transparent',
    source: 'Google',
    url: e.htmlLink,
    calendar: cal,
    primary,
    ...joinInfo(e),
    ...people(e),
    ...(declined ? { declined: true, busy: false } : {}),
  };
  if (e.start?.date && e.end?.date) {
    const pout = {},
      pz = zoneFromLocation(e.location, cities, pout),
      st = stayTimes(plainText(e.description || ''), e.start.date, e.end.date);
    return {
      ...a,
      date: e.start.date,
      endDate: e.end.date,
      ...(pz ? { placeZ: pz, ...(pout.name ? { zName: pout.name } : {}) } : {}),
      ...(st ? { stay: st } : {}),
    };
  }
  let start = Date.parse(e.start?.dateTime);
  // An event with no length (a reminder) or a broken end still shows, at its start.
  let end = Date.parse(e.end?.dateTime);
  if (!Number.isFinite(start)) return null;
  if (!Number.isFinite(end) || end <= start) end = start + 60000;
  // Zone order: one Paper Calendar saved; one set on purpose in Google (different from the calendar's own);
  // one read from the location; then whatever Google sent.
  const saved = e.extendedProperties?.private?.paperCalendarZone;
  // A bare UTC or GMT label is almost never where an event happens; treat it as no zone and use the calendar's.
  let given = e.start.timeZone;
  if (given && /^(UTC|GMT|Etc\/.*)$/.test(given)) given = calZone || '';
  // zoneFrom records where the clock came from, so the details can say it and a wrong guess is easy to spot.
  // Who made the event decides how far its time zone can be trusted. Your own events carry the zone you
  // chose. Gmail's own events (flights, bookings) carry the real place's zone. An invitation carries the
  // organiser's zone, which is usually just their home, so it's only a guess at where the meeting is.
  const mine = !!(e.organizer?.self || e.creator?.self || (!e.organizer && !e.creator));
  const fromGmail =
    e.eventType === 'fromGmail' || /unknownorganizer@calendar\.google\.com/i.test(e.organizer?.email || '');
  const invite = !mine && !fromGmail && !!e.organizer;
  if (invite) a.by = e.organizer.displayName || e.organizer.email || '';
  // Only the organiser can move an invitation, unless they let guests change it.
  if (invite && !e.guestsCanModify) a.locked = true;
  // A personal entry (only you, no call link): Google's zone stamp is the calendar's default or the
  // phone's zone when it was typed (people forget to change it), so the place written decides, and the
  // time typed is local to that place, as in a paper diary.
  const locText = (e.location || '').trim();
  const onlineLoc =
    /https?:\/\/|zoom\.us|teams\.microsoft|meet\.google|webex|^(zoom|teams|google meet|meet|skype|online|virtual|video call|phone|call)\b/i.test(
      locText,
    );
  const others = (e.attendees || []).some(x => !x.self && !x.resource);
  const link = !!e.hangoutLink || !!e.conferenceData?.entryPoints?.length || onlineLoc;
  // Typed by you, not imported: Google names you as creator or organiser, and it isn't a flight
  // (airline times come with the right moment, whatever zone they're stamped with).
  const typedByYou = !!(e.creator?.self || e.organizer?.self) && !/\bflight\b/i.test(e.summary || '') && !arrivalPlace(e.summary, cities);
  const personal = typedByYou && !fromGmail && !others && !link && !saved;
  let zone = saved && validZone(saved) ? saved : '';
  if (zone) a.zoneFrom = 'saved';
  if (!zone && given && validZone(given) && calZone && given !== calZone && !invite && !personal) {
    zone = given;
    a.zoneFrom = 'google';
  }
  if (!zone) {
    const out = {},
      fromLoc = zoneFromLocation(e.location, cities, out);
    if (fromLoc && validZone(fromLoc)) {
      zone = fromLoc;
      a.zoneFrom = 'location';
      if (out.name) a.zName = out.name;
    }
  }
  if (personal && a.zoneFrom === 'location') {
    const typed = typedTime(e.start, start, given);
    if (typed) {
      const len = end - start;
      start = at(typed.date, typed.time, zone);
      end = start + len;
    }
  }
  // Only Google's own label is left: the app couldn't confirm the place, so the time is marked as a guess.
  let guess = false;
  if (!zone && given && validZone(given)) {
    zone = given;
    guess = true;
    a.zoneFrom = invite ? 'organiser' : 'label';
  }
  // A call or an event with no place happens wherever you'll be when it starts, so the app shows it
  // on the clock of that place, worked out from the events around it.
  const loc = (e.location || '').trim();
  const online =
    /https?:\/\/|zoom\.us|teams\.microsoft|meet\.google|webex|^(zoom|teams|google meet|meet|skype|online|virtual|video call|phone|call)\b/i.test(
      loc,
    );
  // A place the app can read means you'll be there, even if Google added a Meet link on its own.
  const placeKnown = !!loc && !online && !!zoneFromLocation(e.location, cities);
  // A personal entry (only you, no call link) left on your calendar's own zone is written the way a
  // paper diary is: the clock time you typed is local to wherever you'll be. Its place, if any, can't be
  // read, so it goes where you'll be too, keeping the time you wrote.
  const floating =
    !saved &&
    !placeKnown &&
    (!!e.hangoutLink ||
      !!e.conferenceData?.entryPoints?.length ||
      !loc ||
      personal ||
      /https?:\/\/|zoom\.us|teams\.microsoft|meet\.google|webex|^(zoom|teams|google meet|meet|skype|online|virtual|video call|phone|call)\b/i.test(
        loc,
      ));
  if (floating) a.floating = true;
  // A call you set up yourself with a time zone chosen on purpose (not your calendar's own) tells us
  // where you'll be, so it goes on that clock. Invitations carry the organiser's zone, so they don't count.
  const raw = e.start.timeZone;
  if (
    floating &&
    mine &&
    !personal &&
    raw &&
    validZone(raw) &&
    !/^(UTC|GMT|Etc\/.*)$/.test(raw) &&
    calZone &&
    raw !== calZone
  )
    a.callZ = raw;
  if (floating && personal) a.wall = true;
  if (guess && !floating) a.zoneGuess = true;
  if (zone) {
    // Arrival zone: the event's own end zone if Google has one, otherwise the destination in a flight title.
    let arr = null;
    // A personal entry's end zone is the same stamp as its start (often just the phone's), not a destination.
    if (!floating && !personal) {
      const ez = e.end?.timeZone,
        fromTitle = arrivalPlace(e.summary, cities);
      if (ez && validZone(ez) && ez !== zone && ez !== calZone && !/^(UTC|GMT|Etc\/.*)$/.test(ez))
        arr = { name: fromTitle?.name || ez.split('/').pop().replaceAll('_', ' '), z: ez };
      else arr = fromTitle;
    }
    return { ...a, start, end, z: zone, ...(arr && arr.z !== zone ? { arr } : {}) };
  }
  a.zoneFrom = 'offset';
  const offset = e.start.dateTime.match(/([+-])(\d{2}):(\d{2})$/);
  const offsetMinutes = offset
    ? (offset[1] === '-' ? -1 : 1) * (Number(offset[2]) * 60 + Number(offset[3]))
    : 0;
  return { ...a, start, end, offsetMinutes, ...(floating ? {} : { zoneGuess: true }) };
}
const isDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
// A new Google event. All-day events use dates; timed ones keep the start place's zone,
// and the arrival place's zone for the end when it ends somewhere else (a flight).
export function googlePayload({ title, start, end, z, endZ, allDay, date, endDate }, id) {
  if (!/^[0-9a-v]{5,1024}$/.test(id) || !title.trim()) throw Error('Check the title, date and local time.');
  if (allDay) {
    if (!isDate(date) || !isDate(endDate) || endDate <= date) throw Error('Check the dates.');
    return { id, summary: title, start: { date }, end: { date: endDate } };
  }
  const ez = endZ || z;
  if (!validZone(z) || !validZone(ez) || !Number.isFinite(start) || !Number.isFinite(end) || end <= start)
    throw Error('Check the title, date and local time.');
  return {
    id,
    summary: title,
    extendedProperties: { private: { paperCalendarZone: z } },
    start: { dateTime: new Date(start).toISOString(), timeZone: z },
    end: { dateTime: new Date(end).toISOString(), timeZone: ez },
  };
}
export function confirmedGoogleEvent(e, p) {
  const same = (x, y) => (y?.date ? x?.date === y.date : Date.parse(x?.dateTime) === Date.parse(y?.dateTime));
  return (
    e?.status !== 'cancelled' &&
    e?.id === p.id &&
    e.summary === p.summary &&
    same(e.start, p.start) &&
    same(e.end, p.end)
  );
}
// On a retry, look up the exact ID before writing anything. A lost response may have followed a successful save.
export async function calendarError(response, operation, advice = '') {
  const codes = [];
  try {
    const { error } = await response.json();
    const reasons = [...(error.details || []), ...(error.errors || [])].map(item => item?.reason);
    for (const code of [...reasons, error.status]) {
      if (typeof code === 'string' && /^[A-Za-z][A-Za-z_0-9]{0,63}$/.test(code) && !codes.includes(code))
        codes.push(code);
    }
  } catch {
    /* Some responses have no JSON error body. */
  }
  const detail =
    operation + ' failed (HTTP ' + response.status + (codes.length ? ', ' + codes.join(', ') : '') + ').';
  console.warn('[Paper Calendar]', detail);
  return Error([detail, advice].filter(Boolean).join(' '));
}

export async function saveGoogleEvent({ request, path, payload, retry }) {
  const lookup = () => request(path + '/' + payload.id, { method: 'GET' });
  const accept = async r => {
    const data = await r.json();
    if (!confirmedGoogleEvent(data, payload))
      throw Error('Google returned an event that did not match this save. Check Google before retrying.');
    return data;
  };
  if (retry) {
    const r = await lookup();
    if (r.ok) return accept(r);
    if (r.status !== 404)
      throw await calendarError(r, 'Check earlier save', 'Reconnect and retry without changing the event.');
  }
  const r = await request(path, { method: 'POST', body: JSON.stringify(payload) });
  if (r.ok) return accept(r);
  if (r.status === 409) {
    const existing = await lookup();
    if (existing.ok) return accept(existing);
    throw await calendarError(existing, 'Check existing event', 'Retry the same event.');
  }
  if (r.status === 401 || r.status === 403)
    throw await calendarError(r, 'Save event', 'Reconnect with write access and retry.');
  throw await calendarError(
    r,
    'Save event',
    'Google did not confirm the save. Retry the same event to check before creating another copy.',
  );
}

// Body for changing an existing Google event. The event keeps the time zone of the place it happens.
export function googlePatch({ title, start, end, z, endZ, allDay, date, endDate }) {
  if (!title.trim()) throw Error('Enter an event title.');
  if (allDay) {
    if (!isDate(date) || !isDate(endDate) || endDate <= date) throw Error('Check the dates.');
    return {
      summary: title,
      start: { date, dateTime: null, timeZone: null },
      end: { date: endDate, dateTime: null, timeZone: null },
    };
  }
  const ez = endZ || z;
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    end <= start ||
    (z && !validZone(z)) ||
    (ez && !validZone(ez))
  )
    throw Error('Check the title, date and local time.');
  const t = (x, zone) => ({
    dateTime: new Date(x).toISOString(),
    date: null,
    ...(zone ? { timeZone: zone } : {}),
  });
  return {
    summary: title,
    start: t(start, z),
    end: t(end, ez),
    ...(z ? { extendedProperties: { private: { paperCalendarZone: z } } } : {}),
  };
}
// New start and end after dragging an event from (d0,a0,b0) to (d1,a1,b1), in minutes of that day's clock at the event's place.
export function movedTimes(ev, d0, a0, b0, d1, a1, b1) {
  if (ev.z) {
    const t = (d, m) => (m >= 1440 ? at(add(d, 1), '00:00', ev.z) : at(d, hm(m), ev.z));
    return { start: t(d1, a1), end: t(d1, b1) };
  }
  const days = (Date.parse(d1 + 'T12:00Z') - Date.parse(d0 + 'T12:00Z')) / dayMS;
  return { start: ev.start + (days * 1440 + a1 - a0) * 60000, end: ev.end + (days * 1440 + b1 - b0) * 60000 };
}

// Read an .ics file (for example one an AI chat made from a travel itinerary).
// Returns events with exact start and end instants, the zone each end is written in, and the text fields.
export function parseICS(text) {
  const lines = String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/\n[ \t]/g, '')
    .split('\n');
  const unescape = v => v.replace(/\\n/gi, '\n').replace(/\\([,;\\])/g, '$1');
  const out = [];
  let cur = null;
  for (const line of lines) {
    if (/^BEGIN:VEVENT$/i.test(line.trim())) {
      cur = {};
      continue;
    }
    if (/^END:VEVENT$/i.test(line.trim())) {
      if (cur) out.push(cur);
      cur = null;
      continue;
    }
    if (!cur) continue;
    const i = line.indexOf(':');
    if (i < 1) continue;
    const head = line.slice(0, i),
      value = line.slice(i + 1).trim();
    const [name, ...params] = head.split(';');
    const key = name.toUpperCase();
    const p = {};
    for (const x of params) {
      const j = x.indexOf('=');
      if (j > 0) p[x.slice(0, j).toUpperCase()] = x.slice(j + 1).replace(/^"|"$/g, '');
    }
    if (key === 'DTSTART' || key === 'DTEND')
      cur[key] = { value, tzid: p.TZID, date: p.VALUE === 'DATE' || /^\d{8}$/.test(value) };
    else if (['SUMMARY', 'LOCATION', 'DESCRIPTION', 'UID', 'STATUS', 'URL'].includes(key))
      cur[key] = unescape(value);
  }
  const time = (d, fallbackZone) => {
    const m = d.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/);
    if (!m) throw Error('Unreadable date ' + d.value);
    const date = `${m[1]}-${m[2]}-${m[3]}`;
    if (d.date || !m[4]) return { date };
    const hhmm = `${m[4]}:${m[5]}`;
    if (m[7]) return { ms: Date.parse(`${date}T${hhmm}:${m[6] || '00'}Z`), zone: 'UTC' };
    const zone = d.tzid && validZone(d.tzid) ? d.tzid : fallbackZone;
    if (!zone) return { ms: NaN, zone: '', floating: true };
    return { ms: at(date, hhmm, zone), zone };
  };
  return out
    .filter(e => e.DTSTART && (e.STATUS || '').toUpperCase() !== 'CANCELLED')
    .map(e => {
      const fromLoc = zoneFromLocation(e.LOCATION || '');
      const s = time(e.DTSTART, fromLoc),
        en = e.DTEND ? time(e.DTEND, s.zone || fromLoc) : null;
      // A URL line (such as a hotel's website) goes into the notes so it shows up and stays with the event in Google.
      const url = /^https?:\/\//i.test(e.URL || '') ? e.URL : '',
        desc = e.DESCRIPTION || '';
      const base = {
        uid: e.UID || '',
        title: e.SUMMARY || 'Untitled',
        location: e.LOCATION || '',
        description: url && !desc.includes(url) ? (desc ? desc + '\n' : '') + url : desc,
      };
      if (s.date) {
        const end = en?.date || add(s.date, 1);
        return { ...base, allDay: true, date: s.date, endDate: end > s.date ? end : add(s.date, 1) };
      }
      const end = en && Number.isFinite(en.ms) ? en : { ms: s.ms + 3600000, zone: s.zone };
      return {
        ...base,
        allDay: false,
        start: s.ms,
        end: end.ms,
        startZone: s.zone,
        endZone: end.zone,
        guessedZone: !e.DTSTART.tzid && !/Z$/.test(e.DTSTART.value),
      };
    });
}

// Find the place someone typed. Accepts "Sydney", "Sydney, Australia", "Sydney, Nova Scotia, Canada" or a time zone.
// A bare name that several places share goes to the major city whose time zone is named after it
// (Sydney to Australia/Sydney); if none is, the person is asked to choose.
const fold = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
export function findPlace(input, places, countryName = c => c) {
  const s = input.trim();
  if (!s) throw Error('Enter a place.');
  if (validZone(s) && s.includes('/')) return { label: s, z: s };
  const [head, ...rest] = s
    .split(',')
    .map(x => x.trim())
    .filter(Boolean);
  const name = fold(head),
    hints = rest.map(fold);
  let found = places.filter(p => fold(p.name) === name);
  if (hints.length)
    found = found.filter(p =>
      hints.every(
        h => fold(countryName(p.cc)).startsWith(h) || fold(p.cc) === h || fold(p.region).startsWith(h),
      ),
    );
  const label = p => {
    const dup = places.filter(q => fold(q.name) === fold(p.name)).length > 1;
    return [p.name, dup && p.region && fold(p.region) !== fold(p.name) ? p.region : '', countryName(p.cc)]
      .filter(Boolean)
      .join(', ');
  };
  const zonesFound = [...new Set(found.map(p => p.z))];
  if (zonesFound.length === 1) return { label: label(found[0]), z: found[0].z };
  if (zonesFound.length > 1) {
    const major = found.filter(p => fold(p.z.split('/').pop().replaceAll('_', ' ')) === name);
    if (!hints.length && new Set(major.map(p => p.z)).size === 1)
      return {
        label: label(major[0]),
        z: major[0].z,
        others: found.filter(p => p.z !== major[0].z).map(label),
      };
    throw Error(
      'There’s more than one ' + head + '. Choose one: ' + found.slice(0, 4).map(label).join('; ') + '.',
    );
  }
  throw Error('Couldn’t find ' + s + '. Try the city and country, for example "Sydney, Australia".');
}
export function placeLabels(places, countryName = c => c) {
  const count = {};
  for (const p of places) {
    const k = fold(p.name);
    count[k] = (count[k] || 0) + 1;
  }
  return places.map(p =>
    [
      p.name,
      count[fold(p.name)] > 1 && p.region && fold(p.region) !== fold(p.name) ? p.region : '',
      countryName(p.cc),
    ]
      .filter(Boolean)
      .join(', '),
  );
}

// Check-in and check-out times written in a stay's notes ("Check-in: Feb 12, 2027 3:00pm", "Check out 10am").
// Times are the hotel's local clock. A missing date means the first day for check-in and the last day for check-out.
const MONTHS = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
};
// Words for the start and end of a stay, a car hire or a cruise, in English, Spanish, Portuguese and French.
const STAY_WORDS = {
  stay: {
    in: 'check[\\s-]?in|entrada|ingreso|enregistrement|arriv[ée]e',
    out: 'check[\\s-]?out|salida|sa[íi]da|d[ée]part',
    labels: ['Check-in', 'Check-out'],
  },
  car: {
    in: 'pick[\\s-]?up|collection|recogida|retiro|retirada|prise en charge',
    out: 'drop[\\s-]?off|devoluci[óo]n|devolu[çc][ãa]o|restitution',
    labels: ['Pick-up', 'Drop-off'],
  },
  cruise: {
    in: 'embark(?:ation)?|embarque|embarquement',
    out: 'disembark(?:ation)?|desembarque|d[ée]barquement',
    labels: ['Embark', 'Disembark'],
  },
};
export const stayLabels = kind => (STAY_WORDS[kind] || STAY_WORDS.stay).labels;
// What kind of booking a title or note describes, for events that run a day or more.
export function stayKind(title, text = '') {
  const t = (title || '') + ' ' + (text || '');
  if (
    /\b(car (hire|rental)|rental car|hire car|hertz|avis|europcar|sixt|budget rent|enterprise rent|thrifty|alamo)\b/i.test(
      t,
    )
  )
    return 'car';
  if (/\b(cruise|crucero|croisi[èe]re|embark)/i.test(t)) return 'cruise';
  if (
    /\b(stay at|hotel|airbnb|resort|lodge|hostel|motel|inn|villa|apartment|accommodation|alojamiento|h[óo]tel|pousada|hostal|check[\s-]?in)\b/i.test(
      t,
    )
  )
    return 'stay';
  return null;
}
export function stayTimes(text, first, endDate) {
  const kind = stayKind('', text) === 'car' ? 'car' : stayKind('', text) === 'cruise' ? 'cruise' : 'stay',
    words = STAY_WORDS[kind];
  if (!new RegExp('(' + words.in + '|' + words.out + ')', 'i').test(text || '')) return null;
  const year = Number(first.slice(0, 4));
  const dateOf = t => {
    // whichever comes first in the text: "Feb 12, 2027" or "12 Feb 2027"
    const mf = [...t.matchAll(/\b([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b,?\s*(\d{4})?/g)].find(
      x => MONTHS[x[1].slice(0, 3).toLowerCase()],
    );
    const df = [...t.matchAll(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([A-Za-z]{3,9})\.?,?\s*(\d{4})?/g)].find(
      x => MONTHS[x[2].slice(0, 3).toLowerCase()],
    );
    let m = null,
      mo,
      da,
      y;
    if (mf && (!df || mf.index < df.index)) {
      m = mf;
      mo = MONTHS[mf[1].slice(0, 3).toLowerCase()];
      da = +mf[2];
      y = mf[3] ? +mf[3] : year;
    } else if (df) {
      m = df;
      da = +df[1];
      mo = MONTHS[df[2].slice(0, 3).toLowerCase()];
      y = df[3] ? +df[3] : year;
    }
    let out = '';
    if (mo) {
      if (!m[3] && mo < Number(first.slice(5, 7)) - 6) y++;
      out = `${y}-${String(mo).padStart(2, '0')}-${String(da).padStart(2, '0')}`;
    }
    // Also an ISO date ("2026-12-15") or a weekday ("Tuesday"), whichever comes first in the text.
    // A weekday is the first such day from the stay's first day to the day after its last.
    const iso = t.match(/\b(20\d\d)-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])\b/);
    const wd = t.match(/\b(mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\b\.?/i);
    const cands = [];
    if (out) cands.push([m.index, out]);
    if (iso) cands.push([iso.index, iso[0]]);
    if (wd) {
      const want = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'].indexOf(wd[1].slice(0, 3).toLowerCase());
      for (let d = first; d <= endDate; d = add(d, 1))
        if (new Date(d + 'T12:00:00Z').getUTCDay() === want) {
          cands.push([wd.index, d]);
          break;
        }
    }
    cands.sort((x, y) => x[0] - y[0]);
    return cands.length ? cands[0][1] : '';
  };
  const timeOf = t => {
    const m = t.match(/\b(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)|\b([01]?\d|2[0-3]):([0-5]\d)\b/i);
    if (!m) return '';
    let h, mi;
    if (m[3]) {
      h = (+m[1] % 12) + (/^p/i.test(m[3]) ? 12 : 0);
      mi = +(m[2] || 0);
    } else {
      h = +m[4];
      mi = +m[5];
    }
    return h < 24 && mi < 60 ? String(h).padStart(2, '0') + ':' + String(mi).padStart(2, '0') : '';
  };
  const grab = which => {
    const m = text.match(new RegExp('(?:' + words[which] + ')\\b[^\\n]{0,60}', 'i'));
    if (!m) return null;
    // Read only this clause: stop at the end of the sentence or at the other word ("Check-in 15:00.
    // 15 Dec: check out by 10:30" gives check-in no date, so it isn't put on the check-out day).
    const other = which === 'in' ? words.out : words.in;
    const clause = t => t.split(new RegExp('\\.\\s+(?=[A-Z0-9])|;|(?=' + other + ')', 'i'))[0];
    const seg = clause(m[0].replace(new RegExp('^(?:' + words[which] + ')\\b[:\\s]*', 'i'), '')),
      time = timeOf(seg);
    if (!time) return null;
    // The date may come after the word ("Check-out: Dec 15 10am") or before it in the same sentence ("15 Dec: check out by 10:30").
    const lineStart = text.lastIndexOf('\n', m.index) + 1,
      before = text
        .slice(lineStart, m.index)
        .split(/\.\s+(?=[A-Z0-9])|;/)
        .pop();
    // A hotel stay entered as all-day covers the nights, so its check-out is the morning after the last day shown.
    const date =
      dateOf(seg) || dateOf(before) || (which === 'in' ? first : kind === 'stay' ? endDate : add(endDate, -1));
    return { date, time };
  };
  const ci = grab('in'),
    co = grab('out');
  return ci || co ? { kind, ...(ci ? { in: ci } : {}), ...(co ? { out: co } : {}) } : null;
}
