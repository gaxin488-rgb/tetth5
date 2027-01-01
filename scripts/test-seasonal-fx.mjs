import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {seasonForDate,seasonalRouteAllowed,startSeasonalEffects,isSnowSeason} from "../public/seasonal-fx.js";
for(const [date,want] of [
  ["2026-12-31T16:59:59Z","winter"],["2026-12-31T17:00:00Z","newyear"],
  ["2027-01-07T16:59:59Z","newyear"],["2027-01-07T17:00:00Z","winter"],
  ["2027-01-31T17:00:00Z","spring"],["2027-04-30T17:00:00Z","summer"],
  ["2027-08-31T17:00:00Z","autumn"],["2027-11-30T17:00:00Z","winter"]
])assert.equal(seasonForDate(new Date(date)),want,date);
for(const route of ["","#home","#home/2","#browse/movie","#genres","#favorites","#search/test","#movie/demo","#detail/demo","#app"])assert.ok(seasonalRouteAllowed(route),route);
for(const route of ["#watch/demo","#admin"])assert.equal(seasonalRouteAllowed(route),false,route);
function fixture(reduced=false,kindDate="2027-05-03T00:00:00Z"){
 const frames=new Map(),events=new Map(),docEvents=new Map();let next=0,active=0,draws=0;
 const motion={matches:reduced,addEventListener:(name,fn)=>events.set("motion",fn)};
 const ctx=new Proxy({}, {get:(o,k)=>o[k]??(()=>{if(k==="clearRect")draws++;})});
 const body={dataset:{},append:()=>active++};const button={hidden:true,attrs:{},setAttribute(n,v){this.attrs[n]=v},addEventListener(n,f){events.set("button:"+n,f)}};
 const doc={body,hidden:false,addEventListener:(n,f)=>docEvents.set(n,f),querySelector:()=>({prepend(){}}),
  createElement:kind=>kind==="button"?button:({getContext:()=>ctx,setAttribute(){},remove(){active--;}})};
 const win={innerWidth:1366,innerHeight:768,devicePixelRatio:2,location:{hash:"#home"},matchMedia:()=>motion,
  requestAnimationFrame(fn){frames.set(++next,fn);return next;},cancelAnimationFrame(id){frames.delete(id);},addEventListener:(n,f)=>events.set(n,f),setInterval(){}};
 startSeasonalEffects(win,doc,()=>new Date(kindDate));
 return {doc,win,motion,frames,events,docEvents,button,get active(){return active;},get draws(){return draws;},
  tick(ts){const current=[...frames];frames.clear();for(const [,fn] of current)fn(ts);},route(hash){win.location.hash=hash;events.get("hashchange")();}};
}
const a=fixture();assert.equal(a.active,1);assert.ok(a.doc.body.dataset.czSeason);a.tick(10);a.tick(60);assert.ok(a.draws>0);
a.route("#home/2");assert.equal(a.active,1,"pagination must not restart");
a.route("#watch/demo");assert.equal(a.active,0);assert.equal(a.frames.size,0);assert.equal(a.doc.body.dataset.czSeason,undefined);
a.route("#browse/movie");assert.equal(a.active,1);a.tick(100);a.tick(4701);assert.equal(a.active,0,"finite animation");assert.equal(a.frames.size,0);assert.ok(a.doc.body.dataset.czSeason,"static palette remains");
a.route("#genres");assert.equal(a.active,1);a.doc.hidden=true;a.docEvents.get("visibilitychange")();assert.equal(a.active,0);
const b=fixture(true);assert.equal(b.active,0);assert.ok(b.doc.body.dataset.czSeason);b.motion.matches=false;b.events.get("motion")();assert.equal(b.active,1);b.motion.matches=true;b.events.get("motion")();assert.equal(b.active,0);
for(const kind of ["newyear","winter"])assert.ok(isSnowSeason(kind));
for(const kind of ["spring","summer","autumn"])assert.equal(isSnowSeason(kind),false);
const snow=fixture(false,"2027-01-01T00:00:00Z");
assert.equal(snow.active,1);assert.equal(snow.button.hidden,false);assert.equal(snow.button.attrs["aria-pressed"],"true");
snow.tick(10);snow.tick(6000);snow.tick(10000);assert.equal(snow.active,1,"snow continues beyond 4.6 seconds");
snow.events.get("button:click")();assert.equal(snow.active,0);assert.equal(snow.button.attrs["aria-pressed"],"false");
snow.events.get("button:click")();assert.equal(snow.active,1);snow.doc.hidden=true;snow.docEvents.get("visibilitychange")();assert.equal(snow.active,0);
snow.doc.hidden=false;snow.docEvents.get("visibilitychange")();assert.equal(snow.active,1);
snow.route("#watch/demo");assert.equal(snow.active,0);assert.equal(snow.button.hidden,true);
const reducedSnow=fixture(true,"2027-01-01T00:00:00Z");
assert.equal(reducedSnow.active,0,"reduced motion default off");
assert.equal(reducedSnow.button.hidden,false,"button remains visible");
assert.equal(reducedSnow.button.attrs["aria-pressed"],"false");
reducedSnow.events.get("button:click")();assert.equal(reducedSnow.active,1,"explicit opt-in");
assert.equal(reducedSnow.doc.body.dataset.czSnowOptIn,"true");
reducedSnow.tick(0);reducedSnow.tick(6000);assert.equal(reducedSnow.active,1);
reducedSnow.events.get("button:click")();assert.equal(reducedSnow.active,0);
const html=await readFile("public/index.html","utf8"),css=await readFile("public/seasonal-fx.css","utf8");
assert.match(html,/seasonal-fx\.css\?v=3-snow-visible/);assert.match(html,/type="module" src="\.\/seasonal-fx\.js\?v=3-snow-visible"/);
assert.match(css,/pointer-events:none!important/);assert.match(css,/prefers-reduced-motion:reduce/);
console.log("PASS seasonal effects: Vietnam calendar boundaries, 5 visual themes, browse-only, pagination, finite non-winter motion, continuous snow toggle, hidden tab, reduced motion, assets");
