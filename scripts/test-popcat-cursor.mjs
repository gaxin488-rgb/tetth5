import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source=await readFile(new URL('../public/popcat-cursor.js',import.meta.url),'utf8');
const css=await readFile(new URL('../public/premium.css',import.meta.url),'utf8');
function run({fine=true,reduced=false,forced=false}={}){
  let now=0,id=0,writes=0,lookups=0,hit=null,canvasCount=0;
  class Element{constructor(native=false){this.native=native}closest(){return this.native?this:null}}
  class FakeImage{set src(v){this._src=v;this.onload?.()}get src(){return this._src}}
  const classes=new Set(),props=new Map(),docEvents={},winEvents={},timers=new Map(),frames=new Map();
  const body={style:{setProperty(k,v){props.set(k,v);writes++}},classList:{add(c){classes.add(c);writes++},remove(c){classes.delete(c);writes++},toggle(c,on){on?classes.add(c):classes.delete(c);writes++}}};
  const ctx={translate(){},scale(){},beginPath(){},moveTo(){},lineTo(){},closePath(){},clip(){},drawImage(){}};
  const doc={body,hidden:false,fullscreenElement:null,createElement(tag){assert.equal(tag,'canvas');canvasCount++;return {getContext(){return ctx},toDataURL(){return 'data:image/png;base64,YQ=='}}},addEventListener(k,cb){docEvents[k]=cb},elementFromPoint(){lookups++;return hit}};
  const queries={'(any-pointer: fine)':fine,'(prefers-reduced-motion: reduce)':reduced,'(forced-colors: active)':forced};
  const win={matchMedia(q){return {matches:queries[q],addEventListener(){}}},addEventListener(k,cb){winEvents[k]=cb},requestAnimationFrame(cb){const n=++id;frames.set(n,cb);return n}};
  runInNewContext(source,{document:doc,window:win,Image:FakeImage,Element,performance:{now:()=>now},setTimeout(fn,ms){const n=++id;timers.set(n,{fn,at:now+ms});return n},clearTimeout(n){timers.delete(n)}});
  const event={target:new Element(),pointerType:'mouse',clientX:35,clientY:50,button:0};
  return {event,doc,docEvents,winEvents,classes,props,frames,Element,setHit(x){hit=x},writes:()=>writes,lookups:()=>lookups,canvasCount:()=>canvasCount,advance(ms){now+=ms;for(const [n,t] of [...timers])if(t.at<=now){timers.delete(n);t.fn()}for(const [n,cb] of [...frames]){frames.delete(n);cb(now)}}};
}
const r=run();
assert(!r.classes.has('cz-popcat-active'));assert.equal(r.canvasCount(),1);
assert.match(r.props.get('--cz-popcat-open'),/url\("data:image\/png;base64,/);assert.match(r.props.get('--cz-popcat-closed'),/ 6 2$/);
r.docEvents.pointermove(r.event);assert(r.classes.has('cz-popcat-active'));const base=r.writes();
for(let i=0;i<1000;i++)r.docEvents.pointermove({...r.event,clientX:i});
assert.equal(r.writes(),base,'no per-pointermove style or class updates over same element');
r.docEvents.pointerdown(r.event);assert(r.classes.has('cz-popcat-closed'));r.winEvents.pointerup(r.event);r.advance(100);assert(r.classes.has('cz-popcat-closed'));r.advance(40);assert(!r.classes.has('cz-popcat-closed'));
r.docEvents.pointerover({...r.event,target:new r.Element(true)});assert(!r.classes.has('cz-popcat-active'));
r.docEvents.pointermove(r.event);assert(r.classes.has('cz-popcat-active'));
r.setHit(new r.Element(true));for(let i=0;i<50;i++)r.winEvents.scroll();assert.equal(r.frames.size,1);r.advance(16);assert.equal(r.lookups(),1);assert(!r.classes.has('cz-popcat-active'));
r.docEvents.pointermove(r.event);r.winEvents.hashchange();assert(!r.classes.has('cz-popcat-active'));
r.docEvents.pointermove({...r.event,pointerType:'touch'});assert(!r.classes.has('cz-popcat-active'));
r.doc.fullscreenElement={};r.docEvents.pointermove(r.event);assert(!r.classes.has('cz-popcat-active'));
for(const opts of [{fine:false},{forced:true}]){const x=run(opts);x.docEvents.pointerdown(x.event);assert(!x.classes.has('cz-popcat-active'))}
const still=run({reduced:true});still.docEvents.pointerdown(still.event);assert(still.classes.has('cz-popcat-closed'));still.winEvents.pointerup(still.event);assert(!still.classes.has('cz-popcat-closed'));
assert(css.includes('cursor:var(--cz-popcat-open),auto!important'));assert(!css.includes('body.cz-popcat-active *{cursor:none'));
assert(!source.includes('visual.style.left'));assert(!source.includes('visual.animate'));
console.log('PASS native Popcat cursor, 1000 pointer moves without DOM writes, click face, native controls, coalesced scroll and accessibility.');
