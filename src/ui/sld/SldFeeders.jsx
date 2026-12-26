// The feeder list of one board: one row per outgoing way, typed, copied, pasted or imported.
import { Fragment } from 'preact';
import { useMemo, useState } from 'preact/hooks';
import { toast } from '../state.js';
import { TextInput, Modal } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { ItemSelect } from '../panel/Panel.jsx';
import { nextInSeries, panelsOf } from '../../panel/model.js';
import { newFeeder, boardsOf, waysOf, LOAD_KINDS, STARTERS, BREAKER_TYPES, LOAD_UNITS } from '../../sld/model.js';
import { WAY_FIELDS, WAY_PASTE_ORDER, guessWayMapping, parseWaysText, previewWays, applyWays } from '../../sld/import.js';
import { readTableFile } from '../../library/tables.js';
import { pickFiles } from '../../storage/besfile.js';
import { editSld, goSld, BoardPicker, NoBoard, Num, Findings, Sel, RatingInput, SizeInput, ProtectionFields, AcceptField } from './Sld.jsx';

const PHASES = [{ id: '3', name: '3-phase' }, { id: 'L1', name: 'L1' }, { id: 'L2', name: 'L2' }, { id: 'L3', name: 'L3' }, { id: '1', name: '1-phase, any' }];
const setWay = (id, fn) => editSld((p) => { const f = p.feeders.find((x) => x.id === id); if (f) fn(f); });

export function FeederStep(props) { return props.node ? <Feeders key={props.node.board.id} {...props} /> : <NoBoard />; }

function Feeders({ project, sld, lib, d, node, showWork }) {
  const [open, setOpen] = useState(null);
  const [importing, setImporting] = useState(null); // {name, sheets} | {pasted}
  const { board, ways } = node;
  const add = () => editSld((p) => {
    const last = waysOf(p, board.id).filter((f) => !['board', 'panel', 'spare'].includes(f.kind)).at(-1);
    const base = last ? structuredClone(last) : {};
    delete base.id; delete base.accept; delete base.acceptFor;
    p.feeders.push(newFeeder(p, board.id, { ...base, tag: last ? nextInSeries(last.tag) : '' }));
  });
  const del = (id) => editSld((p) => { p.feeders = p.feeders.filter((f) => f.id !== id); });
  const move = (id, by) => editSld((p) => {
    const mine = waysOf(p, board.id), i = mine.findIndex((f) => f.id === id), other = mine[i + by];
    if (!other) return;
    const a = p.feeders.findIndex((f) => f.id === id), b = p.feeders.findIndex((f) => f.id === other.id);
    [p.feeders[a], p.feeders[b]] = [p.feeders[b], p.feeders[a]];
  });
  const pickFile = async () => {
    const [f] = await pickFiles({ accept: '.csv,.txt,.xlsx' });
    if (!f) return;
    try { const t = readTableFile(f.name, new Uint8Array(await f.arrayBuffer())); setImporting({ name: f.name, sheets: t.sheets }); } catch (e) { toast(e.message, 'error', 0); }
  };
  const boards = boardsOf(project).filter((b) => b.id !== board.id), panels = panelsOf(project);
  const setKind = (f, v) => setWay(f.id, (x) => { x.kind = v; x.refId = ''; if (['board', 'panel', 'spare', 'lighting', 'sockets'].includes(v)) x.starter = ''; });
  return (
    <>
      <BoardPicker d={d} node={node} />
      <div class="row wrap">
        <h2 class="grow">Feeder list of {node.tag} <span class="small muted">{ways.length} way(s)</span></h2>
        <button onClick={pickFile} data-testid="way-import">Import CSV or Excel…</button>
        <button onClick={() => setImporting({ pasted: true })} data-testid="way-paste">Paste from Excel…</button>
        <button class="primary" onClick={add} data-testid="way-add">Add way</button>
      </div>
      <p class="hint">Add way copies the last load and counts its tag up. Click a calculated number to see its working. "Details" holds tags, cable rating, derating and catalogue items.</p>
      <p class="small" data-testid="way-total"><b>Running load <Num v={node.total.P} unit="kW" onClick={() => showWork(`Running load of ${node.tag}`, node.total.work)} />, <Num v={node.total.amps} unit="A" onClick={() => showWork(`Running load of ${node.tag}`, node.total.work)} /></b>{node.total.incomplete ? ' (not complete: some loads miss data)' : ''}, standby not counted</p>
      <div class="table-wrap">
        <table class="rowtable io-table way-table" data-testid="way-table">
          <thead><tr><th>Tag</th><th>Check</th><th>Load name</th><th>Kind</th><th>Load</th><th /><th>pf</th><th>Eff %</th><th>Phases</th><th>Starter</th><th>Duty</th><th>Demand</th><th>Breaker</th><th>A</th><th>kA</th><th>Cable type</th><th>Size mm²</th><th>Length m</th><th>Ib</th><th>Volt drop</th><th /><th>What to look at</th></tr></thead>
          <tbody>{ways.map((w) => {
            const { f } = w, sub = f.kind === 'board' || f.kind === 'panel', spare = f.kind === 'spare', noLoad = f.kind === 'board' || spare;
            const name = w.tag || (spare ? 'spare' : `way ${w.no}`), isOpen = open === f.id;
            const N = (k, label) => <NumInput class="narrow" value={f[k]} onCommit={(v) => setWay(f.id, (x) => { x[k] = v; })} aria-label={`${label} of ${name}`} />;
            const hard = w.findings.filter((x) => x.level !== 'warning' && !x.accepted).length;
            return (
              <Fragment key={f.id}>
                <tr data-tag={name}>
                  <td>{sub ? <Sel value={f.refId} options={[{ id: '', name: '(choose)' }, ...(f.kind === 'board' ? boards : panels).map((b) => ({ id: b.id, name: b.tag }))]} onChange={(v) => setWay(f.id, (x) => { x.refId = v; })} aria-label={f.kind === 'board' ? 'Board fed by this way' : 'Panel fed by this way'} /> : spare ? <span class="muted">Spare</span> : <TextInput value={f.tag} onCommit={(v) => setWay(f.id, (x) => { x.tag = v.trim(); })} aria-label="Load tag" />}</td>
                  <td class="nowrap">{hard > 0 ? <span class="tag loop-problems">{hard} to fix</span> : w.findings.length ? <span class="tag changed">{w.findings.length} note(s)</span> : spare ? null : <span class="tag loop-ready">OK</span>}</td>
                  <td>{!spare && <TextInput class="wide" value={f.description} placeholder={w.child?.board.name || ''} onCommit={(v) => setWay(f.id, (x) => { x.description = v; })} aria-label={`Load name of ${name}`} />}</td>
                  <td><Sel value={f.kind} options={LOAD_KINDS} onChange={(v) => setKind(f, v)} aria-label={`Kind of ${name}`} /></td>
                  <td>{noLoad ? (w.child ? <span class="small muted nowrap">{w.child.total.P.toFixed(1)} kW</span> : '') : N('load', 'Load')}</td>
                  <td>{!noLoad && <Sel value={f.unit} options={LOAD_UNITS} onChange={(v) => setWay(f.id, (x) => { x.unit = v; })} aria-label={`Unit of ${name}`} />}</td>
                  <td>{!noLoad && N('pf', 'Power factor')}</td>
                  <td>{!noLoad && f.unit === 'kW' && N('effPct', 'Efficiency')}</td>
                  <td>{!spare && <Sel value={f.phases === 3 ? '3' : f.line || '1'} options={PHASES} onChange={(v) => setWay(f.id, (x) => { x.phases = v === '3' ? 3 : 1; x.line = v[0] === 'L' ? v : ''; })} aria-label={`Phases of ${name}`} />}</td>
                  <td>{!noLoad && <><Sel value={f.starter} options={STARTERS} onChange={(v) => setWay(f.id, (x) => { x.starter = v; })} aria-label={`Starter of ${name}`} />{(f.starter === 'VFD' || f.starter === 'SS') && <label class="small nowrap">input A {N('inputA', 'Input current')}</label>}</>}</td>
                  <td>{!spare && <Sel value={f.duty} options={['duty', 'standby']} onChange={(v) => setWay(f.id, (x) => { x.duty = v; })} aria-label={`Duty of ${name}`} />}</td>
                  <td>{!spare && f.duty === 'duty' && <NumInput class="narrow" value={f.demand} placeholder="1" onCommit={(v) => setWay(f.id, (x) => { x.demand = v ?? 1; })} aria-label={`Demand factor of ${name}`} />}</td>
                  <td><Sel value={f.breaker.type} options={BREAKER_TYPES} onChange={(v) => setWay(f.id, (x) => { x.breaker.type = v; })} aria-label={`Breaker type of ${name}`} /></td>
                  <td><RatingInput value={f.breaker} onCommit={(r) => setWay(f.id, (x) => { Object.assign(x.breaker, r); })} aria-label={`Breaker rating of ${name}`} /></td>
                  <td><NumInput class="narrow" value={f.breaker.Icu} onCommit={(v) => setWay(f.id, (x) => { x.breaker.Icu = v; })} aria-label={`Breaking capacity of ${name}`} /></td>
                  <td>{!spare && <TextInput value={f.cable.type} onCommit={(v) => setWay(f.id, (x) => { x.cable.type = v; })} aria-label={`Cable type of ${name}`} />}</td>
                  <td>{!spare && <SizeInput value={f.cable} onCommit={(z) => setWay(f.id, (x) => { Object.assign(x.cable, z); })} aria-label={`Cable size of ${name}`} />}</td>
                  <td>{!spare && <NumInput class="narrow" value={f.cable.lengthM} onCommit={(v) => setWay(f.id, (x) => { x.cable.lengthM = v; })} aria-label={`Cable length of ${name}`} />}</td>
                  <td class="num">{!spare && <Num v={w.load.missing.length ? null : w.load.amps} unit="A" onClick={() => showWork(`Load current of ${name}`, w.load.work)} data-testid="way-ib" />}</td>
                  <td class="num">{!spare && <Num v={w.vd ?? w.drop?.pct} unit="%" bad={(w.vd ?? w.drop?.pct) > w.limit} onClick={() => showWork(`Voltage drop of ${name}`, w.dropWork)} data-testid="way-vd" />}</td>
                  <td class="nowrap"><button class="small" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : f.id)} aria-label={`Details of ${name}`}>Details</button><button class="icon small" onClick={() => move(f.id, -1)} aria-label={`Move ${name} up`}>↑</button><button class="icon small" onClick={() => move(f.id, 1)} aria-label={`Move ${name} down`}>↓</button><button class="icon small" title="Delete way" onClick={() => del(f.id)} aria-label={`Delete ${name}`}>×</button></td>
                  <td class="small checks"><Findings list={w.findings} /></td>
                </tr>
                {isOpen && <tr class="details"><td colSpan={22}><div class="way-details panel-editor" data-testid="way-details">
                  <ProtectionFields lib={lib} project={project} brk={f.breaker} cab={f.cable} noCable={spare} set={(part, patch) => setWay(f.id, (x) => { Object.assign(x[part], patch); })} />
                  {f.starter && <label class="field"><span>Starter or drive, catalogue item</span><ItemSelect lib={lib} project={project} categories={['vfd', 'contactor', 'misc']} value={f.starterItemId} onChange={(v) => setWay(f.id, (x) => { x.starterItemId = v; })} label="Starter item" /></label>}
                  <AcceptField findings={w.findings} owner={f} onAccept={(v, kinds) => setWay(f.id, (x) => { x.accept = v; x.acceptFor = kinds; })} />
                </div></td></tr>}
              </Fragment>
            );
          })}</tbody>
        </table>
      </div>
      {!ways.length && <p class="muted">No way yet. Add one, or paste your feeder list from Excel.</p>}
      <div class="row"><span class="grow" /><button class="primary" onClick={() => goSld('checks')}>Next: checks →</button></div>
      {importing && <ImportWays project={project} board={board} source={importing} onClose={() => setImporting(null)} />}
    </>
  );
}

function ImportWays({ project, board, source, onClose }) {
  const existing = waysOf(project, board.id);
  const read = (rows) => ({ rows, mapping: guessWayMapping((rows[0] || []).map(String)), headerRow: true });
  const [sheet, setSheet] = useState(0);
  const [text, setText] = useState('');
  const [state, setState] = useState(() => (source.pasted ? null : read(source.sheets[0].rows)));
  const [step, setStep] = useState(source.pasted ? 'paste' : 'map');
  const [selected, setSelected] = useState(new Set());
  const preview = useMemo(() => (step === 'preview' && state ? previewWays(existing, state.rows, state) : null), [step, state]);
  const header = state ? (state.rows[0] || []).map((h, i) => (state.headerRow && String(h).trim()) || `Column ${i + 1}`) : [];
  const toPreview = () => { const pv = previewWays(existing, state.rows, state); setSelected(new Set([...pv.new, ...pv.changed].map((x) => x.row))); setStep('preview'); };
  const apply = () => {
    let res;
    editSld((p) => { res = applyWays(p, board.id, preview, selected); });
    toast(`Imported: ${res.added} new, ${res.changed} changed way(s). Ctrl+Z undoes the whole import.`, 'ok');
    onClose();
  };
  return (
    <Modal wide title={source.pasted ? `Paste ways of ${board.tag} from Excel` : `Import ways of ${board.tag}: ${source.name}`} onClose={onClose} actions={<>
      <button onClick={onClose}>Cancel</button>
      {step === 'paste' && <button class="primary" disabled={!text.trim()} onClick={() => { setState(parseWaysText(text)); setStep('map'); }}>Next</button>}
      {step === 'map' && <button class="primary" disabled={state.mapping.tag === undefined} onClick={toPreview} data-testid="way-preview">Preview</button>}
      {step === 'preview' && <><button onClick={() => setStep('map')}>Back</button><button class="primary" disabled={!selected.size} onClick={apply} data-testid="way-apply">Apply {selected.size} row(s)</button></>}
    </>}>
      {step === 'paste' && <>
        <p class="small">Copy the rows in Excel (with or without the header row) and paste them here. Without a header, columns are read in this order: {WAY_PASTE_ORDER.map((k) => WAY_FIELDS.find((f) => f.key === k).label.split(' (')[0]).join(', ')}.</p>
        <textarea rows={10} style="width:100%" value={text} onInput={(e) => setText(e.currentTarget.value)} data-testid="way-paste-text" aria-label="Pasted rows" />
      </>}
      {step === 'map' && <>
        {source.sheets?.length > 1 && <label class="field"><span>Worksheet</span><select value={sheet} onChange={(e) => { const i = Number(e.currentTarget.value); setSheet(i); setState(read(source.sheets[i].rows)); }}>{source.sheets.map((s, i) => <option value={i}>{s.name}</option>)}</select></label>}
        <label class="row small"><input type="checkbox" checked={state.headerRow} onChange={(e) => setState({ ...state, headerRow: e.currentTarget.checked })} /> First row is a header</label>
        <p class="small muted">Match each BES field to a column. Rows whose tag is "Spare" become spare ways.</p>
        <div class="grid3">{WAY_FIELDS.map((f) => (
          <label class="field"><span>{f.label}{f.required ? ' *' : ''}</span>
            <select value={state.mapping[f.key] ?? ''} onChange={(e) => { const m = { ...state.mapping }, v = e.currentTarget.value; if (v === '') delete m[f.key]; else m[f.key] = Number(v); setState({ ...state, mapping: m }); }} aria-label={f.label}>
              <option value="">(not in file)</option>{header.map((h, i) => <option value={i}>{h}</option>)}
            </select></label>))}</div>
        <p class="small muted">{state.rows.length - (state.headerRow ? 1 : 0)} row(s) in the file.</p>
      </>}
      {step === 'preview' && preview && <div data-testid="way-import-preview">
        <p><span class="tag new">{preview.new.length} new</span> <span class="tag changed">{preview.changed.length} changed</span> <span class="tag unchanged">{preview.unchanged.length} unchanged</span> {preview.errors.length > 0 && <span class="tag loop-problems">{preview.errors.length} not imported</span>}</p>
        {preview.errors.length > 0 && <div class="errorbox small" data-testid="way-import-errors"><b>Rows not imported</b><ul>{preview.errors.map((e) => <li>Row {e.row}: {e.message}</li>)}</ul></div>}
        <div class="table-wrap"><table class="small"><thead><tr><th /><th>Row</th><th>Tag</th><th>Status</th><th>Load name</th><th>Load</th><th>Breaker</th><th>Cable</th><th>Length</th></tr></thead>
          <tbody>{[...preview.new.map((x) => ({ ...x, st: 'new' })), ...preview.changed.map((x) => ({ ...x, st: 'changed' }))].map((x) => { const q = x.incoming; return (
            <tr><td><input type="checkbox" checked={selected.has(x.row)} onChange={(e) => { const s = new Set(selected); if (e.currentTarget.checked) s.add(x.row); else s.delete(x.row); setSelected(s); }} aria-label={`Import row ${x.row}`} /></td>
              <td>{x.row}</td><td><b>{x.label}</b></td><td><span class={`tag ${x.st}`}>{x.st}{x.diffs?.length ? `: ${x.diffs.join(', ')}` : ''}</span></td>
              <td>{q.description}</td><td>{q.load !== undefined ? `${q.load} ${q.unit}` : ''}</td><td>{q.breaker.In ? `${q.breaker.type || ''} ${q.breaker.min ? `${q.breaker.min}-` : ''}${q.breaker.In} A` : ''}</td><td>{q.cable.mm2 ? `${q.cable.runs > 1 ? `${q.cable.runs}x(` : ''}${q.cable.cores}x${q.cable.mm2}${q.cable.runs > 1 ? ')' : ''}` : ''}</td><td>{q.cable.lengthM ?? ''}</td></tr>
          ); })}</tbody></table></div>
      </div>}
    </Modal>
  );
}
