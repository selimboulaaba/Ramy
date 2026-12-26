import type { Socket } from 'socket.io-client';
import {
  type Action, type GameSettings, type GameState, type GameView, RamyError, applyAction, autoStep, botStep, createGame,
  sanitizeSettings, startNextRound, viewFor,
} from '@ramy/engine';
import type { RoomPayload } from '../pages/Room';

/**
 * Solo games run entirely on the phone with the shared rules engine: no server, works offline.
 * The table UI talks to it through `socket`, a stand-in that answers the same events the game server does.
 */
const SAVE_KEY = 'ramy.solo';
const BOT_NAMES = ['Am Salah', 'Khalti Fatma', 'Si Lamine'];
const rng = Math.random;

interface Saved {
  state: GameState;
  me: { id: string; name: string; avatarVer: number };
}

export interface LocalSnapshot {
  room: RoomPayload;
  view: GameView;
}

export function savedSolo(): Saved | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    const saved = raw ? (JSON.parse(raw) as Saved) : null;
    return saved && saved.state.phase !== 'gameEnd' ? saved : null;
  } catch {
    return null;
  }
}

export class LocalGame {
  private state: GameState;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private listeners = new Set<() => void>();
  private snap: LocalSnapshot;

  constructor(private me: Saved['me'], from: { settings: Partial<GameSettings> } | { state: GameState }) {
    this.state = 'state' in from ? from.state : this.deal(from.settings);
    this.snap = this.build();
    this.schedule();
  }

  private deal(input: Partial<GameSettings>) {
    const settings = sanitizeSettings({ ...input, turnSeconds: 0, teams: false });
    const players = [
      { id: this.me.id, name: this.me.name },
      ...BOT_NAMES.slice(0, settings.maxPlayers - 1).map((name, i) => ({ id: `bot${i + 1}`, name, isBot: true })),
    ];
    return createGame(settings, players, rng);
  }

  subscribe(fn: () => void) {
    this.listeners.add(fn);
    // (re)start the bots' clock: a table that unmounted and came back must not find them frozen
    this.schedule();
    return () => void this.listeners.delete(fn);
  }

  get snapshot() {
    return this.snap;
  }

  /** Pauses the bots; the next subscriber resumes them. */
  destroy() {
    clearTimeout(this.timer);
  }

  private changed() {
    this.snap = this.build();
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify({ state: this.state, me: this.me } satisfies Saved));
    } catch {
      /* storage full or blocked: the game still runs */
    }
    this.schedule();
    this.listeners.forEach((l) => l());
  }

  private build(): LocalSnapshot {
    const g = this.state;
    const over = g.phase === 'gameEnd';
    return {
      view: viewFor(g, 0),
      room: {
        code: 'SOLO',
        hostId: this.me.id,
        settings: g.settings,
        status: over ? 'finished' : 'playing',
        seats: g.players.map((p, i) => ({
          userId: i === 0 ? this.me.id : null,
          name: p.name,
          isBot: !!p.isBot,
          avatarVer: i === 0 ? this.me.avatarVer : 0,
          online: true,
          awaySince: null,
          botPlaying: false,
        })),
        ready: [],
        deadline: null,
        chat: [],
        voice: [],
        isPublic: false,
        kind: 'normal',
      },
    };
  }

  private schedule() {
    clearTimeout(this.timer);
    const g = this.state;
    if ((g.phase !== 'draw' && g.phase !== 'play') || !g.players[g.turn].isBot) return;
    const delay = g.phase === 'draw' ? 800 + Math.random() * 600 : 600 + Math.random() * 450;
    this.timer = setTimeout(() => {
      const seat = this.state.turn;
      try {
        this.state = applyAction(this.state, seat, botStep(this.state, seat, rng), rng);
      } catch {
        // same safety net as the server: the simplest legal move, so the game never gets stuck
        this.state = applyAction(this.state, seat, autoStep(this.state, seat), rng);
      }
      this.changed();
    }, delay);
  }

  act(action: Action): string | null {
    try {
      this.state = applyAction(this.state, 0, action, rng);
    } catch (e) {
      if (e instanceof RamyError) return e.code + (e.detail ? `:${e.detail}` : '');
      return 'BAD_ACTION';
    }
    this.changed();
    return null;
  }

  nextRound() {
    if (this.state.phase !== 'roundEnd') return;
    this.state = startNextRound(this.state, rng);
    this.changed();
  }

  rematch() {
    this.state = this.deal(this.state.settings);
    this.changed();
  }

  /** Stand-in for the game server's socket, for the events the table emits. */
  readonly socket = {
    connected: true,
    emit: (event: string, ...args: unknown[]) => {
      const cb = args.find((a): a is (r: unknown) => void => typeof a === 'function');
      if (event === 'game:action') cb?.({ error: this.act(args[0] as Action) });
      else if (event === 'room:ready') this.nextRound();
      else if (event === 'room:rematch') this.rematch();
      else cb?.({ error: 'WRONG_PHASE' });
      return this.socket;
    },
    on: () => this.socket,
    off: () => this.socket,
    once: () => this.socket,
  } as unknown as Socket;
}
