// Deliberately bounded TeX-to-Typst math translation. Only fixed grammar and
// fixed symbols are emitted; never splice raw TeX into executable Typst code.
const symbols=Object.freeze({
 ...Object.fromEntries('alpha beta gamma delta epsilon zeta eta theta iota kappa lambda mu nu xi pi rho sigma tau upsilon phi chi psi omega Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega'.split(' ').map(x=>[x,x])),
 sum:'sum',prod:'product',int:'integral',partial:'diff',nabla:'nabla',infty:'infinity',
 cdot:'dot',times:'times',div:'div',pm:'plus.minus',mp:'minus.plus',le:'<=',leq:'<=',ge:'>=',geq:'>=',neq:'!=',ne:'!=',approx:'approx',equiv:'equiv',sim:'tilde.op',to:'->',rightarrow:'->',leftarrow:'<-',leftrightarrow:'<->',Rightarrow:'=>',Leftarrow:'<=',Leftrightarrow:'<=>',mapsto:'|->',in:'in',notin:'in.not',subset:'subset',subseteq:'subset.eq',supset:'supset',supseteq:'supset.eq',cup:'union',cap:'inter',emptyset:'emptyset',forall:'forall',exists:'exists',neg:'not',land:'and',lor:'or',ldots:'dots.h',cdots:'dots.c',vdots:'dots.v',ddots:'dots.down',
 sin:'sin',cos:'cos',tan:'tan',log:'log',ln:'ln',exp:'exp',lim:'lim',min:'min',max:'max',sup:'sup',inf:'inf',det:'det',gcd:'gcd'
});
export function typstString(value){
 if(typeof value!=='string'||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(value))throw Error('Unsupported control character in publication text.');
 return JSON.stringify(value);
}
export function translateTypstMath(raw){
 if(typeof raw!=='string'||!raw.trim()||raw.length>2048||/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f#$%&@]/.test(raw))throw Error('Unsupported mathematical source for Typst.');
 let at=0,depth=0,steps=0;
 const ws=()=>{while(/\s/.test(raw[at]??'')&&at<raw.length)at++;};
 const fail=message=>{throw Error('Typst equation: '+message+' near character '+(at+1)+'. Use LaTeX export for unsupported constructs.');};
 function argument(){ws();if(raw[at]==='{'){at++;return sequence('}');}const value=atom();if(!value)fail('Expected argument');return value;}
 function literalText(){
  ws();if(raw[at++]!=='{')fail('Expected literal text group');
  const start=at;while(at<raw.length&&raw[at]!=='}'){if(/[\\{}]/.test(raw[at]))fail('Complex text group');at++;}
  if(at>=raw.length)fail('Unclosed text group');const value=raw.slice(start,at++);return typstString(value);
 }
 function atom(){
  ws();if(++steps>4096)fail('Complex equation');const c=raw[at++];
  if(c===undefined)fail('Unexpected end');
  if(c==='{')return '('+sequence('}')+')';
  if(c==='\\'){
   const m=/^[A-Za-z]+/.exec(raw.slice(at));
   if(!m){const token=raw[at++];if([',',';',':','!',' '].includes(token))return ' ';if(token==='|')return 'bar.v.double';fail('Unsupported escape');}
   const name=m[0];at+=name.length;
   if(['frac','dfrac','tfrac'].includes(name))return 'frac('+argument()+', '+argument()+')';
   if(name==='sqrt'){ws();if(raw[at]==='[')fail('Indexed roots are not supported yet');return 'sqrt('+argument()+')';}
   if(['mathbb','mathcal','mathfrak','mathbf','mathrm','mathsf','mathtt','mathit','boldsymbol'].includes(name)){
    const map={mathbb:'bb',mathcal:'cal',mathfrak:'frak',mathbf:'bold',mathrm:'upright',mathsf:'sans',mathtt:'mono',mathit:'italic',boldsymbol:'bold'};
    return map[name]+'('+argument()+')';
   }
   if(name==='text'||name==='operatorname')return (name==='text'?'text':'op')+'('+literalText()+')';
   if(Object.hasOwn(symbols,name))return symbols[name];
   if(['left','right'].includes(name)){ws();const d=raw[at++];if(!['(',')','[',']','|'].includes(d))fail('Unsupported scaled delimiter');return d;}
   if(['quad','qquad','displaystyle','textstyle','limits','nolimits'].includes(name))fail('Explicit spacing or limit-position directive is not supported');
   fail('Unsupported command \\' + name);
  }
  if(/[0-9]/.test(c)){const m=/^[0-9]*(?:\.[0-9]+)?/.exec(raw.slice(at))[0];at+=m.length;return c+m;}
  if(/[A-Za-z]/.test(c)||/[+\-=<>()[\]|,:.!?;]/.test(c))return c;
  if(c==='/')return '"/"'; // TeX literal slash is not Typst fraction syntax.
  fail('Unsupported token '+JSON.stringify(c));
 }
 function sequence(close=null){
  if(++depth>32)fail('Nesting limit');const parts=[];
  while(true){
   ws();if(at>=raw.length){if(close)fail('Unclosed group');break;}
   if(raw[at]===close){at++;break;}
   if(raw[at]==='}'||raw[at]==='^'||raw[at]==='_')fail('Unexpected group or script');
   let value=atom();ws();const scripts=new Set();
   while(raw[at]==='_'||raw[at]==='^'){
    const op=raw[at++];if(scripts.has(op))fail('Duplicate script');scripts.add(op);value+=op+'('+argument()+')';ws();
   }
   parts.push(value);
  }
  depth--;if(!parts.length)fail('Empty equation group');return parts.join(' ');
 }
 return sequence();
}
