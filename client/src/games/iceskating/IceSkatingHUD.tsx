import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  Flag,
  Gauge,
  LogOut,
  Play,
  RotateCw,
  Sparkles,
  Timer,
  Trophy,
  Users,
  Wind,
  X,
} from 'lucide-react';
import type { SkatingHudSnapshot } from './IceSkatingController';

export type IceSkatingMode = 'free' | 'time_trial' | 'race';
export type IceSkatingPhase = 'waiting' | 'countdown' | 'racing' | 'finished';

export interface IceSkatingLeaderboardTime {
  playerId: string;
  playerName: string;
  timeMs: number;
  mode: 'time_trial' | 'race';
  achievedAt: number;
}

export interface IceSkatingLeaderboardCombo {
  playerId: string;
  playerName: string;
  score: number;
  maxMultiplier: number;
  trickName: string;
  achievedAt: number;
}

export interface IceSkatingPlayerRow {
  playerId: string;
  playerName: string;
  seatIndex: number;
  connected: boolean;
  ready: boolean;
  lap: number;
  gatesPassed: number;
  finished: boolean;
  finishTimeMs: number | null;
  finishRank: number | null;
  styleScore: number;
}

export interface IceSkatingServerView {
  tableId: string;
  mode: IceSkatingMode;
  tableMode: IceSkatingMode;
  phase: IceSkatingPhase;
  maxPlayers: number;
  connectedCount: number;
  canStartRace: boolean;
  waitingForFriends: boolean;
  totalLaps: number;
  totalGates: number;
  countdownMs: number;
  elapsedMs: number;
  self: IceSkatingPlayerRow & {
    bestTimeMs: number | null;
    bestComboScore: number;
    currentCombo: number;
    comboPoints: number;
    comboTimerMs: number;
    lastTrickName: string | null;
  };
  players: IceSkatingPlayerRow[];
  leaderboards: {
    bestTimes: IceSkatingLeaderboardTime[];
    bestCombos: IceSkatingLeaderboardCombo[];
  };
  lastEvent?: {
    id: string;
    message: string;
    kind: string;
  } | null;
}

export interface IceSkatingHUDProps {
  serverState: IceSkatingServerView | null;
  localHud: SkatingHudSnapshot;
  isMobile?: boolean;
  onSelectMode: (mode: IceSkatingMode) => void;
  onStartRace: () => void;
  onToggleReady: () => void;
  onResetRun: () => void;
  onLeave: () => void;
  onTouchSteer?: (steer: number) => void;
  onTouchThrottle?: (throttle: number) => void;
  onTouchCarve?: (active: boolean) => void;
  onTouchPush?: () => void;
  onTouchSpinDown?: () => void;
  onTouchSpinUp?: () => void;
}

function formatStopwatch(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor((safe % 60000) / 1000);
  const hundredths = Math.floor((safe % 1000) / 10);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
}

export const IceSkatingHUD: React.FC<IceSkatingHUDProps> = ({
  serverState,
  localHud,
  isMobile = false,
  onSelectMode,
  onStartRace,
  onToggleReady,
  onResetRun,
  onLeave,
  onTouchSteer,
  onTouchThrottle,
  onTouchCarve,
  onTouchPush,
  onTouchSpinDown,
  onTouchSpinUp,
}) => {
  const [boardOpen, setBoardOpen] = useState(false);
  const [boardTab, setBoardTab] = useState<'time' | 'combo' | 'live'>('time');
  const [carvingPressed, setCarvingPressed] = useState(false);
  const [spinPressed, setSpinPressed] = useState(false);
  const [steerActive, setSteerActive] = useState<'left' | 'right' | null>(null);
  const pushIntervalRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pushIntervalRef.current !== null) {
        window.clearInterval(pushIntervalRef.current);
        pushIntervalRef.current = null;
      }
    };
  }, []);

  const mode: IceSkatingMode = serverState?.mode ?? 'free';
  const phase: IceSkatingPhase = serverState?.phase ?? 'waiting';
  const self = serverState?.self;
  const totalLaps = serverState?.totalLaps ?? 2;
  const totalGates = serverState?.totalGates ?? 16;
  const connectedCount = serverState?.connectedCount ?? 1;
  const maxPlayers = serverState?.maxPlayers ?? 8;

  const comboMultiplier = localHud.comboMultiplier || self?.currentCombo || 0;
  const comboPoints = localHud.comboPoints || self?.comboPoints || 0;
  const comboProgress = localHud.comboMultiplier > 0
    ? localHud.comboProgress
    : Math.min(1, (self?.comboTimerMs ?? 0) / 4500);
  const trickLabel = localHud.lastTrickName ?? self?.lastTrickName ?? null;
  const styleTotal = Math.max(localHud.styleScore, self?.styleScore ?? 0);

  const showWaitingPanel =
    mode === 'race' && phase === 'waiting';

  const showCountdown =
    mode === 'race' && phase === 'countdown' && (serverState?.countdownMs ?? 0) > 0;

  const countdownSec = showCountdown
    ? Math.max(1, Math.ceil((serverState?.countdownMs ?? 0) / 1000))
    : 0;

  const showFinishCard =
    (mode === 'race' && phase === 'finished') ||
    (mode === 'time_trial' && Boolean(self?.finished));

  const showRaceStopwatch =
    mode === 'time_trial' || (mode === 'race' && (phase === 'racing' || phase === 'finished'));

  const isTouchVisible = useMemo(() => {
    if (isMobile) return true;
    if (typeof window === 'undefined') return false;
    return window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 900;
  }, [isMobile]);

  const safeCapture = (e: React.PointerEvent) => {
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic events without active pointer id
    }
  };

  const handleCarveStart = (e: React.PointerEvent) => {
    safeCapture(e);
    setCarvingPressed(true);
    onTouchCarve?.(true);
  };

  const handleCarveEnd = () => {
    setCarvingPressed(false);
    onTouchCarve?.(false);
  };

  const handleSpinStart = (e: React.PointerEvent) => {
    safeCapture(e);
    setSpinPressed(true);
    onTouchSpinDown?.();
  };

  const handleSpinEnd = () => {
    setSpinPressed(false);
    onTouchSpinUp?.();
  };

  const handleSteerStart = (dir: 'left' | 'right') => (e: React.PointerEvent) => {
    safeCapture(e);
    setSteerActive(dir);
    onTouchSteer?.(dir === 'left' ? 1 : -1);
    onTouchThrottle?.(1);
  };

  const handleSteerEnd = () => {
    setSteerActive(null);
    onTouchSteer?.(0);
    onTouchThrottle?.(0);
  };

  const handlePushStart = (e: React.PointerEvent) => {
    safeCapture(e);
    onTouchThrottle?.(1);
    onTouchPush?.();
    if (pushIntervalRef.current !== null) window.clearInterval(pushIntervalRef.current);
    pushIntervalRef.current = window.setInterval(() => {
      onTouchPush?.();
    }, 420);
  };

  const handlePushEnd = () => {
    onTouchThrottle?.(0);
    if (pushIntervalRef.current !== null) {
      window.clearInterval(pushIntervalRef.current);
      pushIntervalRef.current = null;
    }
  };

  return (
    <div className="nc-skate-hud" aria-label="NilfCon Buz Pisti Arayüzü">
      <style>{`
        .nc-skate-hud {
          position: fixed;
          inset: 0;
          z-index: 42;
          pointer-events: none;
          font-family: var(--nc-font-ui, 'Plus Jakarta Sans', system-ui, sans-serif);
          color: #f4efe6;
        }
        .nc-skate-interactive {
          pointer-events: auto;
        }
        .nc-skate-topbar {
          position: fixed;
          top: calc(12px + env(safe-area-inset-top, 0px));
          left: calc(12px + env(safe-area-inset-left, 0px));
          right: calc(12px + env(safe-area-inset-right, 0px));
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
        }
        .nc-skate-surface {
          background: rgba(20, 23, 28, 0.88);
          border: 1px solid rgba(212, 162, 89, 0.36);
          border-radius: 12px;
          backdrop-filter: blur(10px);
          -webkit-backdrop-filter: blur(10px);
          box-shadow: 0 10px 28px rgba(0, 0, 0, 0.42);
        }
        .nc-skate-modes {
          display: flex;
          align-items: center;
          gap: 4px;
          padding: 4px;
          border-radius: 999px;
          background: rgba(20, 23, 28, 0.9);
          border: 1px solid rgba(244, 239, 230, 0.16);
          box-shadow: 0 8px 24px rgba(0, 0, 0, 0.38);
          backdrop-filter: blur(10px);
        }
        .nc-skate-mode-btn {
          min-height: 36px;
          padding: 0 13px;
          border-radius: 999px;
          border: 1px solid transparent;
          background: transparent;
          color: #b3aca0;
          font-size: 12.5px;
          font-weight: 600;
          cursor: pointer;
          transition: all 140ms ease;
          white-space: nowrap;
        }
        .nc-skate-mode-btn:hover {
          color: #f4efe6;
        }
        .nc-skate-mode-btn.is-active {
          background: #d4a259;
          color: #14171c;
          border-color: #e5be7e;
        }
        .nc-skate-race-pill {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 8px 16px;
          border-radius: 999px;
        }
        .nc-skate-metric {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          font-family: var(--nc-font-mono, 'JetBrains Mono', monospace);
          font-variant-numeric: tabular-nums;
          font-size: 14px;
          font-weight: 700;
        }
        .nc-skate-metric-label {
          font-family: var(--nc-font-ui, 'Plus Jakarta Sans', sans-serif);
          font-size: 10px;
          text-transform: uppercase;
          letter-spacing: 0.1em;
          color: #b3aca0;
          font-weight: 600;
        }
        .nc-skate-actions-right {
          display: flex;
          align-items: center;
          gap: 6px;
        }
        .nc-skate-icon-btn {
          min-height: 38px;
          padding: 0 12px;
          border-radius: 10px;
          border: 1px solid rgba(244, 239, 230, 0.2);
          background: rgba(28, 33, 40, 0.9);
          color: #f4efe6;
          font-size: 12.5px;
          font-weight: 600;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          cursor: pointer;
          transition: border-color 140ms ease, background-color 140ms ease;
        }
        .nc-skate-icon-btn:hover {
          border-color: #d4a259;
          background: #242b34;
        }
        .nc-skate-icon-btn.is-danger:hover {
          border-color: #c24136;
          background: rgba(194, 65, 54, 0.22);
        }
        .nc-skate-combo {
          position: fixed;
          left: 50%;
          top: calc(74px + env(safe-area-inset-top, 0px));
          transform: translateX(-50%);
          min-width: 196px;
          padding: 10px 18px;
          text-align: center;
          border-radius: 14px;
          background: rgba(20, 23, 28, 0.88);
          border: 1px solid rgba(212, 162, 89, 0.65);
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.45);
          transition: transform 140ms ease, border-color 140ms ease;
        }
        .nc-skate-combo.is-bail {
          border-color: #c24136;
        }
        .nc-skate-combo-mult {
          font-family: var(--nc-font-display, 'Fraunces', serif);
          font-size: 32px;
          font-weight: 700;
          line-height: 1;
          color: #d4a259;
        }
        .nc-skate-combo-track {
          margin-top: 7px;
          width: 100%;
          height: 4px;
          border-radius: 999px;
          background: rgba(244, 239, 230, 0.14);
          overflow: hidden;
        }
        .nc-skate-combo-fill {
          height: 100%;
          background: linear-gradient(90deg, #2d5447, #d4a259);
          transition: width 75ms linear;
        }
        .nc-skate-speed {
          position: fixed;
          left: calc(14px + env(safe-area-inset-left, 0px));
          bottom: calc(16px + env(safe-area-inset-bottom, 0px));
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 10px 14px;
          border-radius: 12px;
        }
        .nc-skate-speed-val {
          font-family: var(--nc-font-mono, 'JetBrains Mono', monospace);
          font-size: 24px;
          font-weight: 700;
          line-height: 1;
          color: #f4efe6;
        }
        .nc-skate-drawer {
          position: fixed;
          top: calc(64px + env(safe-area-inset-top, 0px));
          right: calc(12px + env(safe-area-inset-right, 0px));
          width: min(320px, calc(100vw - 24px));
          max-height: min(68dvh, 460px);
          display: flex;
          flex-direction: column;
          overflow: hidden;
        }
        .nc-skate-drawer-row {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          padding: 8px 12px;
          border-bottom: 1px solid rgba(244, 239, 230, 0.08);
          font-size: 12.5px;
        }
        .nc-skate-modal-card {
          position: fixed;
          left: 50%;
          top: 50%;
          transform: translate(-50%, -50%);
          width: min(390px, calc(100vw - 28px));
          padding: 20px;
          border-radius: 16px;
          background: rgba(20, 23, 28, 0.94);
          border: 1px solid rgba(212, 162, 89, 0.52);
          box-shadow: 0 24px 60px rgba(0, 0, 0, 0.65);
          backdrop-filter: blur(12px);
        }
        .nc-skate-countdown {
          position: fixed;
          left: 50%;
          top: 42%;
          transform: translate(-50%, -50%);
          font-family: var(--nc-font-display, 'Fraunces', serif);
          font-size: clamp(68px, 14vw, 112px);
          font-weight: 700;
          color: #d4a259;
          text-shadow: 0 8px 34px rgba(0, 0, 0, 0.65);
          letter-spacing: -0.02em;
        }
        .nc-skate-touch-left {
          position: fixed;
          left: calc(14px + env(safe-area-inset-left, 0px));
          bottom: calc(18px + env(safe-area-inset-bottom, 0px));
          display: flex;
          align-items: center;
          gap: 10px;
          touch-action: none;
        }
        .nc-skate-touch-right {
          position: fixed;
          right: calc(14px + env(safe-area-inset-right, 0px));
          bottom: calc(18px + env(safe-area-inset-bottom, 0px));
          display: grid;
          grid-template-columns: repeat(2, 64px);
          gap: 10px;
          touch-action: none;
        }
        .nc-skate-touch-btn {
          width: 64px;
          height: 64px;
          border-radius: 16px;
          border: 1.5px solid rgba(244, 239, 230, 0.28);
          background: rgba(20, 23, 28, 0.84);
          color: #f4efe6;
          display: flex;
          flex-direction: column;
          align-items: center;
          justify-content: center;
          gap: 3px;
          font-size: 10.5px;
          font-weight: 700;
          letter-spacing: 0.03em;
          user-select: none;
          -webkit-user-select: none;
          touch-action: none;
          cursor: pointer;
          backdrop-filter: blur(8px);
        }
        .nc-skate-touch-btn.is-brass {
          background: rgba(212, 162, 89, 0.92);
          border-color: #f0cf99;
          color: #14171c;
          width: 72px;
          height: 72px;
        }
        .nc-skate-touch-btn.is-pine {
          background: rgba(45, 84, 71, 0.9);
          border-color: rgba(244, 239, 230, 0.35);
        }
        .nc-skate-touch-btn.is-active {
          transform: scale(0.94);
          border-color: #d4a259;
          box-shadow: 0 0 0 3px rgba(212, 162, 89, 0.28);
        }
        .nc-skate-hint {
          position: fixed;
          bottom: calc(16px + env(safe-area-inset-bottom, 0px));
          right: calc(16px + env(safe-area-inset-right, 0px));
          padding: 7px 12px;
          border-radius: 999px;
          font-size: 11.5px;
          color: #b3aca0;
          display: flex;
          align-items: center;
          gap: 10px;
        }
        .nc-skate-key {
          font-family: var(--nc-font-mono, 'JetBrains Mono', monospace);
          font-size: 10.5px;
          font-weight: 700;
          color: #14171c;
          background: #d4a259;
          border-radius: 4px;
          padding: 1px 6px;
        }
        @media (max-width: 900px) {
          .nc-skate-speed {
            bottom: calc(96px + env(safe-area-inset-bottom, 0px));
            padding: 7px 11px;
          }
          .nc-skate-speed-val {
            font-size: 19px;
          }
          .nc-skate-hint {
            display: none;
          }
          .nc-skate-mode-btn {
            min-height: 32px;
            padding: 0 10px;
            font-size: 11.5px;
          }
          .nc-skate-race-pill {
            gap: 10px;
            padding: 6px 12px;
          }
        }
        @media (max-height: 500px) {
          .nc-skate-combo {
            top: calc(56px + env(safe-area-inset-top, 0px));
            padding: 6px 14px;
          }
          .nc-skate-combo-mult {
            font-size: 24px;
          }
          .nc-skate-touch-btn {
            width: 56px;
            height: 56px;
          }
          .nc-skate-touch-btn.is-brass {
            width: 62px;
            height: 62px;
          }
        }
      `}</style>

      {/* Top Bar: Mode Pills | Stopwatch & Gate Counter | Leaderboard & Leave */}
      <div className="nc-skate-topbar">
        <div className="nc-skate-modes nc-skate-interactive" role="tablist" aria-label="Kayış Modları">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'free'}
            className={`nc-skate-mode-btn ${mode === 'free' ? 'is-active' : ''}`}
            onClick={() => onSelectMode('free')}
          >
            Serbest Süzül
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'time_trial'}
            className={`nc-skate-mode-btn ${mode === 'time_trial' ? 'is-active' : ''}`}
            onClick={() => onSelectMode('time_trial')}
          >
            Zamana Karşı
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'race'}
            className={`nc-skate-mode-btn ${mode === 'race' ? 'is-active' : ''}`}
            onClick={() => onSelectMode('race')}
          >
            Slalom Yarışı
          </button>
        </div>

        {showRaceStopwatch && (
          <div className="nc-skate-surface nc-skate-race-pill" aria-live="polite">
            <div className="nc-skate-metric">
              <Timer size={15} color="#d4a259" />
              <span>{formatStopwatch(serverState?.elapsedMs ?? 0)}</span>
            </div>
            <div className="nc-skate-metric">
              <Flag size={14} color="#c24136" />
              <span className="nc-skate-metric-label">Tur</span>
              <span>
                {self?.lap ?? 1}/{totalLaps}
              </span>
            </div>
            <div className="nc-skate-metric">
              <span className="nc-skate-metric-label">Kapı</span>
              <span style={{ color: '#e5be7e' }}>
                {self?.gatesPassed ?? localHud.gatesPassedLocal}/{totalGates}
              </span>
            </div>
          </div>
        )}

        <div className="nc-skate-actions-right nc-skate-interactive">
          <button
            type="button"
            className="nc-skate-icon-btn"
            onClick={() => setBoardOpen((v) => !v)}
            aria-expanded={boardOpen}
            aria-label="Sıralama Tablosu"
          >
            <Trophy size={15} color="#d4a259" />
            <span>Sıralama</span>
          </button>
          <button
            type="button"
            className="nc-skate-icon-btn is-danger"
            onClick={onLeave}
            aria-label="Pistten Çık"
          >
            <LogOut size={15} />
            <span>Çık</span>
          </button>
        </div>
      </div>

      {/* Style Combo Multiplier Badge */}
      {(comboMultiplier > 0 || localHud.lastTrickFlash > 0.05 || localHud.bailFlash > 0.05) && (
        <div
          className={`nc-skate-combo ${localHud.bailFlash > 0.15 ? 'is-bail' : ''}`}
          aria-live="polite"
        >
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'center', gap: 10 }}>
            {comboMultiplier > 0 && (
              <span className="nc-skate-combo-mult">×{comboMultiplier}</span>
            )}
            {comboPoints > 0 && (
              <span
                style={{
                  fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                  fontSize: 18,
                  fontWeight: 700,
                  color: '#f4efe6',
                }}
              >
                +{comboPoints}
              </span>
            )}
          </div>
          {trickLabel && (
            <div
              style={{
                marginTop: 2,
                fontSize: 12,
                fontWeight: 600,
                color: localHud.bailFlash > 0.15 ? '#f0a69f' : '#e5be7e',
                letterSpacing: '0.02em',
              }}
            >
              {trickLabel}
            </div>
          )}
          {comboMultiplier > 0 && (
            <div className="nc-skate-combo-track">
              <div
                className="nc-skate-combo-fill"
                style={{ width: `${Math.round(Math.max(0, Math.min(1, comboProgress)) * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}

      {/* Race Start Countdown */}
      {showCountdown && (
        <div className="nc-skate-countdown" aria-live="assertive">
          {countdownSec}
        </div>
      )}

      {/* Collapsible Leaderboard Drawer */}
      {boardOpen && (
        <div className="nc-skate-surface nc-skate-drawer nc-skate-interactive" role="dialog" aria-label="Buz Pisti Sıralaması">
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '10px 14px',
              borderBottom: '1px solid rgba(244,239,230,0.12)',
            }}
          >
            <span
              style={{
                fontFamily: "var(--nc-font-display, 'Fraunces', serif)",
                fontSize: 16,
                fontWeight: 700,
              }}
            >
              Buz Pisti Sıralaması
            </span>
            <button
              type="button"
              onClick={() => setBoardOpen(false)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#b3aca0',
                cursor: 'pointer',
                padding: 4,
              }}
              aria-label="Kapat"
            >
              <X size={16} />
            </button>
          </div>
          <div
            style={{
              display: 'flex',
              gap: 4,
              padding: '8px 10px',
              borderBottom: '1px solid rgba(244,239,230,0.1)',
            }}
          >
            {([
              ['time', 'En İyi Süre'],
              ['combo', 'En Yüksek Kombo'],
              ['live', `Pistte (${connectedCount})`],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setBoardTab(key)}
                style={{
                  flex: 1,
                  minHeight: 30,
                  borderRadius: 999,
                  border: '1px solid',
                  borderColor: boardTab === key ? '#d4a259' : 'rgba(244,239,230,0.14)',
                  background: boardTab === key ? 'rgba(212,162,89,0.2)' : 'transparent',
                  color: boardTab === key ? '#e5be7e' : '#b3aca0',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '0 6px',
                  whiteSpace: 'nowrap',
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div style={{ overflowY: 'auto', flex: '1 1 auto' }}>
            {boardTab === 'time' &&
              ((serverState?.leaderboards.bestTimes.length ?? 0) === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: '#7f7a70', fontSize: 12.5 }}>
                  Henüz süre kaydı yok. Zamana karşı ilk turu sen at!
                </div>
              ) : (
                serverState?.leaderboards.bestTimes.map((entry, idx) => (
                  <div key={`${entry.playerId}-${entry.mode}`} className="nc-skate-drawer-row">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ color: '#d4a259', width: 16 }}>#{idx + 1}</strong>
                      <span>{entry.playerName}</span>
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                        color: '#e5be7e',
                        fontWeight: 700,
                      }}
                    >
                      {formatStopwatch(entry.timeMs)}
                    </span>
                  </div>
                ))
              ))}

            {boardTab === 'combo' &&
              ((serverState?.leaderboards.bestCombos.length ?? 0) === 0 ? (
                <div style={{ padding: 18, textAlign: 'center', color: '#7f7a70', fontSize: 12.5 }}>
                  Space ile 360° piruet yap, ilk kombo rekorunu kır!
                </div>
              ) : (
                serverState?.leaderboards.bestCombos.map((entry, idx) => (
                  <div key={entry.playerId} className="nc-skate-drawer-row">
                    <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <strong style={{ color: '#d4a259', width: 16 }}>#{idx + 1}</strong>
                      <span>
                        {entry.playerName}{' '}
                        <span style={{ color: '#7f7a70', fontSize: 11 }}>×{entry.maxMultiplier}</span>
                      </span>
                    </span>
                    <span
                      style={{
                        fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                        color: '#f4efe6',
                        fontWeight: 700,
                      }}
                    >
                      {entry.score}
                    </span>
                  </div>
                ))
              ))}

            {boardTab === 'live' &&
              (serverState?.players ?? []).map((p, idx) => (
                <div key={p.playerId} className="nc-skate-drawer-row">
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <strong style={{ color: '#d4a259', width: 16 }}>#{idx + 1}</strong>
                    <span style={{ opacity: p.connected ? 1 : 0.5 }}>{p.playerName}</span>
                  </span>
                  <span
                    style={{
                      fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                      fontSize: 11.5,
                      color: p.finished ? '#d4a259' : '#b3aca0',
                    }}
                  >
                    {p.finished && p.finishTimeMs !== null
                      ? formatStopwatch(p.finishTimeMs)
                      : mode === 'race'
                        ? `Kapı ${p.gatesPassed}/${totalGates}`
                        : `${p.styleScore} puan`}
                  </span>
                </div>
              ))}
          </div>
        </div>
      )}

      {/* Waiting Room Overlay for Multiplayer Slalom Race (Arkadaşını Bekle — ZERO AI bots!) */}
      {showWaitingPanel && (
        <div className="nc-skate-modal-card nc-skate-interactive" role="region" aria-label="Slalom Yarışı Lobisi">
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#d4a259',
              }}
            >
              Slalom Yarışı · 2 Tur
            </span>
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                fontSize: 12,
                color: '#b3aca0',
                fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
              }}
            >
              <Users size={13} color="#d4a259" />
              {connectedCount}/{maxPlayers}
            </span>
          </div>

          <h3
            style={{
              margin: '0 0 6px',
              fontFamily: "var(--nc-font-display, 'Fraunces', serif)",
              fontSize: 22,
              fontWeight: 700,
              color: '#f4efe6',
            }}
          >
            {connectedCount < 2 ? 'Arkadaşını Bekle' : 'Yarışa Hazır!'}
          </h3>
          <p style={{ margin: '0 0 14px', fontSize: 13, color: '#b3aca0', lineHeight: 1.45 }}>
            {connectedCount < 2
              ? 'Çok oyunculu slalom yarışı sadece gerçek arkadaşlarla oynanır — yapay zeka rakip yok. İstersen beklerken Zamana Karşı tek başına rekor kırabilirsin.'
              : 'Gerçek rakiplerin pistte hazır. 2 turluk slalom kapı yarışını hemen başlatabilirsiniz!'}
          </p>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 6,
              marginBottom: 14,
              maxHeight: 150,
              overflowY: 'auto',
            }}
          >
            {(serverState?.players ?? []).map((p) => (
              <div
                key={p.playerId}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '7px 10px',
                  borderRadius: 8,
                  background: '#1c2128',
                  border: '1px solid rgba(244,239,230,0.12)',
                  fontSize: 13,
                }}
              >
                <span style={{ opacity: p.connected ? 1 : 0.5 }}>{p.playerName}</span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: p.ready ? 'rgba(45,84,71,0.7)' : 'rgba(244,239,230,0.1)',
                    color: p.ready ? '#f4efe6' : '#b3aca0',
                  }}
                >
                  {p.connected ? (p.ready ? 'Hazır' : 'Bekliyor') : 'Bağlantı Koptu'}
                </span>
              </div>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {serverState?.canStartRace ? (
              <button
                type="button"
                onClick={onStartRace}
                style={{
                  flex: 1,
                  minHeight: 42,
                  borderRadius: 10,
                  border: '1px solid #f0cf99',
                  background: '#d4a259',
                  color: '#14171c',
                  fontSize: 13.5,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Play size={15} />
                Yarışı Başlat
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onSelectMode('time_trial')}
                style={{
                  flex: 1,
                  minHeight: 42,
                  borderRadius: 10,
                  border: '1px solid rgba(244,239,230,0.22)',
                  background: '#2d5447',
                  color: '#f4efe6',
                  fontSize: 13,
                  fontWeight: 700,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Clock size={15} />
                Zamana Karşı Oyna
              </button>
            )}
            <button
              type="button"
              onClick={onToggleReady}
              style={{
                minHeight: 42,
                padding: '0 14px',
                borderRadius: 10,
                border: '1px solid rgba(244,239,230,0.22)',
                background: self?.ready ? '#2d5447' : '#1c2128',
                color: '#f4efe6',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {self?.ready ? 'Hazırım ✓' : 'Hazır Ol'}
            </button>
          </div>
        </div>
      )}

      {/* Finish Summary Card */}
      {showFinishCard && (
        <div className="nc-skate-modal-card nc-skate-interactive" role="dialog" aria-label="Bitiş Özeti">
          <div style={{ textAlign: 'center', marginBottom: 14 }}>
            <div
              style={{
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.14em',
                textTransform: 'uppercase',
                color: '#d4a259',
                marginBottom: 4,
              }}
            >
              {mode === 'race' ? 'Slalom Yarışı Tamamlandı' : 'Zamana Karşı Tamamlandı'}
            </div>
            <div
              style={{
                fontFamily: "var(--nc-font-display, 'Fraunces', serif)",
                fontSize: 30,
                fontWeight: 700,
                color: '#f4efe6',
              }}
            >
              {self?.finishRank ? `${self.finishRank}. Sıra` : 'Bitiş!'}
            </div>
            <div
              style={{
                fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                fontSize: 22,
                fontWeight: 700,
                color: '#e5be7e',
                marginTop: 4,
              }}
            >
              {formatStopwatch(self?.finishTimeMs ?? serverState?.elapsedMs ?? 0)}
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              marginBottom: 16,
            }}
          >
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#1c2128',
                border: '1px solid rgba(244,239,230,0.1)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 11, color: '#b3aca0' }}>Stil Puanı</div>
              <div
                style={{
                  fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                  fontSize: 16,
                  fontWeight: 700,
                  color: '#f4efe6',
                }}
              >
                {styleTotal}
              </div>
            </div>
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 10,
                background: '#1c2128',
                border: '1px solid rgba(244,239,230,0.1)',
                textAlign: 'center',
              }}
            >
              <div style={{ fontSize: 11, color: '#b3aca0' }}>En İyi Sürem</div>
              <div
                style={{
                  fontFamily: "var(--nc-font-mono, 'JetBrains Mono', monospace)",
                  fontSize: 16,
                  fontWeight: 700,
                  color: '#e5be7e',
                }}
              >
                {self?.bestTimeMs ? formatStopwatch(self.bestTimeMs) : '--:--.--'}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              onClick={onResetRun}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 10,
                border: '1px solid #f0cf99',
                background: '#d4a259',
                color: '#14171c',
                fontSize: 13.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Tekrar Kay
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('free')}
              style={{
                flex: 1,
                minHeight: 42,
                borderRadius: 10,
                border: '1px solid rgba(244,239,230,0.22)',
                background: '#1c2128',
                color: '#f4efe6',
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Serbest Süzül
            </button>
          </div>
        </div>
      )}

      {/* Compact Speedometer & Style Score Chip */}
      <div className="nc-skate-surface nc-skate-speed">
        <Gauge size={18} color="#d4a259" />
        <div>
          <div className="nc-skate-speed-val">
            {localHud.speedKmh.toFixed(1)}{' '}
            <span style={{ fontSize: 11, fontWeight: 600, color: '#b3aca0' }}>km/sa</span>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              color: localHud.isCarving ? '#e5be7e' : '#b3aca0',
            }}
          >
            <Sparkles size={11} color="#d4a259" />
            <span>Stil: {styleTotal}</span>
          </div>
        </div>
      </div>

      {/* Desktop Keyboard Hints */}
      {!isTouchVisible && (
        <div className="nc-skate-surface nc-skate-hint">
          <span>
            <span className="nc-skate-key">WASD</span> Kay &amp; Dön
          </span>
          <span>
            <span className="nc-skate-key">Shift</span> Viraj / İt
          </span>
          <span>
            <span className="nc-skate-key">Space</span> 360° Dönüş
          </span>
        </div>
      )}

      {/* Full Mobile / Phone Touch Controls */}
      {isTouchVisible && (
        <>
          <div className="nc-skate-touch-left nc-skate-interactive">
            <button
              type="button"
              className={`nc-skate-touch-btn ${steerActive === 'left' ? 'is-active' : ''}`}
              onPointerDown={handleSteerStart('left')}
              onPointerUp={handleSteerEnd}
              onPointerCancel={handleSteerEnd}
              aria-label="Sola Dön"
            >
              <span style={{ fontSize: 20 }}>‹</span>
              <span>Sol</span>
            </button>
            <button
              type="button"
              className={`nc-skate-touch-btn ${steerActive === 'right' ? 'is-active' : ''}`}
              onPointerDown={handleSteerStart('right')}
              onPointerUp={handleSteerEnd}
              onPointerCancel={handleSteerEnd}
              aria-label="Sağa Dön"
            >
              <span style={{ fontSize: 20 }}>›</span>
              <span>Sağ</span>
            </button>
          </div>

          <div className="nc-skate-touch-right nc-skate-interactive">
            <button
              type="button"
              className={`nc-skate-touch-btn is-pine ${carvingPressed ? 'is-active' : ''}`}
              onPointerDown={handleCarveStart}
              onPointerUp={handleCarveEnd}
              onPointerCancel={handleCarveEnd}
              aria-label="Keskin Viraj"
            >
              <Wind size={18} />
              <span>Viraj</span>
            </button>
            <button
              type="button"
              className="nc-skate-touch-btn"
              onPointerDown={handlePushStart}
              onPointerUp={handlePushEnd}
              onPointerCancel={handlePushEnd}
              aria-label="Hızlan"
            >
              <Play size={17} />
              <span>Hızlan</span>
            </button>
            <button
              type="button"
              className={`nc-skate-touch-btn is-brass ${spinPressed ? 'is-active' : ''}`}
              style={{ gridColumn: '1 / span 2', width: '100%' }}
              onPointerDown={handleSpinStart}
              onPointerUp={handleSpinEnd}
              onPointerCancel={handleSpinEnd}
              aria-label="360° Dönüş Hareketi"
            >
              <RotateCw size={20} />
              <span>360° DÖN</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default IceSkatingHUD;
