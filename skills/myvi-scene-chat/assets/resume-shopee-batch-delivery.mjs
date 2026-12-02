import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { performance } from 'node:perf_hooks';
import { renderStoryboard } from './render-storyboard.mjs';
import { verifyDelivery } from './verify-delivery.mjs';

const run = promisify(execFile);
const json = async file => JSON.parse(await readFile(file,'utf8'));
const pendingName = 'batch-export-checkpoint.json';

async function optionalJson(file) {
 try { return await json(file); }
 catch (error) {
  if (error.code==='ENOENT' || error instanceof SyntaxError) return null;
  throw error;
 }
}

async function writeJson(file,value) {
 const scratch=file+'.'+randomUUID()+'.tmp';
 await writeFile(scratch,JSON.stringify(value,null,2),{flag:'wx'});
 await rename(scratch,file);
}

async function checkedManifest(file,scope,{pending=false}={}) {
 const manifest=await optionalJson(file);
 if (!manifest) return null;
 if (manifest.projectId!==scope.projectId || manifest.revision!==scope.revision ||
     manifest.cutCount!==scope.cutCount) throw Error('Use a separate delivery directory for a different batch product or revision.');
 if (!manifest.pngRequired || manifest.imageDeliveryFormat!=='png' || !manifest.assetManifest ||
     Boolean(manifest.pngPending)!==pending) return null;
 try { await verifyDelivery(file,manifest.reply,{allowPendingPng:pending}); }
 catch { return null; }
 return manifest;
}

export async function resumeShopeeBatchDelivery(projectFile,outputDirectory,files,{prepareOnly=false}={}) {
 const started=performance.now();
 const project=await json(projectFile), batch=project.entrySource?.batch, clips=project.output?.clips;
 if (project.stage!=='delivered' || project.entrySource?.mode!=='shopee-link' ||
     !batch?.batchId || !Number.isInteger(batch.position) || batch.position<1 || !project.id ||
     !Number.isInteger(project.revision) || !Array.isArray(clips) || ![1,2].includes(clips.length) ||
     !clips.every(clip=>clip.cuts?.length===4) || !project.assetManifest) {
  throw Error('Export an existing Shopee batch project with its verified, bound CUTs.');
 }
 const scope={batchId:batch.batchId,position:batch.position,projectId:project.id,revision:project.revision,cutCount:clips.length*4};
 const output=path.resolve(outputDirectory), published=path.join(output,'delivery.json');
 const checkpointPath=path.join(output,pendingName);
 const checkpoint=await optionalJson(checkpointPath);
 if (checkpoint && Object.keys(scope).some(key=>scope[key]!==checkpoint.scope?.[key])) {
  throw Error('This delivery directory belongs to a different batch product or revision.');
 }
 const finish=(status,other={})=>({status,...scope,...other,elapsedMs:Math.round(performance.now()-started)});
 if (await checkedManifest(published,scope)) return finish('complete_reused',{manifest:published});

 // Reuse the canonical HTML and original reply as immutable inputs. The PNG
 // renderer can update its own reply and manifest without touching them.
 let prepared=checkpoint?.prepared;
 let pending=prepared ? await checkedManifest(prepared,scope,{pending:true}) : null;
 const resumed=Boolean(pending);
 if (!pending) {
  await mkdir(output,{recursive:true});
  const work=await mkdtemp(path.join(output,'.batch-export-'));
  await run(process.execPath,[fileURLToPath(new URL('./create-delivery.mjs',import.meta.url)),projectFile,work,files],{
   maxBuffer:1024*1024,windowsHide:true,
  });
  prepared=path.join(work,'delivery.json');
  pending=await checkedManifest(prepared,scope,{pending:true});
  if (!pending) throw Error('Could not verify the existing HTML, references and CUTs before rendering.');
  await writeJson(checkpointPath,{scope,prepared});
 }
 if (prepareOnly) return finish('html_ready',{checkpoint:checkpointPath,storyboard:pending.storyboard});

 const renderInput=path.join(path.dirname(prepared),'render-delivery.json');
 const renderReply=path.join(path.dirname(prepared),'render-reply.md');
 let verified=await checkedManifest(renderInput,scope);
 const renderReused=Boolean(verified);
 if (!verified) {
  await writeFile(renderReply,await readFile(pending.reply));
  await writeJson(renderInput,{...pending,reply:renderReply});
  await renderStoryboard(renderInput);
  verified=await checkedManifest(renderInput,scope);
  if (!verified) throw Error('PNG verification failed. Resume export from the saved HTML and CUTs.');
 }
 await writeJson(published,verified);
 return finish(renderReused?'render_reused':resumed?'rendered_existing_html':'built_and_rendered',{manifest:published,storyboard:verified.storyboard,png:verified.storyboardPng});
}

if (process.argv[1] && path.resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
 const [project,output,files,flag]=process.argv.slice(2);
 if (!project || !output || !files || flag && flag!=='--prepare-only') {
  throw Error('Use <delivered-project.json> <delivery-directory> <existing-files.json> [--prepare-only].');
 }
 console.log(JSON.stringify(await resumeShopeeBatchDelivery(project,output,files,{prepareOnly:flag==='--prepare-only'})));
}

