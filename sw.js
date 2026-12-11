const CACHE='flat-calendar-shell-v59', FILES=['./','./index.html','./style.css','./app.mjs','./core.mjs','./airports.mjs','./places.mjs','./itinerary-prompt.txt','./manifest.webmanifest','./icon.svg','./icon-192.png','./icon-512.png',"./assets/fonts/font-5.ttf","./assets/fonts/font-7.ttf","./assets/fonts/font-12.ttf","./assets/calendar/icons/add.svg","./assets/calendar/icons/chevron-back.svg","./assets/calendar/icons/chevron-forward.svg","./assets/calendar/icons/close.svg"];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('flat-calendar-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==self.location.origin||u.pathname.startsWith('/auth/'))return;
 if(e.request.mode==='navigate')e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match('./index.html'))));
 else if(FILES.some(f=>new URL(f,self.location.href).href===u.href))e.respondWith(fetch(e.request).catch(()=>caches.open(CACHE).then(c=>c.match(e.request))));
});
