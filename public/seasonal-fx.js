/* CineZero seasonal atmosphere: original, dependency-free canvas.
   Inspired by the falling petals/leaves of natural-falling-effect and the
   transparent particle presets of tsParticles; no third-party runtime or art. */
const SEASONS=Object.freeze({
  newyear:{colors:["#ffe0a0","#ffd06b","#fff0d4","#eab069"],speed:34,size:3.6},
  spring:{colors:["#f5a1b8","#ffced7","#ffd47d","#f3bd88"],speed:35,size:4.8},
  summer:{colors:["#8ce9df","#e9d98b","#abf3d0","#84bde8"],speed:13,size:3.0},
  autumn:{colors:["#d99a5b","#ecb66f","#e5a66c","#c77c62"],speed:42,size:4.7},
  winter:{colors:["#e9f6ff","#b7e1f7","#c6dcff","#f4f8ff"],speed:29,size:3.1}
});
const BROWSE_ROUTES=new Set(["home","browse","genres","favorites","search"]);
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
export function startSeasonalEffects(win=window,doc=document){
  if(!doc.body||!win.matchMedia||!win.requestAnimationFrame)return;
  const motion=win.matchMedia("(prefers-reduced-motion: reduce)");
  const app=doc.getElementById?.("app");
  let canvas=null,raf=0,route=null,running=false;
  const duration=4600; // Decorative motion finishes in under five seconds.
  function stop(){
    if(raf)win.cancelAnimationFrame(raf);raf=0;running=false;
    canvas?.remove();canvas=null;
  }
  function launch(kind){
    const w=win.innerWidth,h=win.innerHeight;if(w<1||h<1)return;
    const c=doc.createElement("canvas"),ctx=c.getContext("2d",{alpha:true});
    if(!ctx)return;canvas=c;
    c.className="cz-season-particles";c.setAttribute("aria-hidden","true");
    const dpr=Math.min(win.devicePixelRatio||1,1.25,Math.sqrt(1200000/(w*h)));
    c.width=Math.max(1,Math.round(w*dpr));c.height=Math.max(1,Math.round(h*dpr));
    ctx.setTransform(dpr,0,0,dpr,0,0);doc.body.append(c);
    const mobile=w<=820;
    const count=mobile?16:Math.min(40,Math.max(26,Math.round(w/39)));
    const particles=Array.from({length:count},(_,i)=>makeParticle(w,h,SEASONS[kind],mobile,i));
    let begin=null,last=-Infinity;running=true;
    const frame=ts=>{
      raf=0;
      if(!running||doc.hidden||motion.matches||!seasonalRouteAllowed(win.location.hash)){stop();return;}
      if(begin===null)begin=ts;
      const elapsed=ts-begin;
      if(elapsed>=duration){stop();return;}
      if(ts-last>=30){
        last=ts;ctx.clearRect(0,0,w,h);const fade=Math.min(1,elapsed/350,(duration-elapsed)/900);
        for(const p of particles)draw(ctx,p,kind,elapsed/1000,fade);
      }
      raf=win.requestAnimationFrame(frame);
    };
    raf=win.requestAnimationFrame(frame);
  }
  function update(force=false){
    const hash=win.location.hash||"#home";
    if(!seasonalRouteAllowed(hash)){
      stop();delete doc.body.dataset.czSeason;route=null;return;
    }
    const season=seasonForDate();
    doc.body.dataset.czSeason=season;
    // Start after the real catalogue is ready, not over its loading skeleton.
    if(app?.getAttribute("aria-busy")==="true"){stop();route=null;return;}
    // Navigation to a different section gives a brief seasonal entrance.
    // Pagination within the same section does not restart the particles.
    const section=hash.replace(/^#/,"").split("/")[0]||"home",key=section+":"+season;
    if(route===key&&!force)return;
    route=key;stop();if(!motion.matches&&!doc.hidden)launch(season);
  }
  win.addEventListener("hashchange",()=>update());
  if(app&&typeof win.MutationObserver==="function"){
    new win.MutationObserver(()=>update()).observe(app,{attributes:true,attributeFilter:["aria-busy"]});
  }
  win.addEventListener("resize",()=>{if(running)stop();},{passive:true});
  doc.addEventListener("visibilitychange",()=>{if(doc.hidden)stop();else update();});
  const onMotion=()=>{stop();update(true);};
  if(motion.addEventListener)motion.addEventListener("change",onMotion);else motion.addListener?.(onMotion);
  update();
  // An open page also adopts the new seasonal palette after midnight.
  win.setInterval(()=>update(),60000);
}
if(typeof window!=="undefined"&&typeof document!=="undefined")startSeasonalEffects();
