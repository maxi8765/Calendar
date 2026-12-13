# Forced miss: an event with a broken clock still appears, in the all-day row. Based on Ian's real 16-22 Dec events: every Google event is drawn somewhere. Calls entered on Brisbane time that fall on the day before where you'll be still show, on the right day.
import asyncio
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
ev={'items':[
 {'id':'f1','iCalUID':'f1','status':'confirmed','summary':'Flight LA1418: San Cristóbal to Guayaquil','location':'San Cristóbal Airport (SCY), Galápagos','creator':{'email':'maxwell.ian@gmail.com'},'organizer':{'email':'h437@group.calendar.google.com','self':True},'start':{'dateTime':'2026-12-16T04:38:00+10:00','timeZone':'Pacific/Galapagos'},'end':{'dateTime':'2026-12-16T06:23:00+10:00','timeZone':'Pacific/Galapagos'}},
 {'id':'f2','iCalUID':'f2','status':'confirmed','summary':'Flight LA1418: Guayaquil to Quito','location':'José Joaquín de Olmedo International Airport (GYE)','hangoutLink':'https://meet.google.com/xvc-ojnx-sos','creator':{'email':'maxwell.ian@gmail.com'},'organizer':{'email':'h437@group.calendar.google.com','self':True},'start':{'dateTime':'2026-12-16T07:05:00+10:00','timeZone':'America/Guayaquil'},'end':{'dateTime':'2026-12-16T07:55:00+10:00','timeZone':'America/Guayaquil'}},
 {'id':'f3','iCalUID':'f3','status':'confirmed','summary':'Flight LA625: Quito to Santiago','location':'Mariscal Sucre Quito International Airport (UIO)','hangoutLink':'https://meet.google.com/wbh-fkbi-hir','creator':{'email':'maxwell.ian@gmail.com'},'organizer':{'email':'h437@group.calendar.google.com','self':True},'start':{'dateTime':'2026-12-16T14:50:00+10:00','timeZone':'America/Guayaquil'},'end':{'dateTime':'2026-12-16T19:50:00+10:00','timeZone':'America/Guayaquil'}},
 {'id':'f4','iCalUID':'f4','status':'confirmed','summary':'Flight QF28: Santiago to Sydney','location':'SANTIAGO SCL, CHILE to SYDNEY, AUSTRALIA','creator':{'email':'maxwell.ian@gmail.com'},'organizer':{'email':'h437@group.calendar.google.com','self':True},'start':{'dateTime':'2026-12-17T02:00:00+10:00','timeZone':'America/Santiago'},'end':{'dateTime':'2026-12-17T16:10:00+10:00','timeZone':'America/Santiago'}},
 {'id':'f5','iCalUID':'f5','status':'confirmed','summary':'Flight QF550: Sydney to Brisbane','location':'SYDNEY, AUSTRALIA to BRISBANE, AUSTRALIA','creator':{'email':'maxwell.ian@gmail.com'},'organizer':{'email':'h437@group.calendar.google.com','self':True},'start':{'dateTime':'2026-12-17T17:45:00+10:00','timeZone':'Australia/Sydney'},'end':{'dateTime':'2026-12-17T19:20:00+10:00','timeZone':'Australia/Sydney'}},
 {'id':'r','iCalUID':'r','status':'confirmed','summary':'Proposed catch-up call','hangoutLink':'https://meet.google.com/nii-rrxh-srk','creator':{'self':True},'organizer':{'self':True},'start':{'dateTime':'2026-12-18T11:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-18T11:30:00+10:00','timeZone':'Australia/Brisbane'}},
 {'id':'mb','iCalUID':'mb','status':'confirmed','summary':"margie's birthday",'transparency':'transparent','start':{'date':'2026-12-21'},'end':{'date':'2026-12-22'}},
 {'id':'n','iCalUID':'n','status':'confirmed','summary':'Meet at Northgate (proposed)','creator':{'self':True},'organizer':{'self':True},'conferenceData':{},'start':{'dateTime':'2026-12-21T11:30:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-21T13:00:00+10:00','timeZone':'Australia/Brisbane'}},
 {'id':'m1','iCalUID':'m1','status':'confirmed','summary':'Phone call with Mike','visibility':'private','organizer':{'self':True},'creator':{'self':True},'conferenceData':{},
  'start':{'dateTime':'2026-12-22T11:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-22T11:30:00+10:00','timeZone':'Australia/Brisbane'}},
 {'id':'m2','iCalUID':'m2','status':'confirmed','summary':'Hold: Proposed call with Mike','visibility':'private','organizer':{'self':True},'creator':{'self':True},'conferenceData':{},
  'start':{'dateTime':'2026-12-22T14:00:00+10:00','timeZone':'Australia/Brisbane'},'end':{'dateTime':'2026-12-22T14:30:00+10:00','timeZone':'Australia/Brisbane'}}]}
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':844},timezone_id=os.environ.get('TZ_DEV','Pacific/Galapagos'),service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'ian@x','write':True}))
    asked=[]
    def g(r):
      if 'calendarList' not in r.request.url: asked.append(r.request.url)
      return r.fulfill(json=cal if 'calendarList' in r.request.url else ev)
    await ctx.route('https://www.googleapis.com/**',g);await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page();errs=[];pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.add_init_script("if(!sessionStorage.getItem('pc-focus'))sessionStorage.setItem('pc-focus','2026-12-21')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    await pg.click('#viewToggle');await pg.wait_for_timeout(300)
    await pg.evaluate("sessionStorage.setItem('pc-focus','2026-12-22')");await pg.reload();await pg.wait_for_timeout(2000)
    print(await pg.evaluate('''async()=>{const s=await import('/src/store.mjs');const R=await import('/src/render.mjs');
      s.state.cache['2026-12-21'].events.push({id:'bad',title:'Broken clock event',source:'Google',start:Date.parse('2026-12-22T01:00:00Z'),end:Date.parse('2026-12-22T02:00:00Z'),z:'Not/AZone'});
      const odd={id:'odd',title:'Undrawable event',source:'Google',start:Date.parse('2026-12-22T03:00:00Z'),end:Date.parse('2026-12-22T04:00:00Z'),offsetMinutes:0};
      Object.defineProperty(odd,'boom',{enumerable:true,get(){throw Error('cannot draw')}});s.state.cache['2026-12-21'].events.push(odd);
      try{R.render();return 'ok'}catch(x){return x.stack}}'''))
    await pg.wait_for_timeout(500)
    rows=await pg.eval_on_selector_all('.row',"n=>n.map(x=>x.textContent)");print(' ',rows)
    ok=any('Broken clock event' in r for r in rows) and any('Undrawable event' in r for r in rows) and any('Phone call with Mike' in r for r in rows)
    print('PASS' if ok else 'FAIL',errs);await pg.screenshot(path='/tmp/people.png');await b.close()
asyncio.run(main())
