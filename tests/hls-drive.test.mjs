import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import { makeWorker } from '../worker/drive-test.mjs';
import { makeHlsHandler, parseDriveHlsRef, signSegment } from '../worker/hls-drive.mjs';

const mp4Keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
const hlsKeys = generateKeyPairSync('rsa', { modulusLength: 2048 });

const baseEnv = {
  NATIVE_DRIVE_ENABLED: '1',
  DRIVE_SERVICE_EMAIL: 'mp4-sa@example.test',
  DRIVE_SERVICE_PK: mp4Keys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
  HLS_DRIVE_SERVICE_EMAIL: 'hls-sa@example.test',
  HLS_DRIVE_SERVICE_PK: hlsKeys.privateKey.export({ type: 'pkcs8', format: 'pem' }),
};

function makeFakeDb(moviesBySlug) {
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            async first() {
              const slug = args[0];
              if (sql.includes('FROM episodes')) return null;
              return moviesBySlug[slug] || null;
            }
          };
        }
      };
    }
  };
}

test('parseDriveHlsRef parses file, folder, and Google Drive URLs', () => {
  assert.deepEqual(parseDriveHlsRef('drive-hls://1AbCdEfGhIjKlMnOp'), { kind: 'file', id: '1AbCdEfGhIjKlMnOp' });
  assert.deepEqual(parseDriveHlsRef('drive-hls-folder://1FoLdErId12345678'), { kind: 'folder', id: '1FoLdErId12345678' });
  assert.deepEqual(parseDriveHlsRef('https://drive.google.com/drive/folders/1FoLdErId12345678?usp=sharing'), { kind: 'folder', id: '1FoLdErId12345678' });
  assert.deepEqual(parseDriveHlsRef('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view'), { kind: 'file', id: '1AbCdEfGhIjKlMnOp' });
  assert.equal(parseDriveHlsRef('https://cdn.example/video.m3u8'), null);
});

test('HLS handler uses separate HLS Service Account, rewrites gdrive:// playlist, and validates segment signatures', async () => {
  const tokenIssuers = [];
  const drive = makeWorker(async (url, opts = {}) => {
    if (url.includes('/token')) {
      const jwt = opts.body.get('assertion');
      const [a, b, c] = jwt.split('.');
      const payload = JSON.parse(Buffer.from(b, 'base64url').toString('utf8'));
      tokenIssuers.push(payload.iss);
      assert.equal(payload.iss, 'hls-sa@example.test');
      assert.ok(verify('RSA-SHA256', Buffer.from(a + '.' + b), hlsKeys.publicKey, Buffer.from(c, 'base64url')));
      return Response.json({ access_token: 'hls-tok', expires_in: 3600 });
    }
    assert.equal(opts.headers.authorization, 'Bearer hls-tok');
    if (url.includes('/1PlaylistFileId999?alt=media')) {
      const body = [
        '#EXTM3U',
        '#EXT-X-VERSION:4',
        '#EXT-X-TARGETDURATION:6',
        '#EXT-X-KEY:METHOD=AES-128,URI="gdrive://1EncKeyFileId12345.key",IV=0x00000000000000000000000000000001',
        '#EXTINF:6.0,',
        '#EXT-X-BYTERANGE:100@0',
        'gdrive://1StreamTsFileId888.ts',
        '#EXT-X-ENDLIST'
      ].join('\n');
      return new Response(body, { headers: { 'content-type': 'text/plain' } });
    }
    if (url.includes('/1StreamTsFileId888?alt=media')) {
      if (opts.headers.range === 'bytes=0-99') {
        return new Response('X'.repeat(100), {
          status: 206,
          headers: { 'content-type': 'video/mp2t', 'content-length': '100', 'content-range': 'bytes 0-99/1000' }
        });
      }
      return new Response('TSDATA', { headers: { 'content-type': 'video/mp2t', 'content-length': '6' } });
    }
    if (url.includes('/1EncKeyFileId12345?alt=media')) {
      return new Response('0123456789abcdef', { headers: { 'content-type': 'application/octet-stream', 'content-length': '16' } });
    }
    return new Response('not found', { status: 404 });
  });

  const handleHls = makeHlsHandler(drive);
  const env = {
    ...baseEnv,
    DB: makeFakeDb({ 'demo-hls': { hls_url: 'drive-hls://1PlaylistFileId999', video_url: null } })
  };

  // 1. Fetch rewritten playlist
  const m3u8Url = new URL('https://2ten.dpdns.org/api/native-hls/demo-hls/index.m3u8');
  const m3u8Res = await handleHls(new Request(m3u8Url), env, m3u8Url, {});
  assert.equal(m3u8Res.status, 200);
  assert.match(m3u8Res.headers.get('content-type'), /^application\/vnd\.apple\.mpegurl/);
  const playlist = await m3u8Res.text();
  const keyMatch = /URI="(\/api\/native-hls\/demo-hls\/seg\/1EncKeyFileId12345\.key\?sig=[0-9a-f]{24})"/.exec(playlist);
  const segMatch = /(\/api\/native-hls\/demo-hls\/seg\/1StreamTsFileId888\.ts\?sig=[0-9a-f]{24})/.exec(playlist);
  assert.ok(keyMatch, 'key URI should be rewritten with signature');
  assert.ok(segMatch, 'segment URI should be rewritten with signature');

  // 2. Fetch Byte-Range from signed segment URL
  const segUrl = new URL('https://2ten.dpdns.org' + segMatch[1]);
  const segRes = await handleHls(new Request(segUrl, { headers: { range: 'bytes=0-99' } }), env, segUrl, {});
  assert.equal(segRes.status, 206);
  assert.equal(segRes.headers.get('content-type'), 'video/mp2t');
  assert.equal(segRes.headers.get('content-range'), 'bytes 0-99/1000');
  assert.equal((await segRes.text()).length, 100);

  // 3. Fetch AES-128 key
  const keyUrl = new URL('https://2ten.dpdns.org' + keyMatch[1]);
  const keyRes = await handleHls(new Request(keyUrl), env, keyUrl, {});
  assert.equal(keyRes.status, 200);
  assert.equal(await keyRes.text(), '0123456789abcdef');

  // 4. Reject forged / missing signature
  const forgedUrl = new URL('https://2ten.dpdns.org/api/native-hls/demo-hls/seg/1ArbitraryDriveId99.ts?sig=000000000000000000000000');
  const forgedRes = await handleHls(new Request(forgedUrl), env, forgedUrl, {});
  assert.equal(forgedRes.status, 403);

  // 5. Token should be cached (only 1 token request)
  assert.equal(tokenIssuers.length, 1);
});

test('HLS handler supports folder URL and plain ffmpeg segment filenames with fallback to default SA', async () => {
  const drive = makeWorker(async (url, opts = {}) => {
    if (url.includes('/token')) {
      const [, b] = opts.body.get('assertion').split('.');
      const payload = JSON.parse(Buffer.from(b, 'base64url').toString('utf8'));
      assert.equal(payload.iss, 'mp4-sa@example.test');
      return Response.json({ access_token: 'fallback-tok', expires_in: 3600 });
    }
    if (url.includes('drive/v3/files?q=')) {
      return Response.json({
        files: [
          { id: '1FolderM3u8File111', name: 'index.m3u8', mimeType: 'text/plain' },
          { id: '1SegZeroFileId2222', name: 'seg_00000.ts', mimeType: 'video/mp2t' }
        ]
      });
    }
    if (url.includes('/1FolderM3u8File111?alt=media')) {
      return new Response('#EXTM3U\n#EXTINF:6.0,\nseg_00000.ts\n#EXT-X-ENDLIST\n', { headers: { 'content-type': 'text/plain' } });
    }
    if (url.includes('/1SegZeroFileId2222?alt=media')) {
      return new Response('SEGMENT0', { headers: { 'content-type': 'video/mp2t', 'content-length': '8' } });
    }
    return new Response('not found', { status: 404 });
  });

  const handleHls = makeHlsHandler(drive);
  const env = {
    NATIVE_DRIVE_ENABLED: '1',
    DRIVE_SERVICE_EMAIL: baseEnv.DRIVE_SERVICE_EMAIL,
    DRIVE_SERVICE_PK: baseEnv.DRIVE_SERVICE_PK,
    DB: makeFakeDb({
      'folder-movie': { hls_url: 'https://drive.google.com/drive/folders/1HlsFolderId123456', video_url: null }
    })
  };

  const u = new URL('https://2ten.dpdns.org/api/native-hls/folder-movie/index.m3u8');
  const res = await handleHls(new Request(u), env, u, {});
  assert.equal(res.status, 200);
  const text = await res.text();
  const expectedSig = await signSegment(env, 'folder-movie', '1SegZeroFileId2222');
  assert.ok(text.includes(`/api/native-hls/folder-movie/seg/1SegZeroFileId2222.ts?sig=${expectedSig}`));

  const segUrl = new URL(`https://2ten.dpdns.org/api/native-hls/folder-movie/seg/1SegZeroFileId2222.ts?sig=${expectedSig}`);
  const segRes = await handleHls(new Request(segUrl), env, segUrl, {});
  assert.equal(segRes.status, 200);
  assert.equal(await segRes.text(), 'SEGMENT0');
});
