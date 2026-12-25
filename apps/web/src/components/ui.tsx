import { useEffect, useState, type ReactNode } from 'react';
import { avatarUrl } from '../lib/api';
import { Icon } from './Icon';

const PALETTE = ['#0b5ea8', '#b3261e', '#1f7a4d', '#d17a00', '#6b2fa3', '#0f8b8d', '#a3175a', '#5b6b1f'];
const colorFor = (s: string) => PALETTE[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % PALETTE.length];

export function Avatar({ id, name, ver, size = 44, bot }: { id: string | null; name: string; ver?: number; size?: number; bot?: boolean }) {
  const [failed, setFailed] = useState(false);
  const url = id && ver ? avatarUrl(id, ver) : null;
  useEffect(() => setFailed(false), [url]);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (url && !failed) return <img className="avatar" src={url} alt={name} style={style} onError={() => setFailed(true)} />;
  return (
    <div className="avatar initial" style={{ ...style, background: bot ? '#5d4a36' : colorFor(name) }}>
      {bot ? <Icon name="robot" size={size * 0.55} /> : (name.trim()[0] ?? '?').toUpperCase()}
    </div>
  );
}

/** Keeps the page behind an overlay still, and closes the overlay on Escape. */
export function useOverlay(onClose?: () => void) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose?.();
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);
}

export function Modal({ children, onClose, title, className = '' }: { children: ReactNode; onClose?: () => void; title?: ReactNode; className?: string }) {
  useOverlay(onClose);
  return (
    <div className="modal-bg" onClick={onClose}>
      <div className={`modal ${className}`} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {(title || onClose) && (
          <div className={`modal-head ${title ? '' : 'bare'}`}>
            {title && <h2 className="modal-title">{title}</h2>}
            {onClose && (
              <button className="modal-x" onClick={onClose} aria-label="close">
                <Icon name="close" size={18} />
              </button>
            )}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** Tile row with a Tunisian zellige band, used as a decorative header divider. */
export const ZelligeBand = () => <div className="zellige-band" aria-hidden />;

export function Segmented<T extends string | number>({ value, options, onChange, disabled }: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div className={`seg ${disabled ? 'disabled' : ''}`}>
      {options.map((o) => (
        <button key={String(o.value)} className={o.value === value ? 'on' : ''} disabled={disabled} onClick={() => onChange(o.value)} type="button">
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange, disabled }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean }) {
  return (
    <button type="button" className={`toggle ${value ? 'on' : ''}`} disabled={disabled} onClick={() => onChange(!value)} aria-pressed={value}>
      <span />
    </button>
  );
}

let toastFn: ((msg: string, kind?: 'err' | 'ok') => void) | null = null;
export const toast = (msg: string, kind: 'err' | 'ok' = 'err') => toastFn?.(msg, kind);

export function Toaster() {
  const [items, setItems] = useState<{ id: number; msg: string; kind: string }[]>([]);
  useEffect(() => {
    let n = 0;
    toastFn = (msg, kind = 'err') => {
      const id = ++n;
      setItems((l) => [...l.slice(-2), { id, msg, kind }]);
      setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 2600);
    };
    return () => {
      toastFn = null;
    };
  }, []);
  return (
    <div className="toaster">
      {items.map((i) => (
        <div key={i.id} className={`toast ${i.kind}`}>
          {i.msg}
        </div>
      ))}
    </div>
  );
}
