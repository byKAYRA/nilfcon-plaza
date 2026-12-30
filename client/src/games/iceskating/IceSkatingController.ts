import * as THREE from 'three';
import { VENUES, type Vec3 } from '@nilfcon/shared';

export interface SlalomGateDef {
  index: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  width: number;
  side: 'left' | 'right' | 'center';
  isStartFinish: boolean;
}

export interface SkatingTelemetryPayload {
  x: number;
  y: number;
  z: number;
  rotY: number;
  speed: number;
  carving: boolean;
  trickActive: boolean;
}

export interface SkatingTrickEvent {
  trickName: string;
  spins: number;
  basePoints: number;
  multiplier: number;
  totalComboPoints: number;
}

export interface SkatingHudSnapshot {
  speedKmh: number;
  speedMps: number;
  isGrounded: boolean;
  isCarving: boolean;
  isSpinning: boolean;
  stridePhase: number;
  comboMultiplier: number;
  comboPoints: number;
  comboProgress: number; // 0..1 remaining time bar
  styleScore: number;
  lastTrickName: string | null;
  lastTrickFlash: number; // 0..1
  bailFlash: number; // 0..1
  gatesPassedLocal: number;
  nextGateIndex: number;
  distanceToNextGate: number;
}

export interface IceSkatingTouchInput {
  throttle: number; // -1..1
  steer: number; // -1 (left) .. 1 (right)
  carve: boolean;
  push: boolean;
}

export interface IceSkatingControllerOptions {
  scene?: THREE.Scene;
  targetObject?: THREE.Object3D;
  initialPosition?: Vec3;
  onTelemetry?: (payload: SkatingTelemetryPayload) => void;
  onTrickLanded?: (event: SkatingTrickEvent) => void;
  onTrickBail?: () => void;
  onGateCrossed?: (gateIndex: number, x: number, z: number) => void;
  onHudUpdate?: (snapshot: SkatingHudSnapshot) => void;
  onIceSpray?: (intensity: number) => void;
}

// Rink geometry synced strictly to VenueArchitectures.ts (center {35,0,2}, boards rx=10.2, rz=13.0)
export const RINK_CENTER = {
  x: VENUES.iceskating.center.x,
  y: VENUES.iceskating.center.y,
  z: VENUES.iceskating.center.z,
};
export const ICE_SURFACE_Y = 0.12;
export const RINK_OUTER_RX = 16.0;
export const RINK_OUTER_RZ = 20.0;
export const RINK_INNER_RX = 15.4;
export const RINK_INNER_RZ = 19.4;

const MAX_SKATE_SPEED = 11.4; // m/s (~41 km/h feel-good arcade speed)
const ICE_COAST_DRAG = 0.36; // very low friction gliding!
const CARVE_LATERAL_GRIP = 6.2; // redirects drift smoothly while carving
const NORMAL_LATERAL_GRIP = 2.6;
const PUSH_ACCEL = 7.4;
const BRAKE_DECEL = 6.0;
const BASE_TURN_RATE = 2.35;
const CARVE_TURN_RATE = 3.65;
const JUMP_IMPULSE = 5.65;
const GRAVITY = 15.8;
const AIR_SPIN_SPEED = Math.PI * 3.4; // ~1.7 full spins/sec while holding Space
const COMBO_WINDOW_SEC = 4.5;
const MAX_COMBO = 8;

const PARTICLE_COUNT = 220;

interface IceParticle {
  active: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  life: number;
  maxLife: number;
  size: number;
  isBrass: boolean;
}

interface GateVisual {
  group: THREE.Group;
  leftPillar: THREE.Mesh;
  rightPillar: THREE.Mesh;
  crossbar: THREE.Mesh;
  glowMat: THREE.MeshStandardMaterial;
  beaconMesh: THREE.Mesh;
  def: SlalomGateDef;
}

export function createDefaultOvalGates(): SlalomGateDef[] {
  const gates: SlalomGateDef[] = [];
  const baseRx = RINK_INNER_RX * 0.66;
  const baseRz = RINK_INNER_RZ * 0.68;

  for (let i = 0; i < 8; i++) {
    const angle = Math.PI / 2 - (i / 8) * Math.PI * 2;
    const isStartFinish = i === 0;
    const side: 'left' | 'right' | 'center' = isStartFinish
      ? 'center'
      : i % 2 === 1
        ? 'right'
        : 'left';
    const scale = isStartFinish ? 1.0 : side === 'right' ? 1.15 : 0.85;
    const gx = RINK_CENTER.x + Math.cos(angle) * baseRx * scale;
    const gz = RINK_CENTER.z + Math.sin(angle) * baseRz * scale;
    const tx = Math.sin(angle) * baseRx;
    const tz = -Math.cos(angle) * baseRz;
    gates.push({
      index: i,
      x: gx,
      y: ICE_SURFACE_Y,
      z: gz,
      yaw: Math.atan2(tx, tz),
      width: isStartFinish ? 3.8 : 3.2,
      side,
      isStartFinish,
    });
  }
  return gates;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Low-friction ice skating physics, carving ice-spray particle bursts,
 * Space spin-jump trick combo system, and Editorial Craft glowing slalom arches.
 */
export class IceSkatingController {
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene | null;
  private targetObject: THREE.Object3D | null;
  private readonly callbacks: IceSkatingControllerOptions;

  // Spatial state
  private pos = new THREE.Vector3();
  private prevPos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private heading = Math.PI / 2;
  private visualYaw = Math.PI / 2;
  private rollAngle = 0; // Carving inward lean
  private pitchAngle = 0; // Subtle stride push & trick flip flourish
  private jumpHeight = 0;
  private jumpVel = 0;
  private isGrounded = true;
  private isCarving = false;

  // Rhythmic stride pushing
  private stridePhase = 0;
  private pushCooldown = 0;
  private lastPushBoostAt = -10;
  private elapsedTime = 0;

  // Spin-jump trick combo state
  private isSpinning = false;
  private airSpinAccum = 0;
  private airFlipAccum = 0;
  private airCarveBonus = false;
  private styleScore = 0;
  private comboMultiplier = 0;
  private comboPoints = 0;
  private comboRemainingSec = 0;
  private lastTrickName: string | null = null;
  private lastTrickFlash = 0;
  private bailFlash = 0;
  private carveTrickCooldown = 0;

  // Slalom gates
  private gates: SlalomGateDef[] = [];
  private gateVisuals: GateVisual[] = [];
  private gateGroup = new THREE.Group();
  private nextGateIndex = 0;
  private gatesPassedLocal = 0;
  private raceActive = false;
  private arrowMesh: THREE.Mesh;
  private arrowMat: THREE.MeshStandardMaterial;

  // Particles (pooled InstancedMesh — zero GC churn)
  private particles: IceParticle[] = [];
  private particleMesh: THREE.InstancedMesh;
  private particleCursor = 0;
  private sprayAccum = 0;
  private readonly dummy = new THREE.Object3D();
  private readonly iceColor = new THREE.Color('#e6f1f6');
  private readonly icePaleColor = new THREE.Color('#f4efe6');
  private readonly brassColor = new THREE.Color('#d4a259');
  private readonly pineColor = new THREE.Color('#2d5447');
  private readonly crimsonColor = new THREE.Color('#c24136');
  private readonly ironColor = new THREE.Color('#1c2128');

  // Shared materials & geometries for disposal
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly gateGeoPost: THREE.CylinderGeometry;
  private readonly gateGeoBase: THREE.CylinderGeometry;
  private readonly gateGeoBar: THREE.BoxGeometry;
  private readonly gateGeoBeacon: THREE.OctahedronGeometry;
  private readonly gateIronMat: THREE.MeshStandardMaterial;
  private readonly gateBrassMat: THREE.MeshStandardMaterial;
  private readonly gateCrimsonMat: THREE.MeshStandardMaterial;

  // Input state
  private keys = new Set<string>();
  private keydownHandler: ((e: KeyboardEvent) => void) | null = null;
  private keyupHandler: ((e: KeyboardEvent) => void) | null = null;
  private blurHandler: (() => void) | null = null;
  private visHandler: (() => void) | null = null;
  private touchInput: IceSkatingTouchInput = {
    throttle: 0,
    steer: 0,
    carve: false,
    push: false,
  };
  private touchSpinHeld = false;

  // Telemetry & HUD throttle
  private telemetryTimer = 0;
  private hudTimer = 0;

  constructor(options: IceSkatingControllerOptions = {}) {
    this.callbacks = options;
    this.scene = options.scene ?? null;
    this.targetObject = options.targetObject ?? null;

    this.group.name = 'IceSkatingControllerGroup';
    this.gateGroup.name = 'IceSkatingSlalomGates';
    this.group.add(this.gateGroup);

    // Initial position inside south entrance of oval rink
    const init = options.initialPosition ?? {
      x: RINK_CENTER.x + 1.5,
      y: ICE_SURFACE_Y,
      z: RINK_CENTER.z + 7.5,
    };
    this.pos.set(init.x, ICE_SURFACE_Y, init.z);
    this.prevPos.copy(this.pos);
    this.clampInsideEllipse();

    // Shared Editorial Craft gate geometries & materials
    this.gateGeoPost = new THREE.CylinderGeometry(0.065, 0.085, 2.55, 8);
    this.gateGeoBase = new THREE.CylinderGeometry(0.22, 0.28, 0.14, 10);
    this.gateGeoBar = new THREE.BoxGeometry(1, 0.16, 0.16);
    this.gateGeoBeacon = new THREE.OctahedronGeometry(0.22, 0);
    this.gateIronMat = new THREE.MeshStandardMaterial({
      color: this.ironColor,
      metalness: 0.72,
      roughness: 0.38,
    });
    this.gateBrassMat = new THREE.MeshStandardMaterial({
      color: '#d4a259',
      metalness: 0.85,
      roughness: 0.25,
      emissive: new THREE.Color('#6b4d1d'),
      emissiveIntensity: 0.35,
    });
    this.gateCrimsonMat = new THREE.MeshStandardMaterial({
      color: '#c24136',
      roughness: 0.45,
      metalness: 0.25,
      emissive: new THREE.Color('#5a1a15'),
      emissiveIntensity: 0.45,
    });
    this.disposables.push(
      this.gateGeoPost,
      this.gateGeoBase,
      this.gateGeoBar,
      this.gateGeoBeacon,
      this.gateIronMat,
      this.gateBrassMat,
      this.gateCrimsonMat
    );

    // Floating directional chevron indicator on ice pointing to the active slalom gate
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.55);
    arrowShape.lineTo(-0.34, -0.25);
    arrowShape.lineTo(0, -0.05);
    arrowShape.lineTo(0.34, -0.25);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(-Math.PI / 2);
    this.arrowMat = new THREE.MeshStandardMaterial({
      color: '#d4a259',
      emissive: new THREE.Color('#d4a259'),
      emissiveIntensity: 0.9,
      roughness: 0.3,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.arrowMesh = new THREE.Mesh(arrowGeo, this.arrowMat);
    this.arrowMesh.position.y = ICE_SURFACE_Y + 0.04;
    this.arrowMesh.visible = false;
    this.group.add(this.arrowMesh);
    this.disposables.push(arrowGeo, this.arrowMat);

    // Pooled ice-spray / brass sparkle InstancedMesh
    const shardGeo = new THREE.OctahedronGeometry(0.09, 0);
    const shardMat = new THREE.MeshStandardMaterial({
      color: '#ffffff',
      roughness: 0.22,
      metalness: 0.15,
      transparent: true,
      opacity: 0.9,
    });
    this.particleMesh = new THREE.InstancedMesh(shardGeo, shardMat, PARTICLE_COUNT);
    this.particleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particleMesh.frustumCulled = false;

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        x: 0,
        y: -10,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        life: 0,
        maxLife: 0.5,
        size: 0,
        isBrass: false,
      });
      this.dummy.position.set(0, -10, 0);
      this.dummy.scale.setScalar(0);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, this.iceColor);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) {
      this.particleMesh.instanceColor.needsUpdate = true;
    }
    this.group.add(this.particleMesh);
    this.disposables.push(shardGeo, shardMat);

    if (this.scene) {
      this.scene.add(this.group);
    }
    this.applyTransformToTarget();
  }

  public setTargetObject(obj: THREE.Object3D | null): void {
    this.targetObject = obj;
    this.applyTransformToTarget();
  }

  public attachKeyboard(): void {
    if (this.keydownHandler) return;
    this.keydownHandler = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }
      const code = e.code;
      if (code === 'Space') {
        e.preventDefault();
        if (!this.keys.has('Space')) {
          this.triggerSpinJump();
        }
      }
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        if (!this.keys.has(code)) {
          this.triggerPush();
        }
      }
      this.keys.add(code);
    };
    this.keyupHandler = (e: KeyboardEvent) => {
      this.keys.delete(e.code);
    };
    this.blurHandler = () => {
      this.keys.clear();
    };
    this.visHandler = () => {
      if (document.hidden) this.keys.clear();
    };
    window.addEventListener('keydown', this.keydownHandler);
    window.addEventListener('keyup', this.keyupHandler);
    window.addEventListener('blur', this.blurHandler);
    document.addEventListener('visibilitychange', this.visHandler);
  }

  public detachKeyboard(): void {
    if (this.keydownHandler) {
      window.removeEventListener('keydown', this.keydownHandler);
      this.keydownHandler = null;
    }
    if (this.keyupHandler) {
      window.removeEventListener('keyup', this.keyupHandler);
      this.keyupHandler = null;
    }
    if (this.blurHandler) {
      window.removeEventListener('blur', this.blurHandler);
      this.blurHandler = null;
    }
    if (this.visHandler) {
      document.removeEventListener('visibilitychange', this.visHandler);
      this.visHandler = null;
    }
    this.keys.clear();
  }

  public setTouchInput(patch: Partial<IceSkatingTouchInput>): void {
    this.touchInput = { ...this.touchInput, ...patch };
  }

  public setSpinHeld(held: boolean): void {
    if (held && !this.touchSpinHeld) {
      this.triggerSpinJump();
    }
    this.touchSpinHeld = held;
  }

  public resetToPosition(pos: Vec3, yaw = Math.PI / 2): void {
    this.pos.set(pos.x, ICE_SURFACE_Y, pos.z);
    this.prevPos.copy(this.pos);
    this.vel.set(0, 0, 0);
    this.heading = yaw;
    this.visualYaw = yaw;
    this.rollAngle = 0;
    this.pitchAngle = 0;
    this.jumpHeight = 0;
    this.jumpVel = 0;
    this.isGrounded = true;
    this.isSpinning = false;
    this.airSpinAccum = 0;
    this.airFlipAccum = 0;
    this.clampInsideEllipse();
    this.applyTransformToTarget();
  }

  /**
   * Triggers a rhythmic skate push burst for manual boost feel.
   */
  public triggerPush(): void {
    if (!this.isGrounded || this.pushCooldown > 0) return;
    const speed = Math.hypot(this.vel.x, this.vel.z);
    // Slightly higher reward when tapped in rhythm with stride alternation (~0.32..0.75s)
    const sinceLast = this.elapsedTime - this.lastPushBoostAt;
    const rhythmBonus = sinceLast >= 0.3 && sinceLast <= 0.85 ? 1.32 : 1.0;
    const boost = 2.65 * rhythmBonus;
    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    this.vel.x += fx * boost;
    this.vel.z += fz * boost;
    this.clampSpeed();

    this.pushCooldown = 0.24;
    this.lastPushBoostAt = this.elapsedTime;
    this.stridePhase += Math.PI;
    this.spawnBurst(this.pos.x - fx * 0.35, ICE_SURFACE_Y + 0.08, this.pos.z - fz * 0.35, 8, false, speed * 0.25 + 1.2);
    this.callbacks.onIceSpray?.(0.45);
  }

  /**
   * Space / Trick button: launches a spin-jump into the air for 360°/720°+ combos!
   */
  public triggerSpinJump(): void {
    if (!this.isGrounded) return;
    this.isGrounded = false;
    this.jumpVel = JUMP_IMPULSE;
    this.isSpinning = true;
    this.airSpinAccum = 0;
    this.airFlipAccum = 0;
    this.airCarveBonus = this.isCarving && Math.hypot(this.vel.x, this.vel.z) > 4.2;

    this.spawnBurst(this.pos.x, ICE_SURFACE_Y + 0.08, this.pos.z, 12, false, 2.2);
    this.callbacks.onIceSpray?.(0.6);
  }

  /**
   * Spawns or updates glowing Editorial Craft slalom gate arches for active race/time-trial.
   */
  public setActiveGates(
    gates: SlalomGateDef[],
    nextGateIndex: number,
    raceActive: boolean,
    gatesPassedLocal = 0
  ): void {
    this.nextGateIndex = nextGateIndex;
    this.raceActive = raceActive;
    this.gatesPassedLocal = gatesPassedLocal;

    const structureChanged =
      gates.length !== this.gates.length ||
      gates.some(
        (g, idx) =>
          Math.abs(g.x - this.gates[idx].x) > 0.05 ||
          Math.abs(g.z - this.gates[idx].z) > 0.05
      );

    if (structureChanged) {
      this.clearGateVisuals();
      this.gates = gates.map((g) => ({ ...g }));
      for (const g of this.gates) {
        const vis = this.buildGateVisual(g);
        this.gateGroup.add(vis.group);
        this.gateVisuals.push(vis);
      }
    }

    this.gateGroup.visible = raceActive && this.gates.length > 0;
    this.arrowMesh.visible = raceActive && this.gates.length > 0;
    this.updateGateColors();
  }

  public clearGates(): void {
    this.raceActive = false;
    this.gateGroup.visible = false;
    this.arrowMesh.visible = false;
  }

  private clearGateVisuals(): void {
    for (const vis of this.gateVisuals) {
      this.gateGroup.remove(vis.group);
      vis.glowMat.dispose();
    }
    this.gateVisuals = [];
  }

  private buildGateVisual(def: SlalomGateDef): GateVisual {
    const group = new THREE.Group();
    group.position.set(def.x, ICE_SURFACE_Y, def.z);
    group.rotation.y = def.yaw;

    const halfW = def.width * 0.5;
    const glowMat = new THREE.MeshStandardMaterial({
      color: def.isStartFinish ? '#c24136' : '#f4efe6',
      emissive: new THREE.Color(def.isStartFinish ? '#c24136' : '#d4a259'),
      emissiveIntensity: def.isStartFinish ? 0.65 : 0.25,
      roughness: 0.28,
      metalness: 0.35,
      transparent: true,
      opacity: 0.92,
    });

    const leftBase = new THREE.Mesh(this.gateGeoBase, this.gateIronMat);
    leftBase.position.set(-halfW, 0.07, 0);
    group.add(leftBase);

    const rightBase = new THREE.Mesh(this.gateGeoBase, this.gateIronMat);
    rightBase.position.set(halfW, 0.07, 0);
    group.add(rightBase);

    const pillarMat = def.isStartFinish ? this.gateCrimsonMat : this.gateIronMat;
    const leftPillar = new THREE.Mesh(this.gateGeoPost, pillarMat);
    leftPillar.position.set(-halfW, 1.32, 0);
    leftPillar.castShadow = true;
    group.add(leftPillar);

    const rightPillar = new THREE.Mesh(this.gateGeoPost, pillarMat);
    rightPillar.position.set(halfW, 1.32, 0);
    rightPillar.castShadow = true;
    group.add(rightPillar);

    // Overhead glowing slalom crossbar arch
    const crossbar = new THREE.Mesh(this.gateGeoBar, glowMat);
    crossbar.scale.set(def.width + 0.16, 1, 1);
    crossbar.position.set(0, 2.55, 0);
    group.add(crossbar);

    // Floating brass lantern beacon diamond on top of arch
    const beaconMesh = new THREE.Mesh(this.gateGeoBeacon, glowMat);
    beaconMesh.position.set(0, 3.05, 0);
    group.add(beaconMesh);

    return {
      group,
      leftPillar,
      rightPillar,
      crossbar,
      glowMat,
      beaconMesh,
      def,
    };
  }

  private updateGateColors(): void {
    for (const vis of this.gateVisuals) {
      const idx = vis.def.index;
      const isNext = idx === this.nextGateIndex;
      if (isNext) {
        vis.glowMat.color.copy(this.brassColor);
        vis.glowMat.emissive.copy(this.brassColor);
        vis.glowMat.emissiveIntensity = 1.35;
        vis.glowMat.opacity = 1.0;
        vis.beaconMesh.visible = true;
      } else if (vis.def.isStartFinish) {
        vis.glowMat.color.copy(this.crimsonColor);
        vis.glowMat.emissive.copy(this.crimsonColor);
        vis.glowMat.emissiveIntensity = 0.5;
        vis.glowMat.opacity = 0.85;
        vis.beaconMesh.visible = true;
      } else if (idx < this.nextGateIndex) {
        vis.glowMat.color.copy(this.pineColor);
        vis.glowMat.emissive.copy(this.pineColor);
        vis.glowMat.emissiveIntensity = 0.35;
        vis.glowMat.opacity = 0.5;
        vis.beaconMesh.visible = false;
      } else {
        vis.glowMat.color.copy(this.icePaleColor);
        vis.glowMat.emissive.copy(this.brassColor);
        vis.glowMat.emissiveIntensity = 0.14;
        vis.glowMat.opacity = 0.52;
        vis.beaconMesh.visible = false;
      }
    }
  }

  private clampSpeed(): void {
    const s = Math.hypot(this.vel.x, this.vel.z);
    if (s > MAX_SKATE_SPEED) {
      const ratio = MAX_SKATE_SPEED / s;
      this.vel.x *= ratio;
      this.vel.z *= ratio;
    }
  }

  /**
   * Smoothly confines skater inside the oval rink dasher boards.
   * Slides tangentially along the wall rather than sticking dead.
   */
  private clampInsideEllipse(): boolean {
    const dx = this.pos.x - RINK_CENTER.x;
    const dz = this.pos.z - RINK_CENTER.z;
    const nx = dx / RINK_INNER_RX;
    const nz = dz / RINK_INNER_RZ;
    const d = Math.hypot(nx, nz);

    if (d <= 1.0) return false;

    const invD = 1 / d;
    this.pos.x = RINK_CENTER.x + dx * invD;
    this.pos.z = RINK_CENTER.z + dz * invD;

    // Outward ellipse normal = (dx / rx^2, dz / rz^2) normalized
    let normX = (dx * invD) / (RINK_INNER_RX * RINK_INNER_RX);
    let normZ = (dz * invD) / (RINK_INNER_RZ * RINK_INNER_RZ);
    const normLen = Math.hypot(normX, normZ);
    if (normLen > 1e-5) {
      normX /= normLen;
      normZ /= normLen;
    }

    const vDotN = this.vel.x * normX + this.vel.z * normZ;
    if (vDotN > 0) {
      // Soft dasher board graze bounce, preserve tangential glide!
      this.vel.x -= 1.32 * vDotN * normX;
      this.vel.z -= 1.32 * vDotN * normZ;
      this.vel.x *= 0.88;
      this.vel.z *= 0.88;

      if (vDotN > 2.2) {
        this.spawnBurst(this.pos.x, ICE_SURFACE_Y + 0.25, this.pos.z, 10, false, 1.9);
        this.callbacks.onIceSpray?.(0.5);
        // Hard wall slam mid-air bails unbanked spin
        if (!this.isGrounded && this.comboMultiplier > 0 && vDotN > 4.2) {
          this.triggerBail();
        }
      }
    }
    return true;
  }

  private awardTrick(trickName: string, spins: number, basePoints: number): void {
    this.comboMultiplier = Math.min(MAX_COMBO, this.comboMultiplier + 1);
    const gained = basePoints * this.comboMultiplier;
    this.comboPoints += gained;
    this.styleScore += gained;
    this.comboRemainingSec = COMBO_WINDOW_SEC;
    this.lastTrickName = trickName;
    this.lastTrickFlash = 1.0;

    this.spawnBurst(this.pos.x, ICE_SURFACE_Y + 0.25, this.pos.z, 18, true, 3.2);
    this.callbacks.onTrickLanded?.({
      trickName,
      spins,
      basePoints,
      multiplier: this.comboMultiplier,
      totalComboPoints: this.comboPoints,
    });
  }

  private triggerBail(): void {
    if (this.comboMultiplier > 0 || this.comboPoints > 0) {
      this.bailFlash = 1.0;
      this.lastTrickName = 'Denge Kaybı';
      this.callbacks.onTrickBail?.();
    }
    this.comboMultiplier = 0;
    this.comboPoints = 0;
    this.comboRemainingSec = 0;
    this.spawnBurst(this.pos.x, ICE_SURFACE_Y + 0.12, this.pos.z, 14, false, 2.4);
  }

  private spawnBurst(
    x: number,
    y: number,
    z: number,
    count: number,
    includeBrass: boolean,
    spreadSpeed: number
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
      const angle = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * spreadSpeed;
      p.active = true;
      p.x = x + (Math.random() - 0.5) * 0.24;
      p.y = y + Math.random() * 0.15;
      p.z = z + (Math.random() - 0.5) * 0.24;
      p.vx = Math.cos(angle) * spd;
      p.vy = 1.1 + Math.random() * 2.4;
      p.vz = Math.sin(angle) * spd;
      p.life = 0;
      p.maxLife = 0.34 + Math.random() * 0.32;
      p.size = 0.55 + Math.random() * 0.75;
      p.isBrass = includeBrass && i % 2 === 0;
    }
  }

  private spawnCarveSpray(sideSign: number, speed: number): void {
    const rightX = Math.cos(this.heading) * sideSign;
    const rightZ = -Math.sin(this.heading) * sideSign;
    const bladeX = this.pos.x + rightX * 0.25 - Math.sin(this.heading) * 0.25;
    const bladeZ = this.pos.z + rightZ * 0.25 - Math.cos(this.heading) * 0.25;

    const p = this.particles[this.particleCursor];
    this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
    const kick = clamp(speed * 0.34, 1.0, 3.6);
    p.active = true;
    p.x = bladeX;
    p.y = ICE_SURFACE_Y + 0.06;
    p.z = bladeZ;
    p.vx = rightX * kick + (Math.random() - 0.5) * 0.7;
    p.vy = 0.9 + Math.random() * 1.4;
    p.vz = rightZ * kick + (Math.random() - 0.5) * 0.7;
    p.life = 0;
    p.maxLife = 0.28 + Math.random() * 0.24;
    p.size = 0.45 + Math.random() * 0.55;
    p.isBrass = false;
  }

  private updateParticles(dt: number): void {
    let anyChanged = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChanged = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        this.dummy.position.set(0, -10, 0);
        this.dummy.scale.setScalar(0);
        this.dummy.updateMatrix();
        this.particleMesh.setMatrixAt(i, this.dummy.matrix);
        continue;
      }
      p.vy -= 7.8 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (p.y < ICE_SURFACE_Y + 0.02) {
        p.y = ICE_SURFACE_Y + 0.02;
        p.vy *= -0.22;
      }
      const t = 1 - p.life / p.maxLife;
      const scale = p.size * t;
      this.dummy.position.set(p.x, p.y, p.z);
      this.dummy.rotation.set(p.life * 6, p.life * 9, 0);
      this.dummy.scale.setScalar(scale);
      this.dummy.updateMatrix();
      this.particleMesh.setMatrixAt(i, this.dummy.matrix);
      this.particleMesh.setColorAt(i, p.isBrass ? this.brassColor : this.iceColor);
    }
    if (anyChanged) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) {
        this.particleMesh.instanceColor.needsUpdate = true;
      }
    }
  }

  public update(dtRaw: number): SkatingHudSnapshot {
    const dt = Math.min(Math.max(dtRaw, 0.001), 0.05);
    this.elapsedTime += dt;
    this.prevPos.copy(this.pos);

    if (this.pushCooldown > 0) this.pushCooldown = Math.max(0, this.pushCooldown - dt);
    if (this.carveTrickCooldown > 0) this.carveTrickCooldown = Math.max(0, this.carveTrickCooldown - dt);
    if (this.lastTrickFlash > 0) this.lastTrickFlash = Math.max(0, this.lastTrickFlash - dt * 1.6);
    if (this.bailFlash > 0) this.bailFlash = Math.max(0, this.bailFlash - dt * 2.0);

    // Read combined keyboard + mobile touch input
    let throttle = this.touchInput.throttle;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) throttle += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) throttle -= 1;
    throttle = clamp(throttle, -1, 1);

    let steer = this.touchInput.steer;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) steer += 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) steer -= 1;
    steer = clamp(steer, -1, 1);

    const carveHeld =
      this.touchInput.carve || this.keys.has('KeyC') || this.keys.has('ShiftLeft') || this.keys.has('ShiftRight');
    const spinHeld = this.touchSpinHeld || this.keys.has('Space');

    if (this.touchInput.push && this.pushCooldown <= 0) {
      this.triggerPush();
    }

    const currentSpeed = Math.hypot(this.vel.x, this.vel.z);

    // Steering & carving bank
    const turnRate = carveHeld ? CARVE_TURN_RATE : BASE_TURN_RATE;
    const speedTurnFactor = clamp(0.6 + currentSpeed / 8.5, 0.6, 1.35);
    this.heading += steer * turnRate * speedTurnFactor * dt;

    const fx = Math.sin(this.heading);
    const fz = Math.cos(this.heading);
    const rx = Math.cos(this.heading);
    const rz = -Math.sin(this.heading);

    // Forward/back velocity & lateral slip decomposition
    let forwardSpeed = this.vel.x * fx + this.vel.z * fz;
    let lateralSpeed = this.vel.x * rx + this.vel.z * rz;

    if (this.isGrounded) {
      if (throttle > 0.05) {
        // Rhythmic push cadence: alternating left/right stride gives smooth glide surges!
        const strideFreq = 2.6 + clamp(currentSpeed / 12, 0, 1.5);
        this.stridePhase += dt * strideFreq * Math.PI;
        const pulse = 0.72 + 0.48 * Math.abs(Math.sin(this.stridePhase));
        forwardSpeed += throttle * PUSH_ACCEL * pulse * dt;
      } else if (throttle < -0.05) {
        if (forwardSpeed > 0.3) {
          forwardSpeed += throttle * BRAKE_DECEL * dt;
        } else {
          forwardSpeed += throttle * (PUSH_ACCEL * 0.45) * dt;
        }
      }

      // Low-friction ice glide drag
      const dragFactor = Math.exp(-(carveHeld ? ICE_COAST_DRAG * 1.9 : ICE_COAST_DRAG) * dt);
      forwardSpeed *= dragFactor;

      // Blade edge grip cuts lateral drift smoothly (stronger when carving!)
      const edgeGrip = carveHeld ? CARVE_LATERAL_GRIP : NORMAL_LATERAL_GRIP;
      lateralSpeed *= Math.exp(-edgeGrip * dt);

      this.vel.x = fx * forwardSpeed + rx * lateralSpeed;
      this.vel.z = fz * forwardSpeed + rz * lateralSpeed;
      this.clampSpeed();

      // Detect sharp carving turn & spawn ice-spray burst!
      const sharpCarve =
        Math.abs(steer) > 0.25 &&
        currentSpeed > 3.1 &&
        (carveHeld || Math.abs(lateralSpeed) > 0.85);
      this.isCarving = sharpCarve;

      if (sharpCarve) {
        this.sprayAccum += dt * (carveHeld ? 38 : 22);
        while (this.sprayAccum >= 1) {
          this.sprayAccum -= 1;
          this.spawnCarveSpray(steer > 0 ? -1 : 1, currentSpeed);
        }
        this.callbacks.onIceSpray?.(carveHeld ? 0.8 : 0.45);

        if (carveHeld && currentSpeed > 6.2 && this.carveTrickCooldown <= 0) {
          this.carveTrickCooldown = 3.2;
          this.awardTrick('Keskin Viraj', 0, 80);
        }
      } else {
        this.sprayAccum = 0;
      }
    } else {
      this.isCarving = false;
      // Preserve air momentum nicely with minimal air resistance
      const airDrag = Math.exp(-0.18 * dt);
      this.vel.x *= airDrag;
      this.vel.z *= airDrag;
    }

    // Advance XZ position & smoothly confine inside oval dasher boards
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.clampInsideEllipse();

    // Jump & Space spin-jump trick combo physics
    if (!this.isGrounded) {
      this.jumpVel -= GRAVITY * dt;
      this.jumpHeight += this.jumpVel * dt;

      const spinRate = spinHeld ? AIR_SPIN_SPEED : AIR_SPIN_SPEED * 0.45;
      this.airSpinAccum += spinRate * dt;
      this.airFlipAccum += (spinHeld ? Math.PI * 0.85 : 0) * dt;
      this.visualYaw = this.heading + this.airSpinAccum;
      this.pitchAngle = Math.sin(this.airFlipAccum) * 0.34;

      if (this.jumpHeight <= 0) {
        this.jumpHeight = 0;
        this.jumpVel = 0;
        this.isGrounded = true;
        this.isSpinning = false;
        this.pitchAngle = 0;

        // Evaluate completed 360° spins
        const fullSpins = Math.floor((this.airSpinAccum + 0.55) / (Math.PI * 2));
        if (fullSpins >= 1) {
          const trickName =
            fullSpins >= 3
              ? '1080° Ustası'
              : fullSpins === 2
                ? '720° İkili Tur'
                : this.airCarveBonus
                  ? 'Buz Sıçraması 360°'
                  : '360° Piruet';
          const basePts = fullSpins >= 3 ? 420 : fullSpins === 2 ? 250 : this.airCarveBonus ? 180 : 120;
          this.awardTrick(trickName, fullSpins, basePts);
        } else if (this.airSpinAccum > Math.PI * 0.72) {
          this.triggerBail();
        }
        this.airSpinAccum = 0;
        this.airFlipAccum = 0;
        this.visualYaw = this.heading;
      }
    } else {
      this.visualYaw = lerp(this.visualYaw, this.heading, 1 - Math.exp(-14 * dt));
      const targetRoll =
        steer * clamp(currentSpeed / 8.0, 0.25, 1.0) * (this.isCarving ? 0.42 : 0.24) +
        (throttle > 0.1 ? Math.sin(this.stridePhase) * 0.065 : 0);
      this.rollAngle = lerp(this.rollAngle, targetRoll, 1 - Math.exp(-11 * dt));
      this.pitchAngle = lerp(this.pitchAngle, throttle > 0.1 ? 0.12 : 0.02, 1 - Math.exp(-9 * dt));
    }

    // Combo window decay
    if (this.comboRemainingSec > 0) {
      this.comboRemainingSec = Math.max(0, this.comboRemainingSec - dt);
      if (this.comboRemainingSec === 0) {
        this.comboMultiplier = 0;
        this.comboPoints = 0;
      }
    }

    // Slalom gate animations & local proximity preview
    let distanceToNextGate = 0;
    if (this.raceActive && this.gateVisuals.length > 0) {
      const nextGate = this.gates[this.nextGateIndex];
      if (nextGate) {
        const dx = nextGate.x - this.pos.x;
        const dz = nextGate.z - this.pos.z;
        distanceToNextGate = Math.hypot(dx, dz);

        // Direction arrow on ice pointing smoothly toward active gate
        this.arrowMesh.position.set(
          this.pos.x + (dx / Math.max(0.01, distanceToNextGate)) * 1.35,
          ICE_SURFACE_Y + 0.045,
          this.pos.z + (dz / Math.max(0.01, distanceToNextGate)) * 1.35
        );
        this.arrowMesh.rotation.y = Math.atan2(dx, dz);
        this.arrowMat.opacity = 0.65 + 0.3 * Math.sin(this.elapsedTime * 5.2);

        if (distanceToNextGate <= nextGate.width * 0.62) {
          this.spawnBurst(nextGate.x, ICE_SURFACE_Y + 1.2, nextGate.z, 16, true, 3.0);
          this.callbacks.onGateCrossed?.(nextGate.index, this.pos.x, this.pos.z);
        }
      }

      for (const vis of this.gateVisuals) {
        if (vis.def.index === this.nextGateIndex) {
          vis.beaconMesh.rotation.y = this.elapsedTime * 2.6;
          vis.beaconMesh.position.y = 3.05 + Math.sin(this.elapsedTime * 4.2) * 0.12;
          vis.glowMat.emissiveIntensity = 1.15 + Math.sin(this.elapsedTime * 6.0) * 0.32;
        } else if (vis.def.isStartFinish) {
          vis.beaconMesh.rotation.y = this.elapsedTime * 1.1;
        }
      }
    }

    this.applyTransformToTarget();
    this.updateParticles(dt);

    // Throttled telemetry emit (~18 Hz) to server
    this.telemetryTimer += dt;
    if (this.telemetryTimer >= 0.055) {
      this.telemetryTimer = 0;
      this.callbacks.onTelemetry?.({
        x: this.pos.x,
        y: ICE_SURFACE_Y + this.jumpHeight,
        z: this.pos.z,
        rotY: this.visualYaw,
        speed: Math.hypot(this.vel.x, this.vel.z),
        carving: this.isCarving,
        trickActive: !this.isGrounded,
      });
    }

    const hudSnapshot = this.buildHudSnapshot(distanceToNextGate);
    this.hudTimer += dt;
    if (this.hudTimer >= 0.06) {
      this.hudTimer = 0;
      this.callbacks.onHudUpdate?.(hudSnapshot);
    }

    return hudSnapshot;
  }

  private applyTransformToTarget(): void {
    if (!this.targetObject) return;
    this.targetObject.position.set(this.pos.x, ICE_SURFACE_Y + this.jumpHeight, this.pos.z);
    this.targetObject.rotation.order = 'YXZ';
    this.targetObject.rotation.set(this.pitchAngle, this.visualYaw, this.rollAngle);
  }

  private buildHudSnapshot(distanceToNextGate: number): SkatingHudSnapshot {
    const speedMps = Math.hypot(this.vel.x, this.vel.z);
    return {
      speedKmh: speedMps * 3.6,
      speedMps,
      isGrounded: this.isGrounded,
      isCarving: this.isCarving,
      isSpinning: this.isSpinning,
      stridePhase: this.stridePhase,
      comboMultiplier: this.comboMultiplier,
      comboPoints: this.comboPoints,
      comboProgress: this.comboRemainingSec / COMBO_WINDOW_SEC,
      styleScore: this.styleScore,
      lastTrickName: this.lastTrickName,
      lastTrickFlash: this.lastTrickFlash,
      bailFlash: this.bailFlash,
      gatesPassedLocal: this.gatesPassedLocal,
      nextGateIndex: this.nextGateIndex,
      distanceToNextGate,
    };
  }

  public getPosition(): Vec3 {
    return { x: this.pos.x, y: ICE_SURFACE_Y + this.jumpHeight, z: this.pos.z };
  }

  public getTelemetry(): SkatingTelemetryPayload {
    return {
      x: this.pos.x,
      y: ICE_SURFACE_Y + this.jumpHeight,
      z: this.pos.z,
      rotY: this.visualYaw,
      speed: Math.hypot(this.vel.x, this.vel.z),
      carving: this.isCarving,
      trickActive: !this.isGrounded,
    };
  }

  public dispose(): void {
    this.detachKeyboard();
    this.clearGateVisuals();
    for (const d of this.disposables) {
      d.dispose();
    }
    this.disposables.length = 0;
    if (this.scene) {
      this.scene.remove(this.group);
    }
  }
}

export default IceSkatingController;
