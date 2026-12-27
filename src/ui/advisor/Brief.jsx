// The job in plain words. BES matches words and numbers, shows what it found and what it did not use, and adds
// nothing until the engineer says so.
import { useMemo, useState } from 'preact/hooks';
import { navigate, toast } from '../state.js';
import { confirmBox } from '../common.jsx';
import { NumInput } from '../library/bits.jsx';
import { distinct } from '../../library/model.js';
import { readBrief, addBriefItems, starterNotes } from '../../advisor/brief.js';
import { CATEGORIES, QUESTIONS } from '../../advisor/model.js';
import { goAdvisor } from './Advisor.jsx';

const EXAMPLE = '2 blowers 15 kW with VFD, one duty one standby, DO control, outdoor panel';

export function BriefStep({ project, a, lib, version, d, edit }) {
  const [text, setText] = useState(a.brief?.text || '');
  const [edits, setEdits] = useState({}); // changes to what was found, by position; typing again starts afresh
  const type = (v) => { setText(v); setEdits({}); };
  const found = useMemo(() => {
    const words = [...lib.advisor.values()].filter((r) => r.kind === 'word');
    return readBrief(text, { types: d.types, platforms: d.platforms, words, makers: distinct(lib, (i) => i.manufacturer) });
  }, [text, d.types.map((t) => t.id).join(), d.platforms.length, version]);
  const items = found.items.map((it, i) => ({ ...it, ...edits[i] }));
  const extra = useMemo(() => starterNotes(project, lib, items), [found, edits, project.advisor.rules]);
  const set = (i, p) => setEdits({ ...edits, [i]: { ...edits[i], ...p } });
  const answers = found.answers.map((x, i) => ({ ...x, off: !!edits[`a${i}`]?.off }));
  const nameOf = (x) => { const q = QUESTIONS.find((k) => k.key === x.key); return x.key === 'platform' ? d.platforms.find((p) => p.id === x.value)?.name : q.options?.find((o) => o.id === x.value)?.name ?? `${x.value}${q.unit || ''}`; };
  const shown = (key) => { const v = a.answers[key]; return v === undefined || v === '?' ? '' : nameOf({ key, value: v }) ?? String(v); };
  const on = items.filter((x) => !x.off), rows = on.reduce((n, x) => n + (x.panel ? 0 : x.qty), 0), picked = answers.filter((x) => !x.off);
  const save = () => { if (text !== (a.brief?.text || '')) edit((x) => { x.brief = { added: '', ...x.brief, text }; }); };
  const again = text.trim() && a.brief?.added === text;
  const add = async () => {
    if (again && !(await confirmBox({ title: 'Add it again?', message: 'You have already added this text to the equipment list. Adding it again puts the same equipment in the list a second time.', okLabel: 'Add again' }))) return;
    const n = edit((x) => {
      for (const v of picked) x.answers[v.key] = v.value;
      x.brief = { text, added: text };
      return addBriefItems(x, on);
    });
    toast(`Added ${n} row(s)${picked.length ? ` and ${picked.length} answer(s)` : ''}. Check them, then answer the questions.`, 'ok', 6000);
    goAdvisor('equipment');
  };
  const spans = [];
  let at = 0;
  for (const s of found.spans) { if (s.start < at) continue; spans.push(text.slice(at, s.start), <mark class={`w-${s.state}`}>{text.slice(s.start, s.end)}</mark>); at = s.end; }
  spans.push(text.slice(at));
  return (
    <>
      <div class="row wrap"><h2 class="grow">Brief <span class="small muted">optional</span></h2>
        <button onClick={() => goAdvisor('questions')} data-testid="skip-brief">Skip: I will pick from a list</button></div>
      <p class="hint">Type or paste the job in your own words. BES looks for equipment names, numbers and units. It does not understand sentences, so check what it found before you add it. Nothing leaves this computer.</p>
      <textarea class="brief-text" rows={5} value={text} placeholder={`For example: ${EXAMPLE}`} onInput={(e) => type(e.currentTarget.value)} onBlur={save} aria-label="The job in your own words" data-testid="brief-text" />
      {!text.trim() ? <button class="small" onClick={() => type(EXAMPLE)} data-testid="brief-example">Try the example</button> : (
        <>
          <div class="card brief-read" data-testid="brief-read"><div class="small muted">How BES read it: <mark class="w-used">used</mark> <mark class="w-unused">not used</mark></div><p>{spans}</p></div>
          {(found.unused.length > 0 || found.notes.length > 0) && <div class="warnbox small" data-testid="brief-notes">
            {found.unused.length > 0 && <div><b>Not used:</b> {found.unused.slice(0, 40).join(', ')}{found.unused.length > 40 ? ` and ${found.unused.length - 40} more` : ''}. If one is your name for something, <button class="small" onClick={() => { save(); navigate({ screen: 'library', libSection: 'advisor', advKind: 'word' }); }}>add it to your own words</button></div>}
            {found.notes.length > 0 && <ul>{found.notes.map((n) => <li>{n}</li>)}</ul>}</div>}
          <h3>Equipment found</h3>
          {!items.length && <p class="muted">None. Use names such as pump, blower, mixer, valve or level transmitter.</p>}
          {items.length > 0 && <div class="table-wrap"><table class="rowtable small brief-table" data-testid="brief-items">
            <thead><tr><th>Add</th><th>Qty</th><th>Standby</th><th>Type</th><th>Motor kW</th><th>From your words</th></tr></thead>
            <tbody>{items.map((x, i) => {
              const t = d.types.find((k) => k.id === x.typeId), motor = t?.category === 'motor';
              return (
                <tr class={x.off ? 'skipped' : ''}>
                  <td><input type="checkbox" checked={!x.off} onChange={(e) => set(i, { off: !e.currentTarget.checked })} aria-label={`Add ${x.source}`} /></td>
                  <td><NumInput class="narrow" value={x.qty} onCommit={(v) => { const q = Math.min(200, Math.max(1, Math.round(v || 1))); set(i, { qty: q, standby: Math.min(x.standby || 0, q) }); }} aria-label="Quantity" /></td>
                  <td>{motor && <NumInput class="narrow" value={x.standby} onCommit={(v) => set(i, { standby: Math.min(x.qty, Math.max(0, Math.round(v || 0))) })} aria-label="Of which standby" />}</td>
                  <td>{x.panel ? <>Control panel <div class="muted">The list starts with one, so only further panels are added</div></> : <select value={x.typeId} onChange={(e) => { const id = e.currentTarget.value; set(i, { typeId: id, phases: d.types.find((k) => k.id === id)?.phases || 3 }); }} aria-label="Type">{CATEGORIES.filter((c) => c.id !== 'panel').map((c) => <optgroup label={c.name}>{d.types.filter((k) => k.category === c.id).map((k) => <option value={k.id}>{k.name}</option>)}</optgroup>)}</select>}</td>
                  <td>{motor && <NumInput class="narrow" value={x.kW} onCommit={(v) => set(i, { kW: v })} aria-label="Motor kW" />}</td>
                  <td>"{x.source}"{x.ex && <span class="tag changed">hazardous area</span>}{[...(x.notes || []), ...(extra[i] ? [extra[i]] : [])].map((n) => <div class="warn">{n}</div>)}</td>
                </tr>);
            })}</tbody></table></div>}
          {answers.length > 0 && <><h3>Answers found</h3><ul class="plainlist brief-answers" data-testid="brief-answers">{answers.map((x, i) => (
            <li><label class="row small"><input type="checkbox" checked={!x.off} onChange={(e) => setEdits({ ...edits, [`a${i}`]: { off: !e.currentTarget.checked } })} /> <span><b>{QUESTIONS.find((q) => q.key === x.key).short}: {nameOf(x)}</b> <span class="muted">from "{x.text}"</span>{shown(x.key) && shown(x.key) !== nameOf(x) && <span class="warn"> replaces your answer {shown(x.key)}</span>}{x.note && <span class="warn"> {x.note}</span>}</span></label></li>))}</ul></>}
          <div class="row wrap">
            <button class="primary" disabled={!on.length && !picked.length} onClick={add} data-testid="brief-add">{again ? 'Add again…' : `Add ${rows} item(s)${picked.length ? ` and ${picked.length} answer(s)` : ''}`}</button>
            {again && <span class="small muted">This text is already in the equipment list.</span>}
          </div>
        </>)}
    </>
  );
}
