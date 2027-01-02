import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from 'react';
import {
  type Action, type Card as CardT, type GameView, type Meld, type PlayerView,
  analyzeMeld, findBestMelds, findGoOut, findOpening, fitsOnTable, isJoker, jokerTargets, rankLabel, swapSlot, JOKER_GIFT_PENALTY,
  type GameState,
} from '@ramy/engine';
import { useSession } from '../lib/session';
import type { Prefs } from '../lib/api';
import { tableById } from '../lib/themes';
import { buzz, sfx } from '../lib/sound';
import { flyFrom, ghostFly } from '../lib/motion';
import { observeSize } from '../lib/compat';
import { startAmbience, stopAmbience } from '../lib/sound';
import { explainInvalid, smartOrder } from '../lib/hand';
import { VoiceControls } from '../components/VoiceControls';
import { NotifBanner } from '../components/NotifSetting';
import { Card, CardBack } from '../components/Card';
import { Avatar, Button, Chip, IconButton, Modal, Pressable, Segmented, Sheet, toast } from '../components/ui';
import { Icon } from '../components/Icon';
import { Appearance } from '../components/Appearance';
import { SettingsForm } from '../components/SettingsForm';
import { Opponent, positionOf } from '../components/table/Opponent';
import { RoundEnd, Scores } from '../components/table/RoundEnd';
import { ChatPanel } from '../components/table/ChatPanel';
import type { ChatMsg, Reaction, RoomPayload, VoiceApi } from './Room';

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const;
const suitSort = (a: CardT, b: CardT) =>
  isJoker(a) !== isJoker(b) ? (isJoker(a) ? 1 : -1) : SUIT_ORDER[a.suit ?? 'S'] - SUIT_ORDER[b.suit ?? 'S'] || a.rank - b.rank;
const rankSort = (a: CardT, b: CardT) => (isJoker(a) !== isJoker(b) ? (isJoker(a) ? 1 : -1) : a.rank - b.rank || SUIT_ORDER[a.suit!] - SUIT_ORDER[b.suit!]);

const SUIT_CHAR = { S: '♠', H: '♥', D: '♦', C: '♣' } as const;
const cardText = (c: CardT) => (isJoker(c) ? '★' : `${rankLabel(c.rank)}${SUIT_CHAR[c.suit!]}`);

/** `ids` with the item at `from` moved to `to`. */
const moveId = (ids: string[], from: number, to: number) => {
  const out = ids.slice();
  out.splice(to, 0, out.splice(from, 1)[0]);
  return out;
};

/** How long the final table stays visible before the results cover it. */
const REVEAL_MS = 4000;

/** How much of each card shows inside a meld on the table (must match `.melds .card.mini` in the stylesheet). */
const MELD_VISIBLE = 0.5;

/**
 * Largest card width (px) at which every meld fits in a `width` × `height` box, mirroring the CSS flow:
 * each player's melds sit in a group box, and the groups wrap onto rows.
 * `groups[g][m]` is the number of cards in meld m of player g.
 */
function fitMeldWidth(groups: number[][], width: number, height: number): number {
  const MIN = 26;
  const max = Math.max(MIN, Math.min(width > 700 ? 80 : 62, width / 5.2));
  if (!groups.length || width <= 0 || height <= 0) return max;
  const pack = (items: { w: number; h: number }[], room: number, gap: number) => {
    let rows = 0, rowW = 0, rowH = 0, total = 0, widest = 0;
    for (const it of items) {
      if (rows && rowW + gap + it.w <= room) {
        rowW += gap + it.w;
        rowH = Math.max(rowH, it.h);
      } else {
        if (rows) total += rowH + gap;
        rows++;
        rowW = it.w;
        rowH = it.h;
      }
      widest = Math.max(widest, rowW);
    }
    return { w: widest, h: total + rowH };
  };
  for (let w = max; w >= MIN; w -= 2) {
    const boxes = groups.map((melds) => {
      const inner = pack(melds.map((k) => ({ w: w + (k - 1) * MELD_VISIBLE * w + 6, h: w * 1.42 + 6 })), width - 21, 6);
      return { w: inner.w + 17, h: inner.h + 32 };
    });
    if (pack(boxes, width - 4, 8).h + 12 <= height) return Math.floor(w);
  }
  return MIN;
}

/** A card in my hand: placed by a single transform, re-rendered only when its own props change. */
const HandCard = memo(function HandCard({ card, prefs, selected, className, transform, z, onPointerDown }: {
  card: CardT;
  prefs: Prefs;
  selected: boolean;
  className: string;
  transform: string;
  z: number;
  onPointerDown: (e: RPointerEvent<HTMLDivElement>) => void;
}) {
  return <Card card={card} prefs={prefs} selected={selected} className={className} style={{ transform, zIndex: z }} onPointerDown={onPointerDown} />;
});

/** Whole seconds left before `deadline`; the table re-renders only when the number changes (cheap phones). */
function useSecondsLeft(deadline: number | null) {
  const calc = () => (deadline ? Math.max(0, Math.ceil((deadline - Date.now()) / 1000)) : null);
  const [secs, setSecs] = useState(calc);
  useEffect(() => {
    setSecs(calc());
    if (!deadline) return;
    const id = setInterval(() => setSecs(calc()), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return secs;
}

/**
 * The game table. `offline` is a solo game on this phone (no voice, chat or nudges).
 */
export function Table({ room, view, chat, reactions, voice, onLeave, offline = false }: {
  room: RoomPayload;
  view: GameView;
  chat: ChatMsg[];
  reactions: Reaction[];
  voice: VoiceApi;
  onLeave: () => void;
  offline?: boolean;
}) {
  const { t, socket, prefs, user } = useSession();
  const theme = tableById(prefs.table);
  const me = view.me;
  const n = view.players.length;
  const myTurn = me >= 0 && view.turn === me && (view.phase === 'draw' || view.phase === 'play');
  const opened = me >= 0 && view.players[me].opened;
  const s = view.settings;
  // a server not updated yet doesn't send it
  const need = view.openingNeed ?? s.openingPoints;
  const roundOver = view.phase === 'roundEnd' || view.phase === 'gameEnd';

  const [order, setOrder] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const [stagedRaw, setStaged] = useState<string[][]>([]);
  const [fresh, setFresh] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | 'scores' | 'chat' | 'menu'>(null);
  const closePanel = useCallback(() => setPanel(null), []);
  const closeGift = useCallback(() => setGift(null), []);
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
    // a card that left my hand leaves its group too; the group stays if it still holds together
    setStaged((st) => st
      .map((g) => (g.every((id) => ids.includes(id)) ? g : g.filter((id) => ids.includes(id))))
      .filter((g) => analyzeMeld(view.hand.filter((c) => g.includes(c.id)), s.maxJokersPerMeld)));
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

  // Groups put aside stay there from one turn to the next; only the end of the round clears them
  // (card ids come back in the next deal)
  useEffect(() => setStaged([]), [view.round, roundOver]);

  // When the round ends, leave the table visible for a moment before the results.
  // Coming back to a round that is already over goes straight to them.
  const [resultsShown, setResultsShown] = useState(roundOver);
  useEffect(() => {
    if (!roundOver) return setResultsShown(false);
    const id = setTimeout(() => setResultsShown(true), REVEAL_MS);
    return () => clearTimeout(id);
  }, [roundOver]);

  // Going out with a joker: the move waits here until I pick who gets it
  const [gift, setGift] = useState<Extract<Action, { type: 'discard' | 'goOut' }> | null>(null);
  useEffect(() => {
    if (!myTurn) setGift(null);
  }, [myTurn]);

  const byId = useMemo(() => new Map(view.hand.map((c) => [c.id, c])), [view.hand]);
  // the new hand can arrive before the effect above prunes these (e.g. right after opening): never read a card that left
  const staged = stagedRaw.filter((g) => g.every((id) => byId.has(id)));
  const stagedIds = staged.flat();
  const handCards = order.filter((id) => !stagedIds.includes(id)).map((id) => byId.get(id)!).filter(Boolean);
  const selCards = selected.map((id) => byId.get(id)!).filter(Boolean);
  const selShape = selCards.length >= 3 ? analyzeMeld(selCards, s.maxJokersPerMeld) : null;
  const stagedShapes = staged.map((g) => analyzeMeld(g.map((id) => byId.get(id)!), s.maxJokersPerMeld));
  const stagedPoints = stagedShapes.reduce((a, m) => a + (m?.points ?? 0), 0);
  const runOk =
    s.openingRun === 'none' ||
    stagedShapes.some((m) => m?.type === 'run' && (s.openingRun === 'run' || m.jokers === 0));
  const canOpen = staged.length > 0 && stagedPoints >= need && runOk && handCards.length >= 1;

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
      if (e.kind === 'discard') {
        sfx.card();
        text = e.to != null
          ? `${who} 🎁 ★ → ${e.to === me ? t('you') : view.players[e.to]?.name} +${JOKER_GIFT_PENALTY}`
          : `${who} ✋ ${e.cards?.map(cardText).join(' ')}`;
      }
      if (e.kind === 'draw_stock') sfx.draw();
      if (e.kind === 'draw_discard') { sfx.draw(); text = `${who} ⤴ ${e.cards?.map(cardText).join(' ')}`; }
      // going out without opening has no opening points: say so instead of "undefined pts"
      if (e.kind === 'open') { sfx.meld(); text = e.points != null ? `${who} ⬇ ${t('opened')}! ${e.points} ${t('points')}` : `${who} 🏁 ${t('goOut')}`; }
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
  const secsLeft = useSecondsLeft(room.deadline);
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
            toast(t(code, { n: detail ?? '', need }));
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
    [socket, t, need, s.maxJokersPerMeld, prefs.vibrate, view.hand, view.melds],
  );

  const canPlay = myTurn && view.phase === 'play';
  const toggle = (id: string) => setSelected((sel) => (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]));

  const drawStock = () => myTurn && view.phase === 'draw' && send({ type: 'draw', from: 'stock' });
  const tapDiscard = () => {
    if (!myTurn) return;
    if (view.phase === 'draw') return view.canTakeDiscard ? send({ type: 'draw', from: 'discard' }) : toast(t(view.discardDeuxieme ? 'DEUXIEME' : 'CANNOT_TAKE_DISCARD'));
    if (selected.length === 1) return discard();
  };
  const targets = me >= 0 ? jokerTargets(s, me, n) : [];
  /** Plays a move that ends the round; if its last card is a joker, I first choose the opponent who gets it. */
  const finish = (action: Extract<Action, { type: 'discard' | 'goOut' }>) => {
    const lastId = action.type === 'goOut' ? action.discardId : action.cardId;
    const last = lastId ? byId.get(lastId) : undefined;
    if (!last || !isJoker(last)) return send(action);
    if (targets.length === 1) return send({ ...action, to: targets[0] });
    setGift(action);
  };
  const giveBack = async () => {
    const id = view.took;
    if (await send({ type: 'returnDiscard' })) {
      setSelected((sel) => sel.filter((x) => x !== id));
      toast(t('returnedDraw'));
    }
  };
  const discard = async (cardId = selected.length === 1 ? selected[0] : null) => {
    if (!cardId) return;
    // throwing back the card just taken from the pile = giving it back, then drawing from the stock
    if (canPlay && cardId === view.took) return void giveBack();
    if (view.hand.length === 1 && canPlay) return void finish({ type: 'discard', cardId });
    if (await send({ type: 'discard', cardId })) setSelected((sel) => sel.filter((x) => x !== cardId));
  };
  const layDown = async () => {
    if (!selShape) return;
    if (await send({ type: 'meld', melds: [selected] })) setSelected([]);
  };
  const stage = () => {
    if (!selShape) return;
    setStaged((st) => [...st, selShape.cards.map((m) => m.card.id)]);
    setSelected([]);
  };
  /** A group put aside with more cards in it, or null if they have no place there. */
  const grown = (group: string[], ids: string[]) =>
    analyzeMeld([...group, ...ids].map((id) => byId.get(id)!).filter(Boolean), s.maxJokersPerMeld)?.cards.map((m) => m.card.id) ?? null;
  const addToStaged = (group: string[], ids: string[]) => {
    const next = grown(group, ids);
    if (!next) return toast(t('INVALID_MELD'));
    setStaged((st) => st.map((g) => (g === group ? next : g)));
    setSelected((sel) => sel.filter((id) => !ids.includes(id)));
  };
  const openNow = async () => {
    if (await send({ type: 'meld', melds: staged })) setStaged([]);
  };
  const tapMeld = async (m: Meld, ids: string[] = selected) => {
    if (!myTurn || view.phase !== 'play' || !ids.length) return;
    if (!opened) return toast(t('NOT_OPENED'));
    if (ids.length === 1) {
      const c = byId.get(ids[0])!;
      if (swapSlot(m, c)) {
        if (await send({ type: 'swap', meldId: m.id, cardId: c.id })) setSelected([]);
        return;
      }
    }
    if (await send({ type: 'layoff', meldId: m.id, cardIds: ids })) setSelected([]);
  };
  const hint = () => {
    const hand = handCards;
    if (!opened) {
      // groups already put aside count too: look at the whole hand and lay the plan out afresh
      const plan = findOpening(view.hand, s, need);
      if (plan) {
        setStaged(plan.melds);
        setSelected([]);
      } else toast(t('OPENING_TOO_LOW', { n: findBestMelds(view.hand, s.maxJokersPerMeld)?.points ?? 0, need }));
    } else {
      const plan = findBestMelds(hand, s.maxJokersPerMeld);
      const fit = hand.find((c) => fitIds.has(c.id));
      if (plan) setSelected(plan.melds[0]);
      // nothing new to lay down: point at a card that goes on the table
      else if (fit) {
        setSelected([fit.id]);
        toast(t('tapMeld'));
      } else toast(t('noHint'));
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
  // a player who hasn't opened may still finish below the minimum, with the groups they put aside themselves:
  // every other card must go on the table's melds, except one to throw
  const goOut = useMemo(() => {
    if (!myTurn || view.phase !== 'play' || opened || !staged.length || stagedShapes.some((m) => !m)) return null;
    const pseudo = {
      settings: s,
      phase: view.phase,
      opened: view.players.map((p) => p.opened),
      hands: view.players.map((p) => (p.seat === me ? view.hand : [])),
      melds: view.melds,
      took: view.took,
    } as unknown as GameState;
    return findGoOut(pseudo, me, staged);
  }, [myTurn, view, opened, me, s, stagedRaw]);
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
  const probeRef = useRef<HTMLDivElement>(null);
  const [handW, setHandW] = useState(360);
  const [cardW, setCardW] = useState(64);
  const [tall, setTall] = useState(false);
  useLayoutEffect(() => {
    const el = handRef.current;
    if (!el) return;
    return observeSize(el, () => {
      setHandW(el.clientWidth);
      // --cw is a clamp(): read the resolved width from a probe sized with it
      setCardW(probeRef.current?.offsetWidth || 64);
      setTall(window.innerHeight > window.innerWidth * 1.55 && window.innerHeight >= 700);
    });
  }, []);
  // A crowded hand on a tall phone goes on two overlapping rows: the back row shows its corner indexes
  // above the front row, so every card stays readable at a bigger size.
  const groupGap = groups ? Math.min(14, cardW * 0.22) : 0;
  const oneRowStep = handCards.length > 1 ? (handW - cardW - 8) / (handCards.length - 1) : cardW;
  const rows = tall && handCards.length >= 9 && oneRowStep < cardW * 0.42 ? 2 : 1;
  const rowLift = cardW * 1.42 * 0.5;
  type Groups = typeof groups;
  const isBreak = (ids: string[], i: number, g: Groups) => i > 0 && !!g && g.get(ids[i]) !== g.get(ids[i - 1]);
  /** After a card moves to `at`, it joins the group it landed in (unless it still touches its own). */
  const regroup = (ids: string[], at: number): Groups => {
    if (!groups) return null;
    const own = groups.get(ids[at]);
    const near = [ids[at - 1], ids[at + 1]].filter(Boolean).map((id) => groups.get(id));
    if (near.includes(own)) return groups;
    const joined = near.find((g) => g !== undefined);
    return joined === undefined ? groups : new Map(groups).set(ids[at], joined);
  };
  /** Where each card goes for a given order: x, y (≤ 0, up from the bottom) and k, its place in its row (-1…1). */
  const layoutHand = (ids: string[], g: Groups = groups) => {
    const pos = new Map<string, { x: number; y: number; k: number }>();
    let split = ids.length;
    if (rows === 2) {
      // split in the middle, or at a nearby group boundary so a combination stays on one row
      const half = Math.ceil(ids.length / 2);
      split = half;
      for (let d = 0; d <= 2; d++) {
        if (isBreak(ids, half - d, g)) { split = half - d; break; }
        if (isBreak(ids, half + d, g)) { split = half + d; break; }
      }
    }
    const lay = (row: string[], y: number) => {
      const breaks: number[] = [];
      row.forEach((_, i) => breaks.push((breaks[i - 1] ?? 0) + (isBreak(row, i, g) ? 1 : 0)));
      const total = breaks[breaks.length - 1] ?? 0;
      const step = row.length > 1 ? Math.min(cardW * 0.7, (handW - cardW - 8 - total * groupGap) / (row.length - 1)) : 0;
      const width = step * Math.max(0, row.length - 1) + cardW + total * groupGap;
      const offset = Math.max(0, (handW - width) / 2);
      const mid = (row.length - 1) / 2;
      row.forEach((id, i) => pos.set(id, { x: offset + i * step + breaks[i] * groupGap, y, k: mid > 0 ? (i - mid) / mid : 0 }));
    };
    lay(ids.slice(0, split), rows === 2 ? -rowLift : 0);
    if (rows === 2) lay(ids.slice(split), 0);
    return pos;
  };
  const handIds = handCards.map((c) => c.id);
  const baseLayout = layoutHand(handIds);

  const myAreaRef = useRef<HTMLDivElement>(null);
  const [myH, setMyH] = useState(200);
  useLayoutEffect(() => {
    const el = myAreaRef.current;
    if (!el) return;
    return observeSize(el, () => setMyH(el.offsetHeight));
  }, []);

  // Drag a card: sideways to reorder (the other cards slide apart to show the slot),
  // or up onto the discard pile / a meld to play it.
  type DropTarget = 'hand' | 'discard' | `meld:${string}` | `staged:${number}` | null;
  const drag = useRef<{ id: string; startX: number; startY: number; moved: boolean } | null>(null);
  const [dragState, setDragging] = useState<{ id: string; dx: number; dy: number; target: DropTarget } | null>(null);
  // the turn timer can play the very card I'm holding: drop the drag with it
  const dragging = dragState && baseLayout.has(dragState.id) ? dragState : null;
  const inside = (r: DOMRect | undefined, x: number, y: number, pad = 10) =>
    !!r && x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
  // drop zones are measured once when a drag starts, not on every pointer move (each read forced a layout)
  const zones = useRef<{ hand?: DOMRect; discard?: DOMRect; melds: [string, DOMRect][]; staged: DOMRect[] } | null>(null);
  const measureZones = () => {
    zones.current = {
      hand: handRef.current?.getBoundingClientRect(),
      discard: discardRef.current?.getBoundingClientRect(),
      melds: [...(meldsRef.current?.querySelectorAll('[data-meld]') ?? [])].map((el) => [el.getAttribute('data-meld')!, el.getBoundingClientRect()]),
      staged: [...(myAreaRef.current?.querySelectorAll('.meld.staged') ?? [])].map((el) => el.getBoundingClientRect()),
    };
    return zones.current;
  };
  const dropTargetAt = (x: number, y: number): DropTarget => {
    const z = zones.current ?? measureZones();
    // groups put aside sit just above the hand and take cards at any time, even when it's not my turn
    if (!z.hand || y < z.hand.top) {
      const i = z.staged.findIndex((r) => inside(r, x, y, 5));
      if (i >= 0) return `staged:${i}`;
    }
    if (z.hand && y >= z.hand.top - cardW * 0.5) return 'hand';
    if (!canPlay) return null;
    if (inside(z.discard, x, y, 18)) return 'discard';
    if (opened) {
      for (const [id, r] of z.melds) if (inside(r, x, y)) return `meld:${id}`;
    }
    return null;
  };
  /** How far down a card may follow the finger: from the back row to the front row, never off the screen. */
  const dragY = (id: string, dy: number) => Math.min(-baseLayout.get(id)!.y, dy);
  /** The slot nearest to where the dragged card is now (works across both rows). */
  const slotFor = (id: string, dx: number, dy: number) => {
    const from = handIds.indexOf(id);
    const start = baseLayout.get(id)!;
    const x = start.x + dx;
    const y = start.y + dragY(id, dy);
    let to = from;
    let best = Infinity;
    handIds.forEach((other, i) => {
      const p = baseLayout.get(other)!;
      const dist = Math.abs(p.x - x) + Math.abs(p.y - y) * 1.5;
      if (dist < best) { best = dist; to = i; }
    });
    return { from, to };
  };
  // one stable handler for every card (reads the id from the element) so unchanged cards skip re-rendering
  const onCardDown = useCallback((e: RPointerEvent<HTMLDivElement>) => {
    const id = e.currentTarget.getAttribute('data-card');
    if (!id) return;
    drag.current = { id, startX: e.clientX, startY: e.clientY, moved: false };
    zones.current = null;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);
  // pointer moves come faster than the screen refreshes: re-render at most once per frame
  const moveFrame = useRef(0);
  const lastMove = useRef({ x: 0, y: 0 });
  const onHandMove = (e: RPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    lastMove.current = { x: e.clientX, y: e.clientY };
    if (!d.moved && Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > 8) {
      d.moved = true;
      measureZones();
    }
    if (!d.moved || moveFrame.current) return;
    moveFrame.current = requestAnimationFrame(() => {
      moveFrame.current = 0;
      const cur = drag.current;
      if (!cur) return;
      const { x, y } = lastMove.current;
      setDragging({ id: cur.id, dx: x - cur.startX, dy: y - cur.startY, target: dropTargetAt(x, y) });
    });
  };
  /** Dragging one of several selected cards moves them all. */
  const dragIds = (id: string) => (selected.includes(id) && selected.length > 1 ? selected : [id]);
  const onHandUp = (e: RPointerEvent) => {
    const d = drag.current;
    drag.current = null;
    cancelAnimationFrame(moveFrame.current);
    moveFrame.current = 0;
    setDragging(null);
    // cancelled = the phone took the touch over (notification shade, back gesture): never play a card for that
    if (!d || e.type === 'pointercancel' || !baseLayout.has(d.id)) return;
    if (!d.moved) return toggle(d.id);
    const target = dropTargetAt(e.clientX, e.clientY);
    if (target === 'discard') return void discard(d.id);
    const ids = dragIds(d.id);
    if (target?.startsWith('staged:')) {
      const group = staged[Number(target.slice(7))];
      if (group) addToStaged(group, ids);
      return;
    }
    if (target?.startsWith('meld:')) {
      const meld = view.melds.find((m) => m.id === target.slice(5));
      if (meld) void tapMeld(meld, ids);
      return;
    }
    if (target !== 'hand') return;
    const { from, to } = slotFor(d.id, e.clientX - d.startX, e.clientY - d.startY);
    if (from === to) return;
    const moved = moveId(handIds, from, to);
    setOrder([...moved, ...stagedIds]);
    setGroups(regroup(moved, to));
  };

  // While dragging, the other cards make room where the card would land (or close the hole when it's lifted out)
  const reorderPreview = dragging?.target === 'hand' ? slotFor(dragging.id, dragging.dx, dragging.dy) : null;
  const movedIds = reorderPreview ? moveId(handIds, reorderPreview.from, reorderPreview.to) : handIds;
  const layout = !dragging ? baseLayout
    : reorderPreview ? layoutHand(movedIds, regroup(movedIds, reorderPreview.to))
    : layoutHand(handIds.filter((x) => x !== dragging.id));
  // a gentle fan: the ends of each row tilt out and dip a little, like cards held in the hand
  const tilt = Math.min(4, (rows === 2 ? handCards.length / 2 : handCards.length) * 0.3);

  // ---- derived display ----
  const others = view.players
    .filter((p) => p.seat !== me)
    .map((p) => ({ p, pos: positionOf((p.seat - Math.max(me, 0) + n) % n, n) }));
  const seatOf = (uid: string) => room.seats.findIndex((x) => x?.userId === uid);
  const reactFor = (seat: number) => reactions.filter((r) => seatOf(r.userId) === seat).slice(-1)[0];
  const lastRound = view.history[view.history.length - 1];
  const turnName = view.players[view.turn]?.name;

  const meldsByOwner = view.players
    .map((p) => ({ p, melds: view.melds.filter((m) => m.owner === p.seat) }))
    .filter((g) => g.melds.length);

  // Melds on the table get the biggest card size that still fits the free space (scrolling only as a last resort)
  const meldShape = meldsByOwner.map((g) => g.melds.map((m) => m.cards.length).join('.')).join('|');
  const [meldW, setMeldW] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = meldsRef.current;
    if (!el) return;
    const groups = meldShape ? meldShape.split('|').map((g) => g.split('.').map(Number)) : [];
    const fit = () => {
      setMeldW(fitMeldWidth(groups, el.clientWidth, el.clientHeight));
      // still too many to show at once: fade the bottom edge so it's clear there's more to scroll to
      requestAnimationFrame(() => el.classList.toggle('more', el.scrollHeight > el.clientHeight + 2));
    };
    fit();
    return observeSize(el, fit);
  }, [meldShape]);

  const status = roundOver
    ? t('roundOver')
    : myTurn
      ? `${t('yourTurn')} ${view.phase === 'draw' ? t('drawHint') : t('playHint')}`
      : t('waitingFor', { name: turnName });

  const nameOf = (seat: number) => (seat === me ? t('you') : view.players[seat].name);
  const reveal = roundOver && !resultsShown && lastRound && (
    <div className="round-reveal" role="status">
      <b>
        {lastRound.winner === null ? t('blocked') : lastRound.winner === me ? t('youWinRound') : t('wins', { name: nameOf(lastRound.winner) })}
        {lastRound.rami && <span className="rami-badge">{t('rami')}</span>}
      </b>
      {lastRound.joker && <span>★ → {nameOf(lastRound.joker.to)} <b className="num">+{lastRound.joker.points}</b></span>}
      <Button size="sm" variant="gold" icon="trophy" onClick={() => setResultsShown(true)}>{t('seeResults')}</Button>
    </div>
  );

  return (
    <div className={`table-page table-${theme.id}`} style={{ background: theme.rim, ['--accent' as string]: theme.accent, ['--trim' as string]: theme.trim, ['--print' as string]: theme.print }}>
      <div className="felt" style={{ ['--my-h' as string]: `${myH}px` }}>
        {/* the cloth is painted once on its own layer, so animations above it never repaint it */}
        <div className="felt-bg" style={{ background: theme.felt }} aria-hidden />
        {/* top bar */}
        <div className="topbar">
          <IconButton icon="menu" label={t('settingsTitle')} onClick={() => setPanel('menu')} />
          <div className="topbar-info">
            <span className="info-strip">
              {offline ? <span className="info-solo"><Icon name="robot" size={13} /> {t('soloTitle')}</span>
                : room.kind === 'daily' ? <span className="info-solo"><Icon name="calendar" size={13} /> {t('daily')}</span>
                : <b>{room.code}</b>}
              <span className="sep" />
              <span>{t('round', { n: view.round })}</span>
              <span className="sep hide-sm" />
              <span className="hide-sm">
                {s.endMode === 'points' ? t('limit', { n: s.targetPoints }) : t('roundsLeft', { n: view.round, total: s.rounds })}
              </span>
            </span>
          </div>
          {!offline && <VoiceControls voice={voice} onFelt />}
          <IconButton icon="trophy" label={t('scores')} onClick={() => setPanel('scores')} />
          {!offline && <IconButton icon="chat" label={t('chat')} badge={unread} onClick={() => setPanel('chat')} />}
        </div>

        {me >= 0 && !offline && <NotifBanner />}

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
              {view.discardDeuxieme && <span className="deuxieme-badge">{t('deuxiemeBadge')}</span>}
            </div>
            {/* points the next opening must reach: goes up each time someone opens */}
            <div className="open-need" aria-live="polite">
              <span>{t('openNeed')}</span>
              <b key={need} className="num">{need}</b>
            </div>
          </div>

          <div className="melds" ref={meldsRef} style={meldW ? { ['--mw' as string]: meldW + 'px' } : undefined}>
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
              {!offline && !myTurn && !roundOver && view.players[view.turn] && !view.players[view.turn].isBot && view.turn !== me && (
                <Chip icon="bell" className="nudge-chip" onClick={nudge}>
                  {t('nudge')}
                </Chip>
              )}
              {secsLeft !== null && view.turn === me && !roundOver && (
                <span className={`timer ${secsLeft <= 10 ? 'low' : ''}`}>
                  <Icon name="timer" size={13} /> {secsLeft}
                </span>
              )}
              <Pressable className="my-total" onClick={() => setPanel('scores')} title={t('scores')}>
                {t('total')} <b className="num">{view.teamTotals && view.players[me].team !== null ? view.teamTotals[view.players[me].team!] : view.totals[me]}</b>
              </Pressable>
            </div>

            {reveal}

            {staged.length > 0 && (
              <div className="staging">
                {staged.map((g, i) => (
                  <Pressable key={i} className={`meld staged ${dragging && grown(g, dragIds(dragging.id)) ? 'droppable' : ''} ${dragging?.target === `staged:${i}` && grown(g, dragIds(dragging.id)) ? 'drop-hover' : ''}`} aria-label={t('clearStaging')} onClick={() => setStaged((st) => st.filter((x) => x !== g))}>
                    {g.map((id) => byId.get(id) && <Card key={id} card={byId.get(id)!} prefs={prefs} className="mini" />)}
                    <span className="staged-pts">{stagedShapes[i]?.points}</span>
                  </Pressable>
                ))}
                {/* the open button sits with the groups it lays down; until they reach the minimum it shows how far there is to go */}
                {canPlay && !opened ? (
                  <>
                    <Button size="sm" variant="gold" icon="layDown" className="open-btn" disabled={busy || !(canOpen || goOut)} onClick={() => void (canOpen ? openNow() : goOut && finish(goOut))}>
                      {canOpen || goOut ? t('openNow', { n: stagedPoints }) : t('needToOpen', { n: stagedPoints, need })}
                    </Button>
                    <Chip icon="undo" iconSize={17} label={t('clearStaging')} onClick={() => setStaged([])} />
                  </>
                ) : opened ? (
                  <>
                    {canPlay && (
                      <Button size="sm" icon="layDown" disabled={busy || handCards.length < 1} onClick={openNow}>{t('meld')} <span className="num">{stagedPoints}</span></Button>
                    )}
                    <Chip icon="undo" iconSize={17} label={t('clearStaging')} onClick={() => setStaged([])} />
                  </>
                ) : (
                  <div className={`staging-total ${canOpen ? 'ok' : ''}`}>{t('needToOpen', { n: stagedPoints, need })}</div>
                )}
              </div>
            )}

            <div className="actions">
              <Chip icon="sortSuit" iconSize={17} label={t('sortSuit')} onClick={() => sortBy(suitSort)} />
              <Chip icon="sortRank" iconSize={17} label={t('sortRank')} onClick={() => sortBy(rankSort)} />
              <Chip icon="group" iconSize={17} label={t('smartSort')} active={!!groups} onClick={smartSort} />
              {/* groups can be prepared at any time; once opened, on my turn they go straight to the table instead */}
              {selShape && !roundOver && !(opened && canPlay) && <Button size="sm" variant="secondary" icon="plus" onClick={stage}>{t('addGroup')} <span className="num">{selShape.points}</span></Button>}
              {myTurn && view.phase === 'play' && (
                <>
                  <Chip icon="bulb" iconSize={17} label={t('hint')} onClick={hint} />
                  {selShape && opened && <Button size="sm" icon="layDown" disabled={busy} onClick={layDown}>{t('meld')} <span className="num">{selShape.points}</span></Button>}
                  {selCards.length >= 3 && !selShape && (() => {
                    const why = explainInvalid(selCards, s);
                    return why ? <span className="chip bad why"><Icon name="close" size={14} /> {t(why.key, why.vars)}</span> : null;
                  })()}
                  {selected.length === 1 && selected[0] !== view.took && <Button size="sm" variant="danger" icon="discard" disabled={busy} onClick={() => discard()}>{t('discard')}</Button>}
                  {view.took && view.hand.some((c) => c.id === view.took) && (
                    <Button size="sm" variant="gold" icon="undo" disabled={busy} onClick={giveBack}>{t('returnCard')}</Button>
                  )}
                </>
              )}
              {opened && myTurn && view.phase === 'play' && selected.length > 0 && selected.length < 3 && view.melds.length > 0 && <span className="hint-text">{t('tapMeld')}</span>}
              {fitIds.size > 0 && selected.length === 0 && <span className="hint-text">{t('fitsHint')}</span>}
            </div>

            <div className={`hand ${rows === 2 ? 'two-rows' : ''}`} ref={handRef} onPointerMove={onHandMove} onPointerUp={onHandUp} onPointerCancel={onHandUp}>
              <div className="cw-probe" ref={probeRef} aria-hidden />
              {reorderPreview && dragging && (() => {
                const p = layout.get(dragging.id)!;
                return <div className="drop-slot" style={{ transform: `translate3d(${p.x}px, ${p.y}px, 0)`, zIndex: reorderPreview.to }} />;
              })()}
              {handCards.map((c, i) => {
                const isDragged = dragging?.id === c.id;
                const sel = selected.includes(c.id);
                const p = isDragged ? baseLayout.get(c.id)! : layout.get(c.id) ?? baseLayout.get(c.id)!;
                const y = p.y + p.k * p.k * cardW * 0.08 - (sel ? cardW * 0.26 : 0);
                const transform = isDragged
                  ? `translate3d(${p.x + dragging!.dx}px, ${p.y + dragY(c.id, dragging!.dy) - 14}px, 0) rotate(${Math.max(-8, Math.min(8, dragging!.dx / 30))}deg) scale(1.08)`
                  : `translate3d(${p.x.toFixed(1)}px, calc(${y.toFixed(1)}px + var(--hov, 0px)), 0) rotate(${(p.k * tilt).toFixed(2)}deg)`;
                return (
                  <HandCard
                    key={c.id}
                    card={c}
                    prefs={prefs}
                    selected={sel}
                    className={`in-hand ${fresh === c.id ? 'fresh' : ''} ${view.took === c.id ? 'took' : ''} ${fitIds.has(c.id) ? 'fits' : ''} ${shake && sel && Date.now() - shake < 600 ? 'shake' : ''} ${isDragged ? `dragging ${dragging!.target && dragging!.target !== 'hand' ? 'over-target' : ''}` : ''}`}
                    transform={transform}
                    z={isDragged ? 100 : i}
                    onPointerDown={onCardDown}
                  />
                );
              })}
            </div>
          </div>
        ) : (
          <div ref={myAreaRef} className="my-area spectator"><div className="status">{t('spectating')} · {status}</div>{reveal}</div>
        )}
      </div>

      {/* ---- overlays ---- */}
      {gift && (
        <Modal title={t('giveJoker')} onClose={closeGift}>
          <p className="muted">{t('giveJokerHint', { n: JOKER_GIFT_PENALTY })}</p>
          <div className="joker-targets">
            {targets.map((seat) => (
              <Pressable key={seat} className="joker-target" disabled={busy} onClick={() => { setGift(null); void send({ ...gift, to: seat }); }}>
                <Avatar id={room.seats[seat]?.userId ?? null} name={view.players[seat].name} ver={room.seats[seat]?.avatarVer} size={40} bot={view.players[seat].isBot} />
                <span className="joker-target-name">{view.players[seat].name}</span>
                <span className="num">{view.totals[seat]} → {view.totals[seat] + JOKER_GIFT_PENALTY}</span>
              </Pressable>
            ))}
          </div>
        </Modal>
      )}
      {roundOver && resultsShown && lastRound && (
        <RoundEnd view={view} room={room} onLeave={onLeave} secsLeft={secsLeft} />
      )}
      {panel === 'scores' && <Scores view={view} room={room} onClose={closePanel} />}
      {panel === 'chat' && <ChatPanel chat={chat} onClose={closePanel} />}
      {panel === 'menu' && (
        <Sheet title={t('settingsTitle')} className="settings-sheet" onClose={closePanel}>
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
            <Button variant="ghost" icon="home" onClick={onLeave}>
              {t('backHome')}
            </Button>
        </Sheet>
      )}
    </div>
  );
}
