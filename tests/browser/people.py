# A meeting's details list everyone invited, with their reply.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[{'id':'m','iCalUID':'m','status':'confirmed','summary':'Meet at Northgate (proposed)','conferenceData':{},
 'organizer':{'self':True,'email':'maxwell.ian@gmail.com'},
 'attendees':[{'email':'philip@onetime.sport','responseStatus':'needsAction'},{'email':'maxwell.ian@gmail.com','self':True,'organizer':True,'responseStatus':'accepted'}],
 'start':{'dateTime':'2026-12-13T10:30:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-13T12:00:00+10:00','timeZone':'Australia/Brisbane'}}]}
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
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-13')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    await pg.click('#viewToggle');await pg.wait_for_timeout(300)
    await pg.click('.row:has-text("Northgate")');await pg.wait_for_timeout(300)
    ppl=await pg.eval_on_selector_all('#detailPeople li',"n=>n.map(x=>x.textContent)")
    t=await pg.text_content('#detailTime');print(' ',t);[print(' ',x) for x in ppl]
    ok=ppl==['maxwell.ian@gmail.com (you) · organiser · going','philip@onetime.sport · no reply'] and '10:30' in t
    print('PASS' if ok else 'FAIL',errs);await pg.screenshot(path='/tmp/people.png');await b.close()
asyncio.run(main())
