import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
const [mapPath,quantityText,outputPath]=process.argv.slice(2);
if(!mapPath||!outputPath||!['1','2'].includes(quantityText))throw Error('Usage: node prepare-host-frames.mjs <existing-files.json> <1|2 sets> <receipts.json>');
const files=JSON.parse(await readFile(mapPath,'utf8'));
const output=path.resolve(outputPath),stem=path.parse(output).name;
const maxBytes=20*1024*1024;
const formats={'image/png':'png','image/jpeg':'jpg','image/webp':'webp'};
function imageType(bytes){
 if(bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return 'image/png';
 if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)return 'image/jpeg';
 if(bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP')return 'image/webp';
 throw Error('An actual PNG, JPEG or WebP image is required.');
}
function nativeUrl(file){
 let url;
 try{url=new URL(file.download_url);}catch{}
 if(!/^(?:file[-_]|libfile_)[A-Za-z0-9._-]{1,480}$/.test(file.file_id??'')||url?.protocol!=='https:'||
    url.username||url.password||url.port||!/(?:^|\.)oaiusercontent\.com$/i.test(url.hostname))
  throw Error('Use the authorized ChatGPT file link for this exact original or CUT.');
 return url;
}
async function readNativeImage(url){
 const signal=AbortSignal.timeout(20000);let response;
 try{response=await fetch(url,{redirect:'manual',signal});}
 catch{throw Error('The actual ChatGPT file is unavailable. Obtain a fresh file link for the same image.');}
 if(!response.ok||!response.body){
  await response.body?.cancel();
  throw Error('The actual ChatGPT file is unavailable. Obtain a fresh file link for the same image.');
 }
 const reader=response.body.getReader(),parts=[];let size=0;
 while(true){
  let result;
  try{result=await reader.read();}
  catch{throw Error('The actual ChatGPT file could not be read. Obtain a fresh file link for the same image.');}
  if(result.done)break;
  size+=result.value.length;
  if(size>maxBytes){await reader.cancel();throw Error('The actual ChatGPT image exceeds 20 MB.');}
  parts.push(result.value);
 }
 return Buffer.concat(parts,size);
}
let nativeRecovered=false;
async function image(file,entry,slot,isOriginal){
 if(file){
  let bytes;
  try{bytes=await readFile(file);}
  catch(error){if(error.code!=='ENOENT'||!entry?.file)throw error;}
  if(bytes){imageType(bytes);return {bytes,file};}
 }
 if(!entry?.file)throw Error('Use the existing uploaded originals and actual automatically generated files.');
 if(file&&entry.sourcePath&&path.resolve(file)!==path.resolve(entry.sourcePath))
  throw Error('The native file does not refer to the same saved original or CUT path.');
 const bytes=await readNativeImage(nativeUrl(entry.file));
 const mime=imageType(bytes),format=formats[mime];
 if(entry.file.mime_type&&entry.file.mime_type!==mime)throw Error('The native file media type does not match the actual image.');
 const name=entry.file.file_name||(!isOriginal?slot+'.'+format:'');
 const ext=path.extname(name).toLowerCase().replace('.jpeg','.jpg');
 if(!name||name.trim()!==name||name.length>255||/[\x00-\x1f<>:"/\\|?*@]/.test(name)||
    /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])\./i.test(name)||ext!=='.'+format)
  throw Error('Use the actual supported filename of the ChatGPT image.');
 const digest=createHash('sha256').update(bytes).digest('hex');
 const directory=path.join(path.dirname(output),stem+'-assets',slot,digest);
 await mkdir(directory,{recursive:true});
 const saved=path.join(directory,name);
 await writeFile(saved,bytes);
 entry.sourcePath=saved;nativeRecovered=true;
 return {bytes,file:saved};
}
for(const role of ['avatar','product','banner']){
 const result=await image(files[role],files.chatFiles?.[role],role,true);
 files[role]=result.file;
}
const frames=[],seenNative=new Set();
files.frames??={};
for(let clip=1;clip<=Number(quantityText);clip++){
 const seen=new Set();
 for(let cut=1;cut<=4;cut++){
  const scope=clip+':'+cut,entry=files.chatFiles?.frames?.[scope];
  const id=entry?.file?.file_id;
  if(id&&seenNative.has(id))throw Error('Each CUT needs its own generated photograph; duplicate native file IDs were found.');
  if(id)seenNative.add(id);
  const result=await image(files.frames[scope],entry,'clip-'+clip+'-cut-'+cut,false);
  files.frames[scope]=result.file;
  const hash=createHash('sha256').update(result.bytes).digest('hex');
  if(seen.has(hash))throw Error('Each CUT needs its own generated photograph; duplicate frame bytes were found.');
  seen.add(hash);frames.push({clip,cut,frame:'host-file:sha256:'+hash});
 }
}
const receipts={frames};
if(nativeRecovered){
 receipts.resolvedFiles=path.join(path.dirname(output),stem+'-files-'+randomUUID()+'.json');
 await writeFile(receipts.resolvedFiles,JSON.stringify(files,null,2));
}
await writeFile(output,JSON.stringify(receipts,null,2));
// Image bytes and temporary file URLs stay in the execution map.
console.log(JSON.stringify(receipts));
