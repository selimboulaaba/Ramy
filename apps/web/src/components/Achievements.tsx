import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { useSession } from '../lib/session';
import { sfx } from '../lib/sound';
import { Icon } from './Icon';

export const ACHIEVEMENTS = ['first_win', 'first_rami', 'comeback', 'perfect', 'team_win', 'ya_khsara', 'wins_10', 'rami_5', 'games_10', 'games_50'] as const;

/** Grid of earned / locked achievements for the profile page. */
export function AchievementGrid() {
  const { t } = useSession();
  const [got, setGot] = useState<Set<string> | null>(null);
  useEffect(() => {
    api<{ achievements: { code: string }[] }>('/api/me/achievements')
      .then((r) => setGot(new Set(r.achievements.map((a) => a.code))))
      .catch(() => setGot(new Set()));
  }, []);
  return (
    <div className="ach-grid">
      {ACHIEVEMENTS.map((code) => {
        const on = !!got?.has(code);
        return (
          <div key={code} className={`ach ${on ? 'on' : ''}`}>
            <span className="ach-medal"><Icon name="award" size={22} /></span>
            <b>{t(`ach_${code}`)}</b>
            <span>{t(`ach_${code}_d`)}</span>
          </div>
        );
      })}
    </div>
  );
}

/** Celebration popup when the server announces a new achievement. */
export function AchievementToaster() {
  const { socket, t } = useSession();
  const [queue, setQueue] = useState<string[]>([]);
  useEffect(() => {
    if (!socket) return;
    const on = ({ code }: { code: string }) => {
      setQueue((q) => [...q, code]);
      sfx.meld();
    };
    socket.on('achievement', on);
    return () => {
      socket.off('achievement', on);
    };
  }, [socket]);
  useEffect(() => {
    if (!queue.length) return;
    const id = setTimeout(() => setQueue((q) => q.slice(1)), 3800);
    return () => clearTimeout(id);
  }, [queue]);
  const code = queue[0];
  if (!code) return null;
  return (
    <div className="ach-toast" key={code} role="status">
      <span className="ach-medal on"><Icon name="award" size={26} /></span>
      <div>
        <small>{t('achievementUnlocked')}</small>
        <b>{t(`ach_${code}`)}</b>
        <span>{t(`ach_${code}_d`)}</span>
      </div>
    </div>
  );
}
