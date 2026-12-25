import { api } from './api';

export type PushState = 'unsupported' | 'default' | 'denied' | 'enabled';

const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

function urlBase64ToUint8Array(base64: string) {
  const padding = '='.repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
}

async function registration() {
  if (!supported()) return null;
  return (await navigator.serviceWorker.getRegistration().catch(() => undefined)) ?? null;
}

export async function pushState(): Promise<PushState> {
  try {
    const reg = await registration();
    if (!reg) return 'unsupported';
    if (Notification.permission === 'denied') return 'denied';
    const sub = await reg.pushManager.getSubscription();
    return sub && Notification.permission === 'granted' ? 'enabled' : 'default';
  } catch {
    // e.g. Firefox private windows: the push service is not available
    return 'unsupported';
  }
}

/** Ask permission (must be called from a tap) and register this device for "your turn" notifications. */
export async function enablePush(): Promise<PushState> {
  try {
    return await subscribe();
  } catch {
    return 'unsupported';
  }
}

async function subscribe(): Promise<PushState> {
  const reg = await registration();
  if (!reg) return 'unsupported';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return perm === 'denied' ? 'denied' : 'default';
  const { key } = await api<{ key: string }>('/api/push/key');
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key) }));
  await api('/api/push/subscribe', { body: { subscription: sub.toJSON() } });
  return 'enabled';
}

export async function disablePush() {
  const reg = await registration();
  const sub = await reg?.pushManager.getSubscription().catch(() => null);
  if (!sub) return;
  await api('/api/push/unsubscribe', { body: { endpoint: sub.endpoint } }).catch(() => {});
  await sub.unsubscribe();
}
