const GOOGLE_TOKEN = "https://oauth2.googleapis.com/token";
const DRIVE = "https://www.googleapis.com/drive/v3/files/";
const enc = new TextEncoder();
const base = { "cache-control": "private, no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer", "x-robots-tag": "noindex, nofollow" };
function reply(body, status=200, headers={}) { return new Response(body, {status, headers:{...base, ...headers}}); }
function b64url(bytes) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g,"-").replace(/\//g,"_").replace(/=+$/,"");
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
function resolveDriveCredentials(env, account="default") {
  if (account === "hls") {
    if (env.HLS_DRIVE_SERVICE_EMAIL && env.HLS_DRIVE_SERVICE_PK) {
      return { email: env.HLS_DRIVE_SERVICE_EMAIL, pk: env.HLS_DRIVE_SERVICE_PK, apiKey: "" };
    }
    if (env.HLS_DRIVE_PUBLIC_API_KEY) {
      return { email: "", pk: "", apiKey: env.HLS_DRIVE_PUBLIC_API_KEY };
    }
  }
  return {
    email: env.DRIVE_SERVICE_EMAIL || "",
    pk: env.DRIVE_SERVICE_PK || "",
    apiKey: env.DRIVE_PUBLIC_API_KEY || ""
  };
}
export function makeWorker(fetcher=fetch) {
  const tokenCache = new WeakMap();
  async function accessToken(env, account="default") {
    const creds = resolveDriveCredentials(env, account);
    const cacheKey = `${account}:${creds.email}`;
    const now=Math.floor(Date.now()/1000);
    let envMap = tokenCache.get(env);
    if (!envMap) { envMap = new Map(); tokenCache.set(env, envMap); }
    const cached=envMap.get(cacheKey);
    if (cached && cached.until>now+60) return cached.token;
    let key;
    try {
      const pk=String(creds.pk || "")
        .replace(/\\+n/g,"")
        .replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----/g,"")
        .replace(/[^A-Za-z0-9+/=]/g,"");
      key=await crypto.subtle.importKey("pkcs8",Uint8Array.from(atob(pk),x=>x.charCodeAt(0)),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
    } catch {
      throw new Error("pk_invalid");
    }
    const encode=x=>b64url(enc.encode(JSON.stringify(x)));
    const payload=encode({alg:"RS256",typ:"JWT"})+"."+encode({iss:creds.email,scope:"https://www.googleapis.com/auth/drive.readonly",aud:GOOGLE_TOKEN,iat:now,exp:now+3600});
    const jwt=payload+"."+b64url(new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,enc.encode(payload))));
    const token=await fetcher(GOOGLE_TOKEN,{method:"POST",redirect:"manual",body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:jwt})});
    if(!token.ok) throw new Error("drive_token");
    const value=await token.json();
    if(typeof value.access_token!=="string" || !value.access_token || !Number.isFinite(value.expires_in)) throw new Error("drive_token");
    envMap.set(cacheKey,{token:value.access_token,until:now+Number(value.expires_in)});
    return value.access_token;
  }
  async function authHeaders(env, account="default") {
    const creds = resolveDriveCredentials(env, account);
    if (creds.email && creds.pk) return { authorization: "Bearer " + await accessToken(env, account) };
    if (creds.apiKey) return { "x-goog-api-key": creds.apiKey };
    return null;
  }
  async function stream(req,env,fileId,opts={}) {
    if (req.method!=="GET" && req.method!=="HEAD") return reply(null,405,{allow:"GET, HEAD"});
    const account = opts.account || "default";
    const outType = opts.contentType || "video/mp4";
    const allowTypes = opts.allowTypes || ["video/mp4","application/octet-stream"];
    try {
      const head=req.method==="HEAD";
      if(!/^[A-Za-z0-9_-]{10,128}$/.test(fileId||"")) return reply("Chưa cấu hình quyền đọc MP4.",503);
      const requested=req.headers.get("range");
      if(requested && !/^bytes=(?:\d+-\d*|-\d+)$/.test(requested)) return reply("Range không hợp lệ.",400);
      const headers = await authHeaders(env, account);
      if(!headers) return reply("Chưa cấu hình quyền đọc MP4.",503);
      if(head) headers.range="bytes=0-0";
      else if(requested) headers.range=requested;
      const url=DRIVE+fileId+"?alt=media&supportsAllDrives=true";
      const legacyUrl=DRIVE+fileId+"?alt=media";
      const targetUrl = account === "default" ? legacyUrl : url;
      let result;
      for (let attempt=0; attempt<2; attempt++) {
        try {result=await fetchMedia(fetcher,targetUrl,headers);}
        catch (error) {
          if (attempt || !headers.range || ["redirect_invalid","redirect_host"].includes(error?.message)) throw error;
          continue;
        }
        if (attempt || !headers.range || ![500,502,503,504].includes(result.status) || result.headers.has("retry-after")) break;
        await result.body?.cancel().catch(()=>{});
      }
      const range=result.headers.get("content-range");
      if(result.status===416) {
        await result.body?.cancel().catch(()=>{});
        return reply(null,416,range ? {"content-range":range,"accept-ranges":"bytes"}:{});
      }
      const type=result.headers.get("content-type")?.split(";")[0]?.trim()?.toLowerCase();
      const typeOk = !allowTypes || allowTypes.includes(type);
      if(![200,206].includes(result.status) || (headers.range && (result.status!==206 || !/^bytes \d+-\d+\/\d+$/.test(range||""))) || !typeOk) {
        const reason=result.status>=400 ? await googleFailureReason(result) : "";
        if (!result.bodyUsed) await result.body?.cancel().catch(()=>{});
        const diag={"x-cinezero-drive-status":String(result.status)};
        if(reason) diag["x-cinezero-drive-reason"]=reason;
        return reply("Drive không trả video hoặc không hỗ trợ đoạn được yêu cầu.",502,diag);
      }
      const out={"content-type":outType,"accept-ranges":"bytes"};
      if (opts.cacheControl) out["cache-control"] = opts.cacheControl;
      const length=head ? range.split("/")[1] : result.headers.get("content-length");
      if(length) out["content-length"]=length;
      if(!head && range) out["content-range"]=range;
      if(head) await result.body?.cancel().catch(()=>{});
      return reply(head?null:result.body,head?200:result.status,out);
    }catch(e) {
      const reason=["redirect_invalid","redirect_host","drive_token","pk_invalid"].includes(e.message) ? e.message : "fetch_error";
      return reply("Không kết nối được nguồn phát.",502,{"x-cinezero-drive-error":reason});
    }
  }
  async function readText(env, fileId, opts={}) {
    const account = opts.account || "hls";
    const maxBytes = opts.maxBytes || 4 * 1024 * 1024;
    if (!/^[A-Za-z0-9_-]{10,128}$/.test(fileId || "")) throw new Error("invalid_file_id");
    const headers = await authHeaders(env, account);
    if (!headers) throw new Error("drive_unconfigured");
    const res = await fetchMedia(fetcher, `${DRIVE}${fileId}?alt=media&supportsAllDrives=true`, headers);
    if (!res.ok) {
      const reason = await googleFailureReason(res);
      if (!res.bodyUsed) await res.body?.cancel().catch(()=>{});
      const err = new Error(reason || `drive_status_${res.status}`);
      err.status = res.status;
      throw err;
    }
    const buf = await res.arrayBuffer();
    if (buf.byteLength > maxBytes) throw new Error("playlist_too_large");
    return new TextDecoder("utf-8").decode(buf);
  }
  async function getMetadata(env, fileId, opts={}) {
    const account = opts.account || "hls";
    if (!/^[A-Za-z0-9_-]{10,128}$/.test(fileId || "")) throw new Error("invalid_file_id");
    const headers = await authHeaders(env, account);
    if (!headers) throw new Error("drive_unconfigured");
    const fields = encodeURIComponent(opts.fields || "id,name,mimeType,parents");
    const res = await fetcher(`${DRIVE}${fileId}?fields=${fields}&supportsAllDrives=true`, { headers, redirect: "manual" });
    if (!res.ok) {
      const reason = await googleFailureReason(res);
      if (!res.bodyUsed) await res.body?.cancel().catch(()=>{});
      const err = new Error(reason || `drive_status_${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  }
  async function listFolderFiles(env, folderId, opts={}) {
    const account = opts.account || "hls";
    if (!/^[A-Za-z0-9_-]{10,128}$/.test(folderId || "")) throw new Error("invalid_folder_id");
    const headers = await authHeaders(env, account);
    if (!headers) throw new Error("drive_unconfigured");
    const files = [];
    let pageToken = "";
    for (let page = 0; page < 20; page++) {
      const q = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
      const tokenParam = pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "";
      const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&includeItemsFromAllDrives=true&supportsAllDrives=true${tokenParam}`;
      const res = await fetcher(url, { headers, redirect: "manual" });
      if (!res.ok) {
        const reason = await googleFailureReason(res);
        if (!res.bodyUsed) await res.body?.cancel().catch(()=>{});
        const err = new Error(reason || `drive_status_${res.status}`);
        err.status = res.status;
        throw err;
      }
      const data = await res.json();
      if (Array.isArray(data.files)) files.push(...data.files);
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return files;
  }
  return {stream, readText, getMetadata, listFolderFiles, async fetch(req,env) {
    const {pathname}=new URL(req.url);
    if (env.DRIVE_TEST_ENABLED !== "1") return reply(null,404);
    if (pathname!=="/_drive-test" && pathname!=="/_drive-test/video.mp4") return reply(null,404);
    if (req.method!=="GET" && req.method!=="HEAD") return reply(null,405,{allow:"GET, HEAD"});
    if (pathname==="/_drive-test") return reply(null,303,{location:"/?cineDrive=1#watch/yosuga-no-sora/1"});
    return stream(req,env,env.DRIVE_FILE_ID);
  }};
}
export default makeWorker();
