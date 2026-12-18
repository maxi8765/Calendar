// Paper Calendar: start-up. Wires the help menu and install button, and loads the calendar.
// The app is split into modules under src/; core.mjs holds the time zone logic, with tests in test.mjs.
import { maybeStartTips, startTips } from './src/tour.mjs';
import { $ } from './src/dom.mjs';
import { drag } from './src/gestures.mjs';
import { getToken, loadCalendars, syncWeek } from './src/google.mjs';
import { openTrip } from './src/itinerary.mjs';
import { render } from './src/render.mjs';
import { rt, state } from './src/store.mjs';
import { openSync } from './src/sync-panel.mjs';
import { openSearch } from './src/search.mjs';
$('#helpOpen').onclick = () => $('#help').showModal();
$('#helpGoogle').onclick = () => {
  $('#help').close();
  openSync();
};
$('#helpTrip').onclick = () => {
  $('#help').close();
  openTrip();
};
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  rt.installPrompt = e;
  $('#install').hidden = false;
});
$('#install').onclick = async () => {
  if (rt.installPrompt) {
    await rt.installPrompt.prompt();
    rt.installPrompt = null;
    $('#install').hidden = true;
  }
};
window.addEventListener('appinstalled', () => {
  $('#install').hidden = true;
});
// When a new version of the app is deployed, its service worker takes over; reload once so the page runs
// the new code. If you're in the middle of something (a form open, dragging), wait until you've finished.
if ('serviceWorker' in navigator) {
  const hadController = !!navigator.serviceWorker.controller;
  let pending = false,
    reloaded = false;
  const reloadIfFree = () => {
    if (pending && !reloaded && !drag && !document.querySelector('dialog[open]')) {
      reloaded = true;
      location.reload();
    }
  };
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadController) return;
    pending = true;
    reloadIfFree();
  });
  document.addEventListener('close', () => setTimeout(reloadIfFree, 300), true);
  addEventListener('pointerup', () => setTimeout(reloadIfFree, 300));
  navigator.serviceWorker
    .register('/sw.js', { scope: '/' })
    .then(r => {
      if (!r) return;
      setInterval(() => {
        if (!document.hidden) r.update().catch(() => {});
      }, 900000);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) r.update().catch(() => {});
        reloadIfFree();
      });
    })
    .catch(() => {});
}
addEventListener('online', () => {
  rt.retryDelay = 15000;
  if (rt.session.connected) syncWeek();
  else
    getToken().then(ok => {
      if (ok) syncWeek();
      else render();
    });
});
addEventListener('offline', () => render());
render();
(async () => {
  const q = new URLSearchParams(location.search),
    back = q.get('google');
  if (q.has('signedout')) {
    history.replaceState(null, '', location.pathname);
    rt.syncMessage = 'Signed out of this device. Its saved calendar is cleared; your other devices stay connected.';
    render();
    openSync();
    return;
  }
  if (back) {
    history.replaceState(null, '', location.pathname);
    if (back !== 'connected')
      rt.syncMessage =
        back === 'cancelled' ? 'Google sign-in was cancelled.' : 'Google sign-in didn’t finish. Try again.';
  }
  if (await getToken()) {
    if (back === 'connected' || !state.calendars.length) await loadCalendars();
    else syncWeek();
  } else if (back && back !== 'connected') openSync();
  render();
  maybeStartTips();
})();
// Help: replay the first-open tips.
$('#tipsAgain').onclick = () => {
  $('#help').close();
  startTips();
};
