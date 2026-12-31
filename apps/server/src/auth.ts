import { createHash, randomBytes, randomInt } from 'node:crypto';
import type { Request, Response, NextFunction, Router } from 'express';
import express from 'express';
import type { Db } from './db.js';
import { emailEnabled, sendLoginCode } from './email.js';

const SECRET = process.env.SECRET ?? 'dev-secret';
const CODE_TTL_MIN = 10;
const LINK_TTL_MIN = 10;

export interface User {
  id: string;
  email: string;
  name: string;
  prefs: Record<string, unknown>;
  avatar_ver: number;
  games_played: number;
  games_won: number;
  rounds_won: number;
  ramis: number;
  rating: number;
  rated_games: number;
}

export const publicUser = (u: User) => ({
  id: u.id,
  email: u.email,
  name: u.name,
  prefs: u.prefs ?? {},
  avatarVer: u.avatar_ver,
  stats: { played: u.games_played, won: u.games_won, roundsWon: u.rounds_won, ramis: u.ramis, rating: u.rating ?? 1000, ratedGames: u.rated_games ?? 0 },
});

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const hashCode = (email: string, code: string) => sha(`${SECRET}:${email}:${code}`);
const newId = () => randomBytes(9).toString('base64url');

/** Tiny in-memory rate limiter: max `limit` hits per key per window. */
const hits = new Map<string, number[]>();
export function limited(key: string, limit: number, windowMs: number): boolean {
  const now = Date.now();
  const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
  list.push(now);
  hits.set(key, list);
  return list.length > limit;
}

export async function userFromToken(db: Db, token: string | undefined): Promise<User | null> {
  if (!token) return null;
  const rows = await db.query<User>(
    `update ramy.sessions set last_seen = now() where token_hash = $1
     returning (select row_to_json(u) from ramy.users u where u.id = sessions.user_id) as u`,
    [sha(token)],
  );
  return (rows[0] as any)?.u ?? null;
}

async function createSession(db: Db, userId: string, device: string | undefined) {
  const token = randomBytes(32).toString('base64url');
  await db.query('insert into ramy.sessions (token_hash, user_id, device) values ($1, $2, $3)', [sha(token), userId, (device ?? '').slice(0, 120)]);
  return token;
}

const normEmail = (e: unknown) => (typeof e === 'string' ? e.trim().toLowerCase() : '');
const validEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 200;

export type AuthedRequest = Request & { user: User; token: string };

export function requireAuth(db: Db) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const token = req.headers.authorization?.replace(/^Bearer /, '');
    const user = await userFromToken(db, token).catch(() => null);
    if (!user) return res.status(401).json({ error: 'UNAUTHORIZED' });
    (req as AuthedRequest).user = user;
    (req as AuthedRequest).token = token!;
    next();
  };
}

export function authRoutes(db: Db): Router {
  const r = express.Router();
  const auth = requireAuth(db);

  // Step 1: send a 6-digit code by email
  r.post('/email', async (req, res) => {
    const email = normEmail(req.body?.email);
    if (!validEmail(email)) return res.status(400).json({ error: 'BAD_EMAIL' });
    if (limited(`ip:${req.ip}`, 10, 10 * 60_000) || limited(`mail:${email}`, 1, 30_000)) {
      return res.status(429).json({ error: 'TOO_MANY' });
    }
    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await db.query(
      `insert into ramy.login_codes (email, code_hash, expires_at, attempts) values ($1, $2, now() + interval '${CODE_TTL_MIN} minutes', 0)
       on conflict (email) do update set code_hash = excluded.code_hash, expires_at = excluded.expires_at, attempts = 0`,
      [email, hashCode(email, code)],
    );
    try {
      await sendLoginCode(email, code);
    } catch (e) {
      console.error('[email] failed', e);
      return res.status(502).json({ error: 'EMAIL_FAILED' });
    }
    const devCode = !emailEnabled && process.env.DEV_SHOW_CODE === '1' ? code : undefined;
    res.json({ ok: true, devCode });
  });

  // Step 2: verify the code → session token (creates the account on first login)
  r.post('/verify', async (req, res) => {
    const email = normEmail(req.body?.email);
    const code = String(req.body?.code ?? '').replace(/\D/g, '');
    const [row] = await db.query<{ code_hash: string; expires_at: string; attempts: number }>(
      'select code_hash, expires_at, attempts from ramy.login_codes where email = $1',
      [email],
    );
    if (!row || new Date(row.expires_at).getTime() < Date.now() || row.attempts >= 5) {
      return res.status(400).json({ error: 'CODE_EXPIRED' });
    }
    if (row.code_hash !== hashCode(email, code)) {
      await db.query('update ramy.login_codes set attempts = attempts + 1 where email = $1', [email]);
      return res.status(400).json({ error: 'BAD_CODE' });
    }
    await db.query('delete from ramy.login_codes where email = $1', [email]);
    let [user] = await db.query<User>('select * from ramy.users where email = $1', [email]);
    const isNew = !user;
    if (!user) {
      const name = email.split('@')[0].replace(/[^\p{L}\p{N}_ .-]/gu, '').slice(0, 16) || 'Joueur';
      [user] = await db.query<User>('insert into ramy.users (id, email, name) values ($1, $2, $3) returning *', [newId(), email, name]);
    }
    const token = await createSession(db, user.id, req.headers['user-agent']);
    res.json({ token, user: publicUser(user), isNew });
  });

  // Logged-in device creates a short code to sign in on another phone (no email needed)
  r.post('/link-code', auth, async (req, res) => {
    const user = (req as AuthedRequest).user;
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const code = Array.from({ length: 6 }, () => alphabet[randomInt(alphabet.length)]).join('');
    await db.query('delete from ramy.link_codes where user_id = $1 or expires_at < now()', [user.id]);
    await db.query(`insert into ramy.link_codes (code, user_id, expires_at) values ($1, $2, now() + interval '${LINK_TTL_MIN} minutes')`, [code, user.id]);
    res.json({ code, expiresInSec: LINK_TTL_MIN * 60 });
  });

  r.post('/link', async (req, res) => {
    if (limited(`link:${req.ip}`, 10, 10 * 60_000)) return res.status(429).json({ error: 'TOO_MANY' });
    const code = String(req.body?.code ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const [row] = await db.query<{ user_id: string }>('delete from ramy.link_codes where code = $1 and expires_at > now() returning user_id', [code]);
    if (!row) return res.status(400).json({ error: 'BAD_CODE' });
    const [user] = await db.query<User>('select * from ramy.users where id = $1', [row.user_id]);
    const token = await createSession(db, user.id, req.headers['user-agent']);
    res.json({ token, user: publicUser(user), isNew: false });
  });

  r.post('/logout', auth, async (req, res) => {
    await db.query('delete from ramy.sessions where token_hash = $1', [sha((req as AuthedRequest).token)]);
    res.json({ ok: true });
  });

  return r;
}
