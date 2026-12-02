// Work execution measurements for Shopee batches. The journal stays in the
// batch workspace and is never included in a product export or the ZIP.
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const [workspace, operation, stage, position, clip = '0'] = process.argv.slice(2);
const stages = new Set(['lookup','references','grid','fallback','binding','delivery','package']);
if (!workspace || !['start','end','report'].includes(operation)) throw Error('Use <workspace> <start|end> <stage> <position> [clip], or <workspace> report.');
const journal = path.resolve(workspace,'batch-timing.jsonl');

if (operation==='report') {
 const rows=(await readFile(journal,'utf8')).trim().split('\n').filter(Boolean).map(line=>JSON.parse(line));
 const active=new Map(), intervals=[];
 for (const row of rows) {
  const key=[row.stage,row.position,row.clip].join(':');
  if(row.operation==='start') {active.set(key,row);continue;}
  const start=active.get(key);
  if(!start||row.at<start.at)continue;
  active.delete(key);
  intervals.push({stage:row.stage,position:row.position,clip:row.clip,ms:row.at-start.at});
 }
 const totals={};
 for (const {stage,ms} of intervals) totals[stage]=(totals[stage]??0)+ms;
 console.log(JSON.stringify({intervals,totals,incomplete:[...active.keys()]}));
} else {
 if (!stages.has(stage)||!/^(?:[1-9]|[1-4][0-9]|50|0)$/.test(position??'')||!/^[012]$/.test(clip)||
     (stage==='package')!==(position==='0')) throw Error('Use a known stage and its actual product position and clip.');
 await mkdir(path.dirname(journal),{recursive:true});
 await appendFile(journal,JSON.stringify({operation,stage,position:Number(position),clip:Number(clip),at:Date.now()})+'\n');
}
