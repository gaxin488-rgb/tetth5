import assert from "node:assert/strict";
import app from "../worker/index.js";
import {guardMediaHotlink,issueViewerCookie,isProtectedMediaPath} from "../worker/media-hotlink-guard.mjs";
const host="https://2ten.dpdns.org", redirect="https://youtu.be/dQw4w9WgXcQ?si=2AZXY-EKetPwDaS9";
const req=(path,headers={},method="GET",base=host)=>new Request(base+path,{headers,method});
const env={MEDIA_HOTLINK_MODE:"enforce",ADMIN_TOKEN:"test-fixture-secret"};
const protectedPaths=["/api/native-hls/demo/index.m3u8","/api/native-hls/demo/2/seg/abc123456789.ts?sig=bad","/api/native-hls/demo/seg/abc123456789.key?sig=bad","/api/native-drive/demo.mp4","/api/native-series/demo/1.mp4","/_drive-test/video.mp4","/media/video/demo%2Emp4","/media/video/demo.m4s"];
const nonmedia=["/","/api/movies","/api/movies/demo/subtitles","/media/subtitles/demo.vtt","/media/posters/demo.webp","/api/admin/movies","/health"];
for(const path of protectedPaths){
  assert.ok(isProtectedMediaPath(new URL(host+path).pathname));
  for(const headers of [{},{Referer:"https://other.example/"},{"Sec-Fetch-Site":"cross-site"},{"Sec-Fetch-Site":"same-origin","Sec-Fetch-Mode":"navigate","Sec-Fetch-Dest":"document"},{Referer:host+".evil.example"},{"Sec-Fetch-Site":"same-origin",Origin:"https://other.example"}]){
    const r=await app.fetch(req(path,headers),env);assert.equal(r.status,302,path);assert.equal(r.headers.get("Location"),redirect);assert.match(r.headers.get("Cache-Control"),/no-store/);assert.equal(await r.text(),"");
  }
  const r=await app.fetch(req(path,{},"HEAD"),env);assert.equal(r.status,302);assert.equal(r.headers.get("location"),redirect);
  for(const headers of [{"Sec-Fetch-Site":"same-origin","Sec-Fetch-Dest":"video"},{"Sec-Fetch-Site":"same-origin","Sec-Fetch-Dest":"empty"},{Referer:host+"/"},{Origin:host}])assert.equal((await guardMediaHotlink(req(path,headers),env)).status,302);
  assert.equal(await guardMediaHotlink(req(path),{MEDIA_HOTLINK_MODE:"off"}),null);
}
for(const path of nonmedia){assert.ok(!isProtectedMediaPath(path));assert.equal(await guardMediaHotlink(req(path),env),null);}
const now=1798666000;
const html=()=>new Response("<html>viewer</html>",{headers:{"Content-Type":"text/html"}});
const issued=await issueViewerCookie(req("/"),env,html(),now);
assert.match(issued.headers.get("set-cookie"),/; Secure; HttpOnly; SameSite=Strict/);
const cookie=issued.headers.get("set-cookie").split(";")[0];
const p="/api/native-hls/demo/index.m3u8";
assert.equal(await guardMediaHotlink(req(p,{Cookie:cookie}),env,undefined,now+1),null);
for(const path of protectedPaths)for(const headers of [{"Sec-Fetch-Site":"same-origin","Sec-Fetch-Dest":"video"},{"Sec-Fetch-Site":"same-origin","Sec-Fetch-Dest":"empty"},{Referer:host+"/"},{Origin:host}])assert.equal(await guardMediaHotlink(req(path,{...headers,Cookie:cookie}),env,undefined,now+1),null);
assert.equal((await guardMediaHotlink(req(p,{Cookie:cookie}),env,undefined,now+86400)).status,302);
assert.equal((await guardMediaHotlink(req(p,{Cookie:cookie+"a"}),env,undefined,now+1)).status,302);
assert.equal((await guardMediaHotlink(req(p,{Cookie:cookie,"Sec-Fetch-Mode":"navigate"}),env,undefined,now+1)).status,302);
assert.equal((await guardMediaHotlink(req(p,{Cookie:cookie},"GET","https://tetth5.gaxin488.workers.dev"),env,undefined,now+1)).status,302);
const alias=await app.fetch(req(p,{"Sec-Fetch-Mode":"navigate"},"GET","https://tetth5.gaxin488.workers.dev"),env);
assert.equal(alias.headers.get("Location"),redirect);
let reads=0;const r2={...env,VIDEO_BULK_GUARD_MODE:"enforce",VIDEO_BULK_LIMITER:{limit:async()=>({success:true})},
  ASSETS:{fetch:html},VIDEO_BUCKET:{get:async(key,options)=>{reads++;assert.equal(key,"video/mock.mp4");assert.equal(options.range.get("Range"),"bytes=0-2097151");return {writeHttpMetadata(h){h.set("content-type","video/mp4");h.set("cache-control","public, max-age=86400")},httpEtag:"fixture",range:{offset:0,length:4},size:4,body:"mock"};}}};
const livePage=await app.fetch(req("/"),r2);const viewCookie=livePage.headers.get("set-cookie").split(";")[0];
assert.equal((await app.fetch(req("/media/video/mock.mp4",{Range:"bytes=0-"}),r2)).status,302);assert.equal(reads,0);
const play=await app.fetch(req("/media/video/mock.mp4",{Range:"bytes=0-","CF-Connecting-IP":"192.0.2.1",Cookie:viewCookie,"Sec-Fetch-Site":"same-origin","Sec-Fetch-Dest":"video"}),r2);
assert.equal(play.status,206);assert.equal(await play.text(),"mock");assert.match(play.headers.get("cache-control"),/no-store/);assert.equal(reads,1);
const health=await app.fetch(req("/health"),env);assert.equal(health.status,200);
// Public metadata exposes controlled paths; no original Drive refs are returned.
const rows=[{slug:"movie",type:"movie",video_url:"https://drive.google.com/file/d/testFixtureID123/preview",telegram_url:"https://example.test/source"},
 {slug:"hls",type:"movie",hls_url:"drive-hls-folder://testFixtureID456"}];
const catalog={...env,DB:{prepare:sql=>({bind:()=>({all:async()=>({results:sql.startsWith("SELECT id, season_number")?[]:rows}),first:async()=>rows[0]})})}};
const cat=await (await app.fetch(req("/api/movies"),catalog)).json();
assert.equal(cat.movies[0].video_url,"/api/native-drive/movie.mp4");
assert.equal(cat.movies[0].telegram_url,null);
assert.equal(cat.movies[1].hls_url,"/api/native-hls/hls/index.m3u8");
const detail=await (await app.fetch(req("/api/movies/movie"),catalog)).json();
assert.equal(detail.video_url,"/api/native-drive/movie.mp4");
assert.match(rows[0].video_url,/drive.google.com/);
const originalMode=await (await app.fetch(req("/api/movies"),{...catalog,MEDIA_HOTLINK_MODE:"off"})).json();
assert.equal(originalMode.movies[0].video_url,rows[0].video_url);
console.log("PASS hotlink protection: 8 media paths, blocked direct/cross-origin, viewer session, native HEAD/range, unchanged non-media; no external requests");
