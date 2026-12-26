import { createHash } from 'node:crypto';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "countdown-manager-97932";
const ACCESS_TOKEN = process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
const FIRESTORE_ROOT = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const FCM_ENDPOINT = `https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`;
const RETRY_MS = 5 * 60 * 1000;
const EXPIRY_MS = 24 * 60 * 60 * 1000;

if (!ACCESS_TOKEN) throw new Error("GOOGLE_OAUTH_ACCESS_TOKEN is missing.");

async function googleFetch(url, options = {}) {
  const response = await fetch(url, { ...options, headers: { Authorization: `Bearer ${ACCESS_TOKEN}`, "Content-Type": "application/json", ...(options.headers || {}) } });
  const body = await response.text();
  if (!response.ok) throw new Error(`Google API ${response.status}: ${body.slice(0, 900)}`);
  return body ? JSON.parse(body) : {};
}
function decodeValue(value) {
  if (value.stringValue !== undefined) return value.stringValue;
  if (value.booleanValue !== undefined) return value.booleanValue;
  if (value.integerValue !== undefined) return Number(value.integerValue);
  if (value.doubleValue !== undefined) return Number(value.doubleValue);
  if (value.timestampValue !== undefined) return value.timestampValue;
  if (value.arrayValue) return (value.arrayValue.values || []).map(decodeValue);
  if (value.mapValue) return decodeFields(value.mapValue.fields || {});
  return null;
}
function decodeFields(fields = {}) { return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)])); }
function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(value) } };
}
function encodeFields(fields) { return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, encodeValue(value)])); }
function istParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}
function parseTaskDeadline(task) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(task.date || "") || !/^\d{2}:\d{2}$/.test(task.time || "")) return NaN;
  return new Date(`${task.date}T${task.time}:00+05:30`).getTime();
}
function remainingText(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400), h = Math.floor((total % 86400) / 3600), m = Math.floor((total % 3600) / 60), sec = total % 60;
  return `${d}d ${String(h).padStart(2,"0")}h ${String(m).padStart(2,"0")}m ${String(sec).padStart(2,"0")}s remaining`;
}
async function listTasks() {
  const result = await googleFetch(`${FIRESTORE_ROOT}:runQuery`, { method: "POST", body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "tasks", allDescendants: true }] } }) });
  return result.filter(row => row.document?.name).map(row => ({ path: row.document.name, fields: decodeFields(row.document.fields || {}) }));
}
async function readUserTokens(uid) {
  const user = await googleFetch(`${FIRESTORE_ROOT}/users/${encodeURIComponent(uid)}`);
  return user.fields?.fcmTokens ? decodeValue(user.fields.fcmTokens) : [];
}
async function patchTask(path, updates) {
  const params = new URLSearchParams();
  for (const field of Object.keys(updates)) params.append("updateMask.fieldPaths", field);
  await googleFetch(`https://firestore.googleapis.com/v1/${path}?${params}`, { method: "PATCH", body: JSON.stringify({ fields: encodeFields(updates) }) });
}
function deviceKey(token) { return createHash("sha256").update(token).digest("hex").slice(0, 20); }
async function sendPush(token, event, taskId, key) {
  await googleFetch(FCM_ENDPOINT, { method: "POST", body: JSON.stringify({ message: {
    token,
    data: { title: event.title, body: event.body, tag: event.tag, url: "./", eventId: event.id, taskId: String(taskId), deviceKey: key },
    webpush: { headers: { TTL: String(Math.max(60, Math.floor((event.expiresAt - Date.now()) / 1000))), Urgency: "high" } }
  } }) });
}
function buildDueEvents(task, taskId, remaining, nowMs, todayIST) {
  const events = [];
  const add = (id, type, title, body, tag, expiresAt) => events.push({ id, type, title, body, tag, createdAt: nowMs, expiresAt, attempts: [] });
  if (remaining > 0 && Number(istParts(new Date(nowMs)).hour) >= 12 && task.serverDailySentDate !== todayIST) {
    add(`daily-${todayIST}-${taskId}`, "daily", `Daily countdown: ${task.name || "Your task"}`, remainingText(remaining), `countdown-daily-${todayIST}-${taskId}`, nowMs + EXPIRY_MS);
  }
  if (remaining <= 0 && task.remindAtDeadline !== false && task.serverNotifiedDeadline !== true && task.notified !== true) {
    add(`deadline-${taskId}`, "deadline", "Countdown deadline reached", `${task.name || "Your task"} is now overdue.`, `countdown-deadline-${taskId}`, nowMs + EXPIRY_MS);
  } else if (remaining > 0 && remaining <= 10 * 60 * 1000 && task.remindTenMinutes !== false && task.serverNotifiedTenMinutes !== true && task.notifiedTenMinutes !== true) {
    add(`10m-${taskId}`, "10m", "Coming up in 10 minutes", `${task.name || "Your task"} is almost due.`, `countdown-10m-${taskId}`, nowMs + EXPIRY_MS);
  } else if (remaining > 10 * 60 * 1000 && remaining <= 60 * 60 * 1000 && task.remindOneHour !== false && task.serverNotifiedOneHour !== true && task.notifiedOneHour !== true) {
    add(`1h-${taskId}`, "1h", "Coming up in 1 hour", `${task.name || "Your task"} is scheduled soon.`, `countdown-1h-${taskId}`, nowMs + EXPIRY_MS);
  } else if (remaining > 60 * 60 * 1000 && remaining <= 24 * 60 * 60 * 1000 && task.remindOneDay !== false && task.serverNotifiedOneDay !== true && task.notifiedOneDay !== true) {
    add(`1d-${taskId}`, "1d", "Coming up in 1 day", `${task.name || "Your task"} is scheduled within 24 hours.`, `countdown-1d-${taskId}`, nowMs + EXPIRY_MS);
  }
  return events;
}
function markEventComplete(updates, event, todayIST) {
  if (event.type === "daily") updates.serverDailySentDate = todayIST;
  if (event.type === "deadline") updates.serverNotifiedDeadline = true;
  if (event.type === "10m") updates.serverNotifiedTenMinutes = true;
  if (event.type === "1h") updates.serverNotifiedOneHour = true;
  if (event.type === "1d") updates.serverNotifiedOneDay = true;
}

const now = new Date(), nowMs = now.getTime(), ist = istParts(now);
const todayIST = `${ist.year}-${ist.month}-${ist.day}`;
const rows = await listTasks();
let accepted = 0, acknowledged = 0, expired = 0, skipped = 0, failed = 0;

for (const row of rows) {
  const task = row.fields;
  const parts = row.path.split("/documents/")[1]?.split("/") || [];
  const usersIndex = parts.indexOf("users"), uid = usersIndex >= 0 ? parts[usersIndex + 1] : null;
  if (!uid || !task.id || task.completed === true) { skipped++; continue; }
  const deadline = parseTaskDeadline(task);
  if (!Number.isFinite(deadline)) { skipped++; continue; }
  let tokens;
  try { tokens = await readUserTokens(uid); } catch (error) { console.error(`Could not read tokens for ${uid}:`, error.message); failed++; continue; }
  if (!Array.isArray(tokens) || !tokens.length) { skipped++; continue; }

  const updates = {};
  const acks = Array.isArray(task.serverReminderAcks) ? task.serverReminderAcks : [];
  let queue = Array.isArray(task.serverPendingReminders) ? task.serverPendingReminders : [];
  const due = buildDueEvents(task, task.id, deadline - nowMs, nowMs, todayIST);
  for (const candidate of due) if (!queue.some(item => item.id === candidate.id)) queue.push(candidate);

  const retained = [];
  for (const event of queue) {
    const deviceKeys = tokens.map(deviceKey);
    const eventAcks = acks.filter(ack => ack.eventId === event.id);
    const ackedKeys = new Set(eventAcks.map(ack => ack.deviceKey));
    const allAcked = deviceKeys.length > 0 && deviceKeys.every(key => ackedKeys.has(key));
    if (allAcked) {
      markEventComplete(updates, event, todayIST);
      acknowledged++;
      continue;
    }
    if (nowMs >= Number(event.expiresAt || 0)) {
      markEventComplete(updates, event, todayIST);
      expired++;
      continue;
    }
    const attempts = Array.isArray(event.attempts) ? event.attempts : [];
    for (const token of tokens) {
      const key = deviceKey(token);
      if (ackedKeys.has(key)) continue;
      const previous = attempts.find(item => item.deviceKey === key);
      if (previous?.lastAttemptAt && nowMs - previous.lastAttemptAt < RETRY_MS) continue;
      try {
        await sendPush(token, event, task.id, key);
        const old = attempts.findIndex(item => item.deviceKey === key);
        const next = { deviceKey: key, lastAttemptAt: nowMs, acceptedAt: nowMs, attempts: (previous?.attempts || 0) + 1 };
        if (old >= 0) attempts[old] = next; else attempts.push(next);
        accepted++;
      } catch (error) {
        const old = attempts.findIndex(item => item.deviceKey === key);
        const next = { deviceKey: key, lastAttemptAt: nowMs, attempts: (previous?.attempts || 0) + 1, lastError: String(error.message).slice(0, 180) };
        if (old >= 0) attempts[old] = next; else attempts.push(next);
        failed++;
        console.error(`Push failed for task ${task.id} (${key}):`, error.message);
      }
    }
    event.attempts = attempts;
    retained.push(event);
  }
  // Keep a bounded queue; completed/expired event IDs are represented by the legacy once-only markers.
  updates.serverPendingReminders = retained.slice(-30);
  // Acknowledgements are consumed once the associated event is no longer pending.
  const pendingIds = new Set(updates.serverPendingReminders.map(item => item.id));
  updates.serverReminderAcks = acks.filter(ack => pendingIds.has(ack.eventId)).slice(-100);
  if (Object.keys(updates).length) {
    try { await patchTask(row.path, updates); }
    catch (error) { console.error(`Could not save reminder state for task ${task.id}:`, error.message); failed++; }
  }
}
console.log(JSON.stringify({ checked: rows.length, fcmAccepted: accepted, deviceAcknowledged: acknowledged, expired, failed, skipped, retryEveryMinutes: 5, expiryHours: 24, dateIST: todayIST }));
