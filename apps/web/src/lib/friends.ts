import { useCallback, useEffect, useState } from 'react';
import { api } from './api';
import { useSession } from './session';

export interface Person {
  id: string;
  name: string;
  avatarVer: number;
}

export interface Friend extends Person {
  online: boolean;
  playing: boolean;
}

export interface FriendsData {
  code: string;
  friends: Friend[];
  incoming: Person[];
  outgoing: Person[];
  suggestions: Person[];
}

/** The friends list, kept fresh whenever the server says something changed. */
export function useFriends() {
  const { socket } = useSession();
  const [data, setData] = useState<FriendsData | null>(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(async () => {
    try {
      setData(await api<FriendsData>('/api/friends'));
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    reload();
    if (!socket) return;
    socket.on('friends', reload);
    socket.on('connect', reload);
    return () => {
      socket.off('friends', reload);
      socket.off('connect', reload);
    };
  }, [socket, reload]);

  return { data, failed, reload };
}
