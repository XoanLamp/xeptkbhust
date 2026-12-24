/* ==========================================================================
   PURE UTILITIES & HUST DOMAIN PARSERS (SHARED BY MAIN THREAD & WORKERS)
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const DAY_S = {2:'T2', 3:'T3', 4:'T4', 5:'T5', 6:'T6', 7:'T7', 8:'CN'};
const DAY_F = {2:'Thứ 2', 3:'Thứ 3', 4:'Thứ 4', 5:'Thứ 5', 6:'Thứ 6', 7:'Thứ 7', 8:'Chủ nhật'};
const EARLY_MAX = 415;       // 06:55 (Tiết 1 = 06:45)
const LATE_AFTER = 1020;     // 17:00
const EVENING_START = 1050;  // 17:30 (Kíp Tối)
const FULL_RATIO = 0.85;

const PERIODS = [
  [1,405,450],[2,450,495],[3,505,550],[4,560,605],[5,615,660],[6,660,705],
  [7,750,795],[8,795,840],[9,850,895],[10,905,950],[11,960,1005],[12,1005,1050],
  [13,1065,1110],[14,1110,1155],[15,1165,1210],[16,1210,1255]
];

const ZONES = {
  D:{n:'Khu D (D3–D9)', x:0, y:0},
  C:{n:'Khu C (C1–C10)', x:240, y:-180},
  B:{n:'Khu B (B1 / TTB)', x:480, y:-290},
  TC:{n:'Tạ Quang Bửu / Nhà T', x:450, y:190},
  TT:{n:'Thể thao / NTD', x:690, y:360},
  ONLINE:{n:'Trực tuyến', x:0, y:0},
  OTHER:{n:'Khu khác', x:260, y:0}
};

const norm = s => String(s == null ? '' : s)
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();

const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({
  '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
}[m]));

const pad2 = n => String(n).padStart(2, '0');
const fmtMin = m => pad2(Math.floor(m / 60)) + ':' + pad2(m % 60);
const fmtNum = n => Number.isInteger(n) ? String(n) : String(+n.toFixed(1));

function parseClock(v){
  if(v == null || v === '') return null;
  if(typeof v === 'number' && v > 0 && v < 1) return Math.round(v * 1440);
  const s = String(v).trim();
  const m = s.match(/^(\d{1,2})[:hH](\d{2})$/);
  if(m) return +m[1] * 60 + +m[2];
  const d = s.replace(/\D/g, '');
  if(d.length === 3 || d.length === 4){
    const h = +d.slice(0, -2), mn = +d.slice(-2);
    if(h <= 23 && mn < 60) return h * 60 + mn;
  }
  return null;
}

function parseRange(s){
  if(!s) return null;
  const p = String(s).split(/[-–—~]|đến|to/i).map(x => x.trim()).filter(Boolean);
  if(p.length < 2) return null;
  const a = parseClock(p[0]), b = parseClock(p[1]);
  return (a != null && b != null && b > a) ? {s:a, e:b} : null;
}

function parsePeriodFallback(bdVal, ktVal, kipVal){
  const bd = parseInt(bdVal, 10), kt = parseInt(ktVal, 10);
  // Strict period range 1..16 only (guards against HUST mixed BD/KT clock integers like 750, 1040, 1315!)
  if(isNaN(bd) || isNaN(kt) || bd < 1 || bd > 16 || kt < bd || kt > 16) return null;
  let offset = 0;
  const k = norm(kipVal || '');
  if(bd <= 6 && kt <= 6){
    if(k.includes('chieu')) offset = 6;
    else if(k.includes('toi')) offset = 12;
  }
  const p1 = PERIODS.find(p => p[0] === bd + offset);
  const p2 = PERIODS.find(p => p[0] === kt + offset);
  return (p1 && p2) ? {s:p1[1], e:p2[2]} : null;
}

function parseDay(v){
  if(v == null || v === '') return null;
  const s = norm(v);
  if(!s || s === 'null') return null;
  if(/^(cn|chu nhat|sun|8)$/.test(s)) return 8;
  const m = s.match(/([2-8])/);
  return m ? +m[1] : null;
}

function parseWeeks(v){
  const out = new Set();
  if(!v) return out;
  const cleaned = String(v).trim();
  if(!cleaned || /^null$/i.test(cleaned)) return out;
  // Tolerates dirty HUST week formats across 5 semesters: "45.46", "32,33.34,35", "26-32; 35-39", trailing commas
  cleaned.replace(/[.;\s]+/g, ',').split(',').forEach(tok => {
    tok = tok.trim(); if(!tok) return;
    const r = tok.match(/^(\d+)\s*[-–—]\s*(\d+)$/);
    if(r){
      const a = +r[1], b = +r[2];
      for(let w = Math.min(a, b); w <= Math.max(a, b) && w < 90; w++) if(w > 0) out.add(w);
    } else if(/^\d+$/.test(tok)){
      const w = +tok; if(w > 0 && w < 90) out.add(w);
    }
  });
  return out;
}

function weeksToMask(weeks){
  let mask = 0n;
  if(!weeks) return mask;
  if(weeks instanceof Set){
    for(const w of weeks) if(w > 0 && w < 90) mask |= (1n << BigInt(w));
  } else if(Array.isArray(weeks)){
    for(let i = 0; i < weeks.length; i++){
      const w = weeks[i];
      if(w > 0 && w < 90) mask |= (1n << BigInt(w));
    }
  }
  return mask;
}

function weeksToBits3(weeks){
  let b0 = 0, b1 = 0, b2 = 0;
  if(!weeks) return [0, 0, 0];
  const add = w => {
    if(w <= 0 || w >= 96) return;
    if(w < 32) b0 |= (1 << w);
    else if(w < 64) b1 |= (1 << (w - 32));
    else b2 |= (1 << (w - 64));
  };
  if(weeks instanceof Set){ for(const w of weeks) add(w); }
  else if(Array.isArray(weeks)){ for(let i = 0; i < weeks.length; i++) add(weeks[i]); }
  return [b0, b1, b2];
}

function weeksOverlap(a, b){
  if(!a || !b || !a.size || !b.size) return true;
  const [sm, bg] = a.size <= b.size ? [a, b] : [b, a];
  for(const w of sm) if(bg.has(w)) return true;
  return false;
}

function shortWeekTag(weeks){
  const arr = (weeks instanceof Set ? Array.from(weeks) : (Array.isArray(weeks) ? weeks : [])).slice().sort((a, b) => a - b);
  if(!arr.length) return '';
  if(arr.length >= 14) return '';
  const allEven = arr.every(w => w % 2 === 0);
  const allOdd = arr.every(w => w % 2 === 1);
  if(arr.length >= 3 && allEven) return 'Chẵn';
  if(arr.length >= 3 && allOdd) return 'Lẻ';
  // Compact exact week range (e.g. "T.27-30" or "T.28-32,34") so alternating labs are immediately clear!
  const parts = [];
  let s = arr[0], p = arr[0];
  for(let i = 1; i < arr.length; i++){
    if(arr[i] === p + 1) p = arr[i];
    else { parts.push(s === p ? String(s) : (s + '-' + p)); s = p = arr[i]; }
  }
  parts.push(s === p ? String(s) : (s + '-' + p));
  const rng = 'T.' + parts.join(',');
  return rng.length <= 11 ? rng : (arr.length + ' tuần');
}

function zoneOf(room){
  const u = norm(room || '').toUpperCase().replace(/\s+/g, '');
  if(!u || /ONLINE|TEAMS|ZOOM|MS-?TEAMS|TRUCTUYEN/.test(u)) return 'ONLINE';
  if(/^(TC|TQB|TV|T-|T\d|NHAT)/.test(u) || /TQB/.test(u)) return 'TC';
  if(/^D[2-9]/.test(u)) return 'D';
  if(/^C\d/.test(u)) return 'C';
  if(/^(B\d|TTB\d)/.test(u)) return 'B';
  if(/^(NTD|SVD|SAN|BEBOI|THE|GYM)/.test(u)) return 'TT';
  return 'OTHER';
}

function walkInfo(z1, z2){
  if(!z1 || !z2 || z1 === z2 || z1 === 'ONLINE' || z2 === 'ONLINE') return {m:0, min:0};
  const a = ZONES[z1] || ZONES.OTHER, b = ZONES[z2] || ZONES.OTHER;
  const m = Math.round(Math.hypot(a.x - b.x, a.y - b.y) * 1.15);
  return {m, min:Math.max(1, Math.round(m / 72))};
}

function mulberry32(seed){
  return () => {
    seed |= 0; seed = seed + 0x6D2B79F5 | 0;
    let t = Math.imul(seed ^ seed >>> 15, 1 | seed);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

function shuffle(arr, rnd){
  for(let i = arr.length - 1; i > 0; i--){
    const j = Math.floor(rnd() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function combNK(n, k){
  if(k < 0 || k > n) return 0;
  k = Math.min(k, n - k);
  let r = 1;
  for(let i = 1; i <= k; i++) r = Math.round(r * (n - k + i) / i);
  return r;
}

function makeFreshRegex(maxK){
  return new RegExp('(?:^|[^A-Z0-9])K' + maxK + '(?:[SC](?![A-Z0-9])|(?![A-Z0-9]))', 'i');
}

function isFreshRow(r, re){
  const gc = r.ghiChu || '', cy = r.chuY || '';
  if(re.test(gc) || re.test(cy)) return true;
  if(norm(cy).includes('nam nhat') || norm(gc).includes('nam nhat')) return true;
  return false;
}

function isFreshRows(rows, re){
  return rows.some(r => isFreshRow(r, re));
}

function normalizeLoai(loai){
  const raw = String(loai || '').trim();
  if(!raw || /^null$/i.test(raw)) return 'LT';
  const compact = raw.replace(/\s*\+\s*/g, '+').replace(/\s+/g, ' ');
  const u = compact.toUpperCase();
  if(u === 'DA') return 'ĐA';
  if(u === 'DATN') return 'ĐATN';
  if(u === 'LT+BT' || u === 'LT' || u === 'BT' || u === 'TN' || u === 'TH' || u === 'TT' || u === 'KLTN') return u;
  return compact;
}

function isCancelledStatus(tt){
  const s = String(tt || '').trim();
  if(!s) return false;
  const n = norm(s);
  return /huy\s*lop/.test(n) || n === 'huy' || /\bcancel/i.test(s);
}

function isOpenRegStatus(tt){
  const n = norm(tt || '');
  return n.includes('dang ky') || n.includes('dieu chinh');
}

function isLabType(loai){
  const t = String(loai || '').trim().toUpperCase().replace(/\s+/g, '');
  return t === 'TN' || t === 'TH' || t === 'TN+TH' || t === 'TH+TN';
}

/* Spec §3.2: Separate isNoSchedule vs strict isBaoLuu (ONLY TN/TH classes with NULL schedule + "bảo lưu" in Ghi_chu/Chu_y) */
function detectReserveRow(thu, start, phong, loai, gc, cy){
  if(thu != null && start != null) return false;
  if(!isLabType(loai)) return false;
  const blob = norm((gc || '') + ' ' + (cy || ''));
  return /bao\s*luu/.test(blob);
}

function findCol(headers, pats, exactOnly){
  const h = headers.map(x => norm(x).replace(/[_\s]+/g, ' ').trim());
  for(const p of pats){ const i = h.indexOf(p); if(i !== -1) return i; }
  if(exactOnly) return -1;
  for(const p of pats){ const i = h.findIndex(x => x.includes(p)); if(i !== -1) return i; }
  return -1;
}

/* Shared HUST Spreadsheet Row Ingestion (runs identically in Excel Worker & Main Thread) */
function ingestRowsToDB(rows, hi, name, demo){
  const H = rows[hi];
  const updatedNote = (hi > 0 && rows[0] && rows[0][0]) ? String(rows[0][0]).trim() : '';
  const c = {
    lop:findCol(H, ['ma lop'], true), kem:findCol(H, ['ma lop kem'], true),
    hp:findCol(H, ['ma hp', 'ma hoc phan']), ten:findCol(H, ['ten hp', 'ten hoc phan']),
    eng:findCol(H, ['ten hp tieng anh', 'ten hoc phan tieng anh']), kl:findCol(H, ['khoi luong']),
    thu:findCol(H, ['thu'], true), tg:findCol(H, ['thoi gian']),
    bd:findCol(H, ['bd'], true), kt:findCol(H, ['kt'], true), kip:findCol(H, ['kip'], true),
    phong:findCol(H, ['phong', 'dia diem']), loai:findCol(H, ['loai lop']),
    tuan:findCol(H, ['tuan', 'tuan hoc']), ql:findCol(H, ['ma ql']),
    gc:findCol(H, ['ghi chu']), cy:findCol(H, ['chu y']),
    dk:findCol(H, ['sldk', 'sl dk']), mx:findCol(H, ['sl max', 'max']),
    tt:findCol(H, ['trang thai']), canTN:findCol(H, ['can tn', 'can thi nghiem']),
    teach:findCol(H, ['teachingtype', 'teaching type', 'hinh thuc']),
    dot:findCol(H, ['dot mo', 'dot'])
  };

  const courses = {}, classes = {}, rowBySlot = new Map(), ks = [];
  let minWeek = null, hasRegStatusCol = false;
  // Spec §3.6: Normalize whole-cell "NULL" (any case) to "" right on read!
  const cell = (r, i) => {
    if(i < 0 || r[i] == null) return '';
    const s = String(r[i]).trim();
    return /^null$/i.test(s) ? '' : s;
  };

  for(let i = hi + 1; i < rows.length; i++){
    const r = rows[i]; if(!r) continue;
    const hp = cell(r, c.hp).toUpperCase(); if(!hp || hp === 'MÃ_HP' || hp === 'MÃ HP') continue;
    const lop = cell(r, c.lop).replace(/\.0$/, '');
    const kem = cell(r, c.kem).replace(/\.0$/, '');
    const ten = cell(r, c.ten) || hp;
    const eng = cell(r, c.eng);
    const kl = cell(r, c.kl);
    const thu = c.thu >= 0 ? parseDay(cell(r, c.thu)) : null;
    const tgRaw = cell(r, c.tg);
    let tg = parseRange(tgRaw);
    // Spec §3.3: Always trust Thoi_gian; only fall back to strict period BD/KT (1..16) when Thoi_gian is blank & Thu exists
    if(!tg && thu != null && c.bd >= 0 && c.kt >= 0){
      tg = parsePeriodFallback(cell(r, c.bd), cell(r, c.kt), cell(r, c.kip));
    }
    const tuan = cell(r, c.tuan);
    const qlRaw = cell(r, c.ql).toUpperCase();
    const ql = /KSCSDT/.test(qlRaw) ? 'KSCSDT'
      : /ELITECH/.test(qlRaw) ? 'ELITECH'
      : /\bSIE\b/.test(qlRaw) ? 'SIE'
      : (!qlRaw || norm(qlRaw).includes('chuan')) ? 'CT CHUẨN' : qlRaw;

    const gc = cell(r, c.gc);
    const cy = cell(r, c.cy);
    const tt = cell(r, c.tt);
    const ttNorm = norm(tt);
    const cyNorm = norm(cy);
    if(isOpenRegStatus(tt)) hasRegStatusCol = true;
    const cancelled = isCancelledStatus(tt);
    const regClosed = ttNorm.includes('ket thuc');
    const notOpenReg = !cancelled && (
      regClosed || ttNorm.includes('dang xep') ||
      cyNorm.includes('chua mo dang ky') || cyNorm.includes('chua mo dk') ||
      (!!ttNorm && !isOpenRegStatus(tt))
    );
    const dkRaw = cell(r, c.dk), mxRaw = cell(r, c.mx);
    const sldk = dkRaw !== '' ? parseInt(dkRaw, 10) : NaN;
    const slmax = mxRaw !== '' ? parseInt(mxRaw, 10) : NaN;
    const canTNRaw = norm(cell(r, c.canTN));
    // Spec §1.2: Recognize "TN" as well as real 20252 typo "TB"
    const canTN = canTNRaw.includes('tn') || canTNRaw === 'tb' || canTNRaw === 'co' || canTNRaw === 'yes' || canTNRaw === '1';
    const teachingType = cell(r, c.teach);
    const dotMo = cell(r, c.dot).toUpperCase();

    const kScan = gc + ' ' + cy;
    let km;
    const kRe = /(?:^|[^A-Z0-9])K(\d{2})(?=[SC](?![A-Z0-9])|[^A-Z0-9]|$)/gi;
    while((km = kRe.exec(kScan)) !== null){
      const n = parseInt(km[1], 10);
      if(n >= 55 && n <= 99) ks.push(n);
    }

    if(!courses[hp]){
      let cr = 2;
      const m = kl.match(/^(\d+(?:\.\d+)?)/);
      if(m) cr = parseFloat(m[1]);
      courses[hp] = {hp, ten, eng, credits:cr, kl, programs:[], rows:[]};
    }

    const weeksArr = Array.from(parseWeeks(tuan)).sort((a, b) => a - b);
    const weekSig = weeksArr.join(',');
    const phongRaw = cell(r, c.phong);
    const phongClean = /^(-|—|none)$/i.test(phongRaw) ? '' : phongRaw;
    const loaiVal = normalizeLoai(cell(r, c.loai));
    const startVal = tg ? tg.s : null, endVal = tg ? tg.e : null;
    const isNoSchedule = (thu == null || startVal == null);
    const isBaoLuu = detectReserveRow(thu, startVal, phongClean, loaiVal, gc, cy);

    // Spec §3.5: Deduplicate identical (maLop, thu, start, end, weekSet) rows (e.g. AC2030/169991 in 20252);
    // if same exact slot has a different parallel room (e.g. BF4518 / summer 20253), merge rooms cleanly!
    const slotKey = [lop, hp, thu, startVal, endVal, weekSig].join('|');
    if(rowBySlot.has(slotKey)){
      const prev = rowBySlot.get(slotKey);
      if(phongClean && !prev.phong.split(' / ').includes(phongClean)){
        prev.phong = prev.phong ? (prev.phong + ' / ' + phongClean) : phongClean;
      }
      continue;
    }

    const row = {
      maLop:lop, kem, hp, ten, thu,
      start:startVal, end:endVal, tg:tgRaw,
      phong:phongClean, loai:loaiVal,
      tuan, weeks:weeksArr, maQL:ql, ghiChu:gc, chuY:cy,
      trangThai:tt, cancelled, notOpenReg, regClosed, canTN,
      isNoSchedule, isBaoLuu, isReserve:isBaoLuu,
      teachingType, dotMo,
      sldk:isNaN(sldk) ? null : sldk, slmax:isNaN(slmax) ? null : slmax,
      zone:zoneOf(phongClean)
    };
    rowBySlot.set(slotKey, row);

    for(const w of weeksArr) if(minWeek == null || w < minWeek) minWeek = w;
    if(!courses[hp].programs.includes(ql)) courses[hp].programs.push(ql);
    courses[hp].rows.push(row);
    if(lop) (classes[lop] = classes[lop] || []).push(row);
  }

  return {
    courses, classes,
    maxK:ks.length ? Math.max(...ks) : 71,
    minWeek, fileName:name, updatedNote, hasRegStatusCol, demo:!!demo
  };
}

TKB.utils = {
  DAY_S, DAY_F, EARLY_MAX, LATE_AFTER, EVENING_START, FULL_RATIO, PERIODS, ZONES, norm, esc, pad2, fmtMin, fmtNum, parseClock, parseRange, parsePeriodFallback, parseDay, parseWeeks, weeksToMask, weeksToBits3, weeksOverlap, shortWeekTag, zoneOf, walkInfo, mulberry32, shuffle, combNK, makeFreshRegex, isFreshRow, isFreshRows, normalizeLoai, isCancelledStatus, isOpenRegStatus, isLabType, detectReserveRow, findCol, ingestRowsToDB
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
