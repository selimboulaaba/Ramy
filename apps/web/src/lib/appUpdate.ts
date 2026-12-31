import { registerSW } from 'virtual:pwa-register';

const inGame = () => !!document.querySelector('.table-page');
/** Reloads now, or as soon as the player is no longer at a table. */
const reloadWhenIdle = () => (inGame() ? setTimeout(reloadWhenIdle, 10_000) : location.reload());

/**
 * Keeps the installed app on the latest version. A service worker serves the app from its cache, so a browser could
 * keep starting an old build long after a fix was deployed. A new service worker now takes over by itself
 * (skipWaiting + clientsClaim in vite.config.ts): it must not wait for the page to allow it, because an old cached
 * build never would. The page then reloads to run the new code, just not in the middle of a game.
 */
export function startAppUpdates() {
  if (!('serviceWorker' in navigator)) return;
  // on a first visit the first worker to take control is just the install; any later one is a new version
  let firstInstall = !navigator.serviceWorker.controller;
  let reloading = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (firstInstall) {
      firstInstall = false;
      return;
    }
    if (reloading) return;
    reloading = true;
    reloadWhenIdle();
  });
  // a new version can remove the files of the old one: a page still on the old code reloads instead of breaking
  window.addEventListener('vite:preloadError', (e) => {
    e.preventDefault();
    reloadWhenIdle();
  });
  registerSW({
    immediate: true,
    onRegisteredSW(_url, reg) {
      // the app can stay open for days: look for a new version every 30 minutes and when it comes back to the front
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
