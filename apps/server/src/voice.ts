import { Router, type RequestHandler } from 'express';

/**
 * ICE servers for the in-game voice chat.
 *
 * STUN alone fails behind symmetric NAT / CGNAT (very common on 4G), so phones also need a TURN relay.
 * Sources, first configured wins:
 *   1. Cloudflare Realtime TURN  CLOUDFLARE_TURN_KEY_ID + CLOUDFLARE_TURN_API_TOKEN  (free 1,000 GB / month)
 *   2. Metered                   METERED_DOMAIN + METERED_API_KEY
 *   3. Static TURN server        TURN_URLS (comma separated) + TURN_USERNAME + TURN_CREDENTIAL
 * STUN is always included. Generated credentials are cached and refreshed when less than an hour is left.
 */

type IceServer = { urls: string | string[]; username?: string; credential?: string };

const STUN: IceServer = { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] };
const CF_TTL = 24 * 3600; // seconds
const REFRESH_MARGIN = 3600_000; // refresh when less than 1h of validity is left
const FAIL_BACKOFF = 60_000; // after a provider error, don't hammer it

let cache: { servers: IceServer[]; expires: number; provider: string } | null = null;
let inflight: Promise<IceServer[]> | null = null;
let failedAt = 0;
let cfCookie: string | undefined;

const env = (k: string) => process.env[k]?.trim() || '';

const hasStun = (list: IceServer[]) => list.some((s) => [s.urls].flat().some((u) => u.startsWith('stun:')));
const withStun = (list: IceServer[]) => (hasStun(list) ? list : [...list, STUN]);

/** Port 53 TURN URLs time out in browsers on many networks; drop them. */
const clean = (list: IceServer[]): IceServer[] =>
  list
    .map((s) => ({ ...s, urls: [s.urls].flat().filter((u) => typeof u === 'string' && !/:53(\?|$)/.test(u)) }))
    .filter((s) => s.urls.length > 0);

async function fetchJson(url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(6000) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text().catch(() => '')}`.slice(0, 200));
  return { res, data: (await res.json()) as unknown };
}

async function cloudflare(): Promise<{ servers: IceServer[]; ttl: number }> {
  const keyId = env('CLOUDFLARE_TURN_KEY_ID');
  const headers: Record<string, string> = { authorization: `Bearer ${env('CLOUDFLARE_TURN_API_TOKEN')}`, 'content-type': 'application/json' };
  if (cfCookie) headers.cookie = cfCookie;
  const body = JSON.stringify({ ttl: CF_TTL, customIdentifier: 'ramy-voice' });
  const base = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(keyId)}/credentials`;
  let out: { res: Response; data: unknown };
  try {
    // current endpoint: returns { iceServers: [ {urls: [stun…]}, {urls: [turn…], username, credential} ] }
    out = await fetchJson(`${base}/generate-ice-servers`, { method: 'POST', headers, body });
  } catch {
    // older endpoint: returns { iceServers: { urls, username, credential } }
    out = await fetchJson(`${base}/generate`, { method: 'POST', headers, body });
  }
  const setCookie = out.res.headers.get('set-cookie');
  if (setCookie) cfCookie = setCookie.split(';')[0];
  const ice = (out.data as { iceServers?: IceServer | IceServer[] }).iceServers;
  const servers = clean([ice ?? []].flat() as IceServer[]);
  if (!servers.length) throw new Error('no iceServers in Cloudflare response');
  return { servers, ttl: CF_TTL };
}

async function metered(): Promise<{ servers: IceServer[]; ttl: number }> {
  const domain = env('METERED_DOMAIN').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const { data } = await fetchJson(`https://${domain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(env('METERED_API_KEY'))}`);
  const servers = clean((Array.isArray(data) ? data : (data as { iceServers?: IceServer[] }).iceServers ?? []) as IceServer[]);
  if (!servers.length) throw new Error('no iceServers in Metered response');
  return { servers, ttl: 6 * 3600 };
}

function staticTurn(): IceServer[] {
  const urls = env('TURN_URLS').split(',').map((s) => s.trim()).filter(Boolean);
  if (!urls.length) return [];
  return [{ urls, username: env('TURN_USERNAME') || undefined, credential: env('TURN_CREDENTIAL') || undefined }];
}

export function turnProvider(): 'cloudflare' | 'metered' | 'static' | 'none' {
  if (env('CLOUDFLARE_TURN_KEY_ID') && env('CLOUDFLARE_TURN_API_TOKEN')) return 'cloudflare';
  if (env('METERED_DOMAIN') && env('METERED_API_KEY')) return 'metered';
  if (env('TURN_URLS')) return 'static';
  return 'none';
}

export async function iceServers(): Promise<IceServer[]> {
  const provider = turnProvider();
  if (provider === 'none') return [STUN];
  if (provider === 'static') return withStun(staticTurn());
  if (cache && cache.provider === provider && cache.expires - Date.now() > REFRESH_MARGIN) return cache.servers;
  const fallback = () => {
    // still-valid cached credentials beat no TURN at all
    if (cache && cache.provider === provider && cache.expires > Date.now() + 60_000) return cache.servers;
    return withStun(staticTurn());
  };
  if (Date.now() - failedAt < FAIL_BACKOFF) return fallback();
  inflight ??= (async () => {
    try {
      const { servers, ttl } = provider === 'cloudflare' ? await cloudflare() : await metered();
      const list = withStun(servers);
      cache = { servers: list, expires: Date.now() + ttl * 1000, provider };
      return list;
    } catch (e) {
      failedAt = Date.now();
      console.error(`[voice] ${provider} TURN credentials failed:`, (e as Error).message);
      return fallback();
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** GET /api/voice/ice → { iceServers } (signed-in users only, so the TURN relay can't be used by anyone). */
export function voiceRoutes(auth: RequestHandler) {
  const r = Router();
  r.get('/ice', auth, async (_req, res) => {
    res.setHeader('cache-control', 'private, no-store');
    res.json({ iceServers: await iceServers(), provider: turnProvider() });
  });
  return r;
}
