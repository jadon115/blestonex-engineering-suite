// Project details and branding (issuing party) profiles.
import { useEffect, useState } from 'preact/hooks';
import { app, useApp, commit, putFile, getFile, loadParties, saveParties, toast } from './state.js';
import { TextInput, confirmBox } from './common.jsx';
import { newId } from '../core/model.js';
import { pickFiles } from '../storage/besfile.js';

export function ProjectSettings() {
  const project = useApp((s) => s.project);
  const meta = (k) => (v) => commit((p) => { p.meta[k] = v; });
  const [lib, setLib] = useState([]);
  useEffect(() => { loadParties().then(setLib); }, []);

  const party = project.parties.find((p) => p.id === project.meta.issuingPartyId);
  const choose = (id) => {
    const src = project.parties.find((p) => p.id === id) || lib.find((p) => p.id === id);
    if (!src) return;
    commit((p) => {
      if (!p.parties.some((x) => x.id === id)) p.parties.push(structuredClone(src));
      p.meta.issuingPartyId = id;
    });
  };
  const allParties = [...project.parties, ...lib.filter((l) => !project.parties.some((p) => p.id === l.id))];

  return (
    <div class="page">
      <h2>Project</h2>
      <section class="card">
        <div class="grid3">
          <label class="field"><span>Project number</span><TextInput value={project.meta.number} onCommit={meta('number')} /></label>
          <label class="field"><span>Project name</span><TextInput value={project.meta.name} onCommit={meta('name')} /></label>
          <label class="field"><span>Client ("Updated for" on the as-built)</span><TextInput value={project.meta.client} onCommit={meta('client')} /></label>
          <label class="field"><span>Site</span><TextInput value={project.meta.site} onCommit={meta('site')} /></label>
          <label class="field"><span>Your initials (marked by)</span><TextInput value={project.meta.markedBy} onCommit={meta('markedBy')} /></label>
        </div>
      </section>
      <section class="card">
        <h3>Issuing party (branding on this project)</h3>
        <p class="small muted">The company whose logo and details appear on the side panel and on re-branded pages. Branding is chosen per project; profiles are kept in your library.</p>
        <div class="row wrap">
          {allParties.map((p) => (
            <button class={`partycard ${project.meta.issuingPartyId === p.id ? 'on' : ''}`} onClick={() => choose(p.id)}>
              <span class="swatch" style={{ background: p.colours?.primary }} /><span class="swatch" style={{ background: p.colours?.accent || p.colours?.primary }} />
              <b>{p.name}</b><small>{p.website || p.regLine}</small>
            </button>
          ))}
        </div>
        {party && <PartyEditor party={party} onSaved={async (updated) => {
          commit((p) => { const i = p.parties.findIndex((x) => x.id === updated.id); p.parties[i] = updated; });
          const l = await loadParties();
          const i = l.findIndex((x) => x.id === updated.id);
          if (i >= 0) l[i] = updated; else l.push(updated);
          await saveParties(l); setLib(l);
        }} />}
        <button onClick={async () => {
          const np = { id: newId('party'), name: 'NEW COMPANY LTD', regLine: '', website: '', logo: null, colours: { primary: '#1f3a5f', accent: '' } };
          const l = [...(await loadParties()), np];
          await saveParties(l); setLib(l);
          commit((p) => { p.parties.push(np); p.meta.issuingPartyId = np.id; });
        }}>Add a company profile (e.g. a client contractor)</button>
      </section>
    </div>
  );
}

function PartyEditor({ party, onSaved }) {
  const [d, setD] = useState(party);
  useEffect(() => setD(party), [party.id]);
  const upd = (patch) => setD({ ...d, ...patch });
  const builtin = party.logo?.kind === 'builtin-pdf';
  const uploadLogo = async () => {
    const [f] = await pickFiles({ accept: '.png,.jpg,.jpeg,.pdf' });
    if (!f) return;
    const bytes = new Uint8Array(await f.arrayBuffer());
    const kind = bytes[0] === 0x89 ? 'png' : bytes[0] === 0xff ? 'jpg' : bytes[0] === 0x25 ? 'pdf' : null;
    if (!kind) { toast('Logo must be PNG, JPG or PDF', 'error'); return; }
    const { id } = await putFile(bytes);
    upd({ logo: { kind, fileId: id } });
    toast('Logo loaded. For a PDF logo the whole first page is used.', 'ok');
  };
  return (
    <div class="party-editor">
      <div class="grid3">
        <label class="field"><span>Company name</span><input value={d.name} onInput={(e) => upd({ name: e.currentTarget.value })} /></label>
        <label class="field"><span>Registration line</span><input value={d.regLine} placeholder="RC 1234567" onInput={(e) => upd({ regLine: e.currentTarget.value })} /></label>
        <label class="field"><span>Website</span><input value={d.website} onInput={(e) => upd({ website: e.currentTarget.value })} /></label>
        <label class="field"><span>Main colour</span><input type="color" value={d.colours?.primary || '#006633'} onInput={(e) => upd({ colours: { ...d.colours, primary: e.currentTarget.value } })} /></label>
        <label class="field"><span><input type="checkbox" checked={!!d.colours?.accent} onChange={(e) => upd({ colours: { ...d.colours, accent: e.currentTarget.checked ? '#D4AF37' : '' } })} /> Accent colour (AS-BUILT band)</span>{d.colours?.accent && <input type="color" value={d.colours.accent} onInput={(e) => upd({ colours: { ...d.colours, accent: e.currentTarget.value } })} />}</label>
        <div class="field"><span>Logo</span><div class="row">{builtin ? <span class="small">Built-in Blestonex logo (vector)</span> : d.logo ? <span class="small">{d.logo.kind.toUpperCase()} logo loaded</span> : <span class="small muted">none</span>}<button class="small" onClick={uploadLogo}>Upload…</button></div></div>
      </div>
      <button class="primary" onClick={() => { onSaved(d); toast('Company profile saved', 'ok'); }}>Save profile</button>
    </div>
  );
}
