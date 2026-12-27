// The solar and BESS design studio: land in, an indicative plant layout and yield out.
// Everything here is plain arithmetic with no imports, so the same code runs on the server, in the browser (which reads
// KML and DXF files without uploading them) and in the tests.
//
// What it is and is not: a first-pass layout to size a plant and compare equipment, drawn to scale on the land's outline.
// It is not a construction drawing and not an energy simulation. The yield is a rule-of-thumb calculation whose every
// assumption is shown and can be changed; a PVsyst result, once there is one, is entered beside it.

export type Pt = [number, number]; // metres, x to the east and y to the north, from the land's centre

// ---- equipment. `verified` is false until someone on the team has checked the entry against the maker's datasheet.
export type Gear = {
  id: string; kind: 'module' | 'inverter' | 'bess'; make: string; model: string; verified: boolean;
  wp?: number; length?: number; width?: number; gamma?: number; bifi?: number; // module: watts peak, metres, %/°C (negative), bifacial gain in %
  kw?: number; central?: boolean; eff?: number; // inverter: AC kW, central or string, efficiency in %
  mwh?: number; rte?: number; // BESS container: usable MWh, round-trip efficiency in %; length and width as above
};
// A starting list by class of product. The figures are typical for the class, not taken from any maker's datasheet.
export const STARTER: Omit<Gear, 'id'>[] = [
  ...['Waaree', 'Adani Solar', 'Vikram Solar', 'Premier Energies'].map((make) => ({ kind: 'module' as const, make, model: 'TOPCon bifacial, 580 Wp class', verified: false, wp: 580, length: 2.278, width: 1.134, gamma: -0.3, bifi: 5 })),
  { kind: 'module', make: 'Waaree', model: 'Mono PERC, 550 Wp class', verified: false, wp: 550, length: 2.278, width: 1.134, gamma: -0.35, bifi: 0 },
  ...['Jinko Solar', 'LONGi'].map((make) => ({ kind: 'module' as const, make, model: 'Bifacial, 620 Wp class', verified: false, wp: 620, length: 2.382, width: 1.134, gamma: -0.29, bifi: 5 })),
  { kind: 'inverter', make: 'Sungrow', model: 'String inverter, 350 kW class', verified: false, kw: 350, central: false, eff: 98.8 },
  { kind: 'inverter', make: 'Huawei', model: 'String inverter, 330 kW class', verified: false, kw: 330, central: false, eff: 98.8 },
  { kind: 'inverter', make: 'Sineng', model: 'String inverter, 350 kW class', verified: false, kw: 350, central: false, eff: 98.8 },
  { kind: 'inverter', make: 'Sungrow', model: 'Central inverter, 4.4 MW class', verified: false, kw: 4400, central: true, eff: 98.7 },
  { kind: 'inverter', make: 'Sineng', model: 'Central inverter, 3.125 MW class', verified: false, kw: 3125, central: true, eff: 98.7 },
  ...['CATL', 'BYD', 'Sungrow'].map((make) => ({ kind: 'bess' as const, make, model: 'LFP container, 5 MWh class (20 ft)', verified: false, mwh: 5, length: 6.06, width: 2.44, rte: 88 })),
];

export type Design = {
  id: string; name: string; kind: 'ground' | 'roof';
  lat: number | null; lon: number | null;
  land: { source: 'kml' | 'dxf' | 'image' | 'rect' | ''; points: Pt[]; image?: { id: string; w: number; h: number; mPerPx: number; origin: Pt } };
  setback: number; mount: 'fixed' | 'tracker'; gcr: number; side: 'N' | 'E' | 'S' | 'W';
  moduleId: string; inverterId: string; bessId: string; dcac: number; acTarget: number; bessMWh: number;
  ghi: number; tcell: number; otherLoss: number; poaGain: number | null; pvsystCuf: number | null;
  byId: string; at: number;
};
export const DEFAULTS = { setback: 10, gcr: 0.45, dcac: 1.3, tcell: 50, otherLoss: 12 };
// Rule-of-thumb gain of the tilted or tracking plane over horizontal irradiation, used until the team enters its own.
export const POA_GAIN = { fixed: 6, tracker: 18 };

// ---- geometry
export const area = (p: Pt[]) => Math.abs(p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + x * v - u * y; }, 0)) / 2;
export const perimeter = (p: Pt[]) => p.reduce((s, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]; return s + Math.hypot(u - x, v - y); }, 0);
export function inside([x, y]: Pt, p: Pt[]) {
  let hit = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
    const [xi, yi] = p[i], [xj, yj] = p[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}
export function edgeDistance([x, y]: Pt, p: Pt[]) {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [ax, ay] = p[i], [bx, by] = p[(i + 1) % p.length];
    const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
    const t = len ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * dx, y - ay - t * dy));
  }
  return best;
}
export const bounds = (p: Pt[]) => p.reduce((b, [x, y]) => ({ x0: Math.min(b.x0, x), y0: Math.min(b.y0, y), x1: Math.max(b.x1, x), y1: Math.max(b.y1, y) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });
// Puts the outline around its own centre, drops a repeated last point, and keeps the numbers short.
export function tidy(points: Pt[]): Pt[] {
  let p = points.filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  if (p.length > 1 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-6) p = p.slice(0, -1);
  if (p.length < 3) return [];
  if (p.length > 400) { const step = p.length / 400; p = Array.from({ length: 400 }, (_, i) => p[Math.floor(i * step)]); } // a traced outline with thousands of points draws the same with 400
  const b = bounds(p), cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  return p.map(([x, y]) => [Math.round((x - cx) * 100) / 100, Math.round((y - cy) * 100) / 100]);
}

// ---- reading land files
// KML: the outline with the most points among the file's polygons (or closed lines). Longitude and latitude become metres.
export function fromKml(text: string): { points: Pt[]; lat: number; lon: number } | null {
  const rings = [...text.matchAll(/<coordinates>([\s\S]*?)<\/coordinates>/g)]
    .map((m) => m[1].trim().split(/\s+/).map((t) => t.split(',').map(Number)).filter((c) => c.length >= 2 && Number.isFinite(c[0]) && Number.isFinite(c[1])))
    .filter((r) => r.length >= 3)
    .sort((a, b) => b.length - a.length);
  const ring = rings[0];
  if (!ring) return null;
  const lon0 = ring.reduce((s, c) => s + c[0], 0) / ring.length, lat0 = ring.reduce((s, c) => s + c[1], 0) / ring.length;
  const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110540;
  const points = tidy(ring.map(([lon, lat]): Pt => [(lon - lon0) * kx, (lat - lat0) * ky]));
  return points.length ? { points, lat: Math.round(lat0 * 1e5) / 1e5, lon: Math.round(lon0 * 1e5) / 1e5 } : null;
}
// DXF (the text form of an AutoCAD drawing): the closed polyline that encloses the most land. `unit` is metres per drawing unit.
export function fromDxf(text: string, unit = 1): { points: Pt[] } | null {
  const lines = text.split(/\r?\n/);
  const pairs: [number, string][] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) pairs.push([Number(lines[i].trim()), lines[i + 1].trim()]);
  const shapes: Pt[][] = [];
  let cur: { pts: Pt[]; closed: boolean; x?: number } | null = null, poly: { pts: Pt[]; closed: boolean } | null = null, vertex = false;
  const end = () => { if (cur && cur.pts.length >= 3 && cur.closed) shapes.push(cur.pts); cur = null; };
  for (const [code, value] of pairs) {
    if (code === 0) {
      end();
      vertex = false;
      if (value === 'LWPOLYLINE') cur = { pts: [], closed: false };
      else if (value === 'POLYLINE') poly = { pts: [], closed: false };
      else if (value === 'VERTEX' && poly) vertex = true;
      else if (value === 'SEQEND' && poly) { if (poly.pts.length >= 3 && poly.closed) shapes.push(poly.pts); poly = null; }
      continue;
    }
    const n = Number(value);
    if (cur) {
      if (code === 70) cur.closed = (n & 1) === 1;
      else if (code === 10) cur.x = n;
      else if (code === 20 && cur.x !== undefined) { cur.pts.push([cur.x * unit, n * unit]); cur.x = undefined; }
    } else if (poly) {
      if (!vertex && code === 70) poly.closed = (n & 1) === 1;
      else if (vertex && code === 10) poly.pts.push([n * unit, 0]);
      else if (vertex && code === 20 && poly.pts.length) poly.pts[poly.pts.length - 1][1] = n * unit;
    }
  }
  end();
  const best = shapes.map(tidy).filter((p) => p.length).sort((a, b) => area(b) - area(a))[0];
  return best ? { points: best } : null;
}

// ---- the layout
export type Cell = { x: number; y: number; size: number; modules: number; kwp: number };
export type Layout = {
  ok: boolean; why: string;
  area: number; usable: number; used: number;
  modules: number; dcMWp: number; acMW: number; inverters: number; dcac: number; fits: number; // fits: the DC MWp the land could take
  cells: Cell[]; spare: Cell[]; stations: Pt[]; sub: { x: number; y: number; w: number; h: number }; bess: { x: number; y: number; n: number; cols: number; w: number; h: number; mwh: number };
};
const none = (why: string): Layout => ({ ok: false, why, area: 0, usable: 0, used: 0, modules: 0, dcMWp: 0, acMW: 0, inverters: 0, dcac: 0, fits: 0, cells: [], spare: [], stations: [], sub: { x: 0, y: 0, w: 0, h: 0 }, bess: { x: 0, y: 0, n: 0, cols: 0, w: 0, h: 0, mwh: 0 } });

export function layout(d: Design, mod?: Gear, inv?: Gear, bess?: Gear): Layout {
  const p = d.land.points;
  if (p.length < 3) return none('Give the land first: a KML or DXF file, an outline marked on a picture, or its length and width.');
  if (!mod?.wp || !mod.length || !mod.width) return none('Choose the solar module.');
  if (!inv?.kw) return none('Choose the inverter.');
  const total = area(p);
  // The land is cut into a fine grid of squares (at most about 600). A square counts when its centre is on the land and
  // clear of the setback; squares on the edge count for the share of them that is.
  const b = bounds(p);
  const perModule = (mod.length * mod.width) / d.gcr; // land one module takes, with the space between rows
  const want = d.acTarget > 0 ? (d.acTarget * d.dcac * 1e6) / mod.wp : Infinity; // modules asked for
  const size = Math.max(d.kind === 'roof' ? 1.5 : 5, Math.sqrt(((b.x1 - b.x0) * (b.y1 - b.y0)) / 600));
  const ok = (q: Pt) => inside(q, p) && edgeDistance(q, p) >= d.setback;
  const cells: Cell[] = [];
  for (let y = b.y0 + size / 2; y < b.y1; y += size) {
    for (let x = b.x0 + size / 2; x < b.x1; x += size) {
      if (!ok([x, y])) continue;
      let hit = 0;
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) if (ok([x + ((i - 1) * size) / 3, y + ((j - 1) * size) / 3])) hit++;
      cells.push({ x, y, size, modules: ((hit / 9) * size * size) / perModule, kwp: 0 });
    }
  }
  if (!cells.length) return none('The land is too small for a plant once the setback is taken off. Reduce the setback or check the outline.');
  // The substation sits just inside the boundary on the chosen side, with the BESS yard beside it. Their ground is kept clear of modules.
  const roughModules = Math.min(want, cells.reduce((s, c) => s + c.modules, 0));
  const roughAc = (roughModules * mod.wp) / 1e6 / d.dcac;
  const roof = d.kind === 'roof';
  const subW = roof ? 4 : Math.min(90, 30 + roughAc / 3), subH = roof ? 3 : Math.min(60, 20 + roughAc / 4);
  const mid: Pt = d.side === 'N' ? [(b.x0 + b.x1) / 2, b.y1] : d.side === 'S' ? [(b.x0 + b.x1) / 2, b.y0] : d.side === 'E' ? [b.x1, (b.y0 + b.y1) / 2] : [b.x0, (b.y0 + b.y1) / 2];
  const centre: Pt = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2];
  let at: Pt = [cells[0].x, cells[0].y];
  for (let t = 0; t <= 1; t += 0.02) {
    const q: Pt = [mid[0] + t * (centre[0] - mid[0]), mid[1] + t * (centre[1] - mid[1])];
    if (inside(q, p) && edgeDistance(q, p) >= Math.min(subW, subH) / 2 + (roof ? 0.5 : 2)) { at = q; break; }
  }
  const n = bess?.mwh && d.bessMWh > 0 ? Math.ceil(d.bessMWh / bess.mwh) : 0;
  const cw = (bess?.length ?? 6.06) + 3, ch = (bess?.width ?? 2.44) + 3; // a container and the gap around it
  const cols = Math.max(1, Math.ceil(Math.sqrt((n * ch) / cw) * 1.4)); // a yard about twice as long as it is deep
  const yard = { n, cols, w: n ? cols * cw : 0, h: n ? Math.ceil(n / cols) * ch : 0, mwh: n * (bess?.mwh ?? 0) };
  const along = d.side === 'N' || d.side === 'S'; // the yard sits beside the substation, along the boundary
  const sub = { x: at[0], y: at[1], w: subW, h: subH };
  const yardAt = { x: at[0] + (along ? subW / 2 + yard.w / 2 + 8 : 0), y: at[1] + (along ? 0 : subH / 2 + yard.h / 2 + 8) };
  const within = (c: Cell, r: { x: number; y: number; w: number; h: number }) => r.w > 0 && Math.abs(c.x - r.x) <= r.w / 2 + size / 2 && Math.abs(c.y - r.y) <= r.h / 2 + size / 2;
  const free = cells.filter((c) => !within(c, sub) && !within(c, { ...yardAt, w: yard.w, h: yard.h }));
  const fitModules = Math.floor(free.reduce((s, c) => s + c.modules, 0));
  if (fitModules < 10) return none('The land is too small for a plant once the setback is taken off. Reduce the setback or check the outline.');
  const usable = fitModules * perModule;
  // Squares are taken nearest the substation first, so the land left over stays together.
  free.sort((a, c) => Math.hypot(a.x - at[0], a.y - at[1]) - Math.hypot(c.x - at[0], c.y - at[1]));
  let left = Math.min(fitModules, Math.floor(want));
  const used: Cell[] = [], spare: Cell[] = [];
  for (const c of free) {
    if (left <= 0) { spare.push(c); continue; }
    const take = Math.min(c.modules, left);
    left -= take;
    used.push({ ...c, modules: take, kwp: (take * mod.wp) / 1000 });
  }
  const modules = Math.floor(used.reduce((s, c) => s + c.modules, 0) + 1e-6);
  const dcMWp = (modules * mod.wp) / 1e6;
  const inverters = Math.max(1, Math.round((dcMWp / d.dcac) * 1000 / inv.kw));
  const acMW = (inverters * inv.kw) / 1000;
  // Inverter stations, spread evenly over the built land: one per central inverter, or one per 5 MW of string inverters.
  const nStations = Math.max(1, Math.min(used.length, inv.central ? inverters : Math.ceil(acMW / 5)));
  const stations = Array.from({ length: nStations }, (_, i): Pt => { const c = used[Math.floor(((i + 0.5) * used.length) / nStations)]; return [c.x, c.y]; });
  return {
    ok: true, why: '', area: total, usable, used: modules * perModule, modules, dcMWp, acMW, inverters, dcac: dcMWp / acMW, fits: (fitModules * mod.wp) / 1e6,
    cells: used, spare, stations, sub, bess: { ...yard, ...yardAt },
  };
}

// ---- indicative yield
export type Yield = { poaGain: number; bifi: number; tempLoss: number; pr: number; kwhPerKwp: number; mwh: number; cufAc: number; cufDc: number };
export function yieldOf(d: Design, l: Layout, mod?: Gear, inv?: Gear): Yield | null {
  if (!l.ok || !mod || !inv || !(d.ghi > 0)) return null;
  const poaGain = d.poaGain ?? POA_GAIN[d.mount];
  const bifi = mod.bifi ?? 0;
  const tempLoss = Math.max(0, (Math.abs(mod.gamma ?? 0.35) * (d.tcell - 25)));
  const pr = (1 - tempLoss / 100) * (1 - d.otherLoss / 100) * ((inv.eff ?? 98.5) / 100);
  const kwhPerKwp = d.ghi * (1 + poaGain / 100) * (1 + bifi / 100) * pr;
  const mwh = kwhPerKwp * l.dcMWp; // kWh per kWp times MWp is MWh
  return { poaGain, bifi, tempLoss, pr: pr * 100, kwhPerKwp, mwh, cufAc: (100 * mwh) / (l.acMW * 8760), cufDc: (100 * mwh) / (l.dcMWp * 8760) };
}

// ---- the isometric drawing. East runs down to the right, north up to the right, height straight up.
const C = Math.cos(Math.PI / 6), S = 0.5;
export const iso = (x: number, y: number, z = 0): Pt => [(x + y) * C, (x - y) * S - z];
