import { describe, expect, it } from 'vitest';
import { atLevel, duel } from './sim';

const report = (name: string, r: ReturnType<typeof duel>) =>
  console.log(`${name}: ${r.winsA}-${r.winsB} round wins (${(r.rateA * 100).toFixed(1)}%), penalty/round ${r.ptsA.toFixed(1)} vs ${r.ptsB.toFixed(1)}`);

describe('bot strength', () => {
  it('hard beats medium beats easy', () => {
    const he = duel(atLevel('hard'), atLevel('easy'), 50);
    const hm = duel(atLevel('hard'), atLevel('medium'), 50);
    const me = duel(atLevel('medium'), atLevel('easy'), 50);
    report('hard vs easy', he);
    report('hard vs medium', hm);
    report('medium vs easy', me);
    expect(he.rateA).toBeGreaterThan(0.7);
    expect(hm.rateA).toBeGreaterThan(0.55);
    expect(me.rateA).toBeGreaterThan(0.6);
  });
});
