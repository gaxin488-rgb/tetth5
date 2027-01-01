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
  let focused = null, timer = 0, artwork = null, neighbors = [], revision = 0;
  const rect = el => el.getBoundingClientRect();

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
  }

  function setGeometry(card, wrap) {
    const r = rect(wrap), parent = rect(card.parentElement);
    const left = Math.max(10,parent.left + 3), right = Math.min(document.documentElement.clientWidth - 10,parent.right - 3);
    const available = right-left;
    if (r.width < 90 || available < r.width * 1.3) return false;
    const w = Math.min(560, r.width*2.65, available);
    const h = w*9/16;
    const x = Math.max(left,Math.min(r.left+r.width/2-w/2,right-w))-r.left;
    const y = (r.height-h)/2;
    card.style.setProperty('--cz-focus-x',x+'px');
    card.style.setProperty('--cz-focus-y',y+'px');
    card.style.setProperty('--cz-focus-w',w+'px');
    card.style.setProperty('--cz-focus-h',h+'px');
    return true;
  }

  function focus(card) {
    if (!desktop.matches || !card || card === focused || !app.contains(card)) return;
    clear();
    const wrap=card.querySelector('.poster-wrap');
    const link=wrap?.querySelector('.cz-poster-media');
    if (!wrap || !link) return;
    // Record the hovered card even if it cannot supply a backdrop, so a
    // failed or absent image never repeatedly starts loading on mousemove.
    focused=card;
    const thisRevision=revision;
    const backdrop=card.dataset.czBackdrop;
    const poster=link.querySelector('[data-cz-poster-image]');
    if (!backdrop || backdrop===poster?.getAttribute('src') || !setGeometry(card,wrap)) return;
    // Do not download all backdrops up front. A deliberate hover loads just one.
    timer=setTimeout(()=>{
      if (revision!==thisRevision || focused!==card || !card.isConnected || !desktop.matches) return;
      const img=new Image();
      artwork=img;
      img.className='cz-focus-backdrop';
      img.alt='';
      img.setAttribute('aria-hidden','true');
      img.decoding='async';
      img.onload=()=>{
        if (revision!==thisRevision || focused!==card || artwork!==img || !card.isConnected) return;
        // No portrait zoom fallback: stay normal until a wide image is ready.
        if (!img.naturalHeight || img.naturalWidth/img.naturalHeight<1.45) {
          img.remove(); artwork=null; return;
        }
        if (!setGeometry(card,wrap)) return;
        requestAnimationFrame(()=>{
          if (revision!==thisRevision || focused!==card || artwork!==img || !card.isConnected) return;
          card.parentElement.classList.add('cz-focus-shelf');
          const r=rect(card);
          // Dim nearby cards only once the actual landscape artwork is ready.
          for (const sibling of card.parentElement.children) {
            if (sibling===card || !sibling.matches(cardSelector)) continue;
            const n=rect(sibling);
            if (Math.abs(n.left-r.left)<r.width*3.2 && Math.abs(n.top-r.top)<r.height*1.15)
              neighbors.push(sibling);
          }
          for (const neighbor of neighbors) neighbor.classList.add('cz-card-dimmed');
          card.classList.add('cz-card-focused','cz-card-wide');
        });
      };
      img.onerror=()=>{if(artwork===img){img.remove();artwork=null;}};
      link.insertBefore(img,link.querySelector('.poster-play'));
      img.src=backdrop;
    },100);
  }

  function handlePointer(event){
    if(event.pointerType!=='mouse') return;
    const card=event.target.closest?.(cardSelector);
    if(card && card!==focused) focus(card);
  }
  app.addEventListener('pointerover',handlePointer);
  // Re-enter after scrolling/resize even if the pointer never left the card.
  app.addEventListener('pointermove',handlePointer);
  app.addEventListener('pointerout',event=>{
    if(focused && focused.contains(event.target) && !focused.contains(event.relatedTarget)) clear();
  });
  // Clear on changes of scroll geometry or routes; never trap keyboard focus.
  addEventListener('scroll',event=>{
    if(!focused)return;
    // A shelf's snap correction is not a page scroll. Keep focus through
    // internal adjustments; real user wheel/touch input clears explicitly.
    if(event?.target===focused.parentElement)return;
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
