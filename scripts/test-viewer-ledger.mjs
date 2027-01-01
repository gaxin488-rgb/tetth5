import assert from 'node:assert/strict';
import {initialLedger,reserve,mediaDescriptor,accountMedia,pacedResponse,ViewerLedger} from '../worker/viewer-ledger.mjs';
import {issueViewerCookie,readViewerSession} from '../worker/media-hotlink-guard.mjs';
import {issueGrant,verifyGrant,fileSealingKey,sealFile,openFileInfo,openFile} from '../worker/hls-session-tickets.mjs';
const a='a'.repeat(32),b='b'.repeat(32),c='c'.repeat(32);
const total=21687427, duration=600, chunk=2097152, now=1700000000000;
const event=(start,end,title=a,asset=title)=>({title,asset,bytes:end-start,total,start,end,durationSeconds:duration});
let s=initialLedger(),flags=[];
for(let i=0,j=0;i<total;i+=chunk,j++)flags.push(reserve(s,event(i,Math.min(i+chunk,total)),now+Math.round(j*5330)));
assert.equal(flags.at(-1).hour.bytes,total);
assert.equal(flags.at(-1).fastComplete,1);
for(let i=0,j=0;i<total;i+=chunk,j++)flags.push(reserve(s,event(i,Math.min(i+chunk,total),b),now+60000+j*5330));
assert.equal(flags.at(-1).hour.titles,2);
assert.equal(flags.at(-1).fastComplete,2);
assert.equal(flags.at(-1).hour.bytes,total*2);
s=initialLedger();
for(let i=0;i<11;i++)reserve(s,event(0,chunk),now+i*1000);
assert.equal(Object.values(s.titles)[0].ranges.length,1);
assert.equal(Object.values(s.titles)[0].fast,false);
assert.equal(reserve(s,event(total-chunk,total),now+20000).fastComplete,0,'seek is not full coverage');
assert.equal(reserve(s,event(0,chunk,b),now+3600000+300000).hour.titles,1);
assert.equal(reserve(s,event(0,chunk,b),now+86400000+300000).day.titles,1);
s=initialLedger();
let first=reserve(s,event(0,chunk),now,'enforce');
let second=reserve(s,event(chunk,2*chunk),now,'enforce');
assert.equal(first.waitMs,0);assert(second.waitMs>40000);
let third=reserve(s,event(2*chunk,3*chunk,b),now,'enforce');
assert(third.waitMs>second.waitMs||!third.allow,'switching titles cannot reset shared pace');
assert.equal(reserve(initialLedger(),event(0,chunk),now,'enforce').waitMs,0,'different viewer independent');
const unknown={...event(0,chunk),durationSeconds:null};
assert.equal(reserve(initialLedger(),unknown,now,'enforce').known,false);
assert.equal(mediaDescriptor('/media/caption.vtt',new Headers({'content-length':'100'}),200),null);
assert.equal(mediaDescriptor('/api/native-hls/demo/seg/v2/ref.key',new Headers({'content-length':'100'}),200),null);
assert.equal(mediaDescriptor('/api/native-drive/demo.mp4',new Headers({'content-length':'10','content-range':'bytes 0-9/20'}),206).bytes,10);
assert.equal(mediaDescriptor('/api/native-drive/demo.mp4',new Headers({'content-length':'11','content-range':'bytes 0-9/20'}),206),null);
// Mock serialized persistent storage and signed cookie, separate from network.
class Storage{
 map=new Map(); tail=Promise.resolve(); alarmTime=null;
 async get(k){return structuredClone(this.map.get(k));}async put(k,v){this.map.set(k,structuredClone(v));}async delete(k){this.map.delete(k);}
 async getAlarm(){return this.alarmTime;}async setAlarm(v){this.alarmTime=v;}
 transaction(fn){const p=this.tail.then(()=>fn(this));this.tail=p.catch(()=>{});return p;}
}
const env={VIEWER_LEDGER_MODE:'observe',MEDIA_HOTLINK_MODE:'enforce',MEDIA_VIEWER_SECRET:'local-fixture-secret'};
const objects=new Map();env.VIEWER_LEDGER={idFromName:n=>n,get:n=>{if(!objects.has(n))objects.set(n,new ViewerLedger({storage:new Storage()},env));return {fetch:(u,o)=>objects.get(n).fetch(new Request(u,o))};}};
async function viewer(cookie=''){
 const req=new Request('https://example.test/',{headers:{cookie}});
 const r=await issueViewerCookie(req,env,new Response('fixture',{headers:{'content-type':'text/html'}}));return r.headers.get('set-cookie').split(';')[0];
}
const cookie=await viewer(),renewed=await viewer(cookie),other=await viewer();
assert.equal((await readViewerSession(new Request('https://example.test/',{headers:{cookie}}),env)).nonce,(await readViewerSession(new Request('https://example.test/',{headers:{cookie:renewed}}),env)).nonce);
const body=new Uint8Array(1000);
const req=(cookie,path)=>new Request('https://example.test'+path,{headers:{cookie}});
const response=()=>new Response(body,{status:206,headers:{'content-length':'1000','content-range':'bytes 0-999/10000'}});
const meta={total:10000,durationSeconds:600};
await Promise.all([accountMedia(req(cookie,'/api/native-drive/demo.mp4'),env,response(),meta),accountMedia(req(renewed,'/api/native-drive/other.mp4'),env,response(),meta)]);
await accountMedia(req(other,'/api/native-drive/demo.mp4'),env,response(),meta);
assert.equal(objects.size,2);
assert.equal((await [...objects.values()][0].ctx.storage.get('ledger')).buckets[0].bytes,2000);
await accountMedia(req(cookie,'/api/native-drive/demo.mp4'),env,new Response(null,{status:403}),meta);
assert.equal((await [...objects.values()][0].ctx.storage.get('ledger')).buckets[0].bytes,2000);
const v=await readViewerSession(req(cookie,'/'),env);
const date=Math.floor(Date.now()/1000);
const old=await issueGrant(env,v,'demo',date);
const short={...env,MEDIA_SHORT_TICKETS:'enforce'};
const token=await issueGrant(short,v,'demo',date);
assert.equal(Number(token.split('.')[0])-date,900);
assert(await verifyGrant(short,v,'demo',old,date),'existing 4-hour grants still work');
assert(!(await verifyGrant(short,v,'demo',token,date+900)));
const key=await fileSealingKey(env);
const sealed=await sealFile(key,'demo','abcdefghijk','ts',6000);
assert.deepEqual(await openFileInfo(key,'demo',sealed,'ts'),{id:'abcdefghijk',durationMs:6000});
assert.equal(await openFile(key,'other',sealed,'ts'),null);
assert.equal(await openFile(key,'demo',await sealFile(key,'demo','abcdefghijk','ts'),'ts'),'abcdefghijk');
let t=0;const waits=[];
const paced=pacedResponse(new Response(new Uint8Array(262144)),262144,{units:4,creditSeconds:1},{now:()=>t,sleep:async ms=>{waits.push(ms);t+=ms}});
assert.equal((await paced.arrayBuffer()).byteLength,262144);
assert.equal(t,2400);assert(waits.length>=2);
console.log('PASS viewer ledger: concurrent persistent session, 1h/24h, cross-title pacing, overlap/seek, unknown metadata, short/legacy grants, HLS sealed duration, paced stream.');
