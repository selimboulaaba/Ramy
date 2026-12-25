import { canAnimate } from './compat';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

const center = (r: DOMRect) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });

const EASE_OUT = 'cubic-bezier(.2,.85,.25,1)';

/**
 * FLIP: the element is already at its final place; make it look like it travelled there from `from`.
 */
export function flyFrom(el: Element | null | undefined, from: DOMRect | null | undefined, opts: { duration?: number; delay?: number; rotate?: number; scale?: number } = {}) {
  if (!canAnimate(el) || !from || reduced()) return;
  const to = el.getBoundingClientRect();
  const a = center(from);
  const b = center(to);
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  if (Math.abs(dx) + Math.abs(dy) < 4) return;
  const scale = opts.scale ?? Math.max(0.5, Math.min(1.4, from.width / Math.max(1, to.width)));
  (el as HTMLElement).animate(
    [
      { transform: `translate(${dx}px, ${dy}px) rotate(${opts.rotate ?? 0}deg) scale(${scale})`, zIndex: 300 },
      { transform: 'translate(0, 0) rotate(0) scale(1)', zIndex: 300 },
    ],
    { duration: opts.duration ?? 420, delay: opts.delay ?? 0, easing: EASE_OUT, fill: 'backwards', composite: 'add' as CompositeOperation },
  );
}

/**
 * Animates a temporary copy of `source` flying from one rectangle to another (used when the real card disappears,
 * e.g. an opponent drawing a card into their hidden hand).
 */
export function ghostFly(source: Element | null | undefined, from: DOMRect | null | undefined, to: DOMRect | null | undefined, opts: { duration?: number; endScale?: number } = {}) {
  if (!source || !from || !to || reduced() || !canAnimate(document.body)) return;
  const ghost = source.cloneNode(true) as HTMLElement;
  ghost.removeAttribute('data-card');
  Object.assign(ghost.style, {
    position: 'fixed',
    left: `${from.left}px`,
    top: `${from.top}px`,
    width: `${from.width}px`,
    height: `${from.height}px`,
    margin: '0',
    zIndex: '400',
    pointerEvents: 'none',
    ['--cw' as string]: `${from.width}px`,
  });
  document.body.appendChild(ghost);
  const a = center(from);
  const b = center(to);
  const anim = ghost.animate(
    [
      { transform: 'translate(0,0) rotate(0) scale(1)', opacity: 1 },
      { transform: `translate(${(b.x - a.x) * 0.5}px, ${(b.y - a.y) * 0.5 - 30}px) rotate(-12deg) scale(0.9)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${b.x - a.x}px, ${b.y - a.y}px) rotate(-20deg) scale(${opts.endScale ?? 0.45})`, opacity: 0.2 },
    ],
    { duration: opts.duration ?? 520, easing: 'cubic-bezier(.4,.1,.3,1)' },
  );
  anim.onfinish = anim.oncancel = () => ghost.remove();
}

/** Small "landing" bounce, e.g. when a card joins a meld. */
export function bump(el: Element | null | undefined, delay = 0) {
  if (!canAnimate(el) || reduced()) return;
  el.animate(
    [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
    { duration: 320, delay, easing: 'ease-out', composite: 'add' as CompositeOperation },
  );
}
