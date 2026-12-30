import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  LogOut,
  Play,
  RotateCcw,
  Shield,
  Snowflake,
  Target,
  Users,
} from 'lucide-react';
import { useGameStore } from '@/store/useGameStore';
import {
  SNOWBALL_DODGE_COOLDOWN_MS,
  SNOWBALL_DODGE_DURATION_MS,
  type SnowballServerState,
} from './SnowballController';

export interface SnowballHUDProps {
  state?: SnowballServerState | null;
  playerId?: string | null;
  charge: number; // 0..1
  isCharging: boolean;
  cooldownRatio?: number; // 0..1 (1 = ready)
  practiceScore?: number;
  practiceHits?: number;
  isTouchDevice?: boolean;
  hasHandWarmer?: boolean;
  isDodging?: boolean;
  isCrouchShield?: boolean;
  dodgeCooldownRatio?: number;
  hitMarkerActive?: boolean;
  hitMarkerGolden?: boolean;
  onChargeStart: () => void;
  onChargeRelease: () => void;
  onChargeCancel?: () => void;
  onDodgeStart?: () => void;
  onDodgeEnd?: () => void;
  onStartMatch?: () => void;
  onRestartMatch?: () => void;
  onSetMode?: (mode: 'ffa' | 'teams') => void;
  onSetTeam?: (team: 'red' | 'pine') => void;
  onUseHandWarmer?: () => void;
  onLeave?: () => void;
}

function formatTimer(totalSec: number): string {
  const safe = Math.max(0, Math.floor(totalSec));
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  return Boolean(
    target.closest('[data-sb-ui="true"], button, a, input, select, textarea, [role="dialog"]')
  );
}

const RETICLE_RADIUS = 22;
const RETICLE_CIRCUMFERENCE = 2 * Math.PI * RETICLE_RADIUS;

export const SnowballHUD: React.FC<SnowballHUDProps> = ({
  state,
  playerId,
  charge,
  isCharging,
  cooldownRatio = 1,
  practiceScore = 0,
  practiceHits = 0,
  isTouchDevice,
  hasHandWarmer = false,
  isDodging: propIsDodging,
  isCrouchShield: propIsCrouchShield,
  dodgeCooldownRatio: propDodgeCooldownRatio,
  hitMarkerActive = false,
  hitMarkerGolden = false,
  onChargeStart,
  onChargeRelease,
  onChargeCancel,
  onDodgeStart,
  onDodgeEnd,
  onStartMatch,
  onRestartMatch,
  onSetMode,
  onSetTeam,
  onUseHandWarmer,
  onLeave,
}) => {
  const storeIsMobile = useGameStore((s) => s.isMobile);
  const storeTouchMode = useGameStore((s) => s.touchControlsMode);
  const storePlayerId = useGameStore((s) => s.playerId);

  const effectivePlayerId = playerId ?? storePlayerId ?? state?.myPlayerId ?? null;
  const isTouch =
    isTouchDevice ??
    (storeTouchMode === 'on' || (storeTouchMode === 'auto' && storeIsMobile));

  const [scoreboardOpen, setScoreboardOpen] = useState(!isTouch);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [localShieldHeld, setLocalShieldHeld] = useState(false);
  const [localDodgeUntilMs, setLocalDodgeUntilMs] = useState(0);
  const [localDodgeReadyAtMs, setLocalDodgeReadyAtMs] = useState(0);

  const touchFirePointerId = useRef<number | null>(null);
  const touchDodgePointerId = useRef<number | null>(null);
  const desktopMouseCharging = useRef(false);

  const frozenUntilMs = state?.myFrozenUntilMs ?? 0;
  const isFrozen = frozenUntilMs > nowMs;

  const isDodgeBurstActive = Boolean(propIsDodging) || nowMs < localDodgeUntilMs;
  const isShieldActive = Boolean(propIsCrouchShield) || localShieldHeld;
  const dodgeCooldownRatio =
    typeof propDodgeCooldownRatio === 'number'
      ? Math.max(0, Math.min(1, propDodgeCooldownRatio))
      : localDodgeReadyAtMs <= nowMs
        ? 1
        : Math.max(
            0,
            Math.min(1, 1 - (localDodgeReadyAtMs - nowMs) / SNOWBALL_DODGE_COOLDOWN_MS)
          );

  const needsClock =
    frozenUntilMs > Date.now() ||
    localDodgeUntilMs > Date.now() ||
    localDodgeReadyAtMs > Date.now();

  useEffect(() => {
    if (!needsClock) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 50);
    return () => window.clearInterval(id);
  }, [needsClock]);

  useEffect(() => {
    if (frozenUntilMs > Date.now()) {
      setNowMs(Date.now());
    }
  }, [frozenUntilMs]);

  const triggerLocalDodgeStart = useCallback(() => {
    if (isFrozen) return;
    const t = Date.now();
    setNowMs(t);
    setLocalShieldHeld(true);
    if (t >= localDodgeReadyAtMs) {
      setLocalDodgeUntilMs(t + SNOWBALL_DODGE_DURATION_MS);
      setLocalDodgeReadyAtMs(t + SNOWBALL_DODGE_COOLDOWN_MS);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(14);
      }
    }
    onDodgeStart?.();
  }, [isFrozen, localDodgeReadyAtMs, onDodgeStart]);

  const triggerLocalDodgeEnd = useCallback(() => {
    setLocalShieldHeld(false);
    onDodgeEnd?.();
  }, [onDodgeEnd]);

  // Pure FPS desktop mouse bindings: Left-Click hold -> release to throw, Right-Click crouch shield / snow-dodge
  useEffect(() => {
    if (isTouch) return;

    const handleMouseDown = (e: MouseEvent) => {
      if (isFrozen) return;
      if (isInteractiveTarget(e.target)) return;

      if (e.button === 0) {
        if (cooldownRatio < 0.95) return;
        desktopMouseCharging.current = true;
        onChargeStart();
      } else if (e.button === 2) {
        e.preventDefault();
        triggerLocalDodgeStart();
      }
    };

    const handleMouseUp = (e: MouseEvent) => {
      if (e.button === 0 && desktopMouseCharging.current) {
        desktopMouseCharging.current = false;
        onChargeRelease();
      } else if (e.button === 2) {
        triggerLocalDodgeEnd();
      }
    };

    const handleContextMenu = (e: MouseEvent) => {
      if (!isInteractiveTarget(e.target)) {
        e.preventDefault();
      }
    };

    const handleBlur = () => {
      if (desktopMouseCharging.current) {
        desktopMouseCharging.current = false;
        onChargeCancel?.();
      }
      setLocalShieldHeld(false);
      onDodgeEnd?.();
    };

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('contextmenu', handleContextMenu);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('contextmenu', handleContextMenu);
      window.removeEventListener('blur', handleBlur);
    };
  }, [
    isTouch,
    isFrozen,
    cooldownRatio,
    onChargeStart,
    onChargeRelease,
    onChargeCancel,
    onDodgeEnd,
    triggerLocalDodgeStart,
    triggerLocalDodgeEnd,
  ]);

  const freezeRemainingMs = Math.max(0, frozenUntilMs - nowMs);
  const freezeRemainingSec = freezeRemainingMs / 1000;
  const freezeProgress = Math.max(0, Math.min(1, freezeRemainingMs / 3000));

  const players = useMemo(() => {
    const list = state?.players ?? [];
    return [...list].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.practiceScore !== a.practiceScore) return b.practiceScore - a.practiceScore;
      return a.seatIndex - b.seatIndex;
    });
  }, [state?.players]);

  const mode = state?.mode ?? 'teams';
  const status = state?.status ?? 'waiting';
  const remainingSec = state?.remainingSec ?? 120;
  const teamScores = state?.teamScores ?? { red: 0, pine: 0 };
  const myTeam =
    state?.myTeam ?? players.find((p) => p.playerId === effectivePlayerId)?.team ?? null;
  const connectedCount = players.filter((p) => p.connected).length;
  const isHost = Boolean(effectivePlayerId && state?.hostPlayerId === effectivePlayerId);
  const displayPracticeScore = Math.max(
    practiceScore,
    players.find((p) => p.playerId === effectivePlayerId)?.practiceScore ?? 0
  );
  const displayPracticeHits = Math.max(
    practiceHits,
    players.find((p) => p.playerId === effectivePlayerId)?.practiceHits ?? 0
  );

  const clampedCharge = Math.max(0, Math.min(1, charge));
  const clampedCooldown = Math.max(0, Math.min(1, cooldownRatio));
  const isReady = clampedCooldown >= 0.99 && !isFrozen;

  const ringProgress = isCharging ? clampedCharge : clampedCooldown;
  const ringColor = isFrozen
    ? '#DDEBF6'
    : isCharging
      ? clampedCharge < 0.65
        ? '#D4A259'
        : '#C24136'
      : isReady
        ? 'rgba(244, 239, 230, 0.34)'
        : '#2D5447';

  const tickGap = isCharging
    ? Math.max(3, 9 - clampedCharge * 5.5)
    : isDodgeBurstActive
      ? 12
      : isReady
        ? 6
        : 9;

  const handleTouchFireDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isFrozen || clampedCooldown < 0.95) return;
    if (touchFirePointerId.current !== null) return;
    touchFirePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChargeStart();
  };

  const handleTouchFireUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (touchFirePointerId.current !== e.pointerId) return;
    touchFirePointerId.current = null;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(18);
    }
    onChargeRelease();
  };

  const handleTouchFireCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (touchFirePointerId.current !== e.pointerId) return;
    touchFirePointerId.current = null;
    onChargeCancel?.();
  };

  const handleTouchDodgeDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isFrozen) return;
    if (touchDodgePointerId.current !== null) return;
    touchDodgePointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    triggerLocalDodgeStart();
  };

  const handleTouchDodgeUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (touchDodgePointerId.current !== e.pointerId) return;
    touchDodgePointerId.current = null;
    triggerLocalDodgeEnd();
  };

  const statusLabel =
    status === 'playing'
      ? 'Maç Sürüyor'
      : status === 'finished'
        ? 'Maç Bitti'
        : 'Antrenman & Bekleme';

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 26,
        pointerEvents: 'none',
        fontFamily: 'var(--nc-font-ui)',
        color: '#F4EFE6',
      }}
    >
      {/* ─── RIGHT-CLICK CROUCH SHIELD / QUICK SNOW-DODGE VISUAL FEEDBACK ─── */}
      {(isShieldActive || isDodgeBurstActive) && !isFrozen && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              inset: 0,
              pointerEvents: 'none',
              background: isDodgeBurstActive
                ? 'radial-gradient(ellipse at center, rgba(244,239,230,0) 48%, rgba(212,162,89,0.22) 82%, rgba(244,239,230,0.42) 100%)'
                : 'radial-gradient(ellipse at 50% 62%, rgba(45,84,71,0) 48%, rgba(20,23,28,0.42) 88%, rgba(45,84,71,0.52) 100%)',
              boxShadow: isDodgeBurstActive
                ? 'inset 0 0 84px 18px rgba(212, 162, 89, 0.35)'
                : 'inset 0 -70px 90px -28px rgba(220, 235, 248, 0.38)',
              transition: 'background 110ms ease, box-shadow 110ms ease',
            }}
          />
          {/* Crisp shield chevron brackets framing lower viewport */}
          <svg
            aria-hidden="true"
            viewBox="0 0 120 120"
            style={{
              position: 'fixed',
              left: '50%',
              bottom: '16%',
              transform: `translateX(-50%) scale(${isDodgeBurstActive ? 1.08 : 1})`,
              width: 'min(520px, 84vw)',
              height: 92,
              opacity: isDodgeBurstActive ? 0.92 : 0.68,
              transition: 'transform 120ms ease, opacity 120ms ease',
              overflow: 'visible',
            }}
          >
            <path
              d="M -60 12 L -74 52 L -56 88"
              fill="none"
              stroke={isDodgeBurstActive ? '#D4A259' : '#F4EFE6'}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M 180 12 L 194 52 L 176 88"
              fill="none"
              stroke={isDodgeBurstActive ? '#D4A259' : '#F4EFE6'}
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </>
      )}

      {/* ─── FROST SCREEN-EDGE OVERLAY WHEN FROZEN (3s) ─── */}
      {isFrozen && (
        <>
          <div
            aria-hidden="true"
            style={{
              position: 'fixed',
              inset: 0,
              pointerEvents: 'none',
              background:
                'radial-gradient(ellipse at center, rgba(220,235,248,0) 44%, rgba(196,220,240,0.48) 80%, rgba(235,244,252,0.82) 100%)',
              boxShadow: 'inset 0 0 90px 28px rgba(176, 208, 232, 0.7)',
              border: '3px solid rgba(235, 244, 252, 0.65)',
              transition: 'opacity 140ms ease',
            }}
          />
          <div
            role="status"
            data-sb-ui="true"
            style={{
              position: 'fixed',
              top: '30%',
              left: '50%',
              transform: 'translateX(-50%)',
              pointerEvents: 'auto',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
              padding: '14px 22px',
              borderRadius: 14,
              background: 'rgba(20, 23, 28, 0.92)',
              border: '1px solid rgba(220, 235, 248, 0.7)',
              boxShadow: '0 14px 36px rgba(0, 0, 0, 0.5)',
              minWidth: 210,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Snowflake size={20} color="#DDEBF6" />
              <span
                style={{
                  fontFamily: 'var(--nc-font-display)',
                  fontSize: 20,
                  fontWeight: 700,
                  color: '#F4EFE6',
                }}
              >
                Dondun!
              </span>
            </div>
            <div
              style={{
                fontFamily: 'var(--nc-font-mono)',
                fontSize: 15,
                fontWeight: 700,
                color: '#D4A259',
              }}
            >
              {freezeRemainingSec.toFixed(1)} sn
            </div>
            <div
              style={{
                width: '100%',
                height: 6,
                borderRadius: 999,
                background: 'rgba(244, 239, 230, 0.16)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  width: `${freezeProgress * 100}%`,
                  height: '100%',
                  background: '#DDEBF6',
                  transition: 'width 60ms linear',
                }}
              />
            </div>
            {hasHandWarmer && onUseHandWarmer && (
              <button
                type="button"
                className="nc-btn nc-btn-sm nc-btn-crimson"
                onClick={onUseHandWarmer}
                style={{ marginTop: 4 }}
              >
                <Flame size={14} /> El Isıtıcısı Kullan
              </button>
            )}
          </div>
        </>
      )}

      {/* ─── PURE FPS CENTER CROSSHAIR + CIRCULAR CHARGE RING ─── */}
      {!isFrozen && status !== 'finished' && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: `translate(-50%, -50%) scale(${isShieldActive ? 0.9 : 1})`,
            width: 72,
            height: 72,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transition: 'transform 110ms ease',
          }}
        >
          <svg
            width="64"
            height="64"
            viewBox="0 0 64 64"
            style={{ overflow: 'visible', filter: 'drop-shadow(0 1px 2px rgba(20, 23, 28, 0.85))' }}
          >
            {/* Circular charge ring background track */}
            <circle
              cx="32"
              cy="32"
              r={RETICLE_RADIUS}
              fill="none"
              stroke="rgba(20, 23, 28, 0.45)"
              strokeWidth="4"
            />
            <circle
              cx="32"
              cy="32"
              r={RETICLE_RADIUS}
              fill="none"
              stroke="rgba(244, 239, 230, 0.16)"
              strokeWidth="2.2"
            />
            {/* Circular charge / cooldown progress ring */}
            <circle
              cx="32"
              cy="32"
              r={RETICLE_RADIUS}
              fill="none"
              stroke={ringColor}
              strokeWidth={isCharging ? '3.2' : '2.2'}
              strokeLinecap="round"
              strokeDasharray={RETICLE_CIRCUMFERENCE}
              strokeDashoffset={RETICLE_CIRCUMFERENCE * (1 - ringProgress)}
              transform="rotate(-90 32 32)"
              style={{
                transition: isCharging ? 'stroke 90ms linear' : 'stroke-dashoffset 80ms linear',
              }}
            />

            {/* Crisp minimal 4-tick FPS crosshair */}
            <line
              x1="32"
              y1={32 - tickGap - 6}
              x2="32"
              y2={32 - tickGap}
              stroke="#F4EFE6"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line
              x1="32"
              y1={32 + tickGap}
              x2="32"
              y2={32 + tickGap + 6}
              stroke="#F4EFE6"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line
              x1={32 - tickGap - 6}
              y1="32"
              x2={32 - tickGap}
              y2="32"
              stroke="#F4EFE6"
              strokeWidth="1.8"
              strokeLinecap="round"
            />
            <line
              x1={32 + tickGap}
              y1="32"
              x2={32 + tickGap + 6}
              y2="32"
              stroke="#F4EFE6"
              strokeWidth="1.8"
              strokeLinecap="round"
            />

            {/* Precision center dot */}
            <circle
              cx="32"
              cy="32"
              r={isCharging ? 2.4 : 1.7}
              fill={isCharging ? ringColor : '#F4EFE6'}
            />

            {/* Diagonal X Hit-Marker flash */}
            {hitMarkerActive && (
              <g
                stroke={hitMarkerGolden ? '#D4A259' : '#C24136'}
                strokeWidth="2.4"
                strokeLinecap="round"
              >
                <line x1="21" y1="21" x2="26" y2="26" />
                <line x1="43" y1="21" x2="38" y2="26" />
                <line x1="21" y1="43" x2="26" y2="38" />
                <line x1="43" y1="43" x2="38" y2="38" />
              </g>
            )}
          </svg>

          {/* Compact numeric readout tucked below reticle only while charging / cooling */}
          {(isCharging || !isReady) && (
            <span
              style={{
                position: 'fixed',
                top: 'calc(50% + 36px)',
                left: '50%',
                transform: 'translateX(-50%)',
                fontFamily: 'var(--nc-font-mono)',
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: '0.04em',
                color: isCharging ? ringColor : '#B3ACA0',
                textShadow: '0 1px 4px rgba(20, 23, 28, 0.95)',
              }}
            >
              {isCharging ? `${Math.round(clampedCharge * 100)}%` : `${Math.round(clampedCooldown * 100)}%`}
            </span>
          )}
        </div>
      )}

      {/* ─── TOP CENTER: TIMER, MODE & TEAM SCORE ─── */}
      <div
        data-sb-ui="true"
        style={{
          position: 'fixed',
          top: 'calc(58px + var(--nc-safe-top))',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          pointerEvents: 'auto',
          maxWidth: 'calc(100vw - 24px)',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 14px',
            borderRadius: 999,
            background: 'rgba(20, 23, 28, 0.9)',
            border: '1px solid rgba(212, 162, 89, 0.45)',
            boxShadow: '0 10px 26px rgba(0, 0, 0, 0.45)',
            backdropFilter: 'blur(8px)',
            whiteSpace: 'nowrap',
          }}
        >
          <Snowflake size={15} color="#D4A259" />
          <span
            style={{
              fontFamily: 'var(--nc-font-mono)',
              fontSize: 17,
              fontWeight: 700,
              color: remainingSec <= 15 && status === 'playing' ? '#C24136' : '#F4EFE6',
              letterSpacing: '0.04em',
            }}
          >
            {formatTimer(remainingSec)}
          </span>
          <span
            style={{
              width: 1,
              height: 16,
              background: 'rgba(244, 239, 230, 0.2)',
            }}
          />
          <span style={{ fontSize: 12, fontWeight: 600, color: '#D4A259' }}>
            {statusLabel}
          </span>
          {mode === 'teams' && (
            <>
              <span
                style={{
                  width: 1,
                  height: 16,
                  background: 'rgba(244, 239, 230, 0.2)',
                }}
              />
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  fontFamily: 'var(--nc-font-mono)',
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                <span style={{ color: '#E87368' }}>K {teamScores.red}</span>
                <span style={{ color: 'rgba(244,239,230,0.4)' }}>—</span>
                <span style={{ color: '#6FB89D' }}>Ç {teamScores.pine}</span>
              </span>
            </>
          )}
        </div>

        {/* Solo Target Practice Badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 12px',
            borderRadius: 999,
            background: 'rgba(28, 33, 40, 0.88)',
            border: '1px solid rgba(244, 239, 230, 0.16)',
            fontSize: 11.5,
            color: '#F4EFE6',
          }}
        >
          <Target size={13} color="#D4A259" />
          <span>Antrenman:</span>
          <span style={{ fontFamily: 'var(--nc-font-mono)', fontWeight: 700, color: '#D4A259' }}>
            {displayPracticeScore} p
          </span>
          <span style={{ color: '#B3ACA0' }}>({displayPracticeHits} hedef)</span>
        </div>
      </div>

      {/* ─── TOP RIGHT: COLLAPSIBLE SCOREBOARD & ARENA CONTROLS ─── */}
      <div
        data-sb-ui="true"
        style={{
          position: 'fixed',
          top: 'calc(58px + var(--nc-safe-top))',
          right: 'calc(12px + var(--nc-safe-right))',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: 6,
          pointerEvents: 'auto',
          width: isTouch ? 210 : 250,
          maxWidth: 'calc(100vw - 24px)',
        }}
      >
        <div style={{ display: 'flex', gap: 6, width: '100%', justifyContent: 'flex-end' }}>
          <button
            type="button"
            className="nc-btn nc-btn-sm nc-btn-ghost"
            onClick={() => setScoreboardOpen((v) => !v)}
            style={{ background: 'rgba(20, 23, 28, 0.88)', borderColor: 'rgba(212,162,89,0.4)' }}
          >
            <Users size={14} color="#D4A259" />
            <span>{connectedCount}/8</span>
            {scoreboardOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
          </button>
          {onLeave && (
            <button
              type="button"
              className="nc-btn nc-btn-sm"
              onClick={onLeave}
              aria-label="Kartopu Arenasından Çık"
              style={{
                background: 'rgba(20, 23, 28, 0.88)',
                borderColor: 'rgba(194, 65, 54, 0.55)',
                color: '#F4EFE6',
              }}
            >
              <LogOut size={13} /> Çık
            </button>
          )}
        </div>

        {scoreboardOpen && (
          <div
            style={{
              width: '100%',
              padding: 12,
              borderRadius: 12,
              background: 'rgba(20, 23, 28, 0.92)',
              border: '1px solid rgba(212, 162, 89, 0.36)',
              boxShadow: '0 12px 30px rgba(0, 0, 0, 0.5)',
              backdropFilter: 'blur(8px)',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {/* Mode Switch */}
            {status !== 'playing' && onSetMode && (
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => onSetMode('teams')}
                  className="nc-btn nc-btn-sm"
                  style={{
                    flex: 1,
                    fontSize: 11,
                    minHeight: 28,
                    background: mode === 'teams' ? '#2D5447' : '#1C2128',
                    borderColor: mode === 'teams' ? '#D4A259' : 'rgba(244,239,230,0.16)',
                  }}
                >
                  Kırmızı / Çam
                </button>
                <button
                  type="button"
                  onClick={() => onSetMode('ffa')}
                  className="nc-btn nc-btn-sm"
                  style={{
                    flex: 1,
                    fontSize: 11,
                    minHeight: 28,
                    background: mode === 'ffa' ? '#D4A259' : '#1C2128',
                    color: mode === 'ffa' ? '#14171C' : '#F4EFE6',
                    borderColor: mode === 'ffa' ? '#D4A259' : 'rgba(244,239,230,0.16)',
                  }}
                >
                  Herkes Tek
                </button>
              </div>
            )}

            {/* Team Switch */}
            {status !== 'playing' && mode === 'teams' && onSetTeam && (
              <div style={{ display: 'flex', gap: 4 }}>
                <button
                  type="button"
                  onClick={() => onSetTeam('red')}
                  className="nc-btn nc-btn-sm"
                  style={{
                    flex: 1,
                    fontSize: 11,
                    minHeight: 28,
                    background: myTeam === 'red' ? '#C24136' : 'rgba(194,65,54,0.18)',
                    borderColor: myTeam === 'red' ? '#F4EFE6' : 'rgba(194,65,54,0.4)',
                  }}
                >
                  Kırmızı
                </button>
                <button
                  type="button"
                  onClick={() => onSetTeam('pine')}
                  className="nc-btn nc-btn-sm"
                  style={{
                    flex: 1,
                    fontSize: 11,
                    minHeight: 28,
                    background: myTeam === 'pine' ? '#2D5447' : 'rgba(45,84,71,0.22)',
                    borderColor: myTeam === 'pine' ? '#F4EFE6' : 'rgba(45,84,71,0.55)',
                  }}
                >
                  Çam
                </button>
              </div>
            )}

            {/* Real Players List (NO AI BOTS!) */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 170, overflowY: 'auto' }}>
              {players.length === 0 ? (
                <div style={{ fontSize: 11.5, color: '#B3ACA0', padding: '4px 0', textAlign: 'center' }}>
                  Arena hazırlanıyor...
                </div>
              ) : (
                players.map((p) => {
                  const isMe = p.playerId === effectivePlayerId;
                  const teamColor = p.team === 'red' ? '#C24136' : '#2D5447';
                  return (
                    <div
                      key={p.playerId}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 6,
                        padding: '5px 8px',
                        borderRadius: 7,
                        background: isMe ? 'rgba(212, 162, 89, 0.16)' : 'rgba(28, 33, 40, 0.8)',
                        border: isMe
                          ? '1px solid rgba(212, 162, 89, 0.5)'
                          : '1px solid rgba(244, 239, 230, 0.08)',
                        opacity: p.connected ? 1 : 0.55,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <span
                          style={{
                            width: 8,
                            height: 8,
                            borderRadius: '50%',
                            background: mode === 'teams' ? teamColor : '#D4A259',
                            flexShrink: 0,
                          }}
                        />
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: isMe ? 700 : 500,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {p.name}
                        </span>
                        {p.isFrozen && <Snowflake size={12} color="#DDEBF6" />}
                      </div>
                      <span
                        style={{
                          fontFamily: 'var(--nc-font-mono)',
                          fontSize: 12,
                          fontWeight: 700,
                          color: '#D4A259',
                        }}
                      >
                        {status === 'waiting' ? p.practiceScore : p.score}
                      </span>
                    </div>
                  );
                })
              )}
            </div>

            {/* Wait for Friends / Start Match */}
            {status === 'waiting' && connectedCount < 2 && (
              <div
                style={{
                  padding: '8px 10px',
                  borderRadius: 8,
                  background: 'rgba(45, 84, 71, 0.25)',
                  border: '1px solid rgba(212, 162, 89, 0.3)',
                  fontSize: 11.5,
                  lineHeight: 1.4,
                  color: '#F4EFE6',
                }}
              >
                <div style={{ fontWeight: 700, color: '#D4A259', marginBottom: 2 }}>
                  Arkadaşını Bekle
                </div>
                Gerçek oyuncu yokken bot eklenmez. Beklerken hareketli kardan adam hedeflerini vurabilirsin!
              </div>
            )}

            {status === 'waiting' && connectedCount >= 2 && onStartMatch && (
              <button
                type="button"
                className="nc-btn nc-btn-sm nc-btn-primary"
                onClick={onStartMatch}
                style={{ width: '100%' }}
              >
                <Play size={14} /> {isHost ? 'Maçı Başlat (02:00)' : 'Hazır · Başlat'}
              </button>
            )}
          </div>
        )}
      </div>

      {/* ─── MATCH FINISHED SUMMARY CARD ─── */}
      {status === 'finished' && (
        <div
          role="dialog"
          data-sb-ui="true"
          aria-label="Kartopu Maç Sonucu"
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'auto',
            width: 'min(360px, calc(100vw - 32px))',
            padding: 20,
            borderRadius: 16,
            background: 'rgba(20, 23, 28, 0.96)',
            border: '1px solid #D4A259',
            boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
            textAlign: 'center',
          }}
        >
          <div className="nc-eyebrow" style={{ fontSize: 10 }}>
            NilfCon Kartopu Arenası
          </div>
          <h3
            style={{
              margin: '6px 0 10px',
              fontFamily: 'var(--nc-font-display)',
              fontSize: 24,
              color: '#F4EFE6',
            }}
          >
            {mode === 'teams'
              ? state?.winnerTeam === 'red'
                ? 'Kırmızı Takım Kazandı!'
                : state?.winnerTeam === 'pine'
                  ? 'Çam Takımı Kazandı!'
                  : 'Berabere!'
              : state?.winnerName
                ? `Kazanan: ${state.winnerName}`
                : 'Maç Tamamlandı'}
          </h3>
          {mode === 'teams' && (
            <div
              style={{
                display: 'flex',
                justifyContent: 'center',
                gap: 18,
                marginBottom: 14,
                fontFamily: 'var(--nc-font-mono)',
                fontSize: 18,
                fontWeight: 700,
              }}
            >
              <span style={{ color: '#E87368' }}>Kırmızı: {teamScores.red}</span>
              <span style={{ color: '#6FB89D' }}>Çam: {teamScores.pine}</span>
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            {onRestartMatch && connectedCount >= 2 && (
              <button
                type="button"
                className="nc-btn nc-btn-primary"
                onClick={onRestartMatch}
              >
                <RotateCcw size={15} /> Yeniden Oyna
              </button>
            )}
            {onLeave && (
              <button type="button" className="nc-btn" onClick={onLeave}>
                Arenadan Çık
              </button>
            )}
          </div>
        </div>
      )}

      {/* ─── DESKTOP: ZERO THROW BUTTON — PURE FPS KEY HINT & DODGE SHIELD STATUS ─── */}
      {!isTouch && status !== 'finished' && (
        <div
          style={{
            position: 'fixed',
            bottom: 'calc(24px + var(--nc-safe-bottom))',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 8,
            pointerEvents: 'none',
          }}
        >
          {(isShieldActive || isDodgeBurstActive || dodgeCooldownRatio < 0.99) && (
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '5px 12px',
                borderRadius: 999,
                background: 'rgba(20, 23, 28, 0.88)',
                border: `1px solid ${isDodgeBurstActive ? '#D4A259' : isShieldActive ? '#F4EFE6' : 'rgba(244,239,230,0.22)'}`,
                fontSize: 11.5,
                fontWeight: 700,
                color: isDodgeBurstActive ? '#D4A259' : '#F4EFE6',
              }}
            >
              <Shield size={13} color={isDodgeBurstActive ? '#D4A259' : '#F4EFE6'} />
              <span>
                {isDodgeBurstActive
                  ? 'Kar Kaçışı!'
                  : isShieldActive
                    ? 'Çömelme Kalkanı'
                    : 'Kaçış Hazırlanıyor'}
              </span>
              {dodgeCooldownRatio < 0.99 && (
                <div
                  style={{
                    width: 44,
                    height: 4,
                    borderRadius: 999,
                    background: 'rgba(244,239,230,0.18)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      width: `${dodgeCooldownRatio * 100}%`,
                      height: '100%',
                      background: '#D4A259',
                    }}
                  />
                </div>
              )}
            </div>
          )}

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 11.5,
              color: '#F4EFE6',
              background: 'rgba(20, 23, 28, 0.72)',
              padding: '5px 14px',
              borderRadius: 999,
              border: '1px solid rgba(212, 162, 89, 0.28)',
              backdropFilter: 'blur(6px)',
              letterSpacing: '0.01em',
            }}
          >
            <span>
              <strong style={{ color: '#D4A259' }}>Sol Tık</strong> Basılı Tut &amp; Bırak: At
            </span>
            <span style={{ color: 'rgba(244,239,230,0.3)' }}>·</span>
            <span>
              <strong style={{ color: '#D4A259' }}>Sağ Tık</strong>: Çömel / Kar Kaçışı
            </span>
          </div>
        </div>
      )}

      {/* ─── MOBILE / TOUCH ONLY: MINIMAL FIRE PAD + DODGE SHIELD PAD ─── */}
      {isTouch && status !== 'finished' && (
        <div
          data-sb-ui="true"
          style={{
            position: 'fixed',
            right: 'calc(18px + var(--nc-safe-right))',
            bottom: 'calc(28px + var(--nc-safe-bottom))',
            display: 'flex',
            alignItems: 'flex-end',
            gap: 12,
            pointerEvents: 'auto',
          }}
        >
          <button
            type="button"
            onPointerDown={handleTouchDodgeDown}
            onPointerUp={handleTouchDodgeUp}
            onPointerCancel={handleTouchDodgeUp}
            disabled={isFrozen}
            aria-label="Çömel ve Kar Kaçışı"
            style={{
              touchAction: 'none',
              userSelect: 'none',
              width: 54,
              height: 54,
              borderRadius: '50%',
              border: `1.5px solid ${isShieldActive || isDodgeBurstActive ? '#D4A259' : 'rgba(244,239,230,0.38)'}`,
              background: isShieldActive || isDodgeBurstActive
                ? 'rgba(45, 84, 71, 0.92)'
                : 'rgba(20, 23, 28, 0.84)',
              color: '#F4EFE6',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
              opacity: isFrozen ? 0.45 : dodgeCooldownRatio < 0.99 ? 0.7 : 1,
            }}
          >
            <Shield size={20} color={isDodgeBurstActive ? '#D4A259' : '#F4EFE6'} />
          </button>

          <button
            type="button"
            onPointerDown={handleTouchFireDown}
            onPointerUp={handleTouchFireUp}
            onPointerCancel={handleTouchFireCancel}
            disabled={isFrozen}
            aria-label="Kartopu At (Basılı Tut)"
            style={{
              touchAction: 'none',
              userSelect: 'none',
              width: 78,
              height: 78,
              borderRadius: '50%',
              border: isCharging
                ? `2.5px solid ${ringColor}`
                : isFrozen
                  ? '1.5px solid rgba(221, 235, 246, 0.5)'
                  : '2px solid #D4A259',
              background: isFrozen
                ? 'rgba(28, 33, 40, 0.85)'
                : isCharging
                  ? 'radial-gradient(circle, #C24136 0%, #8E2B23 100%)'
                  : 'radial-gradient(circle, #2D5447 0%, #1C2128 100%)',
              color: '#F4EFE6',
              display: 'inline-flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 3,
              fontSize: 10.5,
              fontWeight: 700,
              boxShadow: isCharging
                ? '0 0 0 5px rgba(212, 162, 89, 0.25), 0 12px 26px rgba(0, 0, 0, 0.5)'
                : '0 10px 24px rgba(0, 0, 0, 0.45)',
              transform: isCharging ? 'scale(0.94)' : 'scale(1)',
              transition: 'transform 90ms ease, background 120ms ease, border-color 120ms ease',
            }}
          >
            <Snowflake size={24} color={isFrozen ? '#DDEBF6' : '#D4A259'} />
            <span>{isCharging ? `${Math.round(clampedCharge * 100)}%` : 'AT'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
