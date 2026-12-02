import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { launchStoryboardBrowser } from './png-browser.mjs';

const [manifestPath, cleanPath] = process.argv.slice(2);
if(!manifestPath||!cleanPath)throw Error('Usage: node prepare-shopee-production-assets.mjs <delivery.json> <verified-clean.png|--clean-original>');
const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
const canonical=manifest.references?.find(file=>file.role==='product');
if(manifest.imageDeliveryFormat!=='png'||!manifest.assetManifest||!canonical)throw Error('Use the verified, current PNG delivery manifest.');
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const original=await readFile(canonical.path);
const originalSha256=sha256(original);
if(originalSha256!==manifest.assetManifest.references.product.sha256)throw Error('Product bytes do not match the approved project.');
const method=cleanPath==='--clean-original'?'clean-original':'redrawn';
const bytes=method==='clean-original'?original:await readFile(cleanPath);
const signature=Buffer.from([137,80,78,71,13,10,26,10]);
if(bytes.length<24||!bytes.subarray(0,8).equals(signature)||bytes.subarray(12,16).toString()!=='IHDR'){
 throw Error('Use an actual PNG of the confirmed product.');
}
const pixels=bytes.readUInt32BE(16)*bytes.readUInt32BE(20);
if(!pixels||pixels>30000000||bytes.length>20*1024*1024)throw Error('CLEAN PNG exceeds the supported image dimensions or file size.');
if(method==='redrawn'){
 const browser=await launchStoryboardBrowser();
 try{
  const page=await browser.newPage();
  await page.evaluate(async data=>{const image=new Image();image.src=data;await image.decode();},'data:image/png;base64,'+bytes.toString('base64'));
 }finally{await browser.close();}
}
const dir=path.dirname(manifestPath);
if(method==='redrawn')await writeFile(path.join(dir,'clean-product.png'),bytes);
const record={projectId:manifest.projectId,revision:manifest.revision,method,originalSha256,cleanSha256:sha256(bytes)};
await writeFile(path.join(dir,'batch-production.json'),JSON.stringify(record,null,2)+'\n');
console.log(JSON.stringify(record));
