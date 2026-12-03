const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => document.querySelectorAll(sel);

const state = { media: [], playlists: [], screens: [], assignments: [] };

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  setTimeout(() => t.classList.remove('show'), 2500);
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Erreur ${res.status}`);
  }
  return res.json();
}

function fmtSize(bytes) {
  if (bytes < 1024) return bytes + ' o';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' Ko';
  return (bytes / (1024 * 1024)).toFixed(1) + ' Mo';
}

function isVideo(mime) { return mime.startsWith('video/'); }

function mediaThumb(m) {
  return isVideo(m.mime)
    ? `<video class="thumb" src="/media/${m.filename}" muted></video>`
    : `<img class="thumb" src="/media/${m.filename}" alt="">`;
}

/* ---------- Onglets ---------- */
$$('nav button').forEach((btn) => {
  btn.addEventListener('click', () => {
    $$('nav button').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    $$('section.tab').forEach((s) => s.classList.remove('active'));
    $(`#tab-${btn.dataset.tab}`).classList.add('active');
  });
});

/* ---------- WebSocket aperçu ---------- */
function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  const ws = new WebSocket(`${proto}://${location.host}/ws?role=dashboard`);
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'state') renderOverview(msg.screens);
  };
  ws.onclose = () => setTimeout(connectWs, 3000);
}

function renderOverview(screens) {
  state.screens = screens;
  const grid = $('#overview-grid');
  if (!screens.length) {
    grid.innerHTML = '<p class="muted">Aucun écran enregistré. Ajoutez-en un dans l\'onglet Écrans.</p>';
    return;
  }
  grid.innerHTML = screens.map((s) => `
    <div class="screen-card">
      <div class="row" style="justify-content:space-between">
        <strong>${escapeHtml(s.name)}</strong>
        <span class="badge ${s.status}">${s.status === 'online' ? '● en ligne' : '○ hors ligne'}</span>
      </div>
      ${s.group_name ? `<div class="muted" style="font-size:12px">Groupe : ${escapeHtml(s.group_name)}</div>` : ''}
      <div style="margin-top:10px;font-size:13px">
        Playlist active : <strong>${s.assignment ? escapeHtml(s.assignment.playlist_name) : '<span class="muted">aucune</span>'}</strong>
      </div>
      <div style="margin-top:6px;font-size:13px">
        En cours : ${s.now_playing ? escapeHtml(s.now_playing.name) : '<span class="muted">—</span>'}
      </div>
    </div>
  `).join('');
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- Médias ---------- */
async function loadMedia() {
  state.media = await api('/api/media');
  $('#media-table').innerHTML = state.media.map((m) => `
    <tr>
      <td>${mediaThumb(m)}</td>
      <td>${escapeHtml(m.name)}</td>
      <td class="muted">${escapeHtml(m.mime)}</td>
      <td class="muted">${fmtSize(m.size)}</td>
      <td><button class="btn danger small" data-del-media="${m.id}">Supprimer</button></td>
    </tr>
  `).join('') || '<tr><td colspan="5" class="muted">Aucun média pour le moment.</td></tr>';
  $$('[data-del-media]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/media/${b.dataset.delMedia}`, { method: 'DELETE' });
    toast('Média supprimé');
    loadMedia();
  }));
}

async function uploadFiles(files) {
  for (const file of files) {
    const fd = new FormData();
    fd.append('file', file);
    const res = await fetch('/api/media/upload', { method: 'POST', body: fd });
    if (!res.ok) toast(`Échec upload: ${file.name}`);
  }
  toast('Upload terminé');
  loadMedia();
}

$('#dropzone').addEventListener('click', () => $('#file-input').click());
$('#file-input').addEventListener('change', (e) => uploadFiles(e.target.files));
$('#dropzone').addEventListener('dragover', (e) => e.preventDefault());
$('#dropzone').addEventListener('drop', (e) => {
  e.preventDefault();
  uploadFiles(e.dataTransfer.files);
});

/* ---------- Playlists ---------- */
async function loadPlaylists() {
  state.playlists = await api('/api/playlists');
  const container = $('#playlists-list');
  if (!state.playlists.length) {
    container.innerHTML = '<div class="panel muted">Aucune playlist. Créez-en une ci-dessus.</div>';
  } else {
    container.innerHTML = '';
    for (const p of state.playlists) {
      const items = await api(`/api/playlists/${p.id}/items`);
      const panel = document.createElement('div');
      panel.className = 'panel';
      panel.innerHTML = `
        <div class="row" style="justify-content:space-between">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="muted">${items.length} média(s)</span>
          <button class="btn danger small" data-del-playlist="${p.id}">Supprimer</button>
        </div>
        <div class="row" style="margin-top:10px">
          <select data-add-media="${p.id}">
            <option value="">+ Ajouter un média…</option>
            ${state.media.map((m) => `<option value="${m.id}">${escapeHtml(m.name)}</option>`).join('')}
          </select>
          <input type="number" min="1" value="10" data-duration="${p.id}" style="width:80px" title="Durée (s)">
        </div>
        <table style="margin-top:10px">
          <thead><tr><th>#</th><th>Aperçu</th><th>Média</th><th>Durée (s)</th><th></th></tr></thead>
          <tbody>
            ${items.map((it, idx) => `
              <tr>
                <td class="muted">${idx + 1}</td>
                <td>${mediaThumb(it)}</td>
                <td>${escapeHtml(it.name)}</td>
                <td><input type="number" min="1" value="${it.duration_sec}" data-item-dur="${it.id}" data-pl="${p.id}" style="width:70px"></td>
                <td><button class="btn danger small" data-del-item="${it.id}" data-pl="${p.id}">Retirer</button></td>
              </tr>
            `).join('') || '<tr><td colspan="5" class="muted">Playlist vide.</td></tr>'}
          </tbody>
        </table>
      `;
      container.appendChild(panel);
    }
  }
  $$('[data-del-playlist]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/playlists/${b.dataset.delPlaylist}`, { method: 'DELETE' });
    toast('Playlist supprimée');
    loadPlaylists(); loadAssignments();
  }));
  $$('select[data-add-media]').forEach((sel) => sel.addEventListener('change', async () => {
    if (!sel.value) return;
    const pl = sel.dataset.addMedia;
    const dur = $(`[data-duration="${pl}"]`).value;
    await api(`/api/playlists/${pl}/items`, { method: 'POST', body: JSON.stringify({ media_id: sel.value, duration_sec: dur }) });
    loadPlaylists();
  }));
  $$('[data-item-dur]').forEach((inp) => inp.addEventListener('change', async () => {
    await api(`/api/playlists/${inp.dataset.pl}/items/${inp.dataset.itemDur}`, {
      method: 'PUT',
      body: JSON.stringify({ duration_sec: inp.value, position: 0 }),
    });
  }));
  $$('[data-del-item]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/playlists/${b.dataset.pl}/items/${b.dataset.delItem}`, { method: 'DELETE' });
    loadPlaylists();
  }));
}

$('#btn-add-playlist').addEventListener('click', async () => {
  const name = $('#new-playlist-name').value.trim();
  if (!name) return toast('Donnez un nom à la playlist');
  await api('/api/playlists', { method: 'POST', body: JSON.stringify({ name }) });
  $('#new-playlist-name').value = '';
  loadPlaylists();
});

/* ---------- Écrans ---------- */
async function loadScreens() {
  const screens = await api('/api/screens');
  const grid = $('#screens-list');
  if (!screens.length) {
    grid.innerHTML = '<p class="muted">Aucun écran. Ajoutez-en un ci-dessus.</p>';
    return;
  }
  grid.innerHTML = screens.map((s) => {
    const url = `${location.origin}/player/${s.id}?token=${s.token}`;
    return `
    <div class="screen-card">
      <div class="row" style="justify-content:space-between">
        <strong>${escapeHtml(s.name)}</strong>
        <span class="badge ${s.status}">${s.status === 'online' ? '● en ligne' : '○ hors ligne'}</span>
      </div>
      ${s.group_name ? `<div class="muted" style="font-size:12px">Groupe : ${escapeHtml(s.group_name)}</div>` : ''}
      <div class="player-url mono" style="margin-top:10px">${url}</div>
      <div class="row" style="margin-top:10px">
        <button class="btn secondary small" data-copy="${url}">Copier l'URL</button>
        <button class="btn secondary small" data-rotate="${s.id}">Régénérer le token</button>
        <button class="btn danger small" data-del-screen="${s.id}">Supprimer</button>
      </div>
    </div>`;
  }).join('');
  $$('[data-copy]').forEach((b) => b.addEventListener('click', () => {
    navigator.clipboard.writeText(b.dataset.copy);
    toast('URL copiée');
  }));
  $$('[data-rotate]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/screens/${b.dataset.rotate}/rotate-token`, { method: 'POST' });
    toast('Token régénéré');
    loadScreens(); loadAssignments();
  }));
  $$('[data-del-screen]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/screens/${b.dataset.delScreen}`, { method: 'DELETE' });
    toast('Écran supprimé');
    loadScreens(); loadAssignments();
  }));
}

$('#btn-add-screen').addEventListener('click', async () => {
  const name = $('#new-screen-name').value.trim();
  if (!name) return toast('Donnez un nom à l\'écran');
  await api('/api/screens', { method: 'POST', body: JSON.stringify({ name, group_name: $('#new-screen-group').value.trim() }) });
  $('#new-screen-name').value = '';
  $('#new-screen-group').value = '';
  loadScreens(); loadAssignments();
});

/* ---------- Planning ---------- */
async function loadAssignments() {
  state.assignments = await api('/api/assignments');
  const dayNames = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'];
  $('#assignments-table').innerHTML = state.assignments.map((a) => `
    <tr>
      <td>${escapeHtml(a.playlist_name)}</td>
      <td>${a.screen_name ? 'Écran : ' + escapeHtml(a.screen_name) : 'Groupe : ' + escapeHtml(a.group_name)}</td>
      <td class="muted">${a.days ? a.days.split(',').map((d) => dayNames[+d]).join(', ') : 'Tous les jours'}</td>
      <td class="muted">${a.start_time} → ${a.end_time}</td>
      <td>${a.priority}</td>
      <td><button class="btn danger small" data-del-assign="${a.id}">Supprimer</button></td>
    </tr>
  `).join('') || '<tr><td colspan="6" class="muted">Aucune affectation.</td></tr>';
  $$('[data-del-assign]').forEach((b) => b.addEventListener('click', async () => {
    await api(`/api/assignments/${b.dataset.delAssign}`, { method: 'DELETE' });
    loadAssignments();
  }));

  const plSel = $('#assign-playlist');
  plSel.innerHTML = state.playlists.length
    ? state.playlists.map((p) => `<option value="${p.id}">${escapeHtml(p.name)}</option>`).join('')
    : '<option value="">Créez d\'abord une playlist</option>';

  const screens = await api('/api/screens');
  const groups = [...new Set(screens.map((s) => s.group_name).filter(Boolean))];
  $('#assign-target').innerHTML =
    screens.map((s) => `<option value="screen:${s.id}">Écran : ${escapeHtml(s.name)}</option>`).join('') +
    groups.map((g) => `<option value="group:${escapeHtml(g)}">Groupe : ${escapeHtml(g)}</option>`).join('');
}

$('#btn-add-assignment').addEventListener('click', async () => {
  const playlistId = $('#assign-playlist').value;
  const target = $('#assign-target').value;
  if (!playlistId || !target) return toast('Choisissez une playlist et une cible');
  const [kind, id] = target.split(':');
  const days = [...$$('#assign-days input:checked')].map((c) => c.value).join(',');
  await api('/api/assignments', {
    method: 'POST',
    body: JSON.stringify({
      playlist_id: playlistId,
      screen_id: kind === 'screen' ? id : null,
      group_name: kind === 'group' ? id : '',
      days: days || null,
      start_time: $('#assign-start').value,
      end_time: $('#assign-end').value,
      priority: $('#assign-priority').value,
    }),
  });
  toast('Affectation ajoutée');
  loadAssignments();
});

/* ---------- Init ---------- */
loadMedia();
loadPlaylists();
loadScreens();
loadAssignments();
connectWs();
