// Application state: the open project, undo/redo, autosave, file store and notifications.
import { useEffect, useState } from 'preact/hooks';
import { idb, requestPersistence } from '../storage/idb.js';
import { packBes, unpackBes, hashBytes, canUseFileSystem, pickSaveHandle, writeHandle, downloadBytes } from '../storage/besfile.js';
import { createProject, validateProject, migrateProject } from '../core/model.js';
import { loadLibrary } from './libstate.js';

const listeners = new Set();
const UNDO_LIMIT = 1000;

export const app = {
  route: { screen: 'home', tab: 'sheets' },
  project: null,
  undo: [],
  redo: [],
  status: 'idle', // 'idle' | 'saving' | 'saved' | 'error'
  lastAutosave: null,
  fileSavedRev: null, // project.updatedAt of the last save to a .bes file
  toasts: [],
  ui: { sheetId: null, tool: 'select', selection: [], symbolId: 'terminal', snap: true, grid: 0, preview: 'redline', siteMode: false },
  persisted: false,
};

function emit() { for (const l of listeners) l(); }

export function useApp(select = (s) => s) {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => listeners.delete(l);
  }, []);
  return select(app);
}

export function setUi(patch) { app.ui = { ...app.ui, ...patch }; emit(); }
export function navigate(route) { app.route = { ...app.route, ...route }; emit(); }

let toastId = 0;
export function toast(message, kind = 'info', ms = 4500, onClick = null) {
  const id = ++toastId;
  app.toasts = [...app.toasts, { id, message, kind, onClick }];
  emit();
  if (ms) setTimeout(() => { app.toasts = app.toasts.filter((t) => t.id !== id); emit(); }, ms);
}

// ---------- project editing ----------

let autosaveTimer = null;

/** Apply a change. fn receives a draft (deep copy) and may mutate it. Records undo. */
export function commit(fn, { undoable = true } = {}) {
  if (!app.project) return;
  const before = app.project;
  const draft = structuredClone(before);
  const r = fn(draft);
  draft.updatedAt = new Date().toISOString();
  if (undoable) {
    app.undo.push(before);
    if (app.undo.length > UNDO_LIMIT) app.undo.shift();
    app.redo = [];
  }
  app.project = draft;
  scheduleAutosave();
  emit();
  return r;
}

export function undo() {
  if (!app.undo.length) return;
  app.redo.push(app.project);
  app.project = app.undo.pop();
  pruneSelection();
  scheduleAutosave(); emit();
}
export function redo() {
  if (!app.redo.length) return;
  app.undo.push(app.project);
  app.project = app.redo.pop();
  pruneSelection();
  scheduleAutosave(); emit();
}
function pruneSelection() {
  const ids = new Set(app.project.marks.map((m) => m.id));
  app.ui = { ...app.ui, selection: app.ui.selection.filter((id) => ids.has(id)) };
}

function scheduleAutosave() {
  clearTimeout(autosaveTimer);
  app.status = 'saving';
  autosaveTimer = setTimeout(autosaveNow, 350);
}

export async function autosaveNow() {
  clearTimeout(autosaveTimer);
  if (!app.project) return;
  const p = app.project;
  try {
    await idb.put('projects', p.id, p);
    await idb.put('meta', `filesaved:${p.id}`, app.fileSavedRev);
    app.status = 'saved';
    app.lastAutosave = new Date();
  } catch (e) {
    app.status = 'error';
    toast(`Autosave failed: ${e.message}. Save to a .bes file now.`, 'error', 0);
  }
  emit();
}

// ---------- files ----------

const fileCache = new Map();

export async function putFile(bytes) {
  const id = `file_${await hashBytes(bytes)}`;
  const existing = await idb.get('files', id);
  if (!existing) await idb.put('files', id, bytes);
  fileCache.set(id, bytes);
  return { id, existed: !!existing };
}

export async function getFile(id) {
  if (fileCache.has(id)) return fileCache.get(id);
  const b = await idb.get('files', id);
  if (!b) throw new Error(`Drawing file ${id} is missing from this browser. Open the project's .bes file to restore it.`);
  const bytes = b instanceof Uint8Array ? b : new Uint8Array(b);
  fileCache.set(id, bytes);
  return bytes;
}

// ---------- projects ----------

export async function listProjects() {
  const all = await idb.all('projects');
  const saved = {};
  for (const p of all) saved[p.id] = await idb.get('meta', `filesaved:${p.id}`);
  return all
    .map((p) => ({ id: p.id, meta: p.meta, updatedAt: p.updatedAt, sheets: p.sheets.length, changes: p.changes.length, fileSaved: saved[p.id] || null }))
    .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
}

/** Where a module picked before any project was open starts. */
function moduleRoute(id) {
  return id === 'panel' ? { screen: 'project', tab: 'panel', pstep: 'panels' } : id === 'loop' ? { screen: 'project', tab: 'loop', lstep: 'list' } : id === 'sld' ? { screen: 'project', tab: 'sld', sstep: 'supply' } : id === 'advisor' ? { screen: 'project', tab: 'advisor', astep: 'brief' } : null;
}

export async function openProject(id) {
  const p = await idb.get('projects', id);
  if (!p) throw new Error('Project not found in this browser');
  app.project = migrateProject(p);
  app.fileSavedRev = (await idb.get('meta', `filesaved:${id}`)) || null;
  app.undo = []; app.redo = [];
  app.ui = { ...app.ui, sheetId: app.project.sheets.find((s) => !s.hidden)?.id || null, selection: [], tool: 'select' };
  const pending = app.route.pendingModule;
  app.route = moduleRoute(pending) || { screen: 'project', tab: app.project.sheets.length ? 'markup' : 'sheets' };
  await idb.put('meta', 'lastProject', id);
  emit();
}

export async function newProject(meta) {
  const p = createProject(meta);
  const lib = await loadLibrary();
  // The project gets its own copy of every branding profile, so it opens anywhere and later edits never change it.
  p.parties = [...lib.lib.parties.values()].map((x) => structuredClone(x));
  if (!p.parties.some((x) => x.id === p.meta.issuingPartyId) && p.parties[0]) p.meta.issuingPartyId = p.parties[0].id;
  await idb.put('projects', p.id, p);
  const pending = app.route.pendingModule;
  await openProject(p.id);
  if (!moduleRoute(pending)) navigate({ tab: 'sheets' });
}

export async function deleteProject(id) {
  await idb.del('projects', id);
  await idb.del('meta', `filesaved:${id}`);
  await idb.del('handles', id);
}

export function closeProject() {
  if (app.status === 'saving') autosaveNow(); // the timer would find no open project, and the last change would be lost
  app.project = null; app.route = { screen: 'home', tab: 'sheets' }; emit();
}

// ---------- library: parties (branding profiles) ----------
// Profiles now live in the Library (src/ui/libstate.js). These helpers keep the old call sites working.

export async function loadParties() {
  const st = await loadLibrary();
  return [...st.lib.parties.values()];
}

// ---------- .bes save / open ----------

async function collectFiles(project) {
  const files = {};
  for (const f of project.files) files[f.id] = await getFile(f.id);
  for (const party of project.parties) if (party.logo?.fileId) files[party.logo.fileId] = await getFile(party.logo.fileId);
  return files;
}

export function besName(p) {
  const base = [p.meta.number, p.meta.name].filter(Boolean).join(' ') || 'project';
  return `${base.replace(/[\\/:*?"<>|]+/g, '-')}.bes`;
}

/** Save to the project's file (asks where the first time). saveAs forces the picker. */
export async function saveProjectFile({ saveAs = false } = {}) {
  const p = app.project;
  if (!p) return;
  await autosaveNow();
  const bytes = packBes(p, await collectFiles(p));
  if (canUseFileSystem()) {
    let handle = saveAs ? null : await idb.get('handles', p.id);
    try {
      if (!handle) {
        handle = await pickSaveHandle(besName(p));
        await idb.put('handles', p.id, handle);
      }
      await writeHandle(handle, bytes);
    } catch (e) {
      if (e?.name === 'AbortError') return;
      toast(`Could not write the file (${e.message}). Downloading a copy instead.`, 'warn');
      downloadBytes(bytes, besName(p));
    }
  } else {
    downloadBytes(bytes, besName(p));
  }
  app.fileSavedRev = p.updatedAt;
  await idb.put('meta', `filesaved:${p.id}`, app.fileSavedRev);
  toast(`Saved ${besName(p)} (${(bytes.length / 1048576).toFixed(1)} MB)`, 'ok');
  emit();
}

/** Import a .bes. mode: 'replace' keeps the id, 'copy' gives it a new id. */
export async function importBesBytes(bytes, { mode = 'ask' } = {}) {
  const { project, files, problems } = unpackBes(bytes);
  const errors = problems.filter((e) => e.level === 'error');
  if (errors.length) {
    throw new Error(`The project file has ${errors.length} problem(s) and was not loaded:\n${errors.slice(0, 8).map((e) => `- ${e.message}`).join('\n')}`);
  }
  const exists = await idb.get('projects', project.id);
  if (exists && mode === 'ask') return { needsChoice: true, project };
  if (exists && mode === 'copy') {
    project.id = `prj_${crypto.randomUUID?.() || Date.now()}`;
    project.meta.name = `${project.meta.name} (copy)`;
  }
  for (const [id, data] of Object.entries(files)) { await idb.put('files', id, data); fileCache.set(id, data); }
  await idb.put('projects', project.id, project);
  await idb.put('meta', `filesaved:${project.id}`, project.updatedAt);
  await openProject(project.id);
  return { project };
}

export async function initApp() {
  app.persisted = await requestPersistence();
  await loadLibrary();
  emit();
}

export function projectValidation() {
  return app.project ? validateProject(app.project) : [];
}
