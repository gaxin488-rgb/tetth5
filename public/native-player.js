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
    const clock=$('.native-clock'), err=$('.native-error'), rate=$('.native-speed');
    const trackEl=video.querySelector('track');
    const track=trackEl?.track;
    const captionsOn=()=>cc ? cc.getAttribute('aria-pressed')==='true' : root.dataset.captions==='true';
    if (track) track.mode='hidden';
    else if(cc) cc.disabled=true;
    const update=()=>{
      const d=Number.isFinite(video.duration)?video.duration:0;
      progress.disabled=!d; progress.max=String(d||1);progress.value=String(video.currentTime||0);
      progress.style.setProperty('--played',String(d > 0 ? (video.currentTime/d)*100 : 0)+'%');
      clock.textContent=time(video.currentTime)+' / '+time(d);
      play.setAttribute('aria-label',video.paused?'Phát':'Tạm dừng');
      play.textContent=video.paused?'▶':'❚❚';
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
    const notice=(text)=>{(err.querySelector('p')||err).textContent=text;err.hidden=false;};
    const clear=()=>{clearTimeout(timer);pending=false;};
    const failure=(turn)=>{
      if(turn!==generation || !root.isConnected || !pending)return;
      clear();
      const backup=root.dataset.driveBackup;
      if (backup) {
        const next=new URL(backup,location.href);
        if(next.origin===location.origin && next.searchParams.get('player')==='drive' && next.hash===location.hash) {
          next.searchParams.set('playbackFallback',location.hash);
          notice('Đang mở bằng Google Drive…');
          location.replace(next.href);
          return;
        }
      }
      notice('Không thể phát video. Hãy thử lại.');
    };
    const toggle=()=>{
      if (!video.paused || pending) {generation++;clear();video.pause();err.hidden=true;return;}
      const turn=++generation;
      pending=true;
      if (root.dataset.driveBackup && video.readyState<2)
        notice('Đang tải video từ Drive…');
      if(video.error)video.load();
      clearTimeout(timer);
      if(root.dataset.driveBackup) timer=setTimeout(()=>failure(turn),15000);
      video.play().then(()=>{if(turn!==generation)return;clear();err.hidden=true;}).catch(()=>failure(turn));
    };
    const jump=delta=>{
      if (Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+delta));
    };
    play.addEventListener('click',toggle);
    video.addEventListener('click',toggle);
    $('[data-player="back"]')?.addEventListener('click',()=>jump(-10));
    $('[data-player="ahead"]')?.addEventListener('click',()=>jump(10));
    mute?.addEventListener('click',()=>{video.muted=!video.muted;update();});
    cc?.addEventListener('click',()=>{cc.setAttribute('aria-pressed',String(!captionsOn()));redraw();});
    rate.addEventListener('change',()=>{video.playbackRate=Number(rate.value)||1;});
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
    video.addEventListener('error',()=>{if(pending)failure(generation);else err.hidden=false;});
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
