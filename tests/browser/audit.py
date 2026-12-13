import asyncio,sys,json
from playwright.async_api import async_playwright
import os
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'nic','summary':'Ian & Nic','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Sydney'},{'id':'me','summary':'maxwell.ian@gmail.com','accessRole':'owner','selected':True},{'id':'hol','summary':'Holidays in Australia','accessRole':'reader','selected':True}]}
ev={'items':[
 {'id':'k','iCalUID':'k','status':'confirmed','summary':'Ronnie has kids','start':{'date':'2026-12-11'},'end':{'date':'2026-12-14'}},
 {'id':'s','iCalUID':'s','status':'confirmed','summary':'Stay: Angermeyer Waterfront Inn','start':{'date':'2026-12-10'},'end':{'date':'2026-12-13'}},
 {'id':'f','iCalUID':'f','status':'confirmed','summary':'Flight AV1638: Baltra to Guayaquil','location':'GPS','start':{'dateTime':'2026-12-12T09:00:00-06:00','timeZone':'Pacific/Galapagos'},'end':{'dateTime':'2026-12-12T12:30:00-05:00','timeZone':'America/Guayaquil'}},
 {'id':'m','iCalUID':'m','status':'confirmed','summary':'Video call with a very long title about the Setonix investor deck review','hangoutLink':'https://meet.google.com/x','start':{'dateTime':'2026-12-12T15:00:00-06:00'},'end':{'dateTime':'2026-12-12T16:00:00-06:00'}},
 {'id':'d','iCalUID':'d','status':'confirmed','summary':'Dinner','location':'Puerto Ayora, Galápagos, Ecuador','description':'Booking https://example.com/very/long/link/that/might/overflow/the/dialog/width/abcdefghijklmnop','start':{'dateTime':'2026-12-12T19:00:00-06:00'},'end':{'dateTime':'2026-12-12T21:00:00-06:00'}}]}
JS='''()=>{const out=[];const root=document.querySelector('dialog[open]')||document.body;
const els=[...root.querySelectorAll('button,a,input,select,textarea,label,h2,p,#syncState,summary,li>span,.row,.event')].filter(e=>{const r=e.getBoundingClientRect();const s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility!=='hidden'&&s.display!=='none'&&!e.closest('[hidden]')});
const W=innerWidth;
for(const e of els){const r=e.getBoundingClientRect();if(r.right>W+1||r.left<-1)out.push('offscreen: '+(e.id||e.className||e.tagName)+' '+(e.textContent||'').trim().slice(0,30)+' '+Math.round(r.left)+'-'+Math.round(r.right));
 if(e.scrollWidth>e.clientWidth+2&&['P','A','BUTTON','LABEL','H2'].includes(e.tagName)&&getComputedStyle(e).overflowX!=='visible')out.push('clipped: '+(e.textContent||'').trim().slice(0,30))}
for(let i=0;i<els.length;i++)for(let j=i+1;j<els.length;j++){const a=els[i],b=els[j];if(a.contains(b)||b.contains(a))continue;
 if(a.matches('.row,.event')&&b.matches('.row,.event'))continue;
 const p=a.getBoundingClientRect(),q=b.getBoundingClientRect();const ox=Math.min(p.right,q.right)-Math.max(p.left,q.left),oy=Math.min(p.bottom,q.bottom)-Math.max(p.top,q.top);
 if(ox>2&&oy>2)out.push('overlap: ['+(a.id||a.tagName)+' '+(a.textContent||a.value||'').trim().slice(0,25)+'] x ['+(b.id||b.tagName)+' '+(b.textContent||b.value||'').trim().slice(0,25)+'] '+Math.round(oy)+'px');
 else if(ox>2&&oy>-4&&oy<=2&&(a.matches('button,#syncState,p')&&b.matches('button,#syncState,p')))out.push('touching: ['+(a.id||a.tagName)+' '+(a.textContent||'').trim().slice(0,25)+'] / ['+(b.id||b.tagName)+' '+(b.textContent||'').trim().slice(0,25)+'] gap '+Math.round(-oy))}
return out}'''
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    for name,vp in [('phone',{'width':390,'height':844}),('wide',{'width':1280,'height':800})]:
      ctx=await b.new_context(viewport=vp,timezone_id='Pacific/Galapagos',service_workers='block',device_scale_factor=1)
      await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'maxwell.ian@gmail.com','write':True}))
      await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else ev))
      await ctx.route('**cloudflareinsights**',lambda r:r.abort())
      pg=await ctx.new_page();await pg.goto(BASE);await pg.wait_for_timeout(2500)
      async def shot(tag):
        await pg.screenshot(path=f'/tmp/{name}-{tag}.png')
        probs=await pg.evaluate(JS);print(name,tag,len(probs));[print('   ',x) for x in probs[:15]]
      await shot('week')
      if name=='phone':
        await pg.click('#viewToggle');await pg.wait_for_timeout(300);await shot('day')
      await pg.evaluate("document.querySelector('#sync')?.showModal?.()||0");
      await pg.evaluate("for(const d of document.querySelectorAll('dialog[open]'))d.close()")
      for btn,tag in [('#newEvent, #add, [aria-label=\"New event\"]','new'),]:
        pass
      # open each dialog through app UI where possible
      for tag,code in [('sync',"document.querySelector('#syncOpen,#google,[aria-label*=Google]')?.click()"),('help',"[...document.querySelectorAll('a,button')].find(x=>x.textContent.trim()==='Help')?.click()"),('trip',"document.querySelector('#tripOpen').click()"),('new',"(document.querySelector('#newEvent:not([hidden])')||document.querySelector('#add,.fab,[aria-label=\"Add event\"],[aria-label=\"New event\"]'))?.click()"),('detail',"[...document.querySelectorAll('.row,.event')].find(x=>/Dinner/.test(x.getAttribute('aria-label')||''))?.click()")]:
        await pg.evaluate("for(const d of document.querySelectorAll('dialog[open]'))d.close()")
        if tag=='trip':await pg.evaluate("document.querySelector('#sync').showModal()")
        await pg.evaluate(code);await pg.wait_for_timeout(500)
        if tag=='trip':
          await pg.evaluate("document.querySelector('#sync').open&&document.querySelector('#sync').close()")
        op=await pg.evaluate("[...document.querySelectorAll('dialog[open]')].map(d=>d.id).join(',')")
        print(name,tag,'open:',op);await shot(tag)
      await ctx.close()
    await b.close()
asyncio.run(main())
