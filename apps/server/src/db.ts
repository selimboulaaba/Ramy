import pg from 'pg';

export interface Db {
  query<T = any>(sql: string, params?: unknown[]): Promise<T[]>;
}

const SCHEMA = `
create table if not exists users (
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
create table if not exists login_codes (
  email text primary key,
  code_hash text not null,
  expires_at timestamptz not null,
  attempts int not null default 0
);
create table if not exists link_codes (
  code text primary key,
  user_id text not null references users(id) on delete cascade,
  expires_at timestamptz not null
);
create table if not exists sessions (
  token_hash text primary key,
  user_id text not null references users(id) on delete cascade,
  device text,
  created_at timestamptz not null default now(),
  last_seen timestamptz not null default now()
);
create table if not exists avatars (
  user_id text primary key references users(id) on delete cascade,
  mime text not null,
  data bytea not null,
  updated_at timestamptz not null default now()
);
create table if not exists rooms (
  code text primary key,
  data jsonb not null,
  updated_at timestamptz not null default now()
);
create table if not exists games (
  id bigserial primary key,
  room_code text,
  settings jsonb not null,
  players jsonb not null,
  winners jsonb not null,
  rounds int not null,
  finished_at timestamptz not null default now()
);
create table if not exists game_players (
  game_id bigint not null references games(id) on delete cascade,
  user_id text not null references users(id) on delete cascade,
  seat int not null,
  total int not null,
  won boolean not null,
  primary key (game_id, user_id)
);
create index if not exists game_players_user on game_players(user_id);
create table if not exists kv (
  key text primary key,
  value jsonb not null
);
create table if not exists push_subs (
  endpoint text primary key,
  user_id text not null references users(id) on delete cascade,
  data jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on push_subs(user_id);
create table if not exists achievements (
  user_id text not null references users(id) on delete cascade,
  code text not null,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);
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
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.query(stmt);
  return db;
}
