// Guest-only opt-in offline installation. Never caches document records.
const path='/offline-sw.js';
const isOffice=worker=>worker&&new URL(worker.scriptURL).origin===location.origin&&new URL(worker.scriptURL).pathname===path;
function waitForInstall(worker,allowWaiting=false){
 return new Promise((resolve,reject)=>{
  if(!worker)return resolve();
  const finish=()=>{clearTimeout(timer);worker.removeEventListener('statechange',changed);};
  const changed=()=>{
   if(worker.state==='activated'||allowWaiting&&worker.state==='installed'){finish();resolve();}
   else if(worker.state==='redundant'){finish();reject(Error('Offline preparation failed. Previous documents and releases remain unchanged.'));}
  };
  const timer=setTimeout(()=>{finish();reject(Error('Offline preparation has not completed; check the network and available storage.'));},240000);
  worker.addEventListener('statechange',changed);changed();
 });
}
export function mountOfflinePanel(root){
 const doc=root.ownerDocument,el=(tag,value)=>{const n=doc.createElement(tag);if(value!==undefined)n.textContent=value;return n;};
 const panel=el('details');panel.className='office-guest-recovery';panel.append(el('summary','Offline access'));
 const status=el('p');status.setAttribute('aria-live','polite');
 const prepare=el('button','Prepare offline access'),reload=el('button','Reload workspace');prepare.type=reload.type='button';reload.hidden=true;
 const remove=el('button','Remove offline application cache');remove.type='button';remove.hidden=true;
 panel.append(el('p','Keep the complete guest application and local PDF compiler available without internet. Preparation downloads the release assets (approximately 90 MB). Browser storage can be evicted; native workspace backups remain important.'),status,prepare,reload,remove);
 root.append(panel);
 if(!('serviceWorker' in navigator)||!globalThis.isSecureContext){status.textContent='Offline preparation requires a supported secure browser.';prepare.disabled=true;return;}
 const sw=navigator.serviceWorker;
 async function refresh(){
  const registration=await sw.getRegistration('/');
  const active=isOffice(registration?.active),controlled=isOffice(sw.controller);
  remove.hidden=!(active||controlled||isOffice(registration?.waiting));
  prepare.textContent=active?'Check for offline release update':'Prepare offline access';
  reload.hidden=true;
  if(registration?.waiting&&isOffice(registration.waiting)){status.textContent='New offline release verified. Close other Office tabs and reopen to activate it.';return;}
  if(controlled){status.textContent='Offline release active on this device. Existing document storage is unchanged.';return;}
  if(active){status.textContent='Offline release ready. Reload the workspace to use it.';reload.hidden=false;return;}
  status.textContent='Not prepared. Internet is required for the initial download.';
 }
 reload.addEventListener('click',()=>location.reload());
 prepare.addEventListener('click',async()=>{
  prepare.disabled=true;remove.disabled=true;
  try{
   const release=await fetch('/release.json',{cache:'no-store',credentials:'omit',redirect:'error'});
   if(!release.ok)throw Error('Offline preparation is available in packaged guest releases only.');
   const info=await release.json();
   if(info.mode!=='guest-only'||info.accountActivation!==false||!info.files?.['offline-sw.js']||!/^[a-f0-9]{40}$/.test(info.sha))throw Error('No compatible guest release found.');
   const old=await sw.getRegistration('/');
   if(old&&[old.active,old.waiting,old.installing].some(w=>w&&!isOffice(w)))throw Error('Another service worker controls this origin. No registration was changed.');
   status.textContent='Preparing and verifying the complete offline release…';
   const registration=await sw.register(path,{scope:'/',updateViaCache:'none'});
   if(!registration.installing&&!registration.waiting&&registration.active)await registration.update();
   await waitForInstall(registration.installing??registration.waiting??registration.active,Boolean(registration.active));
   await refresh();
  }catch(e){status.textContent=e.message;}finally{prepare.disabled=false;remove.disabled=false;}
 });
 remove.addEventListener('click',async()=>{
  if(!navigator.onLine){status.textContent='Reconnect before removing the offline application cache.';return;}
  if(!confirm('Remove cached application files only? Your documents, drafts and history will remain in local storage. Close other Office tabs before continuing.'))return;
  prepare.disabled=remove.disabled=true;
  try{
   const registration=await sw.getRegistration('/');
   if(registration&&[registration.active,registration.waiting,registration.installing].some(w=>w&&!isOffice(w)))throw Error('Unknown registration; no cache removed.');
   if(registration)await registration.unregister();
   for(const name of await caches.keys())if(/^thiepn-office-guest-v3-[a-f0-9]{64}$/.test(name))await caches.delete(name);
   status.textContent='Offline application cache removed. Documents are unchanged. Reload the workspace while online.';reload.hidden=false;remove.hidden=true;
  }catch(e){status.textContent=e.message;}finally{prepare.disabled=remove.disabled=false;}
 });
 panel.addEventListener('toggle',()=>{if(panel.open)refresh().catch(e=>{status.textContent=e.message;});});
}
