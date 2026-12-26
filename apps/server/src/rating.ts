/**
 * Multiplayer Elo: every pair of rated players at the table is one match, decided by the final totals
 * (lowest wins). Partners in 2 vs 2 don't play against each other. The sum is averaged over the
 * opponents, so a 4-player game moves a rating about as much as a 1-vs-1.
 */
export interface RatedPlayer {
  id: string;
  rating: number;
  /** rated games played so far: new players move faster until their rating settles */
  games: number;
  /** final total, lower is better */
  score: number;
  team: number | null;
}

export function eloDeltas(players: RatedPlayer[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const p of players) {
    let sum = 0;
    let opponents = 0;
    for (const o of players) {
      if (o === p || (p.team !== null && p.team === o.team)) continue;
      const expected = 1 / (1 + 10 ** ((o.rating - p.rating) / 400));
      const actual = p.score < o.score ? 1 : p.score === o.score ? 0.5 : 0;
      sum += actual - expected;
      opponents++;
    }
    if (!opponents) continue;
    const k = p.games < 15 ? 40 : 24;
    out.set(p.id, Math.round((k * sum) / opponents));
  }
  return out;
}
