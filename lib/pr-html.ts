import { FONT_CSS } from './pr-fonts';
import { chargeLabel, feeAmount, fill, rupees, totals, type Fee, type Issuer, type Item, type Line, type Proposal } from './proposals';
import { typeOf } from './pr-types';

// The proposal as a page laid out for A4 in the house design: a cover letter with the headline figures and one card per
// part, the scope of each part as work streams, the commercial offer with what is outside the fee and the key terms,
// and the terms and conditions with the signature blocks. The browser's Save as PDF turns it into the PDF; the strip at
// the top and the address and page number at the foot of every page are drawn by the page rules.
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const rich = (s: string) => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
const paras = (s: string) => s.split(/\n+/).map((t) => t.trim()).filter(Boolean).map((t) => `<p>${rich(t)}</p>`).join('');
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const longDate = (d: string) => {
  const [y, m, day] = d.split('-').map(Number);
  return `${day} ${MONTHS[m - 1] ?? ''} ${y}`;
};
const count = (n: number) => ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve'][n] ?? String(n);
const letter = (i: number) => String.fromCharCode(65 + (i % 26));
// Rs 3,00,000 reads better as ₹3 lakh; odd amounts stay in full.
export function money(n: number) {
  const short = (v: number, unit: string) => (Number.isInteger(v * 100) ? `₹${String(Math.round(v * 100) / 100)} ${unit}` : '');
  return (n >= 1e7 && short(n / 1e7, 'crore')) || (n >= 1e5 && short(n / 1e5, 'lakh')) || `₹${rupees(n)}`;
}
const feeBig = (f: Fee) => (f.kind === 'free' ? 'Nil' : f.kind === 'variable' ? f.rateText || f.amountText : f.rate ? money(f.rate) : 'To be confirmed');
const feeUnit = (f: Fee) => {
  if (f.kind === 'free') return '';
  const basis = f.basis.charAt(0).toLowerCase() + f.basis.slice(1);
  if (f.kind === 'variable') return [basis, f.rateText && f.amountText !== 'As agreed' ? f.amountText : ''].filter(Boolean).join(' · ');
  return f.qty > 1 && !/month/.test(basis) ? `${basis} × ${f.qty}` : basis;
};

export function proposalHtml(pr: Proposal, issuer: Issuer) {
  const A = `#${issuer.accent}`;
  const client = pr.client;
  const f2 = (s: string) => fill(s, client).replaceAll('{issuer}', issuer.short).replaceAll('{validity}', String(pr.validity));
  const to = pr.toName || client;
  const type = typeOf(pr.type);
  const strip = ['Proposal', client, pr.tag ?? ''].filter(Boolean);
  const kick = (a: string, b = '') => `<p class="kick"><b>${esc(a)}</b>${b ? ` <i>/</i> ${esc(b)}` : ''}</p>`;
  const dash = (items: string[]) => `<ul class="dash">${items.map((x) => `<li>${rich(f2(x))}</li>`).join('')}</ul>`;
  const out: string[] = [];

  // ---- cover
  const tiles = pr.stats.length
    ? pr.stats.map((s) => ({ value: s.value, label: [s.label, s.note].filter(Boolean).join(', ') }))
    : pr.items.flatMap((it) => it.fees).filter((f) => f.kind !== 'free' && feeBig(f).length <= 12 && feeBig(f) !== 'To be confirmed').slice(0, 4)
        .map((f) => ({ value: feeBig(f), label: `${feeUnit(f)}, ${f.gstIncl ? 'incl. GST' : 'plus GST'}` }));
  const tile = (t: { value: string; label: string }) => {
    const fee = /^(₹|rs\.?\s)/i.test(t.value) || /%/.test(t.value);
    const words = t.value.trim().split(/\s+/);
    const small = !fee && words.length > 1 ? words.pop()! : '';
    return `<div class="tile${fee ? ' fee' : ''}"><strong>${esc(words.join(' '))}${small ? ` <small>${esc(small)}</small>` : ''}</strong><span>${esc(t.label)}</span></div>`;
  };
  out.push(`<section class="cover">
    <div class="tohead"><div><p class="lbl">To</p><p class="to"><b>${esc(to)}</b>${pr.attn ? `<br>Kind Attn: ${esc(pr.attn)}` : ''}${pr.toAddress.split('\n').filter(Boolean).map((l) => `<br>${esc(l)}`).join('')}</p></div>
    <p class="ref"><span>Ref.</span> ${esc(pr.ref)}${pr.version > 1 ? ` (v${pr.version})` : ''}<br><span>Date</span> ${esc(longDate(pr.date))}</p></div>
    ${pr.kind ? kick(pr.kind, type?.engagement ?? '') : ''}
    <h1>${esc([pr.title, pr.titleTail].filter(Boolean).join(' '))}</h1>
    ${pr.subject ? `<div class="subject"><p class="lbl">Subject</p><p>${esc(f2(pr.subject))}</p></div>` : ''}
    ${pr.salutation ? `<p class="dear">${esc(pr.salutation)}</p>` : ''}
    ${paras(f2(pr.intro))}${paras(f2(pr.background))}${paras(f2(pr.summary))}
    ${tiles.length ? `<div class="tiles n${tiles.length}">${tiles.map(tile).join('')}</div>` : ''}
    ${pr.items.length ? `<div class="cards">${pr.items.map((it, i) => `<div class="card">${kick(`Part ${letter(i)}`, chargeLabel(it))}<h3>${esc(it.title)}</h3><p>${rich(f2(it.receives || it.lead || ''))}</p></div>`).join('')}</div>` : ''}
  </section>`);

  // ---- scope of work, part by part
  const scopeOf = (it: Item, i: number) => {
    const heads = !it.streams?.length && it.does.length > 1 && it.does.every((d) => /^\*\*[^*]+\*\*/.test(d));
    const streams = it.streams?.length
      ? it.streams.map((s) => ({ title: s.title, body: dash(s.points) }))
      : heads ? it.does.map((d) => ({ title: d.match(/^\*\*([^*]+?)\.?\*\*/)![1], body: `<p>${rich(f2(d.replace(/^\*\*[^*]+\*\*\s*/, '')))}</p>` })) : [];
    const plain = it.streams?.length || !heads ? it.does : [];
    return `<div class="part">${kick(`Part ${letter(i)}`, 'Scope of work')}
      <h2>${esc(it.title)}${it.timing ? `, ${esc(it.timing)}` : ''}</h2>
      ${it.lead ? `<p class="lead">${rich(f2(it.lead))}</p>` : ''}
      ${streams.length ? `<div class="streams">${streams.map((s, k) => `<div class="card ws"><p class="kick ws"><em>${k + 1}</em> Work stream</p><h3>${esc(s.title)}</h3>${s.body}</div>`).join('')}</div>` : ''}
      ${plain.length ? `<div class="card wide">${dash(plain)}</div>` : ''}
      ${it.clientGives.length ? `<p class="gives"><b>From ${esc(client)}:</b> ${esc(it.clientGives.join('; '))}.</p>` : ''}
    </div>`;
  };
  if (pr.items.length) out.push(`<section class="scope">${pr.items.map(scopeOf).join('')}</section>`);

  // ---- commercial offer
  const t = totals(pr);
  const monthly = pr.items.some((it) => it.fees.some((f) => f.kind === 'fixed' && /month/i.test(f.basis)));
  const rows = pr.items.flatMap((it, i) => (it.fees.length ? it.fees : [null]).map((f, k) => {
    const sub = k ? f?.description ?? '' : it.streams?.length ? `${count(it.streams.length)} work streams${it.timing ? `, ${it.timing}` : ''}` : it.included.slice(0, 3).join(', ') || it.timing;
    return `<tr${k ? ' class="more"' : ''}><td class="pt">${k ? '' : letter(i)}</td>
      <td>${k ? '' : `<b>${esc(it.title)}</b>`}${sub ? `<span>${esc(f2(sub))}</span>` : ''}</td>
      <td class="fee">${f ? `<strong>${esc(feeBig(f))}</strong><span>${esc(feeUnit(f))}</span>` : '—'}</td>
      <td>${!f || f.kind === 'free' ? '—' : f.gstIncl ? 'Included' : 'Extra, as applicable'}</td>
      <td>${k ? '' : it.payment.map((p) => esc(f2(p))).join('<br>')}</td></tr>`;
  }));
  const outside = [...new Set(pr.items.flatMap((it) => it.actuals))];
  const keyTerms = pr.keyTerms ?? [];
  if (pr.items.length) out.push(`<section class="offer">${kick('Commercial offer', 'Fee and payment')}<h2>Commercial offer</h2>
    <table><thead><tr><th>Part</th><th>Service</th><th>Fee</th><th>GST</th><th>Payment</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    ${t.subtotal && !monthly && pr.items.flatMap((it) => it.fees).filter((f) => f.kind === 'fixed').length > 1 ? `<p class="sum">Fixed fees ₹${rupees(t.subtotal)} · GST at ${pr.gst}% ₹${rupees(t.gst)} · <b>Total ₹${rupees(t.total)}</b></p>` : ''}
    ${outside.length ? `<div class="outside"><p class="lbl">Outside the fee</p>${outside.map((x) => `<p>${esc(f2(x))}${/[.!?]$/.test(x) ? '' : '.'}</p>`).join('')}</div>` : ''}
    ${keyTerms.length ? `${kick('Payment and exit', 'Key terms')}<h2>Key terms</h2><div class="cards">${keyTerms.map((k) => `<div class="card">${kick(...(k.title.split(/\s*\/\s*/, 2) as [string, string?]))}<p>${rich(f2(k.text))}</p></div>`).join('')}</div>` : ''}
    ${pr.terms.length ? '<p class="next">The full terms and conditions are on the next page.</p>' : ''}
  </section>`);

  // ---- why us (only where the proposal carries it), terms and signatures
  const lines = (list: Line[]) => list.map((l, i) => `<li><em>${String(i + 1).padStart(2, '0')}</em><p>${l.title ? `<b>${esc(f2(l.title))}.</b> ` : ''}${rich(f2(l.text))}</p></li>`).join('');
  out.push(`<section class="terms">
    ${pr.why.length ? `${kick(`Why ${issuer.short}`)}<h2>Why ${esc(issuer.short)}</h2><div class="cards why">${pr.why.map((w) => `<div class="card"><h3>${esc(w.title)}</h3><p>${rich(f2(w.text))}</p></div>`).join('')}</div>` : ''}
    ${pr.terms.length ? `${kick('Terms and conditions')}<h2>Terms and conditions</h2><ol class="tc">${lines(pr.terms)}</ol>` : ''}
    <p class="close">We look forward to working with ${esc(client)}.</p>
    <div class="cards sign"><div class="card"><p class="lbl">For</p><h4>${esc(issuer.legal)}</h4><p class="lbl line">Authorised signatory</p></div>
    <div class="card"><p class="lbl">Accepted for</p><h4>${esc(to)}</h4><p class="lbl line">Authorised signatory and date</p></div></div>
  </section>`);

  const foot = [[issuer.legal, issuer.address].filter(Boolean).join(' · '), [issuer.email, issuer.phone, issuer.web].filter(Boolean).join(' · ')];
  // In the page's top margin the logo is drawn through a small wrapper that fixes its height, whatever its own size.
  const logoBox = issuer.logo ? `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="230" height="32"><image href="${issuer.logo}" width="230" height="32" preserveAspectRatio="xMinYMid meet"/></svg>`).toString('base64')}` : '';
  const css = (s: string) => s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const logoMark = issuer.logo ? `<img src="${issuer.logo}" alt="${esc(issuer.short)}">` : `<span class="word">${esc(issuer.short)}</span>`;
  const stripHtml = strip.map((s, i) => (i ? esc(s) : `<b>${esc(s)}</b>`)).join(' <i>/</i> ');
  const title = esc(`${pr.ref} ${pr.client}`);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><style>
${FONT_CSS}
:root { --a: color-mix(in srgb, ${A} 80%, #000); --ink: #1d1e20; --text: #26282b; --mute: #6f716c; --line: #cdc7bb; --page: #f7f5f0; --card: #fffdf9; --amber: #95500a; }
@page { size: A4; margin: 34mm 17mm 24mm; background: #f7f5f0;
  @top-left { ${issuer.logo ? `content: url("${logoBox}");` : `content: "${css(issuer.short)}"; font: 800 17pt 'Inter Tight', sans-serif; color: #1d1e20;`} vertical-align: middle; padding-top: 7mm; border-bottom: .6pt solid #cdc7bb; margin-bottom: 8mm; }
  @top-right { content: "${css(strip.join('  /  ').toUpperCase())}"; font: 500 6pt 'IBM Plex Mono', monospace; letter-spacing: .3em; color: #6f716c; vertical-align: middle; padding-top: 7mm; border-bottom: .6pt solid #cdc7bb; margin-bottom: 8mm; }
  @bottom-left { content: "${css(foot[0])}\\A ${css(foot[1])}"; white-space: pre; font: 400 5.6pt/1.7 'IBM Plex Mono', monospace; letter-spacing: .04em; color: #6f716c; vertical-align: top; padding-top: 3mm; border-top: .6pt solid #cdc7bb; margin-top: 6mm; }
  @bottom-right { content: "PAGE " counter(page) " / " counter(pages); font: 500 5.6pt 'IBM Plex Mono', monospace; letter-spacing: .3em; color: #6f716c; vertical-align: top; padding-top: 5.5mm; border-top: .6pt solid #cdc7bb; margin-top: 6mm; } }
* { box-sizing: border-box; }
html { background: var(--page); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { margin: 0; font: 400 9.9pt/1.55 'Inter Tight', 'Helvetica Neue', Arial, sans-serif; color: var(--text); letter-spacing: -.005em; }
p { margin: 0 0 7pt; }
b, h1, h2, h3, h4 { color: var(--ink); }
b { font-weight: 600; }
.bar { position: sticky; top: 0; z-index: 2; display: flex; gap: 12px; align-items: center; justify-content: center; padding: 12px; background: #141517; color: #fff; font: 14px system-ui, sans-serif; }
.bar button { font: 600 14px system-ui, sans-serif; padding: 10px 20px; border: 0; border-radius: 999px; background: ${A}; color: #fff; cursor: pointer; }
.page { width: 210mm; margin: 24px auto; padding: 12mm 17mm 14mm; background: var(--page); box-shadow: 0 2px 18px rgba(0,0,0,.12); }
.scr { display: flex; justify-content: space-between; align-items: center; gap: 16px; }
.scr.head { padding-bottom: 5mm; margin-bottom: 7mm; border-bottom: .6pt solid var(--line); }
.scr.head img { height: 8.5mm; display: block; }
.scr .word { font: 800 17pt 'Inter Tight', sans-serif; color: var(--ink); }
.scr.foot { margin-top: 10mm; padding-top: 3mm; border-top: .6pt solid var(--line); align-items: flex-start; }
.mono, .lbl, .kick, .ref, .scr .strip, .scr.foot { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
.scr .strip, .lbl, .kick { font-size: 6pt; font-weight: 500; letter-spacing: .3em; text-transform: uppercase; color: var(--mute); margin: 0; }
.scr .strip b, .kick b { color: var(--a); font-weight: 500; }
.scr .strip i, .kick i { font-style: normal; opacity: .6; }
.scr.foot { font-size: 5.6pt; line-height: 1.7; color: var(--mute); letter-spacing: .04em; }
section + section { margin-top: 12mm; }
.tohead { display: flex; justify-content: space-between; gap: 12mm; margin-bottom: 9mm; }
.to { margin: 4pt 0 0; font-size: 9.6pt; line-height: 1.45; }
.ref { margin: 0; text-align: right; font-size: 6.6pt; line-height: 2; color: var(--ink); white-space: nowrap; }
.ref span { color: var(--mute); }
h1 { margin: 5pt 0 12pt; max-width: 132mm; font: 800 25pt/1.02 'Inter Tight', sans-serif; letter-spacing: -.035em; text-transform: uppercase; text-wrap: balance; }
h2 { margin: 4pt 0 9pt; font: 800 13.5pt/1.1 'Inter Tight', sans-serif; letter-spacing: -.03em; text-transform: uppercase; }
h3 { margin: 5pt 0 6pt; font: 700 8.6pt/1.2 'Inter Tight', sans-serif; letter-spacing: -.01em; text-transform: uppercase; }
h4 { margin: 8pt 0 0; font: 700 10pt/1.2 'Inter Tight', sans-serif; }
.subject { border-left: 2.2pt solid var(--a); padding: 3pt 0 3pt 9pt; margin: 0 0 15pt; }
.subject p:last-child { margin: 3pt 0 0; font-weight: 600; color: var(--ink); }
.dear { margin-bottom: 9pt; }
.tiles { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6pt; margin: 14pt 0 11pt; }
.tiles.n1, .tiles.n2 { grid-template-columns: repeat(2, 1fr); } .tiles.n3 { grid-template-columns: repeat(3, 1fr); }
.tile, .card { background: var(--card); border: .6pt solid var(--line); break-inside: avoid; }
.tile { padding: 10pt 10pt 11pt; min-height: 23mm; }
.tile strong { display: block; font: 800 16.5pt/1.1 'Inter Tight', sans-serif; letter-spacing: -.035em; color: var(--ink); }
.tile.fee strong { color: var(--a); text-transform: uppercase; }
.tile small { font: 500 7.4pt 'Inter Tight', sans-serif; letter-spacing: 0; }
.tile span { display: block; margin-top: 6pt; font: 400 5.4pt/1.7 'IBM Plex Mono', monospace; letter-spacing: .28em; text-transform: uppercase; color: var(--mute); }
.cards { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7pt; }
.card { padding: 11pt 12pt 9pt; }
.card p:last-child, .card ul:last-child { margin-bottom: 2pt; }
.part + .part { margin-top: 13pt; }
.lead { max-width: 135mm; font-size: 10pt; color: var(--ink); margin-bottom: 11pt; }
.streams { display: grid; grid-template-columns: repeat(2, 1fr); gap: 7pt; }
.kick.ws { display: flex; align-items: center; gap: 6pt; }
.kick.ws em { display: inline-grid; place-items: center; width: 10pt; height: 10pt; border: .6pt solid var(--a); border-radius: 50%; font: 500 5.4pt 'IBM Plex Mono', monospace; letter-spacing: 0; color: var(--a); }
.card.wide { margin-top: 7pt; }
.streams + .card.wide { margin-top: 7pt; }
.dash { list-style: none; margin: 0; padding: 0; }
.dash li { position: relative; padding-left: 10pt; margin-bottom: 5pt; font-size: 9.3pt; line-height: 1.5; }
.dash li::before { content: "–"; position: absolute; left: 0; color: var(--a); }
.gives { margin: 8pt 0 0; font-size: 8.4pt; color: var(--mute); }
table { width: 100%; border-collapse: collapse; background: var(--card); border: .6pt solid var(--line); margin-bottom: 10pt; }
th { font: 500 5.6pt 'IBM Plex Mono', monospace; letter-spacing: .28em; text-transform: uppercase; color: var(--mute); text-align: left; padding: 8pt 8pt; border-bottom: .9pt solid var(--line); }
td { padding: 12pt 8pt 13pt; vertical-align: top; border-top: .6pt solid var(--line); font-size: 9.5pt; line-height: 1.45; }
th:nth-child(2) { width: 31%; } th:nth-child(3) { width: 21%; } th:nth-child(4) { width: 14%; }
tr.more td { border-top-style: dotted; }
td span { display: block; }
td b { font-weight: 700; }
td.pt { width: 9mm; font: 500 6pt 'IBM Plex Mono', monospace; color: var(--a); padding-top: 13pt; }
td.fee { white-space: nowrap; }
td.fee strong { font: 800 12pt/1.2 'Inter Tight', sans-serif; letter-spacing: -.03em; color: var(--a); }
td.fee span { font-size: 7.4pt; margin-top: 2pt; }
.sum { text-align: right; font-size: 8.8pt; }
.outside { background: var(--card); border: .6pt solid var(--line); border-left: 2.2pt solid var(--amber); padding: 8pt 11pt 5pt; margin-bottom: 15pt; break-inside: avoid; }
.outside .lbl { color: var(--amber); margin-bottom: 5pt; }
.outside p { margin-bottom: 2pt; }
.next { margin-top: 13pt; font-size: 8.2pt; }
.tc { list-style: none; margin: 0; padding: 0; columns: 2; column-gap: 9mm; }
.tc li { display: flex; gap: 8pt; margin-bottom: 7.5pt; break-inside: avoid; font-size: 7.3pt; line-height: 1.52; }
.tc em { flex: none; font: 500 5.6pt/1.9 'IBM Plex Mono', monospace; letter-spacing: .1em; color: var(--a); }
.tc p { margin: 0; }
.close { margin: 12pt 0 9pt; font-size: 9.4pt; }
.sign .card { padding: 11pt 12pt; min-height: 30mm; display: flex; flex-direction: column; }
.sign .line { margin-top: auto; padding-top: 6pt; border-top: .6pt solid var(--line); }
.why { margin-bottom: 14pt; }
html.embed .bar { display: none; } html.embed .page { margin: 0 auto; box-shadow: none; }
@media print { html, .page { background: var(--page); } .bar, .scr { display: none; } .page { width: auto; margin: 0; padding: 0; box-shadow: none; }
  section + section { margin-top: 0; break-before: page; } }
@media (max-width: 800px) { html:not(.embed) .page { width: auto; margin: 0; padding: 16px; } html:not(.embed) .tiles { grid-template-columns: 1fr 1fr; } html:not(.embed) .tc { columns: 1; } }
</style></head><body><div class="bar"><span>To save a PDF, choose <b style="color:#fff">Save as PDF</b> as the printer.</span><button type="button" onclick="print()">Save as PDF</button></div><article class="page"><div class="scr head">${logoMark}<p class="strip">${stripHtml}</p></div>${out.join('\n')}<div class="scr foot"><span>${esc(foot[0])}<br>${esc(foot[1])}</span></div></article><script>if(!/noprint/.test(location.search))addEventListener('load',()=>setTimeout(()=>print(),400));if(/embed/.test(location.search)){const d=document.documentElement;d.classList.add('embed');const fit=()=>{d.style.zoom=Math.min(1,innerWidth/800)};fit();addEventListener('resize',fit);try{addEventListener('load',()=>scrollTo(0,+sessionStorage.prY||0));addEventListener('scroll',()=>{sessionStorage.prY=scrollY})}catch(e){}}</script></body></html>`;
}
