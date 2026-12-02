import { createHash } from 'node:crypto';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { fileURLToPath } from 'node:url';
import { launchStoryboardBrowser } from './png-browser.mjs';

const pngSignature = Buffer.from([137,80,78,71,13,10,26,10]);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');

export async function prepareShopeeClipGrid(project, clip, imagePath, files, outputDirectory, sharedPage) {
 const scope = project?.entrySource?.batch;
 if (project?.entrySource?.mode !== 'shopee-link' || !scope?.batchId || !Number.isInteger(scope.position) ||
     scope.position < 1 || !/^[a-z0-9-]+$/i.test(project.id ?? '') || project.stage !== 'ready') {
  throw Error('Use an existing, ready Shopee batch project for split-grid generation.');
 }
 if (![1,2].includes(project.settings?.quantity) || !Number.isInteger(clip) || clip < 1 || clip > project.settings.quantity) {
  throw Error('The Clip must be part of the confirmed video settings.');
 }
 const hasFile = cut => Boolean(files.frames?.[clip + ':' + cut] || files.chatFiles?.frames?.[clip + ':' + cut]?.file);
 const missing = [1,2,3,4].filter(cut => !hasFile(cut));
 if (!missing.length) return { files, tiles: [], splitMs: 0 };
 const input = await stat(imagePath);
 if (!input.isFile() || input.size > 20 * 1024 * 1024) throw Error('Use the actual generated grid PNG, up to 20 MB.');
 const image = await readFile(imagePath);
 if (!image.subarray(0,8).equals(pngSignature)) throw Error('The saved four-panel grid must be a PNG.');
 const start = performance.now();
 const browser = sharedPage ? null : await launchStoryboardBrowser();
 let extracted;
 try {
  const page = sharedPage ?? await browser.newPage();
  extracted = await page.evaluate(async ({source, missing}) => {
   const image = new Image();
   image.src = source;
   await image.decode();
   const {naturalWidth: width, naturalHeight: height} = image;
   // A native portrait grid may be odd-sized (for example, 941 px).
   // Drop only the middle row or column to keep both sides equal.
   const columnWidth = Math.floor(width / 2), rowHeight = Math.floor(height / 2);
   const units = Math.floor(Math.min(columnWidth / 9, rowHeight / 16));
   if (units < 20 || width * height > 30000000) {
    throw Error('Use a sufficiently large, centered 2 by 2 grid with equal panel sizes.');
   }
   const canvas = document.createElement('canvas');
   canvas.width = units * 9;
   canvas.height = units * 16;
   const padX = Math.floor((columnWidth - canvas.width) / 2);
   const padY = Math.floor((rowHeight - canvas.height) / 2);
   const context = canvas.getContext('2d');
   const tiles = missing.map(cut => {
    const x = (cut % 2 === 0 ? width - columnWidth : 0) + padX;
    const y = (cut > 2 ? height - rowHeight : 0) + padY;
    context.clearRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, x, y, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height);
    return {cut, x, y, base64:canvas.toDataURL('image/png').split(',')[1]};
   });
   return {width:canvas.width,height:canvas.height,tiles};
  }, {source:'data:image/png;base64,' + image.toString('base64'), missing});
 } finally { await browser?.close(); }
 const frames = { ...files.frames };
 const dir = path.resolve(outputDirectory, project.id, 'clip-' + clip, digest(image));
 const tiles = extracted.tiles.map(({cut, x, y, base64}) => {
  const png = Buffer.from(base64, 'base64');
  if (!png.subarray(0,8).equals(pngSignature)) throw Error('Grid splitting did not produce PNG pixels.');
  const file = path.join(dir, 'CUT-' + cut + '.png');
  return {clip,cut,x,y,width:extracted.width,height:extracted.height,file,sha256:digest(png),png};
 });
 if (new Set(tiles.map(tile => tile.sha256)).size !== tiles.length) throw Error('The generated grid contains duplicate CUTs.');
 await mkdir(dir,{recursive:true});
 for (const tile of tiles) {
  await writeFile(tile.file,tile.png);
  frames[clip + ':' + tile.cut] = tile.file;
 }
 return {files:{...files,frames}, tiles:tiles.map(({png,...tile})=>tile), splitMs:Math.round(performance.now()-start)};
}

// Both grids belong to the same saved product. Each successful clip still
// produces its own verified receipt; a bad grid cannot discard the other clip.
export async function prepareShopeeClipGrids(project, jobs, files, outputDirectory) {
 if (!Array.isArray(jobs) || jobs.length<1 || jobs.length>2 ||
     new Set(jobs.map(job=>job?.clip)).size!==jobs.length ||
     jobs.some(job=>![1,2].includes(job?.clip) || typeof job.path!=='string')) {
  throw Error('Supply one actual grid PNG path per distinct clip.');
 }
 let browser, page;
 const clips=[];
 try {
  for (const {clip,path:input} of jobs) {
   try {
    if (!page && [1,2,3,4].some(cut=>!files.frames?.[clip+':'+cut] && !files.chatFiles?.frames?.[clip+':'+cut]?.file)) {
     browser ??= await launchStoryboardBrowser();
     page = await browser.newPage();
    }
    const result=await prepareShopeeClipGrid(project,clip,input,files,outputDirectory,page);
    files=result.files;
    clips.push({clip,tiles:result.tiles,splitMs:result.splitMs});
   } catch (error) {
    clips.push({clip,error:error.message});
   }
  }
 } finally { await browser?.close(); }
 return {files,clips};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
 const args=process.argv.slice(2);
 if (args[0]==='--clips') {
  const [,projectPath,jobsPath,mapPath,outputDirectory,outputMap]=args;
  if (!outputMap||path.resolve(mapPath)===path.resolve(outputMap)) throw Error('Use --clips <ready-project.json> <clip-grids.json> <files.json> <internal-directory> <new-files.json>.');
  const [project,jobs,files]=await Promise.all([projectPath,jobsPath,mapPath].map(async file=>JSON.parse(await readFile(file,'utf8'))));
  const start=performance.now();
  const result=await prepareShopeeClipGrids(project,jobs,files,outputDirectory);
  await writeFile(outputMap,JSON.stringify(result.files,null,2),{flag:'wx'});
  console.log(JSON.stringify({fileMap:path.resolve(outputMap),clips:result.clips,splitMs:Math.round(performance.now()-start)}));
 } else {
 const [projectPath, clip, imagePath, mapPath, outputDirectory, outputMap] = args;
 if (!outputMap || path.resolve(mapPath) === path.resolve(outputMap)) {
  throw Error('Usage: node prepare-shopee-grid.mjs <ready-project.json> <clip> <grid.png> <files.json> <internal-directory> <new-files.json>');
 }
 const project = JSON.parse(await readFile(projectPath,'utf8'));
 const files = JSON.parse(await readFile(mapPath,'utf8'));
 const result = await prepareShopeeClipGrid(project,Number(clip),imagePath,files,outputDirectory);
 await writeFile(outputMap,JSON.stringify(result.files,null,2),{flag:'wx'});
 console.log(JSON.stringify({fileMap:path.resolve(outputMap),tiles:result.tiles,splitMs:result.splitMs}));
 }
}
