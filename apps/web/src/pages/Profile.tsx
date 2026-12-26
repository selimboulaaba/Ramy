import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Me, ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';
import { Avatar, Button, EmptyState, FilePicker, LinkButton, Modal, PageHeader, Panel, Pressable, Spinner, TextInput, ZelligeBand, confirmDialog, toast } from '../components/ui';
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
      <PageHeader title={t('profileTitle')} back="/" backLabel={t('back')} />
      <ZelligeBand />

      <section className="panel profile-top">
        <FilePicker accept="image/*" onPick={setCropFile}>
          {(open) => (
            <Pressable className="avatar-edit" onClick={open} aria-label={t('changePhoto')}>
              <Avatar id={user!.id} name={user!.name} ver={user!.avatarVer} size={88} />
              <span className="avatar-badge">
                <Icon name="camera" size={16} />
              </span>
            </Pressable>
          )}
        </FilePicker>
        <div className="stack grow">
          <label className="label" htmlFor="name">{t('name')}</label>
          <div className="row nowrap">
            <TextInput id="name" maxLength={16} value={name} onValue={setName} onKeyDown={(e) => e.key === 'Enter' && name.trim() && name !== user!.name && saveName()} />
            <Button disabled={!name.trim() || name === user!.name} onClick={saveName}>
              {t('save')}
            </Button>
          </div>
          <div className="muted small">{user!.email}</div>
          {user!.avatarVer > 0 && (
            <LinkButton align="left" onClick={removePhoto}>
              {t('removePhoto')}
            </LinkButton>
          )}
        </div>
      </section>

      <Panel title={t('stats')}>
        <div className="stats">
          <div><b>{s.played}</b><span>{t('played')}</span></div>
          <div><b>{s.won}</b><span>{t('won')}</span></div>
          <div><b>{s.roundsWon}</b><span>{t('roundsWon')}</span></div>
          <div><b>{s.ramis}</b><span>{t('ramis')}</span></div>
        </div>
      </Panel>

      <Panel title={t('achievementsTitle')}>
        <AchievementGrid />
      </Panel>

      <Panel title={t('appearance')}>
        <Appearance />
      </Panel>

      <Panel title={t('history')}>
        {games === null && <Spinner />}
        {games?.length === 0 && <EmptyState icon="cards">{t('noGames')}</EmptyState>}
        <ul className="history">
          {games?.map((g) => (
            <li key={g.id}>
              <span className={`result-dot ${g.won ? 'win' : 'loss'}`}>{g.won ? <Icon name="trophy" size={16} /> : null}</span>
              <span className="grow small">{g.players.players.map((p) => `${p.name} ${p.total}`).join(' · ')}</span>
              <span className="muted small num">{new Date(g.finishedAt).toLocaleDateString()}</span>
            </li>
          ))}
        </ul>
      </Panel>

      <Panel title={t('devices')}>
        <Button variant="secondary" icon="phone" onClick={makeLinkCode}>
          {t('linkDevice')}
        </Button>
        <Button
          variant="dangerGhost"
          icon="logout"
          onClick={async () => {
            const ok = await confirmDialog({ title: t('logout'), message: t('logoutConfirm'), confirmLabel: t('logout'), cancelLabel: t('cancel'), tone: 'danger', icon: 'logout' });
            if (!ok) return;
            await logout();
            navigate('/');
          }}
        >
          {t('logout')}
        </Button>
      </Panel>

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
