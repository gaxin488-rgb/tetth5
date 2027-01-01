/* CineZero seasonal atmosphere: original, dependency-free canvas.
   Inspired by the falling petals/leaves of natural-falling-effect and the
   transparent particle presets of tsParticles; no third-party runtime or art. */
const SEASONS=Object.freeze({
  newyear:{colors:["#f7fbff","#e0f1ff","#ffffff","#d6e8ff","#ffdda2"],speed:34,size:4.3},
  spring:{colors:["#f5a1b8","#ffced7","#ffd47d","#f3bd88"],speed:35,size:4.8},
  summer:{colors:["#8ce9df","#e9d98b","#abf3d0","#84bde8"],speed:13,size:3.0},
  autumn:{colors:["#d99a5b","#ecb66f","#e5a66c","#c77c62"],speed:42,size:4.7},
  winter:{colors:["#e9f6ff","#b7e1f7","#c6dcff","#f4f8ff"],speed:29,size:3.1}
});
const BROWSE_ROUTES=new Set(["home","browse","genres","favorites","search","movie","detail","app"]);
export function seasonForDate(date=new Date()) {
  // Calendar in Vietnam, independent of the device timezone.
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Ho_Chi_Minh",month:"numeric",day:"numeric"}).formatToParts(date);
  const month=Number(parts.find(p=>p.type==="month")?.value),day=Number(parts.find(p=>p.type==="day")?.value);
  if(month===1&&day<=7)return "newyear";
  if(month>=2&&month<=4)return "spring";
  if(month>=5&&month<=8)return "summer";
  if(month>=9&&month<=11)return "autumn";
  return "winter";
}
export const seasonalRouteAllowed=hash=>BROWSE_ROUTES.has(String(hash||"").replace(/^#/,"").split("/")[0]||"home");
const rand=(a,b)=>a+Math.random()*(b-a);
function makeParticle(w,h,theme,mobile,index){
  // Keep the animation on the edge of the screen instead of masking titles.
  const band=Math.min(mobile?32:140,w*(mobile?.078:.13));
  const right=index%2===0;
  return {x:right?w-rand(4,band):rand(4,band),y:rand(-25,h),r:rand(theme.size*.65,theme.size*1.25),
    vx:rand(-7,7),vy:rand(theme.speed*.55,theme.speed*1.38),phase:rand(0,Math.PI*2),spin:rand(-1.3,1.3),
    color:theme.colors[index%theme.colors.length],alpha:rand(.42,.83),right,band};
}
export const isSnowSeason=kind=>kind==="newyear"||kind==="winter";
function makeSnowParticle(w,h,kind,index){
  const theme=SEASONS[kind],r=rand(2.8,6.8);
  return {x:rand(0,w),y:rand(0,h),r,vy:rand(22,62),vx:rand(-8,8),
    phase:rand(0,Math.PI*2),spin:rand(-.3,.3),
    // White and ice-blue flakes; a few warm champagne flakes for New Year.
    color:theme.colors[index%theme.colors.length],alpha:rand(.42,.90)};
}
// Paint each crystal once into a tiny reusable sprite. Continuous snowfall
// then requires one compositing call per flake rather than dozens of strokes.
function makeSnowSprite(doc,r,color){
  const sprite=doc.createElement("canvas"),side=Math.ceil(r*2+4);
  sprite.width=side*2;sprite.height=side*2;
  const ctx=sprite.getContext("2d",{alpha:true});if(!ctx)return null;
  ctx.scale(2,2);ctx.translate(side/2,side/2);
  ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineCap="round";ctx.lineJoin="round";ctx.lineWidth=r>4.5?1.15:.85;
  for(let i=0;i<6;i++){
    ctx.save();ctx.rotate(i*Math.PI/3);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-r);ctx.stroke();
    if(r>3.8){
      ctx.beginPath();ctx.moveTo(-r*.27,-r*.56);ctx.lineTo(0,-r*.36);ctx.lineTo(r*.27,-r*.56);
      ctx.moveTo(-r*.19,-r*.83);ctx.lineTo(0,-r*.66);ctx.lineTo(r*.19,-r*.83);ctx.stroke();
    }
    ctx.restore();
  }
  return {canvas:sprite,side};
}
function drawSnow(ctx,p,w,h,t,fade){
  const wrap=(n,size)=>((n%size)+size)%size;
  const x=wrap(p.x+p.vx*t+Math.sin(p.phase+t*.70)*13,w+32)-16;
  const y=wrap(p.y+p.vy*t,h+36)-18;
  if(!p.sprite)return;
  ctx.save();ctx.translate(x,y);ctx.rotate(p.phase+p.spin*t);ctx.globalAlpha=p.alpha*fade;
  ctx.drawImage(p.sprite.canvas,-p.sprite.side/2,-p.sprite.side/2,p.sprite.side,p.sprite.side);ctx.restore();
}
function draw(ctx,p,kind,t,fade){
  const x=p.x+p.vx*t+Math.sin(p.phase+t*.85)*8;
  // Fireflies rise; petals, snow and leaves drift down.
  const yy=p.y+p.vy*t*(kind==="summer"?-.5:1);
  const r=p.r,rot=p.phase+p.spin*t;
  ctx.save();ctx.translate(x,yy);ctx.rotate(rot);ctx.globalAlpha=p.alpha*fade;ctx.fillStyle=p.color;ctx.strokeStyle=p.color;
  if(kind==="spring"){
    ctx.beginPath();ctx.moveTo(0,-r);ctx.bezierCurveTo(r*1.35,-r*.9,r*1.1,r*.7,0,r*1.35);ctx.bezierCurveTo(-r*.85,r*.7,-r*1.2,-r*.6,0,-r);ctx.fill();
  }else if(kind==="autumn"){
    ctx.beginPath();ctx.moveTo(0,-r*1.5);ctx.quadraticCurveTo(r*1.3,-r*.25,0,r*1.5);ctx.quadraticCurveTo(-r*1.3,r*.25,0,-r*1.5);ctx.fill();
    ctx.globalAlpha*=.58;ctx.strokeStyle="#fff0d4";ctx.lineWidth=.6;ctx.beginPath();ctx.moveTo(0,-r);ctx.lineTo(0,r);ctx.stroke();
  }else if(kind==="newyear"){
    ctx.beginPath();for(let i=0;i<8;i++){const a=Math.PI*i/4,rad=i%2?r*.22:r*1.8;const px=Math.cos(a)*rad,py=Math.sin(a)*rad;i?ctx.lineTo(px,py):ctx.moveTo(px,py);}ctx.closePath();ctx.fill();
  }else if(kind==="summer"){
    ctx.globalAlpha*=.16+.10*Math.sin(p.phase+t*2);ctx.beginPath();ctx.arc(0,0,r*3,0,Math.PI*2);ctx.fill();
    ctx.globalAlpha=p.alpha*fade*(.5+.5*Math.sin(p.phase+t*2)**2);ctx.beginPath();ctx.arc(0,0,r*.75,0,Math.PI*2);ctx.fill();
  }else{
    ctx.beginPath();ctx.arc(0,0,r*.8,0,Math.PI*2);ctx.fill();
    if(r>2.4){ctx.lineWidth=.55;ctx.globalAlpha*=.75;ctx.beginPath();for(let i=0;i<3;i++){const a=i*Math.PI/3;ctx.moveTo(-Math.cos(a)*r*1.6,-Math.sin(a)*r*1.6);ctx.lineTo(Math.cos(a)*r*1.6,Math.sin(a)*r*1.6);}ctx.stroke();}
  }
  ctx.restore();
}
export function startSeasonalEffects(win=window,doc=document,now=()=>new Date()){
  if(!doc.body||!win.matchMedia||!win.requestAnimationFrame)return;
  const motion=win.matchMedia("(prefers-reduced-motion: reduce)");
  const app=doc.getElementById?.("app");
  let canvas=null,raf=0,route=null,running=false,snowPreference="auto",toggle=null;
  try { const saved=win.localStorage?.getItem("cz_season_snow");if(saved==="on"||saved==="off")snowPreference=saved; } catch {}
  const snowEnabled=()=>snowPreference==="on"||(snowPreference==="auto"&&!motion.matches);
  const eligible=()=>seasonalRouteAllowed(win.location.hash)&&!app?.querySelector?.(".watch-page");
  const actions=doc.querySelector?.(".header-actions");
  if(actions){
    toggle=doc.createElement("button");toggle.type="button";toggle.className="cz-snow-toggle";toggle.hidden=true;
    toggle.innerHTML='<svg viewBox="0 0 24 24" width="19" height="19" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v18M4.2 7.5l15.6 9M4.2 16.5l15.6-9M9 5.5 12 8l3-2.5M9 18.5 12 16l3 2.5M4.8 10.7l3.7-.8-.8-3.6M19.2 13.3l-3.7.8.8 3.6M4.8 13.3l3.7.8-.8 3.6M19.2 10.7l-3.7-.8.8-3.6"/></svg>';
    toggle.addEventListener("click",()=>{
      snowPreference=snowEnabled()?"off":"on";
      try{win.localStorage?.setItem("cz_season_snow",snowPreference);}catch{}
      update(true);
    });
    actions.prepend(toggle);
  }
  function updateToggle(kind){
    if(!toggle)return;
    toggle.hidden=!isSnowSeason(kind);
    toggle.setAttribute("aria-pressed",String(snowEnabled()));
    const label=snowEnabled()?"Tắt tuyết rơi":"Bật tuyết rơi";
    toggle.setAttribute("aria-label",label);toggle.title=label;
  }
  const duration=4600; // Non-winter seasonal entrances remain short.
  function stop(){
    if(raf)win.cancelAnimationFrame(raf);raf=0;running=false;
    canvas?.remove();canvas=null;
  }
  function launch(kind){
    const w=win.innerWidth,h=win.innerHeight;if(w<1||h<1)return;
    const c=doc.createElement("canvas"),ctx=c.getContext("2d",{alpha:true});
    if(!ctx)return;canvas=c;
    const snow=isSnowSeason(kind);
    c.className=snow?"cz-season-particles cz-season-snow":"cz-season-particles";c.setAttribute("aria-hidden","true");
    const dpr=Math.min(win.devicePixelRatio||1,1.25,Math.sqrt(1200000/(w*h)));
    c.width=Math.max(1,Math.round(w*dpr));c.height=Math.max(1,Math.round(h*dpr));
    ctx.setTransform(dpr,0,0,dpr,0,0);doc.body.append(c);
    const mobile=w<=820;
    const count=snow?(mobile?27:Math.min(64,Math.max(40,Math.round(w/21)))):(mobile?16:Math.min(40,Math.max(26,Math.round(w/39))));
    const particles=Array.from({length:count},(_,i)=>snow?makeSnowParticle(w,h,kind,i):makeParticle(w,h,SEASONS[kind],mobile,i));
    if(snow){
      const sprites=new Map();
      for(const p of particles){
        const r=Math.round(p.r*2)/2,key=r+":"+p.color;
        if(!sprites.has(key))sprites.set(key,makeSnowSprite(doc,r,p.color));
        p.sprite=sprites.get(key);
      }
    }
    let begin=null,last=-Infinity;running=true;
    const frame=ts=>{
      raf=0;
      if(!running||doc.hidden||!eligible()||(snow?!snowEnabled():motion.matches)){stop();return;}
      if(begin===null)begin=ts;
      const elapsed=ts-begin;
      if(!snow&&elapsed>=duration){stop();return;}
      if(ts-last>=30){
        last=ts;ctx.clearRect(0,0,w,h);
        const fade=snow?Math.min(1,elapsed/400):Math.min(1,elapsed/350,(duration-elapsed)/900);
        for(const p of particles){
          if(snow)drawSnow(ctx,p,w,h,elapsed/1000,fade);
          else draw(ctx,p,kind,elapsed/1000,fade);
        }
      }
      raf=win.requestAnimationFrame(frame);
    };
    raf=win.requestAnimationFrame(frame);
  }
  function update(force=false){
    const hash=win.location.hash||"#home";
    if(!eligible()){
      stop();delete doc.body.dataset.czSeason;delete doc.body.dataset.czSnowOptIn;route=null;updateToggle(null);return;
    }
    const season=seasonForDate(now());
    doc.body.dataset.czSeason=season;
    if(isSnowSeason(season)&&snowPreference==="on")doc.body.dataset.czSnowOptIn="true";
    else delete doc.body.dataset.czSnowOptIn;
    updateToggle(season);
    // Persistent snow begins immediately; short seasonal entrances wait for the catalogue.
    if(!isSnowSeason(season)&&app?.getAttribute("aria-busy")==="true"){stop();route=null;return;}
    // Navigation to a different section gives a brief seasonal entrance.
    // Pagination within the same section does not restart the particles.
    const section=hash.replace(/^#/,"").split("/")[0]||"home",key=section+":"+season;
    if(route===key&&!force)return;
    route=key;stop();if(!doc.hidden&&(isSnowSeason(season)?snowEnabled():!motion.matches))launch(season);
  }
  win.addEventListener("hashchange",()=>update());
  if(app&&typeof win.MutationObserver==="function"){
    new win.MutationObserver(()=>update()).observe(app,{attributes:true,attributeFilter:["aria-busy"],childList:true});
  }
  win.addEventListener("resize",()=>{if(running){stop();if(isSnowSeason(doc.body.dataset.czSeason))update(true);}},{passive:true});
  doc.addEventListener("visibilitychange",()=>{if(doc.hidden)stop();else update(isSnowSeason(doc.body.dataset.czSeason));});
  const onMotion=()=>{stop();update(true);};
  if(motion.addEventListener)motion.addEventListener("change",onMotion);else motion.addListener?.(onMotion);
  update();
  // An open page also adopts the new seasonal palette after midnight.
  win.setInterval(()=>update(),60000);
}
if(typeof window!=="undefined"&&typeof document!=="undefined")startSeasonalEffects();
