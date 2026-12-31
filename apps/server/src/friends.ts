import { randomInt } from 'node:crypto';
import { type RequestHandler, Router } from 'express';
import type { Server } from 'socket.io';
import type { Db } from './db.js';
import type { Push } from './push.js';
import type { RoomManager } from './rooms.js';
import { type AuthedRequest, type User, limited } from './auth.js';

/**
 * Friends: everyone has a short friend code to share. Entering someone's code (or opening their link)
 * makes you friends right away — they chose to share it. Players you met at a table can be sent a request instead.
 * Friends can then invite each other straight into a room (live banner + push notification).
 */
const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_FRIENDS = 200;

interface Person {
  id: string;
  name: string;
  avatarVer: number;
}

export class Friends {
  constructor(private db: Db, private io: Server, private push: Push, private rooms: RoomManager) {}

  async codeOf(userId: string): Promise<string> {
    const [row] = await this.db.query<{ friend_code: string | null }>('select friend_code from ramy.users where id = $1', [userId]);
    if (row?.friend_code) return row.friend_code;
    for (;;) {
      const code = Array.from({ length: 6 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');
      try {
        const [u] = await this.db.query<{ friend_code: string }>(
          'update ramy.users set friend_code = $2 where id = $1 and friend_code is null returning friend_code',
          [userId, code],
        );
        if (u) return u.friend_code;
        return this.codeOf(userId); // another request set it first
      } catch {
        /* code taken: try another */
      }
    }
  }

  /** Accepted friendship in either direction. */
  async areFriends(a: string, b: string) {
    const rows = await this.db.query(
      `select 1 from ramy.friends where status = 'accepted' and ((user_id = $1 and friend_id = $2) or (user_id = $2 and friend_id = $1))`,
      [a, b],
    );
    return rows.length > 0;
  }

  isOnline(userId: string) {
    for (const s of this.io.sockets.sockets.values()) if (s.data.user?.id === userId) return true;
    return false;
  }

  /** Tell every open window of these users to reload their friends list. */
  ping(...userIds: string[]) {
    for (const s of this.io.sockets.sockets.values()) if (userIds.includes(s.data.user?.id)) s.emit('friends');
  }

  private emitTo(userId: string, event: string, payload: unknown) {
    for (const s of this.io.sockets.sockets.values()) if (s.data.user?.id === userId) s.emit(event, payload);
  }

  async list(userId: string) {
    const rows = await this.db.query<Person & { status: string; outgoing: boolean }>(
      `select u.id, u.name, u.avatar_ver as "avatarVer", f.status, (f.user_id = $1) as outgoing
       from ramy.friends f join ramy.users u on u.id = case when f.user_id = $1 then f.friend_id else f.user_id end
       where f.user_id = $1 or f.friend_id = $1
       order by lower(u.name)`,
      [userId],
    );
    const known = new Set(rows.map((r) => r.id));
    const recent = await this.db.query<Person>(
      `select u.id, u.name, u.avatar_ver as "avatarVer", max(g.finished_at) as last
       from ramy.game_players me join ramy.game_players other on other.game_id = me.game_id and other.user_id <> me.user_id
       join ramy.games g on g.id = me.game_id join ramy.users u on u.id = other.user_id
       where me.user_id = $1 group by u.id order by last desc limit 12`,
      [userId],
    );
    const person = (r: Person) => ({ id: r.id, name: r.name, avatarVer: r.avatarVer });
    return {
      code: await this.codeOf(userId),
      friends: rows
        .filter((r) => r.status === 'accepted')
        .map((r) => ({ ...person(r), online: this.isOnline(r.id), playing: this.rooms.activeRoomOf(r.id) !== null }))
        // online friends first
        .sort((a, b) => Number(b.online) - Number(a.online)),
      incoming: rows.filter((r) => r.status === 'pending' && !r.outgoing).map(person),
      outgoing: rows.filter((r) => r.status === 'pending' && r.outgoing).map(person),
      suggestions: recent.filter((r) => !known.has(r.id)).slice(0, 6).map(person),
    };
  }

  private async count(userId: string) {
    const [r] = await this.db.query<{ n: number }>(
      `select count(*)::int as n from ramy.friends where status = 'accepted' and (user_id = $1 or friend_id = $1)`,
      [userId],
    );
    return r?.n ?? 0;
  }

  /** Become friends with `other`, or send them a request. Returns an error code or null. */
  async connect(me: User, otherId: string, instant: boolean): Promise<string | null> {
    if (otherId === me.id) return 'FRIEND_SELF';
    const [other] = await this.db.query<{ id: string }>('select id from ramy.users where id = $1', [otherId]);
    if (!other) return 'FRIEND_NOT_FOUND';
    if (await this.areFriends(me.id, otherId)) return 'FRIEND_ALREADY';
    if ((await this.count(me.id)) >= MAX_FRIENDS) return 'TOO_MANY';
    const [reverse] = await this.db.query('select 1 from ramy.friends where user_id = $1 and friend_id = $2', [otherId, me.id]);
    if (reverse || instant) {
      // they already asked me, or I have their code: friends on both sides
      await this.db.query('delete from ramy.friends where user_id = $1 and friend_id = $2', [otherId, me.id]);
      await this.db.query(
        `insert into ramy.friends (user_id, friend_id, status) values ($1, $2, 'accepted')
         on conflict (user_id, friend_id) do update set status = 'accepted'`,
        [me.id, otherId],
      );
      this.emitTo(otherId, 'friend:new', { name: me.name });
    } else {
      await this.db.query(`insert into ramy.friends (user_id, friend_id) values ($1, $2) on conflict do nothing`, [me.id, otherId]);
      this.emitTo(otherId, 'friend:request', { name: me.name });
      if (!this.rooms.isVisible(otherId)) {
        this.push.send(otherId, { title: 'Ramy Tounsi', body: `${me.name} — demande d’ami / friend request`, url: '/friends', tag: `friend-${me.id}` }).catch(() => {});
      }
    }
    this.ping(me.id, otherId);
    return null;
  }

  async remove(me: string, otherId: string) {
    await this.db.query('delete from ramy.friends where (user_id = $1 and friend_id = $2) or (user_id = $2 and friend_id = $1)', [me, otherId]);
    this.ping(me, otherId);
  }

  /** Invite a friend into the room I'm in. */
  async invite(me: User, roomCode: string | null, friendId: string): Promise<string | null> {
    const room = roomCode ? this.rooms.rooms.get(roomCode) : undefined;
    if (!room) return 'NO_ROOM';
    if (limited(`invite:${me.id}`, 12, 60_000) || limited(`invite:${me.id}:${friendId}`, 1, 15_000)) return 'TOO_MANY';
    if (!(await this.areFriends(me.id, friendId))) return 'FRIEND_NOT_FOUND';
    this.emitTo(friendId, 'invite', { code: room.code, from: { id: me.id, name: me.name, avatarVer: me.avatar_ver } });
    if (!this.rooms.isVisible(friendId)) {
      this.push
        .send(friendId, { title: 'Ramy Tounsi', body: `🃏 ${me.name}: Yalla, ija el3ab! (${room.code})`, url: `/room/${room.code}`, tag: `invite-${room.code}` })
        .catch(() => {});
    }
    return null;
  }

  routes(auth: RequestHandler) {
    const r = Router();
    const me = (req: unknown) => (req as AuthedRequest).user;

    r.get('/', auth, async (req, res) => res.json(await this.list(me(req).id)));

    // by friend code or link: instant friendship
    r.post('/add', auth, async (req, res) => {
      const code = String(req.body?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (code.length !== 6 || limited(`addfriend:${me(req).id}`, 10, 60_000)) return res.status(400).json({ error: code.length !== 6 ? 'FRIEND_NOT_FOUND' : 'TOO_MANY' });
      const [u] = await this.db.query<Person>('select id, name, avatar_ver as "avatarVer" from ramy.users where friend_code = $1', [code]);
      if (!u) return res.status(404).json({ error: 'FRIEND_NOT_FOUND' });
      const error = await this.connect(me(req), u.id, true);
      if (error && error !== 'FRIEND_ALREADY') return res.status(400).json({ error });
      res.json({ friend: u, already: error === 'FRIEND_ALREADY' });
    });

    // to someone met at a table: they must accept
    r.post('/request', auth, async (req, res) => {
      if (limited(`reqfriend:${me(req).id}`, 10, 60_000)) return res.status(429).json({ error: 'TOO_MANY' });
      const error = await this.connect(me(req), String(req.body?.userId ?? ''), false);
      if (error) return res.status(400).json({ error });
      res.json({ ok: true });
    });

    r.post('/:id/accept', auth, async (req, res) => {
      const [pending] = await this.db.query(`select 1 from ramy.friends where user_id = $1 and friend_id = $2 and status = 'pending'`, [req.params.id, me(req).id]);
      if (!pending) return res.status(404).json({ error: 'FRIEND_NOT_FOUND' });
      const error = await this.connect(me(req), req.params.id, true);
      if (error) return res.status(400).json({ error });
      res.json({ ok: true });
    });

    // unfriend, decline or cancel
    r.delete('/:id', auth, async (req, res) => {
      await this.remove(me(req).id, req.params.id);
      res.json({ ok: true });
    });

    return r;
  }
}
