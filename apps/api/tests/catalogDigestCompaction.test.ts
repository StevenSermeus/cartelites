import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
// @ts-ignore Standalone operational runner is also executable without the TS loader.
import { executeDigestCompaction, digestTables } from '../scripts/catalog/compact-digests.mjs';

test('digest worker resumes committed cursor and refuses another deployment',async()=>{
 const statePath=join(await mkdtemp(join(tmpdir(),'digest-test-')),'state.json');
 const options={statePath,target:'https://test.convex.cloud',pause:async()=>{}};
 let calls=0;
 await assert.rejects(executeDigestCompaction(async()=>{if(calls++)throw Error('interrupted');return {done:false,cursor:'page2',scanned:64,compacted:64,savedBytes:1024,dryRun:false};},options),/interrupted/);
 const saved=JSON.parse(await readFile(statePath,'utf8'));assert.equal(saved.cursor,'page2');assert.equal(saved.savedBytes,1024);
 const args:any[]=[];
 const result=await executeDigestCompaction(async(arg:any)=>{args.push(arg);return {done:true,cursor:'end',scanned:1,compacted:0,savedBytes:0,dryRun:false};},options);
 assert.deepEqual(args[0],{tableName:'catalogRelations',cursor:'page2'});assert.equal(result.done,true);assert.equal(args.length,digestTables.length);
 await assert.rejects(executeDigestCompaction(async()=>{throw Error('must not call');},{...options,target:'https://other.convex.cloud'}),/CHECKPOINT_MISMATCH/);
 const replay=await executeDigestCompaction(async()=>{throw Error('must not call');},options);assert.equal(replay.done,true);
});
test('digest worker does not advance cursor on malformed response',async()=>{
 const statePath=join(await mkdtemp(join(tmpdir(),'digest-test-')),'state.json');
 await assert.rejects(executeDigestCompaction(async()=>({done:false,cursor:null,scanned:1,compacted:1,savedBytes:10,dryRun:false}),{statePath,target:'https://test',pause:async()=>{}}),/PAGE_INVALID/);
 assert.equal(JSON.parse(await readFile(statePath,'utf8')).scanned,0);
});
