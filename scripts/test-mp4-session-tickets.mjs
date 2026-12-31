import assert from "node:assert/strict";
import app from "../worker/index.js";
import {issueViewerCookie} from "../worker/media-hotlink-guard.mjs";
import {createMp4Ticket,guardMp4Ticket} from "../worker/mp4-session-tickets.mjs";
const host="https://2ten.dpdns.org",rick="https://youtu.be/dQw4w9WgXcQ?si=2AZXY-EKetPwDaS9";
const now=Math.floor(Date.now()/1000);
let reads=0,limits=[];
const env={MEDIA_HOTLINK_MODE:"enforce",MP4_SESSION_TICKETS:"enforce",VIDEO_BULK_GUARD_MODE:"enforce",ADMIN_TOKEN:"fixture-secret",
 VIDEO_BULK_LIMITER:{limit:async({key})=>{limits.push(key);return {success:true}}},
 ASSETS:{fetch:async()=>new Response("fixture",{headers:{"content-type":"text/html"}})},
 VIDEO_BUCKET:{get:async(key,opts)=>{reads++;assert.equal(key,"video/mock.mp4");assert.equal(opts.range.get("Range"),"bytes=0-2097151");return {writeHttpMetadata(h){h.set("content-type","video/mp4")},httpEtag:"fixture",range:{offset:0,length:4},size:4,body:"mock"}}}
};
const newCookie=async(old="")=>(await issueViewerCookie(new Request(host,{headers:{Cookie:old}}),env,new Response("test",{headers:{"content-type":"text/html"}}),now)).headers.get("set-cookie").split(";")[0];
const a=await newCookie(),b=await newCookie(),renew=await newCookie(a);
const req=(path,c=a,method="GET",h={})=>new Request(host+path,{method,headers:{Cookie:c,"CF-Connecting-IP":"192.0.2.1","Sec-Fetch-Site":"same-origin",...h}});
const ticketReq=(path,c=a,method="POST",origin=host)=>req("/api/mp4-ticket?path="+encodeURIComponent(path),c,method,{Origin:origin});
const paths=["/api/native-drive/demo.mp4","/api/native-series/demo/2.mp4","/_drive-test/video.mp4","/media/video/mock.mp4","/media/video/demo%20movie.m4v"];
for(const path of paths){
 const request=ticketReq(path);
 const res=await createMp4Ticket(request,env,undefined,now);
 assert.equal(res.status,200);assert.match(res.headers.get("cache-control"),/no-store/);
 const {url,expiresAt}=await res.json();assert.equal(expiresAt,now+14400);assert.match(url,/\?mt=\d{10}\.[A-Za-z0-9_-]{43}$/);
 assert.equal(await guardMp4Ticket(req(url),env,undefined,now+1),null);
 assert.equal(await guardMp4Ticket(req(url,renew,"HEAD"),env,undefined,now+1),null);
 assert.equal((await guardMp4Ticket(req(url,b),env,undefined,now+1)).status,403);
 assert.equal((await guardMp4Ticket(req(path),env,undefined,now+1)).status,403);
 assert.equal((await guardMp4Ticket(req(url.replace(path,"/api/native-drive/other.mp4")),env,undefined,now+1)).status,403);
 assert.equal((await guardMp4Ticket(req(url),env,undefined,expiresAt)).status,403);
}
for(const path of ["/api/native-hls/demo/index.m3u8","/media/sub.vtt","https://external.example/video.mp4","//external.example/video.mp4","/media/../foo.mp4","/media/foo.mp4?other=1","/api/admin/movies","/media/foo%00.mp4"]){
 assert.equal((await app.fetch(ticketReq(path),env)).status,400,path);
}
assert.equal((await app.fetch(ticketReq(paths[0],"", "POST"),env)).status,401);
assert.equal((await app.fetch(ticketReq(paths[0],a,"POST","https://external.example"),env)).status,403);
assert.equal((await app.fetch(ticketReq(paths[0],a,"GET"),env)).status,405);
const denyIssue={...env,VIDEO_BULK_LIMITER:{limit:async()=>({success:false})}};
assert.equal((await app.fetch(ticketReq(paths[0]),denyIssue)).status,429);
const r2path=paths[3],r2=(await (await app.fetch(ticketReq(r2path),env)).json()).url;
limits=[];
assert.equal((await app.fetch(req(r2path,a,"GET",{Range:"bytes=0-"}),env)).status,403);
assert.equal((await app.fetch(req(r2,b,"GET",{Range:"bytes=0-"}),env)).status,403);
assert.equal((await app.fetch(req(r2,a,"POST"),env)).status,405);
assert.equal((await app.fetch(req(r2,b,"PUT"),env)).status,405);
assert.equal(reads,0);assert.equal(limits.length,0,"ticket check before rate and R2 read");
const bare=await app.fetch(req(r2,"","GET",{Range:"bytes=0-"}),env);
assert.equal(bare.status,302);assert.equal(bare.headers.get("location"),rick);
const play=await app.fetch(req(r2,a,"GET",{Range:"bytes=0-"}),env);
assert.equal(play.status,206);assert.equal(await play.text(),"mock");assert.match(play.headers.get("cache-control"),/no-store/);
assert.equal(reads,1);assert.equal(limits.length,1);
assert.equal((await app.fetch(req(r2,a,"GET"),env)).status,400);
const off={...env,MP4_SESSION_TICKETS:"off"};
assert.equal((await (await app.fetch(ticketReq(r2path),off)).json()).url,r2path);
assert.equal(await guardMp4Ticket(req(r2path),off),null);
assert.equal(await guardMp4Ticket(req("/api/native-hls/demo/index.m3u8"),env),null);
assert.equal(await guardMp4Ticket(req("/media/sub.vtt"),env),null);
console.log("PASS MP4 tickets: five source types, expiry, cross-session/path isolation, origin and issuance guard, no read before authorization, native range, rollback, HLS and subtitles unchanged.");
