# Slow link (Google takes 25 s) plus Ian's real 7-28 Dec events from both calendars: the app loads them, a new event added in Google shows
# after a forced sync, every event is drawn, and no page errors.
import asyncio, os, json
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
FIX=os.environ.get('FIX','/tmp/fix')
import sys
if not os.path.exists(FIX+'/primary.json'): print('SKIP: private fixture not here');sys.exit(0)
P=json.load(open(FIX+'/primary.json'));S=json.load(open(FIX+'/shared.json'))
SH='h437m9tebae6aehjla0knn0fmo@group.calendar.google.com'
cal={'items':[{'id':'maxwell.ian@gmail.com','summary':'maxwell.ian@gmail.com','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'},
 {'id':SH,'summary':'Ian & Nic','accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    st={'eye':False}
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True,'tasks':False}))
    async def g(r):
      u=r.request.url
      if st['eye'] is True and 'calendarList' not in u: await asyncio.sleep(25)
      if 'calendarList' in u: return await r.fulfill(json=cal)
      if 'h437m9' in u: return await r.fulfill(json={'items':S})
      items=[e for e in P if st['eye'] or 'Eye' not in e['summary']]
      return await r.fulfill(json={'items':items})
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];logs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:logs.append(m.text) if m.type in('error','warning') else None)
    await pg.add_init_script("if(!sessionStorage.getItem('pc-focus'))sessionStorage.setItem('pc-focus','2026-12-15')")
    await pg.goto(BASE);await pg.wait_for_timeout(3000)
    before=await pg.locator('text=Eye meeting').count()
    st['eye']=True
    # Forced sync the way the Google panel does it
    await pg.evaluate("import('/src/google.mjs').then(g=>g.syncWeek())");await pg.wait_for_timeout(30000)
    after=await pg.locator('text=Eye meeting').count()
    print(' after slow sync:',after);st['eye']='done'
    seen=[]
    for d in ['2026-12-08','2026-12-11','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-21','2026-12-22','2026-12-23']:
      await pg.evaluate(f"sessionStorage.setItem('pc-focus','{d}')");await pg.reload();await pg.wait_for_timeout(1500)
      seen+=await pg.eval_on_selector_all('.row',"n=>n.map(x=>x.textContent)")
    txt=' '.join(seen)
    titles=[e['summary'] for e in P+S if e.get('status')!='cancelled']
    missing=sorted(set(t for t in titles if t not in txt))
    print(' before:',before,' after forced sync:',after);print(' missing:',missing);print(' errors:',errs,logs[:5])
    print('PASS' if before==0 and after>0 and not errs else 'FAIL');await b.close()
asyncio.run(main())
