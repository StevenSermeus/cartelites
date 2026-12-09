/** Reproducible CPU microbenchmark, not a phone latency claim.
 * node --import ./apps/api/node_modules/tsx/dist/loader.mjs scripts/recognition/benchmark_ctc.mts
 */
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { ctcLikelihood } from '../../apps/mobile/modules/cardcorpus-runtime/recognitionCore';
import { prepareCtcProbabilities, createCtcTargetScorer } from '../../apps/mobile/modules/cardcorpus-runtime/ctcScoring';
const batch=180,frames=96,classes=41,charset='0123456789/No.-ABCDEFGHIJKLMOPQRSTUVWXYZ';
const targets=['7/102','007/102','11/111','011/111','28/50','028/050','201/182','189/182','19/100','019/100','33/100','033/100','70/62','070/062','265/300','299/300'];
let seed=123456;
const random=()=>{seed=(Math.imul(seed,1664525)+1013904223)|0;return(seed>>>0)/4294967296};
const logits=Float32Array.from({length:batch*frames*classes},()=>random()*10-8);
let start=performance.now();
const expected:number[]=[];
for(const target of targets)for(let strip=0;strip<batch;strip++)expected.push(ctcLikelihood(logits.subarray(strip*frames*classes,(strip+1)*frames*classes),frames,classes,target,charset));
const referenceMs=performance.now()-start;
start=performance.now();
const prepared=prepareCtcProbabilities(logits,[batch,frames,classes]),actual:number[]=[];
for(const target of targets){const scorer=createCtcTargetScorer(prepared,target,charset);for(let strip=0;strip<batch;strip++)actual.push(scorer(strip))}
const optimizedMs=performance.now()-start;
let maximumDifference=0;for(let i=0;i<actual.length;i++)maximumDifference=Math.max(maximumDifference,Math.abs(actual[i]-expected[i]));
assert.ok(maximumDifference<1e-8);
console.log(JSON.stringify({referenceMs,optimizedMs,speedup:referenceMs/optimizedMs,maximumDifference,calls:actual.length},null,2));
