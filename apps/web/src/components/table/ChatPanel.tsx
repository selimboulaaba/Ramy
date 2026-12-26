import { useEffect, useRef, useState } from 'react';
import { useSession } from '../../lib/session';
import { REACTIONS } from '../../lib/i18n';
import type { ChatMsg } from '../../pages/Room';
import { ActionField, Pressable, Sheet } from '../ui';

export function ChatPanel({ chat, onClose }: { chat: ChatMsg[]; onClose: () => void }) {
  const { t, socket, user } = useSession();
  const [msg, setMsg] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  // keep the newest message in view, scrolling only the message list (never the table behind it)
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length]);
  const send = () => {
    if (!msg.trim()) return;
    socket?.emit('chat', msg);
    setMsg('');
  };
  return (
    <Sheet title={t('chat')} className="chat-drawer" onClose={onClose}>
        <div className="reactions" onWheel={(e) => { const el = e.currentTarget; if (el.scrollWidth > el.clientWidth) el.scrollLeft += e.deltaY + e.deltaX; }}>
          {REACTIONS.map((r) => (
            <Pressable key={r} className="react-btn" onClick={() => { socket?.emit('react', r); onClose(); }}>{r}</Pressable>
          ))}
        </div>
        <div className="chat-log grow" ref={logRef}>
          {chat.length === 0 && <p className="muted center chat-empty">{t('chatEmpty')}</p>}
          {chat.map((m) => (
            <div key={m.id} className={`chat-line ${m.userId === user?.id ? 'mine' : ''}`}>
              {m.userId !== user?.id && <b>{m.name}</b>}
              <span>{m.text}</span>
              <time className="chat-time">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            </div>
          ))}
        </div>
        <ActionField
          value={msg}
          onValue={setMsg}
          maxLength={200}
          placeholder={t('chatPlaceholder')}
          enterKeyHint="send"
          canSubmit={!!msg.trim()}
          onSubmit={send}
          actionLabel={t('send')}
        />
    </Sheet>
  );
}
