import test from 'node:test';
import assert from 'node:assert/strict';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import { catalogBatchDigest, catalogPlanDigest, canonicalCatalogRecord, emptyCatalogDigest } from '../shared/catalogDigest';
import { catalogEntityTables, catalogKinds } from '../shared/catalogSchema';
import { catalogSearchTerms } from '../shared/catalog';
const m = (name: string) => makeFunctionReference<'mutation'>('catalog:' + name);
const q = (name: string) => makeFunctionReference<'query'>('catalog:' + name);
const rows: any[] = [
  {kind:'game',id:'pokemon',gameId:'pokemon',name:'Pokémon'},
  {kind:'set',id:'set',gameId:'pokemon',language:'ja',name:'Fixture'},
  ...Array.from({length:70}, (_,i)=>({kind:'card',id:'c'+String(i).padStart(3,'0'),gameId:'pokemon',language:'ja',setId:'set',name:'ピカチュウ '+i,number:String(i+1)})),
];
const names = [...catalogKinds.map(k=>catalogEntityTables[k]),'catalogSearchTerms'];
function fixture(records=rows){
  const data: Record<string,any[]> = Object.fromEntries(names.map(name=>[name,[]]));
  for(const record of records){
    data[catalogEntityTables[record.kind as keyof typeof catalogEntityTables]].push({...record,sourceId:'pokemon',digest:canonicalCatalogRecord(record)});
    if(record.kind==='card')for(const term of catalogSearchTerms(record))data.catalogSearchTerms.push({cardId:record.id,term,language:record.language,setId:record.setId});
  }
  for(const name of names)data[name].sort((a,b)=>{for(const key of name==='catalogSearchTerms'?['cardId','term','language','setId']:['id']){const c=Buffer.compare(Buffer.from(a[key]),Buffer.from(b[key]));if(c)return c;}return 0;});
  const tables=names.map(table=>({table,count:data[table].length,digest:data[table].reduce((d,row)=>catalogBatchDigest(d,[row]),emptyCatalogDigest)}));
  return {data,args:{sourceId:'pokemon',gameId:'pokemon',version:'native-fixture',checksum:catalogPlanDigest(records),expectedRecords:records.length,expectedBatches:Math.ceil(records.length/8),attribution:'Fixture',languages:['ja'],tables}};

}
async function insert(t:any,id:string,data:Record<string,any[]>){await t.run(async(ctx:any)=>{for(const [table,rows]of Object.entries(data))for(const row of rows)await ctx.db.insert(table,{...row,generation:id});});}
async function audit(t:any,id:string){for(let i=0;i<100;i++)if((await t.mutation(m('nativeAudit'),{importId:id})).complete)return;throw Error('audit not complete');}
async function validate(t:any,id:string){for(let i=0;i<100;i++)if((await t.mutation(m('validate'),{importId:id})).complete)return;throw Error('validation not complete');}
for(const [label,schema,path]of [['legacy',legacySchema,'../functions'],['canonical',canonicalSchema,'../rebuild/functions']]as const){
 const modules={'./functions/catalog.ts':()=>import(path+'/catalog'),'./functions/_generated/server.js':()=>import(path+'/_generated/server.js')};
 test(`${label} native import audits bounded pages, resumes, validates and publishes`,async()=>{
  const t=convexTest(schema,modules), f=fixture(), {importId}=await t.mutation(m('nativeBegin'),f.args);
  assert.equal((await t.mutation(m('nativeBegin'),f.args)).importId,importId);
  await assert.rejects(t.mutation(m('validate'),{importId}),/AUDIT_REQUIRED/);
  await assert.rejects(t.mutation(m('batch'),{importId,batchKey:'0',records:[rows[0]]}),/NATIVE_BATCH_FORBIDDEN/);
  await insert(t,importId,f.data);
  for(let i=0;i<4;i++)await t.mutation(m('nativeAudit'),{importId});
  assert.equal((await t.query(q('status'),{importId})).nativeCount,64);
  await audit(t,importId); await audit(t,importId);
  await validate(t,importId);await t.mutation(m('publish'),{importId});
  assert.equal((await t.query(q('status'),{importId})).currentlyPublished,true);
  const set=await t.run((ctx:any)=>ctx.db.query('catalogSets').first());assert.equal(set.checklistCount,70);
  await assert.rejects(t.mutation(m('nativeBegin'),{...f.args,version:'new'}),/INITIAL_IMPORT_ONLY/);
 });
 test(`${label} native incomplete append and malformed content cannot publish`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await insert(t,importId,{catalogGames:f.data.catalogGames});
  await assert.rejects(audit(t,importId),/CONTENT_MISMATCH/);
  await assert.rejects(t.mutation(m('publish'),{importId}),/NOT_VALIDATED/);
  // Completing a known partial fixture resumes the audit; CLI never automatically re-appends uncertain files.
  const rest={...f.data};delete rest.catalogGames;await insert(t,importId,rest);await audit(t,importId);
  await validate(t,importId);await t.mutation(m('publish'),{importId});
 });
 test(`${label} native duplicate entity IDs fail across audit page boundaries`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  f.data.catalogCards.splice(64,0,f.data.catalogCards[63]);await insert(t,importId,f.data);
  await assert.rejects(audit(t,importId),/NATIVE_DUPLICATE/);
 });
 test(`${label} native modified entity and missing search postings fail integrity`,async()=>{
  for(const mode of ['changed','missing-search']){
   const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
   if(mode==='changed')f.data.catalogCards[0].name='Changed';else f.data.catalogSearchTerms.pop();
   await insert(t,importId,f.data);await assert.rejects(audit(t,importId),/INVALID_RECORD|CONTENT_MISMATCH/);
  }
 });
 test(`${label} native manifest mismatch and dangling references fail closed`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await assert.rejects(t.mutation(m('nativeBegin'),{...f.args,tables:f.args.tables.map((x,i)=>i===0?{...x,digest:'f'.repeat(64)}:x)}),/VERSION_CONFLICT/);
  const badRows=rows.map(r=>r.kind==='card'?{...r,setId:'missing'}:r),bad=fixture(badRows);
  const next=await t.mutation(m('nativeBegin'),{...bad.args,version:'bad-references'});await insert(t,next.importId,bad.data);await audit(t,next.importId);
  await assert.rejects(validate(t,next.importId),/DANGLING_REFERENCE/);
  assert.equal((await t.query(q('status'),{importId})).currentlyPublished,false);
 });
 test(`${label} stopped native recovery resumes, deduplicates, fills missing terms and preserves publication`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  const missing=f.data.catalogSearchTerms.pop();
  f.data.catalogSearchTerms.push({...f.data.catalogSearchTerms[0]});
  await insert(t,importId,f.data);
  const args={importId,expectedVersion:f.args.version};
  await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  await assert.rejects(t.mutation(m('publishNativePreview'),{...args,completedTables:f.args.tables}),/RECOVERY_PENDING/);
  await t.mutation(m('recoverNativeSearch'),{...args,batchSize:3});
  // Older saved recovery states may predate the optional duplicate counter.
  await t.run(async(ctx:any)=>{const imp=await ctx.db.get(importId);const state={...imp.nativeSearchRecovery};delete state.removedDuplicates;await ctx.db.patch(importId,{nativeSearchRecovery:state});});
  const resumed=await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  assert.equal(resumed.processedCards,3);
  await assert.rejects(t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'other-job',uploadStopped:true}),/JOB_CONFLICT/);
  let state:any;
  for(let i=0;i<30;i++){state=await t.mutation(m('recoverNativeSearch'),args);if(state.done)break;}
  assert.equal(state.done,true);assert.equal(state.processedCards,70);assert.equal(state.inserted,1);
  assert.deepEqual(await t.mutation(m('recoverNativeSearch'),args),state);
  assert.equal((await t.query(q('status'),{importId})).currentlyPublished,false);
  const postings=await t.run((ctx:any)=>ctx.db.query('catalogSearchTerms').collect());
  assert.equal(postings.length,f.args.tables.at(-1)!.count);
  assert.equal(postings.filter((x:any)=>x.cardId===missing.cardId&&x.term===missing.term).length,1);
  await audit(t,importId);await validate(t,importId);await t.mutation(m('publish'),{importId});
  await assert.rejects(t.mutation(m('recoverNativeSearch'),args),/INVALID_STATE/);
 });
 test(`${label} recovery conflicts roll back and cannot affect a published source`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await insert(t,importId,f.data);
  const args={importId,expectedVersion:f.args.version};
  await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  await assert.rejects(t.mutation(m('recoverNativeSearch'),{...args,expectedVersion:'wrong'}),/VERSION_CONFLICT/);
  await t.run((ctx:any)=>ctx.db.insert('catalogSearchTerms',{...f.data.catalogSearchTerms[0],generation:importId,term:'unexpected'}));
  await assert.rejects(t.mutation(m('recoverNativeSearch'),args),/RECOVERY_CONFLICT/);
  assert.equal((await t.query(q('status'),{importId})).nativeSearchRecovery.processedCards,0);
  await t.run(async(ctx:any)=>{const source=await ctx.db.query('catalogSources').first();await ctx.db.patch(source._id,{publishedGeneration:'existing-generation'});});
  await assert.rejects(t.mutation(m('recoverNativeSearch'),args),/ALREADY_PUBLISHED/);
 });
 test(`${label} recovery accepts bounded batches and rejects invalid sizes without progress`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await insert(t,importId,f.data);
  const args={importId,expectedVersion:f.args.version};
  await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  for(const batchSize of [0,-1,1.5,7,100])await assert.rejects(t.mutation(m('recoverNativeSearch'),{...args,batchSize}),/INVALID_BATCH_SIZE/);
  assert.equal((await t.query(q('status'),{importId})).nativeSearchRecovery.processedCards,0);
  let total=0;
  for(const batchSize of [1,3,6]){total+=batchSize;assert.equal((await t.mutation(m('recoverNativeSearch'),{...args,batchSize})).processedCards,total);}
  assert.equal((await t.mutation(m('recoverNativeSearch'),args)).processedCards,total+6);
 });
 test(`${label} enlarged recovery rolls back all writes on a late-card conflict`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  f.data.catalogSearchTerms.push({...f.data.catalogSearchTerms[0]});
  await insert(t,importId,f.data);
  const args={importId,expectedVersion:f.args.version};
  await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  await t.run((ctx:any)=>ctx.db.insert('catalogSearchTerms',{generation:importId,cardId:'c005',setId:'set',language:'ja',term:'unexpected'}));
  const before=await t.run((ctx:any)=>ctx.db.query('catalogSearchTerms').collect());
  await assert.rejects(t.mutation(m('recoverNativeSearch'),args),/RECOVERY_CONFLICT/);
  assert.equal((await t.query(q('status'),{importId})).nativeSearchRecovery.processedCards,0);
  assert.deepEqual(await t.run((ctx:any)=>ctx.db.query('catalogSearchTerms').collect()),before);
 });
 test(`${label} recovery handles heavily duplicated cards with missing terms`,async()=>{
  const records=rows.slice(0,8).map(r=>r.kind==='card'?{...r,name:Array.from({length:300},(_,i)=>String(i)).join(' ')}:r),t=convexTest(schema,modules),f=fixture(records),{importId}=await t.mutation(m('nativeBegin'),f.args);
  f.data.catalogSearchTerms=f.data.catalogCards.flatMap((card:any)=>{const first=f.data.catalogSearchTerms.find((r:any)=>r.cardId===card.id);return Array.from({length:800},()=>({...first}));});
  await insert(t,importId,f.data);
  const args={importId,expectedVersion:f.args.version};
  await t.mutation(m('beginNativeSearchRecovery'),{...args,nativeJobId:'stopped-job',uploadStopped:true});
  let state=await t.mutation(m('recoverNativeSearch'),args);
  if(!state.done)state=await t.mutation(m('recoverNativeSearch'),args);
  assert.equal(state.done,true);assert.equal(state.processedCards,6);assert.equal(state.removedDuplicates,6*799);
  assert.equal(state.inserted,f.args.tables.at(-1)!.count-6);
  const postings=await t.run((ctx:any)=>ctx.db.query('catalogSearchTerms').collect());
  assert.equal(postings.length,f.args.tables.at(-1)!.count);
  await audit(t,importId);
 });
 test(`${label} native audit survives mixed digests and compaction between audit pages`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await insert(t,importId,f.data);
  for(let i=0;i<4;i++)await t.mutation(m('nativeAudit'),{importId});
  const before=await t.query(q('status'),{importId});
  for(const tableName of names.filter(n=>n!=='catalogSearchTerms')){
   let cursor=null;for(let i=0;i<10;i++){const page=await t.mutation(m('compactDigests'),{tableName,cursor});cursor=page.cursor;if(page.done)break;}
  }
  assert.equal((await t.query(q('status'),{importId})).nativeDigest,before.nativeDigest);
  assert.equal((await t.query(q('status'),{importId})).nativeCount,before.nativeCount);
  const card=await t.run((ctx:any)=>ctx.db.query('catalogCards').first());assert.match(card.digest,/^sha256:[a-f0-9]{64}$/);
  await audit(t,importId);await validate(t,importId);await t.mutation(m('publish'),{importId});
  assert.equal((await t.query(q('status'),{importId})).currentlyPublished,true);
 });
 test(`${label} compact native digests still reject changed content`,async()=>{
  const t=convexTest(schema,modules),f=fixture(),{importId}=await t.mutation(m('nativeBegin'),f.args);
  await insert(t,importId,f.data);
  await t.mutation(m('compactDigests'),{tableName:'catalogCards',cursor:null});
  await t.run(async(ctx:any)=>{const card=await ctx.db.query('catalogCards').first();await ctx.db.patch(card._id,{name:'Tampered'});});
  await assert.rejects(audit(t,importId),/INVALID_RECORD/);
 });

}
