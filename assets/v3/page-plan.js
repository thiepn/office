// Pure measured-fragment planner. No DOM, editor transactions, or saved layout widgets.
// Measurements use integer millipoints. The browser measurement adapter is separate.
const whole=v=>Number.isSafeInteger(v)&&v>=0;
function positive(v){return whole(v)&&v>0;}
function geometry(g){
 if(!g||!positive(g.width)||!positive(g.height)||!['top','right','bottom','left'].every(k=>whole(g[k]))||g.top+g.bottom>=g.height||g.left+g.right>=g.width)throw Error('Invalid page geometry.');
 return {...g};
}
export function planMeasuredPages({sections,blocks,maxPages=1000}){
 if(!Array.isArray(sections)||!sections.length||!Array.isArray(blocks)||!positive(maxPages)||maxPages>10000)throw Error('Invalid planner inputs.');
 const geometries=new Map();for(const section of sections){if(typeof section.id!=='string'||geometries.has(section.id))throw Error('Invalid section id.');geometries.set(section.id,geometry(section.geometry));}
 const ids=new Set(),notes=new Set(),pages=[],diagnostics=[];let page=null;
 const make=sectionId=>{
  if(pages.length>=maxPages)throw Error('Page limit exceeded.');
  const g=geometries.get(sectionId);if(!g)throw Error('Unknown section.');
  page={sectionId,number:pages.length+1,geometry:{...g},fragments:[],footnotes:[],bodyHeight:0,noteHeight:0};
  pages.push(page);return page;
 };
 const capacity=p=>p.geometry.height-p.geometry.top-p.geometry.bottom;
 const available=p=>capacity(p)-p.bodyHeight-p.noteHeight;
 const occupied=p=>p.fragments.length>0;
 const newIfNeeded=sectionId=>{if(!page||page.sectionId!==sectionId)make(sectionId);};
 for(const b of blocks){
  if(typeof b.id!=='string'||!b.id||ids.has(b.id)||!geometries.has(b.sectionId))throw Error('Invalid measured block.');
  ids.add(b.id);newIfNeeded(b.sectionId);
  if(b.kind==='break'){make(b.sectionId);continue;}
  if(!Array.isArray(b.units)||!b.units.length||b.units.length>100000)throw Error('Invalid fragment units.');
  const repeated=b.repeatHeaderHeight??0;
  if(!whole(repeated))throw Error('Invalid repeated header height.');
  for(let i=0;i<b.units.length;i++){
   const unit=b.units[i];
   if(!whole(unit.height)||!Array.isArray(unit.notes??[]))throw Error('Invalid unit measurement.');
   for(const n of unit.notes??[]){if(typeof n.id!=='string'||notes.has(n.id)||!positive(n.height))throw Error('Invalid or duplicate note.');notes.add(n.id);}
  }
  let start=0;
  while(start<b.units.length){
   const header=start>0?repeated:0;
   let end=start,body=header,noteHeight=0;
   while(end<b.units.length){
    const u=b.units[end],nextNote=(u.notes??[]).reduce((s,n)=>s+n.height,0);
    if(body+noteHeight+u.height+nextNote>available(page))break;
    body+=u.height;noteHeight+=nextNote;end++;
   }
   // An atomic block is either placed in full or reported as oversized.
   // Measured paragraph line units and table row groups are already indivisible.
   if(b.atomic&&end<b.units.length){end=start;body=header;noteHeight=0;}
   if(end===start&&occupied(page)){make(b.sectionId);continue;}
   if(end===start){
    end=b.atomic?b.units.length:start+1;
    body=header;noteHeight=0;
    for(const u of b.units.slice(start,end)){body+=u.height;noteHeight+=(u.notes??[]).reduce((s,n)=>s+n.height,0);}
    diagnostics.push({severity:'error',code:'oversized-fragment',blockId:b.id,from:start,to:end,page:page.number});
   }
   page.fragments.push({blockId:b.id,from:start,to:end,repeatHeaderHeight:header});
   page.bodyHeight+=body;page.noteHeight+=noteHeight;
   for(const u of b.units.slice(start,end))for(const n of u.notes??[])page.footnotes.push({...n,blockId:b.id});
   start=end;if(start<b.units.length)make(b.sectionId);
  }
 }
 if(!pages.length)make(sections[0].id);
 return {pages,diagnostics};
}
