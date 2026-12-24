/* ==========================================================================
   PURE CORE SOLVER, EXACT BIG-INT COUNTER, OPTIMIZER & RECOVERY ENGINE
   Shared 1:1 between Main Thread (fallback/UI) & Dedicated Solver Web Worker!
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const {
  DAY_S, DAY_F, EARLY_MAX, LATE_AFTER, EVENING_START, FULL_RATIO, ZONES,
  norm, fmtMin, weeksToMask, weeksToBits3, weeksOverlap, walkInfo, mulberry32, shuffle,
  makeFreshRegex, isFreshRows, isOpenRegStatus, isLabType, detectReserveRow
} = TKB.utils;

function formatWeekRanges(weekSet){
  const arr = (weekSet instanceof Set ? Array.from(weekSet) : (Array.isArray(weekSet) ? weekSet : [])).slice().sort((a, b) => a - b);
  if(!arr.length) return '';
  const parts = [];
  let s = arr[0], p = arr[0];
  for(let i = 1; i < arr.length; i++){
    if(arr[i] === p + 1) p = arr[i];
    else { parts.push(s === p ? String(s) : (s + '-' + p)); s = p = arr[i]; }
  }
  parts.push(s === p ? String(s) : (s + '-' + p));
  return parts.join(',');
}

function formatRoomSummary(rooms){
  const list = (rooms || []).filter(Boolean);
  if(!list.length) return '';
  if(list.length === 1) return list[0];
  if(list.length === 2) return list[0] + ' / ' + list[1];
  return list[0] + ' (+' + (list.length - 1) + ' phòng)';
}

function hierarchyCore(course, cfg, db){
  const re = makeFreshRegex(db.maxK);
  const all = {};
  for(const r of course.rows){
    if(!r.maLop) continue;
    if(cfg.skipCancelled && r.cancelled) continue;
    (all[r.maLop] = all[r.maLop] || []).push(r);
  }

  const loaiOf = rows => String((rows && rows[0] && rows[0].loai) || '').trim().toUpperCase();
  const isLTClass = ml => loaiOf(all[ml]) === 'LT';
  const isTNClass = ml => loaiOf(all[ml]) === 'TN';
  const isTHClass = ml => loaiOf(all[ml]) === 'TH';
  const link = ml => {
    const k = all[ml] && all[ml][0] && all[ml][0].kem;
    if(!k || k === ml || !all[k]) return null;
    if(all[k][0].kem === ml && ml < k) return null;
    return k;
  };
  // Spec §1.1: Rare TH classes whose Ma_lop_kem points to an LT class (e.g. MIL1230 Quân sự chung) behave identically to BT -> LT!
  const isTHLinkedToLT = ml => {
    if(!isTHClass(ml)) return false;
    const k = link(ml);
    return !!(k && isLTClass(k));
  };
  const isTrueLabClass = ml => {
    const l = loaiOf(all[ml]);
    if(l === 'TN' || l === 'TN+TH' || l === 'TH+TN') return true;
    if(l === 'TH') return !isTHLinkedToLT(ml);
    return false;
  };
  // Spec §3.2: Strict separation — ONLY TN/TH with NULL schedule + "bảo lưu" in Ghi_chu is Bảo lưu TN!
  const isReserveClass = ml => isTrueLabClass(ml)
    && all[ml].every(r => r.thu == null || r.start == null)
    && all[ml].some(r => r.isBaoLuu || r.isReserve || detectReserveRow(r.thu, r.start, r.phong, r.loai, r.ghiChu, r.chuY));

  // Spec §1.1 & §3.1: Scan ALL non-cancelled classes to identify pure mother LT lookup parents.
  // Pure LT referenced by ANY BT or TH->LT child is NEVER directly selectable (even if its children were filtered out!).
  const allMotherParents = new Set(), tnParents = new Set();
  for(const ml in all){
    if(isReserveClass(ml)) continue;
    const k = link(ml);
    if(!k) continue;
    if(isTrueLabClass(ml)){
      if(isTrueLabClass(k)) tnParents.add(k);
    } else {
      allMotherParents.add(k);
    }
  }

  // Step 1: Open-registration filter on directly selectable classes ONLY (NEVER drops mother LT with "Đang xếp TKB"!)
  const openEligible = {};
  for(const ml in all){
    if(allMotherParents.has(ml) || tnParents.has(ml)) continue;
    let rows = all[ml];
    if(cfg.onlyOpenReg){
      rows = rows.filter(r => !r.notOpenReg && (!db.hasRegStatusCol || isOpenRegStatus(r.trangThai)));
      if(!rows.length) continue;
    }
    openEligible[ml] = rows;
  }

  // Step 2 (Spec §4 Step 5): Soft Ma_QL check INDEPENDENTLY for Theory vs Real Lab!
  // Prevents ELITECH / CTĐT Tài năng students from losing shared CT CHUẨN TN labs or Bảo lưu TN classes!
  let hasProgMain = false, hasProgLab = false;
  for(const ml in openEligible){
    const rows = openEligible[ml];
    if(isReserveClass(ml)) continue;
    if(isTrueLabClass(ml)){
      if(rows.some(r => r.maQL === cfg.program)) hasProgLab = true;
    } else {
      if(rows.some(r => r.maQL === cfg.program)) hasProgMain = true;
    }
  }

  const vis = {};
  for(const ml in openEligible){
    const rows = openEligible[ml];
    if(isReserveClass(ml)){ vis[ml] = rows; continue; } // Reserve TN is shared across all programs!
    if(cfg.strictProg){
      if(isTrueLabClass(ml)){
        if(hasProgLab && !rows.some(r => r.maQL === cfg.program)) continue;
      } else {
        if(hasProgMain && !rows.some(r => r.maQL === cfg.program)) continue;
      }
    }
    vis[ml] = rows;
  }

  const groups = {}, standalone = [], tnList = [], reserveList = [];
  for(const ml in vis){
    const rows = vis[ml], first = rows[0];
    const k = link(ml);

    // Model 4: Virtual Reserve Lab class (NULL day/time + "bảo lưu" note, e.g., PH1110/PH1120)
    if(isReserveClass(ml)){
      reserveList.push({
        maLop:ml, parent:null, linkedParent:null, loai:first.loai || 'TN', ghiChu:first.ghiChu || 'Lớp bảo lưu TN', chuY:first.chuY || '',
        maQL:first.maQL, teachingType:first.teachingType || '', dotMo:first.dotMo || '',
        canTN:false, trangThai:first.trangThai || '',
        notOpenReg:rows.some(r => !!r.notOpenReg), regClosed:rows.some(r => !!r.regClosed),
        sldk:first.sldk, slmax:first.slmax, fresh:false, isTN:true, isReserve:true, isBaoLuu:true, isNoSchedule:true,
        rows, parentRows:[], comb:rows
      });
      continue;
    }

    if(isTrueLabClass(ml)){
      let validParent = null, tnPRows = [];
      if(k){
        // Spec §3.1: Mother lookup rows NEVER drop "Đang xếp TKB" — only cancelled rows were excluded in `all`
        const pCheck = all[k] ? all[k].slice() : [];
        if(!pCheck.length) continue;
        if(isTrueLabClass(k)) tnPRows = pCheck;
        else validParent = k;
      }
      const comb = rows.concat(tnPRows);
      const isNoSchedule = comb.every(r => r.thu == null || r.start == null);
      tnList.push({
        maLop:ml, parent:tnPRows.length ? k : null, linkedParent:validParent, loai:first.loai, ghiChu:first.ghiChu, chuY:first.chuY || '',
        maQL:first.maQL, teachingType:first.teachingType || '', dotMo:first.dotMo || '',
        canTN:false, trangThai:first.trangThai || '',
        notOpenReg:comb.some(r => !!r.notOpenReg), regClosed:comb.some(r => !!r.regClosed),
        sldk:first.sldk, slmax:first.slmax, fresh:isFreshRows(comb, re), isTN:true, isReserve:false, isBaoLuu:false, isNoSchedule,
        rows, parentRows:tnPRows, comb
      });
      continue;
    }

    // Theory unit: LT+BT, BT -> LT, TH -> LT (MIL1230), standalone BT (JP2220/IT3220), standalone LT, ĐA/TT
    let pRows = [];
    if(k){
      // Spec §3.1 CRITICAL FIX: Mother LT rows almost always have Trang_thai = "Đang xếp TKB"!
      // Never filter pRows out with `onlyOpenReg` — only cancelled classes were excluded in `all`!
      pRows = all[k] ? all[k].slice() : [];
      if(!pRows.length) continue;
    }
    const comb = rows.concat(pRows);
    const isNoSchedule = comb.every(r => r.thu == null || r.start == null);
    const opt = {
      maLop:ml, parent:k, linkedParent:null, loai:first.loai, ghiChu:first.ghiChu, chuY:first.chuY || '',
      maQL:first.maQL, teachingType:first.teachingType || '', dotMo:first.dotMo || '',
      canTN:comb.some(r => !!r.canTN), trangThai:first.trangThai || '',
      // Only check registration status on the directly registered child rows (NOT mother LT "Đang xếp TKB"!)
      notOpenReg:rows.some(r => !!r.notOpenReg), regClosed:rows.some(r => !!r.regClosed),
      sldk:first.sldk, slmax:first.slmax, fresh:isFreshRows(comb, re), isTN:false, isReserve:false, isBaoLuu:false, isNoSchedule,
      rows, parentRows:pRows, comb
    };
    if(k){ (groups[k] = groups[k] || {code:k, parentRows:pRows, list:[]}).list.push(opt); }
    else standalone.push(opt);
  }

  // Edge case: Unlinked LT + BT split (course has pure LT AND pure BT without Mã_lớp_kèm and without LT+BT)
  let unlinkedBT = [];
  if(Object.keys(groups).length === 0 && standalone.length >= 2){
    const types = new Set(standalone.map(o => String(o.loai || '').trim().toUpperCase()));
    if(types.has('LT') && types.has('BT') && !types.has('LT+BT')){
      unlinkedBT = standalone.filter(o => String(o.loai || '').trim().toUpperCase() === 'BT');
      const restMain = standalone.filter(o => String(o.loai || '').trim().toUpperCase() !== 'BT');
      standalone.length = 0;
      restMain.forEach(o => standalone.push(o));
    }
  }

  const mainCount = Object.values(groups).reduce((s, g) => s + g.list.length, 0) + standalone.length;
  // Model 1: Standalone lab/practice course (e.g., CH3340, MSE3019, ME3100, PE1024) — no LT/BT classes
  if(mainCount === 0 && tnList.length > 0){
    tnList.forEach(o => { o.isTN = false; o.linkedParent = null; standalone.push(o); });
    tnList.length = 0;
  }

  const hasReserveTN = (mainCount > 0 && reserveList.length > 0);
  const hasSeparateTN = (mainCount > 0 && (tnList.length > 0 || reserveList.length > 0));
  const hasLinkedTN = hasSeparateTN && tnList.some(o => !!o.linkedParent);
  const hasSeparateBT = unlinkedBT.length > 0;
  const requiresTN = Object.values(groups).some(g => g.list.some(o => o.canTN)) || standalone.some(o => o.canTN);
  // Spec §1.2 Biên 1: Course declares Can_TN == "TN" (or "TB") but file doesn't have TN schedule yet -> DO NOT block!
  const missingTNInFile = (mainCount > 0 && !hasSeparateTN && requiresTN);
  const progMismatchLab = (mainCount > 0 && tnList.length > 0 && hasProgMain && !hasProgLab);
  const structureKind = !hasSeparateTN ? 'single' : (hasReserveTN ? 'integrated_reserve' : 'integrated');

  const labTypes = new Set(tnList.concat(reserveList).map(o => String(o.loai || 'TN').trim().toUpperCase()));
  const labLabel = (labTypes.has('TN') && labTypes.has('TH')) ? 'TN/TH' : (labTypes.has('TH') && !labTypes.has('TN') ? 'TH' : 'TN');

  return {
    groups, standalone, unlinkedBT, tnList, reserveList,
    hasSeparateBT, hasSeparateTN, hasLinkedTN, hasReserveTN,
    missingTNInFile, progMismatchLab,
    structureKind, labLabel
  };
}

function flatMain(h){
  const o = [];
  Object.values(h.groups).forEach(g => g.list.forEach(x => o.push(x)));
  h.standalone.forEach(x => o.push(x));
  return o;
}

function makeOptCore(raw, course, locked, uidObj, bucketKey){
  const sessions = [], bySlot = new Map();
  for(const r of raw.comb){
    if(r.thu == null || r.start == null) continue;
    // Consolidate rotating-room weekly rows of the SAME (maLop, thu, start, end) into 1 session
    // while keeping exact per-week room schedule in sObj.subSlots!
    const k = [r.maLop, r.thu, r.start, r.end].join('|');
    const wkArr = (r.weeks instanceof Set ? Array.from(r.weeks) : (Array.isArray(r.weeks) ? r.weeks : [])).slice().sort((a, b) => a - b);
    const roomStr = (r.phong || '').trim();
    if(bySlot.has(k)){
      const existing = bySlot.get(k);
      wkArr.forEach(w => existing.weeks.add(w));
      if(roomStr && !existing.rooms.includes(roomStr)) existing.rooms.push(roomStr);
      const sameWeekSlot = existing.subSlots.find(ss => ss.tuan === (r.tuan || ''));
      if(sameWeekSlot){
        if(roomStr && !sameWeekSlot.phong.split(' / ').includes(roomStr)){
          sameWeekSlot.phong = sameWeekSlot.phong ? (sameWeekSlot.phong + ' / ' + roomStr) : roomStr;
        }
      } else {
        existing.subSlots.push({tuan:r.tuan || formatWeekRanges(wkArr), weeks:wkArr, phong:roomStr, zone:r.zone});
      }
      existing.phong = formatRoomSummary(existing.rooms);
      if(existing.weeks.size) existing.tuan = formatWeekRanges(existing.weeks);
      continue;
    }
    const rooms = roomStr ? [roomStr] : [];
    const sObj = {
      thu:r.thu, start:r.start, end:r.end, phong:roomStr, rooms,
      subSlots:[{tuan:r.tuan || formatWeekRanges(wkArr), weeks:wkArr, phong:roomStr, zone:r.zone}],
      loai:r.loai, weeks:new Set(wkArr), tuan:r.tuan || formatWeekRanges(wkArr),
      maLop:r.maLop, reg:raw.maLop,
      hp:course.hp, ten:course.ten, ghiChu:r.ghiChu || '', chuY:r.chuY || '',
      maQL:r.maQL, teachingType:r.teachingType || '', dotMo:r.dotMo || '',
      trangThai:r.trangThai || '', notOpenReg:!!(raw.notOpenReg || r.notOpenReg), regClosed:!!(raw.regClosed || r.regClosed),
      zone:r.zone, fresh:raw.fresh, locked,
      isTN:!!raw.isTN, linkedParent:raw.linkedParent || null,
      bucketKey:bucketKey || (raw.isTN ? course.hp + '::TN' : course.hp),
      sldk:r.sldk, slmax:r.slmax
    };
    bySlot.set(k, sObj);
    sessions.push(sObj);
  }
  sessions.forEach(s => {
    if(s.subSlots.length > 1){
      s.subSlots.sort((a, b) => ((a.weeks && a.weeks[0]) || 999) - ((b.weeks && b.weeks[0]) || 999));
    }
    const [b0, b1, b2] = weeksToBits3(s.weeks);
    s.wm0 = b0; s.wm1 = b1; s.wm2 = b2;
    s.weekMask = weeksToMask(s.weeks);
  });
  let dayMask = 0;
  for(let i = 0; i < sessions.length; i++) dayMask |= (1 << sessions[i].thu);

  let internal = false;
  for(let i = 0; i < sessions.length && !internal; i++){
    for(let j = i + 1; j < sessions.length; j++){
      const a = sessions[i], b = sessions[j];
      if(a.thu === b.thu && a.start < b.end && b.start < a.end && a.weeks.size && b.weeks.size && ((a.wm0 & b.wm0) | (a.wm1 & b.wm1) | (a.wm2 & b.wm2)) !== 0){
        if(a.maLop !== b.maLop || a.start !== b.start || a.end !== b.end){ internal = true; break; }
      }
    }
  }
  const ratio = (x, y) => (x != null && y) ? x / y : null;
  const fill = ratio(raw.sldk, raw.slmax) != null ? ratio(raw.sldk, raw.slmax)
    : (raw.parentRows && raw.parentRows[0] ? ratio(raw.parentRows[0].sldk, raw.parentRows[0].slmax) : null);
  const slmaxEff = raw.slmax || (raw.parentRows && raw.parentRows[0] ? raw.parentRows[0].slmax : null);
  const isRes = !!(raw.isBaoLuu || raw.isReserve);
  return {
    uid:++uidObj.n, maLop:raw.maLop, parent:raw.parent, linkedParent:raw.linkedParent || null, hp:course.hp, ten:course.ten,
    maQL:raw.maQL || '', isTN:!!raw.isTN, isReserve:isRes, isBaoLuu:isRes, isNoSchedule:sessions.length === 0,
    bucketKey:bucketKey || (raw.isTN ? course.hp + '::TN' : course.hp),
    dayMask, fresh:raw.fresh, locked, sessions, rows:raw.comb, fill, slmax:slmaxEff,
    smallCap:(fill == null && slmaxEff != null && slmaxEff < 45),
    internal
  };
}

function optConflictCore(a, b, alt, gap, gapDiffZone){
  if(a.orGroupId && a.orGroupId === b.orGroupId){
    if(a.hp === b.hp) return true;
    if(a.orSlot != null && b.orSlot != null && a.orSlot !== b.orSlot){
      if(a.orSlot < b.orSlot ? a.orCourseIdx >= b.orCourseIdx : b.orCourseIdx >= a.orCourseIdx) return true;
    }
  }
  // Enforce HUST cluster rule: if a TN class has Mã_lớp_kèm pointing to a mother LT or BT/LT+BT class,
  // it may ONLY pair with that exact mother cluster!
  if(a.hp === b.hp && a.isTN !== b.isTN){
    const tn = a.isTN ? a : b, main = a.isTN ? b : a;
    if(tn.linkedParent && main.maLop !== tn.linkedParent && main.parent !== tn.linkedParent) return true;
  }
  // O(1) instant early-exit if two options share ZERO days of the week (~70% of pairs!)
  if(a.dayMask !== undefined && b.dayMask !== undefined && (a.dayMask & b.dayMask) === 0) return false;

  const sa = a.sessions, sb = b.sessions;
  for(let i = 0; i < sa.length; i++){
    const s1 = sa[i];
    const w1Empty = (s1.wm0 === 0 && s1.wm1 === 0 && s1.wm2 === 0);
    for(let j = 0; j < sb.length; j++){
      const s2 = sb[j];
      if(s1.thu !== s2.thu) continue;
      if(s1.start < s2.end && s2.start < s1.end){
        if(!alt || w1Empty || (s2.wm0 === 0 && s2.wm1 === 0 && s2.wm2 === 0) || ((s1.wm0 & s2.wm0) | (s1.wm1 & s2.wm1) | (s1.wm2 & s2.wm2)) !== 0) return true;
        continue;
      }
      if(gap > 0){
        if(gapDiffZone && (s1.zone === s2.zone || s1.zone === 'ONLINE' || s2.zone === 'ONLINE')) continue;
        const g = s1.end <= s2.start ? s2.start - s1.end : s1.start - s2.end;
        if(g < gap && (w1Empty || (s2.wm0 === 0 && s2.wm1 === 0 && s2.wm2 === 0) || ((s1.wm0 & s2.wm0) | (s1.wm1 & s2.wm1) | (s1.wm2 & s2.wm2)) !== 0)) return true;
      }
    }
  }
  return false;
}

function violatesCore(opt, cfg){
  const rest = cfg.rest instanceof Set ? cfg.rest : new Set(cfg.rest);
  for(const s of opt.sessions){
    if(s.start < 720 && rest.has(s.thu + '-S')) return 'rest';
    if(s.start < EVENING_START && s.end > 720 && rest.has(s.thu + '-C')) return 'rest';
    if(s.end > EVENING_START && rest.has(s.thu + '-T')) return 'rest';
    if(cfg.noEarly && s.start <= EARLY_MAX) return 'edge';
    if(cfg.noLate && s.end > LATE_AFTER) return 'edge';
    for(const b of cfg.busy) if(b.thu === s.thu && s.start < b.end && b.start < s.end) return 'busy';
  }
  return null;
}

function optionHeuristicCore(o, weights, program){
  const W = weights || {early:50, late:40, risk:40};
  let p = 0;
  if(program && o.maQL && o.maQL !== program) p += 4;
  if(o.fresh) p += 45 * ((W.risk || 40) / 50);
  if(o.fill != null && o.fill >= FULL_RATIO) p += 20 * ((W.risk || 40) / 50);
  if(o.smallCap) p += 8 * ((W.risk || 40) / 50);
  o.sessions.forEach(s => {
    if(s.start <= EARLY_MAX) p += 18 * ((W.early || 50) / 50);
    if(s.end > LATE_AFTER) p += 14 * ((W.late || 40) / 50);
  });
  return p;
}

function prepareCore(cfg, db){
  const uidObj = {n:0};
  const burned = cfg.burned instanceof Set ? cfg.burned : new Set(cfg.burned);
  const unknown = cfg.locked.filter(c => !db.classes[c]);
  if(unknown.length) return {ok:false, kind:'unknown', unknown};

  const re = makeFreshRegex(db.maxK);
  const lockedExact = {}, lockedParent = {};
  const autoTN = Object.assign({}, cfg.includeTN || {});

  for(const code of cfg.locked){
    const rows = db.classes[code], hp = rows[0].hp, course = db.courses[hp];
    if(!course) continue;
    const h = hierarchyCore(course, cfg, db);
    if(h.groups[code]){ lockedParent[hp] = code; continue; }

    let raw = null;
    for(const g of Object.values(h.groups)){ raw = g.list.find(o => o.maLop === code); if(raw) break; }
    if(!raw) raw = h.standalone.find(o => o.maLop === code);
    if(!raw) raw = h.unlinkedBT.find(o => o.maLop === code);
    if(!raw) raw = h.tnList.find(o => o.maLop === code);
    if(!raw) raw = h.reserveList.find(o => o.maLop === code);
    if(!raw){
      const k = rows[0].kem;
      const hasLinkedLT = !!(k && k !== code && db.classes[k] && String(db.classes[k][0].loai || '').trim().toUpperCase() === 'LT');
      const isTHtoLT = String(rows[0].loai || '').trim().toUpperCase() === 'TH' && hasLinkedLT;
      const isLab = isLabType(rows[0].loai) && !isTHtoLT && h.hasSeparateTN;
      const isRes = isLabType(rows[0].loai) && rows.every(r => r.thu == null || r.start == null) && rows.some(r => r.isBaoLuu || r.isReserve || detectReserveRow(r.thu, r.start, r.phong, r.loai, r.ghiChu, r.chuY));
      const pr = (!isLab && !isRes && k && k !== code && db.classes[k]) ? db.classes[k].filter(r => !cfg.skipCancelled || !r.cancelled) : [];
      const comb = rows.concat(pr);
      raw = {
        maLop:code, parent:pr.length ? k : null, linkedParent:(isLab && !isRes && k && k !== code && db.classes[k]) ? k : null,
        loai:rows[0].loai, ghiChu:rows[0].ghiChu, chuY:rows[0].chuY || '',
        maQL:rows[0].maQL, teachingType:rows[0].teachingType || '', dotMo:rows[0].dotMo || '',
        notOpenReg:rows.some(r => !!r.notOpenReg), regClosed:rows.some(r => !!r.regClosed),
        rows, parentRows:pr, comb, fresh:isFreshRows(comb, re), isTN:(isLab || isRes), isReserve:isRes, isBaoLuu:isRes, sldk:rows[0].sldk, slmax:rows[0].slmax
      };
    }
    const isUnlinkedBT = h.hasSeparateBT && !raw.isTN && String(raw.loai || '').trim().toUpperCase() === 'BT';
    const bKey = raw.isTN ? (hp + '::TN') : (isUnlinkedBT ? (hp + '::BT') : hp);
    if(raw.isTN){
      autoTN[hp] = true;
      if(raw.linkedParent && !lockedParent[hp]) lockedParent[hp] = raw.linkedParent;
    }
    if(lockedExact[bKey]) return {ok:false, kind:'dup', a:lockedExact[bKey].maLop, b:code, hp:raw.isTN ? hp + ' (' + h.labLabel + ')' : hp};
    lockedExact[bKey] = makeOptCore(raw, course, true, uidObj, bKey);
  }

  const fixedAll = Object.values(lockedExact);
  const fixedTime = fixedAll.filter(o => o.sessions.length > 0);
  const noTimeOpts = fixedAll.filter(o => o.sessions.length === 0);

  for(let i = 0; i < fixedTime.length; i++){
    for(let j = i + 1; j < fixedTime.length; j++){
      if(optConflictCore(fixedTime[i], fixedTime[j], cfg.alt, 0, false)){
        return {ok:false, kind:'lockclash', a:fixedTime[i], b:fixedTime[j]};
      }
    }
  }

  const orGroups = cfg.orGroups || [];
  const inOrSet = new Set();
  orGroups.forEach(g => (g.courses || []).forEach(hp => inOrSet.add(hp)));
  const buckets = [], bad = [];

  function processBucket(hp, course, raws, bKey, labelName, plock){
    const pin = cfg.pinned[bKey];
    const n = {rest:0, edge:0, busy:0, burn:0, fresh:0, pin:0, internal:0, notime:0, lock:0};
    const valid = [], noTimeCands = [];

    for(const raw of raws){
      if(plock && raw.parent !== plock && raw.maLop !== plock) continue;
      if(pin && !pin.includes(raw.maLop)){ n.pin++; continue; }
      if(burned.has(raw.maLop) || (raw.parent && burned.has(raw.parent))){ n.burn++; continue; }
      if(cfg.skipFresh && raw.fresh){ n.fresh++; continue; }
      const opt = makeOptCore(raw, course, !!plock, uidObj, bKey);
      if(!opt.sessions.length){ n.notime++; noTimeCands.push(opt); continue; }
      if(opt.internal){ n.internal++; continue; }
      const v = violatesCore(opt, cfg);
      if(v){ n[v]++; continue; }
      let hit = false;
      for(const f of fixedTime) if(optConflictCore(opt, f, cfg.alt, cfg.minGap, cfg.gapDiffZone)){ hit = true; break; }
      if(hit){ n.lock++; continue; }
      valid.push(opt);
    }

    if(!valid.length && noTimeCands.length > 0 && (n.rest === 0 && n.edge === 0 && n.busy === 0 && n.lock === 0 || (pin && pin.length > 0))){
      noTimeOpts.push(noTimeCands[0]);
      return;
    }

    if(!valid.length){
      const p = [];
      if(!raws.length) p.push('không có lớp mở phù hợp (kiểm tra CTĐT, Trạng thái ĐK hoặc lớp hủy)');
      if(n.fresh) p.push(n.fresh + ' lớp năm nhất K' + db.maxK + ' đang bị bỏ qua');
      if(n.rest) p.push(n.rest + ' lớp rơi vào buổi chọn nghỉ');
      if(n.edge) p.push(n.edge + ' lớp vướng giới hạn Tiết 1 / chiều muộn');
      if(n.busy) p.push(n.busy + ' lớp trùng lịch bận cá nhân');
      if(n.burn) p.push(n.burn + ' lớp đã báo hết chỗ');
      if(n.pin) p.push(n.pin + ' lớp bị loại do ghim thủ công');
      if(n.lock) p.push(n.lock + ' lớp trùng với lớp đang khóa');
      if(n.internal) p.push(n.internal + ' lớp có LT/BT tự chồng giờ');
      if(n.notime) p.push(n.notime + ' lớp không có giờ học');
      bad.push({hp:labelName, name:course.ten, parts:p.length ? p : ['không còn lớp khả dụng']});
    } else {
      valid.sort((a, b) => optionHeuristicCore(a, cfg.weights, cfg.program) - optionHeuristicCore(b, cfg.weights, cfg.program));
      buckets.push({hp:labelName, key:bKey, options:valid});
    }
  }

  // 1. K-of-N Elective Groups
  for(const grp of orGroups){
    const rawHPs = Array.from(new Set(grp.courses || []));
    const gHPs = rawHPs.filter(hp => !!db.courses[hp]);
    if(!gHPs.length) continue;
    const reqPick = Math.max(1, parseInt(grp.pick, 10) || 1);
    const grpTitle = grp.name || gHPs.join(' / ');

    if(reqPick > gHPs.length){
      bad.push({hp:grpTitle, name:'Nhóm chọn ' + reqPick + '/' + rawHPs.length + ' môn', parts:['chỉ có ' + gHPs.length + ' học phần tồn tại trong file hiện tại']});
      continue;
    }

    let satisfied = 0;
    const remainingHPs = [];
    for(const hp of gHPs){
      if(lockedExact[hp]){ satisfied++; continue; }
      if(lockedParent[hp]){
        satisfied++;
        const c = db.courses[hp], h = hierarchyCore(c, cfg, db);
        processBucket(hp, c, flatMain(h), hp, hp, lockedParent[hp]);
        continue;
      }
      remainingHPs.push(hp);
    }

    const remPick = reqPick - satisfied;
    if(remPick <= 0) continue;

    const eligCourses = [];
    for(const hp of remainingHPs){
      const course = db.courses[hp], h = hierarchyCore(course, cfg, db);
      const raws = flatMain(h), pin = cfg.pinned[hp];
      const timedCands = [], noTimeCands = [];
      let blockedByFilter = 0;
      for(const raw of raws){
        if(pin && !pin.includes(raw.maLop)) continue;
        if(burned.has(raw.maLop) || (raw.parent && burned.has(raw.parent))) continue;
        if(cfg.skipFresh && raw.fresh) continue;
        const probe = makeOptCore(raw, course, false, uidObj, 'OR:' + grp.id);
        if(!probe.sessions.length){ noTimeCands.push(raw); continue; }
        if(probe.internal) continue;
        if(violatesCore(probe, cfg)){ blockedByFilter++; continue; }
        let hit = false;
        for(const f of fixedTime) if(optConflictCore(probe, f, cfg.alt, cfg.minGap, cfg.gapDiffZone)){ hit = true; break; }
        if(hit){ blockedByFilter++; continue; }
        timedCands.push(raw);
      }
      if(timedCands.length) eligCourses.push({hp, course, raws:timedCands});
      else if(noTimeCands.length && blockedByFilter === 0) eligCourses.push({hp, course, raws:[noTimeCands[0]]});
    }

    if(eligCourses.length < remPick){
      const availStr = eligCourses.length ? (' (chỉ còn: ' + eligCourses.map(x => x.hp).join(', ') + ')') : '';
      bad.push({
        hp:grpTitle,
        name:'Nhóm chọn ' + reqPick + '/' + gHPs.length + ' môn (' + gHPs.join(', ') + ')',
        parts:['cần chọn ' + remPick + ' môn nhưng chỉ có ' + eligCourses.length + ' môn còn lớp khớp điều kiện hiện tại' + availStr]
      });
      continue;
    }

    const N = eligCourses.length;
    for(let s = 0; s < remPick; s++){
      const bKey = 'OR:' + grp.id + ':' + s;
      const slotOpts = [];
      for(let cIdx = s; cIdx <= N - remPick + s; cIdx++){
        const ec = eligCourses[cIdx];
        for(const raw of ec.raws){
          const opt = makeOptCore(raw, ec.course, false, uidObj, bKey);
          opt.orGroupId = grp.id;
          opt.orSlot = s;
          opt.orCourseIdx = cIdx;
          slotOpts.push(opt);
        }
      }
      slotOpts.sort((a, b) => optionHeuristicCore(a, cfg.weights) - optionHeuristicCore(b, cfg.weights));
      buckets.push({hp:remPick > 1 ? (grpTitle + ' #' + (s + 1)) : grpTitle, key:bKey, options:slotOpts});
    }
  }

  // 2. Individual courses
  const reserveMap = cfg.reserveTN || {};
  const regularHPs = Array.from(new Set(cfg.selected.concat(Object.keys(lockedParent)))).filter(hp => !inOrSet.has(hp));
  for(const hp of regularHPs){
    const course = db.courses[hp];
    if(!course){ bad.push({hp, name:hp, parts:['không có trong file dữ liệu hiện tại']}); continue; }
    const h = hierarchyCore(course, cfg, db);
    if(!lockedExact[hp]) processBucket(hp, course, flatMain(h), hp, hp, lockedParent[hp]);
    if(h.hasSeparateBT && !lockedExact[hp + '::BT']){
      processBucket(hp, course, h.unlinkedBT, hp + '::BT', hp + ' (BT)', null);
    }
    if(!lockedExact[hp + '::TN']){
      if(reserveMap[hp] && h.hasReserveTN){
        // Group 2 Virtual Reserve Lab (NULL time — bypasses conflict checks & emits exact SIS reserve code!)
        const pinTN = cfg.pinned[hp + '::TN'];
        const chosenRes = (pinTN && h.reserveList.find(o => pinTN.includes(o.maLop))) || h.reserveList[0];
        if(chosenRes) noTimeOpts.push(makeOptCore(chosenRes, course, false, uidObj, hp + '::TN'));
      } else if(autoTN[hp] && h.tnList.length > 0){
        processBucket(hp, course, h.tnList, hp + '::TN', hp + ' (' + h.labLabel + ')', null);
      }
    }
  }

  if(bad.length) return {ok:false, kind:'empty', bad};
  return {ok:true, fixed:fixedTime, noTimeOpts, buckets, domains:buckets.map(b => b.options)};
}

function makeSearcherCore(prep, cfg){
  const memo = new Map();
  const conf = (a, b) => {
    const k = a.uid < b.uid ? a.uid * 1048576 + b.uid : b.uid * 1048576 + a.uid;
    let v = memo.get(k);
    if(v === undefined){ v = optConflictCore(a, b, cfg.alt, cfg.minGap, cfg.gapDiffZone); memo.set(k, v); }
    return v;
  };
  function orderCandidates(cands, curList, useDynamic){
    if(!useDynamic || cands.length <= 1 || !curList.length) return cands;
    const W = cfg.weights || {days:50, gap:50, walk:50};
    const wDays = cfg.sortKey === 'days' ? 120 : (W.days || 0);
    const wGap = cfg.sortKey === 'gap' ? 120 : (W.gap || 0);
    const wWalk = cfg.sortKey === 'walk' ? 120 : (W.walk || 0);
    if(wDays < 55 && wGap < 55 && wWalk < 55) return cands;

    const usedDays = new Set(), daySpans = {}, dayZones = {};
    for(const o of curList){
      for(const s of o.sessions){
        usedDays.add(s.thu);
        if(!daySpans[s.thu]) daySpans[s.thu] = [s.start, s.end];
        else { daySpans[s.thu][0] = Math.min(daySpans[s.thu][0], s.start); daySpans[s.thu][1] = Math.max(daySpans[s.thu][1], s.end); }
        (dayZones[s.thu] = dayZones[s.thu] || new Set()).add(s.zone);
      }
    }
    return cands.slice().sort((a, b) => {
      const sc = o => {
        let v = optionHeuristicCore(o, W);
        for(const s of o.sessions){
          if(wDays >= 55 && !usedDays.has(s.thu)) v += wDays * 0.4;
          if(wGap >= 55 && daySpans[s.thu]){
            const sp = daySpans[s.thu];
            const dist = s.start >= sp[1] ? s.start - sp[1] : (s.end <= sp[0] ? sp[0] - s.end : 0);
            if(dist > 60) v += (dist / 60) * (wGap * 0.16);
          }
          if(wWalk >= 55 && dayZones[s.thu] && s.zone !== 'ONLINE' && !dayZones[s.thu].has(s.zone)) v += wWalk * 0.22;
        }
        return v;
      };
      return sc(a) - sc(b);
    });
  }
  const pass = (domains, cap, deadline, useDynamic) => {
    const out = [], curArr = [];
    let trunc = false, steps = 0;
    const dfs = doms => {
      if(out.length >= cap){ trunc = true; return; }
      if((++steps & 1023) === 0 && performance.now() > deadline){ trunc = true; return; }
      if(!doms.length){ out.push(curArr.slice()); return; }
      let bi = 0, bl = doms[0].length;
      for(let i = 1; i < doms.length; i++){ if(doms[i].length < bl){ bl = doms[i].length; bi = i; if(bl <= 1) break; } }
      if(!bl) return;
      const chosen = orderCandidates(doms[bi], curArr, useDynamic);
      for(let k = 0; k < chosen.length; k++){
        const opt = chosen[k];
        const next = []; let dead = false;
        for(let i = 0; i < doms.length; i++){
          if(i === bi) continue;
          const f = doms[i].filter(x => !conf(opt, x));
          if(!f.length){ dead = true; break; }
          next.push(f);
        }
        if(!dead){ curArr.push(opt); dfs(next); curArr.pop(); }
        if(trunc) return;
      }
    };
    dfs(domains);
    return {out, trunc};
  };
  return {pass, conf};
}

function solveAllCore(prep, cfg, max, budget){
  const sr = makeSearcherCore(prep, cfg);
  const t0 = performance.now();
  const seen = new Set(), list = [];
  const add = sol => {
    const k = sol.map(o => o.uid).sort((a, b) => a - b).join(',');
    if(!seen.has(k)){ seen.add(k); list.push(sol); }
  };
  const r0Budget = Math.min(budget * 0.78, max > 3000 ? 3800 : 1800);
  const r0 = sr.pass(prep.domains, max, t0 + r0Budget, true);
  r0.out.forEach(add);
  let complete = !r0.trunc;
  if(!complete && list.length < max){
    const rnd = mulberry32(202602);
    const perPass = Math.max(300, Math.ceil(max / 5));
    for(let p = 0; p < 4 && list.length < max && performance.now() - t0 < budget; p++){
      const sh = prep.domains.map(d => shuffle(d.slice(), rnd));
      const rp = sr.pass(sh, Math.min(max - list.length, perPass), t0 + budget, false);
      rp.out.forEach(add);
    }
  }
  return {list, complete};
}

/* ==========================================================================
   EXACT TOTAL SCHEDULE COUNTER (CONNECTED COMPONENTS + EQUIVALENCE COMPRESSION + BITMASK)
   Computes TRUE exact total schedules (even 50,000 or 2,000,000+) in milliseconds!
   ========================================================================== */
function popcnt32(v){
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

function countExactSolutionsCore(prep, cfg, budgetMs = 2600){
  const doms = prep.domains || [];
  const M = doms.length;
  if(M === 0) return {exact:true, total:'1', totalNum:1, capped:false};
  for(let i = 0; i < M; i++) if(!doms[i].length) return {exact:true, total:'0', totalNum:0, capped:false};

  const deadline = performance.now() + budgetMs;

  // 1. Build conflict graph across buckets -> partition into independent connected components!
  const adj = Array.from({length:M}, () => []);
  const pairHasConflict = (b1, b2) => {
    const d1 = doms[b1], d2 = doms[b2];
    for(let i = 0; i < d1.length; i++){
      for(let j = 0; j < d2.length; j++){
        if(optConflictCore(d1[i], d2[j], cfg.alt, cfg.minGap, cfg.gapDiffZone)) return true;
      }
    }
    return false;
  };
  for(let i = 0; i < M; i++){
    for(let j = i + 1; j < M; j++){
      if(pairHasConflict(i, j)){ adj[i].push(j); adj[j].push(i); }
    }
  }

  const vis = new Uint8Array(M);
  const comps = [];
  for(let i = 0; i < M; i++){
    if(vis[i]) continue;
    const comp = [], q = [i]; vis[i] = 1;
    while(q.length){
      const u = q.pop(); comp.push(u);
      for(const v of adj[u]) if(!vis[v]){ vis[v] = 1; q.push(v); }
    }
    comps.push(comp);
  }

  function countComponent(comp){
    const K = comp.length;
    if(K === 1) return {exact:true, n:BigInt(doms[comp[0]].length)};

    // 2. Equivalence-Class Compression: merge options in bucket u with IDENTICAL conflict vector against all other buckets in comp!
    const rawD = comp.map(b => doms[b]);
    const compD = rawD.map((d, u) => {
      const map = new Map();
      const out = [];
      for(let i = 0; i < d.length; i++){
        const o1 = d[i];
        let sig = '';
        for(let v = 0; v < K; v++){
          if(v === u) continue;
          const dv = rawD[v];
          sig += '|';
          for(let j = 0; j < dv.length; j++){
            sig += optConflictCore(o1, dv[j], cfg.alt, cfg.minGap, cfg.gapDiffZone) ? '0' : '1';
          }
        }
        const prev = map.get(sig);
        if(prev !== undefined){ out[prev].w += 1n; }
        else { map.set(sig, out.length); out.push({opt:o1, w:1n}); }
      }
      return out;
    });

    // 3. Build Uint32Array bitmask compatibility tables on compressed domains!
    const words = compD.map(d => (d.length + 31) >>> 5);
    const compat = Array.from({length:K}, (_, u) =>
      Array.from({length:compD[u].length}, () => Array(K))
    );
    for(let u = 0; u < K; u++){
      for(let v = u + 1; v < K; v++){
        const wu = words[u], wv = words[v];
        for(let i = 0; i < compD[u].length; i++) compat[u][i][v] = new Uint32Array(wv);
        for(let j = 0; j < compD[v].length; j++) compat[v][j][u] = new Uint32Array(wu);
        for(let i = 0; i < compD[u].length; i++){
          const ou = compD[u][i].opt;
          for(let j = 0; j < compD[v].length; j++){
            if(!optConflictCore(ou, compD[v][j].opt, cfg.alt, cfg.minGap, cfg.gapDiffZone)){
              compat[u][i][v][j >>> 5] |= (1 << (j & 31));
              compat[v][j][u][i >>> 5] |= (1 << (i & 31));
            }
          }
        }
      }
    }

    // Fast path K === 2
    if(K === 2){
      let sum = 0n;
      const d0 = compD[0], d1 = compD[1], w1 = words[1];
      for(let i = 0; i < d0.length; i++){
        const m = compat[0][i][1];
        let s1 = 0n;
        for(let w = 0; w < w1; w++){
          let bits = m[w];
          while(bits){
            const lsb = bits & -bits;
            const j = (w << 5) + 31 - Math.clz32(lsb);
            s1 += d1[j].w;
            bits ^= lsb;
          }
        }
        sum += d0[i].w * s1;
      }
      return {exact:true, n:sum};
    }

    // Initial full masks
    const initMasks = compD.map((d, u) => {
      const m = new Uint32Array(words[u]);
      for(let i = 0; i < d.length; i++) m[i >>> 5] |= (1 << (i & 31));
      return m;
    });
    const assigned = new Uint8Array(K);
    let aborted = false, ticks = 0;

    function sumMaskWeight(u, mask){
      const du = compD[u], wu = words[u];
      let s = 0n;
      for(let w = 0; w < wu; w++){
        let bits = mask[w];
        while(bits){
          const lsb = bits & -bits;
          const idx = (w << 5) + 31 - Math.clz32(lsb);
          s += du[idx].w;
          bits ^= lsb;
        }
      }
      return s;
    }

    function dfs(masks, rem){
      if(aborted) return 0n;
      if((++ticks & 2047) === 0 && performance.now() > deadline){ aborted = true; return 0n; }

      if(rem === 1){
        for(let u = 0; u < K; u++) if(!assigned[u]) return sumMaskWeight(u, masks[u]);
      }
      if(rem === 2){
        let u1 = -1, u2 = -1;
        for(let u = 0; u < K; u++) if(!assigned[u]){ if(u1 === -1) u1 = u; else { u2 = u; break; } }
        const m1 = masks[u1], m2 = masks[u2], d1 = compD[u1], d2 = compD[u2], w1 = words[u1], w2 = words[u2];
        let total = 0n;
        for(let w = 0; w < w1; w++){
          let bits = m1[w];
          while(bits){
            const lsb = bits & -bits;
            const i = (w << 5) + 31 - Math.clz32(lsb);
            const cMask = compat[u1][i][u2];
            let s2 = 0n;
            for(let wb = 0; wb < w2; wb++){
              let b2 = m2[wb] & cMask[wb];
              while(b2){
                const lb = b2 & -b2;
                const j = (wb << 5) + 31 - Math.clz32(lb);
                s2 += d2[j].w;
                b2 ^= lb;
              }
            }
            if(s2) total += d1[i].w * s2;
            bits ^= lsb;
          }
        }
        return total;
      }

      // Dynamic MRV: pick unassigned bucket with minimum remaining bits
      let bestU = -1, bestCnt = 1e9;
      for(let u = 0; u < K; u++){
        if(assigned[u]) continue;
        const mu = masks[u], wu = words[u];
        let cnt = 0;
        for(let w = 0; w < wu; w++) cnt += popcnt32(mu[w]);
        if(cnt === 0) return 0n;
        if(cnt < bestCnt){ bestCnt = cnt; bestU = u; if(cnt === 1) break; }
      }

      assigned[bestU] = 1;
      const du = compD[bestU], mu = masks[bestU], wu = words[bestU];
      let sum = 0n;
      for(let w = 0; w < wu; w++){
        let bits = mu[w];
        while(bits){
          const lsb = bits & -bits;
          const i = (w << 5) + 31 - Math.clz32(lsb);
          bits ^= lsb;
          const nextMasks = masks.slice();
          let dead = false;
          for(let v = 0; v < K; v++){
            if(assigned[v]) continue;
            const mv = masks[v], cv = compat[bestU][i][v], wv = words[v];
            const nm = new Uint32Array(wv);
            let any = 0;
            for(let wb = 0; wb < wv; wb++){ const val = mv[wb] & cv[wb]; nm[wb] = val; any |= val; }
            if(!any){ dead = true; break; }
            nextMasks[v] = nm;
          }
          if(!dead){
            const sub = dfs(nextMasks, rem - 1);
            if(sub) sum += du[i].w * sub;
            if(aborted){ assigned[bestU] = 0; return sum; }
          }
        }
      }
      assigned[bestU] = 0;
      return sum;
    }

    const res = dfs(initMasks, K);
    return {exact:!aborted, n:res};
  }

  let totalBig = 1n, allExact = true;
  for(const comp of comps){
    const r = countComponent(comp);
    if(!r.exact) allExact = false;
    totalBig *= r.n;
    if(totalBig === 0n) break;
  }
  const totalNum = totalBig <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(totalBig) : Number.MAX_SAFE_INTEGER;
  return {exact:allExact, total:totalBig.toString(), totalNum, capped:!allExact};
}

function countSolutionsCore(cfg, db, cap, ms){
  const prep = prepareCore(cfg, db);
  if(!prep.ok) return {n:0, capped:false};
  const sr = makeSearcherCore(prep, cfg);
  const r = sr.pass(prep.domains, cap, performance.now() + ms, false);
  return {n:r.out.length, capped:r.trunc};
}

function pairConflictsCore(prep, cfg){
  const sr = makeSearcherCore(prep, cfg), out = [];
  for(let i = 0; i < prep.buckets.length; i++){
    for(let j = i + 1; j < prep.buckets.length; j++){
      let ok = false;
      for(const a of prep.buckets[i].options){
        for(const b of prep.buckets[j].options){
          if(!sr.conf(a, b)){ ok = true; break; }
        }
        if(ok) break;
      }
      if(!ok) out.push([prep.buckets[i].hp, prep.buckets[j].hp]);
    }
  }
  return out;
}

function buildRecoveryCandidatesCore(cfg, db, includeCourseDrop){
  const list = [];
  const burned = cfg.burned instanceof Set ? cfg.burned : new Set(cfg.burned);
  const rest = cfg.rest instanceof Set ? cfg.rest : new Set(cfg.rest);

  if(cfg.locked.length){
    cfg.locked.forEach(code => {
      const hp = db.classes[code] ? db.classes[code][0].hp : '';
      list.push({cat:'lock', label:'Bỏ khóa lớp ' + code + (hp ? ' (' + hp + ')' : ''), patch:{locked:cfg.locked.filter(x => x !== code)}});
    });
    if(cfg.locked.length > 1) list.push({cat:'lock', label:'Mở khóa toàn bộ ' + cfg.locked.length + ' lớp đang khóa', patch:{locked:[]}});
  }
  if(burned.size){
    Array.from(burned).forEach(code => {
      const hp = db.classes[code] ? db.classes[code][0].hp : '';
      list.push({cat:'lock', label:'Khôi phục lớp hết chỗ ' + code + (hp ? ' (' + hp + ')' : ''), patch:{burned:Array.from(burned).filter(x => x !== code)}});
    });
    if(burned.size > 1) list.push({cat:'lock', label:'Khôi phục tất cả ' + burned.size + ' lớp hết chỗ', patch:{burned:[]}});
  }
  const pinKeys = Object.keys(cfg.pinned);
  if(pinKeys.length){
    pinKeys.forEach(k => {
      const nextPin = Object.assign({}, cfg.pinned); delete nextPin[k];
      list.push({cat:'lock', label:'Bỏ ghim chọn lớp thủ công ' + k.replace('::TN', ' (TN)'), patch:{pinned:nextPin}});
    });
    if(pinKeys.length > 1) list.push({cat:'lock', label:'Bỏ ghim thủ công tất cả các môn', patch:{pinned:{}}});
  }

  if(cfg.onlyOpenReg && db.hasRegStatusCol) list.push({cat:'settings', label:'Tắt “Chỉ lấy lớp đang mở Đăng ký” (xem cả Kết thúc ĐK / Đang xếp)', patch:{onlyOpenReg:false}});
  if(!cfg.alt) list.push({cat:'settings', label:'Bật “Học xen kẽ khác tuần”', patch:{alt:true}});
  if(cfg.skipFresh) list.push({cat:'settings', label:'Tắt “Bỏ lớp năm nhất (K' + db.maxK + ')”', patch:{skipFresh:false}});
  if(cfg.noEarly) list.push({cat:'settings', label:'Tắt “Tránh Tiết 1 (06:45)”', patch:{noEarly:false}});
  if(cfg.noLate) list.push({cat:'settings', label:'Tắt “Tránh chiều muộn”', patch:{noLate:false}});
  if(cfg.minGap === 30) list.push({cat:'settings', label:'Giảm “Nghỉ tối thiểu giữa 2 ca” xuống 15 phút', patch:{minGap:15}});
  if(cfg.minGap > 0) list.push({cat:'settings', label:'Đặt “Nghỉ tối thiểu giữa 2 ca” về 0 phút', patch:{minGap:0}});
  if(cfg.minGap > 0 && !cfg.gapDiffZone) list.push({cat:'settings', label:'Bật “Chỉ ép khoảng nghỉ khi khác khu/tòa”', patch:{gapDiffZone:true}});
  if(cfg.strictProg) list.push({cat:'settings', label:'Tắt “Chỉ đúng CTĐT” (cho phép ghép lớp CTĐT khác)', patch:{strictProg:false}});
  if(cfg.skipCancelled && includeCourseDrop) list.push({cat:'settings', label:'Tắt “Ẩn lớp đã hủy” (chỉ xem tham khảo)', patch:{skipCancelled:false}});

  if(cfg.busy.length){
    cfg.busy.forEach(b => {
      list.push({cat:'settings', label:'Bỏ lịch bận ' + DAY_S[b.thu] + ' ' + fmtMin(b.start) + '–' + fmtMin(b.end) + (b.label ? ' (' + b.label + ')' : ''), patch:{busy:cfg.busy.filter(x => x.id !== b.id)}});
    });
    if(cfg.busy.length > 1) list.push({cat:'settings', label:'Bỏ toàn bộ ' + cfg.busy.length + ' khung lịch bận cá nhân', patch:{busy:[]}});
  }

  const restArr = Array.from(rest).sort();
  const amRest = restArr.filter(k => k.endsWith('-S'));
  const pmRest = restArr.filter(k => k.endsWith('-C'));
  const evRest = restArr.filter(k => k.endsWith('-T'));
  restArr.forEach(k => {
    const [d, p] = k.split('-');
    const lbl = p === 'S' ? 'sáng ' : p === 'C' ? 'chiều ' : 'tối ';
    list.push({cat:'settings', label:'Bỏ nghỉ ' + lbl + DAY_F[d], patch:{rest:restArr.filter(x => x !== k)}});
  });
  if(amRest.length > 1 && amRest.length < restArr.length) list.push({cat:'settings', label:'Mở lại toàn bộ các buổi sáng (' + amRest.length + ' buổi)', patch:{rest:restArr.filter(x => !x.endsWith('-S'))}});
  if(pmRest.length > 1 && pmRest.length < restArr.length) list.push({cat:'settings', label:'Mở lại toàn bộ các buổi chiều (' + pmRest.length + ' buổi)', patch:{rest:restArr.filter(x => !x.endsWith('-C'))}});
  if(evRest.length > 1 && evRest.length < restArr.length) list.push({cat:'settings', label:'Mở lại toàn bộ các buổi tối (' + evRest.length + ' buổi)', patch:{rest:restArr.filter(x => !x.endsWith('-T'))}});
  if(restArr.length > 1) list.push({cat:'settings', label:'Mở toàn bộ lịch nghỉ (' + restArr.length + ' buổi)', patch:{rest:[]}});

  Object.keys(cfg.includeTN || {}).forEach(hp => {
    if(cfg.includeTN[hp] && !(cfg.reserveTN && cfg.reserveTN[hp])){
      const c = db.courses[hp];
      const h = c ? hierarchyCore(c, cfg, db) : null;
      if(h && h.hasReserveTN){
        const nextRes = Object.assign({}, cfg.reserveTN, {[hp]:true});
        list.push({cat:'settings', label:'Chuyển ' + hp + ' sang lớp Bảo lưu TN (nếu đã qua TN kỳ trước)', patch:{reserveTN:nextRes}});
      }
      const nextTN = Object.assign({}, cfg.includeTN); nextTN[hp] = false;
      list.push({cat:'settings', label:'Tạm tắt “Kèm ' + (h ? h.labLabel : 'TN') + '” cho học phần ' + hp, patch:{includeTN:nextTN}});
    }
  });

  (cfg.orGroups || []).forEach(grp => {
    const k = Math.max(1, parseInt(grp.pick, 10) || 1);
    const nm = grp.name || (grp.courses || []).join('/');
    if(k > 1){
      const nextOr = cfg.orGroups.map(g => g.id === grp.id ? Object.assign({}, g, {pick:k - 1}) : g);
      list.push({cat:'course', label:'Giảm nhóm “' + nm + '” xuống chọn ' + (k - 1) + '/' + (grp.courses || []).length + ' môn', patch:{orGroups:nextOr}});
    }
    if(includeCourseDrop && (cfg.selected.length + cfg.orGroups.length) > 1){
      const nextOr = cfg.orGroups.filter(g => g.id !== grp.id);
      list.push({cat:'course', label:'Tạm bỏ nhóm tự chọn “' + nm + '”', patch:{orGroups:nextOr}});
    }
  });

  if(includeCourseDrop && cfg.selected.length > 1){
    cfg.selected.forEach(hp => {
      const c = db.courses[hp];
      const nextSel = cfg.selected.filter(x => x !== hp);
      const nextLock = cfg.locked.filter(code => !(db.classes[code] && db.classes[code][0].hp === hp));
      list.push({cat:'course', label:'Tạm xóa học phần ' + hp + (c ? ' — ' + c.ten : ''), patch:{selected:nextSel, locked:nextLock}});
    });
  }
  return list;
}

function evalRecoveryCore(cfg, db, baseN, baseCapped, includeCourseDrop){
  const out = [], CAP = 300;
  const cands = buildRecoveryCandidatesCore(cfg, db, includeCourseDrop);
  for(const cand of cands){
    const r = countSolutionsCore(Object.assign({}, cfg, cand.patch), db, CAP, 75);
    const gain = r.n - baseN;
    if(r.n > 0 && gain > 0 && !(baseCapped && r.capped)) out.push({cand, n:r.n, capped:r.capped, gain});
  }
  if(baseN === 0 && out.length === 0){
    const combos = [
      {cat:'settings', label:'Mở toàn bộ lịch nghỉ + tắt Tránh Tiết 1 / Chiều muộn / Khoảng nghỉ', patch:{rest:[], noEarly:false, noLate:false, minGap:0, busy:[]}},
      {cat:'lock', label:'Mở khóa tất cả lớp + bỏ ghim thủ công + khôi phục lớp hết chỗ', patch:{locked:[], pinned:{}, burned:[]}},
      {cat:'settings', label:'Nới toàn bộ cài đặt lọc (giữ nguyên danh sách môn học)', patch:{rest:[], busy:[], noEarly:false, noLate:false, minGap:0, alt:true, skipFresh:false, strictProg:false, onlyOpenReg:false, locked:[], pinned:{}, burned:[]}}
    ];
    for(const cand of combos){
      const r = countSolutionsCore(Object.assign({}, cfg, cand.patch), db, CAP, 130);
      if(r.n > 0){ out.push({cand, n:r.n, capped:r.capped, gain:r.n}); break; }
    }
  }
  const rank = c => c === 'lock' ? 0 : c === 'settings' ? 1 : 2;
  out.sort((a, b) => rank(a.cand.cat) - rank(b.cand.cat) || b.gain - a.gain);
  return out;
}

/* ==========================================================================
   EVALUATION, ROUTING, SCORING & WORKER-READY LOCKED SCHEDULE OPTIMIZER
   ========================================================================== */
function routing(sessions){
  const alerts = []; let pen = 0; const byDay = {};
  sessions.forEach(s => (byDay[s.thu] = byDay[s.thu] || []).push(s));
  for(const d in byDay){
    const l = byDay[d].slice().sort((a, b) => a.start - b.start);
    for(let i = 0; i < l.length; i++){
      for(let j = i + 1; j < l.length; j++){
        const a = l[i], b = l[j], gap = b.start - a.end;
        if(gap < 0) continue;
        if(gap > 35) break;
        if(!weeksOverlap(a.weeks, b.weeks)) continue;
        const w = walkInfo(a.zone, b.zone);
        if(w.m >= 450){
          const urgent = w.min >= gap;
          pen += urgent ? 3 : 1;
          alerts.push({thu:+d, from:a.phong || ZONES[a.zone].n, to:b.phong || ZONES[b.zone].n, fromHp:a.hp, toHp:b.hp, gap, m:w.m, min:w.min, urgent});
        }
      }
    }
  }
  return {alerts, pen};
}

function evaluate(opts, noTimeOpts = []){
  const sessions = [];
  opts.forEach(o => o.sessions.forEach(s => sessions.push(s)));
  const days = new Set(), am = new Set(), pm = new Set(), byDay = {};
  let early = 0, late = 0, mins = 0, amMins = 0, pmMins = 0;
  sessions.forEach(s => {
    days.add(s.thu); (byDay[s.thu] = byDay[s.thu] || []).push(s);
    if(s.start < 720){ am.add(s.thu); amMins += Math.max(0, Math.min(720, s.end) - s.start); }
    if(s.end > 720){ pm.add(s.thu); pmMins += Math.max(0, s.end - Math.max(720, s.start)); }
    if(s.start <= EARLY_MAX) early++;
    if(s.end > LATE_AFTER) late++;
    mins += s.end - s.start;
  });
  let gap = 0;
  for(const d in byDay){
    const l = byDay[d].slice().sort((a, b) => a.start - b.start);
    let end = l[0].end;
    for(let i = 1; i < l.length; i++){
      const s = l[i];
      if(s.start > end){
        let g = s.start - end;
        g -= Math.max(0, Math.min(s.start, 750) - Math.max(end, 705));
        if(g > 20) gap += g;
      }
      end = Math.max(end, s.end);
    }
  }
  const r = routing(sessions);
  const freeDays = [];
  for(let d = 2; d <= 7; d++) if(!days.has(d)) freeDays.push(DAY_S[d]);
  const span = days.has(8) ? 7 : 6;
  const amFree = span - am.size, pmFree = span - pm.size;
  const allOpts = opts.concat(noTimeOpts);
  const m = {
    days:days.size, early, late, gap, walkN:r.alerts.length, walkPen:r.pen,
    fresh:allOpts.filter(o => o.fresh).length,
    full:allOpts.filter(o => o.fill != null && o.fill >= FULL_RATIO).length,
    smallCap:allOpts.filter(o => o.smallCap).length,
    mins, amMins, pmMins, amFree, pmFree, totalFree:amFree + pmFree, freeDays
  };
  return {opts, noTimeOpts, allOpts, sessions, routing:r, m, score:0, sig:allOpts.map(o => o.maLop).sort().join(',')};
}

function scoreWithWeights(m, W){
  const p = {
    days:Math.max(0, m.days - 2) / 4,
    early:m.early / 4,
    late:m.late / 4,
    gap:m.gap / 360,
    walk:m.walkPen / 6,
    risk:(m.fresh + m.full * 0.6 + (m.smallCap || 0) * 0.25) / 4
  };
  let tw = 0, pen = 0;
  for(const k in p){ tw += W[k]; pen += W[k] * Math.min(1, p[k]); }
  return tw ? Math.round(100 - 88 * pen / tw) : 100;
}

const SORTS = {
  smart:(a, b) => b.score - a.score || a.m.gap - b.m.gap || a.m.days - b.m.days,
  days:(a, b) => a.m.days - b.m.days || b.score - a.score,
  morning_free:(a, b) => b.m.amFree - a.m.amFree || b.score - a.score,
  afternoon_free:(a, b) => b.m.pmFree - a.m.pmFree || b.score - a.score,
  total_free:(a, b) => b.m.totalFree - a.m.totalFree || b.score - a.score,
  morning_min:(a, b) => a.m.amMins - b.m.amMins || b.score - a.score,
  afternoon_min:(a, b) => a.m.pmMins - b.m.pmMins || b.score - a.score,
  gap:(a, b) => a.m.gap - b.m.gap || b.score - a.score,
  early:(a, b) => a.m.early - b.m.early || b.score - a.score,
  late:(a, b) => a.m.late - b.m.late || b.score - a.score,
  walk:(a, b) => a.m.walkPen - b.m.walkPen || b.score - a.score,
  fresh:(a, b) => a.m.fresh - b.m.fresh || b.score - a.score
};

function optimizeScheduleCore(baseOpts, baseNoTime, maxSwaps, frozenKeys, goalKey, goalWeights, cfg, db){
  const frozenSet = frozenKeys instanceof Set ? frozenKeys : new Set(frozenKeys || []);
  const W = goalWeights || cfg.weights;
  const baseEntry = evaluate(baseOpts, baseNoTime);
  baseEntry.score = scoreWithWeights(baseEntry.m, W);
  const baseM = baseEntry.m, baseSc = baseEntry.score;

  const burned = cfg.burned instanceof Set ? cfg.burned : new Set(cfg.burned);
  const uidObj = {n:80000};
  const altsByIdx = baseOpts.map(o => {
    const bKey = o.bucketKey || (o.isTN ? o.hp + '::TN' : o.hp);
    if(frozenSet.has(bKey)) return [];
    const course = db.courses[o.hp]; if(!course) return [];
    const h = hierarchyCore(course, cfg, db);
    const pool = o.isTN ? h.tnList : flatMain(h);
    const arr = [];
    for(const raw of pool){
      if(raw.maLop === o.maLop) continue;
      if(burned.has(raw.maLop) || (raw.parent && burned.has(raw.parent))) continue;
      if(cfg.skipFresh && raw.fresh) continue;
      const cand = makeOptCore(raw, course, false, uidObj, bKey);
      if(!cand.sessions.length || cand.internal) continue;
      if(violatesCore(cand, cfg)) continue;
      arr.push(cand);
    }
    arr.sort((a, b) => optionHeuristicCore(a, W) - optionHeuristicCore(b, W));
    return arr;
  });

  const seenSig = new Set([baseEntry.sig]);
  const cands = [];
  const hasAnyClash = list => {
    for(let a = 0; a < list.length; a++){
      for(let b = a + 1; b < list.length; b++){
        if(optConflictCore(list[a], list[b], cfg.alt, cfg.minGap, cfg.gapDiffZone)) return true;
      }
    }
    return false;
  };
  const baseClashed = hasAnyClash(baseOpts);

  const consider = (newOpts, diffs) => {
    if(hasAnyClash(newOpts)) return;
    const ev = evaluate(newOpts, baseNoTime);
    if(seenSig.has(ev.sig)) return;
    seenSig.add(ev.sig);
    ev.score = scoreWithWeights(ev.m, W);
    const deltaScore = ev.score - baseSc;
    const improvedMetric = (
      baseClashed ||
      ev.m.days < baseM.days ||
      ev.m.gap < baseM.gap - 20 ||
      ev.m.early < baseM.early ||
      ev.m.late < baseM.late ||
      ev.m.walkN < baseM.walkN ||
      ev.m.fresh < baseM.fresh
    );
    if(deltaScore > 0 || (deltaScore >= 0 && improvedMetric) || baseClashed){
      cands.push({entry:ev, diffs, deltaScore, baseScore:baseSc, baseM});
    }
  };

  for(let i = 0; i < baseOpts.length; i++){
    if(!altsByIdx[i].length) continue;
    const others = baseOpts.filter((_, j) => j !== i);
    for(const alt of altsByIdx[i]){
      let clash = false;
      for(const o of others) if(optConflictCore(alt, o, cfg.alt, cfg.minGap, cfg.gapDiffZone)){ clash = true; break; }
      if(clash) continue;
      const nextOpts = baseOpts.map((o, j) => j === i ? alt : o);
      consider(nextOpts, [{hp:baseOpts[i].hp, ten:baseOpts[i].ten, isTN:baseOpts[i].isTN, from:baseOpts[i], to:alt}]);
    }
  }

  if(maxSwaps >= 2 && maxSwaps < 99){
    const tLimit = performance.now() + 450;
    for(let i = 0; i < baseOpts.length && performance.now() < tLimit; i++){
      if(!altsByIdx[i].length) continue;
      for(let j = i + 1; j < baseOpts.length && performance.now() < tLimit; j++){
        if(!altsByIdx[j].length) continue;
        const fixedRest = baseOpts.filter((_, k) => k !== i && k !== j);
        const listI = altsByIdx[i].filter(a => !fixedRest.some(o => optConflictCore(a, o, cfg.alt, cfg.minGap, cfg.gapDiffZone))).slice(0, 24);
        if(!listI.length) continue;
        const listJ = altsByIdx[j].filter(b => !fixedRest.some(o => optConflictCore(b, o, cfg.alt, cfg.minGap, cfg.gapDiffZone))).slice(0, 24);
        if(!listJ.length) continue;
        for(const a of listI){
          for(const b of listJ){
            if(optConflictCore(a, b, cfg.alt, cfg.minGap, cfg.gapDiffZone)) continue;
            const nextOpts = baseOpts.map((o, k) => k === i ? a : k === j ? b : o);
            consider(nextOpts, [
              {hp:baseOpts[i].hp, ten:baseOpts[i].ten, isTN:baseOpts[i].isTN, from:baseOpts[i], to:a},
              {hp:baseOpts[j].hp, ten:baseOpts[j].ten, isTN:baseOpts[j].isTN, from:baseOpts[j], to:b}
            ]);
          }
        }
      }
    }
  }

  if(maxSwaps >= 99){
    const baseByKey = new Map();
    const selHPs = [], incTN = {}, freeLocks = [];
    baseOpts.forEach(o => {
      const bKey = o.bucketKey || (o.isTN ? o.hp + '::TN' : o.hp);
      baseByKey.set(bKey, o);
      if(!selHPs.includes(o.hp)) selHPs.push(o.hp);
      if(o.isTN) incTN[o.hp] = true;
      if(frozenSet.has(bKey)) freeLocks.push(o.maLop);
    });
    const freeCfg = Object.assign({}, cfg, {selected:selHPs, orGroups:[], includeTN:incTN, locked:freeLocks, weights:W});
    const prep = prepareCore(freeCfg, db);
    if(prep.ok){
      const res = solveAllCore(prep, freeCfg, 260, 520);
      res.list.forEach(sol => {
        const full = prep.fixed.concat(sol);
        const diffs = [];
        full.forEach(candOpt => {
          const bKey = candOpt.isTN ? (candOpt.hp + '::TN') : candOpt.hp;
          const orig = baseByKey.get(bKey);
          if(orig && orig.maLop !== candOpt.maLop){
            diffs.push({hp:orig.hp, ten:orig.ten, isTN:orig.isTN, from:orig, to:candOpt});
          }
        });
        if(diffs.length) consider(full, diffs);
      });
    }
  }

  cands.sort((a, b) => {
    if(goalKey === 'fewdays' && a.entry.m.days !== b.entry.m.days) return a.entry.m.days - b.entry.m.days;
    if(goalKey === 'sleepin' && a.entry.m.early !== b.entry.m.early) return a.entry.m.early - b.entry.m.early;
    if(goalKey === 'compact' && a.entry.m.gap !== b.entry.m.gap) return a.entry.m.gap - b.entry.m.gap;
    return b.deltaScore - a.deltaScore || a.diffs.length - b.diffs.length || a.entry.m.days - b.entry.m.days;
  });

  return {baseEntry, results:cands.slice(0, 18)};
}

TKB.solverCore = {
  formatWeekRanges, formatRoomSummary, hierarchyCore, flatMain, makeOptCore, optConflictCore, violatesCore, optionHeuristicCore, prepareCore, makeSearcherCore, solveAllCore, countExactSolutionsCore, countSolutionsCore, pairConflictsCore, buildRecoveryCandidatesCore, evalRecoveryCore, routing, evaluate, scoreWithWeights, SORTS, optimizeScheduleCore
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
