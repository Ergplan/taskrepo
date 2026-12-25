import {
  AlignmentType, BorderStyle, Document, Footer, Header, ImageRun, LevelFormat, Packer, PageNumber, Paragraph, ShadingType,
  Table, TableCell, TableRow, TabStopType, TextRun, WidthType, type IParagraphOptions, type ParagraphChild,
} from 'docx';
import { feeAmount, feeNumbers, fill, rupees, totals, type Fee, type Issuer, type Proposal, doesLines } from './proposals';

// The Word file of a proposal, laid out like the team's own proposals (the Ralson offer): A4, Arial,
// a letterhead on page 1, a slim header after, scope as a stage table, then fees, payment, timeline, terms.

const W = 9638; // text width in twentieths of a point (A4 less 2 cm margins)
const INK = '141517', BODY = '3A4047', MUTED = '6B7278', LINE = 'E3E6E2', HEAD = 'FAFBF9';

const parseLongDate = (d: string) => {
  const [y, m, day] = d.split('-');
  return `${day}.${m}.${y}`;
};
const run = (text: string, o: Partial<{ bold: boolean; color: string; size: number; caps: boolean; spacing: number }> = {}) =>
  new TextRun({ text, bold: o.bold, color: o.color ?? BODY, size: o.size, allCaps: o.caps, characterSpacing: o.spacing });
// **bold** inside a line
function rich(text: string, o: { color?: string; size?: number; boldColor?: string } = {}): ParagraphChild[] {
  return text.split(/(\*\*[^*]+\*\*)/).filter(Boolean).map((part) =>
    part.startsWith('**') ? run(part.slice(2, -2), { bold: true, color: o.boldColor ?? INK, size: o.size }) : run(part, { color: o.color, size: o.size }));
}
const p = (children: ParagraphChild[], o: IParagraphOptions = {}) => new Paragraph({ spacing: { after: 120, line: 276 }, ...o, children });
const bullet = (children: ParagraphChild[], o: IParagraphOptions = {}) => new Paragraph({ numbering: { reference: 'bul', level: 0 }, spacing: { after: 80, line: 264 }, ...o, children });
const paras = (text: string, size?: number) => text.split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => p(rich(t, { size })));

function cell(children: Paragraph[], width: number, o: { fill?: string; span?: number } = {}) {
  return new TableCell({
    children: children.length ? children : [new Paragraph({ children: [] })],
    width: { size: width, type: WidthType.DXA },
    columnSpan: o.span,
    shading: o.fill ? { type: ShadingType.CLEAR, color: 'auto', fill: o.fill } : undefined,
    margins: { top: 100, bottom: 100, left: 120, right: 120 },
  });
}
const borders = {
  top: { style: BorderStyle.SINGLE, size: 4, color: LINE }, bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE },
  left: { style: BorderStyle.SINGLE, size: 4, color: LINE }, right: { style: BorderStyle.SINGLE, size: 4, color: LINE },
  insideHorizontal: { style: BorderStyle.SINGLE, size: 4, color: LINE }, insideVertical: { style: BorderStyle.SINGLE, size: 4, color: LINE },
};
const headCell = (text: string, width: number, right = false) =>
  cell([new Paragraph({ alignment: right ? AlignmentType.RIGHT : undefined, children: [run(text, { caps: true, size: 14, color: MUTED, spacing: 30 })] })], width, { fill: HEAD });
function table(widths: number[], head: string[] | null, rows: TableCell[][], rightCols: number[] = []) {
  return new Table({
    width: { size: W, type: WidthType.DXA },
    columnWidths: widths,
    borders,
    rows: [
      ...(head ? [new TableRow({ tableHeader: true, children: head.map((h, i) => headCell(h, widths[i], rightCols.includes(i))) })] : []),
      ...rows.map((cells) => new TableRow({ cantSplit: false, children: cells })),
    ],
  });
}
const textCell = (text: string, width: number, o: { right?: boolean; bold?: boolean; color?: string; fill?: string; span?: number; size?: number } = {}) =>
  cell([new Paragraph({ alignment: o.right ? AlignmentType.RIGHT : undefined, children: [run(text, { bold: o.bold, color: o.color, size: o.size })] })], width, o);

const gap = (after = 120) => new Paragraph({ spacing: { after }, children: [] });
const heading = (n: number, text: string, accent: string) =>
  new Paragraph({ keepNext: true, spacing: { before: 360, after: 160 }, children: [run(`${n}  `, { bold: true, color: accent, size: 30 }), run(text.toUpperCase(), { bold: true, color: INK, size: 30 })] });
const sub = (text: string) => new Paragraph({ keepNext: true, spacing: { before: 240, after: 120 }, children: [run(text, { bold: true, color: INK, size: 24 })] });

function logoRun(issuer: Issuer, height: number) {
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(issuer.logo);
  if (!m) return run(issuer.short, { bold: true, color: issuer.accent, size: Math.round(height * 0.9) });
  const bytes = Buffer.from(m[2], 'base64');
  const { w, h } = size(bytes, m[1]);
  return new ImageRun({ type: m[1] === 'png' ? 'png' : 'jpg', data: bytes, transformation: { width: Math.round((height * w) / h), height } });
}
// Width and height of a PNG or JPEG, read from its header.
function size(b: Buffer, kind: string) {
  if (kind === 'png') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
  let i = 2;
  while (i < b.length) {
    const marker = b[i + 1];
    const len = b.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xc3) return { w: b.readUInt16BE(i + 7), h: b.readUInt16BE(i + 5) };
    i += 2 + len;
  }
  return { w: 4, h: 1 };
}

const amountOf = (f: Fee) => (f.kind === 'free' ? 'Nil' : f.kind === 'variable' ? f.amountText : f.rate ? rupees(feeAmount(f)) : 'To be confirmed');
const rateOf = (f: Fee) => (f.kind === 'free' ? 'Nil' : f.kind === 'variable' ? f.rateText : f.rate ? rupees(f.rate) : '—');
const qtyOf = (f: Fee) => (f.kind === 'fixed' ? String(f.qty) : '—');

export async function proposalDocx(given: Proposal, issuer: Issuer): Promise<Buffer> {
  // {issuer} and {validity} in the standard terms are filled in here; {client} is filled where each text is written.
  const named = (s: string) => s.replaceAll('{issuer}', issuer.short).replaceAll('{validity}', String(given.validity));
  const pr: Proposal = { ...given, terms: given.terms.map((t) => ({ title: named(t.title), text: named(t.text) })) };
  const A = issuer.accent;
  const client = pr.client;
  const nums = feeNumbers(pr.items);
  const t = totals(pr);
  const body: (Paragraph | Table)[] = [];

  // Reference, date, addressee
  body.push(new Paragraph({ tabStops: [{ type: TabStopType.RIGHT, position: W }], spacing: { after: 240 }, children: [run(`Ref: ${pr.ref}${pr.version > 1 ? ` (v${pr.version})` : ''}`, { color: MUTED, size: 18 }), new TextRun({ text: '\t' }), run(`Date: ${parseLongDate(pr.date)}`, { color: MUTED, size: 18 })] }));
  body.push(p([run('To,')], { spacing: { after: 0 } }));
  body.push(p([run(pr.toName || client, { bold: true, color: INK })], { spacing: { after: 0 } }));
  if (pr.attn) body.push(p([run(`Kind Attn: ${pr.attn}`)], { spacing: { after: 0 } }));
  for (const line of pr.toAddress.split('\n').filter(Boolean)) body.push(p([run(line)], { spacing: { after: 0 } }));
  if (pr.subject) body.push(p([run('Subject: ', { bold: true, color: INK }), run(pr.subject)], { spacing: { before: 160, after: 0 } }));
  body.push(gap(240));
  if (pr.kind) body.push(p([run(`/ ${pr.kind}`, { bold: true, color: A, caps: true, size: 16, spacing: 60 })]));
  body.push(new Paragraph({ spacing: { after: 200, line: 312 }, children: [run(pr.title.toUpperCase(), { bold: true, color: INK, size: 40 }), ...(pr.titleTail ? [run(` ${pr.titleTail.toUpperCase()}`, { bold: true, color: A, size: 40 })] : [])] }));
  if (pr.summary) body.push(...paras(pr.summary, 22));
  if (pr.stats.length) {
    const w = Math.floor(W / pr.stats.length);
    const widths = pr.stats.map((_, i) => (i === pr.stats.length - 1 ? W - w * (pr.stats.length - 1) : w));
    body.push(table(widths, null, [pr.stats.map((s, i) => cell([
      new Paragraph({ spacing: { after: 60 }, children: [run(s.label, { caps: true, size: 14, color: MUTED, spacing: 30 })] }),
      new Paragraph({ spacing: { after: 60 }, children: [run(s.value, { bold: true, size: 32, color: i === pr.stats.length - 1 ? A : INK })] }),
      new Paragraph({ children: [run(s.note, { size: 16, color: MUTED })] }),
    ], widths[i]))]));
    body.push(gap(200));
  }
  if (pr.salutation) body.push(p([run(pr.salutation)]));
  body.push(...paras(fill(pr.intro, client)));

  let n = 0;
  if (pr.background.trim()) {
    body.push(heading(++n, 'Background', A));
    body.push(...paras(fill(pr.background, client)));
  }

  // Scope of work
  if (pr.items.length) {
    body.push(heading(++n, 'Scope of work', A));
    body.push(p([run(`The scope is set out stage by stage. Each row says what ${issuer.short} does, what ${client} receives at the end of the stage, and which fee item in Section ${n + (issuer.why.length || pr.why.length ? 2 : 1)} pays for it. Nothing is in the scope that is not in this table.`)]));
    const widths = [1750, 3950, 2400, 1538];
    body.push(table(widths, ['Stage', `What ${issuer.short} does`, `What ${client} receives`, 'Fee item'], pr.items.map((it, i) => {
      const lines = doesLines(it);
      const numbered = lines.some((d) => d.startsWith('**'));
      const does = lines.map((d, k) => numbered
        ? new Paragraph({ spacing: { after: 80 }, children: [run(`${i + 1}.${k + 1}  `, { bold: true, color: A, size: 17 }), ...rich(d, { size: 17 })] })
        : bullet(rich(d, { size: 18 }), { spacing: { after: 60 } }));
      const allFree = it.fees.length && it.fees.every((f) => f.kind === 'free');
      const fee = !it.fees.length ? 'Included' : allFree ? 'Free of cost' : `${nums[i].length > 1 ? 'Items' : 'Item'} ${nums[i].join(', ')}`;
      return [
        cell([new Paragraph({ spacing: { after: 40 }, children: [run(`Stage ${i + 1}`, { bold: true, color: INK, size: 20 })] }), new Paragraph({ children: [run([it.title, it.timing].filter(Boolean).join(' · '), { size: 16, color: MUTED })] })], widths[0]),
        cell(does, widths[1]),
        cell(paras(it.receives, 19), widths[2]),
        textCell(fee, widths[3], { bold: !!allFree, color: allFree ? A : BODY, size: 19 }),
      ];
    })));
  }

  // Why us
  const why = pr.why.length ? pr.why : issuer.why;
  if (why.length) {
    body.push(heading(++n, `Why ${issuer.short}`, A));
    for (const w of why) body.push(bullet([run(`${w.title}. `, { bold: true, color: INK }), ...rich(fill(w.text, client))]));
  }

  // Commercial offer
  const feeRows = pr.items.flatMap((it, i) => it.fees.map((f, k) => ({ f, no: nums[i][k], stage: i + 1 })));
  if (feeRows.length) {
    body.push(heading(++n, 'Commercial offer', A));
    body.push(p([run('All amounts in Indian rupees, exclusive of GST. Quantities are those envisaged; invoicing is on actual quantities.')]));
    const widths = [700, 3500, 1450, 700, 1550, 1738];
    const rows = feeRows.map(({ f, no, stage }) => [
      textCell(String(no), widths[0], { right: true }),
      cell([new Paragraph({ children: [run(f.description), run(` (Stage ${stage})`, { color: MUTED })] })], widths[1]),
      textCell(f.basis, widths[2]),
      textCell(qtyOf(f), widths[3], { right: true }),
      textCell(rateOf(f), widths[4], { right: true, bold: f.kind === 'variable', color: f.kind === 'variable' ? A : BODY }),
      textCell(amountOf(f), widths[5], { right: true, bold: f.kind === 'free', color: f.kind === 'free' ? A : BODY }),
    ]);
    if (t.subtotal) {
      const sumRow = (label: string, value: number, strong = false) => [
        textCell('', widths[0], { fill: strong ? 'F2F9F4' : undefined }),
        textCell(label, widths[1] + widths[2] + widths[3] + widths[4], { span: 4, bold: true, color: INK, fill: strong ? 'F2F9F4' : undefined }),
        textCell(rupees(value), widths[5], { right: true, bold: true, color: strong ? A : INK, fill: strong ? 'F2F9F4' : undefined }),
      ];
      rows.push(sumRow('Total of fixed fees', t.subtotal), sumRow(`GST at ${pr.gst}%`, t.gst), sumRow('Total with GST', t.total, true));
    }
    body.push(table(widths, ['Item', 'Description', 'Basis', 'Qty', 'Rate (₹)', 'Amount (₹)'], rows, [0, 3, 4, 5]));
    if (feeRows.some((r) => r.f.kind === 'variable')) body.push(p([run('Fees shown as a share or a rate are invoiced on actuals as set out against each item, and are not part of the total above.', { size: 17, color: MUTED })], { spacing: { before: 80, after: 120 } }));

    const included = [...new Set(pr.items.flatMap((it) => it.included))];
    const actuals = [...new Set([...pr.items.flatMap((it) => it.actuals), 'GST at the applicable rate on all fees'])];
    body.push(sub('Included and at actuals'));
    body.push(table([W / 2, W / 2], ['Included in the fees above', `Borne by ${client} at actuals`], [[
      cell(included.map((x) => bullet([run(fill(x, client), { size: 19 })], { spacing: { after: 60 } })), W / 2),
      cell(actuals.map((x) => bullet([run(fill(x, client), { size: 19 })], { spacing: { after: 60 } })), W / 2),
    ]]));
  }

  // Payment terms and timeline
  const pay = pr.items.flatMap((it, i) => it.payment.map((line) => {
    const at = line.lastIndexOf(': ');
    return { items: nums[i].join(', ') || '—', what: at > 0 ? line.slice(0, at) : line, share: at > 0 ? line.slice(at + 2) : '' };
  }));
  body.push(heading(++n, 'Payment terms and schedule', A));
  if (pay.length) {
    const widths = [1000, 6338, 2300];
    body.push(table(widths, ['Item', 'Milestone', 'Payment'], pay.map((r) => [textCell(r.items, widths[0]), textCell(r.what, widths[1]), textCell(r.share, widths[2], { right: true })]), [2]));
  }
  body.push(sub('Timeline'));
  const tw = [800, 5538, 3300];
  body.push(table(tw, ['S. No.', 'Activity', 'Timeline'], pr.items.map((it, i) => [textCell(String(i + 1), tw[0]), textCell(`${it.title} (Stage ${i + 1})`, tw[1]), textCell(it.timing || 'As agreed', tw[2])])));
  body.push(p([run('Payment within 15 days from the date of invoice. The schedule runs from the date of purchase order and receipt of complete data; approvals depend on the respective authorities.', { size: 17, color: MUTED })], { spacing: { before: 80 } }));

  // Responsibilities and terms
  body.push(heading(++n, 'Responsibilities and terms', A));
  const gives = [...new Set(pr.items.flatMap((it) => it.clientGives))];
  body.push(bullet([run(`${client} — `, { bold: true, color: INK }), run(`${gives.length ? `shares ${gives.join(', ')}; ` : ''}nominates a coordinator and provides site access and the documents needed for applications.`)]));
  for (const term of pr.terms.length ? pr.terms : issuer.terms) body.push(bullet([run(`${term.title} — `, { bold: true, color: INK }), ...rich(fill(term.text, client))]));
  body.push(bullet([run('Validity — ', { bold: true, color: INK }), run(`this offer is valid for ${pr.validity} days from the date of issue.`)]));

  // References
  if (issuer.references.length) {
    body.push(heading(++n, 'References', A));
    body.push(p([run(`${issuer.short} and its team have worked with the following organisations across the power sector:`)]));
    const rw = [800, 2900, 5938];
    body.push(table(rw, ['S. No.', 'Category', 'Organisations'], issuer.references.map((r, i) => [textCell(String(i + 1), rw[0]), textCell(r.category, rw[1]), textCell(r.orgs, rw[2])])));
    if (issuer.referencesNote) body.push(p([run(issuer.referencesNote, { size: 17, color: MUTED })], { spacing: { before: 80 } }));
  }

  // Sign-off
  body.push(gap(240));
  body.push(p([run('We trust the above is in line with your requirement and look forward to your valued order. For any clarification, please contact the undersigned.')], { keepNext: true }));
  body.push(p([run('Thanking you,')], { spacing: { after: 0 }, keepNext: true }));
  body.push(p([run('Yours faithfully,')], { keepNext: true }));
  body.push(p([run(`For ${issuer.legal}`, { bold: true, color: INK })], { spacing: { before: 200, after: 160 }, keepNext: true }));
  if (issuer.signatories.length) {
    const sw = issuer.signatories.map(() => Math.floor(W / issuer.signatories.length));
    sw[sw.length - 1] = W - sw.slice(0, -1).reduce((a, b) => a + b, 0);
    const none = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
    body.push(new Table({
      width: { size: W, type: WidthType.DXA }, columnWidths: sw,
      borders: { top: none, bottom: none, left: none, right: none, insideHorizontal: none, insideVertical: none },
      rows: [new TableRow({ children: issuer.signatories.map((s, i) => new TableCell({
        width: { size: sw[i], type: WidthType.DXA },
        children: [
          new Paragraph({ spacing: { after: 40 }, children: [run(s.role, { caps: true, bold: true, size: 14, color: A, spacing: 40 })] }),
          new Paragraph({ spacing: { after: 20 }, children: [run(s.name, { bold: true, color: INK })] }),
          new Paragraph({ children: [run([s.phone, s.email].filter(Boolean).join(' · '), { size: 17 })] }),
        ],
      })) })],
    }));
  }
  body.push(new Paragraph({ spacing: { before: 240 }, border: { top: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 6 } }, children: [run([issuer.legal, issuer.address, issuer.web, issuer.email].filter(Boolean).join(' · '), { size: 15, color: MUTED })] }));

  const slim = new Header({ children: [new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: W }],
    border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } },
    children: [logoRun(issuer, 20), new TextRun({ text: '\t' }), run([pr.kind, client, pr.ref].filter(Boolean).join(' · '), { caps: true, size: 13, color: MUTED, spacing: 30 })],
  })] });
  const first = new Header({ children: [
    new Paragraph({ spacing: { after: 60 }, children: [logoRun(issuer, 38)] }),
    new Paragraph({ border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } }, children: [run(issuer.tagline, { caps: true, size: 14, color: MUTED, spacing: 60 })] }),
  ] });
  const footer = new Footer({ children: [new Paragraph({
    tabStops: [{ type: TabStopType.RIGHT, position: W }],
    border: { top: { style: BorderStyle.SINGLE, size: 4, color: LINE, space: 4 } },
    children: [
      run([issuer.legal, issuer.web, 'Confidential'].filter(Boolean).join(' · '), { size: 14, color: MUTED }),
      new TextRun({ text: '\tPage ', size: 14, color: MUTED }), new TextRun({ children: [PageNumber.CURRENT], size: 18, color: INK }),
      new TextRun({ text: ' of ', size: 14, color: MUTED }), new TextRun({ children: [PageNumber.TOTAL_PAGES], size: 18, color: INK }),
    ],
  })] });

  const doc = new Document({
    creator: issuer.legal,
    title: [pr.title, pr.titleTail].filter(Boolean).join(' '),
    styles: { default: { document: { run: { font: 'Arial', size: 21, color: BODY } } } },
    numbering: { config: [{ reference: 'bul', levels: [{ level: 0, format: LevelFormat.BULLET, text: '▪', alignment: AlignmentType.LEFT, style: { run: { color: A }, paragraph: { indent: { left: 360, hanging: 240 } } } }] }] },
    sections: [{
      properties: { titlePage: true, page: { size: { width: 11906, height: 16838 }, margin: { top: 1134, right: 1134, bottom: 1134, left: 1134, header: 567, footer: 567 } } },
      headers: { first, default: slim },
      footers: { first: footer, default: footer },
      children: body,
    }],
  });
  return Packer.toBuffer(doc);
}

export const fileName = (pr: Proposal, issuer: Issuer, ext: string) =>
  `${issuer.short}_Proposal_${pr.client}_${pr.title}${pr.version > 1 ? `_v${pr.version}` : ''}`.replace(/[^\p{L}\p{N} ._-]+/gu, ' ').replace(/\s+/g, '_').slice(0, 120) + `.${ext}`;
