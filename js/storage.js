/* ==========================================================================
   PERSISTENCE: INDEXEDDB EXCEL CACHE + ZERO-DATA-LOSS LOCALSTORAGE (v1 KEY)
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, KEY, LEGACY_KEY_V2 } = TKB.state;

const IDB = {
  dbName:'hust_tkb_liquid_v2_db',
  store:'datasets',
  open(){
    return new Promise((res, rej) => {
      if(typeof indexedDB === 'undefined'){ rej(new Error('No IDB')); return; }
      const req = indexedDB.open(this.dbName, 1);
      req.onupgradeneeded = () => {
        if(!req.result.objectStoreNames.contains(this.store)) req.result.createObjectStore(this.store);
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => rej(req.error);
    });
  },
  async save(payload){
    try{
      const db = await this.open();
      return await new Promise((res, rej) => {
        const tx = db.transaction(this.store, 'readwrite');
        tx.objectStore(this.store).put(payload, 'current');
        tx.oncomplete = () => { db.close(); res(true); };
        tx.onerror = () => { db.close(); rej(tx.error); };
      });
    }catch(e){ return false; }
  },
  async load(){
    try{
      const db = await this.open();
      return await new Promise((res, rej) => {
        const tx = db.transaction(this.store, 'readonly');
        const req = tx.objectStore(this.store).get('current');
        req.onsuccess = () => { db.close(); res(req.result || null); };
        req.onerror = () => { db.close(); rej(req.error); };
      });
    }catch(e){ return null; }
  },
  async clear(){
    try{
      const db = await this.open();
      return await new Promise((res, rej) => {
        const tx = db.transaction(this.store, 'readwrite');
        tx.objectStore(this.store).delete('current');
        tx.oncomplete = () => { db.close(); res(true); };
        tx.onerror = () => { db.close(); rej(tx.error); };
      });
    }catch(e){ return false; }
  }
};

function snapshot(){
  return {
    v:2, program:S.program, selected:S.selected.slice(), orGroups:S.orGroups.slice(),
    includeTN:Object.assign({}, S.includeTN), reserveTN:Object.assign({}, S.reserveTN), pinned:Object.assign({}, S.pinned),
    recent:S.recent.slice(), courseHue:Object.assign({}, S.courseHue),
    rest:Array.from(S.rest), busy:S.busy.slice(), minGap:S.minGap,
    locked:Array.from(S.locked), burned:Array.from(S.burned),
    opts:Object.assign({}, S.opts), weights:Object.assign({}, S.weights), pref:S.pref,
    disp:Object.assign({}, S.disp), sortKey:S.sortKey, saved:S.saved.slice(),
    sisDone:Array.from(S.sisDone), sidebarCollapsed:S.sidebarCollapsed,
    calViewMode:S.calViewMode
  };
}

function restore(o, validSortKeys){
  if(!o || typeof o !== 'object') return;
  if(typeof o.program === 'string') S.program = o.program;
  if(Array.isArray(o.selected)) S.selected = o.selected.filter(x => typeof x === 'string');
  if(Array.isArray(o.orGroups)) S.orGroups = o.orGroups
    .filter(g => g && g.id && Array.isArray(g.courses) && g.courses.length >= 2)
    .map(g => ({
      id:g.id, name:g.name || 'Nhóm tự chọn', courses:g.courses.slice(),
      pick:Math.max(1, Math.min(g.courses.length, parseInt(g.pick, 10) || 1))
    }));
  if(o.includeTN && typeof o.includeTN === 'object') S.includeTN = Object.assign({}, o.includeTN);
  if(o.reserveTN && typeof o.reserveTN === 'object') S.reserveTN = Object.assign({}, o.reserveTN);
  if(o.pinned && typeof o.pinned === 'object') S.pinned = Object.assign({}, o.pinned);
  if(Array.isArray(o.recent)) S.recent = o.recent.slice();
  if(o.courseHue && typeof o.courseHue === 'object') S.courseHue = Object.assign({}, o.courseHue);
  if(Array.isArray(o.rest)) S.rest = new Set(o.rest);
  if(Array.isArray(o.busy)) S.busy = o.busy.filter(b => b && b.thu >= 2 && b.thu <= 8 && b.end > b.start);
  if(typeof o.minGap === 'number') S.minGap = o.minGap;
  if(Array.isArray(o.locked)) S.locked = new Set(o.locked);
  if(Array.isArray(o.burned)) S.burned = new Set(o.burned);
  if(o.opts && typeof o.opts === 'object') Object.keys(S.opts).forEach(k => { if(k in o.opts) S.opts[k] = o.opts[k]; });
  if(o.weights && typeof o.weights === 'object') Object.keys(S.weights).forEach(k => { if(typeof o.weights[k] === 'number') S.weights[k] = o.weights[k]; });
  if(o.disp && typeof o.disp === 'object') Object.keys(S.disp).forEach(k => { if(k in o.disp) S.disp[k] = o.disp[k]; });
  if(typeof o.pref === 'string') S.pref = o.pref;
  if(typeof o.sortKey === 'string' && (!validSortKeys || o.sortKey === 'random' || validSortKeys[o.sortKey])) S.sortKey = o.sortKey;
  if(Array.isArray(o.saved)) S.saved = o.saved
    .filter(p => p && p.id && Array.isArray(p.codes) && p.m)
    .map(p => Object.assign({isRegistered:false}, p));
  if(Array.isArray(o.sisDone)) S.sisDone = new Set(o.sisDone);
  if(typeof o.sidebarCollapsed === 'boolean') S.sidebarCollapsed = o.sidebarCollapsed;
  if(o.calViewMode === 'day' || o.calViewMode === '3day' || o.calViewMode === 'week') S.calViewMode = o.calViewMode;
}

function loadSavedState(validSortKeys){
  try{
    const raw = localStorage.getItem(KEY) || localStorage.getItem(LEGACY_KEY_V2);
    if(raw) restore(JSON.parse(raw), validSortKeys);
  }catch(e){}
}

function saveState(){
  try{ localStorage.setItem(KEY, JSON.stringify(snapshot())); }catch(e){}
}

function loadSavedTheme(){
  try{
    return localStorage.getItem(KEY + '_theme') || localStorage.getItem(LEGACY_KEY_V2 + '_theme');
  }catch(e){ return null; }
}

function saveTheme(t){
  try{ localStorage.setItem(KEY + '_theme', t); }catch(e){}
}

function clearLocalStorage(){
  try{ localStorage.removeItem(KEY); localStorage.removeItem(LEGACY_KEY_V2); }catch(e){}
}

TKB.storage = {
  IDB, snapshot, restore, loadSavedState, saveState, loadSavedTheme, saveTheme, clearLocalStorage
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
