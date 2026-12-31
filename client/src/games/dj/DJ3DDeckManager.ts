import * as THREE from 'three';
import { type DJState } from '@nilfcon/shared';
import type { SoundEngine } from '@/audio/SoundEngine';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export interface DJ3DDeckCallbacks {
  onTogglePlay?: () => void;
  onScratch?: (deck: 'left' | 'right') => void;
  onCrossfaderChange?: (value: number) => void;
  onTempoCycle?: (nextRate: number, nextBpm: number) => void;
  onPadPress?: (padIndex: number) => void;
  onToggleStrobe?: () => void;
  onToggleFog?: () => void;
  onOpenYouTubeInput?: () => void;
  onVolumeChange?: (volume: number) => void;
  onTakeoverRequest?: () => void;
  onCycleTrack?: (nextTrackId: string, nextBpm: number) => void;
  onLowPassCycle?: (nextHz: number) => void;
  onHighPassCycle?: (nextHz: number) => void;
  onReleaseBooth?: () => void;
}

export interface DJ3DDeckOptions {
  position?: THREE.Vector3Like;
  canControl?: () => boolean;
  onUnauthorizedClick?: () => void;
}

type InteractiveKind =
  | 'platter_left'
  | 'platter_right'
  | 'play_toggle'
  | 'track_cycle'
  | 'crossfader_track'
  | 'crossfader_knob'
  | 'volume_track'
  | 'volume_knob'
  | 'volume_bar'
  | 'tempo_knob'
  | 'lowpass_knob'
  | 'highpass_knob'
  | 'fx_pad'
  | 'strobe_toggle'
  | 'fog_toggle'
  | 'claim_release'
  | 'youtube_screen'
  | 'dj_sign';

interface InteractiveMeta {
  kind: InteractiveKind;
  padIndex?: number;
}

interface PadRig {
  mesh: THREE.Mesh;
  mat: THREE.MeshStandardMaterial;
  baseY: number;
  baseColor: THREE.Color;
  pressEnergy: number;
}

interface FilterKnobRig {
  group: THREE.Group;
  leds: Array<{ mat: THREE.MeshStandardMaterial; color: THREE.Color }>;
  visualAngle: number;
}

// Editorial Craft Palette
const PALETTE = {
  obsidian: '#14171C',
  charcoal: '#1C2128',
  cream: '#F4EFE6',
  brass: '#D4A259',
  brassBright: '#E8C27A',
  pine: '#2D5447',
  pineBright: '#4C8E78',
  crimson: '#C24136',
  ember: '#E07A5F',
} as const;

const PAD_SPECS: ReadonlyArray<{ label: string; color: string; soundIndex: number }> = [
  { label: 'KICK', color: PALETTE.brass, soundIndex: 0 },
  { label: 'CLAP', color: PALETTE.ember, soundIndex: 4 },
  { label: 'HAT', color: PALETTE.pineBright, soundIndex: 2 },
  { label: 'DUM', color: PALETTE.brassBright, soundIndex: 10 },
  { label: 'TEK', color: PALETTE.pine, soundIndex: 5 },
  { label: 'SUB', color: PALETTE.crimson, soundIndex: 6 },
  { label: 'HORN', color: PALETTE.ember, soundIndex: 12 },
  { label: 'RISE', color: PALETTE.cream, soundIndex: 14 },
];

const TRACK_PRESETS: ReadonlyArray<{ id: string; label: string; bpm: number }> = [
  { id: 'nilfcon_synthwave', label: 'SYNTHWAVE', bpm: 118 },
  { id: 'winter_lofi', label: 'KIŞ LO-Fİ', bpm: 84 },
  { id: 'bosphorus_disco', label: 'BOĞAZ DISCO', bpm: 124 },
  { id: 'midnight_techno', label: 'TECHNO', bpm: 132 },
];

const TEMPO_STEPS: ReadonlyArray<{ rate: number; bpm: number; label: string }> = [
  { rate: 0.8, bpm: 96, label: '0.8×' },
  { rate: 1.0, bpm: 118, label: '1.0×' },
  { rate: 1.25, bpm: 148, label: '1.25×' },
];

// Low-pass filter steps (wide open -> warm -> deep muffle -> back to open)
const LOW_PASS_STEPS: ReadonlyArray<number> = [18000, 6000, 2600, 1200, 500];
// High-pass filter steps (off -> tight -> airy -> vocal -> thin -> back to off)
const HIGH_PASS_STEPS: ReadonlyArray<number> = [20, 180, 450, 950, 1850];

// Sleek wide flat table dimensions: 5.6m × 1.15m × 1.08m
const DECK_WIDTH = 5.6;
const DECK_DEPTH = 1.15;
const DECK_HEIGHT = 1.08;
const DECK_DEFAULT_POS = new THREE.Vector3(0, 1.12, -68.6);

const CROSSFADER_SPAN = 0.78;
const VOLUME_SLIDER_SPAN = 0.78;
const FRONT_VOLUME_SEGMENTS = 16;
const FILTER_LED_COUNT = 5;
const SCRATCH_RUB_DURATION = 0.38;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function closestStepIndex(value: number, steps: ReadonlyArray<number>): number {
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < steps.length; i++) {
    const d = Math.abs(steps[i] - value);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

function truncateText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxLen - 1))}…`;
}

function makeVinylTexture(labelHex: string, sideLabel: string): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (ctx) {
    const cx = size / 2;
    const cy = size / 2;

    ctx.fillStyle = '#111419';
    ctx.fillRect(0, 0, size, size);

    for (let r = 82; r < 248; r += 4) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = r % 12 === 0 ? 'rgba(244,239,230,0.09)' : 'rgba(255,255,255,0.03)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.55);
    const sheen = ctx.createLinearGradient(-220, -40, 220, 40);
    sheen.addColorStop(0, 'rgba(244,239,230,0)');
    sheen.addColorStop(0.5, 'rgba(244,239,230,0.12)');
    sheen.addColorStop(1, 'rgba(244,239,230,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-250, -32, 500, 64);
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, 80, 0, Math.PI * 2);
    ctx.fillStyle = labelHex;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = PALETTE.brass;
    ctx.stroke();

    ctx.fillStyle = PALETTE.cream;
    ctx.fillRect(cx - 5, cy - 238, 10, 44);
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fillRect(cx - 4, cy - 70, 8, 22);

    ctx.fillStyle = PALETTE.cream;
    ctx.font = 'bold 26px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NİLFCON', cx, cy - 18);
    ctx.font = 'bold 20px monospace';
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fillText(sideLabel, cx, cy + 22);

    ctx.beginPath();
    ctx.arc(cx, cy, 11, 0, Math.PI * 2);
    ctx.fillStyle = PALETTE.obsidian;
    ctx.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeLabelTexture(
  text: string,
  sub?: string,
  bg: string = PALETTE.charcoal,
  fg: string = PALETTE.cream,
  width = 256,
  height = 128
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (ctx) {
    paintLabelCanvas(ctx, width, height, text, sub, bg, fg);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function paintLabelCanvas(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  text: string,
  sub?: string,
  bg: string = PALETTE.charcoal,
  fg: string = PALETTE.cream
): void {
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(212,162,89,0.6)';
  ctx.lineWidth = Math.max(4, Math.round(h * 0.045));
  ctx.strokeRect(4, 4, w - 8, h - 8);

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const mainSize = sub ? Math.round(h * 0.3) : Math.round(h * 0.36);
  ctx.font = `bold ${mainSize}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(text, w / 2, sub ? h * 0.38 : h * 0.5);
  if (sub) {
    const subSize = Math.round(h * 0.19);
    ctx.font = `bold ${subSize}px monospace`;
    ctx.fillStyle = PALETTE.brassBright;
    ctx.fillText(sub, w / 2, h * 0.72);
  }
}

/**
 * Single sleek wide flat 3D DJ desk (5.6m × 1.15m × 1.08m) placed between the DJ (-Z) and crowd (+Z).
 * Houses ALL DJ controls directly in 3D via Raycaster — zero 2D panel required.
 */
export class DJ3DDeckManager {
  public readonly group = new THREE.Group();

  private readonly callbacks: DJ3DDeckCallbacks;
  private readonly soundEngine: SoundEngine | null;
  private readonly canControl: () => boolean;
  private readonly onUnauthorizedClick?: () => void;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndcVec = new THREE.Vector2();
  private readonly tempVec = new THREE.Vector3();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly interactiveMeshes: THREE.Object3D[] = [];
  private readonly interactiveMap = new Map<THREE.Object3D, InteractiveMeta>();

  private readonly leftPlatterGroup = new THREE.Group();
  private readonly rightPlatterGroup = new THREE.Group();
  private readonly leftPlatterRimMat: THREE.MeshStandardMaterial;
  private readonly rightPlatterRimMat: THREE.MeshStandardMaterial;
  private readonly leftDiscMat: THREE.MeshStandardMaterial;
  private readonly rightDiscMat: THREE.MeshStandardMaterial;
  private readonly deckSurface = new THREE.Group();

  private readonly playCapMesh: THREE.Mesh;
  private readonly playCapMat: THREE.MeshStandardMaterial;
  private readonly trackCapMesh: THREE.Mesh;
  private readonly trackCanvas: HTMLCanvasElement;
  private readonly trackCtx: CanvasRenderingContext2D | null;
  private readonly trackTexture: THREE.CanvasTexture;
  private lastTrackSig = '';

  private readonly strobeCapMesh: THREE.Mesh;
  private readonly strobeCapMat: THREE.MeshStandardMaterial;
  private readonly fogCapMesh: THREE.Mesh;
  private readonly fogCapMat: THREE.MeshStandardMaterial;

  private readonly claimCapMesh: THREE.Mesh;
  private readonly claimCapMat: THREE.MeshStandardMaterial;
  private readonly claimCanvas: HTMLCanvasElement;
  private readonly claimCtx: CanvasRenderingContext2D | null;
  private readonly claimTexture: THREE.CanvasTexture;
  private lastClaimSig = '';

  private readonly crossfaderTrack: THREE.Mesh;
  private readonly crossfaderKnobGroup = new THREE.Group();

  private readonly volumeTrack: THREE.Mesh;
  private readonly volumeKnobGroup = new THREE.Group();
  private readonly frontVolumeBarMesh: THREE.Mesh;
  private readonly frontVolumeSegments: Array<{
    mesh: THREE.Mesh;
    mat: THREE.MeshStandardMaterial;
    baseColor: THREE.Color;
  }> = [];

  private readonly tempoKnobGroup = new THREE.Group();
  private readonly tempoLeds: THREE.MeshStandardMaterial[] = [];
  private readonly lowPassRig: FilterKnobRig;
  private readonly highPassRig: FilterKnobRig;
  private readonly padRigs: PadRig[] = [];

  private readonly ytCanvas: HTMLCanvasElement;
  private readonly ytCtx: CanvasRenderingContext2D | null;
  private readonly ytTexture: THREE.CanvasTexture;
  private lastYtSignature = '';

  private readonly signCanvas: HTMLCanvasElement;
  private readonly signCtx: CanvasRenderingContext2D | null;
  private readonly signTexture: THREE.CanvasTexture;
  private lastSignSignature = '';

  private leftAngle = 0;
  private rightAngle = 0;
  private leftScratchSpin = 0;
  private rightScratchSpin = 0;
  private leftScratchTimer = 0;
  private rightScratchTimer = 0;
  private leftScratchFlash = 0;
  private rightScratchFlash = 0;
  private leftScratchDir = 1;
  private rightScratchDir = 1;

  private playButtonPress = 0;
  private trackButtonPress = 0;
  private strobeButtonPress = 0;
  private fogButtonPress = 0;
  private claimButtonPress = 0;

  private tempoVisualAngle = 0;
  private tempoStepIndex = 1;
  private trackStepIndex = 0;
  private lowPassStepIndex = 0;
  private highPassStepIndex = 0;

  private crossfaderCurrent = 0;
  private crossfaderTarget = 0;
  private volumeCurrent = 0.65;
  private volumeTarget = 0.65;
  private activeDrag: 'crossfader' | 'volume' | 'platter_left' | 'platter_right' | null = null;
  private lastScratchNdcX = 0;
  private lastScratchSoundMs = 0;

  private beatClock = 0;
  private lastDjState: DJState | null = null;
  private disposed = false;

  constructor(
    callbacks: DJ3DDeckCallbacks = {},
    soundEngine: SoundEngine | null = null,
    options?: DJ3DDeckOptions
  ) {
    this.callbacks = callbacks;
    this.soundEngine = soundEngine;
    this.canControl = options?.canControl ?? (() => true);
    this.onUnauthorizedClick = options?.onUnauthorizedClick;

    this.group.name = 'DJ3DDeck';
    const pos = options?.position ?? DECK_DEFAULT_POS;
    this.group.position.set(pos.x, pos.y, pos.z);

    // PBR Materials — Editorial Craft palette
    const obsidianMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.obsidian, roughness: 0.38, metalness: 0.68 })
    );
    const charcoalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.48, metalness: 0.42 })
    );
    const woodMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 2, 1, { roughness: 0.58, metalness: 0.08 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 2, 1, { metalness: 0.88, roughness: 0.24 })
    );
    const slotMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#0D1014', roughness: 0.72, metalness: 0.35 })
    );

    // ── Single Sleek Wide Flat Table (5.6m × 1.15m × 1.08m), flush at y = 0 ──
    const plinth = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(DECK_WIDTH - 0.12, 0.06, DECK_DEPTH - 0.08)),
      obsidianMat
    );
    plinth.position.set(0, 0.03, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    const body = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(DECK_WIDTH - 0.28, 0.94, DECK_DEPTH - 0.13)),
      charcoalMat
    );
    body.position.set(0, 0.53, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    this.group.add(body);

    // Walnut side cheeks spanning full 5.6m width
    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.14, 1.02, DECK_DEPTH - 0.03)),
        woodMat
      );
      cheek.position.set(sx * (DECK_WIDTH / 2 - 0.07), 0.55, 0);
      cheek.castShadow = true;
      cheek.receiveShadow = true;
      this.group.add(cheek);

      const cheekTrim = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.025, 1.02, DECK_DEPTH)),
        brassMat
      );
      cheekTrim.position.set(sx * (DECK_WIDTH / 2 - 0.15), 0.55, 0);
      this.group.add(cheekTrim);
    }

    // Flat tabletop slab whose top surface sits at EXACTLY y = 1.08m
    this.deckSurface.position.set(0, DECK_HEIGHT, 0);
    this.group.add(this.deckSurface);

    const tabletop = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(DECK_WIDTH, 0.08, DECK_DEPTH)),
      obsidianMat
    );
    tabletop.position.set(0, -0.04, 0);
    tabletop.castShadow = true;
    tabletop.receiveShadow = true;
    this.deckSurface.add(tabletop);

    // Crisp brushed brass edge rims & zone inlays
    const frontRim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(DECK_WIDTH + 0.02, 0.032, 0.028)),
      brassMat
    );
    frontRim.position.set(0, -0.01, DECK_DEPTH / 2);
    this.deckSurface.add(frontRim);

    const rearRim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(DECK_WIDTH + 0.02, 0.032, 0.028)),
      brassMat
    );
    rearRim.position.set(0, -0.01, -DECK_DEPTH / 2);
    this.deckSurface.add(rearRim);

    for (const divX of [-1.62, -0.76, 0.76, 1.62]) {
      const inlay = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.018, 0.008, DECK_DEPTH - 0.08)),
        brassMat
      );
      inlay.position.set(divX, 0.003, 0);
      this.deckSurface.add(inlay);
    }

    // Subtle brass gooseneck task lamps on far rear corners
    for (const sx of [-1, 1]) {
      const lx = sx * 2.58;
      const stem = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.011, 0.013, 0.34, 8)),
        brassMat
      );
      stem.position.set(lx, 0.16, -0.45);
      stem.rotation.x = 0.24;
      this.deckSurface.add(stem);

      const shade = new THREE.Mesh(
        this.trackGeo(new THREE.ConeGeometry(0.056, 0.075, 12)),
        obsidianMat
      );
      shade.position.set(lx, 0.31, -0.38);
      shade.rotation.x = 0.62;
      this.deckSurface.add(shade);

      const bulb = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(0.024, 10, 10)),
        this.trackMat(
          new THREE.MeshStandardMaterial({
            color: PALETTE.cream,
            emissive: new THREE.Color(PALETTE.brassBright),
            emissiveIntensity: 1.4,
          })
        )
      );
      bulb.position.set(lx, 0.28, -0.37);
      this.deckSurface.add(bulb);
    }

    // ── ZONE 1 & 5: Left & Right Spinning 3D Turntable Platters (x = ±2.14) ──
    const platterBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.96, 0.024, 0.96));
    const platterMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#171B22', roughness: 0.34, metalness: 0.72 })
    );
    const rimGeo = this.trackGeo(new THREE.TorusGeometry(0.435, 0.018, 10, 44));
    const discGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.43, 0.036, 44));
    const spindleGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.06, 16));

    const leftVinylTex = this.trackTex(makeVinylTexture(PALETTE.crimson, 'DECK A'));
    const rightVinylTex = this.trackTex(makeVinylTexture(PALETTE.pine, 'DECK B'));
    this.leftDiscMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: leftVinylTex,
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0,
        roughness: 0.28,
        metalness: 0.32,
      })
    );
    this.rightDiscMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: rightVinylTex,
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0,
        roughness: 0.28,
        metalness: 0.32,
      })
    );
    this.leftPlatterRimMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 2, 1, {
        metalness: 0.88,
        roughness: 0.24,
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0,
      })
    );
    this.rightPlatterRimMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 2, 1, {
        metalness: 0.88,
        roughness: 0.24,
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0,
      })
    );

    const buildTurntable = (
      platterGroup: THREE.Group,
      x: number,
      discMat: THREE.MeshStandardMaterial,
      rimMat: THREE.MeshStandardMaterial,
      kind: InteractiveKind
    ): void => {
      const base = new THREE.Mesh(platterBaseGeo, platterMat);
      base.position.set(x, 0.012, 0.02);
      base.receiveShadow = true;
      this.deckSurface.add(base);

      const rim = new THREE.Mesh(rimGeo, rimMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 0.034, 0.02);
      this.deckSurface.add(rim);

      platterGroup.position.set(x, 0.046, 0.02);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.castShadow = true;
      platterGroup.add(disc);
      this.registerInteractive(disc, { kind });

      const spindle = new THREE.Mesh(spindleGeo, brassMat);
      spindle.position.y = 0.024;
      platterGroup.add(spindle);
      this.deckSurface.add(platterGroup);

      const armBase = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.052, 0.062, 0.044, 16)),
        brassMat
      );
      armBase.position.set(x + 0.38, 0.046, -0.34);
      this.deckSurface.add(armBase);

      const armRod = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.44, 8)),
        brassMat
      );
      armRod.rotation.z = Math.PI / 2;
      armRod.rotation.y = 0.48;
      armRod.position.set(x + 0.26, 0.078, -0.17);
      this.deckSurface.add(armRod);

      const headShell = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.036, 0.024, 0.068)),
        obsidianMat
      );
      headShell.rotation.y = 0.48;
      headShell.position.set(x + 0.14, 0.072, -0.04);
      this.deckSurface.add(headShell);
    };

    buildTurntable(this.leftPlatterGroup, -2.14, this.leftDiscMat, this.leftPlatterRimMat, 'platter_left');
    buildTurntable(this.rightPlatterGroup, 2.14, this.rightDiscMat, this.rightPlatterRimMat, 'platter_right');

    // ── ZONE 2: Transport, Track Preset Cycle & BPM Encoder (x = -1.19) ──
    const zone2X = -1.19;

    // 3D Play/Pause glowing LED button
    const playBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.58, 0.022, 0.26)),
      brassMat
    );
    playBezel.position.set(zone2X, 0.011, -0.28);
    this.deckSurface.add(playBezel);

    const playTex = this.trackTex(makeLabelTexture('OYNAT / DURAKLAT', 'PLAY • PAUSE', '#1B2B24', PALETTE.cream, 384, 144));
    this.playCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: playTex,
        color: PALETTE.crimson,
        emissive: new THREE.Color(PALETTE.crimson),
        emissiveIntensity: 0.9,
        roughness: 0.24,
        metalness: 0.2,
      })
    );
    this.playCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.52, 0.052, 0.21)),
      this.playCapMat
    );
    this.playCapMesh.position.set(zone2X, 0.042, -0.28);
    this.playCapMesh.castShadow = true;
    this.deckSurface.add(this.playCapMesh);
    this.registerInteractive(this.playCapMesh, { kind: 'play_toggle' });

    // 3D Hazır Set Değiştir (Track Cycle) button
    const trackBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.58, 0.022, 0.24)),
      brassMat
    );
    trackBezel.position.set(zone2X, 0.011, 0.02);
    this.deckSurface.add(trackBezel);

    this.trackCanvas = document.createElement('canvas');
    this.trackCanvas.width = 384;
    this.trackCanvas.height = 144;
    this.trackCtx = this.trackCanvas.getContext('2d');
    this.trackTexture = this.trackTex(new THREE.CanvasTexture(this.trackCanvas));
    this.trackTexture.colorSpace = THREE.SRGBColorSpace;
    this.trackTexture.anisotropy = 4;

    const trackCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.trackTexture,
        emissiveMap: this.trackTexture,
        emissive: new THREE.Color(PALETTE.brass),
        emissiveIntensity: 0.42,
        roughness: 0.3,
        metalness: 0.22,
      })
    );
    this.trackCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.52, 0.048, 0.19)),
      trackCapMat
    );
    this.trackCapMesh.position.set(zone2X, 0.04, 0.02);
    this.trackCapMesh.castShadow = true;
    this.deckSurface.add(this.trackCapMesh);
    this.registerInteractive(this.trackCapMesh, { kind: 'track_cycle' });

    // 3D BPM / Tempo Encoder (0.8× / 1.0× / 1.25×) with 3 LED dots
    const tempoPlateTex = this.trackTex(
      makeLabelTexture('BPM / HIZ', '0.8×  •  1.0×  •  1.25×', PALETTE.charcoal, PALETTE.brassBright, 384, 160)
    );
    const tempoPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.58, 0.014, 0.28)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: tempoPlateTex, roughness: 0.5 }))
    );
    tempoPlate.position.set(zone2X, 0.007, 0.34);
    this.deckSurface.add(tempoPlate);

    this.tempoKnobGroup.position.set(zone2X, 0.046, 0.32);
    const tempoCylinder = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.072, 0.082, 0.068, 24)),
      brassMat
    );
    tempoCylinder.castShadow = true;
    const tempoTop = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.016, 20)),
      obsidianMat
    );
    tempoTop.position.y = 0.038;
    const tempoNotch = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.015, 0.022, 0.046)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: 1.15,
        })
      )
    );
    tempoNotch.position.set(0, 0.042, -0.026);
    this.tempoKnobGroup.add(tempoCylinder, tempoTop, tempoNotch);
    this.deckSurface.add(this.tempoKnobGroup);
    this.registerInteractive(tempoCylinder, { kind: 'tempo_knob' });
    this.registerInteractive(tempoTop, { kind: 'tempo_knob' });

    const ledGeo = this.trackGeo(new THREE.SphereGeometry(0.017, 10, 10));
    for (let i = 0; i < 3; i++) {
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.brass,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: i === 1 ? 1.3 : 0.1,
        })
      );
      const dot = new THREE.Mesh(ledGeo, mat);
      dot.position.set(zone2X - 0.14 + i * 0.14, 0.022, 0.44);
      this.deckSurface.add(dot);
      this.tempoLeds.push(mat);
    }

    // ── ZONE 3: Center Mixer — Filters, Crossfader, Volume Slider, YouTube Monitor ──
    const mixerPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.42, 0.012, 1.02)),
      charcoalMat
    );
    mixerPlate.position.set(0, 0.006, -0.02);
    mixerPlate.receiveShadow = true;
    this.deckSurface.add(mixerPlate);

    // 3D Low-Pass & High-Pass Filter Knobs with LED Rings
    this.lowPassRig = this.buildFilterKnob(
      -0.36,
      -0.32,
      'LOW-PASS',
      'LP FİLTRE',
      'lowpass_knob',
      PALETTE.brass,
      obsidianMat,
      brassMat
    );
    this.highPassRig = this.buildFilterKnob(
      0.36,
      -0.32,
      'HIGH-PASS',
      'HP FİLTRE',
      'highpass_knob',
      PALETTE.pineBright,
      obsidianMat,
      brassMat
    );

    // 3D Crossfader Slider (A | B — Click OR drag!)
    const cfPlateTex = this.trackTex(
      makeLabelTexture('A    |    B', 'CROSSFADER', PALETTE.obsidian, PALETTE.cream, 512, 112)
    );
    const cfPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.06, 0.012, 0.16)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: cfPlateTex, roughness: 0.48 }))
    );
    cfPlate.position.set(0, 0.014, -0.03);
    this.deckSurface.add(cfPlate);

    this.crossfaderTrack = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.88, 0.024, 0.088)),
      slotMat
    );
    this.crossfaderTrack.position.set(0, 0.022, -0.03);
    this.deckSurface.add(this.crossfaderTrack);
    this.registerInteractive(this.crossfaderTrack, { kind: 'crossfader_track' });

    this.crossfaderKnobGroup.position.set(0, 0.056, -0.03);
    const cfBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.082, 0.056, 0.118)), obsidianMat);
    const cfCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.086, 0.02, 0.122)), brassMat);
    cfCap.position.y = 0.028;
    const cfLine = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.015, 0.026, 0.124)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: 0.9,
        })
      )
    );
    cfLine.position.y = 0.032;
    this.crossfaderKnobGroup.add(cfBody, cfCap, cfLine);
    this.deckSurface.add(this.crossfaderKnobGroup);
    this.registerInteractive(cfBody, { kind: 'crossfader_knob' });
    this.registerInteractive(cfCap, { kind: 'crossfader_knob' });

    // 3D Volume Slider (SES — Click OR drag!)
    const volPlateTex = this.trackTex(
      makeLabelTexture('SES SEVİYESİ', '0%  ──────  100%', PALETTE.obsidian, PALETTE.brassBright, 512, 112)
    );
    const volPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.06, 0.012, 0.16)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: volPlateTex, roughness: 0.48 }))
    );
    volPlate.position.set(0, 0.014, 0.19);
    this.deckSurface.add(volPlate);

    this.volumeTrack = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.88, 0.024, 0.088)),
      slotMat
    );
    this.volumeTrack.position.set(0, 0.022, 0.19);
    this.deckSurface.add(this.volumeTrack);
    this.registerInteractive(this.volumeTrack, { kind: 'volume_track' });

    this.volumeKnobGroup.position.set(0, 0.056, 0.19);
    const vBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.082, 0.056, 0.118)), obsidianMat);
    const vCap = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.086, 0.02, 0.122)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: PALETTE.pineBright, roughness: 0.3, metalness: 0.45 }))
    );
    vCap.position.y = 0.028;
    const vLine = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.015, 0.026, 0.124)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.cream),
          emissiveIntensity: 0.9,
        })
      )
    );
    vLine.position.y = 0.032;
    this.volumeKnobGroup.add(vBody, vCap, vLine);
    this.deckSurface.add(this.volumeKnobGroup);
    this.registerInteractive(vBody, { kind: 'volume_knob' });
    this.registerInteractive(vCap, { kind: 'volume_knob' });

    // 3D Low-Profile Dual-Sided YouTube Link Monitor (clear sightline over desk!)
    for (const rx of [-0.52, 0.52]) {
      const riser = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.06, 0.14, 0.055)),
        brassMat
      );
      riser.position.set(rx, 0.07, 0.45);
      this.deckSurface.add(riser);
    }

    const monitorGroup = new THREE.Group();
    monitorGroup.position.set(0, 0.27, 0.45);

    const monitorFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.48, 0.36, 0.06)),
      obsidianMat
    );
    monitorFrame.castShadow = true;
    monitorGroup.add(monitorFrame);

    const monitorTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.52, 0.4, 0.042)),
      brassMat
    );
    monitorGroup.add(monitorTrim);

    this.ytCanvas = document.createElement('canvas');
    this.ytCanvas.width = 768;
    this.ytCanvas.height = 192;
    this.ytCtx = this.ytCanvas.getContext('2d');
    this.ytTexture = this.trackTex(new THREE.CanvasTexture(this.ytCanvas));
    this.ytTexture.colorSpace = THREE.SRGBColorSpace;
    this.ytTexture.anisotropy = 8;

    const screenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.ytTexture,
        emissiveMap: this.ytTexture,
        emissive: new THREE.Color('#FFFFFF'),
        emissiveIntensity: 0.72,
        roughness: 0.2,
        metalness: 0.05,
      })
    );
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(1.38, 0.29));
    // Crowd-facing (+Z)
    const screenFront = new THREE.Mesh(screenGeo, screenMat);
    screenFront.position.z = 0.032;
    monitorGroup.add(screenFront);
    this.registerInteractive(screenFront, { kind: 'youtube_screen' });

    // DJ-facing (-Z)
    const screenBack = new THREE.Mesh(screenGeo, screenMat);
    screenBack.rotation.y = Math.PI;
    screenBack.position.z = -0.032;
    monitorGroup.add(screenBack);
    this.registerInteractive(screenBack, { kind: 'youtube_screen' });

    this.deckSurface.add(monitorGroup);

    // ── ZONE 4: 8 Physical 3D FX Pads + Strob + Sis + Devral/Bırak (x = +1.19) ──
    const zone4X = 1.19;

    const padBed = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.76, 0.014, 0.42)),
      obsidianMat
    );
    padBed.position.set(zone4X, 0.007, 0.14);
    this.deckSurface.add(padBed);

    const padGeo = this.trackGeo(new THREE.BoxGeometry(0.158, 0.048, 0.146));
    for (let i = 0; i < PAD_SPECS.length; i++) {
      const spec = PAD_SPECS[i];
      const col = i % 4;
      const row = Math.floor(i / 4);
      const px = zone4X - 0.264 + col * 0.176;
      const pz = 0.04 + row * 0.19;
      const baseColor = new THREE.Color(spec.color);
      const padTex = this.trackTex(makeLabelTexture(spec.label, undefined, spec.color, PALETTE.obsidian));
      const padMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: padTex,
          color: baseColor.clone(),
          emissive: baseColor.clone(),
          emissiveIntensity: 0.2,
          roughness: 0.3,
          metalness: 0.18,
        })
      );
      const padMesh = new THREE.Mesh(padGeo, padMat);
      const baseY = 0.038;
      padMesh.position.set(px, baseY, pz);
      padMesh.castShadow = true;
      this.deckSurface.add(padMesh);
      this.registerInteractive(padMesh, { kind: 'fx_pad', padIndex: i });
      this.padRigs.push({ mesh: padMesh, mat: padMat, baseY, baseColor, pressEnergy: 0 });
    }

    // Strob Toggle Button
    const strobBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.23, 0.02, 0.2)),
      brassMat
    );
    strobBezel.position.set(zone4X - 0.255, 0.01, -0.28);
    this.deckSurface.add(strobBezel);

    const strobeTex = this.trackTex(makeLabelTexture('STROB', undefined, '#242931', PALETTE.brassBright));
    this.strobeCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: strobeTex,
        color: '#3A3E45',
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0.12,
        roughness: 0.28,
        metalness: 0.24,
      })
    );
    this.strobeCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.195, 0.048, 0.16)),
      this.strobeCapMat
    );
    this.strobeCapMesh.position.set(zone4X - 0.255, 0.04, -0.28);
    this.strobeCapMesh.castShadow = true;
    this.deckSurface.add(this.strobeCapMesh);
    this.registerInteractive(this.strobeCapMesh, { kind: 'strobe_toggle' });

    // Sis Toggle Button
    const fogBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.23, 0.02, 0.2)),
      brassMat
    );
    fogBezel.position.set(zone4X, 0.01, -0.28);
    this.deckSurface.add(fogBezel);

    const fogTex = this.trackTex(makeLabelTexture('SİS', undefined, '#1E2A27', PALETTE.cream));
    this.fogCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: fogTex,
        color: '#2A3532',
        emissive: new THREE.Color(PALETTE.pineBright),
        emissiveIntensity: 0.12,
        roughness: 0.28,
        metalness: 0.24,
      })
    );
    this.fogCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.195, 0.048, 0.16)),
      this.fogCapMat
    );
    this.fogCapMesh.position.set(zone4X, 0.04, -0.28);
    this.fogCapMesh.castShadow = true;
    this.deckSurface.add(this.fogCapMesh);
    this.registerInteractive(this.fogCapMesh, { kind: 'fog_toggle' });

    // Devral / Bırak (Claim / Release) Button
    const claimBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.23, 0.02, 0.2)),
      brassMat
    );
    claimBezel.position.set(zone4X + 0.255, 0.01, -0.28);
    this.deckSurface.add(claimBezel);

    this.claimCanvas = document.createElement('canvas');
    this.claimCanvas.width = 256;
    this.claimCanvas.height = 160;
    this.claimCtx = this.claimCanvas.getContext('2d');
    this.claimTexture = this.trackTex(new THREE.CanvasTexture(this.claimCanvas));
    this.claimTexture.colorSpace = THREE.SRGBColorSpace;
    this.claimTexture.anisotropy = 4;

    this.claimCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.claimTexture,
        color: PALETTE.brass,
        emissive: new THREE.Color(PALETTE.brass),
        emissiveIntensity: 0.35,
        roughness: 0.28,
        metalness: 0.24,
      })
    );
    this.claimCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.195, 0.048, 0.16)),
      this.claimCapMat
    );
    this.claimCapMesh.position.set(zone4X + 0.255, 0.04, -0.28);
    this.claimCapMesh.castShadow = true;
    this.deckSurface.add(this.claimCapMesh);
    this.registerInteractive(this.claimCapMesh, { kind: 'claim_release' });

    // ── Front Fascia (+Z facing crowd): LED Volume Bar + Dynamic DJ Sign ──
    const volHousing = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.96, 0.11, 0.07)),
      obsidianMat
    );
    volHousing.position.set(0, 0.9, DECK_DEPTH / 2 - 0.04);
    this.group.add(volHousing);
    this.frontVolumeBarMesh = volHousing;
    this.registerInteractive(volHousing, { kind: 'volume_bar' });

    const segGeo = this.trackGeo(new THREE.BoxGeometry(0.138, 0.068, 0.04));
    for (let i = 0; i < FRONT_VOLUME_SEGMENTS; i++) {
      const frac = i / (FRONT_VOLUME_SEGMENTS - 1);
      const colHex = frac < 0.5 ? PALETTE.pineBright : frac < 0.82 ? PALETTE.brass : PALETTE.crimson;
      const baseColor = new THREE.Color(colHex);
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: baseColor.clone(),
          emissive: baseColor.clone(),
          emissiveIntensity: 0.15,
          roughness: 0.25,
          metalness: 0.2,
        })
      );
      const mesh = new THREE.Mesh(segGeo, mat);
      mesh.position.set(-1.3125 + i * 0.175, 0.9, DECK_DEPTH / 2 - 0.01);
      this.group.add(mesh);
      this.registerInteractive(mesh, { kind: 'volume_bar' });
      this.frontVolumeSegments.push({ mesh, mat, baseColor });
    }

    const signFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(3.64, 0.66, 0.07)),
      brassMat
    );
    signFrame.position.set(0, 0.44, DECK_DEPTH / 2 - 0.04);
    this.group.add(signFrame);

    this.signCanvas = document.createElement('canvas');
    this.signCanvas.width = 1152;
    this.signCanvas.height = 224;
    this.signCtx = this.signCanvas.getContext('2d');
    this.signTexture = this.trackTex(new THREE.CanvasTexture(this.signCanvas));
    this.signTexture.colorSpace = THREE.SRGBColorSpace;
    this.signTexture.anisotropy = 8;

    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.signTexture,
        emissiveMap: this.signTexture,
        emissive: new THREE.Color(PALETTE.cream),
        emissiveIntensity: 0.48,
        roughness: 0.3,
        metalness: 0.08,
      })
    );
    const signPlane = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(3.5, 0.56)),
      signMat
    );
    signPlane.position.set(0, 0.44, DECK_DEPTH / 2 + 0.002);
    this.group.add(signPlane);
    this.registerInteractive(signPlane, { kind: 'dj_sign' });

    // Initial canvas paints
    this.renderTrackButton(null);
    this.renderClaimButton(null);
    this.renderYouTubeScreen(null);
    this.renderDjSign(null);
  }

  /**
   * Returns world-space anchor above the deck for floating "DJ Masası" label.
   */
  public getDeckAnchor(): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return new THREE.Vector3(0, 1.92, 0).applyMatrix4(this.group.matrixWorld);
  }

  /**
   * Raycasts pointer click in NDC (-1..1) against all interactive 3D DJ Desk controls.
   * Returns true if a deck control was hit (so orbit/camera/world click can yield).
   */
  public handlePointerDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (this.disposed) return false;
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, camera);

    const hits = this.raycaster.intersectObjects(this.interactiveMeshes, false);
    if (hits.length === 0) return false;

    const hit = hits[0];
    const meta = this.interactiveMap.get(hit.object);
    if (!meta) return false;

    // DJ sign always requests claim/takeover
    if (meta.kind === 'dj_sign') {
      this.callbacks.onTakeoverRequest?.();
      return true;
    }

    // Claim / Release booth button
    if (meta.kind === 'claim_release') {
      this.claimButtonPress = 1;
      const hasOwner = Boolean(this.lastDjState?.activeDjId);
      if (hasOwner && this.canControl()) {
        this.callbacks.onReleaseBooth?.();
      } else {
        this.callbacks.onTakeoverRequest?.();
      }
      return true;
    }

    if (!this.canControl()) {
      this.onUnauthorizedClick?.();
      return true;
    }

    switch (meta.kind) {
      case 'platter_left': {
        this.activeDrag = 'platter_left';
        this.lastScratchNdcX = ndcX;
        this.triggerScratchVisual('left');
        this.soundEngine?.playVinylScratch('wikki');
        this.callbacks.onScratch?.('left');
        return true;
      }
      case 'platter_right': {
        this.activeDrag = 'platter_right';
        this.lastScratchNdcX = ndcX;
        this.triggerScratchVisual('right');
        this.soundEngine?.playVinylScratch('wikki');
        this.callbacks.onScratch?.('right');
        return true;
      }
      case 'play_toggle': {
        this.playButtonPress = 1;
        this.callbacks.onTogglePlay?.();
        return true;
      }
      case 'track_cycle': {
        this.trackButtonPress = 1;
        this.trackStepIndex = (this.trackStepIndex + 1) % TRACK_PRESETS.length;
        const nextPreset = TRACK_PRESETS[this.trackStepIndex];
        this.callbacks.onCycleTrack?.(nextPreset.id, nextPreset.bpm);
        return true;
      }
      case 'strobe_toggle': {
        this.strobeButtonPress = 1;
        this.callbacks.onToggleStrobe?.();
        return true;
      }
      case 'fog_toggle': {
        this.fogButtonPress = 1;
        this.callbacks.onToggleFog?.();
        return true;
      }
      case 'tempo_knob': {
        this.tempoStepIndex = (this.tempoStepIndex + 1) % TEMPO_STEPS.length;
        const step = TEMPO_STEPS[this.tempoStepIndex];
        this.callbacks.onTempoCycle?.(step.rate, step.bpm);
        return true;
      }
      case 'lowpass_knob': {
        this.lowPassStepIndex = (this.lowPassStepIndex + 1) % LOW_PASS_STEPS.length;
        this.callbacks.onLowPassCycle?.(LOW_PASS_STEPS[this.lowPassStepIndex]);
        return true;
      }
      case 'highpass_knob': {
        this.highPassStepIndex = (this.highPassStepIndex + 1) % HIGH_PASS_STEPS.length;
        this.callbacks.onHighPassCycle?.(HIGH_PASS_STEPS[this.highPassStepIndex]);
        return true;
      }
      case 'crossfader_knob': {
        this.activeDrag = 'crossfader';
        return true;
      }
      case 'crossfader_track': {
        this.activeDrag = 'crossfader';
        const val = this.computeCrossfaderFromWorldPoint(hit.point);
        this.crossfaderTarget = val;
        this.callbacks.onCrossfaderChange?.(val);
        return true;
      }
      case 'volume_knob': {
        this.activeDrag = 'volume';
        return true;
      }
      case 'volume_track': {
        this.activeDrag = 'volume';
        const vol = this.computeVolumeFromTrackPoint(hit.point);
        this.volumeTarget = vol;
        this.callbacks.onVolumeChange?.(vol);
        return true;
      }
      case 'volume_bar': {
        const local = this.frontVolumeBarMesh.worldToLocal(this.tempVec.copy(hit.point));
        const vol = clamp((local.x + 1.38) / 2.76, 0, 1);
        const rounded = Math.round(vol * 100) / 100;
        this.volumeTarget = rounded;
        this.callbacks.onVolumeChange?.(rounded);
        return true;
      }
      case 'fx_pad': {
        const slotIdx = meta.padIndex ?? 0;
        const soundIdx = PAD_SPECS[slotIdx]?.soundIndex ?? slotIdx;
        this.triggerPadVisual(soundIdx);
        this.soundEngine?.triggerDjPad(soundIdx);
        this.callbacks.onPadPress?.(soundIdx);
        return true;
      }
      case 'youtube_screen': {
        this.callbacks.onOpenYouTubeInput?.();
        return true;
      }
    }
  }

  /**
   * Drag handler for smoothly sliding either the 3D crossfader or the 3D volume slider.
   */
  public handlePointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (this.disposed || !this.activeDrag) return false;
    if (this.activeDrag === 'platter_left' || this.activeDrag === 'platter_right') {
      const dx = ndcX - this.lastScratchNdcX;
      if (Math.abs(dx) > 0.012) {
        this.lastScratchNdcX = ndcX;
        const spin = clamp(dx * 160, -28, 28);
        const vel = clamp(Math.abs(dx) * 28, 0.75, 2.1);
        if (this.activeDrag === 'platter_left') {
          this.leftScratchSpin = spin;
          this.leftScratchFlash = Math.max(this.leftScratchFlash, 0.72);
        } else {
          this.rightScratchSpin = spin;
          this.rightScratchFlash = Math.max(this.rightScratchFlash, 0.72);
        }
        const nowMs = performance.now();
        if (nowMs - this.lastScratchSoundMs >= 105) {
          this.lastScratchSoundMs = nowMs;
          this.soundEngine?.playVinylScratch(dx >= 0 ? 'forward' : 'back', vel);
          this.callbacks.onScratch?.(this.activeDrag === 'platter_left' ? 'left' : 'right');
        }
      }
      return true;
    }

    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, camera);

    if (this.activeDrag === 'crossfader') {
      const hits = this.raycaster.intersectObject(this.crossfaderTrack, false);
      if (hits.length > 0) {
        const val = this.computeCrossfaderFromWorldPoint(hits[0].point);
        this.crossfaderTarget = val;
        this.callbacks.onCrossfaderChange?.(val);
      }
      return true;
    }

    const hits = this.raycaster.intersectObject(this.volumeTrack, false);
    if (hits.length > 0) {
      const vol = this.computeVolumeFromTrackPoint(hits[0].point);
      this.volumeTarget = vol;
      this.callbacks.onVolumeChange?.(vol);
    }
    return true;
  }

  public triggerScratchVisual(deck: 'left' | 'right' = 'left'): void {
    if (deck === 'left') {
      this.leftScratchTimer = SCRATCH_RUB_DURATION;
      this.leftScratchFlash = 1.0;
      this.leftScratchDir = 1;
    } else {
      this.rightScratchTimer = SCRATCH_RUB_DURATION;
      this.rightScratchFlash = 1.0;
      this.rightScratchDir = -1;
    }
  }

  /**
   * Ends an active 3D slider drag gesture.
   */
  public handlePointerUp(): void {
    this.activeDrag = null;
  }

  /**
   * Triggers physical downward depression & warm flash glow on an FX sampler pad (0..7).
   */
  public triggerPadVisual(padIndex: number): void {
    const mapped = PAD_SPECS.findIndex((p) => p.soundIndex === padIndex);
    const idx =
      mapped >= 0
        ? mapped
        : ((Math.floor(padIndex) % this.padRigs.length) + this.padRigs.length) % this.padRigs.length;
    const rig = this.padRigs[idx];
    if (rig) {
      rig.pressEnergy = 1.0;
    }
  }

  /**
   * Animates platters, buttons, sliders, tempo encoder, filter LED rings, FX pads,
   * front volume LEDs, YouTube monitor, and dynamic DJ (İSİM) stage sign.
   */
  public update(dt: number, time: number, dj: DJState): void {
    if (this.disposed) return;

    this.lastDjState = dj;
    const stepDt = clamp(dt, 0.001, 0.1);
    const rate = clamp(Number.isFinite(dj.playbackRate) ? dj.playbackRate : 1, 0.75, 1.5);
    const bpm = clamp(Number.isFinite(dj.bpm) ? dj.bpm : 118, 60, 180);

    // Sync preset index from authoritative state
    const presetIdx = TRACK_PRESETS.findIndex((t) => t.id === dj.trackId);
    if (presetIdx >= 0) this.trackStepIndex = presetIdx;

    // 1. Turntable spinning platters (with brisk forward-back-forward rub & ring flash feedback)
    const baseSpin = dj.isPlaying ? (bpm / 118) * rate * 2.15 : 0;
    this.leftScratchSpin *= Math.max(0, 1 - stepDt * 7.5);
    this.rightScratchSpin *= Math.max(0, 1 - stepDt * 7.5);

    let leftRubSpin = 0;
    if (this.leftScratchTimer > 0) {
      const progress = 1 - this.leftScratchTimer / SCRATCH_RUB_DURATION;
      const decay = Math.pow(Math.max(0, 1 - progress), 1.35);
      // 3-stroke forward -> back -> forward vinyl rub
      leftRubSpin = Math.sin(progress * Math.PI * 3) * 24.0 * decay * this.leftScratchDir;
      this.leftScratchTimer = Math.max(0, this.leftScratchTimer - stepDt);
    }

    let rightRubSpin = 0;
    if (this.rightScratchTimer > 0) {
      const progress = 1 - this.rightScratchTimer / SCRATCH_RUB_DURATION;
      const decay = Math.pow(Math.max(0, 1 - progress), 1.35);
      rightRubSpin = Math.sin(progress * Math.PI * 3) * 24.0 * decay * this.rightScratchDir;
      this.rightScratchTimer = Math.max(0, this.rightScratchTimer - stepDt);
    }

    this.leftScratchFlash = Math.max(0, this.leftScratchFlash - stepDt * 3.1);
    this.rightScratchFlash = Math.max(0, this.rightScratchFlash - stepDt * 3.1);

    const leftBase = this.leftScratchTimer > 0 ? baseSpin * 0.15 : baseSpin;
    const rightBase = this.rightScratchTimer > 0 ? baseSpin * 0.15 : baseSpin;

    this.leftAngle = (this.leftAngle + (leftBase + this.leftScratchSpin + leftRubSpin) * stepDt) % (Math.PI * 2);
    this.rightAngle = (this.rightAngle + (rightBase + this.rightScratchSpin + rightRubSpin) * stepDt) % (Math.PI * 2);
    this.leftPlatterGroup.rotation.y = this.leftAngle;
    this.rightPlatterGroup.rotation.y = this.rightAngle;

    // Subtle tactile press & platter ring/deck flash feedback during scratch
    this.leftPlatterGroup.position.y = 0.046 - this.leftScratchFlash * 0.004;
    this.rightPlatterGroup.position.y = 0.046 - this.rightScratchFlash * 0.004;
    this.leftPlatterRimMat.emissiveIntensity = this.leftScratchFlash * 1.55;
    this.rightPlatterRimMat.emissiveIntensity = this.rightScratchFlash * 1.55;
    this.leftDiscMat.emissiveIntensity = this.leftScratchFlash * 0.24;
    this.rightDiscMat.emissiveIntensity = this.rightScratchFlash * 0.24;

    // 2. Beat pulse
    if (dj.isPlaying) {
      this.beatClock = (this.beatClock + stepDt * (bpm / 60) * rate) % 1024;
    }
    const beatPulse = dj.isPlaying ? Math.pow(Math.max(0, 1 - (this.beatClock % 1) * 2.4), 2) : 0;

    // 3. Play/Pause LED button
    this.playButtonPress = Math.max(0, this.playButtonPress - stepDt * 6.5);
    this.playCapMesh.position.y = 0.042 - this.playButtonPress * 0.022;
    if (dj.isPlaying) {
      this.playCapMat.color.set(PALETTE.pineBright);
      this.playCapMat.emissive.set(PALETTE.pineBright);
      this.playCapMat.emissiveIntensity = 0.92 + beatPulse * 0.65;
    } else {
      this.playCapMat.color.set(PALETTE.crimson);
      this.playCapMat.emissive.set(PALETTE.crimson);
      this.playCapMat.emissiveIntensity = 0.65 + Math.sin(time * 3.2) * 0.14;
    }

    // 4. Track Cycle / Strobe / Fog / Claim-Release button presses
    this.trackButtonPress = Math.max(0, this.trackButtonPress - stepDt * 6.5);
    this.trackCapMesh.position.y = 0.04 - this.trackButtonPress * 0.02;

    this.strobeButtonPress = Math.max(0, this.strobeButtonPress - stepDt * 6.5);
    this.strobeCapMesh.position.y = 0.04 - this.strobeButtonPress * 0.02;
    const strobeBlink = dj.strobeActive && Math.sin(time * 18) > 0;
    this.strobeCapMat.color.set(dj.strobeActive ? PALETTE.cream : '#3A3E45');
    this.strobeCapMat.emissive.set(strobeBlink ? PALETTE.cream : PALETTE.brassBright);
    this.strobeCapMat.emissiveIntensity = dj.strobeActive ? (strobeBlink ? 1.85 : 0.65) : 0.1;

    this.fogButtonPress = Math.max(0, this.fogButtonPress - stepDt * 6.5);
    this.fogCapMesh.position.y = 0.04 - this.fogButtonPress * 0.02;
    this.fogCapMat.color.set(dj.fogActive ? PALETTE.pineBright : '#2A3532');
    this.fogCapMat.emissive.set(PALETTE.pineBright);
    this.fogCapMat.emissiveIntensity = dj.fogActive ? 0.95 + Math.sin(time * 2.5) * 0.2 : 0.1;

    this.claimButtonPress = Math.max(0, this.claimButtonPress - stepDt * 6.5);
    this.claimCapMesh.position.y = 0.04 - this.claimButtonPress * 0.02;

    // 5. Crossfader slider
    if (this.activeDrag !== 'crossfader') {
      this.crossfaderTarget = clamp(dj.crossfader, -1, 1);
    }
    this.crossfaderCurrent += (this.crossfaderTarget - this.crossfaderCurrent) * Math.min(1, stepDt * 14);
    this.crossfaderKnobGroup.position.x = this.crossfaderCurrent * (CROSSFADER_SPAN / 2);

    // 6. Volume slider
    if (this.activeDrag !== 'volume') {
      this.volumeTarget = clamp(dj.volume, 0, 1);
    }
    this.volumeCurrent += (this.volumeTarget - this.volumeCurrent) * Math.min(1, stepDt * 14);
    this.volumeKnobGroup.position.x = (this.volumeCurrent - 0.5) * VOLUME_SLIDER_SPAN;

    // 7. Tempo / BPM rotary knob & LEDs
    const targetTempoStep = rate < 0.9 ? 0 : rate > 1.12 ? 2 : 1;
    this.tempoStepIndex = targetTempoStep;
    const targetTempoAngle = targetTempoStep === 0 ? 0.95 : targetTempoStep === 2 ? -0.95 : 0;
    this.tempoVisualAngle += (targetTempoAngle - this.tempoVisualAngle) * Math.min(1, stepDt * 10);
    this.tempoKnobGroup.rotation.y = this.tempoVisualAngle;
    for (let i = 0; i < this.tempoLeds.length; i++) {
      this.tempoLeds[i].emissiveIntensity = i === targetTempoStep ? 1.45 : 0.08;
    }

    // 8. Low-Pass & High-Pass Filter Knobs & LED rings
    this.lowPassStepIndex = closestStepIndex(dj.lowPassHz, LOW_PASS_STEPS);
    this.updateFilterKnobVisual(this.lowPassRig, this.lowPassStepIndex, LOW_PASS_STEPS.length, stepDt);

    this.highPassStepIndex = closestStepIndex(dj.highPassHz, HIGH_PASS_STEPS);
    this.updateFilterKnobVisual(this.highPassRig, this.highPassStepIndex, HIGH_PASS_STEPS.length, stepDt);

    // 9. 8 Physical FX Pads
    for (let i = 0; i < this.padRigs.length; i++) {
      const rig = this.padRigs[i];
      if (rig.pressEnergy > 0) {
        rig.pressEnergy = Math.max(0, rig.pressEnergy - stepDt * 5.2);
      }
      rig.mesh.position.y = rig.baseY - rig.pressEnergy * 0.024;
      rig.mat.emissive.copy(rig.baseColor);
      rig.mat.emissiveIntensity = 0.18 + rig.pressEnergy * 1.45 + beatPulse * 0.08;
    }

    // 10. Front 3D Volume LED Bar
    const vol = clamp(dj.volume, 0, 1);
    const activeCount = Math.round(vol * FRONT_VOLUME_SEGMENTS);
    for (let i = 0; i < this.frontVolumeSegments.length; i++) {
      const seg = this.frontVolumeSegments[i];
      const lit = i < activeCount;
      const bounce = lit && dj.isPlaying ? beatPulse * (0.35 + (i / FRONT_VOLUME_SEGMENTS) * 0.45) : 0;
      seg.mat.emissive.copy(seg.baseColor);
      seg.mat.emissiveIntensity = lit ? 0.85 + bounce : 0.06;
      seg.mesh.scale.y = lit ? 1 + bounce * 0.25 : 0.72;
    }

    // 11. Dynamic CanvasTextures (updated only on change)
    this.renderTrackButton(dj);
    this.renderClaimButton(dj);
    this.renderYouTubeScreen(dj);
    this.renderDjSign(dj);
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.group.removeFromParent();

    for (const geo of this.geometries) {
      geo.dispose();
    }
    this.geometries.length = 0;

    for (const mat of this.materials) {
      mat.dispose();
    }
    this.materials.length = 0;

    for (const tex of this.textures) {
      tex.dispose();
    }
    this.textures.length = 0;

    this.interactiveMeshes.length = 0;
    this.interactiveMap.clear();
    this.padRigs.length = 0;
    this.frontVolumeSegments.length = 0;
    this.tempoLeds.length = 0;
  }

  private buildFilterKnob(
    x: number,
    z: number,
    title: string,
    sub: string,
    kind: 'lowpass_knob' | 'highpass_knob',
    accentHex: string,
    obsidianMat: THREE.MeshStandardMaterial,
    brassMat: THREE.MeshStandardMaterial
  ): FilterKnobRig {
    const plateTex = this.trackTex(
      makeLabelTexture(title, sub, PALETTE.obsidian, accentHex, 256, 128)
    );
    const plate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.38, 0.012, 0.1)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.5 }))
    );
    plate.position.set(x, 0.013, z + 0.12);
    this.deckSurface.add(plate);

    const group = new THREE.Group();
    group.position.set(x, 0.048, z - 0.02);

    const body = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.064, 0.074, 0.064, 24)),
      brassMat
    );
    body.castShadow = true;
    const cap = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.052, 0.052, 0.016, 20)),
      obsidianMat
    );
    cap.position.y = 0.036;
    const notch = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.014, 0.022, 0.04)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(accentHex),
          emissiveIntensity: 1.2,
        })
      )
    );
    notch.position.set(0, 0.04, -0.024);

    group.add(body, cap, notch);
    this.deckSurface.add(group);
    this.registerInteractive(body, { kind });
    this.registerInteractive(cap, { kind });

    // Glowing LED ring around knob (5 stepped arc dots)
    const ledGeo = this.trackGeo(new THREE.SphereGeometry(0.014, 8, 8));
    const leds: Array<{ mat: THREE.MeshStandardMaterial; color: THREE.Color }> = [];
    const ringRadius = 0.105;
    for (let i = 0; i < FILTER_LED_COUNT; i++) {
      const frac = i / (FILTER_LED_COUNT - 1);
      // Sweep arc from back-left to back-right in XZ
      const theta = Math.PI * (1.2 - frac * 1.4);
      const col = new THREE.Color(accentHex);
      const mat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: col.clone(),
          emissive: col.clone(),
          emissiveIntensity: i === 0 ? 1.35 : 0.08,
        })
      );
      const dot = new THREE.Mesh(ledGeo, mat);
      dot.position.set(x + Math.cos(theta) * ringRadius, 0.024, z - 0.02 - Math.sin(theta) * ringRadius);
      this.deckSurface.add(dot);
      leds.push({ mat, color: col });
    }

    return { group, leds, visualAngle: 1.1 };
  }

  private updateFilterKnobVisual(rig: FilterKnobRig, stepIndex: number, stepCount: number, stepDt: number): void {
    const frac = stepCount > 1 ? stepIndex / (stepCount - 1) : 0;
    const targetAngle = 1.1 - frac * 2.2;
    rig.visualAngle += (targetAngle - rig.visualAngle) * Math.min(1, stepDt * 12);
    rig.group.rotation.y = rig.visualAngle;
    for (let i = 0; i < rig.leds.length; i++) {
      const lit = i <= stepIndex;
      rig.leds[i].mat.emissive.copy(rig.leds[i].color);
      rig.leds[i].mat.emissiveIntensity = lit ? 1.35 : 0.08;
    }
  }

  private computeCrossfaderFromWorldPoint(worldPoint: THREE.Vector3): number {
    const local = this.crossfaderTrack.worldToLocal(this.tempVec.copy(worldPoint));
    return Math.round(clamp(local.x / (CROSSFADER_SPAN / 2), -1, 1) * 100) / 100;
  }

  private computeVolumeFromTrackPoint(worldPoint: THREE.Vector3): number {
    const local = this.volumeTrack.worldToLocal(this.tempVec.copy(worldPoint));
    return Math.round(clamp(local.x / VOLUME_SLIDER_SPAN + 0.5, 0, 1) * 100) / 100;
  }

  private renderTrackButton(dj: DJState | null): void {
    const isYt = dj?.mode === 'youtube';
    const preset = TRACK_PRESETS.find((t) => t.id === dj?.trackId) ?? TRACK_PRESETS[0];
    const topText = isYt ? 'HAZIR SET' : truncateText(preset.label, 14);
    const subText = isYt ? 'SYNTH\'E GEÇ' : `SET DEĞİŞTİR • ${preset.bpm} BPM`;
    const sig = `${isYt}|${topText}|${subText}`;
    if (sig === this.lastTrackSig || !this.trackCtx) return;
    this.lastTrackSig = sig;
    paintLabelCanvas(
      this.trackCtx,
      this.trackCanvas.width,
      this.trackCanvas.height,
      topText,
      subText,
      isYt ? '#22262E' : '#262119',
      PALETTE.cream
    );
    this.trackTexture.needsUpdate = true;
  }

  private renderClaimButton(dj: DJState | null): void {
    const hasOwner = Boolean(dj?.activeDjId);
    const mine = hasOwner && this.canControl();
    const label = mine ? 'BIRAK' : 'DEVRAL';
    const bg = mine ? PALETTE.pine : hasOwner ? '#3B1E1B' : '#2A2316';
    const emissiveHex = mine ? PALETTE.pineBright : hasOwner ? PALETTE.crimson : PALETTE.brass;
    const sig = `${label}|${bg}`;
    if (sig === this.lastClaimSig || !this.claimCtx) return;
    this.lastClaimSig = sig;

    paintLabelCanvas(
      this.claimCtx,
      this.claimCanvas.width,
      this.claimCanvas.height,
      label,
      mine ? 'KABİNDEN ÇIK' : 'SAHNE AL',
      bg,
      PALETTE.cream
    );
    this.claimCapMat.emissive.set(emissiveHex);
    this.claimCapMat.emissiveIntensity = mine ? 0.52 : hasOwner ? 0.45 : 0.32;
    this.claimTexture.needsUpdate = true;
  }

  private renderYouTubeScreen(dj: DJState | null): void {
    const isYt = Boolean(dj && dj.mode === 'youtube' && dj.youtubeVideoId);
    const title = isYt
      ? truncateText(dj?.youtubeTitle || 'YouTube Şarkısı', 34)
      : 'YouTube Linki Ekle';
    const sub = isYt
      ? dj?.isPlaying
        ? `ÇALIYOR • ${clamp(dj.playbackRate, 0.75, 1.5).toFixed(2).replace(/\.00$/, '')}× HIZ`
        : 'DURAKLATILDI • DEĞİŞTİRMEK İÇİN TIKLA'
      : 'Tıkla ve YouTube bağlantısı yapıştır';
    const statusKey = `${isYt}|${title}|${sub}|${dj?.isPlaying ?? false}`;
    if (statusKey === this.lastYtSignature || !this.ytCtx) return;
    this.lastYtSignature = statusKey;

    const ctx = this.ytCtx;
    const W = this.ytCanvas.width;
    const H = this.ytCanvas.height;

    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, PALETTE.obsidian);
    grad.addColorStop(1, PALETTE.charcoal);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = isYt ? PALETTE.brass : 'rgba(212,162,89,0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, W - 16, H - 16);

    ctx.fillStyle = isYt ? PALETTE.crimson : PALETTE.pine;
    ctx.fillRect(26, 24, 146, 36);
    ctx.fillStyle = PALETTE.cream;
    ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isYt ? 'YOUTUBE' : 'MEDYA', 99, 42);

    ctx.textAlign = 'right';
    ctx.fillStyle = PALETTE.brassBright;
    ctx.font = '600 18px monospace';
    ctx.fillText(isYt ? 'SENKRON YAYIN' : 'HAZIR', W - 30, 42);

    ctx.fillStyle = PALETTE.cream;
    ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, W / 2, 102);

    ctx.fillStyle = isYt && dj?.isPlaying ? PALETTE.pineBright : PALETTE.brassBright;
    ctx.font = '600 22px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, W / 2, 148);

    ctx.fillStyle = 'rgba(244,239,230,0.22)';
    ctx.fillRect(48, 172, W - 96, 4);
    if (isYt) {
      ctx.fillStyle = dj?.isPlaying ? PALETTE.pineBright : PALETTE.brass;
      ctx.fillRect(48, 172, (W - 96) * 0.62, 4);
    }

    this.ytTexture.needsUpdate = true;
  }

  private renderDjSign(dj: DJState | null): void {
    const hasDj = Boolean(dj && dj.activeDjName);
    const djName = hasDj ? truncateText(dj?.activeDjName ?? '', 24).toLocaleUpperCase('tr-TR') : '';
    const prestige = dj?.activeDjPrestige ?? 0;
    const isPlaying = Boolean(dj?.isPlaying);
    const modeLabel =
      dj?.mode === 'youtube' && dj.youtubeVideoId
        ? truncateText(dj.youtubeTitle || 'YouTube Parçası', 30)
        : dj?.trackId
        ? dj.trackId.replace(/_/g, ' ').toUpperCase()
        : 'SESSİZ';

    const sig = `${hasDj}|${djName}|${prestige}|${isPlaying}|${modeLabel}`;
    if (sig === this.lastSignSignature || !this.signCtx) return;
    this.lastSignSignature = sig;

    const ctx = this.signCtx;
    const W = this.signCanvas.width;
    const H = this.signCanvas.height;

    const grad = ctx.createLinearGradient(0, 0, 0, H);
    grad.addColorStop(0, PALETTE.charcoal);
    grad.addColorStop(1, PALETTE.obsidian);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = PALETTE.brass;
    ctx.lineWidth = 8;
    ctx.strokeRect(10, 10, W - 20, H - 20);

    ctx.beginPath();
    ctx.arc(68, H / 2, 16, 0, Math.PI * 2);
    ctx.fillStyle = isPlaying ? PALETTE.pineBright : PALETTE.crimson;
    ctx.fill();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (hasDj) {
      const prestigeTag = prestige > 0 ? `  ★${prestige}` : '';
      ctx.fillStyle = PALETTE.brassBright;
      ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
      ctx.fillText(`CANLI SAHNE${prestigeTag}`, W / 2, 54);

      ctx.fillStyle = PALETTE.cream;
      ctx.font = 'bold 64px system-ui, -apple-system, sans-serif';
      ctx.fillText(`DJ: ${djName}`, W / 2, 122);

      ctx.fillStyle = isPlaying ? PALETTE.pineBright : 'rgba(244,239,230,0.68)';
      ctx.font = '600 24px monospace';
      ctx.fillText(isPlaying ? `♫ ${modeLabel}` : `DURAKLATILDI • ${modeLabel}`, W / 2, 182);
    } else {
      ctx.fillStyle = PALETTE.brassBright;
      ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
      ctx.fillText('NİLFCON DJ SAHNESİ', W / 2, 56);

      ctx.fillStyle = PALETTE.cream;
      ctx.font = 'bold 58px system-ui, -apple-system, sans-serif';
      ctx.fillText('DJ KABİNİ BOŞ', W / 2, 122);

      ctx.fillStyle = 'rgba(244,239,230,0.72)';
      ctx.font = '600 24px system-ui, -apple-system, sans-serif';
      ctx.fillText('Tıkla ve kabini devral', W / 2, 180);
    }

    this.signTexture.needsUpdate = true;
  }

  private registerInteractive(obj: THREE.Object3D, meta: InteractiveMeta): void {
    this.interactiveMeshes.push(obj);
    this.interactiveMap.set(obj, meta);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }
}
