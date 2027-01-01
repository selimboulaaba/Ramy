import { useEffect, useRef } from 'react';
import { useSession } from '../lib/session';
import { buzz, sfx } from '../lib/sound';
import type { RoomPayload } from '../pages/Room';
import { Avatar, Button, LinkButton } from './ui';
import { Icon } from './Icon';

/** Same as the server's NEXT_ROUND_MS: how long the round results stay up before the next deal. */
const ROUND_BREAK_MS = 24_000;

/**
 * Pinned to the bottom of the round results: who is ready, how long until the next deal,
 * and the "Ana 7adher" button — visible without scrolling past every hand.
 */
export function ReadyBar({ room, secsLeft, seated }: { room: RoomPayload; secsLeft: number | null; seated: boolean }) {
  const { t, socket, user, prefs } = useSession();
  const amReady = room.ready.includes(user!.id);

  const players = room.seats.flatMap((s) => (s ? [s] : []));
  // bots, players being auto-played and disconnected players never hold up the next deal
  const isAuto = (s: (typeof players)[number]) => s.isBot || s.botPlaying || !s.online;
  const waiting = players.filter((s) => !isAuto(s) && !room.ready.includes(s.userId!));
  const othersWaiting = waiting.filter((s) => s.userId !== user!.id);
  const names = othersWaiting.map((s) => s.name);
  const namesText = names.length > 1 ? `${names.slice(0, -1).join(', ')} ${t('and')} ${names[names.length - 1]}` : names[0];

  const status =
    waiting.length === 0 ? t('allReady')
    : seated && !amReady && othersWaiting.length === 0 ? t('waitingForYou')
    : othersWaiting.length > 0 && (amReady || !seated) ? t('waitingReady', { names: namesText })
    : secsLeft !== null ? t('nextIn', { n: secsLeft })
    : '';

  // a little pop when someone else gets ready
  const prevReady = useRef(room.ready.length);
  useEffect(() => {
    if (room.ready.length > prevReady.current && !amReady) sfx.tick();
    prevReady.current = room.ready.length;
  }, [room.ready.length, amReady]);

  const ready = () => {
    socket?.emit('room:ready');
    sfx.meld();
    if (prefs.vibrate) buzz(30);
  };

  const remaining = room.deadline ? Math.max(0, room.deadline - Date.now()) : 0;

  return (
    <div className="ready-bar">
      <ul className="ready-people">
        {players.map((s, i) => {
          const auto = isAuto(s);
          const on = !auto && room.ready.includes(s.userId!);
          return (
            <li key={s.userId ?? `bot-${i}`} className={`ready-person ${on ? 'on' : ''} ${auto ? 'auto' : ''}`}>
              <span className="ready-avatar">
                <Avatar id={s.userId} name={s.name} ver={s.avatarVer} size={36} bot={s.isBot} />
                {on && <span className="ready-check" aria-hidden><Icon name="check" size={12} strokeWidth={3} /></span>}
              </span>
              <span className="ready-name">{s.userId === user!.id ? t('you') : s.name}</span>
              <span className="sr-only">{on ? t('readyDone') : auto ? t('autoPlayer') : '…'}</span>
            </li>
          );
        })}
      </ul>

      {room.deadline && (
        <div className="ready-timer" aria-hidden>
          {/* keyed on the deadline so the drain restarts cleanly for each round */}
          <span key={room.deadline} style={{ animationDuration: `${remaining}ms`, width: `${(remaining / ROUND_BREAK_MS) * 100}%` }} />
        </div>
      )}
      <p className={`ready-status ${waiting.length === 0 ? 'done' : ''}`} role="status" aria-live="polite">
        {status}
        {secsLeft !== null && waiting.length > 0 && (amReady || !seated || othersWaiting.length === 0) && <span className="num"> · {secsLeft}s</span>}
      </p>

      {seated &&
        (amReady ? (
          <div className="ready-done">
            <span className="ready-done-label"><Icon name="check" size={18} strokeWidth={2.6} /> {t('readyDone')}</span>
            <LinkButton onClick={() => socket?.emit('room:unready')}>{t('notYet')}</LinkButton>
          </div>
        ) : (
          <Button variant="gold" size="lg" icon="check" className={othersWaiting.length === 0 && waiting.length > 0 ? 'pulse' : ''} onClick={ready}>
            {t('ready')}
          </Button>
        ))}
    </div>
  );
}
