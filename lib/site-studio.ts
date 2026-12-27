import { randomBytes } from 'node:crypto';
import type { State, User } from './data';
import { clean, note, on, Refused, runs, type Seat, type Site, works } from './sites';
import { Conflict, readDoc, writeDoc } from './store';
import { area, DEFAULTS, type Design, type Gear, type Pt, STARTER, tidy } from './studio';

// The design studio's stored side: the equipment list the whole team shares (document "studio") and each project's
// designs (kept with the project). The project team makes and changes designs; the client's people see one only once it is shared.

const newId = () => randomBytes(6).toString('hex');
type Lib = { gear: Gear[]; seeded: boolean };
const empty = (): Lib => ({ gear: [], seeded: false });
export type SDesign = Design & { shared?: boolean };

export async function gearList(): Promise<Gear[]> {
  const doc = await readDoc<Lib>('studio', empty);
  if (doc.data.seeded) return doc.data.gear;
  return (await editLib((lib) => {
    if (!lib.seeded) { lib.seeded = true; lib.gear.push(...STARTER.map((g) => ({ ...g, id: newId() }))); }
    return lib.gear;
  }));
}
async function editLib<R>(change: (lib: Lib) => R): Promise<R> {
  for (let tries = 0; ; tries++) {
    const doc = await readDoc<Lib>('studio', empty);
    const data = structuredClone(doc.data);
    const out = change(data);
    try {
      await writeDoc('studio', data, doc.etag);
      return out;
    } catch (e) {
      if (!(e instanceof Conflict) || tries >= 6) throw e;
    }
  }
}
const num = (v: unknown, what: string, min: number, max: number) => {
  const n = Number(String(v ?? '').trim());
  if (String(v ?? '').trim() === '' || !Number.isFinite(n) || n < min || n > max) throw new Refused(`${what} must be a number from ${min} to ${max}.`);
  return n;
};
const team = (me: User, state: State) => {
  const u = state.users.find((x) => x.id === me.id && x.active);
  if (!u) throw new Refused('Only the jouleWise team can change the equipment list.');
  return u;
};
// Anyone on the team adds or corrects an entry. Ticking "checked against the datasheet" is the point of the list.
export async function saveGear(me: User, state: State, raw: Record<string, unknown>) {
  team(me, state);
  const kind = raw.kind === 'inverter' ? 'inverter' : raw.kind === 'bess' ? 'bess' : 'module';
  const make = clean(raw.make, 40), model = clean(raw.model, 80);
  if (make.length < 2 || model.length < 2) throw new Refused('Give the make and the model.');
  const base = { kind, make, model, verified: raw.verified === 'on' } as Omit<Gear, 'id'>;
  const g: Omit<Gear, 'id'> = kind === 'module'
    ? { ...base, wp: num(raw.wp, 'Watts peak', 100, 900), length: num(raw.length, 'Length in metres', 1, 3), width: num(raw.width, 'Width in metres', 0.5, 2), gamma: -Math.abs(num(raw.gamma, 'Temperature coefficient', -1, 1)), bifi: num(raw.bifi || 0, 'Bifacial gain', 0, 30) }
    : kind === 'inverter'
      ? { ...base, kw: num(raw.kw, 'AC kW', 1, 10000), central: raw.central === 'on', eff: num(raw.eff, 'Efficiency', 90, 100) }
      : { ...base, mwh: num(raw.mwh, 'MWh a container', 0.1, 20), length: num(raw.length, 'Length in metres', 1, 20), width: num(raw.width, 'Width in metres', 1, 5), rte: num(raw.rte, 'Round-trip efficiency', 50, 100) };
  return editLib((lib) => {
    const have = lib.gear.find((x) => x.id === raw.id);
    if (lib.gear.some((x) => x !== have && x.kind === kind && x.make.toLowerCase() === make.toLowerCase() && x.model.toLowerCase() === model.toLowerCase())) throw new Refused('That make and model is already on the list.');
    if (have) return Object.assign(have, g);
    if (lib.gear.length >= 300) throw new Refused('The equipment list has reached 300 entries.');
    const made = { ...g, id: newId() };
    lib.gear.push(made);
    return made;
  });
}
export async function removeGear(me: User, state: State, id: string, used: boolean) {
  if (team(me, state).role !== 'admin') throw new Refused('Only an admin can remove an entry from the equipment list.');
  if (used) throw new Refused('A design uses this entry. Choose something else in that design first.');
  return editLib((lib) => { lib.gear = lib.gear.filter((g) => g.id !== id); });
}

// ---- designs
export const designsOf = (site: Site, seat: Seat) => ((site.designs ?? []) as SDesign[]).filter((d) => seat !== 'client' || d.shared);
const designOf = (site: Site, id: string) => {
  const d = (site.designs as SDesign[] | undefined)?.find((x) => x.id === id);
  if (!d) throw new Refused('That design no longer exists.');
  return d;
};
const mustWork = (seat: Seat) => { if (!works(seat)) throw new Refused('Only the project team can change a design.'); };

export const addDesign = (siteId: string, me: User, state: State, raw: Record<string, unknown>, gear: Gear[]) => on(siteId, me, state, (site, seat) => {
  mustWork(seat);
  const name = clean(raw.name, 60);
  if (name.length < 3) throw new Refused('Give the design a name.');
  const all = (site.designs ?? []) as SDesign[];
  if (all.some((d) => d.name.toLowerCase() === name.toLowerCase())) throw new Refused('This project already has a design with that name.');
  if (all.length >= 30) throw new Refused('A project can have up to 30 designs.');
  const kind = raw.kind === 'roof' ? 'roof' : 'ground';
  const first = (k: Gear['kind'], pick?: (g: Gear) => boolean) => (gear.find((g) => g.kind === k && (!pick || pick(g))) ?? gear.find((g) => g.kind === k))?.id ?? '';
  const d: SDesign = {
    id: newId(), name, kind, lat: null, lon: null, land: { source: '', points: [] },
    setback: kind === 'roof' ? 1 : DEFAULTS.setback, mount: 'fixed', gcr: kind === 'roof' ? 0.6 : DEFAULTS.gcr, side: 'S',
    moduleId: first('module'), inverterId: first('inverter', (g) => (kind === 'roof' ? !g.central : !!g.central)), bessId: first('bess'),
    dcac: DEFAULTS.dcac, acTarget: 0, bessMWh: 0, ghi: 0, tcell: DEFAULTS.tcell, otherLoss: DEFAULTS.otherLoss, poaGain: null, pvsystCuf: null, byId: me.id, at: Date.now(),
  };
  site.designs = [...all, d];
  note(site, me, `Started the design ${name}.`);
  return d;
});
// The land's outline, in metres. `image` is the picture it was marked on, if any.
export const setLand = (siteId: string, me: User, state: State, designId: string, raw: { source: string; points: unknown; lat?: unknown; lon?: unknown; image?: SDesign['land']['image'] }) => on(siteId, me, state, (site, seat) => {
  mustWork(seat);
  const d = designOf(site, designId);
  const source = (['kml', 'dxf', 'image', 'rect'] as const).find((s) => s === raw.source);
  if (!source) throw new Refused('That land file could not be read.');
  const list = Array.isArray(raw.points) ? raw.points.slice(0, 2000) : [];
  const points = tidy(list.filter((p): p is Pt => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v) && Math.abs(v) < 1e7)));
  if (points.length < 3) throw new Refused('The outline needs at least three corners.');
  const a = area(points);
  if (a < 50) throw new Refused('That outline is smaller than 50 square metres. Check the scale.');
  if (a > 5e8) throw new Refused('That outline is larger than 50,000 hectares. Check the units of the drawing.');
  const lat = Number(raw.lat), lon = Number(raw.lon);
  d.land = { source, points, ...(source === 'image' && raw.image ? { image: raw.image } : {}) };
  if (Number.isFinite(lat) && Number.isFinite(lon) && raw.lat !== undefined && Math.abs(lat) <= 90 && Math.abs(lon) <= 180) Object.assign(d, { lat, lon });
  Object.assign(d, { byId: me.id, at: Date.now() });
  note(site, me, `Set the land of the design ${d.name}: ${(a / 10000).toFixed(2)} hectares.`);
  return d;
});
export const saveDesign = (siteId: string, me: User, state: State, designId: string, raw: Record<string, unknown>, gear: Gear[]) => on(siteId, me, state, (site, seat) => {
  mustWork(seat);
  const d = designOf(site, designId);
  const has = (k: string) => raw[k] !== undefined;
  const pick = (k: 'moduleId' | 'inverterId' | 'bessId', kind: Gear['kind']) => {
    if (!has(k)) return;
    if (!gear.some((g) => g.id === raw[k] && g.kind === kind)) throw new Refused('Choose an entry from the equipment list.');
    d[k] = String(raw[k]);
  };
  pick('moduleId', 'module'); pick('inverterId', 'inverter'); pick('bessId', 'bess');
  if (has('name')) { const name = clean(raw.name, 60); if (name.length < 3) throw new Refused('Give the design a name.'); d.name = name; }
  if (has('setback')) d.setback = num(raw.setback, 'The setback', 0, 200);
  if (has('gcr')) d.gcr = num(raw.gcr, 'The ground cover ratio', 0.2, 0.9);
  if (has('mount')) d.mount = raw.mount === 'tracker' ? 'tracker' : 'fixed';
  if (has('side')) d.side = (['N', 'E', 'S', 'W'] as const).find((s) => s === raw.side) ?? 'S';
  if (has('dcac')) d.dcac = num(raw.dcac, 'The DC to AC ratio', 1, 2);
  if (has('acTarget')) d.acTarget = num(raw.acTarget || 0, 'The AC capacity', 0, 5000);
  if (has('bessMWh')) d.bessMWh = num(raw.bessMWh || 0, 'The BESS size', 0, 20000);
  if (has('ghi')) d.ghi = num(raw.ghi || 0, 'The yearly irradiation', 0, 3000);
  if (has('tcell')) d.tcell = num(raw.tcell, 'The cell temperature', 25, 80);
  if (has('otherLoss')) d.otherLoss = num(raw.otherLoss, 'Other losses', 0, 40);
  if (has('poaGain')) d.poaGain = String(raw.poaGain).trim() === '' ? null : num(raw.poaGain, 'The gain of the module plane', -10, 40);
  if (has('pvsystCuf')) d.pvsystCuf = String(raw.pvsystCuf).trim() === '' ? null : num(raw.pvsystCuf, 'The PVsyst CUF', 5, 45);
  if (has('lat') && has('lon') && String(raw.lat).trim() !== '') Object.assign(d, { lat: num(raw.lat, 'Latitude', -90, 90), lon: num(raw.lon, 'Longitude', -180, 180) });
  Object.assign(d, { byId: me.id, at: Date.now() });
  note(site, me, `Changed the design ${d.name}.`);
  return d;
});
export const shareDesign = (siteId: string, me: User, state: State, designId: string, shared: boolean) => on(siteId, me, state, (site, seat) => {
  if (!runs(seat)) throw new Refused('Only the project lead or an admin can share a design with the client.');
  const d = designOf(site, designId);
  d.shared = shared;
  note(site, me, `${shared ? 'Shared' : 'Stopped sharing'} the design ${d.name} with the client.`);
  return d;
});
export const removeDesign = (siteId: string, me: User, state: State, designId: string) => on(siteId, me, state, (site, seat) => {
  if (!runs(seat)) throw new Refused('Only the project lead or an admin can remove a design.');
  const d = designOf(site, designId);
  site.designs = (site.designs ?? []).filter((x) => x.id !== d.id);
  note(site, me, `Removed the design ${d.name}.`);
});
