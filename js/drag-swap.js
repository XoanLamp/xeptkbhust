/* ==========================================================================
   DRAG-AND-DROP DIRECT CLASS SWAPPER (DESKTOP 7PX + TOUCH LONG-PRESS + RAF)
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus, cur, readCfg, getLocalDB } = TKB.state;
const { esc, fmtMin } = TKB.utils;
const {
  hierarchyCore, flatMain, makeOptCore, optConflictCore, violatesCore,
  evaluate, scoreWithWeights
} = TKB.solverCore;
const { toast, hideTooltip, isMobileViewport } = TKB.motion;
const { pack, renderResults } = TKB.calendar;

let dragState = null;
let dragRaf = 0, dragPtX = 0, dragPtY = 0;

const isDragging = () => !!(dragState && dragState.active);
const getDragState = () => dragState;

function computeCompatibleSwaps(currentOpt, limit = 12){
  const e = cur(); if(!e || !currentOpt) return [];
  const course = S.courses[currentOpt.hp]; if(!course) return [];
  const cfg = readCfg(), db = getLocalDB();
  const h = hierarchyCore(course, cfg, db);
  const rawPool = currentOpt.isTN ? h.tnList : flatMain(h);
  const otherOpts = e.opts.filter(o => o.maLop !== currentOpt.maLop);
  const burned = new Set(S.burned);
  const uidObj = {n:50000};
  const out = [];

  for(const raw of rawPool){
    if(raw.maLop === currentOpt.maLop) continue;
    if(burned.has(raw.maLop) || (raw.parent && burned.has(raw.parent))) continue;
    if(cfg.skipFresh && raw.fresh) continue;
    const cand = makeOptCore(raw, course, false, uidObj, currentOpt.bucketKey);
    if(currentOpt.orGroupId){
      cand.orGroupId = currentOpt.orGroupId;
      cand.orSlot = currentOpt.orSlot;
      cand.orCourseIdx = currentOpt.orCourseIdx;
    }
    if(!cand.sessions.length || cand.internal) continue;
    if(violatesCore(cand, cfg)) continue;
    let clash = false;
    for(const other of otherOpts){
      if(optConflictCore(cand, other, cfg.alt, cfg.minGap, cfg.gapDiffZone)){ clash = true; break; }
    }
    if(!clash) out.push(cand);
  }
  return out.slice(0, limit);
}

function swapScheduleOption(fromOpt, toOpt){
  const e = cur(); if(!e || !fromOpt || !toOpt) return false;
  const prevEntry = e, prevIdx = S.idx;
  const entryIdx = S.entries.indexOf(prevEntry);
  const wasLocked = S.locked.has(fromOpt.maLop);
  const nextOpt = Object.assign({}, toOpt, {locked:wasLocked});
  if(wasLocked){
    nextOpt.sessions = nextOpt.sessions.map(s => Object.assign({}, s, {locked:true}));
    S.locked.delete(fromOpt.maLop);
    S.locked.add(toOpt.maLop);
  }
  const newOpts = e.opts.map(o => o.maLop === fromOpt.maLop ? nextOpt : o);
  const swapped = evaluate(newOpts, e.noTimeOpts || []);
  swapped.score = scoreWithWeights(swapped.m, S.weights);
  const dupViewIdx = S.view.findIndex(x => x !== prevEntry && x.sig === swapped.sig);
  let jumped = false;
  if(dupViewIdx !== -1){ S.idx = dupViewIdx; jumped = true; }
  else {
    S.view[S.idx] = swapped;
    if(entryIdx !== -1) S.entries[entryIdx] = swapped;
  }
  UI.lastSwappedCode = toOpt.maLop;
  setTimeout(() => { if(UI.lastSwappedCode === toOpt.maLop) UI.lastSwappedCode = ''; }, 1600);
  if(wasLocked){ if(Bus.renderRescueTrays) Bus.renderRescueTrays(); if(Bus.commit) Bus.commit(); }
  renderResults(false);
  toast('Đã đổi ' + fromOpt.hp + ': ' + fromOpt.maLop + ' → ' + toOpt.maLop, {
    action:'Hoàn tác', ms:5400,
    fn:() => {
      if(wasLocked){
        S.locked.delete(toOpt.maLop); S.locked.add(fromOpt.maLop);
        if(Bus.renderRescueTrays) Bus.renderRescueTrays();
        if(Bus.commit) Bus.commit();
      }
      if(jumped) S.idx = prevIdx;
      else {
        S.view[prevIdx] = prevEntry;
        if(entryIdx !== -1) S.entries[entryIdx] = prevEntry;
      }
      UI.lastSwappedCode = '';
      renderResults(false);
    }
  });
  return true;
}

function cleanupDragSwap(){
  if(dragRaf){ cancelAnimationFrame(dragRaf); dragRaf = 0; }
  if(!dragState) return;
  clearTimeout(dragState.holdTimer);
  if(dragState.ghost && dragState.ghost.remove) dragState.ghost.remove();
  dragState.dropEls.forEach(el => { if(el && el.remove) el.remove(); });
  document.querySelectorAll('#calBody .ev-tile.dragging-src').forEach(el => el.classList.remove('dragging-src'));
  dragState = null;
}

function enterDragMode(clientX, clientY){
  if(!dragState || dragState.active) return;
  hideTooltip();
  const swaps = computeCompatibleSwaps(dragState.opt, 36);
  if(!swaps.length){
    const hp = dragState.opt.hp;
    cleanupDragSwap();
    UI.suppressClickUntil = performance.now() + 200;
    toast('Môn ' + hp + ' không còn lớp thay thế nào khớp với lịch hiện tại.', {type:'warn'});
    return;
  }

  dragState.active = true;
  const wk = $('weekSelect').value;
  document.querySelectorAll('#calBody .ev-tile[data-reg]').forEach(el => {
    if(el.dataset.reg === dragState.opt.maLop) el.classList.add('dragging-src');
  });

  const byDay = {};
  swaps.forEach(cand => {
    dragState.candByCode.set(cand.maLop, cand);
    const matchingSess = wk === 'ALL' ? cand.sessions : cand.sessions.filter(cs => !cs.weeks.size || cs.weeks.has(+wk));
    const list = matchingSess.length ? matchingSess : cand.sessions;
    list.forEach(cs => { (byDay[cs.thu] = byDay[cs.thu] || []).push(Object.assign({}, cs, {_cand:cand})); });
  });

  const {T0, PX} = UI.calGeo;
  const g = isMobileViewport() ? 1.5 : 4;
  for(const dStr in byDay){
    const col = document.querySelector('#calBody .day-col[data-day="' + dStr + '"]');
    if(!col) continue;
    pack(byDay[dStr]).forEach(it => {
      const cs = it.s, cand = cs._cand;
      const top = Math.round((cs.start - T0) * PX);
      const h = Math.max(30, Math.round((cs.end - cs.start) * PX) - 2);
      const w = 100 / it.n;
      const dz = document.createElement('div');
      dz.classList.add('drop-zone-tile');
      dz.dataset.candCode = cand.maLop;
      dz.style.top = top + 'px';
      dz.style.height = h + 'px';
      dz.style.left = 'calc(' + (it.col * w) + '% + ' + g + 'px)';
      dz.style.width = 'calc(' + w + '% - ' + (g * 2) + 'px)';
      const wTags = [];
      if(S.disp.warnTags && cs.fresh) wTags.push('<span class="ev-warn-tag fresh">K' + S.maxK + '</span>');
      if(S.disp.warnTags && cs.notOpenReg) wTags.push('<span class="ev-warn-tag reg">' + (cs.regClosed ? 'Hết ĐK' : 'Chưa ĐK') + '</span>');
      dz.innerHTML =
        '<div class="dz-head"><span class="mono">' + esc(cand.maLop) + '</span><span class="ev-badges">' + wTags.join('') + '<span class="ev-type">' + esc(cs.loai) + '</span></span></div>' +
        '<div class="dz-sub tnum">' + fmtMin(cs.start) + '–' + fmtMin(cs.end) + ' · ' + esc(cs.phong || 'TBA') + '</div>';
      col.appendChild(dz);
      dragState.dropEls.push(dz);
    });
  }

  const ghost = document.createElement('div');
  ghost.className = 'drag-ghost';
  ghost.innerHTML = '<strong>' + esc(dragState.opt.hp + ' — ' + dragState.opt.ten) + '</strong><span id="dragGhostSub">Kéo vào ô xanh để đổi (' + swaps.length + ' lựa chọn) · Esc hủy</span>';
  ghost.style.transform = 'translate3d(' + Math.round(clientX + 14) + 'px,' + Math.round(clientY + 14) + 'px,0)';
  document.body.appendChild(ghost);
  dragState.ghost = ghost;
}

function updateDragHover(clientX, clientY){
  if(!dragState || !dragState.active) return;
  if(dragState.ghost){
    dragState.ghost.style.transform = 'translate3d(' + Math.round(clientX + 14) + 'px,' + Math.round(clientY + 14) + 'px,0)';
  }
  let code = null;
  if(typeof document.elementsFromPoint === 'function'){
    const hits = document.elementsFromPoint(clientX, clientY);
    for(const el of hits){
      const dz = el.closest ? el.closest('.drop-zone-tile') : null;
      if(dz && dz.dataset && dz.dataset.candCode){ code = dz.dataset.candCode; break; }
    }
  }
  if(code !== dragState.hoveredCode){
    dragState.hoveredCode = code;
    dragState.dropEls.forEach(el => el.classList.toggle('hl', !!code && el.dataset.candCode === code));
    const sub = dragState.ghost && dragState.ghost.querySelector('#dragGhostSub');
    if(sub){
      sub.textContent = code
        ? ('Thả để đổi → ' + code + ' (' + dragState.opt.hp + ')')
        : ('Kéo vào ô xanh để đổi (' + dragState.candByCode.size + ' lựa chọn) · Esc hủy');
    }
  }
}

function initDragSwap(){
  $('calBody').addEventListener('pointerdown', e => {
    if(e.pointerType === 'mouse' && e.button !== 0) return;
    const tile = e.target.closest && e.target.closest('[data-ev]');
    if(!tile) return;
    const s = UI.calSessions[+tile.dataset.ev];
    const entry = cur();
    const opt = s && entry && entry.opts.find(o => o.maLop === s.reg);
    if(!opt) return;

    const isTouch = e.pointerType !== 'mouse';
    dragState = {
      s, opt, x0:e.clientX, y0:e.clientY, pointerType:e.pointerType,
      active:false, hoveredCode:null, ghost:null, candByCode:new Map(), dropEls:[],
      holdTimer:null
    };
    // On touch devices, require a 360ms long-press so vertical scrolling NEVER triggers accidental drag!
    if(isTouch){
      dragState.holdTimer = setTimeout(() => {
        if(dragState && !dragState.active) enterDragMode(dragState.x0, dragState.y0);
      }, 360);
    }
  });

  window.addEventListener('pointermove', e => {
    if(!dragState) return;
    dragPtX = e.clientX; dragPtY = e.clientY;
    if(!dragState.active){
      const dist = Math.hypot(dragPtX - dragState.x0, dragPtY - dragState.y0);
      if(dragState.pointerType === 'mouse'){
        if(dist >= 7) enterDragMode(dragPtX, dragPtY);
      } else if(dist > 9){
        // Finger scrolled -> cancel touch long-press cleanly!
        clearTimeout(dragState.holdTimer);
        dragState = null;
      }
      return;
    }
    if(dragState.pointerType !== 'mouse' && e.cancelable) e.preventDefault();
    if(!dragRaf){
      dragRaf = requestAnimationFrame(() => {
        dragRaf = 0;
        if(dragState && dragState.active) updateDragHover(dragPtX, dragPtY);
      });
    }
  }, {passive:false});

  window.addEventListener('pointerup', e => {
    if(!dragState) return;
    clearTimeout(dragState.holdTimer);
    if(!dragState.active){ dragState = null; return; }
    updateDragHover(e.clientX, e.clientY);
    UI.suppressClickUntil = performance.now() + 240;
    const fromOpt = dragState.opt;
    const targetCand = dragState.hoveredCode ? dragState.candByCode.get(dragState.hoveredCode) : null;
    cleanupDragSwap();
    if(targetCand) swapScheduleOption(fromOpt, targetCand);
  });

  window.addEventListener('pointercancel', () => {
    if(dragState && dragState.active){ UI.suppressClickUntil = performance.now() + 180; cleanupDragSwap(); }
    else if(dragState){ clearTimeout(dragState.holdTimer); dragState = null; }
  });
}

TKB.dragSwap = {
  isDragging, getDragState, computeCompatibleSwaps, swapScheduleOption, cleanupDragSwap, enterDragMode, updateDragHover, initDragSwap
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
