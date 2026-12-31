import React, { useEffect, useState, useCallback } from 'react';
import type { AnimationState, DanceType } from '@nilfcon/shared';

export interface EmoteSlice {
  id: string;
  label: string;
  icon: string;
  dance?: DanceType;
  animState?: AnimationState;
  color: string;
}

export const EMOTE_SLICES: readonly EmoteSlice[] = [
  { id: 'halay', label: 'Halay', icon: '🧣', dance: 'halay', color: '#C24136' },
  { id: 'breakdance', label: 'Breakdance', icon: '🌀', dance: 'breakdance', color: '#D4A259' },
  { id: 'robot', label: 'Robot', icon: '🤖', dance: 'robot', color: '#7FB7BE' },
  { id: 'disco', label: 'Disko', icon: '🪩', dance: 'disco', color: '#E07A5F' },
  { id: 'kolbasti', label: 'Kolbastı', icon: '⚡', dance: 'kolbasti', color: '#2D5447' },
  { id: 'clap', label: 'Alkış', icon: '👏', dance: 'clap', color: '#C98F49' },
  { id: 'wave', label: 'El Salla', icon: '👋', animState: 'emote_wave', color: '#6E8EA8' },
  { id: 'cheer', label: 'Kutla', icon: '🎉', animState: 'emote_cheer', color: '#B84A39' },
];

export interface EmoteWheelProps {
  open: boolean;
  onSelect: (slice: EmoteSlice) => void;
  onClose: () => void;
}

function polarToCartesian(cx: number, cy: number, r: number, angleDeg: number): { x: number; y: number } {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeArcSlice(
  cx: number,
  cy: number,
  innerR: number,
  outerR: number,
  startDeg: number,
  endDeg: number
): string {
  const p1 = polarToCartesian(cx, cy, outerR, startDeg);
  const p2 = polarToCartesian(cx, cy, outerR, endDeg);
  const p3 = polarToCartesian(cx, cy, innerR, endDeg);
  const p4 = polarToCartesian(cx, cy, innerR, startDeg);
  const largeArc = endDeg - startDeg > 180 ? 1 : 0;
  return [
    `M ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${largeArc} 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `L ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${largeArc} 0 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    'Z',
  ].join(' ');
}

export const EmoteWheel: React.FC<EmoteWheelProps> = ({ open, onSelect, onClose }) => {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const computeSliceFromClientPoint = useCallback((clientX: number, clientY: number): number | null => {
    const cx = window.innerWidth / 2;
    const cy = window.innerHeight / 2;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < 42) return null;
    // Angle 0 at top (-Y), clockwise
    let deg = (Math.atan2(dy, dx) * 180) / Math.PI + 90;
    if (deg < 0) deg += 360;
    const step = 360 / EMOTE_SLICES.length;
    const shifted = (deg + step / 2) % 360;
    return Math.floor(shifted / step) % EMOTE_SLICES.length;
  }, []);

  useEffect(() => {
    if (!open) {
      setHoveredIdx(null);
      return;
    }
    const onMove = (e: PointerEvent) => {
      setHoveredIdx(computeSliceFromClientPoint(e.clientX, e.clientY));
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'KeyB') {
        if (hoveredIdx !== null) {
          onSelect(EMOTE_SLICES[hoveredIdx]);
        }
        onClose();
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [open, hoveredIdx, computeSliceFromClientPoint, onSelect, onClose]);

  if (!open) return null;

  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const innerR = 54;
  const outerR = 148;
  const step = 360 / EMOTE_SLICES.length;
  const activeSlice = hoveredIdx !== null ? EMOTE_SLICES[hoveredIdx] : null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 68,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(12, 15, 20, 0.34)',
        backdropFilter: 'blur(3px)',
        userSelect: 'none',
        touchAction: 'none',
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div style={{ position: 'relative', width: size, height: size }}>
        <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} style={{ overflow: 'visible' }}>
          {EMOTE_SLICES.map((slice, idx) => {
            const startDeg = idx * step - step / 2 + 1.8;
            const endDeg = (idx + 1) * step - step / 2 - 1.8;
            const midDeg = idx * step;
            const isHover = hoveredIdx === idx;
            const rOut = isHover ? outerR + 12 : outerR;
            const path = describeArcSlice(cx, cy, innerR, rOut, startDeg, endDeg);
            const iconPos = polarToCartesian(cx, cy, (innerR + rOut) * 0.52, midDeg);
            const labelPos = polarToCartesian(cx, cy, (innerR + rOut) * 0.72, midDeg);

            return (
              <g
                key={slice.id}
                role="button"
                tabIndex={0}
                aria-label={slice.label}
                style={{ cursor: 'pointer', transition: 'transform 120ms ease', outline: 'none' }}
                onPointerEnter={() => setHoveredIdx(idx)}
                onFocus={() => setHoveredIdx(idx)}
                onClick={() => {
                  onSelect(slice);
                  onClose();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelect(slice);
                    onClose();
                  }
                }}
              >
                <path
                  d={path}
                  fill={isHover ? 'rgba(212, 162, 89, 0.92)' : 'rgba(24, 29, 36, 0.9)'}
                  stroke={isHover ? '#F4EFE6' : 'rgba(212, 162, 89, 0.42)'}
                  strokeWidth={isHover ? 2.4 : 1.2}
                />
                <text
                  x={iconPos.x}
                  y={iconPos.y - 4}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={isHover ? 24 : 21}
                >
                  {slice.icon}
                </text>
                <text
                  x={labelPos.x}
                  y={labelPos.y + 8}
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={11}
                  fontWeight={700}
                  fill={isHover ? '#14171C' : '#F4EFE6'}
                  style={{ fontFamily: 'Plus Jakarta Sans, sans-serif' }}
                >
                  {slice.label}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Center Hub */}
        <button
          type="button"
          onClick={onClose}
          style={{
            position: 'absolute',
            left: '50%',
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 96,
            height: 96,
            borderRadius: '50%',
            border: '2px solid rgba(212, 162, 89, 0.75)',
            background: '#14171C',
            color: '#F4EFE6',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            padding: 6,
            textAlign: 'center',
          }}
        >
          <span style={{ fontSize: 18 }}>{activeSlice ? activeSlice.icon : '✕'}</span>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              color: activeSlice ? '#D4A259' : '#B3ACA0',
              marginTop: 2,
              lineHeight: 1.15,
            }}
          >
            {activeSlice ? activeSlice.label : 'Animasyon'}
          </span>
        </button>
      </div>
    </div>
  );
};
