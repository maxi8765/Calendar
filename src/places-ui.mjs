// Places typed into the event form: the list of cities, place suggestions, and choosing between places that share a name.
import { findPlace, placeLabels, validZone } from '../core.mjs';
import { $, el } from './dom.mjs';
import { ef } from './event-form.mjs';
export const cities = {
  Brisbane: 'Australia/Brisbane',
  Melbourne: 'Australia/Melbourne',
  Sydney: 'Australia/Sydney',
  Lima: 'America/Lima',
  Cusco: 'America/Lima',
  Santiago: 'America/Santiago',
  Quito: 'America/Guayaquil',
  Guayaquil: 'America/Guayaquil',
  Galápagos: 'Pacific/Galapagos',
  Auckland: 'Pacific/Auckland',
  Singapore: 'Asia/Singapore',
  Tokyo: 'Asia/Tokyo',
  'Hong Kong': 'Asia/Hong_Kong',
  Dubai: 'Asia/Dubai',
  London: 'Europe/London',
  Paris: 'Europe/Paris',
  'New York': 'America/New_York',
  'Los Angeles': 'America/Los_Angeles',
  Chicago: 'America/Chicago',
};
Object.keys(cities).forEach(x => {
  const o = el('option');
  o.value = x;
  $('#zones').append(o);
});
for (const x of Intl.supportedValuesOf?.('timeZone') || []) {
  const o = el('option');
  o.value = x;
  $('#zones').append(o);
}
// Places: the full list (about 7,000 cities with country and zone) loads when the event form first opens.
export let placeList = null;
export const regionNames = (() => {
  try {
    return new Intl.DisplayNames(['en'], {
      type: 'region',
    });
  } catch {
    return null;
  }
})();
export const countryName = cc => {
  try {
    return regionNames?.of(cc) || cc;
  } catch {
    return cc;
  }
};
export async function loadPlaces() {
  if (placeList) return;
  try {
    const m = await import('../places.mjs');
    placeList = m.places;
    const dl = $('#zones'),
      seen = new Set([...dl.options].map(o => o.value)),
      frag = document.createDocumentFragment();
    for (const label of placeLabels(placeList, countryName)) {
      if (seen.has(label)) continue;
      seen.add(label);
      const o = document.createElement('option');
      o.value = label;
      frag.append(o);
    }
    dl.prepend(frag);
  } catch {}
}
export const place = s => {
  s = s.trim();
  if (placeList) {
    try {
      const r = findPlace(s, placeList, countryName);
      return {
        name: r.label,
        z: r.z,
        others: r.others,
      };
    } catch (x) {
      if (!/^Couldn’t find/.test(x.message)) throw x;
    }
  }
  const k = Object.keys(cities).find(k => k.toLowerCase() === s.toLowerCase());
  if (k)
    return {
      name: k,
      z: cities[k],
    };
  if (s && validZone(s))
    return {
      name: s.split('/').pop().replaceAll('_', ' '),
      z: s,
    };
  throw Error('Couldn’t find ' + s + '. Try the city and country, for example "Sydney, Australia".');
};
// Under each place box, say which place and time zone the app has understood, and any others with that name.
export function placeNote(input) {
  const note = ef.querySelector('.place-note[data-for="' + input.name + '"]');
  if (!note) return;
  const v = input.value.trim();
  if (!v) {
    note.textContent = '';
    return;
  }
  try {
    const p = place(v),
      t =
        new Intl.DateTimeFormat('en-AU', {
          timeZone: p.z,
          timeZoneName: 'short',
        })
          .formatToParts(new Date())
          .find(x => x.type === 'timeZoneName')?.value || p.z;
    note.textContent =
      p.name +
      ' · ' +
      t +
      (p.others?.length ? ' · Not this one? Also ' + p.others.slice(0, 2).join('; ') : '');
    note.classList.remove('bad');
  } catch (x) {
    note.textContent = x.message;
    note.classList.add('bad');
  }
}
// Place suggestions under the box as you type (the browser's own list is unreliable on phones).
export let placeChoices = null;
export function placeOptions() {
  if (placeChoices || !placeList) return placeChoices;
  const labels = placeLabels(placeList, countryName),
    fold = x => x.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  placeChoices = placeList.map((p, i) => ({
    label: labels[i],
    key: fold(labels[i]),
    name: fold(p.name),
    major: fold(p.z.split('/').pop().replaceAll('_', ' ')) === fold(p.name),
  }));
  // the app's own place names (Galápagos, Cusco...) too, unless already listed
  const have = new Set(placeChoices.map(c => c.name));
  for (const k of Object.keys(cities)) {
    const n = fold(k);
    if (!have.has(n))
      placeChoices.push({
        label: k,
        key: n,
        name: n,
        major: true,
      });
  }
  return placeChoices;
}
export function attachSuggest(input) {
  const box = el('div', 'suggest');
  box.hidden = true;
  box.setAttribute('role', 'listbox');
  input.after(box);
  input.setAttribute('autocomplete', 'off');
  input.setAttribute('aria-autocomplete', 'list');
  let items = [],
    active = -1;
  const close = () => {
    box.hidden = true;
    active = -1;
  };
  const choose = label => {
    input.value = label;
    close();
    input.dispatchEvent(new Event('input'));
    input.dispatchEvent(new Event('change'));
  };
  const show = () => {
    const all = placeOptions(),
      q = input.value.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
    if (!all || q.length < 2) {
      close();
      return;
    }
    const starts = [],
      within = [];
    for (const c of all) {
      if (c.key === q) {
        continue;
      }
      if (c.name.startsWith(q) || c.key.startsWith(q)) starts.push(c);
      else if (c.key.includes(' ' + q) || c.key.includes(', ' + q)) within.push(c);
    }
    const rank = (a, b) =>
      (a.name === q ? 0 : 1) - (b.name === q ? 0 : 1) ||
      b.major - a.major ||
      a.name.length - b.name.length ||
      a.label.localeCompare(b.label);
    items = [...starts.sort(rank), ...within.sort(rank)].slice(0, 6);
    box.replaceChildren(
      ...items.map((c, i) => {
        const o = el('div', 'opt' + (i === active ? ' on' : ''), c.label);
        o.setAttribute('role', 'option');
        o.addEventListener('pointerdown', ev => {
          ev.preventDefault();
          choose(c.label);
        });
        return o;
      }),
    );
    box.hidden = !items.length;
  };
  input.addEventListener('input', ev => {
    if (ev.isTrusted !== false) active = -1;
    show();
  });
  input.addEventListener('focus', () => {
    loadPlaces().then(show);
  });
  input.addEventListener('blur', () => setTimeout(close, 120));
  input.addEventListener('keydown', ev => {
    if (box.hidden) return;
    if (ev.key === 'ArrowDown' || ev.key === 'ArrowUp') {
      ev.preventDefault();
      active = (active + (ev.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      [...box.children].forEach((o, i) => o.classList.toggle('on', i === active));
    } else if (ev.key === 'Enter' && active >= 0) {
      ev.preventDefault();
      choose(items[active].label);
    } else if (ev.key === 'Escape') {
      ev.preventDefault();
      ev.stopPropagation();
      close();
    }
  });
}
