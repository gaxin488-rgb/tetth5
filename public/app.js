(() => {
  'use strict';
  const app = document.querySelector('#app');
  const toast = document.querySelector('#toast');
  const searchPanel = document.querySelector('#searchPanel');
  const searchInput = document.querySelector('#searchInput');
  const suggestions = document.querySelector('#searchSuggestions');
  let movies = [];
  let toastTimer;
  const subtitleCache = new Map();
  const movieDetailCache = new Map();
  const IS_FILE_PREVIEW = location.protocol === 'file:';
  // Strip marketing query tags without removing functional application parameters.
  function stripTrackingParams(url) {
    let changed = false;
    for (const [name, value] of [...url.searchParams]) {
      const key = name.toLowerCase();
      const source = value.trim().toLowerCase();
      if (key.startsWith('utm_') ||
          (['src', 'source', 'ref', 'referrer'].includes(key) &&
           /^(?:https?:\/\/)?(?:www\.)?(?:chatgpt(?:\.com)?|chat\.openai\.com)\/?$/i.test(source))) {
        url.searchParams.delete(name, value);
        changed = true;
      }
    }
    return changed;
  }
  if (!IS_FILE_PREVIEW) {
    try {
      const url = new URL(location.href);
      if (stripTrackingParams(url)) history.replaceState(history.state, '', url);
    } catch {}
  }
  const DRIVE_PREVIEW_ENABLED = (() => {
    if (IS_FILE_PREVIEW) return false;
    const key = 'cinezero_drive_preview';
    const url = new URL(location.href);
    if (!url.searchParams.has('cineDrive')) {
      try { return sessionStorage.getItem(key) === '1'; }
      catch { return false; }
    }
    const enabled = url.searchParams.get('cineDrive') === '1';
    try {
      if (enabled) sessionStorage.setItem(key, '1');
      else sessionStorage.removeItem(key);
    } catch {}
    url.searchParams.delete('cineDrive');
    try { history.replaceState(history.state, '', url); } catch {}
    return enabled;
  })();
  const assetUrl = value => {
    const url = String(value || '');
    return IS_FILE_PREVIEW && url.startsWith('/') ? `.${url}` : url;
  };

  const store = {
    get(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } },
    set(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
  };

  const esc = value => String(value ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
  const slugify = value => String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/đ/g,'d').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const allGenres = () => [...new Set(movies.flatMap(m => Array.isArray(m.genres) ? m.genres : String(m.genres || '').split('||')))].filter(Boolean);
  const runtime = m => m.type === 'series' ? `${m.episode_count || '?'} tập` : `${m.duration_minutes || '?'} phút`;
  const meta = m => [m.release_year, runtime(m)].filter(Boolean).join(' · ');
  const displayStatus = m => m.status !== 'published' ? 'Bản nháp' : m.quality === 'UNC'
    ? 'Bản không che / Đã tải lên (Uncensored / UNC)' : 'Đã xuất bản';
  const drivePreview = value => {
    try {
      const url = new URL(value);
      const match = url.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,})\/preview$/);
      if (url.origin === 'https://drive.google.com' && !url.username && !url.password && match) {
        const path = `https://drive.google.com/file/d/${match[1]}`;
        return { embed: `${path}/preview`, open: `${path}/view` };
      }
    } catch {}
    return null;
  };
  // Verified existing catalog sources. The worker separately enforces the
  // published record and exact Drive file ID; never source arbitrary URLs here.
  const standaloneDriveTitles = new Set(['ipzz-037', 'ipx-328', 'ipx-540', 'ipx-633', 'ipx-954', 'meyd-664']);
  const existingViCaptions = Object.freeze({
    'ssis-698': '/caps/ssis-698.vi.1e1fdf6499.vtt',
    'ssni-916': '/caps/ssni-916.vi.vtt',
    'abf-395': '/caps/abf-395.vi.vtt',
    'ipzz-965': '/media/subtitles/IPZZ-965.vi.vtt',
    'ssis-413': '/caps/ssis-413.vi.vtt',
    'stars-979': '/caps/stars-979.vi.vtt',
    'waaa-682': '/caps/waaa-682.vi.vtt',
    'dsod-060': '/caps/dsod-060.vi.vtt',
    'ssni-727': '/caps/ssni-727.vi.a4debf4c6f.vtt',
    'snos-377': '/caps/snos-377.vi.vtt',
    'ipzz-037': '/caps/ipzz-037.vi.vtt',
    'ipx-118': '/caps/ipx-118.vi.d1e9ca6d03.vtt',
    'abp-984': '/caps/abp-984.vi.ff16db25c1.vtt',
    'cawb-035': '/caps/cawb-035.vi.264c11213a.vtt',
    'dldss-234': '/caps/dldss-234.vi.7e8d553655.vtt',
    'iptd-999': '/caps/iptd-999.vi.vtt',
    'ipx-149': '/caps/ipx-149.vi.fc213de8a7.vtt',
    'ipx-177': '/caps/ipx-177.vi.vtt',
    'ipx-184': '/caps/ipx-184.vi.vtt',
    'ipx-588': '/caps/ipx-588.vi.555f64a928.vtt',
    'ipx-620': '/caps/ipx-620.vi.99cde3b1ef.vtt',
    'ipx-750': '/caps/ipx-750.vi.0eed52507a.vtt',
    'ipx-784': '/caps/ipx-784.vi.vtt',
    'ipx-811': '/caps/ipx-811.vi.vtt',
    'ipx-873': '/caps/ipx-873.vi.vtt',
    'ipx-939': '/caps/ipx-939.vi.vtt',
    'ipzz-003': '/caps/ipzz-003.vi.35d2a384bc.vtt',
    'jur-897': '/caps/jur-897.vi.823b2989f2.vtt',
    'midv-592': '/caps/midv-592.vi.2d5a524ac4.vtt',
    'snis-557': '/caps/snis-557.vi.f839491528.vtt',
    'ssni-497': '/caps/ssni-497.vi.7bda1c02bf.vtt',
    'ipx-328': '/caps/ipx-328.vi.212d20eb97.vtt',
    'ipx-540': '/caps/ipx-540.vi.vtt',
    'ipx-633': '/caps/ipx-633.vi.vtt',
    'ipx-954': '/caps/ipx-954.vi.vtt',
    'meyd-664': '/caps/meyd-664.vi.29457a195c.vtt',
    'juq-471': '/media/subtitles/JUQ-471.vi.vtt',
    'pred-785': '/caps/pred-785.vi.9124734fea.vtt',
    'mida-117': '/media/subtitles/MIDA-117.vi.vtt',
    'ipzz-934': '/media/subtitles/IPZZ-934.vi.vtt',
    'midv-250': '/media/subtitles/MIDV-250.vi.vtt',
    'mida-849': '/caps/mida-849.vi.022587c907.vtt',
    'midv-186': '/caps/midv-186.vi.3fd67bf73d.vtt',
    'pred-468': '/caps/pred-468.vi.8f67d40c3e.vtt',
    'prwf-017': '/caps/prwf-017.vi.ad29e92360.vtt',
    'snis-539': '/caps/snis-539.vi.114ef734d1.vtt',
    'adn-187': '/caps/adn-187.vi.bd75b977d5.vtt',
    'adn-807': '/caps/adn-807.vi.e650da5736.vtt',
    'cawd-931': '/caps/cawd-931.vi.741dd1cc2c.vtt',
    'jur-857': '/caps/jur-857.vi.9232d89473.vtt',
    'mide-307': '/caps/mide-307.vi.671ad31fc5.vtt',
    'midv-530': '/caps/midv-530.vi.20f3f503b6.vtt',
    'mikr-074': '/caps/mikr-074.vi.a772f923c6.vtt',
    'mikr-096': '/caps/mikr-096.vi.208c9fbef0.vtt',
    'mikr-130': '/caps/mikr-130.vi.746555d137.vtt',
    'snis-488': '/caps/snis-488.vi.6439a9bb94.vtt',
    'snis-872': '/caps/snis-872.vi.ee9a614455.vtt',
    'snos-424': '/caps/snos-424.vi.30b7d2e6f1.vtt',
    'ssni-865': '/caps/ssni-865.vi.18c391d3cb.vtt',
    'stars-896': '/caps/stars-896.vi.613fafad5a.vtt',
    'abf-017': '/caps/abf-017.vi.48ded86c41.vtt',
    'atid-327': '/caps/atid-327.vi.6ae472be69.vtt',
    'ipx-534': '/caps/ipx-534.vi.3df1feec1e.vtt',
    'mida-278': '/caps/mida-278.vi.c39adbc63e.vtt',
    'midv-400': '/caps/midv-400.vi.7fbaa0025f.vtt',
    'midv-850': '/caps/midv-850.vi.92230e898b.vtt',
    'midv-999': '/caps/midv-999.vi.42ba05d440.vtt',
    'snis-776': '/caps/snis-776.vi.5d770e6efc.vtt',
    'mida-823': '/caps/mida-823.vi.533b6f466c.vtt',
    'midv-057': '/caps/midv-057.vi.32d1496fb1.vtt',
    'sone-308': '/caps/sone-308.vi.67ad59404f.vtt',
    'stars-947': '/caps/stars-947.vi.1dabe1f53d.vtt',
    'ebod-531': '/caps/ebod-531.vi.bd3911cfb5.vtt',
    'ipx-528': '/caps/ipx-528.vi.67ff79ef56.vtt',
    'ipx-776': '/caps/ipx-776.vi.ed86cf4b58.vtt',
    'ipz-127': '/caps/ipz-127.vi.af46a7edf4.vtt',
    'miab-317': '/caps/miab-317.vi.5bf93eb2a9.vtt',
    'midv-786': '/caps/midv-786.vi.a294e6d958.vtt',
    'mikr-031': '/caps/mikr-031.vi.64f259dac2.vtt',
    'snos-334': '/caps/snos-334.vi.5cb8323638.vtt',
    'ssis-158': '/caps/ssis-158.vi.e0aef47655.vtt',
    'ssis-586': '/caps/ssis-586.vi.6cdc715427.vtt',
    'sspd-157': '/caps/sspd-157.vi.3e2e130304.vtt',
    'stars-804': '/caps/stars-804.vi.171146adb8.vtt',
    'start-135': '/caps/start-135.vi.20e2d5026a.vtt',
    'ipx-493': '/caps/ipx-493.vi.d11af49b2a.vtt',
    'ipx-867': '/caps/ipx-867.vi.1ffa3ed0ae.vtt',
    'midv-140': '/caps/midv-140.vi.ad4e10ba92.vtt',
    'pred-483': '/caps/pred-483.vi.258d8816d8.vtt',
    'shkd-744': '/caps/shkd-744.vi.8f2a47a091.vtt',
    'sone-705': '/caps/sone-705.vi.325a67cb94.vtt',
    'sone-948': '/caps/sone-948.vi.36e40d3a1a.vtt',
    'start-415': '/caps/start-415.vi.8cda8663d4.vtt',
    'midv-639': '/caps/midv-639.vi.3c917a623d.vtt',
    'start-463': '/caps/start-463.vi.8ba3a4a2fb.vtt',
    'ssis-280': '/caps/ssis-280.vi.ef603cfec7.vtt',
    'ssis-468': '/caps/ssis-468.vi.afa33057b7.vtt',
    'ssis-352': '/caps/ssis-352.vi.1f35082130.vtt',
    'snis-645': '/caps/snis-645.vi.2e6cf89c53.vtt'
  });
  function vietnameseTrack(slug, episodeNumber) {
    if (slug === 'yosuga-no-sora' && Number.isInteger(episodeNumber) && episodeNumber >= 2 && episodeNumber <= 12) {
      return `/caps/yosuga-no-sora-${String(episodeNumber).padStart(2, '0')}.vi.vtt`;
    }
    return Object.hasOwn(existingViCaptions, slug) ? existingViCaptions[slug] : '';
  }
  const watchHref = m => !IS_FILE_PREVIEW && m.slug === 'yosuga-no-sora'
    ? '/_drive-test' : `#watch/${encodeURIComponent(m.slug)}${m.type === 'series' ? '/1' : ''}`;

  function normalizeMovieData(movie) {
    return {
      ...movie,
      poster_url: assetUrl(movie.poster_url),
      backdrop_url: assetUrl(movie.backdrop_url),
      genres: Array.isArray(movie.genres) ? movie.genres : String(movie.genres || '').split('||').filter(Boolean),
      tags: Array.isArray(movie.tags) ? movie.tags : String(movie.tags || '').split('||').filter(Boolean),
      episodes: Array.isArray(movie.episodes) ? movie.episodes.map(episode => ({
        ...episode,
        video_url: assetUrl(episode.video_url)
      })) : []
    };
  }

  function notify(message) {
    clearTimeout(toastTimer); toast.textContent = message; toast.classList.add('show');
    toastTimer = setTimeout(() => toast.classList.remove('show'), 2400);
  }

  async function loadMovies() {
    if (IS_FILE_PREVIEW && Array.isArray(window.CINEZERO_SAMPLE_MOVIES)) {
      movies = structuredClone(window.CINEZERO_SAMPLE_MOVIES);
    } else {
      try {
        const response = await fetch('/api/movies', { headers: { accept:'application/json' } });
        if (!response.ok) throw new Error(`API ${response.status}`);
        const payload = await response.json();
        movies = Array.isArray(payload) ? payload : payload.movies;
      } catch (error) {
        try {
          const fallback = await fetch('./data/movies.json');
          movies = await fallback.json();
        } catch {
          movies = structuredClone(window.CINEZERO_SAMPLE_MOVIES || []);
        }
        console.warn('Đang dùng dữ liệu mẫu:', error.message);
      }
    }
    movies = movies.map(normalizeMovieData);
    if (!movies.length) throw new Error('Thư viện trống.');
  }

  function isFavorite(slug) { return store.get('cinezero_favorites', []).includes(slug); }
  const favoriteMotion = new WeakMap();
  function pulseFavorite(button, saved) {
    if (!button || reduceMotion()) return;
    const icon = button.querySelector('.cz-icon');
    if (!icon?.animate) return;
    favoriteMotion.get(icon)?.cancel();
    const frames = saved ? [{scale:'1'}, {scale:'1.22',offset:.45}, {scale:'1'}] : [{scale:'1'}, {scale:'.86',offset:.45}, {scale:'1'}];
    favoriteMotion.set(icon, icon.animate(frames, {duration:260,easing:'cubic-bezier(.22,1,.36,1)'}));
  }

  function toggleFavorite(slug, button) {
    const current = store.get('cinezero_favorites', []);
    const next = current.includes(slug) ? current.filter(x => x !== slug) : [...current, slug];
    store.set('cinezero_favorites', next);
    button?.classList.toggle('active', next.includes(slug));
    if (button) { button.innerHTML = czIcon('heart'); button.setAttribute('aria-pressed', String(next.includes(slug))); pulseFavorite(button, next.includes(slug)); }
    notify(next.includes(slug) ? 'Đã thêm vào danh sách' : 'Đã xóa khỏi danh sách');
  }

  const filmHref = m => `#movie/${encodeURIComponent(m.slug)}`;
  const typeLabel = m => m.type === 'series' ? 'Phim bộ' : 'Phim lẻ';
  const searchKey = input => String(input || '').toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').trim();
  // Build search keys lazily once per immutable catalogue record. Empty queries
  // do not normalize thousands of titles during the initial browse render.
  const searchIndex = new WeakMap();
  function lookup(m, key) {
    if (!key) return true;
    let text = searchIndex.get(m);
    if (text === undefined) {
      text = searchKey([m.title, m.original_title, m.country, ...m.genres, ...m.tags].join(' '));
      searchIndex.set(m, text);
    }
    return text.includes(key);
  }

  const czIcon = name => '<svg class="cz-icon" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + ({"home":"<path d=\"m3 10 9-7 9 7v10H6a3 3 0 0 1-3-3Z\"/><path d=\"M9 20v-7h6v7\"/>","series":"<rect x=\"3\" y=\"6\" width=\"18\" height=\"14\" rx=\"3\"/><path d=\"m8 2 4 4 4-4m-8 11 3 2-3 2z\"/>","movie":"<rect x=\"3\" y=\"3\" width=\"18\" height=\"18\" rx=\"3\"/><path d=\"M7 3v18M17 3v18M3 8h4m-4 8h4m10-8h4m-4 8h4\"/>","heart":"<path d=\"M20.8 8.4c0 5-8.8 10-8.8 10s-8.8-5-8.8-10a4.8 4.8 0 0 1 8.8-2.5 4.8 4.8 0 0 1 8.8 2.5Z\"/>","search":"<circle cx=\"10.5\" cy=\"10.5\" r=\"6.5\"/><path d=\"m16 16 4.5 4.5\"/>","play":"<path d=\"m8 5 12 7-12 7z\" fill=\"currentColor\" stroke=\"none\"/>","right":"<path d=\"m9 5 7 7-7 7\"/>","close":"<path d=\"m6 6 12 12M18 6 6 18\"/>","info":"<circle cx=\"12\" cy=\"12\" r=\"9\"/><path d=\"M12 11v6m0-10h.01\"/>"}[name] || '') + '</svg>';

  // Keep image placeholders scoped to catalogue artwork, not the video player.
  const idolSheetLoads = new Map();
  const imageStateSelector = '[data-cz-poster-image],[data-cz-idol-sheet]';
  function setArtworkState(element, state) {
    if (element) element.dataset.czState = state;
  }
  function finishPoster(image, failed = false) {
    if (!image?.matches?.('[data-cz-poster-image]')) return;
    setArtworkState(image.closest('.cz-poster-media'), !failed && image.naturalWidth > 0 ? 'ready' : 'error');
  }
  function hydrateArtwork(element) {
    if (element.matches('[data-cz-poster-image]')) {
      // Covers immediate cache hits as well as ordinary load/error events.
      if (element.complete) finishPoster(element);
      return;
    }
    const sheet = Number(element.dataset.czIdolSheet);
    if (!Number.isInteger(sheet) || sheet < 0 || sheet >= 5) {
      setArtworkState(element, 'error');
      return;
    }
    let entry = idolSheetLoads.get(sheet);
    if (entry) {
      if (entry.state === 'loading') entry.waiting.add(element);
      else setArtworkState(element, entry.state);
      return;
    }
    entry = {state:'loading', waiting:new Set([element])};
    idolSheetLoads.set(sheet, entry);
    const image = new Image();
    entry.image = image;
    const settle = state => {
      if (entry.state !== 'loading') return;
      entry.state = state;
      for (const node of entry.waiting) if (node.isConnected) setArtworkState(node, state);
      entry.waiting.clear();
      image.onload = image.onerror = null;
      entry.image = null;
    };
    image.onload = () => settle(image.naturalWidth > 0 ? 'ready' : 'error');
    image.onerror = () => settle('error');
    image.src = './assets/idol/faces-' + sheet + '.webp';
    if (image.complete && image.naturalWidth > 0) settle('ready');
  }
  function scanArtwork(node) {
    if (node.nodeType !== 1) return;
    if (node.matches(imageStateSelector)) hydrateArtwork(node);
    node.querySelectorAll(imageStateSelector).forEach(hydrateArtwork);
  }
  // One delegated listener + observer for all route/filter redraws. No polling.
  app.addEventListener('load', event => finishPoster(event.target), true);
  app.addEventListener('error', event => finishPoster(event.target, true), true);
  const artworkObserver = new MutationObserver(records => {
    for (const record of records) for (const node of record.addedNodes) scanArtwork(node);
  });
  artworkObserver.observe(app, {childList:true, subtree:true});
  scanArtwork(app);

  function card(m, index = 0, savedSlugs = null) {
    // Cap the stagger so large catalogues never wait for an entire grid.
    const enter = index < 12 ? ` data-cz-enter style="--cz-card-order:${index}"` : '';
    const saved = savedSlugs ? savedSlugs.has(m.slug) : isFavorite(m.slug);
    return `<article class="movie-card cinema-card"${enter} data-cz-backdrop="${esc(m.backdrop_url || '')}">
      <div class="poster-wrap">
        <a class="cz-poster-media" data-cz-state="${m.poster_url ? 'loading' : 'error'}" href="${filmHref(m)}" aria-label="Xem chi tiết ${esc(m.title)}">${m.poster_url ? `<img data-cz-poster-image src="${esc(m.poster_url)}" alt="" width="300" height="450" loading="lazy" decoding="async" fetchpriority="low">` : ''}<span class="cz-poster-placeholder" aria-hidden="true">Chưa có ảnh</span><span class="poster-play" aria-hidden="true">${czIcon("play")}</span></a>
        <span class="quality">${esc([m.age_rating === 'R18' ? 'R18' : '', m.quality || typeLabel(m)].filter(Boolean).join(' · '))}</span>
        <button class="favorite-button ${saved ? 'active' : ''}" data-favorite="${esc(m.slug)}" aria-label="Lưu ${esc(m.title)}" aria-pressed="${saved}">${czIcon('heart')}</button>
      </div>
      <h3><a href="${filmHref(m)}">${esc(m.title)}</a></h3>
      <div class="card-meta"><span>${esc(m.release_year || '—')}</span><span aria-hidden="true">·</span><span>${esc(m.type === 'series' && m.episode_count ? `${m.episode_count} tập` : typeLabel(m))}</span></div>
    </article>`;
  }

  function cardList(items) {
    const savedSlugs = new Set(store.get('cinezero_favorites', []));
    return items.map((m, i) => card(m, i, savedSlugs)).join('');
  }

  function recentWatches() {
    const saved = store.get('cinezero_progress', {});
    if (!saved || typeof saved !== 'object') return [];
    return Object.entries(saved).reverse().flatMap(([id, seconds]) => {
      const [slug, episode] = id.split(':');
      const m = movies.find(movie => movie.slug === slug);
      if (!m || !Number.isFinite(seconds) || seconds < 10) return [];
      const ep = /^\d{1,3}$/.test(episode || '') ? Number(episode) : 0;
      return [{m, ep, mins: Math.floor(seconds / 60), secs: String(seconds % 60).padStart(2, '0')}];
    }).slice(0, 3);
  }

  const PAGE_SIZE = 24;
  function pageSlice(list, requestedPage = 1) {
    const total = list.length;
    const pageCount = Math.max(1, Math.ceil(total / PAGE_SIZE));
    const requested = Number(requestedPage);
    const page = Math.min(pageCount, Math.max(1, Number.isSafeInteger(requested) ? requested : 1));
    const start = (page - 1) * PAGE_SIZE;
    const end = Math.min(start + PAGE_SIZE, total);
    return { page, pageCount, total, start, end, items: list.slice(start, end) };
  }

  function paginationMarkup(info, hrefForPage) {
    const { page, pageCount, start, end, total } = info;
    if (pageCount <= 1) return '';
    const control = (target, label, ariaLabel, active = false, disabled = false) => {
      const attrs = `class="cinema-page-link" aria-label="${esc(ariaLabel)}"${active ? ' aria-current="page"' : ''}`;
      if (disabled) return `<span ${attrs} aria-disabled="true">${label}</span>`;
      return hrefForPage
        ? `<a ${attrs} href="${esc(hrefForPage(target))}">${label}</a>`
        : `<button type="button" ${attrs} data-page="${target}">${label}</button>`;
    };
    const numbers = [...new Set([1, pageCount, ...Array.from({length: 5}, (_, i) => page - 2 + i).filter(n => n >= 1 && n <= pageCount)])].sort((a,b) => a-b);
    const links = numbers.map((n, i) => `${i && n - numbers[i-1] > 1 ? '<span class="cinema-page-gap" aria-hidden="true">…</span>' : ''}${control(n, n, `Trang ${n}`, n === page)}`).join('');
    return `<nav class="cinema-pagination" aria-label="Phân trang"><p class="cinema-page-summary">Hiển thị ${start + 1}–${end} / ${total} mục · Trang ${page}/${pageCount}</p><div class="cinema-page-controls">${control(page-1, '‹ Trước', 'Trang trước', false, page === 1)}${links}${control(page+1, 'Sau ›', 'Trang sau', false, page === pageCount)}</div></nav>`;
  }
  function home(requestedPage = 1) {
    const featured = movies.find(m => Number(m.featured) === 1) || movies[0];
    if (!featured) { app.innerHTML = '<div class="cinema-container cinema-home"><div class="empty-state"><h2>Thư viện đang trống</h2><p>Nội dung sẽ xuất hiện tại đây khi được thêm vào.</p></div></div>'; return; }
    const recent = recentWatches();
    const posters = [featured, ...movies.filter(m => m.slug !== featured.slug)].filter(m => m.poster_url);
    const page = pageSlice(posters, requestedPage);
    app.innerHTML = `<div class="cinema-home cinema-container">
      ${page.page === 1 ? `<section class="cinema-feature" aria-labelledby="cinemaFeatured" style="--cz-feature-image:${esc(`url(${JSON.stringify(featured.backdrop_url || featured.poster_url || '')})`)}">
        <div class="cinema-feature-copy">
          <span class="cinema-kicker"><i aria-hidden="true"></i> TÂM ĐIỂM THƯ VIỆN</span>
          <h1 id="cinemaFeatured">${esc(featured.title)}</h1>
          <div class="cinema-facts"><span>${esc(typeLabel(featured))}</span>${featured.release_year ? `<span>${esc(featured.release_year)}</span>`:''}${featured.quality ? `<span class="cinema-quality">${esc(featured.quality)}</span>`:''}</div>
          <p>${esc(featured.description)}</p>
          <div class="hero-actions"><a class="button primary cinema-play-button" href="${watchHref(featured)}" aria-label="Xem phim"><svg class="cinema-play" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M8 5 L19 12 L8 19 Z" fill="currentColor" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg></a><a class="button secondary" href="${filmHref(featured)}">${czIcon("info")} Chi tiết</a></div>
        </div>
        ${featured.poster_url ? `<a class="cinema-feature-poster cz-poster-media" data-cz-state="loading" href="${filmHref(featured)}" aria-label="Xem chi tiết ${esc(featured.title)}"><img data-cz-poster-image src="${esc(featured.poster_url)}" alt="" width="300" height="450" decoding="async"><span class="cz-poster-placeholder" aria-hidden="true">Chưa có ảnh</span></a>` : ''}
      </section>` : ''}
      ${posters.length ? `<div class="cinema-poster-below">${cardList(page.items)}</div>${paginationMarkup(page, n => n === 1 ? '#home' : `#home/${n}`)}` : ''}
      ${recent.length ? `<section class="cinema-resume"><header class="cinema-section-head"><div><span class="cinema-kicker">CỦA BẠN</span><h2>Xem tiếp</h2></div></header><div>${recent.map(({m,ep,mins,secs})=>`<a href="#watch/${encodeURIComponent(m.slug)}${ep ? `/${ep}`:''}"><img src="${esc(m.poster_url)}" alt="" loading="lazy"><span><strong>${esc(m.title)}</strong><small>${ep ? `Tập ${String(ep).padStart(2,'0')} · `:''}${mins}:${secs}</small></span>${czIcon("play")}</a>`).join('')}</div></section>`:''}
    </div>`;
    bindCards();
  }

  function buildCatalogActorParser() {
    const key = value => String(value ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('vi').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
    // Names confirmed in the library metadata, including standalone stage names.
    const names = `Ai Sayama|Ai Uehara|Aika Yamagishi|Aika Yumeno|Aimi Yoshikawa|Aino Kishi|Airi Suzumura|Aki Sasaki|Akane Mitani|Anri Okita|Arisu Miyuki|Asahi Mizuno|Aya Sakurai|Ayami Mori|Chan Yota|Eimi Fukada|Emika Shirakami|Ena Satsuki|Erika Momotani|Fumika Kashiwagi|Fuua Kaede|Haruka Riri|Hibiki Otsuki|Hikari Aozora|Hikari Kisaki|Hikaru Nagi|Hinako Mori|Honoka Tsuji|Ichika|Ichika Hoshimiya|Ichika Matsumoto|Jessica Kizaki|Kana Mito|Kana Momonogi|Kanna Seto|Kaori Maeda|Karen Kaede|Karen Yuzuriha|Kirara Asuka|Koharu Suzuki|Maika Kotani|Mao Hamasaki|Marina Ikeda|Mayu Minami|Mayuki Ito|Meguri|Miho Tono|Mina Kitano|Minami Aizawa|Mino Suzume|Mio Ishikawa|Miru|Miu Arioka|Mizuki Aiga|Mizuki Yayoi|Miyabi Midorikawa|Miyu Aizawa|Moa Wakatsuki|Momo Inoue|Momo Sakura|Nami Nanami|Nanami Misaki|Nana Miura|Nana Yagi|Nanoka Hatsumi|Nao Jinguji|Nao Satsuki|RION|Rara Anzai|Rei Kamiki|Rei Kuruki|Remu Suzumori|Rena Miyashita|Riho Shishido|Rino Sakurano|Saeko Matsushita|Saika Kawakita|Saki Seino|Sakura Kawaguchi|Sayuri Hayama|Shoko Takahashi|Sora Komatsu|Suzu Honjo|Suzu Takachiho|Tina Nanami|Tsubaki Sannomiya|Tsubasa Amami|Tsukasa Aoi|Umi Yatsugake|Yotsuha Kominato|Yu Namiki|Yu Shinoda|Yua Mikami|Yua Nanafuji|Yua Sakuya|Yua Shimizu|Yui Hatano|Yui Nagase|Yui Tojo|Yumika Saeki|Yuria Satomi|Yuzu Ogura`.split('|');
    const known = new Map(names.map(name => [key(name), name]));
    const aliasGroups = [
      ['Tsumugi Akari', 'Akari Tsumugi'],
      ['Hashimoto Arina (Arata Arina)', 'Hashimoto Arina', 'Arata Arina'],
      ['Miu Shiromine', 'Miu Shiramine'],
      ['Aoi (Yuko Ono)', 'Aoi', 'Yuko Ono'],
      ['Rio (Tina Yuzuki)', 'Rio', 'Tina Yuzuki'],
      ['Himari Kinoshita (Himari Hanazawa)', 'Himari Kinoshita', 'Himari Hanazawa']
    ];
    for (const [canonical, ...aliases] of aliasGroups) {
      for (const name of [canonical, ...aliases]) known.set(key(name), canonical);
    }
    const blocked = new Set(`Japan|Japanese|JP|JPN|Nhật Bản|Nhat Ban|Vietnam|Việt Nam|Viet Nam|Korea|South Korea|Hàn Quốc|China|Trung Quốc|United States|USA|US|UK|Taiwan|Thailand|France|Germany|Hong Kong|Asia|Châu Á|Attackers|Idea Pocket|S1 NO.1 STYLE|S1 Number One Style|SOD Create|SODSTAR|SOD|Soft On Demand|Prestige|Moodyz|Moody's|Madonna|Premium|Tameike Goro|Celeb no Tomo|Hon Naka|Graffiti Japan|M's Video Group|AVS collector's|BeFree|DAHLIA|Das|E-BODY|Fitch|HEYZO|NPJ|OPPAI|kawaii|Re:Start|Tokyo Hot|Studio|Studio Name|Film Studio|Production|Video Group|JAV|R18|R-18|HD|FHD|UHD|4K|UNC|NTR|Idol|Ballet|Bus Tour|Cosplay|Homestay|Massage|Spa|nonfiction|lascivious heaven|After 6|Phim lẻ|Phim bộ|Phim Le|Phim Bo|Thể loại|The Loai|Diễn viên|Dien Vien|Phụ đề|Phu De|Vietsub|Uncensored|Censored|Kinh điển|Kinh Dien|Tài liệu|Tai Lieu|Độc quyền|Doc Quyen|Tâm lý|Tam Ly|Tình cảm|Tinh Cam|Gia đình|Gia Dinh|Công sở|Cong So|Họp lớp|Hop Lop|Sống chung|Song Chung|Nội y|Noi Y|Kỷ niệm|Ky Niem|Nghỉ dưỡng|Nghi Duong|Cận cảnh|Can Canh|Trải nghiệm|Trai Nghiem|Tăng ca|Tang Ca|Công tác|Cong Tac|Chung phòng|Chung Phong|Tình cũ|Tinh Cu|Anime|Drama|Action|Comedy|Romance|Movie|Series|Trailer|Documentary`.split('|').map(key));
    // A conservative fallback for new two-part romanized Japanese names; other
    // ambiguous terms are not promoted to actor groups without metadata evidence.
    const romaji = /^(?:[aeiou]|(?:sh|ch|ts|ky|gy|ny|hy|by|py|my|ry|[kgstzjdnhbpmyrwfv])[aeiou]|n|[kstp](?=[kstp]))+$/i;
    const plausibleNameWord = value => /^[A-Z][a-z]{1,23}$/.test(value) && romaji.test(value);
    function parseChunk(raw) {
      const value = String(raw ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
      if (!value || blocked.has(key(value))) return [];
      const exact = known.get(key(value));
      if (exact) return [exact];
      // Exclude film IDs, ratings, Vietnamese diacritics, sentence punctuation,
      // and other non-name material rather than extracting words from it.
      if (!/^[A-Za-z][A-Za-z\s()'’-]*$/.test(value)) return [];
      const words = value.match(/\([^()]+\)|[A-Za-z][A-Za-z'’-]*/g) || [];
      if (key(words.join(' ')) !== key(value)) return [];
      const parsed = [];
      for (let i = 0; i < words.length;) {
        let match = '';
        let width = 0;
        // Longest-first prevents mononyms such as Aoi from splitting a full name.
        for (let n = Math.min(4, words.length - i); n >= 1; n--) {
          const candidate = key(words.slice(i, i + n).join(' '));
          if (blocked.has(candidate)) { width = n; break; }
          const name = known.get(candidate);
          if (name) { match = name; width = n; break; }
        }
        if (width) {
          if (match) parsed.push(match);
          i += width;
          continue;
        }
        const pair = words.slice(i, i + 2);
        if (pair.length === 2 && pair.every(plausibleNameWord) && !blocked.has(key(pair.join(' '))) && pair.every(w => !blocked.has(key(w)))) {
          parsed.push(pair.join(' ')); i += 2; continue;
        }
        // Do not guess boundaries in a segment that contains unknown words.
        return [];
      }
      return parsed;
    }
    function fromField(field) {
      const values = Array.isArray(field) ? field : [field];
      return values.flatMap(value => String(value ?? '').normalize('NFKC')
        .replace(/(?:^|[|,;、/&]\s*)(?:diễn viên|dien vien|actors?|cast)\s*:\s*/giu, match => match.replace(/(?:diễn viên|dien vien|actors?|cast)\s*:\s*$/iu, ''))
        .split(/[|,;、/&\n\r]+/u).flatMap(parseChunk));
    }
    return function catalogActors(movie) {
      const tagged = fromField(movie.tags);
      const explicit = fromField(movie.actors);
      let candidates = [...tagged, ...explicit];
      if (!candidates.length && movie.type === 'movie') {
        const original = String(movie.original_title ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ');
        if (original && original.length <= 45 && original.split(/\s+/u).length <= 6 &&
            !/["“”„«»!?…:\[\].\r\n]/u.test(original) && key(original) !== key(movie.title)) {
          candidates = fromField(original);
        }
      }
      return [...new Map(candidates.map(name => [key(name), name])).values()];
    };
  }
  let parseCatalogActor = null;
  const catalogActors = movie => (parseCatalogActor ||= buildCatalogActorParser())(movie);
  let actorIndexSource = null, actorIndex = null;

  function browse(type = 'all', genreMode = false, initialGenre = '') {
    const filters = {all:'Thư viện phim', movie:'Phim lẻ', series:'Phim bộ'};
    if (!Object.hasOwn(filters, type)) type = 'all';
    const scope = type === 'all' ? movies : movies.filter(m => m.type === type);
    // Reuse the actor index across tabs; rebuild automatically if the movie
    // collection changes. This work is never done on the home route.
    if (type === 'movie' && actorIndexSource !== movies) {
      const entriesByMovie = new Map(scope.map(m => [m, catalogActors(m).map(name => [searchKey(name), name])]));
      const counts = new Map(), names = new Map();
      for (const entries of entriesByMovie.values()) {
        for (const [id, name] of entries) {
          names.set(id, name);
          counts.set(id, (counts.get(id) || 0) + 1);
        }
      }
      actorIndex = { entriesByMovie, counts, names, actors: [...names.entries()].sort((a,b) => (counts.get(b[0]) - counts.get(a[0])) || a[1].localeCompare(b[1], 'vi')) };
      actorIndexSource = movies;
    }
    const {entriesByMovie:actorEntriesByMovie, counts:actorCounts, names:actorNames, actors} =
      type === 'movie' ? actorIndex : {entriesByMovie:new Map(), counts:new Map(), names:new Map(), actors:[]};
    let activeActor = '';
    let currentPage = 1;
    let idolQuery = '', idolSort = 'popular', idolExpanded = false;
    const idolAvatar = (id, name) => {
      const index = window.CINEZERO_IDOL_AVATARS;
      const tile = index && Object.hasOwn(index, id) ? index[id] : null;
      if (Array.isArray(tile) && tile.length === 3 && tile.every(Number.isInteger)
          && tile[0] >= 0 && tile[0] < 5 && tile[1] >= 0 && tile[1] < 12 && tile[2] >= 0 && tile[2] < 10) {
        const [sheet, col, row] = tile;
        return `<span class="idol-avatar has-face" data-cz-idol-sheet="${sheet}" data-cz-state="loading" aria-hidden="true" style="--idol-image:url('./assets/idol/faces-${sheet}.webp');--idol-x:${col};--idol-y:${row}"></span>`;
      }
      return '<span class="idol-avatar is-placeholder" aria-hidden="true">?</span>';
    };
    const idolEntries = () => {
      const terms = searchKey(idolQuery).split(/\s+/).filter(Boolean);
      const matched = actors.filter(([,name]) => terms.every(t => searchKey(name).includes(t)));
      if (idolSort === 'name') matched.sort((a,b) => a[1].localeCompare(b[1],'vi') || a[0].localeCompare(b[0]));
      if (idolExpanded || terms.length) return {matched, visible:matched};
      const visible = matched.slice(0,8);
      if (activeActor && !visible.some(([id]) => id === activeActor)) {
        const selected = matched.find(([id]) => id === activeActor);
        if (selected) visible.splice(7,1,selected);
      }
      return {matched, visible};
    };
    const idolCards = entries => entries.map(([id,name]) => `<button type="button" class="idol-card" data-actor="${esc(id)}" aria-pressed="${id === activeActor}" title="${esc(name)}">${idolAvatar(id,name)}<span class="idol-copy"><strong>${esc(name)}</strong><small>${actorCounts.get(id) || 0} phim</small></span></button>`).join('');
    const actorMenu = actors.length ? `<section class="idol-explorer" id="idolExplorer" aria-labelledby="idolHeading">
      <div class="idol-toolbar">
        <div class="idol-heading"><h2 id="idolHeading">Diễn viên</h2><span class="idol-total">${actors.length} tên</span></div>
        <button type="button" class="idol-all" data-actor="" aria-pressed="true">Tất cả <span>${scope.length} phim</span></button>
        <label class="idol-search" aria-label="Tìm diễn viên">${czIcon('search')}<input id="idolSearch" type="search" placeholder="Tìm tên diễn viên" autocomplete="off"></label>
        <label class="idol-sort" aria-label="Sắp xếp diễn viên"><select id="idolSort"><option value="popular">Nhiều phim nhất</option><option value="name">Tên A–Z</option></select></label>
      </div>
      <div class="idol-list" id="idolList">${idolCards(idolEntries().visible)}</div>
      <div class="idol-footer"><p id="idolStatus" role="status">${Math.min(8,actors.length)} / ${actors.length} diễn viên</p><button class="idol-expand" id="idolExpand" type="button" aria-expanded="false" aria-controls="idolList"${actors.length<=8?' hidden':''}>Xem tất cả <span aria-hidden="true">⌄</span></button></div>
    </section>` : '';
    const genreOptions = [...new Set(scope.flatMap(m => m.genres))].filter(Boolean).sort((a,b) => a.localeCompare(b,'vi'));
    const genreMenu = genreMode ? `<section class="cinema-genre-section" aria-labelledby="genreHeading"><h2 id="genreHeading">Chọn thể loại</h2><nav class="cinema-actor-menu cinema-genre-menu" aria-label="Các thể loại"><button type="button" data-genre="" aria-pressed="true">Tất cả</button>${genreOptions.map(g=>`<button type="button" data-genre="${esc(g)}" aria-pressed="false">${esc(g)}</button>`).join('')}</nav></section>` : '';
    const showFilters = type !== 'movie' && !genreMode;
    const filterBar = showFilters ? `<section class="cinema-filter-bar" aria-label="Bộ lọc thư viện">
        <div class="cinema-filter-fields"><label class="cinema-filter-search"><span>Tìm trong thư viện</span><input type="search" id="catalogFind" placeholder="Tên phim, diễn viên hoặc từ khóa"></label><label><span>Thể loại</span><select id="catalogGenre"><option value="">Tất cả thể loại</option>${genreOptions.map(g=>`<option value="${esc(g)}">${esc(g)}</option>`).join('')}</select></label><label><span>Sắp xếp</span><select id="catalogSort"><option value="library">Thứ tự thư viện</option><option value="new">Năm mới nhất</option><option value="name">Tên A–Z</option></select></label></div>
      </section>` : '';
    app.innerHTML = `<div class="cinema-container cinema-catalog"><h1 class="cinema-catalog-label">${genreMode ? 'Thể loại' : filters[type]}</h1>${genreMenu}${filterBar}<div class="cinema-results-head${actorMenu ? ' has-actor-menu' : ''}${type === 'movie' ? ' movie-actor-head' : ''}">${actorMenu}${type === 'movie' ? '' : '<p id="catalogCount" role="status"></p>'}${type === 'movie' ? '' : '<button class="cinema-reset" id="catalogReset" type="button" hidden>Đặt lại</button>'}</div><div id="catalogResults"></div></div>`;
    const find=showFilters ? app.querySelector('#catalogFind') : null, genre=showFilters ? app.querySelector('#catalogGenre') : null, sort=showFilters ? app.querySelector('#catalogSort') : null;
    const results=app.querySelector('#catalogResults'), count=app.querySelector('#catalogCount'), reset=app.querySelector('#catalogReset');
    const idolPanel=app.querySelector('#idolExplorer'), idolList=app.querySelector('#idolList'), idolSearch=app.querySelector('#idolSearch'), idolSortControl=app.querySelector('#idolSort'), idolExpand=app.querySelector('#idolExpand'), idolStatus=app.querySelector('#idolStatus');
    const updateIdolStatus = () => {
      if (!idolStatus) return;
      const { matched, visible } = idolEntries();
      const base = idolQuery.trim()
        ? `${matched.length} kết quả · ${actors.length} diễn viên`
        : `${visible.length} / ${actors.length} diễn viên`;
      idolStatus.textContent = activeActor ? `${base} · Đang chọn: ${actorNames.get(activeActor)}` : base;
    };
    const updateIdolGrid = () => {
      if (!idolList) return;
      const { matched, visible } = idolEntries();
      idolList.innerHTML = visible.length ? idolCards(visible) : '<p class="idol-empty">Không tìm thấy diễn viên.</p>';
      idolList.classList.toggle('is-expanded', idolExpanded || Boolean(idolQuery.trim()));
      idolList.scrollTop = 0;
      updateIdolStatus();
      if (idolExpand) {
        idolExpand.hidden = actors.length<=8 || Boolean(idolQuery.trim());
        idolExpand.setAttribute('aria-expanded', String(idolExpanded));
        idolExpand.innerHTML = idolExpanded ? 'Thu gọn <span aria-hidden="true">⌃</span>' : 'Xem tất cả <span aria-hidden="true">⌄</span>';
      }
    };
    const genreButtons = [...app.querySelectorAll('[data-genre]')];
    let activeGenre = genreMode && genreOptions.includes(initialGenre) ? initialGenre : '';
    const renderActorGroups = list => {
      const grouped = new Map();
      const ungrouped = [];
      for (const m of list) {
        const entries = actorEntriesByMovie.get(m) || [];
        const matched = activeActor ? entries.filter(([id]) => id === activeActor) : entries;
        if (!matched.length) {
          ungrouped.push(m);
          continue;
        }
        for (const [id, name] of matched) {
          if (!grouped.has(id)) grouped.set(id, { id, name, items: [] });
          grouped.get(id).items.push(m);
        }
      }
      const sections = [...grouped.values()].sort((a, b) => (b.items.length - a.items.length) || a.name.localeCompare(b.name, 'vi'));
      if (ungrouped.length) sections.push({ id: 'other', name: 'Khác', items: ungrouped });
      return `<div class="cinema-actor-sections">${sections.map(section => `<section class="cinema-actor-section" data-actor-section="${esc(section.id)}">
        <header class="cinema-actor-section-head">
          <h2>${esc(section.name)}</h2>
          <span class="cinema-actor-count">${section.items.length} video</span>
        </header>
        <div class="movie-grid cinema-grid">${cardList(section.items)}</div>
      </section>`).join('')}</div>`;
    };
    const repaint=()=>{
      app.querySelectorAll('[data-actor]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.actor === activeActor)));
      updateIdolStatus();
      const query = find?.value || '', selectedGenre = genreMode ? activeGenre : (genre?.value || ''), sortBy = sort?.value || 'library';
      genreButtons.forEach(b => b.setAttribute('aria-pressed',String(b.dataset.genre === selectedGenre)));
      const queryKey = searchKey(query);
      let list=scope.filter(m=>(!activeActor || (actorEntriesByMovie.get(m) || []).some(([id]) => id === activeActor)) && (!selectedGenre || m.genres.includes(selectedGenre)) && (lookup(m,queryKey) || (actorEntriesByMovie.get(m) || []).some(([id]) => id.includes(queryKey))));
      if(sortBy==='new') list.sort((a,b)=>(b.release_year || 0)-(a.release_year || 0));
      if(sortBy==='name') list.sort((a,b)=>a.title.localeCompare(b.title,'vi'));
      const page = pageSlice(list, currentPage);
      currentPage = page.page;
      if (count) count.textContent = list.length > PAGE_SIZE ? `${list.length} kết quả · Trang ${page.page}/${page.pageCount}` : `${list.length} kết quả`;
      if (reset) reset.hidden=!(activeActor || query || selectedGenre || sortBy!=='library');
      results.innerHTML=list.length
        ? (type === 'movie' && actors.length ? renderActorGroups(page.items) : `<div class="movie-grid cinema-grid">${cardList(page.items)}</div>`) + paginationMarkup(page)
        : '<div class="empty-state"><h2>Không tìm thấy phim</h2><p>Thử nhập tên khác hoặc bỏ bớt bộ lọc.</p></div>';
      bindCards();
    };
    const resetPage = () => { currentPage = 1; repaint(); };
    genreButtons.forEach(b => b.addEventListener('click',()=>{activeGenre = b.dataset.genre || '';resetPage();}));
    find?.addEventListener('input', resetPage); genre?.addEventListener('change',resetPage); sort?.addEventListener('change',resetPage);
    idolPanel?.addEventListener('click', event => {
      const button=event.target.closest('[data-actor]');
      if (!button || !idolPanel.contains(button)) return;
      const id=button.dataset.actor || '';
      activeActor = id && activeActor !== id ? id : '';
      // Search, sort and expansion stay intact during film filtering.
      resetPage();
    });
    idolSearch?.addEventListener('input',()=>{idolQuery=idolSearch.value;updateIdolGrid()});
    idolSortControl?.addEventListener('change',()=>{idolSort=idolSortControl.value==='name'?'name':'popular';updateIdolGrid()});
    idolExpand?.addEventListener('click',()=>{idolExpanded=!idolExpanded;updateIdolGrid()});

    reset?.addEventListener('click',()=>{activeActor='';activeGenre='';if(find)find.value='';if(genre)genre.value='';if(sort)sort.value='library';resetPage();find?.focus()});
    results.addEventListener('click', e => {
      const button = e.target.closest('[data-page]');
      if (!button) return;
      const nextPage = Number(button.dataset.page);
      if (!Number.isSafeInteger(nextPage) || nextPage === currentPage) return;
      currentPage = nextPage;
      repaint();
      results.querySelector('[aria-current="page"]')?.focus({preventScroll:true});
      results.scrollIntoView({block:'start'});
    });
    repaint();
  }

  function detail(slug) {
    const m = movies.find(item => item.slug === slug);
    if (!m) return notFound();
    app.innerHTML = `<section class="detail-hero" style="--cz-detail-image:${esc(`url(${JSON.stringify(m.backdrop_url || m.poster_url || '')})`)}"><div class="detail-layout">
      <img class="detail-poster" src="${esc(m.poster_url)}" alt="Poster ${esc(m.title)}"><div class="detail-info"><span class="eyebrow">${m.type === 'series' ? 'Phim bộ' : 'Phim lẻ'}</span><h1>${esc(m.title)}</h1><div class="original">${esc(m.original_title || '')}</div>
      <div class="meta"><span>${esc(m.release_year)}</span><span class="pill">${esc(m.age_rating)}</span><span class="pill">${esc(m.quality)}</span><span>${esc(meta(m))}</span></div>
      <p class="description">${esc(m.description)}</p><div class="hero-actions detail-icon-actions"><a class="button primary detail-icon-button detail-play-button" href="${watchHref(m)}" aria-label="Xem ngay" title="Xem ngay">${czIcon("play")}</a><button type="button" class="button secondary detail-icon-button detail-favorite-button" id="detailFavorite" aria-pressed="${isFavorite(m.slug)}" aria-label="${isFavorite(m.slug)?'Bỏ yêu thích':'Thêm vào yêu thích'}" title="${isFavorite(m.slug)?'Bỏ yêu thích':'Thêm vào yêu thích'}">${czIcon('heart')}</button></div></div></div></section>
      <section class="detail-body"><div class="section-head"><div><h2>Thông tin phim</h2><p>Thể loại, thời lượng và thông tin phát hành.</p></div></div><div class="facts">
      <div class="fact"><span>Thể loại</span>${esc(m.genres.join(', '))}</div>${m.tags?.length ? `<div class="fact"><span>Từ khóa</span>${esc(m.tags.join(', '))}</div>` : ''}<div class="fact"><span>Quốc gia</span>${esc(m.country || 'Đang cập nhật')}</div><div class="fact"><span>Thời lượng</span>${esc(runtime(m))}</div><div class="fact"><span>Trạng thái</span>${esc(displayStatus(m))}</div></div></section>`;
    document.querySelector('#detailFavorite').addEventListener('click', e => {
      toggleFavorite(m.slug);
      const saved = isFavorite(m.slug);
      const label = saved ? 'Bỏ yêu thích' : 'Thêm vào yêu thích';
      e.currentTarget.setAttribute('aria-pressed', String(saved));
      e.currentTarget.setAttribute('aria-label', label);
      e.currentTarget.setAttribute('title', label);
      pulseFavorite(e.currentTarget, saved);
    });
  }

  async function loadMovieDetails(slug) {
    if (movieDetailCache.has(slug)) return movieDetailCache.get(slug);
    const current = movies.find(item => item.slug === slug);
    if (IS_FILE_PREVIEW) {
      const local = normalizeMovieData(current || {});
      movieDetailCache.set(slug, local);
      return local;
    }
    try {
      const response = await fetch(`/api/movies/${encodeURIComponent(slug)}`, { headers: { accept: 'application/json' } });
      if (!response.ok) throw new Error(`API ${response.status}`);
      const movie = normalizeMovieData(await response.json());
      movieDetailCache.set(slug, movie);
      const index = movies.findIndex(item => item.slug === slug);
      if (index >= 0) movies[index] = { ...movies[index], ...movie };
      return movie;
    } catch (error) {
      console.warn('Không tải được danh sách tập:', error.message);
      const fallback = normalizeMovieData(current || {});
      movieDetailCache.set(slug, fallback);
      return fallback;
    }
  }

  async function attachSubtitles(video, slug, episodeNumber = 0) {
    if (IS_FILE_PREVIEW || !video?.isConnected) return;
    try {
      const cacheKey = `${slug}:${episodeNumber || 0}`;
      if (!subtitleCache.has(cacheKey)) {
        const query = episodeNumber > 0 ? `?episode=${encodeURIComponent(episodeNumber)}` : '';
        const response = await fetch(`/api/movies/${encodeURIComponent(slug)}/subtitles${query}`, { headers: { accept: 'application/json' } });
        if (!response.ok) throw new Error(`API ${response.status}`);
        const payload = await response.json();
        subtitleCache.set(cacheKey, Array.isArray(payload.subtitles) ? payload.subtitles : []);
      }
      if (!video.isConnected) return;
      const panel = video.closest('.watch-page');
      const select = panel.querySelector('#subtitleSelect');
      const status = panel.querySelector('#subtitleStatus');
      const unique = new Set();
      const tracks = (subtitleCache.get(cacheKey) || []).filter(track => {
        if (!track.url?.startsWith('/media/subtitles/') || unique.has(track.url)) return false;
        unique.add(track.url);
        return true;
      });
      if (!tracks.length) {
        status.textContent = 'Chưa có phụ đề rời cho video này.';
        return;
      }
      tracks.forEach((track, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = track.label || track.language_code || 'Phụ đề';
        select.appendChild(option);
      });
      let active = null;
      select.disabled = false;
      select.addEventListener('change', () => {
        if (active) {
          if (active.track) active.track.mode = 'disabled';
          active.remove();
          active = null;
        }
        const track = select.value === 'off' ? null : tracks[Number(select.value)];
        status.textContent = track ? 'Đang tải phụ đề…' : 'Phụ đề rời đang tắt.';
        if (!track) return;
        const element = document.createElement('track');
        active = element;
        element.kind = 'subtitles';
        element.src = track.url;
        element.srclang = track.language_code || 'und';
        element.label = track.label || track.language_code || 'Phụ đề';
        element.addEventListener('load', () => {
          if (active === element) status.textContent = 'Đã tải phụ đề rời.';
        });
        element.addEventListener('error', () => {
          if (active !== element) return;
          element.remove();
          active = null;
          select.value = 'off';
          status.textContent = 'Không tải được phụ đề rời.';
        });
        video.appendChild(element);
        if (element.track) element.track.mode = 'showing';
      });
      status.textContent = 'Phụ đề rời đang tắt.';
    } catch (error) {
      console.warn('Không tải được phụ đề:', error.message);
    }
  }

  function watchRecommendations(m) {
    const genres = new Set(m.genres);
    const related = movies.filter(item => item.slug && item.slug !== m.slug && (!item.status || item.status === 'published'))
      .map(item => ({ item, score: (item.genres || []).filter(genre => genres.has(genre)).length * 2 + Number(item.type === m.type) }))
      .sort((a, b) => b.score - a.score).slice(0, 5);
    if (!related.length) return '';
    return `<aside class="watch-panel watch-recommendations" aria-labelledby="watchRecommendationsTitle">
      <h2 id="watchRecommendationsTitle">Phim gợi ý</h2><ul>${related.map(({ item }) => {
        const details = [item.release_year, item.age_rating === 'R18' ? 'R18' : '', typeLabel(item)].filter(Boolean).join(' · ');
        return `<li><a class="watch-recommendation" href="${filmHref(item)}">
          <span class="watch-recommendation-art" aria-hidden="true">${item.poster_url ? `<img src="${esc(item.poster_url)}" alt="" loading="lazy" decoding="async">` : '▶'}</span>
          <span class="watch-recommendation-copy"><strong>${esc(item.title)}</strong><small>${esc(details)}</small></span>
        </a></li>`;
      }).join('')}</ul></aside>`;
  }

  function isProtectedMp4Source(source) {
    if(IS_FILE_PREVIEW)return false;
    try {
      const u=new URL(source,location.href),path=decodeURIComponent(u.pathname);
      return u.origin===location.origin && (/^\/api\/native-(?:drive|series)\/.+\.mp4$/i.test(path)||path==='/_drive-test/video.mp4'||/^\/media\/.+\.(?:mp4|m4v)$/i.test(path));
    }catch{return false;}
  }
  const fallbackMp4Retries=new WeakMap();
  const fallbackMp4Timers=new WeakMap();
  const fallbackMp4Versions=new WeakMap();
  async function fallbackMp4Source(video,source,resumeAt=0,autoPlay=false) {
    const version=(fallbackMp4Versions.get(video)||0)+1;
    fallbackMp4Versions.set(video,version);
    if(fallbackMp4Timers.has(video))clearTimeout(fallbackMp4Timers.get(video));
    if(!fallbackMp4Retries.has(video)){
      fallbackMp4Retries.set(video,0);
      video.addEventListener('error',event=>{
        const currentSrc=video.dataset.mediaSrc;
        if(!isProtectedMp4Source(currentSrc)||Date.now()-fallbackMp4Retries.get(video)<=60000)return;
        fallbackMp4Retries.set(video,Date.now());
        event.stopImmediatePropagation();
        fallbackMp4Source(video,currentSrc,video.currentTime||0,!video.paused);
      },true);
    }
    const original=new URL(source,location.href);
    const get=()=>fetch('/api/mp4-ticket?path='+encodeURIComponent(original.pathname),{method:'POST',credentials:'same-origin',cache:'no-store'});
    video.dataset.mediaSrc=source;
    try {
      let r=await get();
      if(r.status===401){const page=await fetch('/',{credentials:'same-origin',cache:'no-store'});await page.body?.cancel().catch(()=>{});r=await get();}
      if(!r.ok)throw Error('mp4_ticket_failed');
      const value=await r.json(),u=new URL(value.url,location.href);
      if(u.origin!==original.origin||u.pathname!==original.pathname)throw Error('invalid_mp4_ticket');
      if(!video.isConnected||video.dataset.mediaSrc!==source||fallbackMp4Versions.get(video)!==version)return;
      video.addEventListener('loadedmetadata',()=>{
        if(resumeAt>2&&resumeAt<video.duration-5)video.currentTime=resumeAt;
        if(autoPlay)video.play().catch(()=>{});
      },{once:true});
      video.src=u.pathname+u.search;video.load();
      const expires=Number(value.expiresAt)*1000,remaining=expires-Date.now();
      if(remaining>0&&remaining<=16*60*1000)fallbackMp4Timers.set(video,setTimeout(()=>{
        if(video.isConnected&&video.dataset.mediaSrc===source&&fallbackMp4Versions.get(video)===version)
          fallbackMp4Source(video,source,video.currentTime||0,!video.paused);
      },Math.max(1000,remaining-60000)));
    }catch{if(video.isConnected&&video.dataset.mediaSrc===source)video.dispatchEvent(new Event('error'));}
  }

  function nativeMoviePlayer(source, backdrop, track, nextHref = "") {
    // Let the native player attach HLS before the browser tries the raw manifest.
    const mediaAttr = (isProtectedMp4Source(source)||/\.m3u8(?:$|\?|#)/i.test(String(source || ''))) ? `data-media-src="${esc(source)}"` : `src="${esc(source)}"`;
    return `<div class="native-player" tabindex="0" aria-label="Trình phát riêng CineZero" data-captions="${Boolean(track)}">
      <div class="native-stage"><video id="videoPlayer" playsinline preload="metadata" poster="${esc(backdrop)}" ${mediaAttr}>${track ? `<track kind="subtitles" srclang="vi" label="Tiếng Việt" src="${esc(track)}">` : ''}</video>
      <div class="native-caption" hidden></div></div>
      <div class="native-controls"><div class="native-timeline"><input class="native-seek" type="range" min="0" max="1" step=".05" value="0" aria-label="Thanh tua"><output class="native-seek-tooltip" hidden></output></div>
      <div class="native-controls-row">
        <div class="native-controls-group">
          <button class="native-icon" type="button" data-player="play" data-paused="true" aria-label="Phát"><svg class="icon-play" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.7v14.6L20 12Z" fill="currentColor"/></svg><svg class="icon-pause" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h4v14H7zm6 0h4v14h-4z" fill="currentColor"/></svg></button>
          ${nextHref ? `<a class="native-icon" href="${esc(nextHref)}" aria-label="Tập tiếp theo" title="Tập tiếp theo"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5v14l11-7zM18 5h2v14h-2z" fill="currentColor" stroke="none"/></svg></a>` : ""}
          <div class="native-volume-group"><button class="native-icon" type="button" data-player="mute" aria-label="Tắt tiếng" aria-pressed="false" title="Âm lượng"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3z" fill="currentColor" stroke="none"/><path class="icon-sound" d="M15 8q4 4 0 8m3-11q7 7 0 14"/><path class="icon-muted" d="m15 9 6 6m0-6-6 6"/></svg></button><input class="native-volume" type="range" min="0" max="1" step=".05" value="1" aria-label="Âm lượng"></div>
          <output class="native-clock">0:00 / 0:00</output>
        </div>
        <div class="native-controls-group native-controls-end">
          <button class="native-icon" type="button" data-player="pip" aria-label="Trình phát nổi" title="Trình phát nổi" hidden><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="1"/><rect x="12" y="12" width="7" height="6" fill="currentColor" stroke="none"/></svg></button>
          <button class="native-icon" type="button" data-player="theater" aria-label="Chế độ rạp phim" aria-pressed="false" title="Chế độ rạp phim"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="6" width="20" height="12" rx="1"/></svg></button>
          <button class="native-icon" type="button" data-player="full" aria-label="Toàn màn hình" title="Toàn màn hình"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button>
        </div>
      </div></div>
      <div class="native-error" role="status" hidden><p>Chưa tải được video. Bấm Phát để thử lại.</p></div>
    </div>`;
  }

  async function watch(slug, requestedEpisode = 0) {
    const m = await loadMovieDetails(slug);
    if (!m || !m.slug) return notFound();
    const episodes = (Array.isArray(m.episodes) ? m.episodes : [])
      .filter(episode => episode.status === undefined || episode.status === 'published')
      .sort((a, b) => Number(a.episode_number || 0) - Number(b.episode_number || 0));
    const selectedEpisode = episodes.length
      ? episodes.find(episode => Number(episode.episode_number) === Number(requestedEpisode)) || episodes[0]
      : null;
    const episodeNumber = selectedEpisode ? Number(selectedEpisode.episode_number) : 0;
    const nextEpisode = selectedEpisode ? episodes[episodes.indexOf(selectedEpisode) + 1] : null;
    const nextHref = nextEpisode ? `#watch/${encodeURIComponent(slug)}/${Number(nextEpisode.episode_number)}` : '';
    const episodeLabel = selectedEpisode ? `Tập ${String(episodeNumber).padStart(2, '0')}` : '';
    const sourceKey = selectedEpisode?.video_key || m.video_key;
    const sourceUrl = selectedEpisode?.video_url || m.video_url;
    const directUrl = String(sourceUrl || '').trim();
    const sourceUrlIsHls = /^(?:drive-hls(?:-folder)?:\/\/|https:\/\/drive\.google\.com\/drive\/)/i.test(directUrl) || /\.m3u8(?:$|\?|#)/i.test(directUrl);
    const rawHlsUrl = String(selectedEpisode?.hls_url || m.hls_url || '').trim() || (sourceUrlIsHls ? directUrl : '');
    const hlsIsDrive = /^(?:drive-hls(?:-folder)?:\/\/|https:\/\/drive\.google\.com\/)/i.test(rawHlsUrl);
    const hlsSource = !rawHlsUrl ? ''
      : (hlsIsDrive && !IS_FILE_PREVIEW
        ? (episodeNumber > 0 ? `/api/native-hls/${encodeURIComponent(slug)}/${episodeNumber}/index.m3u8` : `/api/native-hls/${encodeURIComponent(slug)}/index.m3u8`)
        : (hlsIsDrive ? '' : rawHlsUrl));
    const directSeries = !IS_FILE_PREVIEW && slug === 'yosuga-no-sora' && episodeNumber === 1;
    const driveTest = directSeries;
    const drive = drivePreview(sourceUrl);
    const useDriveProxy = !IS_FILE_PREVIEW && m.type === 'movie' && Boolean(drive);
    const driveSource = useDriveProxy ? `/api/native-drive/${encodeURIComponent(slug)}.mp4` : driveTest ? '/_drive-test/video.mp4'
      : (sourceKey && !IS_FILE_PREVIEW ? `/media/${sourceKey.split('/').map(encodeURIComponent).join('/')}` : (drive || sourceUrlIsHls) ? '' : directUrl);
    // One public server: prefer native HLS and fall back to the existing Drive source.
    // Ignore obsolete server preferences; Telegram is no longer a playback route.
    let activeServer = hlsSource ? 'hls' : 'drive';
    const serverUrlFor = name => name === 'hls' ? hlsSource : name === 'drive' ? driveSource : '';
    const source = serverUrlFor(activeServer);
    const watchKey = driveTest ? 'drive-test:yosuga-no-sora:1' : `${slug}:${episodeNumber || 0}`;
    const nativeVideo = Boolean(source);
    const useStandalone = nativeVideo && typeof window.CineZeroNative?.connect === 'function';
    const serverMenu = `<section class="watch-panel watch-server-panel" aria-label="Chọn server">
      <div class="watch-server-head"><h2>Server</h2>
        <nav class="watch-servers" aria-label="Danh sách server">
          <button type="button" class="watch-server-btn" data-server="primary" aria-pressed="${nativeVideo}" ${nativeVideo ? '' : 'disabled'}>#1</button>
        </nav>
      </div>
    </section>`;
    // Old links may carry a legacy Drive player override; there is no iframe mode.
    const cleanWatch = new URL(location.href);
    let cleanNeeded = false;
    for (const flag of ['player','playbackFallback']) {
      if (cleanWatch.searchParams.has(flag)) {cleanWatch.searchParams.delete(flag);cleanNeeded=true;}
    }
    if (cleanNeeded) history.replaceState(history.state,'',cleanWatch.pathname + cleanWatch.search + cleanWatch.hash);

    const progressMap = store.get('cinezero_progress', {});
    const progress = progressMap[watchKey] ?? (driveTest ? 0 : progressMap[slug]) ?? 0;
    const episodePicker = episodes.length > 1
      ? `<div class='episode-picker'><label for='episodeSelect'>Chọn tập</label><select id='episodeSelect'>${episodes.map(episode => `<option value='${Number(episode.episode_number)}' ${Number(episode.episode_number) === episodeNumber ? 'selected' : ''}>${esc(episode.title || `Tập ${String(episode.episode_number).padStart(2, '0')}`)}</option>`).join('')}</select></div>`
      : episodes.length === 1 ? `<span class='episode-count'>${esc(episodeLabel)}</span>` : '';
    const previewLink = slug === 'yosuga-no-sora' && episodeNumber === 1 && !driveTest && !IS_FILE_PREVIEW
      ? `<a class="button secondary" href="/_drive-test">Mở bản Drive tập 01</a>` : '';
    const playerMessage = `<strong>Chưa có nguồn phát khả dụng.</strong><span>Hãy thử tập khác hoặc quay về danh sách phim.</span>${previewLink}`;
    const episodeLinks = episodes.length > 1 ? `<nav class="watch-episodes" aria-label="Danh sách tập">${episodes.map(ep => {
      const n = Number(ep.episode_number);
      return `<a class="watch-episode" ${n === episodeNumber ? 'aria-current="page"' : ''} href="#watch/${encodeURIComponent(slug)}/${n}" aria-label="Tập ${n}">${String(n).padStart(2, '0')}</a>`;
    }).join('')}</nav>` : '';
    const recommendations = watchRecommendations(m);
    app.innerHTML = `<section class="watch-page watch-refresh">
      <div class="watch-layout${recommendations ? ' has-recommendations' : ''}">
      <header class="watch-heading">
      <div class="watch-info"><div><span class="eyebrow">Đang xem${episodeLabel ? ` · ${esc(episodeLabel)}` : ''}</span><h1>${esc(m.title)}</h1><div class="meta"><span>${esc(m.release_year)}</span><span>${esc(m.quality)}</span><span>${esc(m.genres.join(' · '))}</span></div></div>
      </div></header>
      <div class="watch-main"><div class="player-shell"><div class="player-wrap${useStandalone ? ' with-native-player' : ''}">${useStandalone ? nativeMoviePlayer(source, m.backdrop_url, vietnameseTrack(slug, episodeNumber), nextHref) : nativeVideo ? `<video id="videoPlayer" controls playsinline preload="metadata" poster="${esc(m.backdrop_url)}">${isProtectedMp4Source(source)?'':`<source src="${esc(source)}" type="${activeServer === 'hls' ? 'application/vnd.apple.mpegurl' : 'video/mp4'}">`}Trình duyệt không hỗ trợ video HTML5.</video><div class="player-empty" id="videoUnavailable" hidden>${playerMessage}</div>` : `<div class="player-empty">${playerMessage}</div>`}</div>
      </div>
      ${serverMenu}
      ${episodes.length ? `<section class="watch-panel watch-episode-panel"><h2>Danh sách tập</h2>${episodeLinks || episodePicker}</section>` : ''}
      ${nativeVideo && !useStandalone ? `<div class="watch-panel" hidden><label for="subtitleSelect">Phụ đề rời</label><select id="subtitleSelect" disabled><option value="off">Tắt</option></select><p class="subtitle-status" id="subtitleStatus" role="status">Đang kiểm tra phụ đề…</p></div>` : ''}</div>${recommendations}</div></section>`;
    document.querySelector('#episodeSelect')?.addEventListener('change', event => { location.hash = `watch/${encodeURIComponent(slug)}/${event.currentTarget.value}`; });
    const video = document.querySelector('#videoPlayer');
    let autoSwitched = false;
    const switchServer = (next, reason = '') => {
      const nextUrl = serverUrlFor(next);
      if (!nextUrl || next === activeServer) return false;
      activeServer = next;
      if (video) {
        const resumeAt = Number.isFinite(video.currentTime) ? video.currentTime : 0;
        const wasPlaying = !video.paused;
        video.closest('.native-player')?.querySelector('.native-error')?.setAttribute('hidden', '');
        if (typeof window.CineZeroNative?.setSource === 'function') {
          window.CineZeroNative.setSource(video, nextUrl, { autoPlay: wasPlaying, resumeAt });
        } else if(isProtectedMp4Source(nextUrl)){
          fallbackMp4Source(video,nextUrl,resumeAt,wasPlaying);
        } else {
          const sourceEl = video.querySelector('source');
          if (sourceEl) sourceEl.src = nextUrl;
          video.src = nextUrl;
          video.load();
          video.addEventListener('loadedmetadata', () => {
            if (resumeAt > 2 && resumeAt < video.duration - 5) video.currentTime = resumeAt;
            if (wasPlaying) video.play().catch(() => {});
          }, { once: true });
        }
      }
      notify(reason || 'Đã đổi nguồn phát trong Server #1');
      return true;
    };
    if (video) {
      const unavailable = document.querySelector('#videoUnavailable');
      const reportVideoError = () => {
        if (!autoSwitched) {
          const target = activeServer === 'hls' && driveSource && driveSource !== hlsSource ? 'drive' : '';
          if (target) {
            autoSwitched = true;
            switchServer(target, 'HLS chưa phản hồi, Server #1 tự chuyển sang Drive');
            return;
          }
        }
        if (unavailable) unavailable.hidden = false;
      };
      video.addEventListener('error', reportVideoError);
      video.querySelector('source')?.addEventListener('error', reportVideoError);
      video.addEventListener('loadedmetadata', () => {
        if (unavailable) unavailable.hidden = true;
        if (autoSwitched) video.closest('.native-player')?.querySelector('.native-error')?.setAttribute('hidden', '');
      });
      video.addEventListener('loadedmetadata', () => { if (progress > 10 && progress < video.duration - 20) video.currentTime = progress; });
      let lastSaved = 0;
      video.addEventListener('timeupdate', () => { if (video.currentTime - lastSaved > 5) { const p = store.get('cinezero_progress', {}); p[watchKey] = Math.floor(video.currentTime); store.set('cinezero_progress', p); lastSaved = video.currentTime; } });
      video.addEventListener('play', () => { if (!IS_FILE_PREVIEW && !driveTest) fetch('/api/view', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ slug }) }).catch(() => {}); });
      if (useStandalone) window.CineZeroNative.connect(video.closest('.native-player'));
      else {
        if(isProtectedMp4Source(source))fallbackMp4Source(video,source);
        attachSubtitles(video, slug, episodeNumber);
      }
    }
  }

  function favorites() {
    const saved = store.get('cinezero_favorites', []);
    const list = movies.filter(m => saved.includes(m.slug));
    app.innerHTML = `<header class="page-top"><span class="eyebrow">Thư viện cá nhân</span><h1>Danh sách của tôi</h1><p>Lưu trực tiếp trong trình duyệt, không cần tài khoản.</p></header><div class="content-wrap">${list.length ? `<div class="movie-grid">${cardList(list)}</div>` : `<div class="empty-state"><h2>Danh sách đang trống</h2><p>Bấm biểu tượng trái tim trên một phim để lưu tại đây.</p><a class="button primary" href="#home">Khám phá phim</a></div>`}</div>`;
    bindCards();
  }

  function searchResults(query) {
    const key = searchKey(query);
    const list = movies.filter(m => lookup(m, key));
    app.innerHTML = `<header class="page-top"><span class="eyebrow">Kết quả tìm kiếm</span><h1>“${esc(query)}”</h1><p>Tìm thấy ${list.length} nội dung</p></header><div class="content-wrap">${list.length ? `<div class="movie-grid">${cardList(list)}</div>` : `<div class="empty-state"><h2>Không tìm thấy phim</h2><p>Thử tên khác hoặc chọn một thể loại rộng hơn.</p></div>`}</div>`;
    bindCards();
  }

  function notFound() { app.innerHTML = `<header class="page-top"><span class="eyebrow">404</span><h1>Không tìm thấy trang</h1><p>Liên kết có thể đã thay đổi.</p><a class="button primary" href="#home">Về trang chủ</a></header>`; }

  function bindCards() {
    document.querySelectorAll('[data-favorite]').forEach(button => button.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggleFavorite(button.dataset.favorite, button); }));
  }

  // Smooth tab navigation: native crossfade with an immediate-render fallback.
  let lastRenderedRoute = null;
  let routeAnimation = null;
  let routeTransition = null;
  let routeEpoch = 0;
  const tabRoutes = new Set(['home', 'browse', 'genres', 'favorites', 'search']);
  const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function updateTabIndicators() {
    document.querySelectorAll('.desktop-nav, .mobile-dock').forEach(nav => {
      let indicator = nav.querySelector('.cz-tab-indicator');
      const selected = nav.querySelector('[data-nav][aria-current="page"]');
      if (!indicator) {
        indicator = document.createElement('span');
        indicator.className = 'cz-tab-indicator';
        indicator.setAttribute('aria-hidden', 'true');
        indicator.hidden = true;
        nav.append(indicator);
      }
      if (!selected || !nav.getClientRects().length) {
        indicator.hidden = true;
        return;
      }
      const track = nav.getBoundingClientRect();
      const tab = selected.getBoundingClientRect();
      const width = Math.max(16, tab.width - 22);
      indicator.style.width = width + 'px';
      indicator.style.transform = 'translateX(' + (tab.left - track.left + (tab.width - width) / 2) + 'px)';
      indicator.hidden = false;
    });
  }

  function animateRouteEntry(name, hash, nativeTransition) {
    const changed = lastRenderedRoute !== null && lastRenderedRoute !== hash;
    lastRenderedRoute = hash;
    if (!changed || nativeTransition || name === 'watch' || reduceMotion() ||
        typeof app.animate !== 'function') return;
    routeAnimation = app.animate(
      [{ opacity: 0.78 }, { opacity: 1 }],
      { duration: 220, easing: 'cubic-bezier(.22,1,.36,1)', fill: 'none' }
    );
  }

  function renderRoute(hash, nativeTransition = false) {
    window.scrollTo(0,0); closePanels();
    const [name, raw, rawEpisode] = hash.split('/'); const value = decodeURIComponent(raw || '');
    const episode = Number(decodeURIComponent(rawEpisode || '')) || 0;
    document.querySelectorAll('[data-nav]').forEach(a => { const selected=a.dataset.nav === (name === 'browse' ? value : name); a.classList.toggle('active', selected); if(selected)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current'); });
    if (name === 'home') home(value || 1); else if (name === 'browse') browse(value || 'all'); else if (name === 'genres') browse('all', true, value); else if (name === 'movie') detail(value); else if (name === 'watch') watch(value, episode); else if (name === 'favorites') favorites(); else if (name === 'search') searchResults(value); else notFound();
    updateTabIndicators();
    animateRouteEntry(name, hash, nativeTransition);
  }

  function route() {
    if (location.hash === '#app') { app.focus(); return; }
    const hash = location.hash.slice(1) || 'home';
    const epoch = ++routeEpoch;
    if (routeAnimation) { routeAnimation.cancel(); routeAnimation = null; }
    // A second click must not wait for, or replay, an older transition.
    if (routeTransition) {
      routeTransition.skipTransition();
      routeTransition = null;
      document.documentElement.classList.remove('cz-crossfade');
      renderRoute(hash);
      return;
    }
    const from = lastRenderedRoute?.split('/')[0];
    const to = hash.split('/')[0];
    if (!tabRoutes.has(from) || !tabRoutes.has(to) || lastRenderedRoute === hash ||
        reduceMotion() || typeof document.startViewTransition !== 'function' ||
        document.visibilityState !== 'visible') {
      renderRoute(hash);
      return;
    }
    const root = document.documentElement;
    root.classList.add('cz-crossfade');
    let transition;
    try {
      transition = document.startViewTransition(() => {
        if (epoch === routeEpoch) renderRoute(hash, true);
      });
    } catch {
      root.classList.remove('cz-crossfade');
      renderRoute(hash);
      return;
    }
    routeTransition = transition;
    transition.ready.catch(() => {});
    transition.finished.catch(error => console.error(error)).finally(() => {
      if (routeTransition === transition) {
        routeTransition = null;
        root.classList.remove('cz-crossfade');
      }
    });
  }

  window.addEventListener('resize', updateTabIndicators, {passive:true});

  function setSearchOpen(open) {
    searchPanel.inert = !open;
    searchPanel.hidden = !open;
    document.querySelector('#searchToggle').setAttribute('aria-expanded',String(open));
  }
  function closePanels() { setSearchOpen(false); }
  function updateSuggestions() {
    const q = searchKey(searchInput.value);
    if (!q) { suggestions.innerHTML = ''; return; }
    const list = [];
    for (const m of movies) {
      if (lookup(m,q)) list.push(m);
      if (list.length === 5) break;
    }
    suggestions.innerHTML = list.map(m => `<a class="suggestion" href="#movie/${encodeURIComponent(m.slug)}"><img src="${esc(m.poster_url)}" alt=""><span><b>${esc(m.title)}</b><small>${esc(meta(m))}</small></span></a>`).join('') || '<div class="suggestion">Không có gợi ý phù hợp</div>';
  }

  document.querySelector('#searchToggle').addEventListener('click', () => { const open=searchPanel.hidden; setSearchOpen(open); if(open) searchInput.focus(); });
  document.querySelector('#searchClose').addEventListener('click', () => { closePanels(); document.querySelector('#searchToggle').focus(); });
  document.querySelector('#searchForm').addEventListener('submit', e => { e.preventDefault(); const q=searchInput.value.trim(); if(q) location.hash=`search/${encodeURIComponent(q)}`; });
  searchInput.addEventListener('input', updateSuggestions);
  const siteHeader = document.querySelector('#siteHeader');
  let headerScrolled = false;
  window.addEventListener('scroll', () => {
    const next = scrollY > 30;
    if (next !== headerScrolled) {
      headerScrolled = next;
      siteHeader?.classList.toggle('scrolled', next);
    }
  }, {passive:true});
  window.addEventListener('hashchange', route);
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !searchPanel.hidden) { closePanels(); document.querySelector('#searchToggle').focus(); } });

  loadMovies().then(() => { app.removeAttribute('aria-busy'); route(); }).catch(error => { app.removeAttribute('aria-busy'); console.error(error); app.innerHTML='<div class="page-top"><h1>Không thể tải dữ liệu</h1><p>Thư viện chưa tải được. Hãy thử làm mới trang.</p></div>'; });
})();
