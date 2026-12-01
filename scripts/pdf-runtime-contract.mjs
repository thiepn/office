// Static packaging contract; no dependencies, secrets or hosting actions.
export const runtimeRoot='assets/v3/pdf-runtime/';
export const chunkLimit=8*1024*1024,assetLimit=25*1024*1024;
export const fontSources=Object.freeze({
 'latin.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf',
 'latin-bold.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf',
 'latin-italic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSerif-Italic.ttf',
 'latin-bolditalic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSerif-BoldItalic.ttf',
 'sans.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf',
 'sans-bold.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf',
 'sans-italic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSans-Oblique.ttf',
 'sans-bolditalic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSans-BoldOblique.ttf',
 'mono.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf',
 'mono-bold.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf',
 'mono-italic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Oblique.ttf',
 'mono-bolditalic.ttf':'/usr/share/fonts/truetype/dejavu/DejaVuSansMono-BoldOblique.ttf',
 'math.otf':'/usr/share/texmf/fonts/opentype/public/lm-math/latinmodern-math.otf',
 'cjk.ttc':'/usr/share/fonts/opentype/noto/NotoSerifCJK-Regular.ttc',
 'cjk-bold.ttc':'/usr/share/fonts/opentype/noto/NotoSerifCJK-Bold.ttc'
});
export const binaryNames=Object.freeze(['compiler.wasm',...Object.keys(fontSources)]);
export const licenseNames=Object.freeze(['license-dejavu-core.txt','license-dejavu-extra.txt','license-lmodern.txt','license-noto-cjk.txt','license-typst-ts.txt','license-typst-compiler.txt','license-idb.txt','source-option-ext-0.2.0.crate','license-rust-dependencies.txt',"source-fxhash-0.2.1.crate","source-glidesort-0.1.2.crate","source-seahash-4.1.0.crate","source-krilla-0.6.0.crate","source-krilla-svg-0.3.0.crate"]);
const hash=/^[a-f0-9]{64}$/;
export function validateRuntimeManifest(m){
 const exact=(v,ks)=>v&&typeof v==='object'&&!Array.isArray(v)&&Object.keys(v).sort().join('|')===ks.slice().sort().join('|');
 if(!exact(m,['version','lockHash','assets','licenses','worker'])||m.version!==1||!hash.test(m.lockHash)||!exact(m.assets,binaryNames)||!exact(m.licenses,licenseNames))throw Error('Invalid PDF runtime manifest.');
 const meta=(v,max)=>exact(v,['bytes','sha256'])&&Number.isSafeInteger(v.bytes)&&v.bytes>0&&v.bytes<=max&&hash.test(v.sha256);
 if(!meta(m.worker,assetLimit))throw Error('Invalid PDF worker manifest.');
 const files={'worker.js':m.worker};
 for(const name of binaryNames){
  const v=m.assets[name];if(!exact(v,['bytes','sha256','parts'])||!Number.isSafeInteger(v.bytes)||v.bytes<1||v.bytes>80*1024*1024||!hash.test(v.sha256)||!Array.isArray(v.parts)||v.parts.length!==Math.ceil(v.bytes/chunkLimit))throw Error('Invalid PDF asset: '+name);
  let size=0;for(let i=0;i<v.parts.length;i++){
   const part=v.parts[i];if(!meta(part,chunkLimit)||part.bytes!==Math.min(chunkLimit,v.bytes-size))throw Error('Invalid PDF asset part: '+name);
   files[name+'.part'+i]=part;size+=part.bytes;
  }
  if(size!==v.bytes)throw Error('Invalid PDF asset size.');
 }
 for(const name of licenseNames){if(!meta(m.licenses[name],assetLimit))throw Error('Missing PDF redistribution license: '+name);files[name]=m.licenses[name];}
 return files;
}
