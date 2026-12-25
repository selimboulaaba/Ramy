import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  type Action, type Card as CardT, type GameView, type Meld, type PlayerView,
  analyzeMeld, findBestMelds, findGoOut, findOpening, fitsOnTable, handTotal, isJoker, rankLabel,
  type GameState,
} from '@ramy/engine';
import { useSession } from '../lib/session';
import { tableById } from '../lib/themes';
import { REACTIONS } from '../lib/i18n';
import { buzz, sfx } from '../lib/sound';
import { flyFrom, ghostFly } from '../lib/motion';
import { observeSize } from '../lib/compat';
import { startAmbience, stopAmbience } from '../lib/sound';
import { explainInvalid, smartOrder } from '../lib/hand';
import { Standings, RoundTable } from '../components/Standings';
import { VoiceControls } from '../components/VoiceControls';
import { NotifBanner } from '../components/NotifSetting';
import { Card, CardBack } from '../components/Card';
import { Avatar, Modal, Segmented, toast } from '../components/ui';
import { Icon } from '../components/Icon';
import { Appearance } from '../components/Appearance';
import { SettingsForm } from '../components/SettingsForm';
import { Confetti } from '../components/Confetti';
import type { ChatMsg, Reaction, RoomPayload, VoiceApi } from './Room';

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const;
const suitSort = (a: CardT, b: CardT) =>
  isJoker(a) !== isJoker(b) ? (isJoker(a) ? 1 : -1) : SUIT_ORDER[a.suit ?? 'S'] - SUIT_ORDER[b.suit ?? 'S'] || a.rank - b.rank;
const rankSort = (a: CardT, b: CardT) => (isJoker(a) !== isJoker(b) ? (isJoker(a) ? 1 : -1) : a.rank - b.rank || SUIT_ORDER[a.suit!] - SUIT_ORDER[b.suit!]);

const SUIT_CHAR = { S: '♠', H: '♥', D: '♦', C: '♣' } as const;
const cardText = (c: CardT) => (isJoker(c) ? '★' : `${rankLabel(c.rank)}${SUIT_CHAR[c.suit!]}`);

function useNow(active: boolean) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!active) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [active]);
  return now;
}

/** Where each opponent sits on screen, relative to me (turn order goes counter-clockwise). */
function positionOf(rel: number, n: number): 'top' | 'left' | 'right' {
  if (n === 2) return 'top';
  if (n === 3) return rel === 1 ? 'right' : 'left';
  return rel === 1 ? 'right' : rel === 2 ? 'top' : 'left';
}

export function Table({ room, view, chat, reactions, voice, onLeave }: {
  room: RoomPayload;
  view: GameView;
  chat: ChatMsg[];
  reactions: Reaction[];
  voice: VoiceApi;
  onLeave: () => void;
}) {
  const { t, socket, prefs, user } = useSession();
  const theme = tableById(prefs.table);
  const me = view.me;
  const n = view.players.length;
  const myTurn = me >= 0 && view.turn === me && (view.phase === 'draw' || view.phase === 'play');
  const opened = me >= 0 && view.players[me].opened;
  const s = view.settings;

  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [staged, setStaged] = useState<string[][]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | 'scores' | 'chat' | 'menu'>(null);
  const [menuTab, setMenuTab] = useState<'look' | 'rules'>('look');
  const [groups, setGroups] = useState<Map<string, number> | null>(null);
  const [shake, setShake] = useState(0);
  const [hlMelds, setHlMelds] = useState<string[]>([]);
  const [bubbles, setBubbles] = useState<Record<string, { text: string; key: number }>>({});
  const lastBubble = useRef(chat.length ? chat[chat.length - 1].id : 0);

  // café ambience while seated at the table
  useEffect(() => {
    if (!prefs.sound || !prefs.ambience) return;
    const start = () => startAmbience();
    start();
    document.addEventListener('pointerdown', start, { once: true });
    return () => {
      document.removeEventListener('pointerdown', start);
      stopAmbience();
    };
  }, [prefs.sound, prefs.ambience]);

  // chat messages pop up as speech bubbles over the sender for a few seconds
  useEffect(() => {
    const fresh = chat.filter((m) => m.id > lastBubble.current);
    if (!fresh.length) return;
    lastBubble.current = fresh[fresh.length - 1].id;
    for (const m of fresh) {
      const key = m.id;
      setBubbles((b) => ({ ...b, [m.userId]: { text: m.text, key } }));
      // also in the centre feed, so a message is always readable even near the screen edges
      const logKey = -m.id;
      const who = m.userId === user?.id ? t('you') : m.name;
      setLog((l) => [...l.slice(-3), { key: logKey, text: `${who} : ${m.text}`, chat: true }]);
      setTimeout(() => setLog((l) => l.filter((x) => x.key !== logKey)), 6000);
      setTimeout(() => setBubbles((b) => (b[m.userId]?.key === key ? Object.fromEntries(Object.entries(b).filter(([u]) => u !== m.userId)) : b)), 5000);
    }
  }, [chat]);
  const [log, setLog] = useState<{ key: number; text: string; chat?: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const lastSeq = useRef(0);
  // ---- motion: where things are on screen ----
  const stockRef = useRef<HTMLDivElement>(null);
  const discardRef = useRef<HTMLDivElement>(null);
  const meldsRef = useRef<HTMLDivElement>(null);
  const handRects = useRef(new Map<string, DOMRect>());
  const drawSource = useRef<'stock' | 'discard' | 'melds'>('stock');
  const seatRect = (seat: number) => document.querySelector(`.opponent[data-seat="${seat}"] .opp-fan`)?.getBoundingClientRect();
  const snapshotHand = () => {
    handRects.current.clear();
    document.querySelectorAll('.my-area [data-card]').forEach((el) => handRects.current.set(el.getAttribute('data-card')!, el.getBoundingClientRect()));
  };
  const lastChatSeen = useRef(chat.length ? chat[chat.length - 1].id : 0);
  const [unread, setUnread] = useState(0);

  // ---- keep my preferred hand order in sync with the server hand ----
  useEffect(() => {
    const ids = view.hand.map((c) => c.id);
    setOrder((prev) => {
      const kept = prev.filter((id) => ids.includes(id));
      const added = ids.filter((id) => !kept.includes(id));
      if (added.length === 1 && kept.length) setFresh(added[0]);
      return kept.length ? [...kept, ...added] : [...view.hand].sort(suitSort).map((c) => c.id);
    });
    setSelected((sel) => sel.filter((id) => ids.includes(id)));
    setStaged((st) => st.filter((g) => g.every((id) => ids.includes(id))));
  }, [view.hand]);

  useEffect(() => {
    if (!fresh) return;
    const id = setTimeout(() => setFresh(null), 1600);
    return () => clearTimeout(id);
  }, [fresh]);

  // The card I just drew flies from the pile into my hand
  useLayoutEffect(() => {
    if (!fresh) return;
    const el = document.querySelector(`.hand [data-card="${fresh}"]`);
    const src = drawSource.current === 'discard' ? discardRef.current : drawSource.current === 'melds' ? meldsRef.current : stockRef.current;
    flyFrom(el, src?.getBoundingClientRect(), { rotate: -10, duration: 480 });
    drawSource.current = 'stock';
  }, [fresh]);

  // Clear staging when it's no longer my turn
  useEffect(() => {
    if (!myTurn) setStaged([]);
  }, [myTurn]);

  const byId = useMemo(() => new Map(view.hand.map((c) => [c.id, c])), [view.hand]);
  const stagedIds = staged.flat();
  const handCards = order.filter((id) => !stagedIds.includes(id)).map((id) => byId.get(id)!).filter(Boolean);
  const selCards = selected.map((id) => byId.get(id)!).filter(Boolean);
  const selShape = selCards.length >= 3 ? analyzeMeld(selCards, s.maxJokersPerMeld) : null;
  const stagedShapes = staged.map((g) => analyzeMeld(g.map((id) => byId.get(id)!), s.maxJokersPerMeld));
  const stagedPoints = stagedShapes.reduce((a, m) => a + (m?.points ?? 0), 0);
  const runOk =
    s.openingRun === 'none' ||
    stagedShapes.some((m) => m?.type === 'run' && (s.openingRun === 'run' || m.jokers === 0));
  const canOpen = staged.length > 0 && stagedPoints >= s.openingPoints && runOk && handCards.length >= 1;

  // ---- event feed: sounds, vibration, log lines ----
  useEffect(() => {
    const fresh = view.events.filter((e) => e.seq > lastSeq.current);
    if (lastSeq.current === 0) {
      lastSeq.current = view.events[view.events.length - 1]?.seq ?? 0;
      return;
    }
    const handBox = document.querySelector('.my-area .hand')?.getBoundingClientRect();
    const fromSeat = (seat: number, cardId?: string) =>
      seat === me ? (cardId && handRects.current.get(cardId)) || handBox : seatRect(seat);
    for (const e of fresh) {
      // movement effects
      const mine = e.seat === me;
      if (e.kind === 'draw_stock' || e.kind === 'draw_discard') {
        if (mine) drawSource.current = e.kind === 'draw_discard' ? 'discard' : 'stock';
        else {
          const src = e.kind === 'draw_discard' ? discardRef.current : stockRef.current;
          const back = stockRef.current?.querySelector('.card') ?? src?.querySelector('.card');
          ghostFly(back, src?.getBoundingClientRect(), seatRect(e.seat));
        }
      }
      if (e.kind === 'swap' && mine) drawSource.current = 'melds';
      if (e.kind === 'discard' && e.cards?.[0]) {
        const el = discardRef.current?.querySelector(`[data-card="${e.cards[0].id}"]`);
        flyFrom(el, fromSeat(e.seat, e.cards[0].id), { rotate: mine ? 14 : -18, duration: 460 });
      }
      if ((e.kind === 'open' || e.kind === 'meld' || e.kind === 'layoff' || e.kind === 'swap') && e.cards) {
        const landing = e.kind === 'swap' ? e.cards.slice(0, 1) : e.cards;
        landing.forEach((c, i) => {
          const el = meldsRef.current?.querySelector(`[data-card="${c.id}"]`);
          flyFrom(el, fromSeat(e.seat, c.id), { delay: i * 45, rotate: -8, duration: 520 });
        });
      }
      const who = e.seat === me ? t('you') : view.players[e.seat]?.name;
      let text = '';
      if (e.kind === 'discard') { sfx.card(); text = `${who} ✋ ${e.cards?.map(cardText).join(' ')}`; }
      if (e.kind === 'draw_stock') sfx.draw();
      if (e.kind === 'draw_discard') { sfx.draw(); text = `${who} ⤴ ${e.cards?.map(cardText).join(' ')}`; }
      if (e.kind === 'open') { sfx.meld(); text = `${who} ⬇ ${t('opened')}! ${e.points} ${t('points')}`; }
      if (e.kind === 'meld') sfx.meld();
      if (e.kind === 'swap') { sfx.meld(); text = `${who} ⇄ ★`; }
      if (e.kind === 'layoff') sfx.card();
      if (e.kind === 'out') { sfx.win(); if (prefs.vibrate) buzz([60, 40, 60, 40, 200]); }
      if (text) {
        const key = e.seq;
        setLog((l) => [...l.slice(-3), { key, text }]);
        setTimeout(() => setLog((l) => l.filter((x) => x.key !== key)), 4000);
      }
    }
    lastSeq.current = view.events[view.events.length - 1]?.seq ?? lastSeq.current;
  }, [view.events, me, t, view.players, prefs.vibrate]);

  // Your turn chime
  const turnKey = `${view.round}-${view.turn}-${view.phase === 'draw'}`;
  const prevTurnKey = useRef('');
  useEffect(() => {
    if (myTurn && view.phase === 'draw' && prevTurnKey.current !== turnKey) {
      sfx.yourTurn();
      if (prefs.vibrate) buzz(80);
    }
    prevTurnKey.current = turnKey;
  }, [turnKey, myTurn, view.phase, prefs.vibrate]);

  // Unread chat badge
  useEffect(() => {
    const last = chat[chat.length - 1];
    if (!last) return;
    if (panel === 'chat') {
      lastChatSeen.current = last.id;
      setUnread(0);
    } else setUnread(chat.filter((m) => m.id > lastChatSeen.current && m.userId !== user?.id).length);
  }, [chat, panel, user]);

  // ---- countdown ----
  const now = useNow(!!room.deadline);
  const secsLeft = room.deadline ? Math.max(0, Math.ceil((room.deadline - now) / 1000)) : null;
  useEffect(() => {
    if (myTurn && secsLeft !== null && secsLeft <= 5 && secsLeft > 0) sfx.tick();
  }, [secsLeft, myTurn]);

  // ---- actions ----
  const send = useCallback(
    (action: Action) =>
      new Promise<boolean>((resolve) => {
        if (!socket) return resolve(false);
        snapshotHand();
        setBusy(true);
        socket.emit('game:action', action, (r: { error?: string | null }) => {
          setBusy(false);
          if (r?.error) {
            const [code, detail] = r.error.split(':');
            toast(t(code, { n: detail ?? '', need: s.openingPoints }));
            setShake(Date.now());
            if (code === 'CARD_IS_PLAYABLE' && action.type === 'discard') {
              const card = view.hand.find((c) => c.id === action.cardId);
              const fits = card ? view.melds.filter((m) => analyzeMeld([...m.cards.map((x) => x.card), card], s.maxJokersPerMeld, m.type)).map((m) => m.id) : [];
              setHlMelds(fits);
              setTimeout(() => setHlMelds([]), 1800);
            }
            sfx.error();
            if (prefs.vibrate) buzz(30);
            resolve(false);
          } else resolve(true);
        });
      }),
    [socket, t, s.openingPoints, s.maxJokersPerMeld, prefs.vibrate, view.hand, view.melds],
  );

  const toggle = (id: string) => setSelected((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));

  const drawStock = () => myTurn && view.phase === 'draw' && send({ type: 'draw', from: 'stock' });
  const tapDiscard = () => {
    if (!myTurn) return;
    if (view.phase === 'draw') return view.canTakeDiscard ? send({ type: 'draw', from: 'discard' }) : toast(t('CANNOT_TAKE_DISCARD'));
    if (selected.length === 1) return discard();
  };
  const discard = async (cardId = selected.length === 1 ? selected[0] : null) => {
    if (!cardId) return;
    if (await send({ type: 'discard', cardId })) setSelected((sel) => sel.filter((x) => x !== cardId));
  };
  const layDown = async () => {
    if (!selShape) return;
    if (await send({ type: 'meld', melds: [selected] })) setSelected([]);
  };
  const stage = () => {
    if (!selShape) return;
    setStaged((st) => [...st, selected]);
    setSelected([]);
  };
  const openNow = async () => {
    if (await send({ type: 'meld', melds: staged })) setStaged([]);
  };
  const tapMeld = async (m: Meld, ids: string[] = selected) => {
    if (!myTurn || view.phase !== 'play' || !ids.length) return;
    if (!opened) return toast(t('NOT_OPENED'));
    if (ids.length === 1) {
      const c = byId.get(ids[0])!;
      const naturalSuits = m.cards.filter((x) => !isJoker(x.card)).map((x) => x.card.suit);
      const swappable = !isJoker(c) && m.cards.some((x) =>
        isJoker(x.card) &&
        (m.type === 'run'
          ? x.suit === c.suit && (x.rank === c.rank || (x.rank === 14 && c.rank === 1))
          : x.rank === c.rank && !naturalSuits.includes(c.suit)),
      );
      if (swappable) {
        if (await send({ type: 'swap', meldId: m.id, cardId: c.id })) setSelected([]);
        return;
      }
    }
    if (await send({ type: 'layoff', meldId: m.id, cardIds: ids })) setSelected([]);
  };
  const hint = () => {
    const hand = handCards;
    if (!opened) {
      const plan = findOpening(hand, s);
      if (plan) {
        setStaged((st) => [...st, ...plan.melds]);
        setSelected([]);
      } else toast(t('OPENING_TOO_LOW', { n: findBestMelds(hand, s.maxJokersPerMeld)?.points ?? 0, need: s.openingPoints }));
    } else {
      const plan = findBestMelds(hand, s.maxJokersPerMeld);
      if (plan) setSelected(plan.melds[0]);
      else toast('🤷');
    }
  };
  const sortBy = (fn: typeof suitSort) => {
    setGroups(null);
    setOrder([...view.hand].sort(fn).map((c) => c.id));
  };
  const smartSort = () => {
    const r = smartOrder(view.hand, s);
    setOrder(r.order);
    setGroups(r.groups);
  };
  // a player who hasn't opened may still finish if every card fits (new melds + cards added to the table)
  const goOut = useMemo(() => {
    if (!myTurn || view.phase !== 'play' || opened) return null;
    const pseudo = {
      settings: s,
      phase: view.phase,
      opened: view.players.map((p) => p.opened),
      hands: view.players.map((p) => (p.seat === me ? view.hand : [])),
      melds: view.melds,
      took: view.took,
    } as unknown as GameState;
    return findGoOut(pseudo, me);
  }, [myTurn, view, opened, me, s]);
  const nudge = () =>
    socket?.emit('nudge', (r: { error?: string | null }) => {
      if (r?.error) toast(t(r.error));
      else toast(t('nudge') + ' ✓', 'ok');
    });
  // cards that would fit on a meld already on the table
  const fitIds = useMemo(() => {
    if (!myTurn || view.phase !== 'play' || !opened || !view.melds.length) return new Set<string>();
    const st = { melds: view.melds, settings: s } as unknown as GameState;
    return new Set(view.hand.filter((c) => fitsOnTable(st, c)).map((c) => c.id));
  }, [myTurn, view.phase, opened, view.melds, view.hand, s]);

  // ---- hand layout + drag to reorder ----
  const handRef = useRef<HTMLDivElement>(null);
  const [handW, setHandW] = useState(360);
  const [cardW, setCardW] = useState(64);
  useLayoutEffect(() => {
    const el = handRef.current;
    if (!el) return;
    return observeSize(el, () => {
      setHandW(el.clientWidth);
      const cw = parseFloat(getComputedStyle(el).getPropertyValue('--cw')) || 64;
      setCardW(cw);
    });
  }, []);
  const groupGap = groups ? Math.min(14, cardW * 0.22) : 0;
  const breaksBefore: number[] = [];
  handCards.forEach((c, i) => {
    const prev = breaksBefore[i - 1] ?? 0;
    const isBreak = i > 0 && groups && groups.get(c.id) !== groups.get(handCards[i - 1].id);
    breaksBefore.push(prev + (isBreak ? 1 : 0));
  });
  const totalBreaks = breaksBefore[breaksBefore.length - 1] ?? 0;
  const step = handCards.length > 1 ? Math.min(cardW * 0.7, (handW - cardW - 8 - totalBreaks * groupGap) / (handCards.length - 1)) : 0;
  const totalW = step * Math.max(0, handCards.length - 1) + cardW + totalBreaks * groupGap;
  const offset = Math.max(0, (handW - totalW) / 2);
  const basePos = (i: number) => offset + i * step + (breaksBefore[i] ?? 0) * groupGap;

  const myAreaRef = useRef<HTMLDivElement>(null);
  const [myH, setMyH] = useState(200);
  useLayoutEffect(() => {
    const el = myAreaRef.current;
    if (!el) return;
    return observeSize(el, () => setMyH(el.offsetHeight));
  }, []);

  // Drag a card: sideways to reorder (the other cards slide apart to show the slot),
  // or up onto the discard pile / a meld to play it.
  type DropTarget = 'hand' | 'discard' | `meld:${string}` | null;
  const drag = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);
  const [dragging, setDragging] = useState<{ id: string; dx: number; dy: number; target: DropTarget } | null>(null);
  const canPlay = myTurn && view.phase === 'play';
  const inside = (r: DOMRect | undefined, x: number, y: number, pad = 10) =>
    !!r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  const dropTargetAt = (x: number, y: number): DropTarget => {
    const hand = handRef.current?.getBoundingClientRect();
    if (hand && y >= hand.top - cardW * 0.5) return 'hand';
    if (!canPlay) return null;
    if (inside(discardRef.current?.getBoundingClientRect(), x, y, 18)) return 'discard';
    if (opened) {
      for (const el of meldsRef.current?.querySelectorAll('[data-meld]') ?? []) {
        if (inside(el.getBoundingClientRect(), x, y)) return `meld:${el.getAttribute('data-meld')}`;
      }
    }
    return null;
  };
  const slotFor = (id: string, dx: number) => {
    const ids = handCards.map((c) => c.id);
    const from = ids.indexOf(id);
    return { from, to: Math.max(0, Math.min(ids.length - 1, Math.round(from + dx / Math.max(step, 1)))) };
  };
  const onCardDown = (id: string) => (e: RPointerEvent<HTMLDivElement>) => {
    drag.current = { id, startX: e.clientX, startY: e.clientY, moved: false };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const onHandMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.startX;
    const dy = e.clientY - d.startY;
    if (!d.moved && Math.hypot(dx, dy) > 8) d.moved = true;
    if (d.moved) setDragging({ id: d.id, dx, dy, target: dropTargetAt(e.clientX, e.clientY) });
  };
  const onHandUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setDragging(null);
    if (!d) return;
    if (!d.moved) return toggle(d.id);
    const target = dropTargetAt(e.clientX, e.clientY);
    if (target === 'discard') return void discard(d.id);
    if (target?.startsWith('meld:')) {
      const meld = view.melds.find((m) => m.id === target.slice(5));
      const ids = selected.includes(d.id) && selected.length > 1 ? selected : [d.id];
      if (meld) void tapMeld(meld, ids);
      return;
    }
    if (target !== 'hand') return;
    const { from, to } = slotFor(d.id, e.clientX - d.startX);
    if (from === to) return;
    const visible = handCards.map((c) => c.id);
    visible.splice(from, 1);
    visible.splice(to, 0, d.id);
    setOrder([...visible, ...stagedIds]);
  };

  // Layout of the hand while dragging: remove the dragged card and open a gap where it will land
  const reorderPreview = dragging?.target === 'hand' ? slotFor(dragging.id, dragging.dx) : null;
  const gap = Math.min(cardW * 0.45, Math.max(12, step * 0.8));
  const handLeft = (id: string, i: number) => {
    if (!dragging) return basePos(i);
    if (id === dragging.id) return basePos(i) + dragging.dx;
    const ids = handCards.map((c) => c.id).filter((x) => x !== dragging.id);
    const j = ids.indexOf(id);
    // card lifted out of the hand (towards the discard or a meld): close the hole
    if (!reorderPreview) return offset + j * step + step / 2;
    const slot = j >= reorderPreview.to ? j + 1 : j;
    return offset + slot * step + (slot > reorderPreview.to ? gap / 2 : -gap / 2);
  };

  // ---- derived display ----
  const others = view.players
    .filter((p) => p.seat !== me)
    .map((p) => ({ p, pos: positionOf((p.seat - Math.max(me, 0) + n) % n, n) }));
  const seatOf = (uid: string) => room.seats.findIndex((x) => x?.userId === uid);
  const reactFor = (seat: number) => reactions.filter((r) => seatOf(r.userId) === seat).slice(-1)[0];
  const lastRound = view.history[view.history.length - 1];
  const roundOver = view.phase === 'roundEnd' || view.phase === 'gameEnd';
  const turnName = view.players[view.turn]?.name;
  const handPoints = handTotal(view.hand);

  const meldsByOwner = view.players
    .map((p) => ({ p, melds: view.melds.filter((m) => m.owner === p.seat) }))
    .filter((g) => g.melds.length);

  const status = roundOver
    ? t('roundOver')
    : myTurn
      ? `${t('yourTurn')} ${view.phase === 'draw' ? t('drawHint') : t('playHint')}`
      : t('waitingFor', { name: turnName });

  return (
    <div className={`table-page table-${theme.id}`} style={{ background: theme.rim, ['--accent' as string]: theme.accent, ['--trim' as string]: theme.trim, ['--print' as string]: theme.print }}>
      <div className="felt" style={{ background: theme.felt, ['--my-h' as string]: `${myH}px` }}>
        {/* top bar */}
        <div className="topbar">
          <button className="icon-btn" onClick={() => setPanel('menu')} aria-label={t('settingsTitle')}>
            <Icon name="menu" />
          </button>
          <div className="topbar-info">
            <span className="info-strip">
              <b>{room.code}</b>
              <span className="sep" />
              <span>{t('round', { n: view.round })}</span>
              <span className="sep hide-sm" />
              <span className="hide-sm">
                {s.endMode === 'points' ? t('limit', { n: s.targetPoints }) : t('roundsLeft', { n: view.round, total: s.rounds })}
              </span>
            </span>
          </div>
          <VoiceControls voice={voice} onFelt />
          <button className="icon-btn" onClick={() => setPanel('scores')} aria-label={t('scores')}>
            <Icon name="trophy" />
          </button>
          <button className="icon-btn" onClick={() => setPanel('chat')} aria-label={t('chat')}>
            <Icon name="chat" />
            {unread > 0 && <span className="badge-dot">{unread}</span>}
          </button>
        </div>

        {me >= 0 && <NotifBanner />}

        {/* opponents */}
        {others.map(({ p, pos }) => (
          <Opponent
            key={p.seat}
            p={p}
            pos={pos}
            active={view.turn === p.seat && !roundOver}
            secsLeft={view.turn === p.seat ? secsLeft : null}
            total={s.teams ? null : view.totals[p.seat]}
            seat={room.seats[p.seat]}
            reaction={reactFor(p.seat)?.id}
            prefs={prefs}
            partner={s.teams && me >= 0 && p.team === view.players[me].team}
            speaking={!!room.seats[p.seat]?.userId && voice.snap.speaking.includes(room.seats[p.seat]!.userId!)}
            inVoice={!!room.seats[p.seat]?.userId && voice.snap.peers.includes(room.seats[p.seat]!.userId!)}
            chatText={room.seats[p.seat]?.userId ? bubbles[room.seats[p.seat]!.userId!]?.text : undefined}
          />
        ))}

        {/* centre: piles + melds */}
        <div className={`table-center n${n}`}>
          <div className="piles">
            <div className={`pile stock ${myTurn && view.phase === 'draw' ? 'glow' : ''}`} onClick={drawStock} ref={stockRef}>
              {view.stockCount > 0 ? (
                <>
                  <CardBack deck={view.stockTopDeck} prefs={prefs} className="stack-3" />
                  <span className="pile-count">{view.stockCount}</span>
                </>
              ) : (
                <div className="card slot"><Icon name="stack" size={22} /></div>
              )}
            </div>
            <div className={`pile discard ${myTurn && view.phase === 'draw' && view.canTakeDiscard ? 'glow' : ''} ${canPlay && (selected.length === 1 || dragging) ? 'target' : ''} ${dragging?.target === 'discard' ? 'drop-hover' : ''}`} onClick={tapDiscard} ref={discardRef}>
              {view.discardCount > 1 && <div className="card under u1" aria-hidden />}
              {view.discardCount > 2 && <div className="card under u2" aria-hidden />}
              {view.discardTop ? <Card key={view.discardTop.id} card={view.discardTop} prefs={prefs} /> : <div className="card slot"><Icon name="discard" size={22} /></div>}
            </div>
          </div>

          <div className="melds" ref={meldsRef}>
            {meldsByOwner.map(({ p, melds }) => (
              <div key={p.seat} className={`meld-group ${s.teams ? `team-${p.team === 0 ? 'A' : 'B'}` : ''}`}>
                <div className="meld-owner">{p.seat === me ? t('you') : p.name}</div>
                <div className="meld-row">
                  {melds.map((m) => (
                    <div
                      key={m.id}
                      data-meld={m.id}
                      className={`meld ${canPlay && opened && (selected.length || dragging) ? 'droppable' : ''} ${dragging?.target === `meld:${m.id}` || hlMelds.includes(m.id) ? 'drop-hover' : ''}`}
                      onClick={() => tapMeld(m)}
                    >
                      {m.cards.map((mc) => (
                        <Card key={mc.card.id} card={mc.card} asRank={isJoker(mc.card) ? mc.rank : undefined} prefs={prefs} className="mini" />
                      ))}
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* event log */}
        <div className="event-log">
          {log.map((l) => (
            <div key={l.key} className={`event-line ${l.chat ? 'chat' : ''}`}>{l.text}</div>
          ))}
        </div>

        {/* my area */}
        {me >= 0 ? (
          <div ref={myAreaRef} className={`my-area ${myTurn ? 'my-turn' : ''}`}>
            <div className="status-row">
              <div className="me-badge">
                <Avatar id={user!.id} name={user!.name} ver={user!.avatarVer} size={30} />
                {view.players[me].opened && <span className="opened-tick" title={t('opened')}><Icon name="check" size={11} strokeWidth={3} /></span>}
                {reactFor(me) && <div className="bubble mine anchor-left">{reactFor(me)!.id}</div>}
                {!reactFor(me) && bubbles[user!.id] && <div className="bubble mine chat anchor-left">{bubbles[user!.id].text}</div>}
              </div>
              {myTurn ? (
                <ol className="steps" aria-label={t('yourTurn')}>
                  <li className={view.phase === 'draw' ? 'now' : 'done'}>{t('stepDraw')}</li>
                  <li className={view.phase === 'play' ? 'now' : ''}>{t('stepMeld')}</li>
                  <li className={view.phase === 'play' && selected.length === 1 ? 'now' : ''}>{t('stepDiscard')}</li>
                </ol>
              ) : (
                <div className="status">{status}</div>
              )}
              {!myTurn && !roundOver && view.players[view.turn] && !view.players[view.turn].isBot && view.turn !== me && (
                <button className="chip nudge-chip" onClick={nudge}>
                  <Icon name="bell" size={15} /> {t('nudge')}
                </button>
              )}
              {secsLeft !== null && view.turn === me && !roundOver && (
                <span className={`timer ${secsLeft <= 10 ? 'low' : ''}`}>
                  <Icon name="timer" size={13} /> {secsLeft}
                </span>
              )}
              <div className="hand-pts" title={t('handLabel')}>
                {t('handLabel')} <b className="num">{handPoints}</b>
              </div>
              <button className="my-total" onClick={() => setPanel('scores')} title={t('scores')}>
                {t('total')} <b className="num">{view.teamTotals && view.players[me].team !== null ? view.teamTotals[view.players[me].team!] : view.totals[me]}</b>
              </button>
            </div>

            {staged.length > 0 && (
              <div className="staging">
                {staged.map((g, i) => (
                  <div key={i} className="meld staged" onClick={() => setStaged((st) => st.filter((_, j) => j !== i))}>
                    {g.map((id) => byId.get(id) && <Card key={id} card={byId.get(id)!} prefs={prefs} className="mini" />)}
                    <span className="staged-pts">{stagedShapes[i]?.points}</span>
                  </div>
                ))}
                <div className={`staging-total ${canOpen ? 'ok' : ''}`}>{t('needToOpen', { n: stagedPoints, need: s.openingPoints })}</div>
              </div>
            )}

            <div className="actions">
              <button className="chip icon-chip" onClick={() => sortBy(suitSort)} aria-label={t('sortSuit')} title={t('sortSuit')}>
                <Icon name="sortSuit" size={17} />
              </button>
              <button className="chip icon-chip" onClick={() => sortBy(rankSort)} aria-label={t('sortRank')} title={t('sortRank')}>
                <Icon name="sortRank" size={17} />
              </button>
              <button className={`chip icon-chip ${groups ? 'on' : ''}`} onClick={smartSort} aria-label={t('smartSort')} title={t('smartSort')}>
                <Icon name="group" size={17} />
              </button>
              {myTurn && view.phase === 'play' && (
                <>
                  <button className="chip icon-chip" onClick={hint} title="hint" aria-label="hint"><Icon name="bulb" size={17} /></button>
                  {selShape && opened && <button className="btn primary sm" disabled={busy} onClick={layDown}><Icon name="layDown" size={16} /> {t('meld')} <span className="num">{selShape.points}</span></button>}
                  {selShape && !opened && <button className="btn secondary sm" onClick={stage}><Icon name="plus" size={16} /> {t('addGroup')} <span className="num">{selShape.points}</span></button>}
                  {goOut && (
                    <button className="btn gold sm go-out" disabled={busy} onClick={() => send(goOut)}>
                      <Icon name="flag" size={16} /> {t('goOut')}
                    </button>
                  )}
                  {selCards.length >= 3 && !selShape && (() => {
                    const why = explainInvalid(selCards, s);
                    return why ? <span className="chip bad why"><Icon name="close" size={14} /> {t(why.key, why.vars)}</span> : null;
                  })()}
                  {!opened && staged.length > 0 && <button className="btn gold sm" disabled={busy || !canOpen} onClick={openNow}><Icon name="layDown" size={16} /> {t('openNow', { n: stagedPoints })}</button>}
                  {!opened && staged.length > 0 && <button className="chip" onClick={() => setStaged([])}><Icon name="undo" size={15} /> {t('clearStaging')}</button>}
                  {selected.length === 1 && <button className="btn danger sm" disabled={busy} onClick={() => discard()}><Icon name="discard" size={16} /> {t('discard')}</button>}
                  {view.took && view.hand.some((c) => c.id === view.took) && (
                    <button className="chip" onClick={() => send({ type: 'returnDiscard' })}><Icon name="undo" size={15} /> {t('returnCard')}</button>
                  )}
                </>
              )}
              {opened && myTurn && view.phase === 'play' && selected.length > 0 && selected.length < 3 && view.melds.length > 0 && <span className="hint-text">{t('tapMeld')}</span>}
              {fitIds.size > 0 && selected.length === 0 && <span className="hint-text">{t('fitsHint')}</span>}
            </div>

            <div className="hand" ref={handRef} onPointerMove={onHandMove} onPointerUp={onHandUp} onPointerCancel={onHandUp}>
              {reorderPreview && (
                <div className="drop-slot" style={{ left: offset + reorderPreview.to * step, zIndex: reorderPreview.to }} />
              )}
              {handCards.map((c, i) => {
                const isDragged = dragging?.id === c.id;
                return (
                  <Card
                    key={c.id}
                    card={c}
                    prefs={prefs}
                    selected={selected.includes(c.id)}
                    className={`in-hand ${fresh === c.id ? 'fresh' : ''} ${view.took === c.id ? 'took' : ''} ${fitIds.has(c.id) ? 'fits' : ''} ${shake && selected.includes(c.id) && Date.now() - shake < 600 ? 'shake' : ''} ${isDragged ? `dragging ${dragging!.target && dragging!.target !== 'hand' ? 'over-target' : ''}` : ''}`}
                    style={{
                      left: handLeft(c.id, i),
                      zIndex: isDragged ? 100 : i,
                      ...(isDragged ? { transform: `translateY(${Math.min(0, dragging!.dy) - 14}px) rotate(${Math.max(-8, Math.min(8, dragging!.dx / 30))}deg) scale(1.08)` } : {}),
                    }}
                    onPointerDown={onCardDown(c.id)}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div ref={myAreaRef} className="my-area spectator"><div className="status">{t('spectating')} · {status}</div></div>
        )}
      </div>

      {/* ---- overlays ---- */}
      {roundOver && lastRound && (
        <RoundEnd view={view} room={room} onLeave={onLeave} secsLeft={secsLeft} />
      )}
      {panel === 'scores' && <Scores view={view} room={room} onClose={() => setPanel(null)} />}
      {panel === 'chat' && <ChatPanel chat={chat} onClose={() => setPanel(null)} />}
      {panel === 'menu' && (
        <div className="drawer-bg" onClick={() => setPanel(null)}>
          <div className="drawer settings-sheet" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('settingsTitle')}>
            <div className="sheet-head">
              <h3>{t('settingsTitle')}</h3>
              <button className="icon-btn plain" onClick={() => setPanel(null)} aria-label="close">
                <Icon name="close" />
              </button>
            </div>
            <Segmented
              value={menuTab}
              onChange={setMenuTab}
              options={[
                { value: 'look', label: t('appearance') },
                { value: 'rules', label: t('roomRules') },
              ]}
            />
            <div className="sheet-body">
              {menuTab === 'look' ? (
                <Appearance compact />
              ) : (
                <SettingsForm settings={s} editable={false} seated={n} onChange={() => {}} />
              )}
            </div>
            <button className="btn ghost" onClick={onLeave}>
              <Icon name="home" /> {t('backHome')}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Opponent({ p, pos, active, secsLeft, total, seat, reaction, prefs, partner, speaking, inVoice, chatText }: {
  p: PlayerView;
  pos: 'top' | 'left' | 'right';
  active: boolean;
  secsLeft: number | null;
  total: number | null;
  seat: RoomPayload['seats'][number];
  reaction?: string;
  prefs: ReturnType<typeof useSession>['prefs'];
  partner: boolean;
  speaking: boolean;
  inVoice: boolean;
  chatText?: string;
}) {
  const { t } = useSession();
  const count = p.handCount;
  // keep speech bubbles inside the screen: side players' bubbles open towards the middle
  const anchor = pos === 'left' ? 'anchor-left' : pos === 'right' ? 'anchor-right' : '';
  const [, tick] = useState(0);
  useEffect(() => {
    if (!seat?.awaySince || seat.botPlaying) return;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [seat?.awaySince, seat?.botPlaying]);
  const reconnectLeft = seat?.awaySince && !seat.botPlaying ? Math.max(0, Math.ceil((seat.awaySince + 25_000 - Date.now()) / 1000)) : null;
  // fan every card the player holds; spread narrows as the hand grows
  const spread = Math.min(7, 70 / Math.max(count, 1));
  return (
    <div data-seat={p.seat} className={`opponent ${pos} ${active ? 'active' : ''} ${speaking ? 'speaking' : ''} ${seat && !seat.online ? 'away' : ''} ${partner ? 'partner' : ''} ${p.team !== null ? `team-${p.team === 0 ? 'A' : 'B'}` : ''}`}>
      <div className="opp-avatar">
        <Avatar id={seat?.userId ?? null} name={p.name} ver={seat?.avatarVer} size={44} bot={p.isBot} />
        {active && secsLeft !== null && <span className="opp-timer">{secsLeft}</span>}
        {seat && !seat.online && <span className="away-dot" />}
        {inVoice && <span className="voice-dot"><Icon name="mic" size={11} strokeWidth={2.4} /></span>}
        {p.opened && <span className="opened-tick"><Icon name="check" size={11} strokeWidth={3} /></span>}
        {reaction ? <div className={`bubble ${anchor}`}>{reaction}</div> : chatText ? <div className={`bubble chat ${anchor}`}>{chatText}</div> : null}
      </div>
      <div className="opp-meta">
        <span className="opp-name">{p.name}</span>
        {total !== null && <span className="opp-total num">{total}</span>}
      </div>
      {seat?.botPlaying ? (
        <div className="presence-tag bot"><Icon name="robot" size={12} /> {t('botPlaying')}</div>
      ) : reconnectLeft !== null ? (
        <div className="presence-tag">{t('reconnecting', { n: reconnectLeft })}</div>
      ) : null}
      <div className="opp-fan" aria-label={`${count}`}>
        {Array.from({ length: count }, (_, i) => {
          const angle = (i - (count - 1) / 2) * spread;
          return (
            <CardBack
              key={i}
              deck={(i % 2) as 0 | 1}
              prefs={prefs}
              className="fan-card"
              style={{ transform: `translateX(-50%) rotate(${angle}deg)`, zIndex: i }}
            />
          );
        })}
        <span className="opp-count num">{count}</span>
      </div>
    </div>
  );
}

function RoundEnd({ view, room, onLeave, secsLeft }: { view: GameView; room: RoomPayload; onLeave: () => void; secsLeft: number | null }) {
  const { t, socket, user } = useSession();
  const r = view.history[view.history.length - 1];
  const over = view.phase === 'gameEnd';
  const isHost = room.hostId === user!.id;
  const iWon = over && view.me >= 0 && !!view.winners?.includes(view.me);
  const amReady = room.ready.includes(user!.id);
  const winnerName = r.winner !== null ? (r.winner === view.me ? t('you') : view.players[r.winner].name) : null;
  const gameWinners = (view.winners ?? []).map((w) => (w === view.me ? t('you') : view.players[w].name)).join(' & ');

  useEffect(() => {
    if (iWon) sfx.win();
  }, [iWon]);

  return (
    <div className="modal-bg">
      {over && iWon && <Confetti />}
      <div className="modal round-end">
        <h2 className="round-title">{over ? t('gameOver') : t('round', { n: r.round }) + ' · ' + t('roundOver')}</h2>
        <div className="winner-banner">
          {over ? (
            <>
              <Icon name="trophy" size={22} />{' '}
              {view.settings.teams ? t('teamWins', { team: view.winners?.[0] !== undefined && view.winners[0] % 2 === 0 ? 'A' : 'B' }) : t('winsGame', { name: gameWinners })}
            </>
          ) : winnerName ? (
            <>
              {r.winner === view.me ? t('youWinRound') : t('wins', { name: winnerName })} {r.rami && <span className="rami-badge">{t('rami')}</span>}
            </>
          ) : (
            t('blocked')
          )}
        </div>
        <Standings view={view} room={room} showHands />
        {over ? (
          <div className="row center">
            {isHost && <button className="btn gold" onClick={() => socket?.emit('room:rematch')}><Icon name="undo" /> {t('rematch')}</button>}
            <button className="btn ghost" onClick={onLeave}><Icon name="home" /> {t('backHome')}</button>
          </div>
        ) : (
          <div className="stack center">
            <button className="btn primary" disabled={amReady} onClick={() => socket?.emit('room:ready')}>
              {amReady && <Icon name="check" />} {t('ready')}
            </button>
            {secsLeft !== null && <div className="muted small">{t('nextIn', { n: secsLeft })}</div>}
          </div>
        )}
      </div>
    </div>
  );
}

function Scores({ view, room, onClose }: { view: GameView; room: RoomPayload; onClose: () => void }) {
  const { t } = useSession();
  return (
    <Modal onClose={onClose} className="wide">
      <h3 className="row"><Icon name="trophy" /> {t('scores')}</h3>
      <Standings view={view} room={room} />
      {view.history.length > 0 && <RoundTable view={view} />}
    </Modal>
  );
}

function ChatPanel({ chat, onClose }: { chat: ChatMsg[]; onClose: () => void }) {
  const { t, socket, user } = useSession();
  const [msg, setMsg] = useState('');
  const logRef = useRef<HTMLDivElement>(null);
  // keep the newest message in view, scrolling only the message list (never the table behind it)
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [chat.length]);
  const send = () => {
    if (!msg.trim()) return;
    socket?.emit('chat', msg);
    setMsg('');
  };
  return (
    <div className="drawer-bg" onClick={onClose}>
      <div className="drawer chat-drawer" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={t('chat')}>
        <div className="sheet-head">
          <h3>{t('chat')}</h3>
          <button className="icon-btn plain" onClick={onClose} aria-label="close">
            <Icon name="close" />
          </button>
        </div>
        <div className="reactions" onWheel={(e) => { const el = e.currentTarget; if (el.scrollWidth > el.clientWidth) el.scrollLeft += e.deltaY + e.deltaX; }}>
          {REACTIONS.map((r) => (
            <button key={r} className="react-btn" onClick={() => { socket?.emit('react', r); onClose(); }}>{r}</button>
          ))}
        </div>
        <div className="chat-log grow" ref={logRef}>
          {chat.length === 0 && <p className="muted center chat-empty">{t('chatEmpty')}</p>}
          {chat.map((m) => (
            <div key={m.id} className={`chat-line ${m.userId === user?.id ? 'mine' : ''}`}>
              {m.userId !== user?.id && <b>{m.name}</b>}
              <span>{m.text}</span>
              <time className="chat-time">{new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</time>
            </div>
          ))}
        </div>
        <form className="row nowrap" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input className="input" value={msg} maxLength={200} onChange={(e) => setMsg(e.target.value)} placeholder={t('chatPlaceholder')} enterKeyHint="send" />
          <button className="btn primary" disabled={!msg.trim()}>{t('send')}</button>
        </form>
      </div>
    </div>
  );
}
