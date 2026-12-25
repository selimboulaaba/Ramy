import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useSession } from '../lib/session';
import { Avatar, Modal, Segmented, ZelligeBand, toast } from '../components/ui';
import { Rules } from './Rules';
import { Icon } from '../components/Icon';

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

  return (
    <div className="page home">
      <header className="home-head">
        <Link to="/profile" className="me-chip">
          <Avatar id={user!.id} name={user!.name} ver={user!.avatarVer} size={48} />
          <div>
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

      <div className="home-title">
        <h1 className="brand">Ramy Tounsi</h1>
        <ZelligeBand />
      </div>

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
            value={code}
            maxLength={4}
            autoCapitalize="characters"
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
          />
          <button className="btn secondary" disabled={code.length !== 4}>
            <Icon name="join" /> {t('join')}
          </button>
        </form>

        <div className="practice">
          <button className="btn ghost big" onClick={() => create(true)}>
            <Icon name="robot" /> {t('quickGame')}
          </button>
          <Segmented
            value={prefs.botLevel}
            onChange={(v) => updatePrefs({ botLevel: v })}
            options={[
              { value: 'easy', label: t('levelEasy') },
              { value: 'medium', label: t('levelMedium') },
              { value: 'hard', label: t('levelHard') },
            ]}
          />
        </div>

        <div className="home-grid">
          <Link to="/leaderboard" className="tile">
            <span className="tile-ico"><Icon name="trophy" size={26} /></span>
            {t('leaderboard')}
          </Link>
          <Link to="/profile" className="tile">
            <span className="tile-ico"><Icon name="palette" size={26} /></span>
            {t('profile')}
          </Link>
          <button className="tile" onClick={() => setRules(true)}>
            <span className="tile-ico"><Icon name="book" size={26} /></span>
            {t('howToPlay')}
          </button>
          {showInstall && (
            <button className="tile" onClick={install}>
              <span className="tile-ico"><Icon name="download" size={26} /></span>
              {t('install')}
            </button>
          )}
        </div>
      </div>

      {rules && (
        <Modal onClose={() => setRules(false)} className="wide">
          <Rules />
        </Modal>
      )}
      {iosHint && (
        <Modal onClose={() => setIosHint(false)}>
          <p className="center big-text"><Icon name="share" size={40} /></p>
          <p className="center">{t('installIos')}</p>
        </Modal>
      )}
    </div>
  );
}
