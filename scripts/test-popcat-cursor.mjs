import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source = await readFile(new URL('../public/popcat-cursor.js',import.meta.url),'utf8');
const run = ({fine=true,reduced=false,forced=false}={}) => {
  class Element { constructor(native=false){this.native=native;} closest(){return this.native?this:null;} }
  const docEvents = {}, eventOpts={}, winEvents={}, classes=new Set(), mediaEvents={};
  let visual, animationCount=0, lastAnimation, cancelled=0, now=0, nextTimer=0;
  const timers=new Map(), frames=new Map(), particles=new Set();
  let canvas, fills=0, lastGradient, path=[], lastPath=[], colors=[], filledPaths=[];
  const ctx={setTransform(){},clearRect(){},createLinearGradient(...args){lastGradient=args;return {addColorStop(offset,color){colors.push([offset,color]);}};},beginPath(){path=[];},moveTo(x,y){path.push(['M',x,y]);},lineTo(x,y){path.push(['L',x,y]);},quadraticCurveTo(...args){path.push(['Q',...args]);},closePath(){},fill(){fills++;lastPath=path.slice();filledPaths.push(lastPath);}};
  class FakeImage extends Element {
    constructor(width){super();this.style={};this.dataset={};if(width===32)visual=this;}
    setAttribute(){}
    set src(value){assert.match(value,/^data:image\/png;base64,/);this._src=value;this.onload?.();}
    get src(){return this._src;}
    animate(keyframes){lastAnimation=keyframes;animationCount++;return {cancel(){cancelled++;}};}
  }
  const body={classList:{add(c){classes.add(c)},remove(c){classes.delete(c)}},append(n){if(n!==visual)particles.add(n)}};
  const doc={body,hidden:false,fullscreenElement:null,createElement(tag){assert.equal(tag,'canvas');canvas={hidden:true,setAttribute(){},getContext(){return ctx;}};return canvas;},addEventListener(k,cb,opts){docEvents[k]=cb;eventOpts[k]=opts;},elementFromPoint(){return new Element()}};
  const queries={'(any-pointer: fine)':fine,'(prefers-reduced-motion: reduce)':reduced,'(forced-colors: active)':forced};
  const win={innerWidth:1200,innerHeight:800,devicePixelRatio:1,requestAnimationFrame(cb){const id=++nextTimer;frames.set(id,cb);return id;},cancelAnimationFrame(id){frames.delete(id);},matchMedia(q){return {matches:queries[q],addEventListener(k,cb){mediaEvents[q]=cb}}},addEventListener(k,cb){winEvents[k]=cb}};
  runInNewContext(source,{document:doc,window:win,Image:FakeImage,Element,performance:{now:()=>now},setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,at:now+ms});return id;},clearTimeout(id){timers.delete(id);}});
  const event={target:new Element(),pointerType:'mouse',clientX:35,clientY:50,button:0};
  return {visual,classes,docEvents,eventOpts,winEvents,event,doc,Element,particles,canvas:()=>canvas,fills:()=>fills,gradient:()=>lastGradient,colors:()=>colors,filledPaths:()=>filledPaths,path:()=>lastPath,frames,animations:()=>animationCount,lastAnimation:()=>lastAnimation,canceled:()=>cancelled,advance(ms){now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn();}}for(const [id,cb] of [...frames]){frames.delete(id);cb(now);}}};
};
const r=run();
assert.equal(r.visual.hidden,true);
r.docEvents.pointermove(r.event);
assert.equal(r.visual.hidden,false);
assert.equal(r.visual.style.left,'35px');
assert.equal(r.visual.style.top,'50px');
assert.ok(r.classes.has('cz-popcat-active'));
const openSrc=r.visual.src;
assert.equal(r.visual.dataset.closed,'false');
r.docEvents.pointerdown(r.event);
assert.equal(r.visual.dataset.closed,'true');
assert.notEqual(r.visual.src,openSrc);
assert.equal(r.animations(),1);
r.winEvents.pointerup(r.event);
r.advance(100);
assert.equal(r.visual.dataset.closed,'true');
r.advance(40);
assert.equal(r.visual.dataset.closed,'false');
assert.equal(r.visual.src,openSrc);
r.docEvents.pointerdown(r.event);
assert.equal(r.animations(),2);
assert.equal(r.canceled(),1);
r.docEvents.pointermove({...r.event,target:new r.Element(true)});
assert.equal(r.visual.hidden,true);
assert.equal(r.classes.has('cz-popcat-active'),false);
r.docEvents.pointermove(r.event);
r.winEvents.hashchange();
assert.equal(r.visual.hidden,true);
r.docEvents.pointermove({...r.event,pointerType:'touch'});
assert.equal(r.visual.hidden,true);
r.doc.fullscreenElement={};
r.docEvents.pointermove(r.event);
assert.equal(r.visual.hidden,true);
const still=run({reduced:true});
still.docEvents.pointerdown(still.event);
assert.equal(still.visual.hidden,false);
assert.equal(still.animations(),0);
assert.equal(still.visual.dataset.closed,'true');
still.winEvents.pointerup(still.event);
assert.equal(still.visual.dataset.closed,'false');
for(const opts of [{fine:false},{forced:true}]){
  const native=run(opts);native.docEvents.pointerdown(native.event);assert.equal(native.visual.hidden,true);
}
// A moving pointer follows the mouse without creating a trail or scroll listener.
const clean=run();
for(const clientX of [35,55,185,250]) {
  clean.docEvents.pointermove({...clean.event,clientX});
  clean.advance(20);
  assert.equal(clean.visual.style.left,clientX+'px');
}
assert.equal(clean.frames.size,0);
assert.equal(clean.particles.size,0);
assert.equal(clean.canvas(),undefined);
assert.equal(clean.docEvents.wheel,undefined);
console.log('PASS Popcat cursor, click state, native controls and no trail or scroll stars');
