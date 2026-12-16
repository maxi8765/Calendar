import asyncio,json
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'}]}
ev={'items':[{'id':'d','iCalUID':'d','status':'confirmed','summary':'Dinner','location':'Quito, Ecuador','start':{'dateTime':'2026-12-12T19:00:00-05:00'},'end':{'dateTime':'2026-12-12T21:00:00-05:00'}}]}
tasks={'t0':{'id':'t0','title':'Onetime website','due':'2026-10-23T00:00:00.000Z','status':'needsAction'},'t3':{'id':'t3','title':'Undated thing','status':'needsAction'},'t1':{'id':'t1','title':'Book hotel in Lima','due':'2026-12-12T00:00:00.000Z','status':'needsAction','notes':'Near Miraflores','webViewLink':'https://tasks.google.com/task/t1'},
       't2':{'id':'t2','title':'Pay invoice','due':'2026-12-10T00:00:00.000Z','status':'completed','completed':'2026-12-10T05:00:00Z'}}
patches=[]
import copy
TASKS0=copy.deepcopy(tasks)
async def g(r):
  u=r.request.url
  if '/tasks/v1/users/@me/lists' in u or '/tasks/v1/users/%40me/lists' in u: return await r.fulfill(json={'items':[{'id':'L1','title':'My Tasks'}]})
  if '/tasks/v1/lists/' in u:
    if r.request.method=='PATCH':
      b=json.loads(r.request.post_data);patches.append(b);tid=u.split('/')[-1];tasks[tid].update(b);return await r.fulfill(json=tasks[tid])
    import urllib.parse
    q=urllib.parse.parse_qs(urllib.parse.urlparse(u).query);items=list(tasks.values())
    if q.get('showCompleted')==['false']:items=[t for t in items if t['status']!='completed']
    if 'dueMin' in q:items=[t for t in items if t.get('due') and q['dueMin'][0][:10]<=t['due'][:10]<q['dueMax'][0][:10]]
    return await r.fulfill(json={'items':items})
  await r.fulfill(json=cal if 'calendarList' in u else ev)
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    for vp in [{'width':390,'height':844},{'width':1280,'height':800}]:
      tasks.clear();tasks.update(copy.deepcopy(TASKS0))
      ctx=await b.new_context(viewport=vp,timezone_id='Pacific/Galapagos',service_workers='block')
      await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True,'tasks':True}))
      await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
      pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)));await pg.add_init_script("localStorage.setItem('pc-tips-done','1')")
      await pg.goto(BASE);await pg.wait_for_timeout(2500)
      print(vp['width'],await pg.eval_on_selector_all('.row.task',"n=>n.map(x=>x.textContent+' ['+x.className+']')"))
      await pg.click('.row.task:has-text("Onetime")');await pg.wait_for_timeout(300)
      print(' detail:',await pg.text_content('#detailTitle'),'|',await pg.text_content('#detailTime'),'|',await pg.text_content('#detailActions'))
      await pg.screenshot(path=f'/tmp/task-{vp["width"]}.png')
      await pg.click('#detailActions button');await pg.wait_for_timeout(500)
      print(' after:',await pg.eval_on_selector_all('.row.task',"n=>n.map(x=>x.textContent+' ['+x.className+']')"),patches[-1:])
      tasks['t1'].update({'status':'needsAction'});tasks['t1'].pop('completed',None)
      print(' errs',errs);await ctx.close()
    await b.close()
asyncio.run(main())
