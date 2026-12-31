import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Flag,
  Flame,
  Gauge,
  RotateCcw,
  Trophy,
  Users,
  X,
  Zap,
} from 'lucide-react';
import type { GoKartHudSnapshot, GoKartTouchInput } from './GoKartController';

export type GoKartHudPhase = 'waiting' | 'countdown' | 'racing' | 'finished';
export type GoKartHudMode = 'pvp' | 'time_trial';

export interface GoKartLeaderboardEntry {
  playerId: string;
  playerName: string;
  lapTimeMs: number;
  totalTimeMs: number | null;
  mode: GoKartHudMode;
  achievedAtMs: number;
}

export interface GoKartPlayerSummary {
  playerId: string;
  playerName: string;
  seatIndex: number;
  liveryColor: string;
  connected: boolean;
  ready: boolean;
  lap: number;
  nextCheckpoint: number;
  checkpointsPassedInLap: number;
  lapTimesMs: number[];
  bestLapMs: number | null;
  lapStartMs: number;
  finished: boolean;
  finishMs: number | null;
  totalTimeMs: number | null;
  finishPosition: number | null;
}

export interface GoKartServerStateView {
  tableId: string;
  label: string;
  maxPlayers: number;
  phase: GoKartHudPhase;
  mode: GoKartHudMode;
  totalLaps: number;
  checkpointCount: number;
  serverNowMs: number;
  countdownStartMs: number | null;
  lightsScheduleMs: number[];
  lightsLit: number;
  raceStartMs: number | null;
  winnerId: string | null;
  winnerName: string | null;
  myPlayerId: string;
  mySeatIndex: number;
  personalBestMs: number | null;
  waitingMessage: string | null;
  players: GoKartPlayerSummary[];
  leaderboard: GoKartLeaderboardEntry[];
}

export interface GoKartHUDProps {
  serverState: GoKartServerStateView;
  hudSnapshot?: GoKartHudSnapshot | null;
  serverOffsetMs?: number;
  isMobile?: boolean;
  onAction: (payload: Record<string, unknown>) => void;
  onLeave: () => void;
  onTouchInputChange?: (patch: Partial<GoKartTouchInput>) => void;
  onRespawn?: () => void;
}

function formatRaceTime(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms < 0) {
    return '--:--.---';
  }
  const totalSec = Math.floor(ms / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const millis = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

const GOKART_HUD_CSS = `
  .nc-gk-root {
    position: fixed;
    inset: 0;
    z-index: 44;
    pointer-events: none;
    font-family: var(--nc-font-ui, 'Plus Jakarta Sans', system-ui, sans-serif);
    color: #f4efe6;
    user-select: none;
    -webkit-user-select: none;
  }
  .nc-gk-interactive { pointer-events: auto; }
  .nc-gk-card {
    background: rgba(18, 21, 26, 0.94);
    border: 1px solid rgba(212, 162, 89, 0.42);
    border-radius: 14px;
    box-shadow: 0 18px 46px rgba(0, 0, 0, 0.56), inset 0 1px 0 rgba(212, 162, 89, 0.16);
  }
  .nc-gk-pill {
    background: rgba(18, 21, 26, 0.9);
    border: 1px solid rgba(244, 239, 230, 0.18);
    border-radius: 10px;
    box-shadow: 0 6px 18px rgba(0, 0, 0, 0.38);
  }
  .nc-gk-display {
    font-family: var(--nc-font-display, 'Fraunces', Georgia, serif);
    letter-spacing: -0.015em;
  }
  .nc-gk-mono {
    font-family: var(--nc-font-mono, 'JetBrains Mono', ui-monospace, monospace);
    font-variant-numeric: tabular-nums;
  }
  .nc-gk-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 7px;
    min-height: 40px;
    padding: 0 15px;
    border-radius: 8px;
    border: 1px solid rgba(244, 239, 230, 0.22);
    background: #242b34;
    color: #f4efe6;
    font-size: 13px;
    font-weight: 700;
    cursor: pointer;
    transition: transform 90ms ease, background 140ms ease, border-color 140ms ease;
    white-space: nowrap;
  }
  .nc-gk-btn:hover:not(:disabled) {
    background: #2d3540;
    border-color: rgba(212, 162, 89, 0.55);
  }
  .nc-gk-btn:active:not(:disabled) { transform: translateY(1px); }
  .nc-gk-btn:disabled { opacity: 0.45; cursor: not-allowed; }
  .nc-gk-btn-brass {
    background: #d4a259;
    border-color: #e5be7e;
    color: #14171c;
  }
  .nc-gk-btn-brass:hover:not(:disabled) { background: #e5be7e; }
  .nc-gk-btn-pine {
    background: #2d5447;
    border-color: rgba(244, 239, 230, 0.28);
    color: #f4efe6;
  }
  .nc-gk-btn-pine:hover:not(:disabled) { background: #386858; }
  .nc-gk-btn-crimson {
    background: #c24136;
    border-color: rgba(244, 239, 230, 0.25);
    color: #f4efe6;
  }
  .nc-gk-btn-crimson:hover:not(:disabled) { background: #d45146; }
  .nc-gk-gantry {
    position: fixed;
    top: calc(74px + env(safe-area-inset-top, 0px));
    left: 50%;
    transform: translateX(-50%);
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: 14px 22px;
    background: #14171c;
    border: 2px solid #d4a259;
    border-radius: 14px;
    box-shadow: 0 20px 50px rgba(0, 0, 0, 0.7);
  }
  .nc-gk-lights-row { display: flex; gap: 14px; align-items: center; }
  .nc-gk-light-pod {
    width: 44px;
    height: 60px;
    background: #1c2128;
    border: 1px solid rgba(244, 239, 230, 0.16);
    border-radius: 8px;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 6px;
  }
  .nc-gk-lens {
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: #2f1414;
    border: 2px solid #3c2121;
    transition: background 90ms ease, box-shadow 90ms ease;
  }
  .nc-gk-lens.is-lit {
    background: #e03c31;
    border-color: #ff9c94;
    box-shadow: 0 0 18px rgba(224, 60, 49, 0.85), inset 0 0 8px #ffbdb8;
  }
  .nc-gk-go-banner {
    position: fixed;
    top: 26%;
    left: 50%;
    transform: translateX(-50%);
    padding: 10px 34px;
    border-radius: 12px;
    background: rgba(20, 23, 28, 0.94);
    border: 2px solid #d4a259;
    box-shadow: 0 18px 50px rgba(0, 0, 0, 0.65);
    font-family: var(--nc-font-display, 'Fraunces', Georgia, serif);
    font-size: clamp(32px, 6vw, 56px);
    font-weight: 800;
    color: #e5be7e;
    letter-spacing: 0.06em;
  }
  .nc-gk-touch-left {
    position: fixed;
    left: calc(14px + env(safe-area-inset-left, 0px));
    bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    display: flex;
    gap: 10px;
    align-items: flex-end;
  }
  .nc-gk-touch-right {
    position: fixed;
    right: calc(14px + env(safe-area-inset-right, 0px));
    bottom: calc(16px + env(safe-area-inset-bottom, 0px));
    display: grid;
    grid-template-columns: repeat(2, 68px);
    gap: 9px;
    align-items: end;
  }
  .nc-gk-pad {
    touch-action: none;
    -webkit-touch-callout: none;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    border-radius: 14px;
    border: 1.5px solid rgba(244, 239, 230, 0.28);
    background: rgba(20, 23, 28, 0.86);
    color: #f4efe6;
    font-weight: 800;
    font-size: 11px;
    letter-spacing: 0.06em;
    box-shadow: 0 6px 16px rgba(0, 0, 0, 0.42);
    cursor: pointer;
  }
  .nc-gk-pad.is-active {
    transform: scale(0.96);
    background: rgba(212, 162, 89, 0.34);
    border-color: #e5be7e;
  }
  .nc-gk-steer-pad { width: 72px; height: 72px; }
  .nc-gk-gas-pad {
    width: 68px;
    height: 88px;
    border-color: rgba(45, 84, 71, 0.9);
    background: rgba(45, 84, 71, 0.86);
  }
  .nc-gk-gas-pad.is-active { background: #386858; border-color: #f4efe6; }
  .nc-gk-brake-pad {
    width: 68px;
    height: 62px;
    border-color: rgba(194, 65, 54, 0.85);
    background: rgba(194, 65, 54, 0.82);
  }
  .nc-gk-brake-pad.is-active { background: #d45146; border-color: #f4efe6; }
  .nc-gk-drift-pad { width: 68px; height: 58px; }
  .nc-gk-nitro-pad {
    width: 68px;
    height: 58px;
    border-color: rgba(212, 162, 89, 0.45);
  }
  .nc-gk-nitro-pad.is-ready {
    background: rgba(212, 162, 89, 0.32);
    border-color: #e5be7e;
    color: #f4efe6;
  }
  .nc-gk-nitro-pad.is-active { background: #d4a259; color: #14171c; }
  @media (max-width: 720px) {
    .nc-gk-gantry { padding: 10px 14px; top: calc(64px + env(safe-area-inset-top, 0px)); }
    .nc-gk-light-pod { width: 34px; height: 48px; }
    .nc-gk-lens { width: 18px; height: 18px; }
    .nc-gk-lobby-grid { grid-template-columns: 1fr !important; }
    .nc-gk-speed-desktop {
      bottom: auto !important;
      right: calc(12px + env(safe-area-inset-right, 0px)) !important;
      top: calc(60px + env(safe-area-inset-top, 0px)) !important;
      transform: scale(0.84);
      transform-origin: top right;
    }
    .nc-gk-key-legend { display: none !important; }
  }
`;

function ensureGoKartHudStyles(): void {
  if (typeof document === 'undefined') return;
  if (document.getElementById('nc-gk-hud-styles')) return;
  const style = document.createElement('style');
  style.id = 'nc-gk-hud-styles';
  style.textContent = GOKART_HUD_CSS;
  document.head.appendChild(style);
}

export const GoKartHUD: React.FC<GoKartHUDProps> = ({
  serverState,
  hudSnapshot,
  serverOffsetMs = 0,
  isMobile,
  onAction,
  onLeave,
  onTouchInputChange,
  onRespawn,
}) => {
  const [nowMs, setNowMs] = useState(() => Date.now() + serverOffsetMs);
  const [showBoardModal, setShowBoardModal] = useState(false);
  const [showTouchPad, setShowTouchPad] = useState<boolean>(() => {
    if (typeof isMobile === 'boolean') return isMobile;
    if (typeof window === 'undefined') return false;
    return (
      (window.matchMedia?.('(pointer: coarse)').matches ?? false) ||
      window.innerWidth <= 920
    );
  });

  // Track active pressed touch buttons for visual feedback
  const [pressedTouch, setPressedTouch] = useState<Record<keyof GoKartTouchInput, boolean>>({
    gas: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  });

  const activePointersRef = useRef<Map<number, keyof GoKartTouchInput>>(new Map());
  const elapsedRef = useRef<HTMLDivElement | null>(null);
  const lapTimeRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    ensureGoKartHudStyles();
  }, []);

  useEffect(() => {
    if (typeof isMobile === 'boolean') {
      setShowTouchPad(isMobile);
    }
  }, [isMobile]);

  // Countdown lights need React state updates (~16Hz), then during active racing update stopwatch DOM refs directly with ZERO React re-renders!
  useEffect(() => {
    if (serverState.phase === 'countdown') {
      const id = window.setInterval(() => {
        setNowMs(Date.now() + serverOffsetMs);
      }, 65);
      return () => window.clearInterval(id);
    }
    if (serverState.phase === 'racing') {
      // Clear "BAŞLA!" banner once 1.4s elapses after lights-out
      const raceStart = serverState.raceStartMs;
      let bannerTimer: number | null = null;
      if (raceStart !== null) {
        const remaining = raceStart + 1450 - (Date.now() + serverOffsetMs);
        if (remaining > 0) {
          bannerTimer = window.setTimeout(() => setNowMs(Date.now() + serverOffsetMs), remaining);
        }
      }
      const id = window.setInterval(() => {
        const t = Date.now() + serverOffsetMs;
        const myP = serverState.players.find((p) => p.playerId === serverState.myPlayerId);
        if (elapsedRef.current && raceStart !== null && t >= raceStart) {
          const elMs = myP?.finished && myP.totalTimeMs !== null ? myP.totalTimeMs : t - raceStart;
          elapsedRef.current.textContent = formatRaceTime(elMs);
        }
        const lapStart = myP?.lapStartMs && myP.lapStartMs > 0 ? myP.lapStartMs : raceStart;
        if (lapTimeRef.current && lapStart !== null && t >= lapStart) {
          lapTimeRef.current.textContent = `Bu Tur: ${formatRaceTime(t - lapStart)}`;
        }
      }, 75);
      return () => {
        window.clearInterval(id);
        if (bannerTimer !== null) window.clearTimeout(bannerTimer);
      };
    }
  }, [serverState.phase, serverState.raceStartMs, serverState.players, serverState.myPlayerId, serverOffsetMs]);

  const setTouchKey = (key: keyof GoKartTouchInput, value: boolean) => {
    setPressedTouch((prev) => (prev[key] === value ? prev : { ...prev, [key]: value }));
    onTouchInputChange?.({ [key]: value });
  };

  const handlePadDown = (
    key: keyof GoKartTouchInput,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture unsupported
    }
    activePointersRef.current.set(e.pointerId, key);
    setTouchKey(key, true);
  };

  const handlePadUp = (
    key: keyof GoKartTouchInput,
    e: React.PointerEvent<HTMLButtonElement>
  ) => {
    e.preventDefault();
    activePointersRef.current.delete(e.pointerId);
    const stillHeld = Array.from(activePointersRef.current.values()).includes(key);
    if (!stillHeld) {
      setTouchKey(key, false);
    }
  };

  const me =
    serverState.players.find((p) => p.playerId === serverState.myPlayerId) ?? null;
  const connectedPlayers = serverState.players.filter((p) => p.connected);
  const canStartPvp = connectedPlayers.length >= 2;
  const isSoloLobby = connectedPlayers.length <= 1;

  // Derive F1 5-light gantry count synced to server timestamps
  let gantryLit = serverState.lightsLit;
  if (
    serverState.phase === 'countdown' &&
    serverState.lightsScheduleMs.length === 5
  ) {
    gantryLit = 0;
    for (const ts of serverState.lightsScheduleMs) {
      if (nowMs >= ts) gantryLit += 1;
    }
  }
  const justLaunched =
    serverState.phase === 'racing' &&
    serverState.raceStartMs !== null &&
    nowMs - serverState.raceStartMs < 1350 &&
    nowMs >= serverState.raceStartMs;

  const elapsedRaceMs =
    serverState.raceStartMs !== null && nowMs >= serverState.raceStartMs
      ? me?.finished && me.totalTimeMs !== null
        ? me.totalTimeMs
        : nowMs - serverState.raceStartMs
      : 0;

  const currentLapStart =
    me?.lapStartMs && me.lapStartMs > 0 ? me.lapStartMs : serverState.raceStartMs;
  const currentLapMs =
    currentLapStart !== null && nowMs >= currentLapStart
      ? nowMs - currentLapStart
      : 0;

  const speedKmh = hudSnapshot?.speedKmh ?? 0;
  const nitro = Math.max(0, Math.min(100, hudSnapshot?.nitro ?? 0));
  const isDrifting = hudSnapshot?.isDrifting ?? false;
  const isBoosting = hudSnapshot?.isBoosting ?? false;
  const wrongWay = hudSnapshot?.wrongWay ?? false;
  const nitroReady = nitro >= 15;
  const lapDisplay = Math.min(serverState.totalLaps, me?.lap ?? hudSnapshot?.lap ?? 1);
  const cpDoneCount = me?.checkpointsPassedInLap ?? 1;

  // Speedometer SVG arc calculation (max 120 km/h)
  const arcMax = 120;
  const arcPct = Math.max(0, Math.min(1, speedKmh / arcMax));
  const arcLen = 172;
  const arcOffset = arcLen * (1 - arcPct);

  const seatSlots = Array.from({ length: serverState.maxPlayers }, (_, idx) =>
    serverState.players.find((p) => p.seatIndex === idx) ?? null
  );

  return (
    <div className="nc-gk-root" aria-label="NilfCon Karting GP Arayüzü">
      {/* ─── TOP HUD STRIP (ACTIVE RACE / COUNTDOWN) ───────────────────────── */}
      {(serverState.phase === 'countdown' || serverState.phase === 'racing') && (
        <>
          {/* Top-Left: Lap Counter, Checkpoint Pips, Position */}
          <div
            className="nc-gk-interactive"
            style={{
              position: 'fixed',
              top: 'calc(12px + env(safe-area-inset-top, 0px))',
              left: 'calc(12px + env(safe-area-inset-left, 0px))',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <div
              className="nc-gk-pill"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 12,
                padding: '8px 14px',
                borderColor: 'rgba(212, 162, 89, 0.45)',
              }}
            >
              <div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.14em',
                    color: '#d4a259',
                    textTransform: 'uppercase',
                  }}
                >
                  TUR
                </div>
                <div className="nc-gk-mono" style={{ fontSize: 20, fontWeight: 800, lineHeight: 1.05 }}>
                  {lapDisplay}
                  <span style={{ color: '#b3aca0', fontSize: 14 }}> / {serverState.totalLaps}</span>
                </div>
              </div>

              <div style={{ width: 1, height: 28, background: 'rgba(244,239,230,0.16)' }} />

              <div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.12em',
                    color: '#b3aca0',
                    textTransform: 'uppercase',
                  }}
                >
                  {serverState.mode === 'time_trial' ? 'MOD' : 'SIRA'}
                </div>
                <div
                  className="nc-gk-display"
                  style={{ fontSize: serverState.mode === 'time_trial' ? 14 : 20, fontWeight: 700, color: '#f4efe6', lineHeight: 1.1 }}
                >
                  {serverState.mode === 'time_trial'
                    ? 'Zamana Karşı'
                    : `${me?.finishPosition ?? 1}. / ${connectedPlayers.length}`}
                </div>
              </div>

              <div style={{ display: 'flex', gap: 4, alignItems: 'center', marginLeft: 2 }} title="Kontrol Noktaları">
                {Array.from({ length: serverState.checkpointCount }, (_, i) => {
                  const passed = i < cpDoneCount;
                  return (
                    <span
                      key={i}
                      style={{
                        width: 7,
                        height: 7,
                        borderRadius: '50%',
                        background: passed ? '#d4a259' : 'rgba(244,239,230,0.18)',
                        boxShadow: passed ? '0 0 6px rgba(212,162,89,0.5)' : 'none',
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {wrongWay && (
              <div
                style={{
                  padding: '7px 12px',
                  borderRadius: 8,
                  background: '#c24136',
                  border: '1px solid #f4efe6',
                  fontSize: 12,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                }}
              >
                TERS YÖN!
              </div>
            )}
          </div>

          {/* Top-Center: Live Stopwatch */}
          <div
            className="nc-gk-pill"
            style={{
              position: 'fixed',
              top: 'calc(12px + env(safe-area-inset-top, 0px))',
              left: '50%',
              transform: 'translateX(-50%)',
              padding: '7px 16px',
              textAlign: 'center',
              borderColor: 'rgba(212, 162, 89, 0.38)',
            }}
          >
            <div ref={elapsedRef} className="nc-gk-mono" style={{ fontSize: 19, fontWeight: 700, color: '#f4efe6', lineHeight: 1.1 }}>
              {formatRaceTime(elapsedRaceMs)}
            </div>
            <div
              className="nc-gk-mono"
              style={{
                display: 'flex',
                gap: 10,
                justifyContent: 'center',
                fontSize: 10.5,
                color: '#b3aca0',
                marginTop: 2,
              }}
            >
              <span ref={lapTimeRef}>Bu Tur: {formatRaceTime(currentLapMs)}</span>
              {serverState.personalBestMs !== null && (
                <span style={{ color: '#d4a259' }}>
                  En İyi: {formatRaceTime(serverState.personalBestMs)}
                </span>
              )}
            </div>
          </div>

          {/* Top-Right: Leaderboard, Touch toggle, Respawn, Exit */}
          <div
            className="nc-gk-interactive"
            style={{
              position: 'fixed',
              top: 'calc(12px + env(safe-area-inset-top, 0px))',
              right: 'calc(12px + env(safe-area-inset-right, 0px))',
              display: 'flex',
              gap: 6,
            }}
          >
            <button
              type="button"
              className="nc-gk-btn"
              style={{ minHeight: 38, padding: '0 10px' }}
              onClick={() => setShowBoardModal((v) => !v)}
              title="Sıralama ve Rekorlar"
            >
              <Trophy size={16} color="#d4a259" />
            </button>
            <button
              type="button"
              className="nc-gk-btn"
              style={{ minHeight: 38, padding: '0 10px' }}
              onClick={() => setShowTouchPad((v) => !v)}
              title="Dokunmatik Pedallar"
            >
              <Gauge size={16} color={showTouchPad ? '#d4a259' : '#f4efe6'} />
            </button>
            {onRespawn && serverState.phase === 'racing' && (
              <button
                type="button"
                className="nc-gk-btn"
                style={{ minHeight: 38, padding: '0 10px' }}
                onClick={onRespawn}
                title="Piste Dön (R)"
              >
                <RotateCcw size={15} />
              </button>
            )}
            <button
              type="button"
              className="nc-gk-btn nc-gk-btn-crimson"
              style={{ minHeight: 38, padding: '0 12px' }}
              onClick={onLeave}
              title="Pistten Çık"
            >
              <X size={16} />
              <span>Çık</span>
            </button>
          </div>

          {/* Speedometer + Nitro Gauge */}
          <div
            className="nc-gk-speed-desktop nc-gk-card"
            style={{
              position: 'fixed',
              right: showTouchPad
                ? 'calc(14px + env(safe-area-inset-right, 0px))'
                : 'calc(18px + env(safe-area-inset-right, 0px))',
              bottom: showTouchPad
                ? 'calc(186px + env(safe-area-inset-bottom, 0px))'
                : 'calc(18px + env(safe-area-inset-bottom, 0px))',
              width: 176,
              padding: '12px 14px 13px',
            }}
          >
            <div style={{ position: 'relative', height: 82, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
              <svg
                width="148"
                height="82"
                viewBox="0 0 148 82"
                style={{ position: 'absolute', top: 0, left: '50%', transform: 'translateX(-50%)' }}
              >
                <path
                  d="M 18 72 A 56 56 0 0 1 130 72"
                  fill="none"
                  stroke="rgba(244,239,230,0.14)"
                  strokeWidth="9"
                  strokeLinecap="round"
                />
                <path
                  d="M 18 72 A 56 56 0 0 1 130 72"
                  fill="none"
                  stroke={isBoosting ? '#e5be7e' : speedKmh > 78 ? '#c24136' : '#d4a259'}
                  strokeWidth="9"
                  strokeLinecap="round"
                  strokeDasharray={arcLen}
                  strokeDashoffset={arcOffset}
                  style={{ transition: 'stroke-dashoffset 60ms linear' }}
                />
              </svg>
              <div style={{ textAlign: 'center', marginBottom: 4 }}>
                <div
                  className="nc-gk-mono"
                  style={{
                    fontSize: 32,
                    fontWeight: 800,
                    lineHeight: 1,
                    color: isBoosting ? '#e5be7e' : '#f4efe6',
                  }}
                >
                  {Math.round(speedKmh)}
                </div>
                <div
                  style={{
                    fontSize: 10,
                    fontWeight: 700,
                    letterSpacing: '0.16em',
                    color: '#b3aca0',
                    marginTop: 2,
                  }}
                >
                  KM / SA
                </div>
              </div>
            </div>

            {/* Nitro Bar */}
            <div style={{ marginTop: 6 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  fontSize: 10.5,
                  fontWeight: 700,
                  marginBottom: 4,
                  color: isBoosting ? '#e5be7e' : isDrifting ? '#f4efe6' : '#b3aca0',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Flame size={12} color={nitroReady ? '#d4a259' : '#7f7a70'} />
                  {isBoosting ? 'NİTRO AKTİF' : isDrifting ? 'DRİFT +ŞARJ' : 'NİTRO'}
                </span>
                <span className="nc-gk-mono">{Math.round(nitro)}%</span>
              </div>
              <div
                style={{
                  height: 8,
                  borderRadius: 999,
                  background: 'rgba(244,239,230,0.12)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${nitro}%`,
                    height: '100%',
                    borderRadius: 999,
                    background: isBoosting
                      ? 'linear-gradient(90deg, #c24136, #e5be7e)'
                      : nitroReady
                        ? 'linear-gradient(90deg, #2d5447, #d4a259)'
                        : '#6c665c',
                    transition: 'width 60ms linear',
                  }}
                />
              </div>
            </div>
          </div>

          {/* Desktop Control Legend */}
          {!showTouchPad && (
            <div
              className="nc-gk-key-legend nc-gk-pill"
              style={{
                position: 'fixed',
                left: 'calc(18px + env(safe-area-inset-left, 0px))',
                bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
                padding: '8px 12px',
                display: 'flex',
                gap: 12,
                fontSize: 11.5,
                color: '#b3aca0',
              }}
            >
              <span><b className="nc-gk-mono" style={{ color: '#d4a259' }}>WASD</b> Sür</span>
              <span><b className="nc-gk-mono" style={{ color: '#d4a259' }}>SHIFT</b> Drift</span>
              <span><b className="nc-gk-mono" style={{ color: '#d4a259' }}>SPACE</b> Nitro</span>
              <span><b className="nc-gk-mono" style={{ color: '#d4a259' }}>R</b> Kurtar</span>
            </div>
          )}
        </>
      )}

      {/* ─── F1 5-LIGHT START GANTRY ───────────────────────────────────────── */}
      {serverState.phase === 'countdown' && (
        <div className="nc-gk-gantry" role="status" aria-live="polite">
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 700,
              letterSpacing: '0.18em',
              color: '#d4a259',
              textTransform: 'uppercase',
            }}
          >
            NilfCon Karting GP · Kalkış Işıkları
          </div>
          <div className="nc-gk-lights-row">
            {[0, 1, 2, 3, 4].map((idx) => {
              const lit = idx < gantryLit;
              return (
                <div key={idx} className="nc-gk-light-pod">
                  <span className={`nc-gk-lens${lit ? ' is-lit' : ''}`} />
                </div>
              );
            })}
          </div>
          <div style={{ fontSize: 12, color: '#b3aca0' }}>
            {gantryLit < 5
              ? 'Gaza basıp devir yükseltebilirsin — ışıklar sönünce fırlarsın!'
              : 'Hazır ol... Işıklar sönmek üzere!'}
          </div>
        </div>
      )}

      {justLaunched && <div className="nc-gk-go-banner">BAŞLA!</div>}

      {/* ─── MOBILE TOUCH CONTROLS ─────────────────────────────────────────── */}
      {showTouchPad &&
        (serverState.phase === 'countdown' || serverState.phase === 'racing') && (
          <>
            <div className="nc-gk-touch-left nc-gk-interactive">
              <button
                type="button"
                className={`nc-gk-pad nc-gk-steer-pad${pressedTouch.left ? ' is-active' : ''}`}
                aria-label="Sola Dön"
                onPointerDown={(e) => handlePadDown('left', e)}
                onPointerUp={(e) => handlePadUp('left', e)}
                onPointerCancel={(e) => handlePadUp('left', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <ChevronLeft size={34} />
                <span>SOL</span>
              </button>
              <button
                type="button"
                className={`nc-gk-pad nc-gk-steer-pad${pressedTouch.right ? ' is-active' : ''}`}
                aria-label="Sağa Dön"
                onPointerDown={(e) => handlePadDown('right', e)}
                onPointerUp={(e) => handlePadUp('right', e)}
                onPointerCancel={(e) => handlePadUp('right', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <ChevronRight size={34} />
                <span>SAĞ</span>
              </button>
            </div>

            <div className="nc-gk-touch-right nc-gk-interactive">
              <button
                type="button"
                className={`nc-gk-pad nc-gk-drift-pad${pressedTouch.drift ? ' is-active' : ''}`}
                aria-label="Drift"
                onPointerDown={(e) => handlePadDown('drift', e)}
                onPointerUp={(e) => handlePadUp('drift', e)}
                onPointerCancel={(e) => handlePadUp('drift', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span>DRİFT</span>
              </button>
              <button
                type="button"
                className={`nc-gk-pad nc-gk-nitro-pad${nitroReady ? ' is-ready' : ''}${pressedTouch.nitro ? ' is-active' : ''}`}
                aria-label="Nitro"
                onPointerDown={(e) => handlePadDown('nitro', e)}
                onPointerUp={(e) => handlePadUp('nitro', e)}
                onPointerCancel={(e) => handlePadUp('nitro', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <Zap size={16} />
                <span>NİTRO</span>
              </button>
              <button
                type="button"
                className={`nc-gk-pad nc-gk-brake-pad${pressedTouch.brake ? ' is-active' : ''}`}
                aria-label="Fren"
                onPointerDown={(e) => handlePadDown('brake', e)}
                onPointerUp={(e) => handlePadUp('brake', e)}
                onPointerCancel={(e) => handlePadUp('brake', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span>FREN</span>
              </button>
              <button
                type="button"
                className={`nc-gk-pad nc-gk-gas-pad${pressedTouch.gas ? ' is-active' : ''}`}
                aria-label="Gaz"
                onPointerDown={(e) => handlePadDown('gas', e)}
                onPointerUp={(e) => handlePadUp('gas', e)}
                onPointerCancel={(e) => handlePadUp('gas', e)}
                onContextMenu={(e) => e.preventDefault()}
              >
                <span style={{ fontSize: 13 }}>GAZ</span>
              </button>
            </div>
          </>
        )}

      {/* ─── TOGGLEABLE BEST LAP LEADERBOARD POPOVER ───────────────────────── */}
      {showBoardModal &&
        (serverState.phase === 'countdown' || serverState.phase === 'racing') && (
          <div
            className="nc-gk-card nc-gk-interactive"
            style={{
              position: 'fixed',
              top: 'calc(60px + env(safe-area-inset-top, 0px))',
              right: 'calc(12px + env(safe-area-inset-right, 0px))',
              width: 280,
              padding: 14,
              zIndex: 52,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <span className="nc-gk-display" style={{ fontSize: 15, fontWeight: 700, color: '#d4a259' }}>
                En İyi Tur Rekorları
              </span>
              <button
                type="button"
                onClick={() => setShowBoardModal(false)}
                style={{ background: 'transparent', border: 0, color: '#b3aca0', cursor: 'pointer', padding: 4 }}
              >
                <X size={16} />
              </button>
            </div>
            <LeaderboardList entries={serverState.leaderboard} myPlayerId={serverState.myPlayerId} />
          </div>
        )}

      {/* ─── WAITING FOR FRIENDS LOBBY OVERLAY ─────────────────────────────── */}
      {serverState.phase === 'waiting' && (
        <div
          className="nc-gk-interactive"
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            background: 'radial-gradient(circle at 50% 35%, rgba(20,23,28,0.22) 0%, rgba(20,23,28,0.72) 100%)',
          }}
        >
          <div className="nc-gk-card" style={{ width: 'min(760px, 100%)', maxHeight: '88dvh', overflowY: 'auto', padding: 22 }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.16em', color: '#d4a259', textTransform: 'uppercase' }}>
                  NilfCon Yılbaşı Meydanı · 3 Tur · 6 Kontrol Kapısı
                </div>
                <h2 className="nc-gk-display" style={{ margin: '4px 0 4px', fontSize: 'clamp(24px, 4vw, 32px)', fontWeight: 700 }}>
                  NilfCon Karting GP
                </h2>
                <p style={{ margin: 0, fontSize: 13, color: '#b3aca0' }}>
                  Gerçek arkadaşlarınla yarış — yapay zekâ bot yok!{' '}
                  <strong style={{ color: '#f4efe6' }}>Arkadaşını Bekle</strong> veya hemen tek başına zamana karşı sür.
                </p>
              </div>
              <button type="button" className="nc-gk-btn" onClick={onLeave} style={{ minHeight: 36, padding: '0 10px' }}>
                <X size={16} />
                <span>Çık</span>
              </button>
            </div>

            <div
              className="nc-gk-lobby-grid"
              style={{ display: 'grid', gridTemplateColumns: '1.25fr 0.95fr', gap: 16 }}
            >
              {/* Grid Slots */}
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#b3aca0',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Users size={14} color="#d4a259" />
                    Arkadaşını Bekle ({connectedPlayers.length} / {serverState.maxPlayers})
                  </span>
                  <span>F1 5 Işık Kalkışı</span>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  {seatSlots.map((slot, idx) => (
                    <div
                      key={idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '10px 12px',
                        borderRadius: 10,
                        border: slot
                          ? slot.playerId === serverState.myPlayerId
                            ? '1px solid #d4a259'
                            : '1px solid rgba(244,239,230,0.22)'
                          : '1px dashed rgba(244,239,230,0.16)',
                        background: slot ? 'rgba(36, 43, 52, 0.82)' : 'rgba(20, 23, 28, 0.45)',
                      }}
                    >
                      <span
                        className="nc-gk-mono"
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: 6,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 12,
                          fontWeight: 800,
                          background: slot ? slot.liveryColor : 'rgba(244,239,230,0.08)',
                          color: slot && slot.liveryColor === '#F4EFE6' ? '#14171c' : '#f4efe6',
                          flexShrink: 0,
                        }}
                      >
                        {idx + 1}
                      </span>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 13,
                            fontWeight: 700,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            color: slot ? '#f4efe6' : '#7f7a70',
                          }}
                        >
                          {slot ? slot.playerName : 'Boş Koltuk'}
                        </div>
                        <div style={{ fontSize: 10.5, color: slot ? (slot.ready ? '#62c396' : '#b3aca0') : '#66615a' }}>
                          {slot
                            ? slot.connected
                              ? slot.ready
                                ? 'Hazır'
                                : 'Lobide'
                              : 'Bağlantı koptu (90sn)'
                            : 'Bekleniyor...'}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Best Lap Leaderboard */}
              <div
                style={{
                  padding: 12,
                  borderRadius: 10,
                  background: 'rgba(16, 19, 24, 0.72)',
                  border: '1px solid rgba(244,239,230,0.12)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12,
                    fontWeight: 700,
                    color: '#d4a259',
                    marginBottom: 8,
                  }}
                >
                  <Trophy size={14} />
                  En İyi Tur Rekorları
                </div>
                <LeaderboardList entries={serverState.leaderboard} myPlayerId={serverState.myPlayerId} />
              </div>
            </div>

            {/* Action Buttons */}
            <div
              style={{
                marginTop: 18,
                paddingTop: 14,
                borderTop: '1px solid rgba(244,239,230,0.12)',
                display: 'flex',
                flexWrap: 'wrap',
                gap: 10,
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <button
                type="button"
                className="nc-gk-btn"
                onClick={() => onAction({ type: 'ready', ready: !me?.ready })}
              >
                {me?.ready ? 'Hazırım ✓' : 'Hazır Ol'}
              </button>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  className="nc-gk-btn nc-gk-btn-brass"
                  disabled={!isSoloLobby}
                  title={
                    isSoloLobby
                      ? 'Gerçek rakip beklemeden 3 turluk solo sürüş başlat'
                      : 'Lobide başka oyuncular varken birlikte yarışabilirsin'
                  }
                  onClick={() => onAction({ type: 'solo_start' })}
                >
                  <Gauge size={16} />
                  <span>Tek Başına Zamana Karşı</span>
                </button>

                <button
                  type="button"
                  className="nc-gk-btn nc-gk-btn-pine"
                  disabled={!canStartPvp}
                  title={
                    canStartPvp
                      ? 'Tüm gerçek oyuncularla yarışı başlat'
                      : 'Çok oyunculu yarış için en az 2 gerçek arkadaş gerekli'
                  }
                  onClick={() => onAction({ type: 'start_race' })}
                >
                  <Flag size={16} />
                  <span>Yarışı Başlat ({connectedPlayers.length})</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ─── FINISHED PODIUM / SUMMARY OVERLAY ─────────────────────────────── */}
      {serverState.phase === 'finished' && (
        <div
          className="nc-gk-interactive"
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
            background: 'rgba(14, 16, 20, 0.72)',
          }}
        >
          <div className="nc-gk-card" style={{ width: 'min(620px, 100%)', maxHeight: '88dvh', overflowY: 'auto', padding: 24 }}>
            <div style={{ textAlign: 'center', marginBottom: 16 }}>
              <div style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.18em', color: '#d4a259', textTransform: 'uppercase' }}>
                <Flag size={12} style={{ verticalAlign: 'middle', marginRight: 5 }} />
                {serverState.mode === 'time_trial' ? 'Zamana Karşı Tamamlandı' : 'Dama Bayrak İndi'}
              </div>
              <h2 className="nc-gk-display" style={{ margin: '6px 0 4px', fontSize: 30, fontWeight: 700 }}>
                {serverState.mode === 'time_trial'
                  ? formatRaceTime(me?.totalTimeMs)
                  : `${serverState.winnerName ?? 'Kazanan'} 1. Oldu!`}
              </h2>
              <p style={{ margin: 0, fontSize: 13, color: '#b3aca0' }}>
                En iyi turun:{' '}
                <strong className="nc-gk-mono" style={{ color: '#e5be7e' }}>
                  {formatRaceTime(me?.bestLapMs)}
                </strong>
              </p>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 18 }}>
              {serverState.players.map((p, idx) => (
                <div
                  key={p.playerId}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 12px',
                    borderRadius: 9,
                    background:
                      p.playerId === serverState.myPlayerId
                        ? 'rgba(212, 162, 89, 0.16)'
                        : 'rgba(36, 43, 52, 0.65)',
                    border:
                      p.playerId === serverState.myPlayerId
                        ? '1px solid rgba(212, 162, 89, 0.55)'
                        : '1px solid rgba(244,239,230,0.1)',
                  }}
                >
                  <span
                    className="nc-gk-mono"
                    style={{ width: 26, fontWeight: 800, color: idx === 0 ? '#e5be7e' : '#b3aca0' }}
                  >
                    #{p.finishPosition ?? idx + 1}
                  </span>
                  <span
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      background: p.liveryColor,
                    }}
                  />
                  <span style={{ flex: 1, fontWeight: 700, fontSize: 13.5 }}>{p.playerName}</span>
                  <span className="nc-gk-mono" style={{ fontSize: 12, color: '#b3aca0' }}>
                    En iyi: {formatRaceTime(p.bestLapMs)}
                  </span>
                  <span className="nc-gk-mono" style={{ fontSize: 13, fontWeight: 700, color: '#f4efe6', minWidth: 82, textAlign: 'right' }}>
                    {formatRaceTime(p.totalTimeMs)}
                  </span>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center' }}>
              {isSoloLobby && (
                <button
                  type="button"
                  className="nc-gk-btn nc-gk-btn-brass"
                  onClick={() => onAction({ type: 'solo_start' })}
                >
                  <RotateCcw size={15} />
                  <span>Tekrar Dene</span>
                </button>
              )}
              <button
                type="button"
                className="nc-gk-btn nc-gk-btn-pine"
                onClick={() => onAction({ type: 'reset_lobby' })}
              >
                <span>Lobiye Dön</span>
              </button>
              <button
                type="button"
                className="nc-gk-btn"
                onClick={onLeave}
              >
                <span>Pistten Çık</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const LeaderboardList: React.FC<{
  entries: GoKartLeaderboardEntry[];
  myPlayerId: string;
}> = ({ entries, myPlayerId }) => {
  if (!entries.length) {
    return (
      <div style={{ fontSize: 12, color: '#7f7a70', padding: '14px 4px', textAlign: 'center' }}>
        Henüz tur rekoru kaydedilmedi. İlk rekoru sen kır!
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 5, maxHeight: 210, overflowY: 'auto' }}>
      {entries.slice(0, 8).map((entry, idx) => (
        <div
          key={`${entry.playerId}-${idx}`}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '5px 8px',
            borderRadius: 6,
            background:
              entry.playerId === myPlayerId
                ? 'rgba(212, 162, 89, 0.14)'
                : 'rgba(255,255,255,0.03)',
            fontSize: 12,
          }}
        >
          <span className="nc-gk-mono" style={{ width: 18, color: idx === 0 ? '#e5be7e' : '#b3aca0', fontWeight: 700 }}>
            {idx + 1}.
          </span>
          <span style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontWeight: 600 }}>
            {entry.playerName}
          </span>
          <span className="nc-gk-mono" style={{ color: '#e5be7e', fontWeight: 700 }}>
            {formatRaceTime(entry.lapTimeMs)}
          </span>
        </div>
      ))}
    </div>
  );
};
