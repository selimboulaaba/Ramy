import { type Card, type Suit, SUITS, isJoker, meldValue } from './cards';

export type MeldType = 'set' | 'run';

/** A card placed in a meld, with the rank/suit it stands for (meaningful for jokers). rank 14 = high ace. */
export interface MeldCard {
  card: Card;
  rank: number;
  suit: Suit | null;
}

export interface MeldShape {
  type: MeldType;
  cards: MeldCard[];
  points: number;
  jokers: number;
}

const suitOrder = (s: Suit | null) => (s ? SUITS.indexOf(s) : 9);

function asSet(naturals: Card[], jokers: Card[]): MeldShape | null {
  const total = naturals.length + jokers.length;
  if (total < 3 || total > 4) return null;
  const rank = naturals[0].rank;
  if (naturals.some((c) => c.rank !== rank)) return null;
  const suits = new Set(naturals.map((c) => c.suit));
  if (suits.size !== naturals.length) return null;
  const missing = SUITS.filter((s) => !suits.has(s));
  const value = rank === 1 ? 11 : Math.min(rank, 10);
  const cards: MeldCard[] = [
    ...[...naturals].sort((a, b) => suitOrder(a.suit) - suitOrder(b.suit)).map((card) => ({ card, rank, suit: card.suit })),
    ...jokers.map((card, i) => ({ card, rank, suit: missing[i] })),
  ];
  return { type: 'set', cards, points: value * total, jokers: jokers.length };
}

function asRun(naturals: Card[], jokers: Card[]): MeldShape | null {
  const suit = naturals[0].suit;
  if (naturals.some((c) => c.suit !== suit)) return null;
  if (naturals.length + jokers.length > 13) return null;
  let best: MeldShape | null = null;
  for (const aceHigh of [false, true]) {
    const placed = naturals
      .map((card) => ({ card, pos: card.rank === 1 && aceHigh ? 14 : card.rank }))
      .sort((a, b) => a.pos - b.pos);
    const positions = placed.map((p) => p.pos);
    if (new Set(positions).size !== positions.length) continue;
    const [minPos, maxPos] = aceHigh ? [2, 14] : [1, 13];
    let start = positions[0];
    let end = positions[positions.length - 1];
    if (start < minPos || end > maxPos) continue;
    const gaps = end - start + 1 - positions.length;
    if (gaps > jokers.length) continue;
    let extra = jokers.length - gaps;
    while (extra > 0 && end < maxPos) { end++; extra--; }
    while (extra > 0 && start > minPos) { start--; extra--; }
    if (extra > 0) continue;
    const cards: MeldCard[] = [];
    let j = 0;
    let points = 0;
    for (let pos = start; pos <= end; pos++) {
      const nat = placed.find((p) => p.pos === pos);
      cards.push(nat ? { card: nat.card, rank: pos, suit } : { card: jokers[j++], rank: pos, suit });
      points += meldValue(pos);
    }
    const shape: MeldShape = { type: 'run', cards, points, jokers: jokers.length };
    if (!best || shape.points > best.points) best = shape;
  }
  return best;
}

/**
 * Checks whether `cards` form a valid meld and returns its canonical arrangement.
 * - set: 3–4 cards of the same rank, all different suits
 * - run: 3+ consecutive cards of one suit; ace is low (A-2-3) or high (Q-K-A), never both
 * Jokers are wild, at most `maxJokers` per meld, and a meld needs at least 2 real cards.
 */
export function analyzeMeld(cards: Card[], maxJokers: number, only?: MeldType): MeldShape | null {
  if (cards.length < 3) return null;
  const jokers = cards.filter(isJoker);
  const naturals = cards.filter((c) => !isJoker(c));
  if (naturals.length < 2 || jokers.length > maxJokers) return null;
  const set = only === 'run' ? null : asSet(naturals, jokers);
  const run = only === 'set' ? null : asRun(naturals, jokers);
  if (set && run) return run.points > set.points ? run : set;
  return set ?? run;
}
