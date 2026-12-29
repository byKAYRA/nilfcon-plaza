import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CloudFog,
  Disc3,
  Lock,
  Pause,
  Play,
  Radio,
  RotateCcw,
  Sparkles,
  Unlock,
  Volume2,
  X,
  Zap,
} from 'lucide-react';
import type { DJState } from '@nilfcon/shared';
import type { SoundEngine } from '@/audio/SoundEngine';
import type { NetworkClient } from '@/network/NetworkClient';
import { useGameStore } from '@/store/useGameStore';

export interface DJBoothPanelProps {
  isOpen?: boolean;
  network?: NetworkClient | null;
  soundEngine?: SoundEngine | null;
  onClose?: () => void;
  onPadTriggered?: (padIndex: number) => void;
}

interface DjSetPreset {
  id: string;
  label: string;
  subtitle: string;
  bpm: number;
  accent: string;
}

const DJ_SETS: readonly DjSetPreset[] = [
  {
    id: 'nilfcon_synthwave',
    label: 'NilfCon Synthwave',
    subtitle: 'Analog Gece',
    bpm: 118,
    accent: '#D4A259',
  },
  {
    id: 'winter_lofi',
    label: 'Kış Lo-Fi',
    subtitle: 'Sıcak Plak',
    bpm: 85,
    accent: '#4C8E78',
  },
  {
    id: 'bosphorus_disco',
    label: 'Boğaz Retro Disco',
    subtitle: 'Hicaz Groove',
    bpm: 124,
    accent: '#E07A5F',
  },
  {
    id: 'midnight_techno',
    label: 'Gece Yarısı Techno',
    subtitle: 'Derin Bas',
    bpm: 132,
    accent: '#C24136',
  },
];

interface PadDef {
  index: number;
  label: string;
  short: string;
  keyHint: string;
  group: 'drum' | 'bass' | 'chord' | 'fx';
}

const SAMPLER_PADS: readonly PadDef[] = [
  { index: 0, label: 'Kick', short: 'KCK', keyHint: 'Q', group: 'drum' },
  { index: 1, label: 'Snare', short: 'SNR', keyHint: 'W', group: 'drum' },
  { index: 2, label: 'Hi-Hat', short: 'HAT', keyHint: 'E', group: 'drum' },
  { index: 3, label: 'Açık Hat', short: 'OH', keyHint: 'R', group: 'drum' },
  { index: 4, label: 'Clap', short: 'CLP', keyHint: 'A', group: 'drum' },
  { index: 5, label: 'Darbuka Tek', short: 'TEK', keyHint: 'S', group: 'drum' },
  { index: 6, label: 'Sub Drop', short: 'SUB', keyHint: 'D', group: 'bass' },
  { index: 7, label: 'Bass', short: 'BAS', keyHint: 'F', group: 'bass' },
  { index: 8, label: 'Pad Akor', short: 'PAD', keyHint: 'Z', group: 'chord' },
  { index: 9, label: 'Stab', short: 'STB', keyHint: 'X', group: 'chord' },
  { index: 10, label: 'Darbuka Dum', short: 'DUM', keyHint: 'C', group: 'bass' },
  { index: 11, label: 'Chime / Zil', short: 'CHM', keyHint: 'V', group: 'chord' },
  { index: 12, label: 'Airhorn', short: 'HRN', keyHint: '1', group: 'fx' },
  { index: 13, label: 'Laser', short: 'LSR', keyHint: '2', group: 'fx' },
  { index: 14, label: 'Riser', short: 'RSR', keyHint: '3', group: 'fx' },
  { index: 15, label: 'Efekt Burst', short: 'SFX', keyHint: '4', group: 'fx' },
];

const PAD_GROUP_COLORS: Record<PadDef['group'], string> = {
  drum: '#D4A259',
  bass: '#2D5447',
  chord: '#8E6B47',
  fx: '#C24136',
};

const KEY_TO_PAD: Record<string, number> = Object.fromEntries(
  SAMPLER_PADS.map((p) => [p.keyHint.toLowerCase(), p.index])
);

function formatHz(hz: number): string {
  if (hz >= 1000) return `${(hz / 1000).toFixed(1)} kHz`;
  return `${Math.round(hz)} Hz`;
}

// ─── Rotary Filter Knob (Supports mouse/touch vertical drag!) ─────────────

interface FilterKnobProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  accent: string;
  disabled: boolean;
  onChange: (val: number) => void;
}

const FilterKnob: React.FC<FilterKnobProps> = ({
  label,
  value,
  min,
  max,
  step = 10,
  display,
  accent,
  disabled,
  onChange,
}) => {
  const dragRef = useRef<{ startY: number; startVal: number } | null>(null);
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const angleDeg = -135 + ratio * 270;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = { startY: e.clientY, startVal: value };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current || disabled) return;
    const dy = dragRef.current.startY - e.clientY;
    const next = Math.max(min, Math.min(max, dragRef.current.startVal + (dy / 120) * (max - min)));
    onChange(Math.round(next / step) * step);
  };

  const handlePointerUp = () => {
    dragRef.current = null;
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, flex: '1 1 130px' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          role="slider"
          aria-label={label}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={Math.round(value)}
          style={{
            position: 'relative',
            width: 48,
            height: 48,
            flexShrink: 0,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 32% 30%, #2B323C, #12151A)',
            border: `2px solid ${disabled ? 'rgba(244,239,230,0.16)' : accent}`,
            boxShadow: 'inset 0 2px 6px rgba(0,0,0,0.6), 0 4px 10px rgba(0,0,0,0.4)',
            cursor: disabled ? 'not-allowed' : 'ns-resize',
            touchAction: 'none',
            opacity: disabled ? 0.55 : 1,
          }}
        >
          <div
            style={{
              position: 'absolute',
              inset: 0,
              transform: `rotate(${angleDeg}deg)`,
              transition: dragRef.current ? 'none' : 'transform 60ms linear',
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 5,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 3,
                height: 12,
                borderRadius: 2,
                background: accent,
              }}
            />
          </div>
        </div>

        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#B3ACA0', letterSpacing: '0.06em' }}>
            {label}
          </div>
          <div className="nc-mono" style={{ fontSize: 13.5, fontWeight: 700, color: '#F4EFE6' }}>
            {display}
          </div>
        </div>
      </div>

      <input
        type="range"
        className="nc-range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(Number(e.target.value))}
        style={
          {
            '--attr-min': min,
            '--attr-max': max,
            '--control-value': value,
            '--slider-fill-color': accent,
          } as React.CSSProperties
        }
      />
    </div>
  );
};

// ─── Main DJ Booth Console ─────────────────────────────────────────────────

export const DJBoothPanel: React.FC<DJBoothPanelProps> = ({
  isOpen: isOpenProp,
  network = null,
  soundEngine = null,
  onClose,
  onPadTriggered,
}) => {
  const storeOpen = useGameStore((s) => s.isDjPanelOpen);
  const setStoreOpen = useGameStore((s) => s.setIsDjPanelOpen);
  const djState = useGameStore((s) => s.djState);
  const setDjState = useGameStore((s) => s.setDjState);
  const playerId = useGameStore((s) => s.playerId);

  const open = isOpenProp !== undefined ? isOpenProp : storeOpen;

  const [activePads, setActivePads] = useState<Record<number, number>>({});
  const [wheelAngle, setWheelAngle] = useState(0);
  const [isScratching, setIsScratching] = useState(false);

  const wheelRef = useRef<HTMLDivElement | null>(null);
  const wheelDragRef = useRef<{ lastAngle: number; accum: number; lastSoundMs: number } | null>(null);
  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastPatchSendMsRef = useRef<Record<string, number>>({});
  const beatRef = useRef(0);

  const isMyBooth = Boolean(playerId && djState.activeDjId === playerId);
  const isTakenByOther = Boolean(djState.activeDjId && djState.activeDjId !== playerId);
  const canControl = isMyBooth;

  const handleClose = useCallback(() => {
    if (onClose) {
      onClose();
    } else {
      setStoreOpen(false);
    }
  }, [onClose, setStoreOpen]);

  // Optimistic local state + server dj_update broadcast
  const emitPatch = useCallback(
    (
      patch: Partial<Omit<DJState, 'activeDjId' | 'activeDjName' | 'updatedAt'>>,
      throttleKey?: string
    ) => {
      if (!canControl) return;
      soundEngine?.unlock().catch(() => {});
      const next: DJState = { ...djState, ...patch, updatedAt: Date.now() };
      setDjState(next);
      soundEngine?.applyDjState(next);

      if (network) {
        const now = performance.now();
        if (throttleKey) {
          const prev = lastPatchSendMsRef.current[throttleKey] ?? 0;
          if (now - prev < 40) return;
          lastPatchSendMsRef.current[throttleKey] = now;
        }
        network.send({ type: 'dj_update', patch });
      }
    },
    [canControl, djState, network, setDjState, soundEngine]
  );

  const flashPad = useCallback((padIndex: number) => {
    setActivePads((prev) => ({ ...prev, [padIndex]: Date.now() }));
    window.setTimeout(() => {
      setActivePads((prev) => {
        const next = { ...prev };
        delete next[padIndex];
        return next;
      });
    }, 170);
  }, []);

  const triggerPad = useCallback(
    (padIndex: number) => {
      if (!canControl) return;
      soundEngine?.unlock().catch(() => {});
      soundEngine?.triggerDjPad(padIndex);
      onPadTriggered?.(padIndex);
      flashPad(padIndex);
      network?.send({ type: 'dj_pad', padIndex });
    },
    [canControl, flashPad, network, onPadTriggered, soundEngine]
  );

  // Listen for remote dj_pad visual ripple while panel is open
  useEffect(() => {
    if (!open || !network) return;
    const unsub = network.on('dj_pad', (msg) => {
      flashPad(msg.padIndex);
    });
    return unsub;
  }, [open, network, flashPad]);

  // Keyboard shortcuts for all 16 sampler pads + Esc to close
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        handleClose();
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.repeat) return;

      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        if (canControl) emitPatch({ isPlaying: !djState.isPlaying });
        return;
      }
      const padIdx = KEY_TO_PAD[k];
      if (padIdx !== undefined && canControl) {
        e.preventDefault();
        triggerPad(padIdx);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, handleClose, canControl, triggerPad, emitPatch, djState.isPlaying]);

  // Live Mini Spectrum + Turntable spin animation
  useEffect(() => {
    if (!open) return;
    let rafId = 0;
    let last = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      if (djState.isPlaying && !isScratching) {
        const rpmSpeed = (djState.bpm / 118) * 140;
        setWheelAngle((a) => (a + rpmSpeed * dt) % 360);
        beatRef.current += dt * (djState.bpm / 60);
      }

      const canvas = spectrumCanvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const W = canvas.width;
          const H = canvas.height;
          ctx.clearRect(0, 0, W, H);
          const count = 20;
          const bands = soundEngine?.getFrequencyBands(count) ?? [];
          const hasAudio = bands.some((v) => v > 0.02);
          const gap = 3;
          const bw = (W - gap * (count - 1)) / count;

          for (let i = 0; i < count; i++) {
            const val = hasAudio
              ? bands[i]
              : djState.isPlaying
              ? 0.18 + Math.abs(Math.sin(beatRef.current * Math.PI + i * 0.42)) * 0.52
              : 0.08;
            const bh = Math.max(3, val * (H - 4));
            const x = i * (bw + gap);
            const col = i < 6 ? '#D4A259' : i < 13 ? '#4C8E78' : '#C24136';
            ctx.fillStyle = col;
            ctx.fillRect(x, H - bh, bw, bh);
          }
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, [open, djState.isPlaying, djState.bpm, isScratching, soundEngine]);

  if (!open) return null;

  const handleClaimToggle = () => {
    soundEngine?.unlock().catch(() => {});
    if (isMyBooth) {
      network?.send({ type: 'dj_release' });
    } else {
      network?.send({ type: 'dj_claim' });
    }
  };

  // Interactive Scratch Wheel pointer handlers
  const getWheelAngleFromEvent = (clientX: number, clientY: number): number => {
    const el = wheelRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return Math.atan2(clientY - cy, clientX - cx) * (180 / Math.PI);
  };

  const handleWheelDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!canControl) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsScratching(true);
    wheelDragRef.current = {
      lastAngle: getWheelAngleFromEvent(e.clientX, e.clientY),
      accum: 0,
      lastSoundMs: 0,
    };
  };

  const handleWheelMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const wd = wheelDragRef.current;
    if (!wd || !canControl) return;
    const ang = getWheelAngleFromEvent(e.clientX, e.clientY);
    let delta = ang - wd.lastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;
    wd.lastAngle = ang;
    wd.accum += Math.abs(delta);
    setWheelAngle((prev) => (prev + delta) % 360);

    const now = performance.now();
    if (wd.accum > 24 && now - wd.lastSoundMs > 75) {
      wd.accum = 0;
      wd.lastSoundMs = now;
      // Subtle vinyl scratch feedback via filter wobble + noise burst pad
      const sweep = 900 + Math.min(12000, Math.abs(delta) * 420);
      emitPatch({ lowPassHz: Math.round(sweep) }, 'scratch_lp');
      soundEngine?.triggerDjPad(2); // crisp high-cut tick
      onPadTriggered?.(2);
    }
  };

  const handleWheelUp = () => {
    if (!wheelDragRef.current) return;
    wheelDragRef.current = null;
    setIsScratching(false);
    // Return filter smoothly to open position after scratch
    if (canControl) {
      emitPatch({ lowPassHz: 18000 });
    }
  };

  const clampedBpm = Math.max(85, Math.min(155, Math.round(djState.bpm || 118)));

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleClose();
      }}
    >
      <div
        className="nc-modal nc-scroll"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nc-dj-title"
        style={{
          width: 'min(920px, 100%)',
          maxHeight: 'min(92dvh, 840px)',
          background: '#14171C',
          border: '1px solid rgba(212, 162, 89, 0.52)',
        }}
      >
        {/* Header */}
        <div className="nc-modal-header" style={{ flexWrap: 'wrap', gap: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div
              style={{
                width: 40,
                height: 40,
                borderRadius: 10,
                background: 'rgba(212,162,89,0.16)',
                border: '1px solid rgba(212,162,89,0.45)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#D4A259',
              }}
            >
              <Radio size={20} />
            </div>
            <div>
              <div className="nc-eyebrow" style={{ fontSize: 10 }}>
                NilfCon Sahne Ses Sistemi
              </div>
              <h2 id="nc-dj-title" className="nc-modal-title" style={{ fontSize: 20 }}>
                NilfCon Canlı DJ Konsolu
              </h2>
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginLeft: 'auto', flexWrap: 'wrap' }}>
            {/* Status Badge */}
            <div className="nc-badge" style={{ gap: 6 }}>
              {isMyBooth ? (
                <>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#4CA97D' }} />
                  <span>Kabin Sende</span>
                </>
              ) : isTakenByOther ? (
                <>
                  <Lock size={13} color="#C24136" />
                  <span>DJ: {djState.activeDjName}</span>
                </>
              ) : (
                <>
                  <Unlock size={13} color="#D4A259" />
                  <span>Kabin Boş</span>
                </>
              )}
            </div>

            <button
              type="button"
              className={`nc-btn ${isMyBooth ? 'nc-btn-crimson' : 'nc-btn-primary'}`}
              onClick={handleClaimToggle}
              disabled={isTakenByOther}
              style={{ minHeight: 38 }}
            >
              {isMyBooth ? 'Kabini Bırak' : 'Kabini Devral'}
            </button>

            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="DJ konsolunu kapat"
              onClick={handleClose}
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div
          className="nc-modal-body nc-scroll"
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {!canControl && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 8,
                background: 'rgba(212,162,89,0.1)',
                border: '1px solid rgba(212,162,89,0.34)',
                fontSize: 12.5,
                color: '#E8C27A',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Sparkles size={15} />
              <span>
                {isTakenByOther
                  ? `Şu anda ${djState.activeDjName} çalıyor. Kontrolleri devralmak için bırakmasını bekle.`
                  : 'Müzik setini, BPM’i ve 16 pad sampler’ı yönetmek için “Kabini Devral” düğmesine bas.'}
              </span>
            </div>
          )}

          {/* Top Deck: 4 Procedural Sets + Transport & Mini Spectrum */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))',
              gap: 8,
            }}
          >
            {DJ_SETS.map((set) => {
              const selected = djState.trackId === set.id;
              return (
                <button
                  key={set.id}
                  type="button"
                  disabled={!canControl}
                  onClick={() => emitPatch({ trackId: set.id, bpm: set.bpm, isPlaying: true })}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    gap: 2,
                    padding: '10px 12px',
                    borderRadius: 10,
                    background: selected ? 'rgba(212,162,89,0.16)' : '#1C2128',
                    border: `1px solid ${selected ? set.accent : 'rgba(244,239,230,0.12)'}`,
                    textAlign: 'left',
                    cursor: canControl ? 'pointer' : 'not-allowed',
                    opacity: canControl || selected ? 1 : 0.65,
                    transition: 'border-color 140ms ease, background 140ms ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
                    <span style={{ fontSize: 13, fontWeight: 700, color: '#F4EFE6' }}>{set.label}</span>
                    <span className="nc-mono" style={{ fontSize: 11, color: set.accent, fontWeight: 700 }}>
                      {set.bpm}
                    </span>
                  </div>
                  <span style={{ fontSize: 11, color: '#B3ACA0' }}>{set.subtitle}</span>
                </button>
              );
            })}
          </div>

          {/* Transport, BPM, Volume & Stage FX */}
          <div
            className="nc-panel"
            style={{
              padding: '12px 14px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              gap: 14,
              background: '#1C2128',
            }}
          >
            <button
              type="button"
              className={`nc-btn ${djState.isPlaying ? 'nc-btn-pine' : 'nc-btn-primary'}`}
              disabled={!canControl}
              onClick={() => emitPatch({ isPlaying: !djState.isPlaying })}
              style={{ minHeight: 44, minWidth: 112 }}
            >
              {djState.isPlaying ? <Pause size={16} /> : <Play size={16} />}
              {djState.isPlaying ? 'Duraklat' : 'Oynat'}
            </button>

            {/* BPM Slider (85–155) */}
            <div style={{ flex: '1 1 170px', minWidth: 150 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 2 }}>
                <span style={{ color: '#B3ACA0', fontWeight: 600 }}>TEMPO (BPM)</span>
                <span className="nc-mono" style={{ color: '#E8C27A', fontWeight: 700 }}>
                  {clampedBpm} BPM
                </span>
              </div>
              <input
                type="range"
                className="nc-range"
                min={85}
                max={155}
                step={1}
                value={clampedBpm}
                disabled={!canControl}
                onChange={(e) => emitPatch({ bpm: Number(e.target.value) }, 'bpm')}
                style={
                  {
                    '--attr-min': 85,
                    '--attr-max': 155,
                    '--control-value': clampedBpm,
                  } as React.CSSProperties
                }
              />
            </div>

            {/* Volume */}
            <div style={{ flex: '1 1 130px', minWidth: 120 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, marginBottom: 2 }}>
                <span style={{ color: '#B3ACA0', fontWeight: 600, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  <Volume2 size={12} /> SES
                </span>
                <span className="nc-mono" style={{ color: '#F4EFE6', fontWeight: 700 }}>
                  %{Math.round(djState.volume * 100)}
                </span>
              </div>
              <input
                type="range"
                className="nc-range"
                min={0}
                max={100}
                step={1}
                value={Math.round(djState.volume * 100)}
                disabled={!canControl}
                onChange={(e) => emitPatch({ volume: Number(e.target.value) / 100 }, 'vol')}
                style={
                  {
                    '--attr-min': 0,
                    '--attr-max': 100,
                    '--control-value': Math.round(djState.volume * 100),
                    '--slider-fill-color': '#4C8E78',
                  } as React.CSSProperties
                }
              />
            </div>

            {/* Stage Effect Toggles: Strob & Sis */}
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className={`nc-btn ${djState.strobeActive ? 'nc-btn-crimson' : 'nc-btn-ghost'}`}
                disabled={!canControl}
                onClick={() => emitPatch({ strobeActive: !djState.strobeActive })}
                style={{ minHeight: 42 }}
              >
                <Zap size={15} />
                Strob
              </button>
              <button
                type="button"
                className={`nc-btn ${djState.fogActive ? 'nc-btn-pine' : 'nc-btn-ghost'}`}
                disabled={!canControl}
                onClick={() => emitPatch({ fogActive: !djState.fogActive })}
                style={{ minHeight: 42 }}
              >
                <CloudFog size={15} />
                Sis
              </button>
            </div>

            {/* Live mini spectrum */}
            <canvas
              ref={spectrumCanvasRef}
              width={180}
              height={36}
              style={{
                width: 140,
                height: 36,
                borderRadius: 6,
                background: '#14171C',
                border: '1px solid rgba(244,239,230,0.1)',
                padding: 2,
              }}
            />
          </div>

          {/* Main Deck Area: Scratch Wheel + Mixer | 16-Pad Sampler */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(290px, 1fr))',
              gap: 14,
              alignItems: 'stretch',
            }}
          >
            {/* Left: Turntable Scratch Wheel + Crossfader + Filters */}
            <div
              className="nc-panel"
              style={{
                background: '#1C2128',
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              {/* Scratch Platter */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap', justifyContent: 'center' }}>
                <div
                  ref={wheelRef}
                  onPointerDown={handleWheelDown}
                  onPointerMove={handleWheelMove}
                  onPointerUp={handleWheelUp}
                  onPointerCancel={handleWheelUp}
                  title="Sürükleyerek scratch yap!"
                  style={{
                    position: 'relative',
                    width: 132,
                    height: 132,
                    borderRadius: '50%',
                    background:
                      'repeating-radial-gradient(circle at center, #14171C 0px, #14171C 4px, #21262E 5px, #14171C 7px)',
                    border: `3px solid ${isScratching ? '#E8C27A' : 'rgba(212,162,89,0.5)'}`,
                    boxShadow: isScratching
                      ? '0 0 24px rgba(212,162,89,0.38), inset 0 0 20px rgba(0,0,0,0.7)'
                      : '0 10px 24px rgba(0,0,0,0.55), inset 0 0 20px rgba(0,0,0,0.7)',
                    cursor: canControl ? 'grab' : 'not-allowed',
                    touchAction: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      inset: 0,
                      transform: `rotate(${wheelAngle}deg)`,
                      pointerEvents: 'none',
                    }}
                  >
                    {/* Brass needle/position marker */}
                    <div
                      style={{
                        position: 'absolute',
                        top: 10,
                        left: '50%',
                        transform: 'translateX(-50%)',
                        width: 4,
                        height: 22,
                        borderRadius: 2,
                        background: '#D4A259',
                      }}
                    />
                  </div>
                  <div
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: '50%',
                      background: '#C24136',
                      border: '2px solid #D4A259',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#F4EFE6',
                      pointerEvents: 'none',
                    }}
                  >
                    <Disc3 size={20} />
                  </div>
                </div>

                <div style={{ flex: '1 1 130px', minWidth: 120 }}>
                  <div className="nc-eyebrow" style={{ fontSize: 9.5 }}>
                    Scratch Diski
                  </div>
                  <div style={{ fontSize: 13, fontWeight: 700, marginTop: 2, color: '#F4EFE6' }}>
                    {isScratching ? 'Scratch Aktif!' : 'Döndür & Efekt Ver'}
                  </div>
                  <p style={{ margin: '4px 0 0', fontSize: 11.5, color: '#B3ACA0', lineHeight: 1.4 }}>
                    Parmağın veya farenle diski ileri geri çevirerek canlı plak scratch ve filtre geçişi yap.
                  </p>
                </div>
              </div>

              {/* Low-Pass & High-Pass Filter Knobs + Sliders */}
              <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                <FilterKnob
                  label="LOW-PASS"
                  value={djState.lowPassHz}
                  min={250}
                  max={18000}
                  step={50}
                  display={formatHz(djState.lowPassHz)}
                  accent="#D4A259"
                  disabled={!canControl}
                  onChange={(v) => emitPatch({ lowPassHz: v }, 'lp')}
                />
                <FilterKnob
                  label="HIGH-PASS"
                  value={djState.highPassHz}
                  min={20}
                  max={2500}
                  step={10}
                  display={formatHz(djState.highPassHz)}
                  accent="#C24136"
                  disabled={!canControl}
                  onChange={(v) => emitPatch({ highPassHz: v }, 'hp')}
                />
              </div>

              {/* 2-Channel Crossfader */}
              <div
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#14171C',
                  border: '1px solid rgba(244,239,230,0.1)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#D4A259' }}>DECK A · Ritim</span>
                  <button
                    type="button"
                    className="nc-btn nc-btn-ghost nc-btn-sm"
                    disabled={!canControl}
                    onClick={() => emitPatch({ crossfader: 0, lowPassHz: 18000, highPassHz: 20 })}
                    style={{ minHeight: 24, padding: '0 8px', fontSize: 10.5 }}
                  >
                    <RotateCcw size={11} />
                    Sıfırla
                  </button>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#4C8E78' }}>DECK B · Melodi</span>
                </div>
                <input
                  type="range"
                  className="nc-range"
                  min={-100}
                  max={100}
                  step={1}
                  value={Math.round(djState.crossfader * 100)}
                  disabled={!canControl}
                  onChange={(e) => emitPatch({ crossfader: Number(e.target.value) / 100 }, 'cf')}
                  style={
                    {
                      '--attr-min': -100,
                      '--attr-max': 100,
                      '--control-value': Math.round(djState.crossfader * 100),
                      '--slider-fill-color': '#D4A259',
                    } as React.CSSProperties
                  }
                />
              </div>
            </div>

            {/* Right: 16-Pad Live Sampler Grid */}
            <div
              className="nc-panel"
              style={{
                background: '#1C2128',
                padding: 14,
                display: 'flex',
                flexDirection: 'column',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <div>
                  <div className="nc-eyebrow" style={{ fontSize: 9.5 }}>
                    Canlı Sampler
                  </div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: '#F4EFE6' }}>
                    16 Ped Izgarası
                  </div>
                </div>
                <span style={{ fontSize: 11, color: '#B3ACA0' }}>
                  Dokun, tıkla veya klavye
                </span>
              </div>

              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(4, minmax(0, 1fr))',
                  gap: 8,
                  flex: '1 1 auto',
                }}
              >
                {SAMPLER_PADS.map((pad) => {
                  const pressed = Boolean(activePads[pad.index]);
                  const accent = PAD_GROUP_COLORS[pad.group];
                  return (
                    <button
                      key={pad.index}
                      type="button"
                      disabled={!canControl}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        triggerPad(pad.index);
                      }}
                      style={{
                        position: 'relative',
                        minHeight: 62,
                        padding: '8px 6px',
                        borderRadius: 10,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 2,
                        background: pressed ? accent : '#14171C',
                        border: `1.5px solid ${pressed ? '#F4EFE6' : accent}`,
                        boxShadow: pressed
                          ? `0 0 18px ${accent}, inset 0 1px 0 rgba(255,255,255,0.35)`
                          : 'inset 0 -3px 0 rgba(0,0,0,0.45)',
                        color: pressed ? '#14171C' : '#F4EFE6',
                        transform: pressed ? 'translateY(1px) scale(0.97)' : 'none',
                        cursor: canControl ? 'pointer' : 'not-allowed',
                        opacity: canControl ? 1 : 0.55,
                        transition: 'transform 60ms ease, background 80ms ease, box-shadow 80ms ease',
                        touchAction: 'manipulation',
                      }}
                    >
                      <span
                        className="nc-mono"
                        style={{
                          position: 'absolute',
                          top: 4,
                          right: 6,
                          fontSize: 9.5,
                          fontWeight: 700,
                          opacity: pressed ? 0.85 : 0.55,
                        }}
                      >
                        {pad.keyHint}
                      </span>
                      <span className="nc-mono" style={{ fontSize: 13.5, fontWeight: 700 }}>
                        {pad.short}
                      </span>
                      <span style={{ fontSize: 10, opacity: pressed ? 0.9 : 0.72, lineHeight: 1.1, textAlign: 'center' }}>
                        {pad.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
