# Flat Calendar

Buildless installable PWA that works like a paper diary. Every event shows at the clock time where it takes place, whatever the device time zone. Each event records its city, so the time zone is kept when it is saved to Google. Google events are imported at the local time of their own time zone.

## Google Calendar
A Google Cloud project with Calendar API enabled and an OAuth web application client is required. Add the live site origin to Authorized JavaScript origins. If the project is in Testing, add the Google account as a test user. The private hosted build has a default public client ID; other deployments can override it in the app’s Google Calendar panel. Click Connect Google, consent and select calendars. This consent is separate from ChatGPT’s Google Calendar connector.

The app reads Google Calendar through Google Identity Services and the Calendar API. It refreshes the visible week while the page is open and the access token is valid. It stores selected calendars and recent week snapshots on this device only, never the access token. It does not perform background refresh with the app closed. Enable Google saves requests the calendar.events scope in addition to calendar.readonly. Save to Google creates an event on the selected writable calendar only after the user submits it, using the location assigned to the event date. There are no Google edit, delete or invite operations. Save here only remains available. Open in Google Calendar remains the manual fallback when connected read-only. Clear Google data deletes local Google snapshots without modifying Google Calendar. Clear your browser site data to remove all local data. For public distribution, provision and verify an app-owned OAuth client and complete Google’s consent requirements.

## Test

`node --test` verifies core timezone projection, DST, all-day events, and Google event filtering.
