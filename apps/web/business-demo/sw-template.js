// Generated immutable, static-only offline shell. Never cache any ledger, token, backup or API response.
const scope = new URL(self.registration.scope);
const paths = new Map(ASSETS.map(([name,hash])=>[new URL(name,scope).href,hash]));
const cacheName = 'vyaj-demo-shell-v1:'+scope.href+':'+BUILD;
const sha=async response=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await response.arrayBuffer())),x=>x.toString(16).padStart(2,'0')).join('');
self.addEventListener('install',event=>event.waitUntil((async()=>{
 const cache=await caches.open(cacheName);
 try{
  // Explicit same-origin no-store fetch; reject redirects, partial deployments and mismatched bytes.
  for(const [url,hash] of paths){
   const response=await fetch(url,{cache:'no-store',credentials:'omit',redirect:'error'});
   if(!response.ok||response.redirected||await sha(response.clone())!==hash)throw Error('SHELL_ASSET_INTEGRITY');
   await cache.put(url,response);
  }
 }catch(e){await caches.delete(cacheName);throw e;}
 // No skipWaiting: incompatible old/new UI must never mix during an open ledger session.
})()));
// No clients.claim and no automatic cleanup of old caches in this candidate.
self.addEventListener('fetch',event=>{
 const request=event.request,url=new URL(request.url);
 if(request.method!=='GET'||url.origin!==scope.origin)return;
 let key=url.href;
 if(request.mode==='navigate'&&['','?secure=1'].includes(url.search)&&(url.pathname===scope.pathname||url.pathname===new URL('index.html',scope).pathname))key=new URL('index.html',scope).href;
 if(!paths.has(key))return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName),response=await cache.match(key);
  if(response&&await sha(response.clone())===paths.get(key))return response;
  // Fail closed, rather than mix unverified network bytes with another build.
  return new Response('Offline shell unavailable. Close all app windows and reinstall verified shell.',{status:503,headers:{'Content-Type':'text/plain','Cache-Control':'no-store'}});
 })());
});
