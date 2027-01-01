import { type Card, type Rng, createDecks, shuffle, handTotal, isJoker, isTwin } from './cards';
import { type MeldCard, type MeldType, analyzeMeld } from './melds';
import { type GameSettings, sanitizeSettings } from './settings';
import { findBestMelds } from './bot';

export const HAND_SIZE = 14;
export const NEVER_OPENED_PENALTY = 100;
/** "Tfadhel": extra penalty for the opponent who is handed the joker a player goes out with. */
export const JOKER_GIFT_PENALTY = 50;

export interface PlayerInfo {
  id: string;
  name: string;
  isBot?: boolean;
}

export interface Meld {
  id: string;
  owner: number;
  type: MeldType;
  cards: MeldCard[];
}

export interface RoundResult {
  round: number;
  winner: number | null;
  rami: boolean;
  scores: number[];
  hands: Card[][];
  opened: boolean[];
  /** Why each seat scored what it did, for the round summary. */
  breakdown: ScoreReason[];
  /** Penalty multiplier applied this round (2 after a rami). */
  mult: number;
  /** The winner went out with a joker and gave it to this seat (points are added after the multiplier). */
  joker?: { to: number; points: number };
}

export type ScoreReason =
  | { kind: 'won' }
  | { kind: 'partner' }
  | { kind: 'blocked' }
  | { kind: 'never'; base: number }
  | { kind: 'hand'; base: number; cards: number };

export type GameEventKind = 'draw_stock' | 'draw_discard' | 'return_discard' | 'meld' | 'open' | 'layoff' | 'swap' | 'discard' | 'out' | 'round_start';

export interface GameEvent {
  seq: number;
  seat: number;
  kind: GameEventKind;
  cards?: Card[];
  points?: number;
  /** Seat that was handed the last-card joker. */
  to?: number;
}

export type Phase = 'draw' | 'play' | 'roundEnd' | 'gameEnd';

export interface GameState {
  settings: GameSettings;
  players: PlayerInfo[];
  round: number;
  starter: number;
  stock: Card[];
  discard: Card[];
  hands: Card[][];
  melds: Meld[];
  opened: boolean[];
  turn: number;
  turnNo: number;
  phase: Phase;
  /** Card taken from the discard pile this turn. */
  took: string | null;
  /** Player returned the discard and must now draw from the stock. */
  discardBlocked: boolean;
  /** Id of the top discard when it is a "deuxième" (thrown while its twin stayed in hand): the next player can't take it. */
  deuxieme?: string | null;
  openedThisTurn: boolean;
  /** Highest opening laid down this round: the next player to open must beat it. Missing in older saved states. */
  bestOpening?: number;
  history: RoundResult[];
  meldSeq: number;
  events: GameEvent[];
  eventSeq: number;
  /** Winning seats once the game is over. */
  winners: number[] | null;
  /**
   * Public memory of the round, per seat: cards picked up from the discard pile (still kept) and cards thrown
   * away. Bots read it to guess what their neighbours collect. Missing in states saved before it existed.
   */
  seen?: Seen;
}

export interface Seen {
  took: Card[][];
  threw: Card[][];
}

const emptySeen = (n: number): Seen => ({ took: Array.from({ length: n }, () => []), threw: Array.from({ length: n }, () => []) });

/** The round's public memory, empty for states saved before it was tracked. */
export const seenOf = (state: GameState): Seen => state.seen ?? emptySeen(state.players.length);

function remember(state: GameState, seat: number, kind: keyof Seen, card: Card) {
  state.seen ??= emptySeen(state.players.length);
  (state.seen[kind][seat] ??= []).push(card);
}

export type Action =
  | { type: 'draw'; from: 'stock' | 'discard' }
  | { type: 'returnDiscard' }
  | { type: 'meld'; melds: string[][] }
  | { type: 'layoff'; meldId: string; cardIds: string[] }
  | { type: 'swap'; meldId: string; cardId: string }
  /** `to`: when the very last card is a joker, the opponent it is given to. */
  | { type: 'discard'; cardId: string; to?: number }
  /**
   * Go out in one move without having opened: no minimum points, as long as every card goes into new melds
   * or onto melds already on the table, with at most one card left to throw.
   */
  | { type: 'goOut'; melds: string[][]; layoffs: { meldId: string; cardIds: string[] }[]; discardId?: string; to?: number };

export type ErrorCode =
  | 'NOT_YOUR_TURN' | 'WRONG_PHASE' | 'CANNOT_TAKE_DISCARD' | 'EMPTY_DISCARD' | 'CARD_NOT_IN_HAND'
  | 'INVALID_MELD' | 'OPENING_TOO_LOW' | 'OPENING_NEEDS_RUN' | 'OPENING_NEEDS_CLEAN_RUN' | 'NOT_OPENED'
  | 'MUST_KEEP_CARD' | 'MUST_USE_TAKEN' | 'CANNOT_DISCARD_TAKEN' | 'NO_SWAP' | 'UNKNOWN_MELD' | 'BAD_ACTION' | 'CARD_IS_PLAYABLE' | 'CANNOT_GO_OUT' | 'DEUXIEME';

export class RamyError extends Error {
  constructor(public code: ErrorCode, public detail?: string) {
    super(code);
  }
}

/** Points the next opening must reach: the room's minimum, then always more than the best opening of the round. */
export const openingNeed = (state: Pick<GameState, 'settings' | 'bestOpening'>): number =>
  Math.max(state.settings.openingPoints, (state.bestOpening ?? 0) + 1);

/** Would this card fit onto one of the melds already on the table? */
export function fitsOnTable(state: GameState, card: Card): boolean {
  return state.melds.some((m) => !!analyzeMeld([...m.cards.map((c) => c.card), card], state.settings.maxJokersPerMeld, m.type));
}

/** Cards this player is currently allowed to throw away. */
export function discardableCards(state: GameState, seat: number): Card[] {
  const hand = state.hands[seat].filter((c) => c.id !== state.took);
  if (!state.settings.noPlayableDiscard) return hand;
  const free = hand.filter((c) => !fitsOnTable(state, c));
  // if every card fits somewhere, the rule cannot be respected: allow any
  return free.length ? free : hand;
}

export const teamOf = (s: GameSettings, seat: number): number | null => (s.teams ? seat % 2 : null);

/**
 * The joker `card` would take out of this meld, or undefined.
 * In a run, the real card takes the joker's place at any time. In a set, the joker stays while there is still room:
 * a third real card is simply added next to it, and only the card that closes the full set of 4 frees the joker.
 */
export function swapSlot(meld: Pick<Meld, 'type' | 'cards'>, card: Card): MeldCard | undefined {
  if (isJoker(card)) return undefined;
  if (meld.type === 'run')
    return meld.cards.find((m) => isJoker(m.card) && m.suit === card.suit && (m.rank === card.rank || (m.rank === 14 && card.rank === 1)));
  if (meld.cards.length < 4 || meld.cards.some((m) => !isJoker(m.card) && m.card.suit === card.suit)) return undefined;
  return meld.cards.find((m) => isJoker(m.card) && m.rank === card.rank);
}

/** Opponents who can be handed the joker a player goes out with (never a partner). */
export const jokerTargets = (s: GameSettings, seat: number, players: number): number[] =>
  Array.from({ length: players }, (_, i) => i).filter((i) => i !== seat && (!s.teams || teamOf(s, i) !== teamOf(s, seat)));

/** Checks who the last card is given to: only a joker, only when going out, only to an opponent. */
function giftTarget(state: GameState, seat: number, to: number | undefined, last: Card | undefined, goingOut: boolean): number | undefined {
  if (to === undefined || to === null) return undefined;
  if (!goingOut || !last || !isJoker(last) || !jokerTargets(state.settings, seat, state.players.length).includes(to))
    throw new RamyError('BAD_ACTION', 'to');
  return to;
}

export function createGame(settingsIn: Partial<GameSettings>, players: PlayerInfo[], rng: Rng): GameState {
  if (players.length < 2 || players.length > 4) throw new RamyError('BAD_ACTION', 'players');
  const settings = sanitizeSettings(settingsIn);
  if (settings.teams && players.length !== 4) settings.teams = false;
  const state: GameState = {
    settings,
    players,
    round: 0,
    starter: -1,
    stock: [],
    discard: [],
    hands: [],
    melds: [],
    opened: [],
    turn: 0,
    turnNo: 0,
    phase: 'roundEnd',
    took: null,
    discardBlocked: false,
    openedThisTurn: false,
    history: [],
    meldSeq: 0,
    events: [],
    eventSeq: 0,
    winners: null,
    seen: emptySeen(players.length),
  };
  return startNextRound(state, rng);
}

function pushEvent(state: GameState, e: Omit<GameEvent, 'seq'>) {
  state.events.push({ ...e, seq: ++state.eventSeq });
  if (state.events.length > 30) state.events.splice(0, state.events.length - 30);
}

export function startNextRound(prev: GameState, rng: Rng): GameState {
  if (prev.phase === 'gameEnd') throw new RamyError('WRONG_PHASE');
  if (prev.phase !== 'roundEnd') throw new RamyError('WRONG_PHASE');
  const state = structuredClone(prev);
  const n = state.players.length;
  const deck = shuffle(createDecks(), rng);
  state.round += 1;
  state.starter = (state.starter + 1) % n;
  state.hands = state.players.map(() => deck.splice(0, HAND_SIZE));
  state.stock = deck;
  state.discard = [];
  state.melds = [];
  state.opened = state.players.map(() => false);
  state.bestOpening = 0;
  state.turn = state.starter;
  state.turnNo = 1;
  state.phase = 'draw';
  state.seen = emptySeen(n);
  state.deuxieme = null;
  resetTurn(state);
  pushEvent(state, { seat: state.starter, kind: 'round_start' });
  return state;
}

function resetTurn(state: GameState) {
  state.took = null;
  state.discardBlocked = false;
  state.openedThisTurn = false;
}

function takeFromHand(hand: Card[], ids: string[]): Card[] {
  if (new Set(ids).size !== ids.length) throw new RamyError('BAD_ACTION', 'duplicate');
  return ids.map((id) => {
    const card = hand.find((c) => c.id === id);
    if (!card) throw new RamyError('CARD_NOT_IN_HAND', id);
    return card;
  });
}

const removeFromHand = (hand: Card[], ids: string[]) => hand.filter((c) => !ids.includes(c.id));

/** Is the top of the discard pile a "deuxième" that can't be taken? */
export const topIsDeuxieme = (state: GameState): boolean =>
  !!state.deuxieme && state.discard[state.discard.length - 1]?.id === state.deuxieme;

export function canTakeDiscard(state: GameState, seat: number): boolean {
  if (state.phase !== 'draw' || state.turn !== seat || state.discardBlocked || !state.discard.length) return false;
  if (topIsDeuxieme(state)) return false;
  return state.settings.discardRule !== 'opened_only' || state.opened[seat];
}

export function applyAction(prev: GameState, seat: number, action: Action, rng: Rng): GameState {
  if (prev.phase === 'roundEnd' || prev.phase === 'gameEnd') throw new RamyError('WRONG_PHASE');
  if (prev.turn !== seat) throw new RamyError('NOT_YOUR_TURN');
  const state = structuredClone(prev);
  const s = state.settings;
  const hand = state.hands[seat];

  switch (action.type) {
    case 'draw': {
      if (state.phase !== 'draw') throw new RamyError('WRONG_PHASE');
      if (action.from === 'discard') {
        if (!state.discard.length) throw new RamyError('EMPTY_DISCARD');
        if (topIsDeuxieme(state)) throw new RamyError('DEUXIEME');
        if (!canTakeDiscard(state, seat)) throw new RamyError('CANNOT_TAKE_DISCARD');
        const card = state.discard.pop()!;
        hand.push(card);
        state.took = card.id;
        remember(state, seat, 'took', card);
        pushEvent(state, { seat, kind: 'draw_discard', cards: [card] });
      } else {
        if (!state.stock.length) {
          const top = state.discard.pop();
          state.stock = shuffle(state.discard, rng);
          state.discard = top ? [top] : [];
        }
        const card = state.stock.pop();
        if (!card) return endRound(state, null);
        hand.push(card);
        pushEvent(state, { seat, kind: 'draw_stock' });
      }
      state.phase = 'play';
      return state;
    }

    case 'returnDiscard': {
      if (state.phase !== 'play' || !state.took) throw new RamyError('WRONG_PHASE');
      const card = hand.find((c) => c.id === state.took);
      if (!card) throw new RamyError('CARD_NOT_IN_HAND');
      state.hands[seat] = removeFromHand(hand, [card.id]);
      state.discard.push(card);
      state.took = null;
      state.discardBlocked = true;
      state.phase = 'draw';
      const kept = state.seen?.took[seat];
      const i = kept ? kept.findIndex((c) => c.id === card.id) : -1;
      if (i >= 0) kept!.splice(i, 1);
      pushEvent(state, { seat, kind: 'return_discard', cards: [card] });
      return state;
    }

    case 'meld': {
      if (state.phase !== 'play') throw new RamyError('WRONG_PHASE');
      if (!Array.isArray(action.melds) || !action.melds.length) throw new RamyError('BAD_ACTION');
      const allIds = action.melds.flat();
      const cards = takeFromHand(hand, allIds);
      if (hand.length - cards.length < 1) throw new RamyError('MUST_KEEP_CARD');
      const byId = new Map(cards.map((c) => [c.id, c]));
      const shapes = action.melds.map((ids) => {
        const shape = analyzeMeld(ids.map((id) => byId.get(id)!), s.maxJokersPerMeld);
        if (!shape) throw new RamyError('INVALID_MELD');
        return shape;
      });
      const points = shapes.reduce((t, m) => t + m.points, 0);
      const opening = !state.opened[seat];
      if (opening) {
        if (points < openingNeed(state)) throw new RamyError('OPENING_TOO_LOW', String(points));
        if (s.openingRun === 'run' && !shapes.some((m) => m.type === 'run')) throw new RamyError('OPENING_NEEDS_RUN');
        if (s.openingRun === 'clean_run' && !shapes.some((m) => m.type === 'run' && m.jokers === 0))
          throw new RamyError('OPENING_NEEDS_CLEAN_RUN');
        state.opened[seat] = true;
        state.openedThisTurn = true;
        state.bestOpening = points;
      }
      for (const shape of shapes) {
        state.melds.push({ id: `m${++state.meldSeq}`, owner: seat, type: shape.type, cards: shape.cards });
      }
      state.hands[seat] = removeFromHand(hand, allIds);
      pushEvent(state, { seat, kind: opening ? 'open' : 'meld', cards, points });
      return state;
    }

    case 'layoff': {
      if (state.phase !== 'play') throw new RamyError('WRONG_PHASE');
      if (!state.opened[seat]) throw new RamyError('NOT_OPENED');
      const meld = state.melds.find((m) => m.id === action.meldId);
      if (!meld) throw new RamyError('UNKNOWN_MELD');
      const cards = takeFromHand(hand, action.cardIds ?? []);
      if (!cards.length) throw new RamyError('BAD_ACTION');
      if (hand.length - cards.length < 1) throw new RamyError('MUST_KEEP_CARD');
      const shape = analyzeMeld([...meld.cards.map((m) => m.card), ...cards], s.maxJokersPerMeld, meld.type);
      if (!shape) throw new RamyError('INVALID_MELD');
      meld.cards = shape.cards;
      state.hands[seat] = removeFromHand(hand, action.cardIds);
      pushEvent(state, { seat, kind: 'layoff', cards });
      return state;
    }

    case 'swap': {
      if (state.phase !== 'play') throw new RamyError('WRONG_PHASE');
      if (!state.opened[seat]) throw new RamyError('NOT_OPENED');
      const meld = state.melds.find((m) => m.id === action.meldId);
      if (!meld) throw new RamyError('UNKNOWN_MELD');
      const [card] = takeFromHand(hand, [action.cardId]);
      const slot = swapSlot(meld, card);
      if (!slot) throw new RamyError('NO_SWAP');
      const joker = slot.card;
      const shape = analyzeMeld(meld.cards.map((m) => (m === slot ? card : m.card)), s.maxJokersPerMeld, meld.type);
      if (!shape) throw new RamyError('NO_SWAP');
      meld.cards = shape.cards;
      state.hands[seat] = [...removeFromHand(hand, [card.id]), joker];
      pushEvent(state, { seat, kind: 'swap', cards: [card, joker] });
      return state;
    }

    case 'discard': {
      if (state.phase !== 'play') throw new RamyError('WRONG_PHASE');
      const [card] = takeFromHand(hand, [action.cardId]);
      if (state.took === card.id) throw new RamyError('CANNOT_DISCARD_TAKEN');
      if (state.took && s.discardRule === 'must_use' && hand.some((c) => c.id === state.took))
        throw new RamyError('MUST_USE_TAKEN');
      if (!discardableCards(state, seat).some((c) => c.id === card.id)) throw new RamyError('CARD_IS_PLAYABLE');
      const to = giftTarget(state, seat, action.to, card, hand.length === 1);
      state.hands[seat] = removeFromHand(hand, [card.id]);
      state.discard.push(card);
      state.deuxieme = s.noDeuxieme && state.hands[seat].some((c) => isTwin(c, card)) ? card.id : null;
      remember(state, seat, 'threw', card);
      pushEvent(state, { seat, kind: 'discard', cards: [card], to });
      if (!state.hands[seat].length) return endRound(state, seat, to);
      state.turn = (state.turn + 1) % state.players.length;
      state.turnNo += 1;
      state.phase = 'draw';
      resetTurn(state);
      return state;
    }

    case 'goOut': {
      if (state.phase !== 'play') throw new RamyError('WRONG_PHASE');
      if (state.opened[seat]) throw new RamyError('BAD_ACTION');
      const melds = Array.isArray(action.melds) ? action.melds : [];
      const layoffs = Array.isArray(action.layoffs) ? action.layoffs : [];
      const used = [...melds.flat(), ...layoffs.flatMap((l) => l.cardIds ?? [])];
      const all = action.discardId ? [...used, action.discardId] : used;
      const cards = takeFromHand(hand, all);
      if (cards.length !== hand.length) throw new RamyError('CANNOT_GO_OUT');
      if (action.discardId && action.discardId === state.took) throw new RamyError('CANNOT_DISCARD_TAKEN');
      const byId = new Map(cards.map((c) => [c.id, c]));
      const to = giftTarget(state, seat, action.to, action.discardId ? byId.get(action.discardId) : undefined, true);
      for (const ids of melds) {
        const shape = analyzeMeld(ids.map((id) => byId.get(id)!), s.maxJokersPerMeld);
        if (!shape) throw new RamyError('INVALID_MELD');
        state.melds.push({ id: `m${++state.meldSeq}`, owner: seat, type: shape.type, cards: shape.cards });
      }
      for (const l of layoffs) {
        const meld = state.melds.find((m) => m.id === l.meldId);
        if (!meld) throw new RamyError('UNKNOWN_MELD');
        const shape = analyzeMeld([...meld.cards.map((m) => m.card), ...l.cardIds.map((id) => byId.get(id)!)], s.maxJokersPerMeld, meld.type);
        if (!shape) throw new RamyError('INVALID_MELD');
        meld.cards = shape.cards;
      }
      state.opened[seat] = true;
      state.openedThisTurn = true;
      state.hands[seat] = [];
      pushEvent(state, { seat, kind: 'open', cards: used.map((id) => byId.get(id)!) });
      if (action.discardId) {
        const last = byId.get(action.discardId)!;
        state.discard.push(last);
        remember(state, seat, 'threw', last);
        pushEvent(state, { seat, kind: 'discard', cards: [last], to });
      }
      return endRound(state, seat, to);
    }

    default:
      throw new RamyError('BAD_ACTION');
  }
}

/**
 * For a player who has not opened: a way to put every card down this turn (new melds + cards added to the
 * table's melds), leaving at most one card to throw. Returns the goOut action, or null.
 * With `melds`, only those new melds are considered (the ones the player built).
 */
export function findGoOut(state: GameState, seat: number, melds?: string[][]): Extract<Action, { type: 'goOut' }> | null {
  if (state.opened[seat] || state.phase !== 'play') return null;
  const s = state.settings;
  const hand = state.hands[seat];

  const tryWith = (meldIds: string[][]) => {
    const used = new Set(meldIds.flat());
    let left = hand.filter((c) => !used.has(c.id));
    // simulate laying off onto the table's melds (and the new ones)
    const table = [
      ...state.melds.map((m) => ({ id: m.id, type: m.type, cards: m.cards.map((c) => c.card) })),
    ];
    const layoffs = new Map<string, string[]>();
    let progress = true;
    while (left.length > 1 && progress) {
      progress = false;
      for (const card of [...left].sort((a, b) => Number(isJoker(a)) - Number(isJoker(b)))) {
        const target = table.find((m) => analyzeMeld([...m.cards, card], s.maxJokersPerMeld, m.type));
        if (!target) continue;
        target.cards.push(card);
        layoffs.set(target.id, [...(layoffs.get(target.id) ?? []), card.id]);
        left = left.filter((c) => c.id !== card.id);
        progress = true;
        if (left.length <= 1) break;
      }
    }
    if (left.length > 1) return null;
    if (left.length === 1 && left[0].id === state.took) return null;
    return {
      type: 'goOut' as const,
      melds: meldIds,
      layoffs: [...layoffs].map(([meldId, cardIds]) => ({ meldId, cardIds })),
      discardId: left[0]?.id,
    };
  };

  if (melds) return tryWith(melds);
  const direct = tryWith([]);
  if (direct) return direct;
  let found: Extract<Action, { type: 'goOut' }> | null = null;
  findBestMelds(hand, s.maxJokersPerMeld, 0, (p) => {
    if (found) return false;
    found = tryWith(p.melds);
    return !!found;
  });
  return found;
}

export function seatTotals(state: GameState): number[] {
  return state.players.map((_, seat) => state.history.reduce((t, r) => t + r.scores[seat], 0));
}

export function teamTotals(state: GameState): number[] | null {
  if (!state.settings.teams) return null;
  const totals = seatTotals(state);
  return [totals[0] + totals[2], totals[1] + totals[3]];
}

function endRound(state: GameState, winner: number | null, jokerTo?: number): GameState {
  const s = state.settings;
  const rami = winner !== null && state.openedThisTurn;
  const mult = rami && s.doubleOnRami ? 2 : 1;
  const breakdown: ScoreReason[] = state.players.map((_, seat) => {
    if (winner === null) return { kind: 'blocked' };
    if (seat === winner) return { kind: 'won' };
    if (s.teams && teamOf(s, seat) === teamOf(s, winner)) return { kind: 'partner' };
    if (!state.opened[seat]) return { kind: 'never', base: NEVER_OPENED_PENALTY };
    return { kind: 'hand', base: handTotal(state.hands[seat]), cards: state.hands[seat].length };
  });
  const scores = breakdown.map((b) => ('base' in b ? b.base * mult : 0));
  if (jokerTo !== undefined) scores[jokerTo] += JOKER_GIFT_PENALTY;
  state.history.push({
    round: state.round,
    winner,
    rami,
    scores,
    hands: state.hands.map((h) => [...h]),
    opened: [...state.opened],
    breakdown,
    mult,
    ...(jokerTo !== undefined ? { joker: { to: jokerTo, points: JOKER_GIFT_PENALTY } } : {}),
  });
  if (winner !== null) pushEvent(state, { seat: winner, kind: 'out' });
  state.phase = 'roundEnd';

  const totals = teamTotals(state) ?? seatTotals(state);
  const over = s.endMode === 'points' ? totals.some((t) => t >= s.targetPoints) : state.history.length >= s.rounds;
  if (over) {
    state.phase = 'gameEnd';
    const best = Math.min(...totals);
    const winningEntities = totals.map((t, i) => (t === best ? i : -1)).filter((i) => i >= 0);
    state.winners = s.teams
      ? state.players.map((_, seat) => seat).filter((seat) => winningEntities.includes(seat % 2))
      : winningEntities;
  }
  return state;
}
