# countdown-manager
A responsive PWA to manage tasks, track live countdowns, organize deadlines, and receive browser reminders.

Countdown Manager
A simple, responsive Progressive Web App (PWA) for organizing important tasks and tracking the time remaining until their deadlines.
Countdown Manager lets you create countdowns, organize them by category, view them in a list or calendar, and receive browser notifications while the app is running and notifications are permitted.
Features
Create, edit, and delete countdown tasks.
Add a task name, optional description, date, time, and category.
View live countdowns in days, hours, minutes, and seconds while the app is open.
Search tasks and filter by status: All, Active, Due today, Upcoming, Overdue, and Completed.
Sort by nearest or farthest deadline, creation date, or task name.
Switch between list view and monthly calendar view.
Mark tasks as completed and reopen them.
Select and delete multiple tasks, with an undo option.
Light and dark themes.
Custom date and time pickers, with manual entry.
Save tasks and preferences in browser LocalStorage.
PWA manifest and service worker support for installation and offline app-shell caching.
Browser notification reminders for 1 hour before, 10 minutes before, and at the deadline, while the app's JavaScript is running and notification permission is granted.
Technology
HTML5, CSS3, and Vanilla JavaScript
Browser LocalStorage
Web App Manifest and Service Worker
Browser Notifications API
Getting Started
Run locally
Download or clone this repository.
Open a terminal in the project folder.
Start a local web server. For example, with Python:
python -m http.server 8000
Open http://localhost:8000 in your browser.
Service workers and browser notifications require a secure context. localhost is generally treated as secure for local development. Opening index.html directly with a file:// URL will not provide full PWA functionality.
Deploy with GitHub Pages
Push the project files to a public GitHub repository.
Open Settings → Pages in the repository.
Under Build and deployment, choose Deploy from a branch.
Select the main branch and / (root) folder, then save.
Wait for GitHub Pages to publish the site.
Open the published HTTPS URL.
For a repository named countdown-manager, the URL will usually be:
https://YOUR-GITHUB-USERNAME.github.io/countdown-manager/
Replace YOUR-GITHUB-USERNAME with your GitHub username.
Install on Android
Open the published HTTPS website in a supported browser such as Chrome.
Open the browser menu.
Choose Install app or Add to Home screen, if available.
Launch Countdown Manager from the home-screen icon.
Allow notifications if you want to use browser notifications.
Menu wording can vary by browser and Android version.
Data and Privacy
Tasks and theme preferences are stored locally in the browser.
The current version does not include account login or cloud synchronization.
Clearing the website's browser storage or removing browser app data may delete locally stored tasks.
Tasks are not automatically shared between devices.
Notification Limitations
The current version checks deadlines from the app's JavaScript while the app is running. It does not include a server-side scheduler or a configured push-notification backend.
Reminders can be checked while the app is open and running, if notification permission is granted.
The current version does not guarantee reminders when the app is completely closed.
A service worker does not run continuously in the background.
Closed-app push notifications require additional push infrastructure and device/browser permission. That infrastructure is not included in this version.
Do not rely on this app as the only reminder for critical or time-sensitive obligations.
Project Structure
countdown-manager/
├── assets/
│   └── icons/
│       ├── icon-192.png
│       └── icon-512.png
├── css/
│   └── style.css
├── js/
│   └── app.js
├── index.html
├── manifest.json
└── sw.js
Browser Support
Use a modern browser with support for the Web App Manifest, Service Workers, LocalStorage, and the Notifications API. Notification availability and background behavior vary by browser, operating system, and device settings.
Current Version
v1.4.1 – Picker Fix
License
No license has been specified. Unless a license is added to this repository, the project should be treated as all rights reserved by its owner. Add an appropriate license if you want others to reuse, modify, or distribute the code.
