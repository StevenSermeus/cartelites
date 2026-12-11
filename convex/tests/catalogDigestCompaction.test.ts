import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { convexTest } from 'convex-test';
import { makeFunctionReference } from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import { canonicalCatalogRecord, compactCatalogDigest, catalogPlanDigest } from '../shared/catalogDigest';
const m=(name:string)=>makeFunctionReference<'mutation'>('catalog:'+name);
const records=[{kind:'game',id:'pokemon',gameId:'pokemon',name:'Pokémon with a sufficiently descriptive name'}];
for(const [label,schema,path]of [['legacy',legacySchema,'../functions'],['canonical',canonicalSchema,'../rebuild/functions']]as const){
 const modules={'./functions/catalog.ts':()=>import(path+'/catalog'),'./functions/_generated/server.js':()=>import(path+'/_generated/server.js')};
 test(`${label} compact writes and migrated batch receipts preserve replay and conflict detection`,async()=>{
  const t=convexTest(schema,modules);
  const {importId}=await t.mutation(m('begin'),{sourceId:'pokemon',gameId:'pokemon',version:'digest',checksum:catalogPlanDigest(records),expectedRecords:1,expectedBatches:1,attribution:'test',languages:['en']});
  const args={importId,batchKey:'first',records};
  await t.mutation(m('batch'),args);
  const expected=compactCatalogDigest(canonicalCatalogRecord(records[0]));
  assert.equal(expected,'sha256:'+createHash('sha256').update(canonicalCatalogRecord(records[0])).digest('hex'));
  assert.equal((await t.run((ctx:any)=>ctx.db.query('catalogGames').first())).digest,expected);
  // Simulate receipts written by the previous deployed version.
  await t.run(async(ctx:any)=>{
   const receipt=await ctx.db.query('catalogImportBatches').first();await ctx.db.patch(receipt._id,{digest:JSON.stringify(records.map(canonicalCatalogRecord))});
   const seen=await ctx.db.query('catalogImportRecords').first();await ctx.db.patch(seen._id,{digest:canonicalCatalogRecord(records[0])});
  });
  assert.equal((await t.mutation(m('batch'),args)).replayed,true);
  for(const tableName of ['catalogImportRecords','catalogImportBatches'])await t.mutation(m('compactDigests'),{tableName,cursor:null});
  assert.equal((await t.mutation(m('batch'),args)).replayed,true);
  await assert.rejects(t.mutation(m('batch'),{...args,records:[{...records[0],name:'Changed'}]}),/BATCH_CONFLICT/);
  await assert.rejects(t.mutation(m('batch'),{...args,batchKey:'different',records:[{...records[0],name:'Changed'}]}),/DUPLICATE_CONFLICT/);
 });
 test(`${label} compaction dry run, replay and derived fields remain unchanged`,async()=>{
  const t=convexTest(schema,modules);
  const record={kind:'set',id:'set',gameId:'pokemon',language:'en',name:'Original set with a descriptive title'};
  const digest=canonicalCatalogRecord(record);
  const id=await t.run((ctx:any)=>ctx.db.insert('catalogSets',{...record,generation:'g',sourceId:'pokemon',digest,checklistCount:100}));
  const before=await t.run((ctx:any)=>ctx.db.get(id));
  const dry=await t.mutation(m('compactDigests'),{tableName:'catalogSets',cursor:null,dryRun:true});
  assert.equal(dry.compacted,1);assert.equal(dry.savedBytes,Buffer.byteLength(digest)-71);
  assert.deepEqual(await t.run((ctx:any)=>ctx.db.get(id)),before);
  await t.mutation(m('compactDigests'),{tableName:'catalogSets',cursor:null});
  assert.deepEqual(await t.run((ctx:any)=>ctx.db.get(id)),{...before,digest:compactCatalogDigest(digest)});
  assert.equal((await t.mutation(m('compactDigests'),{tableName:'catalogSets',cursor:null})).compacted,0);
  await assert.rejects(t.mutation(m('compactDigests'),{tableName:'accounts',cursor:null}),/TABLE_NOT_ALLOWED/);
 });
 test(`${label} malformed legacy digest aborts the entire compaction page`,async()=>{
  const t=convexTest(schema,modules);
  const digest=canonicalCatalogRecord(records[0]);
  await t.run(async(ctx:any)=>{await ctx.db.insert('catalogGames',{...records[0],generation:'g',sourceId:'pokemon',digest});await ctx.db.insert('catalogGames',{...records[0],generation:'h',sourceId:'pokemon',digest:'invalid'});});
  await assert.rejects(t.mutation(m('compactDigests'),{tableName:'catalogGames',cursor:null}),/DIGEST_INVALID/);
  assert.equal((await t.run((ctx:any)=>ctx.db.query('catalogGames').first())).digest,digest);
 });
}
