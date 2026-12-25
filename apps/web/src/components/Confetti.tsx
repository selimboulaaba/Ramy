import { useMemo } from 'react';

/** Red & white confetti (Tunisian flag colours) with a few jasmine flowers. */
export function Confetti() {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: Math.random() * 100,
        delay: Math.random() * 1.2,
        dur: 2.2 + Math.random() * 1.8,
        rot: Math.random() * 360,
        kind: i % 9 === 0 ? 'jasmine' : i % 2 ? 'red' : 'white',
      })),
    [],
  );
  return (
    <div className="confetti" aria-hidden>
      {pieces.map((p, i) => (
        <span
          key={i}
          className={`piece ${p.kind}`}
          style={{ left: `${p.left}%`, animationDelay: `${p.delay}s`, animationDuration: `${p.dur}s`, transform: `rotate(${p.rot}deg)` }}
        >
          {p.kind === 'jasmine' ? '✿' : ''}
        </span>
      ))}
    </div>
  );
}
