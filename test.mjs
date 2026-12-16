import test from 'node:test';
import assert from 'node:assert/strict';
import { at,view,parts,week,googleEvent,googlePatch,movedTimes} from './core.mjs';
test('A fixed meeting moves with a day’s city, a floating meeting does not',()=>{
 const d='2026-12-08', start=at(d,'10:00','America/Lima'), end=at(d,'11:00','America/Lima');
 assert.equal(new Date(start).toISOString(),'2026-12-08T15:00:00.000Z');
 assert.equal(view({start,end},d,'America/Lima').a,600);
 assert.equal(view({start,end},'2026-12-09','Australia/Brisbane').a,60);
 assert.equal(view({date:d,a:600,b:660},d,'Australia/Brisbane').a,600);
});
test('Transport interval is projected across the date line',()=>{
 const start=Date.parse('2026-12-03T12:30:00+11:00'),end=Date.parse('2026-12-03T11:20:00-03:00');
 assert.equal((end-start)/3600000,12+50/60);
 assert.deepEqual([view({start,end},'2026-12-03','America/Santiago').a,view({start,end},'2026-12-03','America/Santiago').b],[0,680]);
});
test('DST rules use the future date, not the viewing clock',()=>{
 assert.equal(parts(at('2026-12-08','12:00','Australia/Melbourne'),'Australia/Brisbane').time,'11:00');
 assert.throws(()=>at('2026-03-08','02:30','America/New_York'),/does not exist/);
 assert.equal(new Date(at('2026-11-01','01:30','America/New_York')).toISOString(),'2026-11-01T05:30:00.000Z');
});
test('All-day uses exclusive end and declined Google events are skipped',()=>{
 const e=googleEvent({summary:'Conference',start:{date:'2026-12-08'},end:{date:'2026-12-10'},id:'abc'},'shared',false);
 assert.equal(view(e,'2026-12-09','America/Lima').b,1440);
 assert.equal(view(e,'2026-12-10','America/Lima'),null);
 assert.equal(googleEvent({attendees:[{self:true,responseStatus:'declined'}]},'shared',false),null);
 assert.equal(week('2026-12-06'),'2026-11-30');
});

import {googlePayload,confirmedGoogleEvent,saveGoogleEvent} from './core.mjs';
test('One-click save keeps 2 pm Lima as 2 pm Lima in Google',()=>{
 const z='America/Lima',d='2026-12-08';
 const p=googlePayload({title:'Client call',start:at(d,'14:00',z),end:at(d,'15:00',z),z},'flatabc123');
 assert.deepEqual(p.start,{dateTime:'2026-12-08T19:00:00.000Z',timeZone:z});
 assert.equal(confirmedGoogleEvent({...p,start:{dateTime:'2026-12-08T14:00:00-05:00'}},p),true);
 assert.equal(confirmedGoogleEvent({...p,status:'cancelled'},p),false);
});
test('Retry reconciles existing Google event without another POST',async()=>{
 const payload=googlePayload({title:'One click',start:Date.UTC(2026,11,8,19),end:Date.UTC(2026,11,8,20),z:'America/Lima'},'flatabc123');
 const actions=[];
 const found=await saveGoogleEvent({path:'calendars/demo/events',payload,retry:true,request:async (path,{method})=>{actions.push([path,method]);return Response.json(payload)}});
 assert.equal(found.id,payload.id);
 assert.deepEqual(actions,[['calendars/demo/events/flatabc123','GET']]);
});
test('New save uses a single POST and refuses mismatched confirmation',async()=>{
 const payload=googlePayload({title:'One click',start:100000,end:200000,z:'UTC'},'flatabc123');
 const actions=[];
 await assert.rejects(saveGoogleEvent({path:'calendars/demo/events',payload,retry:false,request:async (path,{method,body})=>{actions.push(method);assert.deepEqual(JSON.parse(body),payload);return Response.json({...payload,id:'other123'})}}),/did not match/);
 assert.deepEqual(actions,['POST']);
});

test('Nine on the diary page survives a Google round trip for each event city',()=>{
 const day='2026-12-08', instants=[];
 for(const z of ['America/Lima','Australia/Brisbane']){
   const payload=googlePayload({title:'Appointment',start:at(day,'09:00',z),end:at(day,'10:00',z),z},'flatabc123');
   instants.push(payload.start.dateTime);
   const imported=googleEvent(payload,'work',true);
   for(const viewer of ['Australia/Brisbane','America/Lima']){
     assert.equal(view(imported,day,viewer).a,540);
   }
 }
 assert.notEqual(instants[0],instants[1]);
 const imported=googleEvent({id:'abc',start:{dateTime:day+'T09:00:00-05:00'},end:{dateTime:day+'T10:00:00-05:00'}},'work',true);
 assert.equal(view(imported,day,'Australia/Brisbane').a,540);
});

test('Dragging a Lima event from 9:00 Wed to 14:00 Thu keeps it in Lima time',()=>{
 const z='America/Lima',ev={start:at('2026-12-09','09:00',z),end:at('2026-12-09','10:00',z),z};
 const m=movedTimes(ev,'2026-12-09',540,600,'2026-12-10',840,900);
 assert.equal(parts(m.start,z).date+' '+parts(m.start,z).time,'2026-12-10 14:00');
 assert.equal(parts(m.end,z).time,'15:00');
 const body=googlePatch({title:'Call',start:m.start,end:m.end,z});
 assert.equal(body.start.timeZone,z);assert.equal(body.end.timeZone,z);
});
test('Dragging an event with only a UTC offset shifts it by the same amount',()=>{
 const ev={start:Date.parse('2026-12-09T09:00:00+10:00'),end:Date.parse('2026-12-09T10:00:00+10:00'),offsetMinutes:600};
 const m=movedTimes(ev,'2026-12-09',540,600,'2026-12-09',570,660);
 assert.equal(m.start,Date.parse('2026-12-09T09:30:00+10:00'));assert.equal(m.end,Date.parse('2026-12-09T11:00:00+10:00'));
 assert.equal(googlePatch({title:'X',start:m.start,end:m.end}).start.timeZone,undefined);
});
import {zoneFromLocation,arrivalPlace} from './core.mjs';
test('A Gmail flight stamped with the home calendar zone shows at the airport local time',()=>{
 const e={id:'f1',iCalUID:'f1',summary:'Flight to Lima (LA 2014)',location:'Cusco CUZ',start:{dateTime:'2026-12-09T01:05:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-09T02:40:00+10:00',timeZone:'Australia/Brisbane'}};
 const row=googleEvent(e,'me',true,'Australia/Brisbane',{Cusco:'America/Lima'});
 assert.equal(row.z,'America/Lima');
 const p=parts(row.start,row.z);assert.equal(p.date+' '+p.time,'2026-12-08 10:05');
});
test('Locations: airport codes, cities and plain text',()=>{
 assert.equal(zoneFromLocation('Lima Airport (LIM)'),'America/Lima');
 assert.equal(zoneFromLocation('Lima LIM'),'America/Lima');
 assert.equal(zoneFromLocation('Brisbane BNE'),'Australia/Brisbane');
 assert.equal(zoneFromLocation('Mariscal Sucre Airport, Quito',{Quito:'America/Guayaquil'}),'America/Guayaquil');
 assert.equal(zoneFromLocation('12 Sydney Road, Melbourne VIC 3000'),'Australia/Melbourne');
 assert.equal(zoneFromLocation('Hotel La Basílica Quito',{Quito:'America/Guayaquil'}),'America/Guayaquil');
 assert.equal(zoneFromLocation('Smith and Co offices'),'');
 assert.equal(zoneFromLocation(''),'');
});
test('A zone set on purpose in Google still wins over the location',()=>{
 const e={id:'x',summary:'Call',location:'Lima LIM',start:{dateTime:'2026-12-09T09:00:00+09:00',timeZone:'Asia/Tokyo'},end:{dateTime:'2026-12-09T10:00:00+09:00',timeZone:'Asia/Tokyo'}};
 assert.equal(googleEvent(e,'me',true,'Australia/Brisbane').z,'Asia/Tokyo');
 const saved={...e,extendedProperties:{private:{paperCalendarZone:'Australia/Sydney'}}};
 assert.equal(googleEvent(saved,'me',true,'Australia/Brisbane').z,'Australia/Sydney');
});

test('An event labelled UTC shows in the calendar zone instead',()=>{
 const e={id:'u',summary:'Lunch',location:'Mezzanine Lunch Room',start:{dateTime:'2016-04-04T12:30:00+10:00',timeZone:'UTC'},end:{dateTime:'2016-04-04T13:30:00+10:00',timeZone:'UTC'}};
 const row=googleEvent(e,'me',true,'Australia/Brisbane');
 assert.equal(row.z,'Australia/Brisbane');assert.equal(parts(row.start,row.z).time,'12:30');
});

test('A video call from London is marked as floating; a flight is not',()=>{
 const call={id:'c',summary:'Board call',hangoutLink:'https://meet.google.com/x',start:{dateTime:'2026-12-09T14:00:00+00:00',timeZone:'Europe/London'},end:{dateTime:'2026-12-09T15:00:00+00:00',timeZone:'Europe/London'}};
 const row=googleEvent(call,'me',true,'Australia/Brisbane');assert.equal(row.floating,true);
 // shown on the clock of the day it is placed in: 14:00 London is 09:00 in Quito
 const v=view({...row,z:undefined},'2026-12-09','America/Guayaquil');assert.equal(v.a,540);
 const flight={id:'f',summary:'Flight',location:'Cusco CUZ',start:{dateTime:'2026-12-09T01:05:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-09T02:40:00+10:00',timeZone:'Australia/Brisbane'}};
 assert.equal(googleEvent(flight,'me',true,'Australia/Brisbane').floating,undefined);
 const stay={id:'s',summary:'Stay',location:'Hotel La Basílica Quito',start:{date:'2026-12-09'},end:{date:'2026-12-10'}};
 assert.equal(googleEvent(stay,'me',true,'Australia/Brisbane',{Quito:'America/Guayaquil'}).placeZ,'America/Guayaquil');
});

test('Flight titles give the arrival city',()=>{
 const c={Quito:'America/Guayaquil',Lima:'America/Lima'};
 assert.deepEqual(arrivalPlace('Flight to Quito (LA 2382)',c),{name:'Quito',z:'America/Guayaquil'});
 assert.deepEqual(arrivalPlace('Flight LA2382: Lima to Quito',c),{name:'Quito',z:'America/Guayaquil'});
 assert.equal(arrivalPlace('Drive to Quito',c),null);
 const e={id:'p',summary:'Flight to Panama City (CM 123)',location:'Lima LIM',start:{dateTime:'2026-12-10T13:20:00-05:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-10T16:45:00-05:00',timeZone:'Australia/Brisbane'}};
 const row=googleEvent(e,'me',true,'Australia/Brisbane',c);
 assert.equal(row.z,'America/Lima');assert.equal(row.arr.z,'America/Panama');assert.equal(parts(row.end,row.arr.z).time,'16:45');
 const same=googleEvent({...e,summary:'Flight to Lima (LA 2014)',location:'Cusco CUZ'},'me',true,'Australia/Brisbane',c);
 assert.equal(same.arr,undefined);
});
import {parseICS} from './core.mjs';
test('An itinerary .ics with a zone per airport reads as the right local times',()=>{
 const ics=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Paper Calendar//Itinerary//EN',
  'BEGIN:VEVENT','UID:QF3961-20261203@papercalendar.win','SUMMARY:Flight QF3961: Melbourne to Santiago',
  'DTSTART;TZID=Australia/Melbourne:20261203T123000','DTEND;TZID=America/Santiago:20261203T112000',
  'LOCATION:Melbourne Airport (MEL)','DESCRIPTION:Qantas\\nSeats 22D\\, 22H','END:VEVENT',
  'BEGIN:VEVENT','UID:AV1638-20261210-2@papercalendar.win','SUMMARY:Flight AV1638: Guayaquil to Galápagos',
  'DTSTART;TZID="America/Guayaquil":20261210T121000','DTEND;TZID=Pacific/Galapagos:20261210T131','5','00',
  'LOCATION:Guayaquil Airport (GYE)','END:VEVENT',
  'BEGIN:VEVENT','UID:HotelLaBasilica-20261208@papercalendar.win','SUMMARY:Stay at Hotel La Basílica',
  'DTSTART;VALUE=DATE:20261208','DTEND;VALUE=DATE:20261210','END:VEVENT','END:VCALENDAR'].join('\r\n').replace('131\r\n5\r\n00','131\r\n 500');
 const [a,b,h]=parseICS(ics);
 assert.equal(a.startZone,'Australia/Melbourne');assert.equal(a.endZone,'America/Santiago');
 assert.equal((a.end-a.start)/60000,12*60+50,'12 hrs 50 mins as the itinerary says');
 assert.equal(a.description,'Qantas\nSeats 22D, 22H');
 assert.equal(parts(b.end,'Pacific/Galapagos').time,'13:15','folded line rejoined');
 assert.equal((b.end-b.start)/60000,125);
 assert.deepEqual([h.allDay,h.date,h.endDate],[true,'2026-12-08','2026-12-10']);
});
test('Times with no zone fall back to the location; UTC times stay exact',()=>{
 const ics='BEGIN:VEVENT\nSUMMARY:X\nLOCATION:Lima Airport (LIM)\nDTSTART:20261208T132000\nDTEND:20261208T154500\nEND:VEVENT\nBEGIN:VEVENT\nSUMMARY:Y\nDTSTART:20261208T150000Z\nEND:VEVENT';
 const [x,y]=parseICS(ics);
 assert.equal(x.startZone,'America/Lima');assert.equal(x.guessedZone,true);assert.equal(parts(x.start,'America/Lima').time,'13:20');
 assert.equal(y.start,Date.parse('2026-12-08T15:00:00Z'));assert.equal(y.end-y.start,3600000);
});

test('A separate end zone on a Google event gives the arrival time',()=>{
 const e={id:'q',summary:'Flight QF3961: Melbourne to Santiago',location:'Melbourne Airport (MEL)',start:{dateTime:'2026-12-03T12:30:00+11:00',timeZone:'Australia/Melbourne'},end:{dateTime:'2026-12-03T11:20:00-03:00',timeZone:'America/Santiago'},extendedProperties:{private:{paperCalendarZone:'Australia/Melbourne'}}};
 const row=googleEvent(e,'me',true,'Australia/Brisbane');
 assert.equal(row.z,'Australia/Melbourne');assert.equal(row.arr.z,'America/Santiago');assert.equal(row.arr.name,'Santiago');
});

test('Terminals in a flight title do not upset the arrival city; descriptions are kept as text',()=>{
 assert.deepEqual(arrivalPlace('Flight QF3961: Melbourne T2 to Santiago T2',{}),{name:'Santiago',z:'America/Santiago'});
 const e={id:'q',summary:'Flight QF3961: Melbourne T2 to Santiago T2',description:'Qantas<br>Seats 22D, 22H &amp; 22E',location:'Melbourne Airport (MEL), Terminal 2',start:{dateTime:'2026-12-03T12:30:00+11:00',timeZone:'Australia/Melbourne'},end:{dateTime:'2026-12-03T11:20:00-03:00',timeZone:'America/Santiago'}};
 const row=googleEvent(e,'me',true,'Australia/Brisbane');
 assert.equal(row.z,'Australia/Melbourne');assert.equal(row.desc,'Qantas\nSeats 22D, 22H & 22E');
});

test('A flight that lands before it takes off on the clock is drawn from landing up to take-off',()=>{
 const z='Australia/Melbourne',sz='America/Santiago';
 const e={start:at('2026-12-03','12:30',z),end:at('2026-12-03','11:20',sz),z,arr:{name:'Santiago',z:sz}};
 const v=view(e,'2026-12-03','UTC');assert.deepEqual([v.a,v.b,v.reversed],[680,750,true]);
 assert.equal(view(e,'2026-12-04','UTC'),null);
 const q={start:at('2026-12-16','12:20',sz),end:at('2026-12-17','16:30','Australia/Sydney'),z:sz,arr:{name:'Sydney',z:'Australia/Sydney'}};
 const w=view(q,'2026-12-16','UTC'),x=view(q,'2026-12-17','UTC');
 assert.deepEqual([w.a,w.b,w.reversed],[740,1440,undefined]);assert.deepEqual([x.a,x.b],[0,990]);
});

test('Edits and new events: all-day dates, and a separate arrival zone',()=>{
 const p=googlePatch({title:'Galapagos',allDay:true,date:'2026-12-10',endDate:'2026-12-16'});
 assert.deepEqual(p.start,{date:'2026-12-10',dateTime:null,timeZone:null});assert.equal(p.end.date,'2026-12-16');
 const z='Australia/Melbourne',sz='America/Santiago',start=at('2026-12-03','12:30',z),end=at('2026-12-03','11:20',sz);
 const q=googlePatch({title:'QF3961',start,end,z,endZ:sz});assert.equal(q.start.timeZone,z);assert.equal(q.end.timeZone,sz);assert.equal(q.start.date,null);
 const n=googlePayload({title:'Trip',allDay:true,date:'2026-12-10',endDate:'2026-12-12'},'flatabcdef');assert.deepEqual(n.end,{date:'2026-12-12'});
 assert.throws(()=>googlePatch({title:'x',allDay:true,date:'2026-12-10',endDate:'2026-12-10'}));
});

test('A URL line in an .ics goes into the notes',()=>{
 const [h]=parseICS('BEGIN:VEVENT\nSUMMARY:Stay at Hotel La Basílica\nDTSTART;VALUE=DATE:20261208\nDTEND;VALUE=DATE:20261210\nURL:https://hotellabasilica.com\nDESCRIPTION:Check-in 14:00\nEND:VEVENT');
 assert.equal(h.description,'Check-in 14:00\nhttps://hotellabasilica.com');
});
import {findPlace,stayTimes,stayKind} from './core.mjs';
import {places} from './places.mjs';
test('Places with the same name: major city by default, country or region picks the other, otherwise ask',()=>{
 const cn=c=>({AU:'Australia',CA:'Canada',CL:'Chile',DO:'Dominican Republic',US:'United States',GB:'United Kingdom',PE:'Peru'}[c]||c);
 const s=findPlace('Sydney',places,cn);assert.equal(s.z,'Australia/Sydney');assert.equal(s.label,'Sydney, New South Wales, Australia');assert.ok(s.others.some(o=>/Canada/.test(o)));
 assert.equal(findPlace('Sydney, Canada',places,cn).z,'America/Glace_Bay');
 assert.equal(findPlace('sydney, nova scotia',places,cn).z,'America/Glace_Bay');
 assert.equal(findPlace('Santiago',places,cn).z,'America/Santiago');
 assert.equal(findPlace('Lima',places,cn).z,'America/Lima');
 assert.throws(()=>findPlace('Cambridge',places,cn),/more than one Cambridge/);
 assert.equal(findPlace('Cambridge, United Kingdom',places,cn).z,'Europe/London');
 assert.equal(findPlace('Quito',places,cn).z,'America/Guayaquil');
 assert.equal(findPlace('America/Lima',places,cn).z,'America/Lima');
});
test('Addresses: a country, state or province picks the right place; a single-zone country covers small towns',()=>{
 assert.equal(zoneFromLocation('Sydney NS, Canada'),'America/Glace_Bay');
 assert.equal(zoneFromLocation('123 George St, Sydney NSW 2000'),'Australia/Sydney');
 assert.equal(zoneFromLocation('Ollantaytambo, Peru'),'America/Lima');
 assert.equal(zoneFromLocation('London, Ontario'),'America/Toronto');
 assert.equal(zoneFromLocation('Cambridge, MA'),'America/New_York');
 assert.equal(zoneFromLocation('Perth, Scotland'),'Europe/London');
 assert.equal(zoneFromLocation('Venezuela N8-26 Manabí, Centro Histórico, 170130 Quito, Ecuador'),'America/Guayaquil');
 assert.equal(zoneFromLocation('Orange Theory gym'),'');
 assert.equal(zoneFromLocation('Board room, level 3'),'');
});

test('QF15 and AS1360 (no "Flight" in the title) are drawn on their local clocks on Friday 12 Feb',()=>{
 const qf={id:'q',summary:'QF15: Brisbane to Los Angeles',location:'Brisbane Airport, International Terminal',start:{dateTime:'2027-02-12T13:10:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2027-02-13T02:05:00+10:00',timeZone:'Australia/Brisbane'}};
 const r=googleEvent(qf,'nic',false,'Australia/Sydney');
 assert.equal(r.z,'Australia/Brisbane');assert.equal(r.arr.z,'America/Los_Angeles');
 const fri=view(r,'2027-02-12','UTC');assert.deepEqual([fri.a,fri.b,fri.reversed],[485,790,true]);
 assert.equal(view(r,'2027-02-13','UTC'),null,'nothing on Saturday 13th');
 const as={id:'a',summary:'AS1360: Los Angeles to San José del Cabo',location:'Los Angeles International Airport, Terminal 6',start:{dateTime:'2027-02-13T05:56:00+10:00',timeZone:'America/Los_Angeles'},end:{dateTime:'2027-02-13T08:29:00+10:00',timeZone:'America/Los_Angeles'}};
 const s=googleEvent(as,'nic',false,'Australia/Sydney');
 assert.equal(s.arr.z,'America/Mazatlan');
 const v=view(s,'2027-02-12','UTC');assert.deepEqual([v.a,v.b],[716,929],'11:56 to 15:29 local');
 assert.equal(arrivalPlace('Team meeting to Sydney office'),null);
});

test('Check-in and check-out times are read from a stay\'s notes',()=>{
 const villa='Villa Beltramo\n+1 541-848-7138\n\nCheck-in: Feb 12, 2027 3:00pm\nCheck-out: Feb 18, 2027 11:00am\nConfirmation number: HMREAK3AHC';
 assert.deepEqual(stayTimes(villa,'2027-02-12','2027-02-18'),{kind:'stay',in:{date:'2027-02-12',time:'15:00'},out:{date:'2027-02-18',time:'11:00'}});
 assert.deepEqual(stayTimes('Check in from 14:00. Check out by 10am.','2026-12-08','2026-12-11'),{kind:'stay',in:{date:'2026-12-08',time:'14:00'},out:{date:'2026-12-11',time:'10:00'}});
 assert.deepEqual(stayTimes('Check-in: 5 Jan 2:30 pm','2026-12-30','2027-01-07').in,{date:'2027-01-05',time:'14:30'});
 assert.equal(stayTimes('Booked through Airbnb','2027-02-12','2027-02-18'),null);
 const row=googleEvent({id:'v',summary:'Stay at Villa Beltramo',description:villa,start:{date:'2027-02-12'},end:{date:'2027-02-18'}},'nic',false,'Australia/Sydney');
 assert.equal(row.stay.in.time,'15:00');
});

test('Other languages, car hire and cruises',()=>{
 assert.deepEqual(stayTimes('Hotel Casa Gangotena\nEntrada: 15:00\nSalida: 12:00','2026-12-08','2026-12-10'),{kind:'stay',in:{date:'2026-12-08',time:'15:00'},out:{date:'2026-12-10',time:'12:00'}});
 assert.deepEqual(stayTimes('Hertz car hire\nPick-up 14 Feb 9:30am\nDrop-off 17 Feb 4pm','2027-02-14','2027-02-18'),{kind:'car',in:{date:'2027-02-14',time:'09:30'},out:{date:'2027-02-17',time:'16:00'}});
 assert.equal(stayTimes('Cruise on the Santa Cruz II\nEmbarkation 3pm\nDisembarkation 8am','2026-12-10','2026-12-15').kind,'cruise');
 assert.equal(stayKind('Stay at Villa Beltramo'),'stay');assert.equal(stayKind('Avis rental car'),'car');assert.equal(stayKind('Galapagos'),null);
});

test('a single-zone region names the zone for an unlisted town', () => {
  assert.equal(zoneFromLocation('Puerto Ayora, Galápagos, Ecuador'), 'Pacific/Galapagos');
});

test('a call you set in another zone on purpose keeps that zone; an invitation does not', () => {
  const base = {status:'confirmed',hangoutLink:'https://meet.google.com/x',start:{dateTime:'2026-12-12T09:00:00-05:00',timeZone:'America/Lima'},end:{dateTime:'2026-12-12T09:30:00-05:00',timeZone:'America/Lima'}};
  const mine = googleEvent({...base,id:'a',organizer:{self:true}},'c',true,'Australia/Brisbane');
  const invite = googleEvent({...base,id:'b',organizer:{email:'x@y.com'}},'c',true,'Australia/Brisbane');
  const homeZone = googleEvent({...base,id:'c',organizer:{self:true},start:{...base.start,timeZone:'Australia/Brisbane'}},'c',true,'Australia/Brisbane');
  assert.equal(mine.callZ, 'America/Lima');
  assert.equal(invite.callZ, undefined);
  assert.equal(homeZone.callZ, undefined);
});

test('a hotel check-out written as "15 Dec: check out by 10:30 am" lands on 15 Dec', () => {
  const s = stayTimes('Two nights.\n15 Dec: check out and be in the lobby by 10:30 am.', '2026-12-13', '2026-12-15');
  assert.deepEqual(s.out, { date: '2026-12-15', time: '10:30' });
});

test('an all-day hotel stay checks out the morning after its last day', () => {
  const s = stayTimes('Check-out 11:00', '2026-12-13', '2026-12-15');
  assert.equal(s.out.date, '2026-12-15');
});

test('check-out dates written as an ISO date or a weekday', () => {
  assert.equal(stayTimes('Check-out 2026-12-15 10:30', '2026-12-13', '2026-12-15').out.date, '2026-12-15');
  assert.equal(stayTimes('Tuesday: check out by 10:30 am', '2026-12-13', '2026-12-15').out.date, '2026-12-15');
  assert.equal(stayTimes('Check out Mon 11am', '2026-12-13', '2026-12-15').out.date, '2026-12-14');
  assert.equal(stayTimes('Check-in from 3pm, Sunday', '2026-12-13', '2026-12-15').in.date, '2026-12-13');
});
test('an event with no place moves to where you will be, like a call',()=>{
 const e=googleEvent({id:'nw',summary:'Meet at Northgate (proposed)',start:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-21T12:00:00+10:00',timeZone:'Australia/Brisbane'},organizer:{self:true},attendees:[{email:'philip@onetime.sport'},{self:true,responseStatus:'accepted'}],conferenceData:{}},'primary',true,'Australia/Brisbane');
 assert.ok(e.floating);
 assert.equal(e.z,'Australia/Brisbane');
 const c=googleEvent({id:'c',summary:'Catch up',hangoutLink:'https://meet.google.com/x',start:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-21T11:00:00+10:00',timeZone:'Australia/Brisbane'}},'primary',true,'Australia/Brisbane');
 assert.ok(c.floating);
});
test('everyone invited comes over, organiser first, rooms left out',()=>{
 const e=googleEvent({id:'p',summary:'Meet',start:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-21T12:00:00+10:00'},attendees:[{email:'philip@onetime.sport',responseStatus:'needsAction'},{email:'maxwell.ian@gmail.com',self:true,organizer:true,responseStatus:'accepted'},{email:'room@resource.calendar.google.com',resource:true}]},'primary',true,'Australia/Brisbane');
 assert.deepEqual(e.people.map(p=>[p.n,p.r]),[['maxwell.ian@gmail.com','going'],['philip@onetime.sport','no reply']]);
 assert.ok(e.people[0].o&&e.people[0].me);
});
test('call wording in the title makes a call; a meeting with a place or none does not',()=>{
 const t=(summary,location)=>googleEvent({id:'x',summary,location,start:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-21T11:00:00+10:00'}},'primary',true,'Australia/Brisbane');
 assert.ok(t('Call with Phil').floating);
 assert.ok(t('Zoom: board').floating);
 assert.ok(t('Meet at Northgate (proposed)').floating);
 assert.ok(!t('Meet at Northgate','Northgate, Brisbane').floating);
 assert.ok(!t('Call in at the bank','Queen St, Brisbane').floating);
 assert.ok(t('Board','https://zoom.us/j/1').floating);
});
test('who made the event decides how far its zone is trusted',()=>{
 const base={summary:'Meeting',start:{dateTime:'2026-12-21T10:30:00+11:00',timeZone:'Australia/Sydney'},end:{dateTime:'2026-12-21T11:30:00+11:00',timeZone:'Australia/Sydney'}};
 const g=x=>googleEvent({id:'x',...base,...x},'primary',true,'Australia/Brisbane');
 // Mine, zone set on purpose: trusted.
 // Mine and shared with someone, zone set on purpose: trusted. Mine and personal: the time typed decides (see below).
 let e=g({organizer:{self:true},attendees:[{email:'a@x'},{self:true}]});assert.equal(e.zoneFrom,'google');assert.ok(!e.zoneGuess);
 assert.ok(g({organizer:{self:true}}).wall);
 // Made by me on a shared calendar: still mine.
 e=g({organizer:{email:'abc@group.calendar.google.com'},creator:{self:true},attendees:[{email:'a@x'},{self:true}]});assert.equal(e.zoneFrom,'google');
 // An invitation: the organiser's home zone, so a guess, and who sent it is kept.
 e=g({location:'Room 4',organizer:{email:'phil@onetime.sport',displayName:'Phil'},creator:{email:'phil@onetime.sport'}});
 assert.equal(e.zoneFrom,'organiser');assert.ok(e.zoneGuess);assert.equal(e.by,'Phil');
 assert.equal(e.z,'Australia/Sydney');assert.equal(e.people[0].n,'Phil');
 // An invitation with a place the app knows: the place wins.
 e=g({location:'Northgate, Brisbane',organizer:{email:'phil@onetime.sport'}});assert.notEqual(e.zoneFrom,'organiser');
 // Gmail's own events (flights) carry the real place's zone.
 e=g({eventType:'fromGmail',organizer:{email:'unknownorganizer@calendar.google.com'}});assert.equal(e.zoneFrom,'google');assert.ok(!e.zoneGuess);
 // An invited call floats; an invited call never takes the organiser's zone on purpose.
 e=g({hangoutLink:'https://meet.google.com/x',organizer:{email:'phil@onetime.sport'}});assert.ok(e.floating);assert.ok(!e.callZ);
 e=g({hangoutLink:'https://meet.google.com/x',organizer:{self:true}});assert.equal(e.callZ,'Australia/Sydney');
});
test('an invitation can only be moved when the organiser lets guests change it',()=>{
 const g=x=>googleEvent({id:'x',summary:'M',start:{dateTime:'2026-12-21T10:30:00+10:00'},end:{dateTime:'2026-12-21T11:30:00+10:00'},organizer:{email:'phil@onetime.sport'},...x},'primary',true,'Australia/Brisbane');
 assert.ok(g({}).locked);assert.ok(!g({guestsCanModify:true}).locked);
 assert.ok(!googleEvent({id:'y',summary:'M',start:{dateTime:'2026-12-21T10:30:00+10:00'},end:{dateTime:'2026-12-21T11:30:00+10:00'},organizer:{self:true}},'primary',true,'Australia/Brisbane').locked);
});
test('a written place beats a Meet link Google added on its own',()=>{
 const e=googleEvent({id:'q',summary:'Airport check-in: QF625 and boarding passes through to Lima',location:'Qantas check-in desk, Brisbane Airport Domestic Terminal',hangoutLink:'https://meet.google.com/wpa-brwy-feb',creator:{email:'maxwell.ian@gmail.com',self:true},organizer:{email:'h437m9tebae6aehjla0knn0fmo@group.calendar.google.com',displayName:'Ian & Nic'},start:{dateTime:'2026-12-02T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-02T11:00:00+10:00',timeZone:'Australia/Brisbane'}},'primary',true,'Australia/Brisbane');
 assert.ok(!e.floating);assert.equal(e.z,'Australia/Brisbane');assert.ok(!e.locked);assert.ok(!e.zoneGuess);
 assert.equal(e.people,undefined);
});
test('declined, zero-length and broken-end events are kept, not dropped',()=>{
 const t={start:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-21T10:30:00+10:00',timeZone:'Australia/Brisbane'}};
 const z=googleEvent({id:'z',summary:'Reminder',...t},'primary',true,'Australia/Brisbane');
 assert.ok(z && z.end>z.start);
 const d=googleEvent({id:'d',summary:'Declined',...t,attendees:[{self:true,responseStatus:'declined'}]},'primary',true,'Australia/Brisbane');
 assert.ok(d.declined && d.busy===false);
 assert.equal(googleEvent({id:'c',status:'cancelled',...t},'primary',true,'Australia/Brisbane'),null);
});
test('a check-out date in the next sentence is not taken as the check-in date',()=>{
 const t=stayTimes('Check-in 15:00. 15 Dec: check out by 10:30 am.','2026-12-12','2026-12-15');
 assert.equal(t.in.date,'2026-12-12');assert.equal(t.in.time,'15:00');
 assert.equal(t.out.date,'2026-12-15');assert.equal(t.out.time,'10:30');
 const u=stayTimes('Check-in: Dec 5, 2026 1:00pm\nCheck-out: Dec 8, 2026 10:00am','2026-12-05','2026-12-08');
 assert.equal(u.in.date,'2026-12-05');assert.equal(u.out.date,'2026-12-08');assert.equal(u.out.time,'10:00');
 const v=stayTimes('Check-in opens Tuesday at 3:00 pm; checkout deadline Wednesday at noon','2026-12-15','2026-12-16');
 assert.equal(v.in.date,'2026-12-15');
});
test('a personal entry keeps the clock time written; anything shared keeps its moment',()=>{
 const g=x=>googleEvent({id:'x',summary:'Snorkel trip',creator:{self:true},organizer:{self:true},start:{dateTime:'2026-12-14T08:00:00+10:00',timeZone:'Australia/Brisbane'},end:{dateTime:'2026-12-14T12:00:00+10:00',timeZone:'Australia/Brisbane'},...x},'primary',true,'Australia/Brisbane');
 assert.ok(g({}).wall);                                       // only you, no place: written time
 assert.ok(g({location:'Casa Opuntia'}).wall);                 // a place the app can't read: same
 assert.ok(!g({location:'Puerto Ayora, Galapagos'}).floating); // a place it can read: that place
 assert.ok(!g({hangoutLink:'https://meet.google.com/a'}).wall);// a call: the agreed moment
 assert.ok(!g({attendees:[{email:'phil@x'},{self:true}]}).wall);// someone else involved: the agreed moment
 // A zone other than the calendar's, with no place: could be set on purpose or the phone's; the time typed
 // goes where the calendar clearly puts you, else stays in that zone (decided when drawn).
 assert.ok(g({start:{dateTime:'2026-12-14T08:00:00-06:00',timeZone:'Pacific/Galapagos'},end:{dateTime:'2026-12-14T09:00:00-06:00',timeZone:'Pacific/Galapagos'}}).wall);
});
test('your own entry: the place written decides, and the time typed is local to it, whatever zone Google stamped',()=>{
 const g=(loc,dt,tz,x={})=>{const e=googleEvent({id:'x',summary:'Dentist',location:loc,creator:{self:true},organizer:{self:true},start:{dateTime:dt,timeZone:tz},end:{dateTime:dt.replace('10:00','11:00'),timeZone:tz},...x},'primary',true,'Australia/Brisbane');return [e.z,parts(e.start,e.z).date,parts(e.start,e.z).time]};
 assert.deepEqual(g('Lima, Peru','2026-12-22T10:00:00+10:00','Australia/Brisbane'),['America/Lima','2026-12-22','10:00']);   // planned from home
 assert.deepEqual(g('Brisbane','2026-12-22T10:00:00-03:00','America/Santiago'),['Australia/Brisbane','2026-12-22','10:00']); // typed overseas, zone not changed
 assert.deepEqual(g('Lima, Peru','2026-12-22T10:00:00-05:00','America/Lima'),['America/Lima','2026-12-22','10:00']);        // zone set correctly
 // With someone else involved, the agreed moment stands.
 assert.deepEqual(g('Lima, Peru','2026-12-22T10:00:00+10:00','Australia/Brisbane',{attendees:[{email:'juan@x'},{self:true}]}),['America/Lima','2026-12-21','19:00']);
});
