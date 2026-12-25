# Proposals, on a seeded local copy with Postgres and the stand-in Claude API. Localhost only; generated test values.
import io, json, os, re, zipfile
from playwright.sync_api import sync_playwright

B = os.environ.get('BASE', 'http://localhost:3111'); DATA = os.environ['DATA_DIR'] + '/state.json'
who = json.load(open('/tmp/seed.json')); fails = 0
def check(label, ok, extra=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + label + ('' if ok else '  ' + str(extra)[:400]))
def state(): return json.load(open(DATA))
def docx_text(b):
    x = zipfile.ZipFile(io.BytesIO(b)).read('word/document.xml').decode()
    return ' '.join(re.findall(r'<w:t[^>]*>([^<]*)</w:t>', x))
def saved(pg): pg.wait_for_selector('.pr-saved.saved', timeout=15000)

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    ctx = br.new_context(viewport={'width': 1360, 'height': 900}, accept_downloads=True)
    pg = ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    out = p.request.new_context(base_url=B)
    r = out.get('/api/proposals/abc/docx'); check('P00 signed out: Word download refused', r.status == 401, r.status)
    r = out.get('/api/proposals/abc/pdf'); check('P00b signed out: PDF page refused', r.status == 401, r.status)

    pg.goto(B + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click("button:has-text('Sign in')"); pg.wait_for_url(B + '/')
    check('P01 Proposals is in the left menu', pg.locator('.nav a[href="/proposals"]').count() == 1)
    pg.click('.nav a[href="/proposals"]'); pg.wait_for_url(B + '/proposals')
    check('P02 the empty list says how to start', 'No proposals yet' in pg.inner_text('.pr-empty'))

    # New proposal
    pg.click('text=New proposal'); pg.wait_for_url('**/proposals/new')
    check('P03 five areas of blocks to tick (retainers included), with the starter blocks', pg.locator('.pr-area legend').all_inner_texts() == ['Open access & IEX trading', 'Solar & BESS', 'Energy audit & heat', 'Advisory & ESG', 'Retainers'] and pg.locator('.pr-tick').count() >= 20, pg.locator('.pr-area legend').all_inner_texts())
    check('P04 both letterheads to choose from', pg.locator('.pr-radio').all_inner_texts() == ['JouleWise Advisory Services Pvt. Ltd.', 'Aayuda Energy Ventures LLP'], pg.locator('.pr-radio').all_inner_texts())
    pg.click('button:has-text("Make the proposal")')
    check('P05 a client is required', pg.url.endswith('/proposals/new') and pg.locator('select[name=project]').evaluate('e => !e.validity.valid'))
    pg.select_option('select[name=project]', '__new'); pg.fill('[name=newClient]', 'Ralson Group')
    for t in ['PPA due diligence', 'RE100 roadmap', 'ABT metering and data loggers']: pg.locator('.pr-tick', has_text=t).locator('input').check()
    pg.click('button:has-text("Make the proposal")'); pg.wait_for_url(re.compile(r'/proposals/[0-9a-f]{12}$'))
    pid = pg.url.rsplit('/', 1)[1]
    check('P06 the editor opens with the three stages in library order', pg.locator('.pr-stage .pr-no').all_inner_texts() == ['Part A', 'Part B', 'Part C'] and pg.locator('.pr-stage input').first.input_value() == 'PPA due diligence')
    check('P07 reference made from the prefix, client initials and financial year', re.match(r'JW/RG/2026-27/001 · v1', pg.inner_text('.pr-ref')), pg.inner_text('.pr-ref'))
    check('P08 the new client was added to the app', any(f['name'] == 'Ralson Group' for f in state()['folders']))
    check('P09 unpriced fees are flagged', '1 fixed fee has no rate yet' in pg.inner_text('.pr-total'), pg.inner_text('.pr-total'))

    # Edit and autosave
    op = pg.locator('.pr-main .pr-card').first
    op.locator('label', has_text='To').first.locator('input').fill('M/s Ralson Group (Ralson Tyres)')
    op.locator('label', has_text='Address').locator('textarea').fill('Ralson Nagar\nLudhiana, Punjab')
    roadmap = pg.locator('.pr-stage').nth(1)
    roadmap.locator('input[aria-label=Quantity]').fill('2'); roadmap.locator('input[aria-label="Rate in rupees"]').fill('1500000')
    abt = pg.locator('.pr-stage').nth(2)
    abt.locator('input[aria-label=Quantity]').nth(0).fill('4'); abt.locator('input[aria-label=Quantity]').nth(1).fill('4')
    saved(pg)
    tot = pg.inner_text('.pr-total')
    check('P10 totals and GST in Indian format (30 L + 1 Cr + 1.2 L = 1,31,20,000; GST 23,61,600)', '₹1,31,20,000' in tot and '₹23,61,600' in tot and '₹1,54,81,600' in tot and 'no rate' not in tot, tot)
    pg.reload(); pg.wait_for_selector('.pr-stage'); op = pg.locator('.pr-main .pr-card').first
    check('P11 changes are saved and come back after a reload', pg.locator('.pr-main .pr-card').first.locator('label', has_text='Address').locator('textarea').input_value() == 'Ralson Nagar\nLudhiana, Punjab' and '₹1,31,20,000' in pg.inner_text('.pr-total'))

    # Tick and untick in the editor
    pg.locator('.pr-lib .pr-tick', has_text='IEX approvals').locator('input').check(); saved(pg)
    check('P12 ticking a block adds a stage', pg.locator('.pr-stage').count() == 4 and 'IEX approvals' in pg.locator('.pr-stage').nth(3).locator('input').first.input_value())
    pg.locator('.pr-lib .pr-tick', has_text='IEX approvals').locator('input').click()
    check('P13 unticking asks first, with Cancel', pg.locator('[role=alertdialog]').count() == 1 and pg.locator('[role=alertdialog] button:has-text("Cancel")').count() == 1)
    pg.click('[role=alertdialog] button:has-text("Cancel")')
    check('P14 Cancel keeps the stage', pg.locator('.pr-stage').count() == 4 and pg.locator('.pr-lib .pr-tick', has_text='IEX approvals').locator('input').is_checked())
    pg.locator('.pr-stage').nth(3).locator('button:has-text("Take out")').click(); pg.click('[role=alertdialog] button:has-text("Take it out")'); saved(pg)
    check('P15 Take it out removes it', pg.locator('.pr-stage').count() == 3)

    # Claude drafts the opening
    pg.fill('.pr-claude textarea', 'Four units, 18,300 kVA contract demand in Punjab and MP.')
    pg.click('button:has-text("Draft the opening with Claude")'); pg.wait_for_selector('.pr-claude .pr-hint', timeout=20000); saved(pg)
    check('P16 Claude fills title, background and key figures from the notes', op.locator('label', has_text='Title').first.locator('input').input_value() == 'Open access for M/s Ralson Group (Ralson Tyres).' and '18,300 kVA' in op.locator('label', has_text='Second paragraph').locator('textarea').input_value() and pg.locator('input[aria-label="Figure 1 value"]').input_value() == '18,300 kVA', op.locator('label', has_text='Title').first.locator('input').input_value())

    # Word
    with pg.expect_download() as d: pg.click('button:has-text("Download Word")')
    dl = d.value; b = open(dl.path(), 'rb').read(); txt = docx_text(b)
    check('P17 Word file downloads with a clear name', dl.suggested_filename.startswith('JouleWise_Proposal_Ralson_Group_') and dl.suggested_filename.endswith('.docx'), dl.suggested_filename)
    check('P18 Word file has the client, scope, fees with GST, terms and signatories', all(s in txt for s in ['M/s Ralson Group (Ralson Tyres)', 'SCOPE OF WORK', 'RE100 roadmap', '15,00,000', '1,31,20,000', 'GST at 18%', '1,54,81,600', 'Free of cost', 'Praveen Sharma', 'valid for 30 days', 'Ralson Nagar']), [s for s in ['15,00,000', '1,31,20,000', 'Praveen Sharma'] if s not in txt])
    open('/tmp/pr-test.docx', 'wb').write(b)

    # PDF page
    with ctx.expect_page() as np: pg.click('button:has-text("Download PDF")')
    pdfpg = np.value; pdfpg.wait_for_load_state()
    check('P19 the PDF page opens laid out for A4, with the commercial offer and its total', 'COMMERCIAL OFFER' in pdfpg.inner_text('article').upper() and 'Total ₹' in pdfpg.inner_text('article') and pdfpg.locator('.scr.head img').count() == 1 and pdfpg.url.endswith(f'/api/proposals/{pid}/pdf'))
    pdfpg.close()
    pdf = pg.request.get(f'{B}/api/proposals/{pid}/pdf?noprint')
    pdfpage = ctx.new_page(); pdfpage.goto(f'{B}/api/proposals/{pid}/pdf?noprint'); pdfpage.pdf(path='/tmp/pr-test.pdf', format='A4', print_background=True)
    check('P20 printing to PDF works', os.path.getsize('/tmp/pr-test.pdf') > 20000, os.path.getsize('/tmp/pr-test.pdf')); pdfpage.close()

    # Aayuda letterhead
    pg.select_option('label:has-text("Letterhead") select', 'aayuda'); saved(pg)
    r = pg.request.get(f'{B}/api/proposals/{pid}/docx'); t2 = docx_text(r.body())
    check('P21 switching the letterhead changes the Word file', 'For Aayuda Energy Ventures LLP' in t2 and 'Praveen Sharma' not in t2, t2[-300:])
    pg.select_option('label:has-text("Letterhead") select', 'joulewise'); saved(pg)

    # Accepted -> tasks
    check('P22 Make tasks shows only when accepted', pg.locator('button:has-text("Make tasks")').count() == 0)
    pg.select_option('label:has-text("Status") select', 'accepted'); saved(pg)
    pg.click('button:has-text("Make tasks")')
    check('P23 Make tasks asks for whom, with Cancel', pg.locator('.pr-taskform button:has-text("Cancel")').count() == 1)
    ravi = next(u for u in state()['users'] if u['name'].startswith('Ravi'))
    pg.select_option('.pr-taskform select', ravi['id']); pg.fill('.pr-taskform input[type=date]', '2027-01-15')
    pg.click('.pr-taskform button:has-text("Make 3 tasks")'); pg.wait_for_selector('.pr-tasks', timeout=15000)
    made = [t for t in state()['tasks'] if t['project'] == 'Ralson Group']
    check('P24 one task per stage under the client, for Ravi, with checklists', len(made) == 3 and all(t['assigneeId'] == ravi['id'] and t['due'] == '2027-01-15' for t in made) and len(next(t for t in made if t['title'].startswith('RE100 roadmap'))['checklist']) == 7, [(t['title'], len(t['checklist'])) for t in made])
    check('P25 checklist steps are the point headings', next(t for t in made if t['title'].startswith('RE100 roadmap'))['checklist'][0]['text'] == 'Data and baseline', next(t for t in made if t['title'].startswith('RE100'))['checklist'][:2])
    check('P26 the proposal links to its tasks', pg.locator('.pr-tasks a').count() == 3)

    # Versions
    pg.click('button:has-text("New version")'); pg.wait_for_function(f"!location.pathname.endsWith('{pid}') && location.pathname.startsWith('/proposals/')"); pg.wait_for_selector('.pr-stage')
    v2 = pg.url.rsplit('/', 1)[1]
    check('P27 a new version keeps the reference and content as a draft', 'JW/RG/2026-27/001 · v2' in pg.inner_text('.pr-ref') and pg.locator('label:has-text("Status") select').input_value() == 'draft' and pg.locator('.pr-stage').count() == 3)
    check('P28 versions can be switched', pg.locator('label:has-text("Version") option').count() == 2)
    pg.click('.pr-bar button:has-text("Delete")')
    check('P29 Delete asks first, with Cancel', pg.locator('[role=alertdialog] button:has-text("Cancel")').count() == 1)
    pg.click('[role=alertdialog] button:has-text("Cancel")'); check('P30 Cancel keeps it', pg.locator('[role=alertdialog]').count() == 0)
    pg.click('.pr-bar button:has-text("Delete")'); pg.click('[role=alertdialog] button:has-text("Delete")'); pg.wait_for_url(B + '/proposals')
    items = pg.locator('.pr-list li').all_inner_texts()
    check('P31 after deleting v2, the list shows v1, accepted', len(items) == 1 and 'Accepted' in items[0] and 'JW/RG/2026-27/001' in items[0] and 'v2' not in items[0], items)
    pg.select_option('.pr-filter label:has-text("Status") select', 'lost'); pg.wait_for_url('**status=lost')
    check('P32 status filter', 'No proposals with that status' in pg.inner_text('.pr-empty'))

    # Block library
    pg.goto(B + '/proposals/blocks')
    pg.locator('.pr-blockrow', has_text='RE100 roadmap').click()
    f = pg.locator('.pr-blockform'); f.locator('input[aria-label="Rate in rupees"]').fill('1500000'); f.locator('button:has-text("Save block")').click()
    pg.wait_for_selector('.pr-blockform', state='detached')
    pg.reload(); check('P33 an admin changes a block fee and it stays', '₹15,00,000 per state' in pg.locator('.pr-blockrow', has_text='RE100 roadmap').inner_text())
    pg.click('button:has-text("Add a block to Advisory & ESG")'); f = pg.locator('.pr-blockform')
    f.locator('label:has-text("Title") input').fill('Test block X'); f.locator('label:has-text("Timing") input').fill('Week 1'); f.locator('input[aria-label="Rate in rupees"]').fill('75000'); f.locator('button:has-text("Save block")').click()
    pg.wait_for_selector('.pr-blockform', state='detached'); pg.reload()
    check('P34 a new block is added to its area', '₹75,000 lump sum' in pg.locator('.pr-blockrow', has_text='Test block X').inner_text())
    pg.locator('.pr-blockrow', has_text='Test block X').click(); pg.click('button:has-text("Delete block")')
    check('P35 deleting a block asks first, with Cancel', pg.locator('[role=alertdialog] button:has-text("Cancel")').count() == 1)
    pg.click('[role=alertdialog] button:has-text("Delete")'); pg.wait_for_selector('.pr-blockform', state='detached'); pg.reload()
    check('P36 the block is gone', pg.locator('.pr-blockrow', has_text='Test block X').count() == 0)

    # Letterheads
    pg.goto(B + '/proposals/letterheads')
    forms = pg.locator('.pr-headform'); check('P37 two letterheads, jouleWise with its logo', forms.count() == 2 and forms.nth(0).locator('.pr-logo img').count() == 1)
    a = forms.nth(1); a.locator('label:has-text("Address") input').fill('Test address, Noida'); a.locator('button:has-text("Add a signatory")').click()
    a.locator('input[aria-label=Name]').fill('Test Person'); a.locator('input[aria-label=Role]').fill('Projects')
    a.locator('button:has-text("Save Aayuda")').click(); a.locator('.notice.good').wait_for()
    pg.reload(); a = pg.locator('.pr-headform').nth(1)
    check('P38 letterhead changes are saved', a.locator('label:has-text("Address") input').input_value() == 'Test address, Noida' and a.locator('input[aria-label=Name]').input_value() == 'Test Person')

    # New proposals use the changed block
    pg.goto(B + '/proposals/new?client=BRPL')
    check('P39 New proposal from a client keeps the client and shows the new block fee', pg.locator('select[name=project]').input_value() == 'BRPL' and '₹15,00,000 per state' in pg.locator('.pr-tick', has_text='RE100 roadmap').inner_text())
    pg.locator('input[value=aayuda]').check(); pg.locator('.pr-tick', has_text='Solar plant O&M').locator('input').check(); pg.click('button:has-text("Make the proposal")'); pg.wait_for_url(re.compile(r'/proposals/[0-9a-f]{12}$'))
    check('P40 Aayuda numbering', 'AEV/B/2026-27/001' in pg.inner_text('.pr-ref'), pg.inner_text('.pr-ref'))

    # phone width
    m = ctx.new_page(); m.set_viewport_size({'width': 390, 'height': 844}); m.goto(pg.url); m.wait_for_selector('.pr-stage')
    wide = m.evaluate('document.documentElement.scrollWidth')
    check('P41 the editor fits a phone screen', wide <= 392, wide); m.screenshot(path='/tmp/pr-phone.png', full_page=False); m.close()
    pg.goto(B + f'/proposals/{pid}'); pg.wait_for_selector('.pr-stage'); pg.screenshot(path='/tmp/pr-editor.png', full_page=False)
    check('P42 no script errors', not errs, errs[:2])
    br.close()
print(f'{"ALL PASSED" if not fails else f"{fails} FAILED"}')
