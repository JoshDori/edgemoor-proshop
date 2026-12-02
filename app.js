const API_URL = 'https://script.google.com/macros/s/AKfycbxT5uvTSLCIrBD5vrhRvLmlYNm8HZjCKtrMQfdiuQwj2KDZNsfkxBYyYhk3kQgmbqGR/exec';

let STATE = { staff: [], shifts: [], checklist: [], adminUsers: [] };
let CURRENT_USER = '';
let CLAIM_INFO = null;

function apiGet(queryParams) {
  return new Promise(function(resolve, reject) {
    const cbName = 'edgemoor_cb_' + Date.now() + '_' + Math.floor(Math.random() * 10000);
    const script = document.createElement('script');
    const timer = setTimeout(function() {
      delete window[cbName];
      script.remove();
      reject(new Error('Google Sheet API timed out. Make sure Code.gs is saved and deployed as a New version with Who has access: Anyone.'));
    }, 12000);

    window[cbName] = function(data) {
      clearTimeout(timer);
      delete window[cbName];
      script.remove();
      resolve(data);
    };

    script.onerror = function() {
      clearTimeout(timer);
      delete window[cbName];
      script.remove();
      reject(new Error('Could not reach Google Apps Script. Verify the deployment is active and set to Anyone.'));
    };

    const sep = queryParams ? '?' + queryParams + '&' : '?';
    script.src = API_URL + sep + 'callback=' + cbName;
    document.body.appendChild(script);
  });
}

async function apiPost(payload) {
  const res = await fetch(API_URL, {
    method: 'POST',
    redirect: 'follow',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

window.onload = async function() {
  const params = new URLSearchParams(window.location.search);
  const presetUser = params.get('user');
  if (presetUser) {
    localStorage.setItem('edgemoor_staff', presetUser.trim());
  }

  const row = params.get('row');
  const slot = params.get('slot');

  try {
    if (row && slot) {
      CLAIM_INFO = await apiGet('action=shiftStatus&row=' + encodeURIComponent(row) + '&slot=' + encodeURIComponent(slot));
      document.getElementById('loadingView').classList.add('hidden');
      renderDirectClaimView(CLAIM_INFO);
      return;
    }

    STATE = await apiGet('');
    document.getElementById('loadingView').classList.add('hidden');

    const savedUser = localStorage.getItem('edgemoor_staff');
    if (!savedUser) {
      document.getElementById('onboardingView').classList.remove('hidden');
      document.getElementById('onboardUserSelect').innerHTML = STATE.staff.map(function(s) {
        return '<option value="' + s.fullName + '">' + s.fullName + '</option>';
      }).join('');
      return;
    }

    CURRENT_USER = savedUser;
    launchDashboard(params.get('admin') === '1');
  } catch (err) {
    document.getElementById('loadingView').innerHTML =
      '<div class="bg-white p-6 rounded-2xl shadow max-w-sm text-center space-y-3">' +
      '<div class="text-rose-600 font-bold">Connection Error</div>' +
      '<div class="text-xs text-slate-600">' + err.message + '</div>' +
      '<button onclick="location.reload()" class="bg-emerald-700 text-white text-xs font-bold px-4 py-2 rounded-xl">Retry</button></div>';
  }
};

function completeOnboarding() {
  const picked = document.getElementById('onboardUserSelect').value;
  localStorage.setItem('edgemoor_staff', picked);
  CURRENT_USER = picked;
  document.getElementById('onboardingView').classList.add('hidden');
  launchDashboard(false);
}

function launchDashboard(isAdminParam) {
  document.getElementById('mainAppView').classList.remove('hidden');
  document.getElementById('anDate').value = new Date().toISOString().split('T')[0];

  const firstName = CURRENT_USER.split(' ')[0];
  document.getElementById('headerStatus').innerText = 'Signed in as ' + CURRENT_USER;
  document.getElementById('userBadge').innerText = firstName;
  document.getElementById('welcomeLabel').innerText = firstName + "'s Overview";
  document.getElementById('analyticsLoggerTag').innerText = 'Logging as ' + CURRENT_USER;

  const isAdmin = (STATE.adminUsers && STATE.adminUsers.indexOf(CURRENT_USER) !== -1) || isAdminParam;
  if (isAdmin) {
    document.getElementById('testAlertBtn').classList.remove('hidden');
  }

  renderMyShiftsTab();
  renderChecklistTab();
  renderScheduleTab();
}

function currentUser() {
  return CURRENT_USER;
}

function renderDirectClaimView(info) {
  document.getElementById('claimLandingView').classList.remove('hidden');
  document.getElementById('claimHeaderTitle').innerText = info.dateLabel + ' · ' + info.slot;
  document.getElementById('claimHeaderTime').innerText = info.time;
  const body = document.getElementById('claimStatusBody');
  const saved = localStorage.getItem('edgemoor_staff') || '';
  const homeUrl = window.location.origin + window.location.pathname + (saved ? '?user=' + encodeURIComponent(saved) : '');

  if (!info.isOpen) {
    body.innerHTML =
      '<div class="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 text-center space-y-2">' +
        '<div class="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto text-2xl font-bold">✓</div>' +
        '<h2 class="text-lg font-extrabold text-slate-900">The shift has been claimed by ' + info.staff + '</h2>' +
        '<p class="text-xs text-slate-600">Pro Shop 2026 has already been updated. No further coverage is needed.</p>' +
      '</div>' +
      '<a href="' + homeUrl + '" class="block w-full text-center bg-slate-900 text-white font-bold text-sm py-3.5 rounded-xl">Return to Edgemoor App</a>';
    return;
  }

  const opts = info.staffList.map(function(s) {
    return '<option value="' + s.fullName + '"' + (s.fullName === saved ? ' selected' : '') + '>' + s.fullName + '</option>';
  }).join('');

  body.innerHTML =
    '<div class="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-1">' +
      '<div class="text-xs font-bold uppercase text-amber-800">Coverage Needed</div>' +
      '<div class="text-sm font-bold text-slate-900">' + (info.staff ? 'Originally: ' + info.staff.replace('?', '') : 'Open Unassigned Shift') + '</div>' +
      (info.notes ? '<div class="text-xs text-slate-600">' + info.notes + '</div>' : '') +
    '</div>' +
    '<div class="space-y-2">' +
      '<label class="block text-xs font-bold uppercase tracking-wider text-slate-500">Confirm Your Name to Claim</label>' +
      '<select id="claimantSelect" class="w-full text-base font-bold border-2 border-slate-300 rounded-xl px-3.5 py-3 bg-white">' + opts + '</select>' +
    '</div>' +
    '<button id="directClaimBtn" onclick="confirmDirectClaim(this)" class="w-full bg-emerald-700 hover:bg-emerald-800 text-white font-extrabold text-base py-4 rounded-2xl shadow-md">Claim This Shift Now</button>';
}

async function confirmDirectClaim(btn) {
  if (btn.disabled) return;
  const name = document.getElementById('claimantSelect').value;
  localStorage.setItem('edgemoor_staff', name);
  const homeUrl = window.location.origin + window.location.pathname + '?user=' + encodeURIComponent(name);

  btn.disabled = true;
  btn.innerText = 'Claiming Shift...';

  try {
    const res = await apiPost({ action: 'claimShift', row: CLAIM_INFO.row, slot: CLAIM_INFO.slot, staffName: name });
    const winner = res.claimedBy || name;
    document.getElementById('claimStatusBody').innerHTML =
      '<div class="bg-emerald-50 border-2 border-emerald-500 rounded-2xl p-5 text-center space-y-2">' +
        '<div class="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center mx-auto text-2xl font-bold">✓</div>' +
        '<h2 class="text-lg font-extrabold text-slate-900">The shift has been claimed by ' + winner + '</h2>' +
        '<p class="text-xs text-slate-600">Pro Shop 2026 has been updated and the team has been notified.</p>' +
      '</div>' +
      '<a href="' + homeUrl + '" class="block w-full text-center bg-slate-900 text-white font-bold text-sm py-3.5 rounded-xl mt-4">Return to Edgemoor App</a>';
  } catch (err) {
    btn.disabled = false;
    btn.innerText = 'Claim This Shift Now';
    alert('Error claiming shift: ' + err.message);
  }
}

function showToast(msg, duration) {
  if (duration === undefined) duration = 2800;
  const banner = document.getElementById('toastBanner');
  document.getElementById('toastText').innerText = msg;
  banner.classList.remove('hidden');
  if (duration > 0) setTimeout(function() { banner.classList.add('hidden'); }, duration);
}

async function refreshAll() {
  document.getElementById('headerStatus').innerText = 'Syncing with Google Sheets...';
  try {
    STATE = await apiGet('');
    renderMyShiftsTab();
    renderChecklistTab();
    renderScheduleTab();
    document.getElementById('headerStatus').innerText = 'Signed in as ' + CURRENT_USER;
    showToast('Schedule & checklist synced!');
  } catch (err) {
    document.getElementById('headerStatus').innerText = 'Sync Error';
    showToast('Sync Error: ' + err.message, 5000);
  }
}

function switchTab(name) {
  ['shifts', 'checklist', 'analytics', 'schedule'].forEach(function(t) {
    document.getElementById('tab-' + t).classList.toggle('hidden', t !== name);
    const nav = document.getElementById('nav-' + t);
    nav.classList.toggle('nav-active', t === name);
    nav.classList.toggle('nav-inactive', t !== name);
  });
}

async function triggerTestAlert(btn) {
  if (btn.disabled) return;
  const orig = btn.innerText;
  btn.disabled = true;
  btn.innerText = 'Sending...';
  try {
    const res = await apiPost({ action: 'sendTestAlert', senderName: currentUser() });
    btn.innerText = '✓ Sent!';
    showToast(res.msg, 4000);
  } catch (err) {
    showToast('Error: ' + err.message, 4500);
  }
  setTimeout(function() { btn.innerText = orig; btn.disabled = false; }, 2500);
}

function renderMyShiftsTab() {
  const meFirst = currentUser().split(' ')[0].toLowerCase();
  const openShifts = STATE.shifts.filter(function(s) { return s.isOpen; });
  const myShifts = STATE.shifts.filter(function(s) { return s.staff.toLowerCase().indexOf(meFirst) !== -1 && !s.isOpen; });
  const doneTasks = STATE.checklist.filter(function(c) { return c.done; }).length;

  document.getElementById('statMyShifts').innerText = myShifts.length;
  document.getElementById('statOpenShifts').innerText = openShifts.length;
  document.getElementById('statChecklist').innerText = doneTasks + '/' + STATE.checklist.length;
  document.getElementById('openCountBadge').innerText = openShifts.length + ' Open';
  document.getElementById('myTotalBadge').innerText = myShifts.length + ' total';

  const nextThree = myShifts.slice(0, 3);
  document.getElementById('nextThreeShiftsList').innerHTML = nextThree.length === 0
    ? '<div class="bg-white rounded-2xl p-4 text-xs text-slate-500 border border-slate-200">No upcoming shifts assigned to ' + currentUser() + '.</div>'
    : nextThree.map(function(s, idx) {
      return '<div class="bg-white rounded-2xl p-4 shadow-sm border-l-4 ' + (idx === 0 ? 'border-emerald-600' : 'border-emerald-300') + ' flex items-center justify-between gap-3">' +
        '<div>' +
          '<div class="flex items-center gap-2">' +
            '<span class="text-xs font-extrabold text-emerald-800 uppercase">' + s.day + ', ' + s.displayDate + ' · ' + s.slot + '</span>' +
            (idx === 0 ? '<span class="text-[10px] font-bold bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full">NEXT UP</span>' : '') +
          '</div>' +
          '<div class="text-sm font-bold text-slate-900 mt-0.5">' + s.time + '</div>' +
          (s.notes ? '<div class="text-xs text-slate-500 mt-0.5">' + s.notes + '</div>' : '') +
        '</div>' +
        '<button data-row="' + s.row + '" data-slot="' + s.slot + '" onclick="handleCover(this)" class="bg-amber-50 active:bg-amber-100 text-amber-800 border border-amber-300 text-xs font-bold px-3.5 py-2 rounded-xl shrink-0">Need Cover</button>' +
      '</div>';
    }).join('');

  document.getElementById('openShiftsList').innerHTML = openShifts.length === 0
    ? '<div class="bg-white rounded-2xl p-4 text-xs text-slate-500 border border-slate-200">Zero open shifts right now — full coverage!</div>'
    : openShifts.slice(0, 12).map(function(s) {
      return '<div class="bg-white rounded-2xl p-4 shadow-sm border-l-4 border-rose-500 flex items-center justify-between gap-3">' +
        '<div>' +
          '<div class="text-xs font-extrabold text-rose-600 uppercase">' + s.day + ', ' + s.displayDate + ' · ' + s.slot + '</div>' +
          '<div class="text-sm font-bold text-slate-900">' + s.time + '</div>' +
          '<div class="text-xs text-slate-500 mt-0.5">' + (s.staff ? 'Needs cover: ' + s.staff : 'Unassigned slot') + (s.notes ? ' · ' + s.notes : '') + '</div>' +
        '</div>' +
        '<button data-row="' + s.row + '" data-slot="' + s.slot + '" onclick="handleClaim(this)" class="bg-emerald-700 active:bg-emerald-800 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-sm shrink-0">Claim Shift</button>' +
      '</div>';
    }).join('');

  document.getElementById('myFullScheduleList').innerHTML = myShifts.length === 0
    ? '<div class="bg-white rounded-2xl p-4 text-xs text-slate-500 border border-slate-200">No upcoming shifts on file.</div>'
    : myShifts.map(function(s) {
      return '<div class="bg-white rounded-xl p-3.5 border border-slate-200 flex items-center justify-between gap-3">' +
        '<div>' +
          '<div class="text-xs font-bold text-slate-700">' + s.day + ', ' + s.displayDate + ' · ' + s.slot + '</div>' +
          '<div class="text-xs text-slate-500">' + s.time + (s.notes ? ' · ' + s.notes : '') + '</div>' +
        '</div>' +
        '<button data-row="' + s.row + '" data-slot="' + s.slot + '" onclick="handleCover(this)" class="text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg shrink-0">Need Cover</button>' +
      '</div>';
    }).join('');
}

async function handleClaim(btn) {
  if (btn.disabled) return;
  const row = parseInt(btn.getAttribute('data-row'), 10);
  const slot = btn.getAttribute('data-slot');
  btn.disabled = true;
  btn.innerText = 'Claiming...';
  btn.classList.remove('bg-emerald-700');
  btn.classList.add('bg-slate-500');

  try {
    const res = await apiPost({ action: 'claimShift', row: row, slot: slot, staffName: currentUser() });
    if (res.alreadyClaimed) {
      btn.innerText = 'Already Claimed';
      showToast('The shift has been claimed by ' + res.claimedBy, 4000);
    } else {
      btn.innerText = '✓ Claimed!';
      btn.classList.remove('bg-slate-500');
      btn.classList.add('bg-emerald-600');
      showToast('The shift has been claimed by ' + res.claimedBy + '!');
    }
    setTimeout(function() {
      STATE.shifts = res.shifts;
      renderMyShiftsTab();
      renderScheduleTab();
    }, 900);
  } catch (err) {
    btn.disabled = false;
    btn.innerText = 'Claim Shift';
    showToast('Error: ' + err.message, 4000);
  }
}

async function handleCover(btn) {
  if (btn.disabled) return;
  const row = parseInt(btn.getAttribute('data-row'), 10);
  const slot = btn.getAttribute('data-slot');
  const reason = prompt('Optional note for the team (e.g. Class until 3pm):');
  if (reason === null) return;

  btn.disabled = true;
  btn.innerText = 'Sending...';
  btn.classList.remove('bg-amber-50', 'text-amber-800');
  btn.classList.add('bg-slate-600', 'text-white');

  try {
    const res = await apiPost({ action: 'requestCover', row: row, slot: slot, currentStaff: currentUser(), reason: reason });
    btn.innerText = '✓ Cover Requested';
    btn.classList.remove('bg-slate-600');
    btn.classList.add('bg-emerald-700');
    showToast('Push & email alerts sent to team!');
    setTimeout(function() {
      STATE.shifts = res.shifts;
      renderMyShiftsTab();
      renderScheduleTab();
    }, 900);
  } catch (err) {
    btn.disabled = false;
    btn.innerText = 'Need Cover';
    showToast('Error: ' + err.message, 4000);
  }
}

function renderChecklistTab() {
  const doneCount = STATE.checklist.filter(function(t) { return t.done; }).length;
  document.getElementById('checklistProgressBadge').innerText = doneCount + ' / ' + STATE.checklist.length;

  const phases = ['Opening (AM)', 'Mid-Day Handover', 'Closing (PM)'];
  document.getElementById('checklistContainer').innerHTML = phases.map(function(phase) {
    const items = STATE.checklist.filter(function(t) { return t.phase === phase; });
    return '<div class="bg-white rounded-2xl p-4 shadow-sm border border-slate-200 space-y-2.5">' +
      '<h3 class="text-xs font-extrabold uppercase tracking-wider text-emerald-800">' + phase + '</h3>' +
      items.map(function(t) {
        return '<div data-task="' + t.id + '" onclick="toggleTask(this)" class="flex items-start gap-3 p-2.5 rounded-xl border ' + (t.done ? 'bg-slate-50 border-slate-200' : 'bg-white border-slate-200') + ' cursor-pointer">' +
          '<input type="checkbox" ' + (t.done ? 'checked' : '') + ' class="mt-0.5 w-5 h-5 rounded text-emerald-700 pointer-events-none" />' +
          '<div class="flex-1">' +
            '<div class="text-sm font-semibold ' + (t.done ? 'line-through text-slate-400' : 'text-slate-800') + '">' + t.label + '</div>' +
            (t.done ? '<div class="text-[11px] text-emerald-700 font-medium mt-0.5">Done by ' + t.by + ' at ' + t.time + '</div>' : '') +
          '</div>' +
        '</div>';
      }).join('') +
    '</div>';
  }).join('');
}

async function toggleTask(el) {
  const taskId = el.getAttribute('data-task');
  showToast('Saving checklist...', 1500);
  try {
    const res = await apiPost({ action: 'toggleChecklist', taskId: taskId, staffName: currentUser() });
    STATE.checklist = res.checklist;
    renderChecklistTab();
    renderMyShiftsTab();
  } catch (err) {
    showToast('Error: ' + err.message, 3000);
  }
}

function calcUtil() {
  const avail = parseFloat(document.getElementById('anAvail').value) || 0;
  const used = parseFloat(document.getElementById('anUsed').value) || 0;
  const pct = avail > 0 ? Math.round((used / avail) * 100) : 0;
  document.getElementById('utilPreview').innerText = pct + '%';
}

async function submitAnalytics(btn) {
  if (btn.disabled) return;
  const origText = 'Save Court Report to Google Sheet';
  const confirmBox = document.getElementById('analyticsConfirmBox');
  confirmBox.classList.add('hidden');

  btn.disabled = true;
  btn.innerText = 'Saving Report...';
  btn.classList.remove('bg-emerald-700', 'hover:bg-emerald-800', 'bg-emerald-600');
  btn.classList.add('bg-slate-600');

  const entry = {
    date: document.getElementById('anDate').value,
    loggedBy: currentUser(),
    range0: document.getElementById('anRange0').value.trim(),
    range2Plus: document.getElementById('anRange2').value.trim(),
    range4Plus: document.getElementById('anRange4').value.trim(),
    range6Plus: document.getElementById('anRange6').value.trim(),
    hoursAvail: document.getElementById('anAvail').value,
    hoursUsed: document.getElementById('anUsed').value,
    notes: document.getElementById('anNotes').value.trim()
  };

  try {
    const res = await apiPost({ action: 'submitAnalytics', entry: entry });
    btn.innerText = '✓ Confirmed & Saved!';
    btn.classList.remove('bg-slate-600');
    btn.classList.add('bg-emerald-600');
    confirmBox.innerText = '✓ Confirmed (' + res.pct + '% utilization) — Saved by ' + currentUser() + '!';
    confirmBox.classList.remove('hidden');
    showToast('Court report saved to Google Sheet!');

    ['anRange0', 'anRange2', 'anRange4', 'anRange6', 'anAvail', 'anUsed', 'anNotes'].forEach(function(id) {
      document.getElementById(id).value = '';
    });
    document.getElementById('utilPreview').innerText = '0%';

    setTimeout(function() {
      btn.innerText = origText;
      btn.classList.remove('bg-emerald-600');
      btn.classList.add('bg-emerald-700', 'hover:bg-emerald-800');
      btn.disabled = false;
    }, 3000);
  } catch (err) {
    btn.innerText = origText;
    btn.classList.remove('bg-slate-600');
    btn.classList.add('bg-emerald-700');
    btn.disabled = false;
    showToast('Error: ' + err.message, 4500);
  }
}

function renderScheduleTab() {
  const filter = document.getElementById('monthFilter').value;
  const filtered = STATE.shifts.filter(function(s) { return filter === 'ALL' || s.dateStr.indexOf(filter) === 0; });
  const meFirst = currentUser().split(' ')[0].toLowerCase();

  document.getElementById('fullScheduleList').innerHTML = filtered.slice(0, 60).map(function(s) {
    const isMine = s.staff.toLowerCase().indexOf(meFirst) !== -1;
    return '<div class="bg-white rounded-xl p-3.5 border border-slate-200 flex items-center justify-between gap-2">' +
      '<div>' +
        '<div class="text-xs font-semibold text-slate-500">' + s.day + ', ' + s.displayDate + ' · ' + s.slot + ' (' + s.time + ')</div>' +
        '<div class="text-sm font-bold ' + (s.isOpen ? 'text-rose-600' : 'text-slate-900') + '">' +
          (s.staff || 'OPEN') + (isMine ? ' <span class="text-[10px] bg-emerald-100 text-emerald-800 px-1.5 py-0.5 rounded ml-1">YOU</span>' : '') +
        '</div>' +
        (s.notes ? '<div class="text-[11px] text-slate-500">' + s.notes + '</div>' : '') +
      '</div>' +
      (s.isOpen
        ? '<button data-row="' + s.row + '" data-slot="' + s.slot + '" onclick="handleClaim(this)" class="bg-emerald-700 text-white text-xs font-bold px-3 py-2 rounded-lg shrink-0">Claim</button>'
        : (isMine ? '<button data-row="' + s.row + '" data-slot="' + s.slot + '" onclick="handleCover(this)" class="bg-amber-50 text-amber-800 border border-amber-200 text-xs font-semibold px-2.5 py-1.5 rounded-lg shrink-0">Need Cover</button>' : '')
      ) +
    '</div>';
  }).join('');
}
