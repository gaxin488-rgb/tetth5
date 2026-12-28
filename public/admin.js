(() => {
  const $ = selector => document.querySelector(selector);
  const tokenInput = $('#token');
  const status = $('#status');
  const authBanner = $('#authBanner');
  const list = $('#movieList');
  const movieSelect = $('#subtitleMovieId');
  const adminUsersSection = $('#adminUsersSection');
  const adminUserList = $('#adminUserList');
  const movieForm = $('#movieForm');
  const editMovieId = $('#editMovieId');
  const movieFormHeading = $('#movieFormHeading');
  const movieSubmitBtn = $('#movieSubmitBtn');
  const cancelEditBtn = $('#cancelEditBtn');
  tokenInput.value = sessionStorage.getItem('cinezero_admin_token') || '';

  let cachedMovies = [];
  let currentActor = null;

  const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const auth = () => {
    const headers = { 'content-type': 'application/json' };
    const t = tokenInput.value.trim();
    if (t) headers.authorization = `Bearer ${t}`;
    return headers;
  };

  function toast(message) {
    const element = $('#toast');
    element.textContent = message;
    element.classList.add('show');
    setTimeout(() => element.classList.remove('show'), 2600);
  }

  function resetMovieForm() {
    movieForm.reset();
    editMovieId.value = '';
    movieFormHeading.textContent = 'Thêm phim';
    movieSubmitBtn.textContent = 'Xuất bản phim';
    cancelEditBtn.hidden = true;
  }

  function startEditMovie(movie) {
    editMovieId.value = String(movie.id);
    movieForm.elements.title.value = movie.title || '';
    movieForm.elements.original_title.value = movie.original_title || '';
    movieForm.elements.slug.value = movie.slug || '';
    movieForm.elements.type.value = movie.type === 'series' ? 'series' : 'movie';
    movieForm.elements.status.value = movie.status === 'draft' ? 'draft' : 'published';
    movieForm.elements.description.value = movie.description || '';
    movieForm.elements.release_year.value = movie.release_year || 2026;
    movieForm.elements.duration_minutes.value = movie.duration_minutes || 120;
    movieForm.elements.quality.value = movie.quality || 'HD';
    movieForm.elements.age_rating.value = movie.age_rating || 'R18';
    movieForm.elements.country.value = movie.country || 'Nhật Bản';
    movieForm.elements.genres.value = String(movie.genres || '').split('||').filter(Boolean).join(', ');
    movieForm.elements.tags.value = movie.tags || '';
    movieForm.elements.poster_url.value = movie.poster_url || '';
    movieForm.elements.backdrop_url.value = movie.backdrop_url || '';
    movieForm.elements.video_url.value = movie.video_url || '';
    movieForm.elements.telegram_url.value = movie.telegram_url || '';
    if (movieForm.elements.hls_url) movieForm.elements.hls_url.value = movie.hls_url || '';
    movieForm.elements.video_key.value = movie.video_key || '';
    movieFormHeading.textContent = `Đang sửa: ${movie.title}`;
    movieSubmitBtn.textContent = 'Lưu cập nhật';
    cancelEditBtn.hidden = false;
    movieFormHeading.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function loadAdminUsers() {
    if (!currentActor?.can_manage_admins) {
      adminUsersSection.hidden = true;
      return;
    }
    adminUsersSection.hidden = false;
    try {
      const response = await fetch('/api/admin/users', { headers: auth(), credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      const ownerEmail = String(data.owner_email || '').toLowerCase();
      adminUserList.innerHTML = (data.users || []).map(u => {
        const isPrimary = String(u.email || '').toLowerCase() === ownerEmail;
        const roleLabel = u.role === 'owner' ? 'Chủ sở hữu' : 'Biên tập viên';
        return `<div class="admin-item"><div><b>${esc(u.email)}</b><div class="status">${esc(roleLabel)}${isPrimary ? ' · Chính' : ''}</div></div>${isPrimary ? '' : `<button class="button secondary" type="button" data-revoke-email="${esc(u.email)}">Thu hồi</button>`}</div>`;
      }).join('') || '<div class="empty-state">Chưa có Gmail nào.</div>';
      adminUserList.querySelectorAll('[data-revoke-email]').forEach(btn => {
        btn.onclick = async () => {
          const email = btn.dataset.revokeEmail;
          if (!confirm(`Thu hồi quyền quản trị của ${email}?`)) return;
          const res = await fetch(`/api/admin/users/${encodeURIComponent(email)}`, { method: 'DELETE', headers: auth(), credentials: 'same-origin' });
          const out = await res.json();
          if (!res.ok) return toast(out.error || 'Thu hồi thất bại');
          toast(`Đã thu hồi quyền của ${email}`);
          loadAdminUsers();
        };
      });
    } catch (error) {
      adminUserList.innerHTML = `<div class="empty-state">Lỗi tải danh sách Gmail: ${esc(error.message)}</div>`;
    }
  }

  async function load() {
    if (tokenInput.value.trim()) sessionStorage.setItem('cinezero_admin_token', tokenInput.value.trim());
    status.textContent = 'Đang kết nối…';
    try {
      const meRes = await fetch('/api/admin/me', { headers: auth(), credentials: 'same-origin' });
      const me = await meRes.json();
      if (!meRes.ok) throw new Error(me.message || me.error || `HTTP ${meRes.status}`);
      currentActor = me;
      const roleLabel = me.role === 'owner' ? 'Chủ sở hữu' : 'Biên tập viên';
      const via = me.auth === 'access' ? `Gmail: ${me.email}` : `Admin Token (${me.email})`;
      authBanner.textContent = `Đã xác thực · ${via} · Quyền: ${roleLabel}`;

      const response = await fetch('/api/admin/movies', { headers: auth(), credentials: 'same-origin' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
      cachedMovies = data.movies || [];
      status.textContent = `Đã kết nối (${via}) · ${cachedMovies.length} phim`;
      render(cachedMovies);
      populateMovieSelect(cachedMovies);
      await loadAdminUsers();
    } catch (error) {
      currentActor = null;
      adminUsersSection.hidden = true;
      status.textContent = `Chưa kết nối: ${error.message}`;
      authBanner.textContent = 'Đăng nhập bằng Gmail qua Cloudflare Access hoặc nhập Admin Token bên dưới.';
      list.innerHTML = '<div class="empty-state">Chưa kết nối được API quản trị.</div>';
      movieSelect.innerHTML = '<option value="">Chưa tải được danh sách phim</option>';
    }
  }

  function populateMovieSelect(movies) {
    movieSelect.innerHTML = movies.map(movie => `<option value="${movie.id}">${esc(movie.title)} · ${esc(movie.slug)}</option>`).join('') || '<option value="">Chưa có phim</option>';
  }

  function render(movies) {
    list.innerHTML = movies.map(movie => `<div class="admin-item"><img src="${esc(movie.poster_url)}" alt=""><div><b>${esc(movie.title)}</b><div class="status">${esc(movie.original_title || movie.slug)} · ${esc(movie.status)}</div></div><div style="display:flex;gap:6px"><button class="button secondary" type="button" data-edit="${movie.id}">Sửa</button><button class="button secondary" type="button" data-delete="${movie.id}">Xóa</button></div></div>`).join('') || '<div class="empty-state">Chưa có phim.</div>';
    list.querySelectorAll('[data-edit]').forEach(button => {
      button.onclick = () => {
        const movie = cachedMovies.find(m => String(m.id) === String(button.dataset.edit));
        if (movie) startEditMovie(movie);
      };
    });
    list.querySelectorAll('[data-delete]').forEach(button => {
      button.onclick = async () => {
        if (!confirm('Xóa phim này?')) return;
        const response = await fetch(`/api/admin/movies/${button.dataset.delete}`, { method: 'DELETE', headers: auth(), credentials: 'same-origin' });
        const data = await response.json();
        if (!response.ok) return toast(data.error || 'Xóa thất bại');
        toast('Đã xóa');
        load();
      };
    });
  }

  $('#connect').onclick = load;
  $('#reload').onclick = load;
  cancelEditBtn.onclick = resetMovieForm;

  $('#adminUserForm').onsubmit = async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    const response = await fetch('/api/admin/users', { method: 'POST', headers: auth(), credentials: 'same-origin', body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) return toast(data.error || 'Cấp quyền thất bại');
    toast(`Đã cấp quyền cho ${data.email}`);
    event.currentTarget.reset();
    loadAdminUsers();
  };

  movieForm.onsubmit = async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(form.entries());
    const id = String(body.id || '').trim();
    delete body.id;
    body.release_year = Number(body.release_year);
    body.duration_minutes = Number(body.duration_minutes);
    body.genres = String(body.genres).split(',').map(value => value.trim()).filter(Boolean);
    body.slug = body.slug.trim() || body.title.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const url = id ? `/api/admin/movies/${encodeURIComponent(id)}` : '/api/admin/movies';
    const method = id ? 'PUT' : 'POST';
    const response = await fetch(url, { method, headers: auth(), credentials: 'same-origin', body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) return toast(data.error || (id ? 'Cập nhật thất bại' : 'Tạo phim thất bại'));
    toast(id ? 'Đã lưu cập nhật phim' : 'Đã thêm phim');
    resetMovieForm();
    load();
  };

  $('#subtitleForm').onsubmit = async event => {
    event.preventDefault();
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    body.movie_id = Number(body.movie_id);
    const response = await fetch('/api/admin/subtitles', { method: 'POST', headers: auth(), credentials: 'same-origin', body: JSON.stringify(body) });
    const data = await response.json();
    if (!response.ok) return toast(data.error || 'Đăng ký phụ đề thất bại');
    toast(`Đã gắn phụ đề: ${data.url}`);
    event.currentTarget.reset();
  };

  load();
})();
