/* ==========================================================================
   STATE & SHARED CONFIG SERIALIZERS (PRESERVES KEY = 'hust_tkb_liquid_v1')
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const {
  makeFreshRegex, norm, parseWeeks, normalizeLoai, isCancelledStatus, isOpenRegStatus, detectReserveRow
} = TKB.utils;

const KEY = 'hust_tkb_liquid_v1';
const LEGACY_KEY_V2 = 'hust_tkb_liquid_v2';

const PREFS = {
  balanced:{days:50, early:50, late:40, gap:50, walk:50, risk:40},
  fewdays:{days:100, early:30, late:30, gap:40, walk:40, risk:30},
  sleepin:{days:40, early:100, late:30, gap:40, walk:40, risk:30},
  compact:{days:50, early:40, late:40, gap:100, walk:70, risk:30}
};

const S = {
  courses:{}, classes:{}, maxK:71, minWeek:null, fileName:'', updatedNote:'', demo:false, hasRegStatusCol:false,
  selected:[], orGroups:[], includeTN:{}, reserveTN:{}, pinned:{}, recent:[], courseHue:{},
  program:'CT CHUẨN',
  rest:new Set(['8-S','8-C','8-T']), busy:[], minGap:0,
  locked:new Set(), burned:new Set(),
  opts:{
    alt:true, skipFresh:true, strictProg:true, skipCancelled:true,
    onlyOpenReg:true, gapDiffZone:true,
    noEarly:false, noLate:false, maxResults:1000, semWeek:'', semDate:''
  },
  weights:Object.assign({}, PREFS.balanced), pref:'balanced',
  disp:{zoom:95, time:true, room:true, code:true, hp:true, type:true, weeks:false, note:false, warnTags:true, colorMode:'course'},
  sortKey:'smart',
  entries:[], view:[], idx:0, quick:false, quickLabel:'', complete:true,
  exactTotal:null, exactCounting:false, exactCapped:false,
  prevSearch:null,
  saved:[], sisDone:new Set(),
  statsProg:'ALL', statsLimit:120,
  sidebarCollapsed:false,
  mobileDay:2,
  calViewMode:'3day' // 'day' | '3day' | 'week' on mobile phones
};

const UI = {
  freshRe:makeFreshRegex(71),
  calSessions:[],
  calClusters:[],
  calGeo:{T0:390, T1:1065, PX:1, days:[2,3,4,5,6,7]},
  lastSwappedCode:'',
  optPreviewDiffCodes:new Set(),
  activeOptPreview:null,
  lockBannerDismissed:false,
  relaxItems:{d:[], w:[]},
  activeMainTab:'planner',
  activeSbTab:'courses',
  mobilePane:'courses',
  sisSortMode:'priority',
  dbVersion:0,
  calGlideDir:0,
  lastCanvasState:'empty',
  lastFocus:null,
  hoverTimer:null,
  zoomRaf:null,
  suppressClickUntil:0
};

const Bus = {};

const $ = id => document.getElementById(id);
const hasData = () => Object.keys(S.courses).length > 0;
const cur = () => S.view[S.idx];

function hueFor(hp, loai){
  if(S.disp.colorMode === 'type'){
    const t = (loai || '').toUpperCase();
    if(t === 'TN') return 274;
    if(t.includes('BT') && !t.includes('LT')) return 148;
    if(t.includes('TH')) return 34;
    return 212;
  }
  if(!S.courseHue[hp]){
    const PAL = [212, 152, 272, 28, 342, 188, 92, 238, 12, 308, 168, 46];
    let h = 2166136261;
    for(let i = 0; i < hp.length; i++){ h ^= hp.charCodeAt(i); h = Math.imul(h, 16777619); }
    S.courseHue[hp] = PAL[Math.abs(h) % PAL.length];
  }
  return S.courseHue[hp];
}

function readCfg(over){
  const o = S.opts;
  return Object.assign({
    program:S.program, selected:S.selected.slice(), orGroups:S.orGroups.slice(),
    includeTN:Object.assign({}, S.includeTN), reserveTN:Object.assign({}, S.reserveTN), pinned:Object.assign({}, S.pinned),
    locked:Array.from(S.locked), burned:Array.from(S.burned),
    rest:Array.from(S.rest), busy:S.busy.slice(),
    alt:o.alt, skipFresh:o.skipFresh, strictProg:o.strictProg,
    skipCancelled:o.skipCancelled, onlyOpenReg:o.onlyOpenReg, gapDiffZone:o.gapDiffZone,
    noEarly:o.noEarly, noLate:o.noLate, minGap:S.minGap,
    weights:Object.assign({}, S.weights), sortKey:S.sortKey
  }, over || {});
}

function getLocalDB(){
  return {courses:S.courses, classes:S.classes, maxK:S.maxK, hasRegStatusCol:S.hasRegStatusCol};
}

function serializeDBForTransfer(){
  const courses = {}, classes = {};
  for(const hp in S.courses){
    const c = S.courses[hp];
    courses[hp] = {
      hp:c.hp, ten:c.ten, eng:c.eng, credits:c.credits, kl:c.kl,
      programs:Array.from(c.programs),
      rows:c.rows.map(r => Object.assign({}, r, {weeks:Array.from(r.weeks)}))
    };
  }
  for(const ml in S.classes){
    classes[ml] = S.classes[ml].map(r => Object.assign({}, r, {weeks:Array.from(r.weeks)}));
  }
  return {
    courses, classes, maxK:S.maxK, minWeek:S.minWeek,
    fileName:S.fileName, updatedNote:S.updatedNote,
    hasRegStatusCol:S.hasRegStatusCol, demo:S.demo
  };
}

function hydrateDBIntoState(db){
  if(!db || !db.courses || !Object.keys(db.courses).length) return false;
  const cleanNullStr = s => (s == null || /^null$/i.test(String(s).trim())) ? '' : String(s).trim();
  let hasRegCol = !!db.hasRegStatusCol;
  const patchRow = r => {
    const kem = cleanNullStr(r.kem);
    const tuan = cleanNullStr(r.tuan);
    const gc = cleanNullStr(r.ghiChu);
    const cy = cleanNullStr(r.chuY);
    const tt = cleanNullStr(r.trangThai);
    const phong = /^(-|—|none)$/i.test(cleanNullStr(r.phong)) ? '' : cleanNullStr(r.phong);
    const loai = normalizeLoai(r.loai);
    const teachingType = cleanNullStr(r.teachingType);
    const dotMo = cleanNullStr(r.dotMo).toUpperCase();
    // Re-parse dirty week strings (e.g. "45.46" from legacy IndexedDB cache) cleanly!
    const weeksSet = (tuan && /[.;]/.test(tuan)) ? parseWeeks(tuan) : new Set(r.weeks || []);
    const ttN = norm(tt), cyN = norm(cy);
    if(isOpenRegStatus(tt)) hasRegCol = true;
    const cancelled = isCancelledStatus(tt);
    const regClosed = ttN.includes('ket thuc');
    const notOpenReg = !cancelled && (
      regClosed || ttN.includes('dang xep') ||
      cyN.includes('chua mo dang ky') || cyN.includes('chua mo dk') ||
      (!!ttN && !isOpenRegStatus(tt))
    );
    const isNoSchedule = (r.thu == null || r.start == null);
    const isBaoLuu = detectReserveRow(r.thu, r.start, phong, loai, gc, cy);
    return Object.assign({}, r, {
      kem, tuan, ghiChu:gc, chuY:cy, trangThai:tt, phong, loai, teachingType, dotMo,
      weeks:weeksSet, cancelled, regClosed, notOpenReg,
      isNoSchedule, isBaoLuu, isReserve:isBaoLuu
    });
  };
  // Share single patched row instances across courses & classes (50% less RAM + 2x faster F5 boot!)
  const courses = {}, classes = {};
  for(const hp in db.courses){
    const c = db.courses[hp];
    const rows = (c.rows || []).map(patchRow);
    const clsIds = new Set();
    for(let i = 0; i < rows.length; i++){
      const row = rows[i];
      if(row.maLop){
        clsIds.add(row.maLop);
        (classes[row.maLop] = classes[row.maLop] || []).push(row);
      }
    }
    courses[hp] = {
      hp:c.hp, ten:c.ten, eng:cleanNullStr(c.eng), credits:c.credits, kl:cleanNullStr(c.kl),
      programs:new Set(c.programs || []),
      rows,
      _classCount:clsIds.size,
      _searchBlob:(c.hp + ' ' + norm(c.ten) + ' ' + norm(cleanNullStr(c.eng))).toLowerCase()
    };
  }
  // Keep any stray class rows if a custom DB only populated db.classes
  for(const ml in db.classes){
    if(!classes[ml]) classes[ml] = (db.classes[ml] || []).map(patchRow);
  }
  S.courses = courses; S.classes = classes; S.maxK = db.maxK || 71;
  S.minWeek = db.minWeek; S.fileName = db.fileName || 'Cached Excel';
  S.updatedNote = cleanNullStr(db.updatedNote); S.hasRegStatusCol = hasRegCol; S.demo = !!db.demo;
  UI.freshRe = makeFreshRegex(S.maxK);
  UI.dbVersion = (UI.dbVersion || 0) + 1;
  S.locked = new Set(Array.from(S.locked).filter(x => classes[x]));
  S.burned = new Set(Array.from(S.burned).filter(x => classes[x]));
  return true;
}

TKB.state = {
  KEY, LEGACY_KEY_V2, PREFS, S, UI, Bus, $, hasData, cur, hueFor, readCfg, getLocalDB, serializeDBForTransfer, hydrateDBIntoState
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
