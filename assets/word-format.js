// Bounded, local OOXML interchange. No remote service, macros or silent removal of unsupported content.
import {validateRich,safeLink} from './rich-format.js';
import {blockStylePreset,defaultLinkedStyles,paragraphPreset,characterPreset,validateLinkedStyles} from './v3/paragraph-presets.js';
import {PAGE_DEFAULTS,HIGHLIGHTS,imageBytes,imageSource,validImage,V2_FONT_NAMES,validPointSize,validColor,colorCSS,validParagraphValue,footnoteIndex,validateSection,SECTION_LIMIT} from './page-format.js';
import {DEFAULT_LAYOUT,validateLayout,FONTS,SIZES,COLORS,SPACING,ALIGN} from './authoring-format.js';
const W='http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const R='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG='http://schemas.openxmlformats.org/package/2006/relationships';
const WP='http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing',A='http://schemas.openxmlformats.org/drawingml/2006/main',PIC='http://schemas.openxmlformats.org/drawingml/2006/picture';
const utf=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true});
const MAX=12000000,EXPANDED=24000000;
const fail=m=>{throw Error('Word interchange: '+m);};
const esc=v=>String(v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&apos;');
const xml=s=>'<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s;
const crcTable=Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
export function crc32(bytes){let n=0xffffffff;for(const b of bytes)n=crcTable[(n^b)&255]^(n>>>8);return (n^0xffffffff)>>>0;}
function bytes(n,write){const a=new Uint8Array(n);write(new DataView(a.buffer));return a;}
function concat(parts,limit=EXPANDED){const size=parts.reduce((s,p)=>s+p.length,0);if(size>limit)fail('Package too large.');const out=new Uint8Array(size);let at=0;for(const p of parts){out.set(p,at);at+=p.length;}return out;}
export function zipStore(files,{expanded=EXPANDED}={}){
 const local=[],central=[];let offset=0;
 for(const [name,value] of Object.entries(files)){
  const n=utf.encode(name),data=typeof value==='string'?utf.encode(value):value,crc=crc32(data);
  const h=bytes(30,d=>{d.setUint32(0,0x04034b50,true);d.setUint16(4,20,true);d.setUint16(6,0x800,true);d.setUint16(12,33,true);d.setUint32(14,crc,true);d.setUint32(18,data.length,true);d.setUint32(22,data.length,true);d.setUint16(26,n.length,true);});
  const c=bytes(46,d=>{d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(8,0x800,true);d.setUint16(14,33,true);d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,n.length,true);d.setUint32(42,offset,true);});
  local.push(h,n,data);central.push(c,n);offset+=h.length+n.length+data.length;
 }
 const c=concat(central,expanded),count=Object.keys(files).length;
 const end=bytes(22,d=>{d.setUint32(0,0x06054b50,true);d.setUint16(8,count,true);d.setUint16(10,count,true);d.setUint32(12,c.length,true);d.setUint32(16,offset,true);});
 return concat([...local,c,end],expanded);
}
export async function readWordPackage(input,{max=MAX,expanded=EXPANDED,maxEntries=256}={}){
 if(!(input instanceof Uint8Array)||input.length<22||input.length>max)fail('Invalid or oversized ZIP.');
 const d=new DataView(input.buffer,input.byteOffset,input.byteLength),u16=i=>d.getUint16(i,true),u32=i=>d.getUint32(i,true);
 let end=-1;for(let i=input.length-22;i>=Math.max(0,input.length-65557);i--)if(u32(i)===0x06054b50&&i+22+u16(i+20)===input.length){end=i;break;}
 if(end<0||u16(end+4)||u16(end+6)||u16(end+8)!==u16(end+10))fail('Unsupported ZIP directory.');
 const count=u16(end+10),size=u32(end+12),start=u32(end+16);
 if(count>maxEntries||start+size!==end)fail('Invalid ZIP directory.');
 const entries=new Map();let p=start,total=0;
 for(let i=0;i<count;i++){
  if(p+46>end||u32(p)!==0x02014b50)fail('Malformed ZIP entry.');
  const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),compressed=u32(p+20),length=u32(p+24),nl=u16(p+28),extra=u16(p+30),comment=u16(p+32),off=u32(p+42);
  if((flags&1)||![0,8].includes(method)||p+46+nl+extra+comment>end||off+30>start||(total+=length)>expanded||length>max)fail('Unsupported or oversized ZIP entry.');
  const name=dec.decode(input.subarray(p+46,p+46+nl));
  if(!name||name.startsWith('/')||name.includes('\\')||name.split('/').includes('..')||entries.has(name)||u32(off)!==0x04034b50||u16(off+8)!==method||u16(off+6)&1)fail('Unsafe ZIP path or local entry.');
  const lnl=u16(off+26),lextra=u16(off+28),data=off+30+lnl+lextra;
  if(data+compressed>start||dec.decode(input.subarray(off+30,off+30+lnl))!==name)fail('Invalid ZIP bounds.');
  entries.set(name,{method,crc,compressed,length,data});p+=46+nl+extra+comment;
 }
 if(p!==end)fail('Unexpected ZIP directory data.');
 return {names:[...entries.keys()],async get(name,required=true,binary=false){
  const e=entries.get(name);if(!e){if(required)fail('Missing '+name);return null;}
  let out;if(e.method===0){if(e.length!==e.compressed)fail('Invalid stored ZIP entry.');out=input.slice(e.data,e.data+e.length);}
  else{
   if(typeof DecompressionStream==='undefined')fail('Compressed Word files are unavailable in this browser.');
   let stream;try{stream=new Blob([input.slice(e.data,e.data+e.compressed)]).stream().pipeThrough(new DecompressionStream('deflate-raw'));}catch{fail('Compressed Word files are unavailable in this browser.');}
   const reader=stream.getReader(),parts=[];let size=0;
   try{while(true){const r=await reader.read();if(r.done)break;size+=r.value.length;if(size>e.length||size>max)fail('Expanded ZIP exceeds declared size.');parts.push(r.value);}}finally{await reader.cancel().catch(()=>{});}
   out=concat(parts,expanded);
  }
  if(out.length!==e.length||crc32(out)!==e.crc)fail('ZIP checksum mismatch.');
  return binary?out:dec.decode(out);
 }};
}
const FONT=V2_FONT_NAMES;
const twips=mm=>Math.round(mm*1440/25.4);
const dims=p=>p.paper==='A4'?[11906,16838]:[12240,15840];
function pageXml(layout,refs='',nextPage=false){const p=validateLayout(layout??DEFAULT_LAYOUT);let [w,h]=dims(p);if(p.orientation==='landscape')[w,h]=[h,w];const m=twips(p.margin);return '<w:sectPr>'+refs+(nextPage?'<w:type w:val="nextPage"/>':'')+'<w:pgSz w:w="'+w+'" w:h="'+h+'"'+(p.orientation==='landscape'?' w:orient="landscape"':'')+'/><w:pgMar w:top="'+m+'" w:right="'+m+'" w:bottom="'+m+'" w:left="'+m+'" w:header="454" w:footer="454" w:gutter="0"/></w:sectPr>';}
const tag=(n,v)=>'<w:'+n+' w:val="'+esc(v)+'"/>';
const TABLE_STYLE_PREFIX='OfficeTable-',PARAGRAPH_STYLE_PREFIX='OfficeParagraph-',CHARACTER_STYLE_PREFIX='OfficeCharacter-';
const tableEdges=['top','left','bottom','right','insideH','insideV'];
const tableMargins=['top','left','bottom','right'];
// Keep literal note text, including tabs and line breaks, as native Word runs.
// A separately marked footnote-reference run supplies the visual separator.
function noteTextXML(value){return '<w:r>'+value.split(/([\n\t])/).filter(s=>s.length).map(s=>s==='\n'?'<w:br/>':s==='\t'?'<w:tab/>':'<w:t xml:space="preserve">'+esc(s)+'</w:t>').join('')+'</w:r>';}
const hex=v=>colorCSS(v).slice(1).toUpperCase();
const textFlags={bold:'b',italic:'i',underline:'u',strike:'strike'};
function textStyleXML(p){let out='';if(p.font){const font=esc(FONT[p.font]);out+='<w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:eastAsia="'+font+'" w:cs="'+font+'"/>';}if(p.sizePt)out+=tag('sz',p.sizePt*2);if(p.color)out+=tag('color',hex(p.color));for(const [flag,key] of Object.entries(textFlags))if(Object.hasOwn(p,flag))out+=tag(key,flag==='underline'?(p[flag]?'single':'none'):(p[flag]?'1':'0'));return out;}
function paragraphStyleXML(a){return tag('jc',a.officeAlign==='justify'?'both':a.officeAlign)+'<w:spacing w:line="'+Math.round(a.officeSpacing*240)+'" w:lineRule="auto" w:before="'+a.officeBefore*20+'" w:after="'+a.officeAfter*20+'"/><w:ind w:left="'+a.officeIndent*20+'" w:right="'+a.officeRightIndent*20+'"'+(a.officeFirstLine<0?' w:hanging="'+(-a.officeFirstLine*20)+'"':' w:firstLine="'+a.officeFirstLine*20+'"')+'/>';}
function paragraphTextStyle(p){return {font:p.typography.font,sizePt:p.typography.size,color:p.typography.color,bold:p.bold};}
export function exportWord(rich){
 validateRich(rich,true);const rels=[],numbering=[],parts={},extraRels=[],overrides=[];let nextLink=1,nextNum=1,nextImage=1;const notes=footnoteIndex(rich.content),namedTables=new Map(),namedText=new Map();
 function namedTextStyle(kind,id){
  const sid=(kind==='paragraph'?PARAGRAPH_STYLE_PREFIX:CHARACTER_STYLE_PREFIX)+id,registry=rich.content.attrs.officeStyles;if(namedText.has(sid))return sid;
  const definition=registry.styles.find(s=>s.id===id);let p='',r='';
  if(kind==='paragraph'){const value=paragraphPreset(id,registry),c=value.constraints;p=tag('keepNext',c.keepWithNext?'1':'0')+tag('keepLines',c.keepTogether?'1':'0')+tag('widowControl',c.widowLines>1||c.orphanLines>1?'1':'0')+paragraphStyleXML(value.attrs)+(value.level?tag('outlineLvl',value.level-1):'');r=textStyleXML(paragraphTextStyle(value));}
  else r=textStyleXML(characterPreset(id,registry));
  namedText.set(sid,'<w:style w:type="'+kind+'" w:customStyle="1" w:styleId="'+sid+'">'+tag('name',definition.name)+(p?'<w:pPr>'+p+'</w:pPr>':'')+(r?'<w:rPr>'+r+'</w:rPr>':'')+'</w:style>');return sid;
 }
 function namedTableStyle(id){
  if(namedTables.has(id))return TABLE_STYLE_PREFIX+id;
  const registry=rich.content.attrs.officeStyles,p=blockStylePreset('table',id,registry),definition=registry.styles.find(s=>s.id===id);
  if(p.borderWidthPt!==undefined&&!Number.isInteger(p.borderWidthPt*8)||p.cellPaddingPt!==undefined&&!Number.isInteger(p.cellPaddingPt*20))fail('Table style dimensions cannot be represented exactly in Word.');
  let r='',t='',c='';
  if(p.font){const font=esc(FONT[p.font]);r+='<w:rFonts w:ascii="'+font+'" w:hAnsi="'+font+'" w:eastAsia="'+font+'" w:cs="'+font+'"/>';}
  if(p.color)r+=tag('color',hex(p.color));if(p.sizePt)r+=tag('sz',p.sizePt*2);
  if(p.borderWidthPt!==undefined||p.borderColor){const width=p.borderWidthPt??.5;if(width!==0&&width<.25)fail('Word requires table borders of at least 0.25 pt.');t+='<w:tblBorders>'+tableEdges.map(e=>'<w:'+e+' w:val="'+(width?'single':'nil')+'" w:sz="'+width*8+'" w:color="'+hex(p.borderColor??'#d1d5db')+'"/>').join('')+'</w:tblBorders>';}
  if(p.cellPaddingPt!==undefined)t+='<w:tblCellMar>'+tableMargins.map(e=>'<w:'+e+' w:w="'+p.cellPaddingPt*20+'" w:type="dxa"/>').join('')+'</w:tblCellMar>';
  if(p.background)c+='<w:shd w:val="clear" w:color="auto" w:fill="'+hex(p.background)+'"/>';
  const sid=TABLE_STYLE_PREFIX+id;
  namedTables.set(id,'<w:style w:type="table" w:customStyle="1" w:styleId="'+sid+'">'+tag('name',definition.name)+(r?'<w:rPr>'+r+'</w:rPr>':'')+(t?'<w:tblPr>'+t+'</w:tblPr>':'')+(c?'<w:tcPr>'+c+'</w:tcPr>':'')+'</w:style>');return sid;
 }
 function inline(n,paragraphStyle=null){
  if(n.type==='hardBreak')return '<w:r><w:br/></w:r>';
  if(n.type==='officeFootnote')return '<w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteReference w:id="'+notes.get(n.attrs.id).number+'"/></w:r>';
  if(n.type!=='text')fail('Unsupported inline '+n.type+'. Export native Office JSON or LaTeX instead.');
  let props='',link=null;const marks=n.marks??[],characterId=marks.find(m=>m.type==='officeCharacterStyle')?.attrs.id,character=characterId?characterPreset(characterId,rich.content.attrs.officeStyles):null;
  const inherited={...(paragraphStyle?paragraphTextStyle(paragraphStyle):{}),...character},concrete=marks.find(m=>m.type==='typography')?.attrs??{};
  if(characterId)props+=tag('rStyle',namedTextStyle('character',characterId));
  // Office stores concrete marks, so explicitly cancel inherited formatting when
  // the source has cleared it. Missing font/size use the existing Word defaults.
  const missing={};if(inherited.font&&!concrete.font)missing.font='sans';if(inherited.sizePt&&!concrete.size)missing.sizePt=11;
  props+=textStyleXML(missing);if(inherited.color&&!concrete.color)props+=tag('color','auto');
  for(const [flag,key] of Object.entries(textFlags))if(Object.hasOwn(inherited,flag)&&!marks.some(m=>m.type===flag))props+=tag(key,flag==='underline'?'none':'0');
  for(const m of marks){
   if(m.type==='bold')props+='<w:b/>';else if(m.type==='italic')props+='<w:i/>';else if(m.type==='strike')props+='<w:strike/>';else if(m.type==='underline')props+=tag('u','single');
   else if(m.type==='subscript'||m.type==='superscript')props+=tag('vertAlign',m.type);else if(m.type==='highlight')props+='<w:shd w:val="clear" w:fill="'+m.attrs.color.slice(1).toUpperCase()+'"/>';else if(m.type==='code')fail('Inline code requires native Office export.');
   else if(m.type==='link'){if(!safeLink(m.attrs?.href))fail('Unsafe link.');link=m.attrs.href;}
   else if(m.type==='typography'){const a=m.attrs;if(a.font){const v=FONT[a.font];props+='<w:rFonts w:ascii="'+v+'" w:hAnsi="'+v+'" w:eastAsia="'+v+'" w:cs="'+v+'"/>';}if(a.size)props+=tag('sz',a.size*2);if(a.color)props+=tag('color',colorCSS(a.color).slice(1).toUpperCase());}
   else if(m.type==='officeCharacterStyle')continue; // concrete marks carry the rendered style
   else fail('Unsupported formatting '+m.type+'.');
  }
  if(/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(n.text))fail('Unsupported control character.');
  const run='<w:r>'+(props?'<w:rPr>'+props+'</w:rPr>':'')+'<w:t xml:space="preserve">'+esc(n.text)+'</w:t></w:r>';
  if(!link)return run;const id='rLink'+nextLink++;rels.push({id,target:link});return '<w:hyperlink r:id="'+id+'">'+run+'</w:hyperlink>';
 }
 function paragraph(n,num=null){
  const a=n.attrs??{};let p='';const linked=a.officeStyleId?paragraphPreset(a.officeStyleId,rich.content.attrs.officeStyles):null;
  if(linked){if((linked.level??null)!==(n.type==='heading'?a.level:null))fail('Linked paragraph style and heading level disagree.');p+=tag('pStyle',namedTextStyle('paragraph',a.officeStyleId));}
  else if(n.type==='heading')p+=tag('pStyle','Heading'+a.level);
  if(num!==null)p+='<w:numPr>'+tag('ilvl',0)+tag('numId',num)+'</w:numPr>';
  if(linked)p+=paragraphStyleXML({officeAlign:a.officeAlign??'left',officeSpacing:a.officeSpacing??1.5,officeBefore:a.officeBefore??0,officeAfter:a.officeAfter??0,officeIndent:a.officeIndent??0,officeRightIndent:a.officeRightIndent??0,officeFirstLine:a.officeFirstLine??0});
  else if(a.officeAlign)p+=tag('jc',a.officeAlign==='justify'?'both':a.officeAlign);
  if(!linked&&(a.officeIndent||a.officeRightIndent||a.officeFirstLine)){p+='<w:ind'+(a.officeIndent?' w:left="'+a.officeIndent*20+'"':'')+(a.officeRightIndent?' w:right="'+a.officeRightIndent*20+'"':'')+(a.officeFirstLine?(a.officeFirstLine<0?' w:hanging="'+(-a.officeFirstLine*20)+'"':' w:firstLine="'+a.officeFirstLine*20+'"'):'')+'/>';}
  if(!linked&&(a.officeSpacing||a.officeBefore||a.officeAfter))p+='<w:spacing'+(a.officeSpacing?' w:line="'+Math.round(a.officeSpacing*240)+'" w:lineRule="auto"':'')+(a.officeBefore?' w:before="'+a.officeBefore*20+'"':'')+(a.officeAfter?' w:after="'+a.officeAfter*20+'"':'')+'/>';
  return '<w:p>'+(p?'<w:pPr>'+p+'</w:pPr>':'')+(n.content??[]).map(x=>inline(x,linked)).join('')+'</w:p>';
 }
 let activeLayout=rich.layout??DEFAULT_LAYOUT;
 function block(n){
  if(n.type==='officePageBreak')return '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
  if(n.type==='officeImage'){
   const img=imageBytes(n.attrs.src),id=nextImage++,ext=img.mime==='jpeg'?'jpg':'png',target='media/image'+id+'.'+ext,relId='rImage'+id,cx=n.attrs.width*9525,cy=Math.round(cx*img.h/img.w);
   parts['word/'+target]=img.bytes;extraRels.push({id:relId,type:'image',target});
   const alt=esc(n.attrs.alt);
   return '<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="'+cx+'" cy="'+cy+'"/><wp:docPr id="'+id+'" name="Image '+id+'" descr="'+alt+'"/><wp:cNvGraphicFramePr><a:graphicFrameLocks noChangeAspect="1"/></wp:cNvGraphicFramePr><a:graphic><a:graphicData uri="'+PIC+'"><pic:pic><pic:nvPicPr><pic:cNvPr id="'+id+'" name="Image '+id+'" descr="'+alt+'"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="'+relId+'"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'+cx+'" cy="'+cy+'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }
  if(n.type==='paragraph'||n.type==='heading')return paragraph(n);
  if(n.type==='bulletList'||n.type==='orderedList'){
   const id=nextNum++,start=n.type==='orderedList'?n.attrs?.start??1:1;numbering.push({id,type:n.type,start});
   return (n.content??[]).map(item=>{if(item.type!=='listItem'||item.content?.length!==1||item.content[0].type!=='paragraph')fail('Nested or multi-paragraph lists require native Office export.');return paragraph(item.content[0],id);}).join('');
  }
  if(n.type==='table'){
   const named=n.attrs?.officeBlockStyleId?namedTableStyle(n.attrs.officeBlockStyleId):null;
   const rows=n.content??[];if(!rows.length||rows.length>500)fail('Unsupported table dimensions.');
   const grid=Array.from(rows,()=>[]),widths=[];let cols=0;
   for(let r=0;r<rows.length;r++){
    if(rows[r].type!=='tableRow')fail('Invalid table row.');let c=0;
    for(const cell of rows[r].content??[]){
     while(grid[r][c])c++;
     const a=cell.attrs??{},w=a.colspan??1,h=a.rowspan??1;
     if(!['tableCell','tableHeader'].includes(cell.type)||!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||c+w>12||r+h>rows.length||a.align)fail('Invalid span or unsupported cell alignment.');
     if(!cell.content?.length||cell.content.some(p=>p.type!=='paragraph'))fail('Complex table cell requires native Office export.');
     if(a.colwidth){if(a.colwidth.length!==w)fail('Invalid cell widths.');for(let j=0;j<w;j++){const v=a.colwidth[j];if(v>0){if(widths[c+j]&&widths[c+j]!==v)fail('Inconsistent column width.');widths[c+j]=v;}}}
     const e={r,c,w,h,cell};for(let y=r;y<r+h;y++)for(let x=c;x<c+w;x++){if(grid[y][x])fail('Overlapping table cells.');grid[y][x]=e;}c+=w;cols=Math.max(cols,c);
    }
   }
   if(!cols||grid.some(row=>row.length!==cols||Array.from({length:cols},(_,i)=>row[i]).some(x=>!x)))fail('Non-rectangular table.');
   const explicit=widths.some(x=>x>0),layout=activeLayout,[pw,ph]=dims(layout),usable=(layout.orientation==='landscape'?ph:pw)-2*twips(layout.margin);
   if(explicit&&Array.from({length:cols},(_,i)=>widths[i]).some(x=>!x))fail('Partial custom widths require native Office export.');
   const tw=Array.from({length:cols},(_,i)=>explicit?widths[i]*15:Math.floor(usable/cols));
   const total=tw.reduce((x,y)=>x+y,0);if(total>usable+15)fail('Table exceeds supported page width.');
   return '<w:tbl><w:tblPr>'+(named?tag('tblStyle',named):'')+'<w:tblW w:w="'+total+'" w:type="dxa"/>'+(explicit?'<w:tblLayout w:type="fixed"/>':'')+(named?'':'<w:tblBorders>'+tableEdges.map(x=>'<w:'+x+' w:val="single" w:sz="4" w:color="auto"/>').join('')+'</w:tblBorders>')+'</w:tblPr><w:tblGrid>'+tw.map(w=>'<w:gridCol w:w="'+w+'"/>').join('')+'</w:tblGrid>'+grid.map((row,r)=>{
    const header=row.every(e=>e.cell.type==='tableHeader');if(!header&&row.some(e=>e.cell.type==='tableHeader'))fail('Mixed header cells require native Office export.');
    let out='';for(let c=0;c<cols;){const e=row[c];if(e.c!==c)fail('Invalid span.');const start=e.r===r,span=e.w>1?'<w:gridSpan w:val="'+e.w+'"/>':'',merge=e.h>1?(start?'<w:vMerge w:val="restart"/>':'<w:vMerge/>'):'',width=explicit?'<w:tcW w:type="dxa" w:w="'+tw.slice(c,c+e.w).reduce((x,y)=>x+y,0)+'"/>':'<w:tcW w:w="0" w:type="auto"/>';
     out+='<w:tc><w:tcPr>'+width+span+merge+'</w:tcPr>'+(start?e.cell.content.map(p=>paragraph(p)).join(''):'<w:p/>')+'</w:tc>';c+=e.w;}
    return '<w:tr>'+(header?'<w:trPr><w:tblHeader/></w:trPr>':'')+out+'</w:tr>';
   }).join('')+'</w:tbl>';
  }
  fail('Unsupported block '+n.type+'. Export native Office JSON or LaTeX instead.');
 }
 if(notes.size){parts['word/footnotes.xml']=xml('<w:footnotes xmlns:w="'+W+'"><w:footnote w:type="separator" w:id="-1"><w:p><w:r><w:separator/></w:r></w:p></w:footnote><w:footnote w:type="continuationSeparator" w:id="0"><w:p><w:r><w:continuationSeparator/></w:r></w:p></w:footnote>'+Array.from(notes.values(),n=>'<w:footnote w:id="'+n.number+'"><w:p><w:r><w:rPr><w:vertAlign w:val="superscript"/></w:rPr><w:footnoteRef/><w:t xml:space="preserve"> </w:t></w:r>'+noteTextXML(n.text)+'</w:p></w:footnote>').join('')+'</w:footnotes>');extraRels.push({id:'rFootnotes',type:'footnotes',target:'footnotes.xml'});overrides.push('<Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/>');}
 const mixed=rich.content.content.some(n=>n.type==='officeSectionBreak');
 if(mixed&&rich.page?.mode!=='pages')fail('Use Pages mode to export mixed sections.');
 let sectionId=0;
 function sectionXml(layout,page,nextPage=false){
  let refs='';const seq=++sectionId;
  if(page.mode==='pages')for(const type of ['header','footer']){
   // In mixed documents explicit empty parts reset Word's linked-to-previous behavior.
   if(!mixed&&!page[type]&&!(type==='footer'&&page.pageNumbers))continue;
   const id=(type==='header'?'rHeader':'rFooter')+seq,target=type+seq+'.xml',root=type==='header'?'hdr':'ftr';
   const field=type==='footer'&&page.pageNumbers?'<w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple>':'';
   const text=page[type]?'<w:r><w:t xml:space="preserve">'+esc(page[type])+'</w:t></w:r>':'';
   const [pw,ph]=dims(layout),usable=(layout.orientation==='landscape'?ph:pw)-2*twips(layout.margin),gap=text&&field?'<w:r><w:tab/></w:r>':'',pr=field?(text?'<w:pPr><w:tabs><w:tab w:val="right" w:pos="'+usable+'"/></w:tabs></w:pPr>':'<w:pPr><w:jc w:val="right"/></w:pPr>'):'';
   parts['word/'+target]=xml('<w:'+root+' xmlns:w="'+W+'"><w:p>'+pr+text+gap+field+'</w:p></w:'+root+'>');
   extraRels.push({id,type,target});overrides.push('<Override PartName="/word/'+target+'" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'+type+'+xml"/>');
   refs+='<w:'+type+'Reference w:type="default" r:id="'+id+'"/>';
  }
  return pageXml(layout,refs,nextPage);
 }
 let activePage=rich.page??PAGE_DEFAULTS,body='';
 for(const n of rich.content.content){
  if(n.type==='officeSectionBreak'){
   const next=validateSection(n.attrs);body+='<w:p><w:pPr>'+sectionXml(activeLayout,activePage,true)+'</w:pPr></w:p>';
   activeLayout=next.layout;activePage=next.page;
  }else body+=block(n);
 }
 const document=xml('<w:document xmlns:w="'+W+'" xmlns:r="'+R+'" xmlns:wp="'+WP+'" xmlns:a="'+A+'" xmlns:pic="'+PIC+'"><w:body>'+body+sectionXml(activeLayout,activePage)+'</w:body></w:document>');
 const styles=xml('<w:styles xmlns:w="'+W+'"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial"/><w:sz w:val="22"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>'+[1,2,3,4,5,6].map((i)=>'<w:style w:type="paragraph" w:styleId="Heading'+i+'"><w:name w:val="heading '+i+'"/><w:basedOn w:val="Normal"/><w:pPr><w:outlineLvl w:val="'+(i-1)+'"/></w:pPr><w:rPr><w:b/><w:sz w:val="'+[40,32,28,24,22,22][i-1]+'"/></w:rPr></w:style>').join('')+[...namedTables.values(),...namedText.values()].join('')+'</w:styles>');
 const nums=xml('<w:numbering xmlns:w="'+W+'">'+numbering.map(n=>'<w:abstractNum w:abstractNumId="'+n.id+'"><w:multiLevelType w:val="singleLevel"/><w:lvl w:ilvl="0">'+tag('start',n.start)+tag('numFmt',n.type==='bulletList'?'bullet':'decimal')+tag('lvlText',n.type==='bulletList'?'•':'%1.')+'<w:pPr><w:ind w:left="720" w:hanging="360"/></w:pPr></w:lvl></w:abstractNum>').join('')+numbering.map(n=>'<w:num w:numId="'+n.id+'">'+tag('abstractNumId',n.id)+'</w:num>').join('')+'</w:numbering>');
 const rel=(id,type,target,ext=false)=>'<Relationship Id="'+esc(id)+'" Type="'+R+'/'+type+'" Target="'+esc(target)+'"'+(ext?' TargetMode="External"':'')+'/>';
 return zipStore({
  '[Content_Types].xml':xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>'+overrides.join('')+'</Types>'),
  '_rels/.rels':xml('<Relationships xmlns="'+PKG+'">'+rel('rId1','officeDocument','word/document.xml')+'</Relationships>'),
  'word/document.xml':document,'word/styles.xml':styles,'word/numbering.xml':nums,
  'word/_rels/document.xml.rels':xml('<Relationships xmlns="'+PKG+'">'+rel('rStyles','styles','styles.xml')+rel('rNumbering','numbering','numbering.xml')+rels.map(l=>rel(l.id,'hyperlink',l.target,true)).join('')+extraRels.map(l=>rel(l.id,l.type,l.target)).join('')+'</Relationships>'),...parts
 });
}
function parseXml(source,root,ns=W){
 if(!source||/<!DOCTYPE|<!ENTITY/i.test(source))fail('Unsafe XML.');
 const doc=new DOMParser().parseFromString(source,'application/xml');
 if(doc.getElementsByTagName('parsererror').length||doc.documentElement.localName!==root||doc.documentElement.namespaceURI!==ns)fail('Invalid '+root+' XML.');
 return doc.documentElement;
}
const children=n=>Array.from(n?.children??[]);
const attr=(n,k)=>n?.getAttributeNS(W,k);
const val=n=>attr(n,'val');
function check(n,allowed){for(const c of children(n))if(c.namespaceURI!==W||!allowed.includes(c.localName))fail('Unsupported Word element '+c.localName+'.');}
function one(n,k){const list=children(n).filter(x=>x.namespaceURI===W&&x.localName===k);if(list.length>1)fail('Repeated '+k+'.');return list[0];}
const on=n=>!['0','false','off'].includes(val(n));
export async function importWord(input){
 const zip=await readWordPackage(input);
 if(zip.names.some(n=>/^word\/(?:embeddings\/|activeX\/|vba|endnotes|comments|charts\/)/i.test(n)))fail('Endnotes, comments, embedded objects and macro content are not supported.');
 const document=parseXml(await zip.get('word/document.xml'),'document'),body=one(document,'body');if(!body)fail('Missing Word document body.');
 const relationships=new Map(),localParts=new Map(),seenRels=new Set();const relText=await zip.get('word/_rels/document.xml.rels',false);
 if(relText){const root=parseXml(relText,'Relationships',PKG);for(const r of children(root)){
  if(r.namespaceURI!==PKG||r.localName!=='Relationship')fail('Invalid relationship.');
  const type=r.getAttribute('Type'),id=r.getAttribute('Id'),target=r.getAttribute('Target');
  if(!id||!target||seenRels.has(id))fail('Invalid or duplicate relationship.');seenRels.add(id);
  if(type===R+'/hyperlink'){if(r.getAttribute('TargetMode')!=='External'||!safeLink(target))fail('Unsafe hyperlink.');relationships.set(id,target);}
  else if(r.getAttribute('TargetMode')==='External')fail('External Word content is not supported.');
  else if([R+'/image',R+'/header',R+'/footer',R+'/footnotes'].includes(type)){
   const kind=type.slice(R.length+1),pattern=kind==='footnotes'?/^footnotes\.xml$/:kind==='image'?/^media\/[A-Za-z0-9_.-]+\.(png|jpe?g)$/i:new RegExp('^'+kind+'[0-9]+\\.xml$');
   if(!pattern.test(target)||target.includes('..'))fail('Unsafe relationship target.');localParts.set(id,{kind,target});
  }
 }}
 const noteParts=[...localParts.values()].filter(p=>p.kind==='footnotes'),footnotes=new Map(),usedNotes=new Set();if(noteParts.length>1)fail('Multiple footnote parts.');
 if(noteParts.length){
  const root=parseXml(await zip.get('word/'+noteParts[0].target),'footnotes');check(root,['footnote']);
  for(const node of children(root)){
   const type=attr(node,'type');if(type==='separator'||type==='continuationSeparator')continue;if(type&&type!=='normal')fail('Unsupported footnote type.');
   const id=attr(node,'id');if(!/^\d+$/.test(id??'')||footnotes.has(id)||footnotes.size>=256)fail('Invalid footnote ID or limit.');
   check(node,['p']);const paragraphs=children(node);if(paragraphs.length!==1)fail('Multi-paragraph notes not supported.');
   const p=paragraphs[0];check(p,['r']);let value='',reference=false,ownSeparator=false,bodyStarted=false;
   for(const r of children(p)){
    check(r,['rPr','footnoteRef','t','tab','br']);const pr=one(r,'rPr'),marker=one(r,'footnoteRef');
    if(pr){check(pr,['vertAlign']);if(val(one(pr,'vertAlign'))!=='superscript')fail('Styled footnote not supported.');}
    if(marker){
     if(reference||bodyStarted||children(r).some(c=>!['rPr','footnoteRef','t'].includes(c.localName)))fail('Invalid footnote number run.');
     const tail=children(r).filter(c=>c.localName==='t').map(c=>c.textContent).join('');
     if(tail!==''&&tail!==' ')fail('Unsupported text inside footnote number run.');
     reference=true;ownSeparator=tail===' ';continue;
    }
    for(const t of children(r)){
     if(t.localName==='rPr')continue;
     if(t.localName==='br'&&attr(t,'type')&&attr(t,'type')!=='textWrapping')fail('Unsupported footnote break.');
     const part=t.localName==='br'?'\n':t.localName==='tab'?'\t':t.textContent;
     if(part)bodyStarted=true;value+=part;
    }
   }
   // Older Office exports placed one separator space at the beginning of
   // the note body. Remove that one space only, not the user's whitespace.
   if(reference&&!ownSeparator&&value.startsWith(' '))value=value.slice(1);
   if(!value.trim()||value.length>2000||/[\x00-\x08\x0b-\x1f\x7f]/.test(value))fail('Unsupported footnote text.');
   footnotes.set(id,value);
  }
 }
 const numbers=new Map();const numText=await zip.get('word/numbering.xml',false);
 if(numText){const root=parseXml(numText,'numbering'),abstract=new Map();for(const a of children(root).filter(x=>x.localName==='abstractNum')){const l=children(a).filter(x=>x.localName==='lvl');if(l.length!==1||attr(l[0],'ilvl')!=='0')continue;const fmt=val(one(l[0],'numFmt')),start=Number(val(one(l[0],'start'))??1);if(['bullet','decimal'].includes(fmt)&&Number.isInteger(start)&&start>=1&&start<=100000)abstract.set(attr(a,'abstractNumId'),{type:fmt==='bullet'?'bulletList':'orderedList',start});}for(const n of children(root).filter(x=>x.localName==='num')){if(children(n).some(x=>x.localName==='lvlOverride'))continue;const a=abstract.get(val(one(n,'abstractNumId')));if(a)numbers.set(attr(n,'numId'),a);}}
 function run(n,href,paragraphStyle=null){
  check(n,['rPr','t','br','tab','footnoteReference']);const reference=one(n,'footnoteReference');if(reference){if(href||children(n).some(c=>!['rPr','footnoteReference'].includes(c.localName)))fail('Complex footnote reference.');const id=attr(reference,'id');if(!footnotes.has(id)||usedNotes.has(id))fail('Missing or duplicate footnote reference.');usedNotes.add(id);return [{type:'officeFootnote',attrs:{id:crypto.randomUUID(),text:footnotes.get(id)}}];}const r=one(n,'rPr'),marks=[],typ={},sid=val(one(r,'rStyle')),character=sid?readTextStyle(sid,'character'):null,inherited={...(paragraphStyle?paragraphTextStyle(paragraphStyle):{}),...(character?.properties??{})};
  for(const [key,prop] of [['font','font'],['size','sizePt'],['color','color']])if(inherited[prop]!==undefined)typ[key]=inherited[prop];
  for(const flag of Object.keys(textFlags))if(inherited[flag])marks.push({type:flag});
  function setFlag(flag,value){const i=marks.findIndex(m=>m.type===flag);if(i>=0)marks.splice(i,1);if(value)marks.push({type:flag});}
  if(r){check(r,['rStyle','b','i','strike','u','rFonts','sz','color','vertAlign','shd','highlight']);for(const x of children(r)){
   if(x.localName==='rStyle')continue;
   if(['b','i','strike'].includes(x.localName)){setFlag({b:'bold',i:'italic',strike:'strike'}[x.localName],on(x));}
   else if(x.localName==='u'){if(!['single','none'].includes(val(x)))fail('Unsupported underline.');setFlag('underline',val(x)==='single');}
   else if(x.localName==='vertAlign'){const kind=val(x);if(!['subscript','superscript','baseline'].includes(kind))fail('Unsupported vertical alignment.');if(kind!=='baseline')marks.push({type:kind});}
   else if(x.localName==='shd'||x.localName==='highlight'){const v=x.localName==='shd'?'#'+attr(x,'fill')?.toLowerCase():({yellow:'#fff2a6',green:'#b7e4c7',cyan:'#bde0fe',magenta:'#ffc8dd'}[val(x)]);if(!HIGHLIGHTS.includes(v))fail('Unsupported highlight color.');marks.push({type:'highlight',attrs:{color:v}});}
   else if(x.localName==='rFonts'){const name=attr(x,'ascii')??attr(x,'hAnsi');const font=Object.keys(FONT).find(k=>FONT[k].toLowerCase()===name?.toLowerCase());if(!font||['hAnsi','eastAsia','cs'].some(k=>attr(x,k)&&attr(x,k).toLowerCase()!==name.toLowerCase()))fail('Unsupported font family.');typ.font=font;}
   else if(x.localName==='sz'){const size=Number(val(x))/2;if(!validPointSize(size))fail('Unsupported font size.');typ.size=size;}
   else if(x.localName==='color'){const color=Object.keys(COLORS).find(k=>COLORS[k].slice(1).toLowerCase()===val(x)?.toLowerCase());const hex='#'+val(x)?.toLowerCase();if(color)typ.color=color;else if(val(x)!=='auto'){if(!validColor(hex))fail('Unsupported text color.');typ.color=hex;}else delete typ.color;}
  }}
  if(Object.keys(typ).length)marks.push({type:'typography',attrs:typ});if(character)marks.push({type:'officeCharacterStyle',attrs:{id:character.id}});if(href)marks.push({type:'link',attrs:{href,target:'_blank',rel:'noopener noreferrer'}});
  const result=[];for(const x of children(n)){if(x.localName==='rPr')continue;if(x.localName==='br'){if(attr(x,'type')&&attr(x,'type')!=='textWrapping')fail('Page and column breaks are not supported.');if(href||children(r).length)fail('Formatted line break is not supported.');result.push({type:'hardBreak'});continue;}const t=x.localName==='tab'?'\t':x.textContent;if(t)result.push({type:'text',text:t,...(marks.length?{marks}:{})});}return result;
 }
 function paragraph(n){
  check(n,['pPr','r','hyperlink']);const pr=one(n,'pPr'),attrs={};let type='paragraph',num=null,linked=null;
  if(pr){check(pr,['pStyle','jc','spacing','numPr','ind']);const style=val(one(pr,'pStyle'));if(style?.startsWith(PARAGRAPH_STYLE_PREFIX)){const value=readTextStyle(style,'paragraph');linked=paragraphPreset(value.id,importedRegistry);Object.assign(attrs,linked.attrs,{officeStyleId:value.id});if(linked.level){type='heading';attrs.level=linked.level;}}
   else if(style&&style!=='Normal'){if(!/^Heading[1-6]$/.test(style))fail('Unsupported paragraph style '+style+'.');type='heading';attrs.level=Number(style.slice(-1));}
   const align=val(one(pr,'jc'));if(align){attrs.officeAlign=align==='both'?'justify':align;if(!ALIGN.includes(attrs.officeAlign))fail('Unsupported alignment.');}
   const spacing=one(pr,'spacing');if(spacing){if(attr(spacing,'line')){if(attr(spacing,'lineRule')!=='auto')fail('Unsupported line spacing.');attrs.officeSpacing=Number(attr(spacing,'line'))/240;if(!SPACING.includes(attrs.officeSpacing))fail('Unsupported line spacing.');}for(const [k,v] of [['officeBefore','before'],['officeAfter','after']])if(attr(spacing,v)!==null){const value=Number(attr(spacing,v))/20;if(!validParagraphValue(k,value))fail('Unsupported paragraph spacing.');attrs[k]=value;}}
   const ind=one(pr,'ind');if(ind){for(const [k,v,sign] of [['officeIndent','left',1],['officeRightIndent','right',1],['officeFirstLine','firstLine',1],['officeFirstLine','hanging',-1]])if(attr(ind,v)!==null){const value=sign*Number(attr(ind,v))/20;if(!validParagraphValue(k,value))fail('Unsupported paragraph indentation.');attrs[k]=value;}}
   const np=one(pr,'numPr');if(np){check(np,['ilvl','numId']);if(type!=='paragraph'||val(one(np,'ilvl'))!=='0')fail('Nested or styled list not supported.');num=val(one(np,'numId'));if(!numbers.has(num))fail('Unsupported list numbering.');}
  }
  const content=[];for(const x of children(n)){if(x.localName==='r')content.push(...run(x,null,linked));else if(x.localName==='hyperlink'){check(x,['r']);const href=relationships.get(x.getAttributeNS(R,'id'));if(!href)fail('Unsupported hyperlink target.');for(const r of children(x))content.push(...run(r,href,linked));}}
  return {node:{type,...(Object.keys(attrs).length?{attrs}:{}),...(content.length?{content}:{})},num};
 }
 const importedRegistry=defaultLinkedStyles(),importedTableIds=new Map(),tableStyleDefinitions=new Map(),importedTextIds=new Map();
 const wordStyles=await zip.get('word/styles.xml',false);
 if(wordStyles){const root=parseXml(wordStyles,'styles');for(const style of children(root)){
  const sid=attr(style,'styleId');if(style.namespaceURI!==W||style.localName!=='style'||![TABLE_STYLE_PREFIX,PARAGRAPH_STYLE_PREFIX,CHARACTER_STYLE_PREFIX].some(prefix=>sid?.startsWith(prefix)))continue;
  if(tableStyleDefinitions.has(sid))fail('Duplicate linked Word style.');tableStyleDefinitions.set(sid,style);
 }}
 function readTextStyle(sid,kind){
  if(importedTextIds.has(sid)){const old=importedTextIds.get(sid);if(old.kind!==kind)fail('Incompatible linked Word style.');return old;}
  const prefix=kind==='paragraph'?PARAGRAPH_STYLE_PREFIX:CHARACTER_STYLE_PREFIX;
  const id=sid.slice(prefix.length),style=tableStyleDefinitions.get(sid);
  if(!sid.startsWith(prefix)||!/^[a-z][a-z0-9-]{0,63}$/.test(id)||!style||attr(style,'type')!==kind)fail('Unsupported Word '+kind+' style '+sid+'.');
  check(style,kind==='paragraph'?['name','pPr','rPr']:['name','rPr']);const name=val(one(style,'name'));
  if(typeof name!=='string'||!name.trim()||name.length>80||/[\x00-\x1f\x7f]/.test(name))fail('Invalid linked Word style name.');
  const p={},rp=one(style,'rPr');
  if(rp){
   check(rp,['rFonts','sz','color','b','i','u','strike']);
   const f=one(rp,'rFonts'),sz=one(rp,'sz'),co=one(rp,'color');
   if(f){const name=attr(f,'ascii'),font=Object.keys(FONT).find(k=>FONT[k]===name);if(!font||['hAnsi','eastAsia','cs'].some(k=>attr(f,k)!==name))fail('Unsupported named-style font.');p.font=font;}
   if(sz){p.sizePt=Number(val(sz))/2;if(!validPointSize(p.sizePt))fail('Unsupported named-style font size.');}
   if(co){p.color='#'+val(co)?.toLowerCase();if(!/^#[a-f0-9]{6}$/.test(p.color))fail('Unsupported named-style color.');}
   for(const [flag,key] of Object.entries(textFlags)){const el=one(rp,key);if(el){const v=val(el);if(flag==='underline'){if(!['single','none'].includes(v))fail('Unsupported named-style underline.');p[flag]=v==='single';}else{if(v!==null&&!['0','1','true','false','on','off'].includes(v))fail('Invalid named-style flag.');p[flag]=on(el);}}}
  }
  if(kind==='paragraph'){
   const pp=one(style,'pPr');if(!pp||!p.font||!p.sizePt||!p.color||typeof p.bold!=='boolean'||Object.keys(p).some(k=>!['font','sizePt','color','bold'].includes(k)))fail('Unsupported named paragraph style.');
   check(pp,['jc','spacing','ind','keepNext','keepLines','widowControl','outlineLvl']);
   const align=val(one(pp,'jc')),s=one(pp,'spacing'),i=one(pp,'ind'),level=val(one(pp,'outlineLvl')),expected=/^heading-[1-6]$/.test(id)?Number(id.slice(8))-1:null;
   if((level==null?null:Number(level))!==expected||!s||!i||attr(s,'lineRule')!=='auto')fail('Unsupported named paragraph structure.');
   p.align=align==='both'?'justify':align;p.lineHeight=Number(attr(s,'line'))/240;p.beforePt=Number(attr(s,'before'))/20;p.afterPt=Number(attr(s,'after'))/20;p.indentPt=Number(attr(i,'left'))/20;p.rightIndentPt=Number(attr(i,'right'))/20;
   const first=attr(i,'firstLine'),hanging=attr(i,'hanging');if(first!==null&&hanging!==null)fail('Conflicting first-line settings.');p.firstLinePt=hanging!==null?-Number(hanging)/20:Number(first)/20;
   p.keepWithNext=!!one(pp,'keepNext')&&on(one(pp,'keepNext'));p.keepTogether=!!one(pp,'keepLines')&&on(one(pp,'keepLines'));p.widowLines=p.orphanLines=one(pp,'widowControl')&&!on(one(pp,'widowControl'))?1:2;
  }
  const entry={id,name,kind,basedOn:null,properties:p},existing=importedRegistry.styles.findIndex(x=>x.id===id);
  if(existing>=0&&importedRegistry.styles[existing].kind!==kind)fail('Conflicting linked Word style ID.');
  if(existing>=0)importedRegistry.styles[existing]=entry;else importedRegistry.styles.push(entry);
  validateLinkedStyles(importedRegistry);importedTextIds.set(sid,entry);return entry;
 }
 function readTableStyle(sid){
  if(importedTableIds.has(sid))return importedTableIds.get(sid);
  const id=sid.slice(TABLE_STYLE_PREFIX.length),style=tableStyleDefinitions.get(sid);
  if(!sid.startsWith(TABLE_STYLE_PREFIX)||!/^[a-z][a-z0-9-]{0,63}$/.test(id)||!style||attr(style,'type')!=='table')fail('Unsupported Word table style '+sid+'.');
  check(style,['name','rPr','tblPr','tcPr']);const name=val(one(style,'name'));if(typeof name!=='string'||!name.trim()||name.length>80||/[\x00-\x1f\x7f]/.test(name))fail('Invalid table style name.');
  const p={},rp=one(style,'rPr'),tp=one(style,'tblPr'),cp=one(style,'tcPr');
  const color=v=>{if(!/^[a-fA-F0-9]{6}$/.test(v??''))fail('Unsupported table style color.');return '#'+v.toLowerCase();};
  if(rp){check(rp,['rFonts','sz','color']);const f=one(rp,'rFonts'),sz=one(rp,'sz'),co=one(rp,'color');if(f){const name=attr(f,'ascii'),font=Object.keys(FONT).find(k=>FONT[k]===name);if(!font||['hAnsi','eastAsia','cs'].some(k=>attr(f,k)!==name))fail('Unsupported table style font.');p.font=font;}if(sz){p.sizePt=Number(val(sz))/2;if(!validPointSize(p.sizePt))fail('Unsupported table style size.');}if(co)p.color=color(val(co));}
  if(tp){check(tp,['tblBorders','tblCellMar']);const b=one(tp,'tblBorders'),m=one(tp,'tblCellMar');if(b){check(b,tableEdges);const edges=tableEdges.map(e=>one(b,e));if(edges.some(e=>!e))fail('Incomplete table style border.');const first=edges[0],w=Number(attr(first,'sz'))/8,kind=val(first),col=attr(first,'color');if(!Number.isFinite(w)||w<0||w>12||kind!==(w?'single':'nil')||edges.some(e=>val(e)!==kind||Number(attr(e,'sz'))/8!==w||attr(e,'color')!==col))fail('Nonuniform table style border.');p.borderWidthPt=w;p.borderColor=color(col);}if(m){check(m,tableMargins);const margins=tableMargins.map(e=>one(m,e));if(margins.some(e=>!e))fail('Incomplete table style padding.');const w=Number(attr(margins[0],'w'))/20;if(!Number.isFinite(w)||w<0||w>48||margins.some(e=>attr(e,'type')!=='dxa'||Number(attr(e,'w'))/20!==w))fail('Nonuniform table style padding.');p.cellPaddingPt=w;}}
  if(cp){check(cp,['shd']);const s=one(cp,'shd');if(!s||val(s)!=='clear'||attr(s,'color')!=='auto')fail('Unsupported table style shading.');p.background=color(attr(s,'fill'));}
  const existing=importedRegistry.styles.findIndex(x=>x.id===id);if(existing>=0&&importedRegistry.styles[existing].kind!=='table')fail('Conflicting table style ID.');
  const entry={id,name,kind:'table',basedOn:null,properties:p};if(existing>=0)importedRegistry.styles[existing]=entry;else importedRegistry.styles.push(entry);
  blockStylePreset('table',id,importedRegistry);importedTableIds.set(sid,id);return id;
 }
 function table(n){
  check(n,['tblPr','tblGrid','tr']);const rows=children(n).filter(x=>x.localName==='tr');if(!rows.length||rows.length>500)fail('Invalid table.');
  const tablePr=one(n,'tblPr');if(tablePr)check(tablePr,['tblBorders','tblW','tblLayout','tblLook','tblStyle']);
  const sid=val(one(tablePr,'tblStyle'));let named=null;if(sid?.startsWith(TABLE_STYLE_PREFIX)){if(one(tablePr,'tblBorders')||one(tablePr,'tblLook'))fail('Direct overrides of linked Word table styles are not supported.');named=readTableStyle(sid);}else if(sid)fail('Unsupported Word table style '+sid+'.');
  const fixed=attr(one(tablePr,'tblLayout'),'type')==='fixed',tg=one(n,'tblGrid');if(tg)check(tg,['gridCol']);
  const widths=children(tg).map(x=>Number(attr(x,'w'))),declared=widths.length;
  if(declared>12||fixed&&(!declared||widths.some(x=>!Number.isInteger(x)||x<=0||x%15!==0||x/15>5000)))fail('Unsupported table grid.');
  let cols=declared,active=new Map(),content=[];
  for(const row of rows){
   check(row,['trPr','tc']);const rp=one(row,'trPr');if(rp)check(rp,['tblHeader']);const header=!!one(rp,'tblHeader')&&on(one(rp,'tblHeader')),cells=children(row).filter(x=>x.localName==='tc'),out=[],next=new Map();let c=0;
   for(const cell of cells){
    check(cell,['tcPr','p']);const p=one(cell,'tcPr');if(p)check(p,['tcW','gridSpan','vMerge']);
    const w=Number(val(one(p,'gridSpan'))??1),vm=one(p,'vMerge'),merge=vm?(val(vm)??'continue'):null;
    if(!Number.isInteger(w)||w<1||c+w>12||merge&&!['restart','continue'].includes(merge))fail('Invalid table span.');
    const width=one(p,'tcW');if(width&&attr(width,'type')!=='auto'&&attr(width,'w')!=='0'&&(!fixed||attr(width,'type')!=='dxa'||Number(attr(width,'w'))!==widths.slice(c,c+w).reduce((x,y)=>x+y,0)))fail('Unsupported cell width.');
    const ps=children(cell).filter(x=>x.localName==='p').map(x=>{const p=paragraph(x);if(p.num!==null||p.node.type!=='paragraph')fail('Complex table cell.');return p.node;});
    if(merge==='continue'){
     const previous=active.get(c);if(!previous||previous.w!==w||previous.cell.type!==(header?'tableHeader':'tableCell')||ps.some(p=>p.content?.length||p.attrs&&Object.keys(p.attrs).length))fail('Invalid or nonempty vertical merge continuation.');
     previous.cell.attrs.rowspan++;next.set(c,previous);
    }else{
     const attrs={colspan:w,rowspan:1,colwidth:fixed?widths.slice(c,c+w).map(x=>x/15):null};
     const item={type:header?'tableHeader':'tableCell',attrs,content:ps.length?ps:[{type:'paragraph'}]};out.push(item);
     if(merge==='restart')next.set(c,{w,cell:item});
    }
    c+=w;
   }
   if(!cols)cols=c;if(!cols||c!==cols)fail('Non-rectangular table.');content.push({type:'tableRow',content:out});active=next;
  }
  return {type:'table',...(named?{attrs:{officeBlockStyleId:named}}:{}),content};
 }
 const page={...PAGE_DEFAULTS};
 async function marginContent(id,kind){
  const part=localParts.get(id);if(!part||part.kind!==kind)fail('Missing '+kind+' part.');
  const root=parseXml(await zip.get('word/'+part.target),kind==='header'?'hdr':'ftr');check(root,['p']);const ps=children(root);if(ps.length!==1)fail('Only single-paragraph headers and footers are supported.');
  const p=ps[0];check(p,['pPr','r','fldSimple']);const pr=one(p,'pPr');if(pr){check(pr,['tabs','jc']);const tabs=one(pr,'tabs');if(tabs){check(tabs,['tab']);if(children(tabs).some(t=>attr(t,'val')!=='right'))fail('Unsupported footer tab.');}const jc=one(pr,'jc');if(jc&&val(jc)!=='right')fail('Unsupported header/footer alignment.');}let text='',number=false;
  for(const n of children(p)){if(n.localName==='pPr')continue;if(n.localName==='fldSimple'){if(kind!=='footer'||number||attr(n,'instr')?.trim()!=='PAGE')fail('Unsupported header/footer field.');number=true;}else{check(n,['t','tab']);for(const c of children(n)){if(c.localName==='tab')continue;if(number)fail('Text after page number is not supported.');text+=c.textContent;}}}
  if(text.length>160)fail('Header or footer exceeds supported length.');return {text,number};
 }
 async function drawing(n){
  const list=children(n);if(list.length!==1||list[0].namespaceURI!==WP||list[0].localName!=='inline')fail('Floating or complex drawing is unsupported.');
  const inline=list[0],extent=children(inline).find(e=>e.namespaceURI===WP&&e.localName==='extent'),pr=children(inline).find(e=>e.namespaceURI===WP&&e.localName==='docPr'),blips=inline.getElementsByTagNameNS(A,'blip');
  if(!extent||!pr||blips.length!==1||inline.getElementsByTagNameNS(A,'srcRect').length)fail('Unsupported drawing structure or crop.');
  const part=localParts.get(blips[0].getAttributeNS(R,'embed'));if(!part||part.kind!=='image'||blips[0].hasAttributeNS(R,'link'))fail('External or missing image.');
  const bytes=await zip.get('word/'+part.target,true,true),mime=/\.png$/i.test(part.target)?'png':'jpeg',src=imageSource(bytes,mime),img=imageBytes(src),width=Math.round(Number(extent.getAttribute('cx'))/9525),height=Number(extent.getAttribute('cy'))/9525;
  if(!Number.isFinite(height)||Math.abs(height-width*img.h/img.w)>2)fail('Non-proportional image sizing not supported.');
  const attrs={src,alt:(pr.getAttribute('descr')??pr.getAttribute('name')??'').slice(0,200),width};if(!validImage(attrs))fail('Unsupported image dimensions or description.');return {type:'officeImage',attrs};
 }
 let layout=DEFAULT_LAYOUT;const result=[],sectionSettings=[],markers=[];let list=null,listId=null,section=false;
 async function readSection(n){
  check(n,['pgSz','pgMar','cols','docGrid','headerReference','footerReference','type']);
  const type=val(one(n,'type'));if(type&&type!=='nextPage')fail('Only next-page sections are supported.');
  const previous=sectionSettings.at(-1)?.page??PAGE_DEFAULTS,sectionPage={...previous,mode:'pages'};
  for(const kind of ['header','footer']){const ref=one(n,kind+'Reference');if(ref){if(attr(ref,'type')!=='default')fail('Different first/even page headers are unsupported.');const v=await marginContent(ref.getAttributeNS(R,'id'),kind);sectionPage[kind]=v.text;if(kind==='footer')sectionPage.pageNumbers=v.number;}}
  const sz=one(n,'pgSz'),m=one(n,'pgMar');if(!sz||!m)fail('Unsupported section settings.');let w=Number(attr(sz,'w')),h=Number(attr(sz,'h'));const orientation=w>h?'landscape':'portrait';if(w>h)[w,h]=[h,w];
  const paper=Object.keys({A4:1,Letter:1}).find(p=>{const [a,b]=dims({paper:p});return Math.abs(w-a)<=10&&Math.abs(h-b)<=10;});const margin=Number(attr(m,'top'));
  if(!paper||['left','right','bottom'].some(k=>Number(attr(m,k))!==margin)||Number(attr(m,'gutter')??0)!==0)fail('Unsupported page dimensions or asymmetric margins.');
  const mm=[12,20,25,30].find(k=>Math.abs(twips(k)-margin)<=25);if(!mm)fail('Unsupported page margins.');
  const col=one(n,'cols');if(col&&Number(attr(col,'num')??1)!==1)fail('Multi-column sections not supported.');
  return validateSection({layout:{paper,orientation,margin:mm},page:sectionPage});
 }
 for(const n of children(body)){
  if(n.namespaceURI!==W||section)fail('Unsupported content after section settings.');
  if(n.localName==='sectPr'){section=true;sectionSettings.push(await readSection(n));continue;}
  if(n.localName==='p'){
   const pr=one(n,'pPr'),sect=one(pr,'sectPr');
   if(sect){
    if(markers.length>=SECTION_LIMIT)fail('Section limit exceeded.');
    // Preserve text and ordinary paragraph properties preceding a section break.
    const copy=n.cloneNode(true),copyPr=one(copy,'pPr');one(copyPr,'sectPr').remove();if(!children(copyPr).length)copyPr.remove();
    if(children(copy).length){const p=paragraph(copy);if(p.num!==null)fail('Section break within list is unsupported.');result.push(p.node);}
    list=null;listId=null;sectionSettings.push(await readSection(sect));markers.push(result.length);result.push(null);continue;
   }
  }
  if(n.localName==='tbl'){list=null;listId=null;result.push(table(n));continue;}
  if(n.localName!=='p')fail('Unsupported document block '+n.localName+'.');
  const only=children(n).filter(x=>x.localName!=='pPr'),runs=only.length===1&&only[0].localName==='r'?children(only[0]):[];
  if(runs.length===1&&runs[0].localName==='drawing'){const pr=one(n,'pPr');if(pr){check(pr,['jc']);if(val(one(pr,'jc'))!=='center')fail('Unsupported image alignment.');}list=null;listId=null;result.push(await drawing(runs[0]));continue;}
  if(runs.length===1&&runs[0].localName==='br'&&attr(runs[0],'type')==='page'){list=null;listId=null;result.push({type:'officePageBreak'});continue;}
  const p=paragraph(n);
  if(p.num!==null){const spec=numbers.get(p.num);if(listId!==p.num){list={type:spec.type,...(spec.type==='orderedList'?{attrs:{start:spec.start}}:{}),content:[]};result.push(list);listId=p.num;}list.content.push({type:'listItem',content:[p.node]});}
  else{list=null;listId=null;result.push(p.node);}
 }
 if(markers.length&&sectionSettings.length!==markers.length+1)fail('Missing final section settings.');if(sectionSettings.length){layout=sectionSettings[0].layout;Object.assign(page,sectionSettings[0].page);for(let i=0;i<markers.length;i++)result[markers[i]]={type:'officeSectionBreak',attrs:sectionSettings[i+1]};}
 if(usedNotes.size!==footnotes.size)fail('Unreferenced footnote content cannot be discarded.');return validateRich({version:importedTableIds.size||importedTextIds.size?3:2,originalMarkdown:'',content:{type:'doc',...(importedTableIds.size||importedTextIds.size?{attrs:{officeStyles:importedRegistry}}:{}),content:result.length?result:[{type:'paragraph'}]},layout,page},true);
}
