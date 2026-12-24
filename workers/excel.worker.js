/* ==========================================================================
   DEDICATED EXCEL PARSER WEB WORKER (CLASSIC WORKER — SINGLE SOURCE OF TRUTH)
   Shares ../js/utils.js 1:1 via importScripts — parses 10,500+ row HUST files
   completely off the main thread with zero drift from main-thread fallback!
   ========================================================================== */
importScripts('../js/utils.js');
const { findCol, ingestRowsToDB } = self.TKB.utils;

const XLSX_CDNS = [
  'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js',
  'https://unpkg.com/xlsx@0.18.5/dist/xlsx.full.min.js'
];
let xlsxLoaded = false;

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
          const db = ingestRowsToDB(rows, i, fileName, false);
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
