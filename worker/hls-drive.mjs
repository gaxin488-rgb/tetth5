import {accountMedia} from "./viewer-ledger.mjs";
import defaultDrive from "./drive-test.mjs";
import { readViewerSession } from "./media-hotlink-guard.mjs";
import { protectedHls, fileSealingKey, sealFile, openFileInfo, issueGrant, verifyGrant, guardHlsRate } from "./hls-session-tickets.mjs";

const ALLOWED_HLS_HOSTS = new Set(["2ten.dpdns.org", "tetth5.gaxin488.workers.dev"]);
const DRIVE_ID_RE = /^[A-Za-z0-9_-]{10,128}$/;
const HLS_MEDIA_TYPES = [
  "video/mp2t",
  "video/mp4",
  "video/iso.segment",
  "audio/mp4",
  "audio/aac",
  "application/octet-stream",
  "text/plain",
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl"
];
const EXT_MIME = Object.freeze({
  ts: "video/mp2t",
  m4s: "video/iso.segment",
  mp4: "video/mp4",
  m4a: "audio/mp4",
  aac: "audio/aac",
  key: "application/octet-stream",
  m3u8: "application/vnd.apple.mpegurl"
});
const JSON_HEADERS = { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" };
const json = (data, status = 200, headers = {}) =>
  new Response(JSON.stringify(data), { status, headers: { ...JSON_HEADERS, ...headers } });

const enc = new TextEncoder();

export function parseDriveHlsRef(raw) {
  const s = String(raw || "").trim();
  if (!s) return null;
  let m = /^drive-hls:\/\/([A-Za-z0-9_-]{10,128})$/i.exec(s);
  if (m) return { kind: "file", id: m[1] };
  m = /^drive-hls-folder:\/\/([A-Za-z0-9_-]{10,128})$/i.exec(s);
  if (m) return { kind: "folder", id: m[1] };
  m = /^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,128})/i.exec(s);
  if (m) return { kind: "folder", id: m[1] };
  m = /^https:\/\/drive\.google\.com\/file\/d\/([A-Za-z0-9_-]{10,128})(?:\/|$|\?)/i.exec(s);
  if (m) return { kind: "file", id: m[1] };
  return null;
}

async function signingKey(env) {
  const secret = String(
    env.HLS_SIGNING_SECRET ||
    env.HLS_DRIVE_SERVICE_PK ||
    env.DRIVE_SERVICE_PK ||
    env.ADMIN_TOKEN ||
    env.HLS_DRIVE_PUBLIC_API_KEY ||
    env.DRIVE_PUBLIC_API_KEY ||
    "cinezero-hls-default"
  );
  return crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
}

export async function signSegment(env, scopeKey, fileId) {
  const key = await signingKey(env);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`${scopeKey}:${fileId}`)));
  return Array.from(sig.subarray(0, 12), b => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function extFromUri(uri, fallback = "ts") {
  const clean = String(uri || "").split("?")[0].split("#")[0];
  const m = /\.([a-z0-9]{2,5})$/i.exec(clean);
  const ext = m ? m[1].toLowerCase() : fallback;
  return Object.hasOwn(EXT_MIME, ext) ? ext : fallback;
}

async function lookupMovieHlsRef(env, slug, episodeNumber = 0) {
  if (!env.DB) return null;
  if (episodeNumber > 0) {
    try {
      const row = await env.DB.prepare(
        `SELECT e.hls_url, e.video_url FROM episodes e
         INNER JOIN movies m ON m.id=e.movie_id
         WHERE m.slug=? AND m.status='published' AND m.type='series'
           AND e.status='published' AND e.season_number=1 AND e.episode_number=? LIMIT 1`
      ).bind(slug, episodeNumber).first();
      if (!row) return null;
      return parseDriveHlsRef(row.hls_url) || (String(row.video_url || "").startsWith("drive-hls") ? parseDriveHlsRef(row.video_url) : null);
    } catch {
      const row = await env.DB.prepare(
        `SELECT e.video_url FROM episodes e
         INNER JOIN movies m ON m.id=e.movie_id
         WHERE m.slug=? AND m.status='published' AND m.type='series'
           AND e.status='published' AND e.season_number=1 AND e.episode_number=? LIMIT 1`
      ).bind(slug, episodeNumber).first();
      return row && String(row.video_url || "").startsWith("drive-hls") ? parseDriveHlsRef(row.video_url) : null;
    }
  }
  try {
    const row = await env.DB.prepare(
      "SELECT hls_url, video_url FROM movies WHERE slug=? AND status='published' LIMIT 1"
    ).bind(slug).first();
    if (!row) return null;
    return parseDriveHlsRef(row.hls_url) || (String(row.video_url || "").startsWith("drive-hls") ? parseDriveHlsRef(row.video_url) : null);
  } catch {
    const row = await env.DB.prepare(
      "SELECT video_url FROM movies WHERE slug=? AND status='published' LIMIT 1"
    ).bind(slug).first();
    return row && String(row.video_url || "").startsWith("drive-hls") ? parseDriveHlsRef(row.video_url) : null;
  }
}

async function resolveFolderMap(drive, env, folderId) {
  const files = await drive.listFolderFiles(env, folderId, { account: "hls" });
  const map = new Map();
  for (const f of files) {
    if (f?.name && f?.id) map.set(f.name, f.id);
  }
  return map;
}

const clampSegmentDuration=ms=>Number.isFinite(ms)&&ms>=1&&ms<=600000?Math.round(ms):0;
export async function rewritePlaylist(playlistText, { env, scopeKey, segBasePath, folderMap, sealKey = null }) {
  const lines = String(playlistText || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];
  const sealed = new Map();
  let nextIsPlaylist = false, segmentDurationMs=0;
  const byteRangePlaylist=/#EXT-X-BYTERANGE:/i.test(playlistText);

  async function resolveUri(rawUri, defaultExt = "ts", durationMs=0) {
    const trimmed = String(rawUri || "").trim();
    if (!trimmed) return trimmed;
    if (/^https?:\/\//i.test(trimmed) && !sealKey) return trimmed;

    let fileId = "";
    let ext = extFromUri(trimmed, defaultExt);

    const gdriveMatch = /^gdrive:\/\/([A-Za-z0-9_-]{10,128})(?:\.([a-z0-9]{2,5}))?$/i.exec(trimmed);
    if (gdriveMatch) {
      fileId = gdriveMatch[1];
      if (gdriveMatch[2] && Object.hasOwn(EXT_MIME, gdriveMatch[2].toLowerCase())) {
        ext = gdriveMatch[2].toLowerCase();
      }
    } else if (sealKey && /^https?:\/\//i.test(trimmed)) {
      const ref = parseDriveHlsRef(trimmed);
      if (ref?.kind === "file") fileId = ref.id;
      else {
        const u = new URL(trimmed);
        if (u.protocol === "https:" && ["drive.google.com","drive.usercontent.google.com"].includes(u.hostname) && ["/uc","/download"].includes(u.pathname)) fileId = u.searchParams.get("id") || "";
      }
    } else if (folderMap) {
      const cleanName = trimmed.split("?")[0].split("#")[0].split("/").pop();
      if (cleanName && folderMap.has(cleanName)) {
        fileId = folderMap.get(cleanName);
        ext = extFromUri(cleanName, defaultExt);
      }
    }

    if (!fileId || !DRIVE_ID_RE.test(fileId)) {
      if (sealKey) throw Error("unsupported_playlist_uri");
      return trimmed;
    }
    if (sealKey) {
      const k = fileId + "." + ext + ":" + durationMs;
      if (!sealed.has(k)) sealed.set(k, await sealFile(sealKey,scopeKey,fileId,ext,durationMs));
      return `${segBasePath}/v2/${sealed.get(k)}.${ext}`;
    }
    const sig = await signSegment(env, scopeKey, fileId);
    return `${segBasePath}/${encodeURIComponent(fileId)}.${ext}?sig=${sig}`;
  }

  for (const line of lines) {
    const t = line.trim();
    if (!t) {
      out.push(line);
      continue;
    }
    if (t.startsWith("#")) {
      // Rewrite URI="..." in #EXT-X-KEY or #EXT-X-MAP or #EXT-X-MEDIA
      if (/^#EXT-X-STREAM-INF:/i.test(t)) nextIsPlaylist = true;
      const dur=/^#EXTINF:([0-9]+(?:\.[0-9]+)?),/i.exec(t);
      if(dur)segmentDurationMs=clampSegmentDuration(Number(dur[1])*1000);
      if ((sealKey || /^#EXT-X-(?:KEY|MAP|MEDIA|I-FRAME-STREAM-INF):/i.test(t)) && /URI="([^"]+)"/i.test(t)) {
        const defaultExt = /^#EXT-X-(?:SESSION-)?KEY:/i.test(t) ? "key" : (/^#EXT-X-MAP:/i.test(t) ? "mp4" : "m3u8");
        const uriMatch = /URI="([^"]+)"/i.exec(t);
        if (uriMatch) {
          const rewritten = await resolveUri(uriMatch[1], defaultExt);
          out.push(line.replace(uriMatch[0], `URI="${rewritten}"`));
          continue;
        }
      }
      out.push(line);
      continue;
    }
    out.push(await resolveUri(t, nextIsPlaylist ? "m3u8" : "ts",nextIsPlaylist||byteRangePlaylist?0:segmentDurationMs));
    nextIsPlaylist = false; segmentDurationMs=0;
  }
  return out.join("\n");
}

function needsFolderLookup(playlistText) {
  for (const rawLine of String(playlistText || "").split(/\r?\n/)) {
    const t = rawLine.trim();
    if (!t) continue;
    if (t.startsWith("#")) {
      if (/^#EXT-X-(?:KEY|MAP|MEDIA|I-FRAME-STREAM-INF|SESSION-KEY):/i.test(t)) {
        const m = /URI="([^"]+)"/i.exec(t);
        if (m && !/^https?:\/\//i.test(m[1]) && !/^gdrive:\/\//i.test(m[1])) return true;
      }
      continue;
    }
    if (!/^https?:\/\//i.test(t) && !/^gdrive:\/\//i.test(t)) return true;
  }
  return false;
}

function grantPlaylist(canonical, grant) {
  return canonical.replace(/(\/api\/native-hls\/[a-z0-9-]+(?:\/\d+)?\/seg\/v2\/[A-Za-z0-9_-]+\.[a-z0-9]{2,5})(?=["\s]|$)/gi,
    (_, path) => path + "?ticket=" + grant);
}

async function protectedPlaylist(request,env,ctx,drive,{scopeKey,segBasePath,ref},viewer) {
  try {
    const key = typeof caches !== "undefined" && caches.default
      ? new Request(`https://cache.cinezero.internal/hls-m3u8-v2-duration/${scopeKey}/${ref.kind}/${ref.id}`) : null;
    const hit = key ? await caches.default.match(key) : null;
    let canonical;
    if (hit) canonical = await hit.text();
    else {
      let id=ref.kind==="file"?ref.id:"",folderMap=null;
      if(ref.kind==="folder") {
        folderMap=await resolveFolderMap(drive,env,ref.id);
        id=folderMap.get("index.m3u8")||folderMap.get("master.m3u8")||folderMap.get("playlist.m3u8")||
          [...folderMap.entries()].find(([name])=>/\.m3u8$/i.test(name))?.[1]||"";
      }
      if(!id) return json({error:"hls_playlist_not_found"},404);
      const raw=await drive.readText(env,id,{account:"hls"});
      if(!raw.trimStart().startsWith("#EXTM3U")) return json({error:"invalid_hls_playlist"},502);
      if(!folderMap&&needsFolderLookup(raw)) {
        const meta=await drive.getMetadata(env,id,{account:"hls",fields:"id,parents"});
        const parent=Array.isArray(meta?.parents)?meta.parents[0]:"";
        if(parent) folderMap=await resolveFolderMap(drive,env,parent);
      }
      canonical=await rewritePlaylist(raw,{env,scopeKey,segBasePath,folderMap,sealKey:await fileSealingKey(env)});
      if(key&&ctx?.waitUntil) ctx.waitUntil(caches.default.put(key,new Response(canonical,{headers:{"cache-control":"public, max-age=300","content-type":"application/vnd.apple.mpegurl"}})));
    }
    // Generate even on cache hit; personalized playlists are never shared.
    const grant=await issueGrant(env,viewer,scopeKey);
    return new Response(request.method==="HEAD"?null:grantPlaylist(canonical,grant),{headers:{
      "content-type":"application/vnd.apple.mpegurl; charset=utf-8","cache-control":"private, no-store",
      "x-cz-ticket-expires":grant.split(".")[0],
      "x-content-type-options":"nosniff","referrer-policy":"no-referrer","x-robots-tag":"noindex, nofollow"
    }});
  } catch(error) {
    return json({error:"hls_drive_error",reason:error?.message==="unsupported_playlist_uri"?"unsupported_playlist_uri":"fetch_error"},error?.message==="drive_unconfigured"?503:502);
  }
}

function accountSegment(request,env,response,fileId,durationMs,ctx){
  const r=/^bytes \d+-\d+\/(\d+)$/.exec(response.headers.get("content-range")||"");
  const total=r?Number(r[1]):response.status===200?Number(response.headers.get("content-length")):null;
  return accountMedia(request,env,response,{asset:fileId,total,durationSeconds:durationMs/1000},ctx);
}
export function makeHlsHandler(drive = defaultDrive) {
  return async function handleNativeHls(request, env, url, ctx) {
    if (env.NATIVE_DRIVE_ENABLED !== "1" || !ALLOWED_HLS_HOSTS.has(url.hostname)) {
      return json({ error: "not_found" }, 404);
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return json({ error: "method_not_allowed" }, 405, { allow: "GET, HEAD" });
    }

    const secure = protectedHls(env);
    const viewer = secure ? await readViewerSession(request,env,url) : null;
    if (secure && !viewer) return json({error:"viewer_required"},403);
    const v2Match = /^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/seg\/v2\/([A-Za-z0-9_-]{1,300})\.([a-z0-9]{2,5})$/i.exec(url.pathname);
    // 1. Segment endpoint: /api/native-hls/<slug>/seg/<fileId>.<ext>?sig=...
    //    or series:        /api/native-hls/<slug>/<ep>/seg/<fileId>.<ext>?sig=...
    const segMatch = /^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/seg\/([A-Za-z0-9_-]{10,128})\.([a-z0-9]{2,5})$/i.exec(url.pathname);
    if (segMatch || v2Match) {
      const match = v2Match || segMatch;
      if (secure !== Boolean(v2Match)) return json({error:"forbidden"},403);
      const slug = match[1];
      const ep = match[2] ? Number(match[2]) : 0;
      let fileId = match[3],segmentDurationMs=0;
      const ext = match[4].toLowerCase();
      if (!Object.hasOwn(EXT_MIME, ext)) return json({ error: "not_found" }, 404);

      const scopeKey = ep > 0 ? `${slug}:${ep}` : slug;
      if (secure) {
        if (!await verifyGrant(env,viewer,scopeKey,url.searchParams.get("ticket"))) return json({error:"forbidden"},403);
        const info=await openFileInfo(await fileSealingKey(env),scopeKey,fileId,ext);
        fileId=info?.id;segmentDurationMs=info?.durationMs||0;
        if(!fileId) return json({error:"forbidden"},403);
        const rate=await guardHlsRate(request,env,viewer);
        if(rate!==200) return json({error:rate===429?"hls_rate_limited":"hls_guard_unavailable"},rate,{"retry-after":"60"});
        if(ext==="m3u8") {
          const segBasePath=ep>0?`/api/native-hls/${slug}/${ep}/seg`:`/api/native-hls/${slug}/seg`;
          return protectedPlaylist(request,env,ctx,drive,{scopeKey,segBasePath,ref:{kind:"file",id:fileId}},viewer);
        }
      } else {
        const providedSig = url.searchParams.get("sig") || "";
        const expectedSig = await signSegment(env, scopeKey, fileId);
        if (!constantTimeEqual(providedSig, expectedSig)) return json({ error: "forbidden" }, 403);
      }

      const rangeKey = request.headers.get("range") || "";
      const canCache =
        request.method === "GET" &&
        (!rangeKey || /^bytes=\d+-\d+$/.test(rangeKey)) &&
        typeof caches !== "undefined" &&
        caches.default;
      const cacheReq = canCache
        ? new Request(`https://cache.cinezero.internal/hls-seg/${fileId}.${ext}?r=${encodeURIComponent(rangeKey)}`)
        : null;
      if (cacheReq) {
        const hit = await caches.default.match(cacheReq);
        if (hit) return accountSegment(request,env,hit,fileId,segmentDurationMs,ctx);
      }

      const res = await drive.stream(request, env, fileId, {
        account: "hls",
        contentType: EXT_MIME[ext],
        allowTypes: HLS_MEDIA_TYPES,
        cacheControl: "public, max-age=86400, immutable"
      });

      if (cacheReq && (res.status === 200 || res.status === 206)) {
        const len = Number(res.headers.get("content-length") || 0);
        if (len > 0 && len <= 16 * 1024 * 1024) {
          const toCache = new Response(res.clone().body, { status: res.status, headers: res.headers });
          if (ctx?.waitUntil) ctx.waitUntil(caches.default.put(cacheReq, toCache));
        }
      }
      return accountSegment(request,env,res,fileId,segmentDurationMs,ctx);
    }

    // 2. Playlist endpoint: /api/native-hls/<slug>/index.m3u8
    //    or series:         /api/native-hls/<slug>/<ep>/index.m3u8
    const m3u8Match = /^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/index\.m3u8$/i.exec(url.pathname);
    if (!m3u8Match) return json({ error: "not_found" }, 404);

    const slug = m3u8Match[1];
    const ep = m3u8Match[2] ? Number(m3u8Match[2]) : 0;
    const scopeKey = ep > 0 ? `${slug}:${ep}` : slug;
    const segBasePath = ep > 0 ? `/api/native-hls/${encodeURIComponent(slug)}/${ep}/seg` : `/api/native-hls/${encodeURIComponent(slug)}/seg`;

    if(secure) {
      const rate=await guardHlsRate(request,env,viewer);
      if(rate!==200) return json({error:rate===429?"hls_rate_limited":"hls_guard_unavailable"},rate,{"retry-after":"60"});
    }
    const ref = await lookupMovieHlsRef(env, slug, ep);
    if (!ref) return json({ error: "not_found" }, 404);
    if(secure) return protectedPlaylist(request,env,ctx,drive,{scopeKey,segBasePath,ref},viewer);

    const canCache = request.method === "GET" && typeof caches !== "undefined" && caches.default;
    const cacheReq = canCache
      ? new Request(`https://cache.cinezero.internal/hls-m3u8/${scopeKey}/${ref.kind}/${ref.id}`)
      : null;
    if (cacheReq) {
      const hit = await caches.default.match(cacheReq);
      if (hit) return hit;
    }

    try {
      let m3u8FileId = ref.kind === "file" ? ref.id : "";
      let folderMap = null;

      if (ref.kind === "folder") {
        folderMap = await resolveFolderMap(drive, env, ref.id);
        m3u8FileId =
          folderMap.get("index.m3u8") ||
          folderMap.get("master.m3u8") ||
          folderMap.get("playlist.m3u8") ||
          [...folderMap.entries()].find(([name]) => /\.m3u8$/i.test(name))?.[1] ||
          "";
        if (!m3u8FileId) return json({ error: "hls_playlist_not_found" }, 404);
      }

      const rawPlaylist = await drive.readText(env, m3u8FileId, { account: "hls" });
      if (!rawPlaylist.trimStart().startsWith("#EXTM3U")) {
        return json({ error: "invalid_hls_playlist" }, 502);
      }

      if (!folderMap && needsFolderLookup(rawPlaylist)) {
        const meta = await drive.getMetadata(env, m3u8FileId, { account: "hls", fields: "id,parents" });
        const parentId = Array.isArray(meta?.parents) ? meta.parents[0] : "";
        if (parentId) folderMap = await resolveFolderMap(drive, env, parentId);
      }

      const rewritten = await rewritePlaylist(rawPlaylist, { env, scopeKey, segBasePath, folderMap });
      const headers = {
        "content-type": "application/vnd.apple.mpegurl; charset=utf-8",
        "cache-control": "public, max-age=300",
        "x-content-type-options": "nosniff",
        "referrer-policy": "no-referrer",
        "x-robots-tag": "noindex, nofollow"
      };
      const response = new Response(request.method === "HEAD" ? null : rewritten, { status: 200, headers });
      if (cacheReq && ctx?.waitUntil) {
        ctx.waitUntil(caches.default.put(cacheReq, response.clone()));
      }
      return response;
    } catch (error) {
      const code = error?.message === "drive_unconfigured" ? 503 : 502;
      return json({ error: "hls_drive_error", reason: error?.message || "fetch_error" }, code);
    }
  };
}

export default makeHlsHandler();
