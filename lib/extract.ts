import { inflateRawSync } from 'node:zlib';

// Turns an uploaded file into something Claude can read. PDFs and pictures go to Claude as they are; Word, Excel and
// PowerPoint files are zip archives of XML, so their text is read out here (no extra packages); plain text is used as is.

export type Readable =
  | { kind: 'pdf'; data: string }
  | { kind: 'image'; data: string; media: 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp' }
  | { kind: 'text'; text: string; note?: string }
  | { kind: 'none'; note: string };

const MAX_TEXT = 120_000; // characters handed to Claude per file

// The files inside a zip archive (only what is needed: names and stored or deflated contents).
export function unzip(buf: Buffer): Map<string, Buffer> {
  const out = new Map<string, Buffer>();
  let end = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) if (buf.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(end + 10);
  let p = buf.readUInt32LE(end + 16);
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extra = buf.readUInt16LE(p + 30);
    const comment = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    p += 46 + nameLen + extra + comment;
    if (buf.readUInt32LE(local) !== 0x04034b50) continue;
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const raw = buf.subarray(start, start + size);
    try {
      if (method === 0) out.set(name, raw);
      else if (method === 8) out.set(name, inflateRawSync(raw, { maxOutputLength: 40 * 1024 * 1024 }));
    } catch {
      /* a damaged entry is skipped */
    }
  }
  return out;
}

const decode = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d))).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&amp;/g, '&');

// Word: paragraphs and table cells, in order.
function docx(files: Map<string, Buffer>) {
  const xml = files.get('word/document.xml')?.toString('utf8');
  if (!xml) throw new Error('no document');
  return xml
    .replace(/<\/w:p>\s*<\/w:tc>/g, '</w:tc>')
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br[^>]*\/>/g, '\n')
    .replace(/<\/w:tc>/g, ' | ')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/w:tr>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .split('\n').map((l) => decode(l).replace(/\s*\|\s*$/, '').trimEnd()).filter((l, i, a) => l || (i > 0 && a[i - 1])).join('\n');
}

const colIndex = (ref: string) => [...ref.replace(/\d+/g, '')].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

// Excel: every sheet as tab-separated rows, with its name. Shared strings and inline strings are resolved.
function xlsx(files: Map<string, Buffer>) {
  const shared = [...(files.get('xl/sharedStrings.xml')?.toString('utf8') ?? '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => decode([...m[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join('')));
  const book = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const rels = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const target = new Map([...rels.matchAll(/<Relationship\b[^>]*>/g)].map((r) => [/Id="([^"]+)"/.exec(r[0])?.[1] ?? '', /Target="([^"]+)"/.exec(r[0])?.[1] ?? '']));
  const sheets = [...book.matchAll(/<sheet\b[^>]*>/g)].map((m) => ({ name: decode(/name="([^"]*)"/.exec(m[0])?.[1] ?? 'Sheet'), file: target.get(/r:id="([^"]+)"/.exec(m[0])?.[1] ?? '') ?? '' }));
  const parts: string[] = [];
  for (const sh of sheets.length ? sheets : [{ name: 'Sheet1', file: 'worksheets/sheet1.xml' }]) {
    const pathIn = sh.file.startsWith('/') ? sh.file.slice(1) : `xl/${sh.file.replace(/^\.\//, '')}`;
    const xml = files.get(pathIn)?.toString('utf8');
    if (!xml) continue;
    const rows: string[] = [];
    for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
      const cells: string[] = [];
      for (const c of r[1].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = c[1];
        const inner = c[2] ?? '';
        const ref = /r="([A-Z]+\d+)"/.exec(attrs)?.[1];
        const type = /t="([^"]+)"/.exec(attrs)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner)?.[1];
        let value = '';
        if (type === 's' && v !== undefined) value = shared[Number(v)] ?? '';
        else if (type === 'inlineStr') value = decode([...inner.matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map((t) => t[1]).join(''));
        else if (v !== undefined) value = decode(v);
        const at = ref ? colIndex(ref) : cells.length;
        while (cells.length < at) cells.push('');
        cells[at] = value.replace(/[\t\n\r]+/g, ' ');
      }
      if (cells.some((x) => x)) rows.push(cells.join('\t'));
    }
    parts.push(`Sheet "${sh.name}" (${rows.length} rows):\n${rows.join('\n')}`);
  }
  if (!parts.length) throw new Error('no sheets');
  return parts.join('\n\n');
}

// PowerPoint: the text of each slide, numbered.
function pptx(files: Map<string, Buffer>) {
  const slides = [...files.keys()].filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/(\d+)\.xml/.exec(a)![1]) - Number(/(\d+)\.xml/.exec(b)![1]));
  if (!slides.length) throw new Error('no slides');
  return slides.map((n, i) => `Slide ${i + 1}:\n${files.get(n)!.toString('utf8').replace(/<\/a:p>/g, '\n').replace(/<[^>]+>/g, '').split('\n').map((l) => decode(l).trim()).filter(Boolean).join('\n')}`).join('\n\n');
}

const cap = (text: string): Readable => {
  const clean = text.replace(/\u0000/g, '').trim();
  if (!clean) return { kind: 'none', note: 'The file has no readable text.' };
  return clean.length > MAX_TEXT ? { kind: 'text', text: clean.slice(0, MAX_TEXT), note: `Only the first ${MAX_TEXT.toLocaleString('en-IN')} characters were read; the file is longer.` } : { kind: 'text', text: clean };
};

export function readableOf(name: string, type: string, bytes: Buffer): Readable {
  const ext = (/\.([a-z0-9]+)$/i.exec(name)?.[1] ?? '').toLowerCase();
  const head = bytes.subarray(0, 8);
  if (ext === 'pdf' || type === 'application/pdf' || head.toString('latin1').startsWith('%PDF')) return { kind: 'pdf', data: bytes.toString('base64') };
  const images: Record<string, 'image/png' | 'image/jpeg' | 'image/gif' | 'image/webp'> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
  const media = images[ext] ?? ((Object.values(images) as string[]).includes(type) ? (type as 'image/png') : undefined);
  if (media) return { kind: 'image', data: bytes.toString('base64'), media };
  try {
    if (ext === 'docx') return cap(docx(unzip(bytes)));
    if (ext === 'xlsx' || ext === 'xlsm') return cap(xlsx(unzip(bytes)));
    if (ext === 'pptx') return cap(pptx(unzip(bytes)));
  } catch {
    return { kind: 'none', note: `The ${ext.toUpperCase()} file could not be opened. It may be damaged or protected.` };
  }
  if (['doc', 'xls', 'ppt'].includes(ext)) return { kind: 'none', note: `Old-style .${ext} files cannot be read. Save it as .${ext}x or PDF and upload again.` };
  if (/^(txt|csv|tsv|md|json|xml|html?|log|eml)$/.test(ext) || type.startsWith('text/') || type === 'application/json') return cap(bytes.toString('utf8'));
  // Anything else: try it as text if it looks like text.
  const sample = bytes.subarray(0, 2000).toString('utf8');
  if (!/[\u0000-\u0008\u000e-\u001f]/.test(sample) && !sample.includes('\ufffd')) return cap(bytes.toString('utf8'));
  return { kind: 'none', note: 'This kind of file cannot be read. PDF, pictures, Word, Excel, PowerPoint, CSV and text files can.' };
}
