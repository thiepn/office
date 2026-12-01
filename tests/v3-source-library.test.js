import test from 'node:test';
import assert from 'node:assert/strict';
import {copyLibrarySource,validateLibrarySource,normalizedDOI} from '../assets/v3/source-library.js';
const source={id:'11111111-1111-4111-8111-111111111111',key:'paper',type:'article',fields:{title:'Paper',doi:'https://doi.org/10.1000/ABC'}};
const row={id:'library-1',source,addedAt:'2026-01-01T00:00:00Z',origin:null};
test('source library copies preserve distinct identities, key conflicts and DOI warnings',()=>{
 assert.equal(validateLibrarySource(row),row);
 assert.equal(normalizedDOI(source),'10.1000/abc');
 const other={...source,id:'22222222-2222-4222-8222-222222222222',fields:{...source.fields,title:'Other'}};
 const original=JSON.stringify(other),result=copyLibrarySource(row,[other],()=> '33333333-3333-4333-8333-333333333333');
 assert.equal(result.source.key,'paper-2');assert.equal(result.source.id,'33333333-3333-4333-8333-333333333333');
 assert.equal(result.doiConflict,true);assert.equal(JSON.stringify(other),original);
 assert.equal(copyLibrarySource(row,[source]).created,false);
});
