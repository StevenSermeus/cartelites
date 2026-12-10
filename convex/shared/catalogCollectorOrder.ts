/** Collector numbers are natural identifiers: 2 < 10, TG2 < TG10, 203/XY-P -> 203. */
export function compareCollectorNumbers(a?:string,b?:string){
 const clean=(value?:string)=>(value??'').trim().normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().split('/')[0].trim();
 const left=clean(a),right=clean(b);
 if(!left||!right)return left? -1:right?1:0;
 const chunks=(value:string)=>value.match(/\d+|\D+/g)??[];
 const aa=chunks(left),bb=chunks(right);
 for(let i=0;i<Math.min(aa.length,bb.length);i++){
  let x=aa[i],y=bb[i];
  if(/^\d+$/.test(x)&&/^\d+$/.test(y)){
   x=x.replace(/^0+(?=\d)/,'');y=y.replace(/^0+(?=\d)/,'');
   if(x.length!==y.length)return x.length-y.length;
  }
  if(x!==y)return x<y?-1:1;
 }
 return aa.length-bb.length;
}
export function compareCollectorCards(a:{number?:string;id:string},b:{number?:string;id:string}){
 return compareCollectorNumbers(a.number,b.number)||(a.id<b.id?-1:a.id>b.id?1:0);
}
