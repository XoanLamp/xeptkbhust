/* ==========================================================================
   LOCK COVERAGE -> SAVE REGISTERED BASELINE -> WORKER-POWERED OPTIMIZE ENGINE
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, PREFS, cur, hasData, readCfg, getLocalDB } = TKB.state;
const { DAY_S, esc, fmtMin, isFreshRows } = TKB.utils;
const { hierarchyCore, makeOptCore, evaluate, scoreWithWeights } = TKB.solverCore;
const { runOptimizeAsync } = TKB.workerBridge;
const { snapshot, restore } = TKB.storage;
const { toast, openSheet, closeSheet, switchTab, switchMobileTab, showCanvasState, isMobileViewport } = TKB.motion;
const { renderResults } = TKB.calendar;

const optState = {
  maxSwaps:1, goal:'current', frozen:new Set(),
  baseOpts:[], baseNoTime:[], baseEntry:null, fromLocked:false, results:[], token:0
};

function getLockCoverage(){
  const cfg = readCfg(), db = getLocalDB();
  const inOrSet = new Set();
  S.orGroups.forEach(g => (g.courses || []).forEach(hp => inOrSet.add(hp)));
  const regularHPs = S.selected.filter(hp => !inOrSet.has(hp) && !!S.courses[hp]);

  let total = 0;
  const reqBuckets = new Set();
  regularHPs.forEach(hp => {
    total++; reqBuckets.add(hp);
    const h = hierarchyCore(S.courses[hp], cfg, db);
    if(S.includeTN[hp] && h.hasSeparateTN){ total++; reqBuckets.add(hp + '::TN'); }
  });
  S.orGroups.forEach(g => {
    const avail = (g.courses || []).filter(hp => !!S.courses[hp]);
    if(avail.length) total += Math.min(Math.max(1, parseInt(g.pick, 10) || 1), avail.length);
  });

  const lockedValid = Array.from(S.locked).filter(c => !!S.classes[c]);
  const lockedBuckets = new Set();
  const lockedByOrGrp = {};
  lockedValid.forEach(code => {
    const rows = S.classes[code], hp = rows[0].hp, course = S.courses[hp];
    if(!course) return;
    const h = hierarchyCore(course, cfg, db);
    if(h.groups[code]) return;
    const isTN = String(rows[0].loai || '').trim().toUpperCase() === 'TN' && h.hasSeparateTN;
    const bKey = isTN ? (hp + '::TN') : hp;
    if(reqBuckets.has(bKey)) lockedBuckets.add(bKey);
    else if(inOrSet.has(hp) && !isTN){
      const grp = S.orGroups.find(g => (g.courses || []).includes(hp));
      if(grp) (lockedByOrGrp[grp.id] = lockedByOrGrp[grp.id] || new Set()).add(hp);
    } else if(total === 0) lockedBuckets.add(bKey);
  });

  let lockedCount = lockedBuckets.size;
  S.orGroups.forEach(g => {
    const k = Math.max(1, parseInt(g.pick, 10) || 1);
    const hit = lockedByOrGrp[g.id] ? lockedByOrGrp[g.id].size : 0;
    lockedCount += Math.min(k, hit);
  });

  if(total === 0 && lockedValid.length > 0){
    total = lockedBuckets.size;
    lockedCount = lockedBuckets.size;
  }
  const unlockedCount = Math.max(0, total - lockedCount);
  const allLocked = total > 0 && lockedCount >= total;
  return {total, lockedCount, unlockedCount, allLocked, lockedCodes:lockedValid};
}

function isCurrentLocksSavedAsRegistered(){
  const cov = getLockCoverage();
  if(!cov.lockedCodes.length) return true;
  const sig = cov.lockedCodes.slice().sort().join(',');
  return S.saved.some(p => p.isRegistered && (p.sig === sig || cov.lockedCodes.every(c => (p.codes || []).includes(c))));
}

function updateSolveCta(){
  const btn = $('solveBtn'), sub = $('solveSubRow');
  if(!btn || !sub) return;
  const cov = getLockCoverage();
  if(!hasData() || cov.lockedCount === 0){
    btn.className = 'btn btn-primary btn-block';
    btn.dataset.act = 'solve';
    btn.textContent = 'Xếp thời khóa biểu';
    sub.hidden = true;
    return;
  }
  sub.hidden = false;
  const savedReg = isCurrentLocksSavedAsRegistered();
  $('subSaveRegBtn').textContent = savedReg ? '✓ Đã lưu bản ĐK' : 'Lưu bản gốc Đã ĐK';
  $('subSaveRegBtn').style.color = savedReg ? 'var(--text-3)' : 'var(--green)';
  if(cov.allLocked){
    btn.className = 'btn btn-optimize btn-block';
    btn.dataset.act = 'openOptimize';
    btn.textContent = 'Tối ưu lịch đã khóa (' + cov.lockedCount + ' môn)';
  } else {
    btn.className = 'btn btn-primary btn-block';
    btn.dataset.act = 'solve';
    btn.textContent = 'Xếp ' + cov.unlockedCount + ' môn còn lại';
  }
}

function updateLockBanner(){
  const ban = $('lockBanner'); if(!ban) return;
  const cov = getLockCoverage();
  if(!hasData() || !cov.lockedCount || isCurrentLocksSavedAsRegistered() || UI.lockBannerDismissed || UI.activeOptPreview){
    ban.hidden = true; return;
  }
  ban.hidden = false;
  $('lockBannerText').innerHTML = 'Đã khóa <strong>' + cov.lockedCount + '/' + cov.total + ' môn</strong> — Lưu làm bản gốc <strong>“Lịch đã ĐK”</strong> trước khi tối ưu?';
}

function promptSaveRegisteredOnLock(){
  const cov = getLockCoverage();
  if(!cov.lockedCount || isCurrentLocksSavedAsRegistered()) return;
  toast('Đã khóa ' + cov.lockedCount + '/' + cov.total + ' môn — Lưu làm bản gốc đã ĐK?', {
    action:'Lưu bản ĐK', ms:5600, fn:() => saveRegisteredPlan()
  });
}

function buildOptsFromCodes(codes){
  const childParents = new Set();
  codes.forEach(code => {
    const rows = S.classes[code];
    if(rows && rows[0].kem && rows[0].kem !== code && codes.includes(rows[0].kem)) childParents.add(rows[0].kem);
  });
  const normCodes = codes.filter(c => !childParents.has(c) && !!S.classes[c]);
  const uidObj = {n:0}, opts = [], noTimeOpts = [], seen = new Set();
  const cfg = readCfg(), db = getLocalDB();
  normCodes.forEach(code => {
    if(seen.has(code)) return; seen.add(code);
    const rows = S.classes[code], hp = rows[0].hp, course = S.courses[hp];
    if(!course) return;
    const h = hierarchyCore(course, cfg, db);
    const k = rows[0].kem, pr = (k && k !== code && S.classes[k]) ? S.classes[k] : [];
    if(pr.length) seen.add(k);
    const comb = rows.concat(pr);
    const isTN = String(rows[0].loai || '').trim().toUpperCase() === 'TN' && h.hasSeparateTN;
    const raw = {
      maLop:code, parent:pr.length ? k : null, loai:rows[0].loai, ghiChu:rows[0].ghiChu, chuY:rows[0].chuY || '',
      maQL:rows[0].maQL, teachingType:rows[0].teachingType || '', dotMo:rows[0].dotMo || '',
      notOpenReg:comb.some(r => !!r.notOpenReg), regClosed:comb.some(r => !!r.regClosed),
      rows, parentRows:pr, comb, fresh:isFreshRows(comb, UI.freshRe), isTN, sldk:rows[0].sldk, slmax:rows[0].slmax
    };
    const opt = makeOptCore(raw, course, S.locked.has(code), uidObj, isTN ? hp + '::TN' : hp);
    if(opt.sessions.length) opts.push(opt); else noTimeOpts.push(opt);
  });
  return {opts, noTimeOpts};
}

function saveRegisteredPlan(){
  const cov = getLockCoverage(), curE = cur();
  let codes = [], entry = null;
  if(curE && cov.lockedCodes.every(c => (curE.allOpts || curE.opts).some(o => o.maLop === c))){
    codes = (curE.allOpts || curE.opts).map(o => o.maLop).sort();
    entry = curE;
  } else if(cov.lockedCodes.length){
    const built = buildOptsFromCodes(cov.lockedCodes);
    entry = evaluate(built.opts, built.noTimeOpts);
    codes = (entry.allOpts || entry.opts).map(o => o.maLop).sort();
  }
  if(!codes.length || !entry){ toast('Chưa có lớp nào để lưu bản gốc Đã ĐK.', {type:'warn'}); return; }
  const sig = codes.join(',');
  const existing = S.saved.find(p => p.sig === sig);
  if(existing){
    existing.isRegistered = true;
    if(Bus.renderTopStatus) Bus.renderTopStatus();
    if(Bus.renderSavedView) Bus.renderSavedView();
    updateSolveCta(); updateLockBanner();
    if(Bus.commit) Bus.commit();
    toast('Đã đánh dấu “' + existing.name + '” là bản gốc Đã ĐK.');
    return;
  }
  const regCount = S.saved.filter(p => p.isRegistered).length;
  const name = regCount === 0 ? 'Lịch đã ĐK' : ('Lịch đã ĐK #' + (regCount + 1));
  const sessSnap = entry.sessions.map(s => ({thu:s.thu, start:s.start, end:s.end, hp:s.hp, ten:s.ten, maLop:s.maLop, reg:s.reg, loai:s.loai, phong:s.phong}));
  S.saved.unshift({id:'p' + Date.now(), name, sig, codes, m:entry.m, sessions:sessSnap, isRegistered:true});
  if(Bus.renderTopStatus) Bus.renderTopStatus();
  if(Bus.renderSavedView) Bus.renderSavedView();
  updateSolveCta(); updateLockBanner();
  if(!$('sheet-optimize').hidden) runOptimizeAnalysis();
  if(Bus.commit) Bus.commit();
  toast('Đã lưu bản gốc “' + name + '” vào tab Đã lưu.');
}

function getOptimizeBaseline(){
  const cov = getLockCoverage();
  if(cov.allLocked && cov.lockedCodes.length){
    const built = buildOptsFromCodes(cov.lockedCodes);
    return {opts:built.opts, noTimeOpts:built.noTimeOpts, fromLocked:true};
  }
  const e = cur();
  if(e && e.opts.length) return {opts:e.opts.slice(), noTimeOpts:(e.noTimeOpts || []).slice(), fromLocked:(cov.lockedCount > 0)};
  if(cov.lockedCodes.length){
    const built = buildOptsFromCodes(cov.lockedCodes);
    return {opts:built.opts, noTimeOpts:built.noTimeOpts, fromLocked:true};
  }
  return null;
}

function openOptimizeSheet(){
  if(!hasData()){ toast('Hãy nạp file Excel trước.', {type:'warn'}); return; }
  const base = getOptimizeBaseline();
  if(!base || !base.opts.length){ toast('Hãy khóa các lớp đã ĐK hoặc xếp lịch trước khi tối ưu.', {type:'warn'}); return; }
  optState.baseOpts = base.opts;
  optState.baseNoTime = base.noTimeOpts;
  optState.fromLocked = base.fromLocked;
  optState.frozen = new Set();

  document.querySelectorAll('#optDiffSeg button').forEach(b => b.classList.toggle('on', +b.dataset.v === optState.maxSwaps));
  document.querySelectorAll('#optGoalSeg button').forEach(b => b.classList.toggle('on', b.dataset.g === optState.goal));

  $('optFreezeList').innerHTML = base.opts.map(o => {
    const bKey = o.bucketKey || (o.isTN ? o.hp + '::TN' : o.hp);
    return '<label class="opt-freeze-chip"><input type="checkbox" name="opt-frz-' + esc(bKey) + '" data-opt-freeze="' + esc(bKey) + '"><span>' + esc(o.hp) + (o.isTN ? ' (TN)' : '') + ' · <span class="mono">' + esc(o.maLop) + '</span></span></label>';
  }).join('');

  openSheet('sheet-optimize');
  runOptimizeAnalysis();
}

async function runOptimizeAnalysis(){
  const tok = ++optState.token;
  $('optResHead').textContent = 'Đang tìm phương án tối ưu…';
  $('optResultList').innerHTML = '<div class="ios-group padded" style="text-align:center;color:var(--text-2);font-size:14px">Đang phân tích các tổ hợp thay thế trong nền…</div>';

  const cfg = readCfg();
  const W = (optState.goal && PREFS[optState.goal]) ? PREFS[optState.goal] : S.weights;
  const res = await runOptimizeAsync(optState.baseOpts, optState.baseNoTime, optState.maxSwaps, optState.frozen, optState.goal, W, cfg);
  if(tok !== optState.token) return;

  const {baseEntry, results} = res;
  optState.baseEntry = baseEntry;
  optState.results = results;
  const bm = baseEntry.m;
  const savedReg = isCurrentLocksSavedAsRegistered();

  $('optBaseSummary').innerHTML =
    '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">' +
      '<div>' +
        '<div style="font-size:12px;font-weight:600;color:var(--text-3);text-transform:uppercase;margin-bottom:3px">' + (optState.fromLocked ? 'Lịch gốc đang khóa' : 'Lịch gốc đang xem') + ' (' + optState.baseOpts.length + ' lớp)</div>' +
        '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:14px">' +
          '<strong style="color:var(--blue)">Điểm ' + baseEntry.score + '/100</strong>' +
          '<span class="tnum"><strong>' + bm.days + '</strong> ngày</span>' +
          '<span class="tnum">Trống <strong>' + (bm.gap / 60).toFixed(1) + 'g</strong></span>' +
          '<span class="tnum">Tiết 1: <strong>' + bm.early + '</strong></span>' +
          '<span class="tnum">Chạy tòa: <strong>' + bm.walkN + '</strong></span>' +
        '</div>' +
      '</div>' +
      (!savedReg && S.locked.size ? '<button type="button" class="btn btn-tinted btn-xs" data-act="saveRegisteredPlan">Lưu bản gốc Đã ĐK</button>' : '<span class="count-pill green">Đã có mốc so sánh</span>') +
    '</div>';

  $('optResHead').textContent = 'Đề xuất tối ưu tìm thấy (' + results.length + ')';
  $('optCountNote').textContent = results.length
    ? 'Tìm thấy ' + results.length + ' phương án tốt hơn bản gốc — bấm “Xem trên lịch” để đối chiếu lớp đổi.'
    : 'Lịch hiện tại đã rất tối ưu trong giới hạn đổi ' + (optState.maxSwaps >= 99 ? 'tự do' : optState.maxSwaps + ' lớp') + '.';

  if(!results.length){
    $('optResultList').innerHTML = '<div class="ios-group padded" style="text-align:center;color:var(--text-2);font-size:14px">Không tìm thấy phương án nào cao điểm hơn bản gốc trong giới hạn này.<br>Thử chuyển sang <strong>Đổi tối đa 2 lớp</strong> hoặc <strong>Đổi tự do</strong>.</div>';
    return;
  }

  $('optResultList').innerHTML = results.map((r, idx) => {
    const m = r.entry.m, deltas = [];
    if(m.days < bm.days) deltas.push('<span class="count-pill green">Giảm ' + (bm.days - m.days) + ' ngày (' + bm.days + ' → ' + m.days + ')</span>');
    if(m.gap < bm.gap - 15) deltas.push('<span class="count-pill green">Giảm ' + ((bm.gap - m.gap) / 60).toFixed(1) + 'g trống</span>');
    if(m.early < bm.early) deltas.push('<span class="count-pill green">Bỏ ' + (bm.early - m.early) + ' buổi Tiết 1</span>');
    if(m.walkN < bm.walkN) deltas.push('<span class="count-pill green">Giảm ' + (bm.walkN - m.walkN) + ' chạy tòa</span>');
    if(m.fresh < bm.fresh) deltas.push('<span class="count-pill green">Giảm ' + (bm.fresh - m.fresh) + ' lớp K' + S.maxK + '</span>');
    const diffRows = r.diffs.map(d => {
      const toDesc = d.to.sessions.map(s => DAY_S[s.thu] + ' ' + fmtMin(s.start) + '–' + fmtMin(s.end)).join(', ');
      return '<div class="opt-diff-row">' +
        '<div><strong>' + esc(d.hp) + (d.isTN ? ' (TN)' : '') + '</strong>: Hủy <span class="del-code">' + esc(d.from.maLop) + '</span> → ĐK <span class="add-code">' + esc(d.to.maLop) + '</span> <span class="tnum" style="font-size:12px;color:var(--text-2)">(' + esc(toDesc) + ')</span></div>' +
        '<button type="button" class="btn btn-quiet btn-xs" data-act="copy" data-text="' + esc(d.to.maLop) + '" data-msg="Đã chép mã ĐK mới ' + esc(d.to.maLop) + '">Chép ' + esc(d.to.maLop) + '</button>' +
      '</div>';
    }).join('');
    return '<div class="opt-card">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">' +
        '<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">' +
          '<strong class="tnum" style="font-size:15px">Điểm: ' + r.baseScore + ' → <span style="color:var(--blue)">' + r.entry.score + '</span> ' + (r.deltaScore > 0 ? '<span class="count-pill blue">+' + r.deltaScore + 'đ</span>' : '') + '</strong>' +
          '<span class="count-pill">Đổi ' + r.diffs.length + ' lớp</span>' +
          deltas.join('') +
        '</div>' +
        '<div style="display:flex;gap:6px">' +
          '<button type="button" class="btn btn-quiet btn-xs" data-act="optPreview" data-i="' + idx + '">Xem trên lịch</button>' +
          '<button type="button" class="btn btn-primary btn-xs" data-act="optApply" data-i="' + idx + '">Áp dụng &amp; Cập nhật khóa</button>' +
        '</div>' +
      '</div>' +
      '<div style="display:flex;flex-direction:column;gap:5px">' + diffRows + '</div>' +
    '</div>';
  }).join('');
}

function previewOptimizeResult(idx){
  const item = optState.results[idx]; if(!item) return;
  if(!S.quick && S.entries.length > 0){
    S.prevSearch = {entries:S.entries, view:S.view, idx:S.idx, complete:S.complete, exactTotal:S.exactTotal, exactCapped:S.exactCapped};
  }
  UI.activeOptPreview = item;
  UI.optPreviewDiffCodes = new Set(item.diffs.map(d => d.to.maLop));
  S.quick = true;
  S.quickLabel = 'Đề xuất tối ưu (Điểm ' + item.baseScore + ' → ' + item.entry.score + ' · Đổi ' + item.diffs.length + ' lớp)';
  S.entries = [item.entry]; S.view = [item.entry]; S.idx = 0; S.complete = true;
  closeSheet('sheet-optimize');
  if(isMobileViewport()) switchMobileTab('calendar'); else switchTab('planner');
  showCanvasState('results'); renderResults(true);
  toast('Các ô viền xanh lá là lớp mới đề xuất đổi trên SIS.');
}

function applyOptimizeResult(item){
  if(!item) return;
  const prevSnap = snapshot();
  const prevEntries = S.entries, prevView = S.view, prevIdx = S.idx, prevQuick = S.quick, prevLabel = S.quickLabel;
  item.diffs.forEach(d => {
    if(S.locked.has(d.from.maLop) || optState.fromLocked){
      S.locked.delete(d.from.maLop);
      S.locked.add(d.to.maLop);
      S.burned.delete(d.to.maLop);
    }
  });
  const appliedOpts = item.entry.opts.map(o => {
    const lk = S.locked.has(o.maLop);
    return Object.assign({}, o, {locked:lk, sessions:o.sessions.map(s => Object.assign({}, s, {locked:lk}))});
  });
  const appliedEntry = evaluate(appliedOpts, item.entry.noTimeOpts || []);
  appliedEntry.score = scoreWithWeights(appliedEntry.m, S.weights);

  UI.activeOptPreview = null;
  UI.optPreviewDiffCodes = new Set();
  UI.lastSwappedCode = item.diffs[0] ? item.diffs[0].to.maLop : '';
  S.prevSearch = null; S.quick = false; S.quickLabel = '';
  S.entries = [appliedEntry]; S.view = [appliedEntry]; S.idx = 0; S.complete = true;
  S.exactTotal = '1'; S.exactCounting = false; S.exactCapped = false;

  closeSheet('sheet-optimize');
  if(isMobileViewport()) switchMobileTab('calendar'); else switchTab('planner');
  if(Bus.renderRescueTrays) Bus.renderRescueTrays();
  if(Bus.commit) Bus.commit();
  showCanvasState('results'); renderResults(true);
  toast('Đã áp dụng tối ưu (' + item.diffs.map(d => d.from.maLop + ' → ' + d.to.maLop).join(', ') + ')', {
    action:'Hoàn tác', ms:6000,
    fn:() => {
      restore(prevSnap);
      S.entries = prevEntries; S.view = prevView; S.idx = prevIdx; S.quick = prevQuick; S.quickLabel = prevLabel;
      if(Bus.renderAll) Bus.renderAll();
      if(S.view.length){ showCanvasState('results'); renderResults(false); }
      if(Bus.commit) Bus.commit();
    }
  });
}

TKB.optimize = {
  optState, getLockCoverage, isCurrentLocksSavedAsRegistered, updateSolveCta, updateLockBanner, promptSaveRegisteredOnLock, buildOptsFromCodes, saveRegisteredPlan, openOptimizeSheet, runOptimizeAnalysis, previewOptimizeResult, applyOptimizeResult
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
