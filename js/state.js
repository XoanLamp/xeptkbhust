/* ==========================================================================
   STATE & SHARED CONFIG SERIALIZERS (PRESERVES KEY = 'hust_tkb_liquid_v1')
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { makeFreshRegex, norm, detectReserveRow } = TKB.utils;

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
  const patchRow = r => {
    const out = Object.assign({}, r, {weeks:new Set(r.weeks || [])});
    if(out.notOpenReg === undefined){
      const ttN = norm(out.trangThai || ''), cyN = norm(out.chuY || '');
      out.regClosed = ttN.includes('ket thuc');
      out.notOpenReg = !out.cancelled && (
        out.regClosed || ttN.includes('dang xep') ||
        cyN.includes('chua mo dang ky') || cyN.includes('chua mo dk') ||
        (!!ttN && !ttN.includes('dang ky'))
      );
    }
    if(out.isReserve === undefined){
      out.isReserve = detectReserveRow(out.thu, out.start, out.phong, out.loai, out.ghiChu, out.chuY);
    }
    return out;
  };
  const courses = {}, classes = {};
  for(const hp in db.courses){
    const c = db.courses[hp];
    courses[hp] = {
      hp:c.hp, ten:c.ten, eng:c.eng || '', credits:c.credits, kl:c.kl || '',
      programs:new Set(c.programs || []),
      rows:(c.rows || []).map(patchRow)
    };
  }
  for(const ml in db.classes){
    classes[ml] = (db.classes[ml] || []).map(patchRow);
  }
  S.courses = courses; S.classes = classes; S.maxK = db.maxK || 71;
  S.minWeek = db.minWeek; S.fileName = db.fileName || 'Cached Excel';
  S.updatedNote = db.updatedNote || ''; S.hasRegStatusCol = !!db.hasRegStatusCol; S.demo = !!db.demo;
  UI.freshRe = makeFreshRegex(S.maxK);
  S.locked = new Set(Array.from(S.locked).filter(x => classes[x]));
  S.burned = new Set(Array.from(S.burned).filter(x => classes[x]));
  return true;
}

TKB.state = {
  KEY, LEGACY_KEY_V2, PREFS, S, UI, Bus, $, hasData, cur, hueFor, readCfg, getLocalDB, serializeDBForTransfer, hydrateDBIntoState
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
