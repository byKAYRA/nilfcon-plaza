import React, { useEffect, useRef } from 'react';
import { Maximize2, MapPin, X } from 'lucide-react';
import {
  PLAZA_HALF,
  PLAZA_SIZE,
  POND_POSITION,
  POND_RADIUS,
  TOWER_POSITION,
  VENUES,
  type PlacedCamera,
  type PlayerState,
  type VenueId,
} from '@nilfcon/shared';
import { getGameActions, useGameStore } from '@/store/useGameStore';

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

const LANDMARKS: { label: string; x: number; z: number; color: string }[] = [
  { label: 'Yılbaşı Ağacı', x: -17, z: -8, color: '#3E8E6E' },
  { label: 'Dilek Feneri', x: -25.5, z: -9.5, color: '#F4A261' },
  { label: 'Çekiliş', x: 10, z: 22, color: '#D4A259' },
  { label: 'Anı Panosu', x: -14, z: -20, color: '#E8C27A' },
  { label: 'Parkur', x: 24, z: -86, color: '#78C28B' },
];

// Approximate F1 Karting GP circuit loop offsets relative to VENUES.gokart.center (-88, 72)
const GOKART_LOOP_OFFSETS: readonly [number, number][] = [
  [0, -34],
  [44, -34],
  [57, -23],
  [54, -6],
  [32, 9],
  [56, 30],
  [51, 45],
  [30, 52],
  [-30, 52],
  [-51, 43],
  [-55, 24],
  [-43, 10],
  [-54, -7],
  [-53, -24],
  [-40, -34],
];

function drawMapBackdrop(
  ctx: CanvasRenderingContext2D,
  size: number,
  activeVenue: VenueId,
  isExpanded: boolean
): void {
  const half = size / 2;
  const pad = isExpanded ? 26 : 10;
  // Cover full 320m world cleanly (with GoKart track extending to x = -154, z = 136)
  const scale = (size - pad * 2) / (PLAZA_SIZE * 1.02);
  const toX = (wx: number) => half + wx * scale;
  const toY = (wz: number) => half + wz * scale;

  ctx.clearRect(0, 0, size, size);
  ctx.save();
  if (!isExpanded) {
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, 14);
    ctx.clip();
  }

  // Deep winter obsidian-slate background
  const bgGrad = ctx.createRadialGradient(half, half, 8, half, half, half * 1.15);
  bgGrad.addColorStop(0, '#232A34');
  bgGrad.addColorStop(1, '#12161C');
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, size, size);

  // Subtle compass rings
  ctx.strokeStyle = 'rgba(212, 162, 89, 0.12)';
  ctx.lineWidth = 1;
  for (const rMeters of [35, 80, 125, 160]) {
    ctx.beginPath();
    ctx.arc(half, half, rMeters * scale, 0, Math.PI * 2);
    ctx.stroke();
  }

  if (isExpanded) {
    // Subtle coordinate grid lines
    ctx.strokeStyle = 'rgba(244, 239, 230, 0.045)';
    for (let g = -120; g <= 120; g += 40) {
      ctx.beginPath();
      ctx.moveTo(toX(g), 0);
      ctx.lineTo(toX(g), size);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(0, toY(g));
      ctx.lineTo(size, toY(g));
      ctx.stroke();
    }
  }

  // Radiating cobblestone walkways from pond / tower to venues
  ctx.strokeStyle = 'rgba(244, 239, 230, 0.17)';
  ctx.lineWidth = isExpanded ? 5.5 : 2.6;
  ctx.lineCap = 'round';
  const spokes: Array<[number, number, number, number]> = [
    [0, 0, 0, VENUES.dj_stage.center.z + 8],
    [0, 0, VENUES.kahvehane.center.x + 10, 0],
    [0, 0, VENUES.iceskating.center.x - 16, 0],
    [0, 0, 0, VENUES.arcade.center.z - 8],
    [0, 0, VENUES.fairground.center.x - 8, VENUES.fairground.center.z - 8],
    [0, 0, -35, 29], // Approach to Karting GP grandstand
    [TOWER_POSITION.x, TOWER_POSITION.z, VENUES.boxing.center.x + 8, VENUES.boxing.center.z + 8],
    [TOWER_POSITION.x, TOWER_POSITION.z, VENUES.snowball.center.x - 14, VENUES.snowball.center.z + 10],
  ];
  for (const [x1, z1, x2, z2] of spokes) {
    ctx.beginPath();
    ctx.moveTo(toX(x1), toY(z1));
    ctx.lineTo(toX(x2), toY(z2));
    ctx.stroke();
  }

  // Central Plaza promenade ring
  ctx.strokeStyle = 'rgba(212, 162, 89, 0.28)';
  ctx.lineWidth = isExpanded ? 2.5 : 1.5;
  ctx.beginPath();
  ctx.arc(toX(POND_POSITION.x), toY(POND_POSITION.z), 27.5 * scale, 0, Math.PI * 2);
  ctx.stroke();

  // Central Ornamental Pond
  ctx.fillStyle = 'rgba(92, 148, 170, 0.65)';
  ctx.strokeStyle = 'rgba(244, 239, 230, 0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.arc(toX(POND_POSITION.x), toY(POND_POSITION.z), Math.max(3.5, POND_RADIUS * scale), 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Draw realistic F1 Karting GP circuit track silhouette
  const gk = VENUES.gokart.center;
  ctx.save();
  ctx.beginPath();
  GOKART_LOOP_OFFSETS.forEach(([dx, dz], idx) => {
    const px = toX(gk.x + dx);
    const py = toY(gk.z + dz);
    if (idx === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  });
  ctx.closePath();
  ctx.strokeStyle = activeVenue === 'gokart' ? '#E8C27A' : 'rgba(212, 162, 89, 0.72)';
  ctx.lineWidth = isExpanded ? 7.5 : 3.2;
  ctx.lineJoin = 'round';
  ctx.stroke();
  ctx.strokeStyle = '#181C22';
  ctx.lineWidth = isExpanded ? 4.5 : 1.8;
  ctx.stroke();
  ctx.restore();

  // Venues
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  for (const id of VENUE_ORDER) {
    const venue = VENUES[id];
    const vx = toX(venue.center.x);
    const vy = toY(venue.center.z);
    const isActive = activeVenue === id;

    if (id !== 'gokart') {
      const vr = Math.max(isExpanded ? 11 : 4.2, venue.radius * scale * (isExpanded ? 0.78 : 0.62));
      ctx.fillStyle = venue.color;
      ctx.globalAlpha = isActive ? 0.96 : 0.72;
      ctx.beginPath();
      ctx.arc(vx, vy, vr, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalAlpha = 1;
      ctx.strokeStyle = isActive ? '#F4EFE6' : 'rgba(20, 23, 28, 0.85)';
      ctx.lineWidth = isActive ? 2 : 1.1;
      ctx.stroke();
    }

    // Labels: in compact 132px minimap keep only crisp non-overlapping outer labels (active venue always shown)
    if (isExpanded || isActive || id === 'dj_stage' || id === 'gokart' || id === 'iceskating' || id === 'arcade') {
      ctx.font = isExpanded
        ? '700 11px "Plus Jakarta Sans", system-ui, sans-serif'
        : '600 6.5px "Plus Jakarta Sans", system-ui, sans-serif';
      const label = isExpanded
        ? venue.shortName
        : venue.shortName.length > 7
          ? venue.shortName.slice(0, 6) + '…'
          : venue.shortName;
      const labelY =
        id === 'gokart'
          ? vy - (isExpanded ? 6 : 3)
          : vy + Math.max(isExpanded ? 13 : 5.5, venue.radius * scale * (isExpanded ? 0.82 : 0.66));

      if (isExpanded) {
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = 'rgba(16, 20, 26, 0.84)';
        ctx.beginPath();
        ctx.roundRect(vx - tw / 2 - 5, labelY - 2, tw + 10, 16, 5);
        ctx.fill();
      }
      ctx.fillStyle = isActive ? '#FFD27A' : 'rgba(244, 239, 230, 0.92)';
      ctx.fillText(label, vx, labelY);
    }
  }

  // Countdown Tower diamond
  const tx = toX(TOWER_POSITION.x);
  const ty = toY(TOWER_POSITION.z);
  const tr = isExpanded ? 7.5 : 4.2;
  ctx.fillStyle = '#D4A259';
  ctx.strokeStyle = '#14171c';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(tx, ty - tr);
  ctx.lineTo(tx + tr * 0.82, ty);
  ctx.lineTo(tx, ty + tr);
  ctx.lineTo(tx - tr * 0.82, ty);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  if (isExpanded) {
    ctx.font = '600 9.5px "Plus Jakarta Sans", system-ui, sans-serif';
    ctx.fillStyle = '#E8C27A';
    ctx.fillText('Saat Kulesi', tx, ty + tr + 3);
  }

  // Landmarks in expanded mode
  if (isExpanded) {
    ctx.font = '600 9px "Plus Jakarta Sans", system-ui, sans-serif';
    for (const lm of LANDMARKS) {
      const lx = toX(lm.x);
      const ly = toY(lm.z);
      ctx.fillStyle = lm.color;
      ctx.strokeStyle = '#14171C';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(lx, ly, 4.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = 'rgba(244, 239, 230, 0.78)';
      ctx.fillText(lm.label, lx, ly + 6);
    }
  }

  // Cardinal compass markers
  ctx.fillStyle = '#D4A259';
  ctx.font = isExpanded ? '700 12px "JetBrains Mono", monospace' : '700 8px "JetBrains Mono", monospace';
  ctx.textBaseline = 'top';
  ctx.fillText('K', half, isExpanded ? 8 : 3);
  if (isExpanded) {
    ctx.textBaseline = 'bottom';
    ctx.fillText('G', half, size - 8);
    ctx.textBaseline = 'middle';
    ctx.fillText('B', 12, half);
    ctx.fillText('D', size - 12, half);
  }

  ctx.restore();
}

function drawDynamicEntities(
  ctx: CanvasRenderingContext2D,
  size: number,
  isExpanded: boolean,
  players: Record<string, PlayerState>,
  playerId: string | null,
  placedCameras: PlacedCamera[],
  localPose: { x: number; z: number; rotationY: number; lookYaw: number } | null
): void {
  const half = size / 2;
  const pad = isExpanded ? 26 : 10;
  const scale = (size - pad * 2) / (PLAZA_SIZE * 1.02);
  const toX = (wx: number) => half + wx * scale;
  const toY = (wz: number) => half + wz * scale;

  ctx.save();
  if (!isExpanded) {
    ctx.beginPath();
    ctx.arc(half, half, half - 1, 0, Math.PI * 2);
    ctx.clip();
  } else {
    ctx.beginPath();
    ctx.roundRect(0, 0, size, size, 14);
    ctx.clip();
  }

  // Placed Tripod Cameras
  for (const cam of placedCameras) {
    const cx = toX(cam.position.x);
    const cy = toY(cam.position.z);
    const r = isExpanded ? 3.5 : 2.1;
    ctx.fillStyle = cam.isRecording ? '#E0463B' : '#F4EFE6';
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 0.9;
    ctx.strokeRect(cx - r, cy - r, r * 2, r * 2);
  }

  // Remote friend dots (only live connected players!)
  for (const p of Object.values(players)) {
    if (p.id === playerId || p.connected === false) continue;
    const pxPos = toX(p.position.x);
    const pyPos = toY(p.position.z);
    const dotR = isExpanded ? 5.2 : 3.2;
    ctx.fillStyle = p.avatar.nametagColor || '#D4A259';
    ctx.strokeStyle = '#14171c';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(pxPos, pyPos, dotR, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    if (isExpanded) {
      ctx.font = '600 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#F4EFE6';
      ctx.fillText(p.name, pxPos, pyPos - dotR - 2);
    }
  }

  // Local player live marker + view direction cone
  const meStore = playerId ? players[playerId] : null;
  const pose = localPose ?? (meStore ? { x: meStore.position.x, z: meStore.position.z, rotationY: meStore.rotationY, lookYaw: meStore.rotationY } : null);
  if (pose) {
    const mx = toX(pose.x);
    const my = toY(pose.z);

    // Soft brass view-direction cone
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(-pose.lookYaw + Math.PI);
    const coneLen = isExpanded ? 32 : 16;
    const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, 0, coneLen);
    coneGrad.addColorStop(0, 'rgba(212, 162, 89, 0.42)');
    coneGrad.addColorStop(1, 'rgba(212, 162, 89, 0.0)');
    ctx.fillStyle = coneGrad;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, coneLen, -Math.PI * 0.72, -Math.PI * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // Crisp player directional chevron
    ctx.save();
    ctx.translate(mx, my);
    ctx.rotate(-pose.rotationY + Math.PI);
    const s = isExpanded ? 1.45 : 1.0;
    ctx.fillStyle = '#F4EFE6';
    ctx.strokeStyle = '#D4A259';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -6.2 * s);
    ctx.lineTo(4.4 * s, 4.4 * s);
    ctx.lineTo(0, 2.1 * s);
    ctx.lineTo(-4.4 * s, 4.4 * s);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    if (isExpanded) {
      ctx.font = '700 10px "Plus Jakarta Sans", system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      ctx.fillStyle = '#FFD27A';
      ctx.fillText('Sen', mx, my + 11);
    }
  }

  ctx.restore();
}

export const Minimap: React.FC<MinimapProps> = ({ onClick }) => {
  const miniCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const miniBgRef = useRef<HTMLCanvasElement | null>(null);
  const bigCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const bigBgRef = useRef<HTMLCanvasElement | null>(null);
  const coordsElRef = useRef<HTMLSpanElement | null>(null);

  const players = useGameStore((s) => s.players);
  const playerId = useGameStore((s) => s.playerId);
  const placedCameras = useGameStore((s) => s.placedCameras);
  const activeVenue = useGameStore((s) => s.activeVenue);
  const mapOpen = useGameStore((s) => s.mapOpen);
  const setMapOpen = useGameStore((s) => s.setMapOpen);

  // Keep latest reactive refs so our 10Hz live draw loop never tears down/rebuilds intervals
  const latestRef = useRef({ players, playerId, placedCameras, activeVenue, mapOpen });
  latestRef.current = { players, playerId, placedCameras, activeVenue, mapOpen };

  // Pre-render static compact minimap backdrop whenever activeVenue changes
  useEffect(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const size = 132;
    const px = Math.round(size * dpr);
    let bg = miniBgRef.current;
    if (!bg) {
      bg = document.createElement('canvas');
      miniBgRef.current = bg;
    }
    if (bg.width !== px || bg.height !== px) {
      bg.width = px;
      bg.height = px;
    }
    const ctx = bg.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMapBackdrop(ctx, size, activeVenue, false);
  }, [activeVenue]);

  // Pre-render static expanded full map backdrop when modal opens or activeVenue changes
  useEffect(() => {
    if (!mapOpen) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = 500;
    const px = Math.round(size * dpr);
    let bg = bigBgRef.current;
    if (!bg) {
      bg = document.createElement('canvas');
      bigBgRef.current = bg;
    }
    if (bg.width !== px || bg.height !== px) {
      bg.width = px;
      bg.height = px;
    }
    const ctx = bg.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMapBackdrop(ctx, size, activeVenue, true);

    // Paint live entities & live coordinates immediately on open (no 100ms delay showing X: 0 · Z: 0)
    const { players: pl, playerId: pid, placedCameras: cams } = latestRef.current;
    const pose = getGameActions().getLocalPlayerPose?.() ?? null;
    const bigCanvas = bigCanvasRef.current;
    if (bigCanvas) {
      if (bigCanvas.width !== px || bigCanvas.height !== px) {
        bigCanvas.width = px;
        bigCanvas.height = px;
      }
      const bctx = bigCanvas.getContext('2d');
      if (bctx) {
        bctx.setTransform(1, 0, 0, 1, 0, 0);
        bctx.clearRect(0, 0, px, px);
        bctx.drawImage(bg, 0, 0);
        bctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        drawDynamicEntities(bctx, size, true, pl, pid, cams, pose);
      }
    }
    if (coordsElRef.current) {
      const meStore = pid ? pl[pid] : null;
      const rx = pose ? pose.x : meStore?.position.x ?? 0;
      const rz = pose ? pose.z : meStore?.position.z ?? 0;
      coordsElRef.current.textContent = `X: ${Math.round(rx)} · Z: ${Math.round(rz)}`;
    }
  }, [mapOpen, activeVenue]);

  // Guaranteed ESC / M close handler for the Full Map modal even if an input/button had focus
  useEffect(() => {
    if (!mapOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (document.activeElement instanceof HTMLElement) {
          document.activeElement.blur();
        }
        setMapOpen(false);
        return;
      }
      if (e.code === 'KeyM') {
        const active = document.activeElement as HTMLElement | null;
        const isTyping =
          active &&
          (active.tagName === 'INPUT' ||
            active.tagName === 'TEXTAREA' ||
            active.isContentEditable);
        if (!isTyping) {
          e.preventDefault();
          e.stopPropagation();
          setMapOpen(false);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [mapOpen, setMapOpen]);

  // Smooth 10Hz live canvas updater directly from local 3D player pose (zero React re-renders!)
  useEffect(() => {
    const paint = () => {
      const { players: pl, playerId: pid, placedCameras: cams, mapOpen: isOpen } = latestRef.current;
      const pose = getGameActions().getLocalPlayerPose?.() ?? null;

      // 1) Compact HUD minimap
      const miniCanvas = miniCanvasRef.current;
      const miniBg = miniBgRef.current;
      if (miniCanvas && miniBg) {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        const size = 132;
        const px = Math.round(size * dpr);
        if (miniCanvas.width !== px || miniCanvas.height !== px) {
          miniCanvas.width = px;
          miniCanvas.height = px;
        }
        const ctx = miniCanvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, px, px);
          ctx.drawImage(miniBg, 0, 0);
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawDynamicEntities(ctx, size, false, pl, pid, cams, pose);
        }
      }

      // 2) Expanded full map modal
      if (isOpen) {
        const bigCanvas = bigCanvasRef.current;
        const bigBg = bigBgRef.current;
        if (bigCanvas && bigBg) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const size = 500;
          const px = Math.round(size * dpr);
          if (bigCanvas.width !== px || bigCanvas.height !== px) {
            bigCanvas.width = px;
            bigCanvas.height = px;
          }
          const ctx = bigCanvas.getContext('2d');
          if (ctx) {
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, px, px);
            ctx.drawImage(bigBg, 0, 0);
            ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
            drawDynamicEntities(ctx, size, true, pl, pid, cams, pose);
          }
        }
        if (coordsElRef.current && pose) {
          coordsElRef.current.textContent = `X: ${Math.round(pose.x)} · Z: ${Math.round(pose.z)}`;
        }
      }
    };

    paint();
    const id = window.setInterval(paint, 100);
    return () => window.clearInterval(id);
  }, []);

  const activeVenueName = VENUES[activeVenue]?.shortName ?? 'Meydan';
  const onlineFriends = Object.values(players).filter((p) => p.connected !== false).length;

  const handleOpenMap = () => {
    if (document.pointerLockElement) document.exitPointerLock();
    if (onClick) onClick();
    else setMapOpen(true);
  };

  return (
    <>
      <button
        type="button"
        className="nc-minimap-wrap nc-hud-interactive"
        aria-label={`Mini harita — Konum: ${activeVenueName} (Büyütmek için tıkla)`}
        title={`Haritayı Büyüt (M) · Konum: ${VENUES[activeVenue]?.name ?? 'NilfCon Meydanı'}`}
        onClick={handleOpenMap}
        style={{ padding: 0, cursor: 'pointer' }}
      >
        <canvas ref={miniCanvasRef} />
        <span className="nc-minimap-label">{activeVenueName}</span>
        <span
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 6,
            right: 8,
            width: 18,
            height: 18,
            borderRadius: '50%',
            background: 'rgba(20, 23, 28, 0.78)',
            border: '1px solid rgba(212, 162, 89, 0.4)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#D4A259',
          }}
        >
          <Maximize2 size={10} />
        </span>
      </button>

      {mapOpen && (
        <div
          className="nc-modal-backdrop"
          style={{ zIndex: 68 }}
          onClick={(e) => {
            if (e.target === e.currentTarget) setMapOpen(false);
          }}
        >
          <div
            className="nc-modal"
            style={{ width: 'min(560px, 95vw)', maxHeight: '92dvh', display: 'flex', flexDirection: 'column' }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="nc-fullmap-title"
          >
            <div
              className="nc-modal-header"
              style={{ position: 'relative', zIndex: 6, flexShrink: 0, background: 'var(--nc-surface)' }}
            >
              <div style={{ minWidth: 0 }}>
                <div className="nc-eyebrow" style={{ fontSize: 10 }}>
                  NilfCon 320m Meydan Haritası · [M] / [ESC]
                </div>
                <h2
                  id="nc-fullmap-title"
                  className="nc-modal-title"
                  style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 18 }}
                >
                  <MapPin size={17} color="var(--nc-brass)" />
                  {VENUES[activeVenue]?.name ?? 'NilfCon Yılbaşı Meydanı'}
                </h2>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                <span
                  ref={coordsElRef}
                  className="nc-badge nc-mono"
                  style={{ fontSize: 11, color: '#D4A259' }}
                >
                  X: 0 · Z: 0
                </span>
                <button
                  type="button"
                  className="nc-btn nc-btn-ghost nc-btn-icon"
                  aria-label="Haritayı kapat"
                  onClick={() => setMapOpen(false)}
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div
              className="nc-modal-body"
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
                padding: '12px 18px 16px',
                overflowY: 'auto',
              }}
            >
              <canvas
                ref={bigCanvasRef}
                style={{
                  width: 'min(480px, 84vw, 58dvh)',
                  height: 'min(480px, 84vw, 58dvh)',
                  maxWidth: '100%',
                  borderRadius: 14,
                  border: '1.5px solid rgba(212, 162, 89, 0.42)',
                  boxShadow: '0 10px 32px rgba(0, 0, 0, 0.45)',
                  display: 'block',
                  flexShrink: 0,
                }}
              />

              <div
                style={{
                  width: '100%',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                  fontSize: 11.5,
                  color: 'var(--nc-text-muted)',
                  padding: '4px 10px',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                  <span>▲ Sen (Canlı Konum &amp; Bakış Yönü)</span>
                  <span>● Arkadaşlar ({onlineFriends} Çevrimiçi)</span>
                  <span>◆ Saat Kulesi</span>
                </div>
                <span className="nc-mono" style={{ opacity: 0.8 }}>
                  ±{PLAZA_HALF}m
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
