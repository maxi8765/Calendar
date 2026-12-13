import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'d','iCalUID':'d','status':'confirmed','summary':'Dinner','location':'Quito, Ecuador','start':{'dateTime':'2026-12-12T19:00:00-05:00'},'end':{'dateTime':'2026-12-12T21:00:00-05:00'}}]}
mode={'down':False};hits={'n':0}
async def g(r):
  if mode['down']: return await r.abort('internetdisconnected')
  hits['n']+=1;await r.fulfill(json=cal if 'calendarList' in r.request.url else ev)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True,'tasks':False}))
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    mode['down']=True;await pg.click('#next');await pg.wait_for_timeout(1500)
    print('banner while failing:',repr(await pg.text_content('#banner')))
    n=hits['n'];mode['down']=False;await pg.wait_for_timeout(17000)
    print('retried and succeeded:',hits['n']>n,repr(await pg.text_content('#banner')))
    print(errs);await b.close()
asyncio.run(main())
