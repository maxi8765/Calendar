# Sign out here: ends only this browser's sign-in, wipes the calendar saved in this browser, says so.
import asyncio, os
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[{'id':'a','iCalUID':'a','status':'confirmed','summary':'Private meeting','start':{'dateTime':'2026-12-18T11:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-18T12:00:00+10:00','timeZone':'Australia/Brisbane'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Australia/Brisbane',service_workers='block')
    st={'in':True};calls=[]
    async def tok(r):
      if st['in']: return await r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True})
      return await r.fulfill(status=401,json={'error':'not_connected','why':'no_cookie'})
    async def so(r):
      calls.append(r.request.url);st['in']=False;await r.fulfill(json={'ok':True})
    await ctx.route('**/auth/token',tok);await ctx.route('**/auth/signout',so)
    await ctx.route('**/auth/logout',lambda r:(calls.append(r.request.url),r.fulfill(json={'ok':True}))[1])
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev))
    await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-18');localStorage.setItem('pc-tips-done','1')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    before=await pg.locator('text=Private meeting').count()
    await pg.click('#syncOpen');await pg.wait_for_timeout(300)
    await pg.click('#signOut');await pg.wait_for_timeout(2500)
    after=await pg.locator('.row:has-text("Private meeting")').count()
    saved=await pg.evaluate("localStorage.getItem('flat-calendar.v1')||''")
    msg=await pg.text_content('#syncState')
    print(' before:',before,' after:',after,' calls:',calls,' saved has meeting:','Private meeting' in saved);print(' message:',msg)
    ok=before and not after and calls and all('/auth/signout' in c for c in calls) and 'Private meeting' not in saved and 'Signed out of this device' in msg
    print('PASS' if ok and not errs else 'FAIL',errs);await b.close()
asyncio.run(main())
