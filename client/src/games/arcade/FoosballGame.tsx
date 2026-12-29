import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, Target, Users, X, Zap } from 'lucide-react';
import type { NetworkClient } from '@/network/NetworkClient';
import { useGameStore } from '@/store/useGameStore';

type ArcadeMode = 'pvp' | 'solo_practice';
type RodRole = 'gk' | 'def' | 'mid' | 'fwd';
type RodFilter = 'all' | RodRole;
type ArcadeEventKind =
  | 'none'
  | 'start'
  | 'hit'
  | 'wall'
  | 'goal'
  | 'practice_target'
  | 'match_end';

interface FoosballSeat {
  playerId: string;
  name: string;
  seatIndex: number;
  connected: boolean;
}

interface FoosballRod {
  rodIndex: number;
  team: 0 | 1;
  role: RodRole;
  x: number;
  playerCount: number;
  spacing: number;
  maxOffset: number;
  active: boolean;
  offsetY: number;
  targetOffsetY: number;
  vy: number;
  spinAngle: number;
  spinVel: number;
  kickTimer: number;
  kickDir: number;
}

interface FoosballSnapshot {
  gameType: 'foosball';
  tableId: string;
  label: string;
  mode: ArcadeMode;
  status: 'waiting' | 'playing' | 'finished';
  width: number;
  height: number;
  goalHeight: number;
  ballRadius: number;
  winScore: number;
  practiceWallX: number;
  targetHalfH: number;
  ball: { x: number; y: number; vx: number; vy: number };
  rods: FoosballRod[];
  scores: [number, number];
  winnerSeat: number | null;
  goalPauseSec: number;
  lastScorerTeam: number | null;
  practiceHits: number;
  practiceStreak: number;
  practiceBestStreak: number;
  seats: FoosballSeat[];
  eventSeq: number;
  lastEvent: {
    kind: ArcadeEventKind;
    intensity: number;
    team?: number;
    x?: number;
    y?: number;
  };
  mySeat: number | null;
  myTeam: 0 | 1 | null;
}

interface ConfettiParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

export interface FoosballGameProps {
  tableId?: string;
  network?: NetworkClient | null;
  playerId?: string | null;
  playerName?: string;
  onClose?: () => void;
}

const DEFAULT_W = 920;
const DEFAULT_H = 560;

const COLORS = {
  woodDark: '#2A1D15',
  woodMid: '#4A3121',
  pitchA: '#2D5447',
  pitchB: '#26473C',
  brass: '#D4A259',
  brassBright: '#E8C27A',
  pine: '#2D5447',
  pineLight: '#528A75',
  crimson: '#C24136',
  crimsonLight: '#DC5B50',
  chalk: 'rgba(244, 239, 230, 0.72)',
  ink: '#F4EFE6',
  muted: '#B3ACA0',
};

const ROD_FILTER_LABELS: { id: RodFilter; label: string; key: string }[] = [
  { id: 'all', label: 'Tümü', key: '1' },
  { id: 'gk', label: 'Kaleci', key: '2' },
  { id: 'def', label: 'Defans', key: '3' },
  { id: 'mid', label: 'Orta', key: '4' },
  { id: 'fwd', label: 'Forvet', key: '5' },
];

function playFoosSound(kind: 'kick' | 'wall' | 'goal' | 'target', muted: boolean): void {
  if (muted || typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    if (kind === 'kick') {
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(65, now + 0.08);
      g.gain.setValueAtTime(0.24, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.1);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.11);
    } else if (kind === 'wall') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(130, now);
      osc.frequency.exponentialRampToValueAtTime(75, now + 0.06);
      g.gain.setValueAtTime(0.11, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.08);
    } else if (kind === 'target') {
      osc.type = 'sine';
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.setValueAtTime(783.99, now + 0.07);
      g.gain.setValueAtTime(0.18, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    } else {
      // Classic brass goal horn chord
      const freqs = [293.66, 369.99, 440];
      freqs.forEach((f) => {
        const o = ctx.createOscillator();
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1200;
        const og = ctx.createGain();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(f, now);
        og.gain.setValueAtTime(0.08, now);
        og.gain.exponentialRampToValueAtTime(0.001, now + 0.72);
        o.connect(lp);
        lp.connect(og);
        og.connect(ctx.destination);
        o.start(now);
        o.stop(now + 0.75);
      });
    }
    window.setTimeout(() => ctx.close().catch(() => {}), 850);
  } catch {
    // Ignore audio errors
  }
}

export const FoosballGame: React.FC<FoosballGameProps> = ({
  tableId = 'foosball-1',
  network = null,
  playerId: playerIdProp,
  onClose,
}) => {
  const storePlayerId = useGameStore((s) => s.playerId);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const playerId = playerIdProp ?? storePlayerId;

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef<FoosballSnapshot | null>(null);
  const displayBallRef = useRef({ x: DEFAULT_W / 2, y: DEFAULT_H / 2 });
  const dragNormYRef = useRef(0);
  const dragStartRef = useRef<{ y: number; startNorm: number; time: number; moved: boolean } | null>(null);
  const lastEventSeqRef = useRef(0);
  const lastSlideSendMsRef = useRef(0);
  const particlesRef = useRef<ConfettiParticle[]>([]);
  const flashRef = useRef<{ alpha: number; color: string; text: string }>({
    alpha: 0,
    color: COLORS.brass,
    text: '',
  });
  const keysRef = useRef<Set<string>>(new Set());
  const soundMutedRef = useRef(soundMuted);
  soundMutedRef.current = soundMuted;

  const [snapshot, setSnapshot] = useState<FoosballSnapshot | null>(null);
  const [rodFilter, setRodFilter] = useState<RodFilter>('all');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const rodFilterRef = useRef<RodFilter>('all');
  rodFilterRef.current = rodFilter;

  const sendAction = useCallback(
    (payload: Record<string, unknown>) => {
      if (!network) return;
      network.send({
        type: 'game_action',
        gameType: 'foosball',
        tableId,
        payload,
      });
    },
    [network, tableId]
  );

  const triggerKick = useCallback(() => {
    const f = rodFilterRef.current;
    sendAction({
      type: 'kick',
      ...(f !== 'all' ? { rodGroup: f } : {}),
    });
    playFoosSound('kick', soundMutedRef.current);
  }, [sendAction]);

  const sendSlide = useCallback(
    (norm: number, force = false) => {
      const clamped = Math.max(-1, Math.min(1, norm));
      dragNormYRef.current = clamped;
      const now = performance.now();
      if (!force && now - lastSlideSendMsRef.current < 24) return;
      lastSlideSendMsRef.current = now;
      const f = rodFilterRef.current;
      sendAction({
        type: 'slide',
        offsetY: clamped,
        normalized: true,
        ...(f !== 'all' ? { rodGroup: f } : {}),
      });
    },
    [sendAction]
  );

  // Join & subscribe
  useEffect(() => {
    if (!network) return;

    const unsubState = network.on('game_state', (msg) => {
      if (msg.gameType !== 'foosball' || msg.tableId !== tableId) return;
      const incoming = msg.state as unknown as FoosballSnapshot;
      stateRef.current = incoming;
      setSnapshot(incoming);
      setErrorMsg(null);

      if (incoming.eventSeq > lastEventSeqRef.current) {
        lastEventSeqRef.current = incoming.eventSeq;
        const ev = incoming.lastEvent;
        if (ev.kind === 'hit') {
          playFoosSound('kick', soundMutedRef.current);
        } else if (ev.kind === 'wall') {
          playFoosSound('wall', soundMutedRef.current);
        } else if (ev.kind === 'practice_target') {
          playFoosSound('target', soundMutedRef.current);
          flashRef.current = { alpha: 0.9, color: COLORS.brass, text: 'HEDEF!' };
          for (let i = 0; i < 18; i++) {
            particlesRef.current.push({
              x: incoming.practiceWallX - 8,
              y: ev.y ?? incoming.height / 2,
              vx: -(120 + Math.random() * 260),
              vy: (Math.random() - 0.5) * 280,
              life: 0.55,
              maxLife: 0.55,
              color: i % 2 === 0 ? COLORS.brassBright : COLORS.ink,
              size: 4 + Math.random() * 3,
            });
          }
        } else if (ev.kind === 'goal') {
          playFoosSound('goal', soundMutedRef.current);
          flashRef.current = {
            alpha: 1,
            color: ev.team === 0 ? COLORS.pineLight : COLORS.crimson,
            text: 'GOOOL!',
          };
          const gx = ev.team === 0 ? incoming.width - 30 : 30;
          for (let i = 0; i < 34; i++) {
            particlesRef.current.push({
              x: gx,
              y: incoming.height / 2 + (Math.random() - 0.5) * 100,
              vx: (ev.team === 0 ? -1 : 1) * (100 + Math.random() * 340),
              vy: (Math.random() - 0.5) * 360,
              life: 0.85,
              maxLife: 0.85,
              color:
                i % 3 === 0
                  ? COLORS.brassBright
                  : ev.team === 0
                  ? COLORS.pineLight
                  : COLORS.crimsonLight,
              size: 4 + Math.random() * 4,
            });
          }
        } else if (ev.kind === 'match_end') {
          playFoosSound('goal', soundMutedRef.current);
          flashRef.current = { alpha: 1, color: COLORS.brass, text: 'MAÇ BİTTİ!' };
        }
      }
    });

    const unsubErr = network.on('game_error', (msg) => {
      if (msg.gameType !== 'foosball' || msg.tableId !== tableId) return;
      setErrorMsg(msg.message);
    });

    network.send({ type: 'game_join', gameType: 'foosball', tableId });

    return () => {
      unsubState();
      unsubErr();
      network.send({ type: 'game_leave', gameType: 'foosball', tableId });
    };
  }, [network, tableId]);

  // Keyboard controls: W/S/Arrows slide, Space kick, 1-5 rod group
  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === ' ') {
        e.preventDefault();
        triggerKick();
        return;
      }
      if (['arrowup', 'arrowdown', 'w', 's'].includes(k)) {
        e.preventDefault();
        keysRef.current.add(k);
        return;
      }
      if (k === '1') setRodFilter('all');
      if (k === '2') setRodFilter('gk');
      if (k === '3') setRodFilter('def');
      if (k === '4') setRodFilter('mid');
      if (k === '5') setRodFilter('fwd');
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
  }, [triggerKick]);

  // Pointer drag slide + quick tap spin kick
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = {
      y: e.clientY,
      startNorm: dragNormYRef.current,
      time: performance.now(),
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ds = dragStartRef.current;
    if (!ds) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const dy = e.clientY - ds.y;
    if (Math.abs(dy) > 5) ds.moved = true;
    const deltaNorm = (dy / Math.max(120, rect.height * 0.42));
    sendSlide(ds.startNorm + deltaNorm);
  };

  const handlePointerUp = () => {
    const ds = dragStartRef.current;
    dragStartRef.current = null;
    if (ds && !ds.moved && performance.now() - ds.time < 260) {
      triggerKick();
    }
  };

  // Render Loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      // Keyboard continuous rod slide
      if (keysRef.current.size > 0 && stateRef.current?.status === 'playing') {
        let dir = 0;
        if (keysRef.current.has('arrowup') || keysRef.current.has('w')) dir -= 1;
        if (keysRef.current.has('arrowdown') || keysRef.current.has('s')) dir += 1;
        if (dir !== 0) {
          sendSlide(dragNormYRef.current + dir * dt * 2.6);
        }
      }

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

          const targetBall = st?.ball ?? { x: W / 2, y: H / 2 };
          const lerpAlpha = 1 - Math.exp(-26 * dt);
          displayBallRef.current.x += (targetBall.x - displayBallRef.current.x) * lerpAlpha;
          displayBallRef.current.y += (targetBall.y - displayBallRef.current.y) * lerpAlpha;

          ctx.save();
          ctx.scale(dpr, dpr);

          // ── Wooden Outer Cabinet Frame ──
          ctx.fillStyle = COLORS.woodDark;
          ctx.fillRect(0, 0, W, H);

          // Mowed pine pitch stripes
          const stripeW = (W - 28) / 10;
          for (let i = 0; i < 10; i++) {
            ctx.fillStyle = i % 2 === 0 ? COLORS.pitchA : COLORS.pitchB;
            ctx.fillRect(14 + i * stripeW, 14, stripeW + 0.5, H - 28);
          }

          // Pitch chalk markings
          ctx.strokeStyle = COLORS.chalk;
          ctx.lineWidth = 3;
          ctx.strokeRect(20, 20, W - 40, H - 40);

          // Halfway line & center circle
          ctx.beginPath();
          ctx.moveTo(W / 2, 20);
          ctx.lineTo(W / 2, H - 20);
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 74, 0, Math.PI * 2);
          ctx.stroke();

          ctx.fillStyle = COLORS.chalk;
          ctx.beginPath();
          ctx.arc(W / 2, H / 2, 5, 0, Math.PI * 2);
          ctx.fill();

          // Left penalty box
          const boxH = 260;
          const boxW = 132;
          ctx.strokeRect(20, (H - boxH) / 2, boxW, boxH);

          // Left Goal mouth (Team 0 Pine)
          const goalH = st?.goalHeight ?? 188;
          const goalMinY = (H - goalH) / 2;
          ctx.fillStyle = '#121519';
          ctx.fillRect(0, goalMinY, 16, goalH);
          ctx.fillStyle = COLORS.pineLight;
          ctx.fillRect(0, goalMinY, 6, goalH);
          ctx.strokeStyle = COLORS.brass;
          ctx.lineWidth = 3;
          ctx.strokeRect(0, goalMinY, 16, goalH);

          if (st?.mode === 'solo_practice') {
            // Wooden Rebound Practice Wall on the right (NO AI opponent!)
            const wallX = st.practiceWallX;
            ctx.fillStyle = '#1B2027';
            ctx.fillRect(wallX, 14, W - wallX, H - 28);
            ctx.fillStyle = COLORS.brass;
            ctx.fillRect(wallX, 14, 7, H - 28);

            const tHalf = st.targetHalfH;
            ctx.fillStyle = COLORS.crimson;
            ctx.fillRect(wallX + 2, H / 2 - tHalf, 16, tHalf * 2);
            ctx.strokeStyle = COLORS.brassBright;
            ctx.lineWidth = 2.5;
            ctx.strokeRect(wallX + 2, H / 2 - tHalf, 16, tHalf * 2);
          } else {
            // Right penalty box
            ctx.strokeStyle = COLORS.chalk;
            ctx.lineWidth = 3;
            ctx.strokeRect(W - 20 - boxW, (H - boxH) / 2, boxW, boxH);

            // Right Goal mouth (Team 1 Crimson)
            ctx.fillStyle = '#121519';
            ctx.fillRect(W - 16, goalMinY, 16, goalH);
            ctx.fillStyle = COLORS.crimsonLight;
            ctx.fillRect(W - 6, goalMinY, 6, goalH);
            ctx.strokeStyle = COLORS.brass;
            ctx.lineWidth = 3;
            ctx.strokeRect(W - 16, goalMinY, 16, goalH);
          }

          // Corner brass triangle ramps
          ctx.fillStyle = '#382519';
          const cSz = 42;
          const corners = [
            [[14, 14], [14 + cSz, 14], [14, 14 + cSz]],
            [[14, H - 14], [14 + cSz, H - 14], [14, H - 14 - cSz]],
            ...(st?.mode === 'pvp'
              ? [
                  [[W - 14, 14], [W - 14 - cSz, 14], [W - 14, 14 + cSz]],
                  [[W - 14, H - 14], [W - 14 - cSz, H - 14], [W - 14, H - 14 - cSz]],
                ]
              : []),
          ];
          for (const tri of corners) {
            ctx.beginPath();
            ctx.moveTo(tri[0][0], tri[0][1]);
            ctx.lineTo(tri[1][0], tri[1][1]);
            ctx.lineTo(tri[2][0], tri[2][1]);
            ctx.closePath();
            ctx.fill();
            ctx.strokeStyle = 'rgba(212,162,89,0.45)';
            ctx.lineWidth = 2;
            ctx.stroke();
          }

          // ── Steel Rods & Wooden Figures ──
          const rods = st?.rods ?? [];
          const myTeam = st?.myTeam;
          const curFilter = rodFilterRef.current;

          for (const rod of rods) {
            if (!rod.active) continue;
            const isMine = myTeam !== null && myTeam !== undefined && rod.team === myTeam;
            const isSelected = isMine && (curFilter === 'all' || curFilter === rod.role);

            // Rod shadow
            ctx.fillStyle = 'rgba(0,0,0,0.28)';
            ctx.fillRect(rod.x - 1, 14, 8, H - 28);

            // Metallic steel rod
            const rodGrad = ctx.createLinearGradient(rod.x - 4, 0, rod.x + 4, 0);
            rodGrad.addColorStop(0, '#6E747C');
            rodGrad.addColorStop(0.45, '#E4E7EA');
            rodGrad.addColorStop(1, '#555A61');
            ctx.fillStyle = rodGrad;
            ctx.fillRect(rod.x - 3.5, 0, 7, H);

            // Ribbed rubber grip indicator on top/bottom border
            ctx.fillStyle = isSelected ? COLORS.brass : isMine ? COLORS.ink : '#252930';
            ctx.fillRect(rod.x - 7, rod.team === 0 ? H - 18 : 2, 14, 16);

            // Figures along rod
            const centerY = H / 2 + rod.offsetY;
            const startOffset = -((rod.playerCount - 1) * rod.spacing) / 2;
            const kickExtension = rod.kickTimer > 0 ? Math.sin(rod.spinAngle) * 20 : 0;

            for (let i = 0; i < rod.playerCount; i++) {
              const fy = centerY + startOffset + i * rod.spacing;

              // Kick motion arc flash
              if (rod.kickTimer > 0) {
                ctx.fillStyle =
                  rod.team === 0
                    ? 'rgba(212, 162, 89, 0.25)'
                    : 'rgba(244, 239, 230, 0.2)';
                ctx.beginPath();
                ctx.ellipse(
                  rod.x + rod.kickDir * 14,
                  fy,
                  18,
                  16,
                  0,
                  0,
                  Math.PI * 2
                );
                ctx.fill();
              }

              // Figure shadow
              ctx.fillStyle = 'rgba(0,0,0,0.34)';
              ctx.beginPath();
              ctx.roundRect(rod.x - 9 + kickExtension * 0.4, fy - 16, 18, 36, 6);
              ctx.fill();

              // Extended wooden boot during spin-kick
              ctx.fillStyle = '#181C22';
              ctx.beginPath();
              ctx.roundRect(
                rod.x - 7 + kickExtension,
                fy - 7,
                14 + Math.abs(kickExtension) * 0.35,
                14,
                3
              );
              ctx.fill();

              // Jersey shoulders
              ctx.fillStyle = rod.team === 0 ? COLORS.pineLight : COLORS.crimson;
              ctx.strokeStyle = isSelected ? COLORS.brassBright : 'rgba(244,239,230,0.7)';
              ctx.lineWidth = isSelected ? 2.5 : 1.5;
              ctx.beginPath();
              ctx.roundRect(rod.x - 10, fy - 19, 20, 38, 6);
              ctx.fill();
              ctx.stroke();

              // Top-down head with warm skin tone & jersey collar
              ctx.fillStyle = '#E8C5A5';
              ctx.beginPath();
              ctx.arc(rod.x, fy, 7.2, 0, Math.PI * 2);
              ctx.fill();
              ctx.fillStyle = rod.team === 0 ? '#182F27' : '#6A1F18';
              ctx.beginPath();
              ctx.arc(rod.x, fy, 4.5, 0, Math.PI * 2);
              ctx.fill();
            }
          }

          // ── Foosball Ball ──
          const br = st?.ballRadius ?? 13;
          const bx = displayBallRef.current.x;
          const by = displayBallRef.current.y;

          ctx.fillStyle = 'rgba(0,0,0,0.34)';
          ctx.beginPath();
          ctx.arc(bx + 2, by + 4, br, 0, Math.PI * 2);
          ctx.fill();

          const ballGrad = ctx.createRadialGradient(bx - 4, by - 4, 2, bx, by, br);
          ballGrad.addColorStop(0, '#FFFFFF');
          ballGrad.addColorStop(0.75, '#F4EFE6');
          ballGrad.addColorStop(1, '#CFC6B6');
          ctx.fillStyle = ballGrad;
          ctx.beginPath();
          ctx.arc(bx, by, br, 0, Math.PI * 2);
          ctx.fill();

          ctx.strokeStyle = '#181C22';
          ctx.lineWidth = 1.6;
          ctx.stroke();

          // ── Confetti Particles ──
          for (let i = particlesRef.current.length - 1; i >= 0; i--) {
            const p = particlesRef.current[i];
            p.life -= dt;
            if (p.life <= 0) {
              particlesRef.current.splice(i, 1);
              continue;
            }
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= 0.96;
            p.vy *= 0.96;
            ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
            ctx.fillStyle = p.color;
            ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size * 0.7);
          }
          ctx.globalAlpha = 1;

          // Goal Horn Burst Flash
          if (flashRef.current.alpha > 0.01) {
            ctx.globalAlpha = Math.min(1, flashRef.current.alpha) * 0.25;
            ctx.fillStyle = flashRef.current.color;
            ctx.fillRect(0, 0, W, H);
            ctx.globalAlpha = Math.min(1, flashRef.current.alpha);
            ctx.fillStyle = 'rgba(20, 23, 28, 0.92)';
            ctx.fillRect(W / 2 - 190, H / 2 - 48, 380, 96);
            ctx.strokeStyle = COLORS.brass;
            ctx.lineWidth = 3;
            ctx.strokeRect(W / 2 - 190, H / 2 - 48, 380, 96);
            ctx.fillStyle = COLORS.brassBright;
            ctx.font = '700 46px "Fraunces", Georgia, serif';
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(flashRef.current.text, W / 2, H / 2 + 2);
            flashRef.current.alpha = Math.max(0, flashRef.current.alpha - dt * 1.3);
          }

          ctx.restore();
        }
      }

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [sendSlide]);

  const isWaiting = !snapshot || snapshot.status === 'waiting';
  const isFinished = snapshot?.status === 'finished';
  const isSolo = snapshot?.mode === 'solo_practice';
  const myTeam = snapshot?.myTeam ?? 0;

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
        width: '100%',
        maxWidth: 960,
        margin: '0 auto',
        padding: '10px 12px',
        color: COLORS.ink,
        userSelect: 'none',
      }}
    >
      {/* Scoreboard Header */}
      <div
        className="nc-panel-brass"
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '8px 14px',
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div className="nc-eyebrow" style={{ fontSize: 9.5 }}>
            NilfCon Arcade · İlk {snapshot?.winScore ?? 5}
          </div>
          <div className="nc-display" style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.1 }}>
            Langırt Masası
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '5px 16px',
            borderRadius: 999,
            background: '#14171C',
            border: '1px solid rgba(212,162,89,0.4)',
          }}
        >
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span style={{ width: 9, height: 9, borderRadius: '50%', background: COLORS.pineLight }} />
            <span style={{ fontSize: 11.5, color: '#9FD3C0', fontWeight: 600 }}>Çam</span>
            <span className="nc-mono" style={{ fontSize: 22, fontWeight: 700 }}>
              {snapshot?.scores[0] ?? 0}
            </span>
          </span>
          <span style={{ color: COLORS.brass, fontWeight: 700 }}>–</span>
          {isSolo ? (
            <span className="nc-mono" style={{ fontSize: 12, color: COLORS.brassBright, fontWeight: 700 }}>
              SERİ {snapshot?.practiceStreak ?? 0}
            </span>
          ) : (
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
              <span className="nc-mono" style={{ fontSize: 22, fontWeight: 700 }}>
                {snapshot?.scores[1] ?? 0}
              </span>
              <span style={{ fontSize: 11.5, color: '#F2A69F', fontWeight: 600 }}>Kızıl</span>
              <span style={{ width: 9, height: 9, borderRadius: '50%', background: COLORS.crimsonLight }} />
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: 6 }}>
          {snapshot && snapshot.seats.length <= 1 && (
            <button
              type="button"
              className={`nc-btn nc-btn-sm ${isSolo ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={() => sendAction({ type: 'set_mode', mode: isSolo ? 'pvp' : 'solo_practice' })}
            >
              {isSolo ? <Users size={14} /> : <Target size={14} />}
              <span>{isSolo ? 'Arkadaş Bekle' : 'Duvar Antrenmanı'}</span>
            </button>
          )}
          {onClose && (
            <button
              type="button"
              className="nc-btn nc-btn-ghost nc-btn-icon"
              aria-label="Langırttan çık"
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

      {/* Wooden Table Viewport */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: `${snapshot?.width ?? DEFAULT_W} / ${snapshot?.height ?? DEFAULT_H}`,
          maxHeight: '58dvh',
          margin: '0 auto',
          borderRadius: 14,
          padding: 7,
          background: 'linear-gradient(155deg, #543724, #281B12)',
          border: '2px solid rgba(212, 162, 89, 0.55)',
          boxShadow: '0 22px 54px rgba(0,0,0,0.58)',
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
            borderRadius: 8,
            touchAction: 'none',
            cursor: snapshot?.status === 'playing' ? 'ns-resize' : 'default',
          }}
        />

        {/* Waiting Overlay — ZERO AI Bots */}
        {isWaiting && (
          <div
            style={{
              position: 'absolute',
              inset: 7,
              borderRadius: 8,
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
            <div className="nc-eyebrow">1v1 veya 2v2 Gerçek Arkadaşlar</div>
            <h3 className="nc-display" style={{ margin: 0, fontSize: 26, color: COLORS.ink }}>
              Arkadaşını Bekle
            </h3>
            <p style={{ margin: 0, fontSize: 12.5, color: COLORS.muted, maxWidth: 320 }}>
              {!network
                ? 'Sunucu bağlantısı bekleniyor.'
                : 'Çam ve Kızıl takımlarında en az birer gerçek arkadaş oturduğunda maç başlar. Bot rakip yoktur!'}
            </p>

            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
              {[0, 1].map((team) => {
                const members = snapshot?.seats.filter((s) => s.seatIndex % 2 === team) ?? [];
                return (
                  <div
                    key={team}
                    style={{
                      minWidth: 150,
                      padding: '8px 12px',
                      borderRadius: 10,
                      background: '#1C2128',
                      border: `1px solid ${team === 0 ? COLORS.pineLight : COLORS.crimsonLight}`,
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: team === 0 ? '#9FD3C0' : '#F2A69F',
                        marginBottom: 4,
                      }}
                    >
                      {team === 0 ? 'Çam Takımı (Sol)' : 'Kızıl Takımı (Sağ)'}
                    </div>
                    {members.length === 0 ? (
                      <div style={{ fontSize: 12, color: COLORS.muted }}>Boş</div>
                    ) : (
                      members.map((m) => (
                        <div key={m.playerId} style={{ fontSize: 12.5, color: COLORS.ink }}>
                          {m.name}
                          {m.playerId === playerId ? ' (Sen)' : m.connected ? '' : ' · Bağlanıyor'}
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
            </div>

            {network && (
              <button
                type="button"
                className="nc-btn nc-btn-primary"
                onClick={() => sendAction({ type: 'set_mode', mode: 'solo_practice' })}
                style={{ minHeight: 42, marginTop: 4 }}
              >
                <Target size={16} />
                Antrenman Duvarında Şut Çalış
              </button>
            )}
          </div>
        )}

        {/* Finished Overlay */}
        {isFinished && snapshot && (
          <div
            style={{
              position: 'absolute',
              inset: 7,
              borderRadius: 8,
              background: 'rgba(20, 23, 28, 0.88)',
              backdropFilter: 'blur(6px)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              textAlign: 'center',
              gap: 12,
              padding: 20,
            }}
          >
            <div className="nc-eyebrow">Maç Sonucu</div>
            <h3 className="nc-display" style={{ margin: 0, fontSize: 28, color: COLORS.brassBright }}>
              {snapshot.winnerSeat === myTeam
                ? 'Takımın Kazandı!'
                : snapshot.winnerSeat === 0
                ? 'Çam Takımı Kazandı'
                : 'Kızıl Takımı Kazandı'}
            </h3>
            <div className="nc-mono" style={{ fontSize: 32, fontWeight: 700 }}>
              {snapshot.scores[0]} – {snapshot.scores[1]}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                type="button"
                className="nc-btn nc-btn-primary"
                onClick={() => sendAction({ type: 'rematch' })}
              >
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

      {/* Controls Bar (Mobile & Desktop Friendly) */}
      <div
        className="nc-panel"
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          padding: '8px 12px',
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          {ROD_FILTER_LABELS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`nc-btn nc-btn-sm ${rodFilter === item.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
              onClick={() => setRodFilter(item.id)}
              style={{ minHeight: 36 }}
            >
              <span>{item.label}</span>
              <span className="nc-mono" style={{ opacity: 0.6, fontSize: 10 }}>
                {item.key}
              </span>
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto' }}>
          <span style={{ fontSize: 11.5, color: COLORS.muted }}>
            {isSolo
              ? `En iyi seri: ${snapshot?.practiceBestStreak ?? 0}`
              : 'Sürükle: kaydır · Dokun / Space: şut'}
          </span>
          <button
            type="button"
            className="nc-btn nc-btn-primary"
            onPointerDown={(e) => {
              e.preventDefault();
              triggerKick();
            }}
            style={{ minHeight: 44, minWidth: 104, fontWeight: 700 }}
          >
            <Zap size={16} />
            ŞUT!
          </button>
        </div>
      </div>
    </div>
  );
};
