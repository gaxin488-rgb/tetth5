/* Subtle, local poster palette. Samples only a currently loaded image, never
   fetches an image again, never reads or transmits anything except RGB colors. */
export function posterColor(pixels){
  const bins=Array.from({length:12},()=>({r:0,g:0,b:0,w:0}));let neutral=0,n=0;
  for(let i=0;i+3<pixels.length;i+=4){
    const [r,g,b,a]=[pixels[i],pixels[i+1],pixels[i+2],pixels[i+3]];
    if(a<180)continue;
    const hi=Math.max(r,g,b),lo=Math.min(r,g,b),d=hi-lo;
    if(hi<35)continue;
    neutral+=(r+g+b)/3;n++;
    if(d<23||hi>243&&lo>210)continue;
    let hue=hi===r?(g-b)/d:hi===g?2+(b-r)/d:4+(r-g)/d;
    hue=(hue+6)%6;
    const bin=bins[Math.floor(hue*2)%12],w=(d/255)*Math.min(1,hi/130);
    bin.r+=r*w;bin.g+=g*w;bin.b+=b*w;bin.w+=w;
  }
  const best=bins.reduce((a,b)=>a.w>b.w?a:b);
  if(best.w<.35){if(!n)return null;const v=Math.max(85,Math.min(150,Math.round(neutral/n)));return [v,v,v];}
  const rgb=[best.r,best.g,best.b].map(v=>v/best.w);
  const scale=Math.max(1,155/Math.max(...rgb));
  return rgb.map(v=>Math.min(255,Math.round(v*scale)));
}
export function startPosterAmbient(win=window,doc=document){
  const app=doc.getElementById("app");if(!app)return;
  const sample=doc.createElement("canvas"),cache=new WeakMap();
  const style=doc.body.style,cardSelector=".movie-card,.cinema-feature,.detail-hero";
  const imageSelector="img[data-cz-poster-image],img.detail-poster";
  let hover=null,focus=null,selected=null,raf=0,last="",projectionImg=null,projectionSrc="",layerIndex=0,quietTimer=0,quiet=false,quietUntil=0;
  const contentBusy=()=>app.getAttribute?.('aria-busy')==='true';
  const clock=()=>win.performance?.now?.()??Date.now();
  const layers=[];
  function clearProjection(){
    for(const c of layers)c.style.opacity="0";
    projectionImg=null;projectionSrc="";
  }
  function project(img){
    const src=img?.currentSrc||img?.src;
    if(!src||!img.complete||!img.naturalWidth){clearProjection();return false;}
    if(projectionImg===img&&projectionSrc===src)return true;
    // Cross-origin pixels cannot be read, but the already-loaded poster may be
    // drawn to an intentionally tiny canvas and blurred as pure ambient color.
    // No loading, CORS changes, network calls or pixel readback are required.
    if(!layers.length)for(let i=0;i<2;i++){
      const c=doc.createElement("canvas");c.width=c.height=3;c.className="cz-poster-projection";
      c.setAttribute("aria-hidden","true");c.style.opacity="0";doc.body.prepend(c);layers.push(c);
    }
    layerIndex=1-layerIndex;const c=layers[layerIndex],prev=layers[1-layerIndex];
    try{
      c.width=c.height=3;const ctx=c.getContext("2d",{alpha:true});if(!ctx){clearProjection();return false;}
      ctx.drawImage(img,0,0,3,3);prev.style.opacity="0";c.style.opacity=".30";projectionImg=img;projectionSrc=src;return true;
    }catch{clearProjection();return false;}
  }
  function eligible(){return !/^#(?:watch|admin)(?:\/|$)/.test(win.location.hash)&&!app.querySelector(".watch-page");}
  function color(img){
    if(!img?.complete||!img.naturalWidth)return null;
    const src=img.currentSrc||img.src,old=cache.get(img);if(old?.src===src)return old.rgb;
    let rgb=null;
    try{
      // Reset the tiny canvas so one cross-origin image cannot taint another.
      sample.width=sample.height=14;
      const ctx=sample.getContext("2d",{willReadFrequently:true});
      if(ctx){ctx.drawImage(img,0,0,14,14);rgb=posterColor(ctx.getImageData(0,0,14,14).data);}
    }catch{/* A cross-origin photo without CORS retains the ordinary seasonal color. */}
    cache.set(img,{src,rgb});return rgb;
  }
  function set(rgb,img=null){
    const value=rgb?`rgb(${rgb.join(" ")} / .30)`:"transparent";
    if(value!==last){last=value;style.setProperty("--cz-poster-light",value);}
    if(rgb){clearProjection();doc.body.dataset.czPosterTone=rgb.join(",");}
    else if(project(img))doc.body.dataset.czPosterTone="projection";
    else delete doc.body.dataset.czPosterTone;
  }
  function refresh(){
    raf=0;
    if(quiet||contentBusy())return;
    if(!eligible()){hover=focus=selected=null;set(null);return;}
    if(hover&&!app.contains(hover))hover=null;if(focus&&!app.contains(focus))focus=null;
    selected=(hover||focus||app.querySelector(".detail-hero,.cinema-feature"))?.querySelector(imageSelector)||null;
    set(color(selected),selected);
  }
  function queue(){if(!quiet&&!raf)raf=win.requestAnimationFrame(refresh);}
  // Keep the current lighting visible and defer palette sampling until the
  // hovered backdrop has finished moving; repeated hovers extend the lease.
  function prioritize(duration=280){
    quietUntil=Math.max(quietUntil,clock()+duration);
    if(!quiet){quiet=true;doc.body.dataset.czBackdropBusy='true';}
    if(raf){win.cancelAnimationFrame(raf);raf=0;}
    // Retain a single wake-up while wheel events extend the quiet period.
    // Avoid cancelling/creating a timer for every trackpad scroll event.
    if(!quietTimer){
      const wake=()=>{
        const remaining=quietUntil-clock();
        if(remaining>0){quietTimer=win.setTimeout(wake,remaining);return;}
        quietTimer=0;quiet=false;quietUntil=0;delete doc.body.dataset.czBackdropBusy;queue();
      };
      quietTimer=win.setTimeout(wake,Math.max(0,quietUntil-clock()));
    }
  }
  function releasePriority(){
    if(quietTimer)win.clearTimeout(quietTimer);
    quietTimer=0;quiet=false;quietUntil=0;delete doc.body.dataset.czBackdropBusy;
  }
  doc.addEventListener('cz-backdrop-priority',()=>prioritize(280));
  for(const type of ['wheel','scroll','touchmove'])win.addEventListener(type,()=>prioritize(160),{passive:true,capture:true});
  const card=node=>node?.closest?.(cardSelector);
  app.addEventListener("pointerover",e=>{if(e.pointerType==="touch")return;const c=card(e.target);if(c&&c!==hover){hover=c;queue();}},{passive:true});
  app.addEventListener("pointerout",e=>{if(e.pointerType==="touch")return;if(hover&&!hover.contains(e.relatedTarget)){hover=card(e.relatedTarget)||null;queue();}},{passive:true});
  app.addEventListener("focusin",e=>{focus=card(e.target)||null;queue();});
  app.addEventListener("focusout",e=>{focus=card(e.relatedTarget)||null;queue();});
  app.addEventListener("load",e=>{if(e.target===selected||e.target?.matches?.(imageSelector))queue();},true);
  win.addEventListener("hashchange",()=>{releasePriority();hover=focus=selected=null;prioritize(180);});
  if(typeof win.MutationObserver==="function")new win.MutationObserver(queue).observe(app,{childList:true,subtree:false,attributes:true,attributeFilter:['aria-busy']});
  // Initial data/render and image decode take priority over decorative sampling.
  if(doc.readyState||contentBusy())prioritize(220);else queue();
}
if(typeof window!=="undefined"&&typeof document!=="undefined")startPosterAmbient();
