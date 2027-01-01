/* CineZero — original scroll-scrubbed projector sequence, inspired by
   MotionSites' code-only Energy Fibres and Renaissance Film pull-back.
   No media asset, scroll interception, external runtime or autoplay. */
(() => {
  'use strict';
  const app = document.getElementById('app');
  if (!app || !window.matchMedia || !window.requestAnimationFrame) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const clamp = n => Math.max(0, Math.min(1, n));
  const ease = n => { n = clamp(n); return n*n*(3-2*n); };
  const mix = (a,b,t) => a+(b-a)*t;
  let state = null, raf = 0, scanNeeded = true;
  const isHome = () => /^(?:#home(?:\/1)?|#?)$/.test(location.hash);

  function teardown() {
    if (!state) return;
    const {hero, track, canvas, skip, sizeObserver} = state;
    sizeObserver?.disconnect();
    hero.classList.remove('cz-story-hero');
    hero.style.removeProperty('--cz-story-zoom');
    hero.style.removeProperty('--cz-story-light');
    hero.style.removeProperty('--cz-story-post');
    canvas.remove(); skip.remove();
    if (track.isConnected && track.contains(hero)) track.replaceWith(hero);
    state = null;
  }
  function scan() {
    const hero = isHome() && !reduced.matches ? app.querySelector('.cinema-home .cinema-feature') : null;
    if (state && hero !== state.hero) teardown();
    if (!hero || state || !hero.isConnected) return;
    const canvas = document.createElement('canvas');
    let ctx;
    try { ctx = canvas.getContext('2d', {alpha:true}); } catch { return; }
    if (!ctx) return;
    const track = document.createElement('div');
    track.className = 'cz-story-track';
    const spacer = document.createElement('div');
    spacer.className = 'cz-story-spacer';
    spacer.setAttribute('aria-hidden','true');
    canvas.className = 'cz-story-canvas';
    canvas.setAttribute('aria-hidden','true');
    const skip = document.createElement('button');
    skip.type = 'button';
    skip.className = 'cz-story-skip';
    skip.textContent = 'Khám phá thư viện ↓';
    skip.addEventListener('click', () => {
      const grid = app.querySelector('.cinema-poster-below');
      if (!grid) return;
      // Avoid hash navigation and preserve the catalogue page and controls.
      grid.querySelector('a')?.focus({preventScroll:true});
      grid.scrollIntoView({block:'start',behavior:reduced.matches?'instant':'smooth'});
    });
    hero.before(track);
    track.append(hero,spacer);
    hero.prepend(canvas);
    hero.append(skip);
    hero.classList.add('cz-story-hero');
    state = {hero,track,canvas,ctx,skip,w:0,h:0,dpr:0,travel:0,last:-1,lastPaint:-Infinity,painted:-1};
    if (typeof ResizeObserver === 'function') {
      state.sizeObserver = new ResizeObserver(() => schedule(true));
      state.sizeObserver.observe(hero);
    }
  }
  function dimensions(s) {
    const h=s.hero.offsetHeight, w=s.hero.clientWidth;
    if (!h || !w) return false;
    const mobile=window.innerWidth<=820;
    const room=window.innerHeight-8-(mobile?82:20);
    // Pin only when the entire feature fits; short/landscape screens use normal scroll.
    const travel=h<room-10 ? Math.round(mobile?Math.min(120,window.innerHeight*.16):Math.min(240,window.innerHeight*.34)) : 0;
    if (travel!==s.travel) {
      s.travel=travel;
      s.track.style.setProperty('--cz-story-travel',travel+'px');
      s.track.toggleAttribute('data-story-sticky',travel>0);
    }
    const dpr=Math.min(window.devicePixelRatio||1,1.5,Math.sqrt(900000/(w*h)));
    if (w!==s.w || h!==s.h || dpr!==s.dpr) {
      s.w=w;s.h=h;s.dpr=dpr;
      s.canvas.width=Math.max(1,Math.round(w*dpr));
      s.canvas.height=Math.max(1,Math.round(h*dpr));
      s.ctx.setTransform(dpr,0,0,dpr,0,0);
      s.last=-1;s.painted=-1;s.lastPaint=-Infinity;
    }
    return true;
  }
  function paint(s,p) {
    const {ctx,w,h}=s;
    const compact=w<650, cx=w*(compact?.69:.77), cy=h*(compact?.25:.42);
    const radius=Math.min(w*(compact?.38:.245),h*.51);
    const morph=ease((p-.13)/.57), release=ease((p-.67)/.33);
    const strength=(1-release*.86)*(compact?.55:.85);
    ctx.clearRect(0,0,w,h);
    // Lens glow, fan and iris use a deterministic scroll position, so reverse is exact.
    const glow=ctx.createRadialGradient(cx,cy,0,cx,cy,radius*1.55);
    glow.addColorStop(0,'rgba(255,205,111,'+(strength*.14)+')');
    glow.addColorStop(.56,'rgba(190,119,54,'+(strength*.075)+')');
    glow.addColorStop(1,'rgba(190,119,54,0)');
    ctx.fillStyle=glow;ctx.fillRect(0,0,w,h);
    const n=compact?38:72;
    for(let i=0;i<n;i++){
      const k=i/(n-1), a=k*Math.PI*2+p*.85;
      const fanY=h*(.02+k*.95);
      const x0=mix(w*1.06,cx+Math.cos(a)*radius*1.32,morph);
      const y0=mix(fanY,cy+Math.sin(a)*radius*1.32,morph);
      const x1=mix(cx+.12*w,cx+Math.cos(a+.58)*radius*.70,morph);
      const y1=mix(cy+(k-.5)*h*.32,cy+Math.sin(a+.58)*radius*.70,morph);
      const x2=mix(cx-.11*w,cx+Math.cos(a+1.1)*radius*.37,morph);
      const y2=mix(cy+(k-.5)*h*.20,cy+Math.sin(a+1.1)*radius*.37,morph);
      const x3=mix(w*.38,cx+Math.cos(a+1.6)*radius*.34,morph);
      const y3=mix(cy+(k-.5)*h*.12,cy+Math.sin(a+1.6)*radius*.34,morph);
      ctx.beginPath();ctx.moveTo(x0,y0);ctx.bezierCurveTo(x1,y1,x2,y2,x3,y3);
      ctx.strokeStyle='rgba(237,185,104,'+(strength*(.10+.22*Math.sin(Math.PI*k)))+')';
      ctx.lineWidth=i%8===0?1.55:.65;ctx.stroke();
    }
    // Camera aperture: thin arcs rotate open, then let the catalogue take over.
    ctx.save();ctx.translate(cx,cy);ctx.rotate(p*.8);
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3;
      ctx.beginPath();
      ctx.arc(0,0,radius*(.73+release*.28),a+.05,a+.82);
      ctx.strokeStyle='rgba(255,220,157,'+(morph*strength*.71)+')';
      ctx.lineWidth=1.6;ctx.stroke();
      ctx.beginPath();ctx.arc(0,0,radius*.47,a+.17,a+.78);
      ctx.strokeStyle='rgba(255,222,167,'+(morph*strength*.38)+')';ctx.lineWidth=.9;ctx.stroke();
    }
    ctx.restore();
    // Widescreen viewfinder corners recede at the last beat.
    const frame=morph*(1-release*.7), inset=12+release*16, len=Math.min(42,w*.09);
    ctx.strokeStyle='rgba(245,211,152,'+(frame*.69)+')';ctx.lineWidth=1.25;
    for(const [x,y,sx,sy] of [[inset,inset,1,1],[w-inset,inset,-1,1],[inset,h-inset,1,-1],[w-inset,h-inset,-1,-1]]){
      ctx.beginPath();ctx.moveTo(x+sx*len,y);ctx.lineTo(x,y);ctx.lineTo(x,y+sy*len);ctx.stroke();
    }
  }
  function render(ts=performance.now()) {
    raf=0;
    if (scanNeeded) {scanNeeded=false;scan();if(state) dimensions(state);}
    if(!state || reduced.matches || !isHome() || !state.hero.isConnected) return;
    const s=state;
    if(!s.w || !s.h) return;
    const rect=s.track.getBoundingClientRect();
    if (rect.bottom<0 || rect.top>window.innerHeight) return;
    const p=clamp((8-rect.top)/(s.travel||Math.min(s.h*.75,300)));
    if(Math.abs(s.last-p)>=.0008){
      s.last=p;
      s.hero.style.setProperty('--cz-story-zoom',(1.15-.15*ease(p)).toFixed(4));
      s.hero.style.setProperty('--cz-story-light',(18+64*ease(p)).toFixed(2)+'%');
      s.hero.style.setProperty('--cz-story-post',(8*ease(p)).toFixed(2)+'px');
      s.track.dataset.storyProgress=p.toFixed(4);
    }
    if(Math.abs(s.painted-p)<.0008)return;
    // Keep CSS motion synchronous with scrolling; cap the elaborate canvas
    // redraw to ~30 fps and always paint the final progress after a fast scroll.
    if(ts-s.lastPaint<32){schedule();return;}
    paint(s,p);s.painted=p;s.lastPaint=ts;
  }
  function schedule(rescan=false) {
    if(rescan) scanNeeded=true;
    if(!raf) raf=window.requestAnimationFrame(render);
  }
  window.addEventListener('scroll',()=>schedule(),{passive:true});
  window.addEventListener('resize',()=>schedule(true),{passive:true});
  window.addEventListener('hashchange',()=>schedule(true));
  if(reduced.addEventListener) reduced.addEventListener('change',()=>schedule(true));
  else reduced.addListener?.(()=>schedule(true));
  if(typeof MutationObserver==='function') new MutationObserver(records=>{
    const relevant=node=>node?.matches?.('.cinema-home,.cinema-feature,.cz-story-track')||node?.querySelector?.('.cinema-feature');
    if(records.some(r=>r.target===app||[...r.addedNodes,...r.removedNodes].some(relevant)))schedule(true);
  }).observe(app,{childList:true,subtree:true});
  schedule(true);
})();
