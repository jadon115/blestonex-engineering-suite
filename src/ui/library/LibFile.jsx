// Backup and restore: the whole library in one .beslib file (with logos), merge with a preview, or replace all.
import { useState } from 'preact/hooks';
import { libCommit, libSetMeta, replaceLibrary, today } from '../libstate.js';
import { packBeslib, unpackBeslib, previewMerge, mergeChanges } from '../../library/beslib.js';
import { daysBetween } from '../../library/pricing.js';
import { downloadBytes, pickFiles } from '../../storage/besfile.js';
import { putFile, getFile, toast } from '../state.js';
import { Modal, confirmBox } from '../common.jsx';
import { Problems } from './bits.jsx';

const COLL_NAMES = { items: 'Parts', rates: 'Exchange rates', categories: 'Categories', parties: 'Company profiles', symbols: 'Your symbols', typicals: 'Typicals', meta: 'Settings' };

export function lastBackup(lib) { return lib.meta.get('backup')?.at || null; }
export function backupDue(lib) {
  const at = lastBackup(lib);
  if (!at) return true;
  const d = daysBetween(at.slice(0, 10), today());
  return d === null || d >= (lib.settings.backupReminderDays ?? 7);
}

export async function saveBackup(lib) {
  const files = {};
  for (const p of lib.parties.values()) if (p.logo?.fileId) { const b = await getFile(p.logo.fileId).catch(() => null); if (b) files[p.logo.fileId] = b; }
  const bytes = packBeslib(lib, files);
  downloadBytes(bytes, `BES-library-${today()}.beslib`, 'application/zip');
  libSetMeta('backup', { at: new Date().toISOString(), items: lib.items.size });
  toast(`Library backup saved (${lib.items.size} parts). Keep it with your project files.`, 'ok');
}

export function LibFile({ store }) {
  const lib = store.lib;
  const [incoming, setIncoming] = useState(null); // {lib, files, problems, savedAt, name}
  const at = lastBackup(lib);
  const counts = Object.entries(COLL_NAMES).filter(([c]) => c !== 'meta').map(([c, n]) => `${lib[c].size} ${n.toLowerCase()}`).join(' · ');
  const open = async () => {
    const [f] = await pickFiles({ accept: '.beslib' });
    if (!f) return;
    try { setIncoming({ ...unpackBeslib(new Uint8Array(await f.arrayBuffer())), name: f.name }); } catch (e) { toast(e.message, 'error', 0); }
  };
  return (
    <div class="page lib-page">
      <section class="card">
        <h3>Back up the library</h3>
        <p>Your library: {counts}.</p>
        <p class={backupDue(lib) ? 'warnbox' : 'small muted'} data-testid="backup-status">{at ? `Last backup ${new Date(at).toLocaleString()}.` : 'No backup saved yet.'} {backupDue(lib) ? 'The library lives only in this browser: save a backup file now and keep it with your project files.' : ''}</p>
        <button class="primary" onClick={() => saveBackup(lib)} data-testid="save-backup">Save library backup (.beslib)</button>
      </section>
      <section class="card">
        <h3>Restore or merge from a backup</h3>
        <p class="small muted">Use this on a second laptop, or to bring back a backup. You see what is new and what changed before anything is applied, and you can undo the merge.</p>
        <button onClick={open} data-testid="open-backup">Open a .beslib file…</button>
      </section>
      {incoming && <MergeDialog lib={lib} incoming={incoming} onClose={() => setIncoming(null)} />}
    </div>
  );
}

function MergeDialog({ lib, incoming, onClose }) {
  const pv = previewMerge(lib, incoming.lib);
  const rows = pv.rows.filter((r) => r.coll !== 'meta' || r.id === 'settings');
  const [sel, setSel] = useState(() => new Set(rows.filter((r) => r.status === 'new').map((r) => `${r.coll}:${r.id}`)));
  const errors = incoming.problems.filter((p) => p.level === 'error');
  const toggle = (k) => { const s = new Set(sel); if (s.has(k)) s.delete(k); else s.add(k); setSel(s); };
  const setGroup = (coll, status, on) => { const s = new Set(sel); for (const r of rows) if (r.coll === coll && r.status === status) { const k = `${r.coll}:${r.id}`; if (on) s.add(k); else s.delete(k); } setSel(s); };
  const storeFiles = async () => { for (const b of Object.values(incoming.files)) await putFile(b); };
  const merge = async () => {
    await storeFiles();
    const changes = mergeChanges(pv, sel);
    libCommit(`Merge ${incoming.name}`, changes);
    toast(`Merged ${changes.length} record(s) from ${incoming.name} (Ctrl+Z to undo)`, 'ok');
    onClose();
  };
  const replaceAll = async () => {
    if (!(await confirmBox({ title: 'Replace the whole library', message: `Replace everything in this browser's library with ${incoming.name}?\nThis cannot be undone. Save a backup of the current library first if you may need it.`, okLabel: 'Replace all', danger: true }))) return;
    await storeFiles();
    await replaceLibrary(incoming.lib);
    toast(`Library replaced from ${incoming.name}`, 'ok');
    onClose();
  };
  const groups = Object.keys(COLL_NAMES).map((c) => ({ c, rows: rows.filter((r) => r.coll === c) })).filter((g) => g.rows.length);
  const n = (c, st) => rows.filter((r) => r.coll === c && r.status === st).length;
  return (
    <Modal wide title={`Restore from ${incoming.name}`} onClose={onClose} actions={<><button onClick={onClose}>Cancel</button><button class="danger" disabled={errors.length > 0} onClick={replaceAll}>Replace all…</button><button class="primary" disabled={errors.length > 0 || !sel.size} onClick={merge} data-testid="apply-merge">Merge {sel.size} selected</button></>}>
      <p class="small muted">Saved {incoming.savedAt ? new Date(incoming.savedAt).toLocaleString() : 'at an unknown time'}. Parts are matched by manufacturer and part number. New records are ticked; tick changed ones you want to take from the file.</p>
      <Problems list={incoming.problems} />
      <div data-testid="merge-summary">
        {groups.map(({ c, rows: rs }) => (
          <details class="imp-group" open={rs.length <= 30}>
            <summary><b>{COLL_NAMES[c]}</b>: {n(c, 'new')} new, {n(c, 'changed')} changed, {n(c, 'unchanged')} unchanged</summary>
            <div class="row small">
              {n(c, 'new') > 0 && <><button class="small" onClick={() => setGroup(c, 'new', true)}>Tick all new</button><button class="small" onClick={() => setGroup(c, 'new', false)}>Untick new</button></>}
              {n(c, 'changed') > 0 && <><button class="small" onClick={() => setGroup(c, 'changed', true)}>Tick all changed</button><button class="small" onClick={() => setGroup(c, 'changed', false)}>Untick changed</button></>}
            </div>
            <ul class="plainlist small">{rs.filter((r) => r.status !== 'unchanged').slice(0, 300).map((r) => { const k = `${r.coll}:${r.id}`; return <li><label><input type="checkbox" checked={sel.has(k)} onChange={() => toggle(k)} /> <span class={`tag ${r.status}`}>{r.status}</span> {r.label}</label></li>; })}</ul>
            {rs.filter((r) => r.status !== 'unchanged').length > 300 && <p class="small muted">Showing 300; use the tick-all buttons for the rest.</p>}
          </details>
        ))}
      </div>
    </Modal>
  );
}
