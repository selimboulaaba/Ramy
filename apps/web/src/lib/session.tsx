import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { io, type Socket } from 'socket.io-client';
import { type Me, type Prefs, SERVER_URL, api, getToken, setToken } from './api';
import { DEFAULT_PREFS } from './themes';
import { type T, translator } from './i18n';
import { setSoundEnabled, setVolume } from './sound';
import { onMediaChange } from './compat';
import { healIfStale } from './appUpdate';

interface Session {
  user: Me | null;
  loading: boolean;
  waking: boolean;
  /** still no answer from the server long after a normal wake-up: something else is wrong */
  unreachable: boolean;
  online: boolean;
  activeRoom: string | null;
  socket: Socket | null;
  prefs: Prefs;
  t: T;
  login: (token: string, user: Me) => void;
  logout: () => Promise<void>;
  setUser: (u: Me) => void;
  updatePrefs: (p: Partial<Prefs>) => void;
  refresh: () => Promise<void>;
}

const Ctx = createContext<Session>(null!);
export const useSession = () => useContext(Ctx);

/** Replaces parts of the session for a subtree, e.g. a solo game's local socket and offline profile. */
export function SessionOverride({ value, children }: { value: Partial<Session>; children: ReactNode }) {
  const parent = useContext(Ctx);
  return <Ctx.Provider value={{ ...parent, ...value }}>{children}</Ctx.Provider>;
}

/** The last signed-in profile, kept on the phone so solo games offline still have your name and style. */
const ME_KEY = 'ramy.me';
export function cachedMe(): Me | null {
  try {
    return JSON.parse(localStorage.getItem(ME_KEY) ?? 'null');
  } catch {
    return null;
  }
}
const cacheMe = (u: Me | null) => {
  try {
    if (u) localStorage.setItem(ME_KEY, JSON.stringify(u));
    else localStorage.removeItem(ME_KEY);
  } catch {
    /* private mode */
  }
};

export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const [waking, setWaking] = useState(false);
  const [unreachable, setUnreachable] = useState(false);
  const [online, setOnline] = useState(true);
  const [activeRoom, setActiveRoom] = useState<string | null>(null);
  const [socket, setSocket] = useState<Socket | null>(null);
  const [guestPrefs, setGuestPrefs] = useState<Partial<Prefs>>({});
  const saveTimer = useRef<ReturnType<typeof setTimeout>>();

  const prefs = useMemo<Prefs>(() => ({ ...DEFAULT_PREFS, ...(user?.prefs ?? {}), ...guestPrefs }), [user, guestPrefs]);
  useEffect(() => {
    if (user) cacheMe(user);
  }, [user]);
  const t = useMemo(() => translator(prefs.lang), [prefs.lang]);
  useEffect(() => {
    setSoundEnabled(prefs.sound);
  }, [prefs.sound]);
  useEffect(() => {
    setVolume(prefs.volume);
  }, [prefs.volume]);

  // tell the server whether the app is in the foreground (no notification needed then)
  useEffect(() => {
    if (!socket) return;
    const send = () => socket.emit('presence', document.visibilityState === 'visible');
    send();
    socket.on('connect', send);
    document.addEventListener('visibilitychange', send);
    return () => {
      socket.off('connect', send);
      document.removeEventListener('visibilitychange', send);
    };
  }, [socket]);
  useEffect(() => {
    document.documentElement.lang = prefs.lang === 'en' ? 'en' : 'fr';
  }, [prefs.lang]);

  // Light / dark: follow the phone unless the player picked one
  useEffect(() => {
    const root = document.documentElement;
    if (prefs.mode === 'auto') root.removeAttribute('data-theme');
    else root.setAttribute('data-theme', prefs.mode);
    const apply = () => {
      const dark = prefs.mode === 'dark' || (prefs.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#0c1424' : '#0b4f8a');
    };
    apply();
    return onMediaChange(matchMedia('(prefers-color-scheme: dark)'), apply);
  }, [prefs.mode]);

  const refresh = useCallback(async () => {
    if (!getToken()) return;
    const r = await api<{ user: Me; activeRoom: string | null }>('/api/me');
    setUser(r.user);
    setActiveRoom(r.activeRoom);
  }, []);

  // Wake the (possibly sleeping) Render server as soon as the app opens
  useEffect(() => {
    let cancelled = false;
    const started = Date.now();
    const slow = setTimeout(() => setWaking(true), 1500);
    let tries = 0;
    let allFast = true;
    const ping = async (): Promise<void> => {
      // a request can hang while the server boots: give each try 10 s, then ask again
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 10_000);
      const sent = Date.now();
      try {
        // not /health: ad blockers (EasyPrivacy) block every "onrender.com/health", which looked like a server that never wakes
        // (every other try asks a second address, in case a blocklist ever catches the first)
        const r = await fetch(`${SERVER_URL}${tries % 2 ? '/api/tables' : '/api/awake'}`, { cache: 'no-store', signal: ctrl.signal });
        // any answer from our server means it's up, even a 404 from a version without this route
        if (r.status >= 500) throw new Error();
      } catch {
        if (cancelled) return;
        tries++;
        // a sleeping server keeps the request waiting; an instant refusal means something else blocks it
        if (Date.now() - sent > 3000) allFast = false;
        // an old cached build of the app (e.g. one that pointed somewhere else) never gets an answer: swap it for the live one
        if (tries === 2 && (await healIfStale())) return;
        // a cold start takes up to a minute; past that (or sooner when every try is refused at once) say so instead of
        // "waking up" forever
        const waited = Date.now() - started;
        if (waited > 75_000 || (allFast && tries >= 6 && waited > 20_000)) setUnreachable(true);
        await new Promise((res) => setTimeout(res, 2500));
        if (!cancelled) return ping();
      } finally {
        clearTimeout(timer);
      }
    };
    ping().then(async () => {
      if (cancelled) return;
      clearTimeout(slow);
      setWaking(false);
      setUnreachable(false);
      try {
        await refresh();
      } catch (e: any) {
        if (e?.status === 401) setToken(null);
      }
      setLoading(false);
    });
    return () => {
      cancelled = true;
      clearTimeout(slow);
    };
  }, [refresh]);

  // One socket per logged-in user
  useEffect(() => {
    if (!user) return;
    const s = io(SERVER_URL, { auth: { token: getToken() }, transports: ['websocket', 'polling'] });
    s.on('connect', () => setOnline(true));
    s.on('disconnect', () => setOnline(false));
    s.on('connect_error', () => setOnline(false));
    setSocket(s);
    return () => {
      s.disconnect();
      setSocket(null);
    };
    // reconnect when the identity or display name changes
  }, [user?.id, user?.name, user?.avatarVer]);

  const login = useCallback((token: string, u: Me) => {
    setToken(token);
    setGuestPrefs({});
    setUser(u);
  }, []);

  const logout = useCallback(async () => {
    await api('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setToken(null);
    cacheMe(null);
    setUser(null);
    setActiveRoom(null);
  }, []);

  const updatePrefs = useCallback(
    (p: Partial<Prefs>) => {
      if (!user) return setGuestPrefs((g) => ({ ...g, ...p }));
      const next = { ...user, prefs: { ...user.prefs, ...p } };
      setUser(next);
      clearTimeout(saveTimer.current);
      saveTimer.current = setTimeout(() => {
        api('/api/me', { method: 'PATCH', body: { prefs: next.prefs } }).catch(() => {});
      }, 500);
    },
    [user],
  );

  const value: Session = { user, loading, waking, unreachable, online, activeRoom, socket, prefs, t, login, logout, setUser, updatePrefs, refresh };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
