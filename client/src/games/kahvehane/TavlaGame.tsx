import React, { useEffect, useMemo, useState } from 'react';

type TavlaColor = 'white' | 'black';

interface TavlaMove {
  from: number | 'bar';
  to: number | 'off';
  die: number;
  hitsBlot: boolean;
}

interface TavlaSeatView {
  seatIndex: number;
  occupied: boolean;
  playerId: string | null;
  name: string | null;
  color: TavlaColor;
  connected: boolean;
  disconnectedAtMs: number | null;
}

export interface TavlaClientState {
  tableId: string;
  label?: string;
  status: 'waiting' | 'playing' | 'finished';
  mode: 'pvp' | 'local';
  phase: 'waiting' | 'roll' | 'move' | 'finished';
  seatIndex: number | null;
  myColor: TavlaColor | null;
  turnColor: TavlaColor;
  isMyTurn: boolean;
  board: {
    points: number[];
    bar: { white: number; black: number };
    off: { white: number; black: number };
  };
  dice: [number, number] | null;
  remainingMoves: number[];
  legalMoves: TavlaMove[];
  rollCount: number;
  scores: { white: number; black: number };
  winnerColor: TavlaColor | null;
  winnerName: string | null;
  mars: boolean;
  lastAction: string;
  seats: TavlaSeatView[];
}

export interface TavlaGameProps {
  state: Record<string, unknown> | null;
  playerId: string | null;
  tableId: string;
  onAction: (payload: Record<string, unknown>) => void;
  onLeave: () => void;
}

function playDiceSound(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    [0, 0.06, 0.13].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(520 + i * 110, ctx.currentTime + offset);
      osc.frequency.exponentialRampToValueAtTime(180, ctx.currentTime + offset + 0.04);
      gain.gain.setValueAtTime(0.14, ctx.currentTime + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.05);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(ctx.currentTime + offset);
      osc.stop(ctx.currentTime + offset + 0.06);
    });
    setTimeout(() => {
      ctx.close().catch(() => {});
    }, 300);
  } catch {
    // Ignore
  }
}

const DIE_PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 25], [72, 25], [28, 50], [72, 50], [28, 75], [72, 75]],
};

const DieSvg: React.FC<{ value: number; used?: boolean; rolling?: boolean }> = ({
  value,
  used = false,
  rolling = false,
}) => (
  <svg
    width="42"
    height="42"
    viewBox="0 0 100 100"
    aria-label={`Zar ${value}`}
    style={{
      opacity: used ? 0.35 : 1,
      transform: rolling ? 'rotate(18deg) scale(1.08)' : 'rotate(0deg)',
      transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1), opacity 160ms ease',
      filter: 'drop-shadow(0 4px 8px rgba(0,0,0,0.45))',
    }}
  >
    <rect x="4" y="4" width="92" height="92" rx="18" fill="#F4EFE6" stroke="#8C6B3F" strokeWidth="5" />
    {(DIE_PIPS[value] ?? []).map(([cx, cy], idx) => (
      <circle key={idx} cx={cx} cy={cy} r="9" fill={value === 1 ? '#C24136' : '#1C2128'} />
    ))}
  </svg>
);

// Classic board layout geometry (viewBox 0 0 900 560)
const BOARD_W = 900;
const BOARD_H = 560;
const FRAME = 24;
const BAR_W = 46;
const HALF_W = (BOARD_W - FRAME * 2 - BAR_W) / 2; // 403
const POINT_W = HALF_W / 6; // ~67.16
const POINT_H = 212;

function getPointX(visualCol: number): number {
  if (visualCol < 6) return FRAME + visualCol * POINT_W;
  return FRAME + HALF_W + BAR_W + (visualCol - 6) * POINT_W;
}

// Classic Turkish perspective:
// Top row (left -> right): 12, 13, 14, 15, 16, 17 | 18, 19, 20, 21, 22, 23 (Black home)
// Bottom row (left -> right): 11, 10, 9, 8, 7, 6 | 5, 4, 3, 2, 1, 0 (White home)
const TOP_POINTS = [12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
const BOTTOM_POINTS = [11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0];

export const TavlaGame: React.FC<TavlaGameProps> = ({
  state: rawState,
  playerId,
  onAction,
  onLeave,
}) => {
  const state = rawState as unknown as TavlaClientState | null;
  const [selectedFrom, setSelectedFrom] = useState<number | 'bar' | null>(null);
  const [rolling, setRolling] = useState(false);

  useEffect(() => {
    if (!state?.rollCount) return;
    setRolling(true);
    playDiceSound();
    const timer = window.setTimeout(() => setRolling(false), 320);
    return () => window.clearTimeout(timer);
  }, [state?.rollCount]);

  // Reset selection if turn/phase changes
  useEffect(() => {
    setSelectedFrom(null);
  }, [state?.turnColor, state?.phase, state?.remainingMoves?.length]);

  const legalFromSet = useMemo(() => {
    const s = new Set<number | 'bar'>();
    for (const m of state?.legalMoves ?? []) s.add(m.from);
    return s;
  }, [state?.legalMoves]);

  const legalTargets = useMemo(() => {
    if (selectedFrom === null) return new Set<number | 'off'>();
    const s = new Set<number | 'off'>();
    for (const m of state?.legalMoves ?? []) {
      if (m.from === selectedFrom) s.add(m.to);
    }
    return s;
  }, [state?.legalMoves, selectedFrom]);

  if (!state) {
    return (
      <div style={{ padding: 32, textAlign: 'center', color: 'var(--nc-text-muted)' }}>
        Tavla masası hazırlanıyor...
      </div>
    );
  }

  const occupiedCount = state.seats.filter((s) => s.occupied).length;
  const activeColor = state.turnColor;
  const canRoll = state.status === 'playing' && state.isMyTurn && state.phase === 'roll';
  const mustUseBar = state.board.bar[activeColor] > 0;

  const handlePointClick = (pointIdx: number) => {
    if (!state.isMyTurn || state.phase !== 'move') return;

    // If a legal target is clicked for the selected source, perform move!
    if (selectedFrom !== null && legalTargets.has(pointIdx)) {
      onAction({ type: 'move', from: selectedFrom, to: pointIdx });
      setSelectedFrom(null);
      return;
    }

    // Otherwise select source if legal
    if (legalFromSet.has(pointIdx)) {
      setSelectedFrom(selectedFrom === pointIdx ? null : pointIdx);
    } else {
      setSelectedFrom(null);
    }
  };

  const handleBarClick = () => {
    if (!state.isMyTurn || state.phase !== 'move') return;
    if (legalFromSet.has('bar')) {
      setSelectedFrom(selectedFrom === 'bar' ? null : 'bar');
    }
  };

  const handleBearOffClick = () => {
    if (!state.isMyTurn || state.phase !== 'move') return;
    if (selectedFrom !== null && legalTargets.has('off')) {
      onAction({ type: 'move', from: selectedFrom, to: 'off' });
      setSelectedFrom(null);
    }
  };

  // Remaining dice visual mapping
  const diceRender = (() => {
    if (!state.dice) return [];
    const pool = [...state.remainingMoves];
    if (state.dice[0] === state.dice[1]) {
      return [0, 1, 2, 3].map((i) => ({ value: state.dice![0], used: i >= pool.length }));
    }
    return state.dice.map((val) => {
      const idx = pool.indexOf(val);
      if (idx !== -1) {
        pool.splice(idx, 1);
        return { value: val, used: false };
      }
      return { value: val, used: true };
    });
  })();

  const renderCheckersOnPoint = (pointIdx: number, xCenter: number, isTop: boolean) => {
    const val = state.board.points[pointIdx];
    const count = Math.abs(val);
    if (count === 0) return null;
    const isWhite = val > 0;
    const maxVisible = 5;
    const visible = Math.min(count, maxVisible);
    const radius = 21;
    const step = count > 5 ? 32 : 39;
    const isSelected = selectedFrom === pointIdx;

    return Array.from({ length: visible }, (_, i) => {
      const cy = isTop ? FRAME + 28 + i * step : BOARD_H - FRAME - 28 - i * step;
      const isTopMost = i === visible - 1;
      return (
        <g key={`${pointIdx}_${i}`}>
          <circle
            cx={xCenter}
            cy={cy}
            r={radius}
            fill={isWhite ? 'url(#tavlaWhiteGrad)' : 'url(#tavlaBlackGrad)'}
            stroke={
              isSelected && isTopMost
                ? '#D4A259'
                : isWhite
                  ? '#8E7858'
                  : '#3C2A1E'
            }
            strokeWidth={isSelected && isTopMost ? 4 : 2}
          />
          <circle
            cx={xCenter}
            cy={cy}
            r={radius - 6}
            fill="none"
            stroke={isWhite ? 'rgba(130, 108, 78, 0.35)' : 'rgba(212, 162, 89, 0.25)'}
            strokeWidth="1.5"
          />
          {count > maxVisible && isTopMost && (
            <text
              x={xCenter}
              y={cy + 5}
              textAnchor="middle"
              fontSize="14"
              fontWeight="800"
              fontFamily="JetBrains Mono, monospace"
              fill={isWhite ? '#1C2128' : '#F4EFE6'}
            >
              {count}
            </text>
          )}
        </g>
      );
    });
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%' }}>
      {/* Top Scoreboard Bar */}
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
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {state.seats.map((s) => {
            const isMe = s.playerId === playerId;
            const isTurn = state.status === 'playing' && state.turnColor === s.color;
            return (
              <div
                key={s.seatIndex}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 7,
                  padding: '4px 11px',
                  borderRadius: 999,
                  fontSize: 12,
                  background: isTurn ? 'rgba(212, 162, 89, 0.22)' : 'rgba(244, 239, 230, 0.06)',
                  border: isTurn ? '1px solid #D4A259' : '1px solid rgba(244, 239, 230, 0.14)',
                }}
              >
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    background: s.color === 'white' ? '#F4EFE6' : '#26201C',
                    border: '1.5px solid #D4A259',
                  }}
                />
                <span style={{ fontWeight: isMe ? 700 : 600 }}>
                  {s.occupied
                    ? `${s.name}${isMe ? ' (Sen)' : ''}`
                    : state.mode === 'local'
                      ? s.color === 'white'
                        ? 'Beyaz Oyuncu'
                        : 'Siyah Oyuncu'
                      : `${s.color === 'white' ? 'Beyaz' : 'Siyah'} Boş`}
                </span>
                {s.occupied && !s.connected && (
                  <span style={{ fontSize: 10, color: '#F6B8B2', fontWeight: 700 }}>90sn</span>
                )}
                <span className="nc-mono" style={{ fontSize: 11.5, color: '#E5BE7E' }}>
                  {state.scores[s.color]}p
                </span>
              </div>
            );
          })}
        </div>

        <span style={{ fontSize: 12, color: state.isMyTurn ? '#E5BE7E' : 'var(--nc-text-muted)', fontWeight: 600 }}>
          {state.status === 'waiting'
            ? `${occupiedCount}/2 Oyuncu`
            : state.phase === 'finished'
              ? state.mars
                ? 'MARS!'
                : 'Oyun Bitti'
              : `${state.turnColor === 'white' ? 'Beyaz' : 'Siyah'} Sırası${mustUseBar ? ' (Kırık Gir!)' : ''}`}
        </span>
      </div>

      {/* Waiting Lobby */}
      {state.status === 'waiting' && (
        <div
          style={{
            padding: 24,
            borderRadius: 14,
            background: 'radial-gradient(circle at 50% 40%, #4E311D 0%, #24170F 100%)',
            border: '2px solid rgba(212, 162, 89, 0.42)',
            textAlign: 'center',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div className="nc-eyebrow">NilfCon Kahvehanesi · Klasik Tavla</div>
          <h3 className="nc-display" style={{ margin: 0, fontSize: 'clamp(22px, 4vw, 30px)', textWrap: 'balance' }}>
            {occupiedCount < 2 ? 'Arkadaşını Bekle' : 'Tavla Hazır — Zarları Atalım!'}
          </h3>
          <p style={{ margin: 0, maxWidth: 460, fontSize: 13.5, color: '#DED5C6', lineHeight: 1.5 }}>
            15&apos;er pul, gerçek sunucu zarları ve tam Türk Tavlası kural doğrulaması (kırma, bar önceliği, toplama & Mars). Yapay zeka bot yoktur!
          </p>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              disabled={occupiedCount < 2}
              style={{ minHeight: 44, padding: '0 20px' }}
              onClick={() => onAction({ type: 'start', mode: 'pvp' })}
            >
              Online Maçı Başlat ({occupiedCount}/2)
            </button>
            <button
              type="button"
              className="nc-btn nc-btn-pine"
              style={{ minHeight: 44 }}
              onClick={() => onAction({ type: 'start_local' })}
            >
              Aynı Cihazda 2 Kişilik
            </button>
            <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
              Masadan Kalk
            </button>
          </div>
        </div>
      )}

      {/* Board + Side Bear-off Trays */}
      {state.status !== 'waiting' && (
        <>
          <div
            style={{
              display: 'flex',
              alignItems: 'stretch',
              gap: 10,
              width: '100%',
              justifyContent: 'center',
              position: 'relative',
            }}
          >
            {/* Main Marquetry SVG Board */}
            <div style={{ flex: '1 1 auto', maxWidth: 820, minWidth: 0 }}>
              <svg
                viewBox={`0 0 ${BOARD_W} ${BOARD_H}`}
                style={{
                  width: '100%',
                  height: 'auto',
                  display: 'block',
                  borderRadius: 12,
                  boxShadow: '0 14px 36px rgba(0, 0, 0, 0.58)',
                  touchAction: 'manipulation',
                }}
              >
                <defs>
                  <linearGradient id="tavlaFrameGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#6D4628" />
                    <stop offset="50%" stopColor="#4A2C17" />
                    <stop offset="100%" stopColor="#3B2212" />
                  </linearGradient>
                  <linearGradient id="tavlaFeltGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#2A4D41" />
                    <stop offset="50%" stopColor="#1E3830" />
                    <stop offset="100%" stopColor="#2A4D41" />
                  </linearGradient>
                  <radialGradient id="tavlaWhiteGrad" cx="35%" cy="30%" r="70%">
                    <stop offset="0%" stopColor="#FFFDF7" />
                    <stop offset="65%" stopColor="#E9DEC8" />
                    <stop offset="100%" stopColor="#C1AF92" />
                  </radialGradient>
                  <radialGradient id="tavlaBlackGrad" cx="35%" cy="30%" r="70%">
                    <stop offset="0%" stopColor="#4C4138" />
                    <stop offset="60%" stopColor="#241E1A" />
                    <stop offset="100%" stopColor="#110E0C" />
                  </radialGradient>
                </defs>

                {/* Outer Walnut Frame */}
                <rect x="0" y="0" width={BOARD_W} height={BOARD_H} rx="14" fill="url(#tavlaFrameGrad)" stroke="#D4A259" strokeWidth="3" />

                {/* Left & Right Playing Fields */}
                <rect x={FRAME} y={FRAME} width={HALF_W} height={BOARD_H - FRAME * 2} rx="4" fill="url(#tavlaFeltGrad)" stroke="#24160D" strokeWidth="2" />
                <rect x={FRAME + HALF_W + BAR_W} y={FRAME} width={HALF_W} height={BOARD_H - FRAME * 2} rx="4" fill="url(#tavlaFeltGrad)" stroke="#24160D" strokeWidth="2" />

                {/* Center Bar (Kırık Alanı) */}
                <rect
                  x={FRAME + HALF_W}
                  y={FRAME}
                  width={BAR_W}
                  height={BOARD_H - FRAME * 2}
                  fill={legalFromSet.has('bar') ? '#6E5023' : '#331E11'}
                  stroke={selectedFrom === 'bar' ? '#E5BE7E' : '#8A6338'}
                  strokeWidth={selectedFrom === 'bar' ? 3 : 1.5}
                  style={{ cursor: legalFromSet.has('bar') ? 'pointer' : 'default' }}
                  onClick={handleBarClick}
                />
                {/* Brass Hinges */}
                <rect x={FRAME + HALF_W + 6} y={70} width={BAR_W - 12} height={14} rx="3" fill="#D4A259" />
                <rect x={FRAME + HALF_W + 6} y={BOARD_H - 84} width={BAR_W - 12} height={14} rx="3" fill="#D4A259" />

                {/* Top 12 Triangles */}
                {TOP_POINTS.map((pointIdx, visualCol) => {
                  const x = getPointX(visualCol);
                  const isDark = visualCol % 2 === 0;
                  const isTarget = legalTargets.has(pointIdx);
                  const isSource = legalFromSet.has(pointIdx);
                  return (
                    <g
                      key={pointIdx}
                      style={{ cursor: isTarget || isSource ? 'pointer' : 'default' }}
                      onClick={() => handlePointClick(pointIdx)}
                    >
                      <polygon
                        points={`${x + 2},${FRAME} ${x + POINT_W - 2},${FRAME} ${x + POINT_W / 2},${FRAME + POINT_H}`}
                        fill={isTarget ? '#D4A259' : isDark ? '#7B2F27' : '#DFCAA6'}
                        stroke={isTarget ? '#FFF3C4' : isSource ? '#D4A259' : '#261910'}
                        strokeWidth={isTarget ? 3 : isSource ? 2 : 1.2}
                        opacity={isTarget ? 0.92 : 1}
                      />
                      <text
                        x={x + POINT_W / 2}
                        y={FRAME - 7}
                        textAnchor="middle"
                        fontSize="11"
                        fontFamily="JetBrains Mono, monospace"
                        fill="#D4A259"
                      >
                        {pointIdx + 1}
                      </text>
                      {renderCheckersOnPoint(pointIdx, x + POINT_W / 2, true)}
                    </g>
                  );
                })}

                {/* Bottom 12 Triangles */}
                {BOTTOM_POINTS.map((pointIdx, visualCol) => {
                  const x = getPointX(visualCol);
                  const isDark = visualCol % 2 === 1;
                  const isTarget = legalTargets.has(pointIdx);
                  const isSource = legalFromSet.has(pointIdx);
                  return (
                    <g
                      key={pointIdx}
                      style={{ cursor: isTarget || isSource ? 'pointer' : 'default' }}
                      onClick={() => handlePointClick(pointIdx)}
                    >
                      <polygon
                        points={`${x + 2},${BOARD_H - FRAME} ${x + POINT_W - 2},${BOARD_H - FRAME} ${x + POINT_W / 2},${BOARD_H - FRAME - POINT_H}`}
                        fill={isTarget ? '#D4A259' : isDark ? '#7B2F27' : '#DFCAA6'}
                        stroke={isTarget ? '#FFF3C4' : isSource ? '#D4A259' : '#261910'}
                        strokeWidth={isTarget ? 3 : isSource ? 2 : 1.2}
                        opacity={isTarget ? 0.92 : 1}
                      />
                      <text
                        x={x + POINT_W / 2}
                        y={BOARD_H - 8}
                        textAnchor="middle"
                        fontSize="11"
                        fontFamily="JetBrains Mono, monospace"
                        fill="#D4A259"
                      >
                        {pointIdx + 1}
                      </text>
                      {renderCheckersOnPoint(pointIdx, x + POINT_W / 2, false)}
                    </g>
                  );
                })}

                {/* Hit Checkers on Center Bar */}
                {state.board.bar.white > 0 && (
                  <g onClick={handleBarClick} style={{ cursor: legalFromSet.has('bar') ? 'pointer' : 'default' }}>
                    <circle
                      cx={FRAME + HALF_W + BAR_W / 2}
                      cy={BOARD_H / 2 - 42}
                      r={19}
                      fill="url(#tavlaWhiteGrad)"
                      stroke={selectedFrom === 'bar' ? '#D4A259' : '#8E7858'}
                      strokeWidth={selectedFrom === 'bar' ? 4 : 2}
                    />
                    <text x={FRAME + HALF_W + BAR_W / 2} y={BOARD_H / 2 - 37} textAnchor="middle" fontSize="13" fontWeight="800" fill="#1C2128">
                      {state.board.bar.white}
                    </text>
                  </g>
                )}
                {state.board.bar.black > 0 && (
                  <g onClick={handleBarClick} style={{ cursor: legalFromSet.has('bar') ? 'pointer' : 'default' }}>
                    <circle
                      cx={FRAME + HALF_W + BAR_W / 2}
                      cy={BOARD_H / 2 + 42}
                      r={19}
                      fill="url(#tavlaBlackGrad)"
                      stroke={selectedFrom === 'bar' ? '#D4A259' : '#8A6338'}
                      strokeWidth={selectedFrom === 'bar' ? 4 : 2}
                    />
                    <text x={FRAME + HALF_W + BAR_W / 2} y={BOARD_H / 2 + 47} textAnchor="middle" fontSize="13" fontWeight="800" fill="#F4EFE6">
                      {state.board.bar.black}
                    </text>
                  </g>
                )}
              </svg>
            </div>

            {/* Bear-Off Tray (Toplama Alanı) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, width: 68, flexShrink: 0 }}>
              <button
                type="button"
                disabled={!(activeColor === 'black' && legalTargets.has('off'))}
                onClick={handleBearOffClick}
                style={{
                  flex: 1,
                  borderRadius: 10,
                  background:
                    activeColor === 'black' && legalTargets.has('off')
                      ? 'rgba(212, 162, 89, 0.35)'
                      : 'rgba(20, 23, 28, 0.7)',
                  border:
                    activeColor === 'black' && legalTargets.has('off')
                      ? '2px solid #E5BE7E'
                      : '1px solid rgba(212, 162, 89, 0.25)',
                  color: '#F4EFE6',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: 6,
                  cursor: activeColor === 'black' && legalTargets.has('off') ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontSize: 10, color: '#D4A259', fontWeight: 700 }}>Siyah</span>
                <span className="nc-mono" style={{ fontSize: 18, fontWeight: 800 }}>
                  {state.board.off.black}/15
                </span>
                <span style={{ fontSize: 9.5, color: 'var(--nc-text-muted)' }}>Topla</span>
              </button>

              <button
                type="button"
                disabled={!(activeColor === 'white' && legalTargets.has('off'))}
                onClick={handleBearOffClick}
                style={{
                  flex: 1,
                  borderRadius: 10,
                  background:
                    activeColor === 'white' && legalTargets.has('off')
                      ? 'rgba(212, 162, 89, 0.35)'
                      : 'rgba(20, 23, 28, 0.7)',
                  border:
                    activeColor === 'white' && legalTargets.has('off')
                      ? '2px solid #E5BE7E'
                      : '1px solid rgba(212, 162, 89, 0.25)',
                  color: '#F4EFE6',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 4,
                  padding: 6,
                  cursor: activeColor === 'white' && legalTargets.has('off') ? 'pointer' : 'default',
                }}
              >
                <span style={{ fontSize: 10, color: '#D4A259', fontWeight: 700 }}>Beyaz</span>
                <span className="nc-mono" style={{ fontSize: 18, fontWeight: 800 }}>
                  {state.board.off.white}/15
                </span>
                <span style={{ fontSize: 9.5, color: 'var(--nc-text-muted)' }}>Topla</span>
              </button>
            </div>

            {/* Mars / Winner Overlay Banner */}
            {state.status === 'finished' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 12,
                  borderRadius: 12,
                  background: 'rgba(20, 23, 28, 0.9)',
                  border: '2px solid #D4A259',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 10,
                  padding: 20,
                  textAlign: 'center',
                }}
              >
                <div className="nc-eyebrow" style={{ color: state.mars ? '#F2C14E' : '#D4A259' }}>
                  {state.mars ? '★ MARS İLE GALİBİYET (+2 PUAN) ★' : 'MAÇ SONUCU (+1 PUAN)'}
                </div>
                <div className="nc-display" style={{ fontSize: 'clamp(26px, 5vw, 38px)', fontWeight: 700 }}>
                  {state.winnerName} Kazandı!
                </div>
                <div style={{ fontSize: 13.5, color: '#D6D0C4' }}>{state.lastAction}</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    className="nc-btn nc-btn-primary"
                    style={{ minHeight: 44, padding: '0 22px' }}
                    onClick={() =>
                      onAction({ type: state.mode === 'local' ? 'start_local' : 'rematch' })
                    }
                  >
                    Rövanş Oyna
                  </button>
                  <button type="button" className="nc-btn nc-btn-ghost" style={{ minHeight: 44 }} onClick={onLeave}>
                    Masadan Kalk
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Dice & Controls Row */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              padding: '10px 14px',
              borderRadius: 12,
              background: 'rgba(20, 23, 28, 0.78)',
              border: '1px solid rgba(212, 162, 89, 0.28)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="nc-btn nc-btn-primary"
                disabled={!canRoll}
                style={{ minHeight: 46, padding: '0 22px', fontSize: 14 }}
                onClick={() => onAction({ type: 'roll' })}
              >
                Zar At
              </button>

              {diceRender.length > 0 && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {diceRender.map((d, i) => (
                    <DieSvg key={i} value={d.value} used={d.used} rolling={rolling} />
                  ))}
                </div>
              )}
            </div>

            <div style={{ fontSize: 12.5, color: '#E2DCCF', flex: '1 1 200px', textAlign: 'right' }}>
              {state.lastAction}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
