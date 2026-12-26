import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { GameSettings } from '@ramy/engine';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { createRoom } from '../lib/rooms';
import { Avatar, Button, EmptyState, IconButton, PageHeader, Pressable, Spinner, ZelligeBand, toast } from '../components/ui';
import { Icon } from '../components/Icon';

interface PublicTable {
  code: string;
  status: 'lobby' | 'playing';
  host: string;
  settings: GameSettings;
  players: { userId: string | null; name: string; avatarVer: number; isBot: boolean }[];
  open: number;
}

/** Public rooms anyone can join; "Play now" picks the best one or opens a new public table. */
export function Tables() {
  const { t, socket, prefs } = useSession();
  const navigate = useNavigate();
  const [tables, setTables] = useState<PublicTable[] | null>(null);

  const load = useCallback(() => {
    api<{ tables: PublicTable[] }>('/api/tables')
      .then((r) => setTables(r.tables))
      .catch(() => setTables((x) => x ?? []));
  }, []);
  useEffect(() => {
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [load]);

  const openTable = async () => {
    const code = await createRoom(socket, { maxPlayers: 4, botLevel: prefs.botLevel, isPublic: true });
    if (code) navigate(`/room/${code}`);
    else toast(t('NETWORK'));
  };
  // the server lists waiting rooms first, then the busiest games
  const playNow = () => (tables?.length ? navigate(`/room/${tables[0].code}`) : openTable());

  return (
    <div className="page tables">
      <PageHeader title={t('openTables')} back="/" backLabel={t('back')} actions={<IconButton variant="soft" icon="refresh" label="refresh" onClick={load} />} />
      <ZelligeBand />
      <p className="muted small">{t('openTablesHint')}</p>
      <div className="row stretch">
        <Button variant="gold" size="lg" icon="play" onClick={playNow}>{t('playNow')}</Button>
        <Button variant="secondary" size="lg" icon="globe" onClick={openTable}>{t('openPublicTable')}</Button>
      </div>
      {tables === null ? (
        <Spinner />
      ) : tables.length === 0 ? (
        <EmptyState icon="globe">{t('noTables')}</EmptyState>
      ) : (
        <ul className="table-list">
          {tables.map((tb) => (
            <li key={tb.code}>
              <Pressable className="table-row" onClick={() => navigate(`/room/${tb.code}`)}>
                <div className="table-row-head">
                  <span className={`table-status ${tb.status}`}>{tb.status === 'lobby' ? t('tableWaiting') : t('tableInGame')}</span>
                  <span className="table-rules">
                    {tb.settings.openingPoints} · {tb.settings.endMode === 'points' ? t('limit', { n: tb.settings.targetPoints }) : t('rounds') + ' ' + tb.settings.rounds}
                    {tb.settings.teams && ` · ${t('teams')}`}
                    {tb.settings.turnSeconds > 0 && <> · <Icon name="timer" size={12} /> {tb.settings.turnSeconds}s</>}
                  </span>
                </div>
                <div className="table-row-seats">
                  {Array.from({ length: tb.settings.maxPlayers }, (_, i) => {
                    const p = tb.players[i];
                    return p && !p.isBot ? (
                      <span key={i} className="table-seat"><Avatar id={p.userId} name={p.name} ver={p.avatarVer} size={34} /><span>{p.name}</span></span>
                    ) : (
                      <span key={i} className="table-seat free"><span className="seat-ring">{p ? <Icon name="robot" size={16} /> : <Icon name="plus" size={16} />}</span><span>{t('takeSeat')}</span></span>
                    );
                  })}
                </div>
                <span className="table-open">{t('seatsOpen', { n: tb.open })} <Icon name="chevron" size={16} /></span>
              </Pressable>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
