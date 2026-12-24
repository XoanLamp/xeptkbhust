/* ==========================================================================
   WORKER BRIDGE: DEDICATED SOLVER & EXCEL WORKERS + LOCAL FALLBACK
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { hasData, getLocalDB, serializeDBForTransfer } = TKB.state;
const { findCol, ingestRowsToDB, weeksToBits3, weeksToMask } = TKB.utils;
const {
  prepareCore, makeSearcherCore, solveAllCore, countExactSolutionsCore,
  countSolutionsCore, pairConflictsCore, evalRecoveryCore, optimizeScheduleCore, evaluate
} = TKB.solverCore;

let jobCounter = 0;

function hydrateOptFromWorker(o){
  let dayMask = 0;
  const sessions = (o.sessions || []).map(s => {
    const wks = new Set(s.weeks || []);
    const [b0, b1, b2] = weeksToBits3(wks);
    dayMask |= (1 << s.thu);
    return Object.assign({}, s, {weeks:wks, wm0:b0, wm1:b1, wm2:b2, weekMask:weeksToMask(wks)});
  });
  return Object.assign({}, o, {sessions, dayMask});
}

function dehydrateOptForWorker(o){
  return Object.assign({}, o, {
    sessions:(o.sessions || []).map(s => Object.assign({}, s, {weeks:Array.from(s.weeks || []), weekMask:undefined}))
  });
}

function hydrateEntryFromWorker(e){
  const opts = (e.opts || []).map(hydrateOptFromWorker);
  const noTimeOpts = (e.noTimeOpts || []).map(hydrateOptFromWorker);
  const ev = evaluate(opts, noTimeOpts);
  ev.score = e.score;
  return ev;
}

const CAN_USE_WORKERS = typeof Worker !== 'undefined' && typeof location !== 'undefined' && /^https?:$/.test(location.protocol);

const SolverWorker = {
  worker:null,
  pending:new Map(),
  available:CAN_USE_WORKERS,
  synced:false,
  init(){
    if(this.worker || !this.available) return;
    try{
      const url = new URL('./workers/solver.worker.js', document.baseURI);
      this.worker = new Worker(url);
      this.worker.onmessage = ev => {
        const d = ev.data, cb = this.pending.get(d.id);
        if(cb){ this.pending.delete(d.id); cb.res(d); }
      };
      this.worker.onerror = () => {
        this.available = false;
        this.terminateAll();
      };
    }catch(e){
      this.available = false;
      this.worker = null;
    }
  },
  terminateAll(){
    if(this.worker){ try{ this.worker.terminate(); }catch(e){} this.worker = null; }
    this.synced = false;
    this.pending.forEach(p => p.rej(new Error('FALLBACK')));
    this.pending.clear();
  },
  call(payload){
    this.init();
    if(!this.worker || !this.available) return Promise.reject(new Error('FALLBACK'));
    const id = ++jobCounter;
    return new Promise((res, rej) => {
      this.pending.set(id, {res, rej});
      this.worker.postMessage(Object.assign({id}, payload));
    });
  },
  syncDB(){
    if(!hasData()) return Promise.resolve();
    this.synced = true;
    return this.call({type:'SET_DB', db:serializeDBForTransfer()}).catch(() => {});
  }
};

/* Dedicated Excel Worker with automatic Main-Thread fallback */
const ExcelWorker = {
  worker:null,
  available:CAN_USE_WORKERS,
  parse(arrayBuffer, fileName, onProgress){
    return new Promise((resolve, reject) => {
      if(this.available && typeof Worker !== 'undefined'){
        try{
          if(!this.worker){
            const url = new URL('./workers/excel.worker.js', document.baseURI);
            this.worker = new Worker(url);
          }
          const id = ++jobCounter;
          const cleanup = () => {
            if(this.worker){ this.worker.onmessage = null; this.worker.onerror = null; }
          };
          this.worker.onmessage = ev => {
            const d = ev.data;
            if(d.id !== id) return;
            if(d.progress != null){ if(onProgress) onProgress(d.progress, d.label); return; }
            cleanup();
            if(d.ok) resolve(d.db);
            else if(d.fallbackMain){
              parseExcelOnMainThread(arrayBuffer, fileName, onProgress).then(resolve, reject);
            }
            else reject(new Error(d.error || 'Lỗi đọc file Excel.'));
          };
          this.worker.onerror = () => {
            cleanup();
            try{ this.worker.terminate(); }catch(e){}
            this.worker = null;
            this.available = false;
            parseExcelOnMainThread(arrayBuffer, fileName, onProgress).then(resolve, reject);
          };
          // Clone buffer in case fallback needs it if worker errors immediately
          const copy = arrayBuffer.slice(0);
          this.worker.postMessage({id, buffer:copy, fileName}, [copy]);
          return;
        }catch(e){
          this.available = false;
        }
      }
      parseExcelOnMainThread(arrayBuffer, fileName, onProgress).then(resolve, reject);
    });
  }
};

function ensureXlsxLoaded(){
  if(typeof XLSX !== 'undefined') return Promise.resolve();
  return new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src*="xlsx.full.min.js"]');
    if(existing){
      existing.addEventListener('load', () => typeof XLSX !== 'undefined' ? resolve() : reject(new Error('Không tải được thư viện đọc Excel.')), {once:true});
      existing.addEventListener('error', () => reject(new Error('Không thể tải thư viện SheetJS đọc Excel (kiểm tra kết nối mạng).')), {once:true});
      setTimeout(() => typeof XLSX !== 'undefined' ? resolve() : reject(new Error('Hết thời gian tải thư viện đọc Excel.')), 12000);
      return;
    }
    const sc = document.createElement('script');
    sc.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
    sc.onload = () => typeof XLSX !== 'undefined' ? resolve() : reject(new Error('Không tải được thư viện đọc Excel.'));
    sc.onerror = () => reject(new Error('Không thể tải thư viện SheetJS đọc Excel (kiểm tra kết nối mạng).'));
    document.head.appendChild(sc);
  });
}

async function parseExcelOnMainThread(arrayBuffer, fileName, onProgress){
  if(onProgress) onProgress(22, 'Đang nạp bộ giải mã Excel…');
  await ensureXlsxLoaded();
  if(onProgress) onProgress(55, 'Đang giải mã ' + fileName + '…');
  return new Promise((resolve, reject) => {
    if(typeof XLSX === 'undefined'){
      reject(new Error('Không tải được thư viện SheetJS đọc Excel.'));
      return;
    }
    try{
      let wb;
      if(/\.csv$/i.test(fileName || '')){
        const txt = new TextDecoder('utf-8').decode(new Uint8Array(arrayBuffer));
        wb = XLSX.read(txt, {type:'string', raw:true});
      } else {
        wb = XLSX.read(new Uint8Array(arrayBuffer), {type:'array'});
      }
      if(onProgress) onProgress(80, 'Đang chuẩn hóa dữ liệu học phần HUST…');
      for(const name of wb.SheetNames){
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:''});
        for(let i = 0; i < Math.min(40, rows.length); i++){
          const r = rows[i]; if(!r || r.length < 4) continue;
          if(findCol(r, ['ma lop', 'class id'], true) !== -1 && findCol(r, ['ma hp', 'ma hoc phan', 'course id']) !== -1){
            const db = ingestRowsToDB(rows, i, fileName, false);
            if(!Object.keys(db.courses).length){ reject(new Error('File không có dữ liệu học phần hợp lệ.')); return; }
            resolve(db);
            return;
          }
        }
      }
      reject(new Error('File không đúng định dạng TKB HUST (thiếu cột Mã_lớp / Mã_HP).'));
    }catch(err){
      reject(err);
    }
  });
}

/* High-level async helpers with transparent fallback to solver-core.js */
async function runSolveAsync(cfg, max, budget = 2600){
  try{
    if(!SolverWorker.synced) await SolverWorker.syncDB();
    const wRes = await SolverWorker.call({type:'SOLVE', cfg, max, budget});
    if(wRes.error) throw new Error(wRes.error);
    if(wRes.ok){
      if(wRes.optPool && wRes.listUids){
        const pool = {};
        for(const uid in wRes.optPool) pool[uid] = hydrateOptFromWorker(wRes.optPool[uid]);
        return {
          ok:true, complete:wRes.complete,
          fixed:(wRes.fixedUids || []).map(id => pool[id]),
          noTimeOpts:(wRes.noTimeUids || []).map(id => pool[id]),
          list:wRes.listUids.map(uids => uids.map(id => pool[id]))
        };
      }
      return {
        ok:true, complete:wRes.complete,
        fixed:wRes.fixed.map(hydrateOptFromWorker),
        noTimeOpts:(wRes.noTimeOpts || []).map(hydrateOptFromWorker),
        list:wRes.list.map(sol => sol.map(hydrateOptFromWorker))
      };
    }
    return {ok:false, prep:wRes.prep, recovery:wRes.recovery};
  }catch(e){
    const db = getLocalDB();
    const prep = prepareCore(cfg, db);
    if(!prep.ok) return {ok:false, prep, recovery:evalRecoveryCore(cfg, db, 0, false, true)};
    const res = solveAllCore(prep, cfg, max, budget);
    if(!res.list.length){
      const pairs = pairConflictsCore(prep, cfg);
      return {ok:false, prep:{ok:false, kind:'nosol', pairs}, recovery:evalRecoveryCore(cfg, db, 0, false, true)};
    }
    return {ok:true, complete:res.complete, fixed:prep.fixed, noTimeOpts:prep.noTimeOpts, list:res.list};
  }
}

async function runExactCountAsync(cfg, budget = 2600){
  try{
    if(!SolverWorker.synced) await SolverWorker.syncDB();
    const r = await SolverWorker.call({type:'COUNT_EXACT', cfg, budget});
    if(r.error) throw new Error(r.error);
    return r;
  }catch(e){
    const db = getLocalDB();
    const prep = prepareCore(cfg, db);
    if(!prep.ok) return {exact:true, total:'0', totalNum:0, capped:false};
    return countExactSolutionsCore(prep, cfg, budget);
  }
}

async function runFeasAsync(cfg){
  try{
    if(!SolverWorker.synced) await SolverWorker.syncDB();
    const r = await SolverWorker.call({type:'FEAS', cfg});
    if(r.error) throw new Error(r.error);
    return r;
  }catch(e){
    const db = getLocalDB();
    const prep = prepareCore(cfg, db);
    if(!prep.ok) return {ok:false, prep};
    const cnt = countExactSolutionsCore(prep, cfg, 420);
    if(cnt.totalNum === 0 && !cnt.capped){
      return {ok:false, prep:{ok:false, kind:'nosol', pairs:pairConflictsCore(prep, cfg)}};
    }
    if(cnt.totalNum === 0 && cnt.capped){
      const sr = makeSearcherCore(prep, cfg);
      const r = sr.pass(prep.domains, 1, performance.now() + 80, false);
      if(!r.out.length) return {ok:false, prep:{ok:false, kind:'nosol', pairs:pairConflictsCore(prep, cfg)}};
      return {ok:true, count:1, total:'1', exact:false, trunc:true};
    }
    return {ok:true, count:cnt.totalNum, total:cnt.total, exact:cnt.exact, trunc:!!cnt.capped};
  }
}

async function runWhatIfAsync(cfg){
  try{
    if(!SolverWorker.synced) await SolverWorker.syncDB();
    const r = await SolverWorker.call({type:'WHATIF', cfg});
    if(r.error) throw new Error(r.error);
    return r.items || [];
  }catch(e){
    const db = getLocalDB();
    const b = countSolutionsCore(cfg, db, 300, 90);
    return evalRecoveryCore(cfg, db, b.n, !!b.capped, false).slice(0, 6);
  }
}

async function runOptimizeAsync(baseOpts, baseNoTime, maxSwaps, frozenKeys, goalKey, goalWeights, cfg){
  try{
    if(!SolverWorker.synced) await SolverWorker.syncDB();
    const r = await SolverWorker.call({
      type:'OPTIMIZE',
      baseOpts:baseOpts.map(dehydrateOptForWorker),
      baseNoTime:baseNoTime.map(dehydrateOptForWorker),
      maxSwaps, frozenKeys:Array.from(frozenKeys), goalKey, goalWeights, cfg
    });
    if(r.error) throw new Error(r.error);
    return {
      baseEntry:hydrateEntryFromWorker(r.baseEntry),
      results:(r.results || []).map(x => ({
        entry:hydrateEntryFromWorker(x.entry),
        diffs:x.diffs.map(d => ({hp:d.hp, ten:d.ten, isTN:d.isTN, from:hydrateOptFromWorker(d.from), to:hydrateOptFromWorker(d.to)})),
        deltaScore:x.deltaScore, baseScore:x.baseScore, baseM:x.baseM
      }))
    };
  }catch(e){
    return optimizeScheduleCore(baseOpts, baseNoTime, maxSwaps, frozenKeys, goalKey, goalWeights, cfg, getLocalDB());
  }
}

TKB.workerBridge = {
  hydrateOptFromWorker, dehydrateOptForWorker, hydrateEntryFromWorker, SolverWorker, ExcelWorker, runSolveAsync, runExactCountAsync, runFeasAsync, runWhatIfAsync, runOptimizeAsync
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
