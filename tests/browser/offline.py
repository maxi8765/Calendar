import asyncio,sys
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
def evs(url):
  import re,urllib.parse,datetime
  u=urllib.parse.unquote(url);a=datetime.date.fromisoformat(re.search(r'timeMin=([0-9-]+)',u).group(1));z=datetime.date.fromisoformat(re.search(r'timeMax=([0-9-]+)',u).group(1))
  out=[];d=a+datetime.timedelta(days=(2-a.weekday())%7)
  while d<z:
    s=d.isoformat();out.append({'id':'e'+s,'iCalUID':'e'+s,'status':'confirmed','summary':'Wed '+s,'location':'Quito, Ecuador','start':{'dateTime':s+'T10:00:00-05:00'},'end':{'dateTime':s+'T11:00:00-05:00'}});d+=datetime.timedelta(days=7)
  return {'items':out}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id='Pacific/Galapagos',service_workers='allow')
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    calls=[]
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    async def g(r):
      calls.append(r.request.url); await r.fulfill(json=cal if 'calendarList' in r.request.url else evs(r.request.url))
    await ctx.route('https://www.googleapis.com/**',g)
    await pg.goto(BASE);await pg.wait_for_timeout(int(sys.argv[1]) if len(sys.argv)>1 else 4000)
    print('google calls',len(calls))
    print('weeks saved',await pg.evaluate("Object.keys(JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>localStorage.getItem(k).includes('cache')))).cache).sort().join(' ')"))
    await ctx.unroute('**/auth/token');await ctx.unroute('https://www.googleapis.com/**');await ctx.set_offline(True)
    await pg.reload();await pg.wait_for_timeout(1500)
    print('offline:',await pg.text_content('#range'),await pg.eval_on_selector_all('.event,.row',"n=>n.map(x=>x.getAttribute('aria-label')).filter(Boolean)"))
    print('banner:',await pg.text_content('#banner'))
    for i in range(20): await pg.click('#next');await pg.wait_for_timeout(100)
    print('+20 weeks:',await pg.text_content('#range'),await pg.eval_on_selector_all('.event,.row',"n=>n.map(x=>x.getAttribute('aria-label')).filter(Boolean)"))
    for i in range(12): await pg.click('#next');await pg.wait_for_timeout(50)
    print('+32 weeks:',await pg.text_content('#range'),await pg.eval_on_selector_all('.event,.row',"n=>n.map(x=>x.getAttribute('aria-label')).filter(Boolean)"),await pg.text_content('#banner'))
    print(errs);await b.close()
asyncio.run(main())
