# Diary audit: every kind of entry, printed day by day as the app shows it, to compare with a paper diary.
import asyncio, os, json
from playwright.async_api import async_playwright
BASE=os.environ.get('BASE','http://localhost:8766/app/')
CHROME=os.environ.get('CHROME','/usr/bin/google-chrome')
cal={'items':[{'id':'p','summary':'Ian','primary':True,'accessRole':'owner','selected':True,'timeZone':'Australia/Brisbane'}]}
me={'self':True}
def ev(i,summary,start,end,tz=None,etz=None,**k):
  e={'id':i,'iCalUID':i,'status':'confirmed','summary':summary,'creator':me,'organizer':me}
  if 'T' in start: e['start']={'dateTime':start,'timeZone':tz};e['end']={'dateTime':end,'timeZone':etz or tz}
  else: e['start']={'date':start};e['end']={'date':end}
  e.update(k);return e
items=[
 ev('stay','Stay: Casa Opuntia','2026-12-12','2026-12-15',location='San Cristobal, Galapagos, Ecuador',description='Check-in 15:00. 15 Dec: check out by 10:30 am.'),
 ev('din','Dinner at Casa Opuntia','2026-12-13T19:00:00+10:00','2026-12-13T21:00:00+10:00','Australia/Brisbane',location='Casa Opuntia'),
 ev('walk','Snorkel trip','2026-12-14T08:00:00+10:00','2026-12-14T12:00:00+10:00','Australia/Brisbane'),
 ev('f1','Flight LA1418: San Cristóbal to Guayaquil','2026-12-16T04:38:00+10:00','2026-12-16T06:23:00+10:00','Pacific/Galapagos',location='San Cristóbal Airport (SCY), Galápagos'),
 ev('f3','Flight LA625: Quito to Santiago','2026-12-16T14:50:00+10:00','2026-12-16T19:50:00+10:00','America/Guayaquil',location='Mariscal Sucre Quito International Airport (UIO)',hangoutLink='https://meet.google.com/x'),
 ev('f4','Flight QF28: Santiago to Sydney','2026-12-17T02:00:00+10:00','2026-12-17T16:10:00+10:00','America/Santiago',location='SANTIAGO SCL, CHILE to SYDNEY, AUSTRALIA'),
 ev('f5','Flight QF550: Sydney to Brisbane','2026-12-17T17:45:00+10:00','2026-12-17T19:20:00+10:00','Australia/Sydney',location='SYDNEY, AUSTRALIA to BRISBANE, AUSTRALIA'),
 ev('call','Call with Ramesh','2026-12-14T11:00:00+10:00','2026-12-14T11:30:00+10:00','Australia/Brisbane',hangoutLink='https://meet.google.com/y',attendees=[{'email':'r@x'},{'self':True,'organizer':True,'email':'i@x'}]),
 ev('nw','Meet at Northgate (proposed)','2026-12-21T09:00:00+10:00','2026-12-21T10:30:00+10:00','Australia/Brisbane'),
 ev('gym','Gym','2026-12-19T07:00:00+10:00','2026-12-19T08:00:00+10:00','Australia/Brisbane'),
 ev('night','Overnight bus','2026-12-19T22:00:00+10:00','2026-12-20T06:00:00+10:00','Australia/Brisbane',location='Brisbane'),
 ev('dent','Dentist','2026-12-22T10:00:00-03:00','2026-12-22T11:00:00-03:00','America/Santiago',location='Brisbane'),
 ev('coffee','Coffee with Nic','2026-12-20T10:00:00-03:00','2026-12-20T11:00:00-03:00','America/Santiago'),
 ev('bday',"Margie's birthday",'2026-12-21','2026-12-22'),
 ev('rem','Pay rego','2026-12-18T09:00:00+10:00','2026-12-18T09:00:00+10:00','Australia/Brisbane'),
 ev('dec','Board call','2026-12-18T15:00:00+10:00','2026-12-18T16:00:00+10:00','Australia/Brisbane',location='Brisbane',attendees=[{'self':True,'responseStatus':'declined'}],organizer={'email':'x@y'}),
 ev('inv','Workshop (invite)','2026-12-18T10:00:00+11:00','2026-12-18T12:00:00+11:00','Australia/Sydney',location='Room 4',organizer={'email':'phil@onetime.sport','displayName':'Phil'},creator={'email':'phil@onetime.sport'}),
]
days=['2026-12-13','2026-12-14','2026-12-15','2026-12-16','2026-12-17','2026-12-18','2026-12-19','2026-12-20','2026-12-21','2026-12-22']
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(executable_path=CHROME)
    ctx=await b.new_context(viewport={'width':390,'height':900},timezone_id=os.environ.get('PHONE','America/Santiago'),service_workers='block')
    await ctx.route('**/auth/token',lambda r:r.fulfill(json={'access_token':'AT','expires_in':3000,'email':'x','write':True}))
    await ctx.route('https://www.googleapis.com/**',lambda r:r.fulfill(json=cal if 'calendarList' in r.request.url else {'items':items}))
    await ctx.route('**cloudflareinsights**',lambda r:r.abort())
    pg=await ctx.new_page()
    await pg.add_init_script("if(!sessionStorage.getItem('pc-focus'))sessionStorage.setItem('pc-focus','2026-12-13');localStorage.setItem('pc-tips-done','1');localStorage.setItem('pc-view','day')")
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    if await pg.locator('#viewToggle[data-view="week"]').count()==0 and 'Dec' in (await pg.text_content('#range')) and '–' in (await pg.text_content('#range')):
      await pg.click('#viewToggle');await pg.wait_for_timeout(400)
    out={}
    for d in days:
      await pg.evaluate(f"sessionStorage.setItem('pc-focus','{d}')");await pg.reload();await pg.wait_for_timeout(1200)
      rng=await pg.text_content('#range')
      if '–' in rng: await pg.click('#viewToggle');await pg.wait_for_timeout(400);rng=await pg.text_content('#range')
      clocks=await pg.eval_on_selector_all('.zone-label,.day-zones,.dayZone',"n=>n.map(x=>x.textContent)")
      rows=await pg.eval_on_selector_all('.row',"n=>n.map(x=>x.innerText.replace(/\\n/g,' | '))")
      print(rng);[print('   ',r) for r in rows];out[d]=rows
    await b.close()
    j=lambda d:' '.join(out[d])
    checks={'snorkel 08:00 on 14th':'Snorkel trip | 08:00' in j('2026-12-14'),'dinner 19:00 on 13th':'Dinner at Casa Opuntia | 19:00' in j('2026-12-13'),
      'call keeps agreed moment':'Call with Ramesh | 19:00' in j('2026-12-13'),'no check-in on check-out day':'Check-in' not in j('2026-12-15'),
      'no ? inside hotel stay':'?' not in j('2026-12-13')+j('2026-12-14'),'Northgate 09:00 on 21st':'Meet at Northgate (proposed) | 09:00' in j('2026-12-21'),
      'typed overseas, place Brisbane: 10:00 Brisbane':'Dentist | 10:00' in j('2026-12-22'),
      'typed overseas, no place, calendar puts you home: 10:00 Brisbane':'Coffee with Nic | 10:00–11:00 Brisbane' in j('2026-12-20'),
      'flight split at local midnights':'QF28' in j('2026-12-16') and 'QF28' in j('2026-12-17')}
    print(checks);print('PASS' if all(checks.values()) else 'FAIL')
asyncio.run(main())
