// MPMG MUSIC Schedule v55 — notifications.js

import {
  $,
  APP_VERSION,
  ARTIST_ALIAS_DEFS,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  INITIAL_LANDING_SEARCH,
  MNG_TRANSIT_PROXY_URL,
  collection,
  db,
  doc,
  getDoc,
  limit,
  onSnapshot,
  orderBy,
  query,
  setDoc,
  state,
  updateDoc,
  writeBatch,
} from './firebase-state.js?v=55';
import {
  canUserSeeSchedule,
  computeConflicts,
  esc,
  findScheduleById,
  formatScheduleDisplayTitle,
  formatShortDateLabel,
  formatShortTimestamp,
  getAssignedVehicles,
  getConflictManagers,
  getDdayDiff,
  getDisplayTitle,
  getEffectiveUser,
  getRealStaffProfile,
  getTodayKstStr,
  getVehicleOwner,
  isAllDaySchedule,
  isCancelledSchedule,
  isInfoOnly,
  josaEuro,
  normalizeScheduleDoc,
  pad2,
  safeNotifDocId,
  sameStringSet,
  showToast,
  timeToMin,
  withTimeout,
} from './utils.js?v=55';
import { ensureSchedulesCoverDate } from './data-sync.js?v=55';
import { renderActiveTab, renderAppShell } from './views-schedule.js?v=55';
import { getDeptTaskCompletion } from './views-manage.js?v=55';
import { closeModal, openModal, openScheduleModal, showAppConfirm } from './modals.js?v=55';

// =========================================================
// [v50] PWA Service Worker · 개인 알림함 · 업데이트 소식 · Web Push · 쓰기 병합 최적화
// =========================================================
const RELEASE_SEEN_KEY = 'mpmg_last_seen_release_v1';

const RELEASE_CACHE_KEY = 'mpmg_release_notes_cache_v1';

const RELEASE_CACHE_TTL_MS = 30 * 60 * 1000;

const QA_PUSH_DEBOUNCE_MS = 25000;

const qaPushPendingMap = new Map();

let pendingLandingScheduleId = '';

let pendingLandingTab = '';

let landingParamsConsumed = false;

let activeNotifDocEmail = '';

let lastReleaseFetchAt = 0;

let notifFilterMode = 'all';

let notifBannerDismissedSig = '';

let notifInitialSnapshotDone = false;

let knownNotifIds = new Set();

const NOTIF_ARTIST_ALIAS_DEFS = ARTIST_ALIAS_DEFS;

function formatNotificationScheduleLabel(artistCode, rawTitle) {
  return formatScheduleDisplayTitle(artistCode, rawTitle);
}

async function markNotificationsReadServer(email, notifIds) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const ids = Array.from(new Set((notifIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (!cleanEmail || ids.length === 0) return true;

  // 낙관적 UI 즉시 반영 (배지 & 알림함 목록)
  const idSet = new Set(ids);
  state.notifications = (state.notifications || []).map((n) => (idSet.has(n.id) ? { ...n, read: true } : n));
  updateNotifBadgeUI();
  if (!$('notifModal')?.classList.contains('hidden')) renderNotifModal();

  // 1순위: Cloudflare Worker POST /notif-read (보안 규칙 무관 확실히 커밋)
  if (typeof MNG_TRANSIT_PROXY_URL === 'string' && MNG_TRANSIT_PROXY_URL) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 6000) : 0;
    try {
      const res = await fetch(`${MNG_TRANSIT_PROXY_URL}/notif-read`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, notifIds: ids }),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) return true;
    } catch (_) {
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  // 2순위 폴백: Firestore 직접 업데이트
  try {
    const docId = safeNotifDocId(cleanEmail);
    if (ids.length === 1) {
      await withTimeout(
        updateDoc(doc(db, 'user_notifications', docId, 'items', ids[0]), { read: true }),
        4500
      );
    } else {
      const batch = writeBatch(db);
      for (const id of ids) {
        batch.update(doc(db, 'user_notifications', docId, 'items', id), { read: true });
      }
      await withTimeout(batch.commit(), 5000);
    }
    return true;
  } catch (_) {
    return false;
  }
}

export function stopV42Listeners() {
  if (state.notifUnsub) {
    try { state.notifUnsub(); } catch (_) {}
    state.notifUnsub = null;
  }
  if (state.releaseUnsub) {
    try { state.releaseUnsub(); } catch (_) {}
    state.releaseUnsub = null;
  }
  activeNotifDocEmail = '';
  state.notifications = [];
  state.releaseNotes = [];
}

// [v48] 100명 최적화: 업데이트 소식은 상시 onSnapshot 대신 1회 조회 + 30분 로컬 캐시
async function fetchReleaseNotes(force = false) {
  const now = Date.now();
  if (!force && lastReleaseFetchAt > 0 && now - lastReleaseFetchAt < RELEASE_CACHE_TTL_MS) {
    return;
  }
  if (!force && state.releaseNotes.length === 0) {
    try {
      const cachedRaw = localStorage.getItem(RELEASE_CACHE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw);
        if (parsed && Array.isArray(parsed.items)) {
          state.releaseNotes = parsed.items;
          state.releaseLatestVer = parsed.latestVersion || (parsed.items[0]?.version || '');
          updateReleaseBadgeUI();
          if (now - Number(parsed.cachedAt || 0) < RELEASE_CACHE_TTL_MS) {
            lastReleaseFetchAt = Number(parsed.cachedAt || now);
            return;
          }
        }
      }
    } catch (_) {}
  }
  try {
    const snap = await getDoc(doc(db, 'app_settings', 'release_notes'));
    const d = snap.exists() ? snap.data() : {};
    const items = Array.isArray(d.items)
      ? d.items.slice().sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0))
      : [];
    state.releaseNotes = items;
    state.releaseLatestVer = d.latestVersion || (items[0]?.version || '');
    lastReleaseFetchAt = now;
    try {
      localStorage.setItem(
        RELEASE_CACHE_KEY,
        JSON.stringify({ items, latestVersion: state.releaseLatestVer, cachedAt: now })
      );
    } catch (_) {}
    updateReleaseBadgeUI();
    if (!$('releaseNotesModal').classList.contains('hidden')) renderReleaseNotesModal();
  } catch (_) {}
}

export function syncNotificationListenerForEffectiveUser() {
  const eff = getEffectiveUser();
  const targetEmail = eff && eff.role !== 'admin' && eff.email ? eff.email.toLowerCase() : '';
  if (targetEmail === activeNotifDocEmail && (state.notifUnsub || !targetEmail)) {
    updateNotifBadgeUI();
    return;
  }
  if (state.notifUnsub) {
    try { state.notifUnsub(); } catch (_) {}
    state.notifUnsub = null;
  }
  activeNotifDocEmail = targetEmail;
  state.notifications = [];
  notifInitialSnapshotDone = false;
  knownNotifIds = new Set();
  notifBannerDismissedSig = '';
  updateNotifBadgeUI();

  if (!targetEmail) return;
  const docId = safeNotifDocId(targetEmail);
  const qNotif = query(
    collection(db, 'user_notifications', docId, 'items'),
    orderBy('createdAtMs', 'desc'),
    limit(30)
  );
  state.notifUnsub = onSnapshot(qNotif, (snap) => {
    const nextList = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    if (notifInitialSnapshotDone && !state.impersonateEmail) {
      const freshUnread = nextList.filter((n) => !n.read && !knownNotifIds.has(n.id));
      if (freshUnread.length > 0) {
        const top = freshUnread[0];
        const extra = freshUnread.length > 1 ? ` 외 ${freshUnread.length - 1}건` : '';
        const summary = `${top.title || '새 알림'}${top.body ? ` · ${top.body}` : ''}${extra}`;
        showToast(summary, 'default', 4500);
      }
    }
    knownNotifIds = new Set(nextList.map((n) => n.id));
    notifInitialSnapshotDone = true;
    state.notifications = nextList;
    updateNotifBadgeUI();
    if (!$('notifModal')?.classList.contains('hidden')) renderNotifModal();
  }, () => {});
}

export function startV42Listeners(user) {
  stopV42Listeners();
  fetchReleaseNotes(false);
  if (state.staffLoaded) {
    syncNotificationListenerForEffectiveUser();
  }
  handlePushLandingParams();
}

function applyLandingTab(tabParam) {
  if (!tabParam) return;
  const user = getEffectiveUser();
  if (!user) {
    pendingLandingTab = tabParam;
    return;
  }
  if (tabParam === 'myschedules') {
    const todayStr = getTodayKstStr();
    const [y, m] = todayStr.split('-').map(Number);
    state.year = y;
    state.month = m;
    if (user.role === 'member' || user.role === 'lead' || user.role === 'manager') {
      state.activeTab = 'myschedules';
    } else if (user.role === 'viewer') {
      // 열람자는 viewScope === 'own'으로 schedules 탭 자체가 내 일정 전용 뷰
      state.activeTab = 'schedules';
      state.viewMode = 'list';
      state.listBaseDate = todayStr;
      state.filters.unassignedOnly = false;
      state.filters.conflictOnly = false;
      ensureSchedulesCoverDate(todayStr);
    } else if (user.role === 'admin') {
      state.activeTab = 'schedules';
    } else {
      // 부관리자는 스케줄 탭 + 내 일정 필터 자동 적용
      state.activeTab = 'schedules';
      state.viewMode = 'list';
      state.listBaseDate = todayStr;
      state.filters.myOnly = true;
      state.filters.unassignedOnly = false;
      state.filters.conflictOnly = false;
      ensureSchedulesCoverDate(todayStr);
    }
    return;
  }
  if (['schedules', 'managers', 'quickassign', 'artists', 'annual', 'settings'].includes(tabParam)) {
    state.activeTab = tabParam;
  }
}

async function openScheduleByIdSafe(scheduleId) {
  const id = String(scheduleId || '').trim();
  if (!id) return false;
  if (!state.staffLoaded) {
    pendingLandingScheduleId = id;
    return false;
  }
  const user = getEffectiveUser();
  if (!user) {
    pendingLandingScheduleId = id;
    return false;
  }
  const existing = findScheduleById(id);
  if (existing) {
    if (!canUserSeeSchedule(existing, user)) {
      showToast('열람 권한이 없는 일정입니다.', 'warn');
      return false;
    }
    openScheduleModal(existing.id);
    return true;
  }
  // 기본 5개월 구독 창 밖 일정은 Firestore 단건 getDoc으로 조회
  try {
    const snap = await getDoc(doc(db, 'schedules', id));
    if (!snap.exists()) {
      showToast('삭제되었거나 존재하지 않는 일정입니다.', 'warn');
      return false;
    }
    const item = normalizeScheduleDoc(snap.id, snap.data());
    if (!canUserSeeSchedule(item, user)) {
      showToast('열람 권한이 없는 일정입니다.', 'warn');
      return false;
    }
    const y = Number((item.date || '').slice(0, 4)) || state.year;
    if (!(state.vbExtraSchedulesByYear[y] instanceof Map)) {
      state.vbExtraSchedulesByYear[y] = new Map();
    }
    const byDate = state.vbExtraSchedulesByYear[y];
    const ds = item.date || getTodayKstStr();
    const arr = (byDate.get(ds) || []).filter((s) => s.id !== item.id);
    arr.push(item);
    byDate.set(ds, arr);
    openScheduleModal(item.id);
    return true;
  } catch (_) {
    showToast('일정 정보를 불러오지 못했습니다.', 'warn');
    return false;
  }
}

export function flushPendingLandingNavigation() {
  if (!state.staffLoaded) return;
  if (pendingLandingTab) {
    const t = pendingLandingTab;
    pendingLandingTab = '';
    applyLandingTab(t);
  }
  flushPendingLandingSchedule();
}

export function flushPendingLandingSchedule() {
  if (!pendingLandingScheduleId || !state.staffLoaded) return;
  const targetId = pendingLandingScheduleId;
  pendingLandingScheduleId = '';
  openScheduleByIdSafe(targetId);
}

function handlePushLandingParams() {
  if (landingParamsConsumed) return;
  landingParamsConsumed = true;
  try {
    const rawSearch = INITIAL_LANDING_SEARCH || window.location.search || '';
    if (!rawSearch) return;
    const sp = new URLSearchParams(rawSearch);
    const tabParam = sp.get('tab');
    const schParam = sp.get('openSchedule') || sp.get('scheduleId');
    if (tabParam && ['schedules', 'myschedules', 'managers', 'quickassign', 'artists', 'annual', 'settings'].includes(tabParam)) {
      if (state.staffLoaded) {
        applyLandingTab(tabParam);
        renderAppShell();
        renderActiveTab();
      } else {
        pendingLandingTab = tabParam;
      }
    }
    if (schParam) {
      pendingLandingScheduleId = schParam;
      if (state.staffLoaded) {
        flushPendingLandingSchedule();
      }
    }
  } catch (_) {}
}

function renderInappNotifBanner() {
  const banner = $('inappNotifBanner');
  const textEl = $('inappNotifBannerText');
  if (!banner || !textEl) return;
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') {
    banner.classList.add('hidden');
    return;
  }
  const unreadList = (state.notifications || []).filter((n) => !n.read);
  if (unreadList.length === 0) {
    banner.classList.add('hidden');
    return;
  }
  const latest = unreadList[0];
  const sig = `${unreadList.length}:${latest.id || ''}`;
  if (notifBannerDismissedSig === sig) {
    banner.classList.add('hidden');
    return;
  }
  const headLabel = `미확인 알림 ${unreadList.length}건`;
  const detail = `${latest.title || '알림'}${latest.body ? ` — ${latest.body}` : ''}`;
  textEl.innerHTML = `<strong>${esc(headLabel)}</strong><span>${esc(detail)}</span>`;
  banner.dataset.sig = sig;
  banner.classList.remove('hidden');
}

export function updateNotifBadgeUI() {
  const badge = $('notifBadge');
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') {
    if (badge) badge.classList.add('hidden');
    syncTopIconGroupVisibility();
    renderInappNotifBanner();
    return;
  }
  const unread = (state.notifications || []).filter((n) => !n.read).length;
  if (badge) {
    badge.textContent = unread > 9 ? '9+' : String(unread);
    badge.classList.toggle('hidden', unread === 0);
  }
  syncTopIconGroupVisibility();
  renderInappNotifBanner();
}

function syncTopIconGroupVisibility() {
  const grp = document.querySelector('.top-icon-group');
  if (!grp) return;
  const visibleBtns = Array.from(grp.querySelectorAll('.top-icon-btn')).filter((b) => !b.classList.contains('hidden'));
  grp.classList.toggle('hidden', visibleBtns.length === 0);
}

export function updateReleaseBadgeUI() {
  const badge = $('releaseBadge');
  if (!badge) return;
  const latestId = state.releaseNotes[0]?.id || state.releaseLatestVer || '';
  const lastSeen = localStorage.getItem(RELEASE_SEEN_KEY) || '';
  badge.classList.toggle('hidden', !latestId || latestId === lastSeen);
  syncTopIconGroupVisibility();
}

async function clearReadNotificationsServer(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail) return { ok: false, deleted: 0 };

  const readIds = (state.notifications || []).filter((n) => n.read).map((n) => n.id);
  const prevNotifs = state.notifications;

  state.notifications = (state.notifications || []).filter((n) => !n.read);
  updateNotifBadgeUI();
  if (!$('notifModal')?.classList.contains('hidden')) renderNotifModal();

  // 1순위: Cloudflare Worker POST /notif-clear (만료·초과·읽은 알림 일괄 삭제)
  if (typeof MNG_TRANSIT_PROXY_URL === 'string' && MNG_TRANSIT_PROXY_URL) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const tid = ctrl ? setTimeout(() => ctrl.abort(), 8000) : 0;
    try {
      const res = await fetch(`${MNG_TRANSIT_PROXY_URL}/notif-clear`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: cleanEmail, mode: 'read' }),
        ...(ctrl ? { signal: ctrl.signal } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        return { ok: true, deleted: Number(data.deleted ?? readIds.length) };
      }
    } catch (_) {
    } finally {
      if (tid) clearTimeout(tid);
    }
  }

  // 2순위 폴백: 현재 조회된 읽은 알림 Firestore 직접 삭제
  if (readIds.length === 0) return { ok: true, deleted: 0 };
  try {
    const docId = safeNotifDocId(cleanEmail);
    const batch = writeBatch(db);
    for (const id of readIds) {
      batch.delete(doc(db, 'user_notifications', docId, 'items', id));
    }
    await withTimeout(batch.commit(), 5000);
    return { ok: true, deleted: readIds.length };
  } catch (_) {
    state.notifications = prevNotifs;
    updateNotifBadgeUI();
    if (!$('notifModal')?.classList.contains('hidden')) renderNotifModal();
    return { ok: false, deleted: 0 };
  }
}

function classifyNotifCategory(n) {
  const text = `${n?.title || ''} ${n?.body || ''} ${n?.tag || ''}`;
  if (/충돌|취소|삭제|중복/.test(text)) return 'conflict';
  if (/배정|변경|수정|일정|브리핑|미배정/.test(text)) return 'assign';
  return 'other';
}

function renderNotifSummaryCard() {
  const card = $('notifSummaryCard');
  if (!card) return;
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') {
    card.classList.add('hidden');
    return;
  }
  const now = new Date();
  const pad2 = (v) => String(v).padStart(2, '0');
  const toYmd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const todayYmd = toYmd(now);
  const tmr = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const tomorrowYmd = toYmd(tmr);

  const allItems = (state.items || []).filter((it) => it && !it.cancelled);
  const isMine = (it) => {
    if (!user.name) return false;
    const assigns = it.assignments || {};
    return Object.values(assigns).some((dept) => {
      if (!dept || typeof dept !== 'object') return false;
      return Object.values(dept).some((val) => {
        if (Array.isArray(val)) return val.includes(user.name);
        return val === user.name;
      });
    });
  };

  const todayMine = allItems.filter((it) => it.date === todayYmd && isMine(it));
  const tomorrowMine = allItems.filter((it) => it.date === tomorrowYmd && isMine(it));

  let unassignedCount = 0;
  const isLeadOrSub = user.role === 'lead' || user.role === 'manager' || user.role === 'subadmin';
  if (isLeadOrSub) {
    const teamKey = user.team && user.team !== 'none' ? user.team : '';
    unassignedCount = allItems.filter((it) => {
      if (!it.date || it.date < todayYmd) return false;
      if (it.isInfoOnly || it.isPrivate) return false;
      const assigns = it.assignments || {};
      if (teamKey && assigns[teamKey]) {
        const deptVals = Object.values(assigns[teamKey]).flat().filter(Boolean);
        return deptVals.length === 0;
      }
      const anyAssigned = Object.values(assigns).some((d) =>
        d && typeof d === 'object' && Object.values(d).flat().filter(Boolean).length > 0
      );
      return !anyAssigned;
    }).length;
  }

  const pills = [
    `<span class="notif-summary-pill is-brand">오늘 내 일정 ${todayMine.length}건</span>`,
    `<span class="notif-summary-pill">내일 내 일정 ${tomorrowMine.length}건</span>`,
  ];
  if (isLeadOrSub) {
    pills.push(`<span class="notif-summary-pill ${unassignedCount > 0 ? 'is-warn' : ''}">미배정 ${unassignedCount}건</span>`);
  }
  const nextPreview = todayMine[0] || tomorrowMine[0] || null;
  const previewLine = nextPreview
    ? `<div style="font-size:11.5px;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">다음 일정: ${esc(nextPreview.date === todayYmd ? '오늘' : '내일')} ${esc(nextPreview.artist || '')} · ${esc(nextPreview.title || '')}</div>`
    : '';

  card.innerHTML = `
    <div class="notif-summary-row">
      <span class="notif-summary-title">오늘 · 내일 브리핑</span>
      <span style="font-size:11px;color:var(--muted);">${esc(todayYmd)}</span>
    </div>
    <div class="notif-summary-pills">${pills.join('')}</div>
    ${previewLine}
  `;
  card.classList.remove('hidden');
}

function renderNotifModal() {
  const listEl = $('notifList');
  if (!listEl) return;
  renderNotifSummaryCard();
  const items = state.notifications || [];
  const isImp = Boolean(state.impersonateEmail);
  const unreadItems = items.filter((n) => !n.read);
  const assignItems = items.filter((n) => classifyNotifCategory(n) === 'assign');
  const conflictItems = items.filter((n) => classifyNotifCategory(n) === 'conflict');

  const hasUnread = unreadItems.length > 0;
  const hasRead = items.some((n) => n.read);
  $('btnMarkAllNotifRead')?.classList.toggle('hidden', isImp || !hasUnread);
  $('btnClearReadNotifs')?.classList.toggle('hidden', isImp || !hasRead);

  const counts = {
    all: items.length,
    unread: unreadItems.length,
    assign: assignItems.length,
    conflict: conflictItems.length,
  };
  const labels = {
    all: '전체',
    unread: '미확인',
    assign: '배정·변경',
    conflict: '충돌·취소',
  };
  document.querySelectorAll('#notifFilterBar [data-notif-filter]').forEach((btn) => {
    const key = btn.dataset.notifFilter || 'all';
    btn.classList.toggle('active', key === notifFilterMode);
    btn.textContent = `${labels[key] || key} ${counts[key] ?? 0}`;
  });

  let filtered = items;
  if (notifFilterMode === 'unread') filtered = unreadItems;
  else if (notifFilterMode === 'assign') filtered = assignItems;
  else if (notifFilterMode === 'conflict') filtered = conflictItems;

  if (filtered.length === 0) {
    const emptyMsg = items.length === 0
      ? '도착한 알림이 없습니다.'
      : '선택한 필터에 해당하는 알림이 없습니다.';
    listEl.innerHTML = `<div class="grouped-empty-state">${emptyMsg}</div>`;
    return;
  }
  listEl.innerHTML = filtered.map((n) => `
    <button type="button" class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-open="${esc(n.id)}" data-notif-sch="${esc(n.scheduleId || '')}" data-notif-url="${esc(n.url || '')}">
      <div class="notif-item-head">
        <span>${esc(n.title || '알림')}</span>
        <span class="notif-item-time">${esc(formatShortTimestamp(n.createdAtMs))}</span>
      </div>
      <div class="notif-item-body">${esc(n.body || '')}</div>
    </button>
  `).join('');
}

function renderReleaseNotesModal() {
  const listEl = $('releaseNotesList');
  if (!listEl) return;
  const real = getRealStaffProfile();
  const isAdmin = real?.role === 'admin' && !state.impersonateEmail;
  $('btnNewReleaseNote')?.classList.toggle('hidden', !isAdmin);
  if (!isAdmin) $('releaseNoteForm')?.classList.add('hidden');
  const items = state.releaseNotes || [];
  if (items.length === 0) {
    listEl.innerHTML = '<div class="grouped-empty-state">등록된 업데이트 소식이 없습니다.</div>';
    return;
  }
  listEl.innerHTML = items.map((rn) => `
    <div class="rn-card">
      <div class="rn-card-head">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="rn-ver-badge">${esc(rn.version || '')}</span>
          <strong>${esc(rn.title || '')}</strong>
        </div>
        <div style="display:flex;align-items:center;gap:6px;">
          <span class="notif-item-time">${esc(formatShortTimestamp(rn.updatedAtMs || rn.createdAtMs))}</span>
          ${isAdmin ? `<button type="button" class="btn btn-sm" style="min-height:26px;font-size:11px;" data-rn-edit="${esc(rn.id)}">수정</button><button type="button" class="btn btn-ghost-danger btn-sm" style="min-height:26px;font-size:11px;" data-rn-del="${esc(rn.id)}">삭제</button>` : ''}
        </div>
      </div>
      <div class="rn-content">${esc(rn.content || '')}</div>
    </div>
  `).join('');
}

async function sendWorkerPush({ emails, title, body, url = './', tag = 'mpmg-schedule', scheduleId = '' }) {
  const cleanEmails = Array.from(new Set((emails || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)));
  if (cleanEmails.length === 0) return;
  try {
    await fetch(`${MNG_TRANSIT_PROXY_URL}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emails: cleanEmails, title, body, url, tag, scheduleId, saveInApp: true }),
    });
  } catch (_) {}
}

function getStaffEmailsByNames(names) {
  const set = new Set(names || []);
  return state.staffList
    .filter((s) => set.has(s.name) && s.role !== 'admin' && s.email)
    .map((s) => s.email.toLowerCase());
}

function getSubadminEmails(excludeEmail = '') {
  const ex = String(excludeEmail || '').toLowerCase();
  return state.staffList
    .filter((s) => s.role === 'subadmin' && s.email && s.email.toLowerCase() !== ex)
    .map((s) => s.email.toLowerCase());
}

function getLeaderEmails(teamKeys = null, excludeEmail = '') {
  const ex = String(excludeEmail || '').toLowerCase();
  const normTeamSet = Array.isArray(teamKeys)
    ? new Set(teamKeys.map((k) => String(k || '').trim().toLowerCase()).filter(Boolean))
    : null;
  return state.staffList
    .filter((s) => {
      if (!(s.role === 'lead' || s.role === 'manager') || !s.email) return false;
      if (s.email.toLowerCase() === ex) return false;
      if (!normTeamSet) return true;
      return normTeamSet.has(String(s.team || '').trim().toLowerCase());
    })
    .map((s) => s.email.toLowerCase());
}

function getDeptMemberNames(item, deptKey) {
  if (!item) return [];
  const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
  if (!deptDef) return [];
  const set = new Set();
  const dData = item.assignments?.[deptKey];
  if (dData && typeof dData === 'object') {
    for (const t of deptDef.tasks) {
      const td = dData[t.key];
      if (td && !td.none && Array.isArray(td.members)) {
        for (const m of td.members) {
          const name = String(m || '').trim();
          if (name && !EXTERNAL_LABELS.has(name)) set.add(name);
        }
      }
    }
  } else if (!item.assignments && deptKey === 'management' && Array.isArray(item.managers)) {
    for (const m of item.managers) {
      const name = String(m || '').trim();
      if (name && !EXTERNAL_LABELS.has(name)) set.add(name);
    }
  }
  return Array.from(set);
}

function getAllAssignedMemberNames(item) {
  if (!item) return [];
  const set = new Set();
  if (item.assignments && typeof item.assignments === 'object') {
    for (const dept of DEPT_TASKS) {
      for (const m of getDeptMemberNames(item, dept.key)) set.add(m);
    }
  }
  for (const m of (item.managers || [])) {
    const name = String(m || '').trim();
    if (name && !EXTERNAL_LABELS.has(name)) set.add(name);
  }
  return Array.from(set);
}

function formatAssigneeChangePhrase(prevNames, nextNames) {
  const prevStr = prevNames.length > 0 ? prevNames.join(', ') : '미배정';
  const nextStr = nextNames.length > 0 ? nextNames.join(', ') : '미배정';
  return `${prevStr}에서 ${nextStr}${josaEuro(nextStr)} 변경되었습니다.`;
}

function canonicalizeAssignmentsForDiff(item) {
  if (!item?.assignments) return '';
  const out = {};
  for (const dept of DEPT_TASKS) {
    const dData = item.assignments[dept.key];
    if (!dData) continue;
    const tOut = {};
    for (const t of dept.tasks) {
      const td = dData[t.key];
      if (!td) continue;
      const members = Array.isArray(td.members) ? td.members.slice().sort() : [];
      tOut[t.key] = {
        none: Boolean(td.none),
        members,
        vehicle: String(td.vehicle || ''),
      };
    }
    out[dept.key] = tOut;
  }
  return JSON.stringify(out);
}

function hasCoreScheduleFieldChange(prev, next) {
  if (!prev || !next) return true;
  return (
    String(prev.artist || '') !== String(next.artist || '') ||
    String(prev.title || '').trim() !== String(next.title || '').trim() ||
    String(prev.date || '') !== String(next.date || '') ||
    String(prev.startTime || '00:00') !== String(next.startTime || '00:00') ||
    String(prev.endTime || '00:00') !== String(next.endTime || '00:00') ||
    String(prev.location || '').trim() !== String(next.location || '').trim() ||
    String(prev.status || 'confirmed') !== String(next.status || 'confirmed') ||
    Boolean(prev.daouDeleted) !== Boolean(next.daouDeleted) ||
    String(prev.visibility || 'public') !== String(next.visibility || 'public')
  );
}

function hasAssignmentStructChange(prev, next) {
  if (!prev || !next) return true;
  if (!sameStringSet(prev.managers || [], next.managers || [])) return true;
  return canonicalizeAssignmentsForDiff(prev) !== canonicalizeAssignmentsForDiff(next);
}

function findConflictTeamsForSchedule(nextItem, dayList) {
  const targetMgrs = getConflictManagers(nextItem);
  const targetVehs = getAssignedVehicles(nextItem);
  const aAllDay = isAllDaySchedule(nextItem);
  const aStart = timeToMin(nextItem.startTime);
  const aEnd = timeToMin(nextItem.endTime);

  const collidedMgrs = new Set();
  const collidedVehs = new Set();
  for (const other of dayList || []) {
    if (!other || other.id === nextItem.id || isCancelledSchedule(other)) continue;
    if (nextItem.artist && other.artist && nextItem.artist === other.artist) continue;
    const bMgrs = getConflictManagers(other);
    const bVehs = getAssignedVehicles(other);
    const cMgrs = targetMgrs.filter((m) => bMgrs.includes(m));
    const cVehs = targetVehs.filter((v) => bVehs.includes(v));
    if (cMgrs.length === 0 && cVehs.length === 0) continue;

    const bAllDay = isAllDaySchedule(other);
    const bStart = timeToMin(other.startTime);
    const bEnd = timeToMin(other.endTime);
    const overlap =
      aAllDay ||
      bAllDay ||
      aStart === null ||
      bStart === null ||
      (aStart < (bEnd ?? bStart + 60) && bStart < (aEnd ?? aStart + 60));
    if (overlap) {
      cMgrs.forEach((m) => collidedMgrs.add(m));
      cVehs.forEach((v) => collidedVehs.add(v));
    }
  }

  const teams = new Set();
  if (nextItem.assignments) {
    for (const dept of DEPT_TASKS) {
      const dData = nextItem.assignments[dept.key];
      if (!dData) continue;
      for (const t of dept.tasks) {
        const td = dData[t.key];
        if (!td || td.none) continue;
        const hitMgr = t.key !== 'comm' && Array.isArray(td.members) && td.members.some((m) => collidedMgrs.has(m));
        const hitVeh = Boolean(td.vehicle && collidedVehs.has(td.vehicle));
        if (hitMgr || hitVeh) teams.add(dept.key);
      }
    }
  }
  if (teams.size === 0 && collidedMgrs.size > 0) {
    for (const s of state.staffList) {
      if (collidedMgrs.has(s.name) && s.team && s.team !== 'none') {
        teams.add(String(s.team).toLowerCase());
      }
    }
  }
  if (teams.size === 0 && collidedVehs.size > 0) {
    for (const v of collidedVehs) {
      const owner = getVehicleOwner(v);
      if (owner && owner !== 'mintpaper') teams.add(owner);
    }
  }
  return Array.from(teams);
}

export function notifyScheduleChange({ mode, prev, next, actor }) {
  const actorEmail = String(actor?.email || '').toLowerCase();
  const targetItem = next || prev;
  if (!targetItem || targetItem.visibility === 'private') return;

  // 공통 규칙: 메모만 수정된 경우에는 어떠한 알림도 발송하지 않음
  if (mode === 'update' && prev && next) {
    const coreChanged = hasCoreScheduleFieldChange(prev, next);
    const assignChanged = hasAssignmentStructChange(prev, next);
    if (!coreChanged && !assignChanged) return;
  }

  const titleText = formatNotificationScheduleLabel(targetItem.artist, getDisplayTitle(targetItem));
  const dateShort = formatShortDateLabel(targetItem.date);
  const schUrl = `./?openSchedule=${encodeURIComponent(targetItem.id)}`;
  const diffDays = getDdayDiff(targetItem.date);
  const isUrgentD2 = diffDays !== null && diffDays >= 0 && diffDays <= 2;

  const prevAllMgrs = getAllAssignedMemberNames(prev);
  const nextAllMgrs = getAllAssignedMemberNames(next);
  const prevMgrs = new Set(prevAllMgrs);
  const nextMgrs = new Set(nextAllMgrs);
  const addedMgrs = Array.from(nextMgrs).filter((m) => !prevMgrs.has(m));
  const removedMgrs = Array.from(prevMgrs).filter((m) => !nextMgrs.has(m));
  const keptMgrs = Array.from(nextMgrs).filter((m) => prevMgrs.has(m));

  const filterMemberViewer = (names) =>
    state.staffList
      .filter((s) => names.includes(s.name) && (s.role === 'member' || s.role === 'viewer') && s.email && s.email.toLowerCase() !== actorEmail)
      .map((s) => s.email.toLowerCase());

  // [A] 일정 취소 / 삭제 알림
  if (mode === 'delete' || (next && isCancelledSchedule(next) && !isCancelledSchedule(prev))) {
    // 1) 팀원·열람자 (본인 배정 일정 취소 안내)
    const affected = filterMemberViewer(Array.from(prevMgrs));
    if (affected.length > 0) {
      sendWorkerPush({
        emails: affected,
        title: '일정 취소 안내',
        body: `${dateShort} ${titleText} 일정이 취소(삭제)되었습니다.`,
        url: './',
        tag: `cancel-mv-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
    // 2) 부관리자 (일정 취소 알림 유지)
    const subEmails = getSubadminEmails(actorEmail);
    if (subEmails.length > 0) {
      sendWorkerPush({
        emails: subEmails,
        title: '일정 취소 알림',
        body: `${dateShort} ${titleText} 일정이 취소(삭제)되었습니다.`,
        url: './',
        tag: `cancel-sub-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
    // 3) 팀장 (일정 취소 알림 추가 — 참고일정 제외, 배정된 팀이 있으면 해당 팀장, 미배정이면 전체 팀장)
    if (!isInfoOnly(prev || targetItem)) {
      const prevAssignedTeams = DEPT_TASKS.filter((d) => getDeptMemberNames(prev || targetItem, d.key).length > 0).map((d) => d.key);
      const leaderCancelEmails = getLeaderEmails(prevAssignedTeams.length > 0 ? prevAssignedTeams : null, actorEmail);
      if (leaderCancelEmails.length > 0) {
        sendWorkerPush({
          emails: leaderCancelEmails,
          title: '일정 취소 알림',
          body: `${dateShort} ${titleText} 일정이 취소(삭제)되었습니다.`,
          url: './',
          tag: `cancel-lead-${targetItem.id}`,
          scheduleId: targetItem.id,
        });
      }
    }
    return;
  }

  // [B] 팀원·열람자 즉시 알림 (기존 유지, 메모만 수정 시 이미 상단 차단)
  const addedEmails = filterMemberViewer(addedMgrs);
  if (addedEmails.length > 0) {
    sendWorkerPush({
      emails: addedEmails,
      title: '새 일정 배정',
      body: `${dateShort} ${titleText} 일정에 배정되었습니다.`,
      url: schUrl,
      tag: `assign-add-${targetItem.id}`,
      scheduleId: targetItem.id,
    });
  }

  const removedEmails = filterMemberViewer(removedMgrs);
  if (removedEmails.length > 0) {
    sendWorkerPush({
      emails: removedEmails,
      title: '일정 배정 해제',
      body: `${dateShort} ${titleText} 일정 배정이 해제되었습니다.`,
      url: './',
      tag: `assign-rem-${targetItem.id}`,
      scheduleId: targetItem.id,
    });
  }

  if (mode === 'update' && keptMgrs.length > 0) {
    const keptEmails = filterMemberViewer(keptMgrs);
    if (keptEmails.length > 0) {
      sendWorkerPush({
        emails: keptEmails,
        title: '배정 일정 변경',
        body: `${dateShort} ${titleText} 일정이 수정되었습니다.`,
        url: schUrl,
        tag: `assign-upd-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
  }

  // [C] 팀장 즉시 알림 — 오늘~D-2 이내, 참고일정 제외, 본인 팀 대상자가 신규 배정되거나 변경된 경우 해당 팀 팀장에게만 발송
  if (isUrgentD2 && next && !isInfoOnly(next)) {
    for (const dept of DEPT_TASKS) {
      const prevTeamMgrs = getDeptMemberNames(prev, dept.key);
      const nextTeamMgrs = getDeptMemberNames(next, dept.key);
      if (sameStringSet(prevTeamMgrs, nextTeamMgrs)) continue;
      const teamLeaders = getLeaderEmails([dept.key], actorEmail);
      if (teamLeaders.length === 0) continue;
      const changeText = formatAssigneeChangePhrase(prevTeamMgrs, nextTeamMgrs);
      sendWorkerPush({
        emails: teamLeaders,
        title: prevTeamMgrs.length === 0 ? '긴급 신규 배정' : '긴급 배정 변경',
        body: `${dateShort} ${titleText} 담당자가 ${changeText}`,
        url: schUrl,
        tag: `lead-d2-${targetItem.id}-${dept.key}`,
        scheduleId: targetItem.id,
      });
    }
  }

  // [D] 부관리자 즉시 알림 — 팀 배정 완료 유지 + 담당자 변경 시 "누구에서 누구로 변경" 문구 (충돌 알림 제외)
  const subEmails = getSubadminEmails(actorEmail);
  if (subEmails.length > 0 && next && !isInfoOnly(next)) {
    const newlyCompletedDepts = DEPT_TASKS.filter((d) => {
      const wasDone = prev ? getDeptTaskCompletion(prev, d).isComplete : false;
      const nowDone = getDeptTaskCompletion(next, d).isComplete;
      return !wasDone && nowDone;
    }).map((d) => d.label);

    const overallChanged = !sameStringSet(prevAllMgrs, nextAllMgrs);

    if (newlyCompletedDepts.length > 0) {
      const changeSuffix = overallChanged ? ` · 담당자가 ${formatAssigneeChangePhrase(prevAllMgrs, nextAllMgrs)}` : '';
      sendWorkerPush({
        emails: subEmails,
        title: '팀 배정 완료',
        body: `${dateShort} ${titleText} (${newlyCompletedDepts.join(', ')} 배정 완료)${changeSuffix}`,
        url: schUrl,
        tag: `sub-done-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    } else if (overallChanged) {
      const changeText = formatAssigneeChangePhrase(prevAllMgrs, nextAllMgrs);
      sendWorkerPush({
        emails: subEmails,
        title: removedMgrs.length > 0 && addedMgrs.length === 0 ? '배정 해제 알림' : '배정 수정 알림',
        body: `${dateShort} ${titleText} 일정의 담당자가 ${changeText}`,
        url: schUrl,
        tag: `sub-chg-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
  }

  // [E] 인원·차량 충돌 즉시 알림 — 본인 팀 관련 충돌 팀장에게만 발송 (부관리자 제외)
  if (next && !isCancelledSchedule(next)) {
    const dayList = (state.schedulesByDate.get(next.date) || []).filter((s) => s.id !== next.id);
    dayList.push(next);
    const confMap = computeConflicts(dayList);
    const confReasons = confMap.get(next.id);
    if (confReasons && confReasons.length > 0) {
      const conflictTeams = findConflictTeamsForSchedule(next, dayList);
      const leaderConflictTargets = getLeaderEmails(conflictTeams.length > 0 ? conflictTeams : null, actorEmail);
      if (leaderConflictTargets.length > 0) {
        sendWorkerPush({
          emails: leaderConflictTargets,
          title: '인원·차량 충돌 발생',
          body: `${dateShort} ${titleText} — ${confReasons[0]}`,
          url: schUrl,
          tag: `conflict-${next.id}`,
          scheduleId: next.id,
        });
      }
    }
  }
}

// 빠른 배정 25초 묶음 디바운스 알림
export function queueQuickAssignPush(prevItem, nextItem, deptKey) {
  const key = `${nextItem.id}:${deptKey}`;
  const existing = qaPushPendingMap.get(key);
  if (existing) clearTimeout(existing.timer);
  const basePrev = existing ? existing.firstPrev : prevItem;
  const actor = getRealStaffProfile() || getEffectiveUser();
  const timer = setTimeout(() => {
    qaPushPendingMap.delete(key);
    notifyScheduleChange({ mode: 'update', prev: basePrev, next: nextItem, actor });
  }, QA_PUSH_DEBOUNCE_MS);
  qaPushPendingMap.set(key, { firstPrev: basePrev, timer });
}

// UI 이벤트 바인딩 (인앱 알림함 · 상단 배너 · 필터 · 업데이트 소식)
function openNotifModalSafe() {
  syncNotificationListenerForEffectiveUser();
  renderNotifModal();
  openModal('notifModal');
}


// [v55] 알림함 · 업데이트 소식 UI 이벤트 및 기존 SW 자동 해제 초기화
export function initNotifications() {
// [v55] 웹 푸시 종료: 기존에 등록된 Service Worker 자동 해제
if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all((regs || []).map((r) => r.unregister().catch(() => false))))
    .catch(() => {});
}
$('btnNotifications')?.addEventListener('click', openNotifModalSafe);
$('btnOpenNotifFromBanner')?.addEventListener('click', openNotifModalSafe);
$('inappNotifBannerMain')?.addEventListener('click', openNotifModalSafe);
$('inappNotifBannerMain')?.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    openNotifModalSafe();
  }
});
$('btnDismissNotifBanner')?.addEventListener('click', () => {
  const banner = $('inappNotifBanner');
  if (banner) {
    notifBannerDismissedSig = banner.dataset.sig || 'dismissed';
    banner.classList.add('hidden');
  }
});
$('notifFilterBar')?.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-notif-filter]');
  if (!btn) return;
  notifFilterMode = btn.dataset.notifFilter || 'all';
  renderNotifModal();
});
$('btnMarkAllNotifRead')?.addEventListener('click', async () => {
  if (state.impersonateEmail) {
    showToast('시점 전환 중에는 읽음 처리를 변경할 수 없습니다.', 'warn');
    return;
  }
  const user = state.authUser;
  if (!user?.email) return;
  const unreadIds = (state.notifications || []).filter((n) => !n.read).map((n) => n.id);
  if (unreadIds.length === 0) return;
  const ok = await markNotificationsReadServer(user.email, unreadIds);
  if (ok) {
    showToast('모든 알림을 읽음 처리했습니다.');
  } else {
    showToast('알림 읽음 저장에 실패했습니다. 네트워크 상태를 확인해 주세요.', 'warn');
  }
});
$('btnClearReadNotifs')?.addEventListener('click', async () => {
  if (state.impersonateEmail) {
    showToast('시점 전환 중에는 알림을 삭제할 수 없습니다.', 'warn');
    return;
  }
  const user = state.authUser;
  if (!user?.email) return;
  const readCount = (state.notifications || []).filter((n) => n.read).length;
  if (readCount === 0) {
    showToast('삭제할 읽은 알림이 없습니다.');
    return;
  }
  const ok = await showAppConfirm(`읽은 알림 ${readCount}건을 삭제할까요?\n(오래된 30일 경과 알림도 함께 정리됩니다.)`, {
    okText: '삭제',
    cancelText: '취소',
    danger: true,
  });
  if (!ok) return;
  const res = await clearReadNotificationsServer(user.email);
  if (res.ok) {
    showToast(res.deleted > 0 ? `읽은 알림 ${res.deleted}건을 정리했습니다.` : '정리할 읽은 알림이 없습니다.');
  } else {
    showToast('알림 삭제에 실패했습니다. 잠시 후 다시 시도해 주세요.', 'warn');
  }
});
$('notifList')?.addEventListener('click', async (e) => {
  const btn = e.target.closest('[data-notif-open]');
  if (!btn) return;
  const notifId = btn.dataset.notifOpen;
  const schId = btn.dataset.notifSch;
  const urlStr = btn.dataset.notifUrl;
  if (!state.impersonateEmail && state.authUser?.email && notifId) {
    markNotificationsReadServer(state.authUser.email, [notifId]);
  }
  closeModal('notifModal');
  if (schId) {
    await openScheduleByIdSafe(schId);
    return;
  }
  if (urlStr && urlStr.includes('tab=')) {
    const m = urlStr.match(/tab=([a-z]+)/i);
    if (m) {
      applyLandingTab(m[1]);
      renderAppShell();
      renderActiveTab();
    }
  }
});
$('btnReleaseNotes')?.addEventListener('click', async () => {
  $('releaseNoteForm')?.classList.add('hidden');
  renderReleaseNotesModal();
  openModal('releaseNotesModal');
  await fetchReleaseNotes(true);
  const latestId = state.releaseNotes[0]?.id || state.releaseLatestVer || '';
  if (latestId) {
    localStorage.setItem(RELEASE_SEEN_KEY, latestId);
    updateReleaseBadgeUI();
  }
});
$('btnNewReleaseNote')?.addEventListener('click', () => {
  const real = getRealStaffProfile();
  if (real?.role !== 'admin' || state.impersonateEmail) return;
  $('rnEditId').value = '';
  $('rnVersion').value = `v${APP_VERSION}`;
  $('rnTitle').value = '';
  $('rnContent').value = '';
  $('releaseNoteForm')?.classList.remove('hidden');
  $('rnTitle')?.focus();
});
$('btnCancelReleaseNote')?.addEventListener('click', () => {
  $('releaseNoteForm')?.classList.add('hidden');
});
$('releaseNoteForm')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const real = getRealStaffProfile();
  if (real?.role !== 'admin' || state.impersonateEmail) return;
  const editId = $('rnEditId').value.trim();
  const version = $('rnVersion').value.trim();
  const title = $('rnTitle').value.trim();
  const content = $('rnContent').value.trim();
  if (!version || !title || !content) return;

  const now = Date.now();
  let nextItems = (state.releaseNotes || []).slice();
  if (editId) {
    nextItems = nextItems.map((it) => (it.id === editId ? { ...it, version, title, content, updatedAtMs: now } : it));
  } else {
    nextItems.unshift({
      id: `rn_${now}`,
      version,
      title,
      content,
      author: real.name || '관리자',
      createdAtMs: now,
      updatedAtMs: now,
    });
  }
  await setDoc(doc(db, 'app_settings', 'release_notes'), {
    items: nextItems,
    latestVersion: nextItems[0]?.version || version,
    updatedAtMs: now,
  });
  state.releaseNotes = nextItems;
  state.releaseLatestVer = nextItems[0]?.version || version;
  lastReleaseFetchAt = now;
  try {
    localStorage.setItem(
      RELEASE_CACHE_KEY,
      JSON.stringify({ items: nextItems, latestVersion: state.releaseLatestVer, cachedAt: now })
    );
  } catch (_) {}
  $('releaseNoteForm')?.classList.add('hidden');
  renderReleaseNotesModal();
  updateReleaseBadgeUI();
  showToast(editId ? '업데이트 소식이 수정되었습니다.' : '새 업데이트 소식이 등록되었습니다.');
});
$('releaseNotesList')?.addEventListener('click', async (e) => {
  const real = getRealStaffProfile();
  if (real?.role !== 'admin' || state.impersonateEmail) return;
  const editBtn = e.target.closest('[data-rn-edit]');
  if (editBtn) {
    const item = (state.releaseNotes || []).find((x) => x.id === editBtn.dataset.rnEdit);
    if (!item) return;
    $('rnEditId').value = item.id;
    $('rnVersion').value = item.version || '';
    $('rnTitle').value = item.title || '';
    $('rnContent').value = item.content || '';
    $('releaseNoteForm')?.classList.remove('hidden');
    return;
  }
  const delBtn = e.target.closest('[data-rn-del]');
  if (delBtn) {
    const ok = await showAppConfirm('이 업데이트 소식을 삭제할까요?', { okText: '삭제', cancelText: '취소', danger: true });
    if (!ok) return;
    const now = Date.now();
    const nextItems = (state.releaseNotes || []).filter((x) => x.id !== delBtn.dataset.rnDel);
    await setDoc(doc(db, 'app_settings', 'release_notes'), {
      items: nextItems,
      latestVersion: nextItems[0]?.version || '',
      updatedAtMs: now,
    });
    state.releaseNotes = nextItems;
    state.releaseLatestVer = nextItems[0]?.version || '';
    lastReleaseFetchAt = now;
    try {
      localStorage.setItem(
        RELEASE_CACHE_KEY,
        JSON.stringify({ items: nextItems, latestVersion: state.releaseLatestVer, cachedAt: now })
      );
    } catch (_) {}
    renderReleaseNotesModal();
    updateReleaseBadgeUI();
    showToast('업데이트 소식이 삭제되었습니다.', 'danger');
  }
});
}

