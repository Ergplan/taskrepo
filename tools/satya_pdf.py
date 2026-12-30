# Builds the Satya Renewables activity plan as a PDF from the same plan file the app loads.
import json, sys
from datetime import date
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.lib import colors
from reportlab.lib.styles import ParagraphStyle
from reportlab.platypus import BaseDocTemplate, PageTemplate, Frame, Paragraph, Spacer, Table, TableStyle, KeepTogether, PageBreak
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont

FONTS = sys.argv[3]
for name, f in [('F', 'FiraSans-Regular.ttf'), ('FB', 'FiraSans-SemiBold.ttf'), ('FM', 'FiraSans-Medium.ttf')]: pdfmetrics.registerFont(TTFont(name, f'{FONTS}/{f}'))
plan = json.load(open(sys.argv[1]))
INK, MUTED, BLUE, LINE, WASH = colors.HexColor('#16233a'), colors.HexColor('#5b6b84'), colors.HexColor('#1f5fd6'), colors.HexColor('#d5dce8'), colors.HexColor('#f2f5fa')
def st(name, **kw): return ParagraphStyle(name, fontName=kw.pop('font', 'F'), textColor=kw.pop('color', INK), **kw)
body = st('body', fontSize=10, leading=14.5)
small = st('small', fontSize=8.6, leading=12, color=MUTED)
h1 = st('h1', font='FB', fontSize=22, leading=27, spaceAfter=4)
h2 = st('h2', font='FB', fontSize=14, leading=18, spaceBefore=14, spaceAfter=6, keepWithNext=True)
h3 = st('h3', font='FB', fontSize=10.6, leading=14.5, keepWithNext=True)
cell = st('cell', fontSize=9, leading=12.2)
cellb = st('cellb', font='FM', fontSize=9, leading=12.2)
cellm = st('cellm', fontSize=9, leading=12.2, color=MUTED)
lab = st('lab', font='FM', fontSize=8.6, leading=12, color=MUTED)
bul = st('bul', fontSize=9.6, leading=13.6, leftIndent=11, bulletIndent=0)
def d(s):
    if not s: return ''
    y, m, dd = map(int, s.split('-')); return f"{dd} {date(y, m, dd).strftime('%b %Y')}"
def esc(s): return s.replace('&', '&amp;')
title_of = {a['ref']: a['title'] for s in plan['streams'] for a in s['acts']}

def page(c, doc):
    c.saveState(); w, h = A4
    c.setFont('FB', 12); c.setFillColor(INK); c.drawString(18 * mm, h - 14 * mm, 'joule'); x = 18 * mm + c.stringWidth('joule', 'FB', 12)
    c.setFillColor(BLUE); c.drawString(x, h - 14 * mm, 'Wise')
    c.setFont('F', 8.4); c.setFillColor(MUTED); c.drawRightString(w - 18 * mm, h - 14 * mm, 'Satya Renewables, Jhansi 140 MW AC: activity plan, draft 1')
    c.setStrokeColor(LINE); c.setLineWidth(0.6); c.line(18 * mm, h - 17 * mm, w - 18 * mm, h - 17 * mm)
    c.drawString(18 * mm, 11 * mm, 'jouleWise Advisory Services Pvt Ltd. For the project team; not for circulation outside jouleWise.')
    c.drawRightString(w - 18 * mm, 11 * mm, f'Page {doc.page}')
    c.restoreState()
doc = BaseDocTemplate(sys.argv[2], pagesize=A4, leftMargin=18 * mm, rightMargin=18 * mm, topMargin=23 * mm, bottomMargin=18 * mm,
                      title='Satya Renewables, Jhansi 140 MW AC: activity plan, draft 1', author='jouleWise Advisory Services Pvt Ltd')
doc.addPageTemplates(PageTemplate(id='p', frames=[Frame(doc.leftMargin, doc.bottomMargin, doc.width, doc.height, id='f', leftPadding=0, rightPadding=0, topPadding=0, bottomPadding=0)], onPage=page))
S = []
S += [Paragraph('Activity plan', h1), Paragraph('Satya Renewables Private Limited, 140 MW AC solar park, Jhansi, Uttar Pradesh', st('sub', font='FM', fontSize=11.5, leading=16)),
      Paragraph('Draft 1, 30 December 2026. Project lead: Ajeet Rai.', st('meta', fontSize=9.6, leading=14, color=MUTED, spaceAfter=10))]
S += [Paragraph(esc('This plan lists every activity in the engagement, in the order we expect to do it, with what each one delivers and what we need from Satya Renewables to do it. '
      'It follows the term sheet of 29 December 2026 (ref. JW/SRPL/ADV/2026-27/005), which is with Satya Renewables for review. '
      'Phase 1 starts on 1 January 2027 and runs for 12 months: the energy advisory retainer in three work streams, and the sale of power. '
      'Phase 2, loan advisory and private equity placement, starts only when Satya Renewables asks for it in writing, so it carries no dates here.'), body), Spacer(1, 6),
      Paragraph(esc('<b>The dates are a first proposal, not commitments.</b> They assume the EPC contractor is chosen by the end of March and that land and grid connectivity do not hold up construction. '
      'The project lead should confirm or change them, and name an owner for each activity. The same plan is loaded in the Satya Renewables project on tasks.joulewise.tech, where dates and owners are edited with the pen on each line.').replace('&lt;b&gt;', '<b>').replace('&lt;/b&gt;', '</b>'), body)]

# ---- the plan at a glance
S.append(Paragraph('The plan at a glance', st('h2free', font='FB', fontSize=14, leading=18, spaceBefore=14, spaceAfter=6)))
rows = [[Paragraph(t, lab) for t in ['No.', 'Activity', 'Start', 'End', 'Starts after']]]
styles = [('LINEBELOW', (0, 0), (-1, 0), 0.8, INK), ('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4), ('LEFTPADDING', (0, 0), (-1, -1), 0), ('RIGHTPADDING', (0, 0), (-1, -1), 6)]
for i, s in enumerate(plan['streams'], 1):
    r = len(rows)
    rows.append([Paragraph(str(i), cellb), Paragraph(esc(f"{s['title']}  <font color='#5b6b84'>Part {s['part']}, Phase {s['phase']}</font>"), cellb), '', '', ''])
    styles += [('BACKGROUND', (0, r), (-1, r), WASH), ('SPAN', (1, r), (4, r)), ('LEFTPADDING', (0, r), (0, r), 5)]
    for a in s['acts']:
        rows.append([Paragraph(a['ref'], cellm), Paragraph(esc(a['title']), cell), Paragraph(d(a['start']) or 'Not dated', cell if a['start'] else cellm), Paragraph(d(a['end']), cell), Paragraph(a['after'], cellm)])
        styles.append(('LINEBELOW', (0, len(rows) - 1), (-1, len(rows) - 1), 0.4, LINE)); styles.append(('LEFTPADDING', (0, len(rows) - 1), (0, len(rows) - 1), 5))
S.append(Table(rows, colWidths=[11 * mm, 96 * mm, 24 * mm, 24 * mm, 19 * mm], style=TableStyle(styles), repeatRows=1))

# ---- key dates
S.append(Paragraph('Key dates', h2))
rows = [[Paragraph('Date', lab), Paragraph('Milestone', lab)]] + [[Paragraph(d(x[1]), cellb), Paragraph(esc(x[0]), cell)] for x in sorted(plan['dates'], key=lambda x: x[1])]
S.append(Table(rows, colWidths=[30 * mm, 144 * mm], style=TableStyle([('LINEBELOW', (0, 0), (-1, 0), 0.8, INK), ('LINEBELOW', (0, 1), (-1, -1), 0.4, LINE), ('TOPPADDING', (0, 0), (-1, -1), 4), ('BOTTOMPADDING', (0, 0), (-1, -1), 4), ('LEFTPADDING', (0, 0), (-1, -1), 0)])))
S.append(Paragraph('The equity tranches and the first billing follow the shareholders’ agreement and commissioning, so they are dated once those are known.', st('n', fontSize=9, leading=13, color=MUTED, spaceBefore=5)))

# ---- how the team works, from the term sheet
S.append(Paragraph('How the team works', h2))
for t in ['Two people from the Delhi office work on the project, with frequent visits to Jhansi.',
          'A jouleWise partner joins the project call twice a week, for one hour each.',
          'During construction, progress is checked every day against the EPC and vendor contracts and entered in the Daily site log.',
          'Before a proposal goes to any buyer, the two sides record by email who brought that buyer. This is done every time, without exception.',
          'Vendor offers, prospects, the BESS shortlist and the site log are kept in the tables of the project on tasks.joulewise.tech, and files go to the project’s Files tab.']:
    S.append(Paragraph(esc(t), bul, bulletText='•'))

# ---- every activity in detail
S.append(PageBreak())
S.append(Paragraph('Every activity in detail', h2))
for i, s in enumerate(plan['streams'], 1):
    S.append(Paragraph(esc(f"{i}. {s['title']}"), st('sh', font='FB', fontSize=12.4, leading=16, color=BLUE, spaceBefore=12, spaceAfter=2, keepWithNext=True)))
    S.append(Paragraph(esc(f"Part {s['part']} of the term sheet, Phase {s['phase']}." + (' ' + s['note'].replace('Phase 2. ', '', 1) if s['note'] else '')), st('sn', fontSize=9.2, leading=13, color=MUTED, spaceAfter=4, keepWithNext=True)))
    for a in s['acts']:
        when = f"{d(a['start'])} to {d(a['end'])}" if a['start'] else 'Not dated yet'
        after = f". Starts after {a['after']} ({title_of[a['after']][0].lower() + title_of[a['after']][1:]})" if a['after'] else ''
        if len(after) > 95: after = f". Starts after {a['after']}"
        block = [Spacer(1, 7), Paragraph(esc(f"{a['ref']}  {a['title']}"), h3), Paragraph(esc(when + after + '. Owner: to be named.'), st('w', fontSize=9.2, leading=13, color=MUTED, spaceAfter=3))]
        block += [Paragraph(esc(t), bul, bulletText='•') for t in a['does']]
        block.append(Table([[Paragraph('Deliverable', lab), Paragraph(esc(a['out']), cell)], [Paragraph('Needed from Satya', lab), Paragraph(esc(a['needs']), cell)]], colWidths=[32 * mm, 142 * mm],
                           style=TableStyle([('VALIGN', (0, 0), (-1, -1), 'TOP'), ('TOPPADDING', (0, 0), (-1, -1), 2.5), ('BOTTOMPADDING', (0, 0), (-1, -1), 2.5), ('LEFTPADDING', (0, 0), (-1, -1), 0), ('LINEABOVE', (0, 0), (-1, 0), 0.4, LINE), ('LINEBELOW', (0, -1), (-1, -1), 0.4, LINE)]), spaceBefore=4))
        S.append(KeepTogether(block))

# ---- what is still open
S.append(Paragraph('Points to confirm before the dates are fixed', h2))
for t in ['Has Satya Renewables accepted the term sheet of 29 December 2026 as sent?',
          'What commissioning date is Satya Renewables working to, and are the land and the grid connectivity in place? With the EPC contractor chosen by the end of March, construction has about seven months inside the 12-month term, which is short for 140 MW AC.',
          'Is an EPC contractor already shortlisted, or does the selection start from the beginning?',
          'Will the power be sold as group captive or to third parties? This decides how much work the shareholders’ agreement is, and when it starts.',
          'Who owns each work stream? Every activity in this draft still needs a named owner.']:
    S.append(Paragraph(esc(t), bul, bulletText='•'))
doc.build(S)
