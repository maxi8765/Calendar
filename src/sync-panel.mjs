// The Google panel: connection status, calendar choices, sync and disconnect.
import { $, el } from './dom.mjs';
import { clearGoogle, connectGoogle, syncWeek, tasksNote } from './google.mjs';
import { persist, rt, state } from './store.mjs';
export function showSync() {
  const force = $('#forceSync');
  force.disabled = rt.syncing;
  force.textContent = rt.syncing ? 'Syncing…' : 'Force sync';
  const c = $('#connect');
  c.disabled = rt.syncing;
  c.textContent = rt.session.connected
    ? rt.session.tasks
      ? 'Use a different Google account'
      : 'Connect again to add Google Tasks'
    : 'Connect Google';
  $('#refresh').disabled = !rt.session.connected || rt.syncing;
  $('#disconnect').disabled =
    !rt.pendingWrite && !rt.session.connected && !state.calendars.length && !Object.keys(state.cache).length;
  $('#syncState').textContent =
    rt.syncMessage ||
    (rt.session.connected
      ? 'Connected as ' +
        (rt.session.email || 'your Google account') +
        '. You stay connected on this device' +
        (rt.session.write ? '' : ', read only') +
        '.' +
        (rt.session.tasks ? (tasksNote ? ' ' + tasksNote : '') : ' Google Tasks aren’t shown yet.')
      : Object.keys(state.cache).length
        ? 'Saved events shown. Connect Google to refresh.'
        : 'Not connected.');
  const pane = $('#calendars');
  pane.replaceChildren();
  for (const cal of state.calendars) {
    const label = el('label', 'check'),
      i = el('input');
    i.type = 'checkbox';
    i.checked = state.selected.includes(cal.id);
    i.disabled = rt.syncing || !rt.session.connected;
    label.append(i, document.createTextNode(cal.name));
    pane.append(label);
    i.onchange = () => {
      state.selected = state.selected.filter(x => x !== cal.id);
      if (i.checked) state.selected.push(cal.id);
      state.cache = {};
      persist();
      syncWeek();
    };
  }
}
export function openSync() {
  $('#sync').showModal();
  showSync();
}
$('#syncOpen').onclick = openSync;
$('#connect').onclick = connectGoogle;
// Fetch one week of events from the chosen calendars.
// Weeks from first to last (their Mondays), fetched in one go per calendar.

$('#disconnect').onclick = async () => {
  if (rt.writing) return;
  if (
    rt.pendingWrite &&
    !confirm('One Google save is unconfirmed. Disconnecting will forget that save. Continue?')
  )
    return;
  rt.pendingWrite = null;
  state.pendingWrite = null;
  try {
    await fetch('/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
    });
  } catch {}
  rt.session = {
    connected: false,
    email: '',
    write: false,
  };
  clearGoogle();
};
$('#refresh').onclick = syncWeek;
$('#forceSync').onclick = async () => {
  if (!rt.session.connected || !state.selected.length) {
    openSync();
    return;
  }
  await syncWeek();
  $('#savedStatus').textContent = rt.syncMessage;
};
