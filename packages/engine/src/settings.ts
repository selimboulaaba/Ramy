export type OpeningRun = 'none' | 'run' | 'clean_run';
export type DiscardRule = 'free' | 'opened_only' | 'must_use';
export type EndMode = 'points' | 'rounds';
export type BotLevel = 'easy' | 'medium' | 'hard';

export interface GameSettings {
  maxPlayers: 2 | 3 | 4;
  /** 2 vs 2, only with 4 players. Partners sit opposite (seats 0+2 vs 1+3). */
  teams: boolean;
  /** Minimum points for the first meld ("nzoul"). */
  openingPoints: 51 | 71;
  /** Must the opening contain a run, and may that run use a joker? */
  openingRun: OpeningRun;
  /**
   * free: anyone may take the top discard
   * opened_only: only players who already opened may take it
   * must_use: you may take it, but must play it in a meld this same turn
   */
  discardRule: DiscardRule;
  maxJokersPerMeld: 1 | 2;
  endMode: EndMode;
  /** Points limit, always ends in 1 (101, 501, 1001, 7001…). */
  targetPoints: number;
  rounds: number;
  /** Seconds per turn, 0 = no timer. */
  turnSeconds: 0 | 30 | 60 | 90;
  /** Going out in a single turn (rami) doubles everyone else's penalty. */
  doubleOnRami: boolean;
  /** A card that could still be placed on a meld on the table may not be thrown away. */
  noPlayableDiscard: boolean;
  /**
   * "Deuxième": a card thrown while its exact twin (same rank and suit, from the other deck) is still in the thrower's
   * hand can't be taken by the next player.
   */
  noDeuxieme: boolean;
  /** How well the bots in this room play. */
  botLevel: BotLevel;
}

export const DEFAULT_SETTINGS: GameSettings = {
  maxPlayers: 4,
  teams: false,
  openingPoints: 71,
  openingRun: 'run',
  discardRule: 'must_use',
  maxJokersPerMeld: 1,
  endMode: 'points',
  targetPoints: 501,
  rounds: 5,
  turnSeconds: 60,
  doubleOnRami: true,
  noPlayableDiscard: true,
  noDeuxieme: false,
  botLevel: 'medium',
};

const pick = <T>(v: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(v as T) ? (v as T) : fallback);

/** Coerces untrusted input into valid settings. */
export function sanitizeSettings(input: Partial<GameSettings> | undefined): GameSettings {
  const s = { ...DEFAULT_SETTINGS, ...(input ?? {}) };
  const maxPlayers = pick(s.maxPlayers, [2, 3, 4] as const, 4);
  let target = Math.round(Number(s.targetPoints));
  if (!Number.isFinite(target) || target < 101) target = 501;
  if (target > 10001) target = 10001;
  if (target % 10 !== 1) target = Math.floor(target / 10) * 10 + 1;
  let rounds = Math.round(Number(s.rounds));
  if (!Number.isFinite(rounds) || rounds < 1) rounds = 1;
  if (rounds > 20) rounds = 20;
  return {
    maxPlayers,
    teams: maxPlayers === 4 && s.teams === true,
    openingPoints: pick(s.openingPoints, [51, 71] as const, 71),
    openingRun: pick(s.openingRun, ['none', 'run', 'clean_run'] as const, 'run'),
    discardRule: pick(s.discardRule, ['free', 'opened_only', 'must_use'] as const, 'must_use'),
    maxJokersPerMeld: pick(s.maxJokersPerMeld, [1, 2] as const, 1),
    endMode: pick(s.endMode, ['points', 'rounds'] as const, 'points'),
    targetPoints: target,
    rounds,
    turnSeconds: pick(s.turnSeconds, [0, 30, 60, 90] as const, 60),
    doubleOnRami: s.doubleOnRami !== false,
    noPlayableDiscard: s.noPlayableDiscard !== false,
    noDeuxieme: s.noDeuxieme === true,
    botLevel: pick(s.botLevel, ['easy', 'medium', 'hard'] as const, 'medium'),
  };
}
