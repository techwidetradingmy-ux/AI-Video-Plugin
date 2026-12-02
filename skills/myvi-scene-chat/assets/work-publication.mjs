// Work's file publication is a host action. This helper never uploads files
// itself or mistakes local validation for a user-visible download.
import {createReadStream} from 'node:fs';
import {readFile,realpath,stat} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {verifyDelivery} from './verify-delivery.mjs';

const roles=['avatar','product','banner','storyboard','storyboard-png'];
async function fingerprint(file){
 const info=await stat(file);
 if(!info.isFile()||info.size===0)throw Error('Publication requires a non-empty regular file.');
 const hash=createHash('sha256');let bytes=0;
 for await(const part of createReadStream(file)){bytes+=part.length;hash.update(part);}
 if(bytes!==info.size)throw Error('The publication file changed while it was being read.');
 return {bytes,sha256:hash.digest('hex')};
}

export async function workPublicationPlan(manifest){
 if(manifest.pngPending||!manifest.storyboardPng)throw Error('Finish the same HTML and PNG before publishing.');
 const expected=new Map([
  ...manifest.references.map(f=>[f.role,f.path]),
  ['storyboard',manifest.storyboard],['storyboard-png',manifest.storyboardPng],
 ]);
 const attachments=manifest.attachments??[];
 if(attachments.length!==roles.length)throw Error('Publish only the five final delivery files.');
 const requiredFiles=await Promise.all(roles.map(async role=>{
  const matches=attachments.filter(f=>f.role===role),f=matches[0];
  const validMime=role==='storyboard'?f?.mimeType==='text/html':role==='storyboard-png'?f?.mimeType==='image/png':/^image\/(png|jpeg|webp)$/.test(f?.mimeType??'');
  if(matches.length!==1||f.path!==expected.get(role)||f.filename!==path.basename(f.path)||!validMime)
   throw Error('The '+role+' publication entry does not match the verified delivery.');
  const fingerprinted=await fingerprint(f.path);
  const expectedHash=role==='storyboard'?manifest.pngSourceHtmlSha256:role==='storyboard-png'?manifest.pngSha256:undefined;
  if(expectedHash&&expectedHash!==fingerprinted.sha256)throw Error('The '+role+' file changed after the same-board export.');
  return {role,path:f.path,filename:f.filename,mimeType:f.mimeType,...fingerprinted};
 }));
 return {projectId:manifest.projectId,revision:manifest.revision,
  action:'publish_existing_files_with_native_work_file_action',
  nativePublicationVerified:false,browserDownloadVerified:false,requiredFiles};
}

export async function verifyPublishedCopies(plan,readback){
 if(readback?.projectId!==plan.projectId||readback.revision!==plan.revision||
    !Array.isArray(readback.files)||readback.files.length!==plan.requiredFiles.length)
  throw Error('Read back all five native files from this exact project revision.');
 const identities=new Set(),paths=new Set();
 for(const planned of plan.requiredFiles){
  const matches=readback.files.filter(f=>f.role===planned.role),item=matches[0];
  if(matches.length!==1||item.filename!==planned.filename||item.mimeType!==planned.mimeType||
     typeof item.nativeFileId!=='string'||!/^(?:file-|file_|libfile_)[A-Za-z0-9._-]{1,480}$/.test(item.nativeFileId)||
     identities.has(item.nativeFileId)||!path.isAbsolute(item.copyPath??''))
   throw Error('Missing or mismatched native readback for '+planned.role+'.');
  const copy=await realpath(item.copyPath),original=await realpath(planned.path);
  if(copy===original||paths.has(copy))throw Error('Verify a separate readback of the actual published file, not the local source.');
  const check=await fingerprint(copy);
  if(check.bytes!==planned.bytes||check.sha256!==planned.sha256)throw Error('Native '+planned.role+' readback differs from the verified source bytes.');
  identities.add(item.nativeFileId);paths.add(copy);
 }
 return {projectId:plan.projectId,revision:plan.revision,matchingReadbackBytes:true,filesChecked:identities.size,browserDownloadVerified:false};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [manifestPath,readbackPath]=process.argv.slice(2);
 if(!manifestPath)throw Error('Usage: node work-publication.mjs <delivery.json> [native-readback.json]');
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 await verifyDelivery(manifestPath,manifest.reply);
 const plan=await workPublicationPlan(manifest);
 if(manifest.workPublication&&JSON.stringify(plan)!==JSON.stringify(manifest.workPublication))
  throw Error('The published file plan changed. Use the current exact delivered files.');
 const checked=readbackPath?await verifyPublishedCopies(plan,JSON.parse(await readFile(readbackPath,'utf8'))):plan;
 console.log(JSON.stringify(checked));
}
