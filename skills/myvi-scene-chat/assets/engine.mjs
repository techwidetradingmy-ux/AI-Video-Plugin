// Templates are compiled from the supplied files. Replacement happens in one pass.
export function render(template, values) {
  const names = [...template.matchAll(/\{\{([A-Z0-9_]+)\}\}/g)].map(m => m[1]);
  for (const name of names) if (typeof values[name] !== 'string' || (!values[name].trim() && name !== 'FULL_DIALOGUE')) throw Error('Missing variable: ' + name);
  for (const name of Object.keys(values)) if (!names.includes(name)) throw Error('Unknown variable: ' + name);
  return template.replace(/\{\{([A-Z0-9_]+)\}\}/g, (_, key) => values[key]);
}

export function compileTemplates(image, video) {
  // Keep original line endings and all literal text outside approved variable spans.
  let i = image.replace('P0053-HTBS21-V1-01-First-Frame', '{{RENAME}}')
    .replace('@filename @filename2 @filename3', '{{REFERENCES}}')
    .replaceAll('One selected 200g DAIM retail bag with its reference-defined individual pieces.', '{{PRODUCT_DESCRIPTION}}')
    .replace('One adult Malay female presenter, dusty-rose hijab, cream blouse, black trousers,', '{{PRESENTER_DESCRIPTION}}')
    .replace('food-safe support', '{{SUPPORT_DESCRIPTION}}')
    .replace('every food close-up', 'every {{DETAIL_SUBJECT}} close-up')
    .replace('Large cartons stay supported at the boot; show one sample unit in her hands and the sale carton behind.', '{{STOCK_HANDLING}}')
    .replace('Prepared food is a staged serving example, not an extra included accessory.', '{{DEMONSTRATION_CONTEXT}}')
    .replace('utensil contact', '{{CONTACT_DESCRIPTION}}')
    .replace('enlarge the food to fill frame', 'enlarge the {{SCALE_SUBJECT}} to fill frame')
    .replace('raw unsafe consumption', '{{UNSAFE_ACTIONS}}');
  const sections = ['Reference Use','Style / Core Concept','Scene','Camera','Text'];
  let v = video.replace('Floral-Set-Clip-01', '{{RENAME}}').replace('720p', '{{RESOLUTION}}').replace('10 seconds', '{{DURATION}} seconds');
  const newline = video.includes('\r\n') ? '\r\n' : '\n';
  function replaceBody(text, heading, next, key) {
    const start = text.indexOf(heading + newline) + heading.length + newline.length;
    const end = text.indexOf(newline + next, start);
    if (start < heading.length + newline.length || end < 0) throw Error('Template section missing: ' + heading);
    const body = text.slice(start,end);
    const leading = body.match(/^\s*/)[0], trailing = body.match(/\s*$/)[0];
    return text.slice(0,start) + leading + '{{'+key+'}}' + trailing + text.slice(end);
  }
  v = replaceBody(v,'References','Reference Use','REFERENCES');
  for (let n=0;n<sections.length;n++) {
    // Text and negative wording stay literal; their fashion-only phrases are explicit variables.
    if (sections[n] === 'Text') continue;
    v = replaceBody(v,sections[n],sections[n+1],sections[n].toUpperCase().replaceAll(/[^A-Z]+/g,'_'));
  }
  v = v.replace('Preserve physical wall calligraphy.', '{{PHYSICAL_TEXT}}');
  for (let n=1;n<=4;n++) {
    v = v.replace(new RegExp('CUT '+n+' — [^\\r\\n]+'), 'CUT '+n+' — {{CUT_'+n+'_TIME}}');
    for (const f of ['Shot','Lighting','Action','Audio','Dialogue']) {
      const cutStart = v.indexOf('CUT '+n+' —');
      const start = v.indexOf(f+': ',cutStart)+f.length+2;
      let end = v.indexOf(newline,start); if(end<0)end=v.length;
      v = v.slice(0,start)+'{{CUT_'+n+'_'+f.toUpperCase()+'}}'+v.slice(end);
    }
  }
  v = replaceBody(v,'Full Spoken Dialogue','Timing direction, not spoken','FULL_DIALOGUE');
  v = replaceBody(v,'Timing direction, not spoken','Negative Prompt','TIMING');
  return {image:i,video:v};
}

export function productStem(project) {
  if(project.assetManifest)return project.assetManifest.prefix;
  if(project.naming?.version===1)return project.naming.prefix;
  const name = project.analysis.productName || project.analysis.summary || project.references.find(r=>r.role==='product')?.filename || 'Product';
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9]+/g,'_').replace(/^_+|_+$/g,'').toUpperCase().slice(0,100) || 'PRODUCT';
}

// One saved prefix and real image formats drive both prompts and artifact filenames.
export function assetPrefix(value) {
  return String(value||'Product').normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^\p{L}\p{N}]+/gu,'_').replace(/^_+|_+$/g,'').slice(0,64).replace(/_+$/,'')||'Product';
}
export function imageFormat(value) {
  const ext=String(value||'').toLowerCase().replace(/^image\//,'').replace(/^\./,'');
  if(!['png','jpg','jpeg','webp'].includes(ext))throw Error('Use the actual PNG, JPEG or WebP file format.');
  return ext==='jpeg'?'jpg':ext;
}
export function createAssetNaming(analysis) {
  return {version:1,prefix:assetPrefix(analysis.assetName||analysis.productName||analysis.summary),referenceFormats:{},frameFormats:{}};
}
export function referenceFilename(project,role) {
  if(project.assetManifest)return project.assetManifest.references[role].filename;
  const r=project.references.find(r=>r.role===role);if(!r)throw Error('Missing '+role+' reference.');
  if(!project.naming)return r.filename;
  const ext=project.naming.referenceFormats?.[role]||(/\.(png|jpe?g|webp)$/i.exec(r.filename||'')?.[1])||'png';
  return productStem(project)+'_'+role[0].toUpperCase()+role.slice(1)+'.'+imageFormat(ext);
}
export function clipFilenames(project,clip,cut=1) {
  if(project.assetManifest){
    const first=project.assetManifest.firstFrames[clip],frame=project.assetManifest.cuts[clip+':'+cut];
    return {videoStem:first.videoStem,imageStem:first.imageStem,firstFrame:first.filename,cut:frame.filename};
  }
  const number=String(clip).padStart(2,'0'),ext=imageFormat(project.naming?.frameFormats?.[clip+':'+cut]||'png');
  if(!project.naming){const videoStem=productStem(project)+'-Clip-'+number;return {videoStem,imageStem:videoStem+'-First-Frame',firstFrame:videoStem+'-First-Frame.png',cut:videoStem+'-CUT-'+String(cut).padStart(2,'0')+'.'+ext};}
  const videoStem=productStem(project)+'_Clip'+number,imageStem=videoStem+'_FirstFrame',firstExt=imageFormat(project.naming.frameFormats?.[clip+':1']||'png');
  return {videoStem,imageStem,firstFrame:imageStem+'.'+firstExt,cut:videoStem+'_CUT'+String(cut).padStart(2,'0')+'.'+ext};
}
export function applyAssetFormats(project,args) {
  if(!project.naming)throw Error('This saved project retains its existing names. Explicitly select a product short name before renaming it.');
  const next=structuredClone(project.naming);
  for(const role of ['product','avatar','banner'])if(args.referenceFormats?.[role])next.referenceFormats[role]=imageFormat(args.referenceFormats[role]);
  const seen=new Set();for(const f of args.frames||[]){const key=f.clip+':'+f.cut;if(!project.settings||!Number.isInteger(f.clip)||!Number.isInteger(f.cut)||f.clip<1||f.clip>project.settings.quantity||f.cut<1||f.cut>4||seen.has(key))throw Error('Use one actual format for each existing clip/CUT.');seen.add(key);next.frameFormats[key]=imageFormat(f.format);}
  return next;
}

export function assetHash(value) {
  return /^(?:host-file:sha256:|asset:)([a-f0-9]{64})$/.exec(value||'')?.[1];
}

export function assetFilename(value,format) {
  if(typeof value!=='string'||value.trim()!==value||value.length>255||/[\x00-\x1f<>:"/\\|?*@]/.test(value)||!/[^.]\.[a-z0-9]+$/i.test(value))throw Error('Use an exact, supported image filename.');
  if(imageFormat(value.split('.').pop())!==format)throw Error('File format disagrees with the recorded filename '+value+'.');
  return value;
}

export function syncAssetManifest(project,args={}) {
  const previous=project.assetManifest;
  const plain={...project,assetManifest:undefined};
  const roles=['product','avatar','banner'];
  const originals=roles.map(role=>project.references.find(ref=>ref.role===role));
  const sourceNames=roles.map((role,i)=>args.referenceFiles?.[role]?.filename??previous?.references[role]?.sourceFilename??originals[i]?.filename);
  const stems=sourceNames.map((name,i)=>new RegExp('^(.+)_'+roles[i]+'\\.(png|jpe?g|webp)$','i').exec(name||'')?.[1]);
  let prefix=previous?.prefix??productStem(plain);
  if(!previous&&stems[0]&&stems.every(stem=>stem===stems[0])&&assetPrefix(stems[0])===stems[0])prefix=stems[0];
  if(!previous&&prefix===productStem(plain)){
    const size=project.analysis?.productName?.match(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l|mg|oz|pcs)\b/i);
    if(size&&!prefix.toLowerCase().replaceAll('_','').includes((size[1]+size[2]).toLowerCase()))prefix=assetPrefix(prefix+'_'+size[1]+size[2].toUpperCase());
  }
  plain.naming={...project.naming,prefix};
  const references={},cuts={},firstFrames={};
  for(const [i,role] of roles.entries()){
    const ref=originals[i],old=previous?.references[role],incoming=args.referenceFiles?.[role];
    const bound=assetHash(ref?.preview||ref?.assetId),expected=bound??old?.sha256;
    if(expected&&incoming&&expected!==incoming.sha256)throw Error('The actual '+role+' file does not match this project version.');
    const format=imageFormat(project.naming.referenceFormats[role]??sourceNames[i]?.split('.').pop()??'png');
    const filename=assetFilename(stems[i]&&imageFormat(sourceNames[i].split('.').pop())===format?sourceNames[i]:referenceFilename(plain,role),format);
    references[role]={role,filename,format,sourceFilename:sourceNames[i],sha256:incoming?.sha256??expected};
  }
  const updates=new Map((args.frames||[]).map(frame=>[frame.clip+':'+frame.cut,frame]));
  for(let clip=1;clip<=project.settings.quantity;clip++){
    for(let cut=1;cut<=4;cut++){
      const scope=clip+':'+cut,filename=clipFilenames(plain,clip,cut).cut;
      const bound=assetHash(project.output?.clips[clip-1]?.cuts[cut-1]?.frame);
      const input=updates.get(scope),old=previous?.cuts[scope];
      if(bound&&input?.sha256&&bound!==input.sha256)throw Error('Clip '+clip+' CUT '+cut+' does not match its current photo.');
      const pending=project.stage==='ready'||!project.output;
      cuts[scope]={role:'cut',clip,cut,filename,format:imageFormat(filename.split('.').pop()),sha256:bound??input?.sha256??(pending?old?.sha256:undefined)};
    }
    const names=clipFilenames(plain,clip);
    firstFrames[clip]={role:'firstFrame',clip,filename:names.firstFrame,format:cuts[clip+':1'].format,imageStem:names.imageStem,videoStem:names.videoStem,cutAlias:cuts[clip+':1'].sha256};
  }
  const manifest={projectId:project.id,revision:project.revision,prefix,references,cuts,firstFrames,storyboard:{html:prefix+'_Storyboard.html',png:prefix+'_Storyboard.png'},presenter:{asset:references.avatar.sha256,description:project.analysis.presenterDescription}};
  if(previous?.flow){
    manifest.flow=structuredClone(previous.flow);
    const changed=roles.filter(role=>previous.references[role].sha256!==references[role].sha256||previous.references[role].format!==references[role].format);
    const referencesChanged=changed.length>0;
    for(const clip of Object.keys(firstFrames))if(previous.firstFrames[clip]?.cutAlias!==firstFrames[clip].cutAlias||referencesChanged)changed.push('firstFrame:'+clip);
    manifest.flow.stale=[...new Set([...manifest.flow.stale,...changed])];
  }
  return manifest;
}

export function mapFlowAssets(project,flowProject,assets) {
  const manifest=project.assetManifest;
  if(!manifest)throw Error('Record the actual files for this project version before mapping Flow names.');
  if(!flowProject.trim())throw Error('Identify the Flow project that contains these exact asset names.');
  const expected={...manifest.references,...Object.fromEntries(Object.entries(manifest.firstFrames).map(([clip,frame])=>['firstFrame:'+clip,frame]))};
  const names={},seen=new Set();
  for(const {role,clip,filename} of assets){
    const key=role==='firstFrame'?'firstFrame:'+clip:role;
    if(!expected[key]||role!=='firstFrame'&&clip!==undefined||names[key])throw Error('Use one name for each role and matching Clip. Check '+key+'.');
    const format=role==='firstFrame'?imageFormat(filename.split('.').pop()):expected[key].format;
    const name=assetFilename(filename,format);
    const numberedClip=/_Clip[_-]?(\d+)_First_?Frame\./i.exec(name)?.[1];
    if(role==='firstFrame'&&numberedClip&&Number(numberedClip)!==clip)throw Error('Flow First Frame '+name+' does not belong to Clip '+clip+'.');
    if(seen.has(name.toLowerCase()))throw Error('Flow name '+name+' is ambiguous across roles or Clips.');
    seen.add(name.toLowerCase());names[key]=name;
  }
  const missing=Object.keys(expected).filter(key=>!names[key]);
  if(missing.length)throw Error('Missing exact Flow names for '+missing.join(', ')+'.');
  return {project:flowProject.trim(),names,stale:[]};
}

export function assertAssetManifest(project) {
  const m=project.assetManifest;
  if(!m)return;
  if(m.projectId!==project.id||m.revision!==project.revision)throw Error('This material record belongs to another project version.');
  if(m.flow?.stale.length)throw Error('Recheck the current Flow names for '+m.flow.stale.join(', ')+'. The bound materials changed.');
  for(const role of ['product','avatar','banner']){
    const ref=project.references.find(r=>r.role===role),entry=m.references[role];
    if(!ref||entry?.role!==role||entry.sha256!==(assetHash(ref.assetId||ref.preview)??entry.sha256))throw Error('The '+role+' record does not match this project version.');
    assetFilename(entry.filename,entry.format);
    if(m.flow&&!m.flow.names[role])throw Error('Missing the exact Flow name for '+role+'.');
    if(m.flow)assetFilename(m.flow.names[role],entry.format);
  }
  if(m.presenter.asset!==m.references.avatar.sha256||m.presenter.description!==project.analysis.presenterDescription)throw Error('Inspect the current Avatar and update its presenter description.');
  const names=new Set();
  for(let clip=1;clip<=project.settings.quantity;clip++){
    const first=m.firstFrames[clip],cut=m.cuts[clip+':1'];
    if(first?.role!=='firstFrame'||first.clip!==clip||cut?.clip!==clip||cut.cut!==1||first.cutAlias!==cut.sha256||first.format!==cut.format)throw Error('First Frame does not match the Image Prompt output plan for Clip '+clip+'.');
    for(let index=1;index<=4;index++){
      const entry=m.cuts[clip+':'+index],hash=assetHash(project.output?.clips[clip-1]?.cuts[index-1]?.frame);
      if(entry?.role!=='cut'||entry.clip!==clip||entry.cut!==index||hash&&hash!==entry.sha256)throw Error('Clip '+clip+' CUT '+index+' does not belong to this project version.');
    }
    const flowName=m.flow?.names['firstFrame:'+clip];
    if(m.flow&&!flowName)throw Error('Missing the exact Flow First Frame name for Clip '+clip+'.');
    const name=assetFilename(flowName??first.filename,flowName?imageFormat(flowName.split('.').pop()):first.format).toLowerCase();
    if(names.has(name))throw Error('Clip '+clip+' must have its own First Frame.');
    names.add(name);
  }
}

export function assertDeliveryPrompts(templates,project) {
  assertAssetManifest(project);
  if(project.assetManifest){
    for(const entry of Object.values(project.assetManifest.references))if(!entry.sha256)throw Error('Verify the actual '+entry.role+' file for this project version.');
    for(const entry of Object.values(project.assetManifest.cuts))if(!entry.sha256)throw Error('Verify the actual photo for Clip '+entry.clip+' CUT '+entry.cut+'.');
  }
  const plan={clips:project.output.clips};
  const rendered=makeDeliverables(templates,project,plan);
  for(const key of ['imagePrompt','videoPrompt']){
    if(rendered[key]===project.output[key])continue;
    if(key==='videoPrompt'&&project.stage==='delivered'){
      // Re-export the exact archived Omni 1.1 snapshot, not a mixture of versions or edited prompt text.
      // Patch the template's locked line before rendering, never substitute in dynamic dialogue or references.
      const archivedVideo=templates.video.replace(/^Format: Omni 1\.2 Flash,(?= 9:16, \{\{RESOLUTION\}\}, \{\{DURATION\}\} seconds, Quantity 1\r?$)/m,'Format: Omni 1.1 Flash,');
      if(archivedVideo!==templates.video&&makeDeliverables({...templates,video:archivedVideo},project,plan).videoPrompt===project.output.videoPrompt)continue;
    }
    throw Error('Saved '+key+' does not match the current project references and locked template. Reopen the current version before exporting.');
  }
}

export function imageVariables(analysis) {
  const food = analysis.productCategory === 'food';
  return {
    SUPPORT_DESCRIPTION:food?'food-safe support':'stable dry display support',
    DETAIL_SUBJECT:food?'food':'product',
    STOCK_HANDLING:'Additional matching retail units stay physically supported in the boot; show one manageable retail unit in her hands and matching sale stock behind.',
    DEMONSTRATION_CONTEXT:food?'Prepared food is a staged serving example, not an extra included accessory.':'Show the selected retail product only; supports and background inventory are staging, not extra included accessories.',
    CONTACT_DESCRIPTION:food?'utensil contact':'product and support contact',
    SCALE_SUBJECT:food?'food':'product',
    UNSAFE_ACTIONS:food?'raw unsafe consumption':'unsafe product handling',
    ...analysis.imageVariables
  };
}

export function validatePlan(plan, settings) {
  if (!plan || !Array.isArray(plan.clips) || plan.clips.length !== settings.quantity) throw Error('One complete clip per selected quantity is required.');
  for (const clip of plan.clips) {
    if (!Array.isArray(clip.cuts) || clip.cuts.length !== 4) throw Error('Exactly four CUTs per clip are required.');
    let end = 0;
    for (const cut of clip.cuts) {
      if (!Number.isFinite(cut.start) || !Number.isFinite(cut.end) || Math.abs(cut.start-end)>0.001 || cut.end<=cut.start) throw Error('CUTs must be continuous and ordered.');
      for (const f of ['shot','lighting','action','audio','dialogue']) if(typeof cut[f]!=='string' || !cut[f].trim() || /[\r\n]/.test(cut[f]))throw Error('Each CUT requires a single-line '+f+'.');
      const words = cut.dialogue === '[Non-spoken]' ? 0 : cut.dialogue.trim().split(/\s+/).length;
      if (words / (cut.end-cut.start) > 4.2) throw Error('Dialogue is too long for CUT timing; shorten the variable copy.');
      end = cut.end;
    }
    if(Math.abs(end-settings.duration)>0.001)throw Error('CUT timing must match selected duration.');
  }
}

const sceneStyles = [
  {id:'myvi', label:'Myvi Scene'},
  {
    id:'kampung-a', label:'Kampung Affiliate – Style A',
    brief:'Set the sale in a lived-in Malaysian kampung space suited to the actual product. Use four connected beats: tangible buyer problem, truthful use or mechanism, visible practical result, and purchase reason or CTA. Let the bound presenter speak natural northern Malaysian Malay. Use the original Product, Avatar and Banner. Show only verified features or visible contents and keep the same place, presenter and realistic product scale.',
    scene:'A lived-in Malaysian kampung porch, work area or other safe location suited to the actual product. Use a stable work surface and mount the original physical banner where it fits without blocking the activity. Make the buyer problem visible using only supported details.',
    camera:'Vertical 9:16, at eye level. Include the presenter, the actual product and just enough of the work area to establish the problem.',
    lighting:'Natural directional daylight in a lived-in Malaysian kampung setting. Use weak bounce from nearby surfaces, readable shadows and no studio fill.',
  },
  {
    id:'kampung-b', label:'Kampung Affiliate – Style B',
    brief:'Use a credible Malaysian kampung setting that suits the actual use. Where the user supplied an accessible reference video, adapt its relevant hook, demonstration, meaningful shot order and payoff to four CUTs. Otherwise devise a reference-led-style sequence with a distinct visual hook, coherent local demonstration and earned result. Use natural northern Malaysian Malay and keep the bound Product, Avatar and physical Banner. Do not claim a video was inspected unless available or invent a second presenter or product feature.',
    scene:'A practical Malaysian kampung setting chosen for the actual product and the approved opening. Retain the relevant visual hook of a supplied accessible reference video, if any. Use the current presenter and original physical banner and avoid staging that misrepresents the product.',
    camera:'Vertical 9:16. Frame the opening visual hook and relevant product action clearly, with natural spacing and the approved reference angle where available.',
    lighting:'Natural daylight that follows the real location and reveals the product operating area. Keep shadow and reflections continuous across shots without adding synthetic glow.',
  },
];

export function sceneStyleChoices() {
  return sceneStyles.map(({id: value,label})=>({value,label}));
}

export function getSceneStyle(id='myvi') {
  const style=sceneStyles.find(scene=>scene.id===id);
  if(!style)throw Error('Choose Myvi Scene, Kampung Affiliate – Style A or Kampung Affiliate – Style B.');
  return style;
}

function sceneImageTemplate(template, style) {
  const sections={
    'Scene': style.scene+' {{PRODUCT_DESCRIPTION}} {{PRESENTER_DESCRIPTION}}',
    'Camera / Composition': style.camera,
    'Lighting': style.lighting,
    'Action / Frozen Moment': 'Freeze at a clear, physically plausible moment immediately before this opening action: {{OPENING_ACTION}} Preserve grip, product scale and support. {{DEMONSTRATION_CONTEXT}}',
  };
  let result=template;
  for(const [heading,body] of Object.entries(sections)){
    const escaped=heading.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    const section=new RegExp('(^'+escaped+'\\r?\\n)[^\\r\\n]+','m');
    if(!section.test(result))throw Error('Image Prompt section missing: '+heading);
    result=result.replace(section,(_match,title)=>title+body);
  }
  return result;
}


function renderSceneImage(template, values, style, openingAction) {
  if(!style.brief)return render(template,values);
  const {SUPPORT_DESCRIPTION,DETAIL_SUBJECT,STOCK_HANDLING,...common}=values;
  return render(sceneImageTemplate(template,style),{...common,OPENING_ACTION:openingAction});
}

export function makeDeliverables(templates, project, plan) {
  validatePlan(plan, project.settings);
  const images=[], videos=[];
  const sceneStyle=getSceneStyle(project.settings.sceneStyle);
  for(let n=0;n<plan.clips.length;n++) {
    const c=plan.clips[n], names=clipFilenames(project,n+1),rename=names.videoStem;
    const refs=project.references;
    const product=refs.find(r=>r.role==='product'), avatar=refs.find(r=>r.role==='avatar'), banner=refs.find(r=>r.role==='banner');
    const flow=project.assetManifest?.flow?.names;
    const tag=r=>'@'+(flow?.[r.role]??referenceFilename(project,r.role));
    const firstFrame=flow?.['firstFrame:'+(n+1)]??names.firstFrame;
    const imageStem=flow?firstFrame.slice(0,firstFrame.lastIndexOf('.')):names.imageStem;
    images.push(renderSceneImage(templates.image,{RENAME:imageStem,REFERENCES:[product,avatar,banner].map(tag).join(' '),PRODUCT_DESCRIPTION:project.analysis.productDescription,PRESENTER_DESCRIPTION:project.assetManifest?.presenter.description??project.analysis.presenterDescription,...imageVariables(project.analysis)},sceneStyle,c.cuts[0].action));
    const values={RENAME:rename,RESOLUTION:project.settings.resolution,DURATION:String(project.settings.duration),REFERENCES:'<FIRST_FRAME> @'+firstFrame+'\n<IMAGE_REF_0> '+tag(avatar)+'\n<IMAGE_REF_1> '+tag(product)+'\n<IMAGE_REF_2> '+tag(banner),REFERENCE_USE:c.referenceUse,STYLE_CORE_CONCEPT:sceneStyle.brief?sceneStyle.label+' · '+c.style:c.style,SCENE:c.scene,CAMERA:c.camera,PHYSICAL_TEXT:'Preserve original product markings and the bound physical banner artwork.',FULL_DIALOGUE:c.cuts.filter(x=>x.dialogue!=='[Non-spoken]').map(x=>x.dialogue.replace(/^"|"$/g,'')).join(' '),TIMING:c.timing,NEGATIVE:c.negative};
    c.cuts.forEach((cut,index)=>{const k='CUT_'+(index+1)+'_';values[k+'TIME']=cut.start.toFixed(2)+'–'+cut.end.toFixed(2)+'s';for(const f of ['shot','lighting','action','audio','dialogue'])values[k+f.toUpperCase()]=cut[f];});
    delete values.NEGATIVE;
    videos.push(render(templates.video,values));
  }
  return {imagePrompt:images.join('\n---\n'),videoPrompt:videos.join('\n---\n'),clips:plan.clips};
}
