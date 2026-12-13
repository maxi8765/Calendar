# A Google Meet call shows its join link and dial-in in the details popup.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'m','iCalUID':'m','status':'confirmed','summary':'Investor call','hangoutLink':'https://meet.google.com/abc-defg-hij',
 'conferenceData':{'conferenceSolution':{'name':'Google Meet'},'entryPoints':[{'entryPointType':'video','uri':'https://meet.google.com/abc-defg-hij'},{'entryPointType':'phone','uri':'tel:+61-2-9051-6789','label':'+61 2 9051 6789','pin':'123456789'},{'entryPointType':'more','uri':'https://tel.meet/abc-defg-hij?pin=123'}]},
 'start':{'dateTime':'2026-12-12T15:00:00-06:00'},'end':{'dateTime':'2026-12-12T15:30:00-06:00'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    asked=[]
    def g(r):
      if 'calendarList' not in r.request.url: asked.append(r.request.url)
      return r.fulfill(json=cal if 'calendarList' in r.request.url else ev)
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-12')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    await pg.click('#viewToggle');await pg.wait_for_timeout(300)
    await pg.click('.row:has-text("Investor call")');await pg.wait_for_timeout(300)
    links=await pg.eval_on_selector_all('#detailJoin a',"n=>n.map(x=>x.textContent+' -> '+x.getAttribute('href'))")
    for l in links:print(' ',l)
    import urllib.parse
    fields=urllib.parse.unquote(asked[0]) if asked else ''
    print(' asks for uri/pin/organizer:', all(k in fields for k in ['uri','pin','organizer(self)']))
    ok='organizer(self)' in fields and any('meet.google.com/abc-defg-hij' in l for l in links) and any('tel:+61290516789,,123456789#' in l for l in links)
    print('PASS' if ok else 'FAIL',errs);await pg.screenshot(path='/tmp/join.png');await b.close()
asyncio.run(main())
