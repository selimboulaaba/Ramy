export type Suit = 'S' | 'H' | 'D' | 'C';
export const SUITS: Suit[] = ['S', 'H', 'D', 'C'];

/** rank: 0 = joker, 1 = ace, 2..10, 11 = J, 12 = Q, 13 = K */
export interface Card {
  id: string;
  deck: 0 | 1;
  suit: Suit | null;
  rank: number;
}

export type Rng = () => number;

/**
 * Deterministic RNG (mulberry32 seeded with a string hash). The same seed gives the same sequence on every
 * device, so a deal and the bots' choices can be replayed exactly (daily deal, server-side verification).
 */
export function seededRng(seed: string): Rng {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const isJoker = (c: Card) => c.rank === 0;

/** The other copy of the same card (same rank and suit; any two jokers count as the same card). */
export const isTwin = (a: Card, b: Card) => a.id !== b.id && a.rank === b.rank && a.suit === b.suit;

/** Two 54-card decks (52 + 2 jokers each), 108 cards, 4 jokers. Each deck has its own back colour. */
export function createDecks(): Card[] {
  const cards: Card[] = [];
  for (const deck of [0, 1] as const) {
    for (const suit of SUITS) {
      for (let rank = 1; rank <= 13; rank++) cards.push({ id: `${deck}${suit}${rank}`, deck, suit, rank });
    }
    cards.push({ id: `${deck}X1`, deck, suit: null, rank: 0 });
    cards.push({ id: `${deck}X2`, deck, suit: null, rank: 0 });
  }
  return cards;
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Value of a position inside a meld. Position 1 = low ace, 14 = high ace. */
export function meldValue(pos: number): number {
  if (pos === 1) return 1;
  if (pos === 14) return 11;
  return Math.min(pos, 10);
}

export const JOKER_PENALTY = 25;

/** Penalty value of a card left in hand at the end of a round. */
export function handValue(c: Card): number {
  if (isJoker(c)) return JOKER_PENALTY;
  if (c.rank === 1) return 11;
  return Math.min(c.rank, 10);
}

export const handTotal = (cards: Card[]) => cards.reduce((s, c) => s + handValue(c), 0);

export function rankLabel(rank: number): string {
  if (rank === 1 || rank === 14) return 'A';
  if (rank === 11) return 'J';
  if (rank === 12) return 'Q';
  if (rank === 13) return 'K';
  if (rank === 0) return '★';
  return String(rank);
}
