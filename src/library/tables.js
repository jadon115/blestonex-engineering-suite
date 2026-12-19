// Reading supplier price lists: CSV (RFC 4180, any of , ; or tab) and Excel .xlsx (first or chosen sheet).
// No outside library: .xlsx is a zip of XML, read with fflate (already used for .bes files).
import { unzipSync, strFromU8 } from 'fflate';

/** Parse CSV text into rows of strings. Detects the separator from the first line when not given. */
export function parseCSV(text, sep) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!sep) {
    const first = text.split(/\r?\n/, 1)[0] || '';
    const count = (c) => { let n = 0, q = false; for (const ch of first) { if (ch === '"') q = !q; else if (!q && ch === c) n++; } return n; };
    sep = [',', ';', '\t'].sort((a, b) => count(b) - count(a))[0];
  }
  const rows = [];
  let row = [], field = '', i = 0, q = false;
  while (i < text.length) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { field += '"'; i += 2; continue; } q = false; i++; continue; }
      field += ch; i++; continue;
    }
    if (ch === '"' && field === '') { q = true; i++; continue; }
    if (ch === sep) { row.push(field); field = ''; i++; continue; }
    if (ch === '\r') { i++; continue; }
    if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += ch; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

export function toCSV(rows, sep = ',') {
  const esc = (v) => {
    const s = v === null || v === undefined ? '' : String(v);
    return /[",;\t\r\n]/.test(s) || s !== s.trim() ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\ufeff${rows.map((r) => r.map(esc).join(sep)).join('\r\n')}\r\n`;
}

const XML_ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => s.replace(/&(#x[0-9a-fA-F]+|#\d+|amp|lt|gt|quot|apos);/g, (_, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)) : XML_ENT[e]));
const attr = (tag, name) => { const m = new RegExp(`\\s${name}="([^"]*)"`).exec(tag); return m ? unxml(m[1]) : null; };

/** Column letters (A, AB) to 0-based index. */
export function colIndex(ref) {
  const m = /^([A-Z]+)/.exec(ref);
  let n = 0;
  for (const ch of m[1]) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

/** Excel serial date (1900 system) to ISO date. */
export function excelDate(serial) {
  if (typeof serial !== 'number' || !Number.isFinite(serial)) return '';
  const ms = Math.round((serial - 25569) * 86400000);
  return new Date(ms).toISOString().slice(0, 10);
}

/** Read an .xlsx file. Returns {sheets:[{name, rows}]}; cell values are strings, numbers or booleans. */
export function readXLSX(bytes) {
  let z;
  try { z = unzipSync(bytes); } catch { throw new Error('This is not an Excel .xlsx file. Old .xls files are not supported: save it as .xlsx or CSV first.'); }
  const txt = (name) => (z[name] ? strFromU8(z[name]) : null);
  const wb = txt('xl/workbook.xml');
  if (!wb) throw new Error('This file has no Excel workbook inside. Save it as .xlsx or CSV.');
  const rels = txt('xl/_rels/workbook.xml.rels') || '';
  const relMap = {};
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) relMap[attr(m[0], 'Id')] = attr(m[0], 'Target');
  const shared = [];
  const sst = txt('xl/sharedStrings.xml');
  if (sst) {
    for (const si of sst.matchAll(/<si>([\s\S]*?)<\/si>/g)) {
      let s = '';
      for (const t of si[1].matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += unxml(t[1]);
      for (const t of si[1].matchAll(/<t\s*\/>/g)) s += '';
      shared.push(s);
    }
  }
  // Date formats: which style indexes are dates (so serials become ISO dates).
  const dateStyles = new Set();
  const styles = txt('xl/styles.xml');
  if (styles) {
    const custom = {};
    for (const m of styles.matchAll(/<numFmt\b[^>]*>/g)) custom[attr(m[0], 'numFmtId')] = attr(m[0], 'formatCode') || '';
    const xfs = /<cellXfs[^>]*>([\s\S]*?)<\/cellXfs>/.exec(styles);
    if (xfs) {
      let i = 0;
      for (const m of xfs[1].matchAll(/<xf\b[^>]*>/g)) {
        const id = Number(attr(m[0], 'numFmtId'));
        const code = custom[id] || '';
        if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (/[dy]/i.test(code.replace(/\[[^\]]*\]|"[^"]*"/g, '')) && !/^[#0.,%]+$/.test(code))) dateStyles.add(i);
        i++;
      }
    }
  }
  const sheets = [];
  for (const m of wb.matchAll(/<sheet\b[^>]*>/g)) {
    const name = attr(m[0], 'name');
    const rid = attr(m[0], 'r:id');
    let target = relMap[rid] || '';
    target = target.replace(/^\/?xl\//, '').replace(/^\//, '');
    const xml = txt(`xl/${target}`);
    if (!xml) continue;
    const rows = [];
    for (const r of xml.matchAll(/<row\b[^>]*?\/>|<row\b[^>]*?[^/]>([\s\S]*?)<\/row>/g)) {
      const rn = Number(attr(r[0].slice(0, r[0].indexOf('>') + 1), 'r')) - 1;
      const row = [];
      if (r[1]) {
        for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          const head = `<c${c[1]}>`;
          const ref = attr(head, 'r');
          const t = attr(head, 't');
          const s = Number(attr(head, 's') || 0);
          const body = c[2] || '';
          const v = /<v>([\s\S]*?)<\/v>/.exec(body)?.[1];
          let val = '';
          if (t === 's') val = shared[Number(v)] ?? '';
          else if (t === 'inlineStr') { val = ''; for (const tt of body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) val += unxml(tt[1]); }
          else if (t === 'str') val = v !== undefined ? unxml(v) : '';
          else if (t === 'b') val = v === '1';
          else if (t === 'e') val = '';
          else if (v !== undefined) { const n = Number(v); val = dateStyles.has(s) ? excelDate(n) : n; }
          const ci = ref ? colIndex(ref) : row.length;
          while (row.length < ci) row.push('');
          row[ci] = val;
        }
      }
      while (rows.length < rn) rows.push([]);
      rows[rn >= 0 ? rn : rows.length] = row;
    }
    sheets.push({ name, rows: rows.map((r) => r || []).filter((r) => r.some((c) => c !== '' && c !== null && c !== undefined)) });
  }
  if (!sheets.length) throw new Error('No worksheets were found in this Excel file.');
  return { sheets };
}

/** Rows from a picked file: CSV or .xlsx by content. */
export function readTableFile(name, bytes) {
  const isZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (isZip) return readXLSX(bytes);
  if (/\.xls$/i.test(name) || (bytes[0] === 0xd0 && bytes[1] === 0xcf)) throw new Error('Old Excel .xls files are not supported. In Excel use File > Save As > .xlsx or CSV.');
  const text = new TextDecoder('utf-8').decode(bytes);
  return { sheets: [{ name: name.replace(/\.[^.]+$/, ''), rows: parseCSV(text) }] };
}
