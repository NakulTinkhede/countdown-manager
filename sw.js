const CACHE_NAME = "countdown-manager-v16";
const APP_SHELL = [
  "./", "./index.html", "./css/style.css?v=1.5.0", "./js/app.js", "./js/firebase-cloud.js",
  "./manifest.json", "./assets/icons/icon-192.png", "./assets/icons/icon-512.png"
];

/*
 * Background push handler (no Firebase SDK needed in the service worker).
 * FCM delivers a standard Web Push message. The page-side getToken() only needs
 * this service worker's registration; it does not need firebase-messaging-compat here.
 * This removes the silent failure point where importScripts() could throw and push died.
 */
self.addEventListener("push", event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (e) { payload = { data: { body: event.data ? event.data.text() : "" } }; }

  const data = payload.data || {};
  const notif = payload.notification || {};
  const title = data.title || notif.title || "Countdown Manager";
  const options = {
    body: data.body || notif.body || "You have a countdown reminder.",
    icon: "./assets/icons/icon-192.png",
    badge: "./assets/icons/icon-192.png",
    tag: data.tag || `countdown-push-${Date.now()}`,
    renotify: false,
    data: { url: data.url || "./" }
  };
  // Chrome requires a visible notification for every push, so always show one.
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("install", event => {
  event.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)));
  self.skipWaiting();
});
self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE_NAME).map(key => caches.delete(key))))
  );
  self.clients.claim();
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET" || new URL(event.request.url).origin !== self.location.origin) return;
  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request).then(response => {
      if (response.ok) {
        const copy = response.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(event.request, copy));
      }
      return response;
    }).catch(() => caches.match("./index.html")))
  );
});
self.addEventListener("notificationclick", event => {
  event.notification.close();
  const targetUrl = event.notification.data?.url || "./";
  event.waitUntil(clients.matchAll({type:"window",includeUncontrolled:true}).then(clientList => {
    for (const client of clientList) {
      if ("focus" in client) return client.focus();
    }
    return clients.openWindow(targetUrl);
  }));
});
