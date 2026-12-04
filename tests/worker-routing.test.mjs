import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
import app from '../worker/index.js';
const host='https://2ten.dpdns.org';
const call=(path,env={},origin=host)=>app.fetch(new Request(origin+path),env);
test('Drive paths are disabled by default and not routed on another domain', async()=>{
 const env={DRIVE_TEST_ENABLED:'1'};
 assert.equal((await call('/_drive-test')).status,404);
 assert.equal((await call('/_drive-test',env,'https://other.example')).status,404);
 assert.equal((await call('/_drive-test/video.mp4',env)).status,503);
 const preview=await call('/_drive-test',env);
 assert.equal(preview.status,303);
 assert.equal(preview.headers.get('set-cookie'),null);
});
test('existing R2 subtitles and normal web routes are unchanged', async()=>{
 const env={ASSETS:{fetch:()=>new Response('existing site')},VIDEO_BUCKET:{get:async key=>{
  assert.equal(key,'subtitles/yosuga-no-sora/episode-01.vi.vtt');
  return {writeHttpMetadata(){},httpEtag:'"fixture"',text:async()=> 'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nTest'};
 }}};
 assert.equal(await (await call('/',env)).text(),'existing site');
 const vtt=await call('/media/subtitles/yosuga-no-sora/episode-01.vi.vtt',env);
 assert.equal(vtt.status,200); assert.match(vtt.headers.get('content-type'),/^text\/vtt/);
 assert.match(await vtt.text(),/^WEBVTT/);
});
test('existing player only selects Drive for explicit opt-in on episode 01', async()=>{
 const s=await readFile(new URL('../public/app.js',import.meta.url),'utf8');
 const block=s.match(/const driveTest = [\s\S]*?const watchKey = [^\n]+;/)?.[0];
 assert.ok(block);
 const mode=(slug,episodeNumber,search,IS_FILE_PREVIEW=false)=>vm.runInNewContext(block+'; [source,watchKey]',{slug,episodeNumber,location:{search},IS_FILE_PREVIEW,URLSearchParams,sourceKey:'episodes/existing.mp4',sourceUrl:'old.mp4'});
 assert.equal(mode('yosuga-no-sora',1,'?cineDrive=1')[0],'/_drive-test/video.mp4');
 assert.equal(mode('yosuga-no-sora',1,'')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('yosuga-no-sora',2,'?cineDrive=1')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('other',1,'?cineDrive=1')[0],'/media/episodes/existing.mp4');
 assert.equal(mode('yosuga-no-sora',1,'?cineDrive=1',true)[0],'old.mp4');
});
