/* ==========================================================================
   CALENDAR VIEW: DESKTOP WEEK GRID + MOBILE SWIPE DAY-VIEW + EXACT COUNT BADGE
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, cur, hueFor } = TKB.state;
const { DAY_S, DAY_F, PERIODS, EVENING_START, esc, pad2, fmtMin, weeksOverlap, shortWeekTag } = TKB.utils;
const { hideTooltip, isMobileViewport, updateSegThumb } = TKB.motion;

function weekDate(thu, w){
  const d0 = S.opts.semDate; if(!d0) return null;
  const base = new Date(d0 + 'T00:00:00'); if(isNaN(base)) return null;
  base.setDate(base.getDate() - ((base.getDay() + 6) % 7));
  const ref = parseInt(S.opts.semWeek, 10) || S.minWeek || 1;
  base.setDate(base.getDate() + (w - ref) * 7 + (thu - 2));
  return base;
}

function pack(list){
  const items = list.slice().sort((a, b) => a.start - b.start || b.end - a.end).map(s => ({s, col:0, n:1, clash:false}));
  let cl = [], end = -1;
  const flush = () => {
    if(!cl.length) return;
    const ends = [];
    cl.forEach(it => {
      let c = ends.findIndex(x => x <= it.s.start);
      if(c === -1){ c = ends.length; ends.push(it.s.end); } else ends[c] = it.s.end;
      it.col = c;
    });
    cl.forEach(it => { it.n = ends.length; });
    for(let i = 0; i < cl.length; i++){
      for(let j = i + 1; j < cl.length; j++){
        const a = cl[i].s, b = cl[j].s;
        if(a.start < b.end && b.start < a.end && weeksOverlap(a.weeks, b.weeks)){
          cl[i].clash = true; cl[j].clash = true;
        }
      }
    }
    cl = [];
  };
  items.forEach(it => { if(cl.length && it.s.start >= end) flush(); cl.push(it); end = Math.max(end, it.s.end); });
  flush();
  return items;
}

function formatBigVi(strOrNum){
  const s = String(strOrNum);
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
}

function renderTotalCountBadge(){
  const btn = $('totalFoundNote');
  if(!btn) return;
  const loaded = S.view.length;
  const mob = isMobileViewport();
  btn.classList.toggle('counting', !!S.exactCounting);
  if(S.quick){
    btn.textContent = 'Xem nhanh';
    return;
  }
  if(S.complete){
    btn.textContent = mob ? (loaded.toLocaleString('vi-VN') + ' PA') : ('Đủ ' + loaded.toLocaleString('vi-VN') + ' phương án');
    return;
  }
  if(S.exactCounting){
    btn.textContent = mob ? 'Đang đếm…' : ('Đang đếm tổng số… (tải ' + loaded.toLocaleString('vi-VN') + ')');
    return;
  }
  if(S.exactTotal != null){
    const pref = S.exactCapped ? '> ' : '';
    btn.textContent = mob
      ? (pref + formatBigVi(S.exactTotal) + ' PA')
      : ((S.exactCapped ? '> ' : 'Tổng ') + formatBigVi(S.exactTotal) + ' phương án · duyệt top ' + loaded.toLocaleString('vi-VN'));
    return;
  }
  btn.textContent = loaded.toLocaleString('vi-VN') + (mob ? '+ PA' : '+ phương án');
}

function populateWeeks(){
  const e = cur(), sel = $('weekSelect'), prev = sel.value, set = new Set();
  e.sessions.forEach(s => s.weeks.forEach(w => set.add(w)));
  const ws = Array.from(set).sort((a, b) => a - b);
  const sig = ws.join(',');
  if(sel.dataset.wkSig !== sig){
    sel.dataset.wkSig = sig;
    sel.innerHTML = '<option value="ALL">Tất cả tuần</option>' + ws.map(w => '<option value="' + w + '">Tuần ' + w + '</option>').join('');
  }
  sel.value = (prev !== 'ALL' && set.has(+prev)) ? prev : 'ALL';
}

function renderResults(animateTiles = true){
  const e = cur(); if(!e) return;
  const total = S.view.length;

  const qb = $('quickBanner');
  if(S.quick && (S.prevSearch || UI.activeOptPreview)){
    qb.hidden = false;
    $('quickBannerText').textContent = 'Đang xem: ' + (S.quickLabel || 'Xem nhanh mã lớp');
    $('applyOptPreviewBtn').hidden = !UI.activeOptPreview;
    $('backPrevBtn').hidden = !S.prevSearch;
    if(S.prevSearch){
      $('backPrevBtn').textContent = '← Quay lại ' + S.prevSearch.view.length.toLocaleString('vi-VN') + ' kết quả';
    }
  } else {
    qb.hidden = true;
    $('applyOptPreviewBtn').hidden = true;
  }
  if(Bus.updateLockBanner) Bus.updateLockBanner();

  $('sortSelect').value = S.sortKey;
  $('pageBtn').textContent = (S.idx + 1).toLocaleString('vi-VN') + ' / ' + total.toLocaleString('vi-VN');
  $('btnFirst').disabled = (S.idx <= 0);
  $('btnPrev').disabled = (S.idx <= 0);
  $('btnNext').disabled = (S.idx >= total - 1);
  renderTotalCountBadge();

  const m = e.m;
  $('metricPills').innerHTML =
    '<span class="m-item score tnum">Điểm <strong>' + e.score + '/100</strong></span>' +
    '<span class="m-item tnum"><strong>' + m.days + ' ngày</strong>' + (m.freeDays.length ? ' <span class="m-hide-mob">(Nghỉ ' + m.freeDays.join(', ') + ')</span>' : '') + '</span>' +
    '<span class="m-item ' + (m.gap === 0 ? 'good' : '') + ' tnum">Trống <strong>' + (m.gap / 60).toFixed(1) + 'g</strong></span>' +
    '<span class="m-item m-hide-mob tnum">Tiết 1: <strong>' + m.early + '</strong> · Muộn: <strong>' + m.late + '</strong></span>' +
    '<span class="m-item m-hide-mob ' + ((m.walkN + m.fresh) > 0 ? 'warn' : 'good') + ' tnum">Lưu ý: <strong>' + m.walkN + '</strong> chạy tòa · <strong>' + m.fresh + '</strong> K' + S.maxK + '</span>';

  const nt = $('noTimeStrip');
  const ntList = (e.allOpts || e.opts).filter(o => !o.sessions || !o.sessions.length);
  if(ntList.length){
    nt.hidden = false;
    const hasRes = ntList.some(o => o.isReserve);
    nt.innerHTML = '<strong style="color:var(--purple)">' + (hasRes ? 'Chưa cố định lịch / Bảo lưu TN:' : 'Lớp chưa có lịch cố định / Linh hoạt:') + '</strong>' +
      ntList.map(o => {
        const tag = o.isReserve ? ' · Bảo lưu' : (o.isTN ? ' · TN linh hoạt' : '');
        return '<button type="button" class="notime-pill' + (o.isReserve ? ' reserve' : '') + '" data-act="copy" data-text="' + esc(o.maLop) + '" data-msg="Đã chép mã ' + esc(o.maLop) + ' (' + esc(o.hp) + tag + ')">' +
          esc(o.hp) + ' <span class="mono" style="color:' + (o.isReserve ? 'var(--green)' : 'var(--blue)') + '">(' + esc(o.maLop) + tag + ')</span></button>';
      }).join('');
  } else {
    nt.hidden = true;
  }

  const rib = $('alertRibbon');
  const warnings = []; let hasClash = false;
  for(let i = 0; i < e.sessions.length; i++){
    for(let j = i + 1; j < e.sessions.length; j++){
      const a = e.sessions[i], b = e.sessions[j];
      if(a.thu === b.thu && a.start < b.end && b.start < a.end && a.reg !== b.reg && weeksOverlap(a.weeks, b.weeks)){
        hasClash = true;
        warnings.push('Trùng giờ ' + DAY_S[a.thu] + ' ' + fmtMin(Math.max(a.start, b.start)) + '–' + fmtMin(Math.min(a.end, b.end)) + ': ' + a.hp + ' ↔ ' + b.hp);
      }
    }
  }
  e.routing.alerts.forEach(a => {
    warnings.push((a.urgent ? 'Gấp · ' : 'Hơi xa · ') + DAY_S[a.thu] + ': ' + a.fromHp + ' (' + a.from + ') → ' + a.toHp + ' (' + a.to + '), nghỉ ' + a.gap + 'p / ~' + a.m + 'm (~' + a.min + 'p đi bộ)');
  });
  if(warnings.length){
    rib.hidden = false;
    rib.classList.toggle('bad', hasClash);
    rib.innerHTML = '<span>' + warnings.slice(0, 2).map(esc).join(' &nbsp;|&nbsp; ') + (warnings.length > 2 ? ' (+' + (warnings.length - 2) + ' cảnh báo)' : '') + '</span>';
  } else {
    rib.hidden = true;
  }

  populateWeeks();
  renderCalendar(animateTiles);
}

function fmtDurShort(mins){
  const h = Math.floor(mins / 60), m = mins % 60;
  if(!h) return m + 'p';
  return m ? (h + 'g' + pad2(m)) : (h + 'g');
}

function layoutDayItems(list, maxSideBySide){
  const packed = pack(list);
  if(maxSideBySide >= 99) return packed.map(it => Object.assign({kind:'single'}, it));
  // Partition packed items into connected overlapping time groups
  const groups = [];
  let curGrp = [], curEnd = -1;
  packed.forEach(it => {
    if(curGrp.length && it.s.start >= curEnd){ groups.push(curGrp); curGrp = []; }
    curGrp.push(it);
    curEnd = Math.max(curEnd, it.s.end);
  });
  if(curGrp.length) groups.push(curGrp);

  const out = [];
  groups.forEach(gr => {
    const maxN = gr[0].n;
    if(maxN <= maxSideBySide){
      gr.forEach(it => out.push(Object.assign({kind:'single'}, it)));
    } else {
      let minS = gr[0].s.start, maxE = gr[0].s.end, anyClash = false;
      gr.forEach(it => {
        if(it.s.start < minS) minS = it.s.start;
        if(it.s.end > maxE) maxE = it.s.end;
        if(it.clash) anyClash = true;
      });
      out.push({kind:'cluster', start:minS, end:maxE, items:gr.map(it => it.s), clash:anyClash});
    }
  });
  return out;
}

/* Mobile Day-View Card Timeline (Apple Calendar iOS style + swipe gesture!) */
function renderMobileDayView(sess, days){
  const strip = $('mobileDayPills'), listEl = $('mobileDayList');
  if(!strip || !listEl) return;
  const mode = (S.calViewMode === 'week' || S.calViewMode === '3day') ? S.calViewMode : 'day';
  document.body.setAttribute('data-cal-view', mode);

  const seg = $('calModeSeg');
  if(seg){
    seg.querySelectorAll('button[data-mode]').forEach(b => b.classList.toggle('on', b.dataset.mode === mode));
    updateSegThumb(seg, true);
  }

  if(!days.includes(S.mobileDay)) S.mobileDay = days.find(d => sess.some(s => s.thu === d)) || days[0];

  strip.innerHTML = days.map(d => {
    const cnt = sess.filter(s => s.thu === d).length;
    return '<button type="button" class="mday-btn ' + (S.mobileDay === d ? 'on ' : '') + (cnt === 0 ? 'free' : '') + '" data-act="mobileDay" data-d="' + d + '">' +
      '<span>' + DAY_S[d] + '</span><i class="mday-dot"></i></button>';
  }).join('');

  const daySess = sess.filter(s => s.thu === S.mobileDay).sort((a, b) => a.start - b.start);
  const dayBusy = S.busy.filter(b => b.thu === S.mobileDay).sort((a, b) => a.start - b.start);
  const D = S.disp;

  let cards = '';
  dayBusy.forEach(b => {
    cards += '<div class="mday-busy"><strong>' + esc(b.label || 'Lịch bận cá nhân') + '</strong> · ' + fmtMin(b.start) + '–' + fmtMin(b.end) + '</div>';
  });

  if(!daySess.length){
    cards += '<div class="mday-empty"><strong>' + DAY_F[S.mobileDay] + '</strong> — Trống lịch cả ngày.<br><span style="font-size:12.5px">Vuốt sang trái/phải hoặc chọn thứ bên trên để xem ngày khác.</span></div>';
  } else {
    let addedLunch = false;
    const hasAm = daySess.some(s => s.start < 720);
    const hasPm = daySess.some(s => s.start >= 720);

    daySess.forEach((s, idx) => {
      if(hasAm && hasPm && !addedLunch && s.start >= 720){
        addedLunch = true;
        cards += '<div class="mday-lunch">Nghỉ trưa · 11:45 – 12:30</div>';
      }
      const evIdx = UI.calSessions.indexOf(s);
      const badges = [];
      if(D.warnTags && s.fresh) badges.push('<span class="ev-warn-tag fresh">K' + S.maxK + '</span>');
      if(D.warnTags && s.notOpenReg) badges.push('<span class="ev-warn-tag reg">' + (s.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>');
      if(D.type) badges.push('<span class="ev-type">' + esc(s.loai) + '</span>');
      const wTag = shortWeekTag(s.weeks);
      const cls = ['mday-card', s.locked ? 'locked' : '', UI.optPreviewDiffCodes.has(s.reg) ? 'opt-diff' : ''].filter(Boolean).join(' ');
      cards += '<div class="mday-row" style="animation-delay:' + (idx * 22) + 'ms">' +
        '<div class="mday-timecol tnum">' +
          '<strong>' + fmtMin(s.start) + '</strong>' +
          '<span>' + fmtMin(s.end) + '</span>' +
          '<em>' + fmtDurShort(s.end - s.start) + '</em>' +
        '</div>' +
        '<button type="button" class="' + cls + '" data-ev="' + evIdx + '" data-reg="' + esc(s.reg) + '" style="--h:' + hueFor(s.hp, s.loai) + '">' +
          '<div class="mday-top"><span class="mday-title">' + (s.locked ? '• ' : '') + esc(s.ten) + '</span><span class="ev-badges">' + badges.join('') + '</span></div>' +
          '<div class="mday-meta">' +
            '<span class="mday-pill">' + esc(s.phong || 'Chưa xếp phòng') + '</span>' +
            '<span class="mday-pill mono">' + esc(s.maLop) + '</span>' +
            '<span style="font-weight:600">' + esc(s.hp) + '</span>' +
            (wTag ? '<span>· ' + esc(wTag) + '</span>' : '') +
          '</div>' +
          (D.note && s.ghiChu ? '<div style="font-size:12px;opacity:.8;font-style:italic">' + esc(s.ghiChu) + '</div>' : '') +
        '</button>' +
      '</div>';
    });
  }
  listEl.innerHTML = cards;
}

function sessionForWeek(s, wNum){
  if(!s.subSlots || s.subSlots.length <= 1) return s;
  const hit = s.subSlots.find(ss => ss.weeks && ss.weeks.includes(wNum));
  if(!hit) return s;
  return Object.assign({}, s, {phong:hit.phong || s.phong, zone:hit.zone || s.zone});
}

function renderCalendar(animateTiles = true){
  const e = cur(); if(!e) return;
  hideTooltip();
  const wk = $('weekSelect').value;
  const sess = wk === 'ALL'
    ? e.sessions
    : e.sessions.filter(s => !s.weeks.size || s.weeks.has(+wk)).map(s => sessionForWeek(s, +wk));
  UI.calSessions = sess;
  UI.calClusters = [];

  const isMob = isMobileViewport();
  const mode = (S.calViewMode === 'week' || S.calViewMode === '3day') ? S.calViewMode : 'day';
  const is3Day = isMob && mode === '3day';
  const isMobWeek = isMob && mode === 'week';

  const hasSun = sess.some(s => s.thu === 8) || S.busy.some(b => b.thu === 8);
  const days = hasSun ? [2,3,4,5,6,7,8] : [2,3,4,5,6,7];
  const T0 = 390; let T1 = 1065;
  sess.forEach(s => { if(s.end + 20 > T1) T1 = s.end + 20; });
  S.busy.forEach(b => { if(b.end + 20 > T1) T1 = b.end + 20; });

  const timeColW = is3Day ? 38 : (isMobWeek ? 34 : 68);
  const PX = (is3Day ? 0.88 : (isMobWeek ? 0.78 : 1.02)) * (S.disp.zoom / 100);
  const H = Math.round((T1 - T0) * PX);
  UI.calGeo = {T0, T1, PX, days};

  const innerEl = document.querySelector('#calViewport .cal-inner');
  let tpl = timeColW + 'px repeat(' + days.length + ',minmax(0,1fr))';
  if(is3Day){
    const vp = $('calViewport');
    const vpW = (vp && vp.clientWidth > 200) ? vp.clientWidth : Math.max(320, window.innerWidth - 12);
    const dayW = Math.max(106, Math.floor((vpW - timeColW) / 3));
    tpl = timeColW + 'px repeat(' + days.length + ',' + dayW + 'px)';
    if(innerEl) innerEl.style.width = (timeColW + days.length * dayW) + 'px';
  } else {
    if(innerEl) innerEl.style.width = '';
  }

  const busyDays = new Set(sess.map(s => s.thu));
  const hd = $('calHeader');
  hd.style.gridTemplateColumns = tpl;
  hd.innerHTML = '<div class="cal-hcell cal-corner" style="color:var(--text-3);font-size:' + (isMob ? '10px' : '12px') + '">' + (isMob ? 'Giờ' : 'Tiết') + '</div>' +
    days.map(d => {
      const dt = wk !== 'ALL' ? weekDate(d, +wk) : null;
      return '<div class="cal-hcell ' + (busyDays.has(d) ? '' : 'free') + '">' +
        '<span class="day-full">' + DAY_F[d] + '</span><span class="day-short">' + (is3Day ? DAY_F[d] : DAY_S[d]) + '</span>' +
        (dt ? '<small>' + pad2(dt.getDate()) + '/' + pad2(dt.getMonth() + 1) + '</small>' : (!busyDays.has(d) ? '<small>Nghỉ</small>' : '')) + '</div>';
    }).join('');

  const per = PERIODS.filter(p => p[1] >= T0 && p[1] <= T1 - 15);
  const lt = Math.round((705 - T0) * PX), lh = Math.round(45 * PX);

  let html = '<div class="time-col" style="height:' + H + 'px">' +
    per.map(p => '<div class="t-tick tnum" style="top:' + Math.round((p[1] - T0) * PX) + 'px">' + fmtMin(p[1]) + '<span>T' + p[0] + '</span></div>').join('') +
  '</div>';

  const D = S.disp;
  let animIdx = 0;
  const gutter = isMobWeek ? 1.5 : (is3Day ? 2.5 : 4);
  const maxSide = isMobWeek ? 1 : (is3Day ? 2 : 99);

  days.forEach(d => {
    html += '<div class="day-col" data-day="' + d + '" style="height:' + H + 'px">' +
      per.map(p => '<div class="g-line" style="top:' + Math.round((p[1] - T0) * PX) + 'px"></div>').join('') +
      '<div class="lunch-row" style="top:' + lt + 'px;height:' + lh + 'px"></div>';

    if(S.rest.has(d + '-S')){
      html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-S" title="Nhấn để bỏ nghỉ sáng ' + DAY_F[d] + '" style="top:0;height:' + lt + 'px"><span>' + (isMobWeek ? 'Nghỉ' : 'Nghỉ sáng') + '</span></div>';
    } else {
      html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-S" title="Nhấn để chặn nghỉ sáng ' + DAY_F[d] + '" style="top:0;height:' + lt + 'px"><span>+ Nghỉ sáng</span></div>';
    }
    const cTop = lt + lh, cH = Math.round((Math.min(EVENING_START, T1) - 750) * PX);
    if(S.rest.has(d + '-C')){
      html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-C" title="Nhấn để bỏ nghỉ chiều ' + DAY_F[d] + '" style="top:' + cTop + 'px;height:' + cH + 'px"><span>' + (isMobWeek ? 'Nghỉ' : 'Nghỉ chiều') + '</span></div>';
    } else {
      html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-C" title="Nhấn để chặn nghỉ chiều ' + DAY_F[d] + '" style="top:' + cTop + 'px;height:' + cH + 'px"><span>+ Nghỉ chiều</span></div>';
    }
    if(T1 > EVENING_START + 10){
      const eTop = Math.round((EVENING_START - T0) * PX), eH = H - eTop;
      if(S.rest.has(d + '-T')){
        html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-T" title="Nhấn để bỏ nghỉ tối ' + DAY_F[d] + '" style="top:' + eTop + 'px;height:' + eH + 'px"><span>' + (isMobWeek ? 'Nghỉ' : 'Nghỉ tối') + '</span></div>';
      } else {
        html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-T" title="Nhấn để chặn nghỉ tối ' + DAY_F[d] + '" style="top:' + eTop + 'px;height:' + eH + 'px"><span>+ Nghỉ tối</span></div>';
      }
    }

    S.busy.filter(b => b.thu === d).forEach(b => {
      html += '<div class="busy-tile" style="top:' + Math.round((b.start - T0) * PX) + 'px;height:' + Math.max(22, Math.round((b.end - b.start) * PX)) + 'px">' +
        '<strong>' + esc(b.label || 'Bận') + '</strong>' + (isMobWeek ? '' : (' · ' + fmtMin(b.start) + '–' + fmtMin(b.end))) + '</div>';
    });

    layoutDayItems(sess.filter(s => s.thu === d), maxSide).forEach(it => {
      if(it.kind === 'cluster'){
        const cIdx = UI.calClusters.length;
        UI.calClusters.push({thu:d, start:it.start, end:it.end, items:it.items, clash:it.clash});
        const top = Math.round((it.start - T0) * PX);
        const h = Math.max(isMobWeek ? 54 : 68, Math.round((it.end - it.start) * PX) - 3);
        const maxRows = h >= 145 ? 4 : (h >= 105 ? 3 : 2);
        const shown = it.items.slice(0, maxRows);
        const extra = it.items.length - shown.length;
        const rowsHtml = shown.map(s => {
          const wt = shortWeekTag(s.weeks);
          return '<div class="cl-row" style="--h:' + hueFor(s.hp, s.loai) + '">' +
            '<span class="cl-code">' + esc(s.hp) + '</span>' +
            (is3Day
              ? '<span class="cl-sub">' + esc(wt || s.phong || s.loai) + '</span>'
              : (wt ? '<span class="cl-sub">' + esc(wt) + '</span>' : '')) +
          '</div>';
        }).join('') + (extra > 0 ? '<div class="cl-more">+' + extra + ' môn nữa</div>' : '');

        const delay = animateTiles ? (Math.min(animIdx++, 6) * 8) + 'ms' : '0ms';
        const animStyle = animateTiles ? '' : 'animation:none;';
        html += '<button type="button" class="ev-cluster' + (it.clash ? ' clash' : '') + '" data-cluster="' + cIdx + '" style="' + animStyle + '--d:' + delay + ';top:' + top + 'px;height:' + h + 'px;left:' + gutter + 'px;right:' + gutter + 'px">' +
          '<div class="cl-head"><span>' + it.items.length + ' lớp</span><span class="cl-tag">' + (it.clash ? 'Trùng!' : 'Xen kẽ') + '</span></div>' +
          '<div class="cl-list">' + rowsHtml + '</div>' +
        '</button>';
        return;
      }

      const s = it.s;
      const top = Math.round((s.start - T0) * PX);
      const h = Math.max(isMobWeek ? 30 : 38, Math.round((s.end - s.start) * PX) - 2);
      const w = 100 / it.n;
      const wTag = shortWeekTag(s.weeks);
      const narrowSplit = is3Day && it.n >= 2;
      const subParts = [];
      if(isMobWeek || narrowSplit){
        if(D.room) subParts.push(s.phong || 'TBA');
        if(wTag) subParts.push(wTag);
      } else {
        if(D.time) subParts.push(fmtMin(s.start) + '–' + fmtMin(s.end));
        if(D.room) subParts.push(s.phong || 'Chưa xếp');
        if((D.weeks || it.n > 1) && wTag) subParts.push(wTag);
      }

      const delay = animateTiles ? (Math.min(animIdx++, 6) * 8) + 'ms' : '0ms';
      const animStyle = animateTiles ? '' : 'animation:none;';

      const showFresh = !!(D.warnTags && s.fresh);
      const showReg = !!(D.warnTags && s.notOpenReg);
      const badges = [];
      if(showFresh) badges.push('<span class="ev-warn-tag fresh">K' + S.maxK + '</span>');
      if(showReg) badges.push('<span class="ev-warn-tag reg">' + (s.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>');
      if(D.type) badges.push('<span class="ev-type">' + esc(s.loai) + '</span>');

      const tileCls = [
        'ev-tile',
        narrowSplit ? 'narrow-split' : '',
        s.locked ? 'locked' : '',
        it.clash ? 'clash' : '',
        showFresh ? 'warn-fresh' : (showReg ? 'warn-reg' : ''),
        UI.lastSwappedCode && s.reg === UI.lastSwappedCode ? 'just-swapped' : '',
        UI.optPreviewDiffCodes.has(s.reg) ? 'opt-diff' : ''
      ].filter(Boolean).join(' ');

      const footText = (isMobWeek || narrowSplit)
        ? (D.hp ? esc(s.hp) : (D.code ? esc(s.maLop) : ''))
        : ((D.code ? esc(s.maLop) : '') + (D.code && D.hp ? ' · ' : '') + (D.hp ? esc(s.hp) : ''));

      html += '<button type="button" class="' + tileCls + '" data-ev="' + UI.calSessions.indexOf(s) + '" data-reg="' + esc(s.reg) + '" style="' + animStyle + '--d:' + delay + ';--h:' + hueFor(s.hp, s.loai) + ';top:' + top + 'px;height:' + h + 'px;left:calc(' + (it.col * w) + '% + ' + gutter + 'px);width:calc(' + w + '% - ' + (gutter * 2) + 'px)">' +
        '<span class="ev-title"' + (h < (isMobWeek ? 56 : 82) ? ' style="-webkit-line-clamp:2"' : '') + '>' + (s.locked ? '• ' : '') + esc(s.ten) + '</span>' +
        (subParts.length && (!isMobWeek || h >= 48) ? '<span class="ev-sub tnum">' + esc(subParts.join(' · ')) + '</span>' : '') +
        (!isMob && D.note && s.ghiChu && h >= 90 ? '<span class="ev-note">' + esc(s.ghiChu) + '</span>' : '') +
        ((footText || (!isMobWeek && !narrowSplit && badges.length)) && h >= (isMobWeek ? 64 : 52) ? '<span class="ev-foot"><span>' + footText + '</span>' + (badges.length ? '<span class="ev-badges">' + badges.join('') + '</span>' : '') + '</span>' : '') +
      '</button>';
    });
    html += '</div>';
  });

  // Single centered full-span lunch label (sticks nicely even when horizontally scrolling 3-day mode!)
  html += '<div class="lunch-overlay" style="left:' + timeColW + 'px;top:' + lt + 'px;height:' + lh + 'px"><span>Nghỉ trưa · 11:45 – 12:30</span></div>';

  const body = $('calBody');
  body.style.gridTemplateColumns = tpl;
  body.style.height = H + 'px';
  body.innerHTML = html;
  if(UI.calGlideDir !== 0){
    const cls = UI.calGlideDir > 0 ? 'glide-next' : 'glide-prev';
    UI.calGlideDir = 0;
    body.classList.remove('glide-next','glide-prev');
    void body.offsetWidth;
    body.classList.add(cls);
  }

  renderMobileDayView(sess, days);
}

function goPage(nextIdx){
  if(!S.view.length) return;
  const clamped = Math.max(0, Math.min(S.view.length - 1, nextIdx));
  if(clamped === S.idx) return;
  UI.calGlideDir = clamped > S.idx ? 1 : -1;
  S.idx = clamped;
  renderResults(true);
}

TKB.calendar = {
  weekDate, pack, layoutDayItems, formatBigVi, renderTotalCountBadge, populateWeeks, renderResults, renderMobileDayView, renderCalendar, goPage
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
