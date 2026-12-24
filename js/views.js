/* ==========================================================================
   VIEWS: SIDEBAR, SPOTLIGHT SEARCH, SAVED + MINI CALENDAR, STATS PAGINATION
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, cur, hasData, hueFor, readCfg, getLocalDB } = TKB.state;
const { DAY_S, DAY_F, norm, esc, fmtMin, fmtNum, isFreshRow } = TKB.utils;
const { hierarchyCore, flatMain, scoreWithWeights } = TKB.solverCore;
const { toast, updateSegThumb, syncAllSegThumbs, isMobileViewport } = TKB.motion;
const { updateSolveCta, updateLockBanner } = TKB.optimize;

const SearchState = {items:[], idx:-1};

/* Per-DB + filter-config memo cache for hierarchyCore() -> instant 0.2ms search & sidebar render! */
let hierCacheSig = '', hierCacheMap = new Map();
function getHierarchyCached(course, cfg, db){
  const sig = (UI.dbVersion || 0) + '|' + cfg.program + '|' + (cfg.strictProg ? 1 : 0) + '|' + (cfg.skipCancelled ? 1 : 0) + '|' + (cfg.onlyOpenReg ? 1 : 0);
  if(sig !== hierCacheSig){ hierCacheSig = sig; hierCacheMap.clear(); }
  let h = hierCacheMap.get(course.hp);
  if(!h){ h = hierarchyCore(course, cfg, db); hierCacheMap.set(course.hp, h); }
  return h;
}

function updateFilterBadge(){
  const n = S.rest.size + S.busy.length + (S.minGap ? 1 : 0) + (S.opts.noEarly ? 1 : 0) + (S.opts.noLate ? 1 : 0);
  $('sbFilterBadge').textContent = n;
  const mb = $('mBadgeFilters');
  if(mb){ mb.textContent = n; mb.dataset.n = String(n); }
}

function shortExcelLabel(name, isDemo){
  const m = String(name || '').match(/(20\d{2})\.?([123])/);
  if(m) return (isDemo ? 'Mẫu ' : 'TKB ') + m[1] + '.' + m[2];
  return String(name || 'Excel TKB').replace(/\.(xlsx|xls|csv)$/i, '');
}

function renderTopStatus(){
  const has = hasData();
  const fp = $('fileStatusBtn');
  const courseCount = Object.keys(S.courses).length;
  const classCount = Object.keys(S.classes).length;
  fp.classList.toggle('ready', has);
  $('fileNameLabel').textContent = has
    ? (isMobileViewport()
        ? shortExcelLabel(S.fileName, S.demo)
        : (S.fileName + ' · ' + courseCount.toLocaleString('vi-VN') + ' môn'))
    : (isMobileViewport() ? 'Nạp Excel…' : 'Nạp file Excel TKB…');
  if(S.updatedNote) fp.title = S.updatedNote;
  $('freshK').textContent = 'K' + S.maxK;
  $('savedBadge').textContent = S.saved.length;
  const ms = $('mBadgeSaved');
  if(ms){ ms.textContent = S.saved.length; ms.dataset.n = String(S.saved.length); }
  const rCount = S.locked.size + S.burned.size;
  $('rescueBadge').textContent = rCount;

  // Keep Sheet 8 (#sheet-excel) metadata synced
  const ft = $('excelFileTitle'), fs = $('excelFileStats'), fn = $('excelFileNote');
  if(ft && fs){
    if(has){
      ft.textContent = S.fileName + (S.demo ? ' (Dữ liệu mẫu)' : '');
      fs.textContent = courseCount.toLocaleString('vi-VN') + ' học phần · ' + classCount.toLocaleString('vi-VN') + ' mã lớp · K' + S.maxK;
      if(fn){
        if(S.updatedNote){ fn.hidden = false; fn.textContent = S.updatedNote; }
        else fn.hidden = true;
      }
    } else {
      ft.textContent = 'Chưa nạp file Excel TKB';
      fs.textContent = 'Chọn file .xlsx / .xls / .csv xuất từ cổng Đào tạo HUST.';
      if(fn) fn.hidden = true;
    }
  }
  renderEmptyState();
}

function renderEmptyState(){
  const card = $('dropCard'), ico = $('emptyIco'), meta = $('emptyMetaPill'),
    head = $('emptyHeading'), desc = $('emptyDesc'), btns = $('emptyBtns'),
    hint = $('emptyHint'), feas = $('emptyFeasPill');
  if(!card || !head || !desc || !btns) return;

  const has = hasData();
  const inOrSet = new Set();
  S.orGroups.forEach(g => (g.courses || []).forEach(hp => inOrSet.add(hp)));
  const regularCount = S.selected.filter(hp => !inOrSet.has(hp) && !!S.courses[hp]).length;
  const orPickCount = S.orGroups.reduce((sum, g) => {
    const avail = (g.courses || []).filter(hp => !!S.courses[hp]).length;
    return sum + (avail ? Math.min(Math.max(1, parseInt(g.pick, 10) || 1), avail) : 0);
  }, 0);
  const totalSlots = regularCount + orPickCount;
  const lockedCount = S.locked.size;

  let totalCred = S.selected.filter(hp => !inOrSet.has(hp)).reduce((sum, hp) => sum + (S.courses[hp] ? S.courses[hp].credits : 0), 0);
  S.orGroups.forEach(g => {
    const k = Math.max(1, parseInt(g.pick, 10) || 1);
    const crs = (g.courses || []).map(hp => S.courses[hp] ? S.courses[hp].credits : 0).sort((a, b) => b - a);
    for(let i = 0; i < Math.min(k, crs.length); i++) totalCred += crs[i];
  });

  if(!has){
    card.classList.remove('ready');
    if(ico){
      ico.classList.remove('ready');
      ico.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>';
    }
    if(meta) meta.hidden = true;
    if(feas) feas.hidden = true;
    head.textContent = 'Bắt đầu xếp thời khóa biểu';
    desc.innerHTML = 'Kéo thả file Excel TKB HUST (như <code>TKB20262-FULL.xlsx</code>) vào đây — xử lý trong Web Worker không giật lag, tự lưu IndexedDB để F5 không mất file.';
    btns.innerHTML =
      '<button type="button" class="btn btn-primary" data-act="pickFile">Chọn file Excel</button>' +
      '<button type="button" class="btn btn-tinted" data-act="startDemo">Thử dữ liệu mẫu HUST</button>';
    if(hint) hint.hidden = true;
    return;
  }

  const courseCount = Object.keys(S.courses).length;
  card.classList.add('ready');

  if(totalSlots > 0 || lockedCount > 0){
    if(ico){
      ico.classList.add('ready');
      ico.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="3"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="M9 16l2 2 4-4"/></svg>';
    }
    if(meta){
      const parts = [S.fileName];
      if(totalSlots > 0) parts.push(totalSlots + ' học phần · ' + fmtNum(totalCred) + ' TC');
      if(lockedCount > 0) parts.push(lockedCount + ' lớp đang khóa');
      meta.hidden = false;
      meta.innerHTML = '<span class="dot"></span><span>' + esc(parts.join(' · ')) + '</span>';
    }
    if(feas) feas.hidden = false;
    head.textContent = 'Sẵn sàng xếp thời khóa biểu';
    desc.textContent = 'Dữ liệu TKB và danh sách môn của bạn đã được khôi phục sẵn. Nhấn xếp lịch ngay để xem các phương án tối ưu, hoặc nạp file Excel kỳ khác nếu cần cập nhật.';
    btns.innerHTML =
      '<button type="button" class="btn btn-primary" data-act="solve">Xếp lịch ngay</button>' +
      '<button type="button" class="btn btn-quiet" data-act="pickFile">Nạp file Excel khác</button>';
    if(hint){
      hint.hidden = false;
      hint.textContent = 'Mẹo: bạn vẫn có thể kéo thả file .xlsx mới trực tiếp vào khung này để thay thế.';
    }
  } else {
    if(ico){
      ico.classList.add('ready');
      ico.innerHTML = '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';
    }
    if(meta){
      meta.hidden = false;
      meta.innerHTML = '<span class="dot"></span><span>' + esc(S.fileName + ' · ' + courseCount.toLocaleString('vi-VN') + ' học phần') + '</span>';
    }
    if(feas) feas.hidden = true;
    head.textContent = 'Đã nạp xong dữ liệu TKB';
    desc.textContent = 'Chọn các học phần bạn muốn học ở cột bên trái (Ctrl+K) để bắt đầu xếp lịch — hoặc nạp file Excel kỳ khác nếu cần thay đổi.';
    btns.innerHTML =
      '<button type="button" class="btn btn-primary" data-act="focusSearch">Chọn học phần ngay</button>' +
      '<button type="button" class="btn btn-quiet" data-act="pickFile">Nạp file Excel khác</button>';
    if(hint){
      hint.hidden = false;
      hint.textContent = 'Mẹo: kéo thả file Excel mới vào bất kỳ đâu trên trang để cập nhật kỳ mới.';
    }
  }
}

function renderCourses(){
  const list = $('courseList');
  const inOrSet = new Set();
  S.orGroups.forEach(g => (g.courses || []).forEach(hp => inOrSet.add(hp)));
  const regularSelected = S.selected.filter(hp => !inOrSet.has(hp));
  const orPickTotal = S.orGroups.reduce((s, g) => s + Math.min(Math.max(1, parseInt(g.pick, 10) || 1), (g.courses || []).length || 1), 0);
  const totalSlotsCount = regularSelected.length + orPickTotal;

  $('sbCourseBadge').textContent = totalSlotsCount;
  const mc = $('mBadgeCourses');
  if(mc){ mc.textContent = totalSlotsCount; mc.dataset.n = String(totalSlotsCount); }
  $('clearCoursesBtn').hidden = (totalSlotsCount === 0);

  let totalCred = regularSelected.reduce((sum, hp) => sum + (S.courses[hp] ? S.courses[hp].credits : 0), 0);
  S.orGroups.forEach(g => {
    const k = Math.max(1, parseInt(g.pick, 10) || 1);
    const crs = (g.courses || []).map(hp => S.courses[hp] ? S.courses[hp].credits : 0).sort((a, b) => b - a);
    for(let i = 0; i < Math.min(k, crs.length); i++) totalCred += crs[i];
  });

  $('credVal').textContent = fmtNum(totalCred);
  $('courseCntVal').textContent = totalSlotsCount;
  const fill = $('credFill');
  fill.style.width = Math.min(100, (totalCred / 24) * 100) + '%';
  let note = 'Chưa chọn học phần', color = 'var(--blue)';
  if(totalCred > 24){ note = 'Vượt mức 24 TC/kỳ'; color = 'var(--red-vivid)'; }
  else if(totalCred >= 23){ note = 'Khối lượng rất cao'; color = 'var(--amber-vivid)'; }
  else if(totalCred >= 12){ note = 'Khối lượng cân đối'; color = 'var(--green-vivid)'; }
  else if(totalCred > 0){ note = 'Dưới định mức 12 TC'; color = 'var(--amber-vivid)'; }
  fill.style.background = color;
  $('credNote').textContent = note;

  if(!totalSlotsCount){
    list.innerHTML = hasData()
      ? '<div style="text-align:center;padding:28px 16px;color:var(--text-3);font-size:13.5px">Chưa thêm môn nào.<br>Tìm mã học phần hoặc tên môn ở ô trên (<code>Ctrl+K</code>).</div>'
      : '<div style="text-align:center;padding:28px 16px;color:var(--text-3);font-size:13.5px">Chưa thêm môn nào.<br>Nạp file Excel hoặc bấm <strong>Thử dữ liệu mẫu</strong>.</div>';
  } else {
    const cfg = readCfg(), db = getLocalDB();
    let html = '';

    S.orGroups.forEach(g => {
      const k = Math.max(1, parseInt(g.pick, 10) || 1), n = (g.courses || []).length;
      html += '<div class="course-row" style="--h:274">' +
        '<span class="course-dot"></span>' +
        '<div class="course-main">' +
          '<div class="course-title">' + esc(g.name || 'Nhóm tự chọn') + '</div>' +
          '<div class="course-sub"><span class="count-pill purple" style="height:18px;font-size:11px">Chọn ' + k + '/' + n + '</span><span class="code">' + esc(g.courses.join(' · ')) + '</span></div>' +
        '</div>' +
        '<div class="course-acts">' +
          '<button class="row-link" data-act="editOrGroup" data-id="' + esc(g.id) + '">Sửa</button>' +
          '<button class="row-del" data-act="delOrGroup" data-id="' + esc(g.id) + '" aria-label="Xóa nhóm">×</button>' +
        '</div>' +
      '</div>';
    });

    html += regularSelected.map(hp => {
      const c = S.courses[hp];
      if(!c){
        return '<div class="course-row" style="--h:' + hueFor(hp) + '"><span class="course-dot"></span><div class="course-main"><div class="course-title">' + esc(hp) + '</div><div class="course-sub">Không có trong file hiện tại</div></div><button class="row-del" data-act="removeCourse" data-code="' + esc(hp) + '" aria-label="Xóa">×</button></div>';
      }
      const h = getHierarchyCached(c, cfg, db);
      const totalOpts = flatMain(h).length;
      const pin = S.pinned[hp];
      const progOk = c.programs.has(S.program);
      const resOn = !!(S.reserveTN && S.reserveTN[hp] && h.hasReserveTN);
      const tnOn = !!(S.includeTN[hp] && !resOn);
      const allNoTime = totalOpts > 0 && flatMain(h).every(o => o.comb.every(r => r.thu == null || r.start == null));

      let tnChipsHtml = '';
      if(h.hasSeparateTN){
        const labLbl = h.labLabel || 'TN';
        const parts = [];
        if(h.tnList.length){
          parts.push('<button type="button" class="tn-chip ' + (tnOn ? 'on' : '') + '" data-act="toggleTN" data-code="' + esc(hp) + '">' + (tnOn ? '✓ ' : '+ ') + (h.hasLinkedTN ? ('Kèm ' + labLbl + ' theo cụm (') : ('Kèm ' + labLbl + ' (')) + h.tnList.length + ' kíp)</button>');
        }
        if(h.hasReserveTN){
          const resCodeTag = h.reserveList.length === 1 ? (' · ' + h.reserveList[0].maLop) : '';
          parts.push('<button type="button" class="tn-chip res ' + (resOn ? 'on' : '') + '" data-act="toggleReserveTN" data-code="' + esc(hp) + '" title="Dùng mã lớp bảo lưu ảo (không chiếm giờ trên lịch)">' + (resOn ? '✓ ' : '') + 'Bảo lưu TN' + esc(resCodeTag) + '</button>');
        }
        let tipHtml = '';
        if(h.hasReserveTN){
          if(!tnOn && !resOn){
            tipHtml = '<div class="sis-tip-note warn">Thiếu mã TN — SIS yêu cầu ĐK lớp TN hoặc Bảo lưu trước LT+BT</div>';
          } else {
            tipHtml = '<div class="sis-tip-note">Lưu ý SIS: Nhập mã ' + (resOn ? 'Bảo lưu TN' : 'TN') + ' trước mã LT+BT</div>';
          }
        }
        tnChipsHtml = '<div class="tn-chip-row">' + parts.join('') + '</div>' + tipHtml;
      } else if(h.missingTNInFile){
        tnChipsHtml = '<div class="sis-tip-note warn">Môn yêu cầu TN nhưng chưa có lịch lớp TN trong file — vẫn xếp phần LT/BT</div>';
      }

      return '<div class="course-row" style="--h:' + hueFor(hp) + '">' +
        '<span class="course-dot"></span>' +
        '<div class="course-main">' +
          '<div class="course-title" title="' + esc(c.ten) + '">' + esc(c.ten) + '</div>' +
          '<div class="course-sub">' +
            '<span class="code">' + esc(hp) + '</span>' +
            '<span class="tnum">· ' + fmtNum(c.credits) + ' TC</span>' +
            (allNoTime ? '<span style="color:var(--purple);font-weight:600">· Đồ án/TT</span>'
              : (pin ? '<span class="pin">· Ghim ' + pin.length + '/' + totalOpts + '</span>' : '<span>· ' + totalOpts + ' lớp</span>')) +
            (h.hasSeparateBT ? '<span style="color:var(--blue);font-weight:600">· LT+BT rời</span>' : '') +
            (!progOk ? '<span class="warn">· ' + esc(Array.from(c.programs).join('/')) + '</span>' : '') +
          '</div>' +
          tnChipsHtml +
        '</div>' +
        '<div class="course-acts">' +
          '<button class="row-link" data-act="openConfig" data-code="' + esc(hp) + '">Chọn lớp</button>' +
          '<button class="row-del" data-act="removeCourse" data-code="' + esc(hp) + '" aria-label="Xóa ' + esc(hp) + '">×</button>' +
        '</div>' +
      '</div>';
    }).join('');
    list.innerHTML = html;
  }

  const rec = S.recent.filter(c => S.courses[c] && !S.selected.includes(c) && !inOrSet.has(c)).slice(0, 6);
  const rRow = $('recentRow');
  rRow.hidden = !rec.length;
  rRow.innerHTML = rec.length ? '<span>Gần đây:</span>' + rec.map(c => '<button class="r-chip" data-act="addCourse" data-code="' + esc(c) + '">+' + esc(c) + '</button>').join('') : '';
  updateSolveCta();
  renderEmptyState();
}

function renderRest(){
  let h = '<span></span>';
  for(let d = 2; d <= 8; d++) h += '<span class="rh">' + DAY_S[d] + '</span>';
  [['S','Sáng'],['C','Chiều'],['T','Tối']].forEach(([p, l]) => {
    h += '<span class="rl">' + l + '</span>';
    for(let d = 2; d <= 8; d++){
      const k = d + '-' + p, on = S.rest.has(k);
      h += '<button type="button" class="' + (on ? 'on' : '') + '" data-act="restToggle" data-key="' + k + '" aria-pressed="' + on + '" aria-label="' + l + ' ' + DAY_F[d] + '">' + (on ? 'Nghỉ' : 'Học') + '</button>';
    }
  });
  $('restGrid').innerHTML = h;
  updateFilterBadge();
}

function renderBusy(){
  $('busyList').innerHTML = S.busy.map(b =>
    '<div class="busy-item"><span><strong>' + DAY_S[b.thu] + '</strong> ' + fmtMin(b.start) + '–' + fmtMin(b.end) + (b.label ? ' · ' + esc(b.label) : '') + '</span>' +
    '<button data-act="delBusy" data-id="' + esc(b.id) + '">Xóa</button></div>'
  ).join('');
  updateFilterBadge();
}

function renderPrefs(){
  document.querySelectorAll('#prefSeg button').forEach(b => b.classList.toggle('on', b.dataset.p === S.pref));
  updateSegThumb($('prefSeg'));
  document.querySelectorAll('#sliderBox input').forEach(i => {
    i.value = S.weights[i.dataset.w];
    i.nextElementSibling.textContent = S.weights[i.dataset.w];
  });
}

function renderRescueTrays(){
  const lk = $('lockedTray'), bn = $('burnedTray');
  $('clearLocksBtn').hidden = (S.locked.size === 0);
  $('clearBurnsBtn').hidden = (S.burned.size === 0);

  lk.innerHTML = S.locked.size
    ? Array.from(S.locked).map(c => '<span class="tag-pill count-pill amber">' + esc(c) + (S.classes[c] ? ' (' + esc(S.classes[c][0].hp) + ')' : '') + '<button data-act="unlock" data-code="' + esc(c) + '">×</button></span>').join('')
    : '<span style="font-size:13.5px;color:var(--text-3)">Chưa khóa lớp nào. Nhấn trực tiếp vào ô lớp trên lịch để khóa nhanh.</span>';
  bn.innerHTML = S.burned.size
    ? Array.from(S.burned).map(c => '<span class="tag-pill count-pill red">' + esc(c) + (S.classes[c] ? ' (' + esc(S.classes[c][0].hp) + ')' : '') + '<button data-act="unburn" data-code="' + esc(c) + '">×</button></span>').join('')
    : '<span style="font-size:13.5px;color:var(--text-3)">Chưa đánh dấu lớp hết chỗ nào.</span>';
  renderTopStatus();
  updateSolveCta();
  updateLockBanner();
}

function syncDisplayControls(){
  $('zoomSlider').value = S.disp.zoom;
  $('zoomVal').textContent = S.disp.zoom + '%';
  document.querySelectorAll('[data-disp]').forEach(i => { i.checked = !!S.disp[i.dataset.disp]; });
  document.querySelectorAll('#colorModeSeg button').forEach(b => b.classList.toggle('on', b.dataset.cm === S.disp.colorMode));
  updateSegThumb($('colorModeSeg'));
}

function syncControls(){
  document.querySelectorAll('[data-opt]').forEach(i => { i.checked = !!S.opts[i.dataset.opt]; });
  document.querySelectorAll('#progSeg button').forEach(b => b.classList.toggle('on', b.dataset.prog === S.program));
  document.querySelectorAll('#gapSeg button').forEach(b => b.classList.toggle('on', +b.dataset.gap === S.minGap));
  $('sortSelect').value = S.sortKey;
  $('setMax').value = String(S.opts.maxResults);
  $('setWk').value = S.opts.semWeek || '';
  $('setDate').value = S.opts.semDate || '';
  $('mainSplit').classList.toggle('collapsed', !!S.sidebarCollapsed);
  document.body.setAttribute('data-cal-view', S.calViewMode || 'day');
  syncDisplayControls();
  renderTopStatus();
  renderCourses();
  renderRest();
  renderBusy();
  renderPrefs();
  renderRescueTrays();
  requestAnimationFrame(() => syncAllSegThumbs(false));
}

/* --- SPOTLIGHT COURSE SEARCH --- */
function runSearch(q){
  const menu = $('acMenu');
  q = q.trim(); SearchState.items = []; SearchState.idx = -1;
  $('qClr').style.display = q ? 'flex' : 'none';
  if(!q){ menu.hidden = true; return; }
  if(!hasData()){
    menu.innerHTML = '<div style="padding:16px;text-align:center;font-size:13.5px;color:var(--text-2)">Nạp file Excel hoặc bấm <strong>Thử dữ liệu mẫu</strong> trước.</div>';
    menu.hidden = false; return;
  }
  const nq = norm(q), uq = q.toUpperCase(), cls = S.classes[q.replace(/\.0$/, '')];
  const clsHP = cls && cls[0] ? cls[0].hp : '';
  const matches = [];
  for(const hp in S.courses){
    const c = S.courses[hp];
    if(hp === clsHP || hp.includes(uq) || (c._searchBlob ? c._searchBlob.includes(nq) : (norm(c.ten).includes(nq) || norm(c.eng).includes(nq)))){
      matches.push(c);
    }
  }
  if(!matches.length){
    menu.innerHTML = '<div style="padding:16px;text-align:center;font-size:13.5px;color:var(--text-3)">Không tìm thấy môn phù hợp với “' + esc(q) + '”.</div>';
    menu.hidden = false; return;
  }
  const rank = c => (c.hp === uq ? 0 : c.hp.startsWith(uq) ? 1 : 2) * 2 + (c.programs.has(S.program) ? 0 : 1);
  matches.sort((a, b) => rank(a) - rank(b) || a.hp.localeCompare(b.hp));
  SearchState.items = matches.slice(0, 12);
  const cfgSearch = readCfg(), dbSearch = getLocalDB();
  menu.innerHTML = SearchState.items.map((c, i) => {
    const added = S.selected.includes(c.hp);
    const match = c.programs.has(S.program);
    const cnt = c._classCount != null ? c._classCount : new Set(c.rows.map(r => r.maLop)).size;
    const h = getHierarchyCached(c, cfgSearch, dbSearch);
    const structTag = h.hasReserveTN
      ? '<span class="ac-struct-tag res">ĐK TN trước LT · Có bảo lưu</span>'
      : (h.hasSeparateTN
          ? '<span class="ac-struct-tag">Kèm ' + esc(h.labLabel) + (h.hasLinkedTN ? ' cụm' : '') + '</span>'
          : (h.missingTNInFile ? '<span class="ac-struct-tag res">Cần TN · Chưa có lịch TN</span>' : ''));
    return '<button type="button" class="ac-row" role="option" data-i="' + i + '" data-act="addCourse" data-code="' + esc(c.hp) + '">' +
      '<div style="min-width:0"><div class="code">' + esc(c.hp) + structTag + '</div><div class="name">' + esc(c.ten) + '</div>' + (c.eng ? '<div class="en">' + esc(c.eng) + '</div>' : '') + '</div>' +
      '<div class="meta tnum">' + fmtNum(c.credits) + ' TC · ' + cnt + ' lớp' + (added ? '<em class="ok">Đã thêm</em>' : match ? '' : '<em>' + esc(Array.from(c.programs).join(', ')) + '</em>') + '</div>' +
    '</button>';
  }).join('');
  menu.hidden = false;
}

function hlAc(){
  $('acMenu').querySelectorAll('.ac-row').forEach((el, i) => el.classList.toggle('on', i === SearchState.idx));
}

function clearSearch(){
  $('qInput').value = ''; $('qClr').style.display = 'none'; $('acMenu').hidden = true;
}

function addCourse(hp){
  if(!S.courses[hp]) return;
  if(S.selected.includes(hp)){ toast(hp + ' đã có trong danh sách.', {type:'warn'}); clearSearch(); return; }
  S.selected.push(hp);
  // Auto-classify by Excel structure (Models 3 & 4): auto-enable full required lab/practice pairing!
  const h = getHierarchyCached(S.courses[hp], readCfg(), getLocalDB());
  if(h.hasSeparateTN){
    S.includeTN[hp] = true;
    delete S.reserveTN[hp];
  }
  S.recent = [hp].concat(S.recent.filter(x => x !== hp)).slice(0, 8);
  clearSearch(); renderCourses(); if(Bus.commit) Bus.commit();
  if(h.hasReserveTN){
    const resCode = h.reserveList[0] ? h.reserveList[0].maLop : '';
    toast(hp + ': cần ĐK TN trước LT+BT', {
      ms:4600,
      action:'Dùng Bảo lưu',
      fn:() => {
        S.reserveTN[hp] = true; S.includeTN[hp] = true;
        renderCourses(); if(Bus.commit) Bus.commit();
        toast(hp + ': đã chuyển Bảo lưu TN' + (resCode ? ' (' + resCode + ')' : ''));
      }
    });
  }
  else if(h.hasSeparateTN) toast('Đã thêm ' + hp + ' (tự động kèm ' + h.labLabel + (h.hasLinkedTN ? ' theo cụm' : '') + ')');
  else if(h.missingTNInFile) toast(hp + ': có yêu cầu TN nhưng file chưa có lịch lớp TN', {type:'warn', ms:3800});
  else toast('Đã thêm ' + hp);
}

function removeCourse(hp){
  const idx = S.selected.indexOf(hp); if(idx === -1) return;
  const pin = S.pinned[hp], pinTN = S.pinned[hp + '::TN'], tn = S.includeTN[hp], res = S.reserveTN[hp];
  S.selected.splice(idx, 1); delete S.pinned[hp]; delete S.pinned[hp + '::TN']; delete S.includeTN[hp]; delete S.reserveTN[hp];
  renderCourses(); if(Bus.commit) Bus.commit();
  toast('Đã xóa ' + hp, {action:'Hoàn tác', fn:() => {
    if(!S.selected.includes(hp)){
      S.selected.splice(Math.min(idx, S.selected.length), 0, hp);
      if(pin) S.pinned[hp] = pin; if(pinTN) S.pinned[hp + '::TN'] = pinTN; if(tn) S.includeTN[hp] = tn; if(res) S.reserveTN[hp] = res;
      renderCourses(); if(Bus.commit) Bus.commit();
    }
  }});
}

function addFromInput(){
  const v = $('qInput').value.trim().toUpperCase(); if(!v) return;
  if(S.courses[v]) addCourse(v);
  else if(S.classes[v]) addCourse(S.classes[v][0].hp);
  else if(SearchState.items.length) addCourse(SearchState.items[Math.max(0, SearchState.idx)].hp);
  else toast('Không tìm thấy mã học phần “' + v + '”.', {type:'warn'});
}

/* --- TAB 2: SAVED PLANS + SIDE-BY-SIDE MINI CALENDAR --- */
function savePlan(){
  const e = cur(); if(!e) return;
  const codes = (e.allOpts || e.opts).map(o => o.maLop).sort(), sig = codes.join(',');
  if(S.saved.some(p => p.sig === sig)){ toast('Phương án này đã được lưu sẵn.', {type:'warn'}); return; }
  const letter = String.fromCharCode(65 + (S.saved.length % 26));
  const sessSnap = e.sessions.map(s => ({thu:s.thu, start:s.start, end:s.end, hp:s.hp, ten:s.ten, maLop:s.maLop, reg:s.reg, loai:s.loai, phong:s.phong}));
  S.saved.push({id:'p' + Date.now(), name:'Phương án ' + letter, sig, codes, m:e.m, sessions:sessSnap, isRegistered:false});
  renderTopStatus(); renderSavedView(); if(Bus.commit) Bus.commit();
  toast('Đã lưu “Phương án ' + letter + '”');
}

function getPlanSessions(plan){
  if(plan.sessions && plan.sessions.length) return plan.sessions;
  const out = [];
  (plan.codes || []).forEach(code => {
    const rows = S.classes[code]; if(!rows) return;
    const k = rows[0].kem, comb = (k && k !== code && S.classes[k]) ? rows.concat(S.classes[k]) : rows;
    comb.forEach(r => { if(r.thu && r.start != null) out.push({thu:r.thu, start:r.start, end:r.end, hp:r.hp, ten:r.ten, maLop:r.maLop, reg:code, loai:r.loai, phong:r.phong}); });
  });
  return out;
}

function renderMiniCalendars(){
  const pA = S.saved[+$('cmpLeftSel').value], pB = S.saved[+$('cmpRightSel').value];
  if(!pA || !pB){ $('miniCalCompare').innerHTML = ''; return; }
  const setA = new Set(pA.codes), setB = new Set(pB.codes);
  const renderOne = (plan, otherSet) => {
    const sess = getPlanSessions(plan);
    const T0 = 390, T1 = 1065, H = 310, PX = H / (T1 - T0);
    let cols = '';
    for(let d = 2; d <= 7; d++){
      const dayS = sess.filter(s => s.thu === d);
      cols += '<div class="mini-col">' + dayS.map(s => {
        const isSame = otherSet.has(s.reg);
        const top = Math.max(0, Math.round((s.start - T0) * PX));
        const h = Math.max(18, Math.round((s.end - s.start) * PX) - 2);
        return '<div class="mini-ev ' + (isSame ? 'same' : 'diff') + '" style="--h:' + hueFor(s.hp, s.loai) + ';top:' + top + 'px;height:' + h + 'px" title="' + esc(s.hp + ' ' + s.ten + ' (' + s.reg + ') · ' + (isSame ? 'Giống nhau' : 'Khác biệt')) + '">' + esc(s.hp) + ' · ' + esc(s.loai) + '</div>';
      }).join('') + '</div>';
    }
    return '<div class="mini-cal-card"><div class="mini-cal-head"><span>' + esc(plan.name) + ' (' + scoreWithWeights(plan.m, S.weights) + ' đ)</span><span style="font-size:11.5px;color:var(--text-3)">Viền xanh = lớp khác biệt</span></div>' +
      '<div class="mini-cal-days"><span>T2</span><span>T3</span><span>T4</span><span>T5</span><span>T6</span><span>T7</span></div>' +
      '<div class="mini-cal-body">' + cols + '</div></div>';
  };
  $('miniCalCompare').innerHTML = renderOne(pA, setB) + renderOne(pB, setA);
}

function renderSavedView(){
  const grid = $('savedGrid'), cmpBox = $('compareBox');
  if(!S.saved.length){
    grid.innerHTML = '<div style="grid-column:1/-1;text-align:center;padding:48px 20px;color:var(--text-2);background:var(--surface);border-radius:20px;border:1px dashed var(--sep-strong);font-size:15px">Chưa có phương án nào được lưu.<br>Khi xếp xong lịch, nhấn nút <strong>Lưu</strong> để giữ lại Phương án A, B, C.</div>';
    cmpBox.hidden = true; return;
  }
  grid.innerHTML = S.saved.map(p => {
    const sc = scoreWithWeights(p.m, S.weights);
    return '<div class="plan-card ' + (p.isRegistered ? 'registered' : '') + '">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">' +
        '<input class="plan-name-inp" name="plan-name-' + esc(p.id) + '" value="' + esc(p.name) + '" data-plan="' + esc(p.id) + '" aria-label="Tên phương án">' +
        '<span style="display:inline-flex;align-items:center;gap:5px;flex-shrink:0">' +
          (p.isRegistered ? '<span class="count-pill green">Đã ĐK</span>' : '') +
          '<span class="count-pill blue tnum">' + sc + ' đ</span>' +
        '</span>' +
      '</div>' +
      '<div style="display:flex;gap:12px;flex-wrap:wrap;font-size:13.5px;color:var(--text-2)">' +
        '<span class="tnum"><strong>' + p.m.days + '</strong> ngày</span>' +
        '<span class="tnum">Trống <strong>' + (p.m.gap / 60).toFixed(1) + 'g</strong></span>' +
        '<span class="tnum">Tiết 1: <strong>' + p.m.early + '</strong></span>' +
        '<span style="color:' + (p.m.walkN ? 'var(--amber)' : 'var(--green)') + ';font-weight:600">' + (p.m.walkN ? p.m.walkN + ' chạy tòa' : 'Không chạy tòa') + '</span>' +
      '</div>' +
      '<div class="plan-codes">' + esc(p.codes.join(', ')) + '</div>' +
      '<div style="display:flex;gap:8px;margin-top:auto">' +
        '<button class="btn btn-primary btn-xs" data-act="viewPlan" data-id="' + esc(p.id) + '">Mở trên lịch</button>' +
        '<button class="btn btn-quiet btn-xs" data-act="copy" data-text="' + esc(p.codes.join(', ')) + '" data-msg="Đã chép mã ' + esc(p.name) + '">Chép mã</button>' +
        '<button class="btn btn-danger btn-xs" data-act="delPlan" data-id="' + esc(p.id) + '">Xóa</button>' +
      '</div>' +
    '</div>';
  }).join('');

  if(S.saved.length < 2){ cmpBox.hidden = true; return; }
  cmpBox.hidden = false;

  const optsHtml = S.saved.map((p, i) => '<option value="' + i + '">' + esc(p.name) + '</option>').join('');
  const prevL = $('cmpLeftSel').value || '0', prevR = $('cmpRightSel').value || '1';
  $('cmpLeftSel').innerHTML = optsHtml; $('cmpRightSel').innerHTML = optsHtml;
  $('cmpLeftSel').value = S.saved[+prevL] ? prevL : '0';
  $('cmpRightSel').value = S.saved[+prevR] ? prevR : '1';

  const P = S.saved.slice(0, 4);
  const rows = [
    ['Điểm phù hợp', p => scoreWithWeights(p.m, S.weights), 'max', v => v + '/100'],
    ['Ngày lên trường', p => p.m.days, 'min', v => v + ' ngày'],
    ['Ngày nghỉ trọn', p => p.m.freeDays.length, 'max', (v, p) => p.m.freeDays.length ? p.m.freeDays.join(', ') : 'Không'],
    ['Thời gian trống', p => p.m.gap, 'min', v => (v / 60).toFixed(1) + ' giờ'],
    ['Số buổi Tiết 1 (6:45)', p => p.m.early, 'min', v => v],
    ['Số buổi chiều muộn', p => p.m.late, 'min', v => v],
    ['Lượt chạy tòa xa', p => p.m.walkN, 'min', v => v],
    ['Lớp SV năm nhất', p => p.m.fresh, 'min', v => v]
  ];
  let html = '<table class="data-table"><thead><tr><th>Tiêu chí</th>' + P.map(p => '<th>' + esc(p.name) + '</th>').join('') + '</tr></thead><tbody>';
  rows.forEach(([label, get, dir, fmt]) => {
    const vals = P.map(get), best = dir === 'max' ? Math.max(...vals) : Math.min(...vals);
    const diff = vals.some(v => v !== vals[0]);
    html += '<tr><td style="color:var(--text-2)">' + label + '</td>' + P.map((p, i) =>
      '<td class="tnum ' + ((diff && vals[i] === best) ? 'best' : '') + '">' + esc(fmt(vals[i], p)) + '</td>'
    ).join('') + '</tr>';
  });
  html += '</tbody></table>';
  $('compareTableWrap').innerHTML = html;
  renderMiniCalendars();
}

/* --- TAB 3: STATISTICS + PAGINATION --- */
function renderStatsView(){
  const has = hasData();
  $('statsEmpty').hidden = has;
  $('statsContent').hidden = !has;
  if(!has) return;

  const kw = norm(($('statsSearch').value || '').trim());
  const prog = S.statsProg;
  const sortBy = $('statsSort').value;

  const dayCounts = {2:0,3:0,4:0,5:0,6:0,7:0,8:0};
  let amSessions = 0, pmSessions = 0;
  const list = [];

  Object.values(S.courses).forEach(c => {
    if(kw && !(c._searchBlob ? c._searchBlob.includes(kw) : (c.hp.toLowerCase().includes(kw) || norm(c.ten).includes(kw) || norm(c.eng).includes(kw)))) return;
    const rows = c.rows.filter(r => !r.cancelled && (prog === 'ALL' || r.maQL === prog));
    if(!rows.length) return;

    const classSet = new Set();
    let am = 0, pm = 0, freshCls = new Set(), maxFill = 0;
    rows.forEach(r => {
      if(r.maLop) classSet.add(r.maLop);
      if(r.thu && dayCounts[r.thu] != null) dayCounts[r.thu]++;
      if(r.start != null){
        if(r.start < 720){ am++; amSessions++; }
        if(r.end > 720){ pm++; pmSessions++; }
      }
      if(isFreshRow(r, UI.freshRe) && r.maLop) freshCls.add(r.maLop);
      if(r.sldk != null && r.slmax) maxFill = Math.max(maxFill, r.sldk / r.slmax);
    });
    list.push({c, classes:classSet.size, am, pm, freshN:freshCls.size, maxFill});
  });

  if(sortBy === 'classes') list.sort((a, b) => b.classes - a.classes || a.c.hp.localeCompare(b.c.hp));
  else if(sortBy === 'full') list.sort((a, b) => b.maxFill - a.maxFill || b.classes - a.classes);
  else list.sort((a, b) => a.c.hp.localeCompare(b.c.hp));

  const totalClasses = list.reduce((s, x) => s + x.classes, 0);
  const totS = amSessions + pmSessions || 1;
  $('statsCards').innerHTML =
    '<div class="st-box"><small>Học phần mở</small><strong class="tnum">' + list.length.toLocaleString('vi-VN') + '</strong></div>' +
    '<div class="st-box"><small>Tổng mã lớp</small><strong class="tnum">' + totalClasses.toLocaleString('vi-VN') + '</strong></div>' +
    '<div class="st-box"><small>Tỷ lệ buổi Sáng / Chiều</small><strong class="tnum">' + Math.round(amSessions / totS * 100) + '% / ' + Math.round(pmSessions / totS * 100) + '%</strong></div>' +
    '<div class="st-box"><small>Khóa năm nhất nhận diện</small><strong class="tnum">K' + S.maxK + '</strong></div>';

  const maxDay = Math.max(1, ...Object.values(dayCounts));
  $('statsDayBars').innerHTML = [2,3,4,5,6,7,8].map(d => {
    const pct = Math.round(dayCounts[d] / maxDay * 100);
    return '<div class="dbar"><em class="tnum">' + dayCounts[d] + '</em><div class="dbar-fill" style="height:' + Math.max(6, Math.round(pct * 0.56)) + 'px"></div><span>' + DAY_S[d] + '</span></div>';
  }).join('');

  const shown = list.slice(0, S.statsLimit);
  $('statsTableBody').innerHTML = shown.map(x => {
    const added = S.selected.includes(x.c.hp);
    return '<tr>' +
      '<td class="mono" style="font-weight:700;color:var(--blue)">' + esc(x.c.hp) + '</td>' +
      '<td style="font-weight:500">' + esc(x.c.ten) + '</td>' +
      '<td class="tnum">' + fmtNum(x.c.credits) + '</td>' +
      '<td style="font-size:13px;color:var(--text-2)">' + esc(Array.from(x.c.programs).join(', ')) + '</td>' +
      '<td class="tnum"><strong>' + x.classes + '</strong> lớp</td>' +
      '<td class="tnum" style="font-size:13px;color:var(--text-2)">' + x.am + ' sáng · ' + x.pm + ' chiều</td>' +
      '<td class="tnum">' + (x.freshN ? '<span class="count-pill red">' + x.freshN + ' K' + S.maxK + '</span>' : '<span style="color:var(--text-3)">0</span>') + '</td>' +
      '<td>' + (added ? '<span class="count-pill green">Đã chọn</span>' : '<button class="btn btn-tinted btn-xs" data-act="addCourse" data-code="' + esc(x.c.hp) + '">+ Thêm</button>') + '</td>' +
    '</tr>';
  }).join('');

  $('statsCountNote').textContent = 'Đang hiện ' + shown.length.toLocaleString('vi-VN') + ' / ' + list.length.toLocaleString('vi-VN') + ' học phần';
  $('statsMoreBtn').hidden = (shown.length >= list.length);
}

TKB.views = {
  SearchState, updateFilterBadge, renderTopStatus, renderEmptyState, renderCourses, renderRest, renderBusy, renderPrefs, renderRescueTrays, syncDisplayControls, syncControls, runSearch, hlAc, clearSearch, addCourse, removeCourse, addFromInput, savePlan, renderMiniCalendars, renderSavedView, renderStatsView
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
