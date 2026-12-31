// MP4 ranges keep their normal native-player URL shape. A server-issued grant
// covers the exact delivery path, verified viewer nonce and a bounded expiry.
// No Drive IDs or upstream URLs are used in this endpoint.
import {issueGrant,verifyGrant,HLS_GRANT_TTL} from "./hls-session-tickets.mjs";
import {readViewerSession} from "./media-hotlink-guard.mjs";
import {isVideoDeliveryPath} from "./video-bulk-guard.mjs";
const endpoint="/api/mp4-ticket";
const enabled=env=>env.MP4_SESSION_TICKETS==="enforce"&&env.MEDIA_HOTLINK_MODE==="enforce";
const json=(data,status=200,headers={})=>new Response(JSON.stringify(data),{status,headers:{"content-type":"application/json; charset=utf-8","cache-control":"private, no-store","referrer-policy":"no-referrer",...headers}});
const scope=path=>"mp4:"+path;
export function isMp4TicketEndpoint(path){return path===endpoint;}
function validPath(path,origin) {
  if(typeof path!=="string"||path.length>2048||!path.startsWith("/")||path.startsWith("//")||/[?#\\\x00-\x20]/.test(path))return false;
  try {
    const u=new URL(path,origin);
    if(u.origin!==origin||u.pathname!==path||u.search||u.hash)return false;
    const decoded=decodeURIComponent(path);
    if(/[\\\x00-\x1f]/.test(decoded)||decoded.split("/").some(p=>p===".."||p==="."))return false;
    return /^\/api\/native-drive\/[a-z0-9-]+\.mp4$/.test(decoded)||
      /^\/api\/native-series\/[a-z0-9-]+\/[1-9][0-9]*\.mp4$/.test(decoded)||
      decoded==="/_drive-test/video.mp4"||/^\/media\/.+\.(?:mp4|m4v)$/i.test(decoded);
  }catch{return false;}
}
export async function createMp4Ticket(request,env,url=new URL(request.url),now=Math.floor(Date.now()/1000)) {
  if(request.method!=="POST")return json({error:"method_not_allowed"},405,{allow:"POST"});
  // Browser POST sends Origin. Reject cross-site, navigation, and noncanonical URLs.
  const site=request.headers.get("sec-fetch-site");
  if(request.headers.get("origin")!==url.origin||(site&&site!=="same-origin")||request.headers.get("sec-fetch-mode")==="navigate")return json({error:"forbidden"},403);
  const path=url.searchParams.get("path");
  if(!validPath(path,url.origin))return json({error:"invalid_media_path"},400);
  if(!enabled(env))return json({url:path,expiresAt:null});
  const viewer=await readViewerSession(request,env,url,now);
  if(!viewer)return json({error:"viewer_required"},401);
  // Separate key in the existing edge-local MP4 budget; no database queries.
  const ip=request.headers.get("CF-Connecting-IP");
  try {
    if(!ip||!env.VIDEO_BULK_LIMITER?.limit)return json({error:"ticket_guard_unavailable"},503);
    if(!(await env.VIDEO_BULK_LIMITER.limit({key:"mp4-ticket:"+ip}))?.success)return json({error:"ticket_rate_limited"},429,{"retry-after":"60"});
    const ticket=await issueGrant(env,viewer,scope(path),now);
    return json({url:path+"?mt="+ticket,expiresAt:Math.min(now+HLS_GRANT_TTL,viewer.exp)});
  }catch{return json({error:"ticket_unavailable"},503);}
}
export async function guardMp4Ticket(request,env,url=new URL(request.url),now=Math.floor(Date.now()/1000)) {
  if(!enabled(env)||!isVideoDeliveryPath(url.pathname))return null;
  if(!["GET","HEAD"].includes(request.method))return json({error:"method_not_allowed"},405,{allow:"GET, HEAD"});
  if(!validPath(url.pathname,url.origin))return json({error:"invalid_media_path"},403);
  const viewer=await readViewerSession(request,env,url,now);
  if(!viewer||!await verifyGrant(env,viewer,scope(url.pathname),url.searchParams.get("mt"),now))return json({error:"invalid_media_ticket"},403);
  return null;
}
