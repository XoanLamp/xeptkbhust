/* ==========================================================================
   CALENDAR VIEW: DESKTOP WEEK GRID + MOBILE SWIPE DAY-VIEW + EXACT COUNT BADGE
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, cur, hueFor } = TKB.state;
const { DAY_S, DAY_F, PERIODS, EVENING_START, esc, pad2, fmtMin, weeksOverlap, shortWeekTag } = TKB.utils;
const { hideTooltip } = TKB.motion;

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
  btn.classList.toggle('counting', !!S.exactCounting);
  if(S.quick){
    btn.textContent = 'Xem nhanh';
    return;
  }
  if(S.complete){
    btn.textContent = 'Đủ ' + loaded.toLocaleString('vi-VN') + ' phương án';
    return;
  }
  if(S.exactCounting){
    btn.textContent = 'Đang đếm tổng số… (tải ' + loaded.toLocaleString('vi-VN') + ')';
    return;
  }
  if(S.exactTotal != null){
    const pref = S.exactCapped ? '> ' : 'Tổng ';
    btn.textContent = pref + formatBigVi(S.exactTotal) + ' phương án · duyệt top ' + loaded.toLocaleString('vi-VN');
    return;
  }
  btn.textContent = loaded.toLocaleString('vi-VN') + '+ phương án';
}

function populateWeeks(){
  const e = cur(), sel = $('weekSelect'), prev = sel.value, set = new Set();
  e.sessions.forEach(s => s.weeks.forEach(w => set.add(w)));
  const ws = Array.from(set).sort((a, b) => a - b);
  sel.innerHTML = '<option value="ALL">Tất cả tuần</option>' + ws.map(w => '<option value="' + w + '">Tuần ' + w + '</option>').join('');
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
    '<span class="m-item tnum">Lên trường <strong>' + m.days + ' ngày</strong>' + (m.freeDays.length ? ' (Nghỉ ' + m.freeDays.join(', ') + ')' : '') + '</span>' +
    '<span class="m-item ' + (m.gap === 0 ? 'good' : '') + ' tnum">Trống <strong>' + (m.gap / 60).toFixed(1) + 'g</strong></span>' +
    '<span class="m-item tnum">Tiết 1: <strong>' + m.early + '</strong> · Muộn: <strong>' + m.late + '</strong></span>' +
    '<span class="m-item ' + ((m.walkN + m.fresh) > 0 ? 'warn' : 'good') + ' tnum">Lưu ý: <strong>' + m.walkN + '</strong> chạy tòa · <strong>' + m.fresh + '</strong> K' + S.maxK + '</span>';

  const nt = $('noTimeStrip');
  const ntList = (e.allOpts || e.opts).filter(o => !o.sessions || !o.sessions.length);
  if(ntList.length){
    nt.hidden = false;
    nt.innerHTML = '<strong style="color:var(--purple)">Học phần không cố định giờ:</strong>' +
      ntList.map(o => '<button type="button" class="notime-pill" data-act="copy" data-text="' + esc(o.maLop) + '" data-msg="Đã chép mã ' + esc(o.maLop) + ' (' + esc(o.hp) + ')">' + esc(o.hp) + ' <span class="mono" style="color:var(--blue)">(' + esc(o.maLop) + ')</span></button>').join('');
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

/* Mobile Day-View Card Timeline (T2..CN with swipe gesture!) */
function renderMobileDayView(sess, days){
  const strip = $('mobileDayPills'), listEl = $('mobileDayList'), modeBtn = $('calViewModeBtn');
  if(!strip || !listEl) return;
  document.body.setAttribute('data-cal-view', S.calViewMode || 'day');
  if(modeBtn) modeBtn.textContent = (S.calViewMode === 'week') ? 'Theo ngày' : 'Cả tuần';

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
    cards += '<div class="mday-empty"><strong>' + DAY_F[S.mobileDay] + '</strong> không có tiết học nào.<br><span style="font-size:12.5px">Vuốt sang trái/phải để xem các ngày khác.</span></div>';
  } else {
    cards += daySess.map((s, idx) => {
      const evIdx = UI.calSessions.indexOf(s);
      const badges = [];
      if(D.warnTags && s.fresh) badges.push('<span class="ev-warn-tag fresh">K' + S.maxK + '</span>');
      if(D.warnTags && s.notOpenReg) badges.push('<span class="ev-warn-tag reg">' + (s.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>');
      if(D.type) badges.push('<span class="ev-type">' + esc(s.loai) + '</span>');
      const wTag = shortWeekTag(s.weeks);
      const cls = ['mday-card', s.locked ? 'locked' : '', UI.optPreviewDiffCodes.has(s.reg) ? 'opt-diff' : ''].filter(Boolean).join(' ');
      return '<button type="button" class="' + cls + '" data-ev="' + evIdx + '" data-reg="' + esc(s.reg) + '" style="--h:' + hueFor(s.hp, s.loai) + ';animation-delay:' + (idx * 25) + 'ms">' +
        '<div class="mday-top"><span class="tnum">' + fmtMin(s.start) + ' – ' + fmtMin(s.end) + (wTag ? ' · ' + esc(wTag) : '') + '</span><span class="ev-badges">' + badges.join('') + '</span></div>' +
        '<div class="mday-title">' + (s.locked ? '• ' : '') + esc(s.ten) + '</div>' +
        '<div class="mday-meta">' +
          '<span class="mono" style="font-weight:700">' + esc(s.maLop) + '</span>' +
          '<span>' + esc(s.hp) + '</span>' +
          '<span>Phòng: <strong>' + esc(s.phong || 'TBA') + '</strong></span>' +
        '</div>' +
        (D.note && s.ghiChu ? '<div style="font-size:12px;opacity:.8;font-style:italic">' + esc(s.ghiChu) + '</div>' : '') +
      '</button>';
    }).join('');
  }
  listEl.innerHTML = cards;
}

function renderCalendar(animateTiles = true){
  const e = cur(); if(!e) return;
  hideTooltip();
  const wk = $('weekSelect').value;
  const sess = wk === 'ALL' ? e.sessions : e.sessions.filter(s => !s.weeks.size || s.weeks.has(+wk));
  UI.calSessions = sess;

  const hasSun = sess.some(s => s.thu === 8) || S.busy.some(b => b.thu === 8);
  const days = hasSun ? [2,3,4,5,6,7,8] : [2,3,4,5,6,7];
  const T0 = 390; let T1 = 1065;
  sess.forEach(s => { if(s.end + 18 > T1) T1 = s.end + 18; });
  S.busy.forEach(b => { if(b.end + 18 > T1) T1 = b.end + 18; });

  const PX = 1.02 * (S.disp.zoom / 100);
  const H = Math.round((T1 - T0) * PX);
  UI.calGeo = {T0, T1, PX, days};
  const tpl = '68px repeat(' + days.length + ',minmax(0,1fr))';
  const busyDays = new Set(sess.map(s => s.thu));

  const hd = $('calHeader');
  hd.style.gridTemplateColumns = tpl;
  hd.innerHTML = '<div class="cal-hcell" style="color:var(--text-3);font-size:12px">Tiết</div>' +
    days.map(d => {
      const dt = wk !== 'ALL' ? weekDate(d, +wk) : null;
      return '<div class="cal-hcell ' + (busyDays.has(d) ? '' : 'free') + '">' + DAY_F[d] +
        (dt ? '<small>' + pad2(dt.getDate()) + '/' + pad2(dt.getMonth() + 1) + '</small>' : (!busyDays.has(d) ? '<small>Nghỉ</small>' : '')) + '</div>';
    }).join('');

  const per = PERIODS.filter(p => p[1] >= T0 && p[1] <= T1 - 15);
  const lt = Math.round((705 - T0) * PX), lh = Math.round(45 * PX);

  let html = '<div class="time-col" style="height:' + H + 'px">' +
    per.map(p => '<div class="t-tick tnum" style="top:' + Math.round((p[1] - T0) * PX) + 'px">' + fmtMin(p[1]) + '<span>T' + p[0] + '</span></div>').join('') +
  '</div>';

  const D = S.disp;
  let animIdx = 0;
  days.forEach(d => {
    html += '<div class="day-col" data-day="' + d + '" style="height:' + H + 'px">' +
      per.map(p => '<div class="g-line" style="top:' + Math.round((p[1] - T0) * PX) + 'px"></div>').join('') +
      '<div class="lunch-row" style="top:' + lt + 'px;height:' + lh + 'px">Nghỉ trưa 11:45 – 12:30</div>';

    if(S.rest.has(d + '-S')){
      html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-S" title="Nhấn để bỏ nghỉ sáng ' + DAY_F[d] + '" style="top:0;height:' + lt + 'px"><span>Nghỉ sáng</span></div>';
    } else {
      html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-S" title="Nhấn để chặn nghỉ sáng ' + DAY_F[d] + '" style="top:0;height:' + lt + 'px"><span>+ Nghỉ sáng</span></div>';
    }
    const cTop = lt + lh, cH = Math.round((Math.min(EVENING_START, T1) - 750) * PX);
    if(S.rest.has(d + '-C')){
      html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-C" title="Nhấn để bỏ nghỉ chiều ' + DAY_F[d] + '" style="top:' + cTop + 'px;height:' + cH + 'px"><span>Nghỉ chiều</span></div>';
    } else {
      html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-C" title="Nhấn để chặn nghỉ chiều ' + DAY_F[d] + '" style="top:' + cTop + 'px;height:' + cH + 'px"><span>+ Nghỉ chiều</span></div>';
    }
    if(T1 > EVENING_START + 10){
      const eTop = Math.round((EVENING_START - T0) * PX), eH = H - eTop;
      if(S.rest.has(d + '-T')){
        html += '<div class="rest-band" data-act="calToggleRest" data-key="' + d + '-T" title="Nhấn để bỏ nghỉ tối ' + DAY_F[d] + '" style="top:' + eTop + 'px;height:' + eH + 'px"><span>Nghỉ tối</span></div>';
      } else {
        html += '<div class="rest-slot" data-act="calToggleRest" data-key="' + d + '-T" title="Nhấn để chặn nghỉ tối ' + DAY_F[d] + '" style="top:' + eTop + 'px;height:' + eH + 'px"><span>+ Nghỉ tối</span></div>';
      }
    }

    S.busy.filter(b => b.thu === d).forEach(b => {
      html += '<div class="busy-tile" style="top:' + Math.round((b.start - T0) * PX) + 'px;height:' + Math.max(24, Math.round((b.end - b.start) * PX)) + 'px">' +
        '<strong>' + esc(b.label || 'Lịch bận') + '</strong> · ' + fmtMin(b.start) + '–' + fmtMin(b.end) + '</div>';
    });

    pack(sess.filter(s => s.thu === d)).forEach(it => {
      const s = it.s;
      const top = Math.round((s.start - T0) * PX);
      const h = Math.max(38, Math.round((s.end - s.start) * PX) - 2);
      const w = 100 / it.n;
      const subParts = [];
      if(D.time) subParts.push(fmtMin(s.start) + '–' + fmtMin(s.end));
      if(D.room) subParts.push(s.phong || 'Chưa xếp');
      const wTag = shortWeekTag(s.weeks);
      if((D.weeks || it.n > 1) && wTag) subParts.push(wTag);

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
        s.locked ? 'locked' : '',
        it.clash ? 'clash' : '',
        showFresh ? 'warn-fresh' : (showReg ? 'warn-reg' : ''),
        UI.lastSwappedCode && s.reg === UI.lastSwappedCode ? 'just-swapped' : '',
        UI.optPreviewDiffCodes.has(s.reg) ? 'opt-diff' : ''
      ].filter(Boolean).join(' ');

      html += '<button type="button" class="' + tileCls + '" data-ev="' + UI.calSessions.indexOf(s) + '" data-reg="' + esc(s.reg) + '" style="' + animStyle + '--d:' + delay + ';--h:' + hueFor(s.hp, s.loai) + ';top:' + top + 'px;height:' + h + 'px;left:calc(' + (it.col * w) + '% + 4px);width:calc(' + w + '% - 8px)">' +
        '<span class="ev-title"' + (h < 82 ? ' style="-webkit-line-clamp:1"' : '') + '>' + (s.locked ? '• ' : '') + esc(s.ten) + '</span>' +
        (subParts.length ? '<span class="ev-sub tnum">' + esc(subParts.join(' · ')) + '</span>' : '') +
        (D.note && s.ghiChu && h >= 90 ? '<span class="ev-note">' + esc(s.ghiChu) + '</span>' : '') +
        ((D.code || D.hp || badges.length) && h >= 52 ? '<span class="ev-foot"><span>' + (D.code ? esc(s.maLop) : '') + (D.code && D.hp ? ' · ' : '') + (D.hp ? esc(s.hp) : '') + '</span>' + (badges.length ? '<span class="ev-badges">' + badges.join('') + '</span>' : '') + '</span>' : '') +
      '</button>';
    });
    html += '</div>';
  });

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
  weekDate, pack, formatBigVi, renderTotalCountBadge, populateWeeks, renderResults, renderMobileDayView, renderCalendar, goPage
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
