import { useState } from 'react';
import { useSession } from '../lib/session';
import { Avatar, Modal, ZelligeBand, toast } from '../components/ui';
import { VoiceControls } from '../components/VoiceControls';
import { QrCode } from '../components/QrCode';
import { SettingsForm } from '../components/SettingsForm';
import type { ChatMsg, RoomPayload, VoiceApi } from './Room';
import { Icon } from '../components/Icon';

export function Lobby({ room, chat, onLeave, voice }: { room: RoomPayload; chat: ChatMsg[]; onLeave: () => void; voice: VoiceApi }) {
  const { t, socket, user } = useSession();
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState('');
  const [qr, setQr] = useState(false);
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
      <header className="page-head">
        <button className="back" onClick={onLeave} aria-label={t('leave')}><Icon name="back" /></button>
        <h2 className="grow">{t('lobby')}</h2>
        <VoiceControls voice={voice} />
      </header>

      <div className="room-code-card">
        <div className="muted small">{t('roomCode')}</div>
        <div className="room-code">{room.code}</div>
        <div className="row center">
          <button className="btn whatsapp" onClick={share}><Icon name="whatsapp" /> {t('shareWhatsApp')}</button>
          <button className="btn ghost" onClick={copy}><Icon name={copied ? 'check' : 'link'} /> {copied ? t('copied') : t('copyLink')}</button>
          <button className="btn ghost" onClick={() => setQr(true)}><Icon name="qr" /> {t('qrInvite')}</button>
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
                  {isHost && s.userId !== user!.id && (
                    <button className="link-btn small" onClick={() => socket?.emit('room:kick', i)}>{t('kick')}</button>
                  )}
                </>
              ) : (
                <>
                  <div className="seat-empty-ico"><Icon name="seat" size={28} /></div>
                  <div className="muted small">{t('emptySeat')}</div>
                  <div className="row center">
                    {mySeat >= 0 && <button className="chip" onClick={() => socket?.emit('room:seat', i)}>{t('sitHere')}</button>}
                    {isHost && <button className="chip" onClick={() => socket?.emit('room:addBot', i)}>{t('addBot')}</button>}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>

      {isHost ? (
        <button className="btn gold big" disabled={seated < 2 || (teams && seated !== 4)} onClick={start}>
          <Icon name="play" /> {t('start')}
        </button>
      ) : (
        <p className="center muted waiting">{mySeat < 0 ? t('spectating') : t('waitingHost')}</p>
      )}

      <section className="panel">
        <h3>{t('settings')}</h3>
        <SettingsForm settings={room.settings} editable={isHost} seated={Math.max(2, humansSeated)} onChange={(s) => socket?.emit('room:settings', s)} />
      </section>

      <section className="panel lobby-chat">
        <h3>{t('chat')}</h3>
        <div className="chat-log">
          {chat.length === 0 && <p className="muted small chat-empty">{t('chatEmpty')}</p>}
          {chat.slice(-8).map((m) => (
            <div key={m.id} className="chat-line"><b>{m.name}:</b> {m.text}</div>
          ))}
        </div>
        <div className="row">
          <input className="input" value={msg} maxLength={200} placeholder={t('chatPlaceholder')} aria-label={t('chat')} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && sendChat()} />
          <button className="btn secondary" onClick={sendChat}>{t('send')}</button>
        </div>
      </section>

      <button className="btn danger ghost" onClick={onLeave}>{t('leave')}</button>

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
