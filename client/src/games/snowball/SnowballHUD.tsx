import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Flame,
  LogOut,
  Play,
  RotateCcw,
  Snowflake,
  Target,
  Users,
} from 'lucide-react';
import { useGameStore } from '@/store/useGameStore';
import type { SnowballServerState } from './SnowballController';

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
  onChargeStart: () => void;
  onChargeRelease: () => void;
  onChargeCancel?: () => void;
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

const SNOW_ARC_RADIUS = 58;
const SNOW_ARC_LEN = Math.PI * SNOW_ARC_RADIUS;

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
  onChargeStart,
  onChargeRelease,
  onChargeCancel,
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
  const buttonPointerId = useRef<number | null>(null);

  const frozenUntilMs = state?.myFrozenUntilMs ?? 0;
  const isFrozen = frozenUntilMs > nowMs;

  useEffect(() => {
    if (frozenUntilMs <= Date.now()) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 60);
    return () => window.clearInterval(id);
  }, [frozenUntilMs]);

  useEffect(() => {
    if (frozenUntilMs > Date.now()) {
      setNowMs(Date.now());
    }
  }, [frozenUntilMs]);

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
  const myTeam = state?.myTeam ?? players.find((p) => p.playerId === effectivePlayerId)?.team ?? null;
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

  const arcColor =
    clampedCharge < 0.65 ? '#D4A259' : '#C24136';

  const handlePressDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isFrozen || clampedCooldown < 0.95) return;
    if (buttonPointerId.current !== null) return;
    buttonPointerId.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChargeStart();
  };

  const handlePressUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (buttonPointerId.current !== e.pointerId) return;
    buttonPointerId.current = null;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(18);
    }
    onChargeRelease();
  };

  const handlePressCancel = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (buttonPointerId.current !== e.pointerId) return;
    buttonPointerId.current = null;
    onChargeCancel?.();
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

      {/* ─── SUBTLE CENTER AIM DOT ─── */}
      {!isFrozen && (
        <div
          aria-hidden="true"
          style={{
            position: 'fixed',
            top: '48%',
            left: '50%',
            width: isCharging ? 18 : 8,
            height: isCharging ? 18 : 8,
            transform: 'translate(-50%, -50%)',
            borderRadius: '50%',
            border: isCharging ? `2px solid ${arcColor}` : '1.5px solid rgba(244,239,230,0.75)',
            background: isCharging ? 'rgba(212,162,89,0.2)' : 'rgba(212,162,89,0.55)',
            transition: 'width 100ms ease, height 100ms ease, border-color 100ms ease',
            boxShadow: '0 0 8px rgba(20, 23, 28, 0.7)',
          }}
        />
      )}

      {/* ─── TOP CENTER: TIMER, MODE & TEAM SCORE ─── */}
      <div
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

      {/* ─── BOTTOM CENTER: CHARGE ARC INDICATOR + THROW BUTTON ─── */}
      <div
        style={{
          position: 'fixed',
          bottom: isTouch
            ? 'calc(18px + var(--nc-safe-bottom))'
            : 'calc(76px + var(--nc-safe-bottom))',
          left: '50%',
          transform: 'translateX(-50%)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 6,
          pointerEvents: 'none',
        }}
      >
        {/* Clean SVG Charge Arc */}
        <svg
          width="148"
          height="78"
          viewBox="0 0 148 78"
          aria-hidden="true"
          style={{
            overflow: 'visible',
            opacity: isCharging || clampedCooldown < 0.99 ? 1 : 0.72,
            transition: 'opacity 140ms ease',
          }}
        >
          {/* Background track */}
          <path
            d={`M ${74 - SNOW_ARC_RADIUS} 70 A ${SNOW_ARC_RADIUS} ${SNOW_ARC_RADIUS} 0 0 1 ${74 + SNOW_ARC_RADIUS} 70`}
            fill="none"
            stroke="rgba(244, 239, 230, 0.16)"
            strokeWidth="8"
            strokeLinecap="round"
          />
          {/* Charge fill */}
          <path
            d={`M ${74 - SNOW_ARC_RADIUS} 70 A ${SNOW_ARC_RADIUS} ${SNOW_ARC_RADIUS} 0 0 1 ${74 + SNOW_ARC_RADIUS} 70`}
            fill="none"
            stroke={isFrozen ? '#DDEBF6' : isCharging ? arcColor : '#2D5447'}
            strokeWidth="8"
            strokeLinecap="round"
            strokeDasharray={SNOW_ARC_LEN}
            strokeDashoffset={
              isCharging
                ? SNOW_ARC_LEN * (1 - clampedCharge)
                : SNOW_ARC_LEN * (1 - clampedCooldown)
            }
          />
          <text
            x="74"
            y="62"
            textAnchor="middle"
            fill={isFrozen ? '#DDEBF6' : '#F4EFE6'}
            style={{
              fontFamily: 'var(--nc-font-mono)',
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            {isFrozen
              ? `${freezeRemainingSec.toFixed(1)}s`
              : isCharging
              ? `${Math.round(clampedCharge * 100)}%`
              : isReady
              ? 'HAZIR'
              : `${Math.round(clampedCooldown * 100)}%`}
          </text>
        </svg>

        {/* Mobile / Universal Press-and-Hold Throw Button */}
        <button
          type="button"
          onPointerDown={handlePressDown}
          onPointerUp={handlePressUp}
          onPointerCancel={handlePressCancel}
          disabled={isFrozen}
          aria-label="Kartopu At (Basılı Tut)"
          style={{
            pointerEvents: 'auto',
            touchAction: 'none',
            userSelect: 'none',
            minWidth: isTouch ? 210 : 188,
            minHeight: isTouch ? 68 : 48,
            padding: isTouch ? '14px 22px' : '10px 18px',
            borderRadius: 999,
            border: isCharging
              ? `2px solid ${arcColor}`
              : isFrozen
              ? '1.5px solid rgba(221, 235, 246, 0.5)'
              : '1.5px solid #D4A259',
            background: isFrozen
              ? 'rgba(28, 33, 40, 0.85)'
              : isCharging
              ? 'linear-gradient(135deg, #C24136 0%, #8E2B23 100%)'
              : 'linear-gradient(135deg, #1C2128 0%, #2D5447 100%)',
            color: '#F4EFE6',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            fontSize: isTouch ? 15 : 13.5,
            fontWeight: 700,
            boxShadow: isCharging
              ? '0 0 0 4px rgba(212, 162, 89, 0.25), 0 12px 26px rgba(0, 0, 0, 0.5)'
              : '0 10px 24px rgba(0, 0, 0, 0.45)',
            transform: isCharging ? 'scale(0.97)' : 'scale(1)',
            transition: 'transform 90ms ease, background 120ms ease, border-color 120ms ease',
            cursor: isFrozen ? 'not-allowed' : 'pointer',
          }}
        >
          <Snowflake size={isTouch ? 22 : 18} color={isFrozen ? '#DDEBF6' : '#D4A259'} />
          <span>
            {isFrozen
              ? 'Donmuş Durumda'
              : isCharging
              ? 'Bırak ve Fırlat!'
              : 'Kartopu At (Basılı Tut)'}
          </span>
        </button>

        {!isTouch && (
          <div
            style={{
              fontSize: 11,
              color: '#F4EFE6',
              background: 'rgba(20, 23, 28, 0.72)',
              padding: '3px 10px',
              borderRadius: 999,
              border: '1px solid rgba(244, 239, 230, 0.14)',
            }}
          >
            Sol Tık / F Basılı Tut · Güç Ayarla · Bırak
          </div>
        )}
      </div>
    </div>
  );
};
