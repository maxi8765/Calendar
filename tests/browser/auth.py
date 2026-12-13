import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'a','iCalUID':'a','status':'confirmed','summary':'Lunch','location':'Quito, Ecuador','start':{'dateTime':'2026-12-14T12:00:00-05:00'},'end':{'dateTime':'2026-12-14T13:00:00-05:00'}}]}
mode={'v':'ok'}
async def tok(r):
  m=mode['v']
  if m=='ok': await r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True})
  elif m=='502': await r.fulfill(status=502,json={'error':'google_unavailable'})
  else: await r.fulfill(status=401,json={'error':'not_connected','why':m})
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(BASE);await pg.evaluate('localStorage.clear()');await pg.reload();await pg.wait_for_timeout(800)
    print('new user banner:',repr(await pg.text_content('#banner')),'events:',await pg.eval_on_selector_all('.row',"n=>n.length"))
    await ctx.route('**/auth/token',tok)
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev))
    await pg.reload();await pg.wait_for_timeout(2500)
    print('connected:',await pg.eval_on_selector_all('.row',"n=>n.map(x=>x.getAttribute('aria-label'))"))
    mode['v']='502';await pg.reload();await pg.wait_for_timeout(1000)
    print('502 banner:',await pg.text_content('#banner'),await pg.eval_on_selector_all('.row',"n=>n.length"))
    mode['v']='ok';await pg.wait_for_timeout(16000)
    print('after retry banner:',repr(await pg.text_content('#banner')))
    mode['v']='no_cookie';await pg.reload();await pg.wait_for_timeout(1000)
    print('no_cookie banner:',await pg.text_content('#banner'))
    print(errs);await b.close()
asyncio.run(main())
