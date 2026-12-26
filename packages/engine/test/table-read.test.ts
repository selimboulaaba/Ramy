import { describe, expect, it } from 'vitest';
import { atLevel, blindHard, duel } from './sim';

describe('table reading', () => {
  // Bots meld whatever they pick up at once, so against bots the gain is small: this guards against a regression.
  it('plays at least as well as the old discard that only looked at its own hand', () => {
    const r = duel(atLevel('hard'), blindHard, 120);
    console.log(`hard vs blind hard: ${r.winsA}-${r.winsB} round wins, penalty/round ${r.ptsA.toFixed(1)} vs ${r.ptsB.toFixed(1)}`);
    expect(r.ptsA).toBeLessThanOrEqual(r.ptsB * 1.1);
    expect(r.rateA).toBeGreaterThan(0.45);
  });
});
