import { useEffect, useState } from 'react';
import type { GameSettings } from '@ramy/engine';
import { useSession } from '../lib/session';
import { Chip, Segmented, SettingRow, TextInput, Toggle } from './ui';

const TARGETS = [101, 301, 501, 1001, 2001, 7001];
const ROUNDS = [1, 3, 5, 7, 10];

export function SettingsForm({ settings, editable, seated, onChange, hide = [] }: {
  settings: GameSettings;
  editable: boolean;
  seated: number;
  onChange: (s: Partial<GameSettings>) => void;
  /** rows that don't apply here (e.g. no timer or teams in a solo game) */
  hide?: ('timer' | 'teams')[];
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
      <SettingRow label={t('players')}>
        <Segmented
          disabled={d}
          value={settings.maxPlayers}
          onChange={(v) => onChange({ maxPlayers: v })}
          options={([2, 3, 4] as const).filter((n) => n >= seated).map((n) => ({ value: n, label: n }))}
        />
      </SettingRow>
      {settings.maxPlayers === 4 && !hide.includes('teams') && (
        <SettingRow label={t('teams')}>
          <Toggle label={t('teams')} disabled={d} value={settings.teams} onChange={(v) => onChange({ teams: v })} />
        </SettingRow>
      )}
      <SettingRow label={t('opening')}>
        <Segmented disabled={d} value={settings.openingPoints} onChange={(v) => onChange({ openingPoints: v })} options={[{ value: 51, label: '51' }, { value: 71, label: '71' }]} />
      </SettingRow>
      <SettingRow stacked label={t('openingRun')}>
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
      </SettingRow>
      <SettingRow stacked label={t('discardRule')}>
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
      </SettingRow>
      <SettingRow label={t('jokersPerMeld')}>
        <Segmented disabled={d} value={settings.maxJokersPerMeld} onChange={(v) => onChange({ maxJokersPerMeld: v })} options={[{ value: 1, label: '1' }, { value: 2, label: '2' }]} />
      </SettingRow>
      <SettingRow stacked label={t('endMode')}>
        <Segmented disabled={d} value={settings.endMode} onChange={(v) => onChange({ endMode: v })} options={[{ value: 'points', label: t('byPoints') }, { value: 'rounds', label: t('byRounds') }]} />
      </SettingRow>
      {settings.endMode === 'points' ? (
        <SettingRow stacked label={t('target')}>
          <div className="chips">
            {TARGETS.map((n) => (
              <Chip key={n} disabled={d} active={settings.targetPoints === n} onClick={() => onChange({ targetPoints: n })}>
                {n}
              </Chip>
            ))}
            <TextInput
              className="tiny"
              inputMode="numeric"
              aria-label={t('target')}
              disabled={d}
              value={custom}
              onValue={(v) => setCustom(v.replace(/\D/g, '').slice(0, 5))}
              onBlur={commitCustom}
              onKeyDown={(e) => e.key === 'Enter' && commitCustom()}
            />
          </div>
        </SettingRow>
      ) : (
        <SettingRow label={t('rounds')}>
          <Segmented disabled={d} value={settings.rounds} onChange={(v) => onChange({ rounds: v })} options={ROUNDS.map((n) => ({ value: n, label: n }))} />
        </SettingRow>
      )}
      {!hide.includes('timer') && <SettingRow label={t('timer')}>
        <Segmented
          disabled={d}
          value={settings.turnSeconds}
          onChange={(v) => onChange({ turnSeconds: v })}
          options={[{ value: 0, label: t('off') }, { value: 30, label: '30s' }, { value: 60, label: '60s' }, { value: 90, label: '90s' }]}
        />
      </SettingRow>}
      <SettingRow label={t('noPlayableDiscard')}>
        <Toggle label={t('noPlayableDiscard')} disabled={d} value={settings.noPlayableDiscard} onChange={(v) => onChange({ noPlayableDiscard: v })} />
      </SettingRow>
      <SettingRow label={t('noDeuxieme')} note={t('noDeuxiemeNote')}>
        <Toggle label={t('noDeuxieme')} disabled={d} value={settings.noDeuxieme} onChange={(v) => onChange({ noDeuxieme: v })} />
      </SettingRow>
      <SettingRow stacked label={t('botLevel')}>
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
      </SettingRow>
      <SettingRow label={t('doubleRami')}>
        <Toggle label={t('doubleRami')} disabled={d} value={settings.doubleOnRami} onChange={(v) => onChange({ doubleOnRami: v })} />
      </SettingRow>
    </div>
  );
}
