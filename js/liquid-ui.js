/* ==========================================================================
   LIQUID GLASS 3.1 INTERACTIVE OPTICAL ENGINE (CROSS-PLATFORM iOS 26 UX)
   1. Procedural Convex-Edge SVG Refraction Lens (Chromium progressive enhance)
   2. Tactile iOS 26 Liquid Glass Switches (drag-to-toggle + hollow glass droplet)
   3. Tactile iOS 26 Liquid Glass Sliders (fill bar + glass droplet + live pill)
   4. Universal Floating Liquid Glass Dropdown Menus (replaces OS select!)
   5. Mobile Bottom Sheet Swipe-Down-to-Dismiss Physics
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { $, Bus } = TKB.state;
const { esc } = TKB.utils;
const { closeSheet } = TKB.motion;

/* ==========================================================================
   1. PROCEDURAL SMOOTH CONVEX-PILL REFRACTION NORMAL MAP (SVG feDisplacementMap)
   Flat 128/128 center (zero text distortion) + smooth Snell's law bevel edges!
   Only enabled on Chromium where backdrop-filter: url(#id) runs on GPU!
   ========================================================================== */
function supportsChromiumSvgBackdrop(){
  if(typeof navigator === 'undefined' || typeof CSS === 'undefined' || !CSS.supports) return false;
  const ua = navigator.userAgent || '';
  const isChromium = /Chrome|Chromium|Edg|OPR|Brave|Arc/i.test(ua) && !/Firefox/i.test(ua);
  if(!isChromium) return false;
  return CSS.supports('backdrop-filter', 'url(#lg-lens-pill)');
}

function buildConvexPillDataUrl(w, h, edgeFrac){
  if(typeof document === 'undefined') return '';
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  if(!ctx) return '';
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const r = h * 0.5;
  const innerHalfW = Math.max(0, w * 0.5 - r);
  const rimThickness = Math.max(4, r * edgeFrac);

  for(let y = 0; y < h; y++){
    const py = y + 0.5 - h * 0.5;
    for(let x = 0; x < w; x++){
      const px = x + 0.5 - w * 0.5;
      // Signed distance to capsule (stadium) perimeter
      const qx = Math.max(0, Math.abs(px) - innerHalfW);
      const distFromAxis = Math.hypot(qx, py);
      const distInside = r - distFromAxis; // > 0 inside pill
      let nx = 0, ny = 0;
      if(distInside > 0 && distInside < rimThickness && distFromAxis > 0.001){
        // Smooth cubic bevel curvature strongest near glass wall, 0 in center
        const t = 1 - (distInside / rimThickness);
        const curve = t * t * (3 - 2 * t);
        const sx = px >= 0 ? 1 : -1;
        nx = (qx / distFromAxis) * sx * curve;
        ny = (py / distFromAxis) * curve;
      }
      const idx = (y * w + x) * 4;
      d[idx]     = Math.max(0, Math.min(255, Math.round(128 + nx * 124)));
      d[idx + 1] = Math.max(0, Math.min(255, Math.round(128 + ny * 124)));
      d[idx + 2] = 128;
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  try{ return cv.toDataURL('image/png'); }catch(e){ return ''; }
}

let opticsReady = false;
function initLiquidOptics(){
  if(opticsReady || typeof document === 'undefined' || !document.body) return;
  if(!supportsChromiumSvgBackdrop()) return;
  const pillUrl = buildConvexPillDataUrl(112, 72, 0.58);
  if(!pillUrl) return;
  opticsReady = true;

  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.cssText = 'position:fixed;width:0;height:0;pointer-events:none;opacity:0';
  svg.innerHTML =
    '<defs>' +
      '<filter id="lg-lens-pill" x="-10%" y="-10%" width="120%" height="120%" color-interpolation-filters="sRGB">' +
        '<feImage href="' + pillUrl + '" x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="nmap"/>' +
        '<feDisplacementMap in="SourceGraphic" in2="nmap" scale="11" xChannelSelector="R" yChannelSelector="G"/>' +
      '</filter>' +
    '</defs>';
  document.body.appendChild(svg);
  document.documentElement.classList.add('lg-svg-lens');
}

/* ==========================================================================
   2. iOS 26 LIQUID GLASS INTERACTIVE SWITCHES (HOLLOW GLASS DROPLET + DRAG!)
   ========================================================================== */
function enhanceSwitch(lbl){
  if(!lbl || lbl.dataset.lgSwInit) return;
  const inp = lbl.querySelector('input[type="checkbox"]');
  const track = lbl.querySelector('i');
  if(!inp || !track) return;
  lbl.dataset.lgSwInit = '1';
  lbl.classList.add('lg-sw-ready');

  const knob = document.createElement('span');
  knob.className = 'sw-knob';
  knob.setAttribute('aria-hidden', 'true');
  track.appendChild(knob);

  const MAX_X = 18;
  let down = false, dragged = false, startX = 0, startChecked = false, curX = 0, glassFlashT = 0;

  const syncVisual = () => {
    lbl.classList.toggle('is-on', inp.checked);
    knob.style.setProperty('--sw-x', (inp.checked ? MAX_X : 0) + 'px');
    track.style.backgroundColor = '';
  };
  syncVisual();

  inp.addEventListener('change', () => {
    syncVisual();
    // Brief liquid-glass flash on keyboard/click toggle so even quick clicks glow!
    if(!down){
      lbl.classList.add('is-glass');
      clearTimeout(glassFlashT);
      glassFlashT = setTimeout(() => lbl.classList.remove('is-glass'), 210);
    }
  });

  // Keep programmatic `.checked = ...` changes in sync cleanly
  const protoDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'checked');
  if(protoDesc && protoDesc.set){
    Object.defineProperty(inp, 'checked', {
      configurable:true,
      get(){ return protoDesc.get.call(this); },
      set(v){ protoDesc.set.call(this, v); syncVisual(); }
    });
  }

  lbl.addEventListener('pointerdown', e => {
    if(e.button !== 0 && e.pointerType === 'mouse') return;
    if(inp.disabled) return;
    down = true; dragged = false;
    startX = e.clientX;
    startChecked = inp.checked;
    curX = startChecked ? MAX_X : 0;
    clearTimeout(glassFlashT);
    lbl.classList.add('is-glass');
    lbl.classList.toggle('is-on', startChecked);
    try{ lbl.setPointerCapture(e.pointerId); }catch(err){}
  });

  lbl.addEventListener('pointermove', e => {
    if(!down) return;
    const dx = e.clientX - startX;
    if(!dragged && Math.abs(dx) > 4){
      dragged = true;
      lbl.classList.add('is-dragging');
    }
    if(dragged){
      curX = Math.max(-2, Math.min(MAX_X + 2, (startChecked ? MAX_X : 0) + dx));
      const ratio = Math.max(0, Math.min(1, curX / MAX_X));
      knob.style.setProperty('--sw-x', curX.toFixed(1) + 'px');
      lbl.classList.toggle('is-on', ratio >= 0.5);
      // Smooth real-time track color blend while dragging the glass droplet
      const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
      const r0 = 120, g0 = 120, b0 = 128, a0 = isDark ? 0.34 : 0.22;
      const r1 = isDark ? 48 : 52, g1 = isDark ? 209 : 199, b1 = isDark ? 88 : 89;
      const r = Math.round(r0 + (r1 - r0) * ratio);
      const g = Math.round(g0 + (g1 - g0) * ratio);
      const b = Math.round(b0 + (b1 - b0) * ratio);
      const a = (a0 + (1 - a0) * ratio).toFixed(3);
      track.style.backgroundColor = 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
    }
  });

  const endGesture = (e, cancelled) => {
    if(!down) return;
    down = false;
    lbl.classList.remove('is-dragging');
    track.style.backgroundColor = '';
    if(dragged && !cancelled){
      const nextChecked = (curX / MAX_X) >= 0.5;
      // Suppress synthetic click that follows pointerup on the <label>
      const blockClick = ev => { ev.preventDefault(); ev.stopPropagation(); };
      lbl.addEventListener('click', blockClick, {capture:true, once:true});
      setTimeout(() => lbl.removeEventListener('click', blockClick, {capture:true}), 40);
      if(nextChecked !== inp.checked){
        inp.checked = nextChecked;
        inp.dispatchEvent(new Event('change', {bubbles:true}));
      } else {
        syncVisual();
      }
    }
    clearTimeout(glassFlashT);
    glassFlashT = setTimeout(() => lbl.classList.remove('is-glass'), dragged ? 85 : 175);
  };

  lbl.addEventListener('pointerup', e => endGesture(e, false));
  lbl.addEventListener('pointercancel', e => endGesture(e, true));
}

function initLiquidSwitches(){
  if(typeof document === 'undefined') return;
  document.querySelectorAll('label.switch').forEach(enhanceSwitch);
}

/* ==========================================================================
   3. iOS 26 LIQUID GLASS SLIDERS (DYNAMIC FILL + REFRACTIVE DROPLET + TIP!)
   ========================================================================== */
function enhanceSlider(inp){
  if(!inp || inp.dataset.lgSlInit || !inp.parentNode) return;
  inp.dataset.lgSlInit = '1';

  const wrap = document.createElement('div');
  wrap.className = 'lg-slider-wrap';
  if(inp.style.marginBottom){ wrap.style.marginBottom = inp.style.marginBottom; inp.style.marginBottom = ''; }
  inp.parentNode.insertBefore(wrap, inp);
  wrap.appendChild(inp);

  const track = document.createElement('div');
  track.className = 'lg-sl-track';
  track.innerHTML = '<div class="lg-sl-fill"></div>';
  const thumb = document.createElement('div');
  thumb.className = 'lg-sl-thumb';
  const tip = document.createElement('div');
  tip.className = 'lg-sl-tip tnum';
  wrap.appendChild(track);
  wrap.appendChild(thumb);
  wrap.appendChild(tip);

  const isZoom = (inp.id === 'zoomSlider');
  let lastVal = parseFloat(inp.value) || 0, stretchT = 0;

  const update = () => {
    const min = parseFloat(inp.min) || 0;
    const max = parseFloat(inp.max) || 100;
    const val = parseFloat(inp.value);
    const pct = max > min ? Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100)) : 0;
    wrap.style.setProperty('--sl-pct', pct.toFixed(2) + '%');
    tip.textContent = isZoom ? (Math.round(val) + '%') : String(val);
    if(wrap.classList.contains('is-active') && Math.abs(val - lastVal) > 0){
      const stretch = Math.min(1.12, 1.03 + Math.abs(val - lastVal) * 0.008);
      wrap.style.setProperty('--sl-stretch', stretch.toFixed(3));
      clearTimeout(stretchT);
      stretchT = setTimeout(() => wrap.style.setProperty('--sl-stretch', '1'), 90);
    }
    lastVal = val;
  };
  update();

  inp.addEventListener('input', update);
  inp.addEventListener('change', update);
  inp.addEventListener('pointerdown', () => wrap.classList.add('is-active'));
  const release = () => { wrap.classList.remove('is-active'); wrap.style.setProperty('--sl-stretch', '1'); };
  inp.addEventListener('pointerup', release);
  inp.addEventListener('pointercancel', release);
  inp.addEventListener('blur', release);

  // Sync programmatic `inp.value = ...` (e.g. Preference preset chips!)
  const protoDesc = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  if(protoDesc && protoDesc.set){
    Object.defineProperty(inp, 'value', {
      configurable:true,
      get(){ return protoDesc.get.call(this); },
      set(v){ protoDesc.set.call(this, v); update(); }
    });
  }
}

function initLiquidSliders(){
  if(typeof document === 'undefined') return;
  document.querySelectorAll('input[type="range"]').forEach(enhanceSlider);
}

/* ==========================================================================
   4. UNIVERSAL iOS 26 LIQUID GLASS FLOATING MENUS (REPLACES OS SELECT!)
   ========================================================================== */
let activeMenu = null; // { sel, trigger, menu, hl, opts, focusIdx }

function closeLiquidMenu(restoreFocus){
  if(!activeMenu) return;
  const { trigger, menu } = activeMenu;
  activeMenu = null;
  trigger.setAttribute('aria-expanded', 'false');
  menu.classList.remove('open');
  setTimeout(() => { if(menu.parentNode) menu.remove(); }, 200);
  if(restoreFocus && trigger.focus) try{ trigger.focus({preventScroll:true}); }catch(e){}
}

function moveMenuHighlight(state, optEl){
  if(!state || !state.hl) return;
  if(!optEl){ state.hl.style.opacity = '0'; return; }
  state.hl.style.opacity = '1';
  state.hl.style.height = optEl.offsetHeight + 'px';
  state.hl.style.transform = 'translate3d(0,' + optEl.offsetTop + 'px,0)';
}

function openLiquidMenu(sel, trigger){
  if(activeMenu && activeMenu.sel === sel){ closeLiquidMenu(false); return; }
  closeLiquidMenu(false);

  const options = Array.from(sel.options || []);
  if(!options.length) return;

  const menu = document.createElement('div');
  menu.className = 'lg-menu';
  menu.setAttribute('role', 'listbox');
  menu.setAttribute('aria-label', sel.getAttribute('aria-label') || 'Tùy chọn');

  const scroll = document.createElement('div');
  scroll.className = 'lg-menu-scroll';
  const hl = document.createElement('div');
  hl.className = 'lg-menu-hl';
  hl.setAttribute('aria-hidden', 'true');
  scroll.appendChild(hl);

  const chkSvg = '<svg class="lg-chk" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>';
  const btnEls = [];
  let selIdx = Math.max(0, sel.selectedIndex);

  options.forEach((opt, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'lg-menu-opt' + (i === selIdx ? ' sel' : '');
    b.setAttribute('role', 'option');
    b.setAttribute('aria-selected', i === selIdx ? 'true' : 'false');
    b.dataset.idx = String(i);
    b.innerHTML = '<span>' + esc(opt.textContent || '') + '</span>' + chkSvg;
    scroll.appendChild(b);
    btnEls.push(b);
  });

  menu.appendChild(scroll);
  document.body.appendChild(menu);

  // Compute smart viewport-safe position anchored to trigger pill
  const rect = trigger.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  const maxOptChars = options.reduce((m, o) => Math.max(m, (o.textContent || '').trim().length), 0);
  const idealW = Math.max(rect.width + 28, Math.min(264, maxOptChars * 8.2 + 54));
  const menuW = Math.min(Math.max(idealW, 180), Math.min(316, vw - 20));
  menu.style.width = menuW + 'px';
  const menuH = Math.min(menu.offsetHeight || 260, Math.min(340, vh - 32));

  let left = rect.left;
  if(left + menuW > vw - 10) left = Math.max(10, rect.right - menuW);
  if(left < 10) left = 10;

  const spaceBelow = vh - rect.bottom - 12;
  const spaceAbove = rect.top - 12;
  const openAbove = (spaceBelow < menuH && spaceAbove > spaceBelow);
  let top = openAbove ? Math.max(10, rect.top - menuH - 6) : Math.min(vh - menuH - 10, rect.bottom + 6);

  menu.style.left = Math.round(left) + 'px';
  menu.style.top = Math.round(top) + 'px';
  const originX = Math.max(14, Math.min(menuW - 14, Math.round(rect.left + rect.width / 2 - left)));
  menu.style.transformOrigin = originX + 'px ' + (openAbove ? 'bottom' : 'top');
  if(openAbove) menu.classList.add('from-bottom');

  trigger.setAttribute('aria-expanded', 'true');
  const state = {sel, trigger, menu, hl, opts:btnEls, focusIdx:selIdx};
  activeMenu = state;

  scroll.addEventListener('pointerover', e => {
    const b = e.target.closest && e.target.closest('.lg-menu-opt');
    if(b){ state.focusIdx = +b.dataset.idx; moveMenuHighlight(state, b); }
  });
  scroll.addEventListener('pointerleave', () => moveMenuHighlight(state, btnEls[sel.selectedIndex] || null));
  scroll.addEventListener('click', e => {
    const b = e.target.closest && e.target.closest('.lg-menu-opt');
    if(!b) return;
    const idx = +b.dataset.idx;
    if(sel.selectedIndex !== idx){
      sel.selectedIndex = idx;
      sel.dispatchEvent(new Event('change', {bubbles:true}));
    }
    closeLiquidMenu(true);
  });

  requestAnimationFrame(() => {
    menu.classList.add('open');
    const curBtn = btnEls[selIdx];
    if(curBtn){
      if(curBtn.scrollIntoView) curBtn.scrollIntoView({block:'nearest'});
      moveMenuHighlight(state, curBtn);
    }
  });
}

function enhanceSelect(sel){
  if(!sel || sel.dataset.lgSelInit || !sel.parentNode) return;
  sel.dataset.lgSelInit = '1';

  const isSm = sel.classList.contains('sm');
  const isFull = !sel.style.width || sel.style.width === '100%';
  const wrap = document.createElement('div');
  wrap.className = 'lg-sel-wrap' + (isFull ? ' full' : '');
  if(sel.style.maxWidth) wrap.style.maxWidth = sel.style.maxWidth;
  if(sel.style.minWidth) wrap.style.minWidth = sel.style.minWidth;

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'lg-sel-trigger' + (isSm ? ' sm' : '');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');
  if(sel.getAttribute('aria-label')) trigger.setAttribute('aria-label', sel.getAttribute('aria-label'));
  trigger.innerHTML =
    '<span class="lg-sel-label"></span>' +
    '<svg class="lg-sel-chev" width="12" height="12" viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4.5 6 8l3.5-3.5"/></svg>';
  const labelEl = trigger.querySelector('.lg-sel-label');

  sel.parentNode.insertBefore(wrap, sel);
  wrap.appendChild(sel);
  wrap.appendChild(trigger);
  sel.classList.add('lg-sel-native');
  sel.tabIndex = -1;

  const syncLabel = () => {
    const opt = sel.options && sel.options[sel.selectedIndex];
    labelEl.textContent = opt ? opt.textContent : '';
    trigger.disabled = !!sel.disabled;
  };
  syncLabel();

  trigger.addEventListener('click', e => {
    e.preventDefault(); e.stopPropagation();
    openLiquidMenu(sel, trigger);
  });
  trigger.addEventListener('keydown', e => {
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === ' ' || e.key === 'Enter'){
      e.preventDefault();
      openLiquidMenu(sel, trigger);
    }
  });
  sel.addEventListener('change', syncLabel);

  // Sync programmatic `sel.value = ...` and `sel.selectedIndex = ...` automatically!
  const valDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  if(valDesc && valDesc.set){
    Object.defineProperty(sel, 'value', {
      configurable:true,
      get(){ return valDesc.get.call(this); },
      set(v){ valDesc.set.call(this, v); syncLabel(); }
    });
  }
  const idxDesc = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'selectedIndex');
  if(idxDesc && idxDesc.set){
    Object.defineProperty(sel, 'selectedIndex', {
      configurable:true,
      get(){ return idxDesc.get.call(this); },
      set(v){ idxDesc.set.call(this, v); syncLabel(); }
    });
  }

  // Watch dynamic <option> updates (e.g. populateWeeks(), Saved Plans selectors)
  if(typeof MutationObserver !== 'undefined'){
    const mo = new MutationObserver(syncLabel);
    mo.observe(sel, {childList:true, subtree:true, characterData:true});
  }
}

function initLiquidSelects(){
  if(typeof document === 'undefined') return;
  document.querySelectorAll('select.field').forEach(enhanceSelect);

  document.addEventListener('pointerdown', e => {
    if(!activeMenu) return;
    if(activeMenu.menu.contains(e.target) || activeMenu.trigger.contains(e.target)) return;
    closeLiquidMenu(false);
  });
  document.addEventListener('keydown', e => {
    if(!activeMenu) return;
    const st = activeMenu;
    if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); closeLiquidMenu(true); return; }
    if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){
      e.preventDefault();
      st.focusIdx = (st.focusIdx + (e.key === 'ArrowDown' ? 1 : -1) + st.opts.length) % st.opts.length;
      const b = st.opts[st.focusIdx];
      if(b){ if(b.scrollIntoView) b.scrollIntoView({block:'nearest'}); moveMenuHighlight(st, b); }
      return;
    }
    if(e.key === 'Enter' || e.key === ' '){
      e.preventDefault();
      const b = st.opts[st.focusIdx];
      if(b) b.click();
    }
  }, true);
  window.addEventListener('resize', () => closeLiquidMenu(false));
}

/* ==========================================================================
   5. MOBILE BOTTOM SHEET SWIPE-DOWN-TO-DISMISS PHYSICS
   ========================================================================== */
function initSheetSwipeDismiss(){
  if(typeof document === 'undefined') return;
  let dragSheet = null, dragBox = null, startY = 0, curDy = 0;

  document.addEventListener('touchstart', e => {
    if(e.touches.length !== 1) return;
    const head = e.target.closest && e.target.closest('.sheet.open .sheet-head');
    if(!head || e.target.closest('button')) return;
    if(!(window.matchMedia && window.matchMedia('(max-width: 768px)').matches)) return;
    dragSheet = head.closest('.sheet');
    dragBox = head.closest('.sheet-box');
    startY = e.touches[0].clientY;
    curDy = 0;
    if(dragBox) dragBox.style.transition = 'none';
  }, {passive:true});

  document.addEventListener('touchmove', e => {
    if(!dragBox || e.touches.length !== 1) return;
    const dy = e.touches[0].clientY - startY;
    if(dy > 0){
      curDy = dy;
      dragBox.style.transform = 'translate3d(0,' + Math.round(dy) + 'px,0)';
    } else {
      // Gentle rubber-band resistance pulling upward
      curDy = 0;
      dragBox.style.transform = 'translate3d(0,' + Math.round(dy * 0.14) + 'px,0)';
    }
  }, {passive:true});

  const endSwipe = () => {
    if(!dragBox) return;
    const sh = dragSheet, box = dragBox, dy = curDy;
    dragSheet = null; dragBox = null; curDy = 0;
    box.style.transition = '';
    if(dy > 86 && sh){
      box.style.transform = '';
      closeSheet(sh.id);
    } else {
      box.style.transform = '';
    }
  };
  document.addEventListener('touchend', endSwipe, {passive:true});
  document.addEventListener('touchcancel', endSwipe, {passive:true});
}

function initLiquidUI(){
  initLiquidOptics();
  initLiquidSwitches();
  initLiquidSliders();
  initLiquidSelects();
  initSheetSwipeDismiss();
}

TKB.liquidUI = {
  initLiquidUI, initLiquidOptics, initLiquidSwitches, initLiquidSliders, initLiquidSelects, enhanceSwitch, enhanceSlider, enhanceSelect, closeLiquidMenu
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
