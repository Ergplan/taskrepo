// The design studio's arithmetic, tested straight from the source file (no server): geometry, KML and DXF reading, layout, yield.
// Run with: node --experimental-strip-types tests/studio-unit.mjs   (APP points at the app folder; defaults to the folder above)
import { check, done } from './lib.mjs';
const S = await import(`${process.env.APP ?? new URL('..', import.meta.url).pathname}/lib/studio.ts`);
const near = (a, b, pct) => Math.abs(a - b) <= (Math.abs(b) * pct) / 100;
const rect = (w, h) => S.tidy([[0, 0], [w, 0], [w, h], [0, h]]);
const mod = { id: 'm', kind: 'module', make: 'T', model: 'x', verified: true, wp: 580, length: 2.278, width: 1.134, gamma: -0.3, bifi: 5 };
const inv = { id: 'i', kind: 'inverter', make: 'T', model: 'x', verified: true, kw: 4400, central: true, eff: 98.8 };
const bess = { id: 'b', kind: 'bess', make: 'T', model: 'x', verified: true, mwh: 5, length: 6.06, width: 2.44, rte: 88 };
const design = (over = {}) => ({ id: 'd', name: 'T', kind: 'ground', lat: null, lon: null, land: { source: 'rect', points: rect(1300, 1300) }, setback: 10, mount: 'fixed', gcr: 0.45, side: 'S', moduleId: 'm', inverterId: 'i', bessId: 'b', dcac: 1.3, acTarget: 0, bessMWh: 0, ghi: 0, tcell: 50, otherLoss: 12, poaGain: null, pvsystCuf: null, byId: '', at: 0, ...over });

let p = rect(1000, 800);
check('U01 area and boundary of a 1,000 by 800 m rectangle', S.area(p) === 800000 && S.perimeter(p) === 3600, `${S.area(p)} ${S.perimeter(p)}`);
check('U02 an outline is stored around its own centre', p[0][0] === -500 && p[0][1] === -400 && p[2][0] === 500 && p[2][1] === 400);
check('U03 inside, outside and distance to the boundary', S.inside([0, 0], p) && !S.inside([501, 0], p) && near(S.edgeDistance([0, 0], p), 400, 0.01) && near(S.edgeDistance([490, 0], p), 10, 0.01));
check('U04 a repeated closing point is dropped, and fewer than three corners is no outline', S.tidy([[0, 0], [10, 0], [10, 10], [0, 0]]).length === 3 && S.tidy([[0, 0], [1, 1]]).length === 0);
check('U05 a traced outline of thousands of points is thinned to 400', S.tidy(Array.from({ length: 5000 }, (_, i) => [Math.cos(i / 796) * 500, Math.sin(i / 796) * 500])).length === 400);

// KML: a rectangle about 1,000 m east-west by 800 m north-south near Jhansi, plus a small polygon and a point to ignore
const lat0 = 25.45, lon0 = 78.57, dLon = 1000 / (111320 * Math.cos((lat0 * Math.PI) / 180)), dLat = 800 / 110540;
const ring = [[lon0 - dLon / 2, lat0 - dLat / 2], [lon0 + dLon / 2, lat0 - dLat / 2], [lon0 + dLon / 2, lat0 + dLat / 2], [lon0 - dLon / 2, lat0 + dLat / 2], [lon0 - dLon / 2, lat0 - dLat / 2]];
const kml = `<?xml version="1.0"?><kml><Document><Placemark><Point><coordinates>${lon0},${lat0},0</coordinates></Point></Placemark><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>\n${ring.map((c) => `${c[0]},${c[1]},0`).join(' ')}\n</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark><Placemark><Polygon><outerBoundaryIs><LinearRing><coordinates>78.1,25.1,0 78.1001,25.1,0 78.1001,25.1001,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>`;
let k = S.fromKml(kml);
check('U06 a KML polygon becomes metres: the right area, and the site\'s latitude and longitude', k && near(S.area(k.points), 800000, 0.5) && near(k.lat, lat0, 0.01) && near(k.lon, lon0, 0.01) && k.points.length === 4, k && `${S.area(k.points)} ${k.lat} ${k.lon}`);
check('U07 a KML file with no outline gives nothing', S.fromKml('<kml><Placemark><Point><coordinates>78,25,0</coordinates></Point></Placemark></kml>') === null);

// DXF: an open line, a small closed polyline and the boundary (LWPOLYLINE), then the older POLYLINE/VERTEX form
const lw = (pts, closed) => ['0', 'LWPOLYLINE', '8', 'BOUNDARY', '90', String(pts.length), '70', closed ? '1' : '0', ...pts.flatMap(([x, y]) => ['10', String(x), '20', String(y)])];
const dxf = ['0', 'SECTION', '2', 'ENTITIES', ...lw([[0, 0], [5000, 5000]], false), ...lw([[10, 10], [60, 10], [60, 60], [10, 60]], true), ...lw([[500000, 2800000], [501200, 2800000], [501200, 2800900], [500000, 2800900]], true), '0', 'ENDSEC', '0', 'EOF'].join('\r\n');
let x = S.fromDxf(dxf);
check('U08 a DXF drawing gives its largest closed polyline, whatever its coordinates', x && S.area(x.points) === 1200 * 900 && x.points[0][0] === -600, x && S.area(x.points));
check('U09 a drawing in millimetres is scaled to metres', near(S.area(S.fromDxf(dxf, 0.001).points), 1.08, 0.1));
const old = ['0', 'SECTION', '2', 'ENTITIES', '0', 'POLYLINE', '66', '1', '70', '1', ...[[0, 0], [300, 0], [300, 200], [0, 200]].flatMap(([a, b]) => ['0', 'VERTEX', '10', String(a), '20', String(b)]), '0', 'SEQEND', '0', 'ENDSEC'].join('\n');
check('U10 the older POLYLINE form is read too', S.area(S.fromDxf(old).points) === 60000);
check('U11 a drawing with no closed outline gives nothing', S.fromDxf(['0', 'SECTION', ...lw([[0, 0], [5, 5], [9, 1]], false)].join('\n')) === null);

// Layout: 1,300 by 1,300 m, 10 m setback, ground cover 0.45, 580 Wp modules of 2.278 by 1.134 m
let l = S.layout(design(), mod, inv, bess);
const expectModules = (1280 * 1280 * 0.45) / (2.278 * 1.134);
check('U12 filling 169 hectares gives the modules the land and spacing allow', l.ok && near(l.modules, expectModules, 6) && near(l.dcMWp, (expectModules * 580) / 1e6, 6), `${l.modules} vs ${Math.round(expectModules)}`);
check('U13 inverters follow the DC to AC ratio', l.inverters === Math.round((l.dcMWp / 1.3) * 1000 / 4400) && near(l.dcac, 1.3, 2) && near(l.acMW, l.inverters * 4.4, 0.01), `${l.inverters} ${l.dcac}`);
check('U14 the land is drawn as a grid of at most about 600 squares, none left over when filling it', l.cells.length >= 100 && l.cells.length <= 640 && l.spare.length === 0 && near(l.cells.reduce((s, c) => s + c.modules, 0), l.modules, 0.001) && l.cells.every((c) => Math.abs(c.x - l.sub.x) > l.sub.w / 2 || Math.abs(c.y - l.sub.y) > l.sub.h / 2), l.cells.length);
let t = S.layout(design({ acTarget: 50 }), mod, inv, bess);
check('U15 asking for 50 MW AC builds 65 MWp and leaves the rest of the land over', t.ok && near(t.dcMWp, 65, 1) && t.spare.length > 0 && t.used < t.usable && near(t.fits, l.dcMWp, 2) && t.stations.length === t.inverters, `${t.dcMWp} ${t.spare.length} ${t.stations.length}`);
check('U16 asking for more than the land can take builds what fits', near(S.layout(design({ acTarget: 500 }), mod, inv, bess).dcMWp, l.dcMWp, 0.01));
const ell = S.tidy([[0, 0], [1000, 0], [1000, 400], [400, 400], [400, 1000], [0, 1000]]);
const le = S.layout(design({ land: { source: 'dxf', points: ell } }), mod, inv, bess);
check('U17 on an L-shaped site every block sits inside the land', le.ok && [...le.cells, ...le.spare].every((c) => S.inside([c.x, c.y], ell)) && near(le.modules, ((640000 - 3200 * 10) * 0.45) / (2.278 * 1.134), 8), le.modules);
check('U18 the substation is on the chosen side', S.layout(design({ side: 'N', acTarget: 20 }), mod, inv, bess).sub.y > 0 && S.layout(design({ side: 'S', acTarget: 20 }), mod, inv, bess).sub.y < 0 && S.layout(design({ side: 'E', acTarget: 20 }), mod, inv, bess).sub.x > 0);
check('U19 land too small for a plant, no land, and no module each say why', !S.layout(design({ land: { source: 'rect', points: rect(15, 15) } }), mod, inv).ok && S.layout(design({ land: { source: '', points: [] } }), mod, inv).why.includes('Give the land first') && S.layout(design(), undefined, inv).why === 'Choose the solar module.');
const lb = S.layout(design({ bessMWh: 498 }), mod, inv, bess);
check('U20 498 MWh of storage takes 100 containers of 5 MWh', lb.bess.n === 100 && lb.bess.mwh === 500 && lb.bess.w > 0 && S.layout(design(), mod, inv, bess).bess.n === 0);
const roof = S.layout(design({ kind: 'roof', land: { source: 'rect', points: rect(120, 60) }, setback: 1, gcr: 0.6 }), mod, { ...inv, kw: 350, central: false }, bess);
check('U21 a 120 by 60 m roof takes about 0.9 MWp', roof.ok && near(roof.dcMWp, (118 * 58 * 0.6 * 580) / (2.278 * 1.134) / 1e6, 8), roof.dcMWp);

// Yield: 1,900 kWh/m², fixed tilt (6%), bifacial 5%, heat loss 0.30 x 25 = 7.5%, other losses 12%, inverter 98.8%
let y = S.yieldOf(design({ ghi: 1900 }), l, mod, inv);
const kwh = 1900 * 1.06 * 1.05 * (1 - 0.075) * 0.88 * 0.988;
check('U22 the yield follows the stated assumptions step by step', y && near(y.kwhPerKwp, kwh, 0.01) && near(y.tempLoss, 7.5, 0.01) && near(y.pr, 100 * 0.925 * 0.88 * 0.988, 0.01), y && y.kwhPerKwp);
check('U23 CUF on DC and on AC', near(y.cufDc, (100 * kwh) / 8760, 0.01) && near(y.cufAc, y.cufDc * l.dcac, 0.01) && near(y.mwh, kwh * l.dcMWp, 0.01), `${y.cufDc} ${y.cufAc}`);
check('U24 trackers use the larger rule-of-thumb gain, and a typed gain replaces it', near(S.yieldOf(design({ ghi: 1900, mount: 'tracker' }), l, mod, inv).kwhPerKwp / y.kwhPerKwp, 1.18 / 1.06, 0.01) && S.yieldOf(design({ ghi: 1900, poaGain: 9 }), l, mod, inv).poaGain === 9);
check('U25 a hotter-running module loses more', S.yieldOf(design({ ghi: 1900 }), l, { ...mod, gamma: -0.35 }, inv).kwhPerKwp < y.kwhPerKwp && S.yieldOf(design({ ghi: 1900 }), l, { ...mod, bifi: 0 }, inv).kwhPerKwp < y.kwhPerKwp);
check('U26 no irradiation, no yield', S.yieldOf(design(), l, mod, inv) === null);
const e = S.iso(100, 0), n = S.iso(0, 100), up = S.iso(0, 0, 10);
check('U27 in the drawing east runs down to the right, north up to the right, height straight up', e[0] > 0 && e[1] > 0 && n[0] > 0 && n[1] < 0 && up[0] === 0 && up[1] === -10);
check('U28 the starting equipment list is all marked as not checked', S.STARTER.length >= 12 && S.STARTER.every((g) => g.verified === false) && ['module', 'inverter', 'bess'].every((k) => S.STARTER.some((g) => g.kind === k)));
done();
