import driveTest from "./drive-test.mjs";
import {accountMedia,ledgerMode,ViewerLedger} from "./viewer-ledger.mjs";
export {ViewerLedger};
import handleNativeHls from "./hls-drive.mjs";
import { guardVideoRequest } from "./video-bulk-guard.mjs";
import { createMp4Ticket, guardMp4Ticket, isMp4TicketEndpoint } from "./mp4-session-tickets.mjs";
import { guardMediaHotlink, isProtectedMediaPath, issueViewerCookie, privateMediaResponse } from "./media-hotlink-guard.mjs";
const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };
const json = (data, status = 200, headers = {}) => new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });

// Clean public viewer links before serving the HTML; leave API/admin/media URLs untouched.
function stripTrackingParams(url) {
  let changed = false;
  for (const [name, value] of [...url.searchParams]) {
    const key = name.toLowerCase();
    const source = value.trim().toLowerCase();
    if (key.startsWith('utm_') ||
        (['src', 'source', 'ref', 'referrer'].includes(key) &&
         /^(?:https?:\/\/)?(?:www\.)?(?:chatgpt(?:\.com)?|chat\.openai\.com)\/?$/i.test(source))) {
      url.searchParams.delete(name, value);
      changed = true;
    }
  }
  return changed;
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const isViewerPage = url.pathname === '/' || url.pathname === '/index.html';
    const safeMethod = request.method === 'GET' || request.method === 'HEAD';
    const cleaned = safeMethod && isViewerPage && stripTrackingParams(url);
    // Keep the fragment out of Location so browsers retain #watch and #home links.
    if (url.hostname === 'tetth5.gaxin488.workers.dev'
        && safeMethod
        && (isViewerPage || (!isProtectedMediaPath(url.pathname) && request.headers.get('Sec-Fetch-Mode') === 'navigate'))) {
      url.protocol = 'https:';
      url.hostname = '2ten.dpdns.org';
      url.port = '';
      return new Response(null, {
        status: 302,
        headers: { Location: url.href, 'Cache-Control': 'no-store' },
      });
    }
    if (cleaned) {
      return new Response(null, {
        status: 302,
        headers: { Location: url.pathname + url.search, 'Cache-Control': 'no-store' },
      });
    }
    try {
      const hotlink = await guardMediaHotlink(request,env,url);
      if (hotlink) return hotlink;
      if(isMp4TicketEndpoint(url.pathname)) return createMp4Ticket(request,env,url);
      const mp4Grant = await guardMp4Ticket(request,env,url);
      if(mp4Grant) return mp4Grant;
      const videoGuard = await guardVideoRequest(request,env,url.pathname);
      if (videoGuard.response) return videoGuard.response;
      request=videoGuard.request;
      if (url.pathname === '/health' || url.pathname === '/api/health') {
        return json({ ok: true, service: 'cinezero', database: Boolean(env.DB), storage: Boolean(env.VIDEO_BUCKET), time: new Date().toISOString() });
      }
      if (url.pathname === '/_drive-test' || url.pathname.startsWith('/_drive-test/')) {
        if (url.hostname !== '2ten.dpdns.org') return new Response(null, {status:404,headers:{'cache-control':'no-store'}});
        let result = await driveTest.fetch(url.pathname === "/_drive-test/video.mp4" ? boundVideoRange(request) : request, env);
        if(url.pathname==="/_drive-test/video.mp4") result=await accountDrive(request,env,result,env.DRIVE_FILE_ID,env,ctx);
        return isProtectedMediaPath(url.pathname) ? privateMediaResponse(result,env) : result;
      }
      const lowerPath = url.pathname.toLowerCase();
      if (lowerPath === '/admin' || lowerPath === '/admin/' || lowerPath === '/admin.html' || lowerPath === '/admin.js') {
        return new Response(null, { status: 404, headers: { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
      }
      const adminPath = String(env.ADMIN_PATH || '').trim().replace(/^\/+|\/+$/g, '');
      if (adminPath && /^[a-zA-Z0-9_-]{8,}$/.test(adminPath)) {
        if (url.pathname === `/${adminPath}` || url.pathname === `/${adminPath}/`) {
          let assetRes = await env.ASSETS.fetch(new Request(new URL('/admin', url), request));
          if (assetRes.status === 404) {
            assetRes = await env.ASSETS.fetch(new Request(new URL('/admin.html', url), request));
          }
          const html = (await assetRes.text()).replace('src="./admin.js"', `src="/${adminPath}.js"`);
          return new Response(html, { status: assetRes.status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
        }
        if (url.pathname === `/${adminPath}.js`) {
          const assetRes = await env.ASSETS.fetch(new Request(new URL('/admin.js', url), request));
          const headers = new Headers(assetRes.headers);
          headers.set('cache-control', 'no-store');
          headers.set('x-robots-tag', 'noindex');
          return new Response(assetRes.body, { status: assetRes.status, headers });
        }
      }
      if (url.pathname.startsWith('/media/')) {
        const response=await accountMedia(request,env,await serveMedia(request, env, url.pathname.slice(7)),{},ctx);
        return isProtectedMediaPath(url.pathname) ? privateMediaResponse(response,env) : response;
      }
      if (url.pathname.startsWith('/api/')) {
        const response=await handleApi(request, env, ctx, url);
        return isProtectedMediaPath(url.pathname) ? privateMediaResponse(response,env) : response;
      }
      const response=await env.ASSETS.fetch(request);
      return isViewerPage ? issueViewerCookie(request,env,response) : response;
    } catch (error) {
      console.error(error);
      return json({ error: 'internal_error', message: error instanceof Error ? error.message : String(error) }, 500);
    }
  }
};

// This pilot never accepts a caller-provided Drive ID. Published catalog
// video URLs must still point at the exact source already shared by the site.
const NATIVE_DRIVE_FILES = Object.freeze({
  "ipx-328": "1InLqM46M4CRVXYKmZ4auL6XIio07vMAQ",
  "ipx-540": "1dmRZlpVhcZ7gBuCMPvctMCFkA-h6vr_6",
  "ipx-954": "19RFRK2q-REA9lXYXBfcfFFwh0bwt9L6d",
  "meyd-664": "1jHJijcr9X_nM9lM2eINHttEi_9XoG0YY",
  "ipx-633": "1o-ARExTwZQawUVgZxNJs6jt8GUXC-zzs",
  "ipzz-037": "1ohpv8X2j1NMwY40-i_zhCwANsI5qFD3W",
});
function boundVideoRange(request) {
  // Browsers use open-ended ranges. Bound each response so intermediaries
  // don't have to relay a single multi-gigabyte response before playback.
  const open = request.method === "GET" && /^bytes=(\d+)-$/.exec(request.headers.get("Range") || "");
  if (open) {
    const start = Number(open[1]);
    if (Number.isSafeInteger(start) && start <= Number.MAX_SAFE_INTEGER - 2097151) {
      const headers = new Headers(request.headers);
      headers.set("Range", `bytes=${start}-${start + 2097151}`);
      request = new Request(request, {headers});
    }
  }
  return request;
}
const ALLOWED_DRIVE_HOSTS = new Set(["2ten.dpdns.org", "tetth5.gaxin488.workers.dev"]);
// Internal, bounded metadata cache; do not use default catalog runtime values.
const durationCache=new Map();
async function accountDrive(request,env,response,id,creds=env,ctx=null){
  if(ledgerMode(env)==="observe"&&ctx?.waitUntil){
    ctx.waitUntil(accountDrive(request,env,response,id,creds).catch(()=>{}));return response;
  }
  if(ledgerMode(env)==="off"||request.method!=="GET"||![200,206].includes(response.status)||!id)return response;
  let metadata={asset:id};
  try {
    const now=Date.now();
    const key=new Request("https://cache.cinezero.internal/duration-v1/"+id);
    let entry=durationCache.get(id);
    if(!entry||entry.expires<=now){
      const hit=typeof caches!=="undefined"&&caches.default?await caches.default.match(key):null;
      if(hit)entry={value:await hit.json(),expires:now+300000};
      else {
        const data=await driveTest.getMetadata(creds,id,{account:"default",fields:"size,videoMediaMetadata(durationMillis)"});
        const total=Number(data.size),durationSeconds=Number(data.videoMediaMetadata?.durationMillis)/1000;
        const value=Number.isSafeInteger(total)&&total>0&&Number.isFinite(durationSeconds)&&durationSeconds>=1&&durationSeconds<=86400?{total,durationSeconds}:{};
        entry={value,expires:now+300000};
        if(typeof caches!=="undefined"&&caches.default)await caches.default.put(key,Response.json(value,{headers:{"cache-control":"public,max-age=300"}}));
      }
      if(durationCache.size>=128)durationCache.delete(durationCache.keys().next().value);
      durationCache.set(id,entry);
    }
    metadata={asset:id,...entry.value};
  }catch{
    // Metadata failure remains observation only; not a media failure.
    if(durationCache.size>=128)durationCache.delete(durationCache.keys().next().value);
    durationCache.set(id,{value:{},expires:Date.now()+60000});
  }
  return accountMedia(request,env,response,metadata);
}
async function nativeDriveMedia(request, env, url, ctx) {
  if (env.NATIVE_DRIVE_ENABLED !== "1" || !ALLOWED_DRIVE_HOSTS.has(url.hostname) || !env.DB) return json({error:"not_found"},404);
  if (!["GET","HEAD"].includes(request.method)) return json({error:"method_not_allowed"},405,{allow:"GET, HEAD"});
  const match=url.pathname.match(/^\/api\/native-drive\/([a-z0-9-]+)\.mp4$/);
  const slug=match?.[1];
  if (!slug) return json({error:"not_found"},404);
  const m=await env.DB.prepare("SELECT video_url FROM movies WHERE slug=? AND status='published' AND type='movie' LIMIT 1").bind(slug).first();
  const idMatch = String(m?.video_url || "").match(/^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,})\/preview$/);
  const id = idMatch?.[1] || (Object.hasOwn(NATIVE_DRIVE_FILES, slug) ? NATIVE_DRIVE_FILES[slug] : "");
  if (!id) return json({error:"not_found"},404);
  const boundedReq = boundVideoRange(request);
  const rangeKey = boundedReq.headers.get("Range") || "";
  const canCache = request.method === "GET" && /^bytes=\d+-\d+$/.test(rangeKey) && typeof caches !== "undefined" && caches.default;
  const cacheReq = canCache ? new Request(`https://cache.cinezero.internal/drive/${id}?r=${encodeURIComponent(rangeKey)}`) : null;
  if (cacheReq) {
    const hit = await caches.default.match(cacheReq);
    if (hit) return accountDrive(request,env,hit,id,env,ctx);
  }
  const res = await driveTest.stream(boundedReq, env, id);
  if (cacheReq && res.status === 206) {
    const len = Number(res.headers.get("content-length") || 0);
    if (len > 0 && len <= 2200000) {
      const cacheHeaders = new Headers(res.headers);
      cacheHeaders.set("cache-control", "public, max-age=3600");
      const toCache = new Response(res.clone().body, { status: 206, headers: cacheHeaders });
      if (ctx?.waitUntil) ctx.waitUntil(caches.default.put(cacheReq, toCache));
    }
  }
  return accountDrive(request,env,res,id,env,ctx);
}

// Verified link-public browser renditions, fixed to published existing episodes.
const YOSUGA_DRIVE_FILES = Object.freeze({
  "2": "1Dr8OzO2IY41ZJjDA5WEfL_MW2uZ-wJPZ",
  "3": "15SG_OYf3YP1QTP8iCsRS-VgB9oUR7iLb",
  "4": "1sdlFJKc1RUk9cXD589XbXylEEPReK56N",
  "5": "1HCA7gqamjj03r4l9wwnvJ82AQbXDAPFN",
  "6": "1GVChCutY5nZ5htQtcQrnhhQUnHnvIgX-",
  "7": "1hzsENau_95oOBqfGBLHildMKrpi8KOP2",
  "8": "1sT88MWYIz_Jhkox-_7WWCkX6M4N-mLvJ",
  "9": "1eJX9CBzqIjGim9DiaAMj00wzB3P4Kltq",
  "10": "1krxDNe5WIG8vvz8WptJ8X3geekydQjuK",
  "11": "1HHpCLcA8yRrcOyNaZLxw80EOT6v1Zce6",
  "12": "1wgNO4cJHtC0q32cBD6YJMaWnG_BrNHsi"
});
async function nativeSeriesMedia(request, env, url,ctx) {
  if (env.NATIVE_DRIVE_ENABLED !== "1" || url.hostname !== "2ten.dpdns.org" || !env.DB) return json({error:"not_found"},404);
  if (!["GET","HEAD"].includes(request.method)) return json({error:"method_not_allowed"},405,{allow:"GET, HEAD"});
  const match = /^\/api\/native-series\/yosuga-no-sora\/([2-9]|1[0-2])\.mp4$/.exec(url.pathname);
  if (!match || !Object.hasOwn(YOSUGA_DRIVE_FILES,match[1])) return json({error:"not_found"},404);
  const row = await env.DB.prepare("SELECT e.id FROM episodes e INNER JOIN movies m ON m.id=e.movie_id WHERE m.slug='yosuga-no-sora' AND m.status='published' AND m.type='series' AND e.status='published' AND e.season_number=1 AND e.episode_number=? LIMIT 1").bind(Number(match[1])).first();
  if (!row) return json({error:"not_found"},404);
  const creds={DRIVE_PUBLIC_API_KEY:env.DRIVE_PUBLIC_API_KEY};
  const id=YOSUGA_DRIVE_FILES[match[1]];
  return accountDrive(request,env,await driveTest.stream(boundVideoRange(request),creds,id),id,creds,ctx);
}

async function handleApi(request, env, ctx, url) {
  if (url.pathname.startsWith("/api/native-hls/")) return handleNativeHls(request, env, url, ctx);
  if (url.pathname.startsWith("/api/native-series/")) return nativeSeriesMedia(request, env, url,ctx);
  if (url.pathname.startsWith("/api/native-drive/")) return nativeDriveMedia(request,env,url,ctx);
  const method = request.method.toUpperCase();
  if (url.pathname === '/api/movies' && method === 'GET') return listMovies(env, url, ctx);
  const characterMappingMatch = url.pathname.match(/^\/api\/movies\/([^/]+)\/character-mapping$/);
  if (characterMappingMatch && method === 'GET') {
    return getCharacterMapping(env, decodeURIComponent(characterMappingMatch[1]), url);
  }
  const subtitleMatch = url.pathname.match(/^\/api\/movies\/([^/]+)\/subtitles$/);
  if (subtitleMatch && method === 'GET') return listSubtitles(env, decodeURIComponent(subtitleMatch[1]), url);
  if (url.pathname.startsWith('/api/movies/') && method === 'GET') return getMovie(env, decodeURIComponent(url.pathname.slice('/api/movies/'.length)));
  if (url.pathname === '/api/view' && method === 'POST') return recordView(request, env, ctx);


  if (url.pathname.startsWith('/api/admin/')) {
    const authResult = await authorize(request, env);
    if (authResult.denied) return authResult.denied;
    const actor = authResult.actor;
    if (url.pathname === '/api/admin/me' && method === 'GET') {
      return json({ ok: true, email: actor.email, role: actor.role, auth: actor.auth, can_manage_admins: actor.canManageAdmins });
    }
    if (url.pathname === '/api/admin/r2-multipart') return handleR2Multipart(request, env, url);
    if (url.pathname === '/api/admin/storage' && method === 'GET') return adminStorage(env, url);
    if (!env.DB) return json({ error: 'D1 chưa được cấu hình. Hãy dùng wrangler.full.jsonc.' }, 503);
    if (url.pathname === '/api/admin/users' && method === 'GET') {
      if (!actor.canManageAdmins) return json({ error: 'Chỉ chủ sở hữu mới được quản lý Gmail admin.' }, 403);
      return adminListUsers(env);
    }
    if (url.pathname === '/api/admin/users' && method === 'POST') {
      if (!actor.canManageAdmins) return json({ error: 'Chỉ chủ sở hữu mới được cấp quyền Gmail admin.' }, 403);
      return adminAddUser(request, env, actor);
    }
    const adminUserMatch = url.pathname.match(/^\/api\/admin\/users\/([^/]+)$/);
    if (adminUserMatch && method === 'DELETE') {
      if (!actor.canManageAdmins) return json({ error: 'Chỉ chủ sở hữu mới được thu hồi quyền Gmail admin.' }, 403);
      return adminRemoveUser(env, decodeURIComponent(adminUserMatch[1]));
    }
    if (url.pathname === '/api/admin/movies' && method === 'GET') return adminListMovies(env, url);
    if (url.pathname === '/api/admin/movies' && method === 'POST') return createMovie(request, env, ctx);
    if (url.pathname === '/api/admin/subtitles' && method === 'POST') return registerSubtitle(request, env);
    if (url.pathname === '/api/admin/subtitles' && method === 'GET') return adminListSubtitles(env, url);
    const subtitleIdMatch = url.pathname.match(/^\/api\/admin\/subtitles\/(\d+)$/);
    if (subtitleIdMatch && method === 'DELETE') return deleteSubtitle(env, Number(subtitleIdMatch[1]));
    const match = url.pathname.match(/^\/api\/admin\/movies\/(\d+)$/);
    if (match && method === 'PUT') return updateMovie(request, env, Number(match[1]), ctx);
    if (match && method === 'DELETE') return deleteMovie(env, Number(match[1]), ctx);
    if (url.pathname.startsWith('/api/admin/assets/') && method === 'PUT') return uploadSmallAsset(request, env, decodeURIComponent(url.pathname.slice('/api/admin/assets/'.length)));
  }
  return json({ error: 'not_found' }, 404);
}

async function handleR2Multipart(request, env, url) {
  if (!env.VIDEO_BUCKET) return json({ error: 'R2 chưa được cấu hình' }, 503);

  const key = String(url.searchParams.get('key') || '').trim();
  const uploadId = String(url.searchParams.get('upload_id') || '').trim();
  if (!key || key.includes('..') || key.startsWith('/') || key.length > 1024) return json({ error: 'invalid_key' }, 400);

  if (request.method === 'POST' && url.searchParams.get('action') === 'create') {
    const upload = await env.VIDEO_BUCKET.createMultipartUpload(key, {
      httpMetadata: {
        contentType: 'video/mp4',
        cacheControl: 'public, max-age=31536000, immutable'
      }
    });
    return json({ ok: true, key, upload_id: upload.uploadId }, 201);
  }

  if (!uploadId) return json({ error: 'upload_id_required' }, 400);
  const upload = env.VIDEO_BUCKET.resumeMultipartUpload(key, uploadId);

  if (request.method === 'PUT') {
    const partNumber = Number(url.searchParams.get('part_number') || 0);
    const length = Number(request.headers.get('content-length') || 0);
    const maxPartBytes = 90 * 1024 * 1024;
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > 10000) return json({ error: 'invalid_part_number' }, 400);
    if (!length || length > maxPartBytes || !request.body) return json({ error: 'invalid_part_size', max_bytes: maxPartBytes }, 413);
    const part = await upload.uploadPart(partNumber, request.body);
    return json({ ok: true, part_number: part.partNumber, etag: part.etag }, 201);
  }

  if (request.method === 'POST' && url.searchParams.get('action') === 'complete') {
    const body = await readJson(request);
    const parts = Array.isArray(body.parts)
      ? body.parts.map(part => ({ partNumber: Number(part.part_number ?? part.partNumber), etag: String(part.etag || '') }))
      : [];
    if (!parts.length || parts.some(part => !Number.isInteger(part.partNumber) || part.partNumber < 1 || !part.etag)) return json({ error: 'invalid_parts' }, 400);
    const object = await upload.complete(parts);
    return json({ ok: true, key, upload_id: uploadId, etag: object.etag, size: object.size });
  }

  if (request.method === 'DELETE') {
    await upload.abort();
    return json({ ok: true, aborted: true });
  }

  return json({ error: 'method_not_allowed' }, 405, { allow: 'POST, PUT, DELETE' });
}

let cfAccessCertsCache = { domain: '', expiresAt: 0, keys: [] };

function readCookie(request, name) {
  const cookieHeader = request.headers.get('cookie') || '';
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 0) continue;
    if (part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return '';
}

function base64UrlToUint8Array(input) {
  const padded = String(input || '').replace(/-/g, '+').replace(/_/g, '/').padEnd(Math.ceil(String(input || '').length / 4) * 4, '=');
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function getAccessPublicKeys(teamDomain) {
  const now = Date.now();
  if (cfAccessCertsCache.domain === teamDomain && cfAccessCertsCache.expiresAt > now && cfAccessCertsCache.keys.length) {
    return cfAccessCertsCache.keys;
  }
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, { cf: { cacheTtl: 600 } });
  if (!res.ok) throw new Error(`access_certs_${res.status}`);
  const data = await res.json();
  const keys = Array.isArray(data.keys) ? data.keys : [];
  cfAccessCertsCache = { domain: teamDomain, expiresAt: now + 10 * 60 * 1000, keys };
  return keys;
}

async function verifyCloudflareAccessJwt(token, env) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const teamDomain = String(env.CF_ACCESS_TEAM_DOMAIN || 'weathered-butterfly-a876.cloudflareaccess.com').trim().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  const expectedAud = String(env.CF_ACCESS_AUD || '').trim();
  let header, payload;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToUint8Array(parts[1])));
  } catch {
    return null;
  }
  if (header?.alg !== 'RS256' || !header?.kid) return null;
  const nowSec = Math.floor(Date.now() / 1000);
  if (!payload?.exp || nowSec >= Number(payload.exp)) return null;
  if (payload.iss !== `https://${teamDomain}`) return null;
  if (expectedAud) {
    const audList = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audList.includes(expectedAud)) return null;
  }
  const keys = await getAccessPublicKeys(teamDomain);
  const jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) return null;
  const cryptoKey = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const signature = base64UrlToUint8Array(parts[2]);
  const signingInput = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const valid = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', cryptoKey, signature, signingInput);
  if (!valid) return null;
  const email = String(payload.email || '').trim().toLowerCase();
  return email ? { email, payload } : null;
}

function primaryOwnerEmail(env) {
  return String(env.ADMIN_OWNER_EMAIL || 'gaxin488@gmail.com').trim().toLowerCase();
}

async function authorize(request, env) {
  const ownerEmail = primaryOwnerEmail(env);
  const authHeader = request.headers.get('authorization') || '';
  if (env.ADMIN_TOKEN && authHeader === `Bearer ${env.ADMIN_TOKEN}`) {
    return { actor: { email: ownerEmail, role: 'owner', auth: 'token', canManageAdmins: true }, denied: null };
  }
  if (env.VPS_SYNC_TOKEN && authHeader === `Bearer ${env.VPS_SYNC_TOKEN}`) {
    return { actor: { email: ownerEmail, role: 'owner', auth: 'token', canManageAdmins: false }, denied: null };
  }
  const jwt = request.headers.get('cf-access-jwt-assertion') || readCookie(request, 'CF_Authorization');
  if (jwt) {
    try {
      const verified = await verifyCloudflareAccessJwt(jwt, env);
      if (verified?.email) {
        if (verified.email === ownerEmail) {
          return { actor: { email: verified.email, role: 'owner', auth: 'access', canManageAdmins: true }, denied: null };
        }
        if (env.DB) {
          try {
            const row = await env.DB.prepare('SELECT email, role FROM admin_users WHERE lower(email)=? LIMIT 1').bind(verified.email).first();
            if (row) {
              const role = row.role === 'owner' ? 'owner' : 'editor';
              return { actor: { email: verified.email, role, auth: 'access', canManageAdmins: role === 'owner' }, denied: null };
            }
          } catch (err) {
            console.warn('admin_users lookup failed:', err?.message || err);
          }
        }
        return { actor: null, denied: json({ error: 'forbidden', message: `Gmail ${verified.email} chưa được cấp quyền quản trị.` }, 403) };
      }
    } catch (err) {
      console.warn('Cloudflare Access JWT verify failed:', err?.message || err);
    }
  }
  if (!env.ADMIN_TOKEN && !env.CF_ACCESS_AUD) {
    return { actor: null, denied: json({ error: 'ADMIN_TOKEN hoặc Cloudflare Access chưa được thiết lập.' }, 503) };
  }
  return { actor: null, denied: json({ error: 'unauthorized' }, 401) };
}

async function ensureAdminUsersTable(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS admin_users (
    email TEXT PRIMARY KEY,
    role TEXT NOT NULL DEFAULT 'editor' CHECK (role IN ('owner', 'editor')),
    added_by TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  )`).run();
}

async function adminListUsers(env) {
  await ensureAdminUsersTable(env);
  const owner = primaryOwnerEmail(env);
  const result = await env.DB.prepare('SELECT email, role, added_by, created_at FROM admin_users ORDER BY role DESC, created_at ASC').all();
  const rows = result.results || [];
  const hasOwner = rows.some(r => String(r.email || '').toLowerCase() === owner);
  const users = hasOwner ? rows : [{ email: owner, role: 'owner', added_by: 'system', created_at: '' }, ...rows];
  return json({ owner_email: owner, users });
}

async function adminAddUser(request, env, actor) {
  await ensureAdminUsersTable(env);
  const body = await readJson(request);
  const email = String(body.email || '').trim().toLowerCase();
  const role = body.role === 'owner' ? 'owner' : 'editor';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) {
    return json({ error: 'Email không hợp lệ.' }, 400);
  }
  await env.DB.prepare(`INSERT INTO admin_users(email, role, added_by, created_at) VALUES(?, ?, ?, datetime('now'))
    ON CONFLICT(email) DO UPDATE SET role=excluded.role, added_by=excluded.added_by`).bind(email, role, actor.email).run();
  return json({ ok: true, email, role }, 201);
}

async function adminRemoveUser(env, rawEmail) {
  await ensureAdminUsersTable(env);
  const email = String(rawEmail || '').trim().toLowerCase();
  if (!email) return json({ error: 'Email không hợp lệ.' }, 400);
  if (email === primaryOwnerEmail(env)) {
    return json({ error: 'Không thể thu hồi quyền của chủ sở hữu chính.' }, 400);
  }
  await env.DB.prepare('DELETE FROM admin_users WHERE lower(email)=?').bind(email).run();
  return json({ ok: true, email });
}

async function fallbackMovies(env) {
  const response = await env.ASSETS.fetch(new Request('https://assets.local/data/movies.json'));
  return response.json();
}

// Keep the original source references in D1 and authenticated admin APIs.
// Public catalog responses expose only the existing same-origin playback URLs.
function protectPublicSources(row, env, parentSlug = '') {
  if (env.MEDIA_HOTLINK_MODE !== 'enforce' || !row) return row;
  const slug=String(parentSlug || row.slug || "");
  if (!/^[a-z0-9-]+$/i.test(slug)) return row;
  const episode=parentSlug ? Number(row.episode_number)||0 : 0;
  const proxyPath=`/api/native-hls/${slug}${episode>0?`/${episode}`:""}/index.m3u8`;
  const copy={...row};
  const driveHls = value => /^(?:drive-hls(?:-folder)?:\/\/|https:\/\/drive\.google\.com\/)/i.test(String(value||""));
  if (driveHls(copy.hls_url)) copy.hls_url=proxyPath;
  if (/^(?:drive-hls(?:-folder)?:\/\/|https:\/\/drive\.google\.com\/drive\/)/i.test(String(copy.video_url||""))) copy.video_url=proxyPath;
  else if (!parentSlug && copy.type==="movie" && /^https:\/\/drive\.google\.com\/file\/d\/[A-Za-z0-9_-]{10,}\/preview$/.test(String(copy.video_url||""))) copy.video_url=`/api/native-drive/${slug}.mp4`;
  // The Telegram backend was retired from the viewer; retain its D1/admin value.
  if (Object.hasOwn(copy,"telegram_url")) copy.telegram_url=null;
  return copy;
}

function moviesCacheRequest(type, env = {}) {
  const norm = type && type !== 'all' ? type : 'all';
  return new Request(`https://cache.cinezero.internal/api/movies?type=${encodeURIComponent(norm)}${env.MEDIA_HOTLINK_MODE==="enforce"?"&sources=proxy-v1":""}`);
}

function purgeMoviesCache(ctx) {
  if (typeof caches === 'undefined' || !caches.default) return;
  const tasks = ['all', 'movie', 'series'].flatMap(t => [moviesCacheRequest(t),moviesCacheRequest(t,{MEDIA_HOTLINK_MODE:'enforce'})]).map(key => caches.default.delete(key).catch(() => false));
  if (ctx?.waitUntil) ctx.waitUntil(Promise.all(tasks));
}

async function listMovies(env, url, ctx) {
  if (!env.DB) {
    let data = await fallbackMovies(env);
    const q = (url.searchParams.get('q') || '').trim().toLowerCase();
    const type = url.searchParams.get('type');
    if (q) data = data.filter(m => [m.title, m.original_title, m.country, ...(m.genres || [])].join(' ').toLowerCase().includes(q));
    if (type && type !== 'all') data = data.filter(m => m.type === type);
    return json({ movies: data.map(m=>protectPublicSources(m,env)), source: 'sample' }, 200, { 'cache-control': 'public, max-age=60' });
  }
  const q = (url.searchParams.get('q') || '').trim();
  const type = url.searchParams.get('type');
  const cacheReq = !q && typeof caches !== 'undefined' && caches.default ? moviesCacheRequest(type,env) : null;
  if (cacheReq) {
    const cached = await caches.default.match(cacheReq);
    if (cached) {
      const hitHeaders = new Headers(cached.headers);
      hitHeaders.set('x-movies-cache', 'HIT');
      return new Response(cached.body, { status: cached.status, headers: hitHeaders });
    }
  }
  const params = []; const where = ["m.status = 'published'"];
  if (q) { where.push('(m.title LIKE ? OR m.original_title LIKE ? OR m.description LIKE ?)'); params.push(`%${q}%`, `%${q}%`, `%${q}%`); }
  if (type && type !== 'all') { where.push('m.type = ?'); params.push(type); }
  const sql = `SELECT m.*, gmap.genres AS genres, COALESCE(ep.episode_count, 0) AS episode_count
    FROM movies m
    LEFT JOIN (SELECT mg.movie_id, GROUP_CONCAT(g.name, '||') AS genres FROM movie_genres mg JOIN genres g ON g.id=mg.genre_id GROUP BY mg.movie_id) gmap ON gmap.movie_id=m.id
    LEFT JOIN (SELECT movie_id, COUNT(*) AS episode_count FROM episodes WHERE status='published' GROUP BY movie_id) ep ON ep.movie_id=m.id
    WHERE ${where.join(' AND ')} ORDER BY m.featured DESC, m.updated_at DESC`;
  const result = await env.DB.prepare(sql).bind(...params).all();
  const res = json({ movies: (result.results || []).map(m=>protectPublicSources(m,env)), source: 'd1' }, 200, {
    'cache-control': q ? 'public, max-age=30' : 'public, max-age=60, s-maxage=300',
    'x-movies-cache': cacheReq ? 'MISS' : 'BYPASS'
  });
  if (cacheReq && ctx?.waitUntil) {
    ctx.waitUntil(caches.default.put(cacheReq, res.clone()));
  }
  return res;
}

async function getMovie(env, slug) {
  if (!env.DB) {
    const data = await fallbackMovies(env); const movie = data.find(m => m.slug === slug);
    return movie ? json({ ...protectPublicSources(movie,env), character_mapping_url: characterMappingUrl(slug) }) : json({ error: 'movie_not_found' }, 404);
  }
  const movie = await env.DB.prepare(`SELECT m.*, (SELECT GROUP_CONCAT(g.name, '||') FROM movie_genres mg JOIN genres g ON g.id=mg.genre_id WHERE mg.movie_id=m.id) AS genres FROM movies m WHERE m.slug=? AND m.status='published'`).bind(slug).first();
  if (!movie) return json({ error: 'movie_not_found' }, 404);
  let episodes;
  try {
    episodes = await env.DB.prepare(`SELECT id, season_number, episode_number, title, duration_minutes, video_key, video_url, hls_url FROM episodes WHERE movie_id=? AND status='published' ORDER BY season_number, episode_number`).bind(movie.id).all();
  } catch {
    episodes = await env.DB.prepare(`SELECT id, season_number, episode_number, title, duration_minutes, video_key, video_url FROM episodes WHERE movie_id=? AND status='published' ORDER BY season_number, episode_number`).bind(movie.id).all();
  }
  const playableEpisodes = (episodes.results || []).map(ep => {
    const n=Number(ep.episode_number);
    const drive=slug === 'yosuga-no-sora' && env.NATIVE_DRIVE_ENABLED === "1" && env.DRIVE_PUBLIC_API_KEY &&
      Number(ep.season_number) === 1 && Object.hasOwn(YOSUGA_DRIVE_FILES,n) ? YOSUGA_DRIVE_FILES[n] : null;
    if (!drive) return ep;
    return { ...ep, video_key:null, video_url:`/api/native-series/yosuga-no-sora/${n}.mp4` };
  });
  return json({ ...protectPublicSources(movie,env), character_mapping_url: characterMappingUrl(slug), episodes: playableEpisodes.map(ep=>protectPublicSources(ep,env,slug)) });
}

async function getCharacterMapping(env, slug, url) {
  if (!env.ASSETS) return json({ error: 'character_mapping_unavailable' }, 503);
  const assetPath = `/data/character-mappings/${encodeURIComponent(slug)}.json`;
  const response = await env.ASSETS.fetch(new Request(`https://assets.local${assetPath}`));
  if (!response.ok || !String(response.headers.get('content-type') || '').includes('application/json')) {
    return json({ error: 'character_mapping_not_found' }, 404);
  }
  let payload;
  try {
    payload = await response.json();
  } catch {
    return json({ error: 'character_mapping_invalid' }, 502);
  }
  const episodeNumber = Number(url.searchParams.get('episode') || 0);
  const episodeKey = episodeNumber > 0 ? String(episodeNumber).padStart(2, '0') : '';
  const selectedEpisode = episodeKey ? (payload.episodes || {})[episodeKey] : null;
  const { episodes: _episodes, ...base } = payload;
  return json({
    ...base,
    episode: selectedEpisode || null,
    requested_episode: episodeNumber || null,
    source: 'assets'
  }, 200, { 'cache-control': 'public, max-age=60' });
}

async function listSubtitles(env, slug, url) {
  if (!env.DB) return json({ subtitles: [], character_mapping_url: characterMappingUrl(slug), source: 'sample' }, 200, { 'cache-control': 'public, max-age=60' });
  const episodeNumber = Number(url.searchParams.get('episode') || 0);
  const params = [slug];
  const episodeFilter = episodeNumber > 0
    ? ` AND (s.episode_id IS NULL OR s.episode_id=(SELECT e.id FROM episodes e WHERE e.movie_id=m.id AND e.season_number=1 AND e.episode_number=?))`
    : '';
  if (episodeNumber > 0) params.push(episodeNumber);
  const result = await env.DB.prepare(`SELECT s.id,s.language_code,s.label,s.r2_key,s.episode_id
    FROM subtitles s JOIN movies m ON m.id=s.movie_id
    WHERE m.slug=? AND m.status='published'${episodeFilter}
    ORDER BY s.episode_id IS NOT NULL, s.language_code, s.id`).bind(...params).all();
  const rows = result.results || [];
  const present = env.VIDEO_BUCKET ? (await Promise.all(rows.map(async row =>
    row.r2_key && await env.VIDEO_BUCKET.head(row.r2_key) ? row : null
  ))).filter(Boolean) : [];
  const subtitles = present.map(row => ({
    ...row,
    kind: 'subtitles',
    format: 'vtt',
    url: mediaUrl(row.r2_key)
  }));
  return json({ subtitles, character_mapping_url: characterMappingUrl(slug), source: 'd1' }, 200, { 'cache-control': 'public, max-age=30' });
}

async function recordView(request, env, ctx) {
  if (!env.DB) return json({ ok: true, stored: false });
  const body = await readJson(request); const slug = String(body.slug || '').slice(0, 180);
  if (!slug) return json({ error: 'slug_required' }, 400);
  ctx.waitUntil(env.DB.prepare(`INSERT INTO view_events(movie_id, viewed_at) SELECT id, datetime('now') FROM movies WHERE slug=?`).bind(slug).run());
  return json({ ok: true, stored: true }, 202);
}

async function adminListMovies(env, url) {
  if (url?.searchParams?.get('lite') === '1') {
    const result = await env.DB.prepare(`SELECT id, slug, video_url FROM movies ORDER BY id DESC`).all();
    return json({ movies: result.results || [] });
  }
  const result = await env.DB.prepare(`SELECT m.*, gmap.genres AS genres
    FROM movies m
    LEFT JOIN (SELECT mg.movie_id, GROUP_CONCAT(g.name, '||') AS genres FROM movie_genres mg JOIN genres g ON g.id=mg.genre_id GROUP BY mg.movie_id) gmap ON gmap.movie_id=m.id
    ORDER BY m.updated_at DESC`).all();
  return json({ movies: result.results || [] });
}

async function adminListSubtitles(env, url) {
  const movieId = Number(url.searchParams.get('movie_id') || 0);
  const loadAll = url.searchParams.get('all') === '1';
  const query = movieId
    ? env.DB.prepare(`SELECT s.id,s.movie_id,s.episode_id,s.language_code,s.label,s.r2_key,m.title
      FROM subtitles s JOIN movies m ON m.id=s.movie_id WHERE s.movie_id=? ORDER BY s.id DESC`).bind(movieId)
    : loadAll
      ? env.DB.prepare(`SELECT s.id,s.movie_id,s.episode_id,s.language_code,s.label,s.r2_key
        FROM subtitles s ORDER BY s.id DESC`)
      : env.DB.prepare(`SELECT s.id,s.movie_id,s.episode_id,s.language_code,s.label,s.r2_key,m.title
        FROM subtitles s JOIN movies m ON m.id=s.movie_id ORDER BY s.id DESC LIMIT 200`);
  const result = await query.all();
  return json({ subtitles: result.results || [] });
}

async function registerSubtitle(request, env) {
  const b = await readJson(request);
  const movieId = await resolveMovieId(env, b);
  const episodeId = emptyInt(b.episode_id);
  const language = String(b.language_code || '').trim().slice(0, 20);
  const label = String(b.label || language || 'Phụ đề').trim().slice(0, 100);
  const key = emptyNull(b.r2_key);
  if (!movieId || !language || !key || key.includes('..') || key.startsWith('/')) return json({ error: 'movie_id/slug, language_code và r2_key là bắt buộc' }, 400);
  const movie = await env.DB.prepare('SELECT id FROM movies WHERE id=?').bind(movieId).first();
  if (!movie) return json({ error: 'movie_not_found' }, 404);
  if (episodeId) {
    const episode = await env.DB.prepare('SELECT id FROM episodes WHERE id=? AND movie_id=?').bind(episodeId, movieId).first();
    if (!episode) return json({ error: 'episode_not_found' }, 404);
  }
  const result = await env.DB.prepare(`INSERT INTO subtitles(movie_id,episode_id,language_code,label,r2_key) VALUES(?,?,?,?,?)`).bind(movieId, episodeId, language, label, key).run();
  return json({ ok: true, id: result.meta.last_row_id, url: mediaUrl(key) }, 201);
}

async function deleteSubtitle(env, id) {
  await env.DB.prepare('DELETE FROM subtitles WHERE id=?').bind(id).run();
  return json({ ok: true });
}

async function resolveMovieId(env, body) {
  const id = emptyInt(body.movie_id);
  if (id) return id;
  const slug = String(body.slug || '').trim().slice(0, 180);
  if (!slug) return 0;
  const movie = await env.DB.prepare('SELECT id FROM movies WHERE slug=?').bind(slug).first();
  return movie ? Number(movie.id) : 0;
}

async function ensureHlsColumn(env) {
  if (!env.DB) return;
  try { await env.DB.prepare('ALTER TABLE movies ADD COLUMN hls_url TEXT').run(); } catch {}
}

async function createMovie(request, env, ctx) {
  const b = normalizeMovie(await readJson(request));
  if (!b.title || !b.slug || !b.description) return json({ error: 'title, slug và description là bắt buộc' }, 400);
  await ensureHlsColumn(env);
  const result = await env.DB.prepare(`INSERT INTO movies(slug,title,original_title,type,description,release_year,duration_minutes,status,quality,age_rating,country,poster_url,backdrop_url,video_key,video_url,telegram_url,hls_url,featured,tags,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'),datetime('now'))`).bind(
    b.slug,b.title,b.original_title,b.type,b.description,b.release_year,b.duration_minutes,b.status,b.quality,b.age_rating,b.country,b.poster_url,b.backdrop_url,b.video_key,b.video_url,b.telegram_url,b.hls_url,b.featured,b.tags
  ).run();
  await syncGenres(env, Number(result.meta.last_row_id), b.genres);
  purgeMoviesCache(ctx);
  return json({ ok: true, id: result.meta.last_row_id }, 201);
}

async function updateMovie(request, env, id, ctx) {
  const b = normalizeMovie(await readJson(request));
  await ensureHlsColumn(env);
  await env.DB.prepare(`UPDATE movies SET slug=?,title=?,original_title=?,type=?,description=?,release_year=?,duration_minutes=?,status=?,quality=?,age_rating=?,country=?,poster_url=?,backdrop_url=?,video_key=?,video_url=?,telegram_url=?,hls_url=?,featured=?,tags=?,updated_at=datetime('now') WHERE id=?`).bind(
    b.slug,b.title,b.original_title,b.type,b.description,b.release_year,b.duration_minutes,b.status,b.quality,b.age_rating,b.country,b.poster_url,b.backdrop_url,b.video_key,b.video_url,b.telegram_url,b.hls_url,b.featured,b.tags,id
  ).run();
  await syncGenres(env, id, b.genres);
  purgeMoviesCache(ctx);
  return json({ ok: true });
}

async function deleteMovie(env, id, ctx) {
  await env.DB.batch([
    env.DB.prepare('DELETE FROM movie_genres WHERE movie_id=?').bind(id),
    env.DB.prepare('DELETE FROM episodes WHERE movie_id=?').bind(id),
    env.DB.prepare('DELETE FROM movies WHERE id=?').bind(id)
  ]);
  purgeMoviesCache(ctx);
  return json({ ok: true });
}

async function syncGenres(env, movieId, genres) {
  await env.DB.prepare('DELETE FROM movie_genres WHERE movie_id=?').bind(movieId).run();
  for (const name of genres.slice(0, 12)) {
    await env.DB.prepare('INSERT OR IGNORE INTO genres(name,slug) VALUES(?,?)').bind(name, slugify(name)).run();
    await env.DB.prepare('INSERT OR IGNORE INTO movie_genres(movie_id,genre_id) SELECT ?,id FROM genres WHERE name=?').bind(movieId,name).run();
  }
}

async function uploadSmallAsset(request, env, key) {
  if (!env.VIDEO_BUCKET) return json({ error: 'R2 chưa được cấu hình' }, 503);
  if (!key || key.includes('..') || key.startsWith('/')) return json({ error: 'invalid_key' }, 400);
  const limit = Math.min(Number(env.ADMIN_UPLOAD_LIMIT_MB || 95), 95) * 1024 * 1024;
  const length = Number(request.headers.get('content-length') || 0);
  if (length > limit) return json({ error: 'file_too_large', limit_bytes: limit }, 413);
  const storageLimit = storageLimitBytes(env);
  const currentUsage = await bucketUsage(env.VIDEO_BUCKET);
  const previousObject = await env.VIDEO_BUCKET.head(key);
  const projectedUsage = currentUsage - Number(previousObject?.size || 0) + length;
  if (projectedUsage > storageLimit) {
    return json({ error: 'storage_limit', limit_bytes: storageLimit, current_bytes: currentUsage, projected_bytes: projectedUsage }, 413);
  }
  const isCaption = /\.(vtt|srt)$/i.test(key);
  await env.VIDEO_BUCKET.put(key, request.body, { httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream', cacheControl: isCaption ? 'public, max-age=60' : 'public, max-age=31536000, immutable' } });
  return json({ ok: true, key, url: `/media/${key}` }, 201);
}

async function adminStorage(env, url) {
  if (!env.VIDEO_BUCKET) return json({ error: 'R2 chưa được cấu hình' }, 503);
  const key = String(url.searchParams.get('key') || '').trim();
  const usage = await bucketUsage(env.VIDEO_BUCKET);
  const existing = key ? await env.VIDEO_BUCKET.head(key) : null;
  const currentBytes = Math.max(0, usage - Number(existing?.size || 0));
  const limitBytes = storageLimitBytes(env);
  return json({
    ok: true,
    bytes: currentBytes,
    gb: Number((currentBytes / 1024 ** 3).toFixed(3)),
    limit_bytes: limitBytes,
    limit_gb: Number((limitBytes / 1024 ** 3).toFixed(3)),
    remaining_bytes: Math.max(0, limitBytes - currentBytes),
    key: key || null
  });
}

async function bucketUsage(bucket) {
  let total = 0;
  let cursor;
  do {
    const page = await bucket.list(cursor ? { cursor, limit: 1000 } : { limit: 1000 });
    for (const object of page.objects || []) total += Number(object.size || 0);
    cursor = page.truncated && page.cursor ? page.cursor : null;
  } while (cursor);
  return total;
}

function storageLimitBytes(env) {
  const configuredGb = Number(env.R2_STORAGE_LIMIT_GB || 9);
  const safeGb = Math.min(9, Math.max(0.1, Number.isFinite(configuredGb) ? configuredGb : 9));
  return Math.floor(safeGb * 1024 ** 3);
}

async function serveMedia(request, env, rawKey) {
  if (!env.VIDEO_BUCKET) return json({ error: 'R2 chưa được cấu hình' }, 503);
  const key = rawKey.split('/').map(decodeURIComponent).join('/');
  if (!key || key.includes('..')) return json({ error: 'invalid_key' }, 400);
  const isCaption = /\.(vtt|srt)$/i.test(key);
  // Browsers parse WebVTT more reliably as one complete 200 response.
  // Keep byte-range support for video, where seeking depends on it.
  const object = !isCaption
    ? await env.VIDEO_BUCKET.get(key, { range: request.headers })
    : await env.VIDEO_BUCKET.get(key);
  if (!object) return json({ error: 'media_not_found' }, 404);
  const headers = new Headers(); object.writeHttpMetadata(headers); headers.set('etag', object.httpEtag); headers.set('accept-ranges','bytes');
  headers.set('cache-control', isCaption ? 'no-cache, must-revalidate' : (headers.get('cache-control') || 'public, max-age=86400'));
  if (isCaption) {
    const text = stripSubtitleSpeakerLabels(await object.text());
    headers.set('content-type', key.toLowerCase().endsWith('.vtt') ? 'text/vtt; charset=utf-8' : 'text/plain; charset=utf-8');
    headers.set('content-length', String(new TextEncoder().encode(text).byteLength));
    return new Response(request.method === 'HEAD' ? null : text, { status: 200, headers });
  }
  let status = 200;
  if (!isCaption && object.range && typeof object.range.offset === 'number') {
    status = 206; const end = object.range.offset + object.range.length - 1;
    headers.set('content-range', `bytes ${object.range.offset}-${end}/${object.size}`);
    headers.set('content-length', String(object.range.length));
  } else headers.set('content-length', String(object.size));
  return new Response(request.method === 'HEAD' ? null : object.body, { status, headers });
}

function stripSubtitleSpeakerLabels(value) {
  return String(value || '')
    .replace(/<v\b[^>]*>/gi, '')
    .replace(/<\/v>/gi, '')
    .replace(/^\s*\[[^\]\r\n]{1,120}\]\s*/gm, '');
}

function mediaUrl(key) {
  return `/media/${String(key || '').split('/').map(encodeURIComponent).join('/')}`;
}

function characterMappingUrl(slug) {
  return `/api/movies/${encodeURIComponent(String(slug || ''))}/character-mapping`;
}

function normalizeMovie(b) {
  return {
    slug: String(b.slug || '').trim().slice(0,180), title: String(b.title || '').trim().slice(0,250), original_title: String(b.original_title || '').trim().slice(0,250),
    type: b.type === 'series' ? 'series' : 'movie', description: String(b.description || '').trim().slice(0,5000), release_year: clampInt(b.release_year,1888,2200,2026),
    duration_minutes: clampInt(b.duration_minutes,1,10000,90), status: b.status === 'draft' ? 'draft' : 'published', quality: String(b.quality || 'HD').slice(0,30),
    age_rating: String(b.age_rating || 'T13').slice(0,20), country: String(b.country || 'Việt Nam').slice(0,100), poster_url: String(b.poster_url || '/assets/posters/hanh-trinh-sao-bang.svg').slice(0,1000),
    backdrop_url: String(b.backdrop_url || '/assets/backdrops/hanh-trinh-sao-bang.svg').slice(0,1000), video_key: emptyNull(b.video_key), video_url: emptyNull(b.video_url), telegram_url: emptyNull(b.telegram_url), hls_url: emptyNull(b.hls_url),
    featured: b.featured ? 1 : 0, tags: String(b.tags || '').trim().slice(0,1000), genres: Array.isArray(b.genres) ? b.genres.map(x=>String(x).trim()).filter(Boolean) : []
  };
}
function emptyNull(v){const x=String(v||'').trim();return x?x.slice(0,1000):null}
function clampInt(v,min,max,fallback){const n=Number.parseInt(v,10);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fallback}
function emptyInt(v){const n=Number.parseInt(v,10);return Number.isFinite(n)&&n>0?n:null}
function slugify(v){return String(v).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}
async function readJson(request){try{return await request.json()}catch{return {}}}

