import { feeAmount, feeNumbers, fill, rupees, totals, type Fee, type Issuer, type Proposal } from './proposals';

// The same proposal as the Word file, as a page made for printing: the browser's Save as PDF turns it into the PDF.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rich = (s: string) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const paras = (s: string) => s.split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => `<p>${rich(t)}</p>`).join('');
const date = (d: string) => d.split('-').reverse().join('.');
const amountOf = (f: Fee) => (f.kind === 'free' ? '<b class="a">Nil</b>' : f.kind === 'variable' ? esc(f.amountText) : f.rate ? rupees(feeAmount(f)) : 'To be confirmed');
const rateOf = (f: Fee) => (f.kind === 'free' ? 'Nil' : f.kind === 'variable' ? `<b class="a">${esc(f.rateText)}</b>` : f.rate ? rupees(f.rate) : '—');

export function proposalHtml(pr: Proposal, issuer: Issuer) {
  const A = `#${issuer.accent}`;
  const client = esc(pr.client);
  const nums = feeNumbers(pr.items);
  const t = totals(pr);
  const logo = issuer.logo ? `<img src="${issuer.logo}" alt="${esc(issuer.short)}">` : `<span class="word">${esc(issuer.short)}</span>`;
  let n = 0;
  const h = (text: string) => `<h2><span>${++n}</span>${esc(text)}</h2>`;
  const out: string[] = [];

  out.push(`<header class="lh">${logo}<div class="tag">${esc(issuer.tagline)}</div></header>`);
  out.push(`<div class="refline"><span>Ref: ${esc(pr.ref)}${pr.version > 1 ? ` (v${pr.version})` : ''}</span><span>Date: ${date(pr.date)}</span></div>`);
  out.push(`<p class="to">To,<br><b>${esc(pr.toName || pr.client)}</b>${pr.toAddress.split('\n').filter(Boolean).map((l) => `<br>${esc(l)}`).join('')}</p>`);
  if (pr.kind) out.push(`<p class="eyebrow">/ ${esc(pr.kind)}</p>`);
  out.push(`<h1>${esc(pr.title)}${pr.titleTail ? ` <span class="a">${esc(pr.titleTail)}</span>` : ''}</h1>`);
  if (pr.summary) out.push(`<div class="lead">${paras(pr.summary)}</div>`);
  if (pr.stats.length) out.push(`<div class="stats">${pr.stats.map((s, i) => `<div><small>${esc(s.label)}</small><strong${i === pr.stats.length - 1 ? ' class="a"' : ''}>${esc(s.value)}</strong><em>${esc(s.note)}</em></div>`).join('')}</div>`);
  if (pr.salutation) out.push(`<p>${esc(pr.salutation)}</p>`);
  out.push(paras(fill(pr.intro, pr.client)));
  if (pr.background.trim()) out.push(h('Background') + paras(fill(pr.background, pr.client)));

  if (pr.items.length) {
    out.push(h('Scope of work'));
    const feeSection = n + (pr.why.length || issuer.why.length ? 2 : 1);
    out.push(`<p>The scope is set out stage by stage. Each row says what ${esc(issuer.short)} does, what ${client} receives at the end of the stage, and which fee item in Section ${feeSection} pays for it. Nothing is in the scope that is not in this table.</p>`);
    out.push(`<table class="scope"><thead><tr><th>Stage</th><th>What ${esc(issuer.short)} does</th><th>What ${client} receives</th><th>Fee item</th></tr></thead><tbody>`);
    pr.items.forEach((it, i) => {
      const numbered = it.does.some((d) => d.startsWith('**'));
      const does = numbered
        ? it.does.map((d, k) => `<p class="sm"><b class="a">${i + 1}.${k + 1}</b>&nbsp; ${rich(d)}</p>`).join('')
        : `<ul>${it.does.map((d) => `<li>${rich(d)}</li>`).join('')}</ul>`;
      const free = it.fees.length && it.fees.every((f) => f.kind === 'free');
      const fee = !it.fees.length ? 'Included' : free ? '<b class="a">Free of cost</b>' : `${nums[i].length > 1 ? 'Items' : 'Item'} ${nums[i].join(', ')}`;
      out.push(`<tr><td><b>Stage ${i + 1}</b><small>${esc([it.title, it.timing].filter(Boolean).join(' · '))}</small></td><td>${does}</td><td>${paras(it.receives)}</td><td>${fee}</td></tr>`);
    });
    out.push('</tbody></table>');
  }

  const why = pr.why.length ? pr.why : issuer.why;
  if (why.length) out.push(h(`Why ${issuer.short}`) + `<ul>${why.map((w) => `<li><b>${esc(w.title)}.</b> ${rich(fill(w.text, pr.client))}</li>`).join('')}</ul>`);

  const rows = pr.items.flatMap((it, i) => it.fees.map((f, k) => ({ f, no: nums[i][k], stage: i + 1 })));
  if (rows.length) {
    out.push(h('Commercial offer'));
    out.push('<p>All amounts in Indian rupees, exclusive of GST. Quantities are those envisaged; invoicing is on actual quantities.</p>');
    out.push('<table class="fees"><thead><tr><th class="r">Item</th><th>Description</th><th>Basis</th><th class="r">Qty</th><th class="r">Rate (₹)</th><th class="r">Amount (₹)</th></tr></thead><tbody>');
    for (const { f, no, stage } of rows) out.push(`<tr><td class="r">${no}</td><td>${esc(f.description)} <span class="m">(Stage ${stage})</span></td><td>${esc(f.basis)}</td><td class="r">${f.kind === 'fixed' ? f.qty : '—'}</td><td class="r">${rateOf(f)}</td><td class="r">${amountOf(f)}</td></tr>`);
    if (t.subtotal) {
      out.push(`<tr class="sum"><td></td><td colspan="4">Total of fixed fees</td><td class="r">${rupees(t.subtotal)}</td></tr>`);
      out.push(`<tr class="sum"><td></td><td colspan="4">GST at ${pr.gst}%</td><td class="r">${rupees(t.gst)}</td></tr>`);
      out.push(`<tr class="sum total"><td></td><td colspan="4">Total with GST</td><td class="r a">${rupees(t.total)}</td></tr>`);
    }
    out.push('</tbody></table>');
    if (rows.some((r) => r.f.kind === 'variable')) out.push('<p class="note">Fees shown as a share or a rate are invoiced on actuals as set out against each item, and are not part of the total above.</p>');
    const included = [...new Set(pr.items.flatMap((it) => it.included))];
    const actuals = [...new Set([...pr.items.flatMap((it) => it.actuals), 'GST at the applicable rate on all fees'])];
    out.push(`<h3>Included and at actuals</h3><table class="two"><thead><tr><th>Included in the fees above</th><th>Borne by ${client} at actuals</th></tr></thead><tbody><tr><td><ul>${included.map((x) => `<li>${esc(fill(x, pr.client))}</li>`).join('')}</ul></td><td><ul>${actuals.map((x) => `<li>${esc(fill(x, pr.client))}</li>`).join('')}</ul></td></tr></tbody></table>`);
  }

  out.push(h('Payment terms and schedule'));
  const pay = pr.items.flatMap((it, i) => it.payment.map((line) => {
    const at = line.lastIndexOf(': ');
    return `<tr><td>${nums[i].join(', ') || '—'}</td><td>${esc(at > 0 ? line.slice(0, at) : line)}</td><td class="r">${esc(at > 0 ? line.slice(at + 2) : '')}</td></tr>`;
  }));
  if (pay.length) out.push(`<table><thead><tr><th>Item</th><th>Milestone</th><th class="r">Payment</th></tr></thead><tbody>${pay.join('')}</tbody></table>`);
  out.push(`<h3>Timeline</h3><table><thead><tr><th>S. No.</th><th>Activity</th><th>Timeline</th></tr></thead><tbody>${pr.items.map((it, i) => `<tr><td>${i + 1}</td><td>${esc(it.title)} (Stage ${i + 1})</td><td>${esc(it.timing || 'As agreed')}</td></tr>`).join('')}</tbody></table>`);
  out.push('<p class="note">Payment within 15 days from the date of invoice. The schedule runs from the date of purchase order and receipt of complete data; approvals depend on the respective authorities.</p>');

  out.push(h('Responsibilities and terms'));
  const gives = [...new Set(pr.items.flatMap((it) => it.clientGives))];
  const terms = (pr.terms.length ? pr.terms : issuer.terms).map((x) => `<li><b>${esc(x.title)} —</b> ${rich(fill(x.text, pr.client))}</li>`);
  out.push(`<ul><li><b>${client} —</b> ${gives.length ? `shares ${esc(gives.join(', '))}; ` : ''}nominates a coordinator and provides site access and the documents needed for applications.</li>${terms.join('')}<li><b>Validity —</b> this offer is valid for ${pr.validity} days from the date of issue.</li></ul>`);

  if (issuer.references.length) {
    out.push(h('References'));
    out.push(`<p>${esc(issuer.short)} and its team have worked with the following organisations across the power sector:</p>`);
    out.push(`<table><thead><tr><th>S. No.</th><th>Category</th><th>Organisations</th></tr></thead><tbody>${issuer.references.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.category)}</td><td>${esc(r.orgs)}</td></tr>`).join('')}</tbody></table>`);
    if (issuer.referencesNote) out.push(`<p class="note">${esc(issuer.referencesNote)}</p>`);
  }

  out.push(`<div class="sign"><p>We trust the above is in line with your requirement and look forward to your valued order. For any clarification, please contact the undersigned.</p><p>Thanking you,<br>Yours faithfully,</p><p><b>For ${esc(issuer.legal)}</b></p>`);
  if (issuer.signatories.length) out.push(`<div class="sigs">${issuer.signatories.map((s) => `<div><small class="a">${esc(s.role)}</small><b>${esc(s.name)}</b><span>${esc([s.phone, s.email].filter(Boolean).join(' · '))}</span></div>`).join('')}</div>`);
  out.push(`<p class="addr">${esc([issuer.legal, issuer.address, issuer.web, issuer.email].filter(Boolean).join(' · '))}</p></div>`);

  const title = esc([issuer.short, 'Proposal', pr.client, pr.title].join(' · '));
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
@page { size: A4; margin: 18mm 20mm 18mm; @bottom-left { content: "${esc([issuer.legal, issuer.web, 'Confidential'].filter(Boolean).join(' · '))}"; font: 7pt Arial, sans-serif; color: #6B7278; } @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 7pt Arial, sans-serif; color: #6B7278; } }
* { box-sizing: border-box; }
html { background: #eceee9; }
body { margin: 0; font: 10.5pt/1.45 Arial, Helvetica, sans-serif; color: #3A4047; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.bar { position: sticky; top: 0; display: flex; gap: 12px; align-items: center; justify-content: center; padding: 12px; background: #141517; color: #fff; font: 14px system-ui, sans-serif; }
.bar button { font: 600 14px system-ui, sans-serif; padding: 10px 20px; border: 0; border-radius: 999px; background: ${A}; color: #fff; cursor: pointer; }
.page { width: 210mm; margin: 24px auto; padding: 18mm 20mm; background: #fff; box-shadow: 0 2px 16px rgba(0,0,0,.08); }
.a { color: ${A}; }
b { color: #141517; }
.lh { border-bottom: 1px solid #E3E6E2; padding-bottom: 6px; margin-bottom: 16px; }
.lh img { height: 13mm; display: block; margin-bottom: 4px; }
.lh .word { font-weight: 700; font-size: 20pt; color: ${A}; }
.tag { font-size: 7pt; letter-spacing: .3em; text-transform: uppercase; color: #6B7278; }
.refline { display: flex; justify-content: space-between; font-size: 9pt; color: #6B7278; margin-bottom: 16px; }
.to { margin: 0 0 24px; }
.eyebrow { font-size: 8pt; font-weight: 700; letter-spacing: .3em; text-transform: uppercase; color: ${A}; margin: 0 0 6px; }
h1 { font-size: 20pt; line-height: 1.2; text-transform: uppercase; color: #141517; margin: 0 0 12px; }
.lead { font-size: 11pt; }
p { margin: 0 0 8px; }
.stats { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; border: 1px solid #E3E6E2; margin: 12px 0 20px; }
.stats div { padding: 10px 12px; border-left: 1px solid #E3E6E2; }
.stats div:first-child { border-left: 0; }
.stats small { display: block; font-size: 7pt; letter-spacing: .2em; text-transform: uppercase; color: #6B7278; }
.stats strong { display: block; font-size: 16pt; color: #141517; margin: 4px 0; }
.stats strong.a { color: ${A}; }
.stats em { font-style: normal; font-size: 8pt; color: #6B7278; }
h2 { font-size: 15pt; text-transform: uppercase; color: #141517; margin: 22px 0 10px; break-after: avoid; }
h2 span { color: ${A}; margin-right: 10px; }
h3 { font-size: 12pt; color: #141517; margin: 16px 0 8px; break-after: avoid; }
table { width: 100%; border-collapse: collapse; margin: 0 0 8px; font-size: 9.5pt; }
th { background: #FAFBF9; font-size: 7pt; font-weight: 400; letter-spacing: .15em; text-transform: uppercase; color: #6B7278; text-align: left; }
th, td { border: 1px solid #E3E6E2; padding: 6px 8px; vertical-align: top; }
thead { display: table-header-group; }
tr { break-inside: avoid; }
.scope tr { break-inside: auto; }
.scope td:first-child { width: 18%; }
.scope td:first-child small { display: block; font-size: 8pt; color: #6B7278; }
.scope td:nth-child(2) { width: 41%; }
.scope td:last-child { width: 15%; }
.sm { font-size: 8.5pt; margin-bottom: 5px; }
.r { text-align: right; }
.m { color: #6B7278; }
.sum td { font-weight: 700; color: #141517; }
.total td { background: #F2F9F4; }
.two td { width: 50%; }
ul { margin: 0 0 8px; padding-left: 18px; }
li { margin-bottom: 4px; }
li::marker { color: ${A}; }
.note { font-size: 8pt; color: #6B7278; }
.sign { break-inside: avoid; margin-top: 24px; }
.sigs { display: grid; grid-template-columns: repeat(${Math.max(1, issuer.signatories.length)}, 1fr); gap: 16px; margin: 8px 0 16px; }
.sigs small { display: block; font-size: 7pt; font-weight: 700; letter-spacing: .25em; text-transform: uppercase; }
.sigs b { display: block; font-size: 11pt; }
.sigs span { font-size: 8.5pt; }
.addr { border-top: 1px solid #E3E6E2; padding-top: 6px; font-size: 7.5pt; color: #6B7278; }
@media print { html { background: #fff; } .bar { display: none; } .page { width: auto; margin: 0; padding: 0; box-shadow: none; } }
@media (max-width: 800px) { .page { width: auto; margin: 0; padding: 16px; } }
</style></head><body><div class="bar"><span>To save a PDF, choose <b style="color:#fff">Save as PDF</b> as the printer.</span><button type="button" onclick="print()">Save as PDF</button></div><article class="page">${out.join('\n')}</article><script>if(!/noprint/.test(location.search))addEventListener('load',()=>setTimeout(()=>print(),400))</script></body></html>`;
}
