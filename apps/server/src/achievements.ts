import { type GameState } from '@ramy/engine';

/**
 * Achievement codes earned by `seat` in a finished game. The database keeps only the first unlock,
 * so it is fine to return codes the player already has.
 */
export function achievementsFor(g: GameState, seat: number, stats: { games_played: number; games_won: number; ramis: number }): string[] {
  const codes: string[] = [];
  const won = !!g.winners?.includes(seat);
  const myRounds = g.history.filter((r) => r.winner === seat);

  if (won) codes.push('first_win');
  if (myRounds.some((r) => r.rami)) codes.push('first_rami');
  if (stats.ramis >= 5) codes.push('rami_5');
  if (stats.games_played >= 10) codes.push('games_10');
  if (stats.games_played >= 50) codes.push('games_50');
  if (stats.games_won >= 10) codes.push('wins_10');
  if (won && g.settings.teams) codes.push('team_win');
  if (g.history.some((r) => r.scores[seat] >= 100)) codes.push('ya_khsara');
  if (won && g.history.length >= 3 && myRounds.length === g.history.length) codes.push('perfect');

  // Comeback: won after being the worst-placed player at some point past the first round
  if (won && g.history.length >= 2) {
    const totals = g.players.map(() => 0);
    let wasLast = false;
    g.history.forEach((r, i) => {
      r.scores.forEach((s, p) => (totals[p] += s));
      if (i < g.history.length - 1 && totals[seat] === Math.max(...totals) && totals[seat] > 0) wasLast = true;
    });
    if (wasLast) codes.push('comeback');
  }
  return codes;
}
