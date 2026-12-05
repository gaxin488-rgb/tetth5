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
    const play=$('[data-player="play"]'), mute=$('[data-player="mute"]'), cc=$('[data-player="cc"]'), full=$('[data-player="full"]');
    const clock=$('.native-clock'), err=$('.native-error'), rate=$('.native-speed'), volume=$('.native-volume'), settings=$('.native-settings');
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
    const captionsOn=()=>cc ? cc.getAttribute('aria-pressed')==='true' : root.dataset.captions==='true';
    if (track) track.mode='hidden';
    else if(cc) cc.disabled=true;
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
      if(mute){mute.setAttribute('aria-pressed',String(video.muted));mute.textContent=video.muted?'Tắt tiếng':'Có tiếng';}
    };
    const redraw=()=>{
      const t=captionsOn()&&track?.activeCues?.length
        ? Array.from(track.activeCues).map(c=>c.getCueAsHTML ? c.getCueAsHTML().textContent : c.text).join('\n') : '';
      caption.textContent=t||''; caption.hidden=!t;
    };
    track?.addEventListener('cuechange',redraw);
    trackEl?.addEventListener('load',redraw);
    trackEl?.addEventListener('error',()=>{if(cc){cc.setAttribute('aria-pressed','false');cc.disabled=true;}root.dataset.captions='false';redraw()});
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
      if(video.paused||video.ended||pending||mouseOverControls||settings?.open||controls?.querySelector(':focus-visible'))return;
      hideTimer=setTimeout(()=>{
        if(root.isConnected&&!video.paused&&!video.ended&&!pending&&!mouseOverControls&&!settings?.open&&!controls?.querySelector(':focus-visible'))
          root.dataset.controls='hidden';
      },2600);
    };
    const reveal=()=>{root.dataset.controls='visible';scheduleHide();};
    reveal();
    root.addEventListener('pointermove',event=>{if(event.pointerType!=='touch')reveal();});
    root.addEventListener('pointerleave',()=>{mouseOverControls=false;scheduleHide();});
    root.addEventListener('focusin',reveal);
    root.addEventListener('focusout',()=>queueMicrotask(scheduleHide));
    controls?.addEventListener('pointerenter',event=>{if(event.pointerType!=='touch'){mouseOverControls=true;reveal();}});
    controls?.addEventListener('pointerleave',()=>{mouseOverControls=false;scheduleHide();});
    settings?.addEventListener('toggle',reveal);
    for(const name of ['playing','pause','ended','waiting','seeking','error']) video.addEventListener(name,reveal);
    video.addEventListener('progress',update);
    play.addEventListener('click',()=>{toggle();reveal();});
    video.addEventListener('click',event=>{
      if(event.pointerType==='touch' && root.dataset.controls==='hidden' && !video.paused){reveal();return;}
      toggle();reveal();
    });
    $('[data-player="back"]')?.addEventListener('click',()=>jump(-10));
    $('[data-player="ahead"]')?.addEventListener('click',()=>jump(10));
    mute?.addEventListener('click',()=>{video.muted=!video.muted;update();});
    cc?.addEventListener('click',()=>{cc.setAttribute('aria-pressed',String(!captionsOn()));redraw();});
    rate?.addEventListener('change',()=>{video.playbackRate=Number(rate.value)||1;if(settings)settings.open=false;});
    volume?.addEventListener('input',()=>{video.volume=Number(volume.value);video.muted=video.volume===0;});
    root.addEventListener('click',e=>{if(settings?.open&&!settings.contains(e.target))settings.open=false;});
    settings?.addEventListener('keydown',e=>{if(e.key==='Escape'){settings.open=false;settings.querySelector('summary')?.focus();}});
    full.addEventListener('click',async()=>{
      try {
        if(document.fullscreenElement)await document.exitFullscreen();
        else if(root.requestFullscreen)await root.requestFullscreen();
      } catch {}
    });
    if(!root.requestFullscreen)full.hidden=true;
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
    });
    update();redraw();
  }
  window.CineZeroNative={connect};
})();
