// MPMG MUSIC Schedule v56 — notifications.js
// 데스크톱 우측 고정 알림 사이드바 · 모바일 한손 하단 조작 도크 · 업무 브리핑(오늘/이번주) · 리치 인앱 팝업 · 매일 10:00 브리핑

import {
  $,
  APP_VERSION,
  ARTIST_ALIAS_DEFS,
  DEPT_TASKS,
  EXTERNAL_LABELS,
  INITIAL_LANDING_SEARCH,
  MNG_TRANSIT_PROXY_URL,
  db,
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  state,
} from './firebase-state.js?v=80';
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
  getVisibleSchedules,
  getWeekDates,
  isAllDaySchedule,
  isCancelledSchedule,
  isDesignerStaff,
  isAllDeptsMarkedNone,
  isInfoOnly,
  isScheduleUnassignedForUser,
  isMySchedule,
  josaEuro,
  normalizeScheduleDoc,
  safeNotifDocId,
  sameStringSet,
  shiftDateStr,
  scrollMainToTop,
  showToast,
  timeToMin,
  withTimeout,
} from './utils.js?v=80';
import {
  ensureSchedulesCoverDate,
  ensureSchedulesCoverRange,
  saveUserChipFilters,
} from './data-sync.js?v=80';
import {
  renderActiveTab,
  renderAppShell,
  timeLabel,
  updateStickyOffsets,
} from './views-schedule.js?v=80';
import { getDeptTaskCompletion } from './views-manage.js?v=80';
import { closeModal, openModal, openScheduleModal, showAppConfirm } from './modals.js?v=80';

// =========================================================
// 개인 알림함 · 업데이트 소식 · 리치 인앱 팝업 · 매일 10:00 오늘 일정 브리핑
// =========================================================
const RELEASE_SEEN_KEY = 'mpmg_last_seen_release_v1';
const RELEASE_CACHE_KEY = 'mpmg_release_notes_cache_v1';
const RELEASE_CACHE_TTL_MS = 30 * 60 * 1000;
const QA_PUSH_DEBOUNCE_MS = 4000;
const DAILY_BRIEFING_HOUR_KST = 10;
const EVENING_BRIEFING_HOUR_KST = 18;
const EVENING_BRIEFING_MIN_KST = 30;
const DAILY_BRIEFING_STORAGE_PREFIX = 'mpmg_daily_briefing_10am_v1_';
const EVENING_BRIEFING_STORAGE_PREFIX = 'mpmg_tomorrow_briefing_1830_v1_';
const UNASSIGNED_BRIEFING_STORAGE_PREFIX = 'mpmg_unassigned_briefing_10am_v1_';
const POPUP_SHOWN_IDS_KEY_PREFIX = 'mpmg_popup_shown_ids_v1_';
const NOTIF_DOCK_COLLAPSED_KEY = 'mpmg_notif_dock_collapsed_v1';
const DESKTOP_DOCK_MIN_WIDTH = 1120;
const MAX_VISIBLE_POPUPS = 3;

const qaPushPendingMap = new Map();

let pendingLandingScheduleId = '';
let pendingLandingTab = '';
let landingParamsConsumed = false;
let activeNotifDocEmail = '';
let lastReleaseFetchAt = 0;
let notifFilterMode = 'all';
let notifBannerDismissedSig = '';
let notifInitialSnapshotDone = false;
let notifServerSynced = false;
let notifLiveReady = false;
let dailyBriefingFallbackTimer = 0;
let knownNotifIds = new Set();
let urgentIntroShownEmail = '';
const recentPopupSigMap = new Map();
let dailyBriefingTimerId = 0;
let dockResizeTimer = 0;
let notifBriefingScope = 'today';
let mobileBriefingOpen = false;

const NOTIF_ARTIST_ALIAS_DEFS = ARTIST_ALIAS_DEFS;

function formatNotificationScheduleLabel(artistCode, rawTitle) {
  return formatScheduleDisplayTitle(artistCode, rawTitle);
}

function getKstNowParts() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  const dow = kst.getUTCDay(); // 0=일, 6=토
  return {
    ymd: kst.toISOString().slice(0, 10),
    hour: kst.getUTCHours(),
    minute: kst.getUTCMinutes(),
    dow,
    isWeekday: dow >= 1 && dow <= 5,
  };
}

function isCreativeAppNotif(n) {
  const tag = String(n?.tag || '');
  const title = String(n?.title || '');
  return tag.startsWith('cr-') || title.startsWith('[크리에이티브]');
}

function loadPopupShownIdSet(docId) {
  if (!docId) return new Set();
  try {
    const raw = localStorage.getItem(`${POPUP_SHOWN_IDS_KEY_PREFIX}${docId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed : []);
  } catch (_) {
    return new Set();
  }
}

function markPopupIdsShown(docId, ids) {
  if (!docId || !Array.isArray(ids) || ids.length === 0) return;
  try {
    const key = `${POPUP_SHOWN_IDS_KEY_PREFIX}${docId}`;
    const prev = Array.from(loadPopupShownIdSet(docId));
    const merged = [...prev];
    for (const id of ids) {
      const s = String(id || '').trim();
      if (s && !merged.includes(s)) merged.push(s);
    }
    localStorage.setItem(key, JSON.stringify(merged.slice(-80)));
  } catch (_) {}
}

function msToKstYmd(ms) {
  const n = Number(ms || 0);
  if (!n) return '';
  return new Date(n + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

function isDesktopDockViewport() {
  return window.innerWidth >= DESKTOP_DOCK_MIN_WIDTH;
}

function isNotifDockCollapsed() {
  try {
    return localStorage.getItem(NOTIF_DOCK_COLLAPSED_KEY) === '1';
  } catch (_) {
    return false;
  }
}

function setNotifDockCollapsed(collapsed) {
  try {
    localStorage.setItem(NOTIF_DOCK_COLLAPSED_KEY, collapsed ? '1' : '0');
  } catch (_) {}
}

function isDesktopDockActive() {
  if (!state.staffLoaded) return false;
  const user = getEffectiveUser();
  return Boolean(user && user.role !== 'admin' && isDesktopDockViewport() && !isNotifDockCollapsed());
}

function getNotifVisualMeta(n) {
  const title = String(n?.title || '');
  const tag = String(n?.tag || '');
  const isCreative = isCreativeAppNotif(n);

  if (tag.startsWith('conflict-') || /충돌|중복/.test(title)) {
    return { badge: '충돌', tone: 'danger', durationMs: 8500, urgent: !isCreative };
  }
  if (tag.startsWith('cancel-') || /취소|삭제/.test(title)) {
    return { badge: '취소', tone: 'danger', durationMs: 8500, urgent: !isCreative };
  }
  if (tag.startsWith('lead-d2-') || /긴급/.test(title)) {
    return { badge: '긴급', tone: 'warn', durationMs: 8000, urgent: !isCreative };
  }
  if (isCreative && (/마감|초과|지연/.test(title) || tag.includes('deadline'))) {
    return { badge: '마감', tone: 'danger', durationMs: 8000, urgent: false };
  }
  if (isCreative && (/수정\s*요청|컨펌/.test(title) || tag.startsWith('cr-st-confirm-') || tag.startsWith('cr-st-revision-'))) {
    return { badge: '컨펌', tone: 'warn', durationMs: 7500, urgent: false };
  }
  if (/브리핑|미배정/.test(title) || tag.startsWith('briefing-') || tag.startsWith('d0-briefing-') || tag.startsWith('d1-briefing-') || tag.startsWith('unassigned-')) {
    return { badge: '브리핑', tone: 'brand', durationMs: 7000, urgent: false };
  }
  if (/요청/.test(title) || tag.startsWith('cr-req-') || tag.startsWith('req-')) {
    return { badge: '요청', tone: 'brand', durationMs: 6500, urgent: false };
  }
  if (/배정/.test(title) || tag.startsWith('assign-')) {
    return { badge: '배정', tone: 'info', durationMs: 5000, urgent: false };
  }
  if (/댓글|피드백/.test(title) || tag.startsWith('cr-cmt-') || tag.startsWith('cmt-')) {
    return { badge: '피드백', tone: 'info', durationMs: 5500, urgent: false };
  }
  return { badge: '변경', tone: 'info', durationMs: 5000, urgent: false };
}

// 배지 단어와 제목 앞 단어가 중복될 때 자동 정리 (예: [긴급] "긴급 신규 배정" -> "신규 배정")
function formatNotifDisplayTitle(rawTitle, badge) {
  const t = String(rawTitle || '알림').trim();
  const b = String(badge || '').trim();
  if (!t || !b) return t || '알림';
  const dupPrefix = new RegExp(`^${b.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\s+|\s*[:·-]\s*)`);
  const stripped = t.replace(dupPrefix, '').trim();
  return stripped || t;
}

// =========================================================
// 접속 중 리치 인앱 팝업 카드
// =========================================================
function ensurePopupStackEl() {
  let stack = $('inappNotifPopupStack');
  if (!stack && document.body) {
    stack = document.createElement('div');
    stack.id = 'inappNotifPopupStack';
    stack.className = 'inapp-popup-stack';
    stack.setAttribute('aria-live', 'polite');
    document.body.appendChild(stack);
  }
  return stack;
}

function dismissPopupCard(card) {
  if (!card || card.dataset.closing === '1') return;
  card.dataset.closing = '1';
  if (card._closeTimer) {
    clearTimeout(card._closeTimer);
    card._closeTimer = 0;
  }
  card.classList.add('is-closing');
  setTimeout(() => {
    try { card.remove(); } catch (_) {}
  }, 190);
}

function showRichNotifPopup(opts = {}) {
  const stack = ensurePopupStackEl();
  if (!stack) return;

  const meta = getNotifVisualMeta(opts);
  const badge = opts.badge || meta.badge;
  const tone = opts.tone || meta.tone;
  const durationMs = Number(opts.durationMs ?? meta.durationMs) || 5000;
  const title = formatNotifDisplayTitle(opts.title || '알림', badge);
  const body = String(opts.body || '');
  const rawTag = String(opts.tag || '');
  const isBriefingLike = /^d0-briefing-/i.test(rawTag) || /오늘\s*일정\s*브리핑/.test(String(opts.title || ''));
  const dedupSig = isBriefingLike
    ? `briefing|${getKstNowParts().ymd}`
    : `${rawTag || title}|${body}`;
  const nowMs = Date.now();
  const prevShownAt = recentPopupSigMap.get(dedupSig) || 0;
  if (nowMs - prevShownAt < 60 * 1000) return;
  recentPopupSigMap.set(dedupSig, nowMs);
  if (recentPopupSigMap.size > 40) {
    const firstKey = recentPopupSigMap.keys().next().value;
    if (firstKey !== undefined) recentPopupSigMap.delete(firstKey);
  }
  const notifId = String(opts.id || '');
  const scheduleId = String(opts.scheduleId || '');
  const urlStr = String(opts.url || '');
  const jumpAction = String(opts.jumpAction || '');
  const primaryLabel = String(opts.primaryLabel || (scheduleId ? '바로 보기' : (jumpAction ? '일정 보기' : '알림함')));
  const canMarkRead = Boolean(opts.canMarkRead && notifId && !state.impersonateEmail && state.authUser?.email);

  while (stack.children.length >= MAX_VISIBLE_POPUPS) {
    dismissPopupCard(stack.firstElementChild);
  }

  const card = document.createElement('div');
  card.className = `inapp-popup-card is-${tone}`;
  card.setAttribute('role', 'status');
  card.innerHTML = `
    <div class="inapp-popup-head">
      <div class="inapp-popup-head-left">
        <span class="notif-type-badge is-${esc(tone)}">${esc(badge)}</span>
        <span class="inapp-popup-title">${esc(title)}</span>
      </div>
      <button type="button" class="inapp-popup-close" data-popup-close="1" aria-label="팝업 닫기">×</button>
    </div>
    ${body ? `<div class="inapp-popup-body">${esc(body)}</div>` : ''}
    <div class="inapp-popup-actions">
      ${canMarkRead ? '<button type="button" class="inapp-popup-btn" data-popup-read="1">읽음</button>' : ''}
      <button type="button" class="inapp-popup-btn is-primary" data-popup-open="1">${esc(primaryLabel)}</button>
    </div>
  `;

  const scheduleAutoDismiss = (ms) => {
    if (card._closeTimer) clearTimeout(card._closeTimer);
    if (ms > 0) {
      card._closeTimer = setTimeout(() => dismissPopupCard(card), ms);
    }
  };

  card.addEventListener('mouseenter', () => {
    if (card._closeTimer) {
      clearTimeout(card._closeTimer);
      card._closeTimer = 0;
    }
  });
  card.addEventListener('mouseleave', () => {
    if (card.dataset.closing !== '1') {
      scheduleAutoDismiss(2600);
    }
  });

  card.addEventListener('click', async (e) => {
    if (e.target.closest('[data-popup-close]')) {
      dismissPopupCard(card);
      return;
    }
    if (e.target.closest('[data-popup-read]')) {
      dismissPopupCard(card);
      if (canMarkRead) {
        markNotificationsReadServer(state.authUser.email, [notifId]);
      }
      return;
    }
    if (e.target.closest('[data-popup-open]')) {
      dismissPopupCard(card);
      if (canMarkRead) {
        markNotificationsReadServer(state.authUser.email, [notifId]);
      }
      if (scheduleId) {
        await openScheduleByIdSafe(scheduleId);
        return;
      }
      if (jumpAction) {
        executeNotifSummaryJump(jumpAction);
        return;
      }
      if (urlStr && urlStr.includes('tab=')) {
        const m = urlStr.match(/tab=([a-z]+)/i);
        if (m) {
          applyLandingTab(m[1]);
          renderAppShell();
          renderActiveTab();
          return;
        }
      }
      openNotifCenter();
    }
  });

  stack.appendChild(card);
  scheduleAutoDismiss(durationMs);
}

// =========================================================
// 서버 읽음 / 삭제 동기화 (worker-v47 호환)
// =========================================================
async function markNotificationsReadServer(email, notifIds) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const ids = Array.from(new Set((notifIds || []).map((x) => String(x || '').trim()).filter(Boolean)));
  if (!cleanEmail || ids.length === 0) return true;

  const idSet = new Set(ids);
  state.notifications = (state.notifications || []).map((n) => (idSet.has(n.id) ? { ...n, read: true } : n));
  updateNotifBadgeUI();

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

  try {
    const docId = safeNotifDocId(cleanEmail);
    const nextItems = (state.notifications || []).slice(0, 30);
    await withTimeout(
      setDoc(
        doc(db, 'user_notifications', docId),
        { items: nextItems, updatedAtMs: Date.now(), schemaVersion: 2 },
        { merge: true }
      ),
      4500
    );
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
  for (const pending of qaPushPendingMap.values()) {
    if (pending?.timer) clearTimeout(pending.timer);
  }
  qaPushPendingMap.clear();
  if (dailyBriefingTimerId) {
    clearInterval(dailyBriefingTimerId);
    dailyBriefingTimerId = 0;
  }
  if (dailyBriefingFallbackTimer) {
    clearTimeout(dailyBriefingFallbackTimer);
    dailyBriefingFallbackTimer = 0;
  }
  notifInitialSnapshotDone = false;
  notifServerSynced = false;
  notifLiveReady = false;
  knownNotifIds = new Set();
  recentPopupSigMap.clear();
  activeNotifDocEmail = '';
  urgentIntroShownEmail = '';
  state.notifications = [];
  state.releaseNotes = [];
  syncNotifDockLayout();
}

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
    if (!$('releaseNotesModal')?.classList.contains('hidden')) renderReleaseNotesModal();
  } catch (_) {}
}

export function syncNotificationListenerForEffectiveUser() {
  const eff = getEffectiveUser();
  const targetEmail = eff && eff.role !== 'admin' && eff.email ? eff.email.toLowerCase() : '';
  if (targetEmail === activeNotifDocEmail && (state.notifUnsub || !targetEmail)) {
    updateNotifBadgeUI();
    if (notifServerSynced) maybeTriggerDaily10AmBriefing();
    return;
  }
  if (state.notifUnsub) {
    try { state.notifUnsub(); } catch (_) {}
    state.notifUnsub = null;
  }
  activeNotifDocEmail = targetEmail;
  state.notifications = [];
  notifInitialSnapshotDone = false;
  notifServerSynced = false;
  notifLiveReady = false;
  if (dailyBriefingFallbackTimer) {
    clearTimeout(dailyBriefingFallbackTimer);
    dailyBriefingFallbackTimer = 0;
  }
  knownNotifIds = new Set();
  notifBannerDismissedSig = '';
  updateNotifBadgeUI();

  if (!targetEmail) return;
  const docId = safeNotifDocId(targetEmail);
  const notifDocRef = doc(db, 'user_notifications', docId);
  state.notifUnsub = onSnapshot(notifDocRef, (snap) => {
    const cutoffMs = Date.now() - 30 * 86400 * 1000;
    const rawItems = snap.exists() && Array.isArray(snap.data()?.items) ? snap.data().items : [];
    const sortedItems = rawItems
      .filter((it) => it && it.id && (!it.createdAtMs || Number(it.createdAtMs) >= cutoffMs))
      .sort((a, b) => Number(b.createdAtMs || 0) - Number(a.createdAtMs || 0));

    // 동일 날짜 중복 10:00 브리핑 태그(d0-briefing-YYYY-MM-DD) 1건으로 자동 정리
    const seenBriefingTags = new Set();
    const nextList = [];
    for (const it of sortedItems) {
      const tag = String(it.tag || '');
      if (/^d0-briefing-\d{4}-\d{2}-\d{2}$/.test(tag)) {
        if (seenBriefingTags.has(tag)) continue;
        seenBriefingTags.add(tag);
      }
      nextList.push(it);
      if (nextList.length >= 30) break;
    }

    const fromCache = Boolean(snap.metadata?.fromCache);
    const wasLiveReady = notifLiveReady;
    if (!fromCache) {
      notifServerSynced = true;
      if (dailyBriefingFallbackTimer) {
        clearTimeout(dailyBriefingFallbackTimer);
        dailyBriefingFallbackTimer = 0;
      }
    } else if (!notifServerSynced && !dailyBriefingFallbackTimer) {
      dailyBriefingFallbackTimer = setTimeout(() => {
        dailyBriefingFallbackTimer = 0;
        notifServerSynced = true;
        notifLiveReady = true;
        maybeTriggerDaily10AmBriefing();
      }, 2200);
    }

    const nowMs = Date.now();
    const todayKstYmd = getKstNowParts().ymd;
    const todayBriefingKey = `${DAILY_BRIEFING_STORAGE_PREFIX}${docId}_${todayKstYmd}`;
    const tomorrowBriefingKey = `${EVENING_BRIEFING_STORAGE_PREFIX}${docId}_${todayKstYmd}`;
    const unassignedBriefingKey = `${UNASSIGNED_BRIEFING_STORAGE_PREFIX}${docId}_${todayKstYmd}`;
    const shownPopupIds = loadPopupShownIdSet(docId);

    // [v80] 1) 최초 서버 동기화 시점: 최근 24시간 내 미노출 긴급 알림(충돌·취소·긴급 D-2)만 1회 표시
    if (!wasLiveReady && notifServerSynced && !state.impersonateEmail) {
      if (urgentIntroShownEmail !== targetEmail) {
        urgentIntroShownEmail = targetEmail;
        const recent24hCutoff = nowMs - 24 * 60 * 60 * 1000;
        const urgentUnread = nextList.filter(
          (n) =>
            !n.read &&
            !shownPopupIds.has(n.id) &&
            !isCreativeAppNotif(n) &&
            getNotifVisualMeta(n).urgent &&
            (!n.createdAtMs || Number(n.createdAtMs) >= recent24hCutoff)
        );
        if (urgentUnread.length > 0) {
          const top = urgentUnread[0];
          const topMeta = getNotifVisualMeta(top);
          const extra = urgentUnread.length > 1 ? ` 외 중요 알림 ${urgentUnread.length - 1}건` : '';
          showRichNotifPopup({
            id: urgentUnread.length === 1 ? top.id : '',
            badge: urgentUnread.length === 1 ? topMeta.badge : '중요',
            tone: topMeta.tone,
            title: urgentUnread.length === 1 ? (top.title || '중요 알림') : `미확인 중요 알림 ${urgentUnread.length}건`,
            body: `${top.title ? `[${top.title}] ` : ''}${top.body || ''}${extra}`,
            scheduleId: urgentUnread.length === 1 ? (top.scheduleId || '') : '',
            url: urgentUnread.length === 1 ? (top.url || '') : '',
            primaryLabel: urgentUnread.length === 1 && top.scheduleId ? '바로 보기' : '알림함 보기',
            canMarkRead: urgentUnread.length === 1,
            durationMs: 8500,
          });
          markPopupIdsShown(docId, urgentUnread.map((x) => x.id));
        }
      }
    } else if (wasLiveReady && !state.impersonateEmail) {
      // [v80] 2) 실시간 접속 중 신규 도착 알림만 팝업 (최근 10분 이내 · 미노출 · 매니 앱 알림)
      const liveFreshCutoff = nowMs - 10 * 60 * 1000;
      const freshUnread = nextList.filter(
        (n) =>
          !n.read &&
          !knownNotifIds.has(n.id) &&
          !shownPopupIds.has(n.id) &&
          !isCreativeAppNotif(n) &&
          (!n.createdAtMs || Number(n.createdAtMs) >= liveFreshCutoff)
      );
      if (freshUnread.length > 0) {
        const filteredFresh = [];
        for (const item of freshUnread) {
          const tag = String(item.tag || '');
          const ttl = String(item.title || '');
          const isTodayServerBriefing =
            msToKstYmd(item.createdAtMs) === todayKstYmd &&
            (/^d0-briefing-/.test(tag) || /오늘\s*일정\s*브리핑/.test(ttl));
          const isTomorrowServerBriefing =
            msToKstYmd(item.createdAtMs) === todayKstYmd &&
            (/^d1-briefing-/.test(tag) || /내일\s*일정\s*브리핑/.test(ttl));
          const isUnassignedServerBriefing =
            msToKstYmd(item.createdAtMs) === todayKstYmd &&
            (/^unassigned-/.test(tag) || /미배정/.test(ttl));

          if (isTodayServerBriefing) {
            let shown = false;
            try { shown = localStorage.getItem(todayBriefingKey) === '1'; } catch (_) {}
            if (shown) continue;
            try { localStorage.setItem(todayBriefingKey, '1'); } catch (_) {}
          } else if (isTomorrowServerBriefing) {
            let shown = false;
            try { shown = localStorage.getItem(tomorrowBriefingKey) === '1'; } catch (_) {}
            if (shown) continue;
            try { localStorage.setItem(tomorrowBriefingKey, '1'); } catch (_) {}
          } else if (isUnassignedServerBriefing) {
            let shown = false;
            try { shown = localStorage.getItem(unassignedBriefingKey) === '1'; } catch (_) {}
            if (shown) continue;
            try { localStorage.setItem(unassignedBriefingKey, '1'); } catch (_) {}
          }
          filteredFresh.push(item);
        }
        const toShow = filteredFresh.slice(0, 2);
        toShow.forEach((item, idx) => {
          const extra = idx === 0 && filteredFresh.length > 2 ? ` (외 ${filteredFresh.length - 2}건)` : '';
          showRichNotifPopup({
            ...item,
            body: `${item.body || ''}${extra}`,
            canMarkRead: true,
          });
        });
        if (filteredFresh.length > 0) {
          markPopupIdsShown(docId, filteredFresh.map((x) => x.id));
        }
      }
    }

    knownNotifIds = new Set(nextList.map((n) => n.id));
    notifInitialSnapshotDone = true;
    if (notifServerSynced) {
      notifLiveReady = true;
    }
    state.notifications = nextList;
    updateNotifBadgeUI();
    if (notifServerSynced) {
      maybeTriggerDaily10AmBriefing();
    }
  }, () => {});
}

export function startV42Listeners(user) {
  stopV42Listeners();
  if (!dailyBriefingTimerId) {
    dailyBriefingTimerId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        maybeTriggerDaily10AmBriefing();
      }
    }, 60 * 1000);
  }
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
      state.activeTab = 'schedules';
      state.viewMode = 'list';
      state.listBaseDate = todayStr;
      state.filters.unassignedOnly = false;
      state.filters.conflictOnly = false;
      ensureSchedulesCoverDate(todayStr);
    } else if (user.role === 'admin') {
      state.activeTab = 'schedules';
    } else {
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
    if (tabParam === 'annual' && user.role !== 'admin') return;
    state.activeTab = tabParam;
  }
}

function executeNotifSummaryJump(action) {
  const user = getEffectiveUser();
  if (!user) return;
  const todayStr = getTodayKstStr();
  const [y, m] = todayStr.split('-').map(Number);

  // 모바일/좁은 화면 모달이 열려 있으면 닫기 (데스크톱 사이드바는 그대로 유지)
  if (!$('notifModal')?.classList.contains('hidden')) {
    closeModal('notifModal');
  }

  if (action === 'today-mine') {
    applyLandingTab('myschedules');
    renderAppShell();
    renderActiveTab();
    scrollMainToTop('smooth');
    return;
  }

  if (action === 'week-mine') {
    const weekDates = getWeekDates(todayStr);
    state.activeTab = 'schedules';
    state.viewMode = 'week';
    state.year = y;
    state.month = m;
    state.weekBaseDate = todayStr;
    state.filters.myOnly = user.role !== 'viewer';
    state.filters.unassignedOnly = false;
    state.filters.conflictOnly = false;
    ensureSchedulesCoverRange(weekDates[0], weekDates[6]);
    saveUserChipFilters();
    renderAppShell();
    renderActiveTab();
    scrollMainToTop('smooth');
    return;
  }

  if (action === 'unassigned') {
    const teamKey = user.team && user.team !== 'none' ? String(user.team).toLowerCase() : '';
    const hasOwnDept = Boolean(teamKey && DEPT_TASKS.some((d) => d.key === teamKey));
    state.year = y;
    state.month = m;
    if (user.role !== 'subadmin' && hasOwnDept && user.canAssign && !isDesignerStaff(user)) {
      // [v74] 부서 팀장은 알림함 미배정 건수와 100% 일치하는 '빠른 배정 > 본인 부서 > 미완료'로 바로 이동
      state.activeTab = 'quickassign';
      state.quickAssignDept = teamKey;
      state.quickAssignFilter = 'pending';
      ensureSchedulesCoverDate(todayStr);
      renderAppShell();
      renderActiveTab();
      scrollMainToTop('smooth');
      return;
    }
    state.activeTab = 'schedules';
    state.viewMode = 'list';
    state.listBaseDate = todayStr;
    state.filters.myOnly = false;
    state.filters.unassignedOnly = true;
    state.filters.conflictOnly = false;
    ensureSchedulesCoverDate(todayStr);
    saveUserChipFilters();
    renderAppShell();
    renderActiveTab();
    scrollMainToTop('smooth');
    return;
  }

  if (action === 'conflict') {
    state.activeTab = 'schedules';
    state.viewMode = 'list';
    state.year = y;
    state.month = m;
    state.listBaseDate = todayStr;
    state.filters.myOnly = false;
    state.filters.unassignedOnly = false;
    state.filters.conflictOnly = true;
    ensureSchedulesCoverDate(todayStr);
    saveUserChipFilters();
    renderAppShell();
    renderActiveTab();
    scrollMainToTop('smooth');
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
  if (pendingLandingScheduleId && state.staffLoaded) {
    const targetId = pendingLandingScheduleId;
    pendingLandingScheduleId = '';
    openScheduleByIdSafe(targetId);
  }
  if (state.staffLoaded && state.schedules.length > 0) {
    maybeTriggerDaily10AmBriefing();
    renderNotifSurfaces();
  }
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

// =========================================================
// [v56] 업무 브리핑 데이터 계산 (오늘 내 일정 / 이번주 내 일정 / 미배정 / 충돌)
// =========================================================
function getWorkBriefingData(user) {
  const todayYmd = getTodayKstStr();
  const weekDates = getWeekDates(todayYmd);
  const weekStart = weekDates[0];
  const weekEnd = weekDates[6];
  const visible = getVisibleSchedules().filter((s) => s && !isCancelledSchedule(s));

  const sortByTime = (a, b) => {
    if (a.date !== b.date) return String(a.date || '').localeCompare(String(b.date || ''));
    const aAll = isAllDaySchedule(a);
    const bAll = isAllDaySchedule(b);
    if (aAll !== bAll) return aAll ? -1 : 1;
    return String(a.startTime || '').localeCompare(String(b.startTime || ''));
  };

  const todayMine = visible
    .filter((s) => s.date === todayYmd && isMySchedule(s, user))
    .sort(sortByTime);

  const weekMine = visible
    .filter((s) => s.date && s.date >= weekStart && s.date <= weekEnd && isMySchedule(s, user))
    .sort(sortByTime);

  const isLeadOrSub = user.role === 'lead' || user.role === 'manager' || user.role === 'subadmin';
  const isDesignerOnlyLead = isDesignerStaff(user) && user.role !== 'subadmin' && !user.canAssignAllDepts;
  const showUnassignedLink = isLeadOrSub && !isDesignerOnlyLead;
  let unassignedCount = 0;
  let conflictCount = 0;

  if (isLeadOrSub) {
    const teamKey = user.team && user.team !== 'none' ? String(user.team).toLowerCase() : '';
    const currentYm = todayYmd.slice(0, 7);
    // [v74] 당월(1개월) 기준 + 오늘 이전 지난 날짜 제외 (빠른 배정·스케줄 펄스 바와 100% 일치)
    const monthlyUpcoming = visible.filter(
      (s) => s.date && s.date.startsWith(currentYm) && s.date >= todayYmd
    );

    if (showUnassignedLink) {
      unassignedCount = monthlyUpcoming.filter((s) => isScheduleUnassignedForUser(s, user)).length;
    }

    const confMap = computeConflicts(monthlyUpcoming);
    conflictCount = confMap.size;
  }

  return { todayYmd, weekStart, weekEnd, todayMine, weekMine, isLeadOrSub, showUnassignedLink, unassignedCount, conflictCount };
}

function maybeTriggerDaily10AmBriefing() {
  const user = getEffectiveUser();
  if (!user || user.role === 'admin' || state.impersonateEmail) return;
  if (!state.staffLoaded || state.schedules.length === 0) return;
  if (!notifInitialSnapshotDone || !notifServerSynced) return;

  const kst = getKstNowParts();
  const kstMinOfDay = kst.hour * 60 + kst.minute;
  const eveningStartMin = EVENING_BRIEFING_HOUR_KST * 60 + EVENING_BRIEFING_MIN_KST; // 18:30
  const docId = safeNotifDocId(user.email);

  // 1) 매일 18:30 이후: 내일 일정 브리핑 (종일 시작시간 제외 · 차량번호 제외)
  if (kstMinOfDay >= eveningStartMin) {
    const tomorrowKey = `${EVENING_BRIEFING_STORAGE_PREFIX}${docId}_${kst.ymd}`;
    let alreadyTomorrow = false;
    try { alreadyTomorrow = localStorage.getItem(tomorrowKey) === '1'; } catch (_) {}
    if (!alreadyTomorrow) {
      const hasServerTomorrow = (state.notifications || []).some((n) => {
        const ymd = msToKstYmd(n.createdAtMs);
        const tag = String(n.tag || '');
        const ttl = String(n.title || '');
        return ymd === kst.ymd && (/^d1-briefing-/.test(tag) || /내일\s*일정\s*브리핑/.test(ttl));
      });
      if (hasServerTomorrow) {
        try { localStorage.setItem(tomorrowKey, '1'); } catch (_) {}
      } else {
        const tomorrowYmd = shiftDateStr(kst.ymd, 1);
        const tomorrowMine = getVisibleSchedules()
          .filter((s) => s && !isCancelledSchedule(s) && s.date === tomorrowYmd && isMySchedule(s, user))
          .sort((a, b) => {
            const aAll = isAllDaySchedule(a);
            const bAll = isAllDaySchedule(b);
            if (aAll !== bAll) return aAll ? -1 : 1;
            return String(a.startTime || '').localeCompare(String(b.startTime || ''));
          });
        if (tomorrowMine.length > 0) {
          try { localStorage.setItem(tomorrowKey, '1'); } catch (_) {}
          const dateShort = formatShortDateLabel(tomorrowYmd);
          const first = tomorrowMine[0];
          const label = formatNotificationScheduleLabel(first.artist, getDisplayTitle(first));
          const timePrefix = !isAllDaySchedule(first) && first.startTime ? `${first.startTime} ` : '';
          const extra = tomorrowMine.length > 1 ? ` 외 ${tomorrowMine.length - 1}건` : '';
          const bodyText = `내일 (${dateShort}) ${timePrefix}${label}${extra}이 예정되어 있습니다.`;
          showRichNotifPopup({
            badge: '18:30 브리핑',
            tone: 'brand',
            title: '내일 일정 브리핑',
            body: bodyText,
            tag: `d1-briefing-${tomorrowYmd}`,
            scheduleId: tomorrowMine.length === 1 ? (first.id || '') : '',
            jumpAction: 'today-mine',
            primaryLabel: tomorrowMine.length === 1 ? '일정 보기' : '내 일정 보기',
            canMarkRead: false,
            durationMs: 7500,
          });
        }
      }
    }
    return;
  }

  // 2) 10:00 ~ 18:29 구간: 평일 팀장·부관리자 미배정 브리핑 + 오늘 본인 일정 브리핑
  if (kst.hour < DAILY_BRIEFING_HOUR_KST) return;

  const { todayYmd, todayMine, showUnassignedLink, unassignedCount } = getWorkBriefingData(user);

  // 2-A) 평일(월~금) 10:00 이후 팀장·부관리자 미배정 1일 1회 브리핑
  if (kst.isWeekday && showUnassignedLink && unassignedCount > 0) {
    const unKey = `${UNASSIGNED_BRIEFING_STORAGE_PREFIX}${docId}_${kst.ymd}`;
    let alreadyUn = false;
    try { alreadyUn = localStorage.getItem(unKey) === '1'; } catch (_) {}
    if (!alreadyUn) {
      const hasServerUn = (state.notifications || []).some((n) => {
        const ymd = msToKstYmd(n.createdAtMs);
        const tag = String(n.tag || '');
        const ttl = String(n.title || '');
        return ymd === kst.ymd && (/^unassigned-/.test(tag) || /미배정/.test(ttl));
      });
      if (hasServerUn) {
        try { localStorage.setItem(unKey, '1'); } catch (_) {}
      } else {
        try { localStorage.setItem(unKey, '1'); } catch (_) {}
        showRichNotifPopup({
          badge: '미배정 브리핑',
          tone: 'warn',
          title: '이번 달 미배정 일정 안내',
          body: `오늘 이후 확인이 필요한 미배정 일정이 ${unassignedCount}건 있습니다.`,
          tag: `unassigned-${kst.ymd}`,
          jumpAction: 'unassigned',
          primaryLabel: '미배정 확인',
          canMarkRead: false,
          durationMs: 7500,
        });
      }
    }
  }

  // 2-B) 10:00 ~ 18:29 오늘 본인 일정 브리핑 (서버 브리핑 없을 시 1일 1회)
  const storageKey = `${DAILY_BRIEFING_STORAGE_PREFIX}${docId}_${kst.ymd}`;
  try {
    if (localStorage.getItem(storageKey) === '1') return;
  } catch (_) {}

  const hasServerTodayBriefing = (state.notifications || []).some((n) => {
    const ymd = msToKstYmd(n.createdAtMs);
    return ymd === kst.ymd && /오늘\s*일정\s*브리핑/.test(String(n.title || ''));
  });
  if (hasServerTodayBriefing) {
    try { localStorage.setItem(storageKey, '1'); } catch (_) {}
    return;
  }

  if (todayMine.length === 0) return;

  try { localStorage.setItem(storageKey, '1'); } catch (_) {}

  const dateShort = formatShortDateLabel(todayYmd);
  const first = todayMine[0];
  const label = formatNotificationScheduleLabel(first.artist, getDisplayTitle(first));
  const timePrefix = !isAllDaySchedule(first) && first.startTime ? `${first.startTime} ` : '';
  const extra = todayMine.length > 1 ? ` 외 ${todayMine.length - 1}건` : '';
  const bodyText = `오늘 (${dateShort}) ${timePrefix}${label}${extra}이 예정되어 있습니다.`;

  showRichNotifPopup({
    badge: '오늘 브리핑',
    tone: 'brand',
    title: '오늘 일정 브리핑',
    body: bodyText,
    tag: `d0-briefing-${todayYmd}`,
    scheduleId: todayMine.length === 1 ? (first.id || '') : '',
    jumpAction: 'today-mine',
    primaryLabel: todayMine.length === 1 ? '일정 보기' : '오늘 일정 보기',
    canMarkRead: false,
    durationMs: 7500,
  });
}

// =========================================================
// [v56] 데스크톱 우측 사이드바 레이아웃 동기화 & 배너/배지 연동
// =========================================================
export function syncNotifDockLayout(opts = {}) {
  const shouldRender = opts.render !== false;
  const workspace = $('appWorkspace');
  const dock = $('notifDock');
  const tabsBar = $('desktopTabsBar');
  const bellBtn = $('btnNotifications');
  const active = isDesktopDockActive();
  const prevActive = Boolean(workspace?.classList.contains('has-notif-dock'));

  workspace?.classList.toggle('has-notif-dock', active);
  tabsBar?.classList.toggle('has-notif-dock', active);
  document.body?.classList.toggle('has-notif-dock', active);
  dock?.classList.toggle('hidden', !active);
  bellBtn?.classList.toggle('is-dock-open', active);

  if (active) {
    if (!$('notifModal')?.classList.contains('hidden')) {
      closeModal('notifModal');
    }
    if (shouldRender) renderNotifSurface('dock');
  }
  renderInappNotifBanner();
  if (prevActive !== active && typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      if (typeof updateStickyOffsets === 'function') updateStickyOffsets();
    });
  }
}

function renderInappNotifBanner() {
  const banner = $('inappNotifBanner');
  const textEl = $('inappNotifBannerText');
  if (!banner || !textEl) return;
  const user = getEffectiveUser();
  // 모바일(<=960px)은 상단 종 아이콘 배지로 충분하므로 고정 배너 제거(화면 공간 확보), PC도 사이드바 열림 시 숨김
  if (!user || user.role === 'admin' || window.innerWidth <= 960 || isDesktopDockActive()) {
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
  const dockBadge = $('dockNotifUnreadCount');
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') {
    if (badge) badge.classList.add('hidden');
    if (dockBadge) dockBadge.classList.add('hidden');
    syncTopIconGroupVisibility();
    syncNotifDockLayout();
    return;
  }
  const unread = (state.notifications || []).filter((n) => !n.read).length;
  const badgeText = unread > 9 ? '9+' : String(unread);
  if (badge) {
    badge.textContent = badgeText;
    badge.classList.toggle('hidden', unread === 0);
  }
  $('btnNotifications')?.classList.toggle('has-unread', unread > 0);
  if (dockBadge) {
    dockBadge.textContent = unread > 99 ? '99+' : String(unread);
    dockBadge.classList.toggle('hidden', unread === 0);
  }
  syncTopIconGroupVisibility();
  syncNotifDockLayout({ render: false });
  renderNotifSurfaces();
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

  if (readIds.length === 0) return { ok: true, deleted: 0 };
  try {
    const docId = safeNotifDocId(cleanEmail);
    const nextItems = (state.notifications || []).slice(0, 30);
    await withTimeout(
      setDoc(
        doc(db, 'user_notifications', docId),
        { items: nextItems, updatedAtMs: Date.now(), schemaVersion: 2 },
        { merge: true }
      ),
      4500
    );
    return { ok: true, deleted: readIds.length };
  } catch (_) {
    state.notifications = prevNotifs;
    updateNotifBadgeUI();
    return { ok: false, deleted: 0 };
  }
}

function classifyNotifCategory(n) {
  const text = `${n?.title || ''} ${n?.body || ''} ${n?.tag || ''}`;
  if (/충돌|취소|삭제|중복/.test(text)) return 'conflict';
  if (/배정|변경|수정|일정|브리핑|미배정/.test(text)) return 'assign';
  return 'other';
}

// =========================================================
// [v56] 공용 알림 UI 렌더러 (데스크톱 우측 사이드바 + 모바일 바텀시트)
// =========================================================
function formatBriefingWeekDayTag(dateStr, todayYmd) {
  if (!dateStr) return '';
  if (dateStr === todayYmd) return '오늘';
  return formatShortDateLabel(dateStr);
}

function renderBriefingInto(cardEl, { isDock = true } = {}) {
  if (!cardEl) return;
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') {
    cardEl.classList.add('hidden');
    return;
  }

  const { todayYmd, todayMine, weekMine, isLeadOrSub, showUnassignedLink, unassignedCount, conflictCount } = getWorkBriefingData(user);
  const scope = notifBriefingScope === 'week' ? 'week' : 'today';
  const showList = isDock || mobileBriefingOpen;
  const activeItems = scope === 'week' ? weekMine : todayMine;

  // 팀장·부관리자 미배정/충돌은 헤더 우측 미니멀 상태 링크로 배치 (크리에이티브 디자이너 팀장은 미배정 노출 제외)
  let adminLinksHtml = '';
  if (isLeadOrSub) {
    const links = [];
    if (showUnassignedLink) {
      links.push(
        `<button type="button" class="briefing-admin-link ${unassignedCount > 0 ? 'is-warn' : ''}" data-notif-jump="unassigned" title="이번 달 오늘 이후 미배정 일정"><span class="briefing-admin-dot"></span>미배정 ${unassignedCount}건 ›</button>`
      );
    }
    if (conflictCount > 0) {
      links.push(
        `<button type="button" class="briefing-admin-link is-danger" data-notif-jump="conflict"><span class="briefing-admin-dot"></span>충돌 ${conflictCount}건 ›</button>`
      );
    }
    if (links.length > 0) {
      adminLinksHtml = `<div class="briefing-admin-links">${links.join('')}</div>`;
    }
  }

  let listHtml = '';
  if (showList) {
    if (activeItems.length > 0) {
      const rows = activeItems.map((it) => {
        const fullTimeStr = isAllDaySchedule(it) ? '종일' : (timeLabel(it) || '시간미정');
        const compactTimeStr = isAllDaySchedule(it)
          ? '종일'
          : (it.startTime && it.startTime !== '00:00' ? String(it.startTime).slice(0, 5) : '미정');
        const label = formatNotificationScheduleLabel(it.artist, getDisplayTitle(it));
        const isTodayItem = it.date === todayYmd;
        const isPastItem = Boolean(it.date && it.date < todayYmd);
        const rowStateCls = isTodayItem ? 'is-today-item' : isPastItem ? 'is-past-item' : '';
        const dayTag = scope === 'week'
          ? `<span class="briefing-inline-day ${isTodayItem ? 'is-today' : ''}">${esc(formatBriefingWeekDayTag(it.date, todayYmd))}</span>`
          : '';
        return `
          <button type="button" class="notif-summary-preview ${rowStateCls}" data-notif-preview-sch="${esc(it.id)}" title="${esc(`${fullTimeStr} · ${label}`)}">
            ${dayTag}
            <span class="notif-summary-preview-time ${isAllDaySchedule(it) ? 'is-allday' : ''}">${esc(compactTimeStr)}</span>
            <span class="notif-summary-preview-text">${esc(label)}</span>
          </button>
        `;
      }).join('');
      listHtml = `<div class="notif-summary-previews briefing-inline-list">${rows}</div>`;
    } else {
      const emptyLabel = scope === 'week' ? '이번 주 배정된 일정이 없습니다.' : '오늘 배정된 일정이 없습니다.';
      listHtml = `<div class="briefing-inline-empty">${emptyLabel}</div>`;
    }
  }

  const segHtml = `
    <div class="briefing-seg-group" role="tablist" aria-label="업무 브리핑 기간">
      <button type="button" class="briefing-seg-btn ${showList && scope === 'today' ? 'active' : ''}" data-briefing-scope="today" data-briefing-surface="${isDock ? 'dock' : 'modal'}">
        <span>오늘 내 일정</span><strong>${todayMine.length}건</strong>
      </button>
      <button type="button" class="briefing-seg-btn ${showList && scope === 'week' ? 'active' : ''}" data-briefing-scope="week" data-briefing-surface="${isDock ? 'dock' : 'modal'}">
        <span>이번주 내 일정</span><strong>${weekMine.length}건</strong>
      </button>
    </div>
  `;

  // 데스크톱: 헤더 -> 2등분 세그먼트 -> 인라인 일정 목록
  // 모바일(한손 조작): 펼친 일정 목록(위) -> 헤더 -> 2등분 세그먼트(맨 아래 엄지 영역)
  if (isDock) {
    cardEl.innerHTML = `
      <div class="notif-summary-row">
        <div class="notif-summary-title-wrap">
          <span class="notif-summary-title">업무 브리핑</span>
          <span class="notif-summary-date">${esc(formatShortDateLabel(todayYmd))}</span>
        </div>
        ${adminLinksHtml}
      </div>
      ${segHtml}
      ${listHtml}
    `;
  } else {
    cardEl.innerHTML = `
      ${listHtml ? `<div class="mobile-briefing-drawer"><div class="mobile-briefing-drawer-head"><span>${scope === 'week' ? '이번주 내 일정' : '오늘 내 일정'} (${activeItems.length}건)</span><button type="button" class="mobile-briefing-close" data-briefing-close="1" aria-label="브리핑 접기">접기 ▾</button></div>${listHtml}</div>` : ''}
      <div class="notif-summary-row">
        <div class="notif-summary-title-wrap">
          <span class="notif-summary-title">업무 브리핑</span>
          <span class="notif-summary-date">${esc(formatShortDateLabel(todayYmd))}</span>
        </div>
        ${adminLinksHtml}
      </div>
      ${segHtml}
    `;
  }
  cardEl.classList.remove('hidden');
}

function buildNotifListHtml(filtered, totalCount, isImp) {
  if (filtered.length === 0) {
    const emptyMsg = totalCount === 0
      ? '도착한 알림이 없습니다.'
      : '선택한 필터에 해당하는 알림이 없습니다.';
    return `<div class="grouped-empty-state">${emptyMsg}</div>`;
  }

  const todayYmd = getTodayKstStr();
  const yesterdayYmd = shiftDateStr(todayYmd, -1);
  const buckets = [
    { key: 'today', label: '오늘', list: [] },
    { key: 'yesterday', label: '어제', list: [] },
    { key: 'older', label: '이전', list: [] },
  ];
  for (const n of filtered) {
    const ymd = msToKstYmd(n.createdAtMs);
    if (ymd === todayYmd) buckets[0].list.push(n);
    else if (ymd === yesterdayYmd) buckets[1].list.push(n);
    else buckets[2].list.push(n);
  }

  const htmlParts = [];
  for (const bucket of buckets) {
    if (bucket.list.length === 0) continue;
    htmlParts.push(`<div class="notif-date-group-head">${bucket.label} (${bucket.list.length})</div>`);
    for (const n of bucket.list) {
      const meta = getNotifVisualMeta(n);
      const showQuickRead = !n.read && !isImp;
      htmlParts.push(`
        <div class="notif-item-row">
          <button type="button" class="notif-item ${n.read ? '' : 'is-unread'}" data-notif-open="${esc(n.id)}" data-notif-sch="${esc(n.scheduleId || '')}" data-notif-url="${esc(n.url || '')}">
            <div class="notif-item-head">
              <span class="notif-item-title-wrap">
                <span class="notif-type-badge is-${esc(meta.tone)}">${esc(meta.badge)}</span>
                <span class="notif-item-title-text">${esc(formatNotifDisplayTitle(n.title || '알림', meta.badge))}</span>
              </span>
              <span class="notif-item-time">${esc(formatShortTimestamp(n.createdAtMs))}</span>
            </div>
            <div class="notif-item-body">${esc(n.body || '')}</div>
          </button>
          ${showQuickRead ? `<button type="button" class="notif-read-check" data-notif-mark-read="${esc(n.id)}" aria-label="읽음 처리" title="읽음 처리">✓</button>` : ''}
        </div>
      `);
    }
  }
  return htmlParts.join('');
}

function renderNotifSurface(target) {
  const isDock = target === 'dock';
  const listEl = $(isDock ? 'dockNotifList' : 'notifList');
  const summaryEl = $(isDock ? 'dockNotifSummaryCard' : 'notifSummaryCard');
  const filterBarEl = $(isDock ? 'dockNotifFilterBar' : 'notifFilterBar');
  const markAllBtn = $(isDock ? 'btnDockMarkAllNotifRead' : 'btnMarkAllNotifRead');
  const clearReadBtn = $(isDock ? 'btnDockClearReadNotifs' : 'btnClearReadNotifs');
  if (!listEl) return;

  renderBriefingInto(summaryEl, { isDock });

  const items = state.notifications || [];
  const isImp = Boolean(state.impersonateEmail);
  const unreadItems = items.filter((n) => !n.read);
  const assignItems = items.filter((n) => classifyNotifCategory(n) === 'assign');
  const conflictItems = items.filter((n) => classifyNotifCategory(n) === 'conflict');

  const hasUnread = unreadItems.length > 0;
  const hasRead = items.some((n) => n.read);
  markAllBtn?.classList.toggle('hidden', isImp || !hasUnread);
  clearReadBtn?.classList.toggle('hidden', isImp || !hasRead);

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
  filterBarEl?.querySelectorAll('[data-notif-filter]').forEach((btn) => {
    const key = btn.dataset.notifFilter || 'all';
    btn.classList.toggle('active', key === notifFilterMode);
    btn.textContent = `${labels[key] || key} ${counts[key] ?? 0}`;
  });

  let filtered = items;
  if (notifFilterMode === 'unread') filtered = unreadItems;
  else if (notifFilterMode === 'assign') filtered = assignItems;
  else if (notifFilterMode === 'conflict') filtered = conflictItems;

  listEl.innerHTML = buildNotifListHtml(filtered, items.length, isImp);
}

function renderNotifSurfaces() {
  if (isDesktopDockActive()) {
    renderNotifSurface('dock');
  }
  if (!$('notifModal')?.classList.contains('hidden')) {
    renderNotifSurface('modal');
  }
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

// =========================================================
// 알림 발송 로직 (인앱 전용 Worker /push)
// =========================================================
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

// [v62] 무료 서버 최적화: 1회 일정 저장 시 여러 알림 그룹을 단 1회 HTTP 요청(/push 배치)으로 통합 전송
async function sendWorkerPushBatch(jobList) {
  const normalized = (jobList || [])
    .map((j) => {
      const cleanEmails = Array.from(new Set((j?.emails || []).map((e) => String(e || '').trim().toLowerCase()).filter(Boolean)));
      if (cleanEmails.length === 0) return null;
      return {
        emails: cleanEmails,
        title: j.title || 'MPMG 스케줄',
        body: j.body || '',
        url: j.url || './',
        tag: j.tag || 'mpmg-schedule',
        scheduleId: j.scheduleId || '',
        saveInApp: true,
      };
    })
    .filter(Boolean);

  if (normalized.length === 0) return;
  if (normalized.length === 1) {
    await sendWorkerPush(normalized[0]);
    return;
  }
  try {
    const res = await fetch(`${MNG_TRANSIT_PROXY_URL}/push`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ jobs: normalized }),
    });
    if (res.ok) return;
  } catch (_) {}
  await Promise.all(normalized.map((j) => sendWorkerPush(j)));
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
      if (isDesignerStaff(s) && !s.canAssignAllDepts) return false;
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
        otherText: td.none ? '' : String(td.otherText || '').trim(),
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

function buildScheduleDiffPhrase(prev, next) {
  if (!prev || !next) return '';
  const diffs = [];
  if (String(prev.date || '') !== String(next.date || '')) {
    diffs.push(`날짜 ${formatShortDateLabel(prev.date)}→${formatShortDateLabel(next.date)}`);
  }
  const prevTime = isAllDaySchedule(prev) ? '종일' : (timeLabel(prev) || '미정');
  const nextTime = isAllDaySchedule(next) ? '종일' : (timeLabel(next) || '미정');
  if (prevTime !== nextTime) {
    diffs.push(`시간 ${prevTime}→${nextTime}`);
  }
  const prevLoc = String(prev.location || '').trim();
  const nextLoc = String(next.location || '').trim();
  if (prevLoc !== nextLoc) {
    diffs.push(`장소 ${prevLoc || '미정'}→${nextLoc || '미정'}`);
  }
  if (String(prev.artist || '') !== String(next.artist || '') || String(prev.title || '').trim() !== String(next.title || '').trim()) {
    diffs.push('일정명 변경');
  }
  if (diffs.length === 0 && hasAssignmentStructChange(prev, next)) {
    diffs.push('담당자·배차 변경');
  }
  return diffs.join(', ');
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

function getMemberTaskAssignments(item, memberName) {
  const tasks = [];
  const vehicles = [];
  const target = String(memberName || '').trim();
  if (!item || !target) return { tasks, vehicles };

  if (item.assignments && typeof item.assignments === 'object') {
    for (const dept of DEPT_TASKS) {
      const dData = item.assignments[dept.key];
      if (!dData || typeof dData !== 'object') continue;
      for (const t of dept.tasks) {
        const td = dData[t.key];
        if (!td || td.none || !Array.isArray(td.members)) continue;
        if (!td.members.some((m) => String(m || '').trim() === target)) continue;
        const label = `${dept.label} ${t.label}`;
        if (!tasks.includes(label)) tasks.push(label);
        if (td.vehicle && !vehicles.includes(td.vehicle)) vehicles.push(td.vehicle);
      }
    }
  }
  if (tasks.length === 0 && Array.isArray(item.managers) && item.managers.some((m) => String(m || '').trim() === target)) {
    tasks.push('일정 담당');
  }
  return { tasks, vehicles };
}

function hasDeptAssignmentChange(prev, next, deptKey) {
  const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
  if (!deptDef) return false;
  for (const t of deptDef.tasks) {
    const pTd = prev?.assignments?.[deptKey]?.[t.key];
    const nTd = next?.assignments?.[deptKey]?.[t.key];
    const pNone = Boolean(pTd?.none);
    const nNone = Boolean(nTd?.none);
    const pMembers = pNone || !Array.isArray(pTd?.members) ? [] : pTd.members;
    const nMembers = nNone || !Array.isArray(nTd?.members) ? [] : nTd.members;
    const pVeh = pNone ? '' : String(pTd?.vehicle || '');
    const nVeh = nNone ? '' : String(nTd?.vehicle || '');
    const pOther = pNone ? '' : String(pTd?.otherText || '').trim();
    const nOther = nNone ? '' : String(nTd?.otherText || '').trim();
    if (pNone !== nNone || pVeh !== nVeh || pOther !== nOther || !sameStringSet(pMembers, nMembers)) {
      return true;
    }
  }
  return false;
}

// [v78] 실제 인원·차량 배정 변경 여부만 판별 (빈 업무를 '없음'으로만 변경한 경우 타 부서 팀장 알림 제외)
function hasDeptRealAssignmentChange(prev, next, deptKey) {
  const deptDef = DEPT_TASKS.find((d) => d.key === deptKey);
  if (!deptDef) return false;
  for (const t of deptDef.tasks) {
    const pTd = prev?.assignments?.[deptKey]?.[t.key];
    const nTd = next?.assignments?.[deptKey]?.[t.key];
    const pNone = Boolean(pTd?.none);
    const nNone = Boolean(nTd?.none);
    const pMembers = pNone || !Array.isArray(pTd?.members) ? [] : pTd.members;
    const nMembers = nNone || !Array.isArray(nTd?.members) ? [] : nTd.members;
    const pVeh = pNone ? '' : String(pTd?.vehicle || '');
    const nVeh = nNone ? '' : String(nTd?.vehicle || '');
    const pOther = pNone ? '' : String(pTd?.otherText || '').trim();
    const nOther = nNone ? '' : String(nTd?.otherText || '').trim();
    if (pVeh !== nVeh || pOther !== nOther || !sameStringSet(pMembers, nMembers)) {
      return true;
    }
  }
  return false;
}

function formatSinglePersonSnippet(item, taskLabels, vehicles) {
  const parts = [];
  if (!isAllDaySchedule(item) && item.startTime) {
    parts.push(timeLabel(item) || item.startTime);
  }
  if (taskLabels.length > 0) parts.push(taskLabels.join(', '));
  if (vehicles.length > 0) parts.push(vehicles.join(', '));
  const loc = String(item.location || '').trim();
  if (loc) parts.push(loc);
  return parts.length > 0 ? ` · ${parts.join(' / ')}` : '';
}

export function notifyScheduleChange({ mode, prev, next, actor }) {
  const actorEmail = String(actor?.email || '').toLowerCase();
  const pendingJobs = [];
  const actorName = String(actor?.name || '').trim();
  const targetItem = next || prev;
  if (!targetItem || targetItem.visibility === 'private') return;

  const coreChanged = mode === 'update' && prev && next ? hasCoreScheduleFieldChange(prev, next) : false;
  const assignChanged = mode === 'update' && prev && next ? hasAssignmentStructChange(prev, next) : false;
  if (mode === 'update' && prev && next && !coreChanged && !assignChanged) return;

  const titleText = formatNotificationScheduleLabel(targetItem.artist, getDisplayTitle(targetItem));
  const dateShort = formatShortDateLabel(targetItem.date);
  const schUrl = `./?openSchedule=${encodeURIComponent(targetItem.id)}`;
  const diffDays = getDdayDiff(targetItem.date);
  const isUrgentD2 = diffDays !== null && diffDays >= 0 && diffDays <= 2;
  const byActor = (verb) => (actorName ? ` · ${actorName} ${verb}` : '');

  const prevAllMgrs = getAllAssignedMemberNames(prev);
  const nextAllMgrs = getAllAssignedMemberNames(next);
  const prevMgrs = new Set(prevAllMgrs);
  const nextMgrs = new Set(nextAllMgrs);
  const addedMgrs = Array.from(nextMgrs).filter((m) => !prevMgrs.has(m));
  const removedMgrs = Array.from(prevMgrs).filter((m) => !nextMgrs.has(m));
  const allInvolvedNames = new Set([...prevMgrs, ...nextMgrs]);

  // [v64] 직급(LEADER/부관리자/팀원/열람자) 구분 없이 실제 업무에 배정된 모든 비관리자 직원에게 알림 전달
  const getAssignedRecipientStaff = (namesSet) =>
    state.staffList.filter(
      (s) =>
        s &&
        s.active !== false &&
        s.role !== 'admin' &&
        s.email &&
        s.email.toLowerCase() !== actorEmail &&
        namesSet.has(s.name)
    );

  if (mode === 'delete' || (next && isCancelledSchedule(next) && !isCancelledSchedule(prev))) {
    const cancelBody = `${dateShort} ${titleText} 일정이 취소되었습니다.${byActor('처리')}`;
    const affectedEmails = getAssignedRecipientStaff(prevMgrs).map((s) => s.email.toLowerCase());
    const affectedSet = new Set(affectedEmails);
    if (affectedEmails.length > 0) {
      pendingJobs.push({
        emails: affectedEmails,
        title: '일정 취소 안내',
        body: cancelBody,
        url: './',
        tag: `cancel-mv-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
    const subEmails = getSubadminEmails(actorEmail).filter((em) => !affectedSet.has(em));
    if (subEmails.length > 0) {
      pendingJobs.push({
        emails: subEmails,
        title: '일정 취소 알림',
        body: cancelBody,
        url: './',
        tag: `cancel-sub-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
    if (!isInfoOnly(prev || targetItem)) {
      const prevAssignedTeams = DEPT_TASKS.filter((d) => getDeptMemberNames(prev || targetItem, d.key).length > 0).map((d) => d.key);
      const leaderCancelEmails = getLeaderEmails(prevAssignedTeams.length > 0 ? prevAssignedTeams : null, actorEmail)
        .filter((em) => !affectedSet.has(em));
      if (leaderCancelEmails.length > 0) {
        pendingJobs.push({
          emails: leaderCancelEmails,
          title: '일정 취소 알림',
          body: cancelBody,
          url: './',
          tag: `cancel-lead-${targetItem.id}`,
          scheduleId: targetItem.id,
        });
      }
    }
    sendWorkerPushBatch(pendingJobs);
    return;
  }

  // [v64] 소통뿐 아니라 각 팀의 모든 세부 업무(현장·추가지원·스타일링·촬영·사진 등)를 직원별로 정밀 비교해 누락 없이 개인화 알림 발송
  const personallyNotifiedEmails = new Set();
  const involvedStaff = getAssignedRecipientStaff(allInvolvedNames);
  const coreDiffPhrase = coreChanged ? buildScheduleDiffPhrase(prev, next) : '';

  for (const staff of involvedStaff) {
    const email = staff.email.toLowerCase();
    const prevDetail = getMemberTaskAssignments(prev, staff.name);
    const nextDetail = getMemberTaskAssignments(next, staff.name);
    const hadBefore = prevDetail.tasks.length > 0;
    const hasNow = nextDetail.tasks.length > 0;

    if (!hadBefore && hasNow) {
      const snippet = formatSinglePersonSnippet(targetItem, nextDetail.tasks, nextDetail.vehicles);
      pendingJobs.push({
        emails: [email],
        title: '새 일정 배정',
        body: `${dateShort} ${titleText}${snippet}${byActor('배정')}`,
        url: schUrl,
        tag: `assign-add-${targetItem.id}-${safeNotifDocId(email)}`,
        scheduleId: targetItem.id,
      });
      personallyNotifiedEmails.add(email);
    } else if (hadBefore && !hasNow) {
      pendingJobs.push({
        emails: [email],
        title: '일정 배정 해제',
        body: `${dateShort} ${titleText} 일정 배정이 해제되었습니다.${byActor('변경')}`,
        url: './',
        tag: `assign-rem-${targetItem.id}-${safeNotifDocId(email)}`,
        scheduleId: targetItem.id,
      });
      personallyNotifiedEmails.add(email);
    } else if (hadBefore && hasNow && mode === 'update') {
      const addedTasks = nextDetail.tasks.filter((t) => !prevDetail.tasks.includes(t));
      const removedTasks = prevDetail.tasks.filter((t) => !nextDetail.tasks.includes(t));
      const vehicleChanged = !sameStringSet(prevDetail.vehicles, nextDetail.vehicles);
      const personalTaskChanged = addedTasks.length > 0 || removedTasks.length > 0 || vehicleChanged;

      if (addedTasks.length > 0) {
        const vehText = nextDetail.vehicles.length > 0 ? ` / ${nextDetail.vehicles.join(', ')}` : '';
        const coreSuffix = coreDiffPhrase ? ` · ${coreDiffPhrase}` : '';
        pendingJobs.push({
          emails: [email],
          title: '세부 업무 추가 배정',
          body: `${dateShort} ${titleText} · ${addedTasks.join(', ')} 추가 배정${vehText}${coreSuffix}${byActor('배정')}`,
          url: schUrl,
          tag: `assign-sub-${targetItem.id}-${safeNotifDocId(email)}`,
          scheduleId: targetItem.id,
        });
        personallyNotifiedEmails.add(email);
      } else if (personalTaskChanged) {
        const parts = [];
        if (removedTasks.length > 0) parts.push(`${removedTasks.join(', ')} 해제`);
        if (vehicleChanged) {
          parts.push(nextDetail.vehicles.length > 0 ? `차량 ${nextDetail.vehicles.join(', ')}` : '차량 배정 해제');
        }
        if (coreDiffPhrase) parts.push(coreDiffPhrase);
        pendingJobs.push({
          emails: [email],
          title: '배정 업무 변경',
          body: `${dateShort} ${titleText} · ${parts.join(' / ')} (현재: ${nextDetail.tasks.join(', ')})${byActor('수정')}`,
          url: schUrl,
          tag: `assign-chg-${targetItem.id}-${safeNotifDocId(email)}`,
          scheduleId: targetItem.id,
        });
        personallyNotifiedEmails.add(email);
      } else if (coreChanged) {
        const bodyStr = coreDiffPhrase
          ? `${dateShort} ${titleText} · ${coreDiffPhrase}${byActor('수정')}`
          : `${dateShort} ${titleText} 일정이 수정되었습니다.${byActor('수정')}`;
        pendingJobs.push({
          emails: [email],
          title: '배정 일정 변경',
          body: bodyStr,
          url: schUrl,
          tag: `assign-upd-${targetItem.id}-${safeNotifDocId(email)}`,
          scheduleId: targetItem.id,
        });
        personallyNotifiedEmails.add(email);
      }
    }
  }

  // D-2 긴급 일정 부서 LEADER 알림 (실제 인원·차량 변경 시에만 발송, '타 부서 없음'만 처리된 부서 제외)
  if (isUrgentD2 && next && !isInfoOnly(next)) {
    for (const dept of DEPT_TASKS) {
      if (!hasDeptRealAssignmentChange(prev, next, dept.key)) continue;
      const prevTeamMgrs = getDeptMemberNames(prev, dept.key);
      const nextTeamMgrs = getDeptMemberNames(next, dept.key);
      const teamLeaders = getLeaderEmails([dept.key], actorEmail).filter((em) => !personallyNotifiedEmails.has(em));
      if (teamLeaders.length === 0) continue;
      const changeText = sameStringSet(prevTeamMgrs, nextTeamMgrs)
        ? `${dept.label} 세부 업무·배차가 변경되었습니다.`
        : `담당자가 ${formatAssigneeChangePhrase(prevTeamMgrs, nextTeamMgrs)}`;
      pendingJobs.push({
        emails: teamLeaders,
        title: prevTeamMgrs.length === 0 ? '긴급 신규 배정' : '긴급 배정 변경',
        body: `${dateShort} ${titleText} ${changeText}${byActor('수정')}`,
        url: schUrl,
        tag: `lead-d2-${targetItem.id}-${dept.key}`,
        scheduleId: targetItem.id,
      });
    }
  }

  // 부관리자 알림 (팀 배정 완료 / 세부 업무 포함 배정 수정, 이미 개인 알림 받은 부관리자 중복 제외)
  const subEmails = getSubadminEmails(actorEmail).filter((em) => !personallyNotifiedEmails.has(em));
  if (subEmails.length > 0 && next && !isInfoOnly(next)) {
    const newlyCompletedDepts = DEPT_TASKS.filter((d) => {
      const wasDone = prev ? getDeptTaskCompletion(prev, d).isComplete : false;
      const nowDone = getDeptTaskCompletion(next, d).isComplete;
      const hasRealNextMember = getDeptMemberNames(next, d.key).length > 0;
      return !wasDone && nowDone && hasRealNextMember;
    }).map((d) => d.label);

    const overallMgrChanged = !sameStringSet(prevAllMgrs, nextAllMgrs);
    const anyRealAssignChanged = DEPT_TASKS.some((d) => hasDeptRealAssignmentChange(prev, next, d.key));
    const anyStructChanged = mode === 'create' ? nextAllMgrs.length > 0 : (overallMgrChanged || anyRealAssignChanged);

    if (newlyCompletedDepts.length > 0) {
      const changeSuffix = overallMgrChanged ? ` · 담당자가 ${formatAssigneeChangePhrase(prevAllMgrs, nextAllMgrs)}` : '';
      pendingJobs.push({
        emails: subEmails,
        title: '팀 배정 완료',
        body: `${dateShort} ${titleText} · ${newlyCompletedDepts.join(', ')} 배정 완료${changeSuffix}${byActor('저장')}`,
        url: schUrl,
        tag: `sub-done-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    } else if (anyStructChanged) {
      const changeText = overallMgrChanged
        ? `일정의 담당자가 ${formatAssigneeChangePhrase(prevAllMgrs, nextAllMgrs)}`
        : '일정의 세부 업무·배차가 수정되었습니다.';
      pendingJobs.push({
        emails: subEmails,
        title: removedMgrs.length > 0 && addedMgrs.length === 0 ? '배정 해제 알림' : '배정 수정 알림',
        body: `${dateShort} ${titleText} ${changeText}${byActor('수정')}`,
        url: schUrl,
        tag: `sub-chg-${targetItem.id}`,
        scheduleId: targetItem.id,
      });
    }
  }

  // 인원·차량 충돌 알림
  if (next && !isCancelledSchedule(next)) {
    const dayList = (state.schedulesByDate.get(next.date) || []).filter((s) => s.id !== next.id);
    dayList.push(next);
    const confMap = computeConflicts(dayList);
    const confReasons = confMap.get(next.id);
    if (confReasons && confReasons.length > 0) {
      const conflictTeams = findConflictTeamsForSchedule(next, dayList);
      const leaderConflictTargets = getLeaderEmails(conflictTeams.length > 0 ? conflictTeams : null, actorEmail);
      if (leaderConflictTargets.length > 0) {
        pendingJobs.push({
          emails: leaderConflictTargets,
          title: '인원·차량 충돌 발생',
          body: `${dateShort} ${titleText} — ${confReasons[0]}${byActor('수정')}`,
          url: schUrl,
          tag: `conflict-${next.id}`,
          scheduleId: next.id,
        });
      }
    }
  }
  sendWorkerPushBatch(pendingJobs);
}

export function queueQuickAssignPush(prevItem, nextItem) {
  const key = String(nextItem?.id || '');
  if (!key) return;
  const existing = qaPushPendingMap.get(key);
  if (existing) clearTimeout(existing.timer);
  const basePrev = existing ? existing.firstPrev : prevItem;
  const actor = getRealStaffProfile() || getEffectiveUser();
  const timer = setTimeout(() => {
    qaPushPendingMap.delete(key);
    notifyScheduleChange({ mode: 'update', prev: basePrev, next: nextItem, actor });
  }, QA_PUSH_DEBOUNCE_MS);
  qaPushPendingMap.set(key, { firstPrev: basePrev, nextItem, actor, timer });
}

export function flushAllPendingQaPushes() {
  for (const [key, entry] of Array.from(qaPushPendingMap.entries())) {
    if (entry?.timer) clearTimeout(entry.timer);
    qaPushPendingMap.delete(key);
    if (entry?.nextItem) {
      notifyScheduleChange({ mode: 'update', prev: entry.firstPrev, next: entry.nextItem, actor: entry.actor });
    }
  }
}

// =========================================================
// 통합 알림함 열기 / 닫기 / 공용 클릭 위임 핸들러
// =========================================================
function openNotifCenter() {
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') return;
  syncNotificationListenerForEffectiveUser();
  if (isDesktopDockViewport()) {
    setNotifDockCollapsed(false);
    syncNotifDockLayout();
    renderNotifSurface('dock');
    return;
  }
  mobileBriefingOpen = false;
  renderNotifSurface('modal');
  openModal('notifModal');
}

function toggleNotifCenterFromBell() {
  const user = getEffectiveUser();
  if (!user || user.role === 'admin') return;
  syncNotificationListenerForEffectiveUser();
  if (isDesktopDockViewport()) {
    const nextCollapsed = !isNotifDockCollapsed();
    setNotifDockCollapsed(nextCollapsed);
    syncNotifDockLayout();
    if (!nextCollapsed) renderNotifSurface('dock');
    return;
  }
  mobileBriefingOpen = false;
  renderNotifSurface('modal');
  openModal('notifModal');
}

async function handleMarkAllReadAction() {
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
}

async function handleClearReadAction() {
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
}

function bindNotifContainerEvents(container) {
  if (!container) return;
  container.addEventListener('click', async (e) => {
    const target = e.target;
    if (!target || typeof target.closest !== 'function') return;

    // 1) 모두 읽음
    if (target.closest('[data-notif-mark-all]')) {
      await handleMarkAllReadAction();
      return;
    }

    // 2) 읽은 알림 삭제
    if (target.closest('[data-notif-clear-read]')) {
      await handleClearReadAction();
      return;
    }

    // 3) 필터 버튼 4종
    const filterBtn = target.closest('[data-notif-filter]');
    if (filterBtn) {
      notifFilterMode = filterBtn.dataset.notifFilter || 'all';
      renderNotifSurfaces();
      return;
    }

    // 3-1) 업무 브리핑 인라인 기간 전환 (오늘 / 이번주 — 알림창 단독 표시)
    const scopeBtn = target.closest('[data-briefing-scope]');
    if (scopeBtn) {
      e.stopPropagation();
      const nextScope = scopeBtn.dataset.briefingScope === 'week' ? 'week' : 'today';
      const isModalSurface = scopeBtn.dataset.briefingSurface === 'modal';
      if (isModalSurface) {
        if (mobileBriefingOpen && notifBriefingScope === nextScope) {
          mobileBriefingOpen = false;
        } else {
          notifBriefingScope = nextScope;
          mobileBriefingOpen = true;
        }
      } else {
        notifBriefingScope = nextScope;
      }
      renderNotifSurfaces();
      return;
    }

    // 3-2) 모바일 브리핑 드로어 접기
    if (target.closest('[data-briefing-close]')) {
      e.stopPropagation();
      mobileBriefingOpen = false;
      renderNotifSurfaces();
      return;
    }

    // 4) 업무 브리핑 상태 링크 (미배정 / 충돌 필터 이동)
    const jumpBtn = target.closest('[data-notif-jump]');
    if (jumpBtn) {
      e.stopPropagation();
      executeNotifSummaryJump(jumpBtn.dataset.notifJump);
      return;
    }

    // 5) 오늘 일정 미리보기 항목 클릭
    const previewBtn = target.closest('[data-notif-preview-sch]');
    if (previewBtn) {
      e.stopPropagation();
      const schId = previewBtn.dataset.notifPreviewSch;
      if (!$('notifModal')?.classList.contains('hidden')) closeModal('notifModal');
      if (schId) await openScheduleByIdSafe(schId);
      return;
    }

    // 6) 개별 읽음(✓) 버튼
    const markBtn = target.closest('[data-notif-mark-read]');
    if (markBtn) {
      e.stopPropagation();
      const targetId = markBtn.dataset.notifMarkRead;
      if (!state.impersonateEmail && state.authUser?.email && targetId) {
        await markNotificationsReadServer(state.authUser.email, [targetId]);
      }
      return;
    }

    // 7) 알림 항목 클릭 -> 읽음 처리 + 해당 일정/탭 이동
    const openBtn = target.closest('[data-notif-open]');
    if (openBtn) {
      const notifId = openBtn.dataset.notifOpen;
      const schId = openBtn.dataset.notifSch;
      const urlStr = openBtn.dataset.notifUrl;
      if (!state.impersonateEmail && state.authUser?.email && notifId) {
        markNotificationsReadServer(state.authUser.email, [notifId]);
      }
      if (!$('notifModal')?.classList.contains('hidden')) {
        closeModal('notifModal');
      }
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
    }
  });
}

export function initNotifications() {
  // 웹 푸시 종료: 기존 Service Worker 자동 해제
  if ('serviceWorker' in navigator && /^https?:$/i.test(window.location.protocol)) {
    navigator.serviceWorker
      .getRegistrations()
      .then((regs) => Promise.all((regs || []).map((r) => r.unregister().catch(() => false))))
      .catch(() => {});
  }

  // 접속 중 10:00 KST 도래 감지 (1분 주기 경량 체크)
  if (!dailyBriefingTimerId) {
    dailyBriefingTimerId = setInterval(() => {
      if (document.visibilityState === 'visible') {
        maybeTriggerDaily10AmBriefing();
      }
    }, 60 * 1000);
  }

  // 상단 벨 아이콘: 데스크톱=우측 사이드바 토글, 모바일=하단 한손 바텀시트
  $('btnNotifications')?.addEventListener('click', toggleNotifCenterFromBell);
  $('btnOpenNotifFromBanner')?.addEventListener('click', openNotifCenter);
  $('inappNotifBannerMain')?.addEventListener('click', openNotifCenter);
  $('inappNotifBannerMain')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openNotifCenter();
    }
  });
  $('btnDismissNotifBanner')?.addEventListener('click', () => {
    const banner = $('inappNotifBanner');
    if (banner) {
      notifBannerDismissedSig = banner.dataset.sig || 'dismissed';
      banner.classList.add('hidden');
    }
  });

  // 데스크톱 사이드바 접기 버튼
  $('btnCollapseNotifDock')?.addEventListener('click', () => {
    setNotifDockCollapsed(true);
    syncNotifDockLayout();
  });

  // 반응형 리사이즈 시 데스크톱 사이드바 ↔ 모바일 모달 자동 전환
  window.addEventListener('resize', () => {
    if (dockResizeTimer) clearTimeout(dockResizeTimer);
    dockResizeTimer = setTimeout(() => {
      syncNotifDockLayout();
    }, 120);
  });

  // 데스크톱 사이드바 & 모바일 모달 공용 이벤트 위임 연결
  bindNotifContainerEvents($('notifDock'));
  bindNotifContainerEvents($('notifModal'));

  // 업데이트 소식 모달 이벤트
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
    try {
      await setDoc(doc(db, 'app_settings', 'release_notes'), {
        items: nextItems,
        latestVersion: nextItems[0]?.version || version,
        updatedAtMs: now,
      });
    } catch (err) {
      console.error('업데이트 소식 저장 실패:', err);
      showToast(`저장 실패: ${err?.code || err?.message || '권한 또는 네트워크 오류'}`, 'danger', 4500);
      return;
    }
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
