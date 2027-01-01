import { randomInt } from 'node:crypto';
import type { Server, Socket } from 'socket.io';
import {
  type Action, type GameSettings, type GameState, RamyError, applyAction, autoStep, botStep, createGame,
  sanitizeSettings, seatTotals, seededRng, startNextRound, teamOf, teamTotals, viewFor,
} from '@ramy/engine';
import type { Db } from './db.js';
import type { User } from './auth.js';
import type { Push } from './push.js';
import { achievementsFor } from './achievements.js';
import { eloDeltas } from './rating.js';

const rng = () => randomInt(0, 2 ** 32) / 2 ** 32;
const BOT_NAMES = ['Am Salah', 'Khalti Fatma', 'Si Lamine', 'Hajja Zohra', 'Bou Saïd', 'Lella Mannoubia'];
// includes the few seconds the app keeps the final table on screen before the results
const NEXT_ROUND_MS = 24_000;
const ROOM_TTL_MS = 24 * 3600_000;
/** A disconnected player gets this long before a bot plays their turns for them. */
const TAKEOVER_MS = 25_000;
const NUDGE_COOLDOWN_MS = 15_000;

/** The daily deal: one round, you against three strong bots, the same seeded deal for everyone. */
export const DAILY_SETTINGS: GameSettings = sanitizeSettings({
  maxPlayers: 4, teams: false, openingPoints: 71, openingRun: 'run', discardRule: 'must_use', maxJokersPerMeld: 1,
  endMode: 'rounds', rounds: 1, turnSeconds: 0, doubleOnRami: true, noPlayableDiscard: true, botLevel: 'hard',
});
/** Today's date in Tunisia (the daily deal changes at midnight Tunis time). */
export const dailyDay = (d = new Date()) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Tunis' });

export interface SeatInfo {
  userId: string | null;
  name: string;
  isBot: boolean;
  avatarVer: number;
}

interface ChatMsg {
  id: number;
  userId: string;
  name: string;
  text: string;
  at: number;
}

export interface Room {
  code: string;
  hostId: string;
  settings: GameSettings;
  seats: (SeatInfo | null)[];
  status: 'lobby' | 'playing' | 'finished';
  game: GameState | null;
  deadline: number | null;
  deadlineTurn: number | null;
  ready: string[];
  chat: ChatMsg[];
  chatSeq: number;
  updatedAt: number;
  recorded: boolean;
  /** userId → time they lost connection */
  away: Record<string, number>;
  /** users whose turns are being played by a bot until they come back */
  botFor: string[];
  lastNotified?: string;
  lastNudge?: number;
  /** Listed in "open tables": anyone can join, and take over a bot's seat even mid-game. */
  isPublic?: boolean;
  kind?: 'normal' | 'daily';
  /** Daily deal rooms: the day (YYYY-MM-DD) being played. */
  day?: string;
  /** Players who took over a bot's hand mid-game: their result doesn't move their rating. */
  lateJoiners?: string[];
}

export interface PublicTable {
  code: string;
  status: 'lobby' | 'playing';
  host: string;
  settings: GameSettings;
  players: { userId: string | null; name: string; avatarVer: number; isBot: boolean }[];
  /** Seats a newcomer can take: empty ones, or bots */
  open: number;
}

export class RoomManager {
  rooms = new Map<string, Room>();
  private timers = new Map<string, NodeJS.Timeout>();
  private saveTimers = new Map<string, NodeJS.Timeout>();

  /** room code → users currently in the voice channel */
  voice = new Map<string, Set<string>>();

  constructor(private io: Server, private db: Db, private push: Push) {}

  async restore() {
    const rows = await this.db.query<{ code: string; data: Room }>(
      `select code, data from ramy.rooms where updated_at > now() - interval '24 hours'`,
    );
    for (const { data } of rows) {
      data.deadline = null;
      data.deadlineTurn = null;
      data.away = {};
      data.botFor = data.botFor ?? [];
      this.rooms.set(data.code, data);
      this.schedule(data);
    }
    await this.db.query(`delete from ramy.rooms where updated_at < now() - interval '24 hours'`);
    console.log(`[rooms] restored ${rows.length} room(s)`);
    setInterval(() => this.cleanup(), 30 * 60_000).unref();
  }

  private cleanup() {
    for (const room of this.rooms.values()) {
      if (Date.now() - room.updatedAt > ROOM_TTL_MS) {
        this.rooms.delete(room.code);
        this.db.query('delete from ramy.rooms where code = $1', [room.code]).catch(() => {});
      }
    }
  }

  private persist(room: Room) {
    room.updatedAt = Date.now();
    clearTimeout(this.saveTimers.get(room.code));
    this.saveTimers.set(
      room.code,
      setTimeout(() => {
        this.db
          .query(
            `insert into ramy.rooms (code, data, updated_at) values ($1, $2, now())
             on conflict (code) do update set data = excluded.data, updated_at = now()`,
            [room.code, JSON.stringify(room)],
          )
          .catch((e) => console.error('[rooms] save failed', e));
      }, 800),
    );
  }

  newCode(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    let code = '';
    do code = Array.from({ length: 4 }, () => alphabet[randomInt(alphabet.length)]).join('');
    while (this.rooms.has(code));
    return code;
  }

  seatOf(room: Room, userId: string) {
    return room.seats.findIndex((s) => s?.userId === userId);
  }

  /** The room where this user currently has an unfinished game, if any. */
  activeRoomOf(userId: string): string | null {
    for (const room of this.rooms.values()) {
      if (room.status === 'playing' && this.seatOf(room, userId) >= 0) return room.code;
    }
    return null;
  }

  create(user: User, settingsIn: Partial<GameSettings>, isPublic = false): Room {
    const settings = sanitizeSettings(settingsIn);
    const room: Room = {
      code: this.newCode(),
      hostId: user.id,
      settings,
      seats: Array.from({ length: settings.maxPlayers }, () => null),
      status: 'lobby',
      game: null,
      deadline: null,
      deadlineTurn: null,
      ready: [],
      chat: [],
      chatSeq: 0,
      updatedAt: Date.now(),
      recorded: false,
      away: {},
      botFor: [],
      isPublic,
      kind: 'normal',
    };
    room.seats[0] = { userId: user.id, name: user.name, isBot: false, avatarVer: user.avatar_ver };
    this.rooms.set(room.code, room);
    this.persist(room);
    return room;
  }

  /** Starts (or resumes) today's daily deal for this user. */
  createDaily(user: User, day: string): Room {
    for (const r of this.rooms.values()) {
      if (r.kind === 'daily' && r.day === day && r.status === 'playing' && this.seatOf(r, user.id) === 0) return r;
    }
    const room = this.create(user, DAILY_SETTINGS);
    room.kind = 'daily';
    room.day = day;
    for (let i = 1; i < 4; i++) room.seats[i] = { userId: null, name: BOT_NAMES[i - 1], isBot: true, avatarVer: 0 };
    const players = (room.seats as SeatInfo[]).map((s, i) => ({ id: s.userId ?? `bot${i}`, name: s.name, isBot: s.isBot }));
    // the same deal for everyone today; the rest of the game (bots, reshuffles) uses the normal rng
    room.game = createGame(DAILY_SETTINGS, players, seededRng(`daily:${day}`));
    room.status = 'playing';
    this.afterChange(room);
    return room;
  }

  /** Returns an error code when this user may not enter the room. */
  join(room: Room, user: User): string | null {
    const seat = this.seatOf(room, user.id);
    if (seat >= 0) {
      const s = room.seats[seat]!;
      s.name = user.name;
      s.avatarVer = user.avatar_ver;
      return null;
    }
    if (room.kind === 'daily') return 'PRIVATE_ROOM';
    const me: SeatInfo = { userId: user.id, name: user.name, isBot: false, avatarVer: user.avatar_ver };
    if (room.status === 'lobby') {
      let free = room.seats.findIndex((s) => s === null);
      // public table already full of bots: a real person takes a bot's place
      if (free < 0 && room.isPublic) free = room.seats.findIndex((s) => s?.isBot);
      if (free >= 0) room.seats[free] = me;
      this.persist(room);
      return null;
    }
    if (room.status === 'playing' && room.isPublic && room.game) {
      // open table mid-game: take over a bot's hand
      const botSeat = room.seats.findIndex((s) => s?.isBot);
      if (botSeat >= 0) {
        room.seats[botSeat] = me;
        room.game.players[botSeat] = { id: user.id, name: user.name, isBot: false };
        room.lateJoiners = [...(room.lateJoiners ?? []), user.id];
        this.afterChange(room);
      }
    }
    return null; // otherwise: spectator
  }

  setPublic(room: Room, userId: string, isPublic: boolean) {
    if (room.hostId !== userId || room.kind === 'daily') return;
    room.isPublic = !!isPublic;
    this.persist(room);
  }

  /** Public tables someone could join right now, waiting rooms first, then busiest. */
  publicTables(): PublicTable[] {
    const out: (PublicTable & { humans: number })[] = [];
    for (const room of this.rooms.values()) {
      if (!room.isPublic || room.kind === 'daily' || (room.status !== 'lobby' && room.status !== 'playing')) continue;
      const sockets = this.io.sockets.adapter.rooms.get(`room:${room.code}`);
      const online = new Set([...(sockets ?? [])].map((id) => this.io.sockets.sockets.get(id)?.data.user?.id));
      const humans = room.seats.filter((s) => s && !s.isBot && s.userId && online.has(s.userId)).length;
      if (!humans) continue; // abandoned
      const bots = room.seats.filter((s) => s?.isBot).length;
      const open = room.status === 'lobby' ? room.seats.filter((s) => !s || s.isBot).length : bots;
      if (!open) continue;
      out.push({
        code: room.code,
        status: room.status,
        host: room.seats.find((s) => s?.userId === room.hostId)?.name ?? '',
        settings: room.settings,
        players: (room.seats.filter(Boolean) as SeatInfo[]).map((s) => ({ userId: s.userId, name: s.name, avatarVer: s.avatarVer, isBot: s.isBot })),
        open,
        humans,
      });
    }
    return out
      .sort((a, b) => Number(a.status === 'playing') - Number(b.status === 'playing') || b.humans - a.humans)
      .slice(0, 30)
      .map(({ humans: _h, ...t }) => t);
  }

  leave(room: Room, userId: string) {
    if (room.status !== 'lobby') return;
    const seat = this.seatOf(room, userId);
    if (seat >= 0) room.seats[seat] = null;
    if (room.hostId === userId) {
      const next = room.seats.find((s) => s && !s.isBot && s.userId);
      if (next) room.hostId = next.userId!;
    }
    if (!room.seats.some((s) => s && !s.isBot)) {
      this.rooms.delete(room.code);
      this.db.query('delete from ramy.rooms where code = $1', [room.code]).catch(() => {});
      return;
    }
    this.persist(room);
  }

  moveSeat(room: Room, userId: string, to: number) {
    if (room.status !== 'lobby' || to < 0 || to >= room.seats.length || room.seats[to]) return;
    const from = this.seatOf(room, userId);
    if (from < 0) return;
    room.seats[to] = room.seats[from];
    room.seats[from] = null;
    this.persist(room);
  }

  updateSettings(room: Room, userId: string, input: Partial<GameSettings>) {
    if (room.hostId !== userId || room.status === 'playing' || room.kind === 'daily') return;
    const settings = sanitizeSettings({ ...room.settings, ...input });
    let seated = room.seats.filter(Boolean) as SeatInfo[];
    // making the table smaller: bots leave first; never remove a real player
    while (settings.maxPlayers < seated.length) {
      const lastBot = seated.map((s) => s.isBot).lastIndexOf(true);
      if (lastBot < 0) break;
      seated = seated.filter((_, i) => i !== lastBot);
    }
    if (settings.maxPlayers < seated.length) {
      settings.maxPlayers = room.settings.maxPlayers;
      seated = room.seats.filter(Boolean) as SeatInfo[];
    }
    const resized = sanitizeSettings(settings);
    if (resized.maxPlayers !== room.seats.length) {
      const next: (SeatInfo | null)[] = Array.from({ length: resized.maxPlayers }, () => null);
      seated.forEach((s, i) => (next[i] = s));
      room.seats = next;
    }
    room.settings = resized;
    this.persist(room);
  }

  addBot(room: Room, userId: string, seat?: number) {
    if (room.hostId !== userId || room.status !== 'lobby') return;
    const idx = seat !== undefined && room.seats[seat] === null ? seat : room.seats.findIndex((s) => s === null);
    if (idx < 0) return;
    const used = new Set(room.seats.map((s) => s?.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${idx + 1}`;
    room.seats[idx] = { userId: null, name, isBot: true, avatarVer: 0 };
    this.persist(room);
  }

  /** The host hands the room over to another seated (human) player. */
  makeHost(room: Room, userId: string, seat: number): string | null {
    if (room.hostId !== userId) return 'NOT_HOST';
    if (room.status === 'playing') return 'WRONG_PHASE';
    const target = room.seats[seat];
    if (!target || target.isBot || !target.userId || target.userId === userId) return 'BAD_ACTION';
    room.hostId = target.userId;
    this.persist(room);
    return null;
  }

  kick(room: Room, userId: string, seat: number) {
    if (room.hostId !== userId || room.status !== 'lobby' || !room.seats[seat]) return;
    if (room.seats[seat]!.userId === userId) return;
    room.seats[seat] = null;
    this.persist(room);
  }

  start(room: Room, userId: string) {
    if (room.hostId !== userId || room.status === 'playing') return 'NOT_HOST';
    const seated = room.seats.filter(Boolean) as SeatInfo[];
    if (seated.length < 2) return 'NEED_PLAYERS';
    if (room.settings.teams && seated.length !== 4) return 'NEED_FOUR';
    // close gaps so seats are contiguous; teams keep their positions (always 4 seated)
    room.seats = seated.length === room.seats.length ? room.seats : seated;
    const players = (room.seats as SeatInfo[]).map((s, i) => ({ id: s.userId ?? `bot${i}`, name: s.name, isBot: s.isBot }));
    room.game = createGame({ ...room.settings, maxPlayers: players.length as 2 | 3 | 4 }, players, rng);
    room.status = 'playing';
    room.ready = [];
    room.recorded = false;
    room.botFor = [];
    for (const s of room.seats as SeatInfo[]) {
      if (s.userId && s.userId !== userId && !this.isVisible(s.userId)) {
        this.push.send(s.userId, { title: 'Ramy Tounsi', body: '🃏 Yalla! La partie commence', url: `/room/${room.code}`, tag: `start-${room.code}` }).catch(() => {});
      }
    }
    this.afterChange(room);
    return null;
  }

  act(room: Room, userId: string, action: Action): string | null {
    if (!room.game) return 'NO_GAME';
    const seat = this.seatOf(room, userId);
    if (seat < 0) return 'NOT_SEATED';
    try {
      room.game = applyAction(room.game, seat, action, rng);
    } catch (e) {
      if (e instanceof RamyError) return e.code + (e.detail ? `:${e.detail}` : '');
      console.error(e);
      return 'BAD_ACTION';
    }
    this.afterChange(room);
    return null;
  }

  markReady(room: Room, userId: string) {
    if (room.game?.phase !== 'roundEnd') return;
    if (!room.ready.includes(userId)) room.ready.push(userId);
    const humans = (room.seats.filter((s) => s && !s.isBot) as SeatInfo[])
      .map((s) => s.userId!)
      .filter((uid) => !room.botFor.includes(uid) && !room.away[uid]);
    if (humans.every((h) => room.ready.includes(h))) this.nextRound(room);
    else this.broadcast(room);
  }

  /** Tapped "ready" by mistake: take it back (the round timer still runs). */
  markUnready(room: Room, userId: string) {
    if (room.game?.phase !== 'roundEnd' || !room.ready.includes(userId)) return;
    room.ready = room.ready.filter((u) => u !== userId);
    this.broadcast(room);
  }

  private nextRound(room: Room) {
    if (room.game?.phase !== 'roundEnd') return;
    room.game = startNextRound(room.game, rng);
    room.ready = [];
    this.afterChange(room);
  }

  rematch(room: Room, userId: string) {
    if (room.hostId !== userId || room.status !== 'finished' || room.kind === 'daily') return;
    room.status = 'lobby';
    room.game = null;
    room.deadline = null;
    room.lateJoiners = [];
    room.seats = Array.from({ length: room.settings.maxPlayers }, (_, i) => room.seats[i] ?? null);
    this.persist(room);
    this.broadcast(room);
  }

  chat(room: Room, user: User, text: string) {
    const clean = text.trim().slice(0, 200);
    if (!clean) return;
    room.chat.push({ id: ++room.chatSeq, userId: user.id, name: user.name, text: clean, at: Date.now() });
    if (room.chat.length > 60) room.chat.splice(0, room.chat.length - 60);
    this.persist(room);
    this.io.to(`room:${room.code}`).emit('chat', room.chat[room.chat.length - 1]);
  }

  /** Called after every state change: timers, bots, stats, persistence, broadcast. */
  private afterChange(room: Room) {
    const g = room.game;
    if (g && g.phase === 'gameEnd' && !room.recorded) {
      room.recorded = true;
      room.status = 'finished';
      room.deadline = null;
      this.recordGame(room).catch((e) => console.error('[stats] failed', e));
    }
    this.notifyTurn(room);
    this.schedule(room);
    this.persist(room);
    this.broadcast(room);
  }

  /** Is any of this user's open app windows in the foreground? */
  isVisible(userId: string) {
    for (const s of this.io.sockets.sockets.values()) {
      if (s.data.user?.id === userId && s.data.visible !== false) return true;
    }
    return false;
  }

  private notifyTurn(room: Room) {
    const g = room.game;
    if (!g || g.phase !== 'draw') return;
    const key = `${g.round}-${g.turnNo}`;
    if (room.lastNotified === key) return;
    room.lastNotified = key;
    const uid = room.seats[g.turn]?.userId;
    if (!uid || room.kind === 'daily' || room.botFor.includes(uid) || this.isVisible(uid)) return;
    this.push.send(uid, { title: 'Ramy Tounsi', body: '🫵 Dourek! It’s your turn', url: `/room/${room.code}`, tag: `turn-${room.code}` }).catch(() => {});
  }

  /** Someone gently reminds the current player to play. */
  nudge(room: Room, from: User): string | null {
    const g = room.game;
    if (!g || room.status !== 'playing' || (g.phase !== 'draw' && g.phase !== 'play')) return 'WRONG_PHASE';
    if (room.lastNudge && Date.now() - room.lastNudge < NUDGE_COOLDOWN_MS) return 'TOO_MANY';
    const uid = room.seats[g.turn]?.userId;
    if (!uid || uid === from.id) return 'BAD_ACTION';
    room.lastNudge = Date.now();
    for (const s of this.io.sockets.sockets.values()) {
      if (s.data.user?.id === uid) s.emit('nudged', { from: from.name });
    }
    if (!this.isVisible(uid)) {
      this.push.send(uid, { title: 'Ramy Tounsi', body: `⏰ ${from.name}: Yezzi, el3ab!`, url: `/room/${room.code}`, tag: `nudge-${room.code}` }).catch(() => {});
    }
    return null;
  }

  /** Recompute who is connected; start the takeover countdown for those who left. */
  presence(room: Room) {
    const sockets = this.io.sockets.adapter.rooms.get(`room:${room.code}`) ?? new Set<string>();
    const online = new Set<string>();
    for (const id of sockets) {
      const uid = this.io.sockets.sockets.get(id)?.data.user?.id;
      if (uid) online.add(uid);
    }
    let changed = false;
    for (const s of room.seats) {
      if (!s?.userId) continue;
      if (online.has(s.userId)) {
        if (room.away[s.userId] || room.botFor.includes(s.userId)) changed = true;
        delete room.away[s.userId];
        room.botFor = room.botFor.filter((u) => u !== s.userId);
      } else if (!room.away[s.userId]) {
        room.away[s.userId] = Date.now();
        changed = true;
      }
    }
    if (changed) this.schedule(room);
    this.broadcast(room);
  }

  private schedule(room: Room) {
    clearTimeout(this.timers.get(room.code));
    const g = room.game;
    if (!g || room.status !== 'playing') return;
    const set = (ms: number, fn: () => void) => this.timers.set(room.code, setTimeout(fn, ms));

    if (g.phase === 'roundEnd') {
      room.deadline = room.deadline && room.deadlineTurn === -g.round ? room.deadline : Date.now() + NEXT_ROUND_MS;
      room.deadlineTurn = -g.round;
      set(room.deadline - Date.now(), () => this.nextRound(room));
      return;
    }
    if (g.players[g.turn].isBot) {
      room.deadline = null;
      set(g.phase === 'draw' ? 900 + randomInt(700) : 700 + randomInt(500), () => this.runStep(room, botStep));
      return;
    }
    const uid = room.seats[g.turn]?.userId;
    if (uid && room.botFor.includes(uid)) {
      room.deadline = null;
      set(800 + randomInt(500), () => this.runStep(room, botStep));
      return;
    }
    // the daily deal simply waits for its player: no bot ever plays your daily hand
    if (uid && room.away[uid] && room.kind !== 'daily') {
      const takeAt = room.away[uid] + TAKEOVER_MS;
      room.deadline = takeAt;
      room.deadlineTurn = g.turnNo;
      set(Math.max(0, takeAt - Date.now()), () => {
        if (!room.botFor.includes(uid)) room.botFor.push(uid);
        this.runStep(room, botStep);
      });
      return;
    }
    if (room.settings.turnSeconds > 0) {
      if (room.deadlineTurn !== g.turnNo || !room.deadline) {
        room.deadline = Date.now() + room.settings.turnSeconds * 1000;
        room.deadlineTurn = g.turnNo;
      }
      set(Math.max(0, room.deadline - Date.now()), () => this.runStep(room, autoStep, true));
    } else {
      room.deadline = null;
    }
  }

  private runStep(room: Room, step: typeof botStep, untilTurnEnds = false) {
    const g = room.game;
    if (!g || g.phase === 'roundEnd' || g.phase === 'gameEnd') return;
    const seat = g.turn;
    try {
      room.game = applyAction(g, seat, step(g, seat, rng), rng);
      if (untilTurnEnds) {
        let guard = 0;
        while (room.game.turn === seat && (room.game.phase === 'draw' || room.game.phase === 'play') && guard++ < 6) {
          room.game = applyAction(room.game, seat, autoStep(room.game, seat), rng);
        }
      }
    } catch (e) {
      // Fall back to the simplest legal move so the game never gets stuck
      try {
        room.game = applyAction(room.game!, seat, autoStep(room.game!, seat), rng);
      } catch (e2) {
        console.error('[bot] stuck', e, e2);
      }
    }
    this.afterChange(room);
  }

  private async recordGame(room: Room) {
    const g = room.game!;
    if (room.kind === 'daily') return this.recordDaily(room);
    const totals = seatTotals(g);
    const humans = (room.seats as SeatInfo[]).map((s, seat) => ({ ...s, seat })).filter((s) => !s.isBot && s.userId);
    const players = (room.seats as SeatInfo[]).map((s, seat) => ({ name: s.name, userId: s.userId, isBot: s.isBot, total: totals[seat] }));
    const [row] = await this.db.query<{ id: string }>(
      'insert into ramy.games (room_code, settings, players, winners, rounds) values ($1, $2, $3, $4, $5) returning id',
      [room.code, JSON.stringify(g.settings), JSON.stringify({ players, teamTotals: teamTotals(g) }), JSON.stringify(g.winners), g.history.length],
    );
    for (const h of humans) {
      const won = !!g.winners?.includes(h.seat);
      const roundsWon = g.history.filter((r) => r.winner === h.seat).length;
      const ramis = g.history.filter((r) => r.winner === h.seat && r.rami).length;
      await this.db.query(
        'insert into ramy.game_players (game_id, user_id, seat, total, won) values ($1, $2, $3, $4, $5) on conflict do nothing',
        [row.id, h.userId, h.seat, totals[h.seat], won],
      );
      const [u] = await this.db.query<{ games_played: number; games_won: number; ramis: number }>(
        `update ramy.users set games_played = games_played + 1, games_won = games_won + $2,
         rounds_won = rounds_won + $3, ramis = ramis + $4 where id = $1 returning games_played, games_won, ramis`,
        [h.userId, won ? 1 : 0, roundsWon, ramis],
      );
      const codes = achievementsFor(g, h.seat, u);
      for (const code of codes) {
        const [fresh] = await this.db.query('insert into ramy.achievements (user_id, code) values ($1, $2) on conflict do nothing returning code', [h.userId, code]);
        if (!fresh) continue;
        for (const s of this.io.sockets.sockets.values()) {
          if (s.data.user?.id === h.userId) s.emit('achievement', { code });
        }
      }
    }
    await this.updateRatings(room, humans.map((h) => ({ userId: h.userId!, seat: h.seat })));
  }

  /** Elo between the people at the table (bots and mid-game joiners don't count). */
  private async updateRatings(room: Room, humans: { userId: string; seat: number }[]) {
    const g = room.game!;
    const rated = humans.filter((h) => !room.lateJoiners?.includes(h.userId));
    if (rated.length < 2) return;
    const rows = await this.db.query<{ id: string; rating: number; rated_games: number }>(
      'select id, rating, rated_games from ramy.users where id = any($1)',
      [rated.map((h) => h.userId)],
    );
    const team = teamTotals(g);
    const totals = seatTotals(g);
    const deltas = eloDeltas(
      rated.flatMap((h) => {
        const u = rows.find((r) => r.id === h.userId);
        if (!u) return [];
        const t = teamOf(g.settings, h.seat);
        return [{ id: h.userId, rating: u.rating, games: u.rated_games, score: team && t !== null ? team[t] : totals[h.seat], team: t }];
      }),
    );
    for (const [userId, delta] of deltas) {
      const [u] = await this.db.query<{ rating: number }>(
        'update ramy.users set rating = rating + $2, rated_games = rated_games + 1 where id = $1 returning rating',
        [userId, delta],
      );
      for (const s of this.io.sockets.sockets.values()) {
        if (s.data.user?.id === userId) s.emit('rating', { rating: u.rating, delta });
      }
    }
  }

  private async recordDaily(room: Room) {
    const g = room.game!;
    const r = g.history[0];
    const userId = room.seats[0]?.userId;
    if (!r || !userId || !room.day) return;
    await this.db.query(
      'insert into ramy.daily_results (day, user_id, penalty, turns, won, rami) values ($1, $2, $3, $4, $5, $6) on conflict do nothing',
      [room.day, userId, r.scores[0], g.turnNo, r.winner === 0, r.winner === 0 && r.rami],
    );
    for (const s of this.io.sockets.sockets.values()) {
      if (s.data.user?.id === userId) s.emit('daily:done', { day: room.day });
    }
  }

  roomPayload(room: Room, online: Set<string>) {
    return {
      code: room.code,
      hostId: room.hostId,
      settings: room.settings,
      status: room.status,
      seats: room.seats.map(
        (s) =>
          s && {
            ...s,
            online: s.isBot || (s.userId ? online.has(s.userId) : false),
            awaySince: s.userId ? (room.away[s.userId] ?? null) : null,
            botPlaying: !!s.userId && room.botFor.includes(s.userId),
          },
      ),
      voice: [...(this.voice.get(room.code) ?? [])],
      isPublic: !!room.isPublic,
      kind: room.kind ?? 'normal',
      ready: room.ready,
      deadline: room.deadline,
      chat: room.chat.slice(-30),
    };
  }

  broadcast(room: Room) {
    const sockets = this.io.sockets.adapter.rooms.get(`room:${room.code}`);
    if (!sockets) return;
    const online = new Set<string>();
    for (const id of sockets) {
      const s = this.io.sockets.sockets.get(id);
      if (s?.data.user) online.add(s.data.user.id);
    }
    const payload = this.roomPayload(room, online);
    for (const id of sockets) {
      const s = this.io.sockets.sockets.get(id) as Socket | undefined;
      if (!s) continue;
      const seat = this.seatOf(room, s.data.user.id);
      s.emit('room', payload);
      if (room.game) s.emit('game', viewFor(room.game, seat));
    }
  }
}
