// MPMG MUSIC Schedule v55 — views-schedule.js

import {
  $,
  COPY_ICON_SVG,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  SHORT_ROLE_LABELS,
  TEAM_META,
  appRuntime,
  state,
} from './firebase-state.js?v=102';
import {
  changeBadgeHtml,
  buildConflictBadgeHtml,
  computeConflicts,
  dateBadgeHtml,
  ddayPillHtml,
  esc,
  formatDisplayTitle,
  formatShortDateLabel,
  getMyChangedScheduleEntries,
  formatWeekRangeLabel,
  getAllArtists,
  getArtistDisplayName,
  getArtistTheme,
  getAssignableStaff,
  getDdayDiff,
  getEffectiveUser,
  getRealStaffProfile,
  getMainScrollEl,
  getTodayKstStr,
  scrollMainToTop,
  getVisibleSchedules,
  getWeekDates,
  hasAnyAssignment,
  canAssignAllDepartments,
  canAssignSchedules,
  compareStaffByRoleAndName,
  getDeptAssignmentState,
  getOwnLeadDeptDef,
  getTaskCustomText,
  isAllDeptsMarkedNone,
  isScheduleUnassigned,
  isScheduleUnassignedForUser,
  isAdminRole,
  isAllDaySchedule,
  isAttendanceSchedule,
  isCancelledSchedule,
  isDesignerStaff,
  isInfoOnly,
  isLeadOrAbove,
  isMySchedule,
  isReferenceSchedule,
  memoIndicatorHtml,
  pad2,
  renderDateGroupBlock,
  renderDateGroupItemsHtml,
  renderGroupedDetailList,
  renderMyChangesBannerInto,
  shiftDateStr,
  showToast,
  syncAllMonthLabels,
  ymKey,
} from './utils.js?v=102';
import { ensureSchedulesCoverMonth, ensureSchedulesCoverRange } from './data-sync.js?v=102';
import { renderArtistsTab, renderManagersTab, renderQuickAssignTab, renderSettingsTab } from './views-manage.js?v=102';
import { renderAnnualTab } from './views-annual.js?v=102';
import { renderChecklistTab } from './checklist.js?v=102';
import { openModal, syncMobileSelectTriggers } from './modals.js?v=102';
import { updateNotifBadgeUI, updateReleaseBadgeUI } from './notifications.js?v=102';

export function updateImpersonateOptions() {
  const real = getRealStaffProfile();
  if (!real || !isAdminRole(real.role)) return;
  const box = $('impersonateChips');
  if (!box) return;

  const roleWeight = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };
  const deptOrder = ['management', 'creative', 'marketing', 'anr', 'none'];
  const candidates = state.staffList
    .filter((s) => s && s.active !== false && s.email && String(s.email || '').toLowerCase() !== String(real.email || '').toLowerCase() && (real.role === 'admin' || s.role !== 'admin'))
    .slice()
    .sort((a, b) => {
      const rw = (roleWeight[a.role] ?? 9) - (roleWeight[b.role] ?? 9);
      if (rw !== 0) return rw;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });

  const renderImpChip = (s) => {
    const tMeta = TEAM_META[s.team || 'none'];
    const dotHtml = tMeta ? `<span class="chip-team-dot ${tMeta.cls}"></span>` : '';
    const roleLabel = SHORT_ROLE_LABELS[s.role] || s.role;
    const tip = tMeta ? `${tMeta.label} · ${s.name} (${roleLabel})` : `${s.name} (${roleLabel})`;
    const isActive = state.impersonateEmail.toLowerCase() === String(s.email || '').toLowerCase();
    return `<button type="button" class="imp-chip ${isActive ? 'active' : ''}" data-impersonate="${esc(s.email)}" title="${esc(tip)}">${dotHtml}${esc(s.name)} · ${esc(roleLabel)}</button>`;
  };

  const pickedEmails = new Set();
  const parts = [
    `<button type="button" class="imp-chip ${!state.impersonateEmail ? 'active' : ''}" data-impersonate="">본인 · ${esc(SHORT_ROLE_LABELS[real.role] || '관리자')}</button>`,
  ];

  // 총괄 관리자: 부관리자 전체 우선 표시
  if (real.role === 'admin') {
    const subAdmins = candidates.filter((s) => s.role === 'subadmin');
    if (subAdmins.length > 0) {
      parts.push('<span class="imp-divider" aria-hidden="true"></span>');
      for (const sa of subAdmins) {
        pickedEmails.add(sa.email.toLowerCase());
        parts.push(renderImpChip(sa));
      }
    }
  }

  // 모든 부서 전체 직원을 부서별 구분선 + 직급순(팀장 → 팀원 → 열람자)으로 전부 표시 (알림 수신 전수 확인 가능)
  for (const deptKey of deptOrder) {
    const deptMembers = candidates.filter(
      (s) => (s.team || 'none') === deptKey && !pickedEmails.has(String(s.email || '').toLowerCase())
    );
    if (deptMembers.length > 0) {
      parts.push('<span class="imp-divider" aria-hidden="true"></span>');
      for (const m of deptMembers) {
        pickedEmails.add(String(m.email || '').toLowerCase());
        parts.push(renderImpChip(m));
      }
    }
  }

  // 혹시 미분류 팀 소속 인원이 남아 있으면 뒤에 표시
  const leftovers = candidates.filter((s) => !pickedEmails.has(String(s.email || '').toLowerCase()));
  if (leftovers.length > 0) {
    parts.push('<span class="imp-divider" aria-hidden="true"></span>');
    for (const s of leftovers) parts.push(renderImpChip(s));
  }

  box.innerHTML = parts.join('');
  syncMobileImpersonateUI(real, candidates);
}

export function renderImpersonateModalBody(searchText = '') {
  const real = getRealStaffProfile();
  const body = $('impersonateModalBody');
  if (!real || !isAdminRole(real.role) || !body) return;

  const q = String(searchText || '').trim().toLowerCase();
  const roleWeight = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };
  const deptOrder = [
    { key: 'subadmin', label: '부관리자' },
    { key: 'management', label: '매니지먼트' },
    { key: 'creative', label: '크리에이티브' },
    { key: 'marketing', label: '마케팅' },
    { key: 'anr', label: 'A&R' },
    { key: 'none', label: 'MPMG MUSIC' },
  ];

  const candidates = state.staffList
    .filter((s) => s && s.active !== false && s.email && String(s.email || '').toLowerCase() !== String(real.email || '').toLowerCase() && (real.role === 'admin' || s.role !== 'admin'))
    .filter((s) => !q || `${s.name || ''} ${s.email || ''} ${TEAM_META[s.team || 'none']?.label || ''}`.toLowerCase().includes(q))
    .slice()
    .sort((a, b) => {
      const rw = (roleWeight[a.role] ?? 9) - (roleWeight[b.role] ?? 9);
      if (rw !== 0) return rw;
      return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
    });

  const activeEmail = state.impersonateEmail.toLowerCase();
  const used = new Set();
  const groupsHtml = [];

  for (const grp of deptOrder) {
    let list = [];
    if (grp.key === 'subadmin') {
      if (real.role !== 'admin') continue;
      list = candidates.filter((s) => s.role === 'subadmin');
    } else {
      list = candidates.filter((s) => !used.has(String(s.email || '').toLowerCase()) && (s.team || 'none') === grp.key);
    }
    if (list.length === 0) continue;
    list.forEach((s) => used.add(String(s.email || '').toLowerCase()));
    const tMeta = TEAM_META[grp.key];
    const dot = tMeta ? `<span class="chip-team-dot ${tMeta.cls}"></span>` : '';
    groupsHtml.push(`
      <div class="imp-modal-group">
        <div class="imp-modal-group-head">${dot}<span>${esc(grp.label)}</span><span class="imp-modal-cnt">${list.length}</span></div>
        <div class="imp-modal-grid">
          ${list.map((s) => {
            const rLbl = SHORT_ROLE_LABELS[s.role] || s.role;
            const em = String(s.email || '').toLowerCase();
            return `<button type="button" class="imp-modal-item ${activeEmail === em ? 'active' : ''}" data-impersonate="${esc(s.email)}"><span>${esc(s.name)}</span><small>${esc(rLbl)}</small></button>`;
          }).join('')}
        </div>
      </div>
    `);
  }

  $('btnResetImpersonate')?.classList.toggle('btn-primary', !activeEmail);
  body.innerHTML = groupsHtml.length > 0
    ? groupsHtml.join('')
    : '<div class="grouped-empty-state">검색 결과가 없습니다.</div>';
}

function syncMobileImpersonateUI(real, candidates) {
  const mBtn = $('btnMobileImpersonate');
  if (mBtn) {
    const canImp = Boolean(real && isAdminRole(real.role));
    mBtn.classList.toggle('hidden', !canImp);
    if (canImp) {
      const target = state.impersonateEmail
        ? candidates.find((s) => String(s.email || '').toLowerCase() === state.impersonateEmail.toLowerCase())
        : null;
      mBtn.classList.toggle('is-active', Boolean(target));
      mBtn.textContent = target ? `시점·${target.name}` : '시점';
    }
  }
  if (!$('impersonateModal')?.classList.contains('hidden')) {
    renderImpersonateModalBody($('impModalSearch')?.value || '');
  }
}

export function renderAppShell() {
  const user = getEffectiveUser();
  const real = getRealStaffProfile();
  if (!user || !real) return;

  const teamInfo = TEAM_META[user.team || 'none'] || null;
  const teamHtml = teamInfo ? `<span class="uc-team ${teamInfo.cls}">${esc(teamInfo.label)}</span>` : '';
  const roleBadgeHtml = isAdminRole(user.role)
    ? '<span class="uc-role-badge role-admin">ADMIN</span>'
    : user.role === 'lead' || user.role === 'manager'
      ? '<span class="uc-role-badge role-leader">LEADER</span>'
      : '';
  const chipEl = $('currentUserChip');
  chipEl.classList.toggle('has-team', Boolean(teamInfo));
  chipEl.classList.toggle('has-role', Boolean(roleBadgeHtml));
  chipEl.innerHTML = `${teamHtml}<span class="uc-name">${esc(user.name)}</span>${roleBadgeHtml}`;
  $('btnAddScheduleTop').classList.toggle('hidden', !user.canCreate);
  $('toolbarAddDivider')?.classList.toggle('hidden', !user.canCreate);
  $('fabAdd').classList.toggle(
    'hidden',
    !user.canCreate || (state.activeTab !== 'schedules' && state.activeTab !== 'myschedules')
  );
  $('btnActivityLog').classList.toggle('hidden', !(isAdminRole(user.role) || Boolean(user.canViewLogs)));
  const isRealAdmin = real.role === 'admin' && !state.impersonateEmail;
  const isEffectiveAdmin = user.role === 'admin';
  $('btnNotifications')?.classList.toggle('hidden', isEffectiveAdmin);
  $('btnReleaseNotes')?.classList.toggle('hidden', false);
  $('btnNewReleaseNote')?.classList.toggle('hidden', !isRealAdmin);
  if (!isRealAdmin) $('releaseNoteForm')?.classList.add('hidden');
  if (typeof updateNotifBadgeUI === 'function') updateNotifBadgeUI();
  if (typeof updateReleaseBadgeUI === 'function') updateReleaseBadgeUI();
  $('impersonateBar').classList.toggle('hidden', !isAdminRole(real.role));
  $('btnMobileImpersonate')?.classList.toggle('hidden', !isAdminRole(real.role));

  const isDesignerOnlyLead = isDesignerStaff(user) && !isAdminRole(user.role) && !user.canAssignAllDepts;
  const canAssign = canAssignSchedules(user);
  const canViewManagersTab = isAdminRole(user.role) || user.role === 'lead' || user.role === 'manager';
  const tabAllowed = {
    schedules: true,
    myschedules: user.role === 'member' || user.role === 'lead' || user.role === 'manager',
    managers: canViewManagersTab,
    quickassign: canAssign && !isDesignerOnlyLead,
    artists: user.role !== 'viewer' || Boolean(user.canStats),
    // [v58] 연간 활동 요약 개편 전까지 총괄 관리자(admin) 전용 — 개편 후 isLeadOrAbove(user.role) 복원 예정
    checklist: user.role === 'admin',
    annual: user.role === 'admin',
    settings: isAdminRole(user.role) || Boolean(user.canExport),
  };

  if (!tabAllowed[state.activeTab]) state.activeTab = 'schedules';

  const unreadCount = state.myChangesMap ? state.myChangesMap.size : 0;
  document.querySelectorAll('[data-tab]').forEach((btn) => {
    const tab = btn.dataset.tab;
    btn.classList.toggle('hidden', !tabAllowed[tab]);
    btn.classList.toggle('active', state.activeTab === tab);
    if (tab === 'myschedules') {
      const baseLabel = btn.classList.contains('m-tab') ? '내 일정' : '내 배정 일정';
      btn.innerHTML = unreadCount > 0
        ? `${baseLabel}<span class="tab-unread-dot">${unreadCount > 9 ? '9+' : unreadCount}</span>`
        : baseLabel;
    }
  });

  ['schedules', 'myschedules', 'managers', 'quickassign', 'artists', 'checklist', 'annual', 'settings'].forEach((t) => {
    $(`tab-${t}`).classList.toggle('hidden', state.activeTab !== t);
  });
  if (typeof updateStickyOffsets === 'function') updateStickyOffsets();
}

export function renderActiveTab() {
  if (!getEffectiveUser()) return;
  if (state.activeTab === 'schedules') {
    populateFilterOptions();
    renderSchedulesTab();
  } else if (state.activeTab === 'myschedules') {
    renderMySchedulesTab();
  } else if (state.activeTab === 'managers') {
    renderManagersTab();
  } else if (state.activeTab === 'quickassign') {
    renderQuickAssignTab();
  } else if (state.activeTab === 'artists') {
    renderArtistsTab();
  } else if (state.activeTab === 'checklist') {
    renderChecklistTab();
  } else if (state.activeTab === 'annual') {
    renderAnnualTab();
  } else if (state.activeTab === 'settings') {
    renderSettingsTab();
  }
}

export function getTeamSortedMembers(teamKey) {
  return getAssignableStaff()
    .filter((s) => (s.team || 'none') === teamKey)
    .sort(compareStaffByRoleAndName)
    .map((s) => s.name);
}

export function populateFilterOptions() {
  const artists = getAllArtists();

  $('filterArtist').innerHTML =
    '<option value="">전체 아티스트</option>' +
    artists.map((a) => `<option value="${esc(a)}" ${state.filters.artist === a ? 'selected' : ''}>${esc(getArtistDisplayName(a))}</option>`).join('');

  const teamDefs = [
    { key: 'management', label: '매니지먼트' },
    { key: 'creative', label: '크리에이티브' },
    { key: 'marketing', label: '마케팅' },
    { key: 'anr', label: 'A&R' },
    { key: 'none', label: 'MPMG MUSIC' },
  ];

  let mgrHtml = '<option value="">전체 담당자</option>';
  mgrHtml +=
    '<optgroup label="팀별 필터">' +
    teamDefs
      .map((t) => {
        const val = `__team__:${t.key}`;
        return `<option value="${val}" ${state.filters.manager === val ? 'selected' : ''}>${esc(t.label)} 팀 전체</option>`;
      })
      .join('') +
    '</optgroup>';

  for (const t of teamDefs) {
    const names = getTeamSortedMembers(t.key);
    if (names.length === 0) continue;
    mgrHtml +=
      `<optgroup label="${esc(t.label)}">` +
      names
        .map((m) => `<option value="${esc(m)}" ${state.filters.manager === m ? 'selected' : ''}>${esc(m)}</option>`)
        .join('') +
      '</optgroup>';
  }
  $('filterManager').innerHTML = mgrHtml;
  syncMobileSelectTriggers($('filtersBox'));
}

export function renderSchedulesTab() {
  const isList = state.viewMode === 'list';
  const isWeek = state.viewMode === 'week';
  const weekDates = isWeek ? getWeekDates(state.weekBaseDate) : [];
  const activeYm = isList
    ? state.listBaseDate.slice(0, 7)
    : isWeek
      ? state.weekBaseDate.slice(0, 7)
      : ymKey(state.year, state.month);

  $('btnPrevMonthJump').classList.toggle('hidden', !isList);
  $('btnNextMonthJump').classList.toggle('hidden', !isList);

  if (isList) {
    const d = new Date(`${state.listBaseDate}T00:00:00+09:00`);
    const dow = ['일', '월', '화', '수', '목', '금', '토'][d.getDay()];
    const mm = pad2(d.getMonth() + 1);
    const dd = pad2(d.getDate());
    $('monthLabel').textContent = `${mm}.${dd} (${dow}) ~`;
  } else if (isWeek) {
    $('monthLabel').textContent = formatWeekRangeLabel(weekDates[0], weekDates[6]);
  } else {
    $('monthLabel').textContent = `${state.year}년 ${state.month}월`;
  }
  $('btnPrevMonth').textContent = '‹';
  $('btnNextMonth').textContent = '›';

  const visible = getVisibleSchedules();
  const periodItems = isWeek
    ? visible.filter((s) => s.date >= weekDates[0] && s.date <= weekDates[6])
    : visible.filter((s) => (s.date || '').startsWith(activeYm));
  const monthItems = periodItems;
  const conflicts = computeConflicts(periodItems);

  const searchLower = state.filters.search.toLowerCase();
  const activeDetailCount =
    (state.filters.artist ? 1 : 0) +
    (state.filters.manager ? 1 : 0) +
    (state.filters.search ? 1 : 0);
  $('btnToggleFilters').textContent =
    activeDetailCount > 0 ? `필터 (${activeDetailCount})` : '필터';
  $('btnToggleFilters').classList.toggle('btn-primary', activeDetailCount > 0);

  const curUserForFilter = getEffectiveUser();
  const passesCategoryToggles = (s) => {
    const explicitArtistMatch = Boolean(state.filters.artist && s.artist === state.filters.artist);
    if (state.filters.hideCancelled && isCancelledSchedule(s)) return false;
    if (!explicitArtistMatch && state.filters.hideAttendance && isAttendanceSchedule(s)) return false;
    if (!explicitArtistMatch && state.filters.hideInfoOnly && isReferenceSchedule(s)) return false;
    return true;
  };

  const filterTeamKey = state.filters.manager && state.filters.manager.startsWith('__team__:')
    ? state.filters.manager.slice(9)
    : '';
  const filterTeamNamesSet = filterTeamKey ? new Set(getTeamSortedMembers(filterTeamKey)) : null;

  const baseFiltered = monthItems
    .filter((s) => {
      if (!passesCategoryToggles(s)) return false;
      if (state.filters.myOnly && curUserForFilter?.name) {
        const isMine = isMySchedule(s, curUserForFilter);
        if (!isMine) return false;
      }
      if (state.filters.unassignedOnly) {
        if (!isScheduleUnassignedForUser(s, curUserForFilter)) return false;
      }
      if (state.filters.conflictOnly && !conflicts.has(s.id)) return false;
      if (state.filters.artist && s.artist !== state.filters.artist) return false;
      if (state.filters.manager) {
        if (filterTeamKey) {
          const deptData = s.assignments?.[filterTeamKey];
          const hasDeptAssign = Boolean(
            deptData &&
            Object.values(deptData).some((td) => td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td))))
          );
          const hasTeamMgr = (s.managers || []).some((m) => filterTeamNamesSet.has(m));
          const isTeamPrivate = s.visibility === 'private' && s.createdByTeam === filterTeamKey;
          if (!hasDeptAssign && !hasTeamMgr && !isTeamPrivate) return false;
        } else if (!(s.managers || []).includes(state.filters.manager) && !(s.visibility === 'private' && s.createdByName === state.filters.manager)) {
          return false;
        }
      }
      if (searchLower) {
        const hay = `${s.title} ${formatDisplayTitle(s)} ${s.location} ${s.memo} ${s.artist} ${getArtistDisplayName(s.artist)} ${(s.managers || []).join(' ')}`.toLowerCase();
        if (!hay.includes(searchLower)) return false;
      }
      return true;
    })
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const filtered = state.viewMode === 'list'
    ? baseFiltered.filter((s) => s.date >= state.listBaseDate)
    : baseFiltered;
  const pastItems = (state.viewMode === 'list' && Boolean(state.filters.artist || state.filters.myOnly || state.filters.manager))
    ? baseFiltered.filter((s) => s.date < state.listBaseDate)
    : [];

  const curUser = getEffectiveUser();
  const isDesignerOnlyLead = isDesignerStaff(curUser) && !isAdminRole(curUser?.role) && !curUser?.canAssignAllDepts;
  const canSeeAdminChips = isAdminRole(curUser?.role) || canAssignSchedules(curUser);
  const showUnassignedUI = canSeeAdminChips && !isDesignerOnlyLead;
  const isViewer = curUser?.role === 'viewer';
  const isSuperAdmin = curUser?.role === 'admin';
  const hideMyFilter = isViewer || isSuperAdmin;
  if (hideMyFilter && state.filters.myOnly) {
    state.filters.myOnly = false;
  }
  if (!showUnassignedUI && state.filters.unassignedOnly) {
    state.filters.unassignedOnly = false;
  }

  // 관리자·팀장용 운영 펄스 스트립 렌더링 (목록 뷰는 기준일 이후 예정 일정 기준으로 집계)
  const pulseEl = $('adminPulseBar');
  if (pulseEl) {
    if (canSeeAdminChips) {
      const todayStr = getTodayKstStr();
      const activePeriodItems = monthItems.filter((s) => !isCancelledSchedule(s));
      const isCurrentMonthScope = activeYm === todayStr.slice(0, 7);
      const pulseCutoffDate = isList ? state.listBaseDate : (isCurrentMonthScope ? todayStr : '');
      const pulseScopeItems = pulseCutoffDate
        ? activePeriodItems.filter((s) => s.date >= pulseCutoffDate)
        : activePeriodItems;
      const todayCount = visible.filter((s) => s.date === todayStr && passesCategoryToggles(s)).length;
      const unassignedCount = pulseScopeItems.filter((s) => isScheduleUnassignedForUser(s, curUser)).length;
      const conflictCount = pulseScopeItems.filter((s) => conflicts.has(s.id)).length;
      const myFilterFn = (s) => isMySchedule(s, curUser);
      const myUpcomingCount = curUser?.name ? pulseScopeItems.filter(myFilterFn).length : 0;
      const myPastCount = isList && curUser?.name
        ? activePeriodItems.filter((s) => s.date < state.listBaseDate && myFilterFn(s)).length
        : 0;
      const myPulseLabel = '내 일정';
      const myPastHint = myPastCount > 0 ? ` title="이번 달 지난 내 일정 ${myPastCount}건 포함"` : '';

      pulseEl.classList.remove('hidden');
      pulseEl.innerHTML = `
        <button type="button" class="pulse-item" data-pulse-action="today"><span class="pulse-lbl">오늘 일정</span><span class="pulse-num">${todayCount}건</span></button>
        ${showUnassignedUI ? `<button type="button" class="pulse-item ${unassignedCount > 0 ? 'is-warn' : 'is-ok'} ${state.filters.unassignedOnly ? 'is-active' : ''}" data-pulse-action="unassigned"><span class="pulse-lbl">미배정</span><span class="pulse-num">${unassignedCount}건</span></button>` : ''}
        <button type="button" class="pulse-item ${conflictCount > 0 ? 'is-danger' : 'is-ok'} ${state.filters.conflictOnly ? 'is-active' : ''}" data-pulse-action="conflict"><span class="pulse-lbl">충돌</span><span class="pulse-num">${conflictCount}건</span></button>
        ${isSuperAdmin ? '' : `<button type="button" class="pulse-item ${state.filters.myOnly ? 'is-active' : ''}" data-pulse-action="myonly"${myPastHint}><span class="pulse-lbl">${myPulseLabel}</span><span class="pulse-num">${myUpcomingCount}건</span></button>`}
      `;
    } else {
      pulseEl.classList.add('hidden');
      pulseEl.innerHTML = '';
    }
  }

  // 관리자·팀장은 하단 펄스 바(건수 포함)가 미배정·충돌·내 일정 필터를 통합 제공하므로 상단 중복 칩 숨김
  $('chipMyOnly').classList.toggle('hidden', hideMyFilter || canSeeAdminChips);
  $('chipMyOnly').classList.toggle('active', state.filters.myOnly);
  $('chipUnassigned').classList.toggle('hidden', true);
  $('chipConflict').classList.toggle('hidden', true);
  $('chipAdminDivider').classList.toggle('hidden', hideMyFilter || canSeeAdminChips);
  $('chipHideCancelled').classList.remove('hidden');

  $('chipUnassigned').classList.toggle('active', state.filters.unassignedOnly);
  $('chipConflict').classList.toggle('active', state.filters.conflictOnly);
  $('chipHideCancelled').classList.toggle('is-on', !state.filters.hideCancelled);
  $('chipHideAttendance').classList.toggle('is-on', !state.filters.hideAttendance);
  $('chipHideInfoOnly').classList.toggle('is-on', !state.filters.hideInfoOnly);
  $('chipCollapseAssign')?.classList.toggle('is-on', Boolean(state.mobileCollapseAssign));
  renderMyChangesBannerInto($('myChangesBannerSchedules'));

  $('btnViewList').classList.toggle('btn-primary', state.viewMode === 'list');
  $('btnViewWeek').classList.toggle('btn-primary', state.viewMode === 'week');
  $('btnViewCal').classList.toggle('btn-primary', state.viewMode === 'calendar');
  $('listViewContainer').classList.toggle('hidden', state.viewMode !== 'list');
  $('weekViewContainer').classList.toggle('hidden', state.viewMode !== 'week');
  $('calViewContainer').classList.toggle('hidden', state.viewMode !== 'calendar');

  if (state.viewMode === 'list') {
    renderScheduleTableAndCards(filtered, conflicts);
    renderPastSchedules(pastItems, activeYm);
  } else if (state.viewMode === 'week') {
    renderWeekView(weekDates, filtered, conflicts);
  } else {
    renderCalendarView(filtered, conflicts);
  }
  if (typeof updateStickyOffsets === 'function') requestAnimationFrame(updateStickyOffsets);
}

export function cancelledBadgeHtml(s) {
  const parts = [];
  if (isCancelledSchedule(s)) {
    parts.push(`<span class="badge badge-cancelled" style="margin-right:4px;">${s.daouDeleted ? '다우 취소' : '취소됨'}</span>`);
  }
  if (s.visibility === 'private') {
    parts.push('<span class="badge badge-private" style="margin-right:4px;">본인·부서장</span>');
  }
  return parts.join('');
}

function buildDeptStatusTipPayload(kind, depts, s = null) {
  const isNone = kind === 'none';
  const rows = (depts || []).map((dept) => {
    if (isNone) {
      return { deptKey: dept.key, deptLabel: dept.label, detail: '전체 업무 배정 없음 확정' };
    }
    const missingTasks = [];
    const deptData = s?.assignments?.[dept.key];
    for (const t of dept.tasks) {
      if (t.optional) continue;
      const td = deptData?.[t.key];
      const hasVal = Boolean(td?.none || (Array.isArray(td?.members) && td.members.length > 0) || Boolean(getTaskCustomText(td)));
      if (!hasVal) missingTasks.push(t.label);
    }
    return {
      deptKey: dept.key,
      deptLabel: dept.label,
      detail: missingTasks.length > 0 ? `미배정 · ${missingTasks.join(', ')}` : '담당자 배정 필요',
    };
  });
  return {
    kind,
    label: isNone ? '배정 없음 확정' : '담당자 배정 필요',
    rows,
  };
}

function renderDeptStatusChip(kind, depts, isMyDept = false, s = null) {
  if (!depts || depts.length === 0) return '';
  const isNone = kind === 'none';
  const label = isNone ? '배정 없음' : '배정 필요';
  const tipPayload = buildDeptStatusTipPayload(kind, depts, s);
  const itemsHtml = depts
    .map((d) => `<span class="dsc-item"><i class="dsc-dot dept-${d.key}" aria-hidden="true"></i>${esc(d.label)}</span>`)
    .join('<span class="dsc-sep" aria-hidden="true">·</span>');
  return `<span class="dept-status-chip is-interactive ${isNone ? 'is-none' : 'is-need'} ${isMyDept ? 'is-my-dept' : ''}" data-status-tip="${esc(JSON.stringify(tipPayload))}"><span class="dsc-label">${label}</span><span class="dsc-list">${itemsHtml}</span></span>`;
}

function buildDeptStatusChipsHtml(s, curUser, assignedDeptKeys, todayStr = getTodayKstStr()) {
  if (!s || isInfoOnly(s) || isCancelledSchedule(s) || s.visibility === 'private') return '';
  const isUpcoming = !s.date || s.date >= todayStr;
  const canSeeAllNeeded = canAssignAllDepartments(curUser);
  const ownLeadDept = getOwnLeadDeptDef(curUser);

  const needDepts = [];
  const noneDepts = [];
  let hasOwnNeed = false;

  for (const dept of DEPT_TASKS) {
    if (assignedDeptKeys.has(dept.key)) continue;
    const st = getDeptAssignmentState(s, dept.key);
    const isMyOwnDept = Boolean(ownLeadDept && ownLeadDept.key === dept.key);

    if (st === 'none') {
      noneDepts.push(dept);
    } else if (isUpcoming && (isMyOwnDept || canSeeAllNeeded)) {
      needDepts.push(dept);
      if (isMyOwnDept) hasOwnNeed = true;
    }
  }

  const parts = [];
  if (needDepts.length > 0) parts.push(renderDeptStatusChip('need', needDepts, hasOwnNeed, s));
  if (noneDepts.length > 0) parts.push(renderDeptStatusChip('none', noneDepts, false, s));
  return parts.join('');
}

export function managerCellHtml(s, cachedUser = null, cachedToday = '') {
  if (s.visibility === 'private') {
    return `<span class="badge badge-private">${esc(s.createdByName || '개인')} · 비공개</span>`;
  }
  if (isAttendanceSchedule(s)) {
    return '<span class="badge badge-info">근태</span>';
  }
  if (isInfoOnly(s)) {
    return '<span class="badge badge-info">정보 확인용</span>';
  }
  if (isAllDeptsMarkedNone(s)) {
    const allNoneTip = buildDeptStatusTipPayload('none', DEPT_TASKS, s);
    return `<span class="badge badge-none-confirmed is-interactive" data-status-tip="${esc(JSON.stringify(allNoneTip))}">배정 없음</span>`;
  }

  const curUser = cachedUser || getEffectiveUser();
  const todayStr = cachedToday || getTodayKstStr();
  const chips = [];
  const assignedDeptKeys = new Set();

  if (s.assignments) {
    for (const dept of DEPT_TASKS) {
      const deptData = s.assignments[dept.key];
      if (!deptData) continue;
      const names = new Set();
      const otherTextSet = new Set();
      const tipRows = [];
      for (const task of dept.tasks) {
        const td = deptData[task.key];
        const tMembers = td && !td.none && Array.isArray(td.members) ? td.members : [];
        const tOther = getTaskCustomText(td);
        if (tMembers.length > 0 || tOther) {
          for (const m of tMembers) names.add(m);
          if (tOther) {
            names.add(tOther);
            otherTextSet.add(tOther);
          }
          const extList = tMembers.filter((m) => EXTERNAL_LABELS.has(m));
          if (tOther) extList.push(`기타(${tOther})`);
          tipRows.push({
            task: task.label,
            internal: tMembers.filter((m) => !EXTERNAL_LABELS.has(m)),
            external: extList,
            vehicle: td.vehicle || '',
          });
        }
      }
      if (names.size > 0) {
        assignedDeptKeys.add(dept.key);
        const tipAttr = tipRows.length > 0 ? ` data-dept-tip="${esc(JSON.stringify(tipRows))}"` : '';
        const namesHtml = Array.from(names)
          .map((n) => `<span class="dept-name-item${otherTextSet.has(n) ? ' is-other-text' : ''}">${esc(n)}</span>`)
          .join('<span class="dept-name-sep" aria-hidden="true">·</span>');
        chips.push(
          `<span class="dept-chip dept-${dept.key}"${tipAttr}><span class="dept-tag">${esc(dept.label)}</span><span class="dept-names">${namesHtml}</span></span>`
        );
      }
    }
  }

  const hasAnyNoneDept = Boolean(
    s.assignments && DEPT_TASKS.some((d) => getDeptAssignmentState(s, d.key) === 'none')
  );

  if (chips.length > 0 || hasAnyNoneDept) {
    const statusChips = buildDeptStatusChipsHtml(s, curUser, assignedDeptKeys, todayStr);
    if (statusChips) chips.push(statusChips);
    if (chips.length > 0) {
      return `<div class="dept-assign-wrap">${chips.join('')}</div>`;
    }
  }

  if ((s.managers || []).length > 0) {
    const legacyAssigned = new Set(['management']);
    const statusChips = buildDeptStatusChipsHtml(s, curUser, legacyAssigned, todayStr);
    return statusChips
      ? `<div class="dept-assign-wrap"><span class="badge badge-assigned">${esc(s.managers.join(' · '))}</span>${statusChips}</div>`
      : `<span class="badge badge-assigned">${esc(s.managers.join(' · '))}</span>`;
  }

  const ownLeadDept = !isCancelledSchedule(s) ? getOwnLeadDeptDef(curUser) : null;
  if (ownLeadDept && (!s.date || s.date >= todayStr)) {
    return `<div class="dept-assign-wrap"><span class="badge badge-unassigned">미배정</span>${renderDeptStatusChip('need', [ownLeadDept], true, s)}</div>`;
  }
  return '<span class="badge badge-unassigned">미배정</span>';
}

export function timeLabel(s) {
  if (isAllDaySchedule(s)) return '종일';
  return s.endTime && s.endTime !== s.startTime ? `${s.startTime} ~ ${s.endTime}` : s.startTime;
}

function buildDesktopScheduleRowHtml(s, conflicts, curUser = null, todayStr = '') {
  const displayTitle = formatDisplayTitle(s);
  const theme = getArtistTheme(s);
  const isCancelled = isCancelledSchedule(s);
  const conf = conflicts.get(s.id);
  const confHtml = conf ? `${buildConflictBadgeHtml(s, conf, { compact: true })} ` : '';
  return `
          <tr class="schedule-row ${isCancelled ? 'is-cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(s.id)}">
            <td style="white-space:nowrap;font-size:13px;font-weight:600;color:var(--muted);">
              ${esc(timeLabel(s))}
            </td>
            <td>
              <div class="title-text" style="font-weight:700;">${changeBadgeHtml(s)}${cancelledBadgeHtml(s)}${confHtml}${esc(displayTitle)}${memoIndicatorHtml(s)}</div>
              ${s.location ? `<div style="font-size:12px;color:var(--muted);">${esc(s.location)}</div>` : ''}
            </td>
            <td><div style="display:flex;gap:4px;flex-wrap:wrap;align-items:center;">${managerCellHtml(s, curUser, todayStr)}</div></td>
          </tr>
        `;
}

function buildMobileAssignSummaryHtml(s, curUser, todayStr) {
  if (isAllDeptsMarkedNone(s)) {
    return '<span class="m-assign-sum-text is-muted">배정 없음</span>';
  }
  const items = [];
  if (s.assignments) {
    for (const dept of DEPT_TASKS) {
      const dd = s.assignments[dept.key];
      if (!dd) continue;
      const names = [];
      for (const task of dept.tasks) {
        const td = dd[task.key];
        if (td && !td.none) {
          if (Array.isArray(td.members)) {
            for (const m of td.members) if (!names.includes(m)) names.push(m);
          }
          const ot = getTaskCustomText(td);
          if (ot && !names.includes(ot)) names.push(ot);
        }
      }
      if (names.length > 0) {
        const shortN = names.length > 1 ? `${names[0]} 외 ${names.length - 1}` : names[0];
        items.push(`<span class="m-assign-sum-item"><i class="dsc-dot dept-${dept.key}" aria-hidden="true"></i><span>${esc(shortN)}</span></span>`);
      }
    }
  } else if ((s.managers || []).length > 0) {
    const ms = s.managers;
    const shortN = ms.length > 1 ? `${ms[0]} 외 ${ms.length - 1}` : ms[0];
    items.push(`<span class="m-assign-sum-item"><i class="dsc-dot dept-management" aria-hidden="true"></i><span>${esc(shortN)}</span></span>`);
  }

  if (items.length > 0) {
    return items.join('<span class="m-assign-sum-sep" aria-hidden="true">·</span>');
  }
  const ownLead = getOwnLeadDeptDef(curUser);
  if (ownLead && (!s.date || s.date >= todayStr) && getDeptAssignmentState(s, ownLead.key) !== 'none') {
    return `<span class="m-assign-sum-text is-warn">${esc(ownLead.label)} 배정 필요</span>`;
  }
  return '<span class="m-assign-sum-text is-warn">미배정</span>';
}

function buildMobileScheduleCardHtml(s, conflicts, curUser = null, todayStr = '') {
  const displayTitle = formatDisplayTitle(s);
  const theme = getArtistTheme(s);
  const isCancelled = isCancelledSchedule(s);
  const conf = conflicts.get(s.id);
  const mgrHtml = managerCellHtml(s, curUser, todayStr);
  const collapseAssign = Boolean(state.mobileCollapseAssign) && !isInfoOnly(s) && !isAttendanceSchedule(s) && s.visibility !== 'private';
  const statusBlockHtml = collapseAssign
    ? `
          <div class="card-status-right is-collapsible">
            <div class="m-assign-collapse-bar" data-toggle-card-assign="1" role="button" tabindex="0" aria-expanded="false">
              <span class="m-assign-summary">${buildMobileAssignSummaryHtml(s, curUser, todayStr)}</span>
              <span class="m-assign-toggle-pill" data-card-assign-pill>펼치기 ▾</span>
            </div>
            <div class="m-assign-expand-body hidden">${mgrHtml}</div>
          </div>`
    : `<div class="card-status-right">${mgrHtml}</div>`;

  return `
        <button type="button" class="schedule-card ${isCancelled ? 'is-cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(s.id)}">
          <div class="card-top">
            <span class="card-time-text">${esc(timeLabel(s))}</span>
            <div class="card-top-badges">
              ${cancelledBadgeHtml(s)}
              ${conf ? buildConflictBadgeHtml(s, conf, { compact: true }) : ''}
            </div>
          </div>
          <div class="card-title">${changeBadgeHtml(s)}${esc(displayTitle)}${memoIndicatorHtml(s)}</div>
          ${s.location ? `<div class="card-loc">${esc(s.location)}</div>` : ''}
          ${statusBlockHtml}
        </button>
      `;
}

function buildWeekCardHtml(s, conflicts, curUser = null, todayStr = '') {
  const theme = getArtistTheme(s);
  const conf = conflicts.get(s.id);
  return `
            <button type="button" class="week-card ${isCancelledSchedule(s) ? 'is-cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(s.id)}">
              <div class="week-card-top">
                <span>${esc(timeLabel(s))}</span>
                <span>${conf ? buildConflictBadgeHtml(s, conf, { compact: true }) : ''}</span>
              </div>
              <div class="week-card-title">${changeBadgeHtml(s)}${cancelledBadgeHtml(s)}${esc(formatDisplayTitle(s))}${memoIndicatorHtml(s)}</div>
              ${s.location ? `<div class="week-card-loc">${esc(s.location)}</div>` : ''}
              <div class="week-card-foot">${managerCellHtml(s, curUser, todayStr)}</div>
            </button>
          `;
}

// [v63] 4번 심화 최적화: 단건 수정 시 목록·주간 뷰 전체 재렌더링 대신 변경된 행/카드만 부분 DOM 패치
export function tryPatchSchedulesInDOM(modifiedIds, prevById) {
  if (!state.staffLoaded || state.activeTab !== 'schedules') return false;
  const isList = state.viewMode === 'list';
  const isWeek = state.viewMode === 'week';
  if (!isList && !isWeek) return false;
  if (!Array.isArray(modifiedIds) || modifiedIds.length === 0 || modifiedIds.length > 5) return false;

  // 필터에 의해 행 추가/제거가 일어날 수 있는 조건이면 안전하게 전체 렌더링 폴백
  if (
    state.filters.unassignedOnly ||
    state.filters.conflictOnly ||
    state.filters.myOnly ||
    state.filters.manager ||
    state.filters.search
  ) {
    return false;
  }

  const curUser = getEffectiveUser();
  if (!curUser) return false;
  const nextById = new Map(state.schedules.map((s) => [s.id, s]));

  // 날짜·시간·상태·공개범위·카테고리 등 구조적 변경이 있으면 전체 렌더링 폴백
  for (const id of modifiedIds) {
    const prev = prevById.get(id);
    const next = nextById.get(id);
    if (!prev || !next) return false;
    if (
      prev.date !== next.date ||
      prev.startTime !== next.startTime ||
      prev.endTime !== next.endTime ||
      prev.status !== next.status ||
      prev.daouDeleted !== next.daouDeleted ||
      prev.visibility !== next.visibility ||
      prev.artist !== next.artist ||
      isCancelledSchedule(prev) !== isCancelledSchedule(next) ||
      isInfoOnly(prev) !== isInfoOnly(next) ||
      isAttendanceSchedule(prev) !== isAttendanceSchedule(next)
    ) {
      return false;
    }
  }

  const weekDates = isWeek ? getWeekDates(state.weekBaseDate) : [];
  const activeYm = isList ? state.listBaseDate.slice(0, 7) : state.weekBaseDate.slice(0, 7);
  const visible = getVisibleSchedules();
  const periodItems = isWeek
    ? visible.filter((s) => s.date >= weekDates[0] && s.date <= weekDates[6])
    : visible.filter((s) => (s.date || '').startsWith(activeYm));

  const prevPeriodItems = periodItems.map((s) => prevById.get(s.id) || s);
  const prevConflicts = computeConflicts(prevPeriodItems);
  const nextConflicts = computeConflicts(periodItems);

  // 충돌 배지가 바뀐 연관 일정까지 함께 패치 대상에 포함 (8건 초과 시 전체 렌더링 폴백)
  const patchIdSet = new Set(modifiedIds);
  const allConflictIds = new Set([...prevConflicts.keys(), ...nextConflicts.keys()]);
  for (const cid of allConflictIds) {
    const pSig = (prevConflicts.get(cid) || []).join('|');
    const nSig = (nextConflicts.get(cid) || []).join('|');
    if (pSig !== nSig) patchIdSet.add(cid);
  }
  if (patchIdSet.size > 8) return false;

  const isMobile = window.innerWidth <= 960;
  const todayStr = getTodayKstStr();
  let patchedAny = false;

  for (const id of patchIdSet) {
    const item = nextById.get(id);
    if (!item) return false;
    const inPeriod = isWeek
      ? (item.date >= weekDates[0] && item.date <= weekDates[6])
      : ((item.date || '').startsWith(activeYm) && item.date >= state.listBaseDate);
    if (!inPeriod) continue;

    const safeSel = typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(id)
      : id.replace(/"/g, '\\"');

    if (isList) {
      const container = isMobile ? $('mobileScheduleList') : $('scheduleTable');
      const selector = isMobile
        ? `button.schedule-card[data-open-schedule="${safeSel}"]`
        : `tr.schedule-row[data-open-schedule="${safeSel}"]`;
      const el = container?.querySelector(selector);
      if (!el) return false;
      el.outerHTML = isMobile
        ? buildMobileScheduleCardHtml(item, nextConflicts, curUser, todayStr)
        : buildDesktopScheduleRowHtml(item, nextConflicts, curUser, todayStr);
      patchedAny = true;
    } else {
      const container = $('weekBoardGrid');
      const el = container?.querySelector(`button.week-card[data-open-schedule="${safeSel}"]`);
      if (!el) return false;
      el.outerHTML = buildWeekCardHtml(item, nextConflicts, curUser, todayStr);
      patchedAny = true;
    }
  }

  if (!patchedAny) return false;

  // 상단 펄스 스트립 · 변경 배너 · 알림 사이드바 카운트만 경량 동기화 (스크롤/DOM 파괴 0)
  const isDesignerOnlyLead = isDesignerStaff(curUser) && !isAdminRole(curUser?.role) && !curUser?.canAssignAllDepts;
  const canSeeAdminChips = isAdminRole(curUser?.role) || canAssignSchedules(curUser);
  const showUnassignedUI = canSeeAdminChips && !isDesignerOnlyLead;
  const isSuperAdmin = curUser?.role === 'admin';
  const pulseEl = $('adminPulseBar');
  if (pulseEl && canSeeAdminChips) {
    const activePeriodItems = periodItems.filter((s) => !isCancelledSchedule(s));
    const isCurrentMonthScope = activeYm === todayStr.slice(0, 7);
    const pulseCutoffDate = isList ? state.listBaseDate : (isCurrentMonthScope ? todayStr : '');
    const pulseScopeItems = pulseCutoffDate
      ? activePeriodItems.filter((s) => s.date >= pulseCutoffDate)
      : activePeriodItems;
    const passesToggle = (s) => {
      if (state.filters.hideAttendance && isAttendanceSchedule(s)) return false;
      if (state.filters.hideInfoOnly && isInfoOnly(s) && !isAttendanceSchedule(s)) return false;
      if (state.filters.hideCancelled && isCancelledSchedule(s)) return false;
      return true;
    };
    const todayCount = visible.filter((s) => s.date === todayStr && passesToggle(s)).length;
    const unassignedCount = pulseScopeItems.filter((s) => isScheduleUnassignedForUser(s, curUser)).length;
    const conflictCount = pulseScopeItems.filter((s) => nextConflicts.has(s.id)).length;
    const myFilterFn = (s) => isMySchedule(s, curUser);
    const myUpcomingCount = curUser?.name ? pulseScopeItems.filter(myFilterFn).length : 0;
    const myPastCount = isList && curUser?.name
      ? activePeriodItems.filter((s) => s.date < state.listBaseDate && myFilterFn(s)).length
      : 0;
    const myPastHint = myPastCount > 0 ? ` title="이번 달 지난 내 일정 ${myPastCount}건 포함"` : '';
    pulseEl.innerHTML = `
      <button type="button" class="pulse-item" data-pulse-action="today"><span class="pulse-lbl">오늘 일정</span><span class="pulse-num">${todayCount}건</span></button>
      ${showUnassignedUI ? `<button type="button" class="pulse-item ${unassignedCount > 0 ? 'is-warn' : 'is-ok'} ${state.filters.unassignedOnly ? 'is-active' : ''}" data-pulse-action="unassigned"><span class="pulse-lbl">미배정</span><span class="pulse-num">${unassignedCount}건</span></button>` : ''}
      <button type="button" class="pulse-item ${conflictCount > 0 ? 'is-danger' : 'is-ok'} ${state.filters.conflictOnly ? 'is-active' : ''}" data-pulse-action="conflict"><span class="pulse-lbl">충돌</span><span class="pulse-num">${conflictCount}건</span></button>
      ${isSuperAdmin ? '' : `<button type="button" class="pulse-item ${state.filters.myOnly ? 'is-active' : ''}" data-pulse-action="myonly"${myPastHint}><span class="pulse-lbl">내 일정</span><span class="pulse-num">${myUpcomingCount}건</span></button>`}
    `;
  }
  renderMyChangesBannerInto($('myChangesBannerSchedules'));
  if (typeof updateNotifBadgeUI === 'function') updateNotifBadgeUI();
  return true;
}

function renderScheduleTableAndCards(items, conflicts) {
  const table = $('scheduleTable');
  const mList = $('mobileScheduleList');
  const isMobile = window.innerWidth <= 960;

  const replaceTableBodies = (bodiesHtml) => {
    if (!table) return;
    table.querySelectorAll('tbody').forEach((el) => el.remove());
    table.insertAdjacentHTML('beforeend', bodiesHtml);
  };

  if (items.length === 0) {
    if (isMobile) {
      replaceTableBodies('<tbody></tbody>');
      mList.innerHTML = '<div style="text-align:center;color:var(--muted);padding:32px;">해당 조건의 일정이 없습니다.</div>';
    } else {
      mList.innerHTML = '';
      replaceTableBodies('<tbody><tr><td colspan="3" style="text-align:center;color:var(--muted);padding:32px;">해당 조건의 일정이 없습니다.</td></tr></tbody>');
    }
    return;
  }

  const grouped = new Map();
  for (const s of items) {
    if (!grouped.has(s.date)) grouped.set(s.date, []);
    grouped.get(s.date).push(s);
  }
  const todayStr = getTodayKstStr();
  const curUser = getEffectiveUser();

  if (!isMobile) {
    mList.innerHTML = '';
    const bodies = [];
    for (const [dateStr, group] of grouped.entries()) {
      const isToday = dateStr === todayStr;
      const rows = [`
        <tr class="date-divider-row" data-row-date="${esc(dateStr)}">
          <td colspan="3">
            <div class="date-divider-inner">
              ${dateBadgeHtml(dateStr)}
              ${isToday ? '<span class="date-today-pill">오늘</span>' : ''}
              <span class="date-count-text">${group.length}건</span>
              <button type="button" class="btn-briefing-copy" data-copy-briefing="${esc(dateStr)}" title="이 날짜 브리핑 복사" aria-label="이 날짜 브리핑 복사">${COPY_ICON_SVG}</button>
            </div>
          </td>
        </tr>
      `];

      for (const s of group) {
        rows.push(buildDesktopScheduleRowHtml(s, conflicts, curUser, todayStr));
      }
      bodies.push(`<tbody class="date-group-tbody" data-date-group="${esc(dateStr)}">${rows.join('')}</tbody>`);
    }
    replaceTableBodies(bodies.join(''));
    return;
  }

  replaceTableBodies('<tbody></tbody>');
  const groupsHtml = [];
  for (const [dateStr, group] of grouped.entries()) {
    const isToday = dateStr === todayStr;
    const cardsHtml = [];
    for (const s of group) {
      cardsHtml.push(buildMobileScheduleCardHtml(s, conflicts, curUser, todayStr));
    }
    groupsHtml.push(`
      <div class="mobile-date-group" data-date-group="${esc(dateStr)}">
        <div class="date-group-header" data-row-date="${esc(dateStr)}">
          ${dateBadgeHtml(dateStr)}
          ${isToday ? '<span class="date-today-pill">오늘</span>' : ''}
          <span class="date-count-text">${group.length}건</span>
          <button type="button" class="btn-briefing-copy" data-copy-briefing="${esc(dateStr)}" title="이 날짜 브리핑 복사" aria-label="이 날짜 브리핑 복사">${COPY_ICON_SVG}</button>
        </div>
        ${cardsHtml.join('')}
      </div>
    `);
  }
  mList.innerHTML = groupsHtml.join('');
}

function renderPastSchedules(pastItems, activeYm) {
  const box = $('pastSchedulesSection');
  if (!box) return;
  if (!pastItems || pastItems.length === 0) {
    box.classList.add('hidden');
    box.innerHTML = '';
    return;
  }
  const [yStr, mStr] = activeYm.split('-');
  const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
  const rows = pastItems.map((s) => {
    const d = new Date(`${s.date}T00:00:00+09:00`);
    const dow = isNaN(d.getTime()) ? '' : `(${dowNames[d.getDay()]})`;
    const [, mm, dd] = String(s.date || '--').split('-');
    const theme = getArtistTheme(s);
    const mgrText = (s.managers || []).length > 0
      ? s.managers.join(' · ')
      : isAttendanceSchedule(s)
        ? '근태'
        : isInfoOnly(s)
          ? '참고용'
          : '미배정';
    return `
      <button type="button" class="past-schedule-row ${isCancelledSchedule(s) ? 'is-cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(s.id)}">
        ${dateBadgeHtml(s.date, true)}
        <span class="past-title">${esc(formatDisplayTitle(s))}</span>
        <span class="past-mgr">${esc(mgrText)}</span>
      </button>
    `;
  }).join('');

  box.classList.remove('hidden');
  box.innerHTML = `
    <div class="past-schedules-head">
      <span>${Number(yStr)}년 ${Number(mStr)}월 지난 스케줄</span>
      <span class="badge badge-info">${pastItems.length}건</span>
    </div>
    <div class="past-schedule-list">${rows}</div>
  `;
}

function renderWeekView(weekDates, items, conflicts) {
  const user = getEffectiveUser();
  const todayStr = getTodayKstStr();
  const byDate = new Map();
  for (const ds of weekDates) byDate.set(ds, []);
  for (const s of items) {
    if (byDate.has(s.date)) byDate.get(s.date).push(s);
  }

  const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
  const stripEl = $('weekMobileStrip');
  if (stripEl) {
    stripEl.innerHTML = weekDates.map((ds) => {
      const d = new Date(`${ds}T00:00:00+09:00`);
      const dowIdx = d.getDay();
      const dayNum = Number(ds.split('-')[2]);
      const dayList = byDate.get(ds) || [];
      const cnt = dayList.length;
      const hasConflict = dayList.some((it) => conflicts.has(it.id));
      const hasUnassigned = dayList.some((it) => isScheduleUnassignedForUser(it, user));
      const clsList = [
        ds === todayStr ? 'is-today' : '',
        dowIdx === 0 ? 'is-sun' : dowIdx === 6 ? 'is-sat' : '',
        cnt > 0 ? 'has-items' : 'is-empty',
      ].filter(Boolean).join(' ');
      const dotCls = hasConflict ? 'is-danger' : hasUnassigned ? 'is-warn' : '';
      const metaHtml = cnt > 0
        ? `<span class="week-strip-meta">${dotCls ? `<span class="week-strip-dot ${dotCls}" aria-hidden="true"></span>` : ''}<span class="week-strip-cnt">${cnt}건</span></span>`
        : '<span class="week-strip-meta is-empty" aria-hidden="true"></span>';
      return `
        <button type="button" class="week-strip-btn ${clsList}" data-week-jump="${esc(ds)}" aria-label="${dayNum}일 ${dowNames[dowIdx]}요일 일정 ${cnt}건">
          <span class="week-strip-dow">${dowNames[dowIdx]}</span>
          <span class="week-strip-num">${dayNum}</span>
          ${metaHtml}
        </button>
      `;
    }).join('');
  }

  const colsHtml = weekDates.map((ds) => {
    const dayItems = (byDate.get(ds) || []).slice().sort((a, b) => {
      const rA = isAttendanceSchedule(a) ? 2 : isInfoOnly(a) ? 1 : 0;
      const rB = isAttendanceSchedule(b) ? 2 : isInfoOnly(b) ? 1 : 0;
      if (rA !== rB) return rA - rB;
      return `${a.startTime || ''}`.localeCompare(`${b.startTime || ''}`);
    });
    const isToday = ds === todayStr;

    const cardsHtml = dayItems.length === 0
      ? '<div class="week-empty-col">일정 없음</div>'
      : dayItems.map((s) => buildWeekCardHtml(s, conflicts, user, todayStr)).join('');

    return `
      <div class="week-day-col ${isToday ? 'is-today' : ''}" id="weekCol-${esc(ds)}">
        <div class="week-day-head">
          <div class="week-day-head-left">
            ${dateBadgeHtml(ds, true)}
            <span class="date-count-text">${dayItems.length}건</span>
          </div>
          <div class="week-day-head-actions">
            <button type="button" class="btn-briefing-copy" style="margin-left:0;width:22px;height:22px;" data-copy-briefing="${esc(ds)}" title="이 날짜 브리핑 복사" aria-label="이 날짜 브리핑 복사">${COPY_ICON_SVG}</button>
            ${user?.canCreate ? `<button type="button" class="week-icon-btn" data-add-on-date="${esc(ds)}" title="이 날짜에 일정 등록">+</button>` : ''}
          </div>
        </div>
        <div class="week-day-body">${cardsHtml}</div>
      </div>
    `;
  }).join('');

  const gridEl = $('weekBoardGrid');
  gridEl.innerHTML = colsHtml;

  // [v67] 모바일 주간 뷰: 목록 뷰와 동일한 단일 메인 스크롤(.main) 사용 + 월~일 바만 상단 고정
  const targetDs = weekDates.includes(todayStr) ? todayStr : weekDates[0];
  if (stripEl) {
    stripEl.querySelectorAll('.week-strip-btn').forEach((b) => {
      b.classList.toggle('is-active', b.dataset.weekJump === targetDs);
    });
  }
  if (window.innerWidth <= 960) {
    requestAnimationFrame(() => {
      const mainEl = getMainScrollEl();
      const col = $(`weekCol-${targetDs}`);
      if (!mainEl) return;
      if (col && targetDs === todayStr) {
        const stickyBar = $('schedStickyBar');
        const stickyH = stickyBar ? Math.round(stickyBar.getBoundingClientRect().height) : 0;
        const stripH = stripEl ? Math.round(stripEl.getBoundingClientRect().height) : 0;
        const mainTop = mainEl.getBoundingClientRect().top;
        const colTop = col.getBoundingClientRect().top;
        const nextTop = Math.max(0, mainEl.scrollTop + (colTop - mainTop) - stickyH - stripH - 4);
        mainEl.scrollTop = nextTop;
      } else if (!weekDates.includes(todayStr)) {
        mainEl.scrollTop = 0;
      }
    });
  }
}

function renderCalendarView(items, conflicts) {
  const grid = $('calendarGrid');
  const dows = ['일', '월', '화', '수', '목', '금', '토'];
  const firstDay = new Date(state.year, state.month - 1, 1);
  const lastDate = new Date(state.year, state.month, 0).getDate();
  const startDow = firstDay.getDay();
  const todayStr = getTodayKstStr();

  const byDate = new Map();
  for (const s of items) {
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push(s);
  }

  const cells = dows.map((d, idx) => {
    const cls = idx === 0 ? 'sun' : idx === 6 ? 'sat' : '';
    return `<div class="cal-dow ${cls}">${d}</div>`;
  });

  for (let i = 0; i < startDow; i++) {
    cells.push('<div class="cal-cell other"></div>');
  }

  for (let day = 1; day <= lastDate; day++) {
    const ds = `${state.year}-${pad2(state.month)}-${pad2(day)}`;
    const dowIdx = (startDow + day - 1) % 7;
    const dayCls = [
      dowIdx === 0 ? 'sun' : dowIdx === 6 ? 'sat' : '',
      ds === todayStr ? 'today' : '',
    ]
      .filter(Boolean)
      .join(' ');

    const dayItems = byDate.get(ds) || [];
    const prioritized = [...dayItems].sort((a, b) => {
      const rankA = isAttendanceSchedule(a) ? 2 : isInfoOnly(a) ? 1 : 0;
      const rankB = isAttendanceSchedule(b) ? 2 : isInfoOnly(b) ? 1 : 0;
      return rankA - rankB;
    });

    const dots = prioritized
      .slice(0, 6)
      .map((s) => {
        const cls =
          isCancelledSchedule(s)
            ? 'cancelled'
            : isInfoOnly(s)
              ? 'info'
              : !hasAnyAssignment(s)
                ? 'unassigned'
                : '';
        return `<span class="cal-dot ${cls}"></span>`;
      })
      .join('');

    const maxVisible = prioritized.length <= 3 ? 3 : 2;
    const visibleBars = prioritized.slice(0, maxVisible);
    const minis = visibleBars
      .map((s) => {
        const displayTitle = formatDisplayTitle(s);
        const infoOnly = isInfoOnly(s);
        const theme = getArtistTheme(s);
        const isUnassigned = isScheduleUnassignedForUser(s, getEffectiveUser());
        return `
          <div class="cal-item-mini ${infoOnly ? 'is-info' : ''} ${isCancelledSchedule(s) ? 'cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};">
            ${isUnassigned ? '<span class="cal-unassigned-dot"></span>' : ''}
            <span class="cal-item-mini-text">${esc(displayTitle)}</span>
          </div>
        `;
      })
      .join('');

    const remainCount = prioritized.length - visibleBars.length;

    cells.push(`
      <div role="button" tabindex="0" class="cal-cell ${state.selectedDate === ds ? 'selected' : ''}" data-select-date="${ds}">
        <div class="cal-day-head">
          <span class="cal-day ${dayCls}">${day}</span>
          ${dayItems.length > 0 ? `<span class="cal-count-pill">${dayItems.length}건</span>` : ''}
        </div>
        <div class="cal-dot-row">${dots}</div>
        <div class="cal-items-wrap">
          ${minis}
          ${remainCount > 0 ? `<div class="cal-more">+${remainCount}건 더보기</div>` : ''}
        </div>
      </div>
    `);
  }

  const totalSlots = startDow + lastDate;
  const trailing = (7 - (totalSlots % 7)) % 7;
  for (let i = 0; i < trailing; i++) {
    cells.push('<div class="cal-cell other"></div>');
  }

  grid.innerHTML = cells.join('');

  const user = getEffectiveUser();
  const selectedItems = byDate.get(state.selectedDate) || [];
  const calRightHtml = `
    <div class="cal-head-right-group">
      <button type="button" class="btn-briefing-copy" style="margin-left:0;" data-copy-briefing="${esc(state.selectedDate)}" title="이 날짜 브리핑 복사" aria-label="이 날짜 브리핑 복사">${COPY_ICON_SVG}</button>
      ${user?.canCreate ? `<button type="button" class="btn btn-primary btn-sm cal-date-add-btn" data-add-on-date="${esc(state.selectedDate)}">+ 등록</button>` : ''}
    </div>
  `;

  state.calDayMap = byDate;
  state.calConflictsMap = conflicts;
  if (typeof hideDeptTooltip === 'function') hideDeptTooltip();

  $('calendarAgenda').innerHTML = renderDateGroupBlock(state.selectedDate, selectedItems, {
    conflicts,
    headerRightHtml: calRightHtml,
    emptyText: '등록된 일정이 없습니다.',
    showLocation: true,
  });

  if (!$('calDayModal').classList.contains('hidden') && state.calDayModalDate) {
    renderCalDayModal(state.calDayModalDate);
  }
}

export function renderCalDayModal(dateStr) {
  if (!dateStr) return;
  const user = getEffectiveUser();
  const dayItems = (state.calDayMap.get(dateStr) || [])
    .slice()
    .sort((a, b) => {
      const rankA = isAttendanceSchedule(a) ? 2 : isInfoOnly(a) ? 1 : 0;
      const rankB = isAttendanceSchedule(b) ? 2 : isInfoOnly(b) ? 1 : 0;
      if (rankA !== rankB) return rankA - rankB;
      return `${a.startTime || ''}`.localeCompare(`${b.startTime || ''}`);
    });

  $('calDayModalHeadLeft').innerHTML = `
    ${dateBadgeHtml(dateStr)}
    ${ddayPillHtml(dateStr)}
    <span class="date-count-text">${dayItems.length}건</span>
  `;
  $('btnCalDayAdd').classList.toggle('hidden', !user?.canCreate);
  $('calDayModalBody').innerHTML = `<div class="grouped-date-items">${renderDateGroupItemsHtml(dayItems, {
    conflicts: state.calConflictsMap,
    emptyText: '등록된 일정이 없습니다.',
    showLocation: true,
  })}</div>`;
}

export function openCalDayModal(dateStr) {
  if (!dateStr) return;
  state.calDayModalDate = dateStr;
  renderCalDayModal(dateStr);
  openModal('calDayModal');
  const modalInner = document.querySelector('#calDayModal .modal');
  if (modalInner) modalInner.scrollTop = 0;
}

export function scrollMySchedulesToToday({ behavior = 'auto', highlight = false, notifyEmpty = false } = {}) {
  const mainEl = getMainScrollEl();
  const listEl = $('mySchedulesList');
  if (!mainEl || !listEl) return false;

  const todayStr = getTodayKstStr();
  const blocks = Array.from(listEl.querySelectorAll('.grouped-date-block[data-group-date]'));
  const todayBlock = blocks.find((el) => el.dataset.groupDate === todayStr);
  const targetBlock =
    todayBlock ||
    blocks.find((el) => el.dataset.groupDate && el.dataset.groupDate > todayStr);

  if (targetBlock) {
    resetMobileStickyHeader({ suppressMs: 420 });
    const stickyHead = document.querySelector('#tab-myschedules .tab-sticky-head');
    const stickyH = stickyHead ? Math.round(stickyHead.getBoundingClientRect().height) : 0;
    const mainTop = mainEl.getBoundingClientRect().top;
    const targetTop = targetBlock.getBoundingClientRect().top;
    const nextScroll = Math.max(0, mainEl.scrollTop + (targetTop - mainTop) - stickyH - 8);
    try {
      mainEl.scrollTo({ top: nextScroll, behavior });
    } catch (_) {
      mainEl.scrollTop = nextScroll;
    }
    if (highlight) {
      targetBlock.classList.remove('is-jump-flash');
      void targetBlock.offsetWidth;
      targetBlock.classList.add('is-jump-flash');
      setTimeout(() => targetBlock.classList.remove('is-jump-flash'), 1200);
    }
    if (notifyEmpty && !todayBlock) {
      showToast('오늘 배정된 일정이 없어 가장 가까운 예정 일정으로 이동했습니다.');
    }
    return Boolean(todayBlock);
  }

  try {
    mainEl.scrollTo({ top: 0, behavior });
  } catch (_) {
    mainEl.scrollTop = 0;
  }
  if (notifyEmpty) {
    showToast('오늘 배정된 일정이 없습니다.');
  }
  return false;
}

function renderMySchedulesTab() {
  const user = getEffectiveUser();
  if (!user) return;
  const ym = ymKey(state.year, state.month);
  syncAllMonthLabels();

  const teamInfo = TEAM_META[user.team || 'none'] || null;
  const teamBadgeHtml = teamInfo
    ? `<span class="uc-team ${teamInfo.cls}">${esc(teamInfo.label)}</span>`
    : '';
  $('mySchedulesTitle').innerHTML = `${teamBadgeHtml}<span>${esc(user.name)} 님 배정 일정</span>`;

  const allMyActive = getVisibleSchedules()
    .filter((s) => !isCancelledSchedule(s) && isMySchedule(s, user));

  const mine = allMyActive
    .filter((s) => (s.date || '').startsWith(ym))
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const todayStr = getTodayKstStr();
  const todayMine = allMyActive
    .filter((s) => s.date === todayStr)
    .sort((a, b) => `${a.startTime || ''}`.localeCompare(`${b.startTime || ''}`));

  const weekendJobs = mine.filter((s) => {
    const d = new Date(`${s.date}T00:00:00+09:00`).getDay();
    return d === 0 || d === 6;
  }).length;
  const weekdayJobs = mine.length - weekendJobs;

  const stripEl = $('mySummaryStrip');
  if (stripEl) {
    stripEl.innerHTML = `
      <button type="button" class="my-today-action-btn ${todayMine.length > 0 ? 'has-items' : ''}" data-my-jump-today="1" title="오늘 일정 위치로 바로 이동">
        <span class="my-today-btn-label">오늘 일정</span>
        <span class="my-today-btn-count">${todayMine.length}건</span>
        <span class="my-today-btn-arrow" aria-hidden="true">↓</span>
      </button>
      <div class="my-month-stat-bar" aria-label="${state.month}월 배정 요약">
        <span class="my-month-stat-total">${state.month}월 총 <strong>${mine.length}건</strong></span>
        <span class="my-month-stat-sep" aria-hidden="true"></span>
        <span class="my-month-stat-detail">평일 ${weekdayJobs} · 주말 ${weekendJobs}</span>
      </div>
    `;
  }

  renderMyChangesBannerInto($('myChangesBannerTab'));
  $('mySchedulesCountBadge').textContent = `${mine.length}건`;
  const listEl = $('mySchedulesList');
  const isCurrentMonth = ym === todayStr.slice(0, 7);
  listEl.classList.remove('my-schedules-scroll');
  listEl.innerHTML = renderGroupedDetailList(mine, { markPast: isCurrentMonth, hideCount: true });

  // 이번 달 조회 시 단일 메인 스크롤(.main)에서 오늘(또는 가장 가까운 다가오는) 일정이 바로 보이도록 자동 정렬
  requestAnimationFrame(() => {
    if (!isCurrentMonth) {
      const mainEl = getMainScrollEl();
      if (mainEl) mainEl.scrollTop = 0;
      return;
    }
    scrollMySchedulesToToday({ behavior: 'auto', highlight: false, notifyEmpty: false });
  });
}

export function getVisibleTabOrder() {
  return Array.from(document.querySelectorAll('#desktopTabs [data-tab]'))
    .filter((btn) => !btn.classList.contains('hidden'))
    .map((btn) => btn.dataset.tab);
}

export function switchTab(nextTab, pushHistory = true, dirHint = null) {
  if (!nextTab) return;
  if (typeof hideDeptTooltip === 'function') hideDeptTooltip();
  resetMobileStickyHeader({ suppressMs: 360 });
  if (state.activeTab === nextTab) {
    scrollMainToTop('smooth');
    return;
  }
  const order = getVisibleTabOrder();
  const prevIdx = order.indexOf(state.activeTab);
  const nextIdx = order.indexOf(nextTab);
  const animClass =
    dirHint === 'next'
      ? 'tab-enter-right'
      : dirHint === 'prev'
        ? 'tab-enter-left'
        : prevIdx !== -1 && nextIdx !== -1
          ? nextIdx > prevIdx
            ? 'tab-enter-right'
            : 'tab-enter-left'
          : 'tab-enter-fade';

  state.activeTab = nextTab;
  renderAppShell();
  renderActiveTab();

  const nextSec = $(`tab-${nextTab}`);
  if (nextSec) {
    nextSec.classList.remove('tab-enter-right', 'tab-enter-left', 'tab-enter-fade');
    void nextSec.offsetWidth;
    nextSec.classList.add(animClass);
  }

  scrollMainToTop('auto');
  if (typeof updateStickyOffsets === 'function') requestAnimationFrame(updateStickyOffsets);
  if (pushHistory) {
    history.pushState({ tab: nextTab }, '');
  }
}

export function pushNavHistory() {
  history.pushState(
    {
      tab: state.activeTab,
      viewMode: state.viewMode,
      year: state.year,
      month: state.month,
      listBaseDate: state.listBaseDate,
      weekBaseDate: state.weekBaseDate,
      selectedDate: state.selectedDate,
    },
    ''
  );
}

export function handleMonthChange(delta) {
  const prevYear = state.year;
  state.month += delta;
  if (state.month < 1) { state.month = 12; state.year--; }
  if (state.month > 12) { state.month = 1; state.year++; }
  const nextYm = ymKey(state.year, state.month);
  const todayStr = getTodayKstStr();
  if (!state.selectedDate || !state.selectedDate.startsWith(nextYm)) {
    state.selectedDate = nextYm === todayStr.slice(0, 7) ? todayStr : `${nextYm}-01`;
  }
  state.qaTouchedIds.clear();
  pushNavHistory();

  if (!ensureSchedulesCoverMonth(state.year, state.month)) {
    renderActiveTab();
  }
}

export function handleDateShift(deltaDays) {
  const d = new Date(`${state.listBaseDate}T00:00:00+09:00`);
  d.setDate(d.getDate() + deltaDays);
  const nextY = d.getFullYear();
  const nextM = d.getMonth() + 1;
  state.listBaseDate = `${nextY}-${pad2(nextM)}-${pad2(d.getDate())}`;
  state.year = nextY;
  state.month = nextM;
  state.qaTouchedIds.clear();
  pushNavHistory();

  if (!ensureSchedulesCoverMonth(nextY, nextM)) {
    renderSchedulesTab();
  }
}

export function handleListMonthShift(deltaMonths) {
  const [curY, curM] = state.listBaseDate.split('-').map(Number);
  const d = new Date(curY, curM - 1 + deltaMonths, 1);
  const nextY = d.getFullYear();
  const nextM = d.getMonth() + 1;
  const targetYm = ymKey(nextY, nextM);
  const todayStr = getTodayKstStr();
  state.listBaseDate = targetYm === todayStr.slice(0, 7) ? todayStr : `${targetYm}-01`;
  state.year = nextY;
  state.month = nextM;
  state.qaTouchedIds.clear();
  pushNavHistory();

  if (!ensureSchedulesCoverMonth(nextY, nextM)) {
    renderSchedulesTab();
  }
}

export function handleWeekShift(deltaWeeks) {
  const nextStr = shiftDateStr(state.weekBaseDate || getTodayKstStr(), deltaWeeks * 7);
  state.weekBaseDate = nextStr;
  const [nextY, nextM] = nextStr.split('-').map(Number);
  state.year = nextY;
  state.month = nextM;
  pushNavHistory();
  const wkDates = getWeekDates(nextStr);
  if (!ensureSchedulesCoverRange(wkDates[0], wkDates[6])) {
    renderSchedulesTab();
  }
}

// 상단 헤더 · 데스크톱 탭 바 · 각 탭 고정 헤더 실제 높이 동적 계산

// =========================================================
// [v100] 모바일 전용 상단 날짜/컨트롤 고정 바 스마트 자동 숨김 · 즉각 복귀
//        (PC > 960px에서는 완전 미동작, 스크롤 내릴 때 숨김 / 그 자리에서 아래로 스와이프 시 즉시 복귀)
// =========================================================
let mobileStickyLastTop = 0;
let mobileStickyDirDelta = 0;
let mobileStickyHidden = false;
let mobileStickySuppressUntil = 0;

function getActiveMobileStickyHeight() {
  const activeSec = $(`tab-${state.activeTab}`);
  if (!activeSec || activeSec.classList.contains('hidden')) return 96;
  const heads = activeSec.querySelectorAll('.sched-sticky-bar, .tab-sticky-head');
  for (const h of heads) {
    if (h.offsetHeight > 0) return Math.round(h.getBoundingClientRect().height);
  }
  return 96;
}

function setMobileStickyHiddenState(hidden) {
  const next = Boolean(hidden);
  if (mobileStickyHidden === next) return;
  mobileStickyHidden = next;
  const appEl = $('appScreen');
  if (appEl) {
    appEl.classList.toggle('mobile-sticky-hidden', next);
  }
}

export function suppressMobileStickyAutoToggle(ms = 360) {
  mobileStickySuppressUntil = Math.max(mobileStickySuppressUntil, Date.now() + Math.max(0, ms));
  const mainEl = getMainScrollEl();
  mobileStickyLastTop = mainEl ? Math.max(0, mainEl.scrollTop) : 0;
  mobileStickyDirDelta = 0;
}

export function resetMobileStickyHeader({ suppressMs = 260 } = {}) {
  setMobileStickyHiddenState(false);
  suppressMobileStickyAutoToggle(suppressMs);
}

export function handleMobileStickyScroll() {
  const mainEl = getMainScrollEl();
  if (!mainEl) return;

  // PC 환경(> 960px)에서는 절대 숨기지 않음
  if (window.innerWidth > 960) {
    setMobileStickyHiddenState(false);
    mobileStickyLastTop = Math.max(0, mainEl.scrollTop);
    mobileStickyDirDelta = 0;
    return;
  }

  const curTop = Math.max(0, mainEl.scrollTop);

  // 모달·오버레이가 열려 있거나 프로그래밍 스크롤 보호 시간이면 기준점만 갱신
  if (document.body.classList.contains('modal-open') || Date.now() < mobileStickySuppressUntil) {
    mobileStickyLastTop = curTop;
    mobileStickyDirDelta = 0;
    return;
  }

  // 필터 패널 열림 또는 고정 헤더 내부 입력창 포커스 중에는 항상 표시 유지
  const filterOpen = state.activeTab === 'schedules' && !$('filtersBox')?.classList.contains('hidden');
  const activeEl = document.activeElement;
  const focusedInSticky = Boolean(activeEl && typeof activeEl.closest === 'function' && activeEl.closest('.sched-sticky-bar, .tab-sticky-head'));
  if (filterOpen || focusedInSticky) {
    setMobileStickyHiddenState(false);
    mobileStickyLastTop = curTop;
    mobileStickyDirDelta = 0;
    return;
  }

  const stickyH = getActiveMobileStickyHeight();
  const maxScroll = Math.max(0, mainEl.scrollHeight - mainEl.clientHeight);

  // 스크롤 여유가 거의 없거나 최상단 영역이면 항상 표시 (빈 여백 방지)
  if (maxScroll < stickyH + 36 || curTop <= Math.max(24, Math.round(stickyH * 0.45))) {
    setMobileStickyHiddenState(false);
    mobileStickyLastTop = curTop;
    mobileStickyDirDelta = 0;
    return;
  }

  const dy = curTop - mobileStickyLastTop;
  mobileStickyLastTop = curTop;
  if (Math.abs(dy) < 1) return;

  // iOS Safari 최하단 바운스 시 반동으로 헤더가 튀어나오는 현상 차단
  const atBottomEdge = curTop >= maxScroll - 14;
  if (atBottomEdge && dy < 0) {
    mobileStickyDirDelta = 0;
    return;
  }

  // 방향이 바뀌면 누적 이동량 리셋
  if ((dy > 0 && mobileStickyDirDelta < 0) || (dy < 0 && mobileStickyDirDelta > 0)) {
    mobileStickyDirDelta = dy;
  } else {
    mobileStickyDirDelta += dy;
  }

  if (mobileStickyDirDelta >= 22 && curTop >= stickyH + 12) {
    // 아래로 스크롤(화면 올리기): 실제 콘텐츠가 상단에 도달한 뒤 자연스럽게 숨김
    setMobileStickyHiddenState(true);
    mobileStickyDirDelta = 0;
  } else if (mobileStickyDirDelta <= -10) {
    // 그 자리에서 아래로 스와이프(위로 스크롤): 맨 위까지 가지 않아도 즉시 자연스럽게 복귀
    setMobileStickyHiddenState(false);
    mobileStickyDirDelta = 0;
  }
}

export function updateStickyBarStuck() {
  const mainEl = getMainScrollEl();
  const scrolled = mainEl ? mainEl.scrollTop > 4 : (window.scrollY || 0) > 4;
  const tabsBar = $('desktopTabsBar');
  if (tabsBar) {
    tabsBar.classList.toggle('is-stuck', scrolled);
  }
  document.querySelectorAll('.sched-sticky-bar, .tab-sticky-head').forEach((el) => {
    if (el.offsetHeight === 0) return;
    el.classList.toggle('is-stuck', scrolled);
  });
  handleMobileStickyScroll();
}

const lastStickyCssVars = { topbar: -1, tabs: -1, nav: -1, bar: -1, thead: -1 };
let stickyOffsetRafId = 0;

function applyStickyOffsetsNow() {
  if (window.innerWidth > 960) {
    setMobileStickyHiddenState(false);
  }
  const topbar = document.querySelector('.topbar');
  const tabsBar = $('desktopTabsBar');
  const bar = $('schedStickyBar');
  const thead = document.querySelector('#scheduleTable thead');

  // 1) 모든 DOM 레이아웃 읽기를 한 번에 일괄 수행 (Forced Reflow 방지)
  const topbarH = topbar && topbar.offsetHeight > 0 ? Math.round(topbar.getBoundingClientRect().height) : 0;
  const tabsH = tabsBar && tabsBar.offsetHeight > 0 ? Math.round(tabsBar.getBoundingClientRect().height) : 0;
  const barH = bar && bar.offsetHeight > 0 ? Math.round(bar.getBoundingClientRect().height) : 0;
  const theadH = thead && thead.offsetHeight > 0 ? Math.round(thead.getBoundingClientRect().height) : 0;

  // 2) 변경된 CSS 변수만 선택적으로 쓰기
  const rootStyle = document.documentElement.style;
  if (topbarH > 0 && lastStickyCssVars.topbar !== topbarH) {
    lastStickyCssVars.topbar = topbarH;
    rootStyle.setProperty('--topbar-h', `${topbarH}px`);
  }
  if (lastStickyCssVars.tabs !== tabsH) {
    lastStickyCssVars.tabs = tabsH;
    rootStyle.setProperty('--tabs-h', `${tabsH}px`);
  }
  const navH = topbarH + tabsH;
  if (lastStickyCssVars.nav !== navH) {
    lastStickyCssVars.nav = navH;
    rootStyle.setProperty('--nav-h', `${navH}px`);
  }
  if (barH > 0 && lastStickyCssVars.bar !== barH) {
    lastStickyCssVars.bar = barH;
    rootStyle.setProperty('--sched-sticky-h', `${barH}px`);
  }
  if (theadH > 0 && lastStickyCssVars.thead !== theadH) {
    lastStickyCssVars.thead = theadH;
    rootStyle.setProperty('--thead-h', `${theadH}px`);
  }
  updateStickyBarStuck();
}

export function updateStickyOffsets() {
  if (stickyOffsetRafId) return;
  stickyOffsetRafId = requestAnimationFrame(() => {
    stickyOffsetRafId = 0;
    applyStickyOffsetsNow();
  });
}

// PC 호버 & 모바일 탭 공용 플로팅 툴팁 (부서 칩 + 캘린더 일자 미리보기)
export const floatingTip = document.createElement('div');

floatingTip.className = 'floating-tooltip hidden';

document.body.appendChild(floatingTip);

function clearCalTipTimer() {
  if (appRuntime.calTipTimer) {
    clearTimeout(appRuntime.calTipTimer);
    appRuntime.calTipTimer = null;
  }
  appRuntime.pendingCalTipCell = null;
}

function formatCalTipAssignSummary(s) {
  if (s.assignments) {
    const names = new Set();
    for (const dept of DEPT_TASKS) {
      const dData = s.assignments[dept.key];
      if (!dData) continue;
      for (const task of dept.tasks) {
        const td = dData[task.key];
        if (td && !td.none && Array.isArray(td.members)) {
          for (const m of td.members) names.add(m);
        }
      }
    }
    if (names.size > 0) {
      const arr = Array.from(names);
      const text = arr.length > 3 ? `${arr.slice(0, 3).join(', ')} 외 ${arr.length - 3}명` : arr.join(', ');
      return { text, cls: '' };
    }
  }
  if ((s.managers || []).length > 0) {
    const arr = s.managers;
    const text = arr.length > 3 ? `${arr.slice(0, 3).join(', ')} 외 ${arr.length - 3}명` : arr.join(', ');
    return { text, cls: '' };
  }
  if (s.visibility === 'private') {
    return { text: `${s.createdByName || '개인'} · 비공개`, cls: 'is-info' };
  }
  if (isAttendanceSchedule(s)) {
    return { text: '근태', cls: 'is-info' };
  }
  if (isInfoOnly(s)) {
    return { text: '정보 확인용', cls: 'is-info' };
  }
  return { text: '미배정', cls: 'is-unassigned' };
}

export function showDeptTooltip(chip) {
  if (!chip) return;
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip !== chip && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeCalTipCell = null;
  appRuntime.activeTipChip = chip;
  floatingTip.classList.remove('is-cal-preview', 'is-changes-tip', 'is-busy-tip', 'is-busy-confirm', 'is-conflict-tip', 'is-status-tip', 'is-veh-tip');
  try {
    const rows = JSON.parse(chip.dataset.deptTip || '[]');
    floatingTip.innerHTML = rows
      .map((r) => {
        const parts = [];
        if (r.internal.length > 0) {
          parts.push(`<span>${esc(r.internal.join(', '))}</span>`);
          if (r.vehicle) {
            parts.push(`<span class="tip-vehicle-badge">${esc(r.vehicle)}</span>`);
          }
        }
        if (r.external.length > 0) {
          parts.push(`<span class="tip-ext-text">${esc(r.external.join(', '))}</span>`);
          if (r.internal.length === 0 && r.vehicle) {
            parts.push(`<span class="tip-vehicle-badge">${esc(r.vehicle)}</span>`);
          }
        }
        return `<div class="tip-row"><span class="tip-task">${esc(r.task)}</span><span class="tip-members">${parts.join('')}</span></div>`;
      })
      .join('');
  } catch (_) {
    floatingTip.textContent = chip.dataset.deptTip || '';
  }
  floatingTip.classList.remove('hidden');
  const rect = chip.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rawTop = rect.top - tipRect.height - 8 > 8 ? rect.top - tipRect.height - 8 : rect.bottom + 8;
  const top = Math.max(8, Math.min(rawTop, vh - tipRect.height - 8));
  const left = Math.max(8, Math.min(rect.right - tipRect.width, vw - tipRect.width - 8));
  floatingTip.style.top = `${Math.round(top)}px`;
  floatingTip.style.left = `${Math.round(left)}px`;
}

export function showCalDayTooltip(cell) {
  if (!cell || window.innerWidth <= 960 || document.body.classList.contains('modal-open')) return;
  const dateStr = cell.dataset.selectDate;
  if (!dateStr) return;
  const rawItems = state.calDayMap.get(dateStr) || [];
  if (rawItems.length === 0) return;

  const sorted = [...rawItems].sort((a, b) => {
    const rankA = isAttendanceSchedule(a) ? 2 : isInfoOnly(a) ? 1 : 0;
    const rankB = isAttendanceSchedule(b) ? 2 : isInfoOnly(b) ? 1 : 0;
    if (rankA !== rankB) return rankA - rankB;
    return `${a.startTime || ''}`.localeCompare(`${b.startTime || ''}`);
  });

  const d = new Date(`${dateStr}T00:00:00+09:00`);
  const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
  const dowIdx = isNaN(d.getTime()) ? -1 : d.getDay();
  const dow = dowIdx >= 0 ? ` (${dowNames[dowIdx]})` : '';
  const dowCls = dowIdx === 0 ? 'is-sun' : dowIdx === 6 ? 'is-sat' : '';
  const [, mm, dd] = dateStr.split('-');
  const diff = getDdayDiff(dateStr);
  const ddayHtml = diff === 0
    ? '<span class="cal-tip-dday is-today">오늘</span>'
    : diff === 1
      ? '<span class="cal-tip-dday is-soon">내일</span>'
      : diff !== null && diff > 1 && diff <= 7
        ? `<span class="cal-tip-dday">D-${diff}</span>`
        : '';

  const MAX_TIP_ITEMS = 10;
  const shown = sorted.slice(0, MAX_TIP_ITEMS);
  const remain = sorted.length - shown.length;

  const listHtml = shown.map((s) => {
    const theme = getArtistTheme(s);
    const conf = state.calConflictsMap.get(s.id);
    const assign = formatCalTipAssignSummary(s);
    const tags = [];
    if (isCancelledSchedule(s)) tags.push(`<span class="cal-tip-tag is-cancel">${s.daouDeleted ? '다우 취소' : '취소'}</span>`);
    if (s.visibility === 'private') tags.push('<span class="cal-tip-tag is-priv">비공개</span>');
    if (conf) tags.push('<span class="cal-tip-tag is-conf">충돌</span>');
    if (String(s.memo || '').trim()) tags.push('<span class="cal-tip-tag">메모</span>');
    return `
      <div class="cal-tip-item ${isCancelledSchedule(s) ? 'is-cancelled' : ''}" style="--tip-accent:${theme.accent};">
        <div class="cal-tip-item-top">
          <span class="cal-tip-time">${esc(timeLabel(s))}</span>
          ${tags.join('')}
        </div>
        <div class="cal-tip-title">${esc(formatDisplayTitle(s))}</div>
        <div class="cal-tip-meta ${assign.cls}">${esc(assign.text)}</div>
      </div>
    `;
  }).join('');

  if (appRuntime.activeTipChip && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeTipChip = null;
  appRuntime.activeCalTipCell = cell;
  floatingTip.classList.remove('is-busy-tip', 'is-busy-confirm', 'is-changes-tip', 'is-conflict-tip', 'is-status-tip', 'is-veh-tip');
  floatingTip.classList.add('is-cal-preview');
  floatingTip.innerHTML = `
    <div class="cal-tip-head">
      <span class="cal-tip-date ${dowCls}">${Number(mm)}.${pad2(Number(dd))}${dow}</span>
      ${ddayHtml}
      <span class="cal-tip-count">${sorted.length}건</span>
    </div>
    <div class="cal-tip-list">${listHtml}</div>
    ${remain > 0 ? `<div class="cal-tip-more">+${remain}건 더 있음 · 클릭하여 전체 보기</div>` : ''}
  `;
  floatingTip.classList.remove('hidden');

  const rect = cell.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const margin = 10;

  let left;
  if (rect.right + 10 + tipRect.width <= vw - margin) {
    left = rect.right + 10;
  } else if (rect.left - 10 - tipRect.width >= margin) {
    left = rect.left - 10 - tipRect.width;
  } else {
    left = Math.min(Math.max(margin, rect.left + (rect.width - tipRect.width) / 2), vw - tipRect.width - margin);
  }

  const top = Math.min(
    Math.max(margin, rect.top - 4),
    Math.max(margin, vh - tipRect.height - margin)
  );
  floatingTip.style.top = `${top}px`;
  floatingTip.style.left = `${left}px`;
}

export function hideDeptTooltip() {
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeTipChip = null;
  appRuntime.activeCalTipCell = null;
  floatingTip.classList.add('hidden');
  floatingTip.classList.remove('is-cal-preview', 'is-busy-confirm', 'is-changes-tip', 'is-busy-tip', 'is-conflict-tip', 'is-status-tip', 'is-veh-tip');
}



export function showStatusTooltip(el) {
  if (!el) return;
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip !== el && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeCalTipCell = null;
  appRuntime.activeTipChip = el;
  floatingTip.classList.remove('is-cal-preview', 'is-changes-tip', 'is-busy-tip', 'is-busy-confirm', 'is-conflict-tip', 'is-veh-tip');
  floatingTip.classList.add('is-status-tip');
  try {
    const data = JSON.parse(el.dataset.statusTip || '{}');
    const isNone = data.kind === 'none';
    const rows = Array.isArray(data.rows) ? data.rows : [];
    const headCls = isNone ? 'is-none' : 'is-need';
    const rowsHtml = rows.map((r) => `
      <div class="tip-status-row">
        <span class="tip-status-dept"><i class="dsc-dot dept-${esc(r.deptKey || 'management')}" aria-hidden="true"></i>${esc(r.deptLabel || '')}</span>
        <span class="tip-status-detail">${esc(r.detail || '')}</span>
      </div>
    `).join('');
    floatingTip.innerHTML = `
      <div class="tip-status-head ${headCls}">${esc(data.label || (isNone ? '배정 없음 확정' : '담당자 배정 필요'))}</div>
      ${rowsHtml}
    `;
  } catch (_) {
    floatingTip.textContent = el.textContent || '';
  }
  floatingTip.classList.remove('hidden');
  const rect = el.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rawTop = rect.top - tipRect.height - 8 > 8 ? rect.top - tipRect.height - 8 : rect.bottom + 8;
  const top = Math.max(8, Math.min(rawTop, vh - tipRect.height - 8));
  const left = Math.max(8, Math.min(rect.right - tipRect.width, vw - tipRect.width - 8));
  floatingTip.style.top = `${Math.round(top)}px`;
  floatingTip.style.left = `${Math.round(left)}px`;
}

export function showConflictTooltip(el) {
  if (!el) return;
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip !== el && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeCalTipCell = null;
  appRuntime.activeTipChip = el;
  floatingTip.classList.remove('is-cal-preview', 'is-changes-tip', 'is-busy-tip', 'is-busy-confirm', 'is-status-tip', 'is-veh-tip');
  floatingTip.classList.add('is-conflict-tip');
  try {
    const data = JSON.parse(el.dataset.conflictTip || '{}');
    const items = Array.isArray(data.items) ? data.items : [];
    const rowsHtml = items.map((reason) => {
      const str = String(reason || '');
      const sepIdx = str.indexOf(': ');
      if (sepIdx > 0) {
        const who = str.slice(0, sepIdx);
        const detail = str.slice(sepIdx + 2);
        return `<div class="tip-conflict-row"><span class="tip-conflict-who">${esc(who)}</span><span class="tip-conflict-detail">${esc(detail)}</span></div>`;
      }
      return `<div class="tip-conflict-row"><span class="tip-conflict-detail">${esc(str)}</span></div>`;
    }).join('');
    const headSub = data.date ? `${esc(data.date)} · ` : '';
    floatingTip.innerHTML = `
      <div class="tip-conflict-head">${headSub}충돌 내역 (${items.length}건)</div>
      ${rowsHtml}
    `;
  } catch (_) {
    floatingTip.textContent = '동일 시간대 인원·차량 충돌';
  }
  floatingTip.classList.remove('hidden');
  const rect = el.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rawTop = rect.top - tipRect.height - 8 > 8 ? rect.top - tipRect.height - 8 : rect.bottom + 8;
  const top = Math.max(8, Math.min(rawTop, vh - tipRect.height - 8));
  const left = Math.max(8, Math.min(rect.right - tipRect.width, vw - tipRect.width - 8));
  floatingTip.style.top = `${Math.round(top)}px`;
  floatingTip.style.left = `${Math.round(left)}px`;
}


export function showBusyTooltip(el, { mobileConfirmHint = false } = {}) {
  if (!el) return;
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip !== el && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeCalTipCell = null;
  appRuntime.activeTipChip = el;
  floatingTip.classList.remove('is-cal-preview', 'is-changes-tip', 'is-conflict-tip', 'is-status-tip', 'is-veh-tip');
  floatingTip.classList.add('is-busy-tip');
  floatingTip.classList.toggle('is-busy-confirm', Boolean(mobileConfirmHint));
  if (mobileConfirmHint && el.classList) {
    el.classList.add('is-busy-preview');
  }
  try {
    const data = JSON.parse(el.dataset.busyTip || '{}');
    const attList = Array.isArray(data.attendance) ? data.attendance : [];
    const items = Array.isArray(data.items) ? data.items : [];
    const sections = [];

    if (attList.length > 0) {
      const targetName = String(data.name || '').trim();
      const attRows = attList
        .map(
          (a) =>
            `<div class="tip-att-row"><span class="tip-att-badge is-${esc(a.tone || 'half')}">${esc(a.shortLabel || '근태')}</span><span class="tip-att-title">${esc(targetName || a.label || '')}</span></div>`
        )
        .join('');
      sections.push(`
        <div class="tip-att-section">
          <div class="tip-att-head">${esc(data.date || '')} 근태</div>
          ${attRows}
        </div>
      `);
    }

    if (items.length > 0) {
      const rows = items
        .map(
          (it) =>
            `<div class="tip-change-row"><span class="tip-change-date">${esc(it.time)}</span><span class="tip-change-title">${esc(it.title)}</span></div>`
        )
        .join('');
      sections.push(`
        <div class="tip-busy-section">
          <div class="tip-busy-head">${esc(data.date || '')} ${esc(data.name || '')} 당일 기배정</div>
          ${rows}
        </div>
      `);
    }

    const hintHtml = mobileConfirmHint
      ? '<div class="tip-confirm-hint">한 번 더 누르면 이 일정에 배정됩니다</div>'
      : '';
    floatingTip.innerHTML = `${sections.join('')}${hintHtml}`;
  } catch (_) {
    floatingTip.textContent = '당일 근태/일정 참고';
  }
  floatingTip.classList.remove('hidden');
  const rect = el.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const rawTop = rect.top - tipRect.height - 8 > 8 ? rect.top - tipRect.height - 8 : rect.bottom + 8;
  const top = Math.max(8, Math.min(rawTop, vh - tipRect.height - 8));
  const left = Math.max(8, Math.min(rect.left + rect.width / 2 - tipRect.width / 2, vw - tipRect.width - 8));
  floatingTip.style.top = `${Math.round(top)}px`;
  floatingTip.style.left = `${Math.round(left)}px`;
}

export function showMyChangesTooltip(el) {
  if (!el || appRuntime.myChangesExpanded) return;
  const entries = getMyChangedScheduleEntries();
  if (entries.length === 0) return;
  clearCalTipTimer();
  if (appRuntime.activeTipChip && appRuntime.activeTipChip !== el && appRuntime.activeTipChip.classList) {
    appRuntime.activeTipChip.classList.remove('is-busy-preview');
  }
  appRuntime.activeCalTipCell = null;
  appRuntime.activeTipChip = el;
  floatingTip.classList.remove('is-cal-preview', 'is-busy-confirm', 'is-busy-tip', 'is-conflict-tip', 'is-status-tip', 'is-veh-tip');
  floatingTip.classList.add('is-changes-tip');

  const rows = entries.map(({ schedule: s, info }) => {
    const dt = formatShortDateLabel(s.date);
    const pillCls = info.type === 'new' ? 'is-new' : 'is-changed';
    return `
      <div class="tip-change-row">
        <span class="tip-change-pill ${pillCls}">${esc(info.label)}</span>
        <span class="tip-change-date">${esc(dt)}</span>
        <span class="tip-change-title">${esc(formatDisplayTitle(s))}</span>
      </div>
    `;
  }).join('');

  floatingTip.innerHTML = `
    <div class="tip-change-head">내 일정 변경 내역 (${entries.length}건)</div>
    ${rows}
  `;
  floatingTip.classList.remove('hidden');
  const rect = el.getBoundingClientRect();
  const tipRect = floatingTip.getBoundingClientRect();
  const rawTop = rect.bottom + 8 + tipRect.height < window.innerHeight - 8
    ? rect.bottom + 8
    : rect.top - tipRect.height - 8;
  const top = Math.max(8, Math.min(rawTop, window.innerHeight - tipRect.height - 8));
  const left = Math.max(8, Math.min(rect.left, window.innerWidth - tipRect.width - 8));
  floatingTip.style.top = `${Math.round(top)}px`;
  floatingTip.style.left = `${Math.round(left)}px`;
}

// 모바일 좌우 스와이프로 탭 자연스럽게 전환 (가로 스크롤 영역 자동 보호)
export function isInsideHorizontalScroller(target) {
  if (!target || typeof target.closest !== 'function') return false;
  if (target.closest('.quick-chips, .impersonate-chips, .annual-chip-group, .week-mobile-strip, .table-wrap, .vb-week-wrap, .annual-matrix-wrap, .annual-cat-table-wrap, input, select, textarea, .modal-backdrop')) {
    return true;
  }
  let el = target;
  while (el && el !== document.body && el !== document.documentElement) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const ox = getComputedStyle(el).overflowX;
      if (ox === 'auto' || ox === 'scroll') return true;
    }
    el = el.parentElement;
  }
  return false;
}

