import { useEffect, useRef, useState } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { ApiError, api } from '../lib/api';
import { useSession } from '../lib/session';
import { type Person, useFriends } from '../lib/friends';
import { ActionField, Avatar, Button, CountBadge, EmptyState, IconButton, PageHeader, Panel, Spinner, ZelligeBand, confirmDialog, toast } from '../components/ui';
import { Icon } from '../components/Icon';

const friendLink = (code: string) => `${location.origin}/friend/${code}`;

/** Status dot on an avatar: green online, brass while in a game. */
export function PresenceAvatar({ person, online, playing, size = 44 }: { person: Person; online?: boolean; playing?: boolean; size?: number }) {
  return (
    <span className="presence-avatar">
      <Avatar id={person.id} name={person.name} ver={person.avatarVer} size={size} />
      {online !== undefined && <span className={`presence-dot ${playing ? 'playing' : online ? 'on' : ''}`} aria-hidden />}
    </span>
  );
}

export function Friends() {
  const { t } = useSession();
  const { data, failed, reload } = useFriends();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const fail = (e: unknown) => toast(t(e instanceof ApiError ? e.code : 'ERROR'));
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try {
      await fn();
      await reload();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const add = () => {
    run('add', async () => {
      const r = await api<{ friend: Person; already: boolean }>('/api/friends/add', { body: { code } });
      toast(r.already ? t('friendAlready') : t('friendAdded', { name: r.friend.name }), 'ok');
      setCode('');
    });
  };

  const share = () => {
    if (!data) return;
    const text = `${t('friendShareText', { code: data.code })} ${friendLink(data.code)}`;
    if (navigator.share) navigator.share({ title: 'Ramy Tounsi', text, url: friendLink(data.code) }).catch(() => {});
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  const copy = async () => {
    if (!data) return;
    try {
      await navigator.clipboard.writeText(friendLink(data.code));
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast(friendLink(data.code), 'ok');
    }
  };

  const remove = async (p: Person) => {
    const ok = await confirmDialog({ title: t('removeFriend'), message: t('removeFriendConfirm', { name: p.name }), confirmLabel: t('removeFriend'), cancelLabel: t('cancel'), tone: 'danger' });
    if (ok) run(`rm-${p.id}`, () => api(`/api/friends/${p.id}`, { method: 'DELETE' }));
  };

  return (
    <div className="page friends-page">
      <PageHeader title={t('friends')} back="/" backLabel={t('back')} />
      <ZelligeBand />

      {!data && !failed && <Spinner />}
      {failed && !data && (
        <Panel>
          <EmptyState icon="flag" action={<Button variant="secondary" onClick={reload}>{t('retry')}</Button>}>{t('NETWORK')}</EmptyState>
        </Panel>
      )}

      {data && (
        <>
          <section className="friend-code-card">
            <div className="small">{t('myFriendCode')}</div>
            <div className="friend-code num">{data.code}</div>
            <p className="friend-code-hint">{t('friendCodeHint')}</p>
            <div className="row center">
              <Button variant="whatsapp" icon="share" onClick={share}>{t('shareFriendCode')}</Button>
              <Button variant="ghost" icon={copied ? 'check' : 'link'} onClick={copy}>{copied ? t('copied') : t('copyLink')}</Button>
            </div>
          </section>

          <ActionField
            code="small"
            placeholder={t('addFriendLabel')}
            value={code}
            maxLength={6}
            autoCapitalize="characters"
            onValue={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
            canSubmit={code.length === 6}
            busy={busy === 'add'}
            onSubmit={add}
            actionLabel={t('addFriend')}
            actionIcon="plus"
          />

          {data.incoming.length > 0 && (
            <Panel title={<>{t('friendRequests')} <CountBadge value={data.incoming.length} /></>}>
              <ul className="people">
                {data.incoming.map((p) => (
                  <li key={p.id}>
                    <PresenceAvatar person={p} />
                    <span className="person-name grow">{p.name}</span>
                    <Button size="sm" variant="ghost" disabled={!!busy} loading={busy === `no-${p.id}`} onClick={() => run(`no-${p.id}`, () => api(`/api/friends/${p.id}`, { method: 'DELETE' }))}>
                      {t('decline')}
                    </Button>
                    <Button size="sm" icon="check" disabled={!!busy} loading={busy === `ok-${p.id}`} onClick={() => run(`ok-${p.id}`, () => api(`/api/friends/${p.id}/accept`, { method: 'POST' }))}>
                      {t('accept')}
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}

          <Panel title={<>{t('friends')} <CountBadge value={data.friends.length} tone="muted" /></>}>
            {data.friends.length === 0 && data.outgoing.length === 0 && <EmptyState icon="users">{t('noFriends')}</EmptyState>}
            <ul className="people">
              {data.friends.map((f) => (
                <li key={f.id}>
                  <PresenceAvatar person={f} online={f.online} playing={f.playing} />
                  <span className="person-main grow">
                    <span className="person-name">{f.name}</span>
                    <span className={`person-status ${f.playing ? 'playing' : f.online ? 'on' : ''}`}>
                      {f.playing ? t('friendPlaying') : f.online ? t('friendOnline') : t('friendOffline')}
                    </span>
                  </span>
                  <IconButton icon="close" size={18} variant="plain" disabled={!!busy} label={t('removeFriend')} onClick={() => remove(f)} />
                </li>
              ))}
              {data.outgoing.map((p) => (
                <li key={p.id} className="pending">
                  <PresenceAvatar person={p} />
                  <span className="person-main grow">
                    <span className="person-name">{p.name}</span>
                    <span className="person-status">{t('pendingSent')}</span>
                  </span>
                  <Button size="sm" variant="ghost" disabled={!!busy} loading={busy === `rm-${p.id}`} onClick={() => run(`rm-${p.id}`, () => api(`/api/friends/${p.id}`, { method: 'DELETE' }))}>
                    {t('cancel')}
                  </Button>
                </li>
              ))}
            </ul>
          </Panel>

          {data.suggestions.length > 0 && (
            <Panel title={t('playedWith')}>
              <ul className="people">
                {data.suggestions.map((p) => (
                  <li key={p.id}>
                    <PresenceAvatar person={p} />
                    <span className="person-name grow">{p.name}</span>
                    <Button size="sm" variant="secondary" icon="plus" disabled={!!busy} loading={busy === `req-${p.id}`} onClick={() => run(`req-${p.id}`, async () => {
                      await api('/api/friends/request', { body: { userId: p.id } });
                      toast(t('requestSent'), 'ok');
                    })}>
                      {t('sendRequest')}
                    </Button>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </>
      )}
    </div>
  );
}

/** Opened from a shared friend link: add the friend, then show the list. */
export function AddFriendLink() {
  const { code = '' } = useParams();
  const { t } = useSession();
  const [done, setDone] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    api<{ friend: Person; already: boolean }>('/api/friends/add', { body: { code } })
      .then((r) => toast(r.already ? t('friendAlready') : t('friendAdded', { name: r.friend.name }), 'ok'))
      .catch((e) => toast(t(e instanceof ApiError ? e.code : 'ERROR')))
      .finally(() => setDone(true));
  }, [code, t]);
  if (done) return <Navigate to="/friends" replace />;
  return (
    <div className="splash">
      <Spinner light />
    </div>
  );
}
