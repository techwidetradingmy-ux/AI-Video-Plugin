// Render local canonical HTML only. A missing Playwright browser download is not a PNG omission.
import {createRequire} from 'node:module';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
const exec=promisify(execFile);
const PORTABLE='@sparticuz/chromium@153.0.0',PLAYWRIGHT='playwright-core@1.65.0';
const prefix=path.join(tmpdir(),'myvi-png-runtime-153-node'+process.versions.node.split('.')[0]+'-'+process.arch);
const requireHere=createRequire(import.meta.url),requireExecution=createRequire(path.join(process.cwd(),'package.json')),requireCache=createRequire(path.join(prefix,'package.json'));
async function available(name){for(const load of [requireHere,requireExecution,requireCache])try{return await import(pathToFileURL(load.resolve(name)).href);}catch{}return null;}
async function provision(packages){
 await mkdir(prefix,{recursive:true});
 // Windows installs npm as a command wrapper. Invoke its JS entry point
 // with Node so that package and cache paths never go through cmd.exe.
 const npmCli=process.platform==='win32'
  ? (path.basename(process.env.npm_execpath??'')==='npm-cli.js'
    ? process.env.npm_execpath
    : path.join(path.dirname(process.execPath),'node_modules','npm','bin','npm-cli.js'))
  : undefined;
 const args=['install','--prefix',prefix,'--no-save','--package-lock=false','--ignore-scripts','--no-audit','--no-fund',...packages];
 try{await exec(npmCli?process.execPath:'npm',npmCli?[npmCli,...args]:args,{timeout:120000,maxBuffer:1024*1024,windowsHide:true,env:{...process.env,PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD:'1'}});}
 catch{throw Error('PNG export is pending: the local browser runtime could not be installed. Keep the existing HTML and CUTs; do not repeat analysis, settings or image generation.');}
}
export async function chooseBrowser(chromium,portable,platform=process.platform,portableOnly=false){
 if(!portableOnly)for(const options of [{},{channel:'msedge'},{channel:'chrome'}])try{return await chromium.launch({headless:true,timeout:10000,...options});}catch{}
 if(platform==='linux')return portable(chromium);
 throw Error('PNG export is pending: no usable local Chromium browser is available. Keep the existing HTML and CUTs.');
}
export async function launchStoryboardBrowser(){
 let module=await available('playwright')||await available('playwright-core');
 if(!module&&['linux','win32'].includes(process.platform)){
  await provision(process.platform==='linux'?[PLAYWRIGHT,PORTABLE]:[PLAYWRIGHT]);
  module=await available('playwright-core');
 }
 const chromium=module?.chromium||module?.default?.chromium;
 if(!chromium)throw Error('PNG export is pending: Playwright is unavailable in this execution environment. Keep the existing HTML and CUTs.');
 return chooseBrowser(chromium,async chromium=>{
  let portable=await available('@sparticuz/chromium');
  if(!portable){await provision([PLAYWRIGHT,PORTABLE]);portable=await available('@sparticuz/chromium');}
  const runtime=portable?.default;if(!runtime?.executablePath)throw Error('The packaged PNG browser runtime is unavailable.');
  try{return await chromium.launch({headless:true,timeout:30000,executablePath:await runtime.executablePath(),args:runtime.args});}
  catch{throw Error('PNG export is pending: the packaged browser could not start in this host. Keep the existing HTML and CUTs; do not claim a complete five-file delivery.');}
 },process.platform,process.env.MYVI_PNG_BROWSER==='portable');
}
