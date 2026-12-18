// Only runs inside the dedicated PDF worker.
(() => {
  for (const Type of [Map, WeakMap]) {
    Type.prototype.getOrInsertComputed ??= function(key, make) {
      if (!this.has(key)) this.set(key, make(key));
      return this.get(key);
    };
    Type.prototype.getOrInsert ??= function(key, value) {
      if (!this.has(key)) this.set(key, value);
      return this.get(key);
    };
  }
  Uint8Array.prototype.toHex ??= function() {
    return Array.from(this, n => n.toString(16).padStart(2, '0')).join('');
  };
  Uint8Array.fromBase64 ??= s => Uint8Array.from(atob(s), ch => ch.charCodeAt(0));
  Uint8Array.prototype.toBase64 ??= function() {
    let s = '';
    for (let i=0; i<this.length; i+=8192) s+=String.fromCharCode(...this.subarray(i,i+8192));
    return btoa(s);
  };
  Promise.withResolvers ??= function() {
    let resolve, reject;
    const promise = new this((ok, fail) => { resolve = ok; reject = fail; });
    return {promise, resolve, reject};
  };
  URL.parse ??= (url, base) => { try { return new URL(url, base); } catch { return null; } };
  Math.sumPrecise ??= values => {
    let sum = 0, correction = 0;
    for (const n of values) {
      const next = sum + n;
      correction += Math.abs(sum) >= Math.abs(n) ? (sum-next)+n : (n-next)+sum;
      sum = next;
    }
    return sum + correction;
  };
})();

importScripts('./transcript-worker.js');
(() => {
// This worker receives a local File and returns only course codes and titles.
function readRows(items, width, results) {
  const rows = [];
  let found = 0;
  for (const item of items.filter(item => item.str?.trim()).sort((a,b) => b.transform[5] - a.transform[5])) {
    const y = item.transform[5];
    if (!rows.length || Math.abs(rows.at(-1).y - y) > 2.5) rows.push({y, cells: [[],[],[],[]]});
    const x = item.transform[4] * 595.3 / width;
    rows.at(-1).parts ??= [];
    rows.at(-1).parts.push({x, text:item.str.trim()});
    if (x >= 485) continue;
    const column = x < 113 ? 0 : x < 407 ? 1 : x < 443 ? 2 : 3;
    rows.at(-1).cells[column].push({x, text: item.str.trim()});
  }
  let previous;
  for (const row of rows) {
    let [raw, title, units, grade] = row.cells.map(column =>
      column.sort((a,b) => a.x-b.x).map(part => part.text).join(' ').normalize('NFKC').trim());
    let code = raw.replace(/\s/g,'').replace(/[#*†‡]+$/, '').toUpperCase();
    if (!code && title && !units && !grade && previous && previous.y-row.y < 15) {
      results.set(previous.code, results.get(previous.code) + ' ' + title);
      previous.y = row.y;
      continue;
    }
    previous = null;
    // A rescaled page or a PDF with a single text run per line can lose the column boundaries.
    const line = row.parts.sort((a,b)=>a.x-b.x).map(p=>p.text).join(' ').normalize('NFKC').trim();
    const match = line.match(/^([A-Za-z]{2,8}\s*\d{4}[A-Za-z]?)[#*†‡]*\s+(.+?)\s+\d+(?:\.\d+)?\s+([a-zA-Z]{1,3}[+-]?)(?:\s+\d+(?:\.\d+)?)?$/);
    if (match && (!title || !/^\d+(\.\d+)?$/.test(units) || !/^[A-Za-z]+[+-]?$/.test(grade) || !/^[A-Z]{2,8}\d{4}[A-Z]?$/.test(code))) {
      code = match[1].replace(/\s/g,'').toUpperCase();
      title = match[2];
      units = '0';
      grade = match[3];
    }
    const mark = grade.replace(/\s/g,'').toUpperCase();
    if (!/^[A-Z]{2,8}\d{4}[A-Z]?$/.test(code) || !title || !/^\d+(\.\d+)?$/.test(units)) continue;
    if (!/^[A-Z]+[+-]?$/.test(mark)) continue;
    found++;
    if (mark === 'F' || mark === 'W') continue;
    results.set(code, title);
    previous = {code, y:row.y};
  }
  return found;
}

self.onmessage = async ({data}) => {
  try {
    const pdf = self.pdfjsLib;
    const task = pdf.getDocument({
      data: new Uint8Array(await data.file.arrayBuffer()), isEvalSupported:false,
      useWorkerFetch:false, disableFontFace:true, useSystemFonts:false, verbosity:0,
    });
    const results = new Map();
    let text = false, found = 0;
    try {
      const document = await task.promise;
      if (document.numPages > 100) throw new Error('pages');
      for (let i=1; i<=document.numPages; i++) {
        const page = await document.getPage(i);
        const content = await page.getTextContent();
        const items = content.items.filter(item=>item.str?.trim());
        if (items.length) text = true;
        found += readRows(items, page.view[2]-page.view[0], results);
        page.cleanup();
      }
    } finally {
      await task.destroy();
    }
    self.postMessage({courses: [...results], reason: results.size ? '' : !text ? 'text' : found ? 'excluded' : 'layout'});
   } catch (err) {
    const reason = err?.name === 'PasswordException' ? 'password' : err?.name === 'InvalidPDFException' ? 'invalid'
      : err?.message === 'pages' ? 'pages' : err instanceof TypeError || err instanceof ReferenceError ? 'browser' : 'read';
    self.postMessage({courses: null, reason});
  }
};

})();
