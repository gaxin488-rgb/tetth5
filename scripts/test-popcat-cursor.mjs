import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source = await readFile(new URL('../public/popcat-cursor.js',import.meta.url),'utf8');
const run = ({fine=true,reduced=false,forced=false}={}) => {
  class Element { constructor(native=false){this.native=native;} closest(){return this.native?this:null;} }
  const docEvents = {}, winEvents={}, classes=new Set(), mediaEvents={};
  let visual, animationCount=0, cancelled=0, now=0, nextTimer=0;
  const timers=new Map(), particles=new Set();
  class FakeImage extends Element {
    constructor(width){super();this.style={};this.dataset={};if(width===32)visual=this;}
    setAttribute(){}
    set src(value){assert.match(value,/^data:image\/png;base64,/);this._src=value;this.onload?.();}
    get src(){return this._src;}
    animate(){animationCount++;return {cancel(){cancelled++;}};}
  }
  const body={classList:{add(c){classes.add(c)},remove(c){classes.delete(c)}},append(n){if(n!==visual)particles.add(n)}};
  const doc={body,hidden:false,fullscreenElement:null,createElement(){return {style:{setProperty(k,v){this[k]=v;}},setAttribute(){},remove(){particles.delete(this);}};},addEventListener(k,cb){docEvents[k]=cb},elementFromPoint(){return new Element()}};
  const queries={'(any-pointer: fine)':fine,'(prefers-reduced-motion: reduce)':reduced,'(forced-colors: active)':forced};
  const win={matchMedia(q){return {matches:queries[q],addEventListener(k,cb){mediaEvents[q]=cb}}},addEventListener(k,cb){winEvents[k]=cb}};
  runInNewContext(source,{document:doc,window:win,Image:FakeImage,Element,performance:{now:()=>now},setTimeout(fn,ms){const id=++nextTimer;timers.set(id,{fn,at:now+ms});return id;},clearTimeout(id){timers.delete(id);}});
  const event={target:new Element(),pointerType:'mouse',clientX:35,clientY:50,button:0};
  return {visual,classes,docEvents,winEvents,event,doc,Element,particles,animations:()=>animationCount,canceled:()=>cancelled,advance(ms){now+=ms;for(const [id,t] of timers){if(t.at<=now){timers.delete(id);t.fn();}}}};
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
// Fast pointer motion emits at most a bounded set of transient meteor sprites.
const trail=run();
trail.docEvents.pointermove(trail.event);
assert.equal(trail.particles.size,0);
trail.advance(30); trail.docEvents.pointermove({...trail.event,clientX:55});
assert.equal(trail.particles.size,1);
const first=[...trail.particles][0];
assert.equal(first.className,'cz-cursor-meteor');
assert.equal(first.style['--cz-meteor-angle'],'0deg');
assert.equal(first.style.left,'51px');
assert.equal(first.style.top,'66px');
assert.equal(first.style['--cz-meteor-length'],'20px');
trail.advance(15);
trail.docEvents.pointermove({...trail.event,clientX:55,clientY:80});
const vertical=[...trail.particles][1];
assert.equal(vertical.style.left,'71px');
assert.equal(vertical.style.top,'66px');
assert.equal(vertical.style['--cz-meteor-angle'],'90deg');
assert.equal(vertical.style['--cz-meteor-length'],'30px');
trail.advance(15);
trail.docEvents.pointermove({...trail.event,clientX:25,clientY:40});
const diagonal=[...trail.particles][2];
assert.equal(diagonal.style.left,'71px');
assert.equal(diagonal.style.top,'96px');
assert.equal(diagonal.style['--cz-meteor-length'],'50px');
assert.ok(Math.abs(parseFloat(diagonal.style['--cz-meteor-angle']) - Math.atan2(-40,-30)*180/Math.PI)<.001);
trail.docEvents.pointermove({...trail.event,clientX:75});
assert.equal(trail.particles.size,3); // throttle
for(let i=1;i<=25;i++){trail.advance(28);trail.docEvents.pointermove({...trail.event,clientX:75+i*20});}
assert.ok(trail.particles.size<=48);
trail.advance(900);
assert.equal(trail.particles.size,0);
trail.advance(30);trail.docEvents.pointermove({...trail.event,clientX:700});
assert.equal(trail.particles.size,1);
trail.docEvents.pointermove({...trail.event,target:new trail.Element(true)});
assert.equal(trail.particles.size,0);
trail.docEvents.pointermove(trail.event);
trail.advance(30);trail.docEvents.pointermove({...trail.event,clientX:70});
trail.winEvents.hashchange();
assert.equal(trail.particles.size,0);
still.docEvents.pointermove(still.event);still.advance(30);still.docEvents.pointermove({...still.event,clientX:80});
assert.equal(still.particles.size,1); // reduced motion keeps a static visible line until cleanup
still.advance(450);
assert.equal(still.particles.size,0);
console.log('PASS Popcat cursor state, native controls, visible and aligned reduced-motion meteor line, bounded trail and cleanup');

