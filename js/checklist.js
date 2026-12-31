// MPMG MUSIC Schedule v102 — checklist.js (총괄 관리자 테스트 전용: 일정별 현장 체크리스트 + 밴드별 악기 위키)

import {
  $,
  ARTIST_ALIAS_DEFS,
  ARTIST_THEMES,
  INFO_ONLY_CATEGORIES,
  db,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  state,
} from './firebase-state.js?v=102';
import {
  copyTextToClipboard,
  dateBadgeHtml,
  esc,
  findScheduleById,
  formatDisplayTitle,
  formatShortDateLabel,
  formatShortTimestamp,
  getAllArtists,
  getArtistDisplayName,
  getArtistTheme,
  getEffectiveUser,
  getRealStaffProfile,
  getTodayKstStr,
  getVisibleSchedules,
  isCancelledSchedule,
  isInfoOnly,
  showToast,
  syncAllMonthLabels,
  ymKey,
} from './utils.js?v=102';
import { writeLog } from './data-sync.js?v=102';
import { closeModal, openModal, showAppConfirm } from './modals.js?v=102';
import { timeLabel } from './views-schedule.js?v=102';

export const CHECKLIST_STAGES = [
  { key: 'pre', title: '1단계 · 사전 체크', badge: '사전' },
  { key: 'move', title: '2단계 · 공연 이동 전 체크', badge: '이동 전' },
  { key: 'post', title: '3단계 · 공연 종료 후 체크', badge: '종료 후' },
];

export const GEAR_CATEGORIES = [
  { key: 'guitar', label: '기타·베이스' },
  { key: 'drum', label: '드럼·퍼커션' },
  { key: 'keys', label: '건반·신스' },
  { key: 'vocal', label: '보컬·인이어' },
  { key: 'amp', label: '앰프·이펙터' },
  { key: 'etc', label: '케이블·기타' },
];

const GEAR_CAT_LABEL_MAP = new Map(GEAR_CATEGORIES.map((c) => [c.key, c.label]));

export const CHECKLIST_PRESETS = {
  concert: {
    key: 'concert',
    label: '공연 / 페스티벌',
    stages: {
      pre: [
        '출연자·스태프·차량 출입 및 주차 사전 등록',
        '음원(MR)·테크니컬 라이더(인풋 리스트·스테이지 플롯) 전달',
        '출연자 비표·스태프 패스·주차권 수량 확인',
        '헤메·스타일링 샵 콜타임 및 이동 타임라인 확정',
        '현장 식사·케이터링·대기실 세팅 확인',
      ],
      move: [
        '여분 스트링·배터리·스틱 등 현장 소모품 확인',
        '무대 의상·신발·소품 챙김 확인',
        '동행 스텝(매니저·엔지니어·세션·크리팀) 인원 및 콜타임 확인',
        '배차 차량 점검 (주유·하이패스·주차권·장비 적재)',
      ],
      post: [
        '대기실 정리 및 주차 정산·현장 경비 영수증 수취',
        '공연 후 업로드 콘텐츠 체크 (현장 사진·릴스·직캠·공식 SNS)',
        '운영측·언론 보도자료 및 공식 사진/영상 수급 확인',
      ],
    },
  },
  broadcast: {
    key: 'broadcast',
    label: '방송 / 라디오',
    stages: {
      pre: [
        '방송국 출연자·스태프·차량 출입 등록',
        '사전 큐시트·대본·라이브 음원(MR/AR) 전달',
        '방송 의상 및 심의 규정(로고·노출) 체크',
        '헤메·스타일링 샵 및 방송국 이동 타임라인 확정',
      ],
      move: [
        'MR USB(백업 포함)·인이어·장비 체크',
        '방송 의상·액세서리·수정 메이크업 도구 확인',
        '동행 스텝 및 아티스트 콜타임 최종 확인',
        '배차 차량 및 방송국 진입 게이트·주차 위치 확인',
      ],
      post: [
        '방송국 출입증 반납 및 주차 정산',
        '방송 클립·직캠·공식 유튜브/SNS 업로드 일정 확인',
        '아티스트 비하인드·인증샷 콘텐츠 업로드 체크',
      ],
    },
  },
  tour: {
    key: 'tour',
    label: '지방 / 해외',
    stages: {
      pre: [
        '열차(KTX/SRT)·항공권·숙소 예약 및 바우처 확인',
        '악기·장비 수하물 규정 또는 차량 운송 계획 확인',
        '현장 출입·하역·주차 동선 및 운영 담당자 연락처 확인',
        '현지 식사·케이터링·대기실·현지 이동 차량 확인',
      ],
      move: [
        '변환 어댑터·여분 소모품 적재 확인',
        '무대 의상·여벌 옷·개인 신분증/여권 지참 확인',
        '아티스트·스텝 집결 인원 및 탑승 시각 최종 확인',
        '배차 차량 점검 및 현장 안내 파일 오프라인 확인',
      ],
      post: [
        '악기·장비·의상 사옥 반납 확인',
        '숙소 체크아웃 및 경비 영수증(식대·주유·통행료·숙박) 취합',
        '투어/지방공연 후기 콘텐츠(현장 사진·브이로그·SNS) 업로드 체크',
      ],
    },
  },
};

const MAX_FILES_PER_SCHEDULE = 5;
const MAX_PDF_RAW_BYTES = 450 * 1024;
const MAX_DOC_BYTES = 850 * 1024;
const CHECKLIST_INDEX_DOC = 'checklist_index';
const GEAR_WIKI_INDEX_DOC = 'gear_wiki_index';

const GEAR_PLACEHOLDER_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const ZOOM_ICON_SVG =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';

let checklistEventsBound = false;
let pendingGearPhotoData = null; // { dataUrl, sizeBytes } | { cleared: true } | null
let checklistGearPhase = 'pack'; // 'pack' (출발 챙김) | 'return' (철수 회수)
let checklistGearFilter = 'all'; // 'all' | 'todo' | 'done'
let checklistGearEditTargets = false;

export function isChecklistAdminUser(user = getEffectiveUser()) {
  return Boolean(user && user.role === 'admin');
}

function makeClId(prefix = 'ci') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

function estimateBytes(obj) {
  try {
    return new Blob([JSON.stringify(obj)]).size;
  } catch (_) {
    return JSON.stringify(obj || {}).length * 2;
  }
}

function formatKbLabel(bytes) {
  const kb = Math.max(1, Math.round(Number(bytes || 0) / 1024));
  return `${kb}KB`;
}

// =========================================================
// 밴드(아티스트) 코드 정규화 & 위키 대상 목록
// =========================================================
export function getWikiBandList() {
  const seen = new Set();
  const out = [];
  for (const def of ARTIST_ALIAS_DEFS) {
    if (!seen.has(def.code)) {
      seen.add(def.code);
      out.push({ code: def.code, label: def.display });
    }
  }
  for (const raw of getAllArtists()) {
    if (!raw || INFO_ONLY_CATEGORIES.has(raw) || raw === '기타' || raw === '미분류') continue;
    const canon = resolveWikiArtistCode({ artist: raw });
    if (canon && !seen.has(canon)) {
      seen.add(canon);
      out.push({ code: canon, label: getArtistDisplayName(canon) });
    }
  }
  return out;
}

export function resolveWikiArtistCode(itemOrCode) {
  const rawArtist = typeof itemOrCode === 'string'
    ? itemOrCode.trim()
    : String(itemOrCode?.artist || '').trim();
  const rawTitle = typeof itemOrCode === 'object' && itemOrCode
    ? String(itemOrCode.title || '').trim()
    : '';

  const matchByText = (txt) => {
    if (!txt) return '';
    const lower = txt.toLowerCase();
    for (const def of ARTIST_ALIAS_DEFS) {
      if (def.code.toLowerCase() === lower || def.display.toLowerCase() === lower) return def.code;
      for (const al of def.aliases || []) {
        if (al.toLowerCase() === lower) return def.code;
      }
    }
    return '';
  };

  const direct = matchByText(rawArtist);
  if (direct) return direct;

  if (rawTitle) {
    const cleanTitle = rawTitle.replace(/^\(([^)]+)\)/, '$1 ');
    for (const def of ARTIST_ALIAS_DEFS) {
      const strictSet = new Set(def.strictAliases || []);
      for (const al of def.aliases || []) {
        if (strictSet.has(al)) continue;
        if (cleanTitle.toLowerCase().includes(al.toLowerCase())) return def.code;
      }
    }
  }

  if (rawArtist && !INFO_ONLY_CATEGORIES.has(rawArtist) && rawArtist !== '기타' && rawArtist !== '미분류') {
    return rawArtist;
  }
  return '';
}

function getBandAccent(code) {
  const theme = ARTIST_THEMES[code] || ARTIST_THEMES[getArtistDisplayName(code)];
  return theme?.accent || '#3b82f6';
}

function safeWikiDocId(artistCode) {
  const clean = String(artistCode || '').trim().replace(/[^A-Za-z0-9가-힣_-]/g, '_');
  return `gear_wiki_${clean}`;
}

// =========================================================
// 데이터 모델 정규화 (체크리스트 & 악기 위키)
// =========================================================
function createEmptyChecklistData(scheduleId) {
  return {
    scheduleId,
    presetKey: '',
    items: [],
    files: [],
    links: [],
    gearArtistCode: '',
    gearExcludedIds: [],
    gearPacked: {},
    gearReturned: {},
    updatedAtMs: 0,
    updatedBy: '',
  };
}

function normalizeGearCheckMap(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [k, v] of Object.entries(raw)) {
    if (!k || !v || !v.done) continue;
    out[k] = {
      done: true,
      by: String(v.by || ''),
      at: Number(v.at || 0),
    };
  }
  return out;
}

function normalizeChecklistDoc(raw, scheduleId) {
  const base = createEmptyChecklistData(scheduleId);
  if (!raw || typeof raw !== 'object') return base;
  return {
    scheduleId,
    presetKey: String(raw.presetKey || ''),
    items: Array.isArray(raw.items)
      ? raw.items
          .filter((it) => it && typeof it === 'object' && String(it.text || '').trim())
          .map((it) => ({
            id: String(it.id || makeClId('it')),
            stage: ['pre', 'move', 'post'].includes(it.stage) ? it.stage : 'pre',
            text: String(it.text || '').trim(),
            done: Boolean(it.done),
            checkedBy: String(it.checkedBy || ''),
            checkedAtMs: Number(it.checkedAtMs || 0),
          }))
      : [],
    files: Array.isArray(raw.files)
      ? raw.files
          .filter((f) => f && typeof f === 'object' && f.dataUrl)
          .map((f) => ({
            id: String(f.id || makeClId('fl')),
            name: String(f.name || '첨부파일'),
            mime: String(f.mime || 'image/jpeg'),
            sizeBytes: Number(f.sizeBytes || 0),
            dataUrl: String(f.dataUrl || ''),
            uploadedBy: String(f.uploadedBy || ''),
            uploadedAtMs: Number(f.uploadedAtMs || 0),
          }))
      : [],
    links: Array.isArray(raw.links)
      ? raw.links
          .filter((lk) => lk && typeof lk === 'object' && lk.url)
          .map((lk) => ({
            id: String(lk.id || makeClId('lk')),
            title: String(lk.title || lk.url),
            url: String(lk.url || ''),
            addedBy: String(lk.addedBy || ''),
            addedAtMs: Number(lk.addedAtMs || 0),
          }))
      : [],
    gearArtistCode: String(raw.gearArtistCode || ''),
    gearExcludedIds: Array.isArray(raw.gearExcludedIds) ? raw.gearExcludedIds.map(String) : [],
    gearPacked: normalizeGearCheckMap(raw.gearPacked),
    gearReturned: normalizeGearCheckMap(raw.gearReturned),
    updatedAtMs: Number(raw.updatedAtMs || 0),
    updatedBy: String(raw.updatedBy || ''),
  };
}

function normalizeGearWikiDoc(raw, artistCode) {
  const items = Array.isArray(raw?.items)
    ? raw.items
        .filter((g) => g && typeof g === 'object' && String(g.name || '').trim())
        .map((g) => ({
          id: String(g.id || makeClId('gr')),
          name: String(g.name || '').trim(),
          category: GEAR_CAT_LABEL_MAP.has(g.category) ? g.category : 'etc',
          owner: String(g.owner || '').trim(),
          caseNote: String(g.caseNote || '').trim(),
          isDefault: g.isDefault !== false,
          photoDataUrl: String(g.photoDataUrl || ''),
          photoSizeBytes: Number(g.photoSizeBytes || 0),
          updatedAtMs: Number(g.updatedAtMs || 0),
          updatedBy: String(g.updatedBy || ''),
        }))
    : [];
  return {
    artistCode,
    items,
    updatedAtMs: Number(raw?.updatedAtMs || 0),
    updatedBy: String(raw?.updatedBy || ''),
  };
}

function getEffectiveBandForChecklist(docData, scheduleItem) {
  return docData?.gearArtistCode || resolveWikiArtistCode(scheduleItem) || '';
}

function getTargetGearItemsForChecklist(docData, wikiDoc) {
  const allGear = Array.isArray(wikiDoc?.items) ? wikiDoc.items : [];
  const excluded = new Set(docData?.gearExcludedIds || []);
  return allGear.filter((g) => !excluded.has(g.id));
}

function buildSummaryFromDoc(docData, wikiDoc = null) {
  const items = Array.isArray(docData?.items) ? docData.items : [];
  const files = Array.isArray(docData?.files) ? docData.files : [];
  const links = Array.isArray(docData?.links) ? docData.links : [];
  const packedKeys = Object.keys(docData?.gearPacked || {});
  const returnedKeys = Object.keys(docData?.gearReturned || {});
  const excludedLen = Array.isArray(docData?.gearExcludedIds) ? docData.gearExcludedIds.length : 0;

  let gearTotal = 0;
  let gearDone = 0;
  if (wikiDoc && Array.isArray(wikiDoc.items)) {
    const targets = getTargetGearItemsForChecklist(docData, wikiDoc);
    gearTotal = targets.length;
    gearDone = targets.filter((g) => Boolean(docData?.gearPacked?.[g.id]?.done)).length;
  } else {
    gearDone = packedKeys.length;
    gearTotal = packedKeys.length;
  }

  const total = items.length;
  const done = items.filter((it) => it.done).length;
  if (
    total === 0 &&
    files.length === 0 &&
    links.length === 0 &&
    packedKeys.length === 0 &&
    returnedKeys.length === 0 &&
    excludedLen === 0 &&
    !docData?.gearArtistCode
  ) {
    return null;
  }
  return {
    done,
    total,
    gearDone,
    gearTotal,
    fileCount: files.length,
    linkCount: links.length,
    presetKey: String(docData?.presetKey || ''),
    updatedAtMs: Number(docData?.updatedAtMs || Date.now()),
  };
}

export function getChecklistSummaryForSchedule(scheduleId) {
  if (!scheduleId || !state.checklistIndex) return null;
  return state.checklistIndex[scheduleId] || null;
}

export function syncScheduleModalChecklistButton(scheduleId) {
  const btn = $('btnOpenScheduleChecklist');
  if (!btn) return;
  const user = getEffectiveUser();
  const item = findScheduleById(scheduleId);
  const show = Boolean(isChecklistAdminUser(user) && item && !isInfoOnly(item));
  btn.classList.toggle('hidden', !show);
  if (!show) return;

  btn.dataset.openChecklist = item.id;
  const sum = getChecklistSummaryForSchedule(item.id);
  const badgeEl = btn.querySelector('[data-sch-cl-badge]');
  if (badgeEl) {
    const combTotal = (sum?.total || 0) + (sum?.gearTotal || 0);
    const combDone = (sum?.done || 0) + (sum?.gearDone || 0);
    if (sum && combTotal > 0) {
      badgeEl.textContent = `${combDone}/${combTotal}`;
      badgeEl.classList.remove('hidden');
      badgeEl.classList.toggle('is-done', combDone === combTotal);
    } else if (sum && (sum.fileCount > 0 || sum.linkCount > 0)) {
      badgeEl.textContent = `파일 ${sum.fileCount + sum.linkCount}`;
      badgeEl.classList.remove('hidden', 'is-done');
    } else {
      badgeEl.textContent = '';
      badgeEl.classList.add('hidden');
      badgeEl.classList.remove('is-done');
    }
  }
}

// =========================================================
// Firestore 실시간 구독 (총괄 관리자 전용 · 온디맨드)
// =========================================================
export function ensureChecklistIndexSubscribed() {
  if (!state.authUser || !isChecklistAdminUser()) return;

  if (!state.checklistIndexUnsub) {
    const idxRef = doc(db, 'app_settings', CHECKLIST_INDEX_DOC);
    state.checklistIndexUnsub = onSnapshot(
      idxRef,
      (snap) => {
        const raw = snap.exists() ? snap.data()?.entries : null;
        state.checklistIndex = raw && typeof raw === 'object' ? { ...raw } : {};
        if (state.activeTab === 'checklist' && state.checklistSubView === 'schedules') {
          renderChecklistTab();
        }
        const openSchId = $('schId')?.value || '';
        if (openSchId && !$('scheduleModal')?.classList.contains('hidden')) {
          syncScheduleModalChecklistButton(openSchId);
        }
      },
      (err) => console.warn('checklist_index 구독 오류:', err?.code || err?.message)
    );
  }

  if (!state.gearWikiIndexUnsub) {
    const wikiIdxRef = doc(db, 'app_settings', GEAR_WIKI_INDEX_DOC);
    state.gearWikiIndexUnsub = onSnapshot(
      wikiIdxRef,
      (snap) => {
        const raw = snap.exists() ? snap.data()?.counts : null;
        state.gearWikiIndex = raw && typeof raw === 'object' ? { ...raw } : {};
        if (state.activeTab === 'checklist' && state.checklistSubView === 'wiki') {
          renderChecklistTab();
        }
      },
      (err) => console.warn('gear_wiki_index 구독 오류:', err?.code || err?.message)
    );
  }
}

export function ensureGearWikiBandSubscribed(artistCode) {
  if (!artistCode || !state.authUser || !isChecklistAdminUser()) return;
  if (!state.gearWikiUnsubs) state.gearWikiUnsubs = {};
  if (!state.gearWikiByArtist) state.gearWikiByArtist = {};
  if (state.gearWikiUnsubs[artistCode]) return;

  const ref = doc(db, 'app_settings', safeWikiDocId(artistCode));
  state.gearWikiUnsubs[artistCode] = onSnapshot(
    ref,
    (snap) => {
      state.gearWikiByArtist[artistCode] = snap.exists()
        ? normalizeGearWikiDoc(snap.data(), artistCode)
        : normalizeGearWikiDoc(null, artistCode);
      if (state.activeTab === 'checklist' && state.checklistSubView === 'wiki' && state.gearWikiArtist === artistCode) {
        renderChecklistTab();
      }
      if (state.activeChecklistScheduleId && !$('checklistModal')?.classList.contains('hidden')) {
        const sch = findScheduleById(state.activeChecklistScheduleId);
        if (getEffectiveBandForChecklist(state.activeChecklistDoc, sch) === artistCode) {
          renderChecklistModalBody(false);
        }
      }
    },
    (err) => console.warn(`gear_wiki(${artistCode}) 구독 오류:`, err?.code || err?.message)
  );
}

export function unsubscribeActiveChecklist() {
  if (state.activeChecklistUnsub) {
    try { state.activeChecklistUnsub(); } catch (_) {}
    state.activeChecklistUnsub = null;
  }
  state.activeChecklistScheduleId = '';
  state.activeChecklistDoc = null;
  checklistGearPhase = 'pack';
  checklistGearFilter = 'all';
  checklistGearEditTargets = false;
}

export function cleanupAllChecklistListeners() {
  unsubscribeActiveChecklist();
  if (state.checklistIndexUnsub) {
    try { state.checklistIndexUnsub(); } catch (_) {}
    state.checklistIndexUnsub = null;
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
}

// =========================================================
// 저장 함수 (체크리스트 & 밴드별 악기 위키)
// =========================================================
async function persistChecklistDoc(nextDoc, logActionText = '') {
  if (!isChecklistAdminUser()) return false;
  const schId = nextDoc?.scheduleId;
  if (!schId) return false;

  const actor = getRealStaffProfile() || getEffectiveUser();
  const payload = {
    ...nextDoc,
    updatedAtMs: Date.now(),
    updatedBy: actor?.name || 'ADMIN',
  };

  const docBytes = estimateBytes(payload);
  if (docBytes > MAX_DOC_BYTES) {
    showToast(`문서 용량 한도(850KB)를 초과했습니다. (현재 ${formatKbLabel(docBytes)}) 대용량 파일은 링크 첨부를 이용해 주세요.`, 'warn', 4200);
    return false;
  }

  const sch = findScheduleById(schId);
  const bandCode = getEffectiveBandForChecklist(payload, sch);
  const wikiDoc = bandCode ? (state.gearWikiByArtist?.[bandCode] || null) : null;

  state.activeChecklistDoc = payload;
  const nextSummary = buildSummaryFromDoc(payload, wikiDoc);
  const nextIndex = { ...(state.checklistIndex || {}) };
  if (nextSummary) nextIndex[schId] = nextSummary;
  else delete nextIndex[schId];
  state.checklistIndex = nextIndex;

  renderChecklistModalBody(false);
  if (state.activeTab === 'checklist' && state.checklistSubView === 'schedules') renderChecklistTab();
  syncScheduleModalChecklistButton(schId);

  try {
    const docRef = doc(db, 'app_settings', `checklist_${schId}`);
    if (!nextSummary) {
      await deleteDoc(docRef);
    } else {
      await setDoc(docRef, { ...payload, updatedAt: serverTimestamp() });
    }
    await setDoc(
      doc(db, 'app_settings', CHECKLIST_INDEX_DOC),
      { entries: nextIndex, updatedAt: serverTimestamp() },
      { merge: true }
    );
    if (logActionText) {
      const schLabel = sch ? `${sch.date} ${formatDisplayTitle(sch)}` : schId;
      writeLog('현장 체크리스트', `${schLabel} · ${logActionText}`);
    }
    return true;
  } catch (err) {
    console.error('체크리스트 저장 실패:', err);
    showToast(`체크리스트 저장 실패: ${err?.code || err?.message || '권한 오류'}`, 'danger', 4200);
    return false;
  }
}

async function persistGearWikiDoc(artistCode, nextItems, logActionText = '') {
  if (!isChecklistAdminUser() || !artistCode) return false;
  const actor = getRealStaffProfile() || getEffectiveUser();
  const payload = {
    artistCode,
    items: nextItems,
    updatedAtMs: Date.now(),
    updatedBy: actor?.name || 'ADMIN',
  };

  const docBytes = estimateBytes(payload);
  if (docBytes > MAX_DOC_BYTES) {
    showToast(
      `해당 밴드 악기 위키 용량 한도(850KB)를 초과했습니다. (현재 ${formatKbLabel(docBytes)}) 불필요한 이미지를 정리해 주세요.`,
      'warn',
      4500
    );
    return false;
  }

  if (!state.gearWikiByArtist) state.gearWikiByArtist = {};
  state.gearWikiByArtist[artistCode] = payload;
  const nextCounts = { ...(state.gearWikiIndex || {}) };
  if (nextItems.length > 0) nextCounts[artistCode] = nextItems.length;
  else delete nextCounts[artistCode];
  state.gearWikiIndex = nextCounts;

  if (state.activeTab === 'checklist') renderChecklistTab();
  if (state.activeChecklistScheduleId && !$('checklistModal')?.classList.contains('hidden')) {
    renderChecklistModalBody(false);
  }

  try {
    const ref = doc(db, 'app_settings', safeWikiDocId(artistCode));
    await setDoc(ref, { ...payload, updatedAt: serverTimestamp() });
    await setDoc(
      doc(db, 'app_settings', GEAR_WIKI_INDEX_DOC),
      { counts: nextCounts, updatedAt: serverTimestamp() },
      { merge: true }
    );
    if (logActionText) {
      writeLog('악기 위키', `${getArtistDisplayName(artistCode)} · ${logActionText}`);
    }
    return true;
  } catch (err) {
    console.error('악기 위키 저장 실패:', err);
    showToast(`악기 위키 저장 실패: ${err?.code || err?.message || '권한 오류'}`, 'danger', 4200);
    return false;
  }
}

// =========================================================
// 이미지 압축 (안내 파일용 1280px / 악기 위키 카드용 600px 초경량 고선명)
// =========================================================
function compressImageToDataUrl(file, { maxDim = 1280, startQuality = 0.76, targetBytes = 190 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('지원하지 않는 이미지 형식입니다. (JPG/PNG/WEBP 권장)'));
      img.onload = () => {
        try {
          const tryEncode = (dim, quality) => {
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (w > dim || h > dim) {
              if (w >= h) {
                h = Math.round((h * dim) / w);
                w = dim;
              } else {
                w = Math.round((w * dim) / h);
                h = dim;
              }
            }
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, w);
            canvas.height = Math.max(1, h);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            return canvas.toDataURL('image/jpeg', quality);
          };

          let dataUrl = tryEncode(maxDim, startQuality);
          const maxLen = Math.round((targetBytes * 4) / 3);
          if (dataUrl.length > maxLen) {
            dataUrl = tryEncode(Math.round(maxDim * 0.82), Math.max(0.55, startQuality - 0.14));
          }
          if (dataUrl.length > maxLen) {
            dataUrl = tryEncode(Math.round(maxDim * 0.68), 0.5);
          }
          resolve({
            dataUrl,
            mime: 'image/jpeg',
            sizeBytes: Math.round((dataUrl.length * 3) / 4),
          });
        } catch (err) {
          reject(err);
        }
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function readSmallPdfToDataUrl(file) {
  return new Promise((resolve, reject) => {
    if (file.size > MAX_PDF_RAW_BYTES) {
      reject(new Error(`PDF는 ${Math.round(MAX_PDF_RAW_BYTES / 1024)}KB 이하만 직접 첨부할 수 있습니다. 대용량 PDF는 구글 드라이브·다우오피스 링크로 첨부해 주세요.`));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('PDF 파일을 읽지 못했습니다.'));
    reader.onload = () => {
      resolve({
        dataUrl: String(reader.result || ''),
        mime: 'application/pdf',
        sizeBytes: file.size,
      });
    };
    reader.readAsDataURL(file);
  });
}

function openPdfFromDataUrl(dataUrl, filename = 'guide.pdf') {
  try {
    const parts = String(dataUrl || '').split(',');
    if (parts.length < 2) return;
    const binStr = atob(parts[1]);
    const bytes = new Uint8Array(binStr.length);
    for (let i = 0; i < binStr.length; i++) bytes[i] = binStr.charCodeAt(i);
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const win = window.open(url, '_blank', 'noopener,noreferrer');
    if (!win) {
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => {
      try { URL.revokeObjectURL(url); } catch (_) {}
    }, 60000);
  } catch (_) {
    showToast('PDF를 여는 중 오류가 발생했습니다.', 'warn');
  }
}

function openChecklistImagePreview(srcUrl, titleText = '현장 안내 이미지', downloadName = 'image.jpg') {
  if (!srcUrl) return;
  const imgEl = $('clImgPreviewTarget');
  const titleEl = $('clImgPreviewTitle');
  const dlEl = $('clImgPreviewDownload');
  if (titleEl) titleEl.textContent = titleText;
  if (imgEl) imgEl.src = srcUrl;
  if (dlEl) {
    dlEl.href = srcUrl;
    dlEl.download = downloadName;
  }
  openModal('checklistImgPreviewModal');
}

// =========================================================
// 탭 렌더링: [일정 체크리스트] | [밴드별 악기 위키]
// =========================================================
export function renderChecklistTab() {
  if (!isChecklistAdminUser()) return;
  ensureChecklistIndexSubscribed();
  syncAllMonthLabels();

  const subView = state.checklistSubView === 'wiki' ? 'wiki' : 'schedules';
  state.checklistSubView = subView;

  document.querySelectorAll('[data-cl-subview]').forEach((b) => {
    b.classList.toggle('active', b.dataset.clSubview === subView);
  });
  $('clTabMonthNav')?.classList.toggle('hidden', subView === 'wiki');
  $('btnAddGearWikiTop')?.classList.toggle('hidden', subView !== 'wiki');

  if (subView === 'wiki') {
    renderGearWikiTabBody();
  } else {
    renderChecklistSchedulesTabBody();
  }
}

function renderChecklistSchedulesTabBody() {
  const ym = ymKey(state.year, state.month);
  const todayStr = getTodayKstStr();
  const visible = getVisibleSchedules()
    .filter((s) => !isCancelledSchedule(s) && s.visibility !== 'private' && !isInfoOnly(s) && (s.date || '').startsWith(ym))
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));

  const idxMap = state.checklistIndex || {};
  let withChecklistCnt = 0;
  let incompleteCnt = 0;
  for (const s of visible) {
    const sum = idxMap[s.id];
    if (sum) {
      withChecklistCnt++;
      const cTot = (sum.total || 0) + (sum.gearTotal || 0);
      const cDone = (sum.done || 0) + (sum.gearDone || 0);
      if (cTot > 0 && cDone < cTot) incompleteCnt++;
    }
  }

  const filterMode = state.checklistFilter || 'all';
  const barEl = $('checklistFilterBar');
  if (barEl) {
    barEl.innerHTML = `
      <div class="cl-tab-filter-chips">
        <button type="button" class="chip ${filterMode === 'all' ? 'active' : ''}" data-cl-tab-filter="all">전체 일정 (${visible.length})</button>
        <button type="button" class="chip ${filterMode === 'started' ? 'active' : ''}" data-cl-tab-filter="started">작성됨 (${withChecklistCnt})</button>
        <button type="button" class="chip warn ${filterMode === 'incomplete' ? 'active' : ''}" data-cl-tab-filter="incomplete">진행 중 (${incompleteCnt})</button>
      </div>
      <span class="cl-admin-beta-pill">총괄 관리자 테스트 전용</span>
    `;
  }

  const filtered = visible.filter((s) => {
    const sum = idxMap[s.id];
    if (filterMode === 'started') return Boolean(sum);
    if (filterMode === 'incomplete') {
      const cTot = (sum?.total || 0) + (sum?.gearTotal || 0);
      const cDone = (sum?.done || 0) + (sum?.gearDone || 0);
      return Boolean(sum && cTot > 0 && cDone < cTot);
    }
    return true;
  });

  const listEl = $('checklistTabList');
  if (!listEl) return;

  if (filtered.length === 0) {
    listEl.innerHTML = `
      <div class="grouped-empty-state">
        ${filterMode === 'all' ? '선택 월에 대상 스케줄이 없습니다.' : '해당 조건의 체크리스트 일정이 없습니다.'}
      </div>
    `;
    return;
  }

  listEl.innerHTML = filtered
    .map((s) => {
      const theme = getArtistTheme(s);
      const sum = idxMap[s.id];
      const isPast = Boolean(s.date && s.date < todayStr);
      const total = (sum?.total || 0) + (sum?.gearTotal || 0);
      const done = (sum?.done || 0) + (sum?.gearDone || 0);
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const fileCnt = (sum?.fileCount || 0) + (sum?.linkCount || 0);
      const presetLbl = sum?.presetKey && CHECKLIST_PRESETS[sum.presetKey] ? CHECKLIST_PRESETS[sum.presetKey].label : '';
      const gearBadge = sum && sum.gearTotal > 0
        ? `<span class="cl-gear-count-pill ${sum.gearDone === sum.gearTotal ? 'is-done' : ''}">악기 ${sum.gearDone}/${sum.gearTotal}</span>`
        : '';

      const statusBadge = sum
        ? total > 0
          ? `<span class="cl-progress-pill ${done === total ? 'is-done' : 'is-active'}">${done}/${total} (${pct}%)</span>`
          : '<span class="cl-progress-pill is-active">안내 파일 등록됨</span>'
        : '<span class="cl-progress-pill is-empty">미작성</span>';

      return `
        <button type="button" class="cl-tab-card ${isPast ? 'is-past' : ''}" style="--accent:${theme.accent};--row-bg:${theme.bg};" data-open-checklist="${esc(s.id)}">
          <div class="cl-tab-card-top">
            <div class="cl-tab-card-meta">
              ${dateBadgeHtml(s.date, true)}
              <span class="cl-tab-card-time">${esc(timeLabel(s))}</span>
              ${presetLbl ? `<span class="cl-preset-mini">${esc(presetLbl)}</span>` : ''}
            </div>
            <div class="cl-tab-card-badges">
              ${gearBadge}
              ${fileCnt > 0 ? `<span class="cl-file-count-pill">안내 ${fileCnt}</span>` : ''}
              ${statusBadge}
            </div>
          </div>
          <div class="cl-tab-card-title">${esc(formatDisplayTitle(s))}</div>
          ${s.location ? `<div class="cl-tab-card-loc">${esc(s.location)}</div>` : ''}
          ${total > 0 ? `<div class="cl-tab-bar"><div class="cl-tab-bar-fill ${done === total ? 'is-done' : ''}" style="width:${pct}%"></div></div>` : ''}
        </button>
      `;
    })
    .join('');
}

function renderGearWikiTabBody() {
  const bands = getWikiBandList();
  if (!state.gearWikiArtist || !bands.some((b) => b.code === state.gearWikiArtist)) {
    state.gearWikiArtist = bands[0]?.code || 'TCD';
  }
  const activeCode = state.gearWikiArtist;
  ensureGearWikiBandSubscribed(activeCode);

  const countsMap = state.gearWikiIndex || {};
  const wikiDoc = state.gearWikiByArtist?.[activeCode] || null;
  const isLoaded = Boolean(wikiDoc);
  const allItems = wikiDoc?.items || [];
  const catFilter = state.gearWikiCategory || 'all';
  const filteredItems = catFilter === 'all' ? allItems : allItems.filter((g) => g.category === catFilter);
  const usedBytes = wikiDoc ? estimateBytes(wikiDoc) : 0;

  const barEl = $('checklistFilterBar');
  if (barEl) {
    const bandChipsHtml = bands
      .map((b) => {
        const cnt = Number(countsMap[b.code] || 0);
        const accent = getBandAccent(b.code);
        return `
          <button type="button" class="gw-band-chip ${b.code === activeCode ? 'active' : ''}" style="--band-accent:${accent};" data-gw-band="${esc(b.code)}">
            <span class="gw-band-dot" aria-hidden="true"></span>
            <span>${esc(b.label)}</span>
            ${cnt > 0 ? `<span class="gw-band-cnt">${cnt}</span>` : ''}
          </button>
        `;
      })
      .join('');

    barEl.innerHTML = `<div class="gw-band-strip">${bandChipsHtml}</div>`;
  }

  const listEl = $('checklistTabList');
  if (!listEl) return;

  const bandLabel = getArtistDisplayName(activeCode);
  const catChipsHtml = [
    `<button type="button" class="gw-cat-chip ${catFilter === 'all' ? 'active' : ''}" data-gw-cat="all">전체 (${allItems.length})</button>`,
    ...GEAR_CATEGORIES.map((c) => {
      const cnt = allItems.filter((g) => g.category === c.key).length;
      if (cnt === 0 && catFilter !== c.key) return '';
      return `<button type="button" class="gw-cat-chip ${catFilter === c.key ? 'active' : ''}" data-gw-cat="${esc(c.key)}">${esc(c.label)} (${cnt})</button>`;
    }),
  ].join('');

  const cardsHtml = !isLoaded
    ? '<div class="grouped-empty-state">악기 위키 불러오는 중...</div>'
    : filteredItems.length === 0
      ? `
        <div class="gw-empty-box">
          <div class="gw-empty-ico">${GEAR_PLACEHOLDER_SVG}</div>
          <div class="gw-empty-title">${esc(bandLabel)} 등록된 악기·장비가 없습니다</div>
          <div class="gw-empty-sub">악기·케이스 사진을 등록해 두면, ${esc(bandLabel)} 일정 체크리스트에서 이미지를 보며 바로 체크할 수 있습니다.</div>
          <button type="button" class="btn btn-primary btn-sm" data-gw-open-add="${esc(activeCode)}">+ 첫 악기·장비 등록하기</button>
        </div>
      `
      : `
        <div class="gw-card-grid">
          ${filteredItems
            .map((g) => {
              const catLbl = GEAR_CAT_LABEL_MAP.get(g.category) || '기타';
              const thumbHtml = g.photoDataUrl
                ? `<img src="${g.photoDataUrl}" alt="${esc(g.name)}" loading="lazy" /><button type="button" class="gw-zoom-btn" data-gw-zoom-id="${esc(g.id)}" data-gw-zoom-band="${esc(activeCode)}" title="사진 크게 보기" aria-label="사진 크게 보기">${ZOOM_ICON_SVG}</button>`
                : `<div class="gw-photo-empty">${GEAR_PLACEHOLDER_SVG}<span>사진 미등록</span></div>`;
              return `
                <div class="gw-card">
                  <div class="gw-photo-box">
                    ${thumbHtml}
                    <span class="gw-cat-badge">${esc(catLbl)}</span>
                    ${g.isDefault ? '<span class="gw-default-badge">필수</span>' : ''}
                  </div>
                  <div class="gw-card-body">
                    <div class="gw-card-name">${esc(g.name)}</div>
                    ${g.owner ? `<div class="gw-card-owner">담당 · ${esc(g.owner)}</div>` : ''}
                    ${g.caseNote ? `<div class="gw-card-note">${esc(g.caseNote)}</div>` : ''}
                  </div>
                  <div class="gw-card-foot">
                    <button type="button" class="gw-foot-btn" data-gw-edit="${esc(g.id)}" data-gw-band-code="${esc(activeCode)}">수정</button>
                    <button type="button" class="gw-foot-btn is-danger" data-gw-del="${esc(g.id)}" data-gw-band-code="${esc(activeCode)}">삭제</button>
                  </div>
                </div>
              `;
            })
            .join('')}
        </div>
      `;

  listEl.innerHTML = `
    <div class="gw-toolbar-row">
      <div class="gw-cat-chips">${catChipsHtml}</div>
      <div class="gw-toolbar-right">
        <span class="cl-attach-cap" title="밴드당 약 20~25개 고선명 사진 저장 가능">${formatKbLabel(usedBytes)} / 850KB</span>
        <button type="button" class="btn btn-primary btn-sm" data-gw-open-add="${esc(activeCode)}">+ ${esc(bandLabel)} 악기 추가</button>
      </div>
    </div>
    ${cardsHtml}
  `;
}

// =========================================================
// 악기 위키 등록 / 수정 모달 (#gearWikiEditModal)
// =========================================================
export function openGearWikiEditModal(artistCode, gearId = '') {
  if (!isChecklistAdminUser()) return;
  const bands = getWikiBandList();
  const targetCode = artistCode || state.gearWikiArtist || bands[0]?.code || 'TCD';
  ensureGearWikiBandSubscribed(targetCode);

  const wikiDoc = state.gearWikiByArtist?.[targetCode];
  const existing = gearId ? (wikiDoc?.items || []).find((g) => g.id === gearId) : null;
  pendingGearPhotoData = null;

  $('gwEditId').value = existing?.id || '';
  const bandSel = $('gwEditBand');
  if (bandSel) {
    const list = bands.some((b) => b.code === targetCode)
      ? bands
      : [{ code: targetCode, label: getArtistDisplayName(targetCode) }, ...bands];
    bandSel.innerHTML = list
      .map((b) => `<option value="${esc(b.code)}" ${b.code === targetCode ? 'selected' : ''}>${esc(b.label)}</option>`)
      .join('');
    bandSel.disabled = Boolean(existing);
  }
  $('gwEditModalTitle').textContent = existing ? '악기 · 장비 정보 수정' : '새 악기 · 장비 등록';
  $('gwEditName').value = existing?.name || '';
  $('gwEditCategory').value = existing?.category || 'guitar';
  $('gwEditOwner').value = existing?.owner || '';
  $('gwEditCaseNote').value = existing?.caseNote || '';
  $('gwEditDefault').checked = existing ? existing.isDefault !== false : true;

  renderGearEditPhotoPreview(existing?.photoDataUrl || '');
  openModal('gearWikiEditModal');
  const modalEl = document.querySelector('#gearWikiEditModal .modal');
  if (modalEl) modalEl.scrollTop = 0;
  setTimeout(() => $('gwEditName')?.focus(), 60);
}

function renderGearEditPhotoPreview(dataUrl) {
  const previewBox = $('gwEditPhotoPreview');
  const clearBtn = $('btnGwClearPhoto');
  if (!previewBox) return;
  if (dataUrl) {
    previewBox.innerHTML = `<img src="${dataUrl}" alt="악기 사진 미리보기" />`;
    previewBox.classList.add('has-photo');
    clearBtn?.classList.remove('hidden');
  } else {
    previewBox.innerHTML = `${GEAR_PLACEHOLDER_SVG}<span>사진을 선택하거나 촬영해 주세요<br/><small>자동 압축되어 빠르게 저장됩니다</small></span>`;
    previewBox.classList.remove('has-photo');
    clearBtn?.classList.add('hidden');
  }
}

async function handleGearEditSubmit(e) {
  e.preventDefault();
  if (!isChecklistAdminUser()) return;
  const artistCode = $('gwEditBand')?.value || state.gearWikiArtist || '';
  const editId = $('gwEditId')?.value || '';
  const name = String($('gwEditName')?.value || '').trim();
  const category = $('gwEditCategory')?.value || 'etc';
  const owner = String($('gwEditOwner')?.value || '').trim();
  const caseNote = String($('gwEditCaseNote')?.value || '').trim();
  const isDefault = Boolean($('gwEditDefault')?.checked);

  if (!artistCode || !name) {
    showToast('밴드와 악기·장비 이름을 입력해 주세요.', 'warn');
    $('gwEditName')?.focus();
    return;
  }

  const saveBtn = $('btnSaveGearWiki');
  if (saveBtn) saveBtn.disabled = true;
  try {
    const curItems = [...(state.gearWikiByArtist?.[artistCode]?.items || [])];
    const existing = editId ? curItems.find((g) => g.id === editId) : null;
    const actor = getRealStaffProfile() || getEffectiveUser();

    let photoDataUrl = existing?.photoDataUrl || '';
    let photoSizeBytes = existing?.photoSizeBytes || 0;
    if (pendingGearPhotoData?.cleared) {
      photoDataUrl = '';
      photoSizeBytes = 0;
    } else if (pendingGearPhotoData?.dataUrl) {
      photoDataUrl = pendingGearPhotoData.dataUrl;
      photoSizeBytes = pendingGearPhotoData.sizeBytes || 0;
    }

    const entry = {
      id: existing?.id || makeClId('gr'),
      name,
      category,
      owner,
      caseNote,
      isDefault,
      photoDataUrl,
      photoSizeBytes,
      updatedAtMs: Date.now(),
      updatedBy: actor?.name || 'ADMIN',
    };

    const nextItems = existing
      ? curItems.map((g) => (g.id === existing.id ? entry : g))
      : [...curItems, entry];

    const ok = await persistGearWikiDoc(artistCode, nextItems, existing ? `장비 수정 (${name})` : `장비 등록 (${name})`);
    if (ok) {
      pendingGearPhotoData = null;
      closeModal('gearWikiEditModal');
      showToast(existing ? '악기·장비 정보가 수정되었습니다.' : '새 악기·장비가 위키에 등록되었습니다.');
    }
  } finally {
    if (saveBtn) saveBtn.disabled = false;
  }
}

// =========================================================
// 일정별 체크리스트 모달 (#checklistModal) + 악기 이미지 체크 UI
// =========================================================
export function openChecklistModal(scheduleId) {
  if (!isChecklistAdminUser()) return;
  const item = findScheduleById(scheduleId);
  if (!item) {
    showToast('일정 정보를 찾을 수 없습니다.', 'warn');
    return;
  }

  ensureChecklistIndexSubscribed();
  unsubscribeActiveChecklist();
  state.activeChecklistScheduleId = item.id;
  state.activeChecklistDoc = createEmptyChecklistData(item.id);

  const detectedBand = resolveWikiArtistCode(item);
  if (detectedBand) ensureGearWikiBandSubscribed(detectedBand);

  const titleEl = $('checklistModalTitle');
  const subEl = $('checklistModalSub');
  if (titleEl) titleEl.textContent = formatDisplayTitle(item);
  if (subEl) {
    const dt = `${formatShortDateLabel(item.date)} · ${timeLabel(item)}`;
    subEl.textContent = item.location ? `${dt} · ${item.location}` : dt;
  }

  renderChecklistModalBody(true);
  openModal('checklistModal');
  const modalEl = document.querySelector('#checklistModal .modal');
  if (modalEl) modalEl.scrollTop = 0;

  const docRef = doc(db, 'app_settings', `checklist_${item.id}`);
  state.activeChecklistUnsub = onSnapshot(
    docRef,
    (snap) => {
      if (state.activeChecklistScheduleId !== item.id) return;
      state.activeChecklistDoc = snap.exists()
        ? normalizeChecklistDoc(snap.data(), item.id)
        : createEmptyChecklistData(item.id);
      const effBand = getEffectiveBandForChecklist(state.activeChecklistDoc, item);
      if (effBand) ensureGearWikiBandSubscribed(effBand);
      renderChecklistModalBody(false);
    },
    (err) => {
      console.warn('체크리스트 로드 오류:', err?.code || err?.message);
      renderChecklistModalBody(false);
    }
  );
}

function buildChecklistGearSectionHtml(data, scheduleItem) {
  const bandCode = getEffectiveBandForChecklist(data, scheduleItem);
  const bands = getWikiBandList();
  const bandLabel = bandCode ? getArtistDisplayName(bandCode) : '';
  const wikiDoc = bandCode ? state.gearWikiByArtist?.[bandCode] : null;
  const allGear = wikiDoc?.items || [];
  const excludedSet = new Set(data.gearExcludedIds || []);
  const targetGear = allGear.filter((g) => !excludedSet.has(g.id));

  const packDoneCnt = targetGear.filter((g) => Boolean(data.gearPacked?.[g.id]?.done)).length;
  const returnDoneCnt = targetGear.filter((g) => Boolean(data.gearReturned?.[g.id]?.done)).length;
  const activeMap = checklistGearPhase === 'return' ? (data.gearReturned || {}) : (data.gearPacked || {});
  const activeDoneCnt = checklistGearPhase === 'return' ? returnDoneCnt : packDoneCnt;
  const activeTodoCnt = Math.max(0, targetGear.length - activeDoneCnt);

  const bandSelectHtml = `
    <select class="cl-gear-band-select" data-cl-gear-band-sel="1" aria-label="악기 위키 밴드 선택">
      <option value="">밴드 선택</option>
      ${bands
        .map((b) => `<option value="${esc(b.code)}" ${b.code === bandCode ? 'selected' : ''}>${esc(b.label)}</option>`)
        .join('')}
    </select>
  `;

  if (!bandCode) {
    return `
      <div class="cl-gear-section">
        <div class="cl-gear-head">
          <div class="cl-gear-head-left">
            <span class="cl-gear-title">악기 · 장비 이미지 체크</span>
            ${bandSelectHtml}
          </div>
        </div>
        <div class="cl-attach-empty">이 일정에 연결할 밴드를 선택하면 악기 위키 사진을 보며 바로 챙김 체크할 수 있습니다.</div>
      </div>
    `;
  }

  if (!wikiDoc) {
    return `
      <div class="cl-gear-section">
        <div class="cl-gear-head">
          <div class="cl-gear-head-left">
            <span class="cl-gear-title">${esc(bandLabel)} 악기 · 장비 이미지 체크</span>
          </div>
        </div>
        <div class="cl-attach-empty">악기 위키 불러오는 중...</div>
      </div>
    `;
  }

  if (allGear.length === 0) {
    return `
      <div class="cl-gear-section">
        <div class="cl-gear-head">
          <div class="cl-gear-head-left">
            <span class="cl-gear-title">${esc(bandLabel)} 악기 · 장비 이미지 체크</span>
            ${bandSelectHtml}
          </div>
          <button type="button" class="btn btn-primary btn-sm cl-gear-mini-btn" data-gw-open-add="${esc(bandCode)}">+ 악기 등록</button>
        </div>
        <div class="cl-attach-empty">아직 ${esc(bandLabel)} 악기 위키에 등록된 장비가 없습니다. 우측 <strong>+ 악기 등록</strong>으로 사진을 올려두면 매 공연마다 이미지를 보며 체크할 수 있습니다.</div>
      </div>
    `;
  }

  const listToRender = checklistGearEditTargets
    ? allGear
    : targetGear.filter((g) => {
        const isDone = Boolean(activeMap[g.id]?.done);
        if (checklistGearFilter === 'todo') return !isDone;
        if (checklistGearFilter === 'done') return isDone;
        return true;
      });

  const gridHtml = listToRender.length === 0
    ? `<div class="cl-gear-all-done">${
        checklistGearFilter === 'todo'
          ? (checklistGearPhase === 'return' ? '모든 악기·장비 철수 회수가 완료되었습니다! ✓' : '모든 악기·장비 챙김이 완료되었습니다! ✓')
          : '표시할 악기·장비가 없습니다.'
      }</div>`
    : `
      <div class="cl-gear-grid">
        ${listToRender
          .map((g) => {
            const catLbl = GEAR_CAT_LABEL_MAP.get(g.category) || '기타';
            const isExcluded = excludedSet.has(g.id);
            const rec = activeMap[g.id];
            const isChecked = Boolean(rec?.done);
            const photoHtml = g.photoDataUrl
              ? `<img src="${g.photoDataUrl}" alt="${esc(g.name)}" loading="lazy" />`
              : `<div class="cl-gear-no-photo">${GEAR_PLACEHOLDER_SVG}<span>사진 없음</span></div>`;
            const zoomBtnHtml = g.photoDataUrl
              ? `<button type="button" class="cl-gear-zoom-btn" data-gw-zoom-id="${esc(g.id)}" data-gw-zoom-band="${esc(bandCode)}" title="사진 크게 보기" aria-label="사진 크게 보기">${ZOOM_ICON_SVG}</button>`
              : '';

            if (checklistGearEditTargets) {
              return `
                <button type="button" class="cl-gear-card is-edit-mode ${isExcluded ? 'is-excluded' : 'is-included'}" data-cl-gear-toggle-exclude="${esc(g.id)}">
                  <div class="cl-gear-photo">
                    ${photoHtml}
                    <span class="cl-gear-cat-pill">${esc(catLbl)}</span>
                    <span class="cl-gear-target-pill ${isExcluded ? 'is-off' : 'is-on'}">${isExcluded ? '제외됨' : '이번 일정 포함'}</span>
                  </div>
                  <div class="cl-gear-info">
                    <div class="cl-gear-name">${esc(g.name)}</div>
                    ${g.owner || g.caseNote ? `<div class="cl-gear-sub">${esc([g.owner, g.caseNote].filter(Boolean).join(' · '))}</div>` : ''}
                  </div>
                </button>
              `;
            }

            const checkStamp = isChecked && rec?.by
              ? `${rec.by}${rec.at ? ` · ${formatShortTimestamp(rec.at)}` : ''}`
              : '';
            const statusText = checklistGearPhase === 'return' ? '회수 완료' : '챙김 완료';

            return `
              <div class="cl-gear-card ${isChecked ? 'is-checked' : ''}" role="button" tabindex="0" data-cl-gear-check="${esc(g.id)}" aria-pressed="${isChecked ? 'true' : 'false'}">
                <div class="cl-gear-photo">
                  ${photoHtml}
                  ${zoomBtnHtml}
                  <span class="cl-gear-cat-pill">${esc(catLbl)}</span>
                  <span class="cl-gear-check-badge ${isChecked ? 'is-on' : ''}">${isChecked ? `✓ ${statusText}` : ''}</span>
                </div>
                <div class="cl-gear-info">
                  <div class="cl-gear-name">${esc(g.name)}</div>
                  ${g.owner || g.caseNote ? `<div class="cl-gear-sub">${esc([g.owner, g.caseNote].filter(Boolean).join(' · '))}</div>` : ''}
                  ${checkStamp ? `<div class="cl-gear-stamp">${esc(checkStamp)}</div>` : ''}
                </div>
              </div>
            `;
          })
          .join('')}
      </div>
    `;

  const subBarHtml = checklistGearEditTargets
    ? `
      <div class="cl-gear-subbar is-edit-notice">
        <span>이번 일정에 챙길 악기만 탭해서 포함/제외하세요 (포함 ${targetGear.length}/${allGear.length})</span>
        <button type="button" class="btn btn-primary btn-sm cl-gear-mini-btn" data-cl-gear-edit-mode="0">선택 완료</button>
      </div>
    `
    : `
      <div class="cl-gear-subbar">
        <div class="cl-gear-phase-seg" role="tablist">
          <button type="button" class="cl-gear-phase-btn ${checklistGearPhase === 'pack' ? 'active' : ''}" data-cl-gear-phase="pack">출발 챙김 ${packDoneCnt}/${targetGear.length}</button>
          <button type="button" class="cl-gear-phase-btn ${checklistGearPhase === 'return' ? 'active' : ''}" data-cl-gear-phase="return">철수 회수 ${returnDoneCnt}/${targetGear.length}</button>
        </div>
        <div class="cl-gear-filter-seg">
          <button type="button" class="cl-gear-flt-btn ${checklistGearFilter === 'all' ? 'active' : ''}" data-cl-gear-filter="all">전체</button>
          <button type="button" class="cl-gear-flt-btn ${checklistGearFilter === 'todo' ? 'active' : ''}" data-cl-gear-filter="todo">미체크 ${activeTodoCnt}</button>
          <button type="button" class="cl-gear-flt-btn ${checklistGearFilter === 'done' ? 'active' : ''}" data-cl-gear-filter="done">완료 ${activeDoneCnt}</button>
        </div>
      </div>
    `;

  return `
    <div class="cl-gear-section">
      <div class="cl-gear-head">
        <div class="cl-gear-head-left">
          <span class="cl-gear-title">악기 · 장비 이미지 체크</span>
          ${bandSelectHtml}
        </div>
        <div class="cl-gear-head-actions">
          <button type="button" class="btn btn-sm cl-gear-mini-btn ${checklistGearEditTargets ? 'btn-primary' : ''}" data-cl-gear-edit-mode="${checklistGearEditTargets ? '0' : '1'}">${checklistGearEditTargets ? '완료' : '대상 선택'}</button>
          <button type="button" class="btn btn-sm cl-gear-mini-btn" data-gw-open-add="${esc(bandCode)}">+ 악기</button>
        </div>
      </div>
      ${subBarHtml}
      ${gridHtml}
    </div>
  `;
}

function renderChecklistModalBody(isLoading = false) {
  const body = $('checklistModalBody');
  if (!body) return;
  const data = state.activeChecklistDoc || createEmptyChecklistData(state.activeChecklistScheduleId);
  const scheduleItem = findScheduleById(state.activeChecklistScheduleId);

  if (isLoading) {
    body.innerHTML = '<div class="grouped-empty-state">체크리스트 불러오는 중...</div>';
    return;
  }

  const bandCode = getEffectiveBandForChecklist(data, scheduleItem);
  const wikiDoc = bandCode ? state.gearWikiByArtist?.[bandCode] : null;
  const targetGear = getTargetGearItemsForChecklist(data, wikiDoc);
  const gearTotal = targetGear.length;
  const gearDone = targetGear.filter((g) => Boolean(data.gearPacked?.[g.id]?.done)).length;

  const itemTotal = data.items.length;
  const itemDone = data.items.filter((it) => it.done).length;
  const total = itemTotal + gearTotal;
  const done = itemDone + gearDone;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const usedBytes = estimateBytes(data);
  const usedPct = Math.min(100, Math.round((usedBytes / MAX_DOC_BYTES) * 100));

  const presetBtnsHtml = Object.values(CHECKLIST_PRESETS)
    .map(
      (p) =>
        `<button type="button" class="cl-preset-btn ${data.presetKey === p.key ? 'active' : ''}" data-cl-apply-preset="${esc(p.key)}">${esc(p.label)}</button>`
    )
    .join('');

  const gearSectionHtml = buildChecklistGearSectionHtml(data, scheduleItem);

  const filesHtml = data.files.length > 0
    ? data.files
        .map((f) => {
          const isPdf = f.mime === 'application/pdf';
          if (isPdf) {
            return `
              <div class="cl-file-card is-pdf">
                <button type="button" class="cl-file-open-btn" data-cl-open-file="${esc(f.id)}">
                  <span class="cl-pdf-tag">PDF</span>
                  <span class="cl-file-name">${esc(f.name)}</span>
                  <span class="cl-file-size">${formatKbLabel(f.sizeBytes)}</span>
                </button>
                <button type="button" class="cl-item-del-btn" data-cl-del-file="${esc(f.id)}" aria-label="파일 삭제">×</button>
              </div>
            `;
          }
          return `
            <div class="cl-img-thumb-card">
              <button type="button" class="cl-img-thumb-btn" data-cl-open-file="${esc(f.id)}" title="${esc(f.name)}">
                <img src="${f.dataUrl}" alt="${esc(f.name)}" loading="lazy" />
                <span class="cl-img-caption">${esc(f.name)}</span>
              </button>
              <button type="button" class="cl-thumb-del-btn" data-cl-del-file="${esc(f.id)}" aria-label="이미지 삭제">×</button>
            </div>
          `;
        })
        .join('')
    : '';

  const linksHtml = data.links.length > 0
    ? data.links
        .map(
          (lk) => `
            <div class="cl-link-row">
              <a class="cl-link-anchor" href="${esc(lk.url)}" target="_blank" rel="noopener noreferrer">
                <span class="cl-link-tag">링크</span>
                <span class="cl-link-title">${esc(lk.title)}</span>
                <span class="cl-link-ext" aria-hidden="true">↗</span>
              </a>
              <button type="button" class="cl-item-del-btn" data-cl-del-link="${esc(lk.id)}" aria-label="링크 삭제">×</button>
            </div>
          `
        )
        .join('')
    : '';

  const stagesHtml = CHECKLIST_STAGES.map((st) => {
    const stItems = data.items.filter((it) => it.stage === st.key);
    const stDone = stItems.filter((it) => it.done).length;
    const rowsHtml = stItems.length > 0
      ? stItems
          .map((it) => {
            const metaText = it.done && it.checkedBy
              ? `${it.checkedBy}${it.checkedAtMs ? ` · ${formatShortTimestamp(it.checkedAtMs)}` : ''}`
              : '';
            return `
              <div class="cl-check-row ${it.done ? 'is-done' : ''}">
                <label class="cl-check-label">
                  <input type="checkbox" class="cl-checkbox" data-cl-toggle-item="${esc(it.id)}" ${it.done ? 'checked' : ''} />
                  <span class="cl-check-box" aria-hidden="true"></span>
                  <span class="cl-check-text-wrap">
                    <span class="cl-check-text">${esc(it.text)}</span>
                    ${metaText ? `<span class="cl-check-meta">${esc(metaText)}</span>` : ''}
                  </span>
                </label>
                <button type="button" class="cl-item-del-btn" data-cl-del-item="${esc(it.id)}" aria-label="항목 삭제">×</button>
              </div>
            `;
          })
          .join('')
      : '<div class="cl-stage-empty">등록된 체크 항목이 없습니다. 아래에서 추가하거나 상단 프리셋을 불러오세요.</div>';

    return `
      <div class="cl-stage-card" data-cl-stage="${esc(st.key)}">
        <div class="cl-stage-head">
          <span class="cl-stage-title">${esc(st.title)}</span>
          <span class="cl-stage-count ${stItems.length > 0 && stDone === stItems.length ? 'is-done' : ''}">${stDone}/${stItems.length}</span>
        </div>
        <div class="cl-stage-list">${rowsHtml}</div>
        <div class="cl-add-item-row">
          <input type="text" class="input cl-add-input" data-cl-add-input="${esc(st.key)}" placeholder="${esc(st.badge)} 항목 추가 후 Enter" maxlength="100" />
          <button type="button" class="btn btn-sm cl-add-btn" data-cl-add-btn="${esc(st.key)}">추가</button>
        </div>
      </div>
    `;
  }).join('');

  body.innerHTML = `
    <div class="cl-summary-bar">
      <div class="cl-summary-top">
        <span class="cl-summary-label">전체 진행률 <strong>${done} / ${total}</strong>${total > 0 ? ` (${pct}%)` : ''}${gearTotal > 0 ? ` · 악기 ${gearDone}/${gearTotal}` : ''}</span>
        <div class="cl-preset-row">
          <span class="cl-preset-lbl">프리셋</span>
          ${presetBtnsHtml}
        </div>
      </div>
      <div class="cl-progress-track"><div class="cl-progress-fill ${total > 0 && done === total ? 'is-done' : ''}" style="width:${pct}%"></div></div>
    </div>

    ${gearSectionHtml}

    <div class="cl-attach-section">
      <div class="cl-attach-head">
        <div class="cl-attach-head-left">
          <span class="cl-attach-title">현장 안내 파일 · 링크</span>
          <span class="cl-attach-cap" title="일정당 이미지·소용량 PDF 최대 5개 / 850KB">${formatKbLabel(usedBytes)} / 850KB</span>
        </div>
        <div class="cl-attach-actions">
          <label class="btn btn-sm cl-upload-btn ${data.files.length >= MAX_FILES_PER_SCHEDULE ? 'is-disabled' : ''}">
            <input type="file" id="clFileInput" accept="image/*,.pdf,application/pdf" multiple class="hidden" ${data.files.length >= MAX_FILES_PER_SCHEDULE ? 'disabled' : ''} />
            <span>+ 이미지·PDF</span>
          </label>
          <button type="button" class="btn btn-sm" data-cl-toggle-link-form="1">+ 드라이브 링크</button>
        </div>
      </div>
      <div id="clLinkFormBox" class="cl-link-form hidden">
        <input type="text" id="clLinkTitleInput" class="input cl-link-inp" placeholder="자료명 (예: 주차 안내도·큐시트 PDF)" maxlength="60" />
        <input type="url" id="clLinkUrlInput" class="input cl-link-inp" placeholder="구글 드라이브 · 다우오피스 링크 붙여넣기" />
        <button type="button" class="btn btn-primary btn-sm" data-cl-save-link="1">링크 추가</button>
      </div>
      ${filesHtml ? `<div class="cl-files-grid">${filesHtml}</div>` : ''}
      ${linksHtml ? `<div class="cl-links-list">${linksHtml}</div>` : ''}
      ${!filesHtml && !linksHtml ? '<div class="cl-attach-empty">운영측에서 전달받은 주차 안내도·타임테이블 이미지나 소용량 PDF(450KB 이하), 대용량 파일 링크를 첨부해 두세요.</div>' : ''}
      ${usedPct >= 75 ? '<div class="cl-cap-warn">저장 공간이 75% 이상 찼습니다. 대용량 PDF는 구글 드라이브 링크 첨부를 권장합니다.</div>' : ''}
    </div>

    <div class="cl-stages-wrap">${stagesHtml}</div>
  `;
}

// =========================================================
// 액션 핸들러
// =========================================================
async function handleApplyPreset(presetKey) {
  const preset = CHECKLIST_PRESETS[presetKey];
  const cur = state.activeChecklistDoc;
  if (!preset || !cur) return;

  if (cur.items.length > 0) {
    const ok = await showAppConfirm(
      `현재 체크 항목(${cur.items.length}개)을 '${preset.label}' 프리셋으로 교체할까요?\n(악기 체크 상태와 첨부 파일·링크는 그대로 유지됩니다.)`,
      { okText: '프리셋 교체', cancelText: '취소' }
    );
    if (!ok) return;
  }

  const nextItems = [];
  for (const st of CHECKLIST_STAGES) {
    const list = preset.stages[st.key] || [];
    for (const text of list) {
      nextItems.push({
        id: makeClId('it'),
        stage: st.key,
        text,
        done: false,
        checkedBy: '',
        checkedAtMs: 0,
      });
    }
  }
  const okSaved = await persistChecklistDoc(
    { ...cur, presetKey: preset.key, items: nextItems },
    `${preset.label} 프리셋 적용`
  );
  if (okSaved) showToast(`'${preset.label}' 체크리스트가 적용되었습니다.`);
}

async function handleAddStageItem(stageKey) {
  const cur = state.activeChecklistDoc;
  if (!cur) return;
  const inp = document.querySelector(`[data-cl-add-input="${stageKey}"]`);
  const text = String(inp?.value || '').trim();
  if (!text) {
    inp?.focus();
    return;
  }
  const nextItems = [
    ...cur.items,
    { id: makeClId('it'), stage: stageKey, text, done: false, checkedBy: '', checkedAtMs: 0 },
  ];
  const ok = await persistChecklistDoc({ ...cur, items: nextItems });
  if (ok) {
    const nextInp = document.querySelector(`[data-cl-add-input="${stageKey}"]`);
    if (nextInp) nextInp.focus();
  }
}

async function handleToggleGearCheck(gearId) {
  const cur = state.activeChecklistDoc;
  if (!cur || !gearId) return;
  const actor = getRealStaffProfile() || getEffectiveUser();
  const field = checklistGearPhase === 'return' ? 'gearReturned' : 'gearPacked';
  const nextMap = { ...(cur[field] || {}) };
  if (nextMap[gearId]?.done) {
    delete nextMap[gearId];
  } else {
    nextMap[gearId] = { done: true, by: actor?.name || 'ADMIN', at: Date.now() };
  }
  await persistChecklistDoc({ ...cur, [field]: nextMap });
}

async function handleFileUpload(fileList) {
  const cur = state.activeChecklistDoc;
  if (!cur || !fileList || fileList.length === 0) return;

  const actor = getRealStaffProfile() || getEffectiveUser();
  const nextFiles = [...cur.files];
  let addedCnt = 0;

  for (const file of Array.from(fileList)) {
    if (nextFiles.length >= MAX_FILES_PER_SCHEDULE) {
      showToast(`파일은 일정당 최대 ${MAX_FILES_PER_SCHEDULE}개까지 첨부할 수 있습니다.`, 'warn');
      break;
    }
    const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name || '');
    const isImg = String(file.type || '').startsWith('image/');
    if (!isPdf && !isImg) {
      showToast(`'${file.name}'은 지원하지 않는 형식입니다. 이미지 또는 PDF를 선택해 주세요.`, 'warn');
      continue;
    }
    try {
      const encoded = isPdf ? await readSmallPdfToDataUrl(file) : await compressImageToDataUrl(file);
      const entry = {
        id: makeClId('fl'),
        name: String(file.name || (isPdf ? '안내문.pdf' : '현장안내.jpg')),
        mime: encoded.mime,
        sizeBytes: encoded.sizeBytes,
        dataUrl: encoded.dataUrl,
        uploadedBy: actor?.name || 'ADMIN',
        uploadedAtMs: Date.now(),
      };
      const testBytes = estimateBytes({ ...cur, files: [...nextFiles, entry] });
      if (testBytes > MAX_DOC_BYTES) {
        showToast(`'${entry.name}' 추가 시 850KB 한도를 초과합니다. 대용량 자료는 드라이브 링크로 첨부해 주세요.`, 'warn', 4200);
        continue;
      }
      nextFiles.push(entry);
      addedCnt++;
    } catch (err) {
      showToast(err?.message || '파일 처리에 실패했습니다.', 'warn', 4200);
    }
  }

  if (addedCnt > 0) {
    const ok = await persistChecklistDoc({ ...cur, files: nextFiles }, `안내 파일 ${addedCnt}건 첨부`);
    if (ok) showToast(`현장 안내 파일 ${addedCnt}건이 첨부되었습니다.`);
  }
}

async function handleSaveLink() {
  const cur = state.activeChecklistDoc;
  if (!cur) return;
  const titleInp = $('clLinkTitleInput');
  const urlInp = $('clLinkUrlInput');
  const rawUrl = String(urlInp?.value || '').trim();
  if (!rawUrl) {
    showToast('링크 주소를 입력해 주세요.', 'warn');
    urlInp?.focus();
    return;
  }
  const safeUrl = /^https?:\/\//i.test(rawUrl) ? rawUrl : `https://${rawUrl}`;
  const title = String(titleInp?.value || '').trim() || safeUrl.replace(/^https?:\/\//i, '').slice(0, 42);
  const actor = getRealStaffProfile() || getEffectiveUser();
  const nextLinks = [
    ...cur.links,
    { id: makeClId('lk'), title, url: safeUrl, addedBy: actor?.name || 'ADMIN', addedAtMs: Date.now() },
  ];
  const ok = await persistChecklistDoc({ ...cur, links: nextLinks }, `안내 링크 추가 (${title})`);
  if (ok) showToast('현장 안내 링크가 추가되었습니다.');
}

async function handleCopyChecklistText() {
  const cur = state.activeChecklistDoc;
  const sch = findScheduleById(state.activeChecklistScheduleId);
  if (!cur || !sch) return;

  const lines = [`[현장 체크리스트] ${formatShortDateLabel(sch.date)} ${formatDisplayTitle(sch)}`];
  if (sch.location) lines.push(`장소: ${sch.location}`);

  const bandCode = getEffectiveBandForChecklist(cur, sch);
  const wikiDoc = bandCode ? state.gearWikiByArtist?.[bandCode] : null;
  const targetGear = getTargetGearItemsForChecklist(cur, wikiDoc);
  if (targetGear.length > 0) {
    lines.push('');
    lines.push(`■ ${getArtistDisplayName(bandCode)} 악기·장비 체크 (${checklistGearPhase === 'return' ? '철수 회수' : '출발 챙김'})`);
    const activeMap = checklistGearPhase === 'return' ? (cur.gearReturned || {}) : (cur.gearPacked || {});
    for (const g of targetGear) {
      const tag = g.owner ? ` (${g.owner})` : '';
      lines.push(`${activeMap[g.id]?.done ? '☑' : '☐'} ${g.name}${tag}`);
    }
  }

  for (const st of CHECKLIST_STAGES) {
    const stItems = cur.items.filter((it) => it.stage === st.key);
    if (stItems.length === 0) continue;
    lines.push('');
    lines.push(`■ ${st.title}`);
    for (const it of stItems) {
      lines.push(`${it.done ? '☑' : '☐'} ${it.text}`);
    }
  }
  if (cur.links.length > 0) {
    lines.push('');
    lines.push('■ 현장 안내 링크');
    for (const lk of cur.links) {
      lines.push(`- ${lk.title}: ${lk.url}`);
    }
  }
  const ok = await copyTextToClipboard(lines.join('\n'));
  showToast(ok ? '체크리스트 내용이 복사되었습니다.' : '복사에 실패했습니다.', ok ? 'default' : 'warn');
}

async function handleResetChecklist() {
  const cur = state.activeChecklistDoc;
  if (!cur) return;
  const hasAnything =
    cur.items.length > 0 ||
    cur.files.length > 0 ||
    cur.links.length > 0 ||
    Object.keys(cur.gearPacked || {}).length > 0 ||
    Object.keys(cur.gearReturned || {}).length > 0 ||
    (cur.gearExcludedIds || []).length > 0;
  if (!hasAnything) {
    showToast('초기화할 내용이 없습니다.');
    return;
  }
  const ok = await showAppConfirm('이 일정의 체크 항목, 악기 체크 상태, 첨부 파일·링크를 모두 초기화할까요?\n(밴드 악기 위키 원본 데이터는 삭제되지 않습니다.)', {
    okText: '초기화',
    cancelText: '취소',
    danger: true,
  });
  if (!ok) return;
  const cleared = createEmptyChecklistData(cur.scheduleId);
  const saved = await persistChecklistDoc(cleared, '체크리스트 초기화');
  if (saved) showToast('체크리스트가 초기화되었습니다.');
}

// =========================================================
// 전역 이벤트 바인딩
// =========================================================
export function bindChecklistEvents() {
  if (checklistEventsBound) return;
  checklistEventsBound = true;

  $('gearWikiEditForm')?.addEventListener('submit', handleGearEditSubmit);

  document.addEventListener('click', async (e) => {
    const subBtn = e.target.closest('[data-cl-subview]');
    if (subBtn) {
      state.checklistSubView = subBtn.dataset.clSubview === 'wiki' ? 'wiki' : 'schedules';
      renderChecklistTab();
      return;
    }

    if (e.target.closest('#btnAddGearWikiTop')) {
      openGearWikiEditModal(state.gearWikiArtist || '');
      return;
    }

    const bandBtn = e.target.closest('[data-gw-band]');
    if (bandBtn) {
      state.gearWikiArtist = bandBtn.dataset.gwBand || '';
      state.gearWikiCategory = 'all';
      renderChecklistTab();
      return;
    }

    const catBtn = e.target.closest('[data-gw-cat]');
    if (catBtn) {
      state.gearWikiCategory = catBtn.dataset.gwCat || 'all';
      renderChecklistTab();
      return;
    }

    const gwAddBtn = e.target.closest('[data-gw-open-add]');
    if (gwAddBtn) {
      e.stopPropagation();
      openGearWikiEditModal(gwAddBtn.dataset.gwOpenAdd || '');
      return;
    }

    const gwEditBtn = e.target.closest('[data-gw-edit]');
    if (gwEditBtn) {
      e.stopPropagation();
      openGearWikiEditModal(gwEditBtn.dataset.gwBandCode || state.gearWikiArtist, gwEditBtn.dataset.gwEdit);
      return;
    }

    const gwDelBtn = e.target.closest('[data-gw-del]');
    if (gwDelBtn) {
      e.stopPropagation();
      const bCode = gwDelBtn.dataset.gwBandCode || state.gearWikiArtist;
      const gId = gwDelBtn.dataset.gwDel;
      const curItems = state.gearWikiByArtist?.[bCode]?.items || [];
      const target = curItems.find((g) => g.id === gId);
      if (!target) return;
      const ok = await showAppConfirm(`'${target.name}'을(를) ${getArtistDisplayName(bCode)} 악기 위키에서 삭제할까요?`, {
        okText: '삭제',
        cancelText: '취소',
        danger: true,
      });
      if (!ok) return;
      const saved = await persistGearWikiDoc(bCode, curItems.filter((g) => g.id !== gId), `장비 삭제 (${target.name})`);
      if (saved) showToast('악기·장비가 삭제되었습니다.');
      return;
    }

    const gwZoomBtn = e.target.closest('[data-gw-zoom-id]');
    if (gwZoomBtn) {
      e.stopPropagation();
      const bCode = gwZoomBtn.dataset.gwZoomBand || state.gearWikiArtist;
      const gId = gwZoomBtn.dataset.gwZoomId;
      const g = (state.gearWikiByArtist?.[bCode]?.items || []).find((x) => x.id === gId);
      if (g?.photoDataUrl) {
        const title = g.owner ? `${g.name} (${g.owner})` : g.name;
        openChecklistImagePreview(g.photoDataUrl, title, `${g.name}.jpg`);
      }
      return;
    }

    if (e.target.closest('#btnGwClearPhoto')) {
      pendingGearPhotoData = { cleared: true };
      renderGearEditPhotoPreview('');
      return;
    }

    const openBtn = e.target.closest('[data-open-checklist]');
    if (openBtn) {
      e.stopPropagation();
      const schId = openBtn.dataset.openChecklist;
      if (schId) openChecklistModal(schId);
      return;
    }

    const filterBtn = e.target.closest('[data-cl-tab-filter]');
    if (filterBtn) {
      state.checklistFilter = filterBtn.dataset.clTabFilter || 'all';
      renderChecklistTab();
      return;
    }

    const gearPhaseBtn = e.target.closest('[data-cl-gear-phase]');
    if (gearPhaseBtn) {
      checklistGearPhase = gearPhaseBtn.dataset.clGearPhase === 'return' ? 'return' : 'pack';
      checklistGearFilter = 'all';
      renderChecklistModalBody(false);
      return;
    }

    const gearFltBtn = e.target.closest('[data-cl-gear-filter]');
    if (gearFltBtn) {
      checklistGearFilter = gearFltBtn.dataset.clGearFilter || 'all';
      renderChecklistModalBody(false);
      return;
    }

    const gearEditModeBtn = e.target.closest('[data-cl-gear-edit-mode]');
    if (gearEditModeBtn) {
      checklistGearEditTargets = gearEditModeBtn.dataset.clGearEditMode === '1';
      renderChecklistModalBody(false);
      return;
    }

    const gearExclBtn = e.target.closest('[data-cl-gear-toggle-exclude]');
    if (gearExclBtn) {
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const gId = gearExclBtn.dataset.clGearToggleExclude;
      const set = new Set(cur.gearExcludedIds || []);
      if (set.has(gId)) set.delete(gId);
      else set.add(gId);
      await persistChecklistDoc({ ...cur, gearExcludedIds: Array.from(set) });
      return;
    }

    const gearCheckCard = e.target.closest('[data-cl-gear-check]');
    if (gearCheckCard) {
      await handleToggleGearCheck(gearCheckCard.dataset.clGearCheck);
      return;
    }

    const presetBtn = e.target.closest('[data-cl-apply-preset]');
    if (presetBtn) {
      handleApplyPreset(presetBtn.dataset.clApplyPreset);
      return;
    }

    const addBtn = e.target.closest('[data-cl-add-btn]');
    if (addBtn) {
      handleAddStageItem(addBtn.dataset.clAddBtn);
      return;
    }

    const delItemBtn = e.target.closest('[data-cl-del-item]');
    if (delItemBtn) {
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const itemId = delItemBtn.dataset.clDelItem;
      await persistChecklistDoc({ ...cur, items: cur.items.filter((it) => it.id !== itemId) });
      return;
    }

    if (e.target.closest('[data-cl-toggle-link-form]')) {
      const box = $('clLinkFormBox');
      if (box) {
        const willOpen = box.classList.contains('hidden');
        box.classList.toggle('hidden', !willOpen);
        if (willOpen) $('clLinkTitleInput')?.focus();
      }
      return;
    }

    if (e.target.closest('[data-cl-save-link]')) {
      handleSaveLink();
      return;
    }

    const delLinkBtn = e.target.closest('[data-cl-del-link]');
    if (delLinkBtn) {
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const linkId = delLinkBtn.dataset.clDelLink;
      await persistChecklistDoc({ ...cur, links: cur.links.filter((lk) => lk.id !== linkId) });
      return;
    }

    const openFileBtn = e.target.closest('[data-cl-open-file]');
    if (openFileBtn) {
      const cur = state.activeChecklistDoc;
      const f = cur?.files?.find((x) => x.id === openFileBtn.dataset.clOpenFile);
      if (!f) return;
      if (f.mime === 'application/pdf') openPdfFromDataUrl(f.dataUrl, f.name);
      else openChecklistImagePreview(f.dataUrl, f.name, f.name || 'guide.jpg');
      return;
    }

    const delFileBtn = e.target.closest('[data-cl-del-file]');
    if (delFileBtn) {
      e.stopPropagation();
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const fileId = delFileBtn.dataset.clDelFile;
      await persistChecklistDoc({ ...cur, files: cur.files.filter((f) => f.id !== fileId) }, '안내 파일 삭제');
      return;
    }

    if (e.target.closest('#btnCopyChecklist')) {
      handleCopyChecklistText();
      return;
    }

    if (e.target.closest('#btnResetChecklist')) {
      handleResetChecklist();
      return;
    }
  });

  document.addEventListener('change', async (e) => {
    const bandSel = e.target?.closest?.('[data-cl-gear-band-sel]');
    if (bandSel) {
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const nextCode = bandSel.value || '';
      if (nextCode) ensureGearWikiBandSubscribed(nextCode);
      checklistGearEditTargets = false;
      checklistGearFilter = 'all';
      await persistChecklistDoc({ ...cur, gearArtistCode: nextCode });
      return;
    }

    const chk = e.target?.closest?.('[data-cl-toggle-item]');
    if (chk) {
      const cur = state.activeChecklistDoc;
      if (!cur) return;
      const itemId = chk.dataset.clToggleItem;
      const actor = getRealStaffProfile() || getEffectiveUser();
      const checked = Boolean(chk.checked);
      const nextItems = cur.items.map((it) =>
        it.id === itemId
          ? {
              ...it,
              done: checked,
              checkedBy: checked ? (actor?.name || 'ADMIN') : '',
              checkedAtMs: checked ? Date.now() : 0,
            }
          : it
      );
      await persistChecklistDoc({ ...cur, items: nextItems });
      return;
    }

    if (e.target?.id === 'clFileInput') {
      const files = e.target.files;
      if (files && files.length > 0) {
        await handleFileUpload(files);
      }
      e.target.value = '';
      return;
    }

    if (e.target?.id === 'gwEditPhotoInput') {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file) return;
      if (!String(file.type || '').startsWith('image/')) {
        showToast('악기 사진은 이미지 파일(JPG/PNG/WEBP)만 선택할 수 있습니다.', 'warn');
        return;
      }
      try {
        const compressed = await compressImageToDataUrl(file, {
          maxDim: 600,
          startQuality: 0.72,
          targetBytes: 34 * 1024,
        });
        pendingGearPhotoData = { dataUrl: compressed.dataUrl, sizeBytes: compressed.sizeBytes };
        renderGearEditPhotoPreview(compressed.dataUrl);
      } catch (err) {
        showToast(err?.message || '사진 압축에 실패했습니다.', 'warn');
      }
    }
  });

  document.addEventListener('keydown', async (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const gearCard = e.target?.closest?.('[data-cl-gear-check]');
      if (gearCard && e.target === gearCard) {
        e.preventDefault();
        await handleToggleGearCheck(gearCard.dataset.clGearCheck);
        return;
      }
    }
    if (e.key !== 'Enter') return;
    const addInp = e.target?.closest?.('[data-cl-add-input]');
    if (addInp) {
      e.preventDefault();
      handleAddStageItem(addInp.dataset.clAddInput);
      return;
    }
    if (e.target?.id === 'clLinkUrlInput' || e.target?.id === 'clLinkTitleInput') {
      e.preventDefault();
      handleSaveLink();
    }
  });
}
