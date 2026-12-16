const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || "countdown-manager-97932";
const ACCESS_TOKEN = process.env.GOOGLE_OAUTH_ACCESS_TOKEN;
const FIRESTORE_ROOT = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents`;
const FCM_ENDPOINT = `https://fcm.googleapis.com/v1/projects/${PROJECT_ID}/messages:send`;

if (!ACCESS_TOKEN) throw new Error("GOOGLE_OAUTH_ACCESS_TOKEN is missing.");

async function googleFetch(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${ACCESS_TOKEN}`,
      "Content-Type": "application/json",
      ...(options.headers || {})
    }
  });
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
function decodeFields(fields = {}) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]));
}
function encodeValue(value) {
  if (value === null || value === undefined) return { nullValue: null };
  if (typeof value === "string") return { stringValue: value };
  if (typeof value === "boolean") return { booleanValue: value };
  if (typeof value === "number") return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encodeValue) } };
  return { mapValue: { fields: encodeFields(value) } };
}
function encodeFields(fields) {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, encodeValue(value)]));
}
function istParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}
function parseTaskDeadline(task) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(task.date || "")) return NaN;

  const rawTime = String(task.time || "").trim();
  let hours;
  let minutes;
  const twelveHour = rawTime.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/i);
  const twentyFourHour = rawTime.match(/^(\d{1,2}):(\d{2})$/);

  if (twelveHour) {
    hours = Number(twelveHour[1]);
    minutes = Number(twelveHour[2]);
    const meridiem = twelveHour[3].toUpperCase();
    if (hours < 1 || hours > 12 || minutes > 59) return NaN;
    if (meridiem === "AM") hours = hours === 12 ? 0 : hours;
    else hours = hours === 12 ? 12 : hours + 12;
  } else if (twentyFourHour) {
    hours = Number(twentyFourHour[1]);
    minutes = Number(twentyFourHour[2]);
    if (hours > 23 || minutes > 59) return NaN;
  } else {
    return NaN;
  }

  // Firestore may contain either 12-hour values (e.g. "10:00 AM") or 24-hour values ("10:00").
  // Interpret both as India Standard Time for this release.
  const normalizedTime = `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  return new Date(`${task.date}T${normalizedTime}:00+05:30`).getTime();
}
function remainingText(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(total / 86400);
  const h = Math.floor((total % 86400) / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  return `${d}d ${String(h).padStart(2,"0")}h ${String(m).padStart(2,"0")}m ${String(sec).padStart(2,"0")}s remaining`;
}
async function listTasks() {
  const result = await googleFetch(`${FIRESTORE_ROOT}:runQuery`, {
    method: "POST",
    body: JSON.stringify({ structuredQuery: { from: [{ collectionId: "tasks", allDescendants: true }] } })
  });
  return result.filter(row => row.document?.name).map(row => ({
    path: row.document.name,
    fields: decodeFields(row.document.fields || {})
  }));
}
async function readUserTokens(uid) {
  const user = await googleFetch(`${FIRESTORE_ROOT}/users/${encodeURIComponent(uid)}`);
  return user.fields?.fcmTokens ? decodeValue(user.fields.fcmTokens) : [];
}
async function patchTask(path, updates) {
  const params = new URLSearchParams();
  for (const field of Object.keys(updates)) params.append("updateMask.fieldPaths", field);
  await googleFetch(`${`https://firestore.googleapis.com/v1/${path}`}?${params}`, {
    method: "PATCH", body: JSON.stringify({ fields: encodeFields(updates) })
  });
}
async function sendPush(token, title, body, tag) {
  await googleFetch(FCM_ENDPOINT, {
    method: "POST",
    body: JSON.stringify({
      message: {
        token,
        data: { title, body, tag, url: "./" },
        webpush: { headers: { TTL: "3600", Urgency: "high" } }
      }
    })
  });
}
async function notifyTask(tokens, title, body, tag) {
  const results = await Promise.allSettled(tokens.map(token => sendPush(token, title, body, tag)));
  const failures = results.filter(result => result.status === "rejected");
  for (const failure of failures) console.error("FCM send failed:", String(failure.reason?.message || failure.reason).slice(0, 400));
  if (failures.length === results.length && failures.length) throw failures[0].reason;
  return results.length - failures.length;
}

const now = new Date();
const nowMs = now.getTime();
const ist = istParts(now);
const todayIST = `${ist.year}-${ist.month}-${ist.day}`;
const minuteOfDay = Number(ist.hour) * 60 + Number(ist.minute);
const inDailyWindow = minuteOfDay >= 720 && minuteOfDay < 735; // 12:00–12:15 PM IST catch-up window; run-once marker prevents repeats.
const rows = await listTasks();
let sent = 0;
let skipped = 0;

for (const row of rows) {
  const task = row.fields;
  const pathParts = row.path.split("/documents/")[1]?.split("/") || [];
  const usersIndex = pathParts.indexOf("users");
  const uid = usersIndex >= 0 ? pathParts[usersIndex + 1] : null;
  if (!uid || !task.id || task.completed === true) { skipped++; continue; }
  const deadline = parseTaskDeadline(task);
  if (!Number.isFinite(deadline)) { skipped++; continue; }
  let tokens;
  try { tokens = await readUserTokens(uid); } catch { skipped++; continue; }
  if (!Array.isArray(tokens) || !tokens.length) { skipped++; continue; }

  const remaining = deadline - nowMs;
  const updates = {};
  const titleBase = task.name || "Your task";
  try {
    if (inDailyWindow && remaining > 0 && task.serverDailySentDate !== todayIST) {
      const delivered = await notifyTask(tokens, `Daily countdown: ${titleBase}`, remainingText(remaining), `countdown-daily-${todayIST}-${task.id}`);
      if (delivered) { updates.serverDailySentDate = todayIST; sent += delivered; }
    }

    // Reminder flags are respected. Each stage has its own server-side once-only marker.
    if (remaining <= 0 && remaining >= -6 * 60 * 60 * 1000 && task.remindAtDeadline !== false && task.serverNotifiedDeadline !== true && task.notified !== true) {
      const delivered = await notifyTask(tokens, "Countdown deadline reached", `${titleBase} is now overdue.`, `countdown-deadline-${task.id}`);
      if (delivered) { updates.serverNotifiedDeadline = true; sent += delivered; }
    } else if (remaining > 0 && remaining <= 10 * 60 * 1000 && task.remindTenMinutes !== false && task.serverNotifiedTenMinutes !== true && task.notifiedTenMinutes !== true) {
      const delivered = await notifyTask(tokens, "Coming up in 10 minutes", `${titleBase} is almost due.`, `countdown-10m-${task.id}`);
      if (delivered) { updates.serverNotifiedTenMinutes = true; sent += delivered; }
    } else if (remaining > 10 * 60 * 1000 && remaining <= 60 * 60 * 1000 && task.remindOneHour !== false && task.serverNotifiedOneHour !== true && task.notifiedOneHour !== true) {
      const delivered = await notifyTask(tokens, "Coming up in 1 hour", `${titleBase} is scheduled soon.`, `countdown-1h-${task.id}`);
      if (delivered) { updates.serverNotifiedOneHour = true; sent += delivered; }
    } else if (remaining > 60 * 60 * 1000 && remaining <= 24 * 60 * 60 * 1000 && task.remindOneDay !== false && task.serverNotifiedOneDay !== true && task.notifiedOneDay !== true) {
      const delivered = await notifyTask(tokens, "Coming up in 1 day", `${titleBase} is scheduled within 24 hours.`, `countdown-1d-${task.id}`);
      if (delivered) { updates.serverNotifiedOneDay = true; sent += delivered; }
    }
    if (Object.keys(updates).length) await patchTask(row.path, updates);
  } catch (error) {
    console.error(`Reminder delivery failed for task ${task.id}:`, error.message);
  }
}
console.log(JSON.stringify({ checked: rows.length, sent, skipped, dailyWindow: inDailyWindow, dateIST: todayIST }));
