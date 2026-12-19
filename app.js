const API_URL = 'https://script.google.com/macros/s/AKfycbxT5uvTSLCIrBD5vrhRvLmlYNm8HZjCKtrMQfdiuQwj2KDZNsfkxBYyYhk3kQgmbqGR/exec';

const params = new URLSearchParams(window.location.search);
const IS_DEV_MODE = params.get('dev') === '1';
const COVER_COOLDOWN_MS = 24 * 60 * 60 * 1000;
const CACHE_KEY = 'courtdesk_cache_v1';

let state = {
  staff: [],
  shifts: [],
  checklist: [],
  assignedTasks: [],
  adminUsers: ['Andy Orban'],
  currentUser: ''
};

// Generates a 180x180 PNG apple-touch-icon: tennis court + tennis ball with a carved-out "C"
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

    const pngUrl = canvas.toDataURL('image/png');
    const link = document.getElementById('appleTouchIcon');
    if (link) link.href = pngUrl;
  } catch (e) {}
}

// Instant cache read so the app never sits blank on launch
function hydrateFromCache() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return false;
    const data = JSON.parse(raw);
    state.staff = data.staff || [];
    state.shifts = data.shifts || [];
    state.checklist = data.checklist || [];
    state.assignedTasks = data.assignedTasks || [];
    if (data.adminUsers) state.adminUsers = data.adminUsers;
    setupLockedIdentity();
    populateMonthFilter();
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

  // At ~2.85s the crisp vector ball lands at the top -> hero card emerges from that spot & waterfall cascades down
  setTimeout(() => {
    document.body.classList.add('waterfall-active');
    overlay.classList.add('fade-out');
    setTimeout(() => {
      overlay.style.display = 'none';
    }, 420);
    setTimeout(() => {
      document.body.classList.remove('waterfall-active');
    }, 1750);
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

  // 1. Render instantly from localStorage cache (0ms!)
  hydrateFromCache();

  // 2. Play the crisp 3-second intro while fresh data loads silently in the background
  if (state.currentUser) playLaunchIntro();

  // 3. Background sync with Google Sheets
  loadData(false);
});

function showBanner(msg, isError = false) {
  const b = document.getElementById('statusBanner');
  b.textContent = msg;
  b.className = isError ? 'banner-err' : 'banner-ok';
  b.style.display = 'block';
  setTimeout(() => { b.style.display = 'none'; }, 4000);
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
    state.assignedTasks = data.assignedTasks || [];
    if (data.adminUsers) state.adminUsers = data.adminUsers;

    saveToCache(data);
    setupLockedIdentity();
    populateMonthFilter();
    renderAll();

    if (manualSync) showBanner('Synced with Google Sheets!');
  } catch (err) {
    if (manualSync || state.shifts.length === 0) {
      showBanner('Failed to sync with Google Sheets: ' + err.message, true);
    }
  }
}

function renderAll() {
  renderHome();
  renderShifts();
  renderChecklist();
  renderAssignedTasks();
}

function setupLockedIdentity() {
  const assignSel = document.getElementById('assignToSelect');
  const initialSel = document.getElementById('initialUserSelect');
  const devBar = document.getElementById('devBar');
  const devSel = document.getElementById('devPreviewSelect');
  const names = state.staff.map(s => s.fullName);

  assignSel.innerHTML =
    `<option value="ALL">📢 Everyone (Individual Checklist)</option>` +
    names.map(n => `<option value="${n}">${n}</option>`).join('');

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
  updateAdminUI();
  renderAll();
}

function lockUserIdentity() {
  const chosen = document.getElementById('initialUserSelect').value;
  if (!chosen) return;
  state.currentUser = chosen;
  localStorage.setItem('proshop_user', chosen);
  document.getElementById('lockedUserName').textContent = chosen;
  document.getElementById('loginModal').style.display = 'none';
  updateAdminUI();
  renderAll();
  playLaunchIntro();
}

function updateAdminUI() {
  const isAdmin = state.adminUsers.includes(state.currentUser);
  document.getElementById('adminBadge').style.display = isAdmin ? 'inline-block' : 'none';
  document.getElementById('adminTaskPanel').style.display = (isAdmin || IS_DEV_MODE) ? 'block' : 'none';
}

function getTodayStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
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

function renderHome() {
  const firstName = state.currentUser ? state.currentUser.split(' ')[0] : 'there';
  document.getElementById('welcomeHeadline').textContent = `Welcome back, ${firstName}!`;

  const todayAm = isUserOnShiftToday('AM');
  const todayPm = isUserOnShiftToday('PM');
  const pill = document.getElementById('todayShiftPill');
  pill.classList.remove('on-shift');

  if (todayAm && todayPm) {
    pill.textContent = '📍 On AM & PM Shift Today';
    pill.classList.add('on-shift');
  } else if (todayAm) {
    pill.textContent = '📍 On AM Shift Today';
    pill.classList.add('on-shift');
  } else if (todayPm) {
    pill.textContent = '📍 On PM Shift Today';
    pill.classList.add('on-shift');
  } else {
    pill.textContent = '🏖️ Off Shift Today';
  }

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
      return `
        <div class="mini-shift-row">
          <div>
            <div><span class="badge ${slotBadge}">${s.slot}</span><strong>${s.day ? s.day + ', ' : ''}${s.displayDate}</strong></div>
            <div class="shift-meta">${s.time}</div>
          </div>
          <div>${btn}</div>
        </div>
      `;
    }).join('');
  }

  const openNext = state.shifts.filter(s => s.isOpen).slice(0, 3);
  const openContainer = document.getElementById('homeOpenShifts');
  if (openNext.length === 0) {
    openContainer.innerHTML = '<div class="task-sub">All shifts are currently covered!</div>';
  } else {
    openContainer.innerHTML = openNext.map(s => {
      const slotBadge = s.slot === 'AM' ? 'badge-am' : 'badge-pm';
      return `
        <div class="mini-shift-row">
          <div>
            <div><span class="badge ${slotBadge}">${s.slot}</span><span class="badge badge-open">OPEN</span><strong>${s.day ? s.day + ', ' : ''}${s.displayDate}</strong></div>
            <div class="shift-meta">${s.time}</div>
          </div>
          <div><button class="btn btn-warn" onclick="claimShift(${s.row}, '${s.slot}', this)">Claim</button></div>
        </div>
      `;
    }).join('');
  }

  const isAdmin = state.adminUsers.includes(state.currentUser);
  const tasks = state.assignedTasks.filter(t => {
    if (t.done) return false;
    if (isAdmin || IS_DEV_MODE) return true;
    return t.assignedTo === state.currentUser || !t.assignedTo;
  });
  const taskContainer = document.getElementById('homeAssignedTasks');
  if (tasks.length === 0) {
    taskContainer.innerHTML = '<div class="task-sub">All caught up! No open assigned tasks.</div>';
  } else {
    taskContainer.innerHTML = tasks.map(t => `
      <div class="task-row" id="home-task-row-${t.id}">
        <input type="checkbox" onchange="toggleAssigned('${t.id}')" />
        <div>
          <div class="task-label"><strong>[${t.shiftType}]</strong> ${t.label}</div>
          <div class="task-sub">For: ${t.assignedTo}${t.dueDate ? ' • Due: ' + t.dueDate : ''}</div>
        </div>
      </div>
    `).join('');
  }
}

function populateMonthFilter() {
  const sel = document.getElementById('monthFilter');
  const currentVal = sel.value;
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

  sel.innerHTML = '<option value="ALL">All Upcoming Dates</option>' +
    Array.from(months.entries()).map(([k, label]) => `<option value="${k}">${label}</option>`).join('');

  if (currentVal && Array.from(sel.options).some(o => o.value === currentVal)) {
    sel.value = currentVal;
  }
}

function renderShifts() {
  const container = document.getElementById('shiftsContainer');
  const monthFilter = document.getElementById('monthFilter').value;
  const shiftFilter = document.getElementById('shiftFilter').value;

  const filtered = state.shifts.filter(s => {
    if (monthFilter !== 'ALL' && !s.dateStr.startsWith(monthFilter)) return false;
    if (shiftFilter === 'OPEN' && !s.isOpen) return false;
    if (shiftFilter === 'MINE' && s.staff.toLowerCase().indexOf(state.currentUser.toLowerCase()) === -1) return false;
    return true;
  });

  if (filtered.length === 0) {
    container.innerHTML = '<div class="card">No shifts match this filter.</div>';
    return;
  }

  container.innerHTML = filtered.map(s => {
    const isMine = s.staff.toLowerCase().indexOf(state.currentUser.toLowerCase()) !== -1;
    const slotBadge = s.slot === 'AM' ? 'badge-am' : 'badge-pm';
    const coverLocked = s.coverSentRecent || isCoverLockedLocally(s.row, s.slot);
    let actionBtn = '';

    if (isMine && (coverLocked || s.isOpen)) {
      actionBtn = `<button class="btn" disabled>Request Sent</button>`;
    } else if (s.isOpen) {
      actionBtn = `<button class="btn btn-warn" onclick="claimShift(${s.row}, '${s.slot}', this)">Claim Shift</button>`;
    } else if (isMine) {
      actionBtn = `<button class="btn btn-outline" onclick="requestCover(${s.row}, '${s.slot}', '${s.staff}', this)">Need Cover</button>`;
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
        <div>${actionBtn}</div>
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
  if (shiftObj) {
    shiftObj.coverSentRecent = true;
    shiftObj.isOpen = true;
  }
  if (btnEl) {
    btnEl.textContent = 'Request Sent';
    btnEl.disabled = true;
    btnEl.className = 'btn';
  }
  showBanner('Sending cover alert...');

  try {
    const data = await postAction({ action: 'requestCover', row, slot, currentStaff, reason });
    if (data.shifts) {
      data.shifts.forEach(s => {
        if (isCoverLockedLocally(s.row, s.slot)) s.coverSentRecent = true;
      });
      state.shifts = data.shifts;
      saveToCache(state);
    }
    renderHome();
    renderShifts();
    showBanner(data.msg || 'Request sent!', Boolean(data.cooldown));
  } catch (err) {
    showBanner('Error sending alert: ' + err.message, true);
  }
}

async function claimShift(row, slot, btnEl) {
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Claiming...';
  }

  try {
    const data = await postAction({ action: 'claimShift', row, slot, staffName: state.currentUser });
    clearCoverLockLocally(row, slot);

    if (data.alreadyClaimed) {
      showBanner('Already claimed by ' + data.claimedBy, true);
      if (data.shifts) {
        state.shifts = data.shifts;
        saveToCache(state);
        renderAll();
      }
      return;
    }

    if (btnEl) {
      btnEl.textContent = 'Claimed!';
      btnEl.className = 'btn btn-success';
    }
    showBanner('Shift claimed! Updating to Need Cover in 10s.');

    if (data.shifts) {
      state.shifts = data.shifts;
      saveToCache(state);
    }

    setTimeout(() => {
      renderAll();
    }, 10000);
  } catch (err) {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = 'Claim Shift';
    }
    showBanner('Error claiming shift: ' + err.message, true);
  }
}

function renderChecklist() {
  const isAdmin = state.adminUsers.includes(state.currentUser) || IS_DEV_MODE;
  const showAm = isAdmin || isUserOnShiftToday('AM');
  const showPm = isAdmin || isUserOnShiftToday('PM');

  const amCard = document.getElementById('amChecklistCard');
  const pmCard = document.getElementById('pmChecklistCard');
  const offNotice = document.getElementById('offShiftNotice');

  amCard.style.display = showAm ? 'block' : 'none';
  pmCard.style.display = showPm ? 'block' : 'none';
  offNotice.style.display = (!showAm && !showPm) ? 'block' : 'none';

  const am = state.checklist.filter(t => t.phase === 'AM Shift');
  const pm = state.checklist.filter(t => t.phase === 'PM Shift');

  const renderList = (items) => items.length === 0
    ? '<div class="task-sub">No tasks loaded. Tap Sync.</div>'
    : items.map(t => `
      <div class="task-row">
        <input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleChecklist('${t.id}')" />
        <div>
          <div class="task-label ${t.done ? 'done' : ''}">${t.label}</div>
          ${t.done ? `<div class="task-sub">Done by ${t.by} at ${t.time}</div>` : ''}
        </div>
      </div>
    `).join('');

  document.getElementById('amChecklistContainer').innerHTML = renderList(am);
  document.getElementById('pmChecklistContainer').innerHTML = renderList(pm);
}

async function toggleChecklist(taskId) {
  const data = await postAction({ action: 'toggleChecklist', taskId, staffName: state.currentUser });
  if (data.checklist) {
    state.checklist = data.checklist;
    saveToCache(state);
    renderChecklist();
  }
}

function renderAssignedTasks() {
  const container = document.getElementById('assignedTasksContainer');
  const isAdmin = state.adminUsers.includes(state.currentUser);
  const visible = state.assignedTasks.filter(t => {
    if (t.done) return false;
    if (isAdmin || IS_DEV_MODE) return true;
    return t.assignedTo === state.currentUser || !t.assignedTo;
  });

  if (visible.length === 0) {
    container.innerHTML = '<div class="task-sub">All caught up! No open assigned tasks.</div>';
    return;
  }

  container.innerHTML = visible.map(t => `
    <div class="task-row" id="task-row-${t.id}">
      <input type="checkbox" onchange="toggleAssigned('${t.id}')" />
      <div>
        <div class="task-label">
          <strong>[${t.shiftType}]</strong> ${t.label}
        </div>
        <div class="task-sub">For: ${t.assignedTo}${t.dueDate ? ' • Due: ' + t.dueDate : ''}</div>
      </div>
    </div>
  `).join('');
}

async function submitAssignedTask() {
  const btn = document.getElementById('assignTaskBtn');
  const assignedTo = document.getElementById('assignToSelect').value;
  const shiftType = document.getElementById('assignShiftType').value;
  const label = document.getElementById('assignTaskLabel').value.trim();
  const dueDate = document.getElementById('assignDueDate').value.trim();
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
      document.getElementById('assignTaskLabel').value = '';
      document.getElementById('assignDueDate').value = '';
      renderHome();
      renderAssignedTasks();

      btn.textContent = 'Task assigned!';
      btn.classList.add('btn-success');
      showBanner(assignedTo === 'ALL' ? 'Assigned to everyone individually!' : `Task assigned to ${assignedTo}!`);

      setTimeout(() => {
        btn.textContent = '+ Add Task to Agenda';
        btn.classList.remove('btn-success');
        btn.disabled = false;
      }, 2500);
    } else {
      throw new Error('Could not save task.');
    }
  } catch (err) {
    btn.textContent = '+ Add Task to Agenda';
    btn.disabled = false;
    showBanner('Error assigning task: ' + err.message, true);
  }
}

async function toggleAssigned(taskId) {
  ['task-row-' + taskId, 'home-task-row-' + taskId].forEach(id => {
    const el = document.getElementById(id);
    if (el) {
      el.style.opacity = '0.45';
      el.style.textDecoration = 'line-through';
    }
  });
  const data = await postAction({ action: 'toggleAssignedTask', taskId, staffName: state.currentUser });
  if (data.assignedTasks) {
    state.assignedTasks = data.assignedTasks;
    saveToCache(state);
    showBanner('Task completed & archived to sheet!');
    setTimeout(() => {
      renderHome();
      renderAssignedTasks();
    }, 600);
  }
}

function addTimeRange(containerId) {
  const container = document.getElementById(containerId);
  const row = document.createElement('div');
  row.className = 'range-row';
  row.innerHTML = `
    <input type="time" step="900" class="t-start" />
    <span>to</span>
    <input type="time" step="900" class="t-end" />
    <button type="button" class="remove-btn" onclick="this.parentElement.remove()">×</button>
  `;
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
  const pillAvail = document.getElementById('pillHoursAvail');
  const pillUsed = document.getElementById('pillHoursUsed');

  pillAvail.textContent = `Total Hours: ${!isNaN(avail) ? avail : '--'}`;
  pillUsed.textContent = `Hours Used: ${!isNaN(used) ? used : '--'}`;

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
