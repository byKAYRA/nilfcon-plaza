import * as THREE from 'three';
import { computeSolarState, type SolarState } from './SolarEphemeris';

const SKY_VERT = /* glsl */ `
varying vec3 vWorldDir;

void main() {
  vec4 worldPos = modelMatrix * vec4(position, 1.0);
  vWorldDir = normalize(position);
  gl_Position = projectionMatrix * viewMatrix * worldPos;
}
`;

const SKY_FRAG = /* glsl */ `
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform float uMoonPhase;
uniform float uNightFactor;
uniform float uSunsetFactor;
uniform float uTime;
uniform vec3 uTopColor;
uniform vec3 uHorizonColor;
uniform vec3 uSunColor;
uniform vec3 uFogColor;

varying vec3 vWorldDir;

float hash31(vec3 p) {
  p = fract(p * vec3(443.8975, 397.2973, 491.1871));
  p += dot(p.zxy, p.yxz + 19.19);
  return fract(p.x * p.y * p.z);
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise2(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
  for (int i = 0; i < 4; i++) {
    value += amp * noise2(p);
    p = rot * p * 2.03;
    amp *= 0.5;
  }
  return value;
}

void main() {
  vec3 dir = normalize(vWorldDir);
  float elev = clamp(dir.y, -0.25, 1.0);
  float hFactor = pow(max(0.0, elev), 0.52);

  // Rayleigh base zenith-to-horizon scatter gradient
  vec3 sky = mix(uHorizonColor, uTopColor, hFactor);

  // Atmospheric Mie forward scattering around the sun direction
  vec3 sunDirN = normalize(uSunDir);
  float sunCos = max(dot(dir, sunDirN), 0.0);
  float mieGlow = pow(sunCos, 6.5) * (0.28 + 0.58 * uSunsetFactor) * (1.0 - 0.85 * uNightFactor);
  float mieHalo = pow(sunCos, 46.0) * 0.52 * (1.0 - 0.9 * uNightFactor);
  sky += uSunColor * (mieGlow + mieHalo);

  // Crisper twilight horizon scattering: warm ember-gold solar belt + subtle anti-solar Belt of Venus
  float horizonBelt = exp(-abs(elev) * 11.5);
  float horizonCrisp = exp(-abs(elev - 0.015) * 26.0);
  float sunAzimuthGlow = pow(sunCos, 2.8);
  vec3 twilightGold = mix(uSunColor, vec3(0.83, 0.635, 0.35), 0.38);
  sky = mix(sky, twilightGold * vec3(1.06, 0.78, 0.52), horizonBelt * sunAzimuthGlow * uSunsetFactor * 0.68);
  sky += vec3(0.76, 0.255, 0.21) * horizonCrisp * sunAzimuthGlow * uSunsetFactor * 0.36;

  float antiSunCos = max(dot(dir, -sunDirN), 0.0);
  float venusBelt = exp(-abs(elev - 0.075) * 18.0) * pow(antiSunCos, 1.8) * uSunsetFactor;
  sky = mix(sky, vec3(0.28, 0.22, 0.31), venusBelt * 0.42);

  // Solar disc & crisp corona
  float sunVis = smoothstep(-0.08, 0.04, uSunDir.y);
  float sunDisc = smoothstep(0.99938, 0.99974, dot(dir, sunDirN));
  float sunCorona = pow(sunCos, 520.0) * 0.92;
  sky += uSunColor * (sunDisc * 2.6 + sunCorona) * sunVis;

  // Starfield fading smoothly in at twilight/night with rich magnitude variation
  float starMask = smoothstep(0.02, 0.25, elev) * smoothstep(0.18, 0.78, uNightFactor);
  if (starMask > 0.005) {
    // Whisper-subtle winter Milky Way dust arch high across the deep-night sky
    float mwDist = (dot(dir, normalize(vec3(0.32, 0.64, -0.70))) - 0.05) * 3.8;
    float mwBand = exp(-(mwDist * mwDist));
    float mwCloud = fbm(vec2(dir.x * 4.2 + dir.z * 2.8, dir.y * 4.0 + dir.z * 1.9));
    float mwDust = smoothstep(0.36, 0.78, mwCloud);
    sky += vec3(0.18, 0.23, 0.31) * mwBand * mwDust * starMask * 0.28;

    // Tier 1: Sparse bright hero stars with delicate diffraction sparkle & spectral warmth
    vec3 heroGrid = dir * 105.0;
    vec3 heroCell = floor(heroGrid);
    vec3 heroF = fract(heroGrid) - 0.5;
    float heroRnd = hash31(heroCell + 3.1);
    if (heroRnd > 0.986) {
      vec3 heroJitter = vec3(hash31(heroCell + 19.7), hash31(heroCell + 37.3), hash31(heroCell + 53.9)) - 0.5;
      vec3 hd = heroF - heroJitter * 0.44;
      float heroDist = length(hd);
      float heroTwinkle = 0.72 + 0.28 * sin(uTime * (1.2 + heroRnd * 2.6) + heroRnd * 84.0);
      float mag = 0.78 + fract(heroRnd * 47.3) * 0.55;
      float core = smoothstep(0.13, 0.012, heroDist);
      float crossSpike = exp(-abs(hd.x) * 42.0) * exp(-abs(hd.y) * 9.0)
        + exp(-abs(hd.y) * 42.0) * exp(-abs(hd.x) * 9.0);
      float heroSpec = fract(heroRnd * 131.7);
      vec3 heroCol = heroSpec > 0.72
        ? vec3(0.96, 0.84, 0.64)
        : mix(vec3(0.82, 0.89, 1.0), vec3(0.96, 0.94, 0.90), heroSpec);
      sky += heroCol * (core * 1.65 + crossSpike * 0.16) * mag * heroTwinkle * starMask;
    }

    // Tier 2: Medium stars with power-law magnitude distribution
    vec3 starGrid = dir * 185.0;
    vec3 cell = floor(starGrid);
    vec3 f = fract(starGrid) - 0.5;
    float rnd = hash31(cell);
    if (rnd > 0.968) {
      vec3 jitter = vec3(hash31(cell + 11.3), hash31(cell + 27.1), hash31(cell + 41.7)) - 0.5;
      float dist = length(f - jitter * 0.48);
      float mag = mix(0.28, 1.35, pow(max(fract(rnd * 73.17), 0.0001), 2.4));
      float twinkle = 0.68 + 0.32 * sin(uTime * (1.6 + rnd * 3.8) + rnd * 62.0);
      float brightness = smoothstep(0.15, 0.015, dist) * twinkle * mag;
      vec3 starCol = mix(vec3(0.76, 0.86, 1.0), vec3(0.98, 0.91, 0.76), fract(rnd * 97.13));
      sky += starCol * brightness * starMask * 1.25;
    }

    // Tier 3: Fine dim winter background dust stars
    vec3 cell2 = floor(dir * 320.0);
    float rnd2 = hash31(cell2 + 7.7);
    if (rnd2 > 0.982) {
      float twinkle2 = 0.74 + 0.26 * sin(uTime * 2.4 + rnd2 * 91.0);
      float mag2 = 0.18 + fract(rnd2 * 53.9) * 0.34;
      sky += vec3(0.84, 0.90, 1.0) * mag2 * twinkle2 * starMask;
    }
  }

  // Subtle, tasteful winter aurora ribbon undulating high in deep-night sky (nightFactor > 0.72)
  if (uNightFactor > 0.72 && elev > 0.13) {
    float auroraFade = smoothstep(0.72, 0.94, uNightFactor)
      * smoothstep(0.13, 0.34, elev)
      * (1.0 - smoothstep(0.76, 0.98, elev));
    // Project onto an elevated curved sky plane oriented softly toward the northern horizon
    vec2 aUv = dir.xz / (elev + 0.28);
    float tFlow = uTime * 0.032;
    float waveA = sin(aUv.x * 1.15 + tFlow * 1.4 + noise2(vec2(aUv.x * 0.8, tFlow * 0.6)) * 2.2) * 0.36;
    float waveB = sin(aUv.x * 0.72 - tFlow * 0.9 + 1.8) * 0.28;
    float band1Arg = (aUv.y + 1.15 + waveA) * 2.1;
    float band2Arg = (aUv.y + 0.55 + waveB) * 2.6;
    float band1 = exp(-(band1Arg * band1Arg));
    float band2 = exp(-(band2Arg * band2Arg)) * 0.62;
    float curtainRays = 0.55 + 0.45 * fbm(vec2(aUv.x * 4.5 + tFlow * 0.7, aUv.y * 0.65 - tFlow * 0.25));
    float shimmer = 0.78 + 0.22 * sin(aUv.x * 6.0 - uTime * 0.42 + waveA * 3.0);
    float ribbon = (band1 + band2) * curtainRays * shimmer * auroraFade;
    // Soft pine-emerald base (#2D5447 lifted gently) blending to whisper-warm gold (#D4A259) upper kiss
    float goldMix = smoothstep(0.28, 0.68, elev) * (0.45 + 0.55 * noise2(vec2(aUv.x * 2.2 - tFlow * 0.5, elev * 3.0)));
    vec3 auroraEmerald = vec3(0.19, 0.40, 0.33);
    vec3 auroraGold = vec3(0.76, 0.58, 0.33);
    vec3 auroraCol = mix(auroraEmerald, auroraGold, goldMix * 0.55);
    sky += auroraCol * ribbon * 0.34;
  }

  // Moon disc with phase-accurate shadow terminator + cool halo
  vec3 moonDir = normalize(uMoonDir);
  float moonVis = smoothstep(-0.06, 0.06, moonDir.y);
  float moonCos = dot(dir, moonDir);
  float moonHalo = pow(max(moonCos, 0.0), 95.0) * 0.34 * moonVis * (0.4 + 0.6 * uNightFactor);
  sky += vec3(0.68, 0.80, 1.0) * moonHalo;

  float moonAngularR = 0.026;
  float moonAng = acos(clamp(moonCos, -1.0, 1.0));
  if (moonAng < moonAngularR && moonVis > 0.001) {
    // Tangent basis around moonDir for 3D spherical lighting
    vec3 upRef = abs(moonDir.y) > 0.95 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0);
    vec3 tangentX = normalize(cross(upRef, moonDir));
    vec3 tangentY = cross(moonDir, tangentX);
    float nx = dot(dir - moonDir, tangentX) / moonAngularR;
    float ny = dot(dir - moonDir, tangentY) / moonAngularR;
    float nz = sqrt(max(0.0, 1.0 - nx * nx - ny * ny));
    vec3 moonNormal = normalize(vec3(nx, ny, nz));

    // Phase angle (0 = new, 0.5 = full, 1 = new)
    float phaseRad = uMoonPhase * 6.283185307;
    vec3 localSun = normalize(vec3(sin(phaseRad), 0.14, -cos(phaseRad)));
    float lit = smoothstep(-0.08, 0.18, dot(moonNormal, localSun));
    float maria = 0.82 + 0.18 * noise2(vec2(nx * 3.5 + 1.2, ny * 3.5 + 2.4));
    vec3 litCol = vec3(0.96, 0.97, 1.0) * maria;
    vec3 earthshine = vec3(0.14, 0.19, 0.28) * maria;
    float edge = smoothstep(moonAngularR, moonAngularR * 0.86, moonAng);
    vec3 finalMoon = mix(earthshine, litCol, lit) * edge * moonVis;
    sky = mix(sky, finalMoon * (0.75 + 0.55 * uNightFactor), edge * moonVis * (0.35 + 0.65 * uNightFactor));
  }

  // Soft drifting winter cloud veil above horizon
  if (elev > 0.025) {
    vec2 cloudUv = dir.xz / (elev + 0.24) * 1.45;
    vec2 drift1 = cloudUv + vec2(uTime * 0.008, uTime * 0.003);
    vec2 drift2 = cloudUv * 1.8 - vec2(uTime * 0.005, -uTime * 0.004);
    float c1 = fbm(drift1);
    float c2 = fbm(drift2);
    float density = smoothstep(0.50, 0.82, c1 * 0.68 + c2 * 0.32);
    float horizonFade = smoothstep(0.025, 0.22, elev) * (1.0 - smoothstep(0.85, 1.0, elev) * 0.25);
    vec3 cloudBase = mix(vec3(0.84, 0.88, 0.94), vec3(0.14, 0.19, 0.29), uNightFactor);
    vec3 cloudLit = mix(cloudBase, uSunColor * 1.08, uSunsetFactor * 0.72 + pow(sunCos, 4.0) * 0.25 * (1.0 - uNightFactor));
    sky = mix(sky, cloudLit, density * horizonFade * (0.36 - 0.10 * uNightFactor));
  }

  // Ground / below-horizon soft mist blend into scene fog
  float belowFade = smoothstep(0.04, -0.14, elev);
  sky = mix(sky, uFogColor, belowFade);

  gl_FragColor = vec4(sky, 1.0);
}
`;

export class DynamicSkySystem {
  public readonly sunLight: THREE.DirectionalLight;
  public readonly hemiLight: THREE.HemisphereLight;
  public readonly fillLight: THREE.DirectionalLight;

  private readonly scene: THREE.Scene;
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private readonly uniforms: {
    uSunDir: { value: THREE.Vector3 };
    uMoonDir: { value: THREE.Vector3 };
    uMoonPhase: { value: number };
    uNightFactor: { value: number };
    uSunsetFactor: { value: number };
    uTime: { value: number };
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uFogColor: { value: THREE.Color };
  };

  private readonly targetTop = new THREE.Color();
  private readonly targetHorizon = new THREE.Color();
  private readonly targetSun = new THREE.Color();
  private readonly targetAmbient = new THREE.Color();
  private readonly targetFog = new THREE.Color();
  private readonly groundBounceDay = new THREE.Color('#788A9F');
  private readonly groundBounceNight = new THREE.Color('#4B6280');
  private readonly targetGroundBounce = new THREE.Color();
  private readonly fillDayColor = new THREE.Color('#C2D6EE');
  private readonly fillNightColor = new THREE.Color('#6A8BB8');
  private readonly targetFillColor = new THREE.Color();
  private readonly tmpSunDir = new THREE.Vector3();
  private readonly tmpMoonDir = new THREE.Vector3();

  private elapsed = 0;
  private initialized = false;
  private lastState: SolarState | null = null;

  constructor(scene: THREE.Scene) {
    this.scene = scene;

    this.uniforms = {
      uSunDir: { value: new THREE.Vector3(0.4, 0.5, -0.6).normalize() },
      uMoonDir: { value: new THREE.Vector3(-0.4, 0.6, 0.5).normalize() },
      uMoonPhase: { value: 0.5 },
      uNightFactor: { value: 0.5 },
      uSunsetFactor: { value: 0.0 },
      uTime: { value: 0 },
      uTopColor: { value: new THREE.Color('#0C152B') },
      uHorizonColor: { value: new THREE.Color('#1C2D47') },
      uSunColor: { value: new THREE.Color('#FFD9A8') },
      uFogColor: { value: new THREE.Color('#182436') },
    };

    const domeGeo = new THREE.SphereGeometry(420, 48, 32);
    const domeMat = new THREE.ShaderMaterial({
      vertexShader: SKY_VERT,
      fragmentShader: SKY_FRAG,
      uniforms: this.uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });

    this.dome = new THREE.Mesh(domeGeo, domeMat);
    this.dome.name = 'nilfcon_dynamic_sky_dome';
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -100;
    this.scene.add(this.dome);

    // Primary directional light (true solar direction by day, moonlight at night)
    this.sunLight = new THREE.DirectionalLight('#FFF1D8', 1.6);
    this.sunLight.name = 'nilfcon_sun_light';
    this.sunLight.position.set(28, 42, 24);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(1024, 1024);
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 160;
    const shadowExtent = 28;
    this.sunLight.shadow.camera.left = -shadowExtent;
    this.sunLight.shadow.camera.right = shadowExtent;
    this.sunLight.shadow.camera.top = shadowExtent;
    this.sunLight.shadow.camera.bottom = -shadowExtent;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Hemisphere ambient sky / snow-ground bounce light
    this.hemiLight = new THREE.HemisphereLight('#8DAAC8', '#445368', 0.72);
    this.hemiLight.name = 'nilfcon_hemi_light';
    this.scene.add(this.hemiLight);

    // Subtle cool/warm opposite fill light so shadows stay sculptural
    this.fillLight = new THREE.DirectionalLight('#6B88B4', 0.4);
    this.fillLight.name = 'nilfcon_fill_light';
    this.fillLight.position.set(-34, 24, -26);
    this.scene.add(this.fillLight);
  }

  public update(
    serverNowMs: number,
    dt: number,
    hourOverride?: number | null,
    shadowFollowPos?: { x: number; z: number }
  ): SolarState {
    const safeDt = Math.max(0, Math.min(dt, 0.25));
    this.elapsed += safeDt;

    const state = computeSolarState(serverNowMs, hourOverride);
    this.lastState = state;

    // Snap immediately on first update; smoothly damp thereafter
    const lerpAlpha = this.initialized ? 1 - Math.exp(-safeDt * 4.5) : 1;
    this.initialized = true;

    this.uniforms.uTime.value = this.elapsed;
    this.tmpSunDir.set(state.direction.x, state.direction.y, state.direction.z);
    this.uniforms.uSunDir.value.lerp(this.tmpSunDir, lerpAlpha).normalize();
    this.tmpMoonDir.set(state.moonDirection.x, state.moonDirection.y, state.moonDirection.z);
    this.uniforms.uMoonDir.value.lerp(this.tmpMoonDir, lerpAlpha).normalize();
    this.uniforms.uMoonPhase.value = state.moonPhase;
    this.uniforms.uNightFactor.value += (state.nightFactor - this.uniforms.uNightFactor.value) * lerpAlpha;
    this.uniforms.uSunsetFactor.value += (state.sunsetFactor - this.uniforms.uSunsetFactor.value) * lerpAlpha;

    this.targetTop.set(state.skyTopColor);
    this.targetHorizon.set(state.skyHorizonColor);
    this.targetSun.set(state.sunColor);
    this.targetAmbient.set(state.ambientColor);
    this.targetFog.set(state.fogColor);

    this.uniforms.uTopColor.value.lerp(this.targetTop, lerpAlpha);
    this.uniforms.uHorizonColor.value.lerp(this.targetHorizon, lerpAlpha);
    this.uniforms.uSunColor.value.lerp(this.targetSun, lerpAlpha);
    this.uniforms.uFogColor.value.lerp(this.targetFog, lerpAlpha);

    // Choose primary shadow-casting light vector: sun when daylight, moon when night
    const useMoonAsKey = state.altitudeDeg < -2.5;
    const keyDir = useMoonAsKey
      ? state.moonDirection.y > 0.14
        ? state.moonDirection
        : { x: -0.35, y: 0.72, z: 0.58 }
      : {
          x: state.direction.x,
          y: Math.max(0.18, state.direction.y),
          z: state.direction.z,
        };

    const keyLen = Math.hypot(keyDir.x, keyDir.y, keyDir.z) || 1;
    const dist = 78;
    const followX = shadowFollowPos?.x ?? 0;
    const followZ = shadowFollowPos?.z ?? 0;
    const texelWorld = (38 * 2) / 1024;
    const snapX = Math.round(followX / texelWorld) * texelWorld;
    const snapZ = Math.round(followZ / texelWorld) * texelWorld;

    this.dome.position.set(followX, 0, followZ);
    this.sunLight.position.set(
      snapX + (keyDir.x / keyLen) * dist,
      (keyDir.y / keyLen) * dist,
      snapZ + (keyDir.z / keyLen) * dist
    );
    this.sunLight.target.position.set(snapX, 0, snapZ);
    this.sunLight.target.updateMatrixWorld();

    const dayIntensity = 0.72 + Math.max(0, Math.sin(Math.max(0, state.altitudeDeg) * (Math.PI / 180))) * 1.9;
    const nightMoonIntensity = 0.85 + (1 - Math.abs(state.moonPhase - 0.5) * 2) * 0.28;
    const targetSunIntensity = THREE.MathUtils.lerp(dayIntensity, nightMoonIntensity, state.nightFactor);

    this.sunLight.color.lerp(this.targetSun, lerpAlpha);
    this.sunLight.intensity += (targetSunIntensity - this.sunLight.intensity) * lerpAlpha;

    // Hemisphere ambient balance (lifted night floor so plaza & venues are never pitch dark)
    this.targetGroundBounce.copy(this.groundBounceDay).lerp(this.groundBounceNight, state.nightFactor);
    this.hemiLight.color.lerp(this.targetAmbient, lerpAlpha);
    this.hemiLight.groundColor.lerp(this.targetGroundBounce, lerpAlpha);
    const targetHemiIntensity = THREE.MathUtils.lerp(1.08, 0.88, state.nightFactor) + state.sunsetFactor * 0.14;
    this.hemiLight.intensity += (targetHemiIntensity - this.hemiLight.intensity) * lerpAlpha;

    // Opposite fill light
    this.fillLight.position.set(
      snapX - (this.sunLight.position.x - snapX) * 0.65,
      22,
      snapZ - (this.sunLight.position.z - snapZ) * 0.65
    );
    this.targetFillColor.copy(this.fillDayColor).lerp(this.fillNightColor, state.nightFactor);
    this.fillLight.color.lerp(this.targetFillColor, lerpAlpha);
    const targetFillIntensity = THREE.MathUtils.lerp(0.54, 0.52, state.nightFactor);
    this.fillLight.intensity += (targetFillIntensity - this.fillLight.intensity) * lerpAlpha;

    // Sync scene background & fog smoothly
    if (this.scene.background instanceof THREE.Color) {
      this.scene.background.lerp(this.targetFog, lerpAlpha);
    } else {
      this.scene.background = this.targetFog.clone();
    }

    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.color.lerp(this.targetFog, lerpAlpha);
      const targetDensity = 0.0042 + state.nightFactor * 0.0018 + state.sunsetFactor * 0.0008;
      this.scene.fog.density += (targetDensity - this.scene.fog.density) * lerpAlpha;
    } else if (this.scene.fog instanceof THREE.Fog) {
      this.scene.fog.color.lerp(this.targetFog, lerpAlpha);
    }

    return state;
  }

  public getLastState(): SolarState | null {
    return this.lastState;
  }

  public dispose(): void {
    this.scene.remove(this.dome);
    this.dome.geometry.dispose();
    this.dome.material.dispose();

    this.scene.remove(this.sunLight.target);
    this.scene.remove(this.sunLight);
    this.sunLight.shadow.map?.dispose();

    this.scene.remove(this.hemiLight);
    this.scene.remove(this.fillLight);
  }
}
