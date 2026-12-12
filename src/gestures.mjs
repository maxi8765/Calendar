// Dragging events, swiping between days or weeks, and pinch or ctrl-scroll zoom.
// Dragging: drag on empty space to create, drag an event to move it, drag its bottom edge to resize.
// With touch, hold still for a moment first so normal scrolling still works.
import { add, hm, movedTimes } from '../core.mjs';
import { $, el, flash } from './dom.mjs';
import { openEvent } from './event-form.mjs';
import { updateGoogle } from './google.mjs';
import { fitBlocks, periodLength, render, setFocus } from './render.mjs';
import { persist, rt, state } from './store.mjs';
export const SNAP = 15;
export let drag = null,
  suppressClick = false;
export const minAt = (col, y) => {
  const r = col.getBoundingClientRect();
  return Math.max(0, Math.min(1440, Math.round((((y - r.top) / r.height) * 1440) / SNAP) * SNAP));
};
export const colAt = x =>
  [...document.querySelectorAll('.time-column')].find(c => {
    const r = c.getBoundingClientRect();
    return x >= r.left && x < r.right;
  });
export function place2(node, a, b) {
  node.style.top = (100 * a) / 1440 + '%';
  node.style.height = (100 * (b - a)) / 1440 + '%';
}
export function startDrag() {
  drag.active = true;
  document.body.classList.add('dragging');
  if (drag.kind === 'create') {
    drag.ghost = el('div', 'row event ghost');
    drag.col.append(drag.ghost);
    drag.a = drag.start;
    drag.b = drag.start + SNAP;
    place2(drag.ghost, drag.a, drag.b);
  } else {
    drag.block.classList.add('lifted');
    drag.block.style.left = '0';
    drag.block.style.width = '100%';
    drag.a = drag.e.a;
    drag.b = drag.e.b;
    drag.d1 = drag.d;
  }
}
$('#days').addEventListener('pointerdown', ev => {
  if (ev.button !== 0 || drag) return;
  const col = ev.target.closest('.time-column');
  if (!col) return;
  const block = ev.target.closest('.row.movable');
  if (block)
    drag = {
      kind: ev.target.classList.contains('resize-handle') ? 'resize' : 'move',
      block,
      e: block._entry,
      d: col.dataset.date,
      col,
      grab: minAt(col, ev.clientY) - block._entry.a,
    };
  else if (ev.target === col) {
    const m =
      Math.floor(minAt(col, ev.clientY - (0.5 * col.getBoundingClientRect().height) / 96) / SNAP) * SNAP;
    drag = {
      kind: 'create',
      col,
      d: col.dataset.date,
      start: Math.min(1440 - SNAP, m),
    };
  } else return;
  Object.assign(drag, {
    x0: ev.clientX,
    y0: ev.clientY,
    touch: ev.pointerType !== 'mouse',
    active: false,
  });
  if (drag.touch)
    drag.timer = setTimeout(() => {
      if (drag && !drag.active) startDrag();
    }, 400);
});
window.addEventListener('pointermove', ev => {
  if (!drag) return;
  const dist = Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0);
  if (!drag.active) {
    if (drag.touch) {
      if (dist > 8) {
        clearTimeout(drag.timer);
        drag = null;
      }
      return;
    }
    if (dist < 4) return;
    startDrag();
  }
  if (drag.kind === 'create') {
    const m = minAt(drag.col, ev.clientY);
    drag.a = Math.min(drag.start, m);
    drag.b = Math.max(drag.start + SNAP, m);
    place2(drag.ghost, drag.a, drag.b);
  } else if (drag.kind === 'resize') {
    drag.b = Math.max(drag.a + SNAP, minAt(drag.col, ev.clientY));
    place2(drag.block, drag.a, drag.b);
  } else {
    const col = colAt(ev.clientX) || drag.col;
    const dur = drag.e.b - drag.e.a;
    drag.a = Math.max(0, Math.min(1440 - dur, minAt(col, ev.clientY) - drag.grab));
    drag.b = drag.a + dur;
    if (col !== drag.block.parentNode) col.append(drag.block);
    drag.d1 = col.dataset.date;
    place2(drag.block, drag.a, drag.b);
  }
});
document.addEventListener(
  'touchmove',
  ev => {
    if (drag?.active) ev.preventDefault();
  },
  {
    passive: false,
  },
);
export async function endDrag(ev, cancelled) {
  if (!drag) return;
  const g = drag;
  drag = null;
  clearTimeout(g.timer);
  document.body.classList.remove('dragging');
  if (!g.active) {
    if (!cancelled && g.kind === 'create') openEvent(g.d, hm(g.start), hm(Math.min(1439, g.start + 60)));
    return;
  }
  suppressClick = true;
  setTimeout(() => {
    suppressClick = false;
  }, 0);
  if (cancelled) {
    render();
    return;
  }
  if (g.kind === 'create') {
    g.ghost.remove();
    openEvent(g.d, hm(g.a), hm(Math.min(1439, g.b)));
    return;
  }
  const d1 = g.kind === 'move' ? g.d1 : g.d;
  if (d1 === g.d && g.a === g.e.a && g.b === g.e.b) {
    render();
    return;
  }
  if (g.e.source === 'Flat Calendar') {
    const row = state.events.find(x => x.id === g.e.id);
    if (row) {
      row.date = d1;
      row.a = g.a;
      row.b = Math.min(g.b, 1439);
    }
    persist();
    render();
    return;
  }
  try {
    const t = movedTimes(g.e, g.d, g.e.a, g.e.b, d1, g.a, g.b);
    await updateGoogle(g.e, {
      title: g.e.title,
      start: t.start,
      end: t.end,
      z: g.e.z,
    });
  } catch (x) {
    render();
    flash(x.message);
  }
}
window.addEventListener('pointerup', ev => endDrag(ev, false));
// Swipe left or right on the calendar to go to the next or previous day or week.
// Vertical moves still scroll; a hold-then-drag still moves events.
export let swipe = null;
export const swipeParts = () => [...$('#days').children];
export function swipeMove(x) {
  for (const n of swipeParts()) n.style.transform = x ? 'translateX(' + x + 'px)' : '';
}
$('#days').addEventListener(
  'touchstart',
  ev => {
    if (ev.touches.length !== 1) {
      if (swipe) swipeMove(0);
      swipe = null;
      return;
    }
    const t = ev.touches[0];
    swipe = {
      x0: t.clientX,
      y0: t.clientY,
      t0: Date.now(),
      dx: 0,
      mode: '',
    };
  },
  {
    passive: true,
  },
);
$('#days').addEventListener(
  'touchmove',
  ev => {
    if (!swipe || drag?.active || ev.touches.length > 1) {
      if (swipe) swipeMove(0);
      swipe = null;
      return;
    }
    const t = ev.touches[0],
      dx = t.clientX - swipe.x0,
      dy = t.clientY - swipe.y0;
    if (!swipe.mode) {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      swipe.mode = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
    }
    if (swipe.mode !== 'x') return;
    ev.preventDefault();
    swipe.dx = dx;
    swipeMove(dx * 0.6);
  },
  {
    passive: false,
  },
);
$('#days').addEventListener('touchend', () => {
  const g = swipe;
  swipe = null;
  if (!g || g.mode !== 'x') return;
  const fast = Date.now() - g.t0 < 350 && Math.abs(g.dx) > 40,
    far = Math.abs(g.dx) > $('#days').clientWidth * 0.25;
  if (!(fast || far)) {
    for (const n of swipeParts()) n.style.transition = 'transform .15s';
    swipeMove(0);
    setTimeout(() => swipeParts().forEach(n => (n.style.transition = '')), 160);
    return;
  }
  const dir = g.dx < 0 ? 1 : -1;
  for (const n of swipeParts()) {
    n.style.transition = 'transform .12s ease-in';
    n.style.transform = 'translateX(' + -dir * $('#days').clientWidth + 'px)';
  }
  setTimeout(() => setFocus(add(rt.focus, dir * periodLength())), 120);
});
// Pinch with two fingers (or ctrl + scroll / trackpad pinch) to stretch or squeeze the hours, like Google.
// The time between your fingers stays where it is. The zoom is remembered.
export const HOUR_MIN = 18,
  HOUR_MAX = 160;
export const hourHeight = () =>
  parseFloat(getComputedStyle($('#days')).getPropertyValue('--hour-height')) || 42;
export function setHourHeight(h) {
  h = Math.max(HOUR_MIN, Math.min(HOUR_MAX, h));
  document.documentElement.style.setProperty('--hour-height', h.toFixed(1) + 'px');
  fitBlocks();
  return h;
}
export function zoomAround(clientY, h0, h) {
  const list = $('#days'),
    grid = list.querySelector('.time-grid');
  if (!grid) return setHourHeight(h);
  const top = list.getBoundingClientRect().top,
    gridTop = grid.offsetTop;
  const hours = (list.scrollTop + clientY - top - gridTop) / h0;
  const nh = setHourHeight(h);
  list.scrollTop = gridTop + hours * nh - (clientY - top);
  return nh;
}
export let pinch = null;
export const dist = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$('#days').addEventListener(
  'touchstart',
  ev => {
    if (ev.touches.length === 2 && !drag?.active) {
      pinch = {
        d0: dist(ev.touches),
        h0: hourHeight(),
      };
    }
  },
  {
    passive: true,
  },
);
$('#days').addEventListener(
  'touchmove',
  ev => {
    if (!pinch || ev.touches.length !== 2) return;
    ev.preventDefault();
    const mid = (ev.touches[0].clientY + ev.touches[1].clientY) / 2,
      cur = hourHeight();
    zoomAround(mid, cur, (pinch.h0 * dist(ev.touches)) / pinch.d0);
  },
  {
    passive: false,
  },
);
export const endPinch = ev => {
  if (pinch && ev.touches.length < 2) {
    pinch = null;
    state.hourHeight = hourHeight();
    persist();
  }
};
$('#days').addEventListener('touchend', endPinch);
$('#days').addEventListener('touchcancel', endPinch);
export let wheelSave;
$('#days').addEventListener(
  'wheel',
  ev => {
    if (!ev.ctrlKey) return;
    ev.preventDefault();
    const h0 = hourHeight();
    zoomAround(ev.clientY, h0, h0 * Math.exp(-ev.deltaY * 0.01));
    clearTimeout(wheelSave);
    wheelSave = setTimeout(() => {
      state.hourHeight = hourHeight();
      persist();
    }, 300);
  },
  {
    passive: false,
  },
);
if (Number.isFinite(state.hourHeight)) setHourHeight(state.hourHeight);
$('#days').addEventListener('touchcancel', () => {
  swipe = null;
  swipeMove(0);
});
window.addEventListener('pointercancel', ev => endDrag(ev, true));
window.addEventListener('keydown', ev => {
  if (ev.key === 'Escape' && drag) endDrag(ev, true);
});
window.addEventListener('contextmenu', ev => {
  if (drag) ev.preventDefault();
});
// Travel itineraries: an AI chat turns the agent's itinerary into an .ics file, which is read here,
// checked, and saved to Google. Each event keeps its UID, so importing a revised file updates it.
