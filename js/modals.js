// MPMG MUSIC Schedule v55 — modals.js

import {
  $,
  ALLOWED_LOAN_TEAMS,
  ARTIST_KR_NAMES,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  INFO_ONLY_CATEGORIES,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  ROLE_PRESETS,
  TEAM_META,
  VEHICLE_LIST,
  VEHICLE_META,
  VEHICLE_OWNER_GROUPS,
  appRuntime,
  state,
} from './firebase-state.js?v=101';
import {
  canBookVehicleForUser,
  canDeleteScheduleItem,
  canAssignAllDepartments,
  canAssignDepartment,
  canAssignSchedules,
  canManageVehicleLoans,
  canMarkOtherDeptsNone,
  dateBadgeHtml,
  esc,
  findScheduleById,
  formatDisplayTitle,
  formatShortDateLabel,
  formatShortTimestamp,
  formatWeekRangeLabel,
  getAllArtists,
  getArtistDisplayName,
  getArtistTheme,
  getDeptAssignmentState,
  getEffectiveUser,
  getLoanTeamTheme,
  getMemberAttendanceMapForDate,
  getMemberBusyMapForDate,
  getRealStaffProfile,
  getStoredThemeMode,
  getTaskCustomText,
  getTaskExtraOptions,
  getTaskMemberOptions,
  getTodayKstStr,
  getVehicleDayStatus,
  getVehicleOwner,
  getVehicleUsageMapForDate,
  getVehiclesForDept,
  getWeekDates,
  hasAnyAssignment,
  isAdminRole,
  isMemberConflictApplicable,
  isDarkThemeActive,
  isInfoOnly,
  isTaskEffectivelyNone,
  isDesignerStaff,
  isStylistStaff,
  markScheduleSeen,
  showToast,
  syncThemeButtonsUI,
} from './utils.js?v=101';
import { ensureVbYearLoaded, ensureVehicleLoansSubscribed, isDateCoveredBySubscribedRange, isUsageAllDay } from './data-sync.js?v=101';
import { hideDeptTooltip } from './views-schedule.js?v=101';
import { closePlaceAutocomplete, updateScheduleMapLinks } from './transit.js?v=101';
import { ensureChecklistIndexSubscribed, syncScheduleModalChecklistButton, unsubscribeActiveChecklist } from './checklist.js?v=101';

let lockedScrollY = 0;

let isBodyScrollLocked = false;

function syncBodyScrollLock() {
  const hasOpenModal = document.querySelector('.modal-backdrop:not(.hidden)') !== null;
  const isAppShellActive = !$('appScreen')?.classList.contains('hidden');
  if (isAppShellActive) {
    isBodyScrollLocked = hasOpenModal;
    document.body.classList.toggle('modal-open', hasOpenModal);
    return;
  }
  if (hasOpenModal && !isBodyScrollLocked) {
    lockedScrollY = window.scrollY || window.pageYOffset || 0;
    isBodyScrollLocked = true;
    document.body.classList.add('modal-open');
    document.body.style.position = 'fixed';
    document.body.style.top = `-${lockedScrollY}px`;
    document.body.style.left = '0';
    document.body.style.right = '0';
    document.body.style.width = '100%';
  } else if (!hasOpenModal && isBodyScrollLocked) {
    isBodyScrollLocked = false;
    document.body.classList.remove('modal-open');
    document.body.style.position = '';
    document.body.style.top = '';
    document.body.style.left = '';
    document.body.style.right = '';
    document.body.style.width = '';
    window.scrollTo(0, lockedScrollY);
  }
}

// [v24] 모바일 공용 선택 바텀시트 (네이티브 OS 선택 팝업 일괄 통일)
export const MOBILE_SELECT_SELECTOR = '#filterArtist, #filterManager, #vlVehicle, #schArtist, #stfTeam, #stfRole';

export function syncMobileSelectTrigger(sel) {
  if (!sel || sel.tagName !== 'SELECT') return;
  sel.classList.add('mobile-select-native');
  let trigger = sel._mobileTrigger;
  if (!trigger || !trigger.isConnected || trigger.previousElementSibling !== sel) {
    const nextEl = sel.nextElementSibling;
    if (nextEl && nextEl.classList?.contains('mobile-select-trigger')) {
      trigger = nextEl;
    } else {
      trigger = document.createElement('button');
      trigger.type = 'button';
      trigger.className = 'mobile-select-trigger';
      trigger.innerHTML = '<span class="ms-label"></span><span class="ms-caret">▾</span>';
      sel.insertAdjacentElement('afterend', trigger);
    }
    sel._mobileTrigger = trigger;
    trigger._targetSelect = sel;
  }

  const isQaVeh = sel.classList.contains('qa-vehicle-select');
  trigger.classList.toggle('is-qa-veh', isQaVeh);
  trigger.classList.toggle('is-form-sel', !isQaVeh);
  trigger.classList.toggle('is-empty', isQaVeh && !sel.value);
  trigger.classList.toggle('hidden', sel.classList.contains('hidden'));
  trigger.disabled = Boolean(sel.disabled);

  const selectedOpt = sel.options[sel.selectedIndex] || sel.options[0];
  const labelText = selectedOpt ? selectedOpt.textContent.trim() : '선택';
  const lblEl = trigger.querySelector('.ms-label');
  if (lblEl) lblEl.textContent = labelText;
}

export function syncMobileSelectTriggers(root = document) {
  if (!root) return;
  root.querySelectorAll(MOBILE_SELECT_SELECTOR).forEach((sel) => {
    syncMobileSelectTrigger(sel);
  });
}

function getSelectSheetTitle(sel) {
  if (!sel) return '항목 선택';
  if (sel.dataset.sheetTitle) return sel.dataset.sheetTitle;
  if (sel.id) {
    const lbl = document.querySelector(`label[for="${sel.id}"]`);
    if (lbl && lbl.textContent.trim()) return lbl.textContent.trim();
  }
  if (sel.getAttribute('aria-label')) return sel.getAttribute('aria-label');
  return '항목 선택';
}

export function openSelectSheet(sel) {
  if (!sel || sel.disabled) return;
  appRuntime.activeSelectSheetTarget = sel;
  $('selectSheetTitle').textContent = getSelectSheetTitle(sel);

  const parts = [];
  let optIndex = 0;
  const appendOptionBtn = (opt) => {
    const idx = optIndex++;
    const isSelected = idx === sel.selectedIndex;
    const isDisabled = Boolean(opt.disabled);
    parts.push(
      `<button type="button" class="select-sheet-opt ${isSelected ? 'selected' : ''} ${isDisabled ? 'disabled' : ''}" data-sheet-opt-idx="${idx}" ${isDisabled ? 'disabled' : ''}><span>${esc(opt.textContent.trim())}</span>${isSelected ? '<span class="select-sheet-check">✓</span>' : ''}</button>`
    );
  };

  for (const child of Array.from(sel.children)) {
    if (child.tagName === 'OPTGROUP') {
      parts.push(`<div class="select-sheet-group-label">${esc(child.label || '')}</div>`);
      for (const opt of Array.from(child.children)) {
        if (opt.tagName === 'OPTION') appendOptionBtn(opt);
      }
    } else if (child.tagName === 'OPTION') {
      appendOptionBtn(child);
    }
  }

  const bodyEl = $('selectSheetBody');
  bodyEl.innerHTML = parts.join('') || '<div class="grouped-empty-state">선택 가능한 항목이 없습니다.</div>';
  openModal('selectSheetModal');

  requestAnimationFrame(() => {
    const selectedBtn = bodyEl.querySelector('.select-sheet-opt.selected');
    if (selectedBtn) {
      selectedBtn.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  });
}

function resolveAppDialog(value) {
  if (!appRuntime.activeDialogResolver) return;
  const resolve = appRuntime.activeDialogResolver;
  appRuntime.activeDialogResolver = null;
  appRuntime.activeDialogCancelVal = null;
  appRuntime.activeDialogExpectedText = null;
  resolve(value);
}

function openAppDialog(opts = {}) {
  if (appRuntime.activeDialogResolver) resolveAppDialog(appRuntime.activeDialogCancelVal);
  const {
    title = 'MPMG MUSIC Schedule',
    message = '',
    mode = 'confirm',
    okText = '확인',
    cancelText = '취소',
    danger = false,
    placeholder = '',
    expectedText = null,
  } = opts;

  $('appDialogTitle').textContent = title;
  $('appDialogMessage').textContent = message;
  const okBtn = $('appDialogOk');
  okBtn.textContent = okText;
  okBtn.className = `btn btn-sm ${danger ? 'btn-danger' : 'btn-primary'}`;

  const cancelBtn = $('appDialogCancel');
  cancelBtn.textContent = cancelText;
  cancelBtn.classList.toggle('hidden', mode === 'alert');

  const inputWrap = $('appDialogInputWrap');
  const inputEl = $('appDialogInput');
  const errEl = $('appDialogError');
  errEl.textContent = '';

  if (mode === 'prompt') {
    inputWrap.classList.remove('hidden');
    inputEl.value = '';
    inputEl.placeholder = placeholder;
  } else {
    inputWrap.classList.add('hidden');
  }

  appRuntime.activeDialogCancelVal = mode === 'prompt' ? null : mode === 'confirm' ? false : undefined;
  appRuntime.activeDialogExpectedText = mode === 'prompt' ? expectedText : null;

  return new Promise((resolve) => {
    appRuntime.activeDialogResolver = resolve;
    openModal('appDialogModal');
    setTimeout(() => {
      if (mode === 'prompt') inputEl.focus();
      else if (danger) cancelBtn.focus();
      else okBtn.focus();
    }, 30);
  });
}

function showAppAlert(message, title = 'MPMG MUSIC Schedule') {
  return openAppDialog({ title, message, mode: 'alert', okText: '확인' });
}

export function showAppConfirm(message, opts = {}) {
  return openAppDialog({
    title: opts.title || 'MPMG MUSIC Schedule',
    message,
    mode: 'confirm',
    okText: opts.okText || '확인',
    cancelText: opts.cancelText || '취소',
    danger: Boolean(opts.danger),
  });
}

export function showAppPrompt(message, opts = {}) {
  return openAppDialog({
    title: opts.title || 'MPMG MUSIC Schedule',
    message,
    mode: 'prompt',
    okText: opts.okText || '확인',
    cancelText: opts.cancelText || '취소',
    danger: Boolean(opts.danger),
    placeholder: opts.placeholder || '',
    expectedText: opts.expectedText ?? null,
  });
}

export function getTopOpenModal() {
  const openModals = Array.from(document.querySelectorAll('.modal-backdrop:not(.hidden)'));
  if (openModals.length === 0) return null;
  return openModals.sort((a, b) => {
    const za = parseInt(getComputedStyle(a).zIndex, 10) || 0;
    const zb = parseInt(getComputedStyle(b).zIndex, 10) || 0;
    return za - zb;
  })[openModals.length - 1];
}

export function openModal(id) {
  const el = $(id);
  if (!el || !el.classList.contains('hidden')) return;
  if (typeof hideDeptTooltip === 'function') hideDeptTooltip();
  el.classList.remove('hidden');
  syncBodyScrollLock();
  history.pushState({ modalId: id, tab: state.activeTab }, '');
}

export function closeModal(id, fromPopstate = false) {
  const el = $(id);
  if (!el || el.classList.contains('hidden')) return;
  if (typeof hideDeptTooltip === 'function') hideDeptTooltip();
  const sheet = el.querySelector('.modal');
  if (sheet) {
    sheet.style.transform = '';
    sheet.style.transition = '';
  }
  el.style.backgroundColor = '';
  el.classList.add('hidden');
  syncBodyScrollLock();
  if (!fromPopstate && history.state?.modalId === id) {
    appRuntime.ignoringPopstateCount++;
    history.back();
  }
  if (id === 'scheduleModal') {
    closePlaceAutocomplete();
    closeVehiclePicker();
  }
  if (id === 'checklistModal') {
    unsubscribeActiveChecklist();
  }
  if (id === 'selectSheetModal') {
    appRuntime.activeSelectSheetTarget = null;
  }
  if (id === 'appDialogModal' && appRuntime.activeDialogResolver) {
    resolveAppDialog(appRuntime.activeDialogCancelVal);
  }
}


const VEH_CAR_ICON_SVG = '<svg class="veh-trg-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 17h14v-5l-2-5H7l-2 5v5z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/></svg>';

export function buildVehicleTriggerHtml({
  mode = 'modal',
  schId = '',
  deptKey = 'management',
  taskKey = 'field',
  dateStr = '',
  curVehicle = '',
  disabled = false,
} = {}) {
  const cardKey = `${deptKey}_${taskKey}`;
  const hasVal = Boolean(curVehicle);
  const disAttr = disabled ? ' disabled' : '';
  const clearBtnHtml = hasVal && !disabled
    ? `<button type="button" class="veh-trigger-clear" data-veh-clear="${esc(mode)}" data-veh-sch-id="${esc(schId)}" data-veh-dept="${esc(deptKey)}" data-veh-task="${esc(taskKey)}" data-veh-key="${esc(cardKey)}" title="차량 배정 해제" aria-label="차량 배정 해제">×</button>`
    : '';
  return `
    <div class="veh-trigger-wrap ${hasVal ? 'is-selected' : 'is-empty'} is-mode-${esc(mode)}" data-veh-trigger-wrap="${esc(cardKey)}">
      <button type="button" class="veh-trigger-btn ${hasVal ? 'is-selected' : 'is-empty'}"
        data-veh-picker-open="${esc(mode)}"
        data-veh-sch-id="${esc(schId)}"
        data-veh-dept="${esc(deptKey)}"
        data-veh-task="${esc(taskKey)}"
        data-veh-date="${esc(dateStr)}"
        data-veh-cur="${esc(curVehicle)}"
        data-veh-key="${esc(cardKey)}"${disAttr}>
        ${VEH_CAR_ICON_SVG}
        <span class="veh-trigger-text">${hasVal ? esc(curVehicle) : '차량 선택'}</span>
        <span class="veh-trigger-caret" aria-hidden="true">▾</span>
      </button>
      ${clearBtnHtml}
    </div>
  `;
}

let activeVehPickerCtx = null;

let vehPickerListenersBound = false;

function ensureVehPickerEl() {
  let layer = document.getElementById('vehPickerLayer');
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'vehPickerLayer';
    layer.className = 'veh-picker-layer hidden';
    document.body.appendChild(layer);
  }
  if (!vehPickerListenersBound) {
    vehPickerListenersBound = true;
    // PC 팝오버: 외부 스크롤·리사이즈 시 좌표 어긋남 방지를 위해 자동 닫기 (.veh-picker-grid 내부 스크롤은 유지)
    window.addEventListener('scroll', (e) => {
      if (!activeVehPickerCtx || window.innerWidth <= 960) return;
      const t = e.target;
      if (t && typeof t.closest === 'function' && t.closest('#vehPickerLayer')) return;
      closeVehiclePicker();
    }, { passive: true, capture: true });

    let lastVpResizeW = window.innerWidth;
    window.addEventListener('resize', () => {
      const w = window.innerWidth;
      if (w !== lastVpResizeW) {
        lastVpResizeW = w;
        if (activeVehPickerCtx) closeVehiclePicker();
      }
    }, { passive: true });

    // 모바일 차량 피커 시트 상단 핸들/헤더/최상단 아래로 드래그 시 닫기 (가로 스와이프·백드롭 충돌 방지)
    let vpStartX = 0;
    let vpStartY = 0;
    let vpCanDrag = false;
    let vpDragging = false;
    let vpDy = 0;
    layer.addEventListener('touchstart', (e) => {
      if (window.innerWidth > 960 || e.touches.length !== 1) { vpCanDrag = false; vpDragging = false; return; }
      const pop = layer.querySelector('.veh-picker-pop.is-sheet');
      if (!pop || !e.target.closest('.veh-picker-pop')) { vpCanDrag = false; vpDragging = false; return; }
      const grid = pop.querySelector('.veh-picker-grid');
      const onHead = Boolean(e.target.closest('.sheet-handle, .veh-picker-head'));
      if (onHead || !grid || grid.scrollTop <= 1) {
        vpStartX = e.touches[0].clientX;
        vpStartY = e.touches[0].clientY;
        vpCanDrag = true;
        vpDragging = false;
        vpDy = 0;
      } else {
        vpCanDrag = false;
        vpDragging = false;
      }
    }, { passive: true });

    layer.addEventListener('touchmove', (e) => {
      if (!vpCanDrag || e.touches.length !== 1) return;
      const pop = layer.querySelector('.veh-picker-pop.is-sheet');
      if (!pop) return;
      const dx = e.touches[0].clientX - vpStartX;
      const dy = e.touches[0].clientY - vpStartY;
      if (!vpDragging) {
        if (dy < -6 || (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy))) {
          vpCanDrag = false;
          return;
        }
        if (dy > 6 && dy > Math.abs(dx) * 1.1) {
          vpDragging = true;
          pop.style.transition = 'none';
        } else {
          return;
        }
      }
      if (e.cancelable) e.preventDefault();
      vpDy = Math.max(0, dy);
      pop.style.transform = `translate3d(0, ${vpDy}px, 0)`;
    }, { passive: false });

    const endVpDrag = () => {
      vpCanDrag = false;
      if (!vpDragging) return;
      vpDragging = false;
      const pop = layer.querySelector('.veh-picker-pop.is-sheet');
      if (!pop) return;
      if (vpDy >= 44) {
        pop.style.transition = 'transform 0.15s ease-out';
        pop.style.transform = 'translate3d(0, 100%, 0)';
        setTimeout(() => closeVehiclePicker(), 145);
      } else {
        pop.style.transition = 'transform 0.18s ease';
        pop.style.transform = '';
      }
      vpDy = 0;
    };
    layer.addEventListener('touchend', endVpDrag, { passive: true });
    layer.addEventListener('touchcancel', endVpDrag, { passive: true });
  }
  return layer;
}

export function closeVehiclePicker() {
  const layer = document.getElementById('vehPickerLayer');
  if (layer) {
    layer.classList.add('hidden');
    layer.classList.remove('is-sheet-mode');
    layer.innerHTML = '';
  }
  activeVehPickerCtx = null;
}

export function getActiveVehiclePickerCtx() {
  return activeVehPickerCtx;
}

export function openVehiclePicker(triggerEl) {
  if (!triggerEl || triggerEl.disabled) return;
  const mode = triggerEl.dataset.vehPickerOpen || 'modal';
  const schId = triggerEl.dataset.vehSchId || '';
  const deptKey = triggerEl.dataset.vehDept || 'management';
  const taskKey = triggerEl.dataset.vehTask || 'field';
  const cardKey = triggerEl.dataset.vehKey || `${deptKey}_${taskKey}`;

  const dateStr = mode === 'modal'
    ? ($('schDate')?.value || triggerEl.dataset.vehDate || getTodayKstStr())
    : (triggerEl.dataset.vehDate || getTodayKstStr());
  const curVehicle = mode === 'modal'
    ? String(document.querySelector(`[data-task-vehicle="${cardKey}"]`)?.value || '')
    : String(triggerEl.dataset.vehCur || '');

  const layer = ensureVehPickerEl();
  if (
    activeVehPickerCtx &&
    activeVehPickerCtx.triggerEl === triggerEl &&
    !layer.classList.contains('hidden')
  ) {
    closeVehiclePicker();
    return;
  }

  activeVehPickerCtx = { mode, schId, deptKey, taskKey, cardKey, dateStr, curVehicle, triggerEl };
  const deptVehList = getVehiclesForDept(deptKey);
  const vOpts = curVehicle && !deptVehList.includes(curVehicle) ? [curVehicle, ...deptVehList] : deptVehList;
  const usageMap = getVehicleUsageMapForDate(dateStr, schId);
  const dateShort = formatShortDateLabel(dateStr);

  const cardsHtml = vOpts.map((v) => {
    const used = usageMap.get(v) || [];
    const hasAllDay = used.some((u) => isUsageAllDay(u));
    const isSel = curVehicle === v;
    const toneCls = used.length === 0 ? 'is-free' : hasAllDay ? 'is-allday' : 'is-busy';
    const statusLabel = used.length === 0 ? '배차가능' : hasAllDay ? '종일 사용중' : `사용중 ${used.length}건`;
    const usageLine = used.length > 0
      ? `${used[0].artistLabel || used[0].title}${used[0].time && used[0].time !== '종일' ? ` · ${used[0].time}` : ''}${used.length > 1 ? ` 외 ${used.length - 1}` : ''}`
      : '당일 배차 없음';
    return `
      <button type="button" class="veh-picker-card ${toneCls} ${isSel ? 'is-selected' : ''}" data-veh-pick-plate="${esc(v)}">
        <div class="vpc-top">
          <span class="vpc-plate">${esc(v)}</span>
          <span class="vpc-badge ${toneCls}">${statusLabel}</span>
        </div>
        <div class="vpc-sub">${esc(usageLine)}</div>
      </button>
    `;
  }).join('');

  const isMobile = window.innerWidth <= 960;
  layer.classList.toggle('is-sheet-mode', isMobile);
  layer.innerHTML = `
    <div class="veh-picker-backdrop" data-veh-picker-close="1"></div>
    <div class="veh-picker-pop ${isMobile ? 'is-sheet' : 'is-popover'}" role="dialog" aria-label="차량 선택">
      ${isMobile ? '<div class="sheet-handle"></div>' : ''}
      <div class="veh-picker-head">
        <div class="veh-picker-title-wrap">
          <span class="veh-picker-title">차량 선택</span>
          ${dateShort ? `<span class="veh-picker-date">${esc(dateShort)} 기준</span>` : ''}
        </div>
        <button type="button" class="veh-picker-close-btn" data-veh-picker-close="1" aria-label="닫기">×</button>
      </div>
      <div class="veh-picker-grid">${cardsHtml}</div>
      <div class="veh-picker-foot">
        <button type="button" class="veh-picker-none-btn ${!curVehicle ? 'is-selected' : ''}" data-veh-pick-plate="">차량 배정 없음 (해제)</button>
      </div>
    </div>
  `;
  layer.classList.remove('hidden');

  if (!isMobile) {
    const pop = layer.querySelector('.veh-picker-pop');
    if (pop) {
      const rect = triggerEl.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const popW = Math.min(372, vw - 20);
      pop.style.width = `${popW}px`;
      const popH = Math.min(pop.offsetHeight || 310, vh - 24);
      const left = Math.max(10, Math.min(rect.left, vw - popW - 10));
      const spaceBelow = vh - rect.bottom - 12;
      const top = spaceBelow < popH && rect.top > popH + 12
        ? Math.max(10, rect.top - popH - 6)
        : Math.max(10, Math.min(rect.bottom + 6, vh - popH - 10));
      pop.style.left = `${Math.round(left)}px`;
      pop.style.top = `${Math.round(top)}px`;
    }
  }
}

export function renderModalManagerBox(infoOnly, item, canModifyManagers) {
  const fieldEl = $('schManagersField');
  const labelEl = $('schManagersLabel');
  const box = $('schManagersBox');

  if (infoOnly) {
    fieldEl.classList.remove('hidden');
    labelEl.textContent = '담당자 배정';
    box.innerHTML =
      '<span style="font-size:12.5px;color:var(--muted);">담당자 배정이 필요 없는 정보 확인용 일정입니다.</span>';
    return;
  }

  if (!canModifyManagers) {
    const assigned = item && hasAnyAssignment(item);
    if (!assigned) {
      fieldEl.classList.add('hidden');
      box.innerHTML = '';
      return;
    }
    fieldEl.classList.remove('hidden');
    labelEl.textContent = '배정 현황';

    const deptBlocks = [];
    if (item.assignments) {
      for (const dept of DEPT_TASKS) {
        const deptData = item.assignments[dept.key];
        if (!deptData) continue;
        const taskRows = [];
        for (const task of dept.tasks) {
          const td = deptData[task.key];
          const roMembers = td && !td.none && Array.isArray(td.members) ? td.members : [];
          const roOther = getTaskCustomText(td);
          const roList = roOther ? [...roMembers, `기타(${roOther})`] : roMembers;
          if (roList.length > 0) {
            const vBadge = td.vehicle ? `<span class="readonly-vehicle-tag">${esc(td.vehicle)}</span>` : '';
            taskRows.push(`
              <div class="readonly-task-row">
                <span class="readonly-task-label">${esc(task.label)}</span>
                <span class="readonly-task-val">${esc(roList.join(', '))}${vBadge}</span>
              </div>
            `);
          }
        }
        if (taskRows.length > 0) {
          deptBlocks.push(`
            <div class="readonly-assign-dept">
              <div class="readonly-dept-title dept-${esc(dept.key)}">${esc(dept.label)}</div>
              ${taskRows.join('')}
            </div>
          `);
        }
      }
    }
    if (deptBlocks.length === 0 && (item.managers || []).length > 0) {
      deptBlocks.push(`
        <div class="readonly-assign-dept">
          <div class="readonly-dept-title dept-default">담당자</div>
          <div class="readonly-task-row">
            <span class="readonly-task-val">${esc(item.managers.join(', '))}</span>
          </div>
        </div>
      `);
    }
    box.innerHTML = `<div class="readonly-assign-list">${deptBlocks.join('')}</div>`;
    return;
  }

  fieldEl.classList.remove('hidden');
  labelEl.textContent = '담당자 배정';

  const user = getEffectiveUser();
  const restrictToOwnDept =
    !canAssignAllDepartments(user) &&
    Boolean(user?.team && DEPT_TASKS.some((d) => d.key === user.team));
  const defaultDeptKey = restrictToOwnDept ? user.team : DEPT_TASKS[0].key;

  const saved = item?.assignments || {};
  const legacyManagers = !item?.assignments && Array.isArray(item?.managers) ? item.managers : [];
  const targetDateForHints = item?.date || $('schDate')?.value || getTodayKstStr();
  const modalBusyMap = getMemberBusyMapForDate(targetDateForHints, item?.id || '');
  const modalAttMap = getMemberAttendanceMapForDate(targetDateForHints);

  const tabsHtml = DEPT_TASKS.map((dept) => {
    const deptData = saved[dept.key] || {};
    const hasAny =
      (dept.key === 'management' && legacyManagers.length > 0) ||
      dept.tasks.some((t) => {
        const td = deptData[t.key];
        return td && !td.none && ((td.members && td.members.length > 0) || Boolean(getTaskCustomText(td)) || td.vehicle);
      });
    const isAllNone = !hasAny && dept.tasks.filter((t) => !t.optional).every((t) => isTaskEffectivelyNone(deptData, dept.key, t.key));
    const statusIndicator = hasAny
      ? '<span class="dept-dot"></span>'
      : isAllNone
        ? '<span class="dept-none-tag">없음</span>'
        : '';
    return `<button type="button" class="dept-tab-btn dept-${dept.key} ${dept.key === defaultDeptKey ? 'active' : ''}" data-dept-tab="${dept.key}"><span class="dept-tab-label">${dept.label}</span>${statusIndicator}</button>`;
  }).join('');

  const panelsHtml = DEPT_TASKS.map((dept) => {
    const deptData = saved[dept.key] || {};
    const canModifyThisDept =
      canModifyManagers && canAssignDepartment(user, dept.key);
    const tasksHtml = dept.tasks
      .map((task) => {
        const td = deptData[task.key] || {};
        const isNone = isTaskEffectivelyNone(deptData, dept.key, task.key);
        const selected = new Set(
          Array.isArray(td.members)
            ? td.members
            : dept.key === 'management' && task.key === 'field'
              ? legacyManagers
              : []
        );
        const vehicleVal = td.vehicle || '';
        // 해당 부서·업무 대상 직원만 표시 (매니지먼트 스타일링은 스타일리스트 전용, 기존 저장값은 해제 가능하도록 보존)
        const taskMembers = getTaskMemberOptions(dept.key, task);
        const extraOpts = getTaskExtraOptions(task);
        const extraSaved = Array.from(selected).filter(
          (m) => !extraOpts.includes(m) && !taskMembers.includes(m)
        );
        const options = [...taskMembers, ...extraSaved, ...extraOpts];
        const inputType = task.multiple ? 'checkbox' : 'radio';
        const inputName = `assign_${dept.key}_${task.key}`;

        const otherTextVal = task.allowCustomText ? getTaskCustomText(td) : '';
        const isOtherChecked = Boolean(task.allowCustomText && !isNone && otherTextVal);
        const hasInternalSelected =
          !isNone && (Array.from(selected).some((m) => !EXTERNAL_LABELS.has(m)) || isOtherChecked);
        const otherPillHtml = task.allowCustomText
          ? `
            <label class="mgr-pill toggle-pill is-external is-other-pill">
              <input type="checkbox" data-task-other-toggle="${dept.key}_${task.key}" ${isOtherChecked ? 'checked' : ''} ${canModifyThisDept ? '' : 'disabled'} />
              <span class="toggle-dot"></span>
              <span>기타</span>
            </label>
          `
          : '';
        const otherInputHtml = task.allowCustomText
          ? `
            <div class="task-other-input-wrap ${isOtherChecked ? '' : 'hidden'}" data-task-other-wrap="${dept.key}_${task.key}">
              <input type="text" class="input task-other-input" data-task-other-input="${dept.key}_${task.key}" value="${esc(otherTextVal)}" placeholder="기타 추가지원 내용·이름 입력 (예: 외부 스태프, 인턴 김OO)" maxlength="60" ${canModifyThisDept ? '' : 'disabled'} />
            </div>
          `
          : '';
        const nonePillHtml = `
          <label class="mgr-pill toggle-pill is-none-pill">
            <input type="checkbox" data-task-none="${dept.key}_${task.key}" ${isNone ? 'checked' : ''} ${canModifyThisDept ? '' : 'disabled'} />
            <span class="toggle-dot"></span>
            <span>없음</span>
          </label>
        `;

        const pillsHtml =
          options
            .map((opt) => {
              const isExt = extraOpts.includes(opt) || EXTERNAL_LABELS.has(opt);
              const busyList = (!isExt && isMemberConflictApplicable(dept.key, task))
                ? (modalBusyMap.get(opt) || []).filter((b) => !(item?.artist && b.artist && item.artist === b.artist))
                : [];
              const attList = !isExt ? (modalAttMap.get(opt) || []) : [];
              const attPrimary = attList.length > 0 ? attList[0] : null;
              const hasHint = busyList.length > 0 || attList.length > 0;
              const busyTipAttr = hasHint
                ? ` data-busy-tip="${esc(JSON.stringify({ name: opt, date: formatShortDateLabel(targetDateForHints), items: busyList.map((b) => ({ time: b.time, title: b.title })), attendance: attList.map((a) => ({ shortLabel: a.shortLabel, label: a.label, tone: a.tone, title: a.title, time: a.time })) }))}"`
                : '';
              const attTag = attPrimary ? `<span class="att-pill-tag is-${attPrimary.tone}">${esc(attPrimary.shortLabel)}</span>` : '';
              const busyDot = busyList.length > 0 ? `<span class="qa-busy-dot">${busyList.length}</span>` : '';
              const attCls = attPrimary ? (attPrimary.tone === 'full' ? 'is-att is-att-full' : 'is-att') : '';
              return `
                <label class="mgr-pill toggle-pill ${isExt ? 'is-external' : ''} ${busyList.length > 0 ? 'is-busy' : ''} ${attCls}"${busyTipAttr}>
                  <input type="${inputType}" name="${inputName}" data-task-member="${dept.key}_${task.key}" value="${esc(opt)}" ${selected.has(opt) && !isNone ? 'checked' : ''} ${canModifyThisDept ? '' : 'disabled'} />
                  <span class="toggle-dot"></span>
                  <span>${esc(opt)}</span>${attTag}${busyDot}
                </label>
              `;
            })
            .join('') + otherPillHtml + nonePillHtml;

        const taskSummaryParts = [];
        if (isNone) {
          taskSummaryParts.push('없음');
        } else {
          for (const m of selected) taskSummaryParts.push(m);
          if (otherTextVal) taskSummaryParts.push(`기타(${otherTextVal})`);
          if (hasInternalSelected && vehicleVal) taskSummaryParts.push(vehicleVal);
        }
        const taskSummaryText = taskSummaryParts.length > 0
          ? taskSummaryParts.join(' · ')
          : (task.optional ? '선택' : '미배정');
        const taskSummaryCls = isNone
          ? 'is-none'
          : taskSummaryParts.length > 0
            ? 'is-assigned'
            : (task.optional ? 'is-none' : 'is-empty');
        const defaultCollapsedMobile = true;

        return `
          <div class="task-card ${defaultCollapsedMobile ? 'is-mobile-collapsed' : 'is-mobile-open'}" data-task-card="${dept.key}_${task.key}">
            <button type="button" class="task-head" data-toggle-task-card="${dept.key}_${task.key}" aria-expanded="${defaultCollapsedMobile ? 'false' : 'true'}">
              <span class="task-title">${task.label}</span>
              <span class="task-head-right">
                <span class="task-head-summary ${taskSummaryCls}" data-task-summary="${dept.key}_${task.key}">${esc(taskSummaryText)}</span>
                <span class="task-head-caret" aria-hidden="true">${defaultCollapsedMobile ? '▸' : '▾'}</span>
              </span>
            </button>
            <div class="task-body">
              <div class="mgr-check-grid">${pillsHtml}</div>
              ${otherInputHtml}
              ${
                task.vehicle
                  ? (() => {
                      const curV = hasInternalSelected ? vehicleVal : '';
                      return `
                        <div class="task-vehicle-wrap ${hasInternalSelected ? '' : 'hidden'}" data-task-vehicle-wrap="${dept.key}_${task.key}">
                          <input type="hidden" data-task-vehicle="${dept.key}_${task.key}" value="${esc(curV)}" />
                          ${buildVehicleTriggerHtml({
                            mode: 'modal',
                            schId: item?.id || '',
                            deptKey: dept.key,
                            taskKey: task.key,
                            dateStr: targetDateForHints,
                            curVehicle: curV,
                            disabled: !canModifyThisDept,
                          })}
                        </div>`;
                    })()
                  : ''
              }
            </div>
          </div>
        `;
      })
      .join('');

    return `<div class="dept-panel ${dept.key === defaultDeptKey ? '' : 'hidden'}" data-dept-panel="${dept.key}">${tasksHtml}</div>`;
  }).join('');

  const showOtherDeptsNoneBtn = canModifyManagers && canMarkOtherDeptsNone(user);
  const otherDepts = DEPT_TASKS.filter((d) => d.key !== 'management');
  let otherEmptyCnt = 0;
  let otherNoneCnt = 0;
  let otherAssignedCnt = 0;
  for (const d of otherDepts) {
    for (const t of d.tasks) {
      const td = saved?.[d.key]?.[t.key];
      const hasAssigned = Boolean(td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td))));
      if (hasAssigned) otherAssignedCnt++;
      else if (isTaskEffectivelyNone(saved?.[d.key], d.key, t.key)) otherNoneCnt++;
      else otherEmptyCnt++;
    }
  }
  const otherState = otherEmptyCnt > 0 ? 'pending' : otherAssignedCnt > 0 ? 'complete' : 'none';
  const otherBtnCls = otherState === 'complete' ? 'is-complete' : otherState === 'none' ? 'is-applied' : '';
  const otherBtnLabel =
    otherState === 'complete'
      ? '타 부서 배정 완료 ✓'
      : otherState === 'none'
        ? '타 부서 없음 적용됨 ✓'
        : '타 부서 배정 없음';
  const otherNoneBarHtml = showOtherDeptsNoneBtn
    ? `
      <div class="modal-other-none-bar">
        <span class="modal-other-none-hint">수동 배정 인원은 유지 · 빈 타 부서 업무만 일괄 없음</span>
        <button type="button" class="btn btn-sm btn-other-none ${otherBtnCls}" data-modal-other-depts-none="1" data-other-none-state="${otherState}" data-other-none-applied="${otherState === 'none' ? '1' : '0'}" data-other-none-touched="0">${otherBtnLabel}</button>
      </div>
    `
    : '';
  const mobileAccBarHtml = '<div class="modal-tasks-mobile-bar"><button type="button" class="mtmb-toggle-btn" data-modal-toggle-all-tasks="expand">모두 펼치기 ▾</button></div>';
  box.innerHTML = `${otherNoneBarHtml}<div class="dept-tabs">${tabsHtml}</div>${mobileAccBarHtml}${panelsHtml}`;
}

export function updateVisibilityHint(vis, teamKey, creatorRole = '') {
  const el = $('schVisHint');
  if (!el) return;
  if (vis === 'private') {
    if (creatorRole === 'admin') {
      el.textContent = '본인만 볼 수 있는 개인 일정으로 저장됩니다.';
    } else {
      const tMeta = teamKey && teamKey !== 'none' ? TEAM_META[teamKey] : null;
      el.textContent = tMeta
        ? `작성자 본인과 ${tMeta.label} 부서장(팀장)에게만 표시됩니다.`
        : '작성자 본인과 총괄 관리자에게만 표시됩니다.';
    }
  } else {
    el.textContent = '모든 직원에게 공개되는 일정입니다.';
  }
}

export function openScheduleModal(scheduleId = null, presetDate = '') {
  ensureVehicleLoansSubscribed();
  const user = getEffectiveUser();
  const resolvedId = scheduleId && typeof scheduleId === 'object' ? (scheduleId.id || '') : scheduleId;
  const item = findScheduleById(resolvedId);
  const isNew = !item;
  const infoOnly = isInfoOnly(item);
  const canModifyFields = isNew ? Boolean(user?.canCreate) : Boolean(user?.canEdit);
  const canModifyManagers = !infoOnly && canAssignSchedules(user);

  $('scheduleModalTitle').textContent = isNew
    ? '새 스케줄 등록'
    : infoOnly
      ? '일정 상세 (정보 확인용)'
      : '스케줄 상세 / 담당자 배정';
  const isDaouEarly = item?.source === 'daouoffice';
  const artistFieldEl = $('schArtistField');
  const artistSelEl = $('schArtist');
  if (isDaouEarly) {
    artistFieldEl.classList.add('hidden');
  } else {
    artistFieldEl.classList.remove('hidden');
    const allArtists = getAllArtists().filter((a) => !INFO_ONLY_CATEGORIES.has(a));
    const curArtist = item?.artist || state.filters.artist || '';
    const artistList = curArtist && !allArtists.includes(curArtist) ? [curArtist, ...allArtists] : allArtists;
    artistSelEl.innerHTML =
      '<option value="기타">구분 없음 (기타)</option>' +
      artistList.map((a) => `<option value="${esc(a)}" ${curArtist === a ? 'selected' : ''}>${esc(getArtistDisplayName(a))}</option>`).join('');
    artistSelEl.disabled = !canModifyFields;
  }

  $('schId').value = item?.id || '';
  $('schTitle').value = item ? (isDaouEarly ? formatDisplayTitle(item) : (item.title || '')) : '';
  const dateVal = item?.date || presetDate || getTodayKstStr();
  const startVal = item?.startTime || '00:00';
  const endVal = item?.endTime || '00:00';
  const allDayVal = !startVal || (startVal === '00:00' && (!endVal || endVal === '00:00'));

  $('schDate').value = dateVal;
  $('schStart').value = allDayVal ? '09:00' : startVal;
  $('schEnd').value = allDayVal ? '18:00' : endVal;
  $('schAllDayToggle').checked = allDayVal;
  $('schTimeRow').classList.toggle('hidden', allDayVal);
  $('schLocation').value = item?.location || '';
  $('schMemo').value = item?.memo || '';
  updateScheduleMapLinks(item?.location || '', item || { id: '', date: dateVal, startTime: startVal, title: '', artist: '', memo: '' });

  // 메모 마지막 수정자 및 이력 표시 (전 직원 열람 가능)
  const memoMetaEl = $('schMemoMeta');
  const memoHistEl = $('schMemoHistoryBox');
  if (memoHistEl) {
    memoHistEl.classList.add('hidden');
    memoHistEl.innerHTML = '';
  }
  if (memoMetaEl) {
    if (item?.memoUpdatedBy) {
      const tCls = TEAM_META[item.memoUpdatedByTeam] ? TEAM_META[item.memoUpdatedByTeam].cls : '';
      const tsText = formatShortTimestamp(item.memoUpdatedAtMs || item.memoHistory?.[0]?.at);
      const histList = Array.isArray(item.memoHistory) ? item.memoHistory : [];
      const histBtn = histList.length > 1
        ? `<button type="button" class="memo-history-toggle" id="btnToggleMemoHistory">이력 ${histList.length}</button>`
        : '';
      memoMetaEl.classList.remove('hidden');
      memoMetaEl.innerHTML = `<span>수정</span><span class="memo-editor-name ${tCls}">${esc(item.memoUpdatedBy)}</span>${tsText ? `<span>· ${esc(tsText)}</span>` : ''}${histBtn}`;
      if (histList.length > 1 && memoHistEl) {
        memoHistEl.innerHTML = histList.map((h) => {
          const hCls = TEAM_META[h.team] ? TEAM_META[h.team].cls : '';
          return `<div class="memo-history-item"><span class="memo-editor-name ${hCls}">${esc(h.by || '알 수 없음')}</span><span>${esc(formatShortTimestamp(h.at))}</span></div>`;
        }).join('');
      }
    } else {
      memoMetaEl.classList.add('hidden');
      memoMetaEl.innerHTML = '';
    }
  }

  const notice = $('daouNotice');
  if (item?.source === 'daouoffice') {
    notice.classList.remove('hidden');
    const artistLabel = ARTIST_KR_NAMES[item.artist] || item.artist || item.calendarName || '연동 캘린더';
    if (item.daouDeleted) {
      notice.textContent = `다우오피스(${artistLabel})에서 취소/제거된 일정입니다. 기록 보존을 위해 앱에 남아 있습니다.`;
    } else if (infoOnly) {
      notice.textContent = `다우오피스(${artistLabel})에서 동기화된 정보 확인용 일정입니다.`;
    } else {
      notice.innerHTML = `다우오피스(${esc(artistLabel)})에서 자동 동기화된 일정입니다.<br/>담당자 배정 내역은 다음 동기화에서도 유지.`;
    }
  } else {
    notice.classList.add('hidden');
  }

  renderModalManagerBox(infoOnly, item, canModifyManagers);

  const isDaou = item?.source === 'daouoffice';
  $('schTitle').disabled = isDaou || !canModifyFields;
  $('schLocation').disabled = isDaou || !canModifyFields;

  const showReadonlyDt = isDaou || !canModifyFields;
  $('schDateTimeReadonlyWrap').classList.toggle('hidden', !showReadonlyDt);
  $('schDateTimeEditWrap').classList.toggle('hidden', showReadonlyDt);
  ['schDate', 'schStart', 'schEnd', 'schAllDayToggle'].forEach((id) => {
    $(id).disabled = showReadonlyDt;
  });
  if (showReadonlyDt) {
    const dObj = new Date(`${dateVal}T00:00:00+09:00`);
    const dowIdx = isNaN(dObj.getTime()) ? -1 : dObj.getDay();
    const dowNames = ['일', '월', '화', '수', '목', '금', '토'];
    const dowCls = dowIdx === 0 ? 'is-sun' : dowIdx === 6 ? 'is-sat' : '';
    const [yy, mm, dd] = dateVal.split('-');
    const dateLabel = `${yy}.${mm}.${dd} (${dowIdx >= 0 ? dowNames[dowIdx] : ''})`;
    const timeText = allDayVal
      ? '종일'
      : (endVal && endVal !== startVal ? `${startVal} ~ ${endVal}` : startVal);
    $('schDateTimeReadonly').innerHTML = `
      <span class="sch-dt-date-text ${dowCls}">${esc(dateLabel)}</span>
      <span class="sch-dt-time-pill ${allDayVal ? 'is-allday' : ''}">${esc(timeText)}</span>
    `;
  }

  const visField = $('schVisibilityField');
  if (isDaou) {
    visField.classList.add('hidden');
  } else {
    visField.classList.remove('hidden');
    const defaultVis = isNew
      ? 'private'
      : (item?.visibility === 'private' ? 'private' : 'public');
    $('schVisPrivate').checked = defaultVis === 'private';
    $('schVisPublic').checked = defaultVis !== 'private';
    $('schVisPrivate').disabled = !canModifyFields;
    $('schVisPublic').disabled = !canModifyFields;
    updateVisibilityHint(defaultVis, item?.createdByTeam || user?.team, item?.createdByRole || user?.role);
  }
  const isAssignedToMe = Boolean(item && (item.managers || []).includes(user?.name));
  const canModifyMemo = canModifyFields || (user?.role === 'member' && isAssignedToMe);
  $('schMemo').disabled = !canModifyMemo;

  if (user?.role === 'admin' && !isNew && !infoOnly) {
    ensureChecklistIndexSubscribed();
  }
  syncScheduleModalChecklistButton(item?.id || '');
  $('btnCopySingleSchedule').classList.toggle('hidden', isNew);
  $('btnSaveSchedule').classList.toggle('hidden', !canModifyFields && !canModifyManagers && !canModifyMemo);
  $('btnDeleteSchedule').classList.toggle('hidden', isNew || !canDeleteScheduleItem(item, user));
  syncMobileSelectTrigger($('schArtist'));
  if (item) markScheduleSeen(item);
  openModal('scheduleModal');
  const modalEl = document.querySelector('#scheduleModal .modal');
  if (modalEl) modalEl.scrollTop = 0;
  document.querySelectorAll('#scheduleModal .modal-col-left, #scheduleModal .modal-col-right').forEach((c) => {
    c.scrollTop = 0;
  });

  const memoEl = $('schMemo');
  const hasTransit = !$('mngTransitPanel')?.classList.contains('hidden');
  modalEl?.classList.toggle('has-mng-transit', hasTransit);
  if (window.innerWidth > 960) {
    memoEl.style.height = '';
  } else {
    memoEl.style.height = 'auto';
    memoEl.style.height = `${Math.max(180, Math.min(360, memoEl.scrollHeight + 8))}px`;
  }
}

export function updateRoleHintBanner(role) {
  const normalized = role === 'manager' ? 'lead' : role;
  $('stfRoleHint').textContent = ROLE_DESCRIPTIONS[normalized] || '';
}

export function openStaffModal(email = '') {
  const user = getEffectiveUser();
  const existing = email ? state.staffList.find((s) => String(s.email || '').toLowerCase() === email.toLowerCase()) : null;
  if (existing?.role === 'admin' && user?.role !== 'admin') {
    showAppAlert('총괄 관리자의 권한은 수정할 수 없습니다.');
    return;
  }

  const isEdit = Boolean(existing);
  const normalizedRole = existing ? (existing.role === 'manager' ? 'lead' : existing.role) : 'member';

  const badgeEl = $('staffModalModeBadge');
  badgeEl.textContent = isEdit ? 'EDIT PERMISSIONS' : 'NEW MEMBER';
  badgeEl.className = `staff-mode-badge ${isEdit ? 'is-edit' : 'is-new'}`;

  $('staffModalTitle').textContent = isEdit ? '직원 권한 수정' : '새 직원 등록';
  $('staffModalSubtitle').textContent = isEdit
    ? '소속 팀, 권한 등급 및 세부 허용 권한을 변경합니다.'
    : '로그인 계정 생성과 소속·권한 설정을 한 번에 완료합니다.';

  const heroEl = $('staffEditHero');
  if (isEdit) {
    heroEl.classList.remove('hidden');
    $('staffHeroAvatar').textContent = (existing.name || existing.email || '?').trim().charAt(0).toUpperCase();
    $('staffHeroName').textContent = existing.name || '';
    $('staffHeroEmail').textContent = existing.email || '';
    $('staffHeroRole').textContent = ROLE_LABELS[normalizedRole] || normalizedRole;
  } else {
    heroEl.classList.add('hidden');
  }

  $('stfOrigEmail').value = existing?.email || '';
  $('stfName').value = existing?.name || '';
  $('stfEmail').value = existing?.email || '';
  $('stfEmail').disabled = isEdit;

  $('stfInitPwWrap').classList.toggle('hidden', isEdit);
  $('stfInitPassword').value = 'mpmg0014!';
  $('stfInitPassword').type = 'text';
  $('stfInitPassword').required = !isEdit;
  $('btnToggleInitPw').textContent = '숨김';

  $('stfEditPwWrap').classList.toggle('hidden', !isEdit);

  const resolvedTeam = existing?.team || 'none';
  $('stfTeam').value = resolvedTeam;
  if ($('stfStylistWrap')) {
    $('stfStylistWrap').classList.toggle('hidden', resolvedTeam !== 'management');
  }
  if ($('stfIsStylist')) {
    $('stfIsStylist').checked = resolvedTeam === 'management' && isStylistStaff(existing);
  }
  if ($('stfDesignerWrap')) {
    $('stfDesignerWrap').classList.toggle('hidden', resolvedTeam !== 'creative');
  }
  if ($('stfIsDesigner')) {
    $('stfIsDesigner').checked = resolvedTeam === 'creative' && isDesignerStaff(existing);
  }
  $('stfRole').value = normalizedRole;
  const adminOpt = $('stfRole').querySelector('option[value="admin"]');
  if (adminOpt) adminOpt.disabled = user?.role !== 'admin';
  updateRoleHintBanner(normalizedRole);

  const preset = ROLE_PRESETS[normalizedRole] || ROLE_PRESETS.member;
  $('permCreate').checked = Boolean(existing ? existing.canCreate : preset.canCreate);
  $('permEdit').checked = Boolean(existing ? existing.canEdit : preset.canEdit);
  const isMngMemberDefault = normalizedRole === 'member' && resolvedTeam === 'management';
  $('permAssign').checked = Boolean(
    existing ? (existing.canAssign || isMngMemberDefault) : (preset.canAssign || isMngMemberDefault)
  );
  const isMngLeadDefault = normalizedRole === 'lead' && resolvedTeam === 'management';
  $('permAssignAllDepts').checked = Boolean(
    existing
      ? (existing.canAssignAllDepts ?? (isAdminRole(normalizedRole) || isMngLeadDefault))
      : (preset.canAssignAllDepts || isMngLeadDefault)
  );
  $('permDelete').checked = Boolean(existing ? existing.canDelete : preset.canDelete);
  $('permStats').checked = Boolean(existing ? existing.canStats : preset.canStats);
  $('permViewLogs').checked = Boolean(
    existing ? (existing.canViewLogs ?? isAdminRole(normalizedRole)) : preset.canViewLogs
  );
  $('permExport').checked = Boolean(existing ? existing.canExport : preset.canExport);

  $('staffFormMsg').textContent = '';
  $('btnDeleteStaff').classList.toggle('hidden', !isEdit);
  $('btnSaveStaff').textContent = isEdit ? '변경 저장' : '직원 등록';
  syncMobileSelectTriggers($('staffModal'));
  openModal('staffModal');
}

// =========================================================
// [v20] 법인 차량 배차표 모달 렌더링
// =========================================================
export function renderVehicleBoardModal() {
  ensureVehicleLoansSubscribed();
  const user = getEffectiveUser();
  const canLoan = canManageVehicleLoans(user);
  const isWeek = state.vbMode === 'week';
  $('btnVbModeDay').classList.toggle('btn-primary', !isWeek);
  $('btnVbModeWeek').classList.toggle('btn-primary', isWeek);
  $('btnAddVehicleLoan')?.classList.toggle('hidden', !canLoan);

  if (!isWeek) {
    const ds = state.vbDate || getTodayKstStr();
    $('vbDateLabel').textContent = formatShortDateLabel(ds);
    const usageMap = getVehicleUsageMapForDate(ds);

    let usedCount = 0;
    let loanCount = 0;
    let conflictCount = 0;
    let mngTotal = 0;
    let mngFree = 0;

    const renderCarRow = (plate, ownerKey) => {
      const usages = usageMap.get(plate) || [];
      const isFree = usages.length === 0;
      const isMintpaper = ownerKey === 'mintpaper';
      const hasAllDay = usages.some((u) => isUsageAllDay(u));
      if (!isFree && !isMintpaper) usedCount++;
      if (ownerKey === 'management') {
        mngTotal++;
        if (isFree) mngFree++;
      }
      const plateLoanCnt = usages.filter((u) => u.type === 'loan').length;
      loanCount += plateLoanCnt;
      const distinctKeys = new Set(usages.map((u) => u.conflictKey || u.artist)).size;
      const isConflict = usages.length >= 2 && distinctKeys >= 2;
      if (isConflict) conflictCount++;

      let badgeHtml;
      if (isMintpaper && isFree) {
        badgeHtml = '<span class="badge badge-mintpaper-only">전용 차량 · 별도 관리</span>';
      } else if (isFree) {
        badgeHtml = '<span class="badge badge-confirmed">운행 가능</span>';
      } else if (isConflict) {
        badgeHtml = `<span class="badge badge-conflict">중복 배차 · ${usages.length}건</span>`;
      } else if (hasAllDay) {
        badgeHtml = '<span class="badge badge-allday-lock">종일 배차</span>';
      } else if (plateLoanCnt === usages.length) {
        const loneTheme = getLoanTeamTheme(usages[0]?.taskLabel);
        badgeHtml = `<span class="badge ${loneTheme.badgeCls}">${esc(usages[0]?.taskLabel || '타팀')} 배차 · ${usages.length}건</span>`;
      } else {
        badgeHtml = `<span class="badge badge-assigned">시간 배차 · ${usages.length}건</span>`;
      }

      // 총괄 관리자는 전체 차량, 매니지먼트팀은 매니지먼트 차량 카드 전체 클릭으로 바로 배차
      const canBookThisCar = canLoan && canBookVehicleForUser(user, ownerKey) && !hasAllDay;
      const bookableAttrs = canBookThisCar
        ? ` role="button" tabindex="0" data-open-vehicle-loan="" data-vl-preset-plate="${esc(plate)}" data-vl-preset-date="${esc(ds)}"`
        : '';

      const itemsHtml = usages.length === 0
        ? ''
        : `<div class="vb-car-items">${usages.map((u) => {
            if (u.type === 'loan') {
              const lTheme = getLoanTeamTheme(u.taskLabel);
              const dataAttr = canLoan ? `data-open-vehicle-loan="${esc(u.loanId)}"` : '';
              const cursorStyle = canLoan ? '' : 'cursor:default;';
              return `
                <button type="button" class="vb-assign-btn" style="--accent:${lTheme.accent};--row-bg:${lTheme.bg};${cursorStyle}" ${dataAttr}>
                  <div style="min-width:0;flex:1;">
                    <span style="font-size:11px;font-weight:700;color:${lTheme.text};margin-right:6px;">${esc(u.time)}</span>
                    <strong style="color:var(--text);">${esc(u.title)}</strong>
                  </div>
                  <span class="badge ${lTheme.badgeCls}" style="font-size:11px;">${esc(u.taskLabel)}${canLoan ? ' · 수정' : ''}</span>
                </button>
              `;
            }
            const theme = getArtistTheme(u.schedule);
            const mgrStr = u.members.length > 0 ? u.members.join(' · ') : '-';
            const teamBadgeCls = u.deptKey ? `badge-team-${u.deptKey}` : 'badge-team-management';
            return `
              <button type="button" class="vb-assign-btn" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(u.scheduleId)}">
                <div style="min-width:0;flex:1;">
                  <span style="font-size:11px;font-weight:700;color:var(--muted);margin-right:6px;">${esc(u.time)}</span>
                  <strong style="color:var(--text);">${esc(u.title)}</strong>
                </div>
                <span class="badge ${teamBadgeCls}" style="font-size:11px;">${esc(u.deptLabel)} · ${esc(mgrStr)}</span>
              </button>
            `;
          }).join('')}</div>`;

      const rowStateCls = [
        isConflict ? 'is-conflict' : isMintpaper ? 'is-external-fleet' : isFree ? 'is-free' : '',
        canBookThisCar ? 'is-bookable' : '',
      ].filter(Boolean).join(' ');

      return `
        <div class="vb-car-row ${rowStateCls}"${bookableAttrs}>
          <div class="vb-car-head">
            <span class="vb-car-plate">${esc(plate)}</span>
            <div class="vb-car-head-right">
              ${badgeHtml}
            </div>
          </div>
          ${itemsHtml}
        </div>
      `;
    };

    const extraPlates = Array.from(usageMap.keys()).filter((p) => !VEHICLE_LIST.includes(p));
    const sectionsHtml = VEHICLE_OWNER_GROUPS.map((grp) => {
      const plates = VEHICLE_META.filter((v) => v.owner === grp.key).map((v) => v.plate);
      if (grp.key === 'management' && extraPlates.length > 0) {
        plates.push(...extraPlates);
      }
      return `
        <div class="vb-owner-section">
          <div class="vb-owner-head">
            <span class="uc-team ${grp.cls}">${esc(grp.label)}</span>
            <span class="vb-owner-note">${plates.length}대${grp.note ? ` · ${esc(grp.note)}` : ''}</span>
          </div>
          <div class="vb-list">${plates.map((p) => renderCarRow(p, grp.key)).join('')}</div>
        </div>
      `;
    }).join('');

    $('vbSummaryStrip').innerHTML = `
      <span class="badge badge-confirmed">매니지먼트 가용 ${mngFree}/${mngTotal}대</span>
      <span class="badge badge-assigned">배차중 ${usedCount}대</span>
      ${loanCount > 0 ? `<span class="badge badge-loan">타팀 배차 ${loanCount}건</span>` : ''}
      ${conflictCount > 0 ? `<span class="badge badge-conflict">중복 주의 ${conflictCount}대</span>` : ''}
    `;
    $('vbContent').innerHTML = sectionsHtml;
    return;
  }

  // 주간 차량 배차표 (민트페이퍼 전용 차량 제외 · 매니지먼트 + 크리에이티브 차량 표시)
  const weekDates = getWeekDates(state.vbDate || getTodayKstStr());
  $('vbDateLabel').textContent = formatWeekRangeLabel(weekDates[0], weekDates[6]);
  const dayMaps = weekDates.map((ds) => getVehicleUsageMapForDate(ds));
  const allPlates = VEHICLE_META.filter((v) => v.owner !== 'mintpaper').map((v) => v.plate);
  for (const m of dayMaps) {
    for (const v of m.keys()) {
      if (getVehicleOwner(v) !== 'mintpaper' && !allPlates.includes(v)) allPlates.push(v);
    }
  }

  let totalBookedSlots = 0;
  const headCols = weekDates.map((ds) => `<th>${dateBadgeHtml(ds, true)}</th>`).join('');
  const bodyRows = allPlates.map((plate) => {
    const owner = getVehicleOwner(plate);
    const ownerTag = owner === 'creative'
      ? '<div style="font-size:10px;font-weight:700;color:var(--team-creative-text);margin-top:2px;">크리에이티브</div>'
      : '<div style="font-size:10px;font-weight:700;color:var(--team-management-text);margin-top:2px;">매니지먼트</div>';
    const tds = weekDates.map((ds, idx) => {
      const usages = dayMaps[idx].get(plate) || [];
      if (usages.length === 0) {
        return `<td><div class="vb-week-free">-</div></td>`;
      }
      totalBookedSlots++;
      return `<td>${usages.map((u) => {
        if (u.type === 'loan') {
          const lTheme = getLoanTeamTheme(u.taskLabel);
          const dataAttr = canLoan ? `data-open-vehicle-loan="${esc(u.loanId)}"` : '';
          const curStyle = canLoan ? '' : 'cursor:default;';
          return `<button type="button" class="vb-week-pill" style="--accent:${lTheme.accent};--row-bg:${lTheme.bg};color:${lTheme.text};${curStyle}" ${dataAttr} title="${esc(`[타팀 배차] ${u.time} ${u.title}`)}">${esc(u.taskLabel)}</button>`;
        }
        const theme = getArtistTheme(u.schedule);
        return `<button type="button" class="vb-week-pill" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(u.scheduleId)}" title="${esc(`${u.time} ${u.title} (${u.members.join(', ')})`)}">${esc(u.artistLabel)} · ${esc(u.members[0] || u.taskLabel)}</button>`;
      }).join('')}</td>`;
    }).join('');
    return `<tr><td><div>${esc(plate)}</div>${ownerTag}</td>${tds}</tr>`;
  }).join('');

  $('vbSummaryStrip').innerHTML = `
    <span class="badge badge-assigned">이번 주 배차 슬롯 ${totalBookedSlots}건</span>
    <span style="color:var(--muted);font-weight:600;">항목을 클릭하면 상세 내용을 확인하거나 수정할 수 있습니다.</span>
  `;
  $('vbContent').innerHTML = `
    <div class="vb-week-wrap">
      <table class="vb-week-table">
        <thead><tr><th>차량번호</th>${headCols}</tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>
  `;
}

export function openVehicleBoardModal(presetDate = '') {
  ensureVehicleLoansSubscribed();
  state.vbDate = presetDate || (state.viewMode === 'calendar' ? state.selectedDate : state.viewMode === 'week' ? state.weekBaseDate : state.listBaseDate) || getTodayKstStr();
  const targetYear = Number(state.vbDate.slice(0, 4));
  if (!isDateCoveredBySubscribedRange(state.vbDate)) ensureVbYearLoaded(targetYear);
  renderVehicleBoardModal();
  openModal('vehicleBoardModal');
}

export function refreshVehicleLoanOptions(preferredPlate = '') {
  const user = getEffectiveUser();
  const isSuperAdmin = user?.role === 'admin';
  const dateStr = $('vlDate').value || getTodayKstStr();
  const editingId = $('vlId').value || '';
  const curSelected = preferredPlate || $('vlVehicle').value || '';

  const lblEl = $('vlVehicleLabel');
  if (lblEl) lblEl.textContent = isSuperAdmin ? '차량번호 (전체 차량)' : '차량번호 (매니지먼트 차량)';

  const groups = isSuperAdmin
    ? VEHICLE_OWNER_GROUPS
    : VEHICLE_OWNER_GROUPS.filter((g) => g.key === 'management');

  let firstAvailable = '';
  const allAllowedPlates = [];
  const buildOpt = (plate) => {
    allAllowedPlates.push(plate);
    const st = getVehicleDayStatus(plate, dateStr, editingId);
    const disabled = st.hasAllDay;
    if (!disabled && !firstAvailable) firstAvailable = plate;
    const suffix = st.hasAllDay
      ? ' (종일 배차 · 불가)'
      : st.timedUsages.length > 0
        ? ` (시간 배차 · ${st.timedUsages.map((u) => u.time).join(', ')} 외 가능)`
        : ' (배차 가능)';
    return `<option value="${esc(plate)}" ${disabled ? 'disabled' : ''}>${esc(plate + suffix)}</option>`;
  };

  let htmlOpts = '';
  if (isSuperAdmin) {
    htmlOpts = groups.map((grp) => {
      const plates = getVehiclesForDept(grp.key);
      return `<optgroup label="${esc(grp.label)}">${plates.map(buildOpt).join('')}</optgroup>`;
    }).join('');
  } else {
    const mngPlates = getVehiclesForDept('management');
    htmlOpts = mngPlates.map(buildOpt).join('');
  }

  const selEl = $('vlVehicle');
  selEl.innerHTML = htmlOpts;

  const canPickPreferred = curSelected && !getVehicleDayStatus(curSelected, dateStr, editingId).hasAllDay && allAllowedPlates.includes(curSelected);
  if (canPickPreferred) {
    selEl.value = curSelected;
  } else if (firstAvailable) {
    selEl.value = firstAvailable;
  } else {
    selEl.value = '';
  }

  syncMobileSelectTrigger($('vlVehicle'));
  updateVehicleLoanHint();
}

export function updateVehicleLoanHint() {
  const hintEl = $('vlVehicleHint');
  const saveBtn = $('btnSaveVehicleLoan');
  const dateStr = $('vlDate').value || getTodayKstStr();
  const editingId = $('vlId').value || '';
  const plate = $('vlVehicle').value;

  if (!plate) {
    hintEl.classList.remove('hidden');
    hintEl.classList.add('is-error');
    hintEl.textContent = '선택한 날짜에 모든 매니지먼트 차량이 종일 배차되어 타팀 배차가 불가합니다.';
    if (saveBtn) saveBtn.disabled = true;
    return;
  }

  const st = getVehicleDayStatus(plate, dateStr, editingId);
  if (st.hasAllDay) {
    hintEl.classList.remove('hidden');
    hintEl.classList.add('is-error');
    hintEl.textContent = `${plate} 차량은 해당 날짜에 종일 배차되어 있어 선택할 수 없습니다.`;
    if (saveBtn) saveBtn.disabled = true;
  } else if (st.timedUsages.length > 0) {
    hintEl.classList.remove('hidden');
    hintEl.classList.remove('is-error');
    const listStr = st.timedUsages.map((u) => `${u.time} (${u.title})`).join(' / ');
    hintEl.textContent = `시간 배차 차량입니다. 기존 일정 시간(${listStr})을 피해 배차해 주세요.`;
    if (saveBtn) saveBtn.disabled = false;
  } else {
    hintEl.classList.add('hidden');
    hintEl.classList.remove('is-error');
    hintEl.textContent = '';
    if (saveBtn) saveBtn.disabled = false;
  }
}

export function openVehicleLoanModal(loanId = '', presetPlate = '', presetDate = '') {
  ensureVehicleLoansSubscribed();
  const user = getEffectiveUser();
  if (!canManageVehicleLoans(user)) {
    showToast('타팀 배차 기록은 매니지먼트팀만 관리할 수 있습니다.', 'warn');
    return;
  }
  const existing = loanId ? (state.vehicleLoans || []).find((l) => l.id === loanId) : null;
  const isEdit = Boolean(existing);

  const dateVal = existing?.date || presetDate || state.vbDate || getTodayKstStr();
  const startVal = existing?.startTime || '00:00';
  const endVal = existing?.endTime || '00:00';
  const isAllDay = !startVal || (startVal === '00:00' && (!endVal || endVal === '00:00'));

  // 만약 presetPlate가 종일 배차된 경우 바로 안내
  if (!isEdit && presetPlate) {
    const st = getVehicleDayStatus(presetPlate, dateVal);
    if (st.hasAllDay) {
      showToast(`${presetPlate} 차량은 종일 배차되어 타팀 배차가 불가합니다.`, 'warn');
      return;
    }
  }

  $('vehicleLoanModalTitle').textContent = isEdit ? '타팀 배차 수정' : '타팀 배차 기록';
  $('vlId').value = existing?.id || '';
  $('vlDate').value = dateVal;
  $('vlAllDayToggle').checked = isAllDay;
  $('vlTimeRow').classList.toggle('hidden', isAllDay);
  $('vlStart').value = isAllDay ? '09:00' : startVal;
  $('vlEnd').value = isAllDay ? '18:00' : endVal;

  refreshVehicleLoanOptions(existing?.vehicle || presetPlate || '');

  const initTeam = isEdit && ALLOWED_LOAN_TEAMS.includes(existing?.borrowerTeam)
    ? existing.borrowerTeam
    : '';
  $('vlTeam').value = initTeam;
  document.querySelectorAll('#vlTeamPresets .loan-team-chip').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.vlTeam === initTeam);
  });

  $('vlBorrower').value = existing?.borrowerName || '';
  $('vlPurpose').value = existing?.purpose || '';

  const metaEl = $('vlMetaNote');
  if (isEdit && existing.createdByName) {
    metaEl.classList.remove('hidden');
    const ts = formatShortTimestamp(existing.updatedAtMs);
    metaEl.textContent = `기록자: ${existing.createdByName}${ts ? ` (${ts})` : ''}`;
  } else {
    metaEl.classList.add('hidden');
  }

  $('btnDeleteVehicleLoan').classList.toggle('hidden', !isEdit);
  openModal('vehicleLoanModal');
}

export function openMyAccountModal() {
  const real = getRealStaffProfile();
  if (!real) return;
  $('myName').value = real.name || '';
  $('myEmail').value = real.email || '';
  $('pwCurrent').value = '';
  $('pwNew').value = '';
  $('pwConfirm').value = '';
  $('pwChangeMsg').textContent = '';
  syncThemeButtonsUI(getStoredThemeMode(), isDarkThemeActive() ? 'dark' : 'light');
  openModal('myAccountModal');
}

// 커스텀 다이얼로그 버튼 및 Enter 이벤트
export const submitAppDialog = () => {
  if (!appRuntime.activeDialogResolver) return;
  const inputWrapHidden = $('appDialogInputWrap').classList.contains('hidden');
  const resolve = appRuntime.activeDialogResolver;
  if (!inputWrapHidden) {
    const val = $('appDialogInput').value;
    if (appRuntime.activeDialogExpectedText !== null && val.trim() !== appRuntime.activeDialogExpectedText) {
      $('appDialogError').textContent = `"${appRuntime.activeDialogExpectedText}"를 정확히 입력해 주세요.`;
      $('appDialogInput').focus();
      return;
    }
    appRuntime.activeDialogResolver = null;
    appRuntime.activeDialogCancelVal = null;
    appRuntime.activeDialogExpectedText = null;
    closeModal('appDialogModal');
    resolve(val);
    return;
  }
  const isAlert = $('appDialogCancel').classList.contains('hidden');
  appRuntime.activeDialogResolver = null;
  appRuntime.activeDialogCancelVal = null;
  appRuntime.activeDialogExpectedText = null;
  closeModal('appDialogModal');
  resolve(isAlert ? undefined : true);
};

function normalizeBulkTeam(raw) {
  const v = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!v || v === '없음' || v === '소속없음' || v === 'none' || v === '-' || v === '기타' || v.includes('mpmg') || v.includes('엠피엠지')) return 'none';
  if (v.includes('매니지') || v === 'management' || v === 'mng') return 'management';
  if (v.includes('크리에이') || v.includes('크리') || v === 'creative' || v.includes('영상') || v.includes('사진')) return 'creative';
  if (v.includes('마케') || v === 'marketing' || v === 'mkt') return 'marketing';
  if (v.includes('a&r') || v === 'anr' || v.includes('에이앤알') || v === 'md') return 'anr';
  return 'none';
}

function normalizeBulkRole(raw, isSuperAdmin) {
  const v = String(raw || '').trim().toLowerCase().replace(/\s+/g, '');
  if (!v || v.includes('팀원') || v === 'member' || v === '직원' || v === '사원' || v === '매니저') return 'member';
  if (v.includes('총괄') || v === 'admin') return isSuperAdmin ? 'admin' : 'subadmin';
  if (v.includes('부관리') || v === 'subadmin') return 'subadmin';
  if (v.includes('팀장') || v.includes('리더') || v === 'lead' || v === 'leader') return 'lead';
  if (v.includes('열람') || v.includes('뷰어') || v === 'viewer') return 'viewer';
  return 'member';
}

export function parseBulkStaffText(text) {
  const user = getEffectiveUser();
  const isSuperAdmin = user?.role === 'admin';
  const existingByEmail = new Map(
    state.staffList.map((s) => [String(s.email || '').toLowerCase(), s])
  );
  const seenEmails = new Set();
  const lines = String(text || '').split(/\r?\n/);
  const valid = [];
  const errors = [];

  lines.forEach((rawLine, idx) => {
    const line = rawLine.trim();
    if (!line) return;
    const parts = line.includes('\t')
      ? line.split('\t').map((p) => p.trim())
      : line.split(',').map((p) => p.trim());

    // 헤더 행 자동 건너뛰기
    const firstLow = (parts[0] || '').toLowerCase();
    const secondLow = (parts[1] || '').toLowerCase();
    if (
      idx === 0 &&
      (firstLow === '이름' || firstLow === '성명' || firstLow === 'name') &&
      (secondLow.includes('이메일') || secondLow.includes('email') || secondLow.includes('메일'))
    ) {
      return;
    }

    const name = (parts[0] || '').trim();
    const email = (parts[1] || '').trim().toLowerCase();
    const team = normalizeBulkTeam(parts[2]);
    const role = normalizeBulkRole(parts[3], isSuperAdmin);

    if (!name || !email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.push({ lineNo: idx + 1, raw: line, reason: '이름 또는 이메일 형식 오류' });
      return;
    }
    if (seenEmails.has(email)) {
      errors.push({ lineNo: idx + 1, raw: line, reason: '입력 목록 내 중복 이메일' });
      return;
    }
    const existing = existingByEmail.get(email);
    if (existing?.role === 'admin' && !isSuperAdmin) {
      errors.push({ lineNo: idx + 1, raw: line, reason: '총괄 관리자 계정은 수정 불가' });
      return;
    }
    seenEmails.add(email);
    valid.push({
      name,
      email,
      team,
      role,
      isUpdate: Boolean(existing),
      existing,
    });
  });

  return { valid, errors };
}

export function renderBulkPreview() {
  const text = $('bulkStaffInput').value;
  const wrap = $('bulkPreviewWrap');
  const head = $('bulkPreviewHead');
  const listEl = $('bulkPreviewList');
  const runBtn = $('btnRunBulkImport');

  if (!text.trim()) {
    wrap.classList.add('hidden');
    runBtn.disabled = true;
    runBtn.textContent = '일괄 등록 실행';
    return;
  }

  const { valid, errors } = parseBulkStaffText(text);
  const newCount = valid.filter((v) => !v.isUpdate).length;
  const updCount = valid.filter((v) => v.isUpdate).length;

  wrap.classList.remove('hidden');
  head.innerHTML = `
    <span>인식됨 <strong>${valid.length}명</strong> (신규 ${newCount} · 수정 ${updCount})</span>
    ${errors.length > 0 ? `<span class="badge badge-cancelled">오류 ${errors.length}건</span>` : '<span class="badge badge-confirmed">형식 정상</span>'}
  `;

  const errRows = errors.map(
    (er) => `
      <div class="bulk-preview-row is-error">
        <span class="bulk-preview-left"><strong>${er.lineNo}행</strong> · ${esc(er.reason)}</span>
        <span style="font-size:11px;opacity:0.85;">${esc(er.raw.slice(0, 42))}</span>
      </div>
    `
  );

  const validRows = valid.map((v) => {
    const teamMeta = TEAM_META[v.team];
    const teamBadge = teamMeta
      ? `<span class="uc-team ${teamMeta.cls}">${esc(teamMeta.label)}</span>`
      : '<span class="uc-team team-mpmgmusic">MPMG MUSIC</span>';
    return `
      <div class="bulk-preview-row">
        <div class="bulk-preview-left">
          ${teamBadge}
          <strong>${esc(v.name)}</strong>
          <span style="color:var(--muted);">${esc(v.email)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;">
          <span class="badge badge-artist" style="font-size:10.5px;">${esc(ROLE_LABELS[v.role] || v.role)}</span>
          <span class="badge ${v.isUpdate ? 'badge-info' : 'badge-confirmed'}" style="font-size:10.5px;">${v.isUpdate ? '업데이트' : '신규'}</span>
        </div>
      </div>
    `;
  });

  listEl.innerHTML = errRows.concat(validRows).join('') || '<div style="padding:12px;color:var(--muted);font-size:12px;">인식된 직원이 없습니다.</div>';
  runBtn.disabled = valid.length === 0;
  runBtn.textContent = valid.length > 0 ? `${valid.length}명 일괄 등록 실행` : '일괄 등록 실행';
}

export function openBulkStaffModal() {
  $('bulkStaffInput').value = '';
  $('bulkInitPassword').value = 'mpmg0014!';
  $('bulkInitPassword').type = 'text';
  $('btnToggleBulkPw').textContent = '숨김';
  $('bulkPreviewWrap').classList.add('hidden');
  $('bulkProgressWrap').classList.add('hidden');
  $('bulkResultLog').innerHTML = '';
  $('btnRunBulkImport').disabled = true;
  $('btnRunBulkImport').textContent = '일괄 등록 실행';
  openModal('bulkStaffModal');
}

