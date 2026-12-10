import test from 'node:test';
import assert from 'node:assert/strict';
import {CatalogProgress,duration} from '../scripts/catalog/progress';
function fixture(tty=true,columns=160){let time=0;let output='';const display=new CatalogProgress({isTTY:tty,columns,write:(text:string)=>{output+=text;return true;} } as any,()=>time);return {display,advance:(ms:number)=>time+=ms,read:()=>output,clear:()=>{output='';}};}
test('terminal replaces one bar and computes phase ETA from observed work, including resumed offsets',()=>{
 const f=fixture();try{f.display.update({phase:'staging',records:100,total:200});f.advance(10000);f.clear();f.display.update({phase:'staging',records:120});assert.match(f.read(),/60%/);assert.match(f.read(),/40s/);assert.match(f.read(),/2\/s/);assert.match(f.read(),/\r\x1b\[2K/);assert.ok(!f.read().includes('\n'));}finally{f.display.stop();}
});
test('new phase resets rate, indeterminate work has no invented percent or ETA',()=>{
 const f=fixture();try{f.display.update({phase:'staging',records:0,total:100});f.advance(2000);f.display.update({phase:'staging',records:20});f.clear();f.display.update({phase:'native-upload:catalogCards',records:0});assert.match(f.read(),/indéterminé/);assert.ok(!f.read().includes('%'));f.advance(1000);f.clear();f.display.update({phase:'validation',records:50,total:100});assert.match(f.read(),/calcul/);}finally{f.display.stop();}
});
test('narrow terminal keeps ETA visible; completion and cleanup leave no timer',()=>{
 const f=fixture(true,80);try{f.display.setContext('Pokémon');f.display.update({phase:'native-audit:catalogExternalRefs',records:0,total:100});f.advance(1000);f.clear();f.display.update({phase:'native-audit:catalogExternalRefs',records:100,total:100,complete:true});assert.match(f.read(),/100%/);assert.match(f.read(),/reste ≈ 0s/);}finally{f.display.stop();}
});
test('redirected output has no ANSI and is throttled, while phase changes remain visible',()=>{
 const f=fixture(false);try{f.display.update({phase:'staging',records:0,total:100});f.advance(1000);f.display.update({phase:'staging',records:1});assert.equal(f.read().split('\n').filter(Boolean).length,1);f.display.update({phase:'validation',records:0,total:100});assert.equal(f.read().split('\n').filter(Boolean).length,2);assert.ok(!f.read().includes('\x1b'));}finally{f.display.stop();}
});
test('durations remain readable and invalid estimates never become NaN or Infinity',()=>{assert.equal(duration(90),'1m 30s');assert.equal(duration(3601),'1h 0m');assert.equal(duration(Infinity),'calcul…');});
