import { useEffect, useRef, useState, type PointerEvent as RPointerEvent, type WheelEvent } from 'react';
import { useSession } from '../lib/session';
import { Modal } from './ui';
import { Icon } from './Icon';
import { observeSize } from '../lib/compat';

const OUT = 256;

/**
 * Position a photo inside the round avatar frame before saving (drag to move, slider / pinch / wheel to zoom),
 * like Facebook's profile picture editor. Exports a 256px square webp/jpeg.
 */
export function AvatarCropper({ file, onCancel, onSave }: { file: File; onCancel: () => void; onSave: (dataUrl: string) => void }) {
  const { t } = useSession();
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const stageRef = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(280);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => setImg(i);
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    return observeSize(el, () => setSize(el.clientWidth));
  }, []);

  const circle = size * 0.84;
  const base = img ? circle / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const dw = img ? img.naturalWidth * base * zoom : 0;
  const dh = img ? img.naturalHeight * base * zoom : 0;

  // the photo must always cover the whole circle
  const clamp = (p: { x: number; y: number }, z = zoom) => {
    if (!img) return p;
    const w = img.naturalWidth * base * z;
    const h = img.naturalHeight * base * z;
    const mx = Math.max(0, (w - circle) / 2);
    const my = Math.max(0, (h - circle) / 2);
    return { x: Math.max(-mx, Math.min(mx, p.x)), y: Math.max(-my, Math.min(my, p.y)) };
  };

  const setZoomClamped = (z: number) => {
    const nz = Math.max(1, Math.min(4, z));
    setZoom(nz);
    setPos((p) => clamp(p, nz));
  };

  const onDown = (e: RPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const onMove = (e: RPointerEvent<HTMLDivElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      setZoomClamped((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist);
      return;
    }
    setPos((p) => clamp({ x: p.x + e.clientX - prev.x, y: p.y + e.clientY - prev.y }));
  };
  const onUp = (e: RPointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };
  const onWheel = (e: WheelEvent) => setZoomClamped(zoom * (e.deltaY < 0 ? 1.08 : 0.92));

  const save = () => {
    if (!img) return;
    setSaving(true);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = OUT;
    const ctx = canvas.getContext('2d')!;
    const k = OUT / circle;
    ctx.translate(OUT / 2 + pos.x * k, OUT / 2 + pos.y * k);
    ctx.scale(base * zoom * k, base * zoom * k);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    const webp = canvas.toDataURL('image/webp', 0.85);
    onSave(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', 0.85));
  };

  return (
    <Modal onClose={onCancel} className="cropper-modal">
      <h3 className="cropper-title">{t('cropTitle')}</h3>
      <div
        ref={stageRef}
        className="crop-stage"
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onWheel={onWheel}
      >
        {img ? (
          <img
            src={img.src}
            alt=""
            draggable={false}
            className="crop-img"
            style={{ width: dw, height: dh, transform: `translate(calc(-50% + ${pos.x}px), calc(-50% + ${pos.y}px))` }}
          />
        ) : (
          <div className="dots"><span /><span /><span /></div>
        )}
        <div className="crop-mask" style={{ width: circle, height: circle }} aria-hidden />
      </div>
      <p className="muted small center">{t('cropHint')}</p>
      <div className="crop-zoom">
        <Icon name="minus" size={18} />
        <input type="range" className="slider" min={1} max={4} step={0.01} value={zoom} onChange={(e) => setZoomClamped(Number(e.target.value))} aria-label="zoom" />
        <Icon name="plus" size={18} />
      </div>
      <div className="row center">
        <button className="btn ghost" onClick={onCancel}>{t('cancel')}</button>
        <button className="btn primary" disabled={!img || saving} onClick={save}>
          <Icon name="check" /> {t('save')}
        </button>
      </div>
    </Modal>
  );
}
