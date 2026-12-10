import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {executeNativePlan, nativeImportDiagnostic, nativeTables} from '../scripts/catalog/native';

test('native CLI diagnostic is bounded, removes terminal escapes and redacts admin key', () => {
  const result = nativeImportDiagnostic('x'.repeat(10000) + '\x1b[31mfailure\x1b[0m\rsecret-key\n', 'secret-key');
  assert.ok(result.length <= 4096);
  assert.ok(result.endsWith('failure[REDACTED]'));
  assert.ok(!result.includes('secret-key'));
  assert.ok(!result.includes('\x1b'));
});

test('native progress announces unknown upload before execution and finishes old audit phase before advancing', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'catalog-native-progress-'));
  const events:any[] = [];
  const state:any = {status:'native_loading', nativeAudited:false, nativePhase:0, nativeCount:0};
  const plan:any = {sourceId:'pokemon', gameId:'pokemon', version:'fixture', checksum:'a'.repeat(64), languages:['en'], attribution:'fixture', report:{}, records:[{kind:'game', id:'pokemon', gameId:'pokemon', name:'Pokémon'}]};
  const call = async (name:string) => {
    if(name==='nativeBegin') return {importId:'fixture-generation'};
    if(name==='status') return {...state};
    if(name==='nativeAudit') {state.nativePhase++; if(state.nativePhase===nativeTables.length) {state.nativeAudited=true;state.status='staging';}}
    if(name==='validate') {state.status='ready';state.validated=1;}
    return {};
  };
  try {
    await executeNativePlan(plan,call,{url:'http://127.0.0.1:3210',adminKey:'test'},directory,false,{
      onProgress:event=>events.push(event),
      importTable:async(table)=>{
        assert.deepEqual(events.at(-1),{phase:`native-upload:${table}`,records:0});
      },
    });
    const upload=events.filter(event=>event.phase==='native-upload:catalogGames');
    assert.deepEqual(upload,[{phase:'native-upload:catalogGames',records:0},{phase:'native-upload:catalogGames',records:1,total:1,complete:true}]);
    const audit=events.filter(event=>event.phase==='native-audit:catalogGames');
    assert.equal(audit.at(-1).records,1);
    assert.equal(audit.at(-1).complete,true);
    assert.ok(!events.some(event=>event.phase==='native-audit:complete'));
    assert.ok(events.some(event=>event.phase==='native-export:catalogGames'&&event.complete&&event.records===1));
  } finally {await rm(directory,{recursive:true,force:true});}
});
