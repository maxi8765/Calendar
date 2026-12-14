# Start with no signal: the app shows saved events, then picks up a new Google event on its own once the signal returns.
import asyncio, os
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
def ev(extra):
  return {'items':[{'id':'a','iCalUID':'a','status':'confirmed','summary':'Old event','start':{'dateTime':'2026-12-15T08:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-15T08:30:00+10:00','timeZone':'Australia/Brisbane'}}]+extra}
NEW=[{'id':'b','iCalUID':'b','status':'confirmed','summary':'Eye meeting','start':{'dateTime':'2026-12-15T09:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-15T10:00:00+10:00','timeZone':'Australia/Brisbane'}}]
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    st={'up':True,'new':False}
    async def tok(r):
      if not st['up']: return await r.abort()
      await r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True})
    await ctx.route('**/auth/token',tok)
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev(NEW if st['new'] else [])))
    await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-15')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    st['up']=False;st['new']=True
    await pg.reload();await pg.wait_for_timeout(2500)
    first=await pg.locator('text=Eye meeting').count()
    st['up']=True
    await pg.clock.install() if False else None
    await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))");await pg.wait_for_timeout(4000)
    after=await pg.locator('text=Eye meeting').count()
    print(' while offline:',first,' after signal returns:',after)
    print('PASS' if first==0 and after>0 and not errs else 'FAIL',errs);await b.close()
asyncio.run(main())
