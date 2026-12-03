const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'tvtools.db'));
db.pragma('journal_mode = WAL');

db.exec(`
CREATE TABLE IF NOT EXISTS media (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size INTEGER NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS playlist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  media_id TEXT NOT NULL REFERENCES media(id) ON DELETE CASCADE,
  duration_sec INTEGER NOT NULL DEFAULT 10,
  position INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS screens (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  group_name TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'offline',
  last_seen TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS assignments (
  id TEXT PRIMARY KEY,
  screen_id TEXT REFERENCES screens(id) ON DELETE CASCADE,
  group_name TEXT NOT NULL DEFAULT '',
  playlist_id TEXT NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  days TEXT,
  start_time TEXT NOT NULL DEFAULT '00:00',
  end_time TEXT NOT NULL DEFAULT '23:59',
  priority INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

const genId = () => crypto.randomBytes(8).toString('hex');
const genToken = () => crypto.randomBytes(24).toString('hex');

const stmt = {
  listMedia: db.prepare('SELECT * FROM media ORDER BY created_at DESC'),
  getMedia: db.prepare('SELECT * FROM media WHERE id = ?'),
  insertMedia: db.prepare('INSERT INTO media (id, name, filename, mime, size) VALUES (?, ?, ?, ?, ?)'),
  deleteMedia: db.prepare('DELETE FROM media WHERE id = ?'),

  listPlaylists: db.prepare(`
    SELECT p.*, (SELECT COUNT(*) FROM playlist_items i WHERE i.playlist_id = p.id) AS item_count
    FROM playlists p ORDER BY p.created_at DESC
  `),
  getPlaylist: db.prepare('SELECT * FROM playlists WHERE id = ?'),
  insertPlaylist: db.prepare('INSERT INTO playlists (id, name) VALUES (?, ?)'),
  deletePlaylist: db.prepare('DELETE FROM playlists WHERE id = ?'),

  listItems: db.prepare(`
    SELECT i.id, i.playlist_id, i.media_id, i.duration_sec, i.position,
           m.name, m.filename, m.mime, m.size
    FROM playlist_items i JOIN media m ON m.id = i.media_id
    WHERE i.playlist_id = ? ORDER BY i.position ASC, i.id ASC
  `),
  addItem: db.prepare('INSERT INTO playlist_items (playlist_id, media_id, duration_sec, position) VALUES (?, ?, ?, ?)'),
  updateItem: db.prepare('UPDATE playlist_items SET duration_sec = ?, position = ? WHERE id = ? AND playlist_id = ?'),
  deleteItem: db.prepare('DELETE FROM playlist_items WHERE id = ? AND playlist_id = ?'),
  nextPosition: db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS pos FROM playlist_items WHERE playlist_id = ?'),

  listScreens: db.prepare('SELECT id, name, token, group_name, status, last_seen, created_at FROM screens ORDER BY created_at DESC'),
  getScreen: db.prepare('SELECT * FROM screens WHERE id = ?'),
  getScreenByToken: db.prepare('SELECT * FROM screens WHERE token = ?'),
  insertScreen: db.prepare('INSERT INTO screens (id, name, token, group_name) VALUES (?, ?, ?, ?)'),
  deleteScreen: db.prepare('DELETE FROM screens WHERE id = ?'),
  updateScreenToken: db.prepare('UPDATE screens SET token = ? WHERE id = ?'),
  setScreenStatus: db.prepare('UPDATE screens SET status = ?, last_seen = datetime(\'now\') WHERE id = ?'),

  listAssignments: db.prepare(`
    SELECT a.*, p.name AS playlist_name,
           s.name AS screen_name
    FROM assignments a
    JOIN playlists p ON p.id = a.playlist_id
    LEFT JOIN screens s ON s.id = a.screen_id
    ORDER BY a.priority DESC, a.created_at DESC
  `),
  insertAssignment: db.prepare('INSERT INTO assignments (id, screen_id, group_name, playlist_id, days, start_time, end_time, priority) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'),
  deleteAssignment: db.prepare('DELETE FROM assignments WHERE id = ?'),
};

function resolveActiveAssignment(screen, now = new Date()) {
  const rows = db.prepare(`
    SELECT a.*, p.name AS playlist_name
    FROM assignments a JOIN playlists p ON p.id = a.playlist_id
    WHERE a.screen_id = ? OR (a.group_name != '' AND a.group_name = ?)
  `).all(screen.id, screen.group_name || '');

  const day = String(now.getDay());
  const hhmm = now.toTimeString().slice(0, 5);

  const active = rows.filter((r) => {
    if (r.days && !r.days.split(',').map((d) => d.trim()).includes(day)) return false;
    if (hhmm < r.start_time || hhmm > r.end_time) return false;
    return true;
  });

  active.sort((a, b) => b.priority - a.priority || b.created_at.localeCompare(a.created_at));
  return active[0] || null;
}

module.exports = { db, stmt, genId, genToken, resolveActiveAssignment };
