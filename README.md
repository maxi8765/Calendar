# Flat Calendar

Buildless installable PWA that works like a paper diary. Every event shows at the clock time where it takes place, whatever the device time zone. Each event records its city, so the time zone is kept when it is saved to Google. Google events are imported at the local time of their own time zone.

## Google Calendar
Google sign-in runs through the Cloudflare Worker in worker.js. Setup: in Google Cloud, the OAuth web client needs https://papercalendar.win/auth/callback under Authorised redirect URIs and the Calendar API enabled. In Cloudflare, the calendar Worker needs the secret GOOGLE_CLIENT_SECRET; GOOGLE_CLIENT_ID and the D1 database binding are in wrangler.jsonc. The D1 tables are users and sessions (see worker.js).

Each person connects once. The Worker stores Google's refresh token encrypted in D1 and hands the app a fresh access token from /auth/token when needed, so people stay connected across reloads. The session cookie is HttpOnly and lasts 400 days. Scopes: openid, email, calendar.calendarlist.readonly and calendar.events. The app can read, create, edit, move and delete events. Disconnect revokes the token at Google and deletes it from D1. Week snapshots and selected calendars are stored on the device only. For more than 100 users, or to remove Google's unverified app warning, the OAuth consent screen must pass Google verification.

## Test

`node --test` verifies core timezone projection, DST, all-day events, and Google event filtering.
