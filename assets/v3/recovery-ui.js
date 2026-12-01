import {openRecoveryReader} from './recovery-reader.js';
import {createWorkspaceArchive} from './workspace-archive.js';
const root=document.querySelector('#recovery'),status=document.querySelector('#recovery-status');
const element=(tag,value)=>{const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;};
function saveFile(blob,name){
 const url=URL.createObjectURL(blob),a=element('a');
 a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function saveJSON(value,name){saveFile(new Blob([JSON.stringify(value,null,2)],{type:'application/json'}),name+'.json');}
function action(label,fn){const b=element('button',label);b.type='button';b.addEventListener('click',async()=>{b.disabled=true;try{await fn();status.textContent='Recovery file exported. No stored records were changed.';}catch(e){status.textContent=e.message;}finally{b.disabled=false;}});return b;}
function section(title,keys,kind,reader){
 const area=element('section');area.className='office-recovery-section';area.append(element('h2',title));
 if(!keys.length){area.append(element('p','No records.'));return area;}
 for(const id of keys){
  const row=element('div');row.className='office-recovery-row';row.append(element('strong',String(id)));
  if(kind==='draft')row.append(action('Export recovery draft',async()=>saveJSON(await reader.draft(id),'office-draft-'+id)));
  else row.append(action('Export verified compatibility record',async()=>{
   const value=kind==='legacy'?await reader.original(id):await reader.current(id);
   saveJSON(await reader.compatibilityBackup(value),'office-recovery-'+id+'-'+kind);
  }));
  area.append(row);
 }
 return area;
}
try{
 const reader=await openRecoveryReader(),inventory=await reader.inventory();
 status.textContent='Read-only recovery reader · database version '+reader.db.version;
 root.append(action('Export native workspace ZIP',async()=>saveFile(new Blob([await createWorkspaceArchive(await reader.snapshotWorkspace())],{type:'application/zip'}),'office-native-recovery.zip')));
 root.append(section('Current native documents',inventory.native,'native',reader),section('Protected original documents',inventory.legacy,'legacy',reader),section('Unsaved recovery drafts',inventory.drafts,'draft',reader));
 window.addEventListener('pagehide',()=>reader.close(),{once:true});
}catch(e){status.textContent=e.message;}
