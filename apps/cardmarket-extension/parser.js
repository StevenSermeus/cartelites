/* Injected only after a click. No fetch, cookies, navigation or hidden page collection. */
function parseVisitedCardmarket(doc,href,now,requestId){
 const url=new URL(href);
 if(url.origin!=='https://www.cardmarket.com'||!/^\/[a-z]{2}\/[A-Za-z][A-Za-z0-9]*\/Products\/(Singles|Cards)\/[^/]+\/[^/]+\/?$/.test(url.pathname))throw new Error('Open a Cardmarket single-card product page.');
 if(doc.querySelector('#challenge-form')||/captcha|just a moment|access denied/i.test(doc.title))throw new Error('Complete the page challenge yourself first.');
 const title=doc.querySelector('h1')?.textContent?.trim();if(!title)throw new Error('Product heading unavailable.');
 const rows=[...doc.querySelectorAll('#table .table-body .article-row')];
 // A price trend / search minimum alone must never become an offer or a zero-offer capture.
 if(!doc.querySelector('#table .table-body'))throw new Error('Offer table unavailable.');
 const money=value=>{let s=(value??'').trim();const match=s.match(/€|EUR|£|GBP|CHF|US\$|USD/i);if(!match)return null;const token=match[0].toUpperCase(),currency=token==='€'||token==='EUR'?'EUR':token==='£'||token==='GBP'?'GBP':token==='CHF'?'CHF':'USD';
  s=s.replace(match[0],'').replace(/[\s\u00a0']/g,'');const comma=s.lastIndexOf(','),dot=s.lastIndexOf('.');
  if(comma>=0&&dot>=0)s=comma>dot?s.replace(/\./g,'').replace(',','.'):s.replace(/,/g,'');else if(comma>=0)s=s.replace(',','.');
  if(!/^\d+(?:\.\d{1,2})?$/.test(s))return null;const minor=Math.round(Number(s)*100);return Number.isSafeInteger(minor)?{minor,currency}:null;};
 const hidden=row=>{
  if(typeof row.checkVisibility==='function'&&!row.checkVisibility({checkOpacity:true,checkVisibilityCSS:true}))return true;
  if(typeof row.getClientRects==='function'&&!row.getClientRects().length)return true;
  for(let node=row,depth=0;node&&depth<50;node=node.parentElement,depth++){
   if(node.hasAttribute?.('hidden')||node.getAttribute?.('hidden')!==null&&node.getAttribute?.('hidden')!==undefined||node.getAttribute?.('aria-hidden')==='true'||/display\s*:\s*none|visibility\s*:\s*hidden/i.test(node.getAttribute?.('style')||''))return true;
   const style=doc.defaultView?.getComputedStyle?.(node);if(style&&(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'||style.opacity==='0'))return true;
  }return false;
 };
 const offers=[],ids=new Set();let skipped=0;
 for(const row of rows){if(hidden(row)){skipped++;continue;}const listingId=row.id.match(/^articleRow(\d+)$/)?.[1],price=money(row.querySelector('.col-offer .price-container .color-primary,.mobile-offer-container .color-primary')?.textContent);
  if(!listingId||price===null||ids.has(listingId)||offers.length>=100){skipped++;continue;}ids.add(listingId);
  const labels=[...row.querySelectorAll('.product-attributes .icon')].map(e=>e.getAttribute('aria-label')||e.getAttribute('data-original-title')||e.getAttribute('title')||'');
  const languages={English:'en',Anglais:'en',French:'fr','Français':'fr',German:'de',Allemand:'de',Spanish:'es',Espagnol:'es',Italian:'it',Italien:'it',Japanese:'ja',Japonais:'ja','Simplified Chinese':'zh-Hans','Traditional Chinese':'zh-Hant','Chinois simplifié':'zh-Hans','Chinois traditionnel':'zh-Hant',Chinese:'zh',Chinois:'zh',Portuguese:'pt',Portugais:'pt',Korean:'ko','Coréen':'ko',Russian:'ru',Russe:'ru',Dutch:'nl','Néerlandais':'nl',Thai:'th','Thaï':'th',Indonesian:'id','Indonésien':'id',Polish:'pl',Polonais:'pl','Latin American Spanish':'es-419','Espagnol latino-américain':'es-419'};
  const languageLabel=labels.find(x=>Object.keys(languages).some(k=>k.toLowerCase()===x.trim().toLowerCase()));
  const qty=row.querySelector('.amount-container .item-count,.col-offer .amount-container')?.textContent?.trim();
  const shipping=money(row.querySelector('.shipping-cost,.shipping-price,[data-shipping-price]')?.textContent);
  offers.push({listingId,priceMinor:price.minor,currency:price.currency,quantity:qty&&/^\d+$/.test(qty)?Number(qty):null,condition:row.querySelector('.article-condition .badge,.article-condition')?.textContent?.trim()||null,language:languageLabel?(languages[Object.keys(languages).find(k=>k.toLowerCase()===languageLabel.trim().toLowerCase())]||languageLabel.trim()):null,shippingMinor:shipping?.currency===price.currency?shipping.minor:null,seller:row.querySelector('.seller-name a[href*="/Users/"]')?.textContent?.trim()||null});
 }
 const filters=[...url.searchParams].map(([name,value])=>({name,value}));
 // Record named marketplace filter controls too: AJAX selections may not be in the URL.
 const filterNames=/^(?:idLanguage|language|idCondition|minCondition|maxCondition|condition|isFoil|isReverseHolo|isSigned|isAltered|isPlayset|sellerCountry|sellerType|minPrice|maxPrice|sortBy|sellerLocation)(?:\[\])?$/;
 for(const control of doc.querySelectorAll('select[name],input[name]')){const name=control.getAttribute('name');if(!filterNames.test(name||''))continue;
  const type=(control.getAttribute('type')||'').toLowerCase();if(type==='checkbox'||type==='radio'){if(control.checked)filters.push({name:`control:${name}`,value:String(control.value||'true')});else if(type==='checkbox')filters.push({name:`control:${name}`,value:'false'});}
  else if(control.selectedOptions){for(const option of control.selectedOptions)filters.push({name:`control:${name}`,value:String(option.value)});}
  else filters.push({name:`control:${name}`,value:String(control.value||'')});
 }
 if(filters.length>30||filters.some(f=>f.name.length>80||f.value.length>200))throw new Error('Page filters exceed the capture limit.');
 const page=Number(url.searchParams.get('site')||1);url.search='';url.hash='';
 return {requestId,productUrl:url.href,productName:title,externalProductId:null,observedAt:now,parserVersion:'cardmarket-dom/1.1.0',page,hasNextPage:doc.querySelector('.pagination a[rel="next"],.pagination a[aria-label="Next"],.pagination a[aria-label="Suivant"]')?true:doc.querySelector('.pagination .disabled[aria-label="Next"],.pagination .disabled[aria-label="Suivant"]')?false:null,coverage:skipped?'partial-page':'visible-page',filters,rowsSeen:rows.length,rowsSkipped:skipped,offers};
}
if(typeof module!=='undefined')module.exports={parseVisitedCardmarket};
