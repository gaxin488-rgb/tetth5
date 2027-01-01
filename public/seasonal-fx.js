import {holidayForDate,holidayPainter} from "./holiday-fx.js?v=1";
/* CineZero seasonal atmosphere: original, dependency-free canvas.
   Inspired by natural-falling-effect and tsParticles. One transparent,
   pointer-free canvas with tiny reusable sprites, automatically by season. */
const THEMES=Object.freeze({
  newyear:{colors:["#f7fbff","#e0f1ff","#ffffff","#d6e8ff","#ffdda2"],speed:[22,62],size:[2.8,6.8],mobile:27,desktop:64},
  spring:{colors:["#ffadc6","#f9d0de","#ffd86e","#f6bd72","#fbc2d6"],speed:[22,48],size:[4.5,8.8],mobile:22,desktop:48},
  summer:{colors:["#b5f9c3","#f8e998","#88e8df","#e0ffaf","#8fdbe8"],speed:[10,27],size:[2.1,4.0],mobile:19,desktop:42},
  autumn:{colors:["#edb675","#cf8758","#ffcf88","#ba694e","#e5a25f"],speed:[28,58],size:[5.0,9.2],mobile:22,desktop:48},
  winter:{colors:["#e9f6ff","#b7e1f7","#c6dcff","#f4f8ff"],speed:[22,62],size:[2.8,6.8],mobile:27,desktop:64}
});
const ELIGIBLE=new Set(["home","browse","genres","favorites","search","movie","detail","app"]);
export function seasonForDate(date=new Date()){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Ho_Chi_Minh",month:"numeric",day:"numeric"}).formatToParts(date);
  const month=Number(parts.find(p=>p.type==="month")?.value),day=Number(parts.find(p=>p.type==="day")?.value);
  if(month===1&&day<=7)return "newyear";
  if(month>=2&&month<=4)return "spring";
  if(month>=5&&month<=8)return "summer";
  if(month>=9&&month<=11)return "autumn";
  return "winter";
}
export const isSnowSeason=kind=>kind==="newyear"||kind==="winter";
export const seasonalRouteAllowed=hash=>ELIGIBLE.has(String(hash||"").replace(/^#/,"").split("/")[0]||"home");
const rand=(a,b)=>a+Math.random()*(b-a);
const wrap=(n,size)=>((n%size)+size)%size;
function crystal(ctx,r){
  ctx.lineCap="round";ctx.lineJoin="round";ctx.lineWidth=r>4.5?1.15:.85;
  for(let i=0;i<6;i++){
    ctx.save();ctx.rotate(i*Math.PI/3);ctx.beginPath();ctx.moveTo(0,0);ctx.lineTo(0,-r);ctx.stroke();
    if(r>3.8){
      ctx.beginPath();ctx.moveTo(-r*.27,-r*.56);ctx.lineTo(0,-r*.36);ctx.lineTo(r*.27,-r*.56);
      ctx.moveTo(-r*.19,-r*.83);ctx.lineTo(0,-r*.66);ctx.lineTo(r*.19,-r*.83);ctx.stroke();
    }
    ctx.restore();
  }
}
function blossom(ctx,r,variant){
  if(variant===0){
    // A five-petal peach/apricot blossom; warm gold and pink variants.
    for(let i=0;i<5;i++){
      ctx.save();ctx.rotate(i*Math.PI*2/5);ctx.beginPath();
      ctx.moveTo(0,0);ctx.bezierCurveTo(-r*.83,-r*.3,-r*.6,-r*1.05,0,-r*.9);
      ctx.bezierCurveTo(r*.6,-r*1.05,r*.83,-r*.3,0,0);ctx.fill();ctx.restore();
    }
    ctx.fillStyle="#fff0b2";ctx.beginPath();ctx.arc(0,0,r*.20,0,Math.PI*2);ctx.fill();
  }else{
    ctx.beginPath();ctx.moveTo(0,-r);ctx.bezierCurveTo(r*.9,-r*.85,r*.6,r*.5,0,r*1.1);
    ctx.bezierCurveTo(-r*.7,r*.45,-r*.95,-r*.7,0,-r);ctx.fill();
  }
}
function leaf(ctx,r,variant){
  ctx.beginPath();ctx.moveTo(0,-r*1.23);
  if(variant===0){ctx.quadraticCurveTo(r*.92,-r*.1,0,r*1.26);ctx.quadraticCurveTo(-r*.92,r*.1,0,-r*1.23);}
  else{ctx.bezierCurveTo(r*.9,-r*.62,r*.8,r*.62,0,r*1.26);ctx.bezierCurveTo(-r*.85,r*.62,-r*.94,-r*.62,0,-r*1.23);}
  ctx.fill();ctx.strokeStyle="#fff1cb";ctx.globalAlpha=.55;ctx.lineWidth=.6;
  ctx.beginPath();ctx.moveTo(0,-r);ctx.lineTo(0,r);ctx.moveTo(0,r*.1);ctx.lineTo(r*.4,-r*.18);ctx.moveTo(0,r*.38);ctx.lineTo(-r*.4,r*.1);ctx.stroke();
}
function makeSprite(doc,kind,r,color,variant){
  const sprite=doc.createElement("canvas"),side=Math.ceil(r*(kind==="summer"?6:3)+6);
  sprite.width=side*2;sprite.height=side*2;const ctx=sprite.getContext("2d",{alpha:true});if(!ctx)return null;
  ctx.scale(2,2);ctx.translate(side/2,side/2);ctx.fillStyle=color;ctx.strokeStyle=color;
  if(isSnowSeason(kind))crystal(ctx,r);
  else if(kind==="spring")blossom(ctx,r,variant);
  else if(kind==="autumn")leaf(ctx,r,variant);
  else{
    // Prepare the glow once. Its alpha will twinkle in the main canvas.
    const gradient=ctx.createRadialGradient(0,0,0,0,0,r*2.75);
    gradient.addColorStop(0,color);gradient.addColorStop(.25,color+"99");gradient.addColorStop(1,color+"00");
    ctx.fillStyle=gradient;ctx.beginPath();ctx.arc(0,0,r*2.75,0,Math.PI*2);ctx.fill();
    ctx.fillStyle="#fff7c9";ctx.beginPath();ctx.arc(0,0,r*.55,0,Math.PI*2);ctx.fill();
  }
  return {canvas:sprite,side};
}
// Each flake has its own travel range and lifetime; it disappears smoothly
// before reaching an edge, then respawns invisibly. Summer mirrors the path.
const smoothstep=n=>{n=Math.max(0,Math.min(1,n));return n*n*(3-2*n);};
export function particleLifeAt(p,h,t,kind){
  const distance=Math.max(1,(p.end-p.start)*h);
  const progress=wrap(p.lifeOffset+Math.abs(p.vy)*t/distance,1);
  const y=(p.start+(p.end-p.start)*progress)*h;
  const opacity=smoothstep(progress/.12)*smoothstep((1-progress)/(1-p.fadeStart));
  return {y:kind==="summer"?h-y:y,opacity,progress};
}
function makeParticle(w,h,kind,i){
  const theme=THEMES[kind],radius=Math.round(rand(...theme.size)*2)/2;
  return {x:rand(0,w),start:rand(-.035,.16),end:rand(.46,.90),lifeOffset:Math.random(),fadeStart:rand(.58,.72),r:radius,variant:i%3===0?0:1,
    vx:rand(-10,10),vy:rand(...theme.speed)*(kind==="summer"?-1:1),
    phase:rand(0,Math.PI*2),spin:rand(-.36,.36),color:theme.colors[i%theme.colors.length],
    alpha:rand(.46,.90)};
}
export function pointerDeflection(x,y,pointer,now){
  if(!pointer)return [0,0];
  const age=Math.max(0,now-pointer.time),dx=x-pointer.x,dy=y-pointer.y,dist=Math.hypot(dx,dy);
  if(age>=1100||dist>=118)return [0,0];
  const magnitude=32*smoothstep(1-dist/118)*smoothstep(1-age/1100);
  return dist<.01?[0,-magnitude]:[dx/dist*magnitude,dy/dist*magnitude];
}
function drawParticle(ctx,p,kind,w,h,t,fade,pointer,ts){
  if(!p.sprite)return;
  const edge=32,x=wrap(p.x+p.vx*t+Math.sin(p.phase+t*.7)*(kind==="autumn"?22:13),w+edge)-edge/2;
  const {y,opacity}=particleLifeAt(p,h,t,kind);
  const [dx,dy]=isSnowSeason(kind)?pointerDeflection(x,y,pointer,ts):[0,0];
  const glow=kind==="summer"?.40+.60*Math.sin(p.phase+t*1.4)**2:1;
  ctx.save();ctx.translate(x+dx,y+dy);if(kind!=="summer")ctx.rotate(p.phase+p.spin*t);
  ctx.globalAlpha=p.alpha*fade*glow*opacity;
  ctx.drawImage(p.sprite.canvas,-p.sprite.side/2,-p.sprite.side/2,p.sprite.side,p.sprite.side);ctx.restore();
}
export function startSeasonalEffects(win=window,doc=document,now=()=>new Date()){
  if(!doc.body||!win.matchMedia||!win.requestAnimationFrame)return;
  const motion=win.matchMedia("(prefers-reduced-motion: reduce)"),app=doc.getElementById?.("app");
  let canvas=null,raf=0,route=null,running=false,preference="auto",pointer=null,priorityUntil=0,initialReady=false,initialPending=false;
  const contentBusy=()=>app?.getAttribute?.("aria-busy")==="true";
  const clock=event=>win.performance?.now?.()??event?.timeStamp??0;
  function hold(ms,event){priorityUntil=Math.max(priorityUntil,clock(event)+ms);}
  // Respect OS accessibility settings. Preserve a previous explicit opt-in
  // (including the former snow button) without rendering a new menu control.
  // A direct link ?seasonMotion=on/off is optional and persists per browser.
  try{
    const saved=win.localStorage?.getItem("cz_season_motion");
    if(saved==="on"||saved==="off"||saved==="auto")preference=saved;
    else if(win.localStorage?.getItem("cz_season_snow")==="on")preference="on";
    const override=new URL(win.location.href).searchParams.get("seasonMotion");
    if(override==="on"||override==="off"||override==="auto"){
      preference=override;win.localStorage?.setItem("cz_season_motion",override);
    }
  }catch{}
  const allowed=()=>preference==="on"||(preference==="auto"&&!motion.matches);
  const eligible=()=>seasonalRouteAllowed(win.location.hash)&&!app?.querySelector?.(".watch-page");
  function stop(){
    if(raf)win.cancelAnimationFrame(raf);raf=0;running=false;
    canvas?.remove();canvas=null;pointer=null;
  }
  function launch(kind,holiday){
    const w=win.innerWidth,h=win.innerHeight;if(w<1||h<1)return;
    const c=doc.createElement("canvas"),ctx=c.getContext("2d",{alpha:true});if(!ctx)return;
    canvas=c;c.className="cz-season-particles cz-season-continuous"+(isSnowSeason(kind)?" cz-season-snow":"");
    c.setAttribute("aria-hidden","true");c.setAttribute("data-season",kind);if(holiday)c.setAttribute("data-holiday",holiday);
    const dpr=Math.min(win.devicePixelRatio||1,1.25,Math.sqrt(1200000/(w*h)));
    c.width=Math.max(1,Math.round(w*dpr));c.height=Math.max(1,Math.round(h*dpr));
    ctx.setTransform(dpr,0,0,dpr,0,0);doc.body.append(c);
    const theme=THEMES[kind],count=w<=820?theme.mobile:Math.min(theme.desktop,Math.max(26,Math.round(w/(isSnowSeason(kind)?21:29))));
    const sprites=new Map(),particles=Array.from({length:count},(_,i)=>makeParticle(w,h,kind,i));
    for(const p of particles){
      const key=p.r+":"+p.color+":"+p.variant;
      if(!sprites.has(key))sprites.set(key,makeSprite(doc,kind,p.r,p.color,p.variant));
      p.sprite=sprites.get(key);
    }
    const paintHoliday=holidayPainter(doc,holiday,w,h);
    let begin=null,last=-Infinity,pausedAt=null;running=true;
    const frame=ts=>{
      raf=0;
      if(!running||doc.hidden||!eligible()||!allowed()){stop();return;}
      if(begin===null)begin=ts;
      // Freeze the existing particles instead of clearing them or painting
      // another full-screen canvas during the short backdrop animation.
      if(ts<priorityUntil||contentBusy()){
        if(pausedAt===null)pausedAt=ts;
        raf=win.requestAnimationFrame(frame);return;
      }
      if(pausedAt!==null){begin+=ts-pausedAt;pausedAt=null;last=-Infinity;}
      if(ts-last>=32){
        last=ts;ctx.clearRect(0,0,w,h);
        const elapsed=(ts-begin)/1000,fade=Math.min(1,elapsed/.4);
        for(const p of particles)drawParticle(ctx,p,kind,w,h,elapsed,fade,pointer,ts);
        paintHoliday(ctx,elapsed);
      }
      raf=win.requestAnimationFrame(frame);
    };
    raf=win.requestAnimationFrame(frame);
  }
  function update(force=false){
    const hash=win.location.hash||"#home";
    if(!eligible()){
      stop();delete doc.body.dataset.czSeason;delete doc.body.dataset.czHoliday;delete doc.body.dataset.czSeasonMotionOptIn;route=null;return;
    }
    const date=now(),season=seasonForDate(date),holiday=holidayForDate(date),key=season+":"+holiday;
    doc.body.dataset.czSeason=season;
    if(holiday)doc.body.dataset.czHoliday=holiday;else delete doc.body.dataset.czHoliday;
    if(preference==="on")doc.body.dataset.czSeasonMotionOptIn="true";else delete doc.body.dataset.czSeasonMotionOptIn;
    // The first visible catalogue takes priority over canvas/sprite setup.
    if(contentBusy()){if(running)stop();route=null;return;}
    if(!initialReady&&!doc.hidden&&allowed()){
      if(!initialPending){
        const begin=()=>{initialPending=false;if(contentBusy())return;initialReady=true;update(true);};
        if(typeof win.requestIdleCallback==='function'){initialPending=true;win.requestIdleCallback(begin,{timeout:900});}
        else if(typeof win.setTimeout==='function'){initialPending=true;win.setTimeout(begin,180);}
        else initialReady=true;
      }
      if(!initialReady)return;
    }
    // Keep the same canvas between library pages; do not restart for scroll/pagination.
    if(route===key&&!force&&running)return;
    if(route===key&&!force&&!allowed())return;
    route=key;stop();if(!doc.hidden&&allowed())launch(season,holiday);
  }
  doc.addEventListener('cz-backdrop-priority',event=>hold(280,event));
  // Capturing catches both page scroll and horizontal poster rails. Keep the
  // last visible canvas frame and resume shortly after input settles.
  for(const type of ['wheel','scroll','touchmove'])
    win.addEventListener(type,event=>hold(160,event),{passive:true,capture:true});
  win.addEventListener("hashchange",event=>{hold(180,event);update();});
  win.addEventListener("pointermove",e=>{
    if(e.pointerType!=="touch"&&running&&isSnowSeason(doc.body.dataset.czSeason))
      pointer={x:e.clientX,y:e.clientY,time:win.performance?.now?.()??e.timeStamp};
  },{passive:true});
  win.addEventListener("blur",()=>{pointer=null;});
  if(app&&typeof win.MutationObserver==="function")new win.MutationObserver(()=>update()).observe(app,{childList:true,attributes:true,attributeFilter:["aria-busy"]});
  win.addEventListener("resize",()=>{if(running)update(true);},{passive:true});
  doc.addEventListener("visibilitychange",()=>{if(doc.hidden)stop();else update(true);});
  const onMotion=()=>{stop();update(true);};
  if(motion.addEventListener)motion.addEventListener("change",onMotion);else motion.addListener?.(onMotion);
  update();win.setInterval(()=>update(),60000);
}
if(typeof window!=="undefined"&&typeof document!=="undefined")startSeasonalEffects();
