# Countdown Manager

A responsive Progressive Web App for organizing tasks, tracking deadlines, and viewing live countdowns.

## Features
- Create, edit, complete, reopen, and delete countdown tasks.
- Categories, search, status filters, and sorting.
- List and monthly calendar views.
- Custom date and time pickers.
- Light and dark themes.
- Local browser storage.
- Browser notifications and reminder checks while the app is running.
- Live countdown display refreshed every second while the app is open.
- PWA manifest and service worker for installation and offline app-shell caching.

## Run locally
Serve this folder with a local web server, for example:

```bash
python -m http.server 8000
```

Then open `http://localhost:8000`.

## GitHub Pages
Publish the repository from the `main` branch and `/ (root)` using GitHub Pages.

## Notification behaviour in v1.5.2
- Per-task reminders: 1 day before, 1 hour before, 10 minutes before, and at the deadline.
- Daily countdown notification: after 12:00 PM India Standard Time, one separate notification per active, not-yet-due task, with the remaining time captured when the worker first queues it (subject to the five-minute schedule).
- Daily notifications use a unique date-and-task notification tag so they do not replace older notifications.
- Existing task completion and overdue status behaviour is preserved.

## Background delivery architecture
- The user explicitly enables Cloud Sync from the cloud button in the app. Existing local tasks are merged with cloud tasks; local tasks win on matching IDs.
- Anonymous Firebase Authentication scopes each user's tasks to their UID.
- FCM push tokens are stored on `/users/{uid}`; tasks are stored under `/users/{uid}/tasks/{taskId}`.
- `worker/reminder-worker.mjs` uses Firestore REST and FCM HTTP v1. It does not use a Firebase Admin private key.
- `.github/workflows/countdown-reminders.yml` runs every five minutes and authenticates with GitHub OIDC / Workload Identity Federation.
- The worker interprets task dates/times as India Standard Time (IST), matching the configured daily 12 PM schedule.
- Deploy the rules in `firestore.rules` to Firebase Console → Firestore → Rules before enabling sync.
- Confirm the Firebase Cloud Messaging API is enabled in Google Cloud. Do not create or upload a service-account JSON key.
- The repository must contain GitHub Actions secrets `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT`.

## Important delivery limits
GitHub scheduled runs can be delayed or dropped during high load. FCM and Android power/network settings can also delay delivery. Daily reminders are attempted around 12 PM IST; the worker accepts a 12:00–12:15 PM catch-up window and sends each task once per IST date. This is best-effort, not an alarm-clock guarantee.

## Data
Tasks are stored in browser LocalStorage. They are not automatically synchronized between devices.

## Version
**v1.5.2 – Notification Retry & Recovery**

## Firebase / GitHub setup checklist
1. In Firebase Authentication, enable Anonymous sign-in.
2. Deploy `firestore.rules` in Firestore → Rules.
3. In Google Cloud, ensure **Firebase Cloud Messaging API** is enabled for this project (no billing upgrade is requested by this project).
4. Confirm the dedicated `countdown-reminder-worker` service account has the Firestore and FCM permissions already configured for this project.
5. In GitHub repository Settings → Secrets and variables → Actions, add the two secrets already prepared for this repository:
   - `GCP_WORKLOAD_IDENTITY_PROVIDER`
   - `GCP_SERVICE_ACCOUNT`
6. Commit the files on the `main` branch. GitHub Actions → Countdown Manager Reminders → Run workflow can be used for a manual smoke test.
7. Open the deployed PWA, tap the cloud icon, accept the cloud-sync consent, and allow notifications. The device's FCM registration is then stored under that signed-in user's Firestore document.
8. Check the Actions run log for a final JSON summary. Never paste or commit either downloaded Firebase Admin SDK private-key JSON file.

**App Check note:** App Check is not enforced by these files because provider registration was left pending. Firestore UID ownership rules are active as a separate access-control layer. Do not enable App Check enforcement until a supported provider has been registered and tested.


## v1.5.2 notification reliability update

- The GitHub Actions worker checks pending reminder events every five minutes.
- Each reminder event has a stable ID and notification tag to reduce duplicate alerts.
- FCM sends are retried per registered device until a receipt is synced or the event expires after 24 hours.
- The service worker stores background receipts locally in IndexedDB. Receipts are uploaded to Firestore the next time the app registers push while online. Foreground receipts are uploaded directly.
- Worker logs distinguish `fcmAccepted` from `deviceAcknowledged`; FCM acceptance is not proof that Android displayed the notification.
- Retry remains best-effort. GitHub Actions schedules can be delayed, and Android/Chrome may restrict background delivery. This is not a guaranteed alarm-clock service.

### Upgrade notes

1. Extract this ZIP directly into the existing cloned repository root (the folder containing `.git`) and replace the files. Do not create a nested project folder.
2. Commit and push the files to `main`. Keep the existing Firebase project and GitHub Actions secrets.
3. In Firestore Rules, keep your existing owner-only access rules. The GitHub worker uses its Google service account; the app writes receipts only to the signed-in user's own task documents.
4. Open the deployed app once on each device and allow it to update/register the new service worker. Keep Cloud Sync enabled and notifications permitted.
5. Run the GitHub Actions workflow manually once to verify the worker logs.

Existing tasks are not migrated or overwritten by this update. New server fields are added only as reminders are queued and processed.


## v1.5.3 UI polish

- Fixed Android/Chromium search input autofill styling so the field follows the selected light or dark theme instead of showing a yellow autofill tint.
- Added a gentle pulse to the green live-status dot beside “Counting down” on every active task.
- Respects the device's reduced-motion accessibility preference.


## v1.5.4 time picker and status spacing

- Corrected the hour dial layout so 12 sits at the top centre, followed clockwise by 1 through 11.
- Kept the minute dial positions unchanged, with 00 at the top and five-minute increments clockwise.
- Added breathing room between the active green status dot and the “Counting down” label.


## v1.5.5 themed filter dropdowns

- Replaced the Android native filter popups for Sort by and Category with custom accessible dropdown menus.
- Dropdown surfaces, text, selected states, borders, and hover/focus states follow the app's light/dark theme.
- Existing filter values and sorting/category logic remain backed by the original select controls.


## v1.5.6 dropdown option icons

- Added compact theme-matched icons to the Sort by and Category dropdown options.
- Added the selected option's icon to each dropdown trigger.
- Sort icons distinguish deadline order, creation recency, and alphabetical sorting.
- Category icons distinguish All categories, College, Personal, Other, and custom categories.
- Icons use existing theme tokens and preserve the current filtering and sorting behaviour.


## v1.5.7 – Overdue Timer & UI Polish

- Increased custom dropdown option text weight slightly for improved readability.
- Added a compact elapsed-time counter beside the Overdue status (days, hours, minutes, seconds).
- Added a subtle animated orange dot for overdue tasks; respects reduced-motion preferences.
- Completed tasks do not show the overdue timer or indicator.
