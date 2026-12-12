import {stayKind,stayLabels,findPlace,placeLabels,parseICS,add,week,parts,validZone,min,hm,at,view,googleEvent,googlePayload,googlePatch,movedTimes,saveGoogleEvent,calendarError} from './core.mjs';
const $=s=>document.querySelector(s), key='flat-calendar.v1';
const el=(tag,cls,value)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(value!=null)e.textContent=value;return e};
const button=(label,cb,cls)=>{const b=el('button',cls,label);b.type='button';b.onclick=cb;return b};
const cities={'Brisbane':'Australia/Brisbane','Melbourne':'Australia/Melbourne','Sydney':'Australia/Sydney','Lima':'America/Lima','Cusco':'America/Lima','Santiago':'America/Santiago','Quito':'America/Guayaquil','Guayaquil':'America/Guayaquil','Galápagos':'Pacific/Galapagos','Auckland':'Pacific/Auckland','Singapore':'Asia/Singapore','Tokyo':'Asia/Tokyo','Hong Kong':'Asia/Hong_Kong','Dubai':'Asia/Dubai','London':'Europe/London','Paris':'Europe/Paris','New York':'America/New_York','Los Angeles':'America/Los_Angeles','Chicago':'America/Chicago'};
Object.keys(cities).forEach(x=>{const o=el('option');o.value=x;$('#zones').append(o)});
for(const x of Intl.supportedValuesOf?.('timeZone')||[]){const o=el('option');o.value=x;$('#zones').append(o)}
// Places: the full list (about 7,000 cities with country and zone) loads when the event form first opens.
let placeList=null;
const regionNames=(()=>{try{return new Intl.DisplayNames(['en'],{type:'region'})}catch{return null}})();
const countryName=cc=>{try{return regionNames?.of(cc)||cc}catch{return cc}};
async function loadPlaces(){
 if(placeList)return;
 try{const m=await import('./places.mjs');placeList=m.places;
  const dl=$('#zones'),seen=new Set([...dl.options].map(o=>o.value)),frag=document.createDocumentFragment();
  for(const label of placeLabels(placeList,countryName)){if(seen.has(label))continue;seen.add(label);const o=document.createElement('option');o.value=label;frag.append(o)}
  dl.prepend(frag);
 }catch{}
}
const place=s=>{s=s.trim();
 if(placeList){try{const r=findPlace(s,placeList,countryName);return {name:r.label,z:r.z,others:r.others}}catch(x){if(!/^Couldn’t find/.test(x.message))throw x}}
 const k=Object.keys(cities).find(k=>k.toLowerCase()===s.toLowerCase());if(k)return {name:k,z:cities[k]};
 if(s&&validZone(s))return {name:s.split('/').pop().replaceAll('_',' '),z:s};
 throw Error('Couldn’t find '+s+'. Try the city and country, for example "Sydney, Australia".')};
let saved={};try{saved=JSON.parse(localStorage.getItem(key)||'{}')}catch{}
const base={demo:false,events:[],clientId:'',cache:{},calendars:[],selected:[],writePreferred:false,writeTarget:"",pendingWrite:null};
const state={...base,...saved,demo:false};
if(state.wasConnected===undefined)state.wasConnected=state.calendars.length>0;
// Google OAuth client IDs identify a browser app; they are not client secrets.
const now=()=>parts(Date.now(),Intl.DateTimeFormat().resolvedOptions().timeZone).date;
let focus=(()=>{try{const f=sessionStorage.getItem('pc-focus');return /^\d{4}-\d{2}-\d{2}$/.test(f||'')?f:now()}catch{return now()}})(), monday=week(focus), miniMonth=focus.slice(0,7), token='', expires=0, writeGranted=false, writing=false, pendingWrite=state.pendingWrite, syncing=false, syncEpoch=0, session={connected:false,email:'',write:false}, installPrompt, syncMessage='';
document.documentElement.dataset.density='compact';
const dates=()=>$('#calendarView').value==='day'?[focus]:Array.from({length:7},(_,i)=>add(monday,i));
const persist=()=>{try{localStorage.setItem(key,JSON.stringify(state));return true}catch{syncMessage='Device storage is full or disabled; new changes won’t survive a reload.';return false}};
const dateFmt=new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'short',timeZone:'UTC'});
const dayFmt=new Intl.DateTimeFormat('en-AU',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
const format=(d,f=dateFmt)=>f.format(new Date(d+'T12:00Z'));
const span=(a,b)=>hm(a)+'–'+hm(b);
// Like Google, a timed event lasting a day or more sits in the all-day row on each day it covers.
// "Day 2/7" for anything spanning several days, counted on the clock the event is shown on.
function withDayCount(v,e,d,dz){
 if(!v.all)return v;
 let first,last;
 if(e.date){first=e.date;last=add(e.endDate||add(e.date,1),-1)}
 else if(Number.isFinite(e.start)&&Number.isFinite(e.end)){
  const dayAt=ms=>e.floating||!(e.z||e.offsetMinutes!=null)?parts(ms,dz).date:e.z?parts(ms,e.z).date:new Date(ms+e.offsetMinutes*60000).toISOString().slice(0,10);
  first=dayAt(e.start);last=dayAt(e.end-1);
 }else return v;
 const n=(a,b)=>Math.round((Date.parse(b+'T12:00Z')-Date.parse(a+'T12:00Z'))/86400000)+1;
 const total=n(first,last),at=n(first,d);
 return total>1&&at>=1&&at<=total?{...v,dayCount:[at,total]}:v;
}
const longAsAllDay=v=>!v.all&&Number.isFinite(v.start)&&Number.isFinite(v.end)&&v.end-v.start>=86400000?{...v,all:true}:v;
const foldWords=t=>(t||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
const deviceZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
// Where you are on a date: the zone most of that day's in-person events use (sessions, hotel stays,
// flights, events saved here with a city). With none, the phone's own zone.
// The clocks a day's in-person events are on, in the order they happen ("Quito → Galapagos" on a travel day).
function dayZoneLabel(rows,d){
 // Each clock is named after a place an event is at (Quito), falling back to the zone's own city (Guayaquil).
 const seq=[],name={},push=(z,n)=>{if(!z||!validZone(z))return;if(n&&!name[z])name[z]=n.split(',')[0].trim();if(seq[seq.length-1]!==z)seq.push(z)};
 const timed=rows.filter(e=>!e.floating&&!e.date&&!e.task&&e.z&&Number.isFinite(e.start)&&view(e,d,'UTC')).sort((x,y)=>x.start-y.start);
 for(const e of timed){push(e.z,e.place||e.zName);if(e.arr?.z)push(e.arr.z,e.arr.name)}
 if(!seq.length)for(const e of rows)if(e.date&&!e.task&&e.placeZ&&d>=e.date&&d<(e.endDate||add(e.date,1)))push(e.placeZ);
 const names=[...new Set(seq.map(z=>name[z]||cityOf(z)))];
 return names.length>3?names.slice(0,2).join(' → ')+' → …':names.join(' → ');
}
function dayZone(rows,d){
 const n={};const count=z=>{if(z&&validZone(z))n[z]=(n[z]||0)+1};
 for(const e of rows){
  if(e.floating)continue;
  if(e.date){if(d>=e.date&&d<(e.endDate||add(e.date,1)))count(e.placeZ||(e.date===d?e.z:''))}
  else if(e.z&&view(e,d,'UTC'))count(e.z);
 }
 return Object.entries(n).sort((x,y)=>y[1]-x[1])[0]?.[0]||deviceZone();
}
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
// Hover card (computers only): the full title, real times, place and notes for an event.
const canHover=matchMedia('(hover:hover) and (pointer:fine)');
const card=el('div','hover-card');card.hidden=true;document.body.append(card);
function hoverable(node,e,d){
 if(!canHover.matches)return;
 node.removeAttribute('title');
 node.addEventListener('mouseenter',()=>{
  if(drag?.active)return;
  card.replaceChildren(el('b','',e.title),el('div','when',whenText(e,d)));
  if(e.loc)card.append(el('div','loc',e.loc));
  if(e.reversed)card.append(el('div','note','Lands before it takes off on the clock.'));
  if(e.desc)card.append(el('div','desc',e.desc.split('\n').slice(0,6).join('\n')+(e.desc.split('\n').length>6?'\n…':'')));
  card.hidden=false;
  const r=node.getBoundingClientRect(),cw=card.offsetWidth,ch=card.offsetHeight;
  let x=r.right+8;if(x+cw>innerWidth-8)x=Math.max(8,r.left-cw-8);
  let y=Math.min(Math.max(8,r.top),innerHeight-ch-8);
  card.style.left=x+'px';card.style.top=y+'px';
 });
 node.addEventListener('mouseleave',()=>{card.hidden=true});
}
document.addEventListener('scroll',()=>{card.hidden=true},true);
// Keyboard shortcuts, like Google: T today, D day, W week, J/N/→ next, K/P/← previous, C new event, ? help.
document.addEventListener('keydown',ev=>{
 if(ev.ctrlKey||ev.metaKey||ev.altKey||document.querySelector('dialog[open]'))return;
 const t=ev.target;if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;
 const k=ev.key,view=v=>{const sel=$('#calendarView');if(sel.value!==v){sel.value=v;sel.dispatchEvent(new Event('change'))}};
 const act={t:()=>$('#today').click(),d:()=>view('day'),w:()=>view('week'),j:()=>$('#next').click(),n:()=>$('#next').click(),ArrowRight:()=>$('#next').click(),k:()=>$('#prev').click(),p:()=>$('#prev').click(),ArrowLeft:()=>$('#prev').click(),c:()=>openEvent(focus),'?':()=>$('#help').showModal()}[k.length===1?k.toLowerCase():k]||(k==='?'?()=>$('#help').showModal():null);
 if(act){ev.preventDefault();card.hidden=true;act()}
});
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

 if(syncMessage&&syncMessage.startsWith('Device storage'))banner.append(' '+syncMessage);
 if(/sign-in (ended|\.)|no longer has your Google sign-in/.test(syncMessage)){banner.append(' '+syncMessage+' ');banner.append(button('Connect Google',connectGoogle))}
 const today=now(),carried=ds.includes(today)?(state.pendingTasks||[]).map(t=>({...t,date:today,endDate:add(today,1)})):[];
 const hidden=new Set(state.hiddenGoogle||[]);
 const rows0=[...state.events,...(cached?.events||[]).filter(r=>!hidden.has(r.id)),...carried];
 // Stays with check-in or check-out times get a small mark at that local time, like a diary note.
 // No mark when that day already has your own event for it ("Hotel check-in: Angermeyer Waterfront Inn").
 const sig=t=>new Set(foldWords(t).filter(w=>w.length>=4&&!/^(stay|hotel|check|estimated|time|from|with)$/.test(w)));
 function hasOwnMark(rows,stay,date,label,name){
  const want=new RegExp(label.replace(/-/,'[\\s-]?'),'i'),words=sig(name);
  return rows.some(o=>o!==stay&&!o.mark&&want.test(o.title)&&(o.date===date||(Number.isFinite(o.start)&&parts(o.start,o.z||calZone(o.calendar)||deviceZone()).date===date))&&(!words.size||[...sig(o.title)].some(w=>words.has(w))));
 }
 // A timed booking lasting a day or more (a stay, car hire or cruise) gets marks from its own start and end.
 const marks=[];
 for(const r of rows0){
  let info=r.stay;
  if(!info&&!r.date&&Number.isFinite(r.start)&&Number.isFinite(r.end)&&r.end-r.start>=86400000){
   const kind=stayKind(r.title,r.desc);
   if(kind){const z=r.z||calZone(r.calendar)||deviceZone(),ez=r.arr?.z||z,p0=parts(r.start,z),p1=parts(r.end,ez);info={kind,in:{date:p0.date,time:p0.time},out:{date:p1.date,time:p1.time}}}
  }
  // A stay with no times written down gets the usual hotel times, marked with ~ so it's clear they're assumed.
  if(r.task)continue;
  if(r.date&&(!info||info.kind==='stay')&&stayKind(r.title,r.desc)==='stay'){
   const last=add(r.endDate||add(r.date,1),-1);info={kind:'stay',...(info||{})};
   if(!info.in)info.in={date:r.date,time:'15:00',assumed:true};
   if(!info.out&&last>r.date)info.out={date:last,time:'11:00',assumed:true};
  }
  if(!info)continue;
  const [lin,lout]=stayLabels(info.kind),name=r.title.replace(/^(Stay at|Stay:|Car hire:?|Car rental:?)\s*/i,'');
  for(const [k,label] of [['in',lin],['out',lout]]){const t=info[k];if(!t||hasOwnMark(rows0,r,t.date,label,name))continue;const a=min(t.time);
   marks.push({id:r.id+'#'+k,title:label+' '+(t.assumed?'~':'')+t.time+' · '+name,date:t.date,endDate:add(t.date,1),a,b:Math.min(1440,a+30),busy:false,source:r.source,stayOf:r,mark:true})}
 }
 const rows=[...rows0,...marks];
 const headings=el('div','week-head'), allDay=el('div','all-day'), grid=el('div','time-grid');
 headings.append(el('span','axis','Local time'));
 allDay.append(el('span','axis','All day'));
 const clock=el('div','clock axis');
 for(let hour=0;hour<24;hour++)clock.append(el('div','hour',hm(hour*60)));
 grid.append(clock);
 let hasAllDay=false;
 const spanMode=!narrow&&!dayView, spans=new Map();
 for(const [di,d] of ds.entries()){
  const head=el('div','dayhead'), band=el('div','all-cell'), column=el('div','time-column');
  const weekday=new Intl.DateTimeFormat('en-AU',{weekday:'short',timeZone:'UTC'});
  const dateButton=button(String(Number(d.slice(-2))),()=>{$('#calendarView').value='day';state.view='day';persist();setFocus(d)},'date-number');
  dateButton.setAttribute('aria-label','Show '+format(d,dayFmt));
  if(d===now())dateButton.setAttribute('aria-current','date');
  head.append(el('span','weekday',format(d,weekday)),dateButton);
  {const zl=dayZoneLabel(rows,d);if(zl){const s=el('span','dayzone',zl);s.title='Times on this day are local to '+zl;head.append(s)}}
  headings.append(head);band.style.gridColumn=String(di+2);band.style.gridRow='1';allDay.append(band);grid.append(column);
  if(d===now()){head.classList.add('today');const line=el('div','now-line');line.style.top=(100*nowMinutes()/1440)+'%';column.append(line)}
  let entries;
  try{const dz=dayZone(rows,d);entries=rows.map(e=>{const v=e.floating?view({...e,zHome:e.z,z:undefined,offsetMinutes:undefined},d,dz):view(e,d,'UTC');return v&&withDayCount(longAsAllDay(v),e,d,dz)}).filter(Boolean).sort((a,b)=>a.a-b.a||b.b-a.b)}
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
    const block=button('',()=>{if(suppressClick)return;detail(e.stayOf||e,d)},'row '+(e.busy===false?'note':'event')+(e.mark?' mark':''));
    const arrives=e.reversed?'Takes off '+parts(e.start,e.z).time+' '+cityOf(e.z)+', lands '+parts(e.end,e.arr.z).time+' '+e.arr.name+' time. Lands before it takes off on the clock.':e.arr&&!e.all&&parts(e.end,e.arr.z).time!==parts(e.end,e.z).time?'Arrives '+parts(e.end,e.arr.z).time+' '+e.arr.name+' time':'';
    block.title=(e.all?'All day':span(e.a,e.b))+' · '+e.title+(arrives?' · '+arrives:'');
    block.setAttribute('aria-label',block.title);
    if(e.all){hasAllDay=true;
     if(spanMode){const k=(e.calendar||'')+'|'+(e.id||e.title),sp=spans.get(k);if(sp){sp.last=di;sp.lastCount=e.dayCount}else spans.set(k,{e,d,first:di,last:di,firstCount:e.dayCount,lastCount:e.dayCount});continue}
     if(e.task)block.classList.add('task',...(e.done?['done']:[]));
     block.textContent=e.title+(e.dayCount?' (Day '+e.dayCount[0]+'/'+e.dayCount[1]+')':'');hoverable(block,e,d);band.append(block);continue}
    if(ends.every(end=>end<=e.a))finishGroup();
    let lane=ends.findIndex(end=>end<=e.a);
    if(lane<0)lane=ends.length;
    ends[lane]=e.b;group.push({block,lane});
    block.style.top=(100*e.a/1440)+'%';
    block.style.height=(100*(e.b-e.a)/1440)+'%';
    block.append(el('b','',e.title),document.createTextNode(span(e.a,e.b)));
    if(e.mark)block.replaceChildren(el('b','',e.title));
    if(e.reversed){block.classList.add('reversed');block.replaceChildren(el('b','',e.title),el('span','arrives','↑ Lands '+parts(e.end,e.arr.z).time+' '+e.arr.name+', took off '+parts(e.start,e.z).time+' '+cityOf(e.z)));block.append(el('span','rev-arrow'))}
    else if(arrives)block.append(el('span','arrives',arrives));
    if(e.zoneGuess){const g=el('span','guess-mark','?');g.title='Time zone guessed';block.prepend(g)}
    {const txt=el('span','txt');txt.append(...block.childNodes);const arrow=txt.querySelector('.rev-arrow');if(arrow)block.append(arrow);block.prepend(txt)}
    block._entry=e;hoverable(block,e,d);
    if(movable(e)){block.classList.add('movable');block.append(el('span','resize-handle'))}
    column.append(block);
  }
  finishGroup();
 }
 // On a computer's week view, events covering several days are one bar across those days, like Google.
 if(spanMode&&spans.size){
  allDay.firstElementChild.style.gridRow='1';allDay.firstElementChild.style.gridColumn='1';
  const layer=el('div','span-layer'),lanes=[];
  for(const sp of [...spans.values()].sort((a,b)=>a.first-b.first||(b.last-b.first)-(a.last-a.first))){
   let lane=lanes.findIndex(end=>end<sp.first);if(lane<0)lane=lanes.length;lanes[lane]=sp.last;
   const before=sp.firstCount&&sp.firstCount[0]>1,after=sp.lastCount&&sp.lastCount[0]<sp.lastCount[1];
   const bar=button((before?'← ':'')+sp.e.title+(after?' →':''),()=>detail(sp.e,sp.d),'row event span-bar'+(sp.e.busy===false?' note':'')+(sp.e.task?' task'+(sp.e.done?' done':''):''));
   bar.style.gridColumn=(sp.first+1)+' / '+(sp.last+2);bar.style.gridRow=String(lane+1);
   bar.setAttribute('aria-label',sp.e.title+', '+whenText(sp.e,sp.d));hoverable(bar,sp.e,sp.d);layer.append(bar);
  }
  allDay.append(layer);
 }
 const pinned=el('div','pinned-days');pinned.append(headings);
 if(hasAllDay)pinned.append(allDay);
 list.append(pinned);
 list.append(grid);
 if(!list.dataset.initialised){list.scrollTop=8*clock.firstElementChild.offsetHeight;list.dataset.initialised='true'}else{list.scrollTop=scrollTop;list.scrollLeft=scrollLeft}
 renderMini(ds);showSync();
 const vt=$('#viewToggle'),dv=$('#calendarView').value==='day';vt.dataset.view=dv?'day':'week';vt.setAttribute('aria-label',dv?'Switch to week view':'Switch to day view');
 $('#today').dataset.day=String(Number(now().slice(-2)));
 $('#prev').setAttribute('aria-label',dv?'Previous day':'Previous week');$('#next').setAttribute('aria-label',dv?'Next day':'Next week');
 fitHeader();fitBlocks()
}
// Show only whole lines in short events, so text is never cut through the middle.
function fitBlocks(){requestAnimationFrame(()=>{for(const t of document.querySelectorAll('.time-column .row:not(.mark) .txt')){
 const r=t.parentElement,cs=getComputedStyle(r),lh=parseFloat(getComputedStyle(t).lineHeight)||12;
 const room=r.clientHeight-parseFloat(cs.paddingTop)-parseFloat(cs.paddingBottom);t.style.webkitLineClamp=String(Math.max(1,Math.floor(room/lh+0.05)))}})}
// On a phone the header must fit on one row. A larger phone font setting enlarges the text,
// so shrink the header text step by step until nothing is cut off.
function fitHeader(){
 const top=$('.top');top.style.setProperty('--hs','1');
 if(!narrowMq.matches)return;
 for(let s=1;top.scrollWidth>top.clientWidth+1&&s>0.55;){s=Math.round((s-0.05)*100)/100;top.style.setProperty('--hs',String(s))}
}
window.addEventListener('resize',()=>{fitHeader();fitBlocks()});
function setFocus(d){if(!d)return;focus=d;try{sessionStorage.setItem('pc-focus',d)}catch{}miniMonth=d.slice(0,7);const w=week(d),changed=w!==monday;monday=w;render();if(changed&&session.connected)syncWeek()}
const err=(form,msg)=>{form.querySelector('[data-error]').textContent=msg};
document.querySelectorAll('dialog .close').forEach(x=>x.onclick=()=>x.closest('dialog').close());
const periodLength=()=>$('#calendarView').value==='day'?1:7;
if(state.view==='day')$('#calendarView').value='day';
$('#calendarView').onchange=()=>{state.view=$('#calendarView').value;persist();render()};
$('#prev').onclick=()=>setFocus(add(focus,-periodLength()));$('#next').onclick=()=>setFocus(add(focus,periodLength()));$('#today').onclick=()=>setFocus(now());$('#jump').onchange=e=>setFocus(e.target.value);
const ef=$('#eventForm'), f=ef.elements;let editId;
const canWrite=()=>session.connected&&session.write;
const writable=()=>state.calendars.filter(c=>c.canWrite);
function eventButtons(){
 const enabled=canWrite()&&writable().length>0;
 const target=$('#saveTarget'), value=pendingWrite?.calendar||target.value||state.writeTarget;
 target.replaceChildren();
 for(const c of writable()){const o=el('option','',c.name);o.value=c.id;target.append(o)}
 if(writable().some(c=>c.id===value))target.value=value;
 else if(writable().find(c=>c.primary))target.value=writable().find(c=>c.primary).id;
 $('#saveTargetLabel').hidden=!enabled;
 $('#saveEvent').textContent=enabled?'Save here and to Google':canWrite()?'Choose a writable calendar':'Connect Google to save';
 $('#localSave').hidden=false;
 $('#toGoogle').hidden=enabled;
 if(editGoogle){$('#saveTargetLabel').hidden=true;$('#localSave').hidden=false;$('#toGoogle').hidden=true;$('#saveEvent').textContent=canWrite()?'Save here and to Google':'Connect Google to save'}
 for(const x of [$('#saveEvent'),$('#localSave'),$('#toGoogle'),target])x.disabled=writing;
}
let editGoogle=null;
function openEvent(d,a='09:00',b='10:00',ev){editGoogle=ev?.source==='Google'?ev:null;const pending=!ev&&canWrite()?pendingWrite:null;if(pending){({d,a,b}=pending.fields)}if(b==='24:00')b='23:59';editId=ev?.id||pending?.localId;ef.reset();
 f.title.value=ev?.title||pending?.fields.title||'';
 let allDay=false,ed=pending?.fields.ed||d,where=ev?.place||ev?.z||ev?.zHome||(editGoogle?calZone(ev.calendar):'')||pending?.fields.place||pending?.fields.z||'',endWhere=pending?.fields.endPlace||'';
 if(ev?.date&&(ev.all||ev.a==null)){allDay=true;d=ev.date;ed=add(ev.endDate||add(ev.date,1),-1)}
 else if(ev?.date){d=ev.date;ed=ev.date}
 else if(editGoogle&&Number.isFinite(ev.start)){const zs=ev.z||ev.zHome||calZone(ev.calendar)||deviceZone(),ez=ev.arr?.z||zs,s0=parts(ev.start,zs),s1=parts(ev.end,ez);d=s0.date;a=s0.time;ed=s1.date;b=s1.time;where=ev.z||ev.zHome||where;endWhere=ev.arr?.z||''}
 const nice=z=>{if(!z||!validZone(z))return z||'';const c=z.split('/').pop().replaceAll('_',' ');return cities[c]===z?c:z};
 f.allDay.checked=allDay;f.date.value=d;f.endDate.value=ed;f.start.value=a;f.end.value=b;f.eventPlace.value=nice(where);f.endPlace.value=nice(endWhere);
 ef.classList.toggle('all-day',allDay);ef.classList.toggle('editing',!!ev);
 placeNote(f.eventPlace);placeNote(f.endPlace);loadPlaces().then(()=>{placeNote(f.eventPlace);placeNote(f.endPlace)});
 ef.querySelector('h2').textContent=ev?'Edit event':'Add an event';err(ef,pending?'An earlier Google save wasn’t confirmed. Save again to check it first.':'');eventButtons();$('#event').showModal()}
f.allDay.onchange=()=>ef.classList.toggle('all-day',f.allDay.checked);
// Under each place box, say which place and time zone the app has understood, and any others with that name.
function placeNote(input){
 const note=ef.querySelector('.place-note[data-for="'+input.name+'"]');if(!note)return;
 const v=input.value.trim();if(!v){note.textContent='';return}
 try{const p=place(v),t=new Intl.DateTimeFormat('en-AU',{timeZone:p.z,timeZoneName:'short'}).formatToParts(new Date()).find(x=>x.type==='timeZoneName')?.value||p.z;
  note.textContent=p.name+' · '+t+(p.others?.length?' · Not this one? Also '+p.others.slice(0,2).join('; '):'');note.classList.remove('bad')}
 catch(x){note.textContent=x.message;note.classList.add('bad')}
}
for(const inp of [f.eventPlace,f.endPlace])inp.addEventListener('input',()=>placeNote(inp));
// Place suggestions under the box as you type (the browser's own list is unreliable on phones).
let placeChoices=null;
function placeOptions(){
 if(placeChoices||!placeList)return placeChoices;
 const labels=placeLabels(placeList,countryName),fold=x=>x.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase();
 placeChoices=placeList.map((p,i)=>({label:labels[i],key:fold(labels[i]),name:fold(p.name),major:fold(p.z.split('/').pop().replaceAll('_',' '))===fold(p.name)}));
 // the app's own place names (Galápagos, Cusco...) too, unless already listed
 const have=new Set(placeChoices.map(c=>c.name));
 for(const k of Object.keys(cities)){const n=fold(k);if(!have.has(n))placeChoices.push({label:k,key:n,name:n,major:true})}
 return placeChoices;
}
function attachSuggest(input){
 const box=el('div','suggest');box.hidden=true;box.setAttribute('role','listbox');input.after(box);
 input.setAttribute('autocomplete','off');input.setAttribute('aria-autocomplete','list');
 let items=[],active=-1;
 const close=()=>{box.hidden=true;active=-1};
 const choose=label=>{input.value=label;close();input.dispatchEvent(new Event('input'));input.dispatchEvent(new Event('change'))};
 const show=()=>{
  const all=placeOptions(),q=input.value.normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().trim();
  if(!all||q.length<2){close();return}
  const starts=[],within=[];
  for(const c of all){if(c.key===q){continue}if(c.name.startsWith(q)||c.key.startsWith(q))starts.push(c);else if(c.key.includes(' '+q)||c.key.includes(', '+q))within.push(c)}
  const rank=(a,b)=>((a.name===q?0:1)-(b.name===q?0:1))||(b.major-a.major)||a.name.length-b.name.length||a.label.localeCompare(b.label);
  items=[...starts.sort(rank),...within.sort(rank)].slice(0,6);
  box.replaceChildren(...items.map((c,i)=>{const o=el('div','opt'+(i===active?' on':''),c.label);o.setAttribute('role','option');
   o.addEventListener('pointerdown',ev=>{ev.preventDefault();choose(c.label)});return o}));
  box.hidden=!items.length;
 };
 input.addEventListener('input',ev=>{if(ev.isTrusted!==false)active=-1;show()});
 input.addEventListener('focus',()=>{loadPlaces().then(show)});
 input.addEventListener('blur',()=>setTimeout(close,120));
 input.addEventListener('keydown',ev=>{
  if(box.hidden)return;
  if(ev.key==='ArrowDown'||ev.key==='ArrowUp'){ev.preventDefault();active=(active+(ev.key==='ArrowDown'?1:-1)+items.length)%items.length;[...box.children].forEach((o,i)=>o.classList.toggle('on',i===active))}
  else if(ev.key==='Enter'&&active>=0){ev.preventDefault();choose(items[active].label)}
  else if(ev.key==='Escape'){ev.preventDefault();ev.stopPropagation();close()}
 });
}
attachSuggest(f.eventPlace);attachSuggest(f.endPlace);
f.date.onchange=()=>{if(!f.endDate.value||f.endDate.value<f.date.value)f.endDate.value=f.date.value};
$('#eventOpen').onclick=()=>openEvent(focus);
$('#newEvent').onclick=()=>openEvent(focus);
$('#viewToggle').onclick=()=>{const v=$('#calendarView');v.value=v.value==='day'?'week':'day';v.dispatchEvent(new Event('change'))};
function eventData(forGoogle=true){
 const title=f.title.value.trim(),d=f.date.value,ed=f.endDate.value||d,allDay=f.allDay.checked;
 if(!title)throw Error('Enter an event title.');
 if(!d)throw Error('Choose a start date.');
 if(ed<d)throw Error('The end date can’t be before the start date.');
 if(allDay)return {title,allDay:true,d,ed,date:d,endDate:add(ed,1)};
 const a=f.start.value,b=f.end.value;if(!a||!b)throw Error('Enter a start and end time.');
 const location=f.eventPlace.value.trim(),endPlace=f.endPlace.value.trim();
 if(forGoogle&&!location)throw Error('Enter the city where this event happens before saving to Google.');
 const z=location?place(location).z:undefined,endZ=endPlace?place(endPlace).z:z;
 if(!forGoogle){if(ed!==d)throw Error('Events kept only here can’t run past midnight. Use Save here and to Google.');if(b<=a)throw Error('End time must be after start time.');return {title,d,a,b,ed,place:location,z}}
 const start=at(d,a,z),end=at(ed,b,endZ);
 if(end<=start)throw Error(endZ!==z?'The arrival must be after the departure. Check the end date.':'The end must be after the start. For an overnight event, change the end date.');
 return {title,d,a,b,ed,place:location,z,endPlace,endZ,start,end};
}
// "Save here only" on a Google event keeps the changed copy in Paper Calendar and hides the Google original here; Google isn't changed.
function saveLocal(){if(!ef.reportValidity()||writing)return;try{const data=eventData(false);
 const fromGoogle=editGoogle;if(fromGoogle)editId='';
 const row=data.allDay?{title:data.title,source:'Flat Calendar',id:editId||crypto.randomUUID(),date:data.d,endDate:data.endDate}:{title:data.title,source:'Flat Calendar',id:editId||crypto.randomUUID(),date:data.d,a:min(data.a),b:min(data.b),place:data.place,z:data.z};
 if(fromGoogle){row.replaces=fromGoogle.id;state.hiddenGoogle=[...new Set([...(state.hiddenGoogle||[]),fromGoogle.id])]}
 state.events=state.events.filter(x=>x.id!==row.id);state.events.push(row);state.demo=false;persist();$('#event').close();setFocus(data.d);
}catch(x){err(ef,x.message)}}
$('#localSave').onclick=saveLocal;
ef.onsubmit=async e=>{
 e.preventDefault();
 if(writing)return;
 if(!canWrite()){err(ef,'Connect Google first: open the Google panel and select Connect Google.');return}
 if(!await ensureToken()){err(ef,syncMessage||'Google needs you to connect again.');return}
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
  if(prev){const row=googleEvent(result,cal.id,cal.primary,cal.tz,cities);if(row)prev.events=[...prev.events.filter(e=>e.id!==row.id),row];}
  persist();$('#event').close();setFocus(data.d);syncMessage='Saved to '+cal.name+'.';showSync();
  const message='Saved to '+cal.name+'.'; $('#savedStatus').textContent=message;setTimeout(()=>{if($('#savedStatus').textContent===message)$('#savedStatus').textContent=''},9000);syncWeek();
 }catch(x){err(ef,x.message==='Failed to fetch'||x.name==='TimeoutError'?'Google did not confirm the save. Retry without changing the event to check for a duplicate.':x.message)}
 finally{writing=false;eventButtons()}
};
$('#toGoogle').onclick=()=>{if(!ef.reportValidity())return;try{const e=eventData(),stamp=x=>new Date(x).toISOString().replace(/[-:]|\.\d{3}/g,'');
 const q=new URLSearchParams({action:'TEMPLATE',text:e.title,dates:e.allDay?e.date.replaceAll('-','')+'/'+e.endDate.replaceAll('-',''):stamp(e.start)+'/'+stamp(e.end),...(e.allDay?{}:{ctz:e.z})});
 window.open('https://calendar.google.com/calendar/render?'+q,'_blank','noopener,noreferrer');
}catch(e){err(ef,e.message)}};
// The time line for an event, as the popup and the hover card show it.
function whenText(e,d){return whenText0(e,d)+(e.zoneGuess?'\nTime zone guessed: the location didn’t say where this is, so it’s shown on '+(e.z?cityOf(e.z)+' time, Google’s label':'the time Google gave')+'. Edit the event and add its city to fix it.':'')}
function whenText0(e,d){
 const src=e.source==='Flat Calendar'?'Paper Calendar':e.source;
 if(e.date&&e.all){const last=add(e.endDate||add(e.date,1),-1);return (last>e.date?format(e.date,dayFmt)+' – '+format(last,dayFmt):format(e.date,dayFmt))+' · All day · '+src}
 if(!e.floating&&e.z&&Number.isFinite(e.start)&&Number.isFinite(e.end)&&(e.arr||e.all||!wholeDay(e))){const az=e.arr?.z||e.z,s0=parts(e.start,e.z),s1=parts(e.end,az);return format(s0.date,dayFmt)+' '+s0.time+' '+cityOf(e.z)+' → '+(s1.date!==s0.date?format(s1.date,dayFmt)+' ':'')+s1.time+' '+cityOf(az)+' · '+hm2(Math.round((e.end-e.start)/60000))}
 if(e.floating&&e.all&&Number.isFinite(e.start)){const z=e.zHome||deviceZone(),s0=parts(e.start,z),s1=parts(e.end,z);return format(s0.date,dayFmt)+' '+s0.time+' → '+format(s1.date,dayFmt)+' '+s1.time+' '+cityOf(z)}
 return (e.all?'All day':span(e.a,e.b))+' · '+format(d,dayFmt)+(e.place||e.z?' · '+(e.place||cityOf(e.z)):'')+' · '+src;
}
// Notes as text with any https:// web addresses made into links, and a map link for events with an address.
function linkedText(box,text){
 box.replaceChildren();let last=0;
 for(const m of text.matchAll(/https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?]/gi)){
  box.append(text.slice(last,m.index));
  let ok=false;try{const u=new URL(m[0]);ok=u.protocol==='https:'||u.protocol==='http:'}catch{}
  if(ok){const a=el('a','',m[0]);a.href=m[0];a.target='_blank';a.rel='noopener noreferrer';box.append(a)}else box.append(m[0]);
  last=m.index+m[0].length;
 }
 box.append(text.slice(last));
}
function detail(e,d){$('#detailTitle').textContent=e.task?e.task.title:e.title;{const box=$('#detailDesc');linkedText(box,e.desc||'');box.hidden=!e.desc}
 {const m=$('#detailMap');const where=e.loc&&!/https?:\/\/|zoom\.us|meet\.google|teams\.microsoft/i.test(e.loc)?e.loc:'';m.hidden=!where;if(where){m.href='https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(where);m.textContent='Map: '+where}}$('#detailTime').textContent=whenText(e,d);
 const a=$('#detailActions');a.replaceChildren(); if(e.source==='Flat Calendar'){
 a.append(button('Edit or save to Google',()=>{$('#detail').close();openEvent(d,hm(e.a??540),hm(Math.min(e.b??600,1439)),e)}),button('Delete',()=>{if(!confirm(e.replaces?'Delete this copy? The Google event will show again.':'Delete this local event?'))return;state.events=state.events.filter(x=>x.id!==e.id);if(e.replaces)state.hiddenGoogle=(state.hiddenGoogle||[]).filter(x=>x!==e.replaces);persist();$('#detail').close();render()}));
 }else if(e.source==='Google'){
  if(e.gid&&!state.calendars.find(c=>c.id===e.calendar)?.canWrite)a.append(el('span','sub','View only: '+(state.calendars.find(c=>c.id===e.calendar)?.name||'this calendar')+' can’t be changed from your account.'));
  if(e.gid&&state.calendars.find(c=>c.id===e.calendar)?.canWrite){
   a.append(button('Edit',()=>{$('#detail').close();openEvent(d,hm(e.a),hm(Math.min(e.b,1439)),e)}));
   a.append(button('Delete',async()=>{if(!confirm('Delete this event from Google Calendar?'))return;try{await deleteGoogle(e);$('#detail').close()}catch(x){$('#detailTime').textContent=x.message}}));
  }
 }
 if(e.task){a.append(button(e.done?'Mark not done':'Mark done',async()=>{try{await setTaskDone(e,!e.done);$('#detail').close()}catch(x){$('#detailTime').textContent=x.message}},e.done?'':'primary'));
  if(e.url){try{const u=new URL(e.url);if(u.protocol==='https:'&&/(^|\.)google\.com$/.test(u.hostname)){const l=el('a','','Open in Google Tasks');l.href=u.href;l.target='_blank';l.rel='noopener noreferrer';a.append(l)}}catch{}}}
 if(e.source==='Google'&&e.url){try{const u=new URL(e.url);if(u.protocol==='https:'&&['calendar.google.com','www.google.com'].includes(u.hostname)){const l=el('a','','View in Google Calendar');l.href=u.href;l.target='_blank';l.rel='noopener noreferrer';a.append(l)}}catch{}}
 $('#detail').showModal()
}
const calZone=id=>state.calendars.find(c=>c.id===id)?.tz||'';
const wholeDay=e=>e.source!=='Google'||Math.round((e.end-e.start)/60000)===e.b-e.a;
const movable=e=>!e.all&&(e.source==='Flat Calendar'||(e.source==='Google'&&!!e.gid&&wholeDay(e)&&!!state.calendars.find(c=>c.id===e.calendar)?.canWrite));
function flash(message){const s=$('#savedStatus');s.textContent=message;setTimeout(()=>{if(s.textContent===message)s.textContent=''},9000)}
async function gcall(path,opt={}){if(!await ensureToken())throw Error(syncMessage||'Connect Google again.');return fetch('https://www.googleapis.com/calendar/v3/'+path,{...opt,cache:'no-store',referrerPolicy:'no-referrer',headers:{Authorization:'Bearer '+token,...(opt.body?{'Content-Type':'application/json'}:{})},signal:AbortSignal.timeout(15000)})}
function cacheRows(fn){for(const k of Object.keys(state.cache))state.cache[k].events=fn(state.cache[k].events)}
async function updateGoogle(e,data){const {title,start,end,z}=data;
 if(!canWrite())throw Error('Connect Google in the Google panel to change Google events.');
 const cal=state.calendars.find(c=>c.id===e.calendar);
 if(!cal?.canWrite)throw Error('You can’t change events in '+(cal?.name||'this calendar')+'.');
 const body=googlePatch(data);
 const before=JSON.stringify(state.cache);
 if(!data.allDay&&!e.date)cacheRows(rows=>rows.map(r=>r.id===e.id?{...r,title,start,end,...(z?{z,offsetMinutes:undefined}:{})}:r));render();
 try{
  const r=await gcall('calendars/'+encodeURIComponent(cal.id)+'/events/'+encodeURIComponent(e.gid),{method:'PATCH',body:JSON.stringify(body)});
  if(r.status===401){token='';expires=0}
  if(!r.ok)throw await calendarError(r,'Update event',r.status===401?'Reconnect to Google and try again.':'');
  const row=googleEvent(await r.json(),cal.id,cal.primary,cal.tz,cities);
  cacheRows(rows=>rows.filter(x=>x.id!==e.id));
  if(row&&state.cache[monday])state.cache[monday].events.push(row);
  persist();render();flash('Updated in '+cal.name+'.');syncWeek();
 }catch(x){state.cache=JSON.parse(before);render();throw x}
}
async function deleteGoogle(e){
 if(!canWrite())throw Error('Connect Google in the Google panel to delete Google events.');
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
 if(ev.touches.length!==1){if(swipe)swipeMove(0);swipe=null;return}
 const t=ev.touches[0];swipe={x0:t.clientX,y0:t.clientY,t0:Date.now(),dx:0,mode:''};
},{passive:true});
$('#days').addEventListener('touchmove',ev=>{
 if(!swipe||drag?.active||ev.touches.length>1){if(swipe)swipeMove(0);swipe=null;return}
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
// Pinch with two fingers (or ctrl + scroll / trackpad pinch) to stretch or squeeze the hours, like Google.
// The time between your fingers stays where it is. The zoom is remembered.
const HOUR_MIN=18,HOUR_MAX=160;
const hourHeight=()=>parseFloat(getComputedStyle($('#days')).getPropertyValue('--hour-height'))||42;
function setHourHeight(h){h=Math.max(HOUR_MIN,Math.min(HOUR_MAX,h));document.documentElement.style.setProperty('--hour-height',h.toFixed(1)+'px');fitBlocks();return h}
function zoomAround(clientY,h0,h){
 const list=$('#days'),grid=list.querySelector('.time-grid');if(!grid)return setHourHeight(h);
 const top=list.getBoundingClientRect().top,gridTop=grid.offsetTop;
 const hours=(list.scrollTop+clientY-top-gridTop)/h0;
 const nh=setHourHeight(h);list.scrollTop=gridTop+hours*nh-(clientY-top);return nh;
}
let pinch=null;
const dist=t=>Math.hypot(t[0].clientX-t[1].clientX,t[0].clientY-t[1].clientY);
$('#days').addEventListener('touchstart',ev=>{if(ev.touches.length===2&&!drag?.active){pinch={d0:dist(ev.touches),h0:hourHeight()}}},{passive:true});
$('#days').addEventListener('touchmove',ev=>{
 if(!pinch||ev.touches.length!==2)return;ev.preventDefault();
 const mid=(ev.touches[0].clientY+ev.touches[1].clientY)/2,cur=hourHeight();
 zoomAround(mid,cur,pinch.h0*dist(ev.touches)/pinch.d0);
},{passive:false});
const endPinch=ev=>{if(pinch&&ev.touches.length<2){pinch=null;state.hourHeight=hourHeight();persist()}};
$('#days').addEventListener('touchend',endPinch);$('#days').addEventListener('touchcancel',endPinch);
let wheelSave;
$('#days').addEventListener('wheel',ev=>{
 if(!ev.ctrlKey)return;ev.preventDefault();
 const h0=hourHeight();zoomAround(ev.clientY,h0,h0*Math.exp(-ev.deltaY*0.01));
 clearTimeout(wheelSave);wheelSave=setTimeout(()=>{state.hourHeight=hourHeight();persist()},300);
},{passive:false});
if(Number.isFinite(state.hourHeight))setHourHeight(state.hourHeight);
$('#days').addEventListener('touchcancel',()=>{swipe=null;swipeMove(0)});
window.addEventListener('pointercancel',ev=>endDrag(ev,true));
window.addEventListener('keydown',ev=>{if(ev.key==='Escape'&&drag)endDrag(ev,true)});
window.addEventListener('contextmenu',ev=>{if(drag)ev.preventDefault()});
// Travel itineraries: an AI chat turns the agent's itinerary into an .ics file, which is read here,
// checked, and saved to Google. Each event keeps its UID, so importing a revised file updates it.
const tripD=$('#trip');let tripEvents=[];
const cityOf=z=>(z||'').split('/').pop().replaceAll('_',' ');
const hm2=m=>Math.floor(m/60)+' h '+String(m%60).padStart(2,'0')+' m';
const flightNo=t=>{const m=(t||'').match(/\b([A-Z]{2}|[A-Z]\d|\d[A-Z])\s?0*(\d{1,4})\b/);return m?m[1]+Number(m[2]):''};
function allCachedRows(){return Object.values(state.cache).flatMap(w=>w.events||[])}
function tripStatus(ev){
 const rows=allCachedRows();
 if(ev.uid&&rows.some(r=>r.id&&r.id.split('|')[0]===ev.uid))return 'update';
 if(ev.allDay)return rows.some(r=>r.date===ev.date&&r.title.toLowerCase()===ev.title.toLowerCase())?'duplicate':'new';
 const no=flightNo(ev.title),near=(x,y)=>Math.abs(x-y)<=5*60000;
 const same=r=>no?flightNo(r.title)===no:r.title.toLowerCase()===ev.title.toLowerCase();
 // A duplicate leaves and arrives at the same times. One that only overlaps is noted but still added.
 if(rows.some(r=>Number.isFinite(r.start)&&near(r.start,ev.start)&&near(r.end,ev.end)&&same(r)))return 'duplicate';
 const over=rows.find(r=>Number.isFinite(r.start)&&!r.date&&r.start<ev.end&&r.end>ev.start&&same(r));
 if(over){ev.overlaps=over.title;return 'overlap'}
 return 'new';
}
function renderTrip(){
 const list=$('#tripList');list.replaceChildren();
 for(const ev of tripEvents){
  const row=el('label','trip-row'),box=el('input');box.type='checkbox';box.checked=ev.pick;box.onchange=()=>{ev.pick=box.checked;tripButtons()};
  const info=el('div');info.append(el('b','',ev.title));
  if(ev.allDay)info.append(el('div','sub',format(ev.date,dayFmt)+' to '+format(add(ev.endDate,-1),dayFmt)+' · all day'));
  else{
   const a=parts(ev.start,ev.startZone),b=parts(ev.end,ev.endZone);
   info.append(el('div','sub',format(a.date,dayFmt)+' '+a.time+' '+cityOf(ev.startZone)+' → '+(b.date!==a.date?format(b.date,dayFmt)+' ':'')+b.time+' '+cityOf(ev.endZone)));
   info.append(el('div','sub','Duration '+hm2(Math.round((ev.end-ev.start)/60000))+(ev.location?' · '+ev.location:'')));
   if(ev.guessedZone)info.append(el('div','warn','Time zone worked out from the location. Check the times.'));
  }
  if(ev.status==='duplicate')info.append(el('div','warn','Looks like this is already in your calendar.'));
  if(ev.status==='update')info.append(el('div','sub','Already imported. Saving updates it.'));
  if(ev.status==='overlap')info.append(el('div','warn','Overlaps “'+ev.overlaps+'”, already in your calendar, but the times differ. Added unless you untick it.'));
  row.append(box,info);list.append(row);
 }
 const sel=$('#tripCal');sel.replaceChildren();
 for(const c of writable()){const o=el('option','',c.name);o.value=c.id;sel.append(o)}
 sel.value=state.writeTarget&&writable().some(c=>c.id===state.writeTarget)?state.writeTarget:(writable().find(c=>c.primary)||writable()[0])?.id||'';
 $('#tripCalLabel').hidden=!tripEvents.length||writable().length<2;
 tripButtons();
}
function tripButtons(){const n=tripEvents.filter(e=>e.pick).length,b=$('#tripSave');b.hidden=!tripEvents.length;b.disabled=!n||writing;b.textContent=!canWrite()?'Connect Google to save':n?'Save '+n+' here and to Google':'Save here and to Google'}
function loadICS(text){
 err(tripD,'');
 try{
  const evs=parseICS(text);
  if(!evs.length){tripEvents=[];renderTrip();err(tripD,'No events found. Check it is the whole .ics file, from BEGIN:VCALENDAR to END:VCALENDAR.');return}
  tripEvents=evs.map(ev=>{const status=tripStatus(ev);return {...ev,status,pick:status!=='duplicate'&&Number.isFinite(ev.start??0)}});
  renderTrip();
 }catch(x){tripEvents=[];renderTrip();err(tripD,'Couldn’t read that file: '+x.message)}
}
async function openTrip(){
 for(const d of ['#event','#sync'])if($(d).open)$(d).close();
 err(tripD,'');$('#icsText').value='';$('#icsFile').value='';tripEvents=[];renderTrip();tripD.showModal();
 if(!$('#promptText').textContent){try{const r=await fetch('./itinerary-prompt.txt',{cache:'no-cache'});if(!r.ok)throw 0;$('#promptText').textContent=(await r.text()).trim()}catch{$('#promptText').textContent='';err(tripD,'Couldn’t load the prompt. Check your connection and try again.')}}
}
$('#tripOpen').onclick=openTrip;
$('#helpOpen').onclick=()=>$('#help').showModal();
$('#helpGoogle').onclick=()=>{$('#help').close();openSync()};
$('#helpTrip').onclick=()=>{$('#help').close();openTrip()};$('#tripFromEvent').onclick=openTrip;
$('#copyPrompt').onclick=async()=>{
 const t=$('#promptText').textContent;if(!t)return;const b=$('#copyPrompt');
 try{await navigator.clipboard.writeText(t)}catch{const r=document.createRange();r.selectNodeContents($('#promptText'));const sel=getSelection();sel.removeAllRanges();sel.addRange(r);document.execCommand('copy');$('details.prompt').open=true}
 b.textContent='Copied';setTimeout(()=>{b.textContent='Copy prompt'},2000);
};
$('#icsFile').onchange=async e=>{const f=e.target.files?.[0];if(!f)return;if(f.size>2e6){err(tripD,'That file is too big to be an itinerary.');return}loadICS(await f.text())};
$('#icsText').oninput=()=>{const t=$('#icsText').value;if(/END:VCALENDAR|END:VEVENT/i.test(t))loadICS(t)};
$('#tripSave').onclick=async()=>{
 if(writing)return;
 if(!canWrite()){err(tripD,'Connect Google first: open the Google panel and select Connect Google.');return}
 const cal=writable().find(c=>c.id===$('#tripCal').value);if(!cal){err(tripD,'Choose a calendar you can change.');return}
 const picked=tripEvents.filter(e=>e.pick);writing=true;tripButtons();err(tripD,'Saving…');
 let done=0;const failed=[];
 for(const ev of picked){
  const uid=ev.uid||('trip-'+(flightNo(ev.title)||ev.title.replace(/\W+/g,'').slice(0,30))+'-'+(ev.allDay?ev.date:new Date(ev.start).toISOString().slice(0,16).replace(/\D/g,''))+'@papercalendar.win');
  const t=(ms,z)=>({dateTime:new Date(ms).toISOString(),...(z&&z!=='UTC'?{timeZone:z}:{})});
  const body={iCalUID:uid,summary:ev.title,location:ev.location||undefined,description:ev.description||undefined,
   start:ev.allDay?{date:ev.date}:t(ev.start,ev.startZone),end:ev.allDay?{date:ev.endDate}:t(ev.end,ev.endZone),
   ...(!ev.allDay&&ev.startZone&&ev.startZone!=='UTC'?{extendedProperties:{private:{paperCalendarZone:ev.startZone}}}:{})};
  try{const r=await gcall('calendars/'+encodeURIComponent(cal.id)+'/events/import',{method:'POST',body:JSON.stringify(body)});
   if(!r.ok)throw await calendarError(r,'Save event','');done++}
  catch(x){failed.push(ev.title+': '+x.message)}
 }
 writing=false;state.writeTarget=cal.id;persist();
 if(failed.length){err(tripD,'Saved '+done+' of '+picked.length+'. Not saved: '+failed.join('; '));tripButtons();syncWeek();return}
 tripD.close();flash('Added '+done+' to '+cal.name+'.');
 const first=picked.map(e=>e.allDay?e.date:parts(e.start,e.startZone).date).sort()[0];
 if(first)setFocus(first);syncWeek();
};
function offlineText(){const c=cache();if(!c)return 'Offline. This week hasn’t been saved on this device.';
 const d=new Date(c.checked);return 'Offline. Showing events saved '+(now()===d.toLocaleDateString('en-CA')?'':d.toLocaleDateString(undefined,{day:'numeric',month:'short'})+' ')+d.toLocaleTimeString(undefined,{hour:'2-digit',minute:'2-digit'})+'.'}
// Google sign-in runs through this site's /auth service, which keeps people connected.
// The app asks it for a fresh access token whenever the current one is missing or about to expire.
async function getToken(){
 try{
  const r=await fetch('/auth/token',{method:'POST',credentials:'same-origin',cache:'no-store',signal:AbortSignal.timeout(15000)});
  if(r.status===401){
   const why=(await r.json().catch(()=>({}))).why;
   if(state.wasConnected)syncMessage=why==='no_cookie'?'This phone or browser no longer has your Google sign-in. Connect again.':'Your Google sign-in ended. Connect again.';
   state.wasConnected=false;persist();
   session={connected:false,email:'',write:false};token='';expires=0;writeGranted=false;return false}
  if(!r.ok)throw Error(r.status===503?'Google sign-in isn’t set up on this site yet.':'Google is unavailable right now. Try again soon.');
  const j=await r.json();token=j.access_token;expires=Date.now()+j.expires_in*1000-60000;writeGranted=!!j.write;
  session={connected:true,email:j.email||'',write:!!j.write,tasks:!!j.tasks};retryDelay=15000;
  if(!state.wasConnected){state.wasConnected=true;persist()}
  if(syncMessage.startsWith('Offline')||syncMessage.startsWith('Can’t reach'))syncMessage='';
  return true
 }catch(e){
  // Couldn't reach the sign-in check (no internet, slow connection, Google or the server down).
  // That isn't a disconnection: keep the saved events and try again shortly.
  const offline=e instanceof TypeError||!navigator.onLine;
  syncMessage=offline?offlineText():state.wasConnected?'Can’t reach Google right now. You’re still connected; trying again.':e.message;
  if(state.wasConnected)retryLater();
  return false}
}
let retryDelay=15000,retryTimer=0;
// Quietly try again while the app is open; when it's in the background, wait until it's opened again.
let needRetry=false;
function retryLater(){
 needRetry=true;clearTimeout(retryTimer);
 if(document.hidden)return;
 retryTimer=setTimeout(retryNow,retryDelay);
}
async function retryNow(){
 if(document.hidden)return;
 retryDelay=Math.min(retryDelay*2,300000);needRetry=false;
 if(!session.connected){if(await getToken()){if(!state.calendars.length)await loadCalendars();else syncWeek()}else render()}
 else syncWeek()
}
const ensureToken=async()=>isAuth()||getToken();
function connectGoogle(){location.href='/auth/start'}
async function loadCalendars(){
 const prior=state.calendars, previousSelection=state.selected, epoch=syncEpoch;
 syncMessage='Loading calendar list…';syncing=true;showSync();
 try{const items=await getAll('users/me/calendarList',{maxResults:250,fields:'nextPageToken,items(id,summary,summaryOverride,primary,accessRole,selected,timeZone)'});
  if(epoch!==syncEpoch)return;
  state.calendars=items.filter(x=>x.accessRole!=='freeBusyReader'&&x.id).map(x=>({id:x.id,name:x.summaryOverride||x.summary||'Calendar',primary:x.primary===true,default:x.selected===true,canWrite:x.accessRole==='owner'||x.accessRole==='writer',tz:x.timeZone}));
  const same=prior.find(x=>x.primary)?.id===state.calendars.find(x=>x.primary)?.id&&prior.some(x=>x.primary);
  state.selected=state.calendars.filter(x=>same?previousSelection.includes(x.id):(x.primary||x.default)).map(x=>x.id);
  if(!same){state.cache={};state.writeTarget='';}
  state.demo=false;syncMessage='';syncing=false;persist();syncWeek();if($('#event').open)eventButtons()
 }catch(e){if(epoch!==syncEpoch)return;syncing=false;syncMessage=e.message;render()}
}
function showSync(){
 const force=$('#forceSync');
 force.disabled=syncing;
 force.textContent=syncing?'Syncing…':'Force sync';
 const c=$('#connect');c.disabled=syncing;
 c.textContent=session.connected?(session.tasks?'Use a different Google account':'Connect again to add Google Tasks'):'Connect Google';
 $('#refresh').disabled=!session.connected||syncing;
 $('#disconnect').disabled=(!pendingWrite&&!session.connected&&!state.calendars.length&&!Object.keys(state.cache).length);
 $('#syncState').textContent=syncMessage||(session.connected?'Connected as '+(session.email||'your Google account')+'. You stay connected on this device'+(session.write?'':', read only')+'.'+(session.tasks?(tasksNote?' '+tasksNote:''):' Google Tasks aren’t shown yet.'):Object.keys(state.cache).length?'Saved events shown. Connect Google to refresh.':'Not connected.');
 const pane=$('#calendars');pane.replaceChildren();for(const cal of state.calendars){const label=el('label','check'),i=el('input');i.type='checkbox';i.checked=state.selected.includes(cal.id);i.disabled=syncing||!session.connected;label.append(i,document.createTextNode(cal.name));pane.append(label);
  i.onchange=()=>{state.selected=state.selected.filter(x=>x!==cal.id);if(i.checked)state.selected.push(cal.id);state.cache={};persist();syncWeek()};
 }
}
function openSync(){$('#sync').showModal();showSync()}
$('#syncOpen').onclick=openSync;
async function getAll(path,q={}){
 if(!await ensureToken())throw Error(syncMessage||'Connect Google again.');
 const out=[];let page,count=0,retried=false,auth=token;
 do{if(++count>40)throw Error('Too many calendar pages. Select fewer calendars or try a different week.');
 const u=new URL('https://www.googleapis.com/calendar/v3/'+path);Object.entries({...q,...(page?{pageToken:page}:{})}).forEach(([k,v])=>u.searchParams.set(k,v));
 const r=await fetch(u,{headers:{Authorization:'Bearer '+auth},cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(20000)});
 if(r.status===401&&!retried){retried=true;token='';expires=0;if(await getToken()){auth=token;count--;continue}}
 if(!r.ok)throw await calendarError(r, path==='users/me/calendarList'?'Load calendar list':'Load events', r.status===401?'Reconnect to Google.':'');
 const json=await r.json();out.push(...(json.items||[]));page=json.nextPageToken;
 }while(page);
 return out
}
$('#connect').onclick=connectGoogle;
// Fetch one week of events from the chosen calendars.
// Weeks from first to last (their Mondays), fetched in one go per calendar.
async function fetchRange(first,last,ids){
  const q={timeMin:add(first,-1)+'T00:00:00Z',timeMax:add(last,8)+'T00:00:00Z',singleEvents:true,maxResults:2500,fields:'nextPageToken,items(id,iCalUID,originalStartTime,start,end,status,extendedProperties/private,attendees(self,responseStatus),summary,description,location,hangoutLink,conferenceData/entryPoints/entryPointType,transparency,htmlLink)'};
  const unique=new Map();for(let i=0;i<ids.length;i+=4){const batch=await Promise.all(ids.slice(i,i+4).map(async id=>({id,events:await getAll('calendars/'+encodeURIComponent(id)+'/events',q)})));
   for(const {id,events} of batch){const c=state.calendars.find(x=>x.id===id),p=c?.primary;for(const e of events){const row=googleEvent(e,id,p,c?.tz,cities);if(row&&(!unique.has(row.id)||p))unique.set(row.id,row)}}}
  if(session.tasks)for(const row of await fetchTasks(first,last))unique.set(row.id,row);
  return [...unique.values()];
}
// Google Tasks live in their own service. Google only gives a task's due date, not a time, so tasks sit in the all-day row.
let tasksNote='';
async function tasksGet(path,q={}){
 const out=[];let page,count=0;
 do{const u=new URL('https://www.googleapis.com/tasks/v1/'+path);Object.entries({...q,...(page?{pageToken:page}:{})}).forEach(([k,v])=>u.searchParams.set(k,v));
  const r=await fetch(u,{headers:{Authorization:'Bearer '+token},cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(15000)});
  if(!r.ok){const e=Error('tasks '+r.status);e.status=r.status;throw e}
  const j=await r.json();out.push(...(j.items||[]));page=j.nextPageToken}while(page&&++count<20);
 return out}
async function fetchTasks(first,last){
 try{
  const lists=await tasksGet('users/@me/lists',{maxResults:100}),rows=[],pending=[],today=now();
  for(const l of lists){
   // Unfinished tasks that are overdue or have no date stay on today's date until they're done.
   for(const t of await tasksGet('lists/'+encodeURIComponent(l.id)+'/tasks',{showCompleted:false,maxResults:100})){
    if(t.deleted||!t.title||t.status==='completed')continue;const due=t.due?t.due.slice(0,10):'';if(due&&due>=today)continue;
    pending.push({id:'carry:'+t.id,task:{list:l.id,id:t.id,title:t.title,listName:l.title,due},done:false,title:'○ '+t.title+(due?' · due '+format(due):''),busy:false,source:'Google Tasks',...(t.notes?{desc:t.notes.slice(0,2000)}:{}),...(t.webViewLink?{url:t.webViewLink}:{})})}
   const items=await tasksGet('lists/'+encodeURIComponent(l.id)+'/tasks',{dueMin:add(first,-1)+'T00:00:00Z',dueMax:add(last,8)+'T00:00:00Z',showCompleted:true,showHidden:true,maxResults:100});
   for(const t of items){if(!t.due||t.deleted||!t.title)continue;const date=t.due.slice(0,10),done=t.status==='completed';
    rows.push({id:'task:'+t.id,task:{list:l.id,id:t.id,title:t.title,listName:l.title},done,title:(done?'✓ ':'○ ')+t.title,date,endDate:add(date,1),busy:false,source:'Google Tasks',...(t.notes?{desc:t.notes.slice(0,2000)}:{}),...(t.webViewLink?{url:t.webViewLink}:{})})}
  }
  state.pendingTasks=pending;tasksNote='';return rows
 }catch(e){tasksNote=e.status===403?'Google Tasks isn’t turned on for this app yet.':'Couldn’t load Google Tasks.';return []}
}
async function setTaskDone(e,done){
 if(!await ensureToken())throw Error(syncMessage||'Connect Google again.');
 const r=await fetch('https://www.googleapis.com/tasks/v1/lists/'+encodeURIComponent(e.task.list)+'/tasks/'+encodeURIComponent(e.task.id),{method:'PATCH',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(done?{status:'completed'}:{status:'needsAction',completed:null}),signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw Error('Google Tasks didn’t save that. Try again.');
 cacheRows(rows=>rows.map(x=>x.task?.id===e.task.id?{...x,done,title:(done?'✓ ':'○ ')+x.task.title}:x));
 if(done)state.pendingTasks=(state.pendingTasks||[]).filter(x=>x.task.id!==e.task.id);
 else if(e.task.due!==undefined||(e.date&&e.date<now()))state.pendingTasks=[...(state.pendingTasks||[]).filter(x=>x.task.id!==e.task.id),{...e,id:'carry:'+e.task.id,done:false,title:'○ '+e.task.title+(e.date?' · due '+format(e.date):'')}];
 persist();render()
}
const fetchWeek=(k,ids)=>fetchRange(k,k,ids);
// The rows that belong in one week's snapshot (same window fetchWeek uses).
function inWeek(r,k){
 const lo=add(k,-1),hi=add(k,8);
 if(r.date)return r.date<hi&&(r.endDate||add(r.date,1))>lo;
 return r.start<Date.parse(hi+'T00:00:00Z')&&r.end>Date.parse(lo+'T00:00:00Z');
}
// Weeks kept on this device so the calendar can be read without internet.
const BACK=8, AHEAD=26;
const pruneCache=()=>{for(const k of Object.keys(state.cache).sort((a,b)=>state.cache[b].checked-state.cache[a].checked).slice(BACK+AHEAD+20))delete state.cache[k]};
// After the week on screen, quietly save the 8 weeks before and 26 weeks after this week to the device,
// in one request per calendar, at most every half hour.
let prefetching=false, savedAround={centre:'',at:0};
async function prefetchAround(centre,epoch){
 if(prefetching)return;
 const home=week(now());
 if(savedAround.centre===home&&Date.now()-savedAround.at<30*60000)return;
 const ids=[...state.selected];if(!ids.length||!session.connected)return;
 prefetching=true;
 try{
  const first=add(home,-7*BACK),last=add(home,7*AHEAD),rows=await fetchRange(first,last,ids);
  if(epoch!==syncEpoch)return;
  const at=Date.now();
  for(let k=first;k<=last;k=add(k,7))state.cache[k]={checked:at,events:rows.filter(r=>inWeek(r,k))};
  savedAround={centre:home,at};pruneCache();persist();render();
 }catch{}finally{prefetching=false}
}
async function syncWeek(){
 if(syncing||!session.connected)return;
 if(!await ensureToken()){render();return}
 const keep=monday, epoch=syncEpoch, ids=[...state.selected];if(!ids.length){syncMessage='Choose at least one calendar.';render();return}
 syncing=true;syncMessage='Refreshing calendar events…';render();
 try{
  const rows=await fetchWeek(keep,ids);
  if(epoch!==syncEpoch)return;
  state.cache[keep]={checked:Date.now(),events:rows};
  pruneCache();
  syncMessage='';retryDelay=15000;needRetry=false;persist();prefetchAround(keep,epoch)
 }catch(e){if(epoch!==syncEpoch)return;syncMessage=e instanceof TypeError||!navigator.onLine||e.name==='TimeoutError'?offlineText():e.message+' Saved events are still shown.';retryLater()}
 finally{if(epoch===syncEpoch){syncing=false;render();if(monday!==keep&&session.connected)syncWeek()}}
}
function clearGoogle(){syncEpoch++;state.wasConnected=false;clearTimeout(retryTimer);syncing=false;token='';expires=0;writeGranted=false;state.writePreferred=false;state.writeTarget='';state.cache={};state.pendingTasks=[];state.calendars=[];state.selected=[];syncMessage='Disconnected. Google Calendar itself was not changed.';persist();render()}
$('#disconnect').onclick=async()=>{if(writing)return;if(pendingWrite&&!confirm('One Google save is unconfirmed. Disconnecting will forget that save. Continue?'))return;pendingWrite=null;state.pendingWrite=null;try{await fetch('/auth/logout',{method:'POST',credentials:'same-origin'})}catch{}session={connected:false,email:'',write:false};clearGoogle()};$('#refresh').onclick=syncWeek;
$('#forceSync').onclick=async()=>{
 if(!session.connected||!state.selected.length){openSync();return}
 await syncWeek();
 $('#savedStatus').textContent=syncMessage;
};
document.addEventListener('visibilitychange',()=>{if(document.hidden){clearTimeout(retryTimer);return}
 if(needRetry){retryDelay=15000;retryNow()}else if(session.connected&&Date.now()-(cache()?.checked||0)>120000)syncWeek()});
setInterval(()=>{if(!document.hidden&&session.connected)syncWeek()},300000);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installPrompt=e;$('#install').hidden=false});
$('#install').onclick=async()=>{if(installPrompt){await installPrompt.prompt();installPrompt=null;$('#install').hidden=true}};
window.addEventListener('appinstalled',()=>{$('#install').hidden=true});
// When a new version of the app is deployed, its service worker takes over; reload once so the page runs the new code.
if('serviceWorker'in navigator){const hadController=!!navigator.serviceWorker.controller;let reloaded=false;
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(hadController&&!reloaded&&!drag&&!document.querySelector('dialog[open]')){reloaded=true;location.reload()}});
 navigator.serviceWorker.register('./sw.js').then(r=>{setInterval(()=>r.update().catch(()=>{}),3600000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)r.update().catch(()=>{})})}).catch(()=>{})}
addEventListener('online',()=>{retryDelay=15000;if(session.connected)syncWeek();else getToken().then(ok=>{if(ok)syncWeek();else render()})});
addEventListener('offline',()=>render());
render();
(async()=>{
 const back=new URLSearchParams(location.search).get('google');
 if(back){history.replaceState(null,'',location.pathname);if(back!=='connected')syncMessage=back==='cancelled'?'Google sign-in was cancelled.':'Google sign-in didn’t finish. Try again.'}
 if(await getToken()){if(back==='connected'||!state.calendars.length)await loadCalendars();else syncWeek()}
 else if(back&&back!=='connected')openSync();
 render();
})();
