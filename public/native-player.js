(function () {
  'use strict';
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
    const initialSource=video.getAttribute('src');
    const notice=(text)=>{(err.querySelector('p')||err).textContent=text;err.hidden=false;};
    const clear=()=>{clearTimeout(timer);pending=false;};
    const tryStart=(retry=false)=>{
      const turn=++generation;
      pending=true;
      clearTimeout(timer);
      if (video.readyState<2 || retry) notice(retry ? 'Đang thử tải lại video…' : 'Đang tải video…');
      if (retry || video.error) {
        if (!video.hasAttribute('src') && initialSource) video.setAttribute('src',initialSource);
        video.load();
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
      video.play().then(()=>{if(turn!==generation)return;clear();err.hidden=true;scheduleHide();}).catch(fail);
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
    let clickTimer=0, lastTap=0, lastSide='', touchActive=false, tapTimer=0;
    video.addEventListener('pointerdown',event=>{touchActive=event.pointerType==='touch';});
    video.addEventListener('click',event=>{
      if(touchActive || event.pointerType==='touch'){
        touchActive=false;
        const rect=video.getBoundingClientRect(), fraction=(event.clientX-rect.left)/rect.width;
        const side=fraction<.35?'left':fraction>.65?'right':'center';
        const now=performance.now();
        if(side!=='center' && side===lastSide && now-lastTap<350){
          clearTimeout(tapTimer);lastTap=0;lastSide='';jump(side==='left'?-10:10);reveal();return;
        }
        lastTap=now;lastSide=side;clearTimeout(tapTimer);
        if(side==='center'){toggle();reveal();lastTap=0;lastSide='';}
        else {reveal();tapTimer=setTimeout(()=>{lastTap=0;lastSide='';},350);}
        return;
      }
      clearTimeout(clickTimer);
      if(event.detail>1)return;
      clickTimer=setTimeout(()=>{if(root.isConnected){toggle();reveal();}},250);
    });
    video.addEventListener('dblclick',event=>{if(touchActive||event.pointerType==='touch')return;clearTimeout(clickTimer);toggleFullscreen();});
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
  window.CineZeroNative={connect};
})();
