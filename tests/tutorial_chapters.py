# What the tutorial shows and says, chapter by chapter. Every chapter is also a test: each step checks that the app did
# what the narration says it does. People, clients and figures here are made up for the film.
import json, os, re, secrets, time
BASE = os.environ['BASE']
def state(): return json.load(open(os.environ['DATA_DIR'] + '/state.json'))
def day(n): return time.strftime('%Y-%m-%d', time.localtime(time.time() + n * 86400))

TEAM = ['Ravi Kumar', 'Tara Singh', 'Imran Khan', 'Neha Joshi']
CLIENTS = ['Sunrise Foods', 'Northwind Textiles']
TASKS = [  # client, title, who, due in days, priority
    ('Sunrise Foods', 'Collect the last twelve electricity bills', 'Ravi Kumar', 2, 'high'),
    ('Sunrise Foods', 'Check the banking units in the open access statement', 'Asha Verma', 4, 'normal'),
    ('Sunrise Foods', 'Share the rooftop solar layout with the plant head', 'Tara Singh', -1, 'normal'),
    ('Northwind Textiles', 'Prepare the energy audit data request', 'Asha Verma', 6, 'normal'),
    ('Northwind Textiles', 'Book the site visit for the boiler house', 'Imran Khan', 9, 'low'),
]

async def setup(browser):
    """Off camera: the first admin, four team members, two clients and a few tasks."""
    pw = 'T' + secrets.token_urlsafe(12)
    ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}); pg = await ctx.new_page()
    await pg.goto(BASE + '/setup')
    for k, v in {'code': os.environ['SETUP_CODE'], 'name': 'Asha Verma', 'email': 'asha@example.test', 'password': pw, 'confirm': pw}.items(): await pg.fill(f'[name={k}]', v)
    await pg.locator('button', has_text='Create admin account').click(); await pg.wait_for_url(BASE + '/')
    for name in TEAM:
        await pg.goto(BASE + '/team'); await pg.locator('summary', has_text='Add a person').click()
        await pg.fill('form.grid [name=name]', name); await pg.fill('form.grid [name=email]', name.split()[0].lower() + '@example.test')
        await pg.locator('button', has_text='Add person').click(); await pg.locator('.notice').first.wait_for()
    for name in CLIENTS:
        await pg.goto(BASE + '/'); await pg.locator('summary', has_text='+ New client').click(); await pg.fill('.newclient [name=name]', name)
        await pg.locator('.newclient button', has_text='Add client').click(); await pg.locator('.notice', has_text='added').first.wait_for()
    for client, title, who, due, pri in TASKS:
        await pg.goto(BASE + '/?project=' + client); await pg.locator('summary', has_text='Assign a task').click(); f = pg.locator('.toolbar form')
        await f.locator('[name=title]').fill(title)
        sel = f.locator('[name=assigneeId]'); opts = await sel.locator('option').all_inner_texts()
        await sel.select_option(label=next(o for o in opts if o == who or o.startswith(who + ' (')))
        await f.locator('[name=priority]').select_option(pri); await f.locator('[name=due]').fill(day(due))
        await f.locator('button', has_text='Assign task').click(); await pg.locator('.notice', has_text='Task assigned').first.wait_for()
    await ctx.close()
    return {'email': 'asha@example.test', 'password': pw}

# ------------------------------------------------------------------------------------------------------------------
async def signin(r, who):
    await r.goto('/login')
    await r.begin('signin', 'Signing in and finding your way', 'The sign-in page, the left menu, your views and how to hide the menu.')
    await r.say('open', 'Welcome to jouleWise Tasks. Open tasks dot joulewise dot tech and sign in with the email and password you set from your invitation link.')
    await r.type('[name=email]', who['email'])
    await r.type('[name=password]', who['password'], delay=20)
    await r.click('button:has-text("Sign in")'); await r.page.wait_for_url(BASE + '/'); await r.settle()
    await r.has('Asha', '.side')
    await r.say('menu', 'The left menu is how you move around. Tasks, Clients, Activity, Messages, Ask Claude, Proposals, this Tutorial and Team are at the top.')
    for href in ['/', '/clients', '/activity', '/messages', '/agent', '/proposals', '/help']: await r.point(f'.nav a[href="{href}"]', pause=380)
    await r.point('.side >> text=Team', pause=380)
    await r.say('views', 'Under that are your views. All open shows every open task in the team. Mine shows only what is assigned to you, and Overdue shows what is late.')
    await r.click('.side a:has-text("Mine")'); await r.settle()
    await r.expect('view=mine' in r.page.url, 'the Mine view did not open')
    await r.point('.side a:has-text("Overdue")'); await r.click('.side a:has-text("All open")'); await r.settle()
    await r.say('folders', 'Lower down are the client pages, your projects, and one folder for each client. Click a client to see only its tasks.')
    await r.point('.sidesites .sidelink'); await r.click('.side .shelf >> text=Sunrise Foods'); await r.settle()
    await r.expect('project=Sunrise' in r.page.url, 'the client folder did not open')
    await r.say('hide', 'When you want more room, hide the menu with the small button beside the name. The Menu button brings it back, and your choice is remembered.')
    await r.click('.sidetoggle.menu', after=1400)
    await r.expect(not await r.page.locator('.side').is_visible(), 'the menu did not hide')
    await r.click('.sidetoggle.page', after=600)
    await r.expect(await r.page.locator('.side').is_visible(), 'the menu did not come back')

async def assign(r, who):
    await r.goto('/')
    await r.begin('assign', 'Clients and assigning a task', 'Add a client, then give someone a task with a priority and a due date.')
    await r.say('client', 'Every task belongs to a client, so start with the client. Choose New client, type the name and add it. If a similar name already exists, the app asks before making a duplicate.')
    await r.click('summary:has-text("+ New client")'); await r.type('.newclient [name=name]', 'Greenfield Dairy')
    await r.click('.newclient button:has-text("Add client")'); await r.notice('Greenfield Dairy added')
    await r.say('open', 'Open the client from the left menu. Everything you add here is filed under Greenfield Dairy.')
    await r.click('.side .shelf >> text=Greenfield Dairy'); await r.settle()
    await r.say('form', 'Choose Assign a task. Say what needs doing in one clear line, add details if they help, and pick the person who will do it.')
    await r.click('summary:has-text("Assign a task")'); f = r.page.locator('.toolbar form')
    await r.type(f.locator('[name=title]'), 'Study the last six months of load data')
    await r.type(f.locator('[name=details]'), 'Use the fifteen minute meter data and note the peak demand in each month.', delay=14)
    await r.pick(f.locator('[name=assigneeId]'), label='Ravi Kumar')
    await r.say('due', 'Set the priority and the due date, then assign. The person gets an email, and the task shows in their Mine view straight away.')
    await r.pick(f.locator('[name=priority]'), value='high'); await r.setval(f.locator('[name=due]'), day(5))
    await r.click(f.locator('button:has-text("Assign task")')); await r.notice('Task assigned')
    await r.expect(any(t['title'] == 'Study the last six months of load data' for t in state()['tasks']), 'the task was not saved')
    await r.point(r.page.locator('main >> text=Study the last six months of load data').first, pause=900)

async def work(r, who):
    await r.goto('/?view=mine')
    await r.begin('work', 'Working on a task', 'Start a task, tag a teammate, comment, and close it with an update.')
    li = r.page.locator('li.task', has_text='Check the banking units').first
    await r.say('mine', 'Mine is your to-do list. Each task shows its client, its priority and when it is due. Press Start when you begin, so the team can see it is under way.')
    await r.point(li); await r.click(li.locator('button:has-text("Start")')); await r.notice('Saved')
    li = r.page.locator('li.task', has_text='Check the banking units').first
    await r.say('tag', 'If a teammate is helping, tag them. They are told, and the task shows them as working on it too.')
    await r.click(li.locator('summary:has-text("Tag teammates")'))
    await r.click(li.locator('.tagbox', has_text='Tara Singh')); await r.click(li.locator('button:has-text("Save tags")')); await r.notice('')
    li = r.page.locator('li.task', has_text='Check the banking units').first
    await r.has('Tagged', 'main')
    await r.say('comment', 'Use comments for questions and progress. Everyone involved in the task gets the comment by email.')
    await r.click(li.locator('summary:has-text("Comments")'))
    await r.type(li.locator("details:has(summary:has-text('Comments')) textarea[name=text]"), 'March and April statements match. May has 1,200 units missing, checking with the discom.', delay=14)
    await r.click(li.locator('button:has-text("Post comment")')); await r.notice('')
    li = r.page.locator('li.task', has_text='Check the banking units').first
    await r.say('close', 'When the work is done, choose Close with update and write what was done. A task cannot be closed without an update, so the result is always on record.')
    await r.click(li.locator('summary:has-text("Close with update")'))
    await r.type(li.locator('textarea[name=update]'), 'Banking units reconciled for the quarter. Shortfall of 1,200 units raised with the discom.', delay=14)
    await r.click(li.locator('button:has-text("Close task")')); await r.notice('')
    await r.say('closed', 'Closed tasks move to the Closed view. The person who assigned the task can rate the work there, or reopen it if something is missing.')
    await r.click('.side a:has-text("Closed")'); await r.settle()
    await r.has('Check the banking units', 'main')


async def reply(r, n):
    await r.page.wait_for_function(f"Number(document.querySelector('.ag-talk')?.dataset.turns) > {n} && !document.querySelector('.ag-wait')", timeout=25000); await r.wait(600)
async def turns(r): return int(await r.page.locator('.ag-talk').get_attribute('data-turns') or 0)

async def claude(r, who):
    await r.goto('/agent')
    await r.begin('claude', 'Ask Claude', 'The assistant inside the app: ask about the work, or have it do something after you approve.')
    await r.say('what', 'Ask Claude is the assistant inside the app. It knows the tasks, clients and people, and it can answer questions or do things for you. Start from a sample question, or type your own.')
    await r.point('.ag-group .ag-ex', pause=700); await r.point(r.page.locator('.ag-group .ag-ex').nth(1), pause=500)
    await r.say('ask', 'Ask in plain words. Here Claude looks up my open tasks and answers with a link to the first one.')
    n = await turns(r); await r.type('.ag-box textarea', 'What is on my plate today?'); await r.page.keyboard.press('Enter'); await reply(r, n)
    await r.has('open task', '.ag-talk')
    await r.say('do', 'You can also ask it to do something, such as assign a task. Claude never changes anything by itself. It shows exactly what it is about to do, and waits for you.')
    n = await turns(r); await r.type('.ag-box textarea', 'Assign Ravi a task for Greenfield Dairy to collect the interval meter data'); await r.page.keyboard.press('Enter'); await reply(r, n)
    await r.page.locator('.ag-plan').first.wait_for(); await r.point('.ag-plan', pause=900)
    await r.has('Greenfield Dairy', '.ag-plan')
    await r.say('approve', 'Approve, and the task is created and the person is told. Cancel, and nothing changes. You can also attach a file, such as meeting notes, and Claude will read it and suggest the updates.')
    n = await turns(r); await r.click('.ag-plan button.primary'); await reply(r, n)
    await r.expect(any(t['title'] == 'Collect the interval meter data' for t in state()['tasks']), 'the approved task was not created')
    await r.point('.ag-attach', pause=700)

async def proposals(r, who):
    await r.goto('/proposals')
    await r.begin('proposals', 'Proposals', 'Build a client proposal from standard blocks of scope and download it on the letterhead.')
    await r.say('new', 'Proposals are built from standard blocks of scope, so the wording and the fees stay consistent from one client to the next. Choose New proposal.')
    await r.click('text=New proposal'); await r.page.wait_for_url('**/proposals/new'); await r.settle()
    await r.say('blocks', 'Pick the client and the letterhead, then tick the blocks of work this client needs. The blocks are grouped by area: open access and trading, solar and storage, energy audit, advisory, and retainers.')
    await r.pick('select[name=project]', label='Greenfield Dairy'); await r.point('.pr-radio', pause=500)
    for t in ['PPA due diligence', 'RE100 roadmap']: await r.click(r.page.locator('.pr-tick', has_text=t).first.locator('input'))
    await r.say('make', 'Make the proposal. Each block arrives with its standard wording and fee, and you can adjust both for this client.')
    await r.click('button:has-text("Make the proposal")'); await r.page.wait_for_url(re.compile(r'/proposals/[0-9a-f]{12}$')); await r.page.locator('.pr-stage').first.wait_for(); await r.settle()
    await r.scroll(420); await r.scroll(0)
    await r.say('address', 'Fill in who it is addressed to. The page saves as you type, and the total at the side follows the fees.')
    op = r.page.locator('.pr-main .pr-card').first
    await r.type(op.locator('label', has_text='To').first.locator('input'), 'M/s Greenfield Dairy Pvt Ltd'); await r.page.keyboard.press('Tab')
    await r.page.wait_for_selector('.pr-saved.saved', timeout=15000)
    await r.say('download', 'When it reads well, download it as a Word file or a PDF. Once the client accepts, Make tasks turns the proposal into tasks for the team.')
    await r.point('button:has-text("Download PDF")', pause=500)
    async with r.page.expect_download() as d: await r.click('button:has-text("Download Word")')
    f = await d.value
    await r.expect(f.suggested_filename.endswith('.docx'), 'the Word file did not download')

async def haldiram(r, who):
    await r.goto('/')
    await r.begin('clientpage', 'Client pages', 'A page shared with the client’s own team, open only to people an admin allows.')
    await r.say('open', 'A client page is shared with the client’s own team. Haldiram’s page lists the work at every plant, and both teams update it. Open it from Client pages in the left menu.')
    await r.click('a.hxlink'); await r.page.wait_for_selector('.ftab'); await r.settle()
    await r.say('plant', 'Each tab is a plant. Pick one to see its tasks, then open a task to see its milestones, files and comments on the right.')
    await r.click(r.page.locator('.ftab').nth(2)); await r.settle()
    await r.click(r.page.locator('.hxrow a').first); await r.page.wait_for_selector('.hxpanel:not(.hxwait)'); await r.wait(800)
    await r.say('access', 'Admins decide who may open a client page, under Who can open them. The client’s people see that one page and nothing else in the app.')
    await r.goto('/'); await r.click('.side a:has-text("Who can open them")'); await r.settle()
    await r.expect('/access' in r.page.url, 'the access page did not open')

P = '/projects/satya-renewables'
async def projects(r, who):
    await r.goto('/projects')
    await r.begin('projects', 'Projects: the overview and the team', 'Open a project, read its overview, choose the lead and add the team.')
    await r.say('list', 'Projects are for longer engagements that need a plan, a team and files. You only see the projects you are part of. Open Satya Renewables.')
    await r.click(f'main a[href="{P}"]'); await r.settle()
    await r.say('overview', 'The header shows the lead, the dates and how much of the plan is done. Overview gathers what needs attention, the progress of each work stream, and recent changes.')
    await r.point('.ps-headbar .ps-facts', pause=700); await r.point('.ps-tile', pause=500); await r.scroll(380); await r.scroll(0)
    await r.say('tabs', 'The tabs across the top are Plan, Tasks, Files, Design studio and People. Under them is one pill for each work stream of the contract.')
    for i in range(1, 6): await r.point(r.page.locator('.ps-tabs a').nth(i), pause=300)
    await r.point(r.page.locator('.ps-streams a').nth(0), pause=350); await r.point(r.page.locator('.ps-streams a').nth(3), pause=350)
    await r.say('lead', 'Start on the People tab. An admin chooses the project lead, who then plans the work and manages the team.')
    await r.click('.ps-tabs a:has-text("People")'); await r.settle()
    await r.click('summary:has-text("Choose lead")'); await r.pick(r.page.locator('details[open] select[name=userId]').first, label='Ravi Kumar')
    await r.click('button:has-text("Save lead")'); await r.notice('Ravi Kumar now leads this project.')
    await r.say('member', 'Then add the team members. Only the people added here can see the project.')
    await r.click('summary:has-text("Add team member")'); await r.pick(r.page.locator('form:has-text("Add to project") select').first, label='Tara Singh')
    await r.click('button:has-text("Add to project")'); await r.notice('Added Tara Singh to the project.')

async def plan(r, who):
    await r.goto(P + '?tab=plan')
    await r.begin('plan', 'Projects: the plan', 'Set owners and dates, read the Gantt chart, calendar and heat map, add key dates and set the baseline.')
    rows = r.page.locator('.ps-rows > li.ps-row')
    await r.say('pen', 'The Plan tab is where the lead schedules the work. Every activity from the contract is listed under its work stream. Use the pen at the end of a line to set its owner and dates.')
    await r.click(rows.nth(0).locator('summary.iconbtn').first); f = rows.nth(0).locator('form').first
    await r.pick(f.locator('[name=ownerId]'), label='Ravi Kumar'); await r.setval(f.locator('[name=start]'), '2026-12-28'); await r.setval(f.locator('[name=end]'), '2027-02-26')
    await r.click(f.locator('button.btn.accent')); await r.notice('Activity saved.')
    await r.say('after', 'Do the same for the next activity. It can be told to start only after another one finishes, and the plan then warns you if the dates clash.')
    rows = r.page.locator('.ps-rows > li.ps-row')
    await r.click(rows.nth(1).locator('summary.iconbtn').first); f = rows.nth(1).locator('form').first
    await r.pick(f.locator('[name=ownerId]'), label='Tara Singh'); await r.setval(f.locator('[name=start]'), '2027-03-01'); await r.setval(f.locator('[name=end]'), '2027-04-30')
    await r.pick(f.locator('[name=afterId]'), index=1)
    await r.click(f.locator('button.btn.accent')); await r.notice('Activity saved.')
    await r.say('views', 'The Gantt chart now shows both bars against the months, with today marked. Switch to Calendar or Heat map to see the same plan month by month, or as the workload on each person.')
    await r.scroll(0); await r.point('.ps-gantt', pause=1200)
    await r.click('a:has-text("Calendar")'); await r.settle(); await r.wait(900)
    await r.click('a:has-text("Heat map")'); await r.settle(); await r.wait(900)
    await r.click('a:has-text("Gantt chart")'); await r.settle()
    await r.say('keydate', 'Add key dates for milestones, such as the award of the EPC contract. They show as diamonds on the chart.')
    await r.click('summary:has-text("Add key date")'); f = r.page.locator('form:has(button:has-text("Add key date"))').first
    await r.type(f.locator('[name=title]'), 'EPC contract awarded'); await r.setval(f.locator('[name=date]'), '2027-02-26')
    await r.click(f.locator('button:has-text("Add key date")')); await r.notice('Key date saved.')
    await r.say('baseline', 'When the dates are agreed, set the baseline. From then on, any change of dates shows as slippage against it.')
    await r.click('summary:has-text("Set baseline")'); await r.click('button:has-text("Set the baseline")'); await r.notice('Baseline set')

async def stream(r, who):
    await r.goto(P); href = await r.page.locator('.ps-streams a').first.get_attribute('href')
    await r.goto(href)
    await r.begin('stream', 'Projects: work streams and tasks', 'Notes, tasks, tables and progress inside one work stream.')
    await r.say('notes', 'Each work stream has its own page with its activities, key dates, tables, files and tasks. The pen beside the name opens its notes, where the lead records the approach and what is agreed.')
    await r.click('.ps-titleline summary.iconbtn'); f = r.page.locator('.ps-titleline form')
    await r.type(f.locator('[name=note]'), 'EPC bids are compared on rate per watt peak. Site visits every fortnight.', delay=14)
    await r.click(f.locator('button.btn.accent')); await r.notice('saved')
    await r.say('task', 'Add a task under an activity and give it to a team member with a due date. Project tasks reach that person by email and appear in their morning summary.')
    await r.click('summary:has-text("Add task")'); f = r.page.locator('form:has(button:has-text("Add task"))').first
    await r.pick(f.locator('[name=where]'), index=1)
    await r.type(f.locator('[name=title]'), 'Collect three EPC quotations'); await r.pick(f.locator('[name=assigneeId]'), label='Tara Singh'); await r.setval(f.locator('[name=due]'), '2027-01-15')
    await r.click(f.locator('button:has-text("Add task")')); await r.notice('Task added for Tara Singh.')
    await r.say('table', 'Tables keep structured lists, such as a vendor comparison. Add a row for each vendor, and share the table with the client when it is ready.')
    sec = r.page.locator('section', has_text='Vendor comparison').last
    await r.click(sec.locator('summary:has-text("Add row")')); f = sec.locator('form:has(button:has-text("Add row"))').first
    for i, v in enumerate(['Sunbeam EPC', 'Modules and inverters', '3.05']):
        if await f.locator(f'[name=c{i}]').count(): await r.type(f.locator(f'[name=c{i}]'), v)
    await r.click(f.locator('button:has-text("Add row")')); await r.notice('')
    await r.has('Sunbeam EPC', '.ps-main')
    await r.say('progress', 'The owner of an activity reports progress with the pen, or leaves the app to work it out from the tasks that are closed.')
    row = r.page.locator('.ps-rows > li.ps-row').first
    await r.click(row.locator('summary.iconbtn').first); f = row.locator('form').first
    await r.click(f.locator('[name=auto]')); await r.setval(f.locator('[name=progress]'), '40')
    await r.click(f.locator('button.btn.accent')); await r.notice('Activity saved.')
    await r.expect('40%' in await r.page.locator('.ps-rows > li.ps-row').first.locator('.c-prog').inner_text(), 'the progress did not show')
    await r.say('close', 'A project task is closed like any other task: choose Close with update and say what was done.')
    li = r.page.locator('li', has_text='Collect three EPC quotations').last
    await r.click(li.locator('summary').first) if not await li.locator('summary:has-text("Close with update")').is_visible() else None
    await r.click(li.locator('summary:has-text("Close with update")'))
    await r.type(li.locator('textarea[name=update]'), 'Three quotations received and entered in the vendor comparison.', delay=14)
    await r.click(li.locator('button:has-text("Close task")')); await r.notice('Task closed.')

KML = """<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Placemark><name>Jhansi site</name><Polygon><outerBoundaryIs><LinearRing><coordinates>
78.5600,25.4450,0 78.5740,25.4442,0 78.5757,25.4536,0 78.5686,25.4568,0 78.5608,25.4544,0 78.5600,25.4450,0</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></kml>"""
async def files(r, who):
    os.makedirs('/tmp/tutfiles', exist_ok=True)
    open('/tmp/tutfiles/EPC benchmark rates.csv', 'w').write('Vendor,Rate per Wp\nSunbeam EPC,3.05\nHelio Build,3.12\n'); open('/tmp/tutfiles/jhansi-site.kml', 'w').write(KML)
    await r.goto(P + '?tab=files')
    await r.begin('files', 'Projects: files and the design studio', 'Upload project files to the shared drive, then lay out a solar and battery plant on a piece of land.')
    await r.say('upload', 'Files are saved to the company’s Google shared drive, through the app. Choose the files, pick the work stream they belong to, and upload. A file stays with the team until you share it with the client.')
    box = r.page.locator('.ps-up').first; await r.point(box, pause=500)
    await box.locator('input[type=file]').set_input_files('/tmp/tutfiles/EPC benchmark rates.csv'); await r.wait(500)
    await r.pick(box.locator('select'), index=1); await r.click(box.locator('button:has-text("Upload")'))
    await r.page.locator('.ps-files li', has_text='EPC benchmark rates.csv').first.wait_for(timeout=30000); await r.wait(600)
    await r.say('design', 'The Design studio turns a piece of land into an indicative solar and battery layout. Start a design and give its land: an outline file from Google Earth or a drawing, a marked picture, or simply its length and width.')
    await r.click('.ps-tabs a:has-text("Design studio")'); await r.settle()
    await r.click('summary:has-text("New design")'); f = r.page.locator('form', has_text='Start design').first
    await r.type(f.locator('[name=name]'), 'Jhansi 130 MW AC'); await r.click(f.locator('button:has-text("Start design")')); await r.notice('Design started.')
    await r.point('.ps-land', pause=500); await r.page.locator('.ps-land input[type=file]').set_input_files('/tmp/tutfiles/jhansi-site.kml')
    await r.page.locator('.ps-iso svg').first.wait_for(timeout=30000); await r.settle(); await r.wait(900)
    await r.say('drawing', 'The drawing shows the module blocks, the inverters, the substation and the battery yard on your land. Click any part to see the makes you can choose and what each would give on this land. The equipment figures are typical values until they are checked against datasheets.')
    await r.point('.ps-iso svg', pause=900)
    await r.click(r.page.locator('.ps-iso g.mod').nth(40)); await r.page.locator('#panel').wait_for(); await r.wait(1200)
    await r.click(r.page.locator('.ps-iso g.inv').first); await r.wait(1200)
    await r.say('yield', 'Enter the yearly irradiation at the site, from Solargis, Meteonorm or a PVsyst report, and the studio estimates the generation and the CUF. It is a rule of thumb to start a conversation, not a simulation.')
    await r.scroll(0); await r.point(r.page.locator('.ps-tile', has_text='CUF').first, pause=600)
    did = re.search(r'd=([0-9a-f]{12})', r.page.url).group(1)
    await r.goto(f'{P}?tab=design&d={did}&part=yield')
    f = r.page.locator('form:has(button:has-text("Save yield inputs"))').first
    await r.type(f.locator('[name=ghi]'), '1900'); await r.click(f.locator('button:has-text("Save yield inputs")')); await r.notice('Design updated.')
    await r.scroll(0); await r.point(r.page.locator('.ps-tile', has_text='CUF').first, pause=1000)

async def client(r, who):
    await r.goto(P + '?tab=people')
    await r.begin('client', 'Projects: giving the client access', 'Add the client’s person and choose what they can see.')
    await r.say('add', 'To let the client follow the project, add their person on the People tab. They receive a link to set a password, and they can open this project only.')
    await r.click('summary:has-text("Add client person")'); f = r.page.locator('form', has_text='Add and send link').first
    await r.type(f.locator('[name=name]'), 'Alok Mehta'); await r.type(f.locator('[name=email]'), 'alok@satya.example.test')
    await r.click(f.locator('button:has-text("Add and send link")')); await r.notice('Added Alok Mehta.')
    await r.say('share', 'The client sees the plan and can comment. Files, tables and designs stay with the team until you press Share with client on each one.')
    await r.click('.ps-tabs a:has-text("Files")'); await r.settle()
    await r.click(r.page.locator('.ps-files li', has_text='EPC benchmark rates.csv').first.locator('button:has-text("Share with client")')); await r.notice('')
    await r.has('Shared', '.ps-main')

async def fees(r, who):
    await r.goto(P + '?tab=fees')
    await r.begin('fees', 'Projects: fees, for admins', 'Fee terms, the invoice schedule and payments. Only admins see this tab.', admin=True)
    await r.say('terms', 'The Fees tab is visible to admins only. Record the fee terms once, and the app lays out the schedule of invoices.')
    await r.click(r.page.locator('.ps-main summary:has-text("Change")').first); f = r.page.locator('form:has(button:has-text("Save fee terms"))').first
    await r.setval(f.locator('[name=amount]'), '250000'); await r.setval(f.locator('[name=gstPct]'), '18'); await r.setval(f.locator('[name=first]'), '2027-01-01'); await r.setval(f.locator('[name=count]'), '12')
    await r.click(f.locator('button:has-text("Save fee terms")')); await r.notice('Fee terms saved.')
    await r.say('invoice', 'Record each invoice when it is raised, and the payment when it arrives, so what is outstanding is always clear. The figures in this film are made up.')
    await r.click('summary:has-text("Record an invoice")'); f = r.page.locator('details[open] form:has(button:has-text("Record invoice"))').first
    await r.type(f.locator('[name=no]'), 'JW/26-27/041'); await r.pick(f.locator('[name=kind]'), value='retainer'); await r.setval(f.locator('[name=date]'), day(0)); await r.setval(f.locator('[name=amount]'), '250000'); await r.setval(f.locator('[name=gst]'), '45000')
    await r.type(f.locator('[name=what]'), 'Retainer for January 2027')
    await r.click(f.locator('button:has-text("Record invoice")')); await r.notice('Invoice JW/26-27/041 saved.')
    await r.click('summary:has-text("Record payment")'); f = r.page.locator('form:has(button:has-text("Save payment"))').first
    await r.setval(f.locator('[name=paid]'), '270000'); await r.setval(f.locator('[name=tds]'), '25000'); await r.setval(f.locator('[name=paidOn]'), day(0))
    await r.click(f.locator('button:has-text("Save payment")')); await r.notice('')

async def team(r, who):
    await r.goto('/team')
    await r.begin('team', 'The team, for admins', 'Add a person and send their invitation.', admin=True)
    await r.say('add', 'Admins add people on the Team page. Enter the name and email. The person gets an invitation link and sets their own password, so nobody else ever knows it.')
    await r.click('summary:has-text("Add a person")'); await r.type('form.grid [name=name]', 'Kiran Rao'); await r.type('form.grid [name=email]', 'kiran@example.test')
    await r.click('button:has-text("Add person")'); await r.notice('Added')
    await r.say('end', 'That is the whole workflow: clients and tasks, Ask Claude, proposals, client pages, and projects with a plan, files and designs. Open any chapter again from the list whenever you need it.')
    await r.point(r.page.locator('li.task', has_text='kiran@example.test').first, pause=900)

CHAPTERS = [signin, assign, work, claude, proposals, haldiram, projects, plan, stream, files, client, fees, team]
