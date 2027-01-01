/* Vietnamese local dates (UTC+7), checked through 2031.
   https://www.vietnamtourism.com/en/calendar
   https://vietnamesecalgary.ca/en/festivals/vietnamese-lunar-calendar/
   The lunar festivals fall back to the ordinary season beyond this table. */
const LUNAR=Object.freeze({
  2027:["02-06","09-15"],2028:["01-26","10-03"],2029:["02-13","09-22"],
  2030:["02-02","09-12"],2031:["01-23","10-01"]
});
export function holidayForDate(date=new Date()){
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"Asia/Ho_Chi_Minh",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(date);
  const part=type=>parts.find(p=>p.type===type)?.value;
  const y=part("year"),m=part("month"),d=part("day"),md=m+"-"+d;
  if(md==="01-01")return "newyear";
  if(md==="10-31")return "halloween";
  const dates=LUNAR[y];if(!dates)return "";
  const day=Date.parse(y+"-"+md+"T00:00:00Z"),tet=Date.parse(y+"-"+dates[0]+"T00:00:00Z");
  if(day>=tet-86400000&&day<=tet+172800000)return "tet";
  if(md===dates[1])return "midautumn";
  return "";
}
const rand=(a,b)=>a+Math.random()*(b-a),clamp=x=>Math.max(0,Math.min(1,x));
const ease=x=>{x=clamp(x);return x*x*(3-2*x);};
function sprite(doc,type,color){
  const c=doc.createElement("canvas");c.width=64;c.height=72;
  const g=c.getContext("2d",{alpha:true});if(!g)return null;
  g.translate(32,36);
  if(type==="lantern"){
    const halo=g.createRadialGradient(0,0,1,0,0,28);halo.addColorStop(0,color+"aa");halo.addColorStop(1,color+"00");
    g.fillStyle=halo;g.beginPath();g.arc(0,0,28,0,Math.PI*2);g.fill();
    g.fillStyle=color;g.beginPath();g.ellipse(0,0,13,16,0,0,Math.PI*2);g.fill();
    g.strokeStyle="#ffdf9a";g.lineWidth=1.3;g.beginPath();g.ellipse(0,0,6,16,0,0,Math.PI*2);g.stroke();
    g.fillStyle="#ffd48b";g.fillRect(-8,-17,16,3);g.fillRect(-8,14,16,3);g.fillRect(-1,17,2,8);
  }else{
    const halo=g.createRadialGradient(0,0,0,0,0,26);halo.addColorStop(0,color+"dd");halo.addColorStop(.25,color+"77");halo.addColorStop(1,color+"00");
    g.fillStyle=halo;g.beginPath();g.arc(0,0,26,0,Math.PI*2);g.fill();
  }
  return c;
}
export function holidayPainter(doc,kind,w,h){
  if(!kind)return ()=>{};
  if(kind==="tet"||kind==="newyear"){
    // Two staggered, silent, low-brightness ring blooms; no full-screen flashes.
    const palette=kind==="tet"?["#e9b563","#f38b76","#ffd8a0"]:["#f6cb80","#e5f2ff","#ffdca6"];
    const bursts=Array.from({length:w<820?1:2},(_,i)=>({x:w*(i===0?.22:.78),y:h*(i===0?.25:.20),delay:i*3.5,period:8,r:Math.min(w,h)*.104,
      seeds:Array.from({length:26},(_,j)=>({a:j*Math.PI*2/26+rand(-.07,.07),v:rand(.56,1.07),c:palette[j%3]}))}));
    return (ctx,t)=>{
      for(const b of bursts){
        const age=((t+7.3-b.delay)%b.period+b.period)%b.period;if(age>=2.6)continue;
        const p=age/2.6,exp=1-(1-p)**2;
        ctx.save();ctx.globalAlpha=.73*ease(p/.16)*ease((1-p)/.55);
        for(const s of b.seeds){
          const radius=b.r*s.v*exp,x=b.x+Math.cos(s.a)*radius,y=b.y+Math.sin(s.a)*radius+p*p*14;
          ctx.strokeStyle=s.c;ctx.lineWidth=1.25;ctx.beginPath();ctx.moveTo(x-Math.cos(s.a)*5*(1-p),y-Math.sin(s.a)*5*(1-p));ctx.lineTo(x,y);ctx.stroke();
        }
        ctx.restore();
      }
    };
  }
  const lantern=kind==="midautumn",colors=lantern?["#ec9b55","#e87163","#f6c15d"]:["#a987e9","#df9b57","#c8a9ee"];
  const sprites=colors.map(c=>sprite(doc,lantern?"lantern":"wisp",c));
  const items=Array.from({length:w<820?4:7},(_,i)=>({x:rand(.08,.92)*w,offset:Math.random(),speed:rand(.026,.060),size:rand(lantern?31:42,lantern?46:58),sprite:sprites[i%3],phase:rand(0,6.28)}));
  return(ctx,t)=>{
    for(const p of items){if(!p.sprite)continue;const f=(p.offset+t*p.speed)%1;
      const y=h*(.92-.76*f),x=p.x+Math.sin(t*.35+p.phase)*12;
      ctx.save();ctx.globalAlpha=(lantern?.64:.30)*ease(f/.18)*ease((1-f)/.35);
      ctx.drawImage(p.sprite,x-p.size/2,y-p.size/2,p.size,p.size*1.12);ctx.restore();
    }
  };
}
