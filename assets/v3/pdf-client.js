// Per-job worker isolation, cancellation and bounded resource use.
let active=false;
export function compileLocalPdf(project,{signal,onProgress=()=>{},timeout=120000}={}){
 if(active)return Promise.reject(Error('Another local PDF compilation is active.'));
 if(signal?.aborted)return Promise.reject(new DOMException('PDF compilation cancelled.','AbortError'));
 if(!project||typeof project.source!=='string'||!project.assets||typeof project.assets!=='object')return Promise.reject(Error('Invalid publication project.'));
 return new Promise((resolve,reject)=>{
  let worker,timer,settled=false;active=true;
  const abort=()=>finish(new DOMException('PDF compilation cancelled.','AbortError'));
  function finish(error,result){
   if(settled)return;settled=true;active=false;clearTimeout(timer);signal?.removeEventListener('abort',abort);worker?.terminate();
   if(error)reject(error);else resolve(result);
  }
  try{
   worker=new Worker(new URL('/assets/v3/pdf-runtime/worker.js',location.origin),{type:'module',name:'office-local-pdf'});
   signal?.addEventListener('abort',abort,{once:true});
   timer=setTimeout(()=>finish(Error('Local PDF compilation timed out. Source documents are unchanged.')),timeout);
   worker.onmessage=({data})=>{
    if(data?.type==='progress'){onProgress(String(data.stage).slice(0,200));return;}
    if(data?.type==='error')return finish(Error(String(data.message).slice(0,2200)));
    if(data?.type==='result'&&data.bytes instanceof Uint8Array&&data.bytes.length>=100&&data.bytes.length<=64000000&&new TextDecoder().decode(data.bytes.subarray(0,5))==='%PDF-')return finish(null,data.bytes);
    finish(Error('Unexpected PDF compiler response.'));
   };
   worker.onerror=()=>finish(Error('Local PDF compiler unavailable. Try Typst ZIP or Print / Save PDF.'));
   worker.onmessageerror=()=>finish(Error('Invalid local compiler response.'));
   const images=Object.entries(project.assets).map(([path,bytes])=>{if(!(bytes instanceof Uint8Array))throw Error('Invalid image bytes.');return {path,bytes:bytes.slice()};});
   worker.postMessage({type:'compile',source:project.source,images},images.map(i=>i.bytes.buffer));
   if(signal?.aborted)abort();
  }catch(e){finish(e);}
 });
}
export function attachPdfDownload({start,cancel,status,makeProject,download}){
 let job=null;
 cancel.disabled=true;
 cancel.addEventListener('click',()=>job?.abort());
 start.addEventListener('click',async()=>{
  if(job)return;const controller=new AbortController();job=controller;start.disabled=true;cancel.disabled=false;
  try{
   status.textContent='Preparing publication…';const project=await makeProject();
   if(controller.signal.aborted)throw new DOMException('PDF compilation cancelled.','AbortError');
   const bytes=await compileLocalPdf(project,{signal:controller.signal,onProgress:message=>{status.textContent=message;}});
   if(controller.signal.aborted)return;
   await download(bytes,project);status.textContent='PDF exported locally.'+(project.warnings?.length?' '+project.warnings.join(' · '):'');
  }catch(e){status.textContent=e.name==='AbortError'?'PDF compilation cancelled. Documents are unchanged.':e.message;}
  finally{if(job===controller){job=null;start.disabled=false;cancel.disabled=true;}}
 });
 return {cancel(){job?.abort();}};
}
