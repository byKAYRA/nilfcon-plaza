import * as THREE from 'three';
import type { Vec3 } from '@nilfcon/shared';

export type FireworkPalette = 'gold' | 'crimson' | 'emerald' | 'mixed';

interface Rocket {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  palette: FireworkPalette;
  pattern: 'sphere' | 'willow' | 'ring' | 'palm';
  trailAccum: number;
}

interface Spark {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  size: number;
  gravity: number;
  drag: number;
  flicker: boolean;
}

interface ConfettiPiece {
  active: boolean;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  rot: THREE.Euler;
  rotVel: THREE.Vector3;
  color: THREE.Color;
  age: number;
  maxAge: number;
  phase: number;
}

const SNOW_COUNT = 2200;
const SNOW_BOX_X = 96;
const SNOW_BOX_Z = 96;
const SNOW_BOX_Y = 34;

const MAX_SPARKS = 2400;
const MAX_CONFETTI = 260;

const PALETTE_COLORS: Record<Exclude<FireworkPalette, 'mixed'>, number[]> = {
  gold: [0xffd86b, 0xffb347, 0xfff3c4, 0xe89c31],
  crimson: [0xff4b4b, 0xe62e4d, 0xff8a75, 0xffd166],
  emerald: [0x2ee59d, 0x16a374, 0xa7f3d0, 0xfde68a],
};

const ALL_CONFETTI_COLORS = [0xd4a259, 0xc24136, 0x2d8a68, 0xfef3c7, 0x7fb7be, 0xf472b6, 0x60a5fa];

const SNOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
varying float vAlpha;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(1.0, -mvPosition.z);
  gl_PointSize = clamp(aSize * (290.0 / dist), 1.5, 16.0);
  float fadeDist = 1.0 - smoothstep(26.0, 52.0, dist);
  float fadeGround = smoothstep(0.0, 1.2, position.y);
  vAlpha = (0.45 + 0.35 * sin(aPhase)) * fadeDist * fadeGround;
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SNOW_FRAG = /* glsl */ `
varying float vAlpha;

void main() {
  vec2 cxy = 2.0 * gl_PointCoord - 1.0;
  float r = dot(cxy, cxy);
  if (r > 1.0) discard;
  float soft = pow(1.0 - r, 1.75);
  gl_FragColor = vec4(0.95, 0.97, 1.0, soft * vAlpha);
}
`;

const SPARK_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
varying float vAlpha;
varying vec3 vColor;

void main() {
  vAlpha = aAlpha;
  vColor = aColor;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(2.0, -mvPosition.z);
  gl_PointSize = clamp(aSize * (420.0 / dist), 1.0, 28.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const SPARK_FRAG = /* glsl */ `
varying float vAlpha;
varying vec3 vColor;

void main() {
  vec2 cxy = 2.0 * gl_PointCoord - 1.0;
  float r = dot(cxy, cxy);
  if (r > 1.0) discard;
  float core = exp(-r * 5.2);
  float halo = pow(1.0 - r, 2.0) * 0.72;
  gl_FragColor = vec4(vColor * (1.25 * core + halo), (core + halo) * vAlpha);
}
`;

export class WeatherAndFireworks {
  private readonly scene: THREE.Scene;

  // Snowfall
  private readonly snowPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly snowPositions: Float32Array;
  private readonly snowPhases: Float32Array;
  private readonly snowSpeeds: Float32Array;
  private readonly snowDrifts: Float32Array;

  // Fireworks sparks & rocket trails
  private readonly sparkPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly sparkPosArr: Float32Array;
  private readonly sparkColorArr: Float32Array;
  private readonly sparkSizeArr: Float32Array;
  private readonly sparkAlphaArr: Float32Array;
  private readonly sparks: Spark[] = [];
  private sparkCursor = 0;

  private readonly rockets: Rocket[] = [];
  private readonly flashLight: THREE.PointLight;
  private flashIntensity = 0;

  // Confetti instanced pool
  private readonly confettiMesh: THREE.InstancedMesh<THREE.PlaneGeometry, THREE.MeshStandardMaterial>;
  private readonly confetti: ConfettiPiece[] = [];
  private confettiCursor = 0;
  private readonly dummyObj = new THREE.Object3D();

  // Choreographed midnight show state
  private showRemaining = 0;
  private showTimer = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    // --- 1. Snowfall (2200 GPU points) ---
    this.snowPositions = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    this.snowPhases = new Float32Array(SNOW_COUNT);
    this.snowSpeeds = new Float32Array(SNOW_COUNT);
    this.snowDrifts = new Float32Array(SNOW_COUNT);

    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * SNOW_BOX_X;
      this.snowPositions[i * 3 + 1] = Math.random() * SNOW_BOX_Y;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * SNOW_BOX_Z;
      snowSizes[i] = 0.55 + Math.random() * 1.15;
      this.snowPhases[i] = Math.random() * Math.PI * 2;
      this.snowSpeeds[i] = 1.05 + Math.random() * 1.45;
      this.snowDrifts[i] = 0.4 + Math.random() * 0.9;
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
    snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.snowPhases, 1));

    const snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      transparent: true,
      depthWrite: false,
    });

    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.name = 'nilfcon_snowfall';
    this.snowPoints.frustumCulled = false;
    this.scene.add(this.snowPoints);

    // --- 2. Fireworks Sparks Pool ---
    this.sparkPosArr = new Float32Array(MAX_SPARKS * 3);
    this.sparkColorArr = new Float32Array(MAX_SPARKS * 3);
    this.sparkSizeArr = new Float32Array(MAX_SPARKS);
    this.sparkAlphaArr = new Float32Array(MAX_SPARKS);

    for (let i = 0; i < MAX_SPARKS; i++) {
      this.sparkPosArr[i * 3 + 1] = -999;
      this.sparks.push({
        active: false,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        age: 0,
        maxAge: 1,
        size: 1,
        gravity: 3.5,
        drag: 0.98,
        flicker: false,
      });
    }

    const sparkGeo = new THREE.BufferGeometry();
    sparkGeo.setAttribute('position', new THREE.BufferAttribute(this.sparkPosArr, 3));
    sparkGeo.setAttribute('aColor', new THREE.BufferAttribute(this.sparkColorArr, 3));
    sparkGeo.setAttribute('aSize', new THREE.BufferAttribute(this.sparkSizeArr, 1));
    sparkGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.sparkAlphaArr, 1));

    const sparkMat = new THREE.ShaderMaterial({
      vertexShader: SPARK_VERT,
      fragmentShader: SPARK_FRAG,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    this.sparkPoints = new THREE.Points(sparkGeo, sparkMat);
    this.sparkPoints.name = 'nilfcon_firework_sparks';
    this.sparkPoints.frustumCulled = false;
    this.scene.add(this.sparkPoints);

    // Dynamic brief burst flash light
    this.flashLight = new THREE.PointLight(0xffd28a, 0, 120, 1.4);
    this.flashLight.name = 'nilfcon_firework_flash';
    this.scene.add(this.flashLight);

    // --- 3. Tumbling Confetti InstancedMesh ---
    const confGeo = new THREE.PlaneGeometry(0.18, 0.09);
    const confMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.35,
      metalness: 0.45,
      side: THREE.DoubleSide,
    });
    this.confettiMesh = new THREE.InstancedMesh(confGeo, confMat, MAX_CONFETTI);
    this.confettiMesh.name = 'nilfcon_confetti';
    this.confettiMesh.frustumCulled = false;
    this.confettiMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);

    this.dummyObj.position.set(0, -999, 0);
    this.dummyObj.scale.set(0, 0, 0);
    this.dummyObj.updateMatrix();
    const white = new THREE.Color(0xffffff);
    for (let i = 0; i < MAX_CONFETTI; i++) {
      this.confettiMesh.setMatrixAt(i, this.dummyObj.matrix);
      this.confettiMesh.setColorAt(i, white);
      this.confetti.push({
        active: false,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        rot: new THREE.Euler(),
        rotVel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        age: 0,
        maxAge: 3,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.confettiMesh.instanceMatrix.needsUpdate = true;
    if (this.confettiMesh.instanceColor) this.confettiMesh.instanceColor.needsUpdate = true;
    this.scene.add(this.confettiMesh);
  }

  private allocSpark(
    pos: THREE.Vector3,
    vel: THREE.Vector3,
    hex: number,
    maxAge: number,
    size: number,
    gravity: number,
    drag: number,
    flicker: boolean
  ): void {
    const idx = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    const s = this.sparks[idx];
    s.active = true;
    s.pos.copy(pos);
    s.vel.copy(vel);
    s.color.setHex(hex);
    s.age = 0;
    s.maxAge = maxAge;
    s.size = size;
    s.gravity = gravity;
    s.drag = drag;
    s.flicker = flicker;
  }

  private pickColors(palette: FireworkPalette): number[] {
    if (palette === 'mixed') {
      return [
        ...PALETTE_COLORS.gold,
        ...PALETTE_COLORS.crimson.slice(0, 2),
        ...PALETTE_COLORS.emerald.slice(0, 2),
      ];
    }
    return PALETTE_COLORS[palette];
  }

  public launchFirework(origin?: Vec3, palette: FireworkPalette = 'mixed'): void {
    const startX = origin ? origin.x : (Math.random() - 0.5) * 44;
    const startY = origin ? origin.y : 1.5;
    const startZ = origin ? origin.z : -34 + (Math.random() - 0.5) * 26;

    const patterns: Rocket['pattern'][] = ['sphere', 'willow', 'ring', 'palm'];
    const pattern = patterns[Math.floor(Math.random() * patterns.length)];
    const targetSpeed = 24 + Math.random() * 9;

    this.rockets.push({
      pos: new THREE.Vector3(startX, startY, startZ),
      vel: new THREE.Vector3((Math.random() - 0.5) * 4.2, targetSpeed, (Math.random() - 0.5) * 3.6),
      life: 0,
      maxLife: 1.05 + Math.random() * 0.48,
      palette,
      pattern,
      trailAccum: 0,
    });
  }

  public triggerMidnightShow(durationSec = 25): void {
    this.showRemaining = Math.max(this.showRemaining, durationSec);
    this.showTimer = 0;
    // Opening grand volley
    this.launchFirework({ x: -16, y: 2, z: -38 }, 'gold');
    this.launchFirework({ x: 0, y: 2, z: -42 }, 'crimson');
    this.launchFirework({ x: 16, y: 2, z: -38 }, 'emerald');
    this.spawnConfetti({ x: 0, y: 12, z: 4 });
  }

  public spawnConfetti(origin: Vec3): void {
    const count = 90;
    for (let i = 0; i < count; i++) {
      const idx = this.confettiCursor;
      this.confettiCursor = (this.confettiCursor + 1) % MAX_CONFETTI;
      const p = this.confetti[idx];
      p.active = true;
      p.pos.set(
        origin.x + (Math.random() - 0.5) * 2.2,
        origin.y + Math.random() * 1.1,
        origin.z + (Math.random() - 0.5) * 2.2
      );
      const angle = Math.random() * Math.PI * 2;
      const speed = 1.8 + Math.random() * 5.2;
      p.vel.set(Math.cos(angle) * speed, 3.2 + Math.random() * 5.4, Math.sin(angle) * speed);
      p.rot.set(Math.random() * Math.PI, Math.random() * Math.PI, Math.random() * Math.PI);
      p.rotVel.set(
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9,
        (Math.random() - 0.5) * 9
      );
      const cHex = ALL_CONFETTI_COLORS[Math.floor(Math.random() * ALL_CONFETTI_COLORS.length)];
      p.color.setHex(cHex);
      p.age = 0;
      p.maxAge = 3.2 + Math.random() * 2.2;
      p.phase = Math.random() * Math.PI * 2;
      this.confettiMesh.setColorAt(idx, p.color);
    }
    if (this.confettiMesh.instanceColor) {
      this.confettiMesh.instanceColor.needsUpdate = true;
    }
  }

  public spawnSparkle(origin: Vec3): void {
    const count = 42;
    const goldPalette = PALETTE_COLORS.gold;
    const basePos = new THREE.Vector3(origin.x, origin.y, origin.z);
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2;
      const up = 0.25 + Math.random() * 1.25;
      const spd = 1.4 + Math.random() * 3.8;
      const vel = new THREE.Vector3(Math.cos(theta) * spd * 0.65, up * spd, Math.sin(theta) * spd * 0.65);
      const hex = goldPalette[Math.floor(Math.random() * goldPalette.length)];
      this.allocSpark(basePos, vel, hex, 0.55 + Math.random() * 0.65, 1.55 + Math.random() * 1.2, 5.2, 0.96, true);
    }
  }

  private explodeRocket(r: Rocket): void {
    const colors = this.pickColors(r.palette);
    const primaryHex = colors[0];
    const secondaryHex = colors[Math.floor(Math.random() * colors.length)];

    // Dynamic sky/plaza flash
    this.flashLight.position.copy(r.pos);
    this.flashLight.color.setHex(primaryHex);
    this.flashIntensity = 18;

    const sparkCount = r.pattern === 'willow' ? 120 : r.pattern === 'ring' ? 96 : 135;

    for (let i = 0; i < sparkCount; i++) {
      let dirX = 0;
      let dirY = 0;
      let dirZ = 0;
      let speed = 10 + Math.random() * 6;
      let maxAge = 1.4 + Math.random() * 0.9;
      let gravity = 4.2;
      let drag = 0.968;
      let size = 2.0 + Math.random() * 1.4;
      let flicker = Math.random() > 0.35;

      if (r.pattern === 'sphere') {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        dirX = Math.sin(phi) * Math.cos(theta);
        dirY = Math.cos(phi);
        dirZ = Math.sin(phi) * Math.sin(theta);
        speed = 9 + Math.random() * 5.2;
      } else if (r.pattern === 'willow') {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(1.6 * v - 0.6); // Biased gently upward before weeping down
        dirX = Math.sin(phi) * Math.cos(theta);
        dirY = Math.cos(phi);
        dirZ = Math.sin(phi) * Math.sin(theta);
        speed = 6.5 + Math.random() * 4.5;
        maxAge = 2.2 + Math.random() * 1.0;
        gravity = 5.8;
        drag = 0.955;
        size = 1.9 + Math.random() * 1.1;
        flicker = true;
      } else if (r.pattern === 'ring') {
        const angle = (i / sparkCount) * Math.PI * 2;
        const tilt = 0.45;
        const rx = Math.cos(angle);
        const rz = Math.sin(angle);
        dirX = rx;
        dirY = rz * Math.sin(tilt);
        dirZ = rz * Math.cos(tilt);
        speed = 11.5 + Math.random() * 1.8;
        maxAge = 1.55 + Math.random() * 0.45;
        gravity = 3.2;
      } else {
        // palm
        const arm = i % 8;
        const armAngle = (arm / 8) * Math.PI * 2;
        const spread = (Math.random() - 0.5) * 0.32;
        const elev = 0.35 + Math.random() * 0.65;
        dirX = Math.cos(armAngle + spread) * Math.cos(elev);
        dirY = Math.sin(elev);
        dirZ = Math.sin(armAngle + spread) * Math.cos(elev);
        speed = 8 + Math.random() * 8.5;
        maxAge = 1.8 + Math.random() * 0.7;
        gravity = 5.0;
        size = 2.3 + Math.random() * 1.3;
      }

      const hex =
        r.palette === 'mixed'
          ? colors[Math.floor(Math.random() * colors.length)]
          : i % 3 === 0
            ? secondaryHex
            : colors[Math.floor(Math.random() * colors.length)];

      const vel = new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed);
      this.allocSpark(r.pos, vel, hex, maxAge, size, gravity, drag, flicker);
    }

    // Occasional confetti celebration pop on low-mid bursts
    if (Math.random() < 0.28) {
      this.spawnConfetti({ x: r.pos.x, y: Math.min(r.pos.y, 18), z: r.pos.z });
    }
  }

  public update(dt: number, time: number, cameraPos: Vec3): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));

    // --- 1. Update Snowfall wrapped seamlessly around camera ---
    const halfX = SNOW_BOX_X * 0.5;
    const halfZ = SNOW_BOX_Z * 0.5;
    const windX = Math.sin(time * 0.28) * 1.45 + 0.65;
    const windZ = Math.cos(time * 0.22) * 0.85 + 0.35;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const i3 = i * 3;
      const phase = this.snowPhases[i] + safeDt * 1.9;
      this.snowPhases[i] = phase;

      let x = this.snowPositions[i3] + (windX + Math.sin(phase) * this.snowDrifts[i]) * safeDt;
      let y = this.snowPositions[i3 + 1] - this.snowSpeeds[i] * safeDt;
      let z = this.snowPositions[i3 + 2] + (windZ + Math.cos(phase * 0.8) * this.snowDrifts[i]) * safeDt;

      if (y < 0) y += SNOW_BOX_Y;
      if (y > SNOW_BOX_Y) y -= SNOW_BOX_Y;

      while (x - cameraPos.x > halfX) x -= SNOW_BOX_X;
      while (x - cameraPos.x < -halfX) x += SNOW_BOX_X;
      while (z - cameraPos.z > halfZ) z -= SNOW_BOX_Z;
      while (z - cameraPos.z < -halfZ) z += SNOW_BOX_Z;

      this.snowPositions[i3] = x;
      this.snowPositions[i3 + 1] = y;
      this.snowPositions[i3 + 2] = z;
    }
    this.snowPoints.geometry.attributes.position.needsUpdate = true;
    this.snowPoints.geometry.attributes.aPhase.needsUpdate = true;

    // --- 2. Choreographed Midnight Show ---
    if (this.showRemaining > 0) {
      this.showRemaining = Math.max(0, this.showRemaining - safeDt);
      this.showTimer -= safeDt;
      if (this.showTimer <= 0) {
        const finale = this.showRemaining < 4.5;
        this.showTimer = finale ? 0.28 + Math.random() * 0.16 : 0.45 + Math.random() * 0.42;
        const palettes: FireworkPalette[] = ['gold', 'crimson', 'emerald', 'mixed'];
        const p = palettes[Math.floor(Math.random() * palettes.length)];
        this.launchFirework(
          {
            x: (Math.random() - 0.5) * 48,
            y: 1.5,
            z: -32 + (Math.random() - 0.5) * 28,
          },
          p
        );
        if (finale && Math.random() < 0.65) {
          this.launchFirework(
            {
              x: (Math.random() - 0.5) * 42,
              y: 1.5,
              z: -36 + (Math.random() - 0.5) * 20,
            },
            'gold'
          );
        }
      }
    }

    // --- 3. Update Rising Rockets ---
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.life += safeDt;
      r.vel.y -= 8.4 * safeDt;
      r.pos.addScaledVector(r.vel, safeDt);

      r.trailAccum += safeDt;
      if (r.trailAccum >= 0.018) {
        r.trailAccum = 0;
        const trailVel = new THREE.Vector3(
          (Math.random() - 0.5) * 1.1,
          -1.5 - Math.random() * 1.4,
          (Math.random() - 0.5) * 1.1
        );
        this.allocSpark(r.pos, trailVel, 0xffe4a8, 0.35 + Math.random() * 0.25, 1.35, 2.2, 0.96, true);
      }

      if (r.life >= r.maxLife || r.vel.y <= 0.5) {
        this.explodeRocket(r);
        this.rockets.splice(i, 1);
      }
    }

    // Decay burst flash light
    if (this.flashIntensity > 0.01) {
      this.flashIntensity *= Math.exp(-safeDt * 6.5);
      this.flashLight.intensity = this.flashIntensity;
    } else {
      this.flashLight.intensity = 0;
    }

    // --- 4. Update Firework Sparks ---
    let sparkDirty = false;
    for (let i = 0; i < MAX_SPARKS; i++) {
      const s = this.sparks[i];
      const i3 = i * 3;
      if (!s.active) {
        if (this.sparkAlphaArr[i] !== 0) {
          this.sparkAlphaArr[i] = 0;
          sparkDirty = true;
        }
        continue;
      }

      sparkDirty = true;
      s.age += safeDt;
      if (s.age >= s.maxAge) {
        s.active = false;
        this.sparkAlphaArr[i] = 0;
        this.sparkPosArr[i3 + 1] = -999;
        continue;
      }

      const dragPow = Math.pow(s.drag, safeDt * 60);
      s.vel.multiplyScalar(dragPow);
      s.vel.y -= s.gravity * safeDt;
      s.pos.addScaledVector(s.vel, safeDt);

      const t = s.age / s.maxAge;
      const flickerMod = s.flicker ? 0.72 + 0.28 * Math.sin(time * 32 + i * 7.3) : 1.0;
      const alpha = (1 - t * t) * flickerMod;

      this.sparkPosArr[i3] = s.pos.x;
      this.sparkPosArr[i3 + 1] = s.pos.y;
      this.sparkPosArr[i3 + 2] = s.pos.z;
      this.sparkColorArr[i3] = s.color.r;
      this.sparkColorArr[i3 + 1] = s.color.g;
      this.sparkColorArr[i3 + 2] = s.color.b;
      this.sparkSizeArr[i] = s.size * (1 - t * 0.45);
      this.sparkAlphaArr[i] = alpha;
    }

    if (sparkDirty) {
      this.sparkPoints.geometry.attributes.position.needsUpdate = true;
      this.sparkPoints.geometry.attributes.aColor.needsUpdate = true;
      this.sparkPoints.geometry.attributes.aSize.needsUpdate = true;
      this.sparkPoints.geometry.attributes.aAlpha.needsUpdate = true;
    }

    // --- 5. Update Confetti ---
    let confDirty = false;
    for (let i = 0; i < MAX_CONFETTI; i++) {
      const p = this.confetti[i];
      if (!p.active) continue;
      confDirty = true;
      p.age += safeDt;
      if (p.age >= p.maxAge || p.pos.y < 0.05) {
        p.active = false;
        this.dummyObj.position.set(0, -999, 0);
        this.dummyObj.scale.set(0, 0, 0);
        this.dummyObj.updateMatrix();
        this.confettiMesh.setMatrixAt(i, this.dummyObj.matrix);
        continue;
      }

      p.vel.x += Math.sin(time * 3.5 + p.phase) * 2.4 * safeDt;
      p.vel.z += Math.cos(time * 2.9 + p.phase) * 2.4 * safeDt;
      p.vel.multiplyScalar(Math.pow(0.955, safeDt * 60));
      p.vel.y = Math.max(-2.6, p.vel.y - 4.8 * safeDt);
      p.pos.addScaledVector(p.vel, safeDt);

      p.rot.x += p.rotVel.x * safeDt;
      p.rot.y += p.rotVel.y * safeDt;
      p.rot.z += p.rotVel.z * safeDt;

      const fade = 1 - Math.max(0, (p.age / p.maxAge - 0.78) / 0.22);
      this.dummyObj.position.copy(p.pos);
      this.dummyObj.rotation.copy(p.rot);
      this.dummyObj.scale.set(fade, fade, fade);
      this.dummyObj.updateMatrix();
      this.confettiMesh.setMatrixAt(i, this.dummyObj.matrix);
    }
    if (confDirty) {
      this.confettiMesh.instanceMatrix.needsUpdate = true;
    }
  }

  public dispose(): void {
    this.scene.remove(this.snowPoints);
    this.snowPoints.geometry.dispose();
    this.snowPoints.material.dispose();

    this.scene.remove(this.sparkPoints);
    this.sparkPoints.geometry.dispose();
    this.sparkPoints.material.dispose();

    this.scene.remove(this.flashLight);

    this.scene.remove(this.confettiMesh);
    this.confettiMesh.geometry.dispose();
    this.confettiMesh.material.dispose();
  }
}
