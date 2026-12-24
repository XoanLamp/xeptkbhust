/* ==========================================================================
   macOS MOTION, SLIDING SEGMENTS, SHEETS, TOASTS, THEME & MOBILE SHELL
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, UI, $, Bus } = TKB.state;
const { esc } = TKB.utils;
const { saveTheme } = TKB.storage;

const TAB_ORDER = {planner:0, saved:1, stats:2};
let themeAnimTimer = null;

const isMobileViewport = () => window.matchMedia && window.matchMedia('(max-width: 768px)').matches;
const isTabletViewport = () => window.matchMedia && window.matchMedia('(max-width: 1100px) and (min-width: 769px)').matches;

function updateSegThumb(seg, immediate = false){
  if(!seg || !seg.offsetWidth) return;
  let thumb = seg.querySelector(':scope > .seg-thumb');
  if(!thumb){
    thumb = document.createElement('span');
    thumb.className = 'seg-thumb';
    thumb.setAttribute('aria-hidden', 'true');
    seg.insertBefore(thumb, seg.firstChild);
  }
  const active = seg.querySelector(':scope > button.on');
  if(!active){ thumb.style.opacity = '0'; return; }
  const nextX = active.offsetLeft;
  const prevX = thumb.dataset.x != null ? +thumb.dataset.x : nextX;
  const moved = !immediate && Math.abs(nextX - prevX) > 2;
  thumb.dataset.x = String(nextX);

  if(immediate) thumb.style.transition = 'none';
  thumb.style.opacity = '1';
  thumb.style.width = active.offsetWidth + 'px';
  thumb.style.transform = 'translate3d(' + nextX + 'px,0,0)' + (moved ? ' scaleX(1.045) scaleY(.95)' : '');
  if(moved){
    thumb.classList.add('morphing');
    clearTimeout(thumb._morphT);
    thumb._morphT = setTimeout(() => {
      thumb.style.transform = 'translate3d(' + nextX + 'px,0,0)';
      thumb.classList.remove('morphing');
    }, 135);
  }
  if(immediate){ void thumb.offsetWidth; thumb.style.transition = ''; }
}

function updateMobileTabThumb(immediate = false){
  const bar = $('mobileTabBar'), thumb = $('mobileTabThumb');
  if(!bar || !thumb || !bar.offsetWidth) return;
  const active = bar.querySelector('.mtab.on');
  if(!active){ thumb.style.opacity = '0'; return; }
  const nextX = active.offsetLeft;
  const prevX = thumb.dataset.x != null ? +thumb.dataset.x : nextX;
  const moved = !immediate && Math.abs(nextX - prevX) > 2;
  thumb.dataset.x = String(nextX);

  if(immediate) thumb.style.transition = 'none';
  thumb.style.opacity = '1';
  thumb.style.width = active.offsetWidth + 'px';
  thumb.style.transform = 'translate3d(' + nextX + 'px,0,0)' + (moved ? ' scaleX(1.07) scaleY(.94)' : '');
  if(moved){
    thumb.classList.add('morphing');
    clearTimeout(thumb._morphT);
    thumb._morphT = setTimeout(() => {
      thumb.style.transform = 'translate3d(' + nextX + 'px,0,0)';
      thumb.classList.remove('morphing');
    }, 145);
  }
  if(immediate){ void thumb.offsetWidth; thumb.style.transition = ''; }
}

function syncAllSegThumbs(immediate = false){
  document.querySelectorAll('.seg').forEach(seg => updateSegThumb(seg, immediate));
  updateMobileTabThumb(immediate);
}

function toast(msg, o = {}){
  const dock = $('toastDock');
  if(!dock) return;
  // Coalesce: never pile multiple bulky toasts on top of each other on mobile!
  while(dock.children.length >= 1) dock.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = 'toast' + (o.type ? ' ' + o.type : '');
  el.innerHTML = '<span class="tdot"></span><span class="tmsg">' + esc(msg) + '</span>';
  const dismiss = () => {
    if(el.classList.contains('leaving')) return;
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 190);
  };
  el.addEventListener('click', e => {
    if(!e.target.closest('button')) dismiss();
  });
  if(o.action && o.fn){
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = o.action;
    b.onclick = () => { o.fn(); el.remove(); };
    el.appendChild(b);
  }
  dock.appendChild(el);
  const ttl = o.ms || (o.action ? 4600 : 2300);
  setTimeout(dismiss, ttl);
}

function closePopovers(){
  document.querySelectorAll('.popover.open').forEach(p => p.classList.remove('open'));
  if(TKB.liquidUI && TKB.liquidUI.closeLiquidMenu) TKB.liquidUI.closeLiquidMenu(false);
}

function hideTooltip(){
  clearTimeout(UI.hoverTimer);
  const tt = $('hoverTooltip');
  if(tt) tt.classList.remove('show');
}

function openSheet(id){
  closePopovers(); hideTooltip();
  const el = $(id); if(!el) return;
  UI.lastFocus = document.activeElement;
  el.hidden = false;
  requestAnimationFrame(() => requestAnimationFrame(() => {
    el.classList.add('open');
    document.body.classList.add('sheet-active');
    el.querySelectorAll('.seg').forEach(seg => updateSegThumb(seg, true));
  }));
}

function closeSheet(id){
  const el = $(id); if(!el || el.hidden) return;
  el.classList.remove('open');
  if(!document.querySelector('.sheet.open')) document.body.classList.remove('sheet-active');
  setTimeout(() => {
    if(!el.classList.contains('open')){
      el.hidden = true;
      if(!document.querySelector('.sheet.open')) document.body.classList.remove('sheet-active');
      if(UI.lastFocus && UI.lastFocus.focus) try{ UI.lastFocus.focus({preventScroll:true}); }catch(e){}
    }
  }, 210);
}

function applyTheme(t, animate = false){
  if(animate){
    document.documentElement.classList.add('theme-animating');
    clearTimeout(themeAnimTimer);
    themeAnimTimer = setTimeout(() => document.documentElement.classList.remove('theme-animating'), 300);
  }
  document.documentElement.setAttribute('data-theme', t);
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if(metaTheme) metaTheme.setAttribute('content', t === 'dark' ? '#080a0f' : '#e5ebf4');
  $('icoSun').style.display = (t === 'dark') ? 'inline-block' : 'none';
  $('icoMoon').style.display = (t === 'dark') ? 'none' : 'inline-block';
  saveTheme(t);
  if(S.view.length && Bus.renderCalendar) Bus.renderCalendar(false);
}

function closeDrawer(){
  const sp = $('mainSplit'), bd = $('drawerBackdrop');
  if(sp) sp.classList.remove('drawer-open');
  if(bd) bd.classList.remove('show');
}

function toggleDrawerOrSidebar(){
  if(isTabletViewport()){
    const sp = $('mainSplit'), bd = $('drawerBackdrop');
    const opening = !sp.classList.contains('drawer-open');
    sp.classList.toggle('drawer-open', opening);
    if(bd) bd.classList.toggle('show', opening);
    requestAnimationFrame(() => syncAllSegThumbs(true));
    return;
  }
  S.sidebarCollapsed = !S.sidebarCollapsed;
  document.body.classList.add('is-resizing');
  $('mainSplit').classList.toggle('collapsed', S.sidebarCollapsed);
  setTimeout(() => document.body.classList.remove('is-resizing'), 320);
  if(Bus.commit) Bus.commit();
}

function syncMobileNavHighlight(immediate = false){
  const activeKey = UI.activeMainTab === 'planner' ? UI.mobilePane : UI.activeMainTab;
  document.querySelectorAll('#mobileTabBar .mtab').forEach(b => {
    b.classList.toggle('on', b.dataset.mtab === activeKey);
  });
  updateMobileTabThumb(immediate);
}

function switchTab(tab){
  closePopovers(); hideTooltip(); closeDrawer();
  const prevIdx = TAB_ORDER[UI.activeMainTab] ?? 0, nextIdx = TAB_ORDER[tab] ?? 0;
  const dirCls = prevIdx === nextIdx ? 'enter-neutral' : (nextIdx > prevIdx ? 'enter-right' : 'enter-left');
  UI.activeMainTab = tab;
  document.querySelectorAll('#mainNavSeg button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  updateSegThumb($('mainNavSeg'));
  ['planner','saved','stats'].forEach(v => {
    const el = $('view-' + v);
    el.hidden = (v !== tab);
    if(v === tab){
      el.classList.remove('enter-neutral','enter-right','enter-left');
      void el.offsetWidth;
      el.classList.add(dirCls);
    }
  });
  if(tab === 'saved' && Bus.renderSavedView) Bus.renderSavedView();
  if(tab === 'stats' && Bus.renderStatsView) Bus.renderStatsView();
  syncMobileNavHighlight();
  requestAnimationFrame(() => syncAllSegThumbs(true));
}

function switchSbTab(tab){
  const changed = tab !== UI.activeSbTab;
  const dirCls = tab === 'filters' ? 'sb-from-right' : 'sb-from-left';
  UI.activeSbTab = tab;
  document.querySelectorAll('#sbTabs button').forEach(b => b.classList.toggle('on', b.dataset.sbtab === tab));
  updateSegThumb($('sbTabs'));
  const target = $(tab === 'courses' ? 'sb-courses' : 'sb-filters');
  $('sb-courses').hidden = (tab !== 'courses');
  $('sb-filters').hidden = (tab !== 'filters');
  if(changed && target){
    target.classList.remove('sb-from-right','sb-from-left');
    void target.offsetWidth;
    target.classList.add(dirCls);
  }
  requestAnimationFrame(() => syncAllSegThumbs(true));
}

function switchMobileTab(mtab){
  closePopovers(); hideTooltip();
  if(mtab === 'saved' || mtab === 'stats'){
    switchTab(mtab);
    return;
  }
  UI.mobilePane = mtab; // 'courses' | 'filters' | 'calendar'
  document.body.setAttribute('data-mobile-pane', mtab);
  if(UI.activeMainTab !== 'planner') switchTab('planner');
  if(mtab === 'courses') switchSbTab('courses');
  else if(mtab === 'filters') switchSbTab('filters');
  syncMobileNavHighlight();
  requestAnimationFrame(() => syncAllSegThumbs(true));
}

function showCanvasState(which){
  const changed = which !== UI.lastCanvasState;
  UI.lastCanvasState = which;
  ['empty','diag','results'].forEach(k => {
    const el = $('state-' + k);
    el.hidden = (k !== which);
    if(changed && k === which){
      el.classList.remove('canvas-enter');
      void el.offsetWidth;
      el.classList.add('canvas-enter');
    }
  });
  if(which === 'results') requestAnimationFrame(() => syncAllSegThumbs(true));
}

/* Zero-Reflow Liquid Glass Pointer Sheen (cached rect on pointerover + rAF coalesce) */
function initCapsuleSheen(){
  const SEL = '.glass-capsule, .lg-union, .seg.glass-seg';
  let sheenCap = null, sheenRect = null, sheenRaf = 0, sheenX = 0, sheenY = 0;
  document.addEventListener('pointerover', e => {
    const cap = e.target.closest && e.target.closest(SEL);
    if(cap && cap !== sheenCap){ sheenCap = cap; sheenRect = cap.getBoundingClientRect(); }
  });
  document.addEventListener('pointerout', e => {
    if(sheenCap && (!e.relatedTarget || !sheenCap.contains(e.relatedTarget))){ sheenCap = null; sheenRect = null; }
  });
  document.addEventListener('pointermove', e => {
    if(!sheenCap || !sheenRect || (Bus.isDragging && Bus.isDragging())) return;
    sheenX = e.clientX; sheenY = e.clientY;
    if(!sheenRaf){
      sheenRaf = requestAnimationFrame(() => {
        sheenRaf = 0;
        if(!sheenCap || !sheenRect || !sheenRect.width) return;
        sheenCap.style.setProperty('--mx', Math.round(((sheenX - sheenRect.left) / sheenRect.width) * 100) + '%');
        sheenCap.style.setProperty('--my', Math.round(((sheenY - sheenRect.top) / sheenRect.height) * 100) + '%');
      });
    }
  });
}

TKB.motion = {
  isMobileViewport, isTabletViewport, updateSegThumb, updateMobileTabThumb, syncAllSegThumbs, toast, closePopovers, hideTooltip, openSheet, closeSheet, applyTheme, closeDrawer, toggleDrawerOrSidebar, syncMobileNavHighlight, switchTab, switchSbTab, switchMobileTab, showCanvasState, initCapsuleSheen
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
