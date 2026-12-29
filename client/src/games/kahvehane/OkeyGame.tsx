import React, { useEffect, useMemo, useRef, useState } from 'react';

export type OkeyColor = 'red' | 'black' | 'blue' | 'yellow' | 'fake';
export type OkeyRegularColor = Exclude<OkeyColor, 'fake'>;

export interface OkeyTile {
  id: string;
  color: OkeyColor;
  number: number;
  isFake?: boolean;
}

interface OkeySeatView {
  seatIndex: number;
  occupied: boolean;
  playerId: string | null;
  name: string | null;
  connected: boolean;
  disconnectedAtMs: number | null;
  tileCount: number;
  isTurn: boolean;
  isHost: boolean;
  score: number;
  topDiscard: OkeyTile | null;
  discardCount: number;
}

export interface OkeyClientState {
  tableId: string;
  label?: string;
  status: 'waiting' | 'playing' | 'finished';
  mode: 'multi' | 'practice';
  phase: 'waiting' | 'draw' | 'discard' | 'finished';
  roundNumber: number;
  seatIndex: number | null;
  turnSeat: number;
  starterSeat: number;
  isMyTurn: boolean;
  canDrawDiscard: boolean;
  prevDiscardTile: OkeyTile | null;
  indicator: OkeyTile | null;
  okeyDef: { color: OkeyRegularColor; number: number } | null;
  deckCount: number;
  myHand: OkeyTile[];
  seats: OkeySeatView[];
  lastAction: string;
  winnerId: string | null;
  winnerName: string | null;
  winMode: 'series' | 'pairs' | null;
  okeyFinish: boolean;
  finishTile: OkeyTile | null;
  winningHand: OkeyTile[] | null;
}

export interface OkeyGameProps {
  state: Record<string, unknown> | null;
  playerId: string | null;
  tableId: string;
  onAction: (payload: Record<string, unknown>) => void;
  onLeave: () => void;
  onOrderTea?: () => void;
}

const RACK_ROWS = 2;
const RACK_COLS = 14;
const RACK_SLOTS = RACK_ROWS * RACK_COLS; // STRICTLY 2 x 14 = 28 slots

const TILE_COLOR_HEX: Record<OkeyRegularColor, string> = {
  red: '#C24136',
  black: '#1A1D22',
  blue: '#1E5B94',
  yellow: '#B87A14',
};

const COLOR_ORDER: Record<OkeyRegularColor, number> = {
  red: 0,
  black: 1,
  blue: 2,
  yellow: 3,
};

const COLOR_DOT_HEX: Record<OkeyRegularColor, string> = {
  red: '#C24136',
  black: '#2A2F36',
  blue: '#266BAE',
  yellow: '#D4A259',
};

function playTileClack(pitch = 1): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(620 * pitch, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(210 * pitch, ctx.currentTime + 0.045);
    gain.gain.setValueAtTime(0.16, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.06);
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 120);
  } catch {
    // Ignore audio errors
  }
}

function isRealOkey(tile: OkeyTile, okeyDef: { color: OkeyRegularColor; number: number } | null): boolean {
  if (!okeyDef || tile.isFake || tile.color === 'fake') return false;
  return tile.color === okeyDef.color && tile.number === okeyDef.number;
}

function sortIntoSeries(tiles: OkeyTile[], okeyDef: { color: OkeyRegularColor; number: number } | null): (string | null)[] {
  const result = new Array<string | null>(RACK_SLOTS).fill(null);
  const okeys = tiles.filter((t) => isRealOkey(t, okeyDef));
  const regular = tiles.filter((t) => !isRealOkey(t, okeyDef));

  const byColor = new Map<OkeyRegularColor, OkeyTile[]>();
  for (const c of ['red', 'black', 'blue', 'yellow'] as OkeyRegularColor[]) {
    byColor.set(c, []);
  }
  for (const t of regular) {
    const col: OkeyRegularColor = t.isFake || t.color === 'fake' ? (okeyDef?.color ?? 'red') : t.color;
    byColor.get(col)!.push(t);
  }

  let row = 0;
  let colIdx = 0;
  const place = (id: string) => {
    if (colIdx >= RACK_COLS) {
      row += 1;
      colIdx = 0;
    }
    if (row >= RACK_ROWS) {
      const empty = result.findIndex((s) => s === null);
      if (empty !== -1) result[empty] = id;
      return;
    }
    result[row * RACK_COLS + colIdx] = id;
    colIdx += 1;
  };

  for (const color of ['red', 'black', 'blue', 'yellow'] as OkeyRegularColor[]) {
    const group = byColor.get(color)!;
    group.sort((a, b) => {
      const na = a.isFake || a.color === 'fake' ? (okeyDef?.number ?? 0) : a.number;
      const nb = b.isFake || b.color === 'fake' ? (okeyDef?.number ?? 0) : b.number;
      return na - nb;
    });
    if (group.length === 0) continue;
    if (colIdx > 0 && colIdx + group.length > RACK_COLS && row === 0) {
      row = 1;
      colIdx = 0;
    }
    for (const t of group) place(t.id);
    if (colIdx > 0 && colIdx < RACK_COLS) colIdx += 1; // spacer
  }

  for (const t of okeys) place(t.id);
  return result;
}

function sortIntoPairs(tiles: OkeyTile[], okeyDef: { color: OkeyRegularColor; number: number } | null): (string | null)[] {
  const result = new Array<string | null>(RACK_SLOTS).fill(null);
  const okeys = tiles.filter((t) => isRealOkey(t, okeyDef));
  const regular = tiles.filter((t) => !isRealOkey(t, okeyDef));

  const effColor = (t: OkeyTile): OkeyRegularColor =>
    t.isFake || t.color === 'fake' ? (okeyDef?.color ?? 'red') : t.color;
  const effNum = (t: OkeyTile): number =>
    t.isFake || t.color === 'fake' ? (okeyDef?.number ?? 0) : t.number;

  // Group identical tiles into pairs first
  const map = new Map<string, OkeyTile[]>();
  for (const t of regular) {
    const k = `${effColor(t)}-${effNum(t)}`;
    const list = map.get(k) ?? [];
    list.push(t);
    map.set(k, list);
  }

  const pairs: OkeyTile[][] = [];
  const singles: OkeyTile[] = [];
  for (const list of map.values()) {
    while (list.length >= 2) {
      pairs.push([list.pop()!, list.pop()!]);
    }
    if (list.length === 1) singles.push(list[0]);
  }
  pairs.sort((a, b) => effNum(a[0]) - effNum(b[0]));
  singles.sort((a, b) => {
    const nd = effNum(a) - effNum(b);
    return nd !== 0 ? nd : COLOR_ORDER[effColor(a)] - COLOR_ORDER[effColor(b)];
  });

  let idx = 0;
  for (const p of pairs) {
    if (idx % RACK_COLS === RACK_COLS - 1) idx += 1; // keep pair together
    if (idx < RACK_SLOTS) result[idx++] = p[0].id;
    if (idx < RACK_SLOTS) result[idx++] = p[1].id;
  }
  if (idx > 0 && idx < RACK_COLS) {
    idx = RACK_COLS; // place singles & okeys on second row
  }
  for (const s of [...singles, ...okeys]) {
    if (idx < RACK_SLOTS) {
      result[idx++] = s.id;
    } else {
      const empty = result.findIndex((x) => x === null);
      if (empty !== -1) result[empty] = s.id;
    }
  }
  return result;
}

const TileFace: React.FC<{
  tile: OkeyTile;
  okeyDef: { color: OkeyRegularColor; number: number } | null;
  compact?: boolean;
  selected?: boolean;
  dragging?: boolean;
}> = ({ tile, okeyDef, compact = false, selected = false, dragging = false }) => {
  const wildcard = isRealOkey(tile, okeyDef);
  const fake = Boolean(tile.isFake || tile.color === 'fake');
  const displayColor: OkeyRegularColor = fake ? (okeyDef?.color ?? 'red') : (tile.color as OkeyRegularColor);
  const textColor = fake ? '#2D5447' : TILE_COLOR_HEX[displayColor] ?? '#1A1D22';

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        borderRadius: compact ? 5 : 7,
        background: fake
          ? 'linear-gradient(165deg, #F8F3E6 0%, #E7DFCA 100%)'
          : 'linear-gradient(165deg, #FCF8F0 0%, #EAE1D0 100%)',
        border: wildcard
          ? '2px solid #D4A259'
          : selected
            ? '2px solid #D4A259'
            : '1px solid rgba(58, 43, 28, 0.38)',
        boxShadow: dragging
          ? '0 14px 28px rgba(0, 0, 0, 0.55), 0 0 0 2px #D4A259'
          : selected
            ? '0 6px 14px rgba(0, 0, 0, 0.45), 0 0 0 2px rgba(212, 162, 89, 0.55)'
            : wildcard
              ? '0 3px 8px rgba(0, 0, 0, 0.38), inset 0 1px 0 #FFFDF7, 0 0 12px rgba(212, 162, 89, 0.55)'
              : '0 3px 6px rgba(0, 0, 0, 0.34), inset 0 1px 0 #FFFDF7, inset 0 -2px 0 rgba(120, 96, 68, 0.22)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        lineHeight: 1,
        transition: dragging ? 'none' : 'transform 120ms ease, box-shadow 120ms ease',
      }}
    >
      {wildcard && (
        <span
          title="Okey Taşı (Joker)"
          style={{
            position: 'absolute',
            top: compact ? 1 : 2,
            right: compact ? 2 : 3,
            fontSize: compact ? 7 : 9,
            color: '#9C6D22',
            fontWeight: 800,
          }}
        >
          ★
        </span>
      )}

      {fake ? (
        <>
          <span
            style={{
              fontFamily: 'var(--nc-font-display)',
              fontSize: compact ? 12 : 'clamp(13px, 2.2vw, 19px)',
              fontWeight: 800,
              color: '#2D5447',
            }}
          >
            ✦
          </span>
          <span
            style={{
              fontSize: compact ? 6.5 : 8,
              fontWeight: 700,
              color: '#6C5A40',
              letterSpacing: '0.02em',
              marginTop: 1,
            }}
          >
            S
          </span>
        </>
      ) : (
        <>
          <span
            style={{
              fontFamily: 'var(--nc-font-ui)',
              fontSize: compact ? 14 : 'clamp(14px, 2.5vw, 22px)',
              fontWeight: 800,
              color: textColor,
              letterSpacing: '-0.03em',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {tile.number}
          </span>
          <span
            style={{
              width: compact ? 5 : 7,
              height: compact ? 5 : 7,
              borderRadius: '50%',
              marginTop: compact ? 2 : 4,
              background: COLOR_DOT_HEX[displayColor],
              boxShadow: wildcard ? '0 0 6px #D4A259' : 'none',
            }}
          />
        </>
      )}
    </div>
  );
};

export const OkeyGame: React.FC<OkeyGameProps> = ({
  state: rawState,
  playerId,
  onAction,
  onLeave,
}) => {
  const state = rawState as unknown as OkeyClientState | null;
  const [slots, setSlots] = useState<(string | null)[]>(() => new Array<string | null>(RACK_SLOTS).fill(null));
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [hoverSlot, setHoverSlot] = useState<number | null>(null);
  const [overDiscard, setOverDiscard] = useState(false);

  const rackRef = useRef<HTMLDivElement | null>(null);
  const discardZoneRef = useRef<HTMLButtonElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    tileId: string;
    fromSlot: number;
    startX: number;
    startY: number;
    moved: boolean;
  } | null>(null);
  const [dragVisual, setDragVisual] = useState<{
    tileId: string;
    x: number;
    y: number;
    width: number;
    height: number;
  } | null>(null);

  const tileById = useMemo(() => {
    const map = new Map<string, OkeyTile>();
    for (const t of state?.myHand ?? []) {
      map.set(t.id, t);
    }
    return map;
  }, [state?.myHand]);

  // Reconcile 28-slot rack whenever server hand changes
  useEffect(() => {
    const hand = state?.myHand ?? [];
    const validIds = new Set(hand.map((t) => t.id));
    setSlots((prev) => {
      const next = prev.map((id) => (id && validIds.has(id) ? id : null));
      const placed = new Set(next.filter((x): x is string => x !== null));
      const missing = hand.filter((t) => !placed.has(t.id));
      if (missing.length === 0 && placed.size === prev.filter(Boolean).length) {
        return prev;
      }
      // Initial deal: distribute neatly across both rows (row 0 up to 8, row 1 rest)
      if (placed.size === 0 && missing.length >= 14) {
        const fresh = new Array<string | null>(RACK_SLOTS).fill(null);
        const topCount = Math.min(8, missing.length);
        for (let i = 0; i < topCount; i++) fresh[i] = missing[i].id;
        for (let i = topCount; i < missing.length && i - topCount < RACK_COLS; i++) {
          fresh[RACK_COLS + (i - topCount)] = missing[i].id;
        }
        return fresh;
      }
      for (const t of missing) {
        const emptyIdx = next.findIndex((s) => s === null);
        if (emptyIdx !== -1) next[emptyIdx] = t.id;
      }
      return next;
    });

    if (selectedTileId && !validIds.has(selectedTileId)) {
      setSelectedTileId(null);
    }
  }, [state?.myHand, state?.roundNumber, selectedTileId]);

  const swapSlots = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || from >= RACK_SLOTS || to >= RACK_SLOTS) return;
    setSlots((prev) => {
      const next = [...prev];
      const tmp = next[to];
      next[to] = next[from];
      next[from] = tmp;
      return next;
    });
    playTileClack(1.05);
  };

  const handleSlotTap = (slotIdx: number) => {
    const tileId = slots[slotIdx];
    if (selectedTileId === null) {
      if (tileId) {
        setSelectedTileId(tileId);
        playTileClack(1.15);
      }
      return;
    }
    if (tileId === selectedTileId) {
      setSelectedTileId(null);
      return;
    }
    const fromSlot = slots.indexOf(selectedTileId);
    if (fromSlot !== -1) {
      swapSlots(fromSlot, slotIdx);
    }
    setSelectedTileId(null);
  };

  const findSlotAtPoint = (clientX: number, clientY: number): number | null => {
    const rack = rackRef.current;
    if (!rack) return null;
    const slotNodes = rack.querySelectorAll<HTMLElement>('[data-okey-slot]');
    for (let i = 0; i < slotNodes.length; i++) {
      const r = slotNodes[i].getBoundingClientRect();
      if (clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom) {
        return Number(slotNodes[i].dataset.okeySlot);
      }
    }
    return null;
  };

  const isPointInDiscard = (clientX: number, clientY: number): boolean => {
    const btn = discardZoneRef.current;
    if (!btn) return false;
    const r = btn.getBoundingClientRect();
    return clientX >= r.left && clientX <= r.right && clientY >= r.top && clientY <= r.bottom;
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>, slotIdx: number, tileId: string) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    if (dragRef.current) return; // single-pointer rule
    const rect = e.currentTarget.getBoundingClientRect();
    dragRef.current = {
      pointerId: e.pointerId,
      tileId,
      fromSlot: slotIdx,
      startX: e.clientX,
      startY: e.clientY,
      moved: false,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragVisual({
      tileId,
      x: e.clientX,
      y: e.clientY,
      width: rect.width,
      height: rect.height,
    });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    const dist = Math.hypot(e.clientX - d.startX, e.clientY - d.startY);
    if (dist > 6) d.moved = true;
    setDragVisual((prev) => (prev ? { ...prev, x: e.clientX, y: e.clientY } : null));
    if (d.moved) {
      setHoverSlot(findSlotAtPoint(e.clientX, e.clientY));
      setOverDiscard(Boolean(canDiscard && isPointInDiscard(e.clientX, e.clientY)));
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = dragRef.current;
    if (!d || d.pointerId !== e.pointerId) return;
    dragRef.current = null;
    setDragVisual(null);
    setHoverSlot(null);
    setOverDiscard(false);

    if (!d.moved) {
      handleSlotTap(d.fromSlot);
      return;
    }

    if (canDiscard && isPointInDiscard(e.clientX, e.clientY)) {
      playTileClack(0.85);
      onAction({ type: 'discard', tileId: d.tileId });
      setSelectedTileId(null);
      return;
    }

    const targetSlot = findSlotAtPoint(e.clientX, e.clientY);
    if (targetSlot !== null && targetSlot !== d.fromSlot) {
      swapSlots(d.fromSlot, targetSlot);
      setSelectedTileId(null);
    }
  };

  if (!state) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: 'var(--nc-text-muted)' }}>
        Okey masası hazırlanıyor...
      </div>
    );
  }

  const occupied = state.seats.filter((s) => s.occupied);
  const myHandCount = state.myHand.length;
  const canDraw = state.status === 'playing' && state.isMyTurn && myHandCount === 14;
  const canDiscard = state.status === 'playing' && state.isMyTurn && myHandCount === 15;
  const canFinish = state.status === 'playing' && state.isMyTurn && (myHandCount === 14 || myHandCount === 15);
  const draggedTile = dragVisual ? tileById.get(dragVisual.tileId) : null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
        width: '100%',
        height: '100%',
        minHeight: 0,
      }}
    >
      {/* Top Status Strip + Opponents */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderRadius: 10,
          background: 'rgba(20, 23, 28, 0.72)',
          border: '1px solid rgba(212, 162, 89, 0.28)',
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {state.seats.map((s) => {
            const isMe = s.playerId === playerId;
            return (
              <div
                key={s.seatIndex}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '4px 10px',
                  borderRadius: 999,
                  fontSize: 12,
                  background: s.isTurn
                    ? 'rgba(212, 162, 89, 0.24)'
                    : s.occupied
                      ? 'rgba(45, 84, 71, 0.28)'
                      : 'rgba(244, 239, 230, 0.06)',
                  border: s.isTurn
                    ? '1px solid #D4A259'
                    : '1px solid rgba(244, 239, 230, 0.14)',
                  color: s.occupied ? 'var(--nc-text)' : 'var(--nc-text-dim)',
                }}
              >
                <span
                  style={{
                    width: 7,
                    height: 7,
                    borderRadius: '50%',
                    background: !s.occupied ? '#5A5E66' : s.connected ? '#4CA97D' : '#C24136',
                  }}
                />
                <span style={{ fontWeight: isMe ? 700 : 600 }}>
                  {s.occupied ? `${s.name}${isMe ? ' (Sen)' : ''}` : `Koltuk ${s.seatIndex + 1} Boş`}
                </span>
                {s.occupied && !s.connected && (
                  <span style={{ fontSize: 10, color: '#F6B8B2', fontWeight: 700 }}>90sn</span>
                )}
                {s.occupied && state.status === 'playing' && (
                  <span className="nc-mono" style={{ fontSize: 11, color: '#D4A259' }}>
                    {s.tileCount} taş
                  </span>
                )}
                {s.occupied && state.mode === 'multi' && (
                  <span className="nc-mono" style={{ fontSize: 11, color: 'var(--nc-text-muted)' }}>
                    ({s.score}p)
                  </span>
                )}
              </div>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span
            style={{
              fontSize: 11.5,
              color: state.isMyTurn ? '#E5BE7E' : 'var(--nc-text-muted)',
              fontWeight: 600,
            }}
          >
            {state.status === 'waiting'
              ? state.mode === 'practice'
                ? 'Pratik Modu'
                : `${occupied.length}/4 Oyuncu`
              : state.mode === 'practice'
                ? 'Tek Başına Pratik'
                : state.isMyTurn
                  ? myHandCount === 15
                    ? 'Sıra Sende · Taş At'
                    : 'Sıra Sende · Taş Çek'
                  : 'Rakibin Sırası'}
          </span>
        </div>
      </div>

      {/* Waiting Lobby */}
      {state.status === 'waiting' && (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 14,
            padding: 24,
            borderRadius: 14,
            background: 'radial-gradient(circle at 50% 35%, #23463B 0%, #162B24 100%)',
            border: '2px solid rgba(212, 162, 89, 0.38)',
            textAlign: 'center',
          }}
        >
          <div className="nc-eyebrow">NilfCon Kahvehanesi</div>
          <h3 className="nc-display" style={{ margin: 0, fontSize: 'clamp(22px, 4vw, 30px)', textWrap: 'balance' }}>
            {occupied.length < 2 ? 'Arkadaşını Bekle' : 'Okey Masası Hazır!'}
          </h3>
          <p style={{ margin: 0, maxWidth: 460, fontSize: 13.5, color: '#D6D0C4', lineHeight: 1.5, textWrap: 'pretty' }}>
            Gerçek 106 taşlı Türk Okeyi — yapay zeka bot yoktur! Başlayan oyuncu <strong>15 taş</strong>, diğer oyuncular <strong>14 taş</strong> alır. Istaka 2×14 (28 yuva).
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 4 }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              disabled={occupied.length < 2}
              style={{ minHeight: 44, padding: '0 20px' }}
              onClick={() => onAction({ type: 'start', mode: 'multi' })}
            >
              Oyunu Başlat ({occupied.length}/4)
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-pine"
              style={{ minHeight: 44, padding: '0 18px' }}
              onClick={() => onAction({ type: 'start_practice' })}
            >
              Tek Başına Taş Dizme Pratiği
            </button>
            <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
              Masadan Kalk
            </button>
          </div>
        </div>
      )}

      {/* Active / Finished Felt Table */}
      {state.status !== 'waiting' && (
        <>
          <div
            style={{
              position: 'relative',
              flex: '1 1 auto',
              minHeight: 165,
              borderRadius: 14,
              background: 'radial-gradient(circle at 50% 42%, #295245 0%, #173028 75%, #12241E 100%)',
              border: '3px solid #6E4728',
              boxShadow: 'inset 0 4px 22px rgba(0, 0, 0, 0.45), 0 8px 24px rgba(0, 0, 0, 0.4)',
              padding: '12px 14px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
            }}
          >
            {/* Winner Banner */}
            {state.status === 'finished' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 10,
                  zIndex: 10,
                  borderRadius: 12,
                  background: 'rgba(20, 23, 28, 0.92)',
                  border: '2px solid #D4A259',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  padding: 16,
                  textAlign: 'center',
                }}
              >
                <div className="nc-eyebrow">
                  {state.okeyFinish ? 'OKEY ATARAK BİTİRİŞ!' : state.winnerId ? 'EL TAMAMLANDI' : 'BERABERE'}
                </div>
                <div className="nc-display" style={{ fontSize: 'clamp(22px, 4vw, 30px)', fontWeight: 700, color: '#F4EFE6' }}>
                  {state.winnerName
                    ? `${state.winnerName} (${state.winMode === 'pairs' ? '7 Çift' : 'Seri'})`
                    : 'Taş kalmadı'}
                </div>
                <div style={{ fontSize: 13, color: '#B3ACA0' }}>{state.lastAction}</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="nc-btn nc-btn-primary"
                    style={{ minHeight: 44 }}
                    onClick={() =>
                      onAction({ type: state.mode === 'practice' ? 'start_practice' : 'rematch' })
                    }
                  >
                    Yeni El Dağıt
                  </button>
                  <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
                    Masadan Kalk
                  </button>
                </div>
              </div>
            )}

            {/* Center Row: Previous Discard, Draw Deck, Indicator/Okey, My Discard Drop Zone */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexWrap: 'wrap',
                gap: 'clamp(10px, 3vw, 28px)',
                width: '100%',
              }}
            >
              {/* Draw From Left Discard */}
              <button
                type="button"
                disabled={!state.canDrawDiscard}
                onClick={() => {
                  playTileClack(0.95);
                  onAction({ type: 'draw_discard' });
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 5,
                  background: state.canDrawDiscard ? 'rgba(212, 162, 89, 0.16)' : 'rgba(20, 23, 28, 0.35)',
                  border: state.canDrawDiscard ? '2px solid #D4A259' : '1.5px dashed rgba(244, 239, 230, 0.25)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  cursor: state.canDrawDiscard ? 'pointer' : 'default',
                  minWidth: 74,
                  minHeight: 82,
                  color: 'var(--nc-text)',
                }}
              >
                <div style={{ width: 40, height: 54 }}>
                  {state.prevDiscardTile ? (
                    <TileFace tile={state.prevDiscardTile} okeyDef={state.okeyDef} compact />
                  ) : (
                    <div
                      style={{
                        width: '100%',
                        height: '100%',
                        borderRadius: 5,
                        border: '1px dashed rgba(244, 239, 230, 0.28)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontSize: 10,
                        color: 'rgba(244, 239, 230, 0.45)',
                      }}
                    >
                      Boş
                    </div>
                  )}
                </div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: state.canDrawDiscard ? '#E5BE7E' : 'var(--nc-text-muted)' }}>
                  Yandan Al
                </span>
              </button>

              {/* Center Draw Stack */}
              <button
                type="button"
                disabled={!canDraw}
                onClick={() => {
                  playTileClack(0.92);
                  onAction({ type: 'draw_deck' });
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 5,
                  background: canDraw ? 'rgba(212, 162, 89, 0.2)' : 'rgba(20, 23, 28, 0.35)',
                  border: canDraw ? '2px solid #E5BE7E' : '1.5px solid rgba(244, 239, 230, 0.2)',
                  borderRadius: 10,
                  padding: '8px 14px',
                  cursor: canDraw ? 'pointer' : 'default',
                  minWidth: 82,
                  minHeight: 82,
                  color: 'var(--nc-text)',
                }}
              >
                <div
                  style={{
                    width: 42,
                    height: 54,
                    borderRadius: 6,
                    background: 'linear-gradient(145deg, #F4EFE6 0%, #D9CDB8 100%)',
                    border: '2px solid #7C5C38',
                    boxShadow: '2px 2px 0 #C4B395, 4px 4px 0 #9D8868, 0 6px 14px rgba(0,0,0,0.4)',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#2A1D12',
                  }}
                >
                  <span className="nc-mono" style={{ fontSize: 16, fontWeight: 800 }}>
                    {state.deckCount}
                  </span>
                </div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: canDraw ? '#E5BE7E' : 'var(--nc-text-muted)' }}>
                  {canDraw ? 'Taş Çek' : 'Deste'}
                </span>
              </button>

              {/* Indicator (Gösterge) & Okey Badge */}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 5,
                  background: 'rgba(20, 23, 28, 0.45)',
                  border: '1px solid rgba(212, 162, 89, 0.35)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  minWidth: 78,
                  minHeight: 82,
                }}
              >
                <div style={{ width: 40, height: 54 }}>
                  {state.indicator && (
                    <TileFace tile={state.indicator} okeyDef={null} compact />
                  )}
                </div>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: '#D4A259' }}>
                  Gösterge
                  {state.okeyDef && (
                    <span style={{ marginLeft: 4, color: '#F4EFE6' }}>
                      (★{state.okeyDef.number})
                    </span>
                  )}
                </span>
              </div>

              {/* Discard Drop Target */}
              <button
                ref={discardZoneRef}
                type="button"
                disabled={!canDiscard || !selectedTileId}
                onClick={() => {
                  if (canDiscard && selectedTileId) {
                    playTileClack(0.85);
                    onAction({ type: 'discard', tileId: selectedTileId });
                    setSelectedTileId(null);
                  }
                }}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                  background: overDiscard
                    ? 'rgba(194, 65, 54, 0.36)'
                    : canDiscard
                      ? 'rgba(194, 65, 54, 0.16)'
                      : 'rgba(20, 23, 28, 0.28)',
                  border: overDiscard
                    ? '2px solid #F6B8B2'
                    : canDiscard
                      ? '2px dashed rgba(212, 162, 89, 0.7)'
                      : '1.5px dashed rgba(244, 239, 230, 0.2)',
                  borderRadius: 10,
                  padding: '8px 12px',
                  cursor: canDiscard && selectedTileId ? 'pointer' : 'default',
                  minWidth: 84,
                  minHeight: 82,
                  color: 'var(--nc-text)',
                }}
              >
                <span style={{ fontSize: 20 }}>↗</span>
                <span style={{ fontSize: 10.5, fontWeight: 700, color: canDiscard ? '#F4EFE6' : 'var(--nc-text-muted)' }}>
                  {canDiscard ? (selectedTileId ? 'Seçili Taşı At' : 'Taş Sürükle/Seç') : 'Atma Alanı'}
                </span>
              </button>
            </div>

            <div style={{ fontSize: 12, color: '#E2DCCF', textAlign: 'center', opacity: 0.92 }}>
              {state.lastAction}
            </div>
          </div>

          {/* Action Toolbar */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 8,
            }}
          >
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="nc-btn nc-btn-sm"
                style={{ minHeight: 38 }}
                onClick={() => {
                  playTileClack(1.1);
                  setSlots(sortIntoSeries(state.myHand, state.okeyDef));
                }}
              >
                Seri Diz (1-2-3)
              </button>
              <button
                type="button"
                className="nc-btn nc-btn-sm"
                style={{ minHeight: 38 }}
                onClick={() => {
                  playTileClack(1.15);
                  setSlots(sortIntoPairs(state.myHand, state.okeyDef));
                }}
              >
                Çift Diz (7-7)
              </button>
              {state.mode === 'practice' && (
                <button
                  type="button"
                  className="nc-btn nc-btn-ghost nc-btn-sm"
                  style={{ minHeight: 38 }}
                  onClick={() => onAction({ type: 'start_practice' })}
                >
                  Yeni Pratik Eli
                </button>
              )}
            </div>

            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <span className="nc-mono" style={{ fontSize: 11.5, color: 'var(--nc-text-muted)' }}>
                Elimdeki: {myHandCount} taş
              </span>
              <button
                type="button"
                className="nc-btn nc-btn-primary"
                disabled={!canFinish || (myHandCount === 15 && !selectedTileId)}
                style={{ minHeight: 40 }}
                onClick={() => {
                  onAction({
                    type: 'finish',
                    ...(myHandCount === 15 && selectedTileId ? { tileId: selectedTileId } : {}),
                  });
                }}
              >
                Çift / Seri Bitir
              </button>
            </div>
          </div>

          {/* Warm Walnut Wooden Istaka: STRICTLY 2 ROWS x 14 SLOTS = 28 SLOTS */}
          <div
            role="region"
            aria-label="Okey Istakası (2 satır × 14 yuva)"
            tabIndex={0}
            style={{
              width: '100%',
              overflowX: 'auto',
              paddingBottom: 4,
            }}
          >
            <div
              ref={rackRef}
              style={{
                minWidth: 580,
                padding: '10px 12px 14px',
                borderRadius: 12,
                background:
                  'repeating-linear-gradient(92deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 2px, transparent 2px, transparent 14px), linear-gradient(180deg, #6E4728 0%, #52331B 48%, #3F2614 52%, #5E3B20 100%)',
                border: '2px solid #8A5D38',
                boxShadow:
                  '0 10px 26px rgba(0, 0, 0, 0.55), inset 0 2px 0 rgba(235, 198, 146, 0.25), inset 0 -3px 8px rgba(0, 0, 0, 0.45)',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              {[0, 1].map((rowIdx) => (
                <div
                  key={rowIdx}
                  style={{
                    display: 'grid',
                    gridTemplateColumns: `repeat(${RACK_COLS}, minmax(36px, 1fr))`,
                    gap: 4,
                    padding: '4px 5px 7px',
                    borderRadius: 7,
                    background: 'rgba(26, 15, 7, 0.52)',
                    boxShadow: 'inset 0 3px 6px rgba(0, 0, 0, 0.55), 0 1px 0 rgba(212, 162, 89, 0.18)',
                  }}
                >
                  {Array.from({ length: RACK_COLS }, (_, cIdx) => {
                    const slotIdx = rowIdx * RACK_COLS + cIdx;
                    const tileId = slots[slotIdx];
                    const tile = tileId ? tileById.get(tileId) : null;
                    const isSelected = Boolean(tileId && tileId === selectedTileId);
                    const isHover = hoverSlot === slotIdx;
                    const isBeingDragged = dragVisual?.tileId === tileId;

                    return (
                      <div
                        key={slotIdx}
                        data-okey-slot={slotIdx}
                        onClick={() => {
                          if (!tile) handleSlotTap(slotIdx);
                        }}
                        style={{
                          aspectRatio: '3 / 4.2',
                          minHeight: 48,
                          borderRadius: 6,
                          position: 'relative',
                          background: isHover
                            ? 'rgba(212, 162, 89, 0.28)'
                            : 'rgba(18, 10, 5, 0.26)',
                          border: isHover
                            ? '1.5px solid #D4A259'
                            : '1px solid rgba(212, 162, 89, 0.08)',
                          cursor: tile ? 'grab' : selectedTileId ? 'pointer' : 'default',
                          transform: isSelected ? 'translateY(-6px)' : 'none',
                          transition: 'transform 120ms ease, background-color 100ms ease',
                        }}
                      >
                        {tile && !isBeingDragged && (
                          <div
                            onPointerDown={(e) => handlePointerDown(e, slotIdx, tile.id)}
                            onPointerMove={handlePointerMove}
                            onPointerUp={handlePointerEnd}
                            onPointerCancel={handlePointerEnd}
                            style={{
                              width: '100%',
                              height: '100%',
                              touchAction: 'none',
                              userSelect: 'none',
                              WebkitUserSelect: 'none',
                            }}
                          >
                            <TileFace tile={tile} okeyDef={state.okeyDef} selected={isSelected} />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div style={{ fontSize: 11, color: 'var(--nc-text-dim)', textAlign: 'center' }}>
            Taşları sürükleyip bırakarak veya dokunup yer değiştirerek 2×14 (28 yuva) ıstakada dizebilirsin.
          </div>
        </>
      )}

      {/* Floating Drag Preview */}
      {dragVisual && draggedTile && (
        <div
          style={{
            position: 'fixed',
            left: dragVisual.x - dragVisual.width / 2,
            top: dragVisual.y - dragVisual.height / 2,
            width: dragVisual.width,
            height: dragVisual.height,
            pointerEvents: 'none',
            zIndex: 9999,
            transform: 'scale(1.08)',
          }}
        >
          <TileFace tile={draggedTile} okeyDef={state.okeyDef} dragging />
        </div>
      )}
    </div>
  );
};
