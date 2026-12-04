import test from 'node:test';
import assert from 'node:assert/strict';
import {generateKeyPairSync, verify} from 'node:crypto';
import {makeWorker} from '../worker/drive-test.mjs';
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048});
const env={DRIVE_TEST_ENABLED:'1',DRIVE_FILE_ID:'test_fixture_ID_123',DRIVE_SERVICE_EMAIL:'fixture@example.test',DRIVE_SERVICE_PK:privateKey.export({type:'pkcs8',format:'pem'})};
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
 return {calls,call};
}
test('preview opens without a code or cookie and old unlock is gone',async()=>{
 const h=harness();
 for (const method of ['GET','HEAD']) {
  const page=await h.call('/_drive-test',{method});
  assert.equal(page.status,303);
  assert.equal(page.headers.get('location'),'/?cineDrive=1#watch/yosuga-no-sora/1');
  assert.equal(page.headers.get('set-cookie'),null);
  assert.match(page.headers.get('x-robots-tag'),/noindex/);
 }
 assert.equal((await h.call('/_drive-test/unlock',{method:'POST'})).status,404);
 assert.equal((await h.call('/_drive-test/video.mp4',{method:'POST'})).status,405);
 assert.equal(h.calls.length,0);
});
test('opens existing player and streams complete MP4',async()=>{
 const h=harness();
 assert.equal((await h.call('/_drive-test')).headers.get('location'),'/?cineDrive=1#watch/yosuga-no-sora/1');
 const v=await h.call('/_drive-test/video.mp4');
 assert.equal(v.status,200);assert.equal(await v.text(),'0123456789');assert.equal(v.headers.get('cache-control'),'private, no-store');
});
test('seek returns 206 and correct bytes, HEAD returns total size, out of range returns 416',async()=>{
 const h=harness();
 const seek=await h.call('/_drive-test/video.mp4',{headers:{range:'bytes=4-6'}});
 assert.equal(seek.status,206);assert.equal(seek.headers.get('content-range'),'bytes 4-6/10');assert.equal(await seek.text(),'456');
 const head=await h.call('/_drive-test/video.mp4',{method:'HEAD'});
 assert.equal(head.status,200);assert.equal(head.headers.get('content-length'),'10');assert.equal(await head.text(),'');
 const invalid=await h.call('/_drive-test/video.mp4',{headers:{range:'bytes=999-'}});
 assert.equal(invalid.status,416);assert.equal(invalid.headers.get('content-range'),'bytes */10');
 assert.equal(h.calls.filter(x=>x.url.endsWith('/token')).length,1);
});
test('no arbitrary URL, corrupted range is blocked, upstream refusal keeps private details out of the response',async()=>{
 const h=harness({deny:true});
 assert.equal((await h.call('/_drive-test/video.mp4',{headers:{range:'bytes=0-1,3-6'}})).status,400);
 assert.equal((await h.call('/not-a-media-url')).status,404);
 const refused=await h.call('/_drive-test/video.mp4');
 assert.equal(refused.status,502);assert.equal(refused.headers.get('x-cinezero-drive-reason'),'API_KEY_HTTP_REFERRER_BLOCKED');assert.doesNotMatch(await refused.text(),/private hint/);
 const i=harness({ignoreRange:true});
 assert.equal((await i.call('/_drive-test/video.mp4',{headers:{range:'bytes=4-6'}})).status,502);
});

test('public Drive mode uses API key without a browser cookie',async()=>{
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
 const publicEnv={DRIVE_TEST_ENABLED:'1',DRIVE_FILE_ID:env.DRIVE_FILE_ID,DRIVE_PUBLIC_API_KEY:'fixture-api-key'};
 const call=(p,opts)=>w.fetch(new Request(origin+p,opts),publicEnv);
 const r=await call('/_drive-test/video.mp4',{headers:{range:'bytes=4-6'}});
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
 const en={DRIVE_TEST_ENABLED:'1',DRIVE_FILE_ID:env.DRIVE_FILE_ID,DRIVE_PUBLIC_API_KEY:'fixture-api-key'};
 const call=(p,opts)=>w.fetch(new Request(origin+p,opts),en);
 const video=await call('/_drive-test/video.mp4',{headers:{range:'bytes=4-6'}});
 assert.equal(video.status,206);assert.equal(await video.text(),'456');assert.equal(calls.length,2);
 const no=makeWorker(async()=>new Response(null,{status:302,headers:{location:'https://attacker.example/collect'}}));
 const bad=await no.fetch(new Request(origin+'/_drive-test/video.mp4',{headers:{range:'bytes=4-6'}}),en);
 assert.equal(bad.status,502);assert.equal(bad.headers.get('x-cinezero-drive-error'),'redirect_host');
});
