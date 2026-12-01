// The exact immutable release asset hashes and policies are embedded by the
// guest release packager. No arbitrary request is ever inserted in this cache.
const release=self.__OFFICE_OFFLINE_RELEASE__;
const cacheName='thiepn-office-guest-v3-'+release.identity;
const assets=new Map(Object.entries(release.assets));
const hex=bytes=>Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
async function checked(path){
 const expected=assets.get(path);
 if(!expected)throw Error('Path is not a guest release asset.');
 const response=await fetch(new URL(path,self.location.origin),{cache:'no-store',credentials:'omit',redirect:'error'});
 if(!response.ok||new URL(response.url).origin!==self.location.origin)throw Error('Offline release download failed: '+path);
 const copy=response.clone(),bytes=await response.arrayBuffer();
 if(hex(await crypto.subtle.digest('SHA-256',bytes))!==expected.sha256)throw Error('Offline release integrity mismatch: '+path);
 if(expected.csp&&response.headers.get('Content-Security-Policy')!==expected.csp)throw Error('Offline release security header mismatch: '+path);
 return copy;
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
 try{
  const cache=await caches.open(cacheName);
  for(const path of assets.keys())await cache.put(new URL(path,self.location.origin),await checked(path));
 }catch(e){await caches.delete(cacheName);throw e;}
 // Do not skipWaiting or claim already-open tabs: avoid mixing releases.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
 for(const key of await caches.keys())if(key!==cacheName&&/^thiepn-office-guest-v3-[a-f0-9]{64}$/.test(key))await caches.delete(key);
})()));
self.addEventListener('fetch',event=>{
 const request=event.request,u=new URL(request.url);
 if(request.method!=='GET'||u.origin!==self.location.origin)return;
 // Authentication callbacks, unknown URLs, POSTs and API calls are never cached.
 // Query strings are ignored only for the three canonical guest navigation routes.
 if(u.search&&!(request.mode==='navigate'&&['/','/docs/','/recovery/'].includes(u.pathname)))return;
 if(!assets.has(u.pathname))return;
 event.respondWith((async()=>{
  const cache=await caches.open(cacheName),key=new URL(u.pathname,self.location.origin);
  const cached=await cache.match(key);if(cached)return cached;
  // Partial browser eviction must not mix an old cached application with new assets.
  const response=await checked(u.pathname);await cache.put(key,response.clone());return response;
 })());
});
