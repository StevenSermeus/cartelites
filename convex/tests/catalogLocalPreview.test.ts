import test from 'node:test';
import assert from 'node:assert/strict';
import {convexTest} from 'convex-test';
import {makeFunctionReference} from 'convex/server';
import schema from '../functions/schema';
import {catalogPlanDigest} from '../shared/catalogDigest';
const modules={'./functions/catalog.ts':()=>import('../functions/catalog'),'./functions/_generated/server.js':()=>import('../functions/_generated/server.js')};
const m=(name:string)=>makeFunctionReference<'mutation'>('catalog:'+name),q=(name:string)=>makeFunctionReference<'query'>('catalog:'+name);
test('local preview exposes data without certifying it and can be finalized normally; remote denied',async()=>{
 const prior=process.env.CONVEX_SITE_URL;
 try{
  const t=convexTest(schema,modules),records=[{kind:'game' as const,id:'pokemon',gameId:'pokemon',name:'Pokémon'}];
  const run=await t.mutation(m('begin'),{sourceId:'pokemon',gameId:'pokemon',version:'preview-test',checksum:catalogPlanDigest(records),expectedRecords:1,expectedBatches:1,languages:['ja'],attribution:'fixture'});
  await t.mutation(m('batch'),{importId:run.importId,batchKey:'0',records});
  Object.assign(process.env,{CONVEX_SITE_URL:'https://remote.convex.site'});
  await assert.rejects(t.mutation(m('publishLocalPreview'),{importId:run.importId}),/LOCAL_ONLY/);
  Object.assign(process.env,{CONVEX_SITE_URL:'http://127.0.0.1:3211'});
  assert.equal((await t.mutation(m('publishLocalPreview'),{importId:run.importId})).provisional,true);
  let status:any=await t.query(q('status'),{importId:run.importId});
  assert.equal(status.status,'staging');assert.equal(status.validated,0);assert.equal(status.currentVersion,'preview:preview-test');
  assert.equal((await t.query(q('games'),{})).items.length,1);
  await assert.rejects(t.mutation(m('publish'),{importId:run.importId}),/NOT_VALIDATED/);
  while(status.status!=='ready'){await t.mutation(m('validate'),{importId:run.importId});status=await t.query(q('status'),{importId:run.importId});}
  await t.mutation(m('publish'),{importId:run.importId});
  status=await t.query(q('status'),{importId:run.importId});assert.equal(status.status,'published');assert.equal(status.currentVersion,'preview-test');
 }finally{if(prior===undefined)delete process.env.CONVEX_SITE_URL;else Object.assign(process.env,{CONVEX_SITE_URL:prior});}
});
