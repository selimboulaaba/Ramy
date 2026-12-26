/**
 * The app's component kit. Pages build only from these — no raw buttons, inputs, sliders or browser dialogs.
 */
import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type InputHTMLAttributes,
  type KeyboardEvent as RKeyboardEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
} from 'react';
import { Link } from 'react-router-dom';
import { avatarUrl } from '../lib/api';
import { Icon, type IconName } from './Icon';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');

/* ---------------------------------------------------------------- identity */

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

/* ---------------------------------------------------------------- pressables */

type PressProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'type'> & { submit?: boolean };

/** Unstyled clickable surface, for custom tappable things (rows, swatches, avatars). */
export const Pressable = forwardRef<HTMLButtonElement, PressProps>(function Pressable({ submit, className, ...rest }, ref) {
  return <button ref={ref} type={submit ? 'submit' : 'button'} className={cx('pressable', className)} {...rest} />;
});

export type ButtonVariant = 'primary' | 'secondary' | 'gold' | 'ghost' | 'danger' | 'dangerGhost' | 'whatsapp';

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary: 'primary',
  secondary: 'secondary',
  gold: 'gold',
  ghost: 'ghost',
  danger: 'danger',
  dangerGhost: 'danger ghost',
  whatsapp: 'whatsapp',
};

export const Button = forwardRef<
  HTMLButtonElement,
  PressProps & { variant?: ButtonVariant; size?: 'sm' | 'md' | 'lg'; icon?: IconName; iconSize?: number; loading?: boolean; block?: boolean }
>(function Button({ variant = 'primary', size = 'md', icon, iconSize, loading, block, className, children, disabled, ...rest }, ref) {
  const is = iconSize ?? (size === 'sm' ? 16 : 20);
  return (
    <Pressable
      ref={ref}
      className={cx('btn', VARIANT_CLASS[variant], size === 'sm' && 'sm', size === 'lg' && 'big', block && 'block', loading && 'loading', className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading ? <span className="btn-spinner" aria-hidden /> : icon && <Icon name={icon} size={is} />}
      {children}
    </Pressable>
  );
});

/** A router link dressed as a button. */
export function ButtonLink({ to, variant = 'primary', size = 'md', icon, className, children }: {
  to: string;
  variant?: ButtonVariant;
  size?: 'sm' | 'md' | 'lg';
  icon?: IconName;
  className?: string;
  children: ReactNode;
}) {
  return (
    <Link to={to} className={cx('btn', VARIANT_CLASS[variant], size === 'sm' && 'sm', size === 'lg' && 'big', className)}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} />}
      {children}
    </Link>
  );
}

/** Square icon-only control; `label` is required for screen readers and the tooltip. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  PressProps & { icon: IconName; label: string; variant?: 'soft' | 'plain' | 'bare'; size?: number; badge?: ReactNode; badgeTone?: 'danger' | 'live' }
>(function IconButton({ icon, label, variant = 'bare', size = 20, badge, badgeTone = 'danger', className, children, ...rest }, ref) {
  return (
    <Pressable ref={ref} className={cx('icon-btn', variant !== 'bare' && variant, className)} aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={size} />
      {children}
      {badge !== undefined && badge !== null && badge !== 0 && <span className={cx('badge-dot', badgeTone === 'live' && 'live')}>{badge}</span>}
    </Pressable>
  );
});

/** Pill-shaped secondary action or filter. */
export const Chip = forwardRef<HTMLButtonElement, PressProps & { active?: boolean; tone?: 'bad'; icon?: IconName; iconSize?: number; label?: string }>(
  function Chip({ active, tone, icon, iconSize = 15, label, className, children, ...rest }, ref) {
    const iconOnly = !children && !!icon;
    return (
      <Pressable
        ref={ref}
        className={cx('chip', active && 'on', tone === 'bad' && 'bad', iconOnly && 'icon-chip', className)}
        aria-pressed={active}
        aria-label={iconOnly ? label : undefined}
        title={label}
        {...rest}
      >
        {icon && <Icon name={icon} size={iconSize} />}
        {children}
      </Pressable>
    );
  },
);

/** Inline text action, underlined. */
export const LinkButton = forwardRef<HTMLButtonElement, PressProps & { align?: 'left' | 'center' }>(function LinkButton({ align, className, ...rest }, ref) {
  return <Pressable ref={ref} className={cx('link-btn', align === 'left' && 'left', className)} {...rest} />;
});

/* ---------------------------------------------------------------- fields */

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'size'> & {
  onValue?: (v: string) => void;
  /** Uppercase letters/digits code entry with big spaced characters. */
  code?: boolean | 'small';
};

export const TextInput = forwardRef<HTMLInputElement, InputProps>(function TextInput({ onValue, code, className, ...rest }, ref) {
  return (
    <input
      ref={ref}
      className={cx('input', code && 'code-input', code === 'small' && 'small', className)}
      onChange={(e) => onValue?.(e.target.value)}
      {...rest}
    />
  );
});

/** Labelled text field with an optional hint line. */
export const TextField = forwardRef<HTMLInputElement, InputProps & { label: ReactNode; hint?: ReactNode }>(function TextField({ label, hint, id, ...rest }, ref) {
  const autoId = useRef(`f${Math.random().toString(36).slice(2, 8)}`).current;
  const fid = id ?? autoId;
  return (
    <div className="field">
      <label className="label" htmlFor={fid}>{label}</label>
      <TextInput ref={ref} id={fid} {...rest} />
      {hint && <div className="field-hint">{hint}</div>}
    </div>
  );
});

/** A form that never reloads the page. */
export function Form({ onSubmit, className = 'stack', children }: { onSubmit: () => void; className?: string; children: ReactNode }) {
  return (
    <form
      className={className}
      onSubmit={(e: FormEvent) => {
        e.preventDefault();
        onSubmit();
      }}
      noValidate
    >
      {children}
    </form>
  );
}

/** Text field fused with its submit button (room code, friend code, chat). */
export function ActionField({ value, onValue, onSubmit, placeholder, maxLength, code, inputMode, autoCapitalize, enterKeyHint, actionLabel, actionIcon, actionVariant = 'primary', canSubmit, busy, className }: {
  value: string;
  onValue: (v: string) => void;
  onSubmit: () => void;
  placeholder?: string;
  maxLength?: number;
  code?: boolean | 'small';
  inputMode?: InputHTMLAttributes<HTMLInputElement>['inputMode'];
  autoCapitalize?: string;
  enterKeyHint?: InputHTMLAttributes<HTMLInputElement>['enterKeyHint'];
  actionLabel: ReactNode;
  actionIcon?: IconName;
  actionVariant?: ButtonVariant;
  canSubmit: boolean;
  busy?: boolean;
  className?: string;
}) {
  return (
    <Form onSubmit={() => canSubmit && !busy && onSubmit()} className={cx('join-form', className)}>
      <TextInput
        value={value}
        onValue={onValue}
        placeholder={placeholder}
        aria-label={placeholder}
        maxLength={maxLength}
        code={code}
        inputMode={inputMode}
        autoCapitalize={autoCapitalize}
        enterKeyHint={enterKeyHint}
      />
      <Button submit variant={actionVariant} icon={actionIcon} disabled={!canSubmit} loading={busy}>
        {actionLabel}
      </Button>
    </Form>
  );
}

/** Hidden file input behind any trigger you render. */
export function FilePicker({ accept, onPick, children }: { accept?: string; onPick: (f: File) => void; children: (open: () => void) => ReactNode }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      {children(() => ref.current?.click())}
      <input
        ref={ref}
        type="file"
        accept={accept}
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(f);
          e.target.value = '';
        }}
      />
    </>
  );
}

/* ---------------------------------------------------------------- choice controls */

export function Segmented<T extends string | number>({ value, options, onChange, disabled, label }: {
  value: T;
  options: { value: T; label: ReactNode }[];
  onChange: (v: T) => void;
  disabled?: boolean;
  label?: string;
}) {
  return (
    <div className={cx('seg', disabled && 'disabled')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <Pressable key={String(o.value)} className={o.value === value ? 'on' : ''} disabled={disabled} onClick={() => onChange(o.value)} role="radio" aria-checked={o.value === value}>
          {o.label}
        </Pressable>
      ))}
    </div>
  );
}

export function Toggle({ value, onChange, disabled, label }: { value: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <Pressable className={cx('toggle', value && 'on')} disabled={disabled} onClick={() => onChange(!value)} role="switch" aria-checked={value} aria-label={label}>
      <span />
    </Pressable>
  );
}

/** Custom range slider: drag, tap the track, or use the arrow keys. */
export function Slider({ value, onChange, min = 0, max = 1, step = 0.01, label, className }: {
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  label: string;
  className?: string;
}) {
  const track = useRef<HTMLDivElement>(null);
  const clamp = (v: number) => Math.min(max, Math.max(min, Math.round((v - min) / step) * step + min));
  const pct = ((value - min) / (max - min)) * 100;
  const fromPointer = (clientX: number) => {
    const r = track.current!.getBoundingClientRect();
    onChange(clamp(min + ((clientX - r.left) / r.width) * (max - min)));
  };
  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    fromPointer(e.clientX);
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e.clientX);
  };
  const onKey = (e: RKeyboardEvent<HTMLDivElement>) => {
    const big = (max - min) / 10;
    const next =
      e.key === 'ArrowRight' || e.key === 'ArrowUp' ? value + step
      : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? value - step
      : e.key === 'PageUp' ? value + big
      : e.key === 'PageDown' ? value - big
      : e.key === 'Home' ? min
      : e.key === 'End' ? max
      : null;
    if (next === null) return;
    e.preventDefault();
    onChange(clamp(next));
  };
  return (
    <div
      ref={track}
      className={cx('slider', className)}
      role="slider"
      tabIndex={0}
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={Number(value.toFixed(2))}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onKeyDown={onKey}
    >
      <span className="slider-rail" />
      <span className="slider-fill" style={{ width: `${pct}%` }} />
      <span className="slider-thumb" style={{ left: `${pct}%` }} />
    </div>
  );
}

/* ---------------------------------------------------------------- layout */

export function PageHeader({ title, back, backLabel = 'back', actions }: { title: ReactNode; back?: string | (() => void); backLabel?: string; actions?: ReactNode }) {
  return (
    <header className="page-head">
      {typeof back === 'string' ? (
        <Link to={back} className="back" aria-label={backLabel}><Icon name="back" /></Link>
      ) : back ? (
        <Pressable className="back" onClick={back} aria-label={backLabel}><Icon name="back" /></Pressable>
      ) : null}
      <h2 className="grow">{title}</h2>
      {actions}
    </header>
  );
}

export function Panel({ title, aside, className, children }: { title?: ReactNode; aside?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section className={cx('panel', className)}>
      {(title || aside) && (
        <div className="panel-head">
          {title && <h3>{title}</h3>}
          {aside}
        </div>
      )}
      {children}
    </section>
  );
}

/** Label on the left, control on the right (or below with `stacked`). */
export function SettingRow({ label, note, stacked, children }: { label: ReactNode; note?: ReactNode; stacked?: boolean; children: ReactNode }) {
  return (
    <div className={cx('setting', stacked && 'col')}>
      <span>
        {label}
        {note && <span className="setting-note">{note}</span>}
      </span>
      {children}
    </div>
  );
}

/** Tile row with a Tunisian zellige band, used as a decorative header divider. */
export const ZelligeBand = () => <div className="zellige-band" aria-hidden />;

export const Spinner = ({ light }: { light?: boolean }) => (
  <div className={cx('dots', light && 'light')} role="status" aria-label="loading">
    <span />
    <span />
    <span />
  </div>
);

export function EmptyState({ icon, children, action }: { icon: IconName; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty-state">
      <Icon name={icon} size={34} />
      <p>{children}</p>
      {action}
    </div>
  );
}

export interface MenuItem {
  icon: IconName;
  label: string;
  to?: string;
  onClick?: () => void;
  badge?: number;
}

/** Grouped list of navigation rows: icon, label, optional count, chevron. */
export function MenuList({ items, label }: { items: MenuItem[]; label?: string }) {
  return (
    <nav className="home-menu" aria-label={label}>
      {items.map((m) => {
        const inner = (
          <>
            <span className="menu-ico"><Icon name={m.icon} size={22} /></span>
            <span className="grow">{m.label}</span>
            <CountBadge value={m.badge ?? 0} />
            <Icon name="chevron" size={18} className="icon menu-chev" />
          </>
        );
        return m.to ? (
          <Link key={m.label} to={m.to} className="menu-row">{inner}</Link>
        ) : (
          <Pressable key={m.label} className="menu-row" onClick={m.onClick}>{inner}</Pressable>
        );
      })}
    </nav>
  );
}

export const CountBadge =({ value, tone = 'danger' }: { value: number; tone?: 'danger' | 'muted' }) =>
  value > 0 ? <span className={cx('count-badge', tone, 'num')}>{value}</span> : null;

/* ---------------------------------------------------------------- overlays */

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
      <div className={cx('modal', className)} role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
        {(title || onClose) && (
          <div className={cx('modal-head', !title && 'bare')}>
            {title && <h2 className="modal-title">{title}</h2>}
            {onClose && <IconButton className="modal-x" icon="close" size={18} label="close" onClick={onClose} />}
          </div>
        )}
        {children}
      </div>
    </div>
  );
}

/** Bottom sheet used on the table (chat, settings). */
export function Sheet({ title, onClose, className, children }: { title: ReactNode; onClose: () => void; className?: string; children: ReactNode }) {
  useOverlay(onClose);
  return (
    <div className="drawer-bg" onClick={onClose}>
      <div className={cx('drawer', className)} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="sheet-head">
          <h3>{title}</h3>
          <IconButton icon="close" variant="plain" label="close" onClick={onClose} />
        </div>
        {children}
      </div>
    </div>
  );
}

interface ConfirmOptions {
  title: ReactNode;
  message?: ReactNode;
  confirmLabel: ReactNode;
  cancelLabel: ReactNode;
  tone?: 'primary' | 'danger' | 'gold';
  icon?: IconName;
}

let confirmFn: ((o: ConfirmOptions) => Promise<boolean>) | null = null;

/** In-app replacement for window.confirm: `if (await confirmDialog({...})) …` */
export const confirmDialog = (o: ConfirmOptions) => confirmFn?.(o) ?? Promise.resolve(false);

/** Mounted once at the app root; renders whatever confirmDialog() asks for. */
export function ConfirmHost() {
  const [req, setReq] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  useEffect(() => {
    confirmFn = (o) => new Promise<boolean>((resolve) => setReq({ ...o, resolve }));
    return () => {
      confirmFn = null;
    };
  }, []);
  const answer = useCallback(
    (v: boolean) => {
      req?.resolve(v);
      setReq(null);
    },
    [req],
  );
  const cancel = useCallback(() => answer(false), [answer]);
  if (!req) return null;
  return (
    <Modal onClose={cancel} className="confirm-modal" title={req.title}>
      {req.message && <p className="confirm-message">{req.message}</p>}
      <div className="confirm-actions">
        <Button variant="ghost" onClick={cancel}>{req.cancelLabel}</Button>
        <Button variant={req.tone ?? 'primary'} icon={req.icon} onClick={() => answer(true)} autoFocus>
          {req.confirmLabel}
        </Button>
      </div>
    </Modal>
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
    <div className="toaster" role="status" aria-live="polite">
      {items.map((i) => (
        <div key={i.id} className={`toast ${i.kind}`}>
          {i.msg}
        </div>
      ))}
    </div>
  );
}
