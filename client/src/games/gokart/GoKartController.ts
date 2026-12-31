import * as THREE from 'three';
import { getGoKartTrackPoints } from '@/world/VenueArchitectures';

export const GOKART_LIVERY_COLORS: readonly string[] = [
  '#C24136', // NilfCon Kırmızısı
  '#2D5447', // Çam Yeşili
  '#D4A259', // Antik Pirinç
  '#3A5A78', // Boğaz Çeliği
  '#9C4A2F', // Bakır Kestane
  '#F4EFE6', // Kış Fildişi
  '#6B3FA0', // Gece Moru
  '#2A9D8F', // Kış Turkuazı
];

export const GOKART_TOTAL_LAPS = 3;
export const GOKART_CHECKPOINT_COUNT = 6;
const TRACK_HALF_WIDTH = 5.1;
const BARRIER_HALF_WIDTH = 6.0; // Soft tire-barrier bounce edge matched to 10.2m wide F1 GP circuit
const CURB_START_OFFSET = 4.65;
const CHECKPOINT_GATE_WIDTH = 15.5; // Generous 15.5m swept gate radius for 100% reliable registration every lap
const KART_COLLISION_RADIUS = 0.96;
const SPEED_DISPLAY_SCALE = 3.9; // m/s -> arcade km/h readout (~105 km/h base, ~130 km/h nitro)

export interface GoKartTouchInput {
  gas: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  drift: boolean;
  nitro: boolean;
}

export interface GoKartCheckpointGate {
  index: number;
  x: number;
  z: number;
  yaw: number;
}

export interface GoKartRemoteRacer {
  playerId: string;
  playerName: string;
  seatIndex: number;
  liveryColor: string;
  connected: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedKmh: number;
  drifting: boolean;
  boosting: boolean;
  steering: number;
}

export interface GoKartTelemetrySample {
  x: number;
  y: number;
  z: number;
  yaw: number;
  speedKmh: number;
  drifting: boolean;
  boosting: boolean;
  steering: number;
  lap: number;
  checkpointIndex: number;
  progress: number;
}

export interface GoKartHudSnapshot {
  speedKmh: number;
  nitro: number; // 0..100
  isDrifting: boolean;
  isBoosting: boolean;
  wrongWay: boolean;
  revPct: number; // 0..1 (countdown engine revving & driving)
  lap: number;
  nextCheckpoint: number;
  progress: number;
  position: THREE.Vector3;
  rotationY: number;
  isTouchingCurb: boolean;
}

export interface GoKartControllerCallbacks {
  onCheckpoint?: (checkpointIndex: number, x: number, z: number) => void;
  onTelemetry?: (sample: GoKartTelemetrySample) => void;
  onBarrierHit?: (intensity: number) => void;
  onLapAdvance?: (newLap: number) => void;
}

export interface GoKartControllerOptions {
  scene: THREE.Scene;
  seatIndex?: number;
  liveryColor?: string;
  callbacks?: GoKartControllerCallbacks;
  bindKeyboard?: boolean;
  showDriver?: boolean;
}

interface KartMeshParts {
  root: THREE.Group;
  bodyTilt: THREE.Group;
  steeringWheel: THREE.Group;
  frontLeftPivot: THREE.Group;
  frontRightPivot: THREE.Group;
  wheels: THREE.Mesh[];
  brakeLightMat: THREE.MeshStandardMaterial;
  exhaustGlowMat: THREE.MeshStandardMaterial;
  scarfTail: THREE.Mesh | null;
  driverGroup: THREE.Group;
  disposables: {
    geos: THREE.BufferGeometry[];
    mats: THREE.Material[];
    texs: THREE.Texture[];
  };
}

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  active: boolean;
  kind: 'spark' | 'snow' | 'flame';
}

interface RemoteKartInstance {
  parts: KartMeshParts;
  targetPos: THREE.Vector3;
  targetYaw: number;
  speedKmh: number;
  steering: number;
  drifting: boolean;
  boosting: boolean;
  lastSeenMs: number;
}

interface TrackSample {
  x: number;
  z: number;
  tx: number;
  tz: number;
  px: number;
  pz: number;
  t: number; // 0..1 around loop
  arcMeters: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerpAngle(a: number, b: number, alpha: number): number {
  let diff = ((b - a + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
  return a + diff * alpha;
}

function makeNumberPlateTexture(raceNumber: number, accentHex: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 96;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#F4EFE6';
  ctx.fillRect(0, 0, 128, 96);

  // Outer brass border
  ctx.strokeStyle = '#14171C';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 120, 88);

  // Top livery stripe
  ctx.fillStyle = accentHex;
  ctx.fillRect(8, 8, 112, 16);

  // Number
  ctx.fillStyle = '#14171C';
  ctx.font = 'bold 54px "Georgia", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(raceNumber), 64, 58);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Builds a detailed multi-part chibi 3D Go-Kart mesh matching the NilfCon Editorial Craft palette.
 */
export function buildGoKartMesh(
  raceNumber: number,
  liveryColor: string,
  showDriver = true
): KartMeshParts {
  const root = new THREE.Group();
  root.name = `GoKart_${raceNumber}`;
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];
  const texs: THREE.Texture[] = [];

  const tGeo = <T extends THREE.BufferGeometry>(g: T): T => {
    geos.push(g);
    return g;
  };
  const tMat = <T extends THREE.Material>(m: T): T => {
    mats.push(m);
    return m;
  };
  const tTex = <T extends THREE.Texture>(t: T): T => {
    texs.push(t);
    return t;
  };

  const paintMat = tMat(
    new THREE.MeshStandardMaterial({
      color: liveryColor,
      roughness: 0.28,
      metalness: 0.24,
    })
  );
  const chassisDarkMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#1C2128',
      roughness: 0.62,
      metalness: 0.38,
    })
  );
  const steelMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#8D95A0',
      roughness: 0.28,
      metalness: 0.85,
    })
  );
  const brassMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#D4A259',
      roughness: 0.32,
      metalness: 0.82,
    })
  );
  const rubberMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#16181C',
      roughness: 0.92,
      metalness: 0.05,
    })
  );
  const creamMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#F4EFE6',
      roughness: 0.45,
      metalness: 0.06,
    })
  );
  const seatMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#252930',
      roughness: 0.86,
      metalness: 0.08,
    })
  );
  const headlightMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#FFF4D4',
      emissive: new THREE.Color('#FFD27A'),
      emissiveIntensity: 1.9,
      roughness: 0.15,
      toneMapped: false,
    })
  );
  const brakeLightMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#5A1614',
      emissive: new THREE.Color('#FF3B30'),
      emissiveIntensity: 0.55,
      roughness: 0.2,
      toneMapped: false,
    })
  );
  const exhaustGlowMat = tMat(
    new THREE.MeshStandardMaterial({
      color: '#2C1810',
      emissive: new THREE.Color('#FF7A28'),
      emissiveIntensity: 0.1,
      roughness: 0.35,
      toneMapped: false,
    })
  );

  // ── Lower Floorpan & Structural Chassis ───────────────────────────────────
  const floorpan = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.12, 0.12, 1.88)), chassisDarkMat);
  floorpan.position.set(0, 0.22, -0.02);
  floorpan.castShadow = true;
  floorpan.receiveShadow = true;
  bodyTilt.add(floorpan);

  // Side pods with brass accent stripe
  const podGeo = tGeo(new THREE.BoxGeometry(0.26, 0.26, 1.18));
  const stripeGeo = tGeo(new THREE.BoxGeometry(0.03, 0.06, 1.16));
  for (const sx of [-0.58, 0.58]) {
    const pod = new THREE.Mesh(podGeo, paintMat);
    pod.position.set(sx, 0.32, -0.04);
    pod.castShadow = true;
    pod.receiveShadow = true;
    bodyTilt.add(pod);

    const stripe = new THREE.Mesh(stripeGeo, brassMat);
    stripe.position.set(sx + Math.sign(sx) * 0.135, 0.34, -0.04);
    bodyTilt.add(stripe);
  }

  // Sculpted front nose cone fairing (+Z is forward)
  const noseBase = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.68, 0.26, 0.82)), paintMat);
  noseBase.position.set(0, 0.34, 0.68);
  noseBase.rotation.x = 0.22;
  noseBase.castShadow = true;
  bodyTilt.add(noseBase);

  const noseTip = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.86, 0.14, 0.36)), paintMat);
  noseTip.position.set(0, 0.24, 1.08);
  noseTip.castShadow = true;
  bodyTilt.add(noseTip);

  // Front racing number plate
  const plateTex = tTex(makeNumberPlateTexture(raceNumber, liveryColor));
  const plateMat = tMat(
    new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.35, metalness: 0.08 })
  );
  const numberPlate = new THREE.Mesh(tGeo(new THREE.PlaneGeometry(0.46, 0.34)), plateMat);
  numberPlate.position.set(0, 0.44, 0.94);
  numberPlate.rotation.x = -0.92;
  bodyTilt.add(numberPlate);

  // Rear engine cowl
  const engineBlock = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.56, 0.34, 0.46)), chassisDarkMat);
  engineBlock.position.set(0, 0.44, -0.66);
  engineBlock.castShadow = true;
  bodyTilt.add(engineBlock);

  const engineFin = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.6, 0.06, 0.38)), brassMat);
  engineFin.position.set(0, 0.62, -0.66);
  bodyTilt.add(engineFin);

  // Tubular front & rear bumper guards
  const frontBumper = new THREE.Mesh(
    tGeo(new THREE.CylinderGeometry(0.045, 0.045, 1.18, 8)),
    chassisDarkMat
  );
  frontBumper.rotation.z = Math.PI / 2;
  frontBumper.position.set(0, 0.21, 1.24);
  bodyTilt.add(frontBumper);

  const rearBumper = new THREE.Mesh(
    tGeo(new THREE.CylinderGeometry(0.05, 0.05, 1.38, 8)),
    chassisDarkMat
  );
  rearBumper.rotation.z = Math.PI / 2;
  rearBumper.position.set(0, 0.26, -1.08);
  bodyTilt.add(rearBumper);

  // ── Bucket Seat & Headrest ────────────────────────────────────────────────
  const seatBase = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.62, 0.14, 0.56)), seatMat);
  seatBase.position.set(0, 0.33, -0.14);
  bodyTilt.add(seatBase);

  const seatBack = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.6, 0.58, 0.14)), seatMat);
  seatBack.position.set(0, 0.58, -0.38);
  seatBack.rotation.x = -0.22;
  seatBack.castShadow = true;
  bodyTilt.add(seatBack);

  const bolsterGeo = tGeo(new THREE.BoxGeometry(0.11, 0.34, 0.44));
  for (const bx of [-0.3, 0.3]) {
    const bolster = new THREE.Mesh(bolsterGeo, paintMat);
    bolster.position.set(bx, 0.46, -0.18);
    bodyTilt.add(bolster);
  }

  // ── Steering Column & Rotating Steering Wheel ─────────────────────────────
  const column = new THREE.Mesh(
    tGeo(new THREE.CylinderGeometry(0.036, 0.044, 0.56, 8)),
    steelMat
  );
  column.position.set(0, 0.55, 0.4);
  column.rotation.x = -0.82;
  bodyTilt.add(column);

  const steeringWheel = new THREE.Group();
  steeringWheel.position.set(0, 0.72, 0.22);
  steeringWheel.rotation.x = 0.72;
  const wheelRim = new THREE.Mesh(tGeo(new THREE.TorusGeometry(0.16, 0.026, 8, 16)), rubberMat);
  steeringWheel.add(wheelRim);
  const wheelHub = new THREE.Mesh(tGeo(new THREE.CylinderGeometry(0.048, 0.048, 0.04, 10)), brassMat);
  wheelHub.rotation.x = Math.PI / 2;
  steeringWheel.add(wheelHub);
  const topMark = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.04, 0.04, 0.04)), creamMat);
  topMark.position.set(0, 0.16, 0);
  steeringWheel.add(topMark);
  bodyTilt.add(steeringWheel);

  // ── Rear Spoiler Wing ─────────────────────────────────────────────────────
  const pylonGeo = tGeo(new THREE.BoxGeometry(0.07, 0.42, 0.16));
  for (const px of [-0.34, 0.34]) {
    const pylon = new THREE.Mesh(pylonGeo, chassisDarkMat);
    pylon.position.set(px, 0.72, -0.88);
    pylon.rotation.x = -0.18;
    pylon.castShadow = true;
    bodyTilt.add(pylon);
  }
  const wingBlade = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.36, 0.07, 0.32)), paintMat);
  wingBlade.position.set(0, 0.94, -0.94);
  wingBlade.rotation.x = 0.22;
  wingBlade.castShadow = true;
  bodyTilt.add(wingBlade);

  const wingAccent = new THREE.Mesh(tGeo(new THREE.BoxGeometry(1.37, 0.024, 0.06)), brassMat);
  wingAccent.position.set(0, 0.96, -1.04);
  wingAccent.rotation.x = 0.22;
  bodyTilt.add(wingAccent);

  const endplateGeo = tGeo(new THREE.BoxGeometry(0.05, 0.24, 0.42));
  for (const ex of [-0.69, 0.69]) {
    const endplate = new THREE.Mesh(endplateGeo, chassisDarkMat);
    endplate.position.set(ex, 0.93, -0.94);
    endplate.castShadow = true;
    bodyTilt.add(endplate);
  }

  // ── Twin Angled Exhaust Pipes ─────────────────────────────────────────────
  const pipeGeo = tGeo(new THREE.CylinderGeometry(0.062, 0.072, 0.48, 10));
  const glowCapGeo = tGeo(new THREE.CircleGeometry(0.052, 10));
  for (const ex of [-0.24, 0.24]) {
    const pipe = new THREE.Mesh(pipeGeo, steelMat);
    pipe.position.set(ex, 0.48, -0.98);
    pipe.rotation.x = Math.PI * 0.44;
    pipe.castShadow = true;
    bodyTilt.add(pipe);

    const glow = new THREE.Mesh(glowCapGeo, exhaustGlowMat);
    glow.position.set(ex, 0.525, -1.21);
    glow.rotation.y = Math.PI;
    glow.rotation.x = -0.18;
    bodyTilt.add(glow);
  }

  // ── Headlights & Rear Brake Light Bar ─────────────────────────────────────
  const lightPodGeo = tGeo(new THREE.CylinderGeometry(0.08, 0.095, 0.14, 10));
  const lensGeo = tGeo(new THREE.CircleGeometry(0.068, 10));
  for (const lx of [-0.34, 0.34]) {
    const pod = new THREE.Mesh(lightPodGeo, chassisDarkMat);
    pod.rotation.x = Math.PI / 2;
    pod.position.set(lx, 0.4, 0.92);
    bodyTilt.add(pod);

    const lens = new THREE.Mesh(lensGeo, headlightMat);
    lens.position.set(lx, 0.4, 0.992);
    bodyTilt.add(lens);
  }

  const brakeBar = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.84, 0.08, 0.05)), brakeLightMat);
  brakeBar.position.set(0, 0.42, -0.91);
  bodyTilt.add(brakeBar);

  // ── 4 Rotating Wheels (Front Steerable Pivots + Wide Rear Slicks) ─────────
  const wheels: THREE.Mesh[] = [];
  const makeWheel = (radius: number, width: number): THREE.Mesh => {
    const tire = new THREE.Mesh(
      tGeo(new THREE.CylinderGeometry(radius, radius, width, 16)),
      rubberMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;

    const rim = new THREE.Mesh(
      tGeo(new THREE.CylinderGeometry(radius * 0.58, radius * 0.58, width + 0.02, 10)),
      brassMat
    );
    tire.add(rim);

    // Crossbar spoke so rotation is visually crisp!
    const spoke = new THREE.Mesh(
      tGeo(new THREE.BoxGeometry(radius * 1.04, width + 0.036, radius * 0.22)),
      chassisDarkMat
    );
    tire.add(spoke);
    const spoke2 = new THREE.Mesh(
      tGeo(new THREE.BoxGeometry(radius * 0.22, width + 0.036, radius * 1.04)),
      chassisDarkMat
    );
    tire.add(spoke2);

    return tire;
  };

  const frontLeftPivot = new THREE.Group();
  frontLeftPivot.position.set(0.68, 0.24, 0.72);
  const flWheel = makeWheel(0.24, 0.22);
  frontLeftPivot.add(flWheel);
  root.add(frontLeftPivot);
  wheels.push(flWheel);

  const frontRightPivot = new THREE.Group();
  frontRightPivot.position.set(-0.68, 0.24, 0.72);
  const frWheel = makeWheel(0.24, 0.22);
  frontRightPivot.add(frWheel);
  root.add(frontRightPivot);
  wheels.push(frWheel);

  const rlWheel = makeWheel(0.29, 0.3);
  rlWheel.position.set(0.76, 0.29, -0.68);
  root.add(rlWheel);
  wheels.push(rlWheel);

  const rrWheel = makeWheel(0.29, 0.3);
  rrWheel.position.set(-0.76, 0.29, -0.68);
  root.add(rrWheel);
  wheels.push(rrWheel);

  // Rear axle bar
  const rearAxle = new THREE.Mesh(
    tGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.48, 8)),
    steelMat
  );
  rearAxle.rotation.z = Math.PI / 2;
  rearAxle.position.set(0, 0.29, -0.68);
  root.add(rearAxle);

  // ── Chibi Driver (toggleable) ─────────────────────────────────────────────
  const driverGroup = new THREE.Group();
  driverGroup.visible = showDriver;
  const torso = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.46, 0.42, 0.34)), paintMat);
  torso.position.set(0, 0.62, -0.14);
  torso.castShadow = true;
  driverGroup.add(torso);

  const helmet = new THREE.Mesh(tGeo(new THREE.SphereGeometry(0.27, 16, 12)), creamMat);
  helmet.position.set(0, 1.0, -0.11);
  helmet.castShadow = true;
  driverGroup.add(helmet);

  const helmetStripe = new THREE.Mesh(
    tGeo(new THREE.BoxGeometry(0.09, 0.56, 0.56)),
    paintMat
  );
  helmetStripe.position.set(0, 1.0, -0.11);
  helmetStripe.scale.set(1, 0.52, 0.52);
  driverGroup.add(helmetStripe);

  const visor = new THREE.Mesh(
    tGeo(new THREE.BoxGeometry(0.4, 0.16, 0.22)),
    tMat(
      new THREE.MeshStandardMaterial({
        color: '#181E27',
        roughness: 0.1,
        metalness: 0.85,
      })
    )
  );
  visor.position.set(0, 0.99, 0.07);
  driverGroup.add(visor);

  // Cozy winter scarf tail swaying behind driver
  const scarfRing = new THREE.Mesh(tGeo(new THREE.TorusGeometry(0.18, 0.052, 6, 12)), brassMat);
  scarfRing.rotation.x = Math.PI / 2;
  scarfRing.position.set(0, 0.81, -0.11);
  driverGroup.add(scarfRing);

  const scarfTail = new THREE.Mesh(tGeo(new THREE.BoxGeometry(0.13, 0.04, 0.46)), brassMat);
  scarfTail.position.set(0.06, 0.8, -0.36);
  scarfTail.rotation.x = 0.16;
  driverGroup.add(scarfTail);

  bodyTilt.add(driverGroup);

  return {
    root,
    bodyTilt,
    steeringWheel,
    frontLeftPivot,
    frontRightPivot,
    wheels,
    brakeLightMat,
    exhaustGlowMat,
    scarfTail,
    driverGroup,
    disposables: { geos, mats, texs },
  };
}

function disposeKartParts(parts: KartMeshParts): void {
  parts.root.parent?.remove(parts.root);
  for (const g of parts.disposables.geos) g.dispose();
  for (const m of parts.disposables.mats) m.dispose();
  for (const t of parts.disposables.texs) t.dispose();
}

export class GoKartController {
  public readonly kart: KartMeshParts;
  public readonly group = new THREE.Group();

  private readonly scene: THREE.Scene;
  private readonly callbacks: GoKartControllerCallbacks;
  private readonly trackSamples: TrackSample[] = [];
  private readonly checkpoints: GoKartCheckpointGate[] = [];
  private trackLengthMeters = 505;
  private readonly startLightMats: THREE.MeshStandardMaterial[] = [];
  private readonly startLightGroup = new THREE.Group();
  private readonly remoteKarts = new Map<string, RemoteKartInstance>();
  private readonly particles: Particle[] = [];
  private readonly particleGeo: THREE.BufferGeometry;

  private readonly nextGateRing: THREE.Mesh;
  private readonly nextGateMat: THREE.MeshBasicMaterial;
  private readonly nextGateGeo: THREE.BufferGeometry;

  private readonly keyState = new Set<string>();
  private touchState: GoKartTouchInput = {
    gas: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  };
  private keyboardBound = false;

  // Driving physics state
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3();
  private yaw = 0;
  private speed = 0; // signed m/s along heading
  private steering = 0; // -1..1
  private nitro = 40; // start with a friendly boost reserve
  private isDrifting = false;
  private isBoosting = false;
  private driftDir = 0;
  private revPct = 0;
  private wrongWay = false;
  private isTouchingCurb = false;

  // Race state mirrored from server
  private phase: 'waiting' | 'countdown' | 'racing' | 'finished' = 'waiting';
  private seatIndex = 0;
  private lap = 1;
  private nextCheckpoint = 1;
  private progress = 0;
  private lastTelemetryAtMs = 0;
  private lastCheckpointEmitMs = 0;
  private particleSpawnAccum = 0;
  private wheelAngle = 0;
  private finishOrbitAngle = 0;

  // Camera spring state
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  private camInitialized = false;
  private camShake = 0;

  // Scratch vectors to minimize GC
  private readonly tmpVec = new THREE.Vector3();
  private readonly tmpVec2 = new THREE.Vector3();

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const code = e.code;
    if (
      code === 'ArrowUp' ||
      code === 'ArrowDown' ||
      code === 'ArrowLeft' ||
      code === 'ArrowRight' ||
      code === 'Space'
    ) {
      e.preventDefault();
    }
    this.keyState.add(code);
    if (code === 'KeyR' && this.phase === 'racing') {
      this.respawnOnTrack();
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keyState.delete(e.code);
  };

  private readonly onWindowBlur = (): void => {
    this.keyState.clear();
  };

  constructor(options: GoKartControllerOptions) {
    this.scene = options.scene;
    this.callbacks = options.callbacks ?? {};
    this.seatIndex = options.seatIndex ?? 0;

    const livery =
      options.liveryColor ?? GOKART_LIVERY_COLORS[this.seatIndex % GOKART_LIVERY_COLORS.length];

    this.group.name = 'GoKartControllerGroup';
    this.buildTrackSamples();

    this.kart = buildGoKartMesh(this.seatIndex + 1, livery, options.showDriver ?? true);
    this.group.add(this.kart.root);

    // Subtle brass/paper ground checkpoint guide (sized for 10.2m wide F1 circuit)
    this.nextGateGeo = new THREE.RingGeometry(3.8, 4.5, 32);
    this.nextGateGeo.rotateX(-Math.PI / 2);
    this.nextGateMat = new THREE.MeshBasicMaterial({
      color: '#D4A259',
      transparent: true,
      opacity: 0.65,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.nextGateRing = new THREE.Mesh(this.nextGateGeo, this.nextGateMat);
    this.nextGateRing.visible = false;
    this.group.add(this.nextGateRing);

    // 5-light F1 countdown bar suspended over the start line during countdown
    this.buildStartLightBar();

    // Particle pool for drift sparks, snow puffs & nitro flame
    this.particleGeo = new THREE.SphereGeometry(0.11, 6, 5);
    for (let i = 0; i < 64; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: '#F4EFE6',
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.particleGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.particles.push({
        mesh,
        mat,
        vel: new THREE.Vector3(),
        age: 0,
        life: 0.5,
        startScale: 1,
        endScale: 0.2,
        active: false,
        kind: 'snow',
      });
    }

    this.scene.add(this.group);
    this.placeOnGrid(this.seatIndex);

    if (options.bindKeyboard !== false) {
      this.attachInput();
    }
  }

  private buildTrackSamples(): void {
    const pts = getGoKartTrackPoints(224);
    const n = pts.length;
    this.trackSamples.length = 0;
    this.checkpoints.length = 0;

    // Compute exact circuit total arc length dynamically
    let totalLen = 0;
    const cumArc: number[] = [0];
    for (let i = 0; i < n; i++) {
      if (i > 0) {
        totalLen += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].z - pts[i - 1].z);
        cumArc.push(totalLen);
      }
    }
    if (n > 1) {
      totalLen += Math.hypot(pts[0].x - pts[n - 1].x, pts[0].z - pts[n - 1].z);
    }
    this.trackLengthMeters = Math.max(40, totalLen);

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const prev = pts[(i - 1 + n) % n];
      const next = pts[(i + 1) % n];
      const tx = next.x - prev.x;
      const tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      const ntx = tx / len;
      const ntz = tz / len;

      this.trackSamples.push({
        x: p.x,
        z: p.z,
        tx: ntx,
        tz: ntz,
        px: -ntz,
        pz: ntx,
        t: cumArc[i] / this.trackLengthMeters,
        arcMeters: cumArc[i],
      });
    }

    // 6 ordered checkpoint gates evenly distributed by arc length around the GP circuit
    for (let i = 0; i < GOKART_CHECKPOINT_COUNT; i++) {
      const targetArc = (i / GOKART_CHECKPOINT_COUNT) * this.trackLengthMeters;
      let sampleIdx = 0;
      for (let j = 0; j < n; j++) {
        if (this.trackSamples[j].arcMeters >= targetArc) {
          sampleIdx = j;
          break;
        }
      }
      const s = this.trackSamples[sampleIdx];
      this.checkpoints.push({
        index: i,
        x: s.x,
        z: s.z,
        yaw: Math.atan2(s.tx, s.tz),
      });
    }
  }

  private buildStartLightBar(): void {
    if (this.trackSamples.length === 0) return;
    const s0 = this.trackSamples[0];
    this.startLightGroup.position.set(s0.x, 4.1, s0.z);
    this.startLightGroup.rotation.y = Math.atan2(s0.tx, s0.tz);

    const housing = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 0.72, 0.34),
      new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.48, metalness: 0.4 })
    );
    this.startLightGroup.add(housing);

    const bulbGeo = new THREE.CircleGeometry(0.22, 16);
    for (let i = 0; i < 5; i++) {
      const mat = new THREE.MeshStandardMaterial({
        color: '#2A1412',
        emissive: new THREE.Color('#C24136'),
        emissiveIntensity: 0.12,
        roughness: 0.25,
        toneMapped: false,
      });
      this.startLightMats.push(mat);
      const lensF = new THREE.Mesh(bulbGeo, mat);
      lensF.position.set((i - 2) * 0.62, 0, -0.18);
      lensF.rotation.y = Math.PI;
      const lensB = new THREE.Mesh(bulbGeo, mat);
      lensB.position.set((i - 2) * 0.62, 0, 0.18);
      this.startLightGroup.add(lensF, lensB);
    }

    this.startLightGroup.visible = false;
    this.group.add(this.startLightGroup);
  }

  public setCountdownLights(litCount: number, isGo = false): void {
    this.startLightGroup.visible = this.phase === 'countdown' || isGo;
    for (let i = 0; i < this.startLightMats.length; i++) {
      const m = this.startLightMats[i];
      if (isGo) {
        m.emissive.set('#2D8F6F');
        m.emissiveIntensity = 2.6;
      } else if (i < litCount) {
        m.emissive.set('#C24136');
        m.emissiveIntensity = 2.6;
      } else {
        m.emissive.set('#C24136');
        m.emissiveIntensity = 0.08;
      }
    }
  }

  public getCheckpointGates(): GoKartCheckpointGate[] {
    return this.checkpoints.map((g) => ({ ...g }));
  }

  public attachInput(): void {
    if (this.keyboardBound || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onKeyDown, { passive: false });
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    this.keyboardBound = true;
  }

  public detachInput(): void {
    if (!this.keyboardBound || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    this.keyState.clear();
    this.keyboardBound = false;
  }

  public setTouchInput(patch: Partial<GoKartTouchInput>): void {
    this.touchState = { ...this.touchState, ...patch };
  }

  public resetTouchInput(): void {
    this.touchState = {
      gas: false,
      brake: false,
      left: false,
      right: false,
      drift: false,
      nitro: false,
    };
  }

  public setDriverVisible(visible: boolean): void {
    this.kart.driverGroup.visible = visible;
  }

  public setSeatIndex(seatIndex: number): void {
    this.seatIndex = seatIndex;
  }

  private raceMode: 'pvp' | 'time_trial' = 'pvp';
  private readonly prevPos = new THREE.Vector3();

  public setMode(mode: 'pvp' | 'time_trial'): void {
    this.raceMode = mode;
  }

  public setPhase(phase: 'waiting' | 'countdown' | 'racing' | 'finished'): void {
    const prev = this.phase;
    this.phase = phase;
    if (phase === 'countdown' && prev !== 'countdown') {
      this.placeOnGrid(this.seatIndex);
      this.nitro = 40;
      this.lap = 1;
      this.nextCheckpoint = 1;
      this.camInitialized = false;
    }
    if (phase === 'waiting' && prev !== 'waiting') {
      this.placeOnGrid(this.seatIndex);
    }
    if (phase === 'finished') {
      this.isDrifting = false;
      this.isBoosting = false;
      this.finishOrbitAngle = 0;
    }
    this.nextGateRing.visible = phase === 'racing';
    this.startLightGroup.visible = phase === 'countdown';
    if (phase === 'racing') {
      this.setCountdownLights(5, true);
      this.startLightGroup.visible = false;
    }
  }

  public syncServerProgress(lap: number, nextCheckpoint: number): void {
    if (lap > this.lap) {
      this.lap = lap;
      this.callbacks.onLapAdvance?.(lap);
    } else {
      this.lap = lap;
    }
    this.nextCheckpoint = nextCheckpoint;
  }

  public placeOnGrid(seatIndex: number): void {
    const row = Math.floor(seatIndex / 2);
    const col = seatIndex % 2 === 0 ? -1 : 1;
    // Place grid karts cleanly by arc-length meters behind the start/finish gantry
    const metersBehindStart = 3.6 + row * 3.8;
    const targetArc =
      ((this.trackLengthMeters - metersBehindStart) % this.trackLengthMeters + this.trackLengthMeters) %
      this.trackLengthMeters;
    let s = this.trackSamples[0];
    let bestDiff = Infinity;
    for (let i = 0; i < this.trackSamples.length; i++) {
      const d = Math.abs(this.trackSamples[i].arcMeters - targetArc);
      if (d < bestDiff) {
        bestDiff = d;
        s = this.trackSamples[i];
      }
    }
    const lateral = col * 1.9;
    this.pos.set(s.x + s.px * lateral, this.sampleRoadHeight(lateral), s.z + s.pz * lateral);
    this.yaw = Math.atan2(s.tx, s.tz);
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.steering = 0;
    this.isDrifting = false;
    this.isBoosting = false;
    this.wrongWay = false;
    this.progress = 0;
    this.kart.root.position.copy(this.pos);
    this.kart.root.rotation.set(0, this.yaw, 0);
    this.kart.bodyTilt.rotation.set(0, 0, 0);
  }

  public respawnOnTrack(): void {
    if (this.trackSamples.length === 0) return;
    const { sample } = this.findClosestTrackSample(this.pos.x, this.pos.z);
    const tangentYaw = Math.atan2(sample.tx, sample.tz);
    this.pos.set(sample.x, this.sampleRoadHeight(0), sample.z);
    this.yaw = tangentYaw;
    this.vel.set(0, 0, 0);
    this.speed = 0;
    this.steering = 0;
    this.isDrifting = false;
    this.isBoosting = false;
    this.wrongWay = false;
    this.isTouchingCurb = false;
    this.kart.root.position.copy(this.pos);
    this.kart.root.rotation.set(0, this.yaw, 0);
    this.kart.bodyTilt.rotation.set(0, 0, 0);
  }

  private sampleRoadHeight(_lateral: number): number {
    return 0.06; // Flat y = 0 F1 circuit asphalt surface
  }

  private findClosestTrackSample(x: number, z: number): {
    sample: TrackSample;
    lateral: number;
    distSq: number;
  } {
    let best = this.trackSamples[0];
    let bestDistSq = Infinity;
    for (let i = 0; i < this.trackSamples.length; i++) {
      const s = this.trackSamples[i];
      const dx = x - s.x;
      const dz = z - s.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        best = s;
      }
    }
    const dx = x - best.x;
    const dz = z - best.z;
    const lateral = dx * best.px + dz * best.pz;
    return { sample: best, lateral, distSq: bestDistSq };
  }

  private spawnParticle(
    kind: 'spark' | 'snow' | 'flame',
    worldPos: THREE.Vector3,
    vel: THREE.Vector3,
    life: number,
    startScale: number,
    endScale: number
  ): void {
    const slot = this.particles.find((p) => !p.active);
    if (!slot) return;
    slot.active = true;
    slot.kind = kind;
    slot.age = 0;
    slot.life = life;
    slot.startScale = startScale;
    slot.endScale = endScale;
    slot.vel.copy(vel);
    slot.mesh.position.copy(worldPos);
    slot.mesh.scale.setScalar(startScale);
    slot.mesh.visible = true;
    if (kind === 'spark') {
      slot.mat.color.set('#E5BE7E');
      slot.mat.opacity = 0.95;
    } else if (kind === 'flame') {
      slot.mat.color.set('#E07A5F');
      slot.mat.opacity = 0.9;
    } else {
      slot.mat.color.set('#F4EFE6');
      slot.mat.opacity = 0.62;
    }
  }

  public syncRemoteRacers(racers: GoKartRemoteRacer[], myPlayerId: string | null): void {
    const nowMs = performance.now();
    const seen = new Set<string>();

    for (const r of racers) {
      if (r.playerId === myPlayerId || !r.connected) continue;
      seen.add(r.playerId);
      let inst = this.remoteKarts.get(r.playerId);
      if (!inst) {
        const parts = buildGoKartMesh(r.seatIndex + 1, r.liveryColor, true);
        parts.root.position.set(r.x, r.y, r.z);
        parts.root.rotation.y = r.yaw;
        this.group.add(parts.root);
        inst = {
          parts,
          targetPos: new THREE.Vector3(r.x, r.y, r.z),
          targetYaw: r.yaw,
          speedKmh: r.speedKmh,
          steering: r.steering,
          drifting: r.drifting,
          boosting: r.boosting,
          lastSeenMs: nowMs,
        };
        this.remoteKarts.set(r.playerId, inst);
      } else {
        inst.targetPos.set(r.x, r.y, r.z);
        inst.targetYaw = r.yaw;
        inst.speedKmh = r.speedKmh;
        inst.steering = r.steering;
        inst.drifting = r.drifting;
        inst.boosting = r.boosting;
        inst.lastSeenMs = nowMs;
      }
    }

    // Remove departed remote real players
    for (const [pid, inst] of this.remoteKarts.entries()) {
      if (!seen.has(pid)) {
        disposeKartParts(inst.parts);
        this.remoteKarts.delete(pid);
      }
    }
  }

  public clearRemoteRacers(): void {
    for (const inst of this.remoteKarts.values()) {
      disposeKartParts(inst.parts);
    }
    this.remoteKarts.clear();
  }

  public update(dtRaw: number, nowMs = Date.now()): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));

    const gas =
      this.keyState.has('KeyW') ||
      this.keyState.has('ArrowUp') ||
      this.touchState.gas;
    const brake =
      this.keyState.has('KeyS') ||
      this.keyState.has('ArrowDown') ||
      this.touchState.brake;
    const steerLeft =
      this.keyState.has('KeyA') ||
      this.keyState.has('ArrowLeft') ||
      this.touchState.left;
    const steerRight =
      this.keyState.has('KeyD') ||
      this.keyState.has('ArrowRight') ||
      this.touchState.right;
    const driftHeld =
      this.keyState.has('ShiftLeft') ||
      this.keyState.has('ShiftRight') ||
      this.touchState.drift;
    const nitroHeld = this.keyState.has('Space') || this.touchState.nitro;

    const targetSteer = (steerLeft ? 1 : 0) - (steerRight ? 1 : 0);
    this.steering = THREE.MathUtils.lerp(this.steering, targetSteer, Math.min(1, dt * 11));

    if (this.phase === 'countdown' || this.phase === 'waiting') {
      // Allow fun engine revving before lights out!
      const targetRev = gas ? 0.92 : 0.14;
      this.revPct = THREE.MathUtils.lerp(this.revPct, targetRev, Math.min(1, dt * 6));
      this.kart.bodyTilt.position.y = Math.sin(nowMs * 0.045) * (gas ? 0.012 : 0.003);
      this.kart.frontLeftPivot.rotation.y = this.steering * 0.42;
      this.kart.frontRightPivot.rotation.y = this.steering * 0.42;
      this.kart.steeringWheel.rotation.z = -this.steering * 0.65;
      this.kart.brakeLightMat.emissiveIntensity = brake ? 2.6 : 0.45;
      this.kart.exhaustGlowMat.emissiveIntensity = gas ? 0.85 : 0.1;
    } else if (this.phase === 'finished') {
      // Gentle coast down to halt after crossing finish line
      this.speed *= Math.max(0, 1 - dt * 1.6);
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      this.pos.x += fwdX * this.speed * dt;
      this.pos.z += fwdZ * this.speed * dt;
      this.resolveTrackBoundary(dt);
      this.revPct = THREE.MathUtils.lerp(this.revPct, 0.1, dt * 3);
      this.finishOrbitAngle += dt * 0.45;
    } else {
      // ── Active Racing Arcade-Sim Physics ───────────────────────────────────
      const canBoost = nitroHeld && this.nitro >= (this.isBoosting ? 1 : 15) && gas;
      this.isBoosting = canBoost;
      if (this.isBoosting) {
        this.nitro = Math.max(0, this.nitro - 28 * dt);
        this.camShake = Math.min(0.14, this.camShake + dt * 0.7);
      }

      const maxSpeed = this.isBoosting ? 33.5 : this.isTouchingCurb ? 22.0 : 26.8;
      const accel = this.isBoosting ? 31.0 : 19.5;
      const brakeForce = 26.0;
      const reverseMax = -8.5;

      if (gas) {
        this.speed += accel * dt;
      } else if (brake) {
        if (this.speed > 0.6) {
          this.speed -= brakeForce * dt;
        } else {
          this.speed -= 9.5 * dt;
        }
      } else {
        // Natural rolling resistance
        const drag = this.speed > 0 ? 5.2 : 8.5;
        if (Math.abs(this.speed) <= drag * dt) {
          this.speed = 0;
        } else {
          this.speed -= Math.sign(this.speed) * drag * dt;
        }
      }

      // Soft cap above max speed so coming off nitro feels smooth
      if (this.speed > maxSpeed) {
        this.speed = THREE.MathUtils.lerp(this.speed, maxSpeed, Math.min(1, dt * 3.8));
      } else if (this.speed < reverseMax) {
        this.speed = reverseMax;
      }

      // Drift initiation & nitro charging
      const wantDrift = driftHeld && this.speed > 7.5 && (Math.abs(targetSteer) > 0 || this.isDrifting);
      if (wantDrift) {
        if (!this.isDrifting) {
          this.isDrifting = true;
          this.driftDir = targetSteer !== 0 ? targetSteer : this.driftDir || 1;
        }
        // Charge nitro gauge while holding a real drift!
        this.nitro = Math.min(100, this.nitro + (18 + Math.abs(this.steering) * 14) * dt);
        // Subtle curb speed trim while sliding
        this.speed *= Math.max(0.95, 1 - 0.14 * dt);
      } else {
        this.isDrifting = false;
        this.driftDir = 0;
      }

      // Speed-sensitive steering response tuned for sweeping Esses & tight T1 hairpin
      const speedRatio = clamp(Math.abs(this.speed) / 14, 0, 1);
      const steerSign = this.speed >= -0.05 ? 1 : -1;
      const baseTurnRate = this.isDrifting ? 2.52 : 2.12;
      const driftBias = this.isDrifting ? this.driftDir * 0.26 : 0;
      const turnInput = clamp(this.steering + driftBias, -1.25, 1.25);
      this.yaw += turnInput * baseTurnRate * speedRatio * steerSign * dt;

      // Crisp arcade lateral grip blending (high-speed stability + playful controllable drift)
      const fwdX = Math.sin(this.yaw);
      const fwdZ = Math.cos(this.yaw);
      const desiredVx = fwdX * this.speed;
      const desiredVz = fwdZ * this.speed;
      const grip = this.isDrifting ? 3.2 : 9.4;
      const alpha = Math.min(1, grip * dt);
      this.vel.x = THREE.MathUtils.lerp(this.vel.x, desiredVx, alpha);
      this.vel.z = THREE.MathUtils.lerp(this.vel.z, desiredVz, alpha);

      this.prevPos.copy(this.pos);
      this.pos.x += this.vel.x * dt;
      this.pos.z += this.vel.z * dt;

      this.resolveTrackBoundary(dt);
      this.resolveKartToKartCollisions();

      // Update revPct for subtle chassis shake & sound cues
      this.revPct = clamp(Math.abs(this.speed) / 22 + (this.isBoosting ? 0.22 : 0), 0.12, 1);

      // Update checkpoints (swept segment test) & telemetry (skip telemetry bounce in solo time_trial for zero React lag!)
      this.checkCheckpoints(nowMs);
      const telemetryInterval = this.raceMode === 'time_trial' ? 1200 : 110;
      if (nowMs - this.lastTelemetryAtMs >= telemetryInterval) {
        this.lastTelemetryAtMs = nowMs;
        if (this.raceMode !== 'time_trial') {
          this.callbacks.onTelemetry?.({
            x: this.pos.x,
            y: this.pos.y,
            z: this.pos.z,
            yaw: this.yaw,
            speedKmh: Math.round(Math.abs(this.speed) * SPEED_DISPLAY_SCALE),
            drifting: this.isDrifting,
            boosting: this.isBoosting,
            steering: this.steering,
            lap: this.lap,
            checkpointIndex: this.nextCheckpoint,
            progress: this.progress,
          });
        }
      }
    }

    // ── Visual Mesh Sync (body roll, wheels, lights, exhaust, scarf) ────────
    this.wheelAngle += (this.speed / 0.27) * dt;
    this.kart.root.position.copy(this.pos);
    this.kart.root.rotation.set(0, this.yaw, 0);

    const rollTarget =
      -this.steering * clamp(Math.abs(this.speed) / 18, 0, 1) * (this.isDrifting ? 0.16 : 0.085);
    const driftVisualYaw = this.isDrifting ? this.driftDir * 0.19 : 0;
    const pitchTarget = this.isBoosting ? -0.045 : brake && this.speed > 2 ? 0.038 : 0;
    this.kart.bodyTilt.rotation.z = THREE.MathUtils.lerp(
      this.kart.bodyTilt.rotation.z,
      rollTarget,
      Math.min(1, dt * 10)
    );
    this.kart.bodyTilt.rotation.y = THREE.MathUtils.lerp(
      this.kart.bodyTilt.rotation.y,
      driftVisualYaw,
      Math.min(1, dt * 8)
    );
    this.kart.bodyTilt.rotation.x = THREE.MathUtils.lerp(
      this.kart.bodyTilt.rotation.x,
      pitchTarget,
      Math.min(1, dt * 8)
    );
    if (this.phase === 'racing') {
      const curbRumble = this.isTouchingCurb ? Math.sin(nowMs * 0.09) * 0.024 : 0;
      this.kart.bodyTilt.position.y = curbRumble;
    }

    this.kart.frontLeftPivot.rotation.y = this.steering * 0.44;
    this.kart.frontRightPivot.rotation.y = this.steering * 0.44;
    this.kart.steeringWheel.rotation.z = -this.steering * 0.72;
    for (const w of this.kart.wheels) {
      w.rotation.x = this.wheelAngle;
    }
    this.kart.brakeLightMat.emissiveIntensity = brake ? 2.8 : 0.5;
    this.kart.exhaustGlowMat.emissiveIntensity = this.isBoosting ? 3.2 : gas ? 0.65 : 0.1;

    if (this.kart.scarfTail) {
      this.kart.scarfTail.rotation.y =
        Math.sin(nowMs * 0.016) * (0.08 + clamp(Math.abs(this.speed) / 22, 0, 0.32));
    }

    // Spawn drift sparks, snow puffs & nitro exhaust flames
    this.spawnDriveParticles(dt);
    this.updateParticles(dt);

    // Update next checkpoint ring visual
    if (this.phase === 'racing' && this.checkpoints[this.nextCheckpoint]) {
      const g = this.checkpoints[this.nextCheckpoint];
      this.nextGateRing.position.set(g.x, 0.22, g.z);
      const pulse = 1 + Math.sin(nowMs * 0.008) * 0.08;
      this.nextGateRing.scale.setScalar(pulse);
      this.nextGateMat.opacity = 0.48 + Math.sin(nowMs * 0.008) * 0.18;
      this.nextGateMat.color.set(this.nextCheckpoint === 0 ? '#F4EFE6' : '#D4A259');
      this.nextGateRing.visible = true;
    } else {
      this.nextGateRing.visible = false;
    }

    // Smoothly interpolate remote real-player karts
    this.updateRemoteKarts(dt);

    // Decay camera shake
    this.camShake = Math.max(0, this.camShake - dt * 0.65);
  }

  private resolveTrackBoundary(dt: number): void {
    const closest = this.findClosestTrackSample(this.pos.x, this.pos.z);
    const { sample, lateral, distSq } = closest;

    // If the kart somehow gets far off-track (> trackHalfWidth + 4m), cleanly respawn
    // onto the nearest asphalt centerline point facing forward along the track tangent.
    const maxOffTrack = TRACK_HALF_WIDTH + 4.0;
    if (Math.abs(lateral) > maxOffTrack || distSq > maxOffTrack * maxOffTrack) {
      this.respawnOnTrack();
      return;
    }

    this.pos.y = this.sampleRoadHeight(lateral);
    this.isTouchingCurb = Math.abs(lateral) > CURB_START_OFFSET;
    this.progress = sample.t;

    // Check wrong-way indicator
    const fwdX = Math.sin(this.yaw);
    const fwdZ = Math.cos(this.yaw);
    const headingDot = fwdX * sample.tx + fwdZ * sample.tz;
    this.wrongWay = this.speed > 2.2 && headingDot < -0.35;

    // Clean tangent barrier sliding with gentle speed dampening (never strands or freezes the kart)
    if (Math.abs(lateral) > BARRIER_HALF_WIDTH) {
      const sign = Math.sign(lateral);
      this.pos.x = sample.x + sample.px * sign * BARRIER_HALF_WIDTH;
      this.pos.z = sample.z + sample.pz * sign * BARRIER_HALF_WIDTH;

      const vLat = this.vel.x * sample.px + this.vel.z * sample.pz;
      const vTan = this.vel.x * sample.tx + this.vel.z * sample.tz;

      if (vLat * sign > 0) {
        const scrapeDamp = Math.max(0.84, 1 - 0.55 * dt - Math.min(0.12, Math.abs(vLat) * 0.01));
        const slideTan = vTan * scrapeDamp;
        // Project velocity smoothly along track tangent with a tiny inward separation nudge
        this.vel.x = sample.tx * slideTan - sample.px * sign * 0.35;
        this.vel.z = sample.tz * slideTan - sample.pz * sign * 0.35;

        // Gently guide nose parallel to the barrier so the kart never gets wedged
        const tangentYaw = Math.atan2(sample.tx, sample.tz);
        const alignTarget = headingDot >= -0.2 ? tangentYaw : tangentYaw + Math.PI;
        this.yaw = lerpAngle(this.yaw, alignTarget, Math.min(1, dt * 5.5));

        const newFwdX = Math.sin(this.yaw);
        const newFwdZ = Math.cos(this.yaw);
        this.speed = this.vel.x * newFwdX + this.vel.z * newFwdZ;

        const intensity = clamp(Math.abs(vLat) / 14, 0.12, 1);
        this.camShake = Math.max(this.camShake, intensity * 0.14);
        this.callbacks.onBarrierHit?.(intensity);
      }
    }
  }

  private resolveKartToKartCollisions(): void {
    const minDist = KART_COLLISION_RADIUS * 2;
    for (const inst of this.remoteKarts.values()) {
      const dx = this.pos.x - inst.parts.root.position.x;
      const dz = this.pos.z - inst.parts.root.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.001 && d < minDist) {
        const nx = dx / d;
        const nz = dz / d;
        const push = (minDist - d) * 0.55;
        this.pos.x += nx * push;
        this.pos.z += nz * push;
        this.vel.x += nx * 2.2;
        this.vel.z += nz * 2.2;
        this.camShake = Math.max(this.camShake, 0.12);
      }
    }
  }

  private distToSegmentXZ(ax: number, az: number, bx: number, bz: number, px: number, pz: number): number {
    const abx = bx - ax;
    const abz = bz - az;
    const lenSq = abx * abx + abz * abz;
    if (lenSq < 1e-6) return Math.hypot(px - bx, pz - bz);
    const t = clamp(((px - ax) * abx + (pz - az) * abz) / lenSq, 0, 1);
    const cx = ax + abx * t;
    const cz = az + abz * t;
    return Math.hypot(px - cx, pz - cz);
  }

  private checkCheckpoints(nowMs: number): void {
    if (nowMs - this.lastCheckpointEmitMs < 520) return;

    // Swept segment check on expected gate AND next adjacent catch-up gate so high speed can never miss a gate!
    const expected = this.nextCheckpoint;
    const candidates =
      expected !== 0
        ? [expected, (expected + 1) % GOKART_CHECKPOINT_COUNT]
        : [0];

    for (const cpIdx of candidates) {
      const gate = this.checkpoints[cpIdx];
      if (!gate) continue;
      const dist = this.distToSegmentXZ(
        this.prevPos.x,
        this.prevPos.z,
        this.pos.x,
        this.pos.z,
        gate.x,
        gate.z
      );
      if (dist <= CHECKPOINT_GATE_WIDTH) {
        this.lastCheckpointEmitMs = nowMs;
        this.callbacks.onCheckpoint?.(cpIdx, this.pos.x, this.pos.z);

        // Optimistically advance local ring indicator (server remains authoritative via syncServerProgress)
        this.nextCheckpoint = cpIdx === 0 ? 1 : (cpIdx + 1) % GOKART_CHECKPOINT_COUNT;
        return;
      }
    }
  }

  private readonly tmpVec3 = new THREE.Vector3();
  private readonly hudPosScratch = new THREE.Vector3();

  private spawnDriveParticles(dt: number): void {
    if (this.phase !== 'racing') return;
    this.particleSpawnAccum += dt;
    if (this.particleSpawnAccum < 0.04) return;
    this.particleSpawnAccum = 0;

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const rightX = cosY;
    const rightZ = -sinY;

    if (this.isDrifting && Math.abs(this.speed) > 6) {
      for (const side of [-0.68, 0.68]) {
        this.tmpVec.set(
          this.pos.x + rightX * side - sinY * 0.72,
          this.pos.y + 0.12,
          this.pos.z + rightZ * side - cosY * 0.72
        );
        this.tmpVec2.set(
          -sinY * 2.4 + (Math.random() - 0.5) * 2.2,
          1.2 + Math.random() * 1.4,
          -cosY * 2.4 + (Math.random() - 0.5) * 2.2
        );
        this.spawnParticle('spark', this.tmpVec, this.tmpVec2, 0.28, 0.6, 0.1);
        this.tmpVec3.copy(this.tmpVec2).multiplyScalar(0.5);
        this.spawnParticle('snow', this.tmpVec, this.tmpVec3, 0.45, 0.9, 2.2);
      }
    } else if (this.isTouchingCurb && Math.abs(this.speed) > 5) {
      this.tmpVec.set(
        this.pos.x - sinY * 0.75 + (Math.random() - 0.5) * 0.8,
        this.pos.y + 0.14,
        this.pos.z - cosY * 0.75 + (Math.random() - 0.5) * 0.8
      );
      this.tmpVec2.set(
        (Math.random() - 0.5) * 1.5,
        0.9 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.5
      );
      this.spawnParticle('snow', this.tmpVec, this.tmpVec2, 0.42, 0.8, 1.9);
    }

    if (this.isBoosting) {
      for (const side of [-0.24, 0.24]) {
        this.tmpVec.set(
          this.pos.x + rightX * side - sinY * 1.24,
          this.pos.y + 0.52,
          this.pos.z + rightZ * side - cosY * 1.24
        );
        this.tmpVec2.set(
          -sinY * 5.2 + (Math.random() - 0.5) * 0.8,
          0.35 + Math.random() * 0.4,
          -cosY * 5.2 + (Math.random() - 0.5) * 0.8
        );
        this.spawnParticle('flame', this.tmpVec, this.tmpVec2, 0.22, 1.05, 0.15);
      }
    }
  }

  private updateParticles(dt: number): void {
    for (const p of this.particles) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        p.active = false;
        p.mesh.visible = false;
        continue;
      }
      const k = p.age / p.life;
      p.mesh.position.addScaledVector(p.vel, dt);
      if (p.kind === 'spark') p.vel.y -= 7.2 * dt;
      p.mesh.scale.setScalar(THREE.MathUtils.lerp(p.startScale, p.endScale, k));
      p.mat.opacity = (p.kind === 'snow' ? 0.55 : 0.9) * (1 - k);
    }
  }

  private updateRemoteKarts(dt: number): void {
    const posAlpha = Math.min(1, dt * 10);
    for (const inst of this.remoteKarts.values()) {
      inst.parts.root.position.lerp(inst.targetPos, posAlpha);
      inst.parts.root.rotation.y = lerpAngle(inst.parts.root.rotation.y, inst.targetYaw, posAlpha);
      inst.parts.frontLeftPivot.rotation.y = inst.steering * 0.4;
      inst.parts.frontRightPivot.rotation.y = inst.steering * 0.4;
      inst.parts.steeringWheel.rotation.z = -inst.steering * 0.65;
      inst.parts.exhaustGlowMat.emissiveIntensity = inst.boosting ? 2.8 : 0.15;
      const wheelSpin = ((inst.speedKmh / SPEED_DISPLAY_SCALE) / 0.27) * dt;
      for (const w of inst.parts.wheels) {
        w.rotation.x += wheelSpin;
      }
      if (inst.drifting) {
        inst.parts.bodyTilt.rotation.z = THREE.MathUtils.lerp(
          inst.parts.bodyTilt.rotation.z,
          -inst.steering * 0.14,
          posAlpha
        );
      } else {
        inst.parts.bodyTilt.rotation.z = THREE.MathUtils.lerp(
          inst.parts.bodyTilt.rotation.z,
          0,
          posAlpha
        );
      }
    }
  }

  public updateCamera(camera: THREE.PerspectiveCamera, dtRaw: number): void {
    const dt = Math.min(0.05, Math.max(0.001, dtRaw));
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    if (this.phase === 'finished') {
      const orbitDist = 6.2;
      const ox = Math.sin(this.yaw + Math.PI + this.finishOrbitAngle) * orbitDist;
      const oz = Math.cos(this.yaw + Math.PI + this.finishOrbitAngle) * orbitDist;
      this.tmpVec.set(this.pos.x + ox, this.pos.y + 3.0, this.pos.z + oz);
      this.tmpVec2.set(this.pos.x, this.pos.y + 0.85, this.pos.z);
    } else if (this.phase === 'waiting') {
      // Dramatic hero three-quarter angle on the starting grid
      const ox = -sinY * 5.2 + cosY * 3.1;
      const oz = -cosY * 5.2 - sinY * 3.1;
      this.tmpVec.set(this.pos.x + ox, this.pos.y + 2.4, this.pos.z + oz);
      this.tmpVec2.set(this.pos.x + sinY * 1.4, this.pos.y + 0.75, this.pos.z + cosY * 1.4);
    } else {
      // Dynamic arcade chase camera tuned for the spacious 84m×58m GP circuit
      const dist = this.isBoosting ? 7.3 : 6.4;
      const height = this.isBoosting ? 2.75 : 2.95;
      this.tmpVec.set(this.pos.x - sinY * dist, this.pos.y + height, this.pos.z - cosY * dist);
      this.tmpVec2.set(
        this.pos.x + sinY * 4.4,
        this.pos.y + 0.96,
        this.pos.z + cosY * 4.4
      );
    }

    if (!this.camInitialized) {
      this.camPos.copy(this.tmpVec);
      this.camLook.copy(this.tmpVec2);
      this.camInitialized = true;
    } else {
      // Frame-rate-independent exponential damping eliminates high-speed camera rubber-band stutter!
      const posSmooth = 1 - Math.exp(-(this.phase === 'racing' ? 14.0 : 5.5) * dt);
      const lookSmooth = 1 - Math.exp(-(this.phase === 'racing' ? 18.0 : 6.5) * dt);
      this.camPos.lerp(this.tmpVec, posSmooth);
      this.camLook.lerp(this.tmpVec2, lookSmooth);
    }

    const shakeX = this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0;
    const shakeY = this.camShake > 0 ? (Math.random() - 0.5) * this.camShake : 0;
    camera.position.set(this.camPos.x + shakeX, this.camPos.y + shakeY, this.camPos.z);
    camera.lookAt(this.camLook);

    const targetFov = this.isBoosting ? 67 : 56 + clamp(Math.abs(this.speed) / 26, 0, 1) * 5.5;
    if (Math.abs(camera.fov - targetFov) > 0.45) {
      camera.fov = THREE.MathUtils.lerp(camera.fov, targetFov, 1 - Math.exp(-7 * dt));
      camera.updateProjectionMatrix();
    }
  }

  public getHudSnapshot(): GoKartHudSnapshot {
    this.hudPosScratch.copy(this.pos);
    return {
      speedKmh: Math.round(Math.abs(this.speed) * SPEED_DISPLAY_SCALE),
      nitro: Math.round(this.nitro),
      isDrifting: this.isDrifting,
      isBoosting: this.isBoosting,
      wrongWay: this.wrongWay,
      revPct: this.revPct,
      lap: this.lap,
      nextCheckpoint: this.nextCheckpoint,
      progress: this.progress,
      position: this.hudPosScratch,
      rotationY: this.yaw,
      isTouchingCurb: this.isTouchingCurb,
    };
  }

  public dispose(): void {
    this.detachInput();
    disposeKartParts(this.kart);
    this.clearRemoteRacers();
    this.nextGateGeo.dispose();
    this.nextGateMat.dispose();
    this.startLightGroup.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
    this.particleGeo.dispose();
    for (const p of this.particles) p.mat.dispose();
    this.group.parent?.remove(this.group);
  }
}
