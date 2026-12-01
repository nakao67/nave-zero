// Nave Zero - servidor: salas, lobby, papeis, tarefas, mortes e vitoria
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000, PUB = path.join(__dirname, 'public');
const NCOLORS = 12, MAX = 10, NT = 10, PER = 4, KILL_CD = 18000, rooms = new Map();
const send = (w, o) => w.readyState === 1 && w.send(JSON.stringify(o));
const all = (r, o, ex) => r.players.forEach((p) => p !== ex && send(p.ws, o));
const list = (r) => r.players.map((p) => ({ id: p.id, name: p.name, color: p.color }));
const shuffle = (a) => a.map((v) => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map((x) => x[1]);
const newCode = () => { let c; do { c = Array.from({ length: 5 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.random() * 24 | 0]).join(''); } while (rooms.has(c)); return c; };

function check(r) {
  if (r.phase !== 'playing') return;
  const imps = r.players.filter((p) => p.role === 'imp' && p.alive), crew = r.players.filter((p) => p.role === 'crew' && p.alive);
  let w = null;
  if (!imps.length) w = 'crew'; else if (imps.length >= crew.length) w = 'imp'; else if (r.total > 0 && r.done >= r.total) w = 'crew';
  if (w) { r.phase = 'ended'; all(r, { type: 'end', winner: w, imps: r.players.filter((p) => p.role === 'imp').map((p) => p.name) }); }
}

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
      if (m.create) { r = { code: newCode(), host: null, phase: 'lobby', players: [], total: 0, done: 0 }; rooms.set(r.code, r); }
      else {
        r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return send(ws, { type: 'error', msg: 'Sala não encontrada.' });
        if (r.phase !== 'lobby') return send(ws, { type: 'error', msg: 'A partida já começou.' });
        if (r.players.length >= MAX) return send(ws, { type: 'error', msg: 'Sala cheia.' });
      }
      const used = new Set(r.players.map((p) => p.color));
      let color = 0; while (used.has(color) && color < NCOLORS) color++;
      me = { ws, id: Math.random().toString(36).slice(2, 9), name, color, x: 0, z: 0 };
      room = r; r.players.push(me); r.host = r.host || me.id;
      send(ws, { type: 'joined', code: r.code, id: me.id, host: r.host, players: list(r) });
      all(r, { type: 'players', host: r.host, players: list(r) }, me);
    } else if (!room) { return;
    } else if (m.type === 'start' && room.host === me.id && room.phase === 'lobby') {
      const ps = room.players;
      const impIds = ps.length < 2 ? [] : shuffle(ps).slice(0, ps.length >= 7 ? 2 : 1).map((p) => p.id);
      ps.forEach((p) => { p.role = impIds.includes(p.id) ? 'imp' : 'crew'; p.alive = true; p.done = 0; p.tasks = p.role === 'crew' ? shuffle([...Array(NT).keys()]).slice(0, PER) : []; p.cd = Date.now() + 10000; });
      room.phase = 'playing'; room.done = 0; room.total = ps.filter((p) => p.role === 'crew').length * PER;
      ps.forEach((p, i) => send(p.ws, { type: 'start', spawn: i, total: ps.length, role: p.role, tasks: p.tasks, imps: p.role === 'imp' ? impIds : [], progress: room.total }));
    } else if (m.type === 'lobby' && room.host === me.id) {
      room.phase = 'lobby'; all(room, { type: 'lobby' });
    } else if (m.type === 'pos') {
      me.x = +m.x || 0; me.z = +m.z || 0;
      all(room, { type: 'pos', id: me.id, x: me.x, z: me.z, ry: +m.ry || 0, h: m.h ? 1 : 0 }, me);
    } else if (m.type === 'taskdone' && room.phase === 'playing' && me.role === 'crew' && me.tasks.includes(m.id)) {
      me.tasks = me.tasks.filter((t) => t !== m.id); me.done++; room.done++;
      all(room, { type: 'progress', done: room.done, total: room.total }); check(room);
    } else if (m.type === 'kill' && room.phase === 'playing' && me.role === 'imp' && me.alive && Date.now() >= me.cd) {
      const t = room.players.find((p) => p.id === m.target);
      if (t && t.role === 'crew' && t.alive && Math.hypot(me.x - t.x, me.z - t.z) < 3.4) {
        me.cd = Date.now() + KILL_CD; t.alive = false;
        all(room, { type: 'died', id: t.id, x: t.x, z: t.z }); check(room);
      }
    }
  });
  ws.on('close', () => {
    if (!room) return;
    room.players = room.players.filter((p) => p !== me);
    if (!room.players.length) return rooms.delete(room.code);
    if (room.host === me.id) room.host = room.players[0].id;
    all(room, { type: 'players', host: room.host, players: list(room) });
    if (room.phase === 'playing' && me.role === 'crew') {
      room.total -= PER; room.done -= me.done;
      all(room, { type: 'progress', done: room.done, total: room.total });
    }
    check(room);
  });
});
server.listen(PORT, () => console.log('Nave Zero em http://localhost:' + PORT));
