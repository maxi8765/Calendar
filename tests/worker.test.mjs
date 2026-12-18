// Worker: security headers on every response, and a sign-in unused for 60 days no longer works.
import test from 'node:test';
import assert from 'node:assert';
import worker from '../worker.js';
const sha = async s => btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
function env(seen) {
  const ran = [];
  const DB = { prepare: q => ({ bind: (...a) => ({ first: async () => (q.startsWith('SELECT u.*') ? { sub: 's', email: 'e', scopes: '', access_enc: null, access_exp: 0, refresh_enc: 'x.y', seen } : null), run: async () => (ran.push(q), {}), all: async () => ({ results: [] }) }) }), batch: async b => b };
  return { DB, ran, GOOGLE_CLIENT_SECRET: 'k', GOOGLE_CLIENT_ID: 'c', ASSETS: { fetch: async () => new Response('<html></html>', { headers: { 'Content-Type': 'text/html' } }) } };
}
test('every response carries the security headers', async () => {
  const r = await worker.fetch(new Request('https://papercalendar.win/app/'), env(Date.now()));
  assert.match(r.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.equal(r.headers.get('X-Frame-Options'), 'DENY');
  assert.match(r.headers.get('Strict-Transport-Security'), /max-age=/);
  const t = await worker.fetch(new Request('https://papercalendar.win/auth/token', { method: 'GET' }), env(Date.now()));
  assert.equal(t.status, 403);
  assert.equal(t.headers.get('Referrer-Policy'), 'no-referrer');
});
test('a sign-in unused for 60 days is ended', async () => {
  const e = env(Date.now() - 61 * 86400000);
  const r = await worker.fetch(new Request('https://papercalendar.win/auth/token', { method: 'POST', headers: { Cookie: 'pc_session=abc', 'Sec-Fetch-Site': 'same-origin' } }), e);
  assert.equal(r.status, 401);
  assert.ok(e.ran.some(q => q.startsWith('DELETE FROM sessions WHERE id_hash')));
});
test('sign out here ends only this browser, leaving Google linked', async () => {
  const e = env(Date.now());
  const r = await worker.fetch(new Request('https://papercalendar.win/auth/signout', { method: 'POST', headers: { Cookie: 'pc_session=abc', 'Sec-Fetch-Site': 'same-origin' } }), e);
  assert.equal(r.status, 200);
  assert.match(r.headers.get('Set-Cookie'), /pc_session=;.*Max-Age=0/);
  assert.deepEqual(e.ran, ['DELETE FROM sessions WHERE id_hash = ?']);
  const x = await worker.fetch(new Request('https://papercalendar.win/auth/signout', { method: 'POST', headers: { Cookie: 'pc_session=abc', 'Sec-Fetch-Site': 'cross-site' } }), env(Date.now()));
  assert.equal(x.status, 403);
});
