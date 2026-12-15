import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const makeNode = (value = '') => ({
  value, hidden: false, innerHTML: '', textContent: '', listeners: {},
  addEventListener(name, fn) { this.listeners[name] = fn; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  focus() {}, scrollIntoView() {}
});
const nodes = Object.fromEntries(['app','toast','searchPanel','searchInput','searchSuggestions','searchToggle','searchClose','searchForm','catalogFind','catalogGenre','catalogSort','catalogResults','catalogCount','catalogReset'].map(name => ['#'+name,makeNode()]));
nodes['#catalogSort'].value = 'library';
nodes['#app'].querySelector = selector => nodes[selector] || null;
const sample = Array.from({length:53}, (_, i) => ({
  slug: 'item-'+(i+1), title: 'Item '+(i+1), original_title: 'Item '+(i+1), poster_url:'/poster.png',
  type:'series', genres:[i<30?'A':'B'], tags:[], release_year:2026, episode_count:1,
  featured:i===0?1:0, status:'published'
}));
const listeners = {};
const location = {protocol:'file:', hash:'#home'};
const window = {
  CINEZERO_SAMPLE_MOVIES:sample,
  scrollTo(){},
  addEventListener(name,fn){ listeners[name]=fn; }
};
const document = {
  querySelector:selector => nodes[selector] || null,
  querySelectorAll:()=>[],
  addEventListener(){}
};
const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
runInNewContext(source,{window,document,location,structuredClone,console,localStorage:{getItem:()=>null}});
await new Promise(resolve => setImmediate(resolve));
const app = nodes['#app'];
const results = nodes['#catalogResults'];
const count = html => (html.match(/class="movie-card cinema-card"/g)||[]).length;
function go(hash){location.hash=hash;listeners.hashchange();}
assert.equal(count(app.innerHTML),24);
assert.match(app.innerHTML,/href="#home\/2"/);
assert.match(app.innerHTML,/Trang 1\/3/);
go('#home/2');
assert.equal(count(app.innerHTML),24);
assert.match(app.innerHTML,/href="#movie\/item-25"/);
assert.doesNotMatch(app.innerHTML,/class="movie-card cinema-card"[^]*href="#movie\/item-24"/);
go('#home/3');
assert.equal(count(app.innerHTML),5);
assert.match(app.innerHTML,/Trang 3\/3/);
go('#home/99');
assert.equal(count(app.innerHTML),5);
go('#home/-2');
assert.equal(count(app.innerHTML),24);
go('#browse/series');
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/data-page="2"/);
results.listeners.click({target:{closest:()=>({dataset:{page:'2'}})}});
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/Trang 2\/3/);
assert.match(results.innerHTML,/href="#movie\/item-25"/);
const genre = nodes['#catalogGenre'];
genre.value='B';
genre.listeners.change();
assert.equal(count(results.innerHTML),23);
assert.doesNotMatch(results.innerHTML,/cinema-pagination/);
genre.value='unknown';
genre.listeners.change();
assert.equal(count(results.innerHTML),0);
assert.match(results.innerHTML,/empty-state/);
