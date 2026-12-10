import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pokemonPlan,stableId} from '../scripts/catalog/pokemon';
import {fetchPokemonSnapshot,readSnapshot,sha256} from '../scripts/catalog/snapshot';
function fixture(){
 const files:any={
  'index.json':{pictures:{sized:'https://img.cardcorpus.com/s1/{width}/{id}.avif',widths:[240,480,960]},catalogs:[{id:'japanese'}]},
  'pokemon.json':{speciesCount:2,species:[{dex:25,name:'Pikachu',names:{en:'Pikachu',fr:'Pikachu',ja:'ピカチュウ','zh-Hans':'皮卡丘','zh-Hant':'皮卡丘'}},{dex:6,name:'Charizard',names:{en:'Charizard',fr:'Dracaufeu',ja:'リザードン'}}]},
  'sets/japanese.json':{catalog:'japanese',sets:[{id:'japanese/promos'}]},
  'sets/japanese/promos.json':{id:'japanese/promos',catalog:'japanese',name:'XY Promos',language:'ja',code:'XY-P',type:'promo',cards:[{id:'203',set:'japanese/promos',name:'ポンチョを着たピカチュウ',englishName:'Poncho-wearing Pikachu',species:[{id:25},{id:6}],number:{printed:'203/XY-P'},variants:[{id:'plain',name:'Standard'}]}]},
  'marketplaces.json':{sets:[]},
 };
 return {files,snapshot:{manifest:{revision:'a'.repeat(40),source:'fixture',attribution:'CardCorpus',complete:true,catalogs:[],files:{}},load:async(path:string)=>{if(!files[path])throw Error('MISSING:'+path);return structuredClone(files[path]);}}};
}
test('Pokemon pinned dictionary supplies multilingual species without changing card IDs',async()=>{
 const {snapshot}=fixture();const a=await pokemonPlan(snapshot),b=await pokemonPlan(snapshot);
 assert.deepEqual(a,b);assert.match(a.version,/:adapter2:/);assert.equal(a.report.counts.species,2);
 const pikachu=a.records.find(r=>r.id==='pokemon:species:25')!;
 assert.equal(pikachu.dexNumber,25);assert.equal(pikachu.language,undefined);
 assert.ok((pikachu.localizedNames as string[]).includes('zh-Hans=皮卡丘'));
 assert.ok((pikachu.localizedNames as string[]).includes('zh-Hant=皮卡丘'));
 const card=a.records.find(r=>r.kind==='card')!;
 assert.equal(card.id,stableId('pokemon','card','japanese/promos','203','ja'));
 assert.deepEqual(card.speciesIds,[25,6]);assert.equal(card.englishName,'Poncho-wearing Pikachu');
});
test('Pokemon dictionary and species references fail closed on missing, duplicate or malformed data',async()=>{
 for(const mutate of [
  (f:any)=>delete f['pokemon.json'],
  (f:any)=>{f['pokemon.json'].species.push(f['pokemon.json'].species[0]);f['pokemon.json'].speciesCount++;},
  (f:any)=>{f['pokemon.json'].species[0].names={zh:'皮卡丘'};},
  (f:any)=>{f['pokemon.json'].species[0].names.fr='';},
  (f:any)=>{f['sets/japanese/promos.json'].cards[0].species=[{id:9999}];},
  (f:any)=>{f['sets/japanese/promos.json'].cards[0].species=[{id:25},{id:25}];},
 ]){const f=fixture();mutate(f.files);await assert.rejects(pokemonPlan(f.snapshot));}
});
test('cards without explicit species remain valid without guessing from their name',async()=>{
 const f=fixture();delete f.files['sets/japanese/promos.json'].cards[0].species;
 const plan=await pokemonPlan(f.snapshot);assert.deepEqual(plan.records.find(r=>r.kind==='card')!.speciesIds,[]);
});
test('snapshot downloads and checksums species dictionary; resume reuses bytes and rejects tampering',async()=>{
 const f=fixture(),directory=await mkdtemp(join(tmpdir(),'species-snapshot-')),previous=global.fetch;
 const fetched:string[]=[];
 global.fetch=async(input:any)=>{const url=String(input);fetched.push(url);const path=url.split('/v1/')[1]??url.split('/').at(-1)!;const data=path==='LICENSE'||path==='NOTICE'?'Fixture attribution':JSON.stringify(f.files[path]);if(data===undefined)return new Response('',{status:404});return new Response(data);};
 try{
  const manifest=await fetchPokemonSnapshot(directory,'a'.repeat(40));
  assert.match(manifest.files['pokemon.json'],/^[a-f0-9]{64}$/);assert.equal(manifest.files['pokemon.json'],sha256(await readFile(join(directory,'pokemon.json'))));
  assert.ok(fetched.some(url=>url.endsWith('/v1/pokemon.json')));assert.ok(fetched.every(url=>!url.includes('img.cardcorpus')));
  const count=fetched.length;await fetchPokemonSnapshot(directory,'a'.repeat(40));assert.equal(fetched.length,count);
  // An older complete snapshot without the dictionary is upgraded by fetching only this pinned file.
  const oldManifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));delete oldManifest.files['pokemon.json'];
  await writeFile(join(directory,'manifest.json'),JSON.stringify(oldManifest));
  await fetchPokemonSnapshot(directory,'a'.repeat(40));assert.equal(fetched.length,count+1);assert.ok(fetched.at(-1)!.endsWith('/v1/pokemon.json'));
  const snapshot=await readSnapshot(directory);await snapshot.load('pokemon.json');
  await writeFile(join(directory,'pokemon.json'),'{}');await assert.rejects(snapshot.load('pokemon.json'),/CHECKSUM_MISMATCH/);
 }finally{global.fetch=previous;await rm(directory,{recursive:true,force:true});}
});
