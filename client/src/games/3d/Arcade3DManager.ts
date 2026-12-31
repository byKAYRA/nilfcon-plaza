import * as THREE from 'three';
import { VENUES } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export type ArcadeGameType = 'airhockey' | 'foosball';
export type ArcadePlayMode = 'pvp' | 'solo_practice';

export interface ArcadeTableAnchor {
  id: string;
  gameType: ArcadeGameType;
  tableId: string;
  label: string;
  subtitle: string;
  position: THREE.Vector3;
  seatPosition: THREE.Vector3;
  rotationY: number;
  radius: number;
}

export interface Arcade3DCallbacks {
  onGameAction?: (
    gameType: ArcadeGameType,
    tableId: string,
    payload: Record<string, unknown>
  ) => void;
  onStatusChange?: (status: string) => void;
}

interface AirHockeyServerState {
  status?: 'waiting' | 'playing' | 'finished';
  mode?: ArcadePlayMode;
  width?: number;
  height?: number;
  puck?: { x: number; y: number; vx: number; vy: number };
  paddles?: Array<{ x: number; y: number }>;
  scores?: [number, number];
  winnerSeat?: number | null;
  mySeat?: number | null;
  practiceHits?: number;
  practiceStreak?: number;
  lastEvent?: { kind?: string };
  eventSeq?: number;
}

interface FoosballRodServerState {
  rodIndex: number;
  team: 0 | 1;
  role: 'gk' | 'def' | 'mid' | 'fwd';
  x: number;
  playerCount: number;
  spacing: number;
  maxOffset: number;
  active: boolean;
  offsetY: number;
  spinAngle: number;
}

interface FoosballServerState {
  status?: 'waiting' | 'playing' | 'finished';
  mode?: ArcadePlayMode;
  width?: number;
  height?: number;
  ball?: { x: number; y: number; vx: number; vy: number };
  rods?: FoosballRodServerState[];
  scores?: [number, number];
  winnerSeat?: number | null;
  mySeat?: number | null;
  myTeam?: 0 | 1 | null;
  practiceHits?: number;
  practiceStreak?: number;
  lastEvent?: { kind?: string; team?: number };
  eventSeq?: number;
}

// Server coordinate dimensions (matching ArcadeServer.ts)
const AH_W = 600;
const AH_H = 960;
const AH_TABLE_W = 1.24; // X meters
const AH_TABLE_L = 1.98; // Z meters
const AH_SURFACE_Y = 0.86;

const FB_W = 920;
const FB_H = 560;
const FB_GOAL_H_SERVER = 236; // matches ArcadeServer.ts FB_GOAL_HEIGHT
const FB_TABLE_L = 1.92; // X meters (team 0 left -> team 1 right)
const FB_TABLE_W = 1.18; // Z meters
const FB_GOAL_W_3D = (FB_GOAL_H_SERVER / FB_H) * FB_TABLE_W; // ~0.497m
const FB_SURFACE_Y = 0.85;

// Editorial Craft Palette
const PALETTE = {
  charcoal: '#14171C',
  slate: '#1C2128',
  ivory: '#F4EFE6',
  brass: '#D4A259',
  pine: '#2D5447',
  crimson: '#C24136',
} as const;

function makeAirHockeySurfaceTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 820;
  const ctx = c.getContext('2d')!;

  // Clean ice-white surface with subtle radial sheen
  const grad = ctx.createRadialGradient(256, 410, 40, 256, 410, 500);
  grad.addColorStop(0, '#F8F5EE');
  grad.addColorStop(1, '#DEE3E6');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 820);

  // Subtle air-hole micro grid
  ctx.fillStyle = 'rgba(20, 23, 28, 0.08)';
  for (let y = 24; y < 800; y += 22) {
    for (let x = 24; x < 492; x += 22) {
      ctx.beginPath();
      ctx.arc(x, y, 1.3, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Classic red/brass center markings
  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 8;
  ctx.beginPath();
  ctx.moveTo(0, 410);
  ctx.lineTo(512, 410);
  ctx.stroke();

  ctx.strokeStyle = PALETTE.pine;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.arc(256, 410, 74, 0, Math.PI * 2);
  ctx.stroke();

  // Goal crease arcs
  ctx.strokeStyle = PALETTE.crimson;
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(256, 0, 112, 0, Math.PI);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(256, 820, 112, Math.PI, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeFoosballPitchTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 768;
  c.height = 468;
  const ctx = c.getContext('2d')!;

  // Crisp mowed pine turf stripes
  const stripes = 12;
  const sw = 768 / stripes;
  for (let i = 0; i < stripes; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#2D5A4B' : '#254C3F';
    ctx.fillRect(i * sw, 0, sw + 1, 468);
  }

  ctx.strokeStyle = PALETTE.ivory;
  ctx.lineWidth = 6;
  ctx.strokeRect(18, 18, 732, 432);

  // Center line & circle
  ctx.beginPath();
  ctx.moveTo(384, 18);
  ctx.lineTo(384, 450);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(384, 234, 64, 0, Math.PI * 2);
  ctx.stroke();

  // Penalty boxes
  ctx.strokeRect(18, 124, 96, 220);
  ctx.strokeRect(654, 124, 96, 220);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeScoreTexture(title: string, leftScore: number, rightScore: number, subtitle = ''): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 384;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = PALETTE.charcoal;
  ctx.fillRect(0, 0, 384, 128);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 376, 120);

  ctx.fillStyle = PALETTE.brass;
  ctx.font = 'bold 20px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, 192, 26);

  ctx.font = 'bold 54px "Georgia", serif';
  ctx.fillStyle = '#52A889';
  ctx.fillText(String(leftScore), 108, 74);
  ctx.fillStyle = PALETTE.ivory;
  ctx.fillText('—', 192, 72);
  ctx.fillStyle = '#E06055';
  ctx.fillText(String(rightScore), 276, 74);

  if (subtitle) {
    ctx.fillStyle = PALETTE.ivory;
    ctx.font = '600 15px "Segoe UI", sans-serif';
    ctx.fillText(subtitle, 192, 108);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

interface GoalSpark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  active: boolean;
}

interface RodVisual {
  rodIndex: number;
  team: 0 | 1;
  xServer: number;
  maxOffsetServer: number;
  group: THREE.Group;
  targetZ: number;
  currentZ: number;
  spinAngle: number;
  kickTimer: number;
}

const DEFAULT_ROD_DEFS: Array<{
  rodIndex: number;
  team: 0 | 1;
  x: number;
  playerCount: number;
  spacing: number;
  maxOffset: number;
}> = [
  { rodIndex: 0, team: 0, x: 70, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 1, team: 0, x: 185, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 2, team: 0, x: 415, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 3, team: 0, x: 620, playerCount: 3, spacing: 142, maxOffset: 96 },
  { rodIndex: 4, team: 1, x: FB_W - 70, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 5, team: 1, x: FB_W - 185, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 6, team: 1, x: FB_W - 415, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 7, team: 1, x: FB_W - 620, playerCount: 3, spacing: 142, maxOffset: 96 },
];

export class Arcade3DManager {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly callbacks: Arcade3DCallbacks;
  private readonly anchors: ArcadeTableAnchor[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();
  private readonly hitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -AH_SURFACE_Y);
  private readonly hitPoint = new THREE.Vector3();

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];
  private readonly texs: THREE.Texture[] = [];

  // Groups
  private readonly ahGroup = new THREE.Group();
  private readonly fbGroup = new THREE.Group();

  // Air Hockey animated parts
  private ahPuckMesh!: THREE.Mesh;
  private ahMallet0!: THREE.Group;
  private ahMallet1!: THREE.Group;
  private ahGoalGlow0!: THREE.MeshStandardMaterial;
  private ahGoalGlow1!: THREE.MeshStandardMaterial;
  private ahScoreBox!: THREE.Mesh;
  private ahScoreMat!: THREE.MeshStandardMaterial;
  private ahScoreTex: THREE.CanvasTexture | null = null;
  private ahScoreKey = '';
  private ahPuckTarget = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, 0);
  private ahPuckVel = new THREE.Vector3();
  private ahMallet0Target = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, 0.7);
  private ahMallet1Target = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, -0.7);
  private ahGoalFlash = 0;
  private ahGoalFlashSide: 0 | 1 = 1;
  private ahScorePop = 0;
  private prevAhScores: [number, number] = [0, 0];

  // Foosball animated parts
  private fbBallMesh!: THREE.Mesh;
  private fbRods: RodVisual[] = [];
  private fbGoalGlow0!: THREE.MeshStandardMaterial;
  private fbGoalGlow1!: THREE.MeshStandardMaterial;
  private fbScoreBox!: THREE.Mesh;
  private fbScoreMat!: THREE.MeshStandardMaterial;
  private fbScoreTex: THREE.CanvasTexture | null = null;
  private fbScoreKey = '';
  private fbBallTarget = new THREE.Vector3(0, FB_SURFACE_Y + 0.03, 0);
  private fbBallVel = new THREE.Vector3();
  private fbGoalFlash = 0;
  private fbGoalFlashTeam: 0 | 1 = 1;
  private fbScorePop = 0;
  private prevFbScores: [number, number] = [0, 0];

  // Shared 3D golden goal celebration spark pool
  private readonly goalSparks: GoalSpark[] = [];
  private goalSparkGeo!: THREE.BufferGeometry;
  private clockSec = 0;

  // Session state
  private activeGame: ArcadeGameType | null = null;
  private activeTableId: string | null = null;
  private statusText = '';
  private ahState: AirHockeyServerState | null = null;
  private fbState: FoosballServerState | null = null;
  private lastAhSeq = -1;
  private lastFbSeq = -1;
  private lastMoveSendMs = 0;
  private lastLocalAhInputMs = 0;
  private lastLocalFbInputMs = 0;
  private localAhTargetX = AH_W / 2;
  private localAhTargetY = AH_H - 120;
  private localFbNormOffset = 0;

  // Camera smoothing
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;

  constructor(scene: THREE.Scene, callbacks: Arcade3DCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
    this.group.name = 'Arcade3DManager';

    const ac = VENUES.arcade.center; // {0, 0, 68}
    const ahPos = new THREE.Vector3(ac.x - 4.2, ac.y, ac.z); // {-4.2, 0, 68}
    const fbPos = new THREE.Vector3(ac.x + 4.2, ac.y, ac.z); // {4.2, 0, 68}

    this.anchors.push(
      {
        id: 'arcade_airhockey',
        gameType: 'airhockey',
        tableId: 'airhockey-1',
        label: '3D Hava Hokeyi',
        subtitle: '60Hz Buz Yüzeyi · 1v1 / Pratik',
        position: ahPos.clone(),
        seatPosition: new THREE.Vector3(ahPos.x, 0, ahPos.z + 1.42),
        rotationY: Math.PI,
        radius: 2.3,
      },
      {
        id: 'arcade_foosball',
        gameType: 'foosball',
        tableId: 'foosball-1',
        label: '3D Langırt Masası',
        subtitle: '8 Çelik Çubuk · Hızlı Şut',
        position: fbPos.clone(),
        seatPosition: new THREE.Vector3(fbPos.x, 0, fbPos.z + 1.18),
        rotationY: Math.PI,
        radius: 2.3,
      }
    );

    // Build reusable small golden 3D spark particle pool (never white balls falling onto the floor!)
    this.goalSparkGeo = this.trackGeo(new THREE.OctahedronGeometry(0.018, 0));
    for (let i = 0; i < 64; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: i % 2 === 0 ? '#FFD27A' : '#D4A259',
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const mesh = new THREE.Mesh(this.goalSparkGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.goalSparks.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, life: 1.0, active: false });
    }

    this.buildAirHockeyTable(ahPos);
    this.buildFoosballTable(fbPos);

    this.scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geos.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.mats.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.texs.push(t);
    return t;
  }

  // ─── 1. 3D HAVA HOKEYİ (-4.2, 0, 68) ─────────────────────────────────────
  private buildAirHockeyTable(pos: THREE.Vector3): void {
    this.ahGroup.name = 'Table3D_AirHockey';
    this.ahGroup.position.copy(pos);

    const charcoalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.45, metalness: 0.35 })
    );
    const slateMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.slate, roughness: 0.52, metalness: 0.25 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.26 })
    );
    const iceTex = this.trackTex(makeAirHockeySurfaceTexture());
    const surfaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: iceTex,
        emissiveMap: iceTex,
        emissive: new THREE.Color('#E8E4DA'),
        emissiveIntensity: 0.16,
        roughness: 0.18,
        metalness: 0.06,
      })
    );

    // Cabinet body & sturdy angled legs
    const cabinet = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(AH_TABLE_W + 0.16, 0.24, AH_TABLE_L + 0.16)),
      slateMat
    );
    cabinet.position.y = 0.72;
    cabinet.castShadow = true;
    cabinet.receiveShadow = true;
    this.ahGroup.add(cabinet);

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.64, 0.14));
    for (const lx of [-0.52, 0.52]) {
      for (const lz of [-0.82, 0.82]) {
        const leg = new THREE.Mesh(legGeo, charcoalMat);
        leg.position.set(lx, 0.32, lz);
        leg.castShadow = true;
        this.ahGroup.add(leg);
      }
    }

    // Lit ice-white playing surface
    const surface = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(AH_TABLE_W, AH_TABLE_L)),
      surfaceMat
    );
    surface.rotation.x = -Math.PI / 2;
    surface.position.y = AH_SURFACE_Y;
    surface.receiveShadow = true;
    this.ahGroup.add(surface);

    // Brass/charcoal perimeter rails
    const sideRailGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.09, AH_TABLE_L + 0.16));
    for (const sx of [-(AH_TABLE_W / 2 + 0.04), AH_TABLE_W / 2 + 0.04]) {
      const rail = new THREE.Mesh(sideRailGeo, brassMat);
      rail.position.set(sx, AH_SURFACE_Y + 0.04, 0);
      rail.castShadow = true;
      this.ahGroup.add(rail);
    }

    // Split end rails leaving goal slot opening
    const endSegW = (AH_TABLE_W - 0.44) / 2;
    const endRailGeo = this.trackGeo(new THREE.BoxGeometry(endSegW, 0.09, 0.08));
    for (const sz of [-(AH_TABLE_L / 2 + 0.04), AH_TABLE_L / 2 + 0.04]) {
      for (const side of [-1, 1]) {
        const er = new THREE.Mesh(endRailGeo, brassMat);
        er.position.set(side * (0.22 + endSegW / 2), AH_SURFACE_Y + 0.04, sz);
        this.ahGroup.add(er);
      }
    }

    // Glowing pine (seat 0 bottom +Z) and crimson (seat 1 top -Z) goal slots
    this.ahGoalGlow0 = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.pine,
        emissive: new THREE.Color('#3F8C71'),
        emissiveIntensity: 0.9,
        roughness: 0.25,
      })
    );
    this.ahGoalGlow1 = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.crimson,
        emissive: new THREE.Color('#D95348'),
        emissiveIntensity: 0.9,
        roughness: 0.25,
      })
    );
    const goalSlotGeo = this.trackGeo(new THREE.BoxGeometry(0.44, 0.045, 0.07));
    const g0 = new THREE.Mesh(goalSlotGeo, this.ahGoalGlow0);
    g0.position.set(0, AH_SURFACE_Y + 0.02, AH_TABLE_L / 2 + 0.02);
    const g1 = new THREE.Mesh(goalSlotGeo, this.ahGoalGlow1);
    g1.position.set(0, AH_SURFACE_Y + 0.02, -(AH_TABLE_L / 2 + 0.02));
    this.ahGroup.add(g0, g1);

    // Floating 3D LED Scoreboard Arch above center table (compact height so it frames cleanly below top HUD)
    const archLegGeo = this.trackGeo(new THREE.CylinderGeometry(0.026, 0.028, 0.72, 8));
    for (const ax of [-(AH_TABLE_W / 2 + 0.06), AH_TABLE_W / 2 + 0.06]) {
      const post = new THREE.Mesh(archLegGeo, charcoalMat);
      post.position.set(ax, AH_SURFACE_Y + 0.35, -0.35);
      this.ahGroup.add(post);
    }
    this.ahScoreTex = makeScoreTexture('HAVA HOKEYİ', 0, 0, 'BEKLENİYOR');
    this.ahScoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.ahScoreTex,
        emissiveMap: this.ahScoreTex,
        emissive: new THREE.Color('#FFFFFF'),
        emissiveIntensity: 0.45,
        roughness: 0.3,
      })
    );
    this.ahScoreBox = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.92, 0.28, 0.08)),
      [charcoalMat, charcoalMat, charcoalMat, charcoalMat, this.ahScoreMat, this.ahScoreMat]
    );
    this.ahScoreBox.position.set(0, AH_SURFACE_Y + 0.74, -0.35);
    this.ahGroup.add(this.ahScoreBox);

    // Puck with brass glow rim
    this.ahPuckMesh = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.046, 0.046, 0.022, 20)),
      this.trackMat(
        new THREE.MeshStandardMaterial({
          color: PALETTE.crimson,
          emissive: new THREE.Color('#A83228'),
          emissiveIntensity: 0.35,
          roughness: 0.28,
        })
      )
    );
    const puckRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.045, 0.006, 6, 20)),
      brassMat
    );
    puckRim.rotation.x = Math.PI / 2;
    puckRim.position.y = 0.01;
    this.ahPuckMesh.add(puckRim);
    this.ahPuckMesh.position.set(0, AH_SURFACE_Y + 0.012, 0);
    this.ahPuckMesh.castShadow = true;
    this.ahGroup.add(this.ahPuckMesh);

    // 2 ergonomic 3D mallets
    this.ahMallet0 = this.buildMalletMesh(PALETTE.pine, brassMat);
    this.ahMallet0.position.set(0, AH_SURFACE_Y + 0.01, 0.72);
    this.ahMallet1 = this.buildMalletMesh(PALETTE.crimson, brassMat);
    this.ahMallet1.position.set(0, AH_SURFACE_Y + 0.01, -0.72);
    this.ahGroup.add(this.ahMallet0, this.ahMallet1);

    this.group.add(this.ahGroup);
  }

  private buildMalletMesh(colorHex: string, brassMat: THREE.Material): THREE.Group {
    const g = new THREE.Group();
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.3, metalness: 0.2 })
    );
    const base = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.072, 0.078, 0.028, 20)), mat);
    base.position.y = 0.014;
    base.castShadow = true;
    g.add(base);
    const collar = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.072, 0.007, 6, 20)), brassMat);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.024;
    g.add(collar);
    const knob = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.032, 0.042, 0.068, 14)), mat);
    knob.position.y = 0.062;
    knob.castShadow = true;
    g.add(knob);
    return g;
  }

  // ─── 2. 3D LANGIRT MASASI (4.2, 0, 68) ───────────────────────────────────
  private buildFoosballTable(pos: THREE.Vector3): void {
    this.fbGroup.name = 'Table3D_Foosball';
    this.fbGroup.position.copy(pos);

    const woodMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 1.8, 1.5, { color: '#5A3A28', roughness: 0.56 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.28 })
    );
    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#AEB6C0', metalness: 0.9, roughness: 0.2 })
    );
    const charcoalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.charcoal, roughness: 0.55 })
    );
    const pineMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.pine, roughness: 0.42 })
    );
    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.crimson, roughness: 0.42 })
    );
    const ivoryMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.ivory, roughness: 0.35 })
    );

    const pitchTex = this.trackTex(makeFoosballPitchTexture());
    const pitchMat = this.trackMat(new THREE.MeshStandardMaterial({ map: pitchTex, roughness: 0.78 }));

    // Lower wooden cabinet base well below FB_SURFACE_Y (top y=0.81 vs pitch y=0.854 -> ZERO Z-fighting!)
    const body = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.16, 0.24, FB_TABLE_W + 0.14)),
      woodMat
    );
    body.position.y = 0.69;
    body.castShadow = true;
    body.receiveShadow = true;
    this.fbGroup.add(body);

    // Subtle brass apron trim band wrapping the cabinet
    const trimBand = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.185, 0.022, FB_TABLE_W + 0.165)),
      brassMat
    );
    trimBand.position.y = 0.72;
    this.fbGroup.add(trimBand);

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.6, 0.12));
    const footGeo = this.trackGeo(new THREE.CylinderGeometry(0.085, 0.09, 0.035, 12));
    for (const lx of [-0.82, 0.82]) {
      for (const lz of [-0.48, 0.48]) {
        const leg = new THREE.Mesh(legGeo, charcoalMat);
        leg.position.set(lx, 0.3, lz);
        leg.castShadow = true;
        const foot = new THREE.Mesh(footGeo, brassMat);
        foot.position.set(lx, 0.0175, lz);
        this.fbGroup.add(leg, foot);
      }
    }

    // Crisp recessed turf pitch slab (elevated cleanly above cabinet body, pitch 6mm above slab -> zero Z-fighting)
    const pitchBase = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.02, 0.04, FB_TABLE_W + 0.02)),
      charcoalMat
    );
    pitchBase.position.y = FB_SURFACE_Y - 0.022;
    this.fbGroup.add(pitchBase);

    const pitch = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(FB_TABLE_L, FB_TABLE_W)),
      pitchMat
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = FB_SURFACE_Y + 0.004;
    pitch.receiveShadow = true;
    this.fbGroup.add(pitch);

    // Side rails & goal boxes with top brass caps
    const sideWallGeo = this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.16, 0.175, 0.065));
    const sideCapGeo = this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.18, 0.018, 0.082));
    for (const sz of [-(FB_TABLE_W / 2 + 0.032), FB_TABLE_W / 2 + 0.032]) {
      const sw = new THREE.Mesh(sideWallGeo, woodMat);
      sw.position.set(0, FB_SURFACE_Y + 0.068, sz);
      sw.castShadow = true;
      const cap = new THREE.Mesh(sideCapGeo, brassMat);
      cap.position.set(0, FB_SURFACE_Y + 0.16, sz);
      this.fbGroup.add(sw, cap);
    }

    const endWallSeg = (FB_TABLE_W - FB_GOAL_W_3D) / 2;
    const endWallGeo = this.trackGeo(new THREE.BoxGeometry(0.065, 0.175, endWallSeg));
    for (const ex of [-(FB_TABLE_L / 2 + 0.032), FB_TABLE_L / 2 + 0.032]) {
      for (const side of [-1, 1]) {
        const ew = new THREE.Mesh(endWallGeo, woodMat);
        ew.position.set(ex, FB_SURFACE_Y + 0.068, side * (FB_GOAL_W_3D / 2 + endWallSeg / 2));
        this.fbGroup.add(ew);
      }
      // Deep charcoal recessed goal pocket behind each goal opening
      const pocket = new THREE.Mesh(
        this.trackGeo(new THREE.BoxGeometry(0.11, 0.12, FB_GOAL_W_3D + 0.02)),
        charcoalMat
      );
      pocket.position.set(ex + Math.sign(ex) * 0.045, FB_SURFACE_Y + 0.055, 0);
      this.fbGroup.add(pocket);
    }

    this.fbGoalGlow0 = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.pine,
        emissive: new THREE.Color('#3F8C71'),
        emissiveIntensity: 0.75,
        roughness: 0.25,
      })
    );
    this.fbGoalGlow1 = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: PALETTE.crimson,
        emissive: new THREE.Color('#D95348'),
        emissiveIntensity: 0.75,
        roughness: 0.25,
      })
    );
    const goalBarGeo = this.trackGeo(new THREE.BoxGeometry(0.065, 0.05, FB_GOAL_W_3D));
    const fg0 = new THREE.Mesh(goalBarGeo, this.fbGoalGlow0);
    fg0.position.set(-(FB_TABLE_L / 2 + 0.02), FB_SURFACE_Y + 0.025, 0);
    const fg1 = new THREE.Mesh(goalBarGeo, this.fbGoalGlow1);
    fg1.position.set(FB_TABLE_L / 2 + 0.02, FB_SURFACE_Y + 0.025, 0);
    this.fbGroup.add(fg0, fg1);

    // Floating 3D Scoreboard above far side
    this.fbScoreTex = makeScoreTexture('LANGIRT', 0, 0, 'BEKLENİYOR');
    this.fbScoreMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.fbScoreTex,
        emissiveMap: this.fbScoreTex,
        emissive: new THREE.Color('#FFFFFF'),
        emissiveIntensity: 0.42,
        roughness: 0.3,
      })
    );
    const scoreStand = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.024, 0.028, 0.60, 8)), charcoalMat);
    scoreStand.position.set(0, FB_SURFACE_Y + 0.30, -(FB_TABLE_W / 2 + 0.08));
    this.fbGroup.add(scoreStand);
    this.fbScoreBox = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.88, 0.26, 0.07)),
      [charcoalMat, charcoalMat, charcoalMat, charcoalMat, this.fbScoreMat, this.fbScoreMat]
    );
    this.fbScoreBox.position.set(0, FB_SURFACE_Y + 0.62, -(FB_TABLE_W / 2 + 0.08));
    this.fbGroup.add(this.fbScoreBox);

    // 8 Fast Responsive Steel Rods with Pine (team 0) & Crimson (team 1) Players
    const rodGeo = this.trackGeo(new THREE.CylinderGeometry(0.011, 0.011, FB_TABLE_W + 0.56, 10));
    rodGeo.rotateX(Math.PI / 2);
    const gripGeo = this.trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 10));
    gripGeo.rotateX(Math.PI / 2);
    const torsoGeo = this.trackGeo(new THREE.BoxGeometry(0.032, 0.095, 0.044));
    const headGeo = this.trackGeo(new THREE.SphereGeometry(0.022, 10, 8));

    this.fbRods = [];
    for (const def of DEFAULT_ROD_DEFS) {
      const rodGroup = new THREE.Group();
      const wx = ((def.x / FB_W) - 0.5) * FB_TABLE_L;
      rodGroup.position.set(wx, FB_SURFACE_Y + 0.115, 0);

      const steelBar = new THREE.Mesh(rodGeo, steelMat);
      rodGroup.add(steelBar);

      // Handle grip on owner's side (+Z for team 0, -Z for team 1) + brass end-cap opposite
      const handleSide = def.team === 0 ? 1 : -1;
      const grip = new THREE.Mesh(gripGeo, def.team === 0 ? pineMat : crimsonMat);
      grip.position.z = handleSide * (FB_TABLE_W / 2 + 0.25);
      rodGroup.add(grip);

      const endCap = new THREE.Mesh(
        this.trackGeo(new THREE.SphereGeometry(0.017, 10, 8)),
        charcoalMat
      );
      endCap.position.z = -handleSide * (FB_TABLE_W / 2 + 0.28);
      rodGroup.add(endCap);

      // Brass bushings mounted FIXED on the wooden side walls (fbGroup, NOT sliding with rodGroup!)
      const ringGeo = this.trackGeo(new THREE.CylinderGeometry(0.022, 0.022, 0.044, 10));
      ringGeo.rotateX(Math.PI / 2);
      for (const bz of [-(FB_TABLE_W / 2 + 0.032), FB_TABLE_W / 2 + 0.032]) {
        const bush = new THREE.Mesh(ringGeo, brassMat);
        bush.position.set(wx, FB_SURFACE_Y + 0.115, bz);
        this.fbGroup.add(bush);
      }

      // Sculpted miniature 3D foosball players (torso + shorts + tapered striker foot + head)
      const figMat = def.team === 0 ? pineMat : crimsonMat;
      const startOff = -((def.playerCount - 1) * def.spacing) / 2;
      for (let i = 0; i < def.playerCount; i++) {
        const sy = startOff + i * def.spacing;
        const wz = (sy / FB_H) * FB_TABLE_W;
        const fig = new THREE.Group();
        fig.position.set(0, 0, wz);

        const torso = new THREE.Mesh(torsoGeo, figMat);
        torso.position.y = -0.008;
        torso.castShadow = true;
        fig.add(torso);

        const shorts = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.028, 0.026, 0.04)),
          ivoryMat
        );
        shorts.position.y = -0.062;
        fig.add(shorts);

        const foot = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.034, 0.032, 0.032)),
          charcoalMat
        );
        foot.position.y = -0.088;
        fig.add(foot);

        const head = new THREE.Mesh(headGeo, ivoryMat);
        head.position.y = 0.056;
        fig.add(head);

        rodGroup.add(fig);
      }

      this.fbGroup.add(rodGroup);
      this.fbRods.push({
        rodIndex: def.rodIndex,
        team: def.team,
        xServer: def.x,
        maxOffsetServer: def.maxOffset,
        group: rodGroup,
        targetZ: 0,
        currentZ: 0,
        spinAngle: 0,
        kickTimer: 0,
      });
    }

    // 3D Ball
    this.fbBallMesh = new THREE.Mesh(
      this.trackGeo(new THREE.SphereGeometry(0.028, 16, 12)),
      ivoryMat
    );
    this.fbBallMesh.position.set(0, FB_SURFACE_Y + 0.028, 0);
    this.fbBallMesh.castShadow = true;
    this.fbGroup.add(this.fbBallMesh);

    this.group.add(this.fbGroup);
  }

  // ─── PUBLIC API ──────────────────────────────────────────────────────────

  public getTableAnchors(): ArcadeTableAnchor[] {
    return this.anchors.map((a) => ({
      ...a,
      position: a.position.clone(),
      seatPosition: a.seatPosition.clone(),
    }));
  }

  public enterTable(gameType: ArcadeGameType, tableId: string): void {
    this.activeGame = gameType;
    this.activeTableId = tableId;
    this.camInitialized = false;
    this.setStatus(
      gameType === 'airhockey'
        ? 'Hava Hokeyi · Fare/dokunmatik ile raketi sürükle!'
        : 'Langırt · Kaydır ve tıkla/Space ile sert şut çek!'
    );
  }

  public leaveTable(): void {
    this.activeGame = null;
    this.activeTableId = null;
    this.camInitialized = false;
    this.setStatus('');
  }

  public isActive(): boolean {
    return this.activeGame !== null;
  }

  public getSeatTransform(): { position: THREE.Vector3; rotationY: number } | null {
    if (!this.activeGame) return null;
    if (this.activeGame === 'airhockey') {
      const p = this.ahGroup.position;
      const mySeat = this.ahState?.mySeat ?? 0;
      const sideZ = mySeat === 0 ? 1.42 : -1.42;
      const seatPos = new THREE.Vector3(p.x, 0, p.z + sideZ);
      const rotY = Math.atan2(p.x - seatPos.x, p.z - seatPos.z);
      return { position: seatPos, rotationY: rotY };
    }
    const p = this.fbGroup.position;
    const myTeam = this.fbState?.myTeam ?? 0;
    // Team 0 stands squarely centered on +Z side (behind pine rod handles); Team 1 on -Z side
    const sideZ = myTeam === 0 ? 1.18 : -1.18;
    const seatPos = new THREE.Vector3(p.x, 0, p.z + sideZ);
    const rotY = Math.atan2(p.x - seatPos.x, p.z - seatPos.z);
    return { position: seatPos, rotationY: rotY };
  }

  private spawnGoalCelebration(worldPos: THREE.Vector3, count = 26): void {
    let spawned = 0;
    for (const s of this.goalSparks) {
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.life = 0.48 + Math.random() * 0.25;
      s.mesh.position.set(
        worldPos.x + (Math.random() - 0.5) * 0.26,
        worldPos.y + 0.08,
        worldPos.z + (Math.random() - 0.5) * 0.18
      );
      s.mesh.visible = true;
      const sc = 0.7 + Math.random() * 0.65;
      s.mesh.scale.setScalar(sc);
      s.mat.color.set(spawned % 2 === 0 ? '#FFD27A' : '#D4A259');
      s.mat.opacity = 1;
      s.vel.set(
        (Math.random() - 0.5) * 0.9,
        1.4 + Math.random() * 1.4,
        (Math.random() - 0.5) * 0.9
      );
      spawned += 1;
      if (spawned >= count) break;
    }
  }

  public getStatusText(): string {
    return this.statusText;
  }

  private setStatus(text: string): void {
    this.statusText = text;
    this.callbacks.onStatusChange?.(text);
  }

  public setMode(mode: ArcadePlayMode): void {
    if (!this.activeGame) return;
    const tableId = this.activeTableId ?? `${this.activeGame}-1`;
    this.callbacks.onGameAction?.(this.activeGame, tableId, { type: 'set_mode', mode });
  }

  public handleGameState(
    gameType: ArcadeGameType,
    _tableId: string,
    state: Record<string, unknown>
  ): void {
    if (gameType === 'airhockey') {
      const s = state as unknown as AirHockeyServerState;
      this.ahState = s;
      const nowMs = performance.now();
      const mySeat = s.mySeat ?? 0;

      if (s.puck && Number.isFinite(s.puck.x) && Number.isFinite(s.puck.y)) {
        const lx = THREE.MathUtils.clamp(((s.puck.x / AH_W) - 0.5) * AH_TABLE_W, -AH_TABLE_W / 2, AH_TABLE_W / 2);
        const lz = THREE.MathUtils.clamp(((s.puck.y / AH_H) - 0.5) * AH_TABLE_L, -AH_TABLE_L / 2, AH_TABLE_L / 2);
        this.ahPuckTarget.set(lx, AH_SURFACE_Y + 0.012, lz);
        const vx = Number.isFinite(s.puck.vx) ? (s.puck.vx / AH_W) * AH_TABLE_W : 0;
        const vz = Number.isFinite(s.puck.vy) ? (s.puck.vy / AH_H) * AH_TABLE_L : 0;
        this.ahPuckVel.set(vx, 0, vz);
      }
      if (s.paddles && s.paddles[0] && (mySeat !== 0 || nowMs - this.lastLocalAhInputMs > 160)) {
        const lx = THREE.MathUtils.clamp(((s.paddles[0].x / AH_W) - 0.5) * AH_TABLE_W, -AH_TABLE_W / 2 + 0.08, AH_TABLE_W / 2 - 0.08);
        const lz = THREE.MathUtils.clamp(((s.paddles[0].y / AH_H) - 0.5) * AH_TABLE_L, 0.075, AH_TABLE_L / 2 - 0.08);
        this.ahMallet0Target.set(lx, AH_SURFACE_Y + 0.01, lz);
      }
      if (s.paddles && s.paddles[1] && (mySeat !== 1 || nowMs - this.lastLocalAhInputMs > 160)) {
        const lx = THREE.MathUtils.clamp(((s.paddles[1].x / AH_W) - 0.5) * AH_TABLE_W, -AH_TABLE_W / 2 + 0.08, AH_TABLE_W / 2 - 0.08);
        const lz = THREE.MathUtils.clamp(((s.paddles[1].y / AH_H) - 0.5) * AH_TABLE_L, -AH_TABLE_L / 2 + 0.08, -0.075);
        this.ahMallet1Target.set(lx, AH_SURFACE_Y + 0.01, lz);
      }

      const sc: [number, number] = s.scores ?? [0, 0];
      const isFirstSnap = this.lastAhSeq === -1;
      const scoredBy0 = !isFirstSnap && sc[0] > this.prevAhScores[0];
      const scoredBy1 = !isFirstSnap && sc[1] > this.prevAhScores[1];
      const goalEvent = !isFirstSnap && typeof s.eventSeq === 'number' && s.eventSeq !== this.lastAhSeq && s.lastEvent?.kind === 'goal';
      if (typeof s.eventSeq === 'number') this.lastAhSeq = s.eventSeq;
      if (scoredBy0 || scoredBy1 || goalEvent) {
        const scorer: 0 | 1 = scoredBy0 ? 0 : scoredBy1 ? 1 : 0;
        this.ahGoalFlash = 1.6;
        this.ahGoalFlashSide = scorer === 0 ? 1 : 0;
        this.ahScorePop = 1.0;
        const p = this.ahGroup.position;
        const gz = this.ahGoalFlashSide === 0 ? AH_TABLE_L / 2 : -AH_TABLE_L / 2;
        this.spawnGoalCelebration(new THREE.Vector3(p.x, p.y + AH_SURFACE_Y + 0.04, p.z + gz), 28);
      }
      this.prevAhScores = [sc[0], sc[1]];

      const sub =
        s.mode === 'solo_practice'
          ? `PRATİK · ${s.practiceHits ?? 0} İSABET`
          : s.status === 'playing'
            ? 'CANLI MAÇ'
            : s.status === 'finished'
              ? 'MAÇ BİTTİ'
              : 'BEKLENİYOR';
      this.updateScoreBoard('ah', 'HAVA HOKEYİ', sc[0], sc[1], sub);
      if (this.activeGame === 'airhockey') {
        this.setStatus(`Hava Hokeyi ${sc[0]} - ${sc[1]} · ${sub}`);
      }
      return;
    }

    // Foosball
    const s = state as unknown as FoosballServerState;
    this.fbState = s;
    const nowMs = performance.now();
    const myTeam = s.myTeam ?? 0;

    if (s.ball && Number.isFinite(s.ball.x) && Number.isFinite(s.ball.y)) {
      const lx = THREE.MathUtils.clamp(((s.ball.x / FB_W) - 0.5) * FB_TABLE_L, -FB_TABLE_L / 2, FB_TABLE_L / 2);
      const lz = THREE.MathUtils.clamp(((s.ball.y / FB_H) - 0.5) * FB_TABLE_W, -FB_TABLE_W / 2, FB_TABLE_W / 2);
      this.fbBallTarget.set(lx, FB_SURFACE_Y + 0.028, lz);
      const vx = Number.isFinite(s.ball.vx) ? (s.ball.vx / FB_W) * FB_TABLE_L : 0;
      const vz = Number.isFinite(s.ball.vy) ? (s.ball.vy / FB_H) * FB_TABLE_W : 0;
      this.fbBallVel.set(vx, 0, vz);
    }

    if (s.rods) {
      for (const sr of s.rods) {
        const rv = this.fbRods.find((r) => r.rodIndex === sr.rodIndex);
        if (!rv) continue;
        // Prevent server latency jitter from fighting local player's direct 1:1 rod slide
        if (rv.team !== myTeam || nowMs - this.lastLocalFbInputMs > 180) {
          const clampedOff = THREE.MathUtils.clamp(sr.offsetY, -rv.maxOffsetServer, rv.maxOffsetServer);
          rv.targetZ = (clampedOff / FB_H) * FB_TABLE_W;
        }
        if (rv.kickTimer <= 0) {
          rv.spinAngle = THREE.MathUtils.clamp(sr.spinAngle, -1.5, 1.5);
        }
      }
    }

    const sc: [number, number] = s.scores ?? [0, 0];
    const isFirstSnap = this.lastFbSeq === -1;
    const scoredBy0 = !isFirstSnap && sc[0] > this.prevFbScores[0];
    const scoredBy1 = !isFirstSnap && sc[1] > this.prevFbScores[1];
    const goalEvent = !isFirstSnap && typeof s.eventSeq === 'number' && s.eventSeq !== this.lastFbSeq && s.lastEvent?.kind === 'goal';
    if (typeof s.eventSeq === 'number') this.lastFbSeq = s.eventSeq;
    if (scoredBy0 || scoredBy1 || goalEvent) {
      const scorer: 0 | 1 = scoredBy0 ? 0 : scoredBy1 ? 1 : (s.lastEvent?.team === 1 ? 1 : 0);
      this.fbGoalFlash = 1.6;
      this.fbGoalFlashTeam = scorer === 0 ? 1 : 0;
      this.fbScorePop = 1.0;
      const p = this.fbGroup.position;
      const gx = this.fbGoalFlashTeam === 0 ? -FB_TABLE_L / 2 : FB_TABLE_L / 2;
      this.spawnGoalCelebration(new THREE.Vector3(p.x + gx, p.y + FB_SURFACE_Y + 0.06, p.z), 28);
    }
    this.prevFbScores = [sc[0], sc[1]];

    const sub =
      s.mode === 'solo_practice'
        ? `PRATİK · ${s.practiceHits ?? 0} ŞUT`
        : s.status === 'playing'
          ? 'CANLI MAÇ'
          : s.status === 'finished'
            ? 'MAÇ BİTTİ'
            : 'BEKLENİYOR';
    this.updateScoreBoard('fb', 'LANGIRT', sc[0], sc[1], sub);
    if (this.activeGame === 'foosball') {
      this.setStatus(`Langırt ${sc[0]} - ${sc[1]} · ${sub}`);
    }
  }

  private updateScoreBoard(
    which: 'ah' | 'fb',
    title: string,
    left: number,
    right: number,
    subtitle: string
  ): void {
    const key = `${left}_${right}_${subtitle}`;
    if (which === 'ah') {
      if (key === this.ahScoreKey) return;
      this.ahScoreKey = key;
      const next = makeScoreTexture(title, left, right, subtitle);
      this.ahScoreMat.map = next;
      this.ahScoreMat.emissiveMap = next;
      this.ahScoreMat.needsUpdate = true;
      this.ahScoreTex?.dispose();
      this.ahScoreTex = next;
    } else {
      if (key === this.fbScoreKey) return;
      this.fbScoreKey = key;
      const next = makeScoreTexture(title, left, right, subtitle);
      this.fbScoreMat.map = next;
      this.fbScoreMat.emissiveMap = next;
      this.fbScoreMat.needsUpdate = true;
      this.fbScoreTex?.dispose();
      this.fbScoreTex = next;
    }
  }

  // ─── INPUT ───────────────────────────────────────────────────────────────

  public handlePointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (!this.activeGame) return;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    const now = performance.now();

    if (this.activeGame === 'airhockey') {
      this.hitPlane.constant = -(this.ahGroup.position.y + AH_SURFACE_Y);
      if (!this.raycaster.ray.intersectPlane(this.hitPlane, this.hitPoint)) return;

      const localX = this.hitPoint.x - this.ahGroup.position.x;
      const localZ = this.hitPoint.z - this.ahGroup.position.z;
      if (!Number.isFinite(localX) || !Number.isFinite(localZ)) return;

      const mySeat = this.ahState?.mySeat ?? 0;
      const minSx = 38;
      const maxSx = AH_W - 38;
      const minSy = mySeat === 0 ? AH_H / 2 + 34 : 38;
      const maxSy = mySeat === 0 ? AH_H - 38 : AH_H / 2 - 34;

      const sx = THREE.MathUtils.clamp((localX / AH_TABLE_W + 0.5) * AH_W, minSx, maxSx);
      const sy = THREE.MathUtils.clamp((localZ / AH_TABLE_L + 0.5) * AH_H, minSy, maxSy);
      // Deadzone dampening so micro cursor wobble doesn't cause jitter
      if (Math.hypot(sx - this.localAhTargetX, sy - this.localAhTargetY) < 1.5) return;

      this.localAhTargetX = sx;
      this.localAhTargetY = sy;
      this.lastLocalAhInputMs = now;

      // Instant responsive local mallet feel strictly clamped to player's half
      const clampedX = THREE.MathUtils.clamp(localX, -AH_TABLE_W / 2 + 0.08, AH_TABLE_W / 2 - 0.08);
      if (mySeat === 0) {
        const clampedZ = THREE.MathUtils.clamp(localZ, 0.075, AH_TABLE_L / 2 - 0.08);
        this.ahMallet0Target.set(clampedX, AH_SURFACE_Y + 0.01, clampedZ);
      } else {
        const clampedZ = THREE.MathUtils.clamp(localZ, -AH_TABLE_L / 2 + 0.08, -0.075);
        this.ahMallet1Target.set(clampedX, AH_SURFACE_Y + 0.01, clampedZ);
      }

      if (now - this.lastMoveSendMs >= 16) {
        this.lastMoveSendMs = now;
        this.callbacks.onGameAction?.('airhockey', this.activeTableId ?? 'airhockey-1', {
          type: 'move',
          x: this.localAhTargetX,
          y: this.localAhTargetY,
        });
      }
      return;
    }

    // Foosball smooth 1:1 clamped rod sliding along table width with deadzone dampening
    this.hitPlane.constant = -(this.fbGroup.position.y + FB_SURFACE_Y + 0.115);
    if (!this.raycaster.ray.intersectPlane(this.hitPlane, this.hitPoint)) return;
    const localZ = this.hitPoint.z - this.fbGroup.position.z;
    if (!Number.isFinite(localZ)) return;
    const norm = THREE.MathUtils.clamp(localZ / (FB_TABLE_W * 0.36), -1, 1);
    if (Math.abs(norm - this.localFbNormOffset) < 0.012) return;
    this.localFbNormOffset = norm;
    this.lastLocalFbInputMs = now;

    const myTeam = this.fbState?.myTeam ?? 0;
    for (const rv of this.fbRods) {
      if (rv.team === myTeam) {
        rv.targetZ = norm * (rv.maxOffsetServer / FB_H) * FB_TABLE_W;
      }
    }

    if (now - this.lastMoveSendMs >= 20) {
      this.lastMoveSendMs = now;
      this.callbacks.onGameAction?.('foosball', this.activeTableId ?? 'foosball-1', {
        type: 'slide',
        offsetY: this.localFbNormOffset,
        normalized: true,
      });
    }
  }

  public handlePointerDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (!this.activeGame) return false;
    this.handlePointerMove(ndcX, ndcY, camera);
    if (this.activeGame === 'foosball') {
      this.handleSpinKick();
    }
    return true;
  }

  public handleSpinKick(): void {
    if (this.activeGame !== 'foosball') return;
    const myTeam = this.fbState?.myTeam ?? 0;
    for (const rv of this.fbRods) {
      if (rv.team === myTeam) {
        rv.kickTimer = 0.2;
      }
    }
    this.callbacks.onGameAction?.('foosball', this.activeTableId ?? 'foosball-1', {
      type: 'kick',
      power: 1.15,
    });
  }

  // ─── UPDATE & CAMERA ─────────────────────────────────────────────────────

  public update(dtRaw: number, camera?: THREE.Camera): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.clockSec += dt;

    // Silky 120Hz velocity dead-reckoning + exponential server reconciliation for Air Hockey puck & mallets
    this.ahPuckTarget.x = THREE.MathUtils.clamp(
      this.ahPuckTarget.x + this.ahPuckVel.x * dt,
      -AH_TABLE_W / 2 + 0.04,
      AH_TABLE_W / 2 - 0.04
    );
    this.ahPuckTarget.z = THREE.MathUtils.clamp(
      this.ahPuckTarget.z + this.ahPuckVel.z * dt,
      -AH_TABLE_L / 2 + 0.04,
      AH_TABLE_L / 2 - 0.04
    );
    const puckAlpha = 1 - Math.exp(-32 * dt);
    if (this.ahPuckMesh.position.distanceToSquared(this.ahPuckTarget) > 0.35) {
      this.ahPuckMesh.position.copy(this.ahPuckTarget);
    } else {
      this.ahPuckMesh.position.lerp(this.ahPuckTarget, puckAlpha);
    }
    const localSeat = this.ahState?.mySeat ?? 0;
    const malletLocalAlpha = 1 - Math.exp(-48 * dt);
    const malletRemoteAlpha = 1 - Math.exp(-26 * dt);
    this.ahMallet0.position.lerp(this.ahMallet0Target, localSeat === 0 ? malletLocalAlpha : malletRemoteAlpha);
    this.ahMallet1.position.lerp(this.ahMallet1Target, localSeat === 1 ? malletLocalAlpha : malletRemoteAlpha);

    // Air Hockey LED goal strip strobe burst + bouncy scoreboard pop
    if (this.ahGoalFlash > 0) {
      this.ahGoalFlash = Math.max(0, this.ahGoalFlash - dt * 1.15);
      const strobe = 0.5 + 0.5 * Math.sin(this.clockSec * 36);
      const intensity = 0.9 + this.ahGoalFlash * (1.8 + strobe * 2.2);
      if (this.ahGoalFlashSide === 0) {
        this.ahGoalGlow0.emissiveIntensity = intensity;
        this.ahGoalGlow0.emissive.set(strobe > 0.5 ? '#FFD27A' : '#3F8C71');
        this.ahGoalGlow1.emissiveIntensity = 0.9 + this.ahGoalFlash * 0.6;
      } else {
        this.ahGoalGlow1.emissiveIntensity = intensity;
        this.ahGoalGlow1.emissive.set(strobe > 0.5 ? '#FFD27A' : '#D95348');
        this.ahGoalGlow0.emissiveIntensity = 0.9 + this.ahGoalFlash * 0.6;
      }
      if (this.ahGoalFlash === 0) {
        this.ahGoalGlow0.emissive.set('#3F8C71');
        this.ahGoalGlow0.emissiveIntensity = 0.9;
        this.ahGoalGlow1.emissive.set('#D95348');
        this.ahGoalGlow1.emissiveIntensity = 0.9;
      }
    }
    if (this.ahScorePop > 0) {
      this.ahScorePop = Math.max(0, this.ahScorePop - dt * 1.6);
      const pop = 1 + Math.sin(this.ahScorePop * Math.PI * 3.5) * 0.22 * this.ahScorePop;
      this.ahScoreBox.scale.set(pop, pop, 1);
    } else if (this.ahScoreBox.scale.x !== 1) {
      this.ahScoreBox.scale.set(1, 1, 1);
    }

    // Smooth 120Hz velocity dead-reckoning for Foosball ball & fast 8-rod spin kicks
    this.fbBallTarget.x = THREE.MathUtils.clamp(
      this.fbBallTarget.x + this.fbBallVel.x * dt,
      -FB_TABLE_L / 2 + 0.03,
      FB_TABLE_L / 2 - 0.03
    );
    this.fbBallTarget.z = THREE.MathUtils.clamp(
      this.fbBallTarget.z + this.fbBallVel.z * dt,
      -FB_TABLE_W / 2 + 0.03,
      FB_TABLE_W / 2 - 0.03
    );
    const fbBallAlpha = 1 - Math.exp(-32 * dt);
    this.fbBallMesh.position.lerp(this.fbBallTarget, fbBallAlpha);
    const rodSlideAlpha = 1 - Math.exp(-34 * dt);
    for (const rv of this.fbRods) {
      const maxWorldZ = (rv.maxOffsetServer / FB_H) * FB_TABLE_W;
      rv.targetZ = THREE.MathUtils.clamp(rv.targetZ, -maxWorldZ, maxWorldZ);
      rv.currentZ = THREE.MathUtils.lerp(rv.currentZ, rv.targetZ, rodSlideAlpha);
      rv.group.position.z = rv.currentZ;
      if (rv.kickTimer > 0) {
        rv.kickTimer = Math.max(0, rv.kickTimer - dt);
        const dir = rv.team === 0 ? 1 : -1;
        rv.group.rotation.z = Math.sin((rv.kickTimer / 0.2) * Math.PI) * 1.25 * dir;
      } else {
        rv.group.rotation.z = THREE.MathUtils.lerp(rv.group.rotation.z, rv.spinAngle * 0.16, Math.min(1, dt * 18));
      }
    }

    // Foosball LED goal strip strobe burst + bouncy scoreboard pop
    if (this.fbGoalFlash > 0) {
      this.fbGoalFlash = Math.max(0, this.fbGoalFlash - dt * 1.15);
      const strobe = 0.5 + 0.5 * Math.sin(this.clockSec * 36);
      const intensity = 0.75 + this.fbGoalFlash * (1.8 + strobe * 2.2);
      if (this.fbGoalFlashTeam === 0) {
        this.fbGoalGlow0.emissiveIntensity = intensity;
        this.fbGoalGlow0.emissive.set(strobe > 0.5 ? '#FFD27A' : '#3F8C71');
        this.fbGoalGlow1.emissiveIntensity = 0.75 + this.fbGoalFlash * 0.6;
      } else {
        this.fbGoalGlow1.emissiveIntensity = intensity;
        this.fbGoalGlow1.emissive.set(strobe > 0.5 ? '#FFD27A' : '#D95348');
        this.fbGoalGlow0.emissiveIntensity = 0.75 + this.fbGoalFlash * 0.6;
      }
      if (this.fbGoalFlash === 0) {
        this.fbGoalGlow0.emissive.set('#3F8C71');
        this.fbGoalGlow0.emissiveIntensity = 0.75;
        this.fbGoalGlow1.emissive.set('#D95348');
        this.fbGoalGlow1.emissiveIntensity = 0.75;
      }
    }
    if (this.fbScorePop > 0) {
      this.fbScorePop = Math.max(0, this.fbScorePop - dt * 1.6);
      const pop = 1 + Math.sin(this.fbScorePop * Math.PI * 3.5) * 0.22 * this.fbScorePop;
      this.fbScoreBox.scale.set(pop, pop, 1);
    } else if (this.fbScoreBox.scale.x !== 1) {
      this.fbScoreBox.scale.set(1, 1, 1);
    }

    // Update rising golden 3D celebration spark particles
    for (const s of this.goalSparks) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const k = s.age / s.life;
      s.vel.y -= 3.6 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      if (s.mesh.position.y < FB_SURFACE_Y + 0.03) {
        s.mesh.position.y = FB_SURFACE_Y + 0.03;
        s.vel.y = 0;
      }
      s.mesh.rotation.x += dt * 7;
      s.mesh.rotation.y += dt * 9;
      s.mat.opacity = 1 - k * k;
    }

    if (!this.activeGame || !camera) return;

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.activeGame === 'airhockey') {
      const p = this.ahGroup.position;
      const side = (this.ahState?.mySeat ?? 0) === 0 ? 1 : -1;
      targetPos.set(p.x, p.y + 2.58, p.z + side * 2.15);
      targetLook.set(p.x, p.y + 0.92, p.z - side * 0.10);
    } else {
      const p = this.fbGroup.position;
      const side = (this.fbState?.myTeam ?? 0) === 0 ? 1 : -1;
      targetPos.set(p.x, p.y + 2.52, p.z + side * 1.88);
      targetLook.set(p.x, p.y + 0.90, p.z - side * 0.08);
    }

    if (!this.camInitialized) {
      this.camPos.copy(targetPos);
      this.camLook.copy(targetLook);
      this.camInitialized = true;
    } else {
      const alpha = Math.min(1, dt * 7);
      this.camPos.lerp(targetPos, alpha);
      this.camLook.lerp(targetLook, alpha);
    }

    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }

  public dispose(): void {
    this.ahScoreTex?.dispose();
    this.fbScoreTex?.dispose();
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    for (const t of this.texs) t.dispose();
    this.group.parent?.remove(this.group);
  }
}
