export const dayMS=86400000;
export const add=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*dayMS).toISOString().slice(0,10);
export const week=d=>add(d,-((new Date(d+'T12:00Z').getUTCDay()+6)%7));
const fmt=new Map();
export function parts(t,z){
  if(!fmt.has(z))fmt.set(z,new Intl.DateTimeFormat('en-CA',{timeZone:z,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
  const p=Object.fromEntries(fmt.get(z).formatToParts(t).map(x=>[x.type,x.value]));
  return {date:p.year+'-'+p.month+'-'+p.day,time:p.hour+':'+p.minute,sec:p.second};
}
export const validZone=z=>{try{parts(0,z);return true}catch{return false}};
export const min=t=>Number(t.slice(0,2))*60+Number(t.slice(3,5));
export const hm=m=>m===1440?'24:00':String(m/60|0).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
export function at(d,h,z){
  const nominal=Date.parse(d+'T'+h+':00Z'),round=t=>{const p=parts(t,z);return Date.parse(p.date+'T'+p.time+':'+p.sec+'Z')};
  const offsets=new Set([nominal-dayMS,nominal,nominal+dayMS].map(t=>round(t)-t));
  const hits=[...offsets].map(o=>nominal-o).filter(t=>round(t)===nominal).sort((a,b)=>a-b);
  if(!hits.length)throw Error('That local time does not exist on this date.');
  return hits[0];
}
export function view(ev,d,z){
  if(ev.date)return d>=ev.date&&d<(ev.endDate||add(ev.date,1))?{...ev,a:ev.a??0,b:ev.b??1440,all:ev.a==null}:null;
  if(ev.z)z=ev.z;
 if(!ev.z&&ev.offsetMinutes!=null){
   const shift=ev.offsetMinutes*60000;
   return view({...ev,start:ev.start+shift,end:ev.end+shift,offsetMinutes:undefined},d,'UTC');
 }
 const lo=at(d,'00:00',z),hi=at(add(d,1),'00:00',z);
  if(ev.end<=lo||ev.start>=hi)return null;
  const a=ev.start<=lo?0:min(parts(ev.start,z).time);
  const b=ev.end>=hi?1440:min(parts(ev.end,z).time);
  return {...ev,a,b:Math.max(a+1,b)};
}
export function gaps(items,start,end,duration){
  let cursor=start,result=[];
  for(const e of items.filter(e=>e.busy!==false&&e.b>start&&e.a<end).sort((a,b)=>a.a-b.a||a.b-b.b)){
    if(e.a-cursor>=duration)result.push([cursor,e.a]); cursor=Math.max(cursor,e.b);
  }
  if(end-cursor>=duration)result.push([cursor,end]);
  return result;
}
export function googleEvent(e,cal,primary){
  if(e.status==='cancelled'||e.attendees?.some(a=>a.self&&a.responseStatus==='declined'))return null;
  const id=(e.iCalUID||cal+':'+e.id)+'|'+(e.originalStartTime?.dateTime||e.originalStartTime?.date||e.start?.dateTime||e.start?.date);
  const a={id,title:e.summary||'Busy',busy:e.transparency!=='transparent',source:'Google',url:e.htmlLink,calendar:cal,primary};
  if(e.start?.date&&e.end?.date)return {...a,date:e.start.date,endDate:e.end.date};
  const start=Date.parse(e.start?.dateTime),end=Date.parse(e.end?.dateTime);
  if(!Number.isFinite(start)||end<=start)return null;
  const zone=e.start.timeZone||e.extendedProperties?.private?.paperCalendarZone;
  if(zone&&validZone(zone))return {...a,start,end,z:zone};
  const offset=e.start.dateTime.match(/([+-])(\d{2}):(\d{2})$/);
  const offsetMinutes=offset?(offset[1]==='-'?-1:1)*(Number(offset[2])*60+Number(offset[3])):0;
  return {...a,start,end,offsetMinutes};
}
export function googlePayload({title,start,end,z},id){
  if(!/^[0-9a-v]{5,1024}$/.test(id)||!title.trim()||!validZone(z)||!Number.isFinite(start)||!Number.isFinite(end)||end<=start)throw Error('Check the title, date and local time.');
  return {id,summary:title,extendedProperties:{private:{paperCalendarZone:z}},start:{dateTime:new Date(start).toISOString(),timeZone:z},end:{dateTime:new Date(end).toISOString(),timeZone:z}};
}
export function confirmedGoogleEvent(e,p){
  return e?.status!=='cancelled'&&e?.id===p.id&&e.summary===p.summary&&Date.parse(e.start?.dateTime)===Date.parse(p.start.dateTime)&&Date.parse(e.end?.dateTime)===Date.parse(p.end.dateTime);
}
// On a retry, look up the exact ID before writing anything. A lost response may have followed a successful save.
export async function calendarError(response, operation, advice = '') {
  const codes = [];
  try {
    const { error } = await response.json();
    const reasons = [...(error.details || []), ...(error.errors || [])].map(item => item?.reason);
    for (const code of [...reasons, error.status]) {
      if (typeof code === 'string' && /^[A-Za-z][A-Za-z_0-9]{0,63}$/.test(code) && !codes.includes(code)) codes.push(code);
    }
  } catch { /* Some responses have no JSON error body. */ }
  const detail = operation + ' failed (HTTP ' + response.status + (codes.length ? ', ' + codes.join(', ') : '') + ').';
  console.warn('[Paper Calendar]', detail);
  return Error([detail, advice].filter(Boolean).join(' '));
}

export async function saveGoogleEvent({request,path,payload,retry}){
  const lookup=()=>request(path+'/'+payload.id,{method:'GET'});
  const accept=async r=>{
    const data=await r.json();
    if(!confirmedGoogleEvent(data,payload))throw Error('Google returned an event that did not match this save. Check Google before retrying.');
    return data;
  };
  if(retry){
    const r=await lookup();if(r.ok)return accept(r);
    if(r.status!==404)throw await calendarError(r, 'Check earlier save', 'Reconnect and retry without changing the event.');
  }
  const r=await request(path,{method:'POST',body:JSON.stringify(payload)});
  if(r.ok)return accept(r);
  if(r.status===409){const existing=await lookup();if(existing.ok)return accept(existing); throw await calendarError(existing, 'Check existing event', 'Retry the same event.');}
  if(r.status===401||r.status===403)throw await calendarError(r, 'Save event', 'Reconnect with write access and retry.');
  throw await calendarError(r, 'Save event', 'Google did not confirm the save. Retry the same event to check before creating another copy.');
}
