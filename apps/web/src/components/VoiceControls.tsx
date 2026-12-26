import { useState } from 'react';
import { createPortal } from 'react-dom';
import { useSession } from '../lib/session';
import type { PeerState } from '../lib/voice';
import type { VoiceApi } from '../pages/Room';
import { Avatar, Button, Chip, IconButton, SettingRow, Sheet, Slider, Toggle } from './ui';

const STATE_KEY: Record<PeerState, 'voiceConnecting' | 'voiceConnected' | 'voiceReconnecting' | 'voiceFailed'> = {
  connecting: 'voiceConnecting',
  connected: 'voiceConnected',
  reconnecting: 'voiceReconnecting',
  failed: 'voiceFailed',
};

/** Join / mute / deafen / leave the room's live voice chat, plus a sheet with who is connected and per-person volume. */
export function VoiceControls({ voice, onFelt = false }: { voice: VoiceApi; onFelt?: boolean }) {
  const { t, user } = useSession();
  const [open, setOpen] = useState(false);
  const { snap } = voice;
  const others = snap.peers.filter((p) => p !== user?.id);
  const meSpeaking = !!user && snap.speaking.includes(user.id);
  const states = snap.peerStates ?? {};

  if (!snap.joined) {
    return (
      <IconButton
        icon="headset"
        variant={onFelt ? 'bare' : 'soft'}
        className={`voice-btn ${snap.status === 'joining' ? 'joining' : ''}`}
        label={t('voiceJoin')}
        onClick={voice.join}
        disabled={snap.status === 'joining'}
        badge={others.length}
        badgeTone="live"
      />
    );
  }

  const micOff = snap.muted || snap.deafened;
  const linkState =
    snap.status === 'reconnecting' || others.some((id) => states[id] === 'reconnecting' || states[id] === 'connecting') ? 'reconnecting'
    : others.some((id) => states[id] === 'failed') ? 'failed'
    : 'ok';
  const deafenBtn = (
    <IconButton
      icon="headset"
      className={`voice-btn ${snap.deafened ? 'muted deafened' : ''}`}
      label={snap.deafened ? t('undeafen') : t('deafen')}
      aria-pressed={snap.deafened}
      onClick={() => voice.setDeafened(!snap.deafened)}
    >
      {snap.deafened && <span className="voice-slash" aria-hidden />}
    </IconButton>
  );

  return (
    <div className={`voice-group ${onFelt ? 'on-felt' : ''}`}>
      <IconButton
        icon={micOff ? 'micOff' : 'mic'}
        className={`voice-btn ${micOff ? 'muted' : 'live'} ${meSpeaking ? 'speaking' : ''}`}
        label={micOff ? t('unmute') : t('mute')}
        onClick={() => voice.setMuted(!micOff)}
      />
      {!onFelt && deafenBtn}
      <IconButton
        icon="users"
        className={`voice-btn people link-${linkState} ${onFelt && snap.deafened ? 'deafened' : ''}`}
        label={t('voicePeople')}
        onClick={() => setOpen(true)}
        badge={others.length ? others.filter((id) => states[id] === 'connected').length || undefined : undefined}
        badgeTone="live"
      />
      <IconButton icon="phoneOff" className="voice-btn hangup" label={t('voiceLeave')} onClick={voice.leave} />
      {open &&
        createPortal(
          <Sheet title={t('voice')} onClose={() => setOpen(false)} className="voice-sheet">
            <SettingRow label={t('deafen')}>
              <Toggle value={snap.deafened} onChange={voice.setDeafened} label={t('deafen')} />
            </SettingRow>
            <ul className="voice-people">
              {user && (
                <li className={meSpeaking ? 'speaking' : ''}>
                  <Avatar id={user.id} name={voice.people?.[user.id]?.name ?? user.name} ver={voice.people?.[user.id]?.avatarVer ?? user.avatarVer} size={36} />
                  <div className="voice-who">
                    <b>{voice.people?.[user.id]?.name ?? user.name}</b>
                    <span className="muted">{t('voiceYou')}</span>
                  </div>
                  <Chip
                    icon={micOff ? 'micOff' : 'mic'}
                    label={micOff ? t('unmute') : t('mute')}
                    tone={micOff ? 'bad' : undefined}
                    onClick={() => voice.setMuted(!micOff)}
                  />
                </li>
              )}
              {others.map((id) => {
                const who = voice.people?.[id];
                const state = states[id] ?? 'connecting';
                const off = (snap.mutedPeers ?? []).includes(id);
                return (
                  <li key={id} className={snap.speaking.includes(id) ? 'speaking' : ''}>
                    <Avatar id={id} name={who?.name ?? '?'} ver={who?.avatarVer} size={36} />
                    <div className="voice-who">
                      <b>{who?.name ?? '…'}</b>
                      <span className={`voice-state ${state}`}>{t(STATE_KEY[state])}</span>
                      {snap.volumeSupported !== false && (
                        <Slider
                          className="voice-vol"
                          value={off ? 0 : snap.volumes?.[id] ?? 1}
                          onChange={(v) => {
                            if (off && v > 0) voice.setPeerMuted(id, false);
                            voice.setPeerVolume(id, v);
                          }}
                          label={t('voiceVolume', { name: who?.name ?? '' })}
                        />
                      )}
                    </div>
                    <Chip
                      icon={off ? 'micOff' : 'mic'}
                      label={off ? t('unmutePerson') : t('mutePerson')}
                      tone={off ? 'bad' : undefined}
                      active={off}
                      onClick={() => voice.setPeerMuted(id, !off)}
                    />
                  </li>
                );
              })}
            </ul>
            {!others.length && <p className="muted voice-alone">{t('voiceAlone')}</p>}
            <Button variant="dangerGhost" icon="phoneOff" block onClick={() => { setOpen(false); voice.leave(); }}>
              {t('voiceLeave')}
            </Button>
          </Sheet>,
          document.body,
        )}
    </div>
  );
}
