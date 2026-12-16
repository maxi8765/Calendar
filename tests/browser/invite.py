# An invitation from someone else: organiser's zone shown as a guess, no Edit, no dragging.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[{'id':'m','iCalUID':'m','status':'confirmed','summary':'Meet at Northgate (proposed)','location':'Room 4','conferenceData':{},
 'organizer':{'email':'philip@onetime.sport','displayName':'Phil Almond'},'creator':{'email':'philip@onetime.sport'},
 'attendees':[{'email':'philip@onetime.sport','displayName':'Phil Almond','organizer':True,'responseStatus':'accepted'},{'email':'maxwell.ian@gmail.com','self':True,'responseStatus':'needsAction'}],
 'start':{'dateTime':'2026-12-13T10:30:00+11:00','timeZone':'Australia/Sydney'},'end':{'dateTime':'2026-12-13T12:00:00+11:00','timeZone':'Australia/Sydney'}}]}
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
    t=await pg.text_content('#detailTime');acts=await pg.text_content('#detailActions');print(' ',t);print(' ',acts)
    ok='10:30' in t and 'Phil Almond, who sent the invitation' in t and 'Only Phil Almond can change' in acts and 'Edit' not in acts
    print('PASS' if ok else 'FAIL',errs);await pg.screenshot(path='/tmp/invite.png');await b.close()
asyncio.run(main())
