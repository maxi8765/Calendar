let prompt = null;
addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  prompt = e;
  document.getElementById('install').hidden = false;
  document.getElementById('installNote').textContent = 'Free, and works with Google Calendar.';
});
document.getElementById('install').onclick = async () => {
  if (!prompt) return;
  prompt.prompt();
  await prompt.userChoice;
  prompt = null;
  document.getElementById('install').hidden = true;
};
// A link to the privacy policy opens it.
function openPolicy() { if (location.hash === '#privacy-policy' || location.hash === '#privacy') document.getElementById('privacy-policy').open = true; }
addEventListener('hashchange', openPolicy); openPolicy();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {});
