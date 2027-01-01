// A focused catalogue card morphs from its portrait into its existing wide
// artwork, without changing grid geometry or loading any video.
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app || !window.matchMedia) return;
  // Mouse input can be available even on hybrid touch PCs. Reduced motion disables animation, not the focus state.
  const desktop = matchMedia('(min-width: 651px)');
  app.dataset.czFocusReady = 'true';
  const cardSelector = '.cinema-card[data-cz-backdrop]';
  let focused = null, timer = 0, artwork = null, neighbors = [], revision = 0, focusBounds=null, lastPoint=null;
  const rect = el => el.getBoundingClientRect();
  // A card's original poster stays the hit area, independent of the enlarged
  // backdrop link or a still-animating neighbouring thumbnail's scale.
  function originalPosterBounds(wrap){
    const r=rect(wrap),w=wrap.offsetWidth||r.width,h=wrap.offsetHeight||r.height;
    const x=r.left+(r.width-w)/2,y=r.top+(r.height-h)/2;
    return {left:x,right:x+w,top:y,bottom:y+h,width:w,height:h};
  }
  const inside=(bounds,point)=>Boolean(bounds&&point&&point.x>=bounds.left&&point.x<bounds.right&&point.y>=bounds.top&&point.y<bounds.bottom);
  const pointOf=event=>Number.isFinite(event.clientX)&&Number.isFinite(event.clientY)?{x:event.clientX,y:event.clientY}:null;
  // Give the short backdrop transition priority over decorative painting.
  const prioritizeMotion=()=>document.dispatchEvent?.(new Event('cz-backdrop-priority'));
  const HOVER_DELAY_MS=35, CACHE_LIMIT=4, CACHE_PIXELS=6000000;
  const decodedBackdrops=new Map();
  function cacheImage(url,img){
    const pixels=img.naturalWidth*img.naturalHeight;
    if(pixels>CACHE_PIXELS)return;
    decodedBackdrops.delete(url);
    decodedBackdrops.set(url,img);
    let total=0;
    for(const value of decodedBackdrops.values())total+=value.naturalWidth*value.naturalHeight;
    while(decodedBackdrops.size>CACHE_LIMIT||total>CACHE_PIXELS){
      const [key,value]=decodedBackdrops.entries().next().value;
      total-=value.naturalWidth*value.naturalHeight;
      decodedBackdrops.delete(key);
    }
  }

  function clear() {
    revision++;
    clearTimeout(timer);
    timer = 0;
    for (const card of neighbors) card.classList.remove('cz-card-dimmed');
    neighbors = [];
    if (focused) {
      focused.parentElement?.classList.remove('cz-focus-shelf');
      focused.classList.remove('cz-card-focused','cz-card-wide');
      for (const key of ['--cz-focus-x','--cz-focus-y','--cz-focus-w','--cz-focus-h'])
        focused.style.removeProperty(key);
    }
    if (artwork) {
      artwork.onload = artwork.onerror = null;
      artwork.remove();
      artwork = null;
    }
    focused = null;
    focusBounds=null;
  }

  function geometry(card,wrap){
    const r=originalPosterBounds(wrap),parent=rect(card.parentElement);
    const left=Math.max(10,parent.left+3),right=Math.min(document.documentElement.clientWidth-10,parent.right-3);
    const available=right-left;
    if(r.width<90||available<r.width*1.3)return null;
    const w=Math.min(560,r.width*2.65,available),h=w*9/16;
    const x=Math.max(left,Math.min(r.left+r.width/2-w/2,right-w))-r.left;
    return {x,y:(r.height-h)/2,w,h};
  }

  function focus(card,bounds){
    if(!desktop.matches||!card||card===focused||!app.contains(card))return;
    clear();
    const wrap=card.querySelector('.poster-wrap'),link=wrap?.querySelector('.cz-poster-media');
    if(!wrap||!link)return;
    focused=card;focusBounds=bounds||originalPosterBounds(wrap);
    const thisRevision=revision,backdrop=card.dataset.czBackdrop;
    const poster=link.querySelector('[data-cz-poster-image]');
    if(!backdrop||backdrop===poster?.getAttribute('src'))return;
    prioritizeMotion();
    const current=()=>revision===thisRevision&&focused===card&&card.isConnected&&desktop.matches;
    function show(img){
      if(!current()||artwork!==img)return;
      prioritizeMotion();
      requestAnimationFrame(()=>{
        if(!current()||artwork!==img)return;
        // Batch layout reads before class/style writes. On large catalogues
        // only inspect a bounded set around the card, never the entire grid.
        const g=geometry(card,wrap);if(!g)return;
        const r=rect(card),siblings=card.parentElement.children;
        const index=Array.prototype.indexOf.call(siblings,card);
        for(let i=Math.max(0,index-12);i<Math.min(siblings.length,index+13);i++){
          const sibling=siblings[i];
          if(sibling===card||!sibling.matches(cardSelector))continue;
          const n=rect(sibling);
          if(Math.abs(n.left-r.left)<r.width*3.2&&Math.abs(n.top-r.top)<r.height*1.15)neighbors.push(sibling);
        }
        card.style.setProperty('--cz-focus-x',g.x+'px');
        card.style.setProperty('--cz-focus-y',g.y+'px');
        card.style.setProperty('--cz-focus-w',g.w+'px');
        card.style.setProperty('--cz-focus-h',g.h+'px');
        card.parentElement.classList.add('cz-focus-shelf');
        for(const neighbor of neighbors)neighbor.classList.add('cz-card-dimmed');
        card.classList.add('cz-card-focused','cz-card-wide');
      });
    }
    const cached=decodedBackdrops.get(backdrop);
    if(cached){
      cacheImage(backdrop,cached);
      artwork=cached;
      link.insertBefore(cached,link.querySelector('.poster-play'));
      show(cached);
      return;
    }
    // A brief intent delay avoids downloading every card when sweeping
    // across a row. Only the hovered image receives high fetch priority.
    timer=setTimeout(()=>{
      if(!current())return;
      const img=new Image();
      artwork=img;
      img.className='cz-focus-backdrop';
      img.alt='';
      img.setAttribute('aria-hidden','true');
      img.decoding='async';
      img.fetchPriority='high';
      img.onload=()=>{
        if(!current()||artwork!==img)return;
        if(!img.naturalHeight||img.naturalWidth/img.naturalHeight<1.45){
          img.remove();artwork=null;return;
        }
        const ready=()=>{
          if(!current()||artwork!==img)return;
          cacheImage(backdrop,img);
          show(img);
        };
        // Decode before revealing the backdrop so the animation cannot
        // compete with a first large raster decode.
        if(typeof img.decode==='function')img.decode().then(ready,ready);
        else ready();
      };
      img.onerror=()=>{if(artwork===img){img.remove();artwork=null;}};
      link.insertBefore(img,link.querySelector('.poster-play'));
      img.src=backdrop;
    },HOVER_DELAY_MS);
  }

  function tryFocus(target,point,excluded=null){
    const card=target?.closest?.(cardSelector);
    if(!card||card===excluded||!app.contains(card)||!desktop.matches)return;
    const wrap=card.querySelector('.poster-wrap');
    if(!wrap)return;
    const bounds=originalPosterBounds(wrap);
    if(inside(bounds,point))focus(card,bounds);
  }
  function handlePointer(event){
    if(event.pointerType!=='mouse')return;
    const point=pointOf(event);if(!point)return;
    lastPoint=point;
    if(focused){
      if(inside(focusBounds,point))return;
      const old=focused;clear();
      // The event target may still be the now-collapsed overlay. Re-hit-test
      // only on boundary exit, not on every movement within the poster.
      const target=document.elementFromPoint?.(point.x,point.y)||event.target;
      tryFocus(target,point,old);return;
    }
    tryFocus(event.target,point);
  }
  app.addEventListener('pointerover',handlePointer,{passive:true});
  app.addEventListener('pointermove',handlePointer,{passive:true});
  app.addEventListener('pointerout',event=>{
    if(event.pointerType&&event.pointerType!=='mouse')return;
    if(!focused||!focused.contains(event.target))return;
    if(!event.relatedTarget){clear();lastPoint=null;return;}
    const point=pointOf(event);
    if(!point||inside(focusBounds,point))return;
    lastPoint=point;
    const old=focused;clear();
    const target=document.elementFromPoint?.(point.x,point.y)||event.relatedTarget;
    tryFocus(target,point,old);
  },{passive:true});
  // Clear on changes of scroll geometry or routes; never trap keyboard focus.
  addEventListener('scroll',event=>{
    if(!focused)return;
    // A shelf's snap correction is not a page scroll. Keep focus through
    // internal adjustments; real user wheel/touch input clears explicitly.
    if(event?.target===focused.parentElement){
      const wrap=focused.querySelector('.poster-wrap');
      if(!wrap){clear();return;}
      focusBounds=originalPosterBounds(wrap);
      if(lastPoint&&!inside(focusBounds,lastPoint))clear();
      return;
    }
    clear();
  },{passive:true,capture:true});
  addEventListener('wheel',()=>{if(focused)clear();},{passive:true,capture:true});
  addEventListener('touchstart',()=>{if(focused)clear();},{passive:true,capture:true});
  addEventListener('resize',()=>{if(focused)clear();},{passive:true});
  addEventListener('hashchange',clear);
  addEventListener('blur',clear);
  desktop.addEventListener?.('change',clear);
  document.addEventListener('keydown',event=>{if(event.key==='Escape'&&focused)clear();});
  const observer=new MutationObserver(()=>{if(focused&&!app.contains(focused))clear();});
  observer.observe(app,{childList:true,subtree:true});
})();
