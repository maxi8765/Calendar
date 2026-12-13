// First-open tips: four short pointers at the real controls, one at a time. Shown once per device;
// Help has "Show tips again".
import { rt } from './store.mjs';

const KEY = 'pc-tips-done';
const touch = matchMedia('(pointer: coarse)').matches;
const visible = el => el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden';
const first = (...sels) => sels.map(s => document.querySelector(s)).find(visible);

function steps() {
  const list = [
    {
      target: () => first('.dayhead .date-number', '#viewToggle', '#calendarView'),
      text: touch
        ? 'Tap a date to see that day. The second button at the top left switches between day and week.'
        : 'Click a date to see that day, or choose Day or Week at the top. Keys: D and W.',
    },
    {
      target: () => first('#days'),
      text: touch
        ? 'Swipe left or right for the next or previous week. Pinch to zoom the hours.'
        : 'Use the arrows, or J and K, to move between weeks. Ctrl and scroll to zoom the hours.',
    },
    {
      target: () => first('.time-column .row:not(.mark)', '#days'),
      text: 'Tap any event for its details, where its time comes from, and its video call link.',
    },
  ];
  if (!rt.session.connected)
    list.push({ target: () => first('#syncOpen'), text: 'Connect Google here to see your calendars.' });
  return list;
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
