/* Popcat Cursor, Cursor Team, cursor.cc #159595 (Creative Commons, no attribution).
   The source download is a single 32x32 .cur; the exact transparent preview
   is encoded here and a small local click animation supplies web motion. */
(() => {
  'use strict';
  const fine = window.matchMedia('(any-pointer: fine)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  const forced = window.matchMedia('(forced-colors: active)');
  const visual = new Image(32, 32);
  visual.id = 'cz-popcat-cursor';
  visual.alt = '';
  visual.setAttribute('aria-hidden', 'true');
  visual.draggable = false;
  visual.hidden = true;
  const nativeTargets = 'input,textarea,select,option,[contenteditable]:not([contenteditable=false]),video,audio,iframe,.native-player,.player-shell,.player-wrap';
  let loaded = false, shown = false, x = 0, y = 0, bounce = null;
  function hide() {
    shown = false;
    visual.hidden = true;
    document.body.classList.remove('cz-popcat-active');
    if (bounce) { bounce.cancel(); bounce = null; }
  }
  const allowed = target => loaded && fine.matches && !forced.matches && !document.hidden && !document.fullscreenElement
    && target instanceof Element && !target.closest(nativeTargets);
  function move(event) {
    if (event.pointerType !== 'mouse' || !allowed(event.target)) { hide(); return; }
    x = event.clientX; y = event.clientY;
    // The selected cursor's original hotspot is (0,0).
    visual.style.left = x + 'px';
    visual.style.top = y + 'px';
    if (!shown) {
      shown = true;
      visual.hidden = false;
      document.body.classList.add('cz-popcat-active');
    }
  }
  function press(event) {
    move(event);
    if (!shown || event.button !== 0 || reduced.matches || typeof visual.animate !== 'function') return;
    bounce?.cancel();
    bounce = visual.animate([{scale:'1'}, {scale:'.82 1.13',offset:.24}, {scale:'1.16 .89',offset:.62}, {scale:'1'}],
      {duration:230,easing:'cubic-bezier(.22,1,.36,1)'});
  }
  visual.onload = () => { document.body.append(visual); loaded = true; };
  visual.onerror = hide;
  visual.src = 'data:image/png;base64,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';
  document.addEventListener('pointermove', move, {passive:true});
  document.addEventListener('pointerover', move, {passive:true});
  document.addEventListener('pointerdown', press, {passive:true});
  document.addEventListener('pointerout', event => { if (!event.relatedTarget || !allowed(event.relatedTarget)) hide(); }, {passive:true});
  document.addEventListener('pointercancel', hide, {passive:true});
  document.addEventListener('visibilitychange', hide);
  document.addEventListener('fullscreenchange', hide);
  // Route changes and scroll can put a different element under a stationary pointer.
  window.addEventListener('hashchange', hide, {capture:true});
  window.addEventListener('blur', hide);
  window.addEventListener('scroll', () => {
    if (shown && !allowed(document.elementFromPoint(x,y))) hide();
  }, {passive:true,capture:true});
  fine.addEventListener('change', hide);
  forced.addEventListener('change', hide);
  reduced.addEventListener('change', () => { if (bounce) { bounce.cancel(); bounce = null; } });
})();
