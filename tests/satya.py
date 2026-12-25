# The Satya Renewables retainer proposal made in the proposal editor, as a person would, then printed. Checks that the
# editor's fields reach the printed page in the house design: cover, work streams, commercial offer, key terms, terms.
import json, os, re, sys
sys.path.insert(0, os.path.dirname(__file__))
from satya_data import SATYA
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); OUT = os.environ.get('OUT', '/tmp/satya')
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:300]}'), flush=True)
A, B = SATYA['items']
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = b.new_page(viewport={'width': 1680, 'height': 1000}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)[:200]))
    pg.goto(BASE + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click('button:has-text("Sign in")'); pg.wait_for_url(BASE + '/')
    pg.goto(BASE + '/clients'); pg.locator('summary', has_text='+ New client').click(); f = pg.locator('details.newclient form'); f.locator('[name=name]').fill('Satya Renewables'); f.locator('button:has-text("Add client")').click(); pg.wait_for_url('**project=Satya**')
    pg.goto(BASE + '/proposals/new?type=retainer'); f = pg.locator('form.pr-new'); f.locator('[name=project]').select_option('Satya Renewables')
    f.locator('label.pr-tick', has_text='Energy advisory retainer').locator('input').check(); f.locator('button:has-text("Make the proposal")').click(); pg.wait_for_url(re.compile(r'/proposals/[0-9a-f]{8,}$')); pid = pg.url.rsplit('/', 1)[1]
    pg.wait_for_selector('article.pr-stage')
    check('S01 the editor opens with the retainer as Part A and the preview beside it', pg.locator('article.pr-stage .pr-no').first.inner_text() == 'Part A' and pg.locator('.pr-prev iframe').count() == 1)
    L = lambda label: pg.get_by_label(label, exact=False).first
    L('To (the company)').fill(SATYA['toName']); L('Kind Attn').fill(SATYA['attn']); pg.locator('.pr-card input[type=date]').first.fill(SATYA['date'])
    L('Words for the strip').fill(SATYA['tag']); L('Title').fill(SATYA['title']); L('Subject').fill(SATYA['subject'])
    L('Opening paragraph').fill(SATYA['intro']); L('Second paragraph').fill(SATYA['background'])
    for k, s in enumerate(SATYA['stats']):
        pg.get_by_label(f'Figure {k + 1} value').fill(s['value']); pg.get_by_label(f'Figure {k + 1} label').fill(s['label'])
    def part(card, it):
        card.get_by_label('Title of this part').fill(it['title']); card.get_by_label('Timing or term').fill(it['timing'])
        card.get_by_label('How it is charged').fill(it['label']); card.get_by_label('Summary for the cover').fill(it['receives'])
        card.get_by_label('Opening sentence on the scope page').fill(it.get('lead', ''))
        card.locator('textarea.pr-ws').fill('\n\n'.join('\n'.join([s['title']] + ['- ' + x for x in s['points']]) for s in it.get('streams', [])))
        card.locator('label', has_text='cope lines').locator('textarea').fill('\n'.join(it['does']))
        fee = it['fees'][0]
        card.get_by_label('Kind of fee').select_option(fee['kind']); card.get_by_label('Fee description').fill(fee['description']); card.get_by_label('Basis').fill(fee['basis'])
        if fee['kind'] == 'fixed': card.get_by_label('Quantity').fill(str(fee['qty'])); card.get_by_label('Rate in rupees').fill(str(fee['rate']))
        else: card.get_by_label('Rate', exact=True).fill(fee['rateText'])
        if fee.get('gstIncl'): card.get_by_label('GST included').check()
        card.locator('summary', has_text='Payment, what is outside').click()
        card.get_by_label('Payment (one a line').fill('\n'.join(it['payment'])); card.get_by_label('Outside the fee, at actuals').fill('\n'.join(it['actuals']))
        card.get_by_label('Included in the fee').fill('\n'.join(it['included']))
    part(pg.locator('article.pr-stage').nth(0), A)
    pg.locator('aside.pr-lib label', has_text='PPA due diligence').locator('input').check(); pg.wait_for_function('document.querySelectorAll("article.pr-stage").length === 2')
    # a ticked block lands in the library's order, here above the retainer: fill it in as Part B, then move it down
    new = pg.locator('article.pr-stage').nth(0)
    check('S01b the ticked block is added as a part', new.get_by_label('Title of this part').input_value() == 'PPA due diligence')
    part(new, B)
    new.get_by_label('Move down').click(); pg.wait_for_timeout(300)
    check('S01c parts can be put in order', pg.locator('article.pr-stage').nth(0).get_by_label('Title of this part').input_value() == A['title'] and pg.locator('article.pr-stage').nth(1).locator('.pr-no').inner_text() == 'Part B')
    pg.wait_for_timeout(3500)
    saved = next(x for x in json.load(open(os.environ['DATA_DIR'] + '/proposals.json'))['list'] if x['id'] == pid)
    check('S02 everything typed in the editor is saved', saved['attn'] == SATYA['attn'] and saved['subject'] == SATYA['subject'] and saved['tag'] == SATYA['tag'] and len(saved['items']) == 2 and len(saved['items'][0]['streams']) == 4 and saved['items'][0]['streams'][0]['points'][1].startswith('PVsyst') and saved['items'][1]['fees'][0].get('gstIncl') is True and saved['items'][0]['fees'][0]['rate'] == 300000, json.dumps(saved)[:300])
    check('S03 a retainer proposal starts with its key terms and the standard terms and conditions', len(saved.get('keyTerms', [])) == 2 and len(saved['terms']) == 14 and saved['terms'][1]['title'] == 'Retainer')
    frame = pg.frame_locator('.pr-prev iframe'); pg.wait_for_timeout(1200)
    prev = frame.locator('body').inner_text()
    check('S04 the preview shows the proposal as it will print, updated after saving', 'JHANSI' in prev.upper() and 'Debt syndication'.upper() in prev.upper() and 'Kind Attn: Shri Alok Gupta' in prev, prev[:200])
    pg.screenshot(path=OUT + '/editor.png')
    pg.goto(BASE + f'/api/proposals/{pid}/pdf?noprint=1'); pg.wait_for_timeout(700)
    text = pg.inner_text('body')
    want = ['Satya Renewables Private Limited', 'Kind Attn: Shri Alok Gupta', '24 December 2026', 'RETAINER ENGAGEMENT', 'Techno-commercial proposal for a retainer engagement', 'PART A', 'WORK STREAM', 'PVsyst analysis', 'PART B', 'COMMERCIAL OFFER', '₹3 lakh', 'per month', 'Extra, as applicable', '₹9 lakh', 'per MW DC', 'Included', 'OUTSIDE THE FEE', 'Liaisoning cost is excluded', 'KEY TERMS', 'TERMS AND CONDITIONS', 'Governing law and disputes', 'ACCEPTED FOR', 'AUTHORISED SIGNATORY AND DATE']
    missing = [w for w in want if w.upper() not in text.upper()]
    check('S05 the printed page carries every part of the sample: cover, work streams, commercial offer, key terms, terms, signatures', not missing, missing)
    check('S06 no placeholder is left unfilled', not re.search(r'\{(client|issuer|validity)\}', text))
    pg.pdf(path=OUT + '/made.pdf', prefer_css_page_size=True, print_background=True)
    import subprocess
    pages = int(re.search(r'Pages:\s+(\d+)', subprocess.run(['pdfinfo', OUT + '/made.pdf'], capture_output=True, text=True).stdout).group(1))
    ptext = subprocess.run(['pdftotext', '-layout', OUT + '/made.pdf', '-'], capture_output=True, text=True).stdout
    squashed = re.sub(r'\s+', '', ptext).upper()
    check('S07 it prints as four A4 pages, each with the strip at the top and the address and page number at the foot', pages == 4 and all(f'PAGE{n}/4' in squashed for n in (1, 2, 3, 4)) and squashed.count('PROPOSAL/SATYARENEWABLES/JHANSI130MWAC') == 4 and squashed.count('SALES@JOULEWISE.COM') == 4, (pages, squashed[:200]))
    r = pg.request.get(BASE + f'/api/proposals/{pid}/docx')
    open(OUT + '/made.docx', 'wb').write(r.body())
    word = ' '.join(subprocess.run(['pandoc', '-t', 'plain', OUT + '/made.docx'], capture_output=True, text=True).stdout.split())
    check('S08 the Word file carries the same content, work streams included', r.status == 200 and 'Kind Attn: Shri Alok Gupta' in word and 'PVsyst' in word and 'Debt syndication' in word and '{issuer}' not in word, word[:200])
    check('S09 no script errors in the editor', not errs, errs[:3])
    b.close()
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED'); sys.exit(1 if fails else 0)
