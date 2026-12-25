import { type Card, SUITS, handValue, isJoker, meldValue } from './cards';
import { analyzeMeld } from './melds';
import { type Action, type GameState, canTakeDiscard, discardableCards, findGoOut } from './game';
import type { BotLevel, GameSettings } from './settings';
import type { Rng } from './cards';

interface Candidate {
  type: 'set' | 'run';
  keys: string[];
  jokers: number;
  points: number;
}

const keyOf = (c: Card) => `${c.suit}${c.rank}`;

function candidates(hand: Card[], maxJokers: number): Candidate[] {
  const have = new Set(hand.filter((c) => !isJoker(c)).map(keyOf));
  const jokerCount = Math.min(hand.filter(isJoker).length, maxJokers);
  const out: Candidate[] = [];
  for (let rank = 1; rank <= 13; rank++) {
    const suits = SUITS.filter((s) => have.has(`${s}${rank}`));
    const value = rank === 1 ? 11 : Math.min(rank, 10);
    for (let mask = 1; mask < 1 << suits.length; mask++) {
      const picked = suits.filter((_, i) => mask & (1 << i));
      if (picked.length < 2) continue;
      for (let j = 0; j <= jokerCount; j++) {
        const size = picked.length + j;
        if (size < 3 || size > 4) continue;
        out.push({ type: 'set', keys: picked.map((s) => `${s}${rank}`), jokers: j, points: value * size });
      }
    }
  }
  for (const suit of SUITS) {
    for (let start = 1; start <= 12; start++) {
      for (let end = start + 2; end <= 14 && end - start < 13; end++) {
        const keys: string[] = [];
        let missing = 0;
        let points = 0;
        for (let p = start; p <= end; p++) {
          const key = `${suit}${p === 14 ? 1 : p}`;
          if (have.has(key)) keys.push(key);
          else missing++;
          points += meldValue(p);
        }
        if (missing > jokerCount || keys.length < 2) continue;
        out.push({ type: 'run', keys, jokers: missing, points });
      }
    }
  }
  return out.sort((a, b) => b.points - a.points);
}

export interface MeldPlan {
  melds: string[][];
  points: number;
  hasRun: boolean;
  hasCleanRun: boolean;
}

/**
 * Finds the highest-scoring set of disjoint melds in a hand, leaving at least `keep` cards.
 * `accept` filters complete plans (e.g. opening requirements).
 */
export function findBestMelds(hand: Card[], maxJokers: number, keep = 1, accept?: (p: MeldPlan) => boolean): MeldPlan | null {
  const cands = candidates(hand, maxJokers);
  const pool = new Map<string, Card[]>();
  for (const c of hand) if (!isJoker(c)) pool.set(keyOf(c), [...(pool.get(keyOf(c)) ?? []), c]);
  const jokers = hand.filter(isJoker);
  const counts = new Map([...pool].map(([k, v]) => [k, v.length]));
  const chosen: Candidate[] = [];
  let best: MeldPlan | null = null;
  let budget = 40000;

  const materialize = (): MeldPlan | null => {
    const taken = new Map<string, number>();
    let j = 0;
    const melds: string[][] = [];
    let points = 0;
    let hasRun = false;
    let hasCleanRun = false;
    for (const cand of chosen) {
      const cards = cand.keys.map((k) => {
        const i = taken.get(k) ?? 0;
        taken.set(k, i + 1);
        return pool.get(k)![i];
      });
      for (let x = 0; x < cand.jokers; x++) cards.push(jokers[j++]);
      const shape = analyzeMeld(cards, maxJokers, cand.type);
      if (!shape) return null;
      melds.push(cards.map((c) => c.id));
      points += shape.points;
      if (shape.type === 'run') {
        hasRun = true;
        if (!shape.jokers) hasCleanRun = true;
      }
    }
    return { melds, points, hasRun, hasCleanRun };
  };

  const dfs = (from: number, used: number, jokersLeft: number) => {
    if (--budget < 0) return;
    if (chosen.length) {
      const plan = materialize();
      if (plan && (!accept || accept(plan)) && (!best || plan.points > best.points)) best = plan;
    }
    for (let i = from; i < cands.length; i++) {
      const c = cands[i];
      if (c.jokers > jokersLeft) continue;
      const size = c.keys.length + c.jokers;
      if (hand.length - used - size < keep) continue;
      if (!c.keys.every((k) => (counts.get(k) ?? 0) > 0)) continue;
      for (const k of c.keys) counts.set(k, counts.get(k)! - 1);
      chosen.push(c);
      dfs(i + 1, used + size, jokersLeft - c.jokers);
      chosen.pop();
      for (const k of c.keys) counts.set(k, counts.get(k)! + 1);
    }
  };
  dfs(0, 0, jokers.length);
  return best;
}

export function findOpening(hand: Card[], s: GameSettings): MeldPlan | null {
  return findBestMelds(hand, s.maxJokersPerMeld, 1, (p) => {
    if (p.points < s.openingPoints) return false;
    if (s.openingRun === 'run') return p.hasRun;
    if (s.openingRun === 'clean_run') return p.hasCleanRun;
    return true;
  });
}

function findLayoff(state: GameState, seat: number, onlyCard?: string): Action | null {
  const hand = state.hands[seat];
  if (hand.length < 2) return null;
  const order = [...hand].sort((a, b) => Number(isJoker(a)) - Number(isJoker(b)));
  for (const card of order) {
    if (onlyCard && card.id !== onlyCard) continue;
    for (const meld of state.melds) {
      if (analyzeMeld([...meld.cards.map((m) => m.card), card], state.settings.maxJokersPerMeld, meld.type)) {
        return { type: 'layoff', meldId: meld.id, cardIds: [card.id] };
      }
    }
  }
  return null;
}

/** Picks the least useful card to throw away. Returns null if nothing may be discarded. */
export function chooseDiscard(hand: Card[], took: string | null, allowed?: Card[]): string | null {
  const options = (allowed ?? hand).filter((c) => c.id !== took);
  if (!options.length) return null;
  const naturals = options.filter((c) => !isJoker(c));
  if (!naturals.length) return options[0].id;
  const score = (c: Card) => {
    let links = 0;
    for (const o of hand) {
      if (o === c || isJoker(o)) continue;
      if (o.rank === c.rank && o.suit !== c.suit) links++;
      if (o.suit === c.suit) {
        const d = Math.min(Math.abs(o.rank - c.rank), Math.abs((o.rank === 1 ? 14 : o.rank) - (c.rank === 1 ? 14 : c.rank)));
        if (d === 1) links += 1.2;
        else if (d === 2) links += 0.6;
      }
    }
    return handValue(c) - links * 7;
  };
  return naturals.reduce((a, b) => (score(b) > score(a) ? b : a)).id;
}

function wantsDiscard(state: GameState, seat: number, level: BotLevel): boolean {
  const top = state.discard[state.discard.length - 1];
  if (!top) return false;
  if (isJoker(top)) return level === 'hard';
  const hand = [...state.hands[seat], top];
  if (!state.opened[seat]) {
    const plan = findOpening(hand, state.settings);
    return !!plan && plan.melds.flat().includes(top.id);
  }
  const plan = findBestMelds(hand, state.settings.maxJokersPerMeld, 1);
  if (plan?.melds.flat().includes(top.id)) return true;
  // only strong bots also grab a card just to add it to a meld on the table
  return level === 'hard' && !!findLayoff({ ...state, hands: state.hands.map((h, i) => (i === seat ? hand : h)) }, seat, top.id);
}

/**
 * How each level plays (probabilities are per decision):
 * - easy: never takes the discard, waits for a comfortable opening, often holds melds, never finishes without opening,
 *   and throws a random card half the time
 * - medium: takes the discard only to complete a combination, opens most of the time, finishes without opening only
 *   with a small hand, sometimes throws a careless card
 * - hard: plays every good move it finds
 */
const LEVELS: Record<BotLevel, { takeDiscard: number; open: number; openMargin: number; meld: number; layoff: number; goOut: number; goOutMaxHand: number; randomDiscard: number }> = {
  easy: { takeDiscard: 0, open: 0.55, openMargin: 15, meld: 0.45, layoff: 0.4, goOut: 0, goOutMaxHand: 0, randomDiscard: 0.5 },
  medium: { takeDiscard: 0.7, open: 0.85, openMargin: 0, meld: 0.85, layoff: 0.8, goOut: 0.6, goOutMaxHand: 6, randomDiscard: 0.2 },
  hard: { takeDiscard: 1, open: 1, openMargin: 0, meld: 1, layoff: 1, goOut: 1, goOutMaxHand: 99, randomDiscard: 0 },
};

/** Next move for a bot. Call repeatedly until the turn passes. */
export function botStep(state: GameState, seat: number, rng: Rng = Math.random): Action {
  const s = state.settings;
  const level = s.botLevel ?? 'medium';
  const L = LEVELS[level];
  const hand = state.hands[seat];
  if (state.phase === 'draw') {
    const take = canTakeDiscard(state, seat) && rng() < L.takeDiscard && wantsDiscard(state, seat, level);
    return { type: 'draw', from: take ? 'discard' : 'stock' };
  }
  if (!state.opened[seat]) {
    if (hand.length <= L.goOutMaxHand && rng() < L.goOut) {
      const out = findGoOut(state, seat);
      if (out) return out;
    }
    const plan = findOpening(hand, s);
    if (plan && plan.points >= s.openingPoints + L.openMargin && rng() < L.open) return { type: 'meld', melds: plan.melds };
  } else {
    if (rng() < L.meld) {
      const plan = findBestMelds(hand, s.maxJokersPerMeld, 1);
      if (plan) return { type: 'meld', melds: plan.melds };
    }
    if (rng() < L.layoff) {
      const layoff = findLayoff(state, seat);
      if (layoff) return layoff;
    }
  }
  return discardOrReturn(state, seat, rng() < L.randomDiscard ? rng : undefined);
}

function discardOrReturn(state: GameState, seat: number, careless?: Rng): Action {
  const hand = state.hands[seat];
  const tookInHand = !!state.took && hand.some((c) => c.id === state.took);
  if (tookInHand && state.settings.discardRule === 'must_use') return { type: 'returnDiscard' };
  const allowed = discardableCards(state, seat);
  if (careless) {
    // a careless throw: any allowed card except jokers
    const options = allowed.filter((c) => !isJoker(c) && c.id !== state.took);
    if (options.length) return { type: 'discard', cardId: options[Math.floor(careless() * options.length)].id };
  }
  const cardId = chooseDiscard(hand, state.took, allowed);
  return cardId ? { type: 'discard', cardId } : { type: 'returnDiscard' };
}

/** Minimal move used when a player's turn timer runs out: draw from the stock, then discard. */
export function autoStep(state: GameState, seat: number): Action {
  if (state.phase === 'draw') return { type: 'draw', from: 'stock' };
  return discardOrReturn(state, seat);
}
