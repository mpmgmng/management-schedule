// MPMG MUSIC Schedule v55 — views-manage.js

import {
  $,
  ARTIST_SUMMARY_ORDER,
  COPY_ICON_SVG,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  INFO_ONLY_CATEGORIES,
  ROLE_LABELS,
  TEAM_META,
  state,
} from './firebase-state.js?v=93';
import {
  canAssignAllDepartments,
  canAssignSchedules,
  canMarkOtherDeptsNone,
  dateBadgeHtml,
  esc,
  formatDisplayTitle,
  formatShortDateLabel,
  formatShortTimestamp,
  getArtistDisplayName,
  getArtistTheme,
  getAssignableStaff,
  getEffectiveUser,
  getTodayKstStr,
  getMemberBusyMapForDate,
  getTaskCustomText,
  getTaskExtraOptions,
  getTaskMemberOptions,
  getVehicleUsageMapForDate,
  getVehiclesForDept,
  getVisibleSchedules,
  hasAnyAssignment,
  isAdminRole,
  isMemberConflictApplicable,
  isCancelledSchedule,
  isAllDeptsMarkedNone,
  isInfoOnly,
  isTaskEffectivelyNone,
  isDesignerStaff,
  isStylistStaff,
  memoIndicatorHtml,
  monthNavHtml,
  renderGroupedDetailList,
  syncAllMonthLabels,
  ymKey,
} from './utils.js?v=93';
import { ensureVehicleLoansSubscribed, isUsageAllDay } from './data-sync.js?v=93';
import { getTeamSortedMembers, timeLabel } from './views-schedule.js?v=93';
import { syncMobileSelectTriggers } from './modals.js?v=93';

export function renderManagersTab() {
  const curUser = getEffectiveUser();
  const ym = ymKey(state.year, state.month);
  syncAllMonthLabels();
  const visible = getVisibleSchedules().filter((s) => !isCancelledSchedule(s) && s.date.startsWith(ym));

  const staffEntries = getAssignableStaff().filter((s) => !isDesignerStaff(s) || visible.some((it) => (it.managers || []).includes(s.name)));
  const detailPanel = $('managerDetailPanel');

  if (state.selectedManagerDetail) {
    const targetName = state.selectedManagerDetail;
    const targetStaff = staffEntries.find((st) => st.name === targetName);
    const tTeam = targetStaff ? TEAM_META[targetStaff.team || 'none'] : null;
    const tTeamHtml = tTeam ? `<span class="uc-team ${tTeam.cls}">${esc(tTeam.label)}</span>` : '';
    const mine = visible
      .filter((s) => (s.managers || []).includes(targetName))
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

    detailPanel.classList.remove('hidden');
    detailPanel.innerHTML = `
      <div class="tab-sticky-head">
        <div class="panel-head-inline">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${tTeamHtml}
            <strong>${esc(targetName)} 님 배정 스케줄</strong>
            <span class="badge badge-artist">${mine.length}건</span>
          </div>
          <div class="panel-head-actions">
            ${monthNavHtml(state.year, state.month)}
            <button type="button" class="btn-briefing-copy is-header-icon" data-copy-manager-briefing="${esc(targetName)}" title="${esc(targetName)} 님 월간 배정 스케줄 복사" aria-label="배정 스케줄 복사">${COPY_ICON_SVG}</button>
            <button type="button" class="btn btn-sm" data-close-manager-detail>닫기</button>
          </div>
        </div>
      </div>
      ${renderGroupedDetailList(mine)}
    `;
  } else {
    detailPanel.classList.add('hidden');
    detailPanel.innerHTML = '';
  }

  const baseTeams = [
    { key: 'management', label: '매니지먼트' },
    { key: 'creative', label: '크리에이티브' },
    { key: 'marketing', label: '마케팅' },
    { key: 'anr', label: 'A&R' },
    { key: 'none', label: 'MPMG MUSIC' },
  ];
  const myTeamKey = curUser?.team && curUser.team !== 'none' ? curUser.team : '';
  const orderedTeams = myTeamKey
    ? [
        ...baseTeams.filter((t) => t.key === myTeamKey),
        ...baseTeams.filter((t) => t.key !== myTeamKey),
      ]
    : baseTeams;
  const teamOrder = [{ key: 'all', label: '전체 팀' }, ...orderedTeams];

  $('managerTeamChips').innerHTML = teamOrder.map((t) => {
    const count = t.key === 'all'
      ? staffEntries.length
      : staffEntries.filter((st) => (st.team || 'none') === t.key).length;
    if (t.key !== 'all' && count === 0) return '';
    const tCls = TEAM_META[t.key]?.cls || '';
    const dotHtml = tCls ? `<span class="chip-team-dot ${tCls}"></span>` : '';
    return `<button type="button" class="chip ${tCls ? `team-chip-${t.key}` : ''} ${state.managerTeamFilter === t.key ? 'active' : ''}" data-mgr-team-filter="${t.key}">${dotHtml}${esc(t.label)} (${count})</button>`;
  }).join('');

  const groupsToRender = state.managerTeamFilter === 'all'
    ? teamOrder.filter((t) => t.key !== 'all')
    : teamOrder.filter((t) => t.key === state.managerTeamFilter);

  const mgrRoleOrder = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };
  const sectionsHtml = groupsToRender.map((grp) => {
    const members = staffEntries
      .filter((st) => (st.team || 'none') === grp.key)
      .sort((a, b) => {
        const ra = mgrRoleOrder[a.role] ?? 9;
        const rb = mgrRoleOrder[b.role] ?? 9;
        if (ra !== rb) return ra - rb;
        return a.name.localeCompare(b.name, 'ko');
      });
    if (members.length === 0) return '';

    const teamMeta = TEAM_META[grp.key];
    const cards = members.map((st) => {
      const name = st.name;
      const isMe = Boolean(curUser && st.email.toLowerCase() === curUser.email.toLowerCase());
      const mine = visible.filter((s) => (s.managers || []).includes(name));
      const weekendDates = new Set(
        mine
          .map((s) => s.date)
          .filter((ds) => {
            const day = new Date(`${ds}T00:00:00+09:00`).getDay();
            return day === 0 || day === 6;
          })
      );
      const weekendCount = weekendDates.size;
      const weekdayJobs = mine.filter((s) => {
        const day = new Date(`${s.date}T00:00:00+09:00`).getDay();
        return day !== 0 && day !== 6;
      }).length;

      let condBadge = '';
      if (weekendCount >= 3 || mine.length >= 15) {
        condBadge = '<span class="cond-pill is-high">컨디션 주의</span>';
      } else if (mine.length > 0) {
        condBadge = '<span class="cond-pill is-ok">여유</span>';
      }

      const isSelected = state.selectedManagerDetail === name;
      return `
        <button type="button" class="stat-card ${isMe ? 'is-me' : ''} ${isSelected ? 'is-selected' : ''}" style="text-align:left;cursor:pointer;" data-select-manager="${esc(name)}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
            <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <strong>${esc(name)}</strong>
              ${st.role === 'subadmin' ? '<span class="mgr-role-tag is-admin">부관리자</span>' : (st.role === 'lead' || st.role === 'manager') ? '<span class="mgr-role-tag is-lead">LEADER</span>' : ''}
              ${isMe ? '<span class="me-badge">나</span>' : ''}
            </div>
            <span class="badge badge-artist">총 ${mine.length}건</span>
          </div>
          <div class="mgr-cond-metrics">
            <span class="cond-pill">평일 ${weekdayJobs}건</span>
            <span class="cond-pill ${weekendCount > 0 ? 'is-weekend' : ''}">주말 근무 ${weekendCount}일</span>
            ${condBadge}
          </div>
        </button>
      `;
    }).join('');

    return `
      <div class="team-section-group">
        <div class="team-section-head">
          ${teamMeta ? `<span class="uc-team ${teamMeta.cls}">${esc(teamMeta.label)}</span>` : `<span class="badge badge-info">${esc(grp.label)}</span>`}
          <span style="font-size:12px;font-weight:700;color:var(--muted);">${members.length}명</span>
        </div>
        <div class="stat-card-grid">${cards}</div>
      </div>
    `;
  }).filter(Boolean).join('');

  $('managerStatsGrid').innerHTML =
    sectionsHtml || '<div style="color:var(--muted);padding:16px 0;">등록된 직원이 없습니다.</div>';
}

export function getDeptTaskCompletion(s, dept) {
  const requiredTasks = dept.tasks.filter((t) => !t.optional);
  let done = 0;
  const total = requiredTasks.length;
  const deptData = s.assignments?.[dept.key];
  for (const t of requiredTasks) {
    const td = deptData?.[t.key];
    const hasLegacy =
      !s.assignments && dept.key === 'management' && t.key === 'field' && (s.managers || []).length > 0;
    if (isTaskEffectivelyNone(deptData, dept.key, t.key) || (Array.isArray(td?.members) && td.members.length > 0) || Boolean(getTaskCustomText(td)) || hasLegacy) {
      done++;
    }
  }
  return { done, total, isComplete: done === total };
}

export function renderQuickAssignTab() {
  ensureVehicleLoansSubscribed();
  const user = getEffectiveUser();
  const ym = ymKey(state.year, state.month);
  const visible = getVisibleSchedules()
    .filter((s) => !isCancelledSchedule(s) && s.visibility !== 'private' && s.date.startsWith(ym) && !isInfoOnly(s))
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  syncAllMonthLabels();

  const restrictToOwnTeam =
    !canAssignAllDepartments(user) &&
    Boolean(user?.team && DEPT_TASKS.some((d) => d.key === user.team));

  const availableDepts = restrictToOwnTeam
    ? DEPT_TASKS.filter((d) => d.key === user.team)
    : DEPT_TASKS;

  if (!availableDepts.some((d) => d.key === state.quickAssignDept)) {
    state.quickAssignDept = availableDepts[0].key;
  }
  const activeDept = availableDepts.find((d) => d.key === state.quickAssignDept) || availableDepts[0];
  const deptMembers = getTeamSortedMembers(activeDept.key);

  const todayStr = getTodayKstStr();
  let pendingCount = 0;
  let doneCount = 0;
  for (const s of visible) {
    const st = getDeptTaskCompletion(s, activeDept);
    if (st.isComplete) {
      doneCount++;
    } else if (s.date >= todayStr) {
      // [v74] 이미 지난 날짜의 미배정 건은 빠른 배정 미완료 집계/목록에서 제외
      pendingCount++;
    }
  }

  const hasTouchedCompleted = visible.some(
    (s) => s.date >= todayStr && state.qaTouchedIds.has(s.id) && getDeptTaskCompletion(s, activeDept).isComplete
  );

  $('quickAssignSelectorBar').className = 'qa-top-bar';
  const activeQaFilter = state.quickAssignFilter === 'done' || state.quickAssignFilter === 'all' ? 'done' : 'pending';
  state.quickAssignFilter = activeQaFilter;

  $('quickAssignSelectorBar').innerHTML = `
    <div class="qa-selector-row">
      <span class="qa-selector-label">부서</span>
      ${availableDepts.map((d) => `
        <button type="button" class="chip qa-dept-${esc(d.key)} ${d.key === activeDept.key ? 'active' : ''}" data-qa-dept="${esc(d.key)}"><span class="chip-team-dot team-${esc(d.key)}"></span>${esc(d.label)}</button>
      `).join('')}
    </div>
    <div class="qa-status-controls">
      <button type="button" class="chip ${activeQaFilter === 'pending' ? 'active' : ''}" data-qa-filter="pending">미완료 (${pendingCount})</button>
      <button type="button" class="chip ${activeQaFilter === 'done' ? 'active' : ''}" data-qa-filter="done">완료 (${doneCount})</button>
      ${activeQaFilter === 'pending' && hasTouchedCompleted ? '<button type="button" class="btn btn-sm" data-qa-clear-touched>완료 항목 숨기기</button>' : ''}
    </div>
  `;

  const listToShow = visible.filter((s) => {
    const st = getDeptTaskCompletion(s, activeDept);
    if (activeQaFilter === 'done') {
      return st.isComplete;
    }
    // [v74] 오늘 이전 지난 날짜의 미배정 건은 숨김
    if (s.date < todayStr) return false;
    // 작업 중인 카드는 완료되더라도 즉시 사라지지 않도록 유지
    return !st.isComplete || state.qaTouchedIds.has(s.id);
  });

  if (listToShow.length === 0) {
    $('quickAssignList').innerHTML = `
      <div style="color:var(--muted);font-size:13px;padding:24px 0;text-align:center;">
        ${activeQaFilter === 'done'
          ? `선택 월에 배정 완료된 <strong>${esc(activeDept.label)}</strong> 스케줄이 아직 없습니다.`
          : visible.length === 0
            ? '선택 월에 배정 대상 스케줄이 없습니다.'
            : `선택 월의 예정된 <strong>${esc(activeDept.label)}</strong> 스케줄 배정이 모두 완료되었습니다.`}
      </div>`;
    return;
  }

  // [v88] 카드 루프 진입 전 부서별 직원·차량 목록 1회 사전 계산 (반복 정렬 제거)
  const taskMembersByKey = new Map();
  for (const task of activeDept.tasks) {
    taskMembersByKey.set(task.key, getTaskMemberOptions(activeDept.key, task));
  }
  const deptVehicles = getVehiclesForDept(activeDept.key);

  const cardsHtml = listToShow.map((s) => {
    const theme = getArtistTheme(s);
    const comp = getDeptTaskCompletion(s, activeDept);
    const isPastQa = s.date < todayStr;
    const statusCls = comp.isComplete ? 'is-done' : comp.done > 0 ? 'is-partial' : 'is-pending';
    const isDeptAllNone = comp.isComplete && activeDept.tasks.every((t) => {
      const td = s.assignments?.[activeDept.key]?.[t.key];
      if (t.optional) {
        return !(td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td))));
      }
      return isTaskEffectivelyNone(s.assignments?.[activeDept.key], activeDept.key, t.key);
    });
    const statusText = isDeptAllNone ? '배정 없음' : comp.isComplete ? '완료' : comp.done > 0 ? `${comp.done}/${comp.total}` : '미완료';
    const busyMap = getMemberBusyMapForDate(s.date, s.id);
    const vehUsageMap = getVehicleUsageMapForDate(s.date, s.id);

    const taskRowsHtml = activeDept.tasks.map((task) => {
      const td = s.assignments?.[activeDept.key]?.[task.key] || {};
      const isNone = isTaskEffectivelyNone(s.assignments?.[activeDept.key], activeDept.key, task.key);
      const legacyMembers =
        !s.assignments && activeDept.key === 'management' && task.key === 'field' ? (s.managers || []) : [];
      const selectedSet = new Set(isNone ? [] : (Array.isArray(td.members) ? td.members : legacyMembers));
      const taskMembers = taskMembersByKey.get(task.key) || [];
      const extraOpts = getTaskExtraOptions(task);
      const extraSaved = Array.from(selectedSet).filter(
        (m) => !extraOpts.includes(m) && !taskMembers.includes(m)
      );
      const options = [...taskMembers, ...extraSaved, ...extraOpts];
      const otherTextVal = task.allowCustomText ? getTaskCustomText(td) : '';
      const hasOtherText = Boolean(otherTextVal);
      const hasInternalSelected = !isNone && (Array.from(selectedSet).some((m) => !EXTERNAL_LABELS.has(m)) || hasOtherText);
      const curVehicle = hasInternalSelected ? (td.vehicle || '') : '';
      const vOpts = curVehicle && !deptVehicles.includes(curVehicle) ? [curVehicle, ...deptVehicles] : deptVehicles;

      const pillsHtml = options.map((opt) => {
        const isExt = extraOpts.includes(opt) || EXTERNAL_LABELS.has(opt);
        const isActive = selectedSet.has(opt);
        const busyItems = (!isExt && isMemberConflictApplicable(activeDept.key, task))
          ? (busyMap.get(opt) || []).filter((b) => !(s.artist && b.artist && s.artist === b.artist))
          : [];
        const busyTipAttr = busyItems.length > 0
          ? ` data-busy-tip="${esc(JSON.stringify({ name: opt, date: formatShortDateLabel(s.date), items: busyItems.map((b) => ({ time: b.time, title: b.title })) }))}"`
          : '';
        const busyDot = busyItems.length > 0 ? `<span class="qa-busy-dot">${busyItems.length}</span>` : '';
        return `
          <button type="button" class="qa-pill ${isExt ? 'is-external' : ''} ${isActive ? 'active' : ''} ${busyItems.length > 0 ? 'is-busy' : ''}"
            data-qa-toggle-member="${esc(s.id)}"
            data-qa-dept-key="${esc(activeDept.key)}"
            data-qa-task-key="${esc(task.key)}"
            data-qa-member="${esc(opt)}"${busyTipAttr}>${esc(opt)}${busyDot}</button>
        `;
      }).join('');

      const qaOtherBtnHtml = task.allowCustomText
        ? `
          <button type="button" class="qa-pill is-external is-other-qa ${hasOtherText ? 'active' : ''}"
            data-qa-other-toggle="${esc(s.id)}"
            data-qa-dept-key="${esc(activeDept.key)}"
            data-qa-task-key="${esc(task.key)}">${hasOtherText ? `기타: ${esc(otherTextVal)}` : '기타'}</button>
        `
        : '';

      const qaOtherInputRowHtml = task.allowCustomText
        ? `
          <div class="qa-other-inline-row ${hasOtherText ? '' : 'hidden'}" data-qa-other-row="${esc(s.id)}_${esc(activeDept.key)}_${esc(task.key)}">
            <input type="text" class="input qa-other-input" data-qa-other-input="${esc(s.id)}_${esc(activeDept.key)}_${esc(task.key)}" value="${esc(otherTextVal)}" placeholder="기타 추가지원 내용·이름 입력 후 Enter" maxlength="60" />
            <button type="button" class="btn btn-primary btn-sm qa-other-save-btn" data-qa-other-save="${esc(s.id)}" data-qa-dept-key="${esc(activeDept.key)}" data-qa-task-key="${esc(task.key)}">적용</button>
          </div>
        `
        : '';

      const noneBtnHtml = `
        <button type="button" class="qa-pill is-none ${isNone ? 'active' : ''}"
          data-qa-mark-none="${esc(s.id)}"
          data-qa-dept-key="${esc(activeDept.key)}"
          data-qa-task-key="${esc(task.key)}">없음</button>
      `;

      const vehicleHtml = task.vehicle && hasInternalSelected
        ? `
          <select class="qa-vehicle-select ${curVehicle ? '' : 'is-empty'}"
            data-sheet-title="차량 선택"
            data-qa-vehicle="${esc(s.id)}"
            data-qa-dept-key="${esc(activeDept.key)}"
            data-qa-task-key="${esc(task.key)}"
            aria-label="차량 선택">
            <option value="">차량 없음</option>
            ${vOpts.map((v) => {
              const used = vehUsageMap.get(v) || [];
              const hasAllDayUsed = used.some((u) => isUsageAllDay(u));
              const usedTag = used.length > 0
                ? ` · ${hasAllDayUsed ? '종일 사용중' : '시간 사용중'} (${used[0].artistLabel}${used.length > 1 ? ` 외 ${used.length - 1}` : ''})`
                : '';
              return `<option value="${esc(v)}" ${curVehicle === v ? 'selected' : ''}>${esc(v + usedTag)}</option>`;
            }).join('')}
          </select>
        `
        : '';

      return `
        <div class="qa-task-row">
          <div class="qa-task-label">${esc(task.label)}</div>
          <div class="qa-task-pills">
            ${pillsHtml}
            ${qaOtherBtnHtml}
            ${noneBtnHtml}
            ${vehicleHtml}
            ${qaOtherInputRowHtml}
          </div>
        </div>
      `;
    }).join('');

    return `
      <div class="qa-card ${comp.isComplete ? 'is-done' : ''} ${isPastQa ? 'is-past-qa' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};">
        <div class="qa-card-head">
          <div class="qa-card-head-left">
            <div class="qa-card-meta-line">
              <div class="qa-card-dt-group">
                ${dateBadgeHtml(s.date, true)}
                <span class="qa-card-time">${esc(timeLabel(s))}</span>
              </div>
              <span class="qa-status-tag qa-status-mobile ${statusCls}">${statusText}</span>
            </div>
            <button type="button" class="qa-card-title" data-open-schedule="${esc(s.id)}" title="${esc(formatDisplayTitle(s))}"><span class="qa-card-title-text">${esc(formatDisplayTitle(s))}</span>${memoIndicatorHtml(s)}</button>
          </div>
          <div class="qa-card-head-right">
            <span class="qa-status-tag qa-status-pc ${statusCls}">${statusText}</span>
            ${activeDept.key === 'management' && canMarkOtherDeptsNone(user)
              ? (() => {
                  const others = DEPT_TASKS.filter((d) => d.key !== 'management');
                  const allOthersResolved = others.every((d) =>
                    d.tasks.every((t) => {
                      const td = s.assignments?.[d.key]?.[t.key];
                      return Boolean(isTaskEffectivelyNone(s.assignments?.[d.key], d.key, t.key) || (Array.isArray(td?.members) && td.members.length > 0) || Boolean(getTaskCustomText(td)));
                    })
                  );
                  const anyOtherAssigned = others.some((d) =>
                    d.tasks.some((t) => {
                      const td = s.assignments?.[d.key]?.[t.key];
                      return Boolean(td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td))));
                    })
                  );
                  return allOthersResolved
                    ? `<span class="qa-other-none-done">${anyOtherAssigned ? '타부서 완료' : '타부서 없음'}</span>`
                    : `<button type="button" class="btn btn-sm btn-qa-other-none" data-qa-other-depts-none="${esc(s.id)}" title="수동 배정된 타 부서 인원은 유지하고 빈 업무만 배정 없음 처리">타 부서 없음</button>`;
                })()
              : ''}
            ${!comp.isComplete ? `<button type="button" class="btn btn-sm btn-qa-none" data-qa-all-none="${esc(s.id)}" data-qa-dept-key="${esc(activeDept.key)}">전부 없음</button>` : ''}
            <button type="button" class="btn btn-sm btn-qa-detail" data-open-schedule="${esc(s.id)}">상세</button>
          </div>
        </div>
        <div class="qa-card-body">
          ${taskRowsHtml}
        </div>
      </div>
    `;
  }).join('');

  $('quickAssignList').innerHTML = `<div class="qa-card-list" data-qa-active-dept="${esc(activeDept.key)}">${cardsHtml}</div>`;
  syncMobileSelectTriggers($('quickAssignList'));
}

export function renderArtistsTab() {
  const ym = ymKey(state.year, state.month);
  const visible = getVisibleSchedules().filter((s) => s.date.startsWith(ym));
  const map = new Map();

  syncAllMonthLabels();

  for (const code of ARTIST_SUMMARY_ORDER) map.set(code, []);
  for (const s of visible) {
    if (!map.has(s.artist)) map.set(s.artist, []);
    map.get(s.artist).push(s);
  }

  const detailPanel = $('artistDetailPanel');
  if (state.selectedArtistSummary) {
    const artistCode = state.selectedArtistSummary;
    const artistItems = (map.get(artistCode) || [])
      .slice()
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    const displayName = getArtistDisplayName(artistCode);

    detailPanel.classList.remove('hidden');
    detailPanel.innerHTML = `
      <div class="tab-sticky-head">
        <div class="panel-head-inline">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>${esc(displayName)} 스케줄</strong>
            <span class="badge badge-artist">${artistItems.length}건</span>
          </div>
          <div class="panel-head-actions">
            ${monthNavHtml(state.year, state.month)}
            <button type="button" class="btn-briefing-copy is-header-icon" data-copy-artist-briefing="${esc(artistCode)}" title="${esc(displayName)} 월간 스케줄 복사" aria-label="아티스트 월간 스케줄 복사">${COPY_ICON_SVG}</button>
            <button type="button" class="btn btn-sm" data-close-artist-detail>닫기</button>
          </div>
        </div>
      </div>
      ${renderGroupedDetailList(artistItems)}
    `;
  } else {
    detailPanel.classList.add('hidden');
    detailPanel.innerHTML = '';
  }

  const orderedKeys = [
    ...ARTIST_SUMMARY_ORDER,
    ...Array.from(map.keys()).filter((k) => !ARTIST_SUMMARY_ORDER.includes(k)),
  ];

  const cards = orderedKeys.map((artist) => {
    const list = map.get(artist) || [];
    const active = list.filter((s) => !isCancelledSchedule(s));
    const cancelled = list.length - active.length;
    const infoOnly = INFO_ONLY_CATEGORIES.has(artist);
    const assignable = active.filter((s) => !isInfoOnly(s));
    const assigned = assignable.filter((s) => hasAnyAssignment(s) || isAllDeptsMarkedNone(s)).length;
    const unassigned = assignable.length - assigned;
    const infoCount = active.length - assignable.length;
    const assignPct = assignable.length > 0 ? Math.round((assigned / assignable.length) * 100) : 0;
    const displayName = getArtistDisplayName(artist);
    const theme = getArtistTheme({ artist });
    const isSelected = state.selectedArtistSummary === artist;

    const metricsHtml = infoOnly
      ? `
        <span class="artist-metric-pill">참고 일정 ${active.length}건</span>
        ${cancelled ? `<span class="artist-metric-pill">취소 ${cancelled}건</span>` : ''}
      `
      : `
        <span class="artist-metric-pill">스케줄 ${assignable.length}건</span>
        <span class="artist-metric-pill is-ok">배정 ${assigned}</span>
        <span class="artist-metric-pill ${unassigned > 0 ? 'is-warn' : ''}">미배정 ${unassigned}</span>
        ${infoCount > 0 ? `<span class="artist-metric-pill">참고 ${infoCount}건</span>` : ''}
        ${cancelled ? `<span class="artist-metric-pill">취소 ${cancelled}건</span>` : ''}
      `;

    return `
      <button type="button" class="stat-card ${isSelected ? 'is-selected' : ''}" style="text-align:left;cursor:pointer;border-left:4px solid ${theme.accent};background:${theme.bg};" data-jump-artist="${esc(artist)}">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;">
          <strong>${esc(displayName)}</strong>
          <span class="badge ${infoOnly ? 'badge-info' : 'badge-confirmed'}">총 ${active.length}건</span>
        </div>
        <div class="artist-stat-metrics">${metricsHtml}</div>
        ${!infoOnly && assignable.length > 0 ? `<div class="bar-track"><div class="bar-fill" style="width:${assignPct}%;background:${theme.accent};"></div></div>` : ''}
      </button>
    `;
  });

  $('artistStatsGrid').innerHTML = cards.join('');
}

export function renderSettingsTab() {
  const user = getEffectiveUser();
  const isAdmin = isAdminRole(user?.role);
  $('staffManagePanel')?.classList.toggle('hidden', !isAdmin);
  $('btnAddStaff').classList.toggle('hidden', !isAdmin);
  $('btnBulkAddStaff').classList.toggle('hidden', !isAdmin);
  $('btnExportCsv').classList.toggle('hidden', !user?.canExport);
  $('btnExportJson').classList.toggle('hidden', !user?.canExport);
  const isSuperAdminOnly = user?.role === 'admin' && !state.impersonateEmail;
  const resetZone = $('resetAssignZone');
  if (resetZone) resetZone.classList.toggle('hidden', !isSuperAdminOnly);

  const teamOrder = [
    { key: 'all', label: '전체' },
    { key: 'management', label: '매니지먼트' },
    { key: 'creative', label: '크리에이티브' },
    { key: 'marketing', label: '마케팅' },
    { key: 'anr', label: 'A&R' },
    { key: 'none', label: 'MPMG MUSIC' },
  ];

  $('staffTeamChips').innerHTML = teamOrder.map((t) => {
    const count = t.key === 'all'
      ? state.staffList.length
      : state.staffList.filter((s) => (s.team || 'none') === t.key).length;
    if (t.key !== 'all' && count === 0) return '';
    const tCls = TEAM_META[t.key]?.cls || '';
    const dotHtml = tCls ? `<span class="chip-team-dot ${tCls}"></span>` : '';
    return `<button type="button" class="chip ${tCls ? `team-chip-${t.key}` : ''} ${state.staffTeamFilter === t.key ? 'active' : ''}" data-staff-team-filter="${t.key}">${dotHtml}${esc(t.label)} (${count})</button>`;
  }).join('');

  const q = (state.staffSearch || '').toLowerCase();
  const roleOrder = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };
  const groupsToRender = state.staffTeamFilter === 'all'
    ? teamOrder.filter((t) => t.key !== 'all')
    : teamOrder.filter((t) => t.key === state.staffTeamFilter);

  const renderStaffRow = (s) => {
    const roleLabel = ROLE_LABELS[s.role] || s.role;
    const canEditThis = user?.role === 'admin' || (user?.role === 'subadmin' && s.role !== 'admin');
    const permBadges = [
      { flag: s.canCreate, label: '등록' },
      { flag: s.canEdit, label: '수정' },
      { flag: canAssignSchedules(s), label: '배정' },
      { flag: canAssignAllDepartments(s), label: '타부서 배정' },
      { flag: s.canDelete, label: '삭제' },
      { flag: s.canStats, label: '통계' },
      { flag: s.canViewLogs, label: '활동 로그' },
      { flag: s.canExport, label: '내보내기' },
    ].filter((p) => p.flag);

    const permHtml =
      permBadges.length > 0
        ? permBadges.map((p) => `<span class="staff-perm-tag is-on">${p.label}</span>`).join('')
        : `<span class="staff-perm-tag">${s.role === 'viewer' ? '본인 배정 열람만' : '기본 열람'}</span>`;

    const actionHtml = canEditThis
      ? `<button type="button" class="btn btn-sm" data-edit-staff="${esc(s.email)}">권한 수정</button>`
      : '<span class="staff-locked-pill" title="총괄 관리자 계정은 총괄 관리자만 수정할 수 있습니다.">보호됨</span>';

    return `
      <div class="staff-row-item">
        <div class="staff-row-main">
          <strong style="font-size:14px;">${esc(s.name)}</strong>
          <span class="badge badge-artist" style="font-size:11px;">${esc(roleLabel)}</span>
          ${isStylistStaff(s) ? '<span class="mgr-role-tag">스타일리스트</span>' : ''}
          ${isDesignerStaff(s) ? '<span class="mgr-role-tag">디자이너 · 배정제외</span>' : ''}
          <span style="font-size:12px;color:var(--muted);">${esc(s.email)}</span>
        </div>
        <div class="staff-row-perms">${permHtml}</div>
        <div class="staff-row-action">${actionHtml}</div>
      </div>
    `;
  };

  const sectionsHtml = groupsToRender.map((grp) => {
    const members = state.staffList
      .filter((s) => {
        if ((s.team || 'none') !== grp.key) return false;
        if (q) {
          const hay = `${s.name} ${s.email} ${ROLE_LABELS[s.role] || s.role} ${grp.label}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const ra = roleOrder[a.role] ?? 9;
        const rb = roleOrder[b.role] ?? 9;
        if (ra !== rb) return ra - rb;
        return a.name.localeCompare(b.name, 'ko');
      });

    if (members.length === 0) return '';
    const teamMeta = TEAM_META[grp.key];
    return `
      <div class="team-section-group">
        <div class="team-section-head">
          ${teamMeta ? `<span class="uc-team ${teamMeta.cls}">${esc(teamMeta.label)}</span>` : `<span class="badge badge-info">${esc(grp.label)}</span>`}
          <span style="font-size:12px;font-weight:700;color:var(--muted);">${members.length}명</span>
        </div>
        <div class="staff-row-list">${members.map(renderStaffRow).join('')}</div>
      </div>
    `;
  }).filter(Boolean).join('');

  $('staffList').innerHTML =
    sectionsHtml || '<div style="color:var(--muted);font-size:13px;padding:16px 0;text-align:center;">조건에 맞는 직원이 없습니다.</div>';
}

export function renderLogs() {
  const curUser = getEffectiveUser();
  const canClearLogs = curUser?.role === 'admin' && !state.impersonateEmail && state.logs.length > 0;
  $('btnClearAllLogs')?.classList.toggle('hidden', !canClearLogs);
  $('logList').innerHTML =
    state.logs.length === 0
      ? '<div class="grouped-empty-state">기록된 활동 로그가 없습니다.</div>'
      : state.logs
          .map((l) => {
            const ts = l.createdAt?.toDate ? formatShortTimestamp(l.createdAt.toDate().getTime()) : '';
            return `
              <div class="log-item">
                <div class="log-item-head">
                  <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
                    <strong>${esc(l.actorName)}</strong>
                    <span class="log-item-action">${esc(l.action)}</span>
                  </div>
                  ${ts ? `<span class="log-item-time">${esc(ts)}</span>` : ''}
                </div>
                <div class="log-item-detail">${esc(l.detail)}</div>
              </div>
            `;
          })
          .join('');
}

