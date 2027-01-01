/** Bot-vs-bot game driver shared by the simulation and strength tests. */
import {
  type Action, type BotLevel, type Card, type GameSettings, type GameState, type Rng, analyzeMeld, applyAction, autoStep,
  botStep, chooseDiscard, createDecks, createGame, discardableCards, handTotal, seededRng, startNextRound, teamOf,
  JOKER_GIFT_PENALTY, NEVER_OPENED_PENALTY,
} from '../src';

export const DECK = new Map(createDecks().map((c) => [c.id, c]));
const MAX_ACTIONS_PER_ROUND = 4000;
const MAX_ROUNDS = 40;

export type Policy = (state: GameState, seat: number, rng: Rng) => Action;

/** Each seat plays at its own level: botStep reads the level from the settings, so hand it a per-seat copy. */
export const atLevel = (level: BotLevel): Policy => (state, seat, rng) => botStep({ ...state, settings: { ...state.settings, botLevel: level } }, seat, rng);

export interface Sim {
  state: GameState;
  actions: number;
  fallbacks: { action: Action; error: string; seat: number }[];
  rounds: number;
}

function check(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(msg);
}

export function checkTable(state: GameState) {
  const ids = [
    ...state.stock, ...state.discard, ...state.hands.flat(), ...state.melds.flatMap((m) => m.cards.map((c) => c.card)),
  ];
  check(ids.length === 108, `card count ${ids.length}`);
  const unique = new Set(ids.map((c) => c.id));
  check(unique.size === 108, 'duplicated card');
  for (const c of ids) {
    const d = DECK.get(c.id);
    check(d && d.suit === c.suit && d.rank === c.rank && d.deck === c.deck, `altered card ${c.id}`);
  }
  for (const m of state.melds) {
    const shape = analyzeMeld(m.cards.map((c) => c.card), state.settings.maxJokersPerMeld, m.type);
    check(shape && shape.cards.length === m.cards.length, `invalid meld ${m.cards.map((c) => c.card.id).join(',')}`);
  }
  for (const h of state.hands) check(h.length >= 0 && h.length <= 15, `hand size ${h.length}`);
}

function checkScores(prev: GameState, action: Action, state: GameState) {
  const r = state.history[state.history.length - 1];
  const s = state.settings;
  check(state.history.length === prev.history.length + 1, 'round not recorded');
  const winner = state.hands.findIndex((h) => h.length === 0);
  check(r.winner === (winner >= 0 ? winner : null), `winner ${r.winner} vs ${winner}`);
  const rami = r.winner !== null && (action.type === 'goOut' || prev.openedThisTurn);
  check(r.rami === rami, 'rami flag');
  const mult = rami && s.doubleOnRami ? 2 : 1;
  check(r.mult === mult, 'mult');
  const gift = action.type === 'discard' || action.type === 'goOut' ? action.to : undefined;
  check(r.joker?.to === gift, 'joker gift');
  state.players.forEach((_, seat) => {
    let expected: number;
    if (r.winner === null || seat === r.winner) expected = 0;
    else if (s.teams && teamOf(s, seat) === teamOf(s, r.winner)) expected = 0;
    else if (!state.opened[seat]) expected = NEVER_OPENED_PENALTY * mult;
    else expected = handTotal(state.hands[seat]) * mult;
    if (seat === gift) expected += JOKER_GIFT_PENALTY;
    check(r.scores[seat] === expected, `seat ${seat} scored ${r.scores[seat]}, expected ${expected}`);
  });
  if (state.phase === 'gameEnd') {
    const totals = state.players.map((_, seat) => state.history.reduce((t, h) => t + h.scores[seat], 0));
    const ent = s.teams ? [totals[0] + totals[2], totals[1] + totals[3]] : totals;
    const over = s.endMode === 'points' ? ent.some((t) => t >= s.targetPoints) : state.history.length >= s.rounds;
    check(over, 'game ended early');
    const best = Math.min(...ent);
    const winners = state.players.map((_, seat) => seat).filter((seat) => ent[s.teams ? seat % 2 : seat] === best);
    check(JSON.stringify(state.winners) === JSON.stringify(winners), 'winners');
  }
}

/** What `seen` must contain, rebuilt from the actions alone (only publicly moved cards). */
function expectSeen(seen: { took: Card[][]; threw: Card[][] }, prev: GameState, seat: number, action: Action, state: GameState) {
  if (action.type === 'draw' && action.from === 'discard') seen.took[seat].push(prev.discard[prev.discard.length - 1]);
  if (action.type === 'returnDiscard') seen.took[seat] = seen.took[seat].filter((c) => c.id !== prev.took);
  if (action.type === 'discard') seen.threw[seat].push(DECK.get(action.cardId)!);
  if (action.type === 'goOut' && action.discardId) seen.threw[seat].push(DECK.get(action.discardId)!);
  check(JSON.stringify(state.seen) === JSON.stringify(seen), `seen mismatch after ${action.type}`);
}

export function simulate(settings: Partial<GameSettings>, policies: Policy[], seed: string, verify = true): Sim {
  const rng = seededRng(`${seed}:deal`);
  const botRng = seededRng(`${seed}:bots`);
  const players = policies.map((_, i) => ({ id: `b${i}`, name: `Bot ${i}`, isBot: true }));
  let state = createGame({ ...settings, maxPlayers: policies.length as 2 | 3 | 4 }, players, rng);
  const sim: Sim = { state, actions: 0, fallbacks: [], rounds: 1 };
  const fresh = () => ({ took: players.map((): Card[] => []), threw: players.map((): Card[] => []) });
  let seen = fresh();
  let roundActions = 0;
  if (verify) checkTable(state);
  while (state.phase !== 'gameEnd') {
    if (state.phase === 'roundEnd') {
      check(sim.rounds < MAX_ROUNDS, 'too many rounds');
      state = startNextRound(state, rng);
      sim.rounds++;
      roundActions = 0;
      seen = fresh();
      if (verify) {
        checkTable(state);
        check(JSON.stringify(state.seen) === JSON.stringify(seen), 'seen not reset');
      }
      continue;
    }
    check(++roundActions < MAX_ACTIONS_PER_ROUND, `round stuck (seed ${seed})`);
    const seat = state.turn;
    const prev = state;
    let action = policies[seat](state, seat, botRng);
    try {
      state = applyAction(prev, seat, action, rng);
    } catch (e) {
      sim.fallbacks.push({ action, error: (e as Error).message, seat });
      action = autoStep(prev, seat);
      state = applyAction(prev, seat, action, rng);
    }
    sim.actions++;
    if (!verify) continue;
    checkTable(state);
    prev.hands.forEach((h, i) => {
      if (i !== seat) check(JSON.stringify(h) === JSON.stringify(state.hands[i]), `seat ${i} hand changed on seat ${seat}'s move`);
    });
    if (state.phase === 'roundEnd' || state.phase === 'gameEnd') checkScores(prev, action, state);
    else expectSeen(seen, prev, seat, action, state);
  }
  sim.state = state;
  return sim;
}

/** The discard logic the hard bot used before it read the table: its own hand only. */
export const blindHard: Policy = (state, seat, rng) => {
  const action = atLevel('hard')(state, seat, rng);
  if (action.type !== 'discard') return action;
  const cardId = chooseDiscard(state.hands[seat], state.took, discardableCards(state, seat));
  return cardId ? { type: 'discard', cardId } : action;
};

/** Seat 0's share of round wins and the mean penalty per round of each seat, both seatings to cancel the deal. */
export function duel(a: Policy, b: Policy, games: number, settings: Partial<GameSettings> = {}) {
  let winsA = 0;
  let winsB = 0;
  let ptsA = 0;
  let ptsB = 0;
  let rounds = 0;
  for (let i = 0; i < games; i++) {
    const flip = i % 2 === 1;
    const sim = simulate({ endMode: 'rounds', rounds: 3, ...settings }, flip ? [b, a] : [a, b], `duel-${Math.floor(i / 2)}`, false);
    const [sa, sb] = flip ? [1, 0] : [0, 1];
    for (const r of sim.state.history) {
      rounds++;
      if (r.winner === sa) winsA++;
      if (r.winner === sb) winsB++;
      ptsA += r.scores[sa];
      ptsB += r.scores[sb];
    }
  }
  return { winsA, winsB, rateA: winsA / Math.max(1, winsA + winsB), ptsA: ptsA / rounds, ptsB: ptsB / rounds };
}

