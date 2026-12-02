import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {downloadShopeeImage} from './shopee-source.mjs';
const [input,output]=process.argv.slice(2);
if(!input||!output)throw Error('Usage: download-shopee-product.mjs <source.json> <output-directory>');
const raw=JSON.parse(await readFile(input,'utf8')),source=raw.structuredContent?.source||raw.source||raw;
if(source.status!=='extracted'||source.requiresVariantChoice||!source.product?.images?.length||!/^[a-f0-9-]{36}$/.test(source.sourceId))throw Error('Use an actual successful Shopee source with its variant resolved.');
const expectedSha256=source.productImageSha256;
const dir=path.resolve(output);await mkdir(dir,{recursive:true});
const manifest=path.join(dir,'shopee-reference-source.json');let existing;
try{existing=JSON.parse(await readFile(manifest,'utf8'));}catch{}
if(existing?.sourceId===source.sourceId&&existing.productImageUrl===source.product.images[0]&&(!expectedSha256||existing.productSha256===expectedSha256)){
 try{const bytes=await readFile(existing.productPath);if(createHash('sha256').update(bytes).digest('hex')===existing.productSha256){console.log(JSON.stringify(existing));process.exit(0);}}catch{}
}
const {bytes,type}=await downloadShopeeImage(source.product.images[0]);
const productSha256=createHash('sha256').update(bytes).digest('hex');
if(expectedSha256&&productSha256!==expectedSha256)throw Error('The Shopee image changed after verification. Stop before preparing references.');
const productPath=path.join(dir,'Shopee-Product-'+source.sourceId+'.'+type);await writeFile(productPath,bytes);
const result={sourceId:source.sourceId,sourceUrl:source.sourceUrl,productImageUrl:source.product.images[0],productPath,productFilename:path.basename(productPath),productSha256,referenceOrigins:{product:'Shopee listing original',avatar:'AI-generated presenter',banner:'AI-generated banner'}};
await writeFile(manifest,JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify(result));
