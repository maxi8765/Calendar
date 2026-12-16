import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[
 {'id':'h','iCalUID':'h','status':'confirmed','summary':'Breakfast','location':'Quito, Ecuador','start':{'dateTime':'2026-12-10T07:00:00-05:00'},'end':{'dateTime':'2026-12-10T08:00:00-05:00'}},
 {'id':'f','iCalUID':'f','status':'confirmed','summary':'Flight AV1638: Quito to Baltra','location':'UIO','start':{'dateTime':'2026-12-10T09:00:00-05:00','timeZone':'America/Guayaquil'},'end':{'dateTime':'2026-12-10T11:00:00-06:00','timeZone':'Pacific/Galapagos'}},
 {'id':'g','iCalUID':'g','status':'confirmed','summary':'Dive briefing','location':'Red Mangrove dock','creator':{'self':True},'organizer':{'self':True},'start':{'dateTime':'2026-12-11T09:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-11T10:00:00+10:00','timeZone':'Australia/Brisbane'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    for vp in [{'width':390,'height':844},{'width':1280,'height':800}]:
      ctx=await b.new_context(viewport=vp,timezone_id='Pacific/Galapagos',service_workers='block')
      await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
      await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev));await ctx.route('**cloudflareinsights**',lambda r:r.abort())
      pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
      await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-10')")
      await pg.goto(BASE);await pg.wait_for_timeout(2500)
      print(vp['width'],await pg.eval_on_selector_all('.dayhead',"n=>n.map(x=>x.textContent)"))
      print(' guess:',await pg.eval_on_selector_all('.row:has(.guess-mark)',"n=>n.map(x=>x.getAttribute('aria-label'))"))
      await pg.screenshot(path=f'/tmp/zones-{vp["width"]}.png')
      if vp['width']==390:
        # A personal entry at a place the app can't read keeps the time written, on the clock of where you'll be.
        await pg.click('.row:has-text("Dive briefing")');await pg.wait_for_timeout(300);t=await pg.text_content('#detailTime');print(' detail:',t)
        print('PASS' if '09:00' in t and 'Brisbane' not in t.split('\n')[0] else 'FAIL')
      print(' errs',errs);await ctx.close()
    await b.close()
asyncio.run(main())
