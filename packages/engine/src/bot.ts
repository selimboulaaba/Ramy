import { type Card, type Suit, SUITS, handValue, isJoker, meldValue } from './cards';
import { analyzeMeld } from './melds';
import { type Action, type GameState, canTakeDiscard, discardableCards, findGoOut, jokerTargets, openingNeed, seatTotals, seenOf } from './game';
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

/** Best valid opening in a hand; `need` is the minimum to reach (see openingNeed). */
export function findOpening(hand: Card[], s: GameSettings, need: number = s.openingPoints): MeldPlan | null {
  return findBestMelds(hand, s.maxJokersPerMeld, 1, (p) => {
    if (p.points < need) return false;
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

/** What a bot can tell from the table (public information only), to refine its discard. */
export interface TableRead {
  /** Copies of a card that may still turn up (2 decks): not on the table or in the discard pile. */
  live: (suit: Suit, rank: number) => number;
  /** How much throwing this card would help the next player (always an opponent: partners sit opposite). */
  risk: (c: Card) => number;
}

/** Same suit, how far apart (ace low or high), and the positions that would turn the pair into a run. */
function gap(a: Card, b: Card): { d: number; needs: number[] } {
  const hi = (c: Card) => (c.rank === 1 ? 14 : c.rank);
  let [p, q] = [a.rank, b.rank];
  if (Math.abs(hi(a) - hi(b)) < Math.abs(p - q)) [p, q] = [hi(a), hi(b)];
  if (p > q) [p, q] = [q, p];
  const d = q - p;
  const needs = d === 1 ? [p - 1, q + 1] : d === 2 ? [p + 1] : [];
  return { d, needs: needs.filter((x) => x >= 1 && x <= 14) };
}

/**
 * Picks the least useful card to throw away. Returns null if nothing may be discarded.
 * With a table read, pairs whose missing cards are all gone count for little, and cards the next player
 * collects are kept back.
 */
export function chooseDiscard(hand: Card[], took: string | null, allowed?: Card[], read?: TableRead): string | null {
  const options = (allowed ?? hand).filter((c) => c.id !== took);
  if (!options.length) return null;
  const naturals = options.filter((c) => !isJoker(c));
  if (!naturals.length) return options[0].id;
  // a joker can still finish a pair whose natural cards are gone
  const floor = hand.some(isJoker) ? 0.5 : 0.15;
  const held = new Set(hand.filter((c) => !isJoker(c)).map(keyOf));
  const odds = (outs: [Suit, number][]) => {
    // holding a missing card means the combination is already made, not dead
    if (!read || outs.some(([suit, pos]) => held.has(`${suit}${pos === 14 ? 1 : pos}`))) return 1;
    const n = outs.reduce((t, [suit, pos]) => t + read.live(suit, pos), 0);
    return n >= 2 ? 1 : n === 1 ? Math.max(0.6, floor) : floor;
  };
  const score = (c: Card) => {
    let links = 0;
    for (const o of hand) {
      if (o === c || isJoker(o)) continue;
      if (o.rank === c.rank && o.suit !== c.suit) {
        links += odds(SUITS.filter((x) => x !== c.suit && x !== o.suit).map((x) => [x, c.rank]));
      }
      if (o.suit === c.suit) {
        const { d, needs } = gap(c, o);
        const w = d === 1 ? 1.2 : d === 2 ? 0.6 : 0;
        if (w) links += w * odds(needs.map((pos) => [c.suit!, pos]));
      }
    }
    return handValue(c) - links * 7 - (read?.risk(c) ?? 0);
  };
  return naturals.reduce((a, b) => (score(b) > score(a) ? b : a)).id;
}

/**
 * Reads the table for `seat`. Only the next player can pick up what this seat throws, so the risk side
 * watches them: what they took from the pile (and still hold), what they threw, and what they let pass.
 */
export function readTable(state: GameState, seat: number, weight: number): TableRead {
  const s = state.settings;
  const n = state.players.length;
  const next = (seat + 1) % n;
  const seen = seenOf(state);
  const shown = new Map<string, number>();
  const onTable = new Set<string>();
  const show = (c: Card) => { if (!isJoker(c)) shown.set(keyOf(c), (shown.get(keyOf(c)) ?? 0) + 1); };
  for (const m of state.melds) for (const mc of m.cards) { show(mc.card); onTable.add(mc.card.id); }
  state.discard.forEach(show);
  const live = (suit: Suit, rank: number) => Math.max(0, 2 - (shown.get(`${suit}${rank === 14 ? 1 : rank}`) ?? 0));

  const canTake = s.discardRule !== 'opened_only' || state.opened[next];
  if (!canTake) return { live, risk: () => 0 };
  // cards laid on the table no longer tell what they keep in hand
  const took = seen.took[next] ?? [];
  const wanted = took.filter((c) => !onTable.has(c.id) && !isJoker(c));
  const threw = seen.threw[next] ?? [];
  const tookIds = new Set(took.map((c) => c.id));
  const passed = (seen.threw[seat] ?? []).filter((c) => !tookIds.has(c.id));
  const urgency = state.hands[next].length <= 5 ? 1.5 : 1;

  const interest = (c: Card) => {
    let r = 0;
    for (const t of wanted) {
      if (t.rank === c.rank && t.suit !== c.suit) r += 1;
      else if (t.suit === c.suit) {
        const { d } = gap(t, c);
        if (d === 1) r += 1;
        else if (d === 2) r += 0.5;
      }
    }
    return r;
  };
  // only the very same card is known to be unwanted: a thrown 7 says little about the 6 next to it
  const safety = (c: Card) => {
    let r = 0;
    for (const t of [...threw, ...passed]) if (t.suit === c.suit && t.rank === c.rank) r += 0.5;
    return Math.min(r, 1);
  };
  return {
    live,
    risk: (c) => (interest(c) - safety(c)) * urgency * weight,
  };
}

function wantsDiscard(state: GameState, seat: number, level: BotLevel): boolean {
  const top = state.discard[state.discard.length - 1];
  if (!top) return false;
  if (isJoker(top)) return level === 'hard';
  const hand = [...state.hands[seat], top];
  if (!state.opened[seat]) {
    const plan = findOpening(hand, state.settings, openingNeed(state));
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
const LEVELS: Record<BotLevel, { takeDiscard: number; open: number; openMargin: number; meld: number; layoff: number; goOut: number; goOutMaxHand: number; randomDiscard: number; read: number }> = {
  easy: { takeDiscard: 0, open: 0.55, openMargin: 15, meld: 0.45, layoff: 0.4, goOut: 0, goOutMaxHand: 0, randomDiscard: 0.5, read: 0 },
  medium: { takeDiscard: 0.7, open: 0.85, openMargin: 0, meld: 0.85, layoff: 0.8, goOut: 0.6, goOutMaxHand: 6, randomDiscard: 0.2, read: 1.5 },
  hard: { takeDiscard: 1, open: 1, openMargin: 0, meld: 1, layoff: 1, goOut: 1, goOutMaxHand: 99, randomDiscard: 0, read: 3 },
};

/** Next move for a bot. Call repeatedly until the turn passes. */
export function botStep(state: GameState, seat: number, rng: Rng = Math.random): Action {
  const action = nextMove(state, seat, rng);
  // going out with a joker: hand it to the opponent with the best score
  const lastId = action.type === 'goOut' ? action.discardId : action.type === 'discard' && state.hands[seat].length === 1 ? action.cardId : undefined;
  const last = lastId && state.hands[seat].find((c) => c.id === lastId);
  if (!last || !isJoker(last) || (action.type !== 'goOut' && action.type !== 'discard')) return action;
  const totals = seatTotals(state);
  const to = jokerTargets(state.settings, seat, state.players.length).reduce((a, b) => (totals[b] < totals[a] ? b : a));
  return { ...action, to };
}

function nextMove(state: GameState, seat: number, rng: Rng): Action {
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
    const need = openingNeed(state);
    const plan = findOpening(hand, s, need);
    if (plan && plan.points >= need + L.openMargin && rng() < L.open) return { type: 'meld', melds: plan.melds };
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
  const careless = rng() < L.randomDiscard ? rng : undefined;
  return discardOrReturn(state, seat, careless, L.read ? readTable(state, seat, L.read) : undefined);
}

function discardOrReturn(state: GameState, seat: number, careless?: Rng, read?: TableRead): Action {
  const hand = state.hands[seat];
  const tookInHand = !!state.took && hand.some((c) => c.id === state.took);
  if (tookInHand && state.settings.discardRule === 'must_use') return { type: 'returnDiscard' };
  const allowed = discardableCards(state, seat);
  if (careless) {
    // a careless throw: any allowed card except jokers
    const options = allowed.filter((c) => !isJoker(c) && c.id !== state.took);
    if (options.length) return { type: 'discard', cardId: options[Math.floor(careless() * options.length)].id };
  }
  const cardId = chooseDiscard(hand, state.took, allowed, read);
  return cardId ? { type: 'discard', cardId } : { type: 'returnDiscard' };
}

/**
 * Minimal move used when a player's turn timer runs out: give back an unused card from the discard pile, draw from
 * the stock, then throw that drawn card so the player's own hand is left as it was. Only when it can't be thrown
 * (a joker, or a card that fits on the table) is another card chosen.
 */
export function autoStep(state: GameState, seat: number): Action {
  if (state.phase === 'draw') return { type: 'draw', from: 'stock' };
  const lastEvent = state.events[state.events.length - 1];
  if (lastEvent?.kind === 'draw_stock' && lastEvent.seat === seat) {
    const drawn = state.hands[seat][state.hands[seat].length - 1];
    if (!isJoker(drawn) && discardableCards(state, seat).some((c) => c.id === drawn.id)) return { type: 'discard', cardId: drawn.id };
  }
  return discardOrReturn(state, seat);
}
