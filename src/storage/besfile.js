// The .bes project file: a zip holding project.json and the original drawings.
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { validateProject, migrateProject, SCHEMA } from '../core/model.js';

export const BES_MIME = 'application/x-bes+zip';

export async function hashBytes(bytes) {
  if (globalThis.crypto?.subtle) {
    const d = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 32);
  }
  // Fallback (non-secure context): FNV-1a 64 over the bytes, plus length.
  let h1 = 0x811c9dc5, h2 = 0x01000193;
  for (let i = 0; i < bytes.length; i++) { h1 = Math.imul(h1 ^ bytes[i], 16777619) >>> 0; h2 = Math.imul(h2 ^ bytes[i], 2246822519) >>> 0; }
  return `${h1.toString(16)}${h2.toString(16)}${bytes.length.toString(16)}`;
}

/** project + {fileId: Uint8Array} -> zip bytes */
export function packBes(project, files) {
  const entries = { 'project.json': strToU8(JSON.stringify(project, null, 1)) };
  entries['manifest.json'] = strToU8(JSON.stringify({ format: 'bes', schema: project.schema, schemaVersion: project.schemaVersion, savedAt: new Date().toISOString(), files: Object.keys(files) }));
  for (const [id, bytes] of Object.entries(files)) entries[`files/${id}`] = [bytes, { level: 0 }]; // PDFs are already compressed
  return zipSync(entries, { level: 6 });
}

/** zip bytes -> {project, files, problems}; throws with a readable message on a broken file. */
export function unpackBes(bytes) {
  let entries;
  try { entries = unzipSync(bytes); } catch { throw new Error('This is not a BES project file (it is not a valid zip).'); }
  if (!entries['project.json']) throw new Error('This file has no project.json inside; it is not a BES project.');
  let project;
  try { project = JSON.parse(strFromU8(entries['project.json'])); } catch { throw new Error('project.json inside the file is damaged and cannot be read.'); }
  if (project.schema !== SCHEMA) throw new Error('This file is not a BES project.');
  project = migrateProject(project);
  const files = {};
  for (const [name, data] of Object.entries(entries)) if (name.startsWith('files/')) files[name.slice(6)] = data;
  const problems = validateProject(project);
  for (const f of project.files) if (!files[f.id]) problems.push({ level: 'error', path: `files/${f.id}`, message: `Drawing file "${f.name}" is missing from the project file` });
  return { project, files, problems };
}

// ---------- disk (File System Access API in Chrome/Edge, download fallback) ----------

export const canUseFileSystem = () => typeof window !== 'undefined' && 'showSaveFilePicker' in window;

export async function pickSaveHandle(suggestedName) {
  return window.showSaveFilePicker({ suggestedName, types: [{ description: 'BES project', accept: { [BES_MIME]: ['.bes'] } }] });
}

export async function writeHandle(handle, bytes) {
  if (handle.queryPermission && (await handle.queryPermission({ mode: 'readwrite' })) !== 'granted') {
    if ((await handle.requestPermission({ mode: 'readwrite' })) !== 'granted') throw new Error('Permission to write the file was refused.');
  }
  const w = await handle.createWritable();
  await w.write(bytes);
  await w.close();
}

export function downloadBytes(bytes, name, mime = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function pickFiles({ accept = '', multiple = false } = {}) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = accept; input.multiple = multiple;
    input.onchange = () => resolve([...(input.files || [])]);
    input.click();
  });
}
