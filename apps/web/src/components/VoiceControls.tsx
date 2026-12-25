import { useSession } from '../lib/session';
import type { VoiceApi } from '../pages/Room';
import { Icon } from './Icon';

/** Join / mute / leave the room's live voice chat. */
export function VoiceControls({ voice, onFelt = false }: { voice: VoiceApi; onFelt?: boolean }) {
  const { t, user } = useSession();
  const { snap } = voice;
  const others = snap.peers.filter((p) => p !== user?.id).length;
  const meSpeaking = !!user && snap.speaking.includes(user.id);

  if (!snap.joined) {
    return (
      <button className={`icon-btn voice-btn ${onFelt ? '' : 'soft'}`} onClick={voice.join} aria-label={t('voiceJoin')} title={t('voiceJoin')}>
        <Icon name="headset" />
        {others > 0 && <span className="badge-dot live">{others}</span>}
      </button>
    );
  }
  return (
    <div className={`voice-group ${onFelt ? 'on-felt' : ''}`}>
      <button
        className={`icon-btn voice-btn ${snap.muted ? 'muted' : 'live'} ${meSpeaking ? 'speaking' : ''}`}
        onClick={() => voice.setMuted(!snap.muted)}
        aria-label={snap.muted ? t('unmute') : t('mute')}
        title={snap.muted ? t('unmute') : t('mute')}
      >
        <Icon name={snap.muted ? 'micOff' : 'mic'} />
      </button>
      <button className="icon-btn voice-btn hangup" onClick={voice.leave} aria-label={t('voiceLeave')} title={t('voiceLeave')}>
        <Icon name="phoneOff" />
      </button>
    </div>
  );
}
