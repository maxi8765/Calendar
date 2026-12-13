# First-open tips: shown once, four steps when not connected, replayable from Help.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},has_touch=True,is_mobile=True,service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(status=401,json={'error':'not_connected','why':'no_cookie'}))
    await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(BASE);await pg.wait_for_timeout(2000)
    texts=[]
    for i in range(6):
      if not await pg.query_selector('.tips'):break
      texts.append(await pg.text_content('.tip-box p'))
      if i==0:await pg.screenshot(path='/tmp/tip1.png')
      await pg.click('.tip-next');await pg.wait_for_timeout(200)
    for t in texts:print(' ',t)
    await pg.reload();await pg.wait_for_timeout(2000)
    again=await pg.query_selector('.tips')
    await pg.click('#helpOpen');await pg.wait_for_timeout(200);await pg.click('#tipsAgain');await pg.wait_for_timeout(300)
    replay=await pg.query_selector('.tips')
    print('PASS' if len(texts)==4 and not again and replay else 'FAIL',errs)
    await b.close()
asyncio.run(main())
