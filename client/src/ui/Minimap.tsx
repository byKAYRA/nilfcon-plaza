import React, { useEffect, useRef } from 'react';
import {
  PLAZA_HALF,
  PLAZA_SIZE,
  POND_POSITION,
  POND_RADIUS,
  TOWER_POSITION,
  VENUES,
  type VenueId,
} from '@nilfcon/shared';
import { useGameStore } from '@/store/useGameStore';

export interface MinimapProps {
  onClick?: () => void;
}

const VENUE_ORDER: VenueId[] = [
  'dj_stage',
  'kahvehane',
  'boxing',
  'gokart',
  'iceskating',
  'snowball',
  'fairground',
  'arcade',
];

export const Minimap: React.FC<MinimapProps> = ({ onClick }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const players = useGameStore((s) => s.players);
  const playerId = useGameStore((s) => s.playerId);
  const placedCameras = useGameStore((s) => s.placedCameras);
  const activeVenue = useGameStore((s) => s.activeVenue);

  // Pre-render static radar backdrop once per activeVenue change (never reallocate canvas on player ticks!)
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const size = 132;
    const px = Math.round(size * dpr);
    let bg = bgCanvasRef.current;
    if (!bg) {
      bg = document.createElement('canvas');
      bgCanvasRef.current = bg;
    }
    if (bg.width !== px || bg.height !== px) {
      bg.width = px;
      bg.height = px;
    }
    const ctx = bg.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const half = size / 2;
    const scale = (size - 16) / (PLAZA_SIZE * 0.72);
    const toX = (wx: number) => half + wx * scale;
    const toY = (wz: number) => half + wz * scale;

    ctx.clearRect(0, 0, size, size);
    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();

    const bgGrad = ctx.createRadialGradient(half, half, 4, half, half, half);
    bgGrad.addColorStop(0, '#222831');
    bgGrad.addColorStop(1, '#14171c');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, size, size);

    ctx.strokeStyle = 'rgba(212, 162, 89, 0.14)';
    ctx.lineWidth = 1;
    for (const r of [24, 46, 62]) {
      ctx.beginPath();
      ctx.arc(half, half, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.strokeStyle = 'rgba(244, 239, 230, 0.18)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(toX(-PLAZA_HALF * 0.6), toY(0));
    ctx.lineTo(toX(PLAZA_HALF * 0.6), toY(0));
    ctx.moveTo(toX(0), toY(-PLAZA_HALF * 0.6));
    ctx.lineTo(toX(0), toY(PLAZA_HALF * 0.6));
    ctx.stroke();

    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(toX(POND_POSITION.x), toY(POND_POSITION.z), 32 * scale, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = 'rgba(104, 152, 168, 0.55)';
    ctx.strokeStyle = 'rgba(244, 239, 230, 0.45)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(toX(POND_POSITION.x), toY(POND_POSITION.z), POND_RADIUS * scale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    ctx.font = '600 6.8px "Plus Jakarta Sans", sans-serif';
    for (const id of VENUE_ORDER) {
      const venue = VENUES[id];
      const vx = toX(venue.center.x);
      const vy = toY(venue.center.z);
      const vr = Math.max(4.5, venue.radius * scale * 0.58);

      ctx.fillStyle = venue.color;
      ctx.globalAlpha = activeVenue === id ? 0.95 : 0.72;
      ctx.beginPath();
      ctx.arc(vx, vy, vr, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = activeVenue === id ? '#f4efe6' : 'rgba(20, 23, 28, 0.8)';
      ctx.lineWidth = activeVenue === id ? 1.4 : 1;
      ctx.stroke();

      ctx.fillStyle = 'rgba(244, 239, 230, 0.82)';
      const short = venue.shortName.length > 8 ? venue.shortName.slice(0, 7) + '…' : venue.shortName;
      ctx.fillText(short, vx, vy + vr + 1.5);
    }

    const tx = toX(TOWER_POSITION.x);
    const ty = toY(TOWER_POSITION.z);
    ctx.fillStyle = '#D4A259';
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tx, ty - 5);
    ctx.lineTo(tx + 4, ty);
    ctx.lineTo(tx, ty + 5);
    ctx.lineTo(tx - 4, ty);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#D4A259';
    ctx.font = '700 8px "JetBrains Mono", monospace';
    ctx.textBaseline = 'top';
    ctx.fillText('K', half, 4);
    ctx.restore();
  }, [activeVenue]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const bg = bgCanvasRef.current;
    if (!canvas || !bg) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const size = 132;
    const px = Math.round(size * dpr);
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, px, px);
    ctx.drawImage(bg, 0, 0);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const half = size / 2;
    const scale = (size - 16) / (PLAZA_SIZE * 0.72);
    const toX = (wx: number) => half + wx * scale;
    const toY = (wz: number) => half + wz * scale;

    ctx.save();
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();

    // Placed Tripod Cameras
    for (const cam of placedCameras) {
      const cx = toX(cam.position.x);
      const cy = toY(cam.position.z);
      ctx.fillStyle = cam.isRecording ? '#E0463B' : '#F4EFE6';
      ctx.fillRect(cx - 2.2, cy - 2.2, 4.4, 4.4);
      ctx.strokeStyle = '#14171c';
      ctx.lineWidth = 0.8;
      ctx.strokeRect(cx - 2.2, cy - 2.2, 4.4, 4.4);
    }

    // Remote friend dots
    const list = Object.values(players);
    for (const p of list) {
      if (p.id === playerId) continue;
      const pxPos = toX(p.position.x);
      const pyPos = toY(p.position.z);
      ctx.fillStyle = p.avatar.nametagColor || '#D4A259';
      ctx.strokeStyle = '#14171c';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(pxPos, pyPos, 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    // Local player marker with directional chevron
    const me = playerId ? players[playerId] : null;
    if (me) {
      const mx = toX(me.position.x);
      const my = toY(me.position.z);
      ctx.save();
      ctx.translate(mx, my);
      ctx.rotate(-me.rotationY + Math.PI);
      ctx.fillStyle = '#F4EFE6';
      ctx.strokeStyle = '#D4A259';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(0, -5.5);
      ctx.lineTo(4, 4);
      ctx.lineTo(0, 2);
      ctx.lineTo(-4, 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    ctx.restore();
  }, [players, playerId, placedCameras, activeVenue]);

  const activeVenueName = VENUES[activeVenue]?.shortName ?? 'Meydan';

  return (
    <button
      type="button"
      className="nc-minimap-wrap nc-hud-interactive"
      aria-label={`Mini harita — Konum: ${activeVenueName}`}
      title={`Konum: ${VENUES[activeVenue]?.name ?? 'NilfCon Meydanı'}`}
      onClick={onClick}
      style={{ padding: 0 }}
    >
      <canvas ref={canvasRef} />
      <span className="nc-minimap-label">{activeVenueName}</span>
    </button>
  );
};
