import {attachmentHref,verifyDelivery} from './verify-delivery.mjs';
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {launchStoryboardBrowser} from './png-browser.mjs';
const run=promisify(execFile);
async function download(uri){
 if(!/^https:\/\//.test(uri))throw Error('Use the actual private delivery URL.');
 const response=await fetch(uri,{redirect:'error',signal:AbortSignal.timeout(30000)});
 if(!response.ok||!response.body)throw Error('Private file access is unavailable to this executor. Use the canonical local-file fallback with existing automatically generated files.');
 const parts=[],reader=response.body.getReader();let length=0;
 while(true){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>64*1024*1024){await reader.cancel();throw Error('Delivery file exceeds 64 MB.');}parts.push(Buffer.from(value));}
 return Buffer.concat(parts);
}
const imageMime=bytes=>bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71?'image/png':
 bytes[0]===255&&bytes[1]===216&&bytes[2]===255?'image/jpeg':
 bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP'?'image/webp':null;
async function exportRecoveredPng(html,snapshot,originalFiles,output){
 const browser=await launchStoryboardBrowser();
 try{
  const page=await browser.newPage();
  await page.route('**/*',route=>route.abort());
  const photos=await page.evaluate(source=>{
   const doc=new DOMParser().parseFromString(source,'text/html');
   return [...doc.querySelectorAll('#content .sb-cut')].map(article=>({
    clip:Number(article.dataset.clip),cut:Number(article.dataset.cut),source:article.querySelector('.sb-photo > img')?.getAttribute('src'),
   }));
  },html);
  const seen=new Set();
  for(const {clip,cut,source} of photos){
   const key=clip+':'+cut,target=snapshot.output?.clips?.[clip]?.cuts?.[cut];
   if(!target||seen.has(key)||!/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(source))throw Error('The saved storyboard is missing a verified original CUT image.');
   seen.add(key);
   target.frame=source;
  }
 }finally{await browser.close();}
 const sourceDir=path.dirname(originalFiles.product);
 const projectPath=path.join(sourceDir,'recovered-project.json'),mapPath=path.join(sourceDir,'recovered-files.json');
 await writeFile(projectPath,JSON.stringify(snapshot));
 await writeFile(mapPath,JSON.stringify(originalFiles));
 const builder=fileURLToPath(new URL('./create-delivery.mjs',import.meta.url));
 const {stdout}=await run(process.execPath,[builder,projectPath,output,mapPath,'--complete'],{windowsHide:true});
 return JSON.parse(stdout);
}
export async function downloadDelivery(input,outputDirectory,{pngImages=false}={}){
 const delivery=input.structuredContent?.delivery??input.delivery??input;
 if(!delivery.promptDataUri||delivery.files?.length!==4)throw Error('Use the actual myvi_export delivery manifest.');
 const prompts=JSON.parse((await download(delivery.promptDataUri)).toString('utf8'));
 if(prompts.projectId!==delivery.projectId||prompts.revision!==delivery.revision||typeof prompts.imagePrompt!=='string'||typeof prompts.videoPrompt!=='string')throw Error('Delivery project/revision mismatch.');
 const output=path.resolve(outputDirectory);
 const storage=pngImages?path.join(output,'sources'):output;
 await mkdir(storage,{recursive:true});
 const references=[],attachments=[];
 let storyboard,storyboardSha256;
 for(const role of ['avatar','product','banner','storyboard']){
  const file=delivery.files.find(f=>f.role===role);if(!file)throw Error('Missing '+role+' file.');
  const bytes=await download(file.uri),filename=path.basename(file.filename.replaceAll('\\','/'));
  if(!filename||filename!==file.filename||filename==='.'||filename==='..')throw Error('Invalid delivery filename.');
  const mimeType=role==='storyboard'?'text/html':imageMime(bytes);
  if(!mimeType)throw Error('The original-image URL did not return an image.');
  if(file.mimeType&&file.mimeType!==mimeType)throw Error('The '+role+' export media type did not match the downloaded file.');
  if(role==='storyboard'){
   const html=bytes.toString('utf8');
   if(!html.includes('startStoryboard('))throw Error('The delivery URL did not return the canonical HTML.');
   if(delivery.assetManifest||pngImages){
    const snapshot=JSON.parse(/^const storyboardSnapshot=(\{.+\});\r?$/m.exec(html)?.[1]??'null');
    if(snapshot?.id!==delivery.projectId||snapshot.revision!==delivery.revision||snapshot.output.imagePrompt!==prompts.imagePrompt||snapshot.output.videoPrompt!==prompts.videoPrompt)throw Error('The HTML and prompts belong to different delivery versions.');
    if(pngImages)return exportRecoveredPng(html,snapshot,Object.fromEntries(references.map(ref=>[ref.role,ref.path])),output);
    storyboardSha256=createHash('sha256').update(bytes).digest('hex');
   }
  }
  const directory=role==='storyboard'?storage:path.join(storage,'references',role);await mkdir(directory,{recursive:true});const destination=path.join(directory,filename);await writeFile(destination,bytes);
  attachments.push({role,filename,path:destination,mimeType});
  if(role==='storyboard')storyboard=destination;else references.push({role,filename,path:destination});
 }
 const link=attachmentHref;
 const reply=references.map(r=>'['+r.role[0].toUpperCase()+r.role.slice(1)+'](<'+link(r.path)+'>)').join(' · ')+'\n\nImage Prompt\n```text\n'+prompts.imagePrompt+'\n```\n\nVideo Prompt\n```text\n'+prompts.videoPrompt+'\n```\n\n[Download Editable HTML copy](<'+link(storyboard)+'>)\n';
 const replyPath=path.join(output,'reply.md');await writeFile(replyPath,reply);
 const manifest={pngRequired:true,pngPending:true,finalReplyVerificationRequired:true,canonicalReplySha256:createHash('sha256').update(reply.replaceAll('\r\n','\n')).digest('hex'),projectId:delivery.projectId,revision:delivery.revision,references,attachments,storyboard,reply:replyPath,...(delivery.assetManifest?{assetManifest:delivery.assetManifest,storyboardSha256}:{})};await writeFile(path.join(output,'delivery.json'),JSON.stringify(manifest,null,2));await verifyDelivery(path.join(output,'delivery.json'),replyPath,{allowPendingPng:true});return manifest;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [input,output]=process.argv.slice(2);if(!input||!output)throw Error('Usage: node fetch-delivery.mjs <export-manifest.json> <output-directory>');
 console.log(JSON.stringify(await downloadDelivery(JSON.parse(await readFile(input,'utf8')),output,{pngImages:true})));
}
