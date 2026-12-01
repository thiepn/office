import {validateRich,safeLink} from './rich-format.js';
import {footnoteIndex} from './page-format.js';
// Semantic Markdown exchange, distinct from the immutable original Markdown.
// Reject content that cannot be expressed faithfully instead of returning the original.
const escapeText=s=>s.replace(/([\\\x60*_{}\[\]<>()#+\-.!|~&])/g,'\\$1');
export function exportMarkdown(rich){
 validateRich(rich,true);
 const warnings=new Set(),notes=footnoteIndex(rich.content);
 if(rich.layout||rich.page?.header||rich.page?.footer||rich.page?.pageNumbers)warnings.add('Physical page settings, headers and footers are not included.');
 function inline(n){
  if(n.type==='hardBreak')return '  \n';
  if(n.type==='officeFootnote')return '[^'+notes.get(n.attrs.id).number+']';
  if(n.type==='inlineEquation'){if(/[\r\n$]/.test(n.attrs.latex))throw Error('Equation cannot be represented safely in Markdown. Use LaTeX or native Office.');return '$'+n.attrs.latex+'$';}
  if(n.type!=='text')throw Error('Unsupported Markdown inline content: '+n.type+'. Use native Office or LaTeX.');
  const marks=n.marks??[],code=marks.some(m=>m.type==='code');
  let value=escapeText(n.text);
  if(code){if(marks.length!==1||/[\r\n\x60]/.test(n.text)||n.text.trim()!==n.text)throw Error('Complex inline code requires native Office export.');return '\x60'+n.text+'\x60';}
  // Preserve whitespace outside emphasis delimiters.
  const [_,before,core,after]=/^(\s*)([\s\S]*?)(\s*)$/.exec(value);value=core;
  for(const m of marks){
   if(m.type==='officeCharacterStyle'){warnings.add('Named character-style identity is not included.');continue;}
   if(m.type==='typography'||m.type==='highlight'){warnings.add('Font, color, size and highlight formatting are not included.');continue;}
   if(!value)continue;
   if(m.type==='bold')value='**'+value+'**';
   else if(m.type==='italic')value='*'+value+'*';
   else if(m.type==='strike')value='~~'+value+'~~';
   else if(m.type==='underline'||m.type==='subscript'||m.type==='superscript'){warnings.add('Underline and vertical text positioning are not included.');}
   else if(m.type==='link'){if(!safeLink(m.attrs.href)||/[<>\r\n]/.test(m.attrs.href))throw Error('Unsupported Markdown link.');value='['+value+'](<'+m.attrs.href+'>)';}
   else throw Error('Unsupported Markdown formatting.');
  }
  return before+value+after;
 }
 const text=n=>(n.content??[]).map(inline).join('');
 function block(n){
  if(n.attrs?.officeBlockStyleId)warnings.add('Linked block styles are not included.');
  if(['paragraph','heading'].includes(n.type)){
   if(Object.entries(n.attrs??{}).some(([k,v])=>k!=='level'&&v!==null&&v!==0))warnings.add('Paragraph alignment, indentation and spacing are not included.');
   return (n.type==='heading'?'#'.repeat(n.attrs.level)+' ':'')+text(n);
  }
  if(n.type==='horizontalRule')return '---';
  if(n.type==='officePageBreak'){warnings.add('Page breaks are not included.');return '';}
  if(n.type==='displayEquation'){if(n.attrs.numbered||/[\r\n$]/.test(n.attrs.latex))throw Error('Numbered or complex equations require LaTeX or native Office.');return '$$\n'+n.attrs.latex+'\n$$';}
  if(n.type==='blockquote')return (n.content??[]).map(block).join('\n\n').split('\n').map(l=>'> '+l).join('\n');
  if(n.type==='codeBlock'){
   const value=(n.content??[]).map(c=>c.text??'').join('');if(value.includes('\x60\x60\x60'))throw Error('Complex fenced code requires native Office.');
   return '\x60\x60\x60'+(n.attrs?.language??'')+'\n'+value+'\n\x60\x60\x60';
  }
  if(n.type==='bulletList'||n.type==='orderedList'){
   return (n.content??[]).map((item,i)=>{if(item.type!=='listItem'||!item.content?.length||item.content[0].type!=='paragraph')throw Error('Unsupported list structure.');const marker=n.type==='bulletList'?'- ':String((n.attrs?.start??1)+i)+'. ';const lines=item.content.map(block).join('\n\n').split('\n');return marker+lines[0]+lines.slice(1).map(l=>'\n'+' '.repeat(marker.length)+l).join('');}).join('\n');
  }
  if(n.type==='table'){
   const rows=n.content??[];const width=rows[0]?.content?.length;if(!width||rows.some(r=>r.content?.length!==width)||rows[0].content.some(c=>c.type!=='tableHeader'))throw Error('Markdown tables require a rectangular table with a header row.');
   const lines=rows.map(r=>r.content.map(c=>{if((c.attrs?.rowspan??1)!==1||(c.attrs?.colspan??1)!==1||c.content?.length!==1||c.content[0].type!=='paragraph')throw Error('Merged or complex tables require Word or native Office export.');const v=text(c.content[0]);if(/[\r\n]/.test(v))throw Error('Multiline table cells require Word or native Office.');return v;}));
   warnings.add('Table widths and cell styling are not included.');
   return [lines[0],Array(width).fill('---'),...lines.slice(1)].map(row=>'| '+row.join(' | ')+' |').join('\n');
  }
  throw Error('Markdown cannot preserve '+n.type+'. Use native Office, Word (supported content) or LaTeX.');
 }
 const current=rich.content.content.map(block).join('\n\n');
 const defs=Array.from(notes.values(),n=>'[^'+n.number+']: '+escapeText(n.text).replace(/\n/g,'\n    ')).join('\n');
 return {markdown:current+(defs?'\n\n'+defs:'')+'\n',warnings:[...warnings]};
}
