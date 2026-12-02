import {attachmentHref,verifyDelivery} from './verify-delivery.mjs';
import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const [projectPath,outputDirectory,...args]=process.argv.slice(2);
const flags=args.filter(arg=>arg.startsWith('--'));
const [referenceMapPath]=args.filter(arg=>!arg.startsWith('--'));
if(!projectPath||!outputDirectory)throw Error('Usage: node create-delivery.mjs <project.json> <output-directory> [reference-files.json] [--complete]');
const legacyHtmlOnly=flags.includes('--legacy-html-only');
if(flags.includes('--complete')&&legacyHtmlOnly)throw Error('Complete delivery cannot omit the verified storyboard PNG.');
const project=JSON.parse(await readFile(projectPath,'utf8'));
if(!project.output?.clips?.length)throw Error('Deliver the complete storyboard plan first.');
const originals=referenceMapPath?JSON.parse(await readFile(referenceMapPath,'utf8')):{};
const output=path.resolve(outputDirectory);await mkdir(output,{recursive:true});
let bundled=true;try{await access(new URL('./engine.mjs',import.meta.url));}catch{bundled=false;}
const engineUrl=new URL(bundled?'./engine.mjs':'../lib/engine.mjs',import.meta.url);
const {storyboardHtml}=await import(new URL(bundled?'./storyboard-html.mjs':'../lib/storyboard-html.mjs',import.meta.url));
const {compileTemplates,assertDeliveryPrompts,makeDeliverables,assetHash,productStem,referenceFilename,clipFilenames,imageFormat}=await import(engineUrl.href);
let templates=bundled?JSON.parse(await readFile(new URL('./variable-templates.json',import.meta.url),'utf8')):compileTemplates(await readFile(new URL('../sources/Image prompt.txt',import.meta.url),'utf8'),await readFile(new URL('../sources/Videos prompt.txt',import.meta.url),'utf8'));
if(project.assetManifest&&project.stage!=='delivered')throw Error('Complete the CUTs for the current materials before exporting.');
assertDeliveryPrompts(templates,project);
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const mime=bytes=>bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'image/png':bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':null;
async function imageBytes(value){
 const match=String(value??'').match(/^data:(?:image\/(?:png|jpeg|webp)|application\/octet-stream);base64,([A-Za-z0-9+/=]+)$/);
 if(match)return Buffer.from(match[1],'base64');
 if(!/^https:\/\//.test(value??''))throw Error('A real local image file or accessible image reference is required.');
 const response=await fetch(value,{redirect:'error',signal:AbortSignal.timeout(20000)});
 if(!response.ok||!response.body)throw Error('Image reference is inaccessible.');
 const reader=response.body.getReader(),chunks=[];let size=0;
 while(true){const {done,value:chunk}=await reader.read();if(done)break;size+=chunk.length;if(size>20*1024*1024){await reader.cancel();throw Error('Image reference exceeds 20 MB.');}chunks.push(Buffer.from(chunk));}
 return Buffer.concat(chunks);
}
function dataImage(bytes){const type=mime(bytes);if(!type)throw Error('Reference is not a PNG, JPEG or WebP image.');return 'data:'+type+';base64,'+bytes.toString('base64');}
const references=[],imagesToWrite=[],frameFiles=[],firstFrames=[];
const pngDelivery=!legacyHtmlOnly||flags.includes('--png-images');
const {createPngImageEncoder,pngFilename}=pngDelivery?await import('./png-image-export.mjs'):{};
const encoder=createPngImageEncoder?.();
const originalManifest=project.assetManifest;
if(pngDelivery&&originalManifest)project.assetManifest=structuredClone(originalManifest);
if(pngDelivery&&project.output.videoPrompt.match(/^Format: Omni 1\.[12] Flash, 9:16, /m)?.[0]==='Format: Omni 1.1 Flash, 9:16, '){
 templates={...templates,video:templates.video.replace(/^Format: Omni 1\.2 Flash,(?= 9:16, \{\{RESOLUTION\}\}, \{\{DURATION\}\} seconds, Quantity 1\r?$)/m,'Format: Omni 1.1 Flash,')};
}
try {
for(const role of ['avatar','product','banner']){
 const reference=project.references.find(r=>r.role===role);if(!reference)throw Error('Missing original '+role+' reference.');
 // Verify the bound original before converting a delivery copy.
 let bytes=originals[role]?await readFile(originals[role]):await imageBytes(reference.preview);
 const recorded=originalManifest?.references[role]?.sha256??assetHash(reference.assetId||reference.preview);
 if(recorded&&recorded!==hash(bytes))throw Error('The '+role+' file does not match this project version. Use its current bound original.');
 let name=path.basename(referenceFilename(project,role).replaceAll('\\','/'));
 if(encoder){
  bytes=await encoder.encode(bytes,mime(bytes));
  const assets=project.assetManifest;
  name=pngFilename(assets?.flow?.names?.[role]??name);
  if(project.naming)project.naming.referenceFormats[role]='png';
  if(assets){
   assets.references[role]={...assets.references[role],filename:name,format:'png',sha256:hash(bytes)};
   if(assets.flow)assets.flow.names[role]=name;
   if(role==='avatar')assets.presenter.asset=assets.references.avatar.sha256;
  }
  reference.filename=name;
  delete reference.assetId;
 }
 const preview=dataImage(bytes);
 if(project.naming&&imageFormat(path.extname(name))!==imageFormat(mime(bytes)))throw Error('Reference naming does not match the real image format. Run prepare-asset-names.mjs and sync its naming-arguments before delivery.');
 if(!name||name==='.'||name==='..')throw Error('Invalid original filename.');
 const directory=path.join(output,'references',role);
 const file=path.join(directory,name);
 imagesToWrite.push({file,bytes});
 references.push({role,filename:name,path:file,mimeType:mime(bytes)});
 if(role==='product')reference.preview=preview;else delete reference.preview;
}
for(let ci=0;ci<project.output.clips.length;ci++)for(let ki=0;ki<project.output.clips[ci].cuts.length;ki++){
 const cut=project.output.clips[ci].cuts[ki],local=originals.frames?.[(ci+1)+':'+(ki+1)];
 let bytes=local?await readFile(local):await imageBytes(cut.frame);
 if(cut.frame?.startsWith('host-file:sha256:')&&cut.frame!=='host-file:sha256:'+createHash('sha256').update(bytes).digest('hex'))throw Error('The actual CUT file does not match its verified receipt. Read the current file map before exporting.');
 const scope=(ci+1)+':'+(ki+1);
 const recorded=originalManifest?.cuts[scope]?.sha256??assetHash(cut.frame);
 if(recorded&&recorded!==hash(bytes))throw Error('Clip '+(ci+1)+' CUT '+(ki+1)+' file does not match its verified receipt.');
 if(encoder){
  bytes=await encoder.encode(bytes,mime(bytes));
  const assets=project.assetManifest;
  if(project.naming)project.naming.frameFormats[scope]='png';
  if(assets){
   const frame=assets.cuts[scope];
   Object.assign(frame,{filename:pngFilename(frame.filename),format:'png',sha256:hash(bytes)});
   if(!ki){
    const first=assets.firstFrames[ci+1],key='firstFrame:'+(ci+1);
    const filename=pngFilename(assets.flow?.names?.[key]??first.filename);
    Object.assign(first,{filename,format:'png',imageStem:path.parse(filename).name,cutAlias:frame.sha256});
    if(assets.flow)assets.flow.names[key]=filename;
   }
  }
 }
 if(project.naming||pngDelivery){
  const names=clipFilenames(project,ci+1,ki+1),format=imageFormat(mime(bytes));if(imageFormat(path.extname(names.cut))!==format)throw Error('CUT naming does not match the real image format. Sync prepare-asset-names.mjs output before delivery.');
  const directory=path.join(output,'frames'),file=path.join(directory,names.cut);imagesToWrite.push({file,bytes});frameFiles.push({clip:ci+1,cut:ki+1,path:file,filename:names.cut});
  if(ki===0){const first=path.join(directory,names.firstFrame);imagesToWrite.push({file:first,bytes});firstFrames.push({clip:ci+1,path:first,filename:names.firstFrame});}
 }
 cut.frame=dataImage(bytes);
}
} finally { await encoder?.close(); }
if(pngDelivery){
 const names=[...references,...firstFrames].map(file=>file.filename.toLowerCase());
 if(new Set(names).size!==names.length)throw Error('The PNG export would assign the same filename to different references or First Frames.');
 project.output=makeDeliverables(templates,project,{clips:project.output.clips});
 assertDeliveryPrompts(templates,project);
}
for(const {file,bytes} of imagesToWrite){
 await mkdir(path.dirname(file),{recursive:true});
 await writeFile(file,bytes);
}
const engine=(await readFile(engineUrl,'utf8')).replaceAll('export function','function');
const editor=(await readFile(new URL(bundled?'./storyboard.js':'../app/storyboard.js',import.meta.url),'utf8')).replaceAll('export function','function');
const html=storyboardHtml(project,templates,engine,editor);
const storyboard=path.join(output,project.assetManifest?.storyboard.html??productStem(project)+(project.naming?'_Storyboard.html':'-Editable-Storyboard.html'));await writeFile(storyboard,html);
const link=attachmentHref;
const downloads=references.map(r=>'['+r.role[0].toUpperCase()+r.role.slice(1)+'](<'+link(r.path)+'>)').join(' · ');
const reply=downloads+'\n\nImage Prompt\n```text\n'+project.output.imagePrompt+'\n```\n\nVideo Prompt\n```text\n'+project.output.videoPrompt+'\n```\n\n[Download Editable HTML copy](<'+link(storyboard)+'>)\n';
const replyPath=path.join(output,'reply.md');await writeFile(replyPath,reply);
const attachments=[...references.map(({path,filename,mimeType,role})=>({path,filename,mimeType,role})),{path:storyboard,filename:path.basename(storyboard),mimeType:'text/html',role:'storyboard'}];
// Bind native IDs to the same verified files; image bytes never enter model-visible arguments.
const presentation={projectId:project.id,revision:project.revision},missingNativeFrameReferences=[];
for(let ci=0;ci<project.output.clips.length;ci++)for(let ki=0;ki<4;ki++){
 const scope=(ci+1)+':'+(ki+1),entry=originals.chatFiles?.frames?.[scope];
 if(!entry?.file){missingNativeFrameReferences.push(scope);continue;}
 if(path.resolve(entry.sourcePath||'')!==path.resolve(originals.frames?.[scope]||''))throw Error('Native photo metadata must refer to the same verified local CUT file.');
 const {file_id,download_url,file_name,mime_type}=entry.file;
 if(file_id&&/^https:\/\//.test(download_url||''))presentation['cut'+(ci*4+ki+1)+'File']={file_id,download_url,...(file_name?{file_name}:{}),...(mime_type?{mime_type}:{})};
 else if(/^https:\/\//.test(download_url||'')){presentation.photos??=[];presentation.photos.push({clip:ci+1,cut:ki+1,url:download_url});}
 else missingNativeFrameReferences.push(scope);
}
const productEntry=originals.chatFiles?.product;
if(productEntry?.file&&path.resolve(productEntry.sourcePath||'')===path.resolve(originals.product||'')){const {file_id,download_url,file_name,mime_type}=productEntry.file;if(file_id&&/^https:\/\//.test(download_url||''))presentation.productFile={file_id,download_url,...(file_name?{file_name}:{}),...(mime_type?{mime_type}:{})};}
const presentationPath=path.join(output,'present-arguments.json');await writeFile(presentationPath,JSON.stringify(presentation,null,2));
const manifest={...(pngDelivery?{imageDeliveryFormat:'png'}:{}),pngRequired:!legacyHtmlOnly,pngPending:!legacyHtmlOnly,cutCount:project.output.clips.reduce((n,c)=>n+c.cuts.length,0),finalReplyVerificationRequired:true,canonicalReplySha256:createHash('sha256').update(reply.replaceAll('\r\n','\n')).digest('hex'),presentationArguments:presentationPath,missingNativeFrameReferences,projectId:project.id,revision:project.revision,references,storyboard,attachments,reply:replyPath,...(project.naming?{namingVersion:1,assetPrefix:project.naming.prefix}:{}),...((project.naming||pngDelivery)?{frameFiles,firstFrames}:{})};
if(project.assetManifest){manifest.assetManifest=project.assetManifest;manifest.storyboardSha256=hash(html);}
const manifestPath=path.join(output,'delivery.json');
await writeFile(manifestPath,JSON.stringify(manifest,null,2));
await verifyDelivery(manifestPath,replyPath,{allowPendingPng:true});
if(flags.includes('--complete')){
 const {renderStoryboard}=await import('./render-storyboard.mjs');
 // This is the existing renderer and verifier; a failed PNG leaves the saved HTML and pending manifest.
 await renderStoryboard(manifestPath);
 console.log(await readFile(manifestPath,'utf8'));
}else console.log(JSON.stringify(manifest));
