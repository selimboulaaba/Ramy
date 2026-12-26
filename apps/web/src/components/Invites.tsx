import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useSession } from '../lib/session';
import { useFriends } from '../lib/friends';
import { buzz, sfx } from '../lib/sound';
import { PresenceAvatar } from '../pages/Friends';
import { Avatar, Button, EmptyState, Modal, Spinner, toast } from './ui';
import { Icon } from './Icon';

/** Lobby sheet: one tap sends a friend a live invite + push notification to this room. */
export function InviteFriends({ roomCode, seatedIds, onClose }: { roomCode: string; seatedIds: string[]; onClose: () => void }) {
  const { t, socket } = useSession();
  const { data, failed } = useFriends();
  const [sent, setSent] = useState<Set<string>>(new Set());

  const invite = (id: string) => {
    socket?.emit('room:invite', id, (r: { error?: string | null }) => {
      if (r?.error) return toast(t(r.error));
      setSent((s) => new Set(s).add(id));
    });
  };

  return (
    <Modal onClose={onClose} title={t('inviteFriends')}>
      <p className="muted small invite-hint">{t('inviteHint')}</p>
      {!data && !failed && <Spinner />}
      {failed && !data && <p className="muted center">{t('NETWORK')}</p>}
      {data && data.friends.length === 0 && (
        <EmptyState icon="users">{t('inviteNoFriends')}</EmptyState>
      )}
      {data && data.friends.length > 0 && (
        <ul className="people">
          {data.friends.map((f) => {
            const here = seatedIds.includes(f.id);
            const done = sent.has(f.id);
            return (
              <li key={f.id}>
                <PresenceAvatar person={f} online={f.online} playing={f.playing} />
                <span className="person-main grow">
                  <span className="person-name">{f.name}</span>
                  <span className={`person-status ${f.playing ? 'playing' : f.online ? 'on' : ''}`}>
                    {f.playing ? t('friendPlaying') : f.online ? t('friendOnline') : t('friendOffline')}
                  </span>
                </span>
                {here ? (
                  <span className="person-status on"><Icon name="check" size={16} /></span>
                ) : (
                  <Button size="sm" variant={done ? 'ghost' : 'primary'} icon={done ? 'check' : undefined} disabled={done} onClick={() => invite(f.id)}>
                    {done ? t('invited') : t('invite')}
                  </Button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Link to="/friends" className="link-btn invite-manage" onClick={onClose} state={{ from: `/room/${roomCode}` }}>
        {t('manageFriends')}
      </Link>
    </Modal>
  );
}

interface InviteMsg {
  code: string;
  from: { id: string; name: string; avatarVer: number };
}

/** Live banner for room invites, plus toasts for friend requests. Mounted once for the whole app. */
export function InviteBanner() {
  const { socket, t, prefs } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [invite, setInvite] = useState<InviteMsg | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onInvite = (m: InviteMsg) => {
      // already sitting in that room: nothing to do
      if (location.pathname === `/room/${m.code}`) return;
      setInvite(m);
      sfx.nudge();
      if (prefs.vibrate) buzz([80, 40, 80]);
    };
    const onRequest = ({ name }: { name: string }) => toast(t('friendRequestFrom', { name }), 'ok');
    const onNew = ({ name }: { name: string }) => toast(t('friendNewToast', { name }), 'ok');
    socket.on('invite', onInvite);
    socket.on('friend:request', onRequest);
    socket.on('friend:new', onNew);
    return () => {
      socket.off('invite', onInvite);
      socket.off('friend:request', onRequest);
      socket.off('friend:new', onNew);
    };
  }, [socket, t, prefs.vibrate, location.pathname]);

  // an unanswered invite fades after a while
  useEffect(() => {
    if (!invite) return;
    const id = setTimeout(() => setInvite(null), 30_000);
    return () => clearTimeout(id);
  }, [invite]);

  if (!invite) return null;
  return (
    <div className="invite-banner" role="alertdialog" aria-label={t('inviteFrom', { name: invite.from.name })}>
      <Avatar id={invite.from.id} name={invite.from.name} ver={invite.from.avatarVer} size={44} />
      <div className="grow invite-text">
        <b>{t('inviteFrom', { name: invite.from.name })}</b>
        <span className="num">{t('roomCode')} · {invite.code}</span>
      </div>
      <div className="invite-actions">
        <Button size="sm" variant="ghost" onClick={() => setInvite(null)}>{t('later')}</Button>
        <Button
          size="sm"
          variant="gold"
          icon="join"
          onClick={() => {
            const code = invite.code;
            setInvite(null);
            navigate(`/room/${code}`);
          }}
        >
          {t('join')}
        </Button>
      </div>
    </div>
  );
}
