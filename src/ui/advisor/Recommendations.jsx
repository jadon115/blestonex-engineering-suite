// What the rules suggest, why, and the engineer's own choice on top.
import { useState } from 'preact/hooks';
import { TextInput } from '../common.jsx';
import { NumInput, Money } from '../library/bits.jsx';
import { ItemSelect } from '../panel/Panel.jsx';
import { keepParts } from '../../advisor/model.js';
import { GROUPS, freeze } from '../../advisor/derive.js';
import { incompleteText } from '../../advisor/sheets.js';
import { formatNGN } from '../../library/pricing.js';
import { Errors, RulesUsed, goAdvisor } from './Advisor.jsx';

export function RecommendationsStep({ project, a, d, lib, version, edit }) {
  const [open, setOpen] = useState('');
  const choose = (key, fn) => edit((x, p) => { const c = { ...(x.choices[key] || {}) }; fn(c, x, p); for (const k of Object.keys(c)) if (c[k] === undefined || c[k] === null || c[k] === '') delete c[k]; if (Object.keys(c).length) x.choices[key] = c; else delete x.choices[key]; });
  const priceOf = new Map(d.boq.lines.filter((l) => l.itemId).map((l) => [l.itemId, l.unitPrice]));
  const missing = incompleteText(d);
  return (
    <>
      <div class="row wrap"><h2 class="grow">Recommendations <span class="small muted">{d.lines.length} line(s)</span></h2>
        <button class="primary" onClick={() => goAdvisor('estimate')} data-testid="to-estimate">Next: BOQ and issue →</button></div>
      <p class="hint">Press "Why" to see the working, the rule, and other parts that fit, and to choose your own. A line without a part shows the specification to buy to. BES never makes up a part number.</p>
      <Errors d={d} />
      {d.conflicts.length > 0 && <div class="warnbox small" data-testid="conflicts"><b>Two rules decide the same thing. Choose one.</b>
        {d.conflicts.map((c) => <label class="row wrap">{c.tag}, {c.role}: <select value={c.chosen} onChange={(e) => { const v = e.currentTarget.value; edit((x) => { if (v) x.conflicts[c.key] = v; else delete x.conflicts[c.key]; }); }} aria-label={`Rule for ${c.tag}, ${c.role}`}><option value="">(choose)</option>{c.rules.map((r) => <option value={r.id}>{r.name}</option>)}</select></label>)}</div>}
      <p data-testid="rec-total"><b>{missing ? 'Incomplete total' : 'Total'}: {formatNGN(d.boq.total)}</b>{missing && <span class="small warn"> {missing}</span>}</p>
      <div class="table-wrap">
        <table class="rowtable rec-table" data-testid="rec-table">
          <thead><tr><th>Function</th><th class="num">Qty</th><th>Part or specification</th><th class="num">Unit price</th><th>Reason</th><th /></tr></thead>
          <tbody>{GROUPS.map((g) => { const list = d.lines.filter((l) => l.group === g); return list.length > 0 && (
            <>
              <tr class="rec-group"><th colSpan={6}>{g}</th></tr>
              {list.map((l) => (
                <>
                  <tr key={l.key} data-key={l.key} class={l.skip ? 'skipped' : ''}>
                    <td><b>{l.fn}</b></td>
                    <td class="num">{l.qty}{l.qtyOpen ? ' ?' : ''}</td>
                    <td>{l.item ? <><b class="nowrap">{l.item.manufacturer} {l.item.partNumber}</b><div class="small muted">{l.item.description}</div></> : <><span class="tag changed">no part yet</span> <span>{l.spec}</span></>}
                      {l.chosen && <span class="tag">your choice</span>}{l.locked && <span class="tag new">locked</span>}{l.skip && <span class="tag unchanged">not needed: {l.skip}</span>}{l.bad && <div class="err small">{l.bad}</div>}</td>
                    <td class="num">{l.item && <Money v={priceOf.get(l.item.id)} unpriced="no price" />}</td>
                    <td class="small reason">{l.why}{l.hint && <div class="muted">{l.hint}</div>}</td>
                    <td><button class="small" aria-expanded={open === l.key} onClick={() => setOpen(open === l.key ? '' : l.key)} data-testid="why">{open === l.key ? 'Close' : 'Why'}</button></td>
                  </tr>
                  {open === l.key && <tr class="details"><td colSpan={6}><Why l={l} a={a} project={project} lib={lib} choose={(fn) => choose(l.key, fn)} edit={edit} /></td></tr>}
                </>
              ))}
            </>); })}</tbody>
        </table>
      </div>
      {!d.lines.length && <p class="muted">Nothing to recommend yet. Add equipment first.</p>}
      {(d.open.length > 0 || d.advice.length > 0) && <div class="card small" data-testid="open-points"><h4>Open points</h4><ul>{d.open.map((t) => <li>{t}</li>)}{d.advice.map((x) => <li>{x.text} <span class="muted">({x.tags.slice(0, 6).join(', ')}{x.tags.length > 6 ? ` +${x.tags.length - 6}` : ''})</span></li>)}</ul></div>}
      <RulesUsed project={project} lib={lib} version={version} edit={edit} />
    </>
  );
}

function Why({ l, a, project, lib, choose, edit }) {
  const [reason, setReason] = useState(l.skip || '');
  const [all, setAll] = useState(false);
  const ch = a.choices[l.key] || {};
  const use = (itemId) => choose((c, x, p) => { c.itemId = itemId; if (itemId) keepParts(p, lib, [itemId]); });
  return (
    <div class="why way-details" data-testid="why-panel">
      <div class="why-cols">
        <div>
          <h4>Working</h4>
          {l.work?.length > 0 && <table class="small working"><tbody>{l.work.map(([k, v]) => <tr><td>{k}</td><td class="num"><b>{v}</b></td></tr>)}</tbody></table>}
          <p class="small">{l.why}. {l.hint}</p>
          {l.notes.length > 0 && <ul class="small">{l.notes.map((n) => <li>{n}</li>)}</ul>}
          {l.tags.length > 0 && <p class="small">For: {l.tags.join(', ')}</p>}
          <p class="small muted">Specification: {l.spec}</p>
          <p class="small muted">Rule: {l.ruleName}, {l.ruleStatus === 'reviewed' ? 'reviewed by you' : 'came with BES, not reviewed by you yet'}{l.source && `. Source: ${l.source}`}</p>
        </div>
        <div>
          <h4>Your choice</h4>
          {l.locked ? <p class="small">This line is locked, so changes elsewhere do not move it. <button class="small" onClick={() => choose((c) => { delete c.locked; })} data-testid="unlock">Unlock</button></p> : (
            <>
              <label class="field"><span>Part from the Catalogue</span><ItemSelect lib={lib} project={project} categories={all ? undefined : [l.category]} value={ch.itemId || ''} onChange={use} label="Part from the Catalogue" data-testid="choose-part" /></label>
              <label class="row small"><input type="checkbox" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} /> show parts of every category</label>
              <label class="field"><span>Quantity (BES suggests {l.suggestedQty})</span><NumInput value={ch.qty ?? null} placeholder={String(l.suggestedQty)} onCommit={(v) => choose((c) => { c.qty = v !== null && v >= 0 ? v : undefined; })} aria-label="Quantity" data-testid="choose-qty" /></label>
              <div class="row wrap">
                {(ch.itemId || ch.qty !== undefined) && <button class="small" onClick={() => choose((c) => { delete c.itemId; delete c.qty; })} data-testid="use-suggestion">Back to the suggestion</button>}
                <button class="small" onClick={() => choose((c, x, p) => { c.locked = freeze(l); if (l.item) keepParts(p, lib, [l.item.id]); })} title="Keep this line as it is, whatever changes" data-testid="lock">Lock this line</button>
              </div>
            </>)}
          {l.skip ? <p class="small">Marked not needed: {l.skip}. <button class="small" onClick={() => choose((c) => { delete c.skip; })} data-testid="need-again">Needed after all</button></p>
            : <div class="row wrap"><input value={reason} placeholder="Why it is not needed" onInput={(e) => setReason(e.currentTarget.value)} aria-label="Why it is not needed" data-testid="skip-reason" /><button class="small" disabled={!reason.trim()} onClick={() => choose((c) => { c.skip = reason.trim(); })} data-testid="skip">Not needed</button></div>}
        </div>
        <div>
          <h4>Other options</h4>
          {!l.alternatives.length && <p class="small muted">{l.item ? 'No other part in the Library fits.' : 'No part in the Library fits this specification. Add it in Library, Catalogue, with its technical data.'}</p>}
          <ul class="plainlist small">{l.alternatives.map((x) => <li class="alt"><div class="grow"><b>{x.title}</b><div class="muted">{x.text}</div></div>
            {!l.locked && <button class="small" onClick={() => (x.platformId ? edit((q) => { q.answers.platform = x.platformId; }) : use(x.itemId))}>{x.platformId ? 'Use platform' : 'Use'}</button>}</li>)}</ul>
        </div>
      </div>
    </div>
  );
}
