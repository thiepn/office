import {test,expect} from '@playwright/test';
test('V3 additive upgrade retains original V2 records and deduplicates migration assets',async({page})=>{
 await page.goto('/');
 const result=await page.evaluate(async()=>{
  const {openLegacyOffice}=await import('/assets/store.js');
  const {PAGE_DEFAULTS}=await import('/assets/page-format.js');
  const {openV3Database}=await import('/assets/v3/database.js');
  const {canonicalJSON}=await import('/assets/v3/legacy-bridge.js');
  const name='office-v3-migration-'+crypto.randomUUID();const store=await openLegacyOffice(name);
  const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP1sAAAAASUVORK5CYII=';
  const rich={version:2,originalMarkdown:'original',page:{...PAGE_DEFAULTS},content:{type:'doc',content:[{type:'paragraph',content:[{type:'text',text:'Mathematics 수학'}]},{type:'officeImage',attrs:{src:png,alt:'Figure',width:120}}]}};
  const first=await store.add('First','original',rich);
  const saved=await store.save(first.id,first.revision,{title:'Revised',library:{folder:'Notes',starred:true}});
  const second=await store.add('Second','original',rich);store.db.close();
  // Existing app connection must close on versionchange.
  const db=await openV3Database(name);
  const a=await db.migrateLegacy(saved.id),b=await db.migrateLegacy(second.id),again=await db.migrateLegacy(saved.id);
  const recovered=await db.recover(saved.id),source=await db.legacy(saved.id);
  const count=await new Promise((resolve,reject)=>{const r=db.db.transaction('v3Assets').objectStore('v3Assets').count();r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  db.close();
  return {a:a.created,b:b.created,again:again.created,count,equal:canonicalJSON(saved)===canonicalJSON(recovered)&&canonicalJSON(saved)===canonicalJSON(source)};
 });
 expect(result).toEqual({a:true,b:true,again:false,count:1,equal:true});
});
