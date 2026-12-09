/** Runs production TypeScript orchestration with a desktop CPU/image adapter.
 * Usage: PYTHON=.../bin/python node --import ./apps/api/node_modules/tsx/dist/loader.mjs
 * scripts/recognition/validate_photo_engine.mts <pack-directory> <photo> <result.json> [languages csv]
 * This verifies orchestration; it does not replace native device image parity.
 */
import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {readFile,writeFile,unlink,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createPhotoRecognizer} from '../../apps/mobile/modules/cardcorpus-runtime/recognitionEngine';
import type {CardCorpusRuntime} from '../../apps/mobile/modules/cardcorpus-runtime/index';
import {createPhotoVerifier} from '../../apps/mobile/modules/cardcorpus-runtime/verifierEngine';
const [pack,photo,output,languageList='fr,en,ja,zh-Hans,zh-Hant']=process.argv.slice(2);
if(!pack||!photo||!output)throw Error('pack photo output required');
const directory=await mkdtemp(join(tmpdir(),'cardcorpus-photo-'));
const child=spawn(process.env.PYTHON??'python',['scripts/recognition/photo_runtime_adapter.py'],{stdio:['pipe','pipe','inherit'],env:{...process.env,OPENBLAS_NUM_THREADS:'1',OMP_NUM_THREADS:'2'}});
let id=0;const pending=new Map<number,{resolve:(value:any)=>void;reject:(error:Error)=>void}>();
const lines=createInterface({input:child.stdout});lines.on('line',line=>{const message=JSON.parse(line),call=pending.get(message.id);pending.delete(message.id);if(message.error)call?.reject(Error(message.error));else call?.resolve(message.result)});
child.on('exit',code=>{for(const call of pending.values())call.reject(Error(`Adapter exit ${code}`));pending.clear()});
function call(command:string,args:unknown[]):Promise<any>{return new Promise((resolve,reject)=>{const key=++id;pending.set(key,{resolve,reject});child.stdin.write(JSON.stringify({id:key,command,args})+'\n')})}
const native=new Proxy({} as CardCorpusRuntime,{get:(_,key)=> (...args:unknown[])=>call(String(key),args)});
async function readFloats(uri:string){const bytes=await readFile(uri.replace(/^file:\/\//,''));return new Float32Array(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength))}
const verify=createPhotoVerifier(async(uri)=>{const tensor=await native.prepareImageTensor(uri,{width:480,height:670,gray:true,mean:[0],std:[1]});try{return{width:480,height:670,pixels:await readFloats(tensor.uri)}}finally{await unlink(tensor.uri)}});
const recognize=createPhotoRecognizer({native,readJson:async<T>(uri:string)=>JSON.parse(await readFile(uri,'utf8'))as T,readBytes:async uri=>new Uint8Array(await readFile(uri)),readFloats,writeBytes:async values=>{const uri=join(directory,`${++id}.mask`);await writeFile(uri,values);return uri},writeFloats:async values=>{const uri=join(directory,`${++id}.f32`);await writeFile(uri,new Uint8Array(values.buffer,values.byteOffset,values.byteLength));return uri},remove:unlink,verify});
try{const start=performance.now();const result=await recognize({photoUri:resolve(photo),packRootUri:resolve(pack),languages:languageList.split(',')});await writeFile(output,JSON.stringify({elapsedMs:performance.now()-start,...result},null,2));console.log(JSON.stringify({cards:result.cards.length,output,picks:result.cards.map(c=>({name:c.candidates[0]?.card.name,id:c.candidates[0]?.card.reference,sim:c.candidates[0]?.similarity,language:c.languageGuess,verification:c.verification}))},null,2))}finally{child.stdin.end();child.kill()}
