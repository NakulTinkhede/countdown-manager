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

## Important notification limitation
This version does not include a server-side scheduler or configured push backend. Reminders are checked while the app's JavaScript is running. Notifications when the app is completely closed are not guaranteed.

## Data
Tasks are stored in browser LocalStorage. They are not automatically synchronized between devices.

## Version
**v1.4.2 – Live Countdown Fix**
