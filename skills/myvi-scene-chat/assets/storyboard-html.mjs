// One approved template for the in-chat editor, complete HTML and PNG export.
export function storyboardMarkup(project, draft = {changes:[], annotations:[]}, options = {}) {
  const esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const safe = url => /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(url ?? '') || /^https:\/\/[^\s<>"']+$/.test(url ?? '');
  const short=(text,n=90)=>{const v=String(text??'').replace(/\s+/g,' ');return v.length>n?v.slice(0,n-3).replace(/\s+\S*$/,'')+'…':v;};
  const product=project.references.find(ref=>ref.role==='product');
  // Shorten only the display heading; analysis and both locked prompts are untouched.
  const brandFact=(project.analysis.verifiedFacts||[]).find(f=>/^Brand(?: shown)?:\s*/i.test(f));
  const brand=brandFact?.match(/^Brand(?: shown)?:\s*([^.;]+)/i)?.[1]?.trim();
  let title=String(project.analysis.productName||project.analysis.summary||'Storyboard').trim();
  if(brand&&title.toLowerCase().startsWith(brand.toLowerCase()+' '))title=title.slice(brand.length).trim();
  const name=title.replace(/\s+(?:NPK\b.*|\d+(?:[.,]\d+)?\s*(?:kg|g|ml|l)\b.*)$/i,'').replace(/[\s|·,–-]+$/,'').trim();
  title=name||title;
  let html=`<style>
body{margin:0;background:white;color:#253e34;font-family:Arial,Helvetica,sans-serif}#content{max-width:1280px;margin:auto;padding:12px;box-sizing:border-box}.sb *{box-sizing:border-box}.sb{--line:#dce4da;--muted:#69766e;background:#fff;border:1px solid var(--line);border-radius:10px;padding:28px}.sb [hidden]{display:none!important}.sb button{font:600 12px Arial,Helvetica,sans-serif;color:#253e34;border:1px solid #cad6c6;border-radius:6px;padding:10px 14px;background:#fff;cursor:pointer}.sb button:hover{background:#f0f4ed}.sb button:focus-visible,.sb summary:focus-visible,.sb [tabindex]:focus-visible{outline:3px solid #b4c99d;outline-offset:3px}.sb button:disabled{opacity:.6;cursor:wait}.sb-header{display:flex;align-items:flex-start;justify-content:space-between;gap:26px;padding-bottom:24px;margin-bottom:24px;border-bottom:1px solid var(--line)}.sb-main{min-width:0;flex:1}.sb-eyebrow{font-size:10px;font-weight:700;letter-spacing:1.7px;color:var(--muted);margin:0 0 9px}.sb h1{font-size:25px;line-height:1.25;letter-spacing:-.6px;font-weight:700;margin:0;max-width:760px}.sb-product-copy{margin-top:13px;max-width:800px}.sb-product-copy>p{font-size:12px;line-height:1.6;margin:5px 0;color:var(--muted)}.sb-product-copy b{color:#253e34;font-weight:600}.sb-aside{width:210px;flex-shrink:0;display:flex;flex-direction:column;align-items:flex-end;gap:13px}.sb-specs{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end;max-width:260px}.sb-specs span{font-size:11px;border:1px solid var(--line);padding:7px 9px;border-radius:4px;white-space:nowrap}.sb-thumb{display:block;width:78px;height:78px;object-fit:contain;background:#f8faf6;border:1px solid #e6ece2;border-radius:5px;cursor:zoom-in}.sb-layout{font-size:11px;line-height:1.55;margin-top:10px;color:var(--muted)}.sb-layout summary{cursor:pointer;display:block;list-style:none;width:fit-content}.sb-layout summary::-webkit-details-marker{display:none}.sb-layout summary::before{content:'▸';margin-right:5px}.sb-layout[open] summary::before{content:'▾'}.sb-layout p{padding-left:12px;border-left:2px solid #d4dfcc;margin:9px 0 0;max-width:680px}.sb-layout:not([open])>p{display:none}.sb-clip-title{font-size:13px;letter-spacing:1px;margin:22px 0 12px}.sb-grid{display:grid;grid-template-columns:repeat(var(--cuts),minmax(0,1fr));gap:12px;align-items:stretch;position:relative}.sb-cut{display:flex;flex-direction:column;border:1px solid var(--line);border-radius:6px;overflow:hidden;min-width:0}.sb-meta{display:flex;justify-content:space-between;align-items:center;padding:10px 11px;background:#f8faf6;border-bottom:1px solid var(--line)}.sb-index{font-size:13px;font-weight:700;letter-spacing:.5px}.sb-index small{font-size:10px;letter-spacing:1px;margin-right:5px;color:var(--muted)}.sb-time{font-size:11px;color:var(--muted);font-variant-numeric:tabular-nums}.sb-photo{position:relative;aspect-ratio:9/16;background:#edf0e9;cursor:zoom-in;overflow:hidden}.sb-photo>img{display:block;width:100%;height:100%;object-fit:cover}.sb-photo.is-annotating{cursor:crosshair;box-shadow:inset 0 0 0 3px #77965d}.sb-frame-pending{padding:25px;font-size:13px;line-height:1.5}.sb-hint{position:absolute;top:10px;left:10px;right:10px;padding:9px;background:#284a37ee;color:white;text-align:center;font-size:11px;border-radius:4px;pointer-events:none}.sb-copy{padding:14px 12px 12px;flex:1}.sb-line{font-size:14px;line-height:1.5;font-weight:600;margin:0 0 12px;color:#2d4c39}.sb-caption{font-size:12px;line-height:1.55;color:var(--muted);margin:0}.sb-cut-actions{display:grid;grid-template-columns:1fr;gap:6px;padding:11px 9px;border-top:1px solid var(--line)}.sb-cut-actions button{padding:9px 5px;font-size:10px;white-space:nowrap}.sb-cut-actions button[aria-pressed=true]{background:#edf3e7;border-color:#8da57a;color:#294c31}.sb .sb-pin{position:absolute;transform:translate(-50%,-50%);width:26px;height:26px;padding:0;background:#a54b37;border:2px solid white;border-radius:50%;color:white;font-size:11px;box-shadow:0 1px 5px #0003}.sb .sb-pin:hover{background:#8e3828}.sb-sequence-footer{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-top:20px;font-size:10px;letter-spacing:.6px;color:#85917f}.sb-pager{display:none;align-items:center;gap:10px}.sb-dots{display:flex;gap:5px}.sb-dots span{width:5px;height:5px;border-radius:50%;background:#dce4d5}.sb-dots span.active{background:#466344}.sb-actions{display:flex;flex-wrap:wrap;gap:8px;margin:22px 0 10px}.sb-status{font-size:12px;min-height:20px;margin:10px 0;color:#557047}.sb .error{color:#9b3e2d}.sb-footer{font-size:11px;line-height:1.5;color:var(--muted)}.sb dialog{padding:24px;border:1px solid #ccd8c6;border-radius:12px;background:white;color:#253e34;box-shadow:0 20px 80px #0002}.sb dialog::backdrop{background:#1b2c2566}.sb-asset-modal{width:min(940px,96vw);max-height:96svh}.sb-viewer-top{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px}.sb-viewer-top h2{font-size:14px;margin:0}.sb-asset-modal>img{display:block;width:100%;height:calc(86svh - 90px);object-fit:contain;background:#f5f6f2}.sb-note-modal{width:min(440px,calc(100vw - 28px))}.sb-note-modal h2{font-size:20px;margin:0 0 12px}.sb-note-modal textarea{width:100%;min-height:120px;padding:12px;font:13px/1.5 Arial;border:1px solid #c5d3bf;border-radius:5px;resize:vertical}.sb-note-actions{display:flex;gap:8px;justify-content:flex-end;margin-top:18px}
@media(max-width:700px){#content{padding:12px}.sb{padding:16px}.sb-header{flex-direction:column;gap:15px;padding-bottom:18px;margin-bottom:18px}.sb-aside{width:100%;flex-direction:row-reverse;justify-content:space-between;align-items:center}.sb-thumb{width:62px;height:62px}.sb-product-copy>p{font-size:11px}.sb-layout{font-size:10px}.sb-specs{max-width:230px}.sb-grid{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:calc(100% - 24px);overflow-x:auto;overscroll-behavior-x:contain;scroll-snap-type:x mandatory;gap:12px;padding-bottom:6px;scrollbar-width:thin;scrollbar-color:#c3d0b9 transparent}.sb-cut{scroll-snap-align:start;scroll-snap-stop:always}.sb-cut-actions button{font-size:11px;padding:10px 6px}.sb-pager{display:flex}.sb-desktop-count{display:none}}
@media print{.sb-cut-actions,.sb-actions,.sb-status,.sb-footer,.sb-pager,.sb-hint,.sb dialog{display:none!important}.sb-grid{grid-template-columns:repeat(var(--cuts),minmax(0,1fr));grid-auto-flow:row;overflow:visible}.sb-cut{break-inside:avoid}#content{padding:0}}
</style><section class="sb"><header class="sb-header"><div class="sb-main"><p class="sb-eyebrow">STORYBOARD</p><h1>${esc(title)}</h1><div class="sb-product-copy"><p><b>Product placement:</b> ${esc(short(project.analysis.productDescription,240))}</p><p><b>Buyer reason:</b> ${esc(short((project.analysis.verifiedFacts||[]).slice(0,2).join(' '),180))}</p><details class="sb-layout"><summary>Size, layout &amp; text boundaries</summary><p>9:16 · ${esc(project.settings.resolution)} · ${project.settings.duration} seconds per clip · ${project.settings.quantity} set(s). Preserve original product, presenter and banner. Storyboard text is planning information; video pixels contain no added overlay text.</p></details></div></div><aside class="sb-aside"><div class="sb-specs"><span>9:16</span><span>${esc(project.settings.resolution)}</span><span>${project.settings.duration} seconds</span><span>4 CUTs${project.settings.quantity>1?' × '+project.settings.quantity:''}</span></div>${safe(product?.preview)?'<img class="sb-thumb" src="'+esc(product.preview)+'" alt="Original product reference" tabindex="0" role="button" aria-label="Enlarge original product image">':''}</aside></header>`;
  project.output.clips.forEach((clip,ci)=>{
    if(project.output.clips.length>1)html+='<h2 class="sb-clip-title">CLIP '+String(ci+1).padStart(2,'0')+'</h2>';
    html+='<div class="sb-grid" style="--cuts:'+clip.cuts.length+'" data-clip="'+ci+'" tabindex="0" role="region" aria-label="Clip '+(ci+1)+' CUT sequence: swipe sideways on mobile">';
    clip.cuts.forEach((cut,ki)=>{
      const notes=[...(project.annotations||[]).filter(n=>n.clip===ci+1&&n.cut===ki+1&&n.status!=='resolved'),...draft.annotations.filter(n=>n.clip===ci+1&&n.cut===ki+1)];
      html+='<article class="sb-cut" data-clip="'+ci+'" data-cut="'+ki+'"><div class="sb-meta"><span class="sb-index"><small>CUT</small>'+String(ki+1).padStart(2,'0')+'</span><span class="sb-time">'+cut.start.toFixed(2)+'–'+cut.end.toFixed(2)+'s</span></div><div class="sb-photo" tabindex="0" role="button" aria-label="Enlarge Clip '+(ci+1)+' CUT '+(ki+1)+' image"'+(!safe(cut.frame)?' aria-disabled="true"':'')+'>'+(safe(cut.frame)?'<img draggable="false" src="'+esc(cut.frame)+'" alt="Clip '+(ci+1)+' CUT '+(ki+1)+' storyboard frame">':'<div class="sb-frame-pending">This CUT photo is pending. Its plan and annotations are retained.</div>')+notes.map((n,i)=>'<button class="sb-pin" type="button" data-note="'+i+'" style="left:'+(n.x??.5)*100+'%;top:'+(n.y??.5)*100+'%" aria-label="View annotation '+(i+1)+'">'+(i+1)+'</button>').join('')+'<span class="sb-hint" hidden data-export-ignore>Tap the image to place a note</span></div><div class="sb-copy"><p class="sb-line" lang="ms">'+esc(cut.dialogue.replace(/^"|"$/g,''))+'</p><p class="sb-caption">'+esc(short(cut.action))+'</p></div><div class="sb-cut-actions" data-export-ignore><button class="sb-replace" type="button">Replace image</button><button class="sb-add-note" type="button" aria-pressed="false">Add annotation'+(notes.length?' · '+notes.length:'')+'</button><input class="sb-replacement" type="file" accept="image/png,image/jpeg,image/webp" hidden aria-label="Replace Clip '+(ci+1)+' CUT '+(ki+1)+' image"></div></article>';
    });
    html+='</div><div class="sb-sequence-footer"><span>CLIP '+String(ci+1).padStart(2,'0')+' · SHOT SEQUENCE</span><span class="sb-desktop-count">01 — 04</span><div class="sb-pager" data-export-ignore><span class="sb-counter">1 / '+clip.cuts.length+'</span><div class="sb-dots" aria-hidden="true">'+clip.cuts.map((_,i)=>'<span'+(i===0?' class="active"':'')+'></span>').join('')+'</div></div></div>';
  });
  html+='<div class="sb-actions" data-export-ignore>'+(options.requestRevision?'<button id="sb-request">Apply changes</button>':'')+'</div><div class="sb-status" role="status" aria-live="polite" data-export-ignore></div><p class="sb-footer" data-export-ignore>Click an image to enlarge. Choose Add annotation to mark a point. On mobile, swipe sideways between CUTs.</p><dialog class="sb-asset-modal"><div class="sb-viewer-top"><h2>Image preview</h2><button class="sb-close" aria-label="Close image preview">×</button></div><img alt="Selected storyboard image"></dialog><dialog class="sb-note-modal"><form class="sb-note-form"><h2>Annotation</h2><textarea class="sb-note-text" aria-label="Annotation" maxlength="3000" required></textarea><div class="sb-note-actions"><button class="sb-cancel-note" type="button">Cancel</button><button class="sb-save-note" type="submit">Save annotation</button></div></form></dialog></section>';
  const theme=storyboardTheme(project);
  return theme?theme.css+html.replace('<section class="sb">','<section class="sb"'+theme.attributes+'>'):html;
}

// Keep existing project ownership, revisions, native photo receipts and export services.
export function startStoryboard(initialProject, services = {}) {
  let project=structuredClone(initialProject);
  const baseRevision=project.revision,originalClips=structuredClone(project.output.clips);
  const root=document.querySelector('#content'),storageKey='myvi-storyboard:'+project.id+':'+baseRevision;
  let draft={changes:initialProject.reviewChanges||[],annotations:[]},annotationScope=null,activeNote=null;
  if(!services.saveEdits)try{
    const saved=JSON.parse(localStorage.getItem(storageKey)||'null');
    if(saved?.changes&&(!project.assetManifest||saved.assetManifest?.projectId===project.id&&saved.assetManifest.revision===baseRevision)){
      const clips=structuredClone(project.output.clips);
      for(const change of saved.changes)if(clips[change.clip-1]?.cuts[change.cut-1])clips[change.clip-1].cuts[change.cut-1]=change.replacement;
      if(saved.assetManifest)project.assetManifest=saved.assetManifest;
      project.output=makeDeliverables(LOCKED_TEMPLATES,project,{clips});draft=saved;
    }
  }catch{/* Keep the delivered version if browser storage is unavailable. */}
  // Saved HTML already includes its notes; do not replay the same browser-draft notes.
  draft.annotations=draft.annotations.filter(n=>!(project.annotations||[]).some(p=>p.clip===n.clip&&p.cut===n.cut&&p.comment===n.comment&&p.x===n.x&&p.y===n.y));
  function persist(){try{localStorage.setItem(storageKey,JSON.stringify(draft));}catch{/* The active browser draft remains available without storage. */}}
  function status(text,error=false){const e=root.querySelector('.sb-status');e.textContent=text;e.classList.toggle('error',error);}
  function standaloneHtml(){
    assertAssetManifest(project);
    const engine=[render,productStem,imageFormat,assetHash,assetFilename,assertAssetManifest,referenceFilename,clipFilenames,imageVariables,validatePlan,makeDeliverables].map(fn=>fn.toString()).join('\n');
    const snapshot={...project,history:[],revision:baseRevision,annotations:[...(project.annotations||[]),...draft.annotations],reviewChanges:draft.changes};
    return storyboardDocument(snapshot,LOCKED_TEMPLATES,engine,[storyboardTheme,storyboardMarkup,storyboardDocument,startStoryboard].map(fn=>fn.toString()).join('\n'));
  }
  function showImage(src,title){if(!src)return;const modal=root.querySelector('.sb-asset-modal');modal.querySelector('h2').textContent=title;modal.querySelector('img').src=src;modal.showModal();}
  function showMode(){root.querySelectorAll('.sb-cut').forEach(a=>{const selected=annotationScope===a.dataset.clip+':'+a.dataset.cut;a.querySelector('.sb-photo').classList.toggle('is-annotating',selected);a.querySelector('.sb-add-note').setAttribute('aria-pressed',String(selected));a.querySelector('.sb-hint').hidden=!selected;});}
  function openNote(ci,ki,point,existing=null){
    activeNote=existing?null:{clip:ci+1,cut:ki+1,...point};const modal=root.querySelector('.sb-note-modal');
    modal.querySelector('h2').textContent=(existing?'View annotation':'Annotate')+' · Clip '+(ci+1)+' CUT '+(ki+1);
    const text=modal.querySelector('textarea');text.value=existing?.comment||'';text.readOnly=!!existing;modal.querySelector('.sb-save-note').hidden=!!existing;modal.querySelector('.sb-cancel-note').textContent=existing?'Close':'Cancel';modal.showModal();text.focus();
  }
  async function replaceImage(file,ci,ki){
    if(!file)return;
    try{
      if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Choose a PNG, JPEG or WebP up to 10 MB.');
      const frame=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result);r.onerror=reject;r.readAsDataURL(file);});const image=new Image();image.src=frame;await image.decode();
      const replacement={...project.output.clips[ci].cuts[ki],frame};
      const change={clip:ci+1,cut:ki+1,replacement};
      if(services.saveEdits)project=await services.saveEdits([change],project);
      else{
        const clips=structuredClone(project.output.clips);clips[ci].cuts[ki]=replacement;
        if(project.assetManifest){
          const hash=await crypto.subtle.digest('SHA-256',await file.arrayBuffer());
          const sha256=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
          const scope=change.clip+':'+change.cut,format=imageFormat(file.type);
          const entry=project.assetManifest.cuts[scope],changed=entry.sha256!==sha256||entry.format!==format;
          Object.assign(entry,{sha256,format,filename:entry.filename.replace(/\.[^.]+$/,'.'+format)});
          if(change.cut===1&&changed){
            const first=project.assetManifest.firstFrames[change.clip];
            Object.assign(first,{cutAlias:sha256,format,filename:first.imageStem+'.'+format});
            const flow=project.assetManifest.flow,key='firstFrame:'+change.clip;
            if(flow&&!flow.stale.includes(key))flow.stale.push(key);
          }
        }
        project.output=makeDeliverables(LOCKED_TEMPLATES,project,{clips});
        draft.changes=draft.changes.filter(c=>c.clip!==change.clip||c.cut!==change.cut);draft.changes.push(change);draft.assetManifest=project.assetManifest;persist();
      }
      annotationScope=null;draw();status('Image replaced. Dialogue, timing and other CUTs are unchanged.');
    }catch(e){status(e.message,true);}
  }
  function draw(){
    const scrolls=[...root.querySelectorAll('.sb-grid')].map(g=>g.scrollLeft);
    root.innerHTML=storyboardMarkup(project,draft,services);
    const thumb=root.querySelector('.sb-thumb');if(thumb){thumb.onclick=()=>showImage(thumb.getAttribute('src'),'Product image');thumb.onkeydown=e=>{if(['Enter',' '].includes(e.key)){e.preventDefault();thumb.click();}};}
    root.querySelectorAll('.sb-grid').forEach((grid,ci)=>{
      grid.scrollLeft=scrolls[ci]||0;
      const update=()=>{const cards=[...grid.children],left=grid.getBoundingClientRect().left,index=cards.reduce((best,c,i)=>Math.abs(c.getBoundingClientRect().left-left)<Math.abs(cards[best].getBoundingClientRect().left-left)?i:best,0),footer=grid.nextElementSibling;grid.dataset.visible=index;footer.querySelector('.sb-counter').textContent=(index+1)+' / '+cards.length;footer.querySelectorAll('.sb-dots span').forEach((e,i)=>e.classList.toggle('active',i===index));};
      grid.addEventListener('scroll',update,{passive:true});grid.onkeydown=e=>{if(e.target===grid&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const index=Math.max(0,Math.min(grid.children.length-1,Number(grid.dataset.visible||0)+(e.key==='ArrowRight'?1:-1)));grid.scrollTo({left:grid.children[index].offsetLeft,behavior:'smooth'});}};requestAnimationFrame(update);
    });
    root.querySelectorAll('.sb-cut').forEach(article=>{
      const ci=Number(article.dataset.clip),ki=Number(article.dataset.cut),photo=article.querySelector('.sb-photo'),grid=article.parentElement;let down=null;
      photo.onpointerdown=e=>{down={x:e.clientX,y:e.clientY,scroll:grid.scrollLeft};};
      const activate=e=>{if(e.target.closest('.sb-pin'))return;if(down&&(Math.hypot(e.clientX-down.x,e.clientY-down.y)>12||Math.abs(grid.scrollLeft-down.scroll)>12))return;if(annotationScope===ci+':'+ki){const b=photo.getBoundingClientRect();openNote(ci,ki,{x:Math.max(0,Math.min(1,(e.clientX-b.left)/b.width)),y:Math.max(0,Math.min(1,(e.clientY-b.top)/b.height))});}else if(photo.querySelector('img:not([hidden])'))showImage(project.output.clips[ci].cuts[ki].frame,'Clip '+(ci+1)+' · CUT '+(ki+1));};
      photo.onclick=activate;photo.onkeydown=e=>{if(e.target===photo&&['Enter',' '].includes(e.key)){e.preventDefault();if(annotationScope===ci+':'+ki)openNote(ci,ki,{x:.5,y:.5});else if(photo.querySelector('img:not([hidden])'))showImage(project.output.clips[ci].cuts[ki].frame,'Clip '+(ci+1)+' · CUT '+(ki+1));}};
      article.querySelector('.sb-add-note').onclick=()=>{annotationScope=annotationScope===ci+':'+ki?null:ci+':'+ki;showMode();status(annotationScope?'Tap the image to place an annotation.':'Annotation mode cancelled.');};
      const notes=[...(project.annotations||[]).filter(n=>n.clip===ci+1&&n.cut===ki+1&&n.status!=='resolved'),...draft.annotations.filter(n=>n.clip===ci+1&&n.cut===ki+1)];
      article.querySelectorAll('.sb-pin').forEach(b=>b.onclick=e=>{e.stopPropagation();openNote(ci,ki,null,notes[Number(b.dataset.note)]);});
      const input=article.querySelector('.sb-replacement');article.querySelector('.sb-replace').onclick=()=>input.click();input.onchange=()=>replaceImage(input.files[0],ci,ki);
    });
    const viewer=root.querySelector('.sb-asset-modal'),noteModal=root.querySelector('.sb-note-modal');
    root.querySelector('.sb-close').onclick=()=>{viewer.close();viewer.querySelector('img').removeAttribute('src');};
    viewer.onclick=e=>{const b=viewer.getBoundingClientRect();if(e.target===viewer&&(e.clientX<b.left||e.clientX>b.right||e.clientY<b.top||e.clientY>b.bottom))viewer.close();};
    const cancel=()=>{annotationScope=null;showMode();};noteModal.oncancel=cancel;
    root.querySelector('.sb-cancel-note').onclick=()=>{noteModal.close();cancel();};
    root.querySelector('.sb-note-form').onsubmit=async e=>{
      e.preventDefault();if(!activeNote)return;const comment=noteModal.querySelector('textarea').value.trim();if(!comment)return;
      const button=noteModal.querySelector('.sb-save-note');button.disabled=true;
      try{const note={...activeNote,comment};if(services.saveAnnotation)project=await services.saveAnnotation(note,project);else{draft.annotations.push(note);persist();}annotationScope=null;noteModal.close();draw();status('Annotation saved for Clip '+note.clip+', CUT '+note.cut+'.');}catch(error){button.disabled=false;status(error.message,true);}
    };
    root.querySelector('#sb-request')?.addEventListener('click',async e=>{
      const button=e.currentTarget;button.disabled=true;status('Sending changes to chat…');
      try{await services.requestRevision(project);status('Changes requested. The revised storyboard HTML and PNG will be delivered in chat.');}
      catch(error){status(error.message,true);}finally{button.disabled=false;}
    });showMode();
  }
  draw();return {html:standaloneHtml,project:()=>project,originalClips};
}

// Images live once in initial markup; the runtime restores them from that DOM.
export function storyboardDocument(project, templates, engine, editor) {
  const json = value => JSON.stringify(value).replaceAll('<', '\\u003c');
  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const snapshot = structuredClone({...project, history:[]});
  delete snapshot.generatedFrames; delete snapshot.fileBindings; delete snapshot.delivery;
  // Keep original file metadata but only the displayed product thumbnail.
  for (const ref of snapshot.references || []) delete ref.preview;
  for (const clip of snapshot.output.clips) for (const cut of clip.cuts) delete cut.frame;
  // Review history may repeat photo bytes; active CUTs already carry those edits.
  snapshot.reviewChanges = (snapshot.reviewChanges || []).map(change => {
    const replacement = {...change.replacement}; delete replacement.frame;
    return {...change, replacement};
  });
  const markup = storyboardMarkup(project);
  const bootstrap = `
const storyboardSnapshot=${json(snapshot)};
const storyboardRoot=document.querySelector('#content');
const productThumbnail=storyboardRoot.querySelector('.sb-thumb');
const productReference=storyboardSnapshot.references.find(ref=>ref.role==='product');
if(productReference && productThumbnail)productReference.preview=productThumbnail.getAttribute('src');
storyboardRoot.querySelectorAll('.sb-cut').forEach(article=>{
 const ci=Number(article.dataset.clip),ki=Number(article.dataset.cut);
 const photo=article.querySelector('.sb-photo>img');
 if(photo)storyboardSnapshot.output.clips[ci].cuts[ki].frame=photo.getAttribute('src');
});
for(const change of storyboardSnapshot.reviewChanges || []){
 const cut=storyboardSnapshot.output.clips[change.clip-1]?.cuts[change.cut-1];
 if(cut?.frame)change.replacement.frame=cut.frame;
}
startStoryboard(storyboardSnapshot);`;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(project.analysis.productName || 'Storyboard')+' · Editable Storyboard</title></head><body><main id="content">'+markup+'</main><script>'+engine+'\nconst LOCKED_TEMPLATES='+json(templates)+';\n'+editor+'\n'+bootstrap+'<'+'/script></body></html>';
}

// The same bounded presentation function is embedded in hosted/offline HTML and PNG.
export function storyboardTheme(project) {
 const d=project.storyboardDesign;if(!d||!['editorial','cinema','adaptive','campaign'].includes(d.template))return null;
 const template=d.template,defaults={editorial:['#426952','#65765d','#fffefa'],cinema:['#dfb67b','#b0b7b2','#171b1c'],adaptive:['#8c286d','#537143','#fcf8fa'],campaign:['#70482e','#46613a','#f3e7d3']};
 const hex=(v,f)=>/^#[a-f0-9]{6}$/i.test(v||'')?v:f;
 const [primary,secondary,bg]=['primary','secondary','background'].map((k,i)=>hex(d[k],defaults[template][i]));
 const rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16));
 const mix=(a,b,t)=>'#'+rgb(a).map((v,i)=>Math.round(v*(1-t)+rgb(b)[i]*t).toString(16).padStart(2,'0')).join('');
 const lum=h=>rgb(h).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((s,v,i)=>s+v*[.2126,.7152,.0722][i],0);
 const contrast=(a,b)=>(Math.max(lum(a),lum(b))+.05)/(Math.min(lum(a),lum(b))+.05);
 const ink=b=>contrast('#ffffff',b)>=contrast('#202720',b)?'#ffffff':'#202720';
 const readable=(c,b)=>{if(contrast(c,b)>=4.5)return c;for(let t=.1;t<=1;t+=.1){const x=mix(c,ink(b),Math.min(t,1));if(contrast(x,b)>=4.5)return x;}return ink(b);};
 const card=template==='cinema'?mix(bg,ink(bg),.045):'#ffffff',hero=template==='adaptive'?mix(bg,primary,.07):bg;
 const radius=Math.min(20,Math.max(0,Number(d.radius)||0));
 const vars={brand:primary,secondary,paper:bg,ink:ink(bg),muted:readable('#73766e',bg),line:mix(bg,ink(bg),.18),card,'card-ink':ink(card),'card-accent':readable(primary,card),'card-muted':readable('#73766e',card),hero,'hero-ink':ink(hero),'hero-accent':readable(primary,hero),'on-brand':ink(primary),accent:readable(primary,bg),radius:radius+'px'};
 return {attributes:' data-design="'+template+'" style="'+Object.entries(vars).map(([k,v])=>'--sd-'+k+':'+v).join(';')+'"',css:`<style>
.sb[data-design]{background:var(--sd-paper);color:var(--sd-ink);border-color:var(--sd-line);border-radius:var(--sd-radius);--line:var(--sd-line);--muted:var(--sd-muted)}
.sb[data-design] .sb-eyebrow,.sb[data-design] .sb-clip-title{color:var(--sd-accent)}
.sb[data-design] .sb-main h1,.sb[data-design] .sb-product-copy b{color:var(--sd-ink)}
.sb[data-design] .sb-product-copy>p,.sb[data-design] .sb-layout,.sb[data-design] .sb-time,.sb[data-design] .sb-sequence-footer,.sb[data-design] .sb-footer{color:var(--sd-muted)}
.sb[data-design] .sb-cut{background:var(--sd-card);border-color:var(--sd-line);border-radius:var(--sd-radius)}
.sb[data-design] .sb-meta{background:var(--sd-card);border-color:var(--sd-line);color:var(--sd-card-ink)}
.sb[data-design] .sb-index,.sb[data-design] .sb-line{color:var(--sd-card-accent)}
.sb[data-design] .sb-index small,.sb[data-design] .sb-meta .sb-time,.sb[data-design] .sb-caption{color:var(--sd-card-muted)}
.sb[data-design] button{background:var(--sd-card);color:var(--sd-card-ink);border-color:var(--sd-line);border-radius:calc(var(--sd-radius)*.5)}
.sb[data-design] button:hover{background:var(--sd-card);border-color:var(--sd-brand)}
.sb[data-design] .sb-cut-actions{border-color:var(--sd-line)}
.sb[data-design] .sb-cut-actions button[aria-pressed=true],.sb[data-design] #sb-request{background:var(--sd-brand);color:var(--sd-on-brand);border-color:var(--sd-brand)}
.sb[data-design] .sb-status{color:var(--sd-accent)}
.sb[data-design] .sb-pin{background:var(--sd-brand);color:var(--sd-on-brand);border-color:#fff;border-radius:50%}
.sb[data-design] .sb-pin:hover{background:var(--sd-brand)}
.sb[data-design] .sb-thumb{background:#fff;border-color:var(--sd-line)}
.sb[data-design] .sb-specs span{border-color:var(--sd-line)}
.sb[data-design="editorial"]{border:0;padding:28px}
.sb[data-design="editorial"] h1{font:400 40px/1.07 Georgia,serif;letter-spacing:-1px}
.sb[data-design="editorial"] .sb-header{border-top:1px solid var(--sd-ink);padding-top:23px;gap:25px}
.sb[data-design="editorial"] .sb-cut{border:0;border-radius:2px}
.sb[data-design="editorial"] .sb-meta{padding:0 0 10px;border:0;align-items:baseline}
.sb[data-design="editorial"] .sb-index{font:400 28px/1 Georgia,serif}
.sb[data-design="editorial"] .sb-index small{display:none}
.sb[data-design="editorial"] .sb-copy{padding:14px 0 18px}
.sb[data-design="editorial"] .sb-cut-actions{padding:11px 0}
.sb[data-design="cinema"]{border:0;padding:25px}
.sb[data-design="cinema"] h1{font:750 36px/1.06 Arial,sans-serif;text-transform:uppercase}
.sb[data-design="cinema"] .sb-eyebrow,.sb[data-design="cinema"] .sb-meta,.sb[data-design="cinema"] .sb-specs,.sb[data-design="cinema"] .sb-sequence-footer{font-family:Consolas,'Courier New',monospace}
.sb[data-design="cinema"] .sb-header{border-bottom:1px solid var(--sd-line)}
.sb[data-design="cinema"] .sb-meta{font-size:11px}
.sb[data-design="cinema"] .sb-cut{border-radius:2px}
.sb[data-design="cinema"] .sb-index{font-size:12px}
.sb[data-design="cinema"] .sb-line{font-size:13px}
.sb[data-design="adaptive"]{border:0;padding:24px}
.sb[data-design="adaptive"] .sb-header{background:var(--sd-hero);color:var(--sd-hero-ink);border:1px solid var(--sd-line);border-left:5px solid var(--sd-brand);border-radius:var(--sd-radius);padding:24px;margin-bottom:23px}
.sb[data-design="adaptive"] .sb-main h1,.sb[data-design="adaptive"] .sb-product-copy b{color:var(--sd-hero-ink)}
.sb[data-design="adaptive"] .sb-header .sb-eyebrow{color:var(--sd-hero-accent)}
.sb[data-design="adaptive"] .sb-header .sb-product-copy>p,.sb[data-design="adaptive"] .sb-header .sb-layout{color:var(--sd-hero-ink);opacity:.85}
.sb[data-design="adaptive"] h1{font:650 36px/1.09 Arial,sans-serif;letter-spacing:-1px}
.sb[data-design="adaptive"] .sb-index{background:var(--sd-brand);color:var(--sd-on-brand);padding:6px;border-radius:calc(var(--sd-radius)*.4);font-size:12px}
.sb[data-design="adaptive"] .sb-index small{display:none}
.sb[data-design="adaptive"] .sb-line{border-left:2px solid var(--sd-secondary);padding-left:9px;font-size:13px}
.sb[data-design="campaign"]{border:0;border-radius:0;padding:23px}
.sb[data-design="campaign"] .sb-header{border-bottom:1px solid var(--sd-line);padding-bottom:18px;margin-bottom:18px}
.sb[data-design="campaign"] .sb-eyebrow{font:600 32px/1 Impact,'Arial Narrow',Arial,sans-serif;color:var(--sd-ink);letter-spacing:0}
.sb[data-design="campaign"] h1{font:600 18px/1.3 Arial,sans-serif;color:var(--sd-accent)}
.sb[data-design="campaign"] .sb-grid{gap:8px}
.sb[data-design="campaign"] .sb-cut{background:var(--sd-paper);border:1px solid var(--sd-line);border-radius:0}
.sb[data-design="campaign"] .sb-meta{padding:0;background:var(--sd-paper)}
.sb[data-design="campaign"] .sb-index{background:var(--sd-brand);color:var(--sd-on-brand);font-size:20px;padding:6px 8px}
.sb[data-design="campaign"] .sb-index small{display:none}
.sb[data-design="campaign"] .sb-meta .sb-time{padding:0 9px;color:var(--sd-muted)}
.sb[data-design="campaign"] .sb-copy{text-align:center;border-top:1px solid var(--sd-line)}
.sb[data-design="campaign"] .sb-line{font-size:12px;color:var(--sd-ink)}
.sb[data-design="campaign"] .sb-caption{font-size:11px;color:var(--sd-muted)}
@media(max-width:700px){.sb[data-design]{padding:17px}.sb[data-design] h1{font-size:29px}.sb[data-design="adaptive"] .sb-header{padding:18px;border-left-width:4px}.sb[data-design="campaign"] h1{font-size:18px}.sb[data-design="campaign"] .sb-eyebrow{font-size:29px}.sb[data-design="campaign"] .sb-grid{gap:8px}}
</style>`};
}

export {storyboardDocument as storyboardHtml};
