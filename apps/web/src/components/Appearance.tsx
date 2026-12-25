import type { Card as CardT } from '@ramy/engine';
import { useSession } from '../lib/session';
import { LANGS } from '../lib/i18n';
import { BACK_COLORS, BACK_PATTERNS, TABLES } from '../lib/themes';
import { Card, CardBack } from './Card';
import { Icon } from './Icon';
import { Segmented, Toggle } from './ui';
import { NotifSetting } from './NotifSetting';

const SAMPLE: CardT[] = [
  { id: 's1', deck: 0, suit: 'H', rank: 1 },
  { id: 's2', deck: 0, suit: 'S', rank: 7 },
  { id: 's3', deck: 1, suit: 'D', rank: 12 },
  { id: 's4', deck: 1, suit: 'C', rank: 13 },
  { id: 's5', deck: 0, suit: null, rank: 0 },
];

/** Look & feel controls, shared by the Profile page and the in-game settings sheet. */
export function Appearance({ compact = false }: { compact?: boolean }) {
  const { t, prefs, updatePrefs } = useSession();
  return (
    <div className={`appearance ${compact ? 'compact' : ''}`}>
      <section className="ap-group">
        <h4>{t('tableTheme')}</h4>
        <div className="theme-grid">
          {TABLES.map((tb) => (
            <button key={tb.id} className={`theme-swatch ${prefs.table === tb.id ? 'on' : ''}`} onClick={() => updatePrefs({ table: tb.id })} aria-pressed={prefs.table === tb.id}>
              <div className="swatch-rim" style={{ background: tb.rim }}>
                <div className="swatch-felt" style={{ background: tb.felt, outlineColor: tb.trim }} />
              </div>
              <span>{tb.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="ap-group">
        <h4>{t('cardBacks')}</h4>
        {([0, 1] as const).map((d) => {
          const patKey = d === 0 ? 'back0' : 'back1';
          const colKey = d === 0 ? 'color0' : 'color1';
          return (
            <div key={d} className="deck-pick">
              <div className="deck-label">
                <CardBack deck={d} prefs={prefs} className="preview" />
                <b>{d === 0 ? t('deckA') : t('deckB')}</b>
              </div>
              <div className="stack grow">
                <div className="chips">
                  {BACK_PATTERNS.map((p) => (
                    <button key={p.id} className={`chip ${prefs[patKey] === p.id ? 'on' : ''}`} onClick={() => updatePrefs({ [patKey]: p.id })}>
                      {p.name}
                    </button>
                  ))}
                </div>
                <div className="colors">
                  {BACK_COLORS.map((c) => (
                    <button key={c} className={`color-dot ${prefs[colKey] === c ? 'on' : ''}`} style={{ background: c }} onClick={() => updatePrefs({ [colKey]: c })} aria-label={c} />
                  ))}
                </div>
              </div>
            </div>
          );
        })}
      </section>

      <section className="ap-group">
        <h4>{t('cardFaces')}</h4>
        <div className="sample-hand">
          {SAMPLE.map((c) => (
            <Card key={c.id} card={c} prefs={prefs} />
          ))}
        </div>
        <Segmented value={prefs.face} onChange={(v) => updatePrefs({ face: v })} options={[{ value: 'big', label: t('faceBig') }, { value: 'classic', label: t('faceClassic') }]} />
        <div className="setting-row">
          <span>{t('courtArt')}</span>
          <Toggle value={prefs.courtArt !== false} onChange={(v) => updatePrefs({ courtArt: v })} />
        </div>
        <div className="setting-row">
          <span>{t('fourColor')}</span>
          <Toggle value={prefs.fourColor} onChange={(v) => updatePrefs({ fourColor: v })} />
        </div>
      </section>

      <section className="ap-group">
        <div className="setting-row">
          <span>{t('modeLabel')}</span>
          <Segmented
            value={prefs.mode}
            onChange={(v) => updatePrefs({ mode: v })}
            options={[
              { value: 'auto', label: <><Icon name="auto" size={15} /> {t('themeAuto')}</> },
              { value: 'light', label: <><Icon name="sun" size={15} /> {t('themeLight')}</> },
              { value: 'dark', label: <><Icon name="moon" size={15} /> {t('themeDark')}</> },
            ]}
          />
        </div>
        <div className="setting-row">
          <span>{t('language')}</span>
          <Segmented value={prefs.lang} onChange={(v) => updatePrefs({ lang: v })} options={LANGS.map((l) => ({ value: l.id, label: l.label }))} />
        </div>
        <div className="setting-row">
          <span>{t('sound')}</span>
          <Toggle value={prefs.sound} onChange={(v) => updatePrefs({ sound: v })} />
        </div>
        {prefs.sound && (
          <>
            <div className="setting-row">
              <span>{t('volume')}</span>
              <input
                type="range"
                className="slider"
                min={0}
                max={1}
                step={0.05}
                value={prefs.volume}
                onChange={(e) => updatePrefs({ volume: Number(e.target.value) })}
                aria-label={t('volume')}
              />
            </div>
            <div className="setting-row">
              <span>{t('ambience')}</span>
              <Toggle value={prefs.ambience} onChange={(v) => updatePrefs({ ambience: v })} />
            </div>
          </>
        )}
        <NotifSetting />
        <div className="setting-row">
          <span>{t('vibrate')}</span>
          <Toggle value={prefs.vibrate} onChange={(v) => updatePrefs({ vibrate: v })} />
        </div>
      </section>
    </div>
  );
}
