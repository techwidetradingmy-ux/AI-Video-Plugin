import {readFile,writeFile} from 'node:fs/promises';
import {makeDeliverables,assertDeliveryPrompts} from './engine.mjs';
import {storyboardHtml} from './storyboard-html.mjs';
const [projectPath,outputPath]=process.argv.slice(2);
if(!projectPath||!outputPath)throw Error('Usage: node scripts/export-storyboard.mjs <project.json> <output.html>');
const project=JSON.parse(await readFile(projectPath,'utf8'));
const templates=JSON.parse(await readFile(new URL('./variable-templates.json',import.meta.url),'utf8'));
if(project.assetManifest){
 if(project.stage!=='delivered')throw Error('Complete the CUTs for this version first.');
 assertDeliveryPrompts(templates,project);
}else project.output=makeDeliverables(templates,project,{clips:project.output.clips});
const engine=(await readFile(new URL('./engine.mjs',import.meta.url),'utf8')).replaceAll('export function','function');
const editor=(await readFile(new URL('./storyboard.js',import.meta.url),'utf8')).replaceAll('export function','function');
const html=storyboardHtml(project,templates,engine,editor);
await writeFile(outputPath,html);
console.log('Saved editable storyboard: '+outputPath);
