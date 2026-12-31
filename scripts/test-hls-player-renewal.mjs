import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
const instances=[];
class Hls {
  static Events={MANIFEST_PARSED:"manifest",ERROR:"error"};static ErrorTypes={MEDIA_ERROR:"media"};
  static isSupported(){return true;}
  constructor(){this.handlers={};instances.push(this);}
  on(e,fn){this.handlers[e]=fn;} loadSource(s){this.source=s;} attachMedia(v){this.video=v;}
  destroy(){this.destroyed=true;}
}
const window={Hls};let refreshes=0;
const context={window,location:{origin:"https://2ten.dpdns.org",href:"https://2ten.dpdns.org/"},navigator:{userAgent:"Chrome"},URL,Event,WeakMap,WeakSet,Date,fetch:async()=>{refreshes++;return new Response("page");}};
vm.runInNewContext(await readFile(new URL("../public/native-player.js",import.meta.url),"utf8"),context);
class Video extends EventTarget{
  dataset={};isConnected=true;paused=false;currentTime=1355;duration=2000;
  canPlayType(){return "";}removeAttribute(){}play(){this.paused=false;return Promise.resolve();}
}
const v=new Video();const url="/api/native-hls/demo/index.m3u8";
await window.CineZeroNative.setSource(v,url);
assert.equal(instances.length,1);
instances[0].handlers.error(null,{fatal:true,response:{code:403}});
await new Promise(r=>setTimeout(r,10));
assert.equal(refreshes,1);assert.equal(instances.length,2);assert.equal(instances[0].destroyed,true);
v.currentTime=0;v.dispatchEvent(new Event("loadedmetadata"));assert.equal(v.currentTime,1355);
let errors=0;v.addEventListener("error",()=>errors++);
instances[1].handlers.error(null,{fatal:true,response:{code:403}});
assert.equal(errors,1);assert.equal(refreshes,1,"retry is bounded");
const external=new Video();
await window.CineZeroNative.setSource(external,"https://elsewhere.example/video.m3u8");
instances[2].handlers.error(null,{fatal:true,response:{code:403}});
assert.equal(refreshes,1);
console.log("PASS HLS player: bounded refresh on 403, resume saved playback position, external HLS unchanged.");
