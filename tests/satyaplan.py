# The one-time update of the Satya Renewables project to the term sheet of 29 December 2026, with a first plan of dates.
# A fresh copy keeps the project as first made; only a project that existed before the plan was written is updated,
# and only where nothing has been set by the team.
import json, os, re
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); FILE = os.environ['DATA_DIR'] + '/sites.json'
PLAN = json.load(open('/home/claude/tasks-app/lib/satya-plan.json'))
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:500]}'), flush=True)
def doc(): return json.load(open(FILE))
def satya(d=None): return next(s for s in (d or doc())['sites'] if s['slug'] == 'satya-renewables')
P = BASE + '/projects/satya-renewables'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    a = b.new_context(viewport={'width': 1440, 'height': 1000}).new_page(); errs = []
    a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    a.goto(BASE + '/login'); a.fill('[name=email]', who['email']); a.fill('[name=password]', who['password']); a.click('button:has-text("Sign in")'); a.wait_for_url(re.compile(r'/$'))
    a.goto(BASE + '/projects'); a.wait_for_load_state('networkidle')
    s = satya()
    check('P01 a fresh copy keeps the project as first made, and never applies the update later', len(s['streams']) == 5 and len(s['acts']) == 15 and all(not x['start'] for x in s['acts']) and 'satya-plan-1' in doc()['seeded'] and s['start'] == '2026-12-28')

    # ---- make this copy look like the live one: made before the plan, with some work already done by the team
    d = doc(); s = satya(d); s['createdAt'] = 1798300000000 - 3 * 86400000; d['seeded'].remove('satya-plan-1')
    pv = next(x for x in s['acts'] if x['title'].startswith('PVsyst')); pv.update(start='2027-01-11', end='2027-02-05', note='Ajeet: waiting for the KML', progress=30, auto=False)
    c1 = next(x for x in s['streams'] if x['title'].startswith('C&I'))
    s['acts'].append({'id': 'teamact00001', 'streamId': c1['id'], 'title': 'Visit two buyers in Kanpur', 'start': '2027-02-01', 'end': '2027-02-05', 'ownerId': '', 'progress': 0, 'auto': True, 'note': ''})
    s['streams'].append({'id': 'teamstream01', 'no': 6, 'part': '', 'title': 'Land records', 'note': 'Added by the team'})
    s['acts'].append({'id': 'teamact00002', 'streamId': 'teamstream01', 'title': 'Collect the khasra list', 'start': '', 'end': '', 'ownerId': '', 'progress': 0, 'auto': True, 'note': ''})
    debt = next(x for x in s['streams'] if x['title'] == 'Debt syndication'); tables = [(t['title'], t['streamId']) for t in s.get('tables', [])]
    ids = {x['title']: x['id'] for x in s['acts']}
    json.dump(d, open(FILE, 'w'))
    a.goto(BASE + '/projects'); a.wait_for_load_state('networkidle')
    s = satya(); st = {x['title']: x for x in s['streams']}; ac = {x['title']: x for x in s['acts']}
    check('P02 the project now follows the term sheet: 140 MW AC, 1 January to 31 December 2027', s['start'] == '2027-01-01' and s['end'] == '2027-12-31' and s['about'].startswith('140 MW AC'))
    check('P03 work streams are in the term sheet\'s order, with loan advisory and private equity as Phase 2, and the team\'s own stream last', [x['title'] for x in s['streams']] == [p['title'] for p in PLAN['streams']] + ['Land records'] and [x['no'] for x in s['streams']] == [1, 2, 3, 4, 5, 6, 7] and [x['part'] for x in s['streams']][:6] == ['A', 'A', 'A', 'B', 'C', 'D'], [x['title'] for x in s['streams']])
    check('P04 the renamed stream is the same stream, so its table and activities stay with it', st['Loan advisory (Phase 2, on request)']['id'] == debt['id'] and [(t['title'], t['streamId']) for t in s['tables']] == tables and ac['Loan application filed with multiple lending agencies']['streamId'] == debt['id'])
    planned = [x for p in PLAN['streams'] for x in p['acts']]
    check('P05 every activity of the plan is there, the old ones under their old ids', all(x['title'] in ac for x in planned) and all(ac[t]['id'] == i for t, i in ids.items()) and len(s['acts']) == len(planned) + 2, len(s['acts']))
    ok = all(ac[x['title']]['start'] == x['start'] and ac[x['title']]['end'] == x['end'] for x in planned if not x['title'].startswith('PVsyst'))
    check('P06 empty activities get the planned dates, and Phase 2 stays undated', ok and not ac['Placement of private equity for the project']['start'] and not ac['Bankable detailed project report (DPR) with a detailed financial model']['start'])
    pv = ac["PVsyst analysis of the plant's energy generation"]
    check('P07 what the team had already set is left exactly as it was', pv['start'] == '2027-01-11' and pv['end'] == '2027-02-05' and pv['note'] == 'Ajeet: waiting for the KML' and pv['progress'] == 30 and ac['Visit two buyers in Kanpur']['start'] == '2027-02-01' and st['Land records']['note'] == 'Added by the team' and 'Collect the khasra list' in ac)
    ref = {x['ref']: x['title'] for x in planned}
    check('P08 each activity waits for the one the plan names', all(ac[x['title']].get('afterId', '') == (ac[ref[x['after']]]['id'] if x['after'] else '') for x in planned))
    order = [x['title'] for x in s['acts'] if x['streamId'] == st['Sale of power']['id']]
    check('P09 sale of power runs from the letter of intent to first billing, in that order', order == [x['title'] for x in PLAN['streams'][3]['acts']], order)
    dd = {x['title']: x['date'] for x in s['dates']}
    check('P10 key dates: the start and end are moved, and the milestones added once', dd == {x[0]: x[1] for x in PLAN['dates']}, dd)
    check('P11 the admin-only fee note now quotes the term sheet', s['fees']['note'] == PLAN['fees'] and '₹2.5 lakh' in s['fees']['note'])

    # ---- on the page
    a.goto(P + '?tab=plan'); a.wait_for_load_state('networkidle'); t = a.inner_text('.ps-main'); head = a.inner_text('.ps-headbar')
    check('P12 the Plan tab shows the new dates on the Gantt chart and the listing, with no script errors', '1 Jan 2027 to 31 Dec 2027' in head and a.locator('.ps-rows > li.ps-row').count() == len(planned) + 2 and '4 Jan 2027 to 31 Mar 2027' in t and a.locator('.ps-gantt').count() == 1 and not errs, errs)
    flags = a.locator('.ps-rows > li.ps-row .c-state .chip.warn').all_inner_texts()
    check('P13 the loaded dates do not clash with each other; the one clash flagged is with the dates the team had already set', len(flags) == 1 and 'Starts before PVsyst' in flags[0] and a.locator('#a-' + ac['BESS analysis for the project']['id'] + ' .c-state .chip.warn').count() == 1, flags)
    a.goto(P); a.wait_for_load_state('networkidle')
    check('P14 the overview says what was done, and the streams read in the new order', 'brought in line with the signed term sheet of 29 December 2026' in a.inner_text('.ps-main') and [x.strip().split('\n')[-1].strip() for x in a.locator('.ps-streams a').all_inner_texts()][:6] == [p['title'] for p in PLAN['streams']], a.locator('.ps-streams a').all_inner_texts())
    a.goto(P + '?tab=fees'); a.wait_for_load_state('networkidle')
    check('P15 the Fees tab, for admins, shows the term sheet\'s terms', '₹7 lakh where jouleWise brings the buyer' in a.inner_text('.ps-main'))
    before = json.dumps(satya(), sort_keys=True); a.goto(BASE + '/projects'); a.wait_for_load_state('networkidle'); a.goto(P + '?tab=plan'); a.wait_for_load_state('networkidle')
    check('P16 it is applied once only', json.dumps(satya(), sort_keys=True) == before)
    b.close()
print(f'{total - fails}/{total} checks passed' if not fails else f'{fails} of {total} checks FAILED')
