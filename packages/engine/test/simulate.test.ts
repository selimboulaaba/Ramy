import { describe, expect, it } from 'vitest';
import { type BotLevel, type GameSettings, type GameState, applyAction, botStep, createGame, seededRng } from '../src';
import { atLevel, checkTable, simulate } from './sim';

const LEVELS: BotLevel[] = ['easy', 'medium', 'hard'];

/** A spread of rule sets; strides are coprime with the option counts so every value shows up with many others. */
function configs(count: number) {
  const pick = <T>(vals: readonly T[], i: number, stride: number) => vals[(i * stride + stride) % vals.length];
  return Array.from({ length: count }, (_, i) => {
    const players = pick([2, 3, 4] as const, i, 1);
    const teams = players === 4 && i % 2 === 0;
    const endMode = pick(['points', 'rounds'] as const, i, 3);
    const settings: Partial<GameSettings> = {
      teams,
      openingPoints: pick([51, 71] as const, i, 5),
      openingRun: pick(['none', 'run', 'clean_run'] as const, i, 7),
      discardRule: pick(['free', 'opened_only', 'must_use'] as const, i, 11),
      maxJokersPerMeld: pick([1, 2] as const, i, 13),
      noPlayableDiscard: pick([true, false], i, 17),
      noDeuxieme: pick([true, false], i, 23),
      doubleOnRami: pick([true, false], i, 19),
      endMode,
      targetPoints: 201,
      rounds: 2,
    };
    // mixed tables every few games, otherwise everybody at one level
    const levels = Array.from({ length: players }, (_, s) => (i % 4 === 3 ? LEVELS[(i + s) % 3] : LEVELS[Math.floor(i / 3) % 3]));
    return { settings, levels, seed: `sim-${i}` };
  });
}

describe('bot vs bot simulation', () => {
  const games = configs(90);
  let totalActions = 0;
  const fallbacks: string[] = [];

  it('plays complete games across rule sets without breaking invariants', () => {
    for (const g of games) {
      const sim = simulate(g.settings, g.levels.map(atLevel), g.seed);
      expect(sim.state.phase).toBe('gameEnd');
      totalActions += sim.actions;
      for (const f of sim.fallbacks) fallbacks.push(`${g.seed} seat ${f.seat} ${f.action.type}: ${f.error}`);
    }
    expect(fallbacks).toEqual([]);
    expect(totalActions).toBeGreaterThan(games.length * 50);
  });

  it('covers every option value', () => {
    const seen = (k: keyof GameSettings) => new Set(games.map((g) => String(g.settings[k])));
    expect(seen('openingRun').size).toBe(3);
    expect(seen('discardRule').size).toBe(3);
    expect(seen('maxJokersPerMeld').size).toBe(2);
    expect(seen('openingPoints').size).toBe(2);
    expect(seen('noPlayableDiscard').size).toBe(2);
    expect(seen('noDeuxieme').size).toBe(2);
    expect(seen('doubleOnRami').size).toBe(2);
    expect(seen('endMode').size).toBe(2);
    expect(seen('teams').size).toBe(2);
    expect(new Set(games.map((g) => g.levels.length)).size).toBe(3);
  });

  it('is deterministic for a given seed', () => {
    for (const g of games.slice(0, 8)) {
      const a = simulate(g.settings, g.levels.map(atLevel), g.seed, false);
      const b = simulate(g.settings, g.levels.map(atLevel), g.seed, false);
      expect(b.state).toEqual(a.state);
    }
  });

  it('plays on from a saved state that predates the seen field', () => {
    const rng = seededRng('legacy');
    const players = [0, 1, 2].map((i) => ({ id: `b${i}`, name: `B${i}`, isBot: true }));
    let state = createGame({ maxPlayers: 3, botLevel: 'hard', discardRule: 'free' }, players, rng);
    for (let i = 0; i < 30 && state.phase !== 'roundEnd' && state.phase !== 'gameEnd'; i++) state = applyAction(state, state.turn, botStep(state, state.turn, rng), rng);
    const legacy = JSON.parse(JSON.stringify(state)) as GameState;
    delete legacy.seen;
    let next = legacy;
    for (let i = 0; i < 60 && next.phase !== 'roundEnd' && next.phase !== 'gameEnd'; i++) {
      next = applyAction(next, next.turn, botStep(next, next.turn, rng), rng);
    }
    checkTable(next);
    expect(next.seen === undefined || next.seen.took.length === 3).toBe(true);
  });
});

