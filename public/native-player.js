(function () {
  'use strict';
  const HLS_CDN = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.18/dist/hls.min.js';
  const hlsInstances = new WeakMap();
  const lastTicketRetry = new WeakMap();
  const nativeRetryInstalled = new WeakSet();
  const mp4Pending = new WeakMap();
  const sourceVersion = new WeakMap();
  const refreshTimers = new WeakMap();
  const isProtectedMp4 = url => {
    try {
      const u=new URL(url,location.href),path=decodeURIComponent(u.pathname);
      return u.origin===location.origin && (/^\/api\/native-(?:drive|series)\/.+\.mp4$/i.test(path)||path==='/_drive-test/video.mp4'||/^\/media\/.+\.(?:mp4|m4v)$/i.test(path));
    }catch{return false;}
  };
  async function mp4Ticket(url) {
    const original=new URL(url,location.href);
    const endpoint='/api/mp4-ticket?path='+encodeURIComponent(original.pathname);
    const get=()=>fetch(endpoint,{method:'POST',credentials:'same-origin',cache:'no-store'});
    let result=await get();
    if(result.status===401) {await refreshViewer();result=await get();}
    if(!result.ok) throw Error('mp4_ticket_failed');
    const value=await result.json(),signed=new URL(value.url,location.href);
    if(signed.origin!==original.origin||signed.pathname!==original.pathname) throw Error('invalid_mp4_ticket');
    return {url:signed.pathname+signed.search,expiresAt:Number(value.expiresAt)||0};
  }
  const isProtectedHls = url => {
    try { const u = new URL(url,location.href); return u.origin===location.origin && /^\/api\/native-hls\//.test(u.pathname); }
    catch {return false;}
  };
  async function refreshViewer() {
    // Refresh the same-origin signed cookie without navigating or reading media.
    const r=await fetch('/',{method:'GET',credentials:'same-origin',cache:'no-store'});
    if(!r.ok) throw new Error('viewer_refresh_failed');
    await r.body?.cancel().catch(()=>{});
  }
  let hlsLoader = null;
  const isHlsUrl = url => /\.m3u8(?:$|\?|#)/i.test(String(url || '').trim());
  const isAppleNativeHls = video => {
    if (!video || !video.canPlayType('application/vnd.apple.mpegurl')) return false;
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/i.test(ua) || (/Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Firefox|Android/i.test(ua));
  };
  const loadHlsLib = () => {
    if (window.Hls) return Promise.resolve(window.Hls);
    if (!hlsLoader) {
      hlsLoader = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = HLS_CDN;
        s.async = true;
        s.onload = () => (window.Hls ? resolve(window.Hls) : reject(new Error('hls_unavailable')));
        s.onerror = () => { hlsLoader = null; reject(new Error('hls_load_failed')); };
        document.head.appendChild(s);
      });
    }
    return hlsLoader;
  };
  function destroyHls(video) {
    const inst = hlsInstances.get(video);
    if (inst) {
      hlsInstances.delete(video);
      try { inst.destroy(); } catch {}
    }
  }
  async function setSource(video, url, { autoPlay = false, resumeAt = 0 } = {}) {
    if (!video || !url) return false;
    destroyHls(video);
    if(refreshTimers.has(video)){clearTimeout(refreshTimers.get(video));refreshTimers.delete(video);}
    const version=(sourceVersion.get(video)||0)+1;
    sourceVersion.set(video,version);
    video.dataset.mediaSrc = url;
    const current=()=>video.isConnected&&sourceVersion.get(video)===version;
    const scheduleRefresh=exp=>{
      if(!current()||!Number.isFinite(exp)||exp<=0||exp*1000-Date.now()>16*60*1000||typeof setTimeout!=="function")return;
      if(refreshTimers.has(video))clearTimeout(refreshTimers.get(video));
      const delay=Math.max(1000,exp*1000-Date.now()-60000);
      refreshTimers.set(video,setTimeout(()=>{
        if(!current())return;
        const position=Number.isFinite(video.currentTime)?video.currentTime:0,playing=!video.paused;
        refreshViewer().then(()=>{if(current())setSource(video,url,{autoPlay:playing,resumeAt:position});}).catch(()=>{});
      },delay));
    };
    const inspectHlsExpiry=async()=>{
      if(!isProtectedHls(url))return;
      try{
        const r=await fetch(url,{method:"HEAD",credentials:"same-origin",cache:"no-store"});
        if(r.ok)scheduleRefresh(Number(r.headers.get("x-cz-ticket-expires")));
      }catch{}
    };
    const applyResume = () => {
      if(!current())return;
      if (resumeAt > 2 && Number.isFinite(video.duration) && resumeAt < video.duration - 5) {
        video.currentTime = resumeAt;
      }
      if (autoPlay) video.play().catch(() => {});
    };
    if (!isHlsUrl(url) || isAppleNativeHls(video)) {
      if((isProtectedMp4(url)||(isProtectedHls(url)&&isAppleNativeHls(video))) && !nativeRetryInstalled.has(video)) {
        nativeRetryInstalled.add(video);
        video.addEventListener('error',event=>{
          const src=video.dataset.mediaSrc;
          const now=Date.now();
          if(!(isProtectedMp4(src)||(isProtectedHls(src)&&isAppleNativeHls(video)))||now-(lastTicketRetry.get(video)||0)<=60000) return;
          event.stopImmediatePropagation();
          lastTicketRetry.set(video,now);
          const position=video.currentTime||0,playing=!video.paused;
          refreshViewer().then(()=>{
            if(video.isConnected && video.dataset.mediaSrc===src) setSource(video,src,{resumeAt:position,autoPlay:playing});
          }).catch(()=>video.dispatchEvent(new Event('error')));
        },true);
      }
      const load=(actual)=>{
        if(!current())return false;
        const sourceEl=video.querySelector('source');
        if(sourceEl)sourceEl.src=actual;
        if(resumeAt>2||autoPlay)video.addEventListener('loadedmetadata',applyResume,{once:true});
        video.src=actual;
        video.load();
        return true;
      };
      if(isProtectedMp4(url)){
        const pending=mp4Ticket(url).then(value=>{const loaded=load(value.url);if(loaded)scheduleRefresh(value.expiresAt);return loaded;}).catch(()=>{
          if(current())video.dispatchEvent(new Event('error'));
          return false;
        });
        mp4Pending.set(video,pending);
        return pending;
      }
      if(isProtectedHls(url)&&isAppleNativeHls(video))inspectHlsExpiry();
      return load(url);
    }
    try {
      const Hls = await loadHlsLib();
      if (!current()) return false;
      if (Hls && Hls.isSupported()) {
        video.removeAttribute('src');
        const hls = new Hls({ enableWorker: true, maxBufferLength: 30, maxMaxBufferLength: 60 });
        hlsInstances.set(video, hls);
        if (resumeAt > 2) video.addEventListener('loadedmetadata',applyResume,{once:true});
        else hls.on(Hls.Events.MANIFEST_PARSED, applyResume);
        hls.on(Hls.Events.ERROR, (_ev, data) => {
          if (!data?.fatal) return;
          if (data.type === Hls.ErrorTypes.MEDIA_ERROR) { hls.recoverMediaError(); return; }
          const status=Number(data.response?.code || data.networkDetails?.status || 0);
          const now=Date.now();
          if (isProtectedHls(url) && [401,403].includes(status) && now-(lastTicketRetry.get(video)||0)>60000) {
            lastTicketRetry.set(video,now);
            const position=video.currentTime||resumeAt||0, playing=!video.paused||autoPlay;
            destroyHls(video);
            refreshViewer().then(()=>{
              if(video.isConnected && video.dataset.mediaSrc===url) setSource(video,url,{resumeAt:position,autoPlay:playing});
            }).catch(()=>video.dispatchEvent(new Event('error')));
            return;
          }
          destroyHls(video);
          video.dispatchEvent(new Event('error'));
        });
        if(isProtectedHls(url)&&Hls.Events.LEVEL_LOADED)hls.on(Hls.Events.LEVEL_LOADED,(_ev,data)=>{
          const first=data?.details?.fragments?.[0]?.url;
          try{
            const grant=new URL(first,location.href).searchParams.get("ticket");
            const expires=Number(grant?.split(".")[0]);
            if(expires>0)scheduleRefresh(expires);
          }catch{}
        });
        hls.loadSource(url);
        hls.attachMedia(video);
        return;
      }
    } catch {}
    video.src = url;
    video.load();
    if (resumeAt > 2 || autoPlay) video.addEventListener('loadedmetadata', applyResume, { once: true });
  }
  const time = seconds => {
    const value = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    const parts = [Math.floor(value / 3600), Math.floor(value % 3600 / 60), value % 60];
    return (parts[0] ? parts : parts.slice(1)).map((x,i)=>i ? String(x).padStart(2,'0') : String(x)).join(':');
  };
  function connect(root) {
    if (!root || root.dataset.connected) return;
    root.dataset.connected='1';
    const $ = s => root.querySelector(s);
    const video=$('video'), stage=$('.native-stage'), caption=$('.native-caption'), progress=$('.native-seek');
    const play=$('[data-player="play"]'), mute=$('[data-player="mute"]'), full=$('[data-player="full"]'), pip=$('[data-player="pip"]'), theater=$('[data-player="theater"]');
    const clock=$('.native-clock'), err=$('.native-error'), volume=$('.native-volume'), tooltip=$('.native-seek-tooltip');
    const shell=root.closest('.player-shell');
    const syncFrame=()=>{
      if(shell && video.videoWidth>0 && video.videoHeight>0)
        shell.style.setProperty('--video-ratio',String(video.videoWidth/video.videoHeight));
    };
    video.addEventListener('loadedmetadata',syncFrame);
    video.addEventListener('resize',syncFrame);
    syncFrame();
    const trackEl=video.querySelector('track');
    const track=trackEl?.track;
    const captionsOn=()=>Boolean(track) && root.dataset.captions==='true';
    if (track) track.mode='hidden';
    const update=()=>{
      const d=Number.isFinite(video.duration)?video.duration:0;
      progress.disabled=!d; progress.max=String(d||1);progress.value=String(video.currentTime||0);
      const played=d>0 ? (video.currentTime/d)*100 : 0;
      let buffered=played;
      if(d>0) for(let i=0;i<video.buffered.length;i++){
        if(video.buffered.start(i)<=video.currentTime+.15 && video.buffered.end(i)>=video.currentTime)
          buffered=Math.max(played,Math.min(100,video.buffered.end(i)/d*100));
      }
      progress.style.setProperty('--played',played+'%');
      progress.style.setProperty('--buffered',buffered+'%');
      clock.textContent=time(video.currentTime)+' / '+time(d);
      play.setAttribute('aria-label',video.paused?'Phát':'Tạm dừng');
      if(play.querySelector('svg'))play.dataset.paused=String(video.paused);
      else play.textContent=video.paused?'▶':'❚❚';
      if(volume) volume.value=String(video.muted?0:video.volume);
      if(mute){mute.setAttribute('aria-pressed',String(video.muted));mute.setAttribute('aria-label',video.muted?'Bật tiếng':'Tắt tiếng');}
    };
    const redraw=()=>{
      const t=captionsOn()&&track?.activeCues?.length
        ? Array.from(track.activeCues).map(c=>c.getCueAsHTML ? c.getCueAsHTML().textContent : c.text).join('\n') : '';
      caption.textContent=t||''; caption.hidden=!t;
    };
    track?.addEventListener('cuechange',redraw);
    trackEl?.addEventListener('load',()=>{root.dataset.captions='true';redraw();});
    trackEl?.addEventListener('error',()=>{root.dataset.captions='false';redraw()});
    let pending=false, timer=0, generation=0;
    const initialSource=video.dataset.mediaSrc || video.getAttribute('src');
    if (initialSource && (isHlsUrl(initialSource)||isProtectedMp4(initialSource))) {
      setSource(video, initialSource);
    }
    const notice=(text)=>{(err.querySelector('p')||err).textContent=text;err.hidden=false;};
    const clear=()=>{clearTimeout(timer);pending=false;};
    const tryStart=(retry=false)=>{
      const turn=++generation;
      pending=true;
      clearTimeout(timer);
      if (video.readyState<2 || retry) notice(retry ? 'Đang thử tải lại video…' : 'Đang tải video…');
      const currentSrc = video.dataset.mediaSrc || video.getAttribute('src') || initialSource;
      let ready=Promise.resolve(true);
      if (isProtectedMp4(currentSrc)) {
        ready=(retry||video.error)?setSource(video,currentSrc,{resumeAt:video.currentTime||0}):mp4Pending.get(video)||setSource(video,currentSrc);
      } else if (retry || video.error) {
        if (currentSrc && isHlsUrl(currentSrc)) {
          const resumeAt=video.currentTime||0;
          if(isProtectedHls(currentSrc)) refreshViewer().then(()=>{
            if(turn===generation && root.isConnected) setSource(video,currentSrc,{resumeAt,autoPlay:true});
          }).catch(()=>{});
          else setSource(video,currentSrc,{resumeAt,autoPlay:true});
        }
        else {
          if (!video.hasAttribute('src') && currentSrc) video.setAttribute('src',currentSrc);
          video.load();
        }
      }
      const fail=()=>{
        if(turn!==generation || !root.isConnected || !pending)return;
        clear();
        if(!retry) {tryStart(true);return;}
        generation++;
        video.pause();
        update();
        notice('Nguồn video chưa phản hồi. Bấm Phát để thử lại.');
      };
      timer=setTimeout(fail,11000);
      ready.then(ok=>{
        if(turn!==generation||!pending||!root.isConnected)return;
        if(ok===false){fail();return;}
        return video.play().then(()=>{if(turn!==generation)return;clear();err.hidden=true;scheduleHide();});
      }).catch(fail);
    };
    const toggle=()=>{
      if (!video.paused || pending) {generation++;clear();video.pause();err.hidden=true;return;}
      tryStart();
    };
    const jump=delta=>{
      if (Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+delta));
    };
    const controls=$('.native-controls');
    let hideTimer=0, mouseOverControls=false;
    const scheduleHide=()=>{
      clearTimeout(hideTimer);
      if(video.paused||video.ended||pending||mouseOverControls||controls?.querySelector(':focus-visible'))return;
      hideTimer=setTimeout(()=>{
        if(root.isConnected&&!video.paused&&!video.ended&&!pending&&!mouseOverControls&&!controls?.querySelector(':focus-visible'))
          root.dataset.controls='hidden';
      },3000);
    };
    const reveal=()=>{root.dataset.controls='visible';scheduleHide();};
    reveal();
    root.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')reveal();});
    root.addEventListener('pointerleave',()=>{mouseOverControls=false;scheduleHide();});
    root.addEventListener('focusin',reveal);
    root.addEventListener('focusout',()=>queueMicrotask(scheduleHide));
    controls?.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'){mouseOverControls=true;reveal();}});
    controls?.addEventListener('pointerleave',()=>{mouseOverControls=false;scheduleHide();});
    for(const name of ['playing','pause','ended','waiting','seeking','error']) video.addEventListener(name,reveal);
    video.addEventListener('progress',update);
    play.addEventListener('click',()=>{toggle();reveal();});
    // Double-click/tap the sides to seek five seconds; center keeps its normal action.
    const seekFeedback=document.createElement('span');
    seekFeedback.className='native-jump-feedback';
    seekFeedback.setAttribute('aria-hidden','true');
    seekFeedback.hidden=true;
    stage.append(seekFeedback);
    let feedbackTimer=0;
    const seekSide=side=>{
      if(!Number.isFinite(video.duration)||video.duration<=0)return;
      jump(side==='left'?-5:5);
      seekFeedback.dataset.side=side;
      seekFeedback.textContent=side==='left'?'«  −5s':'+5s  »';
      seekFeedback.hidden=false;
      clearTimeout(feedbackTimer);
      feedbackTimer=setTimeout(()=>{seekFeedback.hidden=true;},650);
      update();
      reveal();
    };
    const sideAt=event=>{
      const rect=video.getBoundingClientRect();
      if(!rect.width)return 'center';
      const fraction=(event.clientX-rect.left)/rect.width;
      return fraction<.4?'left':fraction>.6?'right':'center';
    };
    let clickTimer=0,lastTap=0,lastSide='',touchActive=false,tapTimer=0,lastTouch=-Infinity;
    video.addEventListener('pointerdown',event=>{touchActive=event.pointerType==='touch';});
    video.addEventListener('click',event=>{
      const side=sideAt(event);
      if(touchActive||event.pointerType==='touch'){
        touchActive=false;
        lastTouch=performance.now();
        clearTimeout(clickTimer);
        if(side!=='center'&&side===lastSide&&lastTouch-lastTap<350){
          clearTimeout(tapTimer);lastTap=0;lastSide='';seekSide(side);return;
        }
        lastTap=lastTouch;lastSide=side;clearTimeout(tapTimer);
        if(side==='center'){toggle();reveal();lastTap=0;lastSide='';}
        else{reveal();tapTimer=setTimeout(()=>{lastTap=0;lastSide='';},350);}
        return;
      }
      clearTimeout(clickTimer);
      if(event.detail>1)return;
      clickTimer=setTimeout(()=>{if(root.isConnected){toggle();reveal();}},500);
    });
    video.addEventListener('dblclick',event=>{
      event.preventDefault();
      if(touchActive||event.pointerType==='touch'||performance.now()-lastTouch<700)return;
      clearTimeout(clickTimer);
      const side=sideAt(event);
      if(side==='center')toggleFullscreen();
      else seekSide(side);
    });
    mute?.addEventListener('click',()=>{if(video.muted||video.volume===0){if(video.volume===0)video.volume=.5;video.muted=false;}else video.muted=true;update();reveal();});
    volume?.addEventListener('input',()=>{video.volume=Number(volume.value);video.muted=video.volume===0;});
    const toggleFullscreen=async()=>{
      try{
        if(document.fullscreenElement===root)await document.exitFullscreen();
        else if(root.requestFullscreen)await root.requestFullscreen();
        else if(video.webkitEnterFullscreen)video.webkitEnterFullscreen();
      }catch{}
      reveal();
    };
    full.addEventListener('click',toggleFullscreen);
    if(!root.requestFullscreen&&!video.webkitEnterFullscreen)full.hidden=true;
    const layout=root.closest('.watch-layout');
    const toggleTheater=()=>{
      if(!layout||!theater)return;
      const active=layout.classList.toggle('native-theater');
      theater.setAttribute('aria-pressed',String(active));
      theater.setAttribute('aria-label',active?'Thoát chế độ rạp phim':'Chế độ rạp phim');
      reveal();
    };
    if(theater){theater.hidden=!layout;theater.addEventListener('click',toggleTheater);}
    if(pip && document.pictureInPictureEnabled && typeof video.requestPictureInPicture==='function'){
      pip.hidden=false;
      pip.addEventListener('click',async()=>{
        try{
          if(document.pictureInPictureElement===video)await document.exitPictureInPicture();
          else if(video.readyState>=1)await video.requestPictureInPicture();
        }catch{notice('Trình phát nổi không khả dụng lúc này.');}
      });
      video.addEventListener('enterpictureinpicture',()=>pip.setAttribute('aria-pressed','true'));
      video.addEventListener('leavepictureinpicture',()=>pip.setAttribute('aria-pressed','false'));
    }
    progress.addEventListener('pointermove',event=>{
      if(!tooltip||!Number.isFinite(video.duration)||event.pointerType==='touch')return;
      const rect=progress.getBoundingClientRect(), x=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
      tooltip.textContent=time(video.duration*x);tooltip.style.left=Math.max(5,Math.min(95,x*100))+'%';tooltip.hidden=false;
    });
    progress.addEventListener('pointerleave',()=>{if(tooltip)tooltip.hidden=true;});
    progress.addEventListener('input',()=>{if(Number.isFinite(video.duration))video.currentTime=Number(progress.value);});
    for(const e of ['loadedmetadata','durationchange','play','pause','timeupdate','seeking','seeked','volumechange']){
      video.addEventListener(e,()=>{update();if(e==='timeupdate'||e==='seeked')redraw();});
    }
    video.addEventListener('error',()=>{if(!pending){update();notice('Chưa tải được video. Bấm Phát để thử lại.');}});
    root.addEventListener('keydown',event=>{
      if(event.target.closest('button,input,select,a'))return;
      if(event.key===' ' || event.key.toLowerCase()==='k'){event.preventDefault();toggle();}
      if(event.key==='ArrowLeft'){event.preventDefault();jump(-5);}
      if(event.key==='ArrowRight'){event.preventDefault();jump(5);}
      const key=event.key.toLowerCase();
      if(key==='j'||key==='l'){event.preventDefault();jump(key==='j'?-10:10);}
      if(key==='m'){event.preventDefault();mute?.click();}
      if(key==='f'){event.preventDefault();toggleFullscreen();}
      if(key==='t'){event.preventDefault();toggleTheater();}
      if(key==='arrowup'||key==='arrowdown'){event.preventDefault();video.volume=Math.max(0,Math.min(1,video.volume+(key==='arrowup'?.05:-.05)));video.muted=video.volume===0;}
      if(/^[0-9]$/.test(key)&&Number.isFinite(video.duration)){event.preventDefault();video.currentTime=video.duration*Number(key)/10;}
      reveal();
    });
    update();redraw();
  }
  window.CineZeroNative={connect, setSource, destroy: destroyHls};
})();
