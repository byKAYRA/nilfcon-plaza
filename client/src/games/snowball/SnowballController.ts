import * as THREE from 'three';
import { VENUES, type Vec3 } from '@nilfcon/shared';

export const SNOWBALL_GRAVITY = 16.5;
export const SNOWBALL_MIN_SPEED = 11;
export const SNOWBALL_MAX_SPEED = 27;
export const SNOWBALL_UPWARD_ARC = 0.24;
export const SNOWBALL_CHARGE_TIME_SEC = 0.95;
export const SNOWBALL_COOLDOWN_MS = 650;
export const SNOWBALL_DODGE_DURATION_MS = 460;
export const SNOWBALL_DODGE_COOLDOWN_MS = 900;
export const SNOWBALL_ARC_SEGMENTS = 28;
export const SNOWBALL_ARENA_CENTER: Vec3 = VENUES.snowball.center;

export interface SnowballTargetSpec {
  id: string;
  baseOffset: Vec3;
  axis: 'x' | 'z';
  amplitude: number;
  speed: number;
  phase: number;
  isGolden: boolean;
  points: number;
  radius: number;
}

export interface SnowballServerProjectile {
  id: string;
  ownerId: string;
  ownerTeam?: 'red' | 'pine';
  position: Vec3;
  velocity: Vec3;
  charge: number;
}

export interface SnowballServerTarget {
  id: string;
  position: Vec3;
  isGolden: boolean;
  points: number;
  radius: number;
  knockedUntilMs: number;
}

export interface SnowballServerEvent {
  id: string;
  type: 'throw' | 'player_hit' | 'target_hit' | 'splat' | 'thaw' | 'match_start' | 'match_end';
  position: Vec3;
  actorId?: string;
  targetId?: string;
  points?: number;
  isGolden?: boolean;
  isLongShot?: boolean;
  timestamp: number;
}

export interface SnowballServerState {
  tableId?: string;
  mode?: 'ffa' | 'teams';
  status?: 'waiting' | 'playing' | 'finished';
  remainingSec?: number;
  players?: Array<{
    playerId: string;
    name: string;
    seatIndex: number;
    connected: boolean;
    team: 'red' | 'pine';
    position: Vec3;
    rotationY: number;
    score: number;
    hits: number;
    timesFrozen: number;
    practiceScore: number;
    practiceHits: number;
    isFrozen: boolean;
    frozenUntilMs: number;
  }>;
  myPlayerId?: string;
  myTeam?: 'red' | 'pine' | null;
  myFrozenUntilMs?: number;
  myCooldownUntilMs?: number;
  teamScores?: { red: number; pine: number };
  projectiles?: SnowballServerProjectile[];
  targets?: SnowballServerTarget[];
  events?: SnowballServerEvent[];
  winnerId?: string | null;
  winnerName?: string | null;
  winnerTeam?: 'red' | 'pine' | 'tie' | null;
  hostPlayerId?: string | null;
  serverNowMs?: number;
}

export interface SnowballThrowPayload {
  origin: Vec3;
  direction: Vec3;
  charge: number;
}

export interface SnowballHudSnapshot {
  charge: number;
  isCharging: boolean;
  cooldownRatio: number; // 0..1 (1 = ready)
  practiceScore: number;
  practiceHits: number;
  isInsideArena: boolean;
  isDodging?: boolean;
  isCrouchShield?: boolean;
  dodgeCooldownRatio?: number; // 0..1 (1 = ready)
  hitMarkerActive?: boolean;
  hitMarkerGolden?: boolean;
}

export interface SnowballControllerCallbacks {
  onThrow?: (payload: SnowballThrowPayload) => void;
  onTargetHit?: (targetId: string, point: Vec3, isGolden: boolean, points: number) => void;
  onDodge?: () => void;
  onSplatSound?: () => void;
  onTargetSound?: (isGolden: boolean) => void;
}

interface FlyingMeshEntry {
  id: string;
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  isLocal: boolean;
  trailAccum: number;
}

interface SnowParticle {
  mesh: THREE.Mesh;
  velocity: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  baseScale: number;
}

interface TargetRig {
  spec: SnowballTargetSpec;
  root: THREE.Group;
  pivot: THREE.Group;
  rail: THREE.Mesh;
  knockTilt: number;
  knockedUntilMs: number;
  pulse: number;
}

const DEFAULT_TARGETS: SnowballTargetSpec[] = [
  {
    id: 'snowman_target_1',
    baseOffset: { x: -5.2, y: 1.05, z: -4.6 },
    axis: 'x',
    amplitude: 3.0,
    speed: 1.15,
    phase: 0.0,
    isGolden: false,
    points: 5,
    radius: 0.85,
  },
  {
    id: 'snowman_target_2',
    baseOffset: { x: 5.0, y: 1.05, z: -3.2 },
    axis: 'z',
    amplitude: 3.2,
    speed: 1.32,
    phase: 1.7,
    isGolden: false,
    points: 5,
    radius: 0.85,
  },
  {
    id: 'snowman_target_3',
    baseOffset: { x: 0.2, y: 1.05, z: 4.8 },
    axis: 'x',
    amplitude: 4.4,
    speed: 1.02,
    phase: 3.1,
    isGolden: false,
    points: 5,
    radius: 0.85,
  },
  {
    id: 'snowman_target_gold',
    baseOffset: { x: 0.0, y: 1.18, z: -8.6 },
    axis: 'x',
    amplitude: 5.6,
    speed: 1.75,
    phase: 0.85,
    isGolden: true,
    points: 15,
    radius: 0.78,
  },
];

function computeLaunchVelocity(dir: Vec3, charge: number): THREE.Vector3 {
  const c = Math.max(0, Math.min(1, charge));
  const v = new THREE.Vector3(dir.x, dir.y, dir.z);
  if (v.lengthSq() < 1e-6) {
    v.set(0, 0.15, -1);
  } else {
    v.normalize();
  }
  const speed = SNOWBALL_MIN_SPEED + (SNOWBALL_MAX_SPEED - SNOWBALL_MIN_SPEED) * c;
  return new THREE.Vector3(
    v.x * speed,
    v.y * speed + SNOWBALL_UPWARD_ARC * speed * (0.65 + 0.35 * c),
    v.z * speed
  );
}

export class SnowballController {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly callbacks: SnowballControllerCallbacks;

  private readonly arcPositions: Float32Array;
  private readonly arcGeometry: THREE.BufferGeometry;
  private readonly arcMaterial: THREE.LineDashedMaterial;
  private readonly arcLine: THREE.Line;
  private readonly landingRing: THREE.Mesh;
  private readonly landingInnerDot: THREE.Mesh;

  private readonly snowballGeo: THREE.SphereGeometry;
  private readonly snowballMat: THREE.MeshStandardMaterial;
  private readonly particleGeo: THREE.IcosahedronGeometry;
  private readonly snowBurstMat: THREE.MeshStandardMaterial;
  private readonly goldBurstMat: THREE.MeshStandardMaterial;
  private readonly frostTrailMat: THREE.MeshStandardMaterial;

  private readonly targets: TargetRig[] = [];
  private readonly localProjectiles: FlyingMeshEntry[] = [];
  private readonly serverProjectileMeshes = new Map<string, THREE.Mesh>();
  private readonly particles: SnowParticle[] = [];
  private readonly seenEventIds = new Set<string>();

  private readonly trackedGeos: THREE.BufferGeometry[] = [];
  private readonly trackedMats: THREE.Material[] = [];

  private isCharging = false;
  private charge = 0;
  private lastThrowMs = 0;
  private localPracticeScore = 0;
  private localPracticeHits = 0;
  private isInsideArena = false;
  private isDodging = false;
  private isCrouchShield = false;
  private dodgeEndsAtMs = 0;
  private lastDodgeMs = 0;
  private hitMarkerUntilMs = 0;
  private hitMarkerGolden = false;
  private cameraRef: THREE.Camera | null = null;
  private readonly tmpForward = new THREE.Vector3();
  private readonly tmpRight = new THREE.Vector3();
  private readonly tmpUp = new THREE.Vector3();
  private readonly tmpCamPos = new THREE.Vector3();
  private lastPlayerPos = new THREE.Vector3(
    SNOWBALL_ARENA_CENTER.x,
    SNOWBALL_ARENA_CENTER.y,
    SNOWBALL_ARENA_CENTER.z
  );
  private lastOrigin = new THREE.Vector3(
    SNOWBALL_ARENA_CENTER.x,
    SNOWBALL_ARENA_CENTER.y + 1.35,
    SNOWBALL_ARENA_CENTER.z
  );
  private lastDir = new THREE.Vector3(0, 0.14, -1);
  private disposed = false;

  constructor(scene: THREE.Scene, callbacks: SnowballControllerCallbacks = {}) {
    this.scene = scene;
    this.callbacks = callbacks;
    this.root.name = 'SnowballController_Root';
    this.scene.add(this.root);

    // Parabolic aim arc preview (Editorial brass -> frost paper line)
    this.arcPositions = new Float32Array(SNOWBALL_ARC_SEGMENTS * 3);
    this.arcGeometry = new THREE.BufferGeometry();
    this.arcGeometry.setAttribute('position', new THREE.BufferAttribute(this.arcPositions, 3));
    this.arcMaterial = new THREE.LineDashedMaterial({
      color: '#D4A259',
      dashSize: 0.42,
      gapSize: 0.24,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.arcLine = new THREE.Line(this.arcGeometry, this.arcMaterial);
    this.arcLine.visible = false;
    this.arcLine.frustumCulled = false;
    this.root.add(this.arcLine);

    const ringGeo = this.trackGeo(new THREE.RingGeometry(0.42, 0.62, 24));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#D4A259',
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.landingRing = new THREE.Mesh(ringGeo, ringMat);
    this.landingRing.visible = false;
    this.root.add(this.landingRing);

    const dotGeo = this.trackGeo(new THREE.CircleGeometry(0.14, 14));
    dotGeo.rotateX(-Math.PI / 2);
    const dotMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#F4EFE6',
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      })
    );
    this.landingInnerDot = new THREE.Mesh(dotGeo, dotMat);
    this.landingInnerDot.visible = false;
    this.root.add(this.landingInnerDot);

    // Shared projectile & particle assets
    this.snowballGeo = this.trackGeo(new THREE.SphereGeometry(0.22, 12, 10));
    this.snowballMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: '#B8D0E4',
        emissiveIntensity: 0.22,
        roughness: 0.72,
      })
    );
    this.particleGeo = this.trackGeo(new THREE.IcosahedronGeometry(0.09, 0));
    this.snowBurstMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        roughness: 0.78,
      })
    );
    this.goldBurstMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: '#D4A259',
        emissiveIntensity: 0.55,
        roughness: 0.3,
        metalness: 0.65,
      })
    );
    this.frostTrailMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#DCE9F5',
        transparent: true,
        opacity: 0.75,
        roughness: 0.85,
      })
    );

    this.buildMovingTargets();
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.trackedGeos.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.trackedMats.push(mat);
    return mat;
  }

  private buildMovingTargets(): void {
    const woodMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#4A3121', roughness: 0.85 })
    );
    const railMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#2B3038', metalness: 0.4, roughness: 0.65 })
    );
    const birchMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.72 })
    );
    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.6 })
    );
    const pineMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.62 })
    );
    const brassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: '#6E4C1B',
        emissiveIntensity: 0.35,
        metalness: 0.72,
        roughness: 0.28,
      })
    );
    const coalMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.8 })
    );
    const carrotMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#D46B34', roughness: 0.6 })
    );

    const baseDiskGeo = this.trackGeo(new THREE.CylinderGeometry(0.56, 0.56, 0.14, 16));
    baseDiskGeo.rotateX(Math.PI / 2);
    const headDiskGeo = this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 16));
    headDiskGeo.rotateX(Math.PI / 2);
    const bullOuterGeo = this.trackGeo(new THREE.RingGeometry(0.24, 0.38, 18));
    const bullInnerGeo = this.trackGeo(new THREE.CircleGeometry(0.14, 14));
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.55, 0.14));
    const sleighGeo = this.trackGeo(new THREE.BoxGeometry(0.7, 0.12, 0.38));
    const eyeGeo = this.trackGeo(new THREE.SphereGeometry(0.04, 6, 5));
    const noseGeo = this.trackGeo(new THREE.ConeGeometry(0.055, 0.28, 7));
    noseGeo.rotateX(Math.PI / 2);
    const hatBrimGeo = this.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 0.05, 12));
    const hatCrownGeo = this.trackGeo(new THREE.CylinderGeometry(0.2, 0.22, 0.3, 12));
    const scarfGeo = this.trackGeo(new THREE.TorusGeometry(0.32, 0.06, 6, 14));
    scarfGeo.rotateX(Math.PI / 2);

    DEFAULT_TARGETS.forEach((spec, idx) => {
      const railLength = spec.amplitude * 2 + 1.0;
      const railGeo = this.trackGeo(
        spec.axis === 'x'
          ? new THREE.BoxGeometry(railLength, 0.08, 0.24)
          : new THREE.BoxGeometry(0.24, 0.08, railLength)
      );
      const rail = new THREE.Mesh(railGeo, railMat);
      rail.position.set(
        SNOWBALL_ARENA_CENTER.x + spec.baseOffset.x,
        SNOWBALL_ARENA_CENTER.y + 0.05,
        SNOWBALL_ARENA_CENTER.z + spec.baseOffset.z
      );
      rail.receiveShadow = true;
      this.root.add(rail);

      const root = new THREE.Group();
      root.name = `SnowballTarget_${spec.id}`;
      root.position.set(
        SNOWBALL_ARENA_CENTER.x + spec.baseOffset.x,
        SNOWBALL_ARENA_CENTER.y,
        SNOWBALL_ARENA_CENTER.z + spec.baseOffset.z
      );

      // Sliding timber base
      const sleigh = new THREE.Mesh(sleighGeo, woodMat);
      sleigh.position.y = 0.12;
      sleigh.castShadow = true;
      root.add(sleigh);

      // Hinge pivot so target flips back realistically when struck
      const pivot = new THREE.Group();
      pivot.position.y = 0.18;
      root.add(pivot);

      const post = new THREE.Mesh(postGeo, woodMat);
      post.position.y = 0.28;
      post.castShadow = true;
      pivot.add(post);

      const accentMat = spec.isGolden ? brassMat : idx % 2 === 0 ? crimsonMat : pineMat;

      const body = new THREE.Mesh(baseDiskGeo, spec.isGolden ? brassMat : birchMat);
      body.position.y = 0.88;
      body.castShadow = true;
      pivot.add(body);

      const scarf = new THREE.Mesh(scarfGeo, accentMat);
      scarf.position.y = 1.38;
      pivot.add(scarf);

      const head = new THREE.Mesh(headDiskGeo, birchMat);
      head.position.y = 1.68;
      head.castShadow = true;
      pivot.add(head);

      // Painted bullseye on both sides so hits read cleanly from any angle
      for (const side of [1, -1]) {
        const ring = new THREE.Mesh(bullOuterGeo, accentMat);
        ring.position.set(0, 0.88, side * 0.08);
        if (side < 0) ring.rotation.y = Math.PI;
        pivot.add(ring);

        const dot = new THREE.Mesh(bullInnerGeo, spec.isGolden ? birchMat : crimsonMat);
        dot.position.set(0, 0.88, side * 0.085);
        if (side < 0) dot.rotation.y = Math.PI;
        pivot.add(dot);

        const nose = new THREE.Mesh(noseGeo, carrotMat);
        nose.position.set(0, 1.66, side * 0.18);
        if (side < 0) nose.rotation.y = Math.PI;
        pivot.add(nose);

        for (const ex of [-0.12, 0.12]) {
          const eye = new THREE.Mesh(eyeGeo, coalMat);
          eye.position.set(ex, 1.78, side * 0.08);
          pivot.add(eye);
        }
      }

      const hatBrim = new THREE.Mesh(hatBrimGeo, spec.isGolden ? brassMat : coalMat);
      hatBrim.position.y = 2.0;
      pivot.add(hatBrim);

      const hatCrown = new THREE.Mesh(hatCrownGeo, spec.isGolden ? brassMat : coalMat);
      hatCrown.position.y = 2.16;
      pivot.add(hatCrown);

      // Golden bonus star finial on rare target
      if (spec.isGolden) {
        const starGeo = this.trackGeo(new THREE.OctahedronGeometry(0.18, 0));
        const star = new THREE.Mesh(starGeo, brassMat);
        star.position.y = 2.52;
        pivot.add(star);
      }

      // Face slightly toward arena center
      root.lookAt(SNOWBALL_ARENA_CENTER.x, SNOWBALL_ARENA_CENTER.y, SNOWBALL_ARENA_CENTER.z);

      this.root.add(root);
      this.targets.push({
        spec,
        root,
        pivot,
        rail,
        knockTilt: 0,
        knockedUntilMs: 0,
        pulse: 0,
      });
    });
  }

  public setCamera(camera: THREE.Camera | null): void {
    this.cameraRef = camera;
  }

  public startCharge(): void {
    const nowMs = Date.now();
    if (nowMs - this.lastThrowMs < SNOWBALL_COOLDOWN_MS) return;
    this.isCharging = true;
    this.charge = Math.max(0.08, this.charge);
  }

  public startDodge(): boolean {
    const nowMs = Date.now();
    this.isCrouchShield = true;
    if (nowMs - this.lastDodgeMs < SNOWBALL_DODGE_COOLDOWN_MS) return false;
    this.lastDodgeMs = nowMs;
    this.dodgeEndsAtMs = nowMs + SNOWBALL_DODGE_DURATION_MS;
    this.isDodging = true;
    this.spawnSnowBurst(
      { x: this.lastPlayerPos.x, y: Math.max(0.18, this.lastPlayerPos.y + 0.18), z: this.lastPlayerPos.z },
      12,
      false
    );
    this.callbacks.onDodge?.();
    return true;
  }

  public endDodge(): void {
    this.isCrouchShield = false;
  }

  public releaseCharge(): SnowballThrowPayload | null {
    if (!this.isCharging) return null;
    this.isCharging = false;

    const nowMs = Date.now();
    if (nowMs - this.lastThrowMs < SNOWBALL_COOLDOWN_MS) {
      this.charge = 0;
      this.hideArcPreview();
      return null;
    }

    const finalCharge = Math.max(0.15, Math.min(1, this.charge));
    this.charge = 0;
    this.lastThrowMs = nowMs;
    this.hideArcPreview();

    const payload: SnowballThrowPayload = {
      origin: { x: this.lastOrigin.x, y: this.lastOrigin.y, z: this.lastOrigin.z },
      direction: { x: this.lastDir.x, y: this.lastDir.y, z: this.lastDir.z },
      charge: finalCharge,
    };

    this.spawnLocalSnowball(payload);
    this.callbacks.onThrow?.(payload);
    return payload;
  }

  public cancelCharge(): void {
    this.isCharging = false;
    this.charge = 0;
    this.hideArcPreview();
  }

  public spawnLocalSnowball(payload: SnowballThrowPayload): void {
    const mesh = new THREE.Mesh(this.snowballGeo, this.snowballMat);
    mesh.position.set(payload.origin.x, payload.origin.y, payload.origin.z);
    mesh.castShadow = true;
    this.root.add(mesh);

    const velocity = computeLaunchVelocity(payload.direction, payload.charge);
    this.localProjectiles.push({
      id: `local_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      mesh,
      velocity,
      life: 0,
      maxLife: 3.6,
      isLocal: true,
      trailAccum: 0,
    });
  }

  public spawnSnowBurst(position: Vec3, count = 14, golden = false): void {
    const mat = golden ? this.goldBurstMat : this.snowBurstMat;
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.position.set(position.x, Math.max(0.1, position.y), position.z);
      const scale = golden ? 0.75 + Math.random() * 0.9 : 0.6 + Math.random() * 1.1;
      mesh.scale.setScalar(scale);
      this.root.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const speed = (golden ? 2.8 : 2.1) + Math.random() * 4.4;
      const vy = 1.6 + Math.random() * 4.6;
      this.particles.push({
        mesh,
        velocity: new THREE.Vector3(Math.cos(angle) * speed, vy, Math.sin(angle) * speed),
        life: 0,
        maxLife: 0.42 + Math.random() * 0.35,
        gravity: golden ? 8.5 : 13.5,
        baseScale: scale,
      });
    }
  }

  public syncServerState(state: SnowballServerState | null): void {
    if (!state) return;

    // Reconcile remote server projectiles (skip own projectiles already simulated locally to avoid double snowballs!)
    const activeIds = new Set<string>();
    const serverList = state.projectiles ?? [];
    for (const p of serverList) {
      if (state.myPlayerId && p.ownerId === state.myPlayerId) continue;
      activeIds.add(p.id);
      let mesh = this.serverProjectileMeshes.get(p.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.snowballGeo, this.snowballMat);
        mesh.castShadow = true;
        this.root.add(mesh);
        this.serverProjectileMeshes.set(p.id, mesh);
      }
      mesh.position.set(p.position.x, p.position.y, p.position.z);
    }

    for (const [id, mesh] of this.serverProjectileMeshes.entries()) {
      if (!activeIds.has(id)) {
        this.root.remove(mesh);
        this.serverProjectileMeshes.delete(id);
      }
    }

    // Reconcile target knockbacks
    if (state.targets) {
      for (const st of state.targets) {
        const rig = this.targets.find((t) => t.spec.id === st.id);
        if (rig && st.knockedUntilMs > rig.knockedUntilMs) {
          rig.knockedUntilMs = st.knockedUntilMs;
        }
      }
    }

    // Sync practice score for local player
    if (state.players && state.myPlayerId) {
      const me = state.players.find((p) => p.playerId === state.myPlayerId);
      if (me) {
        this.localPracticeScore = Math.max(this.localPracticeScore, me.practiceScore);
        this.localPracticeHits = Math.max(this.localPracticeHits, me.practiceHits);
      }
    }

    // Trigger particle/sound feedback for new server events
    if (state.events) {
      for (const ev of state.events) {
        if (this.seenEventIds.has(ev.id)) continue;
        this.seenEventIds.add(ev.id);
        if (this.seenEventIds.size > 120) {
          const oldest = this.seenEventIds.values().next().value;
          if (oldest) this.seenEventIds.delete(oldest);
        }
        if (ev.type === 'splat') {
          if (!ev.actorId || ev.actorId !== state.myPlayerId) {
            this.spawnSnowBurst(ev.position, 10, false);
            this.callbacks.onSplatSound?.();
          }
        } else if (ev.type === 'player_hit') {
          this.spawnSnowBurst(ev.position, 22, false);
          this.callbacks.onSplatSound?.();
        } else if (ev.type === 'target_hit') {
          const isLocalActor = Boolean(ev.actorId && ev.actorId === state.myPlayerId);
          if (!isLocalActor) {
            this.spawnSnowBurst(ev.position, ev.isGolden ? 24 : 16, Boolean(ev.isGolden));
            this.callbacks.onTargetSound?.(Boolean(ev.isGolden));
          } else {
            this.hitMarkerUntilMs = Date.now() + 260;
            this.hitMarkerGolden = Boolean(ev.isGolden);
          }
        }
      }
    }
  }

  private hideArcPreview(): void {
    this.arcLine.visible = false;
    this.landingRing.visible = false;
    this.landingInnerDot.visible = false;
  }

  private updateArcPreview(origin: THREE.Vector3, direction: THREE.Vector3, charge: number): void {
    const vel = computeLaunchVelocity({ x: direction.x, y: direction.y, z: direction.z }, charge);
    const pos = origin.clone();
    const dt = 0.065;
    let landed = false;
    const landPoint = pos.clone();

    for (let i = 0; i < SNOWBALL_ARC_SEGMENTS; i++) {
      this.arcPositions[i * 3] = pos.x;
      this.arcPositions[i * 3 + 1] = pos.y;
      this.arcPositions[i * 3 + 2] = pos.z;

      if (!landed) {
        pos.x += vel.x * dt;
        pos.y += vel.y * dt;
        pos.z += vel.z * dt;
        vel.y -= SNOWBALL_GRAVITY * dt;
        if (pos.y <= 0.08) {
          pos.y = 0.08;
          landPoint.copy(pos);
          landed = true;
        }
      }
    }

    if (!landed) landPoint.set(pos.x, 0.08, pos.z);

    (this.arcGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    this.arcLine.computeLineDistances();
    this.arcLine.visible = true;

    // Subtle brass -> crisp ember crimson color shift at high charge
    const lowColor = new THREE.Color('#F4EFE6');
    const midColor = new THREE.Color('#D4A259');
    const highColor = new THREE.Color('#C24136');
    const color =
      charge < 0.65
        ? lowColor.lerp(midColor, charge / 0.65)
        : midColor.lerp(highColor, (charge - 0.65) / 0.35);
    this.arcMaterial.color.copy(color);

    this.landingRing.visible = true;
    this.landingRing.position.set(landPoint.x, 0.09, landPoint.z);
    const pulse = 0.92 + Math.sin(performance.now() * 0.012) * 0.12;
    this.landingRing.scale.setScalar(pulse * (0.85 + charge * 0.45));
    (this.landingRing.material as THREE.MeshBasicMaterial).color.copy(color);

    this.landingInnerDot.visible = true;
    this.landingInnerDot.position.set(landPoint.x, 0.1, landPoint.z);
  }

  public update(
    dtSec: number,
    nowMs: number,
    playerPos: Vec3,
    playerYaw: number,
    cameraPitch = 0.14,
    camera?: THREE.Camera
  ): void {
    if (this.disposed) return;
    const dt = Math.min(0.05, Math.max(0.001, dtSec));
    const clockMs = Date.now();

    if (camera) this.cameraRef = camera;
    this.lastPlayerPos.set(playerPos.x, playerPos.y, playerPos.z);

    if (this.isDodging && clockMs >= this.dodgeEndsAtMs) {
      this.isDodging = false;
    }

    const dxArena = playerPos.x - SNOWBALL_ARENA_CENTER.x;
    const dzArena = playerPos.z - SNOWBALL_ARENA_CENTER.z;
    this.isInsideArena = Math.hypot(dxArena, dzArena) <= VENUES.snowball.radius + 4;

    // Update FPS throw origin & direction directly along active camera forward ray when available
    if (this.cameraRef) {
      this.cameraRef.updateMatrixWorld();
      this.cameraRef.getWorldPosition(this.tmpCamPos);
      this.cameraRef.getWorldDirection(this.tmpForward);
      if (this.tmpForward.lengthSq() > 1e-6) {
        this.tmpForward.normalize();
        this.tmpUp.set(0, 1, 0);
        this.tmpRight.crossVectors(this.tmpForward, this.tmpUp);
        if (this.tmpRight.lengthSq() > 1e-6) this.tmpRight.normalize();
        else this.tmpRight.set(1, 0, 0);
        this.lastDir.copy(this.tmpForward);
        this.lastOrigin
          .copy(this.tmpCamPos)
          .addScaledVector(this.tmpForward, 0.72)
          .addScaledVector(this.tmpRight, 0.22)
          .addScaledVector(this.tmpUp, this.isCrouchShield ? -0.34 : -0.14);
      }
    } else {
      const clampedPitch = Math.max(-0.28, Math.min(0.68, cameraPitch));
      const cosPitch = Math.cos(clampedPitch);
      this.lastDir.set(
        Math.sin(playerYaw) * cosPitch,
        Math.sin(clampedPitch) + 0.04,
        Math.cos(playerYaw) * cosPitch
      );
      this.lastDir.normalize();
      this.lastOrigin.set(
        playerPos.x + Math.sin(playerYaw) * 0.48,
        playerPos.y + (this.isCrouchShield ? 1.05 : 1.44),
        playerPos.z + Math.cos(playerYaw) * 0.48
      );
    }

    // Charge ramp & arc preview
    if (this.isCharging) {
      this.charge = Math.min(1, this.charge + dt / SNOWBALL_CHARGE_TIME_SEC);
      this.updateArcPreview(this.lastOrigin, this.lastDir, this.charge);
    } else if (this.arcLine.visible) {
      this.hideArcPreview();
    }

    // Move wooden snowman targets on rails (deterministic formula matching server)
    const tSec = nowMs * 0.001;
    for (const rig of this.targets) {
      const delta = Math.sin(tSec * rig.spec.speed + rig.spec.phase) * rig.spec.amplitude;
      rig.root.position.set(
        SNOWBALL_ARENA_CENTER.x + rig.spec.baseOffset.x + (rig.spec.axis === 'x' ? delta : 0),
        SNOWBALL_ARENA_CENTER.y,
        SNOWBALL_ARENA_CENTER.z + rig.spec.baseOffset.z + (rig.spec.axis === 'z' ? delta : 0)
      );

      // Spring knockback animation when hit
      const isKnocked = nowMs < rig.knockedUntilMs;
      const targetTilt = isKnocked ? -Math.PI * 0.47 : 0;
      rig.knockTilt += (targetTilt - rig.knockTilt) * Math.min(1, dt * (isKnocked ? 14 : 6));
      rig.pivot.rotation.x = rig.knockTilt;

      if (rig.spec.isGolden && !isKnocked) {
        rig.pulse += dt * 4;
        const bob = Math.sin(rig.pulse) * 0.04;
        rig.pivot.position.y = 0.18 + bob;
      }
    }

    // Update local optimistic projectiles & check solo target collisions
    for (let i = this.localProjectiles.length - 1; i >= 0; i--) {
      const entry = this.localProjectiles[i];
      entry.life += dt;
      entry.trailAccum += dt;

      entry.mesh.position.addScaledVector(entry.velocity, dt);
      entry.velocity.y -= SNOWBALL_GRAVITY * dt;

      // Subtle frost trail puff
      if (entry.trailAccum >= 0.045) {
        entry.trailAccum = 0;
        const trail = new THREE.Mesh(this.particleGeo, this.frostTrailMat);
        trail.position.copy(entry.mesh.position);
        trail.scale.setScalar(0.55);
        this.root.add(trail);
        this.particles.push({
          mesh: trail,
          velocity: new THREE.Vector3(
            (Math.random() - 0.5) * 0.4,
            0.3 + Math.random() * 0.3,
            (Math.random() - 0.5) * 0.4
          ),
          life: 0,
          maxLife: 0.28,
          gravity: 1.5,
          baseScale: 0.55,
        });
      }

      let hit = false;

      // Check wooden snowman targets (instant snappy solo feedback)
      for (const rig of this.targets) {
        if (nowMs < rig.knockedUntilMs) continue;
        const targetCenter = new THREE.Vector3(
          rig.root.position.x,
          rig.root.position.y + rig.spec.baseOffset.y,
          rig.root.position.z
        );
        if (entry.mesh.position.distanceTo(targetCenter) <= rig.spec.radius + 0.3) {
          rig.knockedUntilMs = nowMs + 1400;
          this.localPracticeHits += 1;
          this.localPracticeScore += rig.spec.points;
          this.hitMarkerUntilMs = Date.now() + 260;
          this.hitMarkerGolden = rig.spec.isGolden;
          this.spawnSnowBurst(
            { x: targetCenter.x, y: targetCenter.y, z: targetCenter.z },
            rig.spec.isGolden ? 24 : 16,
            rig.spec.isGolden
          );
          this.callbacks.onTargetSound?.(rig.spec.isGolden);
          this.callbacks.onTargetHit?.(
            rig.spec.id,
            { x: targetCenter.x, y: targetCenter.y, z: targetCenter.z },
            rig.spec.isGolden,
            rig.spec.points
          );
          hit = true;
          break;
        }
      }

      // Ground impact
      if (!hit && entry.mesh.position.y <= 0.14) {
        const pt = {
          x: entry.mesh.position.x,
          y: 0.14,
          z: entry.mesh.position.z,
        };
        this.spawnSnowBurst(pt, 12, false);
        this.callbacks.onSplatSound?.();
        hit = true;
      }

      if (hit || entry.life >= entry.maxLife) {
        this.root.remove(entry.mesh);
        this.localProjectiles.splice(i, 1);
      }
    }

    // Update snow burst / sparkle particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.maxLife) {
        this.root.remove(p.mesh);
        this.particles.splice(i, 1);
        continue;
      }
      p.mesh.position.addScaledVector(p.velocity, dt);
      p.velocity.y -= p.gravity * dt;
      if (p.mesh.position.y < 0.05) {
        p.mesh.position.y = 0.05;
        p.velocity.multiplyScalar(0.45);
      }
      const progress = p.life / p.maxLife;
      p.mesh.scale.setScalar(Math.max(0.01, p.baseScale * (1 - progress)));
    }
  }

  public getHudSnapshot(): SnowballHudSnapshot {
    const nowMs = Date.now();
    const elapsed = nowMs - this.lastThrowMs;
    const dodgeElapsed = nowMs - this.lastDodgeMs;
    return {
      charge: this.charge,
      isCharging: this.isCharging,
      cooldownRatio: Math.max(0, Math.min(1, elapsed / SNOWBALL_COOLDOWN_MS)),
      practiceScore: this.localPracticeScore,
      practiceHits: this.localPracticeHits,
      isInsideArena: this.isInsideArena,
      isDodging: this.isDodging,
      isCrouchShield: this.isCrouchShield,
      dodgeCooldownRatio: Math.max(0, Math.min(1, dodgeElapsed / SNOWBALL_DODGE_COOLDOWN_MS)),
      hitMarkerActive: nowMs < this.hitMarkerUntilMs,
      hitMarkerGolden: this.hitMarkerGolden,
    };
  }

  public dispose(): void {
    this.disposed = true;
    this.hideArcPreview();
    for (const p of this.localProjectiles) this.root.remove(p.mesh);
    this.localProjectiles.length = 0;
    for (const mesh of this.serverProjectileMeshes.values()) this.root.remove(mesh);
    this.serverProjectileMeshes.clear();
    for (const p of this.particles) this.root.remove(p.mesh);
    this.particles.length = 0;
    this.scene.remove(this.root);

    this.arcGeometry.dispose();
    this.arcMaterial.dispose();
    for (const g of this.trackedGeos) g.dispose();
    for (const m of this.trackedMats) m.dispose();
  }
}
