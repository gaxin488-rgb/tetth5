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
function fixture(date,reduced=false,stored={},query=""){
 const frames=new Map(),events=new Map(),docEvents=new Map();let next=0,active=0,draws=0,buttons=0,canvases=[];
 const motion={matches:reduced,addEventListener:(name,fn)=>events.set("motion",fn)};
 const ctx=new Proxy({}, {get:(o,k)=>o[k]??(()=>{if(k==="drawImage")draws++;if(k==="createRadialGradient")return {addColorStop(){}};})});
 const storage=new Map(Object.entries(stored));
 const body={dataset:{},append:c=>{active++;canvases.push(c)}};
 const doc={body,hidden:false,addEventListener:(n,f)=>docEvents.set(n,f),
  createElement:kind=>{if(kind==="button")buttons++;return {kind,attrs:{},getContext:()=>ctx,setAttribute(n,v){this.attrs[n]=v},remove(){active--;}};}};
 const win={innerWidth:1366,innerHeight:768,devicePixelRatio:2,location:{hash:"#home",href:"https://example.test/"+query+"#home"},matchMedia:()=>motion,
  localStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)},
  requestAnimationFrame(fn){frames.set(++next,fn);return next;},cancelAnimationFrame(id){frames.delete(id);},addEventListener:(n,f)=>events.set(n,f),setInterval(){}};
 startSeasonalEffects(win,doc,()=>new Date(date));
 return {doc,win,motion,frames,events,docEvents,canvases,storage,get active(){return active;},get draws(){return draws;},get buttons(){return buttons;},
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
assert.match(html,/seasonal-fx\.css\?v=8-cinema-holidays/);assert.match(html,/type="module" src="\.\/seasonal-fx\.js\?v=8-cinema-holidays"/);assert.match(css,/pointer-events:none!important/);assert.doesNotMatch(css,/cz-snow-toggle/);assert.match(css,/prefers-reduced-motion:reduce/);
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
assert.match(html,/cinema-ambient.js\?v=1/);
console.log("PASS holiday dates, cursor repulsion and poster palette");
