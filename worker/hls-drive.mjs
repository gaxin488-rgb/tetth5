import defaultDrive from "./drive-test.mjs";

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

export async function rewritePlaylist(playlistText, { env, scopeKey, segBasePath, folderMap }) {
  const lines = String(playlistText || "").replace(/\r\n/g, "\n").split("\n");
  const out = [];

  async function resolveUri(rawUri, defaultExt = "ts") {
    const trimmed = String(rawUri || "").trim();
    if (!trimmed) return trimmed;
    if (/^https?:\/\//i.test(trimmed)) return trimmed;

    let fileId = "";
    let ext = extFromUri(trimmed, defaultExt);

    const gdriveMatch = /^gdrive:\/\/([A-Za-z0-9_-]{10,128})(?:\.([a-z0-9]{2,5}))?$/i.exec(trimmed);
    if (gdriveMatch) {
      fileId = gdriveMatch[1];
      if (gdriveMatch[2] && Object.hasOwn(EXT_MIME, gdriveMatch[2].toLowerCase())) {
        ext = gdriveMatch[2].toLowerCase();
      }
    } else if (folderMap) {
      const cleanName = trimmed.split("?")[0].split("#")[0].split("/").pop();
      if (cleanName && folderMap.has(cleanName)) {
        fileId = folderMap.get(cleanName);
        ext = extFromUri(cleanName, defaultExt);
      }
    }

    if (!fileId || !DRIVE_ID_RE.test(fileId)) return trimmed;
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
      if (/^#EXT-X-(?:KEY|MAP|MEDIA|I-FRAME-STREAM-INF):/i.test(t) && /URI="([^"]+)"/i.test(t)) {
        const defaultExt = /^#EXT-X-KEY:/i.test(t) ? "key" : (/^#EXT-X-MAP:/i.test(t) ? "mp4" : "m3u8");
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
    out.push(await resolveUri(t, "ts"));
  }
  return out.join("\n");
}

function needsFolderLookup(playlistText) {
  for (const rawLine of String(playlistText || "").split(/\r?\n/)) {
    const t = rawLine.trim();
    if (!t) continue;
    if (t.startsWith("#")) {
      if (/^#EXT-X-(?:KEY|MAP):/i.test(t)) {
        const m = /URI="([^"]+)"/i.exec(t);
        if (m && !/^https?:\/\//i.test(m[1]) && !/^gdrive:\/\//i.test(m[1])) return true;
      }
      continue;
    }
    if (!/^https?:\/\//i.test(t) && !/^gdrive:\/\//i.test(t)) return true;
  }
  return false;
}

export function makeHlsHandler(drive = defaultDrive) {
  return async function handleNativeHls(request, env, url, ctx) {
    if (env.NATIVE_DRIVE_ENABLED !== "1" || !ALLOWED_HLS_HOSTS.has(url.hostname)) {
      return json({ error: "not_found" }, 404);
    }
    if (!["GET", "HEAD"].includes(request.method)) {
      return json({ error: "method_not_allowed" }, 405, { allow: "GET, HEAD" });
    }

    // 1. Segment endpoint: /api/native-hls/<slug>/seg/<fileId>.<ext>?sig=...
    //    or series:        /api/native-hls/<slug>/<ep>/seg/<fileId>.<ext>?sig=...
    const segMatch = /^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/seg\/([A-Za-z0-9_-]{10,128})\.([a-z0-9]{2,5})$/i.exec(url.pathname);
    if (segMatch) {
      const slug = segMatch[1];
      const ep = segMatch[2] ? Number(segMatch[2]) : 0;
      const fileId = segMatch[3];
      const ext = segMatch[4].toLowerCase();
      if (!Object.hasOwn(EXT_MIME, ext)) return json({ error: "not_found" }, 404);

      const scopeKey = ep > 0 ? `${slug}:${ep}` : slug;
      const providedSig = url.searchParams.get("sig") || "";
      const expectedSig = await signSegment(env, scopeKey, fileId);
      if (!constantTimeEqual(providedSig, expectedSig)) {
        return json({ error: "forbidden" }, 403);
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
        if (hit) return hit;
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
      return res;
    }

    // 2. Playlist endpoint: /api/native-hls/<slug>/index.m3u8
    //    or series:         /api/native-hls/<slug>/<ep>/index.m3u8
    const m3u8Match = /^\/api\/native-hls\/([a-z0-9-]+)(?:\/(\d+))?\/index\.m3u8$/i.exec(url.pathname);
    if (!m3u8Match) return json({ error: "not_found" }, 404);

    const slug = m3u8Match[1];
    const ep = m3u8Match[2] ? Number(m3u8Match[2]) : 0;
    const scopeKey = ep > 0 ? `${slug}:${ep}` : slug;
    const segBasePath = ep > 0 ? `/api/native-hls/${encodeURIComponent(slug)}/${ep}/seg` : `/api/native-hls/${encodeURIComponent(slug)}/seg`;

    const ref = await lookupMovieHlsRef(env, slug, ep);
    if (!ref) return json({ error: "not_found" }, 404);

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
