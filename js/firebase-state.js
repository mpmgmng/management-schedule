// MPMG MUSIC Schedule v55 — firebase-state.js
import { initializeApp } from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-app.js';
import {
  getAuth,
  setPersistence,
  browserLocalPersistence,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  EmailAuthProvider,
  reauthenticateWithCredential,
  updatePassword,
  sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  addDoc,
  onSnapshot,
  getDocs,
  writeBatch,
  query,
  where,
  orderBy,
  limit,
  Timestamp,
  serverTimestamp,
} from 'https://www.gstatic.com/firebasejs/11.1.0/firebase-firestore.js';

export {
  EmailAuthProvider,
  Timestamp,
  addDoc,
  browserLocalPersistence,
  collection,
  createUserWithEmailAndPassword,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onAuthStateChanged,
  onSnapshot,
  orderBy,
  query,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  serverTimestamp,
  setDoc,
  setPersistence,
  signInWithEmailAndPassword,
  signOut,
  updateDoc,
  updatePassword,
  where,
  writeBatch,
};

// 모듈 간 공유 가변 런타임 상태
export const appRuntime = {
  activeSelectSheetTarget: null,
  ignoringPopstateCount: 0,
  activeDialogResolver: null,
  activeDialogCancelVal: null,
  activeDialogExpectedText: '',
  currentMngAutoArrival: '',
  mngWaypoints: [],
  mngOriginGps: null,
  mngDestGps: null,
  mngTransitMode: 'arrive',
  mngOriginLabel: '사무실에서 환복 후 이동',
  mngDestEventLabel: '일정 시작',
  mngTimelineCopyText: '',
  activeTipChip: null,
  activeCalTipCell: null,
  pendingCalTipCell: null,
  calTipTimer: null,
  parsedExpenseDraft: null,
  parsedMultiyearDraft: null,
  lastSavedChipFiltersSig: '',
  myChangesExpanded: false,
};

const firebaseConfig = {
  apiKey: 'AIzaSyBOBRw0tRD7ZCbknSailgFLLXEfdVXi3yw',
  authDomain: 'mpmusicmanagement-schedule.firebaseapp.com',
  projectId: 'mpmusicmanagement-schedule',
  storageBucket: 'mpmusicmanagement-schedule.firebasestorage.app',
  messagingSenderId: '396247659623',
  appId: '1:396247659623:web:2860485fba03146503d0c2',
};

export const isPlaceholderConfig = String(firebaseConfig.apiKey || '').includes('여기에_');

if (isPlaceholderConfig) {
  document.getElementById('configWarning').classList.remove('hidden');
}

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);

export let db;

try {
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
} catch (_) {
  db = getFirestore(app);
}

export const APP_VERSION = document.documentElement.dataset.appVersion || '54';

export const THEME_MODE_STORAGE_KEY = 'mpmg_theme_mode_v1';

export const THEME_SUN_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>';

export const THEME_MOON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>';

const LOGIN_GATE_KEY = 'mpmg_explicit_login_v1';

let secondaryAuthInstance = null;

export function getSecondaryAuth() {
  if (!secondaryAuthInstance) {
    const secondaryApp = initializeApp(firebaseConfig, 'StaffProvisioningApp');
    secondaryAuthInstance = getAuth(secondaryApp);
  }
  return secondaryAuthInstance;
}

export const ATTENDANCE_CATEGORIES = new Set(['근태']);

export const ATTENDANCE_CALENDARS = new Set(['스태프 근태']);

export const REF_ONLY_CATEGORIES = new Set(['합주', '섭외']);

export const REF_ONLY_CALENDARS = new Set(['뮤지션 녹음, 합주', '아티스트 섭외']);

export const INFO_ONLY_CATEGORIES = new Set(['합주', '섭외', '근태']);

const INFO_ONLY_CALENDARS = new Set(['뮤지션 녹음, 합주', '아티스트 섭외', '스태프 근태']);

export const ARTIST_THEMES = {
  // 소란 (파스텔 스카이 블루)
  SRN: { accent: '#38bdf8', bg: '#f0f9ff', darkBg: '#0e2234' },
  소란: { accent: '#38bdf8', bg: '#f0f9ff', darkBg: '#0e2234' },
  // 라쿠나 (파스텔 인디고 블루)
  LCN: { accent: '#818cf8', bg: '#eef2ff', darkBg: '#181c38' },
  라쿠나: { accent: '#818cf8', bg: '#eef2ff', darkBg: '#181c38' },
  // 이준형 (기존 유지 - 콘플라워 블루)
  LJH: { accent: '#60a5fa', bg: '#f3f8ff', darkBg: '#102138' },
  이준형: { accent: '#60a5fa', bg: '#f3f8ff', darkBg: '#102138' },
  // 쏜애플 (소프트 로즈 핑크)
  THAP: { accent: '#fda4af', darkAccent: '#fb7185', bg: '#fff5f7', darkBg: '#25171e' },
  쏜애플: { accent: '#fda4af', darkAccent: '#fb7185', bg: '#fff5f7', darkBg: '#25171e' },
  // 터치드 (강렬한 크림슨 레드)
  TCD: { accent: '#dc2626', darkAccent: '#ef4444', bg: '#fee2e2', darkBg: '#461116' },
  터치드: { accent: '#dc2626', darkAccent: '#ef4444', bg: '#fee2e2', darkBg: '#461116' },
  // SURL (파스텔 민트 그린)
  SURL: { accent: '#34d399', bg: '#ecfdf5', darkBg: '#0d261f' },
  설: { accent: '#34d399', bg: '#ecfdf5', darkBg: '#0d261f' },
  // 유다빈밴드 (기존 유지)
  YDB: { accent: '#fb923c', bg: '#fff7f0', darkBg: '#2b1b11' },
  유다빈밴드: { accent: '#fb923c', bg: '#fff7f0', darkBg: '#2b1b11' },
  // 솔루션스 (기존 유지)
  SLTN: { accent: '#fbbf24', bg: '#fffbeb', darkBg: '#29210f' },
  솔루션스: { accent: '#fbbf24', bg: '#fffbeb', darkBg: '#29210f' },
  // 컨파인드 화이트 (기존 유지)
  CFW: { accent: '#94a3b8', bg: '#f6f8fb', darkBg: '#182130' },
  '컨파인드 화이트': { accent: '#94a3b8', bg: '#f6f8fb', darkBg: '#182130' },
  // imzoo (기존 유지)
  imzoo: { accent: '#c084fc', bg: '#faf5ff', darkBg: '#221633' },
  IMZ: { accent: '#c084fc', bg: '#faf5ff', darkBg: '#221633' },
  임지우: { accent: '#c084fc', bg: '#faf5ff', darkBg: '#221633' },
  // KIK + OurR + 참고용 카테고리 (뉴트럴 그레이 통일)
  KIK: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  OurR: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  ORR: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  아월: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  합주: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  섭외: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
  근태: { accent: '#cbd5e1', darkAccent: '#64748b', bg: '#f8fafc', darkBg: '#161f2e' },
};

export const ARTIST_KR_NAMES = {
  SRN: '소란',
  THAP: '쏜애플',
  TCD: '터치드',
  LCN: '라쿠나',
  SURL: 'SURL',
  YDB: '유다빈밴드',
  SLTN: '솔루션스',
  CFW: '컨파인드 화이트',
  imzoo: 'imzoo',
  IMZ: 'imzoo',
  KIK: 'KIK',
  OurR: 'OurR',
  ORR: 'OurR',
  LJH: '이준형',
  섭외: '섭외',
  합주: '합주',
  근태: '근태',
};

export const ARTIST_ALIAS_DEFS = [
  { code: 'SRN', display: '소란', aliases: ['SRN', '소란'] },
  { code: 'THAP', display: '쏜애플', aliases: ['THAP', '쏜애플'] },
  { code: 'TCD', display: '터치드', aliases: ['TCD', '터치드'] },
  { code: 'LCN', display: '라쿠나', aliases: ['LCN', '라쿠나'] },
  { code: 'SURL', display: 'SURL', aliases: ['SURL', '설'], strictAliases: ['설'] },
  { code: 'YDB', display: '유다빈밴드', aliases: ['YDB', '유다빈밴드'] },
  { code: 'SLTN', display: '솔루션스', aliases: ['SLTN', '솔루션스'] },
  { code: 'CFW', display: '컨파인드 화이트', aliases: ['CFW', '컨파인드 화이트', '컨파인드화이트'] },
  { code: 'imzoo', display: 'imzoo', aliases: ['imzoo', 'IMZ', '임지우'] },
  { code: 'KIK', display: 'KIK', aliases: ['KIK'] },
  { code: 'OurR', display: 'OurR', aliases: ['OurR', 'ORR', '아월'] },
  { code: 'LJH', display: '이준형', aliases: ['LJH', '이준형'] },
];

export const ARTIST_SUMMARY_ORDER = [
  'SRN',
  'THAP',
  'TCD',
  'LCN',
  'SURL',
  'YDB',
  'SLTN',
  'CFW',
  'imzoo',
  'LJH',
  'KIK',
  'OurR',
  '섭외',
  '합주',
  '근태',
];

export const TEAM_META = {
  management: { label: '매니지먼트', cls: 'team-management' },
  creative: { label: '크리에이티브', cls: 'team-creative' },
  marketing: { label: '마케팅', cls: 'team-marketing' },
  anr: { label: 'A&R', cls: 'team-anr' },
  none: { label: 'MPMG MUSIC', cls: 'team-mpmgmusic' },
};

export const ROLE_LABELS = {
  admin: 'ADMIN (총괄)',
  subadmin: 'ADMIN (부관리자)',
  lead: 'LEADER',
  member: '팀원',
  viewer: '열람자',
  manager: 'LEADER',
};

export const ROLE_DESCRIPTIONS = {
  admin: '전체 일정 조회 및 모든 부서 배정·등록·수정·삭제·통계·활동 로그·내보내기·직원 권한 관리가 가능합니다.',
  subadmin: '전체 일정 조회 및 모든 부서 배정·등록·수정·삭제·통계·활동 로그·내보내기·직원 권한 관리가 가능합니다.',
  lead: '전체 일정 조회 및 일정 등록·수정·삭제, 소속 팀 배정, 통계 열람이 가능합니다. (활동 로그·내보내기 제외)',
  member: '전체 일정 조회, 내 배정 일정, 아티스트 요약 열람 및 일정 등록·수정·삭제가 가능합니다.',
  viewer: '전체 목록 대신 본인에게 배정된 일정만 필터링되어 열람할 수 있습니다.',
};

export const ROLE_PRESETS = {
  admin: {
    viewScope: 'all',
    canCreate: true,
    canEdit: true,
    canAssign: true,
    canAssignAllDepts: true,
    canDelete: true,
    canStats: true,
    canViewLogs: true,
    canExport: true,
  },
  subadmin: {
    viewScope: 'all',
    canCreate: true,
    canEdit: true,
    canAssign: true,
    canAssignAllDepts: true,
    canDelete: true,
    canStats: true,
    canViewLogs: true,
    canExport: true,
  },
  lead: {
    viewScope: 'all',
    canCreate: true,
    canEdit: true,
    canAssign: true,
    canAssignAllDepts: false,
    canDelete: true,
    canStats: true,
    canViewLogs: false,
    canExport: false,
  },
  member: {
    viewScope: 'all',
    canCreate: true,
    canEdit: true,
    canAssign: false,
    canAssignAllDepts: false,
    canDelete: true,
    canStats: true,
    canViewLogs: false,
    canExport: false,
  },
  viewer: {
    viewScope: 'own',
    canCreate: false,
    canEdit: false,
    canAssign: false,
    canAssignAllDepts: false,
    canDelete: false,
    canStats: false,
    canViewLogs: false,
    canExport: false,
  },
};

export const INITIAL_LANDING_SEARCH = window.location.search || '';

export const state = {
  authUser: null,
  impersonateEmail: '',
  staffList: [],
  staffLoaded: false,
  schedulesLoaded: false,
  userPrefsLoaded: false,
  userPrefsUnsub: null,
  serverSeenState: null,
  creativeConfigMembers: {},
  vehicleLoansUnsub: null,
  schedules: [],
  schedulesByDate: new Map(),
  vehicleLoansByDate: new Map(),
  logs: [],
  baseUnsubs: [],
  scheduleUnsub: null,
  subscribedYear: null,
  subscribedRange: { start: '', end: '' },
  activeTab: 'schedules',
  viewMode: 'list',
  year: Number(new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 4)),
  month: Number(new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(5, 7)),
  selectedDate: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  listBaseDate: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  weekBaseDate: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  selectedArtistSummary: '',
  selectedManagerDetail: '',
  annualYear: Number(new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 4)),
  annualSource: 'actual',
  annualGuaranteeFilter: '유',
  annualSubView: 'matrix',
  annualMultiSubView: 'artists',
  annualSelectedArtist: '',
  annualSelectedMonth: 0,
  annualConfig: { syncUrl: '', multiYear: null, lastSyncedAtMs: 0, lastSyncedBy: '' },
  annualRecordsByYear: {},
  annualConfigUnsub: null,
  annualRecordsUnsub: null,
  annualSubscribedYear: null,
  quickAssignDept: '',
  quickAssignFilter: 'pending',
  qaTouchedIds: new Set(),
  calDayMap: new Map(),
  calConflictsMap: new Map(),
  calDayModalDate: '',
  vbMode: 'day',
  vbDate: new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10),
  vehicleLoans: [],
  vbExtraSchedulesByYear: {},
  vbLoadingYears: new Set(),
  myChangesMap: new Map(),
  managerTeamFilter: 'all',
  checklistIndex: {},
  checklistIndexUnsub: null,
  checklistSubView: 'schedules',
  checklistFilter: 'all',
  activeChecklistScheduleId: '',
  activeChecklistDoc: null,
  activeChecklistUnsub: null,
  gearWikiIndex: {},
  gearWikiIndexUnsub: null,
  gearWikiByArtist: {},
  gearWikiUnsubs: {},
  gearWikiArtist: 'TCD',
  gearWikiCategory: 'all',
  mobileCollapseAssign: (() => { try { return localStorage.getItem('mpmg_mobile_collapse_assign_v1') === '1'; } catch (_) { return false; } })(),
  staffTeamFilter: 'all',
  staffSearch: '',
  notifications: [],
  notifUnsub: null,
  releaseNotes: [],
  releaseLatestVer: '',
  releaseUnsub: null,
  filters: {
    myOnly: false,
    unassignedOnly: false,
    conflictOnly: false,
    hideCancelled: false,
    hideAttendance: false,
    hideInfoOnly: false,
    artist: '',
    manager: '',
    search: '',
  },
};

export const CHIP_FILTER_KEYS = [
  'myOnly',
  'unassignedOnly',
  'conflictOnly',
  'hideCancelled',
  'hideAttendance',
  'hideInfoOnly',
];

export const DEPT_TASKS = [
  {
    key: 'management',
    label: '매니지먼트',
    tasks: [
      { key: 'comm', label: '소통', multiple: false, vehicle: false, external: null },
      { key: 'field', label: '현장', multiple: true, vehicle: true, external: null, extraOptions: ['개인이동'] },
      { key: 'support', label: '추가지원', multiple: true, vehicle: true, external: null, allowCustomText: true, optional: true },
      { key: 'styling', label: '스타일링', multiple: true, vehicle: false, external: '외부팀', extraOptions: ['외부팀', '셀프착장'], stylistOnly: true },
    ],
  },
  {
    key: 'creative',
    label: '크리에이티브',
    tasks: [
      { key: 'comm', label: '소통', multiple: false, vehicle: false, external: null },
      { key: 'video', label: '촬영', multiple: true, vehicle: true, external: '외부팀' },
      { key: 'photo', label: '사진', multiple: true, vehicle: true, external: '외부팀' },
    ],
  },
  {
    key: 'marketing',
    label: '마케팅',
    tasks: [
      { key: 'comm', label: '소통', multiple: false, vehicle: false, external: null },
      { key: 'field', label: '현장', multiple: true, vehicle: false, external: null },
    ],
  },
  {
    key: 'anr',
    label: 'A&R',
    tasks: [
      { key: 'comm', label: '소통', multiple: false, vehicle: false, external: null },
      { key: 'field', label: '현장', multiple: true, vehicle: false, external: null },
      { key: 'md', label: 'MD판매', multiple: true, vehicle: false, external: null },
    ],
  },
];

export const EXTERNAL_LABELS = new Set(['외부 스타일리스트', '외부팀', '셀프착장', '개인이동']);

// 소통·스타일링 업무는 여러 팀/아티스트 동시 진행 가능하므로 충돌 집계·표시·알림에서 제외
export const CONFLICT_EXEMPT_TASKS = new Set(['comm', 'styling']);

export const VEHICLE_META = [
  { plate: '246호 1384', owner: 'management' },
  { plate: '232호 3531', owner: 'management' },
  { plate: '189호 9294', owner: 'management' },
  { plate: '223루 6778', owner: 'management' },
  { plate: '284로 7586', owner: 'management' },
  { plate: '131조 2713', owner: 'management' },
  { plate: '58라 0632', owner: 'management' },
  { plate: '50가 9643', owner: 'creative' },
  { plate: '82두 4641', owner: 'mintpaper' },
  { plate: '33모 0312', owner: 'mintpaper' },
];

export const VEHICLE_LIST = VEHICLE_META.map((v) => v.plate);

export const VEHICLE_OWNER_MAP = new Map(VEHICLE_META.map((v) => [v.plate, v.owner]));

export const VEHICLE_OWNER_GROUPS = [
  { key: 'management', label: '매니지먼트', cls: 'team-management', note: '' },
  { key: 'creative', label: '크리에이티브 전용', cls: 'team-creative', note: '크리에이티브 팀 전용' },
  { key: 'mintpaper', label: '민트페이퍼 전용', cls: 'team-mintpaper', note: '별도 관리 · 일간 현황만 표기' },
];

export const ALLOWED_LOAN_TEAMS = ['매니지먼트', '크리에이티브', '마케팅', 'A&R', 'the vault', 'MPMG MUSIC'];

export const LOAN_TEAM_THEME = {
  '매니지먼트': { key: 'management', cls: 'team-management', badgeCls: 'badge-team-management', accent: 'var(--team-management-accent)', bg: 'var(--team-management-bg)', text: 'var(--team-management-text)' },
  '크리에이티브': { key: 'creative', cls: 'team-creative', badgeCls: 'badge-team-creative', accent: 'var(--team-creative-accent)', bg: 'var(--team-creative-bg)', text: 'var(--team-creative-text)' },
  '마케팅': { key: 'marketing', cls: 'team-marketing', badgeCls: 'badge-team-marketing', accent: 'var(--team-marketing-accent)', bg: 'var(--team-marketing-bg)', text: 'var(--team-marketing-text)' },
  'A&R': { key: 'anr', cls: 'team-anr', badgeCls: 'badge-team-anr', accent: 'var(--team-anr-accent)', bg: 'var(--team-anr-bg)', text: 'var(--team-anr-text)' },
  'the vault': { key: 'thevault', cls: 'team-thevault', badgeCls: 'badge-team-thevault', accent: 'var(--team-thevault-accent)', bg: 'var(--team-thevault-bg)', text: 'var(--team-thevault-text)' },
  'MPMG MUSIC': { key: 'mpmgmusic', cls: 'team-mpmgmusic', badgeCls: 'badge-team-mpmgmusic', accent: 'var(--team-mpmgmusic-accent)', bg: 'var(--team-mpmgmusic-bg)', text: 'var(--team-mpmgmusic-text)' },
};

export const $ = (id) => document.getElementById(id);

export const COPY_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>';

export const SHORT_ROLE_LABELS = {
  admin: '총괄',
  subadmin: '부관리자',
  lead: 'LEADER',
  manager: 'LEADER',
  member: '팀원',
  viewer: '열람자',
};

export const MNG_TRANSIT_PROXY_URL = 'https://mpmg-transit.mpmgmng.workers.dev';

// 이벤트 바인딩
export const COMPANY_EMAIL_DOMAIN = '@mpmg.co.kr';

