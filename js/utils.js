// MPMG MUSIC Schedule v55 — utils.js

import {
  $,
  ROLE_PRESETS,
  ARTIST_ALIAS_DEFS,
  ARTIST_KR_NAMES,
  ARTIST_SUMMARY_ORDER,
  ARTIST_THEMES,
  ATTENDANCE_CALENDARS,
  ATTENDANCE_CATEGORIES,
  DEPT_TASKS,
  CONFLICT_EXEMPT_TASKS,
  EXTERNAL_LABELS,
  INFO_ONLY_CATEGORIES,
  LOAN_TEAM_THEME,
  REF_ONLY_CALENDARS,
  REF_ONLY_CATEGORIES,
  THEME_MODE_STORAGE_KEY,
  THEME_MOON_SVG,
  THEME_SUN_SVG,
  VEHICLE_META,
  VEHICLE_OWNER_MAP,
  appRuntime,
  state,
} from './firebase-state.js?v=101';
import { isUsageAllDay, saveUserSeenPrefs } from './data-sync.js?v=101';
import {
  cancelledBadgeHtml,
  managerCellHtml,
  renderActiveTab,
  renderAppShell,
  renderCalDayModal,
  timeLabel,
} from './views-schedule.js?v=101';
import { renderVehicleBoardModal } from './modals.js?v=101';

export function getStoredThemeMode() {
  try {
    const saved = localStorage.getItem(THEME_MODE_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark' || saved === 'system') return saved;
  } catch (_) {}
  return 'system';
}

function resolveEffectiveTheme(mode) {
  if (mode === 'dark') return 'dark';
  if (mode === 'light') return 'light';
  return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export function isDarkThemeActive() {
  return document.documentElement.dataset.theme === 'dark';
}

export function syncThemeButtonsUI(mode, resolved) {
  const isDark = resolved === 'dark';
  const iconSvg = isDark ? THEME_SUN_SVG : THEME_MOON_SVG;
  const tipText = isDark ? '라이트 모드로 전환' : '다크 모드로 전환';
  for (const id of ['btnThemeToggle', 'btnAuthThemeToggle']) {
    const btn = document.getElementById(id);
    if (!btn) continue;
    btn.innerHTML = iconSvg;
    btn.title = tipText;
    btn.setAttribute('aria-label', tipText);
  }
  document.querySelectorAll('[data-theme-mode-opt]').forEach((el) => {
    el.classList.toggle('active', el.dataset.themeModeOpt === mode);
  });
}

function repaintLoginInputs() {
  try {
    const targets = [
      document.getElementById('loginIdWrap'),
      document.getElementById('loginPwWrap'),
      document.getElementById('loginEmail'),
      document.getElementById('loginPassword'),
    ].filter(Boolean);
    targets.forEach((el) => {
      const prevDisplay = el.style.display;
      el.style.backgroundColor = '';
      el.style.color = '';
      el.style.display = 'none';
      void el.offsetHeight;
      el.style.display = prevDisplay;
    });
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => {
        targets.forEach((el) => {
          void el.offsetHeight;
        });
      });
    }
  } catch (_) {}
}

export function applyThemeMode(mode, opts = {}) {
  const { persist = true, rerender = true } = opts;
  const safeMode = mode === 'light' || mode === 'dark' || mode === 'system' ? mode : 'system';
  const resolved = resolveEffectiveTheme(safeMode);
  document.documentElement.dataset.theme = resolved;
  document.documentElement.dataset.themeMode = safeMode;
  const meta = document.getElementById('metaThemeColor');
  if (meta) meta.setAttribute('content', resolved === 'dark' ? '#0b1120' : '#29298c');
  if (persist) {
    try { localStorage.setItem(THEME_MODE_STORAGE_KEY, safeMode); } catch (_) {}
  }
  syncThemeButtonsUI(safeMode, resolved);
  repaintLoginInputs();
  if (rerender && typeof state !== 'undefined' && state.staffLoaded) {
    try {
      if (typeof renderActiveTab === 'function') renderActiveTab();
      const vbEl = document.getElementById('vehicleBoardModal');
      if (vbEl && !vbEl.classList.contains('hidden') && typeof renderVehicleBoardModal === 'function') {
        renderVehicleBoardModal();
      }
      const cdEl = document.getElementById('calDayModal');
      if (cdEl && !cdEl.classList.contains('hidden') && state.calDayModalDate && typeof renderCalDayModal === 'function') {
        renderCalDayModal(state.calDayModalDate);
      }
    } catch (_) {}
  }
  return resolved;
}

export function canUseManagementTools(user) {
  if (!user) return false;
  return user.team === 'management' || user.role === 'admin';
}

export function normalizeArtistCode(code) {
  const c = String(code || '').trim();
  if (c === 'ORR') return 'OurR';
  if (c === 'IMZ') return 'imzoo';
  return c || '미분류';
}

export function getArtistDisplayName(code) {
  return ARTIST_KR_NAMES[code] || code;
}

function escapeRegExpArtist(s) {
  return String(s || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function tryStripArtistAliasPrefix(text, alias, strict = false) {
  const escA = escapeRegExpArtist(alias);
  const reBracket = new RegExp(`^(?:\\(${escA}\\)|\\[${escA}\\])\\s*(?:[-–—:·/|]\\s*)?`, 'i');
  const mBr = text.match(reBracket);
  if (mBr) return text.slice(mBr[0].length).trim();

  const reSep = new RegExp(`^${escA}\\s*[-–—:·/|]\\s*`, 'i');
  const mSep = text.match(reSep);
  if (mSep) return text.slice(mSep[0].length).trim();

  if (!strict) {
    const reSpace = new RegExp(`^${escA}\\s+(?=[\\(\\[가-힣A-Za-z0-9])`, 'i');
    const mSp = text.match(reSpace);
    if (mSp) return text.slice(mSp[0].length).trim();
  }
  return null;
}

export function formatScheduleDisplayTitle(artistCode, rawTitle) {
  const rawCode = String(artistCode || '').trim();
  const normCode = rawCode === 'ORR' ? 'OurR' : rawCode === 'IMZ' ? 'imzoo' : rawCode;
  const ignoreCodes = new Set(['', '기타', '미분류', '합주', '섭외', '근태']);

  let matchedDef = ARTIST_ALIAS_DEFS.find(
    (d) =>
      d.code.toLowerCase() === normCode.toLowerCase() ||
      d.display.toLowerCase() === normCode.toLowerCase() ||
      d.aliases.some((a) => a.toLowerCase() === normCode.toLowerCase())
  );

  let cleanTitle = String(rawTitle || '').trim();
  if (!cleanTitle) cleanTitle = '(제목 없음)';

  let leadingTag = '';
  const mTag = cleanTitle.match(/^((?:\[[^\]]+\]|\([^)]+\))\s*)/);
  if (mTag) {
    const candTag = mTag[1];
    const inner = candTag.trim().replace(/^[\[\(]|[\]\)]$/g, '').trim().toLowerCase();
    const isArtistTag = ARTIST_ALIAS_DEFS.some(
      (d) =>
        d.code.toLowerCase() === inner ||
        d.display.toLowerCase() === inner ||
        d.aliases.some((a) => a.toLowerCase() === inner)
    );
    if (!isArtistTag) {
      const rest = cleanTitle.slice(candTag.length).trim();
      if (rest) {
        leadingTag = candTag.trim();
        cleanTitle = rest;
      }
    }
  }

  if (!matchedDef) {
    for (const def of ARTIST_ALIAS_DEFS) {
      const strictSet = new Set(def.strictAliases || []);
      const sortedAliases = def.aliases.slice().sort((a, b) => b.length - a.length);
      for (const alias of sortedAliases) {
        const stripped = tryStripArtistAliasPrefix(cleanTitle, alias, strictSet.has(alias));
        if (stripped !== null) {
          matchedDef = def;
          break;
        }
      }
      if (matchedDef) break;
    }
  }

  const artistDisplay = matchedDef
    ? matchedDef.display
    : (!ignoreCodes.has(normCode) ? (ARTIST_KR_NAMES[normCode] || normCode) : '');

  const aliasesToStrip = new Set();
  if (matchedDef) {
    aliasesToStrip.add(matchedDef.code);
    aliasesToStrip.add(matchedDef.display);
    for (const a of matchedDef.aliases) aliasesToStrip.add(a);
  } else if (artistDisplay) {
    aliasesToStrip.add(artistDisplay);
    if (normCode) aliasesToStrip.add(normCode);
  }
  const stripList = Array.from(aliasesToStrip).filter(Boolean).sort((a, b) => b.length - a.length);
  const strictSet = new Set(matchedDef?.strictAliases || []);

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const alias of stripList) {
      const isStrict = strictSet.has(alias) && normCode !== 'SURL';
      const next = tryStripArtistAliasPrefix(cleanTitle, alias, isStrict);
      if (next !== null && next.length > 0) {
        cleanTitle = next;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }

  const finalBody = leadingTag ? `${leadingTag} ${cleanTitle}`.trim() : cleanTitle;
  if (artistDisplay && stripList.some((a) => a.toLowerCase() === finalBody.toLowerCase())) {
    return artistDisplay;
  }
  return artistDisplay ? `${artistDisplay} · ${finalBody}` : finalBody;
}

export function formatDisplayTitle(s) {
  if (!s) return '(제목 없음)';
  return formatScheduleDisplayTitle(s.artist, getDisplayTitle(s));
}

export function getArtistTheme(s) {
  const dark = isDarkThemeActive();
  const resolveTheme = (t) => ({
    accent: dark && t.darkAccent ? t.darkAccent : t.accent,
    bg: dark ? (t.darkBg || '#161f2e') : t.bg,
  });
  if (!s) return dark ? { accent: '#64748b', bg: '#111827' } : { accent: '#cbd5e1', bg: '#ffffff' };
  if (isCancelledSchedule(s)) return dark ? { accent: '#f87171', bg: '#2b1417' } : { accent: '#f87171', bg: '#fff5f5' };
  if (ARTIST_THEMES[s.artist]) return resolveTheme(ARTIST_THEMES[s.artist]);
  const prefix = getDisplayTitle(s).replace(/^\([^)]+\)\s*/, '').split(/[\s-(]/)[0].trim();
  if (ARTIST_THEMES[prefix]) return resolveTheme(ARTIST_THEMES[prefix]);
  return isInfoOnly(s)
    ? (dark ? { accent: '#64748b', bg: '#161f2e' } : { accent: '#cbd5e1', bg: '#f8fafc' })
    : (dark ? { accent: '#60a5fa', bg: '#102138' } : { accent: '#60a5fa', bg: '#f3f8ff' });
}

export function isAdminRole(role) {
  return role === 'admin' || role === 'subadmin';
}

export function isLeadOrAbove(role) {
  return isAdminRole(role) || role === 'lead' || role === 'manager';
}

export function canDeleteScheduleItem(item, user) {
  if (!item || !user?.canDelete) return false;
  if (item.source === 'daouoffice') {
    return isLeadOrAbove(user.role);
  }
  return true;
}

export function canManageVehicleLoans(user) {
  if (!user) return false;
  return user.team === 'management' || user.role === 'admin';
}

export function canAssignAllDepartments(user) {
  if (!user) return false;
  if (isAdminRole(user.role)) return true;
  if (user.canAssignAllDepts) return true;
  return (user.role === 'lead' || user.role === 'manager') && user.team === 'management' && Boolean(user.canAssign);
}

export function canMarkOtherDeptsNone(user) {
  return canAssignAllDepartments(user);
}

export function canAssignOwnManagement(user) {
  if (!user) return false;
  return user.team === 'management' && user.role === 'member';
}

export function canAssignSchedules(user) {
  if (!user) return false;
  return isAdminRole(user.role) || Boolean(user.canAssign) || canAssignOwnManagement(user);
}

export function canAssignDepartment(user, deptKey) {
  if (!user || !canAssignSchedules(user)) return false;
  if (canAssignAllDepartments(user)) return true;
  return Boolean(user.team && user.team === deptKey);
}

const STAFF_ROLE_SORT_ORDER = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };

export function compareStaffByRoleAndName(a, b) {
  const ra = STAFF_ROLE_SORT_ORDER[a?.role] ?? 9;
  const rb = STAFF_ROLE_SORT_ORDER[b?.role] ?? 9;
  if (ra !== rb) return ra - rb;
  return String(a?.name || '').localeCompare(String(b?.name || ''), 'ko');
}

export function isStylistStaff(s) {
  if (!s) return false;
  if (typeof s.isStylist === 'boolean') return s.isStylist;
  return (s.team || 'none') === 'management' && String(s.name || '').trim() === '장재희';
}

export function getTaskCustomText(td) {
  if (!td || td.none) return '';
  return String(td.otherText || '').trim();
}

export function isTaskEffectivelyNone(deptData, deptKey, taskKey) {
  const td = deptData?.[taskKey];
  if (td?.none) return true;
  // [v81] A&R 현장 업무 추가 전 이미 A&R 전체 없음(comm·md 모두 none) 처리된 기존 일정 하위 호환
  if (deptKey === 'anr' && taskKey === 'field' && !td) {
    return Boolean(deptData?.comm?.none) && Boolean(deptData?.md?.none);
  }
  return false;
}

export function getTaskExtraOptions(task) {
  if (!task) return [];
  if (Array.isArray(task.extraOptions) && task.extraOptions.length > 0) return task.extraOptions;
  return task.external ? [task.external] : [];
}

export function isDesignerStaff(s) {
  if (!s) return false;
  if ((s.team || 'none') !== 'creative') return false;
  if (typeof s.isDesigner === 'boolean') return s.isDesigner;
  const email = String(s.email || '').trim().toLowerCase();
  const cfg = email ? state.creativeConfigMembers?.[email] : null;
  if (cfg && typeof cfg === 'object') {
    if (cfg.isVideo) return false;
    if (cfg.isDesign) return true;
  }
  return /(?:윤주|정근|선호)$/.test(String(s.name || '').trim());
}

export function getTaskMemberOptions(deptKey, task) {
  const teamStaff = getAssignableStaff()
    .filter((s) => (s.team || 'none') === deptKey)
    .sort(compareStaffByRoleAndName);
  if (deptKey === 'management') {
    if (task?.stylistOnly || task?.key === 'styling') {
      return teamStaff.filter((s) => isStylistStaff(s)).map((s) => s.name);
    }
    return teamStaff.filter((s) => !isStylistStaff(s)).map((s) => s.name);
  }
  if (deptKey === 'creative') {
    return teamStaff.filter((s) => !isDesignerStaff(s)).map((s) => s.name);
  }
  return teamStaff.map((s) => s.name);
}

export function getLoanTeamTheme(teamName) {
  return LOAN_TEAM_THEME[teamName] || {
    key: 'default',
    cls: '',
    badgeCls: 'badge-loan',
    accent: 'var(--team-mintpaper-accent)',
    bg: 'var(--team-mintpaper-bg)',
    text: 'var(--team-mintpaper-text)',
  };
}

export function getVehicleOwner(plate) {
  return VEHICLE_OWNER_MAP.get(plate) || 'management';
}

export function getVehiclesForDept(deptKey) {
  return VEHICLE_META.filter((v) => v.owner === deptKey).map((v) => v.plate);
}

export function canBookVehicleForUser(user, ownerKey) {
  if (!user) return false;
  if (user.role === 'admin') return true;
  return user.team === 'management' && ownerKey === 'management';
}

export function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function pad2(n) {
  return String(n).padStart(2, '0');
}

export function ymKey(y, m) {
  return `${y}-${pad2(m)}`;
}

const kstDowCache = new Map();

const KST_DOW_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

function getKstDow(dateStr) {
  if (!dateStr) return -1;
  if (kstDowCache.has(dateStr)) return kstDowCache.get(dateStr);
  const d = new Date(`${dateStr}T00:00:00+09:00`);
  const dow = isNaN(d.getTime()) ? -1 : d.getDay();
  kstDowCache.set(dateStr, dow);
  return dow;
}

export function dateBadgeHtml(dateStr, small = false) {
  if (!dateStr) return '';
  const dowIdx = getKstDow(dateStr);
  const dowNames = KST_DOW_NAMES;
  const dow = dowIdx >= 0 ? `(${dowNames[dowIdx]})` : '';
  const [, mm, dd] = dateStr.split('-');
  const isToday = dateStr === getTodayKstStr();
  const cls = isToday ? 'is-today' : dowIdx === 0 ? 'is-sun' : dowIdx === 6 ? 'is-sat' : '';
  return `<span class="date-badge ${small ? 'date-badge-sm' : ''} ${cls}">${Number(mm)}.${pad2(Number(dd))} ${dow}</span>`;
}

let toastTimer = null;

export function showToast(message, tone = 'default', durationMs = 0) {
  const el = $('toastBanner');
  if (!el) return;
  clearTimeout(toastTimer);
  el.textContent = message;
  el.className = `toast-banner ${tone === 'warn' ? 'is-warn' : tone === 'danger' ? 'is-danger' : ''} show`;
  const ms = durationMs > 0 ? durationMs : (tone === 'danger' ? 4000 : 2200);
  toastTimer = setTimeout(() => {
    el.classList.remove('show');
  }, ms);
}

export function memoIndicatorHtml() {
  return '';
}

export function getDdayDiff(dateStr) {
  if (!dateStr) return null;
  const today = new Date(`${getTodayKstStr()}T00:00:00+09:00`);
  const target = new Date(`${dateStr}T00:00:00+09:00`);
  if (isNaN(target.getTime())) return null;
  return Math.round((target - today) / 86400000);
}

export function ddayPillHtml(dateStr) {
  const diff = getDdayDiff(dateStr);
  if (diff === null || diff < 0) return '';
  if (diff === 0) return '<span class="date-today-pill">오늘</span>';
  if (diff === 1) return '<span class="dday-pill is-soon">내일</span>';
  if (diff <= 7) return `<span class="dday-pill">D-${diff}</span>`;
  return '';
}

export function monthNavHtml(year, month) {
  return `
    <div class="month-nav">
      <button type="button" class="btn nav-arrow" data-month-shift="-1" aria-label="이전 달">‹</button>
      <div class="month-label" data-month-label>${year}년 ${month}월</div>
      <button type="button" class="btn nav-arrow" data-month-shift="1" aria-label="다음 달">›</button>
      <button type="button" class="btn nav-today" data-month-today>이번 달</button>
    </div>
  `;
}

export function syncAllMonthLabels() {
  const text = `${state.year}년 ${state.month}월`;
  document.querySelectorAll('[data-month-label]').forEach((el) => {
    el.textContent = text;
  });
}

export function buildConflictBadgeHtml(s, conf, { compact = false } = {}) {
  if (!conf || conf.length === 0) return '';
  const payload = {
    title: formatDisplayTitle(s),
    date: formatShortDateLabel(s?.date || ''),
    items: conf,
  };
  const cls = compact ? 'badge badge-conflict is-interactive is-compact' : 'badge badge-conflict is-interactive';
  return `<span class="${cls}" data-conflict-tip="${esc(JSON.stringify(payload))}">충돌</span>`;
}

export function renderDateGroupItemsHtml(group, options = {}) {
  const { conflicts = null, emptyText = '등록된 일정이 없습니다.', showLocation = false } = options;
  if (!group || group.length === 0) {
    return `<div class="grouped-empty-state">${esc(emptyText)}</div>`;
  }
  return group.map((s) => {
    const theme = getArtistTheme(s);
    const conf = conflicts ? conflicts.get(s.id) : null;
    const confBadge = conf ? buildConflictBadgeHtml(s, conf, { compact: true }) : '';
    const locHtml = showLocation && s.location
      ? `<span class="inline-detail-loc">${esc(s.location)}</span>`
      : '';
    return `
      <button type="button" class="grouped-item-row ${isCancelledSchedule(s) ? 'is-cancelled' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-schedule="${esc(s.id)}">
        <div class="inline-detail-left">
          <span class="inline-detail-date">${esc(timeLabel(s))}</span>
          <div class="inline-detail-title-wrap">
            <span class="inline-detail-title">${changeBadgeHtml(s)}${cancelledBadgeHtml(s)}${confBadge ? `${confBadge} ` : ''}${esc(formatDisplayTitle(s))}${memoIndicatorHtml(s)}</span>
            ${locHtml}
          </div>
        </div>
        <div class="grouped-item-right">${managerCellHtml(s)}</div>
      </button>
    `;
  }).join('');
}

export function renderDateGroupBlock(dateStr, group, options = {}) {
  const { headerRightHtml = '', markPast = false, hideCount = false } = options;
  const bodyHtml = renderDateGroupItemsHtml(group, options);
  const todayStr = getTodayKstStr();
  const blockCls = dateStr === todayStr
    ? 'is-today-block'
    : (markPast && dateStr && dateStr < todayStr ? 'is-past-block' : '');

  return `
    <div class="grouped-date-block ${blockCls}" data-group-date="${esc(dateStr)}">
      <div class="grouped-date-head">
        ${dateBadgeHtml(dateStr, true)}
        ${ddayPillHtml(dateStr)}
        ${hideCount ? '' : `<span class="date-count-text">${group ? group.length : 0}건</span>`}
        ${headerRightHtml}
      </div>
      <div class="grouped-date-items">${bodyHtml}</div>
    </div>
  `;
}

export function renderGroupedDetailList(items, options = {}) {
  if (!items || items.length === 0) {
    return '<div class="grouped-empty-state">선택 월에 등록된 일정이 없습니다.</div>';
  }
  const grouped = new Map();
  for (const s of items) {
    if (!grouped.has(s.date)) grouped.set(s.date, []);
    grouped.get(s.date).push(s);
  }
  const blocks = [];
  for (const [dateStr, group] of grouped.entries()) {
    blocks.push(renderDateGroupBlock(dateStr, group, options));
  }
  return `<div class="grouped-detail-list">${blocks.join('')}</div>`;
}


export function getMainScrollEl() {
  return document.querySelector('#appScreen .main') || document.querySelector('.main');
}

export function scrollMainToTop(behavior = 'smooth') {
  const mainEl = getMainScrollEl();
  if (mainEl && mainEl.scrollHeight > mainEl.clientHeight + 1) {
    try {
      mainEl.scrollTo({ top: 0, behavior });
    } catch (_) {
      mainEl.scrollTop = 0;
    }
    return;
  }
  try {
    window.scrollTo({ top: 0, behavior });
  } catch (_) {
    window.scrollTo(0, 0);
  }
}

export function getTodayKstStr() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().slice(0, 10);
}

// =========================================================
// [v20] 주간 날짜 · 차량 배차 · 기배정 힌트 · 브리핑 복사 · 변경 하이라이트
// =========================================================
export function shiftDateStr(dateStr, deltaDays) {
  const d = new Date(`${dateStr}T00:00:00+09:00`);
  d.setDate(d.getDate() + deltaDays);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function getWeekDates(baseDateStr) {
  const d = new Date(`${baseDateStr}T00:00:00+09:00`);
  const dow = d.getDay();
  const diffToMon = dow === 0 ? -6 : 1 - dow;
  const mon = new Date(d);
  mon.setDate(d.getDate() + diffToMon);
  const dates = [];
  for (let i = 0; i < 7; i++) {
    const cur = new Date(mon);
    cur.setDate(mon.getDate() + i);
    dates.push(`${cur.getFullYear()}-${pad2(cur.getMonth() + 1)}-${pad2(cur.getDate())}`);
  }
  return dates;
}

export function formatShortDateLabel(dateStr) {
  if (!dateStr) return '';
  const dowIdx = getKstDow(dateStr);
  const dow = dowIdx >= 0 ? KST_DOW_NAMES[dowIdx] : '';
  const [, mm, dd] = dateStr.split('-');
  return `${Number(mm)}.${pad2(Number(dd))} (${dow})`;
}

export function formatWeekRangeLabel(startStr, endStr) {
  if (!startStr || !endStr) return '';
  const [, sm, sd] = startStr.split('-');
  const [, em, ed] = endStr.split('-');
  return `${Number(sm)}.${pad2(Number(sd))} ~ ${Number(em)}.${pad2(Number(ed))}`;
}

export function formatShortTimestamp(ms) {
  if (!ms) return '';
  const d = new Date(ms);
  if (isNaN(d.getTime())) return '';
  return `${pad2(d.getMonth() + 1)}.${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

function loanTimeLabel(loan) {
  if (!loan?.startTime || (loan.startTime === '00:00' && (!loan.endTime || loan.endTime === '00:00'))) {
    return '종일';
  }
  return loan.endTime && loan.endTime !== loan.startTime ? `${loan.startTime} ~ ${loan.endTime}` : loan.startTime;
}

export function getVehicleUsageMapForDate(dateStr, excludeScheduleId = '') {
  const map = new Map();
  if (!dateStr) return map;
  const y = Number(dateStr.slice(0, 4));
  const dayList = state.schedulesByDate.has(dateStr)
    ? (state.schedulesByDate.get(dateStr) || [])
    : (state.vbExtraSchedulesByYear[y]?.get(dateStr) || []);
  for (const s of dayList) {
    if (isCancelledSchedule(s) || isInfoOnly(s) || s.visibility === 'private') continue;
    if (excludeScheduleId && s.id === excludeScheduleId) continue;
    if (!s.assignments) continue;
    for (const dept of DEPT_TASKS) {
      const dData = s.assignments[dept.key];
      if (!dData) continue;
      for (const task of dept.tasks) {
        const td = dData[task.key];
        if (td && !td.none && td.vehicle) {
          if (!map.has(td.vehicle)) map.set(td.vehicle, []);
          map.get(td.vehicle).push({
            type: 'schedule',
            conflictKey: `sch:${s.artist || s.id}`,
            scheduleId: s.id,
            schedule: s,
            artist: s.artist,
            artistLabel: getArtistDisplayName(s.artist),
            title: formatDisplayTitle(s),
            time: timeLabel(s),
            deptKey: dept.key,
            deptLabel: dept.label,
            taskLabel: task.label,
            members: Array.isArray(td.members) ? td.members : [],
          });
        }
      }
    }
  }

  // 타팀 별도 배차 내역 병합 (O(1) 날짜 인덱스 활용)
  const dayLoans = state.vehicleLoansByDate?.size > 0
    ? (state.vehicleLoansByDate.get(dateStr) || [])
    : (state.vehicleLoans || []);
  for (const loan of dayLoans) {
    if (!loan || loan.date !== dateStr || !loan.vehicle) continue;
    if (!map.has(loan.vehicle)) map.set(loan.vehicle, []);
    const teamName = loan.borrowerTeam || '타팀';
    const borrower = loan.borrowerName ? ` · ${loan.borrowerName}` : '';
    const purpose = loan.purpose ? ` (${loan.purpose})` : '';
    map.get(loan.vehicle).push({
      type: 'loan',
      conflictKey: `loan:${loan.id}`,
      loanId: loan.id,
      loan,
      artist: '__loan__',
      artistLabel: `${teamName}`,
      title: `${teamName}${borrower}${purpose}`,
      time: loanTimeLabel(loan),
      deptLabel: '타팀 배차',
      taskLabel: teamName,
      members: [loan.borrowerName || teamName],
    });
  }
  return map;
}

export function getVehicleDayStatus(plate, dateStr, excludeLoanId = '') {
  const usageMap = getVehicleUsageMapForDate(dateStr);
  const usages = (usageMap.get(plate) || []).filter(
    (u) => !(excludeLoanId && u.type === 'loan' && u.loanId === excludeLoanId)
  );
  const hasAllDay = usages.some((u) => isUsageAllDay(u));
  const timedUsages = usages.filter((u) => !isUsageAllDay(u));
  return { usages, hasAllDay, timedUsages, isFree: usages.length === 0 };
}


const REST_AFTER_WORK_RE = /휴식\s*후(?:[\s\d:시반오전후~-]*(?:출근|늦출)|(?=\s|$|[),/|;·]))/;
const LEAVE_KEYWORD_RE = /대체\s*휴무|대휴|보상\s*휴가|반차|연차|휴가|병가|공가|휴무|결근|오프|\bOFF\b/i;

function parseAttendanceCategory(rawText) {
  const txt = String(rawText || '');
  if (/오전\s*(?:대체\s*휴무|대휴)/.test(txt)) {
    return { code: 'am_comp', shortLabel: '오전대휴', label: '오전 대체휴무', tone: 'half' };
  }
  if (/오후\s*(?:대체\s*휴무|대휴)/.test(txt)) {
    return { code: 'pm_comp', shortLabel: '오후대휴', label: '오후 대체휴무', tone: 'half' };
  }
  if (/종일\s*(?:대체\s*휴무|대휴)|대체\s*휴무|대휴|보상\s*휴가/.test(txt)) {
    return { code: 'full_comp', shortLabel: '종일대휴', label: '종일 대체휴무', tone: 'full' };
  }
  if (/오전\s*반차/.test(txt)) {
    return { code: 'am_half', shortLabel: '오전반차', label: '오전 반차', tone: 'half' };
  }
  if (/오후\s*반차/.test(txt)) {
    return { code: 'pm_half', shortLabel: '오후반차', label: '오후 반차', tone: 'half' };
  }
  if (/반차/.test(txt)) {
    return { code: 'half', shortLabel: '반차', label: '반차', tone: 'half' };
  }
  if (/연차|휴가|병가|공가|휴무|결근|오프|\bOFF\b/i.test(txt)) {
    return { code: 'leave', shortLabel: '휴무', label: '휴무', tone: 'full' };
  }
  return { code: 'att', shortLabel: '근태', label: '근태', tone: 'half' };
}

function escapeRegExpForAtt(str) {
  return String(str || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function matchMemberAttendanceInText(hay, name) {
  const escName = escapeRegExpForAtt(name);
  const nameRe = new RegExp(`(?:^|[^가-힣])(?:[[(]?\\s*([전후종])\\s*[\\]).\\-:/]?\\s*)?${escName}(?![가-힣])`, 'g');

  // 절 단위(/, 줄바꿈, |, ;)로 먼저 분리해 다인 혼합 근태 일정의 문맥 오염 방지
  const clauses = String(hay || '').split(/[\n/|;]+/).map((c) => c.trim()).filter(Boolean);
  for (const clause of clauses) {
    nameRe.lastIndex = 0;
    let m = nameRe.exec(clause);
    if (!m) continue;

    // 쉼표(,) 구분 다인 항목 내에서 대상자 세그먼트 특정
    const subParts = clause.split(',').map((p) => p.trim()).filter(Boolean);
    const targetPart = subParts.find((p) => {
      nameRe.lastIndex = 0;
      return nameRe.test(p);
    }) || clause;

    // 1) '휴식 후 출근' 제외: 대상자 세그먼트가 휴식 후 출근이거나, 절 전체가 휴식 후 출근이면서 개별 휴무/대휴 표기가 없는 경우 스킵
    if (REST_AFTER_WORK_RE.test(targetPart)) return null;
    if (REST_AFTER_WORK_RE.test(clause)) {
      nameRe.lastIndex = 0;
      const tm = nameRe.exec(targetPart);
      if (!tm?.[1] && !LEAVE_KEYWORD_RE.test(targetPart)) return null;
    }

    // 2) 이름 바로 앞 전/후/종 접두어 판정 (단, '휴식 후'의 '후'는 오인식 차단)
    nameRe.lastIndex = 0;
    let bestMatch = null;
    while ((m = nameRe.exec(targetPart)) !== null) {
      if (!bestMatch || m[1]) bestMatch = m;
      if (m[1]) break;
    }
    if (!bestMatch) continue;

    let shortPrefix = bestMatch[1] || '';
    if (shortPrefix === '후') {
      const beforePre = targetPart.slice(Math.max(0, bestMatch.index - 6), bestMatch.index + 3);
      if (/휴식\s*후/.test(beforePre)) shortPrefix = '';
    }

    const isHalfLeaveCtx = /반차/.test(targetPart) && !/대체\s*휴무|대휴/.test(clause);
    if (shortPrefix === '전') {
      return isHalfLeaveCtx
        ? { code: 'am_half', shortLabel: '오전반차', label: '오전 반차', tone: 'half' }
        : { code: 'am_comp', shortLabel: '오전대휴', label: '오전 대체휴무', tone: 'half' };
    }
    if (shortPrefix === '후') {
      return isHalfLeaveCtx
        ? { code: 'pm_half', shortLabel: '오후반차', label: '오후 반차', tone: 'half' }
        : { code: 'pm_comp', shortLabel: '오후대휴', label: '오후 대체휴무', tone: 'half' };
    }
    if (shortPrefix === '종') {
      return { code: 'full_comp', shortLabel: '종일대휴', label: '종일 대체휴무', tone: 'full' };
    }

    // 3) 대상자 세그먼트 -> 절 전체 -> 이벤트 전체 순으로 근태 유형 판정
    const partCat = parseAttendanceCategory(targetPart);
    if (partCat.code !== 'att') return partCat;
    const clauseCat = parseAttendanceCategory(clause);
    if (clauseCat.code !== 'att') return clauseCat;
    return parseAttendanceCategory(hay);
  }
  return null;
}

export function getMemberAttendanceMapForDate(dateStr) {
  const map = new Map();
  if (!dateStr) return map;
  const dayList = state.schedulesByDate.get(dateStr) || [];
  const attItems = dayList.filter((s) => s && !isCancelledSchedule(s) && isAttendanceSchedule(s));
  if (attItems.length === 0) return map;

  const staffNames = Array.from(
    new Set(
      (state.staffList || [])
        .filter((st) => st && st.active !== false && st.name)
        .map((st) => String(st.name).trim())
        .filter((n) => n.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);
  if (staffNames.length === 0) return map;

  for (const s of attItems) {
    const titleStr = String(s.title || '').trim();
    const hay = `${titleStr} ${String(s.memo || '')}`.trim();
    const tLabel = isAllDaySchedule(s) ? '종일' : timeLabel(s);
    for (const name of staffNames) {
      if (!hay.includes(name)) continue;
      const cat = matchMemberAttendanceInText(hay, name);
      if (!cat) continue;
      if (!map.has(name)) map.set(name, []);
      const list = map.get(name);
      if (!list.some((x) => x.scheduleId === s.id)) {
        list.push({
          scheduleId: s.id,
          code: cat.code,
          shortLabel: cat.shortLabel,
          label: cat.label,
          tone: cat.tone,
          title: name,
          time: tLabel,
        });
      }
    }
  }
  return map;
}

export function getMemberBusyMapForDate(dateStr, excludeScheduleId = '') {
  const map = new Map();
  if (!dateStr) return map;
  const dayList = state.schedulesByDate.get(dateStr) || [];
  for (const s of dayList) {
    if (isCancelledSchedule(s) || isInfoOnly(s) || s.visibility === 'private') continue;
    if (excludeScheduleId && s.id === excludeScheduleId) continue;
    const busyMgrs = getConflictManagers(s);
    for (const m of busyMgrs) {
      if (!map.has(m)) map.set(m, []);
      map.get(m).push({
        scheduleId: s.id,
        artist: s.artist,
        artistLabel: getArtistDisplayName(s.artist),
        title: formatDisplayTitle(s),
        time: timeLabel(s),
      });
    }
  }
  return map;
}

export async function copyTextToClipboard(text) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (_) {}
  }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch (_) {
    return false;
  }
}

function stripArtistPrefixFromTitle(title, artistCode) {
  let raw = String(title || '').trim();
  if (!raw) return '(제목 없음)';
  const normCode = normalizeArtistCode(artistCode);
  const def = ARTIST_ALIAS_DEFS.find(
    (d) =>
      d.code.toLowerCase() === normCode.toLowerCase() ||
      d.display.toLowerCase() === normCode.toLowerCase() ||
      d.aliases.some((a) => a.toLowerCase() === normCode.toLowerCase())
  );
  const aliases = new Set();
  if (def) {
    aliases.add(def.code);
    aliases.add(def.display);
    for (const a of def.aliases) aliases.add(a);
  } else if (artistCode && artistCode !== '기타' && artistCode !== '미분류') {
    aliases.add(artistCode);
    const kr = getArtistDisplayName(artistCode);
    if (kr) aliases.add(kr);
  }
  const list = Array.from(aliases).filter(Boolean).sort((a, b) => b.length - a.length);
  const strictSet = new Set(def?.strictAliases || []);
  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const alias of list) {
      const isStrict = strictSet.has(alias) && normCode !== 'SURL';
      const next = tryStripArtistAliasPrefix(raw, alias, isStrict);
      if (next !== null && next.length > 0) {
        raw = next;
        changed = true;
        break;
      }
    }
    if (!changed) break;
  }
  return raw;
}

function formatScheduleAssignmentSummary(s) {
  if (isAttendanceSchedule(s)) return '구분 : 근태';
  if (isReferenceSchedule(s)) return '구분 : 참고일정';
  const parts = [];
  if (s.assignments) {
    // 1. 매니지먼트: 소통 → 현장 → 추가지원 → 스타일링
    const mng = s.assignments.management || {};
    const commTd = mng.comm;
    const commMembers = (commTd && !commTd.none && Array.isArray(commTd.members)) ? commTd.members : [];
    if (commMembers.length > 0) {
      parts.push(`소통 - ${commMembers.join(', ')}`);
    }

    const fieldTd = mng.field;
    const fieldMembers = (fieldTd && !fieldTd.none && Array.isArray(fieldTd.members)) ? fieldTd.members : [];
    if (fieldMembers.length > 0) {
      const vStr = fieldTd.vehicle ? ` · ${fieldTd.vehicle}` : '';
      parts.push(`현장 - ${fieldMembers.join(', ')}${vStr}`);
    }

    const supTd = mng.support;
    const supMembers = (supTd && !supTd.none && Array.isArray(supTd.members)) ? supTd.members : [];
    const supOther = getTaskCustomText(supTd);
    const supAll = supOther ? [...supMembers, supOther] : supMembers;
    if (supAll.length > 0) {
      const vStr = supTd.vehicle ? ` · ${supTd.vehicle}` : '';
      parts.push(`추가지원 - ${supAll.join(', ')}${vStr}`);
    }

    const styTd = mng.styling;
    const styMembers = (styTd && !styTd.none && Array.isArray(styTd.members))
      ? styTd.members.filter((m) => !EXTERNAL_LABELS.has(m))
      : [];
    if (styMembers.length > 0) {
      parts.push(`스타일링 - ${styMembers.join(', ')}`);
    }

    // 2. 크리에이티브: 소통 제외 · 촬영 → 사진
    const cre = s.assignments.creative || {};
    const vidTd = cre.video;
    const vidMembers = (vidTd && !vidTd.none && Array.isArray(vidTd.members)) ? vidTd.members : [];
    if (vidMembers.length > 0) {
      const vStr = vidTd.vehicle ? ` · ${vidTd.vehicle}` : '';
      parts.push(`촬영 - ${vidMembers.join(', ')}${vStr}`);
    }
    const phoTd = cre.photo;
    const phoMembers = (phoTd && !phoTd.none && Array.isArray(phoTd.members)) ? phoTd.members : [];
    if (phoMembers.length > 0) {
      const vStr = phoTd.vehicle ? ` · ${phoTd.vehicle}` : '';
      parts.push(`사진 - ${phoMembers.join(', ')}${vStr}`);
    }

    // 3. 마케팅: 소통 제외 · 현장(마케팅)
    const mkt = s.assignments.marketing || {};
    const mktFieldTd = mkt.field;
    const mktFieldMembers = (mktFieldTd && !mktFieldTd.none && Array.isArray(mktFieldTd.members)) ? mktFieldTd.members : [];
    if (mktFieldMembers.length > 0) {
      parts.push(`마케팅 - ${mktFieldMembers.join(', ')}`);
    }

    // 4. A&R: 소통 제외 · 현장 → MD판매
    const anr = s.assignments.anr || {};
    const anrFieldTd = anr.field;
    const anrFieldMembers = (anrFieldTd && !anrFieldTd.none && Array.isArray(anrFieldTd.members)) ? anrFieldTd.members : [];
    if (anrFieldMembers.length > 0) {
      parts.push(`A&R 현장 - ${anrFieldMembers.join(', ')}`);
    }
    const mdTd = anr.md;
    const mdMembers = (mdTd && !mdTd.none && Array.isArray(mdTd.members)) ? mdTd.members : [];
    if (mdMembers.length > 0) {
      parts.push(`MD판매 - ${mdMembers.join(', ')}`);
    }
  }

  if (parts.length > 0) return `담당 : ${parts.join(' / ')}`;
  if ((s.managers || []).length > 0) return `담당 : ${s.managers.join(', ')}`;
  if (s.visibility === 'private') return `담당 : ${s.createdByName || '개인'} (비공개)`;
  return '담당 : 미배정';
}

export function buildSingleScheduleBriefingText(s) {
  if (!s) return '';
  const hasArtistTag = s.artist && s.artist !== '기타' && s.artist !== '미분류';
  const artistPrefix = hasArtistTag ? `[${getArtistDisplayName(s.artist)}] ` : '';
  const cleanTitle = stripArtistPrefixFromTitle(getDisplayTitle(s), s.artist);
  const timeSegment = isAllDaySchedule(s) ? '' : ` ${timeLabel(s)}`;
  const lines = [`${artistPrefix}${formatShortDateLabel(s.date)}${timeSegment} ${cleanTitle}`];
  if (s.location) lines.push(`장소 : ${s.location}`);
  lines.push(formatScheduleAssignmentSummary(s));
  const memoText = String(s.memo || '').trim();
  if (memoText) {
    lines.push('');
    lines.push('[일정]');
    lines.push(memoText);
  }
  return lines.join('\n');
}

export function buildDailyBriefingText(dateStr) {
  const dayItems = getVisibleSchedules()
    .filter((s) => {
      if (s.date !== dateStr || isCancelledSchedule(s)) return false;
      if (state.filters.hideAttendance && isAttendanceSchedule(s)) return false;
      if (state.filters.hideInfoOnly && isReferenceSchedule(s)) return false;
      return true;
    })
    .sort((a, b) => {
      const rA = isAttendanceSchedule(a) ? 2 : isInfoOnly(a) ? 1 : 0;
      const rB = isAttendanceSchedule(b) ? 2 : isInfoOnly(b) ? 1 : 0;
      if (rA !== rB) return rA - rB;
      return `${a.startTime || ''}`.localeCompare(`${b.startTime || ''}`);
    });

  const dateText = formatShortDateLabel(dateStr);
  if (dayItems.length === 0) {
    return `[MPMG MUSIC] ${dateText} 등록된 스케줄이 없습니다.`;
  }

  const lines = [`[MPMG MUSIC] ${dateText} 스케줄 브리핑 (${dayItems.length}건)`];
  dayItems.forEach((s, idx) => {
    const hasArtistTag = s.artist && s.artist !== '기타' && s.artist !== '미분류';
    const artistPrefix = hasArtistTag ? `[${getArtistDisplayName(s.artist)}] ` : '';
    const cleanTitle = stripArtistPrefixFromTitle(getDisplayTitle(s), s.artist);
    const timeSegment = isAllDaySchedule(s) ? '' : `${timeLabel(s)} `;
    lines.push('');
    lines.push(`${idx + 1}. ${artistPrefix}${timeSegment}${cleanTitle}`);
    if (s.location) lines.push(`   장소 : ${s.location}`);
    lines.push(`   ${formatScheduleAssignmentSummary(s)}`);
  });
  return lines.join('\n');
}

export function buildArtistSchedulesBriefingText(artistCode, items, year, month) {
  const displayName = getArtistDisplayName(artistCode);
  const valid = (items || []).filter((s) => !isCancelledSchedule(s));
  if (valid.length === 0) {
    return `[${displayName}] ${year}년 ${month}월 등록된 스케줄이 없습니다.`;
  }
  const lines = [`[${displayName}] ${year}년 ${month}월 스케줄 (${valid.length}건)`];
  valid.forEach((s, idx) => {
    const cleanTitle = stripArtistPrefixFromTitle(getDisplayTitle(s), s.artist);
    const timeSegment = isAllDaySchedule(s) ? '' : ` ${timeLabel(s)}`;
    lines.push('');
    lines.push(`${idx + 1}. ${formatShortDateLabel(s.date)}${timeSegment} ${cleanTitle}`);
    if (s.location) lines.push(`   장소 : ${s.location}`);
    lines.push(`   ${formatScheduleAssignmentSummary(s)}`);
  });
  return lines.join('\n');
}

export function buildManagerSchedulesBriefingText(staffName, items, year, month) {
  const valid = (items || []).filter((s) => !isCancelledSchedule(s));
  if (valid.length === 0) {
    return `[${staffName}] ${year}년 ${month}월 배정된 스케줄이 없습니다.`;
  }
  const lines = [`[${staffName}] ${year}년 ${month}월 배정 스케줄 (${valid.length}건)`];
  valid.forEach((s, idx) => {
    const hasArtistTag = s.artist && s.artist !== '기타' && s.artist !== '미분류';
    const artistPrefix = hasArtistTag ? `[${getArtistDisplayName(s.artist)}] ` : '';
    const cleanTitle = stripArtistPrefixFromTitle(getDisplayTitle(s), s.artist);
    const timeSegment = isAllDaySchedule(s) ? '' : ` ${timeLabel(s)}`;
    lines.push('');
    lines.push(`${idx + 1}. ${formatShortDateLabel(s.date)}${timeSegment} ${artistPrefix}${cleanTitle}`);
    if (s.location) lines.push(`   장소 : ${s.location}`);
    lines.push(`   ${formatScheduleAssignmentSummary(s)}`);
  });
  return lines.join('\n');
}

export function buildManagersSummaryBriefingText(year, month) {
  const ym = ymKey(year, month);
  const visible = getVisibleSchedules().filter((s) => !isCancelledSchedule(s) && (s.date || '').startsWith(ym));
  const staffEntries = getAssignableStaff();
  const teamDefs = [
    { key: 'management', label: '매니지먼트' },
    { key: 'creative', label: '크리에이티브' },
    { key: 'marketing', label: '마케팅' },
    { key: 'anr', label: 'A&R' },
    { key: 'none', label: 'MPMG MUSIC' },
  ];
  const filterKey = state.managerTeamFilter || 'all';
  const targetGroups = filterKey === 'all' ? teamDefs : teamDefs.filter((t) => t.key === filterKey);
  const scopeLabel = filterKey === 'all' ? '전체 팀' : (teamDefs.find((t) => t.key === filterKey)?.label || filterKey);
  const lines = [`[MPMG MUSIC] ${year}년 ${month}월 담당자 배정 현황 (${scopeLabel})`];

  const roleOrder = { admin: 0, subadmin: 1, lead: 2, manager: 2, member: 3, viewer: 4 };
  for (const grp of targetGroups) {
    const members = staffEntries
      .filter((st) => (st.team || 'none') === grp.key)
      .sort((a, b) => {
        const ra = roleOrder[a.role] ?? 9;
        const rb = roleOrder[b.role] ?? 9;
        if (ra !== rb) return ra - rb;
        return String(a.name || '').localeCompare(String(b.name || ''), 'ko');
      });
    if (members.length === 0) continue;
    lines.push('');
    lines.push(`■ ${grp.label}`);
    for (const st of members) {
      const mine = visible.filter((s) => (s.managers || []).includes(st.name));
      const weekdayJobs = mine.filter((s) => {
        const d = new Date(`${s.date}T00:00:00+09:00`).getDay();
        return d !== 0 && d !== 6;
      }).length;
      const weekendDays = new Set(
        mine
          .map((s) => s.date)
          .filter((ds) => {
            const d = new Date(`${ds}T00:00:00+09:00`).getDay();
            return d === 0 || d === 6;
          })
      ).size;
      lines.push(`- ${st.name} : 총 ${mine.length}건 (평일 ${weekdayJobs} · 주말 ${weekendDays}일)`);
    }
  }
  return lines.join('\n');
}

export function buildArtistsSummaryBriefingText(year, month) {
  const ym = ymKey(year, month);
  const visible = getVisibleSchedules().filter((s) => (s.date || '').startsWith(ym));
  const map = new Map();
  for (const code of ARTIST_SUMMARY_ORDER) map.set(code, []);
  for (const s of visible) {
    if (!map.has(s.artist)) map.set(s.artist, []);
    map.get(s.artist).push(s);
  }
  const orderedKeys = [
    ...ARTIST_SUMMARY_ORDER,
    ...Array.from(map.keys()).filter((k) => !ARTIST_SUMMARY_ORDER.includes(k)),
  ];
  const lines = [`[MPMG MUSIC] ${year}년 ${month}월 아티스트별 활동 요약`];
  let hasAny = false;
  for (const artist of orderedKeys) {
    const list = (map.get(artist) || []).filter((s) => !isCancelledSchedule(s));
    if (list.length === 0) continue;
    hasAny = true;
    const name = getArtistDisplayName(artist);
    if (INFO_ONLY_CATEGORIES.has(artist)) {
      lines.push(`- ${name} : ${list.length}건 (참고)`);
    } else {
      const assignable = list.filter((s) => !isInfoOnly(s));
      const assigned = assignable.filter((s) => hasAnyAssignment(s) || isAllDeptsMarkedNone(s)).length;
      const unassigned = assignable.length - assigned;
      lines.push(`- ${name} : 총 ${list.length}건 (배정 ${assigned} / 미배정 ${unassigned})`);
    }
  }
  if (!hasAny) lines.push('등록된 스케줄이 없습니다.');
  return lines.join('\n');
}

// [v20] 직원용 내 변경사항 추적 (NEW / 시간변경 / 장소변경 / 날짜변경 / 변경)
function getSeenStorageKey(email) {
  // [v68] 구 기기별 localStorage(mpmg_seen_v1_*) 오염 차단 → 서버 user_prefs.seenV2 단일 진실 미러 키로 전환
  return `mpmg_seen_v2_${String(email || '').toLowerCase()}`;
}

function readSeenStore(email) {
  if (!email) return null;
  try {
    const raw = localStorage.getItem(getSeenStorageKey(email));
    return raw ? JSON.parse(raw) : null;
  } catch (_) {
    return null;
  }
}

function writeSeenStore(email, data) {
  if (!email) return;
  try {
    localStorage.setItem(getSeenStorageKey(email), JSON.stringify(data));
  } catch (_) {}
}

function buildSeenSnapshotForItem(s, isMine) {
  return {
    assigned: Boolean(isMine),
    date: s.date || '',
    startTime: s.startTime || '',
    endTime: s.endTime || '',
    location: s.location || '',
    updatedAtMs: s.updatedAtMs || 0,
  };
}

export function applyServerSeenState(email, serverData) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return false;
  const v2 = serverData?.seenV2 && typeof serverData.seenV2 === 'object' ? serverData.seenV2 : null;
  const legacyAck = Number(serverData?.changesAckAtMs || 0);

  if (v2 && v2.initialized) {
    const normalized = {
      initialized: true,
      ackAtMs: Math.max(Number(v2.ackAtMs || 0), legacyAck),
      updatedAt: Number(v2.updatedAt || v2.ackAtMs || Date.now()),
      items: v2.items && typeof v2.items === 'object' ? v2.items : {},
    };
    state.serverSeenState = { email: cleanEmail, store: normalized };
    writeSeenStore(cleanEmail, normalized);
    return true;
  }

  // 서버에 아직 v2 스냅샷이 없는 최초 1회 상태
  state.serverSeenState = { email: cleanEmail, store: null, legacyAck };
  return false;
}

export function recomputeMyChanges() {
  const user = getEffectiveUser();
  const map = new Map();
  state.myChangesMap = map;
  if (!user || !user.email || user.role === 'admin') return;

  // [v68] 직원 명단·일정·서버 user_prefs가 모두 로드되기 전에는 계산/초기화 금지
  // (새로고침 vs 로그아웃→재로그인 간 레이스 컨디션 및 빈 스냅샷 오염 원천 차단)
  if (!state.staffLoaded || !state.schedulesLoaded) return;
  const isImp = Boolean(state.impersonateEmail);
  if (!isImp && !state.userPrefsLoaded) return;

  const email = user.email.toLowerCase();
  const todayStr = getTodayKstStr();
  const mySchedules = getVisibleSchedules().filter(
    (s) => !isCancelledSchedule(s) && s.date >= todayStr && isMySchedule(s, user)
  );

  // 시점 전환(관리자 미리보기) 중에는 서버/로컬 스냅샷을 오염시키지 않고 최근 12시간 기준 읽기 전용 계산
  let store = null;
  if (!isImp && state.serverSeenState && state.serverSeenState.email === email && state.serverSeenState.store) {
    store = state.serverSeenState.store;
  } else if (!isImp) {
    store = readSeenStore(email);
  }

  let needInitialServerPersist = false;
  let storeDirty = false;
  if (!store || !store.initialized) {
    const legacyAck = !isImp && state.serverSeenState?.email === email ? Number(state.serverSeenState.legacyAck || 0) : 0;
    const cutoff = Math.max(Date.now() - 12 * 60 * 60 * 1000, legacyAck);
    const initItems = {};
    for (const s of mySchedules) {
      const latestMs = Math.max(Number(s.updatedAtMs || 0), Number(s.createdAtMs || 0));
      if (!latestMs || latestMs <= cutoff) {
        initItems[s.id] = buildSeenSnapshotForItem(s, true);
      }
    }
    store = {
      initialized: true,
      updatedAt: Date.now(),
      ackAtMs: legacyAck,
      items: initItems,
    };
    if (!isImp) {
      state.serverSeenState = { email, store };
      storeDirty = true;
      needInitialServerPersist = true;
    }
  }

  const ackAtMs = Number(store.ackAtMs || 0);
  const seenItems = store.items || {};
  for (const s of mySchedules) {
    const itemLatestMs = Math.max(Number(s.updatedAtMs || 0), Number(s.createdAtMs || 0));
    const prev = seenItems[s.id];

    // 다른 기기(PC↔모바일)에서 '모두 확인'한 시점 이전 변경분은 양쪽 기기 동일하게 확인 처리
    if (ackAtMs > 0 && itemLatestMs > 0 && itemLatestMs <= ackAtMs) {
      if (!prev || Number(prev.updatedAtMs || 0) < Number(s.updatedAtMs || 0) || !prev.assigned) {
        if (!isImp) {
          seenItems[s.id] = buildSeenSnapshotForItem(s, true);
          storeDirty = true;
        }
      }
      continue;
    }

    if (!prev || !prev.assigned) {
      map.set(s.id, { type: 'new', label: 'NEW', detail: '새로 배정된 일정입니다.' });
    } else if (prev.date !== s.date) {
      map.set(s.id, { type: 'changed', label: '날짜변경', detail: `날짜 변경: ${prev.date} → ${s.date}` });
    } else if (prev.startTime !== s.startTime || prev.endTime !== s.endTime) {
      map.set(s.id, { type: 'changed', label: '시간변경', detail: `시간 변경: ${prev.startTime || '종일'} → ${s.startTime || '종일'}` });
    } else if ((prev.location || '') !== (s.location || '')) {
      map.set(s.id, { type: 'changed', label: '장소변경', detail: `장소 변경: ${prev.location || '없음'} → ${s.location || '없음'}` });
    } else if (s.updatedAtMs && prev.updatedAtMs && s.updatedAtMs > prev.updatedAtMs) {
      map.set(s.id, { type: 'changed', label: '변경', detail: '일정 내용 또는 배정이 업데이트되었습니다.' });
    }
  }

  if (!isImp && storeDirty) {
    store.items = seenItems;
    writeSeenStore(email, store);
  }
  if (!isImp && needInitialServerPersist) {
    saveUserSeenPrefs(email, store.ackAtMs || 0, store.items, { immediate: true });
  }
  if (map.size === 0) {
    appRuntime.myChangesExpanded = false;
  }
}

export function markScheduleSeen(scheduleItem) {
  const user = getEffectiveUser();
  if (!user || !user.email || !scheduleItem || user.role === 'admin' || state.impersonateEmail) return;
  if (!state.myChangesMap.has(scheduleItem.id)) return;
  const email = user.email.toLowerCase();
  const baseStore =
    (state.serverSeenState?.email === email && state.serverSeenState.store) ||
    readSeenStore(email) ||
    { initialized: true, updatedAt: Date.now(), ackAtMs: 0, items: {} };
  const nextStore = {
    initialized: true,
    ackAtMs: Number(baseStore.ackAtMs || 0),
    updatedAt: Date.now(),
    items: { ...(baseStore.items || {}) },
  };
  const isMine = isMySchedule(scheduleItem, user);
  nextStore.items[scheduleItem.id] = buildSeenSnapshotForItem(scheduleItem, isMine);
  state.serverSeenState = { email, store: nextStore };
  writeSeenStore(email, nextStore);
  saveUserSeenPrefs(email, nextStore.ackAtMs, nextStore.items, { immediate: true });
  recomputeMyChanges();
  renderAppShell();
  renderActiveTab();
}

export function markAllMyChangesSeen() {
  const user = getEffectiveUser();
  if (!user || !user.email || state.impersonateEmail) return;
  const email = user.email.toLowerCase();
  const now = Date.now();
  const baseStore =
    (state.serverSeenState?.email === email && state.serverSeenState.store) ||
    readSeenStore(email) ||
    { initialized: true, updatedAt: now, ackAtMs: now, items: {} };
  const nextItems = { ...(baseStore.items || {}) };
  for (const s of getVisibleSchedules()) {
    if (isCancelledSchedule(s)) continue;
    if (isMySchedule(s, user)) {
      nextItems[s.id] = buildSeenSnapshotForItem(s, true);
    }
  }
  const nextStore = {
    initialized: true,
    updatedAt: now,
    ackAtMs: now,
    items: nextItems,
  };
  appRuntime.myChangesExpanded = false;
  state.serverSeenState = { email, store: nextStore };
  writeSeenStore(email, nextStore);
  saveUserSeenPrefs(email, now, nextItems, { immediate: true });
  recomputeMyChanges();
  renderAppShell();
  renderActiveTab();
  showToast('모든 변경사항을 확인 처리했습니다.');
}

export function changeBadgeHtml(s) {
  if (!s) return '';
  const info = state.myChangesMap.get(s.id);
  if (!info) return '';
  const cls = info.type === 'new' ? 'is-new' : 'is-changed';
  return `<span class="change-pill ${cls}" title="${esc(info.detail)}">${esc(info.label)}</span>`;
}

export function getMyChangedScheduleEntries() {
  const entries = [];
  for (const [id, info] of state.myChangesMap.entries()) {
    const s = findScheduleById(id);
    if (!s) continue;
    entries.push({ schedule: s, info });
  }
  entries.sort((a, b) => `${a.schedule.date} ${a.schedule.startTime || ''}`.localeCompare(`${b.schedule.date} ${b.schedule.startTime || ''}`));
  return entries;
}

export function renderMyChangesBannerInto(el) {
  if (!el) return;
  const entries = getMyChangedScheduleEntries();
  if (entries.length === 0) {
    el.classList.add('hidden');
    el.classList.remove('is-expanded');
    el.innerHTML = '';
    return;
  }
  let newCnt = 0;
  let chgCnt = 0;
  for (const { info } of entries) {
    if (info.type === 'new') newCnt++;
    else chgCnt++;
  }
  const parts = [];
  if (newCnt > 0) parts.push(`새 배정 ${newCnt}건`);
  if (chgCnt > 0) parts.push(`일정 변경 ${chgCnt}건`);

  const expanded = Boolean(appRuntime.myChangesExpanded);
  el.classList.remove('hidden');
  el.classList.toggle('is-expanded', expanded);

  const listHtml = expanded
    ? `
      <div class="my-changes-detail-list">
        ${entries.map(({ schedule: s, info }) => {
          const pillCls = info.type === 'new' ? 'is-new' : 'is-changed';
          const dateLabel = formatShortDateLabel(s.date);
          const tStr = isAllDaySchedule(s) ? '종일' : (s.startTime && s.startTime !== '00:00' ? String(s.startTime).slice(0, 5) : '미정');
          const titleStr = formatDisplayTitle(s);
          const theme = getArtistTheme(s);
          return `
            <button type="button" class="my-changes-detail-row" style="--accent:${theme.accent};" data-open-schedule="${esc(s.id)}" title="${esc(titleStr)}">
              <span class="my-changes-row-meta">
                <span class="my-changes-row-meta-left">
                  <span class="change-pill ${pillCls}">${esc(info.label)}</span>
                  <span class="my-changes-row-date">${esc(dateLabel)} ${esc(tStr)}</span>
                </span>
                <span class="my-changes-row-meta-right">
                  <span class="my-changes-row-desc">${esc(info.detail)}</span>
                  <span class="my-changes-row-arrow" aria-hidden="true">›</span>
                </span>
              </span>
              <strong class="my-changes-row-title">${esc(titleStr)}</strong>
            </button>
          `;
        }).join('')}
      </div>
    `
    : '';

  el.innerHTML = `
    <div class="my-changes-top">
      <button type="button" class="my-changes-toggle" data-toggle-my-changes="1" aria-expanded="${expanded ? 'true' : 'false'}">
        <span class="change-pill is-new" style="margin-right:0;">업데이트</span>
        <span class="my-changes-summary-txt">내 일정에 ${esc(parts.join(' · '))}이 있습니다.</span>
        <span class="my-changes-chevron" aria-hidden="true">${expanded ? '▴' : '▾'}</span>
      </button>
      <button type="button" class="btn btn-sm" data-mark-all-seen style="min-height:28px;font-size:11.5px;flex-shrink:0;">모두 확인</button>
    </div>
    ${listHtml}
  `;
}

export function getDisplayTitle(s) {
  return String(s?.title || '(제목 없음)').trim();
}

export function isCancelledSchedule(s) {
  return Boolean(s && (s.status === 'cancelled' || s.daouDeleted));
}

export function isAttendanceSchedule(s) {
  if (!s || isCancelledSchedule(s)) return false;
  const artist = String(s.artist || '').trim();
  const calName = String(s.calendarName || '').trim();
  return ATTENDANCE_CATEGORIES.has(artist) || ATTENDANCE_CALENDARS.has(calName);
}

export function isReferenceSchedule(s) {
  if (!s || isCancelledSchedule(s) || isAttendanceSchedule(s)) return false;
  const artist = String(s.artist || '').trim();
  const calName = String(s.calendarName || '').trim();
  if (REF_ONLY_CATEGORIES.has(artist) || REF_ONLY_CALENDARS.has(calName)) return true;
  const title = String(s.title || '');
  return /취소|진행안함|개인일정/.test(title);
}

export function isInfoOnly(s) {
  return isCancelledSchedule(s) || isAttendanceSchedule(s) || isReferenceSchedule(s);
}

export function isAllDaySchedule(s) {
  if (!s?.startTime) return true;
  return s.startTime === '00:00' && (!s.endTime || s.endTime === '00:00');
}

export function timeToMin(t) {
  if (!t || !t.includes(':')) return null;
  const [h, m] = t.split(':').map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

export function getRealStaffProfile() {
  if (!state.authUser) return null;
  const email = (state.authUser.email || '').toLowerCase();
  return state.staffList.find((s) => (s.email || '').toLowerCase() === email) || {
    email,
    name: email.split('@')[0],
    role: 'viewer',
    artists: [],
    ...ROLE_PRESETS.viewer,
  };
}

export function getEffectiveUser() {
  const real = getRealStaffProfile();
  if (!real) return null;
  if (isAdminRole(real.role) && state.impersonateEmail) {
    const target = state.staffList.find(
      (s) => (s.email || '').toLowerCase() === state.impersonateEmail.toLowerCase()
    );
    if (target) return target;
  }
  return real;
}

export function getAllArtists() {
  const set = new Set(ARTIST_SUMMARY_ORDER);
  for (const s of state.schedules) {
    if (s.artist) set.add(s.artist);
  }
  return Array.from(set);
}

export function getAssignableStaff() {
  return state.staffList.filter((s) => s.name && s.role !== 'admin');
}

export function isConflictExemptTask(taskOrKey) {
  const key = typeof taskOrKey === 'string' ? taskOrKey : String(taskOrKey?.key || '');
  return CONFLICT_EXEMPT_TASKS.has(key);
}

// [v84] 인원 중복 충돌은 매니지먼트팀(소통·스타일링 제외 -> 현장·추가지원)만 적용, 타 부서는 중복 배정 허용
export function isMemberConflictApplicable(deptKey, taskOrKey) {
  return deptKey === 'management' && !isConflictExemptTask(taskOrKey);
}

export function getConflictManagers(s) {
  if (s.assignments) {
    const set = new Set();
    const mngDept = DEPT_TASKS.find((d) => d.key === 'management');
    const deptData = mngDept ? s.assignments.management : null;
    if (mngDept && deptData) {
      for (const task of mngDept.tasks) {
        if (!isMemberConflictApplicable('management', task)) continue;
        const td = deptData[task.key];
        if (td && !td.none && Array.isArray(td.members)) {
          for (const m of td.members) {
            if (!EXTERNAL_LABELS.has(m)) set.add(m);
          }
        }
      }
    }
    return Array.from(set);
  }
  return (s.managers || []).filter((m) => !EXTERNAL_LABELS.has(m));
}

export function hasAnyAssignment(s) {
  if ((s.managers || []).length > 0) return true;
  if (!s.assignments) return false;
  for (const dept of DEPT_TASKS) {
    const deptData = s.assignments[dept.key];
    if (!deptData) continue;
    for (const task of dept.tasks) {
      const td = deptData[task.key];
      if (td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td)))) {
        return true;
      }
    }
  }
  return false;
}

export function isAllDeptsMarkedNone(s) {
  if (!s || !s.assignments) return false;
  if ((s.managers || []).length > 0) return false;
  for (const dept of DEPT_TASKS) {
    const deptData = s.assignments[dept.key];
    if (!deptData) return false;
    for (const task of dept.tasks) {
      const td = deptData[task.key];
      if (task.optional) {
        const hasOptAssign = Boolean(td && !td.none && ((Array.isArray(td.members) && td.members.length > 0) || Boolean(getTaskCustomText(td))));
        if (hasOptAssign) return false;
        continue;
      }
      if (!isTaskEffectivelyNone(deptData, dept.key, task.key)) return false;
    }
  }
  return true;
}

export function getDeptAssignmentState(s, deptKey) {
  const dept = DEPT_TASKS.find((d) => d.key === deptKey);
  if (!s || !dept) return 'unassigned';
  let reqAssignedCnt = 0;
  let reqNoneCnt = 0;
  let reqTotal = 0;
  let optAssignedCnt = 0;
  const deptData = s.assignments?.[dept.key];
  for (const t of dept.tasks) {
    const td = deptData?.[t.key];
    const hasLegacy =
      !s.assignments && dept.key === 'management' && t.key === 'field' && (s.managers || []).length > 0;
    const isEffNone = isTaskEffectivelyNone(deptData, dept.key, t.key);
    const hasAssign = !isEffNone && ((Array.isArray(td?.members) && td.members.length > 0) || Boolean(getTaskCustomText(td)) || hasLegacy);
    if (t.optional) {
      if (hasAssign) optAssignedCnt++;
      continue;
    }
    reqTotal++;
    if (isEffNone) reqNoneCnt++;
    else if (hasAssign) reqAssignedCnt++;
  }
  if (reqTotal > 0 && reqNoneCnt === reqTotal && optAssignedCnt === 0) return 'none';
  if (reqTotal > 0 && reqAssignedCnt + reqNoneCnt === reqTotal) return 'assigned';
  if (reqAssignedCnt + reqNoneCnt + optAssignedCnt > 0) return 'partial';
  return 'unassigned';
}

export function isScheduleUnassigned(s) {
  if (!s || isInfoOnly(s) || isCancelledSchedule(s) || s.visibility === 'private') return false;
  return !hasAnyAssignment(s) && !isAllDeptsMarkedNone(s);
}

export function getOwnLeadDeptDef(user) {
  if (!user) return null;
  if (isAdminRole(user.role)) return null;
  const isOwnDeptAssigner =
    user.role === 'lead' ||
    user.role === 'manager' ||
    canAssignOwnManagement(user) ||
    Boolean(user.canAssign);
  if (!isOwnDeptAssigner) return null;
  if (isDesignerStaff(user)) return null;
  const teamKey = String(user.team || '').toLowerCase();
  return DEPT_TASKS.find((d) => d.key === teamKey) || null;
}

export function isScheduleUnassignedForUser(s, user) {
  if (!s || isInfoOnly(s) || isCancelledSchedule(s) || s.visibility === 'private') return false;
  const ownDept = getOwnLeadDeptDef(user);
  if (ownDept) {
    const st = getDeptAssignmentState(s, ownDept.key);
    return st === 'unassigned' || st === 'partial';
  }
  return !hasAnyAssignment(s) && !isAllDeptsMarkedNone(s);
}

export function getAssignedVehicles(s) {
  if (!s.assignments) return [];
  const set = new Set();
  for (const dept of DEPT_TASKS) {
    const deptData = s.assignments[dept.key];
    if (!deptData) continue;
    for (const task of dept.tasks) {
      const td = deptData[task.key];
      if (td && !td.none && td.vehicle) set.add(td.vehicle);
    }
  }
  return Array.from(set);
}

export function computeConflicts(list) {
  const map = new Map();
  const byDate = new Map();

  for (const s of list) {
    if (isCancelledSchedule(s) || isInfoOnly(s) || s.visibility === 'private') continue;
    const cMgrs = getConflictManagers(s);
    const cVehs = getAssignedVehicles(s);
    if (cMgrs.length === 0 && cVehs.length === 0) continue;
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push({ item: s, mgrs: cMgrs, vehs: cVehs });
  }

  for (const dayItems of byDate.values()) {
    if (dayItems.length < 2) continue;

    for (let i = 0; i < dayItems.length; i++) {
      const { item: a, mgrs: aMgrs, vehs: aVehs } = dayItems[i];
      const aAllDay = isAllDaySchedule(a);
      const aStart = timeToMin(a.startTime);
      const aEnd = timeToMin(a.endTime);

      for (let j = i + 1; j < dayItems.length; j++) {
        const { item: b, mgrs: bMgrs, vehs: bVehs } = dayItems[j];
        // 같은 아티스트의 당일 스케줄끼리는 순차 이동이므로 충돌 제외
        if (a.artist && b.artist && a.artist === b.artist) continue;

        const commonMgrs = aMgrs.filter((m) => bMgrs.includes(m));
        const commonVehs = aVehs.filter((v) => bVehs.includes(v));
        if (commonMgrs.length === 0 && commonVehs.length === 0) continue;

        const bAllDay = isAllDaySchedule(b);
        const bStart = timeToMin(b.startTime);
        const bEnd = timeToMin(b.endTime);

        const overlap =
          aAllDay ||
          bAllDay ||
          aStart === null ||
          bStart === null ||
          (aStart < (bEnd ?? bStart + 60) && bStart < (aEnd ?? aStart + 60));

        if (overlap) {
          if (!map.has(a.id)) map.set(a.id, []);
          if (!map.has(b.id)) map.set(b.id, []);
          const reasons = [];
          if (commonMgrs.length > 0) reasons.push(commonMgrs.join(', '));
          if (commonVehs.length > 0) reasons.push(`차량 ${commonVehs.join(', ')}`);
          const reasonText = reasons.join(' / ');
          map.get(a.id).push(`${reasonText}: ${formatDisplayTitle(b)} (${bAllDay ? '종일' : b.startTime})`);
          map.get(b.id).push(`${reasonText}: ${formatDisplayTitle(a)} (${aAllDay ? '종일' : a.startTime})`);
        }
      }
    }
  }
  return map;
}

function isCreatedByUser(s, user) {
  if (!s || !user) return false;
  const uEmail = (user.email || '').toLowerCase();
  if (s.createdByEmail && uEmail && s.createdByEmail.toLowerCase() === uEmail) return true;
  if (!s.createdByEmail && s.createdByName && s.createdByName === user.name) return true;
  return false;
}

function isMyPrivateSchedule(s, user) {
  if (!s || !user || s.visibility !== 'private') return false;
  return isCreatedByUser(s, user);
}

export function isMySchedule(s, user) {
  if (!s || !user) return false;
  if ((s.managers || []).includes(user.name)) return true;
  if (isMyPrivateSchedule(s, user)) return true;
  // 본인이 직접 추가하고 별도 담당자 배정이 없는 개인 일정도 내 일정에 포함
  if (s.source === 'manual' && isCreatedByUser(s, user) && (s.managers || []).length === 0) return true;
  return false;
}

export function canUserSeeSchedule(s, user) {
  if (!s || !user) return false;
  if (s.visibility !== 'private') return true;
  if (isMyPrivateSchedule(s, user)) return true;
  if ((s.managers || []).includes(user.name)) return true;
  if (s.createdByRole === 'admin') return false;
  const isDeptHead =
    (user.role === 'lead' || user.role === 'manager') &&
    user.team &&
    user.team !== 'none' &&
    s.createdByTeam &&
    user.team === s.createdByTeam;
  if (isDeptHead) return true;
  // 소속 팀이 없는 직원(부관리자 포함)의 비공개 일정은 총괄 관리자만 열람
  if ((!s.createdByTeam || s.createdByTeam === 'none') && user.role === 'admin') return true;
  return false;
}

export function findScheduleById(scheduleId) {
  if (!scheduleId) return null;
  const inMain = state.schedules.find((s) => s.id === scheduleId);
  if (inMain) return inMain;
  for (const byDate of Object.values(state.vbExtraSchedulesByYear || {})) {
    if (!(byDate instanceof Map)) continue;
    for (const arr of byDate.values()) {
      const hit = arr.find((s) => s.id === scheduleId);
      if (hit) return hit;
    }
  }
  return null;
}

export function getVisibleSchedules() {
  const user = getEffectiveUser();
  if (!user) return [];
  const base = state.schedules.filter((s) => canUserSeeSchedule(s, user));
  const scope = user.viewScope || (user.role === 'viewer' ? 'own' : 'all');
  if (scope === 'own') {
    return base.filter((s) => isMySchedule(s, user));
  }
  return base;
}

export function safeNotifDocId(email) {
  return String(email || '').trim().toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
}

export function withTimeout(promise, ms, errMsg = '요청 시간이 초과되었습니다.') {
  let tid = 0;
  const timer = new Promise((_, reject) => {
    tid = setTimeout(() => reject(new Error(errMsg)), ms);
  });
  return Promise.race([Promise.resolve(promise), timer]).finally(() => {
    if (tid) clearTimeout(tid);
  });
}

export function josaEuro(word) {
  const s = String(word || '').trim();
  if (!s) return '로';
  const last = s.charCodeAt(s.length - 1);
  if (last >= 0xac00 && last <= 0xd7a3) {
    const jong = (last - 0xac00) % 28;
    return jong === 0 || jong === 8 ? '로' : '으로';
  }
  return '로';
}

export function sameStringSet(aList, bList) {
  const a = Array.from(new Set((aList || []).map((x) => String(x || '').trim()).filter(Boolean)));
  const b = Array.from(new Set((bList || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (a.length !== b.length) return false;
  const bSet = new Set(b);
  return a.every((x) => bSet.has(x));
}

function isSamsungInternetStandalone() {
  const ua = navigator.userAgent || '';
  const isSamsung = /SamsungBrowser/i.test(ua);
  const isStandalone = Boolean(
    window.matchMedia?.('(display-mode: standalone)')?.matches || window.navigator?.standalone
  );
  return isSamsung && isStandalone;
}

export function normalizeScheduleDoc(id, data = {}) {
  return {
    id,
    source: data.source || 'manual',
    calendarName: data.calendarName || '',
    artist: normalizeArtistCode(data.artist),
    title: data.title || '(제목 없음)',
    date: data.date || '',
    startTime: data.startTime || '00:00',
    endTime: data.endTime || '00:00',
    location: data.location || '',
    memo: data.memo || '',
    managers: Array.isArray(data.managers) ? data.managers : [],
    assignments: data.assignments || null,
    status: data.status || 'confirmed',
    daouDeleted: Boolean(data.daouDeleted),
    visibility: data.visibility || 'public',
    createdByEmail: data.createdByEmail || '',
    createdByName: data.createdByName || '',
    createdByTeam: data.createdByTeam || 'none',
    createdByRole: data.createdByRole || '',
    createdAtMs: data.createdAt?.toMillis ? data.createdAt.toMillis() : 0,
    updatedAtMs: data.updatedAt?.toMillis ? data.updatedAt.toMillis() : 0,
    memoUpdatedBy: data.memoUpdatedBy || '',
    memoUpdatedByTeam: data.memoUpdatedByTeam || 'none',
    memoUpdatedAtMs: data.memoUpdatedAt?.toMillis ? data.memoUpdatedAt.toMillis() : (Number(data.memoUpdatedAtMs) || 0),
    memoHistory: Array.isArray(data.memoHistory) ? data.memoHistory : [],
  };
}

