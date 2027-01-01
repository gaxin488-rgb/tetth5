import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {seasonForDate,seasonalRouteAllowed,startSeasonalEffects,isSnowSeason,particleLifeAt,pointerDeflection} from "../public/seasonal-fx.js";
for(const [date,want] of [
  ["2026-12-31T16:59:59Z","winter"],["2026-12-31T17:00:00Z","newyear"],
  ["2027-01-07T16:59:59Z","newyear"],["2027-01-07T17:00:00Z","winter"],
  ["2027-01-31T17:00:00Z","spring"],["2027-04-30T17:00:00Z","summer"],
  ["2027-08-31T17:00:00Z","autumn"],["2027-11-30T17:00:00Z","winter"]
])assert.equal(seasonForDate(new Date(date)),want,date);
for(const route of ["","#home","#home/2","#browse/movie","#genres","#favorites","#search/test","#movie/demo","#detail/demo","#app"])assert.ok(seasonalRouteAllowed(route),route);
for(const route of ["#watch/demo","#admin"])assert.equal(seasonalRouteAllowed(route),false,route);
function fixture(date,reduced=false,stored={},query="",simulateBusy=false){
 const frames=new Map(),events=new Map(),docEvents=new Map();let next=0,active=0,draws=0,buttons=0,canvases=[],busy=simulateBusy,idle=null;
 const motion={matches:reduced,addEventListener:(name,fn)=>events.set("motion",fn)};
 const ctx=new Proxy({}, {get:(o,k)=>o[k]??(()=>{if(k==="drawImage")draws++;if(k==="createRadialGradient")return {addColorStop(){}};})});
 const storage=new Map(Object.entries(stored));
 const body={dataset:{},append:c=>{active++;canvases.push(c)}};
 const app={getAttribute:()=>busy?'true':null,querySelector:()=>null};
 const doc={body,hidden:false,getElementById:()=>app,addEventListener:(n,f)=>docEvents.set(n,f),
  createElement:kind=>{if(kind==="button")buttons++;return {kind,attrs:{},getContext:()=>ctx,setAttribute(n,v){this.attrs[n]=v},remove(){active--;}};}};
 const win={innerWidth:1366,innerHeight:768,devicePixelRatio:2,location:{hash:"#home",href:"https://example.test/"+query+"#home"},matchMedia:()=>motion,
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  requestAnimationFrame(fn){frames.set(++next,fn);return next;},cancelAnimationFrame(id){frames.delete(id);},addEventListener:(n,f)=>events.set(n,f),setInterval(){}};
 if(simulateBusy)win.requestIdleCallback=fn=>{idle=fn;return 1;};
 if(simulateBusy)win.MutationObserver=class{constructor(fn){events.set('mutation',fn)}observe(){}};
 startSeasonalEffects(win,doc,()=>new Date(date));
 return {doc,win,motion,frames,events,docEvents,canvases,storage,get active(){return active;},get draws(){return draws;},get buttons(){return buttons;},finishLoad(){busy=false;events.get('mutation')();},idle(){const fn=idle;idle=null;fn?.();},
  tick(ts){const current=[...frames];frames.clear();for(const [,fn] of current)fn(ts);},route(hash){win.location.hash=hash;events.get("hashchange")();}};
}
const dates=[["2027-01-01T00:00:00Z","newyear"],["2027-03-03T00:00:00Z","spring"],["2027-06-01T00:00:00Z","summer"],["2027-10-01T00:00:00Z","autumn"],["2027-12-03T00:00:00Z","winter"]];
for(const [date,kind] of dates){
 const a=fixture(date);
 assert.equal(a.active,1,kind);assert.equal(a.buttons,0,"no menu");assert.equal(a.doc.body.dataset.czSeason,kind);
 assert.equal(a.canvases[0].attrs["data-season"],kind);a.tick(10);a.tick(60);assert.ok(a.draws>0);
 a.tick(5500);a.tick(15000);assert.equal(a.active,1,"continues in every season");
 a.route("#home/2");assert.equal(a.active,1);assert.equal(a.canvases.length,1);
 a.route("#browse/movie");assert.equal(a.canvases.length,1,"navigate without restart");
 a.route("#movie/demo");assert.equal(a.active,1);
 a.route("#watch/demo");assert.equal(a.active,0);assert.equal(a.frames.size,0);assert.equal(a.doc.body.dataset.czSeason,undefined);
 a.route("#home");assert.equal(a.active,1);a.doc.hidden=true;a.docEvents.get("visibilitychange")();assert.equal(a.active,0);
 a.doc.hidden=false;a.docEvents.get("visibilitychange")();assert.equal(a.active,1);
}
const [date]=dates[0];
const reduced=fixture(date,true);assert.equal(reduced.active,0);assert.equal(reduced.buttons,0);assert.ok(reduced.doc.body.dataset.czSeason);
reduced.motion.matches=false;reduced.events.get("motion")();assert.equal(reduced.active,1);
const previous=fixture(date,true,{"cz_season_snow":"on"});assert.equal(previous.active,1);assert.equal(previous.doc.body.dataset.czSeasonMotionOptIn,"true");
const enabled=fixture(date,true,{},"?seasonMotion=on");assert.equal(enabled.active,1);assert.equal(enabled.storage.get("cz_season_motion"),"on");
const disabled=fixture(date,false,{},"?seasonMotion=off");assert.equal(disabled.active,0);
const reset=fixture(date,true,{"cz_season_snow":"on"},"?seasonMotion=auto");assert.equal(reset.active,0);
const reload=fixture(date,true,Object.fromEntries(reset.storage));assert.equal(reload.active,0,"auto persists over legacy opt-in");
const html=await readFile("public/index.html","utf8"),css=await readFile("public/seasonal-fx.css","utf8");
assert.match(html,/seasonal-fx\.css\?v=9-focus-priority/);assert.match(html,/type="module" src="\.\/seasonal-fx\.js\?v=10-scroll-load-priority"/);assert.match(css,/pointer-events:none!important/);assert.doesNotMatch(css,/cz-snow-toggle/);assert.match(css,/prefers-reduced-motion:reduce/);
console.log("PASS automatic seasonal effects: all 5 continuous, calendar, no toggle, watch disabled, visibility and reduced motion");

// Every kind fades in/out and recycles before crossing the opposite edge.
for(const kind of ["newyear","winter","spring","summer","autumn"]){
 for(const h of [375,768,1024]){
  const p={start:0,end:.85,lifeOffset:0,fadeStart:.65,vy:40};
  const life=(p.end-p.start)*h/Math.abs(p.vy);
  const at=f=>particleLifeAt(p,h,life*f,kind);
  assert.equal(at(0).opacity,0);assert.ok(at(.05).opacity<at(.2).opacity);
  assert.equal(at(.5).opacity,1);assert.ok(at(.75).opacity>at(.9).opacity);
  assert.ok(at(.999).opacity<.0001);assert.ok(at(1.001).opacity<.001);
  assert.ok(Math.abs(at(.999).y-(kind==="summer"?h*.15:h*.85))<h*.002);
 }
}
assert.doesNotMatch(html,/snow-garden/);console.log("PASS particle lifetime: five kinds fade before the far edge, seamless recycling");

const {holidayForDate}=await import("../public/holiday-fx.js");
for(const [date,want] of [
 ["2026-12-31T16:59:59Z",""],["2026-12-31T17:00:00Z","newyear"],["2027-01-01T17:00:00Z",""],
 ["2027-02-04T17:00:00Z","tet"],["2027-02-08T16:59:59Z","tet"],["2027-02-08T17:00:00Z",""],
 ["2027-09-14T17:00:00Z","midautumn"],["2027-09-15T17:00:00Z",""],["2027-10-30T17:00:00Z","halloween"],
 ["2030-02-01T17:00:00Z","tet"],["2031-09-30T17:00:00Z","midautumn"],["2032-02-01T00:00:00Z",""]
])assert.equal(holidayForDate(new Date(date)),want,date);
for(const date of ["2027-02-06T00:00:00Z","2027-09-15T00:00:00Z","2027-10-31T00:00:00Z"]){const a=fixture(date);assert.ok(a.doc.body.dataset.czHoliday);a.tick(1000);a.tick(1500);a.route("#watch/demo");assert.equal(a.doc.body.dataset.czHoliday,undefined);}
const push=pointerDeflection(130,100,{x:100,y:100,time:0},0);assert.ok(push[0]>0);assert.equal(push[1],0);
assert.deepEqual(pointerDeflection(250,100,{x:100,y:100,time:0},0),[0,0]);assert.deepEqual(pointerDeflection(130,100,{x:100,y:100,time:0},1200),[0,0]);
const {posterColor}=await import("../public/cinema-ambient.js");
const color=posterColor(new Uint8ClampedArray([220,35,20,255,210,45,30,255,20,20,20,255,255,255,255,255]));
assert.ok(color[0]>color[1]*3);assert.ok(color[0]>color[2]*3);
assert.equal(posterColor(new Uint8ClampedArray([0,0,0,255])),null);
assert.match(html,/cinema-ambient.js\?v=4/);
console.log("PASS holiday dates, cursor repulsion and poster palette");
const held=fixture(date);held.tick(10);held.tick(60);const before=held.draws;
held.docEvents.get("cz-backdrop-priority")({timeStamp:60});
held.tick(90);held.tick(200);held.tick(330);assert.equal(held.draws,before,"decorative canvas remains frozen");assert.equal(held.active,1,"canvas stays visible");
held.docEvents.get("cz-backdrop-priority")({timeStamp:330});held.tick(400);held.tick(609);assert.equal(held.draws,before,"rapid hovers extend the pause");
held.tick(650);assert.ok(held.draws>before,"seasonal animation automatically resumes");
assert.match(css,/body\[data-cz-backdrop-busy\]\{transition:none!important\}/);
const {startPosterAmbient}=await import("../public/cinema-ambient.js");
{
  const events={},appEvents={},docEvents={},frames=new Map(),timers=new Map();let n=0,writes=0,time=0,timerCreates=0;
  const img={complete:true,naturalWidth:640,src:"test.svg"};
  const body={dataset:{},style:{setProperty(){writes++}}};
  const app={contains:()=>true,querySelector:sel=>sel.includes("watch-page")?null:{querySelector:()=>img},addEventListener:(k,v)=>appEvents[k]=v};
  const ctx={drawImage(){},getImageData(){return {data:new Uint8ClampedArray([220,35,20,255])}}};
  const doc={body,getElementById:()=>app,createElement:()=>({getContext:()=>ctx}),addEventListener:(k,v)=>docEvents[k]=v};
  const win={performance:{now:()=>time},location:{hash:"#home"},requestAnimationFrame(fn){frames.set(++n,fn);return n},cancelAnimationFrame(id){frames.delete(id)},setTimeout(fn){timerCreates++;timers.set(++n,fn);return n},clearTimeout(id){timers.delete(id)},addEventListener:(k,v)=>events[k]=v};
  startPosterAmbient(win,doc);assert.equal(frames.size,1);
  docEvents["cz-backdrop-priority"]();assert.equal(frames.size,0);assert.equal(body.dataset.czBackdropBusy,"true");
  appEvents.pointerover({pointerType:"mouse",target:{closest:()=>({querySelector:()=>img})}});assert.equal(frames.size,0);
  const beforeTimers=timerCreates;time=50;
  for(let i=0;i<120;i++)events.scroll();
  docEvents["cz-backdrop-priority"]();assert.equal(timers.size,1,"priority renews instead of stacking");assert.equal(timerCreates,beforeTimers,"120 scroll events do not create new timers");
  time=280;for(const [id,fn] of [...timers]){timers.delete(id);fn()}assert.equal(body.dataset.czBackdropBusy,"true","lease extended");
  time=331;for(const [id,fn] of [...timers]){timers.delete(id);fn()}assert.equal(body.dataset.czBackdropBusy,undefined);assert.equal(frames.size,1);
  for(const [id,fn] of [...frames]){frames.delete(id);fn()}assert.ok(writes>0,"lighting resumes after motion");
}
console.log("PASS backdrop priority suspends decorative painting and resumes automatically");

const scrolling=fixture(date);scrolling.tick(10);scrolling.tick(60);const beforeScroll=scrolling.draws;scrolling.events.get('scroll')({timeStamp:60});scrolling.tick(100);scrolling.events.get('scroll')({timeStamp:180});scrolling.tick(220);scrolling.tick(339);assert.equal(scrolling.draws,beforeScroll);scrolling.tick(360);assert.ok(scrolling.draws>beforeScroll);
const loading=fixture(date,false,{},'',true);assert.equal(loading.active,0,'no canvas while catalogue aria-busy');loading.finishLoad();assert.equal(loading.active,0,'wait browser idle after catalogue');loading.idle();assert.equal(loading.active,1,'canvas starts after content and idle');loading.tick(20);assert.ok(loading.draws>0);
console.log('PASS page load and sustained scroll priority with automatic resume');
