// Public listing evidence and matching official Shopee search records. Keep image bytes out of model results.
import {inspectEmbeddedListingEvidence} from './shopee-response-evidence.mjs';
import {catalogMaxAgeMs,readCatalogProduct} from './shopee-catalog.mjs';

const markets=['shopee.com.my','shopee.sg','shopee.co.id','shopee.co.th','shopee.vn','shopee.ph','shopee.com.br','shopee.tw'];
const malaysiaAppShareHost='my.shp.ee';
const isShortToken=url=>/^\/[a-z0-9_-]{1,128}\/?$/i.test(url.pathname);
const isMalaysiaAppShare=url=>url.hostname===malaysiaAppShareHost&&isShortToken(url);
const isOuterShort=url=>url.hostname==='bit.ly'&&isShortToken(url);
const listingHosts=new Set(['shp.ee','shope.ee','shopee.my',malaysiaAppShareHost,...markets,...markets.map(h=>'s.'+h),...markets.map(h=>'www.'+h)]);
const affiliateHosts=new Set(['s.shopee.com.my','shope.ee','shp.ee']);
const malaysiaItemInfoHosts=new Set(['shopee.com.my','www.shopee.com.my','shopee.my','www.shopee.my']);
const isShopeeShort=url=>(affiliateHosts.has(url.hostname)||url.hostname===malaysiaAppShareHost)&&isShortToken(url)&&!isAffiliateWrapper(url);
const isMalaysiaItemInfo=url=>malaysiaItemInfoHosts.has(url.hostname)&&/^\/item_info\/?$/.test(url.pathname);
const malaysiaLanding=/^\/(?:opaanlp|universal-link\/(?:opaanlp|product))\/(\d{1,20})\/(\d{1,20})\/?$/;
const malaysiaAppIds=new Map([['android-app:','com.shopee.my'],['ios-app:','959841113']]);
const trackingParameters=new Set(['exp_group','gads_t_sig','mmp_pid','uls_trackid']);
// Shopee serves product metadata to its public mobile web view on some listings.
const mobilePreviewAgent='Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 Chrome/132.0.0.0 Mobile Safari/537.36';
const publicMalaysiaImageHosts=['down-my.img.susercontent.com','cf.shopee.com.my'];
const primaryImageKey=/^(?:[a-f0-9]{32}|[a-z]{2}-\d{8}-[a-z0-9]{4,12}-[a-z0-9]{8,40})$/;
const itemKey=path=>{
 const match=path.match(/\/product\/(\d+)\/(\d+)(?:\/|$)/)||path.match(/-i\.(\d+)\.(\d+)(?:\/|$)/);
 return match?match[1]+':'+match[2]:null;
};
const failure=(code,message)=>Object.assign(new Error(message),{code});
// The official Malaysia product sitemap publishes both app links with one HTTPS item_info route.
function malaysiaShopeeAppProduct(url){
 if(url.hostname!==malaysiaAppIds.get(url.protocol)||url.pathname!=='/shopeemy/home'||url.username||url.password||url.port)throw Error('Invalid Shopee app route.');
 const routes=url.searchParams.getAll('navRoute');
 if(routes.length!==1||!/^[-A-Za-z0-9_+\/]+={0,2}$/.test(routes[0]))throw Error('Invalid Shopee app route.');
 const decoded=atob(routes[0].replaceAll('-','+').replaceAll('_','/'));
 const fields=[...decoded.matchAll(/"(?:[^"\\]|\\.)*"(?=\s*:)/g)].map(([key])=>JSON.parse(key));
 if(['paths','webNav','url'].some(key=>fields.filter(field=>field===key).length!==1))throw Error('Invalid Shopee app route.');
 const {paths}=JSON.parse(decoded);
 if(!Array.isArray(paths)||paths.length!==1||typeof paths[0]?.webNav?.url!=='string')throw Error('Invalid Shopee app route.');
 const web=new URL(paths[0].webNav.url);
 if(!isMalaysiaItemInfo(web))throw Error('Invalid Shopee app route.');
 return web;
}
// The app launcher carries an ordinary HTTPS destination. Decode it once.
function malaysiaReactProduct(url){
 if(url.hostname.toLowerCase()!=='reactpath'||!['','/'].includes(url.pathname)||url.username||url.password||url.port)throw Error('Invalid Shopee app route.');
 const routes=url.searchParams.getAll('navigate_url');
 if(routes.length!==1)throw Error('Invalid Shopee app route.');
 const web=new URL(routes[0]);
 if(!malaysiaItemInfoHosts.has(web.hostname)||!(isMalaysiaItemInfo(web)||itemKey(web.pathname)||malaysiaLanding.test(web.pathname)))throw Error('Invalid Shopee product route.');
 return web;
}
export function isShopeeLink(value){
 try{
  const url=new URL(value);
  return listingHosts.has(url.hostname)||url.hostname==='www.shopee.my'||isOuterShort(url)||
   url.protocol==='shopeemy:'&&url.hostname.toLowerCase()==='reactpath'||url.hostname===malaysiaAppIds.get(url.protocol);
 }catch{return false;}
}
export function shopeeUrl(value){
 const invalid=()=>failure('INVALID_SHOPEE_URL','Use a valid Shopee product link.');
 if(String(value).length>2048)throw invalid();
 let u;
 try{
  u=new URL(value);
  if(malaysiaAppIds.has(u.protocol))u=malaysiaShopeeAppProduct(u);
  else if(u.protocol==='shopeemy:')u=malaysiaReactProduct(u);
 }catch{throw invalid();}
 if(u.hostname==='www.shopee.my')u.hostname='shopee.com.my';
 if(u.protocol!=='https:'||u.username||u.password||u.port||!(listingHosts.has(u.hostname)||isOuterShort(u))||u.pathname==='/'||(u.hostname===malaysiaAppShareHost&&!isMalaysiaAppShare(u)))throw invalid();
 if(malaysiaItemInfoHosts.has(u.hostname)){
  const landing=u.pathname.match(malaysiaLanding);
  if(landing){
   u.pathname='/product/'+landing[1]+'/'+landing[2];
   u.searchParams.delete('__mobile__');
  }
 }
 if(isMalaysiaItemInfo(u)){
  const shops=u.searchParams.getAll('sid'),items=u.searchParams.getAll('iid');
  if(shops.length!==1||items.length!==1||!/^\d{1,20}$/.test(shops[0])||!/^\d{1,20}$/.test(items[0]))throw failure('PRODUCT_LINK_REQUIRED','The Shopee app link must uniquely identify the shop and product.');
  u.pathname='/product/'+shops[0]+'/'+items[0];
  for(const key of ['sid','iid','_gsrc'])u.searchParams.delete(key);
 }
 if(u.search&&itemKey(u.pathname)){
  for(const name of new Set(u.searchParams.keys())){
   const key=name.toLowerCase();
   if(trackingParameters.has(key)||key.startsWith('utm_'))u.searchParams.delete(name);
  }
 }
 u.hash='';return u.href;
}
export function shopeeImageUrl(value){
 let u;try{u=new URL(value);}catch{throw failure('UNSUPPORTED_PRODUCT_IMAGE','The listing did not provide a supported original product image URL.');}
 if(String(value).length>2048||u.protocol!=='https:'||u.username||u.password||u.port||!(/^(?:[a-z0-9-]+\.)?img\.susercontent\.com$/.test(u.hostname)||/^(?:[a-z0-9-]+\.)*susercontent\.com$/.test(u.hostname)||markets.some(h=>u.hostname==='cf.'+h))||!u.pathname.includes('/file/'))throw failure('UNSUPPORTED_PRODUCT_IMAGE','The listing did not provide a supported original product image URL.');
 u.hash='';return u.href;
}
const clean=(v,n=1200)=>String(v??'').replace(/<[^>]*>/g,' ').replace(/[\u0000-\u001f]+/g,' ').replace(/\s+/g,' ').trim().slice(0,n);
const decode=s=>String(s||'').replace(/&(#x[\da-f]+|#\d+|amp|quot|apos|lt|gt);/gi,(_,c)=>{if(c[0]==='#'){const n=parseInt(c.slice(c[1]?.toLowerCase()==='x'?2:1),c[1]?.toLowerCase()==='x'?16:10);return n>0&&n<=0x10ffff?String.fromCodePoint(n):'';}return {amp:'&',quot:'"',apos:"'",lt:'<',gt:'>'}[c.toLowerCase()];});
function attrs(tag){const out={};for(const m of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g))out[m[1].toLowerCase()]=decode(m[2]??m[3]??m[4]);return out;}
function listingIdentity(value, base) {
 if (typeof value !== 'string') return null;
 const reference = value.trim();
 // A query or fragment alone inherits the requested ID and proves nothing.
 if (!reference.startsWith('/') && !/^(?:https|android-app|ios-app|shopeemy):\/\//i.test(reference)) return null;
 try {
  const url = new URL(shopeeUrl(new URL(reference, base).href));
  const market = url.hostname === 'shopee.my' ? 'shopee.com.my' : url.hostname.replace(/^(?:www|s)\./, '');
  const key = itemKey(url.pathname);
  return markets.includes(market) && key ? `${market}/${key}` : null;
 } catch {
  return null;
 }
}
const selectionError=()=>failure('SHOPEE_VARIANT_UNVERIFIED','The Shopee link does not identify one selected variation.');
const selectionId=value=>typeof value==='number'&&Number.isSafeInteger(value)&&value>=0?String(value)
 :typeof value==='string'&&/^\d{1,20}$/.test(value)?value:undefined;
function displayModelId(raw){
 let extra;
 try {extra=JSON.parse(raw);}
 catch {if(raw.includes('display_model_id'))throw selectionError();return;}
 if(!extra||Array.isArray(extra)||typeof extra!=='object'||!Object.hasOwn(extra,'display_model_id'))return;
 // Accept the observed public key only, with one unambiguous spelling. This
 // also rejects duplicate keys that JSON.parse would otherwise overwrite.
 const modelKeys=[...raw.matchAll(/"(?:[^"\\]|\\.)*"(?=\s*:)/g)].filter(([key])=>JSON.parse(key)==='display_model_id');
 if(modelKeys.length!==1||modelKeys[0][0]!=='"display_model_id"')throw selectionError();
 const model=selectionId(extra.display_model_id);
 if(model===undefined)throw selectionError();
 return model;
}
function listingVariation(value) {
 if(!value)return undefined;
 const params=new URL(value).searchParams,values=params.getAll('variation_id');
 if(values.length>1||values.length===1&&selectionId(values[0])===undefined)throw selectionError();
 const special=params.getAll('extraParams'),models=special.map(displayModelId).filter(id=>id!==undefined);
 if(models.length&&special.length!==1)throw selectionError();
 return reconcileListingVariation(values[0],models[0]);
}
function hasOnlyKnownSelectionParams(params){
 return [...params.keys()].every(name=>{
  if(name==='variation_id')return true;
  if(name!=='extraParams')return false;
  const raw=params.get(name);
  return displayModelId(raw)!==undefined&&Object.keys(JSON.parse(raw)).every(key=>['display_model_id','model_selection_logic'].includes(key));
 });
}
function reconcileListingVariation(expected,observed) {
 if(expected!==undefined&&observed!==undefined&&expected!==observed)
  throw failure('SHOPEE_VARIANT_MISMATCH','Shopee redirected to a different selected variation.');
 return expected??observed;
}
function malaysiaSearchTarget(value,{allowVariant=false}={}) {
 if(!value)return;
 const identity=listingIdentity(value);
 if(!identity?.startsWith('shopee.com.my/'))return;
 const [shopId,itemId]=identity.slice('shopee.com.my/'.length).split(':');
 const url=new URL(value);
 if(!allowVariant&&listingVariation(url)!==undefined)return;
 const titleSlug=url.pathname.match(/^\/([^/]+)-i\.\d+\.\d+\/?$/)?.[1];
 if(!titleSlug&&!/^\/product\/\d+\/\d+\/?$/.test(url.pathname))return;
 let titleHint='';
 if(titleSlug){
  try{titleHint=clean(decodeURIComponent(titleSlug).replace(/-+/g,' '),240);}catch{}
 }
 url.search='';
 url.hash='';
 return {market:'MY',shopId,itemId,listingUrl:url.href,query:titleHint || shopId+' '+itemId};
}
function malaysiaLinkedImageTarget(address, model) {
 if(!address)return;
 const url=new URL(address);
 const ownModel=listingVariation(url);
 if(ownModel!==undefined&&ownModel!==model||ownModel===undefined&&url.searchParams.has('extraParams'))return;
 const images=url.searchParams.getAll('image_ids');
 if(images.length!==1||!primaryImageKey.test(images[0]))return;
 const target=malaysiaSearchTarget(url.href,{allowVariant:true});
 if(!target)return;
 const listing=new URL(target.listingUrl);
 if(model!==undefined)listing.searchParams.set('variation_id',model);
 listing.searchParams.set('image_ids',images[0]);
 return {...target,listingUrl:listing.href,...(model!==undefined?{modelId:model}:{}),selectedImageId:images[0]};
}
const isAffiliateWrapper=url=>affiliateHosts.has(url.hostname)&&/^\/an_redir\/?$/.test(url.pathname);
function malaysiaAffiliateListing(value) {
 if(!value)return;
 const wrapper=new URL(value);
 if(!isAffiliateWrapper(wrapper))return;
 const origins=wrapper.searchParams.getAll('origin_link');
 if(origins.length!==1||!/^https:\/\//i.test(origins[0]))return;
 try {
  const listingUrl=shopeeUrl(origins[0]);
  if(malaysiaSearchTarget(listingUrl,{allowVariant:true}))return listingUrl;
 } catch {
  // An embedded URL is a hint only; the actual redirect is still validated.
 }
}
function images(value){const out=[];for(const v of [value].flat().slice(0,12)){try{const url=shopeeImageUrl(typeof v==='string'?v:v?.url||v?.contentUrl);if(!out.includes(url))out.push(url);}catch{}}return out.slice(0,3);}
function evidence(p){
 p=p&&typeof p==='object'?p:{};const brand=typeof p.brand==='string'?p.brand:p.brand?.name;
 const e={name:typeof p.name==='string'?clean(p.name,240):'',description:typeof p.description==='string'?clean(p.description):'',images:images(p.image),brand:typeof brand==='string'?clean(brand,100):'',specifications:[]};
 for(const v of [p.additionalProperty||[]].flat().slice(0,12))if(typeof v?.name==='string'&&['string','number','boolean'].includes(typeof v.value))e.specifications.push({name:clean(v.name,80),value:clean(v.value,180)});
 const offer=[p.offers].flat()[0];if(offer&&typeof offer==='object'){
  const price=offer.price??offer.lowPrice,currency=clean(offer.priceCurrency,5);
  if((typeof price==='string'&&/^\d+(?:\.\d{1,4})?$/.test(price))||(typeof price==='number'&&Number.isFinite(price)&&price>=0))e.listedPrice={value:String(price),...(currency?{currency}:{}),...(['string','number'].includes(typeof offer.highPrice)?{high:clean(offer.highPrice,30)}:{})};
 }
 return e;
}
function listingPageSignal(html, openGraphTitle) {
 const names = [html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1], openGraphTitle]
  .map(name => clean(decode(name), 160));
 if (names.some(name => /^(?:verify (?:your identity|that you are human|you are human)|security verification|security check|captcha|just a moment\b)/i.test(name))) return 'verification_screen';
 if (names.some(name => /^(?:shopee\s*[-|:]?\s*)?(?:login|log in|sign in)(?:\s*[-|:]\s*shopee(?: malaysia)?)?$/i.test(name))) return 'sign_in_screen';
 if (names.some(name => /^(?:access denied|forbidden)(?:\s*[-|:]\s*shopee(?: malaysia)?)?$/i.test(name))) return 'access_denied_screen';
}
function titleRule(name) {
 if (!name) return 'missing_name';
 if (/^shopee(?:\s+(?:malaysia|singapore|indonesia|thailand|philippines|vietnam|brazil|taiwan))?$/i.test(name)) return 'generic_marketplace_name';
 if (/^(?:shopee(?:\s+(?:malaysia|singapore|indonesia|thailand))?\s*[-|:]?\s*(?:login|sign in)|login|sign in|access denied|verify|just a moment|captcha)/i.test(name)) return 'access_or_verification_prefix';
 if (/^shopee(?:\s+(?:malaysia|singapore|indonesia|thailand))?\s*[-|:]?\s*(?:online|free|buy|shopping)/i.test(name)) return 'marketplace_prefix';
}

function productNameFromBuyTitle(title) {
 const name = title.match(/^shopee(?:\s+(?:malaysia|singapore|indonesia|thailand))?\s*[-|:]?\s*buy\s+(.+)$/i)?.[1];
 if (!name || titleRule(name) || /^(?:and sell|online shopping|shop online|free shipping)\b|^(?:now|more|anything|everything)$/i.test(name)) return null;
 return name;
}

function rejectListingIdentity(diagnostic) {
 if (diagnostic) Object.assign(diagnostic,{pageSignal:'product_id_mismatch',identityCheck:'different_product'});
 throw failure('PRODUCT_ID_MISMATCH','Shopee returned a different site, shop or product ID.');
}

function publicListingMetadata(html){
 const meta={}, graphUrls=[];
 for(const tag of html.match(/<meta\b[^>]*>/gi)||[]){
  const a=attrs(tag);const key=(a.property||a.name||'').toLowerCase();
  if(key==='og:url'&&a.content)graphUrls.push(a.content);
  if(key&&a.content&&!meta[key])meta[key]=a.content;
 }
 const canonicalUrls=(html.match(/<link\b[^>]*>/gi)||[]).map(attrs)
  .filter(link=>link.rel?.toLowerCase().split(/\s+/).includes('canonical')&&link.href)
  .map(link=>link.href);
 const found=[];const visit=(v,depth=0)=>{if(depth>6||found.length>20||!v)return;if(Array.isArray(v)){for(const x of v.slice(0,30))visit(x,depth+1);return;}if(typeof v!=='object')return;const types=[v['@type']].flat();if(types.includes('Product')||types.includes('ProductGroup'))found.push(v);else{visit(v['@graph'],depth+1);visit(v.mainEntity,depth+1);}};
 for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)){if(attrs(m[1]).type?.toLowerCase()!=='application/ld+json')continue;try{visit(JSON.parse(m[2]));}catch{}}
 return {meta,graphUrls,canonicalUrls,found};
}
export function parseShopeeListing(html,url,diagnostic,requestedVariant,{listingOnly=false}={}){
 const requested = listingIdentity(url);
 if(!requested){
  if (diagnostic) diagnostic.pageSignal = listingPageSignal(html) ?? 'not_a_product_page';
  throw failure('PRODUCT_LINK_REQUIRED','The link did not resolve to an identifiable Shopee product page.');
 }
 const {meta,graphUrls,canonicalUrls,found}=publicListingMetadata(html);
 const variantId=reconcileListingVariation(requestedVariant,listingVariation(url));
 const matching=found.filter(p=>!p.url||listingIdentity(p.url,url)===requested);
 if(matching.length>1)throw failure('AMBIGUOUS_PRODUCT_DATA','The page exposes multiple products without a unique product identity. No product was selected.');
 let product,variantRecords=[],method;
 if(matching.length===1){
  const p=matching[0];product=evidence(p);method='json-ld';
  variantRecords=Array.isArray(p.hasVariant)?p.hasVariant:p.hasVariant?[p.hasVariant]:[];
 }
 else{product=evidence({name:meta['og:title'],description:meta['og:description']||meta.description,image:meta['og:image']});method='open-graph';}
 if(!product.images.length)product.images=images(meta['og:image']);
 const rule=titleRule(product.name);
 const pageSignal=listingPageSignal(html,meta['og:title']);
 if (diagnostic && (rule || pageSignal)) {
  diagnostic.titleRule=rule ?? 'page_access_title';
  diagnostic.productJsonLdFound=matching.length>0;
  diagnostic.openGraphTitleFound=Boolean(meta['og:title']);
  diagnostic.pageSignal=pageSignal ?? (matching.length || meta['og:title'] ? 'unusable_product_name' : 'no_product_metadata');
 }
 if (pageSignal) throw failure('PRODUCT_DATA_UNAVAILABLE','The page title indicates an access screen.');

 const graphIdentities=graphUrls.map(value=>listingIdentity(value,url));
 const canonicalIdentities=canonicalUrls.map(value=>listingIdentity(value,url));
 const productIdentities=found.map(value=>listingIdentity(value.url,url)).filter(Boolean);
 if ([...graphIdentities,...canonicalIdentities].some(id=>id && id!==requested) ||
     (productIdentities.length && !productIdentities.includes(requested))) rejectListingIdentity(diagnostic);

 if(rule){
  // Only a concrete "Buy <product>" wrapper can be a false positive.
  const recoveredName=rule==='marketplace_prefix' ? productNameFromBuyTitle(product.name) : null;
  if (!recoveredName) throw failure('PRODUCT_DATA_UNAVAILABLE','The page did not expose verifiable product details.');
  let identityEvidence;
  if (method==='json-ld' && listingIdentity(matching[0].url,url)===requested) {
   identityEvidence='product_json_ld_url';
  } else if (method==='open-graph' && meta['og:type']?.trim().toLowerCase()==='product' &&
             graphIdentities.length && graphIdentities.every(id=>id===requested) &&
             canonicalIdentities.every(id=>id===requested)) {
   identityEvidence='open_graph_product_url';
  }
  if (!identityEvidence) {
   if (diagnostic) diagnostic.identityCheck='unverified';
   throw failure('PRODUCT_ID_UNVERIFIED','The listing metadata did not verify the product behind this title.');
  }
  if (diagnostic) {
   diagnostic.identityCheck='same_product';
   diagnostic.identityEvidence=identityEvidence;
   delete diagnostic.pageSignal;
  }
  product.name=recoveredName;
 }
 if(variantId!==undefined){
  // A parent photo or a merchant SKU is not evidence for a Shopee variation.
  for(const v of [...graphUrls,...canonicalUrls]){
   if(listingIdentity(v,url)===requested)
    reconcileListingVariation(variantId,listingVariation(new URL(v,url)));
  }
  const root=matching[0];
  const candidates=variantRecords.length?variantRecords:[root?.['@type']].flat().includes('Product')?[root]:[];
  // The 16-entry picker limit is not a validity test for an explicit SKU. Scan
  // the bounded public response for that one identity, without mapping every SKU.
  let exact=null;
  for(const v of candidates){
   if(listingIdentity(v?.url,url)!==requested)continue;
   let observed;try{observed=listingVariation(new URL(v.url,url));}catch{continue;}
   if(observed!==variantId)continue;
   if(exact){exact=null;break;}
   exact=v;
  }
  const selected=exact?evidence(exact):null;
  if(!selected?.name||titleRule(selected.name)||!selected.images.length)
   throw failure('SHOPEE_VARIANT_UNVERIFIED','Shopee did not expose a matching selected variation with its own original photo.');
  if(!selected.name.toLowerCase().includes(product.name.toLowerCase()))
   selected.name=clean(product.name+' — '+selected.name,512);
  const variantUrl=new URL(url);
  variantUrl.searchParams.set('variation_id',variantId);
  return {sourceUrl:variantUrl.href,itemKey:itemKey(variantUrl.pathname),method,product:selected,variants:[selected],selectedVariant:0,selectedVariationId:variantId,requiresVariantChoice:false};
 }
 let variants=[];
 if(variantRecords.length>16){
  // A bare link may represent the exact parent listing, not a specific SKU.
  // Never substitute its cover when the URL explicitly selects a variant.
  if(!listingOnly||!product.images.length)
   throw failure('TOO_MANY_VARIANTS','The listing has too many variants to identify one safely. No variant was selected.');
 }else{
  variants=variantRecords.map(v=>evidence(v));
  if(variants.some(v=>!v.name))throw failure('VARIANT_DATA_INCOMPLETE','The listing does not clearly identify its variants. No variant was selected.');
 }
 if(!product.images.length&&!variants.some(v=>v.images.length)){
  if (diagnostic) diagnostic.pageSignal = 'no_usable_product_image';
  throw failure('PRODUCT_IMAGE_UNAVAILABLE','The product details did not include a usable original product image. Reference generation has not started.');
 }
 return {sourceUrl:url,itemKey:itemKey(new URL(url).pathname),method,product,variants,requiresVariantChoice:variants.length>1};
}
async function boundedBody(response,limit){
 if(!response.body)throw failure('EMPTY_RESPONSE','The listing response was empty.');
 const reader=response.body.getReader(),parts=[];let total=0;
 for(;;){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>limit){await reader.cancel();throw failure('RESPONSE_TOO_LARGE','The listing response exceeded the safe read limit.');}parts.push(value);}
 const bytes=new Uint8Array(total);let offset=0;for(const part of parts){bytes.set(part,offset);offset+=part.length;}return bytes;
}
// Scope the private evidence capture to the listing the owner is retesting.
const evidenceListing='shopee.com.my/1627531788:47512158737';
function recordListingEvidence(html,diagnostic,listing){
 const parserResult=listing?'extracted':'blocked';
 const summary={parserResult,...(listing?{standardSource:listing.method}:{})};
 if (['sign_in_screen','verification_screen','access_denied_screen'].includes(diagnostic.pageSignal)) {
  diagnostic.responseEvidence={...summary,result:'access_screen'};
  return;
 }
 try {
  const scanned=inspectEmbeddedListingEvidence(html,{
   shopId:'1627531788',itemId:'47512158737',validateImageUrl:shopeeImageUrl,
  });
  diagnostic.responseEvidence={...summary,...scanned};
 } catch {
  diagnostic.responseEvidence={...summary,result:'evidence_scan_incomplete'};
 }
}

// Shopee's mobile short-link page embeds these JSON strings in its launcher.
// Read the destinations as data and require an exact Malaysian listing.
function mobileShareDestination(html,base){
 const configs=[...html.matchAll(/<script\b[^>]*>\s*var\s+CONFIG\s*=\s*\{\s*httpUrl\s*:\s*("(?:[^"\\]|\\.)*")(?:\s*,\s*deepLinkUrl\s*:\s*("(?:[^"\\]|\\.)*"))?/gi)];
 if(!configs.length)return;
 const unsupported=()=>failure('PRODUCT_LINK_REQUIRED','The Malaysian Shopee share link did not identify one Malaysian product listing.');
 if(configs.length!==1)throw unsupported();
 const [,fallback,app]=configs[0];
 const address=JSON.parse(fallback);
 if(!/^https:\/\//i.test(address))throw unsupported();
 const identity=listingIdentity(address,base);
 if(!identity?.startsWith('shopee.com.my/'))throw unsupported();
 if(app){
  const appAddress=JSON.parse(app);
  if(/^shopeemy:\/\/reactpath(?:[/?]|$)/i.test(appAddress)){
   const appIdentity=listingIdentity(appAddress,base);
   if(appIdentity!==identity)throw unsupported();
   const web=shopeeUrl(address),app=shopeeUrl(appAddress);
   const webModel=listingVariation(web),appModel=listingVariation(app);
   reconcileListingVariation(webModel,appModel);
   const webPhoto=malaysiaLinkedImageTarget(web,webModel)?.selectedImageId;
   const appPhoto=malaysiaLinkedImageTarget(app,appModel)?.selectedImageId;
   if(webPhoto!==appPhoto)throw selectionError();
   if(appModel!==undefined&&webModel===undefined)return appAddress;
  }
 }
 return address;
}

export async function fetchShopeeListing(input,fetcher=fetch,diagnostic={},capture,searchContext={},options){
 let url=shopeeUrl(input),mobilePreview;
 const seen=new Set(),signal=AbortSignal.timeout(15000);
 const embedded=malaysiaAffiliateListing(url);
 const initial=new URL(url);
 const malaysianShare=isMalaysiaAppShare(initial)||isOuterShort(initial)||initial.hostname==='s.shopee.com.my';
 let affiliateTarget=malaysiaSearchTarget(embedded,{allowVariant:true});
 let requested=listingIdentity(url)??(embedded?listingIdentity(embedded):null);
 let requestedVariant=reconcileListingVariation(listingVariation(url),listingVariation(embedded));
 searchContext.target=requestedVariant===undefined?(malaysiaSearchTarget(url)??affiliateTarget):undefined;
 searchContext.linkedTarget=malaysiaLinkedImageTarget(url,requestedVariant)??malaysiaLinkedImageTarget(embedded,requestedVariant);
 const captureEvidence=requested===evidenceListing;
 for(let hop=0;hop<5;hop++){
  const useMobilePreview=mobilePreview===url;
  const visit=(useMobilePreview?'mobile ':'web ')+url;
  if(seen.has(visit))throw failure('REDIRECT_LOOP','The Shopee link redirects in a loop.');
  seen.add(visit);
  Object.assign(diagnostic,{stage:'request',hostname:new URL(url).hostname,redirectCount:hop});
  delete diagnostic.shopeeHttpStatus;
  delete diagnostic.responseType;
  let r;
  try {
   r=await fetcher(url,{redirect:'manual',signal,headers:{
    ...(useMobilePreview
     ?{'User-Agent':mobilePreviewAgent,'Accept-Language':'ms-MY,ms;q=0.9,en-MY;q=0.8'}
     :{Accept:'text/html,application/xhtml+xml'}),
   }});
  } catch (error) {
   if (signal.aborted) throw signal.reason;
   throw error;
  }
  const contentType = r.headers.get('content-type');
  const isHtml = /text\/html|application\/xhtml\+xml/i.test(contentType || '');
  Object.assign(diagnostic,{stage:'response',shopeeHttpStatus:r.status,responseType:isHtml?'html':contentType?'other':'missing'});
  const httpRedirect=[301,302,303,307,308].includes(r.status);
  let bytes,location;
  if(httpRedirect){
   await r.body?.cancel();
   location=r.headers.get('location');
  }else if(r.ok&&isHtml&&isShopeeShort(new URL(url))){
   bytes=await boundedBody(r,1800000);
   location=mobileShareDestination(new TextDecoder().decode(bytes),url);
  }
  if(httpRedirect||location){
   diagnostic.stage='redirect';
   if(!location)throw failure('INVALID_REDIRECT','The Shopee redirect did not provide a destination.');
   let locationUrl;
   try{locationUrl=new URL(location,url);}catch{throw failure('INVALID_REDIRECT','Shopee returned an invalid redirect destination.');}
   if(isOuterShort(locationUrl))throw failure('INVALID_REDIRECT','A short link redirected to another third-party short link.');
   // Shopee sometimes returns a generic app error shell from its shortener.
   // There is no product ID on that page. Re-read the original redirect once.
   if(!requested&&isShopeeShort(new URL(url))&&locationUrl.origin==='https://shope.ee'&&
      !locationUrl.username&&!locationUrl.password&&locationUrl.pathname==='/error_page'){
    diagnostic.pageSignal='share_error_landing';
    if(useMobilePreview)throw failure('PRODUCT_LINK_REQUIRED','Shopee returned an error page for this share link.');
    mobilePreview=url;
    hop--;
    continue;
   }
   if(malaysianShare){
    // Some app tokens pass through another Shopee shortener. The complete
    // chain still has to establish a Malaysian product identity.
    const destination=listingIdentity(locationUrl.href)??listingIdentity(malaysiaAffiliateListing(locationUrl.href));
    const officialShortHop=isShopeeShort(locationUrl);
    const accessLanding=requested&&locationUrl.hostname==='shopee.com.my'&&/^\/(?:verify|buyer\/login)(?:\/|$)/.test(locationUrl.pathname);
    if(!isMalaysiaAppShare(locationUrl)&&!officialShortHop&&!accessLanding&&!destination?.startsWith('shopee.com.my/')){
     searchContext.target=undefined;
     searchContext.linkedTarget=undefined;
     throw failure('PRODUCT_LINK_REQUIRED','The Malaysian Shopee share link did not identify a Malaysian product listing.');
    }
   }
   const nextUrl=shopeeUrl(locationUrl.href);
   const redirect=new URL(nextUrl), redirectedEmbedded=malaysiaAffiliateListing(nextUrl);
   const redirectedAffiliate=malaysiaSearchTarget(redirectedEmbedded,{allowVariant:true});
   // A later explicit target must be valid; it cannot inherit a base item.
   if(requested&&isAffiliateWrapper(redirect)&&redirect.searchParams.has('origin_link')&&!redirectedEmbedded){
    searchContext.target=undefined;
    throw failure('PRODUCT_LINK_REQUIRED','Shopee returned an ambiguous or unsupported affiliate target.');
   }
   const redirected=listingIdentity(nextUrl)??(redirectedEmbedded?listingIdentity(redirectedEmbedded):null);
   if (requested && redirected && redirected!==requested) rejectListingIdentity(diagnostic);
   requested ??= redirected;
   requestedVariant=reconcileListingVariation(requestedVariant,reconcileListingVariation(listingVariation(redirect),listingVariation(redirectedEmbedded)));
   const selected=malaysiaLinkedImageTarget(nextUrl,requestedVariant)??malaysiaLinkedImageTarget(redirectedEmbedded,requestedVariant);
   if(selected&&searchContext.linkedTarget&&selected.selectedImageId!==searchContext.linkedTarget.selectedImageId)throw failure('SHOPEE_VARIANT_MISMATCH','Shopee redirected to an inconsistent selected product photo.');
   searchContext.linkedTarget=selected??malaysiaLinkedImageTarget(searchContext.linkedTarget?.listingUrl,requestedVariant);
   affiliateTarget=redirectedAffiliate??affiliateTarget;
   const redirectedTarget=malaysiaSearchTarget(nextUrl)??redirectedAffiliate;
   if(requestedVariant!==undefined)searchContext.target=undefined;
   else if(redirectedTarget)searchContext.target=redirectedTarget;
   mobilePreview=undefined;
   url=nextUrl;
   continue;
  }
  if(!r.ok){await r.body?.cancel();throw failure('SHOPEE_HTTP_'+r.status,'Shopee returned HTTP '+r.status+'. Product details could not be read; no reference images were generated.');}
  if(!isHtml){await r.body?.cancel();throw failure('UNSUPPORTED_PAGE','The Shopee link did not return a readable product page.');}
  try {
   bytes??=await boundedBody(r,1800000);
  } catch (error) {
   if (signal.aborted) throw signal.reason;
   throw error;
  }
  diagnostic.stage='parse';
  const html=new TextDecoder().decode(bytes);
  if (capture && captureEvidence && listingIdentity(url)===evidenceListing) {
   try { await capture(html,bytes,r.status,contentType); }
   catch { console.warn(JSON.stringify({event:'myvi.shopee.one_shot_save_failed'})); }
  }
  let listing;
  try {
   if((searchContext.target||searchContext.linkedTarget)&&!listingIdentity(url)){
    const landing=new URL(url);
    if(affiliateTarget&&affiliateHosts.has(landing.hostname)){
     // A landing page is not product evidence. Only keep its already known target if it reveals no conflicting listing.
     const {graphUrls,canonicalUrls,found}=publicListingMetadata(html);
     const candidates=[...graphUrls,...canonicalUrls,...found.map(record=>record.url)];
     if(candidates.some(value=>{
      const identity=listingIdentity(value,affiliateTarget.listingUrl);
      return identity&&identity!==requested;
     }))rejectListingIdentity(diagnostic);
     diagnostic.pageSignal='affiliate_landing';
     throw failure('PRODUCT_DATA_UNAVAILABLE','Shopee returned a share landing, not a readable product page.');
    }
    const path=landing.pathname;
    const pageSignal=listingPageSignal(html);
    const redirectedToLogin=/^\/(?:verify(?:\/|$)|buyer\/login(?:\/|$))/.test(path);
    if(pageSignal||redirectedToLogin){
     diagnostic.pageSignal=pageSignal??'sign_in_screen';
     throw failure('PRODUCT_DATA_UNAVAILABLE','Shopee did not return a readable product page.');
    }
   }
   listing=parseShopeeListing(html,url,diagnostic,requestedVariant,options);
   const linked=searchContext.linkedTarget;
   if(linked){
    const matching=listing.product.images.find(photo=>new URL(photo).pathname==='/file/'+linked.selectedImageId);
    if(!matching)throw failure(linked.modelId?'SHOPEE_VARIANT_UNVERIFIED':'PRODUCT_IMAGE_UNAVAILABLE','The verified listing record did not contain the photo named in the pasted link.');
    return {...listing,sourceUrl:linked.listingUrl,product:{...listing.product,images:[matching]}};
   }
   return listing;
  } catch(error){
   const malaysiaListing=listingIdentity(url)?.startsWith('shopee.com.my/');
   const missingListing=error.code==='PRODUCT_DATA_UNAVAILABLE'&&(diagnostic.pageSignal==='no_product_metadata'||
    options?.listingOnly&&diagnostic.pageSignal==='unusable_product_name'&&['marketplace_prefix','generic_marketplace_name'].includes(diagnostic.titleRule));
   const unresolvedShort=!requested&&error.code==='PRODUCT_LINK_REQUIRED'&&isShopeeShort(new URL(url));
   if(!useMobilePreview&&(malaysiaListing&&missingListing||unresolvedShort)){
    mobilePreview=url;
    hop--;
    continue;
   }
   throw error;
  } finally {
   if(captureEvidence&&listingIdentity(url)===evidenceListing) recordListingEvidence(html,diagnostic,listing);
  }
 }
 throw failure('TOO_MANY_REDIRECTS','The Shopee link exceeded the redirect limit.');
}
async function readShopeeImage(original,fetcher,signal,diagnostic,byteLimit){
 let url=original.href;
 const visited=new Set();
 for(let hop=0;hop<=2;hop++){
  const host=new URL(url).hostname;
  Object.assign(diagnostic,{imageHost:host,imageRedirectCount:hop,imageStage:'request'});
  delete diagnostic.imageHttpStatus;
  if(visited.has(url))throw failure('PRODUCT_IMAGE_REDIRECT_LOOP','The Shopee image redirect repeated.');
  visited.add(url);
  let response;
  try{response=await fetcher(url,{redirect:'manual',signal,headers:{Accept:'image/png,image/jpeg,image/webp'}});}
  catch{throw failure(signal.aborted?'PRODUCT_IMAGE_TIMEOUT':'PRODUCT_IMAGE_NETWORK','Myvi could not connect to the Shopee image server.');}
  diagnostic.imageHttpStatus=response.status;
  if([301,302,303,307,308].includes(response.status)){
   diagnostic.imageStage='redirect';
   const location=response.headers.get('location');
   await response.body?.cancel();
   if(!location)throw failure('PRODUCT_IMAGE_REDIRECT_UNAVAILABLE','The Shopee image server did not return a redirect location.');
   let target;
   try{target=new URL(shopeeImageUrl(new URL(location,url).href));}
   catch{throw failure('PRODUCT_IMAGE_REDIRECT_REJECTED','The Shopee image server redirected outside its supported image hosts.');}
   if(target.pathname!==original.pathname||target.search!==original.search){
    throw failure('PRODUCT_IMAGE_REDIRECT_REJECTED','The Shopee image redirect did not preserve the original asset.');
   }
   url=target.href;
   continue;
  }
  if(!response.ok){await response.body?.cancel();throw failure('PRODUCT_IMAGE_HTTP_'+response.status,'The original product image could not be downloaded (HTTP '+response.status+').');}
  diagnostic.imageStage='read';
  const bytes=await boundedBody(response,byteLimit);let type;
  if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71)type='png';else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)type='jpg';else if(new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP')type='webp';else throw failure('INVALID_PRODUCT_IMAGE','The listing image URL did not return a PNG, JPEG or WebP product image.');
  return {bytes,type,downloadUrl:original.href};
 }
 throw failure('PRODUCT_IMAGE_REDIRECT_LIMIT','The Shopee image exceeded the redirect limit.');
}

export async function downloadShopeeImage(url,fetcher=fetch,diagnostic={},byteLimit=20*1024*1024){
 const original=new URL(shopeeImageUrl(url));
 const mirror=publicMalaysiaImageHosts.find(host=>host!==original.hostname);
 const canUseMirror=publicMalaysiaImageHosts.includes(original.hostname)&&!original.search&&
  original.pathname.startsWith('/file/')&&primaryImageKey.test(original.pathname.slice('/file/'.length));
 try{return await readShopeeImage(original,fetcher,AbortSignal.timeout(canUseMirror?10000:20000),diagnostic,byteLimit);}
 catch(error){
  if(!canUseMirror||!/^PRODUCT_IMAGE_(?:NETWORK|TIMEOUT|REDIRECT_UNAVAILABLE|HTTP_(?:404|5\d\d))$/.test(error.code))throw error;
  diagnostic.imageInitialFailure=error.code;
  return readShopeeImage(new URL(original.pathname,'https://'+mirror),fetcher,AbortSignal.timeout(10000),diagnostic,byteLimit);
 }
}
const listingFailureMessages = {
 INVALID_SHOPEE_URL: 'Shopee redirected to an unsupported destination.',
 INVALID_REDIRECT: 'The Shopee redirect did not provide a usable destination.',
 REDIRECT_LOOP: 'The Shopee link redirects in a loop.',
 TOO_MANY_REDIRECTS: 'The Shopee link exceeded the redirect limit.',
 UNSUPPORTED_PAGE: 'Shopee did not return a readable HTML product page.',
 EMPTY_RESPONSE: 'The Shopee response contained no body.',
 RESPONSE_TOO_LARGE: 'The Shopee response exceeded the safe read limit.',
 PRODUCT_LINK_REQUIRED: 'The response did not resolve to an identifiable Shopee product page.',
 PRODUCT_DATA_UNAVAILABLE: 'The Shopee page did not expose verifiable product details.',
 PRODUCT_ID_UNVERIFIED: 'Shopee did not provide enough information to verify the product ID for this title.',
 PRODUCT_ID_MISMATCH: 'The Shopee response identified a different site, shop or product.',
 AMBIGUOUS_PRODUCT_DATA: 'The page exposed multiple products without a unique product identity.',
 PRODUCT_IMAGE_UNAVAILABLE: 'Product details were present, but there was no usable original product image.',
 TOO_MANY_VARIANTS: 'The listing exposed too many variants to identify one safely.',
 VARIANT_DATA_INCOMPLETE: 'The listing did not clearly identify its variants.',
 SHOPEE_VARIANT_UNVERIFIED: 'Shopee did not expose the selected variation and its original photo. The main product photo was not substituted.',
 SHOPEE_VARIANT_MISMATCH: 'Shopee identified a different variation. No product photo was selected.',
 SHOPEE_TIMEOUT: 'The Shopee page read timed out.',
 SHOPEE_READ_FAILED: 'The Shopee page could not be read through the available connection.',
};
const networkCodes = new Set([
 'ENOTFOUND','EAI_AGAIN','EAI_NONAME','ECONNRESET','ECONNREFUSED','EPIPE','ETIMEDOUT',
 'ENETUNREACH','EHOSTUNREACH','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT','UND_ERR_SOCKET',
]);
const timeoutCodes = new Set(['ETIMEDOUT','UND_ERR_CONNECT_TIMEOUT','UND_ERR_HEADERS_TIMEOUT','UND_ERR_BODY_TIMEOUT']);
function listingFailure(error, diagnostic) {
 const transportCode = error?.cause?.code ?? error?.code;
 if (networkCodes.has(transportCode)) diagnostic.networkCode = transportCode;
 let reasonCode = 'SHOPEE_READ_FAILED';
 if (['TimeoutError','AbortError'].includes(error?.name) || timeoutCodes.has(transportCode)) reasonCode = 'SHOPEE_TIMEOUT';
 else if (Object.hasOwn(listingFailureMessages,error?.code)) reasonCode=error.code;
 else if (/^SHOPEE_HTTP_[1-5]\d\d$/.test(error?.code) &&
          error.code === 'SHOPEE_HTTP_' + diagnostic.shopeeHttpStatus) reasonCode=error.code;
 const signalMessages = {
  verification_screen: 'The page title indicates a verification screen.',
  sign_in_screen: 'The page title indicates a sign-in screen.',
  access_denied_screen: 'The page title indicates that access was denied.',
 };
 const shopeeStatus = diagnostic.shopeeHttpStatus;
 const httpMessages = {
  SHOPEE_HTTP_401: 'Shopee requires authentication for this request.',
  SHOPEE_HTTP_403: 'Shopee refused this listing request.',
  SHOPEE_HTTP_429: 'Shopee rate-limited this listing request.',
 };
 const detail = signalMessages[diagnostic.pageSignal] ?? listingFailureMessages[reasonCode] ??
  httpMessages[reasonCode] ?? 'Shopee returned an unsuccessful response.';
 const httpDetail = shopeeStatus === undefined ? '' : ` Shopee HTTP ${shopeeStatus}.`;
 const networkDetail = diagnostic.networkCode ? ` Network code: ${diagnostic.networkCode}.` : '';
 return {status:'blocked',reasonCode,message:`${detail}${httpDetail}${networkDetail} (${reasonCode})`,readDiagnostic:diagnostic};
}
export const maxShopeeAlbumPhotos=16;
const albumImageUrl=id=>'https://'+publicMalaysiaImageHosts[0]+'/file/'+id;
const albumSearchMethods=new Set(['shopee-sitemap','shopee-search','shopee-search-cache']);
const snapshotMethods=new Set(['shopee-sitemap']);
const albumLinks=s=>s.albumImages??s.product?.images??[];
const albumEligible=s=>s.status==='extracted'&&!s.requiresVariantChoice&&s.selectedVariant===undefined&&
 [s.inputUrl,s.sourceUrl].filter(Boolean).every(value=>{
  const params=new URL(value).searchParams;
  return !['variation_id','extraParams','image_ids'].some(key=>params.has(key));
 });
const sourceKey=(owner,id)=>owner+'/shopee-source-'+id+'.json';
const searchMatchKey=(owner,shopId,itemId)=>owner+'/shopee-search-match/'+shopId+'/'+itemId+'.json';
const verifiedSearchMaxAgeMs=24*60*60*1000;
const searchableFailures=new Set([
 'PRODUCT_DATA_UNAVAILABLE','PRODUCT_ID_UNVERIFIED','PRODUCT_IMAGE_UNAVAILABLE','SHOPEE_HTTP_401','SHOPEE_HTTP_403',
 'SHOPEE_TIMEOUT','SHOPEE_HTTP_429','SHOPEE_HTTP_502','SHOPEE_HTTP_503','SHOPEE_HTTP_504',
]);
function savedVariant(source){
 const input=source.inputUrl;
 const selection=reconcileListingVariation(listingVariation(input),listingVariation(malaysiaAffiliateListing(input)));
 return reconcileListingVariation(selection,listingVariation(source.sourceUrl));
}
function assertSavedVariant(source){
 const requested=savedVariant(source);
 if(requested!==undefined&&source.selectedVariationId!==requested)
  throw failure('SHOPEE_VARIANT_UNVERIFIED','Read the selected Shopee variation again before using its image.');
}
function isVerifiedDirectRetry(source,input){
 if(source.status!=='extracted'||source.requiresVariantChoice||!source.sourceUrl)return false;
 // An equivalent direct link can reopen an already verified source. Unknown
 // query state or opaque share links need their own verification, not this reuse.
 const incoming=new URL(input);
 if(!/^\/(?:product\/\d+\/\d+|[^/]+-i\.\d+\.\d+)\/?$/.test(incoming.pathname))return false;
 const savedImage=malaysiaLinkedImageTarget(source.sourceUrl,source.selectedVariationId)?.selectedImageId;
 if(savedImage&&(incoming.searchParams.getAll('image_ids').length!==1||incoming.searchParams.get('image_ids')!==savedImage))return false;
 if(savedImage)incoming.searchParams.delete('image_ids');
 try{if(!hasOnlyKnownSelectionParams(incoming.searchParams))return false;}catch{return false;}
 const expected=listingIdentity(source.sourceUrl),actual=listingIdentity(input);
 if(!actual||actual!==expected)return false;
 let selection;try{selection=listingVariation(input);}catch{return false;}
 if(source.selectedVariationId!==undefined)return selection===source.selectedVariationId&&savedVariant(source)===selection;
 // For the base listing, do not equate a URL which might have been carrying
 // a hidden selection with a clean direct link just because its item matches.
 const oldInput=new URL(source.inputUrl);
 return selection===undefined&&savedVariant(source)===undefined&&source.selectedVariant===undefined&&
  (!!savedImage||!oldInput.search&&listingIdentity(oldInput.href)===actual);
}
async function saveShopeeSource(bucket,key,source,etag) {
 const saved=await bucket.put(key,JSON.stringify(source),{
  httpMetadata:{contentType:'application/json'},
  onlyIf:etag?{etagMatches:etag}:{etagDoesNotMatch:'*'},
 });
 if(!saved)throw Error('The Shopee source changed. Read the same source again to resume.');
}
async function showShopeeSource(bucket,owner,source){
 if(source.status!=='extracted')return source;
 const project=await bucket.get(owner+'/'+source.sourceId+'.json');
 const target=!project&&albumEligible(source)&&!source.albumImages&&albumLinks(source).length===1&&albumSearchMethods.has(source.method)?malaysiaSearchTarget(source.sourceUrl):null;
 const catalogLookup=!project&&target&&snapshotMethods.has(source.method)?{...target,query:source.product.name}:undefined;
 const albumReview=!project&&albumEligible(source)&&albumLinks(source).length>1&&source.selectedAlbumIndex===undefined?{tool:'myvi_shopee_album_photo',count:albumLinks(source).length}:null;
 return {...source,...(project?{existingProjectId:source.sourceId}:{}),...(target?{albumLookup:{...target,query:source.product.name}}:{}),...(catalogLookup?{catalogLookup}:{}),...(albumReview?{albumReview}:{}),
  variants:source.variants.map((v,index)=>({index,name:v.name,hasImage:!!v.images.length,...(v.listedPrice?{listedPrice:v.listedPrice}:{})}))};
}

const imageDigest=async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),value=>value.toString(16).padStart(2,'0')).join('');
const imageMimeTypes={jpg:'image/jpeg',png:'image/png',webp:'image/webp'};
const originalImageKey=(owner,sourceId,sha256)=>owner+'/assets/'+sourceId+'/'+sha256;

async function storeShopeeOriginal(bucket,owner,source,{bytes,type,downloadUrl}){
 const sha256=await imageDigest(bytes);
 if(source.productImageSha256&&source.productImageSha256!==sha256){
  throw failure('PRODUCT_IMAGE_CHANGED','Shopee returned different bytes for the verified original photo.');
 }
 await bucket.put(originalImageKey(owner,source.sourceId,sha256),bytes,{httpMetadata:{contentType:imageMimeTypes[type]}});
 return {...source,product:{...source.product,images:[downloadUrl,...source.product.images.slice(1)]},productImageSha256:sha256,productImageFormat:type};
}

export async function shopeeOriginal(env,owner,source){
 const {sourceId,productImageSha256:sha256,productImageFormat:format}=source;
 if(!/^[a-f0-9]{64}$/.test(sha256)||!Object.hasOwn(imageMimeTypes,format))return null;
 const object=await env.BUCKET.get(originalImageKey(owner,sourceId,sha256));
 if(!object)return null;
 return {filename:'Shopee-Product-'+sourceId+'.'+format,mimeType:imageMimeTypes[format],sha256,bytes:new Uint8Array(await object.arrayBuffer())};
}

export async function prepareShopeeOriginal(env,owner,source){
 if(source.status!=='extracted'||source.requiresVariantChoice||!source.product.images.length)return source;
 const key=sourceKey(owner,source.sourceId);
 const entry=await env.BUCKET.get(key);
 if(!entry)return source;
 const current=await entry.json();
 if(current.product?.images[0]!==source.product.images[0]||current.productImageFormat)return source;
 const photo=await downloadShopeeImage(current.product.images[0]);
 const prepared=await storeShopeeOriginal(env.BUCKET,owner,current,photo);
 delete prepared.searchFallback;
 await saveShopeeSource(env.BUCKET,key,prepared,entry.etag);
 return showShopeeSource(env.BUCKET,owner,prepared);
}

export async function deferShopeeOriginal(env,owner,source,reasonCode){
 if(!/^(?:PRODUCT_IMAGE_(?:HTTP_[45]\d\d|NETWORK|TIMEOUT|REDIRECT_UNAVAILABLE)|INVALID_PRODUCT_IMAGE)$/.test(reasonCode))return source;
 const variant=savedVariant(source);
 const target=malaysiaLinkedImageTarget(source.sourceUrl,variant)??(variant===undefined?malaysiaSearchTarget(source.sourceUrl):undefined);
 if(!target||source.itemKey!==target.shopId+':'+target.itemId||source.selectedAlbumIndex!==undefined||variant===undefined&&source.selectedVariant!==undefined)return source;
 const key=sourceKey(owner,source.sourceId),entry=await env.BUCKET.get(key);
 if(!entry||await env.BUCKET.get(owner+'/'+source.sourceId+'.json'))return source;
 const current=await entry.json();
 if(current.status!=='extracted'||current.productImageSha256||current.product?.images[0]!==source.product.images[0])return source;
 const deferred={...current,searchFallback:{...target,query:source.product.name}};
 await saveShopeeSource(env.BUCKET,key,deferred,entry.etag);
 return deferred;
}

async function importVerifiedListing(env,owner,previous,target,title,primaryImageId,method){
 const name=typeof title==='string'?title.trim():'';
 if(name.length>512||!/\p{L}/u.test(name)||/[<>\u0000-\u001f\u007f]/.test(name)||/(?:…|\.{3})$/.test(name)||titleRule(name)){
  throw failure('SHOPEE_SEARCH_TITLE_INCOMPLETE','Shopee search did not provide a complete product name.');
 }
 if(!primaryImageKey.test(primaryImageId)){
  throw failure('SHOPEE_SEARCH_IMAGE_UNAVAILABLE','Shopee search did not provide an original primary image identifier.');
 }
 // Both verified sources supply a Shopee primary image key.
 const image='https://'+publicMalaysiaImageHosts[0]+'/file/'+primaryImageId;
 const diagnostic={};
 let photo;
 try{photo=await downloadShopeeImage(image,fetch,diagnostic);}
 catch(error){
  console.warn(JSON.stringify({event:'myvi.shopee.image_import_failed',reasonCode:error.code??'PRODUCT_IMAGE_READ_FAILED',...diagnostic}));
  throw error;
 }
 const source=await storeShopeeOriginal(env.BUCKET,owner,{
  sourceId:previous.sourceId,inputUrl:previous.inputUrl,entryMode:previous.entryMode,readAt:new Date().toISOString(),
  ...(previous.batch?{batch:previous.batch}:{}),
  sourceUrl:target.listingUrl,itemKey:target.shopId+':'+target.itemId,status:'extracted',method,
  product:{name,description:'',images:[image],brand:'',specifications:[]},
  variants:[],requiresVariantChoice:false,...(target.modelId?{selectedVariationId:target.modelId}:{}),
 },photo);
 console.info(JSON.stringify({event:'myvi.shopee.image_imported',method,bytes:photo.bytes.byteLength,...diagnostic}));
 return source;
}
async function rememberSearchMatch(bucket,owner,source){
 if(source.method!=='shopee-search'||!source.productImageSha256)return;
 const target=malaysiaSearchTarget(source.sourceUrl);
 if(!target||source.itemKey!==target.shopId+':'+target.itemId)return;
 try{
  const key=searchMatchKey(owner,target.shopId,target.itemId);
  const previous=await bucket.get(key);
  if(previous&&Date.parse((await previous.json()).readAt)>=Date.parse(source.readAt))return;
  await bucket.put(key,JSON.stringify({sourceId:source.sourceId,readAt:source.readAt}),{
   httpMetadata:{contentType:'application/json'},
   onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'},
  });
 }catch{
  console.warn(JSON.stringify({event:'myvi.shopee.search_match_cache_write_failed'}));
 }
}
function cleanSearchProofLink(input,target){
 const explicit=malaysiaAffiliateListing(input)??input;
 const given=malaysiaSearchTarget(explicit);
 return given&&given.shopId===target.shopId&&given.itemId===target.itemId&&!new URL(explicit).search;
}
async function trySearchProof(env,owner,source,target,recheckOriginal=false){
 try{return await reuseSearchMatch(env,owner,source,target,recheckOriginal);}
 catch{
  console.warn(JSON.stringify({event:'myvi.shopee.search_match_cache_read_failed'}));
  return source;
 }
}
async function reuseSearchMatch(env,owner,blocked,target,recheckOriginal){
 const cached=await env.BUCKET.get(searchMatchKey(owner,target.shopId,target.itemId));
 if(!cached)return blocked;
 const {sourceId}=await cached.json();
 if(typeof sourceId!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(sourceId))return blocked;
 const saved=await env.BUCKET.get(sourceKey(owner,sourceId));
 if(!saved)return blocked;
 const proof=await saved.json();
 const sameListing=listingIdentity(proof.sourceUrl)===listingIdentity(target.listingUrl);
 if(!sameListing||proof.status!=='extracted'||proof.method!=='shopee-search'||proof.itemKey!==target.shopId+':'+target.itemId||!proof.product?.name||proof.selectedVariant!==undefined||proof.selectedVariationId!==undefined)return blocked;
 const hinted={...blocked,searchFallback:{...target,query:proof.product.name}};
 const age=Date.now()-Date.parse(proof.readAt);
 if(target.selectedImageId||!Number.isFinite(age)||age<0||age>=catalogMaxAgeMs)return hinted;
 const needsRevalidation=age>=verifiedSearchMaxAgeMs;
 if(needsRevalidation&&!recheckOriginal)return hinted;
 let photo;
 if(needsRevalidation){
  if(!/^[a-f0-9]{64}$/.test(proof.productImageSha256??'')||!proof.product.images?.[0])return hinted;
  try{photo=await downloadShopeeImage(proof.product.images[0]);}
  catch{return hinted;}
  if(await imageDigest(photo.bytes)!==proof.productImageSha256)return hinted;
 }else{
  const original=await shopeeOriginal(env,owner,proof);
  if(!original)return hinted;
  photo={bytes:original.bytes,type:proof.productImageFormat,downloadUrl:proof.product.images[0]};
 }
 return storeShopeeOriginal(env.BUCKET,owner,{
  ...proof,sourceId:blocked.sourceId,inputUrl:blocked.inputUrl,readAt:blocked.readAt,
  batch:blocked.batch,
  sourceUrl:target.listingUrl,method:'shopee-search-cache',verifiedAt:proof.readAt,
  ...(needsRevalidation?{photoRevalidatedAt:new Date().toISOString(),albumImages:undefined}:{}),
 },photo);
}
export async function acceptShopeeSearch(env,owner,{sourceId,market,candidates}){
 const key=sourceKey(owner,sourceId);
 const saved=await env.BUCKET.get(key);
 if(!saved)throw Error('Shopee source not found for this account.');
 const previous=await saved.json();
 const alreadyInAnalysis=previous.status==='extracted'&&!!(await env.BUCKET.get(owner+'/'+sourceId+'.json'));
 const photoRecovery=previous.status==='extracted'&&!previous.productImageSha256&&!alreadyInAnalysis&&!!previous.searchFallback;
 const canEnrich=previous.status==='extracted'&&!photoRecovery&&albumEligible(previous)&&!alreadyInAnalysis&&previous.selectedAlbumIndex===undefined&&albumSearchMethods.has(previous.method);
 const refreshing=canEnrich&&snapshotMethods.has(previous.method);
 const enriching=canEnrich&&candidates.some(c=>c.galleryImageIds?.length);
 if(previous.status==='extracted'&&!enriching&&!refreshing&&!photoRecovery){
  assertSavedVariant(previous);
  const prepared=await prepareShopeeOriginal(env,owner,await showShopeeSource(env.BUCKET,owner,previous));
  await rememberSearchMatch(env.BUCKET,owner,prepared);
  return prepared;
 }
 const updating=enriching||refreshing;
 const target=updating?malaysiaSearchTarget(previous.sourceUrl):previous.searchFallback;
 if(savedVariant(previous)!==undefined&&!target?.modelId)
  throw failure('SHOPEE_VARIANT_UNVERIFIED','A product-only search cannot verify the selected variation.');
 if(!target||target.market!==market||updating&&previous.itemKey!==target.shopId+':'+target.itemId)throw failure('SHOPEE_SEARCH_NOT_AVAILABLE','This source has no matching Shopee Malaysia search request.');
 const matches=candidates.filter(item=>item.shopId===target.shopId&&item.itemId===target.itemId);
 if(matches.length!==1)throw failure('SHOPEE_SEARCH_NO_UNIQUE_MATCH','Shopee search did not return one exact product for both IDs.');
 const {title,primaryImageId,galleryImageIds=[],displayModelId}=matches[0];
 if(galleryImageIds.length>maxShopeeAlbumPhotos||[primaryImageId,...galleryImageIds].some(id=>!primaryImageKey.test(id)))throw failure('SHOPEE_SEARCH_IMAGE_UNAVAILABLE','Shopee search did not provide valid original photo identifiers.');
 if(target.selectedImageId){
  // Verify that the exact listing contains the linked photo and matches an
  // explicit model when the link supplies one.
  if(target.modelId&&displayModelId!==target.modelId||![primaryImageId,...galleryImageIds].includes(target.selectedImageId)){
   throw failure(target.modelId?'SHOPEE_VARIANT_UNVERIFIED':'SHOPEE_SEARCH_IMAGE_UNAVAILABLE','Shopee search did not verify the photo selected in the listing link.');
  }
  const source=await importVerifiedListing(env,owner,previous,target,title,target.selectedImageId,'shopee-verified-linked-photo');
  if(photoRecovery&&await env.BUCKET.get(owner+'/'+sourceId+'.json'))return showShopeeSource(env.BUCKET,owner,previous);
  await saveShopeeSource(env.BUCKET,key,source,saved.etag);
  return showShopeeSource(env.BUCKET,owner,source);
 }
 const samePhoto=previous.product?.images?.[0]&&new URL(previous.product.images[0]).pathname==='/file/'+primaryImageId;
 const sameSnapshot=updating&&title.trim()===previous.product.name&&samePhoto;
 if(enriching&&!refreshing&&!sameSnapshot)throw failure('SHOPEE_ALBUM_SOURCE_CHANGED','Shopee search no longer matches the saved title and primary photo.');
 let source=sameSnapshot?{...previous,method:'shopee-search',readAt:new Date().toISOString()}
  :await importVerifiedListing(env,owner,previous,target,title,primaryImageId,'shopee-search');
 if(galleryImageIds.length&&albumEligible(source))source={...source,albumImages:[...new Set([...galleryImageIds,primaryImageId])].slice(0,maxShopeeAlbumPhotos).map(albumImageUrl)};
 if((updating||photoRecovery)&&await env.BUCKET.get(owner+'/'+sourceId+'.json'))return showShopeeSource(env.BUCKET,owner,previous);
 await saveShopeeSource(env.BUCKET,key,source,saved.etag);
 await rememberSearchMatch(env.BUCKET,owner,source);
 return showShopeeSource(env.BUCKET,owner,source);
}

export async function shopeeAlbumStarter(source){
 if(!source.albumReview||!albumEligible(source))return [];
 const first=albumLinks(source).slice(0,3);
 return (await Promise.all(first.map(async (url,imageIndex)=>{
  try{
   const photo=await downloadShopeeImage(url,fetch,{},512*1024);
   return {imageIndex,sha256:await imageDigest(photo.bytes),mimeType:imageMimeTypes[photo.type],bytes:photo.bytes};
  }catch{return null;}
 }))).filter(Boolean);
}
export async function shopeeAlbumPhoto(env,owner,{sourceId,imageIndex,selectSha256}){
 const key=sourceKey(owner,sourceId),entry=await env.BUCKET.get(key);
 if(!entry)throw Error('Shopee source not found for this account.');
 const source=await entry.json(),album=albumLinks(source);
 if(!albumEligible(source)||album.length<2)throw Error('This Shopee source has no eligible product album.');
 if(!Number.isInteger(imageIndex)||imageIndex<0||imageIndex>=album.length)throw Error('This photo index is not in the verified Shopee album.');
 const projectKey=owner+'/'+sourceId+'.json';
 if(selectSha256&&(source.selectedAlbumIndex!==undefined||await env.BUCKET.get(projectKey)))throw Error('The approved Product original is already fixed for this source.');
 const photo=await downloadShopeeImage(album[imageIndex]),sha256=await imageDigest(photo.bytes);
 if(!selectSha256)return {imageIndex,sha256,mimeType:imageMimeTypes[photo.type],bytes:photo.bytes};
 if(sha256!==selectSha256)throw Error('The Shopee photo changed after inspection. Inspect it again before selecting.');
 if(await env.BUCKET.get(projectKey))throw Error('The Product original already belongs to an analysis project.');
 const selected={...source,albumImages:album,selectedAlbumIndex:imageIndex};
 delete selected.productImageSha256;
 delete selected.productImageFormat;
 selected.product={...source.product,images:[album[imageIndex],...source.product.images.filter(url=>url!==album[imageIndex])].slice(0,maxShopeeAlbumPhotos)};
 const saved=await storeShopeeOriginal(env.BUCKET,owner,selected,photo);
 await saveShopeeSource(env.BUCKET,key,saved,entry.etag);
 return {source:await showShopeeSource(env.BUCKET,owner,saved)};
}

export async function readShopeeSource(env,owner,args,capture,{batch}={}){
 const url=shopeeUrl(args.shopeeUrl);
 const sourceId=args.sourceId||crypto.randomUUID(),key=sourceKey(owner,sourceId);
 const entry=args.sourceId?await env.BUCKET.get(key):null;
 if(args.sourceId&&!entry&&!batch)throw Error('Shopee source not found for this account.');
 const previous=entry?await entry.json():null;
 if(batch&&previous?.batch&&(previous.batch.batchId!==batch.batchId||previous.batch.position!==batch.position))throw Error('This source belongs to a different Shopee batch position.');
 if(previous&&shopeeUrl(previous.inputUrl)!==url&&!isVerifiedDirectRetry(previous,url))throw Error('This source belongs to a different Shopee link. Start a separate source for another product.');
 if(previous?.status==='extracted')assertSavedVariant(previous);
 let changed=!!(batch&&previous&&!previous.batch);
 let source=changed?{...previous,batch}:previous;
 if(!source||source.status==='blocked'){
  changed=true;
  source={sourceId,inputUrl:url,entryMode:'shopee-link',readAt:new Date().toISOString(),...((batch??previous?.batch)?{batch:batch??previous.batch}:{})};
  const diagnostic={},searchContext={};
  try {
   const listing=await fetchShopeeListing(url,fetch,diagnostic,capture,searchContext,{listingOnly:args.listingOnly&&args.variantIndex===undefined});
   if(args.listingOnly&&args.variantIndex===undefined&&listing.requiresVariantChoice&&!listing.product.images.length){
    throw failure('PRODUCT_IMAGE_UNAVAILABLE','The listing does not provide a main product image.');
   }
   Object.assign(source,listing,{status:'extracted'});
   if(source.variants.length===1&&!(args.listingOnly&&source.product.images.length)){source.selectedVariant=0;source.product=source.variants[0];}
   if (diagnostic.identityCheck==='same_product') {
    console.info(JSON.stringify({event:'myvi.shopee.title_verified',...diagnostic}));
   } else if (diagnostic.responseEvidence) {
    console.info(JSON.stringify({event:'myvi.shopee.response_evidence',...diagnostic}));
   }
  } catch (error) {
   Object.assign(source,listingFailure(error,diagnostic));
   console.warn(JSON.stringify({event:'myvi.shopee.listing_failed',reasonCode:source.reasonCode,...diagnostic}));
   const target=searchContext.linkedTarget??searchContext.target;
   if(target&&(searchableFailures.has(source.reasonCode)||target.modelId&&source.reasonCode==='SHOPEE_VARIANT_UNVERIFIED')){
    source.searchFallback=target;
    if(args.listingOnly){
     const canReuse=source.reasonCode!=='PRODUCT_IMAGE_UNAVAILABLE'&&args.variantIndex===undefined;
     const knownBase=cleanSearchProofLink(url,target);
     // An explicitly linked photo can borrow a title for numeric lookup.
     // Only a bare link can reuse a previous product cover.
     const numericPhotoLink=target.selectedImageId&&target.query===target.shopId+' '+target.itemId;
     if(numericPhotoLink||canReuse&&knownBase)source=await trySearchProof(env,owner,source,target);
     if(source.status==='blocked'){
      try{
       const match=await readCatalogProduct(env.BUCKET,target,{allowExpiredTitle:true});
       // An indexed title can guide same-ID search when its original is
       // expired or unreadable. Prefer an owner’s last exact search title.
       if(match?.title&&source.searchFallback.query===target.query)source.searchFallback={...target,query:match.title};
       if(match?.imageId&&!target.selectedImageId)source=await importVerifiedListing(env,owner,source,target,match.title,match.imageId,'shopee-sitemap');
      }catch(catalogError){
       console.warn(JSON.stringify({event:'myvi.shopee.catalog_read_failed',reasonCode:catalogError.code??'CATALOG_DATA_UNAVAILABLE'}));
      }
     }
     // Recheck a recent saved original after trying the current listing and catalogue.
     // Clean short links may use their verified destination, but unknown selection parameters cannot.
     const input=new URL(url);
     const cleanRedirect=!target.selectedImageId&&!input.search&&!listingIdentity(url);
     if(source.status==='blocked'&&canReuse&&(knownBase||cleanRedirect)){
      source=await trySearchProof(env,owner,source,target,true);
     }
    }
   }
  }
 }
 if(args.listingOnly&&args.variantIndex===undefined&&source.requiresVariantChoice&&source.product.images.length){
  source.requiresVariantChoice=false;
  changed=true;
 }
 if(args.variantIndex!==undefined&&source.status==='extracted'){
  if(!source.variants[args.variantIndex])throw Error('Choose an actual variant index from this listing.');
  if(!source.variants[args.variantIndex].images.length)throw Error('This listed variant has no usable original product image. Reference generation has not started.');
  const p=await env.BUCKET.get(owner+'/'+source.sourceId+'.json');if(p&&source.selectedVariant!==args.variantIndex)throw Error('This product already entered analysis. Start a new source for a different variant.');
  const selected=source.variants[args.variantIndex];
  if(source.product.images[0]!==selected.images[0]){
   delete source.productImageSha256;
   delete source.productImageFormat;
  }
  source.selectedVariant=args.variantIndex;source.product=selected;source.requiresVariantChoice=false;
  changed=true;
 }
 if(changed)await saveShopeeSource(env.BUCKET,key,source,entry?.etag);
 return showShopeeSource(env.BUCKET,owner,source);
}
export async function validatedShopeeSource(env,owner,id){
 const f=await env.BUCKET.get(sourceKey(owner,id));if(!f)throw Error('Shopee source not found for this account.');const source=await f.json();
 if(source.status!=='extracted')throw Error('Read the actual Shopee product successfully before creating references or analysis.');
 assertSavedVariant(source);
 if(source.searchFallback&&!source.productImageSha256)throw Error('Verify and download this listing’s original photo before creating references or analysis.');
 if(source.requiresVariantChoice)throw Error('Select the product variant before generating references.');
 if(!source.product.images.length)throw Error('An original product image is required before creating references.');
 return source;
}
