const API_URL = 'https://script.google.com/macros/s/AKfycbxT5uvTSLCIrBD5vrhRvLmlYNm8HZjCKtrMQfdiuQwj2KDZNsfkxBYyYhk3kQgmbqGR/exec';

let state = {
  staff: [],
  shifts: [],
  checklist: [],
  assignedTasks: [],
  adminUsers: ['Josh Dori', 'Andy Orban'],
  currentUser: ''
};

document.addEventListener('DOMContentLoaded', () => {
  const today = new Date().toISOString().split('T')[0];
  const dateInput = document.getElementById('analyticsDate');
  if (dateInput) dateInput.value = today;

  // Start each analytics tier with 1 blank 15-min range picker
  ['range0List', 'range2List', 'range4List', 'range6List'].forEach(id => addTimeRange(id));

  const params = new URLSearchParams(window.location.search);
  const urlUser = params.get('user');
  if (urlUser) localStorage.setItem('proshop_user', urlUser);
  state.currentUser = localStorage.getItem('proshop_user') || '';

  loadData();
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

async function loadData() {
  try {
    const res = await fetch(API_URL);
    const data = await res.json();
    state.staff = data.staff || [];
    state.shifts = data.shifts || [];
    state.checklist = data.checklist || [];
    state.assignedTasks = data.assignedTasks || [];
    if (data.adminUsers) state.adminUsers = data.adminUsers;

    populateUserDropdown();
    populateMonthFilter();
    renderShifts();
    renderChecklist();
    renderAssignedTasks();
  } catch (err) {
    showBanner('Failed to sync with Google Sheets: ' + err.message, true);
  }
}

function populateUserDropdown() {
  const sel = document.getElementById('userSelect');
  const assignSel = document.getElementById('assignToSelect');
  const names = state.staff.map(s => s.fullName);

  // Include admins in the user switcher (not in Shift dropdowns / Staff_Directory)
  const allUsers = [...names];
  state.adminUsers.forEach(a => {
    if (!allUsers.includes(a)) allUsers.push(a);
  });

  sel.innerHTML = allUsers.map(n => `<option value="${n}">${n}</option>`).join('');
  assignSel.innerHTML = names.map(n => `<option value="${n}">${n}</option>`).join('');

  if (state.currentUser && allUsers.includes(state.currentUser)) {
    sel.value = state.currentUser;
  } else if (allUsers.length > 0) {
    state.currentUser = allUsers[0];
    sel.value = state.currentUser;
  }
  updateAdminUI();
}

function onUserChange() {
  state.currentUser = document.getElementById('userSelect').value;
  localStorage.setItem('proshop_user', state.currentUser);
  updateAdminUI();
  renderShifts();
  renderAssignedTasks();
}

function updateAdminUI() {
  const isAdmin = state.adminUsers.includes(state.currentUser);
  document.getElementById('adminBadge').style.display = isAdmin ? 'inline-block' : 'none';
  document.getElementById('adminTaskPanel').style.display = isAdmin ? 'block' : 'none';
}

function populateMonthFilter() {
  const sel = document.getElementById('monthFilter');
  const currentVal = sel.value;
  const months = new Map();

  state.shifts.forEach(s => {
    if (!s.dateStr) return;
    const ym = s.dateStr.slice(0, 7); // YYYY-MM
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
    let actionBtn = '';
    if (s.isOpen) {
      actionBtn = `<button class="btn btn-warn" onclick="claimShift(${s.row}, '${s.slot}')">Claim Shift</button>`;
    } else if (isMine) {
      actionBtn = `<button class="btn btn-outline" onclick="requestCover(${s.row}, '${s.slot}', '${s.staff}')">Need Cover</button>`;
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

async function requestCover(row, slot, currentStaff) {
  const reason = prompt('Optional note for the team (e.g., running late, conflict):') || '';
  showBanner('Sending cover alert...');
  const data = await postAction({ action: 'requestCover', row, slot, currentStaff, reason });
  if (data.shifts) {
    state.shifts = data.shifts;
    renderShifts();
    showBanner('Cover alert sent!');
  }
}

async function claimShift(row, slot) {
  showBanner('Claiming shift...');
  const data = await postAction({ action: 'claimShift', row, slot, staffName: state.currentUser });
  if (data.alreadyClaimed) {
    showBanner('Already claimed by ' + data.claimedBy, true);
  } else {
    showBanner('Shift claimed! Team notified.');
  }
  if (data.shifts) {
    state.shifts = data.shifts;
    renderShifts();
  }
}

function renderChecklist() {
  const am = state.checklist.filter(t => t.phase === 'AM Shift');
  const pm = state.checklist.filter(t => t.phase === 'PM Shift');

  const renderList = (items) => items.length === 0
    ? '<div class="task-sub">No tasks loaded. Tap Sync Now.</div>'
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
    renderChecklist();
  }
}

function renderAssignedTasks() {
  const container = document.getElementById('assignedTasksContainer');
  const isAdmin = state.adminUsers.includes(state.currentUser);
  const visible = isAdmin
    ? state.assignedTasks
    : state.assignedTasks.filter(t => t.assignedTo === state.currentUser || !t.assignedTo);

  if (visible.length === 0) {
    container.innerHTML = '<div class="task-sub">No assigned tasks right now.</div>';
    return;
  }

  container.innerHTML = visible.map(t => `
    <div class="task-row">
      <input type="checkbox" ${t.done ? 'checked' : ''} onchange="toggleAssigned('${t.id}')" />
      <div>
        <div class="task-label ${t.done ? 'done' : ''}">
          <strong>[${t.shiftType}]</strong> ${t.label}
        </div>
        <div class="task-sub">For: ${t.assignedTo}${t.dueDate ? ' • Due: ' + t.dueDate : ''}${t.done ? ' • Done: ' + t.completedAt : ''}</div>
      </div>
    </div>
  `).join('');
}

async function submitAssignedTask() {
  const assignedTo = document.getElementById('assignToSelect').value;
  const shiftType = document.getElementById('assignShiftType').value;
  const label = document.getElementById('assignTaskLabel').value.trim();
  const dueDate = document.getElementById('assignDueDate').value.trim();
  if (!label) return showBanner('Enter a task description.', true);

  const data = await postAction({
    action: 'addAssignedTask',
    task: { assignedTo, shiftType, label, dueDate, assignedBy: state.currentUser }
  });
  if (data.assignedTasks) {
    state.assignedTasks = data.assignedTasks;
    document.getElementById('assignTaskLabel').value = '';
    document.getElementById('assignDueDate').value = '';
    renderAssignedTasks();
    showBanner('Task added to ' + assignedTo + '\'s agenda!');
  }
}

async function toggleAssigned(taskId) {
  const data = await postAction({ action: 'toggleAssignedTask', taskId, staffName: state.currentUser });
  if (data.assignedTasks) {
    state.assignedTasks = data.assignedTasks;
    renderAssignedTasks();
  }
}

// 15-minute increment time pickers for Court Analytics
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

async function submitAnalytics() {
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

  showBanner('Saving court report...');
  const data = await postAction({ action: 'submitAnalytics', entry });
  if (data.ok) {
    showBanner(`Logged! Court utilization: ${data.pct}%`);
    document.getElementById('analyticsNotes').value = '';
  } else {
    showBanner('Error saving report.', true);
  }
}

async function testAlert() {
  showBanner('Sending test push & email...');
  const data = await postAction({ action: 'sendTestAlert', senderName: state.currentUser });
  if (data.ok) showBanner(data.msg);
}
