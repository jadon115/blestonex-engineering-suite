// The library as the app sees it: loaded once from IndexedDB, saved change by change, with undo.
import { useEffect, useState } from 'preact/hooks';
import { idb } from '../storage/idb.js';
import { LibraryStore, emptyLibrary, DEFAULT_CATEGORIES, DEFAULT_SETTINGS, COLLECTIONS } from '../library/model.js';
import { seedItems } from '../library/seed.js';
import { BUILTIN_TYPICALS } from '../library/typicals.js';
import { DEFAULT_ADVISOR } from '../advisor/defaults.js';
import { starterChanges } from '../advisor/model.js';
import { BLESTONEX_PARTY } from '../core/model.js';

const listeners = new Set();
let store = null;
let loading = null;
let saveQueue = Promise.resolve();
export const libStatus = { saving: false, error: null };

function emit() { for (const l of listeners) l(); }

/** Hook: re-render when the library changes. Returns the store (or null while loading). */
export function useLib() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    if (!store) loadLibrary().then(l);
    return () => listeners.delete(l);
  }, []);
  return store;
}

function persist(changes) {
  const puts = [], dels = [];
  for (const c of changes) {
    const key = `${c.coll}:${c.id}`;
    const v = store.lib[c.coll].get(c.id);
    if (v === undefined) dels.push(key); else puts.push([key, v]);
  }
  libStatus.saving = true;
  saveQueue = saveQueue.then(() => idb.batch('lib', puts, dels)).then(() => { libStatus.saving = false; libStatus.error = null; emit(); }).catch((e) => { libStatus.saving = false; libStatus.error = e.message; emit(); });
  return saveQueue;
}

export async function loadLibrary() {
  if (store) return store;
  if (loading) return loading;
  loading = (async () => {
    const lib = emptyLibrary();
    const rows = await idb.entries('lib');
    for (const [k, v] of rows) {
      const i = k.indexOf(':');
      const coll = k.slice(0, i), id = k.slice(i + 1);
      if (COLLECTIONS.includes(coll)) lib[coll].set(id, v);
    }
    const s = lib.meta.get('settings');
    lib.settings = { ...structuredClone(DEFAULT_SETTINGS), ...(s || {}) };
    const st = new LibraryStore(lib, { onChange: (changes) => { persist(changes); emit(); } });
    store = st;
    await firstRun(st);
    return st;
  })();
  return loading;
}

/** First start: categories, seed PLC templates, built-in typicals, and branding profiles moved from MVP 1. Never undoable. */
async function firstRun(st) {
  const lib = st.lib;
  const changes = [];
  if (!lib.meta.get('initialised')) {
    for (const c of DEFAULT_CATEGORIES) changes.push({ coll: 'categories', id: c.id, value: structuredClone(c) });
    for (const it of seedItems()) changes.push({ coll: 'items', id: it.id, value: it });
    changes.push({ coll: 'meta', id: 'settings', value: structuredClone(DEFAULT_SETTINGS) });
    changes.push({ coll: 'meta', id: 'initialised', value: { at: new Date().toISOString(), seed: 1 } });
  }
  // Built-in typicals are read only, so a newer built-in version simply replaces the stored one.
  for (const t of BUILTIN_TYPICALS) {
    const have = lib.typicals.get(t.id);
    if (!have || (have.builtin && (have.version || 1) < t.version)) changes.push({ coll: 'typicals', id: t.id, value: structuredClone(t) });
  }
  changes.push(...starterChanges(lib, DEFAULT_ADVISOR));
  if (!lib.parties.size) {
    // Profiles kept by Redline MVP 1 (in the old 'library' store) move here unchanged.
    const old = await idb.get('library', 'parties').catch(() => null);
    const list = Array.isArray(old) && old.length ? old : [structuredClone(BLESTONEX_PARTY)];
    for (const p of list) changes.push({ coll: 'parties', id: p.id, value: p });
  }
  if (changes.length) {
    // applied directly (not an undo step)
    for (const c of changes) lib[c.coll].set(c.id, c.value);
    if (changes.some((c) => c.coll === 'meta' && c.id === 'settings')) lib.settings = { ...structuredClone(DEFAULT_SETTINGS), ...lib.meta.get('settings') };
    await persist(changes);
  }
}

export function getStore() { return store; }

/** Record a fact that is not an edit (e.g. the last backup time): saved, not undoable. */
export function libSetMeta(id, value) {
  if (!store) return;
  store.lib.meta.set(id, value);
  store.version++;
  persist([{ coll: 'meta', id }]);
  emit();
}

/** Commit a labelled change set (one undo step). */
export function libCommit(label, changes) {
  if (!store) throw new Error('Library is still loading');
  store.commit(label, changes);
}

export function libUndo() { const l = store?.undo(); emit(); return l; }
export function libRedo() { const l = store?.redo(); emit(); return l; }

/** Replace the whole library (restore from file, "replace all"). Not undoable; caller confirms first. */
export async function replaceLibrary(newLib) {
  await idb.clear('lib');
  const puts = [];
  for (const c of COLLECTIONS) for (const [id, v] of newLib[c].entries()) puts.push([`${c}:${id}`, v]);
  await idb.batch('lib', puts, []);
  store = new LibraryStore(newLib, { onChange: (changes) => { persist(changes); emit(); } });
  newLib.meta.set('initialised', newLib.meta.get('initialised') || { at: new Date().toISOString(), seed: 0 });
  await firstRun(store);
  emit();
}

export function partiesList() { return store ? [...store.lib.parties.values()] : []; }
export function today() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
