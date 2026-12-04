const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const DRIVE = "https://www.googleapis.com/drive/v3/files/";
const enc = new TextEncoder();
const base = { "cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };
const policy = "default-src 'none'; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'";
function safeEq(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i=0; i<a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function reply(body, status=200, headers={}) { return new Response(body, {status, headers:{...base, ...headers}}); }
function html(body, status=200, headers={}) { return reply('<!doctype html><html lang="vi"><meta charset="utf-8"><title>CineZero Preview</title>'+body+'</html>',status,{"content-type":"text/html; charset=utf-8","content-security-policy":policy, ...headers}); }
function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
}
async function signSession(exp, secret) {
  const key = await crypto.subtle.importKey("raw",enc.encode(secret),{name:"HMAC",hash:"SHA-256"},false,["sign"]);
  return exp+"."+b64url(new Uint8Array(await crypto.subtle.sign("HMAC",key,enc.encode("cinezero-ep01:"+exp))));
}
async function allowed(req, secret) {
  const val = req.headers.get("cookie")?.match(/(?:^|;\s*)__Host-cinepreview=(\d{10}\.[\w-]{43})(?:;|$)/)?.[1];
  if (!val) return false;
  const exp=val.split(".")[0],now=Math.floor(Date.now()/1000);
  return Number(exp)>now && Number(exp)<=now+3600 && safeEq(val,await signSession(exp,secret));
}
function isMediaHost(host) {
  return host === "drive.usercontent.google.com" || /^[a-z0-9-]+\.googleusercontent\.com$/i.test(host);
}
async function fetchMedia(fetcher, url, headers) {
  const start = new URL(url);
  let current = start;
  for (let redirects=0; redirects<=3; redirects++) {
    const same = current.origin === start.origin;
    const h = same ? headers : (headers.range ? {range:headers.range} : {});
    const r = await fetcher(current.href,{headers:h,redirect:"manual"});
    if (r.status<300 || r.status>=400) return r;
    const location=r.headers.get("location");
    await r.body?.cancel().catch(()=>{});
    if (!location || redirects===3) throw new Error("redirect_invalid");
    const next=new URL(location,current);
    if (next.protocol!=="https:" || next.port || next.username || next.password || (next.origin!==start.origin && !isMediaHost(next.hostname))) throw new Error("redirect_host");
    current=next;
  }
}
async function googleFailureReason(res) {
  const allowed = new Set([
    "API_KEY_INVALID","API_KEY_SERVICE_BLOCKED","API_KEY_HTTP_REFERRER_BLOCKED","API_KEY_IP_ADDRESS_BLOCKED",
    "SERVICE_DISABLED","ACCESS_NOT_CONFIGURED","CONSUMER_INVALID","PERMISSION_DENIED",
    "accessNotConfigured","forbidden","insufficientFilePermissions","downloadQuotaExceeded","rateLimitExceeded","userRateLimitExceeded",
    "cannotDownloadFile","fileNotDownloadable","notFound","keyInvalid","dailyLimitExceeded"
  ]);
  if (!/(?:application\/json|application\/problem\+json)/i.test(res.headers.get("content-type")||"") || !res.body) return "";
  const reader=res.body.getReader();
  try {
    let total=0, data="";
    const decoder=new TextDecoder();
    for (;;) {
      const {done,value}=await reader.read();
      if(done) break;
      total+=value.byteLength;
      if(total>16384) return "";
      data+=decoder.decode(value,{stream:true});
    }
    const err=JSON.parse(data+decoder.decode()).error||{};
    return [...(err.details||[]).map(e=>e.reason),...(err.errors||[]).map(e=>e.reason),err.status].find(x=>allowed.has(x))||"";
  } catch {return "";}
  finally {await reader.cancel().catch(()=>{});}
}
export function makeWorker(fetcher=fetch) {
  const tokenCache = new WeakMap();
  async function accessToken(env) {
    const now=Math.floor(Date.now()/1000);
    const cached=tokenCache.get(env);
    if (cached && cached.until>now+60) return cached.token;
    const pk=env.DRIVE_SERVICE_PK.replace(/\\n/g,"\n").replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
    const key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pk),x=>x.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
    const encode=x=>b64url(enc.encode(JSON.stringify(x)));
    const payload=encode({alg:"RS256",typ:"JWT"})+"."+encode({iss:env.DRIVE_SERVICE_EMAIL,scope:"https://www.googleapis.com/auth/drive.readonly",aud:GOOGLE_TOKEN,iat:now,exp:now+3600});
    const jwt=payload+"."+b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,enc.encode(payload))));
    const token=await fetcher(GOOGLE_TOKEN,{method:"POST",redirect:"error",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:jwt})});
    if(!token.ok) throw new Error("drive_token");
    const value=await token.json();
    if(typeof value.access_token!=="string" || !value.access_token || !Number.isFinite(value.expires_in)) throw new Error("drive_token");
    tokenCache.set(env,{token:value.access_token,until:now+Number(value.expires_in)});
    return value.access_token;
  }
  return {async fetch(req,env) {
    const {pathname}=new URL(req.url);
    const secret=env.PREVIEW_CODE;
    if (env.DRIVE_TEST_ENABLED !== "1" || !secret || !/^[0-9a-f]{32,128}$/i.test(secret)) return reply(null,404);
    if (pathname==="/_drive-test/unlock" && req.method==="POST") {
      if(req.headers.get("origin")!==new URL(req.url).origin || !req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) return reply("Từ chối yêu cầu.",403);
      const code=(await req.formData()).get("code");
      if(typeof code!=="string" || !safeEq(code,secret)) return html('<p>Mã không đúng. Quay lại và thử lại.</p>',403);
      const signed=await signSession(String(Math.floor(Date.now()/1000)+3600),secret);
      return reply(null,303,{location:"/?cineDrive=1#watch/yosuga-no-sora/1","set-cookie":"__Host-cinepreview="+signed+"; Max-Age=3600; Path=/; Secure; HttpOnly; SameSite=Strict"});
    }
    if (req.method!=="GET" && req.method!=="HEAD") return reply(null,405,{allow:"GET, HEAD"});
    const auth=await allowed(req,secret);
    if (pathname==="/_drive-test") {
      if (auth) return reply(null,303,{location:"/?cineDrive=1#watch/yosuga-no-sora/1"});
      return html('<h1>CineZero: thử nguồn Drive</h1><form method="post" action="/_drive-test/unlock"><label>Mã xem thử <input name="code" type="password" required></label> <button>Vào xem</button></form>',200,{"referrer-policy":"same-origin"});
    }
    if(pathname!=="/_drive-test/video.mp4") return reply(null,404);
    if(!auth) return reply(null,403);
    try {
      const head=req.method==="HEAD";
      if(!/^[A-Za-z0-9_-]{10,128}$/.test(env.DRIVE_FILE_ID||"")) return reply("Chưa cấu hình quyền đọc MP4.",503);
      const requested=req.headers.get("range");
      if(requested && !/^bytes=(?:\d+-\d*|-\d+)$/.test(requested)) return reply("Range không hợp lệ.",400);
      const apiKey=env.DRIVE_PUBLIC_API_KEY;
      if(!apiKey && (!env.DRIVE_SERVICE_EMAIL || !env.DRIVE_SERVICE_PK)) return reply("Chưa cấu hình quyền đọc MP4.",503);
      const headers=apiKey ? {"x-goog-api-key":apiKey} : {authorization:"Bearer "+await accessToken(env)};
      if(head) headers.range="bytes=0-0";
      else if(requested) headers.range=requested;
      const result=await fetchMedia(fetcher,DRIVE+env.DRIVE_FILE_ID+"?alt=media",headers);
      const range=result.headers.get("content-range");
      if(result.status===416) {
        await result.body?.cancel().catch(()=>{});
        return reply(null,416,range ? {"content-range":range,"accept-ranges":"bytes"}:{});
      }
      const type=result.headers.get("content-type")?.split(";")[0];
      if(![200,206].includes(result.status) || (headers.range && (result.status!==206 || !/^bytes \d+-\d+\/\d+$/.test(range||""))) || !["video/mp4","application/octet-stream"].includes(type)) {
        const reason=result.status>=400 ? await googleFailureReason(result) : "";
        if (!result.bodyUsed) await result.body?.cancel().catch(()=>{});
        const diag={"x-cinezero-drive-status":String(result.status)};
        if(reason) diag["x-cinezero-drive-reason"]=reason;
        return reply("Drive không trả video hoặc không hỗ trợ đoạn được yêu cầu.",502,diag);
      }
      const out={"content-type":"video/mp4","accept-ranges":"bytes"};
      const length=head ? range.split("/")[1] : result.headers.get("content-length");
      if(length) out["content-length"]=length;
      if(!head && range) out["content-range"]=range;
      if(head) await result.body?.cancel().catch(()=>{});
      return reply(head?null:result.body,head?200:result.status,out);
    }catch(e) {
      const reason=["redirect_invalid","redirect_host","drive_token"].includes(e.message) ? e.message : "fetch_error";
      return reply("Không kết nối được nguồn phát.",502,{"x-cinezero-drive-error":reason});
    }
  }};
}
export default makeWorker();
