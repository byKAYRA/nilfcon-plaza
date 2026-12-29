import React, { useEffect, useRef, useState } from 'react';
import {
  BOXING_BAG_COMBO_WINDOW_MS,
  BOXING_CLIENT_MOVES,
  type BoxingController,
  type BoxingFighterSnapshot,
  type BoxingHUDState,
  type BoxingPunchType,
} from './BoxingController';

export interface BoxingHUDProps {
  controller: BoxingController;
  /** Optional override to show touch buttons even on desktop previews. */
  forceTouchControls?: boolean;
  /** Optional callback when user closes the boxing/bag overlay completely. */
  onExit?: () => void;
}

const WIN_REASON_TR: Record<string, string> = {
  ko: 'Nakavt (KO)',
  tko: 'Teknik Nakavt (TKO)',
  decision: 'Hakem Kararı',
  forfeit: 'Hükmen Galibiyet',
  draw: 'Beraberlik',
};

const PUNCH_BADGES: {
  id: BoxingPunchType;
  key: string;
  label: string;
  cost: number;
  accent: string;
}[] = [
  { id: 'jab', key: 'J', label: 'Direkt', cost: BOXING_CLIENT_MOVES.jab.staminaCost, accent: '#D4A259' },
  { id: 'cross', key: 'K', label: 'Kroşe', cost: BOXING_CLIENT_MOVES.cross.staminaCost, accent: '#E07A5F' },
  { id: 'uppercut', key: 'L', label: 'Aparkat', cost: BOXING_CLIENT_MOVES.uppercut.staminaCost, accent: '#C24136' },
];

function formatClock(totalSec: number): string {
  const s = Math.max(0, Math.ceil(totalSec));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

function useIsTouchDevice(): boolean {
  const [isTouch, setIsTouch] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(pointer: coarse)').matches ||
      window.innerWidth <= 900
    );
  });

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const update = () => {
      setIsTouch(
        window.matchMedia?.('(pointer: coarse)').matches ||
          window.innerWidth <= 900
      );
    };
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);

  return isTouch;
}

interface CornerCardProps {
  fighter: BoxingFighterSnapshot | null;
  corner: 'red' | 'blue';
  align: 'left' | 'right';
  isMe: boolean;
  roundScore: number;
}

function CornerBarCard({ fighter, corner, align, isMe, roundScore }: CornerCardProps) {
  const isRed = corner === 'red';
  const accent = isRed ? '#C24136' : '#3E6E96';
  const hpPct = fighter ? Math.max(0, Math.min(100, (fighter.hp / fighter.maxHp) * 100)) : 0;
  const stPct = fighter ? Math.max(0, Math.min(100, (fighter.stamina / fighter.maxStamina) * 100)) : 0;

  return (
    <div
      style={{
        flex: 1,
        minWidth: 0,
        maxWidth: 340,
        background: 'rgba(20, 23, 28, 0.90)',
        border: `1px solid ${isMe ? '#D4A259' : 'rgba(244, 239, 230, 0.16)'}`,
        borderRadius: 10,
        padding: '10px 12px',
        boxShadow: '0 8px 24px rgba(0,0,0,0.45)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
        position: 'relative',
        overflow: 'hidden',
      }}
    >
      {/* Corner Brass/Ember Ribbon */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          bottom: 0,
          [align]: 0,
          width: 4,
          background: accent,
        }}
      />

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexDirection: align === 'right' ? 'row-reverse' : 'row',
          gap: 8,
          marginBottom: 6,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            flexDirection: align === 'right' ? 'row-reverse' : 'row',
            minWidth: 0,
          }}
        >
          <span
            style={{
              fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
              fontSize: 10,
              fontWeight: 700,
              letterSpacing: '0.1em',
              padding: '2px 6px',
              borderRadius: 4,
              background: accent,
              color: '#F4EFE6',
              flexShrink: 0,
            }}
          >
            {isRed ? 'KIRMIZI' : 'MAVİ'}
          </span>
          <span
            style={{
              fontFamily: 'var(--nc-font-ui, "Plus Jakarta Sans", sans-serif)',
              fontSize: 14,
              fontWeight: 700,
              color: '#F4EFE6',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {fighter ? fighter.name : 'Arkadaşını Bekle'}
          </span>
          {isMe && (
            <span style={{ fontSize: 10, color: '#D4A259', fontWeight: 700, flexShrink: 0 }}>
              (SEN)
            </span>
          )}
        </div>

        <span
          style={{
            fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
            fontSize: 12,
            fontWeight: 700,
            color: '#D4A259',
            flexShrink: 0,
          }}
        >
          {fighter ? `${Math.round(fighter.hp)}` : '--'}
        </span>
      </div>

      {/* HP Bar */}
      <div
        style={{
          height: 11,
          borderRadius: 999,
          background: 'rgba(244, 239, 230, 0.1)',
          overflow: 'hidden',
          marginBottom: 5,
          border: '1px solid rgba(244, 239, 230, 0.12)',
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${hpPct}%`,
            marginLeft: align === 'right' ? 'auto' : 0,
            background:
              hpPct < 28
                ? '#C24136'
                : isRed
                  ? 'linear-gradient(90deg, #A33229, #D15347)'
                  : 'linear-gradient(90deg, #2F5678, #4C84B3)',
            transition: 'width 140ms ease-out',
          }}
        />
      </div>

      {/* Stamina Bar */}
      <div
        style={{
          height: 6,
          borderRadius: 999,
          background: 'rgba(244, 239, 230, 0.08)',
          overflow: 'hidden',
          marginBottom: 6,
        }}
      >
        <div
          style={{
            height: '100%',
            width: `${stPct}%`,
            marginLeft: align === 'right' ? 'auto' : 0,
            background: fighter && fighter.stamina < 18 ? '#8C4338' : '#D4A259',
            transition: 'width 90ms linear',
          }}
        />
      </div>

      {/* Status Row: Knockdown pips, combo, connection, round points */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexDirection: align === 'right' ? 'row-reverse' : 'row',
          fontSize: 10.5,
          color: '#B3ACA0',
          fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span title="Raund düşüşleri">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                style={{
                  display: 'inline-block',
                  width: 7,
                  height: 7,
                  marginRight: 3,
                  borderRadius: '50%',
                  background:
                    fighter && i < fighter.knockdownsThisRound
                      ? '#C24136'
                      : 'rgba(244,239,230,0.16)',
                  border: '1px solid rgba(244,239,230,0.2)',
                }}
              />
            ))}
          </span>
          {fighter && !fighter.connected && (
            <span style={{ color: '#E07A5F', fontWeight: 700 }}>KOPTU</span>
          )}
          {fighter && fighter.guarding && (
            <span style={{ color: '#F4EFE6', fontWeight: 700 }}>GARD</span>
          )}
          {fighter && fighter.guardBreakSec > 0 && (
            <span style={{ color: '#C24136', fontWeight: 700 }}>SERSEM</span>
          )}
        </div>

        <span>
          {fighter && fighter.comboCount >= 2 ? `×${fighter.comboCount} · ` : ''}
          P:{roundScore}
        </span>
      </div>
    </div>
  );
}

interface TouchRingPadProps {
  onMove: (x: number, z: number) => void;
}

function TouchRingPad({ onMove }: TouchRingPadProps) {
  const padRef = useRef<HTMLDivElement | null>(null);
  const pointerIdRef = useRef<number | null>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });

  const updateFromEvent = (clientX: number, clientY: number) => {
    const el = padRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.36;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(dist, maxR);
    const nx = dist > 0.001 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 0.001 ? (dy / dist) * (clamped / maxR) : 0;
    setKnob({ x: nx * maxR, y: ny * maxR });
    onMove(nx, ny);
  };

  const reset = () => {
    pointerIdRef.current = null;
    setKnob({ x: 0, y: 0 });
    onMove(0, 0);
  };

  return (
    <div
      ref={padRef}
      role="application"
      aria-label="Hareket Kumandası"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId);
        pointerIdRef.current = e.pointerId;
        updateFromEvent(e.clientX, e.clientY);
      }}
      onPointerMove={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        updateFromEvent(e.clientX, e.clientY);
      }}
      onPointerUp={(e) => {
        if (pointerIdRef.current !== e.pointerId) return;
        reset();
      }}
      onPointerCancel={reset}
      style={{
        width: 118,
        height: 118,
        borderRadius: '50%',
        background: 'rgba(20, 23, 28, 0.78)',
        border: '2px solid rgba(212, 162, 89, 0.5)',
        boxShadow: '0 8px 26px rgba(0,0,0,0.48)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        touchAction: 'none',
        userSelect: 'none',
        position: 'relative',
      }}
    >
      <div
        style={{
          width: 48,
          height: 48,
          borderRadius: '50%',
          background: 'rgba(212, 162, 89, 0.28)',
          border: '2px solid #D4A259',
          transform: `translate(${knob.x}px, ${knob.y}px)`,
          transition: pointerIdRef.current === null ? 'transform 120ms ease-out' : 'none',
          pointerEvents: 'none',
        }}
      />
    </div>
  );
}

export const BoxingHUD: React.FC<BoxingHUDProps> = ({
  controller,
  forceTouchControls = false,
  onExit,
}) => {
  const [snap, setSnap] = useState<BoxingHUDState>(() => controller.getSnapshot());
  const isTouch = useIsTouchDevice();
  const showTouch = forceTouchControls || isTouch;

  useEffect(() => {
    return controller.subscribe(setSnap);
  }, [controller]);

  if (snap.activeMode === 'none' && !snap.bagNear) {
    return null;
  }

  const redFighter = snap.fighters[0];
  const blueFighter = snap.fighters[1];
  const myFighter =
    snap.mySeatIndex === 0 ? redFighter : snap.mySeatIndex === 1 ? blueFighter : null;
  const redTotalScore = snap.scorecards.reduce((s, r) => s + r.red, 0);
  const blueTotalScore = snap.scorecards.reduce((s, r) => s + r.blue, 0);
  const isKnockedDownMe =
    snap.phase === 'knockdown' &&
    snap.knockdownTargetId !== null &&
    snap.knockdownTargetId === snap.myPlayerId;

  const flashBg =
    snap.screenFlash === 'hurt' || snap.screenFlash === 'ko'
      ? 'radial-gradient(circle, transparent 42%, rgba(194, 65, 54, 0.42) 100%)'
      : snap.screenFlash === 'hit'
        ? 'radial-gradient(circle, transparent 52%, rgba(212, 162, 89, 0.28) 100%)'
        : snap.screenFlash === 'dodge'
          ? 'radial-gradient(circle, transparent 55%, rgba(45, 84, 71, 0.28) 100%)'
          : snap.screenFlash === 'block'
            ? 'radial-gradient(circle, transparent 55%, rgba(244, 239, 230, 0.22) 100%)'
            : 'none';

  const handleExit = () => {
    if (snap.activeMode === 'ring') controller.leaveRing();
    else controller.stopBagTraining();
    onExit?.();
  };

  // Subtle approach pill when standing near the punching bag outside boxing mode
  if (snap.activeMode === 'none' && snap.bagNear) {
    return (
      <div
        style={{
          position: 'fixed',
          left: '50%',
          bottom: 'calc(84px + env(safe-area-inset-bottom, 0px))',
          transform: 'translateX(-50%)',
          zIndex: 35,
          pointerEvents: 'auto',
          display: 'flex',
          gap: 8,
        }}
      >
        <button
          type="button"
          className="nc-btn nc-btn-primary"
          onClick={() => controller.startBagTraining()}
          style={{
            borderRadius: 999,
            padding: '0 18px',
            minHeight: 42,
            background: '#D4A259',
            color: '#14171C',
            fontWeight: 700,
            boxShadow: '0 10px 26px rgba(0,0,0,0.45)',
          }}
        >
          Kum Torbası Antrenmanı
        </button>
      </div>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 34,
        pointerEvents: 'none',
        fontFamily: 'var(--nc-font-ui, "Plus Jakarta Sans", sans-serif)',
        color: '#F4EFE6',
      }}
    >
      {/* Screen-edge impact vignette */}
      {snap.screenFlash !== 'none' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: flashBg,
            pointerEvents: 'none',
            transition: 'opacity 140ms ease-out',
          }}
        />
      )}

      {/* ─── TOP BROADCAST SCOREBOARD (RING MODE) ─── */}
      {snap.activeMode === 'ring' && (
        <div
          style={{
            position: 'fixed',
            top: isTouch
              ? 'calc(48px + env(safe-area-inset-top, 0px))'
              : 'calc(12px + env(safe-area-inset-top, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            width: isTouch ? 'calc(100vw - 16px)' : 'min(860px, calc(100vw - 180px))',
            display: 'flex',
            alignItems: 'stretch',
            justifyContent: 'center',
            gap: isTouch ? 5 : 8,
            pointerEvents: 'auto',
          }}
        >
          <CornerBarCard
            fighter={redFighter}
            corner="red"
            align="left"
            isMe={snap.mySeatIndex === 0}
            roundScore={redTotalScore}
          />

          {/* Center Brass Round Clock */}
          <div
            style={{
              minWidth: 108,
              background: '#14171C',
              border: '1.5px solid #D4A259',
              borderRadius: 10,
              padding: '6px 10px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 8px 24px rgba(0,0,0,0.5), inset 0 1px 0 rgba(212,162,89,0.22)',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                fontSize: 9.5,
                fontWeight: 700,
                letterSpacing: '0.14em',
                color: '#D4A259',
              }}
            >
              RAUND {snap.round}/{snap.totalRounds}
            </span>
            <span
              style={{
                fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                fontSize: 24,
                fontWeight: 700,
                lineHeight: 1.08,
                color:
                  snap.phase === 'fighting' && snap.roundTimeLeftSec <= 10
                    ? '#C24136'
                    : '#F4EFE6',
              }}
            >
              {snap.phase === 'round_end'
                ? formatClock(snap.restTimeLeftSec)
                : formatClock(snap.roundTimeLeftSec)}
            </span>
            <span
              style={{
                fontSize: 9.5,
                fontWeight: 700,
                color: snap.pausedByDisconnect ? '#E07A5F' : '#B3ACA0',
                letterSpacing: '0.08em',
              }}
            >
              {snap.pausedByDisconnect
                ? 'BEKLEMEDE'
                : snap.phase === 'waiting'
                  ? 'HAZIRLIK'
                  : snap.phase === 'round_end'
                    ? 'MOLA'
                    : snap.phase === 'knockdown'
                      ? 'SAYIM'
                      : snap.phase === 'finished'
                        ? 'BİTTİ'
                        : 'DÖVÜŞ'}
            </span>
          </div>

          <CornerBarCard
            fighter={blueFighter}
            corner="blue"
            align="right"
            isMe={snap.mySeatIndex === 1}
            roundScore={blueTotalScore}
          />
        </div>
      )}

      {/* ─── TOP-RIGHT QUICK EXIT BUTTON ─── */}
      <div
        style={{
          position: 'fixed',
          top: 'calc(12px + env(safe-area-inset-top, 0px))',
          right: 'calc(12px + env(safe-area-inset-right, 0px))',
          pointerEvents: 'auto',
          display: 'flex',
          gap: 6,
          zIndex: 36,
        }}
      >
        {snap.activeMode === 'ring' && snap.phase === 'waiting' && (
          <button
            type="button"
            className="nc-btn nc-btn-sm"
            onClick={() => controller.startBagTraining()}
            style={{ background: '#1C2128', borderColor: 'rgba(212,162,89,0.45)', color: '#D4A259' }}
          >
            Kum Torbası
          </button>
        )}
        <button
          type="button"
          className="nc-btn nc-btn-sm nc-btn-ghost"
          onClick={handleExit}
          style={{ background: 'rgba(20,23,28,0.88)', borderColor: 'rgba(244,239,230,0.2)' }}
        >
          Çıkış
        </button>
      </div>

      {/* ─── SOLO KUM TORBASI ANTRENMANI SCORE PANEL ─── */}
      {snap.activeMode === 'bag' && (
        <div
          style={{
            position: 'fixed',
            top: 'calc(16px + env(safe-area-inset-top, 0px))',
            left: 'calc(16px + env(safe-area-inset-left, 0px))',
            width: 'min(290px, calc(100vw - 32px))',
            background: 'rgba(20, 23, 28, 0.92)',
            border: '1.5px solid #D4A259',
            borderRadius: 12,
            padding: '14px 16px',
            boxShadow: '0 14px 36px rgba(0,0,0,0.52)',
            pointerEvents: 'auto',
            backdropFilter: 'blur(10px)',
            WebkitBackdropFilter: 'blur(10px)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
            <div>
              <div style={{ fontSize: 10, letterSpacing: '0.14em', textTransform: 'uppercase', color: '#D4A259', fontWeight: 700 }}>
                Solo Antrenman · Bot Yok
              </div>
              <h3
                style={{
                  margin: '2px 0 0',
                  fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
                  fontSize: 19,
                  fontWeight: 700,
                  color: '#F4EFE6',
                }}
              >
                Kum Torbası Antrenmanı
              </h3>
            </div>
            <button
              type="button"
              onClick={() => controller.resetBagScore()}
              className="nc-btn nc-btn-sm"
              style={{ fontSize: 11, padding: '0 8px', minHeight: 26 }}
            >
              Sıfırla
            </button>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 8,
              marginBottom: 10,
            }}
          >
            <div style={{ background: '#1C2128', borderRadius: 8, padding: '8px 10px', border: '1px solid rgba(244,239,230,0.1)' }}>
              <div style={{ fontSize: 10, color: '#B3ACA0' }}>SKOR</div>
              <div style={{ fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)', fontSize: 22, fontWeight: 700, color: '#F4EFE6' }}>
                {snap.bag.score}
              </div>
            </div>
            <div style={{ background: '#1C2128', borderRadius: 8, padding: '8px 10px', border: '1px solid rgba(212,162,89,0.28)' }}>
              <div style={{ fontSize: 10, color: '#D4A259' }}>KOMBO</div>
              <div style={{ fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)', fontSize: 22, fontWeight: 700, color: '#D4A259' }}>
                ×{snap.bag.combo}
              </div>
            </div>
          </div>

          {/* Combo decay bar */}
          <div style={{ height: 5, borderRadius: 999, background: 'rgba(244,239,230,0.1)', overflow: 'hidden', marginBottom: 10 }}>
            <div
              style={{
                height: '100%',
                width: `${Math.min(100, (snap.bag.comboRemainingMs / BOXING_BAG_COMBO_WINDOW_MS) * 100)}%`,
                background: snap.bag.combo >= 8 ? '#C24136' : '#D4A259',
                transition: 'width 60ms linear',
              }}
            />
          </div>

          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: 11.5,
              color: '#B3ACA0',
              fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
              marginBottom: snap.bagLeaderboard.length > 0 ? 10 : 0,
            }}
          >
            <span>Vuruş: {snap.bag.hits}</span>
            <span>Maks: ×{snap.bag.maxCombo}</span>
            <span style={{ color: '#D4A259' }}>Rekor: {snap.bag.bestScore}</span>
          </div>

          {snap.bagLeaderboard.length > 0 && (
            <div style={{ borderTop: '1px solid rgba(244,239,230,0.12)', paddingTop: 8 }}>
              <div style={{ fontSize: 10, letterSpacing: '0.12em', color: '#B3ACA0', marginBottom: 5 }}>
                ARKADAŞ SIRALAMASI
              </div>
              {snap.bagLeaderboard.slice(0, 3).map((entry, idx) => (
                <div
                  key={entry.playerId}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    fontSize: 11.5,
                    color: entry.playerId === snap.myPlayerId ? '#D4A259' : '#F4EFE6',
                    fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                    marginBottom: 2,
                  }}
                >
                  <span>
                    {idx + 1}. {entry.name}
                  </span>
                  <span>{entry.bestScore}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ marginTop: 10, display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="nc-btn nc-btn-sm nc-btn-pine"
              onClick={() => controller.joinRing()}
              style={{ flex: 1 }}
            >
              Ringe Çık (1v1)
            </button>
          </div>
        </div>
      )}

      {/* ─── FLOATING CALLOUT BANNER ─── */}
      {snap.calloutText && snap.phase !== 'knockdown' && snap.phase !== 'waiting' && (
        <div
          style={{
            position: 'fixed',
            top: snap.activeMode === 'ring' ? 'calc(114px + env(safe-area-inset-top, 0px))' : 'calc(24px + env(safe-area-inset-top, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            padding: '6px 16px',
            borderRadius: 999,
            background: 'rgba(20, 23, 28, 0.9)',
            border: `1px solid ${
              snap.calloutTone === 'ember'
                ? '#C24136'
                : snap.calloutTone === 'pine'
                  ? '#2D5447'
                  : snap.calloutTone === 'frost'
                    ? '#F4EFE6'
                    : '#D4A259'
            }`,
            fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
            fontSize: 17,
            fontWeight: 700,
            color:
              snap.calloutTone === 'ember'
                ? '#F6B8B2'
                : snap.calloutTone === 'pine'
                  ? '#B7DFCE'
                  : '#F4EFE6',
            boxShadow: '0 8px 22px rgba(0,0,0,0.45)',
            whiteSpace: 'nowrap',
          }}
        >
          {snap.calloutText}
        </div>
      )}

      {/* ─── WAITING FOR FRIEND (ZERO AI BOTS) ─── */}
      {snap.activeMode === 'ring' && snap.phase === 'waiting' && (
        <div
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'min(420px, calc(100vw - 32px))',
            background: 'rgba(20, 23, 28, 0.93)',
            border: '1.5px solid #D4A259',
            borderRadius: 14,
            padding: '22px 24px',
            textAlign: 'center',
            boxShadow: '0 22px 60px rgba(0,0,0,0.6)',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ fontSize: 11, letterSpacing: '0.16em', color: '#D4A259', fontWeight: 700, marginBottom: 4 }}>
            NİLFCON BOKS RİNGİ · 1v1 GERÇEK OYUNCU
          </div>
          <h2
            style={{
              margin: '0 0 8px',
              fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
              fontSize: 28,
              color: '#F4EFE6',
            }}
          >
            Arkadaşını Bekle
          </h2>
          <p style={{ margin: '0 0 16px', fontSize: 13.5, lineHeight: 1.5, color: '#B3ACA0' }}>
            Bu ringde yapay zeka botu yoktur. İkinci bir arkadaşın karşı köşeye çıktığında 3 rauntluk maç otomatik olarak başlar.
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={() => controller.startBagTraining()}
            >
              Kum Torbası Antrenmanı
            </button>
            <button type="button" className="nc-btn" onClick={handleExit}>
              Ringden Ayrıl
            </button>
          </div>
        </div>
      )}

      {/* ─── COUNTDOWN DRAMA ─── */}
      {snap.activeMode === 'ring' && snap.phase === 'countdown' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <div
            style={{
              fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
              fontSize: 'clamp(76px, 16vw, 136px)',
              fontWeight: 700,
              color: '#D4A259',
              lineHeight: 1,
              textShadow: '0 10px 36px rgba(0,0,0,0.75)',
            }}
          >
            {snap.countdownLeftSec > 0 ? snap.countdownLeftSec : 'ZİL!'}
          </div>
          <div style={{ fontSize: 14, fontWeight: 700, letterSpacing: '0.18em', color: '#F4EFE6' }}>
            RAUND {snap.round} HAZIR OL
          </div>
        </div>
      )}

      {/* ─── KO 10-COUNT DRAMA ─── */}
      {snap.activeMode === 'ring' && snap.phase === 'knockdown' && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'radial-gradient(circle, rgba(20,23,28,0.38) 0%, rgba(12,14,18,0.72) 100%)',
            pointerEvents: isKnockedDownMe ? 'auto' : 'none',
          }}
        >
          <div
            style={{
              width: 148,
              height: 148,
              borderRadius: '50%',
              background: '#14171C',
              border: '4px solid #C24136',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: '0 16px 48px rgba(194,65,54,0.45)',
              marginBottom: 16,
            }}
          >
            <span style={{ fontSize: 10, letterSpacing: '0.16em', color: '#D4A259', fontWeight: 700 }}>
              NAKAVT SAYIMI
            </span>
            <span
              style={{
                fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
                fontSize: 72,
                fontWeight: 700,
                lineHeight: 0.95,
                color: '#F4EFE6',
              }}
            >
              {snap.knockdownCount}
            </span>
          </div>

          {isKnockedDownMe && myFighter ? (
            <div style={{ width: 'min(290px, 84vw)', textAlign: 'center' }}>
              <div
                style={{
                  height: 12,
                  borderRadius: 999,
                  background: 'rgba(244,239,230,0.16)',
                  overflow: 'hidden',
                  border: '1px solid #D4A259',
                  marginBottom: 12,
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${myFighter.recoverProgress}%`,
                    background: 'linear-gradient(90deg, #C24136, #D4A259)',
                    transition: 'width 90ms linear',
                  }}
                />
              </div>
              <button
                type="button"
                onPointerDown={() => controller.triggerRecover()}
                className="nc-btn nc-btn-crimson"
                style={{
                  width: '100%',
                  minHeight: 58,
                  fontSize: 17,
                  fontWeight: 700,
                  borderRadius: 12,
                  border: '2px solid #D4A259',
                  touchAction: 'manipulation',
                }}
              >
                Kalkmak İçin Bas! (R)
              </button>
            </div>
          ) : (
            <div
              style={{
                fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
                fontSize: 24,
                fontWeight: 700,
                color: '#F4EFE6',
                textShadow: '0 4px 18px rgba(0,0,0,0.7)',
              }}
            >
              Rakip Yerde!
            </div>
          )}
        </div>
      )}

      {/* ─── MATCH FINISHED / SCORECARD ─── */}
      {snap.activeMode === 'ring' && snap.phase === 'finished' && (
        <div
          style={{
            position: 'fixed',
            top: '50%',
            left: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'min(420px, calc(100vw - 32px))',
            background: 'rgba(20, 23, 28, 0.95)',
            border: '2px solid #D4A259',
            borderRadius: 14,
            padding: '22px 24px',
            textAlign: 'center',
            boxShadow: '0 24px 64px rgba(0,0,0,0.68)',
            pointerEvents: 'auto',
          }}
        >
          <div style={{ fontSize: 11, letterSpacing: '0.16em', color: '#D4A259', fontWeight: 700, marginBottom: 4 }}>
            {snap.winReason ? WIN_REASON_TR[snap.winReason] ?? 'MAÇ SONUCU' : 'MAÇ SONUCU'}
          </div>
          <h2
            style={{
              margin: '0 0 12px',
              fontFamily: 'var(--nc-font-display, "Fraunces", serif)',
              fontSize: 30,
              color: '#F4EFE6',
            }}
          >
            {snap.winnerName ? `${snap.winnerName} Kazandı!` : 'Beraberlik!'}
          </h2>

          {snap.scorecards.length > 0 && (
            <div
              style={{
                background: '#1C2128',
                borderRadius: 8,
                padding: '10px 12px',
                marginBottom: 16,
                border: '1px solid rgba(244,239,230,0.1)',
                fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                fontSize: 12,
              }}
            >
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', color: '#B3ACA0', marginBottom: 4 }}>
                <span>RAUND</span>
                <span style={{ color: '#E07A5F' }}>KIRMIZI</span>
                <span style={{ color: '#7FAED6' }}>MAVİ</span>
              </div>
              {snap.scorecards.map((sc) => (
                <div key={sc.round} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', padding: '2px 0' }}>
                  <span>R{sc.round}</span>
                  <span>{sc.red}</span>
                  <span>{sc.blue}</span>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'flex', gap: 8, justifyContent: 'center' }}>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={() => controller.requestRematch()}
              disabled={Boolean(myFighter?.readyForRematch)}
            >
              {myFighter?.readyForRematch ? 'Rakip Bekleniyor...' : 'Rövanş'}
            </button>
            <button type="button" className="nc-btn" onClick={handleExit}>
              Çıkış
            </button>
          </div>
        </div>
      )}

      {/* ─── DESKTOP PUNCH KEY BADGES ─── */}
      {!showTouch && (
        <div
          style={{
            position: 'fixed',
            bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '7px 10px',
            borderRadius: 12,
            background: 'rgba(20, 23, 28, 0.88)',
            border: '1px solid rgba(212, 162, 89, 0.36)',
            boxShadow: '0 10px 28px rgba(0,0,0,0.48)',
            pointerEvents: 'auto',
          }}
        >
          {PUNCH_BADGES.map((b) => {
            const cd = snap.localCooldowns[b.id];
            const lowStamina = myFighter ? myFighter.stamina < b.cost : false;
            return (
              <button
                key={b.id}
                type="button"
                onClick={() => controller.triggerPunch(b.id)}
                disabled={lowStamina}
                style={{
                  position: 'relative',
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  minHeight: 38,
                  padding: '0 11px',
                  borderRadius: 8,
                  border: `1px solid ${lowStamina ? 'rgba(244,239,230,0.12)' : b.accent}`,
                  background: '#1C2128',
                  color: '#F4EFE6',
                  cursor: lowStamina ? 'not-allowed' : 'pointer',
                  opacity: lowStamina ? 0.5 : 1,
                }}
              >
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: `${cd * 100}%`,
                    background: 'rgba(20, 23, 28, 0.65)',
                    pointerEvents: 'none',
                  }}
                />
                <span
                  style={{
                    position: 'relative',
                    fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                    fontSize: 11,
                    fontWeight: 700,
                    padding: '2px 6px',
                    borderRadius: 4,
                    background: b.accent,
                    color: '#14171C',
                  }}
                >
                  {b.key}
                </span>
                <span style={{ position: 'relative', fontSize: 12.5, fontWeight: 600 }}>
                  {b.label}
                </span>
              </button>
            );
          })}

          <div style={{ width: 1, height: 24, background: 'rgba(244,239,230,0.14)' }} />

          <button
            type="button"
            onPointerDown={() => controller.setGuard(true)}
            onPointerUp={() => controller.setGuard(false)}
            onPointerLeave={() => controller.setGuard(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minHeight: 38,
              padding: '0 11px',
              borderRadius: 8,
              border: `1px solid ${snap.guardActive ? '#D4A259' : 'rgba(244,239,230,0.22)'}`,
              background: snap.guardActive ? 'rgba(212,162,89,0.22)' : '#1C2128',
              color: '#F4EFE6',
              cursor: 'pointer',
            }}
          >
            <span
              style={{
                fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                fontSize: 10.5,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 4,
                background: '#2D5447',
                color: '#F4EFE6',
              }}
            >
              Shift
            </span>
            <span style={{ fontSize: 12.5, fontWeight: 600 }}>Gard</span>
          </button>

          <button
            type="button"
            onClick={() => controller.triggerDodge()}
            style={{
              position: 'relative',
              overflow: 'hidden',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              minHeight: 38,
              padding: '0 11px',
              borderRadius: 8,
              border: '1px solid rgba(244,239,230,0.22)',
              background: '#1C2128',
              color: '#F4EFE6',
              cursor: 'pointer',
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: 0,
                width: `${snap.localCooldowns.dodge * 100}%`,
                background: 'rgba(20, 23, 28, 0.65)',
                pointerEvents: 'none',
              }}
            />
            <span
              style={{
                position: 'relative',
                fontFamily: 'var(--nc-font-mono, "JetBrains Mono", monospace)',
                fontSize: 10.5,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 4,
                background: '#F4EFE6',
                color: '#14171C',
              }}
            >
              Space
            </span>
            <span style={{ position: 'relative', fontSize: 12.5, fontWeight: 600 }}>Kaç</span>
          </button>
        </div>
      )}

      {/* ─── ERGONOMIC MOBILE / PHONE TOUCH CONTROLS ─── */}
      {showTouch && (
        <>
          {/* Left Thumb Virtual Ring Movement Pad */}
          {snap.activeMode === 'ring' && (
            <div
              style={{
                position: 'fixed',
                left: 'calc(18px + env(safe-area-inset-left, 0px))',
                bottom: 'calc(20px + env(safe-area-inset-bottom, 0px))',
                pointerEvents: 'auto',
              }}
            >
              <TouchRingPad onMove={(x, z) => controller.setMobileMove(x, z)} />
            </div>
          )}

          {/* Right Thumb Boxing Action Cluster (Large >= 56px Tap Targets) */}
          <div
            style={{
              position: 'fixed',
              right: 'calc(16px + env(safe-area-inset-right, 0px))',
              bottom: 'calc(18px + env(safe-area-inset-bottom, 0px))',
              display: 'grid',
              gridTemplateColumns: 'repeat(3, 62px)',
              gridTemplateRows: '62px 62px',
              gap: 10,
              pointerEvents: 'auto',
              touchAction: 'none',
              userSelect: 'none',
            }}
          >
            {/* Row 1: Gard / Kaç / Aparkat */}
            <button
              type="button"
              onPointerDown={() => controller.setGuard(true)}
              onPointerUp={() => controller.setGuard(false)}
              onPointerCancel={() => controller.setGuard(false)}
              onPointerLeave={() => controller.setGuard(false)}
              style={{
                borderRadius: 14,
                border: `2px solid ${snap.guardActive ? '#D4A259' : 'rgba(244,239,230,0.28)'}`,
                background: snap.guardActive ? 'rgba(45,84,71,0.92)' : 'rgba(28,33,40,0.88)',
                color: '#F4EFE6',
                fontWeight: 700,
                fontSize: 12,
                boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
              }}
            >
              Gard
            </button>

            <button
              type="button"
              onPointerDown={() => controller.triggerDodge()}
              style={{
                borderRadius: 14,
                border: '2px solid rgba(244,239,230,0.28)',
                background: 'rgba(28,33,40,0.88)',
                color: '#F4EFE6',
                fontWeight: 700,
                fontSize: 12,
                boxShadow: '0 8px 20px rgba(0,0,0,0.45)',
              }}
            >
              Kaç
            </button>

            <button
              type="button"
              onPointerDown={() => controller.triggerPunch('uppercut')}
              style={{
                position: 'relative',
                overflow: 'hidden',
                borderRadius: '50%',
                border: '2px solid #D4A259',
                background: '#C24136',
                color: '#F4EFE6',
                fontWeight: 800,
                fontSize: 11.5,
                boxShadow: '0 10px 24px rgba(194,65,54,0.45)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  height: `${snap.localCooldowns.uppercut * 100}%`,
                  background: 'rgba(20,23,28,0.62)',
                  pointerEvents: 'none',
                }}
              />
              <span style={{ position: 'relative' }}>Aparkat</span>
            </button>

            {/* Row 2: Direkt (span 1.5 feel via wider button) + Kroşe */}
            <button
              type="button"
              onPointerDown={() => controller.triggerPunch('jab')}
              style={{
                gridColumn: '1 / span 2',
                position: 'relative',
                overflow: 'hidden',
                borderRadius: 16,
                border: '2px solid #E5BE7E',
                background: '#D4A259',
                color: '#14171C',
                fontWeight: 800,
                fontSize: 15,
                boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: `${snap.localCooldowns.jab * 100}%`,
                  background: 'rgba(20,23,28,0.48)',
                  pointerEvents: 'none',
                }}
              />
              <span style={{ position: 'relative' }}>Direkt</span>
            </button>

            <button
              type="button"
              onPointerDown={() => controller.triggerPunch('cross')}
              style={{
                position: 'relative',
                overflow: 'hidden',
                borderRadius: '50%',
                border: '2px solid #D4A259',
                background: '#8E352B',
                color: '#F4EFE6',
                fontWeight: 800,
                fontSize: 12.5,
                boxShadow: '0 10px 24px rgba(0,0,0,0.45)',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  height: `${snap.localCooldowns.cross * 100}%`,
                  background: 'rgba(20,23,28,0.62)',
                  pointerEvents: 'none',
                }}
              />
              <span style={{ position: 'relative' }}>Kroşe</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default BoxingHUD;
