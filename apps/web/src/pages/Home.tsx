import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '../lib/session';
import type { Card as CardT } from '@ramy/engine';
import { Avatar, Modal, ZelligeBand, toast } from '../components/ui';
import { Rules } from './Rules';
import { Icon, type IconName } from '../components/Icon';
import { Card, CardBack } from '../components/Card';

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

const isStandalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as any).standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);

export function Home() {
  const { user, t, socket, activeRoom, refresh, prefs, updatePrefs } = useSession();
  const darkNow = prefs.mode === 'dark' || (prefs.mode === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const navigate = useNavigate();
  const [code, setCode] = useState('');
  const [rules, setRules] = useState(false);
  const [iosHint, setIosHint] = useState(false);
  const [, force] = useState(0);

  useEffect(() => {
    refresh().catch(() => {});
    const h = () => force((x) => x + 1);
    window.addEventListener('beforeinstallprompt', h);
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, [refresh]);

  const create = async (quick = false) => {
    if (!socket) return toast(t('NETWORK'));
    // right after login the live connection may still be opening: wait for it instead of failing
    if (!socket.connected) {
      const ok = await new Promise<boolean>((resolve) => {
        const timer = setTimeout(() => resolve(false), 8000);
        socket.once('connect', () => {
          clearTimeout(timer);
          resolve(true);
        });
      });
      if (!ok) return toast(t('NETWORK'));
    }
    const settings = quick ? { maxPlayers: 4, turnSeconds: 0, botLevel: prefs.botLevel } : {};
    socket.emit('room:create', settings, (r: { code: string }) => navigate(`/room/${r.code}${quick ? '?quick=1' : ''}`));
  };

  const join = (e: FormEvent) => {
    e.preventDefault();
    if (code.length === 4) navigate(`/room/${code}`);
  };

  const install = async () => {
    if (deferredInstall) {
      await deferredInstall.prompt();
      deferredInstall = null;
      force((x) => x + 1);
    } else setIosHint(true);
  };

  const showInstall = !isStandalone() && (deferredInstall || isIos());

  const menu: { icon: IconName; label: string; to?: string; onClick?: () => void }[] = [
    { icon: 'trophy', label: t('leaderboard'), to: '/leaderboard' },
    { icon: 'palette', label: t('profile'), to: '/profile' },
    { icon: 'book', label: t('howToPlay'), onClick: () => setRules(true) },
    ...(showInstall ? [{ icon: 'download' as const, label: t('install'), onClick: install }] : []),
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
            </div>
          </div>
        </Link>
        <button className="icon-btn soft" onClick={() => updatePrefs({ mode: darkNow ? 'light' : 'dark' })} aria-label={darkNow ? t('themeLight') : t('themeDark')}>
          <Icon name={darkNow ? 'sun' : 'moon'} />
        </button>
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
          <button className="btn gold big pulse" onClick={() => navigate(`/room/${activeRoom}`)}>
            <Icon name="play" /> {t('resume')} · {activeRoom}
          </button>
        )}
        <button className="btn primary big" onClick={() => create()}>
          <Icon name="plus" /> {t('createRoom')}
        </button>

        <form className="join-form" onSubmit={join}>
          <input
            className="input code-input small"
            placeholder={t('roomCode')}
            aria-label={t('roomCode')}
            value={code}
            maxLength={4}
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
          />
          <button className="btn primary" disabled={code.length !== 4}>
            <Icon name="join" /> {t('join')}
          </button>
        </form>

        <button className="btn secondary big" onClick={() => create(true)}>
          <Icon name="robot" /> {t('quickGame')}
        </button>
      </div>

      <nav className="home-menu" aria-label="menu">
        {menu.map((m) => {
          const inner = (
            <>
              <span className="menu-ico"><Icon name={m.icon} size={22} /></span>
              <span className="grow">{m.label}</span>
              <Icon name="chevron" size={18} className="icon menu-chev" />
            </>
          );
          return m.to ? (
            <Link key={m.label} to={m.to} className="menu-row">{inner}</Link>
          ) : (
            <button key={m.label} className="menu-row" onClick={m.onClick}>{inner}</button>
          );
        })}
      </nav>

      {rules && (
        <Modal onClose={() => setRules(false)} className="wide" title={t('howToPlay')}>
          <Rules />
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
