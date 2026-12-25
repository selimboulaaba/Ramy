/** Small helpers so the app also runs on older Safari / Android browsers. */

/** Calls `cb` when the element is resized (ResizeObserver, or window resize where it is missing). */
export function observeSize(el: Element, cb: () => void): () => void {
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(cb);
    ro.observe(el);
    return () => ro.disconnect();
  }
  cb();
  window.addEventListener('resize', cb);
  window.addEventListener('orientationchange', cb);
  return () => {
    window.removeEventListener('resize', cb);
    window.removeEventListener('orientationchange', cb);
  };
}

/** AudioContext, with the old webkit prefix for Safari < 14.1. */
export function createAudioContext(): AudioContext | null {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  return Ctor ? new Ctor() : null;
}

/** MediaQueryList change listener (Safari < 14 only has addListener). */
export function onMediaChange(mq: MediaQueryList, cb: () => void): () => void {
  if (typeof mq.addEventListener === 'function') {
    mq.addEventListener('change', cb);
    return () => mq.removeEventListener('change', cb);
  }
  mq.addListener(cb);
  return () => mq.removeListener(cb);
}

export const canAnimate = (el: Element | null | undefined): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === 'function';
