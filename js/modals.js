/* ==========================================================================
   MODALS: INFO SHEET, CLASS INSPECTOR, MULTI-TIER CONFIG & K-OF-N GROUP
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, cur, hasData, hueFor, readCfg, getLocalDB } = TKB.state;
const {
  DAY_S, DAY_F, ZONES, EARLY_MAX, LATE_AFTER, FULL_RATIO,
  norm, esc, fmtMin, fmtNum, combNK, shortWeekTag
} = TKB.utils;
const { hierarchyCore, flatMain, formatRoomSummary } = TKB.solverCore;
const { toast, openSheet, closeSheet, updateSegThumb } = TKB.motion;
const { computeCompatibleSwaps, swapScheduleOption } = TKB.dragSwap;

/* Group rows of the same (thu, start, end) into 1 crisp schedule line (fixes rotating lab rooms!) */
function compactSchedLines(rows){
  const map = new Map(), list = [];
  rows.forEach(r => {
    if(r.start == null) return;
    const k = [r.thu, r.start, r.end].join('|');
    const wk = r.weeks instanceof Set ? Array.from(r.weeks) : (Array.isArray(r.weeks) ? r.weeks : []);
    let g = map.get(k);
    if(!g){
      g = {thu:r.thu, start:r.start, end:r.end, rooms:[], weeks:new Set()};
      map.set(k, g); list.push(g);
    }
    if(r.phong && !g.rooms.includes(r.phong)) g.rooms.push(r.phong);
    wk.forEach(w => g.weeks.add(w));
  });
  return list.map(g => {
    const rm = formatRoomSummary(g.rooms) || 'TBA';
    const wNote = g.rooms.length > 1 && g.weeks.size ? (' · ' + g.weeks.size + ' tuần') : '';
    return DAY_S[g.thu] + ' ' + fmtMin(g.start) + '–' + fmtMin(g.end) + ' · ' + esc(rm) + wNote;
  });
}

/* --- MODAL 1: THÔNG TIN VỀ THỜI KHÓA BIỂU + SIS CHECKLIST --- */
function getScheduleRows(){
  const e = cur(); if(!e) return [];
  const rows = [], seen = new Set();
  (e.allOpts || e.opts).forEach(o => {
    const by = {};
    o.rows.forEach(r => (by[r.maLop] = by[r.maLop] || []).push(r));
    Object.keys(by).forEach(code => {
      if(seen.has(code)) return; seen.add(code);
      const r0 = by[code][0];
      const schedLines = compactSchedLines(by[code]);
      const extraBadges = [r0.teachingType, r0.dotMo ? 'Đợt ' + r0.dotMo : ''].filter(Boolean).join(' · ');
      rows.push({
        code, primary:(code === o.maLop), hp:r0.hp, ten:r0.ten, loai:r0.loai,
        ghiChu:[r0.ghiChu, r0.chuY, extraBadges].filter(Boolean).join(' · '),
        sched:schedLines.length
          ? schedLines.join('<br>')
          : (o.isReserve
              ? '<span style="color:var(--green);font-weight:600">Bảo lưu TN (NULL giờ · miễn trùng lịch)</span>'
              : '<span style="color:var(--purple);font-weight:600">Không cố định giờ</span>')
      });
    });
  });
  rows.sort((a, b) => a.hp.localeCompare(b.hp) || a.code.localeCompare(b.code));
  return rows;
}

function updateSisProgress(rows){
  const done = rows.filter(r => S.sisDone.has(r.code)).length;
  $('sisProgLabel').textContent = done + ' / ' + rows.length + ' lớp đã đăng ký trên SIS';
}

function openInfoSheet(){
  const rows = getScheduleRows();
  if(!rows.length) return;
  $('infoTableBody').innerHTML = rows.map(r => {
    const done = S.sisDone.has(r.code);
    return '<tr class="' + (done ? 'done' : '') + '">' +
      '<td><input type="checkbox" name="sis-' + esc(r.code) + '" data-sis="' + esc(r.code) + '"' + (done ? ' checked' : '') + ' style="width:17px;height:17px;accent-color:var(--blue)" aria-label="Đã đăng ký ' + esc(r.code) + '"></td>' +
      '<td><button type="button" class="code-copy" data-act="copy" data-text="' + esc(r.code) + '" data-msg="Đã chép mã lớp ' + esc(r.code) + '">' + esc(r.code) +
      ' <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>' +
      (r.primary ? '' : '<div style="font-size:11.5px;color:var(--text-3);padding-left:8px">Lớp kèm tự gắn</div>') + '</td>' +
      '<td class="mono" style="font-weight:600">' + esc(r.hp) + '</td>' +
      '<td style="font-weight:500">' + esc(r.ten) + '</td>' +
      '<td><span class="count-pill">' + esc(r.loai) + '</span></td>' +
      '<td class="tnum" style="font-size:13px;color:var(--text-2);line-height:1.5">' + r.sched + '</td>' +
      '<td style="font-size:13px;color:var(--text-2)">' + esc(r.ghiChu || '—') + '</td>' +
    '</tr>';
  }).join('');
  updateSisProgress(rows);
  openSheet('sheet-info');
}

/* --- MODAL 2: CLASS INSPECTOR + LIVE CLASS SWAPPER --- */
let liveSwapState = null;

function openInspector(s){
  const e = cur(), opt = e && e.opts.find(o => o.maLop === s.reg);
  const locked = S.locked.has(s.reg);
  const weeks = Array.from(s.weeks).sort((a, b) => a - b);
  let wkHtml = '<div style="font-size:13.5px;color:var(--text-3)">Tất cả các tuần</div>';
  if(weeks.length){
    const w0 = weeks[0], w1 = Math.min(w0 + 20, Math.max(weeks[weeks.length - 1], w0 + 15));
    wkHtml = '<div class="wk-strip">' +
      Array.from({length:w1 - w0 + 1}, (_, i) => w0 + i).map(w => '<span class="wk-dot tnum ' + (s.weeks.has(w) ? 'on' : '') + '">' + w + '</span>').join('') +
    '</div>';
  }

  let capLine = '';
  if(s.sldk != null && s.slmax){
    capLine = '<div style="font-size:14px;margin-bottom:7px"><strong>Sĩ số:</strong> <span class="tnum">' + s.sldk + ' / ' + s.slmax + '</span>' + (s.sldk / s.slmax >= FULL_RATIO ? ' <span class="count-pill amber">Gần đầy</span>' : '') + '</div>';
  } else if(s.slmax){
    capLine = '<div style="font-size:14px;margin-bottom:7px"><strong>Sĩ số:</strong> <span class="tnum">Chưa có SLĐK (Max: ' + s.slmax + ')</span>' + (s.slmax < 45 ? ' <span class="count-pill amber">Lớp ít chỗ</span>' : '') + '</div>';
  }

  const metaBadges = [
    opt && opt.linkedParent ? '<span class="count-pill blue">Theo cụm LT ' + esc(opt.linkedParent) + '</span>' : '',
    s.teachingType ? '<span class="count-pill purple">' + esc(s.teachingType) + '</span>' : '',
    s.dotMo ? '<span class="count-pill">Đợt ' + esc(s.dotMo) + '</span>' : '',
    s.trangThai ? '<span class="count-pill ' + (s.notOpenReg ? 'amber' : 'green') + '">' + esc(s.trangThai) + '</span>' : '',
    s.fresh ? '<span class="count-pill red">K' + S.maxK + '</span>' : ''
  ].filter(Boolean).join(' ');

  let subSlotHtml = '';
  if(s.subSlots && s.subSlots.length > 1){
    subSlotHtml = '<div style="margin-top:12px">' +
      '<div style="font-size:12px;font-weight:600;color:var(--text-3);text-transform:uppercase;margin-bottom:6px">Lịch phòng luân phiên theo tuần (' + s.subSlots.length + ' buổi)</div>' +
      '<div class="ios-group">' +
        s.subSlots.map((ss, idx) =>
          '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding:8px 12px;' + (idx ? 'border-top:0.5px solid var(--sep);' : '') + 'font-size:13px">' +
            '<span class="tnum" style="font-weight:600;color:var(--blue)">Tuần ' + esc(ss.tuan || '?') + '</span>' +
            '<strong style="color:var(--text)">' + esc(ss.phong || 'TBA') + '</strong>' +
          '</div>'
        ).join('') +
      '</div></div>';
  }

  const swaps = opt ? computeCompatibleSwaps(opt, 12) : [];
  liveSwapState = {fromOpt:opt, swaps};
  let swapHtml = '';
  if(swaps.length){
    swapHtml = '<div style="margin-top:16px;padding-top:14px;border-top:0.5px solid var(--sep)">' +
      '<div class="ios-sec-head" style="padding-left:0"><span>Đổi nhanh sang lớp khác (khớp lịch hiện tại · ' + swaps.length + ')</span></div>' +
      '<div class="ios-group">' +
        swaps.map((sw, idx) => {
          const desc = sw.sessions.map(x => DAY_S[x.thu] + ' ' + fmtMin(x.start) + '–' + fmtMin(x.end) + ' · ' + (x.phong || 'TBA')).join(' | ');
          return '<div class="swap-item"><div style="min-width:0"><strong class="mono" style="font-size:13.5px;color:var(--blue)">' + esc(sw.maLop) + '</strong> <span class="tnum" style="font-size:13px">' + esc(desc) + '</span><div style="font-size:12px;color:var(--text-3)">' + esc(sw.rows[0].ghiChu || 'Toàn trường') + '</div></div>' +
          '<button class="btn btn-tinted btn-xs" data-act="liveSwap" data-idx="' + idx + '">Đổi ngay</button></div>';
        }).join('') +
      '</div></div>';
  }

  $('inspTitle').textContent = s.hp + ' — ' + s.ten;
  $('inspBody').innerHTML =
    '<div class="kv-grid">' +
      '<div class="kv-box"><small>Mã đăng ký SIS</small><strong class="mono">' + esc(s.reg) + (s.maLop !== s.reg ? ' (LT ' + esc(s.maLop) + ')' : '') + '</strong></div>' +
      '<div class="kv-box"><small>Loại lớp · CTĐT</small><strong>' + esc(s.loai) + ' · ' + esc(s.maQL) + '</strong></div>' +
      '<div class="kv-box"><small>Thời gian</small><strong class="tnum">' + DAY_F[s.thu] + ' · ' + fmtMin(s.start) + '–' + fmtMin(s.end) + '</strong></div>' +
      '<div class="kv-box"><small>Phòng · Khu vực</small><strong>' + esc(s.phong || 'Chưa xếp') + ' · ' + esc(ZONES[s.zone].n) + '</strong></div>' +
    '</div>' +
    (metaBadges ? '<div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">' + metaBadges + '</div>' : '') +
    capLine +
    '<div style="font-size:14px;margin-bottom:8px"><strong>Ghi chú:</strong> ' + esc(s.ghiChu || 'Toàn trường') + (s.chuY ? '<div style="color:var(--amber);margin-top:3px"><strong>Chú ý:</strong> ' + esc(s.chuY) + '</div>' : '') + '</div>' +
    '<div style="font-size:12px;font-weight:600;color:var(--text-3);text-transform:uppercase">Tuần học (' + esc(s.tuan || 'Tất cả') + ')</div>' + wkHtml +
    subSlotHtml +
    swapHtml;

  $('inspFoot').innerHTML =
    '<button class="btn btn-quiet btn-sm" data-act="copy" data-text="' + esc(s.reg) + '" data-msg="Đã chép mã ' + esc(s.reg) + '">Chép mã ' + esc(s.reg) + '</button>' +
    '<div style="display:flex;gap:8px">' +
      '<button class="btn ' + (locked ? 'btn-quiet' : 'btn-amber') + ' btn-sm" data-act="inspLock" data-code="' + esc(s.reg) + '">' + (locked ? 'Mở khóa' : 'Khóa lớp này') + '</button>' +
      '<button class="btn btn-danger btn-sm" data-act="inspBurn" data-code="' + esc(s.maLop) + '">Báo hết chỗ</button>' +
    '</div>';
  openSheet('sheet-inspect');
}

function performLiveSwap(idx){
  if(!liveSwapState || !liveSwapState.fromOpt) return;
  const {fromOpt, swaps} = liveSwapState;
  const toOpt = swaps[idx]; if(!toOpt) return;
  closeSheet('sheet-inspect');
  swapScheduleOption(fromOpt, toOpt);
}

/* --- MODAL 2B: STACKED CLUSTER INSPECTOR (CÁC LỚP XEN KẼ TRÙNG KHUNG GIỜ) --- */
function openClusterSheet(cluster){
  if(!cluster || !cluster.items || !cluster.items.length) return;
  $('clusterTitle').textContent = (cluster.clash ? 'Lớp trùng giờ · ' : 'Lịch xen kẽ · ') + DAY_F[cluster.thu] + ' (' + fmtMin(cluster.start) + '–' + fmtMin(cluster.end) + ')';
  $('clusterBody').innerHTML = cluster.items.map(s => {
    const evIdx = UI.calSessions.indexOf(s);
    const wTag = shortWeekTag(s.weeks) || (s.tuan ? 'Tuần ' + s.tuan : 'Cả kỳ');
    const badges = [];
    if(S.disp.warnTags && s.fresh) badges.push('<span class="ev-warn-tag fresh">K' + S.maxK + '</span>');
    if(S.disp.warnTags && s.notOpenReg) badges.push('<span class="ev-warn-tag reg">' + (s.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>');
    badges.push('<span class="ev-type">' + esc(s.loai) + '</span>');
    return '<button type="button" class="cluster-item-card" data-cluster-ev="' + evIdx + '" style="--h:' + hueFor(s.hp, s.loai) + '">' +
      '<div class="ci-top"><strong class="tnum">' + fmtMin(s.start) + ' – ' + fmtMin(s.end) + '</strong><span class="ev-badges">' + badges.join('') + '</span></div>' +
      '<div class="ci-title">' + (s.locked ? '• ' : '') + esc(s.ten) + '</div>' +
      '<div class="ci-meta">' +
        '<span class="mday-pill">' + esc(wTag) + '</span>' +
        '<span class="mday-pill">' + esc(s.phong || 'Chưa xếp') + '</span>' +
        '<span class="mday-pill mono">' + esc(s.maLop) + '</span>' +
        '<span style="font-weight:700">' + esc(s.hp) + '</span>' +
      '</div>' +
    '</button>';
  }).join('');
  openSheet('sheet-cluster');
}

/* --- MODAL 3: MULTI-TIER CLASS PICKER (LT->BT + SEPARATE TN + DEEP HUST FILTERS) --- */
const CfgModal = {
  course:null, draftMain:new Set(), allMain:[], draftTN:new Set(), allTN:[],
  preset:'ALL', days:new Set()
};

function openConfig(hp){
  const c = S.courses[hp]; if(!c) return;
  CfgModal.course = c;
  const h = hierarchyCore(c, readCfg(), getLocalDB());
  CfgModal.allMain = flatMain(h).map(o => o.maLop);
  CfgModal.allTN = h.tnList.map(o => o.maLop);

  const pinMain = S.pinned[hp], pinTN = S.pinned[hp + '::TN'];
  CfgModal.draftMain = new Set(pinMain ? pinMain.filter(x => CfgModal.allMain.includes(x)) : CfgModal.allMain);
  CfgModal.draftTN = new Set(pinTN ? pinTN.filter(x => CfgModal.allTN.includes(x)) : CfgModal.allTN);

  CfgModal.preset = 'ALL'; CfgModal.days = new Set();
  $('cfgTitle').textContent = 'Chọn lớp · ' + hp + ' — ' + c.ten;
  $('cfgSearch').value = ''; $('cfgExclude').value = '';
  $('cfgZoneSel').value = 'ALL'; $('cfgTeachSel').value = 'ALL'; $('cfgDotSel').value = 'ALL';
  document.querySelectorAll('#cfgPresetSeg button').forEach(b => b.classList.toggle('on', b.dataset.p === 'ALL'));
  document.querySelectorAll('#cfgDayChips button').forEach(b => b.classList.remove('on'));

  renderConfig();
  openSheet('sheet-config');
}

function cfgMatches(o, kw, exKw){
  const zoneF = $('cfgZoneSel').value, teachF = $('cfgTeachSel').value, dotF = $('cfgDotSel').value;
  if(kw){
    const blob = norm(o.maLop + ' ' + (o.parent || '') + ' ' + o.ghiChu + ' ' + o.chuY + ' ' + o.comb.map(r => r.phong + ' ' + r.loai + ' ' + r.teachingType).join(' '));
    if(!blob.includes(kw)) return false;
  }
  if(exKw){
    const blob = norm(o.ghiChu + ' ' + o.chuY + ' ' + o.comb.map(r => r.phong).join(' '));
    if(blob.includes(exKw)) return false;
  }
  if(CfgModal.preset === 'AM' && !o.comb.every(r => r.start == null || r.start < 720)) return false;
  if(CfgModal.preset === 'PM' && !o.comb.every(r => r.start == null || r.start >= 720)) return false;
  if(CfgModal.preset === 'NOEARLY' && o.comb.some(r => r.start != null && r.start <= EARLY_MAX)) return false;
  if(CfgModal.preset === 'NOLATE' && o.comb.some(r => r.end != null && r.end > LATE_AFTER)) return false;
  if(CfgModal.days.size && !o.comb.every(r => r.thu == null || CfgModal.days.has(r.thu))) return false;
  if(zoneF !== 'ALL' && !o.comb.some(r => r.zone === zoneF)) return false;
  if(teachF !== 'ALL'){
    const tt = norm(o.teachingType || '');
    if(teachF === 'OFFLINE'){ if(tt && !tt.includes('off')) return false; }
    else if(!tt.includes(norm(teachF))) return false;
  }
  if(dotF !== 'ALL' && (o.dotMo || '').toUpperCase() !== dotF) return false;
  return true;
}

function cfgTileHtml(o, isTN){
  const sel = isTN ? CfgModal.draftTN.has(o.maLop) : CfgModal.draftMain.has(o.maLop);
  const burned = S.burned.has(o.maLop);
  const lines = compactSchedLines(o.rows);
  const tm = lines.length ? lines.join('<br>') : 'Không cố định giờ';
  const capTxt = (o.sldk != null && o.slmax) ? ('Sĩ số: ' + o.sldk + '/' + o.slmax) : (o.slmax ? ('Chưa có SLĐK (Max: ' + o.slmax + ')') : '');
  return '<div class="bt-tile ' + (sel ? 'sel ' : '') + (burned ? 'burned' : '') + '">' +
    '<label style="display:flex;justify-content:space-between;align-items:center;gap:8px;cursor:pointer">' +
      '<span style="display:flex;align-items:center;gap:8px"><input type="checkbox" name="cfg-' + esc(o.maLop) + '" data-cfg="' + esc(o.maLop) + '" data-tn="' + (isTN ? '1' : '0') + '"' + (sel ? ' checked' : '') + ' style="width:17px;height:17px;accent-color:var(--blue)"><strong class="mono" style="color:var(--blue);font-size:14px">' + esc(o.maLop) + '</strong></span>' +
      '<span class="count-pill ' + (isTN ? 'purple' : '') + '">' + esc(o.loai) + '</span>' +
    '</label>' +
    '<div class="tnum" style="font-size:12.5px;line-height:1.45">' + tm + '</div>' +
    (capTxt ? '<div class="tnum" style="font-size:12px;color:var(--text-3)">' + capTxt + '</div>' : '') +
    '<div style="font-size:12px;color:var(--text-3)">' + esc(o.ghiChu || 'Toàn trường') + '</div>' +
    '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
      (o.linkedParent ? '<span class="count-pill blue">Cụm LT ' + esc(o.linkedParent) + '</span>' : '') +
      (o.teachingType ? '<span class="count-pill purple">' + esc(o.teachingType) + '</span>' : '') +
      (o.dotMo ? '<span class="count-pill">Đợt ' + esc(o.dotMo) + '</span>' : '') +
      (o.fresh ? '<span class="count-pill red">K' + S.maxK + '</span>' : '') +
      (o.notOpenReg ? '<span class="count-pill amber">' + (o.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>' : '') +
      (burned ? '<span class="count-pill red">Hết chỗ</span>' : '') +
    '</div>' +
    '<button class="btn btn-quiet btn-xs" style="margin-top:auto;width:100%" data-act="cfgOnly" data-code="' + esc(o.maLop) + '" data-tn="' + (isTN ? '1' : '0') + '">Chỉ chọn lớp này</button>' +
  '</div>';
}

function renderConfig(){
  if(!CfgModal.course) return;
  const h = hierarchyCore(CfgModal.course, readCfg(), getLocalDB());
  const kw = norm($('cfgSearch').value.trim());
  const exKw = norm($('cfgExclude').value.trim());
  let html = '';

  Object.keys(h.groups).forEach(pCode => {
    const g = h.groups[pCode], list = g.list.filter(o => cfgMatches(o, kw, exKw));
    if(!list.length) return;
    const pt = g.parentRows.map(r => (r.thu ? DAY_S[r.thu] : '?') + ' ' + (r.start != null ? fmtMin(r.start) + '–' + fmtMin(r.end) : '') + ' · ' + (r.phong || 'TBA')).join(' | ');
    const allSel = g.list.every(o => CfgModal.draftMain.has(o.maLop));
    html += '<div class="lt-card"><div class="lt-head"><div><span class="count-pill blue" style="margin-right:7px">LT ' + esc(pCode) + '</span><strong class="tnum">' + esc(pt) + '</strong></div>' +
      '<button class="btn btn-quiet btn-xs" data-act="cfgGroup" data-code="' + esc(pCode) + '" data-v="' + (allSel ? 0 : 1) + '">' + (allSel ? 'Bỏ cả nhóm' : 'Chọn cả nhóm') + '</button></div>' +
      '<div class="bt-grid">' + list.map(o => cfgTileHtml(o, false)).join('') + '</div></div>';
  });

  const st = h.standalone.filter(o => cfgMatches(o, kw, exKw));
  if(st.length){
    html += '<div class="lt-card"><div class="lt-head"><strong>Lớp Lý thuyết / Bài tập độc lập (' + st.length + ' lớp)</strong></div><div class="bt-grid">' + st.map(o => cfgTileHtml(o, false)).join('') + '</div></div>';
  }

  if(h.hasSeparateTN){
    const tnFilt = h.tnList.filter(o => cfgMatches(o, kw, exKw));
    const resOn = !!(S.reserveTN && S.reserveTN[CfgModal.course.hp] && h.hasReserveTN);
    const tnOn = !!(S.includeTN[CfgModal.course.hp] && !resOn);
    const labLbl = h.labLabel || 'TN';
    let resBanner = '';
    if(h.hasReserveTN){
      const resCodes = h.reserveList.map(o => o.maLop).join(', ');
      resBanner = '<div style="padding:11px 14px;border-bottom:0.5px solid var(--sep);background:' + (resOn ? 'var(--green-tint)' : 'var(--surface-2)') + ';display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">' +
        '<div style="font-size:13px"><strong style="color:var(--green)">Phát hiện lớp Bảo lưu ' + labLbl + ' ảo (NULL giờ):</strong> <span class="mono" style="font-weight:700">' + esc(resCodes) + '</span><div style="font-size:12px;color:var(--text-3);margin-top:2px">Nếu đã qua TN kỳ trước, bật nút này để gắn mã bảo lưu vào DS đăng ký SIS mà không chiếm lịch.</div></div>' +
        '<button class="btn ' + (resOn ? 'btn-primary' : 'btn-tinted') + ' btn-xs" data-act="toggleReserveTNInConfig">' + (resOn ? '✓ Đang dùng lớp Bảo lưu' : 'Đã qua TN · Dùng mã bảo lưu') + '</button>' +
      '</div>';
    }
    html += '<div class="lt-card" style="border-color:rgba(110,63,214,.35)"><div class="lt-head" style="background:var(--purple-tint)">' +
      '<div><strong style="color:var(--purple)">Kíp ' + (labLbl === 'TH' ? 'Thực hành (TH)' : 'Thí nghiệm (' + labLbl + ')') + ' — ' + tnFilt.length + ' / ' + h.tnList.length + ' lớp</strong>' +
      (h.hasLinkedTN ? ' <span class="count-pill blue" style="margin-left:6px">Tự ghép đúng cụm lớp mẹ</span>' : '') + '</div>' +
      '<button class="btn ' + (tnOn ? 'btn-purple' : 'btn-quiet') + ' btn-xs" data-act="toggleTNInConfig">' + (tnOn ? ('✓ Đang bật Kèm ' + labLbl) : ('+ Bật xếp Kèm ' + labLbl)) + '</button>' +
    '</div>' + resBanner + '<div class="bt-grid">' +
      (tnFilt.length ? tnFilt.map(o => cfgTileHtml(o, true)).join('') : '<div style="padding:14px;color:var(--text-3)">Không có kíp ' + labLbl + ' nào khớp bộ lọc.</div>') +
    '</div></div>';
  }

  $('cfgList').innerHTML = html || '<div style="text-align:center;padding:30px;color:var(--text-3);font-size:14px">Không có lớp nào khớp bộ lọc.</div>';
  $('cfgSumLine').innerHTML = 'Đang chọn <strong>' + CfgModal.draftMain.size + '/' + CfgModal.allMain.length + '</strong> lớp LT/BT' +
    (CfgModal.allTN.length ? (' · <strong>' + CfgModal.draftTN.size + '/' + CfgModal.allTN.length + '</strong> kíp TN') : '') + '.';
}

function saveConfig(){
  if(!CfgModal.course) return;
  if(CfgModal.allMain.length && !CfgModal.draftMain.size){ toast('Phải chọn ít nhất 1 lớp LT/BT.', {type:'warn'}); return; }
  if(CfgModal.allTN.length && S.includeTN[CfgModal.course.hp] && !CfgModal.draftTN.size){ toast('Phải chọn ít nhất 1 kíp TN (hoặc tắt Kèm TN).', {type:'warn'}); return; }

  const hp = CfgModal.course.hp;
  if(CfgModal.draftMain.size >= CfgModal.allMain.length) delete S.pinned[hp];
  else S.pinned[hp] = Array.from(CfgModal.draftMain);

  if(CfgModal.allTN.length){
    if(CfgModal.draftTN.size >= CfgModal.allTN.length) delete S.pinned[hp + '::TN'];
    else S.pinned[hp + '::TN'] = Array.from(CfgModal.draftTN);
  }
  closeSheet('sheet-config');
  if(Bus.renderCourses) Bus.renderCourses();
  if(Bus.commit) Bus.commit();
  toast('Đã lưu lựa chọn lớp cho ' + hp);
}

/* --- MODAL 5: K-OF-N ELECTIVE GROUP (CHỌN K TRONG N MÔN) --- */
let editingOrId = null;

function updateOrModalPreview(){
  const raw = ($('orCodesInp').value || '').trim().toUpperCase().split(/[,;\s]+/).filter(Boolean);
  const uniq = Array.from(new Set(raw));
  const valid = uniq.filter(c => !!S.courses[c]);
  const invalid = uniq.filter(c => !S.courses[c]);
  const inp = $('orPickInp');
  inp.max = String(Math.max(20, valid.length));
  let k = parseInt(inp.value, 10);
  if(isNaN(k) || k < 1) k = 1;
  if(valid.length >= 2 && k > valid.length){ k = valid.length; inp.value = String(k); }
  $('orPickDec').disabled = (k <= 1);
  $('orPickInc').disabled = (valid.length >= 2 ? k >= valid.length : false);
  const note = $('orCombNote');
  if(valid.length < 2){
    note.textContent = 'Nhập ít nhất 2 mã học phần có trong file hiện tại.' + (invalid.length ? ' (Không thấy: ' + invalid.slice(0, 4).join(', ') + ')' : '');
    return;
  }
  const crs = valid.map(c => S.courses[c].credits || 0).sort((a, b) => b - a);
  let maxCred = 0; for(let i = 0; i < Math.min(k, crs.length); i++) maxCred += crs[i];
  note.textContent = 'Sẽ chọn ' + k + ' trong ' + valid.length + ' môn (' + combNK(valid.length, k).toLocaleString('vi-VN') + ' tổ hợp) · ước tính tối đa ' + fmtNum(maxCred) + ' TC' + (invalid.length ? ' · bỏ qua: ' + invalid.slice(0, 3).join(', ') : '');
}

function openOrModal(editId){
  editingOrId = editId || null;
  const grp = editingOrId ? S.orGroups.find(g => g.id === editingOrId) : null;
  $('orTitle').textContent = grp ? 'Chỉnh sửa nhóm tự chọn (Chọn K trong N)' : 'Nhóm môn tự chọn (Chọn K trong N môn)';
  $('orSaveBtn').textContent = grp ? 'Lưu thay đổi' : 'Tạo nhóm';
  $('orNameInp').value = grp ? (grp.name || '') : '';
  $('orCodesInp').value = grp ? (grp.courses || []).join(', ') : '';
  $('orPickInp').value = String(grp ? Math.max(1, parseInt(grp.pick, 10) || 1) : 1);

  const peCodes = Object.keys(S.courses).filter(k => k.startsWith('PE')).slice(0, 6);
  const selCodes = S.selected.filter(k => S.courses[k] && !peCodes.includes(k)).slice(0, 6);
  const quickList = peCodes.concat(selCodes).slice(0, 8);
  $('orQuickPick').innerHTML = quickList.length
    ? '<div style="font-size:12.5px;color:var(--text-3);margin-bottom:6px">Bấm để thêm nhanh mã học phần:</div><div style="display:flex;gap:6px;flex-wrap:wrap">' +
      quickList.map(c => '<button type="button" class="r-chip" data-act="appendOrCode" data-code="' + esc(c) + '">+ ' + esc(c) + ' (' + esc(S.courses[c].ten) + ')</button>').join('') + '</div>'
    : '';
  updateOrModalPreview();
  openSheet('sheet-orgroup');
}

function stepOrPick(dir){
  const inp = $('orPickInp');
  const raw = ($('orCodesInp').value || '').trim().toUpperCase().split(/[,;\s]+/).filter(Boolean);
  const validCnt = Array.from(new Set(raw.filter(c => !!S.courses[c]))).length;
  const curVal = parseInt(inp.value, 10) || 1;
  const hi = validCnt >= 2 ? validCnt : 20;
  inp.value = String(Math.max(1, Math.min(hi, curVal + dir)));
  updateOrModalPreview();
}

function saveOrGroup(){
  const name = $('orNameInp').value.trim() || 'Nhóm tự chọn';
  const raw = $('orCodesInp').value.trim().toUpperCase().split(/[,;\s]+/).filter(Boolean);
  const valid = Array.from(new Set(raw.filter(c => !!S.courses[c])));
  if(valid.length < 2){ toast('Cần ít nhất 2 mã học phần hợp lệ có trong file.', {type:'warn'}); return; }
  let pick = parseInt($('orPickInp').value, 10);
  if(isNaN(pick) || pick < 1) pick = 1;
  if(pick > valid.length){ toast('Số môn cần đăng ký (' + pick + ') không thể lớn hơn số môn trong nhóm (' + valid.length + ').', {type:'warn'}); return; }
  const otherUsed = new Set();
  S.orGroups.filter(g => g.id !== editingOrId).forEach(g => (g.courses || []).forEach(c => otherUsed.add(c)));
  const clashOther = valid.filter(c => otherUsed.has(c));
  if(clashOther.length){ toast('Môn ' + clashOther.join(', ') + ' đã thuộc một nhóm tự chọn khác.', {type:'warn'}); return; }

  const wasEdit = !!editingOrId;
  if(editingOrId){
    const idx = S.orGroups.findIndex(g => g.id === editingOrId);
    if(idx !== -1) S.orGroups[idx] = {id:editingOrId, name, courses:valid, pick};
    else S.orGroups.push({id:'or' + Date.now(), name, courses:valid, pick});
  } else {
    S.orGroups.push({id:'or' + Date.now(), name, courses:valid, pick});
  }
  S.selected = S.selected.filter(c => !valid.includes(c));
  editingOrId = null;
  closeSheet('sheet-orgroup');
  if(Bus.renderCourses) Bus.renderCourses();
  if(Bus.commit) Bus.commit();
  toast((wasEdit ? 'Đã cập nhật' : 'Đã tạo') + ' nhóm chọn ' + pick + '/' + valid.length + ': ' + valid.join(' · '));
}

/* --- SMART PASTE SIS EXTRACTOR --- */
function extractSisCodes(raw){
  const sixDigit = raw.match(/\b\d{6}\b/g);
  if(sixDigit && sixDigit.length && hasData()){
    const valid = Array.from(new Set(sixDigit.filter(c => !!S.classes[c])));
    if(valid.length) return {codes:valid, smart:true};
  }
  return {codes:Array.from(new Set(raw.split(/[,;\s]+/).map(x => x.trim()).filter(Boolean))), smart:false};
}

TKB.modals = {
  getScheduleRows, updateSisProgress, openInfoSheet, openInspector, performLiveSwap, openClusterSheet, CfgModal, openConfig, renderConfig, saveConfig, updateOrModalPreview, openOrModal, stepOrPick, saveOrGroup, extractSisCodes
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
