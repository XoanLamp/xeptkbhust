/* ==========================================================================
   MAIN APPLICATION ENTRYPOINT (ES MODULE)
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const {
  S, UI, $, Bus, PREFS, KEY,
  hasData, cur, readCfg, getLocalDB, hydrateDBIntoState, serializeDBForTransfer
} = TKB.state;
const {
  DAY_S, DAY_F, ZONES, EARLY_MAX, LATE_AFTER, EVENING_START,
  esc, fmtMin, parseClock, mulberry32, shuffle, isFreshRows
} = TKB.utils;
const {
  IDB, snapshot, restore, loadSavedState, saveState, loadSavedTheme, clearLocalStorage
} = TKB.storage;
const {
  hierarchyCore, makeOptCore, optConflictCore, evaluate, scoreWithWeights, SORTS,
  evalRecoveryCore
} = TKB.solverCore;
const {
  SolverWorker, ExcelWorker, runSolveAsync, runExactCountAsync, runFeasAsync, runWhatIfAsync
} = TKB.workerBridge;
const {
  updateSegThumb, syncAllSegThumbs, toast, closePopovers, hideTooltip,
  openSheet, closeSheet, applyTheme, toggleDrawerOrSidebar, closeDrawer,
  switchTab, switchSbTab, switchMobileTab, showCanvasState, initCapsuleSheen,
  isMobileViewport, syncMobileNavHighlight
} = TKB.motion;
const { initLiquidUI } = TKB.liquidUI;
const {
  renderResults, renderCalendar, renderTotalCountBadge, formatBigVi, goPage
} = TKB.calendar;
const { initDragSwap, isDragging, cleanupDragSwap } = TKB.dragSwap;
const {
  getScheduleRows, updateSisProgress, renderInfoSheetBody, openInfoSheet, openInspector, performLiveSwap, openClusterSheet,
  CfgModal, openConfig, renderConfig, saveConfig,
  openOrModal, updateOrModalPreview, stepOrPick, saveOrGroup, extractSisCodes
} = TKB.modals;
const {
  optState, updateSolveCta, updateLockBanner, promptSaveRegisteredOnLock,
  saveRegisteredPlan, openOptimizeSheet, runOptimizeAnalysis,
  previewOptimizeResult, applyOptimizeResult
} = TKB.optimize;
const {
  SearchState, updateFilterBadge, renderTopStatus, renderCourses, renderRest,
  renderBusy, renderPrefs, renderRescueTrays, syncDisplayControls, syncControls,
  runSearch, hlAc, clearSearch, addCourse, removeCourse, addFromInput,
  savePlan, renderSavedView, renderMiniCalendars, renderStatsView
} = TKB.views;
const { copyText, exportPng, exportIcs, exportJson } = TKB.export;
const { buildDemoDB } = TKB.demoData;

/* ==========================================================================
   SCORING, SORTING, LIVE FEASIBILITY & MAIN SOLVE + EXACT COUNTING
   ========================================================================== */
let activeSolveToken = 0, exactCountToken = 0, feasToken = 0;
let feasTimer = null, wiTimer = null;

function rescore(){
  S.entries.forEach(e => { e.score = scoreWithWeights(e.m, S.weights); });
}

function resort(keep){
  const prev = S.view[S.idx];
  if(S.sortKey === 'random') S.view = shuffle(S.entries.slice(), mulberry32(Date.now() & 0xffffff));
  else S.view = S.entries.slice().sort(SORTS[S.sortKey] || SORTS.smart);
  S.idx = (keep && prev) ? Math.max(0, S.view.indexOf(prev)) : 0;
}

function renderAll(){
  syncControls();
  renderSavedView();
  if(!$('view-stats').hidden) renderStatsView();
}

function commit(){
  saveState();
  scheduleFeas();
}

function setFeas(state, title, desc){
  const bar = $('feasBar');
  if(bar){
    bar.dataset.s = state;
    $('feasTitle').textContent = title;
    $('feasDesc').textContent = desc;
  }
  const ep = $('emptyFeasPill'), et = $('emptyFeasText');
  if(ep && et){
    const ready = hasData() && (S.selected.length > 0 || S.orGroups.length > 0 || S.locked.size > 0);
    ep.hidden = !ready;
    if(ready){
      ep.dataset.s = state;
      et.textContent = title + ' · ' + desc;
    }
  }
}

function scheduleFeas(){
  clearTimeout(feasTimer);
  const tok = ++feasToken;
  if(!hasData()){ setFeas('idle', 'Sẵn sàng', 'Nạp dữ liệu để bắt đầu'); return; }
  if(!S.selected.length && !S.orGroups.length && !S.locked.size){ setFeas('idle', 'Sẵn sàng', 'Thêm học phần để xếp'); return; }
  setFeas('idle', 'Đang kiểm tra…', 'Phân tích xung đột');
  feasTimer = setTimeout(async () => {
    const cfg = readCfg();
    const res = await runFeasAsync(cfg);
    if(tok !== feasToken) return;
    if(!res.ok){
      const p = res.prep || {};
      if(p.kind === 'lockclash') setFeas('bad', 'Trùng lớp khóa', p.a.maLop + ' ↔ ' + p.b.maLop);
      else if(p.kind === 'empty') setFeas('bad', 'Thiếu lớp khả dụng', p.bad[0].hp + ' không còn lớp');
      else if(p.kind === 'nosol') setFeas('bad', 'Trùng lịch', p.pairs && p.pairs.length ? p.pairs[0][0] + ' ↔ ' + p.pairs[0][1] : 'Nhấn Xếp để xem gợi ý');
      else setFeas('bad', 'Xung đột', 'Nhấn Xếp lịch để xem gợi ý sửa');
    } else {
      const dispTotal = formatBigVi(res.total != null ? res.total : res.count);
      setFeas('ok', 'Khả thi', (res.trunc ? '> ' : '') + dispTotal + ' lịch hợp lệ');
    }
  }, 150);
}

function scheduleWhatIf(cfg){
  clearTimeout(wiTimer);
  $('whatIfBtn').hidden = true;
  const tok = activeSolveToken;
  wiTimer = setTimeout(async () => {
    const items = await runWhatIfAsync(cfg);
    if(tok !== activeSolveToken || !items.length) return;
    UI.relaxItems.w = items;
    $('whatIfList').innerHTML = items.map((it, idx) =>
      '<div class="fix-row"><div><strong>' + esc(it.cand.label) + '</strong><small>+' + it.gain + (it.capped ? '+' : '') + ' phương án mới</small></div>' +
      '<button class="btn btn-tinted btn-xs" data-act="applyRelax" data-src="w" data-i="' + idx + '">Áp dụng</button></div>'
    ).join('');
    $('whatIfBtn').hidden = false;
  }, 120);
}

function applyPatchWithUndo(cand){
  const prevSnap = snapshot();
  const p = cand.patch;
  if('skipFresh' in p) S.opts.skipFresh = p.skipFresh;
  if('onlyOpenReg' in p) S.opts.onlyOpenReg = p.onlyOpenReg;
  if('noEarly' in p) S.opts.noEarly = p.noEarly;
  if('noLate' in p) S.opts.noLate = p.noLate;
  if('alt' in p) S.opts.alt = p.alt;
  if('strictProg' in p) S.opts.strictProg = p.strictProg;
  if('skipCancelled' in p) S.opts.skipCancelled = p.skipCancelled;
  if('gapDiffZone' in p) S.opts.gapDiffZone = p.gapDiffZone;
  if('minGap' in p) S.minGap = p.minGap;
  if('rest' in p) S.rest = new Set(p.rest);
  if('busy' in p) S.busy = p.busy.slice();
  if('burned' in p) S.burned = new Set(p.burned);
  if('pinned' in p) S.pinned = Object.assign({}, p.pinned);
  if('locked' in p) S.locked = new Set(p.locked);
  if('selected' in p) S.selected = p.selected.slice();
  if('orGroups' in p) S.orGroups = p.orGroups.map(g => Object.assign({}, g, {courses:(g.courses || []).slice(), pick:Math.max(1, parseInt(g.pick, 10) || 1)}));
  if('includeTN' in p) S.includeTN = Object.assign({}, p.includeTN);
  if('reserveTN' in p) S.reserveTN = Object.assign({}, p.reserveTN);

  syncControls(); commit(); solve();
  toast('Đã áp dụng: ' + cand.label, {
    action:'Hoàn tác', ms:5400,
    fn:() => { restore(prevSnap, SORTS); renderAll(); commit(); solve(); }
  });
}

function showDiag(prep, cfg, precomputedItems){
  const list = [];
  if(prep.kind === 'unknown'){
    list.push('Không tìm thấy mã lớp đang khóa trong file Excel: <strong>' + esc(prep.unknown.join(', ')) + '</strong>.');
  } else if(prep.kind === 'dup'){
    list.push('Đang khóa hai lớp của cùng một học phần (' + esc(prep.hp) + '): <strong>' + esc(prep.a) + '</strong> và <strong>' + esc(prep.b) + '</strong>.');
  } else if(prep.kind === 'lockclash'){
    list.push('Hai lớp đang khóa bị <strong>trùng giờ trực tiếp</strong>: <strong>' + esc(prep.a.maLop) + '</strong> (' + esc(prep.a.hp) + ') và <strong>' + esc(prep.b.maLop) + '</strong> (' + esc(prep.b.hp) + ').');
  } else if(prep.kind === 'empty'){
    prep.bad.forEach(b => list.push('<strong>' + esc(b.hp) + (b.name !== b.hp ? ' — ' + esc(b.name) : '') + '</strong>: ' + b.parts.map(esc).join('; ') + '.'));
  } else if(prep.kind === 'nosol'){
    const pairs = prep.pairs || [];
    if(pairs.length) pairs.slice(0, 6).forEach(p => list.push('Cặp môn <strong>' + esc(p[0]) + '</strong> và <strong>' + esc(p[1]) + '</strong> trùng giờ ở mọi lớp còn lại.'));
    else list.push('Không có cặp môn đơn lẻ nào trùng tuyệt đối, nhưng tổ hợp từ 3 môn trở lên không còn khung giờ chung.');
  }
  $('diagList').innerHTML = list.map(x => '<li>' + x + '</li>').join('');

  let items = Array.isArray(precomputedItems) ? precomputedItems.slice() : evalRecoveryCore(cfg, getLocalDB(), 0, false, true);
  if(prep.kind === 'unknown'){
    const cleaned = cfg.locked.filter(c => !!S.classes[c]);
    items.unshift({cand:{cat:'lock', label:'Xóa các mã khóa không tồn tại (' + prep.unknown.join(', ') + ')', patch:{locked:cleaned}}, n:0, capped:false, gain:1, unknownFix:true});
  }
  UI.relaxItems.d = items;

  const groups = [
    {key:'lock', title:'Gỡ khóa lớp, ghim lọc & lớp hết chỗ'},
    {key:'settings', title:'Điều chỉnh cài đặt & lịch nghỉ'},
    {key:'course', title:'Tạm xóa / giảm 1 học phần gây xung đột'}
  ];
  let html = '';
  groups.forEach(g => {
    const subset = items.map((it, idx) => ({it, idx})).filter(x => x.it.cand.cat === g.key).slice(0, 8);
    if(!subset.length) return;
    html += '<div><div class="diag-cat-title">' + g.title + '</div><div class="ios-group">' +
      subset.map(({it, idx}) =>
        '<div class="fix-row"><div><strong>' + esc(it.cand.label) + '</strong><small>' +
        (it.unknownFix ? 'Dọn mã khóa lỗi và xếp lại ngay' : 'Sẽ xếp được ' + it.n.toLocaleString('vi-VN') + (it.capped ? '+' : '') + ' phương án hợp lệ') +
        '</small></div><button class="btn ' + (g.key === 'course' ? 'btn-danger' : 'btn-tinted') + ' btn-xs" data-act="applyRelax" data-src="d" data-i="' + idx + '">Áp dụng</button></div>'
      ).join('') +
    '</div></div>';
  });
  if(!html){
    html = '<div class="ios-group padded" style="font-size:14px;color:var(--text-2)">Không tìm thấy phương án nới đơn lẻ phù hợp — hãy thử kiểm tra lại danh sách môn học.</div>';
  }
  $('diagGroupsContainer').innerHTML = html;
  showCanvasState('diag');
  if(isMobileViewport()) switchMobileTab('calendar');
}

async function solve(){
  if(!hasData()){ toast('Hãy nạp file Excel hoặc dùng dữ liệu mẫu trước.', {type:'warn'}); return; }
  if(!S.selected.length && !S.orGroups.length && !S.locked.size){
    toast('Bạn chưa chọn học phần nào.', {type:'warn'});
    if(isMobileViewport()) switchMobileTab('courses'); else switchSbTab('courses');
    return;
  }
  const token = ++activeSolveToken;
  const cTok = ++exactCountToken;
  const btn = $('solveBtn');
  btn.classList.add('loading'); btn.disabled = true;
  const t0 = performance.now();
  const cfg = readCfg();
  const max = parseInt(S.opts.maxResults, 10) || 1000;

  S.quick = false; S.quickLabel = ''; S.prevSearch = null;
  S.exactTotal = null; S.exactCounting = false; S.exactCapped = false;
  UI.activeOptPreview = null; UI.optPreviewDiffCodes = new Set();
  closeDrawer();
  if(isMobileViewport()) switchMobileTab('calendar'); else switchTab('planner');

  const result = await runSolveAsync(cfg, max, max > 5000 ? 5200 : (max > 1500 ? 3400 : 2600));
  if(token !== activeSolveToken) return;
  btn.classList.remove('loading'); btn.disabled = false;

  if(!result.ok){
    showDiag(result.prep, cfg, result.recovery);
    return;
  }

  const fixed = result.fixed;
  const noTimeOpts = result.noTimeOpts || [];
  S.entries = result.list.map(sol => evaluate(fixed.concat(sol), noTimeOpts));
  S.complete = result.complete;
  rescore(); resort(false);

  if(S.complete){
    S.exactTotal = String(S.entries.length);
    S.exactCounting = false;
    S.exactCapped = false;
  } else {
    S.exactCounting = true;
  }

  showCanvasState('results');
  renderResults(true);
  if(S.complete){
    toast('Đã xếp ' + S.entries.length.toLocaleString('vi-VN') + ' phương án', {ms:1900});
  } else {
    toast('Đã nạp top ' + S.entries.length.toLocaleString('vi-VN') + ' phương án', {ms:1900});
    // Run exact BigInt Connected-Component + Bitmask counter in background Worker and pulse pill silently (no giant double-toast!)
    runExactCountAsync(cfg, 2800).then(cnt => {
      if(cTok !== exactCountToken || S.quick) return;
      S.exactCounting = false;
      S.exactTotal = cnt.total;
      S.exactCapped = !!cnt.capped;
      renderTotalCountBadge();
      const pill = $('totalFoundNote');
      if(pill){ pill.classList.remove('pop'); void pill.offsetWidth; pill.classList.add('pop'); }
    }).catch(() => {
      if(cTok !== exactCountToken) return;
      S.exactCounting = false;
      renderTotalCountBadge();
    });
  }
  scheduleWhatIf(cfg);
}

/* ==========================================================================
   FILE LOADING (DEDICATED EXCEL WORKER + PROGRESS + DEMO + AUTO-LOAD)
   ========================================================================== */
function setLoadProgress(show, pct = 0, label = ''){
  const box = $('loadProgBox');
  if(box){
    box.hidden = !show;
    if(show){
      $('loadProgLabel').textContent = label;
      $('loadProgFill').style.width = pct + '%';
    }
  }
  const gbar = $('globalLoadBar');
  if(gbar){
    gbar.hidden = !show;
    if(show){
      $('globalLoadLabel').textContent = label;
      $('globalLoadPct').textContent = Math.round(pct) + '%';
      $('globalLoadFill').style.width = pct + '%';
    }
  }
  const sbox = $('excelSheetProg');
  if(sbox){
    sbox.hidden = !show;
    if(show){
      $('excelSheetProgLabel').textContent = label;
      $('excelSheetProgFill').style.width = pct + '%';
    }
  }
}

async function applyLoadedDB(db){
  hydrateDBIntoState(db);
  S.entries = []; S.view = []; S.prevSearch = null;
  S.exactTotal = null; S.exactCounting = false; S.exactCapped = false;
  IDB.save(serializeDBForTransfer());
  SolverWorker.syncDB();
  closeSheet('sheet-excel');
  renderAll();
  showCanvasState('empty');
  toast('Đã nạp ' + Object.keys(S.courses).length.toLocaleString('vi-VN') + ' học phần · ' + Object.keys(S.classes).length.toLocaleString('vi-VN') + ' mã lớp (đã lưu cache)');
  commit();
}

async function loadFile(file){
  try{
    setLoadProgress(true, 10, 'Đang đọc tệp ' + file.name + '…');
    const buf = await file.arrayBuffer();
    const db = await ExcelWorker.parse(buf, file.name, (pct, lbl) => setLoadProgress(true, pct, lbl));
    setLoadProgress(true, 100, 'Hoàn tất!');
    await applyLoadedDB(db);
    setTimeout(() => setLoadProgress(false), 300);
  }catch(err){
    setLoadProgress(false);
    toast('Lỗi đọc tệp: ' + (err && err.message ? err.message : String(err)), {type:'err', ms:5000});
  }
}

async function startDemo(){
  const db = buildDemoDB();
  await applyLoadedDB(db);
  const starter = ['IT3011','IT3080','IT3090','SSH1141','PE1024','IT3100','IT3150'];
  if(S.selected.filter(h => S.courses[h]).length < 3){
    S.selected = starter.filter(h => S.courses[h]);
    S.pinned = {};
    S.includeTN = {IT3080:true};
  }
  renderAll(); commit(); solve();
}

function lockFromInput(){
  const {codes} = extractSisCodes($('rescueInput').value);
  if(!codes.length){ toast('Hãy nhập hoặc dán ít nhất 1 mã lớp.', {type:'warn'}); return; }
  if(!hasData()){ toast('Hãy nạp file Excel trước.', {type:'warn'}); return; }
  const miss = codes.filter(c => !S.classes[c]);
  if(miss.length){ toast('Không tìm thấy mã lớp: ' + miss.join(', '), {type:'err'}); return; }
  codes.forEach(c => { S.locked.add(c); S.burned.delete(c); });
  UI.lockBannerDismissed = false;
  $('rescueInput').value = '';
  renderRescueTrays(); commit(); closeSheet('sheet-rescue'); solve();
  promptSaveRegisteredOnLock();
}

function quickView(codes, label){
  if(!codes){ codes = extractSisCodes($('rescueInput').value).codes; }
  if(!codes.length){ toast('Hãy nhập mã lớp cần xem.', {type:'warn'}); return; }
  if(!hasData()){ toast('Hãy nạp file Excel trước.', {type:'warn'}); return; }
  const miss = codes.filter(c => !S.classes[c]);
  if(miss.length){ toast('Không tìm thấy mã lớp: ' + miss.join(', '), {type:'err'}); return; }

  if(!S.quick && S.entries.length > 0){
    S.prevSearch = {entries:S.entries, view:S.view, idx:S.idx, complete:S.complete, exactTotal:S.exactTotal, exactCapped:S.exactCapped};
  }
  UI.activeOptPreview = null;
  UI.optPreviewDiffCodes = new Set();

  const childParents = new Set();
  codes.forEach(code => {
    const rows = S.classes[code];
    if(rows && rows[0].kem && rows[0].kem !== code && codes.includes(rows[0].kem)) childParents.add(rows[0].kem);
  });
  const normCodes = codes.filter(c => !childParents.has(c));

  const uidObj = {n:0}, opts = [], noTimeOpts = [], seen = new Set();
  normCodes.forEach(code => {
    if(seen.has(code)) return; seen.add(code);
    const rows = S.classes[code], k = rows[0].kem, pr = (k && k !== code && S.classes[k]) ? S.classes[k] : [];
    if(pr.length) seen.add(k);
    const comb = rows.concat(pr), course = S.courses[rows[0].hp];
    const opt = makeOptCore({
      maLop:code, parent:pr.length ? k : null, loai:rows[0].loai, ghiChu:rows[0].ghiChu, chuY:rows[0].chuY || '',
      maQL:rows[0].maQL, teachingType:rows[0].teachingType || '', dotMo:rows[0].dotMo || '',
      notOpenReg:comb.some(r => !!r.notOpenReg), regClosed:comb.some(r => !!r.regClosed),
      rows, parentRows:pr, comb, fresh:isFreshRows(comb, UI.freshRe),
      isTN:String(rows[0].loai || '').toUpperCase() === 'TN', sldk:rows[0].sldk, slmax:rows[0].slmax
    }, course, S.locked.has(code), uidObj);
    if(opt.sessions.length) opts.push(opt); else noTimeOpts.push(opt);
  });

  const e = evaluate(opts, noTimeOpts);
  e.score = scoreWithWeights(e.m, S.weights);
  S.quick = true; S.quickLabel = label || 'Xem nhanh mã lớp';
  S.entries = [e]; S.view = [e]; S.idx = 0; S.complete = true;
  closeSheet('sheet-rescue');
  if(isMobileViewport()) switchMobileTab('calendar'); else switchTab('planner');
  showCanvasState('results'); renderResults(true);
  toast('Đang xem ' + S.quickLabel);
}

function backToPrevSearch(){
  UI.activeOptPreview = null;
  UI.optPreviewDiffCodes = new Set();
  if(!S.prevSearch) return;
  S.entries = S.prevSearch.entries;
  S.view = S.prevSearch.view;
  S.idx = S.prevSearch.idx;
  S.complete = S.prevSearch.complete;
  S.exactTotal = S.prevSearch.exactTotal;
  S.exactCapped = S.prevSearch.exactCapped;
  S.prevSearch = null;
  S.quick = false; S.quickLabel = '';
  renderResults(true);
  toast('Đã quay lại danh sách ' + S.view.length.toLocaleString('vi-VN') + ' kết quả');
}

/* Register shared cross-module Bus callbacks */
Object.assign(Bus, {
  commit, solve, renderAll, renderCourses, renderCalendar, renderSavedView,
  renderStatsView, renderTopStatus, renderRescueTrays, updateLockBanner, isDragging
});

/* ==========================================================================
   EVENT DELEGATION & ACTIONS
   ========================================================================== */
const ACTIONS = {
  pickFile:() => $('fileInput').click(),
  focusSearch:() => {
    if(isMobileViewport()) switchMobileTab('courses');
    else { switchTab('planner'); switchSbTab('courses'); }
    const inp = $('qInput');
    if(inp){ inp.focus(); inp.select(); }
  },
  openExcelSheet:() => { renderTopStatus(); openSheet('sheet-excel'); },
  startDemo:() => startDemo(),
  startDemoFromSheet:() => { closeSheet('sheet-excel'); startDemo(); },
  tab:el => switchTab(el.dataset.tab),
  sbTab:el => switchSbTab(el.dataset.sbtab),
  mobileTab:el => switchMobileTab(el.dataset.mtab),
  toggleSidebar:() => toggleDrawerOrSidebar(),
  closeDrawer:() => closeDrawer(),
  toggleTheme:() => applyTheme(document.documentElement.getAttribute('data-theme') === 'dark' ? 'light' : 'dark', true),
  openSheet:el => openSheet(el.dataset.sheet),
  closeSheet:el => closeSheet(el.closest('.sheet').id),
  togglePop:el => {
    const p = $(el.dataset.pop), isOpen = p.classList.contains('open');
    closePopovers();
    if(!isOpen){
      p.classList.add('open');
      p.querySelectorAll('.seg').forEach(seg => updateSegThumb(seg, true));
    }
  },
  prog:el => { S.program = el.dataset.prog; syncControls(); runSearch($('qInput').value); commit(); },
  clearSearch:() => { clearSearch(); $('qInput').focus(); },
  addCourse:el => { addCourse(el.dataset.code); if(!$('view-stats').hidden) renderStatsView(); },
  addFromInput:() => addFromInput(),
  removeCourse:el => removeCourse(el.dataset.code),
  toggleTN:el => {
    const hp = el.dataset.code;
    const wasRes = !!(S.reserveTN && S.reserveTN[hp]);
    if(wasRes){
      delete S.reserveTN[hp];
      S.includeTN[hp] = true;
    } else {
      S.includeTN[hp] = !S.includeTN[hp];
    }
    renderCourses(); commit();
    toast((S.includeTN[hp] ? 'Đã bật Kèm TN/TH cho ' : 'Đã tắt Kèm TN/TH cho ') + hp);
  },
  toggleReserveTN:el => {
    const hp = el.dataset.code;
    const next = !(S.reserveTN && S.reserveTN[hp]);
    if(next){ S.reserveTN[hp] = true; S.includeTN[hp] = true; }
    else { delete S.reserveTN[hp]; }
    renderCourses(); commit();
    toast(next ? (hp + ': dùng mã lớp Bảo lưu TN (không chiếm lịch)') : (hp + ': chuyển lại xếp kíp TN thật'));
  },
  toggleTNInConfig:() => {
    if(!CfgModal.course) return;
    const hp = CfgModal.course.hp;
    if(S.reserveTN && S.reserveTN[hp]){ delete S.reserveTN[hp]; S.includeTN[hp] = true; }
    else { S.includeTN[hp] = !S.includeTN[hp]; }
    renderConfig(); renderCourses(); commit();
  },
  toggleReserveTNInConfig:() => {
    if(!CfgModal.course) return;
    const hp = CfgModal.course.hp;
    const next = !(S.reserveTN && S.reserveTN[hp]);
    if(next){ S.reserveTN[hp] = true; S.includeTN[hp] = true; }
    else { delete S.reserveTN[hp]; }
    renderConfig(); renderCourses(); commit();
  },
  clearCourses:() => {
    const bk = snapshot();
    S.selected = []; S.orGroups = []; S.pinned = {}; S.includeTN = {}; S.reserveTN = {};
    renderCourses(); commit();
    toast('Đã xóa tất cả học phần.', {action:'Hoàn tác', fn:() => { restore(bk, SORTS); renderAll(); commit(); }});
  },
  openOrSheet:() => openOrModal(null),
  editOrGroup:el => openOrModal(el.dataset.id),
  orPickStep:el => stepOrPick(+el.dataset.dir),
  appendOrCode:el => {
    const curVal = $('orCodesInp').value.trim();
    const list = curVal ? curVal.split(/[,;\s]+/).filter(Boolean) : [];
    if(!list.includes(el.dataset.code)) list.push(el.dataset.code);
    $('orCodesInp').value = list.join(', ');
    updateOrModalPreview();
  },
  saveOrGroup:() => saveOrGroup(),
  delOrGroup:el => {
    const bk = S.orGroups.map(g => Object.assign({}, g, {courses:g.courses.slice()}));
    S.orGroups = S.orGroups.filter(g => g.id !== el.dataset.id);
    renderCourses(); commit();
    toast('Đã xóa nhóm tự chọn.', {action:'Hoàn tác', fn:() => { S.orGroups = bk; renderCourses(); commit(); }});
  },
  restToggle:el => { const k = el.dataset.key; if(S.rest.has(k)) S.rest.delete(k); else S.rest.add(k); renderRest(); commit(); },
  calToggleRest:el => {
    const k = el.dataset.key;
    if(S.rest.has(k)) S.rest.delete(k); else S.rest.add(k);
    renderRest(); commit();
    if(!$('state-results').hidden && !S.quick) solve(); else renderCalendar(false);
  },
  restPreset:el => {
    const p = el.dataset.p;
    if(p === 'clear') S.rest.clear();
    else if(p === 'weekend') ['7-S','7-C','7-T','8-S','8-C','8-T'].forEach(k => S.rest.add(k));
    else for(let d = 2; d <= 8; d++) S.rest.add(d + (p === 'am' ? '-S' : p === 'pm' ? '-C' : '-T'));
    renderRest(); commit();
  },
  addBusy:() => {
    const thu = +$('busyDay').value, s = parseClock($('busyStart').value), e = parseClock($('busyEnd').value);
    if(s == null || e == null || e <= s){ toast('Giờ kết thúc phải lớn hơn giờ bắt đầu.', {type:'warn'}); return; }
    S.busy.push({id:'b' + Date.now(), thu, start:s, end:e, label:$('busyLabel').value.trim()});
    $('busyLabel').value = ''; renderBusy(); commit();
  },
  delBusy:el => { S.busy = S.busy.filter(b => b.id !== el.dataset.id); renderBusy(); commit(); },
  gap:el => { S.minGap = +el.dataset.gap; syncControls(); commit(); },
  toggleSliders:() => { const b = $('sliderBox'); b.hidden = !b.hidden; $('toggleSlidersBtn').textContent = b.hidden ? 'Tinh chỉnh' : 'Ẩn'; },
  pref:el => {
    const p = el.dataset.p; S.pref = p;
    if(PREFS[p]) S.weights = Object.assign({}, PREFS[p]);
    renderPrefs();
    if(S.entries.length){ rescore(); resort(true); renderResults(true); }
    renderSavedView(); commit();
  },
  solve:() => solve(),
  first:() => goPage(0),
  prev:() => goPage(S.idx - 1),
  next:() => goPage(S.idx + 1),
  jumpPrompt:() => {
    if(S.view.length <= 1) return;
    const inp = $('pageJumpInp');
    $('pageBtn').hidden = true;
    inp.hidden = false; inp.max = S.view.length; inp.value = S.idx + 1;
    inp.focus(); inp.select();
  },
  weekStep:el => {
    const sel = $('weekSelect'), dir = +el.dataset.dir;
    const nextIdx = Math.max(0, Math.min(sel.options.length - 1, sel.selectedIndex + dir));
    if(nextIdx !== sel.selectedIndex){ UI.calGlideDir = dir; sel.selectedIndex = nextIdx; renderCalendar(true); }
  },
  mobileDay:el => { S.mobileDay = +el.dataset.d; renderCalendar(false); },
  setCalMode:el => {
    const m = el.dataset.mode;
    const mode = (m === 'week' || m === '3day') ? m : 'day';
    if(S.calViewMode === mode) return;
    S.calViewMode = mode;
    renderCalendar(false);
    if(mode === '3day' && $('calViewport')) $('calViewport').scrollLeft = 0;
    commit();
  },
  toggleCalViewMode:() => {
    S.calViewMode = (S.calViewMode === 'week') ? '3day' : (S.calViewMode === '3day' ? 'day' : 'week');
    renderCalendar(false); commit();
  },
  toggleAlertRibbon:el => { el.classList.toggle('expanded'); },
  backToPrevSearch:() => backToPrevSearch(),
  colorMode:el => { S.disp.colorMode = el.dataset.cm; syncDisplayControls(); renderCalendar(false); commit(); },
  openInfo:() => openInfoSheet(),
  sisSort:el => {
    UI.sisSortMode = (el.dataset.mode === 'course') ? 'course' : 'priority';
    renderInfoSheetBody();
  },
  copyHot:() => {
    const hot = getScheduleRows('priority').filter(r => r.sisBucket === 1 && r.primary);
    if(!hot.length){ toast('Không có lớp ưu tiên săn gấp nào.', {type:'warn'}); return; }
    copyText(hot.map(r => r.code).join(', '), 'Đã chép ' + hot.length + ' mã săn gấp (TN, Thể chất, Triết & sắp hết slot).');
  },
  openConfig:el => openConfig(el.dataset.code),
  cfgPreset:el => { CfgModal.preset = el.dataset.p; document.querySelectorAll('#cfgPresetSeg button').forEach(b => b.classList.toggle('on', b === el)); updateSegThumb($('cfgPresetSeg')); renderConfig(); },
  cfgDay:el => {
    const d = +el.dataset.d;
    if(CfgModal.days.has(d)) CfgModal.days.delete(d); else CfgModal.days.add(d);
    el.classList.toggle('on', CfgModal.days.has(d));
    renderConfig();
  },
  cfgGroup:el => {
    const h = hierarchyCore(CfgModal.course, readCfg(), getLocalDB()), g = h.groups[el.dataset.code]; if(!g) return;
    g.list.forEach(o => { if(el.dataset.v === '1') CfgModal.draftMain.add(o.maLop); else CfgModal.draftMain.delete(o.maLop); });
    renderConfig();
  },
  cfgOnly:el => {
    if(el.dataset.tn === '1') CfgModal.draftTN = new Set([el.dataset.code]);
    else CfgModal.draftMain = new Set([el.dataset.code]);
    saveConfig();
  },
  cfgVis:el => {
    document.querySelectorAll('#cfgList input[data-cfg]').forEach(i => {
      const target = i.dataset.tn === '1' ? CfgModal.draftTN : CfgModal.draftMain;
      if(el.dataset.v === '1') target.add(i.dataset.cfg); else target.delete(i.dataset.cfg);
    });
    renderConfig();
  },
  cfgReset:() => { CfgModal.draftMain = new Set(CfgModal.allMain); CfgModal.draftTN = new Set(CfgModal.allTN); renderConfig(); },
  cfgSave:() => saveConfig(),
  liveSwap:el => performLiveSwap(+el.dataset.idx),
  savePlan:() => savePlan(),
  viewPlan:el => { const p = S.saved.find(x => x.id === el.dataset.id); if(p) quickView(p.codes, p.name); },
  delPlan:el => {
    const bk = S.saved.slice();
    S.saved = S.saved.filter(p => p.id !== el.dataset.id);
    renderTopStatus(); renderSavedView(); updateSolveCta(); updateLockBanner(); commit();
    toast('Đã xóa phương án.', {action:'Hoàn tác', fn:() => { S.saved = bk; renderTopStatus(); renderSavedView(); updateSolveCta(); updateLockBanner(); commit(); }});
  },
  openOptimize:() => openOptimizeSheet(),
  optMaxSwaps:el => {
    optState.maxSwaps = +el.dataset.v;
    document.querySelectorAll('#optDiffSeg button').forEach(b => b.classList.toggle('on', b === el));
    updateSegThumb($('optDiffSeg'));
    runOptimizeAnalysis();
  },
  optGoal:el => {
    optState.goal = el.dataset.g;
    document.querySelectorAll('#optGoalSeg button').forEach(b => b.classList.toggle('on', b === el));
    updateSegThumb($('optGoalSeg'));
    runOptimizeAnalysis();
  },
  optPreview:el => previewOptimizeResult(+el.dataset.i),
  optApply:el => applyOptimizeResult(optState.results[+el.dataset.i]),
  applyActiveOptPreview:() => applyOptimizeResult(UI.activeOptPreview),
  saveRegisteredPlan:() => saveRegisteredPlan(),
  dismissLockBanner:() => { UI.lockBannerDismissed = true; updateLockBanner(); },
  unlockAndResolve:() => {
    const prev = Array.from(S.locked);
    S.locked.clear();
    renderRescueTrays(); commit(); solve();
    toast('Đã mở khóa ' + prev.length + ' lớp và xếp mới.', {
      action:'Hoàn tác', ms:5400,
      fn:() => { S.locked = new Set(prev); renderRescueTrays(); commit(); solve(); }
    });
  },
  lockAllCurrent:() => {
    const e = cur();
    if(!e){ toast('Chưa có lịch nào đang hiển thị để khóa.', {type:'warn'}); return; }
    (e.allOpts || e.opts).forEach(o => { S.locked.add(o.maLop); S.burned.delete(o.maLop); });
    UI.lockBannerDismissed = false;
    closeSheet('sheet-rescue'); renderRescueTrays(); commit(); solve();
    promptSaveRegisteredOnLock();
  },
  copy:el => copyText(el.dataset.text, el.dataset.msg),
  copyPrimary:() => {
    closePopovers();
    const rows = getScheduleRows().filter(r => r.primary);
    if(!rows.length) return;
    const isPrio = (UI.sisSortMode || 'priority') === 'priority';
    const hasOrd = rows.some(r => r.sisOrder === 1);
    const note = isPrio
      ? (hasOrd ? 'Đã chép mã SIS (ưu tiên săn slot · TN trước LT+BT).' : 'Đã chép mã SIS theo thứ tự ưu tiên săn slot.')
      : (hasOrd ? 'Đã chép mã SIS (đúng thứ tự TN trước LT+BT).' : 'Đã chép mã lớp cần nhập SIS.');
    copyText(rows.map(r => r.code).join(', '), note);
  },
  copyAll:() => {
    closePopovers();
    const rows = getScheduleRows();
    const isPrio = (UI.sisSortMode || 'priority') === 'priority';
    const hasOrd = rows.some(r => r.sisOrder === 1);
    const note = isPrio
      ? ('Đã chép ' + rows.length + ' mã theo thứ tự ưu tiên săn slot' + (hasOrd ? ' (TN trước LT+BT).' : '.'))
      : (hasOrd ? ('Đã chép ' + rows.length + ' mã (đúng thứ tự TN trước LT+BT).') : ('Đã chép toàn bộ ' + rows.length + ' mã lớp.'));
    copyText(rows.map(r => r.code).join(', '), note);
  },
  copySelectedHPs:() => {
    if(!S.selected.length){ toast('Bạn chưa chọn học phần nào.', {type:'warn'}); return; }
    copyText(S.selected.join(', '), 'Đã chép mã môn: ' + S.selected.join(', '));
  },
  exportPng:() => { closePopovers(); exportPng(); },
  exportIcs:() => { closePopovers(); exportIcs(); },
  lockInput:() => lockFromInput(),
  quickView:() => quickView(),
  unlock:el => { S.locked.delete(el.dataset.code); renderRescueTrays(); commit(); if(!$('state-results').hidden && !S.quick) solve(); },
  clearLocks:() => { S.locked.clear(); renderRescueTrays(); commit(); toast('Đã mở khóa tất cả lớp.'); if(!$('state-results').hidden && !S.quick) solve(); },
  unburn:el => { S.burned.delete(el.dataset.code); renderRescueTrays(); commit(); toast('Đã khôi phục lớp ' + el.dataset.code); if(!$('state-results').hidden && !S.quick) solve(); },
  clearBurns:() => { S.burned.clear(); renderRescueTrays(); commit(); toast('Đã khôi phục tất cả lớp hết chỗ.'); if(!$('state-results').hidden && !S.quick) solve(); },
  inspLock:el => {
    const c = el.dataset.code;
    const adding = !S.locked.has(c);
    if(!adding){ S.locked.delete(c); toast('Đã mở khóa lớp ' + c); }
    else { S.locked.add(c); S.burned.delete(c); UI.lockBannerDismissed = false; }
    closeSheet('sheet-inspect'); renderRescueTrays(); commit(); solve();
    if(adding) promptSaveRegisteredOnLock();
  },
  inspBurn:el => {
    const c = el.dataset.code;
    S.burned.add(c); S.locked.delete(c);
    closeSheet('sheet-inspect'); renderRescueTrays(); commit(); solve();
    toast('Đã báo hết chỗ lớp ' + c + ' — tự động xếp lại.', {type:'warn', action:'Hoàn tác', fn:() => { S.burned.delete(c); renderRescueTrays(); commit(); solve(); }});
  },
  applyRelax:el => {
    const it = (UI.relaxItems[el.dataset.src] || [])[+el.dataset.i]; if(!it) return;
    closeSheet('sheet-whatif');
    applyPatchWithUndo(it.cand);
  },
  statsProg:el => {
    S.statsProg = el.dataset.sp; S.statsLimit = 120;
    document.querySelectorAll('#statsProgSeg button').forEach(b => b.classList.toggle('on', b === el));
    updateSegThumb($('statsProgSeg'));
    renderStatsView();
  },
  statsLoadMore:() => { S.statsLimit += 100; renderStatsView(); },
  exportJson:() => exportJson(),
  importJson:() => $('jsonFile').click(),
  resetAll:async () => {
    clearLocalStorage();
    await IDB.clear();
    UI.activeOptPreview = null; UI.optPreviewDiffCodes = new Set(); UI.lockBannerDismissed = false; UI.lastSwappedCode = '';
    Object.assign(S, {
      courses:{}, classes:{}, fileName:'', updatedNote:'', demo:false, hasRegStatusCol:false,
      selected:[], orGroups:[], includeTN:{}, reserveTN:{}, pinned:{}, recent:[], courseHue:{},
      rest:new Set(['8-S','8-C','8-T']), busy:[], minGap:0,
      locked:new Set(), burned:new Set(), weights:Object.assign({}, PREFS.balanced), pref:'balanced',
      disp:{zoom:95, time:true, room:true, code:true, hp:true, type:true, weeks:false, note:false, warnTags:true, colorMode:'course'},
      sortKey:'smart', entries:[], view:[], prevSearch:null, quick:false, saved:[], sisDone:new Set(),
      program:'CT CHUẨN', sidebarCollapsed:false, exactTotal:null, exactCounting:false, exactCapped:false
    });
    S.opts = {alt:true, skipFresh:true, strictProg:true, skipCancelled:true, onlyOpenReg:true, gapDiffZone:true, noEarly:false, noLate:false, maxResults:1000, semWeek:'', semDate:''};
    showCanvasState('empty');
    renderAll(); closeSheet('sheet-settings'); scheduleFeas();
    toast('Đã đặt lại toàn bộ cấu hình và xóa cache IndexedDB.');
  }
};

/* ==========================================================================
   DOM EVENT WIRING, HOVER TOOLTIP, MOBILE SWIPE & KEYBOARD SHORTCUTS
   ========================================================================== */
function initEvents(){
  document.addEventListener('click', e => {
    const actEl = e.target.closest('[data-act]');
    if(actEl){ const fn = ACTIONS[actEl.dataset.act]; if(fn){ fn(actEl, e); return; } }
    const clTile = e.target.closest('[data-cluster]');
    if(clTile){
      if(performance.now() < UI.suppressClickUntil) return;
      const cl = UI.calClusters[+clTile.dataset.cluster];
      if(cl) openClusterSheet(cl);
      return;
    }
    const clEv = e.target.closest('[data-cluster-ev]');
    if(clEv){
      const s = UI.calSessions[+clEv.dataset.clusterEv];
      closeSheet('sheet-cluster');
      if(s) setTimeout(() => openInspector(s), 190);
      return;
    }
    const evTile = e.target.closest('[data-ev]');
    if(evTile){
      if(performance.now() < UI.suppressClickUntil) return;
      const s = UI.calSessions[+evTile.dataset.ev];
      if(s) openInspector(s);
      return;
    }
    if(e.target.classList && e.target.classList.contains('sheet')) closeSheet(e.target.id);
    if(!e.target.closest('#searchWrap')) $('acMenu').hidden = true;
    if(!e.target.closest('.pop-anchor')) closePopovers();
  });

  // Desktop Hover Glass Tooltip (250ms delay)
  $('calBody').addEventListener('pointerover', e => {
    if(e.pointerType !== 'mouse' || isDragging()) return;
    const tile = e.target.closest && e.target.closest('[data-ev]');
    if(!tile) return;
    const s = UI.calSessions[+tile.dataset.ev]; if(!s) return;
    clearTimeout(UI.hoverTimer);
    UI.hoverTimer = setTimeout(() => {
      const tt = $('hoverTooltip');
      const r = tile.getBoundingClientRect();
      tt.innerHTML =
        '<div class="tt-title">' + esc(s.ten) + ' (' + esc(s.loai) + ')</div>' +
        '<div class="tt-row"><strong>Mã SIS:</strong> <span class="mono">' + esc(s.reg) + '</span> · <strong>HP:</strong> ' + esc(s.hp) + '</div>' +
        '<div class="tt-row tnum"><strong>Giờ:</strong> ' + DAY_F[s.thu] + ' ' + fmtMin(s.start) + '–' + fmtMin(s.end) + '</div>' +
        '<div class="tt-row"><strong>Phòng:</strong> ' + esc(s.phong || 'Chưa xếp') + ' · ' + esc(ZONES[s.zone].n) + '</div>' +
        (s.tuan ? '<div class="tt-row"><strong>Tuần:</strong> ' + esc(s.tuan) + '</div>' : '') +
        (s.ghiChu ? '<div class="tt-row"><strong>Ghi chú:</strong> ' + esc(s.ghiChu) + '</div>' : '');
      const left = Math.min(window.innerWidth - 296, Math.max(12, r.right + 10));
      const finalLeft = (r.right + 296 > window.innerWidth) ? Math.max(12, r.left - 290) : left;
      const top = Math.min(window.innerHeight - 170, Math.max(12, r.top));
      tt.style.left = finalLeft + 'px';
      tt.style.top = top + 'px';
      tt.classList.add('show');
    }, 250);
  });
  $('calBody').addEventListener('pointerout', e => {
    if(e.target.closest && e.target.closest('[data-ev]')) hideTooltip();
  });

  // Mobile Day-View horizontal touch swipe (T2 <-> T3 <-> ... <-> T7)
  let swX = 0, swY = 0;
  $('mobileDayList').addEventListener('touchstart', e => {
    if(e.touches.length === 1){ swX = e.touches[0].clientX; swY = e.touches[0].clientY; }
  }, {passive:true});
  $('mobileDayList').addEventListener('touchend', e => {
    if(!e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - swX;
    const dy = e.changedTouches[0].clientY - swY;
    if(Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35){
      const days = UI.calGeo.days || [2,3,4,5,6,7];
      const curI = days.indexOf(S.mobileDay);
      const nextI = Math.max(0, Math.min(days.length - 1, curI + (dx < 0 ? 1 : -1)));
      if(nextI !== curI){ S.mobileDay = days[nextI]; renderCalendar(false); }
    }
  }, {passive:true});

  // Smart Paste Listener on #rescueInput
  $('rescueInput').addEventListener('paste', e => {
    const txt = (e.clipboardData || window.clipboardData)?.getData('text') || '';
    if(txt.length > 20 && hasData()){
      const ex = extractSisCodes(txt);
      if(ex.smart && ex.codes.length){
        e.preventDefault();
        $('rescueInput').value = ex.codes.join(', ');
        toast('Smart Paste: đã trích xuất ' + ex.codes.length + ' mã lớp hợp lệ từ bảng SIS!');
      }
    }
  });

  document.addEventListener('change', e => {
    const t = e.target;
    if(t.dataset && t.dataset.optFreeze){
      const key = t.dataset.optFreeze;
      if(t.checked) optState.frozen.add(key); else optState.frozen.delete(key);
      t.closest('.opt-freeze-chip').classList.toggle('frozen', t.checked);
      runOptimizeAnalysis();
      return;
    }
    if(t.dataset && t.dataset.opt){ S.opts[t.dataset.opt] = t.checked; renderCourses(); updateFilterBadge(); commit(); return; }
    if(t.dataset && t.dataset.disp){ S.disp[t.dataset.disp] = t.checked; renderCalendar(false); commit(); return; }
    if(t.dataset && t.dataset.cfg){
      const target = t.dataset.tn === '1' ? CfgModal.draftTN : CfgModal.draftMain;
      if(t.checked) target.add(t.dataset.cfg); else target.delete(t.dataset.cfg);
      t.closest('.bt-tile').classList.toggle('sel', t.checked);
      $('cfgSumLine').innerHTML = 'Đang chọn <strong>' + CfgModal.draftMain.size + '/' + CfgModal.allMain.length + '</strong> lớp LT/BT' + (CfgModal.allTN.length ? (' · <strong>' + CfgModal.draftTN.size + '/' + CfgModal.allTN.length + '</strong> kíp TN') : '') + '.';
      return;
    }
    if(t.dataset && t.dataset.sis){
      if(t.checked) S.sisDone.add(t.dataset.sis); else S.sisDone.delete(t.dataset.sis);
      t.closest('tr').classList.toggle('done', t.checked);
      updateSisProgress(getScheduleRows()); commit(); return;
    }
    if(t.dataset && t.dataset.plan){
      const p = S.saved.find(x => x.id === t.dataset.plan);
      if(p){ p.name = t.value.trim() || p.name; renderSavedView(); commit(); }
      return;
    }
    if(t.id === 'sortSelect'){ S.sortKey = t.value; resort(false); renderResults(true); commit(); }
    else if(t.id === 'weekSelect'){ renderCalendar(true); }
    else if(t.id === 'statsSort'){ S.statsLimit = 120; renderStatsView(); }
    else if(t.id === 'cfgZoneSel' || t.id === 'cfgTeachSel' || t.id === 'cfgDotSel'){ renderConfig(); }
    else if(t.id === 'cmpLeftSel' || t.id === 'cmpRightSel'){ renderMiniCalendars(); }
    else if(t.id === 'setMax'){
      S.opts.maxResults = parseInt(t.value, 10);
      commit();
      if(!S.quick && S.entries.length > 0 && !$('state-results').hidden && (!S.complete || S.opts.maxResults < S.entries.length)){
        solve();
      } else {
        toast('Đã cập nhật giới hạn nạp: ' + S.opts.maxResults.toLocaleString('vi-VN') + ' phương án (tổng số thật luôn được đếm chuẩn).');
      }
    }
    else if(t.id === 'setWk'){ S.opts.semWeek = t.value; commit(); if(S.view.length) renderCalendar(false); }
    else if(t.id === 'setDate'){ S.opts.semDate = t.value; commit(); if(S.view.length) renderCalendar(false); }
    else if(t.id === 'fileInput' && t.files[0]){ loadFile(t.files[0]); t.value = ''; }
    else if(t.id === 'jsonFile' && t.files[0]){
      const rd = new FileReader();
      rd.onload = ev => {
        try{ restore(JSON.parse(ev.target.result), SORTS); renderAll(); commit(); closeSheet('sheet-settings'); toast('Đã nhập cấu hình JSON.'); }
        catch(err){ toast('File JSON không hợp lệ.', {type:'err'}); }
      };
      rd.readAsText(t.files[0]); t.value = '';
    }
  });

  let statsSearchTimer = null;
  document.addEventListener('input', e => {
    const t = e.target;
    if(t.id === 'qInput') runSearch(t.value);
    else if(t.id === 'orCodesInp' || t.id === 'orPickInp') updateOrModalPreview();
    else if(t.id === 'cfgSearch' || t.id === 'cfgExclude') renderConfig();
    else if(t.id === 'statsSearch'){
      S.statsLimit = 120;
      clearTimeout(statsSearchTimer);
      statsSearchTimer = setTimeout(() => renderStatsView(), 75);
    }
    else if(t.id === 'zoomSlider'){
      S.disp.zoom = +t.value;
      $('zoomVal').textContent = S.disp.zoom + '%';
      if(!UI.zoomRaf){
        UI.zoomRaf = requestAnimationFrame(() => { UI.zoomRaf = null; renderCalendar(false); commit(); });
      }
    } else if(t.dataset && t.dataset.w){
      S.weights[t.dataset.w] = +t.value;
      t.nextElementSibling.textContent = t.value;
      S.pref = 'custom';
      document.querySelectorAll('#prefSeg button').forEach(b => b.classList.remove('on'));
      updateSegThumb($('prefSeg'));
      if(S.entries.length){ rescore(); resort(true); renderResults(false); }
      commit();
    }
  });

  function finishJump(apply){
    const inp = $('pageJumpInp');
    if(inp.hidden) return;
    if(apply){ const val = parseInt(inp.value, 10); if(!isNaN(val)) goPage(val - 1); }
    inp.hidden = true; $('pageBtn').hidden = false;
  }
  $('pageJumpInp').addEventListener('keydown', e => {
    if(e.key === 'Enter'){ e.preventDefault(); finishJump(true); }
    else if(e.key === 'Escape'){ e.preventDefault(); finishJump(false); }
  });
  $('pageJumpInp').addEventListener('blur', () => finishJump(true));

  $('qInput').addEventListener('keydown', e => {
    const open = !$('acMenu').hidden && SearchState.items.length;
    if(e.key === 'ArrowDown' && open){ e.preventDefault(); SearchState.idx = (SearchState.idx + 1) % SearchState.items.length; hlAc(); }
    else if(e.key === 'ArrowUp' && open){ e.preventDefault(); SearchState.idx = (SearchState.idx - 1 + SearchState.items.length) % SearchState.items.length; hlAc(); }
    else if(e.key === 'Enter'){ e.preventDefault(); addFromInput(); }
    else if(e.key === 'Escape'){ $('acMenu').hidden = true; }
  });
  $('qInput').addEventListener('focus', () => { if($('qInput').value.trim()) runSearch($('qInput').value); });
  $('rescueInput').addEventListener('keydown', e => { if(e.key === 'Enter'){ e.preventDefault(); lockFromInput(); } });

  document.addEventListener('keydown', e => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName);
    if((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k'){ e.preventDefault(); if(isMobileViewport()) switchMobileTab('courses'); else { switchTab('planner'); switchSbTab('courses'); } $('qInput').focus(); }
    else if(e.key === '/' && !typing){ e.preventDefault(); if(isMobileViewport()) switchMobileTab('courses'); else { switchTab('planner'); switchSbTab('courses'); } $('qInput').focus(); }
    else if(e.key === 'Escape'){
      if(isDragging()){ cleanupDragSwap(); UI.suppressClickUntil = performance.now() + 200; return; }
      closePopovers(); hideTooltip(); closeDrawer();
      const openSheets = document.querySelectorAll('.sheet.open');
      if(openSheets.length) closeSheet(openSheets[openSheets.length - 1].id);
    } else if(!typing && !document.querySelector('.sheet.open') && !$('state-results').hidden){
      if(e.key === 'ArrowLeft' && S.view.length > 1) goPage(S.idx - 1);
      else if(e.key === 'ArrowRight' && S.view.length > 1) goPage(S.idx + 1);
    }
  });

  let lastMobBp = isMobileViewport(), lastWinW = window.innerWidth;
  window.addEventListener('resize', () => {
    const nowMob = isMobileViewport();
    const wChanged = Math.abs(window.innerWidth - lastWinW) > 12;
    if(nowMob !== lastMobBp || (nowMob && S.calViewMode === '3day' && wChanged)){
      lastMobBp = nowMob;
      lastWinW = window.innerWidth;
      renderTopStatus();
      renderTotalCountBadge();
      if(S.view.length) renderCalendar(false);
    }
    syncAllSegThumbs(true);
  });

  const dropCard = $('dropCard');
  ['dragenter','dragover'].forEach(ev => dropCard.addEventListener(ev, e => { e.preventDefault(); dropCard.classList.add('over'); }));
  ['dragleave','drop'].forEach(ev => dropCard.addEventListener(ev, e => { e.preventDefault(); dropCard.classList.remove('over'); }));
  dropCard.addEventListener('drop', e => { const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if(f) loadFile(f); });
  ['dragover','drop'].forEach(ev => window.addEventListener(ev, e => {
    e.preventDefault();
    if(ev === 'drop' && !e.target.closest('#dropCard')){
      const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0];
      if(f && /\.(xlsx|xls|csv)$/i.test(f.name)) loadFile(f);
    }
  }));
}

/* ==========================================================================
   AUTOMATED INVARIANT SELF-TEST
   ========================================================================== */
window.__selfTest = function(){
  const errs = []; let checked = 0;
  const seen = new Set();
  const cfg = readCfg();
  const inOr = new Set();
  S.orGroups.forEach(g => g.courses.forEach(h => inOr.add(h)));

  S.entries.slice(0, 500).forEach((e, idx) => {
    checked++;
    if(seen.has(e.sig)) errs.push('Duplicate schedule #' + idx);
    seen.add(e.sig);
    for(let i = 0; i < e.opts.length; i++){
      for(let j = i + 1; j < e.opts.length; j++){
        if(optConflictCore(e.opts[i], e.opts[j], cfg.alt, cfg.minGap, cfg.gapDiffZone)){
          errs.push('Conflict #' + idx + ': ' + e.opts[i].maLop + ' vs ' + e.opts[j].maLop);
        }
      }
    }
    const all = e.allOpts || e.opts;
    const keys = all.map(o => o.bucketKey || (o.hp + (o.isTN ? '::TN' : '')));
    if(new Set(keys).size !== keys.length) errs.push('Duplicate course/TN bucket #' + idx);

    if(!S.quick){
      S.selected.filter(h => !inOr.has(h)).forEach(h => {
        if(!S.courses[h]) return;
        if(!all.some(o => o.hp === h && !o.isTN)) errs.push('Missing main course ' + h + ' in #' + idx);
        const hInfo = hierarchyCore(S.courses[h], cfg, getLocalDB());
        const wantRes = !!(S.reserveTN && S.reserveTN[h] && hInfo.hasReserveTN);
        const wantLab = !!(S.includeTN[h] && !wantRes && hInfo.tnList.length > 0);
        if(wantRes && !all.some(o => o.hp === h && o.isReserve)) errs.push('Missing Reserve TN for ' + h + ' in #' + idx);
        if(wantLab && !all.some(o => o.hp === h && o.isTN && !o.isReserve)) errs.push('Missing TN/TH for ' + h + ' in #' + idx);
        if(!wantRes && !wantLab && hInfo.hasSeparateTN && all.some(o => o.hp === h && o.isTN)) errs.push('Unexpected TN/TH for ' + h + ' in #' + idx);
      });
      S.orGroups.forEach(g => {
        const avail = g.courses.filter(c => !!S.courses[c]);
        if(!avail.length) return;
        const reqPick = Math.min(Math.max(1, parseInt(g.pick, 10) || 1), avail.length);
        const hit = all.filter(o => avail.includes(o.hp) && !o.isTN);
        const uniqHit = new Set(hit.map(o => o.hp));
        if(uniqHit.size !== hit.length) errs.push('Elective group ' + g.name + ' picked duplicate course in #' + idx);
        const lockedInGrp = Array.from(S.locked).filter(code => S.classes[code] && avail.includes(S.classes[code][0].hp)).length;
        const exp = Math.max(reqPick, lockedInGrp);
        if(hit.length !== exp) errs.push('Elective group ' + g.name + ' matched ' + hit.length + ' (expected ' + exp + ') in #' + idx);
      });
      e.sessions.forEach(s => {
        if(s.start < 720 && S.rest.has(s.thu + '-S')) errs.push('Violated AM rest #' + idx);
        if(s.start < EVENING_START && s.end > 720 && S.rest.has(s.thu + '-C')) errs.push('Violated PM rest #' + idx);
        if(s.end > EVENING_START && S.rest.has(s.thu + '-T')) errs.push('Violated EV rest #' + idx);
        if(S.opts.noEarly && s.start <= EARLY_MAX) errs.push('Violated noEarly #' + idx);
        if(S.opts.noLate && s.end > LATE_AFTER) errs.push('Violated noLate #' + idx);
        if(S.opts.skipFresh && s.fresh) errs.push('Violated skipFresh #' + idx);
        S.busy.forEach(b => { if(b.thu === s.thu && s.start < b.end && b.start < s.end) errs.push('Violated busy block #' + idx); });
      });
    }
  });
  return {ok:errs.length === 0, checked, total:S.entries.length, exactTotal:S.exactTotal, errors:errs.slice(0, 20)};
};

/* ==========================================================================
   BOOT: RESTORE LOCALSTORAGE (v1 KEY) + INDEXEDDB + OPTIONAL /data/default.json + PWA SW
   ========================================================================== */
async function init(){
  let th = loadSavedTheme();
  if(!th) th = (window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
  applyTheme(th, false);
  loadSavedState(SORTS);

  document.body.setAttribute('data-mobile-pane', UI.mobilePane);
  syncMobileNavHighlight();
  initEvents();
  initCapsuleSheen();
  initLiquidUI();
  initDragSwap();
  renderAll();
  requestAnimationFrame(() => syncAllSegThumbs(true));

  // Register Service Worker on Vercel / HTTPS for offline PWA experience
  if('serviceWorker' in navigator && /^https?:$/.test(location.protocol)){
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Hydrate cached Excel from IndexedDB automatically across F5
  const cached = await IDB.load();
  if(cached && hydrateDBIntoState(cached)){
    SolverWorker.syncDB();
    renderAll();
    scheduleFeas();
    toast('Đã khôi phục ' + S.fileName + ' từ cache trình duyệt', {ms:2800});
  } else {
    // Optional: check if Vercel deployment bundled a default Excel in ./data/default.json
    if(/^https?:$/.test(location.protocol)){
      try{
        const r = await fetch('./data/default.json', {cache:'no-cache'});
        if(r.ok){
          const meta = await r.json();
          if(meta && meta.file){
            const xRes = await fetch(meta.file);
            if(xRes.ok){
              const buf = await xRes.arrayBuffer();
              const db = await ExcelWorker.parse(buf, meta.label || meta.file.split('/').pop(), (p, l) => setLoadProgress(true, p, l));
              setLoadProgress(false);
              await applyLoadedDB(db);
              return;
            }
          }
        }
      }catch(e){ setLoadProgress(false); }
    }
    scheduleFeas();
  }
}

init();

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
