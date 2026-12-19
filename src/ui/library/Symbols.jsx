// Symbols: built-in IEC and ANSI galleries plus the person's own symbols imported from SVG.
import { useState } from 'preact/hooks';
import { BUILTIN_SYMBOLS, SYMBOL_GROUPS, STANDARDS, checkSymbol, builtinSymbol } from '../../library/symbols.js';
import { svgToSymbol, nearestEnd } from '../../library/svgImport.js';
import { newLibId } from '../../library/model.js';
import { libCommit } from '../libstate.js';
import { pickFiles } from '../../storage/besfile.js';
import { Modal, askText, confirmBox } from '../common.jsx';
import { SymbolIcon, Problems } from './bits.jsx';
import { toast } from '../state.js';

export function Symbols({ store }) {
  const lib = store.lib;
  const [std, setStd] = useState('iec');
  const [q, setQ] = useState('');
  const [group, setGroup] = useState('');
  const [sel, setSel] = useState(null);
  const [importing, setImporting] = useState(false);
  const custom = [...lib.symbols.values()].filter((s) => s.standard === std || s.standard === 'both');
  const all = [...BUILTIN_SYMBOLS[std], ...custom];
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((s) => (!group || s.group === group) && words.every((w) => `${s.name} ${s.id} ${s.ref} ${s.group}`.toLowerCase().includes(w)));
  const groups = [...SYMBOL_GROUPS, ...new Set(custom.map((s) => s.group).filter((g) => !SYMBOL_GROUPS.includes(g)))];
  const selected = sel ? all.find((s) => s.id === sel) : null;
  const other = selected?.builtin ? builtinSymbol(selected.id, std === 'iec' ? 'ansi' : 'iec') : null;
  return (
    <div class="lib-split">
      <section class="lib-list">
        <div class="row wrap">
          <div class="seg" role="radiogroup" aria-label="Standard">{STANDARDS.map((s) => <button class={std === s.id ? 'on' : ''} onClick={() => setStd(s.id)} aria-pressed={std === s.id}>{s.name}</button>)}</div>
          <input type="search" class="grow" placeholder="Search symbols…" value={q} onInput={(e) => setQ(e.currentTarget.value)} />
          <select value={group} onChange={(e) => setGroup(e.currentTarget.value)}><option value="">All groups</option>{groups.map((g) => <option>{g}</option>)}</select>
          <button class="primary" onClick={() => setImporting(true)}>Add your own (SVG)…</button>
        </div>
        <p class="small muted">{shown.length} symbol(s). Red dots are connection points; their names are the same in IEC and ANSI, so typicals draw in either standard.</p>
        <div class="symgrid" data-testid="symgrid">
          {shown.map((s) => (
            <button class={`symcard ${sel === s.id ? 'on' : ''}`} onClick={() => setSel(s.id)} title={s.name} data-sym={s.id}>
              <SymbolIcon sym={s} size={64} showConns />
              <span class="small">{s.name}</span>
              {!s.builtin && <span class="tag">yours</span>}
            </button>
          ))}
        </div>
      </section>
      <section class="lib-editor">
        {!selected ? <div class="empty-state"><p>Choose a symbol to see its connection points.</p></div> : (
          <div>
            <h3>{selected.name}</h3>
            <div class="row"><SymbolIcon sym={selected} size={180} showConns />{other && <div class="small muted"><SymbolIcon sym={other} size={90} showConns /><br />{std === 'iec' ? 'ANSI' : 'IEC'} version{other.same ? ' (drawn the same in both)' : ''}</div>}</div>
            <p>Group: {selected.group}. Reference: <b>{selected.ref || '(none)'}</b> {std === 'iec' ? '(IEC 81346-2 letter)' : '(ANSI device label)'}.</p>
            <table class="small"><thead><tr><th>Connection point</th><th>x</th><th>y</th></tr></thead><tbody>{selected.conns.map((c) => <tr><td><b>{c.name}</b></td><td>{c.x}</td><td>{c.y}</td></tr>)}</tbody></table>
            <Problems list={checkSymbol(selected).map((m) => ({ level: 'error', message: m }))} />
            {!selected.builtin && <button class="danger" onClick={async () => { if (await confirmBox({ title: 'Delete symbol', message: `Delete "${selected.name}"? Marks already stamped keep their own copy.`, okLabel: 'Delete', danger: true })) { libCommit(`Delete symbol ${selected.name}`, [{ coll: 'symbols', id: selected.id, value: null }]); setSel(null); } }}>Delete symbol</button>}
          </div>
        )}
      </section>
      {importing && <ImportSymbol std={std} onClose={() => setImporting(false)} onSaved={(id) => { setSel(id); setImporting(false); }} />}
    </div>
  );
}

function ImportSymbol({ std, onClose, onSaved }) {
  const [draft, setDraft] = useState(null); // {paths, conns, name, group, ref, standard, notes}
  const [error, setError] = useState('');
  const pick = async () => {
    const [f] = await pickFiles({ accept: '.svg' });
    if (!f) return;
    try {
      const r = svgToSymbol(await f.text(), { height: 20 });
      setDraft({ id: newLibId('sym'), name: f.name.replace(/\.svg$/i, ''), group: 'My symbols', ref: '', standard: std, paths: r.paths, conns: [], label: { x: r.bbox.x + r.bbox.w + 2, y: 1.5 }, notes: r.notes });
      setError('');
    } catch (e) { setError(e.message); }
  };
  const addPoint = async (x, y) => {
    const end = nearestEnd(draft.paths, x, y, 3);
    if (!end) { toast('Click closer to the end of a line: connection points sit on line ends.', 'warn'); return; }
    const name = await askText({ title: 'Connection point', label: `Name for the point at (${end.x}, ${end.y}), e.g. 1, 2, A1, 13`, value: String(draft.conns.length + 1) });
    if (!name) return;
    if (draft.conns.some((c) => c.name === name.trim())) { toast('That name is already used on this symbol', 'warn'); return; }
    setDraft({ ...draft, conns: [...draft.conns, { name: name.trim(), x: end.x, y: end.y }] });
  };
  const problems = draft ? checkSymbol(draft) : [];
  const save = () => {
    const { notes, ...sym } = draft;
    libCommit(`Add symbol ${sym.name}`, [{ coll: 'symbols', id: sym.id, value: { ...sym, builtin: false, createdAt: new Date().toISOString() } }]);
    toast(`Symbol "${sym.name}" added`, 'ok');
    onSaved(sym.id);
  };
  return (
    <Modal title="Add your own symbol from SVG" wide onClose={onClose} actions={<><button onClick={onClose}>Cancel</button>{draft && <button class="primary" disabled={problems.length > 0 || !draft.name.trim()} onClick={save}>Save symbol</button>}</>}>
      {!draft ? <div><p>Draw the symbol in any drawing program, save it as SVG, and pick it here. Lines, shapes and arcs are imported; text is not (the symbol gets a tag label when placed).</p><button class="primary" onClick={pick}>Choose SVG…</button>{error && <p class="errorbox">{error}</p>}</div> : (
        <div class="row top">
          <div><SymbolIcon sym={draft} size={260} showConns onClickPoint={addPoint} /><p class="small muted">Click near a line end to add a connection point.</p></div>
          <div class="grow">
            <label class="field"><span>Name</span><input value={draft.name} onInput={(e) => setDraft({ ...draft, name: e.currentTarget.value })} /></label>
            <label class="field"><span>Group</span><input value={draft.group} onInput={(e) => setDraft({ ...draft, group: e.currentTarget.value })} /></label>
            <label class="field"><span>Reference letter</span><input value={draft.ref} placeholder={std === 'iec' ? '-K' : 'CR'} onInput={(e) => setDraft({ ...draft, ref: e.currentTarget.value })} /></label>
            <label class="field"><span>Standard</span><select value={draft.standard} onChange={(e) => setDraft({ ...draft, standard: e.currentTarget.value })}><option value="iec">IEC 60617</option><option value="ansi">ANSI / NEMA</option><option value="both">Both</option></select></label>
            <table class="small"><tbody>{draft.conns.map((c, i) => <tr><td><b>{c.name}</b></td><td>({c.x}, {c.y})</td><td><button class="small ghost" onClick={() => setDraft({ ...draft, conns: draft.conns.filter((_, k) => k !== i) })}>Remove</button></td></tr>)}</tbody></table>
            {draft.notes.length > 0 && <div class="warnbox"><ul>{draft.notes.map((n) => <li>{n}</li>)}</ul></div>}
            <Problems list={problems.map((m) => ({ level: 'error', message: m }))} />
          </div>
        </div>
      )}
    </Modal>
  );
}
