/* Popcat Cursor, Cursor Team, cursor.cc #159595 (Creative Commons, no attribution).
   Open image: original cursor selected by the user. Closed image: Popcat (unpoped),
   dragon7373, cursor.cc #182483 (Creative Commons, no attribution).
   CSS crops/flips the alternate photo to match the selected head framing. */
(() => {
  'use strict';
  const fine = window.matchMedia('(any-pointer: fine)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const forced = window.matchMedia('(forced-colors: active)');
  const openFace = 'data:image/png;base64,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';
  const closedFace = 'data:image/png;base64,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';
  // Use the browser's native cursor rather than an absolutely positioned
  // image following pointermove. No per-motion DOM/style writes or frame lag.
  const body=document.body;
  const nativeTargets='input,textarea,select,option,[contenteditable]:not([contenteditable=false]),video,audio,iframe,.native-player,.player-shell,.player-wrap';
  const openPreload=new Image(),closedPreload=new Image();
  let loaded=false,closedReady=false,shown=false,closed=false,downAt=0,releaseTimer=null;
  let lastTarget=null,x=0,y=0,hasMouse=false,scrollFrame=0;
  body.style.setProperty('--cz-popcat-open','url("'+openFace+'") 0 0');
  openPreload.onload=()=>{loaded=true;};
  openPreload.src=openFace;
  closedPreload.onload=()=>{
    // Bake the existing CSS mirror/crop once, preserving the old hotspot.
    try{
      const c=document.createElement('canvas');c.width=c.height=44;
      const ctx=c.getContext('2d');
      if(!ctx)return;
      ctx.translate(44,0);ctx.scale(-1,1);
      const points=[[0,0],[100,0],[100,48],[80,57],[62,60],[45,61],[29,58],[14,48],[0,43]];
      ctx.beginPath();
      points.forEach(([px,py],i)=>ctx[i?'lineTo':'moveTo'](px*.44,py*.44));
      ctx.closePath();ctx.clip();ctx.drawImage(closedPreload,0,0,44,44);
      body.style.setProperty('--cz-popcat-closed','url("'+c.toDataURL('image/png')+'") 6 2');
      closedReady=true;
    }catch{/* Native open cursor remains usable on constrained browsers. */}
  };
  closedPreload.src=closedFace;
  const allowed=target=>loaded&&fine.matches&&!forced.matches&&!document.hidden&&!document.fullscreenElement
    &&target instanceof Element&&!target.closest(nativeTargets);
  function setFace(next){
    next=Boolean(next&&closedReady&&shown);
    if(closed===next)return;
    closed=next;
    body.classList.toggle('cz-popcat-closed',closed);
  }
  function cancelRelease(){if(releaseTimer!==null){clearTimeout(releaseTimer);releaseTimer=null;}}
  function hide(){
    lastTarget=null;cancelRelease();setFace(false);
    if(shown){shown=false;body.classList.remove('cz-popcat-active');}
  }
  function updateTarget(target){
    if(!allowed(target)){hide();return;}
    if(!shown){shown=true;body.classList.add('cz-popcat-active');}
    lastTarget=target;
  }
  function move(event){
    if(event.pointerType!=='mouse'){hasMouse=false;hide();return;}
    x=event.clientX;y=event.clientY;hasMouse=true;
    // Merely record the pointer on the same element; native rendering
    // follows its actual hotspot independently of JavaScript.
    if(event.target!==lastTarget||!shown)updateTarget(event.target);
  }
  function press(event){
    move(event);
    if(!shown||event.button!==0)return;
    cancelRelease();downAt=performance.now();setFace(true);
  }
  function release(event){
    if(event.pointerType!=='mouse'||event.button!==0||!closed)return;
    cancelRelease();
    const remaining=reduced.matches?0:Math.max(0,130-(performance.now()-downAt));
    if(remaining===0)setFace(false);
    else releaseTimer=setTimeout(()=>{releaseTimer=null;setFace(false);},remaining);
  }
  function reset(){hasMouse=false;hide();}
  document.addEventListener('pointermove',move,{passive:true});
  document.addEventListener('pointerover',move,{passive:true});
  document.addEventListener('pointerdown',press,{passive:true});
  window.addEventListener('pointerup',release,{passive:true,capture:true});
  document.addEventListener('pointerout',event=>{
    if(event.pointerType!=='mouse')return;
    if(!event.relatedTarget)reset();
    else if(event.relatedTarget!==lastTarget)updateTarget(event.relatedTarget);
  },{passive:true});
  document.addEventListener('pointercancel',reset,{passive:true});
  document.addEventListener('visibilitychange',reset);
  document.addEventListener('fullscreenchange',reset);
  window.addEventListener('hashchange',reset,{capture:true});
  window.addEventListener('blur',reset);
  window.addEventListener('scroll',()=>{
    if(!hasMouse||scrollFrame)return;
    scrollFrame=window.requestAnimationFrame(()=>{
      scrollFrame=0;
      if(hasMouse)updateTarget(document.elementFromPoint(x,y));
    });
  },{passive:true,capture:true});
  fine.addEventListener?.('change',reset);
  forced.addEventListener?.('change',reset);
  reduced.addEventListener?.('change',()=>{cancelRelease();setFace(false);});
})();
