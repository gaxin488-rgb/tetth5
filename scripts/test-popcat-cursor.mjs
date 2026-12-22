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
// The trail begins at the previous visual center and ends at the new one.
const trail=run();
trail.docEvents.pointermove(trail.event);
assert.equal(trail.frames.size,0);
trail.advance(20); trail.docEvents.pointermove({...trail.event,clientX:55});
trail.advance(16);
assert.equal(trail.particles.size,1);
assert.equal(trail.canvas().hidden,false);
assert.equal(trail.fills(),2); // violet wake and cyan core share one path
const [outerPath,corePath]=trail.filledPaths();
const halfWidth = shape => Math.max(...shape.filter(cmd=>cmd[0]!=='Q').map(cmd=>Math.abs(cmd[2]-66)));
assert.ok(halfWidth(outerPath)>2); // small movements stay slender
assert.ok(halfWidth(outerPath)>2.5*halfWidth(corePath));
// On a horizontal pass, the left side narrows continuously toward the tip.
const leadingSide=outerPath.slice(0,outerPath.findIndex(cmd=>cmd[0]==='Q'));
assert.ok(leadingSide.every((p,i)=>i===0 || p[2]<=leadingSide[i-1][2]));
const long=run();long.docEvents.pointermove(long.event);long.advance(20);
long.docEvents.pointermove({...long.event,clientX:185});long.advance(16);
assert.ok(halfWidth(long.filledPaths()[0])>=13);
const outerTip=outerPath.find(cmd=>cmd[0]==='Q');
assert.ok(Math.abs(outerTip[4]-66)<1); // still narrow at the Popcat end

assert.ok(trail.colors().some(([,color])=>color==='rgba(113,99,255,.46)'));
assert.ok(trail.colors().some(([,color])=>color==='#e5fbff'));
assert.deepEqual(trail.gradient(),[51,66,71,66]);
trail.docEvents.pointermove({...trail.event,clientX:55,clientY:80});
trail.advance(16);
assert.deepEqual(trail.gradient(),[51,66,71,96]);
assert.ok(trail.path().length>10); // curved corner sampled as a smooth ribbon
assert.ok(trail.path().every(cmd=>cmd.slice(1).every(Number.isFinite)));
assert.equal(trail.frames.size,1);
trail.advance(750);
assert.equal(trail.canvas().hidden,true);
assert.equal(trail.frames.size,0);
trail.docEvents.pointermove(trail.event);
trail.advance(20);trail.docEvents.pointermove({...trail.event,clientX:70});
trail.advance(16);
assert.equal(trail.canvas().hidden,false);
trail.docEvents.pointermove({...trail.event,target:new trail.Element(true)});
assert.equal(trail.canvas().hidden,true);
assert.equal(trail.frames.size,0);
trail.docEvents.pointermove(trail.event);
trail.advance(20);trail.docEvents.pointermove({...trail.event,clientX:70});
trail.advance(16);
trail.winEvents.hashchange();
assert.equal(trail.canvas().hidden,true);
assert.equal(trail.frames.size,0);
still.docEvents.pointermove(still.event);still.advance(20);still.docEvents.pointermove({...still.event,clientX:80});
still.advance(16);
assert.equal(still.canvas().hidden,false);
still.advance(260);
assert.equal(still.canvas().hidden,true);
assert.equal(still.frames.size,0);
// Wheel effects are passive; they do not change scrolling or pointer position.
const wheel=run();
wheel.docEvents.pointermove(wheel.event);
assert.equal(wheel.eventOpts.wheel.passive,true);
const scrollEvent={target:wheel.event.target,deltaMode:0,deltaY:100,ctrlKey:false,preventDefault(){throw new Error('wheel must not be cancelled');}};
wheel.docEvents.wheel(scrollEvent);
wheel.advance(16);
assert.equal(wheel.canvas().hidden,false);
assert.equal(wheel.gradient(),undefined); // wheel draws stars, not the comet ribbon
assert.equal(wheel.filledPaths().length,3);
const starCenterY=shape=>shape.reduce((sum,cmd)=>sum+cmd[2],0)/shape.length;
for (const shape of wheel.filledPaths()) {
  assert.equal(shape.length,10); // five points, five inner corners
  assert.ok(starCenterY(shape)<66);
}
assert.ok(Math.max(...wheel.filledPaths()[0].map(p=>p[2]))-Math.min(...wheel.filledPaths()[0].map(p=>p[2]))>20);
assert.equal(wheel.lastAnimation()[1].translate,'0 5px');
assert.equal(wheel.visual.style.top,'50px');
assert.equal(wheel.frames.size,1);
wheel.docEvents.wheel(scrollEvent);
assert.equal(wheel.animations(),1); // rapid wheel pulses throttled
wheel.docEvents.wheel({...scrollEvent,deltaY:-100});
wheel.advance(16);
assert.equal(wheel.filledPaths().length,6);
for(const shape of wheel.filledPaths().slice(-3)) assert.ok(starCenterY(shape)>66); // upward -> stars below center
assert.equal(wheel.lastAnimation()[1].translate,'0 -5px');
assert.equal(wheel.animations(),2);
wheel.docEvents.wheel({...scrollEvent,ctrlKey:true});
wheel.docEvents.wheel({...scrollEvent,target:new wheel.Element(true)});
assert.equal(wheel.animations(),2);
wheel.docEvents.pointermove({...wheel.event,clientX:65});
wheel.advance(16);
assert.deepEqual(wheel.gradient(),[51,66,81,66]); // resume normal mouse trail
const resumedPaths=wheel.filledPaths();
const resumedRear=resumedPaths[resumedPaths.length-2][0];
assert.ok(Math.abs(resumedRear[2]-66)<3);
wheel.advance(750);
assert.equal(wheel.canvas().hidden,true);
const gentle=run({reduced:true});
gentle.docEvents.pointermove(gentle.event);
gentle.docEvents.wheel({...scrollEvent,target:gentle.event.target});
gentle.advance(16);
assert.equal(gentle.canvas().hidden,false);
assert.equal(gentle.animations(),0);
gentle.advance(260);
assert.equal(gentle.canvas().hidden,true);
console.log('PASS Popcat cursor state, native controls, smooth aligned ribbon, wheel direction, reduced-motion and cleanup');
