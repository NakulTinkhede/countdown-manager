const CACHE_NAME = "countdown-manager-v16";
const APP_SHELL = [
  "./", "./index.html", "./css/style.css?v=1.5.0", "./js/app.js", "./js/firebase-cloud.js",
  "./manifest.json", "./assets/icons/icon-192.png", "./assets/icons/icon-512.png"
];
self.addEventListener("push", event => {
  let payload;
  try {
    payload = event.data?.json() || {};
  } catch (error) {
    console.error("Could not parse background push payload:", error);
    return;
  }
  const data = payload.data || payload;
  event.waitUntil(self.registration.showNotification(data.title || "Countdown Manager", {
    body: data.body || "You have a countdown reminder.",
    icon: "./assets/icons/icon-192.png",
    badge: "./assets/icons/icon-192.png",
    tag: data.tag || `countdown-push-${Date.now()}`,
    renotify: false,
    data: { url: data.url || "./" }
  }));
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
