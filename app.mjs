import {add,week,parts,validZone,min,hm,at,view,googleEvent,googlePayload,googlePatch,movedTimes,saveGoogleEvent,calendarError} from './core.mjs';
const $=s=>document.querySelector(s), key='flat-calendar.v1';
const el=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!=null)e.textContent=value;return e};
const button=(label,cb,cls)=>{const b=el('button',cls,label);b.type='button';b.onclick=cb;return b};
const cities={'Brisbane':'Australia/Brisbane','Melbourne':'Australia/Melbourne','Sydney':'Australia/Sydney','Lima':'America/Lima','Cusco':'America/Lima','Santiago':'America/Santiago','Quito':'America/Guayaquil','Guayaquil':'America/Guayaquil','Galápagos':'Pacific/Galapagos','Auckland':'Pacific/Auckland','Singapore':'Asia/Singapore','Tokyo':'Asia/Tokyo','Hong Kong':'Asia/Hong_Kong','Dubai':'Asia/Dubai','London':'Europe/London','Paris':'Europe/Paris','New York':'America/New_York','Los Angeles':'America/Los_Angeles','Chicago':'America/Chicago'};
Object.keys(cities).forEach(x=>{const o=el('option');o.value=x;$('#zones').append(o)});
for(const x of Intl.supportedValuesOf?.('timeZone')||[]){const o=el('option');o.value=x;$('#zones').append(o)}
const place=s=>{s=s.trim();const k=Object.keys(cities).find(k=>k.toLowerCase()===s.toLowerCase());if(k)return {name:k,z:cities[k]};if(s&&validZone(s))return {name:s.split('/').pop().replaceAll('_',' '),z:s};throw Error('Choose a city or enter a time zone such as Europe/Berlin.')};
let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
const base={demo:true,events:[],clientId:'',cache:{},calendars:[],selected:[],writePreferred:false,writeTarget:"",pendingWrite:null};
const state={...base,...saved};
// Google OAuth client IDs identify a browser app; they are not client secrets.
state.clientId ||= '688501810382-rfjlp3nu1tgpqflo2usequiblsfoojj0.apps.googleusercontent.com';
const now=()=>parts(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone).date;
let focus=now(), monday=week(focus), miniMonth=focus.slice(0,7), token='', expires=0, writeGranted=false, writing=false, pendingWrite=state.pendingWrite, syncing=false, syncEpoch=0, gis, installPrompt, syncMessage='';
const density=$('#density');
density.value=state.density==='standard'?'standard':'compact';
document.documentElement.dataset.density=density.value;
density.onchange=()=>{
 const list=$('#days'),hour=list.querySelector('.hour');
 const scrollHours=list.scrollTop/hour.offsetHeight;
 document.documentElement.dataset.density=density.value;
 list.scrollTop=scrollHours*hour.offsetHeight;
 state.density=density.value;persist();
};
const dates=()=>$('#calendarView').value==='day'?[focus]:Array.from({length:7},(_,i)=>add(monday,i));
const persist=()=>{try{localStorage.setItem(key,JSON.stringify(state));return true}catch{syncMessage='Device storage is full or disabled; new changes won’t survive a reload.';return false}};
const example=()=>{const start=week(now()),wed=add(start,2),thu=add(start,3);
return {events:[
 {id:'ex1',date:add(start,0),a:570,b:630,title:'Team planning',source:'Demo'},
 {id:'ex2',date:wed,a:600,b:660,title:'Client meeting',source:'Demo'},
 {id:'ex3',date:wed,a:780,b:840,title:'Project call',source:'Demo'},
 {id:'ex4',date:thu,a:540,b:600,title:'Coffee with partner',source:'Demo'}
]}};
const dateFmt=new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',timeZone:'UTC'});
const dayFmt=new Intl.DateTimeFormat('en-AU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const format=(d,f=dateFmt)=>f.format(new Date(d+'T12:00Z'));
const span=(a,b)=>hm(a)+'–'+hm(b);
const deviceZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const nowMinutes=()=>min(parts(Date.now(),deviceZone()).time);
const monthFmt=new Intl.DateTimeFormat('en-AU',{month:'long',year:'numeric',timeZone:'UTC'});
function iconButton(src,label,cb){const b=button('',cb,'mini-nav');b.setAttribute('aria-label',label);const i=el('img','control-icon');i.src=src;i.alt='';b.append(i);return b}
function renderMini(shown){
 const box=$('#mini'),first=miniMonth+'-01';box.replaceChildren();
 const head=el('div','mini-head');
 head.append(el('span','mini-title',monthFmt.format(new Date(first+'T12:00Z'))),
  iconButton('./assets/calendar/icons/chevron-back.svg','Previous month',()=>{miniMonth=add(first,-1).slice(0,7);renderMini(shown)}),
  iconButton('./assets/calendar/icons/chevron-forward.svg','Next month',()=>{miniMonth=add(first,31).slice(0,7);renderMini(shown)}));
 const grid=el('div','mini-grid');
 for(const x of ['M','T','W','T','F','S','S'])grid.append(el('span','mini-wd',x));
 const start=week(first);
 for(let i=0;i<42;i++){const d=add(start,i);
  const b=button(String(Number(d.slice(-2))),()=>setFocus(d),'mini-day'+(d.slice(0,7)!==miniMonth?' out':'')+(shown.includes(d)?' sel':''));
  b.setAttribute('aria-label',format(d,dayFmt));if(d===now())b.setAttribute('aria-current','date');grid.append(b)}
 box.append(head,grid);
}
setInterval(()=>{const l=document.querySelector('.now-line');if(l)l.style.top=(100*nowMinutes()/1440)+'%'},60000);
const isAuth=()=>!!token&&Date.now()<expires;
const cache=()=>state.cache[monday];
const narrowMq=matchMedia('(max-width:700px)');narrowMq.addEventListener('change',()=>render());
function render(){
 const ds=dates(), list=$('#days'), banner=$('#banner'), cached=cache();
 const scrollTop=list.scrollTop, scrollLeft=list.scrollLeft;
 list.replaceChildren(); banner.replaceChildren(); $('#jump').value=focus;
 const dayView=ds.length===1;
 list.classList.toggle('single-day',dayView);
 for(const [id,label] of [['prev','Previous'],['next','Next']])$('#'+id).setAttribute('aria-label',label+(dayView?' day':' week'));
 const narrow=narrowMq.matches, sameMonth=!dayView&&ds[0].slice(0,7)===ds[6].slice(0,7);
 $('#range').textContent=narrow?(dayView?format(focus,dayFmt):(sameMonth?Number(ds[0].slice(8))+'–'+format(ds[6]):format(ds[0])+'–'+format(ds[6]))):dayView?format(focus,dayFmt)+' '+focus.slice(0,4):format(ds[0])+' – '+format(ds[6])+' '+ds[6].slice(0,4);
 if(state.demo){banner.append('Sample week. Your own calendar data isn’t shown yet.');banner.append(button('Start with a blank calendar',()=>{state.demo=false;persist();render()}))}
 else if(!cached){banner.append(syncing?'Loading Google events for this week…':'Only events saved here are shown. Google Calendar isn’t loaded for this week.');if(!syncing)banner.append(button('Google Calendar',openSync))}
 if(syncMessage&&syncMessage.startsWith('Device storage'))banner.append(' '+syncMessage);
 const rows=[...state.events,...(state.demo?example().events:[]),...(cached?.events||[])];
 const headings=el('div','week-head'), allDay=el('div','all-day'), grid=el('div','time-grid');
 headings.append(el('span','axis','Local time'));
 allDay.append(el('span','axis','All day'));
 const clock=el('div','clock axis');
 for(let hour=0;hour<24;hour++)clock.append(el('div','hour',hm(hour*60)));
 grid.append(clock);
 let hasAllDay=false;
 for(const d of ds){
  const head=el('div','dayhead'), band=el('div','all-cell'), column=el('div','time-column');
  const weekday=new Intl.DateTimeFormat('en-AU',{weekday:'short',timeZone:'UTC'});
  const dateButton=button(String(Number(d.slice(-2))),()=>{$('#calendarView').value='day';setFocus(d)},'date-number');
  dateButton.setAttribute('aria-label','Show '+format(d,dayFmt));
  if(d===now())dateButton.setAttribute('aria-current','date');
  head.append(el('span','weekday',format(d,weekday)),dateButton);
  headings.append(head);allDay.append(band);grid.append(column);
  if(d===now()){head.classList.add('today');const line=el('div','now-line');line.style.top=(100*nowMinutes()/1440)+'%';column.append(line)}
  let entries;
  try{entries=rows.map(e=>view(e,d,'UTC')).filter(Boolean).sort((a,b)=>a.a-b.a||b.b-a.b)}
  catch{column.append(el('p','sub','This date has no usable local clock.'));continue}
  column.dataset.date=d;
  let group=[], ends=[];
  function finishGroup(){
    for(const {block,lane} of group){
      block.style.left=(100*lane/ends.length)+'%';
      block.style.width=(100/ends.length)+'%';
    }
    group=[];ends=[];
  }
  for(const e of entries){
    const block=button('',()=>{if(suppressClick)return;detail(e,d)},'row '+(e.busy===false?'note':'event'));
    block.title=(e.all?'All day':span(e.a,e.b))+' · '+e.title;
    block.setAttribute('aria-label',block.title);
    if(e.all){hasAllDay=true;block.textContent=e.title;band.append(block);continue}
    if(ends.every(end=>end<=e.a))finishGroup();
    let lane=ends.findIndex(end=>end<=e.a);
    if(lane<0)lane=ends.length;
    ends[lane]=e.b;group.push({block,lane});
    block.style.top=(100*e.a/1440)+'%';
    block.style.height=(100*(e.b-e.a)/1440)+'%';
    block.append(el('b','',e.title),document.createTextNode(span(e.a,e.b)));
    block._entry=e;
    if(movable(e)){block.classList.add('movable');block.append(el('span','resize-handle'))}
    column.append(block);
  }
  finishGroup();
 }
 const pinned=el('div','pinned-days');pinned.append(headings);
 if(hasAllDay)pinned.append(allDay);
 list.append(pinned);
 list.append(grid);
 if(!list.dataset.initialised){list.scrollTop=8*clock.firstElementChild.offsetHeight;list.dataset.initialised='true'}else{list.scrollTop=scrollTop;list.scrollLeft=scrollLeft}
 renderMini(ds);showSync();fitHeader()
}
// On a phone the header must fit on one row. A larger phone font setting enlarges the text,
// so shrink the header text step by step until nothing is cut off.
function fitHeader(){
 const top=$('.top');top.style.setProperty('--hs','1');
 if(!narrowMq.matches)return;
 for(let s=1;top.scrollWidth>top.clientWidth+1&&s>0.55;){s=Math.round((s-0.05)*100)/100;top.style.setProperty('--hs',String(s))}
}
window.addEventListener('resize',()=>fitHeader());
function setFocus(d){if(!d)return;focus=d;miniMonth=d.slice(0,7);const w=week(d),changed=w!==monday;monday=w;render();if(changed&&isAuth())syncWeek()}
const err=(form,msg)=>{form.querySelector('[data-error]').textContent=msg};
document.querySelectorAll('dialog .close').forEach(x=>x.onclick=()=>x.closest('dialog').close());
const periodLength=()=>$('#calendarView').value==='day'?1:7;
$('#calendarView').onchange=render;
$('#prev').onclick=()=>setFocus(add(focus,-periodLength()));$('#next').onclick=()=>setFocus(add(focus,periodLength()));$('#today').onclick=()=>setFocus(now());$('#jump').onchange=e=>setFocus(e.target.value);
const ef=$('#eventForm'), f=ef.elements;let editId;
const canWrite=()=>isAuth()&&writeGranted;
const writable=()=>state.calendars.filter(c=>c.canWrite);
function eventButtons(){
 const enabled=canWrite()&&writable().length>0;
 const target=$('#saveTarget'), value=pendingWrite?.calendar||target.value||state.writeTarget;
 target.replaceChildren();
 for(const c of writable()){const o=el('option','',c.name);o.value=c.id;target.append(o)}
 if(writable().some(c=>c.id===value))target.value=value;
 else if(writable().find(c=>c.primary))target.value=writable().find(c=>c.primary).id;
 $('#saveTargetLabel').hidden=!enabled;
 $('#saveEvent').textContent=enabled?'Save to Google':canWrite()?'Choose a writable calendar':'Enable Google saves';
 $('#localSave').hidden=false;
 $('#toGoogle').hidden=enabled;
 if(editGoogle){$('#saveTargetLabel').hidden=true;$('#localSave').hidden=true;$('#toGoogle').hidden=true;$('#saveEvent').textContent=canWrite()?'Save changes':'Enable Google saves'}
 for(const x of [$('#saveEvent'),$('#localSave'),$('#toGoogle'),target])x.disabled=writing;
}
let editGoogle=null;
function openEvent(d,a='09:00',b='10:00',ev){editGoogle=ev?.source==='Google'?ev:null;const pending=!ev&&canWrite()?pendingWrite:null;if(pending){({d,a,b}=pending.fields)}if(b==='24:00')b='23:59';editId=ev?.id||pending?.localId;ef.reset();f.title.value=ev?.title||pending?.fields.title||'';f.date.value=d;f.start.value=a;f.end.value=b;f.eventPlace.value=ev?.place||ev?.z||(editGoogle?calZone(ev.calendar):'')||pending?.fields.place||pending?.fields.z||'';ef.querySelector('h2').textContent=ev?'Edit event':'Add an event';err(ef,pending?'An earlier Google save wasn’t confirmed. Save again to check it first.':'');eventButtons();$('#event').showModal()}
$('#eventOpen').onclick=()=>openEvent(focus);
function eventData(forGoogle=true){
 const title=f.title.value.trim(),d=f.date.value,a=f.start.value,b=f.end.value;
 if(!title)throw Error('Enter an event title.');
 if(b<=a)throw Error('End time must be after start time on the same day.');
 const location=f.eventPlace.value.trim();
 if(forGoogle&&!location)throw Error('Enter the city where this event happens before saving to Google.');
 const z=location?place(location).z:undefined;
 const data={title,d,a,b,place:location,z};
 if(forGoogle){data.start=at(d,a,z);data.end=at(d,b,z)}
 return data;
}
function saveLocal(){if(!ef.reportValidity()||writing)return;try{const {title,d,a,b,place,z}=eventData(false);
 const row={title,source:'Flat Calendar',id:editId||crypto.randomUUID(),date:d,a:min(a),b:min(b),place,z};
 state.events=state.events.filter(x=>x.id!==row.id);state.events.push(row);state.demo=false;persist();$('#event').close();setFocus(d);
}catch(x){err(ef,x.message)}}
$('#localSave').onclick=saveLocal;
ef.onsubmit=async e=>{
 e.preventDefault();
 if(writing)return;
 if(!canWrite()){
  if(!state.clientId){err(ef,'Configure Google Calendar in the Google Calendar panel first.');return}
  try{await loadGoogle();connectGoogle(true)}catch(x){err(ef,x.message)}
  return
 }
 if(editGoogle){
  let data;try{data=eventData()}catch(x){err(ef,x.message);return}
  writing=true;eventButtons();err(ef,'');
  try{await updateGoogle(editGoogle,data);$('#event').close();setFocus(data.d)}
  catch(x){err(ef,x.message)}
  finally{writing=false;eventButtons()}
  return
 }
 const cal=writable().find(x=>x.id===$('#saveTarget').value);
 if(!cal){err(ef,'This account has no writable calendar available. Reconnect Google with an account that can create events.');return}
 let data;try{data=eventData()}catch(x){err(ef,x.message);return}
 const signature=JSON.stringify([cal.id,data.title,data.start,data.end,data.z]);
 if(pendingWrite&&(pendingWrite.signature!==signature||pendingWrite.localId!==editId)){err(ef,'The earlier Google save is unconfirmed. Restore its title, time and calendar and retry before creating another event.');return}
 const retry=!!pendingWrite;
 pendingWrite??={signature,id:'flat'+crypto.randomUUID().replaceAll('-',''),account:state.calendars.find(c=>c.primary)?.id,calendar:cal.id,localId:editId,fields:data};
 if(pendingWrite.account!==state.calendars.find(c=>c.primary)?.id){err(ef,'Reconnect the same Google account to check the earlier save.');return}
 state.pendingWrite=pendingWrite;persist();const auth=token;writing=true;eventButtons();err(ef,'');
 try{
  const payload=googlePayload(data,pendingWrite.id);
  const result=await saveGoogleEvent({
   path:'calendars/'+encodeURIComponent(cal.id)+'/events',
   payload,retry,request:(path,opt)=>fetch('https://www.googleapis.com/calendar/v3/'+path,{...opt,cache:'no-store',referrerPolicy:'no-referrer',
   headers:{Authorization:'Bearer '+auth,...(opt.body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(15000)})
  });
  if(pendingWrite.localId)state.events=state.events.filter(row=>row.id!==pendingWrite.localId);
  pendingWrite=null;state.pendingWrite=null;state.writeTarget=cal.id;
  if(!state.selected.includes(cal.id))state.selected.push(cal.id);
  state.demo=false;
  const w=week(data.d), prev=state.cache[w];
  if(prev){const row=googleEvent(result,cal.id,cal.primary);if(row)prev.events=[...prev.events.filter(e=>e.id!==row.id),row];}
  persist();$('#event').close();setFocus(data.d);syncMessage='Saved to '+cal.name+'.';showSync();
  const message='Saved to '+cal.name+'.'; $('#savedStatus').textContent=message;setTimeout(()=>{if($('#savedStatus').textContent===message)$('#savedStatus').textContent=''},9000);syncWeek();
 }catch(x){err(ef,x.message==='Failed to fetch'||x.name==='TimeoutError'?'Google did not confirm the save. Retry without changing the event to check for a duplicate.':x.message)}
 finally{writing=false;eventButtons()}
};
$('#toGoogle').onclick=()=>{if(!ef.reportValidity())return;try{const e=eventData(),stamp=x=>new Date(x).toISOString().replace(/[-:]|\.\d{3}/g,'');
 const q=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:stamp(e.start)+'/'+stamp(e.end),ctz:e.z});
 window.open('https://calendar.google.com/calendar/render?'+q,'_blank','noopener,noreferrer');
}catch(e){err(ef,e.message)}};
function detail(e,d){$('#detailTitle').textContent=e.title;$('#detailTime').textContent=(e.all?'All day':span(e.a,e.b))+' · '+format(d,dayFmt)+(e.place||e.z?' · '+(e.place||e.z):'')+' · '+(e.source==='Flat Calendar'?'Paper Calendar':e.source);
 const a=$('#detailActions');a.replaceChildren(); if(e.source==='Flat Calendar'){
 a.append(button('Edit or save to Google',()=>{$('#detail').close();openEvent(d,hm(e.a),hm(e.b),e)}),button('Delete',()=>{if(!confirm('Delete this local event?'))return;state.events=state.events.filter(x=>x.id!==e.id);persist();$('#detail').close();render()}));
 }else if(e.source==='Google'){
  if(e.gid&&state.calendars.find(c=>c.id===e.calendar)?.canWrite){
   if(!e.all&&wholeDay(e))a.append(button('Edit',()=>{$('#detail').close();openEvent(d,hm(e.a),hm(e.b),e)}));
   a.append(button('Delete',async()=>{if(!confirm('Delete this event from Google Calendar?'))return;try{await deleteGoogle(e);$('#detail').close()}catch(x){$('#detailTime').textContent=x.message}}));
  }
 }
 if(e.source==='Google'&&e.url){try{const u=new URL(e.url);if(u.protocol==='https:'&&['calendar.google.com','www.google.com'].includes(u.hostname)){const l=el('a','','View in Google Calendar');l.href=u.href;l.target='_blank';l.rel='noopener noreferrer';a.append(l)}}catch{}}
 $('#detail').showModal()
}
const calZone=id=>state.calendars.find(c=>c.id===id)?.tz||'';
const wholeDay=e=>e.source!=='Google'||Math.round((e.end-e.start)/60000)===e.b-e.a;
const movable=e=>!e.all&&(e.source==='Flat Calendar'||(e.source==='Google'&&!!e.gid&&wholeDay(e)&&!!state.calendars.find(c=>c.id===e.calendar)?.canWrite));
function flash(message){const s=$('#savedStatus');s.textContent=message;setTimeout(()=>{if(s.textContent===message)s.textContent=''},9000)}
function gcall(path,opt={}){return fetch('https://www.googleapis.com/calendar/v3/'+path,{...opt,cache:'no-store',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+token,...(opt.body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(15000)})}
function cacheRows(fn){for(const k of Object.keys(state.cache))state.cache[k].events=fn(state.cache[k].events)}
async function updateGoogle(e,{title,start,end,z}){
 if(!canWrite())throw Error('Enable Google saves in the Google Calendar panel to change Google events.');
 const cal=state.calendars.find(c=>c.id===e.calendar);
 if(!cal?.canWrite)throw Error('You can’t change events in '+(cal?.name||'this calendar')+'.');
 const body=googlePatch({title,start,end,z});
 const before=JSON.stringify(state.cache);
 cacheRows(rows=>rows.map(r=>r.id===e.id?{...r,title,start,end,...(z?{z,offsetMinutes:undefined}:{})}:r));render();
 try{
  const r=await gcall('calendars/'+encodeURIComponent(cal.id)+'/events/'+encodeURIComponent(e.gid),{method:'PATCH',body:JSON.stringify(body)});
  if(r.status===401){token='';expires=0}
  if(!r.ok)throw await calendarError(r,'Update event',r.status===401?'Reconnect to Google and try again.':'');
  const row=googleEvent(await r.json(),cal.id,cal.primary);
  cacheRows(rows=>rows.filter(x=>x.id!==e.id));
  if(row&&state.cache[monday])state.cache[monday].events.push(row);
  persist();render();flash('Updated in '+cal.name+'.');syncWeek();
 }catch(x){state.cache=JSON.parse(before);render();throw x}
}
async function deleteGoogle(e){
 if(!canWrite())throw Error('Enable Google saves in the Google Calendar panel to delete Google events.');
 const cal=state.calendars.find(c=>c.id===e.calendar);
 const r=await gcall('calendars/'+encodeURIComponent(cal.id)+'/events/'+encodeURIComponent(e.gid),{method:'DELETE'});
 if(r.status===401){token='';expires=0}
 if(!r.ok&&r.status!==410)throw await calendarError(r,'Delete event',r.status===401?'Reconnect to Google and try again.':'');
 cacheRows(rows=>rows.filter(x=>x.id!==e.id));persist();render();flash('Deleted from '+cal.name+'.');
}
// Dragging: drag on empty space to create, drag an event to move it, drag its bottom edge to resize.
// With touch, hold still for a moment first so normal scrolling still works.
const SNAP=15;let drag=null,suppressClick=false;
const minAt=(col,y)=>{const r=col.getBoundingClientRect();return Math.max(0,Math.min(1440,Math.round((y-r.top)/r.height*1440/SNAP)*SNAP))};
const colAt=x=>[...document.querySelectorAll('.time-column')].find(c=>{const r=c.getBoundingClientRect();return x>=r.left&&x<r.right});
function place2(node,a,b){node.style.top=(100*a/1440)+'%';node.style.height=(100*(b-a)/1440)+'%'}
function startDrag(){
 drag.active=true;document.body.classList.add('dragging');
 if(drag.kind==='create'){drag.ghost=el('div','row event ghost');drag.col.append(drag.ghost);drag.a=drag.start;drag.b=drag.start+SNAP;place2(drag.ghost,drag.a,drag.b)}
 else{drag.block.classList.add('lifted');drag.block.style.left='0';drag.block.style.width='100%';drag.a=drag.e.a;drag.b=drag.e.b;drag.d1=drag.d}
}
$('#days').addEventListener('pointerdown',ev=>{
 if(ev.button!==0||drag)return;
 const col=ev.target.closest('.time-column');if(!col)return;
 const block=ev.target.closest('.row.movable');
 if(block)drag={kind:ev.target.classList.contains('resize-handle')?'resize':'move',block,e:block._entry,d:col.dataset.date,col,grab:minAt(col,ev.clientY)-block._entry.a};
 else if(ev.target===col){const m=Math.floor(minAt(col,ev.clientY-0.5*col.getBoundingClientRect().height/96)/SNAP)*SNAP;drag={kind:'create',col,d:col.dataset.date,start:Math.min(1440-SNAP,m)}}
 else return;
 Object.assign(drag,{x0:ev.clientX,y0:ev.clientY,touch:ev.pointerType!=='mouse',active:false});
 if(drag.touch)drag.timer=setTimeout(()=>{if(drag&&!drag.active)startDrag()},400);
});
window.addEventListener('pointermove',ev=>{
 if(!drag)return;
 const dist=Math.hypot(ev.clientX-drag.x0,ev.clientY-drag.y0);
 if(!drag.active){if(drag.touch){if(dist>8){clearTimeout(drag.timer);drag=null}return}if(dist<4)return;startDrag()}
 if(drag.kind==='create'){const m=minAt(drag.col,ev.clientY);drag.a=Math.min(drag.start,m);drag.b=Math.max(drag.start+SNAP,m);place2(drag.ghost,drag.a,drag.b)}
 else if(drag.kind==='resize'){drag.b=Math.max(drag.a+SNAP,minAt(drag.col,ev.clientY));place2(drag.block,drag.a,drag.b)}
 else{const col=colAt(ev.clientX)||drag.col;const dur=drag.e.b-drag.e.a;drag.a=Math.max(0,Math.min(1440-dur,minAt(col,ev.clientY)-drag.grab));drag.b=drag.a+dur;if(col!==drag.block.parentNode)col.append(drag.block);drag.d1=col.dataset.date;place2(drag.block,drag.a,drag.b)}
});
document.addEventListener('touchmove',ev=>{if(drag?.active)ev.preventDefault()},{passive:false});
async function endDrag(ev,cancelled){
 if(!drag)return;const g=drag;drag=null;clearTimeout(g.timer);document.body.classList.remove('dragging');
 if(!g.active){if(!cancelled&&g.kind==='create')openEvent(g.d,hm(g.start),hm(Math.min(1439,g.start+60)));return}
 suppressClick=true;setTimeout(()=>{suppressClick=false},0);
 if(cancelled){render();return}
 if(g.kind==='create'){g.ghost.remove();openEvent(g.d,hm(g.a),hm(Math.min(1439,g.b)));return}
 const d1=g.kind==='move'?g.d1:g.d;
 if(d1===g.d&&g.a===g.e.a&&g.b===g.e.b){render();return}
 if(g.e.source==='Flat Calendar'){const row=state.events.find(x=>x.id===g.e.id);if(row){row.date=d1;row.a=g.a;row.b=Math.min(g.b,1439)}persist();render();return}
 try{const t=movedTimes(g.e,g.d,g.e.a,g.e.b,d1,g.a,g.b);await updateGoogle(g.e,{title:g.e.title,start:t.start,end:t.end,z:g.e.z})}
 catch(x){render();flash(x.message)}
}
window.addEventListener('pointerup',ev=>endDrag(ev,false));
// Swipe left or right on the calendar to go to the next or previous day or week.
// Vertical moves still scroll; a hold-then-drag still moves events.
let swipe=null;
const swipeParts=()=>[...$('#days').children];
function swipeMove(x){for(const n of swipeParts())n.style.transform=x?'translateX('+x+'px)':''}
$('#days').addEventListener('touchstart',ev=>{
 if(ev.touches.length!==1){swipe=null;return}
 const t=ev.touches[0];swipe={x0:t.clientX,y0:t.clientY,t0:Date.now(),dx:0,mode:''};
},{passive:true});
$('#days').addEventListener('touchmove',ev=>{
 if(!swipe||drag?.active){swipe=null;swipeMove(0);return}
 const t=ev.touches[0],dx=t.clientX-swipe.x0,dy=t.clientY-swipe.y0;
 if(!swipe.mode){if(Math.abs(dx)<10&&Math.abs(dy)<10)return;swipe.mode=Math.abs(dx)>Math.abs(dy)?'x':'y'}
 if(swipe.mode!=='x')return;
 ev.preventDefault();swipe.dx=dx;swipeMove(dx*0.6);
},{passive:false});
$('#days').addEventListener('touchend',()=>{
 const g=swipe;swipe=null;if(!g||g.mode!=='x')return;
 const fast=Date.now()-g.t0<350&&Math.abs(g.dx)>40, far=Math.abs(g.dx)>$('#days').clientWidth*0.25;
 if(!(fast||far)){for(const n of swipeParts())n.style.transition='transform .15s';swipeMove(0);setTimeout(()=>swipeParts().forEach(n=>n.style.transition=''),160);return}
 const dir=g.dx<0?1:-1;
 for(const n of swipeParts()){n.style.transition='transform .12s ease-in';n.style.transform='translateX('+(-dir*$('#days').clientWidth)+'px)'}
 setTimeout(()=>setFocus(add(focus,dir*periodLength())),120);
});
$('#days').addEventListener('touchcancel',()=>{swipe=null;swipeMove(0)});
window.addEventListener('pointercancel',ev=>endDrag(ev,true));
window.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&drag)endDrag(ev,true)});
window.addEventListener('contextmenu',ev=>{if(drag)ev.preventDefault()});
const scope='https://www.googleapis.com/auth/calendar.readonly';
const writeScope='https://www.googleapis.com/auth/calendar.events';
function loadGoogle(){if(window.google?.accounts?.oauth2)return Promise.resolve();if(!gis)gis=new Promise((resolve,reject)=>{const script=el('script');script.src='https://accounts.google.com/gsi/client';script.async=true;script.onload=resolve;script.onerror=()=>{script.remove();gis=null;reject(Error('Google sign-in couldn’t load. Try again online.'))};document.head.append(script)});return gis}
function showSync(){
 const force=$('#forceSync');
 force.disabled=syncing;
 force.textContent=syncing?'Syncing…':'Force sync';
 const c=$('#connect');c.disabled=!state.clientId||!window.google?.accounts?.oauth2||syncing;
 c.textContent=isAuth()?'Reconnect Google':'Connect Google';
 const en=$('#enableWrite');en.hidden=canWrite();en.disabled=!state.clientId||!window.google?.accounts?.oauth2||syncing||writing;$('#refresh').disabled=!isAuth()||syncing;
 $('#disconnect').disabled=(!pendingWrite&&!isAuth()&&!state.calendars.length&&!Object.keys(state.cache).length);
 $('#syncState').textContent=syncMessage||(isAuth()?(writeGranted?'Connected for this session. Google saves enabled.':'Connected for this session. Read only.'):Object.keys(state.cache).length?'Offline snapshot. Reconnect to refresh.':'Not connected.');
 const pane=$('#calendars');pane.replaceChildren();for(const cal of state.calendars){const label=el('label','check'),i=el('input');i.type='checkbox';i.checked=state.selected.includes(cal.id);i.disabled=syncing||!isAuth();label.append(i,document.createTextNode(cal.name));pane.append(label);
  i.onchange=()=>{state.selected=state.selected.filter(x=>x!==cal.id);if(i.checked)state.selected.push(cal.id);state.cache={};persist();syncWeek()};
 }
}
function openSync(){ $('#clientId').value=state.clientId;$('#origin').textContent=location.origin;$('#setup').open=!state.clientId;$('#sync').showModal();if(state.clientId)loadGoogle().then(showSync).catch(e=>{syncMessage=e.message;showSync()});showSync() }
$('#syncOpen').onclick=openSync;
$('#saveClient').onclick=()=>{const id=$('#clientId').value.trim();if(!/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(id)){syncMessage='Enter a Google OAuth web client ID. Do not enter a secret.';return showSync()}
 if(state.clientId&&id!==state.clientId)clearGoogle();state.clientId=id;persist();syncMessage='Client ID saved. Loading Google sign-in…';showSync();loadGoogle().then(()=>{syncMessage='Ready. Select Connect Google.';showSync()}).catch(e=>{syncMessage=e.message;showSync()})};
async function getAll(path,q={},auth=token){
 const out=[];let page,count=0;
 do{if(++count>40)throw Error('Too many calendar pages. Select fewer calendars or try a different week.');
 const u=new URL('https://www.googleapis.com/calendar/v3/'+path);Object.entries({...q,...(page?{pageToken:page}:{})}).forEach(([k,v])=>u.searchParams.set(k,v));
 const r=await fetch(u,{headers:{Authorization:'Bearer '+auth},cache:'no-store',referrerPolicy:'no-referrer'});
 if(r.status===401&&auth===token){token='';expires=0}
 if(!r.ok)throw await calendarError(r, path==='users/me/calendarList'?'Load calendar list':'Load events', r.status===401?'Reconnect to Google.':'');
 const json=await r.json();out.push(...(json.items||[]));page=json.nextPageToken;
 }while(page);
 return out
}
function connectGoogle(enableWrite){
 if(!state.clientId||!window.google?.accounts?.oauth2)return;
 const epoch=++syncEpoch;syncMessage='Waiting for Google consent…';showSync();
 try{const client=google.accounts.oauth2.initTokenClient({client_id:state.clientId,scope:enableWrite?scope+' '+writeScope:scope,include_granted_scopes:false,error_callback:()=>{if(epoch!==syncEpoch)return;syncMessage='Google sign-in didn’t finish. Check popup permissions or try again.';showSync()},
  callback:async response=>{if(epoch!==syncEpoch)return;if(response.error||!response.access_token||!google.accounts.oauth2.hasGrantedAllScopes(response,scope)){syncMessage='Google Calendar access wasn’t granted.';if($('#event').open)err(ef,syncMessage);return showSync()}
  const prior=state.calendars, previousSelection=state.selected; const auth=response.access_token;
  token=auth;writeGranted=google.accounts.oauth2.hasGrantedAllScopes(response,writeScope);
  if(writeGranted)state.writePreferred=true;
  expires=Date.now()+Number(response.expires_in)*1000-30000;
  syncMessage='Loading calendar list…';syncing=true;showSync();
  try{const items=await getAll('users/me/calendarList',{maxResults:250,fields:'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,selected,timeZone)'},auth);
   if(epoch!==syncEpoch)return;
   state.calendars=items.filter(x=>x.accessRole!=='freeBusyReader'&&x.id).map(x=>({id:x.id,name:x.summaryOverride||x.summary||'Calendar',primary:x.primary===true,default:x.selected===true,canWrite:x.accessRole==='owner'||x.accessRole==='writer',tz:x.timeZone}));
   const same=prior.find(x=>x.primary)?.id===state.calendars.find(x=>x.primary)?.id&&prior.some(x=>x.primary);
   state.selected=state.calendars.filter(x=>same?previousSelection.includes(x.id):x.primary).map(x=>x.id);
   if(!same){state.cache={};state.writeTarget='';}
   state.demo=false;syncing=false;persist();syncWeek();if($('#event').open)eventButtons()
  }catch(e){if(epoch!==syncEpoch)return;syncing=false;token='';syncMessage=e.message;render()}
 }});client.requestAccessToken({prompt:'select_account'})}catch{syncMessage='Google sign-in couldn’t start. Check the configured client ID and origin.';showSync()}
}
$('#connect').onclick=()=>connectGoogle(state.writePreferred);
$('#enableWrite').onclick=()=>connectGoogle(true);
async function syncWeek(){
 if(!isAuth()||syncing)return;
 const keep=monday, epoch=syncEpoch, auth=token, ids=[...state.selected];if(!ids.length){syncMessage='Choose at least one calendar.';render();return}
 syncing=true;syncMessage='Refreshing calendar events…';render();
 try{
  const q={timeMin:add(keep,-1)+'T00:00:00Z',timeMax:add(keep,8)+'T00:00:00Z',singleEvents:true,maxResults:2500,fields:'nextPageToken,items(id,iCalUID,originalStartTime,start,end,status,extendedProperties/private,attendees(self,responseStatus),summary,transparency,htmlLink)'};
  const unique=new Map();for(let i=0;i<ids.length;i+=4){const batch=await Promise.all(ids.slice(i,i+4).map(async id=>({id,events:await getAll('calendars/'+encodeURIComponent(id)+'/events',q,auth)})));if(epoch!==syncEpoch)return;
   for(const {id,events} of batch){const p=state.calendars.find(x=>x.id===id)?.primary;for(const e of events){const row=googleEvent(e,id,p);if(row&&(!unique.has(row.id)||p))unique.set(row.id,row)}}}
  if(epoch!==syncEpoch)return;
  state.cache[keep]={checked:Date.now(),events:[...unique.values()]};
  for(const k of Object.keys(state.cache).sort((a,b)=>state.cache[b].checked-state.cache[a].checked).slice(16))delete state.cache[k];
  syncMessage='';persist()
 }catch(e){if(epoch!==syncEpoch)return;syncMessage=e.message+' Existing week snapshots were kept.'}
 finally{if(epoch===syncEpoch){syncing=false;render();if(monday!==keep&&isAuth())syncWeek()}}
}
function clearGoogle(){syncEpoch++;syncing=false;token='';expires=0;writeGranted=false;state.writePreferred=false;state.writeTarget='';state.cache={};state.calendars=[];state.selected=[];syncMessage='Google snapshots cleared from this device. Google Calendar was not changed.';persist();render()}
$('#disconnect').onclick=()=>{if(writing)return;if(pendingWrite&&!confirm('One Google save is unconfirmed. Clearing local data will forget that save. Continue?'))return;pendingWrite=null;state.pendingWrite=null;clearGoogle()};$('#refresh').onclick=syncWeek;
$('#forceSync').onclick=async()=>{
 if(!isAuth()||!state.selected.length){openSync();return}
 await syncWeek();
 $('#savedStatus').textContent=syncMessage;
};
document.addEventListener('visibilitychange',()=>{if(!document.hidden&&isAuth()&&Date.now()-(cache()?.checked||0)>120000)syncWeek()});
setInterval(()=>{if(!document.hidden&&isAuth())syncWeek();else if(!isAuth()&&!document.hidden)render()},300000);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#install').hidden=false});
$('#install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#install').hidden=true}};
window.addEventListener('appinstalled',()=>{$('#install').hidden=true});
if('serviceWorker'in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
render();
