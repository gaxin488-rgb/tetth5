// Cached manifests contain only sealed file references. A separate short-lived
// grant binds playback of those references to the signed viewer and title.
const encoder = new TextEncoder(), decoder = new TextDecoder();
export const HLS_GRANT_TTL = 4 * 60 * 60;
// Keep accepting previously issued four-hour grants during migration.
export const grantTtl=env=>env.MEDIA_SHORT_TICKETS==="enforce"?15*60:HLS_GRANT_TTL;
const MAX_ID = /^[A-Za-z0-9_-]{10,128}$/;
const b64 = bytes => btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
function unb64(s) {
  if (!/^[A-Za-z0-9_-]{1,300}$/.test(s)) throw Error("bad_ticket");
  return Uint8Array.from(atob(s.replace(/-/g,"+").replace(/_/g,"/")),c=>c.charCodeAt(0));
}
export const protectedHls = env => env.HLS_SESSION_TICKETS === "enforce" && env.MEDIA_HOTLINK_MODE === "enforce";
async function derivedKey(env, label, algorithm, usages) {
  const secret = env.MEDIA_VIEWER_SECRET || env.ADMIN_TOKEN || env.HLS_DRIVE_SERVICE_PK;
  if (!secret) throw Error("hls_key_unavailable");
  const bytes = await crypto.subtle.digest("SHA-256",encoder.encode("cinezero-hls-v2:"+label+":"+secret));
  return crypto.subtle.importKey("raw",bytes,algorithm,false,usages);
}
export function fileSealingKey(env) {
  return derivedKey(env,"file",{name:"AES-GCM"},["encrypt","decrypt"]);
}
const aad = (scope,ext) => encoder.encode(JSON.stringify(["cinezero-hls-file-v2",scope,ext]));
export async function sealFile(key,scope,id,ext,durationMs=0) {
  if (!MAX_ID.test(id)) throw Error("bad_file_reference");
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const cipher=new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM",iv,additionalData:aad(scope,ext)},key,encoder.encode(durationMs>0?id+":"+durationMs:id)));
  return b64(new Uint8Array([...iv,...cipher]));
}
export async function openFileInfo(key,scope,sealed,ext) {
  try {
    const bytes=unb64(sealed); if(bytes.length<38 || bytes.length>180) return null;
    const id=decoder.decode(await crypto.subtle.decrypt({name:"AES-GCM",iv:bytes.slice(0,12),additionalData:aad(scope,ext)},key,bytes.slice(12)));
    const m=/^([A-Za-z0-9_-]{10,128})(?::([0-9]{1,7}))?$/.exec(id);
    if(!m)return null;
    const durationMs=Number(m[2]||0);
    return {id:m[1],durationMs:durationMs>0&&durationMs<=600000?durationMs:0};
  } catch {return null;}
}
export async function openFile(key,scope,sealed,ext){return (await openFileInfo(key,scope,sealed,ext))?.id??null;}
const grantKey=env=>derivedKey(env,"grant",{name:"HMAC",hash:"SHA-256"},["sign","verify"]);
const grantMessage=(viewer,scope,exp)=>encoder.encode(JSON.stringify(["cinezero-hls-grant-v2",viewer.nonce,scope,exp]));
export async function issueGrant(env,viewer,scope,now=Math.floor(Date.now()/1000)) {
  const exp=Math.min(now+grantTtl(env),viewer.exp);
  if(exp<=now) throw Error("viewer_expired");
  const sig=await crypto.subtle.sign("HMAC",await grantKey(env),grantMessage(viewer,scope,exp));
  return exp+"."+b64(new Uint8Array(sig));
}
export async function verifyGrant(env,viewer,scope,token,now=Math.floor(Date.now()/1000)) {
  try {
    const m=/^(\d{10})\.([A-Za-z0-9_-]{43})$/.exec(token||"");
    if(!viewer||!m) return false;
    const exp=Number(m[1]); if(exp<=now||exp>now+HLS_GRANT_TTL||exp>viewer.exp) return false;
    return crypto.subtle.verify("HMAC",await grantKey(env),unb64(m[2]),grantMessage(viewer,scope,exp));
  } catch { return false; }
}
export async function guardHlsRate(request,env,viewer) {
  // Separate generous aggregate cap for shared networks, plus a viewer cap
  // across titles. Both are edge-local approximate counters; no D1 writes.
  const ip=request.headers.get("CF-Connecting-IP");
  if(!env.HLS_VIEWER_LIMITER?.limit || !env.HLS_NETWORK_LIMITER?.limit || !ip) return 503;
  try {
    const decisions=await Promise.all([
      env.HLS_VIEWER_LIMITER.limit({key:"hls-viewer:"+viewer.nonce}),
      env.HLS_NETWORK_LIMITER.limit({key:"hls-network:"+ip})
    ]);
    return decisions.every(d=>d?.success)?200:429;
  } catch {return 503;}
}
