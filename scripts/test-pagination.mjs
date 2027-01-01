import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';

const makeNode = (value = '') => ({
  value, hidden: false, innerHTML: '', textContent: '', listeners: {}, nodeType: 1, dataset: {}, isConnected: true,
  addEventListener(name, fn) { this.listeners[name] = fn; },
  matches() { return false; },
  querySelector() { return null; },
  querySelectorAll() { return []; },
  focus() {}, scrollIntoView() {}, setAttribute(name, value) { this[name] = value; },
  removeAttribute(name) { delete this[name]; }
});
const nodes = Object.fromEntries(['app','toast','searchPanel','searchInput','searchSuggestions','searchToggle','searchClose','searchForm','catalogFind','catalogGenre','catalogSort','catalogResults','catalogCount','catalogReset','detailFavorite','idolExplorer','idolList','idolSearch','idolSort','idolExpand','idolStatus'].map(name => ['#'+name,makeNode()]));
nodes['#catalogSort'].value = 'library';
nodes['#app'].querySelector = selector => nodes['#app'].innerHTML.includes('id="'+selector.slice(1)+'"') ? nodes[selector] || null : null;
nodes['#idolList'].classList={toggle(name,value){this[name]=value;}};
nodes['#idolExplorer'].contains=()=>true;
const genreButtons = ['', 'A', 'B'].map(genre => Object.assign(makeNode(), {dataset:{genre}}));
nodes['#app'].querySelectorAll = selector => selector === '[data-genre]' && nodes['#app'].innerHTML.includes('cinema-genre-menu') ? genreButtons : [];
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
  // The DOM fixture renders routes synchronously, without view transitions.
  matchMedia(query){ return {media:query,matches:false}; },
  addEventListener(name,fn){ listeners[name]=fn; }
};
const document = {
  querySelector:selector => nodes[selector] || null,
  querySelectorAll:()=>[],
  addEventListener(){}
};
// The fixture does not parse HTML into DOM nodes. Model the two browser APIs
// and explicitly exercise the observer/image state transitions below.
let artworkObserver;
class MockMutationObserver {
  constructor(callback) { this.callback = callback; artworkObserver = this; }
  observe(target, options) { this.target = target; this.options = options; }
}
const artworkImages = [];
class MockImage {
  constructor() { this.complete = false; this.naturalWidth = 0; artworkImages.push(this); }
  set src(value) { this.url = value; }
  get src() { return this.url; }
}
nodes['#app'].setAttribute('aria-busy','true');
const storage = new Map();let favoriteReads=0;
nodes['#toast'].classList = {add(){},remove(){}};
const source = await readFile(new URL('../public/app.js', import.meta.url), 'utf8');
runInNewContext(source.replace(/\}\)\(\);\s*$/, 'window.__testStripTrackingParams = stripTrackingParams; window.__testCatalogActors = catalogActors; window.__testSetMovies = items => { movies = items.map(normalizeMovieData); }; })();'),{window,document,location,structuredClone,console,MutationObserver:MockMutationObserver,Image:MockImage,clearTimeout(){},setTimeout(){return 1;},localStorage:{getItem:key=>{if(key==='cinezero_favorites')favoriteReads++;return storage.get(key)??null},setItem:(key,value)=>storage.set(key,value)}});
await new Promise(resolve => setImmediate(resolve));
const app = nodes['#app'];
const results = nodes['#catalogResults'];
assert.equal(app['aria-busy'], undefined);
assert.equal(artworkObserver.target, app);
assert.equal(artworkObserver.options.childList, true);
assert.equal(artworkObserver.options.subtree, true);

// Check actual artwork handlers rather than bypassing the newly added observer.
const observed = (...addedNodes) => artworkObserver.callback([{addedNodes}]);
const artworkContainer = makeNode();
const mockedPoster = Object.assign(makeNode(), {
  matches: selector => selector.includes('data-cz-poster-image'),
  closest: () => artworkContainer, complete: true, naturalWidth: 300
});
observed(mockedPoster);
assert.equal(artworkContainer.dataset.czState, 'ready');
mockedPoster.naturalWidth=0;
app.listeners.error({target:mockedPoster});
assert.equal(artworkContainer.dataset.czState,'error');
mockedPoster.naturalWidth=300;
app.listeners.load({target:mockedPoster});
assert.equal(artworkContainer.dataset.czState,'ready');
const sprite = sheet => Object.assign(makeNode(), {
  matches: selector => selector.includes('data-cz-idol-sheet'),
  dataset:{czIdolSheet:String(sheet), czState:'loading'}
});
const a0=sprite(0), a1=sprite(0), a2=sprite(4);
observed(a0,a1,a2);
assert.equal(artworkImages.length,2);
assert.equal(artworkImages[0].src,'./assets/idol/faces-0.webp');
artworkImages[0].naturalWidth=1152;
artworkImages[0].onload();
assert.deepEqual([a0.dataset.czState,a1.dataset.czState],['ready','ready']);
artworkImages[1].onerror();
assert.equal(a2.dataset.czState,'error');
const a3=sprite(0);
observed(a3);
assert.equal(artworkImages.length,2);
assert.equal(a3.dataset.czState,'ready');
const count = html => (html.match(/class="movie-card cinema-card"/g)||[]).length;
function go(hash){location.hash=hash;listeners.hashchange();}
assert.equal(count(app.innerHTML),24);
assert.equal(favoriteReads,1,'one favorites storage read for the page of 24 cards');
assert.equal((app.innerHTML.match(/data-cz-enter/g)||[]).length,12);
assert.match(app.innerHTML,/--cz-card-order:11/);
assert.doesNotMatch(app.innerHTML,/--cz-card-order:12/);
const searchPanel = nodes['#searchPanel'];
nodes['#searchToggle'].listeners.click();
assert.equal(searchPanel.hidden,false);
assert.equal(searchPanel.inert,false);
assert.equal(nodes['#searchToggle']['aria-expanded'],'true');
nodes['#searchClose'].listeners.click();
assert.equal(searchPanel.hidden,true);
assert.equal(searchPanel.inert,true);
assert.equal(nodes['#searchToggle']['aria-expanded'],'false');
assert.match(app.innerHTML,/href="#home\/2"/);
assert.match(app.innerHTML,/Trang 1\/3/);
assert.match(app.innerHTML, /class="cinema-feature"/);
assert.match(app.innerHTML, /style="--cz-feature-image:url\(&quot;[^"]+&quot;\)"/);
assert.doesNotMatch(app.innerHTML, /class="cinema-feature-art"/);
go('#home/2');
assert.doesNotMatch(app.innerHTML, /class="cinema-feature"/);
assert.equal(count(app.innerHTML),24);
assert.match(app.innerHTML,/href="#movie\/item-25"/);
assert.doesNotMatch(app.innerHTML,/class="movie-card cinema-card"[^]*href="#movie\/item-24"/);
go('#home/3');
assert.doesNotMatch(app.innerHTML, /class="cinema-feature"/);
assert.equal(count(app.innerHTML),5);
assert.match(app.innerHTML,/Trang 3\/3/);
go('#home/99');
assert.equal(count(app.innerHTML),5);
go('#home/-2');
assert.match(app.innerHTML, /class="cinema-feature"/);
assert.equal(count(app.innerHTML),24);
go('#home/2');
go('#home');
assert.match(app.innerHTML, /class="cinema-feature"/);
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

const shell = await readFile(new URL('../public/index.html', import.meta.url), 'utf8');
assert.equal((shell.match(/href="#genres" data-nav="genres"/g)||[]).length,2);
assert.match(shell,/premium\.css\?v=37-screen-priority/);
assert.match(shell,/cinematic-scroll\.js\?v=3/);
assert.match(shell,/cinematic-story\.js\?v=3/);
assert.match(shell,/id="cz-scroll-progress" aria-hidden="true" hidden/);
assert.match(shell,/cz-catalog-loading-grid/);
assert.match(shell,/aria-busy="true"/);
assert.match(shell,/class="mobile-dock"/);
go('#genres');
assert.doesNotMatch(app.innerHTML,/cinema-filter-bar|id="catalogFind"|id="catalogGenre"|id="catalogSort"/);
assert.match(app.innerHTML,/cinema-genre-menu/);
assert.match(app.innerHTML,/data-genre="A"/);
assert.match(app.innerHTML,/data-genre="B"/);
assert.equal(count(results.innerHTML),24);
assert.equal(genreButtons[0]['aria-pressed'],'true');
genreButtons[2].listeners.click();
assert.equal(nodes['#app'].querySelector('#catalogGenre'),null);
assert.equal(count(results.innerHTML),23);
assert.equal(genreButtons[2]['aria-pressed'],'true');
assert.doesNotMatch(results.innerHTML,/cinema-pagination/);
go('#genres/A');
assert.equal(nodes['#app'].querySelector('#catalogGenre'),null);
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/Trang 1\/2/);
assert.equal(genreButtons[1]['aria-pressed'],'true');
results.listeners.click({target:{closest:()=>({dataset:{page:'2'}})}});
assert.equal(count(results.innerHTML),6);
assert.match(results.innerHTML,/Trang 2\/2/);
genreButtons[2].listeners.click();
assert.equal(genreButtons[2]['aria-pressed'],'true');
assert.equal(count(results.innerHTML),23);
genreButtons[0].listeners.click();
assert.equal(genreButtons[0]['aria-pressed'],'true');
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/Trang 1\/3/);
genreButtons[1].listeners.click();
nodes['#catalogReset'].listeners.click();
assert.equal(genreButtons[0]['aria-pressed'],'true');
assert.match(results.innerHTML,/Trang 1\/3/);

// Actor extraction: mixed metadata, concatenated names, aliases and safe fallback.
const actorCases = [
  [
    {
      "tags": [
        "Haruka Riri Honoka Tsuji Mina Kitano"
      ]
    },
    [
      "Haruka Riri",
      "Honoka Tsuji",
      "Mina Kitano"
    ]
  ],
  [
    {
      "tags": [
        "Miu Shiramine",
        "Miu Shiromine",
        "Yuko Ono",
        "Aoi",
        "Aoi (Yuko Ono)",
        "Tina Yuzuki",
        "Rio",
        "Rio (Tina Yuzuki)"
      ]
    },
    [
      "Miu Shiromine",
      "Aoi (Yuko Ono)",
      "Rio (Tina Yuzuki)"
    ]
  ],
  [
    {
      "tags": "ABP-123||Haruka Riri Honoka Tsuji Mina Kitano||Japan||Idea Pocket||Nhật Bản||R18||Kinh điển||Tam Ly||Tameike Goro"
    },
    [
      "Haruka Riri",
      "Honoka Tsuji",
      "Mina Kitano"
    ]
  ],
  [
    {
      "tags": [
        "Diễn viên: Hashimoto Arina (Arata Arina)",
        "Arata Arina",
        "Akari Tsumugi",
        "Tsumugi Akari",
        "Himari Kinoshita (Himari Hanazawa) Honoka Tsuji"
      ]
    },
    [
      "Hashimoto Arina (Arata Arina)",
      "Tsumugi Akari",
      "Himari Kinoshita (Himari Hanazawa)",
      "Honoka Tsuji"
    ]
  ],
  [
    {
      "tags": [
        "Tsukasa Aoi",
        "Miru",
        "SOD Create",
        "Hon Naka",
        "Ballet",
        "S1 NO.1 STYLE",
        "JP",
        "Phim lẻ"
      ]
    },
    [
      "Tsukasa Aoi",
      "Miru"
    ]
  ],
  [
    {
      "tags": [
        "Yua Mikami"
      ],
      "type": "movie",
      "original_title": "Minami Aizawa"
    },
    [
      "Yua Mikami"
    ]
  ],
  [
    {
      "tags": [
        "R18",
        "Japan",
        "Prestige"
      ],
      "type": "movie",
      "original_title": "Miu Shiramine"
    },
    [
      "Miu Shiromine"
    ]
  ],
  [
    {
      "tags": [],
      "type": "movie",
      "original_title": "Akane Mitani"
    },
    [
      "Akane Mitani"
    ]
  ],
  [
    {
      "tags": [],
      "type": "movie",
      "original_title": "\"Miu Shiromine\""
    },
    []
  ],
  [
    {
      "tags": [],
      "type": "movie",
      "original_title": "The Long Journey Home With A Friend"
    },
    []
  ],
  [
    {
      "tags": [],
      "type": "movie",
      "original_title": "A Very Long Title That Should Never Become An Actor Name"
    },
    []
  ],
  [
    {
      "tags": [],
      "type": "movie",
      "original_title": "Blue Sky"
    },
    []
  ],
  [
    {
      "tags": [
        "Hana Yamada"
      ],
      "type": "movie",
      "original_title": "Blue Sky"
    },
    [
      "Hana Yamada"
    ]
  ],
  [
    {
      "tags": [],
      "actors": [
        "Nao Satsuki"
      ],
      "type": "movie",
      "original_title": "Yua Mikami"
    },
    [
      "Nao Satsuki"
    ]
  ],
  [
    {
      "tags": [
        "R18",
        "Nhật Bản",
        "Attackers"
      ]
    },
    []
  ]
];
for (const [movie, expected] of actorCases) assert.deepEqual(Array.from(window.__testCatalogActors(movie)), expected);

// The standalone movie route has no library filter bar, while actor grouping and pagination remain available.
window.__testSetMovies(sample.map(m=>({...m,type:'movie',tags:['Haruka Riri']})));
go('#browse/movie');
assert.doesNotMatch(app.innerHTML,/cinema-filter-bar|id="catalogFind"|id="catalogGenre"|id="catalogSort"|id="catalogCount"/);
assert.match(app.innerHTML,/movie-actor-head/);
assert.match(app.innerHTML,/data-actor="haruka riri"/);
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/data-page="2"/);
results.listeners.click({target:{closest:()=>({dataset:{page:'2'}})}});
assert.equal(count(results.innerHTML),24);
assert.match(results.innerHTML,/href="#movie\/item-25"/);
// A directory with more than eight actors opens compactly and filters the film results.
const idolNames=['Hashimoto Arina (Arata Arina)','Minami Aizawa','Yua Mikami','Karen Kaede','Saeko Matsushita','Aoi (Yuko Ono)','Remu Suzumori','Saika Kawakita','Aki Sasaki','Tsumugi Akari'];
window.__testSetMovies(idolNames.flatMap((name,i)=>sample.slice(0,10-i).map((m,j)=>({...m,slug:`idol-${i}-${j}`,type:'movie',actors:[name],tags:[]}))));
window.CINEZERO_IDOL_AVATARS={'hashimoto arina (arata arina)':[0,1,2]};
go('#browse/movie');
assert.equal((app.innerHTML.match(/class="idol-card"/g)||[]).length,8);
assert.match(app.innerHTML,/idol-avatar has-face[^>]*data-cz-idol-sheet="0"[^>]*data-cz-state="loading"/);
assert.equal((app.innerHTML.match(/class="idol-avatar is-placeholder" aria-hidden="true">\?<\/span>/g)||[]).length,7);
assert.match(app.innerHTML,/data-actor=""/);
const idolList=nodes['#idolList'], idolExpand=nodes['#idolExpand'], idolSearch=nodes['#idolSearch'], idolSort=nodes['#idolSort'];
idolExpand.listeners.click();
assert.equal((idolList.innerHTML.match(/class="idol-card"/g)||[]).length,10);
assert.equal(idolExpand['aria-expanded'],'true');
idolSort.value='name';idolSort.listeners.change();
assert.match(idolList.innerHTML,/data-actor="aki sasaki"[^]*data-actor="aoi \(yuko ono\)"/);
idolSearch.value='akari tsumugi';idolSearch.listeners.input();
assert.equal((idolList.innerHTML.match(/class="idol-card"/g)||[]).length,1);
assert.match(idolList.innerHTML,/Tsumugi Akari/);
assert.equal(idolExpand.hidden,true);
nodes['#idolExplorer'].listeners.click({target:{closest:()=>({dataset:{actor:'tsumugi akari'}})}});
assert.equal(count(results.innerHTML),1);
assert.match(nodes['#idolStatus'].textContent,/Đang chọn: Tsumugi Akari/);
nodes['#idolExplorer'].listeners.click({target:{closest:()=>({dataset:{actor:''}})}});
assert.equal(count(results.innerHTML),24);
idolSearch.value='none-here';idolSearch.listeners.input();assert.match(idolList.innerHTML,/Không tìm thấy diễn viên/);
idolSearch.value='';idolSearch.listeners.input();idolExpand.listeners.click();
assert.equal((idolList.innerHTML.match(/class="idol-card"/g)||[]).length,8);
window.__testSetMovies(sample.map(m=>({...m,type:'movie',tags:['Haruka Riri']})));
go('#genres');
assert.doesNotMatch(app.innerHTML,/cinema-filter-bar|id="catalogFind"|id="catalogGenre"|id="catalogSort"|idol-explorer/);
assert.match(app.innerHTML,/cinema-genre-menu/);

assert.match(app.innerHTML,/id="catalogCount"/);
const premiumCSS = await readFile(new URL('../public/premium.css', import.meta.url), 'utf8');
assert.match(premiumCSS,/\.cinema-results-head\.movie-actor-head\{display:block;width:100%/);
assert.match(premiumCSS,/\.idol-list\{display:grid;grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);

 // Incoming attribution cleanup preserves the current route and functional query parameters.
const trackedHome = new URL('https://example.com/?utm_source=chatgpt.com#home');
assert.equal(window.__testStripTrackingParams(trackedHome), true);
assert.equal(trackedHome.href, 'https://example.com/#home');
const trackedPage = new URL('https://example.com/?cineDrive=1&utm_source=chatgpt.com&lang=vi#home/2');
assert.equal(window.__testStripTrackingParams(trackedPage), true);
assert.equal(trackedPage.href, 'https://example.com/?cineDrive=1&lang=vi#home/2');
const trackedWatch = new URL('https://example.com/?utm_source=newsletter&utm_source=chatgpt.com#watch/test/3');
assert.equal(window.__testStripTrackingParams(trackedWatch), true);
assert.equal(trackedWatch.href, 'https://example.com/#watch/test/3');
const cleanLink = new URL('https://example.com/?cineDrive=1#genres');
assert.equal(window.__testStripTrackingParams(cleanLink), false);
assert.equal(cleanLink.href, 'https://example.com/?cineDrive=1#genres');

// Comprehensive cleanup across attribution variants and unrelated parameters.
const trackingCases = [
  [
    "https://example.com/?UTM_SOURCE=ChatGPT.COM&utm_medium=referral&utm_campaign=x#home/2",
    "https://example.com/#home/2",
    true
  ],
  [
    "https://example.com/?src=chatgpt.com&source=https%3A%2F%2Fchatgpt.com%2F&ref=chat.openai.com&referrer=CHATGPT&cineDrive=1#watch/test/3",
    "https://example.com/?cineDrive=1#watch/test/3",
    true
  ],
  [
    "https://example.com/?source=local&ref=other&lang=vi#genres",
    "https://example.com/?source=local&ref=other&lang=vi#genres",
    false
  ],
  [
    "https://example.com/?src=chatgpt.com&src=local&ref=chatgpt.com.evil.example#home",
    "https://example.com/?src=local&ref=chatgpt.com.evil.example#home",
    true
  ],
  [
    "https://example.com/?utm_content=card&utm_term=search#browse/movie",
    "https://example.com/#browse/movie",
    true
  ],
  [
    "https://example.com/#home",
    "https://example.com/#home",
    false
  ]
];
for(const [input, expected, changed] of trackingCases) {
  const url = new URL(input);
  assert.equal(window.__testStripTrackingParams(url), changed);
  assert.equal(url.href, expected);
}
const { default: worker } = await import(new URL('../worker/index.js', import.meta.url));
let assetCalls = 0;
const mockEnv = { ASSETS: { fetch: async () => { assetCalls++; return new Response('asset'); } } };
const redirected = await worker.fetch(new Request('https://2ten.dpdns.org/?utm_source=chatgpt.com&utm_medium=referral&cineDrive=1'), mockEnv, {});
assert.equal(redirected.status,302);
assert.equal(redirected.headers.get('location'),'/?cineDrive=1');
assert.equal(redirected.headers.get('cache-control'),'no-store');
assert.equal(assetCalls,0);
const indexRedirect = await worker.fetch(new Request('https://2ten.dpdns.org/index.html?src=chatgpt.com'), mockEnv, {});
assert.equal(indexRedirect.headers.get('location'),'/index.html');
const legacy = await worker.fetch(new Request('https://tetth5.gaxin488.workers.dev/?utm_source=chatgpt.com&cineDrive=1'), mockEnv, {});
assert.equal(legacy.headers.get('location'),'https://2ten.dpdns.org/?cineDrive=1');
const clean = await worker.fetch(new Request('https://2ten.dpdns.org/?cineDrive=1'), mockEnv, {});
assert.equal(clean.status,200);
assert.equal(assetCalls,1);
const health = await worker.fetch(new Request('https://2ten.dpdns.org/api/health?utm_source=chatgpt.com'), mockEnv, {});
assert.equal(health.status,200);
assert.equal(health.headers.get('location'),null);

assert.match(premiumCSS,/\.watch-page\.watch-refresh\{padding-top:8px\}/);

// Detail actions remain functional and accessible without visible labels.
go('#movie/item-1');
assert.match(app.innerHTML, /class="detail-hero" style="--cz-detail-image:url\(&quot;[^\"]+&quot;\)"/);
assert.doesNotMatch(app.innerHTML, /class="detail-hero" style="background-image/);
const playMarkup = app.innerHTML.match(/<a class="button primary detail-icon-button detail-play-button"[^>]*>(.*?)<\/a>/s);
const favoriteMarkup = app.innerHTML.match(/<button[^>]*id="detailFavorite"[^>]*>(.*?)<\/button>/s);
assert.ok(playMarkup && favoriteMarkup);
assert.match(playMarkup[0], /href="#watch\/item-1/);
assert.match(playMarkup[0], /aria-label="Xem ngay"/);
assert.match(favoriteMarkup[0], /aria-label="Thêm vào yêu thích"/);
for (const markup of [playMarkup[1],favoriteMarkup[1]]) {
  assert.match(markup, /<svg\b/);
  assert.equal(markup.replace(/<[^>]*>/g,'').trim(),'');
}
const favoriteControl = nodes['#detailFavorite'];
favoriteControl.listeners.click({currentTarget:favoriteControl});
assert.equal(favoriteControl['aria-pressed'],'true');
assert.equal(favoriteControl['aria-label'],'Bỏ yêu thích');
assert.equal(JSON.parse(storage.get('cinezero_favorites'))[0],'item-1');
favoriteControl.listeners.click({currentTarget:favoriteControl});
assert.equal(favoriteControl['aria-pressed'],'false');
assert.equal(favoriteControl['aria-label'],'Thêm vào yêu thích');
assert.deepEqual(JSON.parse(storage.get('cinezero_favorites')),[]);
assert.match(premiumCSS,/\.detail-hero \.hero-actions \.detail-icon-button\{[^}]*border-radius:50%/);
assert.match(shell,/app\.js\?v=cinema52-screen-priority/);

// Rounded viewer panels share a matte edge; interactive selected states retain their accent.
assert.match(premiumCSS,/--cz-control-edge:#292f39/);
assert.match(premiumCSS,/\.search-panel,\s*\.mobile-menu,\s*\.cinema-filter-bar,[\s\S]*?\.watch-refresh \.watch-panel,[\s\S]*?border-color:transparent;\s*background-clip:border-box;/);
assert.match(premiumCSS,/\.watch-recommendation-art\{clip-path:inset\(0 round 5px\)\}/);
assert.match(premiumCSS,/\.watch-server-btn:not\(\[aria-pressed=true\]\):not\(:hover\)/);

// The hero paints all background layers together without a separate edge.
assert.match(premiumCSS,/background-image:radial-gradient[^\n]*var\(--cz-feature-image,none\)/);
assert.match(premiumCSS,/\.cinema-feature::before,\.cinema-feature::after\{content:none\}/);
assert.doesNotMatch(premiumCSS,/--cz-backdrop-edge/);

assert.match(premiumCSS,/background-image:linear-gradient[^\n]*var\(--cz-detail-image,none\)/);
assert.match(premiumCSS,/\.detail-hero::before\{content:none\}/);

assert.match(premiumCSS,/@keyframes cz-card-reveal/);
assert.match(premiumCSS,/animation-delay:calc\(var\(--cz-card-order,0\) \* 22ms\)/);
assert.match(premiumCSS,/transition-behavior:allow-discrete/);
assert.match(premiumCSS,/@media\(prefers-reduced-motion:reduce\)\{\s*\[data-cz-enter\],#searchPanel:not\(\[hidden\]\)\{animation:none\}/);

assert.match(shell,/popcat-cursor\.js\?v=14/);
assert.match(premiumCSS,/cursor:var\(--cz-popcat-open\),auto!important/);assert.doesNotMatch(premiumCSS,/#cz-popcat-cursor\{/);
await import('./test-popcat-cursor.mjs');

assert.doesNotMatch(premiumCSS,/#cz-cursor-trail/);
assert.match(shell,/data\/idol-avatars\.js\?v=2/);
assert.doesNotMatch(premiumCSS,/\.cz-cursor-meteor::(?:before|after)/);

await import('./test-cinematic-scroll.mjs');

// Self-hosted fonts and the reversible home story are shipped in the static viewer.
assert.match(premiumCSS,/font-family:"CZ Geist";src:url\("\.\/assets\/fonts\/Geist-Variable\.woff2"\)/);
assert.match(premiumCSS,/font-family:"CZ Geist Serif";src:url\("\.\/assets\/fonts\/GeistSerif-Regular\.woff2"\)/);
for (const name of ['Geist-Variable.woff2','GeistSerif-Regular.woff2']) {
  const bytes=await readFile(new URL('../public/assets/fonts/'+name,import.meta.url));
  assert.equal(bytes.subarray(0,4).toString(),'wOF2');
}
