import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import {makeWorker} from '../worker/drive-test.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const code='d83ffdac3c82e74bdf5fb1e7aafbba33';
const env={DRIVE_TEST_ENABLED:'1',PREVIEW_CODE:code,DRIVE_FILE_ID:'test_fixture_ID_123',DRIVE_SERVICE_EMAIL:'fixture@example.test',DRIVE_SERVICE_PK:privateKey.export({type:'pkcs8',format:'pem'})};
const origin='https://preview.example.test';
function harness({deny=false,ignoreRange=false}={}) {
 let calls=[];
 const w=makeWorker(async (url,opts={})=>{
  calls.push({url,opts});
  if(url.includes('/token')) {
   const jwt=opts.body.get('assertion');
   const [a,b,c]=jwt.split('.');
   assert.equal(JSON.parse(Buffer.from(b,'base64url')).scope,'https://www.googleapis.com/auth/drive.readonly');
   assert.ok(verify('RSA-SHA256',Buffer.from(a+'.'+b),publicKey,Buffer.from(c,'base64url')));
   return Response.json({access_token:'fake',expires_in:3600});
  }
  assert.match(url,/test_fixture_ID_123\?alt=media$/);
  assert.equal(opts.headers.authorization,'Bearer fake');
  if(deny) return Response.json({error:{details:[{reason:'API_KEY_HTTP_REFERRER_BLOCKED'}],message:'private hint'}},{status:403});
  if(opts.headers.range==='bytes=999-') return new Response(null,{status:416,headers:{'content-range':'bytes */10'}});
  if(ignoreRange || !opts.headers.range) return new Response('0123456789',{headers:{'content-type':'video/mp4','content-length':'10'}});
  let head=opts.headers.range==='bytes=0-0';
  return new Response(head?'0':'456',{status:206,headers:{'content-type':'video/mp4','content-length':head?'1':'3','content-range':head?'bytes 0-0/10':'bytes 4-6/10'}});
 });
 const call=(path,opts)=>w.fetch(new Request(origin+path,opts),env);
 const unlock=(provided=code,from=origin)=>call('/_drive-test/unlock',{method:'POST',headers:{origin:from},body:new URLSearchParams({code:provided})});
 return {calls,call,unlock, cookie:async()=>{
  const r=await unlock();assert.equal(r.status,303);const su=r.headers.get('set-cookie');assert.match(su,/Secure; HttpOnly; SameSite=Strict/);
  return su.split(';')[0];
 }};
}
test('video and captions closed without signed cookie',async()=>{
 const h=harness();
 assert.equal((await h.call('/_drive-test/video.mp4')).status,403);
 assert.equal((await h.call('/_drive-test/video.mp4',{headers:{cookie:'__Host-cinepreview=9999999999.invalid'}})).status,403);
 assert.equal((await h.unlock('wrong')).status,403);
 assert.equal((await h.unlock(code,'https://other.example')).status,403);
 assert.equal(h.calls.length,0);
});
test('preview form preserves Origin only for same-origin submission',async()=>{
 const h=harness();
 const page=await h.call('/_drive-test');
 assert.equal(page.status,200);
 assert.equal(page.headers.get('referrer-policy'),'same-origin');
 assert.match(page.headers.get('content-security-policy'),/form-action 'self'/);
 assert.equal((await h.unlock(code,'null')).status,403);
 assert.equal((await h.unlock(code,origin)).status,303);
 assert.equal((await h.call('/_drive-test/video.mp4')).headers.get('referrer-policy'),'no-referrer');
});
test('opens existing player and streams complete MP4',async()=>{
 const h=harness();const cookie=await h.cookie();
 assert.equal((await h.call('/_drive-test',{headers:{cookie}})).headers.get('location'),'/?cineDrive=1#watch/yosuga-no-sora/1');
 const v=await h.call('/_drive-test/video.mp4',{headers:{cookie}});
 assert.equal(v.status,200);assert.equal(await v.text(),'0123456789');assert.equal(v.headers.get('cache-control'),'private, no-store');
});
test('seek returns 206 and correct bytes, HEAD returns total size, out of range returns 416',async()=>{
 const h=harness();const cookie=await h.cookie();
 const seek=await h.call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=4-6'}});
 assert.equal(seek.status,206);assert.equal(seek.headers.get('content-range'),'bytes 4-6/10');assert.equal(await seek.text(),'456');
 const head=await h.call('/_drive-test/video.mp4',{method:'HEAD',headers:{cookie}});
 assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');assert.equal(await head.text(),'');
 const invalid=await h.call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=999-'}});
 assert.equal(invalid.status,416);assert.equal(invalid.headers.get('content-range'),'bytes */10');
 assert.equal(h.calls.filter(x=>x.url.endsWith('/token')).length,1);
});
test('no arbitrary URL, corrupted range is blocked, upstream refusal is not public',async()=>{
 const h=harness({deny:true});const cookie=await h.cookie();
 assert.equal((await h.call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=0-1,3-6'}})).status,400);
 assert.equal((await h.call('/not-a-media-url',{headers:{cookie}})).status,404);
 const refused=await h.call('/_drive-test/video.mp4',{headers:{cookie}});
 assert.equal(refused.status,502);assert.equal(refused.headers.get('x-cinezero-drive-reason'),'API_KEY_HTTP_REFERRER_BLOCKED');assert.doesNotMatch(await refused.text(),/private hint/);
 const i=harness({ignoreRange:true});
 assert.equal((await i.call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=4-6'}})).status,502);
});

test('public Drive mode uses API key and still requires preview cookie',async()=>{
 const calls=[];
 const w=makeWorker(async (url,opts)=>{
  calls.push(url);
  assert.equal(url,'https://www.googleapis.com/drive/v3/files/test_fixture_ID_123?alt=media');
  assert.equal(opts.headers['x-goog-api-key'],'fixture-api-key');
  assert.equal(opts.headers.authorization,undefined);
  assert.equal(opts.redirect,'manual');
  assert.equal(opts.headers.range,'bytes=4-6');
  return new Response('456',{status:206,headers:{'content-range':'bytes 4-6/10','content-type':'video/mp4'}});
 });
 const publicEnv={DRIVE_TEST_ENABLED:'1',PREVIEW_CODE:code,DRIVE_FILE_ID:env.DRIVE_FILE_ID,DRIVE_PUBLIC_API_KEY:'fixture-api-key'};
 const call=(p,opts)=>w.fetch(new Request(origin+p,opts),publicEnv);
 assert.equal((await call('/_drive-test/video.mp4')).status,403);
 const res=await call('/_drive-test/unlock',{method:'POST',headers:{origin},body:new URLSearchParams({code})});
 const cookie=res.headers.get('set-cookie').split(';')[0];
 const r=await call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=4-6'}});
 assert.equal(r.status,206);assert.equal(await r.text(),'456');assert.equal(calls.length,1);
});

test('follows bounded Google media redirect without forwarding the API key',async()=>{
 const calls=[];
 const w=makeWorker(async (url,opts)=>{
  calls.push(url);
  assert.equal(opts.headers.range,'bytes=4-6');
  assert.equal(opts.redirect,'manual');
  if(calls.length===1) {
   assert.equal(opts.headers['x-goog-api-key'],'fixture-api-key');
   return new Response(null,{status:302,headers:{location:'https://drive.usercontent.google.com/download?fixture=1'}});
  }
  assert.deepEqual(opts.headers,{range:'bytes=4-6'});
  return new Response('456',{status:206,headers:{'content-range':'bytes 4-6/10','content-type':'video/mp4'}});
 });
 const en={DRIVE_TEST_ENABLED:'1',PREVIEW_CODE:code,DRIVE_FILE_ID:env.DRIVE_FILE_ID,DRIVE_PUBLIC_API_KEY:'fixture-api-key'};
 const call=(p,opts)=>w.fetch(new Request(origin+p,opts),en);
 const login=await call('/_drive-test/unlock',{method:'POST',headers:{origin},body:new URLSearchParams({code})});
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const video=await call('/_drive-test/video.mp4',{headers:{cookie,range:'bytes=4-6'}});
 assert.equal(video.status,206);assert.equal(await video.text(),'456');assert.equal(calls.length,2);
 const no=makeWorker(async()=>new Response(null,{status:302,headers:{location:'https://attacker.example/collect'}}));
 const bad=await no.fetch(new Request(origin+'/_drive-test/video.mp4',{headers:{cookie,range:'bytes=4-6'}}),en);
 assert.equal(bad.status,502);assert.equal(bad.headers.get('x-cinezero-drive-error'),'redirect_host');
});
