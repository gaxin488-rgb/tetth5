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
  const closedPreload = new Image();
  let closedReady = false;
  closedPreload.onload = () => { closedReady = true; };
  closedPreload.src = closedFace;
  const visual = new Image(32, 32);
  visual.id = 'cz-popcat-cursor';
  visual.alt = '';
  visual.setAttribute('aria-hidden', 'true');
  visual.draggable = false;
  visual.hidden = true;
  const nativeTargets = 'input,textarea,select,option,[contenteditable]:not([contenteditable=false]),video,audio,iframe,.native-player,.player-shell,.player-wrap';
  let loaded = false, shown = false, x = 0, y = 0, bounce = null;
  let closed = false, downAt = 0, releaseTimer = null;
  function setFace(next) {
    next = Boolean(next && closedReady);
    if (closed === next) return;
    closed = next;
    visual.dataset.closed = String(closed);
    visual.src = closed ? closedFace : openFace;
  }
  function cancelRelease() { if (releaseTimer !== null) { clearTimeout(releaseTimer); releaseTimer = null; } }
  // A single tapered ribbon follows the center of the cursor. Its sampled
  // path is smoothed with quadratic interpolation, not separate fixed streaks.
  let trailCanvas = null, trailCtx = null, trailFrame = null, trailPoints = [], wheelTrail = false;
  const trailLifetime = () => reduced.matches ? 240 : 680;
  function clearTrail() {
    trailPoints = []; wheelTrail=false;
    if (trailFrame !== null) { window.cancelAnimationFrame(trailFrame); trailFrame = null; }
    if (trailCanvas) trailCanvas.hidden = true;
  }
  function ensureTrailCanvas() {
    if (!trailCanvas) {
      trailCanvas = document.createElement('canvas');
      trailCanvas.id = 'cz-cursor-trail';
      trailCanvas.setAttribute('aria-hidden', 'true');
      trailCanvas.hidden = true;
      trailCtx = trailCanvas.getContext('2d');
      if (trailCtx) document.body.append(trailCanvas);
    }
    if (!trailCtx) return false;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    if (trailCanvas.width !== width || trailCanvas.height !== height) {
      trailCanvas.width = width; trailCanvas.height = height;
    }
    trailCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
    return true;
  }
  // Sample a smooth curve that begins and ends at the actual input points.
  function smoothTrail(points) {
    if (points.length < 2) return points;
    if (points.length === 2) {
      const [a,b]=points;
      return Array.from({length:9},(_,i)=>{const u=i/8;return {x:a.x+(b.x-a.x)*u,y:a.y+(b.y-a.y)*u,t:a.t+(b.t-a.t)*u};});
    }
    const out = [points[0]];
    const mid = (a,b) => ({x:(a.x+b.x)/2,y:(a.y+b.y)/2,t:(a.t+b.t)/2});
    for (let i=1;i<points.length-1;i++) {
      const a = out[out.length-1], b = points[i], c = mid(b,points[i+1]);
      for (let j=1;j<=4;j++) {
        const u=j/4, v=1-u;
        out.push({x:v*v*a.x+2*u*v*b.x+u*u*c.x,
          y:v*v*a.y+2*u*v*b.y+u*u*c.y,t:v*v*a.t+2*u*v*b.t+u*u*c.t});
      }
    }
    out.push(points[points.length-1]);
    return out;
  }
  // Scroll-only five-point stars. They drift away from the cursor and fade;
  // the native wheel scroll and the normal pointer comet stay unchanged.
  function drawWheelStars(ctx, now, center) {
    const elapsed=Math.max(0,now-wheelAt), life=trailLifetime();
    const fade=Math.max(0,1-elapsed/life);
    const drift=reduced.matches ? 0 : elapsed*.075;
    const scale=1+Math.min(.3,(wheelDistance-95)/400);
    const stars=[
      {side:0,back:.22,r:13,color:'#e5faff',glow:'#42bdff',alpha:1},
      {side:-15,back:.43,r:8,color:'#b59aff',glow:'#9060ff',alpha:.86},
      {side:16,back:.60,r:7,color:'#95d8ff',glow:'#4b9bff',alpha:.70}
    ];
    for (const star of stars) {
      const cx=center.x+star.side, cy=center.y-wheelDir*(wheelDistance*star.back+drift);
      const radius=star.r*scale*(.85+.15*fade);
      const rotation=-Math.PI/2+(reduced.matches?0:wheelDir*elapsed*.0012);
      ctx.globalAlpha=fade*star.alpha;
      ctx.shadowColor=star.glow;ctx.shadowBlur=9;
      ctx.fillStyle=star.color;
      ctx.beginPath();
      for (let k=0;k<10;k++) {
        const angle=rotation+k*Math.PI/5, r=k%2===0?radius:radius*.46;
        const px=cx+Math.cos(angle)*r, py=cy+Math.sin(angle)*r;
        if (k===0) ctx.moveTo(px,py);else ctx.lineTo(px,py);
      }
      ctx.closePath();ctx.fill();
    }
    ctx.globalAlpha=1;ctx.shadowBlur=0;
  }
  function renderTrail(now) {
    trailFrame = null;
    const life=trailLifetime();
    trailPoints=trailPoints.filter(p => now-p.t < life);
    if (trailPoints.length < 2 || !shown || !ensureTrailCanvas()) {
      if (trailCanvas) trailCanvas.hidden=true;
      return;
    }
    const ctx=trailCtx, curve=smoothTrail(trailPoints);
    ctx.clearRect(0,0,window.innerWidth,window.innerHeight);
    if (wheelTrail) {
      drawWheelStars(ctx,now,curve[curve.length-1]);
      trailCanvas.hidden=false;
      trailFrame=window.requestAnimationFrame(renderTrail);
      return;
    }
    // A cool comet has a broad, soft violet wake and a fine cyan core.
    // Both share the same smoothed path; no detached star or particles.
    const first=curve[0], last=curve[curve.length-1];
    const fresh=Math.max(0,1-(now-last.t)/life);
    function ribbon(radiusAt, stops, fallback, glow, blur, alpha) {
      const left=[], right=[];
      let tipX=0, tipY=0, tipRadius=0;
      for (let i=0;i<curve.length;i++) {
        const p=curve[i], a=curve[Math.max(0,i-1)], b=curve[Math.min(curve.length-1,i+1)];
        const dx=b.x-a.x, dy=b.y-a.y, d=Math.hypot(dx,dy)||1;
        const progress=i/(curve.length-1);
        const radius=radiusAt(progress);
        left.push({x:p.x-dy/d*radius,y:p.y+dx/d*radius});
        right.push({x:p.x+dy/d*radius,y:p.y-dx/d*radius});
        if (i===curve.length-1) {tipX=dx/d;tipY=dy/d;tipRadius=radius;}
      }
      ctx.globalAlpha=alpha*fresh;
      ctx.shadowColor=glow; ctx.shadowBlur=blur;
      if (Math.hypot(last.x-first.x,last.y-first.y)>4) {
        const color=ctx.createLinearGradient(first.x,first.y,last.x,last.y);
        for (const [offset,value] of stops) color.addColorStop(offset,value);
        ctx.fillStyle=color;
      } else ctx.fillStyle=fallback;
      ctx.beginPath();ctx.moveTo(left[0].x,left[0].y);
      for (let i=1;i<left.length;i++) ctx.lineTo(left[i].x,left[i].y);
      const end=right[right.length-1];
      ctx.quadraticCurveTo(last.x+tipX*tipRadius*1.4,last.y+tipY*tipRadius*1.4,end.x,end.y);
      for (let i=right.length-2;i>=0;i--) ctx.lineTo(right[i].x,right[i].y);
      ctx.closePath();ctx.fill();
    }
    // A long triangular wake: wide at the oldest end and continuously narrower
    // toward the cat. Scale width with path length to avoid short, wide blobs.
    const length=curve.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-curve[i].x,p.y-curve[i].y),0);
    const baseRadius=Math.min(14,Math.max(2.4,length*.095));
    const rearWake=u=>baseRadius*(1-u)+.3*u;
    ribbon(rearWake, [[0,'rgba(96,69,255,0)'],[.3,'rgba(128,70,255,.22)'],
      [.64,'rgba(113,99,255,.46)'],[.88,'rgba(32,174,255,.58)'],[1,'rgba(101,224,255,.88)']],
      'rgba(85,135,255,.38)','rgba(84,101,255,.75)',8,.80);
    ribbon(u => Math.min(1.85,.24*rearWake(u)+.24*u), [[0,'rgba(178,111,255,0)'],[.34,'rgba(173,113,255,.4)'],
      [.72,'rgba(84,172,255,.86)'],[1,'#e5fbff']],
      'rgba(117,200,255,.77)','rgba(49,195,255,.95)',4,.92);
    ctx.globalAlpha=1;
    ctx.shadowBlur=0;
    trailCanvas.hidden=false;
    trailFrame=window.requestAnimationFrame(renderTrail);
  }
  function moveWithTrail(event) {
    move(event);
    if (!shown) { clearTrail(); return; }
    const px=event.clientX+16, py=event.clientY+16, now=performance.now();
    const last=trailPoints[trailPoints.length-1];
    if (last && now-last.t>=trailLifetime()) trailPoints=[];
    let previous=trailPoints[trailPoints.length-1];
    if (wheelTrail && (!previous || Math.hypot(px-previous.x,py-previous.y)>=1.5)) {
      trailPoints=previous ? [{x:previous.x,y:previous.y,t:now}] : [];
      wheelTrail=false;
      previous=trailPoints[trailPoints.length-1];
    }
    if (!previous || Math.hypot(px-previous.x,py-previous.y)>=1.5) {
      trailPoints.push({x:px,y:py,t:now});
      if (trailPoints.length>96) trailPoints.shift();
    }
    if (trailFrame===null && trailPoints.length>=2 && ensureTrailCanvas()) {
      trailFrame=window.requestAnimationFrame(renderTrail);
    }
  }
  // Wheel events are decoration only: never intercept or replace native scroll.
  let wheelAt=-Infinity, wheelBounceAt=-Infinity, wheelDir=0, wheelDistance=95;
  function wheelEffect(event) {
    if (!shown || !allowed(event.target) || event.ctrlKey || !Number.isFinite(event.deltaY) || event.deltaY===0) return;
    const now=performance.now(), direction=Math.sign(event.deltaY);
    const changed=direction!==wheelDir;
    if (!changed && now-wheelAt<42) return;
    wheelAt=now; wheelDir=direction;
    const unit=event.deltaMode===1 ? 16 : event.deltaMode===2 ? window.innerHeight : 1;
    const distance=Math.max(95,Math.min(225,Math.abs(event.deltaY)*unit*.95));
    // Store the direction and reach for the star animation and its cleanup.
    wheelDistance=distance;
    const px=x+16, py=y+16, age=Math.min(150,trailLifetime()*.55);
    wheelTrail=true;
    trailPoints=Array.from({length:9},(_,i)=>{const u=i/8;return {
      x:px,y:py-direction*distance*(1-u),t:now-age*(1-u)
    };});
    if (trailFrame===null && ensureTrailCanvas()) trailFrame=window.requestAnimationFrame(renderTrail);
    if (!closed && !reduced.matches && typeof visual.animate==='function' && (changed || now-wheelBounceAt>=150)) {
      wheelBounceAt=now;
      bounce?.cancel();
      bounce=visual.animate([
        {translate:'0 0',scale:'1'},
        {translate:'0 '+direction*5+'px',scale:'1.08 .90',offset:.3},
        {translate:'0 '+(-direction*2)+'px',scale:'.98 1.04',offset:.65},
        {translate:'0 0',scale:'1'}
      ],{duration:210,easing:'cubic-bezier(.22,1,.36,1)'});
    }
  }
  function hide() {
    clearTrail();
    wheelAt=wheelBounceAt=-Infinity;wheelDir=0;
    shown = false;
    cancelRelease();
    setFace(false);
    visual.hidden = true;
    document.body.classList.remove('cz-popcat-active');
    if (bounce) { bounce.cancel(); bounce = null; }
  }
  const allowed = target => loaded && fine.matches && !forced.matches && !document.hidden && !document.fullscreenElement
    && target instanceof Element && !target.closest(nativeTargets);
  function move(event) {
    if (event.pointerType !== 'mouse' || !allowed(event.target)) { hide(); return; }
    x = event.clientX; y = event.clientY;
    // The selected cursor's original hotspot is (0,0).
    visual.style.left = x + 'px';
    visual.style.top = y + 'px';
    if (!shown) {
      shown = true;
      visual.hidden = false;
      document.body.classList.add('cz-popcat-active');
    }
  }
  function press(event) {
    move(event);
    if (!shown || event.button !== 0) return;
    cancelRelease();
    downAt = performance.now();
    setFace(true);
    if (reduced.matches || typeof visual.animate !== 'function') return;
    bounce?.cancel();
    bounce = visual.animate([{scale:'1'}, {scale:'.82 1.13',offset:.24}, {scale:'1.16 .89',offset:.62}, {scale:'1'}],
      {duration:230,easing:'cubic-bezier(.22,1,.36,1)'});
  }
  function release(event) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || !closed) return;
    cancelRelease();
    // A fast click still displays the closed mouth long enough to see it.
    const remaining = reduced.matches ? 0 : Math.max(0, 130 - (performance.now() - downAt));
    if (remaining === 0) setFace(false);
    else releaseTimer = setTimeout(() => { releaseTimer = null; setFace(false); }, remaining);
  }
  visual.onload = () => { document.body.append(visual); loaded = true; visual.onload = null; };
  visual.onerror = hide;
  visual.dataset.closed = 'false';
  visual.src = openFace;
  document.addEventListener('pointermove', moveWithTrail, {passive:true});
  document.addEventListener('wheel', wheelEffect, {passive:true});
  document.addEventListener('pointerover', move, {passive:true});
  document.addEventListener('pointerdown', press, {passive:true});
  window.addEventListener('pointerup', release, {passive:true,capture:true});
  document.addEventListener('pointerout', event => { if (!event.relatedTarget || !allowed(event.relatedTarget)) hide(); }, {passive:true});
  document.addEventListener('pointercancel', hide, {passive:true});
  document.addEventListener('visibilitychange', hide);
  document.addEventListener('fullscreenchange', hide);
  // Route changes and scroll can put a different element under a stationary pointer.
  window.addEventListener('hashchange', hide, {capture:true});
  window.addEventListener('blur', hide);
  window.addEventListener('scroll', () => {
    if (shown && !allowed(document.elementFromPoint(x,y))) hide();
  }, {passive:true,capture:true});
  fine.addEventListener('change', hide);
  forced.addEventListener('change', hide);
  reduced.addEventListener('change', () => { clearTrail(); if (bounce) { bounce.cancel(); bounce = null; } });
})();
