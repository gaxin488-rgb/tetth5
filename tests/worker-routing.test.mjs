import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import app from '../worker/index.js';
const host='https://2ten.dpdns.org';
const call=(path,env={},origin=host)=>app.fetch(new Request(origin+path),env);
test('Drive paths are disabled by default and not routed on another domain', async()=>{
 const env={DRIVE_TEST_ENABLED:'1'};
 assert.equal((await call('/_drive-test')).status,404);
 assert.equal((await call('/_drive-test',env,'https://other.example')).status,404);
 assert.equal((await call('/_drive-test/video.mp4',env)).status,503);
 const preview=await call('/_drive-test',env);
 assert.equal(preview.status,303);
 assert.equal(preview.headers.get('set-cookie'),null);
});
test('existing R2 subtitles and normal web routes are unchanged', async()=>{
 const env={ASSETS:{fetch:()=>new Response('existing site')},VIDEO_BUCKET:{get:async key=>{
  assert.equal(key,'subtitles/yosuga-no-sora/episode-01.vi.vtt');
  return {writeHttpMetadata(){},httpEtag:'"fixture"',text:async()=> 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest'};
 }}};
 assert.equal(await (await call('/',env)).text(),'existing site');
 const vtt=await call('/media/subtitles/yosuga-no-sora/episode-01.vi.vtt',env);
 assert.equal(vtt.status,200); assert.match(vtt.headers.get('content-type'),/^text\/vtt/);
 assert.match(await vtt.text(),/^WEBVTT/);
});
test('existing player only selects Drive for explicit opt-in on episode 01', async()=>{
 const s=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const block=s.match(/const driveTest = [\s\S]*?const watchKey = [^\n]+;/)?.[0];
 assert.ok(block);
 const mode=(slug,episodeNumber,search,IS_FILE_PREVIEW=false)=>vm.runInNewContext(block+'; [source,watchKey]',{slug,episodeNumber,location:{search},IS_FILE_PREVIEW,URLSearchParams,sourceKey:'episodes/existing.mp4',sourceUrl:'old.mp4'});
 assert.equal(mode('yosuga-no-sora',1,'?cineDrive=1')[0],'/_drive-test/video.mp4');
 assert.equal(mode('yosuga-no-sora',1,'')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('yosuga-no-sora',2,'?cineDrive=1')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('other',1,'?cineDrive=1')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('yosuga-no-sora',1,'?cineDrive=1',true)[0],'old.mp4');
});
test('subtitle API skips old records after their R2 files are removed', async()=>{
 const rows=[
  {id:1,language_code:'vi',label:'Tiếng Việt',r2_key:'subtitles/demo/deleted.vtt',episode_id:2},
  {id:2,language_code:'en',label:'English',r2_key:'subtitles/demo/active.vtt',episode_id:2}
 ];
 const env={
  DB:{prepare:()=>({bind:()=>({all:async()=>({results:rows})})})},
  VIDEO_BUCKET:{head:async key=>key.endsWith('/active.vtt')?{}:null}
 };
 const r=await call('/api/movies/demo/subtitles?episode=2',env);
 assert.equal(r.status,200);
 assert.deepEqual((await r.json()).subtitles.map(x=>x.id),[2]);
});
test('watch enables at most one external subtitle and starts disabled', async()=>{
 const src=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 assert.doesNotMatch(src,/subtitleOverlay|function parseVtt/);
 const fn=src.slice(src.indexOf('  async function attachSubtitles('),src.indexOf('  async function watch('));
 const status={}, nodes=[];
 const select={value:'off',disabled:true,appendChild(){},addEventListener(_,fn){this.change=fn}};
 const video={isConnected:true,closest:()=>({querySelector:id=>id==='#subtitleSelect'?select:status}),appendChild:n=>nodes.push(n)};
 const document={createElement:()=>({track:{mode:'disabled'},addEventListener(){},remove(){nodes.splice(nodes.indexOf(this),1)}})};
 const tracks=['vi','en'].map(language_code=>({url:'/media/subtitles/demo/'+language_code+'.vtt',language_code}));
 const sandbox={IS_FILE_PREVIEW:false,subtitleCache:new Map([['demo:1',tracks]]),video,document,console,Set};
 await vm.runInNewContext(fn+"; attachSubtitles(video,'demo',1)",sandbox);
 assert.equal(nodes.length,0);assert.equal(select.disabled,false);
 select.value='0';select.change();assert.equal(nodes.length,1);assert.equal(nodes[0].track.mode,'showing');
 select.value='1';select.change();assert.equal(nodes.length,1);assert.equal(nodes[0].srclang,'en');
 select.value='off';select.change();assert.equal(nodes.length,0);
});
test('public /admin paths return 404 and optional ADMIN_PATH serves admin panel', async()=>{
 const env={
  ADMIN_PATH:'cz-panel-test99',
  ASSETS:{fetch:async req=>{
   const p=new URL(req.url).pathname;
   if(p==='/admin.html') return new Response('<script src="./admin.js" defer></script>',{headers:{'content-type':'text/html'}});
   if(p==='/admin.js') return new Response('console.log("admin");',{headers:{'content-type':'application/javascript'}});
   return new Response('ok');
  }}
 };
 for (const blocked of ['/admin','/admin/','/admin.html','/admin.js','/ADMIN']) {
  assert.equal((await call(blocked,env)).status,404);
 }
 const page=await call('/cz-panel-test99',env);
 assert.equal(page.status,200);
 assert.match(await page.text(),/src="\/cz-panel-test99\.js"/);
 const js=await call('/cz-panel-test99.js',env);
 assert.equal(js.status,200);
 assert.match(await js.text(),/admin/);
});
