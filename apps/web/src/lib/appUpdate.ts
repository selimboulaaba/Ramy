import { registerSW } from 'virtual:pwa-register';

/**
 * Keeps the installed app on the latest version. A service worker serves the app from its cache, so a phone (Chrome
 * especially) could keep starting an old build long after a fix was deployed. New versions now apply by themselves,
 * just not in the middle of a game: then they wait until the player leaves the table.
 */
export function startAppUpdates() {
  if (!('serviceWorker' in navigator)) return;
  let waiting = false;
  const inGame = () => !!document.querySelector('.table-page');
  const updateSW = registerSW({
    immediate: true,
    onNeedRefresh() {
      if (waiting) return;
      waiting = true;
      const apply = () => (inGame() ? setTimeout(apply, 10_000) : void updateSW(true));
      apply();
    },
    onRegisteredSW(_url, reg) {
      // phones keep the app open for days: look for a new version every 30 minutes and when it comes back to the front
      if (!reg) return;
      setInterval(() => reg.update().catch(() => {}), 30 * 60_000);
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    },
  });
}

/** Drops the service worker and every cache, then reloads: the page comes back fresh from the network. */
export async function hardReload() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = (await caches?.keys()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch {
    /* nothing cached, or storage blocked */
  }
  location.reload();
}

const HEALED = 'ramy.healed';

/**
 * Is this page an old cached build? Compares our own script with the one in the live index.html.
 * If so (once per session), clears the cache and reloads with the current version.
 */
export async function healIfStale(): Promise<boolean> {
  try {
    if (!navigator.serviceWorker?.controller || sessionStorage.getItem(HEALED)) return false;
    const mine = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.getAttribute('src');
    if (!mine) return false;
    // a plain fetch with a query string skips the service worker's cached copy of the page
    const html = await fetch(`/?fresh=${Date.now()}`, { cache: 'no-store' }).then((r) => (r.ok ? r.text() : ''));
    const live = html.match(/<script[^>]+type="module"[^>]+src="([^"]*\/assets\/index-[^"]+)"/)?.[1];
    if (!live || live === mine) return false;
    sessionStorage.setItem(HEALED, '1');
    await hardReload();
    return true;
  } catch {
    return false;
  }
}
