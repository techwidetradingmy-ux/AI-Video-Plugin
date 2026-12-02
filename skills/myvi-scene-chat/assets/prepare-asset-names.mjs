import {readFile,writeFile,mkdir,access} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
const [projectPath,mapPath,outputDirectory]=process.argv.slice(2);
if(!projectPath||!mapPath||!outputDirectory)throw Error('Usage: prepare-asset-names.mjs <project.json> <existing-files.json> <output-directory>');
let bundled=true;try{await access(new URL('./engine.mjs',import.meta.url));}catch{bundled=false;}
const {assetPrefix,referenceFilename,clipFilenames,syncAssetManifest}=await import(new URL(bundled?'./engine.mjs':'../lib/engine.mjs',import.meta.url));
const raw=JSON.parse(await readFile(projectPath,'utf8')),project=raw.structuredContent?.project||raw.project||raw;
// Older Work delivery views supplied an empty object before the first plan was saved.
if(project.stage==='ready'&&project.output?.constructor===Object&&Object.keys(project.output).length===0)delete project.output;
if(project.naming?.version!==1||assetPrefix(project.naming.prefix)!==project.naming.prefix)throw Error('Use this product saved naming prefix. Existing projects keep their previous names until explicitly renamed.');
const input=JSON.parse(await readFile(mapPath,'utf8')),files=structuredClone(input),dir=path.resolve(outputDirectory);await mkdir(dir,{recursive:true});
const format=b=>b[0]===137&&b[1]===80&&b[2]===78&&b[3]===71?'png':b[0]===255&&b[1]===216&&b[2]===255?'jpg':b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'?'webp':null;
project.naming=structuredClone(project.naming);project.naming.referenceFormats??={};project.naming.frameFormats??={};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
files.sourceFiles??={};
const args={projectId:project.id,revision:project.revision,referenceFormats:{},referenceFiles:{},frames:[]};
const references={},frames={};
for(const role of ['product','avatar','banner']){
 if(!input[role])throw Error('The actual '+role+' file is required.');const bytes=await readFile(input[role]),ext=format(bytes);if(!ext)throw Error('Use actual PNG, JPEG or WebP reference bytes.');
 project.naming.referenceFormats[role]=ext;args.referenceFormats[role]=ext;references[role]=bytes;
 args.referenceFiles[role]={filename:path.basename(files.sourceFiles[role]??input[role]),sha256:hash(bytes)};
}
files.frames??={};files.firstFrames??={};files.sourceFrames??={};
for(const [scope,original]of Object.entries(input.frames||{})){
 const [clip,cut]=scope.split(':').map(Number);if(!project.settings||!Number.isInteger(clip)||!Number.isInteger(cut)||clip<1||clip>project.settings.quantity||cut<1||cut>4||scope!==clip+':'+cut)throw Error('Use the current product actual clip/CUT map.');
 const bytes=await readFile(original),ext=format(bytes);if(!ext)throw Error('Use actual PNG, JPEG or WebP CUT bytes.');project.naming.frameFormats[scope]=ext;
 frames[scope]=bytes;args.frames.push({clip,cut,format:ext,sha256:hash(bytes)});
}
if(project.output)for(const {clip,cut,sha256} of args.frames){
 const saved=project.output.clips[clip-1]?.cuts[cut-1]?.frame;
 if(/^(?:asset:|host-file:sha256:)/.test(saved||'')&&!saved.endsWith(sha256))throw Error('The actual Clip '+clip+' CUT '+cut+' does not match its verified receipt.');
}
project.assetManifest=syncAssetManifest(project,args);
for(const [role,bytes] of Object.entries(references)){
 const target=path.join(dir,referenceFilename(project,role));await writeFile(target,bytes);files.sourceFiles[role]??=input[role];files[role]=target;
 if(role==='product'&&files.chatFiles?.product?.sourcePath&&path.resolve(files.chatFiles.product.sourcePath)===path.resolve(input.product))files.chatFiles.product.sourcePath=target;
}
for(const {clip,cut} of args.frames){
 const scope=clip+':'+cut,original=input.frames[scope],bytes=frames[scope];
 const names=clipFilenames(project,clip,cut),target=path.join(dir,names.cut);await writeFile(target,bytes);files.sourceFrames[scope]??=original;files.frames[scope]=target;
 if(cut===1){const first=path.join(dir,names.firstFrame);await writeFile(first,bytes);files.firstFrames[String(clip)]=first;}
 if(files.chatFiles?.frames?.[scope]?.sourcePath&&path.resolve(files.chatFiles.frames[scope].sourcePath)===path.resolve(original))files.chatFiles.frames[scope].sourcePath=target;
}
const filesPath=path.join(dir,'named-files.json'),argumentsPath=path.join(dir,'naming-arguments.json');await writeFile(filesPath,JSON.stringify(files,null,2)+'\n');await writeFile(argumentsPath,JSON.stringify(args,null,2)+'\n');
console.log(JSON.stringify({projectId:project.id,prefix:project.assetManifest.prefix,files:filesPath,namingArguments:argumentsPath,referenceFiles:Object.fromEntries(['product','avatar','banner'].map(role=>[role,files[role]])),frameCount:args.frames.length}));
