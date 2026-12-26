import { initializeApp } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInAnonymously } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js";
import { getFirestore, collection, doc, getDocs, setDoc, deleteDoc, arrayUnion } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-firestore.js";
import { getMessaging, getToken, onMessage, isSupported } from "https://www.gstatic.com/firebasejs/13.4.0/firebase-messaging.js";

const firebaseConfig = {
  apiKey: "AIzaSyCPFGiTyGRHMNo0LZYgazkrxFjImPfX1S8",
  authDomain: "countdown-manager-97932.firebaseapp.com",
  projectId: "countdown-manager-97932",
  storageBucket: "countdown-manager-97932.firebasestorage.app",
  messagingSenderId: "989573101662",
  appId: "1:989573101662:web:91dee6552cd845ff539ccf",
  measurementId: "G-8KJ8MYGW73"
};
const VAPID_KEY = "BOSjoNXAvCvWQGaNAG0UGyB2Ibvp1AuR9ZQwnaPd18AitVriTW7tSIC_FSyMqa_XDLbeAAqCwAaszswQBjYA6L0";
const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
let messagingPromise;

function waitForAuth() {
  return new Promise((resolve, reject) => {
    const stop = onAuthStateChanged(auth, user => { stop(); resolve(user); }, error => { stop(); reject(error); });
  });
}
async function ensureUser() {
  let user = auth.currentUser || await waitForAuth();
  if (!user) {
    const credential = await signInAnonymously(auth);
    user = credential.user;
  }
  return user;
}
function taskRef(uid, taskId) {
  return doc(db, "users", uid, "tasks", String(taskId));
}
async function enableCloudSync(localTasks = []) {
  const user = await ensureUser();
  const remoteSnapshot = await getDocs(collection(db, "users", user.uid, "tasks"));
  const merged = new Map();
  remoteSnapshot.forEach(snapshot => merged.set(snapshot.id, { ...snapshot.data(), id: snapshot.id }));
  // Local data wins on duplicate IDs; cloud-only tasks are retained during first migration.
  for (const task of localTasks) merged.set(String(task.id), task);
  const result = [...merged.values()];
  localStorage.setItem("countdown-manager.cloud-sync", "enabled");
  try {
    await syncTasks(result);
    return result;
  } catch (error) {
    localStorage.removeItem("countdown-manager.cloud-sync");
    throw error;
  }
}
async function syncTasks(tasks = []) {
  if (localStorage.getItem("countdown-manager.cloud-sync") !== "enabled") return;
  const user = await ensureUser();
  const stamp = new Date().toISOString();
  await Promise.all(tasks.map(task => setDoc(taskRef(user.uid, task.id), {
    ...task,
    id: String(task.id),
    updatedAt: stamp
  }, { merge: true })));
}
async function deleteTasks(taskIds = []) {
  if (localStorage.getItem("countdown-manager.cloud-sync") !== "enabled") return;
  const user = await ensureUser();
  await Promise.all(taskIds.map(id => deleteDoc(taskRef(user.uid, id))));
}
async function flushPushReceipts(user) {
  if (!("indexedDB" in window)) return 0;
  const receipts = await new Promise((resolve, reject) => {
    const request = indexedDB.open("countdown-manager-push", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("receipts", { keyPath: "eventId_deviceKey" });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("receipts", "readonly");
      const get = tx.objectStore("receipts").getAll();
      get.onsuccess = () => { const rows = get.result || []; db.close(); resolve(rows); };
      get.onerror = () => { db.close(); reject(get.error); };
    };
  });
  let synced = 0;
  for (const receipt of receipts) {
    try {
      await setDoc(taskRef(user.uid, receipt.taskId), {
        serverReminderAcks: arrayUnion({ eventId: receipt.eventId, deviceKey: receipt.deviceKey, receivedAt: receipt.receivedAt })
      }, { merge: true });
      await new Promise((resolve, reject) => {
        const request = indexedDB.open("countdown-manager-push", 1);
        request.onsuccess = () => {
          const db = request.result, tx = db.transaction("receipts", "readwrite");
          tx.objectStore("receipts").delete(receipt.eventId_deviceKey);
          tx.oncomplete = () => { db.close(); resolve(); };
          tx.onerror = () => { db.close(); reject(tx.error); };
        };
        request.onerror = () => reject(request.error);
      });
      synced++;
    } catch (error) { console.warn("Could not sync a background push receipt:", error); }
  }
  return synced;
}

async function registerPush() {
  if (Notification.permission !== "granted") throw new Error("Notification permission is not granted.");
  const user = await ensureUser();
  await flushPushReceipts(user);
  if (!(await isSupported())) throw new Error("Firebase Messaging is not supported in this browser.");
  if (!messagingPromise) messagingPromise = Promise.resolve(getMessaging(app));
  const messaging = await messagingPromise;
  const registration = await navigator.serviceWorker.ready;
  const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: registration });
  if (!token) throw new Error("Could not create a push token. Check browser notification and site settings.");
  await setDoc(doc(db, "users", user.uid), { fcmTokens: arrayUnion(token), pushUpdatedAt: new Date().toISOString() }, { merge: true });
  localStorage.setItem("countdown-manager.push-ready", "yes");
  onMessage(messaging, payload => {
    const title = payload.data?.title || "Countdown Manager";
    const body = payload.data?.body || "You have a countdown reminder.";
    registration.showNotification(title, {
      body,
      icon: "./assets/icons/icon-192.png",
      badge: "./assets/icons/icon-192.png",
      tag: payload.data?.tag || `countdown-foreground-${Date.now()}`,
      renotify: false,
      data: { url: payload.data?.url || "./" }
    }).then(async () => {
      const data = payload.data || {};
      if (data.eventId && data.taskId && data.deviceKey) {
        try { await setDoc(taskRef(user.uid, data.taskId), { serverReminderAcks: arrayUnion({ eventId: data.eventId, deviceKey: data.deviceKey, receivedAt: new Date().toISOString() }) }, { merge: true }); }
        catch (error) { console.warn("Could not sync foreground push receipt:", error); }
      }
    });
  });
  return true;
}

window.CMCloud = {
  enabled: () => localStorage.getItem("countdown-manager.cloud-sync") === "enabled",
  pushReady: () => localStorage.getItem("countdown-manager.push-ready") === "yes" && Notification.permission === "granted",
  enableCloudSync,
  syncTasks,
  deleteTasks,
  registerPush
};
