// First-open tips: one short pointer at each control on screen, one at a time. Shown once per device;
// Help has "Show tips again".
import { rt } from './store.mjs';

const KEY = 'pc-tips-done';
const touch = matchMedia('(pointer: coarse)').matches;
const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
const first = (...sels) => sels.map(s => document.querySelector(s)).find(visible);

function steps() {
  const k = (phone, computer) => (touch ? phone : computer);
  const all = [
    { target: () => first('#today'), text: 'Today. Takes you back to today; the number is today’s date.' },
    {
      target: () => first('#viewToggle', '#calendarView'),
      text: k(
        'Switches between day and week. You can also tap a date at the top of the week.',
        'Choose Day or Week. You can also click a date at the top of the week, or press D or W.',
      ),
    },
    {
      target: () => first('#prev'),
      text: k('Back a week, or a day in day view. You can also swipe right.', 'Back a week, or a day in day view. Key: K.'),
    },
    {
      target: () => first('#next'),
      text: k('Forward a week, or a day in day view. You can also swipe left.', 'Forward a week, or a day in day view. Key: J.'),
    },
    {
      target: () => first('#searchOpen'),
      text: 'Search your events by title, place, notes or people. Tap a result to jump to its day.',
    },
    {
      target: () => first('#syncOpen'),
      text: rt.session.connected
        ? 'Google: choose which calendars show, sync now, add a travel itinerary, or sign out of this device.'
        : 'Connect Google here to see your calendars.',
    },
    {
      target: () => first('#newEvent', '#eventOpen'),
      text: 'Add an event. It saves to your Google Calendar with the time zone of its place.',
    },
    { target: () => first('#mini'), text: 'Pick any date to jump to it.' },
    {
      target: () => first('#days'),
      text: k(
        'Each day shows which clock it’s on under the date. Pinch to zoom the hours.',
        'Each day shows which clock it’s on under the date. Ctrl and scroll to zoom the hours.',
      ),
    },
    {
      target: () => first('.time-column .row:not(.mark)'),
      text: k(
        'Tap an event for its details, where its time comes from, and its video call link.',
        'Click an event for its details, where its time comes from, and its video call link. Drag it to move it.',
      ),
    },
    { target: () => first('#helpOpen'), text: 'Help: these tips again, how the app works, and privacy.' },
  ];
  return all.filter(x => x.target());
}

let layer = null;
function close(done = true) {
  layer?.remove();
  layer = null;
  removeEventListener('resize', place);
  if (done)
    try {
      localStorage.setItem(KEY, '1');
    } catch {}
}
let current = null;
function place() {
  if (!layer || !current) return;
  const t = current.target(),
    ring = layer.querySelector('.tip-ring'),
    box = layer.querySelector('.tip-box');
  if (!t) return;
  const r = t.getBoundingClientRect(),
    pad = 6,
    vw = innerWidth,
    vh = innerHeight;
  const top = Math.max(4, r.top - pad),
    left = Math.max(4, r.left - pad),
    h = Math.min(r.height + pad * 2, vh - top - 4),
    w = Math.min(r.width + pad * 2, vw - left - 4);
  Object.assign(ring.style, { top: top + 'px', left: left + 'px', width: w + 'px', height: h + 'px' });
  const bw = Math.min(320, vw - 24);
  box.style.width = bw + 'px';
  box.style.left = Math.max(12, Math.min(vw - bw - 12, r.left + r.width / 2 - bw / 2)) + 'px';
  const below = top + h + 12,
    bh = box.offsetHeight;
  box.style.top = (below + bh < vh - 8 ? below : Math.max(8, top - bh - 12)) + 'px';
  // A target taller than the screen (the whole grid): put the tip in the middle of it.
  if (h > vh * 0.6) box.style.top = Math.max(8, vh / 2 - bh / 2) + 'px';
}

export function startTips() {
  close(false);
  const list = steps();
  let i = 0;
  layer = document.createElement('div');
  layer.className = 'tips';
  layer.innerHTML =
    '<div class="tip-ring"></div><div class="tip-box" role="dialog" aria-live="polite"><p></p><div class="tip-actions"><span class="tip-count"></span><button type="button" class="tip-skip">Skip</button><button type="button" class="tip-next primary"></button></div></div>';
  document.body.append(layer);
  const show = () => {
    current = list[i];
    layer.querySelector('p').textContent = current.text;
    layer.querySelector('.tip-count').textContent = i + 1 + ' of ' + list.length;
    layer.querySelector('.tip-next').textContent = i === list.length - 1 ? 'Done' : 'Next';
    current.target()?.scrollIntoView?.({ block: 'nearest' });
    place();
  };
  layer.querySelector('.tip-skip').onclick = () => close();
  layer.querySelector('.tip-next').onclick = () => {
    if (++i >= list.length) close();
    else show();
  };
  addEventListener('resize', place);
  show();
}

// Once per device, after the calendar has drawn and nothing else is open.
export function maybeStartTips() {
  let done = false;
  try {
    done = localStorage.getItem(KEY) === '1';
  } catch {}
  if (done) return;
  setTimeout(() => {
    if (!document.querySelector('dialog[open]')) startTips();
  }, 1200);
}
