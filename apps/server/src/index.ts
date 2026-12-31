import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';
import { connectDb } from './db.js';
import { type AuthedRequest, type User, authRoutes, limited, publicUser, requireAuth, userFromToken } from './auth.js';
import { DAILY_SETTINGS, RoomManager, dailyDay } from './rooms.js';
import { Push } from './push.js';
import { Friends } from './friends.js';
import { voiceRoutes } from './voice.js';

const PORT = Number(process.env.PORT ?? 3001);
const origins = (process.env.CLIENT_ORIGIN ?? 'http://localhost:5173').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
// Vercel also serves the app at per-deployment URLs (<project>-<hash>-<team>.vercel.app, <project>-git-<branch>-…), and the
// project name often differs from the production subdomain (project "ramy" served as ramy-nine.vercel.app). A browser
// opened on one of those used to hang on "waking the server" because CORS blocked it. Accounts use a bearer token
// kept in each site's own storage (no cookies), so CORS protects nothing here: accept any https *.vercel.app page.
const isVercelDeployment = (origin: string) => /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(origin);
const corsOrigin = (origin: string | undefined, cb: (err: Error | null, ok?: boolean) => void) =>
  cb(null, !origin || origins.includes('*') || origins.includes(origin) || isVercelDeployment(origin) || /^https?:\/\/(localhost|127\.0\.0\.1|192\.168\.\d+\.\d+)(:\d+)?$/.test(origin));

const db = await connectDb();
const app = express();
app.set('trust proxy', 1);
app.use(cors({ origin: corsOrigin }));
app.use(express.json({ limit: '600kb' }));

const server = http.createServer(app);
const io = new Server(server, { cors: { origin: corsOrigin }, pingInterval: 20_000, pingTimeout: 25_000 });
const push = new Push(db);
await push.init();
const rooms = new RoomManager(io, db, push);
await rooms.restore();
const friends = new Friends(db, io, push, rooms);

app.get('/health', (_req, res) => res.json({ ok: true, rooms: rooms.rooms.size }));
// what the app asks at startup: ad blockers (EasyPrivacy) block every "onrender.com/health"
app.get('/api/awake', (_req, res) => res.json({ ok: true }));
app.use('/api/auth', authRoutes(db));

const auth = requireAuth(db);
app.use('/api/friends', friends.routes(auth));
app.use('/api/voice', voiceRoutes(auth));

app.get('/api/me', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  res.json({ user: publicUser(user), activeRoom: rooms.activeRoomOf(user.id) });
});

// Open tables anyone can join
app.get('/api/tables', auth, (_req, res) => res.json({ tables: rooms.publicTables() }));

// Daily deal: today's standings, and whether I already played
app.get('/api/daily', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  const day = dailyDay();
  const ranked = `select d.user_id, d.penalty, d.turns, d.won, d.rami, u.name, u.avatar_ver,
      rank() over (order by d.penalty, d.turns)::int as rank
    from ramy.daily_results d join ramy.users u on u.id = d.user_id where d.day = $1`;
  const top = await db.query(`${ranked} order by rank limit 20`, [day]);
  const [mine] = await db.query(`select * from (${ranked}) r where r.user_id = $2`, [day, user.id]);
  const [{ count }] = await db.query<{ count: number }>('select count(*)::int as count from ramy.daily_results where day = $1', [day]);
  const playing = [...rooms.rooms.values()].find((r) => r.kind === 'daily' && r.day === day && r.status === 'playing' && r.seats[0]?.userId === user.id);
  const row = (r: any) => ({ id: r.user_id, name: r.name, avatarVer: r.avatar_ver, penalty: r.penalty, turns: r.turns, won: r.won, rami: r.rami, rank: r.rank });
  res.json({ day, settings: DAILY_SETTINGS, players: count, top: top.map(row), mine: mine ? row(mine) : null, playing: playing?.code ?? null });
});

app.patch('/api/me', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  const name = typeof req.body?.name === 'string' ? req.body.name.trim().replace(/\s+/g, ' ').slice(0, 16) : user.name;
  const prefs = req.body?.prefs && typeof req.body.prefs === 'object' ? { ...user.prefs, ...req.body.prefs } : user.prefs;
  if (JSON.stringify(prefs).length > 4000) return res.status(400).json({ error: 'TOO_BIG' });
  const [u] = await db.query<User>('update ramy.users set name = $2, prefs = $3 where id = $1 returning *', [user.id, name || user.name, JSON.stringify(prefs)]);
  res.json({ user: publicUser(u) });
});

// Profile pictures are resized on the phone (256px webp/jpeg) and stored in Postgres
app.put('/api/me/avatar', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  const m = typeof req.body?.dataUrl === 'string' && req.body.dataUrl.match(/^data:(image\/(?:webp|jpeg|png));base64,(.+)$/);
  if (!m) return res.status(400).json({ error: 'BAD_IMAGE' });
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 300_000) return res.status(400).json({ error: 'TOO_BIG' });
  await db.query(
    `insert into ramy.avatars (user_id, mime, data, updated_at) values ($1, $2, $3, now())
     on conflict (user_id) do update set mime = excluded.mime, data = excluded.data, updated_at = now()`,
    [user.id, m[1], buf],
  );
  const [u] = await db.query<User>('update ramy.users set avatar_ver = avatar_ver + 1 where id = $1 returning *', [user.id]);
  res.json({ user: publicUser(u) });
});

app.delete('/api/me/avatar', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  await db.query('delete from ramy.avatars where user_id = $1', [user.id]);
  const [u] = await db.query<User>('update ramy.users set avatar_ver = 0 where id = $1 returning *', [user.id]);
  res.json({ user: publicUser(u) });
});

app.get('/api/avatar/:id', async (req, res) => {
  const [row] = await db.query<{ mime: string; data: Buffer | Uint8Array }>('select mime, data from ramy.avatars where user_id = $1', [req.params.id]);
  if (!row) return res.status(404).end();
  res.setHeader('content-type', row.mime);
  res.setHeader('cache-control', 'public, max-age=31536000, immutable');
  res.end(Buffer.from(row.data));
});

app.get('/api/leaderboard', auth, async (req, res) => {
  if (req.query.period === 'rating') {
    const rows = await db.query(
      `select id, name, avatar_ver as "avatarVer", games_played as played, games_won as won, ramis, rating, rated_games as "ratedGames"
       from ramy.users where rated_games > 0 order by rating desc, rated_games desc limit 50`,
    );
    return res.json({ players: rows });
  }
  if (req.query.period === 'week') {
    // Weekly league: 3 points per win, 1 per game played, since Monday
    const rows = await db.query(
      `select u.id, u.name, u.avatar_ver as "avatarVer", count(*)::int as played,
              sum(case when gp.won then 1 else 0 end)::int as won, 0 as "roundsWon", u.ramis,
              (sum(case when gp.won then 3 else 0 end) + count(*))::int as points
       from ramy.game_players gp join ramy.games g on g.id = gp.game_id join ramy.users u on u.id = gp.user_id
       where g.finished_at >= date_trunc('week', now())
       group by u.id order by points desc, won desc limit 50`,
    );
    return res.json({ players: rows });
  }
  const rows = await db.query(
    `select id, name, avatar_ver as "avatarVer", games_played as played, games_won as won, rounds_won as "roundsWon", ramis
     from ramy.users where games_played > 0 order by games_won desc, ramis desc, games_played asc limit 50`,
  );
  res.json({ players: rows });
});

app.get('/api/me/achievements', auth, async (req, res) => {
  const rows = await db.query('select code, unlocked_at as "at" from ramy.achievements where user_id = $1', [(req as AuthedRequest).user.id]);
  res.json({ achievements: rows });
});

app.get('/api/push/key', (_req, res) => res.json({ key: push.publicKey }));
app.post('/api/push/subscribe', auth, async (req, res) => {
  try {
    await push.subscribe((req as AuthedRequest).user.id, req.body?.subscription);
    res.json({ ok: true });
  } catch {
    res.status(400).json({ error: 'BAD_SUBSCRIPTION' });
  }
});
app.post('/api/push/unsubscribe', auth, async (req, res) => {
  if (typeof req.body?.endpoint === 'string') await push.unsubscribe(req.body.endpoint);
  res.json({ ok: true });
});

app.get('/api/me/games', auth, async (req, res) => {
  const user = (req as AuthedRequest).user;
  const rows = await db.query(
    `select g.id, g.finished_at as "finishedAt", g.players, g.settings, g.rounds, gp.won, gp.total, gp.seat
     from ramy.game_players gp join ramy.games g on g.id = gp.game_id where gp.user_id = $1 order by g.finished_at desc limit 20`,
    [user.id],
  );
  res.json({ games: rows });
});

// ---------- realtime ----------
io.use(async (socket, next) => {
  const user = await userFromToken(db, socket.handshake.auth?.token).catch(() => null);
  if (!user) return next(new Error('UNAUTHORIZED'));
  socket.data.user = user;
  next();
});

io.on('connection', (socket) => {
  const user = socket.data.user as User;
  let current: string | null = null;
  const room = () => (current ? rooms.rooms.get(current) : undefined);
  const ack = (cb: unknown, payload: unknown) => typeof cb === 'function' && cb(payload);

  socket.data.visible = socket.handshake.auth?.visible !== false;
  const leaveVoice = () => {
    if (!current) return;
    const set = rooms.voice.get(current);
    if (set?.delete(user.id)) io.to(`room:${current}`).emit('voice:peers', [...set]);
    if (set && !set.size) rooms.voice.delete(current);
  };
  const enter = (code: string) => {
    if (current && current !== code) {
      leaveVoice();
      socket.leave(`room:${current}`);
    }
    current = code;
    socket.join(`room:${code}`);
    // fresh voice peer list on every (re)entry: a reconnecting client compares it with its own state and re-joins voice
    socket.emit('voice:peers', [...(rooms.voice.get(code) ?? [])]);
  };

  socket.on('presence', (visible: boolean) => {
    socket.data.visible = visible !== false;
  });

  socket.on('room:create', (settings, cb) => {
    const r = rooms.create(user, settings ?? {}, settings?.isPublic === true);
    enter(r.code);
    rooms.broadcast(r);
    ack(cb, { code: r.code });
  });

  socket.on('daily:start', (cb) => {
    (async () => {
      const day = dailyDay();
      const [done] = await db.query('select 1 from ramy.daily_results where day = $1 and user_id = $2', [day, user.id]);
      if (done) return ack(cb, { error: 'DAILY_DONE' });
      const r = rooms.createDaily(user, day);
      enter(r.code);
      rooms.broadcast(r);
      ack(cb, { code: r.code });
    })().catch(() => ack(cb, { error: 'ERROR' }));
  });

  socket.on('room:join', (code: string, cb) => {
    const r = rooms.rooms.get(String(code ?? '').toUpperCase());
    if (!r) return ack(cb, { error: 'ROOM_NOT_FOUND' });
    const error = rooms.join(r, user);
    if (error) return ack(cb, { error });
    enter(r.code);
    rooms.presence(r);
    ack(cb, { code: r.code, seat: rooms.seatOf(r, user.id) });
  });

  socket.on('room:leave', () => {
    const r = room();
    if (!r) return;
    leaveVoice();
    rooms.leave(r, user.id);
    socket.leave(`room:${r.code}`);
    current = null;
    if (rooms.rooms.has(r.code)) rooms.broadcast(r);
  });

  socket.on('room:seat', (to: number) => { const r = room(); if (r) { rooms.moveSeat(r, user.id, Number(to)); rooms.broadcast(r); } });
  socket.on('room:settings', (s) => { const r = room(); if (r) { rooms.updateSettings(r, user.id, s ?? {}); rooms.broadcast(r); } });
  socket.on('room:public', (on: boolean) => { const r = room(); if (r) { rooms.setPublic(r, user.id, on === true); rooms.broadcast(r); } });
  socket.on('room:addBot', (seat?: number) => { const r = room(); if (r) { rooms.addBot(r, user.id, seat); rooms.broadcast(r); } });
  socket.on('room:host', (seat: number, cb) => {
    const r = room();
    if (!r) return ack(cb, { error: 'NO_ROOM' });
    const error = rooms.makeHost(r, user.id, Number(seat));
    if (!error) rooms.broadcast(r);
    ack(cb, { error });
  });
  socket.on('room:kick', (seat: number) => { const r = room(); if (r) { rooms.kick(r, user.id, Number(seat)); rooms.broadcast(r); } });
  socket.on('room:start', (cb) => { const r = room(); if (r) ack(cb, { error: rooms.start(r, user.id) }); });
  socket.on('room:ready', () => { const r = room(); if (r) rooms.markReady(r, user.id); });
  socket.on('room:unready', () => { const r = room(); if (r) rooms.markUnready(r, user.id); });
  socket.on('room:rematch', () => { const r = room(); if (r) rooms.rematch(r, user.id); });

  socket.on('game:action', (action, cb) => {
    const r = room();
    if (!r) return ack(cb, { error: 'NO_ROOM' });
    ack(cb, { error: rooms.act(r, user.id, action) });
  });

  socket.on('chat', (text: string) => {
    const r = room();
    if (!r || typeof text !== 'string' || limited(`chat:${user.id}`, 5, 5000)) return;
    rooms.chat(r, user, text);
  });

  socket.on('room:invite', async (friendId: string, cb) => {
    ack(cb, { error: await friends.invite(user, current, String(friendId ?? '')).catch(() => 'ERROR') });
  });

  socket.on('nudge', (cb) => {
    const r = room();
    if (!r) return;
    ack(cb, { error: rooms.nudge(r, user) });
  });

  // ---- voice chat: WebRTC mesh, the server only relays signalling messages ----
  // The client re-sends voice:join by itself after a reconnect / server restart (it acks NO_ROOM until room:join is done).
  socket.on('voice:join', (cb?: unknown) => {
    const r = room();
    if (!r) return ack(cb, { error: 'NO_ROOM' });
    const set = rooms.voice.get(r.code) ?? new Set<string>();
    set.add(user.id);
    rooms.voice.set(r.code, set);
    io.to(`room:${r.code}`).emit('voice:peers', [...set]);
    ack(cb, { peers: [...set] });
  });
  socket.on('voice:leave', leaveVoice);
  // relayed only between sockets of the same room; payloads are SDP / ICE candidates (a few KB)
  socket.on('voice:signal', (msg: { to: string; data: unknown }) => {
    const r = room();
    if (!r || typeof msg?.to !== 'string' || !msg.data || typeof msg.data !== 'object' || msg.to === user.id) return;
    if (JSON.stringify(msg.data).length > 32_000 || limited(`vsig:${user.id}`, 600, 10_000)) return;
    for (const id of io.sockets.adapter.rooms.get(`room:${r.code}`) ?? []) {
      const s = io.sockets.sockets.get(id);
      if (s?.data.user?.id === msg.to) s.emit('voice:signal', { from: user.id, data: msg.data });
    }
  });

  socket.on('react', (id: string) => {
    const r = room();
    if (!r || typeof id !== 'string' || id.length > 24 || limited(`react:${user.id}`, 3, 3000)) return;
    io.to(`room:${r.code}`).emit('react', { userId: user.id, id, at: Date.now() });
    // quick phrases are part of the conversation too
    rooms.chat(r, user, id);
  });

  socket.on('disconnect', () => {
    const r = room();
    const stillHere = [...io.sockets.sockets.values()].some((s) => s.id !== socket.id && s.data.user?.id === user.id && r && s.rooms.has(`room:${r.code}`));
    if (!stillHere) leaveVoice();
    if (r) setTimeout(() => rooms.rooms.has(r.code) && rooms.presence(r), 300);
  });
});

server.listen(PORT, () => console.log(`[ramy] server listening on :${PORT}`));
