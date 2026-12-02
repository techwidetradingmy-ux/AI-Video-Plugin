import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
export function attachmentHref(file){const value=file.replaceAll('\\','/');return /^\/(?:mnt\/data|workspace)\//.test(value)?'sandbox:'+value:value;}
export async function verifyDelivery(manifestPath,replyPath,{allowPendingPng=false}={}){
if(!manifestPath||!replyPath)throw Error('Usage: node verify-delivery.mjs <delivery.json> <candidate-final-reply.md>');
const manifest=JSON.parse(await readFile(manifestPath,'utf8'));
const normalize=text=>text.replaceAll('\r\n','\n');
const [canonical,candidate]=await Promise.all([readFile(manifest.reply,'utf8'),readFile(replyPath,'utf8')]);
const expected=normalize(canonical),actual=normalize(candidate);
if(manifest.canonicalReplySha256&&createHash('sha256').update(expected).digest('hex')!==manifest.canonicalReplySha256)throw Error('The canonical reply was changed after building. Rebuild from the current saved project before checking the final reply.');
if(/```(?:html|htm|xml)\b/i.test(actual))throw Error('Keep the storyboard in the editable component and HTML download; do not add an HTML source code block.');
if(/https:\/\/chatgpt\.com\/library(?:[/?#]|\b)/i.test(actual))throw Error('Library navigation pages are not direct downloadable attachments. Use the verified files from delivery.json.');
if(/data:image\/[a-z0-9.+-]+;base64,/i.test(actual))throw Error('Image Base64 must remain in the HTML file, not in the chat reply.');
const promptBlocks=text=>[...text.matchAll(/```(?:text|plaintext)\n([\s\S]*?)\n```/g)].map(m=>m[1]);
const expectedBlocks=promptBlocks(expected),actualBlocks=promptBlocks(actual);
if(expectedBlocks.length!==2||actualBlocks.length!==2||actualBlocks.some((block,i)=>block!==expectedBlocks[i]))throw Error('Include both full exact Image and Video Prompt code blocks from reply.md.');
const files=[...(manifest.references||[]),{role:'storyboard',path:manifest.storyboard}];
if(files.length!==4||!['avatar','product','banner'].every(role=>files.some(file=>file.role===role)))throw Error('The delivery manifest must identify all three originals and the HTML copy.');
const assets=manifest.assetManifest;
if(manifest.imageDeliveryFormat==='png'){
 const signature=Buffer.from([137,80,78,71,13,10,26,10]);
 for(const file of [...(manifest.references||[]),...(manifest.frameFiles||[]),...(manifest.firstFrames||[])]){
  if(path.extname(file.path)!=='.png'||!(await readFile(file.path)).subarray(0,8).equals(signature))throw Error('The '+file.filename+' attachment must contain actual PNG image bytes.');
 }
}
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
if(assets){
 if(assets.projectId!==manifest.projectId||assets.revision!==manifest.revision||assets.flow?.stale.length)throw Error('Use the current, verified delivery version.');
 const tag=role=>'@'+(assets.flow?.names[role]??assets.references[role].filename);
 const references=['product','avatar','banner'].map(tag).join(' ');
 const section=block=>block.match(/\nReferences\n([\s\S]*?)\n+Reference Use\n/)?.[1];
 const [images,videos]=actualBlocks.map(block=>block.split('\n---\n'));
 const plans=Object.values(assets.firstFrames);
 if(images.length!==plans.length||videos.length!==plans.length)throw Error('The Image and Video Prompts must correspond to every planned Clip.');
 for(const [i,plan] of plans.entries()){
  const first=assets.flow?.names['firstFrame:'+plan.clip]??plan.filename;
  if(plan.clip!==i+1||!images[i].startsWith('Rename: '+first.slice(0,first.lastIndexOf('.'))+'\n')||section(images[i])!==references||section(videos[i])!==['<FIRST_FRAME> @'+first,'<IMAGE_REF_0> '+tag('avatar'),'<IMAGE_REF_1> '+tag('product'),'<IMAGE_REF_2> '+tag('banner')].join('\n'))throw Error('Clip '+(i+1)+' references do not match the current materials and Image Prompt output.');
 }
 for(const file of [...(manifest.frameFiles||[]),...(manifest.firstFrames||[])]){
  const record=file.cut?assets.cuts[file.clip+':'+file.cut]:assets.firstFrames[file.clip];
  const digest=record?.sha256??record?.cutAlias;
  if(!record||path.basename(file.path)!==record.filename||digest&&sha(await readFile(file.path))!==digest)throw Error('Clip '+file.clip+' file does not match its recorded version.');
 }
}
if(manifest.pngRequired&&!allowPendingPng){
 if(!manifest.storyboardPng||manifest.pngPending)throw Error('Render the storyboard PNG from the existing HTML before final delivery.');
 const html=await readFile(manifest.storyboard),png=await readFile(manifest.storyboardPng);
 if(createHash('sha256').update(html).digest('hex')!==manifest.pngSourceHtmlSha256||createHash('sha256').update(png).digest('hex')!==manifest.pngSha256||!png.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))throw Error('Storyboard PNG does not match the current HTML. Render it again from that same file.');
 const preview='![Storyboard](<'+attachmentHref(manifest.storyboardPng)+'>)',download='[Download storyboard PNG](<'+attachmentHref(manifest.storyboardPng)+'>)';
 if(actual.split(preview).length!==2||!actual.includes(download))throw Error('Include one inline storyboard PNG and its download link from reply.md, not only a file card.');
 files.push({role:'storyboard-png',path:manifest.storyboardPng});
}
for(const file of files){
 const bytes=await readFile(file.path);if(!bytes.length)throw Error('The '+file.role+' attachment is empty.');
 if(assets){
  const record=assets.references[file.role];
  const filename=record?.filename??(file.role==='storyboard'?assets.storyboard.html:assets.storyboard.png);
  const digest=record?.sha256??(file.role==='storyboard'?manifest.storyboardSha256:undefined);
  if(path.basename(file.path)!==filename||digest&&sha(bytes)!==digest)throw Error('The '+file.role+' attachment differs from the recorded delivery version.');
 }
 const target=file.path.replaceAll('\\','/');
 const targets=[target,...(target.startsWith('/')?['sandbox:'+target]:[])];
 const found=targets.some(value=>[value,encodeURI(value)].some(href=>actual.includes('](<'+href+'>)')||actual.includes(']('+href+')')));
 if(!found)throw Error('Missing direct '+file.role+' attachment link. Copy its actual path from delivery.json; do not invent a host URL.');
}
return {verified:true,projectId:manifest.projectId,revision:manifest.revision,files:files.map(file=>file.role),promptCodeBlocks:2,attachmentHostDownloadVerified:false,editorHostRenderingVerified:false};
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const [manifestPath,replyPath]=process.argv.slice(2);console.log(JSON.stringify(await verifyDelivery(manifestPath,replyPath)));}

