import assert from "node:assert/strict";
import {makeHlsHandler} from "../worker/hls-drive.mjs";
import {issueViewerCookie,readViewerSession,guardMediaHotlink} from "../worker/media-hotlink-guard.mjs";
import {issueGrant,verifyGrant,HLS_GRANT_TTL} from "../worker/hls-session-tickets.mjs";
const host="https://2ten.dpdns.org";
const env={NATIVE_DRIVE_ENABLED:"1",MEDIA_HOTLINK_MODE:"enforce",HLS_SESSION_TICKETS:"enforce",ADMIN_TOKEN:"synthetic-test-secret",
  HLS_VIEWER_LIMITER:{limit:async({key})=>({success:key.startsWith("hls-viewer:")})},
  HLS_NETWORK_LIMITER:{limit:async({key})=>({success:key.startsWith("hls-network:")})},
  DB:{prepare:()=>({bind:()=>({first:async()=>({hls_url:"drive-hls://FixtureMasterID123"})})})}};
const cookie=async(old="")=>(await issueViewerCookie(new Request(host,{headers:{Cookie:old}}),env,new Response("test",{headers:{"content-type":"text/html"}}))).headers.get("set-cookie").split(";")[0];
const a=await cookie(),b=await cookie(),aRenew=await cookie(a);
const request=(path,c=a,opts={})=>new Request(new URL(path,host),{method:opts.method||"GET",headers:{Cookie:c,"CF-Connecting-IP":"192.0.2.1",...opts.headers}});
const A=await readViewerSession(request("/"),env),B=await readViewerSession(request("/",b),env);
assert.notEqual(A.nonce,B.nonce);assert.equal((await readViewerSession(request("/",aRenew),env)).nonce,A.nonce);
const now=Math.floor(Date.now()/1000);const ticket=await issueGrant(env,A,"demo",now);
assert.ok(await verifyGrant(env,A,"demo",ticket,now+3600));
assert.equal(await verifyGrant(env,A,"demo",ticket,now+HLS_GRANT_TTL),false);
assert.equal(await verifyGrant(env,B,"demo",ticket,now),false);
assert.equal(await verifyGrant(env,A,"demo:2",ticket,now),false);
let reads=0,streams=0;
const media="#EXTM3U\n#EXT-X-KEY:METHOD=AES-128,URI=\"gdrive://FixtureKeyID12345.key\"\n#EXTINF:6,\n#EXT-X-BYTERANGE:4@0\ngdrive://FixtureSegmentID123.ts\n#EXTINF:6,\n#EXT-X-BYTERANGE:4\ngdrive://FixtureSegmentID123.ts\n#EXT-X-ENDLIST\n";
const drive={
  readText:async(_e,id)=>{reads++;if(id==="FixtureMasterID123")return "#EXTM3U\n#EXT-X-STREAM-INF:BANDWIDTH=100000\ngdrive://FixtureNestedID123.m3u8\n";if(id==="FixtureNestedID123")return media;throw Error("unexpected");},
  stream:async(req,_e,id,opts)=>{streams++;assert.ok(["FixtureSegmentID123","FixtureKeyID12345"].includes(id));return new Response("mock",{status:req.headers.has("range")?206:200,headers:{"content-length":"4","content-type":opts.contentType}});}
};
const map=new Map();const previousCaches=globalThis.caches;
globalThis.caches={default:{match:async r=>map.get(r.url)?.clone(),put:async(r,v)=>{map.set(r.url,v.clone());}}};
const pending=[];const ctx={waitUntil:p=>pending.push(p)};const handle=makeHlsHandler(drive);
async function run(path,c=a,opts={},e=env){const req=request(path,c,opts);const guard=await guardMediaHotlink(req,e);return guard||handle(req,e,new URL(req.url),ctx);}
const playlist="/api/native-hls/demo/index.m3u8";
const first=await run(playlist);assert.equal(first.status,200);const text=await first.text();await Promise.all(pending.splice(0));assert.ok(!text.includes("Fixture"));assert.match(first.headers.get("cache-control"),/no-store/);
const child=text.split("\n").find(x=>x.startsWith("/api/"));assert.ok(child.includes("?ticket="));
const second=await run(playlist,b);assert.equal(second.status,200);const secondChild=(await second.text()).split("\n").find(x=>x.startsWith("/api/"));assert.notEqual(secondChild,child);assert.equal(reads,1);
assert.equal((await run(child,b)).status,403);assert.equal(reads,1);
assert.equal((await run(child,"")).status,302);
const nested=await run(child,a);assert.equal(nested.status,200);const nestedText=await nested.text();assert.ok(!nestedText.includes("Fixture"));
const paths=nestedText.split("\n").filter(x=>x.startsWith("/api/"));assert.equal(paths.length,2);assert.equal(paths[0],paths[1],"implicit range uses same URL");
const keyPath=/URI="([^"]+)"/.exec(nestedText)[1];
assert.equal((await run(keyPath)).status,200);
assert.equal((await run(paths[0],a,{headers:{Range:"bytes=0-3"}})).status,206);
await Promise.all(pending.splice(0));const count=streams;
assert.equal((await run(paths[0],b,{headers:{Range:"bytes=0-3"}})).status,403);assert.equal(streams,count);
assert.equal((await run(paths[0].replace("/demo/","/other/"))).status,403);
assert.equal((await run(paths[0].replace(".ts?",".mp4?"))).status,403);
const bad=paths[0].replace(/\/v2\/./,m=>m.slice(0,-1)+(m.endsWith("A")?"B":"A"));assert.equal((await run(bad)).status,403);
assert.equal((await run("/api/native-hls/demo/seg/FixtureSegmentID123.ts?sig=old")).status,403);
assert.equal((await run(paths[0],a,{headers:{Range:"bytes=0-3"}},{...env,HLS_VIEWER_LIMITER:{limit:async()=>({success:false})}})).status,429);
assert.equal(streams,count);
assert.equal((await run(paths[0],a,{}, {...env,HLS_NETWORK_LIMITER:undefined})).status,503);
assert.equal((await run(paths[0],a,{method:"HEAD"})).status,200);
assert.equal((await run(paths[0],aRenew)).status,200);
const badDrive={readText:async()=>"#EXTM3U\n#EXTINF:6,\nhttps://external.example/source.ts\n"};
const badHandle=makeHlsHandler(badDrive),badReq=request("/api/native-hls/other/index.m3u8");assert.equal((await badHandle(badReq,env,new URL(badReq.url),ctx)).status,502);
globalThis.caches=previousCaches;
console.log("PASS HLS v2: viewer renewal, 4h expiry, isolated sessions and titles, opaque nested playlists/keys, ranges, cache authorization, legacy links, rate limits, HEAD, unknown URI rejected.");
