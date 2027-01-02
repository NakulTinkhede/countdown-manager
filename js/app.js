const STORAGE_KEY = "countdown-manager.tasks.v1";
const DAILY_NOTIFICATION_KEY = "countdown-manager.daily-notifications.v1";
const $ = (selector) => document.querySelector(selector);
const taskList = $("#taskList");
const dialog = $("#taskDialog");
const form = $("#taskForm");
let tasks = loadTasks();

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  const themeMeta = document.getElementById("themeColorMeta");
  if (themeMeta) themeMeta.setAttribute("content", theme === "dark" ? "#151522" : "#f7f8fc");
  localStorage.setItem("countdown-manager.theme", theme);
  const button = $("#themeButton");
  const isDark = theme === "dark";
  button.textContent = isDark ? "☀" : "☾";
  button.title = isDark ? "Switch to light theme" : "Switch to dark theme";
  button.setAttribute("aria-label", button.title);
}
function toggleTheme() {
  applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark");
}
function updateLiveClock() {
  const now = new Date();
  $("#todayLabel").textContent = new Intl.DateTimeFormat(undefined, {
    weekday: "long", day: "numeric", month: "short", year: "numeric"
  }).format(now);
  $("#liveClock").textContent = new Intl.DateTimeFormat(undefined, {
    hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: true
  }).format(now);
}
applyTheme(localStorage.getItem("countdown-manager.theme") || "light");
const APP_VERSION = document.querySelector('meta[name="app-version"]')?.content || "1.5.7";
const splashVersion = document.getElementById("splashVersion");
if (splashVersion) splashVersion.textContent = `v${APP_VERSION}`;
updateLiveClock();
setInterval(updateLiveClock, 1000);
let activeFilter = "all";
let toastTimer;
let selectionMode = false;
const selectedTaskIds = new Set();
let lastDeletedTasks = null;
let undoTimer = null;
let currentView = "list";
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedCalendarDate = dateKey(new Date());
let datePickerMonth = new Date();
let timePickerState = { hour: 8, minute: 30, period: "PM", step: "hour" };

function loadTasks() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
    return Array.isArray(saved) ? saved : [];
  } catch { return []; }
}
function saveTasks() {
  const stamp = new Date().toISOString();
  tasks = tasks.map(task => ({ ...task, updatedAt: stamp }));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
  window.CMCloud?.syncTasks(tasks).catch(error => console.warn("Cloud task sync failed:", error));
}
function makeId() {
  return window.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}
function targetDate(task) {
  return new Date(`${task.date}T${task.time}:00`);
}
function pad(value) { return String(value).padStart(2, "0"); }
function escapeHTML(value = "") {
  return String(value).replace(/[&<>"']/g, char => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  })[char]);
}
function formatDate(date) {
  return new Intl.DateTimeFormat(undefined, {
    weekday:"short", day:"numeric", month:"short", year:"numeric",
    hour:"numeric", minute:"2-digit"
  }).format(date);
}
function showToast(message, actionLabel = "", actionHandler = null) {
  const toast = $("#toast");
  const messageNode = $("#toastMessage");
  const actionButton = $("#toastAction");
  messageNode.textContent = message;
  actionButton.hidden = !actionLabel || typeof actionHandler !== "function";
  actionButton.textContent = actionLabel;
  actionButton.onclick = actionHandler;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
    actionButton.hidden = true;
    actionButton.onclick = null;
  }, actionLabel ? 8000 : 2800);
}
function requestNotificationPermission() {
  if (!("Notification" in window)) {
    showToast("Notifications are not supported by this browser.");
    return;
  }
  if (Notification.permission === "granted") {
    showAppNotification("Countdown Manager is ready", "Notifications are enabled on this device.", `countdown-test-${Date.now()}`);
    if (window.CMCloud?.enabled()) window.CMCloud.registerPush().then(() => showToast("Background push is registered on this device.")).catch(error => showToast(error.message));
    else showToast("Test notification sent. Enable Cloud Sync for closed-app reminders.");
    return;
  }
  Notification.requestPermission().then(permission => {
    updateNotificationButton();
    if (permission === "granted") {
      showToast("Notifications enabled. A test alert is on its way.");
      showAppNotification("Countdown Manager is ready", "You'll receive your enabled countdown reminders.", `countdown-test-${Date.now()}`);
      if (window.CMCloud?.enabled()) window.CMCloud.registerPush().catch(error => showToast(error.message));
    } else showToast("Notification permission was not granted.");
  });
}
function updateNotificationButton() {
  const button = $("#notifyButton");
  if (!("Notification" in window)) {
    button.title = "Notifications not supported";
    button.textContent = "♧";
  } else if (Notification.permission === "granted") {
    button.title = "Notifications enabled — click to send a test";
    button.textContent = "♧";
    button.classList.add("permission-granted");
  } else {
    button.title = "Enable notifications";
    button.textContent = "♧";
    button.classList.remove("permission-granted");
  }
}
async function showAppNotification(title, body, tag) {
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const options = {
    body, icon: "./assets/icons/icon-192.png", badge: "./assets/icons/icon-192.png",
    tag, renotify: false
  };
  try {
    const registration = await navigator.serviceWorker?.getRegistration();
    if (registration?.showNotification) await registration.showNotification(title, options);
    else new Notification(title, options);
  } catch (error) { console.warn("Could not display notification:", error); }
}
function getIndiaDateTimeParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23"
  }).formatToParts(date);
  return Object.fromEntries(parts.filter(part => part.type !== "literal").map(part => [part.type, part.value]));
}
function formatRemainingForNotification(task, now = Date.now()) {
  const totalSeconds = Math.max(0, Math.floor((targetDate(task).getTime() - now) / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s remaining`;
}
function checkDailyCountdownNotifications(now = new Date()) {
  // Once cloud push is enabled, the GitHub worker owns the daily schedule to avoid duplicate local + push alerts.
  if (window.CMCloud?.pushReady()) return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const parts = getIndiaDateTimeParts(now);
  const minuteOfDay = Number(parts.hour) * 60 + Number(parts.minute);
  // A short catch-up window accommodates delayed 5-minute scheduler runs.
  if (minuteOfDay < 720 || minuteOfDay >= 735) return;
  const dateKey = `${parts.year}-${parts.month}-${parts.day}`;
  let sent = {};
  try { sent = JSON.parse(localStorage.getItem(DAILY_NOTIFICATION_KEY) || "{}"); } catch { sent = {}; }
  for (const task of tasks) {
    if (task.completed || targetDate(task).getTime() <= now.getTime()) continue;
    if (sent[task.id] === dateKey) continue;
    sent[task.id] = dateKey;
    const remaining = formatRemainingForNotification(task, now.getTime());
    showAppNotification(`Daily countdown: ${task.name}`, remaining, `countdown-daily-${dateKey}-${task.id}`);
  }
  localStorage.setItem(DAILY_NOTIFICATION_KEY, JSON.stringify(sent));
}

function checkDeadlines() {
  const now = Date.now();
  let changed = false;
  for (const task of tasks) {
    if (task.completed) continue;
    const remaining = new Date(`${task.date}T${task.time}:00`).getTime() - now;
    if (remaining <= 0) {
      // Reaching the deadline makes a task overdue, not automatically completed.
      // Completion is now an explicit user action so overdue tasks remain trackable.
      if (task.remindAtDeadline !== false && !task.notified) {
        task.notified = true;
        changed = true;
        showAppNotification("Countdown deadline reached", `${task.name} is now overdue.`, `countdown-due-${task.id}`);
        showToast(`Deadline reached: ${task.name}`);
      }
      continue;
    }
    if (task.remindOneDay !== false && remaining <= 24 * 60 * 60 * 1000 && remaining > 60 * 60 * 1000 && !task.notifiedOneDay) {
      task.notifiedOneDay = true;
      changed = true;
      showAppNotification("Coming up in 1 day", `${task.name} is scheduled for ${formatDate(new Date(`${task.date}T${task.time}:00`))}.`, `countdown-1d-${task.id}`);
    }
    if (task.remindOneHour !== false && remaining <= 60 * 60 * 1000 && remaining > 10 * 60 * 1000 && !task.notifiedOneHour) {
      task.notifiedOneHour = true;
      changed = true;
      showAppNotification("Coming up in 1 hour", `${task.name} is scheduled for ${formatDate(new Date(`${task.date}T${task.time}:00`))}.`, `countdown-1h-${task.id}`);
    }
    if (task.remindTenMinutes !== false && remaining <= 10 * 60 * 1000 && !task.notifiedTenMinutes) {
      task.notifiedTenMinutes = true;
      changed = true;
      showAppNotification("Coming up in 10 minutes", `${task.name} is almost due.`, `countdown-10m-${task.id}`);
    }
  }
  if (changed) saveTasks();
  checkDailyCountdownNotifications(new Date(now));
  render();
}
function countdownParts(task, now = Date.now()) {
  const remaining = Math.max(0, targetDate(task).getTime() - now);
  const totalSeconds = Math.floor(remaining / 1000);
  return {
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60
  };
}
function countdownMarkup(task) {
  const p = countdownParts(task);
  return `<div class="countdown" aria-label="${p.days} days, ${p.hours} hours, ${p.minutes} minutes, ${p.seconds} seconds">
    ${[["days",p.days],["hours",p.hours],["mins",p.minutes],["secs",p.seconds]].map(([label,value]) =>
      `<div class="time-unit"><strong>${pad(value)}</strong><span>${label}</span></div>`).join("")}
  </div>`;
}
function overdueElapsedText(task, now = Date.now()) {
  const elapsedSeconds = Math.max(0, Math.floor((now - targetDate(task).getTime()) / 1000));
  const days = Math.floor(elapsedSeconds / 86400);
  const hours = Math.floor((elapsedSeconds % 86400) / 3600);
  const minutes = Math.floor((elapsedSeconds % 3600) / 60);
  const seconds = elapsedSeconds % 60;
  return `${days}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`;
}
function updateCountdownDisplays() {
  const now = Date.now();
  document.querySelectorAll(".task-card[data-task-id]").forEach(card => {
    const task = tasks.find(item => String(item.id) === card.dataset.taskId);
    if (!task || task.completed) return;
    const deadline = targetDate(task).getTime();
    if (deadline <= now) {
      const timer = card.querySelector(".overdue-elapsed");
      if (timer) timer.textContent = overdueElapsedText(task, now);
      return;
    }
    const countdown = card.querySelector(".countdown");
    if (countdown) countdown.outerHTML = countdownMarkup(task);
  });
}
function isSameLocalDay(a, b) {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}
function getVisibleTasks() {
  const query = $("#searchInput").value.trim().toLowerCase();
  const category = $("#categoryFilter").value;
  const now = Date.now();
  const today = new Date();
  const filtered = tasks.filter(task => {
    const deadline = targetDate(task).getTime();
    const overdue = !task.completed && deadline <= now;
    const matchesFilter = activeFilter === "all" ||
      (activeFilter === "active" && !task.completed && !overdue) ||
      (activeFilter === "completed" && task.completed) ||
      (activeFilter === "overdue" && overdue) ||
      (activeFilter === "today" && !task.completed && !overdue && isSameLocalDay(targetDate(task), today)) ||
      (activeFilter === "upcoming" && !task.completed && targetDate(task) > today && !isSameLocalDay(targetDate(task), today));
    const matchesSearch = `${task.name} ${task.description || ""} ${task.category}`.toLowerCase().includes(query);
    const matchesCategory = category === "all" || task.category === category;
    return matchesFilter && matchesSearch && matchesCategory;
  });
  const sortMode = $("#sortSelect").value;
  return filtered.sort((a, b) => {
    const dateDiff = targetDate(a) - targetDate(b);
    if (sortMode === "nearest") return dateDiff;
    if (sortMode === "farthest") return -dateDiff;
    if (sortMode === "newest") return new Date(b.createdAt || 0) - new Date(a.createdAt || 0);
    if (sortMode === "oldest") return new Date(a.createdAt || 0) - new Date(b.createdAt || 0);
    if (sortMode === "az") return a.name.localeCompare(b.name, undefined, {sensitivity:"base"});
    return dateDiff;
  });
}

function themeSelectIcon(select, option) {
  const value = String(option?.value || "").toLowerCase();
  const text = String(option?.textContent || "").trim().toLowerCase();
  if (select.id === "sortSelect") {
    const icons = {
      nearest: "◷",
      farthest: "◴",
      newest: "✦",
      oldest: "◌",
      az: "Aa"
    };
    return icons[value] || "↕";
  }
  if (select.id === "categoryFilter") {
    if (value === "all") return "▦";
    if (value === "college" || text === "college") return "▤";
    if (value === "personal" || text === "personal") return "♙";
    if (value === "other" || text === "other") return "◇";
    return "◆";
  }
  return "•";
}
function setupThemeSelect(select) {
  if (!select || select.dataset.themeSelectReady === "true") return;
  select.dataset.themeSelectReady = "true";
  select.classList.add("filter-select-native");
  select.setAttribute("aria-hidden","true");
  select.tabIndex = -1;

  const wrapper = document.createElement("div");
  wrapper.className = "theme-select";
  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.className = "theme-select-trigger";
  trigger.setAttribute("aria-haspopup","listbox");
  trigger.setAttribute("aria-expanded","false");
  const triggerIcon = document.createElement("span");
  triggerIcon.className = "theme-select-icon";
  triggerIcon.setAttribute("aria-hidden","true");
  const label = document.createElement("span");
  label.className = "theme-select-label";
  const chevron = document.createElement("span");
  chevron.className = "theme-select-chevron";
  chevron.setAttribute("aria-hidden","true");
  chevron.textContent = "⌄";
  trigger.append(triggerIcon,label,chevron);

  const menu = document.createElement("div");
  menu.className = "theme-select-menu";
  menu.setAttribute("role","listbox");
  wrapper.append(trigger,menu);
  select.insertAdjacentElement("afterend",wrapper);

  function close() {
    wrapper.classList.remove("open");
    trigger.setAttribute("aria-expanded","false");
  }
  function refresh() {
    const selected = [...select.options].find(option => option.value === select.value) || select.options[0];
    triggerIcon.textContent = themeSelectIcon(select, selected);
    label.textContent = selected ? selected.textContent : "";
    menu.innerHTML = "";
    [...select.options].forEach(option => {
      const item = document.createElement("button");
      item.type = "button";
      item.className = "theme-select-option";
      item.setAttribute("role","option");
      item.setAttribute("aria-selected",String(option.value === select.value));
      const icon = document.createElement("span");
      icon.className = "theme-select-icon";
      icon.setAttribute("aria-hidden","true");
      icon.textContent = themeSelectIcon(select, option);
      const name = document.createElement("span");
      name.className = "theme-select-option-label";
      name.textContent = option.textContent;
      const content = document.createElement("span");
      content.className = "theme-select-option-content";
      content.append(icon,name);
      const check = document.createElement("span");
      check.className = "option-check";
      check.textContent = "✓";
      check.setAttribute("aria-hidden","true");
      item.append(content,check);
      item.addEventListener("click",() => {
        select.value = option.value;
        select.dispatchEvent(new Event("change",{bubbles:true}));
        refresh();
        close();
        trigger.focus();
      });
      menu.append(item);
    });
  }
  trigger.addEventListener("click",() => {
    const opening = !wrapper.classList.contains("open");
    document.querySelectorAll(".theme-select.open").forEach(node => {
      node.classList.remove("open");
      node.querySelector(".theme-select-trigger")?.setAttribute("aria-expanded","false");
    });
    wrapper.classList.toggle("open",opening);
    trigger.setAttribute("aria-expanded",String(opening));
  });
  trigger.addEventListener("keydown",event => {
    if (event.key === "Escape") close();
    if (event.key === "ArrowDown" || event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      wrapper.classList.add("open");
      trigger.setAttribute("aria-expanded","true");
      menu.querySelector(".theme-select-option")?.focus();
    }
  });
  menu.addEventListener("keydown",event => {
    if (event.key === "Escape") { close(); trigger.focus(); }
  });
  select.addEventListener("change",refresh);
  document.addEventListener("click",event => { if (!wrapper.contains(event.target)) close(); });
  refresh();
  select._refreshThemeSelect = refresh;
}
function refreshThemeSelect(select) {
  select?._refreshThemeSelect?.();
}

function updateCategoryOptions() {
  const select = $("#categoryFilter");
  const selected = select.value || "all";
  const categories = [...new Set(tasks.map(task => task.category).filter(Boolean))].sort((a,b) => a.localeCompare(b));
  select.innerHTML = '<option value="all">All categories</option>' + categories.map(category => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`).join("");
  select.value = categories.includes(selected) ? selected : "all";
  refreshThemeSelect(select);
}
function updateFilterCounts() {
  const now = Date.now();
  const today = new Date();
  const counts = { all: tasks.length, active: 0, today: 0, upcoming: 0, overdue: 0, completed: 0 };
  tasks.forEach(task => {
    if (task.completed) { counts.completed++; return; }
    const date = targetDate(task);
    const deadline = date.getTime();
    if (deadline <= now) counts.overdue++;
    else if (isSameLocalDay(date, today)) counts.today++;
    else if (date > today) counts.upcoming++;
    if (deadline > now) counts.active++;
  });
  document.querySelectorAll('[data-count-for]').forEach(node => {
    const count = counts[node.dataset.countFor] || 0;
    node.textContent = count;
    node.hidden = count === 0;
    node.setAttribute('aria-label', `${count} ${count === 1 ? 'task' : 'tasks'}`);
  });
}

function animatePillSelection(previousButton, nextButton) {
  if (!previousButton || !nextButton || previousButton === nextButton ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches || !nextButton.animate) return;
  const from = previousButton.getBoundingClientRect();
  const to = nextButton.getBoundingClientRect();
  if (!from.width || !to.width) return;
  const dx = from.left - to.left;
  const dy = from.top - to.top;
  const sx = from.width / to.width;
  const sy = from.height / to.height;
  nextButton.animate([
    { transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})` },
    { transform: 'translate(0, 0) scale(1, 1)' }
  ], { duration: 260, easing: 'cubic-bezier(.22,.8,.25,1)' });
}

function clearFilters() {
  activeFilter = "all";
  $("#searchInput").value = "";
  $("#categoryFilter").value = "all";
  $("#sortSelect").value = "nearest";
  refreshThemeSelect($("#sortSelect"));
  document.querySelectorAll(".filter").forEach(item => item.classList.toggle("active", item.dataset.filter === "all"));
  render();
  showToast("Filters and sorting reset.");
}
function render() {
  const now = Date.now();
  const active = tasks.filter(t => !t.completed && targetDate(t).getTime() > now);
  const completed = tasks.filter(t => t.completed);
  const today = new Date();
  $("#activeCount").textContent = active.length;
  $("#completedCount").textContent = completed.length;
  $("#todayCount").textContent = active.filter(t => {
    const d = targetDate(t);
    return d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
  }).length;
  updateLiveClock();
  updateFilterCounts();

  updateCategoryOptions();
  const visible = getVisibleTasks();
  taskList.innerHTML = visible.map(task => {
    const deadline = targetDate(task);
    const date = formatDate(deadline);
    const overdue = !task.completed && deadline.getTime() <= now;
    const selected = selectedTaskIds.has(task.id);
    return `<article class="task-card ${task.completed ? "completed-card" : ""} ${overdue ? "overdue-card" : ""} ${selected ? "selected-card" : ""}" data-task-id="${escapeHTML(task.id)}">
      <div class="task-top">
        ${selectionMode ? `<label class="task-select-control" aria-label="Select ${escapeHTML(task.name)}"><input class="task-select-checkbox" type="checkbox" data-select-id="${escapeHTML(task.id)}" ${selected ? "checked" : ""}><span></span></label>` : ""}
        <div class="task-main-content"><h3 class="task-title">${escapeHTML(task.name)}</h3>
          ${task.description ? `<p class="task-description">${escapeHTML(task.description)}</p>` : ""}
        </div>
        <span class="category">${escapeHTML(task.category)}</span>
      </div>
      <p class="deadline">◷ &nbsp;${escapeHTML(date)}</p>
      ${task.completed ? `<p class="completed-label">✓ &nbsp;Task marked as completed</p>` : overdue ? `<p class="overdue-label">! &nbsp;Deadline passed — mark complete when finished</p>` : countdownMarkup(task)}
      <div class="task-footer">
        <span class="status ${overdue ? "overdue-status" : ""}">${task.completed ? "Completed" : overdue ? `<span class="overdue-status-dot" aria-hidden="true"></span><span>Overdue</span><span class="overdue-elapsed">${overdueElapsedText(task, now)}</span>` : '<span class="active-status-dot" aria-hidden="true"></span><span>Counting down</span>'}</span>
        <div class="task-actions">
          <button class="small-action" data-action="toggle-complete" data-id="${escapeHTML(task.id)}" type="button">${task.completed ? "Reopen" : "Mark complete"}</button>
          ${!task.completed ? `<button class="small-action" data-action="edit" data-id="${escapeHTML(task.id)}" type="button">Edit</button>` : ""}
          <button class="small-action" data-action="delete" data-id="${escapeHTML(task.id)}" type="button">Delete</button>
        </div>
      </div>
    </article>`;
  }).join("");
  const noTasksAtAll = tasks.length === 0;
  $("#emptyState").classList.toggle("hidden", visible.length > 0);
  if (visible.length === 0) {
    $("#emptyState").querySelector("h3").textContent = noTasksAtAll ? "No countdowns yet" : "No matching countdowns";
    $("#emptyState").querySelector("p").textContent = noTasksAtAll
      ? "Add your first task and start counting down to something important."
      : "Try another search or switch the filter to see your tasks.";
    $("#emptyAddButton").style.display = noTasksAtAll ? "" : "none";
  }
  updateBulkToolbar(visible);
  renderCalendar();
}
function updateBulkToolbar(visibleTasks = getVisibleTasks()) {
  const toolbar = $("#bulkToolbar");
  toolbar.hidden = !selectionMode || currentView === "calendar";
  $("#selectionModeButton").textContent = selectionMode ? "Done selecting" : "Select tasks";
  $("#selectionModeButton").setAttribute("aria-pressed", String(selectionMode));
  const validIds = new Set(tasks.map(task => task.id));
  for (const id of selectedTaskIds) if (!validIds.has(id)) selectedTaskIds.delete(id);
  const count = selectedTaskIds.size;
  $("#selectionCount").textContent = `${count} ${count === 1 ? "task" : "tasks"} selected`;
  $("#bulkDeleteButton").disabled = count === 0;
  $("#selectAllButton").disabled = visibleTasks.length === 0 || visibleTasks.every(task => selectedTaskIds.has(task.id));
  $("#deselectAllButton").disabled = count === 0;
}
function setSelectionMode(enabled) {
  selectionMode = enabled;
  if (!enabled) selectedTaskIds.clear();
  render();
}
function selectVisibleTasks() {
  getVisibleTasks().forEach(task => selectedTaskIds.add(task.id));
  render();
}
function selectTasksByStatus(status) {
  const today = new Date();
  const now = Date.now();
  const matches = tasks.filter(task => {
    const date = targetDate(task);
    if (status === "active") return !task.completed && date.getTime() > now;
    if (status === "completed") return !!task.completed;
    if (status === "due") return !task.completed && date.getTime() > now && isSameLocalDay(date, today);
    return false;
  });
  matches.forEach(task => selectedTaskIds.add(task.id));
  render();
  showToast(`${matches.length} ${matches.length === 1 ? "task" : "tasks"} matched ${status === "due" ? "Due today" : status}.`);
}
function deleteSelectedTasks() {
  const selected = tasks.filter(task => selectedTaskIds.has(task.id));
  if (!selected.length) return;
  const label = selected.length === 1 ? `Delete "${selected[0].name}"?` : `Delete ${selected.length} selected tasks? This cannot be reversed unless you use Undo now.`;
  if (!confirm(label)) return;
  removeTasksWithUndo(selected.map(task => task.id));
}
function removeTasksWithUndo(ids) {
  const idSet = new Set(ids);
  const deleted = tasks.map((task, index) => ({ task, index })).filter(entry => idSet.has(entry.task.id));
  if (!deleted.length) return;
  lastDeletedTasks = deleted;
  tasks = tasks.filter(task => !idSet.has(task.id));
  window.CMCloud?.deleteTasks(deleted.map(({task}) => task.id)).catch(error => console.warn("Cloud delete failed:", error));
  deleted.forEach(({task}) => selectedTaskIds.delete(task.id));
  saveTasks();
  render();
  clearTimeout(undoTimer);
  showToast(`${deleted.length} ${deleted.length === 1 ? "task" : "tasks"} deleted.`, "Undo", undoLastDelete);
  undoTimer = setTimeout(() => { lastDeletedTasks = null; }, 8000);
}
function undoLastDelete() {
  if (!lastDeletedTasks?.length) return;
  const currentIds = new Set(tasks.map(task => task.id));
  const restore = lastDeletedTasks.filter(({task}) => !currentIds.has(task.id));
  restore.forEach(({task, index}) => tasks.splice(Math.min(index, tasks.length), 0, task));
  lastDeletedTasks = null;
  clearTimeout(undoTimer);
  saveTasks();
  render();
  showToast(`${restore.length} ${restore.length === 1 ? "task" : "tasks"} restored.`);
}
function toggleTaskCompletion(id) {
  const task = tasks.find(item => item.id === id);
  if (!task) return;
  task.completed = !task.completed;
  saveTasks();
  render();
  showToast(task.completed ? `“${task.name}” marked completed.` : `“${task.name}” reopened.`);
}
function dateKey(date) {
  return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}`;
}
function parseDateKey(value) {
  const [year, month, day] = String(value || "").split("-").map(Number);
  return new Date(year || new Date().getFullYear(), (month || 1)-1, day || 1);
}
function formatTime12(value) {
  if (!value || !/^\d{2}:\d{2}$/.test(value)) return "Select time";
  const [h,m] = value.split(":").map(Number);
  const period = h >= 12 ? "PM" : "AM";
  return `${pad((h % 12) || 12)}:${pad(m)} ${period}`;
}
function formatDateForInput(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || "")) return "";
  const [year,month,day] = value.split("-");
  return `${day}/${month}/${year}`;
}
function updatePickerDisplays() {
  $("#taskDateText").value = formatDateForInput($("#taskDate").value);
  $("#taskTimeText").value = formatTime12($("#taskTime").value) === "Select time" ? "" : formatTime12($("#taskTime").value);
}
function setTaskDate(value) {
  $("#taskDate").value = value;
  updatePickerDisplays();
}
function setTaskTime(value) {
  $("#taskTime").value = value;
  updatePickerDisplays();
}
function parseTypedDate(value) {
  const raw = String(value || "").trim();
  let year, month, day;
  let match = raw.match(/^(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{4})$/);
  if (match) [,day,month,year] = match;
  else {
    match = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (match) [,year,month,day] = match;
  }
  if (!year) return null;
  const date = new Date(Number(year),Number(month)-1,Number(day));
  if (date.getFullYear()!==Number(year) || date.getMonth()!==Number(month)-1 || date.getDate()!==Number(day)) return null;
  return dateKey(date);
}
function parseTypedTime(value) {
  const raw = String(value || "").trim().toUpperCase().replace(/\s+/g," ");
  let match = raw.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)$/);
  if (match) {
    let hour=Number(match[1]), minute=Number(match[2]);
    if(hour<1 || hour>12 || minute>59) return null;
    if(match[3]==="AM") hour=hour%12; else hour=(hour%12)+12;
    return `${pad(hour)}:${pad(minute)}`;
  }
  match = raw.match(/^(\d{1,2}):(\d{2})$/);
  if (match) {
    const hour=Number(match[1]), minute=Number(match[2]);
    if(hour>23 || minute>59) return null;
    return `${pad(hour)}:${pad(minute)}`;
  }
  return null;
}
function commitTypedDate(showError=false) {
  const raw=$("#taskDateText").value.trim();
  if(!raw) { $("#taskDate").value=""; return false; }
  const parsed=parseTypedDate(raw);
  if(!parsed) { $("#taskDate").value=""; if(showError) showToast("Enter date as DD/MM/YYYY."); return false; }
  setTaskDate(parsed); return true;
}
function commitTypedTime(showError=false) {
  const raw=$("#taskTimeText").value.trim();
  if(!raw) { $("#taskTime").value=""; return false; }
  const parsed=parseTypedTime(raw);
  if(!parsed) { $("#taskTime").value=""; if(showError) showToast("Enter time as 08:30 PM or 20:30."); return false; }
  setTaskTime(parsed); return true;
}
function renderDatePicker() {
  const year = datePickerMonth.getFullYear(), month = datePickerMonth.getMonth();
  $("#datePickerMonthLabel").textContent = new Intl.DateTimeFormat(undefined,{month:"long",year:"numeric"}).format(datePickerMonth);
  const first = new Date(year,month,1);
  const offset = (first.getDay()+6)%7;
  const days = new Date(year,month+1,0).getDate();
  const selected = $("#taskDate").value;
  const today = dateKey(new Date());
  let html = "";
  for(let i=0;i<offset;i++) html += '<span class="calendar-day empty-day" aria-hidden="true"></span>';
  for(let day=1;day<=days;day++) {
    const key = `${year}-${pad(month+1)}-${pad(day)}`;
    const classes = ["calendar-day-button", key===selected?"selected":"", key===today?"today":""].filter(Boolean).join(" ");
    html += `<button class="calendar-day ${classes}" type="button" data-pick-date="${key}" aria-label="${key}" ${key===selected?'aria-pressed="true"':'aria-pressed="false"'}>${day}</button>`;
  }
  $("#datePickerGrid").innerHTML = html;
}
function openDatePicker() {
  const selected = $("#taskDate").value ? parseDateKey($("#taskDate").value) : new Date();
  datePickerMonth = new Date(selected.getFullYear(),selected.getMonth(),1);
  renderDatePicker();
  $("#datePickerDialog").showModal();
}
function renderCalendar() {
  const year = calendarMonth.getFullYear(), month = calendarMonth.getMonth();
  $("#calendarMonthLabel").textContent = new Intl.DateTimeFormat(undefined,{month:"long",year:"numeric"}).format(calendarMonth);
  const first = new Date(year,month,1), offset = (first.getDay()+6)%7;
  const days = new Date(year,month+1,0).getDate();
  const visible = getVisibleTasks();
  const byDate = new Map();
  visible.forEach(task => { if(!byDate.has(task.date)) byDate.set(task.date,[]); byDate.get(task.date).push(task); });
  const today = dateKey(new Date());
  let html = "";
  for(let i=0;i<offset;i++) html += '<div class="calendar-cell outside-month" aria-hidden="true"></div>';
  for(let day=1;day<=days;day++) {
    const key = `${year}-${pad(month+1)}-${pad(day)}`;
    const entries = byDate.get(key) || [];
    const isSelected = key === selectedCalendarDate;
    const dots = entries.slice(0,4).map(task=>`<i class="calendar-dot ${task.completed?'done':targetDate(task).getTime()<=Date.now()?'late':''}" title="${escapeHTML(task.name)}"></i>`).join("");
    html += `<button class="calendar-cell ${isSelected?'selected':''} ${key===today?'today':''}" type="button" data-calendar-date="${key}" aria-pressed="${isSelected}"><span class="calendar-cell-number">${day}</span><span class="calendar-cell-dots">${dots}</span>${entries.length>4?`<small>+${entries.length-4}</small>`:""}</button>`;
  }
  $("#calendarGrid").innerHTML = html;
  const selectedDate = parseDateKey(selectedCalendarDate);
  $("#selectedDateLabel").textContent = new Intl.DateTimeFormat(undefined,{weekday:"long",day:"numeric",month:"long",year:"numeric"}).format(selectedDate);
  const selectedTasks = (byDate.get(selectedCalendarDate)||[]).slice().sort((a,b)=>targetDate(a)-targetDate(b));
  $("#selectedDateCount").textContent = `${selectedTasks.length} ${selectedTasks.length===1?'task':'tasks'}`;
  $("#calendarDayTasks").innerHTML = selectedTasks.length ? selectedTasks.map(task=>{
    const overdue = !task.completed && targetDate(task).getTime()<=Date.now();
    return `<article class="calendar-task-row"><div class="calendar-task-meta"><strong>${escapeHTML(task.name)}</strong><span>${formatTime12(task.time)} · ${escapeHTML(task.category)}</span></div><span class="calendar-task-status ${task.completed?'done':overdue?'late':''}">${task.completed?'Completed':overdue?'Overdue':'Upcoming'}</span><div class="calendar-task-actions"><button class="small-action" data-calendar-action="edit" data-id="${escapeHTML(task.id)}" type="button">Edit</button><button class="small-action" data-calendar-action="toggle" data-id="${escapeHTML(task.id)}" type="button">${task.completed?'Reopen':'Complete'}</button></div></article>`;
  }).join("") : '<p class="calendar-no-tasks">No tasks for this date. Add a countdown to plan this day.</p>';
}
function setView(view) {
  const previousViewButton = document.querySelector(".view-button.active");
  currentView = view;
  const calendar = view === "calendar";
  $("#calendarView").hidden = !calendar;
  taskList.hidden = calendar;
  $("#emptyState").hidden = calendar || tasks.length > 0;
  $("#listViewButton").classList.toggle("active",!calendar);
  $("#calendarViewButton").classList.toggle("active",calendar);
  $("#listViewButton").setAttribute("aria-pressed",String(!calendar));
  $("#calendarViewButton").setAttribute("aria-pressed",String(calendar));
  animatePillSelection(previousViewButton, calendar ? $("#calendarViewButton") : $("#listViewButton"));
  $("#selectionModeButton").hidden = calendar;
  $("#bulkToolbar").hidden = calendar || !selectionMode;
  if(calendar) renderCalendar();
}
function openNewTask() {
  form.reset();
  $("#taskId").value = "";
  $("#dialogTitle").textContent = "Add a countdown";
  $("#saveTaskButton").textContent = "Save countdown";
  const now = new Date();
  setTaskDate(dateKey(now));
  const rounded = new Date(now.getTime() + 60 * 60 * 1000);
  setTaskTime(`${pad(rounded.getHours())}:${pad(rounded.getMinutes())}`);
  dialog.showModal();
  $("#taskName").focus();
}
function editTask(id) {
  const task = tasks.find(t => t.id === id);
  if (!task) return;
  $("#taskId").value = task.id;
  $("#taskName").value = task.name;
  $("#taskDescription").value = task.description || "";
  setTaskDate(task.date);
  setTaskTime(task.time);
  $("#taskCategory").value = task.category;
  $("#reminderOneDay").checked = task.remindOneDay !== false;
  $("#reminderOneHour").checked = task.remindOneHour !== false;
  $("#reminderTenMinutes").checked = task.remindTenMinutes !== false;
  $("#reminderAtDeadline").checked = task.remindAtDeadline !== false;
  $("#dialogTitle").textContent = "Edit countdown";
  $("#saveTaskButton").textContent = "Save changes";
  dialog.showModal();
}
function renderClockDial() {
  const isHour = timePickerState.step === "hour";
  const numbers = isHour ? [12,1,2,3,4,5,6,7,8,9,10,11] : Array.from({length:12},(_,i)=>i*5);
  const current = isHour ? timePickerState.hour : timePickerState.minute;
  $("#clockNumbers").innerHTML = numbers.map((number,index)=>{
    const angle = index * 30;
    const radius = isHour ? 41 : 41;
    const x = 50 + Math.sin(angle*Math.PI/180)*radius;
    const y = 50 - Math.cos(angle*Math.PI/180)*radius;
    const label = isHour ? number : pad(number);
    const selected = isHour ? number===current : number===Math.round(current/5)*5%60;
    return `<button class="clock-number ${selected?'selected':''}" style="left:${x}%;top:${y}%" data-clock-value="${number}" type="button" aria-label="${isHour?`Hour ${number}`:`Minute ${pad(number)}`}" ${selected?'aria-pressed="true"':'aria-pressed="false"'}>${label}</button>`;
  }).join("");
  const hourAngle = (timePickerState.hour%12)*30;
  const minuteAngle = timePickerState.minute*6;
  $("#hourHand").style.transform = `translateX(-50%) rotate(${hourAngle}deg)`;
  $("#minuteHand").style.transform = `translateX(-50%) rotate(${minuteAngle}deg)`;
  $("#timePreview").textContent = `${pad(timePickerState.hour)}:${pad(timePickerState.minute)}`;
  $("#timePeriodPreview").textContent = timePickerState.period;
  $("#hourStepButton").classList.toggle("active",isHour);
  $("#minuteStepButton").classList.toggle("active",!isHour);
  $("#amButton").classList.toggle("active",timePickerState.period==="AM");
  $("#pmButton").classList.toggle("active",timePickerState.period==="PM");
  $("#timePickerHint").textContent = isHour ? "Select an hour, then choose minutes." : "Select a minute on the dial, then use this time.";
}
function openTimePicker() {
  const value = $("#taskTime").value || "20:30";
  const [hours,minutes] = value.split(":").map(Number);
  timePickerState = {hour:(hours%12)||12,minute:minutes,period:hours>=12?"PM":"AM",step:"hour"};
  renderClockDial();
  $("#timePickerDialog").showModal();
}
function commitTimePicker() {
  let hours = timePickerState.hour%12;
  if(timePickerState.period==="PM") hours += 12;
  setTaskTime(`${pad(hours)}:${pad(timePickerState.minute)}`);
  $("#timePickerDialog").close();
}
$("#taskDateText").addEventListener("input",()=>{$("#taskDate").value="";});
$("#taskDateText").addEventListener("change",()=>commitTypedDate(true));
$("#taskDateText").addEventListener("blur",()=>{if($("#taskDateText").value.trim()) commitTypedDate(true);});
$("#taskTimeText").addEventListener("input",()=>{$("#taskTime").value="";});
$("#taskTimeText").addEventListener("change",()=>commitTypedTime(true));
$("#taskTimeText").addEventListener("blur",()=>{if($("#taskTimeText").value.trim()) commitTypedTime(true);});

form.addEventListener("submit", event => {
  event.preventDefault();
  const typedDateOK = commitTypedDate(true);
  const typedTimeOK = commitTypedTime(true);
  if (!typedDateOK || !typedTimeOK) return;
  const id = $("#taskId").value;
  const name = $("#taskName").value.trim();
  const date = $("#taskDate").value;
  const time = $("#taskTime").value;
  if (!name || !date || !/^\d{2}:\d{2}$/.test(time)) {
    showToast("Please choose a date and time.");
    return;
  }
  const deadline = new Date(`${date}T${time}:00`);
  if (Number.isNaN(deadline.getTime())) {
    showToast("Please enter a valid date and time.");
    return;
  }
  const existing = tasks.find(t => t.id === id);
  const task = {
    id: id || makeId(), name, date, time,
    description: $("#taskDescription").value.trim(),
    category: $("#taskCategory").value,
    completed: existing ? !!existing.completed : false,
    notified: existing && existing.date === date && existing.time === time ? !!existing.notified : false,
    notifiedOneDay: existing && existing.date === date && existing.time === time ? !!existing.notifiedOneDay : false,
    notifiedOneHour: existing && existing.date === date && existing.time === time ? !!existing.notifiedOneHour : false,
    notifiedTenMinutes: existing && existing.date === date && existing.time === time ? !!existing.notifiedTenMinutes : false,
    remindOneDay: $("#reminderOneDay").checked,
    remindOneHour: $("#reminderOneHour").checked,
    remindTenMinutes: $("#reminderTenMinutes").checked,
    remindAtDeadline: $("#reminderAtDeadline").checked,
    createdAt: existing?.createdAt || new Date().toISOString(),
    ...(existing && existing.date === date && existing.time === time ? {} : {
      serverNotifiedOneDay: false,
      serverNotifiedOneHour: false,
      serverNotifiedTenMinutes: false,
      serverNotifiedDeadline: false
    })
  };
  if (existing) tasks = tasks.map(t => t.id === id ? task : t);
  else tasks.push(task);
  saveTasks();
  dialog.close();
  checkDeadlines();
  showToast(existing ? "Countdown updated." : "Countdown added.");
});

$("#datePickerTrigger").addEventListener("click", openDatePicker);
$("#timePickerTrigger").addEventListener("click", openTimePicker);
$("#closeDatePicker").addEventListener("click",()=>$("#datePickerDialog").close());
$("#closeTimePicker").addEventListener("click",()=>$("#timePickerDialog").close());
$("#cancelTimePicker").addEventListener("click",()=>$("#timePickerDialog").close());
$("#confirmTimePicker").addEventListener("click",commitTimePicker);
$("#datePrevButton").addEventListener("click",()=>{datePickerMonth.setMonth(datePickerMonth.getMonth()-1);renderDatePicker();});
$("#dateNextButton").addEventListener("click",()=>{datePickerMonth.setMonth(datePickerMonth.getMonth()+1);renderDatePicker();});
$("#dateTodayButton").addEventListener("click",()=>{const today=new Date();datePickerMonth=new Date(today.getFullYear(),today.getMonth(),1);renderDatePicker();});
$("#datePickerGrid").addEventListener("click",event=>{const button=event.target.closest("[data-pick-date]");if(!button)return;setTaskDate(button.dataset.pickDate);$("#datePickerDialog").close();});
$("#hourStepButton").addEventListener("click",()=>{timePickerState.step="hour";renderClockDial();});
$("#minuteStepButton").addEventListener("click",()=>{timePickerState.step="minute";renderClockDial();});
$("#amButton").addEventListener("click",()=>{timePickerState.period="AM";renderClockDial();});
$("#pmButton").addEventListener("click",()=>{timePickerState.period="PM";renderClockDial();});
$("#clockNumbers").addEventListener("click",event=>{const button=event.target.closest("[data-clock-value]");if(!button)return;const value=Number(button.dataset.clockValue);if(timePickerState.step==="hour"){timePickerState.hour=value;timePickerState.step="minute";}else timePickerState.minute=value;renderClockDial();});
$("#calendarPrevButton").addEventListener("click",()=>{calendarMonth.setMonth(calendarMonth.getMonth()-1);selectedCalendarDate=dateKey(calendarMonth);renderCalendar();});
$("#calendarNextButton").addEventListener("click",()=>{calendarMonth.setMonth(calendarMonth.getMonth()+1);selectedCalendarDate=dateKey(calendarMonth);renderCalendar();});
$("#calendarTodayButton").addEventListener("click",()=>{const today=new Date();calendarMonth=new Date(today.getFullYear(),today.getMonth(),1);selectedCalendarDate=dateKey(today);renderCalendar();});
$("#calendarGrid").addEventListener("click",event=>{const button=event.target.closest("[data-calendar-date]");if(!button)return;selectedCalendarDate=button.dataset.calendarDate;renderCalendar();});
$("#calendarDayTasks").addEventListener("click",event=>{const button=event.target.closest("[data-calendar-action]");if(!button)return;const id=button.dataset.id;if(button.dataset.calendarAction==="edit")editTask(id);else toggleTaskCompletion(id);});
$("#listViewButton").addEventListener("click",()=>setView("list"));
$("#calendarViewButton").addEventListener("click",()=>setView("calendar"));

taskList.addEventListener("click", event => {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const { action, id } = button.dataset;
  if (action === "edit") editTask(id);
  if (action === "toggle-complete") toggleTaskCompletion(id);
  if (action === "delete") {
    const task = tasks.find(t => t.id === id);
    if (!task || !confirm(`Delete "${task.name}"?`)) return;
    removeTasksWithUndo([id]);
  }
});
taskList.addEventListener("change", event => {
  const checkbox = event.target.closest("input[data-select-id]");
  if (!checkbox) return;
  if (checkbox.checked) selectedTaskIds.add(checkbox.dataset.selectId);
  else selectedTaskIds.delete(checkbox.dataset.selectId);
  updateBulkToolbar();
  checkbox.closest(".task-card")?.classList.toggle("selected-card", checkbox.checked);
});
$("#addTaskButton").addEventListener("click", openNewTask);
$("#emptyAddButton").addEventListener("click", openNewTask);
$("#closeDialog").addEventListener("click", () => dialog.close());
$("#cancelDialog").addEventListener("click", () => dialog.close());
$("#notifyButton").addEventListener("click", requestNotificationPermission);
$("#cloudSyncButton").addEventListener("click", async () => {
  if (!window.CMCloud) { showToast("Cloud module is still loading. Please try again."); return; }
  if (!window.CMCloud.enabled()) {
    const accepted = confirm("Enable private cloud sync and background reminders? Your countdown task names, dates, times and reminder settings will be stored in your Firebase account. Continue?");
    if (!accepted) return;
    try {
      tasks = await window.CMCloud.enableCloudSync(tasks);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks));
      showToast("Cloud sync enabled. Your existing tasks have been migrated.");
      render();
    } catch (error) {
      showToast(`Cloud sync could not be enabled: ${error.message}`);
      return;
    }
  }
  if ("Notification" in window && Notification.permission !== "granted") {
    const permission = await Notification.requestPermission();
    updateNotificationButton();
    if (permission !== "granted") { showToast("Allow notifications to finish background setup."); return; }
  }
  try {
    await window.CMCloud.registerPush();
    showToast("Cloud sync and push registration are enabled on this device.");
  } catch (error) { showToast(`Push registration failed: ${error.message}`); }
});
$("#themeButton").addEventListener("click", toggleTheme);
$("#selectionModeButton").addEventListener("click", () => setSelectionMode(!selectionMode));
$("#selectAllButton").addEventListener("click", selectVisibleTasks);
$("#deselectAllButton").addEventListener("click", () => { selectedTaskIds.clear(); render(); });
$("#bulkDeleteButton").addEventListener("click", deleteSelectedTasks);
document.querySelectorAll("[data-select-status]").forEach(button => button.addEventListener("click", () => selectTasksByStatus(button.dataset.selectStatus)));
$("#searchInput").addEventListener("input", render);
$("#sortSelect").addEventListener("change", render);
$("#categoryFilter").addEventListener("change", render);
$("#clearFiltersButton").addEventListener("click", clearFilters);
document.querySelectorAll(".filter").forEach(button => button.addEventListener("click", () => {
  const previous = document.querySelector(".filter.active");
  activeFilter = button.dataset.filter;
  document.querySelectorAll(".filter").forEach(item => item.classList.toggle("active", item === button));
  animatePillSelection(previous, button);
  render();
}));

if ("serviceWorker" in navigator && location.protocol !== "file:") {
  window.addEventListener("load", () => navigator.serviceWorker.register("./sw.js").catch(err => console.warn("Service worker registration failed:", err)));
}
setupThemeSelect($("#sortSelect"));
setupThemeSelect($("#categoryFilter"));
updateNotificationButton();
updatePickerDisplays();
setView("list");
checkDeadlines();
setInterval(updateCountdownDisplays, 1000);
setInterval(checkDeadlines, 15000);
document.addEventListener("visibilitychange", () => { if (!document.hidden) checkDeadlines(); });


// v1.5.2: keep the splash visible briefly, then reveal the initialized app.
(function finishSplashScreen() {
  const splash = document.getElementById("appSplash");
  if (!splash) return;
  const reveal = () => {
    splash.classList.add("is-hidden");
    document.body.classList.remove("splash-active");
    window.setTimeout(() => splash.remove(), 400);
  };
  window.setTimeout(reveal, 1250);
})();
