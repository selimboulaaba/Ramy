import { useEffect, useState } from 'react';
import type { GameSettings } from '@ramy/engine';
import { useSession } from '../lib/session';
import { Segmented, Toggle } from './ui';

const TARGETS = [101, 301, 501, 1001, 2001, 7001];
const ROUNDS = [1, 3, 5, 7, 10];

export function SettingsForm({ settings, editable, seated, onChange }: {
  settings: GameSettings;
  editable: boolean;
  seated: number;
  onChange: (s: Partial<GameSettings>) => void;
}) {
  const { t } = useSession();
  const [custom, setCustom] = useState(String(settings.targetPoints));
  useEffect(() => setCustom(String(settings.targetPoints)), [settings.targetPoints]);
  const d = !editable;

  const commitCustom = () => {
    let n = parseInt(custom, 10);
    if (!Number.isFinite(n)) return setCustom(String(settings.targetPoints));
    if (n % 10 !== 1) n = Math.floor(n / 10) * 10 + 1;
    onChange({ targetPoints: Math.max(101, Math.min(10001, n)) });
  };

  return (
    <div className="settings">
      <div className="setting">
        <span>{t('players')}</span>
        <Segmented
          disabled={d}
          value={settings.maxPlayers}
          onChange={(v) => onChange({ maxPlayers: v })}
          options={([2, 3, 4] as const).filter((n) => n >= seated).map((n) => ({ value: n, label: n }))}
        />
      </div>
      {settings.maxPlayers === 4 && (
        <div className="setting">
          <span>{t('teams')}</span>
          <Toggle disabled={d} value={settings.teams} onChange={(v) => onChange({ teams: v })} />
        </div>
      )}
      <div className="setting">
        <span>{t('opening')}</span>
        <Segmented disabled={d} value={settings.openingPoints} onChange={(v) => onChange({ openingPoints: v })} options={[{ value: 51, label: '51' }, { value: 71, label: '71' }]} />
      </div>
      <div className="setting col">
        <span>{t('openingRun')}</span>
        <Segmented
          disabled={d}
          value={settings.openingRun}
          onChange={(v) => onChange({ openingRun: v })}
          options={[
            { value: 'none', label: t('runNone') },
            { value: 'run', label: t('runAny') },
            { value: 'clean_run', label: t('runClean') },
          ]}
        />
      </div>
      <div className="setting col">
        <span>{t('discardRule')}</span>
        <Segmented
          disabled={d}
          value={settings.discardRule}
          onChange={(v) => onChange({ discardRule: v })}
          options={[
            { value: 'free', label: t('discardFree') },
            { value: 'opened_only', label: t('discardOpened') },
            { value: 'must_use', label: t('discardMustUse') },
          ]}
        />
      </div>
      <div className="setting">
        <span>{t('jokersPerMeld')}</span>
        <Segmented disabled={d} value={settings.maxJokersPerMeld} onChange={(v) => onChange({ maxJokersPerMeld: v })} options={[{ value: 1, label: '1' }, { value: 2, label: '2' }]} />
      </div>
      <div className="setting col">
        <span>{t('endMode')}</span>
        <Segmented disabled={d} value={settings.endMode} onChange={(v) => onChange({ endMode: v })} options={[{ value: 'points', label: t('byPoints') }, { value: 'rounds', label: t('byRounds') }]} />
      </div>
      {settings.endMode === 'points' ? (
        <div className="setting col">
          <span>{t('target')}</span>
          <div className="chips">
            {TARGETS.map((n) => (
              <button key={n} disabled={d} className={`chip ${settings.targetPoints === n ? 'on' : ''}`} onClick={() => onChange({ targetPoints: n })}>
                {n}
              </button>
            ))}
            <input
              className="input tiny"
              inputMode="numeric"
              disabled={d}
              value={custom}
              onChange={(e) => setCustom(e.target.value.replace(/\D/g, '').slice(0, 5))}
              onBlur={commitCustom}
              onKeyDown={(e) => e.key === 'Enter' && commitCustom()}
            />
          </div>
        </div>
      ) : (
        <div className="setting">
          <span>{t('rounds')}</span>
          <Segmented disabled={d} value={settings.rounds} onChange={(v) => onChange({ rounds: v })} options={ROUNDS.map((n) => ({ value: n, label: n }))} />
        </div>
      )}
      <div className="setting">
        <span>{t('timer')}</span>
        <Segmented
          disabled={d}
          value={settings.turnSeconds}
          onChange={(v) => onChange({ turnSeconds: v })}
          options={[{ value: 0, label: t('off') }, { value: 30, label: '30s' }, { value: 60, label: '60s' }, { value: 90, label: '90s' }]}
        />
      </div>
      <div className="setting">
        <span>{t('noPlayableDiscard')}</span>
        <Toggle disabled={d} value={settings.noPlayableDiscard} onChange={(v) => onChange({ noPlayableDiscard: v })} />
      </div>
      <div className="setting col">
        <span>{t('botLevel')}</span>
        <Segmented
          disabled={d}
          value={settings.botLevel}
          onChange={(v) => onChange({ botLevel: v })}
          options={[
            { value: 'easy', label: t('levelEasy') },
            { value: 'medium', label: t('levelMedium') },
            { value: 'hard', label: t('levelHard') },
          ]}
        />
      </div>
      <div className="setting">
        <span>{t('doubleRami')}</span>
        <Toggle disabled={d} value={settings.doubleOnRami} onChange={(v) => onChange({ doubleOnRami: v })} />
      </div>
    </div>
  );
}
