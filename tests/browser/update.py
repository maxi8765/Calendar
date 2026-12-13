# A new version is picked up without closing the app; with a form open it waits until the form closes.
import asyncio, os, re, shutil
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
async def main():
  shutil.copy('sw.js','/tmp/sw.bak')
  try:
    async with async_playwright() as p:
      b=await p.chromium.launch(executable_path=CHROME)
      ctx=await b.new_context(viewport={'width':390,'height':844})
      await ctx.route('**/auth/token',lambda r:r.fulfill(status=401,json={}))
      await ctx.route('**cloudflareinsights**',lambda r:r.abort())
      pg=await ctx.new_page()
      await pg.goto(BASE);await pg.wait_for_function('navigator.serviceWorker.controller');await pg.wait_for_timeout(500)
      await pg.reload();await pg.wait_for_timeout(1500);await pg.evaluate("window.mark=1")
      await pg.evaluate("document.querySelector('dialog').showModal()")
      s=open('sw.js').read();open('sw.js','w').write(re.sub(r'shell-v(\d+)',lambda m:'shell-v'+str(int(m.group(1))+1000),s))
      await pg.evaluate("navigator.serviceWorker.getRegistration().then(r=>r.update())");await pg.wait_for_timeout(6000);print(" caches:",await pg.evaluate("caches.keys()"))
      waited=await pg.evaluate("window.mark===1")
      await pg.evaluate("document.querySelector('dialog').close()");await pg.wait_for_timeout(2500)
      reloaded=await pg.evaluate("window.mark===undefined")
      print(' waited while form open:',waited,' reloaded after:',reloaded)
      print('PASS' if waited and reloaded else 'FAIL');await b.close()
  finally: shutil.copy('/tmp/sw.bak','sw.js')
asyncio.run(main())
