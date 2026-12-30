import * as THREE from 'three';

export type TextureKind =
  | 'cobble'
  | 'snow'
  | 'wood_plank'
  | 'wood_dark'
  | 'brick_plaster'
  | 'brass'
  | 'asphalt'
  | 'ice'
  | 'tent_stripe'
  | 'felt_green'
  | 'tavla_wood'
  | 'stone_wall'
  | 'bark'
  | 'roof_slate';

export interface PBRMaterialSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  aoMap?: THREE.CanvasTexture;
}

function hash2d(x: number, y: number, seed: number): number {
  let n = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041);
  n = (n ^ (n >>> 13)) | 0;
  n = Math.imul(n, 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, period: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const x0 = ((xi % period) + period) % period;
  const x1 = (x0 + 1) % period;
  const y0 = ((yi % period) + period) % period;
  const y1 = (y0 + 1) % period;
  const a = hash2d(x0, y0, seed);
  const b = hash2d(x1, y0, seed);
  const c = hash2d(x0, y1, seed);
  const d = hash2d(x1, y1, seed);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm(u: number, v: number, baseFreq: number, octaves: number, seed: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = baseFreq;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(u * freq, v * freq, freq, seed + o * 17) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  return [c, ctx];
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function detectDefaultTextureSize(): number {
  if (typeof window === 'undefined') return 512;
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const mobileUA = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return coarsePointer || mobileUA || window.innerWidth <= 900 ? 256 : 512;
}

function heightToNormal(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  const scaledStrength = strength * (size / 256);
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * scaledStrength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * scaledStrength;
      const dz = 1;
      const len = Math.hypot(dx, dy, dz);
      const i = (y * size + x) * 4;
      d[i] = Math.round((-dx / len * 0.5 + 0.5) * 255);
      d[i + 1] = Math.round((-dy / len * 0.5 + 0.5) * 255);
      d[i + 2] = Math.round((dz / len * 0.5 + 0.5) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function configureTexture(tex: THREE.CanvasTexture, repeatX: number, repeatY: number, isColor: boolean): THREE.CanvasTexture {
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = 8;
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.needsUpdate = true;
  return tex;
}

class PBRTextureFactoryImpl {
  private cache = new Map<string, PBRMaterialSet>();
  private maxAnisotropy = 8;
  private readonly defaultSize = detectDefaultTextureSize();

  setMaxAnisotropy(val: number): void {
    this.maxAnisotropy = Math.max(1, Math.min(16, val));
    for (const set of this.cache.values()) {
      set.map.anisotropy = this.maxAnisotropy;
      set.normalMap.anisotropy = this.maxAnisotropy;
      set.roughnessMap.anisotropy = this.maxAnisotropy;
    }
  }

  getSet(kind: TextureKind, repeatX = 1, repeatY = 1, size = this.defaultSize): PBRMaterialSet {
    const key = `${kind}:${repeatX}:${repeatY}:${size}`;
    const hit = this.cache.get(key);
    if (hit) return hit;

    const [albedoC, aCtx] = makeCanvas(size);
    const [roughC, rCtx] = makeCanvas(size);
    const aImg = aCtx.createImageData(size, size);
    const rImg = rCtx.createImageData(size, size);
    const height = new Float32Array(size * size);
    let normalStrength = 3.2;

    for (let y = 0; y < size; y++) {
      const v = y / size;
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const idx = y * size + x;
        const pi = idx * 4;
        let r = 128;
        let g = 128;
        let b = 128;
        let rough = 180;
        let h = 0.5;

        switch (kind) {
          case 'cobble': {
            const cols = 6;
            const rows = 8;
            const rowIdx = Math.floor(v * rows);
            const uShift = (u * cols + (rowIdx % 2) * 0.5) % cols;
            const vShift = v * rows - rowIdx;
            const colIdx = Math.floor(uShift);
            const fu = uShift - colIdx;
            const cellId = hash2d(colIdx, rowIdx, 41);
            const tempId = hash2d(colIdx, rowIdx, 97);
            const n = fbm(u, v, 8, 4, 11);
            const micro = fbm(u, v, 32, 2, 59);
            const edgeX = Math.min(fu, 1 - fu);
            const edgeY = Math.min(vShift, 1 - vShift);
            const chipJitter = (micro - 0.5) * 0.026;
            const mortar = Math.min(edgeX * 1.15, edgeY) + chipJitter;

            if (mortar < 0.092) {
              // Deep crevice AO + winter frost & tucked emerald moss pockets
              const creviceDepth = smoothstep(0.0, 0.092, Math.max(0, mortar));
              const creviceAO = 0.42 + creviceDepth * 0.36;
              const mossNoise = fbm(u, v, 10, 3, 137);
              const frostNoise = fbm(u, v, 12, 3, 163);
              if (mossNoise > 0.57 && frostNoise < 0.62) {
                const m = smoothstep(0.57, 0.78, mossNoise);
                r = (48 + n * 22 - m * 10) * creviceAO;
                g = (84 + n * 30 + m * 14) * creviceAO;
                b = (64 + n * 20) * creviceAO;
                rough = 236;
                h = 0.14 + m * 0.06 + micro * 0.05;
              } else if (frostNoise > 0.46) {
                const snowMix = 0.45 + frostNoise * 0.45;
                const frostShade = 0.72 + creviceDepth * 0.28;
                r = (176 + snowMix * 52) * frostShade;
                g = (186 + snowMix * 50) * frostShade;
                b = (198 + snowMix * 48) * frostShade;
                rough = 218;
                h = 0.13 + frostNoise * 0.09;
              } else {
                r = (56 + n * 24) * creviceAO;
                g = (58 + n * 24) * creviceAO;
                b = (62 + n * 26) * creviceAO;
                rough = 242;
                h = 0.07 + micro * 0.05;
              }
            } else {
              const bevelLin = Math.min(1, (mortar - 0.092) / 0.13);
              const bevel = Math.pow(bevelLin, 0.62);
              // Baked crevice ambient occlusion along beveled stone skirt
              const ao = 0.64 + 0.36 * smoothstep(0.0, 1.0, bevelLin);
              // Subtle warm limestone vs cool basalt stone temperature shift
              const warmCool = (tempId - 0.5) * 2.0; // -1 cool slate .. +1 warm sandstone
              const tone = 84 + cellId * 42 + (n - 0.5) * 26 + (micro - 0.5) * 14;
              r = (tone + 8 + warmCool * 12) * ao;
              g = (tone + 5 + warmCool * 4) * ao;
              b = (tone + 4 - warmCool * 10) * ao;

              // Occasional wind-blown frost dusting on raised stone crowns
              if (n > 0.66 && bevel > 0.62) {
                const s = Math.min(0.75, (n - 0.66) * 2.2);
                r = r * (1 - s) + 232 * s;
                g = g * (1 - s) + 238 * s;
                b = b * (1 - s) + 246 * s;
                rough = 208;
              } else {
                // Worn smooth stone crowns vs rougher chiseled bevel edges
                rough = 118 + (1 - bevel) * 52 + (1 - cellId) * 48 + (micro - 0.5) * 20;
              }
              h = 0.32 + bevel * 0.52 + n * 0.14 + (micro - 0.5) * 0.06;
            }
            normalStrength = 5.4;
            break;
          }
          case 'snow': {
            // Wind-sculpted sastrugi drift ripples + multi-scale crystalline glints
            const driftWarp = fbm(u, v, 4, 4, 21);
            const fineDrift = fbm(u, v, 16, 3, 77);
            const windCoord = (u * 5.0 + v * 3.0) + driftWarp * 2.1;
            const ripple1 = Math.sin(windCoord * Math.PI * 2.0) * 0.5 + 0.5;
            const ripple2 = Math.sin(((u * 9.0 - v * 2.0) + fineDrift * 1.4) * Math.PI * 2.0) * 0.5 + 0.5;
            const driftHeight = driftWarp * 0.52 + ripple1 * 0.30 + ripple2 * 0.10 + fineDrift * 0.08;

            const pinpointGlint = hash2d(x, y, 103) > 0.992 ? 1 : 0;
            const facetGlint = hash2d(x >> 1, y >> 1, 109) > 0.978 ? 1 : 0;
            const troughShade = 1.0 - driftHeight;

            const lum = 224 + (driftHeight - 0.5) * 28 + (fineDrift - 0.5) * 10;
            // Subtle cool winter-sky shadow in drift troughs, warm cream highlight on crests
            r = lum - 3 - troughShade * 12 + pinpointGlint * 32 + facetGlint * 10;
            g = lum + 1 - troughShade * 6 + pinpointGlint * 30 + facetGlint * 10;
            b = lum + 12 + troughShade * 4 + pinpointGlint * 28 + facetGlint * 12;

            if (pinpointGlint) {
              rough = 18;
            } else if (facetGlint) {
              rough = 62;
            } else {
              rough = Math.round(176 + driftWarp * 38 + (1 - ripple1) * 22);
            }
            h = driftHeight;
            normalStrength = 2.4;
            break;
          }
          case 'wood_plank':
          case 'wood_dark': {
            const planks = 5;
            const vPlank = v * planks;
            const pid = Math.floor(vPlank);
            const py = vPlank - pid;
            const edgeDistY = Math.min(py, 1 - py);

            // Staggered plank butt-joint along U
            const jointU = (0.18 + hash2d(pid, 3, 71) * 0.64) % 1;
            let duJoint = Math.abs(u - jointU);
            if (duJoint > 0.5) duJoint = 1 - duJoint;
            const seamY = edgeDistY < 0.032;
            const seamEnd = duJoint < 0.008;
            const plankSeg = u >= jointU ? 1 : 0;
            const tone = hash2d(pid, plankSeg + 1, 55);

            // Deterministic wood knot per plank
            const knotU = (jointU + 0.28 + hash2d(pid, 7, 131) * 0.44) % 1;
            const knotV = 0.28 + hash2d(pid, 9, 139) * 0.44;
            let ku = u - knotU;
            if (ku > 0.5) ku -= 1;
            if (ku < -0.5) ku += 1;
            const kv = (py - knotV) * 0.42;
            const knotDist = Math.hypot(ku * 2.6, kv * 2.6);
            const knotInfluence = Math.exp(-knotDist * knotDist * 26.0);
            const knotCore = smoothstep(0.14, 0.035, knotDist);

            // Nail heads paired on both sides of the butt joint
            let duNail = u - jointU;
            if (duNail > 0.5) duNail -= 1;
            if (duNail < -0.5) duNail += 1;
            const nailOffsetU = Math.abs(Math.abs(duNail) - 0.026);
            const nailDistTop = Math.hypot(nailOffsetU * 5.0, (py - 0.24));
            const nailDistBot = Math.hypot(nailOffsetU * 5.0, (py - 0.76));
            const nailDist = Math.min(nailDistTop, nailDistBot);
            const isNail = nailDist < 0.042;
            const nailRing = smoothstep(0.085, 0.042, nailDist) * (1 - (isNail ? 1 : 0));

            const base = kind === 'wood_dark' ? [66, 44, 32] : [136, 94, 62];

            if (seamY || seamEnd) {
              r = base[0] * 0.26;
              g = base[1] * 0.26;
              b = base[2] * 0.26;
              rough = 242;
              h = 0.04;
            } else if (isNail) {
              const nailDome = Math.max(0, 1 - nailDist / 0.042);
              r = 34 + nailDome * 28;
              g = 36 + nailDome * 28;
              b = 42 + nailDome * 30;
              rough = Math.round(72 + (1 - nailDome) * 45);
              h = 0.34 + nailDome * 0.14;
            } else {
              const warp = fbm(u, v, 4, 3, pid * 7 + 3) * 4.2 + knotInfluence * 3.4;
              const ringGrain = Math.sin((v * 62 + warp) * Math.PI) * 0.5 + 0.5;
              const microFiber = valueNoise(u * 12, v * 128, 128, pid * 13 + 29);
              const grain = ringGrain * 0.72 + microFiber * 0.28;

              // Plank edge bevel & butt-joint AO
              const bevelY = smoothstep(0.032, 0.095, edgeDistY);
              const bevelEnd = smoothstep(0.008, 0.032, duJoint);
              const edgeAO = (0.68 + 0.32 * bevelY) * (0.76 + 0.24 * bevelEnd);
              const nailStain = 1.0 - nailRing * 0.22;

              const f = (0.76 + grain * 0.28 + (tone - 0.5) * 0.22) * edgeAO * nailStain;
              // Darken resinous knot heart
              const knotShade = 1.0 - knotCore * 0.48;
              r = base[0] * f * knotShade;
              g = base[1] * f * (knotShade * 0.96);
              b = base[2] * f * (knotShade * 0.90);

              rough = Math.round(148 + (1 - grain) * 58 - knotCore * 34 + (1 - edgeAO) * 45);
              h = 0.42 + grain * 0.28 + bevelY * 0.16 + bevelEnd * 0.06 - knotCore * 0.12 - nailRing * 0.05;
            }
            normalStrength = 4.2;
            break;
          }
          case 'brick_plaster': {
            const n = fbm(u, v, 6, 4, 33);
            const micro = fbm(u, v, 24, 2, 107);
            // Organic weathered plaster break line over exposed lower brick/stone courses
            const plasterEdge = 0.61 + (n - 0.5) * 0.09 + (micro - 0.5) * 0.03;

            if (v > plasterEdge) {
              const rows = 12;
              const cols = 6;
              const row = Math.floor(v * rows);
              const uShift = (u * cols + (row % 2) * 0.5) % cols;
              const col = Math.floor(uShift);
              const bx = uShift - col;
              const by = v * rows - row;
              const edgeX = Math.min(bx, 1 - bx);
              const edgeY = Math.min(by, 1 - by);
              const mortarDist = Math.min(edgeX * 1.45, edgeY) + (micro - 0.5) * 0.03;

              if (mortarDist > 0.11) {
                const bid = hash2d(col, row, 19);
                const stoneMix = hash2d(col, row, 89) > 0.82;
                const bevel = smoothstep(0.11, 0.22, mortarDist);
                const brickAO = 0.72 + 0.28 * bevel;
                if (stoneMix) {
                  // Occasional warm Anatolian dressed limestone block in masonry
                  const st = 176 + bid * 28 + (n - 0.5) * 18;
                  r = (st + 8) * brickAO;
                  g = (st + 2) * brickAO;
                  b = (st - 12) * brickAO;
                  rough = Math.round(196 + (1 - bevel) * 28);
                } else {
                  // Weathered Turkish terracotta brick
                  r = (138 + bid * 38 + (n - 0.5) * 20) * brickAO;
                  g = (68 + bid * 20 + (n - 0.5) * 14) * brickAO;
                  b = (52 + bid * 16 + (n - 0.5) * 12) * brickAO;
                  rough = Math.round(195 + (1 - bid) * 32);
                }
                h = 0.44 + bevel * 0.34 + n * 0.14 + (micro - 0.5) * 0.06;
              } else {
                // Deep sandy lime mortar with crevice darkening
                const mAO = 0.62 + 0.38 * smoothstep(0.0, 0.11, Math.max(0, mortarDist));
                r = (182 + (micro - 0.5) * 20) * mAO;
                g = (174 + (micro - 0.5) * 18) * mAO;
                b = (160 + (micro - 0.5) * 16) * mAO;
                rough = 236;
                h = 0.16 + micro * 0.08;
              }
            } else {
              // Warm hand-troweled plaster stucco (#F4EFE6-leaning with ochre & damp edge)
              const trowel = Math.sin((u * 5 + v * 3 + n * 2.2) * Math.PI * 2) * 0.5 + 0.5;
              const edgeLip = smoothstep(plasterEdge - 0.05, plasterEdge, v);
              const damp = 1.0 - edgeLip * 0.14;
              r = (236 - n * 20 - (1 - trowel) * 8 + (micro - 0.5) * 8) * damp;
              g = (224 - n * 22 - (1 - trowel) * 8 + (micro - 0.5) * 8) * damp;
              b = (204 - n * 24 - (1 - trowel) * 6 + (micro - 0.5) * 8) * damp;
              rough = Math.round(192 + n * 34 + micro * 16);
              h = 0.54 + n * 0.14 + trowel * 0.07 + micro * 0.05 - edgeLip * 0.12;
            }
            normalStrength = 4.4;
            break;
          }
          case 'brass': {
            // Antique brushed patina with dark oxidized crevice wear
            const patina = fbm(u, v, 6, 4, 61);
            const microBrush = valueNoise(u * 64, v * 12, 64, 67);
            const streak = Math.sin(u * Math.PI * 28 + patina * 2.4) * 0.5 + 0.5;
            const wearCrevice = smoothstep(0.58, 0.82, patina);
            const verdigris = smoothstep(0.76, 0.92, patina) * fbm(u, v, 14, 2, 199);

            const brushed = streak * 0.6 + microBrush * 0.4;
            // Warm antique brass (#D4A259) modulated by brushed luster
            let br = 198 + brushed * 32;
            let bg = 152 + brushed * 26;
            let bb = 78 + brushed * 20;

            // Blend into dark oxidized bronze wear crevices
            br = br * (1 - wearCrevice * 0.62) + 58 * (wearCrevice * 0.62);
            bg = bg * (1 - wearCrevice * 0.62) + 42 * (wearCrevice * 0.62);
            bb = bb * (1 - wearCrevice * 0.62) + 26 * (wearCrevice * 0.62);

            // Faint verdigris patina kiss in deepest crevices
            r = br * (1 - verdigris * 0.45) + 45 * (verdigris * 0.45);
            g = bg * (1 - verdigris * 0.45) + 84 * (verdigris * 0.45);
            b = bb * (1 - verdigris * 0.45) + 71 * (verdigris * 0.45);

            rough = Math.round(44 + (1 - brushed) * 44 + wearCrevice * 105);
            h = 0.54 + brushed * 0.12 - wearCrevice * 0.18;
            normalStrength = 1.9;
            break;
          }
          case 'asphalt': {
            const n = fbm(u, v, 12, 4, 83);
            const speck = hash2d(x, y, 211);
            const base = 44 + n * 26 + (speck > 0.9 ? 18 : 0);
            r = base;
            g = base + 2;
            b = base + 6;
            rough = Math.round(180 + n * 55);
            h = n * 0.5 + speck * 0.3;
            normalStrength = 2.8;
            break;
          }
          case 'ice': {
            // Subsurface teal-blue depth tint + layered skate carve arcs + crisp specular variation
            const depthNoise = fbm(u, v, 4, 4, 91);
            const fractureNoise = fbm(u, v, 12, 3, 127);

            // Layered curved skate-blade carve arcs (periodic in UV)
            const arc1 = Math.abs(Math.sin((u * 3.0 + Math.sin(v * Math.PI * 2.0) * 0.45 + depthNoise * 0.35) * Math.PI));
            const arc2 = Math.abs(Math.sin((v * 4.0 + Math.cos(u * Math.PI * 2.0) * 0.38 - depthNoise * 0.28) * Math.PI));
            const arc3 = Math.abs(Math.sin(((u * 5.0 - v * 3.0) + Math.sin((u + v) * Math.PI * 2.0) * 0.25) * Math.PI));

            const freshCarve = smoothstep(0.032, 0.004, arc1) + smoothstep(0.026, 0.003, arc2) * 0.85;
            const fineScratch = smoothstep(0.018, 0.002, arc3) * 0.65;
            const blade = Math.min(1, freshCarve + fineScratch);
            const subsurfaceFracture = smoothstep(0.54, 0.48, Math.abs(fractureNoise - 0.5)) * 0.25;

            // Rich subsurface winter teal-blue depth base
            const tealR = 112 + depthNoise * 58 + subsurfaceFracture * 40;
            const tealG = 178 + depthNoise * 44 + subsurfaceFracture * 35;
            const tealB = 204 + depthNoise * 36 + subsurfaceFracture * 24;

            // Frosted white skate shave along blade arcs
            r = tealR * (1 - blade * 0.68) + 238 * (blade * 0.68);
            g = tealG * (1 - blade * 0.68) + 246 * (blade * 0.68);
            b = tealB * (1 - blade * 0.68) + 252 * (blade * 0.68);

            // Mirror-slick untouched ice vs rough frosty skate grooves
            const frostPatch = smoothstep(0.68, 0.86, depthNoise) * 42;
            rough = Math.round(16 + depthNoise * 26 + frostPatch + blade * 168);
            h = 0.68 + depthNoise * 0.10 - blade * 0.34;
            normalStrength = 2.3;
            break;
          }
          case 'tent_stripe': {
            const stripe = Math.floor(u * 8) % 2 === 0;
            const weave = fbm(u, v, 16, 2, 131);
            if (stripe) {
              r = 186 - weave * 20;
              g = 56 - weave * 10;
              b = 46 - weave * 10;
            } else {
              r = 238 - weave * 18;
              g = 230 - weave * 18;
              b = 212 - weave * 16;
            }
            rough = Math.round(210 + weave * 28);
            h = 0.5 + weave * 0.16;
            normalStrength = 1.5;
            break;
          }
          case 'felt_green': {
            const n = fbm(u, v, 16, 3, 149);
            r = 38 + n * 16;
            g = 94 + n * 24;
            b = 72 + n * 18;
            rough = Math.round(228 + n * 20);
            h = n * 0.25;
            normalStrength = 1.2;
            break;
          }
          case 'tavla_wood': {
            const n = fbm(u, v, 8, 3, 157);
            const checker = (Math.floor(u * 12) + Math.floor(v * 2)) % 2 === 0;
            if (v < 0.08 || v > 0.92 || Math.abs(u - 0.5) < 0.02) {
              r = 122 + n * 20;
              g = 76 + n * 16;
              b = 44 + n * 10;
            } else {
              const p = checker ? [168, 124, 78] : [92, 52, 34];
              r = p[0] + (n - 0.5) * 20;
              g = p[1] + (n - 0.5) * 16;
              b = p[2] + (n - 0.5) * 12;
            }
            rough = Math.round(115 + n * 40);
            h = 0.5 + n * 0.1;
            normalStrength = 1.4;
            break;
          }
          case 'stone_wall': {
            const row = Math.floor(v * 6);
            const ux = (u * 4 + (row % 2) * 0.5) % 4;
            const vy = (v * 6) % 1;
            const mortar = Math.min(ux % 1, 1 - (ux % 1), vy, 1 - vy) < 0.06;
            const n = fbm(u, v, 8, 4, 173);
            const sid = hash2d(Math.floor(ux), row, 179);
            if (mortar) {
              r = 112;
              g = 114;
              b = 118;
              rough = 235;
              h = 0.12;
            } else {
              const tone = 132 + sid * 36 + (n - 0.5) * 26;
              r = tone + 6;
              g = tone + 2;
              b = tone - 4;
              rough = 195 + sid * 35;
              h = 0.55 + n * 0.3;
            }
            normalStrength = 4.2;
            break;
          }
          case 'bark': {
            const n = fbm(u, v, 8, 4, 193);
            const ridge = Math.sin(u * Math.PI * 16 + n * 4.5) * 0.5 + 0.5;
            r = 72 + ridge * 26;
            g = 52 + ridge * 18;
            b = 38 + ridge * 12;
            rough = 232;
            h = ridge * 0.7 + n * 0.3;
            normalStrength = 5.0;
            break;
          }
          case 'roof_slate': {
            const row = Math.floor(v * 8);
            const ux = (u * 6 + (row % 2) * 0.5) % 6;
            const vy = (v * 8) % 1;
            const sid = hash2d(Math.floor(ux), row, 223);
            const n = fbm(u, v, 10, 3, 227);
            const edge = vy < 0.08;
            if (edge) {
              r = 34;
              g = 40;
              b = 48;
              h = 0.15;
            } else {
              const base = 54 + sid * 26 + (n - 0.5) * 18;
              r = base;
              g = base + 8;
              b = base + 16;
              h = 0.5 + vy * 0.3 + n * 0.15;
            }
            rough = 165 + sid * 40;
            normalStrength = 3.8;
            break;
          }
        }

        aImg.data[pi] = clampByte(r);
        aImg.data[pi + 1] = clampByte(g);
        aImg.data[pi + 2] = clampByte(b);
        aImg.data[pi + 3] = 255;

        const rv = clampByte(rough);
        rImg.data[pi] = rv;
        rImg.data[pi + 1] = rv;
        rImg.data[pi + 2] = rv;
        rImg.data[pi + 3] = 255;

        height[idx] = h;
      }
    }

    aCtx.putImageData(aImg, 0, 0);
    rCtx.putImageData(rImg, 0, 0);
    const normalC = heightToNormal(height, size, normalStrength);

    const set: PBRMaterialSet = {
      map: configureTexture(new THREE.CanvasTexture(albedoC), repeatX, repeatY, true),
      normalMap: configureTexture(new THREE.CanvasTexture(normalC), repeatX, repeatY, false),
      roughnessMap: configureTexture(new THREE.CanvasTexture(roughC), repeatX, repeatY, false),
    };
    set.map.anisotropy = this.maxAnisotropy;
    set.normalMap.anisotropy = this.maxAnisotropy;
    set.roughnessMap.anisotropy = this.maxAnisotropy;

    this.cache.set(key, set);
    return set;
  }

  createMaterial(
    kind: TextureKind,
    repeatX = 1,
    repeatY = 1,
    overrides: THREE.MeshStandardMaterialParameters = {}
  ): THREE.MeshStandardMaterial {
    const set = this.getSet(kind, repeatX, repeatY);
    return new THREE.MeshStandardMaterial({
      map: set.map,
      normalMap: set.normalMap,
      roughnessMap: set.roughnessMap,
      roughness: 1.0,
      metalness: 0.05,
      ...overrides,
    });
  }

  dispose(): void {
    for (const set of this.cache.values()) {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
      set.aoMap?.dispose();
    }
    this.cache.clear();
  }
}

export const PBRTextureFactory = new PBRTextureFactoryImpl();
