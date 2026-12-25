import { type Card, type GameSettings, findBestMelds, isJoker } from '@ramy/engine';
import type { Key } from './i18n';

/** Why a selection is not a valid meld, as an i18n key + vars (null = it is valid or too early to say). */
export function explainInvalid(cards: Card[], s: GameSettings): { key: Key; vars?: Record<string, number> } | null {
  if (cards.length < 3) return { key: 'whyTooFew' };
  const jokers = cards.filter(isJoker);
  const naturals = cards.filter((c) => !isJoker(c));
  if (jokers.length > s.maxJokersPerMeld) return { key: 'whyJokers', vars: { n: s.maxJokersPerMeld } };
  if (naturals.length < 2) return { key: 'whyNaturals' };
  const sameRank = naturals.every((c) => c.rank === naturals[0].rank);
  const sameSuit = naturals.every((c) => c.suit === naturals[0].suit);
  if (sameRank) {
    if (cards.length > 4) return { key: 'whySetSize' };
    if (new Set(naturals.map((c) => c.suit)).size !== naturals.length) return { key: 'whySetSuits' };
    return null;
  }
  if (!sameSuit) return { key: 'whyMixed' };
  const ranks = naturals.map((c) => c.rank);
  if (new Set(ranks).size !== ranks.length) return { key: 'whyDuplicate' };
  if (ranks.includes(1) && ranks.includes(13) && ranks.includes(2)) return { key: 'whyAce' };
  return { key: 'whyRunGap' };
}

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const;
const bySuit = (a: Card, b: Card) =>
  isJoker(a) !== isJoker(b) ? (isJoker(a) ? 1 : -1) : SUIT_ORDER[a.suit ?? 'S'] - SUIT_ORDER[b.suit ?? 'S'] || a.rank - b.rank;

/**
 * Smart sort: combinations first (each kept together), then the loose cards by suit.
 * Returns the new order and a group index per card so the hand can leave a gap between groups.
 */
export function smartOrder(hand: Card[], s: GameSettings): { order: string[]; groups: Map<string, number> } {
  const plan = findBestMelds(hand, s.maxJokersPerMeld, 0);
  const groups = new Map<string, number>();
  const order: string[] = [];
  plan?.melds.forEach((ids, gi) => {
    const cards = ids.map((id) => hand.find((c) => c.id === id)!).sort(bySuit);
    for (const c of cards) {
      order.push(c.id);
      groups.set(c.id, gi);
    }
  });
  const loose = hand.filter((c) => !groups.has(c.id)).sort(bySuit);
  const looseGroup = plan?.melds.length ?? 0;
  for (const c of loose) {
    order.push(c.id);
    groups.set(c.id, looseGroup);
  }
  return { order, groups };
}
