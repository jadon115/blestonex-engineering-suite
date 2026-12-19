// Branding: company profiles (issuing parties). Each project picks one and keeps its own copy,
// so editing a profile here never changes a project or an issued as-built until you update that project's copy.
import { useEffect, useState } from 'preact/hooks';
import { libCommit } from '../libstate.js';
import { newLibId } from '../../library/model.js';
import { putFile, getFile, toast } from '../state.js';
import { pickFiles } from '../../storage/besfile.js';
import { confirmBox } from '../common.jsx';


export function Branding({ store }) {
  const lib = store.lib;
  const list = [...lib.parties.values()].sort((a, b) => a.name.localeCompare(b.name));
  const [selId, setSelId] = useState(list[0]?.id || null);
  const sel = selId ? lib.parties.get(selId) : null;
  const add = () => {
    const p = { id: newLibId('party'), name: 'NEW COMPANY LTD', regLine: '', address: '', website: '', logo: null, colours: { primary: '#1f3a5f', accent: '' }, docNumberPattern: '', people: [] };
    libCommit('New company profile', [{ coll: 'parties', id: p.id, value: p }]);
    setSelId(p.id);
  };
  return (
    <div class="lib-split wide-editor">
      <section class="lib-list">
        <div class="row"><h3 class="grow">Company profiles</h3><button class="primary" onClick={add} data-testid="add-party">Add a company</button></div>
        <p class="small muted">The issuing party's logo and details go on the side panel and on re-branded pages. Each project chooses its profile and keeps a copy; issued drawings never change when you edit a profile here.</p>
        <ul class="plainlist" data-testid="party-list">
          {list.map((p) => <li><button class={`listbtn ${p.id === selId ? 'on' : ''}`} onClick={() => setSelId(p.id)}>
            <span class="row"><span class="swatch" style={{ background: p.colours?.primary }} /><span class="swatch" style={{ background: p.colours?.accent || p.colours?.primary }} /><b>{p.name}</b></span>
            <small class="muted">{p.website || p.regLine || ''}</small></button></li>)}
        </ul>
      </section>
      <section class="lib-editor">{sel ? <PartyEditor key={sel.id} party={sel} onDeleted={() => setSelId(null)} /> : <p class="muted">Pick a company profile.</p>}</section>
    </div>
  );
}

function LogoPreview({ logo }) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let u = null;
    if (logo?.fileId && (logo.kind === 'png' || logo.kind === 'jpg')) getFile(logo.fileId).then((b) => { if (b) { u = URL.createObjectURL(new Blob([b], { type: logo.kind === 'png' ? 'image/png' : 'image/jpeg' })); setUrl(u); } }).catch(() => {});
    return () => { if (u) URL.revokeObjectURL(u); setUrl(null); };
  }, [logo?.fileId]);
  if (logo?.kind === 'builtin-pdf') return <img class="logo-preview" src={`${import.meta.env.BASE_URL}static/blestonex-logo.svg`} alt="Built-in logo" />;
  if (url) return <img class="logo-preview" src={url} alt="Logo" />;
  if (logo?.kind === 'pdf') return <span class="small">PDF logo loaded (first page is used)</span>;
  return <span class="small muted">No logo</span>;
}

function PartyEditor({ party, onDeleted }) {
  const [d, setD] = useState(structuredClone(party));
  useEffect(() => setD(structuredClone(party)), [party]);
  const dirty = JSON.stringify(d) !== JSON.stringify(party);
  const upd = (patch) => setD({ ...d, ...patch });
  const save = () => { libCommit(`Profile ${d.name}`, [{ coll: 'parties', id: d.id, value: { ...d, name: d.name.trim() || party.name } }]); toast('Company profile saved. Projects using it can update their copy from the Project tab.', 'ok'); };
  const uploadLogo = async () => {
    const [f] = await pickFiles({ accept: '.png,.jpg,.jpeg,.pdf' });
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const kind = bytes[0] === 0x89 ? 'png' : bytes[0] === 0xff ? 'jpg' : bytes[0] === 0x25 ? 'pdf' : null;
    if (!kind) { toast('Logo must be PNG, JPG or PDF', 'error'); return; }
    const { id } = await putFile(bytes);
    upd({ logo: { kind, fileId: id } });
  };
  const del = async () => {
    if (!(await confirmBox({ title: 'Delete company profile', message: `Delete "${party.name}" from the library? Projects keep their own copy.`, okLabel: 'Delete', danger: true }))) return;
    libCommit('Delete profile', [{ coll: 'parties', id: party.id, value: null }]);
    onDeleted();
  };
  const people = d.people || [];
  const setPerson = (i, k, v) => { const p = structuredClone(people); p[i][k] = v; upd({ people: p }); };
  return (
    <div class="party-editor" data-testid="party-editor">
      <div class="grid2">
        <label class="field span2"><span>Company name (as on drawings)</span><input value={d.name} onInput={(e) => upd({ name: e.currentTarget.value })} aria-label="Company name" /></label>
        <label class="field"><span>Registration line</span><input value={d.regLine || ''} placeholder="RC 1234567" onInput={(e) => upd({ regLine: e.currentTarget.value })} /></label>
        <label class="field"><span>Website</span><input value={d.website || ''} onInput={(e) => upd({ website: e.currentTarget.value })} /></label>
        <label class="field span2"><span>Address (used on re-branded title blocks, not on the side panel)</span><textarea rows={2} value={d.address || ''} onInput={(e) => upd({ address: e.currentTarget.value })} /></label>
        <label class="field"><span>Main colour</span><input type="color" value={d.colours?.primary || '#006633'} onInput={(e) => upd({ colours: { ...d.colours, primary: e.currentTarget.value } })} /></label>
        <label class="field"><span><input type="checkbox" checked={!!d.colours?.accent} onChange={(e) => upd({ colours: { ...d.colours, accent: e.currentTarget.checked ? '#D4AF37' : '' } })} /> Accent colour (gold AS-BUILT band; off = band in main colour)</span>{d.colours?.accent && <input type="color" value={d.colours.accent} onInput={(e) => upd({ colours: { ...d.colours, accent: e.currentTarget.value } })} />}</label>
        <label class="field"><span>Document number pattern</span><input value={d.docNumberPattern || ''} placeholder="e.g. {project}-{discipline}-{seq}" onInput={(e) => upd({ docNumberPattern: e.currentTarget.value })} /><small class="hint">Kept for later modules; Redline keeps the client's numbers.</small></label>
        <div class="field span2"><span>Logo</span><div class="row"><LogoPreview logo={d.logo} /><button class="small" onClick={uploadLogo}>Upload PNG, JPG or PDF…</button>{d.logo && d.logo.kind !== 'builtin-pdf' && <button class="small ghost" onClick={() => upd({ logo: null })}>Remove</button>}</div></div>
      </div>
      <h4>People (drawn by, checked by lists)</h4>
      <table class="rowtable"><thead><tr><th>Name</th><th>Initials</th><th>Role</th><th /></tr></thead>
        <tbody>{people.map((p, i) => <tr><td><input value={p.name} onInput={(e) => setPerson(i, 'name', e.currentTarget.value)} /></td><td><input class="narrow" value={p.initials} onInput={(e) => setPerson(i, 'initials', e.currentTarget.value)} /></td><td><input value={p.role} onInput={(e) => setPerson(i, 'role', e.currentTarget.value)} /></td><td><button class="icon small" onClick={() => upd({ people: people.filter((_, j) => j !== i) })}>×</button></td></tr>)}</tbody>
        <tfoot><tr><td colSpan={4}><button class="small" onClick={() => upd({ people: [...people, { name: '', initials: '', role: '' }] })}>Add person</button></td></tr></tfoot></table>
      <div class="row">
        <button class="primary" disabled={!dirty} onClick={save} data-testid="save-party">Save profile</button>
        {dirty && <button onClick={() => setD(structuredClone(party))}>Discard changes</button>}
        <span class="grow" />
        <button class="danger ghost" onClick={del}>Delete profile</button>
      </div>
    </div>
  );
}
