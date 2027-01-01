// Stateful viewer budget. Only called after existing media authorization.
// No raw IP, cookie, ticket, URL or source ID is stored or logged.
import {readViewerSession} from './media-hotlink-guard.mjs';
import {isVideoDeliveryPath} from './video-bulk-guard.mjs';
const MiB=2**20, GiB=2**30, MINUTE=60000, DAY=86400000;
const MAX_TITLES=128, MAX_RANGES=128, MAX_BUCKETS=289;
const clamp=(n,l,h)=>Math.max(l,Math.min(h,n));
const safeInt=n=>Number.isSafeInteger(n)&&n>=0;
const encoder=new TextEncoder();
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
async function pseudonym(env,label,value){
  const secret=env.MEDIA_VIEWER_SECRET||env.ADMIN_TOKEN||env.HLS_DRIVE_SERVICE_PK;
  if(!secret)throw Error('ledger_key');
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(JSON.stringify(['cz-ledger-v1',label,value]))))).slice(0,32);
}
export const ledgerMode=env=>['observe','enforce'].includes(env.VIEWER_LEDGER_MODE)?env.VIEWER_LEDGER_MODE:'off';
function mergeRange(ranges,start,end){
  const merged=[];
  for(const r of [...ranges,[start,end]].sort((a,b)=>a[0]-b[0])){
    const last=merged.at(-1);
    if(last&&r[0]<=last[1])last[1]=Math.max(last[1],r[1]);else merged.push(r.slice());
  }
  // Dropping small disconnected intervals undercounts coverage, never invents it.
  if(merged.length>MAX_RANGES) return merged.sort((a,b)=>(b[1]-b[0])-(a[1]-a[0])).slice(0,MAX_RANGES).sort((a,b)=>a[0]-b[0]);
  return merged;
}
export function initialLedger(){return {buckets:[],titles:{},pace:null};}
// Deterministic state transition. "bytes" are authorized response payload bytes,
// not proof that a remote client actually received them. Canceled transfers
// may overcount; never treat this alone as evidence of scraping.
export function reserve(state,event,now,mode='observe'){
  const {title,asset,bytes,total,start,end,durationSeconds,kind}=event;
  if(!/^[a-f0-9]{32}$/.test(title)||!/^[a-f0-9]{32}$/.test(asset)||!safeInt(bytes)||bytes===0||bytes>2**40)throw Error('invalid_reservation');
  const bucketTime=Math.floor(now/(5*MINUTE))*5*MINUTE;
  state.buckets=state.buckets.filter(b=>b.t+5*MINUTE>now-DAY).slice(-MAX_BUCKETS);
  for(const [k,v] of Object.entries(state.titles))if(v.last<now-DAY)delete state.titles[k];
  // Counts use 5-minute buckets; conservative overlap at the window boundary.
  const stats=hours=>{
    const ids=new Set();let byteCount=0;
    for(const b of state.buckets)if(b.t+5*MINUTE>now-hours*3600000){
      byteCount+=b.bytes;for(const t of b.titles)ids.add(t);
    }
    ids.add(title);return {bytes:byteCount+bytes,titles:ids.size};
  };
  const hour=stats(1),day=stats(24);
  const known=safeInt(total)&&total>0&&safeInt(start)&&safeInt(end)&&end>start&&end<=total&&end-start===bytes&&Number.isFinite(durationSeconds)&&durationSeconds>=1&&durationSeconds<=86400;
  // HLS can supply a trusted segment duration instead of a whole-file rate.
  const units=known?bytes/total*durationSeconds:null;
  // One playback-time bucket across titles/tickets/tabs. Initial 60 seconds
  // of data, 1.25x replenishment; reservations are serialized. A request
  // arriving early receives a not-before interval; don't build an unbounded queue.
  let pace=(state.pace?.mode===mode?state.pace:null)??{credit:60,last:now};
  const elapsed=Math.max(0,(now-pace.last)/1000);
  const credit=Math.min(60,pace.credit+1.25*elapsed);
  const wait=units===null?0:Math.max(0,(units-credit)/1.25);
  const priorDebtMs=Math.ceil(Math.max(0,-credit)/1.25*1000);
  const overBudget=hour.bytes>20*GiB||day.bytes>100*GiB||hour.titles>20||day.titles>100;
  // Only known-duration byte ranges are eligible for enforcement. Observation
  // reports potential rate/quota issues but never changes playback.
  if(mode==='enforce'&&known&&(wait>90||overBudget)){
    return {allow:false,waitMs:Math.ceil(Math.min(60,Math.max(wait,5))*1000),hour,day,known,overBudget,fastComplete:0};
  }
  if(units!==null)state.pace={credit:Math.max(-112.5,credit-units),last:now,mode};
  let bucket=state.buckets.at(-1);
  const newBucket=!bucket||bucket.t!==bucketTime;
  if(!bucket||bucket.t!==bucketTime){bucket={t:bucketTime,bytes:0,titles:[]};state.buckets.push(bucket);}
  bucket.bytes+=bytes;
  if(!bucket.titles.includes(title)&&bucket.titles.length<MAX_TITLES)bucket.titles.push(title);
  let v=state.titles[asset];
  if(!v||(known&&(v.total!==total||v.duration!==durationSeconds)))v={title,total,duration:durationSeconds,first:now,last:now,ranges:[],fast:false};
  v.last=now;
  if(known){
    v.ranges=mergeRange(v.ranges,start,end);
    const covered=v.ranges.reduce((n,r)=>n+r[1]-r[0],0);
    if(covered>=total*.9&&(now-v.first)/1000<durationSeconds*.5&&durationSeconds>=120&&kind!=='hls')v.fast=true;
  }
  if(!state.titles[asset]&&Object.keys(state.titles).length>=MAX_TITLES){
    const oldest=Object.entries(state.titles).sort((a,b)=>a[1].last-b[1].last)[0]?.[0];
    if(oldest)delete state.titles[oldest];
  }
  state.titles[asset]=v;
  const fastComplete=new Set(Object.values(state.titles).filter(t=>t.fast&&t.last>now-3600000).map(t=>t.title)).size;
  return {allow:true,waitMs:Math.ceil(Math.min(86400,wait)*1000),priorDebtMs,creditSeconds:credit,units,newBucket,hour,day,known,overBudget,fastComplete};
}
// Plain class fetch API is supported by Workers DO; use transactional SQLite
// storage so edge PoPs and parallel ranges share the same persistent state.
export class ViewerLedger {
  constructor(ctx,env){this.ctx=ctx;this.env=env;}
  async fetch(request){
    if(request.method!=='POST')return new Response(null,{status:405});
    const event=await request.json();
    const now=Date.now();
    const result=await this.ctx.storage.transaction(async tx=>{
      const state=await tx.get('ledger')??initialLedger();
      const decision=reserve(state,event,now,ledgerMode(this.env));
      if(decision.allow)await tx.put('ledger',state);
      return decision;
    });
    // A single cleanup alarm per active viewer. No long-lived identifiers.
    if(await this.ctx.storage.getAlarm()===null)await this.ctx.storage.setAlarm(now+DAY+5*MINUTE);
    return Response.json(result);
  }
  async alarm(){
    const now=Date.now();
    await this.ctx.storage.transaction(async tx=>{
      const state=await tx.get('ledger');
      const latest=Math.max(0,...(state?.buckets??[]).map(b=>b.t+5*MINUTE));
      if(latest+DAY<=now)await tx.delete('ledger');
      else await tx.setAlarm(latest+DAY);
    });
  }
}
export function mediaDescriptor(path,headers,status){
  const hls=/^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/seg\/(?:v2\/)?[^/]+\.(?:ts|m4s|mp4|aac|m4a)$/i.exec(path);
  const mp4=/^\/api\/native-(?:drive|series)\/([a-z0-9-]+)(?:\/(\d+))?\.mp4$/i.exec(path);
  if(!hls&&!isVideoDeliveryPath(path))return null;
  if(![200,206].includes(status))return null;
  const bytes=Number(headers.get('content-length'));
  if(!safeInt(bytes)||bytes<=0)return null;
  const range=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('content-range')||'');
  const total=range?Number(range[3]):status===200?bytes:null;
  const start=range?Number(range[1]):status===200?0:null;
  const end=range?Number(range[2])+1:status===200?bytes:null;
  if(range&&(!safeInt(total)||!safeInt(start)||!safeInt(end)||end-start!==bytes||end>total))return null;
  const match=hls||mp4;
  return {kind:hls?'hls':'mp4',title:match?match[1].toLowerCase()+(match[2]?':'+Number(match[2]):''):path,bytes,total,start,end};
}
// Release response chunks on the serialized budget timeline. Initial available
// credit is sent immediately; subsequent chunks follow the media rate.
// Cancellation stops the reader and clears any pending timer.
export function pacedResponse(response,bytes,decision,{now=Date.now,sleep}={}){
  const reader=response.body.getReader(),started=now();
  let sent=0,pending=null,offset=0,closed=false,timer=null,release=null;
  const wait=sleep??(ms=>new Promise(resolve=>{release=resolve;timer=setTimeout(()=>{timer=null;release=null;resolve();},ms);}));
  const stream=new ReadableStream({
    async pull(controller){
      try{
        if(closed)return;
        if(!pending||offset>=pending.length){
          const part=await reader.read();
          if(part.done){closed=true;controller.close();return;}
          pending=part.value;offset=0;
        }
        // Limit each delayed chunk to roughly 250 ms worth of media.
        // Small/low-bitrate fixtures must not wait for an entire 64 KiB block.
        const quantum=Math.max(1,Math.floor(bytes/decision.units*0.25));
        const n=Math.min(65536,quantum,pending.length-offset);
        const due=Math.max(0,((sent+n)/bytes*decision.units-decision.creditSeconds)/1.25*1000);
        const delay=Math.max(0,Math.ceil(started+due-now()));
        if(delay>0)await wait(delay);
        if(closed)return;
        controller.enqueue(pending.subarray(offset,offset+n));offset+=n;sent+=n;
      }catch(error){if(!closed){closed=true;controller.error(error);await reader.cancel().catch(()=>{});}}
    },
    async cancel(reason){closed=true;if(timer!==null)clearTimeout(timer);release?.();await reader.cancel(reason).catch(()=>{});}
  });
  // Workers derive Content-Length from the body, not a manually set header.
  // Preserve exact range length for native players when available.
  let body=stream;
  if(typeof FixedLengthStream!=="undefined"){
    const fixed=new FixedLengthStream(bytes);
    stream.pipeTo(fixed.writable).catch(()=>{});
    body=fixed.readable;
  }
  return new Response(body,{status:response.status,statusText:response.statusText,headers:response.headers});
}
// Trusted origin metadata is deliberately optional: never use catalog defaults
// or browser-supplied durations to throttle. Unknown media still contributes
// bytes and title counts. Enforce mode is not enabled until playback validation.
export async function accountMedia(request,env,response,metadata={},ctx=null){
  if(ledgerMode(env)==='observe'&&ctx?.waitUntil){
    ctx.waitUntil(accountMedia(request,env,response,metadata).catch(()=>{}));
    return response;
  }
  const mode=ledgerMode(env);
  if(mode==='off'||request.method!=='GET'||!response.body||!env.VIEWER_LEDGER)return response;
  const url=new URL(request.url),d=mediaDescriptor(url.pathname,response.headers,response.status);
  if(!d)return response;
  try {
    const viewer=await readViewerSession(request,env,url);
    if(!viewer)return response;
    const title=await pseudonym(env,'title',d.title);
    // A sealed HLS URL can be regenerated, so use only stable trusted IDs.
    // Unknown duration HLS contributes bytes and title buckets, not coverage.
    const asset=await pseudonym(env,'asset',metadata.asset||d.title);
    const name=await pseudonym(env,'viewer',viewer.nonce);
    const durationSeconds=metadata.total===d.total?metadata.durationSeconds:null;
    const stub=env.VIEWER_LEDGER.get(env.VIEWER_LEDGER.idFromName(name));
    const r=await stub.fetch('https://ledger.internal/reserve',{method:'POST',body:JSON.stringify({...d,title,asset,durationSeconds})});
    if(!r.ok)throw Error('ledger_unavailable');
    const result=await r.json();
    if(result.newBucket||result.fastComplete>=2||result.overBudget||result.waitMs>10000){
      console.info(JSON.stringify({event:'viewer_ledger_signal',mode,known:result.known,hourOfferedBytes:result.hour.bytes,dayOfferedBytes:result.day.bytes,hourTitles:result.hour.titles,dayTitles:result.day.titles,fastComplete:result.fastComplete,waitMs:result.waitMs}));
    }
    if(mode==='enforce'&&!result.allow){
      await response.body.cancel().catch(()=>{});
      return new Response(null,{status:429,headers:{'retry-after':String(Math.ceil(result.waitMs/1000)),'cache-control':'private, no-store'}});
    }
    if(mode==='enforce'&&result.known&&result.waitMs>0){
      return pacedResponse(response,d.bytes,result);
    }
  }catch{
    // Do not strand legitimate viewers on a telemetry/DO outage.
    console.warn('viewer_ledger_unavailable');
  }
  return response;
}
