# Project files on Google Drive and work stream tables, against a stand-in for Drive (tests/mockdrive.mjs). Nothing leaves this machine.
# Start the app with GOOGLE_DRIVE_KEY=<base64 of /tmp/drive-key.json> GOOGLE_DRIVE_ID=testdrive DRIVE_API_URL=http://127.0.0.1:3444.
import hashlib, json, os, re, secrets, urllib.request
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); MOCK = 'http://127.0.0.1:3444'
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:400]}'), flush=True)
def drive(path='/__state'): return json.load(urllib.request.urlopen(MOCK + path))
os.makedirs('/tmp/ft', exist_ok=True)
big = secrets.token_bytes(9 * 1024 * 1024 + 12345); open('/tmp/ft/Jhansi site layout rev2.dwg', 'wb').write(big)
small = b'EPC benchmark rates\nVendor,Rate\nA,3.1\n'; open('/tmp/ft/benchmark rates.csv', 'wb').write(small)
evil = b'<script>document.title="pwned"</script>'; open('/tmp/ft/note.html', 'wb').write(evil)
P = BASE + '/projects/satya-renewables'
def settle(pg): pg.wait_for_load_state('networkidle')
def said(pg, text):
    try: pg.locator('.notice', has_text=text).first.wait_for(timeout=15000); return True
    except Exception: return False
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def login(email, pw):
        pg = b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True).new_page()
        pg.goto(BASE + '/login'); pg.fill('[name=email]', email); pg.fill('[name=password]', pw); pg.click('button:has-text("Sign in")'); pg.wait_for_url(re.compile(r'/(projects.*)?$')); return pg
    a = login(who['email'], who['password']); errs = []
    a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    def join(name, email, client=False):
        if client:
            a.goto(P + '?tab=people'); a.locator('summary', has_text='Add client person').click(); f = a.locator('form', has_text='Add and send link'); f.locator('[name=name]').fill(name); f.locator('[name=email]').fill(email); f.locator('button:has-text("Add and send link")').click(); settle(a)
            link = '/invite/' + next(u['invite'] for u in json.load(open(os.environ['DATA_DIR'] + '/state.json'))['staff'] if u['email'] == email)
        else:
            a.goto(BASE + '/team'); settle(a); a.click('summary:has-text("Add a person")'); a.fill('form.grid input[name=name]', name); a.fill('form.grid input[name=email]', email); a.click('button:has-text("Add person")'); settle(a)
            link = a.locator('li.task', has_text=email).locator('.invite input').input_value()
        link = BASE + link[link.index('/invite/'):]; pw = 'T' + secrets.token_urlsafe(12)
        m = b.new_context(viewport={'width': 1440, 'height': 1000}, accept_downloads=True).new_page()
        m.goto(link); m.fill('input[name=password]', pw); m.fill('input[name=confirm]', pw); m.click('button:has-text("Save password")'); m.wait_for_url(re.compile(r'/(projects.*)?$')); settle(m); return m
    a.goto(BASE + '/projects'); settle(a)
    ravi = join('Ravi Files', 'ravif@example.test'); out = join('Omar Outside', 'omar@example.test')
    a.goto(P + '?tab=people'); a.locator('summary', has_text='Add team member').click(); a.locator('form', has_text='Add to project').locator('select').select_option(label='Ravi Files'); a.click('button:has-text("Add to project")'); settle(a)
    cl = join('Alok Client', 'alok@satya.example.test', client=True)

    # ---- the connection
    a.goto(P + '?tab=files'); a.click('button:has-text("Check the Google Drive connection")'); settle(a)
    check('F01 an admin checks the connection and sees the shared drive\'s name', 'Connected to the shared drive “jouleWise Projects (test)”.' in a.inner_text('body'), a.inner_text('.notice') if a.locator('.notice').count() else '')

    # ---- upload through the page: a 9 MB drawing in three pieces, and a small file
    ravi.goto(P + '?tab=files'); settle(ravi)
    box = ravi.locator('.ps-up').first
    box.locator('input[type=file]').set_input_files(['/tmp/ft/Jhansi site layout rev2.dwg', '/tmp/ft/benchmark rates.csv'])
    box.locator('select').select_option(index=1)
    box.locator('button:has-text("Upload")').click()
    ravi.locator('.ps-uplines li.good').nth(1).wait_for(timeout=60000); settle(ravi)
    st = drive(); fs = {f['name']: f for f in st['files']}
    dwg = fs.get('Jhansi site layout rev2.dwg'); csv = fs.get('benchmark rates.csv')
    check('F02 a 9 MB drawing reaches Drive whole, in pieces of 4 MB', bool(dwg) and dwg['sha'] == hashlib.sha256(big).hexdigest() and st['calls'].count('chunk 4194304') == 2, st['calls'][-8:])
    folders = {f['id']: f for f in st['files'] if f['folder']}
    proj = next((f for f in folders.values() if f['name'] == 'Satya Renewables' and f['parents'] == ['testdrive']), None)
    ws = folders.get(dwg['parents'][0]) if dwg else None
    check('F03 it sits in the shared drive under the project\'s folder, inside the work stream\'s folder', bool(proj and ws) and ws['name'] == '1. Procurement, design vetting and PMC' and ws['parents'] == [proj['id']] and csv['parents'] == dwg['parents'], [f['name'] for f in folders.values()])
    ravi.locator('.ps-files li').nth(1).wait_for(timeout=15000)  # the list redraws a moment after the last piece is saved
    t = ravi.inner_text('.ps-main')
    check('F04 the Files tab lists both files with size, who added them and where', 'Jhansi site layout rev2.dwg' in t and '9.0 MB' in t and 'benchmark rates.csv' in t and 'added by Ravi Files' in t and '2 files' in t and 'Team only' in t, t[:500])

    # ---- download through the page
    with ravi.expect_download(timeout=60000) as d: ravi.locator('li', has_text='Jhansi site layout rev2.dwg').locator('button:has-text("Download")').click()
    path = d.value.path(); got = open(path, 'rb').read()
    check('F05 the download gives back the same file, under its own name', got == big and d.value.suggested_filename == 'Jhansi site layout rev2.dwg', f'{len(got)} {d.value.suggested_filename}')

    # ---- who can see and fetch a file
    site_id = a.locator('input[name=site]').first.get_attribute('value')
    rows = ravi.evaluate("""() => [...document.querySelectorAll('.ps-files li')].map((li) => ({ name: li.querySelector('b').textContent, id: li.querySelector('input[name=id]')?.value }))""")
    fid = {r['name']: r['id'] for r in rows}
    api = lambda pg, f, extra='': pg.request.get(f"{BASE}/api/projects/files/{fid[f]}?site={site_id}{extra}")
    r = api(out, 'benchmark rates.csv')
    check('F06 a team member who is not on the project cannot fetch its files', r.status == 400 and b'EPC benchmark' not in r.body(), r.status)
    r = api(cl, 'benchmark rates.csv'); cl.goto(P + '?tab=files'); settle(cl)
    check('F07 the client\'s person does not see or get a file the team has not shared', r.status == 400 and 'benchmark rates.csv' not in cl.inner_text('body') and 'No files have been shared with you yet.' in cl.inner_text('body') and cl.locator('.ps-up').count() == 0, r.status)
    r = b.new_context().request.get(f"{BASE}/api/projects/files/{fid['benchmark rates.csv']}?site={site_id}")
    check('F08 someone signed out gets nothing', r.status == 401)
    ravi.locator('li', has_text='benchmark rates.csv').locator('button:has-text("Share with client")').click(); said(ravi, 'is now shared with the client.')
    r = api(cl, 'benchmark rates.csv'); cl.reload(); settle(cl)
    check('F09 once shared, the client\'s person sees it and can download it', r.status == 200 and r.body() == small and 'benchmark rates.csv' in cl.inner_text('body') and 'Jhansi site layout' not in cl.inner_text('body') and r.headers.get('content-disposition', '').startswith('attachment') and r.headers.get('content-type') == 'application/octet-stream', f"{r.status} {r.headers}")
    r = api(ravi, 'Jhansi site layout rev2.dwg', '&from=4194304&to=4194313')
    check('F10 a part of a file can be asked for by its bytes', r.status == 200 and r.body() == big[4194304:4194314], len(r.body()))
    r = api(ravi, 'Jhansi site layout rev2.dwg', '&from=0&to=99999999')
    check('F11 never more than one piece per request', r.status == 200 and len(r.body()) == 4194304, len(r.body()))

    # ---- rules on uploads, sent straight to the API
    def begin(pg, **kw):
        d = {'site': site_id, 'name': 'x.pdf', 'type': 'application/pdf', 'size': 10, 'where': ravi.locator('.ps-up select option').nth(1).get_attribute('value')}; d.update(kw)
        return pg.request.post(BASE + '/api/projects/files', data=json.dumps(d), headers={'content-type': 'application/json'})
    check('F12 the client\'s person cannot upload', begin(cl).status == 400 and 'Only the project team can add files.' in begin(cl).text())
    check('F13 an outsider cannot upload', begin(out).status == 400 and 'not open to you' in begin(out).text())
    check('F14 a file over 1 GB is refused before anything is sent', 'Files can be up to 1.00 GB' in begin(ravi, size=2 * 1024 ** 3).text())
    check('F15 an empty file and a file with no place are refused', 'That file is empty.' in begin(ravi, size=0).text() and 'Choose the work stream' in begin(ravi, where='').text())
    r = begin(ravi, name='../../etc/pass<wd>.txt', size=5); up = r.json()
    r2 = ravi.request.put(f"{BASE}/api/projects/files/{up['id']}?site={site_id}&start=0", data=b'hello', headers={'content-type': 'application/octet-stream'})
    names = [f['name'] for f in drive()['files']]
    check('F16 a file name cannot carry a path or odd characters into Drive', r2.json().get('done') is True and 'etc pass wd .txt' in names, names)
    up = begin(ravi, size=600000).json()
    r = ravi.request.put(f"{BASE}/api/projects/files/{up['id']}?site={site_id}&start=0", data=b'x' * 1000, headers={'content-type': 'application/octet-stream'})
    check('F17 a piece that does not fit the upload is refused', r.status == 400 and 'does not fit' in r.text(), r.text()[:200])
    r = out.request.put(f"{BASE}/api/projects/files/{up['id']}?site={site_id}&start=0", data=b'x' * 600000, headers={'content-type': 'application/octet-stream'})
    r3 = a.request.put(f"{BASE}/api/projects/files/{up['id']}?site={site_id}&start=0", data=b'x' * 600000, headers={'content-type': 'application/octet-stream'})
    check('F18 nobody else can send pieces into a person\'s upload, not even an admin', r.status == 400 and r3.status == 400 and 'no longer open' in r3.text(), f'{r.status} {r3.status} {r3.text()[:100]}')
    html = ravi.content() + a.content()
    check('F19 the page never carries the Drive upload address or the key', 'upload/session' not in html and 'private_key' not in html and 'BEGIN PRIVATE' not in html)

    # ---- a file on a task, and a page that cannot run
    a.goto(P + '?tab=tasks'); a.locator('summary', has_text='Add task').first.click(); f = a.locator('form', has_text='What needs doing').first
    f.locator('[name=title]').fill('Review the site layout'); f.locator('[name=assigneeId]').select_option(label='Ravi Files'); f.locator('[name=where]').select_option(index=2); f.locator('button:has-text("Add task")').click(); settle(a)
    ravi.goto(P + '?tab=tasks'); ravi.locator('summary', has_text='Review the site layout').click(); row = ravi.locator('li.ps-task', has_text='Review the site layout')
    row.locator('summary', has_text='Attach files').click(); row.locator('input[type=file]').set_input_files('/tmp/ft/note.html'); row.locator('button:has-text("Upload")').click(); row.locator('.ps-uplines li.good').wait_for(timeout=30000); settle(ravi)
    on_task = row.locator('.ps-files li', has_text='note.html').count() == 1
    ravi.goto(P + '?tab=files'); settle(ravi)
    check('F20 a file attached to a task shows on the task and in the Files tab', on_task and 'on the task Review the site layout' in ravi.inner_text('.ps-main'), ravi.inner_text('.ps-main')[:300])
    rows = ravi.evaluate("""() => [...document.querySelectorAll('.ps-files li')].map((li) => ({ name: li.querySelector('b').textContent, id: li.querySelector('input[name=id]')?.value }))"""); fid = {r['name']: r['id'] for r in rows}
    pg2 = ravi.context.new_page(); resp = None
    try: resp = pg2.goto(f"{BASE}/api/projects/files/{fid['note.html']}?site={site_id}")
    except Exception as e: resp = None
    check('F21 an uploaded web page comes back as a download and never runs in the app', pg2.title() != 'pwned' and (resp is None or resp.headers.get('content-type') == 'application/octet-stream'), pg2.title()); pg2.close()

    # ---- removing
    ravi.goto(P + '?tab=files'); li = ravi.locator('.ps-files li', has_text='benchmark rates.csv'); li.locator('summary', has_text='Remove').click(); li.locator('button:has-text("Remove file")').click(); said(ravi, 'removed.')
    st = drive(); gone = next(f for f in st['files'] if f['name'] == 'benchmark rates.csv')
    check('F22 removing a file takes it off the list and puts it in the drive\'s bin, not away for good', 'benchmark rates.csv removed.' in ravi.inner_text('body') and gone['trashed'] is True and ravi.locator('.ps-files li', has_text='benchmark rates.csv').count() == 0)
    a.goto(P + '?tab=people'); a.locator('summary', has_text='Add team member').click(); a.locator('form', has_text='Add to project').locator('select').select_option(label='Omar Outside'); a.click('button:has-text("Add to project")'); settle(a)
    out.goto(P + '?tab=files'); settle(out)
    check('F23 a member can download but cannot remove or share a file someone else added', out.locator('.ps-files li', has_text='Jhansi site layout').locator('button:has-text("Download")').count() == 1 and out.locator('.ps-files summary', has_text='Remove').count() == 0 and out.locator('button:has-text("Share with client")').count() == 0)

    # ---- when Drive is down
    drive('/__down?on=1'); r = begin(ravi)
    check('F24 when Google is down the person is told, and nothing is half-saved', r.status == 502 and 'Backend Error' in r.text(), f'{r.status} {r.text()[:160]}'); drive('/__down?on=0')

    # ---- tables
    s1 = P + '?tab=' + a.evaluate("() => new URL([...document.querySelectorAll('.ps-menu a')].find((x) => x.textContent.includes('Procurement')).href).searchParams.get('tab')")
    a.goto(s1); settle(a); t = a.inner_text('.ps-main')
    check('F25 Satya\'s first work stream starts with a vendor comparison and a daily site log', 'Vendor comparison' in t and 'Daily site log' in t and 'No rows yet. Press Add row.' in t)
    ravi.goto(s1); sec = ravi.locator('section', has=ravi.locator('h3', has_text='Vendor comparison')); sec.locator('summary', has_text='Add row').click()
    for i, v in enumerate(['Sunrise EPC', 'Turnkey EPC', '3.05 cr per MW', '2.95 cr per MW', 'Includes 2 years O&M', 'Shortlisted']): sec.locator(f'[name=c{i}]').first.fill(v)
    sec.locator('button:has-text("Add row")').click(); ok = said(ravi, 'Row added.')
    sec = ravi.locator('section', has=ravi.locator('h3', has_text='Vendor comparison'))
    check('F26 a member adds a row to the table', ok and sec.locator('tbody tr').count() == 1 and 'Sunrise EPC' in sec.inner_text() and '2.95 cr per MW' in sec.inner_text())
    sec.locator('tbody a', has_text='Change').click(); ed = ravi.locator('.ps-edit'); ed.locator('[name=c5]').fill('Negotiating'); ed.locator('button:has-text("Save row")').click(); ok = said(ravi, 'Row saved.')
    check('F27 and changes it, in a form above the table', ok and ravi.locator('.ps-edit').count() == 0 and 'Negotiating' in ravi.locator('section', has=ravi.locator('h3', has_text='Vendor comparison')).inner_text())
    check('F28 a member cannot add, share or remove tables', ravi.locator('summary', has_text='Add table').count() == 0 and ravi.locator('summary', has_text='Remove table').count() == 0)
    cl.goto(s1); settle(cl)
    check('F29 the client\'s person does not see a table until it is shared', 'Vendor comparison' not in cl.inner_text('body') and 'Sunrise EPC' not in cl.inner_text('body'))
    a.goto(s1); sec = a.locator('section', has=a.locator('h3', has_text='Vendor comparison')); sec.locator('button:has-text("Share with client")').click(); said(a, 'is now shared with the client.')
    cl.reload(); settle(cl)
    check('F30 once shared they see it, and cannot change it', 'Sunrise EPC' in cl.inner_text('body') and cl.locator('summary', has_text='Add row').count() == 0 and cl.locator('tbody a', has_text='Change').count() == 0)
    a.locator('summary', has_text='Add table').click(); f = a.locator('form', has_text='Kind of table'); f.locator('[name=template]').select_option('custom'); f.locator('[name=title]').fill('Approvals tracker'); f.locator('[name=cols]').fill('Approval, Authority, Applied on, Status'); f.locator('button:has-text("Add table")').click(); ok = said(a, 'Table Approvals tracker added.')
    check('F31 the lead or an admin adds a table with their own columns', ok and a.locator('section', has=a.locator('h3', has_text='Approvals tracker')).count() == 1)
    a.locator('summary', has_text='Add table').click(); f = a.locator('form', has_text='Kind of table'); f.locator('[name=template]').select_option('custom'); f.locator('[name=title]').fill('One column'); f.locator('[name=cols]').fill('Only'); f.locator('button:has-text("Add table")').click()
    check('F32 a table needs 2 to 8 columns', said(a, 'A table has 2 to 8 columns.'))
    sec = a.locator('section', has=a.locator('h3', has_text='Approvals tracker')); sec.locator('summary', has_text='Remove table').click(); sec.locator('button:has-text("Remove table")').click(); ok = said(a, 'Table removed.')
    check('F33 a table is removed only after a confirmation', ok and a.locator('h3', has_text='Approvals tracker').count() == 0)
    check('F34 no page raised a script error', not errs, errs)
    b.close()
print(f'\n{total - fails} of {total} passed' if not fails else f'\n{fails} FAILED of {total}')
