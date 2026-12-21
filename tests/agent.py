# Ask Claude, on a seeded local copy with the stand-in Claude API (mockclaude.mjs). Localhost only; generated test values.
# Start the app with ANTHROPIC_API_KEY=test-key-local ANTHROPIC_API_URL=http://127.0.0.1:3333 and the mock on 3333.
import io, json, os, re, sys, zipfile
from playwright.sync_api import sync_playwright

B = os.environ.get('BASE', 'http://localhost:3111'); DATA = os.environ['DATA_DIR'] + '/state.json'; LOG = os.environ.get('MOCK_LOG', '/tmp/mockclaude.jsonl')
who = json.load(open('/tmp/seed.json')); fails = 0
def check(label, ok, extra=''):
    global fails
    fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + label + ('' if ok else '  ' + str(extra)[:400]))
def state(): return json.load(open(DATA))
def calls(): return [json.loads(l) for l in open(LOG) if l.strip()]
def bad_calls(): return [c for c in calls() if c['bad']]

# test files
def docx(text):
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED)
    z.writestr('[Content_Types].xml', '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>')
    paras = ''.join(f'<w:p><w:r><w:t xml:space="preserve">{line}</w:t></w:r></w:p>' for line in text.split('\n'))
    z.writestr('word/document.xml', f'<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>{paras}<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Unit</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>kWh &amp; cost</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>')
    z.close(); return b.getvalue()
def xlsx():
    b = io.BytesIO(); z = zipfile.ZipFile(b, 'w', zipfile.ZIP_DEFLATED)
    z.writestr('xl/workbook.xml', '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Bills" sheetId="1" r:id="rId1"/></sheets></workbook>')
    z.writestr('xl/_rels/workbook.xml.rels', '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>')
    z.writestr('xl/sharedStrings.xml', '<sst><si><t>Month</t></si><si><t>Units</t></si><si><t>October</t></si></sst>')
    z.writestr('xl/worksheets/sheet1.xml', '<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row r="2"><c r="A2" t="s"><v>2</v></c><c r="C2"><v>48250</v></c></row></sheetData></worksheet>')
    z.close(); return b.getvalue()
PDF = b'%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj 2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj 3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF'
os.makedirs('/tmp/agentfiles', exist_ok=True)
open('/tmp/agentfiles/dasna-note.docx', 'wb').write(docx('Dasna Unit 2 bills note\nThe monthly open access savings review moves to 15 Jan 2027.\nOctober bills are in.'))
open('/tmp/agentfiles/bills.xlsx', 'wb').write(xlsx())
open('/tmp/agentfiles/scan.pdf', 'wb').write(PDF)
open('/tmp/agentfiles/minutes.txt', 'w').write('Minutes of the plant review. Action: meter readings to be shared.')

def wait_reply(pg, n_before, timeout=20000):
    pg.wait_for_function(f"Number(document.querySelector('.ag-talk')?.dataset.turns) > {n_before} && !document.querySelector('.ag-wait')", timeout=timeout)
def bots(pg): return int(pg.locator('.ag-talk').get_attribute('data-turns') or 0)

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    pg = br.new_page(viewport={'width': 1280, 'height': 900}); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(B + '/login'); pg.fill('[name=email]', who['email']); pg.fill('[name=password]', who['password']); pg.click("button:has-text('Sign in')"); pg.wait_for_url(B + '/')
    check('A01 Ask Claude is in the left menu', pg.locator('.nav a[href="/agent"]').count() == 1)
    pg.click('.nav a[href="/agent"]'); pg.wait_for_url(B + '/agent')
    groups = pg.locator('.ag-group h2').all_inner_texts()
    check('A02 the page opens with groups of example questions and uses', groups[:4] == ['Ask about the work', 'Get things done', 'Work from a file', 'Learn the app'] and pg.locator('.ag-ex').count() >= 12, groups)
    check('A03 the examples use real clients and people from the app', any('Haldiram' in t or 'BRPL' in t or 'Moon' in t or 'SAEL' in t for t in pg.locator('.ag-ex').all_inner_texts()) and any('Ravi' in t for t in pg.locator('.ag-ex').all_inner_texts()))

    # a question: looked up with a tool, answered with a link
    n = bots(pg); pg.locator('.ag-group').first.locator('.ag-ex').first.click(); wait_reply(pg, n)
    bot = pg.locator('.ag-bot').last
    check('A04 a question is answered from the app data, with a task link', 'open tasks' in bot.inner_text() and bot.locator('a[href^="/?task="]').count() == 1, bot.inner_text())
    c = calls()[-2:]
    check('A05 Claude got the tools, the app guide and the person, and called list_tasks', 'list_tasks' in c[0]['tools'] and 'attach_file' in c[0]['tools'] and 'haldiram_tasks' in c[0]['tools'] and 'Left menu' in c[0]['system'] and 'Asha Verma (the person you are helping)' in c[0]['system'] and c[0]['out']['content'][0]['name'] == 'list_tasks' and c[0]['model'] == 'claude-sonnet-5-5', c[0]['tools'])
    check('A06 every request was well formed', not bad_calls(), bad_calls()[:1])

    # numbers
    n = bots(pg); pg.fill('.ag-box textarea', 'How is the team doing on time?'); pg.keyboard.press('Enter'); wait_reply(pg, n)
    check('A07 team numbers come from team_overview', 'Whole team' in pg.locator('.ag-bot').last.inner_text(), pg.locator('.ag-bot').last.inner_text())

    # a file: read, task found, three changes proposed
    before = state()
    n = bots(pg)
    pg.set_input_files('.ag-attach input', '/tmp/agentfiles/dasna-note.docx')
    check('A08 the picked file shows in the box with its size and a remove button', pg.locator('.ag-box .chip', has_text='dasna-note.docx').count() == 1 and pg.locator('.ag-box .chip button').count() == 1)
    pg.fill('.ag-box textarea', 'Read this and update the task it belongs to'); pg.click('.ag-box button:has-text("Send")'); wait_reply(pg, n)
    pg.wait_for_selector('.ag-plan', timeout=15000)
    plan = pg.locator('.ag-plan')
    titles = plan.locator('li b').all_inner_texts()
    check('A09 the file was read and three changes proposed', titles == ['Change task details', 'Post a comment', 'Attach the file to the task'], titles)
    check('A10 the proposal says what changes', 'Due:' in plan.inner_text() and '→ 15 Jan' in plan.inner_text() and 'dasna-note.docx' in plan.inner_text(), plan.inner_text())
    sent = [c for c in calls() if any('<attachment name="dasna-note.docx">' in (b.get('text') or '') for m in c['messages'] for b in m['content'])]
    txt = next((b['text'] for m in sent[0]['messages'] for b in m['content'] if '<attachment' in (b.get('text') or '')), '') if sent else ''
    check('A11 the Word file reached Claude as text, tables and & included', 'moves to 15 Jan 2027' in txt and 'Unit | kWh & cost' in txt, txt[:300])
    check('A12 nothing changed before Do it', state()['tasks'] == before['tasks'])
    m = re.search(r'/\?task=([0-9a-f]{12})', pg.locator('.ag-bot').last.inner_html()); tid = m.group(1) if m else ''
    # leave the comment out, do the other two
    plan.locator('li', has_text='Post a comment').locator('input[type=checkbox]').uncheck()
    check('A13 unticking one changes the button to Do 2', plan.locator('button.primary').inner_text() == 'Do 2')
    n = bots(pg); plan.locator('button.primary').click(); wait_reply(pg, n)
    t = next(x for x in state()['tasks'] if x['id'] == tid)
    check('A14 Do it made the ticked changes only', t['due'] == '2027-01-15' and len(t.get('files', [])) == 1 and not any('review moved to 15 Jan' in c['text'] for c in t.get('comments', [])), t)
    dones = pg.locator('.ag-done').all_inner_texts()
    check('A15 the conversation shows what was done', any('Done: Change task details' in d for d in dones) and any('Done: Attach the file' in d for d in dones), dones)
    check('A16 Claude heard that one was left out', '2 done, 1 left out' in pg.locator('.ag-bot').last.inner_text(), pg.locator('.ag-bot').last.inner_text())
    check('A17 still well formed after decisions', not bad_calls(), bad_calls()[:1])
    f = t['files'][0]
    r = pg.request.get(B + f"/api/file/{f['id']}")
    check('A18 the attached file opens from the task, for the team', r.status == 200 and r.body()[:2] == b'PK')
    pg.goto(B + f'/?task={tid}')
    check('A19 the task shows its file', pg.locator(f'#t-{tid} .taskfiles a', has_text='dasna-note.docx').count() == 1)
    ask = pg.locator(f'#t-{tid} a:has-text("Ask Claude")')
    check('A20 Ask Claude on a task opens the agent for that task', ask.get_attribute('href') == f'/agent?task={tid}')

    # persistence and New conversation
    pg.goto(B + '/agent')
    try: pg.wait_for_function("document.querySelectorAll('.ag-bot').length >= 3", timeout=5000)  # read back from the browser once the page has loaded
    except Exception: pass
    check('A21 the conversation is still there after leaving the page', pg.locator('.ag-bot').count() >= 3)
    pg.click('.ag-new summary'); pg.click('.ag-new button:has-text("Cancel")')
    check('A22 Cancel keeps the conversation', pg.locator('.ag-bot').count() >= 3)
    pg.click('.ag-new summary'); pg.click('.ag-new button:has-text("Clear it")')
    check('A23 Clear it starts a new one', pg.locator('.ag-bot').count() == 0 and pg.locator('.ag-start').count() == 1)

    # Cancel on a proposal
    n = bots(pg); pg.fill('.ag-box textarea', 'Assign Ravi a task to collect the Dasna bills'); pg.keyboard.press('Enter'); wait_reply(pg, n)
    pg.wait_for_selector('.ag-plan')
    check('A24 a new task is proposed with person, client, date and steps', all(s in pg.locator('.ag-plan').inner_text() for s in ['Collect Dasna bills', 'For: Ravi Kumar', 'Client: Moon Beverages', 'Due: 10 Jan', 'Steps: Ask plant; Scan bills']), pg.locator('.ag-plan').inner_text())
    count0 = len(state()['tasks'])
    n = bots(pg); pg.click('.ag-plan button:has-text("Cancel")'); wait_reply(pg, n)
    check('A25 Cancel makes no change, and says so', len(state()['tasks']) == count0 and 'You cancelled' in pg.locator('.ag-note').last.inner_text())

    # files of every kind reach Claude in the right form
    n = bots(pg); pg.set_input_files('.ag-attach input', ['/tmp/agentfiles/bills.xlsx', '/tmp/agentfiles/scan.pdf']); pg.fill('.ag-box textarea', 'What is in these minutes?'); pg.keyboard.press('Enter'); wait_reply(pg, n)
    last = calls()[-1]['messages']
    blocks = [b for m in last for b in m['content']]
    xl = next((b['text'] for b in blocks if '<attachment name="bills.xlsx">' in (b.get('text') or '')), '')
    check('A26 a spreadsheet reaches Claude as rows, by sheet', 'Sheet "Bills"' in xl and 'October\t\t48250' in xl, xl[:200])
    check('A27 a PDF reaches Claude as a document, cached', any(b['type'] == 'document' and b['source']['media_type'] == 'application/pdf' for b in blocks) and any(b.get('cache_control') for b in blocks))
    check('A28 with an unclear file Claude asks questions before changing anything', 'which client' in pg.locator('.ag-bot').last.inner_text().lower() and pg.locator('.ag-plan').count() == 0)

    # busy: the message goes back in the box
    n = bots(pg); pg.fill('.ag-box textarea', 'busy test'); pg.keyboard.press('Enter'); wait_reply(pg, n)
    check('A29 when Claude is busy the person is told and the message goes back in the box', 'busy' in pg.locator('.notice.bad').inner_text().lower() and pg.input_value('.ag-box textarea') == 'busy test' and pg.locator('.ag-me.failed').count() == 1)
    pg.fill('.ag-box textarea', 'hello again'); n = bots(pg); pg.keyboard.press('Enter'); wait_reply(pg, n)
    check('A30 the next message works after a busy one', 'hello again' in pg.locator('.ag-bot').last.inner_text() and not bad_calls(), bad_calls()[:1])

    # opened from a task
    pg.goto(B + f'/agent?task={tid}')
    check('A31 opened from a task, the page names it and offers task examples', 'About the task' in pg.locator('.ag-head').inner_text() and pg.locator('.ag-group h2').first.inner_text() == 'This task')
    n = bots(pg); pg.locator('.ag-ex', has_text='What should I do next').click(); wait_reply(pg, n)
    check('A32 Claude starts with that task in mind', 'Next on this task: Sample task' in pg.locator('.ag-bot').last.inner_text(), pg.locator('.ag-bot').last.inner_text())

    # a member asking to change someone else's task: proposed, but refused by the app's own rules
    ctx = br.new_context(); m = ctx.new_page()
    pg.goto(B + '/team'); link = None
    for a in pg.locator('input[readonly]').all():
        v = a.input_value()
        if '/invite/' in v: link = v[v.index('/invite/'):]; break
    if link:
        m.goto(B + link); m.fill('[name=password]', 'memberpw1'); m.fill('[name=confirm]', 'memberpw1'); m.click('button:has-text("Save password")'); m.wait_for_url(B + '/')
        m.goto(B + '/agent'); n = bots(m); keep = next(x for x in state()['tasks'] if x['id'] == tid)
        m.fill('.ag-box textarea', f'Change task {tid} to high priority'); m.keyboard.press('Enter'); wait_reply(m, n)
        m.wait_for_selector('.ag-plan'); n = bots(m); m.click('.ag-plan button.primary'); wait_reply(m, n)
        check('A33 the app still refuses what the person may not do', any('Only the person who assigned this task can change it' in d for d in m.locator('.ag-done').all_inner_texts()) and next(x for x in state()['tasks'] if x['id'] == tid) == keep, m.locator('.ag-done').all_inner_texts())
    else:
        check('A33 the app still refuses what the person may not do', False, 'no invite link')
    r = ctx.request.post(B + '/api/agent', multipart={'history': '[]', 'text': 'hi'})
    check('A34 a member can use the agent', r.status == 200)
    anon = br.new_context().request.post(B + '/api/agent', multipart={'history': '[]', 'text': 'hi'})
    check('A35 signed out, the agent refuses', anon.status == 401)
    r = ctx.request.post(B + '/api/agent', multipart={'history': json.dumps([{'role': 'user', 'content': [{'type': 'file', 'token': 'forged.token'}, {'type': 'text', 'text': 'read it'}]}]), 'text': 'and now?'})
    sent = calls()[-1]['messages'][0]['content']
    check('A36 a forged file token reads nothing', r.status == 200 and any('no longer available' in (b.get('text') or '') for b in sent), sent[:2])

    # phone
    pg.set_viewport_size({'width': 390, 'height': 800}); pg.goto(B + '/agent')
    w = pg.evaluate('document.documentElement.scrollWidth')
    check('A37 fits a phone screen', w <= 392, w)
    check('A38 no script errors', not errs, errs[:2])
    pg.screenshot(path='/tmp/agent-phone.png', full_page=True)
    br.close()
print(f'{38 - fails} of 38 passed' if not fails else f'{fails} FAILED')
sys.exit(1 if fails else 0)
