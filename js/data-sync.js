// MPMG MUSIC Schedule v55 — data-sync.js

import {
  $,
  ROLE_PRESETS,
  APP_VERSION,
  CHIP_FILTER_KEYS,
  Timestamp,
  addDoc,
  appRuntime,
  collection,
  db,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  state,
  updateDoc,
  where,
  writeBatch,
} from './firebase-state.js?v=102';
import {
  canUserSeeSchedule,
  formatDisplayTitle,
  getEffectiveUser,
  getRealStaffProfile,
  getTodayKstStr,
  isAdminRole,
  isAllDaySchedule,
  isMySchedule,
  normalizeArtistCode,
  pad2,
  applyServerSeenState,
  recomputeMyChanges,
  showToast,
  ymKey,
} from './utils.js?v=102';
import { renderActiveTab, renderAppShell, renderSchedulesTab, tryPatchSchedulesInDOM, updateImpersonateOptions } from './views-schedule.js?v=102';
import { renderLogs, renderQuickAssignTab } from './views-manage.js?v=102';
import { renderAnnualTab } from './views-annual.js?v=102';
import { refreshVehicleLoanOptions, renderVehicleBoardModal, showAppConfirm, showAppPrompt } from './modals.js?v=102';
import {
  flushPendingLandingNavigation,
  flushPendingLandingSchedule,
  queueQuickAssignPush,
  startV42Listeners,
  stopV42Listeners,
  syncNotificationListenerForEffectiveUser,
} from './notifications.js?v=102';

let lastUpdateCheckAt = 0;

let baselinePageSig = '';

export async function checkForAppUpdate(force = false) {
  if (!/^https?:$/i.test(window.location.protocol)) return false;
  const now = Date.now();
  const intervalMs = baselinePageSig ? 600000 : 1800000;
  if (!force && now - lastUpdateCheckAt < intervalMs) return false;
  lastUpdateCheckAt = now;
  try {
    const baseUrl = window.location.href.split('#')[0].split('?')[0];
    // 1단계: 본문(625KB) 대신 경량 HEAD 헤더(ETag / Last-Modified)만 비교 (~0.5KB)
    const headRes = await fetch(`${baseUrl}?_vchk=${now}`, { method: 'HEAD', cache: 'no-store' });
    if (!headRes.ok) return false;
    const sig = headRes.headers.get('etag') || headRes.headers.get('last-modified') || '';
    if (sig) {
      if (!baselinePageSig) {
        baselinePageSig = sig;
        return false;
      }
      if (sig === baselinePageSig) return false;
    } else if (!force) {
      return false;
    }

    // 2단계: 서버 파일이 실제로 바뀐 경우에만 버전 확인 후 새로고침
    const res = await fetch(`${baseUrl}?_vchk=${now}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const text = await res.text();
    const m = text.match(/data-app-version="([^"]+)"/);
    const remoteVer = m ? m[1] : '';
    if (remoteVer && remoteVer !== APP_VERSION) {
      const isLoggedIn = !$('appScreen')?.classList.contains('hidden');
      if (isLoggedIn && typeof showToast === 'function') {
        showToast('새 버전이 업데이트되어 새로고침합니다...');
        setTimeout(() => window.location.reload(), 900);
      } else {
        window.location.reload();
      }
      return true;
    }
    if (sig) baselinePageSig = sig;
  } catch (_) {}
  return false;
}

export async function ensureVbYearLoaded(year) {
  if (!year) return;
  if (isRangeCoveredBySubscribedRange(`${year}-01-01`, `${year}-12-31`)) return;
  if (state.vbExtraSchedulesByYear[year] || state.vbLoadingYears.has(year)) return;
  state.vbLoadingYears.add(year);
  try {
    const startStr = `${year - 1}-12-25`;
    const endStr = `${year + 1}-01-07`;
    const qSnap = await getDocs(
      query(
        collection(db, 'schedules'),
        where('date', '>=', startStr),
        where('date', '<=', endStr),
        orderBy('date', 'asc')
      )
    );
    const byDate = new Map();
    for (const d of qSnap.docs) {
      const data = d.data();
      const item = {
        id: d.id,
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
      };
      if (!item.date) continue;
      let arr = byDate.get(item.date);
      if (!arr) { arr = []; byDate.set(item.date, arr); }
      arr.push(item);
    }
    state.vbExtraSchedulesByYear[year] = byDate;
    if (!$('vehicleBoardModal').classList.contains('hidden')) renderVehicleBoardModal();
    if (!$('vehicleLoanModal').classList.contains('hidden')) refreshVehicleLoanOptions();
    if (state.activeTab === 'annual' && state.annualSource === 'schedule' && state.annualYear === year) {
      renderAnnualTab();
    }
  } catch (e) {
    console.warn('연도 일정 조회 실패:', e?.message);
  } finally {
    state.vbLoadingYears.delete(year);
  }
}

export function getVisibleSchedulesForYear(year) {
  const user = getEffectiveUser();
  if (!user) return [];
  const yPrefix = `${year}-`;
  const isCovered = isRangeCoveredBySubscribedRange(`${year}-01-01`, `${year}-12-31`);
  let rawList = [];
  if (isCovered) {
    rawList = state.schedules.filter((s) => (s.date || '').startsWith(yPrefix));
  } else if (state.vbExtraSchedulesByYear[year] instanceof Map) {
    const merged = new Map();
    for (const [ds, arr] of state.vbExtraSchedulesByYear[year].entries()) {
      if (!ds.startsWith(yPrefix)) continue;
      for (const item of arr) merged.set(item.id, item);
    }
    for (const item of state.schedules) {
      if ((item.date || '').startsWith(yPrefix)) merged.set(item.id, item);
    }
    rawList = Array.from(merged.values());
  } else {
    rawList = state.schedules.filter((s) => (s.date || '').startsWith(yPrefix));
  }
  const base = rawList.filter((s) => canUserSeeSchedule(s, user));
  const scope = user.viewScope || (user.role === 'viewer' ? 'own' : 'all');
  return scope === 'own' ? base.filter((s) => isMySchedule(s, user)) : base;
}

export function isUsageAllDay(u) {
  if (!u) return false;
  if (u.type === 'loan') {
    const st = u.loan?.startTime || '';
    const et = u.loan?.endTime || '';
    return !st || (st === '00:00' && (!et || et === '00:00'));
  }
  return isAllDaySchedule(u.schedule);
}

function getUserPrefDocRef(email) {
  const safeEmail = String(email || 'guest').toLowerCase().replace(/[^a-z0-9@._-]/g, '_');
  return doc(db, 'user_prefs', safeEmail);
}

let saveChipFiltersTimer = null;

export function saveUserChipFilters() {
  const email = state.authUser?.email;
  if (!email) return;
  const payload = {};
  for (const key of CHIP_FILTER_KEYS) {
    payload[key] = Boolean(state.filters[key]);
  }
  const sig = JSON.stringify(payload);
  try {
    localStorage.setItem(`mpmg_chip_filters_${email.toLowerCase()}`, sig);
  } catch (_) {}
  clearTimeout(saveChipFiltersTimer);
  saveChipFiltersTimer = null;
  if (sig === appRuntime.lastSavedChipFiltersSig) return;
  saveChipFiltersTimer = setTimeout(async () => {
    saveChipFiltersTimer = null;
    if (sig === appRuntime.lastSavedChipFiltersSig) return;
    try {
      await setDoc(
        getUserPrefDocRef(email),
        { chipFilters: payload, updatedAt: serverTimestamp() },
        { merge: true }
      );
      appRuntime.lastSavedChipFiltersSig = sig;
    } catch (e) {
      console.warn('개인 필터 저장 실패:', e.message);
    }
  }, 900);
}

let saveSeenPrefsTimer = null;

// [v68] PC ↔ 모바일 '업데이트(내 일정 변경 N건)' 단일 진실 서버 저장 (user_prefs.seenV2)
export function saveUserSeenPrefs(email, ackAtMs, seenItemsMap, opts = {}) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!cleanEmail || state.impersonateEmail) return;
  const doWrite = async () => {
    try {
      const entries = Object.entries(seenItemsMap || {});
      const trimmed = {};
      for (const [k, v] of entries.slice(-80)) {
        if (k && v && typeof v === 'object') {
          trimmed[k] = {
            assigned: Boolean(v.assigned),
            date: String(v.date || ''),
            startTime: String(v.startTime || ''),
            endTime: String(v.endTime || ''),
            location: String(v.location || ''),
            updatedAtMs: Number(v.updatedAtMs || 0),
          };
        }
      }
      const nowMs = Date.now();
      await setDoc(
        getUserPrefDocRef(cleanEmail),
        {
          changesAckAtMs: Number(ackAtMs || 0),
          seenV2: {
            initialized: true,
            ackAtMs: Number(ackAtMs || 0),
            updatedAt: nowMs,
            items: trimmed,
          },
          seenSyncedAt: serverTimestamp(),
        },
        { merge: true }
      );
    } catch (_) {}
  };
  clearTimeout(saveSeenPrefsTimer);
  if (opts?.immediate) {
    doWrite();
  } else {
    saveSeenPrefsTimer = setTimeout(doWrite, 350);
  }
}

export async function writeLog(action, detail) {
  const real = getRealStaffProfile();
  try {
    await addDoc(collection(db, 'activity_logs'), {
      actorName: real?.name || state.authUser?.email || '알 수 없음',
      actorEmail: state.authUser?.email || '',
      action,
      detail,
      createdAt: serverTimestamp(),
      expireAt: Timestamp.fromMillis(Date.now() + 90 * 86400 * 1000),
    });
  } catch (e) {
    console.warn('로그 기록 실패:', e.message);
  }
}

function shiftMonthsKst(dateStr, deltaMonths) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const targetFirst = new Date(y, m - 1 + deltaMonths, 1);
  const maxDay = new Date(targetFirst.getFullYear(), targetFirst.getMonth() + 1, 0).getDate();
  const clampedDay = Math.min(d, maxDay);
  return `${targetFirst.getFullYear()}-${pad2(targetFirst.getMonth() + 1)}-${pad2(clampedDay)}`;
}

function getDefaultScheduleWindow() {
  const today = getTodayKstStr();
  const [y, m] = today.split('-').map(Number);
  // [v46] 100명 무료 서버 최적화: 전월 1일 ~ 3개월 뒤 말일(5개월 창) 고정으로 초기 Firestore Read ~65% 절감
  const startObj = new Date(y, m - 2, 1);
  const endObj = new Date(y, m + 3, 0);
  return {
    start: `${startObj.getFullYear()}-${pad2(startObj.getMonth() + 1)}-01`,
    end: `${endObj.getFullYear()}-${pad2(endObj.getMonth() + 1)}-${pad2(endObj.getDate())}`,
  };
}

export function isDateCoveredBySubscribedRange(dateStr) {
  if (!dateStr || !state.scheduleUnsub || !state.subscribedRange.start || !state.subscribedRange.end) return false;
  return dateStr >= state.subscribedRange.start && dateStr <= state.subscribedRange.end;
}

export function isRangeCoveredBySubscribedRange(startStr, endStr) {
  if (!startStr || !endStr || !state.scheduleUnsub || !state.subscribedRange.start || !state.subscribedRange.end) return false;
  return startStr >= state.subscribedRange.start && endStr <= state.subscribedRange.end;
}

function subscribeSchedulesRange(startStr, endStr, tagYear = null) {
  if (
    state.scheduleUnsub &&
    state.subscribedRange.start === startStr &&
    state.subscribedRange.end === endStr
  ) {
    return;
  }
  if (state.scheduleUnsub) {
    try { state.scheduleUnsub(); } catch (_) {}
    state.scheduleUnsub = null;
  }

  state.subscribedRange = { start: startStr, end: endStr };
  state.subscribedYear = tagYear;

  const qSchedules = query(
    collection(db, 'schedules'),
    where('date', '>=', startStr),
    where('date', '<=', endStr),
    orderBy('date', 'asc')
  );

  state.scheduleUnsub = onSnapshot(qSchedules, (snap) => {
    const prevById = new Map((state.schedules || []).map((s) => [s.id, s]));
    const docChanges = typeof snap.docChanges === 'function' ? snap.docChanges() : [];
    const onlyModifiedIds =
      prevById.size > 0 &&
      docChanges.length > 0 &&
      docChanges.length <= 5 &&
      docChanges.every((c) => c.type === 'modified')
        ? docChanges.map((c) => c.doc.id)
        : null;

    state.schedules = snap.docs.map((d) => {
      const data = d.data();
      const pendingQa = typeof qaWritePendingMap !== 'undefined' ? qaWritePendingMap.get(d.id) : null;
      return {
        id: d.id,
        source: data.source || 'manual',
        calendarName: data.calendarName || '',
        artist: normalizeArtistCode(data.artist),
        title: data.title || '(제목 없음)',
        date: data.date || '',
        startTime: data.startTime || '00:00',
        endTime: data.endTime || '00:00',
        location: data.location || '',
        memo: data.memo || '',
        managers: pendingQa ? pendingQa.latestManagers : (Array.isArray(data.managers) ? data.managers : []),
        assignments: pendingQa ? pendingQa.latestAssignments : (data.assignments || null),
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
    });
    const byDate = new Map();
    for (const item of state.schedules) {
      if (!item.date) continue;
      let arr = byDate.get(item.date);
      if (!arr) {
        arr = [];
        byDate.set(item.date, arr);
      }
      arr.push(item);
    }
    state.schedulesByDate = byDate;
    state.schedulesLoaded = true;
    recomputeMyChanges();
    const patched = Boolean(onlyModifiedIds && tryPatchSchedulesInDOM(onlyModifiedIds, prevById));
    if (!patched) {
      scheduleCoalescedRender();
    }
    if (!$('vehicleBoardModal').classList.contains('hidden')) {
      renderVehicleBoardModal();
    }
    if (typeof flushPendingLandingSchedule === 'function') flushPendingLandingSchedule();
  }, (err) => console.warn('schedules 구독 오류:', err?.code || err?.message));
}

function subscribeSchedulesDefaultWindow() {
  const win = getDefaultScheduleWindow();
  subscribeSchedulesRange(win.start, win.end, null);
}

function subscribeSchedulesForYear(year) {
  const startStr = `${year}-01-01`;
  const endStr = `${year}-12-31`;
  if (isRangeCoveredBySubscribedRange(startStr, endStr)) return;
  subscribeSchedulesRange(`${year - 1}-12-25`, `${year + 1}-01-07`, year);
}

export function ensureSchedulesCoverMonth(year, month) {
  const lastDay = new Date(year, month, 0).getDate();
  const mStart = `${year}-${pad2(month)}-01`;
  const mEnd = `${year}-${pad2(month)}-${pad2(lastDay)}`;
  if (isRangeCoveredBySubscribedRange(mStart, mEnd)) return false;

  // 현재 구독 범위에서 1~2개월 정도만 벗어난 경우 해당 월만 가볍게 확장
  const curStart = state.subscribedRange.start;
  const curEnd = state.subscribedRange.end;
  if (curStart && curEnd) {
    const nextStart = mStart < curStart ? mStart : curStart;
    const nextEnd = mEnd > curEnd ? mEnd : curEnd;
    const spanDays = Math.round(
      (new Date(`${nextEnd}T00:00:00+09:00`) - new Date(`${nextStart}T00:00:00+09:00`)) / 86400000
    );
    if (spanDays <= 460) {
      subscribeSchedulesRange(nextStart, nextEnd, null);
      return true;
    }
  }
  subscribeSchedulesForYear(year);
  return true;
}

export function ensureSchedulesCoverDate(dateStr) {
  if (!dateStr || isDateCoveredBySubscribedRange(dateStr)) return false;
  const [y, m] = dateStr.split('-').map(Number);
  if (!y || !m) return false;
  return ensureSchedulesCoverMonth(y, m);
}

export function ensureSchedulesCoverRange(startStr, endStr) {
  if (!startStr || !endStr || isRangeCoveredBySubscribedRange(startStr, endStr)) return false;
  const curStart = state.subscribedRange.start;
  const curEnd = state.subscribedRange.end;
  if (curStart && curEnd) {
    const nextStart = startStr < curStart ? startStr : curStart;
    const nextEnd = endStr > curEnd ? endStr : curEnd;
    const spanDays = Math.round(
      (new Date(`${nextEnd}T00:00:00+09:00`) - new Date(`${nextStart}T00:00:00+09:00`)) / 86400000
    );
    if (spanDays <= 480) {
      subscribeSchedulesRange(nextStart, nextEnd, null);
      return true;
    }
  }
  const [sy, sm] = startStr.split('-').map(Number);
  const [ey, em] = endStr.split('-').map(Number);
  const sBound = `${sy}-${pad2(sm)}-01`;
  const eLast = new Date(ey, em, 0).getDate();
  const eBound = `${ey}-${pad2(em)}-${pad2(eLast)}`;
  subscribeSchedulesRange(sBound, eBound, null);
  return true;
}

export async function loadActivityLogs() {
  const listEl = $('logList');
  if (listEl) listEl.innerHTML = '<div class="grouped-empty-state">활동 로그를 불러오는 중...</div>';
  try {
    const qLogs = query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(40));
    const snap = await getDocs(qLogs);
    state.logs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  } catch (e) {
    console.warn('활동 로그 조회 실패:', e?.message);
  }
  renderLogs();
}

export function ensureAnnualConfigSubscribed() {
  if (state.annualConfigUnsub) return;
  const annualConfigRef = doc(db, 'app_settings', 'annual_config');
  state.annualConfigUnsub = onSnapshot(annualConfigRef, (snap) => {
    const d = snap.exists() ? snap.data() : {};
    state.annualConfig = {
      syncUrl: d.syncUrl || '',
      multiYear: d.multiYear || null,
      lastSyncedAtMs: d.lastSyncedAtMs || 0,
      lastSyncedBy: d.lastSyncedBy || '',
    };
    if (state.activeTab === 'annual') renderAnnualTab();
  }, (err) => console.warn('annual_config 구독 오류:', err?.code || err?.message));
}

export function startRealtimeListeners(user) {
  stopRealtimeListeners();

  // [v40] 로그인 시 오늘 기준 1개월 전 ~ 향후 1년 범위만 구독 (IndexedDB 로컬 캐시 활용)
  subscribeSchedulesDefaultWindow();

  const staffDocRef = doc(db, 'app_settings', 'staff');
  state.baseUnsubs.push(
    onSnapshot(staffDocRef, async (snap) => {
      const list = snap.exists() && Array.isArray(snap.data().members) ? snap.data().members : [];
      if (list.length === 0 && user?.email) {
        const initialAdmin = {
          email: user.email.toLowerCase(),
          name: user.email.split('@')[0],
          role: 'admin',
          artists: [],
          ...ROLE_PRESETS.admin,
        };
        await setDoc(staffDocRef, { members: [initialAdmin], updatedAt: serverTimestamp() });
        return;
      }
      const wasLoaded = state.staffLoaded;
      state.staffList = list;
      state.staffLoaded = true;
      updateImpersonateOptions();
      recomputeMyChanges();
      if (!wasLoaded && typeof flushPendingLandingNavigation === 'function') {
        flushPendingLandingNavigation();
      }
      scheduleCoalescedRender();
      if (!wasLoaded && typeof syncNotificationListenerForEffectiveUser === 'function') {
        syncNotificationListenerForEffectiveUser();
      }
    })
  );

  // [v62] 크리에이티브 앱 디자이너 파트 설정 30분 로컬 캐시 + 만료 시에만 getDoc (무료 플랜 읽기 절감)
  const CR_CFG_CACHE_KEY = 'mpmg_creative_cfg_cache_v1';
  const CR_CFG_TTL_MS = 30 * 60 * 1000;
  let needCreativeCfgFetch = true;
  try {
    const rawCr = localStorage.getItem(CR_CFG_CACHE_KEY);
    if (rawCr) {
      const parsedCr = JSON.parse(rawCr);
      if (parsedCr && typeof parsedCr.members === 'object') {
        state.creativeConfigMembers = parsedCr.members;
        if (Date.now() - Number(parsedCr.cachedAt || 0) < CR_CFG_TTL_MS) {
          needCreativeCfgFetch = false;
        }
      }
    }
  } catch (_) {}
  if (needCreativeCfgFetch) {
    getDoc(doc(db, 'app_settings', 'creative_config'))
      .then((cSnap) => {
        const members = cSnap.exists() && cSnap.data()?.members && typeof cSnap.data().members === 'object'
          ? cSnap.data().members
          : {};
        state.creativeConfigMembers = members;
        try {
          localStorage.setItem(CR_CFG_CACHE_KEY, JSON.stringify({ members, cachedAt: Date.now() }));
        } catch (_) {}
        scheduleCoalescedRender();
      })
      .catch(() => {});
  }

  // [v68] 개인 필터 + PC↔모바일 변경 확인(seenV2) 단일 문서 실시간 동기화 (세션 초기 1 read, 기기 간 1초 내 일치)
  if (user?.email) {
    const emailLower = user.email.toLowerCase();
    try {
      const localRaw = localStorage.getItem(`mpmg_chip_filters_${emailLower}`);
      if (localRaw) {
        const localSaved = JSON.parse(localRaw);
        for (const key of CHIP_FILTER_KEYS) {
          state.filters[key] = Boolean(localSaved[key]);
        }
        appRuntime.lastSavedChipFiltersSig = localRaw;
      }
    } catch (_) {}
    state.userPrefsUnsub = onSnapshot(
      getUserPrefDocRef(user.email),
      (snap) => {
        const data = snap.exists() ? (snap.data() || {}) : {};
        if (data.chipFilters && typeof data.chipFilters === 'object' && !saveChipFiltersTimer) {
          const norm = {};
          for (const key of CHIP_FILTER_KEYS) {
            const nextVal = Boolean(data.chipFilters[key]);
            norm[key] = nextVal;
            state.filters[key] = nextVal;
          }
          appRuntime.lastSavedChipFiltersSig = JSON.stringify(norm);
          try {
            localStorage.setItem(`mpmg_chip_filters_${emailLower}`, appRuntime.lastSavedChipFiltersSig);
          } catch (_) {}
        }
        applyServerSeenState(emailLower, data);
        state.userPrefsLoaded = true;
        recomputeMyChanges();
        if (state.staffLoaded) {
          scheduleCoalescedRender();
        }
      },
      () => {
        state.userPrefsLoaded = true;
        recomputeMyChanges();
        if (state.staffLoaded) scheduleCoalescedRender();
      }
    );
  }

  if (typeof startV42Listeners === 'function') startV42Listeners(user);
}

let renderBatchFrame = 0;

function scheduleCoalescedRender() {
  if (!state.staffLoaded) return;
  if (renderBatchFrame) return;
  renderBatchFrame = requestAnimationFrame(() => {
    renderBatchFrame = 0;
    if (!getEffectiveUser()) return;
    renderAppShell();
    renderActiveTab();
  });
}

// [v46] 100명 최적화: 차량 배차 데이터는 배차표/빠른배정/일정상세 진입 시에만 지연 구독
export function ensureVehicleLoansSubscribed() {
  if (state.vehicleLoansUnsub || !state.authUser) return;
  const loansDocRef = doc(db, 'app_settings', 'vehicle_loans');
  state.vehicleLoansUnsub = onSnapshot(loansDocRef, (snap) => {
    const loans = snap.exists() && Array.isArray(snap.data()?.loans) ? snap.data().loans : [];
    state.vehicleLoans = loans;
    const byDate = new Map();
    for (const loan of loans) {
      if (!loan || !loan.date || !loan.vehicle) continue;
      let arr = byDate.get(loan.date);
      if (!arr) { arr = []; byDate.set(loan.date, arr); }
      arr.push(loan);
    }
    state.vehicleLoansByDate = byDate;
    if (!$('vehicleBoardModal').classList.contains('hidden')) {
      renderVehicleBoardModal();
    }
    if (state.activeTab === 'quickassign') {
      renderQuickAssignTab();
    }
  }, () => {});
}

export function stopRealtimeListeners() {
  if (renderBatchFrame) {
    cancelAnimationFrame(renderBatchFrame);
    renderBatchFrame = 0;
  }
  if (saveChipFiltersTimer) {
    clearTimeout(saveChipFiltersTimer);
    saveChipFiltersTimer = null;
  }
  if (saveSeenPrefsTimer) {
    clearTimeout(saveSeenPrefsTimer);
    saveSeenPrefsTimer = null;
  }
  state.staffLoaded = false;
  state.schedulesLoaded = false;
  state.userPrefsLoaded = false;
  state.serverSeenState = null;
  if (state.userPrefsUnsub) {
    try { state.userPrefsUnsub(); } catch (_) {}
    state.userPrefsUnsub = null;
  }
  if (state.vehicleLoansUnsub) {
    try { state.vehicleLoansUnsub(); } catch (_) {}
    state.vehicleLoansUnsub = null;
  state.vehicleLoans = [];
  state.vehicleLoansByDate = new Map();
  }
  for (const unsub of state.baseUnsubs) {
    try { unsub(); } catch (_) {}
  }
  state.baseUnsubs = [];
  if (state.scheduleUnsub) {
    try { state.scheduleUnsub(); } catch (_) {}
    state.scheduleUnsub = null;
  }
  state.subscribedYear = null;
  state.subscribedRange = { start: '', end: '' };
  if (state.annualConfigUnsub) {
    try { state.annualConfigUnsub(); } catch (_) {}
    state.annualConfigUnsub = null;
  }
  if (state.annualRecordsUnsub) {
    try { state.annualRecordsUnsub(); } catch (_) {}
    state.annualRecordsUnsub = null;
  }
  state.annualSubscribedYear = null;
  if (state.checklistIndexUnsub) {
    try { state.checklistIndexUnsub(); } catch (_) {}
    state.checklistIndexUnsub = null;
  }
  if (state.activeChecklistUnsub) {
    try { state.activeChecklistUnsub(); } catch (_) {}
    state.activeChecklistUnsub = null;
  }
  if (state.gearWikiIndexUnsub) {
    try { state.gearWikiIndexUnsub(); } catch (_) {}
    state.gearWikiIndexUnsub = null;
  }
  if (state.gearWikiUnsubs && typeof state.gearWikiUnsubs === 'object') {
    for (const unsub of Object.values(state.gearWikiUnsubs)) {
      try { unsub(); } catch (_) {}
    }
    state.gearWikiUnsubs = {};
  }
  state.checklistIndex = {};
  state.gearWikiIndex = {};
  state.gearWikiByArtist = {};
  state.activeChecklistScheduleId = '';
  state.activeChecklistDoc = null;

  // [v68] 로그아웃→재로그인 시 새로고침(F5/당겨서 새로고침)과 100% 동일한 초기 상태 보장
  const todayStr = getTodayKstStr();
  const [ty, tm] = todayStr.split('-').map(Number);
  state.staffList = [];
  state.schedules = [];
  state.schedulesByDate = new Map();
  state.myChangesMap = new Map();
  state.calDayMap = new Map();
  state.calConflictsMap = new Map();
  state.qaTouchedIds.clear();
  state.activeTab = 'schedules';
  state.viewMode = 'list';
  state.year = ty;
  state.month = tm;
  state.selectedDate = todayStr;
  state.listBaseDate = todayStr;
  state.weekBaseDate = todayStr;
  state.selectedArtistSummary = '';
  state.selectedManagerDetail = '';
  state.filters = {
    myOnly: false,
    unassignedOnly: false,
    conflictOnly: false,
    hideCancelled: false,
    hideAttendance: false,
    hideInfoOnly: false,
    artist: '',
    manager: '',
    search: '',
  };
  appRuntime.lastSavedChipFiltersSig = '';
  appRuntime.myChangesExpanded = false;

  if (typeof stopV42Listeners === 'function') stopV42Listeners();
}

export function subscribeAnnualRecordsForYear(year) {
  if (state.annualSubscribedYear === year && state.annualRecordsUnsub) return;
  if (state.annualRecordsUnsub) {
    try { state.annualRecordsUnsub(); } catch (_) {}
    state.annualRecordsUnsub = null;
  }
  state.annualSubscribedYear = year;
  if (!state.annualRecordsByYear[year]) {
    state.annualRecordsByYear[year] = {
      loaded: false,
      records: [],
      updatedAtMs: 0,
      updatedBy: '',
      importedMonths: [],
    };
  }
  state.annualRecordsUnsub = onSnapshot(doc(db, 'app_settings', `annual_records_${year}`), (snap) => {
    const d = snap.exists() ? snap.data() : {};
    state.annualRecordsByYear[year] = {
      loaded: true,
      records: Array.isArray(d.records) ? d.records : [],
      updatedAtMs: d.updatedAtMs || 0,
      updatedBy: d.updatedBy || '',
      importedMonths: Array.isArray(d.importedMonths) ? d.importedMonths : [],
    };
    if (state.activeTab === 'annual') renderAnnualTab();
  });
}

export async function runAssignmentReset(scope) {
  const real = getRealStaffProfile();
  const user = getEffectiveUser();
  if (real?.role !== 'admin' || user?.role !== 'admin' || state.impersonateEmail) {
    showToast('총괄 관리자만 배정 초기화를 실행할 수 있습니다.', 'warn');
    return;
  }

  const ym = ymKey(state.year, state.month);
  const scopeLabel = scope === 'all' ? '전체 기간 모든 스케줄' : `${state.year}년 ${state.month}월 스케줄`;
  const confirmInput = await showAppPrompt(
    `[${scopeLabel}]의 담당자·차량 배정 내역을 모두 초기화합니다.
(일정 제목·날짜·메모는 유지됩니다.)

계속하려면 아래에 "초기화"를 입력해 주세요.`,
    {
      okText: '초기화 실행',
      cancelText: '취소',
      danger: true,
      placeholder: '초기화 입력',
      expectedText: '초기화',
    }
  );
  if (confirmInput === null) return;

  const btnMonth = $('btnResetMonthAssign');
  const btnAll = $('btnResetAllAssign');
  if (btnMonth) btnMonth.disabled = true;
  if (btnAll) btnAll.disabled = true;
  showToast('배정 내역을 초기화하는 중...');

  try {
    let targetIds = [];
    if (scope === 'all') {
      const snap = await getDocs(collection(db, 'schedules'));
      for (const d of snap.docs) {
        const data = d.data();
        const hasMgr = Array.isArray(data.managers) && data.managers.length > 0;
        const hasAssign = data.assignments && Object.keys(data.assignments).length > 0;
        if (hasMgr || hasAssign) {
          targetIds.push(d.id);
        }
      }
    } else {
      targetIds = state.schedules
        .filter((s) => (s.date || '').startsWith(ym) && ((s.managers || []).length > 0 || Boolean(s.assignments)))
        .map((s) => s.id);
    }

    if (targetIds.length === 0) {
      showToast('초기화할 배정 내역이 없습니다.');
      return;
    }

    // Firestore writeBatch는 최대 500건 제한 -> 400건 단위로 안전 분할 커밋
    const CHUNK = 400;
    for (let i = 0; i < targetIds.length; i += CHUNK) {
      const batch = writeBatch(db);
      const slice = targetIds.slice(i, i + CHUNK);
      for (const docId of slice) {
        batch.update(doc(db, 'schedules', docId), {
          managers: [],
          assignments: null,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    state.qaTouchedIds.clear();
    await writeLog('배정 초기화', `${scopeLabel} (${targetIds.length}건 초기화)`);
    showToast(`${targetIds.length}건의 배정 내역이 초기화되었습니다.`);
  } catch (err) {
    console.error(err);
    showToast(`초기화 실패: ${err?.message || '권한 또는 네트워크 오류'}`, 'danger');
  } finally {
    if (btnMonth) btnMonth.disabled = false;
    if (btnAll) btnAll.disabled = false;
  }
}

const QA_WRITE_COALESCE_MS = 800;

const qaWritePendingMap = new Map();

function applyOptimisticScheduleAssign(schId, nextManagers, nextAssignments) {
  const idx = state.schedules.findIndex((s) => s.id === schId);
  if (idx !== -1) {
    state.schedules[idx].managers = nextManagers;
    state.schedules[idx].assignments = nextAssignments;
  }
  state.qaTouchedIds.add(schId);
  recomputeMyChanges();
  scheduleCoalescedRender();
}

export function cancelCoalescedQaWrite(schId) {
  const pending = qaWritePendingMap.get(schId);
  if (!pending) return;
  clearTimeout(pending.timer);
  qaWritePendingMap.delete(schId);
}

async function flushCoalescedQaWrite(schId) {
  const entry = qaWritePendingMap.get(schId);
  if (!entry) return;
  clearTimeout(entry.timer);
  qaWritePendingMap.delete(schId);

  try {
    await updateDoc(doc(db, 'schedules', schId), {
      managers: entry.latestManagers,
      assignments: entry.latestAssignments,
      updatedAt: serverTimestamp(),
    });
    const mergedDetail = Array.from(entry.logParts.values()).join(' / ');
    const titleForLog = `${entry.firstPrev.date} ${formatDisplayTitle(entry.firstPrev)}${mergedDetail ? ` (${mergedDetail})` : ''}`;
    writeLog('빠른 배정', titleForLog);
    const nextSnap = {
      ...entry.firstPrev,
      managers: entry.latestManagers,
      assignments: entry.latestAssignments,
    };
    if (typeof queueQuickAssignPush === 'function') {
      queueQuickAssignPush(entry.firstPrev, nextSnap);
    }
  } catch (err) {
    if (!qaWritePendingMap.has(schId)) {
      applyOptimisticScheduleAssign(schId, entry.firstPrev.managers || [], entry.firstPrev.assignments || null);
    }
    showToast(`빠른 배정 저장 실패: ${err?.code || err?.message || '네트워크 오류'}`, 'danger');
  }
}

export function flushAllCoalescedQaWrites() {
  const ids = Array.from(qaWritePendingMap.keys());
  for (const schId of ids) {
    flushCoalescedQaWrite(schId);
  }
}

export function queueCoalescedQaWrite({ prevItem, nextManagers, nextAssignments, deptKey, logKey, logPart, toastText, immediate = false }) {
  const schId = prevItem?.id;
  if (!schId) return;

  applyOptimisticScheduleAssign(schId, nextManagers, nextAssignments);
  if (toastText) showToast(toastText);

  const existing = qaWritePendingMap.get(schId);
  if (existing) {
    clearTimeout(existing.timer);
    existing.latestManagers = nextManagers;
    existing.latestAssignments = nextAssignments;
    if (deptKey) existing.deptKeys.add(deptKey);
    if (logKey && logPart) existing.logParts.set(logKey, logPart);
    if (immediate) {
      flushCoalescedQaWrite(schId);
    } else {
      existing.timer = setTimeout(() => flushCoalescedQaWrite(schId), QA_WRITE_COALESCE_MS);
    }
  } else {
    const logParts = new Map();
    if (logKey && logPart) logParts.set(logKey, logPart);
    const deptKeys = new Set();
    if (deptKey) deptKeys.add(deptKey);
    const timer = immediate ? 0 : setTimeout(() => flushCoalescedQaWrite(schId), QA_WRITE_COALESCE_MS);
    qaWritePendingMap.set(schId, {
      timer,
      firstPrev: prevItem,
      latestManagers: nextManagers,
      latestAssignments: nextAssignments,
      logParts,
      deptKeys,
    });
    if (immediate) {
      flushCoalescedQaWrite(schId);
    }
  }
}


// =========================================================
// [v75] 총괄 관리자 전용: 활동 로그 일괄 삭제 · 전 직원 알림 일괄 읽음/삭제
// =========================================================
export async function clearAllActivityLogs() {
  const real = getRealStaffProfile();
  const user = getEffectiveUser();
  if (real?.role !== 'admin' || user?.role !== 'admin' || state.impersonateEmail) {
    showToast('총괄 관리자만 활동 로그를 일괄 삭제할 수 있습니다.', 'warn');
    return;
  }
  const ok = await showAppConfirm(
    '기록된 최근 활동 로그를 모두 일괄 삭제할까요?\n삭제된 로그는 복구할 수 없습니다.',
    { okText: '일괄 삭제', cancelText: '취소', danger: true }
  );
  if (!ok) return;

  const btnClear = $('btnClearAllLogs');
  const btnRef = $('btnRefreshLogs');
  if (btnClear) btnClear.disabled = true;
  if (btnRef) btnRef.disabled = true;
  showToast('활동 로그를 일괄 삭제하는 중...');

  try {
    const snap = await getDocs(collection(db, 'activity_logs'));
    const docs = snap.docs || [];
    if (docs.length === 0) {
      state.logs = [];
      renderLogs();
      showToast('삭제할 활동 로그가 없습니다.');
      return;
    }
    const CHUNK = 400;
    for (let i = 0; i < docs.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const d of docs.slice(i, i + CHUNK)) {
        batch.delete(d.ref);
      }
      await batch.commit();
    }
    state.logs = [];
    renderLogs();
    showToast(`활동 로그 ${docs.length}건을 일괄 삭제했습니다.`);
  } catch (err) {
    console.error('활동 로그 일괄 삭제 실패:', err);
    showToast(`삭제 실패: ${err?.code === 'permission-denied' ? 'Firestore 보안 규칙(activity_logs delete 권한)을 확인해 주세요.' : (err?.message || '권한 또는 네트워크 오류')}`, 'danger', 5000);
  } finally {
    if (btnClear) btnClear.disabled = false;
    if (btnRef) btnRef.disabled = false;
  }
}

export async function runGlobalNotifsCleanup(mode) {
  const real = getRealStaffProfile();
  const user = getEffectiveUser();
  if (real?.role !== 'admin' || user?.role !== 'admin' || state.impersonateEmail) {
    showToast('총괄 관리자만 전 직원 알림을 일괄 처리할 수 있습니다.', 'warn');
    return;
  }
  const isDelete = mode === 'delete';
  const expectedWord = isDelete ? '알림삭제' : '모두읽음';
  const promptMsg = isDelete
    ? '배포 전 정리: 전 직원의 알림함에 쌓여 있는 모든 알림을 일괄 삭제합니다.\n(복구할 수 없습니다.)\n\n계속하려면 아래에 "알림삭제"를 입력해 주세요.'
    : '전 직원의 알림함에 있는 모든 미확인 알림을 일괄 읽음 처리합니다.\n\n계속하려면 아래에 "모두읽음"을 입력해 주세요.';

  const confirmInput = await showAppPrompt(promptMsg, {
    okText: isDelete ? '전 직원 알림 삭제' : '전 직원 알림 읽음',
    cancelText: '취소',
    danger: isDelete,
    placeholder: `${expectedWord} 입력`,
    expectedText: expectedWord,
  });
  if (confirmInput === null) return;

  const btnRead = $('btnMarkAllStaffNotifsRead');
  const btnDel = $('btnDeleteAllStaffNotifs');
  if (btnRead) btnRead.disabled = true;
  if (btnDel) btnDel.disabled = true;
  showToast(isDelete ? '전 직원 알림을 일괄 삭제하는 중...' : '전 직원 알림을 모두 읽음 처리하는 중...');

  try {
    const snap = await getDocs(collection(db, 'user_notifications'));
    const now = Date.now();
    const updates = [];

    for (const d of (snap.docs || [])) {
      const data = d.data() || {};
      const items = Array.isArray(data.items) ? data.items : [];
      if (isDelete) {
        if (items.length > 0 || Object.keys(data).length > 0) {
          updates.push({
            ref: d.ref,
            payload: { items: [], updatedAtMs: now, schemaVersion: 2 },
          });
        }
      } else {
        const hasUnread = items.some((it) => it && !it.read);
        if (hasUnread) {
          const nextItems = items.map((it) => (it && !it.read ? { ...it, read: true, readAtMs: it.readAtMs || now } : it));
          updates.push({
            ref: d.ref,
            payload: { items: nextItems, updatedAtMs: now, schemaVersion: 2 },
          });
        }
      }
    }

    if (updates.length === 0) {
      showToast(isDelete ? '삭제할 직원 알림이 없습니다.' : '미확인 상태의 직원 알림이 없습니다.');
      return;
    }

    const CHUNK = 400;
    for (let i = 0; i < updates.length; i += CHUNK) {
      const batch = writeBatch(db);
      for (const u of updates.slice(i, i + CHUNK)) {
        batch.set(u.ref, u.payload, { merge: true });
      }
      await batch.commit();
    }

    await writeLog(
      isDelete ? '전 직원 알림 일괄 삭제' : '전 직원 알림 모두 읽음',
      `${updates.length}명 알림함 일괄 ${isDelete ? '초기화' : '읽음 처리'}`
    );
    showToast(
      isDelete
        ? `전 직원 ${updates.length}명의 알림함을 일괄 삭제했습니다.`
        : `전 직원 ${updates.length}명의 미확인 알림을 모두 읽음 처리했습니다.`
    );
  } catch (err) {
    console.error('전 직원 알림 일괄 처리 실패:', err);
    showToast(`처리 실패: ${err?.code === 'permission-denied' ? 'Firestore 보안 규칙(user_notifications admin 권한)을 확인해 주세요.' : (err?.message || '권한 또는 네트워크 오류')}`, 'danger', 5000);
  } finally {
    if (btnRead) btnRead.disabled = false;
    if (btnDel) btnDel.disabled = false;
  }
}
