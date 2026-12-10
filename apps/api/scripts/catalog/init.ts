import {readFile,mkdir,writeFile,rename,rm} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseEnv} from 'node:util';
import {ConvexHttpClient} from 'convex/browser';
import {makeFunctionReference} from 'convex/server';
import {fetchPokemonSnapshot,readSnapshot,sha256} from './snapshot';
import {pokemonPlan} from './pokemon';
import {riftboundPlan} from './riftbound';
import {executePlan} from './import';
import {executeNativePlan} from './native';
import {CatalogProgress} from './progress';
export const pokemonRevision='28ee9506f4c291c3f219600c0231a0724744f6b3';
export async function localCatalogTarget(root:string){
 const apiEnv=parseEnv(await readFile(join(root,'apps/api/.env'),'utf8'));
 const url=new URL(apiEnv.CONVEX_URL??'');
 if(!['127.0.0.1','localhost','[::1]'].includes(url.hostname)||url.protocol!=='http:'||url.username||url.password||url.pathname!=='/'||url.search||url.hash)throw Error('catalog:init est réservé à Convex local. Utilisez le runbook pour une base distante.');
 const backend=apiEnv.DATA_MODEL==='canonical'?'convex/rebuild':'convex';
 const config=JSON.parse(await readFile(join(root,backend,'.convex/local/default/config.json'),'utf8'));
 if(Number(url.port)!==config.ports?.cloud||typeof config.adminKey!=='string'||!config.adminKey)throw Error('La configuration Convex locale ne correspond pas à celle de l’API.');
 return {url:url.origin,adminKey:config.adminKey};
}
export function parseInitOptions(args: string[]) {
 const usage = 'Usage: catalog:init [--native] [--game pokemon|riftbound]';
 let native = false;
 let game: 'pokemon' | 'riftbound' | undefined;
 for (let i = 0; i < args.length; i++) {
  const arg = args[i];
  if (arg === '--native' && !native) { native = true; continue; }
  if (arg === '--game' || arg.startsWith('--game=')) {
   const value = arg === '--game' ? args[++i] : arg.slice('--game='.length);
   if (game || (value !== 'pokemon' && value !== 'riftbound')) throw Error(usage);
   game = value;
   continue;
  }
  throw Error(usage);
 }
 return { native, games: game ? [game] : ['pokemon', 'riftbound'] };
}
async function main(){
 const { native, games } = parseInitOptions(process.argv.slice(2));
 const root=resolve(fileURLToPath(new URL('../../../..',import.meta.url)));
 const target=await localCatalogTarget(root),client=new ConvexHttpClient(target.url);(client as any).setAdminAuth(target.adminKey);
 const call=(name:string,args:any)=>name==='status'?client.query(makeFunctionReference<'query'>(`catalog:${name}`),args):client.mutation(makeFunctionReference<'mutation'>(`catalog:${name}`),args);
 try{await client.query(makeFunctionReference<'query'>('catalog:games'),{});}catch{throw Error('Convex local est arrêté ou les fonctions catalogue sont absentes. Lancez pnpm dev dans un autre terminal.');}
 const cache=join(root,'output/catalog-snapshots');await mkdir(cache,{recursive:true});
 const lock=join(cache,'.init-lock');try{await mkdir(lock);}catch(error){if((error as NodeJS.ErrnoException).code==='EEXIST')throw Error('Une initialisation est déjà en cours. Après un arrêt brutal, vérifiez le processus puis retirez output/catalog-snapshots/.init-lock.');throw error;}
 const display=new CatalogProgress();
 try{
  display.message(`Initialisation sur ${target.url}. Les stocks et documents existants restent inchangés.`);
  const progress=display.update;
  if (games.includes('pokemon')) {
  display.setContext('Pokémon');
  progress({phase:'metadata-discovery'});
  const dir=join(cache,'pokemon',pokemonRevision);
  await fetchPokemonSnapshot(dir,pokemonRevision,undefined,progress);
  progress({phase:'planning'});
  const plan=await pokemonPlan(await readSnapshot(dir));
  await writeFile(join(dir,'plan-report.json'),JSON.stringify({...plan.report,version:plan.version,planDigest:plan.checksum},null,2));
  for(const warning of plan.report.warnings)display.message(warning);
  const result=native
   ?await executeNativePlan(plan,call,target,join(dir,'native-run-'+plan.checksum.slice(0,16)),true,{onProgress:progress})
   :await executePlan(plan,call,true,{bulk:true,onProgress:progress});
  await writeFile(join(dir,'import-report.json'),JSON.stringify(result,null,2));
  display.message(`Pokémon : ${result.status}.`);
  }
  if (games.includes('riftbound')) {
  display.setContext('Riftbound');
  progress({phase:'planning'});
  const riftDir=join(cache,'riftbound');await mkdir(riftDir,{recursive:true});
  const pinPath=join(riftDir,'snapshot.json');let pin:{file:string;sha256:string};
  try{pin=JSON.parse(await readFile(pinPath,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;
   progress({phase:'download'});const response=await fetch('https://openrift.app/api/v1/catalog',{signal:AbortSignal.timeout(60000)});if(!response.ok)throw Error(`Riftbound indisponible : HTTP ${response.status}`);const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>100_000_000)throw Error('Catalogue Riftbound trop volumineux');const checksum=sha256(bytes);JSON.parse(bytes.toString('utf8'));pin={file:checksum+'.json',sha256:checksum};await writeFile(join(riftDir,pin.file),bytes);await writeFile(pinPath+'.tmp',JSON.stringify(pin));await rename(pinPath+'.tmp',pinPath);
  }
  if(!/^[a-f0-9]{64}\.json$/.test(pin.file)||! /^[a-f0-9]{64}$/.test(pin.sha256))throw Error('Empreinte Riftbound invalide');const bytes=await readFile(join(riftDir,pin.file));if(sha256(bytes)!==pin.sha256)throw Error('Empreinte Riftbound modifiée');
  progress({phase:'planning'});
  const rift=riftboundPlan(JSON.parse(bytes.toString('utf8')),pin.sha256,'OpenRift https://openrift.app · Riftbound assets © Riot Games; not endorsed by Riot Games');
  const riftResult=native
   ?await executeNativePlan(rift,call,target,join(riftDir,'native-run-'+rift.checksum.slice(0,16)),true,{onProgress:progress})
   :await executePlan(rift,call,true,{bulk:true,onProgress:progress});await writeFile(join(riftDir,'import-report.json'),JSON.stringify(riftResult,null,2));
  display.message(`Riftbound : ${riftResult.status}. Rechargez la page Collections.`);
  }
 }finally{display.stop();await rm(lock,{recursive:true,force:true});}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href)main().catch(error=>{console.error(error instanceof Error?error.message:String(error));process.exitCode=1;});
