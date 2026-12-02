import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, open, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { crc32, createDeflateRaw } from 'node:zlib';
import { attachmentHref, verifyDelivery } from './verify-delivery.mjs';
import { launchStoryboardBrowser } from './png-browser.mjs';
import { mountProductionReview, storyboardDialogue } from './batch-storyboard-review.mjs';
import { storyboardGif } from './batch-storyboard-gif.mjs';

const zipLimit = 0xffffffff;
const json = async file => JSON.parse(await readFile(file, 'utf8'));

async function zipFile(target, entries) {
 // Another attempt may have ended before removing its partial file.
 const scratch = path.join(path.dirname(target), '.batch-' + randomBytes(8).toString('hex') + '.partial');
 const output = await open(scratch, 'wx');
 const directory = [];
 let offset = 0;
 async function write(bytes) {
  if (offset + bytes.length >= zipLimit) throw Error('The archive exceeds the ZIP size limit.');
  let written = 0;
  while (written < bytes.length) {
   const result = await output.write(bytes, written, bytes.length - written, offset + written);
   written += result.bytesWritten;
  }
  offset += bytes.length;
 }
 let finished = false;
 try {
  if (entries.length >= 65535) throw Error('Too many files for one archive.');
  const names = new Set();
  for (const { name, file, compress = false } of entries) {
   if (names.has(name.toLowerCase())) throw Error('Duplicate archive entry: ' + name);
   names.add(name.toLowerCase());
   const nameBytes = Buffer.from(name);
   const size = (await stat(file)).size;
   if (!size || size >= zipLimit) throw Error('Invalid archive file: ' + name);
   const start = offset;
   const method = compress ? 8 : 0;
   const header = Buffer.alloc(30);
   header.writeUInt32LE(0x04034b50);
   header.writeUInt16LE(20, 4);
   header.writeUInt16LE(0x0808, 6); // UTF-8 names and a data descriptor.
   header.writeUInt16LE(method, 8);
   header.writeUInt16LE(33, 12); // ZIP epoch date, 1980-01-01.
   header.writeUInt16LE(nameBytes.length, 26);
   await write(header);
   await write(nameBytes);
   let checksum = 0, actualSize = 0;
   async function* checkedChunks() {
    for await (const chunk of createReadStream(file)) {
     actualSize += chunk.length;
     checksum = crc32(chunk, checksum);
     yield chunk;
    }
   }
   const dataStart = offset;
   const chunks = compress ? Readable.from(checkedChunks()).compose(createDeflateRaw({ level: 3 })) : checkedChunks();
   for await (const chunk of chunks) await write(chunk);
   if (actualSize !== size) throw Error('A delivery file changed while reading: ' + name);
   const storedSize = offset - dataStart;
   const descriptor = Buffer.alloc(16);
   descriptor.writeUInt32LE(0x08074b50);
   descriptor.writeUInt32LE(checksum, 4);
   descriptor.writeUInt32LE(storedSize, 8);
   descriptor.writeUInt32LE(size, 12);
   await write(descriptor);
   const central = Buffer.alloc(46);
   central.writeUInt32LE(0x02014b50);
   central.writeUInt16LE(20, 4);
   central.writeUInt16LE(20, 6);
   central.writeUInt16LE(0x0808, 8);
   central.writeUInt16LE(method, 10);
   central.writeUInt16LE(33, 14);
   central.writeUInt32LE(checksum, 16);
   central.writeUInt32LE(storedSize, 20);
   central.writeUInt32LE(size, 24);
   central.writeUInt16LE(nameBytes.length, 28);
   central.writeUInt32LE(start, 42);
   directory.push(central, nameBytes);
  }
  const directoryStart = offset;
  for (const record of directory) await write(record);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(offset - directoryStart, 12);
  end.writeUInt32LE(directoryStart, 16);
  await write(end);
  finished = true;
 } finally {
  await output.close();
  if (!finished) await rm(scratch, { force: true });
 }
 try { await rename(scratch, target); }
 catch (error) {
  await rm(scratch, { force: true });
  throw error;
 }
}

export async function packageShopeeBatch(batchPath, deliveriesPath, outputDirectory, options = {}) {
 const batch = await json(batchPath);
 const deliveries = await json(deliveriesPath);
 return packageVerifiedProducts(batch, deliveries, outputDirectory, options);
}

async function packageBatchWorkspace(workspace, outputDirectory, options) {
 const batch = await json(path.join(workspace, 'saved-batch.json'));
 const deliveries = [];
 const missing = [];
 for (const [index, product] of (batch.products ?? []).entries()) {
  if (product.status !== 'storyboard_saved') continue;
  const position = index + 1;
  const manifest = path.join(workspace, 'products', String(position), 'delivery', 'delivery.json');
  try {
   if ((await stat(manifest)).isFile()) deliveries.push({ position, manifest });
   else missing.push(position);
  } catch (error) {
   if (error.code !== 'ENOENT') throw error;
   missing.push(position);
  }
 }
 if (missing.length) throw Error('Recover saved delivery files for Shopee positions ' + missing.join(', ') + ' before packaging.');
 return packageVerifiedProducts(batch, deliveries, outputDirectory, options);
}

// Compose from the saved CUT photos only. Each Clip occupies one row.
export async function renderStoryboardPreview(page, sources) {
 if(![4,8].includes(sources.length))throw Error('A preview needs four verified CUTs per Clip.');
 return page.evaluate(async data=>{
  const width=216,height=384,gap=2,columns=4;
  const canvas=document.createElement('canvas');
  canvas.width=columns*width+(columns-1)*gap;
  canvas.height=data.length/columns*height+(data.length/columns-1)*gap;
  const ctx=canvas.getContext('2d',{alpha:false});
  ctx.fillStyle='#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  for(const [index,url] of data.entries()){
   const image=new Image();
   image.src=url;
   await image.decode();
   const scale=Math.max(width/image.naturalWidth,height/image.naturalHeight);
   const cropWidth=width/scale,cropHeight=height/scale;
   const left=index%columns*(width+gap),top=Math.floor(index/columns)*(height+gap);
   ctx.drawImage(image,(image.naturalWidth-cropWidth)/2,(image.naturalHeight-cropHeight)/2,
    cropWidth,cropHeight,left,top,width,height);
  }
  return canvas.toDataURL('image/png');
 },sources);
}

async function boardThumbnails(boards, previewDirectory, batchPng) {
 let browser;
 try { browser=await launchStoryboardBrowser(); }
 catch(error) { if(previewDirectory)throw error; return []; }
 try {
  const page=await browser.newPage();
  const thumbnails=[];
   async function displayImage(data,maxWidth,maxHeight,format='image/png'){
   return page.evaluate(async ({data,maxWidth,maxHeight,format})=>{
    const image=new Image();
    image.src=data;
    await image.decode();
    const scale=Math.min(maxWidth/image.naturalWidth,maxHeight/image.naturalHeight,1);
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(image.naturalWidth*scale));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*scale));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    return canvas.toDataURL(format,0.9);
   },{data,maxWidth,maxHeight,format});
  }
  async function thumbnail(file,maxWidth,maxHeight){
   return displayImage('data:image/png;base64,'+(await readFile(file)).toString('base64'),maxWidth,maxHeight);
  }
  async function compactBoardImages(html){
   // Scope conversion to the canonical initial markup. The editor and its
   // project, asset manifest, and prompt literals are copied unchanged.
   const end=html.indexOf('</main><script>');
   if(end<0)throw Error('The editable storyboard markup is missing.');
   const markup=html.slice(0,end);
   const sources=[...markup.matchAll(/\bsrc="(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)"/g)];
   const previews=new Map();
   for(const [,source] of sources){
    if(previews.has(source))continue;
    const preview=await displayImage(source,576,1024,'image/webp');
    previews.set(source,preview.length<source.length?preview:source);
   }
   return markup.replace(/\bsrc="(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)"/g,
    (attribute,source)=>'src="'+previews.get(source)+'"')+html.slice(end);
  }
  for(const board of boards){
   if(previewDirectory){
    const sources=await Promise.all(board.frames.map(async frame=>'data:image/png;base64,'+(await readFile(frame.path)).toString('base64')));
    const sheet=await renderStoryboardPreview(page,sources);
    board.chatPreview=path.join(previewDirectory,board.model.code+'-Storyboard-Preview.png');
    await writeFile(board.chatPreview,Buffer.from(sheet.split(',')[1],'base64'));
    board.sheet=await displayImage(sheet,870,770,'image/webp');
    board.gifFrame=Buffer.from(await page.evaluate(async ({source,twoRows})=>{
     const image=new Image();
     image.src=source;
     await image.decode();
     const canvas=document.createElement('canvas');
     canvas.width=480;
     canvas.height=twoRows?425:212;
     const ctx=canvas.getContext('2d',{alpha:false});
     ctx.fillStyle='#fff';
     ctx.fillRect(0,0,canvas.width,canvas.height);
     const height=Math.round(canvas.width*image.naturalHeight/image.naturalWidth);
     ctx.drawImage(image,0,Math.floor((canvas.height-height)/2),canvas.width,height);
     const rgba=ctx.getImageData(0,0,canvas.width,canvas.height).data;
     let indexed='';
     for(let offset=0;offset<rgba.length;offset+=4){
      indexed+=String.fromCharCode((rgba[offset]&224)|((rgba[offset+1]&224)>>3)|(rgba[offset+2]>>6));
     }
     return btoa(indexed);
    },{source:board.sheet,twoRows:boards.some(item=>item.frames.length===8)}),'base64');
    board.compactHtml=await compactBoardImages(await readFile(board.path,'utf8'));
    for(const asset of board.previews)asset.preview=await thumbnail(asset.file,280,200);
   }
   thumbnails.push(await thumbnail(board.chatPreview??board.png,120,96));
  }
  if(batchPng){
   const png=await page.evaluate(async entries=>{
    const width=435,height=385,gap=14,margin=18,caption=30,columns=entries.length===1?1:2;
    const canvas=document.createElement('canvas');
    canvas.width=margin*2+columns*width+(columns-1)*gap;
    canvas.height=margin*2+Math.ceil(entries.length/columns)*(height+caption+gap)-gap;
    const ctx=canvas.getContext('2d',{alpha:false});
    ctx.fillStyle='#f3f4f0';
    ctx.fillRect(0,0,canvas.width,canvas.height);
    for(const [index,entry] of entries.entries()){
     const x=margin+index%columns*(width+gap),y=margin+Math.floor(index/columns)*(height+caption+gap);
     const image=new Image();
     image.src=entry.sheet;
     await image.decode();
     ctx.fillStyle='#253e34';
     ctx.font='600 16px system-ui';
     ctx.fillText(entry.label,x,y+20,width);
     ctx.drawImage(image,x,y+caption,width,Math.round(image.naturalHeight*width/image.naturalWidth));
    }
    return canvas.toDataURL('image/png').split(',')[1];
   },boards.map(board=>({sheet:board.sheet,label:board.model.code+' · '+board.productName})));
   await writeFile(batchPng,Buffer.from(png,'base64'));
  }
  return thumbnails;
 } finally { await browser.close(); }
}

const pngSignature=Buffer.from([137,80,78,71,13,10,26,10]);
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const safeJson=value=>JSON.stringify(value).replaceAll('<','\\u003c');
const mediaUrl=name=>name.split('/').map(encodeURIComponent).join('/');

async function cleanProductForDelivery(manifestPath,manifest) {
 const sidecar=path.join(path.dirname(manifestPath),'batch-production.json');
 let source;
 try { source=await json(sidecar); }
 catch(error){if(error.code==='ENOENT')return null;throw error;}
 const product=manifest.references.find(file=>file.role==='product');
 if(source.projectId!==manifest.projectId||source.revision!==manifest.revision||
    !['clean-original','redrawn'].includes(source.method)||
    source.originalSha256!==sha256(await readFile(product.path)))throw Error('CLEAN PNG does not match the saved Product reference and project revision.');
 const file=source.method==='clean-original'?product.path:path.join(path.dirname(manifestPath),'clean-product.png');
 const bytes=await readFile(file);
 if(!bytes.subarray(0,8).equals(pngSignature)||bytes.length<24||sha256(bytes)!==source.cleanSha256)throw Error('CLEAN PNG is missing or differs from its verification record.');
 return {file,method:source.method};
}

function summarizeSettings(boards,mode) {
 const plans=boards.map(({model:{project}})=>project.settings);
 const first=plans[0];
 const format=boards[0].model.project.output.videoPrompt.match(/^Format: ([^,]+),/m)?.[1];
 if(mode==='individual'||plans.some(p=>['resolution','duration','quantity','sceneStyle'].some(k=>p[k]!==first[k]))){
  return 'Individual video settings · See each product’s storyboard';
 }
 const scene={'myvi':'Myvi','kampung-a':'Kampung A','kampung-b':'Kampung B'}[first.sceneStyle??'myvi'];
 return [format,scene,'9:16',first.resolution,first.duration+' seconds per Clip',
  first.quantity+' Clip'+(first.quantity===1?'':'s')+' per product','4 CUTs per Clip'].filter(Boolean).join(' · ');
}

function productionControls(batchId, boards, gallery, relative, escape) {
 const assets=boards.map(({position,previews})=>'<section class="production-assets" data-reference-position="'+position+'" hidden aria-label="Production references">'+
  previews.map(({label,preview,entry})=>'<figure>'+(relative?'<a href="'+mediaUrl(entry)+'" target="_blank" rel="noopener">':'')+
   '<img alt="'+escape(label)+'" src="'+(relative?mediaUrl(entry):preview)+'" loading="lazy">'+(relative?'</a>':'')+
   '<figcaption>'+escape(label)+'</figcaption></figure>').join('')+'</section>').join('');
 const overviews=boards.map(({position,frames,sheet,model})=>'<section class="shot-overview" data-overview-position="'+position+'" hidden>'+
  '<h2>'+escape(model.code+' · '+model.project.analysis.productName)+'</h2>'+
  '<div class="shot-sheet" style="--rows:'+frames.length/4+'"><img class="shot-sheet-photo" loading="lazy" src="'+sheet+'" alt="Storyboard overview">'+
  '<div class="shot-hotspots">'+frames.map(({clip,cut})=>'<button type="button" data-review-clip="'+clip+'" data-review-cut="'+cut+
   '" aria-label="Open Clip '+clip+' CUT '+cut+'"><span>'+cut+'</span></button>').join('')+
  '</div></div></section>').join('');
 const outputs=[['image','Image Prompt'],['video','Video Prompt'],['story','Storyboard & Dialogue']].map(([kind,label])=>
  '<details class="review-output"><summary>'+label+'</summary><div class="review-buttons">'+
  '<button type="button" data-copy-output="'+kind+'">Copy selected product</button>'+
  '<button type="button" id="review-'+kind+'">'+(kind==='story'?'Download all storyboards and dialogue':'Export '+label+'s')+'</button>'+
  '</div><pre tabindex="0"><code data-output="'+kind+'"></code></pre></details>').join('');
 return '<div id="production-review" data-batch="'+escape(batchId)+'"><div class="batch-selectors"><label>Find by Ref Code or product name<input type="search" id="product-filter"></label>'+
  '<span id="review-match" role="status"></span></div>'+
  '<div class="overview-gallery"><div>'+overviews+'</div><nav class="batch-gallery" aria-label="Storyboard gallery">'+gallery+'</nav></div>'+
  '<section aria-label="Copy or download production text">'+outputs+'</section>'+assets+
  '<details class="review-tools"><summary>Edit CUT or export annotations</summary><p id="review-scope"></p>'+
  '<div class="batch-selectors"><label>CUT<select id="review-cut"><option>1</option><option>2</option><option>3</option><option>4</option></select></label></div>'+
  '<label>Action<textarea id="review-action" rows="2" maxlength="2000"></textarea></label><label>Dialogue<textarea id="review-dialogue" rows="2" maxlength="2000"></textarea></label>'+
  '<div class="review-buttons"><button type="button" id="review-save">Apply CUT edits</button>'+
  '<button type="button" id="review-annotate">Add annotation</button><button type="button" id="review-retouch">Go to CUT image editor</button>'+
  '<button type="button" id="review-export-shot">Download selected storyboard preview PNG</button>'+
  '<button type="button" id="review-export-notes">Export annotations JSON</button><label>Import annotations JSON<input type="file" id="review-import-notes" accept="application/json,.json"></label></div>'+
  '<p id="review-status" role="status"></p></details></div>';
}

// Keep each product's existing editor isolated while sharing a single offline HTML.
async function writeBatchStoryboard(target, products, boards, production) {
 const escape = value => String(value).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const thumbnails=production?.thumbnails??await boardThumbnails(boards);
 const label=row=>(production?row.refCode:row.position)+' · '+row.productName;
 const available=products.filter(row=>row.status==='packaged');
 const options = available.map(row =>
  '<option value="'+row.position+'" data-clips="'+row.cutCount/4+'" data-key="'+escape(row.projectId+':'+row.revision)+'">'+escape(label(row))+'</option>').join('');
 const gallery = available.map((row,index)=>
  '<button type="button" data-board="'+row.position+'" title="'+escape(label(row))+'">'+(thumbnails[index]?'<img alt="" src="'+thumbnails[index]+'">':'')+
  '<span>'+escape(label(row))+'</span></button>').join('');
 const unavailable = products.filter(row => row.status === 'deferred').map(row =>
  '<li>Product '+row.position+' · '+escape(row.reason ?? 'Unavailable')+'</li>').join('');
 const file = await open(target, 'w');
 try {
  await file.writeFile('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">'+
   '<title>AI Scene Studio | Batch Storyboard</title><style>'+
   'body{margin:0;background:#f7f6f2;color:#202720;font:16px system-ui,sans-serif}header{padding:20px max(16px,calc((100vw - 1120px)/2));display:grid;gap:8px;background:white;border-bottom:1px solid #d9ddd5}'+
   'h1{font-size:22px;margin:0}.batch-selectors{display:flex;align-items:end;gap:12px}.batch-selectors label{display:grid;gap:5px;font-size:14px}.batch-selectors label:first-child{flex:1;min-width:0;max-width:680px}select{width:100%;padding:8px;font:inherit}'+
   '.batch-gallery{display:flex;gap:8px;overflow:auto;padding:6px 2px}.batch-gallery button{display:grid;grid-template-rows:96px auto;width:136px;flex:0 0 136px;padding:6px;background:#fff;border:1px solid #cdd8d0;border-radius:8px;text-align:left;color:inherit;cursor:pointer}.batch-gallery img{height:96px;max-width:120px;object-fit:contain;margin:auto}.batch-gallery span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.batch-gallery button[aria-current=true]{outline:2px solid #355c49}.batch-help{font-size:13px;margin:2px 0;color:#43524a}'+
   '#boards iframe{display:block;width:100%;height:max(540px,calc(100dvh - 260px));border:0}#boards iframe[hidden],[hidden]{display:none!important}details{font-size:14px}'+
   (production?'.shot-overview{margin:14px 0}.shot-overview h2{font-size:16px;margin:0 0 10px}.shot-sheet{display:grid;position:relative;max-width:720px;overflow:hidden;border-radius:8px}.shot-sheet img{display:block;width:100%}.shot-hotspots{position:absolute;inset:0;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));grid-template-rows:repeat(var(--rows),minmax(0,1fr))}.shot-hotspots button{position:relative;border:0;background:transparent;cursor:pointer}.shot-hotspots button:hover,.shot-hotspots button:focus-visible,.shot-hotspots button[aria-current=true]{outline:2px solid #efffef;outline-offset:-4px}.shot-hotspots button span{position:absolute;top:5px;left:5px;border-radius:3px;padding:2px 6px;color:#fff;background:#202720c9;font:600 12px system-ui}.production-assets{display:flex;gap:10px;flex-wrap:wrap;margin:10px 0}.production-assets figure{margin:0;min-width:90px;max-width:160px;flex:1;outline:1px solid #d9ddd5}.production-assets img{display:block;width:100%;height:104px;object-fit:contain}.production-assets figcaption{font-size:12px;padding:6px}.review-tools textarea{box-sizing:border-box;width:100%;font:inherit}.review-tools label{display:block;margin:8px 0}.review-buttons{display:flex;flex-wrap:wrap;align-items:center;gap:7px}.review-buttons button,.review-buttons input,#product-filter{font:inherit;padding:7px}.review-tools{padding:8px;border:1px solid #d9ddd5}':'')+
   (production?'.overview-gallery{display:grid;grid-template-columns:minmax(0,720px) minmax(66px,136px);gap:12px;align-items:start;margin:12px 0}.overview-gallery .shot-overview{margin:0}.overview-gallery .batch-gallery{flex-direction:column;max-height:min(64dvh,650px);overflow:auto;overscroll-behavior:contain;padding:4px}.overview-gallery .batch-gallery button{width:100%;min-width:0;grid-template-rows:auto auto;flex:0 0 auto;gap:4px}.overview-gallery .batch-gallery img{width:100%;height:auto;max-height:96px}.overview-gallery .batch-gallery span{font-size:12px}.review-output{margin:8px 0;padding:9px;background:white;border:1px solid #d9ddd5}.review-output pre{padding:10px;margin:6px 0 0;max-height:300px;overflow:auto;background:#f3f4f1;white-space:pre-wrap;overflow-wrap:anywhere}.shot-hotspots img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}.review-buttons{margin:8px 0}@media(max-width:600px){.overview-gallery{grid-template-columns:minmax(0,1fr) 68px;gap:6px}}':'')+
   '</style></head><body>'+
   '<header><h1>Batch Storyboard</h1>'+
   (production?'<p class="batch-help">'+boards.length+' storyboards · '+production.clips+' Image Prompts · '+production.clips+
    ' Video Prompts</p><p class="batch-help">'+escape(production.settings)+'</p>':'')+
   '<div class="batch-selectors"><label>'+(production?'Select product':'Product')+' ('+boards.length+' of '+products.length+' available)'+
   '<select id="product">'+options+'</select></label><label>Clip<select id="clip"></select></label></div>'+
   (production?'':'<nav class="batch-gallery" aria-label="Storyboard gallery">'+gallery+'</nav>')+
   (production?'<p class="batch-help">Select a shot in the overview to open its CUT details.</p>':
    '<p class="batch-help">Select a storyboard and Clip. On each CUT, use Add annotation or Replace image. Open this file in a browser for editing.</p>')+
   (unavailable?'<details><summary>Unavailable products</summary><ul>'+unavailable+'</ul></details>':'')+
   (production?productionControls(production.batchId,boards,gallery,production.relative,escape):'')+
   '</header><main id="boards"></main>');
  for (const board of boards) {
   const html = production&&!production.relative?board.compactHtml:await readFile(board.path, 'utf8');
   await file.writeFile('<script type="application/json" id="product-'+board.position+'">'+safeJson(html)+'</script>');
   if(production)await file.writeFile('<script type="application/json" data-review-model="'+board.position+'">'+safeJson(board.model)+'</script>');
  }
  // Send the selector to the sandboxed editor without granting it same-origin access.
  await file.writeFile((production?'<script id="batch-review-runtime">':'<script>')+(production?production.engine+'\n'+storyboardDialogue.toString()+'\n'+mountProductionReview.toString()+'\n':'')+
   '('+manageBatchStoryboard.toString()+')('+JSON.stringify(selectClipInStoryboard.toString())+
   (production?',mountProductionReview':'')+');</script></body></html>');
 } finally { await file.close(); }
}

function selectClipInStoryboard() {
 let selected=1,edits={};
 function select(clip) {
  const panels=[...document.querySelectorAll('.sb-grid[data-clip]')];
  if (!Number.isInteger(clip) || clip < 1 || clip > panels.length) return;
  selected=clip;
  for (const [index,panel] of panels.entries()) {
   panel.hidden = index !== clip - 1;
   const title = panel.previousElementSibling;
   if (title?.classList.contains('sb-clip-title')) title.hidden = panel.hidden;
   const footer = panel.nextElementSibling;
   if (footer?.classList.contains('sb-sequence-footer')) footer.hidden = panel.hidden;
   for(const cut of panel.querySelectorAll('.sb-cut')){
    const edit=edits[(index+1)+':'+(Number(cut.dataset.cut)+1)];
    const line=cut.querySelector('.sb-line'), caption=cut.querySelector('.sb-caption');
    if(!line||!caption)continue;
    line.dataset.base??=line.textContent;
    caption.dataset.base??=caption.textContent;
    line.textContent=edit?.dialogue.replace(/^"|"$/g,'')??line.dataset.base;
    caption.textContent=edit?.action??caption.dataset.base;
   }
  }
 }
 addEventListener('message', event => {
  if(event.source!==parent)return;
  edits=event.data?.aiSceneStudioEdits??{};
  select(event.data?.aiSceneStudioClip);
  const target=event.data?.aiSceneStudioFocusCut;
  if(Number.isInteger(target)&&target>=1&&target<=4){
   const cut=document.querySelector('.sb-grid:not([hidden]) .sb-cut[data-cut="'+(target-1)+'"]');
   const mode=event.data?.aiSceneStudioCutMode;
   if(mode==='annotate'){
    const note=cut?.querySelector('.sb-add-note');
    if(note?.getAttribute('aria-pressed')==='false')note.click();
    cut?.querySelector('.sb-photo')?.focus();
   }else if(mode==='replace'){
    cut?.querySelector('.sb-replace')?.focus();
   }else cut?.querySelector('.sb-add-note')?.focus({preventScroll:true});
  }
 });
 const root=document.querySelector('#content');
 root.addEventListener('click',event=>{
  const card=event.target.closest('.sb-cut');
  if(card)parent.postMessage({aiSceneStudioSelectedCut:Number(card.dataset.cut)+1},'*');
 });
 new MutationObserver(()=>select(selected)).observe(root,{childList:true});
 select(1);
}

function manageBatchStoryboard(selectClipScript,mountReview) {
 const products = document.querySelector('#product');
 const clips = document.querySelector('#clip');
 const boards = document.querySelector('#boards');
 const opened = new Map();
 const selectedClips = new Map();
 const gallery=[...document.querySelectorAll('[data-board]')];
 const storagePrefix='ai-scene-studio-batch-draft:';
 const draftKey=option=>storagePrefix+option.dataset.key;
 const review=mountReview?.({products,clips,gallery,showProduct,openShot});
 function openShot(clip,cut,mode) {
  clips.value=String(clip);
  showClip();
  review.selectCut(cut);
  const frame=opened.get(products.value);
  if(mode)frame?.scrollIntoView({block:'nearest'});
  frame?.contentWindow.postMessage({
   aiSceneStudioClip:clip,aiSceneStudioEdits:review.edits(products.value),aiSceneStudioFocusCut:cut,aiSceneStudioCutMode:mode,
  },'*');
 }
 function showClip() {
  const frame = opened.get(products.value);
  const clip = Number(clips.value);
  selectedClips.set(products.value, clip);
  frame?.contentWindow.postMessage({aiSceneStudioClip:clip,aiSceneStudioEdits:review?.edits(products.value)}, '*');
  review?.refreshFields();
 }
 function showProduct(reset=false) {
  if(reset===true){for(const frame of opened.values())frame.remove();opened.clear();}
  const option = products.selectedOptions[0];
  const count = Number(option.dataset.clips);
  clips.replaceChildren(...Array.from({length:count}, (_,index)=>new Option('Clip '+(index+1), index+1)));
  clips.value = String(selectedClips.get(products.value) ?? 1);
  let frame = opened.get(products.value);
  if (!frame) {
   frame = document.createElement('iframe');
   frame.setAttribute('sandbox', 'allow-scripts allow-downloads allow-forms');
   frame.title = option.textContent;
   const html = JSON.parse(document.getElementById('product-'+products.value).textContent);
   const script = '<script>('+selectClipScript+')();<'+'/script>';
   let stored=null;
   try { stored=review?JSON.stringify(review.getNotes(option)??null):localStorage.getItem(draftKey(option)); } catch {}
   const initial=JSON.stringify(stored).replaceAll('<','\\u003c');
   const storage='<script>const localStorage={getItem:()=>'+initial+',setItem:(_key,value)=>parent.postMessage({aiSceneStudioDraft:value},"*")};<'+'/script>';
   frame.srcdoc = html.replace('<body>',()=>'<body>'+storage).replace(/<\/body><\/html>\s*$/i, () => script + '</body></html>');
   const position = products.value;
   frame.addEventListener('load', ()=>{ if (products.value === position) showClip(); });
   opened.set(position, frame);
   boards.append(frame);
  }
  for (const board of opened.values()) board.hidden = board !== frame;
  for (const button of gallery) button.setAttribute('aria-current',String(button.dataset.board===products.value));
  showClip();
 }
 for (const button of gallery) button.addEventListener('click',()=>{
  products.value=button.dataset.board;
  showProduct();
 });
 addEventListener('message', event=>{
  const draft=event.data?.aiSceneStudioDraft;
  if((typeof draft!=='string'&&event.data?.aiSceneStudioSelectedCut===undefined)||draft?.length>5*1024*1024)return;
  for (const [position,frame] of opened) if (event.source===frame.contentWindow) {
   const option=[...products.options].find(item=>item.value===position);
   if(position===products.value)review?.selectCut(event.data?.aiSceneStudioSelectedCut);
   if(option&&typeof draft==='string')try {
    if(review)review.saveDraft(option,JSON.parse(draft));
    else localStorage.setItem(draftKey(option),draft);
   } catch {}
   break;
  }
 });
 products.addEventListener('change', showProduct);
 clips.addEventListener('change', showClip);
 showProduct();
}

async function packageVerifiedProducts(batch, deliveries, outputDirectory,{production=false}={}) {
 const started=performance.now();
 const timingMs={};
 const products = batch.products ?? [];
 if (!products.length || products.length !== batch.total || products.some((item, i) => item.position !== i + 1 ||
     !['storyboard_saved', 'deferred'].includes(item.status))) throw Error('Use the final saved batch status, with every position accounted for.');
 if (new Set(deliveries.map(delivery => delivery.position)).size !== deliveries.length ||
     deliveries.length !== products.filter(item => item.status === 'storyboard_saved').length) {
  throw Error('Supply one verified delivery manifest for each saved product.');
 }
 const output = path.resolve(outputDirectory);
 await mkdir(output, { recursive: true });
 const prompts = ['# Batch Prompts'];
 const imagePrompts = ['# All Image Prompts'];
 const videoPrompts = ['# All Video Prompts'];
 const imageText = [], videoText = [];
 const entries = [];
 const report = [];
 const boards = [];
 const storyboardText=[];
 const manifests = new Map(deliveries.map(delivery => [delivery.position, delivery.manifest]));
 for (const item of products) {
  if (item.status === 'deferred') {
   report.push({ position: item.position, status: item.status, reason: item.reason });
   continue;
  }
  const manifestPath = manifests.get(item.position);
  if (!manifestPath) throw Error('Missing delivery manifest for position ' + item.position + '.');
  const manifest = await json(manifestPath);
  if (manifest.projectId !== item.projectId || manifest.revision !== item.revision ||
      manifest.cutCount !== item.cutCount || manifest.imageDeliveryFormat !== 'png' || !manifest.assetManifest || !manifest.pngRequired) {
   throw Error('The manifest does not match the current project and revision for position ' + item.position + '.');
  }
  const frames = manifest.frameFiles ?? [], firstFrames = manifest.firstFrames ?? [];
  const scopes = new Set(frames.map(frame => frame.clip + ':' + frame.cut));
  if (![4, 8].includes(item.cutCount) || frames.length !== item.cutCount || firstFrames.length !== item.cutCount / 4 ||
      !firstFrames.every((frame, i) => frame.clip === i + 1 && [1, 2, 3, 4].every(cut => scopes.has(frame.clip + ':' + cut)))) {
   throw Error('Incomplete CUT or First Frame files for position ' + item.position + '.');
  }
  await verifyDelivery(manifestPath, manifest.reply);
  const blocks = [...(await readFile(manifest.reply, 'utf8')).replaceAll('\r\n', '\n').matchAll(/```(?:text|plaintext)\n([\s\S]*?)\n```/g)];
  imageText.push(blocks[0][1]);
  videoText.push(blocks[1][1]);
  const ordinal = String(item.position).padStart(2, '0');
  const title = String(item.productName).replace(/\s+/g, ' ').trim();
  const slug = (manifest.assetPrefix || 'Product').replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);
  const refCode='P'+String(item.position).padStart(4,'0');
  const folder = production ? refCode : ordinal + '-' + slug;
  const heading = '## ' + ordinal + ' · ' + title;
  const prompt = heading + '\n\nImage Prompt\n' + blocks[0][0] + '\n\nVideo Prompt\n' + blocks[1][0] + '\n';
  prompts.push(prompt);
  imagePrompts.push(heading + '\n\n' + blocks[0][0] + '\n');
  videoPrompts.push(heading + '\n\n' + blocks[1][0] + '\n');
  const promptPath = path.join(output, ordinal + '-Prompts.md');
  await writeFile(promptPath, prompt);
  const add = (section, file, name = path.basename(file)) => {
   if (!name || /[\\\x00-\x1f]/.test(name) || ['.','..'].includes(name)) throw Error('Invalid delivery filename.');
   const entry=folder+'/'+section+name;
   entries.push({name:entry,file});
   return entry;
  };
  add('', promptPath);
  const board={position:item.position,productName:title,path:manifest.storyboard,png:manifest.storyboardPng};
  boards.push(board);
  const storyboardEntry=add('',manifest.storyboardPng);
  const refs=manifest.references.map(file=>({file:file.path,role:file.role,entry:add('References/',file.path)}));
  const starts=firstFrames.map(file=>({file:file.path,label:'Clip '+file.clip+' First Frame',entry:add('First Frames/',file.path)}));
  let clean;
  if(production){
   board.frames=[...frames].sort((a,b)=>a.clip-b.clip||a.cut-b.cut);
   clean=await cleanProductForDelivery(manifestPath,manifest);
   const product=refs.find(asset=>asset.role==='product');
   const cleanEntry=clean?.method==='redrawn'?add('Production/',clean.file,slug+'_Clean_Product.png'):product.entry;
   board.previews=[
    {file:clean?.file??product.file,label:clean?'Product CLEAN PNG':'Original product · CLEAN PNG pending',entry:cleanEntry},
    {...refs.find(asset=>asset.role==='avatar'),label:'Avatar'},...starts,
    {file:manifest.storyboardPng,label:'Storyboard PNG',entry:storyboardEntry},
   ];
   const html=await readFile(manifest.storyboard,'utf8');
   const templates=html.match(/(?:^|\n)const LOCKED_TEMPLATES=(\{.+\});\r?\n/)?.[1];
   const project=html.match(/(?:^|\n)const storyboardSnapshot=(\{.+\});\r?\n/)?.[1];
   if(!project||!templates)throw Error('The editable storyboard is missing its canonical project data at position '+item.position+'.');
   board.model={code:refCode,key:item.projectId+':'+item.revision,templates:JSON.parse(templates),project:JSON.parse(project)};
   if(board.model.project.id!==item.projectId||board.model.project.revision!==item.revision||
      ['image','video'].some((kind,i)=>board.model.project.output[kind+'Prompt'].replaceAll('\r\n','\n')!==blocks[i][1])){
    throw Error('Storyboard and prompts differ at position '+item.position+'.');
   }
   storyboardText.push(storyboardDialogue(board.model,board.model.project.output.clips));
  }
  report.push({position:item.position,productName:title,projectId:item.projectId,revision:item.revision,cutCount:item.cutCount,folder,status:'packaged',
   ...(production?{refCode,cleanProduct:clean?.method??'pending',firstFrames:firstFrames.length,avatars:1}:{}),
  });
 }
 if (!entries.length) throw Error('This batch has no verified deliveries to package.');
 const promptFile = path.join(output, 'Batch-Prompts.md');
 const imagePromptFile = path.join(output, 'ALL_Image_Prompt.md');
 const videoPromptFile = path.join(output, 'ALL_Video_Prompt.md');
 const imagePromptTxt = path.join(output, 'ALL_Image_Prompt.txt');
 const videoPromptTxt = path.join(output, 'ALL_Video_Prompt.txt');
 const storyTxt = production?path.join(output,'ALL_Storyboard_and_Dialogue.txt'):null;
 const gifFile = production?path.join(output,'Batch-Storyboard.gif'):null;
 const batchStoryboardPng = production?path.join(output,'Batch-Storyboards.png'):null;
 const reportFile = path.join(output, 'Batch-Manifest.json');
 const archive = path.join(output, 'AI-Scene-Studio-Shopee-Batch.zip');
 const storyboardFile = path.join(output, 'Batch-Storyboard.html');
 const replyFile = path.join(output, 'batch-reply.md');
 await Promise.all([
  writeFile(promptFile, prompts.join('\n\n') + '\n'),
  writeFile(imagePromptFile, imagePrompts.join('\n\n') + '\n'),
  writeFile(videoPromptFile, videoPrompts.join('\n\n') + '\n'),
  writeFile(imagePromptTxt, imageText.join('\n---\n') + '\n'),
  writeFile(videoPromptTxt, videoText.join('\n---\n') + '\n'),
 ]);
 timingMs.verifyAndAssemble=Math.round(performance.now()-started);
 const pendingClean=report.filter(row=>row.cleanProduct==='pending').map(row=>row.position);
 const productionReady=production?boards.length-pendingClean.length:null;
 const productionComplete=production&&productionReady===batch.total;
 await writeFile(reportFile, JSON.stringify({
  batchId:batch.batchId,total:batch.total,
  ...(production?{productionReady,productionComplete}:{}),
  products:report
 },null,2));
 const indexFile=production?path.join(output,'index.html'):storyboardFile;
 const cuts = report.reduce((count, row) => count + (row.cutCount ?? 0), 0);
 const clips = cuts / 4;
 const previewsStarted=performance.now();
 const settings=production?summarizeSettings(boards,batch.settingsMode):null;
 if(production){
  const bundled=new URL('./engine.mjs',import.meta.url);
  const engine=(await readFile(bundled,'utf8').catch(error=>{
   if(error.code!=='ENOENT')throw error;
   return readFile(new URL('../lib/engine.mjs',import.meta.url),'utf8');
  })).replaceAll('export function','function');
  const previewDirectory=path.join(output,'storyboard-previews');
  await mkdir(previewDirectory,{recursive:true});
  const review={engine,batchId:batch.batchId,clips,settings,thumbnails:await boardThumbnails(boards,previewDirectory,batchStoryboardPng)};
  const gifHeight=boards.some(board=>board.frames.length===8)?425:212;
  await Promise.all([
   writeFile(gifFile,storyboardGif(480,gifHeight,boards.map(board=>board.gifFrame))),
   writeFile(storyTxt,storyboardText.join('\n---\n')+'\n'),
  ]);
  await Promise.all([writeBatchStoryboard(storyboardFile,report,boards,review),writeBatchStoryboard(indexFile,report,boards,{...review,relative:true})]);
 }else await writeBatchStoryboard(storyboardFile,report,boards);
 timingMs.previewsAndReview=Math.round(performance.now()-previewsStarted);
 const zipStarted=performance.now();
 await zipFile(archive, [
  { name: path.basename(indexFile), file: indexFile, compress: true }, { name: 'Batch-Prompts.md', file: promptFile },
  { name: 'ALL_Image_Prompt.md', file: imagePromptFile }, { name: 'ALL_Video_Prompt.md', file: videoPromptFile },
  { name: 'ALL_Image_Prompt.txt', file: imagePromptTxt }, { name: 'ALL_Video_Prompt.txt', file: videoPromptTxt },
  ...(production?[{name:path.basename(storyTxt),file:storyTxt},{name:path.basename(gifFile),file:gifFile},{name:path.basename(batchStoryboardPng),file:batchStoryboardPng}]:[]),
  { name: 'Batch-Manifest.json', file: reportFile }, ...entries
 ]);
 timingMs.zip=Math.round(performance.now()-zipStarted);
 const zipDownload={ label: production&&!productionComplete?'Download available batch ZIP':'Download complete batch ZIP', path: archive, mimeType: 'application/zip' };
 const downloads = [
  production?zipDownload:{ label:'Open editable batch storyboard', path: storyboardFile, mimeType: 'text/html' },
  { label: 'Image Prompts TXT', path: imagePromptTxt, mimeType: 'text/plain' },
  { label: 'Video Prompts TXT', path: videoPromptTxt, mimeType: 'text/plain' },
  production?{label:'Download storyboard PNG',path:batchStoryboardPng,mimeType:'image/png'}:zipDownload,
 ];
 const link = (label, file) => '[' + label.replace(/[\\[\]*_<>\x60]/g, '\\$&') + '](<' +
  attachmentHref(file).replace(/[<>\r\n]/g, encodeURIComponent) + '>)';
 const reply = [
  (production&&!productionComplete?'Storyboards ready for **':'Completed **')+boards.length+' of '+batch.total+
   ' products**, with **'+clips+' Clips and '+cuts+' CUTs**.',
  ...(production&&!productionComplete?['','Full production files verified for **'+productionReady+' of '+batch.total+' products**.']:[]),
  ...(production?['','**'+boards.length+' Storyboard PNGs · '+clips+' Image Prompts · '+clips+' Video Prompts**','',settings]:[]),
  '',
  ...downloads.map(file => '- ' + link(file.label, file.path)),
  '',
  production?'The ZIP includes the offline editable storyboard, the source images and the original production files.':'Open the HTML in a browser to switch products and Clips, add annotations, or replace a CUT image.',
  ...(production?[]:['','### Storyboard previews','',
   ...boards.map(board=>'- '+link(board.position+'. '+board.productName,board.png))]),
 ];
 if(pendingClean.length)reply.push('','CLEAN PNG pending for positions '+pendingClean.join(', ')+'. The verified originals are included.');
 const deferred = report.filter(row => row.status === 'deferred');
 if (deferred.length) {
  reply.push('', '### Pending products', '',
   ...deferred.map(row => '- Product ' + row.position + ' (' +
     String(row.reason ?? 'reason unavailable').replace(/[^a-zA-Z0-9_ -]/g, '') + ')'));
 }
 if(production){
  const blocks=[['Image Prompt',imageText],['Video Prompt',videoText],['Storyboard & Dialogue',storyboardText]];
  const inlineAll=blocks.reduce((sum,[,parts])=>sum+parts.reduce((total,body)=>total+body.length,0),0)<=42000;
  if(!inlineAll)reply.push('','Codes below are for '+boards[0].model.code+'. Download the complete texts or select another product in the review.');
  for(const [label,parts] of blocks){
   const body=inlineAll?parts.join('\n---\n'):parts[0];
   const fence='`'.repeat(Math.max(2,...[...body.matchAll(/`+/g)].map(match=>match[0].length))+1);
   reply.push('','### '+label,'',fence+'text',body,fence);
  }
 }
 await writeFile(replyFile, reply.join('\n') + '\n');
 const browserReview = production ? {
  tool: 'myvi_save_batch_review', batchId:batch.batchId, file:storyboardFile, filename:path.basename(storyboardFile),
  sha256:sha256(await readFile(storyboardFile)),
 } : undefined;
 return {
  archive, storyboardFile, promptFile, imagePromptFile, videoPromptFile, imagePromptTxt, videoPromptTxt, reportFile, replyFile, downloads,
  ...(production?{indexFile,gifFile,storyTxt,batchStoryboardPng,pendingClean,productionReady,productionComplete,browserReview,
   inlineStoryboard:{...browserReview,tool:'myvi_present_batch'}}:{}),
  total: batch.total, packaged: boards.length,
  timingMs:{...timingMs,total:Math.round(performance.now()-started)},
  presentation: {
   products: boards.length, storyboardPngs: boards.length, cuts, clips,
   imagePromptGroups: boards.length, videoPromptGroups: boards.length,
   representativeStoryboardPng: boards[0].png,
   ...(production?{settings,productionReady,productionComplete,imagePrompts:clips,videoPrompts:clips,
    storyboards:boards.map(({position,productName,png,chatPreview})=>({position,productName,png,chatPreview}))}:{}),
  },
 };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const flags=process.argv.slice(2);
 const production=flags.includes('--production');
 const [input, files, outputDirectory] = flags.filter(arg=>arg!=='--production');
 if (!outputDirectory) throw Error('Usage: node package-shopee-batch.mjs --workspace <batch-workspace> <output-directory> [--production] or node package-shopee-batch.mjs <saved-batch.json> <deliveries.json> <output-directory> [--production]');
 const bundle = input === '--workspace'
  ? await packageBatchWorkspace(files, outputDirectory,{production})
  : await packageShopeeBatch(input, files, outputDirectory,{production});
 console.log(JSON.stringify(bundle));
}
