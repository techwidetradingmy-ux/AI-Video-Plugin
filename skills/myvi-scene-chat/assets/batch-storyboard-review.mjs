export function storyboardDialogue(model, clips) {
 const lines=[model.code+' | '+model.project.analysis.productName];
 for(const [index,clip] of clips.entries()){
  lines.push('','Clip '+(index+1),clip.scene);
  for(const [cutIndex,cut] of clip.cuts.entries()){
   lines.push('CUT '+(cutIndex+1)+' | '+cut.start.toFixed(2)+'-'+cut.end.toFixed(2)+'s',
    'Action: '+cut.action,'Dialogue: '+cut.dialogue);
  }
 }
 return lines.join('\n');
}

// This editor is loaded only in the multi-product batch review.
export function mountProductionReview({products, clips, gallery, showProduct, openShot}) {
 const byId=id=>document.getElementById(id);
 const models=new Map([...document.querySelectorAll('[data-review-model]')].map(el=>[el.dataset.reviewModel,JSON.parse(el.textContent)]));
 const overviews=[...document.querySelectorAll('[data-overview-position]')];
 const drafts=new Map();
 const status=byId('review-status');
 const filter=byId('product-filter');
 const cuts=byId('review-cut');
 const action=byId('review-action');
 const dialogue=byId('review-dialogue');
 const storageKey='ai-scene-studio-production:'+byId('production-review').dataset.batch;
 const noteKey=option=>'ai-scene-studio-batch-draft:'+option.dataset.key;
 const notes=new Map();
 function stored(key){try{return JSON.parse(localStorage.getItem(key)||'null');}catch{return null;}}
 function save(key,value){try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}}
 function validNotes(items,model){
  if(!Array.isArray(items)||items.length>800)throw Error('Invalid annotations.');
  return items.map(({clip,cut,comment,x,y})=>{
   if(!Number.isInteger(clip)||!Number.isInteger(cut)||!model.project.output.clips[clip-1]?.cuts[cut-1]||
      typeof comment!=='string'||!comment.trim()||comment.length>3000||
      ![x,y].every(n=>Number.isFinite(n)&&n>=0&&n<=1))throw Error('Invalid annotation or CUT.');
   return {clip,cut,comment,x,y};
  });
 }
 const scoped=(clip,cut)=>clip+':'+cut;
 const editText=text=>typeof text==='string'&&text.trim()&&text.length<=2000&&!/[\r\n\u0000-\u001f]/.test(text);
 function apply(model,edits) {
  const plan={clips:structuredClone(model.project.output.clips)};
  for(const [scope,edit] of Object.entries(edits)){
   if(!/^[12]:[1-4]$/.test(scope)||!edit||!editText(edit.action)||!editText(edit.dialogue))throw Error('Invalid CUT edit.');
   const [clip,cut]=scope.split(':').map(Number);
   const shot=plan.clips[clip-1]?.cuts[cut-1];
   if(!shot)throw Error('This edit belongs to a different Clip.');
   Object.assign(shot,{action:edit.action,dialogue:edit.dialogue});
  }
  return makeDeliverables(model.templates,model.project,plan);
 }
 for(const [position,record] of Object.entries(stored(storageKey)||{})){
  const model=models.get(position);
  if(record?.key!==model?.key)continue;
  try{apply(model,record.edits);drafts.set(position,record.edits);}catch{}
 }
 const getNotes=option=>notes.get(option.value)??stored(noteKey(option));
 function saveDraft(option,draft){
  draft.assetManifest??=models.get(option.value).project.assetManifest;
  notes.set(option.value,draft);
  if(!save(noteKey(option),draft))status.textContent='Browser storage is full or unavailable. Export annotations before refreshing.';
  if(option.value===products.value)refreshFields();
 }
 function output(position,kind){
  const model=models.get(position);
  const edits=drafts.get(position);
  const result=edits&&Object.keys(edits).length?apply(model,edits):model.project.output;
  return (kind==='story'?storyboardDialogue(model,result.clips):result[kind+'Prompt']).replaceAll('\r\n','\n');
 }
 function refreshFields(){
  const model=models.get(products.value);
  const cut=Number(cuts.value);
  const clip=Number(clips.value);
  const base=model.project.output.clips[clip-1].cuts[cut-1];
  const current=drafts.get(products.value)?.[scoped(clip,cut)]??base;
  action.value=current.action;
  dialogue.value=current.dialogue;
  byId('review-scope').textContent=model.code+' · Clip '+clip+' · CUT '+cut+' · '+base.start.toFixed(2)+'–'+base.end.toFixed(2)+'s';
  for(const section of document.querySelectorAll('[data-reference-position]'))section.hidden=section.dataset.referencePosition!==products.value;
  for(const section of overviews){
   section.hidden=section.dataset.overviewPosition!==products.value;
   if(section.hidden)continue;
   const changes=getNotes(products.selectedOptions[0])?.changes??[];
   for(const button of section.querySelectorAll('[data-review-clip]')){
    button.setAttribute('aria-current',String(Number(button.dataset.reviewClip)===clip&&Number(button.dataset.reviewCut)===cut));
    const replacement=changes.find(change=>change.clip===Number(button.dataset.reviewClip)&&change.cut===Number(button.dataset.reviewCut))?.replacement?.frame;
    const previous=button.querySelector('img');
    if(!replacement){previous?.remove();continue;}
    if(previous?.getAttribute('src')===replacement)continue;
    const image=previous??document.createElement('img');
    image.src=replacement;
    image.alt='';
    if(!previous)button.prepend(image);
   }
  }
  for(const code of document.querySelectorAll('[data-output]'))code.textContent=output(products.value,code.dataset.output);
 }
 function download(name,content,type){
  const url=URL.createObjectURL(new Blob([content],{type}));
  const a=document.createElement('a');
  a.href=url;
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 }
 byId('review-save').onclick=()=>{
  const position=products.value,model=models.get(position);
  const scope=scoped(Number(clips.value),Number(cuts.value));
  const original=model.project.output.clips[Number(clips.value)-1].cuts[Number(cuts.value)-1];
  const staged={...drafts.get(position)};
  const next={action:action.value.trim(),dialogue:dialogue.value.trim()};
  if(next.action===original.action&&next.dialogue===original.dialogue)delete staged[scope];
  else staged[scope]=next;
  try{apply(model,staged);}
  catch(error){status.textContent=error.message;return;}
  drafts.set(position,staged);
  const persisted=save(storageKey,Object.fromEntries([...drafts].map(([id,edits])=>[id,{key:models.get(id).key,edits}])));
  status.textContent=persisted?'CUT edits saved.':'CUT edited for this session. Browser storage is unavailable.';
  showProduct();
 };
 byId('review-annotate').onclick=()=>{
  status.textContent='Select a point on the CUT image to add an annotation.';
  openShot(Number(clips.value),Number(cuts.value),'annotate');
 };
 byId('review-retouch').onclick=()=>{
  status.textContent='Use Replace image on the selected CUT to add a revised image.';
  openShot(Number(clips.value),Number(cuts.value),'replace');
 };
 byId('review-export-shot').onclick=async()=>{
  try{
   const position=products.value;
   const overview=overviews.find(section=>section.dataset.overviewPosition===position);
   const original=overview.querySelector('.shot-sheet-photo');
   await original.decode();
   const canvas=document.createElement('canvas');
   canvas.width=original.naturalWidth;
   canvas.height=original.naturalHeight;
   const ctx=canvas.getContext('2d');
   ctx.drawImage(original,0,0);
   for(const image of overview.querySelectorAll('.shot-hotspots img')){
    await image.decode();
    const {reviewClip,reviewCut}=image.parentElement.dataset;
    const width=216,height=384;
    const scale=Math.max(width/image.naturalWidth,height/image.naturalHeight);
    const sourceWidth=width/scale,sourceHeight=height/scale;
    ctx.drawImage(image,(image.naturalWidth-sourceWidth)/2,(image.naturalHeight-sourceHeight)/2,sourceWidth,sourceHeight,
     (Number(reviewCut)-1)*218,(Number(reviewClip)-1)*386,width,height);
   }
   const png=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
   if(!png)throw Error('The storyboard PNG could not be created.');
   download(models.get(position).code+'-Storyboard-Preview.png',png,'image/png');
  }catch(error){status.textContent=error.message;}
 };
 const names={image:'ALL_Image_Prompt.txt',video:'ALL_Video_Prompt.txt',story:'ALL_Storyboard_and_Dialogue.txt'};
 for(const [kind,name] of Object.entries(names)){
  byId('review-'+kind).onclick=()=>{
   const body=[...models.keys()].map(position=>output(position,kind)).join('\n---\n')+'\n';
   download(name,body,'text/plain;charset=utf-8');
  };
  document.querySelector('[data-copy-output="'+kind+'"]').onclick=async event=>{
   const button=event.currentTarget;
   try{
    const body=output(products.value,kind);
    try{await navigator.clipboard.writeText(body);}
    catch{
     const input=document.createElement('textarea');
     input.value=body;
     button.after(input);
     input.select();
     const copied=document.execCommand('copy');
     input.remove();
     if(!copied)throw Error('Select the code below to copy it.');
    }
    button.textContent='Copied';
   }catch(error){button.textContent=error.message;}
   setTimeout(()=>{button.textContent='Copy selected product';},2500);
  };
 }
 byId('review-export-notes').onclick=()=>{
  const annotations=[...products.options].flatMap(option=>{
   const model=models.get(option.value);
   return validNotes(getNotes(option)?.annotations??[],model).map(note=>({refCode:model.code,projectKey:model.key,...note}));
  });
  download('Storyboard-Annotations.json',JSON.stringify({batchId:byId('production-review').dataset.batch,annotations},null,2)+'\n','application/json');
 };
 byId('review-import-notes').onchange=async event=>{
  const input=event.currentTarget;
  try{
   const file=input.files[0];
   if(!file)return;
   if(file.size>5*1024*1024)throw Error('Use an annotation JSON file no larger than 5 MB.');
   const data=JSON.parse(await file.text());
   if(data.batchId!==byId('production-review').dataset.batch||!Array.isArray(data.annotations)||data.annotations.length>5000)throw Error('Use annotations exported from this same batch.');
   const options=new Map([...products.options].map(o=>[models.get(o.value).key,o]));
   const updates=new Map();
   for(const row of data.annotations){
    const option=options.get(row.projectKey),model=models.get(option?.value);
    if(!model||row.refCode!==model.code)throw Error('An annotation is for another product or revision.');
    const [note]=validNotes([row],model);
    const draft=updates.get(option)||{changes:[],...getNotes(option),annotations:[...(getNotes(option)?.annotations??[])]};
    if(!draft.annotations.some(old=>JSON.stringify(old)===JSON.stringify(note)))draft.annotations.push(note);
    validNotes(draft.annotations,model);
    updates.set(option,draft);
   }
   for(const [option,draft] of updates)saveDraft(option,draft);
   status.textContent='Annotations imported.';
   showProduct(true);
  }catch(error){status.textContent=error.message;}
  finally{input.value='';}
 };
 filter.oninput=()=>{
  const phrase=filter.value.trim().toLocaleLowerCase();
  for(const option of products.options){
   option.hidden=!option.textContent.toLocaleLowerCase().includes(phrase);
   gallery.find(button=>button.dataset.board===option.value).hidden=option.hidden;
  }
  const first=[...products.options].find(option=>!option.hidden);
  byId('review-match').textContent=first?'':'No matching products.';
  if(first&&products.selectedOptions[0]?.hidden){products.value=first.value;showProduct();}
 };
 for(const section of overviews)section.addEventListener('click',event=>{
  const button=event.target.closest('[data-review-clip]');
  if(!button)return;
  action.closest('details').open=true;
  openShot(Number(button.dataset.reviewClip),Number(button.dataset.reviewCut));
 });
 cuts.onchange=refreshFields;
 return {
  refreshFields, getNotes,
  selectCut(cut){if(Number.isInteger(cut)&&cut>=1&&cut<=4){cuts.value=String(cut);refreshFields();}},
  edits:position=>drafts.get(position)??{},
  saveDraft,
 };
}
