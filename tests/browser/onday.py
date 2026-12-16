# On the day: a guessed place is confirmed by the phone's own time zone, so the "?" goes; the place still shows.
import asyncio, os, datetime
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
def ev(start):
  s=start.strftime('%Y-%m-%dT%H:%M:00+10:00');e=(start+datetime.timedelta(hours=1)).strftime('%Y-%m-%dT%H:%M:00+10:00')
  return {'items':[{'id':'m','iCalUID':'m','status':'confirmed','summary':'Meet Phil','creator':{'self':True},'organizer':{'self':True},'start':{'dateTime':s,'timeZone':'Australia/Brisbane'},'end':{'dateTime':e,'timeZone':'Australia/Brisbane'}}]}
async def run(p,tz,start):
  b=await p.chromium.launch(executable_path=CHROME)
  ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id=tz,service_workers='block')
  await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'x','write':True}))
  await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev(start)))
  await ctx.route('**cloudflareinsights**',lambda r:r.abort())
  pg=await ctx.new_page();await pg.add_init_script(f"sessionStorage.setItem('pc-focus','{start.strftime('%Y-%m-%d')}');localStorage.setItem('pc-tips-done','1')")
  await pg.goto(BASE);await pg.wait_for_timeout(2500)
  r=await pg.eval_on_selector_all('.row:has-text("Meet Phil")',"n=>n.map(x=>[x.textContent,!!x.querySelector('.guess-mark')])")
  await b.close();return r
async def main():
  bne=datetime.timezone(datetime.timedelta(hours=10))
  soon=(datetime.datetime.now(bne)+datetime.timedelta(hours=3)).replace(minute=0,second=0,microsecond=0)
  later=soon+datetime.timedelta(days=5)
  async with async_playwright() as p:
    here=await run(p,'Australia/Brisbane',soon); away=await run(p,'America/Santiago',soon); far=await run(p,'Australia/Brisbane',later)
  print(' phone in Brisbane, today:',here);print(' phone in Santiago, today:',away);print(' phone in Brisbane, in 5 days:',far)
  ok=here and not here[0][1] and 'Brisbane' in here[0][0] and away and away[0][1] and far and far[0][1]
  print('PASS' if ok else 'FAIL')
asyncio.run(main())
