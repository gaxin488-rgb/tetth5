import assert from 'node:assert/strict';
import {boundedVideoRequest,guardVideoRequest,isVideoDeliveryPath} from '../worker/video-bulk-guard.mjs';
const base='https://example.test';
const req=(path,range,method='GET')=>new Request(base+path,{method,headers:{'CF-Connecting-IP':'192.0.2.1',...(range?{Range:range}:{})}});
const calls=[];
const env={VIDEO_BULK_GUARD_MODE:'enforce',VIDEO_BULK_LIMITER:{async limit(x){calls.push(x);return {success:true};}}};
for(const p of ['/api/native-drive/movie.mp4','/api/native-series/series/2.mp4','/_drive-test/video.mp4','/media/videos/demo.MP4','/media/videos/demo%2Emp4']) assert.ok(isVideoDeliveryPath(p));
for(const p of ['/media/posters/demo.webp','/media/subtitles/demo.vtt','/api/movies','/index.html']) assert.ok(!isVideoDeliveryPath(p));
let x=await guardVideoRequest(req('/api/native-drive/movie.mp4','bytes=0-'),env);
assert.equal(x.request.headers.get('range'),'bytes=0-2097151');
x=await guardVideoRequest(req('/api/native-series/series/2.mp4','bytes=100-99999999'),env);
assert.equal(x.request.headers.get('range'),'bytes=100-2097251');
assert.equal(calls[0].key,calls[1].key);
x=await guardVideoRequest(req('/media/demo.mp4','bytes=-4000000'),env);
assert.equal(x.request.headers.get('range'),'bytes=-2097152');
for(const r of ['bytes=100-99','bytes=1-4,10-20','bytes=9007199254740992-']) {
  x=await guardVideoRequest(req('/media/demo.mp4',r),env);assert.equal(x.response.status,400);
}
x=await guardVideoRequest(req('/media/demo.mp4'),env);assert.equal(x.response.status,400);
x=await guardVideoRequest(req('/media/demo.mp4',null,'HEAD'),env);assert.equal(x.request.method,'HEAD');
x=await guardVideoRequest(req('/media/subtitles/demo.vtt'),env);assert.ok(x.request);
const limited={...env,VIDEO_BULK_LIMITER:{async limit(){return {success:false};}}};
x=await guardVideoRequest(req('/api/native-drive/movie.mp4','bytes=0-'),limited);assert.equal(x.response.status,429);assert.equal(x.response.headers.get('retry-after'),'60');
x=await guardVideoRequest(req('/api/native-drive/movie.mp4','bytes=0-'),{...limited,VIDEO_BULK_GUARD_MODE:'observe'});assert.equal(x.request.headers.get('range'),'bytes=0-');
x=await guardVideoRequest(req('/media/demo.mp4'),{...env,VIDEO_BULK_GUARD_MODE:'observe'});assert.ok(x.request);
x=await guardVideoRequest(req('/media/demo.mp4','bytes=0-'),{VIDEO_BULK_GUARD_MODE:'enforce'});assert.equal(x.response.status,503);
x=await guardVideoRequest(req('/media/demo.mp4'),{});assert.ok(x.request);
console.log('PASS MP4 guard range, rate, modes and non-video bypass');
