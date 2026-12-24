/* ==========================================================================
   DEDICATED SOLVER WEB WORKER (CLASSIC WORKER — UNIVERSAL BROWSER SUPPORT)
   Shares ../js/utils.js & ../js/solver-core.js 1:1 via importScripts!
   Handles: SET_DB, SOLVE, COUNT_EXACT, FEAS, WHATIF, OPTIMIZE off main thread
   ========================================================================== */
importScripts('../js/utils.js', '../js/solver-core.js');
const {
  prepareCore, makeSearcherCore, solveAllCore, countExactSolutionsCore,
  countSolutionsCore, pairConflictsCore, evalRecoveryCore, optimizeScheduleCore
} = self.TKB.solverCore;

let DB = {courses:{}, classes:{}, maxK:71, hasRegStatusCol:false};

function hydrateDB(raw){
  DB = raw || {courses:{}, classes:{}, maxK:71, hasRegStatusCol:false};
  const classes = {};
  for(const hp in DB.courses){
    const c = DB.courses[hp];
    c.programs = new Set(c.programs || []);
    for(const r of c.rows){
      r.weeks = new Set(r.weeks || []);
      if(r.maLop) (classes[r.maLop] = classes[r.maLop] || []).push(r);
    }
  }
  for(const ml in (DB.classes || {})){
    if(!classes[ml]){
      for(const r of DB.classes[ml]) if(!(r.weeks instanceof Set)) r.weeks = new Set(r.weeks || []);
      classes[ml] = DB.classes[ml];
    }
  }
  DB.classes = classes;
}

function hydrateOpt(o){
  let dayMask = 0;
  const sessions = (o.sessions || []).map(s => {
    const wks = new Set(s.weeks || []);
    const [b0, b1, b2] = self.TKB.utils.weeksToBits3(wks);
    dayMask |= (1 << s.thu);
    return Object.assign({}, s, {weeks:wks, wm0:b0, wm1:b1, wm2:b2, weekMask:self.TKB.utils.weeksToMask(wks)});
  });
  return Object.assign({}, o, {sessions, dayMask});
}

function dehydrateOpt(o){
  return Object.assign({}, o, {
    sessions:(o.sessions || []).map(s => Object.assign({}, s, {weeks:Array.from(s.weeks || []), weekMask:undefined}))
  });
}

function dehydrateEntry(e){
  return {
    opts:(e.opts || []).map(dehydrateOpt),
    noTimeOpts:(e.noTimeOpts || []).map(dehydrateOpt),
    m:e.m, score:e.score, sig:e.sig
  };
}

self.onmessage = function(ev){
  const msg = ev.data;
  try{
    if(msg.type === 'SET_DB'){
      hydrateDB(msg.db);
      self.postMessage({id:msg.id, ok:true});
      return;
    }

    if(msg.type === 'SOLVE'){
      const cfg = msg.cfg;
      const prep = prepareCore(cfg, DB);
      if(!prep.ok){
        const items = evalRecoveryCore(cfg, DB, 0, false, true);
        self.postMessage({id:msg.id, ok:false, prep, recovery:items});
        return;
      }
      const res = solveAllCore(prep, cfg, msg.max, msg.budget);
      if(!res.list.length){
        const pairs = pairConflictsCore(prep, cfg);
        const items = evalRecoveryCore(cfg, DB, 0, false, true);
        self.postMessage({id:msg.id, ok:false, prep:{ok:false, kind:'nosol', pairs}, recovery:items});
        return;
      }
      // Pool unique opts once (~100 objects instead of 100,000 duplicates -> 250x smaller transfer!)
      const optPool = {};
      const addPool = o => { if(o && !optPool[o.uid]) optPool[o.uid] = dehydrateOpt(o); return o.uid; };
      const fixedUids = prep.fixed.map(addPool);
      const noTimeUids = (prep.noTimeOpts || []).map(addPool);
      const listUids = res.list.map(sol => sol.map(addPool));
      self.postMessage({
        id:msg.id, ok:true, complete:res.complete,
        optPool, fixedUids, noTimeUids, listUids
      });
      return;
    }

    if(msg.type === 'COUNT_EXACT'){
      const cfg = msg.cfg;
      const prep = prepareCore(cfg, DB);
      if(!prep.ok){
        self.postMessage({id:msg.id, ok:true, exact:true, total:'0', totalNum:0, capped:false});
        return;
      }
      const cnt = countExactSolutionsCore(prep, cfg, msg.budget || 2600);
      self.postMessage(Object.assign({id:msg.id, ok:true}, cnt));
      return;
    }

    if(msg.type === 'FEAS'){
      const cfg = msg.cfg;
      const prep = prepareCore(cfg, DB);
      if(!prep.ok){ self.postMessage({id:msg.id, ok:false, prep}); return; }
      const cnt = countExactSolutionsCore(prep, cfg, 520);
      if(cnt.totalNum === 0 && !cnt.capped){
        const pairs = pairConflictsCore(prep, cfg);
        self.postMessage({id:msg.id, ok:false, prep:{ok:false, kind:'nosol', pairs}});
        return;
      }
      if(cnt.totalNum === 0 && cnt.capped){
        const sr = makeSearcherCore(prep, cfg);
        const r = sr.pass(prep.domains, 1, performance.now() + 90, false);
        if(!r.out.length){
          const pairs = pairConflictsCore(prep, cfg);
          self.postMessage({id:msg.id, ok:false, prep:{ok:false, kind:'nosol', pairs}});
          return;
        }
        self.postMessage({id:msg.id, ok:true, count:1, total:'1', exact:false, trunc:true});
        return;
      }
      self.postMessage({id:msg.id, ok:true, count:cnt.totalNum, total:cnt.total, exact:cnt.exact, trunc:!!cnt.capped});
      return;
    }

    if(msg.type === 'WHATIF'){
      const cfg = msg.cfg;
      const b = countSolutionsCore(cfg, DB, 300, 100);
      const items = evalRecoveryCore(cfg, DB, b.n, !!b.capped, false).slice(0, 6);
      self.postMessage({id:msg.id, ok:true, items});
      return;
    }

    if(msg.type === 'OPTIMIZE'){
      const baseOpts = (msg.baseOpts || []).map(hydrateOpt);
      const baseNoTime = (msg.baseNoTime || []).map(hydrateOpt);
      const res = optimizeScheduleCore(baseOpts, baseNoTime, msg.maxSwaps, msg.frozenKeys, msg.goalKey, msg.goalWeights, msg.cfg, DB);
      self.postMessage({
        id:msg.id, ok:true,
        baseEntry:dehydrateEntry(res.baseEntry),
        results:res.results.map(r => ({
          entry:dehydrateEntry(r.entry),
          diffs:r.diffs.map(d => ({hp:d.hp, ten:d.ten, isTN:d.isTN, from:dehydrateOpt(d.from), to:dehydrateOpt(d.to)})),
          deltaScore:r.deltaScore, baseScore:r.baseScore, baseM:r.baseM
        }))
      });
    }
  }catch(err){
    self.postMessage({id:msg.id, error:err && err.message ? err.message : String(err)});
  }
};
