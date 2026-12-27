# The design studio through the pages, as a person would use it: land from KML, DXF, a marked picture and a rectangle;
# the isometric drawing and its clickable parts; comparing makes; yield; who may see and change a design. Local only.
import json, math, os, re, secrets
from PIL import Image, ImageDraw
from playwright.sync_api import sync_playwright
BASE = os.environ['BASE']; who = json.load(open('/tmp/seed.json')); D = '/tmp/land'; os.makedirs(D, exist_ok=True)
fails = 0; total = 0
def check(name, ok, detail=''):
    global fails, total
    total += 1; fails += 0 if ok else 1
    print(('PASS  ' if ok else 'FAIL  ') + name + ('' if ok else f'  {str(detail)[:400]}'), flush=True)
def shoelace(p): return abs(sum(p[i][0] * p[(i + 1) % len(p)][1] - p[(i + 1) % len(p)][0] * p[i][1] for i in range(len(p)))) / 2
# ---- sample land files (made up for the test)
shape = [(0, 0), (1500, 0), (1650, 500), (1400, 1200), (600, 1300), (-100, 800)]   # metres
lat0, lon0 = 25.45, 78.57; kx = 111320 * math.cos(math.radians(lat0)); ky = 110540
open(f'{D}/jhansi.kml', 'w').write('<?xml version="1.0"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><name>Site</name><Polygon><outerBoundaryIs><LinearRing><coordinates>' + ' '.join(f'{lon0 + x / kx},{lat0 + y / ky},0' for x, y in shape + shape[:1]) + '</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark></Document></kml>')
dshape = [(500000, 2815000), (500900, 2815000), (500900, 2815700), (500400, 2815900), (500000, 2815600)]
def lw(pts, closed): return ['0', 'LWPOLYLINE', '8', 'L', '90', str(len(pts)), '70', '1' if closed else '0'] + [v for x, y in pts for v in ('10', str(x), '20', str(y))]
open(f'{D}/site.dxf', 'w').write('\r\n'.join(['0', 'SECTION', '2', 'ENTITIES'] + lw([(500100, 2815100), (500800, 2815300), (500300, 2815800)], False) + lw(dshape, True) + ['0', 'ENDSEC', '0', 'EOF']))
open(f'{D}/site.dwg', 'wb').write(b'AC1032' + secrets.token_bytes(200))
im = Image.new('RGB', (2000, 1500), '#f4efe2'); dr = ImageDraw.Draw(im)
for r in range(60, 900, 70): dr.ellipse([900 - r * 1.3, 700 - r, 900 + r * 1.3, 700 + r], outline='#b08a5a', width=3)
dr.rectangle([300, 250, 1700, 1250], outline='#c0392b', width=6); dr.line([300, 1400, 700, 1400], fill='black', width=8); dr.text((440, 1420), '500 m', fill='black')
im.save(f'{D}/contours.jpg', quality=85)
P = BASE + '/projects/satya-renewables'
def settle(pg): pg.wait_for_load_state('networkidle')
def said(pg, text):
    try: pg.locator('.notice', has_text=text).first.wait_for(timeout=15000); return True
    except Exception: return False
def fresh(pg): pg.evaluate("document.querySelectorAll('.notice').forEach((n) => n.remove())")
def tile(pg, label): return pg.locator('.ps-tile', has_text=label).locator('b').inner_text()
def num(s): return float(re.sub(r'[^0-9.]', '', s.split()[0].replace(',', '')))
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
    def page(): return b.new_context(viewport={'width': 1440, 'height': 1000}).new_page()
    a = page(); errs = []; a.on('pageerror', lambda e: errs.append(str(e)[:200]))
    a.goto(BASE + '/login'); a.fill('[name=email]', who['email']); a.fill('[name=password]', who['password']); a.click('button:has-text("Sign in")'); a.wait_for_url(BASE + '/')
    def join(name, email, client=False):
        if client:
            a.goto(P + '?tab=people'); a.locator('summary', has_text='Add client person').click(); f = a.locator('form', has_text='Add and send link'); f.locator('[name=name]').fill(name); f.locator('[name=email]').fill(email); f.locator('button:has-text("Add and send link")').click(); said(a, 'Added')
            link = '/invite/' + next(u['invite'] for u in json.load(open(os.environ['DATA_DIR'] + '/state.json'))['staff'] if u['email'] == email)
        else:
            a.goto(BASE + '/team'); settle(a); a.click('summary:has-text("Add a person")'); a.fill('form.grid input[name=name]', name); a.fill('form.grid input[name=email]', email); a.click('button:has-text("Add person")'); settle(a)
            link = a.locator('li.task', has_text=email).locator('.invite input').input_value()
        m = page(); pw = 'T' + secrets.token_urlsafe(12)
        m.goto(BASE + link[link.index('/invite/'):]); m.fill('input[name=password]', pw); m.fill('input[name=confirm]', pw); m.click('button:has-text("Save password")'); m.wait_for_url(re.compile(r'/(projects.*)?$')); settle(m); return m
    a.goto(BASE + '/projects'); settle(a)
    ravi = join('Ravi Design', 'ravid@example.test'); out = join('Omar Outside', 'omar@example.test')
    a.goto(P + '?tab=people'); a.locator('summary', has_text='Add team member').click(); a.locator('form', has_text='Add to project').locator('select').select_option(label='Ravi Design'); a.click('button:has-text("Add to project")'); said(a, 'Added Ravi Design')
    cl = join('Alok Client', 'alok@satya.example.test', client=True)
    site_id = a.locator('input[name=site]').first.get_attribute('value')

    # ---- the equipment list
    ravi.goto(P + '?tab=design&gear=1'); settle(ravi); t = ravi.inner_text('.ps-main')
    check('D01 the equipment list starts with modules, inverters and BESS, every entry marked as not checked', ravi.locator('.ps-act').count() >= 12 and ravi.locator('.chip.warn', has_text='Not checked against a datasheet').count() == ravi.locator('.ps-act').count() and 'typical figures for a class of product' in t, ravi.locator('.ps-act').count())

    # ---- a ground-mounted design from a KML file
    ravi.goto(P + '?tab=design'); ravi.locator('summary', has_text='New design').click(); f = ravi.locator('form', has_text='Start design'); f.locator('[name=name]').fill('Jhansi 130 MW AC'); f.locator('button:has-text("Start design")').click(); ok = said(ravi, 'Design started.')
    check('D02 a member starts a design and is asked for the land first', ok and 'Give the land first' in ravi.inner_text('.ps-main') and ravi.locator('.ps-iso').count() == 0)
    durl = ravi.url.split('&part')[0].split('&done')[0]; did = re.search(r'd=([0-9a-f]{12})', durl).group(1)
    ravi.locator('.ps-land input[type=file]').set_input_files(f'{D}/jhansi.kml'); ravi.locator('.ps-iso svg').wait_for(timeout=20000); settle(ravi)
    ha = shoelace(shape) / 10000; t = ravi.inner_text('.ps-main')
    ravi.goto(durl + '&part=land'); settle(ravi); t = ravi.inner_text('#panel')
    got = float(re.search(r'([\d.,]+) hectares', t).group(1).replace(',', ''))
    check('D03 the KML outline gives the land\'s area and where it is', abs(got - ha) / ha < 0.01 and 'from a KML file' in t and '25.45' in t and '78.57' in t, f'{got} vs {ha} {t[:200]}')
    fit = num(tile(ravi, 'DC,'))
    check('D04 the land is filled with modules: about 0.45 of the usable land', 0.88 * ha * 0.45 * 580 / (2.278 * 1.134) / 100 < fit < 1.0 * ha * 0.45 * 580 / (2.278 * 1.134) / 100, f'{fit} MWp on {ha} ha')
    check('D05 the isometric drawing shows modules, inverter stations and a substation, each a link to its options', ravi.locator('.ps-iso g.mod').count() > 100 and ravi.locator('.ps-iso g.inv').count() >= 1 and ravi.locator('.ps-iso g.sub').count() == 1 and ravi.locator('.ps-iso a[href*="part=modules"]').count() == 1 and ravi.locator('.ps-iso a[href*="part=grid"]').count() == 1 and ravi.locator('.ps-iso a[href*="part=land"]').count() == 1)
    ravi.locator('.ps-iso a[href*="part=modules"] g.mod').first.click(); ravi.wait_for_url(re.compile('part=modules')); settle(ravi)
    rows = ravi.locator('#panel tbody tr')
    check('D06 clicking the modules in the drawing lists every make with what it would give on this land', rows.count() == 7 and ravi.locator('#panel tr.on .chip.go', has_text='In use').count() == 1 and 'Needs irradiation' in ravi.inner_text('#panel'), rows.count())
    ravi.locator('#panel tr', has_text='620 Wp class').first.locator('button:has-text("Use this")').click(); said(ravi, 'Design updated.')
    fit2 = num(tile(ravi, 'DC,'))
    check('D07 choosing a larger module raises the DC capacity the same land takes', fit2 > fit * 1.005 and 'Jinko Solar' in ravi.locator('#panel tr.on').inner_text(), f'{fit} -> {fit2}')

    # ---- capacity, substation, BESS, yield
    ravi.goto(durl + '&part=grid'); f = ravi.locator('#panel form'); f.locator('[name=acTarget]').fill('130'); f.locator('[name=side]').select_option('E'); f.locator('button:has-text("Save capacity")').click(); said(ravi, 'Design updated.')
    ac = num(tile(ravi, 'AC,')); dc = num(tile(ravi, 'DC,'))
    check('D08 asking for 130 MW AC builds about 169 MWp and leaves land over', abs(ac - 130) < 3 and abs(dc - 169) < 2 and ravi.locator('.ps-iso .spare').count() > 0 and 'used of' in ravi.inner_text('.ps-tiles'), f'{ac} {dc}')
    ravi.goto(durl + '&part=bess'); f = ravi.locator('#panel form').first; f.locator('[name=bessMWh]').fill('200'); f.locator('button:has-text("Set storage")').click(); said(ravi, 'Design updated.')
    check('D09 200 MWh of storage adds a yard of 40 containers beside the substation, with makes to compare', '40 containers' in ravi.inner_text('.ps-tiles') and ravi.locator('.ps-iso g.bess').count() == 40 and ravi.locator('#panel tbody tr').count() == 3 and ravi.locator('.ps-iso a[href*="part=bess"]').count() == 1, ravi.inner_text('.ps-tiles'))
    ravi.goto(durl + '&part=yield'); f = ravi.locator('#panel form'); f.locator('[name=ghi]').fill('1900'); f.locator('button:has-text("Save yield inputs")').click(); said(ravi, 'Design updated.')
    cuf = num(tile(ravi, 'CUF')); t = ravi.inner_text('#panel')
    kwh = 1900 * 1.06 * 1.05 * (1 - 0.29 * 25 / 100) * 0.88 * 0.987
    check('D10 with the irradiation entered, the CUF follows the stated assumptions, and says it is a rule of thumb', abs(cuf - 100 * kwh * dc / (ac * 8760)) < 0.3 and 'rule-of-thumb estimate, not a simulation' in t and 'Not entered yet' in t, f'{cuf} vs {100 * kwh * dc / (ac * 8760)}')
    fresh(ravi); f = ravi.locator('#panel form'); f.locator('[name=pvsystCuf]').fill('27.4'); f.locator('button:has-text("Save yield inputs")').click(); said(ravi, 'Design updated.')
    check('D11 the PVsyst CUF is shown beside the indicative one', re.search(r'CUF from PVsyst\s+27\.4%', ravi.inner_text('#panel')) is not None)
    ravi.goto(durl + '&part=inverters'); settle(ravi)
    check('D12 inverters are compared by number, AC capacity and CUF', ravi.locator('#panel tbody tr').count() == 5 and re.search(r'\d+\.\d+%', ravi.locator('#panel tbody tr').first.inner_text()) is not None)

    # ---- other ways to give the land
    ravi.goto(durl + '&part=land'); ravi.locator('.ps-land input[type=file]').set_input_files(f'{D}/site.dwg')
    check('D13 a DWG drawing is refused with how to save it as DXF', said(ravi, 'save it as DXF'))
    ravi.locator('.ps-land input[type=file]').set_input_files(f'{D}/site.dxf'); ravi.locator('#panel .meta', has_text='from a DXF drawing').wait_for(timeout=20000)
    got = float(re.search(r'([\d.,]+) hectares', ravi.inner_text('#panel')).group(1).replace(',', ''))
    check('D14 a DXF drawing gives its closed boundary, not the open lines in it', abs(got - shoelace(dshape) / 10000) < 0.02, f'{got} vs {shoelace(dshape) / 10000}')
    ravi.locator('.ps-land input[type=file]').set_input_files(f'{D}/contours.jpg'); pic = ravi.locator('.ps-pic'); pic.wait_for(timeout=20000); box = pic.bounding_box(); k = box['width'] / 2000
    for x, y in [(300, 250), (1700, 250), (1700, 1250), (300, 1250)]: pic.click(position={'x': x * k, 'y': y * k})
    ravi.locator('button', has_text='Known distance').click()
    for x, y in [(300, 1400), (700, 1400)]: pic.click(position={'x': x * k, 'y': y * k})
    ravi.locator('.ps-mark input[type=number]').fill('500'); ravi.locator('button:has-text("Save outline")').click(); ravi.locator('#panel .meta', has_text='marked on a picture').wait_for(timeout=20000); settle(ravi)
    got = float(re.search(r'([\d.,]+) hectares', ravi.inner_text('#panel')).group(1).replace(',', '')); want = (1400 * 1.25) * (1000 * 1.25) / 10000
    check('D15 a boundary marked on a picture, with one known distance, gives the land to scale', abs(got - want) / want < 0.03 and ravi.locator('.ps-iso svg image').count() == 1, f'{got} vs {want}')
    src = ravi.locator('.ps-iso svg image').get_attribute('href')
    r1 = ravi.request.get(BASE + src); r2 = cl.request.get(BASE + src); r3 = out.request.get(BASE + src); r4 = b.new_context().request.get(BASE + src)
    check('D16 the picture under the drawing is served to the project team only', r1.status == 200 and r1.headers['content-type'] == 'image/jpeg' and r2.status == 404 and r3.status == 404 and r4.status == 401, f'{r1.status} {r2.status} {r3.status} {r4.status}')
    f = ravi.locator('form', has_text='Use a rectangle'); f.locator('[name=length]').fill('1000'); f.locator('[name=width]').fill('600'); f.locator('button:has-text("Use a rectangle")').click(); said(ravi, 'Land set from its length and width.')
    check('D17 or simply its length and width', '60 hectares' in ravi.inner_text('#panel') and ravi.locator('.ps-iso svg image').count() == 0, ravi.inner_text('#panel')[:160])
    f = ravi.locator('form', has_text='Save spacing'); f.locator('[name=setback]').fill('400'); f.locator('button:has-text("Save spacing")').click(); refused = said(ravi, 'The setback must be a number from 0 to 200.')
    f = ravi.locator('form', has_text='Use a rectangle'); f.locator('[name=length]').fill('30'); f.locator('[name=width]').fill('30'); f.locator('button:has-text("Use a rectangle")').click(); said(ravi, 'Land set from its length and width.')
    f = ravi.locator('form', has_text='Save spacing'); f.locator('[name=setback]').fill('14'); f.locator('button:has-text("Save spacing")').click(); said(ravi, 'Design updated.')
    check('D18 a setback out of range is refused, and one that leaves no room says so instead of drawing nothing', refused and 'too small for a plant once the setback is taken off' in ravi.inner_text('.ps-main') and ravi.locator('.ps-iso').count() == 0, ravi.inner_text('.ps-main')[:200])
    f = ravi.locator('form', has_text='Use a rectangle'); f.locator('[name=length]').fill('1000'); f.locator('[name=width]').fill('600'); f.locator('button:has-text("Use a rectangle")').click(); said(ravi, 'Land set from its length and width.')
    fresh(ravi); f = ravi.locator('form', has_text='Save spacing'); f.locator('[name=setback]').fill('10'); f.locator('[name=mount]').select_option('tracker'); f.locator('button:has-text("Save spacing")').click(); said(ravi, 'Design updated.')
    ravi.goto(durl + '&part=yield'); settle(ravi)
    check('D19 trackers use their own rule-of-thumb gain', re.search(r'tracking module plane\s+18%', ravi.inner_text('#panel')) is not None, ravi.inner_text('#panel')[:300])

    # ---- a rooftop
    ravi.goto(P + '?tab=design'); ravi.locator('summary', has_text='New design').click(); f = ravi.locator('form', has_text='Start design'); f.locator('[name=name]').fill('Warehouse roof'); f.locator('[name=kind]').select_option('roof'); f.locator('button:has-text("Start design")').click(); said(ravi, 'Design started.')
    f = ravi.locator('form', has_text='Use a rectangle'); f.locator('[name=length]').fill('120'); f.locator('[name=width]').fill('60'); f.locator('button:has-text("Use a rectangle")').click(); said(ravi, 'Land set')
    mw = num(tile(ravi, 'DC,'))
    check('D20 a 120 by 60 m roof takes about 0.9 MWp, drawn on a building with string inverters', 0.8 < mw < 1.0 and ravi.locator('.ps-iso .wall').count() == 4 and 'String inverter' in ravi.goto(ravi.url.split('&part')[0].split('&done')[0] + '&part=inverters').text()[:0] + ravi.locator('#panel tr.on').inner_text(), mw)

    # ---- who sees and changes a design
    cl.goto(P + '?tab=design'); settle(cl)
    check('D21 the client\'s person sees no design until one is shared', 'No design has been shared with you yet.' in cl.inner_text('.ps-main') and 'Jhansi 130' not in cl.inner_text('body'))
    check('D22 a member cannot share or remove a design', ravi.locator('button:has-text("Share with client")').count() == 0 and ravi.locator('summary', has_text='Remove design').count() == 0)
    a.goto(durl); a.locator('button:has-text("Share with client")').click(); said(a, 'is now shared with the client.')
    cl.goto(durl); settle(cl)
    check('D23 once shared they see the drawing and figures, and nothing to change', cl.locator('.ps-iso svg').count() == 1 and cl.locator('#panel form').count() == 0 and cl.locator('button:has-text("Use this")').count() == 0 and 'Warehouse roof' not in cl.goto(P + '?tab=design').text()[:0] + cl.inner_text('.ps-main'))
    body = json.dumps({'site': site_id, 'design': did, 'source': 'rect', 'points': [[0, 0], [50, 0], [50, 50], [0, 50]]})
    post = lambda pg: pg.request.post(BASE + '/api/projects/land', data=body, headers={'content-type': 'application/json'})
    r = [post(cl).status, post(out).status, post(b.new_context().new_page()).status]
    ravi.goto(durl + '&part=land'); settle(ravi)
    check('D24 the client, an outsider and a signed-out visitor cannot change the land by sending it directly', r == [400, 400, 401] and '60 hectares' in ravi.inner_text('#panel'), r)
    bad = ravi.request.post(BASE + '/api/projects/land', data=json.dumps({'site': site_id, 'design': did, 'source': 'kml', 'points': [[0, 0], [1, 0], [1, 1]]}), headers={'content-type': 'application/json'})
    huge = ravi.request.post(BASE + '/api/projects/land', data=json.dumps({'site': site_id, 'design': did, 'source': 'dxf', 'points': [[0, 0], [9e6, 0], [9e6, 9e6], [0, 9e6]]}), headers={'content-type': 'application/json'})
    check('D25 an outline that is far too small or far too large is refused, with the likely cause', 'smaller than 50 square metres' in bad.text() and 'Check the units of the drawing' in huge.text(), bad.text()[:100] + huge.text()[:100])

    # ---- keeping the equipment list
    ravi.goto(P + '?tab=design&gear=1'); li = ravi.locator('.ps-act', has_text='Jinko Solar'); li.locator('summary', has_text='Change').click(); li.locator('[name=wp]').fill('625'); li.locator('[name=verified]').check(); li.locator('button:has-text("Save entry")').click(); said(ravi, 'saved.')
    li = ravi.locator('.ps-act', has_text='Jinko Solar')
    check('D26 a team member corrects an entry from the datasheet and ticks it as checked', '625 Wp' in li.inner_text() and li.locator('.chip.good', has_text='Checked against datasheet').count() == 1 and ravi.locator('summary', has_text='Remove').count() == 0)
    a.goto(P + '?tab=design&gear=1'); li = a.locator('.ps-act', has_text='Jinko Solar'); li.locator('summary', has_text='Remove').click(); li.locator('button:has-text("Remove entry")').click()
    check('D27 an entry a design uses cannot be removed', said(a, 'A design uses this entry.'))
    a.locator('summary', has_text='Add a module').click(); f = a.locator('form', has_text='Add to the list').first
    for k, v in {'make': 'Test Make', 'model': 'Test 700', 'wp': '700', 'gamma': '-0.26', 'length': '2.38', 'width': '1.3', 'bifi': '8'}.items(): f.locator(f'[name={k}]').fill(v)
    f.locator('button:has-text("Add to the list")').click(); ok = said(a, 'Test Make Test 700 saved.')
    li = a.locator('.ps-act', has_text='Test Make'); li.locator('summary', has_text='Remove').click(); li.locator('button:has-text("Remove entry")').click()
    check('D28 an admin adds a make and removes one nobody uses', ok and said(a, 'Entry removed') and a.locator('.ps-act', has_text='Test Make').count() == 0)
    cl.goto(P + '?tab=design&gear=1'); settle(cl)
    check('D29 the client\'s person can read the equipment list but not change it', cl.locator('.ps-act').count() >= 12 and cl.locator('summary', has_text='Change').count() == 0 and cl.locator('summary', has_text='Add a').count() == 0)
    a.goto(durl); a.locator('summary', has_text='Remove design').click(); a.locator('button:has-text("Remove design")').click(); ok = said(a, 'Design removed.')
    check('D30 a design is removed only after a confirmation', ok and 'Jhansi 130 MW AC' not in a.inner_text('.ps-main') and 'Warehouse roof' in a.inner_text('.ps-main'))
    check('D31 no page raised a script error', not errs, errs)
    b.close()
print(f'\n{total - fails} of {total} passed' if not fails else f'\n{fails} FAILED of {total}')
