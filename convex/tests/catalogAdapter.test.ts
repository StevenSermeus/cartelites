import test from 'node:test';
import assert from 'node:assert/strict';
import {convexTest} from 'convex-test';
import {makeFunctionReference} from 'convex/server';
import schema from '../functions/schema';
import canonicalSchema from '../rebuild/functions/schema';
import {pokemonPlan} from '../../apps/api/scripts/catalog/pokemon';
import {executePlan} from '../../apps/api/scripts/catalog/import';
for(const canonical of [false,true])test(`normalized Pokemon adapter stages/resumes/publishes through ${canonical?'canonical':'legacy'} Convex with upstream blocked`,async()=>{
 const t=convexTest(canonical?canonicalSchema:schema,{'./functions/catalog.ts':()=>canonical?import('../rebuild/functions/catalog'):import('../functions/catalog'),'./functions/_generated/server.js':()=>canonical?import('../rebuild/functions/_generated/server'):import('../functions/_generated/server')});
 const files:any={'pokemon.json':{speciesCount:1,species:[{dex:25,name:'Pikachu',names:{en:'Pikachu',fr:'Pikachu',ja:'ピカチュウ'}}]},'index.json':{pictures:{sized:'https://img.cardcorpus.com/s1/{width}/{id}.avif',widths:[240,480,960]},catalogs:[{id:'japanese'}]},'sets/japanese.json':{catalog:'japanese',sets:[{id:'japanese/base'}]},'sets/japanese/base.json':{id:'japanese/base',catalog:'japanese',name:'基本',language:'ja',type:'expansion',code:'BS',cards:[{id:'1',set:'japanese/base',name:'ピカチュウ',species:[{id:25,name:'Pikachu'}],language:'ja',number:{printed:'001/102'},defaultVariant:'normal',picture:{front:{image:'a'.repeat(32),of:{set:'japanese/base',card:'1',id:'normal'}}},variants:[{id:'normal',name:'Normal',picture:{front:{image:'a'.repeat(32)}}}]}]}};
 const previous=global.fetch;global.fetch=async()=>{throw Error('UPSTREAM_BLOCKED');};try{
 const plan=await pokemonPlan({manifest:{revision:'a'.repeat(40),source:'fixture',attribution:'CardCorpus',complete:true,catalogs:[],files:{}},load:async path=>files[path]});
 const call=(name:string,args:any)=>name==='status'?t.query(makeFunctionReference<'query'>(`catalog:${name}`),args):t.mutation(makeFunctionReference<'mutation'>(`catalog:${name}`),args);
 assert.equal((await executePlan(plan,call)).status,'ready');assert.equal((await t.query(makeFunctionReference<'query'>('catalog:games'),{})).status,'not_initialized');
 await executePlan(plan,call,true);assert.equal((await executePlan(plan,call,true)).replayed,true);
 const result=await t.query(makeFunctionReference<'query'>('catalog:search'),{gameId:'pokemon',language:'ja',query:'ピカチュウ BS 001',category:'expansion'});assert.equal(result.items.length,1);assert.equal(result.items[0].imageId,'a'.repeat(32));assert.equal(result.version,plan.version);
 }finally{global.fetch=previous;}
});
