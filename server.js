const express = require('express');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const { WebSocketServer } = require('ws');
const { stmt, genId, genToken, resolveActiveAssignment } = require('./src/db');

const PORT = process.env.PORT || 3000;
const UPLOAD_DIR = path.join(__dirname, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const storage = multer.diskStorage({
  destination: UPLOAD_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname || '').slice(0, 10);
    cb(null, `${genId()}${ext}`);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 500 * 1024 * 1024 },
});

app.get('/media/:filename', (req, res) => {
  const file = path.join(UPLOAD_DIR, path.basename(req.params.filename));
  if (!fs.existsSync(file)) return res.status(404).end();
  res.sendFile(file);
});

app.get('/api/media', (req, res) => res.json(stmt.listMedia.all()));

app.post('/api/media/upload', upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Aucun fichier reçu' });
  const id = genId();
  stmt.insertMedia.run(id, req.body.name || req.file.originalname, req.file.filename, req.file.mimetype, req.file.size);
  broadcastConfigChanged();
  res.status(201).json(stmt.getMedia.get(id));
});

app.delete('/api/media/:id', (req, res) => {
  const media = stmt.getMedia.get(req.params.id);
  if (!media) return res.status(404).json({ error: 'Média introuvable' });
  stmt.deleteMedia.run(req.params.id);
  const file = path.join(UPLOAD_DIR, media.filename);
  if (fs.existsSync(file)) fs.unlinkSync(file);
  broadcastConfigChanged();
  res.json({ ok: true });
});

app.get('/api/playlists', (req, res) => res.json(stmt.listPlaylists.all()));

app.post('/api/playlists', (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nom requis' });
  const id = genId();
  stmt.insertPlaylist.run(id, name);
  res.status(201).json(stmt.getPlaylist.get(id));
});

app.delete('/api/playlists/:id', (req, res) => {
  if (!stmt.getPlaylist.get(req.params.id)) return res.status(404).json({ error: 'Playlist introuvable' });
  stmt.deletePlaylist.run(req.params.id);
  broadcastConfigChanged();
  res.json({ ok: true });
});

app.get('/api/playlists/:id/items', (req, res) => res.json(stmt.listItems.all(req.params.id)));

app.post('/api/playlists/:id/items', (req, res) => {
  const playlistId = req.params.id;
  if (!stmt.getPlaylist.get(playlistId)) return res.status(404).json({ error: 'Playlist introuvable' });
  const mediaId = req.body.media_id;
  if (!stmt.getMedia.get(mediaId)) return res.status(400).json({ error: 'Média invalide' });
  const duration = Math.max(1, parseInt(req.body.duration_sec, 10) || 10);
  const pos = stmt.nextPosition.get(playlistId).pos;
  const info = stmt.addItem.run(playlistId, mediaId, duration, pos);
  broadcastConfigChanged();
  res.status(201).json({ id: info.lastInsertRowid, playlist_id: playlistId, media_id: mediaId, duration_sec: duration, position: pos });
});

app.put('/api/playlists/:id/items/:itemId', (req, res) => {
  const duration = Math.max(1, parseInt(req.body.duration_sec, 10) || 10);
  const position = Math.max(0, parseInt(req.body.position, 10) || 0);
  stmt.updateItem.run(duration, position, req.params.itemId, req.params.id);
  broadcastConfigChanged();
  res.json({ ok: true });
});

app.delete('/api/playlists/:id/items/:itemId', (req, res) => {
  stmt.deleteItem.run(req.params.itemId, req.params.id);
  broadcastConfigChanged();
  res.json({ ok: true });
});

app.get('/api/screens', (req, res) => res.json(stmt.listScreens.all()));

app.post('/api/screens', (req, res) => {
  const name = (req.body.name || '').trim();
  if (!name) return res.status(400).json({ error: 'Nom requis' });
  const id = genId();
  const token = genToken();
  const group = (req.body.group_name || '').trim();
  stmt.insertScreen.run(id, name, token, group);
  res.status(201).json({ id, name, token, group_name: group });
});

app.delete('/api/screens/:id', (req, res) => {
  if (!stmt.getScreen.get(req.params.id)) return res.status(404).json({ error: 'Écran introuvable' });
  stmt.deleteScreen.run(req.params.id);
  broadcastState();
  res.json({ ok: true });
});

app.post('/api/screens/:id/rotate-token', (req, res) => {
  const screen = stmt.getScreen.get(req.params.id);
  if (!screen) return res.status(404).json({ error: 'Écran introuvable' });
  const token = genToken();
  stmt.updateScreenToken.run(token, req.params.id);
  res.json({ token });
});

app.get('/api/assignments', (req, res) => res.json(stmt.listAssignments.all()));

app.post('/api/assignments', (req, res) => {
  const playlistId = req.body.playlist_id;
  if (!stmt.getPlaylist.get(playlistId)) return res.status(400).json({ error: 'Playlist invalide' });
  const screenId = req.body.screen_id || null;
  if (screenId && !stmt.getScreen.get(screenId)) return res.status(400).json({ error: 'Écran invalide' });
  const group = (req.body.group_name || '').trim();
  if (!screenId && !group) return res.status(400).json({ error: 'Cible requise (écran ou groupe)' });
  const id = genId();
  stmt.insertAssignment.run(
    id,
    screenId,
    group,
    playlistId,
    req.body.days || null,
    req.body.start_time || '00:00',
    req.body.end_time || '23:59',
    parseInt(req.body.priority, 10) || 0
  );
  broadcastConfigChanged();
  res.status(201).json({ id });
});

app.delete('/api/assignments/:id', (req, res) => {
  stmt.deleteAssignment.run(req.params.id);
  broadcastConfigChanged();
  res.json({ ok: true });
});

function playerConfig(screen) {
  const assignment = resolveActiveAssignment(screen);
  const items = assignment ? stmt.listItems.all(assignment.playlist_id) : [];
  return {
    screen: { id: screen.id, name: screen.name, group_name: screen.group_name },
    assignment: assignment ? { id: assignment.id, playlist_id: assignment.playlist_id, playlist_name: assignment.playlist_name } : null,
    items,
  };
}

app.get('/api/player/:id/config', (req, res) => {
  const screen = stmt.getScreen.get(req.params.id);
  if (!screen) return res.status(404).json({ error: 'Écran introuvable' });
  if (req.query.token !== screen.token) return res.status(403).json({ error: 'Token invalide' });
  res.json(playerConfig(screen));
});

app.get('/player/:id', (req, res) => {
  const screen = stmt.getScreen.get(req.params.id);
  if (!screen) return res.status(404).send('Écran introuvable');
  if (req.query.token !== screen.token) return res.status(403).send('Token invalide — ouvrez cette URL depuis le dashboard.');
  res.sendFile(path.join(__dirname, 'public', 'player.html'));
});

app.get('/api/overview', (req, res) => {
  const screens = stmt.listScreens.all().map((s) => {
    const player = players.get(s.id);
    const assignment = resolveActiveAssignment(stmt.getScreen.get(s.id));
    return {
      ...s,
      assignment: assignment ? { id: assignment.id, playlist_name: assignment.playlist_name } : null,
      now_playing: player ? player.currentItem : null,
    };
  });
  res.json(screens);
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

const players = new Map();
const dashboards = new Set();

function send(ws, msg) {
  if (ws.readyState === 1) ws.send(JSON.stringify(msg));
}

function broadcastState() {
  const overview = stmt.listScreens.all().map((s) => {
    const player = players.get(s.id);
    const assignment = resolveActiveAssignment(stmt.getScreen.get(s.id));
    return {
      ...s,
      assignment: assignment ? { id: assignment.id, playlist_name: assignment.playlist_name } : null,
      now_playing: player ? player.currentItem : null,
    };
  });
  for (const ws of dashboards) send(ws, { type: 'state', screens: overview });
}

function broadcastConfigChanged() {
  for (const [screenId, p] of players) send(p.ws, { type: 'refresh' });
  broadcastState();
}

wss.on('connection', (ws, req) => {
  const url = new URL(req.url, 'http://localhost');
  const token = url.searchParams.get('token');
  const role = url.searchParams.get('role');

  if (role === 'dashboard') {
    dashboards.add(ws);
    broadcastState();
    ws.on('close', () => dashboards.delete(ws));
    return;
  }

  const screen = token ? stmt.getScreenByToken.get(token) : null;
  if (!screen) {
    ws.close(4001, 'Token invalide');
    return;
  }

  ws.screenId = screen.id;
  players.set(screen.id, { ws, currentItem: null });
  stmt.setScreenStatus.run('online', screen.id);
  send(ws, { type: 'welcome', config: playerConfig(screen) });
  broadcastState();

  ws.on('message', (raw) => {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    const player = players.get(screen.id);
    if (msg.type === 'ping') {
      stmt.setScreenStatus.run('online', screen.id);
      if (player) send(player.ws, { type: 'pong' });
    } else if (msg.type === 'nowPlaying' && player) {
      player.currentItem = msg.item;
      broadcastState();
    }
  });

  ws.on('close', () => {
    if (players.get(screen.id) && players.get(screen.id).ws === ws) {
      players.delete(screen.id);
      stmt.setScreenStatus.run('offline', screen.id);
      broadcastState();
    }
  });
});

setInterval(() => {
  const cutoff = Date.now() - 45000;
  for (const s of stmt.listScreens.all()) {
    if (s.status === 'online' && !players.has(s.id)) {
      stmt.setScreenStatus.run('offline', s.id);
    }
  }
  broadcastState();
}, 15000);

server.listen(PORT, '0.0.0.0', () => {
  console.log(`TVTools Web démarré :`);
  console.log(`  - local   : http://localhost:${PORT}`);
  for (const nets of Object.values(os.networkInterfaces())) {
    for (const net of nets || []) {
      if (net.family === 'IPv4' && !net.internal) {
        console.log(`  - réseau  : http://${net.address}:${PORT}  ← URL à ouvrir sur vos TV`);
      }
    }
  }
});
