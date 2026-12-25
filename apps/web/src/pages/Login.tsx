import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Me, ApiError, api, setToken } from '../lib/api';
import { useSession } from '../lib/session';
import { LANGS } from '../lib/i18n';
import { toast, ZelligeBand } from '../components/ui';

type Step = 'email' | 'code' | 'link' | 'name';

export function Login() {
  const { t, login, prefs, updatePrefs } = useSession();
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [devCode, setDevCode] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ token: string; user: Me } | null>(null);
  const [name, setName] = useState('');

  const fail = (e: unknown) => toast(t(e instanceof ApiError ? e.code : 'ERROR'));

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const finish = (r: { token: string; user: Me; isNew: boolean }) => {
    if (r.isNew) {
      setPending(r);
      setName(r.user.name);
      setStep('name');
    } else {
      login(r.token, r.user);
      goAfter();
    }
  };

  const goAfter = () => {
    const after = sessionStorage.getItem('ramy.after');
    if (after) {
      sessionStorage.removeItem('ramy.after');
      navigate(after, { replace: true });
    }
  };

  const sendCode = (e?: FormEvent) => {
    e?.preventDefault();
    run(async () => {
      const r = await api<{ devCode?: string }>('/api/auth/email', { body: { email } });
      setDevCode(r.devCode ?? null);
      setCode('');
      setStep('code');
    });
  };

  const verify = (e?: FormEvent) => {
    e?.preventDefault();
    run(async () => finish(await api('/api/auth/verify', { body: { email, code } })));
  };

  const link = (e: FormEvent) => {
    e.preventDefault();
    run(async () => finish(await api('/api/auth/link', { body: { code } })));
  };

  const saveName = (e: FormEvent) => {
    e.preventDefault();
    if (!pending) return;
    run(async () => {
      setToken(pending.token);
      const r = await api<{ user: Me }>('/api/me', { method: 'PATCH', body: { name, prefs: { lang: prefs.lang } } });
      login(pending.token, r.user);
      goAfter();
    });
  };

  return (
    <div className="login-page">
      <div className="login-hero">
        <img src="/pwa-192x192.png" alt="" className="login-logo" />
        <h1 className="brand">Ramy Tounsi</h1>
        <p className="tagline">{t('tagline')}</p>
      </div>
      <div className="panel login-panel">
        <ZelligeBand />
        <div className="lang-row">
          {LANGS.map((l) => (
            <button key={l.id} className={`chip ${prefs.lang === l.id ? 'on' : ''}`} onClick={() => updatePrefs({ lang: l.id })}>
              {l.label}
            </button>
          ))}
        </div>

        {step === 'email' && (
          <form onSubmit={sendCode} className="stack">
            <label className="label">{t('emailLabel')}</label>
            <input className="input" type="email" inputMode="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nom@gmail.com" />
            <button className="btn primary big" disabled={busy || !email}>
              {t('sendCode')}
            </button>
            <button type="button" className="link-btn" onClick={() => { setCode(''); setStep('link'); }}>
              {t('haveLinkCode')}
            </button>
          </form>
        )}

        {step === 'code' && (
          <form onSubmit={verify} className="stack">
            <p className="muted center">{t('codeSent', { email })}</p>
            <input
              className="input code-input"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              autoFocus
              onChange={(e) => {
                const v = e.target.value.replace(/\D/g, '').slice(0, 6);
                setCode(v);
              }}
              placeholder="••••••"
            />
            {devCode && <p className="dev-code">{t('devCode', { code: devCode })}</p>}
            <button className="btn primary big" disabled={busy || code.length !== 6}>
              {t('verify')}
            </button>
            <p className="muted small center">{t('checkSpam')}</p>
            <div className="row-between">
              <button type="button" className="link-btn" onClick={() => setStep('email')}>
                ← {t('changeEmail')}
              </button>
              <button type="button" className="link-btn" disabled={busy} onClick={() => sendCode()}>
                ↻ {t('sendCode')}
              </button>
            </div>
          </form>
        )}

        {step === 'link' && (
          <form onSubmit={link} className="stack">
            <label className="label">{t('linkCodeLabel')}</label>
            <input
              className="input code-input"
              autoCapitalize="characters"
              maxLength={6}
              value={code}
              autoFocus
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ABC123"
            />
            <button className="btn primary big" disabled={busy || code.length !== 6}>
              {t('linkLogin')}
            </button>
            <button type="button" className="link-btn" onClick={() => setStep('email')}>
              {t('backToEmail')}
            </button>
          </form>
        )}

        {step === 'name' && (
          <form onSubmit={saveName} className="stack">
            <label className="label">{t('chooseName')}</label>
            <input className="input" maxLength={16} value={name} autoFocus onChange={(e) => setName(e.target.value)} />
            <button className="btn primary big" disabled={busy || !name.trim()}>
              {t('continue')}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
