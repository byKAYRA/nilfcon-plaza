import * as THREE from 'three';
import { VENUES } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import { useGameStore } from '@/store/useGameStore';

export type FairgroundBoothType = 'shooting' | 'ringtoss';

export interface FairgroundBoothAnchor {
  id: string;
  boothType: FairgroundBoothType;
  label: string;
  subtitle: string;
  position: THREE.Vector3;
  standPosition: THREE.Vector3;
  rotationY: number;
  radius: number;
}

export interface Fairground3DCallbacks {
  onTicketsEarned?: (amount: number, booth: FairgroundBoothType) => void;
  onStatusChange?: (status: string) => void;
}

interface ShootingTarget {
  mesh: THREE.Group;
  hitMesh: THREE.Mesh;
  kind: 'duck' | 'snowflake' | 'star';
  points: number;
  tickets: number;
  row: number;
  baseX: number;
  baseY: number;
  speed: number;
  phase: number;
  alive: boolean;
  respawnTimer: number;
  tiltAngle: number;
}

interface GlassBottle {
  mesh: THREE.Group;
  hitMesh: THREE.Mesh;
  localPos: THREE.Vector3;
  points: number;
  tickets: number;
  ringed: boolean;
  wobble: number;
}

interface ThrownRing {
  mesh: THREE.Mesh;
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  elapsed: number;
  duration: number;
  arcHeight: number;
  landedBottle: GlassBottle | null;
  done: boolean;
  stayTimer: number;
}

interface HitSpark {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  active: boolean;
}

// Editorial Craft Palette
const PALETTE = {
  charcoal: '#14171C',
  slate: '#1C2128',
  ivory: '#F4EFE6',
  brass: '#D4A259',
  pine: '#2D5447',
  crimson: '#C24136',
} as const;

const SHOOTING_ROUND_SEC = 45;
const SHOOTING_LB_KEY = 'nilfcon_shooting_leaderboard_v1';
const ARC_SEGMENTS = 24;

interface LeaderboardEntry {
  score: number;
  date: string;
}

function loadShootingLeaderboard(): LeaderboardEntry[] {
  try {
    const raw = window.localStorage.getItem(SHOOTING_LB_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (e): e is LeaderboardEntry =>
          typeof e === 'object' &&
          e !== null &&
          typeof (e as LeaderboardEntry).score === 'number' &&
          Number.isFinite((e as LeaderboardEntry).score) &&
          typeof (e as LeaderboardEntry).date === 'string'
      )
      .sort((a, b) => b.score - a.score)
      .slice(0, 5);
  } catch {
    return [];
  }
}

function saveShootingLeaderboard(entries: LeaderboardEntry[]): void {
  try {
    window.localStorage.setItem(SHOOTING_LB_KEY, JSON.stringify(entries.slice(0, 5)));
  } catch {
    // Ignore storage quota/privacy mode failures cleanly
  }
}

function makeLeaderboardTexture(entries: LeaderboardEntry[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 320;
  c.height = 420;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#2B1F16';
  ctx.fillRect(0, 0, 320, 420);
  ctx.fillStyle = PALETTE.slate;
  ctx.fillRect(14, 14, 292, 392);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 6;
  ctx.strokeRect(14, 14, 292, 392);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PALETTE.brass;
  ctx.font = 'bold 26px "Georgia", serif';
  ctx.fillText('EN İYİ 5 SKOR', 160, 52);

  ctx.strokeStyle = 'rgba(212, 162, 89, 0.5)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(34, 78);
  ctx.lineTo(286, 78);
  ctx.stroke();

  if (entries.length === 0) {
    ctx.fillStyle = 'rgba(244, 239, 230, 0.68)';
    ctx.font = '600 18px "Segoe UI", sans-serif';
    ctx.fillText('Henüz kayıt yok', 160, 210);
    ctx.font = '16px "Segoe UI", sans-serif';
    ctx.fillText('İlk turu oyna!', 160, 242);
  } else {
    entries.slice(0, 5).forEach((entry, idx) => {
      const y = 122 + idx * 54;
      ctx.fillStyle = idx === 0 ? 'rgba(212, 162, 89, 0.18)' : 'rgba(20, 23, 28, 0.45)';
      ctx.fillRect(28, y - 20, 264, 40);

      ctx.textAlign = 'left';
      ctx.fillStyle = idx === 0 ? '#FFD27A' : PALETTE.brass;
      ctx.font = 'bold 22px "Georgia", serif';
      ctx.fillText(`${idx + 1}.`, 42, y + 1);

      ctx.textAlign = 'center';
      ctx.fillStyle = PALETTE.ivory;
      ctx.font = 'bold 24px "Segoe UI", sans-serif';
      ctx.fillText(`${entry.score} p`, 160, y + 1);

      ctx.textAlign = 'right';
      ctx.fillStyle = 'rgba(244, 239, 230, 0.62)';
      ctx.font = '14px "Segoe UI", sans-serif';
      ctx.fillText(entry.date, 278, y + 2);
    });
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeStartPadTexture(label: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 80;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = PALETTE.pine;
  ctx.fillRect(0, 0, 256, 80);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 6;
  ctx.strokeRect(4, 4, 248, 72);
  ctx.fillStyle = PALETTE.ivory;
  ctx.font = 'bold 30px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 128, 42);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeBoothSignTexture(title: string, line2: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = PALETTE.charcoal;
  ctx.fillRect(0, 0, 512, 128);
  ctx.strokeStyle = PALETTE.brass;
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, 500, 116);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PALETTE.brass;
  ctx.font = 'bold 34px "Georgia", serif';
  ctx.fillText(title, 256, 46);

  ctx.fillStyle = PALETTE.ivory;
  ctx.font = '600 24px "Segoe UI", sans-serif';
  ctx.fillText(line2, 256, 90);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class Fairground3DManager {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly callbacks: Fairground3DCallbacks;
  private readonly anchors: FairgroundBoothAnchor[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly pointerVec = new THREE.Vector2();

  private readonly geos: THREE.BufferGeometry[] = [];
  private readonly mats: THREE.Material[] = [];

  private readonly shootingGroup = new THREE.Group();
  private readonly ringTossGroup = new THREE.Group();

  private readonly targets: ShootingTarget[] = [];
  private readonly bottles: GlassBottle[] = [];
  private readonly activeRings: ThrownRing[] = [];
  private readonly sparks: HitSpark[] = [];
  private sparkGeo!: THREE.BufferGeometry;

  private shootSignMat!: THREE.MeshStandardMaterial;
  private shootSignTex: THREE.CanvasTexture | null = null;
  private shootLbMat!: THREE.MeshStandardMaterial;
  private shootLbTex: THREE.CanvasTexture | null = null;
  private shootStartHitMesh!: THREE.Mesh;
  private shootStartMat!: THREE.MeshStandardMaterial;
  private shootStartTex: THREE.CanvasTexture | null = null;
  private tossSignMat!: THREE.MeshStandardMaterial;
  private tossSignTex: THREE.CanvasTexture | null = null;

  // Shooting gallery 45-second timed round & persisted leaderboard
  private shootScore = 0;
  private shootTickets = 0;
  private shootStreak = 0;
  private shootRoundState: 'idle' | 'active' | 'ended' = 'idle';
  private shootTimeLeft = SHOOTING_ROUND_SEC;
  private lastShootSecondShown = -1;
  private shootLeaderboard: LeaderboardEntry[] = [];

  // Ring toss state & drag-and-release parabolic preview ribbon
  private tossScore = 0;
  private tossTickets = 0;
  private tossRingCount = 0;
  private isDraggingRing = false;
  private dragStartNdc = new THREE.Vector2();
  private aimEndLocal = new THREE.Vector3(0, 1.08, 0.05);
  private aimArcHeight = 0.88;
  private aimLockedBottle: GlassBottle | null = null;
  private heldRingMesh!: THREE.Mesh;
  private arcRibbonMesh!: THREE.Mesh;
  private arcRibbonGeo!: THREE.BufferGeometry;
  private arcRibbonMat!: THREE.MeshBasicMaterial;
  private aimTargetRing!: THREE.Mesh;
  private aimTargetMat!: THREE.MeshBasicMaterial;
  private activeCamera: THREE.Camera | null = null;
  private boundCanvas: HTMLCanvasElement | null = null;
  private windowListenersAttached = false;
  private readonly tossStartLocal = new THREE.Vector3(0, 1.38, 1.95);

  private activeBooth: FairgroundBoothType | null = null;
  private statusText = '';
  private clockSec = 0;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;

  private readonly bottleHitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.16);
  private readonly hitPoint = new THREE.Vector3();

  constructor(scene: THREE.Scene, callbacks: Fairground3DCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
    this.group.name = 'Fairground3DManager';

    const fc = VENUES.fairground.center; // {62, 0, 60}
    const shootPos = new THREE.Vector3(fc.x - 3.5, fc.y, fc.z); // {58.5, 0, 60}
    const tossPos = new THREE.Vector3(fc.x + 3.5, fc.y, fc.z); // {65.5, 0, 60}

    this.anchors.push(
      {
        id: 'fairground_shooting',
        boothType: 'shooting',
        label: '3D Hedef Atışı',
        subtitle: 'Ördek · Kar Tanesi · Altın Yıldız',
        position: shootPos.clone(),
        standPosition: new THREE.Vector3(shootPos.x, 0, shootPos.z + 2.55),
        rotationY: Math.PI,
        radius: 2.5,
      },
      {
        id: 'fairground_ringtoss',
        boothType: 'ringtoss',
        label: '3D Halka Atma',
        subtitle: 'Pirinç Halka · Cam Şişeler',
        position: tossPos.clone(),
        standPosition: new THREE.Vector3(tossPos.x, 0, tossPos.z + 2.65),
        rotationY: Math.PI,
        radius: 2.5,
      }
    );

    this.sparkGeo = this.trackGeo(new THREE.SphereGeometry(0.045, 6, 5));
    for (let i = 0; i < 36; i++) {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: PALETTE.brass,
          transparent: true,
          opacity: 0,
          depthWrite: false,
        })
      );
      const mesh = new THREE.Mesh(this.sparkGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.sparks.push({ mesh, mat, vel: new THREE.Vector3(), age: 0, life: 0.4, active: false });
    }

    this.shootLeaderboard = loadShootingLeaderboard();
    this.buildShootingBooth(shootPos);
    this.buildRingTossBooth(tossPos);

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

  private awardTickets(amount: number, booth: FairgroundBoothType): void {
    if (amount <= 0) return;
    if (this.callbacks.onTicketsEarned) {
      this.callbacks.onTicketsEarned(amount, booth);
    } else {
      useGameStore.getState().addItem('panayir_bileti', amount);
      useGameStore.getState().showToast(`+${amount} Panayır Bileti kazandın!`);
    }
  }

  private spawnBurst(worldPos: THREE.Vector3, colorHex: string, count = 8): void {
    let spawned = 0;
    for (const s of this.sparks) {
      if (s.active) continue;
      s.active = true;
      s.age = 0;
      s.life = 0.35 + Math.random() * 0.25;
      s.mesh.position.copy(worldPos);
      s.mesh.visible = true;
      s.mesh.scale.setScalar(1);
      s.mat.color.set(colorHex);
      s.mat.opacity = 1;
      s.vel.set(
        (Math.random() - 0.5) * 3.8,
        1.2 + Math.random() * 2.6,
        (Math.random() - 0.5) * 3.0
      );
      spawned++;
      if (spawned >= count) break;
    }
  }

  // ─── 1. 3D HEDEF ATIŞI TEZGAHI (58.5, 0, 60) ─────────────────────────────
  private buildShootingBooth(pos: THREE.Vector3): void {
    this.shootingGroup.name = 'Booth3D_Shooting';
    this.shootingGroup.position.copy(pos);

    const woodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1.5));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5));
    const awningMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 2.4, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.25 })
    );
    const duckMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#E2AC3E', roughness: 0.38, metalness: 0.08 })
    );
    const beakMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.crimson, roughness: 0.42 })
    );
    const snowMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: PALETTE.ivory, roughness: 0.3, metalness: 0.1 })
    );
    const starMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#FFD27A',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.65,
        metalness: 0.72,
        roughness: 0.22,
      })
    );

    // Wooden shooting counter & booth backdrop
    const counter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 0.96, 0.95)), woodMat);
    counter.position.set(0, 0.48, 0.88);
    counter.castShadow = true;
    counter.receiveShadow = true;
    this.shootingGroup.add(counter);

    const counterTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.56, 0.08, 1.08)), darkWoodMat);
    counterTop.position.set(0, 0.98, 0.88);
    this.shootingGroup.add(counterTop);

    const backdrop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 2.75, 0.22)), darkWoodMat);
    backdrop.position.set(0, 1.38, -0.78);
    backdrop.receiveShadow = true;
    this.shootingGroup.add(backdrop);

    // Side posts & striped awning
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 2.8, 0.16));
    for (const sx of [-1.62, 1.62]) {
      const p = new THREE.Mesh(postGeo, darkWoodMat);
      p.position.set(sx, 1.4, 0.92);
      p.castShadow = true;
      this.shootingGroup.add(p);
    }
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.7, 0.14, 2.2)), awningMat);
    awning.position.set(0, 2.78, 0.15);
    awning.rotation.x = 0.22;
    this.shootingGroup.add(awning);

    // Two horizontal target gallery rails
    const railGeo = this.trackGeo(new THREE.BoxGeometry(3.12, 0.12, 0.16));
    const railLow = new THREE.Mesh(railGeo, brassMat);
    railLow.position.set(0, 1.18, -0.45);
    const railHigh = new THREE.Mesh(railGeo, brassMat);
    railHigh.position.set(0, 1.72, -0.58);
    this.shootingGroup.add(railLow, railHigh);

    // Score marquee header
    this.shootSignTex = makeBoothSignTexture('HEDEF ATIŞI', `45 SN · EN İYİ: ${this.shootLeaderboard[0]?.score ?? 0}`);
    this.shootSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.shootSignTex,
        emissiveMap: this.shootSignTex,
        emissive: new THREE.Color('#FFF2D4'),
        emissiveIntensity: 0.45,
        roughness: 0.35,
      })
    );
    // Mount marquee header cleanly on FRONT awning fascia so awning never blocks it!
    const signBoard = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.6, 0.62, 0.1)),
      [darkWoodMat, darkWoodMat, darkWoodMat, darkWoodMat, this.shootSignMat, darkWoodMat]
    );
    signBoard.position.set(0, 2.92, 1.26);
    this.shootingGroup.add(signBoard);

    // 3D Wooden Leaderboard board mounted prominently on the booth's right side
    this.shootLbTex = makeLeaderboardTexture(this.shootLeaderboard);
    this.shootLbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.shootLbTex,
        emissiveMap: this.shootLbTex,
        emissive: new THREE.Color('#F4EFE6'),
        emissiveIntensity: 0.22,
        roughness: 0.45,
      })
    );
    const lbFrame = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.96, 1.24, 0.08)),
      [darkWoodMat, darkWoodMat, darkWoodMat, darkWoodMat, this.shootLbMat, darkWoodMat]
    );
    lbFrame.position.set(1.92, 1.66, 0.48);
    lbFrame.rotation.y = -0.42;
    lbFrame.castShadow = true;
    this.shootingGroup.add(lbFrame);

    // Clickable brass "BAŞLA" pad on the shooting counter edge
    this.shootStartTex = makeStartPadTexture('BAŞLA · 45s');
    this.shootStartMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.shootStartTex,
        emissiveMap: this.shootStartTex,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.45,
        roughness: 0.3,
      })
    );
    const startPad = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.56, 0.06, 0.22)),
      brassMat
    );
    startPad.position.set(-1.18, 1.03, 1.18);
    this.shootingGroup.add(startPad);
    const startTop = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(0.52, 0.18)),
      this.shootStartMat
    );
    startTop.rotation.x = -Math.PI / 2;
    startTop.position.set(-1.18, 1.062, 1.18);
    this.shootingGroup.add(startTop);
    this.shootStartHitMesh = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(0.68, 0.22, 0.34)),
      this.trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }))
    );
    this.shootStartHitMesh.position.set(-1.18, 1.1, 1.18);
    this.shootingGroup.add(this.shootStartHitMesh);

    // Animated moving targets: faster, skill-based ducks (row 0), snowflakes (row 1), golden NilfCon stars (bonus!)
    const configs: Array<{ kind: 'duck' | 'snowflake' | 'star'; row: number; baseX: number; speed: number; phase: number; pts: number; tickets: number }> = [
      { kind: 'duck', row: 0, baseX: -1.05, speed: 1.75, phase: 0, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: -0.35, speed: -1.85, phase: 1.4, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: 0.35, speed: 1.8, phase: 2.8, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: 1.05, speed: -1.9, phase: 4.2, pts: 10, tickets: 1 },
      { kind: 'snowflake', row: 1, baseX: -0.88, speed: -2.35, phase: 0.5, pts: 20, tickets: 2 },
      { kind: 'star', row: 1, baseX: 0.0, speed: 2.85, phase: 2.1, pts: 40, tickets: 4 },
      { kind: 'snowflake', row: 1, baseX: 0.88, speed: -2.25, phase: 3.7, pts: 20, tickets: 2 },
    ];

    const hitSphereGeo = this.trackGeo(new THREE.SphereGeometry(0.155, 10, 8));
    const hitSphereMat = this.trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));

    for (const cfg of configs) {
      const g = new THREE.Group();
      const baseY = cfg.row === 0 ? 1.40 : 2.02;
      const z = cfg.row === 0 ? -0.45 : -0.58;
      g.position.set(cfg.baseX, baseY, z);

      if (cfg.kind === 'duck') {
        const body = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.1)), duckMat);
        body.castShadow = true;
        g.add(body);
        const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.095, 10, 8)), duckMat);
        head.position.set(0.11, 0.12, 0);
        g.add(head);
        const beak = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.04, 0.09, 6)), beakMat);
        beak.rotation.z = -Math.PI / 2;
        beak.position.set(0.22, 0.12, 0);
        g.add(beak);
      } else if (cfg.kind === 'snowflake') {
        for (let arm = 0; arm < 3; arm++) {
          const bar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.055, 0.05)), snowMat);
          bar.rotation.z = (arm * Math.PI) / 3;
          g.add(bar);
        }
        const core = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.08, 0.07, 10)), beakMat);
        core.rotation.x = Math.PI / 2;
        g.add(core);
      } else {
        // Golden NilfCon Star
        const d1 = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.18, 0)), starMat);
        d1.scale.set(1, 1, 0.35);
        g.add(d1);
        const ring = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.2, 0.025, 6, 16)), brassMat);
        g.add(ring);
      }

      const hitMesh = new THREE.Mesh(hitSphereGeo, hitSphereMat);
      g.add(hitMesh);

      this.shootingGroup.add(g);
      this.targets.push({
        mesh: g,
        hitMesh,
        kind: cfg.kind,
        points: cfg.pts,
        tickets: cfg.tickets,
        row: cfg.row,
        baseX: cfg.baseX,
        baseY,
        speed: cfg.speed,
        phase: cfg.phase,
        alive: true,
        respawnTimer: 0,
        tiltAngle: 0,
      });
    }

    this.group.add(this.shootingGroup);
  }

  // ─── 2. 3D HALKA ATMA TEZGAHI (65.5, 0, 60) ──────────────────────────────
  private buildRingTossBooth(pos: THREE.Vector3): void {
    this.ringTossGroup.name = 'Booth3D_RingToss';
    this.ringTossGroup.position.copy(pos);

    const woodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1.5));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5));
    const awningMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 2.4, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.22 })
    );

    // Fairground booth counter deck
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.3, 0.96, 1.95)), woodMat);
    base.position.set(0, 0.48, 0.05);
    base.castShadow = true;
    base.receiveShadow = true;
    this.ringTossGroup.add(base);

    const tableTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.45, 0.07, 2.08)), darkWoodMat);
    tableTop.position.set(0, 0.99, 0.05);
    tableTop.receiveShadow = true;
    this.ringTossGroup.add(tableTop);

    // Corner posts & awning
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 2.75, 0.16));
    for (const sx of [-1.58, 1.58]) {
      for (const sz of [-0.88, 0.95]) {
        const p = new THREE.Mesh(postGeo, darkWoodMat);
        p.position.set(sx, 1.38, sz);
        this.ringTossGroup.add(p);
      }
    }
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.6, 0.14, 2.3)), awningMat);
    awning.position.set(0, 2.78, 0.05);
    awning.rotation.x = 0.18;
    this.ringTossGroup.add(awning);

    // Marquee sign
    this.tossSignTex = makeBoothSignTexture('HALKA ATMA', 'PUAN: 0 · BİLET: 0');
    this.tossSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.tossSignTex,
        emissiveMap: this.tossSignTex,
        emissive: new THREE.Color('#FFF2D4'),
        emissiveIntensity: 0.45,
        roughness: 0.35,
      })
    );
    // Mount Ring Toss marquee cleanly on FRONT awning fascia so awning never blocks it!
    const signBoard = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.55, 0.62, 0.1)),
      [darkWoodMat, darkWoodMat, darkWoodMat, darkWoodMat, this.tossSignMat, darkWoodMat]
    );
    signBoard.position.set(0, 2.92, 1.24);
    this.ringTossGroup.add(signBoard);

    // Grid of 3 x 4 glowing glass bottles on counter
    const bottleColors: Array<{ color: string; emissive: string; pts: number; tickets: number }> = [
      { color: '#2D5447', emissive: '#224438', pts: 15, tickets: 1 },
      { color: '#C24136', emissive: '#6E221C', pts: 25, tickets: 2 },
      { color: '#D4A259', emissive: '#8A6326', pts: 40, tickets: 4 },
    ];
    const bodyGeo = this.trackGeo(new THREE.CylinderGeometry(0.088, 0.105, 0.28, 12));
    const neckGeo = this.trackGeo(new THREE.CylinderGeometry(0.036, 0.072, 0.18, 12));
    const lipGeo = this.trackGeo(new THREE.TorusGeometry(0.038, 0.009, 6, 12));
    const hitGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.18, 0.56, 10));
    const hitMat = this.trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));

    for (let row = 0; row < 3; row++) {
      const cfg = bottleColors[row];
      const bMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: cfg.color,
          emissive: new THREE.Color(cfg.emissive),
          emissiveIntensity: 0.45,
          transparent: true,
          opacity: 0.86,
          roughness: 0.16,
          metalness: 0.15,
        })
      );
      for (let col = 0; col < 4; col++) {
        const bx = (col - 1.5) * 0.62;
        const bz = 0.45 - row * 0.48;
        const bg = new THREE.Group();
        bg.position.set(bx, 1.025, bz);

        const bBody = new THREE.Mesh(bodyGeo, bMat);
        bBody.position.y = 0.14;
        bBody.castShadow = true;
        bg.add(bBody);

        const bNeck = new THREE.Mesh(neckGeo, bMat);
        bNeck.position.y = 0.35;
        bg.add(bNeck);

        const bLip = new THREE.Mesh(lipGeo, brassMat);
        bLip.rotation.x = Math.PI / 2;
        bLip.position.y = 0.44;
        bg.add(bLip);

        const hitMesh = new THREE.Mesh(hitGeo, hitMat);
        hitMesh.position.y = 0.25;
        bg.add(hitMesh);

        this.ringTossGroup.add(bg);
        this.bottles.push({
          mesh: bg,
          hitMesh,
          localPos: new THREE.Vector3(bx, 1.025, bz),
          points: cfg.pts,
          tickets: cfg.tickets,
          ringed: false,
          wobble: 0,
        });
      }
    }

    // Decorative stack of brass rings resting near front edge
    const decRingGeo = this.trackGeo(new THREE.TorusGeometry(0.115, 0.018, 8, 20));
    decRingGeo.rotateX(Math.PI / 2);
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(decRingGeo, brassMat);
      r.position.set(-1.15, 1.045 + i * 0.032, 0.85);
      this.ringTossGroup.add(r);
    }

    // Held brass ring preview shown while dragging to aim
    this.heldRingMesh = new THREE.Mesh(decRingGeo, brassMat);
    this.heldRingMesh.position.copy(this.tossStartLocal);
    this.heldRingMesh.visible = false;
    this.ringTossGroup.add(this.heldRingMesh);

    // Live 3D parabolic arc preview ribbon aiming straight at the glass bottles
    const posArr = new Float32Array((ARC_SEGMENTS + 1) * 2 * 3);
    const indices: number[] = [];
    for (let i = 0; i < ARC_SEGMENTS; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    this.arcRibbonGeo = this.trackGeo(new THREE.BufferGeometry());
    this.arcRibbonGeo.setAttribute('position', new THREE.BufferAttribute(posArr, 3));
    this.arcRibbonGeo.setIndex(indices);
    this.arcRibbonMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: PALETTE.brass,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.arcRibbonMesh = new THREE.Mesh(this.arcRibbonGeo, this.arcRibbonMat);
    this.arcRibbonMesh.visible = false;
    this.arcRibbonMesh.frustumCulled = false;
    this.ringTossGroup.add(this.arcRibbonMesh);

    // Glowing landing target indicator ring on counter
    this.aimTargetMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#FFD27A',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimTargetRing = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(0.11, 0.16, 28)),
      this.aimTargetMat
    );
    this.aimTargetRing.rotation.x = -Math.PI / 2;
    this.aimTargetRing.visible = false;
    this.ringTossGroup.add(this.aimTargetRing);

    this.group.add(this.ringTossGroup);
  }

  // ─── PUBLIC API ──────────────────────────────────────────────────────────

  public getBoothAnchors(): FairgroundBoothAnchor[] {
    return this.anchors.map((a) => ({
      ...a,
      position: a.position.clone(),
      standPosition: a.standPosition.clone(),
    }));
  }

  // Window pointer listeners so drag-and-release Ring Toss works seamlessly even without WorldOrchestrator forwarding move/up
  private readonly onWindowPointerMove = (e: PointerEvent): void => {
    if (this.activeBooth !== 'ringtoss' || !this.isDraggingRing || !this.activeCamera) return;
    const ndc = this.eventToNdc(e);
    this.handlePointerMove(ndc.x, ndc.y, this.activeCamera);
  };

  private readonly onWindowPointerUp = (e: PointerEvent): void => {
    if (this.activeBooth !== 'ringtoss' || !this.isDraggingRing || !this.activeCamera) return;
    const ndc = this.eventToNdc(e);
    this.handlePointerUp(ndc.x, ndc.y, this.activeCamera);
  };

  private eventToNdc(e: PointerEvent): { x: number; y: number } {
    const rect = this.boundCanvas?.getBoundingClientRect();
    const w = rect ? Math.max(1, rect.width) : Math.max(1, window.innerWidth);
    const h = rect ? Math.max(1, rect.height) : Math.max(1, window.innerHeight);
    const left = rect ? rect.left : 0;
    const top = rect ? rect.top : 0;
    return {
      x: ((e.clientX - left) / w) * 2 - 1,
      y: -((e.clientY - top) / h) * 2 + 1,
    };
  }

  // Window listeners kept as no-op fallback only; WorldOrchestrator already forwards pointermove/up cleanly
  private attachWindowListeners(): void {
    // Intentionally disabled to prevent double pointermove/pointerup raycasting with WorldOrchestrator
  }

  private detachWindowListeners(): void {
    if (!this.windowListenersAttached) return;
    window.removeEventListener('pointermove', this.onWindowPointerMove);
    window.removeEventListener('pointerup', this.onWindowPointerUp);
    this.windowListenersAttached = false;
    this.boundCanvas = null;
  }

  public enterBooth(boothType: FairgroundBoothType): void {
    this.activeBooth = boothType;
    this.camInitialized = false;
    this.isDraggingRing = false;
    this.hideAimPreview();

    if (boothType === 'shooting') {
      this.detachWindowListeners();
      this.refreshBoothSign('shooting');
      this.refreshLeaderboardTexture();
      const best = this.shootLeaderboard[0]?.score ?? 0;
      if (this.shootRoundState === 'active') {
        this.setStatus(
          `Hedef Atışı · ${Math.ceil(this.shootTimeLeft)}s · Puan: ${this.shootScore} · Seri: ${this.shootStreak}`
        );
      } else {
        this.setStatus(
          `Hedef Atışı · 45 sn tur! BAŞLA'ya tıkla veya ilk hedefi vur · Rekor: ${best}`
        );
      }
    } else {
      this.attachWindowListeners();
      this.setStatus(
        `Halka Atma · Basılı tut → sürükleyerek nişan al → bırakıp fırlat! Puan: ${this.tossScore} · Bilet: ${this.tossTickets}`
      );
    }
  }

  public leaveBooth(): void {
    this.detachWindowListeners();
    this.isDraggingRing = false;
    this.hideAimPreview();
    this.activeBooth = null;
    this.camInitialized = false;
    this.setStatus('');
  }

  public isActive(): boolean {
    return this.activeBooth !== null;
  }

  public getStatusText(): string {
    return this.statusText;
  }

  private setStatus(text: string): void {
    this.statusText = text;
    this.callbacks.onStatusChange?.(text);
  }

  public startShootingRoundFromUI(): void {
    if (this.activeBooth !== 'shooting') return;
    this.startShootingRound();
  }

  private lastRingScoreSec = -10;

  private startShootingRound(): void {
    this.shootScore = 0;
    this.shootTickets = 0;
    this.shootStreak = 0;
    this.shootTimeLeft = SHOOTING_ROUND_SEC;
    this.lastShootSecondShown = SHOOTING_ROUND_SEC;
    this.shootRoundState = 'active';
    for (const t of this.targets) {
      t.alive = true;
      t.respawnTimer = 0;
      t.tiltAngle = 0;
    }
    this.refreshBoothSign('shooting');
    this.setStatus(`Hedef Atışı · ${SHOOTING_ROUND_SEC}s · Puan: 0 · Seri: 0`);
  }

  private finishShootingRound(): void {
    this.shootRoundState = 'ended';
    this.shootTimeLeft = 0;
    const now = new Date();
    const dd = String(now.getDate()).padStart(2, '0');
    const mm = String(now.getMonth() + 1).padStart(2, '0');
    if (this.shootScore > 0) {
      this.shootLeaderboard.push({ score: this.shootScore, date: `${dd}.${mm}` });
      this.shootLeaderboard.sort((a, b) => b.score - a.score);
      this.shootLeaderboard = this.shootLeaderboard.slice(0, 5);
      saveShootingLeaderboard(this.shootLeaderboard);
      this.refreshLeaderboardTexture();
    }
    const best = this.shootLeaderboard[0]?.score ?? this.shootScore;
    this.refreshBoothSign('shooting');
    this.setStatus(
      `Süre Doldu! Skor: ${this.shootScore} · Bilet: ${this.shootTickets} · En İyi: ${best} (BAŞLA ile tekrar!)`
    );
  }

  private refreshLeaderboardTexture(): void {
    if (!this.shootLbMat) return;
    const next = makeLeaderboardTexture(this.shootLeaderboard);
    this.shootLbMat.map = next;
    this.shootLbMat.emissiveMap = next;
    this.shootLbMat.needsUpdate = true;
    this.shootLbTex?.dispose();
    this.shootLbTex = next;
  }

  private refreshBoothSign(booth: FairgroundBoothType): void {
    if (booth === 'shooting') {
      const sec = Math.max(0, Math.ceil(this.shootTimeLeft));
      const line2 =
        this.shootRoundState === 'active'
          ? `${sec}s · PUAN: ${this.shootScore} · BİLET: ${this.shootTickets}`
          : this.shootRoundState === 'ended'
            ? `SÜRE BİTTİ · ${this.shootScore} PUAN`
            : `45 SN TUR · REKOR: ${this.shootLeaderboard[0]?.score ?? 0}`;
      const next = makeBoothSignTexture('HEDEF ATIŞI', line2);
      this.shootSignMat.map = next;
      this.shootSignMat.emissiveMap = next;
      this.shootSignMat.needsUpdate = true;
      this.shootSignTex?.dispose();
      this.shootSignTex = next;
    } else {
      const next = makeBoothSignTexture(
        'HALKA ATMA',
        `PUAN: ${this.tossScore} · BİLET: ${this.tossTickets}`
      );
      this.tossSignMat.map = next;
      this.tossSignMat.emissiveMap = next;
      this.tossSignMat.needsUpdate = true;
      this.tossSignTex?.dispose();
      this.tossSignTex = next;
    }
  }

  private hideAimPreview(): void {
    if (this.heldRingMesh) this.heldRingMesh.visible = false;
    if (this.arcRibbonMesh) this.arcRibbonMesh.visible = false;
    if (this.aimTargetRing) this.aimTargetRing.visible = false;
    this.aimLockedBottle = null;
  }

  private lastAimNdc = new THREE.Vector2();

  private updateRingAimFromRay(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    this.lastAimNdc.set(ndcX, ndcY);
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    // Pure skill-based projection onto the counter plane + subtle live hand sway (NO easy auto-magnet!)
    if (this.raycaster.ray.intersectPlane(this.bottleHitPlane, this.hitPoint)) {
      const swayX = Math.sin(this.clockSec * 2.85) * 0.072 + Math.sin(this.clockSec * 4.7) * 0.024;
      const swayZ = Math.cos(this.clockSec * 2.25) * 0.058 + Math.cos(this.clockSec * 3.9) * 0.02;
      const lx = THREE.MathUtils.clamp(
        this.hitPoint.x - this.ringTossGroup.position.x + swayX,
        -1.35,
        1.35
      );
      const lz = THREE.MathUtils.clamp(
        this.hitPoint.z - this.ringTossGroup.position.z + swayZ,
        -0.78,
        0.78
      );
      this.aimEndLocal.set(lx, 1.055, lz);
    }

    // Strict bottleneck ring precision check (<= 0.088m center-to-center; zero magnetic snapping!)
    let exactBottle: GlassBottle | null = null;
    let bestDist = 0.088;
    for (const b of this.bottles) {
      const d = Math.hypot(b.localPos.x - this.aimEndLocal.x, b.localPos.z - this.aimEndLocal.z);
      if (d < bestDist) {
        bestDist = d;
        exactBottle = b;
      }
    }
    this.aimLockedBottle = exactBottle;

    // Power/arc lift subtly modulated by drag delta Y
    const dragPull = THREE.MathUtils.clamp((this.dragStartNdc.y - ndcY) * 0.65, -0.18, 0.42);
    const dist = this.tossStartLocal.distanceTo(this.aimEndLocal);
    this.aimArcHeight = THREE.MathUtils.clamp(0.58 + dist * 0.2 + dragPull, 0.54, 1.38);

    this.updateArcPreviewGeometry();
  }

  private updateArcPreviewGeometry(): void {
    const posAttr = this.arcRibbonGeo.getAttribute('position') as THREE.BufferAttribute;
    const halfWidth = 0.036;
    const pt = new THREE.Vector3();
    for (let i = 0; i <= ARC_SEGMENTS; i++) {
      const u = i / ARC_SEGMENTS;
      pt.lerpVectors(this.tossStartLocal, this.aimEndLocal, u);
      pt.y += 4 * this.aimArcHeight * u * (1 - u);
      const vIdx = i * 2;
      const w = halfWidth * (1 - 0.35 * u);
      posAttr.setXYZ(vIdx, pt.x - w, pt.y, pt.z);
      posAttr.setXYZ(vIdx + 1, pt.x + w, pt.y, pt.z);
    }
    posAttr.needsUpdate = true;

    const lockedColor = this.aimLockedBottle ? '#FFD27A' : '#D4A259';
    this.arcRibbonMat.color.set(lockedColor);
    this.arcRibbonMat.opacity = this.aimLockedBottle ? 0.88 : 0.62;
    this.arcRibbonMesh.visible = true;

    this.heldRingMesh.position.copy(this.tossStartLocal);
    this.heldRingMesh.visible = true;

    this.aimTargetRing.position.set(this.aimEndLocal.x, this.aimEndLocal.y + 0.02, this.aimEndLocal.z);
    this.aimTargetMat.color.set(this.aimLockedBottle ? '#52D19C' : '#FFD27A');
    this.aimTargetRing.visible = true;
  }

  public handlePointerDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (!this.activeBooth) return false;
    this.activeCamera = camera;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    if (this.activeBooth === 'shooting') {
      // Check clickable BAŞLA · 45s brass button
      const startHits = this.raycaster.intersectObject(this.shootStartHitMesh, false);
      if (startHits.length > 0) {
        this.startShootingRound();
        return true;
      }

      const activeHitMeshes = this.targets.filter((t) => t.alive).map((t) => t.hitMesh);
      const hits = this.raycaster.intersectObjects(activeHitMeshes, false);
      if (hits.length === 0) {
        this.shootStreak = 0;
        if (this.shootRoundState === 'active') {
          this.setStatus(
            `Iska! Seri sıfırlandı · ${Math.ceil(this.shootTimeLeft)}s · Puan: ${this.shootScore}`
          );
        }
        return false;
      }
      const target = this.targets.find((t) => t.hitMesh === hits[0].object);
      if (!target || !target.alive) return false;

      // Auto-start 45s timed round on first target hit!
      if (this.shootRoundState !== 'active') {
        this.startShootingRound();
      }

      target.alive = false;
      target.respawnTimer = target.kind === 'star' ? 3.8 : 1.85;
      this.shootStreak += 1;
      const bonus = this.shootStreak >= 3 ? 1 : 0;
      const earnedTickets = target.tickets + bonus;
      this.shootScore += target.points;
      this.shootTickets += earnedTickets;

      const worldPos = new THREE.Vector3();
      target.mesh.getWorldPosition(worldPos);
      this.spawnBurst(worldPos, target.kind === 'star' ? '#FFD27A' : PALETTE.brass, 10);
      this.awardTickets(earnedTickets, 'shooting');
      this.refreshBoothSign('shooting');
      this.setStatus(
        `İsabet! +${target.points}p · ${Math.ceil(this.shootTimeLeft)}s · Puan: ${this.shootScore} · Seri: ${this.shootStreak}`
      );
      return true;
    }

    // Ring Toss: start tactile hold -> drag to aim/power -> release to toss!
    this.isDraggingRing = true;
    this.dragStartNdc.set(ndcX, ndcY);
    this.updateRingAimFromRay(ndcX, ndcY, camera);
    this.setStatus('Sallantıyı dengele, şişe ağzına tam hizalayıp bırak!');
    return true;
  }

  public handlePointerMove(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (this.activeBooth !== 'ringtoss' || !this.isDraggingRing) return;
    this.activeCamera = camera;
    this.updateRingAimFromRay(ndcX, ndcY, camera);
  }

  public handlePointerUp(ndcX: number, ndcY: number, camera: THREE.Camera): void {
    if (this.activeBooth !== 'ringtoss' || !this.isDraggingRing) return;
    this.activeCamera = camera;
    this.updateRingAimFromRay(ndcX, ndcY, camera);
    this.isDraggingRing = false;

    // Slight realistic release scatter (±2.2cm) so scoring requires genuinely accurate timing
    const scatterX = (Math.random() - 0.5) * 0.044;
    const scatterZ = (Math.random() - 0.5) * 0.044;
    const endLocal = new THREE.Vector3(
      THREE.MathUtils.clamp(this.aimEndLocal.x + scatterX, -1.35, 1.35),
      1.055,
      THREE.MathUtils.clamp(this.aimEndLocal.z + scatterZ, -0.78, 0.78)
    );
    const arcHeight = this.aimArcHeight;
    this.hideAimPreview();

    let landedBottle: GlassBottle | null = null;
    let bestDist = 0.088;
    for (const b of this.bottles) {
      const d = Math.hypot(b.localPos.x - endLocal.x, b.localPos.z - endLocal.z);
      if (d < bestDist) {
        bestDist = d;
        landedBottle = b;
      }
    }

    if (landedBottle) {
      this.spawnRingToss(
        new THREE.Vector3(landedBottle.localPos.x, 1.15, landedBottle.localPos.z),
        landedBottle,
        arcHeight
      );
    } else {
      // Near miss wobbles the grazed bottle neck for tactile feedback
      for (const b of this.bottles) {
        const d = Math.hypot(b.localPos.x - endLocal.x, b.localPos.z - endLocal.z);
        if (d <= 0.175) {
          b.wobble = 0.65;
          break;
        }
      }
      this.spawnRingToss(endLocal, null, arcHeight);
    }
  }

  private sharedRingGeo: THREE.BufferGeometry | null = null;
  private sharedRingMat: THREE.MeshStandardMaterial | null = null;

  private spawnRingToss(endLocal: THREE.Vector3, landedBottle: GlassBottle | null, arcHeight = 0.92): void {
    if (!this.sharedRingGeo) {
      const geo = this.trackGeo(new THREE.TorusGeometry(0.115, 0.018, 8, 20));
      geo.rotateX(Math.PI / 2);
      this.sharedRingGeo = geo;
    }
    if (!this.sharedRingMat) {
      this.sharedRingMat = this.trackMat(
        PBRTextureFactory.createMaterial('brass', 1, 1, {
          metalness: 0.9,
          roughness: 0.2,
          color: '#E5BE7E',
        })
      );
    }
    const mesh = new THREE.Mesh(this.sharedRingGeo, this.sharedRingMat);
    const startLocal = this.tossStartLocal.clone();
    mesh.position.copy(startLocal);
    mesh.castShadow = false;
    this.ringTossGroup.add(mesh);

    this.activeRings.push({
      mesh,
      startPos: startLocal,
      endPos: endLocal.clone(),
      elapsed: 0,
      duration: 0.56,
      arcHeight,
      landedBottle,
      done: false,
      stayTimer: landedBottle ? 4.5 : 1.6,
    });
  }

  public update(dtRaw: number, camera?: THREE.Camera): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.clockSec += dt;
    if (camera) this.activeCamera = camera;

    // 45-second timed shooting gallery countdown
    if (this.shootRoundState === 'active') {
      this.shootTimeLeft = Math.max(0, this.shootTimeLeft - dt);
      const secNow = Math.ceil(this.shootTimeLeft);
      if (this.shootTimeLeft <= 0) {
        this.finishShootingRound();
      } else if (secNow !== this.lastShootSecondShown) {
        this.lastShootSecondShown = secNow;
        this.refreshBoothSign('shooting');
        if (this.activeBooth === 'shooting') {
          this.setStatus(
            `Hedef Atışı · ${secNow}s · Puan: ${this.shootScore} · Seri: ${this.shootStreak}`
          );
        }
      }
    }

    // Gentle pulse on BAŞLA pad when idle/ended
    if (this.shootStartMat) {
      this.shootStartMat.emissiveIntensity =
        this.shootRoundState === 'active' ? 0.18 : 0.45 + 0.35 * Math.sin(this.clockSec * 4.5);
    }

    // Continuously update live hand-sway aim preview while dragging Ring Toss
    if (this.activeBooth === 'ringtoss' && this.isDraggingRing && this.activeCamera) {
      this.updateRingAimFromRay(this.lastAimNdc.x, this.lastAimNdc.y, this.activeCamera);
    }
    if (this.isDraggingRing && this.aimTargetRing?.visible) {
      const s = 1 + 0.12 * Math.sin(this.clockSec * 9);
      this.aimTargetRing.scale.setScalar(s);
    }

    // Update animated shooting gallery targets (clean non-overlapping travel lanes & rail-safe bobbing)
    for (const t of this.targets) {
      if (t.alive) {
        const travel = t.row === 0 ? 0.21 : 0.28;
        t.mesh.position.x = THREE.MathUtils.clamp(
          t.baseX + Math.sin(this.clockSec * t.speed + t.phase) * travel,
          -1.42,
          1.42
        );
        t.mesh.position.y =
          t.row === 1
            ? t.baseY + Math.sin(this.clockSec * 2.8 + t.phase) * 0.055
            : t.baseY;
        t.tiltAngle = THREE.MathUtils.lerp(t.tiltAngle, 0, Math.min(1, dt * 10));
        t.mesh.rotation.x = t.tiltAngle;
      } else {
        t.respawnTimer -= dt;
        t.tiltAngle = THREE.MathUtils.lerp(t.tiltAngle, Math.PI / 2, Math.min(1, dt * 14));
        t.mesh.rotation.x = t.tiltAngle;
        if (t.respawnTimer <= 0) {
          t.alive = true;
        }
      }
    }

    // Update bottle wobble after near-miss clinks
    for (const b of this.bottles) {
      if (b.wobble > 0) {
        b.wobble = Math.max(0, b.wobble - dt * 1.8);
        b.mesh.rotation.z = Math.sin(this.clockSec * 36) * 0.14 * b.wobble;
      } else {
        b.mesh.rotation.z = 0;
      }
    }

    // Update parabolic tossed brass rings
    for (let i = this.activeRings.length - 1; i >= 0; i--) {
      const r = this.activeRings[i];
      if (!r.done) {
        r.elapsed += dt;
        const u = Math.min(1, r.elapsed / r.duration);
        r.mesh.position.lerpVectors(r.startPos, r.endPos, u);
        r.mesh.position.y += 4 * r.arcHeight * u * (1 - u);
        r.mesh.rotation.x = (1 - u) * Math.PI * 1.4;
        if (u >= 1) {
          r.done = true;
          r.mesh.rotation.x = 0;
          if (r.landedBottle) {
            this.lastRingScoreSec = this.clockSec;
            this.tossRingCount += 1;
            this.tossScore += r.landedBottle.points;
            this.tossTickets += r.landedBottle.tickets;
            r.landedBottle.wobble = 0.45;
            const wp = new THREE.Vector3();
            r.landedBottle.mesh.getWorldPosition(wp);
            wp.y += 0.35;
            this.spawnBurst(wp, '#FFD27A', 10);
            this.awardTickets(r.landedBottle.tickets, 'ringtoss');
            this.refreshBoothSign('ringtoss');
            this.setStatus(
              `Halka Geçti! +${r.landedBottle.points}p · Puan: ${this.tossScore} · Bilet: ${this.tossTickets}`
            );
          } else if (this.clockSec - this.lastRingScoreSec > 1.2) {
            this.setStatus(
              `Iska! Tekrar dene · Puan: ${this.tossScore} · Bilet: ${this.tossTickets}`
            );
          }
        }
      } else {
        r.stayTimer -= dt;
        if (r.stayTimer <= 0) {
          this.ringTossGroup.remove(r.mesh);
          this.activeRings.splice(i, 1);
        }
      }
    }

    // Update spark particles
    for (const s of this.sparks) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.life) {
        s.active = false;
        s.mesh.visible = false;
        continue;
      }
      const k = s.age / s.life;
      s.vel.y -= 7.8 * dt;
      s.mesh.position.addScaledVector(s.vel, dt);
      s.mesh.scale.setScalar(1 - k * 0.7);
      s.mat.opacity = 1 - k;
    }

    if (!this.activeBooth || !camera) return;

    const targetPos = new THREE.Vector3();
    const targetLook = new THREE.Vector3();
    if (this.activeBooth === 'shooting') {
      const p = this.shootingGroup.position;
      targetPos.set(p.x + 0.36, p.y + 1.68, p.z + 3.24);
      targetLook.set(p.x + 0.32, p.y + 1.56, p.z - 0.35);
    } else {
      const p = this.ringTossGroup.position;
      targetPos.set(p.x, p.y + 2.08, p.z + 2.85);
      targetLook.set(p.x, p.y + 1.15, p.z - 0.12);
    }

    if (!this.camInitialized) {
      this.camPos.copy(targetPos);
      this.camLook.copy(targetLook);
      this.camInitialized = true;
    } else {
      const alpha = Math.min(1, dt * 6.5);
      this.camPos.lerp(targetPos, alpha);
      this.camLook.lerp(targetLook, alpha);
    }

    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
  }

  public dispose(): void {
    this.detachWindowListeners();
    this.shootSignTex?.dispose();
    this.shootLbTex?.dispose();
    this.shootStartTex?.dispose();
    this.tossSignTex?.dispose();
    for (const r of this.activeRings) {
      this.ringTossGroup.remove(r.mesh);
    }
    this.activeRings.length = 0;
    for (const g of this.geos) g.dispose();
    for (const m of this.mats) m.dispose();
    this.group.parent?.remove(this.group);
  }
}
