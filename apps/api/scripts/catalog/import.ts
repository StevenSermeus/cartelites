import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ConvexHttpClient } from 'convex/browser';
import { makeFunctionReference } from 'convex/server';
import { readSnapshot, fetchPokemonSnapshot, sha256 } from './snapshot';
import { pokemonPlan } from './pokemon';
import { riftboundPlan } from './riftbound';
import { executeNativePlan } from './native';
import { CatalogProgress } from './progress';
export async function executePlan(
  plan: Awaited<ReturnType<typeof pokemonPlan>> | ReturnType<typeof riftboundPlan>,
  call: (name: string, args: any) => Promise<any>,
  publish = false,
  options: {bulk?:boolean;onProgress?:(state:any)=>void} = {},
) {
  const { records, report, ...manifest } = plan;
  const begin = await call('begin', {
    ...manifest,
    expectedRecords: records.length,
    expectedBatches: Math.ceil(records.length / 8),
  });
  const importId = begin.importId;
  if (begin.status === 'published'){const state=await call('status',{importId});return {importId,status:state.currentlyPublished===false?'superseded':'published',replayed:true,report,currentVersion:state.currentVersion};}
  let status = begin.status;
  if(status==='copying')options.onProgress?.({phase:'copying'});
  while (status === 'copying') {
    const result = await call('carryForward', { importId });
    status = result.status ?? (await call('status', { importId })).status;
  }
  if (status === 'staging') {
    const state=await call('status',{importId});
    let offset=(state.submittedBatches??0)*8;
    options.onProgress?.({phase:'staging',records:Math.min(offset,records.length),total:records.length});
    while(offset<records.length){
      const batches:{batchKey:string;records:typeof records}[]=[];
      let cardCount=0;
      while(offset<records.length&&batches.length<(options.bulk?8:1)){
        const slice=records.slice(offset,offset+8),cards=slice.filter(r=>r.kind==='card').length;
        if(batches.length&&(cardCount+cards>8||JSON.stringify({importId,batches:[...batches,{batchKey:String(offset/8),records:slice}]}).length>60000))break;
        batches.push({batchKey:String(offset/8),records:slice});cardCount+=cards;offset+=slice.length;
      }
      if(options.bulk)await call('batches',{importId,batches});
      else await call('batch',{importId,...batches[0]});
      options.onProgress?.({phase:'staging',records:Math.min(offset,records.length),total:records.length});
    }
  }
  let result = await call('status', { importId });
  options.onProgress?.({phase:'validation',records:result.validated??0,total:result.inserted===undefined?records.length:(result.carried??0)+result.inserted});
  while (result.status !== 'ready' && result.status !== 'published') {
    await call('validate', { importId });
    result = await call('status', { importId });
    options.onProgress?.({phase:'validation',records:result.validated,total:result.inserted===undefined?records.length:(result.carried??0)+result.inserted});
  }
  if (publish) {options.onProgress?.({phase:'publication'});await call('publish', { importId });options.onProgress?.({phase:'publication',records:1,total:1,complete:true});}
  return {
    importId,
    status: publish ? 'published' : 'ready',
    report,
    changeReport: await call('status', { importId }),
  };
}
async function runMain(display:CatalogProgress) {
  const [command, directory, revision] = process.argv.slice(2);
  if (!command || !directory)
    throw new Error(
      'Usage: import.ts snapshot DIR COMMIT | plan DIR | stage DIR | publish DIR | native-stage DIR | native-publish DIR | riftbound-plan FILE SHA256 | riftbound-stage FILE SHA256 | riftbound-native-stage FILE SHA256 | riftbound-native-publish FILE SHA256',
    );
  display.setContext(command.startsWith('riftbound-')?'Riftbound':'Pokémon');
  display.update({phase:command==='snapshot'?'metadata-discovery':'planning'});
  if (command === 'snapshot') {
    const manifest = await fetchPokemonSnapshot(resolve(directory), revision, undefined, display.update);
    display.stop();
    console.log(
      JSON.stringify({
        revision: manifest.revision,
        files: Object.keys(manifest.files).length,
        complete: manifest.complete,
      }),
    );
    return;
  }
  let plan;
  if (command.startsWith('riftbound-')) {
    const bytes = await readFile(directory);
    if (sha256(bytes) !== revision) throw new Error('RIFTBOUND_CHECKSUM_MISMATCH');
    plan = riftboundPlan(
      JSON.parse(bytes.toString('utf8')),
      revision,
      'OpenRift https://openrift.app · Riftbound assets © Riot Games; not endorsed by Riot Games',
    );
  } else plan = await pokemonPlan(await readSnapshot(resolve(directory)));
  const reportDir = command.startsWith('riftbound-')
    ? resolve(directory, '..')
    : resolve(directory);
  await mkdir(reportDir, { recursive: true });
  await writeFile(
    join(reportDir, 'plan-report.json'),
    JSON.stringify({ ...plan.report, planDigest: plan.checksum, version: plan.version }, null, 2),
  );
  if (command === 'plan' || command === 'riftbound-plan') {
    display.stop();
    console.log(JSON.stringify(plan.report));
    return;
  }
  if (!['stage', 'publish', 'riftbound-stage', 'riftbound-publish', 'native-stage', 'native-publish', 'riftbound-native-stage', 'riftbound-native-publish'].includes(command))
    throw new Error('UNKNOWN_COMMAND');
  const url = process.env.CATALOG_CONVEX_URL,
    key = process.env.CATALOG_CONVEX_ADMIN_KEY;
  if (!url || !key) throw new Error('DEDICATED_CATALOG_CONVEX_URL_AND_ADMIN_KEY_REQUIRED');
  const client = new ConvexHttpClient(url);
  (client as any).setAdminAuth(key);
  const call = (name: string, args: any) =>
    name === 'status'
      ? client.query(makeFunctionReference<'query'>(`catalog:${name}`), args)
      : client.mutation(makeFunctionReference<'mutation'>(`catalog:${name}`), args);
  const result = command.includes('native-')
    ? await executeNativePlan(plan, call, {url, adminKey:key},
        resolve(process.env.CATALOG_NATIVE_RUN_DIR ?? join(reportDir, 'native-run')),
        command.endsWith('publish'), {onProgress: display.update})
    : await executePlan(plan, call, command.endsWith('publish'), {onProgress:display.update});
  await writeFile(join(reportDir, 'import-report.json'), JSON.stringify(result, null, 2));
  display.message(`Catalogue : ${result.status}. Rapport : ${join(reportDir, 'import-report.json')}`);
}
async function main(){const display=new CatalogProgress();try{await runMain(display);}finally{display.stop();}}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
