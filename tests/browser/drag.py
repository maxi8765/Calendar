import asyncio,sys,json
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'d','iCalUID':'d','status':'confirmed','summary':'Dinner','location':'Quito, Ecuador','start':{'dateTime':'2026-12-12T19:00:00-05:00'},'end':{'dateTime':'2026-12-12T20:00:00-05:00'}}]}
patches=[]
async def g(r):
  if r.request.method=='PATCH':patches.append(json.loads(r.request.post_data));return await r.fulfill(json={**ev['items'][0],**patches[-1]})
  await r.fulfill(json=cal if 'calendarList' in r.request.url else ev)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':1280,'height':800},timezone_id='Pacific/Galapagos',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-12');localStorage.setItem('pc-tips-done','1')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    r0=await pg.text_content('#range')
    await pg.keyboard.press('j');await pg.wait_for_timeout(300);r1=await pg.text_content('#range')
    await pg.keyboard.press('k');await pg.keyboard.press('d');await pg.wait_for_timeout(300);r2=await pg.text_content('#range')
    await pg.keyboard.press('w');await pg.wait_for_timeout(300)
    box=await pg.locator('.row:has-text("Dinner")').bounding_box()
    await pg.mouse.move(box['x']+box['width']/2,box['y']+5);await pg.mouse.down();await pg.mouse.move(box['x']+box['width']/2,box['y']+60,steps=8);await pg.mouse.up();await pg.wait_for_timeout(800)
    print(r0,'|',r1,'|',r2,'| patch sent:',bool(patches),'| rows:',await pg.eval_on_selector_all('.time-column .row',"n=>n.map(x=>x.getAttribute('aria-label'))"))
    await pg.keyboard.press('?');await pg.wait_for_timeout(200);print('help open:',await pg.evaluate("document.querySelector('#help').open"))
    print(errs);await b.close()
asyncio.run(main())
