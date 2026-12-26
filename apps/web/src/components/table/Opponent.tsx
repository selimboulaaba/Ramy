import { memo, useEffect, useState } from 'react';
import type { PlayerView } from '@ramy/engine';
import { useSession } from '../../lib/session';
import type { RoomPayload } from '../../pages/Room';
import { CardBack } from '../Card';
import { Avatar } from '../ui';
import { Icon } from '../Icon';

/** Where each opponent sits on screen, relative to me (turn order goes counter-clockwise). */
export function positionOf(rel: number, n: number): 'top' | 'left' | 'right' {
  if (n === 2) return 'top';
  if (n === 3) return rel === 1 ? 'right' : 'left';
  return rel === 1 ? 'right' : rel === 2 ? 'top' : 'left';
}

/** Same as the server's TAKEOVER_MS. */
const TAKEOVER_MS = 25_000;

export const Opponent = memo(function Opponent({ p, pos, active, secsLeft, total, seat, reaction, partner, speaking, inVoice, chatText }: {
  p: PlayerView;
  pos: 'top' | 'left' | 'right';
  active: boolean;
  secsLeft: number | null;
  total: number | null;
  seat: RoomPayload['seats'][number];
  reaction?: string;
  partner: boolean;
  speaking: boolean;
  inVoice: boolean;
  chatText?: string;
}) {
  const { t, prefs } = useSession();
  const count = p.handCount;
  // keep speech bubbles inside the screen: side players' bubbles open towards the middle
  const anchor = pos === 'left' ? 'anchor-left' : pos === 'right' ? 'anchor-right' : '';
  const [, tick] = useState(0);
  useEffect(() => {
    if (!seat?.awaySince || seat.botPlaying) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [seat?.awaySince, seat?.botPlaying]);
  const reconnectLeft = seat?.awaySince && !seat.botPlaying ? Math.max(0, Math.ceil((seat.awaySince + TAKEOVER_MS - Date.now()) / 1000)) : null;
  // fan every card the player holds; spread narrows as the hand grows
  const spread = Math.min(7, 70 / Math.max(count, 1));
  return (
    <div data-seat={p.seat} className={`opponent ${pos} ${active ? 'active' : ''} ${speaking ? 'speaking' : ''} ${seat && !seat.online ? 'away' : ''} ${partner ? 'partner' : ''} ${p.team !== null ? `team-${p.team === 0 ? 'A' : 'B'}` : ''}`}>
      <div className="opp-avatar">
        <Avatar id={seat?.userId ?? null} name={p.name} ver={seat?.avatarVer} size={44} bot={p.isBot} />
        {active && secsLeft !== null && <span className="opp-timer">{secsLeft}</span>}
        {seat && !seat.online && <span className="away-dot" />}
        {inVoice && <span className="voice-dot"><Icon name="mic" size={11} strokeWidth={2.4} /></span>}
        {p.opened && <span className="opened-tick"><Icon name="check" size={11} strokeWidth={3} /></span>}
        {reaction ? <div className={`bubble ${anchor}`}>{reaction}</div> : chatText ? <div className={`bubble chat ${anchor}`}>{chatText}</div> : null}
      </div>
      <div className="opp-meta">
        <span className="opp-name">{p.name}</span>
        {total !== null && <span className="opp-total num">{total}</span>}
      </div>
      {seat?.botPlaying ? (
        <div className="presence-tag bot"><Icon name="robot" size={12} /> {t('botPlaying')}</div>
      ) : reconnectLeft !== null ? (
        <div className="presence-tag">{t('reconnecting', { n: reconnectLeft })}</div>
      ) : null}
      <div className="opp-fan" aria-label={`${count}`}>
        {Array.from({ length: count }, (_, i) => {
          const angle = (i - (count - 1) / 2) * spread;
          return (
            <CardBack
              key={i}
              deck={(i % 2) as 0 | 1}
              prefs={prefs}
              className="fan-card"
              style={{ transform: `translateX(-50%) rotate(${angle}deg)`, zIndex: i }}
            />
          );
        })}
        <span className="opp-count num">{count}</span>
      </div>
    </div>
  );
});
