// Nave Zero - servidor: salas, lobby, inicio de partida e posicoes dos jogadores
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const NCOLORS = 12, MAX = 10, rooms = new Map();
const send = (w, o) => w.readyState === 1 && w.send(JSON.stringify(o));
const all = (r, o, ex) => r.players.forEach((p) => p !== ex && send(p.ws, o));
const list = (r) => r.players.map((p) => ({ id: p.id, name: p.name, color: p.color }));
const newCode = () => { let c; do { c = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join(''); } while (rooms.has(c)); return c; };

const server = http.createServer((req, res) => {
  fs.readFile(path.join(PUB, 'index.html'), (e, d) => {
    if (e) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(d);
  });
});
new WebSocketServer({ server }).on('connection', (ws) => {
  let room = null, me = null;
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.type === 'join' && !room) {
      const name = String(m.name || 'Jogador').trim().slice(0, 14) || 'Jogador';
      let r;
      if (m.create) { r = { code: newCode(), host: null, phase: 'lobby', players: [] }; rooms.set(r.code, r); }
      else {
        r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return send(ws, { type: 'error', msg: 'Sala não encontrada.' });
        if (r.phase !== 'lobby') return send(ws, { type: 'error', msg: 'A partida já começou.' });
        if (r.players.length >= MAX) return send(ws, { type: 'error', msg: 'Sala cheia.' });
      }
      const used = new Set(r.players.map((p) => p.color));
      let color = 0; while (used.has(color) && color < NCOLORS) color++;
      me = { ws, id: Math.random().toString(36).slice(2, 9), name, color };
      room = r; r.players.push(me); r.host = r.host || me.id;
      send(ws, { type: 'joined', code: r.code, id: me.id, host: r.host, players: list(r) });
      all(r, { type: 'players', host: r.host, players: list(r) }, me);
    } else if (room && m.type === 'start' && room.host === me.id && room.phase === 'lobby') {
      room.phase = 'playing';
      room.players.forEach((p, i) => send(p.ws, { type: 'start', spawn: i, total: room.players.length }));
    } else if (room && m.type === 'lobby' && room.host === me.id) {
      room.phase = 'lobby'; all(room, { type: 'lobby' });
    } else if (room && m.type === 'pos') {
      all(room, { type: 'pos', id: me.id, x: +m.x || 0, z: +m.z || 0, ry: +m.ry || 0 }, me);
    }
  });
  ws.on('close', () => {
    if (!room) return;
    room.players = room.players.filter((p) => p !== me);
    if (!room.players.length) return rooms.delete(room.code);
    if (room.host === me.id) room.host = room.players[0].id;
    all(room, { type: 'players', host: room.host, players: list(room) });
  });
});
server.listen(PORT, () => console.log('Nave Zero em http://localhost:' + PORT));
