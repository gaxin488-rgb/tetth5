/* CineZero cinematic scroll: progressive enhancement, no scroll hijacking. */
(() => {
  'use strict';
  const app = document.getElementById('app');
  const bar = document.getElementById('cz-scroll-progress');
  if (!app || !bar || !window.matchMedia || !window.requestAnimationFrame) return;

  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const eligible = new Set(['home', 'browse', 'genres', 'favorites', 'search']);
  const targets = '.cinema-card, .cinema-actor-section-head, .cinema-resume > header';
  const seen = new WeakSet();
  let active = false, frame = 0, needsScan = true, hero = null;
  let range = 0, rangeDirty = true, lastProgress = '', lastDepth = '', depthHero = null;
  const canObserveSize = typeof ResizeObserver === 'function';
  const waiting = new Set();
  const clamp = (value, max) => Math.max(0, Math.min(max, value));
  const routeAllowed = () => eligible.has(location.hash.slice(1).split('/')[0] || 'home');
  const clearPending = () => {
    observer?.disconnect();
    for (const node of waiting) node.removeAttribute('data-cz-scroll');
    waiting.clear();
  };

  // Only animate after a card enters the viewport; never hide pending cards.
  const observer = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver(entries => {
        if (!active || motion.matches || !routeAllowed()) return;
        let order = 0;
        for (const entry of entries) {
          const node = entry.target;
          if (!entry.isIntersecting || !waiting.has(node)) continue;
          observer.unobserve(node);
          waiting.delete(node);
          if (!app.contains(node)) continue;
          seen.add(node);
          node.style.setProperty('--cz-scroll-order', String(Math.min(order++, 3)));
          node.setAttribute('data-cz-scroll', 'entered');
        }
      }, {threshold: 0.06, rootMargin: '0px 0px -12px 0px'})
    : null;

  function scan() {
    const shouldRun = routeAllowed() && !motion.matches;
    if (!shouldRun) {
      clearPending();
      if (hero) hero.style.removeProperty('--cz-scroll-depth');
      hero = null; depthHero = null; lastDepth = '';
      active = false;
      bar.hidden = true;
      return;
    }
    active = true;
    for (const node of waiting) {
      if (!app.contains(node)) {
        observer?.unobserve(node);
        waiting.delete(node);
      }
    }
    hero = app.querySelector('.cinema-feature');
    rangeDirty = true;
    if (!observer) return;
    const initialBottom = window.innerHeight;
    const pending = [];
    for (const node of app.querySelectorAll(targets)) {
      if (seen.has(node) || waiting.has(node)) continue;
      // Preserve immediate first-screen rendering and already-passed cards.
      if (node.getBoundingClientRect().top < initialBottom) {
        seen.add(node);
        continue;
      }
      pending.push(node);
    }
    // Finish layout reads before mutating the cards and observing intersections.
    for(const node of pending){waiting.add(node);node.setAttribute('data-cz-scroll','pending');observer.observe(node);}
  }

  function render() {
    frame = 0;
    if (needsScan) {
      needsScan = false;
      scan();
    }
    if (!active || motion.matches || !routeAllowed()) {
      bar.hidden = true;
      return;
    }
    const root = document.scrollingElement || document.documentElement;
    if (rangeDirty || !canObserveSize) {
      range = root.scrollHeight - root.clientHeight;
      rangeDirty = false;
    }
    const hidden = range <= 1;
    if (bar.hidden !== hidden) bar.hidden = hidden;
    const progress = 'scaleX(' + (range > 1 ? clamp(root.scrollTop / range, 1) : 0) + ')';
    if (progress !== lastProgress) { bar.style.transform = progress; lastProgress = progress; }
    if (hero) {
      const depth = (clamp(window.scrollY, 320) * 0.044).toFixed(2) + 'px';
      if (depthHero !== hero || depth !== lastDepth) {
        hero.style.setProperty('--cz-scroll-depth', depth);
        depthHero = hero; lastDepth = depth;
      }
    }
  }
  const schedule = (scanAgain = false) => {
    if (scanAgain) { needsScan = true; rangeDirty = true; }
    if (!frame) frame = window.requestAnimationFrame(render);
  };
  window.addEventListener('scroll', () => schedule(), {passive:true});
  window.addEventListener('resize', () => schedule(true), {passive:true});
  window.addEventListener('hashchange', () => schedule(true));
  if (motion.addEventListener) motion.addEventListener('change', () => schedule(true));
  else if (motion.addListener) motion.addListener(() => schedule(true));
  if (canObserveSize) {
    const sizes = new ResizeObserver(() => { rangeDirty = true; schedule(); });
    sizes.observe(app);
    if (document.body) sizes.observe(document.body);
  }
  if (typeof MutationObserver === 'function') new MutationObserver(records => {
    // Ignore changes to attributes / load state; only new catalogue content.
    const relevant=node=>node?.matches?.(targets)||node?.matches?.('.cinema-feature')||node?.querySelector?.(targets+', .cinema-feature');
    if(records.some(record=>record.target===app||[...record.addedNodes,...record.removedNodes].some(relevant)))schedule(true);
  }).observe(app, {childList:true, subtree:true});
  schedule();
})();
