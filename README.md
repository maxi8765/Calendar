# Paper Calendar

A buildless web app (installable on phones) for scheduling at a place where you're not yet, but will be. Every event shows at the local clock time of the place where it happens, like a paper diary, whatever the device's time zone. Live at https://papercalendar.win. The white paper (whitepaper.html) explains every mechanism.

## Code layout

| File | What it does |
| --- | --- |
| index.html | The homepage at papercalendar.win: what the app does, install, and the privacy policy. robots.txt and sitemap.xml point search engines at it |
| app/index.html, style.css | The app itself, at /app/ (kept out of search results) |
| app.mjs | Start-up: loads the calendar, help menu, install button |
| core.mjs | Time zone logic with no DOM: reading Google events, choosing each event's zone, flights, stays, places, .ics parsing. Tested by test.mjs |
| src/dom.mjs | Small DOM helpers |
| src/store.mjs | Saved state, shared runtime values (`rt`), the week cache, date formatting |
| src/render.mjs | Drawing the day and week grids, all-day row, stay marks, each day's clock, where calls go |
| src/event-form.mjs | Add and edit form, saving to Google |
| src/detail.mjs | Event details popup |
| src/google.mjs | Sign-in, fetching events and tasks, saving changes, offline storage, retrying |
| src/sync-panel.mjs | The Google panel |
| src/gestures.mjs | Drag, swipe, pinch and ctrl-scroll zoom |
| src/itinerary.mjs | Importing a travel itinerary (.ics) |
| src/places-ui.mjs | Place suggestions and places that share a name |
| places.mjs, airports.mjs | Built-in lists of cities and airports with their time zones |
| worker.js | Cloudflare Worker: Google sign-in and session storage in D1 |
| sw.js | Service worker: offline copy of the app. Bump the cache name on every change |

Shared values that several modules change (the session, the focused date, sync state) live on the `rt` object in src/store.mjs, because one ES module can't assign to another module's variables.

## Google

Google sign-in runs through worker.js. Setup: in Google Cloud, the OAuth web client needs https://papercalendar.win/auth/callback as an authorised redirect URI, and the Calendar API and Tasks API enabled. In Cloudflare, the calendar Worker needs the secret GOOGLE_CLIENT_SECRET; GOOGLE_CLIENT_ID and the D1 binding are in wrangler.jsonc. D1 tables: users, sessions, auth_events.

Each person connects once. The Worker stores Google's refresh token encrypted in D1 and hands the app a fresh access token from /auth/token. The session cookie is HttpOnly and lasts 400 days. Scopes: openid, email, calendar.calendarlist.readonly, calendar.events, tasks. Disconnect revokes the token at Google and deletes it from D1. For more than 100 users, or to remove Google's unverified app warning, the consent screen must pass Google verification.

## Checks

- `node --test` runs the time zone tests in test.mjs.
- `tests/browser/run.sh` runs browser checks with Google mocked (needs Python Playwright and Chrome).
- Lint: `npm i --no-save eslint globals prettier`, then `npx eslint app.mjs src/*.mjs` (config in eslint.config.mjs). Format with `npx prettier --print-width 110 --single-quote --arrow-parens avoid --write app.mjs src/*.mjs`.
