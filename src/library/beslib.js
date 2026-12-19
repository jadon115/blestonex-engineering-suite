// The .beslib backup file: a zip with library.json and the logo files of branding profiles.
// Restore merges with a preview (new / changed / unchanged), like a price-list import.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { libraryToJSON, libraryFromJSON, validateLibrary, itemKey, COLLECTIONS } from './model.js';

export function packBeslib(lib, files = {}) {
  const json = libraryToJSON(lib);
  const entries = { 'library.json': strToU8(JSON.stringify(json)) };
  entries['manifest.json'] = strToU8(JSON.stringify({ format: 'beslib', schema: json.schema, version: json.version, savedAt: json.savedAt, counts: Object.fromEntries(COLLECTIONS.map((c) => [c, lib[c].size])), files: Object.keys(files) }));
  for (const [id, bytes] of Object.entries(files)) entries[`files/${id}`] = [bytes, { level: 0 }];
  return zipSync(entries, { level: 6 });
}

export function unpackBeslib(bytes) {
  let z;
  try { z = unzipSync(bytes); } catch { throw new Error('This is not a BES library file (it is not a valid zip).'); }
  if (!z['library.json']) throw new Error('This file has no library.json inside; it is not a BES library backup.');
  let json;
  try { json = JSON.parse(strFromU8(z['library.json'])); } catch { throw new Error('library.json inside the file is damaged and cannot be read.'); }
  const lib = libraryFromJSON(json);
  const files = {};
  for (const [name, data] of Object.entries(z)) if (name.startsWith('files/')) files[name.slice(6)] = data;
  const problems = validateLibrary(lib);
  for (const p of lib.parties.values()) if (p.logo?.fileId && !files[p.logo.fileId]) problems.push({ level: 'warning', message: `Logo of "${p.name}" is missing from the file` });
  return { lib, files, problems, savedAt: json.savedAt };
}

const stable = (v) => JSON.stringify(v, (k, x) => (k === 'updatedAt' || k === 'createdAt' ? undefined : x));

/**
 * Compare an incoming library with the current one. Items match by manufacturer + part number (the same part
 * entered on two laptops has two ids); everything else matches by id.
 * Returns {rows:[{coll, id, targetId, label, status:'new'|'changed'|'unchanged', incoming, current}]}
 */
export function previewMerge(current, incoming) {
  const rows = [];
  const byKey = new Map();
  for (const it of current.items.values()) byKey.set(itemKey(it.manufacturer, it.partNumber), it);
  for (const c of COLLECTIONS) {
    for (const [id, value] of incoming[c].entries()) {
      let cur = current[c].get(id) || null;
      let targetId = id;
      if (c === 'items' && !cur) { cur = byKey.get(itemKey(value.manufacturer, value.partNumber)) || null; if (cur) targetId = cur.id; }
      const status = !cur ? 'new' : stable({ ...value, id: targetId }) === stable(cur) ? 'unchanged' : 'changed';
      const label = c === 'items' ? `${value.manufacturer} ${value.partNumber}` : c === 'rates' ? `${id} rate` : c === 'meta' ? 'Library settings' : value.name || id;
      rows.push({ coll: c, id, targetId, label, status, incoming: value, current: cur });
    }
  }
  return { rows };
}

/** Change set for the chosen merge rows (Set of `${coll}:${id}`). For items keeps the current id so projects still find them. */
export function mergeChanges(preview, selected) {
  const out = [];
  for (const r of preview.rows) {
    if (r.status === 'unchanged' || !selected.has(`${r.coll}:${r.id}`)) continue;
    const value = r.coll === 'items' ? { ...structuredClone(r.incoming), id: r.targetId } : structuredClone(r.incoming);
    out.push({ coll: r.coll, id: r.targetId, value });
  }
  return out;
}
