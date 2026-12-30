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
  | 'crossfader_track'
  | 'crossfader_knob'
  | 'tempo_knob'
  | 'fx_pad'
  | 'strobe_toggle'
  | 'fog_toggle'
  | 'youtube_screen'
  | 'volume_bar'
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

const PAD_SPECS: ReadonlyArray<{ label: string; color: string }> = [
  { label: 'KICK', color: PALETTE.brass },
  { label: 'CLAP', color: PALETTE.ember },
  { label: 'HAT', color: PALETTE.pineBright },
  { label: 'DUM', color: PALETTE.brassBright },
  { label: 'TEK', color: PALETTE.pine },
  { label: 'SUB', color: PALETTE.crimson },
  { label: 'HORN', color: PALETTE.ember },
  { label: 'RISE', color: PALETTE.cream },
];

const TEMPO_STEPS: ReadonlyArray<{ rate: number; bpm: number; label: string }> = [
  { rate: 0.8, bpm: 96, label: '0.8×' },
  { rate: 1.0, bpm: 120, label: '1.0×' },
  { rate: 1.25, bpm: 148, label: '1.25×' },
];

const DECK_DEFAULT_POS = new THREE.Vector3(0, 1.12, -68.6);
const CROSSFADER_SPAN = 0.48; // total usable slider travel (-0.24..+0.24)
const VOLUME_SEGMENTS = 12;

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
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

    // Concentric grooves
    for (let r = 82; r < 248; r += 4) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.strokeStyle = r % 12 === 0 ? 'rgba(244,239,230,0.08)' : 'rgba(255,255,255,0.03)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }

    // Subtle sheen wedge
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(-0.6);
    const sheen = ctx.createLinearGradient(-220, -40, 220, 40);
    sheen.addColorStop(0, 'rgba(244,239,230,0)');
    sheen.addColorStop(0.5, 'rgba(244,239,230,0.11)');
    sheen.addColorStop(1, 'rgba(244,239,230,0)');
    ctx.fillStyle = sheen;
    ctx.fillRect(-250, -32, 500, 64);
    ctx.restore();

    // Inner label
    ctx.beginPath();
    ctx.arc(cx, cy, 80, 0, Math.PI * 2);
    ctx.fillStyle = labelHex;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = PALETTE.brass;
    ctx.stroke();

    // Strobe marker bar so spinning motion reads instantly
    ctx.fillStyle = PALETTE.cream;
    ctx.fillRect(cx - 5, cy - 238, 10, 42);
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

    // Center spindle hole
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
  fg: string = PALETTE.cream
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.strokeStyle = 'rgba(212,162,89,0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(4, 4, c.width - 8, c.height - 8);

    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = sub ? 'bold 42px system-ui, -apple-system, sans-serif' : 'bold 48px system-ui, -apple-system, sans-serif';
    ctx.fillText(text, c.width / 2, sub ? 48 : 64);
    if (sub) {
      ctx.font = 'bold 24px monospace';
      ctx.fillStyle = PALETTE.brassBright;
      ctx.fillText(sub, c.width / 2, 92);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function truncateText(text: string, maxLen: number): string {
  const trimmed = text.trim();
  if (trimmed.length <= maxLen) return trimmed;
  return `${trimmed.slice(0, Math.max(1, maxLen - 1))}…`;
}

/**
 * Richly detailed, Raycaster-clickable 3D DJ Deck placed directly on the DJ stage ({x:0, y:1.12, z:-68.6}).
 * Features dual spinning turntables, glowing play/pause, draggable crossfader, tempo encoder,
 * 8 depressible FX sampler pads, strobe/fog buttons, 3D YouTube monitor, front volume bar,
 * and dynamic DJ (İSİM) stage sign.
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
  private readonly deckSurface = new THREE.Group();

  private readonly playCapMesh: THREE.Mesh;
  private readonly playCapMat: THREE.MeshStandardMaterial;
  private readonly strobeCapMesh: THREE.Mesh;
  private readonly strobeCapMat: THREE.MeshStandardMaterial;
  private readonly fogCapMesh: THREE.Mesh;
  private readonly fogCapMat: THREE.MeshStandardMaterial;

  private readonly crossfaderTrack: THREE.Mesh;
  private readonly crossfaderKnobGroup = new THREE.Group();
  private readonly tempoKnobGroup = new THREE.Group();
  private readonly padRigs: PadRig[] = [];

  private readonly volumeBarMesh: THREE.Mesh;
  private readonly volumeSegments: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; baseColor: THREE.Color }> = [];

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
  private playButtonPress = 0;
  private strobeButtonPress = 0;
  private fogButtonPress = 0;
  private tempoVisualAngle = 0;
  private tempoStepIndex = 1; // 1.0x default
  private crossfaderCurrent = 0;
  private crossfaderTarget = 0;
  private draggingCrossfader = false;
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

    // PBR Materials in Editorial Craft palette
    const darkMetalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.obsidian, roughness: 0.42, metalness: 0.65 })
    );
    const panelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.5, metalness: 0.45 })
    );
    const woodMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 1, 1, { roughness: 0.62, metalness: 0.08 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.28 })
    );

    // ── Stand & Cabinet Base (sits flush at y = 0 => world y = 1.12) ──
    const plinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.7, 0.08, 1.24)), darkMetalMat);
    plinth.position.set(0, 0.04, 0);
    plinth.castShadow = true;
    plinth.receiveShadow = true;
    this.group.add(plinth);

    const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.48, 0.88, 1.1)), panelMat);
    body.position.set(0, 0.52, 0);
    body.castShadow = true;
    body.receiveShadow = true;
    this.group.add(body);

    // Warm walnut side cheeks
    for (const sx of [-1, 1]) {
      const cheek = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.96, 1.18)), woodMat);
      cheek.position.set(sx * 1.81, 0.54, 0);
      cheek.castShadow = true;
      cheek.receiveShadow = true;
      this.group.add(cheek);

      const cheekTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.03, 0.96, 1.2)), brassMat);
      cheekTrim.position.set(sx * 1.74, 0.54, 0);
      this.group.add(cheekTrim);
    }

    // Top console tabletop surface
    this.deckSurface.position.set(0, 0.98, 0);
    this.group.add(this.deckSurface);

    const tabletop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.64, 0.06, 1.18)), darkMetalMat);
    tabletop.castShadow = true;
    tabletop.receiveShadow = true;
    this.deckSurface.add(tabletop);

    const topBrassRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.68, 0.035, 0.04)), brassMat);
    topBrassRim.position.set(0, 0.02, 0.59);
    this.deckSurface.add(topBrassRim);

    const rearBrassRim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.68, 0.035, 0.04)), brassMat);
    rearBrassRim.position.set(0, 0.02, -0.59);
    this.deckSurface.add(rearBrassRim);

    // ── Left & Right Spinning 3D Turntable Platters ──
    const platterBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.96, 0.04, 0.96));
    const platterMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#171B22', roughness: 0.36, metalness: 0.72 })
    );
    const rimGeo = this.trackGeo(new THREE.TorusGeometry(0.415, 0.018, 10, 40));
    const discGeo = this.trackGeo(new THREE.CylinderGeometry(0.4, 0.41, 0.04, 40));
    const spindleGeo = this.trackGeo(new THREE.CylinderGeometry(0.018, 0.018, 0.065, 16));

    const leftVinylTex = this.trackTex(makeVinylTexture(PALETTE.crimson, 'DECK A'));
    const rightVinylTex = this.trackTex(makeVinylTexture(PALETTE.pine, 'DECK B'));
    const leftDiscMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: leftVinylTex, roughness: 0.28, metalness: 0.32 })
    );
    const rightDiscMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: rightVinylTex, roughness: 0.28, metalness: 0.32 })
    );

    const buildTurntable = (
      platterGroup: THREE.Group,
      x: number,
      discMat: THREE.MeshStandardMaterial,
      kind: InteractiveKind
    ): void => {
      const base = new THREE.Mesh(platterBaseGeo, platterMat);
      base.position.set(x, 0.04, 0.04);
      base.receiveShadow = true;
      this.deckSurface.add(base);

      const rim = new THREE.Mesh(rimGeo, brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(x, 0.068, 0.04);
      this.deckSurface.add(rim);

      platterGroup.position.set(x, 0.082, 0.04);
      const disc = new THREE.Mesh(discGeo, discMat);
      disc.castShadow = true;
      platterGroup.add(disc);
      this.registerInteractive(disc, { kind });

      const spindle = new THREE.Mesh(spindleGeo, brassMat);
      spindle.position.y = 0.025;
      platterGroup.add(spindle);
      this.deckSurface.add(platterGroup);

      // Decorative brass tonearm
      const armBase = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.055, 0.065, 0.05, 16)),
        brassMat
      );
      armBase.position.set(x + 0.37, 0.08, -0.3);
      this.deckSurface.add(armBase);

      const armRod = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 8)),
        brassMat
      );
      armRod.rotation.z = Math.PI / 2;
      armRod.rotation.y = 0.48;
      armRod.position.set(x + 0.25, 0.115, -0.14);
      this.deckSurface.add(armRod);

      const headShell = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.036, 0.024, 0.068)),
        darkMetalMat
      );
      headShell.rotation.y = 0.48;
      headShell.position.set(x + 0.14, 0.11, -0.02);
      this.deckSurface.add(headShell);
    };

    buildTurntable(this.leftPlatterGroup, -1.16, leftDiscMat, 'platter_left');
    buildTurntable(this.rightPlatterGroup, 1.16, rightDiscMat, 'platter_right');

    // ── Center Mixer Plate ──
    const mixerPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.18, 0.036, 0.96)),
      panelMat
    );
    mixerPlate.position.set(0, 0.038, 0.04);
    mixerPlate.receiveShadow = true;
    this.deckSurface.add(mixerPlate);

    // ── 3D Glowing Play/Pause Button ──
    const playBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.24, 0.028, 0.18)),
      brassMat
    );
    playBezel.position.set(-0.36, 0.062, 0.34);
    this.deckSurface.add(playBezel);

    const playTex = this.trackTex(makeLabelTexture('PLAY', 'PAUSE', '#1B2B24', PALETTE.cream));
    this.playCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: playTex,
        color: PALETTE.crimson,
        emissive: new THREE.Color(PALETTE.crimson),
        emissiveIntensity: 0.95,
        roughness: 0.25,
        metalness: 0.2,
      })
    );
    this.playCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.2, 0.05, 0.14)),
      this.playCapMat
    );
    this.playCapMesh.position.set(-0.36, 0.088, 0.34);
    this.deckSurface.add(this.playCapMesh);
    this.registerInteractive(this.playCapMesh, { kind: 'play_toggle' });

    // ── 3D Strobe & Fog Toggle Buttons ──
    const strobeBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.19, 0.028, 0.15)),
      brassMat
    );
    strobeBezel.position.set(0.16, 0.062, 0.34);
    this.deckSurface.add(strobeBezel);

    const strobeTex = this.trackTex(makeLabelTexture('STROB', undefined, '#242931', PALETTE.brassBright));
    this.strobeCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: strobeTex,
        color: '#3A3E45',
        emissive: new THREE.Color(PALETTE.brassBright),
        emissiveIntensity: 0.12,
        roughness: 0.28,
        metalness: 0.25,
      })
    );
    this.strobeCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.155, 0.046, 0.115)),
      this.strobeCapMat
    );
    this.strobeCapMesh.position.set(0.16, 0.086, 0.34);
    this.deckSurface.add(this.strobeCapMesh);
    this.registerInteractive(this.strobeCapMesh, { kind: 'strobe_toggle' });

    const fogBezel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.19, 0.028, 0.15)),
      brassMat
    );
    fogBezel.position.set(0.4, 0.062, 0.34);
    this.deckSurface.add(fogBezel);

    const fogTex = this.trackTex(makeLabelTexture('SİS', undefined, '#1E2A27', PALETTE.cream));
    this.fogCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: fogTex,
        color: '#2A3532',
        emissive: new THREE.Color(PALETTE.pineBright),
        emissiveIntensity: 0.12,
        roughness: 0.28,
        metalness: 0.25,
      })
    );
    this.fogCapMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.155, 0.046, 0.115)),
      this.fogCapMat
    );
    this.fogCapMesh.position.set(0.4, 0.086, 0.34);
    this.deckSurface.add(this.fogCapMesh);
    this.registerInteractive(this.fogCapMesh, { kind: 'fog_toggle' });

    // ── 3D Crossfader Slider (Click left/center/right OR drag!) ──
    const faderPlateTex = this.trackTex(makeLabelTexture('A   |   B', 'CROSSFADER', PALETTE.obsidian, PALETTE.cream));
    const faderPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.66, 0.016, 0.14)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: faderPlateTex, roughness: 0.5, metalness: 0.3 }))
    );
    faderPlate.position.set(0, 0.06, 0.15);
    this.deckSurface.add(faderPlate);

    this.crossfaderTrack = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.56, 0.026, 0.085)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#0E1014', roughness: 0.7, metalness: 0.4 }))
    );
    this.crossfaderTrack.position.set(0, 0.064, 0.15);
    this.deckSurface.add(this.crossfaderTrack);
    this.registerInteractive(this.crossfaderTrack, { kind: 'crossfader_track' });

    // Physical sliding crossfader knob
    this.crossfaderKnobGroup.position.set(0, 0.095, 0.15);
    const knobBase = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.08, 0.056, 0.11)),
      darkMetalMat
    );
    const knobCap = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.084, 0.022, 0.114)),
      brassMat
    );
    knobCap.position.y = 0.028;
    const knobLine = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.014, 0.028, 0.116)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: 0.8,
        })
      )
    );
    knobLine.position.y = 0.032;
    this.crossfaderKnobGroup.add(knobBase, knobCap, knobLine);
    this.deckSurface.add(this.crossfaderKnobGroup);
    this.registerInteractive(knobBase, { kind: 'crossfader_knob' });
    this.registerInteractive(knobCap, { kind: 'crossfader_knob' });

    // ── 3D Tempo / Speed Knob (0.8× / 1.0× / 1.25×) ──
    const tempoDialTex = this.trackTex(makeLabelTexture('HIZ', '0.8 / 1 / 1.25', PALETTE.obsidian, PALETTE.brassBright));
    const tempoPlate = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.28, 0.014, 0.24)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: tempoDialTex, roughness: 0.55 }))
    );
    tempoPlate.position.set(-0.37, 0.058, -0.14);
    this.deckSurface.add(tempoPlate);

    this.tempoKnobGroup.position.set(-0.37, 0.098, -0.14);
    const tempoCylinder = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.072, 0.082, 0.072, 24)),
      brassMat
    );
    tempoCylinder.castShadow = true;
    const tempoTop = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 0.016, 20)),
      darkMetalMat
    );
    tempoTop.position.y = 0.04;
    const tempoNotch = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.016, 0.022, 0.044)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: 1.1,
        })
      )
    );
    tempoNotch.position.set(0, 0.044, -0.028);
    this.tempoKnobGroup.add(tempoCylinder, tempoTop, tempoNotch);
    this.deckSurface.add(this.tempoKnobGroup);
    this.registerInteractive(tempoCylinder, { kind: 'tempo_knob' });
    this.registerInteractive(tempoTop, { kind: 'tempo_knob' });

    // ── 8 Physical 3D FX Sampler Pads (4×2) ──
    const padGeo = this.trackGeo(new THREE.BoxGeometry(0.145, 0.048, 0.125));
    const padBed = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.72, 0.022, 0.34)),
      darkMetalMat
    );
    padBed.position.set(0.18, 0.058, -0.14);
    this.deckSurface.add(padBed);

    for (let i = 0; i < PAD_SPECS.length; i++) {
      const spec = PAD_SPECS[i];
      const col = i % 4;
      const row = Math.floor(i / 4);
      const px = -0.075 + col * 0.17;
      const pz = -0.22 + row * 0.16;
      const baseColor = new THREE.Color(spec.color);
      const padTex = this.trackTex(makeLabelTexture(spec.label, undefined, spec.color, PALETTE.obsidian));
      const padMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          map: padTex,
          color: baseColor.clone(),
          emissive: baseColor.clone(),
          emissiveIntensity: 0.22,
          roughness: 0.32,
          metalness: 0.18,
        })
      );
      const padMesh = new THREE.Mesh(padGeo, padMat);
      const baseY = 0.088;
      padMesh.position.set(px, baseY, pz);
      padMesh.castShadow = true;
      this.deckSurface.add(padMesh);
      this.registerInteractive(padMesh, { kind: 'fx_pad', padIndex: i });
      this.padRigs.push({ mesh: padMesh, mat: padMat, baseY, baseColor, pressEnergy: 0 });
    }

    // ── 3D YouTube Monitor Screen on Sturdy Riser ──
    const riserStand = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.16, 0.3, 0.08)),
      brassMat
    );
    riserStand.position.set(0, 0.16, -0.49);
    this.deckSurface.add(riserStand);

    const monitorGroup = new THREE.Group();
    monitorGroup.position.set(0, 0.42, -0.47);
    monitorGroup.rotation.x = -0.18;

    const monitorFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.42, 0.66, 0.075)),
      darkMetalMat
    );
    monitorFrame.castShadow = true;
    monitorGroup.add(monitorFrame);

    const monitorTrim = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.47, 0.71, 0.055)),
      brassMat
    );
    monitorTrim.position.z = -0.008;
    monitorGroup.add(monitorTrim);

    this.ytCanvas = document.createElement('canvas');
    this.ytCanvas.width = 640;
    this.ytCanvas.height = 280;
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
    // Front (+Z toward crowd) & Back (-Z toward DJ) screens so it's readable from both sides!
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(1.3, 0.56));
    const screenFront = new THREE.Mesh(screenGeo, screenMat);
    screenFront.position.z = 0.04;
    monitorGroup.add(screenFront);
    this.registerInteractive(screenFront, { kind: 'youtube_screen' });

    const screenBack = new THREE.Mesh(screenGeo, screenMat);
    screenBack.rotation.y = Math.PI;
    screenBack.position.z = -0.04;
    monitorGroup.add(screenBack);
    this.registerInteractive(screenBack, { kind: 'youtube_screen' });

    this.deckSurface.add(monitorGroup);

    // ── 3D Volume Bar on Front Edge ──
    const volHousing = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(1.86, 0.11, 0.07)),
      darkMetalMat
    );
    volHousing.position.set(0, 0.87, 0.57);
    this.group.add(volHousing);
    this.volumeBarMesh = volHousing;
    this.registerInteractive(volHousing, { kind: 'volume_bar' });

    const segGeo = this.trackGeo(new THREE.BoxGeometry(0.115, 0.068, 0.04));
    for (let i = 0; i < VOLUME_SEGMENTS; i++) {
      const frac = i / (VOLUME_SEGMENTS - 1);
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
      mesh.position.set(-0.77 + i * 0.14, 0.87, 0.6);
      this.group.add(mesh);
      this.registerInteractive(mesh, { kind: 'volume_bar' });
      this.volumeSegments.push({ mesh, mat, baseColor });
    }

    // ── Dynamic DJ (İSİM) Stage Sign on Front Fascia ──
    const signFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.86, 0.66, 0.08)),
      brassMat
    );
    signFrame.position.set(0, 0.44, 0.56);
    this.group.add(signFrame);

    this.signCanvas = document.createElement('canvas');
    this.signCanvas.width = 1024;
    this.signCanvas.height = 224;
    this.signCtx = this.signCanvas.getContext('2d');
    this.signTexture = this.trackTex(new THREE.CanvasTexture(this.signCanvas));
    this.signTexture.colorSpace = THREE.SRGBColorSpace;
    this.signTexture.anisotropy = 8;

    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.signTexture,
        emissiveMap: this.signTexture,
        emissive: new THREE.Color('#F4EFE6'),
        emissiveIntensity: 0.48,
        roughness: 0.3,
        metalness: 0.08,
      })
    );
    const signPlane = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(2.72, 0.56)),
      signMat
    );
    signPlane.position.set(0, 0.44, 0.605);
    this.group.add(signPlane);
    this.registerInteractive(signPlane, { kind: 'dj_sign' });

    // Subtle brass gooseneck task lamp on right rear edge
    const lampStem = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.012, 0.014, 0.34, 8)),
      brassMat
    );
    lampStem.position.set(1.52, 0.19, -0.44);
    lampStem.rotation.x = 0.25;
    this.deckSurface.add(lampStem);

    const lampShade = new THREE.Mesh(
      this.trackGeo(new THREE.ConeGeometry(0.06, 0.08, 12)),
      darkMetalMat
    );
    lampShade.position.set(1.52, 0.34, -0.37);
    lampShade.rotation.x = 0.6;
    this.deckSurface.add(lampShade);

    const lampBulb = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.028, 10, 10)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.cream,
          emissive: new THREE.Color(PALETTE.brassBright),
          emissiveIntensity: 1.5,
        })
      )
    );
    lampBulb.position.set(1.52, 0.31, -0.36);
    this.deckSurface.add(lampBulb);

    // Initial canvas paint
    this.renderYouTubeScreen(null);
    this.renderDjSign(null);
  }

  /**
   * Returns world-space anchor above the deck for floating "DJ Masası" label.
   */
  public getDeckAnchor(): THREE.Vector3 {
    this.group.updateMatrixWorld(true);
    return new THREE.Vector3(0, 2.08, 0).applyMatrix4(this.group.matrixWorld);
  }

  /**
   * Raycasts pointer click in NDC (-1..1) against all interactive 3D DJ Deck controls.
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

    // Allow clicking DJ sign to request takeover even if not currently controlling
    if (meta.kind === 'dj_sign') {
      this.callbacks.onTakeoverRequest?.();
      return true;
    }

    // Allow clicking YouTube screen to open URL bar if allowed
    if (!this.canControl()) {
      this.onUnauthorizedClick?.();
      return true;
    }

    switch (meta.kind) {
      case 'platter_left': {
        if (this.lastDjState && !this.lastDjState.isPlaying) {
          this.callbacks.onTogglePlay?.();
        } else {
          this.leftScratchSpin = 14.0;
          this.callbacks.onScratch?.('left');
          this.soundEngine?.triggerDjPad(2);
        }
        return true;
      }
      case 'platter_right': {
        if (this.lastDjState && !this.lastDjState.isPlaying) {
          this.callbacks.onTogglePlay?.();
        } else {
          this.rightScratchSpin = -16.0;
          this.callbacks.onScratch?.('right');
          this.soundEngine?.triggerDjPad(3);
        }
        return true;
      }
      case 'play_toggle': {
        this.playButtonPress = 1;
        this.callbacks.onTogglePlay?.();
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
      case 'crossfader_knob': {
        this.draggingCrossfader = true;
        return true;
      }
      case 'crossfader_track': {
        this.draggingCrossfader = true;
        const val = this.computeCrossfaderFromWorldPoint(hit.point);
        this.crossfaderTarget = val;
        this.callbacks.onCrossfaderChange?.(val);
        return true;
      }
      case 'fx_pad': {
        const idx = meta.padIndex ?? 0;
        this.triggerPadVisual(idx);
        this.soundEngine?.triggerDjPad(idx);
        this.callbacks.onPadPress?.(idx);
        return true;
      }
      case 'youtube_screen': {
        this.callbacks.onOpenYouTubeInput?.();
        return true;
      }
      case 'volume_bar': {
        const local = this.volumeBarMesh.worldToLocal(this.tempVec.copy(hit.point));
        const vol = clamp((local.x + 0.85) / 1.7, 0, 1);
        this.callbacks.onVolumeChange?.(Math.round(vol * 100) / 100);
        return true;
      }
    }
  }

  /**
   * Optional drag handler for smoothly sliding the 3D crossfader knob.
   */
  public handlePointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (this.disposed || !this.draggingCrossfader) return false;
    this.ndcVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.ndcVec, camera);

    const hits = this.raycaster.intersectObject(this.crossfaderTrack, false);
    if (hits.length > 0) {
      const val = this.computeCrossfaderFromWorldPoint(hits[0].point);
      this.crossfaderTarget = val;
      this.callbacks.onCrossfaderChange?.(val);
    }
    return true;
  }

  /**
   * Ends an active 3D crossfader drag gesture.
   */
  public handlePointerUp(): void {
    this.draggingCrossfader = false;
  }

  /**
   * Triggers physical downward depression & warm flash glow on an FX sampler pad (0..7).
   */
  public triggerPadVisual(padIndex: number): void {
    const idx = ((Math.floor(padIndex) % this.padRigs.length) + this.padRigs.length) % this.padRigs.length;
    const rig = this.padRigs[idx];
    if (rig) {
      rig.pressEnergy = 1.0;
    }
  }

  /**
   * Animates platters, buttons, crossfader, tempo encoder, FX pads, volume LEDs,
   * YouTube monitor, and dynamic DJ (İSİM) stage sign.
   */
  public update(dt: number, time: number, dj: DJState): void {
    if (this.disposed) return;

    this.lastDjState = dj;
    const stepDt = clamp(dt, 0.001, 0.1);
    const rate = clamp(Number.isFinite(dj.playbackRate) ? dj.playbackRate : 1, 0.75, 1.5);
    const bpm = clamp(Number.isFinite(dj.bpm) ? dj.bpm : 118, 60, 180);

    // 1. Turntable spinning platters
    const baseSpin = dj.isPlaying ? (bpm / 118) * rate * 2.15 : 0;
    this.leftScratchSpin *= Math.max(0, 1 - stepDt * 7.5);
    this.rightScratchSpin *= Math.max(0, 1 - stepDt * 7.5);

    this.leftAngle = (this.leftAngle + (baseSpin + this.leftScratchSpin) * stepDt) % (Math.PI * 2);
    this.rightAngle = (this.rightAngle + (baseSpin + this.rightScratchSpin) * stepDt) % (Math.PI * 2);
    this.leftPlatterGroup.rotation.y = this.leftAngle;
    this.rightPlatterGroup.rotation.y = this.rightAngle;

    // 2. Beat pulse
    if (dj.isPlaying) {
      this.beatClock = (this.beatClock + stepDt * (bpm / 60) * rate) % 1024;
    }
    const beatPulse = dj.isPlaying ? Math.pow(Math.max(0, 1 - (this.beatClock % 1) * 2.4), 2) : 0;

    // 3. Play/Pause LED button (green playing / crimson paused)
    this.playButtonPress = Math.max(0, this.playButtonPress - stepDt * 6.5);
    this.playCapMesh.position.y = 0.088 - this.playButtonPress * 0.022;
    if (dj.isPlaying) {
      this.playCapMat.color.set(PALETTE.pineBright);
      this.playCapMat.emissive.set(PALETTE.pineBright);
      this.playCapMat.emissiveIntensity = 0.9 + beatPulse * 0.65;
    } else {
      this.playCapMat.color.set(PALETTE.crimson);
      this.playCapMat.emissive.set(PALETTE.crimson);
      this.playCapMat.emissiveIntensity = 0.65 + Math.sin(time * 3.2) * 0.15;
    }

    // 4. Strobe & Fog toggle buttons
    this.strobeButtonPress = Math.max(0, this.strobeButtonPress - stepDt * 6.5);
    this.strobeCapMesh.position.y = 0.086 - this.strobeButtonPress * 0.02;
    const strobeBlink = dj.strobeActive && Math.sin(time * 18) > 0;
    this.strobeCapMat.color.set(dj.strobeActive ? PALETTE.cream : '#3A3E45');
    this.strobeCapMat.emissive.set(strobeBlink ? PALETTE.cream : PALETTE.brassBright);
    this.strobeCapMat.emissiveIntensity = dj.strobeActive ? (strobeBlink ? 1.85 : 0.65) : 0.1;

    this.fogButtonPress = Math.max(0, this.fogButtonPress - stepDt * 6.5);
    this.fogCapMesh.position.y = 0.086 - this.fogButtonPress * 0.02;
    this.fogCapMat.color.set(dj.fogActive ? PALETTE.pineBright : '#2A3532');
    this.fogCapMat.emissive.set(PALETTE.pineBright);
    this.fogCapMat.emissiveIntensity = dj.fogActive ? 0.95 + Math.sin(time * 2.5) * 0.2 : 0.1;

    // 5. Crossfader slider position
    if (!this.draggingCrossfader) {
      this.crossfaderTarget = clamp(dj.crossfader, -1, 1);
    }
    this.crossfaderCurrent += (this.crossfaderTarget - this.crossfaderCurrent) * Math.min(1, stepDt * 14);
    this.crossfaderKnobGroup.position.x = this.crossfaderCurrent * (CROSSFADER_SPAN / 2);

    // 6. Tempo / Speed rotary knob angle
    const targetStepAngle = this.rateToKnobAngle(rate);
    this.tempoVisualAngle += (targetStepAngle - this.tempoVisualAngle) * Math.min(1, stepDt * 10);
    this.tempoKnobGroup.rotation.y = this.tempoVisualAngle;

    // 7. 8 Physical FX Pads
    for (let i = 0; i < this.padRigs.length; i++) {
      const rig = this.padRigs[i];
      if (rig.pressEnergy > 0) {
        rig.pressEnergy = Math.max(0, rig.pressEnergy - stepDt * 5.2);
      }
      rig.mesh.position.y = rig.baseY - rig.pressEnergy * 0.024;
      rig.mat.emissive.copy(rig.baseColor);
      rig.mat.emissiveIntensity = 0.18 + rig.pressEnergy * 1.45 + beatPulse * 0.08;
    }

    // 8. Front 3D Volume Bar LEDs
    const vol = clamp(dj.volume, 0, 1);
    const activeCount = Math.round(vol * VOLUME_SEGMENTS);
    for (let i = 0; i < this.volumeSegments.length; i++) {
      const seg = this.volumeSegments[i];
      const lit = i < activeCount;
      const bounce = lit && dj.isPlaying ? beatPulse * (0.35 + (i / VOLUME_SEGMENTS) * 0.45) : 0;
      seg.mat.emissive.copy(seg.baseColor);
      seg.mat.emissiveIntensity = lit ? 0.85 + bounce : 0.06;
      seg.mesh.scale.y = lit ? 1 + bounce * 0.25 : 0.72;
    }

    // 9. Update dynamic CanvasTextures only when content changes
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
    this.volumeSegments.length = 0;
  }

  private rateToKnobAngle(rate: number): number {
    if (rate < 0.9) return 0.95; // slow (left)
    if (rate > 1.12) return -0.95; // fast (right)
    return 0; // normal (center)
  }

  private computeCrossfaderFromWorldPoint(worldPoint: THREE.Vector3): number {
    const local = this.crossfaderTrack.worldToLocal(this.tempVec.copy(worldPoint));
    return clamp(local.x / (CROSSFADER_SPAN / 2), -1, 1);
  }

  private renderYouTubeScreen(dj: DJState | null): void {
    const isYt = Boolean(dj && dj.mode === 'youtube' && dj.youtubeVideoId);
    const title = isYt
      ? truncateText(dj?.youtubeTitle || 'YouTube Şarkısı', 30)
      : 'YouTube Linki Ekle';
    const sub = isYt
      ? dj?.isPlaying
        ? `ÇALIYOR • ${clamp(dj.playbackRate, 0.75, 1.5).toFixed(2).replace(/\.00$/, '')}× HIZ`
        : 'DURAKLATILDI • DEĞİŞTİRMEK İÇİN TIKLA'
      : 'Tıkla ve tek satır URL yapıştır';
    const statusKey = `${isYt}|${title}|${sub}|${dj?.isPlaying ?? false}`;
    if (statusKey === this.lastYtSignature || !this.ytCtx) return;
    this.lastYtSignature = statusKey;

    const ctx = this.ytCtx;
    const W = this.ytCanvas.width;
    const H = this.ytCanvas.height;

    // Warm editorial dark backdrop
    const grad = ctx.createLinearGradient(0, 0, W, H);
    grad.addColorStop(0, PALETTE.obsidian);
    grad.addColorStop(1, PALETTE.charcoal);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = isYt ? PALETTE.brass : 'rgba(212,162,89,0.55)';
    ctx.lineWidth = 6;
    ctx.strokeRect(10, 10, W - 20, H - 20);

    // Top tiny header strip
    ctx.fillStyle = isYt ? PALETTE.crimson : PALETTE.pine;
    ctx.fillRect(28, 28, 138, 36);
    ctx.fillStyle = PALETTE.cream;
    ctx.font = 'bold 20px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(isYt ? 'YOUTUBE' : 'MEDYA', 97, 46);

    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.brassBright;
    ctx.font = '600 20px monospace';
    ctx.fillText(isYt ? 'SENKRON YAYIN' : 'SESSİZ MOD', 186, 46);

    // Center title
    ctx.fillStyle = PALETTE.cream;
    ctx.font = 'bold 38px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(title, W / 2, 138);

    // Subtitle
    ctx.fillStyle = isYt && dj?.isPlaying ? PALETTE.pineBright : PALETTE.brassBright;
    ctx.font = '600 23px system-ui, -apple-system, sans-serif';
    ctx.fillText(sub, W / 2, 198);

    // Subtle footer rule
    ctx.fillStyle = 'rgba(244,239,230,0.22)';
    ctx.fillRect(64, 232, W - 128, 4);
    if (isYt) {
      ctx.fillStyle = dj?.isPlaying ? PALETTE.pineBright : PALETTE.brass;
      ctx.fillRect(64, 232, (W - 128) * 0.62, 4);
    }

    this.ytTexture.needsUpdate = true;
  }

  private renderDjSign(dj: DJState | null): void {
    const hasDj = Boolean(dj && dj.activeDjName);
    const djName = hasDj ? truncateText(dj?.activeDjName ?? '', 22).toLocaleUpperCase('tr-TR') : '';
    const prestige = dj?.activeDjPrestige ?? 0;
    const isPlaying = Boolean(dj?.isPlaying);
    const modeLabel =
      dj?.mode === 'youtube' && dj.youtubeVideoId
        ? truncateText(dj.youtubeTitle || 'YouTube Parçası', 28)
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

    // Status LED dot
    ctx.beginPath();
    ctx.arc(62, H / 2, 16, 0, Math.PI * 2);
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
