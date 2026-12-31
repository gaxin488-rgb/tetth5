import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
const window={};let tickets=0,refreshes=0,expireNext=false;
const context={window,location:{origin:"https://2ten.dpdns.org",href:"https://2ten.dpdns.org/"},navigator:{userAgent:"Chrome"},URL,Event,WeakMap,WeakSet,Date,
 fetch:async(url,opts)=>{
  if(url==="/"){refreshes++;return new Response("page");}
  tickets++;assert.equal(opts.method,"POST");assert.equal(opts.credentials,"same-origin");
  if(expireNext){expireNext=false;return new Response("",{status:401});}
  const path=new URL(url,"https://2ten.dpdns.org").searchParams.get("path");
  return Response.json({url:path+"?mt=fixture"+tickets});
 }};
vm.runInNewContext(await readFile(new URL("../public/native-player.js",import.meta.url),"utf8"),context);
class Video extends EventTarget{
 dataset={};isConnected=true;paused=false;currentTime=1355;duration=2000;loads=0;
 canPlayType(){return "";}removeAttribute(){}querySelector(){return null;}load(){this.loads++}play(){this.paused=false;return Promise.resolve()}
}
const v=new Video(),src="/api/native-drive/demo.mp4";
await window.CineZeroNative.setSource(v,src);
assert.equal(tickets,1);assert.equal(v.src,src+"?mt=fixture1");assert.equal(v.dataset.mediaSrc,src);assert.equal(v.loads,1);
v.dispatchEvent(new Event("error"));await new Promise(r=>setTimeout(r,10));
assert.equal(refreshes,1);assert.equal(tickets,2);assert.equal(v.src,src+"?mt=fixture2");
v.currentTime=0;v.dispatchEvent(new Event("loadedmetadata"));assert.equal(v.currentTime,1355);
v.dispatchEvent(new Event("error"));await new Promise(r=>setTimeout(r,10));assert.equal(tickets,2,"bounded retry");
expireNext=true;const b=new Video();
await window.CineZeroNative.setSource(b,"/media/video/demo.mp4");assert.equal(tickets,4);assert.equal(refreshes,2);assert.equal(b.src,"/media/video/demo.mp4?mt=fixture4");
const external=new Video();await window.CineZeroNative.setSource(external,"https://external.example/demo.mp4");
assert.equal(external.src,"https://external.example/demo.mp4");assert.equal(tickets,4);
console.log("PASS native MP4 player: ticket before source, refresh expired cookie, resume position, bounded retry, unrelated external sources unchanged.");
