import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Crosshair,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Ticket,
  Trophy,
  X,
} from 'lucide-react';
import { useGameStore } from '@/store/useGameStore';

export interface FairgroundGamesProps {
  isOpen?: boolean;
  onClose: () => void;
  onTicketsEarned: (amount: number) => void;
  currentTickets?: number;
}

type FairgroundTab = 'shooting' | 'ringtoss';

// ─── Web Audio Procedural Feedback (no external assets required) ─────────────
class FairgroundAudio {
  private ctx: AudioContext | null = null;

  private ensureCtx(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  playShot(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240, t);
    osc.frequency.exponentialRampToValueAtTime(58, t + 0.08);
    g.gain.setValueAtTime(0.18, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.09);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.1);
  }

  playDing(combo = 1, isGolden = false): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const base = isGolden ? 1046 : 740 + Math.min(combo, 5) * 90;
    const notes = isGolden ? [base, base * 1.25, base * 1.5] : [base, base * 1.33];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, t + i * 0.055);
      g.gain.setValueAtTime(isGolden ? 0.18 : 0.14, t + i * 0.055);
      g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.055 + 0.28);
      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t + i * 0.055);
      osc.stop(t + i * 0.055 + 0.3);
    });
  }

  playRingThrow(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(190, t);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.12);
    g.gain.setValueAtTime(0.08, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.13);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.14);
  }

  playGlassClink(): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(1480, t);
    osc.frequency.exponentialRampToValueAtTime(920, t + 0.11);
    g.gain.setValueAtTime(0.09, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.13);
  }

  dispose(): void {
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}

// ─── Shared Canvas Drawing Helpers ───────────────────────────────────────────
function drawAwningAndLights(
  ctx: CanvasRenderingContext2D,
  w: number,
  timeSec: number
): void {
  const stripeW = Math.max(26, w / 16);
  const count = Math.ceil(w / stripeW) + 1;
  const canopyH = 38;

  for (let i = 0; i < count; i++) {
    const x = i * stripeW;
    ctx.fillStyle = i % 2 === 0 ? '#C24136' : '#F4EFE6';
    ctx.fillRect(x, 0, stripeW + 1, canopyH - 10);
    ctx.beginPath();
    ctx.arc(x + stripeW / 2, canopyH - 10, stripeW / 2, 0, Math.PI);
    ctx.fill();
  }

  // Brass scalloped trim line
  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, canopyH - 10);
  ctx.lineTo(w, canopyH - 10);
  ctx.stroke();

  // Warm fairy lights
  const bulbs = 11;
  for (let i = 0; i < bulbs; i++) {
    const bx = ((i + 0.5) / bulbs) * w;
    const by = canopyH + 2 + Math.sin((i / bulbs) * Math.PI) * 8;
    const flicker = 0.78 + Math.sin(timeSec * 3.2 + i * 1.4) * 0.22;
    const glow = ctx.createRadialGradient(bx, by, 1, bx, by, 13);
    glow.addColorStop(0, `rgba(255, 224, 152, ${0.85 * flicker})`);
    glow.addColorStop(1, 'rgba(212, 162, 89, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(bx, by, 13, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#FFE4A3';
    ctx.beginPath();
    ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

interface FloatingPopup {
  x: number;
  y: number;
  text: string;
  color: string;
  life: number;
  maxLife: number;
}

interface CanvasParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  life: number;
  maxLife: number;
}

// ═════════════════════════════════════════════════════════════════════════════
// 1. HEDEF ATIŞI — 45s Shooting Gallery
// ═════════════════════════════════════════════════════════════════════════════
interface GalleryTarget {
  id: number;
  kind: 'duck' | 'snowflake' | 'golden_star';
  row: 0 | 1 | 2;
  x: number;
  y: number;
  vx: number;
  radius: number;
  points: number;
  hit: boolean;
  flipProgress: number;
  rot: number;
  phase: number;
}

const SHOOT_DURATION_SEC = 45;
const SHOOT_W = 720;
const SHOOT_H = 420;

interface ShootingGalleryProps {
  audio: FairgroundAudio;
  onTicketsEarned: (amount: number) => void;
}

const ShootingGallery: React.FC<ShootingGalleryProps> = ({ audio, onTicketsEarned }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onTicketsEarnedRef = useRef(onTicketsEarned);
  onTicketsEarnedRef.current = onTicketsEarned;
  const audioRef = useRef(audio);
  audioRef.current = audio;
  const [phase, setPhase] = useState<'idle' | 'playing' | 'finished'>('idle');
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(SHOOT_DURATION_SEC);
  const [combo, setCombo] = useState(1);
  const [hits, setHits] = useState(0);
  const [shots, setShots] = useState(0);
  const [earnedTickets, setEarnedTickets] = useState(0);

  const stateRef = useRef({
    phase: 'idle' as 'idle' | 'playing' | 'finished',
    score: 0,
    timeLeft: SHOOT_DURATION_SEC,
    combo: 1,
    lastHitMs: 0,
    hits: 0,
    shots: 0,
    nextId: 1,
    spawnTimer: 0,
    goldenTimer: 6.5,
    shake: 0,
    pointerX: SHOOT_W / 2,
    pointerY: SHOOT_H / 2,
    pointerActive: false,
    targets: [] as GalleryTarget[],
    popups: [] as FloatingPopup[],
    particles: [] as CanvasParticle[],
    snow: Array.from({ length: 42 }, () => ({
      x: Math.random() * SHOOT_W,
      y: Math.random() * SHOOT_H,
      r: 1.2 + Math.random() * 2.2,
      vy: 18 + Math.random() * 28,
      drift: (Math.random() - 0.5) * 14,
    })),
    rewardSent: false,
  });

  const rowYs = [135, 225, 315] as const;

  const spawnTarget = useCallback((forcedKind?: GalleryTarget['kind']) => {
    const s = stateRef.current;
    const kind: GalleryTarget['kind'] =
      forcedKind ??
      (Math.random() < 0.14 ? 'golden_star' : Math.random() < 0.42 ? 'snowflake' : 'duck');
    const row: 0 | 1 | 2 =
      kind === 'golden_star'
        ? (Math.random() < 0.6 ? 0 : 1)
        : ((Math.floor(Math.random() * 3) as 0 | 1 | 2));
    const fromLeft = row % 2 === 0 ? Math.random() < 0.65 : Math.random() < 0.35;
    const baseSpeed =
      kind === 'golden_star'
        ? 165 + Math.random() * 55
        : kind === 'snowflake'
        ? 110 + Math.random() * 45
        : 78 + Math.random() * 40;
    const rowBoost = row === 0 ? 1.2 : row === 1 ? 1.05 : 0.9;
    s.targets.push({
      id: s.nextId++,
      kind,
      row,
      x: fromLeft ? -40 : SHOOT_W + 40,
      y: rowYs[row],
      vx: (fromLeft ? 1 : -1) * baseSpeed * rowBoost,
      radius: kind === 'golden_star' ? 24 : kind === 'snowflake' ? 25 : 29,
      points: kind === 'golden_star' ? 50 : kind === 'snowflake' ? 15 : 10,
      hit: false,
      flipProgress: 0,
      rot: 0,
      phase: Math.random() * Math.PI * 2,
    });
  }, []);

  const startRound = useCallback(() => {
    const s = stateRef.current;
    s.phase = 'playing';
    s.score = 0;
    s.timeLeft = SHOOT_DURATION_SEC;
    s.combo = 1;
    s.lastHitMs = 0;
    s.hits = 0;
    s.shots = 0;
    s.targets = [];
    s.popups = [];
    s.particles = [];
    s.spawnTimer = 0.25;
    s.goldenTimer = 6 + Math.random() * 4;
    s.shake = 0;
    s.rewardSent = false;

    spawnTarget('duck');
    spawnTarget('duck');
    spawnTarget('snowflake');

    setPhase('playing');
    setScore(0);
    setTimeLeft(SHOOT_DURATION_SEC);
    setCombo(1);
    setHits(0);
    setShots(0);
    setEarnedTickets(0);
  }, [spawnTarget]);

  const spawnBurst = (x: number, y: number, color: string, count = 14) => {
    const s = stateRef.current;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 190;
      s.particles.push({
        x,
        y,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 40,
        size: 2.5 + Math.random() * 3.5,
        color,
        life: 0,
        maxLife: 0.38 + Math.random() * 0.28,
      });
    }
  };

  const handleCanvasPointer = useCallback(
    (clientX: number, clientY: number, isClick: boolean) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = ((clientX - rect.left) / rect.width) * SHOOT_W;
      const y = ((clientY - rect.top) / rect.height) * SHOOT_H;

      const s = stateRef.current;
      s.pointerX = x;
      s.pointerY = y;
      s.pointerActive = true;

      if (!isClick || s.phase !== 'playing') return;

      s.shots += 1;
      s.shake = 7;
      audioRef.current.playShot();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(10);
      }

      // Check front-to-back hit detection
      let hitTarget: GalleryTarget | null = null;
      for (let i = s.targets.length - 1; i >= 0; i--) {
        const t = s.targets[i];
        if (t.hit) continue;
        const bobY = t.y + (t.kind === 'duck' ? Math.sin(t.phase) * 5 : Math.sin(t.phase * 1.4) * 9);
        const dist = Math.hypot(x - t.x, y - bobY);
        if (dist <= t.radius + 9) {
          hitTarget = t;
          break;
        }
      }

      if (hitTarget) {
        hitTarget.hit = true;
        const now = performance.now();
        if (now - s.lastHitMs <= 2500) {
          s.combo = Math.min(5, s.combo + 1);
        } else {
          s.combo = 1;
        }
        s.lastHitMs = now;
        const awarded = hitTarget.points * s.combo;
        s.score += awarded;
        s.hits += 1;

        const isGold = hitTarget.kind === 'golden_star';
        audioRef.current.playDing(s.combo, isGold);
        spawnBurst(
          hitTarget.x,
          hitTarget.y,
          isGold ? '#D4A259' : hitTarget.kind === 'snowflake' ? '#DCEBF6' : '#F4EFE6',
          isGold ? 26 : 16
        );
        s.popups.push({
          x: hitTarget.x,
          y: hitTarget.y - 18,
          text: s.combo > 1 ? `+${awarded} ×${s.combo}` : `+${awarded}`,
          color: isGold ? '#F2C14E' : '#F4EFE6',
          life: 0,
          maxLife: 0.9,
        });

        setScore(s.score);
        setCombo(s.combo);
        setHits(s.hits);
      } else {
        s.combo = 1;
        spawnBurst(x, y, 'rgba(244,239,230,0.45)', 5);
        s.popups.push({
          x,
          y: y - 10,
          text: 'ISKA',
          color: '#B3ACA0',
          life: 0,
          maxLife: 0.55,
        });
        setCombo(1);
      }
      setShots(s.shots);
    },
    []
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = SHOOT_W * dpr;
    canvas.height = SHOOT_H * dpr;

    let rafId = 0;
    let lastTime = performance.now();

    const drawDuck = (t: GalleryTarget) => {
      const bob = Math.sin(t.phase) * 5;
      ctx.save();
      ctx.translate(t.x, t.y + bob);
      if (t.vx < 0) ctx.scale(-1, 1);
      const scaleY = Math.max(0.05, 1 - t.flipProgress);
      ctx.scale(1, scaleY);

      // Wooden stand stick
      ctx.fillStyle = '#4A3121';
      ctx.fillRect(-4, 16, 8, 22);

      // Body
      ctx.fillStyle = '#F4EFE6';
      ctx.strokeStyle = '#1C2128';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(0, 6, 23, 14, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Pine wing accent
      ctx.fillStyle = '#2D5447';
      ctx.beginPath();
      ctx.ellipse(-3, 7, 12, 7, -0.25, 0, Math.PI * 2);
      ctx.fill();

      // Head
      ctx.fillStyle = '#F4EFE6';
      ctx.beginPath();
      ctx.arc(14, -10, 10, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Crimson winter scarf
      ctx.strokeStyle = '#C24136';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.moveTo(6, -1);
      ctx.lineTo(20, -2);
      ctx.stroke();

      // Beak & eye
      ctx.fillStyle = '#D4A259';
      ctx.beginPath();
      ctx.moveTo(22, -12);
      ctx.lineTo(31, -9);
      ctx.lineTo(22, -6);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#14171C';
      ctx.beginPath();
      ctx.arc(16, -12, 2.2, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    const drawSnowflakeTarget = (t: GalleryTarget) => {
      const bob = Math.sin(t.phase * 1.4) * 9;
      ctx.save();
      ctx.translate(t.x, t.y + bob);
      const scaleY = Math.max(0.05, 1 - t.flipProgress);
      ctx.scale(1, scaleY);

      ctx.fillStyle = '#4A3121';
      ctx.fillRect(-3, 18, 6, 20);

      ctx.rotate(t.rot);
      ctx.strokeStyle = '#DDEBF6';
      ctx.lineWidth = 3.5;
      for (let i = 0; i < 6; i++) {
        ctx.rotate(Math.PI / 3);
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(0, -22);
        ctx.moveTo(0, -14);
        ctx.lineTo(-5, -18);
        ctx.moveTo(0, -14);
        ctx.lineTo(5, -18);
        ctx.stroke();
      }
      ctx.fillStyle = '#C24136';
      ctx.beginPath();
      ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F4EFE6';
      ctx.beginPath();
      ctx.arc(0, 0, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const drawGoldenStar = (t: GalleryTarget) => {
      const bob = Math.sin(t.phase * 1.8) * 10;
      ctx.save();
      ctx.translate(t.x, t.y + bob);
      const scaleY = Math.max(0.05, 1 - t.flipProgress);
      ctx.scale(1, scaleY);

      // Warm halo
      const halo = ctx.createRadialGradient(0, 0, 4, 0, 0, 34);
      halo.addColorStop(0, 'rgba(212, 162, 89, 0.72)');
      halo.addColorStop(1, 'rgba(212, 162, 89, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(0, 0, 34, 0, Math.PI * 2);
      ctx.fill();

      ctx.rotate(Math.sin(t.rot) * 0.25);
      ctx.fillStyle = '#E5BE7E';
      ctx.strokeStyle = '#7A551D';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 === 0 ? 24 : 11;
        const a = (i * Math.PI) / 5 - Math.PI / 2;
        if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#14171C';
      ctx.font = '700 10px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('+50', 0, 1);

      ctx.restore();
    };

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = stateRef.current;

      // Update game logic
      if (s.phase === 'playing') {
        s.timeLeft = Math.max(0, s.timeLeft - dt);
        setTimeLeft(Math.ceil(s.timeLeft));

        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          spawnTarget();
          const pace = 0.68 + 0.55 * (s.timeLeft / SHOOT_DURATION_SEC);
          s.spawnTimer = pace;
        }

        s.goldenTimer -= dt;
        if (s.goldenTimer <= 0) {
          spawnTarget('golden_star');
          s.goldenTimer = 7.5 + Math.random() * 4.5;
        }

        if (s.timeLeft <= 0 && !s.rewardSent) {
          s.phase = 'finished';
          s.rewardSent = true;
          const tickets = Math.min(120, Math.max(5, Math.floor(s.score / 18)));
          setEarnedTickets(tickets);
          setPhase('finished');
          onTicketsEarnedRef.current(tickets);
        }
      }

      if (s.shake > 0) {
        s.shake = Math.max(0, s.shake - dt * 36);
      }

      for (let i = s.targets.length - 1; i >= 0; i--) {
        const t = s.targets[i];
        t.phase += dt * 3.5;
        t.rot += dt * (t.kind === 'snowflake' ? 1.5 : 2.2);
        if (!t.hit) {
          t.x += t.vx * dt;
        } else {
          t.flipProgress += dt * 5.2;
        }
        if (t.flipProgress >= 1 || t.x < -90 || t.x > SHOOT_W + 90) {
          s.targets.splice(i, 1);
        }
      }

      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 320 * dt;
        if (p.life >= p.maxLife) s.particles.splice(i, 1);
      }

      for (let i = s.popups.length - 1; i >= 0; i--) {
        const pop = s.popups[i];
        pop.life += dt;
        pop.y -= 42 * dt;
        if (pop.life >= pop.maxLife) s.popups.splice(i, 1);
      }

      for (const fl of s.snow) {
        fl.y += fl.vy * dt;
        fl.x += fl.drift * dt;
        if (fl.y > SHOOT_H) {
          fl.y = -6;
          fl.x = Math.random() * SHOOT_W;
        }
        if (fl.x < -8) fl.x = SHOOT_W + 8;
        if (fl.x > SHOOT_W + 8) fl.x = -8;
      }

      // Render
      ctx.save();
      ctx.scale(dpr, dpr);
      if (s.shake > 0.1) {
        ctx.translate(
          (Math.random() - 0.5) * s.shake,
          (Math.random() - 0.5) * s.shake
        );
      }

      // Night winter timber booth background
      const bg = ctx.createLinearGradient(0, 0, 0, SHOOT_H);
      bg.addColorStop(0, '#14171C');
      bg.addColorStop(0.55, '#1C242C');
      bg.addColorStop(1, '#251D19');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, SHOOT_W, SHOOT_H);

      // Subtle snowdrifts in distance
      ctx.fillStyle = 'rgba(244, 239, 230, 0.08)';
      for (const fl of s.snow) {
        ctx.beginPath();
        ctx.arc(fl.x, fl.y, fl.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Render rows back-to-front with wooden rails & snow caps
      for (let r = 0; r < 3; r++) {
        const ry = rowYs[r];
        // Draw targets in this row
        for (const t of s.targets) {
          if (t.row !== r) continue;
          if (t.kind === 'duck') drawDuck(t);
          else if (t.kind === 'snowflake') drawSnowflakeTarget(t);
          else drawGoldenStar(t);
        }

        // Wooden rail plank covering bottom sticks
        ctx.fillStyle = r === 0 ? '#3E2B20' : r === 1 ? '#4C3324' : '#5C3E2A';
        ctx.fillRect(0, ry + 26, SHOOT_W, 18);
        ctx.fillStyle = 'rgba(244, 239, 230, 0.72)';
        ctx.fillRect(0, ry + 24, SHOOT_W, 5);
        ctx.strokeStyle = 'rgba(20, 23, 28, 0.5)';
        ctx.lineWidth = 1;
        ctx.strokeRect(0, ry + 26, SHOOT_W, 18);
      }

      // Particles & popups
      for (const p of s.particles) {
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      for (const pop of s.popups) {
        ctx.globalAlpha = Math.max(0, 1 - pop.life / pop.maxLife);
        ctx.font = '800 18px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#14171C';
        ctx.lineWidth = 4;
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;

      // Striped winter awning canopy & fairy lights
      drawAwningAndLights(ctx, SHOOT_W, now * 0.001);

      // Wooden counter front edge
      ctx.fillStyle = '#38251A';
      ctx.fillRect(0, SHOOT_H - 28, SHOOT_W, 28);
      ctx.fillStyle = '#D4A259';
      ctx.fillRect(0, SHOOT_H - 28, SHOOT_W, 2.5);

      // Crisp aiming crosshair
      if (s.phase === 'playing' && s.pointerActive) {
        ctx.save();
        ctx.translate(s.pointerX, s.pointerY);
        ctx.strokeStyle = '#D4A259';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        ctx.moveTo(-22, 0);
        ctx.lineTo(-9, 0);
        ctx.moveTo(9, 0);
        ctx.lineTo(22, 0);
        ctx.moveTo(0, -22);
        ctx.lineTo(0, -9);
        ctx.moveTo(0, 9);
        ctx.lineTo(0, 22);
        ctx.stroke();
        ctx.fillStyle = '#C24136';
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [spawnTarget]);

  const accuracy = shots > 0 ? Math.round((hits / shots) * 100) : 0;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Stats Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderRadius: 10,
          background: '#14171C',
          border: '1px solid rgba(244,239,230,0.12)',
        }}
      >
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
          <span>
            Süre:{' '}
            <strong className="nc-mono" style={{ color: timeLeft <= 10 ? '#C24136' : '#F4EFE6' }}>
              {timeLeft}s
            </strong>
          </span>
          <span>
            Puan:{' '}
            <strong className="nc-mono" style={{ color: '#D4A259' }}>
              {score}
            </strong>
          </span>
          <span>
            Kombo:{' '}
            <strong
              className="nc-mono"
              style={{ color: combo >= 3 ? '#E5BE7E' : '#F4EFE6' }}
            >
              ×{combo}
            </strong>
          </span>
          <span style={{ color: '#B3ACA0' }}>
            İsabet: <strong className="nc-mono">{accuracy}%</strong>
          </span>
        </div>
        <div style={{ fontSize: 11.5, color: '#B3ACA0' }}>
          🦆 10p · ❄️ 15p · ⭐ 50p
        </div>
      </div>

      {/* Canvas Stage */}
      <div
        style={{
          position: 'relative',
          borderRadius: 12,
          overflow: 'hidden',
          border: '2px solid rgba(212, 162, 89, 0.48)',
          background: '#14171C',
          boxShadow: 'inset 0 0 28px rgba(0,0,0,0.55)',
          touchAction: 'none',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerMove={(e) => handleCanvasPointer(e.clientX, e.clientY, false)}
          onPointerDown={(e) => handleCanvasPointer(e.clientX, e.clientY, true)}
          style={{
            width: '100%',
            height: 'auto',
            aspectRatio: `${SHOOT_W} / ${SHOOT_H}`,
            display: 'block',
            cursor: phase === 'playing' ? 'none' : 'default',
            touchAction: 'none',
          }}
        />

        {phase === 'idle' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(20, 23, 28, 0.72)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 12,
              padding: 20,
              textAlign: 'center',
            }}
          >
            <Crosshair size={34} color="#D4A259" />
            <h3 className="nc-display" style={{ margin: 0, fontSize: 24, color: '#F4EFE6' }}>
              NilfCon Hedef Atışı
            </h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#B3ACA0', maxWidth: 380 }}>
              45 saniye içinde ördekleri, kar tanelerini ve nadir altın NilfCon yıldızlarını vur.
              Ardışık isabetler ×5 kombo kazandırır!
            </p>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={startRound}
              style={{ minHeight: 46, padding: '0 24px', fontSize: 14.5 }}
            >
              <Play size={16} /> Atışı Başlat (45 sn)
            </button>
          </div>
        )}

        {phase === 'finished' && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(20, 23, 28, 0.84)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 20,
              textAlign: 'center',
            }}
          >
            <Trophy size={36} color="#D4A259" />
            <h3 className="nc-display" style={{ margin: 0, fontSize: 25, color: '#F4EFE6' }}>
              Süre Doldu!
            </h3>
            <div style={{ display: 'flex', gap: 18, fontSize: 14, color: '#F4EFE6' }}>
              <span>
                Puan: <strong className="nc-mono" style={{ color: '#D4A259' }}>{score}</strong>
              </span>
              <span>
                İsabet: <strong className="nc-mono">{hits}/{shots}</strong>
              </span>
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 16px',
                borderRadius: 999,
                background: 'rgba(45, 84, 71, 0.45)',
                border: '1px solid #D4A259',
                fontSize: 15,
                fontWeight: 700,
                color: '#F4EFE6',
              }}
            >
              <Ticket size={18} color="#D4A259" /> +{earnedTickets} NilfCon Panayır Bileti!
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={startRound}
              style={{ minHeight: 46, padding: '0 22px', marginTop: 4 }}
            >
              <RotateCcw size={15} /> Tekrar Oyna
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// 2. HALKA ATMA — Realistic Power & Angle Ring Toss
// ═════════════════════════════════════════════════════════════════════════════
interface Bottle {
  id: number;
  x: number; // world units: -4.2..4.2
  z: number; // depth units: 3.8..8.8
  color: string;
  glowColor: string;
  points: number;
  label: string;
  ringed: boolean;
  pulse: number;
}

interface ActiveRing {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  status: 'flying' | 'ringed' | 'missed';
  landedBottleId: number | null;
  settledTime: number;
}

const RING_W = 720;
const RING_H = 420;
const TOTAL_RINGS = 10;
const RING_GRAVITY = 15.2;

function projectRingPoint(wx: number, wy: number, wz: number): { sx: number; sy: number; scale: number } {
  const fov = 560;
  const camY = 3.1;
  const camZ = 0;
  const depth = Math.max(1.2, wz - camZ);
  const scale = fov / depth;
  return {
    sx: RING_W / 2 + wx * scale,
    sy: 268 - (wy - camY) * scale * 0.62 - (depth - 4.0) * 14,
    scale: scale / 80,
  };
}

function createBottles(): Bottle[] {
  const list: Bottle[] = [];
  let id = 1;
  // Back row (Gold NilfCon +35)
  for (const x of [-2.4, 0, 2.4]) {
    list.push({
      id: id++,
      x,
      z: 8.4,
      color: '#D4A259',
      glowColor: 'rgba(212, 162, 89, 0.5)',
      points: 35,
      label: '35',
      ringed: false,
      pulse: Math.random() * Math.PI * 2,
    });
  }
  // Middle row (Crimson +20)
  for (const x of [-3.0, -1.0, 1.0, 3.0]) {
    list.push({
      id: id++,
      x,
      z: 6.4,
      color: '#C24136',
      glowColor: 'rgba(194, 65, 54, 0.45)',
      points: 20,
      label: '20',
      ringed: false,
      pulse: Math.random() * Math.PI * 2,
    });
  }
  // Front row (Pine +10)
  for (const x of [-2.2, 0, 2.2]) {
    list.push({
      id: id++,
      x,
      z: 4.6,
      color: '#2D5447',
      glowColor: 'rgba(69, 148, 121, 0.45)',
      points: 10,
      label: '10',
      ringed: false,
      pulse: Math.random() * Math.PI * 2,
    });
  }
  return list;
}

interface RingTossProps {
  audio: FairgroundAudio;
  onTicketsEarned: (amount: number) => void;
}

const RingTossGame: React.FC<RingTossProps> = ({ audio, onTicketsEarned }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const onTicketsEarnedRef = useRef(onTicketsEarned);
  onTicketsEarnedRef.current = onTicketsEarned;
  const audioRef = useRef(audio);
  audioRef.current = audio;
  const [angleDeg, setAngleDeg] = useState(0); // -32..32
  const [powerPct, setPowerPct] = useState(62); // 20..100
  const [ringsLeft, setRingsLeft] = useState(TOTAL_RINGS);
  const [score, setScore] = useState(0);
  const [ringers, setRingers] = useState(0);
  const [finished, setFinished] = useState(false);
  const [earnedTickets, setEarnedTickets] = useState(0);
  const [canThrow, setCanThrow] = useState(true);

  const angleRef = useRef(0);
  const powerRef = useRef(62);
  angleRef.current = angleDeg;
  powerRef.current = powerPct;

  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const simRef = useRef({
    bottles: createBottles(),
    activeRings: [] as ActiveRing[],
    particles: [] as CanvasParticle[],
    popups: [] as FloatingPopup[],
    ringsLeft: TOTAL_RINGS,
    score: 0,
    ringers: 0,
    combo: 0,
    finished: false,
    rewardSent: false,
    hasInFlight: false,
  });

  const throwRing = useCallback(
    (overrideAngle?: number, overridePower?: number) => {
      const s = simRef.current;
      if (s.finished || s.hasInFlight || s.ringsLeft <= 0) return;
      const aDeg = overrideAngle ?? angleRef.current;
      const pPct = overridePower ?? powerRef.current;
      const rad = (aDeg * Math.PI) / 180;
      const speed = 5.4 + (pPct / 100) * 6.8;

      s.ringsLeft -= 1;
      s.hasInFlight = true;
      setRingsLeft(s.ringsLeft);
      setCanThrow(false);
      audioRef.current.playRingThrow();

      s.activeRings.push({
        x: 0,
        y: 1.5,
        z: 1.8,
        vx: Math.sin(rad) * speed * 0.72,
        vy: 4.8 + (pPct / 100) * 3.1,
        vz: Math.cos(rad) * speed,
        rotX: 0,
        status: 'flying',
        landedBottleId: null,
        settledTime: 0,
      });
    },
    []
  );

  const resetGame = useCallback(() => {
    const s = simRef.current;
    s.bottles = createBottles();
    s.activeRings = [];
    s.particles = [];
    s.popups = [];
    s.ringsLeft = TOTAL_RINGS;
    s.score = 0;
    s.ringers = 0;
    s.combo = 0;
    s.finished = false;
    s.rewardSent = false;
    s.hasInFlight = false;

    setRingsLeft(TOTAL_RINGS);
    setScore(0);
    setRingers(0);
    setFinished(false);
    setEarnedTickets(0);
    setCanThrow(true);
  }, []);

  const handleDragDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (simRef.current.finished || simRef.current.hasInFlight) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = dragStartRef.current.y - e.clientY;
    const nextAngle = Math.max(-32, Math.min(32, dx * 0.25));
    const nextPower = Math.max(20, Math.min(100, 42 + dy * 0.52));
    setAngleDeg(Math.round(nextAngle));
    setPowerPct(Math.round(nextPower));
  };

  const handleDragUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!dragStartRef.current) return;
    const dy = dragStartRef.current.y - e.clientY;
    dragStartRef.current = null;
    if (dy > 26) {
      throwRing();
    }
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = RING_W * dpr;
    canvas.height = RING_H * dpr;

    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const s = simRef.current;

      // Update active rings with realistic arc & neck capture physics
      let anyFlying = false;
      for (const ring of s.activeRings) {
        if (ring.status !== 'flying') {
          ring.settledTime += dt;
          continue;
        }
        anyFlying = true;
        ring.x += ring.vx * dt;
        ring.y += ring.vy * dt;
        ring.z += ring.vz * dt;
        ring.vy -= RING_GRAVITY * dt;
        ring.rotX += dt * 4.5;

        // Check bottle neck captures while descending near neck plane (y ≈ 1.25)
        if (ring.vy < 0 && ring.y <= 1.55 && ring.y >= 0.65) {
          for (const b of s.bottles) {
            if (b.ringed) continue;
            const d = Math.hypot(ring.x - b.x, ring.z - b.z);
            if (d <= 0.62) {
              // RINGER!
              b.ringed = true;
              ring.status = 'ringed';
              ring.landedBottleId = b.id;
              ring.x = b.x;
              ring.z = b.z;
              ring.y = 0.72;
              ring.vx = 0;
              ring.vy = 0;
              ring.vz = 0;
              s.combo += 1;
              const bonus = s.combo >= 3 ? 10 : 0;
              const pts = b.points + bonus;
              s.score += pts;
              s.ringers += 1;
              setScore(s.score);
              setRingers(s.ringers);
              audioRef.current.playDing(s.combo, b.points >= 35);

              const p = projectRingPoint(b.x, 1.35, b.z);
              for (let k = 0; k < 20; k++) {
                const ang = Math.random() * Math.PI * 2;
                const spd = 45 + Math.random() * 140;
                s.particles.push({
                  x: p.sx,
                  y: p.sy,
                  vx: Math.cos(ang) * spd,
                  vy: Math.sin(ang) * spd - 65,
                  size: 2.8 + Math.random() * 3,
                  color: k % 2 === 0 ? '#D4A259' : '#F4EFE6',
                  life: 0,
                  maxLife: 0.55 + Math.random() * 0.25,
                });
              }
              s.popups.push({
                x: p.sx,
                y: p.sy - 20,
                text: bonus > 0 ? `TAM İSABET! +${pts}` : `HALKA! +${pts}`,
                color: '#E5BE7E',
                life: 0,
                maxLife: 1.15,
              });
              break;
            } else if (d <= 0.92 && Math.abs(ring.y - 1.35) < 0.22) {
              // Rim bounce deflection!
              const nx = (ring.x - b.x) / Math.max(0.05, d);
              const nz = (ring.z - b.z) / Math.max(0.05, d);
              ring.vx = nx * 2.4;
              ring.vz = nz * 2.2;
              ring.vy = 2.6;
              audioRef.current.playGlassClink();
            }
          }
        }

        // Wooden stand floor landing
        if (ring.status === 'flying' && ring.y <= 0.08) {
          ring.y = 0.08;
          ring.status = 'missed';
          ring.vx = 0;
          ring.vy = 0;
          ring.vz = 0;
          s.combo = 0;
          const p = projectRingPoint(ring.x, ring.y, ring.z);
          s.popups.push({
            x: p.sx,
            y: p.sy - 14,
            text: 'KAÇTI',
            color: '#B3ACA0',
            life: 0,
            maxLife: 0.65,
          });
        }
      }

      if (s.hasInFlight && !anyFlying) {
        s.hasInFlight = false;
        setCanThrow(s.ringsLeft > 0);
        if (s.ringsLeft <= 0 && !s.rewardSent) {
          s.finished = true;
          s.rewardSent = true;
          const tickets = Math.min(120, Math.max(4, Math.floor(s.score / 7) + (s.ringers >= 3 ? 6 : 0)));
          setEarnedTickets(tickets);
          setFinished(true);
          onTicketsEarnedRef.current(tickets);
        }
      }

      // Particles & popups
      for (let i = s.particles.length - 1; i >= 0; i--) {
        const p = s.particles[i];
        p.life += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vy += 260 * dt;
        if (p.life >= p.maxLife) s.particles.splice(i, 1);
      }
      for (let i = s.popups.length - 1; i >= 0; i--) {
        const pop = s.popups[i];
        pop.life += dt;
        pop.y -= 36 * dt;
        if (pop.life >= pop.maxLife) s.popups.splice(i, 1);
      }

      // Render
      ctx.save();
      ctx.scale(dpr, dpr);

      // Winter booth backdrop
      const bg = ctx.createLinearGradient(0, 0, 0, RING_H);
      bg.addColorStop(0, '#14171C');
      bg.addColorStop(0.45, '#1D2229');
      bg.addColorStop(1, '#2D1E17');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, RING_W, RING_H);

      // Perspective wooden crate floor
      const bl = projectRingPoint(-4.6, 0, 3.2);
      const br = projectRingPoint(4.6, 0, 3.2);
      const tl = projectRingPoint(-4.6, 0, 10.2);
      const tr = projectRingPoint(4.6, 0, 10.2);
      const deckGrad = ctx.createLinearGradient(0, tl.sy, 0, bl.sy);
      deckGrad.addColorStop(0, '#2C1F17');
      deckGrad.addColorStop(1, '#513726');
      ctx.fillStyle = deckGrad;
      ctx.beginPath();
      ctx.moveTo(tl.sx, tl.sy);
      ctx.lineTo(tr.sx, tr.sy);
      ctx.lineTo(br.sx, br.sy);
      ctx.lineTo(bl.sx, bl.sy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 162, 89, 0.35)';
      ctx.lineWidth = 2;
      ctx.stroke();

      // Dotted parabolic aim preview
      if (!s.finished && !s.hasInFlight) {
        const rad = (angleRef.current * Math.PI) / 180;
        const speed = 5.4 + (powerRef.current / 100) * 6.8;
        let px = 0;
        let py = 1.5;
        let pz = 1.8;
        const vx = Math.sin(rad) * speed * 0.72;
        let vy = 4.8 + (powerRef.current / 100) * 3.1;
        const vz = Math.cos(rad) * speed;

        ctx.fillStyle = 'rgba(212, 162, 89, 0.78)';
        for (let step = 0; step < 26; step++) {
          const dtP = 0.045;
          px += vx * dtP;
          py += vy * dtP;
          pz += vz * dtP;
          vy -= RING_GRAVITY * dtP;
          if (py < 0.08) break;
          if (step % 2 === 0) {
            const pt = projectRingPoint(px, py, pz);
            ctx.beginPath();
            ctx.arc(pt.sx, pt.sy, Math.max(2, 4.2 - step * 0.08), 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }

      // Draw bottles back-to-front
      const sortedBottles = [...s.bottles].sort((a, b) => b.z - a.z);
      for (const b of sortedBottles) {
        const base = projectRingPoint(b.x, 0, b.z);
        const bw = 30 * base.scale;
        const bh = 74 * base.scale;
        const glowPulse = 0.75 + Math.sin(now * 0.003 + b.pulse) * 0.25;

        // Warm lantern pool on timber deck
        const pool = ctx.createRadialGradient(base.sx, base.sy, 2, base.sx, base.sy, bw * 1.45);
        pool.addColorStop(0, b.glowColor);
        pool.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = pool;
        ctx.globalAlpha = b.ringed ? 1 : glowPulse;
        ctx.beginPath();
        ctx.ellipse(base.sx, base.sy, bw * 1.45, bw * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.globalAlpha = 1;

        // Bottle body
        ctx.fillStyle = b.color;
        ctx.strokeStyle = b.ringed ? '#F4EFE6' : 'rgba(20, 23, 28, 0.75)';
        ctx.lineWidth = b.ringed ? 2.5 : 1.5;
        ctx.beginPath();
        ctx.roundRect(base.sx - bw / 2, base.sy - bh * 0.62, bw, bh * 0.62, 6);
        ctx.fill();
        ctx.stroke();

        // Bottle neck
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.roundRect(base.sx - bw * 0.24, base.sy - bh, bw * 0.48, bh * 0.44, 4);
        ctx.fill();
        ctx.stroke();

        // Glass highlight
        ctx.fillStyle = 'rgba(244, 239, 230, 0.28)';
        ctx.fillRect(base.sx - bw * 0.34, base.sy - bh * 0.56, bw * 0.14, bh * 0.48);

        // Point badge
        ctx.fillStyle = '#F4EFE6';
        ctx.font = `700 ${Math.max(10, Math.round(12 * base.scale))}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(b.label, base.sx, base.sy - bh * 0.28);

        // Draw settled ring sitting on this bottle
        if (b.ringed) {
          ctx.strokeStyle = '#E5BE7E';
          ctx.lineWidth = 5 * base.scale;
          ctx.beginPath();
          ctx.ellipse(base.sx, base.sy - bh * 0.54, bw * 0.78, bw * 0.28, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // Draw active & missed rings
      for (const ring of s.activeRings) {
        if (ring.status === 'ringed') continue;
        const p = projectRingPoint(ring.x, ring.y, ring.z);
        const rx = 28 * p.scale;
        const ry =
          ring.status === 'missed'
            ? 8.5 * p.scale
            : Math.max(6, Math.abs(Math.cos(ring.rotX)) * 18 + 6) * p.scale;
        ctx.save();
        ctx.globalAlpha = ring.status === 'missed' ? 0.65 : 1;
        ctx.strokeStyle = '#D4A259';
        ctx.lineWidth = 6 * p.scale;
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.strokeStyle = '#F4EFE6';
        ctx.lineWidth = 1.5 * p.scale;
        ctx.beginPath();
        ctx.ellipse(p.sx, p.sy, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Particles & popups
      for (const p of s.particles) {
        ctx.globalAlpha = Math.max(0, 1 - p.life / p.maxLife);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      for (const pop of s.popups) {
        ctx.globalAlpha = Math.max(0, 1 - pop.life / pop.maxLife);
        ctx.font = '800 17px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.strokeStyle = '#14171C';
        ctx.lineWidth = 4;
        ctx.strokeText(pop.text, pop.x, pop.y);
        ctx.fillStyle = pop.color;
        ctx.fillText(pop.text, pop.x, pop.y);
      }
      ctx.globalAlpha = 1;

      drawAwningAndLights(ctx, RING_W, now * 0.001);
      ctx.restore();

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* Stats Bar */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '8px 12px',
          borderRadius: 10,
          background: '#14171C',
          border: '1px solid rgba(244,239,230,0.12)',
          fontSize: 12.5,
        }}
      >
        <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
          <span>
            Kalan Halka:{' '}
            <strong className="nc-mono" style={{ color: '#D4A259' }}>
              {ringsLeft}/{TOTAL_RINGS}
            </strong>
          </span>
          <span>
            Puan:{' '}
            <strong className="nc-mono" style={{ color: '#F4EFE6' }}>
              {score}
            </strong>
          </span>
          <span>
            İsabet:{' '}
            <strong className="nc-mono" style={{ color: '#6FB89D' }}>
              {ringers}
            </strong>
          </span>
        </div>
        <div style={{ fontSize: 11.5, color: '#B3ACA0' }}>
          Ekrandan sürükleyip fırlat veya ayar çubuklarını kullan
        </div>
      </div>

      {/* Canvas */}
      <div
        style={{
          position: 'relative',
          borderRadius: 12,
          overflow: 'hidden',
          border: '2px solid rgba(212, 162, 89, 0.48)',
          background: '#14171C',
          touchAction: 'none',
        }}
      >
        <canvas
          ref={canvasRef}
          onPointerDown={handleDragDown}
          onPointerMove={handleDragMove}
          onPointerUp={handleDragUp}
          onPointerCancel={() => {
            dragStartRef.current = null;
          }}
          style={{
            width: '100%',
            height: 'auto',
            aspectRatio: `${RING_W} / ${RING_H}`,
            display: 'block',
            cursor: canThrow ? 'grab' : 'default',
            touchAction: 'none',
          }}
        />

        {finished && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(20, 23, 28, 0.84)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              padding: 20,
              textAlign: 'center',
            }}
          >
            <Sparkles size={36} color="#D4A259" />
            <h3 className="nc-display" style={{ margin: 0, fontSize: 25, color: '#F4EFE6' }}>
              Halkalar Bitti!
            </h3>
            <div style={{ display: 'flex', gap: 18, fontSize: 14 }}>
              <span>
                Puan: <strong className="nc-mono" style={{ color: '#D4A259' }}>{score}</strong>
              </span>
              <span>
                Tam İsabet: <strong className="nc-mono">{ringers}</strong>
              </span>
            </div>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '8px 16px',
                borderRadius: 999,
                background: 'rgba(45, 84, 71, 0.45)',
                border: '1px solid #D4A259',
                fontSize: 15,
                fontWeight: 700,
              }}
            >
              <Ticket size={18} color="#D4A259" /> +{earnedTickets} NilfCon Panayır Bileti!
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-primary"
              onClick={resetGame}
              style={{ minHeight: 46, padding: '0 22px', marginTop: 4 }}
            >
              <RotateCcw size={15} /> Tekrar Oyna
            </button>
          </div>
        )}
      </div>

      {/* Tactile Angle / Power Controls + Throw Button */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
          alignItems: 'center',
          padding: 12,
          borderRadius: 10,
          background: '#14171C',
          border: '1px solid rgba(244,239,230,0.12)',
        }}
      >
        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ color: '#B3ACA0' }}>Yön / Açı</span>
            <strong className="nc-mono" style={{ color: '#D4A259' }}>
              {angleDeg > 0 ? `+${angleDeg}°` : `${angleDeg}°`}
            </strong>
          </div>
          <input
            type="range"
            className="nc-range"
            min={-32}
            max={32}
            value={angleDeg}
            onChange={(e) => setAngleDeg(Number(e.target.value))}
            style={
              {
                '--attr-min': -32,
                '--attr-max': 32,
                '--control-value': angleDeg,
              } as React.CSSProperties
            }
          />
        </div>

        <div>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4 }}>
            <span style={{ color: '#B3ACA0' }}>Güç</span>
            <strong className="nc-mono" style={{ color: '#D4A259' }}>
              %{powerPct}
            </strong>
          </div>
          <input
            type="range"
            className="nc-range"
            min={20}
            max={100}
            value={powerPct}
            onChange={(e) => setPowerPct(Number(e.target.value))}
            style={
              {
                '--attr-min': 20,
                '--attr-max': 100,
                '--control-value': powerPct,
              } as React.CSSProperties
            }
          />
        </div>

        <button
          type="button"
          className="nc-btn nc-btn-primary"
          disabled={!canThrow || finished}
          onClick={() => throwRing()}
          style={{ minHeight: 48, fontSize: 14.5, width: '100%' }}
        >
          <Target size={16} /> {finished ? 'Tur Bitti' : canThrow ? 'Halka At' : 'Uçuyor...'}
        </button>
      </div>
    </div>
  );
};

// ═════════════════════════════════════════════════════════════════════════════
// Main Fairground Modal
// ═════════════════════════════════════════════════════════════════════════════
export const FairgroundGames: React.FC<FairgroundGamesProps> = ({
  isOpen = true,
  onClose,
  onTicketsEarned,
  currentTickets,
}) => {
  const [activeTab, setActiveTab] = useState<FairgroundTab>('shooting');
  const [sessionEarned, setSessionEarned] = useState(0);
  const storeTickets = useGameStore((s) => {
    const slot = s.inventory.find((i) => i.itemId === 'panayir_bileti');
    return slot?.qty ?? 0;
  });
  const displayTickets = currentTickets ?? storeTickets;

  const audioRef = useRef<FairgroundAudio | null>(null);
  if (!audioRef.current) {
    audioRef.current = new FairgroundAudio();
  }

  useEffect(() => {
    if (!audioRef.current) {
      audioRef.current = new FairgroundAudio();
    }
    return () => {
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  const handleEarn = useCallback(
    (amount: number) => {
      if (amount <= 0) return;
      setSessionEarned((prev) => prev + amount);
      onTicketsEarned(amount);
    },
    [onTicketsEarned]
  );

  if (!isOpen) return null;

  return (
    <div
      className="nc-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="nc-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nc-fairground-title"
        style={{ width: 'min(820px, 100%)' }}
      >
        {/* Header */}
        <div className="nc-modal-header">
          <div>
            <div className="nc-eyebrow" style={{ fontSize: 10 }}>
              NilfCon Kış Panayırı
            </div>
            <h2 id="nc-fairground-title" className="nc-modal-title">
              Panayır Oyunları
            </h2>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              className="nc-badge"
              style={{
                borderColor: 'rgba(212, 162, 89, 0.55)',
                background: 'rgba(45, 84, 71, 0.3)',
              }}
              title="NilfCon Panayır Biletleri"
            >
              <Ticket size={15} color="#D4A259" />
              <span className="nc-mono" style={{ color: '#F4EFE6' }}>
                {displayTickets}
              </span>
              {sessionEarned > 0 && (
                <span
                  className="nc-mono"
                  style={{ fontSize: 11, color: '#E5BE7E' }}
                >
                  (+{sessionEarned})
                </span>
              )}
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-icon nc-btn-ghost"
              onClick={onClose}
              aria-label="Panayırı Kapat"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="nc-modal-body nc-scroll" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Mode Tabs */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => setActiveTab('shooting')}
              className={`nc-btn ${activeTab === 'shooting' ? 'nc-btn-primary' : ''}`}
              style={{ flex: '1 1 180px', minHeight: 44 }}
            >
              <Crosshair size={16} /> Hedef Atışı (45 sn)
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ringtoss')}
              className={`nc-btn ${activeTab === 'ringtoss' ? 'nc-btn-primary' : ''}`}
              style={{ flex: '1 1 180px', minHeight: 44 }}
            >
              <Target size={16} /> Halka Atma (10 Halka)
            </button>
          </div>

          {activeTab === 'shooting' ? (
            <ShootingGallery audio={audioRef.current} onTicketsEarned={handleEarn} />
          ) : (
            <RingTossGame audio={audioRef.current} onTicketsEarned={handleEarn} />
          )}
        </div>
      </div>
    </div>
  );
};
