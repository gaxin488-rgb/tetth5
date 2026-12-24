// Anonymous playback guard: covers only video bytes served by this Worker.
// A browser still receives playable MP4, and public upstream URLs remain outside
// our control. Keep observation and enforcement separately selectable.
const VIDEO_CHUNK_BYTES = 2 * 1024 * 1024;
export function isVideoDeliveryPath(pathname) {
  try {pathname=decodeURIComponent(pathname);} catch {return false;}
  return /^\/api\/native-(?:drive|series)\/.+\.mp4$/i.test(pathname) ||
    pathname === '/_drive-test/video.mp4' ||
    /^\/media\/.+\.(?:mp4|m4v)$/i.test(pathname);
}
function deny(status, error, extra={}) {
  return new Response(JSON.stringify({error}),{status,headers:{
    'content-type':'application/json; charset=utf-8','cache-control':'no-store',...extra
  }});
}
export function boundedVideoRequest(request) {
  if (request.method==='HEAD') return {request};
  const value=request.headers.get('range')||'';
  const match=/^bytes=(\d+)-(\d*)$/i.exec(value);
  const suffix=/^bytes=-(\d+)$/i.exec(value);
  let range;
  if (match) {
    const start=Number(match[1]), end=match[2]?Number(match[2]):start+VIDEO_CHUNK_BYTES-1;
    if (!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||end<start||start>Number.MAX_SAFE_INTEGER-VIDEO_CHUNK_BYTES) return {error:'invalid_range'};
    range='bytes='+start+'-'+Math.min(end,start+VIDEO_CHUNK_BYTES-1);
  } else if (suffix) {
    const count=Number(suffix[1]);
    if (!Number.isSafeInteger(count)||count<1) return {error:'invalid_range'};
    range='bytes=-'+Math.min(count,VIDEO_CHUNK_BYTES);
  } else return {error:value?'invalid_range':'range_required'};
  if (range===value) return {request};
  const headers=new Headers(request.headers);headers.set('range',range);
  return {request:new Request(request,{headers})};
}
export async function guardVideoRequest(request, env, pathname=new URL(request.url).pathname) {
  const mode=env.VIDEO_BULK_GUARD_MODE||'off';
  if (!['observe','enforce'].includes(mode)||!isVideoDeliveryPath(pathname)||!['GET','HEAD'].includes(request.method)) return {request};
  // Count across all movie slugs, before the Worker cache. Do not trust caller
  // supplied session ids or log IP addresses. Anonymous users on one IP share a limit.
  const ip=request.headers.get('CF-Connecting-IP');
  const limiter=env.VIDEO_BULK_LIMITER;
  const enforce=mode==='enforce';
  if (!ip||!limiter||typeof limiter.limit!=='function') {
    if (enforce) return {response:deny(503,'video_guard_unavailable',{'retry-after':'60'})};
    console.warn('video_guard_unavailable');return {request};
  }
  let decision;
  try {decision=await limiter.limit({key:'video:'+ip});}
  catch {if (enforce) return {response:deny(503,'video_guard_unavailable',{'retry-after':'60'})};console.warn('video_guard_unavailable');return {request};}
  if (!decision?.success) {
    console.warn('video_guard_rate_limited',mode);
    if (enforce) return {response:deny(429,'video_rate_limited',{'retry-after':'60'})};
  }
  const bounded=boundedVideoRequest(request);
  if (bounded.error) {
    console.warn('video_guard_range',mode,bounded.error);
    if (enforce) return {response:deny(400,bounded.error)};
  }
  // Observation mode leaves even oversized requests untouched.
  return {request:enforce?bounded.request:request};
}
