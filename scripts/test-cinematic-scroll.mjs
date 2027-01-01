import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

let styleWrites=0, rangeReads=0, rootHeight=2000, resize;
const style = () => ({setProperty(k,v){styleWrites++;this[k]=v},removeProperty(k){delete this[k]}});
const card = top => ({
  style:style(), attrs:{}, matches:()=>true,
  getBoundingClientRect:()=>({top}),
  setAttribute(k,v){this.attrs[k]=v},
  removeAttribute(k){delete this.attrs[k]}
});
const visible=card(100), offscreen=card(900);
let cards=[visible,offscreen];
const hero={style:style()};
const app={querySelector:()=>hero,querySelectorAll:()=>cards,contains:node=>cards.includes(node)};
const bar={hidden:true,style:style()};
const root={get scrollHeight(){rangeReads++;return rootHeight},clientHeight:720,scrollTop:0};
const callbacks={}, frames=[];
let io, mutations;
class IO {
  constructor(fn){this.fn=fn;this.nodes=new Set();io=this}
  observe(node){this.nodes.add(node)}
  unobserve(node){this.nodes.delete(node)}
  disconnect(){this.nodes.clear()}
}
class MO {constructor(fn){mutations=fn}observe(){}}
class RO {constructor(fn){resize=fn}observe(){}}
const motion={matches:false,addEventListener(_,fn){callbacks.motion=fn}};
const location={hash:'#home'};
const window={
  innerHeight:720,scrollY:0,matchMedia:()=>motion,
  requestAnimationFrame(fn){frames.push(fn);return frames.length},
  addEventListener(name,fn){callbacks[name]=fn}
};
const document={getElementById:id=>id==='app'?app:bar,scrollingElement:root};
const flush=()=>{while(frames.length)frames.shift()()};
const source=await readFile(new URL('../public/cinematic-scroll.js',import.meta.url),'utf8');
runInNewContext(source,{window,document,location,IntersectionObserver:IO,MutationObserver:MO,ResizeObserver:RO});
flush();
assert.equal(visible.attrs['data-cz-scroll'],undefined);
assert.equal(offscreen.attrs['data-cz-scroll'],'pending');
assert.ok(io.nodes.has(offscreen));
assert.equal(bar.hidden,false);
assert.equal(bar.style.transform,'scaleX(0)');
root.scrollTop=640;window.scrollY=320;callbacks.scroll();callbacks.scroll();
assert.equal(frames.length,1);flush();
assert.equal(bar.style.transform,'scaleX(0.5)');
assert.equal(hero.style['--cz-scroll-depth'],'14.08px');
const previousReads=rangeReads, previousWrites=styleWrites;
for(let i=0;i<120;i++){window.scrollY=321+i;root.scrollTop=640+i;callbacks.scroll();flush();}
assert.equal(rangeReads,previousReads,'no document geometry reads on unchanged layout during scroll');
assert.equal(styleWrites,previousWrites,'no repeated hero depth writes past its travel');
rootHeight=3280;root.scrollTop=1280;resize();flush();
assert.equal(bar.style.transform,'scaleX(0.5)','resize invalidates cached range');
assert.equal(rangeReads,previousReads+1);

io.fn([{target:offscreen,isIntersecting:true}]);
assert.equal(offscreen.attrs['data-cz-scroll'],'entered');
assert.equal(io.nodes.has(offscreen),false);
mutations([{addedNodes:[{matches:()=>false,querySelector:()=>null}],removedNodes:[]}]);assert.equal(frames.length,0,'ignore backdrop image mutations');
const fresh=card(1000);cards.push(fresh);
mutations([{addedNodes:[fresh],removedNodes:[]}]);flush();
assert.equal(fresh.attrs['data-cz-scroll'],'pending');
motion.matches=true;callbacks.motion();flush();
assert.equal(bar.hidden,true);
assert.equal(fresh.attrs['data-cz-scroll'],undefined);
assert.equal(io.nodes.size,0);
assert.equal(hero.style['--cz-scroll-depth'],undefined);
motion.matches=false;callbacks.motion();flush();
assert.equal(fresh.attrs['data-cz-scroll'],'pending');
location.hash='#watch/mock';callbacks.hashchange();flush();
assert.equal(bar.hidden,true);
assert.equal(io.nodes.size,0);
assert.equal(fresh.attrs['data-cz-scroll'],undefined);
console.log('PASS cinematic scroll: one-shot reveal, coalesced progress, dynamic content, reduced motion and watch route');
