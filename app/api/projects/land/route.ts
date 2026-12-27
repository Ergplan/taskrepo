import { anyUser } from '../../../../lib/auth';
import { saveFile } from '../../../../lib/chat';
import { getState } from '../../../../lib/data';
import { setLand } from '../../../../lib/site-studio';
import { allSites, Refused, seatOf, works } from '../../../../lib/sites';
import { bounds, type Pt } from '../../../../lib/studio';

// Saves the land of a design: its outline in metres (read from a KML or DXF file in the browser, or marked on a picture)
// and, for a picture, a reduced copy of it to lay under the drawing. { site, design, source, points, lat?, lon?, image? }
export async function POST(request: Request) {
  const me = await anyUser();
  if (!me) return Response.json({ error: 'Sign in first.' }, { status: 401 });
  let raw: Record<string, unknown>;
  try {
    raw = (await request.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: 'That request could not be read.' }, { status: 400 });
  }
  try {
    const state = await getState();
    const siteId = String(raw.site ?? '');
    const site = (await allSites(state)).find((s) => s.id === siteId);
    if (!site || !works(seatOf(site, me, state))) throw new Refused('Only the project team can change a design.');
    let image;
    const pic = raw.image as { data?: string; w?: number; h?: number; mPerPx?: number } | undefined;
    if (raw.source === 'image') {
      const bytes = Buffer.from(String(pic?.data ?? '').replace(/^data:image\/jpeg;base64,/, ''), 'base64');
      if (bytes.length < 100 || bytes.length > 1500000 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Refused('That picture could not be read. Use a JPEG or PNG picture of the land.');
      const w = Number(pic?.w), h = Number(pic?.h), mPerPx = Number(pic?.mPerPx);
      if (!(w > 0 && w <= 4000 && h > 0 && h <= 4000 && mPerPx > 0 && mPerPx < 1000)) throw new Refused('Mark a known distance on the picture and give its length in metres.');
      const pts = (Array.isArray(raw.points) ? raw.points : []).filter((p): p is Pt => Array.isArray(p) && p.length === 2 && p.every((v) => typeof v === 'number' && Number.isFinite(v)));
      if (pts.length < 3) throw new Refused('The outline needs at least three corners.');
      const b = bounds(pts); // the outline is stored around its own centre, so the picture's corner moves by the same amount
      const saved = await saveFile(new File([new Uint8Array(bytes)], 'land.jpg', { type: 'image/jpeg' }));
      image = { id: saved.id, w, h, mPerPx, origin: [-(b.x0 + b.x1) / 2, -(b.y0 + b.y1) / 2] as Pt };
    }
    await setLand(siteId, me, state, String(raw.design ?? ''), { source: String(raw.source ?? ''), points: raw.points, lat: raw.lat, lon: raw.lon, image });
    return Response.json({ ok: true });
  } catch (e) {
    if (e instanceof Refused) return Response.json({ error: e.message }, { status: 400 });
    console.error('project land:', e);
    return Response.json({ error: 'The land could not be saved. Try again in a moment.' }, { status: 500 });
  }
}
