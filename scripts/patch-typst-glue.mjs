// Only exact generated wasm-bindgen imports observed in the qualified 0.7.0
// bundle are replaced. Unknown source is rejected; no general evaluator.
export function patchTypstGlue(js){
 const anchor='__wbg_new_no_args_cb138f77cf6151ee',at=js.indexOf(anchor);
 if(at<0||js.indexOf(anchor,at+anchor.length)>=0)throw Error('Expected exactly one pinned constant-function import.');
 const match=/new Function\(\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*\)/.exec(js.slice(at,at+600));
 if(!match)throw Error('Unexpected pinned constant-function import.');
 const replacement=String.raw`((code)=>{const s=code.trim();if(s==="return 0"||s==="return 0;")return function(){return 0;};if(s==="return true"||s==="return true;")return function(){return true;};if(s==="throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()')"||s==="throw new Error('Dummy AccessModel, please initialize compiler with withAccessModel()');")return function(){throw Error("Dummy AccessModel invoked; local access model must be configured.");};if(s==="throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()')"||s==="throw new Error('Dummy Registry, please initialize compiler with withPackageRegistry()');")return function(){throw Error("Dummy Registry invoked; package access is prohibited.");};throw Error("Unexpected dynamic compiler glue.");})`+'('+match[1]+')';
 const offset=at+match.index;js=js.slice(0,offset)+replacement+js.slice(offset+match[0].length);
 const argAnchor='__wbg_new_with_args_df9e7125ffe55248',argAt=js.indexOf(argAnchor);
 if(argAt<0||js.indexOf(argAnchor,argAt+argAnchor.length)>=0)throw Error('Expected exactly one pinned argument-function import.');
 const argMatch=/new Function\(\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*,\s*(getStringFromWasm\d*\(\s*[\w$]+\s*,\s*[\w$]+\s*\))\s*\)/.exec(js.slice(argAt,argAt+800));
 if(!argMatch)throw Error('Unexpected pinned argument-function import.');
 const argReplacement='((params,body)=>{if(params.trim()==="path"&&(body.trim()==="return path"||body.trim()==="return path;"))return function(path){return path;};throw Error("Unapproved dynamic compiler argument function.");})('+argMatch[1]+','+argMatch[2]+')';
 return js.slice(0,argAt+argMatch.index)+argReplacement+js.slice(argAt+argMatch.index+argMatch[0].length);
}
