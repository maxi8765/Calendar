# A call on a travel day goes on the clock of where you are when it starts.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[
 {'id':'h','iCalUID':'h','status':'confirmed','summary':'Breakfast','location':'Quito, Ecuador','start':{'dateTime':'2026-12-10T07:00:00-05:00'},'end':{'dateTime':'2026-12-10T07:30:00-05:00'}},
 {'id':'f','iCalUID':'f','status':'confirmed','summary':'Flight AV1638: Quito to Baltra','location':'UIO','start':{'dateTime':'2026-12-10T09:00:00-05:00','timeZone':'America/Guayaquil'},'end':{'dateTime':'2026-12-10T11:00:00-06:00','timeZone':'Pacific/Galapagos'}},
 {'id':'c1','iCalUID':'c1','status':'confirmed','summary':'Call before flight','hangoutLink':'https://meet.google.com/a','start':{'dateTime':'2026-12-10T13:00:00Z'},'end':{'dateTime':'2026-12-10T13:30:00Z'}},
 {'id':'s','iCalUID':'s','status':'confirmed','summary':'Stay at Angermeyer Waterfront Inn','location':'Puerto Ayora, Galápagos, Ecuador','start':{'date':'2026-12-10'},'end':{'date':'2026-12-14'}},
 {'id':'c3','iCalUID':'c3','status':'confirmed','summary':'Call two days later','hangoutLink':'https://meet.google.com/c','start':{'dateTime':'2026-12-12T15:00:00Z'},'end':{'dateTime':'2026-12-12T15:30:00Z'}},
 {'id':'c2','iCalUID':'c2','status':'confirmed','summary':'Call after landing','hangoutLink':'https://meet.google.com/b','start':{'dateTime':'2026-12-10T19:00:00Z'},'end':{'dateTime':'2026-12-10T19:30:00Z'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Australia/Brisbane',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev));await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-10');sessionStorage.setItem('x','1')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    rows=await pg.eval_on_selector_all('.time-column .row',"n=>n.map(x=>x.getAttribute('aria-label'))")
    calls=[r for r in rows if 'Call' in r];print(calls)
    await pg.click('#viewToggle');await pg.wait_for_timeout(300)
    for i in range(2):await pg.click('#next');await pg.wait_for_timeout(200)
    await pg.click('.row:has-text("Call two days later")');await pg.wait_for_timeout(300)
    note=await pg.text_content('#detailTime');print(' detail:',note)
    blk=await pg.eval_on_selector_all('.time-column .row',"n=>n.map(x=>x.textContent)");print(' block:',blk)
    print('PASS' if 'staying at Angermeyer' in note and any('08:00–08:30 Quito time · Call before' in r for r in calls) and any('13:00–13:30 Baltra time · Call after' in r for r in calls) and any('09:00–09:30 Galapagos time · Call two days later' in r for r in calls) else 'FAIL', errs)
    await b.close()
asyncio.run(main())
