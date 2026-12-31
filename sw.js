const CACHE_NAME = "countdown-manager-v154";
const APP_SHELL = [
  "./", "./index.html", "./css/style.css?v=1.5.4", "./js/app.js", "./js/firebase-cloud.js",
  "./manifest.json", "./assets/icons/icon-192.png", "./assets/icons/icon-512.png"
];
// Firebase Cloud Messaging background handler. The app shell remains usable if the CDN is unavailable.
try {
  importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-app-compat.js");
  importScripts("https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging-compat.js");
  firebase.initializeApp({
    apiKey: "AIzaSyCPFGiTyGRHMNo0LZYgazkrxFjImPfX1S8",
    authDomain: "countdown-manager-97932.firebaseapp.com",
    projectId: "countdown-manager-97932",
    storageBucket: "countdown-manager-97932.firebasestorage.app",
    messagingSenderId: "989573101662",
    appId: "1:989573101662:web:91dee6552cd845ff539ccf"
  });
  const messaging = firebase.messaging();
  messaging.onBackgroundMessage(payload => {
    const data = payload.data || {};
    const title = data.title || "Countdown Manager";
    const options = {
      body: data.body || "You have a countdown reminder.",
      icon: "./assets/icons/icon-192.png",
      badge: "./assets/icons/icon-192.png",
      tag: data.tag || `countdown-push-${Date.now()}`,
      renotify: false,
      data: { url: data.url || "./" }
    };
    return self.registration.showNotification(title, options).then(() => {
      const eventId = data.eventId, taskId = data.taskId, deviceKey = data.deviceKey;
      if (!eventId || !taskId || !deviceKey) return;
      return storePushReceipt({ eventId, taskId, deviceKey, receivedAt: new Date().toISOString() });
    });
  });
} catch (error) {
  // Firebase push is optional until the user enables Cloud Sync; keep the PWA shell operational.
  console.warn("Firebase background messaging could not initialize:", error);
}

// Background receipts are stored locally first, then synced to Firestore when the app next opens.
function storePushReceipt(receipt) {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("countdown-manager-push", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("receipts", { keyPath: "eventId_deviceKey" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("receipts", "readwrite");
      tx.objectStore("receipts").put({ ...receipt, eventId_deviceKey: `${receipt.eventId}_${receipt.deviceKey}` });
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    };
  });
}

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
