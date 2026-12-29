import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Shield, Target, Users, X } from 'lucide-react';
import type { NetworkClient } from '@/network/NetworkClient';
import { useGameStore } from '@/store/useGameStore';

type ArcadeMode = 'pvp' | 'solo_practice';
type ArcadeEventKind =
  | 'none'
  | 'start'
  | 'hit'
  | 'wall'
  | 'goal'
  | 'practice_target'
  | 'match_end';

interface AirHockeySeat {
  playerId: string;
  name: string;
  seatIndex: number;
  connected: boolean;
}

interface AirHockeyPaddle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
}

interface AirHockeySnapshot {
  gameType: 'airhockey';
  tableId: string;
  label: string;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  width: number;
  height: number;
  goalWidth: number;
  puckRadius: number;
  malletRadius: number;
  winScore: number;
  practiceWallY: number;
  targetHalfW: number;
  puck: { x: number; y: number; vx: number; vy: number };
  paddles: [AirHockeyPaddle, AirHockeyPaddle];
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerSeat: number | null;
  practiceHits: number;
  practiceStreak: number;
  practiceBestStreak: number;
  seats: AirHockeySeat[];
  eventSeq: number;
  lastEvent: {
    kind: ArcadeEventKind;
    intensity: number;
    seat?: number;
    x?: number;
    y?: number;
  };
  mySeat: number | null;
}

interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface TrailPoint {
  x: number;
  y: number;
}

export interface AirHockeyGameProps {
  tableId?: string;
  network?: NetworkClient | null;
  playerId?: string | null;
  playerName?: string;
  onClose?: () => void;
}

const DEFAULT_W = 600;
const DEFAULT_H = 960;

// Editorial Craft palette
const COLORS = {
  bg: '#14171C',
  cabinet: '#1C2128',
  cabinetEdge: '#2B313B',
  iceTop: '#EFEAE0',
  iceBottom: '#E3DDD1',
  lineMuted: 'rgba(45, 84, 71, 0.24)',
  brass: '#D4A259',
  brassBright: '#E8C27A',
  pine: '#2D5447',
  pineLight: '#3F7261',
  crimson: '#C24136',
  crimsonLight: '#D85A4F',
  ink: '#F4EFE6',
  muted: '#B3ACA0',
};

function playTone(kind: 'hit' | 'wall' | 'goal' | 'target', muted: boolean): void {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === 'hit') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(240, now);
      osc.frequency.exponentialRampToValueAtTime(110, now + 0.08);
      gain.gain.setValueAtTime(0.18, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } else if (kind === 'wall') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(175, now);
      osc.frequency.exponentialRampToValueAtTime(90, now + 0.06);
      gain.gain.setValueAtTime(0.1, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (kind === 'target') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.setValueAtTime(880, now + 0.06);
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.26);
    } else {
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(293.66, now);
      osc.frequency.exponentialRampToValueAtTime(440, now + 0.14);
      osc.frequency.exponentialRampToValueAtTime(587.33, now + 0.28);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1400;
      gain.gain.setValueAtTime(0.16, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.55);
      osc.connect(lp);
      lp.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.58);
    }
    window.setTimeout(() => ctx.close().catch(() => {}), 700);
  } catch {
    // Ignore audio errors
  }
}

export const AirHockeyGame: React.FC<AirHockeyGameProps> = ({
  tableId = 'airhockey-1',
  network = null,
  playerId: playerIdProp,
  onClose,
}) => {
  const storePlayerId = useGameStore((s) => s.playerId);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const playerId = playerIdProp ?? storePlayerId;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<AirHockeySnapshot | null>(null);
  const localMalletRef = useRef<{ x: number; y: number; active: boolean }>({
    x: DEFAULT_W / 2,
    y: DEFAULT_H - 120,
    active: false,
  });
  const displayPuckRef = useRef({ x: DEFAULT_W / 2, y: DEFAULT_H / 2 });
  const trailRef = useRef<TrailPoint[]>([]);
  const sparksRef = useRef<Spark[]>([]);
  const lastEventSeqRef = useRef(0);
  const lastSendMsRef = useRef(0);
  const keysRef = useRef<Set<string>>(new Set());
  const flashRef = useRef<{ alpha: number; color: string; text: string }>({
    alpha: 0,
    color: COLORS.brass,
    text: '',
  });
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  const [snapshot, setSnapshot] = useState<AirHockeySnapshot | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const sendAction = useCallback(
    (payload: Record<string, unknown>) => {
      if (!network) return;
      network.send({
        type: 'game_action',
        gameType: 'airhockey',
        tableId,
        payload,
      });
    },
    [network, tableId]
  );

  // Join table & listen for server-authoritative state
  useEffect(() => {
    if (!network) return;

    const unsubState = network.on('game_state', (msg) => {
      if (msg.gameType !== 'airhockey' || msg.tableId !== tableId) return;
      const incoming = msg.state as unknown as AirHockeySnapshot;
      stateRef.current = incoming;
      setSnapshot(incoming);
      setErrorMsg(null);

      // Handle transient FX & sound events
      if (incoming.eventSeq > lastEventSeqRef.current) {
        lastEventSeqRef.current = incoming.eventSeq;
        const ev = incoming.lastEvent;
        const ex = ev.x ?? incoming.puck.x;
        const ey = ev.y ?? incoming.puck.y;

        if (ev.kind === 'hit') {
          playTone('hit', soundMutedRef.current);
          const count = 8 + Math.round(ev.intensity * 8);
          for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 80 + Math.random() * 240 * Math.max(0.4, ev.intensity);
            sparksRef.current.push({
              x: ex,
              y: ey,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.28 + Math.random() * 0.16,
              maxLife: 0.44,
              color: ev.seat === 1 ? COLORS.crimsonLight : COLORS.brassBright,
              size: 2.5 + Math.random() * 2.5,
            });
          }
        } else if (ev.kind === 'wall') {
          playTone('wall', soundMutedRef.current);
        } else if (ev.kind === 'practice_target') {
          playTone('target', soundMutedRef.current);
          flashRef.current = { alpha: 0.85, color: COLORS.brass, text: 'HEDEF!' };
          for (let i = 0; i < 16; i++) {
            const ang = Math.random() * Math.PI;
            const spd = 90 + Math.random() * 260;
            sparksRef.current.push({
              x: ex,
              y: ey,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.45,
              maxLife: 0.45,
              color: i % 2 === 0 ? COLORS.brassBright : COLORS.pineLight,
              size: 4,
            });
          }
        } else if (ev.kind === 'goal') {
          playTone('goal', soundMutedRef.current);
          const scoredByMe = incoming.mySeat !== null && ev.seat === incoming.mySeat;
          flashRef.current = {
            alpha: 1,
            color: scoredByMe ? COLORS.pine : COLORS.crimson,
            text: scoredByMe ? 'GOL!' : 'GOL!',
          };
          trailRef.current.length = 0;
          for (let i = 0; i < 28; i++) {
            const ang = Math.random() * Math.PI * 2;
            const spd = 120 + Math.random() * 340;
            sparksRef.current.push({
              x: incoming.width / 2,
              y: ev.seat === 0 ? 40 : incoming.height - 40,
              vx: Math.cos(ang) * spd,
              vy: Math.sin(ang) * spd,
              life: 0.65,
              maxLife: 0.65,
              color: i % 3 === 0 ? COLORS.brassBright : ev.seat === 0 ? COLORS.pineLight : COLORS.crimsonLight,
              size: 4 + Math.random() * 3,
            });
          }
        } else if (ev.kind === 'match_end') {
          playTone('goal', soundMutedRef.current);
          flashRef.current = {
            alpha: 1,
            color: COLORS.brass,
            text: 'MAÇ BİTTİ!',
          };
        }
      }
    });

    const unsubErr = network.on('game_error', (msg) => {
      if (msg.gameType !== 'airhockey' || msg.tableId !== tableId) return;
      setErrorMsg(msg.message);
    });

    network.send({ type: 'game_join', gameType: 'airhockey', tableId });

    return () => {
      unsubState();
      unsubErr();
      network.send({ type: 'game_leave', gameType: 'airhockey', tableId });
    };
  }, [network, tableId]);

  // Keyboard fallback (WASD / Arrow keys)
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) {
        keysRef.current.add(k);
      }
    };
    const onUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, []);

  const toLogicalCoords = useCallback((clientX: number, clientY: number): { x: number; y: number } | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;

    const st = stateRef.current;
    const w = st?.width ?? DEFAULT_W;
    const h = st?.height ?? DEFAULT_H;
    const flip = st?.mySeat === 1;

    let nx = (clientX - rect.left) / rect.width;
    let ny = (clientY - rect.top) / rect.height;
    if (flip) {
      nx = 1 - nx;
      ny = 1 - ny;
    }

    const r = st?.malletRadius ?? 34;
    const rawX = nx * w;
    const rawY = ny * h;
    const mySeat = st?.mySeat ?? 0;

    const x = Math.max(r + 4, Math.min(w - r - 4, rawX));
    const minY = mySeat === 1 ? r + 4 : h / 2 + r;
    const maxY = mySeat === 1 ? h / 2 - r : h - r - 4;
    const y = Math.max(minY, Math.min(maxY, rawY));
    return { x, y };
  }, []);

  const pushMove = useCallback(
    (x: number, y: number, force = false) => {
      localMalletRef.current.x = x;
      localMalletRef.current.y = y;
      localMalletRef.current.active = true;
      const now = performance.now();
      if (!force && now - lastSendMsRef.current < 22) return;
      lastSendMsRef.current = now;
      sendAction({ type: 'move', x, y });
    },
    [sendAction]
  );

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const coords = toLogicalCoords(e.clientX, e.clientY);
    if (coords) pushMove(coords.x, coords.y, true);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.buttons === 0 && e.pointerType === 'mouse') return;
    const coords = toLogicalCoords(e.clientX, e.clientY);
    if (coords) pushMove(coords.x, coords.y);
  };

  const handlePointerUp = () => {
    localMalletRef.current.active = false;
  };

  // High-FPS Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const st = stateRef.current;
          const W = st?.width ?? DEFAULT_W;
          const H = st?.height ?? DEFAULT_H;
          const dpr = Math.min(window.devicePixelRatio || 1, 2);

          if (canvas.width !== W * dpr || canvas.height !== H * dpr) {
            canvas.width = W * dpr;
            canvas.height = H * dpr;
          }

          // Keyboard mallet step
          if (st && st.status === 'playing' && st.mySeat !== null && keysRef.current.size > 0) {
            const speed = 560;
            let dx = 0;
            let dy = 0;
            const flip = st.mySeat === 1 ? -1 : 1;
            if (keysRef.current.has('arrowleft') || keysRef.current.has('a')) dx -= 1 * flip;
            if (keysRef.current.has('arrowright') || keysRef.current.has('d')) dx += 1 * flip;
            if (keysRef.current.has('arrowup') || keysRef.current.has('w')) dy -= 1 * flip;
            if (keysRef.current.has('arrowdown') || keysRef.current.has('s')) dy += 1 * flip;
            if (dx !== 0 || dy !== 0) {
              const cur = localMalletRef.current.active
                ? localMalletRef.current
                : st.paddles[st.mySeat];
              const len = Math.hypot(dx, dy);
              const r = st.malletRadius;
              const minY = st.mySeat === 1 ? r + 4 : H / 2 + r;
              const maxY = st.mySeat === 1 ? H / 2 - r : H - r - 4;
              const nx = Math.max(r + 4, Math.min(W - r - 4, cur.x + (dx / len) * speed * dt));
              const ny = Math.max(minY, Math.min(maxY, cur.y + (dy / len) * speed * dt));
              pushMove(nx, ny);
            }
          }

          // Smooth puck interpolation
          const targetPuck = st?.puck ?? { x: W / 2, y: H / 2 };
          const lerpAlpha = 1 - Math.exp(-26 * dt);
          displayPuckRef.current.x += (targetPuck.x - displayPuckRef.current.x) * lerpAlpha;
          displayPuckRef.current.y += (targetPuck.y - displayPuckRef.current.y) * lerpAlpha;

          if (st?.status === 'playing' && st.goalPauseSec === 0) {
            trailRef.current.push({
              x: displayPuckRef.current.x,
              y: displayPuckRef.current.y,
            });
            if (trailRef.current.length > 12) trailRef.current.shift();
          } else {
            trailRef.current.length = 0;
          }

          ctx.save();
          ctx.scale(dpr, dpr);

          // Flip table 180° for seat 1 so they always defend the bottom goal
          const flip = st?.mySeat === 1;
          if (flip) {
            ctx.translate(W, H);
            ctx.rotate(Math.PI);
          }

          // ── Frost-paper Air Table Surface ──
          const bgGrad = ctx.createLinearGradient(0, 0, 0, H);
          bgGrad.addColorStop(0, COLORS.iceTop);
          bgGrad.addColorStop(0.5, '#F4EFE6');
          bgGrad.addColorStop(1, COLORS.iceBottom);
          ctx.fillStyle = bgGrad;
          ctx.fillRect(0, 0, W, H);

          // Subtle air-cushion pinhole grid
          ctx.fillStyle = 'rgba(20, 23, 28, 0.065)';
          for (let x = 28; x < W - 16; x += 28) {
            for (let y = 28; y < H - 16; y += 28) {
              ctx.beginPath();
              ctx.arc(x, y, 1.35, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // Center line & NilfCon crest circle
          ctx.strokeStyle = 'rgba(194, 65, 54, 0.36)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(0, H / 2);
          ctx.lineTo(W, H / 2);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(45, 84, 71, 0.32)';
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 84, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = 'rgba(212, 162, 89, 0.2)';
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 18, 0, Math.PI * 2);
          ctx.fill();

          // Faceoff arcs at goals
          const goalW = st?.goalWidth ?? 216;
          const goalMinX = (W - goalW) / 2;
          ctx.strokeStyle = 'rgba(45, 84, 71, 0.28)';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(W / 2, H, goalW * 0.56, Math.PI, 0);
          ctx.stroke();

          if (st?.mode === 'solo_practice') {
            // Rebound practice wall + brass target bullseye (NO AI opponent!)
            const wallY = st.practiceWallY;
            const woodGrad = ctx.createLinearGradient(0, 0, 0, wallY);
            woodGrad.addColorStop(0, '#14171C');
            woodGrad.addColorStop(1, '#242B34');
            ctx.fillStyle = woodGrad;
            ctx.fillRect(0, 0, W, wallY);

            // Diagonal editorial stripes
            ctx.strokeStyle = 'rgba(212, 162, 89, 0.14)';
            ctx.lineWidth = 8;
            for (let sx = -wallY; sx < W + wallY; sx += 34) {
              ctx.beginPath();
              ctx.moveTo(sx, 0);
              ctx.lineTo(sx + wallY, wallY);
              ctx.stroke();
            }

            // Brass bumper edge
            ctx.fillStyle = COLORS.brass;
            ctx.fillRect(0, wallY - 8, W, 8);

            // Target zone
            const tHalf = st.targetHalfW;
            ctx.fillStyle = COLORS.pine;
            ctx.fillRect(W / 2 - tHalf, wallY - 18, tHalf * 2, 18);
            ctx.strokeStyle = COLORS.brassBright;
            ctx.lineWidth = 3;
            ctx.strokeRect(W / 2 - tHalf, wallY - 18, tHalf * 2, 18);

            // Text on wall
            ctx.save();
            if (flip) {
              ctx.translate(W / 2, wallY / 2 - 4);
              ctx.rotate(Math.PI);
              ctx.translate(-W / 2, -(wallY / 2 - 4));
            }
            ctx.fillStyle = COLORS.ink;
            ctx.font = '700 18px "Plus Jakarta Sans", system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.fillText('ANTRENMAN DUVARI', W / 2, wallY / 2 - 6);
            ctx.fillStyle = COLORS.brassBright;
            ctx.font = '600 13px "JetBrains Mono", monospace';
            ctx.fillText('ORTA HEDEFE VUR +1 PUAN', W / 2, wallY / 2 + 18);
            ctx.restore();
          } else {
            // Top goal arc
            ctx.strokeStyle = 'rgba(194, 65, 54, 0.28)';
            ctx.lineWidth = 3;
            ctx.beginPath();
            ctx.arc(W / 2, 0, goalW * 0.56, 0, Math.PI);
            ctx.stroke();

            // Top Goal recess (Seat 1 defends)
            ctx.fillStyle = '#14171C';
            ctx.fillRect(goalMinX, 0, goalW, 12);
            ctx.fillStyle = COLORS.crimson;
            ctx.fillRect(goalMinX, 0, goalW, 5);
          }

          // Bottom Goal recess (Seat 0 defends)
          ctx.fillStyle = '#14171C';
          ctx.fillRect(goalMinX, H - 12, goalW, 12);
          ctx.fillStyle = COLORS.pine;
          ctx.fillRect(goalMinX, H - 5, goalW, 5);

          // Brass side rail trim
          ctx.strokeStyle = COLORS.brass;
          ctx.lineWidth = 5;
          ctx.strokeRect(2.5, 2.5, W - 5, H - 5);

          // Puck trail
          for (let i = 0; i < trailRef.current.length; i++) {
            const pt = trailRef.current[i];
            const ratio = (i + 1) / trailRef.current.length;
            ctx.fillStyle = `rgba(212, 162, 89, ${ratio * 0.24})`;
            ctx.beginPath();
            ctx.arc(pt.x, pt.y, (st?.puckRadius ?? 20) * (0.45 + ratio * 0.45), 0, Math.PI * 2);
            ctx.fill();
          }

          // ── Puck ──
          const pr = st?.puckRadius ?? 20;
          const px = displayPuckRef.current.x;
          const py = displayPuckRef.current.y;
          ctx.fillStyle = 'rgba(20, 23, 28, 0.28)';
          ctx.beginPath();
          ctx.arc(px + 2, py + 4, pr, 0, Math.PI * 2);
          ctx.fill();

          ctx.fillStyle = '#181C22';
          ctx.beginPath();
          ctx.arc(px, py, pr, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = COLORS.brass;
          ctx.lineWidth = 3.5;
          ctx.stroke();

          ctx.fillStyle = COLORS.brassBright;
          ctx.beginPath();
          ctx.arc(px, py, pr * 0.34, 0, Math.PI * 2);
          ctx.fill();

          // ── Mallets ──
          const mr = st?.malletRadius ?? 34;
          const drawMallet = (mx: number, my: number, isCrimson: boolean, isMe: boolean) => {
            // Soft outer glow for tactile clarity
            const glowGrad = ctx.createRadialGradient(mx, my, mr * 0.6, mx, my, mr * 1.45);
            glowGrad.addColorStop(
              0,
              isMe ? 'rgba(212, 162, 89, 0.42)' : isCrimson ? 'rgba(194, 65, 54, 0.25)' : 'rgba(45, 84, 71, 0.25)'
            );
            glowGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = glowGrad;
            ctx.beginPath();
            ctx.arc(mx, my, mr * 1.45, 0, Math.PI * 2);
            ctx.fill();

            // Shadow
            ctx.fillStyle = 'rgba(20, 23, 28, 0.32)';
            ctx.beginPath();
            ctx.arc(mx + 2, my + 5, mr, 0, Math.PI * 2);
            ctx.fill();

            // Rim
            ctx.fillStyle = isCrimson ? COLORS.crimson : COLORS.pine;
            ctx.beginPath();
            ctx.arc(mx, my, mr, 0, Math.PI * 2);
            ctx.fill();

            ctx.strokeStyle = isMe ? COLORS.brassBright : 'rgba(244, 239, 230, 0.65)';
            ctx.lineWidth = isMe ? 4 : 2.5;
            ctx.stroke();

            // Handle cap
            ctx.fillStyle = isCrimson ? COLORS.crimsonLight : COLORS.pineLight;
            ctx.beginPath();
            ctx.arc(mx, my, mr * 0.52, 0, Math.PI * 2);
            ctx.fill();

            ctx.fillStyle = '#F4EFE6';
            ctx.beginPath();
            ctx.arc(mx, my, mr * 0.22, 0, Math.PI * 2);
            ctx.fill();
          };

          if (st) {
            const p0 =
              st.mySeat === 0 && localMalletRef.current.active
                ? { x: localMalletRef.current.x, y: localMalletRef.current.y }
                : st.paddles[0];
            drawMallet(p0.x, p0.y, false, st.mySeat === 0);

            if (st.mode !== 'solo_practice') {
              const p1 =
                st.mySeat === 1 && localMalletRef.current.active
                  ? { x: localMalletRef.current.x, y: localMalletRef.current.y }
                  : st.paddles[1];
              drawMallet(p1.x, p1.y, true, st.mySeat === 1);
            }
          }

          // ── Spark particles ──
          for (let i = sparksRef.current.length - 1; i >= 0; i--) {
            const sp = sparksRef.current[i];
            sp.life -= dt;
            if (sp.life <= 0) {
              sparksRef.current.splice(i, 1);
              continue;
            }
            sp.x += sp.vx * dt;
            sp.y += sp.vy * dt;
            sp.vx *= 0.94;
            sp.vy *= 0.94;
            ctx.globalAlpha = Math.max(0, sp.life / sp.maxLife);
            ctx.fillStyle = sp.color;
            ctx.beginPath();
            ctx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
            ctx.fill();
          }
          ctx.globalAlpha = 1;

          // Unflip before drawing flash banner text
          if (flashRef.current.alpha > 0.01) {
            ctx.restore();
            ctx.save();
            ctx.scale(dpr, dpr);
            ctx.globalAlpha = Math.min(1, flashRef.current.alpha) * 0.28;
            ctx.fillStyle = flashRef.current.color;
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = Math.min(1, flashRef.current.alpha);
            ctx.fillStyle = '#14171C';
            ctx.fillRect(0, H / 2 - 44, W, 88);
            ctx.strokeStyle = COLORS.brass;
            ctx.lineWidth = 3;
            ctx.strokeRect(12, H / 2 - 44, W - 24, 88);
            ctx.fillStyle = COLORS.brassBright;
            ctx.font = '700 44px "Fraunces", Georgia, serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(flashRef.current.text, W / 2, H / 2 + 2);
            flashRef.current.alpha = Math.max(0, flashRef.current.alpha - dt * 1.45);
          }

          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [pushMove]);

  const mySeat = snapshot?.mySeat ?? 0;
  const seat0 = snapshot?.seats.find((s) => s.seatIndex === 0);
  const seat1 = snapshot?.seats.find((s) => s.seatIndex === 1);
  const isWaiting = !snapshot || snapshot.status === 'waiting';
  const isFinished = snapshot?.status === 'finished';
  const isSolo = snapshot?.mode === 'solo_practice';

  const handleToggleSolo = () => {
    sendAction({ type: 'set_mode', mode: isSolo ? 'pvp' : 'solo_practice' });
  };

  const handleRematch = () => {
    sendAction({ type: 'rematch' });
  };

  const winnerName =
    snapshot?.winnerSeat === 0
      ? seat0?.name ?? 'Çam Takımı'
      : snapshot?.winnerSeat === 1
      ? seat1?.name ?? 'Kızıl Takımı'
      : null;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        height: '100%',
        maxWidth: 520,
        margin: '0 auto',
        padding: '10px 12px',
        color: COLORS.ink,
        userSelect: 'none',
      }}
    >
      {/* Header & Scoreboard */}
      <div
        className="nc-panel-brass"
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '8px 12px',
          gap: 8,
        }}
      >
        <div style={{ minWidth: 0 }}>
          <div className="nc-eyebrow" style={{ fontSize: 9.5 }}>
            NilfCon Arcade · İlk {snapshot?.winScore ?? 7}
          </div>
          <div className="nc-display" style={{ fontSize: 17, fontWeight: 700, lineHeight: 1.1 }}>
            Hava Hokeyi
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '4px 12px',
            borderRadius: 999,
            background: '#14171C',
            border: '1px solid rgba(212,162,89,0.35)',
          }}
        >
          <span
            title={seat0?.name ?? 'Oyuncu 1'}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 600,
              color: '#9FD3C0',
            }}
          >
            <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS.pineLight }} />
            <span className="nc-mono" style={{ fontSize: 20, fontWeight: 700, color: COLORS.ink }}>
              {snapshot?.scores[0] ?? 0}
            </span>
          </span>
          <span style={{ color: COLORS.brass, fontWeight: 700 }}>–</span>
          {isSolo ? (
            <span
              className="nc-mono"
              style={{ fontSize: 11, color: COLORS.brassBright, fontWeight: 600 }}
            >
              SERİ {snapshot?.practiceStreak ?? 0}
            </span>
          ) : (
            <span
              title={seat1?.name ?? 'Oyuncu 2'}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                fontSize: 12,
                fontWeight: 600,
                color: '#F2A69F',
              }}
            >
              <span className="nc-mono" style={{ fontSize: 20, fontWeight: 700, color: COLORS.ink }}>
                {snapshot?.scores[1] ?? 0}
              </span>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: COLORS.crimsonLight }} />
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {snapshot && snapshot.seats.length <= 1 && (
            <button
              type="button"
              className={`nc-btn nc-btn-sm ${isSolo ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={handleToggleSolo}
              title={isSolo ? 'Arkadaş Beklemeye Dön' : 'Antrenman Duvarını Aç'}
            >
              {isSolo ? <Users size={14} /> : <Target size={14} />}
              <span className="nc-btn-label-hide-mobile">{isSolo ? 'PvP' : 'Isın'}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Hava Hokeyinden çık"
              onClick={onClose}
              style={{ width: 32, height: 32, minHeight: 32 }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="nc-error-box" style={{ width: '100%' }}>
          {errorMsg}
        </div>
      )}

      {/* Playfield Container */}
      <div
        style={{
          position: 'relative',
          flex: '1 1 auto',
          minHeight: 0,
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <div
          style={{
            position: 'relative',
            height: '100%',
            maxHeight: '68dvh',
            aspectRatio: `${snapshot?.width ?? DEFAULT_W} / ${snapshot?.height ?? DEFAULT_H}`,
            borderRadius: 16,
            padding: 6,
            background: 'linear-gradient(160deg, #272D36, #14171C)',
            border: '2px solid rgba(212, 162, 89, 0.55)',
            boxShadow: '0 20px 50px rgba(0,0,0,0.55)',
          }}
        >
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            style={{
              width: '100%',
              height: '100%',
              display: 'block',
              borderRadius: 11,
              touchAction: 'none',
              cursor: snapshot?.status === 'playing' ? 'none' : 'default',
            }}
          />

          {/* Waiting Lobby Overlay — NO AI bots! */}
          {isWaiting && (
            <div
              style={{
                position: 'absolute',
                inset: 6,
                borderRadius: 11,
                background: 'rgba(20, 23, 28, 0.86)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 20,
                gap: 12,
              }}
            >
              <Shield size={32} color={COLORS.brass} />
              <div>
                <div className="nc-eyebrow" style={{ fontSize: 10 }}>
                  Gerçek Arkadaş Düellosu
                </div>
                <h3 className="nc-display" style={{ margin: '4px 0', fontSize: 24, color: COLORS.ink }}>
                  Arkadaşını Bekle
                </h3>
                <p style={{ margin: 0, fontSize: 12.5, color: COLORS.muted, maxWidth: 260 }}>
                  {!network
                    ? 'Sunucuya bağlanılıyor. Bağlantı sağlandığında masa otomatik açılır.'
                    : 'Masada 2 gerçek oyuncu olduğunda karşılaşma başlar. Bot rakip yoktur!'}
                </p>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                  width: '100%',
                  maxWidth: 230,
                }}
              >
                {[seat0, seat1].map((seat, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      borderRadius: 8,
                      background: '#1C2128',
                      border: `1px solid ${seat ? (idx === 0 ? COLORS.pineLight : COLORS.crimsonLight) : 'rgba(244,239,230,0.12)'}`,
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ color: idx === 0 ? '#9FD3C0' : '#F2A69F', fontWeight: 600 }}>
                      {idx === 0 ? 'Çam Tarafı' : 'Kızıl Taraf'}
                    </span>
                    <span style={{ color: seat ? COLORS.ink : COLORS.muted }}>
                      {seat
                        ? `${seat.name}${seat.playerId === playerId ? ' (Sen)' : seat.connected ? '' : ' · Bağlanıyor'}`
                        : 'Boş'}
                    </span>
                  </div>
                ))}
              </div>

              {network && (
                <button
                  type="button"
                  className="nc-btn nc-btn-primary"
                  onClick={() => sendAction({ type: 'set_mode', mode: 'solo_practice' })}
                  style={{ marginTop: 4, minHeight: 42 }}
                >
                  <Target size={16} />
                  Antrenman Duvarında Isın
                </button>
              )}
            </div>
          )}

          {/* Match Finished Overlay */}
          {isFinished && snapshot && (
            <div
              style={{
                position: 'absolute',
                inset: 6,
                borderRadius: 11,
                background: 'rgba(20, 23, 28, 0.88)',
                backdropFilter: 'blur(6px)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                padding: 20,
                gap: 12,
              }}
            >
              <div className="nc-eyebrow">Maç Sonucu</div>
              <h3 className="nc-display" style={{ margin: 0, fontSize: 28, color: COLORS.brassBright }}>
                {snapshot.winnerSeat === mySeat ? 'Kazandın!' : `${winnerName ?? 'Rakip'} Kazandı`}
              </h3>
              <div className="nc-mono" style={{ fontSize: 32, fontWeight: 700, color: COLORS.ink }}>
                {snapshot.scores[0]} – {snapshot.scores[1]}
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                <button type="button" className="nc-btn nc-btn-primary" onClick={handleRematch}>
                  <RefreshCw size={15} />
                  Rövanş
                </button>
                {onClose && (
                  <button type="button" className="nc-btn nc-btn-ghost" onClick={onClose}>
                    Masadan Kalk
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Helper Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          fontSize: 11.5,
          color: COLORS.muted,
          padding: '0 4px',
        }}
      >
        <span>
          {isSolo
            ? `Antrenman · En İyi Seri: ${snapshot?.practiceBestStreak ?? 0}`
            : `Sen: ${mySeat === 1 ? 'Kızıl (Altına çevrildi)' : 'Çam'}`}
        </span>
        <span>Parmağını / fareyi kaydır (WASD destekli)</span>
      </div>
    </div>
  );
};
