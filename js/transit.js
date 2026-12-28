// MPMG MUSIC Schedule v55 — transit.js

import { $, MNG_TRANSIT_PROXY_URL, appRuntime } from './firebase-state.js?v=91';
import {
  canUseManagementTools,
  esc,
  getEffectiveUser,
  getTodayKstStr,
  pad2,
  copyTextToClipboard,
  showToast,
  timeToMin,
} from './utils.js?v=91';
import { openModal } from './modals.js?v=91';

export const MNG_OFFICE_ORIGIN = '서울 마포구 서강로 78';

const KORAIL_UNIFIED_URL = 'https://www.korail.com/intro';

const mngTimetableCache = new Map();

let mngTimetableReqSeq = 0;

const REGIONAL_RAIL_KEYWORDS = [
  '부산', '대구', '대전', '광주', '울산', '익산', '전주', '여수', '강릉', '춘천', '속초',
  '포항', '창원', '마산', '진주', '청주', '천안', '아산', '경주', '목포', '순천', '원주',
  '안동', '구미', '군산', '정읍', '김천', '오송', '세종', '영주', '제천', '태백', '동해',
  '삼척', '평창', '공주', '논산', '통영', '거제', '충주', '서산', '보령'
];

const FLIGHT_KEYWORDS = [
  '제주', '서귀포', '김포공항', '인천공항', '김해공항', '청주공항', '대구공항', '광주공항',
  '여수공항', '울산공항', '일본', '도쿄', '오사카', '후쿠오카', '나고야', '삿포로', '대만',
  '타이베이', '가오슝', '자이', '방콕', '태국', '홍콩', '싱가포르', '쿠알라룸푸르', '베트남',
  '뉴욕', '런던', '파리', '미국', '유럽', '해외', '출국', '입국', '항공'
];

// 주요 공연장·방송국·사옥 좌표 내장 테이블 (즉시 매칭)
const KR_VENUE_COORDS = [
  { keys: ['서강로 78', '서강로78', '엠피엠지', 'mpmg', '사무실', '사옥'], lat: 37.5518, lon: 126.9301 },
  { keys: ['평촌아트홀'], lat: 37.3900, lon: 126.9539 },
  { keys: ['송도컨벤시아', '송도 컨벤시아'], lat: 37.3886, lon: 126.6458 },
  { keys: ['목동sbs', '목동 sbs'], lat: 37.5293, lon: 126.8742 },
  { keys: ['상암mbc', '상암 mbc', 'mbc 신사옥', 'mbc-r'], lat: 37.5811, lon: 126.8907 },
  { keys: ['상암sbs', 'sbs 프리즘타워', '프리즘타워'], lat: 37.5794, lon: 126.8926 },
  { keys: ['여의도kbs', 'kbs 별관', 'kbs 신관', 'kbs 본관'], lat: 37.5256, lon: 126.9163 },
  { keys: ['가빈아트홀'], lat: 37.5091, lon: 127.0642 },
  { keys: ['대덕문화전당'], lat: 35.8390, lon: 128.5798 },
  { keys: ['익산예술의전당'], lat: 35.9636, lon: 126.9762 },
  { keys: ['올림픽공원', '올림픽홀', 'kspo', '체조경기장', '핸드볼경기장', '88잔디마당'], lat: 37.5209, lon: 127.1215 },
  { keys: ['예스24 라이브홀', '예스24라이브홀', 'yes24 라이브홀'], lat: 37.5457, lon: 127.1072 },
  { keys: ['블루스퀘어'], lat: 37.5408, lon: 127.0026 },
  { keys: ['노들섬'], lat: 37.5177, lon: 126.9580 },
  { keys: ['고척스카이돔', '고척돔'], lat: 37.4982, lon: 126.8671 },
  { keys: ['킨텍스', 'kintex'], lat: 37.6690, lon: 126.7458 },
  { keys: ['코엑스', 'coex'], lat: 37.5116, lon: 127.0595 },
  { keys: ['예술의전당'], lat: 37.4785, lon: 127.0119 },
  { keys: ['세종문화회관'], lat: 37.5726, lon: 126.9756 },
  { keys: ['무신사 개러지', '무신사개러지', '롤링홀', '웨스트브릿지', '벨로주'], lat: 37.5519, lon: 126.9228 },
  { keys: ['방울내로'], lat: 37.5629, lon: 126.9068 },
  { keys: ['잠원'], lat: 37.5126, lon: 127.0110 },
  { keys: ['김포공항'], lat: 37.5587, lon: 126.7945 },
  { keys: ['인천공항', '인천국제공항'], lat: 37.4602, lon: 126.4407 },
  { keys: ['서울역'], lat: 37.5547, lon: 126.9707 },
  { keys: ['수서역'], lat: 37.4875, lon: 127.1014 },
  { keys: ['용산역'], lat: 37.5298, lon: 126.9648 },
];

const KR_CITY_FALLBACK = [
  { key: '부산', lat: 35.1796, lon: 129.0756 },
  { key: '대구', lat: 35.8714, lon: 128.6014 },
  { key: '인천', lat: 37.4563, lon: 126.7052 },
  { key: '광주', lat: 35.1595, lon: 126.8526 },
  { key: '대전', lat: 36.3504, lon: 127.3845 },
  { key: '울산', lat: 35.5384, lon: 129.3114 },
  { key: '세종', lat: 36.4800, lon: 127.2890 },
  { key: '수원', lat: 37.2636, lon: 127.0286 },
  { key: '안양', lat: 37.3943, lon: 126.9568 },
  { key: '성남', lat: 37.4200, lon: 127.1267 },
  { key: '고양', lat: 37.6584, lon: 126.8320 },
  { key: '용인', lat: 37.2411, lon: 127.1776 },
  { key: '창원', lat: 35.2280, lon: 128.6811 },
  { key: '전주', lat: 35.8242, lon: 127.1480 },
  { key: '익산', lat: 35.9483, lon: 126.9576 },
  { key: '여수', lat: 34.7604, lon: 127.6622 },
  { key: '강릉', lat: 37.7519, lon: 128.8761 },
  { key: '춘천', lat: 37.8813, lon: 127.7298 },
  { key: '청주', lat: 36.6424, lon: 127.4890 },
  { key: '천안', lat: 36.8151, lon: 127.1139 },
  { key: '포항', lat: 36.0190, lon: 129.3435 },
  { key: '경주', lat: 35.8562, lon: 129.2247 },
  { key: '원주', lat: 37.3422, lon: 127.9202 },
  { key: '제주', lat: 33.4996, lon: 126.5312 },
];

const mngGeoCache = new Map();

const mngRouteCache = new Map();

let mngRouteReqSeq = 0;

const COMPANY_OFFICE_REGEX = /^(?:(?:주식회사|\(주\))\s*)?(?:본사|회사|사무실|사옥|서교동\s*사옥|엠피엠지(?:\s*뮤직)?|mpmg(?:\s*music)?)(?:\s*(?:사옥|본사|사무실|회의실|연습실|스튜디오|로비|지하|b\d|\d+층|\d+호).*|\s*\([^)]*\))?$/i;

export function normalizeCompanyLocation(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const compact = s.replace(/\s+/g, ' ').trim();
  if (COMPANY_OFFICE_REGEX.test(compact)) return MNG_OFFICE_ORIGIN;
  const bare = compact.replace(/\([^)]*\)/g, '').trim();
  if (bare && COMPANY_OFFICE_REGEX.test(bare)) return MNG_OFFICE_ORIGIN;
  if (/^서울\s*마포구\s*서강로\s*78\b/.test(compact) || /^마포구\s*서강로\s*78\b/.test(compact) || /^서강로\s*78\b/.test(compact)) {
    return MNG_OFFICE_ORIGIN;
  }
  return compact;
}

function extractKoreanAddressCandidates(rawQuery) {
  const normalized = normalizeCompanyLocation(rawQuery);
  if (!normalized) return [];
  const out = [];
  const addUnique = (v) => {
    const t = String(v || '').replace(/\s+/g, ' ').trim();
    if (t && t.length >= 2 && !out.includes(t)) out.push(t);
  };

  const noParens = normalized.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  // 1. 순수 도로명 주소 추출 (건물명·상호명·층수 완전 무시)
  const roadMatch = noParens.match(/(?:(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?:특별시|광역시|특별자치시|특별자치도|도)?\s+)?(?:[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|시|군|구)\s+)*[가-힣0-9]+(?:대로|로|길)\s*\d+(?:-\d+)?/);
  if (roadMatch) addUnique(roadMatch[0]);

  // 2. 순수 지번 주소 추출 (건물명·상호명·층수 완전 무시)
  const jibunMatch = noParens.match(/(?:(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)(?:특별시|광역시|특별자치시|특별자치도|도)?\s+)?(?:[가-힣]+(?:특별시|광역시|특별자치시|특별자치도|시|군|구)\s+)*[가-힣0-9]+(?:읍|면|동|가|리)\s+(?:산\s*)?\d+(?:-\d+)?/);
  if (jibunMatch) addUnique(jibunMatch[0]);

  // 3. 원본 및 층수/홀명 제거본
  addUnique(normalized);
  const cleaned = noParens
    .replace(/(?:지하\s*)?B?\d+\s*(?:층|호|F)\S*/gi, ' ')
    .replace(/대공연장|소공연장|드림홀|아트홀\s*내|콘서트홀|스튜디오/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  addUnique(cleaned);

  // 4. 쉼표/슬래시 구분 시 앞/뒤 세그먼트
  for (const seg of cleaned.split(/[,/|]/)) {
    addUnique(seg);
  }
  return out;
}

async function geocodeKoreanPlace(rawQuery) {
  const q = normalizeCompanyLocation(rawQuery);
  if (!q) return null;
  const cacheKey = q.toLowerCase();
  if (mngGeoCache.has(cacheKey)) return mngGeoCache.get(cacheKey);

  const qLow = q.toLowerCase();
  for (const entry of KR_VENUE_COORDS) {
    if (entry.keys.some((k) => qLow.includes(k))) {
      const hit = { lat: entry.lat, lon: entry.lon, approx: false };
      mngGeoCache.set(cacheKey, hit);
      return hit;
    }
  }

  const candidates = extractKoreanAddressCandidates(q);
  for (const tryQ of candidates.slice(0, 4)) {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&countrycodes=kr&limit=1&accept-language=ko&q=${encodeURIComponent(tryQ)}`
      );
      if (res.ok) {
        const arr = await res.json();
        if (Array.isArray(arr) && arr[0]?.lat && arr[0]?.lon) {
          const hit = { lat: Number(arr[0].lat), lon: Number(arr[0].lon), approx: false };
          mngGeoCache.set(cacheKey, hit);
          return hit;
        }
      }
    } catch (_) {}
  }

  for (const tryQ of candidates.slice(0, 2)) {
    try {
      const res = await fetch(`https://photon.komoot.io/api/?limit=1&q=${encodeURIComponent(tryQ)}`);
      if (res.ok) {
        const data = await res.json();
        const coords = data?.features?.[0]?.geometry?.coordinates;
        if (Array.isArray(coords) && coords.length >= 2) {
          const hit = { lat: Number(coords[1]), lon: Number(coords[0]), approx: false };
          mngGeoCache.set(cacheKey, hit);
          return hit;
        }
      }
    } catch (_) {}
  }

  for (const c of KR_CITY_FALLBACK) {
    if (q.includes(c.key)) {
      const hit = { lat: c.lat, lon: c.lon, approx: true };
      mngGeoCache.set(cacheKey, hit);
      return hit;
    }
  }
  return null;
}

function haversineKm(a, b) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const x =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const MNG_ARRIVAL_BUFFER_MIN = 20;

let currentMngRouteInfo = null;

export const tpState = { ampm: 'PM', hour12: 5, minute: 0 };

// KTX·SRT / 국내선 항공 표준 소요시간 참고 테이블 (공공데이터포털 API 522/지연 시 무중단 안내용)
const KR_RAIL_GUIDE = [
  { keys: ['부산', '해운대', '벡스코', '삼락'], dep: '서울', arr: '부산', minDur: 155, headway: '15~25분', hub: '부산역' },
  { keys: ['대구', '수성', '대덕문화전당'], dep: '서울', arr: '동대구', minDur: 105, headway: '15~25분', hub: '동대구역' },
  { keys: ['대전'], dep: '서울', arr: '대전', minDur: 60, headway: '10~20분', hub: '대전역' },
  { keys: ['광주'], dep: '용산', arr: '광주송정', minDur: 110, headway: '20~35분', hub: '광주송정역' },
  { keys: ['울산'], dep: '서울', arr: '울산', minDur: 135, headway: '20~35분', hub: '울산역' },
  { keys: ['익산'], dep: '용산', arr: '익산', minDur: 80, headway: '20~30분', hub: '익산역' },
  { keys: ['전주'], dep: '용산', arr: '전주', minDur: 100, headway: '30~45분', hub: '전주역' },
  { keys: ['여수'], dep: '용산', arr: '여수EXPO', minDur: 175, headway: '40~60분', hub: '여수엑스포역' },
  { keys: ['순천'], dep: '용산', arr: '순천', minDur: 155, headway: '40~60분', hub: '순천역' },
  { keys: ['목포'], dep: '용산', arr: '목포', minDur: 145, headway: '40~60분', hub: '목포역' },
  { keys: ['강릉'], dep: '서울', arr: '강릉', minDur: 115, headway: '30~60분', hub: '강릉역' },
  { keys: ['원주'], dep: '청량리', arr: '원주', minDur: 48, headway: '30~50분', hub: '원주역' },
  { keys: ['춘천'], dep: '용산', arr: '춘천', minDur: 75, headway: '30~50분', hub: '춘천역' },
  { keys: ['포항'], dep: '서울', arr: '포항', minDur: 145, headway: '40~60분', hub: '포항역' },
  { keys: ['경주'], dep: '서울', arr: '경주', minDur: 125, headway: '30~50분', hub: '경주역' },
  { keys: ['안동'], dep: '청량리', arr: '안동', minDur: 125, headway: '60분', hub: '안동역' },
  { keys: ['구미', '김천'], dep: '서울', arr: '김천(구미)', minDur: 85, headway: '30~45분', hub: '김천구미역' },
  { keys: ['창원', '마산'], dep: '서울', arr: '창원중앙', minDur: 165, headway: '40~60분', hub: '창원중앙역' },
  { keys: ['진주'], dep: '서울', arr: '진주', minDur: 205, headway: '60분', hub: '진주역' },
  { keys: ['청주', '오송', '세종'], dep: '서울', arr: '오송', minDur: 50, headway: '15~25분', hub: '오송역' },
  { keys: ['천안', '아산'], dep: '서울', arr: '천안아산', minDur: 38, headway: '15~25분', hub: '천안아산역' },
  { keys: ['공주'], dep: '용산', arr: '공주', minDur: 65, headway: '40~60분', hub: '공주역' },
  { keys: ['논산'], dep: '용산', arr: '논산', minDur: 85, headway: '50~60분', hub: '논산역' },
];

const KR_FLIGHT_GUIDE = [
  { keys: ['제주', '서귀포'], dep: '김포', arr: '제주', minDur: 70, headway: '10~20분' },
  { keys: ['부산', '김해', '삼락'], dep: '김포', arr: '김해', minDur: 60, headway: '30~45분' },
  { keys: ['대구'], dep: '김포', arr: '대구', minDur: 55, headway: '일 2~4편' },
  { keys: ['광주'], dep: '김포', arr: '광주', minDur: 55, headway: '일 4~6편' },
  { keys: ['여수'], dep: '김포', arr: '여수', minDur: 60, headway: '일 4~6편' },
  { keys: ['울산'], dep: '김포', arr: '울산', minDur: 60, headway: '일 4~6편' },
  { keys: ['포항', '경주'], dep: '김포', arr: '포항경주', minDur: 60, headway: '일 2편' },
  { keys: ['사천', '진주'], dep: '김포', arr: '사천', minDur: 60, headway: '일 2편' },
];

const MNG_ICONS = {
  route: '<svg class="mng-head-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/></svg>',
  swap: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M7 16V4m0 0L3 8m4-4l4 4"/><path d="M17 8v12m0 0l4-4m-4 4l-4-4"/></svg>',
  reset: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg>',
  ext: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 17 17 7"/><path d="M7 7h10v10"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  remove: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>',
  gps: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><circle cx="12" cy="12" r="7"/></svg>',
};

function extractTargetArrivalFromSchedule(scheduleCtx) {
  const startTime = scheduleCtx?.startTime || '';
  if (startTime && startTime !== '00:00') return startTime.slice(0, 5);
  const memo = String(scheduleCtx?.memo ?? $('schMemo')?.value ?? '');
  if (!memo) return '';
  const patterns = [
    /(\d{1,2}:\d{2})\s*(?:현장\s*도착|현장도착|도착)/,
    /(\d{1,2}:\d{2})\s*(?:콜|집합|출근|스탠바이)/,
    /(\d{1,2}:\d{2})\s*(?:리허설|사운드체크|사체|녹화|생방|공연|본무대)/,
  ];
  for (const re of patterns) {
    const m = memo.match(re);
    if (m) {
      const [hh, mm] = m[1].split(':');
      const hNum = Number(hh);
      const mNum = Number(mm);
      if (hNum >= 0 && hNum <= 23 && mNum >= 0 && mNum <= 59) {
        return `${pad2(hNum)}:${pad2(mNum)}`;
      }
    }
  }
  return '';
}

function detectLongDistKeywords(originText, destText, titleText = '') {
  const origin = String(originText || '').trim();
  const dest = String(destText || '').trim();
  const combined = `${origin} ${dest} ${titleText}`;
  const matchedRail = REGIONAL_RAIL_KEYWORDS.find((kw) => combined.includes(kw)) || '';
  const matchedFlight = FLIGHT_KEYWORDS.find((kw) => combined.includes(kw)) || '';
  const airHubRail = ['부산', '대구', '광주', '여수', '울산', '포항', '진주', '사천'].includes(matchedRail);
  return {
    matchedRail,
    matchedFlight,
    isLongDist: Boolean(matchedRail || matchedFlight),
    needRail: Boolean(matchedRail),
    needFlight: Boolean(matchedFlight) || airHubRail,
  };
}

function wgs84ToWebMercator(lat, lng) {
  const x = (lng * 20037508.34) / 180;
  const y = (Math.log(Math.tan(((90 + lat) * Math.PI) / 360)) / (Math.PI / 180)) * (20037508.34 / 180);
  return { x: x.toFixed(6), y: y.toFixed(6) };
}

function buildNaverTransitUrl(origin, dest, routeData = null) {
  const oText = String(origin || MNG_OFFICE_ORIGIN).trim();
  const dText = String(dest || '').trim();
  if (!dText) return 'https://map.naver.com/p/directions/-/-/-/transit';
  const oc = routeData?.originCoord;
  const dc = routeData?.destCoord;
  if (oc?.lat && oc?.lng && dc?.lat && dc?.lng) {
    const sm = wgs84ToWebMercator(oc.lat, oc.lng);
    const em = wgs84ToWebMercator(dc.lat, dc.lng);
    const sName = encodeURIComponent(String(routeData.originName || oText).replace(/[\/,]/g, ' ').trim());
    const eName = encodeURIComponent(String(routeData.destName || dText).replace(/[\/,]/g, ' ').trim());
    return `https://map.naver.com/p/directions/${sm.x},${sm.y},${sName},,ADDRESS_POI/${em.x},${em.y},${eName},,ADDRESS_POI/-/transit/0`;
  }
  return `https://map.naver.com/p/search/${encodeURIComponent(dText)}`;
}

function getMngTargetArrivalTime() {
  return ($('mngTargetTime')?.value || '').trim();
}

function syncMngTimeTriggerUI() {
  const pill = $('btnMngTimeTrigger');
  if (!pill) return;
  const val = getMngTargetArrivalTime();
  const modeSuffix = appRuntime.mngTransitMode === 'depart' ? '출발' : '도착';
  if (val) {
    pill.classList.add('is-set');
    pill.innerHTML = `${MNG_ICONS.clock}<span>${esc(val)} ${modeSuffix}</span>`;
  } else {
    pill.classList.remove('is-set');
    pill.innerHTML = `${MNG_ICONS.clock}<span>${modeSuffix} 시각</span>`;
  }
}

export function setMngTargetArrivalTime(hhmm, triggerRecalc = true) {
  const inp = $('mngTargetTime');
  if (inp) inp.value = hhmm || '';
  syncMngTimeTriggerUI();
  if (triggerRecalc) {
    if (currentMngRouteInfo) renderDriveCard(currentMngRouteInfo);
    refreshMngTimetablesFromInputs(false);
  }
}

export function renderTimePickerModalState() {
  const h24 = tpState.ampm === 'AM'
    ? (tpState.hour12 === 12 ? 0 : tpState.hour12)
    : (tpState.hour12 === 12 ? 12 : tpState.hour12 + 12);
  const disp = $('tpDisplayTime');
  if (disp) disp.textContent = `${pad2(h24)}:${pad2(tpState.minute)}`;

  document.querySelectorAll('[data-tp-ampm]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tpAmpm === tpState.ampm);
  });

  const hGrid = $('tpHourGrid');
  if (hGrid) {
    const hours = [12, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    hGrid.innerHTML = hours.map((h) => {
      const dispH = tpState.ampm === 'AM' ? (h === 12 ? '00' : pad2(h)) : (h === 12 ? '12' : pad2(h + 12));
      return `<button type="button" class="tp-cell ${tpState.hour12 === h ? 'active' : ''}" data-tp-hour="${h}">${dispH}</button>`;
    }).join('');
  }

  const mGrid = $('tpMinGrid');
  if (mGrid) {
    const mins = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55];
    mGrid.innerHTML = mins.map((m) =>
      `<button type="button" class="tp-cell ${tpState.minute === m ? 'active' : ''}" data-tp-min="${m}">${pad2(m)}</button>`
    ).join('');
  }
}

export function openMngTimePicker() {
  const cur = getMngTargetArrivalTime() || '17:00';
  const [hh, mm] = cur.split(':').map(Number);
  const h24 = Number.isFinite(hh) ? hh : 17;
  const mVal = Number.isFinite(mm) ? Math.round(mm / 5) * 5 % 60 : 0;
  tpState.ampm = h24 < 12 ? 'AM' : 'PM';
  tpState.hour12 = h24 % 12 === 0 ? 12 : h24 % 12;
  tpState.minute = mVal;
  renderTimePickerModalState();
  openModal('mngTimeModal');
}

const WP_LABEL_PRESETS = ['헤메샵', '경유'];
const WP_STAY_PRESETS = [30, 60, 90, 120, 150];
const BUFFER_PRESETS = [15, 30, 45, 60];
const OFFICE_DEPART_EXTRA_MIN = 10;

export function createDefaultWaypoint(preset = {}) {
  const rawLabel = String(preset.label || '헤메샵').trim();
  const normLabel = rawLabel === '경유' ? '경유' : '헤메샵';
  return {
    addr: String(preset.addr || ''),
    coord: preset.coord || null,
    stayMin: Number.isFinite(Number(preset.stayMin)) ? Math.max(0, Number(preset.stayMin)) : 120,
    label: normLabel,
  };
}

function normalizeWpObj(wp) {
  if (typeof wp === 'string') {
    return createDefaultWaypoint({ addr: wp, stayMin: 120, label: '헤메샵' });
  }
  if (!wp || typeof wp !== 'object') return createDefaultWaypoint();
  const rawLabel = String(wp.label || '헤메샵').trim();
  return {
    addr: String(wp.addr || ''),
    coord: wp.coord && Number.isFinite(wp.coord.lat) && Number.isFinite(wp.coord.lng) ? wp.coord : null,
    stayMin: Math.max(0, Math.min(720, Math.round(Number(wp.stayMin || 0)))),
    label: rawLabel === '경유' ? '경유' : '헤메샵',
  };
}

function getNormalizedWaypoints() {
  if (!Array.isArray(appRuntime.mngWaypoints)) appRuntime.mngWaypoints = [];
  appRuntime.mngWaypoints = appRuntime.mngWaypoints.slice(0, 2).map(normalizeWpObj);
  return appRuntime.mngWaypoints;
}

function getActiveWaypointObjs() {
  return getNormalizedWaypoints()
    .map((wp) => ({ ...wp, addr: normalizeCompanyLocation(wp.addr) }))
    .filter((wp) => Boolean(wp.addr || wp.coord));
}

function isOriginOfficeAddr(rawOrigin) {
  const norm = normalizeCompanyLocation(rawOrigin || '');
  return norm === MNG_OFFICE_ORIGIN || /서강로\s*78/.test(norm);
}

function formatClockMinutes(totalMins) {
  if (!Number.isFinite(totalMins)) return '';
  let m = Math.round(totalMins);
  let prefix = '';
  if (m < 0) {
    m += 1440;
    prefix = '전날 ';
  } else if (m >= 1440) {
    m -= 1440;
    prefix = '익일 ';
  }
  return `${prefix}${pad2(Math.floor(m / 60) % 24)}:${pad2(m % 60)}`;
}

function getCurrentArrivalBufferMin() {
  const b = Number(appRuntime.mngArrivalBufferMin);
  return Number.isFinite(b) && b >= 0 ? Math.round(b) : 30;
}

function getEffectiveLegsMinutes(routeObj, activeWps, originFromOffice) {
  let rawLegs = null;
  if (Array.isArray(routeObj?.legs) && routeObj.legs.length === activeWps.length + 1) {
    rawLegs = routeObj.legs.map((lg) => Math.max(1, Math.round(lg.durationMin || 0)));
  } else if (activeWps.length === 0 && Number.isFinite(routeObj?.durationMin)) {
    rawLegs = [Math.max(1, Math.round(routeObj.durationMin))];
  }
  if (!rawLegs) return null;
  const effLegs = rawLegs.slice();
  if (originFromOffice && effLegs.length > 0) {
    effLegs[0] += OFFICE_DEPART_EXTRA_MIN;
  }
  return { rawLegs, effLegs };
}

function computeTimeBeforeTarget(totalMinutes) {
  const targetVal = getMngTargetArrivalTime();
  if (!targetVal) return '';
  const targetMin = timeToMin(targetVal);
  if (targetMin === null || !Number.isFinite(totalMinutes)) return '';
  return formatClockMinutes(targetMin - Math.round(totalMinutes));
}

function computeRecommendedDeparture(durationMin, extraBuffer = getCurrentArrivalBufferMin(), officeExtraMin = 0) {
  const staySum = getActiveWaypointObjs().reduce((acc, wp) => acc + (wp.stayMin || 0), 0);
  const mode = appRuntime.mngTransitMode === 'depart' ? 'depart' : 'arrive';
  const targetVal = getMngTargetArrivalTime();
  if (!targetVal) return '';
  const baseMin = timeToMin(targetVal);
  if (baseMin === null) return '';
  const totalElapsed = Math.round(durationMin) + officeExtraMin + staySum;
  if (mode === 'depart') {
    return `${formatClockMinutes(baseMin + totalElapsed)} 도착`;
  }
  const dep = formatClockMinutes(baseMin - totalElapsed - extraBuffer);
  return dep ? `${dep} 출발` : '';
}

function extractShortPlaceTag(rawAddr) {
  const clean = String(rawAddr || '').trim();
  if (!clean) return '';
  if (clean === MNG_OFFICE_ORIGIN || /서강로\s*78/.test(clean)) return '사무실';
  const beforeParen = clean.replace(/\s*\([^)]*\)\s*$/, '').trim();
  const seg = beforeParen.split(/[,/]/)[0].trim();
  return seg.length > 20 ? `${seg.slice(0, 20)}…` : seg;
}

function inferDestEventLabel(scheduleCtx) {
  const txt = `${scheduleCtx?.title || ''} ${scheduleCtx?.memo || ''}`;
  if (/리허설/.test(txt)) return '리허설 시작';
  if (/공연|콘서트|페스티벌|쇼케이스/.test(txt)) return '공연 시작';
  if (/촬영|녹화|뮤비|MV/i.test(txt)) return '촬영 시작';
  if (/라디오|생방|방송/.test(txt)) return '방송 시작';
  if (/미팅|회의/.test(txt)) return '미팅 시작';
  return '일정 시작';
}

function buildTransitTimelineModel(routeObj) {
  if (!routeObj || routeObj.isError || routeObj.isIdle || routeObj.isLoading || routeObj.isSame || routeObj.isSea) {
    return null;
  }
  const targetVal = getMngTargetArrivalTime();
  const baseMin = timeToMin(targetVal);
  if (baseMin === null) return null;

  const activeWps = getActiveWaypointObjs();
  const originText = $('mngOriginInput')?.value || routeObj.originName || MNG_OFFICE_ORIGIN;
  const destText = $('mngDestInput')?.value || routeObj.destName || '도착지';
  const originFromOffice = isOriginOfficeAddr(originText);
  const legPack = getEffectiveLegsMinutes(routeObj, activeWps, originFromOffice);
  if (!legPack) return null;

  const { rawLegs, effLegs } = legPack;
  const totalDriveEff = effLegs.reduce((a, b) => a + b, 0);
  const totalStay = activeWps.reduce((a, wp) => a + (wp.stayMin || 0), 0);
  const bufferMin = getCurrentArrivalBufferMin();
  const mode = appRuntime.mngTransitMode === 'depart' ? 'depart' : 'arrive';

  const originShort = extractShortPlaceTag(originText) || '사무실';
  const destShort = extractShortPlaceTag(destText) || '도착지';

  // 도착 역산: 현장 도착 시각 = 목표(일정 시작) 시각 - 현장 여유(기본 30분)
  const startMin = mode === 'depart' ? baseMin : (baseMin - bufferMin - totalDriveEff - totalStay);
  const steps = [];
  let cursor = startMin;

  const firstLegMeta = originFromOffice
    ? `이동 ${formatCompactDuration(effLegs[0])} (여유+10분)`
    : `이동 ${formatCompactDuration(effLegs[0])}`;

  if (activeWps.length === 0) {
    const startText = originFromOffice ? '사무실 콜' : `${originShort} 출발`;
    steps.push({ time: formatClockMinutes(cursor), text: startText, meta: firstLegMeta, tone: 'origin' });
    cursor += effLegs[0];
    const destMeta = mode === 'arrive' && bufferMin > 0
      ? `${targetVal} 기준 -${bufferMin}분`
      : '';
    steps.push({ time: formatClockMinutes(cursor), text: `현장 도착 @${destShort}`, meta: destMeta, tone: 'dest' });
  } else {
    const startText = originFromOffice ? '사무실 콜' : `${originShort} 출발`;
    steps.push({ time: formatClockMinutes(cursor), text: startText, meta: firstLegMeta, tone: 'origin' });
    cursor += effLegs[0];

    activeWps.forEach((wp, idx) => {
      const isLastWp = idx === activeWps.length - 1;
      const nextLegMin = effLegs[idx + 1] || 0;
      const isShop = wp.label === '헤메샵';
      const nextTargetLbl = isLastWp ? '현장' : activeWps[idx + 1].label;
      const wpShort = extractShortPlaceTag(wp.addr);

      if (wp.stayMin > 0) {
        const arriveLine = isShop ? '샵 도착 후 헤메 시작' : `경유지 도착${wpShort ? ` @${wpShort}` : ''}`;
        const departLine = isShop
          ? (isLastWp ? '헤메 종료 후 현장 이동' : `헤메 종료 후 ${nextTargetLbl} 이동`)
          : (isLastWp ? '경유 후 현장 이동' : `경유 후 ${nextTargetLbl} 이동`);
        steps.push({
          time: formatClockMinutes(cursor),
          text: arriveLine,
          meta: `${isShop ? '헤메' : '체류'} ${formatCompactDuration(wp.stayMin)}${isShop && wpShort ? ` · ${wpShort}` : ''}`,
          tone: 'stay',
        });
        cursor += wp.stayMin;
        steps.push({
          time: formatClockMinutes(cursor),
          text: departLine,
          meta: `이동 ${formatCompactDuration(nextLegMin)}`,
          tone: 'move',
        });
      } else {
        const passLine = isShop
          ? (isLastWp ? '샵 경유 후 현장 이동' : `샵 경유 후 ${nextTargetLbl} 이동`)
          : (isLastWp ? '경유지 경유 후 현장 이동' : `경유지 경유 후 ${nextTargetLbl} 이동`);
        steps.push({
          time: formatClockMinutes(cursor),
          text: passLine,
          meta: `이동 ${formatCompactDuration(nextLegMin)}`,
          tone: 'move',
        });
      }
      cursor += nextLegMin;
    });

    const destMeta = mode === 'arrive' && bufferMin > 0
      ? `${targetVal} 기준 -${bufferMin}분`
      : '';
    steps.push({ time: formatClockMinutes(cursor), text: `현장 도착 @${destShort}`, meta: destMeta, tone: 'dest' });
  }

  const copyText = steps.map((st) => `${st.time} ${st.text}`).join('\n');
  return { steps, copyText, totalDriveEff, rawLegs, effLegs, totalStay, bufferMin, mode, originFromOffice, targetVal };
}

export async function copyMngTimelineText() {
  const txt = String(appRuntime.mngTimelineCopyText || '').trim();
  if (!txt) {
    showToast('복사할 이동 타임라인이 없습니다. 도착/출발 시각을 먼저 설정해 주세요.', 'warn');
    return;
  }
  const ok = await copyTextToClipboard(txt);
  showToast(ok ? '이동 타임라인이 클립보드에 복사되었습니다.' : '복사에 실패했습니다.', ok ? 'default' : 'warn');
}

export function refreshMngDriveCardView() {
  syncMngTimeTriggerUI();
  if (currentMngRouteInfo) {
    renderDriveCard(currentMngRouteInfo);
  }
}

function formatCompactDuration(mins) {
  const mTotal = Math.max(1, Math.round(Number(mins || 0)));
  const h = Math.floor(mTotal / 60);
  const m = mTotal % 60;
  if (h === 0) return `${m}분`;
  if (m === 0) return `${h}시간`;
  return `${h}시간 ${m}분`;
}

function calcLegMinutes(depHHMM, arrHHMM) {
  const d = timeToMin(depHHMM);
  const a = timeToMin(arrHHMM);
  if (d === null || a === null) return null;
  return a >= d ? a - d : a + 1440 - d;
}

function getActiveMngWaypoints() {
  return getActiveWaypointObjs().map((wp) => wp.addr).filter(Boolean);
}

export function renderMngStepperRows(originVal, destVal, focusWpIdx = -1) {
  const container = $('mngStepperInputs');
  const addBtn = $('btnMngAddWaypoint');
  if (!container) return;

  const wps = getNormalizedWaypoints();
  const wpCount = wps.length;
  if (addBtn) addBtn.classList.toggle('hidden', wpCount >= 2);

  const wpRowsHtml = wps.map((wp, idx) => {
    const lbl = wpCount > 1 ? `경유${idx + 1}` : '경유';
    const labelChips = WP_LABEL_PRESETS.map(
      (l) => `<button type="button" class="mng-wp-mini-chip ${wp.label === l ? 'active' : ''}" data-wp-label="${esc(l)}" data-wp-idx="${idx}">${esc(l)}</button>`
    ).join('');
    const stayChips = WP_STAY_PRESETS.map((mins) => {
      const txt = mins % 60 === 0 ? `${mins / 60}h` : `${(mins / 60).toFixed(1)}h`;
      return `<button type="button" class="mng-wp-mini-chip ${wp.stayMin === mins ? 'active' : ''}" data-wp-stay="${mins}" data-wp-idx="${idx}">${txt}</button>`;
    }).join('');
    return `
      <div class="mng-stepper-row is-wp-block">
        <span class="mng-row-rail" aria-hidden="true"><span class="mng-rail-dot is-waypoint"></span></span>
        <div class="mng-wp-body-col">
          <div class="mng-row-body">
            <span class="mng-row-lbl is-wp">${lbl}</span>
            <input type="text" class="mng-addr-input mng-wp-input" data-wp-idx="${idx}" data-place-ac="wp" value="${esc(wp.addr)}" placeholder="헤메샵 · 경유지 장소 검색" autocomplete="off" />
            <button type="button" class="mng-row-mini-btn" data-mng-remove-wp="${idx}" aria-label="경유지 삭제">${MNG_ICONS.remove}</button>
          </div>
          <div class="mng-wp-stay-bar">
            <div class="mng-wp-chip-group" aria-label="경유 활동">${labelChips}</div>
            <div class="mng-wp-stay-right">
              <div class="mng-wp-chip-group" aria-label="체류 소요시간">${stayChips}</div>
              <label class="mng-wp-min-box" title="소요시간 직접 입력(분)">
                <input type="number" inputmode="numeric" class="mng-wp-min-input" data-wp-stay-input="${idx}" min="0" max="720" step="5" value="${wp.stayMin}" aria-label="소요시간(분)" />
                <span>분</span>
              </label>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <label class="mng-stepper-row">
      <span class="mng-row-rail" aria-hidden="true"><span class="mng-rail-dot is-origin"></span></span>
      <span class="mng-row-body">
        <span class="mng-row-lbl">출발</span>
        <input type="text" id="mngOriginInput" class="mng-addr-input" data-place-ac="origin" value="${esc(originVal)}" placeholder="출발지 장소·주소 검색" autocomplete="off" />
        <button type="button" id="btnMngMyLocation" class="mng-row-mini-btn ${appRuntime.mngOriginGps ? 'is-gps-active' : ''}" aria-label="현재 위치로 출발지 설정">${MNG_ICONS.gps}</button>
      </span>
    </label>
    ${wpRowsHtml}
    <label class="mng-stepper-row">
      <span class="mng-row-rail" aria-hidden="true"><span class="mng-rail-dot is-dest"></span></span>
      <span class="mng-row-body">
        <span class="mng-row-lbl">도착</span>
        <input type="text" id="mngDestInput" class="mng-addr-input" data-place-ac="dest" value="${esc(destVal)}" placeholder="도착지 장소·주소 검색" autocomplete="off" />
      </span>
    </label>
  `;

  if (focusWpIdx >= 0) {
    const targetInp = container.querySelector(`.mng-wp-input[data-wp-idx="${focusWpIdx}"]`);
    if (targetInp) targetInp.focus();
  }
}

export async function applyCurrentLocationToOrigin() {
  const gpsBtn = $('btnMngMyLocation');
  if (!navigator.geolocation) {
    showToast('이 브라우저에서는 현재 위치 기능을 지원하지 않습니다.', 'warn');
    return;
  }
  if (gpsBtn) gpsBtn.classList.add('is-locating');

  navigator.geolocation.getCurrentPosition(
    async (pos) => {
      const lat = Number(pos.coords.latitude.toFixed(6));
      const lng = Number(pos.coords.longitude.toFixed(6));
      appRuntime.mngOriginGps = { lat, lng };
      let label = `현재 위치 (${lat.toFixed(4)}, ${lng.toFixed(4)})`;

      // 1순위: Cloudflare Worker 카카오 역지오코딩
      if (MNG_TRANSIT_PROXY_URL) {
        try {
          const r = await fetch(`${MNG_TRANSIT_PROXY_URL}/revgeo?lat=${lat}&lng=${lng}`);
          if (r.ok) {
            const d = await r.json();
            if (d?.ok && d.address) label = d.address;
          }
        } catch (_) {}
      }
      // 2순위 폴백: OpenStreetMap 역지오코딩
      if (label.startsWith('현재 위치 (')) {
        try {
          const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&accept-language=ko&lat=${lat}&lon=${lng}`);
          if (r.ok) {
            const d = await r.json();
            const a = d?.address || {};
            const parts = [a.city || a.province, a.borough || a.county || a.suburb, a.road || a.quarter || a.neighbourhood].filter(Boolean);
            if (parts.length > 0) label = parts.join(' ');
          }
        } catch (_) {}
      }

      const oEl = $('mngOriginInput');
      if (oEl) oEl.value = label;
      const btnNow = $('btnMngMyLocation');
      if (btnNow) {
        btnNow.classList.remove('is-locating');
        btnNow.classList.add('is-gps-active');
      }
      calculateMngDriveTime(true);
      refreshMngTimetablesFromInputs(false);
      showToast('현재 위치가 출발지로 설정되었습니다.');
    },
    (err) => {
      const btnNow = $('btnMngMyLocation');
      if (btnNow) btnNow.classList.remove('is-locating');
      const msg =
        err?.code === 1
          ? '위치 권한이 거부되었습니다. 브라우저 설정에서 위치 접근을 허용해 주세요.'
          : '현재 위치를 가져오지 못했습니다. 잠시 후 다시 시도해 주세요.';
      showToast(msg, 'warn');
    },
    { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
  );
}

function renderDriveCard(obj) {
  const card = $('btnMngDriveTime');
  if (!card) return;

  currentMngRouteInfo = obj && !obj.isError && !obj.isIdle && !obj.isLoading ? obj : null;
  if (!currentMngRouteInfo || obj.isSame || obj.isSea) { appRuntime.mngTimelineCopyText = ''; const tlHide = $('mngTimelineBox'); if (tlHide) { tlHide.classList.add('hidden'); tlHide.innerHTML = ''; } }

  if (!obj || obj.isIdle) {
    card.className = 'mng-drive-card is-idle';
    card.innerHTML = `<div class="mng-drive-left"><span class="mng-drive-sub">${esc(obj?.text || '도착지를 입력하면 최단시간을 계산합니다')}</span></div>`;
    return;
  }
  if (obj.isLoading) {
    card.className = 'mng-drive-card';
    card.innerHTML = `<div class="mng-drive-left"><span class="mng-drive-sub" style="color:var(--brand-mpmg);">최단 차량 시간 계산 중...</span></div>`;
    return;
  }
  if (obj.isError) {
    card.className = 'mng-drive-card is-error';
    card.innerHTML = `<div class="mng-drive-left"><span class="mng-drive-main mng-drive-error-text" style="font-size:13px;">${esc(obj.text)}</span><span class="mng-drive-sub">시·구 또는 도로명 주소를 입력해 주세요</span></div>`;
    return;
  }
  if (obj.isSame) {
    card.className = 'mng-drive-card is-idle';
    card.innerHTML = `<div class="mng-drive-left"><span class="mng-drive-main" style="font-size:13px;">${esc(obj.text)}</span><span class="mng-drive-sub">${esc(MNG_OFFICE_ORIGIN)}</span></div>`;
    return;
  }
  if (obj.isSea) {
    card.className = 'mng-drive-card';
    card.innerHTML = `<div class="mng-drive-left"><span class="mng-drive-main" style="font-size:13.5px;">항공 이동 구간</span><span class="mng-drive-sub">육로 차량 이동 불가 · 아래 항공 일정을 확인하세요</span></div>`;
    return;
  }

  const activeWps = getActiveWaypointObjs();
  const originInputVal = $('mngOriginInput')?.value || obj.originName || MNG_OFFICE_ORIGIN;
  const originFromOffice = isOriginOfficeAddr(originInputVal);
  const officeExtraMin = originFromOffice ? OFFICE_DEPART_EXTRA_MIN : 0;
  const effTotalDriveMin = Math.round(obj.durationMin || 0) + officeExtraMin;
  const durText = formatCompactDuration(effTotalDriveMin);
  const kmNum = Number(obj.distanceKm || 0);
  const kmText = kmNum >= 100 ? `${Math.round(kmNum)}km` : `${kmNum.toFixed(1)}km`;
  const totalStayMin = activeWps.reduce((acc, wp) => acc + (wp.stayMin || 0), 0);
  const bufMin = getCurrentArrivalBufferMin();
  const depPill = computeRecommendedDeparture(obj.durationMin, bufMin, officeExtraMin);
  const subParts = [kmText];
  if (originFromOffice) subParts.push('사무실 여유 +10분');
  if (totalStayMin > 0) subParts.push(`체류 ${formatCompactDuration(totalStayMin)}`);
  if (obj.toll > 0) subParts.push(`통행료 ${obj.toll.toLocaleString('ko-KR')}원`);
  subParts.push(obj.isLive ? '최단시간' : '예상 경로');

  let legsHtml = '';
  const legPack = getEffectiveLegsMinutes(obj, activeWps, originFromOffice);
  if (legPack && legPack.effLegs.length > 0) {
    const stopLabels = ['출발지', ...activeWps.map((wp) => wp.label || '헤메샵'), '도착지'];
    const legSegments = legPack.effLegs.map((mins, i) => {
      const fromLbl = stopLabels[i] || `경유${i}`;
      const toLbl = stopLabels[i + 1] || '도착지';
      return `<span class="mng-leg-seg"><span>${esc(fromLbl)}</span> <span class="mng-leg-paren">(${esc(formatCompactDuration(mins))})</span> <span>${esc(toLbl)}</span></span>`;
    });
    legsHtml = `<div class="mng-legs-strip">${legSegments.join('<span class="mng-leg-slash" aria-hidden="true">/</span>')}</div>`;
  }

  const departSubTxt = appRuntime.mngTransitMode === 'depart'
    ? `총 ${formatCompactDuration(effTotalDriveMin + totalStayMin)}`
    : `도착 여유 ${bufMin}분`;

  card.className = `mng-drive-card ${obj.isLive ? 'is-live' : ''}`;
  card.innerHTML = `
    <div class="mng-drive-left">
      <div class="mng-drive-main">
        ${obj.isLive ? '<span class="mng-live-dot" aria-hidden="true"></span>' : ''}
        <span class="mng-drive-mode-tag">${Array.isArray(obj.legs) && obj.legs.length > 1 ? '총 차량' : '차량'}</span>
        <span>${esc(durText)}</span>
      </div>
      <div class="mng-drive-sub">${esc(subParts.join(' · '))}</div>
    </div>
    ${depPill ? `<div class="mng-drive-right"><span class="mng-depart-pill">${esc(depPill)}</span><span class="mng-depart-sub">${esc(departSubTxt)}</span></div>` : ''}
    ${legsHtml}
  `;

  const tlBox = $('mngTimelineBox');
  if (tlBox) {
    const tl = buildTransitTimelineModel(obj);
    if (!tl || tl.steps.length === 0) {
      appRuntime.mngTimelineCopyText = '';
      tlBox.classList.add('hidden');
      tlBox.innerHTML = '';
    } else {
      appRuntime.mngTimelineCopyText = tl.copyText;
      const mode = tl.mode;
      const bufChips = BUFFER_PRESETS.map(
        (b) => `<button type="button" class="mng-tl-mini-btn ${bufMin === b ? 'active' : ''}" data-mng-buffer="${b}">${b}분</button>`
      ).join('');
      const rowsHtml = tl.steps.map((st) => `
        <div class="mng-tl-row is-${st.tone}">
          <span class="mng-tl-time">${esc(st.time)}</span>
          <span class="mng-tl-dot" aria-hidden="true"></span>
          <span class="mng-tl-desc">${esc(st.text)}</span>
          ${st.meta ? `<span class="mng-tl-meta">${esc(st.meta)}</span>` : ''}
        </div>
      `).join('');
      tlBox.classList.remove('hidden');
      tlBox.innerHTML = `
        <div class="mng-tl-head">
          <div class="mng-tl-head-left">
            <div class="mng-tl-mode-seg" role="tablist">
              <button type="button" class="mng-tl-mode-btn ${mode === 'arrive' ? 'active' : ''}" data-mng-mode="arrive">도착 역산</button>
              <button type="button" class="mng-tl-mode-btn ${mode === 'depart' ? 'active' : ''}" data-mng-mode="depart">출발 계산</button>
            </div>
            ${mode === 'arrive' ? `<div class="mng-tl-buf-wrap"><span class="mng-tl-buf-lbl">여유</span>${bufChips}</div>` : ''}
          </div>
          <button type="button" id="btnCopyMngTimeline" class="btn btn-sm mng-tl-copy-btn">타임라인 복사</button>
        </div>
        <div class="mng-tl-list">${rowsHtml}</div>
      `;
    }
  }
}

function buildFlightSearchUrl(origin, dest, schDate, schTitle = '') {
  const ld = detectLongDistKeywords(origin, dest, schTitle);
  const flightDest = ld.matchedFlight || ld.matchedRail || dest || '제주';
  const originCity = REGIONAL_RAIL_KEYWORDS.find((kw) => origin.includes(kw)) || FLIGHT_KEYWORDS.find((kw) => origin.includes(kw)) || '서울';
  const destCity = dest.includes('서울') || dest.includes('마포') ? '서울' : flightDest;
  const qFlight = originCity === destCity
    ? `서울에서 ${flightDest} ${schDate} 항공편`
    : `${originCity}에서 ${destCity} ${schDate} 항공편`;
  return `https://www.google.com/travel/flights?q=${encodeURIComponent(qFlight)}`;
}

export function refreshMngTransitLinks(routeData = null) {
  const localCard = $('mngLocalTransitCard');
  if (!localCard) return;
  const origin = normalizeCompanyLocation($('mngOriginInput')?.value || '') || MNG_OFFICE_ORIGIN;
  const dest = normalizeCompanyLocation($('mngDestInput')?.value || '');
  const schTitle = $('schTitle')?.value || '';
  const ld = detectLongDistKeywords(origin, dest, schTitle);
  const isSea = Boolean(routeData?.isSea);
  const hasWp = getActiveMngWaypoints().length > 0;
  const isSame = Boolean(!hasWp && dest && !appRuntime.mngOriginGps && !appRuntime.mngDestGps && origin.replace(/\s+/g, '') === dest.replace(/\s+/g, ''));

  if (!dest || isSame || ld.needRail || ld.needFlight || isSea) {
    localCard.classList.add('hidden');
    localCard.innerHTML = '';
    return;
  }

  const naverUrl = buildNaverTransitUrl(origin, dest, routeData || currentMngRouteInfo);
  localCard.classList.remove('hidden');
  localCard.innerHTML = `
    <a class="mng-guide-row" href="${naverUrl}" target="_blank" rel="noopener noreferrer">
      <span class="mng-mode-title">
        <span class="mng-mode-badge">대중교통</span>
        <span class="mng-local-transit-title">지하철 · 버스 경로</span>
      </span>
      <span class="mng-transit-arrow"><span>길찾기</span>${MNG_ICONS.ext}</span>
    </a>
  `;
}

export async function calculateMngDriveTime(forceRefresh = false) {
  const origin = normalizeCompanyLocation($('mngOriginInput')?.value || '');
  const dest = normalizeCompanyLocation($('mngDestInput')?.value || '');
  const activeWps = getActiveMngWaypoints();
  if (!$('btnMngDriveTime')) return;
  refreshMngTransitLinks();

  if ((!origin && !appRuntime.mngOriginGps) || (!dest && !appRuntime.mngDestGps)) {
    renderDriveCard({ isIdle: true, text: !dest ? '도착지를 입력하면 최단시간을 계산합니다' : '출발지를 입력해 주세요' });
    return;
  }

  if (activeWps.length === 0 && !appRuntime.mngOriginGps && !appRuntime.mngDestGps && origin.replace(/\s+/g, '') === dest.replace(/\s+/g, '')) {
    renderDriveCard({ isSame: true, text: origin === MNG_OFFICE_ORIGIN ? '회사 내 일정 · 이동 없음' : '출발지 · 도착지 동일' });
    return;
  }

  const activeWpObjs = getActiveWaypointObjs();
  const oKey = appRuntime.mngOriginGps ? `${appRuntime.mngOriginGps.lat},${appRuntime.mngOriginGps.lng}` : origin.toLowerCase();
  const dKey = appRuntime.mngDestGps ? `${appRuntime.mngDestGps.lat},${appRuntime.mngDestGps.lng}` : dest.toLowerCase();
  const wpKey = activeWpObjs.map((w) => (w.coord ? `${w.coord.lat},${w.coord.lng}` : w.addr.toLowerCase())).join('|');
  const routeKey = `${oKey}__${wpKey}__${dKey}`;

  if (!forceRefresh && mngRouteCache.has(routeKey)) {
    const cached = mngRouteCache.get(routeKey);
    refreshMngTransitLinks(cached);
    renderDriveCard(cached);
    return;
  }

  const mySeq = ++mngRouteReqSeq;
  renderDriveCard({ isLoading: true });

  // 1순위: Cloudflare Worker -> 카카오 모빌리티 실시간 최단시간 (경유지 1~2개 구간별 포함)
  if (MNG_TRANSIT_PROXY_URL) {
    try {
      const qs = new URLSearchParams({ origin: origin || '현재 위치', dest: dest || '도착지', priority: 'TIME' });
      if (activeWpObjs.length > 0) {
        qs.set('waypoints', activeWpObjs.map((w) => w.addr || '').join('|'));
        if (activeWpObjs.some((w) => w.coord)) {
          qs.set('waypointCoords', activeWpObjs.map((w) => (w.coord ? `${w.coord.lat},${w.coord.lng}` : '')).join('|'));
        }
      }
      if (appRuntime.mngOriginGps) qs.set('originCoord', `${appRuntime.mngOriginGps.lat},${appRuntime.mngOriginGps.lng}`);
      if (appRuntime.mngDestGps) qs.set('destCoord', `${appRuntime.mngDestGps.lat},${appRuntime.mngDestGps.lng}`);

      const pRes = await fetch(`${MNG_TRANSIT_PROXY_URL}/drive?${qs.toString()}`);
      if (mySeq !== mngRouteReqSeq) return;
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData && pData.ok && Number.isFinite(pData.durationMin)) {
          const hasRequestedWps = activeWps.length > 0;
          const serverLegs = Array.isArray(pData.legs) && pData.legs.length === activeWps.length + 1 ? pData.legs : null;
          // 구버전 Worker로 경유지가 무시된 경우 OSRM 다중 경유 폴백으로 내려감
          if (!hasRequestedWps || serverLegs) {
            const resObj = {
              isError: false,
              isLive: true,
              durationMin: pData.durationMin,
              distanceKm: Number(pData.distanceKm || 0),
              toll: pData.toll || 0,
              legs: serverLegs,
              originName: pData.originName || origin,
              destName: pData.destName || dest,
              originCoord: pData.originCoord || appRuntime.mngOriginGps || null,
              destCoord: pData.destCoord || appRuntime.mngDestGps || null,
            };
            mngRouteCache.set(routeKey, resObj);
            refreshMngTransitLinks(resObj);
            renderDriveCard(resObj);
            return;
          }
        }
        if (pData && pData.code === 'SEA_ROUTE') {
          const resObj = { isSea: true, originCoord: pData.originCoord || null, destCoord: pData.destCoord || null };
          mngRouteCache.set(routeKey, resObj);
          refreshMngTransitLinks(resObj);
          renderDriveCard(resObj);
          return;
        }
      }
    } catch (_) {}
  }

  // 2순위 폴백: 내장/오픈 좌표 + OSRM 단일/다중 경유 경로
  const stopCoords = await Promise.all([
    appRuntime.mngOriginGps ? Promise.resolve({ lat: appRuntime.mngOriginGps.lat, lon: appRuntime.mngOriginGps.lng }) : geocodeKoreanPlace(origin),
    ...activeWpObjs.map((w) => (w.coord ? Promise.resolve({ lat: w.coord.lat, lon: w.coord.lng }) : geocodeKoreanPlace(w.addr))),
    appRuntime.mngDestGps ? Promise.resolve({ lat: appRuntime.mngDestGps.lat, lon: appRuntime.mngDestGps.lng }) : geocodeKoreanPlace(dest),
  ]);
  if (mySeq !== mngRouteReqSeq) return;

  const missingIdx = stopCoords.findIndex((c) => !c);
  if (missingIdx !== -1) {
    const missingLbl =
      missingIdx === 0
        ? '출발지'
        : missingIdx === stopCoords.length - 1
          ? '도착지'
          : activeWps.length > 1
            ? `경유${missingIdx}`
            : '경유지';
    renderDriveCard({ isError: true, text: `${missingLbl} 주소를 찾지 못했습니다` });
    return;
  }

  const hasJeju = stopCoords.some((c) => c.lat < 33.7);
  const hasMainland = stopCoords.some((c) => c.lat > 34.0);
  if (hasJeju && hasMainland) {
    const resObj = { isSea: true };
    mngRouteCache.set(routeKey, resObj);
    renderDriveCard(resObj);
    return;
  }

  let distKm = 0;
  let durMin = 0;
  let legs = null;
  try {
    const coordParam = stopCoords.map((c) => `${c.lon},${c.lat}`).join(';');
    const osrmUrl = `https://router.project-osrm.org/route/v1/driving/${coordParam}?overview=false`;
    const res = await fetch(osrmUrl);
    if (res.ok) {
      const data = await res.json();
      const route = data?.routes?.[0];
      if (route && Number.isFinite(route.duration) && Number.isFinite(route.distance)) {
        if (Array.isArray(route.legs) && route.legs.length > 1) {
          legs = route.legs.map((lg) => {
            const lKm = (lg.distance || 0) / 1000;
            const lMin = Math.max(1, Math.round(((lg.duration || 0) / 60) * (lKm < 45 ? 1.18 : 1.08)));
            return { durationMin: lMin, distanceKm: Number(lKm.toFixed(1)) };
          });
          durMin = legs.reduce((acc, lg) => acc + lg.durationMin, 0);
          distKm = route.distance / 1000;
        } else {
          distKm = route.distance / 1000;
          durMin = (route.duration / 60) * (distKm < 45 ? 1.18 : 1.08);
        }
      }
    }
  } catch (_) {}
  if (mySeq !== mngRouteReqSeq) return;

  if (!durMin || !Number.isFinite(durMin)) {
    const calcLegs = [];
    for (let i = 0; i < stopCoords.length - 1; i++) {
      const segKm = haversineKm(stopCoords[i], stopCoords[i + 1]) * 1.28;
      const segMin = Math.max(1, Math.round((segKm / (segKm < 30 ? 32 : 72)) * 60));
      calcLegs.push({ durationMin: segMin, distanceKm: Number(segKm.toFixed(1)) });
    }
    distKm = calcLegs.reduce((a, b) => a + b.distanceKm, 0);
    durMin = calcLegs.reduce((a, b) => a + b.durationMin, 0);
    if (calcLegs.length > 1) legs = calcLegs;
  }

  const resObj = {
    isError: false,
    isLive: false,
    durationMin: Math.round(durMin),
    distanceKm: Number(distKm.toFixed(1)),
    toll: 0,
    legs,
    originName: origin,
    destName: dest,
    originCoord: { lat: stopCoords[0].lat, lng: stopCoords[0].lon },
    destCoord: { lat: stopCoords[stopCoords.length - 1].lat, lng: stopCoords[stopCoords.length - 1].lon },
  };
  mngRouteCache.set(routeKey, resObj);
  refreshMngTransitLinks(resObj);
  renderDriveCard(resObj);
}

function buildFallbackGuideCard(kind, originText, destText, serverLastMile = 0) {
  const isRail = kind === 'rail';
  const table = isRail ? KR_RAIL_GUIDE : KR_FLIGHT_GUIDE;
  const destHit = table.find((r) => r.keys.some((k) => destText.includes(k)));
  const origHit = table.find((r) => r.keys.some((k) => originText.includes(k)));
  const isReverse = !destHit && Boolean(origHit);
  const rule = destHit || origHit;
  if (!rule) return '';

  const dep = isReverse ? rule.arr : rule.dep;
  const arr = isReverse ? rule.dep : rule.arr;
  const lastMile = serverLastMile > 0 ? serverLastMile : (isRail ? 20 : 30);
  const extraAirportPad = isRail ? 0 : 15;
  const boardBy = computeTimeBeforeTarget(rule.minDur + lastMile + MNG_ARRIVAL_BUFFER_MIN + extraAirportPad);
  const schDate = $('schDate')?.value || getTodayKstStr();
  const href = isRail ? KORAIL_UNIFIED_URL : buildFlightSearchUrl(originText, destText, schDate, $('schTitle')?.value || '');
  const lmLabel = isRail ? `역→현장 ${lastMile}분` : `공항→현장 ${lastMile}분`;

  return `
    <div class="mng-mode-card is-clickable ${isRail ? 'is-rail' : 'is-air'}">
      <a class="mng-guide-row" href="${href}" target="_blank" rel="noopener noreferrer">
        <div style="display:flex;flex-direction:column;gap:2px;min-width:0;">
          <div class="mng-mode-title">
            <span class="mng-mode-badge">${isRail ? 'KTX · SRT' : '항공'}</span>
            <span>${esc(dep)}→${esc(arr)}</span>
            <span class="mng-guide-time">약 ${esc(formatCompactDuration(rule.minDur))}</span>
          </div>
          <div class="mng-mode-sub">${esc(lmLabel)} · 배차 ${esc(rule.headway)}</div>
        </div>
        ${boardBy ? `<span class="mng-guide-board">${esc(boardBy)} 전 탑승</span>` : ''}
      </a>
    </div>
  `;
}

async function fetchMngTimetables(originText, destText, dateStr, targetTime, needRail, needFlight, force = false) {
  const box = $('mngTimetableBox');
  if (!box || !MNG_TRANSIT_PROXY_URL || (!needRail && !needFlight)) {
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    return;
  }
  const cacheKey = `${originText}|${destText}|${dateStr}|${targetTime || ''}|${needRail ? 1 : 0}|${needFlight ? 1 : 0}`;
  const flightUrl = buildFlightSearchUrl(originText, destText, dateStr, $('schTitle')?.value || '');

  const renderRows = (railRes, flightRes) => {
    const cards = [];
    if (needRail) {
      if (railRes?.ok && Array.isArray(railRes.items) && railRes.items.length > 0) {
        const items = railRes.items.slice(0, 3);
        const durations = items.map((it) => it.durationMin || calcLegMinutes(it.depTime, it.arrTime)).filter(Boolean);
        const minDur = durations.length > 0 ? formatCompactDuration(Math.min(...durations)) : '';
        const lmText = railRes.lastMileMin > 0 ? ` · 역→현장 ${railRes.lastMileMin}분` : '';
        const recIdx = targetTime ? items.length - 1 : 0;
        const pills = items.map((it, idx) => {
          const dMin = it.durationMin || calcLegMinutes(it.depTime, it.arrTime);
          const durTxt = dMin ? formatCompactDuration(dMin) : '';
          return `<a class="mng-tt-pill is-rail ${idx === recIdx ? 'is-rec' : ''}" href="${KORAIL_UNIFIED_URL}" target="_blank" rel="noopener noreferrer"><span class="tt-kind">${esc(it.trainType)}</span><span>${esc(it.depTime)}→${esc(it.arrTime)}</span>${durTxt ? `<span class="tt-dur">${esc(durTxt)}</span>` : ''}</a>`;
        }).join('');
        cards.push(`
          <div class="mng-mode-card is-rail">
            <div class="mng-mode-head">
              <span class="mng-mode-title"><span class="mng-mode-badge">KTX · SRT</span><span>${esc(railRes.depStation || '서울')}→${esc(railRes.arrStation || '')}</span></span>
              <span class="mng-mode-sub">${minDur ? `최소 ${esc(minDur)}` : ''}${esc(lmText)}</span>
            </div>
            <div class="mng-tt-pills">${pills}</div>
          </div>
        `);
      } else {
        const fbRail = buildFallbackGuideCard('rail', originText, destText, railRes?.lastMileMin || 0);
        if (fbRail) cards.push(fbRail);
      }
    }

    if (needFlight) {
      if (flightRes?.ok && Array.isArray(flightRes.items) && flightRes.items.length > 0) {
        const items = flightRes.items.slice(0, 3);
        const durations = items.map((it) => it.durationMin || calcLegMinutes(it.depTime, it.arrTime)).filter(Boolean);
        const minDur = durations.length > 0 ? formatCompactDuration(Math.min(...durations)) : '';
        const lmText = flightRes.lastMileMin > 0 ? ` · 공항→현장 ${flightRes.lastMileMin}분` : '';
        const recIdx = targetTime ? items.length - 1 : 0;
        const pills = items.map((it, idx) => {
          const dMin = it.durationMin || calcLegMinutes(it.depTime, it.arrTime);
          const durTxt = dMin ? formatCompactDuration(dMin) : '';
          return `<a class="mng-tt-pill is-air ${idx === recIdx ? 'is-rec' : ''}" href="${flightUrl}" target="_blank" rel="noopener noreferrer"><span class="tt-kind">${esc(it.airline)}</span><span>${esc(it.depTime)}→${esc(it.arrTime)}</span>${durTxt ? `<span class="tt-dur">${esc(durTxt)}</span>` : ''}</a>`;
        }).join('');
        cards.push(`
          <div class="mng-mode-card is-air">
            <div class="mng-mode-head">
              <span class="mng-mode-title"><span class="mng-mode-badge">항공</span><span>${esc(flightRes.depAirport || '김포')}→${esc(flightRes.arrAirport || '')}</span></span>
              <span class="mng-mode-sub">${minDur ? `비행 ${esc(minDur)}` : ''}${esc(lmText)}</span>
            </div>
            <div class="mng-tt-pills">${pills}</div>
          </div>
        `);
      } else {
        const fbAir = buildFallbackGuideCard('flight', originText, destText, flightRes?.lastMileMin || 0);
        if (fbAir) cards.push(fbAir);
      }
    }

    if (cards.length > 0) {
      box.classList.remove('hidden');
      box.innerHTML = cards.join('');
    } else {
      box.classList.add('hidden');
      box.innerHTML = '';
    }
  };

  if (!force && mngTimetableCache.has(cacheKey)) {
    const c = mngTimetableCache.get(cacheKey);
    renderRows(c.rail, c.flight);
    return;
  }

  const mySeq = ++mngTimetableReqSeq;
  box.classList.remove('hidden');
  box.innerHTML = '<div class="mng-tt-note">열차·항공 시간표 조회 중...</div>';

  const timeParam = targetTime ? `&time=${encodeURIComponent(targetTime)}&buffer=${MNG_ARRIVAL_BUFFER_MIN}` : '';
  const originParam = originText ? `&origin=${encodeURIComponent(originText)}` : '';
  const [railRes, flightRes] = await Promise.all([
    needRail
      ? fetch(`${MNG_TRANSIT_PROXY_URL}/train?dest=${encodeURIComponent(destText)}${originParam}&date=${encodeURIComponent(dateStr)}${timeParam}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
    needFlight
      ? fetch(`${MNG_TRANSIT_PROXY_URL}/flight?dest=${encodeURIComponent(destText)}${originParam}&date=${encodeURIComponent(dateStr)}${timeParam}`)
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      : Promise.resolve(null),
  ]);
  if (mySeq !== mngTimetableReqSeq) return;
  mngTimetableCache.set(cacheKey, { rail: railRes, flight: flightRes });
  renderRows(railRes, flightRes);
}

export function refreshMngTimetablesFromInputs(force = false, scheduleCtx = null) {
  const origin = ($('mngOriginInput')?.value || '').trim() || MNG_OFFICE_ORIGIN;
  const dest = ($('mngDestInput')?.value || '').trim();
  const schDate = scheduleCtx?.date ?? $('schDate')?.value ?? getTodayKstStr();
  const schTitle = scheduleCtx?.title ?? $('schTitle')?.value ?? '';
  const targetTime = getMngTargetArrivalTime();

  if (!dest) {
    const box = $('mngTimetableBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
    return;
  }
  const ld = detectLongDistKeywords(origin, dest, schTitle);
  if (ld.needRail || ld.needFlight) {
    fetchMngTimetables(origin, `${dest} ${schTitle}`.trim(), schDate, targetTime, ld.needRail, ld.needFlight, force);
  } else {
    const box = $('mngTimetableBox');
    if (box) { box.classList.add('hidden'); box.innerHTML = ''; }
  }
}

export function updateScheduleMapLinks(locText, scheduleCtx = null) {
  const box = $('schMapLinks');
  const transitBox = $('mngTransitPanel');
  const q = normalizeCompanyLocation(locText || '');

  if (box) {
    if (q) {
      const enc = encodeURIComponent(q);
      $('schNaverMapLink').href = `https://map.naver.com/p/search/${enc}`;
      $('schKakaoMapLink').href = `https://map.kakao.com/link/search/${enc}`;
      box.classList.remove('hidden');
    } else {
      box.classList.add('hidden');
    }
  }

  if (!transitBox) return;
  const user = getEffectiveUser();
  if (!canUseManagementTools(user)) {
    transitBox.classList.add('hidden');
    transitBox.innerHTML = '';
    return;
  }

  const autoArrival = extractTargetArrivalFromSchedule(scheduleCtx);
  appRuntime.currentMngAutoArrival = autoArrival;
  appRuntime.mngWaypoints = [];
  appRuntime.mngOriginGps = null;
  appRuntime.mngDestGps = null;
  appRuntime.mngTransitMode = 'arrive';
  appRuntime.mngArrivalBufferMin = 30;
  appRuntime.mngDestEventLabel = inferDestEventLabel(scheduleCtx);
  appRuntime.mngTimelineCopyText = '';

  transitBox.classList.remove('hidden');
  transitBox.innerHTML = `
    <input type="hidden" id="mngTargetTime" value="${esc(autoArrival)}" />
    <div class="mng-transit-head">
      <div class="mng-head-left">
        ${MNG_ICONS.route}
        <span class="mng-transit-title">이동 · 교통</span>
      </div>
      <div class="mng-head-actions">
        <button type="button" id="btnMngTimeTrigger" class="mng-time-pill ${autoArrival ? 'is-set' : ''}">${MNG_ICONS.clock}<span>${autoArrival ? `${esc(autoArrival)} 도착` : '도착 시각'}</span></button>
        <button type="button" id="btnMngResetAddr" class="mng-icon-btn" aria-label="기본값 복원">${MNG_ICONS.reset}</button>
      </div>
    </div>
    <div class="mng-route-stepper">
      <div id="mngStepperInputs" class="mng-stepper-inputs"></div>
      <div class="mng-swap-col">
        <button type="button" id="btnMngAddWaypoint" class="mng-add-wp-btn" aria-label="경유지 추가">${MNG_ICONS.plus}</button>
        <button type="button" id="btnMngSwapAddr" class="mng-swap-btn" aria-label="출발 도착 전환">${MNG_ICONS.swap}</button>
      </div>
    </div>
    <div class="mng-summary-stack">
      <button type="button" id="btnMngDriveTime" class="mng-drive-card is-idle"></button>
      <div id="mngTimelineBox" class="mng-timeline-box hidden"></div>
      <div id="mngLocalTransitCard" class="mng-mode-card is-transit is-clickable hidden"></div>
      <div id="mngTimetableBox" class="mng-timetable-box hidden"></div>
    </div>
  `;

  renderMngStepperRows(MNG_OFFICE_ORIGIN, q);
  calculateMngDriveTime(false);
  refreshMngTimetablesFromInputs(false, scheduleCtx);
}


// =========================================================
// [v91] 주소 · 장소 실시간 검색 자동완성
//   - 입력(2글자 이상) 시에만 확실한 주소·장소 검색 결과 표시 (불필요한 최근장소 팝업 제거)
//   - 드롭다운 내부 드래그·스크롤 시 절대 닫히지 않음
//   - visualViewport 기반 모바일 키보드 회피 자동 위치·높이 계산
// =========================================================
const placeSearchCache = new Map();
let placeAcInputEl = null;
let placeAcItems = [];
let placeAcTimer = 0;
let placeAcAbort = null;
let placeAcTouchStartX = 0;
let placeAcTouchStartY = 0;
let placeAcTouchMoved = false;

function ensurePlaceAcMenuEl() {
  let el = document.getElementById('placeAcMenu');
  if (!el) {
    el = document.createElement('div');
    el.id = 'placeAcMenu';
    el.className = 'place-ac-menu hidden';
    el.setAttribute('role', 'listbox');
    document.body.appendChild(el);
  }
  return el;
}

export function closePlaceAutocomplete() {
  clearTimeout(placeAcTimer);
  if (placeAcAbort) {
    try { placeAcAbort.abort(); } catch (_) {}
    placeAcAbort = null;
  }
  const menu = document.getElementById('placeAcMenu');
  if (menu) {
    menu.classList.add('hidden');
    menu.innerHTML = '';
  }
  placeAcInputEl = null;
  placeAcItems = [];
}

function positionPlaceAcMenu(inputEl = placeAcInputEl, menu = document.getElementById('placeAcMenu')) {
  if (!inputEl || !menu || menu.classList.contains('hidden')) return;
  const rect = inputEl.getBoundingClientRect();
  const vv = window.visualViewport;
  const vpTop = vv ? vv.offsetTop : 0;
  const vpLeft = vv ? vv.offsetLeft : 0;
  const vw = vv ? vv.width : window.innerWidth;
  const vh = vv ? vv.height : window.innerHeight;
  const vpBottom = vpTop + vh;

  // 입력창이 가시 영역 밖으로 완전히 스크롤된 경우에만 닫기
  if (rect.bottom < vpTop - 20 || rect.top > vpBottom + 20) {
    closePlaceAutocomplete();
    return;
  }

  const width = Math.min(Math.max(rect.width, 260), vw - 20);
  const left = Math.max(vpLeft + 10, Math.min(rect.left, vpLeft + vw - width - 10));
  menu.style.width = `${Math.round(width)}px`;
  menu.style.left = `${Math.round(left)}px`;

  const spaceBelow = Math.max(0, vpBottom - rect.bottom - 10);
  const spaceAbove = Math.max(0, rect.top - vpTop - 10);
  const openAbove = spaceBelow < 165 && spaceAbove > spaceBelow;
  const availH = Math.max(120, Math.min(270, openAbove ? spaceAbove : spaceBelow));

  const listEl = menu.querySelector('.place-ac-list');
  if (listEl) {
    listEl.style.maxHeight = `${Math.max(92, availH - 64)}px`;
  }

  const actualH = Math.min(availH, menu.scrollHeight || availH);
  if (openAbove) {
    menu.style.top = `${Math.max(vpTop + 8, Math.round(rect.top - actualH - 5))}px`;
  } else {
    menu.style.top = `${Math.round(rect.bottom + 5)}px`;
  }
}

function renderPlaceAcMenu(inputEl, items, query, isLoading = false) {
  const menu = ensurePlaceAcMenuEl();
  placeAcInputEl = inputEl;
  placeAcItems = items || [];

  if (isLoading) {
    menu.innerHTML = '<div class="place-ac-state">주소 · 장소 검색 중...</div>';
    menu.classList.remove('hidden');
    positionPlaceAcMenu(inputEl, menu);
    return;
  }

  const listHtml = placeAcItems.map((it, idx) => {
    const subAddr = it.roadAddress || it.address || '';
    return `
      <button type="button" class="place-ac-item" data-place-ac-pick="${idx}" role="option">
        <div class="place-ac-main">
          <span class="place-ac-name">${esc(it.name)}</span>
          ${it.category ? `<span class="place-ac-cat">${esc(it.category)}</span>` : ''}
        </div>
        ${subAddr && subAddr !== it.name ? `<div class="place-ac-addr">${esc(subAddr)}</div>` : ''}
      </button>
    `;
  }).join('');

  const kakaoFallbackHtml = query && query.length >= 2
    ? `<a class="place-ac-ext-link" href="https://map.kakao.com/link/search/${encodeURIComponent(query)}" target="_blank" rel="noopener noreferrer">카카오맵에서 "${esc(query)}" 직접 찾기 ↗</a>`
    : '';

  if (placeAcItems.length === 0) {
    if (!query || query.length < 2) {
      closePlaceAutocomplete();
      return;
    }
    menu.innerHTML = `
      <div class="place-ac-state">일치하는 주소·장소가 없습니다. 도로명 주소나 건물명으로 검색해 보세요.</div>
      ${kakaoFallbackHtml}
    `;
  } else {
    menu.innerHTML = `
      <div class="place-ac-head">
        <span>검색 결과 (${placeAcItems.length}건)</span>
        <button type="button" class="place-ac-close-btn" data-place-ac-close="1" aria-label="닫기">×</button>
      </div>
      <div class="place-ac-list">${listHtml}</div>
      ${kakaoFallbackHtml}
    `;
  }

  menu.classList.remove('hidden');
  positionPlaceAcMenu(inputEl, menu);
}

function searchLocalPlaceFallback(query) {
  const qLow = String(query || '').trim().toLowerCase();
  const hits = [];
  if (/본사|사옥|서강로\s*78|엠피엠지|mpmg/i.test(qLow)) {
    hits.push({
      name: 'MPMG 본사 (서교동 사옥)',
      roadAddress: MNG_OFFICE_ORIGIN,
      address: MNG_OFFICE_ORIGIN,
      category: '회사',
      lat: 37.5522,
      lng: 126.9296,
    });
  }
  for (const v of KR_VENUE_COORDS) {
    if (v.keys.some((k) => k.toLowerCase().includes(qLow) || qLow.includes(k.toLowerCase()))) {
      hits.push({
        name: v.keys[0],
        roadAddress: '',
        address: v.keys.slice(0, 2).join(' · '),
        category: '주요 장소',
        lat: v.lat,
        lng: v.lon,
      });
    }
  }
  return hits.slice(0, 6);
}

async function queryPlaceAutocomplete(inputEl, rawQuery) {
  const q = String(rawQuery || '').trim();
  if (q.length < 2) {
    closePlaceAutocomplete();
    return;
  }

  const cacheKey = q.toLowerCase();
  if (placeSearchCache.has(cacheKey)) {
    renderPlaceAcMenu(inputEl, placeSearchCache.get(cacheKey), q, false);
    return;
  }

  renderPlaceAcMenu(inputEl, [], q, true);
  if (placeAcAbort) {
    try { placeAcAbort.abort(); } catch (_) {}
  }
  placeAcAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

  let items = [];
  if (MNG_TRANSIT_PROXY_URL) {
    try {
      const res = await fetch(
        `${MNG_TRANSIT_PROXY_URL}/place-search?query=${encodeURIComponent(q)}`,
        placeAcAbort ? { signal: placeAcAbort.signal } : undefined
      );
      if (res.ok) {
        const data = await res.json();
        if (data?.ok && Array.isArray(data.items) && data.items.length > 0) {
          items = data.items;
        }
      }
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }

  if (items.length === 0) {
    items = searchLocalPlaceFallback(q);
  }

  if (placeAcInputEl !== inputEl) return;
  if (placeSearchCache.size > 60) {
    const firstKey = placeSearchCache.keys().next().value;
    if (firstKey !== undefined) placeSearchCache.delete(firstKey);
  }
  placeSearchCache.set(cacheKey, items);
  renderPlaceAcMenu(inputEl, items, q, false);
}

function applySelectedPlaceItem(idx) {
  const inp = placeAcInputEl;
  const item = placeAcItems[idx];
  if (!inp || !item) return;

  const acKind = inp.dataset.placeAc || '';
  const hasCoord = Number.isFinite(item.lat) && Number.isFinite(item.lng);
  const coord = hasCoord ? { lat: item.lat, lng: item.lng } : null;
  const isOffice = item.roadAddress === MNG_OFFICE_ORIGIN || /서강로\s*78/.test(item.roadAddress || '');
  const displayVal = isOffice
    ? MNG_OFFICE_ORIGIN
    : (item.name && item.roadAddress && !item.name.includes(item.roadAddress) && item.category !== '주소'
        ? `${item.name} (${item.roadAddress})`
        : (item.roadAddress || item.address || item.name));

  inp.value = displayVal;
  closePlaceAutocomplete();

  if (acKind === 'origin') {
    appRuntime.mngOriginGps = coord;
    $('btnMngMyLocation')?.classList.remove('is-gps-active');
    calculateMngDriveTime(true);
    refreshMngTimetablesFromInputs(false);
  } else if (acKind === 'dest') {
    appRuntime.mngDestGps = coord;
    calculateMngDriveTime(true);
    refreshMngTimetablesFromInputs(false);
  } else if (acKind === 'wp') {
    const wpIdx = Number(inp.dataset.wpIdx);
    const wps = getNormalizedWaypoints();
    if (Number.isInteger(wpIdx) && wpIdx >= 0 && wpIdx < wps.length) {
      wps[wpIdx].addr = displayVal;
      wps[wpIdx].coord = coord;
    }
    calculateMngDriveTime(true);
    refreshMngTimetablesFromInputs(false);
  } else if (acKind === 'location') {
    const destInp = $('mngDestInput');
    if (destInp) {
      destInp.value = displayVal;
      appRuntime.mngDestGps = coord;
      calculateMngDriveTime(true);
      refreshMngTimetablesFromInputs(false);
    } else {
      updateScheduleMapLinks(displayVal);
    }
  }
}

export function initPlaceAutocomplete() {
  document.addEventListener('input', (e) => {
    const inp = e.target?.closest?.('[data-place-ac]');
    if (!inp || inp.disabled) return;
    clearTimeout(placeAcTimer);
    const val = inp.value;
    if (String(val || '').trim().length < 2) {
      closePlaceAutocomplete();
      return;
    }
    placeAcTimer = setTimeout(() => {
      queryPlaceAutocomplete(inp, val);
    }, 260);
  });

  // 데스크톱 mousedown 시 포커스 유지만 처리 (터치 드래그·스크롤은 절대 방해하지 않음)
  document.addEventListener('mousedown', (e) => {
    if (e.target?.closest?.('#placeAcMenu')) {
      e.preventDefault();
    }
  });

  // 모바일 드래그 중 오탭 방지
  document.addEventListener('touchstart', (e) => {
    if (!e.target?.closest?.('#placeAcMenu') || e.touches.length !== 1) return;
    placeAcTouchStartX = e.touches[0].clientX;
    placeAcTouchStartY = e.touches[0].clientY;
    placeAcTouchMoved = false;
  }, { passive: true });

  document.addEventListener('touchmove', (e) => {
    if (!placeAcInputEl || !e.target?.closest?.('#placeAcMenu') || e.touches.length !== 1) return;
    const dx = Math.abs(e.touches[0].clientX - placeAcTouchStartX);
    const dy = Math.abs(e.touches[0].clientY - placeAcTouchStartY);
    if (dx > 8 || dy > 8) placeAcTouchMoved = true;
  }, { passive: true });

  document.addEventListener('click', (e) => {
    if (e.target?.closest?.('[data-place-ac-close]')) {
      e.stopPropagation();
      closePlaceAutocomplete();
      return;
    }
    const pickBtn = e.target?.closest?.('[data-place-ac-pick]');
    if (pickBtn) {
      e.preventDefault();
      e.stopPropagation();
      if (placeAcTouchMoved) {
        placeAcTouchMoved = false;
        return;
      }
      applySelectedPlaceItem(Number(pickBtn.dataset.placeAcPick));
      return;
    }
  });

  // 외부 영역 탭 시에만 닫기 (#placeAcMenu 및 입력창 내부 터치·드래그는 유지)
  document.addEventListener('pointerdown', (e) => {
    if (!placeAcInputEl) return;
    if (e.target?.closest?.('#placeAcMenu, [data-place-ac]')) return;
    closePlaceAutocomplete();
  });

  // 드롭다운 내부 스크롤은 무시, 바깥 모달/페이지 스크롤 시 위치만 부드럽게 추적
  window.addEventListener('scroll', (e) => {
    if (!placeAcInputEl) return;
    const t = e.target;
    if (t && typeof t.closest === 'function' && t.closest('#placeAcMenu')) return;
    positionPlaceAcMenu();
  }, { passive: true, capture: true });

  // 모바일 키보드 열림/닫힘 시 visualViewport 기준으로 즉시 위/아래 자동 재배치
  if (window.visualViewport) {
    const onVvChange = () => {
      if (placeAcInputEl) positionPlaceAcMenu();
    };
    window.visualViewport.addEventListener('resize', onVvChange, { passive: true });
    window.visualViewport.addEventListener('scroll', onVvChange, { passive: true });
  }
}
