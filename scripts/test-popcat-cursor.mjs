import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
const source = await readFile(new URL('../public/popcat-cursor.js',import.meta.url),'utf8');
const run = ({fine=true,reduced=false,forced=false}={}) => {
  class Element { constructor(native=false){this.native=native;} closest(){return this.native?this:null;} }
  const docEvents = {}, winEvents={}, classes=new Set(), mediaEvents={};
  let visual, animationCount=0, cancelled=0;
  class FakeImage extends Element {
    constructor(){super();this.style={};visual=this;}
    setAttribute(){}
    set src(value){assert.match(value,/^data:image\/png;base64,/);this.onload();}
    animate(){animationCount++;return {cancel(){cancelled++;}};}
  }
  const body={classList:{add(c){classes.add(c)},remove(c){classes.delete(c)}},append(n){assert.equal(n,visual)}};
  const doc={body,hidden:false,fullscreenElement:null,addEventListener(k,cb){docEvents[k]=cb},elementFromPoint(){return new Element()}};
  const queries={'(any-pointer: fine)':fine,'(prefers-reduced-motion: reduce)':reduced,'(forced-colors: active)':forced};
  const win={matchMedia(q){return {matches:queries[q],addEventListener(k,cb){mediaEvents[q]=cb}}},addEventListener(k,cb){winEvents[k]=cb}};
  runInNewContext(source,{document:doc,window:win,Image:FakeImage,Element});
  const event={target:new Element(),pointerType:'mouse',clientX:35,clientY:50,button:0};
  return {visual,classes,docEvents,winEvents,event,doc,Element,animations:()=>animationCount,canceled:()=>cancelled};
};
const r=run();
assert.equal(r.visual.hidden,true);
r.docEvents.pointermove(r.event);
assert.equal(r.visual.hidden,false);
assert.equal(r.visual.style.left,'35px');
assert.equal(r.visual.style.top,'50px');
assert.ok(r.classes.has('cz-popcat-active'));
r.docEvents.pointerdown(r.event);
assert.equal(r.animations(),1);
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
for(const opts of [{fine:false},{forced:true}]){
  const native=run(opts);native.docEvents.pointerdown(native.event);assert.equal(native.visual.hidden,true);
}
console.log('PASS Popcat exact asset, mouse hotspot, click, native controls, reduced motion, touch');
