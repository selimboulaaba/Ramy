import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { DEFAULT_SETTINGS, type GameSettings } from '@ramy/engine';
import { SessionOverride, cachedMe, useSession } from '../lib/session';
import { LocalGame, savedSolo } from '../lib/localGame';
import { DEFAULT_PREFS } from '../lib/themes';
import { translator } from '../lib/i18n';
import type { Me } from '../lib/api';
import { Button, PageHeader, Panel, ZelligeBand } from '../components/ui';
import { SettingsForm } from '../components/SettingsForm';
import { Icon } from '../components/Icon';
import { Table } from './Table';
import type { VoiceApi } from './Room';

const NO_VOICE = { snap: { joined: false, muted: false, speaking: [], peers: [] }, join() {}, leave() {}, setMuted() {} } as unknown as VoiceApi;

/**
 * Solo against bots, played entirely on this phone. Works before the server wakes up and with no network at all,
 * using the last signed-in profile (name, avatar, table style) when there is no live session.
 */
export function Solo({ onExit }: { onExit?: () => void }) {
  const session = useSession();
  const navigate = useNavigate();
  const exit = onExit ?? (() => navigate('/'));

  const user: Me = useMemo(() => {
    const me = session.user ?? cachedMe();
    return me ?? { id: 'me', email: '', name: 'Enti', prefs: {}, avatarVer: 0, stats: { played: 0, won: 0, roundsWon: 0, ramis: 0 } };
  }, [session.user]);
  const prefs = session.user ? session.prefs : { ...DEFAULT_PREFS, ...user.prefs };
  const t = useMemo(() => (session.user ? session.t : translator(prefs.lang)), [session.user, session.t, prefs.lang]);

  const [saved] = useState(savedSolo);
  const [settings, setSettings] = useState<GameSettings>({ ...DEFAULT_SETTINGS, maxPlayers: 4, turnSeconds: 0, botLevel: prefs.botLevel });
  const [game, setGame] = useState<LocalGame | null>(null);
  useEffect(() => () => game?.destroy(), [game]);

  const profile = { id: user.id, name: user.name, avatarVer: user.avatarVer };
  const start = () => setGame(new LocalGame(profile, { settings }));
  const resume = () => saved && setGame(new LocalGame(profile, { state: saved.state }));

  const override = { user, prefs, t, ...(game ? { socket: game.socket } : {}) };
  return (
    <SessionOverride value={override}>
      {game ? <SoloTable game={game} onLeave={exit} /> : (
        <div className="page solo-setup">
          <PageHeader title={t('soloTitle')} back={exit} backLabel={t('back')} />
          <ZelligeBand />
          <p className="solo-badge"><Icon name="wifiOff" size={16} /> {t('soloHint')}</p>
          {saved && (
            <Button variant="gold" size="lg" icon="play" onClick={resume}>
              {t('soloResume')}
            </Button>
          )}
          <Panel title={t('settings')}>
            <SettingsForm settings={settings} editable seated={2} hide={['timer', 'teams']} onChange={(p) => setSettings((s) => ({ ...s, ...p }))} />
          </Panel>
          <Button size="lg" icon="cards" onClick={start}>
            {saved ? t('soloNew') : t('soloDeal')}
          </Button>
        </div>
      )}
    </SessionOverride>
  );
}

function SoloTable({ game, onLeave }: { game: LocalGame; onLeave: () => void }) {
  const { room, view } = useSyncExternalStore(
    (fn) => game.subscribe(fn),
    () => game.snapshot,
  );
  return <Table room={room} view={view} chat={[]} reactions={[]} voice={NO_VOICE} onLeave={onLeave} offline />;
}
