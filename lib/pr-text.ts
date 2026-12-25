// Work streams as text a person can type, shared by the editor (in the browser) and the server: a title on its own
// line, then its points, each starting with a dash. A blank line may separate the streams.
export type StreamText = { title: string; points: string[] };
export const streamsText = (streams: StreamText[] = []) => streams.map((s) => [s.title, ...s.points.map((p) => `- ${p}`)].join('\n')).join('\n\n');
export function parseStreams(text: string): StreamText[] {
  const out: StreamText[] = [];
  for (const raw of String(text ?? '').replace(/\r/g, '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const point = line.match(/^[-–•*]\s*(.*)$/);
    if (point && out.length) { if (point[1]) out[out.length - 1].points.push(point[1]); }
    else if (!point) out.push({ title: line.replace(/[:.]$/, '').slice(0, 120), points: [] });
  }
  return out.slice(0, 12);
}
