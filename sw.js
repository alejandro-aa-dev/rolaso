const CACHE="rolaso-v0.8-2";
const FILES=["./","index.html","app.js","biblioteca.js","nube.js","manifest.json","icon-192.png","icon-512.png","apple-touch-icon.png"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:"reload"})))).then(()=>self.skipWaiting()))});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&(k.startsWith("rolaso-v")||/^ficha-espionaje-.*-nube$/.test(k))).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
// Solo borra cachés SUYAS: la estable y la copia de pruebas comparten dominio.
// Caché primero, con refresco en segundo plano. Los datos del jugador viven en IndexedDB, nunca aquí.
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(caches.match(e.request,{ignoreSearch:true}).then(hit=>{
    const net=fetch(e.request).then(r=>{if(r.ok){const k=r.clone();caches.open(CACHE).then(c=>c.put(e.request,k))}return r}).catch(()=>hit);
    return hit||net}))});
