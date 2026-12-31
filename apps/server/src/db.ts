import pg from 'pg';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}

/** Every table lives in its own schema, not in `public`, so the database can be shared with other apps. */
const TABLES = ['users', 'login_codes', 'link_codes', 'sessions', 'avatars', 'rooms', 'games', 'game_players', 'kv', 'push_subs', 'achievements', 'friends', 'daily_results'];

const SCHEMA = `
create schema if not exists ramy;
create table if not exists ramy.users (
  id text primary key,
  email text unique not null,
  name text not null,
  prefs jsonb not null default '{}',
  avatar_ver int not null default 0,
  games_played int not null default 0,
  games_won int not null default 0,
  rounds_won int not null default 0,
  ramis int not null default 0,
  created_at timestamptz not null default now()
);
create table if not exists ramy.login_codes (
  email text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);
create table if not exists ramy.link_codes (
  code text primary key,
  user_id text not null references ramy.users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists ramy.sessions (
  token_hash text primary key,
  user_id text not null references ramy.users(id) on delete cascade,
  device text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create table if not exists ramy.avatars (
  user_id text primary key references ramy.users(id) on delete cascade,
  mime text not null,
  data bytea not null,
  updated_at timestamptz not null default now()
);
create table if not exists ramy.rooms (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists ramy.games (
  id bigserial primary key,
  room_code text,
  settings jsonb not null,
  players jsonb not null,
  winners jsonb not null,
  rounds int not null,
  finished_at timestamptz not null default now()
);
create table if not exists ramy.game_players (
  game_id bigint not null references ramy.games(id) on delete cascade,
  user_id text not null references ramy.users(id) on delete cascade,
  seat int not null,
  total int not null,
  won boolean not null,
  primary key (game_id, user_id)
);
create index if not exists game_players_user on ramy.game_players(user_id);
create table if not exists ramy.kv (
  key text primary key,
  value jsonb not null
);
create table if not exists ramy.push_subs (
  endpoint text primary key,
  user_id text not null references ramy.users(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on ramy.push_subs(user_id);
create table if not exists ramy.achievements (
  user_id text not null references ramy.users(id) on delete cascade,
  code text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);
-- friends: a shareable friend code per user, and friendships / pending requests (user_id asked friend_id)
alter table ramy.users add column if not exists friend_code text;
create unique index if not exists users_friend_code on ramy.users(friend_code);
create table if not exists ramy.friends (
  user_id text not null references ramy.users(id) on delete cascade,
  friend_id text not null references ramy.users(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  primary key (user_id, friend_id)
);
create index if not exists friends_friend on ramy.friends(friend_id);
-- skill rating (Elo), only moved by games against other people
alter table ramy.users add column if not exists rating int not null default 1000;
alter table ramy.users add column if not exists rated_games int not null default 0;
-- daily deal: everyone plays the same seeded hand against the same bots, one try per day
create table if not exists ramy.daily_results (
  day text not null,
  user_id text not null references ramy.users(id) on delete cascade,
  penalty int not null,
  turns int not null,
  won boolean not null,
  rami boolean not null,
  finished_at timestamptz not null default now(),
  primary key (day, user_id)
);
create index if not exists daily_results_rank on ramy.daily_results(day, penalty, turns);
`;

export async function connectDb(): Promise<Db> {
  const url = process.env.DATABASE_URL;
  let db: Db;
  if (url) {
    const pool = new pg.Pool({ connectionString: url, max: 5, ssl: url.includes('localhost') ? undefined : { rejectUnauthorized: false } });
    db = { query: async (sql, params) => (await pool.query(sql, params as any[])).rows };
    console.log('[db] connected to Postgres');
  } else {
    // Local development: embedded Postgres stored in .pglite/
    const { PGlite } = await import('@electric-sql/pglite');
    const lite = new PGlite('./.pglite');
    db = { query: async (sql, params) => (await lite.query(sql, params as any[])).rows as any[] };
    console.log('[db] using embedded PGlite (.pglite/) — set DATABASE_URL for Neon');
  }
  await moveOutOfPublic(db);
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt);
  return db;
}

/**
 * Databases created before the `ramy` schema have their tables in `public`: move them over once, with their data,
 * indexes, constraints and id sequences (ALTER TABLE … SET SCHEMA keeps everything). Runs in one transaction, so a
 * failure leaves the database as it was.
 */
async function moveOutOfPublic(db: Db) {
  const found = await db.query<{ name: string }>(
    `select table_name as name from information_schema.tables where table_schema = 'public' and table_name = any($1)`,
    [TABLES],
  );
  if (!found.length) return;
  const already = await db.query<{ name: string }>(
    `select table_name as name from information_schema.tables where table_schema = 'ramy' and table_name = any($1)`,
    [TABLES],
  );
  const move = found.map((r) => r.name).filter((n) => !already.some((a) => a.name === n));
  if (!move.length) return;
  await db.query(
    `do $$ begin
      create schema if not exists ramy;
      ${move.map((n) => `alter table public.${n} set schema ramy;`).join('\n      ')}
    end $$`,
  );
  console.log(`[db] moved ${move.length} table(s) from public to the ramy schema: ${move.join(', ')}`);
}
