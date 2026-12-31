import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '../lib/session';
import type { Card as CardT } from '@ramy/engine';
import { ActionField, Avatar, Button, IconButton, MenuList, type MenuItem, Modal, Pressable, ZelligeBand, toast } from '../components/ui';
import { Rules } from './Rules';
import { Icon } from '../components/Icon';
import { Card, CardBack } from '../components/Card';
import { useFriends } from '../lib/friends';
import { createRoom } from '../lib/rooms';
import { savedSolo } from '../lib/localGame';
import { untilNextDeal, useDaily, useStartDaily } from '../lib/daily';

/** The little fan in the hero: a back, the ace of hearts and the joker. */
const HERO_FAN: CardT[] = [
  { id: 'h1', deck: 0, suit: 'H', rank: 1 },
  { id: 'h2', deck: 1, suit: null, rank: 0 },
];

type InstallEvent = Event & { prompt: () => Promise<void> };
let deferredInstall: InstallEvent | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredInstall = e as InstallEvent;
});
window.addEventListener('appinstalled', () => {
  deferredInstall = null;
});

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export function Home() {
  const { user, t, socket, activeRoom, refresh, prefs, updatePrefs } = useSession();
  const darkNow = prefs.mode === 'dark' || (prefs.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [rules, setRules] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const [creating, setCreating] = useState(false);
  const { info: daily } = useDaily();
  const { start: playDaily, busy: dailyBusy } = useStartDaily();
  const soloSaved = !!savedSolo();
  const [, force] = useState(0);
  const { data: friends } = useFriends();

  useEffect(() => {
    refresh().catch(() => {});
    const h = () => force((x) => x + 1);
    window.addEventListener('beforeinstallprompt', h);
    window.addEventListener('appinstalled', h);
    return () => {
      window.removeEventListener('beforeinstallprompt', h);
      window.removeEventListener('appinstalled', h);
    };
  }, [refresh]);

  const create = async (isPublic: boolean) => {
    setCreating(false);
    const code = await createRoom(socket, { isPublic });
    if (code) navigate(`/room/${code}`);
    else toast(t('NETWORK'));
  };

  const join = () => navigate(`/room/${code}`);

  const install = async () => {
    if (deferredInstall) {
      await deferredInstall.prompt();
      deferredInstall = null;
      force((x) => x + 1);
    } else setIosHint(true);
  };

  const showInstall = !isStandalone() && (deferredInstall || isIos());

  const menu: MenuItem[] = [
    { icon: 'users', label: t('friends'), to: '/friends', badge: friends?.incoming.length },
    { icon: 'trophy', label: t('leaderboard'), to: '/leaderboard' },
    { icon: 'palette', label: t('profile'), to: '/profile' },
    { icon: 'book', label: t('howToPlay'), onClick: () => setRules(true) },
  ];

  return (
    <div className="page home">
      <header className="home-head">
        <Link to="/profile" className="me-chip">
          <Avatar id={user!.id} name={user!.name} ver={user!.avatarVer} size={44} />
          <div className="me-text">
            <div className="hello">{t('hello', { name: user!.name })}</div>
            <div className="me-stats">
              <span title={t('won')}><Icon name="trophy" size={14} /> <b className="num">{user!.stats.won}</b></span>
              <span title={t('played')}><Icon name="cards" size={14} /> <b className="num">{user!.stats.played}</b></span>
              {!!user!.stats.ratedGames && <span title={t('rating')}><Icon name="star" size={14} /> <b className="num">{user!.stats.rating}</b></span>}
            </div>
          </div>
        </Link>
        <IconButton variant="soft" icon={darkNow ? 'sun' : 'moon'} label={darkNow ? t('themeLight') : t('themeDark')} onClick={() => updatePrefs({ mode: darkNow ? 'light' : 'dark' })} />
      </header>

      <section className="home-hero">
        <div className="hero-fan" aria-hidden>
          <CardBack deck={0} prefs={prefs} className="fan-0" />
          <Card card={HERO_FAN[0]} prefs={prefs} className="fan-1" />
          <Card card={HERO_FAN[1]} prefs={prefs} className="fan-2" />
        </div>
        <h1 className="brand">Ramy Tounsi</h1>
        <p className="hero-tag">{t('tagline')}</p>
        <ZelligeBand />
      </section>

      <div className="home-actions">
        {activeRoom && (
          <Button variant="gold" size="lg" icon="play" className="pulse" onClick={() => navigate(`/room/${activeRoom}`)}>
            {t('resume')} · {activeRoom}
          </Button>
        )}
        <Button size="lg" icon="plus" onClick={() => setCreating(true)}>
          {t('createRoom')}
        </Button>

        <ActionField
          code="small"
          placeholder={t('roomCode')}
          value={code}
          maxLength={4}
          autoCapitalize="characters"
          onValue={(v) => setCode(v.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
          canSubmit={code.length === 4}
          onSubmit={join}
          actionLabel={t('join')}
          actionIcon="join"
        />

        <div className="home-tiles">
          <Pressable className="home-tile" onClick={() => navigate('/tables')}>
            <Icon name="globe" size={26} />
            <b>{t('openTables')}</b>
            <span>{t('playNow')}</span>
          </Pressable>
          <Pressable className="home-tile" onClick={() => navigate('/solo')}>
            <Icon name="robot" size={26} />
            <b>{t('solo')}</b>
            <span>{soloSaved ? t('soloResume') : t('soloHint')}</span>
          </Pressable>
        </div>

        <div className="daily-card">
          <Pressable className="daily-card-main" onClick={() => navigate('/daily')}>
            <span className="daily-ico"><Icon name="calendar" size={24} /></span>
            <span className="grow">
              <b>{t('daily')}</b>
              <span className="muted small">
                {daily?.mine ? t('dailyDoneRank', { rank: daily.mine.rank, n: daily.players }) : daily?.players ? t('dailyPlayers', { n: daily.players }) : t('dailyHint')}
              </span>
            </span>
            <Icon name="chevron" size={18} />
          </Pressable>
          {daily && !daily.mine && (
            <Button variant="gold" size="sm" icon="play" disabled={dailyBusy} onClick={playDaily}>
              {daily.playing ? t('dailyResume') : t('dailyPlay')}
            </Button>
          )}
          {daily?.mine && <span className="daily-next muted small">{t('dailyNext', { time: untilNextDeal() })}</span>}
        </div>
      </div>

      {showInstall && (
        <Pressable className="install-card" onClick={install}>
          <img src="/pwa-192x192.png" alt="" className="install-icon" />
          <span className="grow">
            <b>{t('install')}</b>
            <span>{t('installSub')}</span>
          </span>
          <span className="install-go"><Icon name="download" size={20} strokeWidth={2.3} /></span>
        </Pressable>
      )}

      <MenuList items={menu} label="menu" />

      {rules && (
        <Modal onClose={() => setRules(false)} className="wide" title={t('howToPlay')}>
          <Rules />
        </Modal>
      )}
      {creating && (
        <Modal onClose={() => setCreating(false)} title={t('newRoom')}>
          <p className="muted small center">{t('whoCanJoin')}</p>
          <div className="visibility-choice">
            <Pressable className="vis-option" onClick={() => create(false)}>
              <Icon name="lock" size={28} />
              <b>{t('roomPrivate')}</b>
              <span>{t('roomPrivateHint')}</span>
            </Pressable>
            <Pressable className="vis-option" onClick={() => create(true)}>
              <Icon name="globe" size={28} />
              <b>{t('roomPublic')}</b>
              <span>{t('roomPublicHint')}</span>
            </Pressable>
          </div>
        </Modal>
      )}
      {iosHint && (
        <Modal onClose={() => setIosHint(false)} title={t('install')}>
          <p className="center big-text"><Icon name="share" size={40} /></p>
          <p className="center">{t('installIos')}</p>
        </Modal>
      )}
    </div>
  );
}
