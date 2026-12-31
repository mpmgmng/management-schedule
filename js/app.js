// MPMG MUSIC Schedule v55 — app.js

import {
  $,
  ALLOWED_LOAN_TEAMS,
  COMPANY_EMAIL_DOMAIN,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  EmailAuthProvider,
  ROLE_LABELS,
  ROLE_PRESETS,
  addDoc,
  appRuntime,
  auth,
  browserLocalPersistence,
  collection,
  createUserWithEmailAndPassword,
  db,
  deleteDoc,
  doc,
  getSecondaryAuth,
  isPlaceholderConfig,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  state,
  updateDoc,
  updatePassword,
} from './firebase-state.js?v=102';
import {
  applyThemeMode,
  buildArtistSchedulesBriefingText,
  buildArtistsSummaryBriefingText,
  buildDailyBriefingText,
  buildManagerSchedulesBriefingText,
  buildManagersSummaryBriefingText,
  buildSingleScheduleBriefingText,
  canBookVehicleForUser,
  canAssignAllDepartments,
  canAssignDepartment,
  canAssignSchedules,
  canDeleteScheduleItem,
  canMarkOtherDeptsNone,
  canManageVehicleLoans,
  copyTextToClipboard,
  esc,
  findScheduleById,
  formatDisplayTitle,
  formatScheduleDisplayTitle,
  formatShortDateLabel,
  getArtistDisplayName,
  getEffectiveUser,
  getRealStaffProfile,
  getStoredThemeMode,
  getTaskCustomText,
  getTodayKstStr,
  getVehicleDayStatus,
  getVehicleOwner,
  getVisibleSchedules,
  isAdminRole,
  isCancelledSchedule,
  isDarkThemeActive,
  isInfoOnly,
  isMySchedule,
  markAllMyChangesSeen,
  pad2,
  recomputeMyChanges,
  renderMyChangesBannerInto,
  shiftDateStr,
  getMainScrollEl,
  scrollMainToTop,
  showToast,
  ymKey,
} from './utils.js?v=102';
import {
  cancelCoalescedQaWrite,
  checkForAppUpdate,
  ensureSchedulesCoverDate,
  ensureSchedulesCoverMonth,
  ensureVbYearLoaded,
  flushAllCoalescedQaWrites,
  isDateCoveredBySubscribedRange,
  clearAllActivityLogs,
  loadActivityLogs,
  queueCoalescedQaWrite,
  runAssignmentReset,
  runGlobalNotifsCleanup,
  saveUserChipFilters,
  startRealtimeListeners,
  stopRealtimeListeners,
  subscribeAnnualRecordsForYear,
  writeLog,
} from './data-sync.js?v=102';
import {
  floatingTip,
  getVisibleTabOrder,
  handleDateShift,
  handleListMonthShift,
  handleMonthChange,
  handleWeekShift,
  hideDeptTooltip,
  isInsideHorizontalScroller,
  openCalDayModal,
  populateFilterOptions,
  pushNavHistory,
  renderActiveTab,
  renderAppShell,
  renderSchedulesTab,
  scrollMySchedulesToToday,
  showBusyTooltip,
  showConflictTooltip,
  showStatusTooltip,
  showMyChangesTooltip,
  showCalDayTooltip,
  showDeptTooltip,
  switchTab,
  renderImpersonateModalBody,
  updateImpersonateOptions,
  updateStickyBarStuck,
  resetMobileStickyHeader,
  suppressMobileStickyAutoToggle,
  updateStickyOffsets,
} from './views-schedule.js?v=102';
import { renderArtistsTab, renderManagersTab, renderQuickAssignTab, renderSettingsTab } from './views-manage.js?v=102';
import { bindChecklistEvents } from './checklist.js?v=102';
import {
  APPS_SCRIPT_TEMPLATE,
  buildAnnualTabBriefingText,
  exportAnnualTabCsv,
  openAnnualImportModal,
  previewExpenseImport,
  previewMultiyearImport,
  renderAnnualTab,
  runAnnualAutoSync,
  saveExpenseRecordsToFirestore,
  switchAnnualImportTab,
} from './views-annual.js?v=102';
import {
  MNG_OFFICE_ORIGIN,
  applyCurrentLocationToOrigin,
  calculateMngDriveTime,
  closePlaceAutocomplete,
  copyMngTimelineText,
  createDefaultWaypoint,
  initPlaceAutocomplete,
  normalizeCompanyLocation,
  openMngTimePicker,
  refreshMngDriveCardView,
  refreshMngTimetablesFromInputs,
  refreshMngTransitLinks,
  renderMngStepperRows,
  renderTimePickerModalState,
  setMngTargetArrivalTime,
  tpState,
  updateScheduleMapLinks,
} from './transit.js?v=102';
import {
  MOBILE_SELECT_SELECTOR,
  buildVehicleTriggerHtml,
  closeModal,
  closeVehiclePicker,
  getActiveVehiclePickerCtx,
  openVehiclePicker,
  getTopOpenModal,
  openBulkStaffModal,
  openModal,
  openMyAccountModal,
  openScheduleModal,
  openSelectSheet,
  openStaffModal,
  openVehicleBoardModal,
  openVehicleLoanModal,
  parseBulkStaffText,
  refreshVehicleLoanOptions,
  renderBulkPreview,
  renderModalManagerBox,
  renderVehicleBoardModal,
  showAppConfirm,
  submitAppDialog,
  syncMobileSelectTrigger,
  syncMobileSelectTriggers,
  updateRoleHintBanner,
  updateVehicleLoanHint,
  updateVisibilityHint,
} from './modals.js?v=102';
import { flushAllPendingQaPushes, initNotifications, notifyScheduleChange, syncNotificationListenerForEffectiveUser } from './notifications.js?v=102';

const cloneObj = (obj) => {
  if (!obj) return {};
  return typeof structuredClone === 'function' ? structuredClone(obj) : JSON.parse(JSON.stringify(obj));
};

let isLoggingInNow = false;

function normalizeLoginEmail(raw) {
  const val = String(raw || '').trim().replace(/\s+/g, '');
  if (!val) return '';
  return (val.includes('@') ? val : `${val}${COMPANY_EMAIL_DOMAIN}`).toLowerCase();
}

function syncLoginIdSuffix() {
  const wrap = $('loginIdWrap');
  const input = $('loginEmail');
  if (!wrap || !input) return;
  wrap.classList.toggle('has-at', input.value.includes('@'));
}

function syncLoginClearButtons() {
  const emailVal = $('loginEmail')?.value || '';
  const pwVal = $('loginPassword')?.value || '';
  $('btnClearLoginEmail')?.classList.toggle('hidden', emailVal.length === 0);
  $('btnClearLoginPassword')?.classList.toggle('hidden', pwVal.length === 0);
}

$('loginEmail')?.addEventListener('input', () => { syncLoginIdSuffix(); syncLoginClearButtons(); });

$('loginEmail')?.addEventListener('change', () => { syncLoginIdSuffix(); syncLoginClearButtons(); });

$('loginPassword')?.addEventListener('input', syncLoginClearButtons);

$('loginPassword')?.addEventListener('change', syncLoginClearButtons);

$('btnClearLoginEmail')?.addEventListener('click', () => {
  const input = $('loginEmail');
  if (!input) return;
  input.value = '';
  syncLoginIdSuffix();
  syncLoginClearButtons();
  input.focus();
});

$('btnClearLoginPassword')?.addEventListener('click', () => {
  const input = $('loginPassword');
  if (!input) return;
  input.value = '';
  syncLoginClearButtons();
  input.focus();
});

syncLoginIdSuffix();

syncLoginClearButtons();

$('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('authError').style.color = 'var(--danger)';
  $('authError').textContent = '';
  if (isPlaceholderConfig) {
    $('authError').textContent = '먼저 코드 상단의 firebaseConfig 값을 실제 키로 입력해 주세요.';
    return;
  }
  const loginEmail = normalizeLoginEmail($('loginEmail').value);
  if (!loginEmail) {
    $('authError').textContent = '회사 아이디를 입력해 주세요.';
    $('loginEmail').focus();
    return;
  }
  isLoggingInNow = true;
  try {
    await setPersistence(auth, browserLocalPersistence);
    await signInWithEmailAndPassword(auth, loginEmail, $('loginPassword').value);
  } catch (err) {
    const code = err?.code || '';
    if (code === 'auth/network-request-failed') {
      $('authError').textContent = '네트워크 연결 오류입니다. 모바일 데이터/Wi-Fi 상태를 확인하거나 Chrome/Safari 앱에서 열어 주세요.';
    } else if (code === 'auth/unauthorized-domain') {
      $('authError').textContent = '허용되지 않은 도메인입니다. Firebase 승인된 도메인을 확인해 주세요.';
    } else if (code === 'auth/too-many-requests') {
      $('authError').textContent = '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    } else {
      $('authError').textContent = `로그인 실패: 아이디 또는 비밀번호를 확인해 주세요. (${code || '오류'})`;
    }
  } finally {
    isLoggingInNow = false;
  }
});

$('btnResetPassword').addEventListener('click', async () => {
  const email = normalizeLoginEmail($('loginEmail').value);
  const errEl = $('authError');
  if (!email) {
    errEl.style.color = 'var(--danger)';
    errEl.textContent = '먼저 위 칸에 회사 아이디를 입력한 뒤 눌러 주세요.';
    $('loginEmail').focus();
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    errEl.style.color = 'var(--ok)';
    errEl.textContent = `${email}로 비밀번호 재설정 메일을 보냈습니다. 메일함(스팸함 포함)을 확인해 주세요.`;
  } catch (err) {
    const code = err?.code || '';
    errEl.style.color = 'var(--danger)';
    if (code === 'auth/user-not-found') {
      errEl.textContent = '등록되지 않은 계정입니다. 관리자에게 문의해 주세요.';
    } else if (code === 'auth/invalid-email') {
      errEl.textContent = '아이디 또는 이메일 형식이 올바르지 않습니다.';
    } else if (code === 'auth/too-many-requests') {
      errEl.textContent = '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    } else {
      errEl.textContent = `메일 발송 실패: ${code || err.message}`;
    }
  }
});

$('currentUserChip').addEventListener('click', openMyAccountModal);

$('brandScrollTop').addEventListener('click', () => {
  scrollMainToTop('smooth');
});

$('passwordChangeForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msgEl = $('pwChangeMsg');
  const user = auth.currentUser;
  if (!user || !user.email) return;

  const curPw = $('pwCurrent').value;
  const newPw = $('pwNew').value;
  const confirmPw = $('pwConfirm').value;

  if (newPw.length < 6) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '새 비밀번호는 6자 이상 입력해 주세요.';
    return;
  }
  if (newPw !== confirmPw) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '새 비밀번호와 확인 비밀번호가 일치하지 않습니다.';
    return;
  }

  const btn = $('btnSavePassword');
  btn.disabled = true;
  msgEl.style.color = 'var(--muted)';
  msgEl.textContent = '비밀번호를 변경하는 중...';

  try {
    const cred = EmailAuthProvider.credential(user.email, curPw);
    await reauthenticateWithCredential(user, cred);
    await updatePassword(user, newPw);
    $('pwCurrent').value = '';
    $('pwNew').value = '';
    $('pwConfirm').value = '';
    msgEl.style.color = 'var(--ok)';
    msgEl.textContent = '비밀번호가 성공적으로 변경되었습니다.';
  } catch (err) {
    const code = err?.code || '';
    msgEl.style.color = 'var(--danger)';
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      msgEl.textContent = '현재 비밀번호가 올바르지 않습니다.';
    } else if (code === 'auth/weak-password') {
      msgEl.textContent = '비밀번호가 너무 약합니다. 6자 이상으로 설정해 주세요.';
    } else if (code === 'auth/too-many-requests') {
      msgEl.textContent = '시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.';
    } else {
      msgEl.textContent = `비밀번호 변경 실패: ${code || err.message}`;
    }
  } finally {
    btn.disabled = false;
  }
});

$('btnLogout').addEventListener('click', async () => {
  const ok = await showAppConfirm('로그아웃하시겠습니까?', {
    okText: '로그아웃',
    cancelText: '취소',
    danger: true,
  });
  if (!ok) return;
  signOut(auth);
});

$('staffSearchInput').addEventListener('input', (e) => {
  state.staffSearch = e.target.value.trim();
  renderSettingsTab();
});

$('btnPrevMonthJump').addEventListener('click', () => handleListMonthShift(-1));

$('btnNextMonthJump').addEventListener('click', () => handleListMonthShift(1));

$('btnPrevMonth').addEventListener('click', () => {
  if (state.viewMode === 'list') handleDateShift(-1);
  else if (state.viewMode === 'week') handleWeekShift(-1);
  else handleMonthChange(-1);
});

$('btnNextMonth').addEventListener('click', () => {
  if (state.viewMode === 'list') handleDateShift(1);
  else if (state.viewMode === 'week') handleWeekShift(1);
  else handleMonthChange(1);
});

let searchTimer = null;

function resetAllScheduleFilters() {
  clearTimeout(searchTimer);
  const f = state.filters;
  const hadQuickFilter = Boolean(f.myOnly || f.unassignedOnly || f.conflictOnly);

  // 근태(hideAttendance)·참고일정(hideInfoOnly)·취소일정(hideCancelled) 토글은 절대 리셋하지 않음
  f.myOnly = false;
  f.unassignedOnly = false;
  f.conflictOnly = false;
  f.artist = '';
  f.manager = '';
  f.search = '';

  const searchInp = $('filterSearch');
  if (searchInp) searchInp.value = '';
  const artistSel = $('filterArtist');
  if (artistSel) artistSel.value = '';
  const mgrSel = $('filterManager');
  if (mgrSel) mgrSel.value = '';
  $('filtersBox')?.classList.add('hidden');

  populateFilterOptions();
  if (hadQuickFilter) saveUserChipFilters();
}

$('btnThisMonth').addEventListener('click', () => {
  resetAllScheduleFilters();
  resetMobileStickyHeader({ suppressMs: 420 });
  const todayStr = getTodayKstStr();
  const [y, m] = todayStr.split('-').map(Number);
  state.year = y;
  state.month = m;
  state.selectedDate = todayStr;
  state.weekBaseDate = todayStr;
  state.listBaseDate = todayStr;
  pushNavHistory();

  if (!ensureSchedulesCoverMonth(y, m)) {
    renderActiveTab();
  }
  scrollMainToTop('smooth');
});

$('btnResetFilters').addEventListener('click', () => {
  resetAllScheduleFilters();
  renderSchedulesTab();
});

$('btnViewList').addEventListener('click', () => {
  resetAllScheduleFilters();
  resetMobileStickyHeader({ suppressMs: 320 });
  state.viewMode = 'list';
  const activeYm = ymKey(state.year, state.month);
  const todayStr = getTodayKstStr();
  if (!state.listBaseDate || !state.listBaseDate.startsWith(activeYm)) {
    state.listBaseDate = activeYm === todayStr.slice(0, 7) ? todayStr : `${activeYm}-01`;
  }
  if (!ensureSchedulesCoverDate(state.listBaseDate)) renderSchedulesTab();
});

$('btnViewWeek').addEventListener('click', () => {
  resetAllScheduleFilters();
  resetMobileStickyHeader({ suppressMs: 320 });
  state.viewMode = 'week';
  const activeYm = ymKey(state.year, state.month);
  const todayStr = getTodayKstStr();
  if (!state.weekBaseDate || !state.weekBaseDate.startsWith(activeYm)) {
    state.weekBaseDate = activeYm === todayStr.slice(0, 7) ? todayStr : `${activeYm}-01`;
  }
  if (!ensureSchedulesCoverDate(state.weekBaseDate)) renderSchedulesTab();
});

$('btnViewCal').addEventListener('click', () => {
  resetAllScheduleFilters();
  resetMobileStickyHeader({ suppressMs: 320 });
  state.viewMode = 'calendar';
  const activeYm = ymKey(state.year, state.month);
  const todayStr = getTodayKstStr();
  if (!state.selectedDate || !state.selectedDate.startsWith(activeYm)) {
    state.selectedDate = activeYm === todayStr.slice(0, 7) ? todayStr : `${activeYm}-01`;
  }
  if (!ensureSchedulesCoverMonth(state.year, state.month)) renderSchedulesTab();
});

$('btnVehicleBoard').addEventListener('click', () => openVehicleBoardModal());

$('btnCalDayCopy').addEventListener('click', async () => {
  if (!state.calDayModalDate) return;
  const ok = await copyTextToClipboard(buildDailyBriefingText(state.calDayModalDate));
  showToast(ok ? `${formatShortDateLabel(state.calDayModalDate)} 브리핑이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
});

$('btnOpenShortcutsFromAccount').addEventListener('click', () => {
  closeModal('myAccountModal');
  openModal('shortcutModal');
});

// 차량 배차표 모달 컨트롤
$('btnVbModeDay').addEventListener('click', () => { state.vbMode = 'day'; renderVehicleBoardModal(); });

$('btnVbModeWeek').addEventListener('click', () => { state.vbMode = 'week'; renderVehicleBoardModal(); });

$('btnVbPrev').addEventListener('click', () => {
  state.vbDate = shiftDateStr(state.vbDate || getTodayKstStr(), state.vbMode === 'week' ? -7 : -1);
  const y = Number(state.vbDate.slice(0, 4));
  if (!isDateCoveredBySubscribedRange(state.vbDate)) ensureVbYearLoaded(y);
  renderVehicleBoardModal();
});

$('btnVbNext').addEventListener('click', () => {
  state.vbDate = shiftDateStr(state.vbDate || getTodayKstStr(), state.vbMode === 'week' ? 7 : 1);
  const y = Number(state.vbDate.slice(0, 4));
  if (!isDateCoveredBySubscribedRange(state.vbDate)) ensureVbYearLoaded(y);
  renderVehicleBoardModal();
});

$('btnVbToday').addEventListener('click', () => {
  state.vbDate = getTodayKstStr();
  const y = Number(state.vbDate.slice(0, 4));
  if (!isDateCoveredBySubscribedRange(state.vbDate)) ensureVbYearLoaded(y);
  renderVehicleBoardModal();
});

$('btnAddVehicleLoan').addEventListener('click', () => openVehicleLoanModal('', '', state.vbDate));

$('btnCopySingleSchedule').addEventListener('click', async () => {
  const id = $('schId').value;
  const item = findScheduleById(id);
  if (!item) return;
  const ok = await copyTextToClipboard(buildSingleScheduleBriefingText(item));
  showToast(ok ? '선택한 스케줄 내용이 복사되었습니다.' : '복사에 실패했습니다.', ok ? 'default' : 'warn');
});

$('vlDate').addEventListener('change', () => {
  const ds = $('vlDate').value || '';
  const y = Number(ds.slice(0, 4));
  if (y && !isDateCoveredBySubscribedRange(ds)) ensureVbYearLoaded(y);
  refreshVehicleLoanOptions();
});

$('vlVehicle').addEventListener('change', updateVehicleLoanHint);

$('vlAllDayToggle').addEventListener('change', (e) => {
  $('vlTimeRow').classList.toggle('hidden', e.target.checked);
});

$('vehicleLoanForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const user = getEffectiveUser();
  if (!canManageVehicleLoans(user)) return;
  const real = getRealStaffProfile() || user;
  const id = $('vlId').value || `vl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const isEdit = Boolean($('vlId').value);
  const isAllDay = Boolean($('vlAllDayToggle').checked);
  const entry = {
    id,
    vehicle: $('vlVehicle').value,
    date: $('vlDate').value,
    startTime: isAllDay ? '00:00' : ($('vlStart').value || '00:00'),
    endTime: isAllDay ? '00:00' : ($('vlEnd').value || '00:00'),
    borrowerTeam: $('vlTeam').value.trim(),
    borrowerName: $('vlBorrower').value.trim(),
    purpose: $('vlPurpose').value.trim(),
    createdByName: real?.name || user?.name || '',
    createdByEmail: (real?.email || user?.email || '').toLowerCase(),
    updatedAtMs: Date.now(),
  };
  if (!entry.vehicle || !entry.date || !entry.borrowerTeam) {
    showToast('차량번호, 날짜, 배차 팀을 선택해 주세요.', 'warn');
    return;
  }
  if (!canBookVehicleForUser(user, getVehicleOwner(entry.vehicle))) {
    showToast('해당 차량에 대한 배차 권한이 없습니다.', 'warn');
    return;
  }
  if (!ALLOWED_LOAN_TEAMS.includes(entry.borrowerTeam)) {
    showToast('배차 팀을 선택해 주세요.', 'warn');
    return;
  }
  const st = getVehicleDayStatus(entry.vehicle, entry.date, isEdit ? id : '');
  if (st.hasAllDay) {
    showToast('해당 차량은 선택한 날짜에 종일 배차되어 타팀 배차가 불가합니다.', 'warn');
    return;
  }

  const saveBtn = $('btnSaveVehicleLoan');
  saveBtn.disabled = true;
  try {
    const nextLoans = (state.vehicleLoans || []).filter((l) => l.id !== id);
    nextLoans.push(entry);
    await setDoc(doc(db, 'app_settings', 'vehicle_loans'), {
      loans: nextLoans,
      updatedAt: serverTimestamp(),
    });
    await writeLog(
      isEdit ? '타팀 배차 수정' : '타팀 배차 등록',
      `${entry.date} ${entry.vehicle} · ${entry.borrowerTeam}${entry.borrowerName ? `(${entry.borrowerName})` : ''}`
    );
    closeModal('vehicleLoanModal');
    showToast(isEdit ? '타팀 배차 기록이 수정되었습니다.' : '타팀 배차가 기록되었습니다.');
  } catch (err) {
    showToast(`저장 실패: ${err?.message || '권한 또는 네트워크 오류'}`, 'danger');
  } finally {
    saveBtn.disabled = false;
  }
});

$('btnDeleteVehicleLoan').addEventListener('click', async () => {
  const id = $('vlId').value;
  if (!id || !canManageVehicleLoans(getEffectiveUser())) return;
  const target = (state.vehicleLoans || []).find((l) => l.id === id);
  const ok = await showAppConfirm(
    `${target ? `${target.date} ${target.vehicle} (${target.borrowerTeam})` : '이'} 타팀 배차 기록을 삭제할까요?`,
    { okText: '삭제', cancelText: '취소', danger: true }
  );
  if (!ok) return;
  const nextLoans = (state.vehicleLoans || []).filter((l) => l.id !== id);
  await setDoc(doc(db, 'app_settings', 'vehicle_loans'), {
    loans: nextLoans,
    updatedAt: serverTimestamp(),
  });
  await writeLog('타팀 배차 삭제', target ? `${target.date} ${target.vehicle} · ${target.borrowerTeam}` : id);
  closeModal('vehicleLoanModal');
  showToast('타팀 배차 기록이 삭제되었습니다.', 'danger');
});

$('btnToggleFilters').addEventListener('click', () => {
  const box = $('filtersBox');
  const isClosing = !box.classList.contains('hidden');
  box.classList.toggle('hidden');
  if (!isClosing) resetMobileStickyHeader({ suppressMs: 300 });
  if (isClosing && (state.filters.artist || state.filters.manager || state.filters.search)) {
    clearTimeout(searchTimer);
    state.filters.artist = '';
    state.filters.manager = '';
    state.filters.search = '';
    if ($('filterSearch')) $('filterSearch').value = '';
    if ($('filterArtist')) $('filterArtist').value = '';
    if ($('filterManager')) $('filterManager').value = '';
    populateFilterOptions();
    renderSchedulesTab();
  }
});

$('chipMyOnly').addEventListener('click', () => { state.filters.myOnly = !state.filters.myOnly; saveUserChipFilters(); renderSchedulesTab(); });

$('chipUnassigned').addEventListener('click', () => { state.filters.unassignedOnly = !state.filters.unassignedOnly; saveUserChipFilters(); renderSchedulesTab(); });

$('chipConflict').addEventListener('click', () => { state.filters.conflictOnly = !state.filters.conflictOnly; saveUserChipFilters(); renderSchedulesTab(); });

$('chipHideCancelled').addEventListener('click', () => { state.filters.hideCancelled = !state.filters.hideCancelled; saveUserChipFilters(); renderSchedulesTab(); });

$('chipHideAttendance').addEventListener('click', () => { state.filters.hideAttendance = !state.filters.hideAttendance; saveUserChipFilters(); renderSchedulesTab(); });

$('chipHideInfoOnly').addEventListener('click', () => { state.filters.hideInfoOnly = !state.filters.hideInfoOnly; saveUserChipFilters(); renderSchedulesTab(); });

$('chipCollapseAssign')?.addEventListener('click', () => {
  state.mobileCollapseAssign = !state.mobileCollapseAssign;
  try { localStorage.setItem('mpmg_mobile_collapse_assign_v1', state.mobileCollapseAssign ? '1' : '0'); } catch (_) {}
  renderSchedulesTab();
});

$('filterArtist').addEventListener('change', (e) => { state.filters.artist = e.target.value; renderSchedulesTab(); });

$('filterManager').addEventListener('change', (e) => { state.filters.manager = e.target.value; renderSchedulesTab(); });


$('filterSearch').addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const val = e.target.value.trim();
  searchTimer = setTimeout(() => {
    state.filters.search = val;
    renderSchedulesTab();
  }, 180);
});

document.querySelectorAll('input[name="schVisibility"]').forEach((r) => {
  r.addEventListener('change', (e) => {
    const user = getEffectiveUser();
    const id = $('schId').value;
    const existingItem = findScheduleById(id);
    updateVisibilityHint(e.target.value, existingItem?.createdByTeam || user?.team, existingItem?.createdByRole || user?.role);
  });
});

$('schDate').addEventListener('change', () => {
  closeVehiclePicker();
  const id = $('schId').value;
  const item = findScheduleById(id);
  const user = getEffectiveUser();
  const infoOnly = isInfoOnly(item);
  const canModifyManagers = !infoOnly && canAssignSchedules(user);
  if (canModifyManagers && !id) {
    const anyChecked = document.querySelector('#schManagersBox input:checked') !== null;
    if (!anyChecked) {
      renderModalManagerBox(infoOnly, item, canModifyManagers);
    }
  }
  refreshMngTimetablesFromInputs(false);
});

let locInputTimer = null;

$('schLocation').addEventListener('input', (e) => {
  clearTimeout(locInputTimer);
  const val = e.target.value;
  locInputTimer = setTimeout(() => updateScheduleMapLinks(val), 260);
});

let mngAddrTimer = null;

$('mngTransitPanel')?.addEventListener('input', (e) => {
  const t = e.target;
  if (!t) return;
  if (t.id === 'mngOriginInput') {
    if (appRuntime.mngOriginGps) {
      appRuntime.mngOriginGps = null;
      $('btnMngMyLocation')?.classList.remove('is-gps-active');
    }
  } else if (t.id === 'mngDestInput') {
    appRuntime.mngDestGps = null;
  } else if (t.classList?.contains('mng-wp-input')) {
    const idx = Number(t.dataset.wpIdx);
    if (Number.isInteger(idx) && idx >= 0 && idx < appRuntime.mngWaypoints.length) {
      const cur = appRuntime.mngWaypoints[idx];
      if (cur && typeof cur === 'object') {
        cur.addr = t.value;
        cur.coord = null;
      } else {
        appRuntime.mngWaypoints[idx] = createDefaultWaypoint({ addr: t.value });
      }
    }
  } else {
    return;
  }
  refreshMngTransitLinks();
  clearTimeout(mngAddrTimer);
  mngAddrTimer = setTimeout(() => {
    calculateMngDriveTime(false);
    refreshMngTimetablesFromInputs(false);
  }, 650);
});

$('mngTransitPanel')?.addEventListener('keydown', (e) => {
  const t = e.target;
  if (e.key === 'Enter' && (t?.id === 'mngOriginInput' || t?.id === 'mngDestInput' || t?.classList?.contains('mng-wp-input'))) {
    e.preventDefault();
    clearTimeout(mngAddrTimer);
    calculateMngDriveTime(true);
    refreshMngTimetablesFromInputs(true);
  }
});

$('schAllDayToggle').addEventListener('change', (e) => {
  $('schTimeRow').classList.toggle('hidden', e.target.checked);
  if (e.target.checked) {
    setMngTargetArrivalTime('', true);
  } else if ($('schStart')?.value) {
    setMngTargetArrivalTime($('schStart').value, true);
  }
});

$('schStart').addEventListener('change', (e) => {
  if (!$('schAllDayToggle')?.checked && e.target.value) {
    setMngTargetArrivalTime(e.target.value, true);
  }
});

$('schMemo').addEventListener('input', (e) => {
  if (window.innerWidth > 960) return;
  const el = e.target;
  el.style.height = 'auto';
  el.style.height = `${Math.max(180, Math.min(360, el.scrollHeight + 8))}px`;
});

$('btnAddScheduleTop').addEventListener('click', () => openScheduleModal());

$('fabAdd').addEventListener('click', () => openScheduleModal());

$('btnAddStaff').addEventListener('click', () => openStaffModal());

$('btnCalDayAdd').addEventListener('click', () => {
  if (state.calDayModalDate) openScheduleModal(null, state.calDayModalDate);
});

$('appDialogOk').addEventListener('click', submitAppDialog);

$('appDialogCancel').addEventListener('click', () => closeModal('appDialogModal'));

$('appDialogCloseX').addEventListener('click', () => closeModal('appDialogModal'));

$('appDialogInput').addEventListener('input', () => {
  $('appDialogError').textContent = '';
});

$('appDialogInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    submitAppDialog();
  }
});

if (typeof ResizeObserver !== 'undefined') {
  const stickyRO = new ResizeObserver(updateStickyOffsets);
  const topbarEl = document.querySelector('.topbar');
  const tabsBarEl = $('desktopTabsBar');
  const schedBarEl = $('schedStickyBar');
  const theadEl = document.querySelector('#scheduleTable thead');
  if (topbarEl) stickyRO.observe(topbarEl);
  if (tabsBarEl) stickyRO.observe(tabsBarEl);
  if (schedBarEl) stickyRO.observe(schedBarEl);
  if (theadEl) stickyRO.observe(theadEl);
}

let stickyScrollRaf = 0;

const onAppScroll = () => {
  if (stickyScrollRaf) return;
  stickyScrollRaf = requestAnimationFrame(() => {
    stickyScrollRaf = 0;
    updateStickyBarStuck();
  });
};
window.addEventListener('scroll', onAppScroll, { passive: true });
getMainScrollEl()?.addEventListener('scroll', onAppScroll, { passive: true });
getMainScrollEl()?.addEventListener('scroll', hideDeptTooltip, { passive: true });

let stickyResizeRaf = 0;
window.addEventListener('resize', () => {
  if (stickyResizeRaf) return;
  stickyResizeRaf = requestAnimationFrame(() => {
    stickyResizeRaf = 0;
    updateStickyOffsets();
  });
}, { passive: true });

$('aiExpenseInput')?.addEventListener('input', previewExpenseImport);

$('aiExpenseYear')?.addEventListener('change', previewExpenseImport);

$('aiExpenseFile')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    $('aiExpenseInput').value = String(reader.result || '');
    previewExpenseImport();
  };
  reader.readAsText(file, 'UTF-8');
  e.target.value = '';
});

$('btnAiExpenseClear')?.addEventListener('click', () => {
  $('aiExpenseInput').value = '';
  previewExpenseImport();
  $('aiExpenseInput').focus();
});

$('btnAiExpenseSave')?.addEventListener('click', async () => {
  if (!appRuntime.parsedExpenseDraft || appRuntime.parsedExpenseDraft.records.length === 0) return;
  const btn = $('btnAiExpenseSave');
  btn.disabled = true;
  try {
    const replaceAll = Boolean($('aiExpenseReplaceAll').checked);
    await saveExpenseRecordsToFirestore(
      appRuntime.parsedExpenseDraft.year,
      appRuntime.parsedExpenseDraft.records,
      appRuntime.parsedExpenseDraft.months,
      replaceAll
    );
    state.annualYear = appRuntime.parsedExpenseDraft.year;
    state.annualSource = 'actual';
    subscribeAnnualRecordsForYear(state.annualYear);
    closeModal('annualImportModal');
    renderAnnualTab();
    showToast(`${appRuntime.parsedExpenseDraft.year}년 실적 ${appRuntime.parsedExpenseDraft.records.length}건이 저장되었습니다.`);
  } catch (err) {
    showToast(`저장 실패: ${err?.message || '권한 또는 네트워크 오류'}`, 'danger');
  } finally {
    btn.disabled = false;
  }
});

$('aiMultiyearInput')?.addEventListener('input', previewMultiyearImport);

$('aiMultiyearFile')?.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    $('aiMultiyearInput').value = String(reader.result || '');
    previewMultiyearImport();
  };
  reader.readAsText(file, 'UTF-8');
  e.target.value = '';
});

$('btnAiMultiyearClear')?.addEventListener('click', () => {
  $('aiMultiyearInput').value = '';
  previewMultiyearImport();
  $('aiMultiyearInput').focus();
});

$('btnAiMultiyearSave')?.addEventListener('click', async () => {
  if (!appRuntime.parsedMultiyearDraft || !appRuntime.parsedMultiyearDraft.rows?.length) return;
  const btn = $('btnAiMultiyearSave');
  btn.disabled = true;
  try {
    const real = getRealStaffProfile() || getEffectiveUser();
    await setDoc(doc(db, 'app_settings', 'annual_config'), {
      multiYear: appRuntime.parsedMultiyearDraft,
      lastSyncedAtMs: Date.now(),
      lastSyncedBy: real?.name || '',
      updatedAt: serverTimestamp(),
    }, { merge: true });
    await writeLog('3개년 통계 반영', `${appRuntime.parsedMultiyearDraft.years.join('/')}년 (${appRuntime.parsedMultiyearDraft.rows.length}항목)`);
    state.annualSource = 'multiyear';
    closeModal('annualImportModal');
    renderAnnualTab();
    showToast('3개년 전체 통계가 저장되었습니다.');
  } catch (err) {
    showToast(`저장 실패: ${err?.message || '권한 또는 네트워크 오류'}`, 'danger');
  } finally {
    btn.disabled = false;
  }
});

$('btnSaveAiSyncUrl')?.addEventListener('click', async () => {
  const url = $('aiSyncUrlInput').value.trim();
  const btn = $('btnSaveAiSyncUrl');
  btn.disabled = true;
  try {
    await setDoc(doc(db, 'app_settings', 'annual_config'), {
      syncUrl: url,
      updatedAt: serverTimestamp(),
    }, { merge: true });
    showToast(url ? '자동 동기화 URL이 저장되었습니다.' : '자동 동기화 URL이 해제되었습니다.');
  } catch (err) {
    showToast(`저장 실패: ${err?.message || '오류'}`, 'danger');
  } finally {
    btn.disabled = false;
  }
});

$('btnCopyAppsScript')?.addEventListener('click', async () => {
  const ok = await copyTextToClipboard(APPS_SCRIPT_TEMPLATE);
  showToast(ok ? 'Apps Script 코드가 복사되었습니다.' : '복사에 실패했습니다.', ok ? 'default' : 'warn');
});

$('btnBulkAddStaff').addEventListener('click', openBulkStaffModal);

$('bulkStaffInput').addEventListener('input', renderBulkPreview);

$('btnBulkClear').addEventListener('click', () => {
  $('bulkStaffInput').value = '';
  $('bulkProgressWrap').classList.add('hidden');
  renderBulkPreview();
  $('bulkStaffInput').focus();
});

$('btnToggleBulkPw').addEventListener('click', () => {
  const inp = $('bulkInitPassword');
  const isText = inp.type === 'text';
  inp.type = isText ? 'password' : 'text';
  $('btnToggleBulkPw').textContent = isText ? '보기' : '숨김';
});

$('bulkStaffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const initPw = $('bulkInitPassword').value;
  if (!initPw || initPw.length < 6) {
    showToast('초기 비밀번호는 6자 이상 입력해 주세요.', 'warn');
    return;
  }

  const { valid } = parseBulkStaffText($('bulkStaffInput').value);
  if (valid.length === 0) return;

  const runBtn = $('btnRunBulkImport');
  const clearBtn = $('btnBulkClear');
  const progressWrap = $('bulkProgressWrap');
  const progressLabel = $('bulkProgressLabel');
  const progressCount = $('bulkProgressCount');
  const progressBar = $('bulkProgressBar');
  const resultLog = $('bulkResultLog');

  runBtn.disabled = true;
  clearBtn.disabled = true;
  progressWrap.classList.remove('hidden');
  resultLog.innerHTML = '';
  progressBar.style.width = '0%';

  const secAuth = getSecondaryAuth();
  const memberMap = new Map(state.staffList.map((s) => [String(s.email || '').toLowerCase(), { ...s }]));
  let createdAuthCount = 0;
  let updatedCount = 0;
  let failedCount = 0;
  const logLines = [];

  for (let i = 0; i < valid.length; i++) {
    const item = valid[i];
    progressLabel.textContent = `${item.name} (${item.email}) 처리 중...`;
    progressCount.textContent = `${i + 1} / ${valid.length}`;
    progressBar.style.width = `${Math.round(((i + 1) / valid.length) * 100)}%`;

    let authStatus = '기존 계정 유지';
    let authFailed = false;

    if (!item.isUpdate) {
      try {
        await createUserWithEmailAndPassword(secAuth, item.email, initPw);
        authStatus = '계정 생성 완료';
        createdAuthCount++;
      } catch (authErr) {
        const code = authErr?.code || '';
        if (code === 'auth/email-already-in-use') {
          authStatus = '기존 계정 연동';
        } else {
          authFailed = true;
          failedCount++;
          logLines.push(`<div style="color:var(--danger);">실패 · ${esc(item.name)} (${esc(item.email)}): ${esc(code || authErr.message)}</div>`);
        }
      }
      // Firebase Auth 연속 호출 안정화를 위한 미세 간격
      await new Promise((r) => setTimeout(r, 120));
    } else {
      updatedCount++;
    }

    if (!authFailed) {
      const preset = ROLE_PRESETS[item.role] || ROLE_PRESETS.member;
      memberMap.set(item.email, {
        name: item.name,
        email: item.email,
        team: item.team,
        role: item.role,
        viewScope: item.role === 'viewer' ? 'own' : 'all',
        artists: Array.isArray(item.existing?.artists) ? item.existing.artists : [],
        canCreate: preset.canCreate,
        canEdit: preset.canEdit,
        canAssign: preset.canAssign,
        canAssignAllDepts: preset.canAssignAllDepts,
        canDelete: preset.canDelete,
        canStats: preset.canStats,
        canViewLogs: preset.canViewLogs,
        canExport: preset.canExport,
      });
      logLines.push(`<div>완료 · <strong>${esc(item.name)}</strong> (${esc(ROLE_LABELS[item.role] || item.role)} · ${authStatus})</div>`);
    }
    resultLog.innerHTML = logLines.join('');
    resultLog.scrollTop = resultLog.scrollHeight;
  }

  try {
    await signOut(secAuth);
  } catch (_) {}

  try {
    const nextList = Array.from(memberMap.values());
    await setDoc(doc(db, 'app_settings', 'staff'), {
      members: nextList,
      updatedAt: serverTimestamp(),
    });
    await writeLog(
      '직원 일괄 등록',
      `신규 계정 ${createdAuthCount}명 · 권한 반영 ${valid.length - failedCount}명${failedCount ? ` · 실패 ${failedCount}명` : ''}`
    );
    progressLabel.textContent = `일괄 등록 완료 (성공 ${valid.length - failedCount}명${failedCount ? ` · 실패 ${failedCount}명` : ''})`;
    showToast(`${valid.length - failedCount}명 일괄 등록 완료!`);
  } catch (err) {
    progressLabel.textContent = `목록 저장 실패: ${err?.message || '오류'}`;
    showToast('직원 목록 저장 중 오류가 발생했습니다.', 'danger');
  } finally {
    clearBtn.disabled = false;
    runBtn.disabled = false;
    renderBulkPreview();
  }
});

$('btnActivityLog').addEventListener('click', () => {
  openModal('logModal');
  loadActivityLogs();
});

$('btnRefreshLogs')?.addEventListener('click', () => {
  loadActivityLogs();
});

$('btnClearAllLogs')?.addEventListener('click', () => {
  clearAllActivityLogs();
});

let lastIsMobile = window.innerWidth <= 960;

window.addEventListener('resize', () => {
  if (typeof hideDeptTooltip === 'function') hideDeptTooltip();
  const nowIsMobile = window.innerWidth <= 960;
  if (nowIsMobile !== lastIsMobile) {
    lastIsMobile = nowIsMobile;
    if (!nowIsMobile && !$('calDayModal').classList.contains('hidden')) {
      closeModal('calDayModal');
    }
    if (state.activeTab === 'schedules' && state.viewMode === 'list') {
      renderSchedulesTab();
    }
  }
}, { passive: true });

$('stfTeam')?.addEventListener('change', (e) => {
  const val = e.target.value;
  const isMng = val === 'management';
  const isCr = val === 'creative';
  $('stfStylistWrap')?.classList.toggle('hidden', !isMng);
  if (!isMng && $('stfIsStylist')) $('stfIsStylist').checked = false;
  $('stfDesignerWrap')?.classList.toggle('hidden', !isCr);
  if (!isCr && $('stfIsDesigner')) $('stfIsDesigner').checked = false;
  const curRole = $('stfRole')?.value || '';
  if (curRole === 'lead' && $('permAssignAllDepts')) {
    $('permAssignAllDepts').checked = isMng;
  }
  if (curRole === 'member' && $('permAssign')) {
    $('permAssign').checked = isMng;
  }
});

$('stfRole').addEventListener('change', (e) => {
  const role = e.target.value;
  updateRoleHintBanner(role);
  const p = ROLE_PRESETS[role];
  if (!p) return;
  $('permCreate').checked = p.canCreate;
  $('permEdit').checked = p.canEdit;
  $('permAssign').checked = Boolean(p.canAssign || (role === 'member' && $('stfTeam')?.value === 'management'));
  $('permAssignAllDepts').checked = Boolean(p.canAssignAllDepts || (role === 'lead' && $('stfTeam')?.value === 'management'));
  $('permDelete').checked = p.canDelete;
  $('permStats').checked = p.canStats;
  $('permViewLogs').checked = p.canViewLogs;
  $('permExport').checked = p.canExport;
});

$('btnToggleInitPw').addEventListener('click', () => {
  const inp = $('stfInitPassword');
  const isText = inp.type === 'text';
  inp.type = isText ? 'password' : 'text';
  $('btnToggleInitPw').textContent = isText ? '보기' : '숨김';
});

$('btnSendStaffResetPw').addEventListener('click', async () => {
  const email = $('stfOrigEmail').value.trim() || $('stfEmail').value.trim();
  const msgEl = $('staffFormMsg');
  if (!email) return;
  const btn = $('btnSendStaffResetPw');
  btn.disabled = true;
  msgEl.style.color = 'var(--muted)';
  msgEl.textContent = '비밀번호 재설정 메일을 발송하는 중...';
  try {
    await sendPasswordResetEmail(auth, email);
    msgEl.style.color = 'var(--ok)';
    msgEl.textContent = `${email}로 비밀번호 재설정 메일을 발송했습니다.`;
    await writeLog('비밀번호 재설정 발송', email);
  } catch (err) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = `메일 발송 실패: ${err?.code || err.message}`;
  } finally {
    btn.disabled = false;
  }
});

// 일정 저장
$('scheduleForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = $('schId').value;
  const existingItem = findScheduleById(id);
  const artistVal = existingItem?.source === 'daouoffice' ? existingItem.artist : ($('schArtist')?.value || existingItem?.artist || state.filters.artist || '기타');
  const assignments = {};
  const managerSet = new Set();

  const userForPerm = getEffectiveUser();
  const allowAssignSave = !isInfoOnly(existingItem) && canAssignSchedules(userForPerm);

  if (allowAssignSave) {
    for (const dept of DEPT_TASKS) {
      assignments[dept.key] = {};
      for (const task of dept.tasks) {
        const cardKey = `${dept.key}_${task.key}`;
        const noneEl = document.querySelector(`[data-task-none="${cardKey}"]`);
        const isNone = Boolean(noneEl?.checked);
        const checkedMembers = isNone
          ? []
          : Array.from(
              document.querySelectorAll(`input[name="assign_${cardKey}"]:checked`)
            ).map((el) => el.value);
        const otherToggleEl = task.allowCustomText ? document.querySelector(`[data-task-other-toggle="${cardKey}"]`) : null;
        const otherInputEl = task.allowCustomText ? document.querySelector(`[data-task-other-input="${cardKey}"]`) : null;
        const otherText = !isNone && otherToggleEl?.checked ? String(otherInputEl?.value || '').trim() : '';
        const vehicleEl = document.querySelector(`[data-task-vehicle="${cardKey}"]`);
        const hasInternal = checkedMembers.some((m) => !EXTERNAL_LABELS.has(m)) || Boolean(otherText);
        const vehicle = isNone || !hasInternal ? '' : (vehicleEl?.value.trim() || '');

        assignments[dept.key][task.key] = {
          none: isNone,
          members: checkedMembers,
          ...(task.allowCustomText ? { otherText } : {}),
          ...(task.vehicle ? { vehicle } : {}),
        };

        for (const m of checkedMembers) {
          if (!EXTERNAL_LABELS.has(m)) managerSet.add(m);
        }
      }
    }
  }

  const managers = allowAssignSave
    ? Array.from(managerSet)
    : (existingItem?.managers || []);
  const finalAssignments = allowAssignSave
    ? assignments
    : (existingItem?.assignments || null);
  const user = userForPerm;

  const isDaouItem = existingItem?.source === 'daouoffice';
  const selectedVis = isDaouItem
    ? 'public'
    : ($('schVisPrivate')?.checked ? 'private' : 'public');

  const nextMemo = $('schMemo').value.trim();
  const prevMemo = String(existingItem?.memo || '').trim();
  const memoChanged = (!id && nextMemo.length > 0) || (Boolean(id) && nextMemo !== prevMemo);
  const realEditor = getRealStaffProfile() || user;
  const memoMetaUpdate = memoChanged
    ? {
        memoUpdatedBy: realEditor?.name || user?.name || '알 수 없음',
        memoUpdatedByTeam: realEditor?.team || user?.team || 'none',
        memoUpdatedAt: serverTimestamp(),
        memoUpdatedAtMs: Date.now(),
        memoHistory: [
          {
            by: realEditor?.name || user?.name || '알 수 없음',
            team: realEditor?.team || user?.team || 'none',
            at: Date.now(),
          },
          ...(Array.isArray(existingItem?.memoHistory) ? existingItem.memoHistory : []),
        ].slice(0, 5),
      }
    : {};

  const nextTitleVal = isDaouItem
    ? (existingItem?.title || $('schTitle').value.trim())
    : ($('schTitle').value.trim() || existingItem?.title || '');
  const nextStartVal = isDaouItem
    ? (existingItem?.startTime || '00:00')
    : ($('schAllDayToggle')?.checked ? '00:00' : ($('schStart').value || '00:00'));
  const nextEndVal = isDaouItem
    ? (existingItem?.endTime || '00:00')
    : ($('schAllDayToggle')?.checked ? '00:00' : ($('schEnd').value || '00:00'));

  if (!isDaouItem && !$('schAllDayToggle')?.checked && nextStartVal && nextEndVal && nextEndVal !== '00:00' && nextEndVal < nextStartVal) {
    showToast('종료 시각은 시작 시각 이후로 입력해 주세요.', 'warn');
    return;
  }

  const payload = {
    artist: artistVal,
    title: nextTitleVal,
    date: isDaouItem ? (existingItem?.date || $('schDate').value) : $('schDate').value,
    startTime: nextStartVal,
    endTime: nextEndVal,
    location: $('schLocation').value.trim(),
    status: existingItem?.status || 'confirmed',
    memo: nextMemo,
    managers,
    assignments: finalAssignments,
    visibility: selectedVis,
    createdByEmail: existingItem?.createdByEmail || (user?.email || '').toLowerCase(),
    createdByName: existingItem?.createdByName || user?.name || '',
    createdByTeam: existingItem?.createdByTeam || user?.team || 'none',
    createdByRole: existingItem?.createdByRole || user?.role || 'member',
    ...memoMetaUpdate,
    updatedAt: serverTimestamp(),
  };

  const saveBtnEl = $('btnSaveSchedule');
  if (saveBtnEl) saveBtnEl.disabled = true;

  let savedScheduleId = id;
  let savedNextItem = null;
  try {
    if (!id) {
      const addedRef = await addDoc(collection(db, 'schedules'), {
        ...payload,
        source: 'manual',
        daouDeleted: false,
        createdAt: serverTimestamp(),
      });
      savedScheduleId = addedRef.id;
      savedNextItem = { id: savedScheduleId, ...payload, source: 'manual', daouDeleted: false };
      await writeLog('일정 등록', `${payload.date} ${formatScheduleDisplayTitle(payload.artist, payload.title)}`);
      if (typeof notifyScheduleChange === 'function') {
        notifyScheduleChange({ mode: 'create', prev: null, next: savedNextItem, actor: getRealStaffProfile() || user });
      }
    } else {
      const restrictToOwnTeam =
        !canAssignAllDepartments(user) &&
        Boolean(user?.team && DEPT_TASKS.some((d) => d.key === user.team));

      const otherNoneBtnEl = document.querySelector('[data-modal-other-depts-none]');
      const otherNoneTouched = otherNoneBtnEl?.dataset.otherNoneTouched === '1';

      const buildOwnTeamMerged = () => {
        const mergedAssignments = { ...(existingItem?.assignments || {}), [user.team]: assignments[user.team] };
        // [v77] 매니지먼트 팀장이 '타 부서 배정 없음' 권한으로 설정한 크리에이티브·마케팅·A&R 없음 상태를 보존
        if (canMarkOtherDeptsNone(user)) {
          for (const d of DEPT_TASKS) {
            if (d.key === user.team) continue;
            const deptFormAssign = assignments[d.key];
            if (!deptFormAssign) continue;
            const allFormNone = d.tasks.every((t) => Boolean(deptFormAssign[t.key]?.none));
            if (allFormNone || otherNoneTouched) {
              mergedAssignments[d.key] = deptFormAssign;
            }
          }
        }
        const mergedMgrSet = new Set();
        for (const d of DEPT_TASKS) {
          const dData = mergedAssignments[d.key] || {};
          for (const t of d.tasks) {
            const td = dData[t.key];
            if (td && !td.none && Array.isArray(td.members)) {
              for (const m of td.members) if (!EXTERNAL_LABELS.has(m)) mergedMgrSet.add(m);
            }
          }
        }
        return { managers: Array.from(mergedMgrSet), assignments: mergedAssignments };
      };

      const canSaveMemoOnEdit =
        Boolean(user?.canEdit) ||
        (user?.role === 'member' && (existingItem?.managers || []).includes(user?.name));

      let updateData;
      if (user?.canEdit) {
        if (restrictToOwnTeam && user.team && assignments[user.team]) {
          const merged = buildOwnTeamMerged();
          updateData = { ...payload, managers: merged.managers, assignments: merged.assignments };
        } else {
          updateData = payload;
        }
      } else if (restrictToOwnTeam && user.team && assignments[user.team]) {
        const merged = buildOwnTeamMerged();
        updateData = {
          managers: merged.managers,
          assignments: merged.assignments,
          ...(canSaveMemoOnEdit ? { memo: payload.memo, ...memoMetaUpdate } : {}),
          updatedAt: serverTimestamp(),
        };
      } else if (canSaveMemoOnEdit) {
        updateData = { memo: payload.memo, ...memoMetaUpdate, updatedAt: serverTimestamp() };
      } else {
        updateData = { managers, assignments, updatedAt: serverTimestamp() };
      }
      if (typeof cancelCoalescedQaWrite === 'function') cancelCoalescedQaWrite(id);
      await updateDoc(doc(db, 'schedules', id), updateData);

      savedNextItem = { ...(existingItem || {}), ...updateData, id };
      // [v95] 저장 직후 로컬 메모리(state.schedules & schedulesByDate) 전체 필드 즉시 동기화
      const localIdx = state.schedules.findIndex((x) => x.id === id);
      if (localIdx !== -1) {
        const prevDate = state.schedules[localIdx].date;
        const mergedLocal = {
          ...state.schedules[localIdx],
          ...(updateData.artist !== undefined ? { artist: updateData.artist } : {}),
          ...(updateData.title !== undefined ? { title: updateData.title } : {}),
          ...(updateData.date !== undefined ? { date: updateData.date } : {}),
          ...(updateData.startTime !== undefined ? { startTime: updateData.startTime } : {}),
          ...(updateData.endTime !== undefined ? { endTime: updateData.endTime } : {}),
          ...(updateData.managers !== undefined ? { managers: updateData.managers } : {}),
          ...(updateData.assignments !== undefined ? { assignments: updateData.assignments } : {}),
          ...(updateData.memo !== undefined ? { memo: updateData.memo } : {}),
          ...(updateData.memoUpdatedBy !== undefined ? { memoUpdatedBy: updateData.memoUpdatedBy } : {}),
          ...(updateData.memoUpdatedByTeam !== undefined ? { memoUpdatedByTeam: updateData.memoUpdatedByTeam } : {}),
          ...(updateData.memoUpdatedAtMs !== undefined ? { memoUpdatedAtMs: updateData.memoUpdatedAtMs } : {}),
          ...(updateData.memoHistory !== undefined ? { memoHistory: updateData.memoHistory } : {}),
          ...(updateData.location !== undefined ? { location: updateData.location } : {}),
          ...(updateData.visibility !== undefined ? { visibility: updateData.visibility } : {}),
        };
        state.schedules[localIdx] = mergedLocal;
        if (state.schedulesByDate instanceof Map) {
          if (prevDate && prevDate !== mergedLocal.date) {
            const oldArr = state.schedulesByDate.get(prevDate);
            if (oldArr) state.schedulesByDate.set(prevDate, oldArr.filter((x) => x.id !== id));
            const newArr = state.schedulesByDate.get(mergedLocal.date) || [];
            if (!newArr.some((x) => x.id === id)) {
              newArr.push(mergedLocal);
              state.schedulesByDate.set(mergedLocal.date, newArr);
            }
          } else if (mergedLocal.date) {
            const curArr = state.schedulesByDate.get(mergedLocal.date);
            if (curArr) {
              const di = curArr.findIndex((x) => x.id === id);
              if (di !== -1) curArr[di] = mergedLocal;
            }
          }
        }
      }
      const savedMgrs = Array.isArray(updateData.managers) ? updateData.managers : managers;
      await writeLog('일정 수정/배정', `${formatScheduleDisplayTitle(payload.artist, payload.title)} (담당자: ${savedMgrs.join(', ') || '미배정'})`);
      if (typeof notifyScheduleChange === 'function') {
        notifyScheduleChange({ mode: 'update', prev: existingItem, next: savedNextItem, actor: getRealStaffProfile() || user });
      }
    }
    closeModal('scheduleModal');
    renderAppShell();
    renderActiveTab();
    showToast(id ? '일정이 저장되었습니다.' : '새 일정이 등록되었습니다.');
  } catch (err) {
    console.error('일정 저장 실패:', err);
    showToast(`일정 저장 실패: ${err?.code || err?.message || '권한 또는 네트워크 오류'}`, 'danger', 4500);
  } finally {
    if (saveBtnEl) saveBtnEl.disabled = false;
  }
});

$('btnDeleteSchedule').addEventListener('click', async () => {
  const id = $('schId').value;
  if (!id) return;
  const item = findScheduleById(id);
  if (!canDeleteScheduleItem(item, getEffectiveUser())) {
    showToast('다우오피스 연동 일정은 팀장 이상만 삭제할 수 있습니다.', 'warn');
    return;
  }
  const isDaou = item?.source === 'daouoffice';
  const title = $('schTitle').value;
  const msg = isDaou
    ? `"${title}" 일정을 삭제할까요?
다우오피스에 일정이 남아 있으면 다음 동기화 시 다시 불러올 수 있습니다.`
    : `"${title}" 스케줄을 삭제할까요?`;
  const ok = await showAppConfirm(msg, { okText: '삭제', cancelText: '취소', danger: true });
  if (!ok) return;
  await deleteDoc(doc(db, 'schedules', id));
  await writeLog('일정 삭제', title);
  if (typeof notifyScheduleChange === 'function' && item) {
    notifyScheduleChange({ mode: 'delete', prev: item, next: null, actor: getRealStaffProfile() || getEffectiveUser() });
  }
  closeModal('scheduleModal');
  showToast('일정이 삭제되었습니다.', 'danger');
});

// 직원 등록 및 권한 저장
$('staffForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const origEmail = $('stfOrigEmail').value.trim().toLowerCase();
  const isEdit = Boolean(origEmail);
  const email = (isEdit ? origEmail : $('stfEmail').value.trim().toLowerCase());
  const name = $('stfName').value.trim();
  const role = $('stfRole').value;
  const msgEl = $('staffFormMsg');
  const saveBtn = $('btnSaveStaff');

  if (!name || !email) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '이름과 회사 이메일을 모두 입력해 주세요.';
    return;
  }

  const actorUser = getEffectiveUser();
  const existing = state.staffList.find((s) => String(s.email || '').toLowerCase() === (origEmail || email));
  if (actorUser?.role !== 'admin' && (role === 'admin' || existing?.role === 'admin')) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = '총괄 관리자 계정은 총괄 관리자만 생성·수정할 수 있습니다.';
    return;
  }
  saveBtn.disabled = true;
  msgEl.style.color = 'var(--muted)';
  msgEl.textContent = isEdit ? '권한 정보를 저장하는 중...' : '로그인 계정과 권한을 생성하는 중...';

  try {
    if (!isEdit) {
      const initPw = $('stfInitPassword').value;
      if (!initPw || initPw.length < 6) {
        msgEl.style.color = 'var(--danger)';
        msgEl.textContent = '초기 비밀번호는 6자 이상 입력해 주세요.';
        saveBtn.disabled = false;
        return;
      }
      try {
        const secAuth = getSecondaryAuth();
        await createUserWithEmailAndPassword(secAuth, email, initPw);
        await signOut(secAuth);
      } catch (authErr) {
        const code = authErr?.code || '';
        if (code !== 'auth/email-already-in-use') {
          msgEl.style.color = 'var(--danger)';
          msgEl.textContent =
            code === 'auth/invalid-email'
              ? '이메일 형식이 올바르지 않습니다.'
              : code === 'auth/weak-password'
                ? '비밀번호는 6자 이상으로 설정해 주세요.'
                : `계정 생성 실패: ${code || authErr.message}`;
          saveBtn.disabled = false;
          return;
        }
      }
    }

    const teamVal = $('stfTeam').value;
    const entry = {
      name,
      email,
      team: teamVal,
      isStylist: teamVal === 'management' ? Boolean($('stfIsStylist')?.checked) : false,
      isDesigner: teamVal === 'creative' ? Boolean($('stfIsDesigner')?.checked) : false,
      role,
      viewScope: role === 'viewer' ? 'own' : 'all',
      artists: Array.isArray(existing?.artists) ? existing.artists : [],
      canCreate: $('permCreate').checked,
      canEdit: $('permEdit').checked,
      canAssign: $('permAssign').checked,
      canAssignAllDepts: $('permAssignAllDepts').checked,
      canDelete: $('permDelete').checked,
      canStats: $('permStats').checked,
      canViewLogs: $('permViewLogs').checked,
      canExport: $('permExport').checked,
    };

    const nextList = state.staffList.filter((s) => String(s.email || '').toLowerCase() !== (origEmail || email));
    nextList.push(entry);
    await setDoc(doc(db, 'app_settings', 'staff'), { members: nextList, updatedAt: serverTimestamp() });
    await writeLog(isEdit ? '권한 변경' : '직원 등록', `${entry.name} (${entry.role})`);
    closeModal('staffModal');
    showToast(isEdit ? `${entry.name} 권한이 저장되었습니다.` : `${entry.name} 계정이 등록되었습니다.`);
  } catch (err) {
    msgEl.style.color = 'var(--danger)';
    msgEl.textContent = `저장 실패: ${err?.message || '알 수 없는 오류'}`;
  } finally {
    saveBtn.disabled = false;
  }
});

$('btnDeleteStaff').addEventListener('click', async () => {
  const email = $('stfOrigEmail').value.toLowerCase();
  if (!email) return;
  const actorUser = getEffectiveUser();
  const targetStaff = state.staffList.find((s) => String(s.email || '').toLowerCase() === email);
  if (targetStaff?.role === 'admin' && actorUser?.role !== 'admin') {
    showToast('총괄 관리자 계정은 삭제할 수 없습니다.', 'warn');
    return;
  }
  if (email === (state.authUser?.email || '').toLowerCase()) {
    showToast('현재 로그인한 본인 계정은 삭제할 수 없습니다.', 'warn');
    return;
  }
  const ok = await showAppConfirm(`${email} 직원을 권한 목록에서 제거할까요?`, {
    okText: '삭제',
    cancelText: '취소',
    danger: true,
  });
  if (!ok) return;
  const nextList = state.staffList.filter((s) => String(s.email || '').toLowerCase() !== email);
  await setDoc(doc(db, 'app_settings', 'staff'), { members: nextList, updatedAt: serverTimestamp() });
  await writeLog('직원 삭제', email);
  closeModal('staffModal');
  showToast('직원이 목록에서 삭제되었습니다.', 'danger');
});

// CSV / JSON 내보내기
$('btnExportCsv').addEventListener('click', () => {
  const ym = ymKey(state.year, state.month);
  const rows = getVisibleSchedules().filter((s) => (s.date || '').startsWith(ym));
  const header = ['날짜', '시작', '종료', '구분', '일정명', '장소', '담당자', '출처', '메모'];
  const lines = [header.join(',')].concat(
    rows.map((s) => {
      const mgrText = (s.managers || []).length > 0 ? s.managers.join('/') : isInfoOnly(s) ? '배정불필요' : '';
      return [s.date, s.startTime, s.endTime, getArtistDisplayName(s.artist), formatDisplayTitle(s), s.location, mgrText, s.source, s.memo]
        .map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`)
        .join(',');
    })
  );
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `schedule_${ym}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('btnExportJson').addEventListener('click', () => {
  const blob = new Blob(
    [JSON.stringify({ exportedAt: new Date().toISOString(), year: state.year, staff: state.staffList, schedules: state.schedules }, null, 2)],
    { type: 'application/json' }
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `management_schedule_${state.year}_backup_${getTodayKstStr()}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});

$('btnResetMonthAssign').addEventListener('click', () => runAssignmentReset('month'));

$('btnResetAllAssign').addEventListener('click', () => runAssignmentReset('all'));
$('btnMarkAllStaffNotifsRead')?.addEventListener('click', () => runGlobalNotifsCleanup('read'));
$('btnDeleteAllStaffNotifs')?.addEventListener('click', () => runGlobalNotifsCleanup('delete'));

// 팝업 내부 드래그 후 바깥에서 마우스를 뗄 때 닫히는 오동작 방지
let backdropPointerDownId = '';
let lastPointerType = 'mouse';

document.addEventListener('pointerdown', (e) => {
  lastPointerType = e.pointerType || 'mouse';
  backdropPointerDownId = e.target?.classList?.contains('modal-backdrop') ? e.target.id : '';
  // iOS Safari 등에서 툴팁 외부 영역 탭 시 호버/기배정 툴팁 즉시 해제
  if (typeof floatingTip !== 'undefined' && !floatingTip.classList.contains('hidden')) {
    if (!e.target?.closest?.('[data-dept-tip], [data-busy-tip], [data-conflict-tip], [data-status-tip], [data-toggle-my-changes]')) {
      hideDeptTooltip();
    }
  }
});

function syncModalDeptTabAndOtherBtn() {
  for (const dept of DEPT_TASKS) {
    let hasMember = false;
    let allNone = true;
    for (const t of dept.tasks) {
      const ck = `${dept.key}_${t.key}`;
      const checkedCnt = document.querySelectorAll(`input[name="assign_${ck}"]:checked`).length;
      const isNone = Boolean(document.querySelector(`[data-task-none="${ck}"]`)?.checked);
      const otherOn = Boolean(document.querySelector(`[data-task-other-toggle="${ck}"]`)?.checked);
      const otherVal = String(document.querySelector(`[data-task-other-input="${ck}"]`)?.value || '').trim();
      if ((checkedCnt > 0 || (otherOn && otherVal.length > 0)) && !isNone) hasMember = true;
      if (!t.optional && !isNone) allNone = false;
    }
    const tabBtn = document.querySelector(`[data-dept-tab="${dept.key}"]`);
    if (tabBtn) {
      tabBtn.querySelector('.dept-dot')?.remove();
      tabBtn.querySelector('.dept-none-tag')?.remove();
      if (hasMember) {
        const dot = document.createElement('span');
        dot.className = 'dept-dot';
        tabBtn.appendChild(dot);
      } else if (allNone) {
        const tag = document.createElement('span');
        tag.className = 'dept-none-tag';
        tag.textContent = '없음';
        tabBtn.appendChild(tag);
      }
    }
  }
  const otherBtn = document.querySelector('[data-modal-other-depts-none]');
  if (otherBtn) {
    const others = DEPT_TASKS.filter((d) => d.key !== 'management');
    let emptyCnt = 0;
    let noneCnt = 0;
    let assignedCnt = 0;
    for (const d of others) {
      for (const t of d.tasks) {
        const ck = `${d.key}_${t.key}`;
        const checkedCnt = document.querySelectorAll(`input[name="assign_${ck}"]:checked`).length;
        const isNone = Boolean(document.querySelector(`[data-task-none="${ck}"]`)?.checked);
        const otherOn = Boolean(document.querySelector(`[data-task-other-toggle="${ck}"]`)?.checked);
        const otherVal = String(document.querySelector(`[data-task-other-input="${ck}"]`)?.value || '').trim();
        const hasAssigned = !isNone && (checkedCnt > 0 || (otherOn && otherVal.length > 0));
        if (hasAssigned) assignedCnt++;
        else if (isNone) noneCnt++;
        else emptyCnt++;
      }
    }
    const nextState = emptyCnt > 0 ? 'pending' : assignedCnt > 0 ? 'complete' : 'none';
    otherBtn.dataset.otherNoneState = nextState;
    otherBtn.dataset.otherNoneApplied = nextState === 'none' ? '1' : '0';
    otherBtn.classList.toggle('is-complete', nextState === 'complete');
    otherBtn.classList.toggle('is-applied', nextState === 'none');
    otherBtn.textContent =
      nextState === 'complete'
        ? '타 부서 배정 완료 ✓'
        : nextState === 'none'
          ? '타 부서 없음 적용됨 ✓'
          : '타 부서 배정 없음';
  }
  for (const dept of DEPT_TASKS) {
    for (const t of dept.tasks) {
      const ck = `${dept.key}_${t.key}`;
      const sumEl = document.querySelector(`[data-task-summary="${ck}"]`);
      if (!sumEl) continue;
      const isN = Boolean(document.querySelector(`[data-task-none="${ck}"]`)?.checked);
      const checkedVals = Array.from(document.querySelectorAll(`input[name="assign_${ck}"]:checked`)).map((el) => el.value);
      const otherOn = Boolean(document.querySelector(`[data-task-other-toggle="${ck}"]`)?.checked);
      const otherVal = String(document.querySelector(`[data-task-other-input="${ck}"]`)?.value || '').trim();
      const vehVal = String(document.querySelector(`[data-task-vehicle="${ck}"]`)?.value || '').trim();
      const parts = [];
      if (isN) {
        parts.push('없음');
      } else {
        for (const m of checkedVals) parts.push(m);
        if (otherOn && otherVal) parts.push(`기타(${otherVal})`);
        if (vehVal && (checkedVals.some((v) => !EXTERNAL_LABELS.has(v)) || (otherOn && otherVal))) parts.push(vehVal);
      }
      sumEl.textContent = parts.length > 0 ? parts.join(' · ') : (t.optional ? '선택' : '미배정');
      sumEl.classList.toggle('is-none', isN || (Boolean(t.optional) && parts.length === 0));
      sumEl.classList.toggle('is-assigned', !isN && parts.length > 0);
      sumEl.classList.toggle('is-empty', !isN && !t.optional && parts.length === 0);
    }
  }
}

// 전역 이벤트 위임
document.addEventListener('click', async (e) => {
  const monthShiftBtn = e.target.closest('[data-month-shift]');
  if (monthShiftBtn) {
    const delta = Number(monthShiftBtn.dataset.monthShift);
    if (Number.isFinite(delta) && delta !== 0) {
      handleMonthChange(delta);
    }
    return;
  }

  if (e.target.closest('[data-month-today]')) {
    const todayStr = getTodayKstStr();
    const [y, m] = todayStr.split('-').map(Number);
    state.year = y;
    state.month = m;
    state.selectedDate = todayStr;
    pushNavHistory();
    if (!ensureSchedulesCoverMonth(y, m)) renderActiveTab();
    return;
  }

  if (e.target.closest('[data-my-jump-today]')) {
    const todayStr = getTodayKstStr();
    const [y, m] = todayStr.split('-').map(Number);
    if (state.year !== y || state.month !== m) {
      state.year = y;
      state.month = m;
      state.selectedDate = todayStr;
      pushNavHistory();
      if (!ensureSchedulesCoverMonth(y, m)) renderActiveTab();
      requestAnimationFrame(() => {
        scrollMySchedulesToToday({ behavior: 'smooth', highlight: true, notifyEmpty: true });
      });
    } else {
      scrollMySchedulesToToday({ behavior: 'smooth', highlight: true, notifyEmpty: true });
    }
    return;
  }

  const tabBtn = e.target.closest('[data-tab]');
  if (tabBtn) {
    switchTab(tabBtn.dataset.tab);
    return;
  }

  const closeBtn = e.target.closest('[data-close]');
  if (closeBtn) {
    closeModal(closeBtn.dataset.close);
    return;
  }

  if (e.target.classList.contains('modal-backdrop')) {
    if (backdropPointerDownId === e.target.id) {
      closeModal(e.target.id);
    }
    backdropPointerDownId = '';
    return;
  }

  const isDesktopMouseClick = lastPointerType === 'mouse' && window.innerWidth > 960;
  const deptChip = e.target.closest('[data-dept-tip]');
  if (deptChip && (!isDesktopMouseClick || !deptChip.closest('[data-open-schedule]'))) {
    e.stopPropagation();
    if (appRuntime.activeTipChip === deptChip && !floatingTip.classList.contains('hidden')) {
      hideDeptTooltip();
    } else {
      showDeptTooltip(deptChip);
    }
    return;
  }

  const conflictBadge = e.target.closest('[data-conflict-tip]');
  if (conflictBadge && (!isDesktopMouseClick || !conflictBadge.closest('[data-open-schedule]'))) {
    e.stopPropagation();
    if (appRuntime.activeTipChip === conflictBadge && !floatingTip.classList.contains('hidden')) {
      hideDeptTooltip();
    } else {
      showConflictTooltip(conflictBadge);
    }
    return;
  }

  const statusChip = e.target.closest('[data-status-tip]');
  if (statusChip && (!isDesktopMouseClick || !statusChip.closest('[data-open-schedule]'))) {
    e.stopPropagation();
    if (appRuntime.activeTipChip === statusChip && !floatingTip.classList.contains('hidden')) {
      hideDeptTooltip();
    } else {
      showStatusTooltip(statusChip);
    }
    return;
  }

  const cardAssignToggle = e.target.closest('[data-toggle-card-assign]');
  if (cardAssignToggle) {
    e.stopPropagation();
    const wrap = cardAssignToggle.closest('.card-status-right.is-collapsible');
    const body = wrap?.querySelector('.m-assign-expand-body');
    if (wrap && body) {
      const willExpand = body.classList.contains('hidden');
      body.classList.toggle('hidden', !willExpand);
      wrap.classList.toggle('is-expanded', willExpand);
      cardAssignToggle.setAttribute('aria-expanded', willExpand ? 'true' : 'false');
      const pill = cardAssignToggle.querySelector('[data-card-assign-pill]');
      if (pill) pill.textContent = willExpand ? '접기 ▴' : '펼치기 ▾';
    }
    return;
  }

  const taskCardToggle = e.target.closest('[data-toggle-task-card]');
  if (taskCardToggle) {
    if (window.innerWidth > 960) return;
    const card = taskCardToggle.closest('.task-card');
    if (card) {
      const willOpen = card.classList.contains('is-mobile-collapsed');
      card.classList.toggle('is-mobile-collapsed', !willOpen);
      card.classList.toggle('is-mobile-open', willOpen);
      taskCardToggle.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
      const caret = taskCardToggle.querySelector('.task-head-caret');
      if (caret) caret.textContent = willOpen ? '▾' : '▸';
      const toggleAllBtn = document.querySelector('[data-modal-toggle-all-tasks]');
      const activePanel = card.closest('.dept-panel');
      if (toggleAllBtn && activePanel) {
        const anyCollapsed = activePanel.querySelector('.task-card.is-mobile-collapsed') !== null;
        toggleAllBtn.dataset.modalToggleAllTasks = anyCollapsed ? 'expand' : 'collapse';
        toggleAllBtn.textContent = anyCollapsed ? '모두 펼치기 ▾' : '모두 접기 ▴';
      }
    }
    return;
  }

  const toggleAllTasksBtn = e.target.closest('[data-modal-toggle-all-tasks]');
  if (toggleAllTasksBtn) {
    const activePanel = document.querySelector('#schManagersBox .dept-panel:not(.hidden)');
    if (activePanel) {
      const shouldExpand = toggleAllTasksBtn.dataset.modalToggleAllTasks !== 'collapse';
      activePanel.querySelectorAll('.task-card').forEach((card) => {
        card.classList.toggle('is-mobile-collapsed', !shouldExpand);
        card.classList.toggle('is-mobile-open', shouldExpand);
        const head = card.querySelector('[data-toggle-task-card]');
        if (head) head.setAttribute('aria-expanded', shouldExpand ? 'true' : 'false');
        const caret = card.querySelector('.task-head-caret');
        if (caret) caret.textContent = shouldExpand ? '▾' : '▸';
      });
      toggleAllTasksBtn.dataset.modalToggleAllTasks = shouldExpand ? 'collapse' : 'expand';
      toggleAllTasksBtn.textContent = shouldExpand ? '모두 접기 ▴' : '모두 펼치기 ▾';
    }
    return;
  }

  const wpLabelBtn = e.target.closest('[data-wp-label]');
  if (wpLabelBtn) {
    const idx = Number(wpLabelBtn.dataset.wpIdx);
    const lbl = wpLabelBtn.dataset.wpLabel || '헤메샵';
    if (Number.isInteger(idx) && idx >= 0 && idx < appRuntime.mngWaypoints.length) {
      if (typeof appRuntime.mngWaypoints[idx] === 'string') {
        appRuntime.mngWaypoints[idx] = createDefaultWaypoint({ addr: appRuntime.mngWaypoints[idx], label: lbl });
      } else {
        appRuntime.mngWaypoints[idx].label = lbl;
      }
      wpLabelBtn.closest('.mng-wp-chip-group')?.querySelectorAll('[data-wp-label]').forEach((b) => {
        b.classList.toggle('active', b === wpLabelBtn);
      });
      refreshMngDriveCardView();
    }
    return;
  }

  const wpStayBtn = e.target.closest('[data-wp-stay]');
  if (wpStayBtn) {
    const idx = Number(wpStayBtn.dataset.wpIdx);
    const mins = Math.max(0, Number(wpStayBtn.dataset.wpStay || 0));
    if (Number.isInteger(idx) && idx >= 0 && idx < appRuntime.mngWaypoints.length) {
      if (typeof appRuntime.mngWaypoints[idx] === 'string') {
        appRuntime.mngWaypoints[idx] = createDefaultWaypoint({ addr: appRuntime.mngWaypoints[idx], stayMin: mins });
      } else {
        appRuntime.mngWaypoints[idx].stayMin = mins;
      }
      const bar = wpStayBtn.closest('.mng-wp-stay-bar');
      bar?.querySelectorAll('[data-wp-stay]').forEach((b) => {
        b.classList.toggle('active', Number(b.dataset.wpStay) === mins);
      });
      refreshMngDriveCardView();
    }
    return;
  }

  const mngModeBtn = e.target.closest('[data-mng-mode]');
  if (mngModeBtn) {
    appRuntime.mngTransitMode = mngModeBtn.dataset.mngMode === 'depart' ? 'depart' : 'arrive';
    refreshMngDriveCardView();
    return;
  }

  if (e.target.closest('#btnCopyMngTimeline')) {
    e.stopPropagation();
    copyMngTimelineText();
    return;
  }

  // [v65] 모바일 빠른 배정·상세 배정: 당일 기배정(숫자 배지) 직원은 1차 탭 시 기배정 일정 먼저 노출, 2차 탭 시 배정
  const isTouchLike = lastPointerType !== 'mouse' || window.innerWidth <= 960;
  const busyTargetEl = e.target.closest('[data-busy-tip]');
  if (busyTargetEl && isTouchLike) {
    const tappedDot = Boolean(e.target.closest('.qa-busy-dot, .att-pill-tag'));
    const isQaPill = busyTargetEl.hasAttribute('data-qa-toggle-member');
    const isModalPill = busyTargetEl.classList.contains('mgr-pill');
    const alreadySelected = isQaPill
      ? busyTargetEl.classList.contains('active')
      : isModalPill
        ? Boolean(busyTargetEl.querySelector('input[data-task-member]')?.checked)
        : false;
    const isTipOpenForThis =
      appRuntime.activeTipChip === busyTargetEl && !floatingTip.classList.contains('hidden');

    if (tappedDot) {
      e.preventDefault();
      e.stopPropagation();
      if (isTipOpenForThis) hideDeptTooltip();
      else showBusyTooltip(busyTargetEl, { mobileConfirmHint: !alreadySelected });
      return;
    }
    if (!alreadySelected && !isTipOpenForThis) {
      e.preventDefault();
      e.stopPropagation();
      showBusyTooltip(busyTargetEl, { mobileConfirmHint: true });
      return;
    }
  }

  hideDeptTooltip();

  const openSch = e.target.closest('[data-open-schedule]');
  if (openSch) {
    openScheduleModal(openSch.dataset.openSchedule);
    return;
  }

  const selDate = e.target.closest('[data-select-date]');
  if (selDate) {
    hideDeptTooltip();
    const ds = selDate.dataset.selectDate;
    state.selectedDate = ds;
    renderSchedulesTab();
    if (window.innerWidth <= 960) {
      openCalDayModal(ds);
    }
    return;
  }

  const addOnDate = e.target.closest('[data-add-on-date]');
  if (addOnDate) {
    openScheduleModal(null, addOnDate.dataset.addOnDate);
    return;
  }

  const jumpArtist = e.target.closest('[data-jump-artist]');
  if (jumpArtist) {
    const code = jumpArtist.dataset.jumpArtist;
    const wasOpen = Boolean(state.selectedArtistSummary);
    state.selectedArtistSummary = state.selectedArtistSummary === code ? '' : code;
    if (state.selectedArtistSummary) {
      if (!wasOpen) {
        history.pushState({ detailPanel: 'artist', artist: code, tab: 'artists' }, '');
      } else if (history.state?.detailPanel === 'artist') {
        history.replaceState({ detailPanel: 'artist', artist: code, tab: 'artists' }, '');
      }
    } else if (history.state?.detailPanel === 'artist') {
      appRuntime.ignoringPopstateCount++;
      history.back();
    }
    renderArtistsTab();
    requestAnimationFrame(updateStickyOffsets);
    if (state.selectedArtistSummary) {
      scrollMainToTop('smooth');
    }
    return;
  }

  if (e.target.closest('[data-close-artist-detail]')) {
    state.selectedArtistSummary = '';
    if (history.state?.detailPanel === 'artist') {
      appRuntime.ignoringPopstateCount++;
      history.back();
    }
    renderArtistsTab();
    requestAnimationFrame(updateStickyOffsets);
    return;
  }

  const selMgr = e.target.closest('[data-select-manager]');
  if (selMgr) {
    const name = selMgr.dataset.selectManager;
    const wasOpen = Boolean(state.selectedManagerDetail);
    state.selectedManagerDetail = state.selectedManagerDetail === name ? '' : name;
    if (state.selectedManagerDetail) {
      if (!wasOpen) {
        history.pushState({ detailPanel: 'manager', manager: name, tab: 'managers' }, '');
      } else if (history.state?.detailPanel === 'manager') {
        history.replaceState({ detailPanel: 'manager', manager: name, tab: 'managers' }, '');
      }
    } else if (history.state?.detailPanel === 'manager') {
      appRuntime.ignoringPopstateCount++;
      history.back();
    }
    renderManagersTab();
    requestAnimationFrame(updateStickyOffsets);
    if (state.selectedManagerDetail) {
      scrollMainToTop('smooth');
    }
    return;
  }

  if (e.target.closest('[data-close-manager-detail]')) {
    state.selectedManagerDetail = '';
    if (history.state?.detailPanel === 'manager') {
      appRuntime.ignoringPopstateCount++;
      history.back();
    }
    renderManagersTab();
    requestAnimationFrame(updateStickyOffsets);
    return;
  }

  const qaDeptBtn = e.target.closest('[data-qa-dept]');
  if (qaDeptBtn) {
    state.quickAssignDept = qaDeptBtn.dataset.qaDept;
    state.qaTouchedIds.clear();
    renderQuickAssignTab();
    return;
  }

  const qaFilterBtn = e.target.closest('[data-qa-filter]');
  if (qaFilterBtn) {
    state.quickAssignFilter = qaFilterBtn.dataset.qaFilter;
    state.qaTouchedIds.clear();
    renderQuickAssignTab();
    return;
  }

  if (e.target.closest('[data-qa-clear-touched]')) {
    state.qaTouchedIds.clear();
    renderQuickAssignTab();
    return;
  }

  const rebuildManagersFromAssignments = (assignmentsObj) => {
    const mgrSet = new Set();
    for (const d of DEPT_TASKS) {
      const dData = assignmentsObj?.[d.key] || {};
      for (const t of d.tasks) {
        const td = dData[t.key];
        if (td && !td.none && Array.isArray(td.members)) {
          for (const m of td.members) {
            if (!EXTERNAL_LABELS.has(m)) mgrSet.add(m);
          }
        }
      }
    }
    return Array.from(mgrSet);
  };

  const cloneScheduleAssignments = (sch) => {
    const next = cloneObj(sch?.assignments || {});
    if (!sch?.assignments && Array.isArray(sch?.managers) && sch.managers.length > 0) {
      if (!next.management) next.management = {};
      next.management.field = { none: false, members: [...sch.managers], vehicle: '' };
    }
    return next;
  };

  const qaToggleMemberBtn = e.target.closest('[data-qa-toggle-member]');
  if (qaToggleMemberBtn) {
    const schId = qaToggleMemberBtn.dataset.qaToggleMember;
    const deptKey = qaToggleMemberBtn.dataset.qaDeptKey;
    const taskKey = qaToggleMemberBtn.dataset.qaTaskKey;
    const memberName = qaToggleMemberBtn.dataset.qaMember;
    const targetSch = state.schedules.find((s) => s.id === schId);
    const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
    const taskDef = deptDef?.tasks.find((t) => t.key === taskKey);
    if (!targetSch || !deptDef || !taskDef) return;
    if (!canAssignDepartment(getEffectiveUser(), deptKey)) return;

    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneScheduleAssignments(targetSch);
    if (!nextAssignments[deptKey]) nextAssignments[deptKey] = {};
    const curTd = nextAssignments[deptKey][taskKey] || { none: false, members: [], vehicle: '' };
    let nextMembers = curTd.none ? [] : Array.isArray(curTd.members) ? [...curTd.members] : [];

    if (taskDef.multiple) {
      if (nextMembers.includes(memberName)) {
        nextMembers = nextMembers.filter((m) => m !== memberName);
      } else {
        nextMembers.push(memberName);
      }
    } else {
      nextMembers = nextMembers.includes(memberName) ? [] : [memberName];
    }

    const preservedOther = taskDef.allowCustomText && !curTd.none ? String(curTd.otherText || '').trim() : '';
    const hasInternal = nextMembers.some((m) => !EXTERNAL_LABELS.has(m)) || Boolean(preservedOther);
    nextAssignments[deptKey][taskKey] = {
      none: false,
      members: nextMembers,
      ...(taskDef.allowCustomText ? { otherText: preservedOther } : {}),
      ...(taskDef.vehicle ? { vehicle: hasInternal ? (curTd.vehicle || '') : '' } : {}),
    };

    const nextManagers = rebuildManagersFromAssignments(nextAssignments);
    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey,
      logKey: `${deptKey}.${taskKey}`,
      logPart: `${deptDef.label}·${taskDef.label}: ${nextMembers.join(', ') || '해제'}`,
      toastText: `${taskDef.label}: ${nextMembers.length > 0 ? nextMembers.join(', ') : '배정 해제'}`,
    });
    return;
  }


  const qaOtherToggleBtn = e.target.closest('[data-qa-other-toggle]');
  if (qaOtherToggleBtn) {
    const schId = qaOtherToggleBtn.dataset.qaOtherToggle;
    const deptKey = qaOtherToggleBtn.dataset.qaDeptKey || 'management';
    const taskKey = qaOtherToggleBtn.dataset.qaTaskKey || 'support';
    const rowKey = `${schId}_${deptKey}_${taskKey}`;
    const rowEl = document.querySelector(`[data-qa-other-row="${rowKey}"]`);
    if (rowEl) {
      const willOpen = rowEl.classList.contains('hidden');
      rowEl.classList.toggle('hidden', !willOpen);
      if (willOpen) {
        const inp = rowEl.querySelector(`[data-qa-other-input="${rowKey}"]`);
        if (inp) inp.focus();
      }
    }
    return;
  }

  const qaOtherSaveBtn = e.target.closest('[data-qa-other-save]');
  if (qaOtherSaveBtn) {
    const schId = qaOtherSaveBtn.dataset.qaOtherSave;
    const deptKey = qaOtherSaveBtn.dataset.qaDeptKey || 'management';
    const taskKey = qaOtherSaveBtn.dataset.qaTaskKey || 'support';
    const rowKey = `${schId}_${deptKey}_${taskKey}`;
    const inp = document.querySelector(`[data-qa-other-input="${rowKey}"]`);
    const nextOtherText = String(inp?.value || '').trim();
    const targetSch = state.schedules.find((s) => s.id === schId);
    const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
    const taskDef = deptDef?.tasks.find((t) => t.key === taskKey);
    if (!targetSch || !deptDef || !taskDef) return;
    if (!canAssignDepartment(getEffectiveUser(), deptKey)) return;

    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneScheduleAssignments(targetSch);
    if (!nextAssignments[deptKey]) nextAssignments[deptKey] = {};
    const curTd = nextAssignments[deptKey][taskKey] || { none: false, members: [], vehicle: '' };
    const nextMembers = curTd.none ? [] : Array.isArray(curTd.members) ? [...curTd.members] : [];
    const hasInternal = nextMembers.some((m) => !EXTERNAL_LABELS.has(m)) || Boolean(nextOtherText);
    nextAssignments[deptKey][taskKey] = {
      none: false,
      members: nextMembers,
      otherText: nextOtherText,
      ...(taskDef.vehicle ? { vehicle: hasInternal ? (curTd.vehicle || '') : '' } : {}),
    };
    const nextManagers = rebuildManagersFromAssignments(nextAssignments);
    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey,
      logKey: `${deptKey}.${taskKey}.other`,
      logPart: `${deptDef.label}·${taskDef.label} 기타: ${nextOtherText || '해제'}`,
      toastText: nextOtherText ? `${taskDef.label} 기타(${nextOtherText}) 저장 완료` : `${taskDef.label} 기타 배정 해제`,
      immediate: true,
    });
    return;
  }

  const qaNoneBtn = e.target.closest('[data-qa-mark-none]');
  if (qaNoneBtn) {
    const schId = qaNoneBtn.dataset.qaMarkNone;
    const deptKey = qaNoneBtn.dataset.qaDeptKey || 'management';
    const taskKey = qaNoneBtn.dataset.qaTaskKey || 'field';
    const targetSch = state.schedules.find((s) => s.id === schId);
    const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
    const taskDef = deptDef?.tasks.find((t) => t.key === taskKey);
    if (!targetSch || !deptDef || !taskDef) return;

    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneScheduleAssignments(targetSch);
    if (!nextAssignments[deptKey]) nextAssignments[deptKey] = {};
    if (!canAssignDepartment(getEffectiveUser(), deptKey)) return;
    const wasNone = Boolean(nextAssignments[deptKey][taskKey]?.none);
    nextAssignments[deptKey][taskKey] = {
      none: !wasNone,
      members: [],
      ...(taskDef.allowCustomText ? { otherText: '' } : {}),
      ...(taskDef.vehicle ? { vehicle: '' } : {}),
    };

    const nextManagers = rebuildManagersFromAssignments(nextAssignments);
    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey,
      logKey: `${deptKey}.${taskKey}`,
      logPart: `${deptDef.label}·${taskDef.label}: ${!wasNone ? '없음' : '해제'}`,
      toastText: `${taskDef.label} ${!wasNone ? '없음 처리됨' : '없음 해제됨'}`,
    });
    return;
  }

  if (e.target.closest('#btnToggleMemoHistory')) {
    $('schMemoHistoryBox')?.classList.toggle('hidden');
    return;
  }

  const vlTeamBtn = e.target.closest('[data-vl-team]');
  if (vlTeamBtn) {
    const val = vlTeamBtn.dataset.vlTeam;
    $('vlTeam').value = val;
    document.querySelectorAll('#vlTeamPresets .loan-team-chip').forEach((b) => {
      b.classList.toggle('active', b.dataset.vlTeam === val);
    });
    return;
  }

  const openLoanBtn = e.target.closest('[data-open-vehicle-loan]');
  if (openLoanBtn) {
    openVehicleLoanModal(
      openLoanBtn.dataset.openVehicleLoan || '',
      openLoanBtn.dataset.vlPresetPlate || '',
      openLoanBtn.dataset.vlPresetDate || ''
    );
    return;
  }

  const msTrigger = e.target.closest('.mobile-select-trigger');
  if (msTrigger && msTrigger._targetSelect) {
    e.preventDefault();
    openSelectSheet(msTrigger._targetSelect);
    return;
  }

  const sheetOpt = e.target.closest('[data-sheet-opt-idx]');
  if (sheetOpt && appRuntime.activeSelectSheetTarget) {
    const idx = Number(sheetOpt.dataset.sheetOptIdx);
    const sel = appRuntime.activeSelectSheetTarget;
    if (Number.isInteger(idx) && idx >= 0 && idx < sel.options.length && !sel.options[idx].disabled) {
      const prevIdx = sel.selectedIndex;
      sel.selectedIndex = idx;
      syncMobileSelectTrigger(sel);
      closeModal('selectSheetModal');
      if (prevIdx !== idx) {
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return;
  }

  const copyMyBtn = e.target.closest('[data-copy-my-briefing]');
  if (copyMyBtn) {
    e.stopPropagation();
    const user = getEffectiveUser();
    if (!user) return;
    const ym = ymKey(state.year, state.month);
    const mine = getVisibleSchedules()
      .filter((s) => !isCancelledSchedule(s) && (s.date || '').startsWith(ym) && isMySchedule(s, user))
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    copyTextToClipboard(buildManagerSchedulesBriefingText(user.name, mine, state.year, state.month)).then((ok) => {
      showToast(ok ? `${user.name} 님 ${state.month}월 배정 스케줄이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  const copyMgrDetailBtn = e.target.closest('[data-copy-manager-briefing]');
  if (copyMgrDetailBtn) {
    e.stopPropagation();
    const targetName = copyMgrDetailBtn.dataset.copyManagerBriefing;
    const ym = ymKey(state.year, state.month);
    const mine = getVisibleSchedules()
      .filter((s) => !isCancelledSchedule(s) && (s.date || '').startsWith(ym) && (s.managers || []).includes(targetName))
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    copyTextToClipboard(buildManagerSchedulesBriefingText(targetName, mine, state.year, state.month)).then((ok) => {
      showToast(ok ? `${targetName} 님 ${state.month}월 배정 스케줄이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  if (e.target.closest('[data-copy-managers-summary]')) {
    e.stopPropagation();
    copyTextToClipboard(buildManagersSummaryBriefingText(state.year, state.month)).then((ok) => {
      showToast(ok ? `${state.month}월 담당자 배정 현황이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  if (e.target.closest('#btnMngTimeTrigger')) {
    openMngTimePicker();
    return;
  }

  const tpAmpmBtn = e.target.closest('[data-tp-ampm]');
  if (tpAmpmBtn) {
    tpState.ampm = tpAmpmBtn.dataset.tpAmpm;
    renderTimePickerModalState();
    return;
  }

  const tpHourBtn = e.target.closest('[data-tp-hour]');
  if (tpHourBtn) {
    tpState.hour12 = Number(tpHourBtn.dataset.tpHour);
    renderTimePickerModalState();
    return;
  }

  const tpMinBtn = e.target.closest('[data-tp-min]');
  if (tpMinBtn) {
    tpState.minute = Number(tpMinBtn.dataset.tpMin);
    renderTimePickerModalState();
    return;
  }

  const tpPresetBtn = e.target.closest('[data-tp-preset]');
  if (tpPresetBtn) {
    setMngTargetArrivalTime(tpPresetBtn.dataset.tpPreset, true);
    closeModal('mngTimeModal');
    return;
  }

  if (e.target.closest('#btnTpClear')) {
    setMngTargetArrivalTime('', true);
    closeModal('mngTimeModal');
    return;
  }

  if (e.target.closest('#btnTpApply')) {
    const h24 = tpState.ampm === 'AM'
      ? (tpState.hour12 === 12 ? 0 : tpState.hour12)
      : (tpState.hour12 === 12 ? 12 : tpState.hour12 + 12);
    setMngTargetArrivalTime(`${pad2(h24)}:${pad2(tpState.minute)}`, true);
    closeModal('mngTimeModal');
    return;
  }

  if (e.target.closest('#btnMngDriveTime')) {
    calculateMngDriveTime(true);
    refreshMngTimetablesFromInputs(true);
    return;
  }

  if (e.target.closest('#btnMngMyLocation')) {
    e.preventDefault();
    applyCurrentLocationToOrigin();
    return;
  }

  if (e.target.closest('#btnMngAddWaypoint')) {
    if (appRuntime.mngWaypoints.length >= 2) return;
    const curO = $('mngOriginInput')?.value || MNG_OFFICE_ORIGIN;
    const curD = $('mngDestInput')?.value || '';
    appRuntime.mngWaypoints.push(createDefaultWaypoint({ stayMin: 120, label: '헤메샵' }));
    renderMngStepperRows(curO, curD, appRuntime.mngWaypoints.length - 1);
    return;
  }

  const rmWpBtn = e.target.closest('[data-mng-remove-wp]');
  if (rmWpBtn) {
    e.preventDefault();
    const idx = Number(rmWpBtn.dataset.mngRemoveWp);
    const curO = $('mngOriginInput')?.value || MNG_OFFICE_ORIGIN;
    const curD = $('mngDestInput')?.value || '';
    if (Number.isInteger(idx) && idx >= 0 && idx < appRuntime.mngWaypoints.length) {
      appRuntime.mngWaypoints.splice(idx, 1);
      renderMngStepperRows(curO, curD);
      calculateMngDriveTime(false);
      refreshMngTimetablesFromInputs(false);
    }
    return;
  }

  if (e.target.closest('#btnMngSwapAddr')) {
    const curO = $('mngOriginInput')?.value || '';
    const curD = $('mngDestInput')?.value || '';
    const tmpGps = appRuntime.mngOriginGps;
    appRuntime.mngOriginGps = appRuntime.mngDestGps;
    appRuntime.mngDestGps = tmpGps;
    if (appRuntime.mngWaypoints.length > 1) appRuntime.mngWaypoints.reverse();
    renderMngStepperRows(curD, curO);
    calculateMngDriveTime(false);
    refreshMngTimetablesFromInputs(false);
    return;
  }

  if (e.target.closest('#btnMngResetAddr')) {
    closePlaceAutocomplete();
    appRuntime.mngWaypoints = [];
    appRuntime.mngOriginGps = null;
    appRuntime.mngDestGps = null;
    appRuntime.mngTransitMode = 'arrive';
    renderMngStepperRows(MNG_OFFICE_ORIGIN, normalizeCompanyLocation($('schLocation')?.value || ''));
    setMngTargetArrivalTime(appRuntime.currentMngAutoArrival || '', false);
    calculateMngDriveTime(false);
    refreshMngTimetablesFromInputs(false);
    return;
  }

  const annSourceBtn = e.target.closest('[data-annual-source]');
  if (annSourceBtn) {
    state.annualSource = annSourceBtn.dataset.annualSource;
    state.annualSelectedArtist = '';
    state.annualSelectedMonth = 0;
    renderAnnualTab();
    return;
  }

  const annYearShift = e.target.closest('[data-annual-year-shift]');
  if (annYearShift) {
    const delta = Number(annYearShift.dataset.annualYearShift);
    if (Number.isFinite(delta) && delta !== 0) {
      state.annualYear += delta;
      state.annualSelectedArtist = '';
      state.annualSelectedMonth = 0;
      subscribeAnnualRecordsForYear(state.annualYear);
      if (state.annualSource === 'schedule') ensureVbYearLoaded(state.annualYear);
      renderAnnualTab();
    }
    return;
  }

  if (e.target.closest('[data-annual-year-today]')) {
    state.annualYear = Number(getTodayKstStr().slice(0, 4));
    state.annualSelectedArtist = '';
    state.annualSelectedMonth = 0;
    subscribeAnnualRecordsForYear(state.annualYear);
    if (state.annualSource === 'schedule') ensureVbYearLoaded(state.annualYear);
    renderAnnualTab();
    return;
  }

  const annGBtn = e.target.closest('[data-annual-g]');
  if (annGBtn) {
    state.annualGuaranteeFilter = annGBtn.dataset.annualG;
    state.annualSelectedMonth = 0;
    renderAnnualTab();
    return;
  }

  const annSubBtn = e.target.closest('[data-annual-subview]');
  if (annSubBtn) {
    state.annualSubView = annSubBtn.dataset.annualSubview;
    renderAnnualTab();
    return;
  }

  const annMultiSubBtn = e.target.closest('[data-annual-multi-subview]');
  if (annMultiSubBtn) {
    state.annualMultiSubView = annMultiSubBtn.dataset.annualMultiSubview;
    renderAnnualTab();
    return;
  }

  const annSelArt = e.target.closest('[data-annual-select-artist]');
  if (annSelArt) {
    const aName = annSelArt.dataset.annualSelectArtist;
    const mNum = Number(annSelArt.dataset.annualSelectMonth || 0);
    if (state.annualSelectedArtist === aName && mNum === 0 && state.annualSelectedMonth === 0) {
      state.annualSelectedArtist = '';
    } else {
      state.annualSelectedArtist = aName;
      state.annualSelectedMonth = mNum;
    }
    renderAnnualTab();
    requestAnimationFrame(updateStickyOffsets);
    if (state.annualSelectedArtist) scrollMainToTop('smooth');
    return;
  }

  const annDetMonth = e.target.closest('[data-annual-detail-month]');
  if (annDetMonth) {
    const mNum = Number(annDetMonth.dataset.annualDetailMonth || 0);
    state.annualSelectedMonth = state.annualSelectedMonth === mNum ? 0 : mNum;
    renderAnnualTab();
    return;
  }

  if (e.target.closest('[data-close-annual-detail]')) {
    state.annualSelectedArtist = '';
    state.annualSelectedMonth = 0;
    renderAnnualTab();
    return;
  }

  const openAnnImpBtn = e.target.closest('[data-open-annual-import]');
  if (openAnnImpBtn) {
    openAnnualImportModal(openAnnImpBtn.dataset.openAnnualImport || 'expense');
    return;
  }

  if (e.target.closest('#btnOpenAnnualImport')) {
    openAnnualImportModal(state.annualSource === 'multiyear' ? 'multiyear' : 'expense');
    return;
  }

  if (e.target.closest('#btnAnnualSyncNow') || e.target.closest('#btnRunAiSyncFromModal')) {
    runAnnualAutoSync();
    return;
  }

  const aiTabBtn = e.target.closest('[data-ai-tab]');
  if (aiTabBtn) {
    switchAnnualImportTab(aiTabBtn.dataset.aiTab);
    return;
  }

  const expAnnArt = e.target.closest('[data-export-annual-artist]');
  if (expAnnArt) {
    exportAnnualTabCsv(expAnnArt.dataset.exportAnnualArtist);
    return;
  }

  if (e.target.closest('#btnExportAnnualCsv')) {
    exportAnnualTabCsv('');
    return;
  }

  if (e.target.closest('[data-copy-annual-summary]')) {
    e.stopPropagation();
    copyTextToClipboard(buildAnnualTabBriefingText()).then((ok) => {
      showToast(ok ? '연간 활동 요약이 복사되었습니다.' : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  if (e.target.closest('[data-copy-artists-summary]')) {
    e.stopPropagation();
    copyTextToClipboard(buildArtistsSummaryBriefingText(state.year, state.month)).then((ok) => {
      showToast(ok ? `${state.month}월 아티스트별 활동 요약이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  const copyArtistBtn = e.target.closest('[data-copy-artist-briefing]');
  if (copyArtistBtn) {
    e.stopPropagation();
    const code = copyArtistBtn.dataset.copyArtistBriefing;
    const ym = ymKey(state.year, state.month);
    const artistItems = getVisibleSchedules()
      .filter((s) => (s.date || '').startsWith(ym) && s.artist === code)
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    copyTextToClipboard(buildArtistSchedulesBriefingText(code, artistItems, state.year, state.month)).then((ok) => {
      showToast(ok ? `${getArtistDisplayName(code)} ${state.month}월 스케줄이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  const copyBriefBtn = e.target.closest('[data-copy-briefing]');
  if (copyBriefBtn) {
    e.stopPropagation();
    const ds = copyBriefBtn.dataset.copyBriefing;
    copyTextToClipboard(buildDailyBriefingText(ds)).then((ok) => {
      showToast(ok ? `${formatShortDateLabel(ds)} 브리핑이 복사되었습니다.` : '복사에 실패했습니다.', ok ? 'default' : 'warn');
    });
    return;
  }

  if (e.target.closest('[data-toggle-my-changes]')) {
    hideDeptTooltip();
    appRuntime.myChangesExpanded = !appRuntime.myChangesExpanded;
    renderMyChangesBannerInto($('myChangesBannerSchedules'));
    renderMyChangesBannerInto($('myChangesBannerTab'));
    return;
  }

  if (e.target.closest('[data-mark-all-seen]')) {
    markAllMyChangesSeen();
    return;
  }

  const weekJumpBtn = e.target.closest('[data-week-jump]');
  if (weekJumpBtn) {
    const targetDs = weekJumpBtn.dataset.weekJump;
    const mainEl = getMainScrollEl();
    const col = $(`weekCol-${targetDs}`);
    const stripEl = $('weekMobileStrip');
    stripEl?.querySelectorAll('.week-strip-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.weekJump === targetDs);
    });
    if (col && mainEl && window.innerWidth <= 960) {
      const stickyBar = $('schedStickyBar');
      const isStickyHidden = Boolean($('appScreen')?.classList.contains('mobile-sticky-hidden'));
      const stickyH = stickyBar && !isStickyHidden ? Math.round(stickyBar.getBoundingClientRect().height) : 0;
      const stripH = stripEl ? Math.round(stripEl.getBoundingClientRect().height) : 0;
      const mainTop = mainEl.getBoundingClientRect().top;
      const cTop = col.getBoundingClientRect().top;
      const top = Math.max(0, mainEl.scrollTop + (cTop - mainTop) - stickyH - stripH - 4);
      suppressMobileStickyAutoToggle(520);
      try { mainEl.scrollTo({ top, behavior: 'smooth' }); } catch (_) { mainEl.scrollTop = top; }
    } else if (col) {
      col.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    return;
  }

  const modalOtherNoneBtn = e.target.closest('[data-modal-other-depts-none]');
  if (modalOtherNoneBtn) {
    const user = getEffectiveUser();
    if (!canMarkOtherDeptsNone(user)) return;
    const otherDepts = DEPT_TASKS.filter((d) => d.key !== 'management');

    // [v78] 수동으로 배정된 타 부서 업무는 절대 건드리지 않고, 빈 업무만 '없음' 처리 (해제 시에도 '없음'만 해제)
    let emptyTasks = [];
    let noneTasks = [];
    let preservedAssignedCount = 0;

    for (const dept of otherDepts) {
      for (const t of dept.tasks) {
        const cardKey = `${dept.key}_${t.key}`;
        const checkedCnt = document.querySelectorAll(`input[name="assign_${cardKey}"]:checked`).length;
        const otherOn = Boolean(document.querySelector(`[data-task-other-toggle="${cardKey}"]`)?.checked);
        const otherVal = String(document.querySelector(`[data-task-other-input="${cardKey}"]`)?.value || '').trim();
        const noneEl = document.querySelector(`[data-task-none="${cardKey}"]`);
        if ((checkedCnt > 0 || (otherOn && otherVal.length > 0)) && !noneEl?.checked) {
          preservedAssignedCount++;
        } else if (noneEl?.checked) {
          noneTasks.push(cardKey);
        } else {
          emptyTasks.push(cardKey);
        }
      }
    }

    if (emptyTasks.length > 0) {
      for (const cardKey of emptyTasks) {
        const noneEl = document.querySelector(`[data-task-none="${cardKey}"]`);
        if (noneEl) noneEl.checked = true;
      }
      modalOtherNoneBtn.dataset.otherNoneTouched = '1';
      syncModalDeptTabAndOtherBtn();
      const preserveMsg = preservedAssignedCount > 0
        ? `수동 배정된 타 부서 ${preservedAssignedCount}개 업무를 유지하고 나머지 ${emptyTasks.length}개만 없음 처리했습니다.`
        : '타 부서(크리에이티브·마케팅·A&R) 배정 없음으로 설정했습니다. 저장을 눌러 반영하세요.';
      showToast(preserveMsg);
    } else if (noneTasks.length > 0) {
      for (const cardKey of noneTasks) {
        const noneEl = document.querySelector(`[data-task-none="${cardKey}"]`);
        if (noneEl) noneEl.checked = false;
      }
      modalOtherNoneBtn.dataset.otherNoneTouched = '1';
      syncModalDeptTabAndOtherBtn();
      showToast('타 부서 배정 없음 설정을 해제했습니다. 저장을 눌러 반영하세요.');
    } else {
      showToast('타 부서 모든 업무에 담당자가 수동 배정 완료되어 있습니다.');
    }
    return;
  }

  const qaOtherNoneBtn = e.target.closest('[data-qa-other-depts-none]');
  if (qaOtherNoneBtn) {
    const user = getEffectiveUser();
    if (!canMarkOtherDeptsNone(user)) return;
    const schId = qaOtherNoneBtn.dataset.qaOtherDeptsNone;
    const targetSch = state.schedules.find((s) => s.id === schId);
    if (!targetSch) return;

    const otherDepts = DEPT_TASKS.filter((d) => d.key !== 'management');
    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneScheduleAssignments(targetSch);
    let markedCount = 0;
    let preservedCount = 0;

    for (const dept of otherDepts) {
      if (!nextAssignments[dept.key]) nextAssignments[dept.key] = {};
      for (const t of dept.tasks) {
        const curTd = nextAssignments[dept.key][t.key];
        const hasManualMember = Boolean(curTd && !curTd.none && ((Array.isArray(curTd.members) && curTd.members.length > 0) || Boolean(getTaskCustomText(curTd))));
        if (hasManualMember) {
          preservedCount++;
          continue;
        }
        if (!curTd?.none) markedCount++;
        nextAssignments[dept.key][t.key] = {
          none: true,
          members: [],
          ...(t.vehicle ? { vehicle: '' } : {}),
        };
      }
    }
    if (markedCount === 0) {
      showToast('이미 타 부서 배정이 완료되어 있습니다.');
      return;
    }
    const nextManagers = rebuildManagersFromAssignments(nextAssignments);
    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey: 'management',
      logKey: '__other_depts_none__',
      logPart: preservedCount > 0 ? '타 부서 미배정 항목 없음' : '타 부서(크리에이티브·마케팅·A&R) 일괄 없음',
      toastText: preservedCount > 0
        ? `수동 배정 ${preservedCount}건을 유지하고 나머지 타 부서 없음 처리 완료`
        : '타 부서 배정 일괄 없음 처리 완료',
      immediate: true,
    });
    return;
  }

  const qaAllNoneBtn = e.target.closest('[data-qa-all-none]');
  if (qaAllNoneBtn) {
    const schId = qaAllNoneBtn.dataset.qaAllNone;
    const deptKey = qaAllNoneBtn.dataset.qaDeptKey;
    if (!canAssignDepartment(getEffectiveUser(), deptKey)) return;
    const targetSch = state.schedules.find((s) => s.id === schId);
    const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
    if (!targetSch || !deptDef) return;

    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneScheduleAssignments(targetSch);
    if (!nextAssignments[deptKey]) nextAssignments[deptKey] = {};
    let preservedCount = 0;
    for (const t of deptDef.tasks) {
      const curTd = nextAssignments[deptKey][t.key];
      const hasManualMember = Boolean(curTd && !curTd.none && ((Array.isArray(curTd.members) && curTd.members.length > 0) || Boolean(getTaskCustomText(curTd))));
      if (hasManualMember) {
        preservedCount++;
        continue;
      }
      nextAssignments[deptKey][t.key] = {
        none: true,
        members: [],
        ...(t.vehicle ? { vehicle: '' } : {}),
      };
    }
    const nextManagers = rebuildManagersFromAssignments(nextAssignments);
    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey,
      logKey: `${deptKey}.__all__`,
      logPart: preservedCount > 0 ? `${deptDef.label} 미배정 항목 없음` : `${deptDef.label} 전체 없음`,
      toastText: preservedCount > 0
        ? `${deptDef.label} 배정 인원을 유지하고 나머지 없음 처리 완료`
        : `${deptDef.label} 전체 없음 처리 완료`,
      immediate: true,
    });
    return;
  }

  const pulseBtn = e.target.closest('[data-pulse-action]');
  if (pulseBtn) {
    const act = pulseBtn.dataset.pulseAction;
    if (act === 'today') {
      resetAllScheduleFilters();
      const todayStr = getTodayKstStr();
      const [y, m] = todayStr.split('-').map(Number);
      state.year = y;
      state.month = m;
      state.selectedDate = todayStr;
      state.listBaseDate = todayStr;
      state.weekBaseDate = todayStr;
      if (!ensureSchedulesCoverMonth(y, m)) renderSchedulesTab();
      scrollMainToTop('smooth');
    } else if (act === 'unassigned') {
      state.filters.unassignedOnly = !state.filters.unassignedOnly;
      saveUserChipFilters();
      renderSchedulesTab();
    } else if (act === 'conflict') {
      state.filters.conflictOnly = !state.filters.conflictOnly;
      saveUserChipFilters();
      renderSchedulesTab();
    } else if (act === 'myonly') {
      state.filters.myOnly = !state.filters.myOnly;
      saveUserChipFilters();
      renderSchedulesTab();
    }
    return;
  }

  const appSwitch = e.target.closest('[data-app-switch]');
  if (appSwitch) {
    e.preventDefault();
    const targetPath = appSwitch.dataset.appSwitch || appSwitch.getAttribute('href');
    if (targetPath) {
      try {
        const dest = new URL(targetPath, window.location.origin).href;
        window.location.assign(dest);
      } catch (_) {
        window.location.assign(targetPath);
      }
    }
    return;
  }

  const impChip = e.target.closest('[data-impersonate]');
  if (impChip) {
    state.impersonateEmail = impChip.dataset.impersonate;
    if (!$('impersonateModal')?.classList.contains('hidden')) {
      closeModal('impersonateModal');
    }
    recomputeMyChanges();
    updateImpersonateOptions();
    if (typeof syncNotificationListenerForEffectiveUser === 'function') {
      syncNotificationListenerForEffectiveUser();
    }
    renderAppShell();
    renderActiveTab();
    return;
  }

  const mgrTeamBtn = e.target.closest('[data-mgr-team-filter]');
  if (mgrTeamBtn) {
    state.managerTeamFilter = mgrTeamBtn.dataset.mgrTeamFilter;
    renderManagersTab();
    return;
  }

  const staffTeamBtn = e.target.closest('[data-staff-team-filter]');
  if (staffTeamBtn) {
    state.staffTeamFilter = staffTeamBtn.dataset.staffTeamFilter;
    renderSettingsTab();
    return;
  }

  const applyModalVehicleSelection = (cardKey, nextVal) => {
    const vWrap = document.querySelector(`[data-task-vehicle-wrap="${cardKey}"]`);
    if (!vWrap) return;
    const hiddenInp = vWrap.querySelector('[data-task-vehicle]');
    const oldTrg = vWrap.querySelector('[data-veh-picker-open]');
    if (hiddenInp) hiddenInp.value = nextVal || '';
    const wrapInner = vWrap.querySelector('[data-veh-trigger-wrap]');
    if (wrapInner) {
      wrapInner.outerHTML = buildVehicleTriggerHtml({
        mode: 'modal',
        schId: oldTrg?.dataset.vehSchId || $('schId')?.value || '',
        deptKey: oldTrg?.dataset.vehDept || cardKey.split('_')[0],
        taskKey: oldTrg?.dataset.vehTask || cardKey.split('_')[1],
        dateStr: $('schDate')?.value || oldTrg?.dataset.vehDate || getTodayKstStr(),
        curVehicle: nextVal || '',
        disabled: Boolean(oldTrg?.disabled),
      });
    }
    syncModalDeptTabAndOtherBtn();
  };

  const applyQuickAssignVehicleSelection = (schId, deptKey, taskKey, vehicleVal) => {
    if (!canAssignDepartment(getEffectiveUser(), deptKey)) return;
    const targetSch = state.schedules.find((s) => s.id === schId);
    if (!targetSch) return;

    const prevSnapshot = cloneObj(targetSch);
    const nextAssignments = cloneObj(targetSch.assignments || {});
    if (!nextAssignments[deptKey]) nextAssignments[deptKey] = {};
    if (!targetSch.assignments && Array.isArray(targetSch.managers) && targetSch.managers.length > 0) {
      if (!nextAssignments.management) nextAssignments.management = {};
      nextAssignments.management.field = { none: false, members: [...targetSch.managers], vehicle: '' };
    }
    const curTd = nextAssignments[deptKey][taskKey] || { none: false, members: [], vehicle: '' };
    nextAssignments[deptKey][taskKey] = { ...curTd, vehicle: vehicleVal || '' };
    const nextManagers = Array.isArray(targetSch.managers) ? [...targetSch.managers] : [];

    queueCoalescedQaWrite({
      prevItem: prevSnapshot,
      nextManagers,
      nextAssignments,
      deptKey,
      logKey: `${deptKey}.${taskKey}.vehicle`,
      logPart: `차량: ${vehicleVal || '해제'}`,
      toastText: vehicleVal ? `차량 ${vehicleVal} 배정됨` : '차량 배정 해제됨',
    });
  };

  if (e.target.closest('[data-veh-picker-close]')) {
    e.stopPropagation();
    closeVehiclePicker();
    return;
  }

  const vehPickBtn = e.target.closest('[data-veh-pick-plate]');
  if (vehPickBtn) {
    e.stopPropagation();
    const plate = vehPickBtn.dataset.vehPickPlate || '';
    const ctx = getActiveVehiclePickerCtx();
    closeVehiclePicker();
    if (ctx) {
      if (ctx.mode === 'modal') {
        applyModalVehicleSelection(ctx.cardKey, plate);
      } else if (ctx.mode === 'qa') {
        applyQuickAssignVehicleSelection(ctx.schId, ctx.deptKey, ctx.taskKey, plate);
      }
    }
    return;
  }

  const vehClearBtn = e.target.closest('[data-veh-clear]');
  if (vehClearBtn) {
    e.stopPropagation();
    closeVehiclePicker();
    const mode = vehClearBtn.dataset.vehClear || 'modal';
    if (mode === 'modal') {
      applyModalVehicleSelection(vehClearBtn.dataset.vehKey || '', '');
    } else if (mode === 'qa') {
      applyQuickAssignVehicleSelection(
        vehClearBtn.dataset.vehSchId || '',
        vehClearBtn.dataset.vehDept || '',
        vehClearBtn.dataset.vehTask || '',
        ''
      );
    }
    return;
  }

  const vehOpenBtn = e.target.closest('[data-veh-picker-open]');
  if (vehOpenBtn && !vehOpenBtn.disabled) {
    e.stopPropagation();
    hideDeptTooltip();
    openVehiclePicker(vehOpenBtn);
    return;
  }

  const deptTabBtn = e.target.closest('[data-dept-tab]');
  if (deptTabBtn) {
    const key = deptTabBtn.dataset.deptTab;
    document.querySelectorAll('[data-dept-tab]').forEach((b) => b.classList.toggle('active', b.dataset.deptTab === key));
    document.querySelectorAll('[data-dept-panel]').forEach((p) => p.classList.toggle('hidden', p.dataset.deptPanel !== key));
    const toggleAllBtn = document.querySelector('[data-modal-toggle-all-tasks]');
    const activePanel = document.querySelector(`[data-dept-panel="${key}"]`);
    if (toggleAllBtn && activePanel) {
      const anyCollapsed = activePanel.querySelector('.task-card.is-mobile-collapsed') !== null;
      toggleAllBtn.dataset.modalToggleAllTasks = anyCollapsed ? 'expand' : 'collapse';
      toggleAllBtn.textContent = anyCollapsed ? '모두 펼치기 ▾' : '모두 접기 ▴';
    }
    return;
  }

  const editStaff = e.target.closest('[data-edit-staff]');
  if (editStaff) {
    openStaffModal(editStaff.dataset.editStaff);
  }
});

document.addEventListener('change', async (e) => {
  if (e.target?.matches?.(MOBILE_SELECT_SELECTOR)) {
    syncMobileSelectTrigger(e.target);
  }
  const resetVehicleUI = (vWrap) => {
    if (!vWrap) return;
    const vInp = vWrap.querySelector('[data-task-vehicle]');
    const oldTrg = vWrap.querySelector('[data-veh-picker-open]');
    if (vInp) vInp.value = '';
    const cardKey = vWrap.dataset.taskVehicleWrap || oldTrg?.dataset.vehKey || '';
    const wrapInner = vWrap.querySelector('[data-veh-trigger-wrap]');
    if (wrapInner) {
      wrapInner.outerHTML = buildVehicleTriggerHtml({
        mode: 'modal',
        schId: oldTrg?.dataset.vehSchId || $('schId')?.value || '',
        deptKey: oldTrg?.dataset.vehDept || cardKey.split('_')[0],
        taskKey: oldTrg?.dataset.vehTask || cardKey.split('_')[1],
        dateStr: $('schDate')?.value || oldTrg?.dataset.vehDate || getTodayKstStr(),
        curVehicle: '',
        disabled: Boolean(oldTrg?.disabled),
      });
    }
  };

  const noneChk = e.target.closest('[data-task-none]');
  if (noneChk) {
    const cardKey = noneChk.dataset.taskNone;
    const card = document.querySelector(`[data-task-card="${cardKey}"]`);
    if (card && noneChk.checked) {
      card.querySelectorAll(`input[data-task-member="${cardKey}"]`).forEach((inp) => {
        inp.checked = false;
      });
      const otherTgl = card.querySelector(`[data-task-other-toggle="${cardKey}"]`);
      if (otherTgl) otherTgl.checked = false;
      const otherWrap = card.querySelector(`[data-task-other-wrap="${cardKey}"]`);
      if (otherWrap) otherWrap.classList.add('hidden');
      const otherInp = card.querySelector(`[data-task-other-input="${cardKey}"]`);
      if (otherInp) otherInp.value = '';
      const vWrap = card.querySelector(`[data-task-vehicle-wrap="${cardKey}"]`);
      if (vWrap) {
        vWrap.classList.add('hidden');
        resetVehicleUI(vWrap);
      }
    }
    syncModalDeptTabAndOtherBtn();
    return;
  }

  const otherToggleChk = e.target.closest('[data-task-other-toggle]');
  if (otherToggleChk) {
    const cardKey = otherToggleChk.dataset.taskOtherToggle;
    const card = document.querySelector(`[data-task-card="${cardKey}"]`);
    if (card) {
      const noneInput = card.querySelector(`[data-task-none="${cardKey}"]`);
      const otherWrap = card.querySelector(`[data-task-other-wrap="${cardKey}"]`);
      const otherInp = card.querySelector(`[data-task-other-input="${cardKey}"]`);
      const checkedVals = Array.from(
        card.querySelectorAll(`input[data-task-member="${cardKey}"]:checked`)
      ).map((el) => el.value);
      if (otherToggleChk.checked) {
        if (noneInput) noneInput.checked = false;
        otherWrap?.classList.remove('hidden');
        otherInp?.focus();
      } else {
        otherWrap?.classList.add('hidden');
        if (otherInp) otherInp.value = '';
      }
      const hasInternal = checkedVals.some((v) => !EXTERNAL_LABELS.has(v)) || otherToggleChk.checked;
      const vWrap = card.querySelector(`[data-task-vehicle-wrap="${cardKey}"]`);
      if (vWrap) {
        vWrap.classList.toggle('hidden', !hasInternal);
        if (!hasInternal) resetVehicleUI(vWrap);
      }
      syncModalDeptTabAndOtherBtn();
    }
    return;
  }

  const memberInp = e.target.closest('[data-task-member]');
  if (memberInp) {
    const cardKey = memberInp.dataset.taskMember;
    const card = document.querySelector(`[data-task-card="${cardKey}"]`);
    if (card) {
      const noneInput = card.querySelector(`[data-task-none="${cardKey}"]`);
      const checkedVals = Array.from(
        card.querySelectorAll(`input[data-task-member="${cardKey}"]:checked`)
      ).map((el) => el.value);
      const anyChecked = checkedVals.length > 0;
      const hasOtherOn = Boolean(card.querySelector(`[data-task-other-toggle="${cardKey}"]`)?.checked);
      const hasInternal = checkedVals.some((v) => !EXTERNAL_LABELS.has(v)) || hasOtherOn;
      if (anyChecked && noneInput) noneInput.checked = false;

      const vWrap = card.querySelector(`[data-task-vehicle-wrap="${cardKey}"]`);
      if (vWrap) {
        vWrap.classList.toggle('hidden', !hasInternal);
        if (!hasInternal) resetVehicleUI(vWrap);
      }
      syncModalDeptTabAndOtherBtn();
    }
    return;
  }

});

document.addEventListener('pointerover', (e) => {
  if (e.pointerType !== 'mouse') return;
  const changesBtn = e.target.closest('[data-toggle-my-changes]');
  if (changesBtn) {
    showMyChangesTooltip(changesBtn);
    return;
  }
  const busyEl = e.target.closest('[data-busy-tip]');
  if (busyEl) {
    showBusyTooltip(busyEl);
    return;
  }
  const chip = e.target.closest('[data-dept-tip]');
  if (chip) {
    showDeptTooltip(chip);
    return;
  }
  const confBadge = e.target.closest('[data-conflict-tip]');
  if (confBadge) {
    showConflictTooltip(confBadge);
    return;
  }
  const statusChip = e.target.closest('[data-status-tip]');
  if (statusChip) {
    showStatusTooltip(statusChip);
    return;
  }
  const calCell = e.target.closest('.cal-cell[data-select-date]');
  if (calCell && window.innerWidth > 960 && !document.body.classList.contains('modal-open')) {
    if (appRuntime.activeCalTipCell === calCell || appRuntime.pendingCalTipCell === calCell) return;
    const ds = calCell.dataset.selectDate;
    if ((state.calDayMap.get(ds) || []).length === 0) {
      hideDeptTooltip();
      return;
    }
    hideDeptTooltip();
    appRuntime.pendingCalTipCell = calCell;
    appRuntime.calTipTimer = setTimeout(() => {
      appRuntime.calTipTimer = null;
      appRuntime.pendingCalTipCell = null;
      if (isOverlayOpen('vehPickerLayer') || isOverlayOpen('placeAcMenu')) return;
      showCalDayTooltip(calCell);
    }, 160);
  }
});

document.addEventListener('pointerout', (e) => {
  if (e.pointerType !== 'mouse') return;
  const changesBtn = e.target.closest('[data-toggle-my-changes]');
  if (changesBtn) {
    const relChg = e.relatedTarget?.closest?.('[data-toggle-my-changes]');
    if (relChg !== changesBtn) hideDeptTooltip();
    return;
  }
  const busyEl = e.target.closest('[data-busy-tip]');
  if (busyEl) {
    const relBusy = e.relatedTarget?.closest?.('[data-busy-tip]');
    if (relBusy !== busyEl) hideDeptTooltip();
    return;
  }
  const chip = e.target.closest('[data-dept-tip]');
  if (chip) {
    const relChip = e.relatedTarget?.closest?.('[data-dept-tip]');
    if (relChip !== chip) hideDeptTooltip();
    return;
  }
  const confBadge = e.target.closest('[data-conflict-tip]');
  if (confBadge) {
    const relConf = e.relatedTarget?.closest?.('[data-conflict-tip]');
    if (relConf !== confBadge) hideDeptTooltip();
    return;
  }
  const statusChip = e.target.closest('[data-status-tip]');
  if (statusChip) {
    const relSt = e.relatedTarget?.closest?.('[data-status-tip]');
    if (relSt !== statusChip) hideDeptTooltip();
    return;
  }
  const calCell = e.target.closest('.cal-cell[data-select-date]');
  if (calCell) {
    const relCell = e.relatedTarget?.closest?.('.cal-cell[data-select-date]');
    if (relCell !== calCell) hideDeptTooltip();
  }
});

window.addEventListener('scroll', hideDeptTooltip, { passive: true, capture: true });
window.addEventListener('blur', hideDeptTooltip, { passive: true });
document.addEventListener('mouseleave', hideDeptTooltip, { passive: true });

const isOverlayOpen = (id) => {
  const el = $(id);
  return Boolean(el && !el.classList.contains('hidden'));
};

let swipeStartX = 0;
let swipeStartY = 0;
let swipeStartTime = 0;
let swipeIgnore = false;
let swipeHScrollerEl = null;
let swipeHStartLeft = 0;

const findSwipeActiveHScroller = (target) => {
  if (!target || typeof target.closest !== 'function') return null;
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 6) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return el;
    }
    el = el.parentElement;
  }
  return null;
};

document.addEventListener('touchstart', (e) => {
  if (window.innerWidth > 960 || e.touches.length !== 1) {
    swipeIgnore = true;
    swipeStartTime = 0;
    return;
  }
  if (document.body.classList.contains('modal-open') || $('appScreen').classList.contains('hidden') || isOverlayOpen('vehPickerLayer') || isOverlayOpen('placeAcMenu')) {
    swipeIgnore = true;
    swipeStartTime = 0;
    return;
  }
  const touchX = e.touches[0].clientX;
  const edgeGuard = 24;
  if (touchX <= edgeGuard || touchX >= window.innerWidth - edgeGuard) {
    swipeIgnore = true;
    swipeStartTime = 0;
    return;
  }
  if (e.target?.closest?.('.week-mobile-strip, input, select, textarea, .modal-backdrop')) {
    swipeIgnore = true;
    swipeStartTime = 0;
    return;
  }
  swipeHScrollerEl = findSwipeActiveHScroller(e.target);
  swipeHStartLeft = swipeHScrollerEl ? swipeHScrollerEl.scrollLeft : 0;
  swipeIgnore = false;
  swipeStartX = touchX;
  swipeStartY = e.touches[0].clientY;
  swipeStartTime = Date.now();
}, { passive: true });

document.addEventListener('touchcancel', () => {
  swipeIgnore = true;
  swipeStartTime = 0;
  swipeHScrollerEl = null;
}, { passive: true });

document.addEventListener('touchend', (e) => {
  if (swipeIgnore || !swipeStartTime || window.innerWidth > 960 || e.changedTouches.length !== 1) return;
  if (document.body.classList.contains('modal-open')) return;
  const dt = Date.now() - swipeStartTime;
  const dx = e.changedTouches[0].clientX - swipeStartX;
  const dy = e.changedTouches[0].clientY - swipeStartY;
  const scroller = swipeHScrollerEl;
  const startLeft = swipeHStartLeft;
  swipeStartTime = 0;
  swipeHScrollerEl = null;

  if (dt < 720 && Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.45) {
    // 가로 스크롤 영역은 실제 스크롤이 일어났으면 존중하고, 끝자락이면 자연스럽게 탭 전환
    if (scroller) {
      const maxLeft = Math.max(0, scroller.scrollWidth - scroller.clientWidth);
      const didScrollH = Math.abs(scroller.scrollLeft - startLeft) > 6;
      const atLeftEdge = startLeft <= 3 && scroller.scrollLeft <= 3;
      const atRightEdge = startLeft >= maxLeft - 3 && scroller.scrollLeft >= maxLeft - 3;
      if (didScrollH) return;
      if (dx < 0 && !atRightEdge) return;
      if (dx > 0 && !atLeftEdge) return;
    }
    const order = getVisibleTabOrder();
    if (order.length <= 1) return;
    const idx = order.indexOf(state.activeTab);
    if (idx === -1) return;
    if (dx < 0) {
      const nextIdx = (idx + 1) % order.length;
      switchTab(order[nextIdx], true, 'next');
    } else {
      const prevIdx = (idx - 1 + order.length) % order.length;
      switchTab(order[prevIdx], true, 'prev');
    }
  }
}, { passive: true });

// 모바일 뒤로가기 모션(popstate) 시 열려 있는 모달 닫기 및 이전 탭 복귀
window.addEventListener('popstate', (e) => {
  if (appRuntime.ignoringPopstateCount > 0) {
    appRuntime.ignoringPopstateCount--;
    return;
  }
  if (isOverlayOpen('placeAcMenu')) {
    closePlaceAutocomplete();
    return;
  }
  if (isOverlayOpen('vehPickerLayer')) {
    closeVehiclePicker();
    return;
  }
  const topModal = getTopOpenModal();
  if (topModal) {
    closeModal(topModal.id, true);
    return;
  }
  if (state.activeTab === 'artists' && state.selectedArtistSummary) {
    state.selectedArtistSummary = '';
    renderArtistsTab();
    requestAnimationFrame(updateStickyOffsets);
    return;
  }
  if (state.activeTab === 'managers' && state.selectedManagerDetail) {
    state.selectedManagerDetail = '';
    renderManagersTab();
    requestAnimationFrame(updateStickyOffsets);
    return;
  }
  const st = e.state;
  if (st) {
    if (st.year) state.year = st.year;
    if (st.month) state.month = st.month;
    if (st.listBaseDate) state.listBaseDate = st.listBaseDate;
    if (st.weekBaseDate) state.weekBaseDate = st.weekBaseDate;
    if (st.selectedDate) state.selectedDate = st.selectedDate;
    if (st.viewMode) state.viewMode = st.viewMode;
    if (st.tab) state.activeTab = st.tab;

    renderAppShell();
    const targetDate =
      state.viewMode === 'list'
        ? state.listBaseDate
        : state.viewMode === 'week'
          ? state.weekBaseDate
          : `${state.year}-${pad2(state.month)}-01`;
    if (!ensureSchedulesCoverDate(targetDate)) {
      renderActiveTab();
    }
  }
});

// 데스크톱에서 시점 전환 바 마우스 휠 가로 스크롤 지원
$('impersonateChips')?.addEventListener('wheel', (e) => {
  if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
    e.currentTarget.scrollLeft += e.deltaY;
    e.preventDefault();
  }
}, { passive: false });

// 키보드 단축키: ESC 모달 닫기 · 캘린더 Enter/Space · PC 단축키(/, T, N, 1/2/3, V, ?)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (isOverlayOpen('placeAcMenu')) {
      closePlaceAutocomplete();
      return;
    }
    if (isOverlayOpen('vehPickerLayer')) {
      closeVehiclePicker();
      return;
    }
    const topModal = getTopOpenModal();
    if (topModal) {
      closeModal(topModal.id);
      return;
    }
    if (typeof floatingTip !== 'undefined' && !floatingTip.classList.contains('hidden')) {
      hideDeptTooltip();
      return;
    }
    if (state.activeTab === 'artists' && state.selectedArtistSummary) {
      state.selectedArtistSummary = '';
      if (history.state?.detailPanel === 'artist') {
        appRuntime.ignoringPopstateCount++;
        history.back();
      }
      renderArtistsTab();
      return;
    }
    if (state.activeTab === 'managers' && state.selectedManagerDetail) {
      state.selectedManagerDetail = '';
      if (history.state?.detailPanel === 'manager') {
        appRuntime.ignoringPopstateCount++;
        history.back();
      }
      renderManagersTab();
      return;
    }
    if (state.activeTab === 'annual' && state.annualSelectedArtist) {
      state.annualSelectedArtist = '';
      state.annualSelectedMonth = 0;
      renderAnnualTab();
      return;
    }
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    const bookableCar = e.target.closest?.('.vb-car-row.is-bookable');
    if (bookableCar && e.target === bookableCar) {
      e.preventDefault();
      openVehicleLoanModal('', bookableCar.dataset.vlPresetPlate || '', bookableCar.dataset.vlPresetDate || '');
      return;
    }
    const calCell = e.target.closest?.('[data-select-date]');
    if (calCell) {
      e.preventDefault();
      hideDeptTooltip();
      const ds = calCell.dataset.selectDate;
      state.selectedDate = ds;
      renderSchedulesTab();
      if (window.innerWidth <= 960) {
        openCalDayModal(ds);
      }
      return;
    }
  }

  if (window.innerWidth <= 960 || e.ctrlKey || e.metaKey || e.altKey) return;
  if ($('appScreen').classList.contains('hidden')) return;
  const tag = (e.target?.tagName || '').toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable) return;

  if (e.key === '?') {
    e.preventDefault();
    if (!$('shortcutModal').classList.contains('hidden')) closeModal('shortcutModal');
    else if (!getTopOpenModal()) openModal('shortcutModal');
    return;
  }

  if (getTopOpenModal()) return;
  const keyLow = e.key.toLowerCase();

  if (e.key === '/') {
    e.preventDefault();
    if (state.activeTab !== 'schedules') switchTab('schedules');
    $('filtersBox').classList.remove('hidden');
    setTimeout(() => $('filterSearch')?.focus(), 20);
  } else if (keyLow === 't') {
    e.preventDefault();
    if (state.activeTab === 'schedules') $('btnThisMonth')?.click();
    else if (state.activeTab === 'annual') {
      const curY = Number(getTodayKstStr().slice(0, 4));
      state.annualYear = curY;
      state.annualSelectedArtist = '';
      state.annualSelectedMonth = 0;
      subscribeAnnualRecordsForYear(curY);
      if (state.annualSource === 'schedule') ensureVbYearLoaded(curY);
      renderAnnualTab();
    } else {
      const todayStr = getTodayKstStr();
      const [y, m] = todayStr.split('-').map(Number);
      state.year = y;
      state.month = m;
      state.selectedDate = todayStr;
      state.weekBaseDate = todayStr;
      if (!ensureSchedulesCoverMonth(y, m)) renderActiveTab();
    }
  } else if (keyLow === 'n') {
    const user = getEffectiveUser();
    if (user?.canCreate) {
      e.preventDefault();
      openScheduleModal();
    }
  } else if (keyLow === 'v') {
    e.preventDefault();
    openVehicleBoardModal();
  } else if (keyLow === '1' && state.activeTab === 'schedules') {
    e.preventDefault();
    $('btnViewList')?.click();
  } else if (keyLow === '2' && state.activeTab === 'schedules') {
    e.preventDefault();
    $('btnViewWeek')?.click();
  } else if (keyLow === '3' && state.activeTab === 'schedules') {
    e.preventDefault();
    $('btnViewCal')?.click();
  }
});

// 페이지 진입 및 복귀 시 최신 버전 자동 감지 · 새로고침
checkForAppUpdate(true);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    checkForAppUpdate(false);
  } else if (document.visibilityState === 'hidden') {
    if (typeof flushAllCoalescedQaWrites === 'function') flushAllCoalescedQaWrites();
  if (typeof flushAllPendingQaPushes === 'function') flushAllPendingQaPushes();
  }
});

window.addEventListener('pagehide', () => {
  if (typeof flushAllCoalescedQaWrites === 'function') flushAllCoalescedQaWrites();
  if (typeof flushAllPendingQaPushes === 'function') flushAllPendingQaPushes();
});

window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    checkForAppUpdate(true);
  }
});

// 인증 상태 감지 (자동 로그인 유지)
onAuthStateChanged(auth, async (user) => {
  state.authUser = user;
  state.impersonateEmail = '';
  if (user) {
    history.replaceState(
      {
        tab: state.activeTab,
        viewMode: state.viewMode,
        year: state.year,
        month: state.month,
        listBaseDate: state.listBaseDate,
        weekBaseDate: state.weekBaseDate,
        selectedDate: state.selectedDate,
      },
      '',
      window.location.pathname
    );
    $('authScreen').classList.add('hidden');
    $('appScreen').classList.remove('hidden');
    document.body.classList.add('app-shell-active');
    if (typeof updateStickyOffsets === 'function') requestAnimationFrame(updateStickyOffsets);
    syncMobileSelectTriggers(document);
    startRealtimeListeners(user);
  } else {
    stopRealtimeListeners();
    document.body.classList.remove('app-shell-active');
    $('appScreen').classList.add('hidden');
    $('authScreen').classList.remove('hidden');
  }
});

// =========================================================
// [v51] 다크모드 테마 초기화 및 이벤트 바인딩
// =========================================================
applyThemeMode(getStoredThemeMode(), { persist: false, rerender: false });

const handleQuickThemeToggle = () => {
  const nextMode = isDarkThemeActive() ? 'light' : 'dark';
  applyThemeMode(nextMode, { persist: true, rerender: true });
  if (typeof showToast === 'function' && !$('appScreen')?.classList.contains('hidden')) {
    showToast(nextMode === 'dark' ? '다크 모드로 전환했습니다.' : '라이트 모드로 전환했습니다.');
  }
};

$('btnThemeToggle')?.addEventListener('click', handleQuickThemeToggle);

$('btnAuthThemeToggle')?.addEventListener('click', handleQuickThemeToggle);

document.querySelectorAll('[data-theme-mode-opt]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.themeModeOpt || 'system';
    applyThemeMode(mode, { persist: true, rerender: true });
    const labelMap = { system: '시스템 자동', light: '라이트', dark: '다크' };
    showToast(`화면 테마: ${labelMap[mode] || mode}`);
  });
});

try {
  const darkMql = window.matchMedia('(prefers-color-scheme: dark)');
  const onSystemThemeChange = () => {
    if (getStoredThemeMode() === 'system') {
      applyThemeMode('system', { persist: false, rerender: true });
    }
  };
  if (darkMql.addEventListener) darkMql.addEventListener('change', onSystemThemeChange);
  else if (darkMql.addListener) darkMql.addListener(onSystemThemeChange);
} catch (_) {}


// [v55] 인앱 알림함 이벤트 & 기존 SW 해제 실행
initNotifications();
initPlaceAutocomplete();
bindChecklistEvents();


// [v59] 모바일 시점 전환 팝업 열기 & 실시간 검색
$('btnMobileImpersonate')?.addEventListener('click', () => {
  const inp = $('impModalSearch');
  if (inp) inp.value = '';
  renderImpersonateModalBody('');
  openModal('impersonateModal');
});
$('impModalSearch')?.addEventListener('input', (e) => {
  renderImpersonateModalBody(e.target.value);
});

// [v67] 모바일 주간 뷰 단일 메인 스크롤(.main) 시 상단 고정 월~일 스트립 활성 날짜 자동 동기화
let weekScrollRaf = 0;
getMainScrollEl()?.addEventListener('scroll', () => {
  if (window.innerWidth > 960 || state.activeTab !== 'schedules' || state.viewMode !== 'week' || weekScrollRaf) return;
  weekScrollRaf = requestAnimationFrame(() => {
    weekScrollRaf = 0;
    const gridEl = $('weekBoardGrid');
    const stripEl = $('weekMobileStrip');
    if (!gridEl || !stripEl) return;
    const cols = Array.from(gridEl.querySelectorAll('.week-day-col[id^="weekCol-"]'));
    if (cols.length === 0) return;
    const anchorY = stripEl.getBoundingClientRect().bottom + 24;
    let activeId = cols[0].id;
    for (const c of cols) {
      if (c.getBoundingClientRect().top <= anchorY) activeId = c.id;
      else break;
    }
    const activeDs = activeId.replace('weekCol-', '');
    stripEl.querySelectorAll('.week-strip-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.weekJump === activeDs);
    });
  });
}, { passive: true });

// [v66] 모바일 바텀시트 최상단/백드롭 스와이프 닫기 (일정 0~2건 짧은 팝업도 가볍게 닫힘)
function bindBottomSheetPullClose(backdropId, scrollBodySelector) {
  const backdrop = $(backdropId);
  const sheet = backdrop?.querySelector('.modal');
  if (!backdrop || !sheet) return;

  let startX = 0;
  let startY = 0;
  let startTime = 0;
  let canDrag = false;
  let dragging = false;
  let currentDy = 0;
  let startedOnBackdrop = false;

  const resetSheetStyle = (animate = false) => {
    if (animate) {
      sheet.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)';
      sheet.style.transform = 'translate3d(0, 0, 0)';
      backdrop.style.backgroundColor = '';
      setTimeout(() => {
        sheet.style.transition = '';
        sheet.style.transform = '';
      }, 210);
    } else {
      sheet.style.transition = '';
      sheet.style.transform = '';
      backdrop.style.backgroundColor = '';
    }
  };

  const getScrollEl = () => {
    if (scrollBodySelector === ':self') return sheet;
    return scrollBodySelector ? sheet.querySelector(scrollBodySelector) : null;
  };

  const hasScrolledInnerAncestor = (target) => {
    let cur = target;
    while (cur && cur !== sheet && cur !== backdrop) {
      if (cur.scrollHeight > cur.clientHeight + 2 && cur.scrollTop > 1) {
        return true;
      }
      cur = cur.parentElement;
    }
    return false;
  };

  backdrop.addEventListener('touchstart', (e) => {
    if (window.innerWidth > 960 || e.touches.length !== 1) {
      canDrag = false;
      dragging = false;
      return;
    }
    if (e.target.closest('#placeAcMenu, #vehPickerLayer') || isOverlayOpen('vehPickerLayer') || isOverlayOpen('placeAcMenu')) {
      canDrag = false;
      dragging = false;
      return;
    }
    startedOnBackdrop = !e.target.closest('.modal');
    const touchedTextarea = Boolean(e.target.closest('textarea'));
    const scrollEl = getScrollEl();
    const touchedHandleOrHead = Boolean(e.target.closest('.sheet-handle, .modal-head'));
    const atVeryTop = (!scrollEl || scrollEl.scrollTop <= 1) && !hasScrolledInnerAncestor(e.target);
    canDrag = startedOnBackdrop || touchedHandleOrHead || (!touchedTextarea && atVeryTop);
    dragging = false;
    currentDy = 0;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    startTime = Date.now();
  }, { passive: true });

  backdrop.addEventListener('touchmove', (e) => {
    if (!canDrag || window.innerWidth > 960 || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;

    if (!dragging) {
      if (dy < -6) {
        canDrag = false;
        return;
      }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) {
        canDrag = false;
        return;
      }
      if (dy > 6 && dy > Math.abs(dx) * 1.1) {
        const scrollEl = getScrollEl();
        const touchedHandleOrHead = Boolean(e.target.closest('.sheet-handle, .modal-head'));
        if (!startedOnBackdrop && !touchedHandleOrHead && ((scrollEl && scrollEl.scrollTop > 1) || hasScrolledInnerAncestor(e.target))) {
          canDrag = false;
          return;
        }
        dragging = true;
        backdropPointerDownId = '';
        sheet.style.transition = 'none';
      } else {
        return;
      }
    }

    if (e.cancelable) e.preventDefault();
    currentDy = Math.max(0, dy);
    sheet.style.transform = `translate3d(0, ${currentDy}px, 0)`;
    const sheetH = Math.max(180, sheet.offsetHeight || 260);
    const ratio = Math.min(currentDy / Math.max(220, sheetH), 0.78);
    const alpha = Math.max(0.1, 0.48 * (1 - ratio));
    backdrop.style.backgroundColor = `rgba(15, 23, 42, ${alpha.toFixed(3)})`;
  }, { passive: false });

  const finishDrag = () => {
    if (!dragging) {
      canDrag = false;
      return;
    }
    const elapsed = Date.now() - startTime;
    const dy = currentDy;
    const sheetH = Math.max(160, sheet.offsetHeight || 240);
    // 짧은 팝업(0~2건)은 시트 높이의 18%(최소 32px)만 내려도, 빠른 스와이프는 20px만 내려도 즉시 닫힘
    const closeThreshold = Math.min(64, Math.max(32, Math.round(sheetH * 0.18)));
    const quickFlick = dy >= 20 && elapsed < 300;
    dragging = false;
    canDrag = false;
    currentDy = 0;

    if (dy >= closeThreshold || quickFlick) {
      sheet.style.transition = 'transform 0.16s ease-out';
      sheet.style.transform = 'translate3d(0, 100%, 0)';
      backdrop.style.backgroundColor = 'rgba(15, 23, 42, 0)';
      setTimeout(() => {
        closeModal(backdropId);
      }, 155);
    } else {
      resetSheetStyle(true);
    }
  };

  backdrop.addEventListener('touchend', finishDrag, { passive: true });
  backdrop.addEventListener('touchcancel', () => {
    if (dragging) {
      dragging = false;
      canDrag = false;
      currentDy = 0;
      resetSheetStyle(true);
    }
  }, { passive: true });
}

bindBottomSheetPullClose('calDayModal', '.cal-day-sheet-body');
bindBottomSheetPullClose('impersonateModal', '.imp-modal-body');
bindBottomSheetPullClose('notifModal', '.notif-list');
bindBottomSheetPullClose('selectSheetModal', '.select-sheet-body');
bindBottomSheetPullClose('logModal', '.log-list');
bindBottomSheetPullClose('releaseNotesModal', '.rn-list');
bindBottomSheetPullClose('scheduleModal', ':self');
bindBottomSheetPullClose('vehicleBoardModal', ':self');
bindBottomSheetPullClose('vehicleLoanModal', ':self');
bindBottomSheetPullClose('staffModal', ':self');
bindBottomSheetPullClose('myAccountModal', ':self');
bindBottomSheetPullClose('shortcutModal', ':self');
bindBottomSheetPullClose('bulkStaffModal', ':self');
bindBottomSheetPullClose('annualImportModal', ':self');
bindBottomSheetPullClose('mngTimeModal', ':self');
bindBottomSheetPullClose('checklistModal', ':self');
bindBottomSheetPullClose('checklistImgPreviewModal', ':self');
bindBottomSheetPullClose('gearWikiEditModal', ':self');

// [v66] 모바일 주간 스트립 좌우 스와이프로 이전 주 / 다음 주 이동
(() => {
  const stripEl = $('weekMobileStrip');
  if (!stripEl) return;
  let sx = 0;
  let sy = 0;
  let st = 0;
  stripEl.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1) return;
    sx = e.touches[0].clientX;
    sy = e.touches[0].clientY;
    st = Date.now();
  }, { passive: true });
  stripEl.addEventListener('touchcancel', () => { st = 0; }, { passive: true });
  stripEl.addEventListener('touchend', (e) => {
    if (!st || e.changedTouches.length !== 1) return;
    const dt = Date.now() - st;
    const dx = e.changedTouches[0].clientX - sx;
    const dy = e.changedTouches[0].clientY - sy;
    st = 0;
    if (dt < 550 && Math.abs(dx) >= 42 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      handleWeekShift(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
})();

// [v66] 모바일 스크롤 중 일정 추가 FAB 자동 페이드 (뒤쪽 일정 가림 최소화)
(() => {
  let fabFadeTimer = 0;
  const triggerFabScrollDim = () => {
    if (window.innerWidth > 960) return;
    const fab = $('fabAdd');
    if (!fab || fab.classList.contains('hidden')) return;
    fab.classList.add('is-scrolling');
    if (fabFadeTimer) clearTimeout(fabFadeTimer);
    fabFadeTimer = setTimeout(() => {
      fabFadeTimer = 0;
      fab.classList.remove('is-scrolling');
    }, 550);
  };
  getMainScrollEl()?.addEventListener('scroll', triggerFabScrollDim, { passive: true });
  $('weekBoardGrid')?.addEventListener('scroll', triggerFabScrollDim, { passive: true });
})();

document.addEventListener('input', (e) => {
  const otherInp = e.target?.closest?.('[data-task-other-input]');
  if (otherInp) {
    syncModalDeptTabAndOtherBtn();
  }
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter') return;
  const qaOtherInp = e.target?.closest?.('[data-qa-other-input]');
  if (qaOtherInp) {
    e.preventDefault();
    const row = qaOtherInp.closest('[data-qa-other-row]');
    row?.querySelector('[data-qa-other-save]')?.click();
  }
});
