'use client';
import { useState } from 'react';
import type { Issuer, Signatory } from '../../lib/proposals';
import { saveIssuer } from './actions';
import { Lines } from './editor';

// Letterheads: one card per company that issues proposals, all fields editable by admins.
export function Letterheads({ initial }: { initial: Issuer[] }) {
  return (
    <div className="pr-libpage">
      {initial.map((h) => <Head key={h.id} initial={h} />)}
    </div>
  );
}

function Head({ initial }: { initial: Issuer }) {
  const [h, setH] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const set = (patch: Partial<Issuer>) => { setH((x) => ({ ...x, ...patch })); setMsg(null); };
  const setSig = (k: number, patch: Partial<Signatory>) => set({ signatories: h.signatories.map((s, j) => (j === k ? { ...s, ...patch } : s)) });
  const pickLogo = (file?: File) => {
    if (!file) return;
    if (!/^image\/(png|jpeg)$/.test(file.type) || file.size > 300_000) return setMsg({ good: false, text: 'Choose a PNG or JPEG logo under 300 KB.' });
    const r = new FileReader();
    r.onload = () => set({ logo: String(r.result) });
    r.readAsDataURL(file);
  };
  const submit = async () => {
    setBusy(true);
    const res = await saveIssuer(h as unknown as Record<string, unknown>);
    setBusy(false);
    setMsg(res.ok ? { good: true, text: 'Saved. New downloads use this letterhead.' } : { good: false, text: res.error });
  };
  return (
    <form className="glass pr-card pr-headform" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      <div className="pr-logo" style={{ borderColor: `#${h.accent}` }}>
        {h.logo ? <img src={h.logo} alt={`${h.short} logo`} /> : <span style={{ color: `#${h.accent}` }}>{h.short}</span>}
        <small>{h.tagline}</small>
      </div>
      <div className="pr-grid2">
        <label>Logo (PNG or JPEG)<input type="file" accept="image/png,image/jpeg" onChange={(e) => pickLogo(e.target.files?.[0])} /></label>
        {h.logo && <button type="button" className="btn ghost sm pr-self-end" onClick={() => set({ logo: '' })}>Use the name instead of a logo</button>}
      </div>
      <div className="pr-grid3">
        <label>Short name<input value={h.short} onChange={(e) => set({ short: e.target.value })} /></label>
        <label>Legal name<input value={h.legal} onChange={(e) => set({ legal: e.target.value })} required /></label>
        <label>Tagline<input value={h.tagline} onChange={(e) => set({ tagline: e.target.value })} /></label>
        <label>Website<input value={h.web} onChange={(e) => set({ web: e.target.value })} /></label>
        <label>Email<input value={h.email} onChange={(e) => set({ email: e.target.value })} /></label>
        <label>Office phone (foot of every page)<input value={h.phone ?? ''} onChange={(e) => set({ phone: e.target.value })} /></label>
        <label>Colour<input type="color" value={`#${h.accent}`} onChange={(e) => set({ accent: e.target.value.slice(1) })} /></label>
        <label>Reference prefix<input value={h.refPrefix} onChange={(e) => set({ refPrefix: e.target.value })} /></label>
      </div>
      <label>Address<input value={h.address} onChange={(e) => set({ address: e.target.value })} placeholder="Registered office, shown at the end of the proposal" /></label>
      <fieldset className="pr-lines">
        <legend>Signatories</legend>
        {h.signatories.map((s, k) => (
          <div key={k} className="pr-sig">
            <input aria-label="Role" placeholder="Role, e.g. Power · Trading" value={s.role} onChange={(e) => setSig(k, { role: e.target.value })} />
            <input aria-label="Name" placeholder="Name" value={s.name} onChange={(e) => setSig(k, { name: e.target.value })} />
            <input aria-label="Phone" placeholder="Phone" value={s.phone} onChange={(e) => setSig(k, { phone: e.target.value })} />
            <input aria-label="Email" placeholder="Email" value={s.email} onChange={(e) => setSig(k, { email: e.target.value })} />
            <button type="button" className="btn ghost sm" onClick={() => set({ signatories: h.signatories.filter((_, j) => j !== k) })} aria-label={`Remove ${s.name || 'signatory'}`}>✕</button>
          </div>
        ))}
        {h.signatories.length < 4 && <button type="button" className="btn sm" onClick={() => set({ signatories: [...h.signatories, { role: '', name: '', phone: '', email: '' }] })}>Add a signatory</button>}
      </fieldset>
      <Lines label="Why us (new proposals start with these)" value={h.why} set={(why) => set({ why })} />
      <Lines label="Standard terms ({client} is replaced with the client's name)" value={h.terms} set={(terms) => set({ terms })} />
      <fieldset className="pr-lines">
        <legend>References</legend>
        {h.references.map((r, k) => (
          <div key={k} className="pr-line">
            <input aria-label="Category" value={r.category} onChange={(e) => set({ references: h.references.map((x, j) => (j === k ? { ...x, category: e.target.value } : x)) })} placeholder="Category" />
            <textarea aria-label="Organisations" rows={2} value={r.orgs} onChange={(e) => set({ references: h.references.map((x, j) => (j === k ? { ...x, orgs: e.target.value } : x)) })} />
            <button type="button" className="btn ghost sm" onClick={() => set({ references: h.references.filter((_, j) => j !== k) })} aria-label={`Remove ${r.category || 'reference'}`}>✕</button>
          </div>
        ))}
        <button type="button" className="btn sm" onClick={() => set({ references: [...h.references, { category: '', orgs: '' }] })}>Add</button>
        <label>Note under the references<textarea rows={2} value={h.referencesNote} onChange={(e) => set({ referencesNote: e.target.value })} /></label>
      </fieldset>
      {msg && <p className={`notice ${msg.good ? 'good' : 'bad'}`} role="status">{msg.text}</p>}
      <div className="pr-actions">
        <button className="btn accent" disabled={busy}>{busy ? 'Saving…' : `Save ${h.short}`}</button>
        <button type="button" className="btn ghost" onClick={() => { setH(initial); setMsg(null); }}>Cancel changes</button>
      </div>
    </form>
  );
}
