const params = new URLSearchParams(location.search);
const screenId = location.pathname.split('/').pop();
const token = params.get('token');

const stage = document.getElementById('stage');
const idle = document.getElementById('idle');
const statusEl = document.getElementById('status');

let ws = null;
let config = null;
let index = 0;
let timer = null;

function setStatus(text) { statusEl.textContent = text; }

function connect() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`);

  ws.onopen = () => {
    setStatus(`${screenId} — connecté`);
    fetchConfig();
  };

  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'welcome') {
      config = msg.config;
      play();
    } else if (msg.type === 'refresh') {
      fetchConfig();
    } else if (msg.type === 'pong') {
      setStatus(`${screenId} — connecté`);
    }
  };

  ws.onclose = () => {
    setStatus(`${screenId} — reconnexion…`);
    stopPlayback();
    setTimeout(connect, 3000);
  };
}

async function fetchConfig() {
  const res = await fetch(`/api/player/${screenId}/config?token=${encodeURIComponent(token)}`);
  if (!res.ok) return;
  config = await res.json();
  play();
}

function stopPlayback() {
  if (timer) clearTimeout(timer);
  timer = null;
  stage.innerHTML = '';
}

function play() {
  stopPlayback();
  const items = config && config.items ? config.items : [];
  if (!items.length) {
    idle.style.display = 'flex';
    sendNowPlaying(null);
    return;
  }
  idle.style.display = 'none';
  index = 0;
  playCurrent();
}

function playCurrent() {
  const items = config.items;
  if (!items.length) return play();
  const item = items[index % items.length];
  const url = `/media/${item.filename}`;
  const isVideo = item.mime.startsWith('video/');

  const el = document.createElement(isVideo ? 'video' : 'img');
  el.src = url;
  stage.innerHTML = '';
  stage.appendChild(el);
  sendNowPlaying({ media_id: item.media_id, name: item.name });

  const advance = () => {
    index++;
    playCurrent();
  };

  if (isVideo) {
    el.muted = true;
    el.playsInline = true;
    el.onended = advance;
    el.play().catch(() => {});
    timer = setTimeout(advance, Math.max(1, item.duration_sec) * 1000);
  } else {
    timer = setTimeout(advance, Math.max(1, item.duration_sec) * 1000);
  }
}

function sendNowPlaying(item) {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'nowPlaying', item }));
}

setInterval(() => {
  if (ws && ws.readyState === 1) ws.send(JSON.stringify({ type: 'ping' }));
}, 10000);

connect();
