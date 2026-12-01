// Pure measured-fragment planner. No DOM, editor transactions, or saved layout widgets.
// Measurements use integer millipoints. The browser measurement adapter is separate.
const whole=v=>Number.isSafeInteger(v)&&v>=0;
function positive(v){return whole(v)&&v>0;}
function geometry(g){
 if(!g||!positive(g.width)||!positive(g.height)||!['top','right','bottom','left'].every(k=>whole(g[k]))||g.top+g.bottom>=g.height||g.left+g.right>=g.width)throw Error('Invalid page geometry.');
 return {...g};
}
export function planMeasuredPages({sections,blocks,maxPages=1000,initialUsed=0}){
 if(!Array.isArray(sections)||!sections.length||!Array.isArray(blocks)||!positive(maxPages)||maxPages>10000||!whole(initialUsed))throw Error('Invalid planner inputs.');
 const geometries=new Map();for(const section of sections){if(typeof section.id!=='string'||geometries.has(section.id))throw Error('Invalid section id.');geometries.set(section.id,geometry(section.geometry));}
 const ids=new Set(),notes=new Set(),pages=[],diagnostics=[];let page=null;
 const make=sectionId=>{
  if(pages.length>=maxPages)throw Error('Page limit exceeded.');
  const g=geometries.get(sectionId);if(!g)throw Error('Unknown section.');
  page={sectionId,number:pages.length+1,geometry:{...g},fragments:[],footnotes:[],bodyHeight:pages.length===0?initialUsed:0,noteHeight:0};
  pages.push(page);return page;
 };
 const capacity=p=>p.geometry.height-p.geometry.top-p.geometry.bottom;
 const available=p=>capacity(p)-p.bodyHeight-p.noteHeight;
 const occupied=p=>p.fragments.length>0||p.bodyHeight>0||p.noteHeight>0;
 const newIfNeeded=sectionId=>{if(!page||page.sectionId!==sectionId)make(sectionId);};
 for(const b of blocks){
  if(typeof b.id!=='string'||!b.id||ids.has(b.id)||!geometries.has(b.sectionId))throw Error('Invalid measured block.');
  ids.add(b.id);newIfNeeded(b.sectionId);
  if(b.kind==='break'){make(b.sectionId);continue;}
  if(!Array.isArray(b.units)||!b.units.length||b.units.length>100000)throw Error('Invalid fragment units.');
  const repeated=b.repeatHeaderHeight??0,orphan=b.orphanLines??1,widow=b.widowLines??1;
  if(!positive(orphan)||!positive(widow)||orphan>6||widow>6)throw Error('Invalid widow/orphan setting.');
  const minimum=b.minimumFirstUnits??1;if(!positive(minimum)||minimum>b.units.length)throw Error('Invalid initial fragment minimum.');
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
   if(end<b.units.length){
    if(b.atomic||(start===0&&end-start<orphan&&occupied(page))){end=start;body=header;noteHeight=0;}
    else if(b.units.length-end<widow&&end-start>Math.max(orphan,widow)){
     const shift=widow-(b.units.length-end);
     if(end-start-shift>=orphan)for(let i=0;i<shift;i++){end--;body-=b.units[end].height;noteHeight-=(b.units[end].notes??[]).reduce((s,n)=>s+n.height,0);}
    }
   }
   // The entire repeated header and the first body group must remain together.
   if(b.minimumFirstUnits!==undefined&&start===0&&end<minimum){
    if(occupied(page)){make(b.sectionId);continue;}
    end=minimum;body=header;noteHeight=0;
    for(const u of b.units.slice(start,end)){body+=u.height;noteHeight+=(u.notes??[]).reduce((s,n)=>s+n.height,0);}
    if(body+noteHeight>available(page))diagnostics.push({severity:'error',code:'oversized-fragment',blockId:b.id,from:start,to:end,page:page.number});
   }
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

// Adapter from the existing editor's measured CSS pixels to integer millipoints.
// A partial first page is accounted for; no canonical nodes are split.
export function planEditorParagraph(lines,used,capacity,tolerance,maxPages,{widowLines=2,orphanLines=2,keepTogether=false}={}){
 const mpt=v=>Math.max(0,Math.round(v*750));
 if(!Number.isFinite(used)||used<0||!Number.isFinite(capacity)||capacity<=0||!Number.isFinite(tolerance)||tolerance<0||!Array.isArray(lines)||!lines.length||lines.some(l=>!Number.isFinite(l.h)||l.h<=0))throw Error('Invalid measured editor paragraph.');
 return planMeasuredPages({sections:[{id:'current',geometry:{width:1,height:mpt(capacity+tolerance),top:0,bottom:0,left:0,right:0}}],blocks:[{id:'paragraph',sectionId:'current',units:lines.map(l=>({height:mpt(l.h),notes:(l.notes??[]).map(n=>({id:n.id,height:mpt(n.height)}))})),widowLines,orphanLines,atomic:keepTogether&&lines.reduce((n,l)=>n+l.h+(l.notes??[]).reduce((s,n)=>s+n.height,0),0)<=capacity+tolerance}],maxPages,initialUsed:mpt(used)});
}

export function planEditorTable(groups,headerHeight,firstBodyIndex,used,capacity,tolerance,maxPages){
 const mpt=v=>Math.max(0,Math.round(v*750));
 if(!Number.isFinite(used)||used<0||!Number.isFinite(capacity)||capacity<=0||!Number.isFinite(tolerance)||tolerance<0||!Number.isFinite(headerHeight)||headerHeight<0||!Array.isArray(groups)||!groups.length||groups.some(g=>!Number.isFinite(g.h)||g.h<=0)||!Number.isInteger(firstBodyIndex)||firstBodyIndex>=groups.length||firstBodyIndex< -1)throw Error('Invalid measured editor table.');
 return planMeasuredPages({sections:[{id:'current',geometry:{width:1,height:mpt(capacity+tolerance),top:0,bottom:0,left:0,right:0}}],blocks:[{id:'table',sectionId:'current',units:groups.map(g=>({height:mpt(g.h)})),repeatHeaderHeight:mpt(headerHeight),minimumFirstUnits:Math.max(1,firstBodyIndex+1)}],initialUsed:mpt(used),maxPages});
}
