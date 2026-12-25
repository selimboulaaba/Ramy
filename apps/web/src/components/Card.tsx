import { memo, type CSSProperties, type PointerEvent } from 'react';
import { type Card as CardT, type Suit, rankLabel } from '@ramy/engine';
import type { Prefs } from '../lib/api';
import { backImage } from './cardBacks';

/**
 * Cards are drawn with SVG suits (never Unicode, which some Android phones render as colour emoji).
 * Every size inside a card is in `em`, and `.card` sets `font-size: var(--cw)`, so one variable scales it all.
 */

const SUIT_PATH: Record<Suit, string> = {
  H: 'M50 90C22 68 5 52 5 32 5 17 17 6 31 6c9 0 15 5 19 12 4-7 10-12 19-12 14 0 26 11 26 26 0 20-17 36-45 58z',
  D: 'M50 3c9 17 23 33 40 47-17 14-31 30-40 47C41 80 27 64 10 50 27 36 41 20 50 3z',
  S: 'M50 4c13 19 44 34 44 57 0 14-11 22-22 22-7 0-13-3-17-9 1 10 6 17 14 22H31c8-5 13-12 14-22-4 6-10 9-17 9-11 0-22-8-22-22C6 38 37 23 50 4z',
  C: 'M50 6a19 19 0 0 1 16 29 19 19 0 1 1-12 26c1 11 6 21 14 29H32c8-8 13-18 14-29a19 19 0 1 1-12-26A19 19 0 0 1 50 6z',
};

export function SuitIcon({ suit, className, style }: { suit: Suit; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 100 100" className={className} style={style} aria-hidden>
      <path d={SUIT_PATH[suit]} fill="currentColor" />
    </svg>
  );
}

export function suitColor(suit: Suit | null, fourColor: boolean) {
  if (suit === 'H') return 'var(--suit-red)';
  if (suit === 'D') return fourColor ? 'var(--suit-blue)' : 'var(--suit-red)';
  if (suit === 'C') return fourColor ? 'var(--suit-green)' : 'var(--suit-black)';
  return 'var(--suit-black)';
}

/** Standard pip positions (x, y in % of the pip field). Pips below the middle are drawn upside down. */
const PIPS: Record<number, [number, number][]> = {
  2: [[50, 10], [50, 90]],
  3: [[50, 10], [50, 50], [50, 90]],
  4: [[22, 10], [78, 10], [22, 90], [78, 90]],
  5: [[22, 10], [78, 10], [50, 50], [22, 90], [78, 90]],
  6: [[22, 10], [78, 10], [22, 50], [78, 50], [22, 90], [78, 90]],
  7: [[22, 10], [78, 10], [50, 30], [22, 50], [78, 50], [22, 90], [78, 90]],
  8: [[22, 10], [78, 10], [50, 30], [22, 50], [78, 50], [50, 70], [22, 90], [78, 90]],
  9: [[22, 10], [78, 10], [22, 37], [78, 37], [50, 50], [22, 63], [78, 63], [22, 90], [78, 90]],
  10: [[22, 10], [78, 10], [50, 23], [22, 37], [78, 37], [22, 63], [78, 63], [50, 77], [22, 90], [78, 90]],
};

export { backImage };

export function CardBack({ deck, prefs, className = '', style }: { deck: 0 | 1 | null; prefs: Prefs; className?: string; style?: CSSProperties }) {
  const d = deck ?? 0;
  const color = d === 0 ? prefs.color0 : prefs.color1;
  const pattern = d === 0 ? prefs.back0 : prefs.back1;
  return (
    <div className={`card back ${className}`} style={style}>
      <div className="back-art" style={{ backgroundImage: backImage(pattern, color) }} />
    </div>
  );
}

const COURT_ART: Record<number, string> = { 0: '/court/joker.webp', 11: '/court/jack.webp', 12: '/court/queen.webp', 13: '/court/king.webp' };

function FigureArt({ rank }: { rank: number }) {
  // K = crown, Q = jasmine, J = chechia (Tunisian red felt cap)
  if (rank === 13)
    return (
      <svg viewBox="0 0 40 40" className="figure-art" aria-hidden>
        <path d="M6 29l3-17 7 8 4-13 4 13 7-8 3 17z" fill="currentColor" />
        <rect x="6" y="30.5" width="28" height="4" rx="1.2" fill="currentColor" />
        <circle cx="20" cy="6.5" r="2.2" fill="#d9a441" />
        <circle cx="9" cy="11" r="1.6" fill="#d9a441" />
        <circle cx="31" cy="11" r="1.6" fill="#d9a441" />
      </svg>
    );
  if (rank === 12)
    return (
      <svg viewBox="0 0 40 40" className="figure-art" aria-hidden>
        <g transform="translate(20 20)" fill="currentColor">
          {[0, 72, 144, 216, 288].map((r) => (
            <ellipse key={r} rx="5.2" ry="10" cy="-8.5" transform={`rotate(${r})`} />
          ))}
        </g>
        <circle cx="20" cy="20" r="4.2" fill="#d9a441" />
      </svg>
    );
  return (
    <svg viewBox="0 0 40 40" className="figure-art" aria-hidden>
      <path d="M10 31c0-11 3.5-19 10-19s10 8 10 19z" fill="currentColor" />
      <rect x="8" y="30" width="24" height="4.5" rx="2" fill="currentColor" />
      <path d="M20 12c2.5-4.5 6.5-5.5 8.5-3.5" stroke="#2a211a" strokeWidth="1.8" fill="none" strokeLinecap="round" />
      <circle cx="29" cy="9.5" r="2.4" fill="#2a211a" />
    </svg>
  );
}

interface CardProps {
  card: CardT;
  prefs: Prefs;
  /** For jokers inside melds: the rank it stands for */
  asRank?: number;
  selected?: boolean;
  dim?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
  onPointerDown?: (e: PointerEvent<HTMLDivElement>) => void;
}

export const Card = memo(function Card({ card, prefs, asRank, selected, dim, className = '', style, onClick, onPointerDown }: CardProps) {
  const big = prefs.face === 'big';
  const state = `${selected ? 'sel' : ''} ${dim ? 'dim' : ''}`;

  if (card.rank === 0) {
    return (
      <div className={`card face joker ${big ? 'big' : ''} ${state} ${className}`} style={style} data-card={card.id} onClick={onClick} onPointerDown={onPointerDown}>
        <div className="idx">
          <svg viewBox="0 0 40 40" className="idx-star" aria-hidden>
            <path d="M20 3l4.6 11.4L36 19l-11.4 4.6L20 35l-4.6-11.4L4 19l11.4-4.6z" fill="currentColor" />
          </svg>
          {asRank ? <span className="as">{rankLabel(asRank)}</span> : null}
        </div>
        {prefs.courtArt !== false ? (
          <div className="c-panel joker-panel art">
            <img className="figure-img" src={COURT_ART[0]} alt="" draggable={false} />
            <span className="joker-word">JOKER</span>
          </div>
        ) : (
        <div className="c-panel joker-panel">
          <svg viewBox="0 0 40 40" className="joker-star" aria-hidden>
            <circle cx="20" cy="20" r="18" fill="#fbe7b8" />
            <path d="M20 3l4.6 11.4L36 19l-11.4 4.6L20 35l-4.6-11.4L4 19l11.4-4.6z" fill="#b8261d" />
            <path d="M20 11l2.4 6 6 2.4-6 2.4L20 28l-2.4-6.2-6-2.4 6-2.4z" fill="#d9a441" />
          </svg>
          <span className="joker-word">JOKER</span>
        </div>
        )}
      </div>
    );
  }

  const suit = card.suit!;
  const color = suitColor(suit, prefs.fourColor);
  const label = rankLabel(card.rank);
  const isFigure = card.rank >= 11;
  const index = (
    <>
      <span className={`r ${label.length > 1 ? 'ten' : ''}`}>{label}</span>
      <SuitIcon suit={suit} className="s" />
    </>
  );

  return (
    <div
      className={`card face ${big ? 'big' : ''} ${state} ${className}`}
      style={{ ...style, color }}
      data-card={card.id}
      onClick={onClick}
      onPointerDown={onPointerDown}
    >
      <div className="idx">{index}</div>
      {big ? (
        isFigure ? (
          prefs.courtArt !== false ? (
            <div className="c-panel figure-panel corner art">
              <img className="figure-img" src={COURT_ART[card.rank]} alt="" draggable={false} />
            </div>
          ) : (
            <div className="c-panel figure-panel corner">
              <FigureArt rank={card.rank} />
            </div>
          )
        ) : (
          <SuitIcon suit={suit} className="corner-pip" />
        )
      ) : (
        <>
          {isFigure ? (
            <div className={`c-panel figure-panel ${prefs.courtArt !== false ? 'art' : ''}`}>
              {prefs.courtArt !== false ? <img className="figure-img" src={COURT_ART[card.rank]} alt="" draggable={false} /> : <FigureArt rank={card.rank} />}
              <SuitIcon suit={suit} className="figure-suit" />
            </div>
          ) : card.rank === 1 ? (
            <SuitIcon suit={suit} className="ace-pip" />
          ) : (
            <div className="pips">
              {PIPS[card.rank].map(([x, y], i) => (
                <SuitIcon key={i} suit={suit} className={`pip ${y > 50 ? 'down' : ''}`} style={{ left: `${x}%`, top: `${y}%` }} />
              ))}
            </div>
          )}
          <div className="idx flip">{index}</div>
        </>
      )}
    </div>
  );
});
