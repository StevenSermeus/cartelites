/** Offline-imported species vocabulary. No external metadata requests at search time. */
export type SearchSpecies = {dexNumber:number;name?:string;localizedNames?:string[]};
export type SpeciesMatchType = 'exact'|'prefix'|'fuzzy'|'selected';
export function normalizeSpeciesName(value:string){
 return value.normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase()
  .replace(/['’:.\/\-_]/g,' ').replace(/(\p{L})(\d)/gu,'$1 $2').replace(/(\d)(\p{L})/gu,'$1 $2')
  .replace(/\s+/g,' ').trim();
}
function aliases(row:SearchSpecies){return [...new Set([row.name??'',...(row.localizedNames??[]).map(name=>name.slice(name.indexOf('=')+1))].map(normalizeSpeciesName).filter(Boolean).flatMap(name=>[name,name.replace(/\s+/g,'')]))];}
export function speciesDisplayName(row:SearchSpecies){return (row.localizedNames??[]).find(name=>name.startsWith('fr='))?.slice(3)??row.name??String(row.dexNumber);}
/** Bounded optimal-string-alignment edit distance, including one adjacent transposition. */
export function speciesEditDistance(a:string,b:string,max:number){
 if(Math.abs(a.length-b.length)>max)return max+1;
 let prevPrev:number[]=[];let prev=Array.from({length:b.length+1},(_,i)=>i);
 for(let i=1;i<=a.length;i++){
  const next=[i];let minimum=i;
  for(let j=1;j<=b.length;j++){
   let value=Math.min(next[j-1]+1,prev[j]+1,prev[j-1]+(a[i-1]===b[j-1]?0:1));
   if(i>1&&j>1&&a[i-1]===b[j-2]&&a[i-2]===b[j-1])value=Math.min(value,prevPrev[j-2]+1);
   next[j]=value;minimum=Math.min(minimum,value);
  }
  if(minimum>max)return max+1;
  prevPrev=prev;prev=next;
 }
 return prev[b.length];
}
type Candidate={row:SearchSpecies;start:number;length:number;input:string;distance:number};
/** Exact names always win. Ambiguous prefixes/typos are offered as choices, never merged. */
export function resolveSpeciesQuery(query:string,rows:SearchSpecies[],selectedId?:number){
 const parts=normalizeSpeciesName(query).split(' ').filter(Boolean);
 const selected=selectedId===undefined?undefined:rows.find(row=>row.dexNumber===selectedId);
 const vocabulary=(selected?[selected]:rows).map(row=>({row,names:aliases(row)}));
 const spans:{start:number;length:number;input:string}[]=[];
 for(let start=0;start<parts.length;start++)for(let length=Math.min(4,parts.length-start);length>=1;length--){
  const input=parts.slice(start,start+length).join(' ');
  if(input.length<=80)spans.push({start,length,input});
 }
 let candidates:Candidate[]=[];let type:SpeciesMatchType='exact';
 for(const mode of ['exact','prefix','fuzzy'] as const){
  for(const entry of vocabulary)for(const span of spans){
   // Partial/typo aliases must not reinterpret extension titles (Roaring Skies,
   // Team Magma, Dragon Vault) as unrelated species. Mixed approximate queries
   // are limited to an alias plus numeric collector/short set-code tokens.
   const rest=[...parts.slice(0,span.start),...parts.slice(span.start+span.length)];
   if(mode!=='exact'&&!selected&&rest.length&&!(rest.some(part=>/\d/.test(part))&&rest.every(part=>/^\d+(?:\/\d+)?$/.test(part)||/^[a-z]{1,3}$/.test(part))))continue;
   let best=Infinity;
   for(const name of entry.names){
    if(mode==='exact'&&name===span.input)best=0;
    if(mode==='prefix'&&span.input.length>=3&&!/\d/.test(span.input)&&name.startsWith(span.input))best=0;
    if(mode==='fuzzy'&&span.length===1&&/^[a-z]{4,40}$/.test(span.input)&&/^[a-z]+$/.test(name)){
     const threshold=span.input.length>=8?2:1;
     const distance=speciesEditDistance(span.input,name,threshold);
     if(distance<=threshold)best=Math.min(best,distance);
    }
   }
   if(best!==Infinity)candidates.push({...span,row:entry.row,distance:best});
  }
  if(candidates.length){type=mode;break;}
 }
 if(!candidates.length){
  return {match:selected?{id:selected.dexNumber,name:speciesDisplayName(selected),input:'',matchType:'selected' as const}:undefined,suggestions:[] as {id:number;name:string}[],remaining:query};
 }
 candidates.sort((a,b)=>a.distance-b.distance||b.length-a.length||b.input.length-a.input.length||a.start-b.start||a.row.dexNumber-b.row.dexNumber);
 const first=candidates[0];
 const best=candidates.filter(candidate=>candidate.distance===first.distance&&candidate.length===first.length&&candidate.input.length===first.input.length&&candidate.start===first.start);
 const distinct=[...new Map(best.map(candidate=>[candidate.row.dexNumber,candidate])).values()];
 if(distinct.length>1&&!selected)return {match:undefined,suggestions:distinct.slice(0,8).map(candidate=>({id:candidate.row.dexNumber,name:speciesDisplayName(candidate.row)})),remaining:query};
 const choice=distinct[0];
 return {match:{id:choice.row.dexNumber,name:speciesDisplayName(choice.row),input:choice.input,matchType:selected?'selected' as const:type},suggestions:[],remaining:[...parts.slice(0,choice.start),...parts.slice(choice.start+choice.length)].join(' ')};
}
