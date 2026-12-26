import { useEffect, useRef, useState } from 'react';
import { useSession } from '../lib/session';
import { ActionField, Avatar, Button, Chip, LinkButton, Modal, PageHeader, Panel, Segmented, ZelligeBand, confirmDialog, toast } from '../components/ui';
import { VoiceControls } from '../components/VoiceControls';
import { QrCode } from '../components/QrCode';
import { SettingsForm } from '../components/SettingsForm';
import type { ChatMsg, RoomPayload, VoiceApi } from './Room';
import { Icon } from '../components/Icon';
import { InviteFriends } from '../components/Invites';
import { useFriends } from '../lib/friends';
import { ApiError, api } from '../lib/api';

export function Lobby({ room, chat, onLeave, voice }: { room: RoomPayload; chat: ChatMsg[]; onLeave: () => void; voice: VoiceApi }) {
  const { t, socket, user } = useSession();
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [qr, setQr] = useState(false);
  const [inviting, setInviting] = useState(false);
  const { data: friends, reload: reloadFriends } = useFriends();
  const [befriending, setBefriending] = useState<string | null>(null);

  // say it out loud when the host role changes hands
  const prevHost = useRef(room.hostId);
  useEffect(() => {
    if (prevHost.current === room.hostId) return;
    prevHost.current = room.hostId;
    const name = room.seats.find((s) => s?.userId === room.hostId)?.name;
    if (room.hostId === user!.id) toast(t('youAreHost'), 'ok');
    else if (name) toast(t('newHost', { name }), 'ok');
  }, [room.hostId, room.seats, user, t]);

  const relation = (id: string) =>
    !friends ? 'unknown'
    : friends.friends.some((f) => f.id === id) ? 'friend'
    : friends.outgoing.some((f) => f.id === id) ? 'sent'
    : friends.incoming.some((f) => f.id === id) ? 'incoming'
    : 'none';

  const befriend = async (id: string, accept: boolean) => {
    setBefriending(id);
    try {
      if (accept) await api(`/api/friends/${id}/accept`, { method: 'POST' });
      else await api('/api/friends/request', { body: { userId: id } });
      toast(accept ? t('friendAdded', { name: room.seats.find((s) => s?.userId === id)?.name ?? '' }) : t('requestSent'), 'ok');
      await reloadFriends();
    } catch (e) {
      toast(t(e instanceof ApiError ? e.code : 'ERROR'));
    } finally {
      setBefriending(null);
    }
  };

  const makeHost = async (seat: number, name: string) => {
    const ok = await confirmDialog({ title: t('makeHost'), message: t('makeHostConfirm', { name }), confirmLabel: t('makeHost'), cancelLabel: t('cancel'), tone: 'gold', icon: 'crown' });
    if (ok) socket?.emit('room:host', seat, (r: { error?: string | null }) => r?.error && toast(t(r.error)));
  };

  const kick = async (seat: number, name: string) => {
    const ok = await confirmDialog({ title: t('kick'), message: t('kickConfirm', { name }), confirmLabel: t('kick'), cancelLabel: t('cancel'), tone: 'danger' });
    if (ok) socket?.emit('room:kick', seat);
  };
  const isHost = room.hostId === user!.id;
  const mySeat = room.seats.findIndex((s) => s?.userId === user!.id);
  const seated = room.seats.filter(Boolean).length;
  const humansSeated = room.seats.filter((s) => s && !s.isBot).length;
  const link = `${location.origin}/join/${room.code}`;
  const teams = room.settings.teams;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast(link, 'ok');
    }
  };

  const share = () => {
    const text = `${t('inviteText', { code: room.code })} ${link}`;
    if (navigator.share) navigator.share({ title: 'Ramy Tounsi', text, url: link }).catch(() => {});
    else window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank');
  };

  const start = () =>
    socket?.emit('room:start', (r: { error?: string | null }) => {
      if (r?.error) toast(t(r.error));
    });

  const sendChat = () => {
    if (!msg.trim()) return;
    socket?.emit('chat', msg);
    setMsg('');
  };

  return (
    <div className="page lobby">
      <PageHeader title={t('lobby')} back={onLeave} backLabel={t('leave')} actions={<VoiceControls voice={voice} />} />

      <div className="room-code-card">
        <div className="muted small">{t('roomCode')}</div>
        <div className="room-code">{room.code}</div>
        {isHost ? (
          <div className="visibility-row">
            <Segmented
              label={t('whoCanJoin')}
              value={room.isPublic ? 'public' : 'private'}
              onChange={(v) => socket?.emit('room:public', v === 'public')}
              options={[
                { value: 'private', label: <><Icon name="lock" size={15} /> {t('roomPrivate')}</> },
                { value: 'public', label: <><Icon name="globe" size={15} /> {t('roomPublic')}</> },
              ]}
            />
            <p className="muted small">{room.isPublic ? t('roomPublicHint') : t('roomPrivateHint')}</p>
          </div>
        ) : (
          <span className={`vis-badge ${room.isPublic ? 'public' : ''}`}>
            <Icon name={room.isPublic ? 'globe' : 'lock'} size={14} /> {room.isPublic ? t('roomPublic') : t('roomPrivate')}
          </span>
        )}
        <Button variant="gold" icon="users" className="invite-cta" onClick={() => setInviting(true)}>
          {t('inviteFriends')}
        </Button>
        <div className="row center">
          <Button variant="whatsapp" icon="whatsapp" onClick={share}>{t('shareWhatsApp')}</Button>
          <Button variant="ghost" icon={copied ? 'check' : 'link'} onClick={copy}>{copied ? t('copied') : t('copyLink')}</Button>
          <Button variant="ghost" icon="qr" onClick={() => setQr(true)}>{t('qrInvite')}</Button>
        </div>
      </div>
      <ZelligeBand />

      <div className={`seats ${teams ? 'teams' : ''}`}>
        {room.seats.map((s, i) => {
          const team = teams ? (i % 2 === 0 ? 'A' : 'B') : null;
          return (
            <div key={i} className={`seat ${s ? 'taken' : 'empty'} ${team ? `team-${team}` : ''}`}>
              {team && <div className="team-tag">{team === 'A' ? t('teamA') : t('teamB')}</div>}
              {s ? (
                <>
                  <div className={`seat-avatar ${s.online ? '' : 'away'}`}>
                    <Avatar id={s.userId} name={s.name} ver={s.avatarVer} size={56} bot={s.isBot} />
                  </div>
                  <div className="seat-name">
                    {s.name}
                    {s.userId === room.hostId && <span className="host-crown" title={t('host')}><Icon name="crown" size={15} /></span>}
                  </div>
                  {!s.isBot && s.userId && s.userId !== user!.id && (() => {
                    const rel = relation(s.userId);
                    return (
                      <div className="seat-actions">
                        {rel === 'friend' && <span className="seat-tag"><Icon name="users" size={14} /> {t('isFriend')}</span>}
                        {rel === 'sent' && <span className="seat-tag muted">{t('requestSent')}</span>}
                        {(rel === 'none' || rel === 'incoming') && (
                          <Chip icon={rel === 'incoming' ? 'check' : 'plus'} iconSize={14} disabled={befriending === s.userId} onClick={() => befriend(s.userId!, rel === 'incoming')}>
                            {rel === 'incoming' ? t('accept') : t('sendRequest')}
                          </Chip>
                        )}
                        {isHost && (
                          <Chip icon="crown" iconSize={14} onClick={() => makeHost(i, s.name)}>
                            {t('makeHost')}
                          </Chip>
                        )}
                      </div>
                    );
                  })()}
                  {isHost && s.userId !== user!.id && (
                    <LinkButton className="small" onClick={() => kick(i, s.name)}>{t('kick')}</LinkButton>
                  )}
                </>
              ) : (
                <>
                  <div className="seat-empty-ico"><Icon name="seat" size={28} /></div>
                  <div className="muted small">{t('emptySeat')}</div>
                  <div className="row center">
                    {mySeat >= 0 && <Chip onClick={() => socket?.emit('room:seat', i)}>{t('sitHere')}</Chip>}
                    {isHost && <Chip icon="robot" iconSize={14} onClick={() => socket?.emit('room:addBot', i)}>{t('addBot').replace(/^\+\s*/, '')}</Chip>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {isHost ? (
        <Button variant="gold" size="lg" icon="play" disabled={seated < 2 || (teams && seated !== 4)} onClick={start}>
          {t('start')}
        </Button>
      ) : (
        <p className="center muted waiting">{mySeat < 0 ? t('spectating') : t('waitingHost')}</p>
      )}

      <Panel title={t('settings')}>
        <SettingsForm settings={room.settings} editable={isHost} seated={Math.max(2, humansSeated)} onChange={(s) => socket?.emit('room:settings', s)} />
      </Panel>

      <Panel title={t('chat')} className="lobby-chat">
        <div className="chat-log">
          {chat.length === 0 && <p className="muted small chat-empty">{t('chatEmpty')}</p>}
          {chat.slice(-8).map((m) => (
            <div key={m.id} className="chat-line"><b>{m.name}:</b> {m.text}</div>
          ))}
        </div>
        <ActionField
          value={msg}
          onValue={setMsg}
          maxLength={200}
          placeholder={t('chatPlaceholder')}
          enterKeyHint="send"
          canSubmit={!!msg.trim()}
          onSubmit={sendChat}
          actionLabel={t('send')}
        />
      </Panel>

      <Button variant="dangerGhost" onClick={onLeave}>{t('leave')}</Button>

      {inviting && (
        <InviteFriends
          roomCode={room.code}
          seatedIds={room.seats.flatMap((s) => (s?.userId ? [s.userId] : []))}
          onClose={() => setInviting(false)}
        />
      )}
      {qr && (
        <Modal onClose={() => setQr(false)} title={t('qrInvite')}>
          <div className="qr-sheet">
            <QrCode text={link} />
            <div className="room-code small-code">{room.code}</div>
            <p className="muted center">{t('qrHint')}</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
