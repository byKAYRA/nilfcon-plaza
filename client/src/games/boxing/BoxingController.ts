import * as THREE from 'three';
import { VENUES, type Vec3 } from '@nilfcon/shared';
import type { SoundEngine } from '@/audio/SoundEngine';
import type { NetworkClient } from '@/network/NetworkClient';

export type BoxingPunchType = 'jab' | 'cross' | 'uppercut';
export type BoxingCorner = 'red' | 'blue';
export type BoxingAnimAction =
  | 'idle'
  | 'jab'
  | 'cross'
  | 'uppercut'
  | 'guard'
  | 'dodge'
  | 'hit_recoil'
  | 'knockdown';

export interface BoxingEuler {
  x: number;
  y: number;
  z: number;
}

export interface BoxingPose {
  torsoY: number;
  torsoPitch: number;
  torsoYaw: number;
  torsoRoll: number;
  headPitch: number;
  headYaw: number;
  headRoll: number;
  leftShoulder: BoxingEuler;
  leftElbow: BoxingEuler;
  rightShoulder: BoxingEuler;
  rightElbow: BoxingEuler;
  guardShieldOpacity: number;
  fallProgress: number;
}

export const BOXING_ANIM_DURATIONS: Record<Exclude<BoxingAnimAction, 'idle' | 'guard' | 'knockdown'>, number> = {
  jab: 0.28,
  cross: 0.42,
  uppercut: 0.48,
  dodge: 0.36,
  hit_recoil: 0.32,
};

export type BoxingPhase =
  | 'waiting'
  | 'countdown'
  | 'fighting'
  | 'knockdown'
  | 'round_end'
  | 'finished';

export type BoxingWinReason = 'ko' | 'tko' | 'decision' | 'draw' | 'forfeit' | null;

export interface BoxingMoveClientSpec {
  id: BoxingPunchType;
  labelTr: string;
  keyHint: string;
  staminaCost: number;
  cooldownSec: number;
  hitStopSec: number;
  bagScore: number;
  bagImpulse: number;
}

export const BOXING_CLIENT_MOVES: Record<BoxingPunchType, BoxingMoveClientSpec> = {
  jab: {
    id: 'jab',
    labelTr: 'Direkt',
    keyHint: 'J',
    staminaCost: 10,
    cooldownSec: 0.36,
    hitStopSec: 0.045,
    bagScore: 10,
    bagImpulse: 4.4,
  },
  cross: {
    id: 'cross',
    labelTr: 'Kroşe',
    keyHint: 'K',
    staminaCost: 20,
    cooldownSec: 0.68,
    hitStopSec: 0.08,
    bagScore: 22,
    bagImpulse: 7.4,
  },
  uppercut: {
    id: 'uppercut',
    labelTr: 'Aparkat',
    keyHint: 'L',
    staminaCost: 30,
    cooldownSec: 1.08,
    hitStopSec: 0.12,
    bagScore: 36,
    bagImpulse: 10.2,
  },
};

export const BOXING_RING_CENTER = VENUES.boxing.center; // { x: -60, y: 0, z: -56 }
export const BOXING_RING_ROTATION_Y = Math.PI / 4; // Matches VenueArchitectures.buildBoxingRing()
export const BOXING_RING_MAT_Y = 1.0; // Top surface of canvas top (y=0.94, height=0.12)
export const BOXING_RING_BOUND_HALF = 3.1; // Safe interior inside ±4.12 ropes
export const BOXING_MIN_SEPARATION = 0.86;
export const BOXING_MOVE_SPEED = 4.2;
export const BOXING_DODGE_COOLDOWN_SEC = 0.72;
export const BOXING_BAG_COMBO_WINDOW_MS = 2600;

/**
 * Local coordinates of the heavy bag inside Venue_Boxing matching VenueArchitectures.ts exactly:
 * VenueArchitectures.buildBoxingRing() places bagFrame at (6.2, 0, 2.0) with bagHangX = -0.35,
 * overhead bfArm at y = 2.96 (h = 0.18 -> bottom hanger at y = 2.87), and static heavyBag at (-0.35, 1.85, 0)
 * -> ring-local pivot (5.85, 2.87, 2.0) and center (5.85, 1.85, 2.0).
 * VenueArchitectures also exposes `heavyBagPosition` (THREE.Vector3) for direct world lookup.
 */
export const BOXING_BAG_PIVOT_LOCAL: Vec3 = { x: 5.85, y: 2.87, z: 2.0 };
export const BOXING_BAG_CENTER_LOCAL: Vec3 = { x: 5.85, y: 1.85, z: 2.0 };

const COS_RING = Math.cos(BOXING_RING_ROTATION_Y);
const SIN_RING = Math.sin(BOXING_RING_ROTATION_Y);

export function ringLocalToWorld(lx: number, ly: number, lz: number): Vec3 {
  return {
    x: BOXING_RING_CENTER.x + lx * COS_RING + lz * SIN_RING,
    y: BOXING_RING_CENTER.y + ly,
    z: BOXING_RING_CENTER.z - lx * SIN_RING + lz * COS_RING,
  };
}

export function worldToRingLocal(wx: number, wz: number): { x: number; z: number } {
  const dx = wx - BOXING_RING_CENTER.x;
  const dz = wz - BOXING_RING_CENTER.z;
  return {
    x: dx * COS_RING - dz * SIN_RING,
    z: dx * SIN_RING + dz * COS_RING,
  };
}

export interface BoxingFighterSnapshot {
  playerId: string;
  name: string;
  seatIndex: 0 | 1;
  corner: BoxingCorner;
  connected: boolean;
  readyForRematch: boolean;
  hp: number;
  maxHp: number;
  stamina: number;
  maxStamina: number;
  x: number;
  z: number;
  rotationY: number;
  guarding: boolean;
  guardBreakSec: number;
  dodgingSec: number;
  dodgeCooldownSec: number;
  hitStunSec: number;
  attackCooldownSec: number;
  lastPunch: BoxingPunchType | null;
  knockedDown: boolean;
  recoverProgress: number;
  knockdownsThisRound: number;
  totalKnockdowns: number;
  comboCount: number;
  hitsLanded: number;
  damageDealt: number;
  roundDamageDealt: number;
  roundHitsLanded: number;
}

export interface BoxingRoundScore {
  round: number;
  red: number;
  blue: number;
}

export interface BoxingBagState {
  hits: number;
  score: number;
  combo: number;
  maxCombo: number;
  bestScore: number;
  lastPunch: BoxingPunchType | null;
  lastPower: number;
  comboRemainingMs: number;
}

export interface BoxingBagLeaderEntry {
  playerId: string;
  name: string;
  bestScore: number;
  maxCombo: number;
}

export interface BoxingEventPayload {
  eventId: number;
  kind: string;
  timestampMs: number;
  actorId?: string;
  targetId?: string;
  punch?: BoxingPunchType;
  damage?: number;
  critical?: boolean;
  count?: number;
  hitStopSec?: number;
  impactLocal?: Vec3;
  messageTr: string;
}

export type BoxingScreenFlash = 'none' | 'hit' | 'hurt' | 'block' | 'dodge' | 'ko';

export interface BoxingHUDState {
  activeMode: 'none' | 'ring' | 'bag';
  tableId: string;
  phase: BoxingPhase;
  round: number;
  totalRounds: number;
  roundTimeLeftSec: number;
  countdownLeftSec: number;
  restTimeLeftSec: number;
  pausedByDisconnect: boolean;
  myPlayerId: string | null;
  mySeatIndex: 0 | 1 | null;
  myCorner: BoxingCorner | null;
  fighters: [BoxingFighterSnapshot | null, BoxingFighterSnapshot | null];
  knockdownTargetId: string | null;
  knockdownCount: number;
  scorecards: BoxingRoundScore[];
  winnerId: string | null;
  winnerName: string | null;
  winnerCorner: BoxingCorner | null;
  winReason: BoxingWinReason;
  calloutText: string | null;
  calloutTone: 'brass' | 'ember' | 'pine' | 'frost';
  screenFlash: BoxingScreenFlash;
  hitStopActive: boolean;
  bagNear: boolean;
  bag: BoxingBagState;
  bagLeaderboard: BoxingBagLeaderEntry[];
  localCooldowns: {
    jab: number; // 0..1 remaining ratio
    cross: number;
    uppercut: number;
    dodge: number;
  };
  guardActive: boolean;
}

interface BurstParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  age: number;
  life: number;
  gravity: number;
  baseScale: number;
  grow: boolean;
}

interface ShockRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  life: number;
  maxScale: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function easeOutCubic(t: number): number {
  const c = clamp(t, 0, 1);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutQuad(t: number): number {
  const c = clamp(t, 0, 1);
  return c < 0.5 ? 2 * c * c : 1 - Math.pow(-2 * c + 2, 2) / 2;
}

/**
 * Pure articulated boxing pose solver driving jab, cross, uppercut, guard,
 * dodge, hit recoil, and knockdown with hip twist, shoulder drive, and elbow bends.
 * Coordinates: local +Z forward, +Y up, +X right side of fighter.
 */
export function computeBoxingPose(
  action: BoxingAnimAction,
  progress: number,
  dodgeDir = 1,
  idleTimeSec = 0
): BoxingPose {
  const p = clamp(progress, 0, 1);
  const breathe = Math.sin(idleTimeSec * 4.2) * 0.024;
  const sway = Math.sin(idleTimeSec * 2.1) * 0.04;

  // Baseline orthodox boxing stance (left lead, right rear protecting chin)
  const pose: BoxingPose = {
    torsoY: breathe,
    torsoPitch: 0.06,
    torsoYaw: -0.18 + sway * 0.5,
    torsoRoll: sway * 0.35,
    headPitch: 0.08,
    headYaw: 0.12,
    headRoll: 0,
    leftShoulder: { x: -0.68, y: 0.22, z: -0.22 },
    leftElbow: { x: -1.18, y: 0.12, z: 0.18 },
    rightShoulder: { x: -0.78, y: -0.24, z: 0.26 },
    rightElbow: { x: -1.36, y: -0.16, z: -0.2 },
    guardShieldOpacity: 0,
    fallProgress: 0,
  };

  switch (action) {
    case 'jab': {
      // Quick straight lead (left) punch snap -> crisp retract
      const ext = p < 0.2 ? easeOutCubic(p / 0.2) : p < 0.34 ? 1 : 1 - easeInOutQuad((p - 0.34) / 0.66);
      pose.torsoY = breathe - ext * 0.03;
      pose.torsoPitch = 0.06 + ext * 0.1;
      pose.torsoYaw = -0.18 - ext * 0.24;
      pose.headPitch = 0.1;
      pose.headYaw = 0.18 + ext * 0.16;
      // Left arm snaps straight forward along +Z
      pose.leftShoulder = {
        x: -0.68 - ext * 0.9,
        y: 0.22 - ext * 0.16,
        z: -0.22 + ext * 0.18,
      };
      pose.leftElbow = {
        x: -1.18 + ext * 1.12,
        y: 0.12 - ext * 0.12,
        z: 0.18 - ext * 0.14,
      };
      // Right glove stays glued tightly to chin
      pose.rightShoulder = { x: -0.92, y: -0.3, z: 0.22 };
      pose.rightElbow = { x: -1.48, y: -0.2, z: -0.28 };
      break;
    }

    case 'cross': {
      // Rear (right) power straight with strong hip & torso twist
      const ext = p < 0.26 ? easeOutCubic(p / 0.26) : p < 0.44 ? 1 : 1 - easeInOutQuad((p - 0.44) / 0.56);
      pose.torsoY = breathe - ext * 0.05;
      pose.torsoPitch = 0.06 + ext * 0.18;
      pose.torsoYaw = -0.18 + ext * 0.68; // Strong hip twist into power hand
      pose.torsoRoll = -ext * 0.12;
      pose.headYaw = 0.12 - ext * 0.36;
      pose.headPitch = 0.12;
      // Rear arm drives straight forward through target
      pose.rightShoulder = {
        x: -0.78 - ext * 0.84,
        y: -0.24 + ext * 0.18,
        z: 0.26 - ext * 0.2,
      };
      pose.rightElbow = {
        x: -1.36 + ext * 1.3,
        y: -0.16 + ext * 0.16,
        z: -0.2 + ext * 0.18,
      };
      // Lead glove pulls back protecting cheek
      pose.leftShoulder = { x: -0.92, y: 0.34, z: -0.26 };
      pose.leftElbow = { x: -1.48, y: 0.22, z: 0.3 };
      break;
    }

    case 'uppercut': {
      // Coiled crouch dip -> explosive rising arc punch
      if (p < 0.28) {
        const dip = easeInOutQuad(p / 0.28);
        pose.torsoY = -0.18 * dip;
        pose.torsoPitch = 0.06 + 0.2 * dip;
        pose.torsoYaw = -0.18 - 0.24 * dip;
        pose.torsoRoll = 0.14 * dip;
        pose.rightShoulder = { x: -0.18 + 0.24 * dip, y: -0.18, z: 0.36 };
        pose.rightElbow = { x: -1.25 - 0.28 * dip, y: -0.1, z: -0.15 };
        pose.leftShoulder = { x: -0.9, y: 0.32, z: -0.24 };
        pose.leftElbow = { x: -1.48, y: 0.2, z: 0.28 };
      } else {
        const upT = (p - 0.28) / 0.72;
        const arc = upT < 0.35 ? easeOutCubic(upT / 0.35) : 1 - easeInOutQuad((upT - 0.35) / 0.65);
        pose.torsoY = -0.18 * (1 - arc) + 0.08 * arc;
        pose.torsoPitch = 0.26 * (1 - arc) - 0.12 * arc;
        pose.torsoYaw = -0.42 + 0.92 * arc;
        pose.torsoRoll = 0.14 * (1 - arc) - 0.16 * arc;
        pose.headPitch = -0.06 * arc;
        // Rising curved uppercut trajectory from low under-hip up to chin height
        pose.rightShoulder = {
          x: 0.06 - arc * 1.98,
          y: -0.18 + arc * 0.26,
          z: 0.36 - arc * 0.32,
        };
        pose.rightElbow = {
          x: -1.53 + arc * 0.42,
          y: -0.1 + arc * 0.24,
          z: -0.15 - arc * 0.12,
        };
        pose.leftShoulder = { x: -0.96, y: 0.36, z: -0.28 };
        pose.leftElbow = { x: -1.52, y: 0.24, z: 0.32 };
      }
      break;
    }

    case 'guard': {
      // High tight earmuff guard protecting chin and temple
      pose.torsoY = -0.06 + breathe * 0.4;
      pose.torsoPitch = 0.16;
      pose.torsoYaw = 0;
      pose.torsoRoll = 0;
      pose.headPitch = 0.24;
      pose.headYaw = 0;
      pose.leftShoulder = { x: -1.18, y: 0.44, z: 0.14 };
      pose.leftElbow = { x: -1.42, y: 0.22, z: 0.28 };
      pose.rightShoulder = { x: -1.18, y: -0.44, z: -0.14 };
      pose.rightElbow = { x: -1.42, y: -0.22, z: -0.28 };
      pose.guardShieldOpacity = 0.72;
      break;
    }

    case 'dodge': {
      // Crisp lateral slip lean away from incoming centerline punch
      const lean = Math.sin(p * Math.PI);
      const dir = dodgeDir >= 0 ? 1 : -1;
      pose.torsoY = -0.17 * lean;
      pose.torsoPitch = 0.14 * lean;
      pose.torsoYaw = -0.2 * dir * lean;
      pose.torsoRoll = 0.48 * dir * lean;
      pose.headRoll = 0.26 * dir * lean;
      pose.headPitch = 0.12;
      pose.leftShoulder = { x: -0.96, y: 0.34, z: -0.22 };
      pose.leftElbow = { x: -1.46, y: 0.2, z: 0.24 };
      pose.rightShoulder = { x: -0.96, y: -0.34, z: 0.22 };
      pose.rightElbow = { x: -1.46, y: -0.2, z: -0.24 };
      break;
    }

    case 'hit_recoil': {
      // Immediate sharp snap back of head & torso
      const snap = p < 0.24 ? easeOutCubic(p / 0.24) : 1 - easeInOutQuad((p - 0.24) / 0.76);
      pose.torsoY = -0.05 * snap;
      pose.torsoPitch = -0.32 * snap;
      pose.torsoYaw = -0.18 + 0.28 * snap;
      pose.torsoRoll = -0.14 * snap;
      pose.headPitch = -0.46 * snap;
      pose.headYaw = 0.28 * snap;
      pose.leftShoulder = { x: -0.45 + 0.2 * snap, y: 0.1, z: -0.58 * snap - 0.18 };
      pose.leftElbow = { x: -0.9 + 0.4 * snap, y: 0.1, z: 0.1 };
      pose.rightShoulder = { x: -0.45 + 0.2 * snap, y: -0.1, z: 0.58 * snap + 0.18 };
      pose.rightElbow = { x: -0.9 + 0.4 * snap, y: -0.1, z: -0.1 };
      break;
    }

    case 'knockdown': {
      // Clean staged fall onto the canvas mat (stagger -> drop -> bounce settle)
      let fall = 0;
      if (p < 0.26) {
        fall = (p / 0.26) * 0.18;
      } else if (p < 0.74) {
        const dropT = (p - 0.26) / 0.48;
        fall = 0.18 + dropT * dropT * 0.82;
      } else {
        const bounceT = (p - 0.74) / 0.26;
        fall = 1 - Math.sin(bounceT * Math.PI) * 0.08 * (1 - bounceT);
      }
      pose.fallProgress = fall;
      pose.torsoY = -0.72 * fall;
      pose.torsoPitch = -1.48 * fall;
      pose.torsoRoll = 0.12 * fall;
      pose.headPitch = -0.28 * fall;
      pose.leftShoulder = { x: -0.3 + 0.25 * fall, y: 0.2, z: -0.25 - 0.85 * fall };
      pose.leftElbow = { x: -0.5 * (1 - fall * 0.7), y: 0, z: 0 };
      pose.rightShoulder = { x: -0.3 + 0.25 * fall, y: -0.2, z: 0.25 + 0.85 * fall };
      pose.rightElbow = { x: -0.5 * (1 - fall * 0.7), y: 0, z: 0 };
      break;
    }

    case 'idle':
    default:
      break;
  }

  return pose;
}

interface FighterAnimTrack {
  action: BoxingAnimAction;
  elapsed: number;
  duration: number;
  dodgeDir: number;
  lastPose: BoxingPose;
}

interface FighterGloveRig {
  corner: BoxingCorner;
  root: THREE.Group;
  hipGroup: THREE.Group;
  torsoPivot: THREE.Group;
  leftShoulderPivot: THREE.Group;
  leftElbowPivot: THREE.Group;
  rightShoulderPivot: THREE.Group;
  rightElbowPivot: THREE.Group;
  guardShield: THREE.Mesh;
  guardMat: THREE.MeshBasicMaterial;
}

function emptyBagState(): BoxingBagState {
  return {
    hits: 0,
    score: 0,
    combo: 0,
    maxCombo: 0,
    bestScore: 0,
    lastPunch: null,
    lastPower: 0,
    comboRemainingMs: 0,
  };
}

export interface BoxingControllerOptions {
  scene: THREE.Scene;
  soundEngine?: SoundEngine | null;
  network?: NetworkClient | null;
  tableId?: string;
  myPlayerId?: string | null;
  heavyBagPosition?: Vec3 | THREE.Vector3 | null;
}

/**
 * Client-side controller for NilfCon Boks Ringi:
 * - Ring-boundary fighter movement anchored to VENUES.boxing.center ({x:-32,y:0,z:-32}).
 * - Articulated pendulum physics punching bag beside the ring (swaps seamlessly over static bag mesh).
 * - Punch hit-stop freeze frames, micro camera shake, spark bursts & star-burst heavy-hit pops.
 * - Full keyboard + mobile touch input API. Zero AI bots!
 */
export class BoxingController {
  private readonly scene: THREE.Scene;
  private readonly soundEngine: SoundEngine | null;
  private readonly network: NetworkClient | null;
  private readonly tableId: string;
  private myPlayerId: string | null;

  private readonly fxGroup = new THREE.Group();
  private readonly particles: BurstParticle[] = [];
  private readonly rings: ShockRing[] = [];
  private readonly sharedSparkGeo = new THREE.OctahedronGeometry(0.055, 0);
  private readonly sharedStarGeo = new THREE.OctahedronGeometry(0.11, 0);
  private readonly sharedRingGeo = new THREE.RingGeometry(0.14, 0.23, 20);
  private readonly disposedGeos: THREE.BufferGeometry[] = [];
  private readonly disposedMats: THREE.Material[] = [];

  // Swinging punching bag rig replacing static Venue_Boxing bag & chain while mounted
  private bagPivot: THREE.Group | null = null;
  private bagPivotWorld = new THREE.Vector3();
  private staticBagRef: THREE.Object3D | null = null;
  private staticBagChainRef: THREE.Object3D | null = null;
  private bagAngleX = 0;
  private bagAngleZ = 0;
  private bagVelX = 0;
  private bagVelZ = 0;
  private bagBounceY = 0;
  private bagBounceVelY = 0;
  private bagFlashTimer = 0;
  private bagMat: THREE.MeshStandardMaterial | null = null;

  // Articulated boxing glove/forearm rigs & animation state tracks (real players only, ZERO AI bots)
  private fighterRigs: [FighterGloveRig, FighterGloveRig];
  private animTracks: [FighterAnimTrack, FighterAnimTrack];
  private animClockSec = 0;
  private nextDodgeDir = 1;

  // Juice timers
  private hitStopTimer = 0;
  private shakeTimer = 0;
  private shakeDuration = 0.2;
  private shakeIntensity = 0;
  private readonly shakeOffset = new THREE.Vector3();
  private flashTimer = 0;
  private calloutTimer = 0;
  private lastSeenEventId = 0;

  // Local fighter movement & inputs
  private localX = -1.85;
  private localZ = 1.85;
  private localRotY = Math.atan2(1, -1);
  private mobileMoveX = 0;
  private mobileMoveZ = 0;
  private heldKeys = new Set<string>();
  private guardHeld = false;
  private lastMoveSendMs = 0;
  private localAttackCd = { jab: 0, cross: 0, uppercut: 0, dodge: 0 };
  private lastLocalBagHitMs = 0;
  private bagWorldCenter: Vec3;

  // State snapshots & listeners
  private state: BoxingHUDState;
  private listeners = new Set<(snapshot: BoxingHUDState) => void>();
  private emitTimer = 0;
  private dirty = true;
  private disposed = false;

  // Unsubscribe handles
  private unsubGameState: (() => void) | null = null;
  private unsubKeyDown: ((e: KeyboardEvent) => void) | null = null;
  private unsubKeyUp: ((e: KeyboardEvent) => void) | null = null;
  private unsubBlur: (() => void) | null = null;
  private unsubVis: (() => void) | null = null;

  constructor(opts: BoxingControllerOptions) {
    this.scene = opts.scene;
    this.soundEngine = opts.soundEngine ?? null;
    this.network = opts.network ?? null;
    this.tableId = opts.tableId ?? 'boxing-1';
    this.myPlayerId = opts.myPlayerId ?? null;

    this.bagWorldCenter = opts.heavyBagPosition
      ? { x: opts.heavyBagPosition.x, y: opts.heavyBagPosition.y, z: opts.heavyBagPosition.z }
      : ringLocalToWorld(
          BOXING_BAG_CENTER_LOCAL.x,
          BOXING_BAG_CENTER_LOCAL.y,
          BOXING_BAG_CENTER_LOCAL.z
        );

    this.fxGroup.name = 'BoxingFXGroup';
    this.scene.add(this.fxGroup);

    this.state = {
      activeMode: 'none',
      tableId: this.tableId,
      phase: 'waiting',
      round: 1,
      totalRounds: 3,
      roundTimeLeftSec: 60,
      countdownLeftSec: 3,
      restTimeLeftSec: 8,
      pausedByDisconnect: false,
      myPlayerId: this.myPlayerId,
      mySeatIndex: null,
      myCorner: null,
      fighters: [null, null],
      knockdownTargetId: null,
      knockdownCount: 0,
      scorecards: [],
      winnerId: null,
      winnerName: null,
      winnerCorner: null,
      winReason: null,
      calloutText: null,
      calloutTone: 'brass',
      screenFlash: 'none',
      hitStopActive: false,
      bagNear: false,
      bag: emptyBagState(),
      bagLeaderboard: [],
      localCooldowns: { jab: 0, cross: 0, uppercut: 0, dodge: 0 },
      guardActive: false,
    };

    this.animTracks = [
      { action: 'idle', elapsed: 0, duration: 0, dodgeDir: 1, lastPose: computeBoxingPose('idle', 0) },
      { action: 'idle', elapsed: 0, duration: 0, dodgeDir: -1, lastPose: computeBoxingPose('idle', 0) },
    ];
    this.fighterRigs = [
      this.createFighterGloveRig('red'),
      this.createFighterGloveRig('blue'),
    ];

    this.mountSwingingPunchingBag();
    this.bindNetwork();
    this.bindKeyboard();
  }

  private createFighterGloveRig(corner: BoxingCorner): FighterGloveRig {
    const gloveHex = corner === 'red' ? '#C24136' : '#3E6E96';
    const leatherMat = new THREE.MeshStandardMaterial({
      color: gloveHex,
      roughness: 0.42,
      metalness: 0.08,
    });
    const sleeveMat = new THREE.MeshStandardMaterial({
      color: '#1C2128',
      roughness: 0.72,
      metalness: 0.1,
    });
    const tapeMat = new THREE.MeshStandardMaterial({
      color: '#F4EFE6',
      roughness: 0.78,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: '#D4A259',
      metalness: 0.82,
      roughness: 0.28,
    });
    const guardMat = new THREE.MeshBasicMaterial({
      color: '#D4A259',
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const upperArmGeo = new THREE.CapsuleGeometry(0.068, 0.22, 6, 10);
    const forearmGeo = new THREE.CapsuleGeometry(0.062, 0.22, 6, 10);
    const wristGeo = new THREE.CylinderGeometry(0.072, 0.068, 0.08, 12);
    const cuffGeo = new THREE.CylinderGeometry(0.078, 0.078, 0.03, 12);
    const gloveBodyGeo = new THREE.SphereGeometry(0.14, 14, 12);
    const thumbGeo = new THREE.CapsuleGeometry(0.044, 0.08, 5, 8);
    const guardArcGeo = new THREE.CylinderGeometry(0.42, 0.38, 0.68, 16, 1, true, -0.75, 1.5);

    this.disposedMats.push(leatherMat, sleeveMat, tapeMat, brassMat, guardMat);
    this.disposedGeos.push(upperArmGeo, forearmGeo, wristGeo, cuffGeo, gloveBodyGeo, thumbGeo, guardArcGeo);

    const buildArm = (side: -1 | 1): { shoulder: THREE.Group; elbow: THREE.Group } => {
      const shoulder = new THREE.Group();
      shoulder.position.set(side * 0.37, 0.74, 0.02);

      const upper = new THREE.Mesh(upperArmGeo, sleeveMat);
      upper.position.set(0, -0.14, 0);
      upper.castShadow = true;
      shoulder.add(upper);

      const elbow = new THREE.Group();
      elbow.position.set(0, -0.28, 0);
      shoulder.add(elbow);

      const forearm = new THREE.Mesh(forearmGeo, sleeveMat);
      forearm.position.set(0, -0.14, 0);
      forearm.castShadow = true;
      elbow.add(forearm);

      const wrist = new THREE.Mesh(wristGeo, tapeMat);
      wrist.position.set(0, -0.26, 0);
      elbow.add(wrist);

      const cuff = new THREE.Mesh(cuffGeo, brassMat);
      cuff.position.set(0, -0.22, 0);
      elbow.add(cuff);

      const glove = new THREE.Mesh(gloveBodyGeo, leatherMat);
      glove.scale.set(0.95, 1.12, 1.05);
      glove.position.set(0, -0.37, 0.02);
      glove.castShadow = true;
      elbow.add(glove);

      const thumb = new THREE.Mesh(thumbGeo, leatherMat);
      thumb.position.set(-side * 0.11, -0.34, 0.06);
      thumb.rotation.set(0.35, 0, side * 0.42);
      elbow.add(thumb);

      return { shoulder, elbow };
    };

    const root = new THREE.Group();
    root.name = `BoxingFighterRig_${corner}`;
    root.visible = false;

    const hipGroup = new THREE.Group();
    hipGroup.position.y = 0.02;
    root.add(hipGroup);

    const torsoPivot = new THREE.Group();
    hipGroup.add(torsoPivot);

    const leftArm = buildArm(-1);
    const rightArm = buildArm(1);
    torsoPivot.add(leftArm.shoulder, rightArm.shoulder);

    const guardShield = new THREE.Mesh(guardArcGeo, guardMat);
    guardShield.position.set(0, 0.96, 0.14);
    torsoPivot.add(guardShield);

    this.fxGroup.add(root);
    return {
      corner,
      root,
      hipGroup,
      torsoPivot,
      leftShoulderPivot: leftArm.shoulder,
      leftElbowPivot: leftArm.elbow,
      rightShoulderPivot: rightArm.shoulder,
      rightElbowPivot: rightArm.elbow,
      guardShield,
      guardMat,
    };
  }

  private mountSwingingPunchingBag(): void {
    const venueBoxing = this.scene.getObjectByName('Venue_Boxing');
    let pivotWorld: Vec3 = {
      x: this.bagWorldCenter.x,
      y: this.bagWorldCenter.y + (BOXING_BAG_PIVOT_LOCAL.y - BOXING_BAG_CENTER_LOCAL.y),
      z: this.bagWorldCenter.z,
    };

    // Find ONLY the actual heavyBag cylinder inside bagFrame (NOT the corner posts, which have radius 0.18!)
    if (venueBoxing) {
      venueBoxing.updateMatrixWorld(true);
      venueBoxing.traverse((obj) => {
        if (
          !this.staticBagRef &&
          obj instanceof THREE.Mesh &&
          obj.geometry instanceof THREE.CylinderGeometry &&
          obj.parent &&
          obj.parent !== venueBoxing &&
          obj.geometry.parameters.radiusTop >= 0.25 &&
          obj.position.y > 1.3 &&
          obj.position.y < 2.2
        ) {
          this.staticBagRef = obj;
          obj.visible = false;

          // Compute exact hanger bottom from overhead steel bfArm beam & hide static bfChain inside bagFrame
          let hangerLocalY = BOXING_BAG_PIVOT_LOCAL.y;
          for (const sibling of obj.parent.children) {
            if (
              sibling instanceof THREE.Mesh &&
              sibling.geometry instanceof THREE.BoxGeometry &&
              sibling.position.y > 2.4
            ) {
              hangerLocalY = sibling.position.y - sibling.geometry.parameters.height * 0.5;
            } else if (
              !this.staticBagChainRef &&
              sibling instanceof THREE.Mesh &&
              sibling.geometry instanceof THREE.CylinderGeometry &&
              sibling.geometry.parameters.radiusTop <= 0.06 &&
              sibling.position.y > 2.3
            ) {
              this.staticBagChainRef = sibling;
              sibling.visible = false;
            }
          }
          const exactWorld = obj.parent.localToWorld(
            new THREE.Vector3(obj.position.x, hangerLocalY, obj.position.z)
          );
          pivotWorld = { x: exactWorld.x, y: exactWorld.y, z: exactWorld.z };

          const centerWorld = obj.parent.localToWorld(
            new THREE.Vector3(obj.position.x, obj.position.y, obj.position.z)
          );
          this.bagWorldCenter = { x: centerWorld.x, y: centerWorld.y, z: centerWorld.z };
        }
      });
    }

    this.bagPivotWorld.set(pivotWorld.x, pivotWorld.y, pivotWorld.z);

    const pivot = new THREE.Group();
    pivot.name = 'BoxingSwingingBagPivot';
    pivot.position.copy(this.bagPivotWorld);
    pivot.rotation.order = 'YXZ';
    pivot.rotation.y = BOXING_RING_ROTATION_Y;

    const brassMat = new THREE.MeshStandardMaterial({
      color: '#d4a259',
      metalness: 0.88,
      roughness: 0.26,
    });
    const chainMat = new THREE.MeshStandardMaterial({
      color: '#2d333c',
      metalness: 0.82,
      roughness: 0.38,
    });
    const bagMat = new THREE.MeshStandardMaterial({
      color: '#9e2c24',
      emissive: new THREE.Color('#3b120e'),
      emissiveIntensity: 0.08,
      roughness: 0.56,
      metalness: 0.08,
    });
    const bandMat = new THREE.MeshStandardMaterial({
      color: '#1c2128',
      roughness: 0.72,
    });

    this.disposedMats.push(brassMat, chainMat, bagMat, bandMat);
    this.bagMat = bagMat;

    const swivelGeo = new THREE.TorusGeometry(0.065, 0.018, 8, 12);
    const chainGeo = new THREE.CylinderGeometry(0.016, 0.016, 0.36, 8);
    const bagGeo = new THREE.CylinderGeometry(0.29, 0.275, 1.24, 18);
    const capGeo = new THREE.SphereGeometry(0.282, 16, 10);
    const bandGeo = new THREE.CylinderGeometry(0.296, 0.296, 0.11, 18);
    this.disposedGeos.push(swivelGeo, chainGeo, bagGeo, capGeo, bandGeo);

    const swivel = new THREE.Mesh(swivelGeo, brassMat);
    swivel.position.y = -0.04;
    pivot.add(swivel);

    const chain = new THREE.Mesh(chainGeo, chainMat);
    chain.position.y = -0.22;
    pivot.add(chain);

    const bagBody = new THREE.Mesh(bagGeo, bagMat);
    bagBody.position.y = -0.98;
    bagBody.castShadow = true;
    bagBody.receiveShadow = true;
    pivot.add(bagBody);

    const topCap = new THREE.Mesh(capGeo, bagMat);
    topCap.scale.set(1, 0.45, 1);
    topCap.position.y = -0.37;
    pivot.add(topCap);

    const bottomCap = new THREE.Mesh(capGeo, bagMat);
    bottomCap.scale.set(1, 0.42, 1);
    bottomCap.position.y = -1.59;
    pivot.add(bottomCap);

    // Subtle editorial brass & charcoal gym bands
    const topBand = new THREE.Mesh(bandGeo, bandMat);
    topBand.position.y = -0.58;
    pivot.add(topBand);

    const brassBand = new THREE.Mesh(bandGeo, brassMat);
    brassBand.scale.set(1.01, 0.55, 1.01);
    brassBand.position.y = -0.96;
    pivot.add(brassBand);

    const botBand = new THREE.Mesh(bandGeo, bandMat);
    botBand.position.y = -1.36;
    pivot.add(botBand);

    this.scene.add(pivot);
    this.bagPivot = pivot;
  }

  private bindNetwork(): void {
    if (!this.network) return;
    this.unsubGameState = this.network.on('game_state', (msg) => {
      if (msg.gameType !== 'boxing' || msg.tableId !== this.tableId) return;
      this.applyServerState(msg.state);
    });
  }

  private bindKeyboard(): void {
    if (typeof window === 'undefined') return;

    this.unsubKeyDown = (e: KeyboardEvent) => {
      if (this.state.activeMode === 'none') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      const code = e.code;
      this.heldKeys.add(code);

      if (code === 'KeyJ') {
        e.preventDefault();
        this.triggerPunch('jab');
      } else if (code === 'KeyK') {
        e.preventDefault();
        this.triggerPunch('cross');
      } else if (code === 'KeyL') {
        e.preventDefault();
        this.triggerPunch('uppercut');
      } else if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.setGuard(true);
      } else if (code === 'Space') {
        e.preventDefault();
        this.triggerDodge();
      } else if (code === 'KeyR') {
        if (this.state.phase === 'knockdown' && this.state.knockdownTargetId === this.myPlayerId) {
          e.preventDefault();
          this.triggerRecover();
        }
      }
    };

    this.unsubKeyUp = (e: KeyboardEvent) => {
      const code = e.code;
      this.heldKeys.delete(code);
      if (code === 'ShiftLeft' || code === 'ShiftRight') {
        this.setGuard(false);
      }
    };

    this.unsubBlur = () => {
      this.heldKeys.clear();
      if (this.guardHeld) this.setGuard(false);
    };
    this.unsubVis = () => {
      if (document.hidden) {
        this.heldKeys.clear();
        if (this.guardHeld) this.setGuard(false);
      }
    };

    window.addEventListener('keydown', this.unsubKeyDown);
    window.addEventListener('keyup', this.unsubKeyUp);
    window.addEventListener('blur', this.unsubBlur);
    document.addEventListener('visibilitychange', this.unsubVis);
  }

  public setMyPlayerId(playerId: string | null): void {
    this.myPlayerId = playerId;
    this.state.myPlayerId = playerId;
    this.dirty = true;
  }

  public joinRing(preferredSeat?: 0 | 1): void {
    this.state.activeMode = 'ring';
    this.dirty = true;
    this.network?.send({
      type: 'game_join',
      gameType: 'boxing',
      tableId: this.tableId,
      preferredSeat,
    });
    this.emitNow();
  }

  public leaveRing(): void {
    if (this.state.activeMode === 'ring') {
      this.network?.send({
        type: 'game_leave',
        gameType: 'boxing',
        tableId: this.tableId,
      });
    }
    this.guardHeld = false;
    this.mobileMoveX = 0;
    this.mobileMoveZ = 0;
    this.state.guardActive = false;
    this.state.activeMode = 'none';
    this.dirty = true;
    this.emitNow();
  }

  public startBagTraining(): void {
    this.state.activeMode = 'bag';
    this.dirty = true;
    this.emitNow();
  }

  public stopBagTraining(): void {
    if (this.state.activeMode === 'bag') {
      this.state.activeMode = 'none';
      this.dirty = true;
      this.emitNow();
    }
  }

  public resetBagScore(): void {
    this.state.bag.hits = 0;
    this.state.bag.score = 0;
    this.state.bag.combo = 0;
    this.state.bag.comboRemainingMs = 0;
    this.state.bag.lastPunch = null;
    this.state.bag.lastPower = 0;
    this.dirty = true;
    this.network?.send({
      type: 'game_action',
      gameType: 'boxing',
      tableId: this.tableId,
      payload: { type: 'bag_reset' },
    });
    this.emitNow();
  }

  public requestRematch(): void {
    this.network?.send({
      type: 'game_action',
      gameType: 'boxing',
      tableId: this.tableId,
      payload: { type: 'rematch' },
    });
  }

  public setMobileMove(x: number, z: number): void {
    this.mobileMoveX = clamp(x, -1, 1);
    this.mobileMoveZ = clamp(z, -1, 1);
  }

  public setGuard(active: boolean): void {
    if (this.guardHeld === active) return;
    this.guardHeld = active;
    this.state.guardActive = active;
    const mySlot = this.getMyAnimSlot();
    if (active) {
      this.setSlotAnim(mySlot, 'guard', 0, 1);
    } else if (this.animTracks[mySlot].action === 'guard') {
      this.setSlotAnim(mySlot, 'idle', 0, 1);
    }
    this.dirty = true;
    if (this.state.activeMode === 'ring' && this.state.phase === 'fighting') {
      this.network?.send({
        type: 'game_action',
        gameType: 'boxing',
        tableId: this.tableId,
        payload: { type: 'guard', active },
      });
    }
    this.emitNow();
  }

  public triggerPunch(punch: BoxingPunchType): void {
    const spec = BOXING_CLIENT_MOVES[punch];
    if (this.localAttackCd[punch] > 0.02) return;

    // Punching the bag ONLY in bag mode (or near bag when NOT inside the boxing ring)
    if (
      this.state.activeMode === 'bag' ||
      (this.state.activeMode !== 'ring' && this.state.bagNear && this.state.phase !== 'fighting')
    ) {
      this.localAttackCd[punch] = spec.cooldownSec;
      this.setSlotAnim(this.getMyAnimSlot(), punch, BOXING_ANIM_DURATIONS[punch], 1);
      this.performLocalBagHit(punch);
      this.network?.send({
        type: 'game_action',
        gameType: 'boxing',
        tableId: this.tableId,
        payload: { type: 'bag_hit', punch },
      });
      return;
    }

    if (this.state.activeMode !== 'ring' || this.state.phase !== 'fighting') return;

    this.localAttackCd[punch] = spec.cooldownSec;
    this.guardHeld = false;
    this.state.guardActive = false;
    this.setSlotAnim(this.getMyAnimSlot(), punch, BOXING_ANIM_DURATIONS[punch], 1);

    this.network?.send({
      type: 'game_action',
      gameType: 'boxing',
      tableId: this.tableId,
      payload: { type: 'punch', punch },
    });
    this.dirty = true;
  }

  public triggerDodge(): void {
    if (this.state.activeMode !== 'ring' || this.state.phase !== 'fighting') return;
    if (this.localAttackCd.dodge > 0.02) return;

    const dir = this.readMoveInputVector();
    const leanDir = Math.abs(dir.x) > 0.15 ? Math.sign(dir.x) : this.nextDodgeDir;
    this.nextDodgeDir = -leanDir;
    this.localAttackCd.dodge = BOXING_DODGE_COOLDOWN_SEC;
    this.guardHeld = false;
    this.state.guardActive = false;
    this.setSlotAnim(this.getMyAnimSlot(), 'dodge', BOXING_ANIM_DURATIONS.dodge, leanDir);

    this.network?.send({
      type: 'game_action',
      gameType: 'boxing',
      tableId: this.tableId,
      payload: {
        type: 'dodge',
        dirX: dir.x,
        dirZ: dir.z,
      },
    });
    this.triggerMicroShake(0.06, 0.14);
    this.dirty = true;
  }

  public getLocalAnimAction(): BoxingAnimAction {
    return this.animTracks[this.getMyAnimSlot()].action;
  }

  public getFighterAnimAction(playerId: string): BoxingAnimAction {
    const slot = this.findSlotForPlayer(playerId);
    return slot !== null ? this.animTracks[slot].action : 'idle';
  }

  public getFighterPose(playerId: string): BoxingPose | null {
    const slot = this.findSlotForPlayer(playerId);
    return slot !== null ? { ...this.animTracks[slot].lastPose } : null;
  }

  private getMyAnimSlot(): 0 | 1 {
    return this.state.mySeatIndex === 1 ? 1 : 0;
  }

  private findSlotForPlayer(playerId: string | undefined): 0 | 1 | null {
    if (!playerId) return null;
    if (this.state.fighters[0]?.playerId === playerId) return 0;
    if (this.state.fighters[1]?.playerId === playerId) return 1;
    return null;
  }

  private setSlotAnim(slot: 0 | 1, action: BoxingAnimAction, duration: number, dodgeDir = 1): void {
    const track = this.animTracks[slot];
    track.action = action;
    track.elapsed = 0;
    track.duration = duration;
    track.dodgeDir = dodgeDir;
  }

  public triggerRecover(): void {
    if (this.state.phase !== 'knockdown') return;
    this.network?.send({
      type: 'game_action',
      gameType: 'boxing',
      tableId: this.tableId,
      payload: { type: 'recover' },
    });
    this.triggerMicroShake(0.04, 0.09);
  }

  /**
   * Returns world coordinates for the local player if actively fighting in the ring,
   * so EngineCore / avatar controller can lock player onto the elevated mat at y=0.95.
   */
  public getLocalFighterWorldTransform(): { x: number; y: number; z: number; rotationY: number } | null {
    if (this.state.activeMode !== 'ring') return null;
    const world = ringLocalToWorld(this.localX, BOXING_RING_MAT_Y, this.localZ);
    return {
      x: world.x,
      y: world.y,
      z: world.z,
      rotationY: this.localRotY + BOXING_RING_ROTATION_Y,
    };
  }

  public getCameraShakeOffset(): THREE.Vector3 {
    return this.shakeOffset;
  }

  public getHeavyBagWorldPosition(): Vec3 {
    return { ...this.bagWorldCenter };
  }

  public isNearPunchingBag(playerWorldPos: Vec3): boolean {
    const d = Math.hypot(
      playerWorldPos.x - this.bagWorldCenter.x,
      playerWorldPos.z - this.bagWorldCenter.z
    );
    const near = d <= 2.45;
    if (this.state.bagNear !== near) {
      this.state.bagNear = near;
      this.dirty = true;
    }
    return near;
  }

  public getSnapshot(): BoxingHUDState {
    return {
      ...this.state,
      fighters: [
        this.state.fighters[0] ? { ...this.state.fighters[0] } : null,
        this.state.fighters[1] ? { ...this.state.fighters[1] } : null,
      ],
      scorecards: this.state.scorecards.map((s) => ({ ...s })),
      bag: { ...this.state.bag },
      bagLeaderboard: this.state.bagLeaderboard.map((e) => ({ ...e })),
      localCooldowns: { ...this.state.localCooldowns },
    };
  }

  public subscribe(listener: (snapshot: BoxingHUDState) => void): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  public applyServerState(raw: Record<string, unknown>): void {
    if (this.disposed) return;

    const phase = (raw.phase as BoxingPhase) || 'waiting';
    const fightersRaw = Array.isArray(raw.fighters) ? raw.fighters : [null, null];
    const f0 = fightersRaw[0] ? (fightersRaw[0] as BoxingFighterSnapshot) : null;
    const f1 = fightersRaw[1] ? (fightersRaw[1] as BoxingFighterSnapshot) : null;

    const mySeatIndex =
      raw.mySeatIndex === 0 || raw.mySeatIndex === 1 ? raw.mySeatIndex : null;
    const myCorner =
      raw.myCorner === 'red' || raw.myCorner === 'blue' ? raw.myCorner : null;

    // Only force activeMode='ring' if server confirms we hold a seat and aren't in explicit bag mode
    if (mySeatIndex !== null && this.state.activeMode === 'none') {
      this.state.activeMode = 'ring';
    }

    this.state.phase = phase;
    this.state.round = Number(raw.round) || 1;
    this.state.totalRounds = Number(raw.totalRounds) || 3;
    this.state.roundTimeLeftSec = Number(raw.roundTimeLeftSec) || 0;
    this.state.countdownLeftSec = Number(raw.countdownLeftSec) || 0;
    this.state.restTimeLeftSec = Number(raw.restTimeLeftSec) || 0;
    this.state.pausedByDisconnect = Boolean(raw.pausedByDisconnect);
    this.state.mySeatIndex = mySeatIndex;
    this.state.myCorner = myCorner;
    this.state.fighters = [f0, f1];
    this.state.knockdownTargetId =
      typeof raw.knockdownTargetId === 'string' ? raw.knockdownTargetId : null;
    this.state.knockdownCount = Number(raw.knockdownCount) || 0;
    this.state.scorecards = Array.isArray(raw.scorecards)
      ? (raw.scorecards as BoxingRoundScore[])
      : [];
    this.state.winnerId = typeof raw.winnerId === 'string' ? raw.winnerId : null;
    this.state.winnerName = typeof raw.winnerName === 'string' ? raw.winnerName : null;
    this.state.winnerCorner =
      raw.winnerCorner === 'red' || raw.winnerCorner === 'blue' ? raw.winnerCorner : null;
    this.state.winReason = (raw.winReason as BoxingWinReason) ?? null;

    if (raw.bagSession && typeof raw.bagSession === 'object') {
      const b = raw.bagSession as Record<string, unknown>;
      this.state.bag.hits = Number(b.hits) || 0;
      this.state.bag.score = Number(b.score) || 0;
      this.state.bag.combo = Number(b.combo) || 0;
      this.state.bag.maxCombo = Number(b.maxCombo) || 0;
      this.state.bag.bestScore = Number(b.bestScore) || 0;
      if (typeof b.lastPower === 'number') this.state.bag.lastPower = b.lastPower;
      if (b.lastPunch === 'jab' || b.lastPunch === 'cross' || b.lastPunch === 'uppercut') {
        this.state.bag.lastPunch = b.lastPunch;
      }
      if (this.state.bag.combo > 0) {
        const lastHitAt = Number(b.lastHitAtMs) || Date.now();
        this.state.bag.comboRemainingMs = Math.max(
          0,
          BOXING_BAG_COMBO_WINDOW_MS - (Date.now() - lastHitAt)
        );
      }
    }

    if (Array.isArray(raw.bagLeaderboard)) {
      this.state.bagLeaderboard = raw.bagLeaderboard as BoxingBagLeaderEntry[];
    }

    // Reconcile local position gently on server snap/knockback/reset
    if (mySeatIndex !== null) {
      const mine = mySeatIndex === 0 ? f0 : f1;
      if (mine) {
        const drift = Math.hypot(mine.x - this.localX, mine.z - this.localZ);
        if (drift > 0.65 || phase === 'countdown' || phase === 'round_end' || phase === 'waiting') {
          this.localX = mine.x;
          this.localZ = mine.z;
          this.localRotY = mine.rotationY;
        }
      }
    }

    const ev = raw.lastEvent as BoxingEventPayload | null | undefined;
    if (ev && typeof ev.eventId === 'number' && ev.eventId > this.lastSeenEventId) {
      this.lastSeenEventId = ev.eventId;
      this.handleServerEvent(ev);
    }

    this.dirty = true;
    this.emitNow();
  }

  private handleServerEvent(ev: BoxingEventPayload): void {
    const isMeTarget = ev.targetId && ev.targetId === this.myPlayerId;
    const isMeActor = ev.actorId && ev.actorId === this.myPlayerId;

    const worldImpact = ev.impactLocal
      ? ringLocalToWorld(ev.impactLocal.x, ev.impactLocal.y, ev.impactLocal.z)
      : ringLocalToWorld(0, 1.75, 0);

    switch (ev.kind) {
      case 'round_start':
        this.soundEngine?.playBoxingBell();
        this.setCallout(ev.messageTr, 'brass', 1.8);
        break;
      case 'punch_hit': {
        this.soundEngine?.playPunchHit();
        const heavy = ev.punch === 'uppercut' || ev.punch === 'cross' || Boolean(ev.critical);
        const actorSlot = this.findSlotForPlayer(ev.actorId);
        const targetSlot = this.findSlotForPlayer(ev.targetId);
        if (actorSlot !== null && ev.punch && actorSlot !== this.getMyAnimSlot()) {
          this.setSlotAnim(actorSlot, ev.punch, BOXING_ANIM_DURATIONS[ev.punch], 1);
        }
        if (targetSlot !== null) {
          this.setSlotAnim(targetSlot, 'hit_recoil', BOXING_ANIM_DURATIONS.hit_recoil, 1);
        }
        this.triggerHitStop(ev.hitStopSec ?? (heavy ? 0.085 : 0.045));
        this.triggerMicroShake(heavy ? 0.16 : 0.075, heavy ? 0.24 : 0.14);
        this.spawnStarBurst(worldImpact, heavy ? 16 : 8, ev.critical ? '#f4efe6' : '#d4a259', heavy);
        if (isMeTarget) this.setFlash('hurt', 0.2);
        else if (isMeActor) this.setFlash('hit', 0.15);
        this.setCallout(ev.messageTr, ev.critical ? 'ember' : 'brass', 1.15);
        break;
      }
      case 'punch_blocked': {
        const actorSlot = this.findSlotForPlayer(ev.actorId);
        if (actorSlot !== null && ev.punch && actorSlot !== this.getMyAnimSlot()) {
          this.setSlotAnim(actorSlot, ev.punch, BOXING_ANIM_DURATIONS[ev.punch], 1);
        }
        this.soundEngine?.playPunchHit();
        this.triggerHitStop(0.03);
        this.triggerMicroShake(0.045, 0.1);
        this.spawnSparkBurst(worldImpact, 8, '#f4efe6');
        this.setFlash('block', 0.12);
        this.setCallout('BLOK!', 'frost', 0.75);
        break;
      }
      case 'guard_break': {
        const targetSlot = this.findSlotForPlayer(ev.targetId);
        if (targetSlot !== null) {
          this.setSlotAnim(targetSlot, 'hit_recoil', 0.55, 1);
        }
        this.soundEngine?.playPunchHit();
        this.triggerHitStop(0.11);
        this.triggerMicroShake(0.19, 0.26);
        this.spawnStarBurst(worldImpact, 18, '#c24136', true);
        this.setFlash('hurt', 0.28);
        this.setCallout('GARD KIRILDI!', 'ember', 1.3);
        break;
      }
      case 'punch_dodged': {
        const targetSlot = this.findSlotForPlayer(ev.targetId);
        if (targetSlot !== null && targetSlot !== this.getMyAnimSlot()) {
          this.setSlotAnim(targetSlot, 'dodge', BOXING_ANIM_DURATIONS.dodge, this.nextDodgeDir);
          this.nextDodgeDir = -this.nextDodgeDir;
        }
        this.setFlash('dodge', 0.12);
        if (ev.targetId) {
          this.setCallout('KAÇINMA!', 'pine', 0.8);
        }
        break;
      }
      case 'knockdown': {
        const targetSlot = this.findSlotForPlayer(ev.targetId);
        if (targetSlot !== null) {
          this.setSlotAnim(targetSlot, 'knockdown', 0.95, 1);
        }
        this.soundEngine?.playPunchHit();
        this.soundEngine?.playBoxingBell();
        this.triggerHitStop(0.18);
        this.triggerMicroShake(0.28, 0.36);
        this.spawnStarBurst(worldImpact, 24, '#c24136', true);
        this.setFlash('ko', 0.35);
        this.setCallout(ev.messageTr, 'ember', 2.0);
        break;
      }
      case 'recovered': {
        const targetSlot = this.findSlotForPlayer(ev.targetId);
        if (targetSlot !== null) {
          this.setSlotAnim(targetSlot, 'idle', 0, 1);
        }
        this.soundEngine?.playTargetDing();
        this.setCallout(ev.messageTr, 'pine', 1.6);
        break;
      }
      case 'round_end':
      case 'ko':
      case 'tko':
      case 'decision':
      case 'draw':
        this.soundEngine?.playBoxingBell();
        this.setCallout(ev.messageTr, ev.kind === 'ko' || ev.kind === 'tko' ? 'ember' : 'brass', 2.8);
        break;
      default:
        break;
    }
  }

  private performLocalBagHit(punch: BoxingPunchType): void {
    const spec = BOXING_CLIENT_MOVES[punch];
    const nowMs = Date.now();

    // Update immediate responsive local bag combo/score (server reconciles authoritatively)
    const within = nowMs - this.lastLocalBagHitMs <= BOXING_BAG_COMBO_WINDOW_MS;
    this.lastLocalBagHitMs = nowMs;
    const nextCombo = within ? this.state.bag.combo + 1 : 1;
    const mult = 1 + Math.min(3, Math.floor((nextCombo - 1) / 4) * 0.5);
    const gained = Math.round(spec.bagScore * mult);
    this.state.bag.combo = nextCombo;
    this.state.bag.maxCombo = Math.max(this.state.bag.maxCombo, nextCombo);
    this.state.bag.hits = within ? this.state.bag.hits + 1 : 1;
    this.state.bag.score = within ? this.state.bag.score + gained : gained;
    this.state.bag.bestScore = Math.max(this.state.bag.bestScore, this.state.bag.score);
    this.state.bag.lastPunch = punch;
    this.state.bag.lastPower = spec.bagImpulse;
    this.state.bag.comboRemainingMs = BOXING_BAG_COMBO_WINDOW_MS;

    // Physical bag pendulum impulse (angled diagonally away from ring stairs)
    const impulse = spec.bagImpulse;
    if (punch === 'jab') {
      this.bagVelZ -= impulse * 0.95;
      this.bagVelX += (Math.random() - 0.5) * 2.2;
    } else if (punch === 'cross') {
      this.bagVelX += impulse * 0.9;
      this.bagVelZ -= impulse * 0.45;
    } else {
      // Uppercut pops bag upward and snaps it back!
      this.bagBounceVelY += impulse * 0.55;
      this.bagVelZ -= impulse * 0.72;
      this.bagVelX += (Math.random() - 0.5) * 3.0;
    }
    this.bagFlashTimer = 0.14;

    // Sparks beside punching bag + hit-stop + micro shake + SFX
    this.soundEngine?.playPunchHit();
    this.triggerHitStop(spec.hitStopSec * 0.72);
    this.triggerMicroShake(punch === 'uppercut' ? 0.14 : punch === 'cross' ? 0.09 : 0.05, 0.14);

    const impactWorld = {
      x: this.bagWorldCenter.x - 0.18,
      y: this.bagWorldCenter.y + (punch === 'uppercut' ? -0.18 : 0.12),
      z: this.bagWorldCenter.z + 0.16,
    };
    this.spawnSparkBurst(impactWorld, punch === 'uppercut' ? 14 : 9, punch === 'uppercut' ? '#c24136' : '#d4a259');
    if (punch === 'uppercut' || punch === 'cross') {
      this.spawnStarBurst(impactWorld, punch === 'uppercut' ? 12 : 7, '#d4a259', punch === 'uppercut');
    }

    this.setCallout(`${spec.labelTr}! +${gained}`, punch === 'uppercut' ? 'ember' : 'brass', 0.75);
    this.setFlash(punch === 'uppercut' ? 'hit' : 'none', 0.1);
    this.dirty = true;
    this.emitNow();
  }

  private triggerHitStop(durationSec: number): void {
    this.hitStopTimer = Math.max(this.hitStopTimer, clamp(durationSec, 0, 0.22));
    this.state.hitStopActive = this.hitStopTimer > 0;
  }

  private triggerMicroShake(intensity: number, durationSec: number): void {
    this.shakeIntensity = Math.max(this.shakeIntensity, intensity);
    this.shakeDuration = Math.max(0.06, durationSec);
    this.shakeTimer = Math.max(this.shakeTimer, durationSec);
  }

  private setFlash(flash: BoxingScreenFlash, durationSec: number): void {
    if (flash === 'none') return;
    this.state.screenFlash = flash;
    this.flashTimer = durationSec;
    this.dirty = true;
  }

  private setCallout(
    text: string,
    tone: BoxingHUDState['calloutTone'],
    durationSec: number
  ): void {
    this.state.calloutText = text;
    this.state.calloutTone = tone;
    this.calloutTimer = durationSec;
    this.dirty = true;
  }

  private spawnSparkBurst(origin: Vec3, count: number, colorHex: string): void {
    const palette = [colorHex, '#f4efe6', '#d4a259'];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedSparkGeo, mat);
      mesh.position.set(origin.x, origin.y, origin.z);
      const scale = 0.55 + Math.random() * 0.65;
      mesh.scale.set(scale * 0.7, scale * 1.9, scale * 0.7);
      this.fxGroup.add(mesh);

      const angle = Math.random() * Math.PI * 2;
      const speed = 2.0 + Math.random() * 3.8;
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(
          Math.cos(angle) * speed,
          1.2 + Math.random() * 2.8,
          Math.sin(angle) * speed
        ),
        rotVel: new THREE.Vector3(Math.random() * 8, Math.random() * 8, Math.random() * 8),
        age: 0,
        life: 0.28 + Math.random() * 0.22,
        gravity: 9.8,
        baseScale: scale,
        grow: false,
      });
    }
  }

  private spawnStarBurst(origin: Vec3, count: number, colorHex: string, heavy: boolean): void {
    const palette = [colorHex, '#f4efe6', heavy ? '#c24136' : '#d4a259'];
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        transparent: true,
        opacity: 1,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.sharedStarGeo, mat);
      mesh.position.set(origin.x, origin.y, origin.z);
      const scale = (heavy ? 0.9 : 0.6) + Math.random() * 0.75;
      mesh.scale.setScalar(scale);
      this.fxGroup.add(mesh);

      const theta = Math.random() * Math.PI * 2;
      const phi = (Math.random() - 0.35) * Math.PI * 0.85;
      const speed = (heavy ? 3.2 : 2.1) + Math.random() * (heavy ? 4.2 : 2.4);
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(
          Math.cos(theta) * Math.cos(phi) * speed,
          Math.sin(phi) * speed + 1.1,
          Math.sin(theta) * Math.cos(phi) * speed
        ),
        rotVel: new THREE.Vector3(10, 12, 8),
        age: 0,
        life: heavy ? 0.42 + Math.random() * 0.2 : 0.28 + Math.random() * 0.14,
        gravity: 6.5,
        baseScale: scale,
        grow: true,
      });
    }

    // Expanding brass/ember impact shock ring
    const ringMat = new THREE.MeshBasicMaterial({
      color: heavy ? '#d4a259' : '#f4efe6',
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    const ringMesh = new THREE.Mesh(this.sharedRingGeo, ringMat);
    ringMesh.position.set(origin.x, origin.y, origin.z);
    this.fxGroup.add(ringMesh);
    this.rings.push({
      mesh: ringMesh,
      mat: ringMat,
      age: 0,
      life: heavy ? 0.32 : 0.22,
      maxScale: heavy ? 4.2 : 2.4,
    });
  }

  private readMoveInputVector(): { x: number; z: number } {
    let kx = 0;
    let kz = 0;
    if (this.heldKeys.has('KeyA') || this.heldKeys.has('ArrowLeft')) kx -= 1;
    if (this.heldKeys.has('KeyD') || this.heldKeys.has('ArrowRight')) kx += 1;
    if (this.heldKeys.has('KeyW') || this.heldKeys.has('ArrowUp')) kz -= 1;
    if (this.heldKeys.has('KeyS') || this.heldKeys.has('ArrowDown')) kz += 1;

    const ix = clamp(kx + this.mobileMoveX, -1, 1);
    const iz = clamp(kz + this.mobileMoveZ, -1, 1);
    const len = Math.hypot(ix, iz);
    if (len > 1) return { x: ix / len, z: iz / len };
    return { x: ix, z: iz };
  }

  public update(dtSec: number, camera?: THREE.Camera): void {
    if (this.disposed) return;
    const rawDt = clamp(dtSec, 0, 0.08);

    // Hit-stop freeze timer pauses physics motion momentarily for punch impact weight
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - rawDt);
      this.state.hitStopActive = this.hitStopTimer > 0;
      if (this.hitStopTimer === 0) this.dirty = true;
    }
    const simDt = this.hitStopTimer > 0 ? rawDt * 0.14 : rawDt;

    // Cooldowns
    const cd = this.localAttackCd;
    cd.jab = Math.max(0, cd.jab - rawDt);
    cd.cross = Math.max(0, cd.cross - rawDt);
    cd.uppercut = Math.max(0, cd.uppercut - rawDt);
    cd.dodge = Math.max(0, cd.dodge - rawDt);

    const nextCds = {
      jab: cd.jab / BOXING_CLIENT_MOVES.jab.cooldownSec,
      cross: cd.cross / BOXING_CLIENT_MOVES.cross.cooldownSec,
      uppercut: cd.uppercut / BOXING_CLIENT_MOVES.uppercut.cooldownSec,
      dodge: cd.dodge / BOXING_DODGE_COOLDOWN_SEC,
    };
    if (
      Math.abs(nextCds.jab - this.state.localCooldowns.jab) > 0.01 ||
      Math.abs(nextCds.cross - this.state.localCooldowns.cross) > 0.01 ||
      Math.abs(nextCds.uppercut - this.state.localCooldowns.uppercut) > 0.01 ||
      Math.abs(nextCds.dodge - this.state.localCooldowns.dodge) > 0.01
    ) {
      this.state.localCooldowns = nextCds;
      this.dirty = true;
    }

    // Ring-boundary fighter movement during active match
    if (this.state.activeMode === 'ring' && this.state.phase === 'fighting' && !this.state.pausedByDisconnect) {
      const move = this.readMoveInputVector();
      const speed = BOXING_MOVE_SPEED * (this.guardHeld ? 0.58 : 1);
      if (Math.abs(move.x) > 0.02 || Math.abs(move.z) > 0.02) {
        this.localX = clamp(this.localX + move.x * speed * simDt, -BOXING_RING_BOUND_HALF, BOXING_RING_BOUND_HALF);
        this.localZ = clamp(this.localZ + move.z * speed * simDt, -BOXING_RING_BOUND_HALF, BOXING_RING_BOUND_HALF);
      }

      // Auto-face real opponent inside the ring for responsive boxing feel
      const opp =
        this.state.mySeatIndex === 0 ? this.state.fighters[1] : this.state.fighters[0];
      if (opp) {
        const dx = opp.x - this.localX;
        const dz = opp.z - this.localZ;
        const dist = Math.hypot(dx, dz);
        if (dist > 0.01) {
          this.localRotY = Math.atan2(dx, dz);
        }
        if (dist < BOXING_MIN_SEPARATION && dist > 0.001) {
          const push = BOXING_MIN_SEPARATION - dist;
          this.localX = clamp(
            this.localX - (dx / dist) * push,
            -BOXING_RING_BOUND_HALF,
            BOXING_RING_BOUND_HALF
          );
          this.localZ = clamp(
            this.localZ - (dz / dist) * push,
            -BOXING_RING_BOUND_HALF,
            BOXING_RING_BOUND_HALF
          );
        }
      }

      // Send throttled position updates (~16 Hz)
      const nowMs = performance.now();
      if (nowMs - this.lastMoveSendMs >= 62) {
        this.lastMoveSendMs = nowMs;
        this.network?.send({
          type: 'game_action',
          gameType: 'boxing',
          tableId: this.tableId,
          payload: {
            type: 'move',
            x: this.localX,
            z: this.localZ,
            rotationY: this.localRotY,
          },
        });
      }
    }

    // Punching bag damped 2D pendulum physics + vertical bounce
    // Asymmetric clamp on bagAngleZ prevents bag from swinging into vertical steel post at local +X (bfPost at +0.65)
    if (this.bagPivot) {
      const stiffness = 24;
      const damping = 3.2;
      const accX = -stiffness * this.bagAngleX - damping * this.bagVelX;
      const accZ = -stiffness * this.bagAngleZ - damping * this.bagVelZ;
      this.bagVelX += accX * simDt;
      this.bagVelZ += accZ * simDt;
      this.bagAngleX = clamp(this.bagAngleX + this.bagVelX * simDt, -0.68, 0.68);
      this.bagAngleZ = clamp(this.bagAngleZ + this.bagVelZ * simDt, -0.72, 0.32);

      const vAcc = -48 * this.bagBounceY - 7.5 * this.bagBounceVelY;
      this.bagBounceVelY += vAcc * simDt;
      this.bagBounceY = clamp(this.bagBounceY + this.bagBounceVelY * simDt, -0.06, 0.22);

      this.bagPivot.rotation.x = this.bagAngleX;
      this.bagPivot.rotation.z = this.bagAngleZ;
      this.bagPivot.position.set(
        this.bagPivotWorld.x,
        this.bagPivotWorld.y + this.bagBounceY,
        this.bagPivotWorld.z
      );

      if (this.bagFlashTimer > 0 && this.bagMat) {
        this.bagFlashTimer = Math.max(0, this.bagFlashTimer - rawDt);
        this.bagMat.emissiveIntensity = 0.08 + (this.bagFlashTimer / 0.14) * 0.95;
      }
    }

    // Articulated boxing glove/arm/torso animation rig updates (real fighters + solo bag training)
    this.animClockSec += rawDt;
    const damp = Math.min(1, rawDt * 20);
    for (let slot = 0; slot < 2; slot++) {
      const rig = this.fighterRigs[slot];
      const track = this.animTracks[slot];
      const fighter = this.state.fighters[slot];
      const isMe = this.state.mySeatIndex === slot;

      const showInRing = this.state.activeMode === 'ring' && Boolean(fighter);
      const showAtBag = this.state.activeMode === 'bag' && slot === 0;
      rig.root.visible = showInRing || showAtBag;

      if (!rig.root.visible) continue;

      if (showInRing && fighter) {
        // Reconcile persistent states from server snapshots
        if (fighter.knockedDown && track.action !== 'knockdown') {
          this.setSlotAnim(slot as 0 | 1, 'knockdown', 0.95, 1);
        } else if (!fighter.knockedDown && track.action === 'knockdown') {
          this.setSlotAnim(slot as 0 | 1, 'idle', 0, 1);
        } else if (
          (isMe ? this.guardHeld : fighter.guarding) &&
          track.action === 'idle'
        ) {
          this.setSlotAnim(slot as 0 | 1, 'guard', 0, 1);
        } else if (
          !(isMe ? this.guardHeld : fighter.guarding) &&
          track.action === 'guard'
        ) {
          this.setSlotAnim(slot as 0 | 1, 'idle', 0, 1);
        }

        const fx = isMe ? this.localX : fighter.x;
        const fz = isMe ? this.localZ : fighter.z;
        const fRot = isMe ? this.localRotY : fighter.rotationY;
        const worldPos = ringLocalToWorld(fx, BOXING_RING_MAT_Y, fz);
        rig.root.position.set(worldPos.x, worldPos.y, worldPos.z);
        rig.root.rotation.y = fRot + BOXING_RING_ROTATION_Y;
      } else if (showAtBag) {
        // Anchor local solo bag-training glove rig directly facing the live hanging heavy bag
        const bagLocalNow = worldToRingLocal(this.bagWorldCenter.x, this.bagWorldCenter.z);
        const standWorld = ringLocalToWorld(
          bagLocalNow.x - 0.85,
          0,
          bagLocalNow.z + 0.55
        );
        const standY = Math.max(0, this.bagPivotWorld.y - BOXING_BAG_PIVOT_LOCAL.y);
        rig.root.position.set(standWorld.x, standY, standWorld.z);
        rig.root.rotation.y = Math.atan2(
          this.bagWorldCenter.x - standWorld.x,
          this.bagWorldCenter.z - standWorld.z
        );
      }

      // Advance active animation track
      let progress = 0;
      if (track.action === 'knockdown') {
        track.elapsed = Math.min(track.duration || 0.95, track.elapsed + simDt);
        progress = track.elapsed / (track.duration || 0.95);
      } else if (track.duration > 0) {
        track.elapsed += simDt;
        if (track.elapsed >= track.duration) {
          const keepGuard =
            showInRing && fighter && (isMe ? this.guardHeld : fighter.guarding);
          track.action = keepGuard ? 'guard' : 'idle';
          track.elapsed = 0;
          track.duration = 0;
        } else {
          progress = track.elapsed / track.duration;
        }
      }

      const pose = computeBoxingPose(
        track.action,
        progress,
        track.dodgeDir,
        this.animClockSec + slot * 1.4
      );
      track.lastPose = pose;

      rig.hipGroup.position.y += (pose.torsoY - rig.hipGroup.position.y) * damp;
      rig.torsoPivot.rotation.x += (pose.torsoPitch - rig.torsoPivot.rotation.x) * damp;
      rig.torsoPivot.rotation.y += (pose.torsoYaw - rig.torsoPivot.rotation.y) * damp;
      rig.torsoPivot.rotation.z += (pose.torsoRoll - rig.torsoPivot.rotation.z) * damp;

      rig.leftShoulderPivot.rotation.x += (pose.leftShoulder.x - rig.leftShoulderPivot.rotation.x) * damp;
      rig.leftShoulderPivot.rotation.y += (pose.leftShoulder.y - rig.leftShoulderPivot.rotation.y) * damp;
      rig.leftShoulderPivot.rotation.z += (pose.leftShoulder.z - rig.leftShoulderPivot.rotation.z) * damp;
      rig.leftElbowPivot.rotation.x += (pose.leftElbow.x - rig.leftElbowPivot.rotation.x) * damp;
      rig.leftElbowPivot.rotation.y += (pose.leftElbow.y - rig.leftElbowPivot.rotation.y) * damp;
      rig.leftElbowPivot.rotation.z += (pose.leftElbow.z - rig.leftElbowPivot.rotation.z) * damp;

      rig.rightShoulderPivot.rotation.x += (pose.rightShoulder.x - rig.rightShoulderPivot.rotation.x) * damp;
      rig.rightShoulderPivot.rotation.y += (pose.rightShoulder.y - rig.rightShoulderPivot.rotation.y) * damp;
      rig.rightShoulderPivot.rotation.z += (pose.rightShoulder.z - rig.rightShoulderPivot.rotation.z) * damp;
      rig.rightElbowPivot.rotation.x += (pose.rightElbow.x - rig.rightElbowPivot.rotation.x) * damp;
      rig.rightElbowPivot.rotation.y += (pose.rightElbow.y - rig.rightElbowPivot.rotation.y) * damp;
      rig.rightElbowPivot.rotation.z += (pose.rightElbow.z - rig.rightElbowPivot.rotation.z) * damp;

      rig.guardMat.opacity += (pose.guardShieldOpacity - rig.guardMat.opacity) * damp;
      rig.guardShield.visible = rig.guardMat.opacity > 0.02;
    }

    // Solo bag combo countdown decay
    if (this.state.bag.combo > 0) {
      const elapsed = Date.now() - this.lastLocalBagHitMs;
      const rem = Math.max(0, BOXING_BAG_COMBO_WINDOW_MS - elapsed);
      if (rem !== this.state.bag.comboRemainingMs) {
        this.state.bag.comboRemainingMs = rem;
        this.dirty = true;
      }
      if (rem <= 0) {
        this.state.bag.combo = 0;
        this.state.bag.score = 0;
        this.state.bag.hits = 0;
        this.dirty = true;
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += simDt;
      if (p.age >= p.life) {
        this.fxGroup.remove(p.mesh);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = p.age / p.life;
      p.vel.y -= p.gravity * simDt;
      p.mesh.position.addScaledVector(p.vel, simDt);
      p.mesh.rotation.x += p.rotVel.x * simDt;
      p.mesh.rotation.y += p.rotVel.y * simDt;
      p.mesh.rotation.z += p.rotVel.z * simDt;
      p.mat.opacity = 1 - t;
      const s = p.grow ? p.baseScale * (1 + t * 0.45) * (1 - t * 0.65) : p.baseScale * (1 - t * 0.7);
      p.mesh.scale.setScalar(Math.max(0.05, s));
    }

    // Expanding shock rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += simDt;
      if (r.age >= r.life) {
        this.fxGroup.remove(r.mesh);
        r.mat.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = r.age / r.life;
      r.mesh.scale.setScalar(0.5 + t * r.maxScale);
      r.mat.opacity = (1 - t) * 0.88;
      if (camera) r.mesh.quaternion.copy(camera.quaternion);
    }

    // Micro camera shake decay
    if (this.shakeTimer > 0) {
      this.shakeTimer = Math.max(0, this.shakeTimer - rawDt);
      const decay = this.shakeTimer / this.shakeDuration;
      const mag = this.shakeIntensity * decay * decay;
      this.shakeOffset.set(
        (Math.random() * 2 - 1) * mag,
        (Math.random() * 2 - 1) * mag * 0.85,
        (Math.random() * 2 - 1) * mag * 0.5
      );
      if (this.shakeTimer === 0) {
        this.shakeIntensity = 0;
        this.shakeOffset.set(0, 0, 0);
      }
    }

    // Callout & screen flash timers
    if (this.flashTimer > 0) {
      this.flashTimer = Math.max(0, this.flashTimer - rawDt);
      if (this.flashTimer === 0 && this.state.screenFlash !== 'none') {
        this.state.screenFlash = 'none';
        this.dirty = true;
      }
    }
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - rawDt);
      if (this.calloutTimer === 0 && this.state.calloutText !== null) {
        this.state.calloutText = null;
        this.dirty = true;
      }
    }

    // Throttled snapshot notification (max ~20 Hz)
    this.emitTimer += rawDt;
    if (this.dirty && this.emitTimer >= 0.05) {
      this.emitNow();
    }
  }

  private emitNow(): void {
    this.dirty = false;
    this.emitTimer = 0;
    const snap = this.getSnapshot();
    for (const listener of this.listeners) {
      listener(snap);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.unsubGameState?.();
    if (typeof window !== 'undefined') {
      if (this.unsubKeyDown) window.removeEventListener('keydown', this.unsubKeyDown);
      if (this.unsubKeyUp) window.removeEventListener('keyup', this.unsubKeyUp);
      if (this.unsubBlur) window.removeEventListener('blur', this.unsubBlur);
      if (this.unsubVis) document.removeEventListener('visibilitychange', this.unsubVis);
    }

    if (this.bagPivot) {
      this.scene.remove(this.bagPivot);
      this.bagPivot = null;
    }
    if (this.staticBagRef) {
      this.staticBagRef.visible = true;
      this.staticBagRef = null;
    }
    if (this.staticBagChainRef) {
      this.staticBagChainRef.visible = true;
      this.staticBagChainRef = null;
    }
    for (const rig of this.fighterRigs) {
      this.fxGroup.remove(rig.root);
    }

    for (const p of this.particles) {
      this.fxGroup.remove(p.mesh);
      p.mat.dispose();
    }
    this.particles.length = 0;
    for (const r of this.rings) {
      this.fxGroup.remove(r.mesh);
      r.mat.dispose();
    }
    this.rings.length = 0;
    this.scene.remove(this.fxGroup);

    this.sharedSparkGeo.dispose();
    this.sharedStarGeo.dispose();
    this.sharedRingGeo.dispose();
    for (const g of this.disposedGeos) g.dispose();
    for (const m of this.disposedMats) m.dispose();
    this.listeners.clear();
  }
}

export default BoxingController;
