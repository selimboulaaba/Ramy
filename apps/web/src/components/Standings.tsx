import { useState } from 'react';
import type { GameView, RoundResult, ScoreReason } from '@ramy/engine';
import { useSession } from '../lib/session';
import { Card } from './Card';
import { Avatar, LinkButton } from './ui';
import { Icon } from './Icon';
import type { RoomPayload } from '../pages/Room';

interface Entry {
  key: string;
  label: string;
  seats: number[];
  total: number;
  delta: number | null;
  team: number | null;
}

/** Reason for one seat's points this round, in words. */
function useReason() {
  const { t } = useSession();
  return (r: RoundResult | undefined, seat: number): string => {
    if (!r) return '';
    const gift = r.joker?.to === seat ? ` · ★ +${r.joker.points}` : '';
    const b: ScoreReason | undefined = r.breakdown?.[seat];
    if (!b) return r.winner === seat ? t('reasonWon') : '';
    const x2 = r.mult > 1 && 'base' in b ? ` · ${t('ramiX2')}` : '';
    switch (b.kind) {
      case 'won':
        return t('reasonWon') + (r.rami ? ` · ${t('rami')}` : '');
      case 'partner':
        return t('reasonPartner');
      case 'blocked':
        return t('reasonBlocked');
      case 'never':
        return t('reasonNever') + x2 + gift;
      case 'hand':
        return t('reasonHand', { n: b.cards }) + x2 + gift;
    }
  };
}

/**
 * Ranked standings: who leads, how far each player is from the limit, and what changed this round (with why).
 * Lower is better in Rami, so the list is sorted by total ascending.
 */
export function Standings({ view, room, showHands = false }: { view: GameView; room: RoomPayload; showHands?: boolean }) {
  const { t, prefs } = useSession();
  const reason = useReason();
  const [handsOpen, setHandsOpen] = useState(showHands);
  const s = view.settings;
  const last = view.history[view.history.length - 1];
  const name = (seat: number) => (seat === view.me ? t('you') : view.players[seat].name);

  const entries: Entry[] = view.teamTotals
    ? [0, 1].map((team) => {
        const seats = view.players.filter((p) => p.team === team).map((p) => p.seat);
        return {
          key: `t${team}`,
          label: `${team === 0 ? t('teamA') : t('teamB')} · ${seats.map(name).join(' & ')}`,
          seats,
          total: view.teamTotals![team],
          delta: last ? seats.reduce((a, st) => a + last.scores[st], 0) : null,
          team,
        };
      })
    : view.players.map((p) => ({ key: `p${p.seat}`, label: name(p.seat), seats: [p.seat], total: view.totals[p.seat], delta: last ? last.scores[p.seat] : null, team: null }));
  const ranked = [...entries].sort((a, b) => a.total - b.total);
  const best = ranked[0]?.total ?? 0;
  const limit = s.endMode === 'points' ? s.targetPoints : null;

  return (
    <div className="standings">
      <div className="standings-head">
        <span className="lowest-wins">
          <Icon name="trophy" size={15} /> {t('lowestWins')}
        </span>
        <span className="muted small">
          {limit ? t('limit', { n: limit }) : t('roundsLeft', { n: view.round, total: s.rounds })}
        </span>
      </div>
      <ol className="standings-list">
        {ranked.map((e, i) => {
          const leading = e.total === best;
          const pct = limit ? Math.min(100, (e.total / limit) * 100) : 0;
          const danger = limit ? e.total >= limit * 0.8 : false;
          const seat0 = e.seats[0];
          const seatInfo = room.seats[seat0];
          return (
            <li key={e.key} className={`standing ${leading ? 'leading' : ''} ${e.team !== null ? `team-${e.team === 0 ? 'A' : 'B'}` : ''}`}>
              <span className={`pos p${i + 1}`}>{i + 1}</span>
              {e.team === null && <Avatar id={seatInfo?.userId ?? null} name={view.players[seat0].name} ver={seatInfo?.avatarVer} size={36} bot={view.players[seat0].isBot} />}
              <div className="standing-main">
                <div className="standing-top">
                  <span className="standing-name">{e.label}</span>
                  {leading && <span className="lead-tag">{t('leading')}</span>}
                </div>
                {limit && (
                  <div className={`limit-bar ${danger ? 'danger' : ''}`} aria-hidden>
                    <span style={{ width: `${pct}%` }} />
                  </div>
                )}
                <div className="standing-sub">
                  {limit && (e.total >= limit ? t('overLimit') : t('toLimit', { n: limit - e.total, limit }))}
                </div>
                {last &&
                  e.seats.map((st) => (
                    <div key={st} className="round-line">
                      {e.team !== null && <b>{name(st)} · </b>}
                      <span>{reason(last, st)}</span>
                      {handsOpen && last.hands[st]?.length > 0 && (
                        <span className="round-hand">
                          {last.hands[st].slice(0, 15).map((c) => (
                            <Card key={c.id} card={c} prefs={prefs} className="micro-face" />
                          ))}
                        </span>
                      )}
                    </div>
                  ))}
              </div>
              <div className="standing-score">
                {e.delta !== null && <span className={`delta ${e.delta === 0 ? 'zero' : ''}`}>{e.delta === 0 ? '0' : `+${e.delta}`}</span>}
                <b className="num">{e.total}</b>
              </div>
            </li>
          );
        })}
      </ol>
      {last && last.hands.some((h) => h.length) && (
        <LinkButton onClick={() => setHandsOpen((o) => !o)}>
          {handsOpen ? t('hideCards') : t('showCards')}
        </LinkButton>
      )}
    </div>
  );
}

/** Round-by-round table with running totals under each score. */
export function RoundTable({ view }: { view: GameView }) {
  const { t } = useSession();
  const running = view.players.map(() => 0);
  return (
    <div className="score-table-wrap">
      <table className="score-table">
        <thead>
          <tr>
            <th>#</th>
            {view.players.map((p) => (
              <th key={p.seat}>{p.seat === view.me ? t('you') : p.name}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {view.history.map((r) => (
            <tr key={r.round}>
              <td className="round-no">
                {r.round}
                {r.rami && <span className="rami-dot" title={t('rami')}>R</span>}
              </td>
              {r.scores.map((sc, i) => {
                running[i] += sc;
                const cls = r.winner === i ? 'win' : sc >= 100 ? 'hundred' : sc === 0 ? 'zero' : '';
                return (
                  <td key={i} className={cls}>
                    <span className="cell-score">{r.winner === i ? <Icon name="check" size={15} strokeWidth={3} /> : `+${sc}`}</span>
                    <span className="cell-run num">{running[i]}</span>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
