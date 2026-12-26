import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GameView } from '@ramy/engine';
import { useSession } from '../../lib/session';
import { sfx } from '../../lib/sound';
import type { RoomPayload } from '../../pages/Room';
import { Standings, RoundTable } from '../Standings';
import { ReadyBar } from '../ReadyBar';
import { Confetti } from '../Confetti';
import { Button, Modal } from '../ui';
import { Icon } from '../Icon';

export function RoundEnd({ view, room, onLeave, secsLeft }: { view: GameView; room: RoomPayload; onLeave: () => void; secsLeft: number | null }) {
  const { t, socket, user } = useSession();
  const navigate = useNavigate();
  const r = view.history[view.history.length - 1];
  const over = view.phase === 'gameEnd';
  const isHost = room.hostId === user!.id;
  const daily = room.kind === 'daily';
  const iWon = over && view.me >= 0 && !!view.winners?.includes(view.me);
  const winnerName = r.winner !== null ? (r.winner === view.me ? t('you') : view.players[r.winner].name) : null;
  const gameWinners = (view.winners ?? []).map((w) => (w === view.me ? t('you') : view.players[w].name)).join(' & ');

  useEffect(() => {
    if (iWon) sfx.win();
  }, [iWon]);

  return (
    <div className="modal-bg">
      {over && iWon && <Confetti />}
      <div className="modal round-end">
        <h2 className="round-title">{daily ? t('daily') : over ? t('gameOver') : t('round', { n: r.round }) + ' · ' + t('roundOver')}</h2>
        <div className="winner-banner">
          {over && !daily ? (
            <>
              <Icon name="trophy" size={22} />{' '}
              {view.settings.teams ? t('teamWins', { team: view.winners?.[0] !== undefined && view.winners[0] % 2 === 0 ? 'A' : 'B' }) : t('winsGame', { name: gameWinners })}
            </>
          ) : winnerName ? (
            <>
              {r.winner === view.me ? t('youWinRound') : t('wins', { name: winnerName })} {r.rami && <span className="rami-badge">{t('rami')}</span>}
            </>
          ) : (
            t('blocked')
          )}
        </div>
        <Standings view={view} room={room} showHands />
        {over ? (
          <div className="row center">
            {daily && <Button variant="gold" icon="calendar" onClick={() => navigate('/daily')}>{t('dailySeeRanking')}</Button>}
            {isHost && !daily && <Button variant="gold" icon="undo" onClick={() => socket?.emit('room:rematch')}>{t('rematch')}</Button>}
            <Button variant="ghost" icon="home" onClick={onLeave}>{t('backHome')}</Button>
          </div>
        ) : (
          <ReadyBar room={room} secsLeft={secsLeft} seated={view.me >= 0} />
        )}
      </div>
    </div>
  );
}

export function Scores({ view, room, onClose }: { view: GameView; room: RoomPayload; onClose: () => void }) {
  const { t } = useSession();
  return (
    <Modal onClose={onClose} className="wide" title={t('scores')}>
      <Standings view={view} room={room} />
      {view.history.length > 0 && <RoundTable view={view} />}
    </Modal>
  );
}
