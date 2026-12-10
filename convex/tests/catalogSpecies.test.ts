import test from 'node:test';
import assert from 'node:assert/strict';
import {convexTest} from 'convex-test';
import {makeFunctionReference} from 'convex/server';
import legacySchema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import {catalogPlanDigest} from '../shared/catalogDigest';
import {resolveSpeciesQuery,speciesEditDistance} from '../shared/catalogSpecies';
const dictionary=[
 {dexNumber:25,name:'Pikachu',localizedNames:['en=Pikachu','fr=Pikachu','ja=ピカチュウ','zh-Hans=皮卡丘','zh-Hant=皮卡丘']},
 {dexNumber:6,name:'Charizard',localizedNames:['fr=Dracaufeu','en=Charizard','ja=リザードン']},
 {dexNumber:4,name:'Charmander',localizedNames:['fr=Salamèche','en=Charmander']},
 {dexNumber:133,name:'Eevee',localizedNames:['fr=Évoli','en=Eevee']},
 {dexNumber:151,name:'Mew',localizedNames:['fr=Mew','en=Mew']},
 {dexNumber:150,name:'Mewtwo',localizedNames:['fr=Mewtwo','en=Mewtwo']},
 {dexNumber:122,name:'Mr. Mime',localizedNames:['fr=M. Mime','en=Mr. Mime']},
];
test('species resolver exact multilingual, accents, prefixes and conservative typo ranking',()=>{
 for(const name of ['Dracaufeu','Charizard','リザードン'])assert.equal(resolveSpeciesQuery(name,dictionary).match?.id,6);
 assert.equal(resolveSpeciesQuery('evoli',dictionary).match?.id,133);
 assert.equal(resolveSpeciesQuery('pika',dictionary).match?.matchType,'prefix');
 assert.equal(resolveSpeciesQuery('pikchu',dictionary).match?.id,25);
 assert.equal(resolveSpeciesQuery('pikahcu',dictionary).match?.id,25);
 assert.equal(resolveSpeciesQuery('Mew',dictionary).match?.id,151);
 assert.equal(resolveSpeciesQuery('Mr. Mime',dictionary).match?.id,122);
 assert.equal(resolveSpeciesQuery('mrmime',dictionary).match?.id,122);
 assert.equal(resolveSpeciesQuery('Pikachu203XY-P',dictionary).remaining,'203 xy p');
 assert.equal(resolveSpeciesQuery('203-XYP',dictionary).match,undefined);
 assert.equal(resolveSpeciesQuery('pi',dictionary).match,undefined);
 assert.equal(speciesEditDistance('ab','ba',1),1);
});
test('ambiguous prefixes offer bounded choices, explicit choice preserves residual filters',()=>{
 const ambiguous=resolveSpeciesQuery('char 203-XYP',dictionary);
 assert.equal(ambiguous.match,undefined);assert.deepEqual(ambiguous.suggestions.map(x=>x.id),[4,6]);
 const selected=resolveSpeciesQuery('char 203-XYP',dictionary,6);
 assert.equal(selected.match?.id,6);assert.equal(selected.match?.matchType,'selected');assert.equal(selected.remaining,'203 xyp');
});
const mutation=(name:string)=>makeFunctionReference<'mutation'>('catalog:'+name),query=(name:string)=>makeFunctionReference<'query'>('catalog:'+name);
function fixture(){return [
 {kind:'game',id:'pokemon',gameId:'pokemon',name:'Pokémon'},
 ...dictionary.map(row=>({kind:'species',id:'pokemon:species:'+row.dexNumber,gameId:'pokemon',...row})),
 ...['ja','fr','zh-Hans','zh-Hant'].flatMap(language=>[
  {kind:'set',id:'set:'+language,gameId:'pokemon',language,name:'XY Promos',code:'XY-P',category:'promo'},
  ...[25,6,133,151,150].map(dex=>({kind:'card',id:'card:'+language+':'+dex,gameId:'pokemon',language,setId:'set:'+language,setName:'XY Promos',category:'promo',name:language==='ja'?(dex===25?'ポンチョを着たピカチュウ':'カード'+dex):dictionary.find(row=>row.dexNumber===dex)!.name,englishName:dex===25?'Poncho-wearing Pikachu':dictionary.find(row=>row.dexNumber===dex)!.name,speciesIds:[dex],number:dex===25?'203/XY-P':String(dex),code:'XY-P'})),
 ]),
 {kind:'card',id:'card:ja:tagteam',gameId:'pokemon',language:'ja',setId:'set:ja',name:'タッグ',englishName:'Pikachu & Charizard',speciesIds:[25,6],number:'99',code:'XY-P',category:'promo'},
 ] as any[];}
async function publish(t:any,records:any[]){
 const args={sourceId:'pokemon',gameId:'pokemon',version:'species-test',checksum:catalogPlanDigest(records),expectedRecords:records.length,expectedBatches:Math.ceil(records.length/8),attribution:'Fixture',languages:['ja','fr','zh-Hans','zh-Hant']};
 const {importId}=await t.mutation(mutation('begin'),args);
 for(let offset=0;offset<records.length;offset+=8)await t.mutation(mutation('batch'),{importId,batchKey:String(offset/8),records:records.slice(offset,offset+8)});
 for(let guard=0;guard<100;guard++){const result=await t.mutation(mutation('validate'),{importId});if(result.complete)break;}
 await t.mutation(mutation('publish'),{importId});return importId;
}
for(const [name,schema,path]of [['legacy',legacySchema,'../functions'],['canonical',canonicalSchema,'../rebuild/functions']]as const){
 const modules={'./functions/catalog.ts':()=>import(path+'/catalog'),'./functions/_generated/server.js':()=>import(path+'/_generated/server')};
 test(`${name} species indexed multilingual searches, typos, promo formats, language filters and pagination without upstream`,async()=>{
  const t=convexTest(schema,modules);await publish(t,fixture());
  const previous=global.fetch;global.fetch=async()=>{throw Error('UPSTREAM_BLOCKED');};
  try{
   const search=(args:any)=>t.query(query('search'),{gameId:'pokemon',language:'ja',...args});
   for(const input of ['pika','pikchu','pikahcu','ピカチュウ']){
    const result=await search({query:input});assert.equal(result.speciesMatch.id,25);assert.equal(result.items.length,2);
   }
   for(const input of ['Dracaufeu','Charizard'])assert.equal((await search({query:input})).items.length,2);
   for(const input of ['Pikachu203XY-P','pikchu 203-XYP','203-XYP','203/XY-P','203XYP'])assert.deepEqual((await search({query:input})).items.map((row:any)=>row.id),['card:ja:25'],input);
   assert.equal((await search({query:'Mew'})).items.length,1);
   assert.equal((await search({query:'Mew'})).items[0].speciesIds[0],151);
   assert.equal((await search({query:'pika',language:'zh-Hans'})).items[0].language,'zh-Hans');
   assert.equal((await search({query:'pika',language:'zh-Hant'})).items[0].language,'zh-Hant');
   assert.equal((await search({query:'pika',category:'deck'})).items.length,0);
   assert.equal((await search({query:'pika',setId:'set:fr'})).items.length,0);
   const ambiguous=await search({query:'char'});assert.equal(ambiguous.items.length,0);assert.equal(ambiguous.suggestions.length,2);
   assert.equal((await search({query:'char',speciesId:6})).items.length,2);
   let cursor:string|undefined;const ids:string[]=[];
   do{const page=await search({query:'pikachu',language:'all',size:2,cursor});ids.push(...page.items.map((row:any)=>row.id));cursor=page.nextCursor??undefined;}while(cursor);
   assert.equal(ids.length,5);assert.equal(new Set(ids).size,5);
   assert.equal((await search({query:'poncho',language:'ja'})).items.length,1);
   assert.equal((await search({query:'pika',language:'all',setId:'set:fr'})).items.length,1);
   assert.equal((await search({query:'',language:'all',setId:'set:fr'})).items.length,5);
  }finally{global.fetch=previous;}
 });
 test(`${name} all-language merge size1 is complete, scoped and bounded across filters`,async()=>{
  const t=convexTest(schema,modules);await publish(t,fixture());
  const search=(args:any)=>t.query(query('search'),{gameId:'pokemon',language:'all',size:1,...args});
  for(const args of [{query:'pika'},{query:''},{query:'',setId:'set:ja'},{query:'pika',category:'deck'}]){
   let cursor:string|undefined,guard=0;const ids:string[]=[];
   do{const page=await search({...args,cursor});ids.push(...page.items.map((row:any)=>row.id));cursor=page.nextCursor??undefined;assert.ok(++guard<100);}while(cursor);
   const expected=args.category==='deck'?0:args.query==='pika'?5:args.setId?6:21;
   assert.equal(ids.length,expected);assert.equal(new Set(ids).size,expected);
   if(args.setId)assert.deepEqual(ids,['card:ja:6','card:ja:tagteam','card:ja:133','card:ja:150','card:ja:151','card:ja:25']);
   else assert.deepEqual(ids,[...ids].sort());
  }
  const first=await search({query:'pika'});assert.ok(first.nextCursor);
  for(const changed of [{query:'Dracaufeu'},{query:'char'},{query:'pika',speciesId:9999},{query:'pika',setId:'set:ja'},{query:'pika',category:'promo'},{query:'pika',speciesId:25}])
   await assert.rejects(search({...changed,cursor:first.nextCursor}),/INVALID_CURSOR/);
  await assert.rejects(search({query:'pika',cursor:'not-a-cursor'}),/INVALID_CURSOR/);
  assert.equal((await search({query:'pika',setId:'unknown-set'})).items.length,0);
  assert.equal((await search({query:'pika',language:'unknown'})).status,'unsupported');
  assert.equal((await search({query:'pika',cursor:first.nextCursor,size:2})).items.length,2);
  await t.run(async(ctx:any)=>{const source=await ctx.db.query('catalogSources').first();await ctx.db.patch(source._id,{publishedVersion:'new-version'});});
  await assert.rejects(search({query:'pika',cursor:first.nextCursor}),/INVALID_CURSOR/);
 });
 test(`${name} unknown species reference cannot publish`,async()=>{
  const t=convexTest(schema,modules),records=fixture().map(row=>row.id==='card:ja:25'?{...row,speciesIds:[99999]}:row);
  await assert.rejects(publish(t,records),/DANGLING_REFERENCE:species/);
 });
}

test('approximate species do not hijack extension titles and real Pikachu/Pichu typo is ambiguous',()=>{
 const rows=[...dictionary,{dexNumber:172,name:'Pichu',localizedNames:['en=Pichu']},{dexNumber:1005,name:'Roaring Moon',localizedNames:['en=Roaring Moon']},{dexNumber:126,name:'Magmar',localizedNames:['en=Magmar']},{dexNumber:148,name:'Dragonair',localizedNames:['en=Dragonair']},{dexNumber:149,name:'Dragonite',localizedNames:['en=Dragonite']}];
 for(const name of ['Roaring Skies','Team Magma','EX Dragon','Dragon Vault']){
  const result=resolveSpeciesQuery(name,rows);assert.equal(result.match,undefined,name);assert.deepEqual(result.suggestions,[],name);assert.equal(result.remaining,name);
 }
 assert.deepEqual(resolveSpeciesQuery('pikchu',rows).suggestions.map(row=>row.id),[25,172]);
 assert.equal(resolveSpeciesQuery('pika 203 XY-P',rows).match?.id,25);
 assert.deepEqual(resolveSpeciesQuery('pikchu 203/XY-P',rows).suggestions.map(row=>row.id),[25,172]);
});
