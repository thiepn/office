// Safe, local, read-only publishing projection. Source strings are quoted,
// never interpreted as Typst markup. The generated project is self-contained.
import {validateRich} from '../rich-format.js';
import {blockStylePreset} from './paragraph-presets.js';
import {academicIndex,targetText} from '../academic-format.js';
import {researchIndex,sourceText,citationText} from '../research-format.js';
import {DEFAULT_LAYOUT,pageWidth} from '../authoring-format.js';
import {PAGE_DEFAULTS,imageBytes,colorCSS} from '../page-format.js';
import {zipStore,crc32} from '../word-format.js';
import {translateTypstMath,typstString as q} from './typst-math.js';
const text=s=>'#text('+q(s)+')';
const wrap=(f,s)=>'#'+f+'['+s+']';
const fonts={serif:'DejaVu Serif',sans:'DejaVu Sans',mono:'DejaVu Sans Mono',times:'DejaVu Serif',cambria:'DejaVu Serif',calibri:'DejaVu Sans',verdana:'DejaVu Sans',trebuchet:'DejaVu Sans'};
// Older Office image validation checks format/dimensions rather than all
// compressed data. Never modify or silently omit an older corrupt asset.
export function checkPublicationImage(data){
 if(data.mime!=='png')return data;
 const bytes=data.bytes,d=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 let at=8,ended=false,hasData=false,chunks=0;
 while(at+12<=bytes.length&&++chunks<=10000){
  const n=d.getUint32(at),end=at+12+n;
  if(end>bytes.length)throw Error('Corrupt PNG image: invalid chunk length. Replace the image or use native archive recovery.');
  const kind=String.fromCharCode(...bytes.subarray(at+4,at+8));
  if(crc32(bytes.subarray(at+4,at+8+n))!==d.getUint32(at+8+n))throw Error('Corrupt PNG image: checksum mismatch. The original document is unchanged.');
  if(kind==='IDAT')hasData=true;
  at=end;
  if(kind==='IEND'){ended=n===0;break;}
 }
 if(!ended||!hasData||at!==bytes.length)throw Error('Corrupt PNG image: incomplete image data.');
 return data;
}
function tableGrid(n){
 const rows=n.content??[],grid=Array.from(rows,()=>[]),cells=[];let width=0,head=0,header=true;
 if(!rows.length||rows.length>500)throw Error('Invalid publishing table row count.');
 for(let y=0;y<rows.length;y++){
  const row=rows[y];if(row.type!=='tableRow'||!Array.isArray(row.content))throw Error('Invalid publishing table row.');
  if(header&&row.content.length&&row.content.every(c=>c.type==='tableHeader'))head++;else header=false;
  let x=0;
  for(const cell of row.content){
   while(grid[y][x])x++;
   const w=cell.attrs?.colspan??1,h=cell.attrs?.rowspan??1;
   if(!['tableCell','tableHeader'].includes(cell.type)||x+w>12||y+h>rows.length||w<1||h<1)throw Error('Unsupported publishing table span.');
   for(let r=y;r<y+h;r++)for(let c=x;c<x+w;c++){if(grid[r][c])throw Error('Overlapping table cells.');grid[r][c]=true;}
   cells.push({x,y,w,h,cell});width=Math.max(width,x+w);x+=w;
  }
 }
 if(!width||grid.some(row=>row.length!==width||Array.from({length:width},(_,i)=>row[i]).some(v=>!v)))throw Error('Publishing table must be rectangular.');
 if(cells.some(c=>c.y<head&&c.y+c.h>head))throw Error('Merged cells cannot cross repeating header boundary.');
 return {width,head,cells};
}
export function exportTypstProject(rich,{title='Untitled',author='',abstract='',template='article',printDocument=false}={}){
 validateRich(rich,true);
 if(typeof printDocument!=='boolean'||!['article','report','notes'].includes(template)||typeof title!=='string'||title.length>120||typeof author!=='string'||author.length>200||typeof abstract!=='string'||abstract.length>4000)throw Error('Invalid publication options.');
 const targets=academicIndex(rich.content),research=researchIndex(rich.content),warnings=new Set(),assets={};let imageIndex=0,layout=rich.layout??DEFAULT_LAYOUT,numbered=0;
 const label=id=>'<office-'+id+'>';
 const citeLabel=id=>'<cite-'+id+'>';
 function pageSetup(p,page){
  const numbering=page.pageNumbers?'numbering: "1", ':'numbering: none, ';
  const header=page.header?'header: ['+text(page.header)+'], ':'header: none, ';
  // The counter is evaluated in the actual footer's page context, not when
  // constructing the page set rule. An empty footer explicitly resets prior sections.
  const footer=page.footer?(page.pageNumbers?'footer: context [#grid(columns: (1fr, auto), ['+text(page.footer)+'], [#counter(page).display("1")])], ':'footer: ['+text(page.footer)+'], '):'footer: auto, ';
  return '#set page(paper: '+q(p.paper==='Letter'?'us-letter':'a4')+', flipped: '+(p.orientation==='landscape')+', margin: '+p.margin+'mm, '+numbering+header+footer+' )\n';
 }
 function marked(n){
  let s=text(n.text);
  for(const m of n.marks??[]){
   if(m.type==='officeCharacterStyle')continue;
   if(m.type==='typography'){
    const args=[];if(m.attrs.font){const family=fonts[m.attrs.font];if(!family)throw Error('Unsupported publication font.');args.push('font: ('+q(family)+', "Noto Serif CJK KR")');if(!['serif','sans','mono'].includes(m.attrs.font))warnings.add('System fonts are mapped to local DejaVu equivalents.');}
    if(m.attrs.size!=null)args.push('size: '+m.attrs.size+'pt');
    if(m.attrs.color)args.push('fill: rgb('+q(colorCSS(m.attrs.color))+')');
    if(args.length)s=wrap('text('+args.join(', ')+')',s);
   }else if(m.type==='link')s=wrap('link('+q(m.attrs.href)+')',s);
   else if(m.type==='highlight')s=wrap('highlight(fill: rgb('+q(m.attrs.color)+'))',s);
   else if(m.type==='code')s=wrap('text(font: "DejaVu Sans Mono")',s);
   else if(Object.hasOwn({bold:1,italic:1,underline:1,strike:1,subscript:1,superscript:1},m.type))s=wrap({bold:'strong',italic:'emph',underline:'underline',strike:'strike',subscript:'sub',superscript:'super'}[m.type],s);
   else throw Error('Unsupported publication text mark: '+m.type);
  }
  return s;
 }
 function blockStyle(n,kind){return n.attrs?.officeBlockStyleId?blockStylePreset(kind,n.attrs.officeBlockStyleId,rich.content.attrs.officeStyles):null;}
 function styledText(p,body){if(!p)return body;const args=[];if(p.font)args.push('font: ('+q(fonts[p.font])+', "Noto Serif CJK KR")');if(p.sizePt)args.push('size: '+p.sizePt+'pt');if(p.color)args.push('fill: rgb('+q(p.color)+')');return args.length?'#set text('+args.join(', ')+')\n'+body:body;}
 function walk(n){
  const a=n.attrs??{},children=()=> (n.content??[]).map(walk).join('');
  switch(n.type){
   case 'doc':return children();
   case 'text':return marked(n);
   case 'paragraph':{
    let content=children(),par=[];
    if(a.officeAlign==='justify')par.push('justify: true');else if(a.officeAlign)par.push('justify: false');
    if(a.officeSpacing!=null){par.push('leading: '+Math.max(.15,a.officeSpacing-.8).toFixed(2)+'em');warnings.add('Line spacing is approximated for the publication font metrics.');}
    if(a.officeFirstLine>0)par.push('first-line-indent: '+a.officeFirstLine+'pt');
    if(a.officeFirstLine<0)par.push('hanging-indent: '+(-a.officeFirstLine)+'pt');
    if(par.length)content='#set par('+par.join(', ')+')\n'+content;
    if(['left','right','center'].includes(a.officeAlign))content=wrap('align('+a.officeAlign+')',content);
    const block=[];if(a.officeBefore!=null)block.push('above: '+a.officeBefore+'pt');if(a.officeAfter!=null)block.push('below: '+a.officeAfter+'pt');
    if(a.officeIndent||a.officeRightIndent)block.push('inset: (left: '+(a.officeIndent??0)+'pt, right: '+(a.officeRightIndent??0)+'pt)');
    return (block.length?wrap('block('+block.join(', ')+')',content):par.length?wrap('block',content):content)+'\n\n';
   }
   case 'heading':return wrap('heading(level: '+a.level+')',children())+'\n';
   case 'officePageBreak':return '#pagebreak()\n';
   case 'officeSectionBreak':layout=a.layout;return pageSetup(layout,a.page);
   case 'officeFootnote':return wrap('footnote',text(a.text));
   case 'hardBreak':return '#linebreak()';
   case 'horizontalRule':return '#line(length: 100%)\n\n';
   case 'blockquote':return wrap('quote(block: true)',children())+'\n\n';
   case 'bulletList':case 'orderedList':{
    if(n.content?.some(c=>c.type!=='listItem'))throw Error('Invalid publication list.');
    const args=(n.content??[]).map(c=>'['+walk(c).trimEnd()+']');
    return '#'+(n.type==='bulletList'?'list(':'enum(start: '+(a.start??1)+', ')+args.join(', ')+')\n\n';
   }
   case 'listItem':return children();
   case 'codeBlock':return '#raw('+q((n.content??[]).map(c=>c.text??'').join(''))+', block: true'+(a.language?', lang: '+q(a.language):'')+')\n\n';
   case 'inlineEquation':return '$'+translateTypstMath(a.latex)+'$';
   case 'displayEquation':{
    const math=translateTypstMath(a.latex),anchor=a.numbered&&a.id?' '+label(a.id):'';
    if(a.numbered){numbered++;return '#block[\n#set math.equation(numbering: "(1)")\n$ '+math+' $\n]'+anchor+'\n\n';}
    return '$ '+math+' $\n\n';
   }
   case 'academicBlock':{const p=blockStyle(n,'academic');const args=['fill: rgb('+q(p?.background??'#f4f6fa')+')','inset: 8pt','radius: 3pt','width: 100%'];if(p?.borderWidthPt!==undefined||p?.borderColor)args.push('stroke: '+(p.borderWidthPt??1)+'pt + rgb('+q(p.borderColor??'#6485b6')+')');return '#block('+args.join(', ')+')['+styledText(p,'#strong['+text(targetText(targets.get(a.id)))+']\n\n'+children())+'] '+label(a.id)+'\n\n';}
   case 'academicReference':{if(a.targetDocumentId)throw Error('Cross-chapter references require manuscript publication.');const t=targets.get(a.targetId);if(!t)throw Error('Unresolved academic reference: '+a.targetId);return wrap('link('+label(t.id)+')',text(targetText(t)));}
   case 'researchCitation':if(!research.sources.has(a.sourceId))throw Error('Missing publication citation source: '+a.sourceId);return wrap('link('+citeLabel(a.sourceId)+')',text(citationText(research,a.sourceId)));
   case 'researchCatalog':return '';
   case 'officeImage':{
    const data=checkPublicationImage(imageBytes(a.src)),path='assets/image-'+(++imageIndex)+'.'+(data.mime==='jpeg'?'jpg':'png');assets[path]=data.bytes;
    const maxPt=(pageWidth(layout)-2*layout.margin)*72/25.4;
    return '#image('+q(path)+', width: '+Math.min(maxPt,a.width*.75).toFixed(2)+'pt, alt: '+q(a.alt)+')\n\n';
   }
   case 'table':{
    const {width,head,cells}=tableGrid(n),p=blockStyle(n,'table'),styleArgs=[];
    if(p){if(p.background)styleArgs.push('fill: rgb('+q(p.background)+')');if(p.borderWidthPt!==undefined||p.borderColor)styleArgs.push('stroke: '+(p.borderWidthPt??.5)+'pt + rgb('+q(p.borderColor??'#d1d5db')+')');if(p.cellPaddingPt!==undefined)styleArgs.push('inset: '+p.cellPaddingPt+'pt');}
    const emit=c=>{
     if(c.cell.content?.some(x=>['heading','table','officeSectionBreak','officePageBreak'].includes(x.type)))throw Error('Unsupported nested publication table content.');
     if(c.cell.attrs?.colwidth?.some(x=>x>0))warnings.add('Table column widths are normalized to equal widths.');
     const args=['colspan: '+c.w,'rowspan: '+c.h];
     if(c.cell.attrs?.align)args.push('align: '+c.cell.attrs.align);
     let body=(c.cell.content??[]).map(walk).join('').trimEnd();if(c.cell.type==='tableHeader')body=wrap('strong',body);
     return 'table.cell('+args.join(', ')+')['+body+']';
    };
    const h=cells.filter(c=>c.y<head),b=cells.filter(c=>c.y>=head);
    return (p?'#block['+styledText(p,''):'')+'#table(columns: ('+Array(width).fill('1fr').join(', ')+',), '+(styleArgs.length?styleArgs.join(', ')+', ':'')+[...(h.length?['table.header(repeat: true, '+h.map(emit).join(', ')+')']:[]),...b.map(emit)].join(', ')+')'+(p?']':'')+'\n\n';
   }
   default:throw Error('Unsupported Typst publication node: '+n.type);
  }
 }
 const firstPage=pageSetup(layout,rich.page??PAGE_DEFAULTS);
 const body=walk(rich.content);
 const bibliography=research.ordered.length?'#heading(level: 1, numbering: none)['+text('References')+']\n'+research.ordered.map(id=>'#block['+text(citationText(research,id)+' '+sourceText(research.sources.get(id)))+'] '+citeLabel(id)+'\n').join(''):'';
 if(rich.content.attrs?.officeStyles)warnings.add('Linked Office styles are exported as concrete publication formatting.');
 const front=printDocument?'':'#align(center)[#text(size: 22pt, weight: "bold")['+text(title)+']'+(author?'\\\n'+text(author):'')+']\n\n'+(abstract?'#heading(level: 1, numbering: none)['+text('Abstract')+']\n'+text(abstract)+'\n\n':'')+(template==='article'?'':'#outline()\n#pagebreak()\n');
 const source='#set document(title: '+q(title)+(author?', author: '+q(author):'')+')\n'+firstPage+'#set text(font: ("DejaVu Serif", "Noto Serif CJK KR"), size: '+(printDocument||template==='article'?11:12)+'pt)\n#show math.equation: set text(font: "Latin Modern Math")\n#set heading(numbering: '+(printDocument?'none':'"1."')+')\n'+front+body+bibliography;
 if(new TextEncoder().encode(source).length>4000000)throw Error('Publication source exceeds the size limit.');
 return {source,assets,warnings:[...warnings]};
}
export function typstProjectZip(project){
 return zipStore({'main.typ':project.source,...project.assets,...(project.manifest?{'manuscript.json':JSON.stringify(project.manifest,null,2)}:{}),'README.txt':'Compile main.typ using Typst 0.14 or newer with DejaVu, Noto Serif CJK KR and Latin Modern Math installed.\n\n'+(project.warnings.length?'Publication warnings:\n'+project.warnings.join('\n'):'No projection warnings.')+'\n'});
}
