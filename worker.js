// Paper Calendar sign-in service.
// Each person signs in with Google once. Google gives this Worker a long-lived refresh token,
// which is stored encrypted in D1. The app then asks /auth/token for a fresh one-hour access
// token whenever it needs one, so people stay connected across reloads and devices.
//
// Settings: GOOGLE_CLIENT_ID (var), GOOGLE_CLIENT_SECRET (secret), DB (D1 binding), ASSETS.

const SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/calendar.calendarlist.readonly',
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
];
const TASKS_SCOPE = 'https://www.googleapis.com/auth/tasks';
const WRITE_SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const SESSION_COOKIE = 'pc_session';
const FLOW_COOKIE = 'pc_oauth';
const SESSION_DAYS = 400;
const IDLE_DAYS = 60;

const enc = new TextEncoder(),
  dec = new TextDecoder();
const b64url = bytes =>
  btoa(String.fromCharCode(...new Uint8Array(bytes)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const unb64url = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const random = n => b64url(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async s => b64url(await crypto.subtle.digest('SHA-256', enc.encode(s)));

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers },
  });
}
function cookies(req) {
  const out = {};
  for (const part of (req.headers.get('Cookie') || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = part.slice(i + 1).trim();
  }
  return out;
}
const setCookie = (name, value, maxAge, path = '/') =>
  `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;

// Refresh tokens are encrypted with AES-GCM. The key is derived from the client secret,
// so there is only one secret to manage. Changing the secret means everyone reconnects once.
async function key(env) {
  const base = await crypto.subtle.importKey('raw', enc.encode(env.GOOGLE_CLIENT_SECRET), 'HKDF', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: enc.encode('paper-calendar-v1'),
      info: enc.encode('refresh-token'),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}
async function seal(env, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await key(env), enc.encode(text));
  return b64url(iv) + '.' + b64url(data);
}
async function open(env, sealed) {
  const [iv, data] = sealed.split('.');
  return dec.decode(
    await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64url(iv) }, await key(env), unb64url(data)),
  );
}

function sameOrigin(req, url) {
  const site = req.headers.get('Sec-Fetch-Site');
  if (site) return site === 'same-origin';
  const origin = req.headers.get('Origin');
  return !origin || origin === url.origin;
}

async function sessionUser(req, env) {
  const id = cookies(req)[SESSION_COOKIE];
  if (!id) return null;
  const hash = await sha256(id);
  const row = await env.DB.prepare(
    'SELECT u.*, s.last_seen AS seen FROM sessions s JOIN users u ON u.sub = s.sub WHERE s.id_hash = ?',
  )
    .bind(hash)
    .first();
  // A sign-in left unused for 60 days ends, so a lost or copied cookie doesn't work forever.
  if (row && Date.now() - row.seen > IDLE_DAYS * 86400000) {
    await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(hash).run();
    return null;
  }
  if (row && Date.now() - row.seen > 600000)
    await env.DB.prepare('UPDATE sessions SET last_seen = ? WHERE id_hash = ?').bind(Date.now(), hash).run();
  return row || null;
}

// A short record of sign-in outcomes, so a lost connection can be explained afterwards.
async function note(env, sub, what) {
  try {
    await env.DB.batch([
      env.DB.prepare('INSERT INTO auth_events (at, sub, what) VALUES (?, ?, ?)').bind(Date.now(), sub, what),
      env.DB.prepare('DELETE FROM auth_events WHERE at < ?').bind(Date.now() - 90 * 86400000),
    ]);
  } catch {}
}

async function start(req, env, url) {
  const state = random(24),
    verifier = random(48);
  const challenge = b64url(await crypto.subtle.digest('SHA-256', enc.encode(verifier)));
  const google = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  google.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: url.origin + '/auth/callback',
    response_type: 'code',
    scope: SCOPES.join(' '),
    access_type: 'offline',
    prompt: 'consent select_account',
    include_granted_scopes: 'true',
    state,
    code_challenge: challenge,
    code_challenge_method: 'S256',
  });
  return new Response(null, {
    status: 302,
    headers: {
      Location: google.toString(),
      'Set-Cookie': setCookie(FLOW_COOKIE, state + '.' + verifier, 600, '/auth/'),
      'Cache-Control': 'no-store',
    },
  });
}

async function callback(req, env, url) {
  const back = msg =>
    new Response(null, {
      status: 302,
      headers: {
        Location: '/app/?google=' + encodeURIComponent(msg),
        'Set-Cookie': setCookie(FLOW_COOKIE, '', 0, '/auth/'),
        'Cache-Control': 'no-store',
      },
    });
  const [state, verifier] = (cookies(req)[FLOW_COOKIE] || '').split('.');
  if (url.searchParams.get('error')) return back('cancelled');
  if (!state || state !== url.searchParams.get('state')) return back('expired');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      code: url.searchParams.get('code') || '',
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: url.origin + '/auth/callback',
      grant_type: 'authorization_code',
      code_verifier: verifier,
    }),
  });
  if (!r.ok) return back('failed');
  const t = await r.json();
  if (!t.refresh_token || !t.id_token) return back('failed');
  await note(env, null, 'connected');
  // The ID token came straight from Google's token endpoint over TLS, so its payload can be read directly.
  const claims = JSON.parse(dec.decode(unb64url(t.id_token.split('.')[1])));
  const now = Date.now();
  await env.DB.prepare(
    `INSERT INTO users (sub, email, refresh_enc, scopes, access_enc, access_exp, updated) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
    ON CONFLICT(sub) DO UPDATE SET email = ?2, refresh_enc = ?3, scopes = ?4, access_enc = ?5, access_exp = ?6, updated = ?7`,
  )
    .bind(
      claims.sub,
      claims.email || '',
      await seal(env, t.refresh_token),
      t.scope || '',
      await seal(env, t.access_token),
      now + t.expires_in * 1000,
      now,
    )
    .run();
  const id = random(32);
  await env.DB.prepare('INSERT INTO sessions (id_hash, sub, created, last_seen) VALUES (?, ?, ?, ?)')
    .bind(await sha256(id), claims.sub, now, now)
    .run();
  const headers = new Headers({ Location: '/app/?google=connected', 'Cache-Control': 'no-store' });
  headers.append('Set-Cookie', setCookie(SESSION_COOKIE, id, SESSION_DAYS * 86400));
  headers.append('Set-Cookie', setCookie(FLOW_COOKIE, '', 0, '/auth/'));
  return new Response(null, { status: 302, headers });
}

async function token(req, env, url) {
  if (req.method !== 'POST' || !sameOrigin(req, url)) return json({ error: 'forbidden' }, 403);
  const user = await sessionUser(req, env);
  if (!user) {
    // No cookie means the browser didn't send its sign-in; an unknown cookie means the server no longer has it.
    const why = cookies(req)[SESSION_COOKIE] ? 'unknown_session' : 'no_cookie';
    await note(env, null, why);
    return json({ error: 'not_connected', why }, 401);
  }
  const write = (user.scopes || '').split(' ').includes(WRITE_SCOPE);
  const tasks = (user.scopes || '').split(' ').includes(TASKS_SCOPE);
  const now = Date.now();
  // If the client secret has changed, the stored login can't be unlocked. Forget it so the person reconnects.
  let refresh;
  try {
    refresh = await open(env, user.refresh_enc);
  } catch {
    await note(env, user.sub, 'secret_changed');
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE sub = ?').bind(user.sub),
      env.DB.prepare('DELETE FROM users WHERE sub = ?').bind(user.sub),
    ]);
    return json({ error: 'not_connected' }, 401, { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) });
  }
  if (user.access_enc && user.access_exp - now > 120000)
    return json({
      access_token: await open(env, user.access_enc),
      expires_in: Math.floor((user.access_exp - now) / 1000),
      email: user.email,
      write,
      tasks,
    });
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      refresh_token: refresh,
      grant_type: 'refresh_token',
    }),
  });
  if (!r.ok) {
    // invalid_grant means the person removed access in their Google account, or the token expired.
    const body = await r.json().catch(() => ({}));
    await note(env, user.sub, 'google_refused:' + (body.error || r.status));
    if (body.error === 'invalid_grant') {
      await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE sub = ?').bind(user.sub),
        env.DB.prepare('DELETE FROM users WHERE sub = ?').bind(user.sub),
      ]);
      return json({ error: 'not_connected' }, 401, { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) });
    }
    return json({ error: 'google_unavailable' }, 502);
  }
  const t = await r.json();
  const exp = now + t.expires_in * 1000;
  await env.DB.prepare('UPDATE users SET access_enc = ?, access_exp = ?, updated = ? WHERE sub = ?')
    .bind(await seal(env, t.access_token), exp, now, user.sub)
    .run();
  return json({ access_token: t.access_token, expires_in: t.expires_in, email: user.email, write, tasks });
}

// Sign out of this device only: this browser's sign-in ends; other devices and the Google link stay.
async function signout(req, env, url) {
  if (req.method !== 'POST' || !sameOrigin(req, url)) return json({ error: 'forbidden' }, 403);
  const id = cookies(req)[SESSION_COOKIE];
  if (id) await env.DB.prepare('DELETE FROM sessions WHERE id_hash = ?').bind(await sha256(id)).run();
  return json({ ok: true }, 200, { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) });
}
async function logout(req, env, url) {
  if (req.method !== 'POST' || !sameOrigin(req, url)) return json({ error: 'forbidden' }, 403);
  const user = await sessionUser(req, env);
  if (user) {
    try {
      await fetch('https://oauth2.googleapis.com/revoke', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token: await open(env, user.refresh_enc) }),
      });
    } catch {}
    await env.DB.batch([
      env.DB.prepare('DELETE FROM sessions WHERE sub = ?').bind(user.sub),
      env.DB.prepare('DELETE FROM users WHERE sub = ?').bind(user.sub),
    ]);
  }
  return json({ ok: true }, 200, { 'Set-Cookie': setCookie(SESSION_COOKIE, '', 0) });
}

// Every page and response: only this site's scripts (and Cloudflare's analytics) may run, data may only
// go to this site and Google's APIs, no other site may frame the app, and nothing leaks in referrers.
const SECURITY = {
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://static.cloudflareinsights.com",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self' https://www.googleapis.com https://tasks.googleapis.com https://cloudflareinsights.com",
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "object-src 'none'",
  ].join('; '),
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'geolocation=(), camera=(), microphone=()',
};
function secure(res) {
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY)) out.headers.set(k, v);
  return out;
}

export default {
  async fetch(req, env) {
    return secure(await handle(req, env));
  },
};
async function handle(req, env) {
  {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/auth/')) {
      if (!env.GOOGLE_CLIENT_SECRET) return json({ error: 'not_configured' }, 503);
      try {
        if (url.pathname === '/auth/start') return await start(req, env, url);
        if (url.pathname === '/auth/callback') return await callback(req, env, url);
        if (url.pathname === '/auth/token') return await token(req, env, url);
        if (url.pathname === '/auth/logout') return await logout(req, env, url);
        if (url.pathname === '/auth/signout') return await signout(req, env, url);
      } catch (e) {
        return json({ error: 'server_error' }, 500);
      }
      return json({ error: 'not_found' }, 404);
    }
    return env.ASSETS.fetch(req);
  }
}
