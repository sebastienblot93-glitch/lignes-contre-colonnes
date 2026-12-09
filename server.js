// Lignes contre colonnes — serveur de salons pour jouer à deux en ligne.
// Sert les fichiers de public/ et gère les parties via WebSocket (/ws).
// L'état complet de chaque partie reste ici : chaque joueur ne reçoit que sa vue.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const L = require('./public/engine.js');
const scores = require('./scores.js');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const ROOM_TTL = 6 * 3600 * 1000; // un salon inactif disparaît après 6 h
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json',
};

// ---------- API des temps solo ----------
const json = (res, code, o) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
const hits = new Map(); // limite simple : 60 écritures par minute et par adresse
setInterval(() => hits.clear(), 60000);
function readBody(req) {
  return new Promise((ok, ko) => {
    let n = 0; const parts = [];
    req.on('data', c => { n += c.length; if (n > 4096) { ko(new Error('trop gros')); req.destroy(); } else parts.push(c); });
    req.on('end', () => { try { ok(JSON.parse(Buffer.concat(parts).toString() || '{}')); } catch (e) { ko(e); } });
    req.on('error', ko);
  });
}
async function api(req, res, p) {
  try {
    if (req.method === 'POST') {
      const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
      const n = (hits.get(ip) || 0) + 1; hits.set(ip, n);
      if (n > 60) return json(res, 429, { error: 'Trop de requêtes, réessaie dans une minute.' });
      const body = await readBody(req);
      if (p === '/api/solo/start') {
        const g = scores.startGame(+body.level);
        return g ? json(res, 200, g) : json(res, 400, { error: 'Niveau inconnu.' });
      }
      if (p === '/api/solo/finish') { const r = await scores.finish(body); return json(res, r.error ? 400 : 200, r); }
    } else if (req.method === 'GET') {
      if (p === '/api/scores/top') return json(res, 200, await scores.top());
      let m = /^\/api\/scores\/level\/(\d{1,2})$/.exec(p);
      if (m && +m[1] >= 1 && +m[1] <= 10) return json(res, 200, await scores.board(+m[1]));
      m = /^\/api\/scores\/player\/(.{1,60})$/.exec(p);
      if (m) { const r = await scores.player(m[1]); return json(res, r.error ? 400 : 200, r); }
    }
    return json(res, 404, { error: 'Introuvable.' });
  } catch (e) {
    console.error('API', p, e.message);
    return json(res, 500, { error: 'Le classement est momentanément indisponible.' });
  }
}

const server = http.createServer((req, res) => {
  let p;
  try { p = decodeURIComponent(new URL(req.url, 'http://localhost').pathname); } catch { p = '/'; }
  if (p === '/healthz') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('ok'); }
  if (p.startsWith('/api/')) return api(req, res, p);
  if (p === '/') p = '/index.html';
  const file = path.normalize(path.join(PUB, p));
  if (!file.startsWith(PUB + path.sep)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }); return res.end('Introuvable'); }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(buf);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
const rooms = new Map();
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sans 0/O ni 1/I
const newCode = () => {
  let c;
  do c = Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  while (rooms.has(c));
  return c;
};
const cleanName = (n, fallback) => (typeof n === 'string' && n.trim() ? n.trim().slice(0, 20) : fallback);
const validMode = m => (L.MODES.some(x => x.id === m) ? m : 'decouverte');
const send = (ws, o) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(o)); };

function playersInfo(room) {
  const o = {};
  for (const p of ['A', 'B']) {
    const pl = room.players[p];
    o[p] = pl ? { name: pl.name, online: !!(pl.ws && pl.ws.readyState === 1) } : null;
  }
  return o;
}
function broadcast(room) {
  for (const p of ['A', 'B']) {
    const pl = room.players[p];
    if (pl && pl.ws) send(pl.ws, { t: 'state', code: room.code, me: p, mode: room.mode, players: playersInfo(room), view: room.st ? L.view(room.st, p) : null });
  }
}
function attach(ws, room, p) {
  const pl = room.players[p];
  if (pl.ws && pl.ws !== ws) { send(pl.ws, { t: 'kicked', msg: 'Ce salon a été ouvert dans un autre onglet.' }); pl.ws.room = null; pl.ws.close(); }
  pl.ws = ws; ws.room = room.code; ws.me = p;
  room.touched = Date.now();
  send(ws, { t: 'joined', code: room.code, me: p, token: pl.token });
}

function handle(ws, m) {
  const room = ws.room ? rooms.get(ws.room) : null;
  if (m.t === 'create') {
    const r = { code: newCode(), mode: validMode(m.mode), players: { A: null, B: null }, st: null, touched: Date.now() };
    r.players.A = { name: cleanName(m.name, 'Joueur A'), token: crypto.randomBytes(16).toString('hex'), ws: null };
    rooms.set(r.code, r);
    attach(ws, r, 'A');
    return broadcast(r);
  }
  if (m.t === 'join') {
    const r = rooms.get(String(m.code || '').toUpperCase().trim());
    if (!r) return send(ws, { t: 'error', msg: 'Salon introuvable. Vérifie le code.', fatal: true });
    let p = ['A', 'B'].find(x => r.players[x] && m.token && r.players[x].token === m.token);
    if (!p) {
      if (r.players.B) return send(ws, { t: 'error', msg: 'Ce salon est déjà complet.', fatal: true });
      p = 'B';
      r.players.B = { name: cleanName(m.name, 'Joueur B'), token: crypto.randomBytes(16).toString('hex'), ws: null };
    }
    attach(ws, r, p);
    if (!r.st && r.players.A && r.players.B) r.st = L.newGame(r.mode);
    return broadcast(r);
  }
  if (!room) return send(ws, { t: 'error', msg: "Tu n'es dans aucun salon." });
  room.touched = Date.now();
  if (m.t === 'action') {
    if (!room.st) return send(ws, { t: 'error', msg: 'La partie commence quand ton partenaire arrive.' });
    const r = L.apply(room.st, ws.me, m.action || {});
    if (r.error) return send(ws, { t: 'error', msg: r.error, cell: r.cell });
    return broadcast(room);
  }
  if (m.t === 'rematch') {
    if (!room.players.A || !room.players.B) return;
    if (room.st && room.st.status === 'play' && !m.force) return send(ws, { t: 'error', msg: 'La partie est encore en cours.' });
    room.mode = validMode(m.mode || room.mode);
    room.st = L.newGame(room.mode);
    return broadcast(room);
  }
  if (m.t === 'leave') {
    const p = ws.me;
    ws.room = null;
    if (room.players[p]) room.players[p].ws = null;
    return broadcast(room);
  }
}

wss.on('connection', ws => {
  ws.alive = true;
  ws.budget = 30;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    if (--ws.budget < 0) return; // limite simple : 30 messages par période de 10 s
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (m && typeof m.t === 'string') handle(ws, m);
  });
  ws.on('close', () => {
    const room = ws.room && rooms.get(ws.room);
    if (room) broadcast(room);
  });
});

setInterval(() => {
  for (const ws of wss.clients) {
    ws.budget = 30;
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 10000);
setInterval(() => {
  const now = Date.now();
  for (const [code, r] of rooms) if (now - r.touched > ROOM_TTL) rooms.delete(code);
}, 600000);

server.listen(PORT, () => console.log(`Lignes contre colonnes : http://localhost:${PORT}`));
