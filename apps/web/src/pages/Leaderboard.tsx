import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { Avatar, EmptyState, PageHeader, Segmented, Spinner, ZelligeBand } from '../components/ui';
import { Icon } from '../components/Icon';

interface Row {
  id: string;
  name: string;
  avatarVer: number;
  played: number;
  won: number;
  ramis: number;
  points?: number;
  rating?: number;
  ratedGames?: number;
}

export function Leaderboard() {
  const { t, user } = useSession();
  const [period, setPeriod] = useState<'week' | 'rating' | 'all'>('week');
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    setRows(null);
    api<{ players: Row[] }>(`/api/leaderboard${period === 'all' ? '' : `?period=${period}`}`)
      .then((r) => setRows(r.players))
      .catch(() => setRows([]));
  }, [period]);

  return (
    <div className="page">
      <PageHeader title={t('leaderboard')} back="/" backLabel={t('back')} />
      <ZelligeBand />
      <Segmented
        value={period}
        onChange={setPeriod}
        options={[
          { value: 'week', label: t('thisWeek') },
          { value: 'rating', label: t('rating') },
          { value: 'all', label: t('allTime') },
        ]}
      />
      {period === 'week' && <p className="muted small league-hint">{t('leagueHint')}</p>}
      {period === 'rating' && <p className="muted small league-hint">{t('ratingHint')}</p>}
      <div className="panel">
        {rows === null && <Spinner />}
        {rows?.length === 0 && <EmptyState icon="trophy">{t('noGames')}</EmptyState>}
        <ol className="board">
          {rows?.map((r, i) => (
            <li key={r.id} className={`${r.id === user?.id ? 'me' : ''} ${i === 0 && period === 'week' ? 'bey' : ''}`}>
              <span className={`rank r${i + 1}`}>{i + 1}</span>
              <Avatar id={r.id} name={r.name} ver={r.avatarVer} size={38} />
              <span className="name">
                {r.name}
                {i === 0 && period === 'week' && (
                  <span className="title-badge"><Icon name="crown" size={12} /> {t('bey')}</span>
                )}
              </span>
              {period === 'week' ? (
                <>
                  <span className="stat" title={t('won')}><Icon name="trophy" size={14} /> {r.won}</span>
                  <span className="stat strong">{r.points} <small>{t('leaguePts')}</small></span>
                </>
              ) : period === 'rating' ? (
                <>
                  <span className="stat">{t('ratedGames', { n: r.ratedGames ?? 0 })}</span>
                  <span className="stat strong"><Icon name="star" size={14} /> {r.rating}</span>
                </>
              ) : (
                <>
                  <span className="stat" title={t('won')}><Icon name="trophy" size={14} /> {r.won}</span>
                  <span className="stat" title={t('winRate')}>{Math.round((100 * r.won) / Math.max(1, r.played))}%</span>
                  <span className="stat" title={t('ramis')}>R {r.ramis}</span>
                </>
              )}
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
