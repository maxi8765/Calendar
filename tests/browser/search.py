# Search: the header button opens it, saved events match at once, Google adds older ones, and a tap
# jumps to the event's day and opens its details.
import asyncio, os
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
week={'items':[{'id':'n','iCalUID':'n','status':'confirmed','summary':'Meet at Northgate (proposed)','creator':{'self':True},'organizer':{'self':True},'attendees':[{'email':'philip@onetime.sport'},{'self':True,'email':'me@x'}],'start':{'dateTime':'2026-12-21T09:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-21T10:30:00+10:00','timeZone':'Australia/Brisbane'}},
 {'id':'o','iCalUID':'o','status':'confirmed','summary':'Dentist','start':{'dateTime':'2026-12-22T09:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-22T09:30:00+10:00','timeZone':'Australia/Brisbane'}}]}
old={'items':[{'id':'q','iCalUID':'q','status':'confirmed','summary':'Board meeting with Phil','location':'Northgate','start':{'dateTime':'2025-03-03T09:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2025-03-03T10:00:00+10:00','timeZone':'Australia/Brisbane'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='America/Santiago',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'x','write':True}))
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else (old if 'q=' in r.request.url else week)))
    await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-16');localStorage.setItem('pc-tips-done','1')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    box=await pg.locator('#searchOpen').bounding_box();hdr=await pg.locator('header').bounding_box()
    await pg.click('#searchOpen');await pg.fill('#searchBox','northgate');await pg.wait_for_timeout(200)
    quick=await pg.eval_on_selector_all('.search-hit',"n=>n.map(x=>x.innerText.replace(/\\n/g,' | '))")
    await pg.wait_for_timeout(1500)
    full=await pg.eval_on_selector_all('#searchResults > *',"n=>n.map(x=>x.innerText.replace(/\\n/g,' | '))")
    await pg.fill('#searchBox','philip');await pg.wait_for_timeout(1500)
    byperson=await pg.eval_on_selector_all('.search-hit .search-title',"n=>n.map(x=>x.textContent)")
    await pg.fill('#searchBox','northgate');await pg.wait_for_timeout(1500)
    await pg.screenshot(path='/tmp/search.png')
    await pg.click('.search-hit:has-text("Meet at Northgate")');await pg.wait_for_timeout(500)
    opened=await pg.locator('#detail[open]').count();rng=await pg.text_content('#range')
    print(' button in header row:',box and hdr and box['y']<hdr['y']+hdr['height'])
    print(' instant:',quick);print(' with Google:',full);print(' by person:',byperson);print(' opened:',opened,rng)
    ok=quick and 'Meet at Northgate' in quick[0] and any('Board meeting' in x for x in full) and 'PAST' in full and 'Meet at Northgate (proposed)' in byperson and opened and '21' in rng
    print('PASS' if ok and not errs else 'FAIL',errs);await b.close()
asyncio.run(main())
