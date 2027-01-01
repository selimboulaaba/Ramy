import type { Card } from './cards';
import { type GameEvent, type GameState, type Meld, type Phase, type RoundResult, canTakeDiscard, openingNeed, seatTotals, teamOf, teamTotals, topIsDeuxieme } from './game';
import type { GameSettings } from './settings';

export interface PlayerView {
  seat: number;
  id: string;
  name: string;
  isBot: boolean;
  handCount: number;
  opened: boolean;
  team: number | null;
}

/** What one player is allowed to see. Other hands are hidden until the round ends. */
export interface GameView {
  me: number;
  hand: Card[];
  players: PlayerView[];
  melds: Meld[];
  discardTop: Card | null;
  discardCount: number;
  stockCount: number;
  stockTopDeck: 0 | 1 | null;
  turn: number;
  phase: Phase;
  took: string | null;
  canTakeDiscard: boolean;
  /** The top discard is a "deuxième": its thrower still holds the twin, so the next player can't take it. */
  discardDeuxieme: boolean;
  /** Points the next player to open must reach. */
  openingNeed: number;
  settings: GameSettings;
  round: number;
  history: RoundResult[];
  totals: number[];
  teamTotals: number[] | null;
  winners: number[] | null;
  events: GameEvent[];
}

export function viewFor(state: GameState, me: number): GameView {
  const roundOver = state.phase === 'roundEnd' || state.phase === 'gameEnd';
  return {
    me,
    hand: me >= 0 ? state.hands[me] : [],
    players: state.players.map((p, seat) => ({
      seat,
      id: p.id,
      name: p.name,
      isBot: !!p.isBot,
      handCount: state.hands[seat].length,
      opened: state.opened[seat],
      team: teamOf(state.settings, seat),
    })),
    melds: state.melds,
    discardTop: state.discard[state.discard.length - 1] ?? null,
    discardCount: state.discard.length,
    stockCount: state.stock.length,
    stockTopDeck: state.stock[state.stock.length - 1]?.deck ?? null,
    turn: state.turn,
    phase: state.phase,
    took: state.turn === me ? state.took : null,
    canTakeDiscard: canTakeDiscard(state, me),
    discardDeuxieme: topIsDeuxieme(state),
    openingNeed: openingNeed(state),
    settings: state.settings,
    round: state.round,
    history: roundOver ? state.history : state.history.map((r) => ({ ...r, hands: [] })),
    totals: seatTotals(state),
    teamTotals: teamTotals(state),
    winners: state.winners,
    events: state.events.slice(-12),
  };
}
