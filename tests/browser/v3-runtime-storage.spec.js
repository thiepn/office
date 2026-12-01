import {test,expect} from '@playwright/test';
test('native guest runtime saves, recovers, and preserves legacy originals across reload',async({page})=>{
 await page.goto('/');
 const data=await page.evaluate(async()=>{
  const {openLegacyOffice,openOffice}=await import('/assets/store.js');
  const {openV3Database}=await import('/assets/v3/database.js');
  const {canonicalJSON}=await import('/assets/v3/legacy-bridge.js');
  const name='office-v3-runtime-'+crypto.randomUUID();
  const old=await openLegacyOffice(name);
  const original=await old.add('Legacy document','Original source');
  const before=await old.save(original.id,0,{body:'Second source'});old.db.close();
  const v3=await openV3Database(name);
  const read=await v3.get(before.id);
  const next=await v3.save(before.id,1,{body:'Native edit'});
  const stored=await v3.readBundle(before.id);
  const preserved=await v3.legacy(before.id);
  const newDoc=await v3.add('Native document','Native content');
  const nativeNew=await v3.readBundle(newDoc.id);
  const current=await v3.get(before.id);
  let collision=false;try{await v3.restore([before]);}catch(e){collision=/existing document ID/.test(e.message);}
  const rows=await v3.list();v3.close();
  const reopened=await openV3Database(name);const after=await reopened.get(before.id);reopened.close();
  return {read:canonicalJSON(read)===canonicalJSON(before),preserved:canonicalJSON(preserved)===canonicalJSON(before),encoding:stored.document.encoding,newEncoding:nativeNew.document.encoding,revision:next.revision,history:next.history.map(h=>h.body),current:canonicalJSON(current)===canonicalJSON(after),collision,count:rows.length};
 });
 expect(data).toEqual({read:true,preserved:true,encoding:'office-native-3',newEncoding:'office-native-3',revision:2,history:['Original source','Second source'],current:true,collision:true,count:2});
});
test('ordinary editor saves into the V3 native profile and reloads exact text',async({page})=>{
 await page.goto('/?legacy=1');
 await page.getByRole('button',{name:'New document'}).click();
 const body=page.getByLabel('Document (Markdown)');
 await body.fill('Native guest runtime: 수학');
 await expect(page.getByRole('status')).toHaveText('Saved locally');
 const id=new URL(page.url()).searchParams.get('id');
 const persisted=await page.evaluate(async id=>{
  const {openOffice}=await import('/assets/store.js');const s=await openOffice();
  try{const b=await s.readBundle(id);return {encoding:b.document.encoding,body:b.document.originalMarkdown,profile:b.document.profile};}finally{s.db.close();}
 },id);
 expect(persisted).toEqual({encoding:'office-native-3',body:'Native guest runtime: 수학',profile:'markdown'});
 await page.reload();await expect(body).toHaveValue('Native guest runtime: 수학');
});
