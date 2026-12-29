const API_URL = 'https://script.google.com/macros/s/AKfycbxT5uvTSLCIrBD5vrhRvLmlYNm8HZjCKtrMQfdiuQwj2KDZNsfkxBYyYhk3kQgmbqGR/exec';

const params = new URLSearchParams(window.location.search);
const IS_DEV_MODE = params.get('dev') === '1';
const COVER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CACHE_KEY = 'courtdesk_cache_v2';

let state = {
  staff: [],
  shifts: [],
  checklist: [],
  checklistHistory: [],
  analyticsHistory: [],
  assignedTasks: [],
  adminUsers: ['Andy Orban'],
  currentUser: ''
};

function isAdminUser() {
  return state.adminUsers.includes(state.currentUser);
}

// Links this device to the signed-in staff member in OneSignal & prompts for push permission
function registerPushUser(fullName) {
  if (!fullName || !window.OneSignalDeferred) return;
  window.OneSignalDeferred.push(async function(OneSignal) {
    try {
      await OneSignal.login(fullName.trim());
      if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
        await OneSignal.Slidedown.promptPush();
      }
    } catch (e) {}
  });
}

// Generates a 180x180 PNG apple-touch-icon
function generatePngAppIcon() {
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 180;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#064e3b';
    ctx.fillRect(0, 0, 180, 180);

    ctx.strokeStyle = 'rgba(255, 255, 255, 0.85)';
    ctx.lineWidth = 5;
    ctx.strokeRect(22, 26, 136, 128);

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(40, 26); ctx.lineTo(40, 154);
    ctx.moveTo(140, 26); ctx.lineTo(140, 154);
    ctx.moveTo(40, 58); ctx.lineTo(140, 58);
    ctx.moveTo(40, 122); ctx.lineTo(140, 122);
    ctx.moveTo(90, 58); ctx.lineTo(90, 122);
    ctx.stroke();

    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ctx.moveTo(14, 90); ctx.lineTo(166, 90);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#bef264';
    ctx.beginPath();
    ctx.arc(90, 90, 44, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 5;
    ctx.stroke();

    ctx.strokeStyle = '#064e3b';
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(90, 90, 22, 0.65, Math.PI * 2 - 0.65);
    ctx.stroke();

    const link = document.getElementById('appleTouchIcon');
    if (link) link.href = canvas.toDataURL('image/png');
  } catch (e) {}
}

function hydrateFromCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    state.staff = data.staff || [];
    state.shifts = data.shifts || [];
    state.checklist = data.checklist || [];
    state.checklistHistory = data.checklistHistory || [];
    state.analyticsHistory = data.analyticsHistory || [];
    state.assignedTasks = data.assignedTasks || [];
    if (data.adminUsers) state.adminUsers = data.adminUsers;
    setupLockedIdentity();
    populateFilters();
    renderAll();
    return true;
  } catch (e) {
    return false;
  }
}

function saveToCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify({
      staff: data.staff || [],
      shifts: data.shifts || [],
      checklist: data.checklist || [],
      checklistHistory: data.checklistHistory || [],
      analyticsHistory: data.analyticsHistory || [],
      assignedTasks: data.assignedTasks || [],
      adminUsers: data.adminUsers || ['Andy Orban'],
      ts: Date.now()
    }));
  } catch (e) {}
}

function playLaunchIntro() {
  if (!state.currentUser) return;
  if (sessionStorage.getItem('intro_played') === '1' && !IS_DEV_MODE) return;
  sessionStorage.setItem('intro_played', '1');

  const overlay = document.getElementById('launchIntro');
  const textEl = document.getElementById('introWelcomeText');
  const firstName = state.currentUser.split(' ')[0] || 'there';
  if (!overlay) return;

  if (textEl) textEl.textContent = `Welcome back, ${firstName}!`;
  overlay.style.display = 'block';
  overlay.classList.remove('fade-out');

  setTimeout(() => {
    document.body.classList.add('waterfall-active');
    overlay.classList.add('fade-out');
    setTimeout(() => { overlay.style.display = 'none'; }, 420);
    setTimeout(() => { document.body.classList.remove('waterfall-active'); }, 1750);
  }, 2850);
}

function isCoverLockedLocally(row, slot) {
  const ts = Number(localStorage.getItem(`cover_lock_${row}_${slot}`) || 0);
  return ts > 0 && (Date.now() - ts) < COVER_COOLDOWN_MS;
}

function setCoverLockLocally(row, slot) {
  localStorage.setItem(`cover_lock_${row}_${slot}`, String(Date.now()));
}

function clearCoverLockLocally(row, slot) {
  localStorage.removeItem(`cover_lock_${row}_${slot}`);
}

document.addEventListener('DOMContentLoaded', () => {
  generatePngAppIcon();

  const today = new Date().toISOString().split('T')[0];
  const dateInput = document.getElementById('analyticsDate');
  if (dateInput) dateInput.value = today;

  ['range0List', 'range2List', 'range4List', 'range6List'].forEach(id => addTimeRange(id));

  const urlUser = params.get('user');
  if (urlUser) localStorage.setItem('proshop_user', urlUser);
  state.currentUser = localStorage.getItem('proshop_user') || '';

  hydrateFromCache();
  if (state.currentUser) {
    playLaunchIntro();
    registerPushUser(state.currentUser);
  }
  loadData(false);
});

function showBanner(msg, isError = false, durationMs = 4500) {
  const b = document.getElementById('statusBanner');
  b.textContent = msg;
  b.className = isError ? 'banner-err' : 'banner-ok';
  b.style.display = 'block';
  clearTimeout(window._bannerTimer);
  window._bannerTimer = setTimeout(() => { b.style.display = 'none'; }, durationMs);
}

function switchTab(tabName, btnEl) {
  document.querySelectorAll('.tab-content').forEach(el => el.classList.remove('active'));
  document.getElementById('tab-' + tabName).classList.add('active');
  document.querySelectorAll('nav.bottom-nav button').forEach(b => b.classList.remove('active'));
  if (btnEl) btnEl.classList.add('active');
}

function jumpToTab(tabName) {
  const btn = document.querySelector(`nav.bottom-nav button[data-tab="${tabName}"]`);
  switchTab(tabName, btn);
}

function openOutro() {
  const el = document.getElementById('outroOverlay');
  if (el) el.style.display = 'flex';
}

function closeOutro() {
  const el = document.getElementById('outroOverlay');
  if (el) el.style.display = 'none';
}

async function loadData(manualSync = false) {
  try {
    const res = await fetch(API_URL);
    const data = await res.json();
    state.staff = data.staff || [];
    state.shifts = data.shifts || [];
    state.checklist = data.checklist || [];
    state.checklistHistory = data.checklistHistory || [];
    state.analyticsHistory = data.analyticsHistory || [];
    state.assignedTasks = data.assignedTasks || [];
    if (data.adminUsers) state.adminUsers = data.adminUsers;

    saveToCache(data);
    setupLockedIdentity();
    populateFilters();
    renderAll();

    if (state.currentUser) registerPushUser(state.currentUser);
    if (manualSync) showBanner('Synced with Google Sheets!');
  } catch (err) {
    if (manualSync || state.shifts.length === 0) {
      showBanner('Failed to sync with Google Sheets: ' + err.message, true);
    }
  }
}

function renderAll() {
  updateAdminUI();
  renderHome();
  renderAdminHome();
  renderShifts();
  renderChecklist();
  renderAssignedTasks();
  renderAdminTeamTasks();
  renderAdminChecklistHistory(0);
}

function setupLockedIdentity() {
  const assignSel = document.getElementById('assignToSelect');
  const adminHomeAssignSel = document.getElementById('adminHomeAssignTo');
  const initialSel = document.getElementById('initialUserSelect');
  const devBar = document.getElementById('devBar');
  const devSel = document.getElementById('devPreviewSelect');
  const names = state.staff.map(s => s.fullName);

  const assignOptions = `<option value="ALL">📢 Everyone (Individual Task)</option>` +
    names.map(n => `<option value="${n}">${n}</option>`).join('');
  if (assignSel) assignSel.innerHTML = assignOptions;
  if (adminHomeAssignSel) adminHomeAssignSel.innerHTML = assignOptions;

  const allUsers = [...names];
  state.adminUsers.forEach(a => {
    if (!allUsers.includes(a)) allUsers.push(a);
  });
  initialSel.innerHTML = allUsers.map(n => `<option value="${n}">${n}</option>`).join('');

  if (IS_DEV_MODE) {
    devBar.style.display = 'flex';
    devSel.innerHTML = allUsers.map(n => `<option value="${n}">${n}</option>`).join('');
    if (state.currentUser && allUsers.includes(state.currentUser)) {
      devSel.value = state.currentUser;
    } else if (allUsers.length > 0) {
      state.currentUser = allUsers[0];
      devSel.value = state.currentUser;
    }
    document.getElementById('lockedUserName').textContent = state.currentUser;
    document.getElementById('loginModal').style.display = 'none';
  } else {
    devBar.style.display = 'none';
    if (state.currentUser && allUsers.includes(state.currentUser)) {
      document.getElementById('lockedUserName').textContent = state.currentUser;
      document.getElementById('loginModal').style.display = 'none';
    } else {
      document.getElementById('loginModal').style.display = 'flex';
    }
  }
  updateAdminUI();
}

function onDevPreviewChange() {
  state.currentUser = document.getElementById('devPreviewSelect').value;
  document.getElementById('lockedUserName').textContent = state.currentUser;
  populateFilters();
  renderAll();
}

function lockUserIdentity() {
  const chosen = document.getElementById('initialUserSelect').value;
  if (!chosen) return;
  state.currentUser = chosen;
  localStorage.setItem('proshop_user', chosen);
  document.getElementById('lockedUserName').textContent = chosen;
  document.getElementById('loginModal').style.display = 'none';
  populateFilters();
  renderAll();
  playLaunchIntro();
  registerPushUser(chosen);
}

function updateAdminUI() {
  const admin = isAdminUser();
  document.getElementById('adminBadge').style.display = admin ? 'inline-block' : 'none';
  document.getElementById('staffHomeView').style.display = admin ? 'none' : 'block';
  document.getElementById('adminHomeView').style.display = admin ? 'block' : 'none';
  document.getElementById('shiftFilter').style.display = admin ? 'none' : 'block';
  document.getElementById('staffFilter').style.display = admin ? 'block' : 'none';
  document.getElementById('adminTaskPanel').style.display = (admin || IS_DEV_MODE) ? 'block' : 'none';
  document.getElementById('adminTeamTasksCard').style.display = admin ? 'block' : 'none';
  document.getElementById('adminOpsHistoryCard').style.display = admin ? 'block' : 'none';
  document.getElementById('staffAssignedTasksCard').style.display = admin ? 'none' : 'block';
  document.getElementById('adminResourcesView').style.display = admin ? 'block' : 'none';
  document.getElementById('staffResourcesView').style.display = admin ? 'none' : 'block';
}

function getTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function isUserOnShiftToday(slotFilter) {
  const todayStr = getTodayStr();
  const me = state.currentUser.toLowerCase();
  if (!me) return false;
  return state.shifts.some(s => {
    if (s.dateStr !== todayStr) return false;
    if (slotFilter && s.slot !== slotFilter) return false;
    return s.staff.toLowerCase().indexOf(me) !== -1;
  });
}

function renderAdminHome() {
  const todayStr = getTodayStr();
  const todayAm = state.shifts.find(s => s.dateStr === todayStr && s.slot === 'AM');
  const todayPm = state.shifts.find(s => s.dateStr === todayStr && s.slot === 'PM');

  const dPill = document.getElementById('adminTodayDatePill');
  if (dPill) dPill.textContent = new Date().toLocaleDateString('default', { weekday: 'short', month: 'short', day: 'numeric' });

  document.getElementById('adminTodayAmStaff').textContent = todayAm ? (todayAm.staff || 'OPEN') : 'No AM Shift';
  document.getElementById('adminTodayAmTime').textContent = todayAm ? todayAm.time : '';
  document.getElementById('adminTodayPmStaff').textContent = todayPm ? (todayPm.staff || 'OPEN') : 'No PM Shift';
  document.getElementById('adminTodayPmTime').textContent = todayPm ? todayPm.time : '';

  const openTasksCount = state.assignedTasks.filter(t => !t.done).length;
  const doneChecklistCount = state.checklist.filter(t => t.done).length;
  document.getElementById('kpiOpenTasks').textContent = openTasksCount;
  document.getElementById('kpiChecklistDone').textContent = `${doneChecklistCount}/${state.checklist.length || 7}`;

  const latest = state.analyticsHistory[0];
  const ring = document.getElementById('adminDonutRing');
  const ringText = document.getElementById('adminDonutText');
  const sub = document.getElementById('adminAnalyticsSub');

  if (latest) {
    ring.style.setProperty('--pct', latest.pct + '%');
    ringText.textContent = latest.pct + '%';
    sub.textContent = `${latest.displayDate} • Tap to expand & view 3/7 days`;
  } else {
    ring.style.setProperty('--pct', '0%');
    ringText.textContent = '--%';
    sub.textContent = 'No analytics logged yet';
  }
  renderAdminAnalyticsRange(1);
}

function toggleAnalyticsExpand() {
  const box = document.getElementById('adminAnalyticsExpand');
  const arrow = document.getElementById('analyticsExpandArrow');
  box.classList.toggle('open');
  arrow.textContent = box.classList.contains('open') ? '▴' : '▾';
}

function renderAdminAnalyticsRange(days, btnEl) {
  if (btnEl) {
    btnEl.parentElement.querySelectorAll('.pill-tab').forEach(b => b.classList.remove('active'));
    btnEl.classList.add('active');
  }
  const container = document.getElementById('adminAnalyticsDetails');
  const items = state.analyticsHistory.slice(0, days);

  if (items.length === 0) {
    container.innerHTML = '<div class="task-sub">No court analytics logged yet.</div>';
    return;
  }

  if (days === 1) {
    const a = items[0];
    container.innerHTML = `
      <div class="analytics-mini-row"><span><strong>Date</strong></span><span>${a.displayDate}</span></div>
      <div class="analytics-mini-row"><span><strong>Utilization</strong></span><span>${a.pct}% (${a.hoursUsed} / ${a.hoursAvail} hrs)</span></div>
      <div class="analytics-mini-row"><span><strong>0 Courts Avail</strong></span><span>${a.range0}</span></div>
      <div class="analytics-mini-row"><span><strong>2+ Courts Avail</strong></span><span>${a.range2Plus}</span></div>
      <div class="analytics-mini-row"><span><strong>4+ Courts Avail</strong></span><span>${a.range4Plus}</span></div>
      <div class="analytics-mini-row"><span><strong>6+ Courts Avail</strong></span><span>${a.range6Plus}</span></div>
      ${a.notes ? `<div class="task-sub" style="margin-top:8px;"><strong>Notes:</strong> ${a.notes}</div>` : ''}
    `;
  } else {
    container.innerHTML = items.map(a => `
      <div class="analytics-mini-row">
        <span><strong>${a.displayDate}</strong></span>
        <span><strong>${a.pct}%</strong> &bull; ${a.hoursUsed}/${a.hoursAvail} hrs</span>
      </div>
    `).join('');
  }
}

function renderAdminTeamTasks() {
  const container = document.getElementById('adminTeamTasksContainer');
  if (!container) return;

  const staffNames = state.staff.map(s => s.fullName);
  if (staffNames.length === 0) {
    container.innerHTML = '<div class="task-sub">No staff found.</div>';
    return;
  }

  container.innerHTML = staffNames.map(name => {
    const tasks = state.assignedTasks.filter(t => !t.done && t.assignedTo === name);
    if (tasks.length === 0) {
      return `<div class="empty-staff-box"><span>${name} has no open tasks!</span><span>🏖️</span></div>`;
    }
    return `
      <div style="margin-bottom:12px;">
        <h3 style="margin:6px 0; color:var(--green);">${name} (${tasks.length})</h3>
        ${tasks.map(t => {
          const isPlan = t.shiftType.toLowerCase().includes('plan');
          return `
            <div class="task-row">
              <input type="checkbox" onchange="toggleAssigned('${t.id}')" />
              <div>
                <div class="task-label">
                  <span class="badge ${isPlan ? 'badge-plan' : 'badge-today'}">${isPlan ? 'Plan Ahead' : 'Today'}</span>
                  ${t.label}
                </div>
                <div class="task-sub">${t.dueDate ? 'Due: ' + t.dueDate : 'No due date'}</div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;
  }).join('');
}

function renderAdminChecklistHistory(dayIndex, btnEl) {
  if (btnEl) {
    btnEl.parentElement.querySelectorAll('.pill-tab').forEach(b => b.classList.remove('active'));
    btnEl.classList.add('active');
  }
  const container = document.getElementById('adminChecklistHistoryContainer');
  if (!container) return;

  const dayObj = state.checklistHistory[dayIndex];
  if (!dayObj || !dayObj.tasks) {
    container.innerHTML = '<div class="task-sub">No checklist data recorded for this day.</div>';
    return;
  }

  container.innerHTML = dayObj.tasks.map(t => `
    <div class="task-row">
      <div style="font-size:18px;">${t.done ? '✅' : '⬜'}</div>
      <div>
        <div class="task-label ${t.done ? 'done' : ''}"><strong>[${t.phase}]</strong> ${t.label}</div>
        <div class="task-sub">${t.done ? `Checked by ${t.by} at ${t.time}` : 'Not checked off'}</div>
      </div>
    </div>
  `).join('');
}

function renderHome() {
  const firstName = state.currentUser ? state.currentUser.split(' ')[0] : 'there';
  document.getElementById('welcomeHeadline').textContent = `Welcome back, ${firstName}!`;

  const todayAm = isUserOnShiftToday('AM');
  const todayPm = isUserOnShiftToday('PM');
  const pill = document.getElementById('todayShiftPill');
  pill.classList.remove('on-shift');

  if (todayAm && todayPm) { pill.textContent = '📍 On AM & PM Shift Today'; pill.classList.add('on-shift'); }
  else if (todayAm) { pill.textContent = '📍 On AM Shift Today'; pill.classList.add('on-shift'); }
  else if (todayPm) { pill.textContent = '📍 On PM Shift Today'; pill.classList.add('on-shift'); }
  else { pill.textContent = '🏖️ Off Shift Today'; }

  const me = state.currentUser.toLowerCase();
  const myNext = state.shifts.filter(s => me && s.staff.toLowerCase().indexOf(me) !== -1).slice(0, 3);
  const myContainer = document.getElementById('homeMyShifts');
  if (myNext.length === 0) {
    myContainer.innerHTML = '<div class="task-sub">No upcoming shifts scheduled for you.</div>';
  } else {
    myContainer.innerHTML = myNext.map(s => {
      const slotBadge = s.slot === 'AM' ? 'badge-am' : 'badge-pm';
      const locked = s.coverSentRecent || isCoverLockedLocally(s.row, s.slot) || s.isOpen;
      const btn = locked
        ? `<button class="btn" disabled>Request Sent</button>`
        : `<button class="btn btn-outline" onclick="requestCover(${s.row}, '${s.slot}', '${s.staff}', this)">Need Cover</button>`;
      return `<div class="mini-shift-row"><div><div><span class="badge ${slotBadge}">${s.slot}</span><strong>${s.day ? s.day + ', ' : ''}${s.displayDate}</strong></div><div class="shift-meta">${s.time}</div></div><div>${btn}</div></div>`;
    }).join('');
  }

  const openNext = state.shifts.filter(s => s.isOpen).slice(0, 3);
  const openContainer = document.getElementById('homeOpenShifts');
  if (openNext.length === 0) {
    openContainer.innerHTML = '<div class="task-sub">All shifts are currently covered!</div>';
  } else {
    openContainer.innerHTML = openNext.map(s => {
      const slotBadge = s.slot === 'AM' ? 'badge-am' : 'badge-pm';
      return `<div class="mini-shift-row"><div><div><span class="badge ${slotBadge}">${s.slot}</span><span class="badge badge-open">OPEN</span><strong>${s.day ? s.day + ', ' : ''}${s.displayDate}</strong></div><div class="shift-meta">${s.time}</div></div><div><button class="btn btn-warn" onclick="claimShift(${s.row}, '${s.slot}', this)">Claim</button></div></div>`;
    }).join('');
  }

  const tasks = state.assignedTasks.filter(t => !t.done && (t.assignedTo === state.currentUser || !t.assignedTo));
  const taskContainer = document.getElementById('homeAssignedTasks');
  if (tasks.length === 0) {
    taskContainer.innerHTML = '<div class="task-sub">All caught up! No open assigned tasks.</div>';
  } else {
    taskContainer.innerHTML = tasks.map(t => {
      const isPlan = t.shiftType.toLowerCase().includes('plan');
      return `
        <div class="task-row" id="home-task-row-${t.id}">
          <input type="checkbox" onchange="toggleAssigned('${t.id}')" />
          <div>
            <div class="task-label"><span class="badge ${isPlan ? 'badge-plan' : 'badge-today'}">${isPlan ? 'Plan Ahead' : 'Today'}</span> ${t.label}</div>
            <div class="task-sub">For: ${t.assignedTo}${t.dueDate ? ' • Due: ' + t.dueDate : ''}</div>
          </div>
        </div>
      `;
    }).join('');
  }
}

function populateFilters() {
  const monthSel = document.getElementById('monthFilter');
  const currentMonth = monthSel.value;
  const months = new Map();

  state.shifts.forEach(s => {
    if (!s.dateStr) return;
    const ym = s.dateStr.slice(0, 7);
    if (!months.has(ym)) {
      const [y, m] = ym.split('-');
      const d = new Date(parseInt(y, 10), parseInt(m, 10) - 1, 1);
      months.set(ym, d.toLocaleString('default', { month: 'long', year: 'numeric' }));
    }
  });
  monthSel.innerHTML = '<option value="ALL">All Upcoming Dates</option>' +
    Array.from(months.entries()).map(([k, label]) => `<option value="${k}">${label}</option>`).join('');
  if (currentMonth && Array.from(monthSel.options).some(o => o.value === currentMonth)) monthSel.value = currentMonth;

  const staffSel = document.getElementById('staffFilter');
  if (staffSel) {
    const curStaff = staffSel.value;
    staffSel.innerHTML =
      '<option value="ALL">All Shifts</option>' +
      '<option value="OPEN">Open / Needs Cover</option>' +
      state.staff.map(s => `<option value="${s.fullName}">${s.fullName}</option>`).join('');
    if (curStaff && Array.from(staffSel.options).some(o => o.value === curStaff)) staffSel.value = curStaff;
  }
}

function renderShifts() {
  const container = document.getElementById('shiftsContainer');
  const monthFilter = document.getElementById('monthFilter').value;
  const admin = isAdminUser();
  const filterVal = admin
    ? document.getElementById('staffFilter').value
    : document.getElementById('shiftFilter').value;

  const filtered = state.shifts.filter(s => {
    if (monthFilter !== 'ALL' && !s.dateStr.startsWith(monthFilter)) return false;
    if (filterVal === 'OPEN' && !s.isOpen) return false;
    if (!admin && filterVal === 'MINE' && s.staff.toLowerCase().indexOf(state.currentUser.toLowerCase()) === -1) return false;
    if (admin && filterVal !== 'ALL' && filterVal !== 'OPEN' && s.staff.toLowerCase().indexOf(filterVal.toLowerCase()) === -1) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="card">No shifts match this filter.</div>';
    return;
  }

  container.innerHTML = filtered.map(s => {
    const slotBadge = s.slot === 'AM' ? 'badge-am' : 'badge-pm';
    let actionBtn = '';

    if (!admin) {
      const isMine = s.staff.toLowerCase().indexOf(state.currentUser.toLowerCase()) !== -1;
      const coverLocked = s.coverSentRecent || isCoverLockedLocally(s.row, s.slot);
      if (isMine && (coverLocked || s.isOpen)) {
        actionBtn = `<button class="btn" disabled>Request Sent</button>`;
      } else if (s.isOpen) {
        actionBtn = `<button class="btn btn-warn" onclick="claimShift(${s.row}, '${s.slot}', this)">Claim Shift</button>`;
      } else if (isMine) {
        actionBtn = `<button class="btn btn-outline" onclick="requestCover(${s.row}, '${s.slot}', '${s.staff}', this)">Need Cover</button>`;
      }
    }

    return `
      <div class="card shift-card ${s.isOpen ? 'open' : ''}">
        <div>
          <div>
            <span class="badge ${slotBadge}">${s.slot}</span>
            ${s.isOpen ? '<span class="badge badge-open">OPEN</span>' : ''}
            <strong>${s.day ? s.day + ', ' : ''}${s.displayDate}</strong>
          </div>
          <div class="shift-meta">${s.time} &bull; <strong>${s.staff || 'Unassigned'}</strong></div>
          ${s.notes ? `<div class="shift-meta">${s.notes}</div>` : ''}
        </div>
        ${actionBtn ? `<div>${actionBtn}</div>` : ''}
      </div>
    `;
  }).join('');
}

async function postAction(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return res.json();
}

async function requestCover(row, slot, currentStaff, btnEl) {
  const reason = prompt('Optional note for the team (e.g., running late, conflict):');
  if (reason === null) return;

  setCoverLockLocally(row, slot);
  const shiftObj = state.shifts.find(s => s.row === row && s.slot === slot);
  if (shiftObj) { shiftObj.coverSentRecent = true; shiftObj.isOpen = true; }
  if (btnEl) { btnEl.textContent = 'Request Sent'; btnEl.disabled = true; btnEl.className = 'btn'; }
  showBanner('Sending cover alert...');

  try {
    const data = await postAction({ action: 'requestCover', row, slot, currentStaff, reason });
    if (data.error) throw new Error(data.error);
    if (data.shifts) {
      data.shifts.forEach(s => { if (isCoverLockedLocally(s.row, s.slot)) s.coverSentRecent = true; });
      state.shifts = data.shifts;
      saveToCache(state);
    }
    renderAll();
    showBanner(data.msg || 'Request sent!', Boolean(data.cooldown) || data.emailSent === false, 6000);
  } catch (err) {
    showBanner('Error sending alert: ' + err.message, true, 6000);
  }
}

async function claimShift(row, slot, btnEl) {
  if (btnEl) { btnEl.disabled = true; btnEl.textContent = 'Claiming...'; }
  try {
    const data = await postAction({ action: 'claimShift', row, slot, staffName: state.currentUser });
    clearCoverLockLocally(row, slot);
    if (data.error) throw new Error(data.error);

    if (data.alreadyClaimed) {
      showBanner('Already claimed by ' + data.claimedBy, true, 5000);
      if (data.shifts) { state.shifts = data.shifts; saveToCache(state); renderAll(); }
      return;
    }

    if (btnEl) { btnEl.textContent = 'Claimed!'; btnEl.className = 'btn btn-success'; }
    showBanner('Shift claimed! Turning into "Need Cover" in 10 seconds...', false, 10000);
    if (data.shifts) { state.shifts = data.shifts; saveToCache(state); }

    setTimeout(() => { renderAll(); }, 10000);
  } catch (err) {
    if (btnEl) { btnEl.disabled = false; btnEl.textContent = 'Claim Shift'; }
    showBanner('Error claiming shift: ' + err.message, true, 6000);
  }
}

function renderChecklist() {
  const admin = isAdminUser();
  const wrapper = document.getElementById('shiftChecklistWrapper');
  const offNotice = document.getElementById('offShiftNotice');

  if (admin) {
    wrapper.style.display = 'none';
    offNotice.style.display = 'none';
    return;
  }
  wrapper.style.display = 'block';

  const showAm = IS_DEV_MODE || isUserOnShiftToday('AM');
  const showPm = IS_DEV_MODE || isUserOnShiftToday('PM');
  document.getElementById('amChecklistCard').style.display = showAm ? 'block' : 'none';
  document.getElementById('pmChecklistCard').style.display = showPm ? 'block' : 'none';
  offNotice.style.display = (!showAm && !showPm) ? 'block' : 'none';

  const am = state.checklist.filter(t => t.phase === 'AM Shift');
  const pm = state.checklist.filter(t => t.phase === 'PM Shift');
  const renderList = (items) => items.length === 0
    ? '<div class="task-sub">No tasks loaded. Tap Sync.</div>'
    : items.map(t => `<div class="task-row"><input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleChecklist('${t.id}')" /><div><div class="task-label ${t.done ? 'done' : ''}">${t.label}</div>${t.done ? `<div class="task-sub">Done by ${t.by} at ${t.time}</div>` : ''}</div></div>`).join('');

  document.getElementById('amChecklistContainer').innerHTML = renderList(am);
  document.getElementById('pmChecklistContainer').innerHTML = renderList(pm);
}

async function toggleChecklist(taskId) {
  const data = await postAction({ action: 'toggleChecklist', taskId, staffName: state.currentUser });
  if (data.checklist) {
    state.checklist = data.checklist;
    if (data.checklistHistory) state.checklistHistory = data.checklistHistory;
    saveToCache(state);
    renderChecklist();
    renderAdminHome();
  }
}

function renderAssignedTasks() {
  const container = document.getElementById('assignedTasksContainer');
  if (!container) return;
  const visible = state.assignedTasks.filter(t => !t.done && (t.assignedTo === state.currentUser || !t.assignedTo));

  if (visible.length === 0) {
    container.innerHTML = '<div class="task-sub">All caught up! No open assigned tasks.</div>';
    return;
  }

  container.innerHTML = visible.map(t => {
    const isPlan = t.shiftType.toLowerCase().includes('plan');
    return `
      <div class="task-row" id="task-row-${t.id}">
        <input type="checkbox" onchange="toggleAssigned('${t.id}')" />
        <div>
          <div class="task-label"><span class="badge ${isPlan ? 'badge-plan' : 'badge-today'}">${isPlan ? 'Plan Ahead' : 'Today'}</span> ${t.label}</div>
          <div class="task-sub">For: ${t.assignedTo}${t.dueDate ? ' • Due: ' + t.dueDate : ''}</div>
        </div>
      </div>
    `;
  }).join('');
}

async function submitAssignedTask(source) {
  const isHome = source === 'home';
  const btn = document.getElementById(isHome ? 'adminHomeAssignBtn' : 'assignTaskBtn');
  const assignedTo = document.getElementById(isHome ? 'adminHomeAssignTo' : 'assignToSelect').value;
  const shiftType = document.getElementById(isHome ? 'adminHomeAssignTiming' : 'assignShiftType').value;
  const label = document.getElementById(isHome ? 'adminHomeAssignLabel' : 'assignTaskLabel').value.trim();
  const dueDate = document.getElementById(isHome ? 'adminHomeAssignDue' : 'assignDueDate').value.trim();
  if (!label) return showBanner('Enter a task description.', true);

  btn.disabled = true;
  btn.textContent = 'Assigning task...';

  try {
    const data = await postAction({
      action: 'addAssignedTask',
      task: { assignedTo, shiftType, label, dueDate, assignedBy: state.currentUser }
    });
    if (data.assignedTasks) {
      state.assignedTasks = data.assignedTasks;
      saveToCache(state);
      document.getElementById(isHome ? 'adminHomeAssignLabel' : 'assignTaskLabel').value = '';
      document.getElementById(isHome ? 'adminHomeAssignDue' : 'assignDueDate').value = '';
      renderAll();

      btn.textContent = 'Task assigned!';
      btn.classList.add('btn-success');
      showBanner(assignedTo === 'ALL' ? 'Assigned to everyone individually!' : `Task assigned to ${assignedTo}!`);

      setTimeout(() => {
        btn.textContent = isHome ? '+ Assign Task' : '+ Add Task to Agenda';
        btn.classList.remove('btn-success');
        btn.disabled = false;
      }, 2500);
    } else {
      throw new Error('Could not save task.');
    }
  } catch (err) {
    btn.textContent = isHome ? '+ Assign Task' : '+ Add Task to Agenda';
    btn.disabled = false;
    showBanner('Error assigning task: ' + err.message, true);
  }
}

async function toggleAssigned(taskId) {
  ['task-row-' + taskId, 'home-task-row-' + taskId].forEach(id => {
    const el = document.getElementById(id);
    if (el) { el.style.opacity = '0.45'; el.style.textDecoration = 'line-through'; }
  });
  const data = await postAction({ action: 'toggleAssignedTask', taskId, staffName: state.currentUser });
  if (data.assignedTasks) {
    state.assignedTasks = data.assignedTasks;
    saveToCache(state);
    showBanner('Task completed & archived to sheet!');
    setTimeout(() => { renderAll(); }, 600);
  }
}

function addTimeRange(containerId) {
  const container = document.getElementById(containerId);
  const row = document.createElement('div');
  row.className = 'range-row';
  row.innerHTML = `<input type="time" step="900" class="t-start" /><span>to</span><input type="time" step="900" class="t-end" /><button type="button" class="remove-btn" onclick="this.parentElement.remove()">×</button>`;
  container.appendChild(row);
}

function formatTime12(val) {
  if (!val) return '';
  let [h, m] = val.split(':').map(Number);
  const ampm = h >= 12 ? 'PM' : 'AM';
  h = h % 12 || 12;
  return `${h}:${String(m).padStart(2, '0')} ${ampm}`;
}

function collectRanges(containerId) {
  const rows = document.querySelectorAll(`#${containerId} .range-row`);
  const parts = [];
  rows.forEach(r => {
    const s = r.querySelector('.t-start').value;
    const e = r.querySelector('.t-end').value;
    if (s && e) parts.push(`${formatTime12(s)} – ${formatTime12(e)}`);
  });
  return parts.length > 0 ? parts.join(', ') : 'None';
}

function updateLiveUtilization() {
  const avail = parseFloat(document.getElementById('hoursAvail').value);
  const used = parseFloat(document.getElementById('hoursUsed').value);
  const ring = document.getElementById('liveDonutRing');
  const ringText = document.getElementById('liveDonutText');
  const headline = document.getElementById('liveUtilHeadline');
  document.getElementById('pillHoursAvail').textContent = `Total Hours: ${!isNaN(avail) ? avail : '--'}`;
  document.getElementById('pillHoursUsed').textContent = `Hours Used: ${!isNaN(used) ? used : '--'}`;

  if (!isNaN(avail) && avail > 0 && !isNaN(used) && used >= 0) {
    const pct = Math.min(100, Math.max(0, Math.round((used / avail) * 100)));
    ring.style.setProperty('--pct', pct + '%');
    ringText.textContent = pct + '%';
    headline.textContent = `${pct}% Utilization`;
  } else {
    ring.style.setProperty('--pct', '0%');
    ringText.textContent = '--%';
    headline.textContent = 'Court Utilization';
  }
}

async function submitAnalytics() {
  const btn = document.getElementById('submitAnalyticsBtn');
  btn.disabled = true;
  btn.textContent = 'Saving report...';

  const entry = {
    date: document.getElementById('analyticsDate').value,
    loggedBy: state.currentUser,
    range0: collectRanges('range0List'),
    range2Plus: collectRanges('range2List'),
    range4Plus: collectRanges('range4List'),
    range6Plus: collectRanges('range6List'),
    hoursAvail: document.getElementById('hoursAvail').value || 0,
    hoursUsed: document.getElementById('hoursUsed').value || 0,
    notes: document.getElementById('analyticsNotes').value.trim()
  };

  try {
    const data = await postAction({ action: 'submitAnalytics', entry });
    if (data.ok) {
      if (data.analyticsHistory) { state.analyticsHistory = data.analyticsHistory; saveToCache(state); renderAdminHome(); }
      btn.textContent = `Logged! (${data.pct}%)`;
      btn.classList.add('btn-success');
      document.getElementById('analyticsNotes').value = '';
      openOutro();
      setTimeout(() => {
        btn.textContent = 'Log Court Report';
        btn.classList.remove('btn-success');
        btn.disabled = false;
      }, 2500);
    } else {
      throw new Error('Save failed');
    }
  } catch (err) {
    btn.textContent = 'Log Court Report';
    btn.disabled = false;
    showBanner('Error saving report.', true);
  }
}

async function testAlert() {
  showBanner('Sending test push & email...');
  const data = await postAction({ action: 'sendTestAlert', senderName: state.currentUser });
  showBanner(data.msg || 'Done!', data.ok === false);
}
