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
  startColor: THREE.Color;
  endColor: THREE.Color;
  age: number;
  maxAge: number;
  size: number;
  gravity: number;
  drag: number;
  flicker: boolean;
  shedTrail: boolean;
  trailAccum: number;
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

const SNOW_COUNT = 1200;
const SNOW_BOX_X = 96;
const SNOW_BOX_Z = 96;
const SNOW_BOX_Y = 34;

const MAX_SPARKS = 1800;
const MAX_CONFETTI = 180;

// Plaza street lamp lantern positions (matching PlazaTerrain street lamp lanterns at y = 4.86)
const STREET_LAMP_POSITIONS: THREE.Vector3[] = [
  new THREE.Vector3(-16.5, 4.86, 22.0),
  new THREE.Vector3(16.5, 4.86, 22.0),
  new THREE.Vector3(-20.5, 4.86, 5.5),
  new THREE.Vector3(20.5, 4.86, 5.5),
  new THREE.Vector3(-4.8, 4.86, -4.0),
  new THREE.Vector3(4.8, 4.86, -4.0),
  new THREE.Vector3(-4.8, 4.86, -13.5),
  new THREE.Vector3(4.8, 4.86, -13.5),
];

const PALETTE_COLORS: Record<Exclude<FireworkPalette, 'mixed'>, number[]> = {
  gold: [0xffdf80, 0xd4a259, 0xfff4d2, 0xe8a038],
  crimson: [0xff5c54, 0xc24136, 0xff937e, 0xffd37a],
  emerald: [0x3be8a4, 0x2d5447, 0x9ef0cb, 0xfde68a],
};

const PALETTE_COOL_END: Record<Exclude<FireworkPalette, 'mixed'>, number> = {
  gold: 0x8f4e18,
  crimson: 0x6e1b1e,
  emerald: 0x164236,
};

const ALL_CONFETTI_COLORS = [0xd4a259, 0xc24136, 0x2d5447, 0xf4efe6, 0x7fb7be, 0xe8a468, 0x86c5a8];

const SNOW_VERT = /* glsl */ `
attribute float aSize;
attribute float aPhase;
attribute float aLayer;
uniform float uTime;
uniform vec3 uLampPositions[8];

varying float vAlpha;
varying float vLampGlow;
varying float vGlint;
varying float vLayer;

void main() {
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  float dist = max(1.0, -mvPosition.z);

  // Depth-layered sizing: far fine powder, mid flakes, near soft bokeh discs
  float layerScale = aLayer > 1.5 ? 1.55 : (aLayer > 0.5 ? 1.0 : 0.68);
  gl_PointSize = clamp(aSize * layerScale * (310.0 / dist), 2.0, 26.0);

  // Smooth distance & ground fades
  float nearFade = smoothstep(0.9, 2.8, dist);
  float farFade = 1.0 - smoothstep(24.0, 54.0, dist);
  float groundFade = smoothstep(0.0, 1.25, position.y);

  // Subtle warm glow & crystal glint when passing near plaza street lamps
  float lampProx = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 d = position - uLampPositions[i];
    float d2 = dot(d, d);
    // Warm halo within ~7.8m of each lantern
    lampProx = max(lampProx, exp(-d2 * 0.042));
  }

  // Transient crystalline sparkle glint triggered near lamps
  float glintWave = sin(uTime * 6.5 + aPhase * 5.7) * sin(uTime * 4.1 - aPhase * 3.1);
  vGlint = lampProx * smoothstep(0.55, 0.98, glintWave);
  vLampGlow = lampProx;
  vLayer = aLayer;

  float baseAlpha = aLayer > 1.5 ? 0.52 : (aLayer > 0.5 ? 0.68 : 0.48);
  float shimmer = 0.78 + 0.22 * sin(aPhase + uTime * 1.4);
  vAlpha = (baseAlpha * shimmer + vGlint * 0.35) * nearFade * farFade * groundFade;

  gl_Position = projectionMatrix * mvPosition;
}
`;

const SNOW_FRAG = /* glsl */ `
uniform sampler2D uBokehTex;
varying float vAlpha;
varying float vLampGlow;
varying float vGlint;
varying float vLayer;

void main() {
  vec4 tex = texture2D(uBokehTex, gl_PointCoord);
  if (tex.a < 0.01) discard;

  // Editorial winter ivory (#F4EFE6) warming to antique lantern gold (#D4A259 / #FFE2A0) near street lamps
  vec3 coolSnow = mix(vec3(0.88, 0.92, 0.98), vec3(0.96, 0.94, 0.90), step(0.5, vLayer));
  vec3 warmLamp = vec3(1.0, 0.86, 0.58);
  vec3 col = mix(coolSnow, warmLamp, clamp(vLampGlow * 0.78, 0.0, 1.0));

  // Crisp diamond-like center sparkle when glinting near a lamp
  vec2 centered = gl_PointCoord - 0.5;
  float starCross = exp(-abs(centered.x) * 24.0) * exp(-abs(centered.y) * 6.0)
                  + exp(-abs(centered.y) * 24.0) * exp(-abs(centered.x) * 6.0);
  col += vec3(1.0, 0.93, 0.76) * (vGlint * (0.65 + starCross * 0.85));

  float alpha = tex.a * vAlpha;
  gl_FragColor = vec4(col, alpha);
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
  gl_PointSize = clamp(aSize * (430.0 / dist), 1.0, 30.0);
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
  float core = exp(-r * 6.0);
  float halo = pow(1.0 - r, 2.3) * 0.76;
  vec3 hotCore = mix(vColor, vec3(1.0, 0.98, 0.92), core * 0.45);
  gl_FragColor = vec4(hotCore * (1.3 * core + halo), (core + halo) * vAlpha);
}
`;

function createSnowBokehTexture(): THREE.CanvasTexture {
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const half = size * 0.5;

  // Soft glowing radial bokeh disc with subtle frosted outer ring
  const grad = ctx.createRadialGradient(half, half, 0, half, half, half);
  grad.addColorStop(0.0, 'rgba(255, 255, 255, 1.0)');
  grad.addColorStop(0.28, 'rgba(252, 250, 246, 0.90)');
  grad.addColorStop(0.56, 'rgba(244, 239, 230, 0.46)');
  grad.addColorStop(0.76, 'rgba(244, 239, 230, 0.22)');
  grad.addColorStop(0.88, 'rgba(255, 250, 240, 0.14)');
  grad.addColorStop(1.0, 'rgba(255, 255, 255, 0.0)');

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class WeatherAndFireworks {
  private readonly scene: THREE.Scene;

  // Snowfall
  private readonly snowPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly snowBokehTex: THREE.CanvasTexture;
  private readonly snowPositions: Float32Array;
  private readonly snowPhases: Float32Array;
  private readonly snowLayers: Float32Array;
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
  private readonly tmpColor = new THREE.Color();
  private readonly tmpTrailVel = new THREE.Vector3();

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

    // --- 1. Layered Bokeh Snowfall (2600 GPU points across 3 depth layers) ---
    this.snowPositions = new Float32Array(SNOW_COUNT * 3);
    const snowSizes = new Float32Array(SNOW_COUNT);
    this.snowPhases = new Float32Array(SNOW_COUNT);
    this.snowLayers = new Float32Array(SNOW_COUNT);
    this.snowSpeeds = new Float32Array(SNOW_COUNT);
    this.snowDrifts = new Float32Array(SNOW_COUNT);

    for (let i = 0; i < SNOW_COUNT; i++) {
      this.snowPositions[i * 3] = (Math.random() - 0.5) * SNOW_BOX_X;
      this.snowPositions[i * 3 + 1] = Math.random() * SNOW_BOX_Y;
      this.snowPositions[i * 3 + 2] = (Math.random() - 0.5) * SNOW_BOX_Z;

      // 38% fine distant powder (0), 44% mid-ground flakes (1), 18% soft foreground bokeh (2)
      const r = Math.random();
      const layer = r < 0.38 ? 0 : r < 0.82 ? 1 : 2;
      this.snowLayers[i] = layer;

      if (layer === 0) {
        snowSizes[i] = 0.55 + Math.random() * 0.45;
        this.snowSpeeds[i] = 0.72 + Math.random() * 0.58;
        this.snowDrifts[i] = 0.45 + Math.random() * 0.55;
      } else if (layer === 1) {
        snowSizes[i] = 0.9 + Math.random() * 0.7;
        this.snowSpeeds[i] = 1.1 + Math.random() * 0.95;
        this.snowDrifts[i] = 0.7 + Math.random() * 0.85;
      } else {
        snowSizes[i] = 1.45 + Math.random() * 0.85;
        this.snowSpeeds[i] = 1.45 + Math.random() * 1.05;
        this.snowDrifts[i] = 0.95 + Math.random() * 1.05;
      }

      this.snowPhases[i] = Math.random() * Math.PI * 2;
    }

    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(this.snowPositions, 3));
    snowGeo.setAttribute('aSize', new THREE.BufferAttribute(snowSizes, 1));
    snowGeo.setAttribute('aPhase', new THREE.BufferAttribute(this.snowPhases, 1));
    snowGeo.setAttribute('aLayer', new THREE.BufferAttribute(this.snowLayers, 1));

    this.snowBokehTex = createSnowBokehTexture();

    const snowMat = new THREE.ShaderMaterial({
      vertexShader: SNOW_VERT,
      fragmentShader: SNOW_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uBokehTex: { value: this.snowBokehTex },
        uLampPositions: { value: STREET_LAMP_POSITIONS },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.NormalBlending,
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
        startColor: new THREE.Color(0xffffff),
        endColor: new THREE.Color(0xd4a259),
        age: 0,
        maxAge: 1,
        size: 1,
        gravity: 3.5,
        drag: 0.98,
        flicker: false,
        shedTrail: false,
        trailAccum: 0,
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
    flicker: boolean,
    endHex?: number,
    shedTrail = false
  ): void {
    const idx = this.sparkCursor;
    this.sparkCursor = (this.sparkCursor + 1) % MAX_SPARKS;
    const s = this.sparks[idx];
    s.active = true;
    s.pos.copy(pos);
    s.vel.copy(vel);
    s.startColor.setHex(hex);
    if (endHex !== undefined) {
      s.endColor.setHex(endHex);
    } else {
      // Smoothly cool toward warm ember tint as spark ages
      s.endColor.setHex(hex).lerp(new THREE.Color(0x9a5320), 0.55);
    }
    s.age = 0;
    s.maxAge = maxAge;
    s.size = size;
    s.gravity = gravity;
    s.drag = drag;
    s.flicker = flicker;
    s.shedTrail = shedTrail;
    s.trailAccum = Math.random() * 0.04;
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

  private pickCoolEndColor(palette: FireworkPalette): number {
    if (palette === 'mixed') return PALETTE_COOL_END.gold;
    return PALETTE_COOL_END[palette];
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
      this.allocSpark(
        basePos,
        vel,
        hex,
        0.55 + Math.random() * 0.65,
        1.55 + Math.random() * 1.2,
        5.2,
        0.96,
        true,
        0x8f4e18,
        false
      );
    }
  }

  private explodeRocket(r: Rocket): void {
    const colors = this.pickColors(r.palette);
    const primaryHex = colors[0];
    const secondaryHex = colors[Math.floor(Math.random() * colors.length)];
    const coolEndHex = this.pickCoolEndColor(r.palette);

    // Dynamic sky/plaza flash
    this.flashLight.position.copy(r.pos);
    this.flashLight.color.setHex(primaryHex);
    this.flashIntensity = 18;

    if (r.pattern === 'ring') {
      // Multi-ring celebration burst: tilted outer ring + counter-tilted inner ring + warm gold heart
      const outerCount = 68;
      const innerCount = 44;
      const coreCount = 24;
      const outerTiltX = 0.42 + (Math.random() - 0.5) * 0.25;
      const outerTiltZ = (Math.random() - 0.5) * 0.35;
      const innerTiltX = -0.38 + (Math.random() - 0.5) * 0.2;

      for (let i = 0; i < outerCount; i++) {
        const angle = (i / outerCount) * Math.PI * 2;
        const rx = Math.cos(angle);
        const rz = Math.sin(angle);
        const dirX = rx * Math.cos(outerTiltZ) - rz * Math.sin(outerTiltX) * Math.sin(outerTiltZ);
        const dirY = rz * Math.sin(outerTiltX) + rx * Math.sin(outerTiltZ);
        const dirZ = rz * Math.cos(outerTiltX);
        const speed = 12.2 + Math.random() * 1.4;
        const hex = i % 2 === 0 ? primaryHex : secondaryHex;
        const vel = new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed);
        this.allocSpark(
          r.pos,
          vel,
          hex,
          1.75 + Math.random() * 0.45,
          2.15 + Math.random() * 0.9,
          3.1,
          0.968,
          true,
          coolEndHex,
          i % 4 === 0
        );
      }

      const innerPalette = r.palette === 'gold' ? PALETTE_COLORS.crimson : PALETTE_COLORS.gold;
      for (let i = 0; i < innerCount; i++) {
        const angle = (i / innerCount) * Math.PI * 2 + 0.14;
        const rx = Math.cos(angle);
        const rz = Math.sin(angle);
        const dirX = rx;
        const dirY = rz * Math.sin(innerTiltX);
        const dirZ = rz * Math.cos(innerTiltX);
        const speed = 7.4 + Math.random() * 1.1;
        const hex = innerPalette[i % innerPalette.length];
        const vel = new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed);
        this.allocSpark(
          r.pos,
          vel,
          hex,
          1.45 + Math.random() * 0.4,
          1.85 + Math.random() * 0.7,
          3.4,
          0.965,
          true,
          PALETTE_COOL_END.gold,
          false
        );
      }

      for (let i = 0; i < coreCount; i++) {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(2 * v - 1);
        const spd = 2.6 + Math.random() * 2.4;
        const vel = new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * spd,
          Math.cos(phi) * spd,
          Math.sin(phi) * Math.sin(theta) * spd
        );
        this.allocSpark(r.pos, vel, 0xfff4d2, 0.85 + Math.random() * 0.35, 1.8, 3.0, 0.95, true, 0xd4a259, false);
      }
    } else if (r.pattern === 'willow') {
      // Lush golden-tipped weeping willow with drooping ember trails
      const sparkCount = 92;
      for (let i = 0; i < sparkCount; i++) {
        const u = Math.random();
        const v = Math.random();
        const theta = 2 * Math.PI * u;
        const phi = Math.acos(1.55 * v - 0.55); // Gently biased upward before arching & weeping down
        const dirX = Math.sin(phi) * Math.cos(theta);
        const dirY = Math.cos(phi);
        const dirZ = Math.sin(phi) * Math.sin(theta);
        const speed = 7.2 + Math.random() * 4.4;
        const hex = i % 3 === 0 ? 0xfff4d2 : i % 2 === 0 ? 0xffdf80 : primaryHex;
        const vel = new THREE.Vector3(dirX * speed, dirY * speed + 1.4, dirZ * speed);
        this.allocSpark(
          r.pos,
          vel,
          hex,
          2.45 + Math.random() * 0.95,
          2.1 + Math.random() * 1.0,
          6.2,
          0.952,
          true,
          0x8f4e18,
          true // Sheds soft drooping golden ember trails
        );
      }
    } else {
      const sparkCount = r.pattern === 'palm' ? 108 : 135;

      for (let i = 0; i < sparkCount; i++) {
        let dirX = 0;
        let dirY = 0;
        let dirZ = 0;
        let speed = 10 + Math.random() * 6;
        let maxAge = 1.45 + Math.random() * 0.85;
        let gravity = 4.2;
        let drag = 0.968;
        let size = 2.0 + Math.random() * 1.3;
        let flicker = Math.random() > 0.35;
        let shedTrail = false;

        if (r.pattern === 'sphere') {
          const u = Math.random();
          const v = Math.random();
          const theta = 2 * Math.PI * u;
          const phi = Math.acos(2 * v - 1);
          dirX = Math.sin(phi) * Math.cos(theta);
          dirY = Math.cos(phi);
          dirZ = Math.sin(phi) * Math.sin(theta);
          speed = 9 + Math.random() * 5.2;
          shedTrail = i % 6 === 0;
        } else {
          // palm: bold trailing fronds arcing out from center
          const arm = i % 8;
          const armAngle = (arm / 8) * Math.PI * 2;
          const spread = (Math.random() - 0.5) * 0.28;
          const elev = 0.38 + Math.random() * 0.62;
          dirX = Math.cos(armAngle + spread) * Math.cos(elev);
          dirY = Math.sin(elev);
          dirZ = Math.sin(armAngle + spread) * Math.cos(elev);
          speed = 8.4 + Math.random() * 7.8;
          maxAge = 1.9 + Math.random() * 0.75;
          gravity = 5.3;
          drag = 0.962;
          size = 2.35 + Math.random() * 1.2;
          flicker = true;
          shedTrail = i % 2 === 0;
        }

        const hex =
          r.palette === 'mixed'
            ? colors[Math.floor(Math.random() * colors.length)]
            : i % 3 === 0
              ? secondaryHex
              : colors[Math.floor(Math.random() * colors.length)];

        const vel = new THREE.Vector3(dirX * speed, dirY * speed, dirZ * speed);
        this.allocSpark(r.pos, vel, hex, maxAge, size, gravity, drag, flicker, coolEndHex, shedTrail);
      }
    }

    // Occasional confetti celebration pop on low-mid bursts
    if (Math.random() < 0.28) {
      this.spawnConfetti({ x: r.pos.x, y: Math.min(r.pos.y, 18), z: r.pos.z });
    }
  }

  public update(dt: number, time: number, cameraPos: Vec3): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));

    // --- 1. Update Layered Snowfall with Organic Swirling Wind Gusts ---
    const halfX = SNOW_BOX_X * 0.5;
    const halfZ = SNOW_BOX_Z * 0.5;

    // Multi-octave rolling winter gust envelope
    const gustEnvelope = 0.65 + 0.55 * Math.sin(time * 0.19) * Math.cos(time * 0.11 + 0.8);
    const gustBurst = Math.pow(Math.max(0, Math.sin(time * 0.34 + 1.2)), 3) * 1.85;
    const baseWindX = (Math.sin(time * 0.24) * 1.2 + 0.65) * gustEnvelope + gustBurst;
    const baseWindZ = (Math.cos(time * 0.18) * 0.8 + 0.3) * gustEnvelope + gustBurst * 0.45;

    this.snowPoints.material.uniforms.uTime.value = time;

    for (let i = 0; i < SNOW_COUNT; i++) {
      const i3 = i * 3;
      const layer = this.snowLayers[i];
      const phaseRate = layer > 1.5 ? 1.55 : layer > 0.5 ? 1.95 : 2.35;
      const phase = this.snowPhases[i] + safeDt * phaseRate;
      this.snowPhases[i] = phase;

      let x = this.snowPositions[i3];
      let y = this.snowPositions[i3 + 1];
      let z = this.snowPositions[i3 + 2];

      // Spatially varying eddy swirl so snowflakes curl gracefully in pockets
      const swirlX = Math.sin(y * 0.18 + z * 0.07 + time * 0.62) * 0.85;
      const swirlZ = Math.cos(y * 0.16 - x * 0.07 + time * 0.54) * 0.85;
      const windLayerMul = layer > 1.5 ? 1.22 : layer > 0.5 ? 1.0 : 0.72;
      const drift = this.snowDrifts[i];

      x += (baseWindX * windLayerMul + swirlX + Math.sin(phase) * drift) * safeDt;
      // Gentle updraft flutter during strong gusts
      const flutterY = Math.sin(phase * 0.7 + x * 0.05) * 0.18 * (0.5 + gustBurst * 0.4);
      y -= (this.snowSpeeds[i] - flutterY) * safeDt;
      z += (baseWindZ * windLayerMul + swirlZ + Math.cos(phase * 0.85) * drift) * safeDt;

      if (y < 0) y += SNOW_BOX_Y;
      if (y > SNOW_BOX_Y) y -= SNOW_BOX_Y;

      while (x - cameraPos.x > halfX) x -= SNOW_BOX_X;
      while (x - cameraPos.x < -halfX) x += SNOW_BOX_X;
      while (z - cameraPos.z > halfZ) z -= SNOW_BOX_Z;
      while (z - cameraPos.z < -halfZ) z += SNOW_BOX_Z;

      // Keep enclosed Kahvehane (-64, 0) and Arcade (0, 68) chalet interiors 100% snow-free!
      if (y < 6.4) {
        const inKahvehane = x > -71.6 && x < -56.4 && z > -9.6 && z < 9.6;
        const inArcade = x > -9.6 && x < 9.6 && z > 60.4 && z < 75.6;
        if (inKahvehane || inArcade) {
          y += 7.2;
        }
      }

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
        this.tmpTrailVel.set(
          (Math.random() - 0.5) * 1.1,
          -1.5 - Math.random() * 1.4,
          (Math.random() - 0.5) * 1.1
        );
        this.allocSpark(
          r.pos,
          this.tmpTrailVel,
          0xffe6b3,
          0.38 + Math.random() * 0.24,
          1.4,
          2.2,
          0.96,
          true,
          0xb86824,
          false
        );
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

    // --- 4. Update Firework Sparks & Drooping Willow Trails ---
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

      // Shed soft glowing drooping embers behind willow / palm / ring leader stars
      if (s.shedTrail && t < 0.78) {
        s.trailAccum += safeDt;
        if (s.trailAccum >= 0.055) {
          s.trailAccum = 0;
          this.tmpTrailVel.set(
            s.vel.x * 0.14 + (Math.random() - 0.5) * 0.45,
            s.vel.y * 0.12 - 0.65,
            s.vel.z * 0.14 + (Math.random() - 0.5) * 0.45
          );
          this.allocSpark(
            s.pos,
            this.tmpTrailVel,
            s.startColor.getHex(),
            0.42 + Math.random() * 0.34,
            s.size * 0.52,
            2.6,
            0.94,
            true,
            s.endColor.getHex(),
            false
          );
        }
      }

      // Smooth cubic color cooling & silky fade-out
      const colorT = Math.min(1, t * t * 1.15);
      this.tmpColor.copy(s.startColor).lerp(s.endColor, colorT);
      const fadeIn = Math.min(1, t * 14);
      const smoothFadeOut = Math.pow(1 - t, 1.85);
      const flickerMod = s.flicker ? 0.76 + 0.24 * Math.sin(time * 28 + i * 7.3) : 1.0;
      const alpha = fadeIn * smoothFadeOut * flickerMod;

      this.sparkPosArr[i3] = s.pos.x;
      this.sparkPosArr[i3 + 1] = s.pos.y;
      this.sparkPosArr[i3 + 2] = s.pos.z;
      this.sparkColorArr[i3] = this.tmpColor.r;
      this.sparkColorArr[i3 + 1] = this.tmpColor.g;
      this.sparkColorArr[i3 + 2] = this.tmpColor.b;
      this.sparkSizeArr[i] = s.size * (1 - t * 0.52);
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
    this.snowBokehTex.dispose();

    this.scene.remove(this.sparkPoints);
    this.sparkPoints.geometry.dispose();
    this.sparkPoints.material.dispose();

    this.scene.remove(this.flashLight);

    this.scene.remove(this.confettiMesh);
    this.confettiMesh.geometry.dispose();
    this.confettiMesh.material.dispose();
  }
}
