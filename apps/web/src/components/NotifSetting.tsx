import { useEffect, useState } from 'react';
import { useSession } from '../lib/session';
import { type PushState, disablePush, enablePush, pushState } from '../lib/push';
import { Button, IconButton, Toggle, toast } from './ui';

/** "Notify me when it's my turn" switch. */
export function NotifSetting() {
  const { t } = useSession();
  const [state, setState] = useState<PushState | null>(null);
  useEffect(() => {
    pushState().then(setState);
  }, []);
  if (!state) return null;

  const change = async (on: boolean) => {
    if (!on) {
      await disablePush();
      return setState('default');
    }
    try {
      const next = await enablePush();
      setState(next);
      if (next === 'denied') toast(t('notifBlocked'));
      if (next === 'unsupported') toast(t('notifUnsupported'));
    } catch {
      toast(t('ERROR'));
    }
  };

  return (
    <div className="setting-row">
      <span>
        {t('notifOn')}
        {state === 'denied' && <span className="setting-note">{t('notifBlocked')}</span>}
        {state === 'unsupported' && <span className="setting-note">{t('notifUnsupported')}</span>}
      </span>
      <Toggle label={t('notifOn')} value={state === 'enabled'} disabled={state === 'denied' || state === 'unsupported'} onChange={change} />
    </div>
  );
}

/** One-time banner on the table inviting the player to turn notifications on. */
export function NotifBanner() {
  const { t } = useSession();
  const [state, setState] = useState<PushState | null>(null);
  const [hidden, setHidden] = useState(() => sessionStorage.getItem('ramy.notifBanner') === 'no');
  useEffect(() => {
    pushState().then(setState);
  }, []);
  if (hidden || state !== 'default') return null;
  const close = () => {
    sessionStorage.setItem('ramy.notifBanner', 'no');
    setHidden(true);
  };
  return (
    <div className="notif-banner" role="status">
      <div className="grow">
        <b>{t('notifOn')}</b>
        <span>{t('notifHint')}</span>
      </div>
      <Button
        variant="gold"
        size="sm"
        onClick={async () => {
          const next = await enablePush().catch(() => 'default' as PushState);
          setState(next);
          if (next === 'enabled') toast(t('notifEnabled'), 'ok');
          close();
        }}
      >
        {t('notifEnable')}
      </Button>
      <IconButton icon="close" size={16} variant="plain" className="small-x" label="close" onClick={close} />
    </div>
  );
}
