export const SERVER_URL: string =
  (import.meta.env.VITE_SERVER_URL as string | undefined)?.replace(/\/$/, '') ||
  `${location.protocol}//${location.hostname}:3001`;

const TOKEN_KEY = 'ramy.token';

export const getToken = () => {
  try {
    return localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
};
export const setToken = (t: string | null) => {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode */
  }
};

export class ApiError extends Error {
  constructor(public code: string, public status: number) {
    super(code);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = getToken();
  let res: Response;
  try {
    res = await fetch(`${SERVER_URL}${path}`, {
      method: opts.method ?? (opts.body ? 'POST' : 'GET'),
      headers: {
        ...(opts.body ? { 'content-type': 'application/json' } : {}),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', 0);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(data.error ?? 'ERROR', res.status);
  return data as T;
}

export const avatarUrl = (userId: string, ver: number) => (ver > 0 ? `${SERVER_URL}/api/avatar/${userId}?v=${ver}` : null);

export interface Me {
  id: string;
  email: string;
  name: string;
  prefs: Partial<Prefs>;
  avatarVer: number;
  stats: { played: number; won: number; roundsWon: number; ramis: number; rating?: number; ratedGames?: number };
}

export interface Prefs {
  lang: 'en' | 'fr' | 'tn';
  mode: 'auto' | 'light' | 'dark';
  table: string;
  back0: string;
  back1: string;
  color0: string;
  color1: string;
  face: 'classic' | 'big';
  courtArt: boolean;
  botLevel: 'easy' | 'medium' | 'hard';
  fourColor: boolean;
  sound: boolean;
  volume: number;
  ambience: boolean;
  vibrate: boolean;
}
