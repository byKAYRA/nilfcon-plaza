import * as THREE from 'three';
import { POND_POSITION, POND_RADIUS } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SolarState } from '@/atmosphere/SolarEphemeris';

interface KoiAgent {
  root: THREE.Group;
  midSeg: THREE.Group;
  tailSeg: THREE.Group;
  pectoralL: THREE.Mesh;
  pectoralR: THREE.Mesh;
  finMat: THREE.MeshPhysicalMaterial;
  orbitRadius: number;
  angle: number;
  angularSpeed: number;
  wobblePhase: number;
  wobbleAmp: number;
  depthY: number;
  tailPhase: number;
  speedMul: number;
}

interface WaterDrop {
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  originTier: 0 | 1; // 0 = upper brass finial, 1 = middle tier spill
}

const WATER_VERT = /* glsl */ `
uniform float uTime;
varying vec3 vWorldPos;
varying vec2 vUvCentered;
varying float vWaveHeight;

void main() {
  vec2 c = uv * 2.0 - 1.0;
  vUvCentered = c;
  float dist = length(c);

  float ripple = sin(dist * 26.0 - uTime * 3.8) * 0.018 * exp(-dist * 1.9);
  float swell1 = sin(position.x * 1.4 + uTime * 1.15) * 0.012;
  float swell2 = cos(position.y * 1.9 - uTime * 0.92) * 0.010;
  float h = ripple + swell1 + swell2;
  vWaveHeight = h;

  vec3 displaced = position + vec3(0.0, 0.0, h);
  vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
  vWorldPos = worldPos.xyz;
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const WATER_FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSkyTop;
uniform vec3 uSkyHorizon;
uniform vec3 uSunColor;
uniform vec3 uSunDir;
uniform float uNightFactor;
uniform float uSunsetFactor;

varying vec3 vWorldPos;
varying vec2 vUvCentered;
varying float vWaveHeight;

float hash21(vec2 p) {
  p = fract(p * vec2(234.34, 435.345));
  p += dot(p, p + 34.23);
  return fract(p.x * p.y);
}

vec2 hash22(vec2 p) {
  vec3 a = fract(p.xyx * vec3(123.34, 234.34, 345.65));
  a += dot(a, a + 34.45);
  return fract(vec2(a.x * a.y, a.y * a.z));
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

// Voronoi-ridge caustic cell web for crisp underwater light filaments
float causticWebLayer(vec2 p, float t) {
  vec2 ip = floor(p);
  vec2 fp = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 g = vec2(float(x), float(y));
      vec2 rnd = hash22(ip + g);
      vec2 o = 0.5 + 0.42 * sin(t * 0.85 + 6.2831 * rnd);
      vec2 diff = g + o - fp;
      float d = dot(diff, diff);
      if (d < d1) {
        d2 = d1;
        d1 = d;
      } else if (d < d2) {
        d2 = d;
      }
    }
  }
  float edge = sqrt(d2) - sqrt(d1);
  return pow(clamp(1.0 - edge * 2.35, 0.0, 1.0), 3.2);
}

float dualCausticWeb(vec2 p, float t) {
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  float layerA = causticWebLayer(p * 1.15 + vec2(t * 0.14, -t * 0.10), t);
  float layerB = causticWebLayer(rot * (p * 1.68) + vec2(-t * 0.12, t * 0.16), t * 1.18 + 2.4);
  return clamp(layerA * 0.68 + layerB * 0.62 + layerA * layerB * 0.55, 0.0, 1.35);
}

void main() {
  float r = length(vUvCentered);

  // Analytical multi-wave normal perturbation
  float ringDeriv = cos(r * 26.0 - uTime * 3.8) * exp(-r * 1.9);
  vec2 radialDir = r > 0.001 ? vUvCentered / r : vec2(0.0, 1.0);
  float wx = sin(vWorldPos.x * 2.2 + uTime * 1.55) * 0.065 + cos(vWorldPos.z * 2.8 - uTime * 1.1) * 0.048;
  float wz = cos(vWorldPos.z * 2.4 - uTime * 1.35) * 0.065 + sin(vWorldPos.x * 2.1 + uTime * 1.2) * 0.048;
  vec3 N = normalize(vec3(wx + radialDir.x * ringDeriv * 0.13, 1.0, wz + radialDir.y * ringDeriv * 0.13));

  vec3 V = normalize(cameraPosition - vWorldPos);
  vec3 R = reflect(-V, N);

  // Softer Schlick Fresnel reflection against dynamic sky colors
  float ndotv = max(dot(N, V), 0.0);
  float fresnel = 0.04 + 0.88 * pow(1.0 - ndotv, 3.6);
  vec3 skyRefl = mix(uSkyHorizon, uSkyTop, pow(clamp(R.y * 0.85 + 0.15, 0.0, 1.0), 0.75));

  // Warm brass rim-lantern reflection pools dancing across wave normals
  float lanternGlow = 0.25 + uNightFactor * 0.95 + uSunsetFactor * 0.55;
  vec3 lanternRefl = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float ang = float(i) * 1.04719755 + 0.52359877;
    vec2 lampPos = vec2(cos(ang), sin(ang)) * 0.96;
    vec2 toLamp = vUvCentered - lampPos + N.xz * 0.28;
    float dLamp = length(toLamp);
    float pool = exp(-dLamp * 4.4) * (0.75 + 0.25 * sin(uTime * 2.6 + float(i) * 1.7 + vWaveHeight * 35.0));
    lanternRefl += vec3(0.96, 0.72, 0.36) * pool;
  }
  skyRefl += lanternRefl * lanternGlow * 0.65;

  // Deeper emerald-teal depth falloff from stone coping rim toward center basin
  float depthFactor = smoothstep(0.92, 0.26, r);
  vec3 rimShallow = mix(vec3(0.11, 0.36, 0.37), vec3(0.04, 0.15, 0.18), uNightFactor);
  vec3 midEmerald = mix(vec3(0.05, 0.24, 0.25), vec3(0.02, 0.10, 0.13), uNightFactor);
  vec3 deepCenter = mix(vec3(0.02, 0.12, 0.16), vec3(0.01, 0.05, 0.09), uNightFactor);
  vec3 baseWater = mix(rimShallow, midEmerald, smoothstep(0.0, 0.52, depthFactor));
  baseWater = mix(baseWater, deepCenter, smoothstep(0.45, 1.0, depthFactor));

  // Dual-layer animated underwater caustic light webs (refracted by wave normals)
  vec2 refractedXZ = vWorldPos.xz + N.xz * 0.42;
  float caustics = dualCausticWeb(refractedXZ * 0.95, uTime);
  vec3 causticDayCol = vec3(0.24, 0.62, 0.58);
  vec3 causticNightCol = vec3(0.46, 0.38, 0.24);
  vec3 causticCol = mix(causticDayCol, causticNightCol, uNightFactor * 0.75);
  float causticFade = smoothstep(0.95, 0.76, r) * (0.48 + 0.52 * (1.0 - depthFactor * 0.45));
  baseWater += causticCol * caustics * causticFade * (0.42 - 0.14 * uNightFactor);

  // Crisp sun / moon specular glint + soft lantern sheen across moving ripples
  vec3 L = normalize(uSunDir);
  vec3 H = normalize(L + V);
  float spec = pow(max(dot(N, H), 0.0), 120.0) * (1.15 - 0.52 * uNightFactor);
  vec3 waterCol = mix(baseWater, skyRefl, fresnel * 0.64) + uSunColor * spec + lanternRefl * lanternGlow * 0.22;

  // Fountain impact white foam rings near center
  float centerFoam = smoothstep(0.32, 0.19, r) * (0.36 + 0.24 * sin(r * 42.0 - uTime * 6.0));
  waterCol = mix(waterCol, vec3(0.86, 0.94, 0.97), clamp(centerFoam * 0.66, 0.0, 0.66));

  // Shimmering frosted ice crystals hugging the carved stone coping rim
  float frostMacro = noise(vUvCentered * 8.5 + 3.1) * 0.11 + noise(vUvCentered * 18.0 - 1.7) * 0.055;
  float frostCrystal = noise(vUvCentered * 42.0 + 7.3);
  float iceEdge = smoothstep(0.77, 0.95, r + frostMacro * 0.75);
  float crystalRidge = smoothstep(0.62, 0.92, frostCrystal) * iceEdge;
  float crystalSparkle = pow(
    max(0.0, sin(vWorldPos.x * 26.0 + vWorldPos.z * 21.0) * cos(vWorldPos.x * 19.0 - vWorldPos.z * 29.0 + dot(V, vec3(4.0, 2.0, 4.0)))),
    10.0
  ) * iceEdge;

  vec3 iceBase = mix(vec3(0.72, 0.87, 0.95), vec3(0.36, 0.50, 0.62), uNightFactor);
  vec3 iceGlintCol = mix(vec3(0.98, 0.99, 1.0), vec3(0.96, 0.82, 0.58), uNightFactor * 0.65);
  vec3 iceColor = iceBase + vec3(0.14, 0.18, 0.22) * crystalRidge + iceGlintCol * crystalSparkle * 0.95;
  waterCol = mix(waterCol, iceColor, iceEdge * 0.86);

  // Subtle transparency over inner basin so koi fish & fin glints glow beneath surface
  float alpha = mix(0.66, 0.95, max(fresnel * 0.68, iceEdge));

  gl_FragColor = vec4(waterCol, alpha);
}
`;

const DROP_VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
varying float vAlpha;

void main() {
  vAlpha = aAlpha;
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (240.0 / max(1.0, -mvPosition.z)), 2.0, 14.0);
  gl_Position = projectionMatrix * mvPosition;
}
`;

const DROP_FRAG = /* glsl */ `
varying float vAlpha;

void main() {
  vec2 c = 2.0 * gl_PointCoord - 1.0;
  float r = dot(c, c);
  if (r > 1.0) discard;
  float s = pow(1.0 - r, 1.5);
  gl_FragColor = vec4(0.84, 0.94, 1.0, s * vAlpha);
}
`;

const DROP_COUNT = 220;

export class OrnamentalPond {
  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly koiList: KoiAgent[] = [];
  private readonly waterUniforms: {
    uTime: { value: number };
    uSkyTop: { value: THREE.Color };
    uSkyHorizon: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uNightFactor: { value: number };
    uSunsetFactor: { value: number };
  };
  private readonly lampBulbs: THREE.MeshStandardMaterial[] = [];
  private readonly lampLights: THREE.PointLight[] = [];

  private readonly drops: WaterDrop[] = [];
  private readonly dropPosArr: Float32Array;
  private readonly dropSizeArr: Float32Array;
  private readonly dropAlphaArr: Float32Array;
  private readonly dropPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;

  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  constructor(scene: THREE.Scene, collision: SpatialCollision) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'nilfcon_ornamental_pond';
    this.group.position.set(POND_POSITION.x, POND_POSITION.y, POND_POSITION.z);
    this.scene.add(this.group);

    // Solid stone curb perimeter so players cannot walk or jump into the fountain water!
    collision.addCircle({
      id: 'ornamental_pond_basin',
      x: POND_POSITION.x,
      z: POND_POSITION.z,
      radius: POND_RADIUS + 0.35,
      maxY: 12,
      walkable: false,
    });
    collision.addCircle({
      id: 'ornamental_pond_pedestal',
      x: POND_POSITION.x,
      z: POND_POSITION.z,
      radius: 1.65,
      maxY: 1.25,
      walkable: false,
    });
    collision.addCircle({
      id: 'ornamental_pond_upper',
      x: POND_POSITION.x,
      z: POND_POSITION.z,
      radius: 0.95,
      maxY: 2.35,
      walkable: false,
    });

    const stoneMat = PBRTextureFactory.createMaterial('stone_wall', 2, 1, {
      roughness: 0.85,
      metalness: 0.04,
    });
    const rimStoneMat = PBRTextureFactory.createMaterial('stone_wall', 10, 1, {
      roughness: 0.84,
      metalness: 0.04,
    });
    const darkStoneMat = PBRTextureFactory.createMaterial('stone_wall', 3, 2, {
      color: 0x3b4852,
      roughness: 0.92,
      metalness: 0.05,
    });
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, {
      metalness: 0.82,
      roughness: 0.28,
    });
    const snowMat = PBRTextureFactory.createMaterial('snow', 2, 2, {
      roughness: 0.92,
      metalness: 0.0,
    });
    this.ownedMaterials.push(stoneMat, rimStoneMat, darkStoneMat, brassMat, snowMat);

    // 1. Recessed Basin Floor
    const floorGeo = new THREE.CylinderGeometry(POND_RADIUS - 0.35, POND_RADIUS - 0.55, 0.25, 36);
    const floorMesh = new THREE.Mesh(floorGeo, darkStoneMat);
    floorMesh.position.y = -0.35;
    floorMesh.receiveShadow = true;
    this.group.add(floorMesh);
    this.ownedGeometries.push(floorGeo);

    // 2. Clean, Smooth Lower-Poly Stone Basin Rim & Beveled Coping (single LatheGeometry)
    const rimProfile = [
      new THREE.Vector2(POND_RADIUS + 0.34, 0.0),
      new THREE.Vector2(POND_RADIUS + 0.30, 0.08),
      new THREE.Vector2(POND_RADIUS + 0.26, 0.55),
      new THREE.Vector2(POND_RADIUS + 0.35, 0.58),
      new THREE.Vector2(POND_RADIUS + 0.35, 0.65),
      new THREE.Vector2(POND_RADIUS + 0.30, 0.68),
      new THREE.Vector2(POND_RADIUS - 0.34, 0.68),
      new THREE.Vector2(POND_RADIUS - 0.38, 0.64),
      new THREE.Vector2(POND_RADIUS - 0.35, 0.55),
      new THREE.Vector2(POND_RADIUS - 0.35, -0.24),
    ];
    const basinRimGeo = new THREE.LatheGeometry(rimProfile, 36);
    const basinRim = new THREE.Mesh(basinRimGeo, rimStoneMat);
    basinRim.castShadow = true;
    basinRim.receiveShadow = true;
    this.group.add(basinRim);
    this.ownedGeometries.push(basinRimGeo);

    // Subtle brass accent ring hugging the coping shadow line
    const rimTrimGeo = new THREE.TorusGeometry(POND_RADIUS + 0.295, 0.022, 8, 36);
    const rimTrim = new THREE.Mesh(rimTrimGeo, brassMat);
    rimTrim.rotation.x = Math.PI * 0.5;
    rimTrim.position.y = 0.56;
    this.group.add(rimTrim);
    this.ownedGeometries.push(rimTrimGeo);

    // Light winter snow accents resting cleanly between the six rim lanterns
    const snowDriftGeo = new THREE.SphereGeometry(0.42, 8, 6);
    this.ownedGeometries.push(snowDriftGeo);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const drift = new THREE.Mesh(snowDriftGeo, snowMat);
      drift.position.set(
        Math.cos(a) * (POND_RADIUS - 0.04),
        0.70,
        Math.sin(a) * (POND_RADIUS - 0.04)
      );
      drift.rotation.y = -a + Math.PI * 0.5;
      drift.scale.set(1.45, 0.22, 0.58);
      drift.receiveShadow = true;
      this.group.add(drift);
    }

    // 3. Six Brass Pedestal Rim Lanterns
    const postGeo = new THREE.CylinderGeometry(0.08, 0.13, 0.92, 10);
    const lanternBaseGeo = new THREE.CylinderGeometry(0.22, 0.14, 0.12, 8);
    const lanternRoofGeo = new THREE.ConeGeometry(0.28, 0.22, 8);
    const bulbGeo = new THREE.SphereGeometry(0.14, 12, 10);
    this.ownedGeometries.push(postGeo, lanternBaseGeo, lanternRoofGeo, bulbGeo);

    const lampCount = 6;
    for (let i = 0; i < lampCount; i++) {
      const a = (i / lampCount) * Math.PI * 2 + Math.PI / 6;
      const lx = Math.cos(a) * (POND_RADIUS - 0.08);
      const lz = Math.sin(a) * (POND_RADIUS - 0.08);

      const lantern = new THREE.Group();
      lantern.position.set(lx, 0.68, lz);

      const post = new THREE.Mesh(postGeo, brassMat);
      post.position.y = 0.44;
      post.castShadow = true;
      lantern.add(post);

      const base = new THREE.Mesh(lanternBaseGeo, brassMat);
      base.position.y = 0.92;
      lantern.add(base);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0xffe6b0,
        emissive: new THREE.Color(0xffb454),
        emissiveIntensity: 1.4,
        roughness: 0.25,
      });
      this.lampBulbs.push(bulbMat);
      this.ownedMaterials.push(bulbMat);

      const bulb = new THREE.Mesh(bulbGeo, bulbMat);
      bulb.position.y = 1.08;
      lantern.add(bulb);

      const roof = new THREE.Mesh(lanternRoofGeo, brassMat);
      roof.position.y = 1.28;
      roof.castShadow = true;
      lantern.add(roof);

      // Pair warm point light on every other lantern to keep GPU crisp
      if (i % 2 === 0) {
        const pt = new THREE.PointLight(0xffba66, 3.2, 12, 1.7);
        pt.position.y = 1.15;
        lantern.add(pt);
        this.lampLights.push(pt);
      }

      this.group.add(lantern);
    }

    // 4. Sculpted Central Tiered Fountain
    const fBaseGeo = new THREE.CylinderGeometry(1.55, 1.85, 0.62, 24);
    const fCol1Geo = new THREE.CylinderGeometry(0.58, 0.72, 1.18, 20);
    const fBowl1Geo = new THREE.CylinderGeometry(1.75, 0.78, 0.42, 28);
    const fCol2Geo = new THREE.CylinderGeometry(0.36, 0.46, 0.96, 18);
    const fBowl2Geo = new THREE.CylinderGeometry(1.02, 0.42, 0.32, 24);
    const fFinialGeo = new THREE.CylinderGeometry(0.12, 0.22, 0.72, 14);
    const fOrbGeo = new THREE.SphereGeometry(0.20, 14, 12);
    this.ownedGeometries.push(fBaseGeo, fCol1Geo, fBowl1Geo, fCol2Geo, fBowl2Geo, fFinialGeo, fOrbGeo);

    const fountain = new THREE.Group();
    const fBase = new THREE.Mesh(fBaseGeo, stoneMat);
    fBase.position.y = 0.08;
    fBase.castShadow = true;
    fBase.receiveShadow = true;
    fountain.add(fBase);

    const fCol1 = new THREE.Mesh(fCol1Geo, stoneMat);
    fCol1.position.y = 0.85;
    fCol1.castShadow = true;
    fountain.add(fCol1);

    const fBowl1 = new THREE.Mesh(fBowl1Geo, stoneMat);
    fBowl1.position.y = 1.48;
    fBowl1.castShadow = true;
    fBowl1.receiveShadow = true;
    fountain.add(fBowl1);

    const fCol2 = new THREE.Mesh(fCol2Geo, stoneMat);
    fCol2.position.y = 2.08;
    fCol2.castShadow = true;
    fountain.add(fCol2);

    const fBowl2 = new THREE.Mesh(fBowl2Geo, stoneMat);
    fBowl2.position.y = 2.58;
    fBowl2.castShadow = true;
    fountain.add(fBowl2);

    const fFinial = new THREE.Mesh(fFinialGeo, brassMat);
    fFinial.position.y = 3.02;
    fFinial.castShadow = true;
    fountain.add(fFinial);

    const fOrb = new THREE.Mesh(fOrbGeo, brassMat);
    fOrb.position.y = 3.42;
    fountain.add(fOrb);

    // Subtle brass trim rings on fountain bowls
    const ring1Geo = new THREE.TorusGeometry(1.74, 0.045, 10, 36);
    const ring1 = new THREE.Mesh(ring1Geo, brassMat);
    ring1.rotation.x = Math.PI * 0.5;
    ring1.position.y = 1.68;
    fountain.add(ring1);
    const ring2Geo = new THREE.TorusGeometry(1.01, 0.036, 10, 32);
    const ring2 = new THREE.Mesh(ring2Geo, brassMat);
    ring2.rotation.x = Math.PI * 0.5;
    ring2.position.y = 2.74;
    fountain.add(ring2);
    this.ownedGeometries.push(ring1Geo, ring2Geo);

    this.group.add(fountain);

    // 5. Custom GLSL Water Surface
    this.waterUniforms = {
      uTime: { value: 0 },
      uSkyTop: { value: new THREE.Color('#2D5E96') },
      uSkyHorizon: { value: new THREE.Color('#A8C7DF') },
      uSunColor: { value: new THREE.Color('#FFF5E0') },
      uSunDir: { value: new THREE.Vector3(0.4, 0.6, 0.5).normalize() },
      uNightFactor: { value: 0.3 },
      uSunsetFactor: { value: 0.0 },
    };

    const waterGeo = new THREE.CircleGeometry(POND_RADIUS - 0.36, 64);
    const waterMat = new THREE.ShaderMaterial({
      vertexShader: WATER_VERT,
      fragmentShader: WATER_FRAG,
      uniforms: this.waterUniforms,
      transparent: true,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.rotation.x = -Math.PI * 0.5;
    waterMesh.position.y = 0.24;
    waterMesh.renderOrder = 2;
    this.group.add(waterMesh);
    this.ownedGeometries.push(waterGeo);
    this.ownedMaterials.push(waterMat);

    // 6. Animated Fountain Water Droplet Arcs
    this.dropPosArr = new Float32Array(DROP_COUNT * 3);
    this.dropSizeArr = new Float32Array(DROP_COUNT);
    this.dropAlphaArr = new Float32Array(DROP_COUNT);

    for (let i = 0; i < DROP_COUNT; i++) {
      const originTier: 0 | 1 = i < 120 ? 0 : 1;
      const drop: WaterDrop = {
        pos: new THREE.Vector3(),
        vel: new THREE.Vector3(),
        age: Math.random() * 1.1,
        maxAge: originTier === 0 ? 1.05 : 0.72,
        originTier,
      };
      this.resetDrop(drop, true);
      this.drops.push(drop);
    }

    const dropGeo = new THREE.BufferGeometry();
    dropGeo.setAttribute('position', new THREE.BufferAttribute(this.dropPosArr, 3));
    dropGeo.setAttribute('aSize', new THREE.BufferAttribute(this.dropSizeArr, 1));
    dropGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.dropAlphaArr, 1));
    const dropMat = new THREE.ShaderMaterial({
      vertexShader: DROP_VERT,
      fragmentShader: DROP_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.dropPoints = new THREE.Points(dropGeo, dropMat);
    this.dropPoints.frustumCulled = false;
    this.dropPoints.renderOrder = 3;
    this.group.add(this.dropPoints);
    this.ownedGeometries.push(dropGeo);
    this.ownedMaterials.push(dropMat);

    // 7. Fourteen Articulated 3D Koi Fish swimming under the water surface
    this.spawnKoiSchool(14);
  }

  private resetDrop(d: WaterDrop, randomAge = false): void {
    const a = Math.random() * Math.PI * 2;
    if (d.originTier === 0) {
      d.pos.set(Math.cos(a) * 0.08, 3.55, Math.sin(a) * 0.08);
      const outSpeed = 1.05 + Math.random() * 0.55;
      d.vel.set(Math.cos(a) * outSpeed, 2.3 + Math.random() * 0.9, Math.sin(a) * outSpeed);
      d.maxAge = 0.95 + Math.random() * 0.25;
    } else {
      // Spill from middle bowl lip into pond
      const jetIdx = Math.floor(Math.random() * 8);
      const jetAngle = (jetIdx / 8) * Math.PI * 2 + (Math.random() - 0.5) * 0.25;
      d.pos.set(Math.cos(jetAngle) * 1.66, 1.66, Math.sin(jetAngle) * 1.66);
      const outSpeed = 1.15 + Math.random() * 0.45;
      d.vel.set(Math.cos(jetAngle) * outSpeed, 0.35 + Math.random() * 0.25, Math.sin(jetAngle) * outSpeed);
      d.maxAge = 0.62 + Math.random() * 0.16;
    }
    d.age = randomAge ? Math.random() * d.maxAge : 0;
  }

  private spawnKoiSchool(count: number): void {
    const headGeo = new THREE.SphereGeometry(0.115, 10, 8);
    const bodyGeo = new THREE.SphereGeometry(0.125, 10, 8);
    const rearGeo = new THREE.ConeGeometry(0.09, 0.28, 8);
    rearGeo.rotateX(Math.PI * 0.5);
    const tailGeo = new THREE.BoxGeometry(0.02, 0.18, 0.22);
    const pecGeo = new THREE.BoxGeometry(0.16, 0.015, 0.09);
    const dorsalGeo = new THREE.BoxGeometry(0.018, 0.08, 0.18);
    const eyeGeo = new THREE.SphereGeometry(0.018, 6, 6);
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.2 });

    this.ownedGeometries.push(headGeo, bodyGeo, rearGeo, tailGeo, pecGeo, dorsalGeo, eyeGeo);
    this.ownedMaterials.push(eyeMat);

    const patterns: { primary: number; spot: number; fin: number }[] = [
      { primary: 0xf4f0e8, spot: 0xe84d22, fin: 0xfae6d2 }, // Kohaku
      { primary: 0xf59e2d, spot: 0xffffff, fin: 0xfde0a6 }, // Orange-white
      { primary: 0xf0be32, spot: 0xe08e16, fin: 0xfff0b8 }, // Yamabuki Gold
      { primary: 0xf2eee6, spot: 0xd93a2b, fin: 0x22262b }, // Sanke calico
      { primary: 0xe85a24, spot: 0x1f2226, fin: 0xf5c8a2 }, // Hi Utsuri
    ];

    for (let i = 0; i < count; i++) {
      const pal = patterns[i % patterns.length];
      const scale = 0.85 + Math.random() * 0.42;

      const primaryMat = new THREE.MeshPhysicalMaterial({
        color: pal.primary,
        emissive: new THREE.Color(pal.primary).multiplyScalar(0.16),
        roughness: 0.26,
        metalness: 0.12,
        clearcoat: 0.72,
        clearcoatRoughness: 0.16,
      });
      const spotMat = new THREE.MeshPhysicalMaterial({
        color: pal.spot,
        emissive: new THREE.Color(pal.spot).multiplyScalar(0.18),
        roughness: 0.24,
        metalness: 0.1,
        clearcoat: 0.68,
        clearcoatRoughness: 0.18,
      });
      const finMat = new THREE.MeshPhysicalMaterial({
        color: pal.fin,
        emissive: new THREE.Color(0xfff1d0),
        emissiveIntensity: 0.12,
        roughness: 0.18,
        metalness: 0.22,
        clearcoat: 0.92,
        clearcoatRoughness: 0.12,
        sheen: 0.85,
        sheenRoughness: 0.24,
        sheenColor: new THREE.Color(0xfff4d6),
        transparent: true,
        opacity: 0.86,
      });
      this.ownedMaterials.push(primaryMat, spotMat, finMat);

      const root = new THREE.Group();
      root.scale.setScalar(scale);

      // Front plump torso + head
      const body = new THREE.Mesh(bodyGeo, primaryMat);
      body.scale.set(0.85, 0.72, 1.55);
      root.add(body);

      const head = new THREE.Mesh(headGeo, i % 3 === 0 ? spotMat : primaryMat);
      head.scale.set(0.86, 0.68, 1.05);
      head.position.z = 0.16;
      root.add(head);

      const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
      eyeL.position.set(0.068, 0.025, 0.21);
      const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
      eyeR.position.set(-0.068, 0.025, 0.21);
      root.add(eyeL, eyeR);

      // Distinct koi dorsal spot patch
      const spot = new THREE.Mesh(bodyGeo, spotMat);
      spot.scale.set(0.68, 0.52, 0.75);
      spot.position.set(0, 0.045, 0.01);
      root.add(spot);

      const dorsal = new THREE.Mesh(dorsalGeo, finMat);
      dorsal.position.set(0, 0.095, -0.02);
      root.add(dorsal);

      const pectoralL = new THREE.Mesh(pecGeo, finMat);
      pectoralL.position.set(0.12, -0.02, 0.06);
      pectoralL.rotation.y = -0.4;
      const pectoralR = new THREE.Mesh(pecGeo, finMat);
      pectoralR.position.set(-0.12, -0.02, 0.06);
      pectoralR.rotation.y = 0.4;
      root.add(pectoralL, pectoralR);

      // Mid tapered body segment
      const midSeg = new THREE.Group();
      midSeg.position.z = -0.14;
      const rear = new THREE.Mesh(rearGeo, primaryMat);
      rear.scale.set(0.85, 0.76, 1.0);
      rear.position.z = -0.10;
      midSeg.add(rear);
      root.add(midSeg);

      // Tail fin segment
      const tailSeg = new THREE.Group();
      tailSeg.position.z = -0.22;
      const tailFin = new THREE.Mesh(tailGeo, finMat);
      tailFin.position.z = -0.10;
      tailSeg.add(tailFin);
      midSeg.add(tailSeg);

      const dirSign = i % 2 === 0 ? 1 : -1;
      const orbitRadius = 2.45 + (i / count) * 3.1 + (Math.random() - 0.5) * 0.45;
      const clampedRadius = Math.max(2.25, Math.min(5.95, orbitRadius));
      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const depthY = 0.04 - Math.random() * 0.14;

      root.renderOrder = 1;
      this.group.add(root);

      this.koiList.push({
        root,
        midSeg,
        tailSeg,
        pectoralL,
        pectoralR,
        finMat,
        orbitRadius: clampedRadius,
        angle,
        angularSpeed: dirSign * (0.24 + Math.random() * 0.16),
        wobblePhase: Math.random() * Math.PI * 2,
        wobbleAmp: 0.25 + Math.random() * 0.35,
        depthY,
        tailPhase: Math.random() * Math.PI * 2,
        speedMul: 0.85 + Math.random() * 0.35,
      });
    }
  }

  public update(dt: number, time: number, solar: SolarState): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));

    // Update water shader uniforms from current solar ephemeris
    this.waterUniforms.uTime.value = time;
    this.waterUniforms.uSkyTop.value.set(solar.skyTopColor);
    this.waterUniforms.uSkyHorizon.value.set(solar.skyHorizonColor);
    this.waterUniforms.uSunColor.value.set(solar.sunColor);
    this.waterUniforms.uSunDir.value.set(solar.direction.x, Math.max(0.12, solar.direction.y), solar.direction.z).normalize();
    this.waterUniforms.uNightFactor.value = solar.nightFactor;
    this.waterUniforms.uSunsetFactor.value = solar.sunsetFactor;

    // Warm brass rim lanterns brighten gracefully at dusk & night
    const lampGlow = 0.35 + solar.nightFactor * 1.9 + solar.sunsetFactor * 0.65;
    for (const bulb of this.lampBulbs) {
      bulb.emissiveIntensity = lampGlow;
    }
    const lightIntensity = 0.4 + solar.nightFactor * 4.2 + solar.sunsetFactor * 1.2;
    for (const pt of this.lampLights) {
      pt.intensity = lightIntensity;
    }

    // Update fountain droplet arcs
    for (let i = 0; i < DROP_COUNT; i++) {
      const d = this.drops[i];
      d.age += safeDt;
      if (d.age >= d.maxAge || d.pos.y < 0.24) {
        this.resetDrop(d, false);
      } else {
        d.vel.y -= 8.8 * safeDt;
        d.pos.addScaledVector(d.vel, safeDt);
      }
      const t = d.age / d.maxAge;
      const i3 = i * 3;
      this.dropPosArr[i3] = d.pos.x;
      this.dropPosArr[i3 + 1] = d.pos.y;
      this.dropPosArr[i3 + 2] = d.pos.z;
      this.dropSizeArr[i] = d.originTier === 0 ? 0.85 : 0.72;
      this.dropAlphaArr[i] = (1 - t * t) * 0.82;
    }
    this.dropPoints.geometry.attributes.position.needsUpdate = true;
    this.dropPoints.geometry.attributes.aSize.needsUpdate = true;
    this.dropPoints.geometry.attributes.aAlpha.needsUpdate = true;

    // Update 14 articulated koi fish
    for (const koi of this.koiList) {
      const prevAngle = koi.angle;
      const prevR = koi.orbitRadius + Math.sin(time * 0.45 + koi.wobblePhase) * koi.wobbleAmp;
      const prevX = Math.cos(prevAngle) * prevR;
      const prevZ = Math.sin(prevAngle) * prevR;

      koi.angle += koi.angularSpeed * koi.speedMul * safeDt;
      const r = Math.max(2.15, Math.min(6.15, koi.orbitRadius + Math.sin(time * 0.45 + koi.wobblePhase) * koi.wobbleAmp));
      const x = Math.cos(koi.angle) * r;
      const z = Math.sin(koi.angle) * r;

      koi.root.position.set(x, koi.depthY + Math.sin(time * 1.4 + koi.wobblePhase) * 0.015, z);
      const dx = x - prevX;
      const dz = z - prevZ;
      if (dx * dx + dz * dz > 1e-8) {
        koi.root.rotation.y = Math.atan2(dx, dz);
      }

      koi.tailPhase += safeDt * (6.2 + Math.abs(koi.angularSpeed) * 9.0);
      koi.midSeg.rotation.y = Math.sin(koi.tailPhase) * 0.22;
      koi.tailSeg.rotation.y = Math.sin(koi.tailPhase - 0.8) * 0.38;
      koi.pectoralL.rotation.z = Math.sin(koi.tailPhase * 0.6) * 0.14;
      koi.pectoralR.rotation.z = -Math.sin(koi.tailPhase * 0.6) * 0.14;

      // Subtle specular fin-glint sheen as fins catch underwater caustics
      const glint = Math.pow(Math.max(0, Math.sin(koi.tailPhase * 0.85 + koi.wobblePhase)), 4);
      koi.finMat.emissiveIntensity = 0.08 + glint * (0.22 - solar.nightFactor * 0.07);
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
  }
}
