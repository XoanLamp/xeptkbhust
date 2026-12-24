/* ==========================================================================
   EXPORTS: CLIPBOARD, 2x RETINA PNG (WITH WARN TAGS & BUSY), .ICS & JSON
   ========================================================================== */
(function(root){
'use strict';
const TKB = (root.TKB = root.TKB || {});

const { S, cur, hueFor } = TKB.state;
const { DAY_F, PERIODS, pad2, fmtMin, shortWeekTag } = TKB.utils;
const { snapshot } = TKB.storage;
const { toast } = TKB.motion;
const { pack, weekDate } = TKB.calendar;

function copyText(t, msg){
  const ok = () => toast(msg || 'Đã sao chép');
  if(navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(ok, () => fallbackCopy(t, ok));
  else fallbackCopy(t, ok);
}

function fallbackCopy(t, ok){
  const a = document.createElement('textarea');
  a.value = t; a.style.position = 'fixed'; a.style.opacity = '0';
  document.body.appendChild(a); a.select();
  try{ document.execCommand('copy'); ok(); }catch(e){ toast('Không thể sao chép tự động.', {type:'err'}); }
  a.remove();
}

function rr(ctx, x, y, w, h, r){
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}

function wrapCanvasLines(ctx, text, maxW){
  const words = String(text).split(/\s+/), lines = [];
  let line = '';
  for(const w of words){
    const test = line ? (line + ' ' + w) : w;
    if(ctx.measureText(test).width > maxW && line){ lines.push(line); line = w; }
    else line = test;
  }
  if(line) lines.push(line);
  return lines;
}

function exportPng(){
  const e = cur(); if(!e) return;
  const dark = document.documentElement.getAttribute('data-theme') === 'dark';
  const sc = 2, W = 1440, sess = e.sessions, D = S.disp;
  const days = (sess.some(s => s.thu === 8) || S.busy.some(b => b.thu === 8)) ? [2,3,4,5,6,7,8] : [2,3,4,5,6,7];
  const T0 = 390; let T1 = 1065;
  sess.forEach(s => { if(s.end + 20 > T1) T1 = s.end + 20; });
  S.busy.forEach(b => { if(b.end + 20 > T1) T1 = b.end + 20; });

  const F = '-apple-system,BlinkMacSystemFont,"SF Pro Display",Inter,"Segoe UI",sans-serif';
  const tmp = document.createElement('canvas').getContext('2d');
  tmp.font = '500 14px ' + F;
  const allCodes = (e.allOpts || e.opts).map(o => o.maLop + (o.isReserve ? ' (Bảo lưu TN)' : o.isTN ? ' (TN)' : '')).join(', ');
  const subText = 'Điểm ' + e.score + '/100  ·  ' + e.m.days + ' ngày lên trường  ·  Mã SIS: ' + allCodes;
  const headerLines = wrapCanvasLines(tmp, subText, W - 112);

  const PX = 1.22, headH = 74 + headerLines.length * 20 + 18, colH = 46;
  const bodyH = Math.round((T1 - T0) * PX), H = headH + colH + bodyH + 46;
  const cv = document.createElement('canvas'); cv.width = W * sc; cv.height = H * sc;
  const c = cv.getContext('2d'); c.scale(sc, sc);

  c.fillStyle = dark ? '#0b0c10' : '#e9edf3'; c.fillRect(0, 0, W, H);
  c.fillStyle = dark ? '#1c1d22' : '#ffffff'; rr(c, 24, 18, W - 48, H - 36, 24); c.fill();

  c.fillStyle = dark ? '#f5f5f7' : '#1d1d1f'; c.font = '700 26px ' + F;
  c.fillText('Thời Khóa Biểu HUST', 54, 58);

  c.fillStyle = dark ? '#b0b0b6' : '#54545a'; c.font = '500 14px ' + F;
  headerLines.forEach((ln, i) => c.fillText(ln, 54, 84 + i * 20));

  const gx = 44, gw = W - 88, tw = 80, dw = (gw - tw) / days.length, top = headH, bt = top + colH;
  c.strokeStyle = dark ? 'rgba(255,255,255,.1)' : 'rgba(60,60,67,.1)'; c.lineWidth = 1;
  c.beginPath(); c.moveTo(gx, bt); c.lineTo(gx + gw, bt); c.stroke();

  c.textAlign = 'center'; c.fillStyle = dark ? '#f5f5f7' : '#1d1d1f'; c.font = '600 15px ' + F;
  days.forEach((d, i) => c.fillText(DAY_F[d], gx + tw + i * dw + dw / 2, top + 29));

  PERIODS.filter(p => p[1] >= T0 && p[1] <= T1 - 15).forEach(p => {
    const y = bt + (p[1] - T0) * PX;
    c.strokeStyle = dark ? 'rgba(255,255,255,.07)' : 'rgba(60,60,67,.07)';
    c.beginPath(); c.moveTo(gx + tw, y); c.lineTo(gx + gw, y); c.stroke();
    c.textAlign = 'right'; c.fillStyle = '#8e8e93'; c.font = '600 11.5px ' + F;
    c.fillText(fmtMin(p[1]) + ' T' + p[0], gx + tw - 8, y + 4);
  });

  const ly = bt + (705 - T0) * PX, lh = 45 * PX;
  c.fillStyle = dark ? 'rgba(255,255,255,.04)' : 'rgba(60,60,67,.03)'; c.fillRect(gx + tw, ly, gw - tw, lh);
  c.textAlign = 'center'; c.fillStyle = '#8e8e93'; c.font = '500 11.5px ' + F;
  c.fillText('Nghỉ trưa 11:45 – 12:30', gx + tw + (gw - tw) / 2, ly + lh / 2 + 4);

  days.forEach((d, i) => {
    const x = gx + tw + i * dw;
    c.strokeStyle = dark ? 'rgba(255,255,255,.08)' : 'rgba(60,60,67,.08)';
    c.beginPath(); c.moveTo(x, top); c.lineTo(x, bt + bodyH); c.stroke();

    S.busy.filter(b => b.thu === d).forEach(b => {
      const bx = x + 5, bw = dw - 10, by = bt + (b.start - T0) * PX, bh = Math.max(26, (b.end - b.start) * PX);
      c.save();
      c.fillStyle = dark ? 'rgba(255,255,255,.06)' : 'rgba(60,60,67,.06)';
      rr(c, bx, by, bw, bh, 9); c.fill();
      c.setLineDash([4, 4]); c.strokeStyle = dark ? 'rgba(255,255,255,.22)' : 'rgba(60,60,67,.25)';
      c.stroke(); c.setLineDash([]);
      c.textAlign = 'left'; c.fillStyle = dark ? '#b0b0b6' : '#54545a';
      c.font = '600 11.5px ' + F; c.fillText((b.label || 'Lịch bận') + ' · ' + fmtMin(b.start) + '–' + fmtMin(b.end), bx + 8, by + 17);
      c.restore();
    });

    pack(sess.filter(s => s.thu === d)).forEach(it => {
      const s = it.s, sw = dw / it.n, ex = x + it.col * sw + 5, ew = sw - 10;
      const ey = bt + (s.start - T0) * PX, eh = Math.max(42, (s.end - s.start) * PX - 3), h = hueFor(s.hp, s.loai);
      c.fillStyle = dark ? 'hsl(' + h + ',44%,22%)' : 'hsl(' + h + ',88%,94%)'; rr(c, ex, ey, ew, eh, 11); c.fill();
      if(D.warnTags && (s.fresh || s.notOpenReg)){
        c.save(); c.setLineDash([4, 3]);
        c.strokeStyle = s.fresh ? 'rgba(255,59,48,.58)' : 'rgba(255,149,0,.62)';
        c.lineWidth = 1.2; rr(c, ex + .6, ey + .6, ew - 1.2, eh - 1.2, 11); c.stroke();
        c.restore();
      }
      c.fillStyle = dark ? 'hsl(' + h + ',84%,62%)' : 'hsl(' + h + ',76%,48%)'; rr(c, ex + 4, ey + 5, 3.5, eh - 10, 3); c.fill();
      c.save(); rr(c, ex + 12, ey + 4, ew - 16, eh - 8, 4); c.clip();
      c.textAlign = 'left'; c.fillStyle = dark ? 'hsl(' + h + ',92%,92%)' : 'hsl(' + h + ',66%,20%)';
      let cy = ey + 19;
      c.font = '600 13px ' + F;
      c.fillText(s.ten + (D.type ? ' (' + s.loai + ')' : ''), ex + 13, cy); cy += 17;

      const subParts = [];
      if(D.time) subParts.push(fmtMin(s.start) + '–' + fmtMin(s.end));
      if(D.room) subParts.push(s.phong || 'TBA');
      const wTag = shortWeekTag(s.weeks);
      if((D.weeks || it.n > 1) && wTag) subParts.push(wTag);
      if(subParts.length){ c.font = '500 11.5px ' + F; c.fillText(subParts.join(' · '), ex + 13, cy); cy += 16; }

      if(D.note && s.ghiChu && cy + 12 < ey + eh){ c.font = 'italic 11px ' + F; c.fillText(s.ghiChu, ex + 13, cy); cy += 15; }
      const footY = Math.max(cy, ey + eh - 10);
      if((D.code || D.hp) && cy + 4 < ey + eh){
        c.font = '600 11px ui-monospace,Menlo,monospace';
        c.fillText([D.code ? s.maLop : '', D.hp ? s.hp : ''].filter(Boolean).join(' · '), ex + 13, footY);
      }
      if(D.warnTags && (s.fresh || s.notOpenReg) && eh >= 52){
        const tags = [];
        if(s.fresh) tags.push({txt:'K' + S.maxK, bg:dark ? 'rgba(255,69,58,.30)' : 'rgba(255,59,48,.16)', fg:dark ? '#ff8a80' : '#d70015'});
        if(s.notOpenReg) tags.push({txt:s.regClosed ? 'Hết ĐK' : 'Chưa ĐK', bg:dark ? 'rgba(255,159,10,.30)' : 'rgba(255,149,0,.18)', fg:dark ? '#ffd166' : '#b25000'});
        let rx = ex + ew - 6;
        c.font = '700 10px ' + F;
        for(let ti = tags.length - 1; ti >= 0; ti--){
          const tg = tags[ti], tw2 = c.measureText(tg.txt).width + 10;
          rx -= tw2;
          c.fillStyle = tg.bg; rr(c, rx, footY - 11, tw2, 15, 4.5); c.fill();
          c.fillStyle = tg.fg; c.fillText(tg.txt, rx + 5, footY);
          rx -= 4;
        }
      }
      c.restore();
    });
  });

  const a = document.createElement('a'); a.download = 'TKB-HUST.png'; a.href = cv.toDataURL('image/png'); a.click();
  toast('Đã tải ảnh thời khóa biểu độ phân giải cao (PNG 2x).');
}

function icsEsc(t){ return String(t == null ? '' : t).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsFold(line){ const out = []; let s = line; while(s.length > 62){ out.push(s.slice(0, 62)); s = ' ' + s.slice(62); } out.push(s); return out.join('\r\n'); }

function exportIcs(){
  const e = cur(); if(!e) return;
  const ld = (d, m) => d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + 'T' + pad2(Math.floor(m / 60)) + pad2(m % 60) + '00';
  const lines = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//TKB HUST Web//VI','CALSCALE:GREGORIAN','X-WR-CALNAME:Thời khóa biểu HUST'];
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const exact = !!weekDate(2, parseInt(S.opts.semWeek, 10) || S.minWeek || 1);
  let count = 0;
  const pushEv = (s, d, k, rrule) => {
    lines.push('BEGIN:VEVENT','UID:tkb-' + s.maLop + '-' + s.thu + '-' + s.start + '-' + k + '@hust','DTSTAMP:' + stamp,'DTSTART:' + ld(d, s.start),'DTEND:' + ld(d, s.end));
    if(rrule) lines.push(rrule);
    lines.push(icsFold('SUMMARY:' + icsEsc(s.hp + ' ' + s.ten + ' (' + s.loai + ')')), icsFold('LOCATION:' + icsEsc(s.phong || 'HUST')), icsFold('DESCRIPTION:' + icsEsc('Mã lớp: ' + s.maLop + ' · Tuần: ' + (s.tuan || 'Tất cả'))), 'END:VEVENT');
    count++;
  };
  e.sessions.forEach((s, k) => {
    if(exact && s.subSlots && s.subSlots.length > 1){
      s.subSlots.forEach((ss, si) => {
        (ss.weeks || []).slice().sort((a, b) => a - b).forEach(w => {
          const d = weekDate(s.thu, w);
          if(d) pushEv(Object.assign({}, s, {phong:ss.phong || s.phong, tuan:ss.tuan || s.tuan}), d, k + '-' + si + '-' + w, null);
        });
      });
    } else if(exact && s.weeks.size) {
      Array.from(s.weeks).sort((a, b) => a - b).forEach(w => { const d = weekDate(s.thu, w); if(d) pushEv(s, d, k + '-' + w, null); });
    } else {
      const now = new Date(), diff = (8 - now.getDay()) % 7 || 7;
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + diff + (s.thu - 2));
      pushEv(s, d, String(k), 'RRULE:FREQ=WEEKLY;COUNT=' + (s.weeks.size || 15));
    }
  });
  lines.push('END:VCALENDAR');
  const blob = new Blob([lines.join('\r\n')], {type:'text/calendar;charset=utf-8'}), url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = 'TKB-HUST.ics'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  toast(exact ? 'Đã xuất ' + count + ' buổi đúng từng tuần (.ics).' : 'Đã xuất file .ics (Apple / Google Calendar).');
}

function exportJson(){
  const b = new Blob([JSON.stringify(snapshot(), null, 2)], {type:'application/json'});
  const u = URL.createObjectURL(b), a = document.createElement('a');
  a.href = u; a.download = 'TKB-HUST-Config.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(u), 1500);
  toast('Đã xuất tệp sao lưu JSON.');
}

TKB.export = {
  copyText, wrapCanvasLines, exportPng, exportIcs, exportJson
};

})(typeof globalThis !== 'undefined' ? globalThis : (typeof self !== 'undefined' ? self : window));
