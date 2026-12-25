import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import type { GameSettings, GameView } from '@ramy/engine';
import { useSession } from '../lib/session';
import { toast } from '../components/ui';
import { type VoiceSnapshot, VoiceChat } from '../lib/voice';
import { buzz, sfx } from '../lib/sound';
import { Lobby } from './Lobby';
import { Table } from './Table';

export interface SeatPayload {
  userId: string | null;
  name: string;
  isBot: boolean;
  avatarVer: number;
  online: boolean;
  awaySince: number | null;
  botPlaying: boolean;
}

export interface ChatMsg {
  id: number;
  userId: string;
  name: string;
  text: string;
  at: number;
}

export interface RoomPayload {
  code: string;
  hostId: string;
  settings: GameSettings;
  status: 'lobby' | 'playing' | 'finished';
  seats: (SeatPayload | null)[];
  ready: string[];
  deadline: number | null;
  chat: ChatMsg[];
  voice: string[];
}

export interface VoiceApi {
  snap: VoiceSnapshot;
  join: () => void;
  leave: () => void;
  setMuted: (m: boolean) => void;
}

export interface Reaction {
  key: number;
  userId: string;
  id: string;
}

export function RoomPage() {
  const { code = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { socket, t, user, prefs } = useSession();
  const navigate = useNavigate();
  const [room, setRoom] = useState<RoomPayload | null>(null);
  const [game, setGame] = useState<GameView | null>(null);
  const [chat, setChat] = useState<ChatMsg[]>([]);
  const [reactions, setReactions] = useState<Reaction[]>([]);
  const quickDone = useRef(false);

  // ---- voice chat lives at room level so it survives lobby → table ----
  const voiceChat = useMemo(() => (socket && user ? new VoiceChat(socket, user.id) : null), [socket, user?.id]);
  const [voiceSnap, setVoiceSnap] = useState<VoiceSnapshot>({ joined: false, muted: false, speaking: [], peers: [] });
  useEffect(() => {
    if (!voiceChat) return;
    const off = voiceChat.subscribe(setVoiceSnap);
    return () => {
      off();
      voiceChat.destroy();
    };
  }, [voiceChat]);
  const voice: VoiceApi = {
    snap: { ...voiceSnap, peers: voiceSnap.peers.length ? voiceSnap.peers : room?.voice ?? [] },
    join: () => voiceChat?.join().catch(() => toast(t('micDenied'))),
    leave: () => voiceChat?.leave(),
    setMuted: (m) => voiceChat?.setMuted(m),
  };

  // someone nudged me
  useEffect(() => {
    if (!socket) return;
    const onNudge = ({ from }: { from: string }) => {
      toast(t('nudged', { name: from }), 'ok');
      sfx.nudge();
      if (prefs.vibrate) buzz([120, 60, 120]);
    };
    socket.on('nudged', onNudge);
    return () => {
      socket.off('nudged', onNudge);
    };
  }, [socket, t, prefs.vibrate]);

  useEffect(() => {
    if (!socket) return;
    const join = () =>
      socket.emit('room:join', code, (r: { error?: string }) => {
        if (r?.error) {
          toast(t(r.error));
          navigate('/', { replace: true });
        }
      });
    const onRoom = (r: RoomPayload) => {
      setRoom(r);
      setChat((c) => (c.length >= r.chat.length ? c : r.chat));
      if (r.status === 'lobby') setGame(null);
    };
    const onChat = (m: ChatMsg) => setChat((c) => (c.some((x) => x.id === m.id) ? c : [...c.slice(-59), m]));
    let k = 0;
    const onReact = (r: { userId: string; id: string }) => {
      const key = ++k + Date.now();
      setReactions((l) => [...l, { ...r, key }]);
      setTimeout(() => setReactions((l) => l.filter((x) => x.key !== key)), 3200);
    };
    socket.on('connect', join);
    socket.on('room', onRoom);
    socket.on('game', setGame);
    socket.on('chat', onChat);
    socket.on('react', onReact);
    if (socket.connected) join();
    return () => {
      socket.off('connect', join);
      socket.off('room', onRoom);
      socket.off('game', setGame);
      socket.off('chat', onChat);
      socket.off('react', onReact);
    };
  }, [socket, code, navigate, t]);

  // "Practice vs bots": fill the room with bots and start right away
  useEffect(() => {
    if (!room || !socket || quickDone.current || params.get('quick') !== '1') return;
    if (room.hostId !== user?.id || room.status !== 'lobby') return;
    quickDone.current = true;
    // seat the bots, but let the player review the rules and bot level before pressing Start
    for (let i = 1; i < room.seats.length; i++) socket.emit('room:addBot');
    setParams({}, { replace: true });
  }, [room, socket, params, user, setParams]);

  if (!room) {
    return (
      <div className="splash">
        <div className="dots">
          <span />
          <span />
          <span />
        </div>
      </div>
    );
  }

  const leave = () => {
    voiceChat?.leave();
    socket?.emit('room:leave');
    navigate('/');
  };

  if (room.status === 'lobby' || !game) return <Lobby room={room} chat={chat} onLeave={leave} voice={voice} />;
  return <Table room={room} view={game} chat={chat} reactions={reactions} voice={voice} onLeave={() => navigate('/')} />;
}
