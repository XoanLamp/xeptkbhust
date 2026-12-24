/* ==========================================================================
   DEDICATED EXCEL PARSER WEB WORKER (CLASSIC WORKER FOR importScripts XLSX)
   Parses 10,500+ row HUST .xlsx/.xls/.csv completely off the main thread!
   ========================================================================== */
const XLSX_CDNS = [
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js'
];
let xlsxLoaded = false;

const PERIODS = [
  [1,405,450],[2,450,495],[3,505,550],[4,560,605],[5,615,660],[6,660,705],
  [7,750,795],[8,795,840],[9,850,895],[10,905,950],[11,960,1005],[12,1005,1050],
  [13,1065,1110],[14,1110,1155],[15,1165,1210],[16,1210,1255]
];
const norm = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().trim();
function parseClock(v){
  if(v == null || v === '') return null;
  if(typeof v === 'number' && v > 0 && v < 1) return Math.round(v * 1440);
  const s = String(v).trim(), m = s.match(/^(\d{1,2})[:hH](\d{2})$/);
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
  if(isNaN(bd) || isNaN(kt) || bd < 1 || kt < bd) return null;
  let offset = 0; const k = norm(kipVal || '');
  if(bd <= 6 && kt <= 6){ if(k.includes('chieu')) offset = 6; else if(k.includes('toi')) offset = 12; }
  const p1 = PERIODS.find(p => p[0] === bd + offset), p2 = PERIODS.find(p => p[0] === kt + offset);
  return (p1 && p2) ? {s:p1[1], e:p2[2]} : null;
}
function parseDay(v){
  if(v == null || v === '') return null;
  const s = norm(v);
  if(/^(cn|chu nhat|sun|8)$/.test(s)) return 8;
  const m = s.match(/([2-8])/);
  return m ? +m[1] : null;
}
function parseWeeks(v){
  const out = new Set();
  if(!v) return [];
  String(v).split(/[,;\s]+/).forEach(tok => {
    tok = tok.trim(); if(!tok) return;
    const r = tok.match(/^(\d+)\s*[-–]\s*(\d+)$/);
    if(r){ const a = +r[1], b = +r[2]; for(let w = Math.min(a, b); w <= Math.max(a, b) && w < 80; w++) out.add(w); }
    else if(/^\d+$/.test(tok)){ const w = +tok; if(w > 0 && w < 80) out.add(w); }
  });
  return Array.from(out);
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
function detectReserveRow(thu, start, phong, loai, gc, cy){
  if(thu != null && start != null) return false;
  const blob = norm((gc || '') + ' ' + (cy || '') + ' ' + (loai || '') + ' ' + (phong || ''));
  return /bao\s*luu|da\s*qua\s*t[nh]|mien\s*t[nh]|\bbl\s*t[nh]\b/.test(blob);
}

function findCol(headers, pats, exactOnly){
  const h = headers.map(x => norm(x).replace(/[_\s]+/g, ' ').trim());
  for(const p of pats){ const i = h.indexOf(p); if(i !== -1) return i; }
  if(exactOnly) return -1;
  for(const p of pats){ const i = h.findIndex(x => x.includes(p)); if(i !== -1) return i; }
  return -1;
}

function ingestRows(rows, hi, name){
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

  const courses = {}, classes = {}, seen = new Set(), ks = [];
  let minWeek = null, hasRegStatusCol = false;
  const cell = (r, i) => (i >= 0 && r[i] != null) ? String(r[i]).trim() : '';

  for(let i = hi + 1; i < rows.length; i++){
    const r = rows[i]; if(!r) continue;
    const hp = cell(r, c.hp).toUpperCase(); if(!hp || hp === 'MÃ_HP' || hp === 'MÃ HP') continue;
    const lop = cell(r, c.lop).replace(/\.0$/, '');
    const kem = cell(r, c.kem).replace(/\.0$/, '');
    const ten = cell(r, c.ten) || hp;
    const eng = cell(r, c.eng);
    const kl = cell(r, c.kl);
    const thu = c.thu >= 0 ? parseDay(r[c.thu]) : null;
    let tg = parseRange(cell(r, c.tg));
    if(!tg && c.bd >= 0 && c.kt >= 0){
      tg = parsePeriodFallback(r[c.bd], r[c.kt], cell(r, c.kip));
      if(!tg){ const s = parseClock(r[c.bd]), e = parseClock(r[c.kt]); if(s != null && e != null && e > s) tg = {s, e}; }
    }
    const tuan = cell(r, c.tuan);
    const qlRaw = cell(r, c.ql).toUpperCase();
    const ql = /KSCSDT/.test(qlRaw) ? 'KSCSDT'
      : /ELITECH/.test(qlRaw) ? 'ELITECH'
      : /\bSIE\b/.test(qlRaw) ? 'SIE'
      : (!qlRaw || norm(qlRaw).includes('chuan')) ? 'CT CHUẨN' : qlRaw;

    const gc = cell(r, c.gc), cy = cell(r, c.cy), tt = cell(r, c.tt);
    const ttNorm = norm(tt), cyNorm = norm(cy);
    if(ttNorm.includes('dang ky')) hasRegStatusCol = true;
    const cancelled = ttNorm.includes('huy') || /cancel/i.test(tt);
    const regClosed = ttNorm.includes('ket thuc');
    const notOpenReg = !cancelled && (
      regClosed || ttNorm.includes('dang xep') ||
      cyNorm.includes('chua mo dang ky') || cyNorm.includes('chua mo dk') ||
      (!!ttNorm && !ttNorm.includes('dang ky'))
    );
    const sldk = c.dk >= 0 && r[c.dk] !== '' ? parseInt(r[c.dk], 10) : NaN;
    const slmax = c.mx >= 0 && r[c.mx] !== '' ? parseInt(r[c.mx], 10) : NaN;
    const canTN = norm(cell(r, c.canTN)).includes('tn');
    const teachingType = cell(r, c.teach);
    const dotMo = cell(r, c.dot).toUpperCase();

    const kScan = gc + ' ' + cy;
    let km;
    const kRe = /(?:^|[^A-Z0-9])K(\d{2})(?=[SC](?![A-Z0-9])|[^A-Z0-9]|$)/gi;
    while((km = kRe.exec(kScan)) !== null){ const n = parseInt(km[1], 10); if(n >= 55 && n <= 99) ks.push(n); }

    if(!courses[hp]){
      let cr = 2; const m = kl.match(/^(\d+(?:\.\d+)?)/); if(m) cr = parseFloat(m[1]);
      courses[hp] = {hp, ten, eng, credits:cr, kl, programs:[], rows:[]};
    }

    const weeksArr = parseWeeks(tuan);
    const phongClean = /^(null|-|—|none)$/i.test(cell(r, c.phong)) ? '' : cell(r, c.phong);
    const loaiVal = cell(r, c.loai) || 'LT';
    const isReserve = detectReserveRow(thu, tg ? tg.s : null, phongClean, loaiVal, gc, cy);
    const row = {
      maLop:lop, kem, hp, ten, thu,
      start:tg ? tg.s : null, end:tg ? tg.e : null, tg:cell(r, c.tg),
      phong:phongClean, loai:loaiVal,
      tuan, weeks:weeksArr, maQL:ql, ghiChu:gc, chuY:cy,
      trangThai:tt, cancelled, notOpenReg, regClosed, canTN, isReserve, teachingType, dotMo,
      sldk:isNaN(sldk) ? null : sldk, slmax:isNaN(slmax) ? null : slmax,
      zone:zoneOf(phongClean)
    };
    const key = [lop, hp, thu, row.start, row.end, tuan, row.phong].join('|');
    if(seen.has(key)) continue;
    seen.add(key);

    for(const w of weeksArr) if(minWeek == null || w < minWeek) minWeek = w;
    if(!courses[hp].programs.includes(ql)) courses[hp].programs.push(ql);
    courses[hp].rows.push(row);
    if(lop) (classes[lop] = classes[lop] || []).push(row);
  }

  return {
    courses, classes, maxK:ks.length ? Math.max(...ks) : 71,
    minWeek, fileName:name, updatedNote, hasRegStatusCol, demo:false
  };
}

self.onmessage = function(ev){
  const {id, buffer, fileName} = ev.data;
  try{
    if(!xlsxLoaded){
      self.postMessage({id, progress:18, label:'Đang khởi tạo bộ đọc Excel…'});
      let lastErr = null;
      for(let u = 0; u < XLSX_CDNS.length && !xlsxLoaded; u++){
        try{ importScripts(XLSX_CDNS[u]); if(typeof XLSX !== 'undefined') xlsxLoaded = true; }
        catch(e){ lastErr = e; }
      }
      if(!xlsxLoaded){
        self.postMessage({id, ok:false, fallbackMain:true, error:lastErr && lastErr.message ? lastErr.message : 'CDN Worker failed'});
        return;
      }
    }
    self.postMessage({id, progress:45, label:'Đang giải mã ' + fileName + '…'});
    let wb;
    if(/\.csv$/i.test(fileName || '')){
      const txt = new TextDecoder('utf-8').decode(new Uint8Array(buffer));
      wb = XLSX.read(txt, {type:'string', raw:true});
    } else {
      wb = XLSX.read(new Uint8Array(buffer), {type:'array'});
    }
    self.postMessage({id, progress:72, label:'Đang chuẩn hóa dữ liệu học phần HUST…'});

    for(const name of wb.SheetNames){
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[name], {header:1, defval:''});
      for(let i = 0; i < Math.min(40, rows.length); i++){
        const r = rows[i]; if(!r || r.length < 4) continue;
        if(findCol(r, ['ma lop', 'class id'], true) !== -1 && findCol(r, ['ma hp', 'ma hoc phan', 'course id']) !== -1){
          const db = ingestRows(rows, i, fileName);
          if(!Object.keys(db.courses).length){
            self.postMessage({id, ok:false, error:'File không có dữ liệu học phần hợp lệ.'});
            return;
          }
          self.postMessage({id, ok:true, db});
          return;
        }
      }
    }
    self.postMessage({id, ok:false, error:'File không đúng định dạng TKB HUST (thiếu cột Mã_lớp / Mã_HP).'});
  }catch(err){
    self.postMessage({id, ok:false, error:err && err.message ? err.message : String(err)});
  }
};
