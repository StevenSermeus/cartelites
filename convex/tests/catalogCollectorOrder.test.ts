import test from 'node:test';
import assert from 'node:assert/strict';
import {convexTest} from 'convex-test';
import {makeFunctionReference} from 'convex/server';
import legacy from '../functions/schema';
import canonical from '../rebuild/functions/schema';
import {catalogPlanDigest} from '../shared/catalogDigest';
import {compareCollectorNumbers} from '../shared/catalogCollectorOrder';
const m=(name:string)=>makeFunctionReference<'mutation'>('catalog:'+name),q=makeFunctionReference<'query'>('catalog:search');
test('collector numbers compare numerically with prefixes, suffixes, totals and missing values',()=>{
 assert.ok(compareCollectorNumbers('2','10')<0);assert.ok(compareCollectorNumbers('TG2','TG10')<0);
 assert.equal(compareCollectorNumbers('001/102','1/203'),0);assert.ok(compareCollectorNumbers('1a','2')<0);
 assert.ok(compareCollectorNumbers(undefined,'203/XY-P')>0);
 assert.ok(compareCollectorNumbers('99999999999999999999','100000000000000000000')<0);
});
for(const [label,schema,folder]of [['legacy',legacy,'../functions'],['canonical',canonical,'../rebuild/functions']]as const){
 test(`${label} whole set is collector ordered across pages and filtered before slicing`,async()=>{
  const t=convexTest(schema,{'./functions/catalog.ts':()=>import(folder+'/catalog'),'./functions/_generated/server.js':()=>import(folder+'/_generated/server.js')});
  const numbers=['TG10','10','2','203/XY-P','1a','TG2','1'];
  const records:any[]=[{kind:'game',id:'pokemon',gameId:'pokemon',name:'Pokémon'},{kind:'set',id:'s',gameId:'pokemon',language:'ja',name:'Promos',category:'promo'},...numbers.map((number,i)=>({kind:'card',id:'c'+i,gameId:'pokemon',language:'ja',setId:'s',name:'Card',number,code:'XY-P',category:'promo'}))];
  const {importId}=await t.mutation(m('begin'),{sourceId:'pokemon',gameId:'pokemon',version:'numbers',checksum:catalogPlanDigest(records),expectedRecords:records.length,expectedBatches:Math.ceil(records.length/8),languages:['ja'],attribution:'fixture'});
  for(let i=0;i<records.length;i+=8)await t.mutation(m('batch'),{importId,batchKey:String(i/8),records:records.slice(i,i+8)});
  while(!(await t.mutation(m('validate'),{importId})).complete){}
  await t.mutation(m('publish'),{importId});
  for(const language of ['ja','all']){
   let cursor:string|undefined;const found:string[]=[];
   do{const page:any=await t.query(q,{gameId:'pokemon',language,setId:'s',size:2,cursor});found.push(...page.items.map((row:any)=>row.number));cursor=page.nextCursor??undefined;}while(cursor);
   assert.deepEqual(found,['1','1a','2','10','203/XY-P','TG2','TG10']);
  }
  const filtered:any=await t.query(q,{gameId:'pokemon',language:'ja',setId:'s',query:'203-XYP',size:1});
  assert.deepEqual(filtered.items.map((row:any)=>row.number),['203/XY-P']);assert.equal(filtered.nextCursor,null);
  const first:any=await t.query(q,{gameId:'pokemon',language:'ja',setId:'s',size:2});
  await assert.rejects(t.query(q,{gameId:'pokemon',language:'ja',setId:'s',query:'10',cursor:first.nextCursor}),/INVALID_CURSOR/);
 });
}
