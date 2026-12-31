import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type Me, ApiError, api, setToken } from '../lib/api';
import { useSession } from '../lib/session';
import { LANGS } from '../lib/i18n';
import { Button, Chip, Form, LinkButton, TextField, TextInput, toast, ZelligeBand } from '../components/ui';

type Step = 'email' | 'code' | 'link' | 'name';

export function Login({ onSolo }: { onSolo?: () => void }) {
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

  const sendCode = () => {
    run(async () => {
      const r = await api<{ devCode?: string }>('/api/auth/email', { body: { email } });
      setDevCode(r.devCode ?? null);
      setCode('');
      setStep('code');
    });
  };

  const verify = () => {
    run(async () => finish(await api('/api/auth/verify', { body: { email, code } })));
  };

  const link = () => {
    run(async () => finish(await api('/api/auth/link', { body: { code } })));
  };

  const saveName = () => {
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
            <Chip key={l.id} active={prefs.lang === l.id} onClick={() => updatePrefs({ lang: l.id })}>
              {l.label}
            </Chip>
          ))}
        </div>

        {step === 'email' && (
          <Form onSubmit={() => email && sendCode()}>
            <TextField label={t('emailLabel')} type="email" inputMode="email" autoComplete="email" value={email} onValue={setEmail} placeholder="nom@gmail.com" />
            <Button submit size="lg" loading={busy} disabled={!email}>
              {t('sendCode')}
            </Button>
            <LinkButton onClick={() => { setCode(''); setStep('link'); }}>
              {t('haveLinkCode')}
            </LinkButton>
          </Form>
        )}

        {step === 'code' && (
          <Form onSubmit={() => code.length === 6 && verify()}>
            <p className="muted center">{t('codeSent', { email })}</p>
            <TextInput
              code
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label={t('codeSent', { email })}
              maxLength={6}
              value={code}
              autoFocus
              onValue={(v) => setCode(v.replace(/\D/g, '').slice(0, 6))}
              placeholder="123456"
            />
            {devCode && <p className="dev-code">{t('devCode', { code: devCode })}</p>}
            <Button submit size="lg" loading={busy} disabled={code.length !== 6}>
              {t('verify')}
            </Button>
            <p className="muted small center">{t('checkSpam')}</p>
            <div className="row-between">
              <LinkButton onClick={() => setStep('email')}>
                {t('changeEmail')}
              </LinkButton>
              <LinkButton disabled={busy} onClick={() => sendCode()}>
                {t('sendCode')}
              </LinkButton>
            </div>
          </Form>
        )}

        {step === 'link' && (
          <Form onSubmit={() => code.length === 6 && link()}>
            <TextField
              label={t('linkCodeLabel')}
              code
              autoCapitalize="characters"
              maxLength={6}
              value={code}
              autoFocus
              onValue={(v) => setCode(v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ABC123"
            />
            <Button submit size="lg" loading={busy} disabled={code.length !== 6}>
              {t('linkLogin')}
            </Button>
            <LinkButton onClick={() => setStep('email')}>
              {t('backToEmail')}
            </LinkButton>
          </Form>
        )}

        {step === 'name' && (
          <Form onSubmit={() => name.trim() && saveName()}>
            <TextField label={t('chooseName')} maxLength={16} value={name} autoFocus onValue={setName} />
            <Button submit size="lg" loading={busy} disabled={!name.trim()}>
              {t('continue')}
            </Button>
          </Form>
        )}
      </div>
      {onSolo && step !== 'name' && (
        <LinkButton className="login-solo" onClick={onSolo}>
          {t('playOffline')}
        </LinkButton>
      )}
    </div>
  );
}
