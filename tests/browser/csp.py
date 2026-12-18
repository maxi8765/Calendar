# Security headers: the pages work under the worker's content security policy, with nothing blocked.
import asyncio, os, re, json
from playwright.async_api import async_playwright
ROOT=os.environ.get('ROOT','http://localhost:8766')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
src=open('worker.js').read()
csp='; '.join(re.findall(r'^\s+"([^"]+)",?$',src[src.index("'Content-Security-Policy': ["):src.index("].join('; ')")],re.M))
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[{'id':'c','iCalUID':'c','status':'confirmed','summary':'Call with Ramesh','creator':{'self':True},'organizer':{'self':True},'attendees':[{'email':'r@x'},{'self':True}],
  'conferenceData':{'entryPoints':[{'entryPointType':'video','uri':'javascript:alert(1)'},{'entryPointType':'phone','uri':'tel:+61-2-9051-6789','label':'+61 2 9051 6789'}]},
  'start':{'dateTime':'2026-12-18T11:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-18T11:30:00+10:00','timeZone':'Australia/Brisbane'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Australia/Brisbane',service_workers='block')
    async def page_route(r):
      if r.request.resource_type=='document':
        res=await r.fetch();h=dict(res.headers);h['content-security-policy']=csp
        return await r.fulfill(response=res,headers=h)
      return await r.continue_()
    await ctx.route(ROOT+'/**',page_route)
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'x','write':True}))
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev))
    await ctx.route('**cloudflareinsights**',lambda r:r.fulfill(body='',content_type='application/javascript'))
    blocked=[];errs=[]
    pg=await ctx.new_page()
    pg.on('console',lambda m:blocked.append(m.text) if 'Content Security Policy' in m.text or 'Refused' in m.text else None)
    pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(ROOT+'/');await pg.wait_for_timeout(1000)
    home=await pg.locator('#install').count()
    await pg.goto(ROOT+'/whitepaper.html');await pg.wait_for_timeout(500)
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-18');localStorage.setItem('pc-tips-done','1')")
    await pg.goto(ROOT+'/app/');await pg.wait_for_timeout(2500)
    await pg.click('.row:has-text("Call with Ramesh")');await pg.wait_for_timeout(400)
    links=await pg.eval_on_selector_all('#detailJoin a',"n=>n.map(x=>x.getAttribute('href'))")
    await pg.keyboard.press('Escape');await pg.click('#searchOpen');await pg.fill('#searchBox','ramesh');await pg.wait_for_timeout(800)
    hits=await pg.locator('.search-hit').count()
    print(' policy:',csp[:80],'…');print(' blocked:',blocked);print(' errors:',errs);print(' join links:',links,' search hits:',hits)
    ok=not blocked and not errs and home and hits and 'javascript:alert(1)' not in links and any(l.startswith('tel:') for l in links)
    print('PASS' if ok else 'FAIL');await b.close()
asyncio.run(main())
