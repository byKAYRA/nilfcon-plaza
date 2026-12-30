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
const FB_TABLE_L = 1.92; // X meters (team 0 left -> team 1 right)
const FB_TABLE_W = 1.18; // Z meters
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
  { rodIndex: 0, team: 0, x: 74, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 1, team: 0, x: 190, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 2, team: 0, x: 404, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 3, team: 0, x: 642, playerCount: 3, spacing: 142, maxOffset: 96 },
  { rodIndex: 4, team: 1, x: FB_W - 74, playerCount: 1, spacing: 0, maxOffset: 94 },
  { rodIndex: 5, team: 1, x: FB_W - 190, playerCount: 2, spacing: 186, maxOffset: 112 },
  { rodIndex: 6, team: 1, x: FB_W - 404, playerCount: 5, spacing: 92, maxOffset: 56 },
  { rodIndex: 7, team: 1, x: FB_W - 642, playerCount: 3, spacing: 142, maxOffset: 96 },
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
  private ahScoreMat!: THREE.MeshStandardMaterial;
  private ahScoreTex: THREE.CanvasTexture | null = null;
  private ahScoreKey = '';
  private ahPuckTarget = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, 0);
  private ahMallet0Target = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, 0.7);
  private ahMallet1Target = new THREE.Vector3(0, AH_SURFACE_Y + 0.02, -0.7);
  private ahGoalFlash = 0;

  // Foosball animated parts
  private fbBallMesh!: THREE.Mesh;
  private fbRods: RodVisual[] = [];
  private fbGoalGlow0!: THREE.MeshStandardMaterial;
  private fbGoalGlow1!: THREE.MeshStandardMaterial;
  private fbScoreMat!: THREE.MeshStandardMaterial;
  private fbScoreTex: THREE.CanvasTexture | null = null;
  private fbScoreKey = '';
  private fbBallTarget = new THREE.Vector3(0, FB_SURFACE_Y + 0.03, 0);
  private fbGoalFlash = 0;

  // Session state
  private activeGame: ArcadeGameType | null = null;
  private activeTableId: string | null = null;
  private statusText = '';
  private ahState: AirHockeyServerState | null = null;
  private fbState: FoosballServerState | null = null;
  private lastAhSeq = -1;
  private lastFbSeq = -1;
  private lastMoveSendMs = 0;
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
        seatPosition: new THREE.Vector3(ahPos.x, 0, ahPos.z + 1.45),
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
        seatPosition: new THREE.Vector3(fbPos.x, 0, fbPos.z + 1.38),
        rotationY: 0,
        radius: 2.3,
      }
    );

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

    // Floating 3D LED Scoreboard Arch above center table
    const archLegGeo = this.trackGeo(new THREE.CylinderGeometry(0.026, 0.028, 0.92, 8));
    for (const ax of [-(AH_TABLE_W / 2 + 0.06), AH_TABLE_W / 2 + 0.06]) {
      const post = new THREE.Mesh(archLegGeo, charcoalMat);
      post.position.set(ax, AH_SURFACE_Y + 0.44, -0.35);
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
    const scoreBox = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.92, 0.3, 0.08)),
      [charcoalMat, charcoalMat, charcoalMat, charcoalMat, this.ahScoreMat, this.ahScoreMat]
    );
    scoreBox.position.set(0, AH_SURFACE_Y + 0.94, -0.35);
    this.ahGroup.add(scoreBox);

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

    // Cabinet walls & legs
    const body = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.16, 0.26, FB_TABLE_W + 0.14)),
      woodMat
    );
    body.position.y = 0.72;
    body.castShadow = true;
    body.receiveShadow = true;
    this.fbGroup.add(body);

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 0.62, 0.12));
    for (const lx of [-0.82, 0.82]) {
      for (const lz of [-0.48, 0.48]) {
        const leg = new THREE.Mesh(legGeo, charcoalMat);
        leg.position.set(lx, 0.31, lz);
        leg.castShadow = true;
        this.fbGroup.add(leg);
      }
    }

    // Turf pitch surface
    const pitch = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(FB_TABLE_L, FB_TABLE_W)),
      pitchMat
    );
    pitch.rotation.x = -Math.PI / 2;
    pitch.position.y = FB_SURFACE_Y;
    pitch.receiveShadow = true;
    this.fbGroup.add(pitch);

    // Side rails & goal boxes
    const sideWallGeo = this.trackGeo(new THREE.BoxGeometry(FB_TABLE_L + 0.16, 0.16, 0.06));
    for (const sz of [-(FB_TABLE_W / 2 + 0.03), FB_TABLE_W / 2 + 0.03]) {
      const sw = new THREE.Mesh(sideWallGeo, woodMat);
      sw.position.set(0, FB_SURFACE_Y + 0.075, sz);
      sw.castShadow = true;
      this.fbGroup.add(sw);
    }

    const endWallSeg = (FB_TABLE_W - 0.39) / 2;
    const endWallGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.16, endWallSeg));
    for (const ex of [-(FB_TABLE_L / 2 + 0.03), FB_TABLE_L / 2 + 0.03]) {
      for (const side of [-1, 1]) {
        const ew = new THREE.Mesh(endWallGeo, woodMat);
        ew.position.set(ex, FB_SURFACE_Y + 0.075, side * (0.195 + endWallSeg / 2));
        this.fbGroup.add(ew);
      }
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
    const goalBarGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.04, 0.39));
    const fg0 = new THREE.Mesh(goalBarGeo, this.fbGoalGlow0);
    fg0.position.set(-(FB_TABLE_L / 2 + 0.02), FB_SURFACE_Y + 0.02, 0);
    const fg1 = new THREE.Mesh(goalBarGeo, this.fbGoalGlow1);
    fg1.position.set(FB_TABLE_L / 2 + 0.02, FB_SURFACE_Y + 0.02, 0);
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
    const scoreStand = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.024, 0.028, 0.75, 8)), charcoalMat);
    scoreStand.position.set(0, FB_SURFACE_Y + 0.37, -(FB_TABLE_W / 2 + 0.08));
    this.fbGroup.add(scoreStand);
    const scorePanel = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.88, 0.28, 0.07)),
      [charcoalMat, charcoalMat, charcoalMat, charcoalMat, this.fbScoreMat, this.fbScoreMat]
    );
    scorePanel.position.set(0, FB_SURFACE_Y + 0.76, -(FB_TABLE_W / 2 + 0.08));
    this.fbGroup.add(scorePanel);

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

      // Handle grip on owner's side (+Z for team 0, -Z for team 1)
      const grip = new THREE.Mesh(gripGeo, def.team === 0 ? pineMat : crimsonMat);
      grip.position.z = (def.team === 0 ? 1 : -1) * (FB_TABLE_W / 2 + 0.26);
      rodGroup.add(grip);

      // Brass bushings at walls
      const ringGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.04, 8));
      ringGeo.rotateX(Math.PI / 2);
      for (const bz of [-(FB_TABLE_W / 2 + 0.03), FB_TABLE_W / 2 + 0.03]) {
        const bush = new THREE.Mesh(ringGeo, brassMat);
        bush.position.z = bz;
        rodGroup.add(bush);
      }

      // Miniature 3D foosball players
      const figMat = def.team === 0 ? pineMat : crimsonMat;
      const startOff = -((def.playerCount - 1) * def.spacing) / 2;
      for (let i = 0; i < def.playerCount; i++) {
        const sy = startOff + i * def.spacing;
        const wz = (sy / FB_H) * FB_TABLE_W;
        const fig = new THREE.Group();
        fig.position.set(0, 0, wz);

        const torso = new THREE.Mesh(torsoGeo, figMat);
        torso.position.y = -0.024;
        torso.castShadow = true;
        fig.add(torso);

        const head = new THREE.Mesh(headGeo, ivoryMat);
        head.position.y = 0.042;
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
    const anchor = this.anchors.find((a) => a.gameType === this.activeGame);
    if (!anchor) return null;
    return {
      position: anchor.seatPosition.clone(),
      rotationY: anchor.rotationY,
    };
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

      if (s.puck) {
        const lx = ((s.puck.x / AH_W) - 0.5) * AH_TABLE_W;
        const lz = ((s.puck.y / AH_H) - 0.5) * AH_TABLE_L;
        this.ahPuckTarget.set(lx, AH_SURFACE_Y + 0.012, lz);
      }
      if (s.paddles && s.paddles[0]) {
        const lx = ((s.paddles[0].x / AH_W) - 0.5) * AH_TABLE_W;
        const lz = ((s.paddles[0].y / AH_H) - 0.5) * AH_TABLE_L;
        this.ahMallet0Target.set(lx, AH_SURFACE_Y + 0.01, lz);
      }
      if (s.paddles && s.paddles[1]) {
        const lx = ((s.paddles[1].x / AH_W) - 0.5) * AH_TABLE_W;
        const lz = ((s.paddles[1].y / AH_H) - 0.5) * AH_TABLE_L;
        this.ahMallet1Target.set(lx, AH_SURFACE_Y + 0.01, lz);
      }

      if (typeof s.eventSeq === 'number' && s.eventSeq !== this.lastAhSeq) {
        this.lastAhSeq = s.eventSeq;
        if (s.lastEvent?.kind === 'goal') this.ahGoalFlash = 1.0;
      }

      const sc = s.scores ?? [0, 0];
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

    if (s.ball) {
      const lx = ((s.ball.x / FB_W) - 0.5) * FB_TABLE_L;
      const lz = ((s.ball.y / FB_H) - 0.5) * FB_TABLE_W;
      this.fbBallTarget.set(lx, FB_SURFACE_Y + 0.028, lz);
    }

    if (s.rods) {
      for (const sr of s.rods) {
        const rv = this.fbRods.find((r) => r.rodIndex === sr.rodIndex);
        if (!rv) continue;
        rv.targetZ = (sr.offsetY / FB_H) * FB_TABLE_W;
        if (rv.kickTimer <= 0) {
          rv.spinAngle = sr.spinAngle;
        }
      }
    }

    if (typeof s.eventSeq === 'number' && s.eventSeq !== this.lastFbSeq) {
      this.lastFbSeq = s.eventSeq;
      if (s.lastEvent?.kind === 'goal') this.fbGoalFlash = 1.0;
    }

    const sc = s.scores ?? [0, 0];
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
      this.hitPlane.constant = -AH_SURFACE_Y;
      if (!this.raycaster.ray.intersectPlane(this.hitPlane, this.hitPoint)) return;

      const localX = this.hitPoint.x - this.ahGroup.position.x;
      const localZ = this.hitPoint.z - this.ahGroup.position.z;
      const sx = THREE.MathUtils.clamp((localX / AH_TABLE_W + 0.5) * AH_W, 38, AH_W - 38);
      const sy = THREE.MathUtils.clamp((localZ / AH_TABLE_L + 0.5) * AH_H, 38, AH_H - 38);

      this.localAhTargetX = sx;
      this.localAhTargetY = sy;

      // Instant responsive local mallet feel while sending throttled authoritative move
      const mySeat = this.ahState?.mySeat ?? 0;
      if (mySeat === 0) {
        const clampedZ = THREE.MathUtils.clamp(localZ, 0.08, AH_TABLE_L / 2 - 0.09);
        const clampedX = THREE.MathUtils.clamp(localX, -AH_TABLE_W / 2 + 0.09, AH_TABLE_W / 2 - 0.09);
        this.ahMallet0Target.set(clampedX, AH_SURFACE_Y + 0.01, clampedZ);
      } else {
        const clampedZ = THREE.MathUtils.clamp(localZ, -AH_TABLE_L / 2 + 0.09, -0.08);
        const clampedX = THREE.MathUtils.clamp(localX, -AH_TABLE_W / 2 + 0.09, AH_TABLE_W / 2 - 0.09);
        this.ahMallet1Target.set(clampedX, AH_SURFACE_Y + 0.01, clampedZ);
      }

      if (now - this.lastMoveSendMs >= 20) {
        this.lastMoveSendMs = now;
        this.callbacks.onGameAction?.('airhockey', this.activeTableId ?? 'airhockey-1', {
          type: 'move',
          x: this.localAhTargetX,
          y: this.localAhTargetY,
        });
      }
      return;
    }

    // Foosball smooth rod sliding along table width
    this.hitPlane.constant = -(FB_SURFACE_Y + 0.115);
    if (!this.raycaster.ray.intersectPlane(this.hitPlane, this.hitPoint)) return;
    const localZ = this.hitPoint.z - this.fbGroup.position.z;
    const norm = THREE.MathUtils.clamp(localZ / (FB_TABLE_W * 0.4), -1, 1);
    this.localFbNormOffset = norm;

    const myTeam = this.fbState?.myTeam ?? 0;
    for (const rv of this.fbRods) {
      if (rv.team === myTeam) {
        rv.targetZ = norm * (rv.maxOffsetServer / FB_H) * FB_TABLE_W;
      }
    }

    if (now - this.lastMoveSendMs >= 22) {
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

    // Smooth 60Hz interpolation for Air Hockey puck & mallets
    const ahAlpha = Math.min(1, dt * 18);
    this.ahPuckMesh.position.lerp(this.ahPuckTarget, ahAlpha);
    this.ahMallet0.position.lerp(this.ahMallet0Target, Math.min(1, dt * 26));
    this.ahMallet1.position.lerp(this.ahMallet1Target, Math.min(1, dt * 26));

    if (this.ahGoalFlash > 0) {
      this.ahGoalFlash = Math.max(0, this.ahGoalFlash - dt * 1.4);
      this.ahGoalGlow0.emissiveIntensity = 0.9 + this.ahGoalFlash * 2.4;
      this.ahGoalGlow1.emissiveIntensity = 0.9 + this.ahGoalFlash * 2.4;
    }

    // Smooth 60Hz interpolation for Foosball ball & fast 8-rod spin kicks
    this.fbBallMesh.position.lerp(this.fbBallTarget, Math.min(1, dt * 20));
    const rodSlideAlpha = Math.min(1, dt * 28);
    for (const rv of this.fbRods) {
      rv.currentZ = THREE.MathUtils.lerp(rv.currentZ, rv.targetZ, rodSlideAlpha);
      rv.group.position.z = rv.currentZ;
      if (rv.kickTimer > 0) {
        rv.kickTimer = Math.max(0, rv.kickTimer - dt);
        const dir = rv.team === 0 ? 1 : -1;
        rv.group.rotation.z = Math.sin((rv.kickTimer / 0.2) * Math.PI) * 1.35 * dir;
      } else {
        rv.group.rotation.z = THREE.MathUtils.lerp(rv.group.rotation.z, rv.spinAngle * 0.2, Math.min(1, dt * 16));
      }
    }

    if (this.fbGoalFlash > 0) {
      this.fbGoalFlash = Math.max(0, this.fbGoalFlash - dt * 1.4);
      this.fbGoalGlow0.emissiveIntensity = 0.75 + this.fbGoalFlash * 2.2;
      this.fbGoalGlow1.emissiveIntensity = 0.75 + this.fbGoalFlash * 2.2;
    }

    if (!this.activeGame || !camera) return;

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();

    if (this.activeGame === 'airhockey') {
      const p = this.ahGroup.position;
      const side = (this.ahState?.mySeat ?? 0) === 0 ? 1 : -1;
      targetPos.set(p.x, p.y + 2.38, p.z + side * 1.92);
      targetLook.set(p.x, p.y + 0.86, p.z);
    } else {
      const p = this.fbGroup.position;
      targetPos.set(p.x, p.y + 2.42, p.z + 1.65);
      targetLook.set(p.x, p.y + 0.86, p.z - 0.04);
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
