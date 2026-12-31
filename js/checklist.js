// MPMG MUSIC Schedule v101 — checklist.js (총괄 관리자 전용 테스트: 일정별 현장 체크리스트 & 안내 파일)

import {
  $,
  db,
  deleteDoc,
  doc,
  onSnapshot,
  serverTimestamp,
  setDoc,
  state,
} from './firebase-state.js?v=101';
import {
  copyTextToClipboard,
  dateBadgeHtml,
  esc,
  findScheduleById,
  formatDisplayTitle,
  formatShortDateLabel,
  formatShortTimestamp,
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
} from './utils.js?v=101';
import { writeLog } from './data-sync.js?v=101';
import { openModal, showAppConfirm } from './modals.js?v=101';
import { timeLabel } from './views-schedule.js?v=101';

export const CHECKLIST_STAGES = [
  { key: 'pre', title: '1단계 · 사전 체크', badge: '사전' },
  { key: 'move', title: '2단계 · 공연 이동 전 체크', badge: '이동 전' },
  { key: 'post', title: '3단계 · 공연 종료 후 체크', badge: '종료 후' },
];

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
        '악기·앰프·페달보드·인이어(IEM)·케이블 적재 확인',
        '여분 스트링·배터리·스틱 등 현장 소모품 확인',
        '무대 의상·신발·소품 챙김 확인',
        '동행 스텝(매니저·엔지니어·세션·크리팀) 인원 및 콜타임 확인',
        '배차 차량 점검 (주유·하이패스·주차권·장비 적재)',
      ],
      post: [
        '악기·앰프·인이어·케이블·의상 철수 누락 확인',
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
        '악기·MR USB(백업 포함)·인이어·장비 체크',
        '방송 의상·액세서리·수정 메이크업 도구 확인',
        '동행 스텝 및 아티스트 콜타임 최종 확인',
        '배차 차량 및 방송국 진입 게이트·주차 위치 확인',
      ],
      post: [
        '악기·장비·의상 회수 누락 확인',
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
        '악기 하드케이스·장비·변환 어댑터·여분 소모품 적재 확인',
        '무대 의상·여벌 옷·개인 신분증/여권 지참 확인',
        '아티스트·스텝 집결 인원 및 탑승 시각 최종 확인',
        '배차 차량 점검 및 현장 안내 파일 오프라인 확인',
      ],
      post: [
        '악기·장비·의상 전원 회수 및 사옥 반납 확인',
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

let checklistEventsBound = false;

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

function createEmptyChecklistData(scheduleId) {
  return {
    scheduleId,
    presetKey: '',
    items: [],
    files: [],
    links: [],
    updatedAtMs: 0,
    updatedBy: '',
  };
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
    updatedAtMs: Number(raw.updatedAtMs || 0),
    updatedBy: String(raw.updatedBy || ''),
  };
}

function buildSummaryFromDoc(docData) {
  const items = Array.isArray(docData?.items) ? docData.items : [];
  const files = Array.isArray(docData?.files) ? docData.files : [];
  const links = Array.isArray(docData?.links) ? docData.links : [];
  const total = items.length;
  const done = items.filter((it) => it.done).length;
  if (total === 0 && files.length === 0 && links.length === 0) return null;
  return {
    done,
    total,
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
    if (sum && sum.total > 0) {
      badgeEl.textContent = `${sum.done}/${sum.total}`;
      badgeEl.classList.remove('hidden');
      badgeEl.classList.toggle('is-done', sum.done === sum.total);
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

export function ensureChecklistIndexSubscribed() {
  if (state.checklistIndexUnsub || !state.authUser) return;
  if (!isChecklistAdminUser()) return;
  const idxRef = doc(db, 'app_settings', CHECKLIST_INDEX_DOC);
  state.checklistIndexUnsub = onSnapshot(
    idxRef,
    (snap) => {
      const raw = snap.exists() ? snap.data()?.entries : null;
      state.checklistIndex = raw && typeof raw === 'object' ? { ...raw } : {};
      if (state.activeTab === 'checklist') {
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

export function unsubscribeActiveChecklist() {
  if (state.activeChecklistUnsub) {
    try { state.activeChecklistUnsub(); } catch (_) {}
    state.activeChecklistUnsub = null;
  }
  state.activeChecklistScheduleId = '';
  state.activeChecklistDoc = null;
}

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

  state.activeChecklistDoc = payload;
  const nextSummary = buildSummaryFromDoc(payload);
  const nextIndex = { ...(state.checklistIndex || {}) };
  if (nextSummary) nextIndex[schId] = nextSummary;
  else delete nextIndex[schId];
  state.checklistIndex = nextIndex;

  renderChecklistModalBody();
  if (state.activeTab === 'checklist') renderChecklistTab();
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
      const sch = findScheduleById(schId);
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

// 이미지 리사이즈 + JPEG 자동 압축 (방식 A: Firestore 무료 플랜 내 안정 저장)
function compressImageToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('이미지 파일을 읽지 못했습니다.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('지원하지 않는 이미지 형식입니다. (JPG/PNG/WEBP 권장)'));
      img.onload = () => {
        try {
          const tryEncode = (maxDim, quality) => {
            let w = img.naturalWidth || img.width;
            let h = img.naturalHeight || img.height;
            if (w > maxDim || h > maxDim) {
              if (w >= h) {
                h = Math.round((h * maxDim) / w);
                w = maxDim;
              } else {
                w = Math.round((w * maxDim) / h);
                h = maxDim;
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

          let dataUrl = tryEncode(1280, 0.76);
          if (dataUrl.length > 210 * 1024) {
            dataUrl = tryEncode(1080, 0.62);
          }
          if (dataUrl.length > 180 * 1024) {
            dataUrl = tryEncode(900, 0.54);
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

function openChecklistImagePreview(fileObj) {
  if (!fileObj || !fileObj.dataUrl) return;
  const imgEl = $('clImgPreviewTarget');
  const titleEl = $('clImgPreviewTitle');
  const dlEl = $('clImgPreviewDownload');
  if (titleEl) titleEl.textContent = fileObj.name || '현장 안내 이미지';
  if (imgEl) imgEl.src = fileObj.dataUrl;
  if (dlEl) {
    dlEl.href = fileObj.dataUrl;
    dlEl.download = fileObj.name || 'guide.jpg';
  }
  openModal('checklistImgPreviewModal');
}

export function renderChecklistTab() {
  if (!isChecklistAdminUser()) return;
  ensureChecklistIndexSubscribed();
  syncAllMonthLabels();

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
      if (sum.total > 0 && sum.done < sum.total) incompleteCnt++;
    }
  }

  const filterMode = state.checklistFilter || 'all';
  const barEl = $('checklistFilterBar');
  if (barEl) {
    barEl.innerHTML = `
      <div class="cl-tab-filter-chips">
        <button type="button" class="chip ${filterMode === 'all' ? 'active' : ''}" data-cl-tab-filter="all">전체 일정 (${visible.length})</button>
        <button type="button" class="chip ${filterMode === 'started' ? 'active' : ''}" data-cl-tab-filter="started">체크리스트 작성됨 (${withChecklistCnt})</button>
        <button type="button" class="chip warn ${filterMode === 'incomplete' ? 'active' : ''}" data-cl-tab-filter="incomplete">진행 중 (${incompleteCnt})</button>
      </div>
      <span class="cl-admin-beta-pill">총괄 관리자 테스트 전용</span>
    `;
  }

  const filtered = visible.filter((s) => {
    const sum = idxMap[s.id];
    if (filterMode === 'started') return Boolean(sum);
    if (filterMode === 'incomplete') return Boolean(sum && sum.total > 0 && sum.done < sum.total);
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
      const total = sum?.total || 0;
      const done = sum?.done || 0;
      const pct = total > 0 ? Math.round((done / total) * 100) : 0;
      const fileCnt = (sum?.fileCount || 0) + (sum?.linkCount || 0);
      const presetLbl = sum?.presetKey && CHECKLIST_PRESETS[sum.presetKey] ? CHECKLIST_PRESETS[sum.presetKey].label : '';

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
      renderChecklistModalBody(false);
    },
    (err) => {
      console.warn('체크리스트 로드 오류:', err?.code || err?.message);
      renderChecklistModalBody(false);
    }
  );
}

function renderChecklistModalBody(isLoading = false) {
  const body = $('checklistModalBody');
  if (!body) return;
  const data = state.activeChecklistDoc || createEmptyChecklistData(state.activeChecklistScheduleId);

  if (isLoading) {
    body.innerHTML = '<div class="grouped-empty-state">체크리스트 불러오는 중...</div>';
    return;
  }

  const total = data.items.length;
  const done = data.items.filter((it) => it.done).length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;
  const usedBytes = estimateBytes(data);
  const usedPct = Math.min(100, Math.round((usedBytes / MAX_DOC_BYTES) * 100));

  const presetBtnsHtml = Object.values(CHECKLIST_PRESETS)
    .map(
      (p) =>
        `<button type="button" class="cl-preset-btn ${data.presetKey === p.key ? 'active' : ''}" data-cl-apply-preset="${esc(p.key)}">${esc(p.label)}</button>`
    )
    .join('');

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
        <span class="cl-summary-label">전체 진행률 <strong>${done} / ${total}</strong>${total > 0 ? ` (${pct}%)` : ''}</span>
        <div class="cl-preset-row">
          <span class="cl-preset-lbl">1차 프리셋</span>
          ${presetBtnsHtml}
        </div>
      </div>
      <div class="cl-progress-track"><div class="cl-progress-fill ${total > 0 && done === total ? 'is-done' : ''}" style="width:${pct}%"></div></div>
    </div>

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

async function handleApplyPreset(presetKey) {
  const preset = CHECKLIST_PRESETS[presetKey];
  const cur = state.activeChecklistDoc;
  if (!preset || !cur) return;

  if (cur.items.length > 0) {
    const ok = await showAppConfirm(
      `현재 체크 항목(${cur.items.length}개)을 '${preset.label}' 1차 프리셋으로 교체할까요?\n(첨부된 안내 파일과 링크는 그대로 유지됩니다.)`,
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
    {
      id: makeClId('it'),
      stage: stageKey,
      text,
      done: false,
      checkedBy: '',
      checkedAtMs: 0,
    },
  ];
  const ok = await persistChecklistDoc({ ...cur, items: nextItems });
  if (ok) {
    const nextInp = document.querySelector(`[data-cl-add-input="${stageKey}"]`);
    if (nextInp) nextInp.focus();
  }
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
    {
      id: makeClId('lk'),
      title,
      url: safeUrl,
      addedBy: actor?.name || 'ADMIN',
      addedAtMs: Date.now(),
    },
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
  if (cur.items.length === 0 && cur.files.length === 0 && cur.links.length === 0) {
    showToast('초기화할 내용이 없습니다.');
    return;
  }
  const ok = await showAppConfirm('이 일정의 체크리스트 항목과 첨부 파일·링크를 모두 삭제할까요?', {
    okText: '전체 삭제',
    cancelText: '취소',
    danger: true,
  });
  if (!ok) return;
  const cleared = createEmptyChecklistData(cur.scheduleId);
  const saved = await persistChecklistDoc(cleared, '체크리스트 초기화');
  if (saved) showToast('체크리스트가 초기화되었습니다.');
}

export function bindChecklistEvents() {
  if (checklistEventsBound) return;
  checklistEventsBound = true;

  document.addEventListener('click', async (e) => {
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
      else openChecklistImagePreview(f);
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
    const chk = e.target.closest('[data-cl-toggle-item]');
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
    }
  });

  document.addEventListener('keydown', (e) => {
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
