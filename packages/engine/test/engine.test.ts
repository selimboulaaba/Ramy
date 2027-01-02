import { describe, expect, it } from 'vitest';
import {
  type Card, type GameState, type Suit, analyzeMeld, applyAction, autoStep, botStep, createDecks, createGame,
  chooseDiscard, findOpening, findGoOut, readTable, sanitizeSettings, seenOf, viewFor, RamyError,
} from '../src';

const c = (code: string, deck: 0 | 1 = 0): Card => {
  if (code === '*') return { id: `${deck}X${Math.random()}`, deck, suit: null, rank: 0 };
  const suit = code.slice(-1) as Suit;
  const r = code.slice(0, -1);
  const rank = r === 'A' ? 1 : r === 'J' ? 11 : r === 'Q' ? 12 : r === 'K' ? 13 : Number(r);
  return { id: `${deck}${suit}${rank}`, deck, suit, rank };
};

function seeded(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
}

describe('deck', () => {
  it('has 108 cards with 4 jokers and unique ids', () => {
    const d = createDecks();
    expect(d).toHaveLength(108);
    expect(d.filter((x) => x.rank === 0)).toHaveLength(4);
    expect(new Set(d.map((x) => x.id)).size).toBe(108);
  });
});

describe('melds', () => {
  it('accepts sets of different suits', () => {
    expect(analyzeMeld([c('7H'), c('7S'), c('7D')], 1)?.points).toBe(21);
    expect(analyzeMeld([c('AH'), c('AS'), c('AD'), c('AC')], 1)?.points).toBe(44);
  });
  it('rejects sets with repeated suit or 5 cards', () => {
    expect(analyzeMeld([c('7H'), c('7H', 1), c('7D')], 1)).toBeNull();
    expect(analyzeMeld([c('7H'), c('7S'), c('7D'), c('7C'), c('*')], 1)).toBeNull();
  });
  it('accepts runs with ace low or high but not wrapping', () => {
    expect(analyzeMeld([c('AH'), c('2H'), c('3H')], 1)?.points).toBe(6);
    expect(analyzeMeld([c('QH'), c('KH'), c('AH')], 1)?.points).toBe(31);
    expect(analyzeMeld([c('KH'), c('AH'), c('2H')], 1)).toBeNull();
  });
  it('uses jokers to fill gaps and limits them', () => {
    const m = analyzeMeld([c('5S'), c('*'), c('7S')], 1)!;
    expect(m.type).toBe('run');
    expect(m.cards.map((x) => x.rank)).toEqual([5, 6, 7]);
    expect(analyzeMeld([c('5S'), c('*'), c('*', 1), c('8S')], 1)).toBeNull();
    expect(analyzeMeld([c('5S'), c('*'), c('*', 1), c('8S')], 2)).not.toBeNull();
    expect(analyzeMeld([c('5S'), c('*'), c('*', 1)], 2)).toBeNull();
  });
});

describe('settings', () => {
  it('forces point targets to end in 1', () => {
    expect(sanitizeSettings({ targetPoints: 500 }).targetPoints).toBe(501);
    expect(sanitizeSettings({ targetPoints: 7001 }).targetPoints).toBe(7001);
    expect(sanitizeSettings({ maxPlayers: 3, teams: true }).teams).toBe(false);
  });
});

function rigged(hand: Card[], settings = {}): GameState {
  const g = createGame(settings, [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], seeded(1));
  g.hands[0] = hand;
  return g;
}

describe('opening', () => {
  const hand = [c('10H'), c('JH'), c('QH'), c('KH'), c('KS'), c('KD'), c('KC'), c('2S'), c('9D'), c('4C'), c('5C'), c('8S'), c('3D'), c('AH')];
  it('requires the minimum points', () => {
    let g = rigged(hand);
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(2));
    expect(() => applyAction(g, 0, { type: 'meld', melds: [['0S13', '0D13', '0C13']] }, seeded(2))).toThrow(RamyError);
    const opened = applyAction(g, 0, { type: 'meld', melds: [['0H10', '0H11', '0H12', '0H13', '0H1'], ['0S13', '0D13', '0C13']] }, seeded(2));
    expect(opened.opened[0]).toBe(true);
    expect(opened.melds).toHaveLength(2);
  });
  it('can require a run', () => {
    let g = rigged([c('KS'), c('KD'), c('KC'), c('QS'), c('QD'), c('QC'), c('JS'), c('JD'), c('JC'), ...hand.slice(9)], { openingRun: 'run' });
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(2));
    try {
      applyAction(g, 0, { type: 'meld', melds: [['0S13', '0D13', '0C13'], ['0S12', '0D12', '0C12'], ['0S11', '0D11', '0C11']] }, seeded(2));
      expect.unreachable();
    } catch (e) {
      expect((e as RamyError).code).toBe('OPENING_NEEDS_RUN');
    }
  });
  it('must beat the previous opening of the round', () => {
    const melds = [['0H10', '0H11', '0H12', '0H13', '0H1'], ['0S13', '0D13', '0C13']]; // 81 points
    const ready = (best: number) => {
      const g = applyAction(rigged(hand), 0, { type: 'draw', from: 'stock' }, seeded(2));
      g.bestOpening = best;
      return g;
    };
    expect(viewFor(ready(0), 0).openingNeed).toBe(71);
    expect(viewFor(ready(40), 0).openingNeed).toBe(71);
    expect(() => applyAction(ready(81), 0, { type: 'meld', melds }, seeded(2))).toThrow('OPENING_TOO_LOW');
    expect(findOpening(hand, sanitizeSettings({}), 200)).toBeNull();
    const next = applyAction(ready(80), 0, { type: 'meld', melds }, seeded(2));
    expect(viewFor(next, 1).openingNeed).toBe(82);
    next.phase = 'roundEnd';
    expect(viewFor(startNextRound(next, seeded(2)), 1).openingNeed).toBe(71);
  });
  it('bot finds an opening', () => {
    const plan = findOpening(hand, sanitizeSettings({}));
    expect(plan?.points).toBeGreaterThanOrEqual(71);
  });
});

describe('scoring', () => {
  const goOut = (g: GameState) => {
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(3));
    g.hands[0] = [c('2S')];
    return applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(3));
  };
  it('gives 100 to players who never opened and 0 to the winner', () => {
    const g = rigged([c('2S')]);
    g.opened[0] = true;
    const end = goOut(g);
    expect(['roundEnd', 'gameEnd']).toContain(end.phase);
    expect(end.history[0]).toMatchObject({ winner: 0, rami: false, scores: [0, 100] });
  });
  it('counts the hand of players who opened (joker 25, ace 11, figures 10)', () => {
    const g = rigged([c('2S')]);
    g.opened = [true, true];
    g.hands[1] = [c('*'), c('AH'), c('KD'), c('5C')];
    expect(goOut(g).history[0].scores[1]).toBe(51);
  });
  it('doubles penalties when someone goes out in one go (rami)', () => {
    let g = rigged([c('10H'), c('JH'), c('QH'), c('KH'), c('AH'), c('KS'), c('KD'), c('KC'), c('2S')]);
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(3));
    g.hands[0] = g.hands[0].filter((x) => x.id === '0S2' || x.id.startsWith('0H') || x.id.endsWith('13'));
    g = applyAction(g, 0, { type: 'meld', melds: [['0H10', '0H11', '0H12', '0H13', '0H1'], ['0S13', '0D13', '0C13']] }, seeded(3));
    g = applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(3));
    expect(g.history[0]).toMatchObject({ rami: true, scores: [0, 200] });
  });
  it('lets 2v2 partners of the winner score 0', () => {
    const g = createGame({ maxPlayers: 4, teams: true }, [0, 1, 2, 3].map((i) => ({ id: 'p' + i, name: 'P' + i })), seeded(9));
    g.turn = 0;
    g.opened[0] = true;
    expect(goOut(g).history[0].scores).toEqual([0, 100, 0, 100]);
  });
});

describe('must_use discard rule', () => {
  it('forbids discarding while still holding the taken card', () => {
    let g = rigged([c('2S'), c('9D'), c('4C')], { discardRule: 'must_use' });
    g.discard = [c('KH', 1)];
    g = applyAction(g, 0, { type: 'draw', from: 'discard' }, seeded(4));
    expect(() => applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(4))).toThrow('MUST_USE_TAKEN');
    g = applyAction(g, 0, { type: 'returnDiscard' }, seeded(4));
    expect(g.phase).toBe('draw');
    expect(() => applyAction(g, 0, { type: 'draw', from: 'discard' }, seeded(4))).toThrow();
  });

  it('on a timeout, gives the taken card back and throws the drawn card, not one from the hand', () => {
    let g = rigged([c('2S'), c('9D'), c('4C')], { discardRule: 'must_use' });
    g.discard = [c('KH', 1)];
    g.stock = [c('3D', 1)];
    g = applyAction(g, 0, { type: 'draw', from: 'discard' }, seeded(4));
    for (let i = 0; i < 3; i++) g = applyAction(g, 0, autoStep(g, 0), seeded(4));
    expect(g.turn).toBe(1);
    expect(g.hands[0].map((x) => x.id)).toEqual(['0S2', '0D9', '0C4']);
    expect(g.discard.map((x) => x.id)).toEqual(['1H13', '1D3']);
  });
});

describe('full games with bots', () => {
  for (const [players, teams] of [[2, false], [3, false], [4, true]] as const) {
    it(`bots finish a ${players}-player game${teams ? ' in teams' : ''}`, () => {
      const rng = seeded(players * 7 + 1);
      let g = createGame(
        { maxPlayers: players, teams, endMode: 'rounds', rounds: 2 },
        Array.from({ length: players }, (_, i) => ({ id: `p${i}`, name: `P${i}`, isBot: true })),
        rng,
      );
      let steps = 0;
      while (g.phase !== 'gameEnd' && steps < 20000) {
        if (g.phase === 'roundEnd') {
          g = startNext(g, rng);
          continue;
        }
        g = applyAction(g, g.turn, botStep(g, g.turn), rng);
        steps++;
      }
      expect(g.phase).toBe('gameEnd');
      expect(g.history).toHaveLength(2);
      expect(g.winners!.length).toBeGreaterThan(0);
      const v = viewFor(g, 0);
      expect(v.players).toHaveLength(players);
    });
  }
});

import { startNextRound } from '../src';
const startNext = (g: GameState, rng: () => number) => startNextRound(g, rng);

describe('playable card cannot be thrown', () => {
  it('refuses to discard a card that fits a meld on the table, unless nothing else can go', () => {
    let g = rigged([c('8H'), c('2S'), c('KD')]);
    g.melds = [{ id: 'm1', owner: 1, type: 'run', cards: [5, 6, 7].map((r) => ({ card: c(`${r}H`, 1), rank: r, suit: 'H' as const })) }];
    g.opened[1] = true;
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(5));
    expect(() => applyAction(g, 0, { type: 'discard', cardId: '0H8' }, seeded(5))).toThrow('CARD_IS_PLAYABLE');
    expect(applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(5)).discard.at(-1)!.id).toBe('0S2');
    // when every card fits, any can go
    g.hands[0] = [c('8H'), c('4H')];
    expect(applyAction(g, 0, { type: 'discard', cardId: '0H8' }, seeded(5)).hands[0]).toHaveLength(1);
  });
});

describe('tfadhel: going out with a joker', () => {
  const names = ['a', 'b', 'c', 'd'].map((id) => ({ id, name: id }));
  const ready = (settings = {}) => {
    const g = createGame({ maxPlayers: 4, ...settings }, names, seeded(1));
    g.phase = 'play';
    g.opened = [true, true, false, true];
    g.hands = [[c('*')], [c('2S')], [c('3S')], [c('4S')]];
    return g;
  };
  const give = (g: GameState, to?: number) => applyAction(g, 0, { type: 'discard', cardId: g.hands[0][0].id, to }, seeded(1));

  it('adds 50 to the chosen opponent only', () => {
    const r = give(ready(), 1).history[0];
    expect(r.scores).toEqual([0, 52, 100, 4]);
    expect(r.joker).toEqual({ to: 1, points: 50 });
  });
  it('is not doubled by a rami', () => {
    const g = ready();
    g.openedThisTurn = true;
    expect(give(g, 2).history[0].scores).toEqual([0, 4, 250, 8]);
  });
  it('works without a target', () => expect(give(ready()).history[0].scores).toEqual([0, 2, 100, 4]));
  it('refuses yourself, a partner, unknown seats, other cards and a joker that is not the last card', () => {
    expect(() => give(ready(), 0)).toThrow('BAD_ACTION');
    expect(() => give(ready(), 7)).toThrow('BAD_ACTION');
    expect(() => give(ready({ teams: true }), 2)).toThrow('BAD_ACTION');
    const plain = ready();
    plain.hands[0] = [c('9S')];
    expect(() => give(plain, 1)).toThrow('BAD_ACTION');
    const two = ready();
    two.hands[0].push(c('9S'));
    expect(() => give(two, 1)).toThrow('BAD_ACTION');
  });
  it('also works when finishing in one move without having opened', () => {
    const g = ready();
    g.opened[0] = false;
    g.hands[0] = [c('5H'), c('6H'), c('7H'), c('*')];
    const [a, b, d, j] = g.hands[0].map((x) => x.id);
    const end = applyAction(g, 0, { type: 'goOut', melds: [[a, b, d]], layoffs: [], discardId: j, to: 3 }, seeded(1));
    expect(end.history[0].scores).toEqual([0, 4, 200, 58]);
  });
  it('bots hand it to the opponent with the lowest total', () => {
    const g = ready();
    g.history = [{ round: 1, winner: 2, rami: false, scores: [0, 30, 20, 40], hands: [], opened: [], breakdown: [], mult: 1 }];
    expect(botStep(g, 0, seeded(1))).toMatchObject({ type: 'discard', to: 2 });
  });
});

describe('taking a joker out of a set', () => {
  const table = (settings: object, real: string[], jokers: number, hand: Card[]) => {
    const g = rigged(hand, settings);
    g.phase = 'play';
    g.opened[0] = true;
    const cards = [...real.map((x) => c(x)), ...[0, 1].slice(0, jokers).map((d) => c('*', d as 0 | 1))];
    g.melds = [{ id: 'm1', owner: 1, type: 'set', cards: analyzeMeld(cards, 2, 'set')!.cards }];
    return g;
  };
  const jokersIn = (cards: Card[]) => cards.filter((x) => x.rank === 0).length;

  it('leaves the joker when the third real card is added, frees it with the fourth', () => {
    let g = table({}, ['7S', '7H'], 1, [c('7D'), c('7C'), c('2S')]);
    expect(() => applyAction(g, 0, { type: 'swap', meldId: 'm1', cardId: '0D7' }, seeded(1))).toThrow('NO_SWAP');
    g = applyAction(g, 0, { type: 'layoff', meldId: 'm1', cardIds: ['0D7'] }, seeded(1));
    expect(g.melds[0].cards).toHaveLength(4);
    expect(jokersIn(g.hands[0])).toBe(0);
    g = applyAction(g, 0, { type: 'swap', meldId: 'm1', cardId: '0C7' }, seeded(1));
    expect(jokersIn(g.melds[0].cards.map((m) => m.card))).toBe(0);
    expect(g.melds[0].cards).toHaveLength(4);
    expect(jokersIn(g.hands[0])).toBe(1);
  });
  it('refuses a suit the set already has', () => {
    const g = table({}, ['7S', '7H', '7D'], 1, [c('7S', 1), c('2S')]);
    expect(() => applyAction(g, 0, { type: 'swap', meldId: 'm1', cardId: '1S7' }, seeded(1))).toThrow('NO_SWAP');
  });
  it('still swaps straight away in a run', () => {
    const g = table({}, ['7S', '7H'], 1, [c('6H'), c('2S')]);
    g.melds = [{ id: 'm1', owner: 1, type: 'run', cards: analyzeMeld([c('5H'), c('*'), c('7H')], 1, 'run')!.cards }];
    expect(jokersIn(applyAction(g, 0, { type: 'swap', meldId: 'm1', cardId: '0H6' }, seeded(1)).hands[0])).toBe(1);
  });
});

describe('deuxième', () => {
  const hand = () => [c('7H'), c('7H', 1), c('2S'), c('KD'), c('9C')];
  const throwTwin = (settings: object) => {
    let g = rigged(hand(), settings);
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(5));
    return applyAction(g, 0, { type: 'discard', cardId: '0H7' }, seeded(5));
  };

  it('stops the next player taking a card thrown while its twin is still in hand', () => {
    const g = throwTwin({ noDeuxieme: true, noPlayableDiscard: false });
    expect(g.turn).toBe(1);
    expect(viewFor(g, 1).discardDeuxieme).toBe(true);
    expect(viewFor(g, 1).canTakeDiscard).toBe(false);
    expect(() => applyAction(g, 1, { type: 'draw', from: 'discard' }, seeded(5))).toThrow('DEUXIEME');
    // the stock is still fine, and the next card thrown is takeable again
    let next = applyAction(g, 1, { type: 'draw', from: 'stock' }, seeded(5));
    const throwAway = next.hands[1].find((x) => !next.hands[1].some((y) => y.id !== x.id && y.rank === x.rank && y.suit === x.suit))!;
    next = applyAction(next, 1, { type: 'discard', cardId: throwAway.id }, seeded(5));
    expect(viewFor(next, 0).discardDeuxieme).toBe(false);
    expect(viewFor(next, 0).canTakeDiscard).toBe(true);
  });

  it('allows the card when the rule is off or the thrower had only one copy', () => {
    const off = throwTwin({ noDeuxieme: false, noPlayableDiscard: false });
    expect(viewFor(off, 1).canTakeDiscard).toBe(true);
    let g = rigged(hand(), { noDeuxieme: true, noPlayableDiscard: false });
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(5));
    g = applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(5));
    expect(viewFor(g, 1).canTakeDiscard).toBe(true);
    expect(applyAction(g, 1, { type: 'draw', from: 'discard' }, seeded(5)).hands[1].some((x) => x.id === '0S2')).toBe(true);
  });

  it('is off by default', () => {
    expect(sanitizeSettings({}).noDeuxieme).toBe(false);
    expect(sanitizeSettings({ noDeuxieme: true }).noDeuxieme).toBe(true);
  });
});

describe('going out without the opening minimum', () => {
  it('lets a player who never opened finish when every card fits', () => {
    let g = rigged([c('8H'), c('9H'), c('2S'), c('2D'), c('2C'), c('KD')]);
    g.melds = [{ id: 'm1', owner: 1, type: 'run', cards: [5, 6, 7].map((r) => ({ card: c(`${r}H`, 1), rank: r, suit: 'H' as const })) }];
    g.opened[1] = true;
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(6));
    g.hands[0] = [c('8H'), c('9H'), c('2S'), c('2D'), c('2C'), c('KD')];
    const plan = findGoOut(g, 0)!;
    expect(plan).not.toBeNull();
    expect(plan.discardId).toBe('0D13');
    expect(findGoOut(g, 0, [['0S2', '0D2', '0C2']])).toEqual(plan);
    expect(findGoOut(g, 0, [])).toBeNull();
    const end = applyAction(g, 0, plan, seeded(6));
    expect(end.history[0]).toMatchObject({ winner: 0, rami: true });
    expect(end.melds.find((m) => m.id === 'm1')!.cards).toHaveLength(5);
  });
  it('refuses when a card would be left over', () => {
    let g = rigged([c('8H'), c('KS'), c('KD')]);
    g.melds = [{ id: 'm1', owner: 1, type: 'run', cards: [5, 6, 7].map((r) => ({ card: c(`${r}H`, 1), rank: r, suit: 'H' as const })) }];
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(6));
    g.hands[0] = [c('8H'), c('KS'), c('2D')];
    expect(findGoOut(g, 0)).toBeNull();
    expect(() => applyAction(g, 0, { type: 'goOut', melds: [], layoffs: [{ meldId: 'm1', cardIds: ['0H8'] }], discardId: '0S13' }, seeded(6))).toThrow('CANNOT_GO_OUT');
  });
});

describe('bots read the table', () => {
  it('remembers what each seat took from and threw on the pile, and forgets it each round', () => {
    let g = rigged([c('2S'), c('9D'), c('4C')], { discardRule: 'free' });
    g.discard = [c('KH', 1)];
    g = applyAction(g, 0, { type: 'draw', from: 'discard' }, seeded(7));
    expect(g.seen!.took[0].map((x) => x.id)).toEqual(['1H13']);
    g = applyAction(g, 0, { type: 'returnDiscard' }, seeded(7));
    expect(g.seen!.took[0]).toEqual([]);
    g = applyAction(g, 0, { type: 'draw', from: 'stock' }, seeded(7));
    g = applyAction(g, 0, { type: 'discard', cardId: '0S2' }, seeded(7));
    expect(g.seen!.threw.map((t) => t.map((x) => x.id))).toEqual([['0S2'], []]);
    g.phase = 'roundEnd';
    expect(startNextRound(g, seeded(7)).seen).toEqual({ took: [[], []], threw: [[], []] });
  });
  it('treats a state saved before the memory existed as an empty memory', () => {
    const g = rigged([c('7C'), c('5S')]);
    delete g.seen;
    expect(seenOf(g)).toEqual({ took: [[], []], threw: [[], []] });
    expect(() => readTable(g, 0, 3).risk(c('7C'))).not.toThrow();
    g.discard = [c('KH')];
    expect(applyAction(g, 0, { type: 'draw', from: 'discard' }, seeded(7)).seen!.took[0]).toHaveLength(1);
  });
  it('keeps back a card the next player is collecting', () => {
    const g = rigged([c('7C'), c('5S')], { discardRule: 'free' });
    g.seen!.took[1] = [c('7D', 1)];
    expect(chooseDiscard(g.hands[0], null)).toBe('0C7');
    expect(chooseDiscard(g.hands[0], null, undefined, readTable(g, 0, 3))).toBe('0S5');
  });
  it('gives up a pair whose missing cards are all gone', () => {
    const g = rigged([c('5S'), c('6S'), c('QD'), c('QC'), c('2H')]);
    g.discard = [c('4S'), c('4S', 1), c('7S'), c('7S', 1)];
    expect(chooseDiscard(g.hands[0], null)).toBe('0D12');
    expect(chooseDiscard(g.hands[0], null, undefined, readTable(g, 0, 3))).toBe('0S6');
  });
});
