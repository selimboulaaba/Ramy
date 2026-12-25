import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { type Me, ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';
import { Avatar, Modal, ZelligeBand, toast } from '../components/ui';
import { Appearance } from '../components/Appearance';
import { Icon } from '../components/Icon';
import { AchievementGrid } from '../components/Achievements';
import { AvatarCropper } from '../components/AvatarCropper';

interface GameRow {
  id: string;
  finishedAt: string;
  won: boolean;
  total: number;
  rounds: number;
  players: { players: { name: string; total: number; isBot: boolean }[] };
}

export function Profile() {
  const { user, t, setUser, logout } = useSession();
  const navigate = useNavigate();
  const [name, setName] = useState(user!.name);
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [games, setGames] = useState<GameRow[] | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [cropFile, setCropFile] = useState<File | null>(null);

  useEffect(() => {
    api<{ games: GameRow[] }>('/api/me/games').then((r) => setGames(r.games)).catch(() => setGames([]));
  }, []);

  const fail = (e: unknown) => toast(t(e instanceof ApiError ? e.code : 'ERROR'));

  const saveName = async () => {
    try {
      const r = await api<{ user: Me }>('/api/me', { method: 'PATCH', body: { name } });
      setUser(r.user);
      toast(t('saved'), 'ok');
    } catch (e) {
      fail(e);
    }
  };

  const onFile = (f: File | undefined) => {
    if (f) setCropFile(f);
    if (fileRef.current) fileRef.current.value = '';
  };

  const uploadAvatar = async (dataUrl: string) => {
    try {
      const r = await api<{ user: Me }>('/api/me/avatar', { method: 'PUT', body: { dataUrl } });
      setUser(r.user);
      setCropFile(null);
      toast(t('saved'), 'ok');
    } catch (e) {
      fail(e);
    }
  };

  const removePhoto = async () => {
    const r = await api<{ user: Me }>('/api/me/avatar', { method: 'DELETE' });
    setUser(r.user);
  };

  const makeLinkCode = async () => {
    try {
      const r = await api<{ code: string }>('/api/auth/link-code', { method: 'POST' });
      setLinkCode(r.code);
    } catch (e) {
      fail(e);
    }
  };

  const s = user!.stats;

  return (
    <div className="page profile">
      <header className="page-head">
        <Link to="/" className="back" aria-label={t('back')}>
          <Icon name="back" />
        </Link>
        <h2>{t('profileTitle')}</h2>
      </header>
      <ZelligeBand />

      <section className="panel profile-top">
        <button className="avatar-edit" onClick={() => fileRef.current?.click()} aria-label={t('changePhoto')}>
          <Avatar id={user!.id} name={user!.name} ver={user!.avatarVer} size={88} />
          <span className="avatar-badge">
            <Icon name="camera" size={16} />
          </span>
        </button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => onFile(e.target.files?.[0])} />
        <div className="stack grow">
          <label className="label" htmlFor="name">{t('name')}</label>
          <div className="row nowrap">
            <input id="name" className="input" maxLength={16} value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" disabled={!name.trim() || name === user!.name} onClick={saveName}>
              {t('save')}
            </button>
          </div>
          <div className="muted small">{user!.email}</div>
          {user!.avatarVer > 0 && (
            <button className="link-btn left" onClick={removePhoto}>
              {t('removePhoto')}
            </button>
          )}
        </div>
      </section>

      <section className="panel">
        <h3>{t('stats')}</h3>
        <div className="stats">
          <div><b>{s.played}</b><span>{t('played')}</span></div>
          <div><b>{s.won}</b><span>{t('won')}</span></div>
          <div><b>{s.roundsWon}</b><span>{t('roundsWon')}</span></div>
          <div><b>{s.ramis}</b><span>{t('ramis')}</span></div>
        </div>
      </section>

      <section className="panel">
        <h3>{t('achievementsTitle')}</h3>
        <AchievementGrid />
      </section>

      <section className="panel">
        <h3>{t('appearance')}</h3>
        <Appearance />
      </section>

      <section className="panel">
        <h3>{t('history')}</h3>
        {games?.length === 0 && <p className="muted">{t('noGames')}</p>}
        <ul className="history">
          {games?.map((g) => (
            <li key={g.id}>
              <span className={`result-dot ${g.won ? 'win' : 'loss'}`}>{g.won ? <Icon name="trophy" size={16} /> : null}</span>
              <span className="grow small">{g.players.players.map((p) => `${p.name} ${p.total}`).join(' · ')}</span>
              <span className="muted small num">{new Date(g.finishedAt).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="panel">
        <h3>{t('devices')}</h3>
        <button className="btn secondary" onClick={makeLinkCode}>
          <Icon name="phone" /> {t('linkDevice')}
        </button>
        <button
          className="btn danger ghost"
          onClick={async () => {
            await logout();
            navigate('/');
          }}
        >
          <Icon name="logout" /> {t('logout')}
        </button>
      </section>

      {cropFile && <AvatarCropper file={cropFile} onCancel={() => setCropFile(null)} onSave={uploadAvatar} />}

      {linkCode && (
        <Modal onClose={() => setLinkCode(null)} title={t('linkDevice')}>
          <p className="center">{t('linkDeviceHint')}</p>
          <p className="link-code">{linkCode}</p>
          <p className="muted small center">10 min</p>
        </Modal>
      )}
    </div>
  );
}
