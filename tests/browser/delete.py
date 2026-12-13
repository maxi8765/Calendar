# Delete is instant: the event goes at once, no question asked. Offline, it's sent once Google is back.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'m','iCalUID':'m','status':'confirmed','summary':'Old meeting','hangoutLink':'https://meet.google.com/abc-defg-hij',
 'conferenceData':{'conferenceSolution':{'name':'Google Meet'},'entryPoints':[{'entryPointType':'video','uri':'https://meet.google.com/abc-defg-hij'},{'entryPointType':'phone','uri':'tel:+61-2-9051-6789','label':'+61 2 9051 6789','pin':'123456789'},{'entryPointType':'more','uri':'https://tel.meet/abc-defg-hij?pin=123'}]},
 'start':{'dateTime':'2026-12-12T15:00:00-06:00'},'end':{'dateTime':'2026-12-12T15:30:00-06:00'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    dels=[];online={'v':False}
    def g(r):
      if r.request.method=='DELETE':
        if not online['v']: return r.abort()
        dels.append(r.request.url);return r.fulfill(status=204,body='')
      return r.fulfill(json=cal if 'calendarList' in r.request.url else ev)
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];dialogs=[];pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('dialog',lambda d:(dialogs.append(d.message),d.dismiss()))
    await pg.add_init_script("sessionStorage.setItem('pc-focus','2026-12-12')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    await pg.click('#viewToggle');await pg.wait_for_timeout(300)
    await pg.click('.row:has-text("Old meeting")');await pg.wait_for_timeout(300)
    await pg.click('#detailActions button:has-text("Delete")');await pg.wait_for_timeout(200)
    gone=await pg.locator('.row:has-text("Old meeting")').count()==0
    await pg.reload();await pg.wait_for_timeout(2500)
    still_gone=await pg.locator('.row:has-text("Old meeting")').count()==0
    online['v']=True
    await pg.evaluate("dispatchEvent(new Event('online'))");await pg.wait_for_timeout(3000)
    pending=await pg.evaluate("JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>localStorage.getItem(k).includes('pendingDeletes')))||'{}').pendingDeletes")
    print(' gone at once:',gone,' after reload while offline:',still_gone,' sent later:',len(dels),' left pending:',pending,' dialogs:',dialogs)
    ok=gone and still_gone and len(dels)==1 and not pending and not dialogs
    print('PASS' if ok else 'FAIL',errs);await b.close()
asyncio.run(main())
