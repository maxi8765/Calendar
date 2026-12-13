const CACHE='flat-calendar-shell-v83', FILES=['./','./index.html','./style.css','./app.mjs','./src/dom.mjs','./src/store.mjs','./src/places-ui.mjs','./src/render.mjs','./src/event-form.mjs','./src/detail.mjs','./src/google.mjs','./src/gestures.mjs','./src/itinerary.mjs','./src/sync-panel.mjs','./whitepaper.html','./about.html','./privacy.html','./core.mjs','./airports.mjs','./places.mjs','./itinerary-prompt.txt','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png',"./assets/fonts/font-5.ttf","./assets/fonts/font-7.ttf","./assets/fonts/font-12.ttf","./assets/calendar/icons/add.svg","./assets/calendar/icons/chevron-back.svg","./assets/calendar/icons/chevron-forward.svg","./assets/calendar/icons/close.svg"];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('flat-calendar-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Network first, but on a slow connection fall back to the saved copy after 3 seconds so the app still opens.
function fresh(req,saved){
 return caches.open(CACHE).then(c=>{
  const net=fetch(req).then(r=>{if(r.ok)c.put(saved,r.clone());return r});
  const late=new Promise(ok=>setTimeout(ok,3000)).then(()=>c.match(saved)).then(r=>r||net);
  return Promise.race([net.catch(()=>c.match(saved).then(r=>r||Promise.reject())),late]);
 });
}
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/auth/'))return;
 if(e.request.mode==='navigate')e.respondWith(fresh(e.request,'./index.html'));
 else if(FILES.some(f=>new URL(f,self.location.href).href===u.href))e.respondWith(fresh(e.request,e.request));
});
