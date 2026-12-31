// Restrict direct playback links to requests made within the viewer.
// Public playback remains public: a client can imitate a browser, and links
// served directly by third-party hosts are outside this Worker's control.
import { isVideoDeliveryPath } from "./video-bulk-guard.mjs";

const REDIRECT = "https://youtu.be/dQw4w9WgXcQ?si=2AZXY-EKetPwDaS9";
const COOKIE = "__Host-cz-viewer";
const TTL = 24 * 60 * 60;
const encoder = new TextEncoder();

export function isProtectedMediaPath(path) {
  let decoded;
  try { decoded = decodeURIComponent(path); } catch { return false; }
  return /^\/api\/native-hls\//i.test(decoded) || isVideoDeliveryPath(path) ||
    /^\/media\/.+\.(?:webm|mov|mkv|m3u8|ts|m4s|m4a|aac|key)$/i.test(decoded);
}

function matchesOrigin(value, url) {
  try { return new URL(value).origin === url.origin; } catch { return false; }
}

function viewerKey(env) {
  // Domain-separated message; never issue or expose the underlying secret.
  const secret = env.MEDIA_VIEWER_SECRET || env.ADMIN_TOKEN || env.HLS_DRIVE_SERVICE_PK;
  if (!secret) return null;
  return crypto.subtle.importKey("raw",encoder.encode(secret),
    {name:"HMAC",hash:"SHA-256"},false,["sign","verify"]);
}
function message(url, exp, nonce) {
  return encoder.encode(`cinezero-media-viewer-v1:${url.origin}:${exp}:${nonce}`);
}
function hex(bytes) { return Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join(""); }

export async function readViewerSession(request, env, url=new URL(request.url), now=Math.floor(Date.now()/1000)) {
  const token=(request.headers.get("cookie")||"").split(";").map(s=>s.trim())
    .find(s=>s.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
  const m=/^(\d{10})\.([a-f0-9]{32})\.([a-f0-9]{64})$/.exec(token||"");
  if(!m || Number(m[1])<=now || Number(m[1])>now+TTL) return null;
  const key=await viewerKey(env);
  if(!key) return null;
  const signature=Uint8Array.from(m[3].match(/../g),s=>parseInt(s,16));
  return await crypto.subtle.verify("HMAC",key,signature,message(url,m[1],m[2])) ? {exp:Number(m[1]),nonce:m[2]} : null;
}

// Every protected request needs a signed, short-lived viewer session.
// Native HLS implementations may omit Fetch Metadata or Referer; their
// same-origin cookie is sufficient unless explicit cross-origin signals exist.
export async function issueViewerCookie(request, env, response, now=Math.floor(Date.now()/1000)) {
  if(env.MEDIA_HOTLINK_MODE!=="enforce" || request.method!=="GET" ||
    !response.ok || !/text\/html/i.test(response.headers.get("content-type")||"")) return response;
  const key=await viewerKey(env);
  if(!key) return response;
  const url=new URL(request.url);
  if(url.protocol!=="https:") return response;
  // Preserve an existing viewer nonce across tabs and refreshes.
  const existing=await readViewerSession(request,env,url,now);
  const exp=now+TTL,nonce=existing?.nonce || hex(crypto.getRandomValues(new Uint8Array(16)));
  const sig=hex(new Uint8Array(await crypto.subtle.sign("HMAC",key,message(url,exp,nonce))));
  const headers=new Headers(response.headers);
  headers.append("Set-Cookie",`${COOKIE}=${exp}.${nonce}.${sig}; Path=/; Max-Age=${TTL}; Secure; HttpOnly; SameSite=Strict`);
  headers.set("Cache-Control","private, no-store");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}

function redirect() {
  return new Response(null,{status:302,headers:{
    Location:REDIRECT,"Cache-Control":"private, no-store","Referrer-Policy":"no-referrer",
    "X-Robots-Tag":"noindex, nofollow"
  }});
}

export async function guardMediaHotlink(request,env,url=new URL(request.url),now=Math.floor(Date.now()/1000)) {
  if(env.MEDIA_HOTLINK_MODE!=="enforce" || !isProtectedMediaPath(url.pathname) ||
    !["GET","HEAD"].includes(request.method)) return null;
  const headers=request.headers, site=(headers.get("Sec-Fetch-Site")||"").toLowerCase(),
    mode=(headers.get("Sec-Fetch-Mode")||"").toLowerCase(),
    dest=(headers.get("Sec-Fetch-Dest")||"").toLowerCase();
  const ref=headers.get("Referer"), origin=headers.get("Origin");
  // Explicit navigation/cross-origin requests fail even with an existing cookie.
  if(mode==="navigate"||["document","iframe","frame"].includes(dest)||
    (site&&site!=="same-origin")||(ref&&!matchesOrigin(ref,url))||
    (origin&&!matchesOrigin(origin,url))) return redirect();
  if(await readViewerSession(request,env,url,now)) return null;
  return redirect();
}

// The Worker may keep its internal segment/range cache. Do not let an allowed
// response be reused as a public browser/CDN cache hit before the guard.
export function privateMediaResponse(response, env) {
  if(env.MEDIA_HOTLINK_MODE!=="enforce") return response;
  const headers=new Headers(response.headers);
  headers.set("Cache-Control","private, no-store");
  return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
