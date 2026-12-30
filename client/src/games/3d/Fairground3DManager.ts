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
  private tossSignMat!: THREE.MeshStandardMaterial;
  private tossSignTex: THREE.CanvasTexture | null = null;

  private shootScore = 0;
  private shootTickets = 0;
  private shootStreak = 0;
  private tossScore = 0;
  private tossTickets = 0;
  private tossRingCount = 0;

  private activeBooth: FairgroundBoothType | null = null;
  private statusText = '';
  private clockSec = 0;

  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;

  private readonly bottleHitPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -1.08);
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
    this.shootSignTex = makeBoothSignTexture('HEDEF ATIŞI', 'PUAN: 0 · BİLET: 0');
    this.shootSignMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.shootSignTex,
        emissiveMap: this.shootSignTex,
        emissive: new THREE.Color('#FFF2D4'),
        emissiveIntensity: 0.45,
        roughness: 0.35,
      })
    );
    const signBoard = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.6, 0.62, 0.1)),
      [darkWoodMat, darkWoodMat, darkWoodMat, darkWoodMat, this.shootSignMat, darkWoodMat]
    );
    signBoard.position.set(0, 2.48, -0.62);
    this.shootingGroup.add(signBoard);

    // Animated moving targets: ducks (row 0), snowflakes (row 1), golden NilfCon stars (bonus!)
    const configs: Array<{ kind: 'duck' | 'snowflake' | 'star'; row: number; baseX: number; speed: number; phase: number; pts: number; tickets: number }> = [
      { kind: 'duck', row: 0, baseX: -1.1, speed: 1.05, phase: 0, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: -0.35, speed: 1.05, phase: 1.4, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: 0.4, speed: 1.05, phase: 2.8, pts: 10, tickets: 1 },
      { kind: 'duck', row: 0, baseX: 1.1, speed: 1.05, phase: 4.2, pts: 10, tickets: 1 },
      { kind: 'snowflake', row: 1, baseX: -0.95, speed: -1.35, phase: 0.5, pts: 20, tickets: 2 },
      { kind: 'star', row: 1, baseX: 0.0, speed: 1.65, phase: 2.1, pts: 40, tickets: 4 },
      { kind: 'snowflake', row: 1, baseX: 0.95, speed: -1.35, phase: 3.7, pts: 20, tickets: 2 },
    ];

    const hitSphereGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8));
    const hitSphereMat = this.trackMat(new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false }));

    for (const cfg of configs) {
      const g = new THREE.Group();
      const baseY = cfg.row === 0 ? 1.38 : 1.92;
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
    const signBoard = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.55, 0.62, 0.1)),
      [darkWoodMat, darkWoodMat, darkWoodMat, darkWoodMat, this.tossSignMat, darkWoodMat]
    );
    signBoard.position.set(0, 2.42, -0.82);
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

  public enterBooth(boothType: FairgroundBoothType): void {
    this.activeBooth = boothType;
    this.camInitialized = false;
    this.setStatus(
      boothType === 'shooting'
        ? `Hedef Atışı · Hareketli hedeflere tıkla! Puan: ${this.shootScore} · Bilet: ${this.shootTickets}`
        : `Halka Atma · Cam şişelere tıklayarak pirinç halka fırlat! Puan: ${this.tossScore} · Bilet: ${this.tossTickets}`
    );
  }

  public leaveBooth(): void {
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

  private refreshBoothSign(booth: FairgroundBoothType): void {
    if (booth === 'shooting') {
      const next = makeBoothSignTexture(
        'HEDEF ATIŞI',
        `PUAN: ${this.shootScore} · BİLET: ${this.shootTickets}`
      );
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

  public handlePointerDown(ndcX: number, ndcY: number, camera: THREE.Camera): boolean {
    if (!this.activeBooth) return false;
    this.pointerVec.set(ndcX, ndcY);
    this.raycaster.setFromCamera(this.pointerVec, camera);

    if (this.activeBooth === 'shooting') {
      const activeHitMeshes = this.targets.filter((t) => t.alive).map((t) => t.hitMesh);
      const hits = this.raycaster.intersectObjects(activeHitMeshes, false);
      if (hits.length === 0) {
        this.shootStreak = 0;
        return false;
      }
      const target = this.targets.find((t) => t.hitMesh === hits[0].object);
      if (!target || !target.alive) return false;

      target.alive = false;
      target.respawnTimer = target.kind === 'star' ? 3.8 : 2.6;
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
        `İsabet! +${target.points} puan (+${earnedTickets} bilet) · Seri: ${this.shootStreak}`
      );
      return true;
    }

    // Ring Toss: toss parabolic 3D brass ring toward clicked bottle or table point
    const bottleMeshes = this.bottles.map((b) => b.hitMesh);
    const hits = this.raycaster.intersectObjects(bottleMeshes, false);
    let targetBottle: GlassBottle | null = null;
    const endLocal = new THREE.Vector3(0, 1.06, 0);

    if (hits.length > 0) {
      targetBottle = this.bottles.find((b) => b.hitMesh === hits[0].object) ?? null;
      if (targetBottle) {
        // Skill chance slightly favors direct hits on closer bottles
        const accuracy = Math.max(0.45, 0.85 - (0.45 - targetBottle.localPos.z) * 0.25);
        const landed = Math.random() < accuracy;
        if (landed) {
          endLocal.set(targetBottle.localPos.x, 1.15, targetBottle.localPos.z);
        } else {
          endLocal.set(
            targetBottle.localPos.x + (Math.random() > 0.5 ? 0.22 : -0.22),
            1.045,
            targetBottle.localPos.z + (Math.random() - 0.5) * 0.22
          );
          targetBottle.wobble = 0.7;
          targetBottle = null;
        }
      }
    } else if (this.raycaster.ray.intersectPlane(this.bottleHitPlane, this.hitPoint)) {
      endLocal.set(
        THREE.MathUtils.clamp(this.hitPoint.x - this.ringTossGroup.position.x, -1.35, 1.35),
        1.045,
        THREE.MathUtils.clamp(this.hitPoint.z - this.ringTossGroup.position.z, -0.75, 0.75)
      );
    }

    this.spawnRingToss(endLocal, targetBottle);
    return true;
  }

  private spawnRingToss(endLocal: THREE.Vector3, landedBottle: GlassBottle | null): void {
    const ringGeo = this.trackGeo(new THREE.TorusGeometry(0.115, 0.018, 8, 20));
    ringGeo.rotateX(Math.PI / 2);
    const ringMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        metalness: 0.9,
        roughness: 0.2,
        color: '#E5BE7E',
      })
    );
    const mesh = new THREE.Mesh(ringGeo, ringMat);
    const startLocal = new THREE.Vector3(0, 1.38, 1.95);
    mesh.position.copy(startLocal);
    mesh.castShadow = true;
    this.ringTossGroup.add(mesh);

    this.activeRings.push({
      mesh,
      startPos: startLocal,
      endPos: endLocal.clone(),
      elapsed: 0,
      duration: 0.58,
      arcHeight: 0.92,
      landedBottle,
      done: false,
      stayTimer: landedBottle ? 4.5 : 1.6,
    });
  }

  public update(dtRaw: number, camera?: THREE.Camera): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    this.clockSec += dt;

    // Update animated shooting gallery targets
    for (const t of this.targets) {
      if (t.alive) {
        const travel = t.row === 0 ? 0.36 : 0.42;
        t.mesh.position.x = t.baseX + Math.sin(this.clockSec * t.speed + t.phase) * travel;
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
              `Halka Geçti! +${r.landedBottle.points} puan (+${r.landedBottle.tickets} bilet) · Toplam: ${this.tossRingCount}`
            );
          } else {
            this.setStatus('Tüh, direğe çarptı! Tekrar dene.');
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
      targetPos.set(p.x, p.y + 1.62, p.z + 2.65);
      targetLook.set(p.x, p.y + 1.56, p.z - 0.5);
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
    this.shootSignTex?.dispose();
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
