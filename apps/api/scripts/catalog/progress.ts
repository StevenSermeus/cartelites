import type { WriteStream } from 'node:tty';
export type ProgressEvent = {phase?:string;records?:number;files?:number;total?:number;complete?:boolean};
export function duration(seconds:number){
 if(!Number.isFinite(seconds)||seconds<0)return 'calcul…';
 const value=Math.ceil(seconds);
 if(value<60)return `${value}s`;
 if(value<3600)return `${Math.floor(value/60)}m ${value%60}s`;
 return `${Math.floor(value/3600)}h ${Math.floor(value%3600/60)}m`;
}
const labels:Record<string,string>={staging:'Import',validation:'Validation',copying:'Conservation des fiches',publication:'Publication','metadata-discovery':'Découverte des métadonnées','metadata-sets':'Extensions','metadata-paintings':'Références des illustrations',planning:'Préparation du catalogue',download:'Téléchargement', 'native-manifest':'Préparation JSONL','native-export':'Écriture JSONL','native-upload':'Chargement Convex','native-import':'Chargement Convex','native-audit':'Vérification Convex'};
/** ETA is per measured phase, never an invented estimate for unmeasured later phases. */
export class CatalogProgress {
 private phase='';private label='';private count=0;private total:number|undefined;
 private start=0;private baseline=0;private lastPaint=-Infinity;private completed=false;private timer:ReturnType<typeof setInterval>|undefined;
 constructor(private output:Pick<WriteStream,'write'|'isTTY'|'columns'>=process.stderr,private now=()=>Date.now()){}
 update=(event:ProgressEvent)=>{
  const phase=event.phase??'metadata-discovery',time=this.now();
  if(phase!==this.phase){this.phase=phase;this.count=0;this.start=time;this.baseline=event.records??0;this.total=undefined;this.completed=false;this.lastPaint=-Infinity;}
  this.count=event.records??event.files??this.count;
  if(event.total!==undefined)this.total=event.total;
  this.completed=event.complete===true||(this.total!==undefined&&this.count>=this.total);
  this.paint(true);
  if(!this.timer&&this.output.isTTY){this.timer=setInterval(()=>this.paint(false),250);this.timer.unref();}
 };
 setContext(label:string){this.label=label;}
 message(text:string){this.clear();this.output.write(text+'\n');}
 private clear(){if(this.output.isTTY&&this.phase)this.output.write('\r\x1b[2K');}
 private paint(event:boolean){
  const now=this.now();
  if(now-this.lastPaint<(this.output.isTTY?100:15000)&&!this.completed)return;
  if(!this.output.isTTY&&!event)return;
  this.lastPaint=now;
  const elapsed=Math.max(0,(now-this.start)/1000),delta=this.count-this.baseline;
  const rate=elapsed>=1&&delta>0?delta/elapsed:0;
  const known=this.total!==undefined&&this.total>0;
  const ratio=known?Math.min(1,Math.max(0,this.count/this.total!)):0;
  const filled=Math.floor(ratio*18);
  const bar=known?'█'.repeat(filled)+'░'.repeat(18-filled):' '.repeat(Math.floor(elapsed*3)%18)+'•';
  const [kind,...detail]=this.phase.split(':');
  const name=[this.label,labels[kind]??kind,detail.join(':')].filter(Boolean).join(' · ');
  const eta=this.completed?'0s':known&&rate?duration((this.total!-this.count)/rate):known?'calcul…':'indéterminé';
  const counts=known?`${this.count.toLocaleString('fr-FR')}/${this.total!.toLocaleString('fr-FR')}`:this.count?`${this.count.toLocaleString('fr-FR')}`:'';
  let line=`${name} [${bar}] ${known?Math.floor(ratio*100)+'% ':''}${counts} | ${rate?rate.toFixed(0)+'/s · ':''}reste étape ≈ ${eta} · écoulé ${duration(elapsed)}`;
  if(this.output.isTTY){const width=this.output.columns||160; if(line.length>width-1){const shortName=[this.label,labels[kind]??kind].filter(Boolean).join(' · ').slice(0,24);line=`${shortName} [${known?'█'.repeat(Math.floor(ratio*10))+'░'.repeat(10-Math.floor(ratio*10)):'    •     '}] ${known?Math.floor(ratio*100)+'% ':''}reste ≈ ${eta}`;if(line.length>width-1)line=`${known?Math.floor(ratio*100)+'% · ':''}reste ≈ ${eta}`;}this.output.write('\r\x1b[2K'+line);}
  else this.output.write(line+'\n');
 }
 stop(){if(this.timer)clearInterval(this.timer);this.timer=undefined;this.clear();this.phase='';}
}
