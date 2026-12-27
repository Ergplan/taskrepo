import Link from 'next/link';
import { Cancel, Submit } from '../../client';
import { designsOf, gearList, type SDesign } from '../../../lib/site-studio';
import { runs, works } from '../../../lib/sites';
import { area, bounds, DEFAULTS, type Gear, iso, layout, type Layout, perimeter, POA_GAIN, type Pt, yieldOf } from '../../../lib/studio';
import { addDesign, landRect, removeDesign, removeGear, saveDesign, saveGear, shareDesign } from '../actions';
import { type Ctx, Empty, Ids, link, when } from './bits';
import { LandTools } from './land';

const n1 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 1 });
const n2 = (v: number) => v.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const n0 = (v: number) => Math.round(v).toLocaleString('en-IN');
const PARTS = [['land', 'Land'], ['modules', 'Solar modules'], ['inverters', 'Inverters'], ['bess', 'BESS'], ['grid', 'Capacity and substation'], ['yield', 'Yield and CUF']] as const;
const Check = ({ g }: { g: Gear }) => <span className={`chip ${g.verified ? 'good' : 'warn'}`}>{g.verified ? 'Checked against datasheet' : 'Not checked against a datasheet'}</span>;

// ---- the isometric drawing: the land, the blocks of modules, the inverter stations, the substation and the BESS yard.
// Each part is a link that opens its options. Heights and small equipment are drawn larger than life so they can be seen.
function Drawing({ c, d, l, part }: { c: Ctx; d: SDesign; l: Layout; part: string }) {
  const p = d.land.points;
  const b = bounds(p), span = Math.max(b.x1 - b.x0, b.y1 - b.y0);
  const roof = d.kind === 'roof';
  const H = roof ? Math.max(6, span * 0.14) : 0; // a roof sits on a building
  const s = (q: Pt) => `${q[0].toFixed(1)},${q[1].toFixed(1)}`;
  const flat = (pts: Pt[], z: number) => pts.map(([x, y]) => s(iso(x, y, z))).join(' ');
  const corners = [...p.map(([x, y]) => iso(x, y, 0)), ...p.map(([x, y]) => iso(x, y, H + span * 0.16))];
  const x0 = Math.min(...corners.map((q) => q[0])), x1 = Math.max(...corners.map((q) => q[0])), y0 = Math.min(...corners.map((q) => q[1])), y1 = Math.max(...corners.map((q) => q[1]));
  const pad = span * 0.05, sw = span / 500;
  const to = (key: string) => link(c.site, { tab: 'design', d: d.id, part: key });
  // A box standing on the ground: its top, and the two sides that face the viewer (south and east).
  const box = (cx: number, cy: number, w: number, h: number, z: number, up: number, cls: string, rows = 0) => {
    const ax = cx - w / 2, bx = cx + w / 2, ay = cy - h / 2, by = cy + h / 2, t = z + up;
    return (
      <g className={cls}>
        <polygon className="south" points={[iso(ax, ay, z), iso(bx, ay, z), iso(bx, ay, t), iso(ax, ay, t)].map(s).join(' ')} />
        <polygon className="east" points={[iso(bx, ay, z), iso(bx, by, z), iso(bx, by, t), iso(bx, ay, t)].map(s).join(' ')} />
        <polygon className="top" points={[iso(ax, ay, t), iso(bx, ay, t), iso(bx, by, t), iso(ax, by, t)].map(s).join(' ')} />
        {Array.from({ length: rows }, (_, i) => { const y = ay + ((i + 1) * h) / (rows + 1); return <line key={i} x1={iso(ax, y, t)[0]} y1={iso(ax, y, t)[1]} x2={iso(bx, y, t)[0]} y2={iso(bx, y, t)[1]} />; })}
      </g>
    );
  };
  const depth = (x: number, y: number) => iso(x, y)[1];
  const g = l.cells[0]?.size ?? 10, lift = Math.max(g * 0.12, span * 0.004); // the modules stand a little off the ground
  const byDepth = <T extends { x: number; y: number }>(list: T[]) => [...list].sort((a, z) => depth(a.x, a.y) - depth(z.x, z.y));
  const tall = Math.max(span * 0.035, g * 0.9);
  const gear: { z: number; el: React.ReactNode }[] = [];
  for (const [i, [x, y]] of l.stations.entries()) gear.push({ z: depth(x, y), el: <g key={`i${i}`}>{box(x, y, Math.max(g * 0.8, span * 0.012), Math.max(g * 0.8, span * 0.012), H + lift, tall * 0.7, `inv${part === 'inverters' ? ' on' : ''}`)}</g> });
  const yardBoxes = l.bess.n ? Math.min(l.bess.n, 40) : 0, yc = Math.max(1, Math.ceil(Math.sqrt(yardBoxes * 2))), yr = Math.ceil(yardBoxes / yc);
  const bessEls = Array.from({ length: yardBoxes }, (_, i) => ({ x: l.bess.x - l.bess.w / 2 + (((i % yc) + 0.5) * l.bess.w) / yc, y: l.bess.y + l.bess.h / 2 - ((Math.floor(i / yc) + 0.5) * l.bess.h) / yr }));
  const img = d.land.image;
  const C = Math.cos(Math.PI / 6), m = img?.mPerPx ?? 1;
  return (
    <div className="glass ps-iso">
      <svg viewBox={`${(x0 - pad).toFixed(1)} ${(y0 - pad).toFixed(1)} ${(x1 - x0 + 2 * pad).toFixed(1)} ${(y1 - y0 + 2 * pad).toFixed(1)}`} aria-label={`Isometric view of ${d.name}: ${n0(l.modules)} modules, ${l.inverters} inverters${l.bess.n ? `, ${l.bess.n} BESS containers` : ''}`} style={{ '--sw': sw } as React.CSSProperties}>
        <defs><clipPath id={`land-${d.id}`}><polygon points={flat(p, 0)} /></clipPath></defs>
        {roof && p.map(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return <polygon key={i} className="wall" points={[iso(x, y, 0), iso(u, v, 0), iso(u, v, H), iso(x, y, H)].map(s).join(' ')} />; })}
        <a href={to('land')} aria-label="The land"><title>{`${roof ? 'Roof' : 'Land'}: ${n2(l.area / 10000)} hectares. Click to change the land, setback and spacing.`}</title>
          <polygon className={`land${part === 'land' ? ' on' : ''}`} points={flat(p, H)} />
          {img && !roof && <g clipPath={`url(#land-${d.id})`}><image href={`/api/projects/land/${img.id}?site=${c.site.id}&design=${d.id}`} width={img.w} height={img.h} preserveAspectRatio="none" transform={`matrix(${C * m} ${0.5 * m} ${-C * m} ${0.5 * m} ${C * (img.origin[0] + img.origin[1])} ${0.5 * (img.origin[0] - img.origin[1])})`} opacity="0.85" /></g>}
          {l.spare.map((cell, i) => <polygon key={i} className="spare" points={flat([[cell.x - cell.size * 0.46, cell.y - cell.size * 0.46], [cell.x + cell.size * 0.46, cell.y - cell.size * 0.46], [cell.x + cell.size * 0.46, cell.y + cell.size * 0.46], [cell.x - cell.size * 0.46, cell.y + cell.size * 0.46]], H)} />)}
        </a>
        <a href={to('modules')} aria-label={`Solar modules: ${n0(l.modules)} modules, ${n1(l.dcMWp)} MWp`}><title>{`${n0(l.modules)} modules, ${n1(l.dcMWp)} MWp. Click to compare makes of module.`}</title>
          {byDepth(l.cells).map((cell, i) => <g key={i}>{box(cell.x, cell.y, g * 0.94, g * 0.94, H, lift, `mod${part === 'modules' ? ' on' : ''}`, g * 0.94 > span * 0.02 ? 2 : 0)}</g>)}
        </a>
        <a href={to('inverters')} aria-label={`Inverter stations: ${n0(l.inverters)} inverters`}><title>{`${n0(l.inverters)} inverters, ${n1(l.acMW)} MW AC. Click to compare makes of inverter.`}</title>{gear.sort((a, z) => a.z - z.z).map((t) => t.el)}</a>
        <a href={to('grid')} aria-label="Substation"><title>{`Substation, ${n1(l.acMW)} MW AC. Click for capacity and where it sits.`}</title>{box(l.sub.x, l.sub.y, l.sub.w, l.sub.h, H, tall, `sub${part === 'grid' ? ' on' : ''}`)}</a>
        {l.bess.n > 0 && (
          <a href={to('bess')} aria-label={`BESS yard: ${l.bess.n} containers`}><title>{`BESS: ${l.bess.n} containers, ${n1(l.bess.mwh)} MWh. Click to compare makes.`}</title>
            <polygon className="pad" points={flat([[l.bess.x - l.bess.w / 2, l.bess.y - l.bess.h / 2], [l.bess.x + l.bess.w / 2, l.bess.y - l.bess.h / 2], [l.bess.x + l.bess.w / 2, l.bess.y + l.bess.h / 2], [l.bess.x - l.bess.w / 2, l.bess.y + l.bess.h / 2]], H)} />
            {byDepth(bessEls).map((q, i) => <g key={i}>{box(q.x, q.y, (l.bess.w / yc) * 0.8, (l.bess.h / yr) * 0.7, H, tall * 0.45, `bess${part === 'bess' ? ' on' : ''}`)}</g>)}
          </a>
        )}
        <g className="north" transform={`translate(${(x1 - span * 0.14).toFixed(1)} ${(y0 + span * 0.1).toFixed(1)})`}>
          <line x1="0" y1="0" x2={(C * span * 0.07).toFixed(1)} y2={(-0.5 * span * 0.07).toFixed(1)} />
          <text x={(C * span * 0.085).toFixed(1)} y={(-0.5 * span * 0.085).toFixed(1)} fontSize={(span * 0.03).toFixed(1)}>N</text>
        </g>
      </svg>
      <p className="g-legend"><span className="k mod" /> Solar modules <span className="k inv" /> Inverter stations <span className="k sub" /> Substation <span className="k bess" /> BESS <span className="k spare" /> Land left over</p>
      <p className="meta">Click any part of the drawing to see its options. An indicative layout, not a construction drawing; heights and small equipment are drawn larger than life.</p>
    </div>
  );
}

function GearForm({ c, g, kind }: { c: Ctx; g?: Gear; kind: Gear['kind'] }) {
  return (
    <form action={saveGear} className="grid" autoComplete="off"><Ids c={c} id={g?.id} /><input type="hidden" name="kind" value={kind} />
      <label>Make<input name="make" required minLength={2} maxLength={40} defaultValue={g?.make} /></label>
      <label>Model<input name="model" required minLength={2} maxLength={80} defaultValue={g?.model} /></label>
      {kind === 'module' && <>
        <label>Watts peak<input name="wp" type="number" step="any" required defaultValue={g?.wp} /></label>
        <label>Temperature coefficient of power, % per °C<input name="gamma" type="number" step="any" required defaultValue={g?.gamma} /></label>
        <label>Length, metres<input name="length" type="number" step="any" required defaultValue={g?.length} /></label>
        <label>Width, metres<input name="width" type="number" step="any" required defaultValue={g?.width} /></label>
        <label>Bifacial gain, % (0 for one-sided)<input name="bifi" type="number" step="any" defaultValue={g?.bifi ?? 0} /></label>
      </>}
      {kind === 'inverter' && <>
        <label>AC rating, kW<input name="kw" type="number" step="any" required defaultValue={g?.kw} /></label>
        <label>Efficiency, %<input name="eff" type="number" step="any" required defaultValue={g?.eff} /></label>
        <label className="ps-tick"><input type="checkbox" name="central" defaultChecked={g?.central} /> Central inverter (not string)</label>
      </>}
      {kind === 'bess' && <>
        <label>Usable MWh a container<input name="mwh" type="number" step="any" required defaultValue={g?.mwh} /></label>
        <label>Round-trip efficiency, %<input name="rte" type="number" step="any" required defaultValue={g?.rte} /></label>
        <label>Length, metres<input name="length" type="number" step="any" required defaultValue={g?.length} /></label>
        <label>Width, metres<input name="width" type="number" step="any" required defaultValue={g?.width} /></label>
      </>}
      <label className="ps-tick wide"><input type="checkbox" name="verified" defaultChecked={g?.verified} /> I have checked these figures against the maker&rsquo;s datasheet</label>
      <div className="formacts"><Submit>{g ? 'Save entry' : 'Add to the list'}</Submit><Cancel /></div>
    </form>
  );
}
// The equipment list the whole team shares.
function GearList({ c, gear }: { c: Ctx; gear: Gear[] }) {
  const team = c.seat !== 'client';
  const kinds = [['module', 'Solar modules'], ['inverter', 'Inverters'], ['bess', 'BESS containers']] as const;
  const facts = (g: Gear) => g.kind === 'module' ? `${g.wp} Wp, ${g.length} × ${g.width} m, ${g.gamma}% per °C${g.bifi ? `, bifacial gain ${g.bifi}%` : ', one-sided'}` : g.kind === 'inverter' ? `${n0(g.kw ?? 0)} kW, ${g.central ? 'central' : 'string'}, ${g.eff}% efficient` : `${g.mwh} MWh, ${g.length} × ${g.width} m, ${g.rte}% round trip`;
  return (
    <>
      <div className="ps-top"><h2>Equipment list</h2><Link className="btn sm" href={link(c.site, { tab: 'design' })}>Back to designs</Link></div>
      <p className="notice bad">The starting entries are typical figures for a class of product, not any maker&rsquo;s datasheet. Check each one you rely on and tick it as checked.</p>
      {kinds.map(([kind, title]) => (
        <section key={kind} className="glass ps-box">
          <div className="ps-top"><h3>{title}</h3>{team && <details name="ps-add"><summary className="btn sm">Add {kind === 'bess' ? 'a container' : `a${kind === 'inverter' ? 'n' : ''} ${kind}`}</summary><GearForm c={c} kind={kind} /></details>}</div>
          <ul className="ps-list">
            {gear.filter((g) => g.kind === kind).map((g) => (
              <li key={g.id} className="ps-act"><b>{g.make}, {g.model}</b><span className="meta">{facts(g)}</span><Check g={g} />
                {team && (
                  <span className="acts">
                    <details name={`g-${g.id}`}><summary className="btn sm">Change</summary><GearForm c={c} g={g} kind={kind} /></details>
                    {c.seat === 'admin' && (
                      <details name={`g-${g.id}`}><summary className="btn sm ghost">Remove</summary>
                        <form action={removeGear} className="stack"><Ids c={c} id={g.id} />
                          <p className="meta">Remove {g.make}, {g.model} from the list?</p>
                          <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove entry</Submit><Cancel /></div>
                        </form>
                      </details>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}

function Pick({ c, d, field, id, on }: { c: Ctx; d: SDesign; field: string; id: string; on: boolean }) {
  if (on) return <span className="chip go">In use</span>;
  if (!works(c.seat)) return null;
  return <form action={saveDesign}><Ids c={c} id={d.id} /><input type="hidden" name={field} value={id} /><Submit className="btn sm" busy="Saving…">Use this</Submit></form>;
}

function Panel({ c, d, l, gear, part }: { c: Ctx; d: SDesign; l: Layout; gear: Gear[]; part: string }) {
  const can = works(c.seat);
  const mod = gear.find((g) => g.id === d.moduleId), inv = gear.find((g) => g.id === d.inverterId), bess = gear.find((g) => g.id === d.bessId);
  const y = yieldOf(d, l, mod, inv);
  const cuf = (dd: SDesign, m?: Gear, i?: Gear) => { const ll = layout(dd, m, i, bess); const yy = yieldOf(dd, ll, m, i); return { ll, yy }; };
  if (part === 'modules') return (
    <section className="glass ps-box" id="panel">
      <h3>Solar modules</h3>
      <p className="meta">What each module on the list would give on this land with the same spacing and inverter.{d.ghi ? '' : ' Enter the yearly irradiation under Yield and CUF to see the CUF.'}</p>
      <div className="g-scroll"><table className="ps-table ps-grid">
        <thead><tr><th scope="col">Make and model</th><th scope="col">Wp</th><th scope="col">Modules</th><th scope="col">DC MWp</th><th scope="col">CUF on AC</th><th scope="col">Yearly MWh</th><th scope="col"><span className="sr">Choose</span></th></tr></thead>
        <tbody>{gear.filter((g) => g.kind === 'module').map((g) => { const { ll, yy } = cuf(d, g, inv); return (
          <tr key={g.id} className={g.id === d.moduleId ? 'on' : ''}><th scope="row">{g.make}<br /><span className="meta">{g.model}</span><br /><Check g={g} /></th><td>{g.wp}</td><td>{n0(ll.modules)}</td><td>{n2(ll.dcMWp)}</td><td>{yy ? `${n2(yy.cufAc)}%` : 'Needs irradiation'}</td><td>{yy ? n0(yy.mwh) : ''}</td><td><Pick c={c} d={d} field="moduleId" id={g.id} on={g.id === d.moduleId} /></td></tr>
        ); })}</tbody>
      </table></div>
    </section>
  );
  if (part === 'inverters') return (
    <section className="glass ps-box" id="panel">
      <h3>Inverters</h3>
      <p className="meta">How many of each inverter this plant would take, and what that does to the AC capacity and CUF.</p>
      <div className="g-scroll"><table className="ps-table ps-grid">
        <thead><tr><th scope="col">Make and model</th><th scope="col">kW each</th><th scope="col">Number</th><th scope="col">AC MW</th><th scope="col">DC to AC</th><th scope="col">CUF on AC</th><th scope="col"><span className="sr">Choose</span></th></tr></thead>
        <tbody>{gear.filter((g) => g.kind === 'inverter').map((g) => { const { ll, yy } = cuf(d, mod, g); return (
          <tr key={g.id} className={g.id === d.inverterId ? 'on' : ''}><th scope="row">{g.make}<br /><span className="meta">{g.model}</span><br /><Check g={g} /></th><td>{n0(g.kw ?? 0)}</td><td>{n0(ll.inverters)}</td><td>{n2(ll.acMW)}</td><td>{n2(ll.dcac)}</td><td>{yy ? `${n2(yy.cufAc)}%` : 'Needs irradiation'}</td><td><Pick c={c} d={d} field="inverterId" id={g.id} on={g.id === d.inverterId} /></td></tr>
        ); })}</tbody>
      </table></div>
    </section>
  );
  if (part === 'bess') return (
    <section className="glass ps-box" id="panel">
      <div className="ps-top"><h3>BESS</h3>
        {can && <form action={saveDesign} className="ps-up"><Ids c={c} id={d.id} /><label>Storage wanted, MWh (0 for none)<input name="bessMWh" type="number" step="any" min="0" defaultValue={d.bessMWh} /></label><Submit className="btn sm" busy="Saving…">Set storage</Submit></form>}
      </div>
      {d.bessMWh > 0 ? (
        <div className="g-scroll"><table className="ps-table ps-grid">
          <thead><tr><th scope="col">Make and model</th><th scope="col">MWh each</th><th scope="col">Containers</th><th scope="col">Installed MWh</th><th scope="col">Out per full cycle, MWh</th><th scope="col">Yard, m²</th><th scope="col"><span className="sr">Choose</span></th></tr></thead>
          <tbody>{gear.filter((g) => g.kind === 'bess').map((g) => { const ll = layout(d, mod, inv, g); return (
            <tr key={g.id} className={g.id === d.bessId ? 'on' : ''}><th scope="row">{g.make}<br /><span className="meta">{g.model}</span><br /><Check g={g} /></th><td>{g.mwh}</td><td>{ll.bess.n}</td><td>{n1(ll.bess.mwh)}</td><td>{n1((ll.bess.mwh * (g.rte ?? 0)) / 100)}</td><td>{n0(ll.bess.w * ll.bess.h)}</td><td><Pick c={c} d={d} field="bessId" id={g.id} on={g.id === d.bessId} /></td></tr>
          ); })}</tbody>
        </table></div>
      ) : <Empty>No storage in this design yet. {can ? 'Set the MWh wanted to add a BESS yard beside the substation.' : ''}</Empty>}
    </section>
  );
  if (part === 'grid') return (
    <section className="glass ps-box" id="panel">
      <h3>Capacity and substation</h3>
      <p className="meta">The land can take about {n1(l.fits)} MWp. Leave the AC capacity at 0 to fill the land, or give the capacity wanted and the rest of the land is left over.</p>
      {can ? (
        <form action={saveDesign} className="grid" autoComplete="off"><Ids c={c} id={d.id} />
          <label>AC capacity wanted, MW (0 fills the land)<input name="acTarget" type="number" step="any" min="0" defaultValue={d.acTarget} /></label>
          <label>DC to AC ratio<input name="dcac" type="number" step="0.01" min="1" max="2" defaultValue={d.dcac} /></label>
          <label>Side of the land the substation is on
            <select name="side" defaultValue={d.side}><option value="N">North</option><option value="E">East</option><option value="S">South</option><option value="W">West</option></select>
          </label>
          <div className="formacts"><Submit>Save capacity</Submit></div>
        </form>
      ) : <p className="meta">AC capacity {n1(l.acMW)} MW, DC to AC ratio {n2(l.dcac)}, substation on the {{ N: 'north', E: 'east', S: 'south', W: 'west' }[d.side]} side.</p>}
    </section>
  );
  if (part === 'yield') return (
    <section className="glass ps-box" id="panel">
      <h3>Yield and CUF</h3>
      <p className="notice bad">This is a rule-of-thumb estimate, not a simulation. It takes the yearly irradiation you enter and the assumptions below. Enter the PVsyst CUF beside it once the PVsyst run is done; that is the figure to quote.</p>
      {y ? (
        <table className="ps-table"><tbody>
          <tr><th scope="row">Yearly horizontal irradiation</th><td>{n0(d.ghi)} kWh per m²</td></tr>
          <tr><th scope="row">Gain of the {d.mount === 'tracker' ? 'tracking' : 'tilted'} module plane</th><td>{n1(y.poaGain)}%{d.poaGain === null ? ' (rule of thumb)' : ''}</td></tr>
          <tr><th scope="row">Bifacial gain of the module</th><td>{n1(y.bifi)}%</td></tr>
          <tr><th scope="row">Loss to heat, at a cell temperature of {d.tcell} °C</th><td>{n1(y.tempLoss)}%</td></tr>
          <tr><th scope="row">Other losses (soiling, wiring, mismatch, downtime)</th><td>{n1(d.otherLoss)}%</td></tr>
          <tr><th scope="row">Inverter efficiency</th><td>{inv?.eff}%</td></tr>
          <tr><th scope="row">Performance ratio</th><td>{n1(y.pr)}%</td></tr>
          <tr><th scope="row">Yield</th><td>{n0(y.kwhPerKwp)} kWh per kWp a year</td></tr>
          <tr><th scope="row">Energy</th><td>{n0(y.mwh)} MWh a year</td></tr>
          <tr><th scope="row">CUF on AC capacity, indicative</th><td><b>{n2(y.cufAc)}%</b></td></tr>
          <tr><th scope="row">CUF on DC capacity, indicative</th><td>{n2(y.cufDc)}%</td></tr>
          <tr><th scope="row">CUF from PVsyst</th><td>{d.pvsystCuf ? <b>{n2(d.pvsystCuf)}%</b> : 'Not entered yet'}</td></tr>
        </tbody></table>
      ) : <Empty>Enter the yearly horizontal irradiation for the site to see the yield.</Empty>}
      {can && (
        <form action={saveDesign} className="grid" autoComplete="off"><Ids c={c} id={d.id} />
          <label className="wide">Yearly global horizontal irradiation at the site, kWh per m², from Solargis, Meteonorm or PVsyst<input name="ghi" type="number" step="any" min="0" defaultValue={d.ghi || ''} /></label>
          <label>Gain of the module plane, % (empty uses {POA_GAIN[d.mount]}% for {d.mount === 'tracker' ? 'trackers' : 'fixed tilt'})<input name="poaGain" type="number" step="any" defaultValue={d.poaGain ?? ''} /></label>
          <label>Cell temperature while generating, °C<input name="tcell" type="number" step="any" defaultValue={d.tcell} /></label>
          <label>Other losses, %<input name="otherLoss" type="number" step="any" defaultValue={d.otherLoss} /></label>
          <label>CUF from PVsyst, % on AC<input name="pvsystCuf" type="number" step="any" defaultValue={d.pvsystCuf ?? ''} /></label>
          <div className="formacts"><Submit>Save yield inputs</Submit></div>
        </form>
      )}
    </section>
  );
  const p = d.land.points;
  return (
    <section className="glass ps-box" id="panel">
      <h3>{d.kind === 'roof' ? 'Roof' : 'Land'}</h3>
      {p.length ? <p className="meta">{n2(area(p) / 10000)} hectares ({n1(area(p) / 4046.86)} acres), boundary {n0(perimeter(p))} m, from {{ kml: 'a KML file', dxf: 'a DXF drawing', image: 'an outline marked on a picture', rect: 'its length and width', '': '' }[d.land.source]}{d.lat !== null ? `, at ${d.lat}, ${d.lon}` : ''}. Changed by {c.name(d.byId)} on {when(d.at)}.</p> : <Empty>No land yet.</Empty>}
      {can && (
        <>
          <h4>Give or replace the {d.kind === 'roof' ? 'roof' : 'land'}</h4>
          <LandTools siteId={c.site.id} designId={d.id} />
          <form action={landRect} className="ps-up" autoComplete="off"><Ids c={c} id={d.id} />
            <label>Or its length, metres<input name="length" type="number" step="any" min="5" required /></label>
            <label>and width, metres<input name="width" type="number" step="any" min="5" required /></label>
            <Submit className="btn sm" busy="Saving…">Use a rectangle</Submit>
          </form>
          <h4>Spacing</h4>
          <form action={saveDesign} className="grid" autoComplete="off"><Ids c={c} id={d.id} />
            <label>Setback from the boundary, metres<input name="setback" type="number" step="any" min="0" defaultValue={d.setback} /></label>
            <label>Ground cover ratio (module area over land area, {DEFAULTS.gcr} is common on the ground)<input name="gcr" type="number" step="0.01" min="0.2" max="0.9" defaultValue={d.gcr} /></label>
            <label>Mounting<select name="mount" defaultValue={d.mount}><option value="fixed">Fixed tilt</option><option value="tracker">Single-axis tracker</option></select></label>
            <div className="formacts"><Submit>Save spacing</Submit></div>
          </form>
        </>
      )}
    </section>
  );
}

export async function Studio({ c, sp }: { c: Ctx; sp: Record<string, string | undefined> }) {
  const { site, seat } = c;
  const gear = await gearList();
  if (sp.gear === '1') return <GearList c={c} gear={gear} />;
  const designs = designsOf(site, seat);
  const d = designs.find((x) => x.id === sp.d);
  if (!d) return (
    <>
      <div className="ps-top"><h2>Design studio</h2>
        <span className="acts">
          <Link className="btn sm" href={link(site, { tab: 'design', gear: '1' })}>Equipment list</Link>
          {works(seat) && (
            <details name="ps-add">
              <summary className="btn accent sm">New design</summary>
              <form action={addDesign} className="grid" autoComplete="off"><Ids c={c} />
                <label>Name<input name="name" required minLength={3} maxLength={60} placeholder="130 MW AC ground-mounted" /></label>
                <label>Kind<select name="kind" defaultValue="ground"><option value="ground">Ground-mounted</option><option value="roof">Rooftop</option></select></label>
                <div className="formacts"><Submit busy="Starting…">Start design</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </span>
      </div>
      <p className="meta">Give the land as a KML or DXF file, a marked picture, or a length and width. The studio lays out blocks of modules, inverters, a substation and a BESS yard on it, and compares makes of equipment.</p>
      {designs.length ? (
        <ul className="ps-cards">
          {designs.map((x) => { const l = layout(x, gear.find((g) => g.id === x.moduleId), gear.find((g) => g.id === x.inverterId), gear.find((g) => g.id === x.bessId)); return (
            <li key={x.id}><Link className="glass ps-card" href={link(site, { tab: 'design', d: x.id })}>
              <span className="ps-over">{x.kind === 'roof' ? 'Rooftop' : 'Ground-mounted'}</span><b>{x.name}</b>
              <span className="meta">{l.ok ? `${n1(l.dcMWp)} MWp DC, ${n1(l.acMW)} MW AC, ${n2(l.area / 10000)} hectares` : 'Land not given yet'}</span>
              {seat !== 'client' && <span className={`chip ${x.shared ? 'go' : ''}`}>{x.shared ? 'Shared with client' : 'Team only'}</span>}
            </Link></li>
          ); })}
        </ul>
      ) : <Empty>{seat === 'client' ? 'No design has been shared with you yet.' : works(seat) ? 'No designs yet. Press New design.' : 'No designs yet.'}</Empty>}
    </>
  );
  const mod = gear.find((g) => g.id === d.moduleId), inv = gear.find((g) => g.id === d.inverterId), bess = gear.find((g) => g.id === d.bessId);
  const l = layout(d, mod, inv, bess);
  const y = yieldOf(d, l, mod, inv);
  const part = PARTS.some(([k]) => k === sp.part) ? (sp.part as string) : l.ok ? 'modules' : 'land';
  const here = link(site, { tab: 'design', d: d.id, part });
  const cc = { ...c, here };
  return (
    <>
      <div className="ps-top">
        <div><p className="ps-over"><Link href={link(site, { tab: 'design' })}>Design studio</Link>, {d.kind === 'roof' ? 'rooftop' : 'ground-mounted'}</p><h2>{d.name}</h2></div>
        <span className="acts">
          {seat !== 'client' && <span className={`chip ${d.shared ? 'go' : ''}`}>{d.shared ? 'Shared with client' : 'Team only'}</span>}
          {runs(seat) && <form action={shareDesign}><Ids c={cc} id={d.id} /><input type="hidden" name="shared" value={d.shared ? '0' : '1'} /><Submit className="btn sm" busy="Saving…">{d.shared ? 'Stop sharing' : 'Share with client'}</Submit></form>}
          {runs(seat) && (
            <details name="ps-add"><summary className="btn sm ghost">Remove design</summary>
              <form action={removeDesign} className="stack"><Ids c={cc} id={d.id} />
                <p className="meta">Remove the design {d.name}? This cannot be undone.</p>
                <div className="formacts"><Submit className="btn danger" busy="Removing…">Remove design</Submit><Cancel /></div>
              </form>
            </details>
          )}
        </span>
      </div>
      {l.ok ? (
        <>
          <div className="ps-tiles">
            <div className="glass ps-tile"><b>{n1(l.dcMWp)} MWp</b><span>DC, {n0(l.modules)} modules</span></div>
            <div className="glass ps-tile"><b>{n1(l.acMW)} MW</b><span>AC, {n0(l.inverters)} inverters</span></div>
            <div className="glass ps-tile"><b>{y ? `${n2(y.cufAc)}%` : 'Not yet'}</b><span>{y ? 'CUF on AC, indicative' : 'CUF needs the irradiation'}</span></div>
            <div className="glass ps-tile"><b>{n1(l.used / 4046.86)} acres</b><span>used of {n1(l.area / 4046.86)}</span></div>
            <div className="glass ps-tile"><b>{l.bess.n ? `${n1(l.bess.mwh)} MWh` : 'None'}</b><span>{l.bess.n ? `BESS, ${l.bess.n} containers` : 'BESS'}</span></div>
          </div>
          <Drawing c={c} d={d} l={l} part={part} />
        </>
      ) : <p className="notice bad">{l.why}</p>}
      <nav className="seg" aria-label="Parts of the design">
        {PARTS.map(([key, label]) => <Link key={key} href={`${link(site, { tab: 'design', d: d.id, part: key })}#panel`} aria-current={part === key ? 'page' : undefined}>{label}</Link>)}
      </nav>
      <Panel c={cc} d={d} l={l} gear={gear} part={part} />
    </>
  );
}
