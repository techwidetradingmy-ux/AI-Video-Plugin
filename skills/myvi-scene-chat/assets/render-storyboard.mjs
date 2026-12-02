// Export the existing HTML, photographs and CSS. No image generation or new template.
import {readFile,writeFile} from 'node:fs/promises';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {launchStoryboardBrowser} from './png-browser.mjs';
import path from 'node:path';
import {attachmentHref,verifyDelivery} from './verify-delivery.mjs';
import {workPublicationPlan} from './work-publication.mjs';

export async function renderStoryboard(manifestPath){
 const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
 await verifyDelivery(manifestPath,manifest.reply,{allowPendingPng:true});
 const pngPath=manifest.assetManifest?path.join(path.dirname(manifest.storyboard),manifest.assetManifest.storyboard.png):manifest.storyboard.replace(/\.html$/i,manifest.namingVersion===1?'.png':'-Board.png');
 if(pngPath===manifest.storyboard)throw Error('Use the existing canonical HTML delivery.');
 const html=await readFile(manifest.storyboard),sourceHash=createHash('sha256').update(html).digest('hex');
 const browser=await launchStoryboardBrowser();
 let png;
 try{
  const page=await browser.newPage({viewport:{width:1280,height:1000},deviceScaleFactor:1});
  // Canonical files embed their photos; export never depends on external image URLs.
  await page.route('**/*',route=>/^(file|data|blob):/.test(route.request().url())?route.continue():route.abort());
  await page.goto(pathToFileURL(path.resolve(manifest.storyboard)).href,{waitUntil:'load'});
  await page.evaluate(async expected=>{
   await document.fonts.ready;
   const cuts=[...document.querySelectorAll('.sb-cut')],photos=[...document.querySelectorAll('.sb-photo>img')];
   if(![4,8].includes(cuts.length)||photos.length!==cuts.length||(expected&&cuts.length!==expected))throw Error('Every existing CUT needs its actual photograph before exporting the board.');
   await Promise.all(photos.map(p=>p.decode()));
   if(photos.some(p=>!p.naturalWidth))throw Error('A CUT photograph could not be decoded.');
  },manifest.cutCount);
  // Hide interactive controls only in the export page. Leave the HTML file/CSS intact.
  await page.addStyleTag({content:'[data-export-ignore],dialog{display:none!important}'});
  png=await page.locator('#content').screenshot({type:'png',animations:'disabled'});
 }finally{await browser.close();}
 if(createHash('sha256').update(await readFile(manifest.storyboard)).digest('hex')!==sourceHash)throw Error('The HTML changed during export. Rerun this export on the current file.');
 await writeFile(pngPath,png);
 manifest.storyboardPng=pngPath;manifest.pngRequired=true;manifest.pngPending=false;
 manifest.pngSourceHtmlSha256=sourceHash;manifest.pngSha256=createHash('sha256').update(png).digest('hex');
 manifest.attachments=(manifest.attachments||[]).filter(f=>f.role!=='storyboard-png');
 manifest.attachments.push({role:'storyboard-png',path:pngPath,filename:path.basename(pngPath),mimeType:'image/png'});
 let reply=await readFile(manifest.reply,'utf8');
 reply=reply.replace(/\n!\[Storyboard\]\(<[^\n]+>\)\n?/g,'\n').replace(/\n\[Download storyboard PNG\]\(<[^\n]+>\)\n?/g,'\n');
 reply+='\n![Storyboard](<'+attachmentHref(pngPath)+'>)\n\n[Download storyboard PNG](<'+attachmentHref(pngPath)+'>)\n';
 manifest.canonicalReplySha256=createHash('sha256').update(reply.replaceAll('\r\n','\n')).digest('hex');
 delete manifest.workPublication;
 await writeFile(manifest.reply,reply);await writeFile(manifestPath,JSON.stringify(manifest,null,2));
 await verifyDelivery(manifestPath,manifest.reply);
 manifest.workPublication=await workPublicationPlan(manifest);
 await writeFile(manifestPath,JSON.stringify(manifest,null,2));
 return {projectId:manifest.projectId,revision:manifest.revision,png:pngPath,pngSourceHtmlSha256:sourceHash,complete:true};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [manifestPath]=process.argv.slice(2);if(!manifestPath)throw Error('Usage: node render-storyboard.mjs <delivery.json>');
 console.log(JSON.stringify(await renderStoryboard(manifestPath)));
}
