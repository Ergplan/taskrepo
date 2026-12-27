'use client';
import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { fromDxf, fromKml, type Pt } from '../../../lib/studio';

type Pic = { data: string; w: number; h: number };
const post = async (body: unknown) => {
  const res = await fetch('/api/projects/land', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const out = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
  return res.ok && out.ok ? '' : out.error ?? 'The land could not be saved.';
};

// Three ways to give a design its land: a KML or DXF file (read here in the browser, so its size does not matter),
// or a picture of the land on which the person marks the boundary and one distance they know.
export function LandTools({ siteId, designId }: { siteId: string; designId: string }) {
  const router = useRouter();
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [unit, setUnit] = useState('1');
  const [pic, setPic] = useState<Pic | null>(null);
  const [mode, setMode] = useState<'edge' | 'scale'>('edge');
  const [edge, setEdge] = useState<Pt[]>([]);
  const [rule, setRule] = useState<Pt[]>([]);
  const [metres, setMetres] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const done = async (error: string) => {
    setBusy(false);
    setMsg(error);
    if (!error) { setPic(null); setEdge([]); setRule([]); router.refresh(); }
  };

  async function file(f: File | undefined) {
    if (!f) return;
    setMsg('');
    const name = f.name.toLowerCase();
    if (/\.(jpe?g|png)$/.test(name)) return picture(f);
    if (name.endsWith('.dwg')) return setMsg('A DWG drawing cannot be read directly. In AutoCAD, save it as DXF (Save As, AutoCAD DXF) and choose that file.');
    setBusy(true);
    const text = await f.text();
    if (name.endsWith('.kml')) {
      const got = fromKml(text);
      if (!got) return done('No outline was found in that KML file. It needs a polygon drawn around the land.');
      return done(await post({ site: siteId, design: designId, source: 'kml', points: got.points, lat: got.lat, lon: got.lon }));
    }
    if (name.endsWith('.dxf')) {
      const got = fromDxf(text, Number(unit));
      if (!got) return done('No closed outline was found in that DXF file. The boundary must be a closed polyline.');
      return done(await post({ site: siteId, design: designId, source: 'dxf', points: got.points }));
    }
    done('Choose a KML file, a DXF file, or a JPEG or PNG picture of the land.');
  }
  // The picture is reduced to at most 1,400 pixels a side before it is kept, so a large scan becomes a small file.
  function picture(f: File) {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, 1400 / Math.max(img.width, img.height));
      const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(img.width * k), height: Math.round(img.height * k) });
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      setPic({ data: canvas.toDataURL('image/jpeg', 0.8), w: canvas.width, h: canvas.height });
      setEdge([]); setRule([]); setMode('edge');
      URL.revokeObjectURL(img.src);
    };
    img.onerror = () => setMsg('That picture could not be opened.');
    img.src = URL.createObjectURL(f);
  }
  function click(e: React.MouseEvent) {
    if (!pic || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const p: Pt = [Math.round(((e.clientX - r.left) / r.width) * pic.w), Math.round(((e.clientY - r.top) / r.height) * pic.h)];
    if (mode === 'edge') setEdge((all) => [...all, p]);
    else setRule((all) => (all.length >= 2 ? [p] : [...all, p]));
  }
  async function save() {
    if (!pic) return;
    const len = Number(metres);
    if (edge.length < 3) return setMsg('Mark at least three corners of the boundary.');
    if (rule.length < 2 || !(len > 0)) return setMsg('Mark the two ends of a distance you know, and type its length in metres.');
    const px = Math.hypot(rule[1][0] - rule[0][0], rule[1][1] - rule[0][1]);
    if (px < 5) return setMsg('The two ends of the known distance are too close together.');
    const m = len / px;
    setBusy(true);
    done(await post({ site: siteId, design: designId, source: 'image', points: edge.map(([x, y]) => [x * m, -y * m]), image: { data: pic.data, w: pic.w, h: pic.h, mPerPx: m } }));
  }
  const dots = (pts: Pt[]) => pts.map(([x, y]) => `${x},${y}`).join(' ');
  return (
    <div className="ps-land">
      <div className="ps-up">
        <label>KML, DXF, or a picture of the land<input type="file" accept=".kml,.dxf,.dwg,.jpg,.jpeg,.png,image/jpeg,image/png" disabled={busy} onChange={(e) => { file(e.target.files?.[0]); e.target.value = ''; }} /></label>
        <label>Units of a DXF drawing
          <select value={unit} onChange={(e) => setUnit(e.target.value)}><option value="1">Metres</option><option value="0.001">Millimetres</option><option value="0.3048">Feet</option></select>
        </label>
      </div>
      {pic && (
        <div className="ps-mark">
          <p className="meta">Click the corners of the land in order. Then choose Known distance, click its two ends, and type its length.</p>
          <div className="ps-up">
            <div className="seg" role="group" aria-label="What a click marks">
              <button type="button" aria-pressed={mode === 'edge'} onClick={() => setMode('edge')}>Boundary, {edge.length} {edge.length === 1 ? 'corner' : 'corners'}</button>
              <button type="button" aria-pressed={mode === 'scale'} onClick={() => setMode('scale')}>Known distance</button>
            </div>
            <label>Its length, metres<input type="number" min="1" step="any" value={metres} onChange={(e) => setMetres(e.target.value)} /></label>
            <button type="button" className="btn sm" onClick={() => (mode === 'edge' ? setEdge((a) => a.slice(0, -1)) : setRule([]))}>Undo</button>
            <button type="button" className="btn accent sm" onClick={save} disabled={busy}>{busy ? 'Saving…' : 'Save outline'}</button>
            <button type="button" className="btn ghost sm" onClick={() => setPic(null)}>Cancel</button>
          </div>
          <div className="ps-pic" ref={box} onClick={click}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={pic.data} alt="The land picture being marked" />
            <svg viewBox={`0 0 ${pic.w} ${pic.h}`} aria-hidden="true">
              {edge.length > 1 && <polygon points={dots(edge)} />}
              {edge.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={pic.w / 160} />)}
              {rule.length === 2 && <line x1={rule[0][0]} y1={rule[0][1]} x2={rule[1][0]} y2={rule[1][1]} />}
              {rule.map(([x, y], i) => <circle key={i} className="r" cx={x} cy={y} r={pic.w / 160} />)}
            </svg>
          </div>
        </div>
      )}
      {msg && <p className="notice bad" role="alert">{msg}</p>}
    </div>
  );
}
