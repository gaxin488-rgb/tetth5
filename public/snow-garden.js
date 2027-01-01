/* CineZero winter easter egg: original canvas snowbank, no dependencies.
   Pointer interaction is confined to its own strip, never the navigation/player. */
const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
const MAX_BALLS=12,MAX_STACK=3;
export function createSnowModel(width,height){
  const balls=[];let held=null,next=0,travel=0;
  const floor=height-8,maxRadius=height<100?18:22;
  const bound=(b)=>{b.x=clamp(b.x,b.r,width-b.r);b.y=clamp(b.y,b.r,floor-b.r);};
  const child=b=>balls.find(other=>other.support===b.id);
  const depth=b=>b.support==null?1:1+depth(balls.find(other=>other.id===b.support));
  const detach=b=>{const above=child(b);if(above){above.support=null;above.rest=false;above.vy=-12;detach(above);}};
  function grab(x,y){
    if(held)return false;
    const hit=[...balls].reverse().find(b=>Math.hypot(b.x-x,b.y-y)<=b.r+5);
    if(hit){detach(hit);hit.support=null;hit.rest=false;held=hit;travel=0;return true;}
    if(y<floor-30||balls.length>=MAX_BALLS)return false;
    held={id:++next,x,y,r:8,vx:0,vy:0,rest:false,support:null};bound(held);balls.push(held);travel=0;return true;
  }
  function move(x,y){
    if(!held)return;
    const d=Math.hypot(x-held.x,y-held.y);
    if(y>=floor-36){travel+=Math.min(45,d);held.r=Math.min(maxRadius,Math.max(held.r,8+travel*.065));}
    held.x=x;held.y=y;bound(held);
  }
  function snap(b){
    const candidates=balls.filter(o=>o!==b&&o.rest&&!child(o)&&depth(o)<MAX_STACK&&
      Math.abs(b.x-o.x)<=Math.max(12,o.r*.8)&&b.y<=o.y-3&&
      b.y+b.r>=o.y-o.r-18&&o.y-o.r-b.r*2>=1);
    const onto=candidates.sort((a,b2)=>Math.abs(b.x-a.x)-Math.abs(b.x-b2.x))[0];
    if(!onto)return false;
    b.x=onto.x;b.y=onto.y-onto.r-b.r+1;b.support=onto.id;b.rest=true;b.vx=b.vy=0;return true;
  }
  function release(vx=0,vy=0){
    if(!held)return;
    const b=held;held=null;
    if(snap(b))return;
    // Rolling on the snowbank places the ball; lift it first to toss.
    if(b.y>=floor-b.r-6){vx=0;vy=0;}
    b.vx=clamp(vx,-260,260);b.vy=clamp(vy,-160,180);b.rest=false;
  }
  function step(dt){
    dt=clamp(dt,0,.05);
    for(const b of balls){
      if(b===held||b.rest)continue;
      b.vy+=370*dt;b.x+=b.vx*dt;b.y+=b.vy*dt;
      if(b.x<b.r||b.x>width-b.r){b.x=clamp(b.x,b.r,width-b.r);b.vx*=-.48;}
      if(b.y<b.r){b.y=b.r;b.vy=Math.abs(b.vy)*.4;}
      if(b.vy>=0&&snap(b))continue;
      if(b.y+b.r>=floor){b.y=floor-b.r;b.vy=0;b.vx*=Math.pow(.08,dt);
        for(const o of balls){
          if(o===b||o===held||!o.rest||o.support!=null)continue;
          const gap=b.r+o.r,dx=b.x-o.x;
          if(Math.abs(dx)<gap){b.x=clamp(o.x+(dx<0?-gap:gap),b.r,width-b.r);b.vx*=-.3;}
        }
        if(Math.abs(b.vx)<5){b.vx=0;b.rest=true;}
      }
    }
  }
  return {balls,floor,grab,move,release,step,get held(){return held;},
    snowmen:()=>balls.filter(b=>b.rest&&b.support!=null&&!child(b)),
    stackDepth:depth};
}
function circle(ctx,x,y,r,color){ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();}
export function createSnowGarden(win,doc,app){
  if(!app?.parentNode||!doc.createElement)return null;
  const section=doc.createElement("section");section.className="cz-snow-garden";
  section.setAttribute("aria-label","Góc nặn người tuyết");
  const label=doc.createElement("div");label.className="cz-snow-caption";
  label.textContent="Góc tuyết  ·  Giữ và kéo để gom tuyết, xếp 2–3 quả cầu thành người tuyết";
  const canvas=doc.createElement("canvas");canvas.tabIndex=0;canvas.setAttribute("aria-label","Nặn người tuyết. Kéo tuyết dưới đáy để tạo quả cầu, kéo thả để xếp chồng. Bàn phím: dấu cách tạo quả cầu, mũi tên di chuyển, Enter thả, Escape thả.");
  const status=doc.createElement("span");status.className="cz-snow-status";status.setAttribute("aria-live","polite");
  section.append(label,canvas,status);app.parentNode.insertBefore(section,app);
  const ctx=canvas.getContext("2d",{alpha:true});if(!ctx){section.remove();return null;}
  const rect=canvas.getBoundingClientRect(),w=Math.round(rect.width),h=Math.round(rect.height);
  if(w<100||h<70){section.remove();return null;}
  const dpr=Math.min(win.devicePixelRatio||1,1.5);
  canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
  const game=createSnowModel(w,h),flakes=Array.from({length:Math.min(42,Math.round(w/11))},()=>({x:Math.random()*w,y:Math.random()*h,r:Math.random()*1.65+.45,v:Math.random()*22+12}));
  // A shallow snowbank collects falling flakes; rolling clears a narrow trail.
  const bank=Array.from({length:Math.ceil(w/10)+1},(_,i)=>3+Math.sin(i*.38)*1.8);
  function scoop(x){
    const i=Math.round(x/10);
    for(let j=Math.max(0,i-1);j<=Math.min(bank.length-1,i+1);j++)bank[j]=Math.max(.8,bank[j]-.7);
  }
  let pointer=null,last=null,lastPoint=null,lastTime=0,vx=0,vy=0,keyboard=false,reported=0;
  const point=e=>{const r=canvas.getBoundingClientRect();return {x:(e.clientX-r.left)*w/r.width,y:(e.clientY-r.top)*h/r.height};};
  canvas.addEventListener("pointerdown",e=>{
    if(!e.isPrimary||e.button!==0||pointer!==null||game.held)return;
    const p=point(e);if(!game.grab(p.x,p.y))return;
    e.preventDefault();pointer=e.pointerId;lastPoint=p;lastTime=e.timeStamp;vx=vy=0;canvas.setPointerCapture(pointer);canvas.classList.add("is-rolling");
  });
  canvas.addEventListener("pointermove",e=>{
    if(e.pointerId!==pointer||!game.held)return;
    const p=point(e),dt=Math.max(10,e.timeStamp-lastTime)/1000;
    vx=(p.x-lastPoint.x)/dt;vy=(p.y-lastPoint.y)/dt;game.move(p.x,p.y);if(p.y>=game.floor-36)scoop(p.x);lastPoint=p;lastTime=e.timeStamp;
  });
  const end=e=>{
    if(e.pointerId!==pointer)return;
    const fast=e.type==="pointerup"&&e.timeStamp-lastTime<100;
    game.release(fast?vx*.23:0,fast?vy*.23:0);const id=pointer;pointer=null;
    if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);canvas.classList.remove("is-rolling");
  };
  canvas.addEventListener("pointerup",end);canvas.addEventListener("pointercancel",end);canvas.addEventListener("lostpointercapture",end);
  canvas.addEventListener("keydown",e=>{
    if(pointer!==null)return;
    if(e.key===" "&&!game.held){e.preventDefault();keyboard=game.grab(w*.52,game.floor-11);if(!keyboard)keyboard=game.grab(w*.75,game.floor-11);return;}
    if(!keyboard||!game.held)return;
    const b=game.held,delta=8;
    const offsets={ArrowLeft:[-delta,0],ArrowRight:[delta,0],ArrowUp:[0,-delta],ArrowDown:[0,delta]};
    if(offsets[e.key]){e.preventDefault();game.move(b.x+offsets[e.key][0],b.y+offsets[e.key][1]);}
    if(e.key==="Enter"||e.key==="Escape"){e.preventDefault();game.release();keyboard=false;}
  });
  canvas.addEventListener("blur",()=>{if(keyboard){game.release();keyboard=false;}});
  function drawBall(b){
    const {x,y,r}=b,g=ctx.createRadialGradient(x-r*.32,y-r*.37,1,x,y,r);
    g.addColorStop(0,"#fff");g.addColorStop(.55,"#e8f5ff");g.addColorStop(1,"#82b1d1");
    ctx.shadowColor="#07152266";ctx.shadowBlur=4;circle(ctx,x,y,r,g);ctx.shadowBlur=0;
    ctx.strokeStyle="#ffffffb8";ctx.lineWidth=.8;ctx.stroke();
    if(b.rest&&game.stackDepth(b)>1&&!game.balls.some(o=>o.support===b.id)){
      const eye=Math.max(1.5,r*.105);
      circle(ctx,x-r*.28,y-r*.17,eye,"#263b53");circle(ctx,x+r*.28,y-r*.17,eye,"#263b53");
      ctx.fillStyle="#ffb36d";ctx.beginPath();ctx.moveTo(x-1,y+1);ctx.lineTo(x+r*.65,y+r*.15);ctx.lineTo(x-1,y+r*.28);ctx.closePath();ctx.fill();
      if(game.stackDepth(b)===3){
        ctx.fillStyle="#b75056";ctx.fillRect(x-r*.92,y+r*.74,r*1.84,r*.24);ctx.fillRect(x+r*.47,y+r*.81,r*.36,r*.72);
        ctx.fillStyle="#263b53";ctx.fillRect(x-r*.76,y-r*1.05,r*1.52,r*.19);ctx.fillRect(x-r*.51,y-r*1.42,r*1.02,r*.43);
      }
    }
  }
  function frame(ts){
    const dt=last==null?0:Math.min(.05,(ts-last)/1000);last=ts;
    // Native scrolling leaves this strip offscreen; avoid drawing offscreen.
    const bounds=section.getBoundingClientRect();
    if(bounds.bottom<0||bounds.top>win.innerHeight)return;
    game.step(dt);
    ctx.clearRect(0,0,w,h);
    for(const f of flakes){f.y+=f.v*dt;if(f.y>game.floor-2){const i=Math.min(bank.length-1,Math.round(f.x/10));bank[i]=Math.min(12,bank[i]+.8);f.y=0;f.x=Math.random()*w;}circle(ctx,f.x,f.y,f.r,"#d7efff9c");}
    const snow=ctx.createLinearGradient(0,game.floor-12,0,h);snow.addColorStop(0,"#f7fcff");snow.addColorStop(1,"#90b9d4");
    ctx.fillStyle=snow;ctx.beginPath();ctx.moveTo(0,h);
    for(let i=0;i<bank.length;i++)ctx.lineTo(i*10,game.floor-bank[i]);
    ctx.lineTo(w,h);ctx.closePath();ctx.fill();
    for(const b of game.balls)if(b!==game.held)drawBall(b);
    if(game.held)drawBall(game.held);
    const count=game.snowmen().length;
    if(count!==reported){reported=count;if(count>0)status.textContent="Đã nặn "+count+" người tuyết!";else status.textContent="";}
    // Useful for browser regression checks, no user data or persistence.
    section.dataset.snowmen=String(count);section.dataset.snowballs=String(game.balls.length);
  }
  return {frame,remove(){section.remove();}};
}
