// MPMG MUSIC Schedule v55 — views-annual.js

import {
  $,
  ARTIST_SUMMARY_ORDER,
  INFO_ONLY_CATEGORIES,
  appRuntime,
  db,
  doc,
  serverTimestamp,
  setDoc,
  state,
} from './firebase-state.js?v=101';
import {
  dateBadgeHtml,
  esc,
  formatShortTimestamp,
  getArtistDisplayName,
  getArtistTheme,
  getEffectiveUser,
  getRealStaffProfile,
  isCancelledSchedule,
  isLeadOrAbove,
  pad2,
  renderGroupedDetailList,
  showToast,
} from './utils.js?v=101';
import {
  ensureAnnualConfigSubscribed,
  ensureVbYearLoaded,
  getVisibleSchedulesForYear,
  isRangeCoveredBySubscribedRange,
  subscribeAnnualRecordsForYear,
  writeLog,
} from './data-sync.js?v=101';
import { closeModal, openModal } from './modals.js?v=101';

// =========================================================
// [v28] 연간 활동 요약 탭 (팀장 권한 이상 전용 · 매출/지출 시트 & 3개년 통계)
// =========================================================
const ANNUAL_ACTIVITY_CATEGORIES = [
  '방송',
  '행사',
  '대학행사',
  '단독콘서트',
  '뉴미디어',
  '뉴미디어(챌린지)',
  '음반/음원',
  '기타',
];

const ANNUAL_REP_ARTIST_ORDER = [
  '소란',
  '쏜애플',
  '터치드',
  '라쿠나',
  'SURL',
  '유다빈밴드',
  '솔루션스',
  '컨파인드 화이트',
  'imzoo',
  '이준형',
  'KIK',
  'OurR',
  '권순관',
  '구만',
];

export const APPS_SCRIPT_TEMPLATE = `// Google Sheets -> MPMG MUSIC 연간 활동 요약 자동 동기화 웹앱
// [확장 프로그램 -> Apps Script]에 붙여넣고 [배포 -> 새 배포 -> 웹 앱(액세스: 모든 사용자)]으로 배포하세요.
const EXPENSE_SHEET_ID = '1dTjfwkUkb1YnZtvx6-nEBpeHzB3hTu2WessAs5pQK70'; // 지출기록 시트 ID
const SUMMARY_SHEET_ID = '1h1xz8zsDXozum1sQMuwhiefiXg4k236TBzkD1bg4z8w'; // 3개년 연간 정리 시트 ID

function doGet(e) {
  const year = Number((e && e.parameter && e.parameter.year) || new Date().getFullYear());
  const y4 = String(year);
  const y2 = y4.slice(-2);
  const out = { year: year, expenseSheets: [] };

  try {
const expSs = SpreadsheetApp.openById(EXPENSE_SHEET_ID);
const sheets = expSs.getSheets();
for (let i = 0; i < sheets.length; i++) {
  const sh = sheets[i];
  const name = sh.getName().trim();
  if (name.indexOf('월') === -1) continue;
  const hasOtherYear = /(?:20\\d{2}|\\d{2}\\s*년|\\d{2}\\.)/.test(name);
  const matchesTargetYear =
    name.indexOf(y4) !== -1 ||
    name.indexOf(y2 + '년') !== -1 ||
    name.indexOf(y2 + '.') !== -1;
  if (matchesTargetYear || !hasOtherYear) {
    const rows = sh.getLastRow() > 0 ? sh.getDataRange().getDisplayValues() : [];
    out.expenseSheets.push({ name: name, rows: rows });
  }
}
  } catch (err) {
out.expenseError = String(err);
  }

  try {
const sumSs = SpreadsheetApp.openById(SUMMARY_SHEET_ID);
const statSheet = sumSs.getSheetByName('전체 통계');
if (statSheet && statSheet.getLastRow() > 0) {
  out.multiYearRows = statSheet.getDataRange().getDisplayValues();
}
  } catch (err) {
out.summaryError = String(err);
  }

  return ContentService
.createTextOutput(JSON.stringify(out))
.setMimeType(ContentService.MimeType.JSON);
}`;

function normalizeAnnualRepArtist(raw) {
  const s = String(raw || '').trim();
  if (!s) return '기타';
  const low = s.toLowerCase();
  const rules = [
    ['소란', ['소란', 'srn', '고영배', '서면호', '편유일', '이태욱']],
    ['쏜애플', ['쏜애플', 'thap', '윤성현', '홍동균', '방요셉']],
    ['터치드', ['터치드', 'tcd', '윤민', '김승빈', '존비킴', '채도현']],
    ['라쿠나', ['라쿠나', 'lcn', '장경민', '정민혁', '김호', '오이삭']],
    ['SURL', ['surl', '설호승']],
    ['유다빈밴드', ['유다빈', 'ydb']],
    ['솔루션스', ['솔루션스', 'sltn', '박솔', '나루', '권오경', '박한솔']],
    ['컨파인드 화이트', ['컨파인드', 'cfw']],
    ['imzoo', ['imzoo', '임지우', 'imz']],
    ['이준형', ['이준형', 'ljh']],
    ['KIK', ['kik', '오명석']],
    ['OurR', ['ourr', '아월', 'orr', '홍다혜']],
    ['권순관', ['권순관', '노리플라이']],
    ['구만', ['구만']],
  ];
  for (const [rep, keys] of rules) {
    if (keys.some((k) => low.includes(k))) return rep;
  }
  return s.split('(')[0].trim() || '기타';
}

function classifyAnnualActivity(rawType, title) {
  const rt = String(rawType || '').trim();
  const tt = String(title || '').trim();
  const ttUp = tt.toUpperCase();
  if (rt.includes('챌린지') || tt.includes('챌린지')) return '뉴미디어(챌린지)';
  if (rt.includes('대학') || (tt.includes('대학') && /축제|행사|공연|대동제|캠퍼스/.test(tt)) || /한라대|고려대|연세대|성균관대|한양대|경희대|중앙대/.test(tt)) return '대학행사';
  if (rt.includes('단공') || rt.includes('단독') || /단독\s*콘서트|단공|겨울콘서트|여름콘서트|단독공연/.test(tt)) return '단독콘서트';
  if (rt.includes('방송') || /KBS|MBC|SBS|YTN|EBS|JTBC|tvN|Mnet|라디오|불후의 명곡|복면가왕|컬투쇼|가요광장|영스트리트|별이 빛나는|아임라이브|뒤란|비긴어게인|KGMA/.test(tt)) return '방송';
  if (rt.includes('뉴미디어') || /유튜브|콘텐츠|핑계고|잇츠라이브|아지트|토크쇼|매거진|라이브클립|생방|VCR/.test(tt)) return '뉴미디어';
  if (rt.includes('음반') || rt.includes('음원') || rt.includes('제작') || /\bMV\b|뮤직비디오|자켓|앨범|EP|라이브세션/.test(ttUp)) return '음반/음원';
  if (rt.includes('스케줄') || rt.includes('행사') || /페스티벌|공연|축제|북콘서트|라이브클럽|민트페스타|사인회/.test(tt)) return '행사';
  return '기타';
}

function parseDelimitedTable(rawText) {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) return [];
  const firstLine = text.split(/\r?\n/, 1)[0] || '';
  const tabCnt = (firstLine.match(/\t/g) || []).length;
  const commaCnt = (firstLine.match(/,/g) || []).length;
  const delim = tabCnt >= commaCnt && tabCnt > 0 ? '\t' : ',';

  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function parseKoreanMoney(val) {
  const cleaned = String(val ?? '').replace(/[^0-9-]/g, '');
  if (!cleaned || cleaned === '-') return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function parseKoreanSheetDate(raw, defaultYear, fallbackMonth = 0) {
  const s = String(raw || '').trim();
  if (!s) return { date: '', month: 0 };
  const mIso = s.match(/(\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (mIso) {
    const y = Number(mIso[1]);
    const mo = Number(mIso[2]);
    const d = Number(mIso[3]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return { date: `${y}-${pad2(mo)}-${pad2(d)}`, month: mo };
    }
  }
  const mKr = s.match(/(\d{1,2})\s*월\s*(\d{1,2})\s*일?/);
  if (mKr) {
    const mo = Number(mKr[1]);
    const d = Number(mKr[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return { date: `${defaultYear}-${pad2(mo)}-${pad2(d)}`, month: mo };
    }
  }
  const mSlash = s.match(/^(\d{1,2})[./-](\d{1,2})(?:\s|$|\()/);
  if (mSlash) {
    const mo = Number(mSlash[1]);
    const d = Number(mSlash[2]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      return { date: `${defaultYear}-${pad2(mo)}-${pad2(d)}`, month: mo };
    }
  }
  if (fallbackMonth >= 1 && fallbackMonth <= 12) {
    const mDayOnly = s.match(/^(\d{1,2})\s*일?(?:\s|$|\()/);
    if (mDayOnly) {
      const d = Number(mDayOnly[1]);
      if (d >= 1 && d <= 31) {
        return { date: `${defaultYear}-${pad2(fallbackMonth)}-${pad2(d)}`, month: fallbackMonth };
      }
    }
  }
  return { date: '', month: 0 };
}

function classifyCostBucket(catStr) {
  const c = String(catStr || '').trim();
  if (/헤어|메이크업|헤메/.test(c)) return 'hairMakeup';
  if (/세션/.test(c)) return 'session';
  if (/음향|FOH|모니터/i.test(c)) return 'sound';
  if (/스타일링|의상/.test(c)) return 'styling';
  return 'other';
}

function parseExpenseSheetRows(rows, defaultYear, sheetName = '') {
  if (!Array.isArray(rows) || rows.length === 0) return { records: [], months: [], rawRows: 0 };
  const mSheetHint = String(sheetName || '').match(/(\d{1,2})\s*월/);
  const fallbackMonth = mSheetHint ? Number(mSheetHint[1]) : 0;
  let headerIdx = -1;
  let colMap = {
    date: 0, artist: 1, rawType: 2, guarantee: 3, title: 5,
    category: 7, cost: 10, extra: 11, manager: 12,
  };

  for (let i = 0; i < Math.min(8, rows.length); i++) {
    const norm = rows[i].map((c) => String(c || '').replace(/\s+/g, ''));
    const hasTitle = norm.some((c) => c.includes('행사명') || c.includes('스케줄명'));
    const hasDate = norm.some((c) => c.includes('날짜'));
    if (hasTitle || (hasDate && norm.some((c) => c.includes('아티스트')))) {
      headerIdx = i;
      const findIdx = (preds, fallback) => {
        const idx = norm.findIndex((c) => preds.some((p) => c.includes(p)));
        return idx >= 0 ? idx : fallback;
      };
      colMap = {
        date: findIdx(['날짜'], 0),
        artist: findIdx(['아티스트', '팀명'], 1),
        rawType: findIdx(['분류'], 2),
        guarantee: findIdx(['개런티'], 3),
        title: findIdx(['행사명', '스케줄명'], 5),
        category: findIdx(['카테고리'], 7),
        cost: findIdx(['비용'], 10),
        extra: findIdx(['엑스트라'], 11),
        manager: findIdx(['등록', '담당'], 12),
      };
      break;
    }
  }

  const startIdx = headerIdx >= 0 ? headerIdx + 1 : 0;
  const cur = { date: '', month: 0, artist: '', rawType: '', guarantee: '', title: '', manager: '' };
  const grouped = new Map();
  const monthsSet = new Set();
  let rawRows = 0;

  for (let i = startIdx; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.every((c) => !String(c || '').trim())) continue;
    const getCell = (idx) => (idx >= 0 && idx < r.length ? String(r[idx] || '').trim() : '');

    const rawDate = getCell(colMap.date);
    if (rawDate === '날짜' || rawDate.includes('합계') || rawDate.includes('총계')) continue;

    const parsedDate = parseKoreanSheetDate(rawDate, defaultYear, fallbackMonth);
    if (parsedDate.date) {
      cur.date = parsedDate.date;
      cur.month = parsedDate.month;
    }
    const cellArtist = getCell(colMap.artist);
    const cellRawType = getCell(colMap.rawType);
    const cellGuarantee = getCell(colMap.guarantee);
    const cellTitle = getCell(colMap.title);
    const cellMgr = getCell(colMap.manager);

    if (cellArtist) cur.artist = cellArtist;
    if (cellRawType) cur.rawType = cellRawType;
    if (cellGuarantee) cur.guarantee = cellGuarantee;
    if (cellTitle) cur.title = cellTitle;
    if (cellMgr) cur.manager = cellMgr;

    if (!cur.date || !cur.title) continue;
    rawRows++;
    monthsSet.add(cur.month);

    const repArtist = normalizeAnnualRepArtist(cur.artist);
    const gNorm = cur.guarantee.includes('유') ? '유' : cur.guarantee.includes('무') ? '무' : '미기재';
    const recKey = `${cur.date}|${repArtist}|${cur.title}`;

    if (!grouped.has(recKey)) {
      grouped.set(recKey, {
        id: recKey,
        date: cur.date,
        month: cur.month,
        artist: repArtist,
        rawArtist: cur.artist || repArtist,
        category: classifyAnnualActivity(cur.rawType, cur.title),
        rawType: cur.rawType || '',
        guarantee: gNorm,
        title: cur.title,
        manager: cur.manager || '',
        totalCost: 0,
        costs: { hairMakeup: 0, session: 0, sound: 0, styling: 0, other: 0 },
        rowCount: 0,
      });
    }

    const rec = grouped.get(recKey);
    if (rec.guarantee === '미기재' && gNorm !== '미기재') rec.guarantee = gNorm;
    const baseCost = parseKoreanMoney(getCell(colMap.cost));
    const extraCost = parseKoreanMoney(getCell(colMap.extra));
    const sumCost = Math.max(0, baseCost) + Math.max(0, extraCost);
    const bucket = classifyCostBucket(getCell(colMap.category));
    rec.costs[bucket] = (rec.costs[bucket] || 0) + sumCost;
    rec.totalCost += sumCost;
    rec.rowCount++;
  }

  const records = Array.from(grouped.values()).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.artist || '').localeCompare(String(b.artist || ''), 'ko'));
  const months = Array.from(monthsSet).sort((a, b) => a - b);
  return { records, months, rawRows };
}

function parseMultiYearStatsRows(rows) {
  if (!Array.isArray(rows) || rows.length < 3) return null;
  let years = [2026, 2025, 2024];
  for (let i = 0; i < Math.min(4, rows.length); i++) {
    const yMatches = [];
    for (const cell of rows[i]) {
      const m = String(cell || '').match(/(\d{2,4})\s*년/);
      if (m) {
        const yNum = Number(m[1]) < 100 ? 2000 + Number(m[1]) : Number(m[1]);
        if (!yMatches.includes(yNum)) yMatches.push(yNum);
      }
      if (yMatches.length === 3) break;
    }
    if (yMatches.length === 3) {
      years = yMatches;
      break;
    }
  }

  const catSet = new Set(ANNUAL_ACTIVITY_CATEGORIES);
  let currentCat = '';
  const entries = [];

  const parseCellInt = (v) => {
    const s = String(v ?? '').trim();
    if (!s || s === '-') return 0;
    const n = Number(s.replace(/[^0-9-]/g, ''));
    return Number.isFinite(n) ? Math.max(0, n) : 0;
  };

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!Array.isArray(r) || r.length < 5) continue;
    const c0 = String(r[0] || '').trim();
    const c1 = String(r[1] || '').trim();
    if (c0 === '구분' || c0.includes('월 합계') || /^\d{2,4}\s*년/.test(c0) || c1 === '팀명') continue;

    let rawTeam = '';
    let numStart = 2;
    if (catSet.has(c0)) {
      currentCat = c0;
      rawTeam = c1;
      numStart = 2;
    } else if (!c0 && c1 && currentCat) {
      rawTeam = c1;
      numStart = 2;
    } else if (c0 && currentCat && !catSet.has(c0) && !/^\d+$/.test(c0)) {
      rawTeam = c0;
      numStart = 1;
    } else {
      continue;
    }

    if (!rawTeam || rawTeam === '합계' || rawTeam.includes('Total')) continue;
    const repArtist = normalizeAnnualRepArtist(rawTeam);
    const tot0 = parseCellInt(r[numStart]);
    const tot1 = parseCellInt(r[numStart + 1]);
    const tot2 = parseCellInt(r[numStart + 2]);
    const tailNums = r.slice(numStart + 3).map(parseCellInt);

    const m0 = Array(12).fill(0);
    const m1 = Array(12).fill(0);
    const m2 = Array(12).fill(0);
    if (tailNums.length >= 36) {
      for (let m = 0; m < 12; m++) {
        m0[m] = tailNums[m * 3] || 0;
        m1[m] = tailNums[m * 3 + 1] || 0;
        m2[m] = tailNums[m * 3 + 2] || 0;
      }
    }
    const sum0 = m0.reduce((a, b) => a + b, 0) || tot0;
    const sum1 = m1.reduce((a, b) => a + b, 0) || tot1;
    const sum2 = m2.reduce((a, b) => a + b, 0) || tot2;
    if (sum0 === 0 && sum1 === 0 && sum2 === 0) continue;

    entries.push({
      category: currentCat,
      artist: repArtist,
      rawArtist: rawTeam,
      totals: [tot0 || sum0, tot1 || sum1, tot2 || sum2],
      months: [m0, m1, m2],
    });
  }

  if (entries.length === 0) return null;

  const rolledMap = new Map();
  for (const e of entries) {
    const key = `${e.category}|${e.artist}`;
    if (!rolledMap.has(key)) {
      rolledMap.set(key, {
        category: e.category,
        artist: e.artist,
        totals: [0, 0, 0],
        months: [Array(12).fill(0), Array(12).fill(0), Array(12).fill(0)],
      });
    }
    const acc = rolledMap.get(key);
    for (let yi = 0; yi < 3; yi++) {
      acc.totals[yi] += e.totals[yi];
      for (let mi = 0; mi < 12; mi++) {
        acc.months[yi][mi] += e.months[yi][mi];
      }
    }
  }

  return {
    years,
    rows: Array.from(rolledMap.values()),
    updatedAtMs: Date.now(),
  };
}

function formatKrwCompact(amount) {
  const n = Math.round(Number(amount || 0));
  if (n === 0) return '₩0';
  if (Math.abs(n) >= 100000000) {
    return `₩${(n / 100000000).toFixed(2).replace(/\.00$/, '')}억`;
  }
  if (Math.abs(n) >= 10000) {
    return `₩${Math.round(n / 10000).toLocaleString('ko-KR')}만`;
  }
  return `₩${n.toLocaleString('ko-KR')}`;
}

function formatKrwExact(amount) {
  return `₩${Math.round(Number(amount || 0)).toLocaleString('ko-KR')}`;
}

function yoyBadgeHtml(curr, prev) {
  const diff = curr - prev;
  if (prev === 0 && curr === 0) return '<span class="yoy-pill is-flat">-</span>';
  if (prev === 0) return `<span class="yoy-pill is-up">NEW +${curr}</span>`;
  const pct = Math.round((diff / prev) * 100);
  if (diff > 0) return `<span class="yoy-pill is-up">▲ ${diff} (+${pct}%)</span>`;
  if (diff < 0) return `<span class="yoy-pill is-down">▼ ${Math.abs(diff)} (${pct}%)</span>`;
  return '<span class="yoy-pill is-flat">0%</span>';
}

function getAnnualActualRecords(year) {
  const box = state.annualRecordsByYear[year];
  return box && Array.isArray(box.records) ? box.records : [];
}

function getAnnualFilteredActualRecords(year) {
  const all = getAnnualActualRecords(year);
  if (state.annualGuaranteeFilter === '유') return all.filter((r) => r.guarantee === '유');
  if (state.annualGuaranteeFilter === '무') return all.filter((r) => r.guarantee === '무');
  return all;
}

function getOrderedAnnualArtists(namesIterable) {
  const set = new Set(namesIterable);
  const ordered = ANNUAL_REP_ARTIST_ORDER.filter((a) => set.has(a));
  const extras = Array.from(set).filter((a) => !ANNUAL_REP_ARTIST_ORDER.includes(a)).sort((a, b) => a.localeCompare(b, 'ko'));
  return [...ordered, ...extras];
}

export function buildAnnualTabBriefingText() {
  const y = state.annualYear;
  if (state.annualSource === 'multiyear' && state.annualConfig.multiYear?.rows?.length) {
    const my = state.annualConfig.multiYear;
    const [y0, y1, y2] = my.years;
    const byArtist = new Map();
    for (const r of my.rows) {
      if (!byArtist.has(r.artist)) byArtist.set(r.artist, [0, 0, 0]);
      const a = byArtist.get(r.artist);
      a[0] += r.totals[0]; a[1] += r.totals[1]; a[2] += r.totals[2];
    }
    const lines = [`[MPMG MUSIC] ${y0} vs ${y1} vs ${y2} 3개년 아티스트 활동 비교`];
    for (const artist of getOrderedAnnualArtists(byArtist.keys())) {
      const [t0, t1, t2] = byArtist.get(artist);
      const diff = t0 - t1;
      const sign = diff > 0 ? `+${diff}` : String(diff);
      lines.push(`- ${artist} : ${y0}년 ${t0}건 / ${y1}년 ${t1}건 (${sign}) / ${y2}년 ${t2}건`);
    }
    return lines.join('\n');
  }

  if (state.annualSource === 'actual') {
    const list = getAnnualFilteredActualRecords(y);
    const gLabel = state.annualGuaranteeFilter === '유' ? '개런티 유(매출)' : state.annualGuaranteeFilter === '무' ? '개런티 무' : '전체 활동';
    const totalCost = list.reduce((acc, r) => acc + (r.totalCost || 0), 0);
    const lines = [`[MPMG MUSIC] ${y}년 연간 활동 요약 (${gLabel} · ${list.length}건 · 현장지출 ${formatKrwCompact(totalCost)})`];
    const byArtist = new Map();
    for (const r of list) {
      if (!byArtist.has(r.artist)) byArtist.set(r.artist, { cnt: 0, cost: 0 });
      const obj = byArtist.get(r.artist);
      obj.cnt++;
      obj.cost += r.totalCost || 0;
    }
    for (const artist of getOrderedAnnualArtists(byArtist.keys())) {
      const obj = byArtist.get(artist);
      lines.push(`- ${artist} : ${obj.cnt}건 (${formatKrwCompact(obj.cost)})`);
    }
    return lines.join('\n');
  }

  const visible = getVisibleSchedulesForYear(y).filter((s) => !isCancelledSchedule(s) && !INFO_ONLY_CATEGORIES.has(s.artist));
  const map = new Map();
  for (const s of visible) {
    const rep = getArtistDisplayName(s.artist);
    map.set(rep, (map.get(rep) || 0) + 1);
  }
  const lines = [`[MPMG MUSIC] ${y}년 연간 스케줄 배정표 요약 (총 ${visible.length}건)`];
  for (const artist of getOrderedAnnualArtists(map.keys())) {
    lines.push(`- ${artist} : 연 ${map.get(artist)}건`);
  }
  return lines.join('\n');
}

export function exportAnnualTabCsv(targetArtist = '') {
  const y = state.annualYear;
  let csvLines = [];
  let filename = `mpmg_annual_${y}.csv`;

  if (state.annualSource === 'actual') {
    const list = getAnnualFilteredActualRecords(y).filter((r) => !targetArtist || r.artist === targetArtist);
    if (targetArtist) {
      const header = ['날짜', '월', '대표아티스트', '원문팀명', '활동구분', '개런티', '스케줄명', '담당', '총지출', '헤어/메이크업', '세션', '음향', '스타일링', '기타'];
      csvLines = [header.join(',')].concat(
        list.map((r) => [
          r.date, `${r.month}월`, r.artist, r.rawArtist, r.category, r.guarantee, r.title, r.manager,
          r.totalCost, r.costs?.hairMakeup || 0, r.costs?.session || 0, r.costs?.sound || 0, r.costs?.styling || 0, r.costs?.other || 0,
        ].map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))
      );
      filename = `mpmg_actual_${targetArtist}_${y}.csv`;
    } else {
      const map = new Map();
      for (const r of list) {
        if (!map.has(r.artist)) map.set(r.artist, { m: Array(12).fill(0), cost: 0 });
        const obj = map.get(r.artist);
        if (r.month >= 1 && r.month <= 12) obj.m[r.month - 1]++;
        obj.cost += r.totalCost || 0;
      }
      const header = ['아티스트', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월', '연간 합계', '연간 현장지출'];
      csvLines = [header.join(',')].concat(
        getOrderedAnnualArtists(map.keys()).map((a) => {
          const obj = map.get(a);
          const total = obj.m.reduce((x, z) => x + z, 0);
          return [a, ...obj.m, total, obj.cost].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
        })
      );
      filename = `mpmg_actual_summary_${y}_${state.annualGuaranteeFilter}.csv`;
    }
  } else if (state.annualSource === 'multiyear' && state.annualConfig.multiYear?.rows?.length) {
    const my = state.annualConfig.multiYear;
    const [y0, y1, y2] = my.years;
    const header = ['활동구분', '아티스트', `${y0}년`, `${y1}년`, `${y2}년`, '전년증감'];
    csvLines = [header.join(',')].concat(
      my.rows
        .filter((r) => !targetArtist || r.artist === targetArtist)
        .map((r) => [r.category, r.artist, r.totals[0], r.totals[1], r.totals[2], r.totals[0] - r.totals[1]]
          .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','))
    );
    filename = `mpmg_3year_compare_${y0}_${y2}.csv`;
  } else {
    const visible = getVisibleSchedulesForYear(y).filter((s) => !isCancelledSchedule(s) && !INFO_ONLY_CATEGORIES.has(s.artist));
    const map = new Map();
    for (const s of visible) {
      const rep = getArtistDisplayName(s.artist);
      const mi = Number(s.date.slice(5, 7)) - 1;
      if (!map.has(rep)) map.set(rep, Array(12).fill(0));
      if (mi >= 0 && mi < 12) map.get(rep)[mi]++;
    }
    const header = ['아티스트', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월', '합계'];
    csvLines = [header.join(',')].concat(
      getOrderedAnnualArtists(map.keys()).map((a) => {
        const arr = map.get(a);
        return [a, ...arr, arr.reduce((x, z) => x + z, 0)].map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',');
      })
    );
    filename = `mpmg_schedule_annual_${y}.csv`;
  }

  const blob = new Blob(['\uFEFF' + csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  showToast(`${filename} 파일이 다운로드되었습니다.`);
}

export function renderAnnualTab() {
  const user = getEffectiveUser();
  // [v58] 개편 전까지 총괄 관리자(admin) 전용 — 개편 후 isLeadOrAbove(user.role) 복원 예정
  if (!user || user.role !== 'admin') return;

  const y = state.annualYear;
  ensureAnnualConfigSubscribed();
  subscribeAnnualRecordsForYear(y);
  if (state.annualSource === 'schedule') {
    ensureVbYearLoaded(y);
  }

  document.querySelectorAll('[data-annual-source]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.annualSource === state.annualSource);
  });
  const isSuperAdmin = user.role === 'admin';
  const hasSyncUrl = Boolean((state.annualConfig.syncUrl || '').trim());
  if ($('annualYearLabel')) $('annualYearLabel').textContent = `${y}년`;
  $('annualYearNav')?.classList.toggle('hidden', state.annualSource === 'multiyear');
  const syncBtn = $('btnAnnualSyncNow');
  if (syncBtn) {
    syncBtn.classList.toggle('hidden', !(isSuperAdmin && hasSyncUrl));
    syncBtn.classList.toggle('btn-primary', isSuperAdmin && hasSyncUrl);
  }
  const impBtn = $('btnOpenAnnualImport');
  if (impBtn) {
    impBtn.classList.toggle('hidden', !isSuperAdmin);
    impBtn.classList.toggle('btn-primary', !hasSyncUrl);
    impBtn.textContent = hasSyncUrl ? '연동 설정' : '시트 연동';
  }

  const controlsEl = $('annualControlsRow');
  const bodyEl = $('annualDashboardBody');
  const detailEl = $('annualDetailPanel');

  if (state.annualSource === 'actual') {
    const allYearRecs = getAnnualActualRecords(y);
    const paidCnt = allYearRecs.filter((r) => r.guarantee === '유').length;
    const freeCnt = allYearRecs.filter((r) => r.guarantee === '무').length;

    controlsEl.classList.remove('hidden');
    controlsEl.innerHTML = `
      <div class="annual-chip-group">
        <button type="button" class="chip ${state.annualGuaranteeFilter === '유' ? 'active' : ''}" data-annual-g="유">개런티 유 · 매출 (${paidCnt})</button>
        <button type="button" class="chip ${state.annualGuaranteeFilter === 'all' ? 'active' : ''}" data-annual-g="all">전체 활동 (${allYearRecs.length})</button>
        <button type="button" class="chip ${state.annualGuaranteeFilter === '무' ? 'active' : ''}" data-annual-g="무">개런티 무 · 홍보/제작 (${freeCnt})</button>
      </div>
      <div class="annual-subtabs">
        <button type="button" class="annual-subtab-btn ${state.annualSubView === 'matrix' ? 'active' : ''}" data-annual-subview="matrix">아티스트×월별</button>
        <button type="button" class="annual-subtab-btn ${state.annualSubView === 'category' ? 'active' : ''}" data-annual-subview="category">활동 구분별</button>
        <button type="button" class="annual-subtab-btn ${state.annualSubView === 'cost' ? 'active' : ''}" data-annual-subview="cost">지출·효율</button>
      </div>
    `;

    const yearBox = state.annualRecordsByYear[y];
    if (yearBox && yearBox.loaded === false && allYearRecs.length === 0) {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
      bodyEl.innerHTML = '<div class="grouped-empty-state">연간 실적 데이터를 불러오는 중...</div>';
      return;
    }

    if (allYearRecs.length === 0) {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
      bodyEl.innerHTML = `
        <div class="annual-empty-card">
          <h4>${y}년 실적·매출 시트 데이터가 아직 연동되지 않았습니다</h4>
          <p>${isSuperAdmin
            ? '지출기록 시트(개런티 유/무·헤메·세션·음향 지출)를 연동하면 매출 발생 스케줄과 아티스트별 연간 지출·효율이 자동으로 정리되어 팀장 이상에게 실시간 공유됩니다.'
            : '총괄 관리자가 구글 시트를 연동하면 매출 발생 스케줄과 아티스트별 연간 활동 요약이 자동으로 표시됩니다.'}</p>
          <div class="annual-empty-actions">
            ${isSuperAdmin ? `<button type="button" class="btn btn-primary btn-sm" data-open-annual-import="${hasSyncUrl ? 'autosync' : 'expense'}">${hasSyncUrl ? '자동 동기화 실행' : '지출기록 시트 연동'}</button><button type="button" class="btn btn-sm" data-open-annual-import="autosync">자동 동기화 설정</button>` : ''}
            <button type="button" class="btn btn-sm" data-annual-source="schedule">배정표 참고 보기</button>
          </div>
        </div>
      `;
      return;
    }

    const filteredRecs = getAnnualFilteredActualRecords(y);
    const totalCost = filteredRecs.reduce((acc, r) => acc + (r.totalCost || 0), 0);
    const avgCost = filteredRecs.length > 0 ? totalCost / filteredRecs.length : 0;
    const paidRatio = allYearRecs.length > 0 ? Math.round((paidCnt / allYearRecs.length) * 100) : 0;

    const byArtistMap = new Map();
    const byMonthTotals = Array(12).fill(0);
    for (const r of filteredRecs) {
      if (!byArtistMap.has(r.artist)) {
        byArtistMap.set(r.artist, {
          records: [],
          months: Array(12).fill(0),
          paid: 0,
          free: 0,
          totalCost: 0,
          paidCost: 0,
          freeCost: 0,
          costs: { hairMakeup: 0, session: 0, sound: 0, styling: 0, other: 0 },
          cats: new Map(),
        });
      }
      const a = byArtistMap.get(r.artist);
      a.records.push(r);
      if (r.month >= 1 && r.month <= 12) {
        a.months[r.month - 1]++;
        byMonthTotals[r.month - 1]++;
      }
      if (r.guarantee === '유') {
        a.paid++;
        a.paidCost += r.totalCost || 0;
      } else {
        a.free++;
        a.freeCost += r.totalCost || 0;
      }
      a.totalCost += r.totalCost || 0;
      for (const k of ['hairMakeup', 'session', 'sound', 'styling', 'other']) {
        a.costs[k] += r.costs?.[k] || 0;
      }
      a.cats.set(r.category, (a.cats.get(r.category) || 0) + 1);
    }

    const orderedArtists = getOrderedAnnualArtists(byArtistMap.keys());
    let topArtist = '-';
    let topArtistCnt = 0;
    for (const aName of orderedArtists) {
      const cnt = byArtistMap.get(aName).records.length;
      if (cnt > topArtistCnt) { topArtistCnt = cnt; topArtist = aName; }
    }
    const peakVal = Math.max(0, ...byMonthTotals);
    const peakMonth = peakVal > 0 ? byMonthTotals.indexOf(peakVal) + 1 : 0;

    if (state.annualSelectedArtist && byArtistMap.has(state.annualSelectedArtist)) {
      const aName = state.annualSelectedArtist;
      const aData = byArtistMap.get(aName);
      const theme = getArtistTheme({ artist: aName });
      const maxM = Math.max(1, ...aData.months);
      const mFilter = state.annualSelectedMonth || 0;
      const shownRecs = mFilter > 0 ? aData.records.filter((r) => r.month === mFilter) : aData.records;
      const shownCost = shownRecs.reduce((s, r) => s + (r.totalCost || 0), 0);

      const barsHtml = aData.months.map((cnt, idx) => {
        const mNum = idx + 1;
        const pct = cnt > 0 ? Math.max(14, Math.round((cnt / maxM) * 100)) : 0;
        return `
          <button type="button" class="annual-bar-col ${mFilter === mNum ? 'active' : ''}" data-annual-detail-month="${mNum}">
            <span class="annual-bar-num">${cnt > 0 ? cnt : ''}</span>
            <div class="annual-bar-track"><div class="annual-bar-fill" style="height:${pct}%;--bar-accent:${theme.accent};"></div></div>
            <span class="annual-bar-lbl">${mNum}월</span>
          </button>
        `;
      }).join('');

      const catChipsHtml = ANNUAL_ACTIVITY_CATEGORIES
        .filter((c) => aData.cats.get(c) > 0)
        .map((c) => `<span class="artist-metric-pill">${esc(c)} ${aData.cats.get(c)}건</span>`)
        .join('');

      const recRowsHtml = shownRecs.length === 0
        ? '<div class="grouped-empty-state">해당 월에 실적 스케줄이 없습니다.</div>'
        : shownRecs.map((r) => {
            const gBadge = r.guarantee === '유'
              ? '<span class="guarantee-badge is-paid">개런티 유</span>'
              : '<span class="guarantee-badge is-free">개런티 무</span>';
            const costBreakdown = [];
            if (r.costs?.hairMakeup) costBreakdown.push(`헤메 ${formatKrwCompact(r.costs.hairMakeup)}`);
            if (r.costs?.session) costBreakdown.push(`세션 ${formatKrwCompact(r.costs.session)}`);
            if (r.costs?.sound) costBreakdown.push(`음향 ${formatKrwCompact(r.costs.sound)}`);
            if (r.costs?.styling) costBreakdown.push(`스타일링 ${formatKrwCompact(r.costs.styling)}`);
            return `
              <div class="annual-rec-row" style="--accent:${theme.accent};--row-bg:${theme.bg};">
                <div class="annual-rec-left">
                  ${dateBadgeHtml(r.date, true)}
                  ${gBadge}
                  <span class="badge badge-info" style="font-size:10.5px;">${esc(r.category)}</span>
                  <span class="annual-rec-title">${esc(r.title)}</span>
                </div>
                <div class="annual-rec-right">
                  ${costBreakdown.length > 0 ? `<span style="font-size:11px;font-weight:600;color:var(--muted);">${esc(costBreakdown.join(' · '))}</span>` : ''}
                  <span>${formatKrwExact(r.totalCost)}</span>
                </div>
              </div>
            `;
          }).join('');

      detailEl.classList.remove('hidden');
      detailEl.innerHTML = `
        <div class="tab-sticky-head">
          <div class="panel-head-inline">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${esc(aName)} ${y}년 실적 상세</strong>
              <span class="badge badge-artist">${shownRecs.length}건</span>
              <span class="badge badge-info">${formatKrwCompact(shownCost)}</span>
              ${mFilter > 0 ? `<button type="button" class="chip active" style="height:24px;font-size:11px;padding:0 9px;" data-annual-detail-month="0">${mFilter}월 필터 ×</button>` : ''}
            </div>
            <div class="panel-head-actions">
              <button type="button" class="btn btn-sm" data-export-annual-artist="${esc(aName)}">CSV</button>
              <button type="button" class="btn btn-sm" data-close-annual-detail>닫기</button>
            </div>
          </div>
        </div>
        <div class="annual-bar-chart">${barsHtml}</div>
        ${catChipsHtml ? `<div class="annual-cat-pills">${catChipsHtml}</div>` : ''}
        <div class="annual-rec-list">${recRowsHtml}</div>
      `;
    } else {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
    }

    const metaBox = state.annualRecordsByYear[y] || {};
    const importedMonthsText = (metaBox.importedMonths || []).length > 0
      ? `반영 월: ${metaBox.importedMonths.map((m) => `${m}월`).join(', ')}`
      : '';
    const metaStripHtml = `
      <div class="annual-meta-strip">
        <span>${esc(importedMonthsText)}${metaBox.updatedAtMs ? ` · 최근 업데이트 ${formatShortTimestamp(metaBox.updatedAtMs)}${metaBox.updatedBy ? ` (${esc(metaBox.updatedBy)})` : ''}` : ''}</span>
        <span>대표 팀 자동 통합 · 동일 스케줄 중복 제거 완료</span>
      </div>
    `;

    const kpiHtml = `
      <div class="annual-kpi-grid">
        <div class="annual-kpi-card is-revenue">
          <span class="annual-kpi-label">${y}년 매출 발생 (개런티 유)</span>
          <span class="annual-kpi-val">${paidCnt}건</span>
          <span class="annual-kpi-sub">전체 활동 대비 매출 비중 ${paidRatio}%</span>
        </div>
        <div class="annual-kpi-card">
          <span class="annual-kpi-label">현재 필터 스케줄</span>
          <span class="annual-kpi-val">${filteredRecs.length}건</span>
          <span class="annual-kpi-sub">유 ${paidCnt}건 · 무 ${freeCnt}건</span>
        </div>
        <div class="annual-kpi-card is-cost">
          <span class="annual-kpi-label">현장 지출 합계</span>
          <span class="annual-kpi-val">${formatKrwCompact(totalCost)}</span>
          <span class="annual-kpi-sub">건당 평균 ${formatKrwCompact(avgCost)}</span>
        </div>
        <div class="annual-kpi-card">
          <span class="annual-kpi-label">최다 활동 · 피크 월</span>
          <span class="annual-kpi-val">${esc(topArtist)}</span>
          <span class="annual-kpi-sub">${topArtistCnt}건 · 최다 ${peakMonth ? `${peakMonth}월(${peakVal}건)` : '-'}</span>
        </div>
      </div>
    `;

    let subViewHtml = '';
    if (state.annualSubView === 'matrix') {
      const monthHeaders = Array.from({ length: 12 }, (_, i) => `<th>${i + 1}월</th>`).join('');
      const rowsHtml = orderedArtists.map((aName) => {
        const a = byArtistMap.get(aName);
        const theme = getArtistTheme({ artist: aName });
        const isSel = state.annualSelectedArtist === aName;
        const cells = a.months.map((cnt, idx) => {
          const mNum = idx + 1;
          return `<td><button type="button" class="am-cell-btn ${cnt > 0 ? 'has-val' : ''}" style="--cell-bg:${theme.bg};" data-annual-select-artist="${esc(aName)}" data-annual-select-month="${mNum}">${cnt > 0 ? cnt : '·'}</button></td>`;
        }).join('');
        return `
          <tr class="${isSel ? 'is-selected' : ''}">
            <td>
              <button type="button" class="am-artist-btn" data-annual-select-artist="${esc(aName)}" data-annual-select-month="0">
                <span class="am-artist-dot" style="background:${theme.accent};"></span>
                <span>${esc(aName)}</span>
              </button>
            </td>
            ${cells}
            <td>${a.records.length}</td>
            <td class="am-cost-col">${formatKrwCompact(a.totalCost)}</td>
          </tr>
        `;
      }).join('');
      const monthTotalCells = byMonthTotals.map((cnt) => `<td>${cnt > 0 ? cnt : '·'}</td>`).join('');
      const footHtml = filteredRecs.length > 0
        ? `<tfoot><tr><td>월별 합계</td>${monthTotalCells}<td>${filteredRecs.length}</td><td class="am-cost-col">${formatKrwCompact(totalCost)}</td></tr></tfoot>`
        : '';
      subViewHtml = `
        <div class="annual-matrix-wrap">
          <table class="annual-matrix-table">
            <thead><tr><th>아티스트</th>${monthHeaders}<th>합계</th><th class="am-cost-col">지출</th></tr></thead>
            <tbody>${rowsHtml || '<tr><td colspan="15" style="padding:24px;color:var(--muted);">해당 조건의 데이터가 없습니다.</td></tr>'}</tbody>
            ${footHtml}
          </table>
        </div>
      `;
    } else if (state.annualSubView === 'category') {
      const catStats = ANNUAL_ACTIVITY_CATEGORIES.map((cat) => {
        const items = filteredRecs.filter((r) => r.category === cat);
        const paid = items.filter((r) => r.guarantee === '유').length;
        const cost = items.reduce((acc, r) => acc + (r.totalCost || 0), 0);
        return { cat, count: items.length, paid, cost };
      });
      const maxCnt = Math.max(1, ...catStats.map((c) => c.count));
      const totalCnt = Math.max(1, filteredRecs.length);
      const rowsHtml = catStats.map((c) => {
        const share = Math.round((c.count / totalCnt) * 100);
        const paidShare = c.count > 0 ? Math.round((c.paid / c.count) * 100) : 0;
        const barW = Math.round((c.count / maxCnt) * 100);
        return `
          <tr>
            <td><strong>${esc(c.cat)}</strong></td>
            <td class="num"><strong>${c.count}건</strong></td>
            <td><span class="annual-cat-bar"><span class="annual-cat-bar-fill" style="width:${barW}%;"></span></span>${share}%</td>
            <td class="num">${c.paid}건 (${paidShare}%)</td>
            <td class="num">${formatKrwExact(c.cost)}</td>
            <td class="num">${c.count > 0 ? formatKrwCompact(c.cost / c.count) : '-'}</td>
          </tr>
        `;
      }).join('');
      subViewHtml = `
        <div class="annual-cat-table-wrap">
          <table class="annual-cat-table">
            <thead>
              <tr>
                <th>활동 구분</th>
                <th class="num">건수</th>
                <th>활동 비중</th>
                <th class="num">개런티 유 (매출비율)</th>
                <th class="num">현장 지출 합계</th>
                <th class="num">건당 평균 지출</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot>
              <tr>
                <td>전체 합계</td>
                <td class="num">${filteredRecs.length}건</td>
                <td>100%</td>
                <td class="num">${filteredRecs.filter((r) => r.guarantee === '유').length}건 (${filteredRecs.length > 0 ? Math.round((filteredRecs.filter((r) => r.guarantee === '유').length / filteredRecs.length) * 100) : 0}%)</td>
                <td class="num">${formatKrwExact(totalCost)}</td>
                <td class="num">${filteredRecs.length > 0 ? formatKrwCompact(avgCost) : '-'}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      `;
    } else {
      const costSorted = orderedArtists.slice().sort((a, b) => byArtistMap.get(b).totalCost - byArtistMap.get(a).totalCost);
      const rowsHtml = costSorted.map((aName) => {
        const a = byArtistMap.get(aName);
        const tot = Math.max(1, a.totalCost);
        const hmPct = Math.round((a.costs.hairMakeup / tot) * 100);
        const sessPct = Math.round((a.costs.session / tot) * 100);
        const sndPct = Math.round((a.costs.sound / tot) * 100);
        const styPct = Math.round((a.costs.styling / tot) * 100);
        const othPct = Math.max(0, 100 - hmPct - sessPct - sndPct - styPct);
        const avg = a.records.length > 0 ? a.totalCost / a.records.length : 0;
        const theme = getArtistTheme({ artist: aName });
        return `
          <tr>
            <td>
              <button type="button" class="am-artist-btn" data-annual-select-artist="${esc(aName)}" data-annual-select-month="0">
                <span class="am-artist-dot" style="background:${theme.accent};"></span>
                <span>${esc(aName)}</span>
              </button>
            </td>
            <td class="num">${a.records.length}건</td>
            <td class="num"><strong>${formatKrwExact(a.totalCost)}</strong></td>
            <td class="num">${formatKrwCompact(avg)}</td>
            <td class="num">${formatKrwCompact(a.paidCost)}</td>
            <td class="num">${formatKrwCompact(a.freeCost)}</td>
            <td>
              <div class="cost-stack-bar" title="헤메 ${formatKrwCompact(a.costs.hairMakeup)} / 세션 ${formatKrwCompact(a.costs.session)} / 음향 ${formatKrwCompact(a.costs.sound)} / 스타일링 ${formatKrwCompact(a.costs.styling)}">
                ${hmPct > 0 ? `<div class="cost-seg-hm" style="width:${hmPct}%;"></div>` : ''}
                ${sessPct > 0 ? `<div class="cost-seg-sess" style="width:${sessPct}%;"></div>` : ''}
                ${sndPct > 0 ? `<div class="cost-seg-snd" style="width:${sndPct}%;"></div>` : ''}
                ${styPct > 0 ? `<div class="cost-seg-sty" style="width:${styPct}%;"></div>` : ''}
                ${othPct > 0 ? `<div class="cost-seg-oth" style="width:${othPct}%;"></div>` : ''}
              </div>
            </td>
          </tr>
        `;
      }).join('');
      subViewHtml = `
        <div class="cost-legend">
          <span class="cost-legend-item"><span class="cost-legend-dot cost-seg-hm"></span>헤어·메이크업</span>
          <span class="cost-legend-item"><span class="cost-legend-dot cost-seg-sess"></span>세션</span>
          <span class="cost-legend-item"><span class="cost-legend-dot cost-seg-snd"></span>음향</span>
          <span class="cost-legend-item"><span class="cost-legend-dot cost-seg-sty"></span>스타일링</span>
          <span class="cost-legend-item"><span class="cost-legend-dot cost-seg-oth"></span>기타</span>
        </div>
        <div class="annual-cat-table-wrap">
          <table class="annual-cat-table">
            <thead>
              <tr>
                <th>아티스트</th>
                <th class="num">건수</th>
                <th class="num">총 현장 지출</th>
                <th class="num">건당 평균</th>
                <th class="num">개런티 유 지출</th>
                <th class="num">개런티 무 지출</th>
                <th>지출 구성비</th>
              </tr>
            </thead>
            <tbody>${rowsHtml}</tbody>
            ${(() => {
              if (costSorted.length === 0) return '';
              const sumPaidCost = filteredRecs.reduce((s, r) => s + (r.guarantee === '유' ? (r.totalCost || 0) : 0), 0);
              const sumFreeCost = filteredRecs.reduce((s, r) => s + (r.guarantee !== '유' ? (r.totalCost || 0) : 0), 0);
              const cSum = { hairMakeup: 0, session: 0, sound: 0, styling: 0, other: 0 };
              for (const r of filteredRecs) {
                for (const k of ['hairMakeup', 'session', 'sound', 'styling', 'other']) cSum[k] += r.costs?.[k] || 0;
              }
              const gTot = Math.max(1, totalCost);
              const pHm = Math.round((cSum.hairMakeup / gTot) * 100);
              const pSe = Math.round((cSum.session / gTot) * 100);
              const pSn = Math.round((cSum.sound / gTot) * 100);
              const pSt = Math.round((cSum.styling / gTot) * 100);
              const pOt = Math.max(0, 100 - pHm - pSe - pSn - pSt);
              return `<tfoot><tr>
                <td>전체 합계</td>
                <td class="num">${filteredRecs.length}건</td>
                <td class="num">${formatKrwExact(totalCost)}</td>
                <td class="num">${formatKrwCompact(avgCost)}</td>
                <td class="num">${formatKrwCompact(sumPaidCost)}</td>
                <td class="num">${formatKrwCompact(sumFreeCost)}</td>
                <td><div class="cost-stack-bar">${pHm > 0 ? `<div class="cost-seg-hm" style="width:${pHm}%;"></div>` : ''}${pSe > 0 ? `<div class="cost-seg-sess" style="width:${pSe}%;"></div>` : ''}${pSn > 0 ? `<div class="cost-seg-snd" style="width:${pSn}%;"></div>` : ''}${pSt > 0 ? `<div class="cost-seg-sty" style="width:${pSt}%;"></div>` : ''}${pOt > 0 ? `<div class="cost-seg-oth" style="width:${pOt}%;"></div>` : ''}</div></td>
              </tr></tfoot>`;
            })()}
          </table>
        </div>
      `;
    }

    bodyEl.innerHTML = metaStripHtml + kpiHtml + subViewHtml;
    return;
  }

  if (state.annualSource === 'multiyear') {
    const my = state.annualConfig.multiYear;
    controlsEl.classList.remove('hidden');
    controlsEl.innerHTML = `
      <div style="font-size:12px;font-weight:700;color:var(--muted);">
        ${my?.years ? `${my.years[0]}년 · ${my.years[1]}년 · ${my.years[2]}년 3개년 아티스트 활동 추이 (대표 팀 자동 통합)` : '전체 통계 시트를 연동하면 3개년 YoY 비교가 표시됩니다.'}
      </div>
      <div class="annual-subtabs">
        <button type="button" class="annual-subtab-btn ${state.annualMultiSubView === 'artists' ? 'active' : ''}" data-annual-multi-subview="artists">아티스트별 YoY</button>
        <button type="button" class="annual-subtab-btn ${state.annualMultiSubView === 'categories' ? 'active' : ''}" data-annual-multi-subview="categories">활동 구분별</button>
        <button type="button" class="annual-subtab-btn ${state.annualMultiSubView === 'season' ? 'active' : ''}" data-annual-multi-subview="season">월별 시즌성</button>
      </div>
    `;

    if (!my || !Array.isArray(my.rows) || my.rows.length === 0) {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
      bodyEl.innerHTML = `
        <div class="annual-empty-card">
          <h4>3개년 전체 통계 시트가 아직 연동되지 않았습니다</h4>
          <p>${isSuperAdmin
            ? '<strong>MPMG MUSIC Artist 스케줄 정리</strong> 시트의 <strong>전체 통계</strong> 탭을 연동하면 최근 3개년 아티스트별·활동구분별·월별 비교 대시보드가 즉시 생성됩니다.'
            : '총괄 관리자가 3개년 전체 통계 시트를 연동하면 연도별·활동구분별 비교 대시보드가 자동으로 표시됩니다.'}</p>
          <div class="annual-empty-actions">
            ${isSuperAdmin ? '<button type="button" class="btn btn-primary btn-sm" data-open-annual-import="multiyear">3개년 전체 통계 불러오기</button><button type="button" class="btn btn-sm" data-open-annual-import="autosync">자동 동기화 설정</button>' : '<button type="button" class="btn btn-sm" data-annual-source="schedule">배정표 참고 보기</button>'}
          </div>
        </div>
      `;
      return;
    }

    const [y0, y1, y2] = my.years;
    const sumYears = [0, 0, 0];
    const byArtist = new Map();
    const byCat = new Map();
    const byMonth = [Array(12).fill(0), Array(12).fill(0), Array(12).fill(0)];

    for (const r of my.rows) {
      for (let yi = 0; yi < 3; yi++) {
        sumYears[yi] += r.totals[yi] || 0;
        for (let mi = 0; mi < 12; mi++) {
          byMonth[yi][mi] += r.months?.[yi]?.[mi] || 0;
        }
      }
      if (!byArtist.has(r.artist)) byArtist.set(r.artist, { totals: [0, 0, 0], cats: new Map() });
      const aObj = byArtist.get(r.artist);
      aObj.totals[0] += r.totals[0]; aObj.totals[1] += r.totals[1]; aObj.totals[2] += r.totals[2];
      if (!aObj.cats.has(r.category)) aObj.cats.set(r.category, [0, 0, 0]);
      const ac = aObj.cats.get(r.category);
      ac[0] += r.totals[0]; ac[1] += r.totals[1]; ac[2] += r.totals[2];

      if (!byCat.has(r.category)) byCat.set(r.category, [0, 0, 0]);
      const cObj = byCat.get(r.category);
      cObj[0] += r.totals[0]; cObj[1] += r.totals[1]; cObj[2] += r.totals[2];
    }

    if (state.annualSelectedArtist && byArtist.has(state.annualSelectedArtist)) {
      const aName = state.annualSelectedArtist;
      const aObj = byArtist.get(aName);
      const catRows = ANNUAL_ACTIVITY_CATEGORIES.map((cat) => {
        const [c0, c1, c2] = aObj.cats.get(cat) || [0, 0, 0];
        return `
          <tr>
            <td><strong>${esc(cat)}</strong></td>
            <td class="num"><strong>${c0}</strong></td>
            <td class="num">${c1}</td>
            <td class="num">${c2}</td>
            <td class="num">${yoyBadgeHtml(c0, c1)}</td>
          </tr>
        `;
      }).join('');
      detailEl.classList.remove('hidden');
      detailEl.innerHTML = `
        <div class="tab-sticky-head">
          <div class="panel-head-inline">
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>${esc(aName)} 3개년 활동 구분 요약</strong>
              <span class="badge badge-artist">${y0}년 ${aObj.totals[0]}건</span>
              ${yoyBadgeHtml(aObj.totals[0], aObj.totals[1])}
            </div>
            <div class="panel-head-actions">
              <button type="button" class="btn btn-sm" data-export-annual-artist="${esc(aName)}">CSV</button>
              <button type="button" class="btn btn-sm" data-close-annual-detail>닫기</button>
            </div>
          </div>
        </div>
        <div class="annual-cat-table-wrap">
          <table class="annual-cat-table" style="min-width:440px;">
            <thead><tr><th>활동 구분</th><th class="num">${y0}년</th><th class="num">${y1}년</th><th class="num">${y2}년</th><th class="num">전년 대비</th></tr></thead>
            <tbody>${catRows}</tbody>
          </table>
        </div>
      `;
    } else {
      detailEl.classList.add('hidden');
      detailEl.innerHTML = '';
    }

    let topGrowthArtist = '-';
    let topGrowthDiff = -99999;
    for (const [aName, aObj] of byArtist.entries()) {
      const diff = aObj.totals[0] - aObj.totals[1];
      if (diff > topGrowthDiff) { topGrowthDiff = diff; topGrowthArtist = aName; }
    }

    const kpiHtml = `
      <div class="annual-kpi-grid">
        <div class="annual-kpi-card is-revenue">
          <span class="annual-kpi-label">${y0}년 총 활동</span>
          <span class="annual-kpi-val">${sumYears[0].toLocaleString('ko-KR')}건</span>
          <span class="annual-kpi-sub">${yoyBadgeHtml(sumYears[0], sumYears[1])}</span>
        </div>
        <div class="annual-kpi-card">
          <span class="annual-kpi-label">${y1}년 총 활동</span>
          <span class="annual-kpi-val">${sumYears[1].toLocaleString('ko-KR')}건</span>
          <span class="annual-kpi-sub">${yoyBadgeHtml(sumYears[1], sumYears[2])}</span>
        </div>
        <div class="annual-kpi-card">
          <span class="annual-kpi-label">${y2}년 총 활동</span>
          <span class="annual-kpi-val">${sumYears[2].toLocaleString('ko-KR')}건</span>
          <span class="annual-kpi-sub">기준 연도 합계</span>
        </div>
        <div class="annual-kpi-card">
          <span class="annual-kpi-label">전년 대비 최다 증가</span>
          <span class="annual-kpi-val">${esc(topGrowthArtist)}</span>
          <span class="annual-kpi-sub">${topGrowthDiff > 0 ? `+${topGrowthDiff}건 증가` : '변동 없음'}</span>
        </div>
      </div>
    `;

    let subHtml = '';
    if (state.annualMultiSubView === 'artists') {
      const rowsHtml = getOrderedAnnualArtists(byArtist.keys()).map((aName) => {
        const aObj = byArtist.get(aName);
        const [t0, t1, t2] = aObj.totals;
        const theme = getArtistTheme({ artist: aName });
        return `
          <tr class="${state.annualSelectedArtist === aName ? 'is-selected' : ''}">
            <td>
              <button type="button" class="am-artist-btn" data-annual-select-artist="${esc(aName)}" data-annual-select-month="0">
                <span class="am-artist-dot" style="background:${theme.accent};"></span>
                <span>${esc(aName)}</span>
              </button>
            </td>
            <td class="num"><strong>${t0}건</strong></td>
            <td class="num">${t1}건</td>
            <td class="num">${t2}건</td>
            <td class="num">${yoyBadgeHtml(t0, t1)}</td>
          </tr>
        `;
      }).join('');
      subHtml = `
        <div class="annual-cat-table-wrap">
          <table class="annual-cat-table" style="min-width:480px;">
            <thead><tr><th>대표 아티스트 (멤버 통합)</th><th class="num">${y0}년</th><th class="num">${y1}년</th><th class="num">${y2}년</th><th class="num">${y0} vs ${y1}</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot><tr><td>전체 합계</td><td class="num">${sumYears[0]}건</td><td class="num">${sumYears[1]}건</td><td class="num">${sumYears[2]}건</td><td class="num">${yoyBadgeHtml(sumYears[0], sumYears[1])}</td></tr></tfoot>
          </table>
        </div>
      `;
    } else if (state.annualMultiSubView === 'categories') {
      const maxC = Math.max(1, ...ANNUAL_ACTIVITY_CATEGORIES.map((c) => (byCat.get(c) || [0])[0]));
      const rowsHtml = ANNUAL_ACTIVITY_CATEGORIES.map((cat) => {
        const [c0, c1, c2] = byCat.get(cat) || [0, 0, 0];
        const pct = Math.round((c0 / maxC) * 100);
        return `
          <tr>
            <td><strong>${esc(cat)}</strong></td>
            <td><span class="annual-cat-bar"><span class="annual-cat-bar-fill" style="width:${pct}%;"></span></span>${c0}건</td>
            <td class="num">${c1}건</td>
            <td class="num">${c2}건</td>
            <td class="num">${yoyBadgeHtml(c0, c1)}</td>
          </tr>
        `;
      }).join('');
      subHtml = `
        <div class="annual-cat-table-wrap">
          <table class="annual-cat-table" style="min-width:500px;">
            <thead><tr><th>활동 구분</th><th>${y0}년</th><th class="num">${y1}년</th><th class="num">${y2}년</th><th class="num">전년 대비</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
            <tfoot><tr><td>전체 합계</td><td>${sumYears[0]}건</td><td class="num">${sumYears[1]}건</td><td class="num">${sumYears[2]}건</td><td class="num">${yoyBadgeHtml(sumYears[0], sumYears[1])}</td></tr></tfoot>
          </table>
        </div>
      `;
    } else {
      const maxMonthVal = Math.max(1, ...byMonth[0], ...byMonth[1], ...byMonth[2]);
      const colsHtml = Array.from({ length: 12 }, (_, mi) => {
        const h0 = Math.round((byMonth[0][mi] / maxMonthVal) * 86);
        const h1 = Math.round((byMonth[1][mi] / maxMonthVal) * 86);
        const h2 = Math.round((byMonth[2][mi] / maxMonthVal) * 86);
        return `
          <div class="season-col" title="${mi + 1}월 — ${y0}년 ${byMonth[0][mi]}건 / ${y1}년 ${byMonth[1][mi]}건 / ${y2}년 ${byMonth[2][mi]}건">
            <span class="season-top-val">${byMonth[0][mi] || ''}</span>
            <div class="season-bars">
              <div class="season-bar y0" style="height:${h0}px;"></div>
              <div class="season-bar y1" style="height:${h1}px;"></div>
              <div class="season-bar y2" style="height:${h2}px;"></div>
            </div>
            <span class="season-lbl">${mi + 1}월</span>
          </div>
        `;
      }).join('');
      subHtml = `
        <div class="cost-legend">
          <span class="cost-legend-item"><span class="cost-legend-dot" style="background:#2563eb;"></span>${y0}년</span>
          <span class="cost-legend-item"><span class="cost-legend-dot" style="background:#93c5fd;"></span>${y1}년</span>
          <span class="cost-legend-item"><span class="cost-legend-dot" style="background:#cbd5e1;"></span>${y2}년</span>
        </div>
        <div class="season-bar-grid">${colsHtml}</div>
      `;
    }

    bodyEl.innerHTML = kpiHtml + subHtml;
    return;
  }

  // ===== 3. 배정표 참고 모드 =====
  controlsEl.classList.add('hidden');
  controlsEl.innerHTML = '';

  if (state.vbLoadingYears.has(y) && !isRangeCoveredBySubscribedRange(`${y}-01-01`, `${y}-12-31`)) {
    detailEl.classList.add('hidden');
    detailEl.innerHTML = '';
    bodyEl.innerHTML = '<div class="grouped-empty-state">연간 배정표 데이터를 불러오는 중...</div>';
    return;
  }
  const yearVisible = getVisibleSchedulesForYear(y).filter((s) => !isCancelledSchedule(s));
  const artistItemsMap = new Map();
  const artistMonthCounts = new Map();
  const totalByMonth = Array(12).fill(0);

  for (const code of ARTIST_SUMMARY_ORDER) {
    if (INFO_ONLY_CATEGORIES.has(code)) continue;
    artistItemsMap.set(code, []);
    artistMonthCounts.set(code, Array(12).fill(0));
  }
  for (const s of yearVisible) {
    if (INFO_ONLY_CATEGORIES.has(s.artist)) continue;
    const mIdx = Number(s.date.slice(5, 7)) - 1;
    if (mIdx < 0 || mIdx > 11) continue;
    if (!artistItemsMap.has(s.artist)) {
      artistItemsMap.set(s.artist, []);
      artistMonthCounts.set(s.artist, Array(12).fill(0));
    }
    artistItemsMap.get(s.artist).push(s);
    artistMonthCounts.get(s.artist)[mIdx]++;
    totalByMonth[mIdx]++;
  }

  const orderedCodes = [
    ...ARTIST_SUMMARY_ORDER.filter((c) => !INFO_ONLY_CATEGORIES.has(c)),
    ...Array.from(artistItemsMap.keys()).filter((c) => !ARTIST_SUMMARY_ORDER.includes(c)),
  ];

  if (state.annualSelectedArtist && artistItemsMap.has(state.annualSelectedArtist)) {
    const artistCode = state.annualSelectedArtist;
    const allItems = (artistItemsMap.get(artistCode) || []).slice().sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`));
    const mCounts = artistMonthCounts.get(artistCode) || Array(12).fill(0);
    const maxM = Math.max(1, ...mCounts);
    const theme = getArtistTheme({ artist: artistCode });
    const displayName = getArtistDisplayName(artistCode);
    const mFilter = state.annualSelectedMonth || 0;
    const shownItems = mFilter > 0 ? allItems.filter((s) => Number(s.date.slice(5, 7)) === mFilter) : allItems;

    const barsHtml = mCounts.map((cnt, idx) => {
      const mNum = idx + 1;
      const pct = cnt > 0 ? Math.max(14, Math.round((cnt / maxM) * 100)) : 0;
      return `
        <button type="button" class="annual-bar-col ${mFilter === mNum ? 'active' : ''}" data-annual-detail-month="${mNum}">
          <span class="annual-bar-num">${cnt > 0 ? cnt : ''}</span>
          <div class="annual-bar-track"><div class="annual-bar-fill" style="height:${pct}%;--bar-accent:${theme.accent};"></div></div>
          <span class="annual-bar-lbl">${mNum}월</span>
        </button>
      `;
    }).join('');

    detailEl.classList.remove('hidden');
    detailEl.innerHTML = `
      <div class="tab-sticky-head">
        <div class="panel-head-inline">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong>${esc(displayName)} ${y}년 배정표 스케줄</strong>
            <span class="badge badge-artist">${shownItems.length}건</span>
            ${mFilter > 0 ? `<button type="button" class="chip active" style="height:24px;font-size:11px;padding:0 9px;" data-annual-detail-month="0">${mFilter}월 필터 ×</button>` : ''}
          </div>
          <div class="panel-head-actions">
            <button type="button" class="btn btn-sm" data-close-annual-detail>닫기</button>
          </div>
        </div>
      </div>
      <div class="annual-bar-chart">${barsHtml}</div>
      ${renderGroupedDetailList(shownItems)}
    `;
  } else {
    detailEl.classList.add('hidden');
    detailEl.innerHTML = '';
  }

  const artistOnlyItems = yearVisible.filter((s) => !INFO_ONLY_CATEGORIES.has(s.artist));
  const activeArtistCount = orderedCodes.filter((k) => (artistItemsMap.get(k) || []).length > 0).length;
  const peakCount = Math.max(0, ...totalByMonth);
  const peakMonthIdx = peakCount > 0 ? totalByMonth.indexOf(peakCount) : -1;
  const activeMonthCount = totalByMonth.filter((c) => c > 0).length;
  const monthlyAvg = activeMonthCount > 0 ? (artistOnlyItems.length / activeMonthCount).toFixed(1) : '0';

  const kpiHtml = `
    <div class="annual-kpi-grid">
      <div class="annual-kpi-card">
        <span class="annual-kpi-label">${y}년 배정표 스케줄</span>
        <span class="annual-kpi-val">${artistOnlyItems.length}건</span>
        <span class="annual-kpi-sub">다우오피스·수동 일정 기준</span>
      </div>
      <div class="annual-kpi-card">
        <span class="annual-kpi-label">활동 아티스트</span>
        <span class="annual-kpi-val">${activeArtistCount}팀</span>
        <span class="annual-kpi-sub">1~12월 일정 등록</span>
      </div>
      <div class="annual-kpi-card">
        <span class="annual-kpi-label">최다 활동 월</span>
        <span class="annual-kpi-val">${peakMonthIdx >= 0 ? `${peakMonthIdx + 1}월` : '-'}</span>
        <span class="annual-kpi-sub">${peakCount > 0 ? `${peakCount}건 집중` : '데이터 없음'}</span>
      </div>
      <div class="annual-kpi-card">
        <span class="annual-kpi-label">활동 월 평균</span>
        <span class="annual-kpi-val">${monthlyAvg}건</span>
        <span class="annual-kpi-sub">${activeMonthCount}개월 데이터 기준</span>
      </div>
    </div>
  `;

  const monthHeaders = Array.from({ length: 12 }, (_, i) => `<th>${i + 1}월</th>`).join('');
  const matrixRows = orderedCodes.map((code) => {
    const counts = artistMonthCounts.get(code) || Array(12).fill(0);
    const total = counts.reduce((a, b) => a + b, 0);
    const theme = getArtistTheme({ artist: code });
    const displayName = getArtistDisplayName(code);
    const cells = counts.map((c, idx) => `<td><button type="button" class="am-cell-btn ${c > 0 ? 'has-val' : ''}" style="--cell-bg:${theme.bg};" data-annual-select-artist="${esc(code)}" data-annual-select-month="${idx + 1}">${c > 0 ? c : '·'}</button></td>`).join('');
    return `
      <tr class="${state.annualSelectedArtist === code ? 'is-selected' : ''}">
        <td>
          <button type="button" class="am-artist-btn" data-annual-select-artist="${esc(code)}" data-annual-select-month="0">
            <span class="am-artist-dot" style="background:${theme.accent};"></span>
            <span>${esc(displayName)}</span>
          </button>
        </td>
        ${cells}
        <td>${total}</td>
      </tr>
    `;
  }).join('');

  const schedMonthTotalCells = totalByMonth.map((cnt) => `<td>${cnt > 0 ? cnt : '·'}</td>`).join('');
  bodyEl.innerHTML = `
    ${kpiHtml}
    <div class="annual-matrix-wrap">
      <table class="annual-matrix-table">
        <thead><tr><th>아티스트</th>${monthHeaders}<th>합계</th></tr></thead>
        <tbody>${matrixRows}</tbody>
        <tfoot><tr><td>월별 합계</td>${schedMonthTotalCells}<td>${artistOnlyItems.length}</td></tr></tfoot>
      </table>
    </div>
  `;
}

export function switchAnnualImportTab(tabKey) {
  document.querySelectorAll('[data-ai-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.aiTab === tabKey);
  });
  $('aiPanelExpense')?.classList.toggle('hidden', tabKey !== 'expense');
  $('aiPanelMultiyear')?.classList.toggle('hidden', tabKey !== 'multiyear');
  $('aiPanelAutosync')?.classList.toggle('hidden', tabKey !== 'autosync');
}

export function openAnnualImportModal(defaultTab = 'expense') {
  const user = getEffectiveUser();
  if (user?.role !== 'admin') {
    showToast('시트 연동 설정은 총괄 관리자만 사용할 수 있습니다.', 'warn');
    return;
  }
  ensureAnnualConfigSubscribed();
  $('aiExpenseYear').value = String(state.annualYear);
  $('aiExpenseReplaceAll').checked = false;
  $('aiExpenseInput').value = '';
  $('aiExpensePreview').classList.add('hidden');
  $('aiExpensePreview').innerHTML = '';
  $('btnAiExpenseSave').disabled = true;
  appRuntime.parsedExpenseDraft = null;

  $('aiMultiyearInput').value = '';
  $('aiMultiyearPreview').classList.add('hidden');
  $('aiMultiyearPreview').innerHTML = '';
  $('btnAiMultiyearSave').disabled = true;
  appRuntime.parsedMultiyearDraft = null;

  $('aiSyncUrlInput').value = state.annualConfig.syncUrl || '';
  $('aiAppsScriptCode').textContent = APPS_SCRIPT_TEMPLATE;
  switchAnnualImportTab(defaultTab);
  openModal('annualImportModal');
}

export function previewExpenseImport() {
  const text = $('aiExpenseInput').value;
  const year = Number($('aiExpenseYear').value) || state.annualYear;
  const box = $('aiExpensePreview');
  const saveBtn = $('btnAiExpenseSave');
  if (!text.trim()) {
    box.classList.add('hidden');
    saveBtn.disabled = true;
    appRuntime.parsedExpenseDraft = null;
    return;
  }
  const rows = parseDelimitedTable(text);
  const parsed = parseExpenseSheetRows(rows, year);
  appRuntime.parsedExpenseDraft = { year, ...parsed };
  box.classList.remove('hidden');

  if (parsed.records.length === 0) {
    box.innerHTML = '<div style="padding:12px;color:var(--danger);font-size:12px;">인식된 스케줄 행이 없습니다. 날짜·아티스트·행사명 열이 포함되도록 복사해 주세요.</div>';
    saveBtn.disabled = true;
    return;
  }

  const paid = parsed.records.filter((r) => r.guarantee === '유').length;
  const free = parsed.records.filter((r) => r.guarantee === '무').length;
  const totalCost = parsed.records.reduce((s, r) => s + r.totalCost, 0);
  const sampleRows = parsed.records.slice(0, 8).map((r) => `
    <div class="bulk-preview-row">
      <div class="bulk-preview-left">
        ${dateBadgeHtml(r.date, true)}
        <strong>${esc(r.artist)}</strong>
        <span class="guarantee-badge ${r.guarantee === '유' ? 'is-paid' : 'is-free'}">개런티 ${esc(r.guarantee)}</span>
        <span class="badge badge-info" style="font-size:10.5px;">${esc(r.category)}</span>
        <span>${esc(r.title)}</span>
      </div>
      <span style="font-weight:700;font-size:11.5px;">${formatKrwExact(r.totalCost)}</span>
    </div>
  `).join('');

  box.innerHTML = `
    <div class="bulk-preview-head">
      <span><strong>${parsed.records.length}건</strong> 통합 인식 (원본 ${parsed.rawRows}행 · ${parsed.months.map((m) => `${m}월`).join(', ')})</span>
      <span>유 ${paid} · 무 ${free} · ${formatKrwCompact(totalCost)}</span>
    </div>
    <div class="bulk-preview-list">${sampleRows}${parsed.records.length > 8 ? `<div style="padding:8px 12px;font-size:11.5px;color:var(--muted);text-align:center;">외 ${parsed.records.length - 8}건 더 있음</div>` : ''}</div>
  `;
  saveBtn.disabled = false;
}

export function previewMultiyearImport() {
  const text = $('aiMultiyearInput').value;
  const box = $('aiMultiyearPreview');
  const saveBtn = $('btnAiMultiyearSave');
  if (!text.trim()) {
    box.classList.add('hidden');
    saveBtn.disabled = true;
    appRuntime.parsedMultiyearDraft = null;
    return;
  }
  const rows = parseDelimitedTable(text);
  const parsed = parseMultiYearStatsRows(rows);
  appRuntime.parsedMultiyearDraft = parsed;
  box.classList.remove('hidden');

  if (!parsed || parsed.rows.length === 0) {
    box.innerHTML = '<div style="padding:12px;color:var(--danger);font-size:12px;">전체 통계 시트 형식을 인식하지 못했습니다. 구분·팀명·26년/25년/24년 열이 포함되도록 복사해 주세요.</div>';
    saveBtn.disabled = true;
    return;
  }
  const [y0, y1, y2] = parsed.years;
  const tot0 = parsed.rows.reduce((s, r) => s + r.totals[0], 0);
  const tot1 = parsed.rows.reduce((s, r) => s + r.totals[1], 0);
  const tot2 = parsed.rows.reduce((s, r) => s + r.totals[2], 0);
  const sample = parsed.rows.slice(0, 8).map((r) => `
    <div class="bulk-preview-row">
      <div class="bulk-preview-left">
        <span class="badge badge-info" style="font-size:10.5px;">${esc(r.category)}</span>
        <strong>${esc(r.artist)}</strong>
      </div>
      <span style="font-size:11.5px;font-weight:700;">${y0}: ${r.totals[0]} / ${y1}: ${r.totals[1]} / ${y2}: ${r.totals[2]}</span>
    </div>
  `).join('');
  box.innerHTML = `
    <div class="bulk-preview-head">
      <span><strong>${parsed.rows.length}개</strong> 대표 팀×구분 항목 인식</span>
      <span>${y0}년 ${tot0}건 · ${y1}년 ${tot1}건 · ${y2}년 ${tot2}건</span>
    </div>
    <div class="bulk-preview-list">${sample}${parsed.rows.length > 8 ? `<div style="padding:8px 12px;font-size:11.5px;color:var(--muted);text-align:center;">외 ${parsed.rows.length - 8}개 항목 더 있음</div>` : ''}</div>
  `;
  saveBtn.disabled = false;
}

export async function saveExpenseRecordsToFirestore(year, newRecords, newMonths, replaceAll = false) {
  const real = getRealStaffProfile() || getEffectiveUser();
  const existing = replaceAll ? [] : getAnnualActualRecords(year);
  const monthSetToReplace = new Set(newMonths);
  const kept = replaceAll ? [] : existing.filter((r) => !monthSetToReplace.has(r.month));
  const merged = [...kept, ...newRecords].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.artist || '').localeCompare(String(b.artist || ''), 'ko'));
  const importedMonths = Array.from(new Set(merged.map((r) => r.month).filter(Boolean))).sort((a, b) => a - b);

  await setDoc(doc(db, 'app_settings', `annual_records_${year}`), {
    year,
    records: merged,
    importedMonths,
    updatedAtMs: Date.now(),
    updatedBy: real?.name || '',
    updatedAt: serverTimestamp(),
  });
  await writeLog('연간 실적 반영', `${year}년 ${newMonths.map((m) => `${m}월`).join(', ')} (${newRecords.length}건)`);
}

export async function runAnnualAutoSync() {
  const user = getEffectiveUser();
  if (user?.role !== 'admin') {
    showToast('시트 동기화는 총괄 관리자만 실행할 수 있습니다.', 'warn');
    return;
  }
  const url = (state.annualConfig.syncUrl || '').trim();
  if (!url) {
    openAnnualImportModal('autosync');
    return;
  }
  const btn = $('btnAnnualSyncNow');
  if (btn) btn.disabled = true;
  showToast('구글 시트에서 최신 데이터를 불러오는 중...');
  try {
    const sep = url.includes('?') ? '&' : '?';
    const res = await fetch(`${url}${sep}year=${state.annualYear}&_t=${Date.now()}`);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    let syncedCount = 0;

    if (Array.isArray(data.expenseSheets) && data.expenseSheets.length > 0) {
      const mergedMap = new Map();
      const allMonths = new Set();
      const yPrefix = `${state.annualYear}-`;
      for (const sh of data.expenseSheets) {
        const p = parseExpenseSheetRows(sh.rows || [], state.annualYear, sh.name || '');
        for (const rec of p.records) {
          if (!rec.date || !rec.date.startsWith(yPrefix)) continue;
          if (rec.month >= 1 && rec.month <= 12) allMonths.add(rec.month);
          const existing = mergedMap.get(rec.id);
          if (!existing) {
            mergedMap.set(rec.id, {
              ...rec,
              costs: { ...(rec.costs || { hairMakeup: 0, session: 0, sound: 0, styling: 0, other: 0 }) },
            });
          } else {
            if (existing.guarantee !== '유' && rec.guarantee === '유') existing.guarantee = '유';
            else if (existing.guarantee === '미기재' && rec.guarantee !== '미기재') existing.guarantee = rec.guarantee;
            existing.totalCost = (existing.totalCost || 0) + (rec.totalCost || 0);
            existing.rowCount = (existing.rowCount || 0) + (rec.rowCount || 0);
            for (const k of ['hairMakeup', 'session', 'sound', 'styling', 'other']) {
              existing.costs[k] = (existing.costs[k] || 0) + (rec.costs?.[k] || 0);
            }
          }
        }
      }
      const allNew = Array.from(mergedMap.values()).sort(
        (a, b) => String(a.date || '').localeCompare(String(b.date || '')) || String(a.artist || '').localeCompare(String(b.artist || ''), 'ko')
      );
      if (allNew.length > 0) {
        await saveExpenseRecordsToFirestore(state.annualYear, allNew, Array.from(allMonths).sort((a, b) => a - b), true);
        syncedCount += allNew.length;
      }
    }
    let syncedMulti = false;
    if (Array.isArray(data.multiYearRows) && data.multiYearRows.length > 0) {
      const my = parseMultiYearStatsRows(data.multiYearRows);
      if (my) {
        const real = getRealStaffProfile() || getEffectiveUser();
        await setDoc(doc(db, 'app_settings', 'annual_config'), {
          multiYear: my,
          lastSyncedAtMs: Date.now(),
          lastSyncedBy: real?.name || '',
          updatedAt: serverTimestamp(),
        }, { merge: true });
        syncedMulti = true;
      }
    }
    if (data.expenseError || data.summaryError) {
      showToast(`시트 접근 오류: ${data.expenseError || data.summaryError}`, 'warn');
    } else if (syncedCount > 0 || syncedMulti) {
      const msgParts = [];
      if (syncedCount > 0) msgParts.push(`${state.annualYear}년 실적 ${syncedCount}건`);
      if (syncedMulti) msgParts.push('3개년 통계');
      if (!$('annualImportModal').classList.contains('hidden')) closeModal('annualImportModal');
      showToast(`시트 동기화 완료 (${msgParts.join(' · ')})`);
    } else {
      showToast(`${state.annualYear}년 조건에 맞는 시트 탭을 찾지 못했습니다.`, 'warn');
    }
  } catch (err) {
    showToast(`시트 동기화 실패: ${err?.message || 'URL 또는 배포 권한을 확인해 주세요.'}`, 'danger');
  } finally {
    if (btn) btn.disabled = false;
  }
}

