import {PAGE_DEFAULTS} from '../../assets/page-format.js';
import {exportTypstProject} from '../../assets/v3/typst-export.js';
const text=t=>({type:'text',text:t}),p=(...content)=>({type:'paragraph',content}),cell=(type,t)=>({type,attrs:{colspan:1,rowspan:1,colwidth:null},content:[p(text(t))]});
const id='11111111-1111-4111-8111-111111111111',noteId='22222222-2222-4222-8222-222222222222',srcId='33333333-3333-4333-8333-333333333333';
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACAAAAAYCAIAAAAUMWhjAAAAn0lEQVR42tWW2wnAIAxFY3CczlToZAVnch/7IbRBSx7WFPRHFL3HXEM0lFLAsyE4t1i7bT+nS+d0/BHBgoDqjBegqlMGepydpsx8i5qERCfrzYDeXNEcA4Cq9wxGXQXo91MGry4Acjqa/ZRBMUyliaacu4f8lcgRiIHTeb5Q4oD6q2kqi5S2mtZE68EHq6mT+gNQGvrpPfBQB4Cw/K/iAuhJVrYJ1yWjAAAAAElFTkSuQmCC';
export const officeTypstFixture={version:2,originalMarkdown:'',page:{...PAGE_DEFAULTS,pageNumbers:true},content:{type:'doc',content:[
 {type:'heading',attrs:{level:1},content:[text('OfficeV3Source heading')]},
 p(text('OfficeV3Latin: Universität Köln. OfficeV3Korean: 수학 연구. Literal #import "never.typ".')),
 {type:'displayEquation',attrs:{latex:'\\int_0^1 x \\mathrm{d}x = \\frac{1}{2}',numbered:false}},
 p({type:'text',text:'OfficeV3Bold',marks:[{type:'bold'}]},text(' '),{type:'text',text:'OfficeV3Italic',marks:[{type:'italic'}]},text(' '),{type:'text',text:'OfficeV3Sans',marks:[{type:'typography',attrs:{font:'sans',size:11,color:'#202124'}}]},text(' '),{type:'text',text:'OfficeV3Mono',marks:[{type:'code'}]}),
 p(text('A footnote appears on this page.'),{type:'officeFootnote',attrs:{id:noteId,text:'OfficeV3Footnote'}}),
 {type:'table',content:[{type:'tableRow',content:[cell('tableHeader','Label'),cell('tableHeader','Value')]},{type:'tableRow',content:[cell('tableCell','OfficeV3Row'),cell('tableCell','42')]}]},
 {type:'academicBlock',attrs:{id,kind:'theorem',label:'sample'},content:[p(text('OfficeV3Theorem'))]},
 p(text('OfficeV3Reference: '),{type:'academicReference',attrs:{targetId:id}},text(' and citation '),{type:'researchCitation',attrs:{sourceId:srcId}}),
 {type:'officeImage',attrs:{src:png,alt:'OfficeV3Image',width:40}},
 {type:'officeSectionBreak',attrs:{layout:{paper:'Letter',orientation:'landscape',margin:20},page:{...PAGE_DEFAULTS,pageNumbers:true}}},
 {type:'heading',attrs:{level:1},content:[text('Second section')]},p(text('OfficeV3Landscape')),
 p(text('OfficeV3Matrix '),{type:'inlineEquation',attrs:{latex:'\\begin{pmatrix}1&2\\\\3&4\\end{pmatrix}'}}),
 p(text('OfficeV3Cases '),{type:'inlineEquation',attrs:{latex:'\\begin{cases}x&\\text{if }x>0\\\\0&\\text{otherwise}\\end{cases}'}}),
 p(text('OfficeV3Roots '),{type:'inlineEquation',attrs:{latex:'\\sqrt[3]{8}=2, \\binom{5}{2}=10'}}),
 {type:'researchCatalog',attrs:{sources:[{id:srcId,key:'ref',type:'book',fields:{title:'OfficeV3Bibliography',author:'Example'}}]}}
]}};
export const officeTypstProject=()=>exportTypstProject(officeTypstFixture,{title:'Office V3 manuscript'});
