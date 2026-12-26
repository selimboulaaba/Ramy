import { useSession } from '../lib/session';
import { untilNextDeal, useDaily, useStartDaily } from '../lib/daily';
import { Avatar, Button, EmptyState, PageHeader, Panel, Spinner, ZelligeBand } from '../components/ui';
import { Icon } from '../components/Icon';

export function Daily() {
  const { t, user, prefs } = useSession();
  const { info, failed } = useDaily();
  const { start, busy } = useStartDaily();

  return (
    <div className="page daily">
      <PageHeader title={t('daily')} back="/" backLabel={t('back')} />
      <ZelligeBand />
      <div className="daily-hero">
        <Icon name="calendar" size={30} />
        <div>
          <div className="daily-date">{info ? new Date(`${info.day}T12:00:00`).toLocaleDateString(prefs.lang === 'en' ? 'en-GB' : 'fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }) : '…'}</div>
          <p className="muted small">{t('dailyRules')}</p>
        </div>
      </div>
      {info?.mine ? (
        <div className="daily-mine">
          <span className="daily-rank">#{info.mine.rank}</span>
          <span>{t('dailyDoneRank', { rank: info.mine.rank, n: info.players })}</span>
          <span className="muted small">{t('dailyNext', { time: untilNextDeal() })}</span>
        </div>
      ) : (
        <Button variant="gold" size="lg" icon="play" disabled={busy || (!info && !failed)} onClick={start}>
          {info?.playing ? t('dailyResume') : t('dailyPlay')}
        </Button>
      )}
      <Panel title={t('dailyRanking')} aside={info ? <span className="muted small">{t('dailyPlayers', { n: info.players })}</span> : null}>
        {!info && !failed && <Spinner />}
        {info?.top.length === 0 && <EmptyState icon="calendar">{t('dailyNone')}</EmptyState>}
        <ol className="board">
          {info?.top.map((r) => (
            <li key={r.id} className={r.id === user?.id ? 'me' : ''}>
              <span className={`rank r${r.rank}`}>{r.rank}</span>
              <Avatar id={r.id} name={r.name} ver={r.avatarVer} size={38} />
              <span className="name">
                {r.name}
                {r.rami && <span className="title-badge">{t('rami')}</span>}
              </span>
              <span className="stat">{t('dailyTurns', { n: r.turns })}</span>
              <span className="stat strong">{r.won ? <Icon name="trophy" size={15} /> : r.penalty} <small>{r.won ? '' : t('points')}</small></span>
            </li>
          ))}
        </ol>
      </Panel>
    </div>
  );
}
