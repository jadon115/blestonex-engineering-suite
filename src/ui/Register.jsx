// Change register: every change across all sheets.
import { useState } from 'preact/hooks';
import { useApp, commit, setUi, navigate } from './state.js';
import { locationOf, changeKind, formatDate } from '../core/model.js';
import { markCentre } from '../core/marks.js';
import { TextInput } from './common.jsx';
import { downloadBytes } from '../storage/besfile.js';
import { sheetLabel } from '../export/issue.js';

const STATUS = { marked: 'Marked on site', verified: 'Verified', incorporated: 'Incorporated' };

export function rows(project) {
  return project.changes.slice().sort((a, b) => a.number - b.number).map((c) => {
    const sheet = project.sheets.find((s) => s.id === c.sheetId);
    const cloud = project.marks.find((m) => m.changeId === c.id && m.tool === 'cloud');
    const rev = project.revisions.find((r) => r.id === c.revisionId);
    return { c, sheet, cloud, rev, location: sheet ? (cloud ? locationOf(sheet, markCentre(cloud).x) : locationOf(sheet, -1)) : '', kind: changeKind(project, c.id) };
  });
}

function csvCell(v) {
  const s = String(v ?? '');
  return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function registerCsv(project) {
  const head = ['Change', 'Location', 'Sheet', 'Title', 'Type', 'Description', 'Status', 'By', 'Date', 'Revision'];
  const lines = [head.join(',')];
  for (const r of rows(project)) {
    lines.push([r.c.number, r.location, r.sheet ? sheetLabel(r.sheet) : '', r.sheet?.title, r.kind, r.c.description, STATUS[r.c.status] || r.c.status, r.c.by, formatDate(r.c.date), r.rev?.code || 'pending'].map(csvCell).join(','));
  }
  return '\ufeff' + lines.join('\r\n'); // BOM so Excel reads UTF-8
}

export function Register() {
  const project = useApp((s) => s.project);
  const [filter, setFilter] = useState('pending');
  const list = rows(project).filter((r) => filter === 'all' || !r.c.revisionId);
  const upd = (id, patch) => commit((p) => Object.assign(p.changes.find((c) => c.id === id), patch));
  return (
    <div class="page">
      <div class="row">
        <h2>Change register</h2>
        <span class="grow" />
        <div class="seg"><button class={filter === 'pending' ? 'on' : ''} onClick={() => setFilter('pending')}>Not yet issued</button><button class={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>All</button></div>
        <button onClick={() => downloadBytes(new TextEncoder().encode(registerCsv(project)), `${project.meta.number || 'project'}_change-register.csv`, 'text/csv')}>Export CSV</button>
      </div>
      {!list.length && <p class="muted">No changes {filter === 'pending' ? 'waiting to be issued' : 'yet'}. Draw a revision cloud on a sheet to start one.</p>}
      {list.length > 0 && (
        <div class="table-wrap">
          <table class="register">
            <thead><tr><th>#</th><th>Location</th><th>Type</th><th>Description</th><th>Status</th><th>By</th><th>Date</th><th>Rev</th><th /></tr></thead>
            <tbody>
              {list.map(({ c, sheet, cloud, rev, location, kind }) => (
                <tr class={!c.description?.trim() && !rev ? 'needs' : ''}>
                  <td><b>{c.number}</b></td>
                  <td class="mono">{location}<div class="small muted">{sheet?.title}</div></td>
                  <td>{kind}</td>
                  <td class="desc">{rev ? c.description : <TextInput value={c.description} placeholder="Required before issue" onCommit={(v) => upd(c.id, { description: v })} />}</td>
                  <td>{rev ? STATUS[c.status] : <select value={c.status} onChange={(e) => upd(c.id, { status: e.currentTarget.value })}>{Object.entries(STATUS).filter(([k]) => k !== 'incorporated').map(([k, v]) => <option value={k}>{v}</option>)}</select>}</td>
                  <td>{rev ? c.by : <TextInput class="narrow" value={c.by} onCommit={(v) => upd(c.id, { by: v })} />}</td>
                  <td>{formatDate(c.date)}</td>
                  <td>{rev ? rev.code : <span class="muted">pending</span>}</td>
                  <td><button class="small" onClick={() => { setUi({ sheetId: c.sheetId, selection: cloud ? [cloud.id] : [], tool: 'select', draft: null }); navigate({ tab: 'markup' }); }}>Show</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
