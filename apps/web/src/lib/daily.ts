import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from './api';
import { useSession } from './session';
import { startDaily } from './rooms';
import { toast } from '../components/ui';

export interface DailyRow {
  id: string;
  name: string;
  avatarVer: number;
  penalty: number;
  turns: number;
  won: boolean;
  rami: boolean;
  rank: number;
}

export interface DailyInfo {
  day: string;
  players: number;
  top: DailyRow[];
  mine: DailyRow | null;
  playing: string | null;
}

/** Time left until midnight in Tunis, when a new deal comes out. */
export function untilNextDeal(now = new Date()) {
  const tunis = new Date(now.toLocaleString('en-US', { timeZone: 'Africa/Tunis' }));
  const mins = 24 * 60 - (tunis.getHours() * 60 + tunis.getMinutes());
  return `${Math.floor(mins / 60)}h${String(mins % 60).padStart(2, '0')}`;
}

export function useDaily() {
  const [info, setInfo] = useState<DailyInfo | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    api<DailyInfo>('/api/daily').then(setInfo).catch(() => setFailed(true));
  }, []);
  return { info, failed };
}

export function useStartDaily() {
  const { socket, t } = useSession();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setBusy(true);
    const r = await startDaily(socket);
    setBusy(false);
    if (r.code) navigate(`/room/${r.code}`);
    else toast(t(r.error ?? 'ERROR'));
  };
  return { start, busy };
}
