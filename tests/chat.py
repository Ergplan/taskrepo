# Team chat checks on localhost with a local Postgres. Generated test values only; never touches the live site.
# Phase 1 runs without the chat database (old Messages page) and leaves a DM and a task comment behind.
# Phase 2 connects the database and checks: old messages copied, channels, live delivery, unread counts,
# comments in the client channel, attachments and who may open them, Ask for help, renaming a client.
import json, os, secrets, subprocess, sys, time, urllib.request
from playwright.sync_api import sync_playwright

APP = '/home/claude/tasks-app'; base = 'http://localhost:3111'
DB = os.environ.get('CHAT_DB', 'postgres://postgres@127.0.0.1:5433/chattest')
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {detail}'), flush=True)

server = None
def start(env):
    global server
    if server:
        os.killpg(server.pid, 15); server.wait()
    subprocess.run('fuser -k 3111/tcp', shell=True, capture_output=True)
    time.sleep(1)
    server = subprocess.Popen(['node', 'node_modules/next/dist/bin/next', 'start', '-p', '3111'], cwd=APP, env={**os.environ, **env}, stdout=open('/tmp/next.log', 'a'), stderr=subprocess.STDOUT, start_new_session=True)
    for _ in range(60):
        try: urllib.request.urlopen(base + '/login', timeout=2); return
        except Exception: time.sleep(0.5)

subprocess.run(['rm', '-rf', APP + '/.data'])
subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', '-qc', 'drop database if exists chattest'], check=True)
subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', '-qc', 'create database chattest'], check=True)
code = secrets.token_hex(6)
start({'SETUP_CODE': code})
pw = {k: secrets.token_urlsafe(10) for k in 'arm'}

def sql(q):
    return subprocess.run(['psql', '-h', '/tmp/pg', '-p', '5433', '-U', 'postgres', '-d', 'chattest', '-tAc', q], capture_output=True, text=True).stdout.strip()

with sync_playwright() as p:
    br = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def page(w=1366, h=900):
        return br.new_context(viewport={'width': w, 'height': h}).new_page()
    asha, ravi, meera = page(), page(), page()
    asha.goto(base + '/setup')
    for n, v in [('code', code), ('name', 'Asha Verma'), ('email', 'asha@example.test'), ('password', pw['a']), ('confirm', pw['a'])]: asha.fill(f'[name={n}]', v)
    asha.click('text=Create admin account'); asha.wait_for_url(base + '/')
    def invite(name, email, who, key):
        asha.goto(base + '/team'); asha.click("summary:has-text('Add a person')")
        f = asha.locator("form:has-text('Add person')")
        f.locator('[name=name]').fill(name); f.locator('[name=email]').fill(email); f.locator('text=Add person').click()
        asha.wait_for_selector('.invite input')
        who.goto(asha.locator('.invite input').input_value())
        who.fill('[name=password]', pw[key]); who.fill('[name=confirm]', pw[key]); who.click('text=Save password and sign in'); who.wait_for_url(base + '/')
    invite('Ravi Kumar', 'ravi@example.test', ravi, 'r')
    invite('Meera Shah', 'meera@example.test', meera, 'm')
    # a client and a task under it
    asha.goto(base + '/'); asha.click("summary:has-text('+ New client')")
    asha.locator('.newclient [name=name]').fill('Haldiram'); asha.locator('.newclient button:has-text("Add client")').click()
    asha.wait_for_selector('.notice')
    asha.goto(base + '/'); asha.click("summary:has-text('Assign a task')")
    f = asha.locator("form:has-text('Assign task')")
    f.locator('[name=title]').fill('Check A-11 meter data'); f.locator('[name=assigneeId]').select_option(label='Ravi Kumar')
    f.locator('[name=project]').select_option('Haldiram'); f.locator('text=Assign task').click(); asha.wait_for_selector('.notice')
    state = json.load(open(APP + '/.data/state.json'))
    task = next(t for t in state['tasks'] if t['title'] == 'Check A-11 meter data')
    def comment(who, words):
        who.goto(base + f'/?task={task["id"]}')
        li = who.locator(f'#t-{task["id"]}')
        li.locator('summary', has_text='Comments').first.click()
        li.locator("details:has(summary:has-text('Comments')) textarea[name=text]").fill(words)
        li.locator('button', has_text='Post comment').click(); who.wait_for_selector('.notice')
    # phase 1: an old-style message and a comment
    ravi.goto(base + f'/messages?with={next(u["id"] for u in state["users"] if u["name"] == "Asha Verma")}')
    ravi.fill('textarea[name=text]', 'Old message from before the chat'); ravi.click('button:has-text("Send message")'); ravi.wait_for_timeout(1500)
    ravi.goto(base + f'/?task={task["id"]}')
    comment(ravi, 'Old comment: meter data is in the drive')
    check('K00 phase 1 kept a message and a comment the old way', len(json.load(open(APP + '/.data/state.json'))['messages']) == 1)

    # phase 2: the chat database is connected
    start({'SETUP_CODE': code, 'DATABASE_URL': DB})
    asha.goto(base + '/messages')
    asha.wait_for_selector('.chatapp')
    check('K01 Messages opens the chat once the database is connected', asha.locator('.chatapp .rooms').count() == 1)
    check('K02 client channels and people are listed', asha.locator('.rooms button:has-text("Haldiram")').count() == 1 and asha.locator('.rooms button:has-text("Ravi Kumar")').count() == 1 and asha.locator('.rooms button:has-text("Meera Shah")').count() == 1)
    check('K03 the old message was copied in, once', sql("select count(*) from chat_msgs where body = 'Old message from before the chat'") == '1')
    check('K04 the old comment shows in the client channel', sql("select channel from chat_msgs where kind = 'comment'") == 'c:Haldiram')
    check('K05 the unread DM opens first', 'Old message from before the chat' in asha.locator('.room').inner_text(), asha.locator('.room-top h2').inner_text())
    asha.wait_for_timeout(600)
    # live delivery both ways
    ravi.goto(base + '/messages'); ravi.locator('.rooms button:has-text("Asha Verma")').click()
    ravi.wait_for_selector('.room-top h2:has-text("Asha Verma")')
    check('K06 the history is kept for the other person too', 'Old message from before the chat' in ravi.locator('.lines').inner_text())
    asha.locator('.compose-row textarea').fill('Use the April to September bills.\nThen send the sheet.')
    asha.keyboard.press('Enter')
    asha.wait_for_selector('.lines >> text=Use the April to September bills.')
    check('K07 Enter sends, and the box clears', asha.locator('.compose-row textarea').input_value() == '')
    last = asha.locator('.lines .body').last.inner_text()
    check('K08 Shift+Enter kept the line break', 'bills.\nThen send' in last, repr(last))
    ravi.wait_for_selector('.lines >> text=Then send the sheet.', timeout=8000)
    check('K09 the message reaches Ravi without reloading', True)
    ravi.locator('.compose-row textarea').fill('Will do. https://example.test/sheet')
    ravi.locator('.compose-row button:has-text("Send")').click()
    asha.wait_for_selector('.lines >> text=Will do.', timeout=8000)
    check('K10 links in messages are clickable', asha.locator('.lines a[href="https://example.test/sheet"]').count() == 1)
    # unread counts
    meera.goto(base + '/messages'); meera.locator('.rooms button:has-text("Ravi Kumar")').click()
    meera.locator('.compose-row textarea').fill('Ravi, can you share the Bihar file?'); meera.keyboard.press('Enter')
    meera.wait_for_selector('.lines >> text=Bihar file')
    ravi.goto(base + '/')
    badge = ravi.locator('.nav a[href="/messages"] .badge')
    check('K11 the menu shows an unread badge', badge.count() == 1 and badge.inner_text() == '1', badge.count())
    ravi.goto(base + '/messages')
    check('K12 the unread conversation opens first and is marked read', ravi.locator('.room-top h2').inner_text() == 'Meera Shah')
    ravi.wait_for_timeout(800); ravi.goto(base + '/')
    check('K13 the badge clears after reading', ravi.locator('.nav a[href="/messages"] .badge').count() == 0)
    # privacy: Asha cannot read Ravi and Meera's DM
    dm = 'dm:' + ':'.join(sorted(u['id'] for u in state['users'] if u['name'] in ('Ravi Kumar', 'Meera Shah')))
    r = asha.request.get(base + '/api/chat?c=' + urllib.parse.quote(dm))
    check('K14 a DM is private to its two people', r.status == 403, r.status)
    r = asha.request.post(base + '/api/chat', multipart={'c': dm, 'text': 'sneaky'})
    check('K15 and nobody else can post into it', r.status == 403 and sql("select count(*) from chat_msgs where body = 'sneaky'") == '0')
    check('K16 signed-out requests are refused', br.new_context().new_page().request.get(base + '/api/chat?c=c:Haldiram').status == 401)
    # client channel and comments
    meera.locator('.rooms button:has-text("Haldiram")').click(); meera.wait_for_selector('.room-top h2:has-text("# Haldiram")')
    check('K17 the client channel shows task comments with the task', 'Old comment: meter data' in meera.locator('.lines').inner_text() and meera.locator('.lines .task-chip:has-text("Check A-11 meter data")').count() == 1)
    asha.goto(base + f'/?task={task["id"]}')
    comment(asha, 'New comment after the chat arrived')
    meera.wait_for_selector('.lines >> text=New comment after the chat arrived', timeout=8000)
    check('K18 a new comment appears in the client channel live', sql("select count(*) from chat_msgs where kind = 'comment'") == '2')
    # attachments
    open('/tmp/note.txt', 'w').write('meter readings')
    png = bytes.fromhex('89504e470d0a1a0a0000000d4948445200000001000000010806000000' + '1f15c4890000000d49444154789c6360f8cfc0f01f0005000201' + 'a5e5f0f40000000049454e44ae426082')
    open('/tmp/dot.png', 'wb').write(png)
    meera.set_input_files('.attach input', ['/tmp/note.txt', '/tmp/dot.png'])
    check('K19 picked files are listed before sending', meera.locator('.picked li').count() == 2)
    meera.locator('.compose-row textarea').fill('Readings attached'); meera.keyboard.press('Enter')
    meera.wait_for_selector('.lines .files .file:has-text("note.txt")')
    check('K20 images show as pictures, other files as download cards', meera.locator('.lines .files .shot img').count() == 1)
    fid = json.loads(sql("select files from chat_msgs where body = 'Readings attached'"))
    txt = next(f for f in fid if f['name'] == 'note.txt')
    r = ravi.request.get(base + '/api/file/' + txt['id'])
    check('K21 teammates can open a file shared in a client channel', r.status == 200 and r.text() == 'meter readings' and 'attachment' in r.headers.get('content-disposition', ''))
    big = '/tmp/big.bin'; open(big, 'wb').write(b'0' * (4 * 1024 * 1024 + 10))
    meera.set_input_files('.attach input', [big])
    check('K22 files over 4 MB are turned away with a reason', '4 MB' in meera.locator('.composer .notice').inner_text() and meera.locator('.picked li').count() == 0)
    # a DM attachment is private
    meera.locator('.rooms button:has-text("Ravi Kumar")').click(); meera.wait_for_selector('.room-top h2:has-text("Ravi Kumar")')
    meera.set_input_files('.attach input', ['/tmp/note.txt']); meera.locator('.compose-row button:has-text("Send")').click()
    meera.wait_for_timeout(1200)
    dmfile = json.loads(sql(f"select files from chat_msgs where channel = '{dm}' and files <> '[]'::jsonb"))[0]['id']
    check('K23 a file sent in a DM opens for its two people only', ravi.request.get(base + '/api/file/' + dmfile).status == 200 and asha.request.get(base + '/api/file/' + dmfile).status == 404)
    # Ask for help on a task goes into the DM
    ravi.goto(base + f'/?task={task["id"]}'); li = ravi.locator(f'#t-{task["id"]}')
    li.locator('summary', has_text='Ask for help').click()
    ask = li.locator("form:has-text('Open in WhatsApp')")
    ask.locator('[name=text]').fill('Need the A-11 login, please'); ask.locator('button:has-text("Send message")').click()
    ravi.wait_for_selector('.notice')
    check('K24 Ask for help lands in the DM with the task attached', sql("select task_id from chat_msgs where body = 'Need the A-11 login, please'") == task['id'])
    # renaming a client moves its channel
    asha.goto(base + '/?project=Haldiram'); asha.click("summary:has-text('Edit client')")
    asha.locator('[name=rename]').fill('Haldiram Snacks'); asha.locator('button:has-text("Save client")').click(); asha.wait_for_selector('.notice')
    check('K25 renaming a client keeps its channel history', sql("select count(*) from chat_msgs where channel = 'c:Haldiram Snacks'") != '0' and sql("select count(*) from chat_msgs where channel = 'c:Haldiram'") == '0')
    # load older history
    sql_rows = ','.join(f"('old{i}', 'c:Haldiram Snacks', '{task['assigneeId']}', 'filler {i}', '', 'msg', '[]', {1700000000000 + i})" for i in range(120))
    sql(f'insert into chat_msgs (id, channel, by_id, body, task_id, kind, files, at) values {sql_rows}')
    asha.goto(base + '/messages?c=' + urllib.parse.quote('c:Haldiram Snacks'))
    asha.wait_for_selector('.earlier')
    asha.click('.earlier'); asha.wait_for_selector('.lines >> text=filler 0')
    check('K26 Show earlier messages loads older history', asha.locator('.lines .line').count() > 100)
    # phone layout
    ph = br.new_context(viewport={'width': 390, 'height': 800}, is_mobile=True, has_touch=True).new_page()
    ph.goto(base + '/login'); ph.fill('[name=email]', 'ravi@example.test'); ph.fill('[name=password]', pw['r']); ph.click('button:has-text("Sign in")'); ph.wait_for_url(base + '/')
    ph.goto(base + '/messages')
    check('K27 on a phone one pane shows at a time', ph.locator('.room').is_visible() and not ph.locator('.rooms').is_visible())
    ph.click('.back')
    check('K28 and All conversations goes back to the list', ph.locator('.rooms').is_visible() and not ph.locator('.room').is_visible())
    wide = ph.evaluate('document.documentElement.scrollWidth')
    check('K29 no sideways scroll on a phone', wide <= 392, wide)
    ph.screenshot(path='/tmp/chat-phone.png'); ph.locator('.rooms button:has-text("Haldiram")').click(); ph.screenshot(path='/tmp/chat-phone-room.png')
    asha.goto(base + '/messages?c=' + urllib.parse.quote('c:Haldiram Snacks')); asha.wait_for_timeout(500); asha.screenshot(path='/tmp/chat-desk.png')
    br.close()
os.killpg(server.pid, 15)
print(f'{total} of {total} passed' if not fails else f'{fails} of {total} FAILED')
sys.exit(1 if fails else 0)
