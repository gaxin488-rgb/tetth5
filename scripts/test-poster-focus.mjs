import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFile} from 'node:fs/promises';
const source=await readFile(new URL('../public/poster-focus.js',import.meta.url),'utf8');
const css=await readFile(new URL('../public/premium.css',import.meta.url),'utf8');
const appSource=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
const html=await readFile(new URL('../public/index.html',import.meta.url),'utf8');
class Node {
  constructor(classes=[],bounds={left:0,top:0,width:180,height:270}) {
    this.classes=new Set(classes);this.bounds=bounds;this.children=[];this.parentElement=null;this.isConnected=true;this.dataset={};
    this.classList={add:(...c)=>c.forEach(x=>this.classes.add(x)),remove:(...c)=>c.forEach(x=>this.classes.delete(x)),contains:c=>this.classes.has(c)};
    this.props=new Map();this.style={setProperty:(k,v)=>this.props.set(k,v),removeProperty:k=>this.props.delete(k)};
    this.events={};
  }
  append(n){n.parentElement=this;this.children.push(n);}
  insertBefore(n,ref){n.parentElement=this;this.children.splice(Math.max(0,this.children.indexOf(ref)),0,n);}
  remove(){if(this.parentElement)this.parentElement.children=this.parentElement.children.filter(x=>x!==this);this.isConnected=false;}
  matches(s){if(s==='[data-cz-poster-image]')return this.poster===true;if(s.includes('data-cz-backdrop'))return this.classes.has('cinema-card');return this.classes.has(s.slice(1));}
  closest(s){return this.matches(s)?this:this.parentElement?.closest(s);}
  querySelector(s){return this.children.find(x=>x.matches(s))||this.children.map(x=>x.querySelector(s)).find(Boolean)||null;}
  contains(n){return n===this||this.children.some(x=>x.contains(n));}
  getBoundingClientRect(){const r=this.bounds;return {...r,right:r.left+r.width,bottom:r.top+r.height};}
  getAttribute(k){return this[k]??null;}
  setAttribute(k,v){this[k]=v;}
  addEventListener(k,v){this.events[k]=v;}
}
function harness(motion=true){
  let enabled=motion,loads=0,callbacks=new Map(),counter=0;
  const app=new Node(),grid=new Node([],{left:18,top:0,width:1150,height:660});app.append(grid);
  const cards=[];
  for(let i=0;i<6;i++){
    const card=new Node(['cinema-card'],{left:20+i*190,top:20,width:178,height:310});card.dataset.czBackdrop='/wide'+i+'.svg';
    const wrap=new Node(['poster-wrap'],{left:20+i*190,top:20,width:178,height:267});
    const link=new Node(['cz-poster-media']);const poster=new Node();poster.poster=true;poster.src='/poster'+i+'.svg';const play=new Node(['poster-play']);
    link.append(poster);link.append(play);wrap.append(link);card.append(wrap);grid.append(card);cards.push({card,wrap,link});
  }
  class Img extends Node {constructor(){super();this.naturalWidth=640;this.naturalHeight=360;} set src(v){this.url=v;loads++;}}
  const doc={getElementById:()=>app,documentElement:{clientWidth:1200},elementFromPoint:(x,y)=>cards.find(({wrap})=>x>=wrap.bounds.left&&x<wrap.bounds.left+wrap.bounds.width&&y>=wrap.bounds.top&&y<wrap.bounds.top+wrap.bounds.height)?.link||grid,addEventListener:(k,v)=>globalEvents[k]=v};
  const globalEvents={};const mql={get matches(){return enabled;},addEventListener:(k,v)=>globalEvents['media:'+k]=v};
  const context={document:doc,window:{matchMedia:()=>mql},matchMedia:()=>mql,
    Image:Img,MutationObserver:class{constructor(fn){globalEvents.mutation=fn;}observe(){}},
    setTimeout:fn=>{const id=++counter;callbacks.set(id,fn);return id;},clearTimeout:id=>callbacks.delete(id),requestAnimationFrame:fn=>fn(),addEventListener:(k,v)=>globalEvents[k]=v};
  vm.runInNewContext(source,context);
  return {app,grid,cards,globalEvents,runTimers:()=>{for(const fn of [...callbacks.values()])fn();callbacks.clear();},get loads(){return loads;},
    over:(i,type='mouse')=>app.events.pointerover({pointerType:type,target:cards[i].link,relatedTarget:null,clientX:cards[i].wrap.bounds.left+80,clientY:120}),
    out:i=>app.events.pointerout({target:cards[i].link,relatedTarget:null,clientX:5,clientY:5}),
    disable:()=>{enabled=false;globalEvents['media:change']();}};
}
const h=harness();assert.equal(h.loads,0);
h.over(0);assert(!h.cards[0].card.classes.has('cz-card-focused'));assert(!h.cards[1].card.classes.has('cz-card-dimmed'));assert.equal(h.loads,0);
h.runTimers();assert.equal(h.loads,1);const image=h.cards[0].link.children.find(x=>x.url);assert(!h.cards[0].card.classes.has('cz-card-wide'));image.onload();assert(h.cards[0].card.classes.has('cz-card-focused'));assert(h.cards[1].card.classes.has('cz-card-dimmed'));assert(!h.cards[5].card.classes.has('cz-card-dimmed'));
assert(h.cards[0].card.classes.has('cz-card-wide'));const left=Number.parseFloat(h.cards[0].card.props.get('--cz-focus-x'))+20;assert(left>=20);assert(Number.parseFloat(h.cards[0].card.props.get('--cz-focus-w'))>178*1.5);
h.out(0);assert(!h.cards[0].card.classes.has('cz-card-wide'));assert(!h.cards[1].card.classes.has('cz-card-dimmed'));assert(!h.cards[0].link.children.includes(image));
h.over(5);h.runTimers();h.cards[5].link.children.find(x=>x.url).onload();assert(h.cards[5].card.classes.has('cz-card-wide'));const right=970+Number.parseFloat(h.cards[5].card.props.get('--cz-focus-x'))+Number.parseFloat(h.cards[5].card.props.get('--cz-focus-w'));assert(right<=1165);
h.globalEvents.scroll({target:h.grid});assert(h.cards[5].card.classes.has('cz-card-focused'));h.globalEvents.scroll();assert(!h.cards[5].card.classes.has('cz-card-focused'));
h.over(1);h.out(1);h.runTimers();assert.equal(h.loads,2,'moving before delay does not load artwork');
h.over(2);h.runTimers();h.cards[2].link.children.find(x=>x.url).onerror();assert(!h.cards[2].card.classes.has('cz-card-focused'));assert(!h.cards[1].card.classes.has('cz-card-dimmed'));assert(!h.cards[2].card.classes.has('cz-card-wide'));h.disable();assert(!h.cards[2].card.classes.has('cz-card-focused'));
const resumed=harness();resumed.over(3);resumed.globalEvents.scroll();resumed.app.events.pointermove({pointerType:'mouse',target:resumed.cards[3].link,relatedTarget:null,clientX:670,clientY:120});resumed.runTimers();resumed.cards[3].link.children.find(x=>x.url).onload();assert(resumed.cards[3].card.classes.has('cz-card-focused'));const disabled=harness(false);disabled.over(0);disabled.runTimers();assert.equal(disabled.loads,0);const touch=harness();touch.over(0,'touch');touch.runTimers();assert.equal(touch.loads,0);
assert(html.includes('poster-focus.js?v=9'));assert(appSource.includes('data-cz-backdrop="${esc(m.backdrop_url'));assert(css.includes('prefers-reduced-motion:reduce'));assert(css.includes('scale:.86'));assert(css.includes('filter:blur(1px)'));assert(css.includes('scroll-snap-type:none!important'));assert(!css.includes('scale:1.32'));assert(!source.includes('prefers-reduced-motion: no-preference'));assert(source.includes("'(min-width: 651px)'"));
const missing=harness();missing.cards[0].card.dataset.czBackdrop='';missing.over(0);missing.runTimers();assert.equal(missing.loads,0);assert(!missing.cards[0].card.classes.has('cz-card-focused'));assert(!missing.cards[1].card.classes.has('cz-card-dimmed'));
const portrait=harness();portrait.over(0);portrait.runTimers();const portraitImg=portrait.cards[0].link.children.find(x=>x.url);portraitImg.naturalWidth=300;portraitImg.naturalHeight=450;portraitImg.onload();assert(!portrait.cards[0].card.classes.has('cz-card-focused'));assert(!portrait.cards[1].card.classes.has('cz-card-dimmed'));
const equal=harness();equal.cards[0].card.dataset.czBackdrop='/poster0.svg';equal.over(0);equal.runTimers();assert.equal(equal.loads,0);assert(!equal.cards[0].card.classes.has('cz-card-focused'));
const nearSquare=harness();nearSquare.over(0);nearSquare.runTimers();const bad=nearSquare.cards[0].link.children.find(x=>x.url);bad.naturalWidth=450;bad.naturalHeight=360;bad.onload();assert(!nearSquare.cards[0].card.classes.has('cz-card-wide'));
assert(css.includes('@keyframes cz-backdrop-expand{from{scale:.83}to{scale:1}}'));assert(css.includes('visibility:hidden!important;opacity:0!important'));assert(!css.includes('transition:width 420ms'));assert(source.includes('img.naturalWidth/img.naturalHeight<1.45'));
const cached=harness();cached.over(0);cached.runTimers();const cachedImage=cached.cards[0].link.children.find(x=>x.url);cachedImage.onload();cached.out(0);cached.over(0);assert.equal(cached.loads,1);assert(cached.cards[0].card.classes.has('cz-card-wide'));assert(cached.cards[0].link.children.includes(cachedImage));
assert(source.includes('HOVER_DELAY_MS=35'));assert(source.includes('CACHE_LIMIT=4'));assert(source.includes('img.decode()'));assert(!css.includes('filter 300ms'));
const handoff=harness();handoff.over(0);handoff.runTimers();handoff.cards[0].link.children.find(x=>x.url).onload();handoff.app.events.pointerout({pointerType:'mouse',target:handoff.cards[0].link,relatedTarget:handoff.cards[1].link,clientX:290,clientY:120});assert(!handoff.cards[0].card.classes.has('cz-card-wide'));handoff.runTimers();handoff.cards[1].link.children.find(x=>x.url).onload();assert(handoff.cards[1].card.classes.has('cz-card-wide'));handoff.app.events.pointermove({pointerType:'mouse',target:handoff.grid,clientX:10,clientY:15});assert(!handoff.cards[1].card.classes.has('cz-card-wide'));
assert(source.includes("new Event('cz-backdrop-priority')"));
const hitbox=harness();hitbox.over(0);hitbox.runTimers();hitbox.cards[0].link.children.find(x=>x.url).onload();assert(hitbox.cards[0].card.classes.has('cz-card-wide'));
hitbox.app.events.pointermove({pointerType:'mouse',target:hitbox.cards[0].link,clientX:199,clientY:120});assert(!hitbox.cards[0].card.classes.has('cz-card-wide'),'leaving original poster inside wide art collapses');
hitbox.over(0);assert(hitbox.cards[0].card.classes.has('cz-card-wide'));hitbox.app.events.pointermove({pointerType:'mouse',target:hitbox.cards[0].link,clientX:290,clientY:120});assert(!hitbox.cards[0].card.classes.has('cz-card-wide'));hitbox.runTimers();hitbox.cards[1].link.children.find(x=>x.url).onload();assert(hitbox.cards[1].card.classes.has('cz-card-wide'),'underlying next poster is selected');
hitbox.app.events.pointermove({pointerType:'mouse',target:hitbox.cards[1].card,clientX:290,clientY:300});assert(!hitbox.cards[1].card.classes.has('cz-card-wide'),'poster title is not a focus target');
console.log('PASS backdrop-only focus: no portrait zoom, pending/missing/error/portrait assets stay normal, wide artwork expands, scroll and touch guards.');
