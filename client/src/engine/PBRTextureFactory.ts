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
            // Fine mineral aggregate speckle, subtle tire-rubber racing sheen & faint micro-cracks
            const macro = fbm(u, v, 6, 3, 83);
            const med = fbm(u, v, 24, 3, 211);
            const fineSpeck = hash2d(x, y, 217);
            const grit = hash2d(x >> 1, y >> 1, 229);

            // Subtle twin tire-rubber racing lanes running seamlessly along track length (v)
            const laneSway = Math.sin(v * Math.PI * 2.0) * 0.012;
            const dLeft = u - (0.28 + laneSway);
            const dRight = u - (0.72 + laneSway);
            const wearLeft = Math.exp(-(dLeft * dLeft) / 0.0082);
            const wearRight = Math.exp(-(dRight * dRight) / 0.0082);
            const rubberTrack = Math.min(1, wearLeft + wearRight) * (0.78 + 0.22 * macro);

            // Hairline meandering micro-cracks via ridged seamless fbm
            const crackWarp = (fbm(u, v, 8, 2, 233) - 0.5) * 0.045;
            const ridge1 = 1.0 - Math.abs(fbm(u + crackWarp, v + crackWarp * 0.8, 10, 3, 239) * 2.0 - 1.0);
            const ridge2 = 1.0 - Math.abs(fbm(u - crackWarp * 0.7, v + crackWarp, 20, 2, 241) * 2.0 - 1.0);
            const crack = Math.min(
              1,
              smoothstep(0.945, 0.988, ridge1) + smoothstep(0.958, 0.992, ridge2) * 0.55
            );
            const crackSeal = smoothstep(0.89, 0.945, ridge1) * (1.0 - crack) * 0.45;

            // Editorial Craft dark charcoal base (#1C2128 family) with multi-scale stone aggregate
            let base = 36 + macro * 13 + (med - 0.5) * 16;
            const isLightQuartz = fineSpeck > 0.915;
            const isWarmFeldspar = fineSpeck < 0.045;
            const coarseStone = grit > 0.84 ? 10 : grit < 0.14 ? -5 : 0;
            base += coarseStone - rubberTrack * 8.5;

            r = base + (isLightQuartz ? 24 : isWarmFeldspar ? 18 : 0);
            g = base + 2 + (isLightQuartz ? 25 : isWarmFeldspar ? 14 : 0);
            b = base + 7 + (isLightQuartz ? 28 : isWarmFeldspar ? 8 : 0);

            // Darken hairline fissure interiors
            const crackMul = 1.0 - crack * 0.58;
            r *= crackMul;
            g *= crackMul;
            b *= crackMul;

            // Subtle worn-rubber racing sheen vs rougher unpolished aggregate shoulders
            const baseRough = 196 + med * 34 + (isLightQuartz ? -24 : 0);
            rough = baseRough * (1.0 - rubberTrack * 0.42) + 108 * (rubberTrack * 0.42);
            rough = rough * (1.0 - crackSeal * 0.35) + 122 * (crackSeal * 0.35);
            rough = rough * (1.0 - crack) + 244 * crack;

            h = 0.52 + med * 0.24 + (fineSpeck - 0.5) * 0.14 + coarseStone * 0.008 - rubberTrack * 0.05 - crack * 0.28;
            normalStrength = 3.2;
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
            // Woven canvas warp/weft thread grain, subtle stitch seams & gentle fabric fold shading
            const stripeCount = 8;
            const su = u * stripeCount;
            const stripeIdx = Math.floor(su);
            const sf = su - stripeIdx;
            const isCrimson = stripeIdx % 2 === 0;
            const seamDist = Math.min(sf, 1 - sf);

            // Organic cotton-canvas slub + subtle vertical drape folds
            const canvasSlub = fbm(u, v, 16, 2, 131);
            const macroFold = Math.sin((u * 4.0 + canvasSlub * 0.18) * Math.PI * 2.0) * 0.5 + 0.5;
            const catenaryFold = Math.sin((v * 2.0 + Math.sin(u * Math.PI * 4.0) * 0.14) * Math.PI * 2.0) * 0.5 + 0.5;
            const foldShade = 0.88 + macroFold * 0.13 + catenaryFold * 0.06;

            // Crisp periodic warp & weft woven threads scaled gently to avoid moire at 256px
            const threadFreq = size >= 512 ? 96 : 64;
            const warpPhase = Math.sin(u * threadFreq * Math.PI * 2.0);
            const weftPhase = Math.sin(v * threadFreq * Math.PI * 2.0);
            const cellParity = ((Math.floor(u * threadFreq) + Math.floor(v * threadFreq)) & 1) === 0;
            const warpVal = warpPhase * 0.5 + 0.5;
            const weftVal = weftPhase * 0.5 + 0.5;
            const weaveThread = cellParity ? warpVal * 0.72 + weftVal * 0.28 : weftVal * 0.72 + warpVal * 0.28;

            // Subtle double-needle topstitching flanking each sewn panel seam
            const seamCrease = smoothstep(0.022, 0.0, seamDist);
            const seamPucker = Math.sin(v * 34.0 * Math.PI * 2.0) * 0.04 * smoothstep(0.09, 0.0, seamDist);
            const onStitchLine1 = Math.abs(seamDist - 0.036) < 0.0085;
            const onStitchLine2 = Math.abs(seamDist - 0.058) < 0.0075;
            const stitchDash = (v * 52.0) % 1.0 < 0.56;
            const isStitch = (onStitchLine1 || onStitchLine2) && stitchDash;

            if (isCrimson) {
              // Heritage crimson (#C24136) woven canvas
              r = (188 - canvasSlub * 20 + (weaveThread - 0.5) * 18) * foldShade;
              g = (62 - canvasSlub * 10 + (weaveThread - 0.5) * 8) * foldShade;
              b = (50 - canvasSlub * 10 + (weaveThread - 0.5) * 7) * foldShade;
            } else {
              // Warm linen cream (#F4EFE6) woven canvas
              r = (238 - canvasSlub * 18 + (weaveThread - 0.5) * 14) * foldShade;
              g = (228 - canvasSlub * 18 + (weaveThread - 0.5) * 14) * foldShade;
              b = (210 - canvasSlub * 16 + (weaveThread - 0.5) * 12) * foldShade;
            }

            if (seamCrease > 0.001) {
              const seamAO = 1.0 - seamCrease * 0.34;
              r *= seamAO;
              g *= seamAO;
              b *= seamAO;
            }

            if (isStitch) {
              if (isCrimson) {
                r = 232;
                g = 216;
                b = 186;
              } else {
                r = 128;
                g = 98;
                b = 72;
              }
            }

            rough = 206 + (1 - weaveThread) * 26 + canvasSlub * 14 + seamCrease * 16 - (isStitch ? 24 : 0);
            h =
              0.48 +
              weaveThread * 0.16 +
              macroFold * 0.14 +
              catenaryFold * 0.06 +
              seamPucker -
              seamCrease * 0.18 +
              (isStitch ? 0.08 : 0);
            normalStrength = 2.2;
            break;
          }
          case 'felt_green': {
            // Plush baize wool micro-nap texture with warm vignette depth (#2D5447 family)
            const macro = fbm(u, v, 6, 3, 149);
            const medNap = fbm(u, v, 18, 2, 151);
            const brushed = valueNoise((u + v) * 64, v * 32, 32, 157);
            const fuzz = hash2d(x, y, 163);
            const microFiber = (fuzz - 0.5) * 0.18 + (brushed - 0.5) * 0.28 + (medNap - 0.5) * 0.24;

            // Gentle warm vignette darkening toward borders for plush pool-table depth
            const dx = (u - 0.5) * 2.0;
            const dy = (v - 0.5) * 2.0;
            const vigDist = Math.min(1.0, Math.hypot(dx, dy) * 0.78);
            const vignette = 1.0 - vigDist * vigDist * 0.34;
            const warmLift = (1.0 - vigDist * 0.85) * 0.08;

            // Mid-luminous baize so both untinted & color-tinted materials stay rich and velvety
            r = (76 + macro * 20 + microFiber * 24 + warmLift * 46) * vignette;
            g = (152 + macro * 28 + microFiber * 32 + warmLift * 28) * vignette;
            b = (120 + macro * 22 + microFiber * 26 - warmLift * 8) * vignette;

            rough = 224 + medNap * 18 + (fuzz > 0.7 ? 10 : 0) - brushed * 12;
            h = 0.48 + brushed * 0.16 + fuzz * 0.10 + macro * 0.10;
            normalStrength = 1.7;
            break;
          }
          case 'tavla_wood': {
            // Authentic Turkish walnut & maple geometric star-and-diamond marquetry border detail
            const n = fbm(u, v, 8, 3, 157);
            const grain = Math.sin((v * 54 + n * 3.8) * Math.PI) * 0.5 + 0.5;
            const microGrain = valueNoise(u * 64, v * 10, 64, 167);
            const woodTone = 0.88 + grain * 0.14 + (microGrain - 0.5) * 0.08;

            // Helper coordinates for outer molding, marquetry border band, and center hinge
            const edgeU = Math.min(u, 1 - u);
            const edgeV = Math.min(v, 1 - v);
            const centerBar = Math.abs(u - 0.5);

            const inOuterWalnut = edgeU < 0.032 || edgeV < 0.052;
            const inBorderBand =
              !inOuterWalnut && (edgeU < 0.072 || edgeV < 0.118 || centerBar < 0.038);
            const inBorderRule =
              !inOuterWalnut &&
              !inBorderBand &&
              (edgeU < 0.079 || edgeV < 0.128 || centerBar < 0.044);

            if (inOuterWalnut) {
              // Deep oiled Anatolian walnut rim with warm brass corner kiss
              r = 66 * woodTone + n * 10;
              g = 38 * woodTone + n * 6;
              b = 24 * woodTone + n * 4;
              rough = 92 + grain * 24;
              h = 0.72 + grain * 0.06;
            } else if (inBorderBand) {
              // Repeating Turkish 8-point star-and-diamond marquetry inlay strip
              let t = 0;
              let s = 0;
              if (edgeV < 0.118 && edgeU >= 0.072 && centerBar >= 0.038) {
                t = u * 24.0;
                s = (edgeV - 0.052) / (0.118 - 0.052);
              } else {
                t = v * 16.0;
                s = centerBar < 0.038 ? (u - 0.462) / 0.076 : (edgeU - 0.032) / (0.072 - 0.032);
              }
              const fx = (t - Math.floor(t)) - 0.5;
              const fy = Math.max(0, Math.min(1, s)) - 0.5;
              const ax = Math.abs(fx);
              const ay = Math.abs(fy);

              // 8-point star = intersection/union of square & rotated diamond
              const diamond = ax + ay;
              const square = Math.max(ax, ay);
              const outerStar = Math.min(diamond, square * 1.38);

              // Side triangles framing each star repeat
              if (outerStar < 0.17) {
                // Warm antique maple/sedef star heart
                r = 232 - n * 14;
                g = 204 - n * 14;
                b = 152 - n * 12;
                h = 0.64;
              } else if (outerStar < 0.23) {
                // Antique brass/gold (#D4A259) star trim veneer
                r = 212 - n * 16;
                g = 162 - n * 14;
                b = 89 - n * 10;
                h = 0.65;
              } else if (diamond < 0.44) {
                // Rich dark ebony/walnut diamond ring
                r = 46 + n * 12;
                g = 28 + n * 8;
                b = 18 + n * 6;
                h = 0.60;
              } else if (square < 0.47) {
                // Honey walnut background fill
                r = 148 + n * 18;
                g = 102 + n * 14;
                b = 58 + n * 10;
                h = 0.61;
              } else {
                // Crisp maple pinstripe separator
                r = 218 - n * 12;
                g = 184 - n * 12;
                b = 128 - n * 10;
                h = 0.63;
              }

              // Brass hinge rivets down the central spine
              if (centerBar < 0.038) {
                const pin1 = Math.hypot((u - 0.5) * 1.9, v - 0.24);
                const pin2 = Math.hypot((u - 0.5) * 1.9, v - 0.76);
                if (pin1 < 0.014 || pin2 < 0.014) {
                  r = 224;
                  g = 178;
                  b = 98;
                  h = 0.74;
                  rough = 48;
                } else {
                  rough = 86 + n * 24;
                }
              } else {
                rough = 84 + n * 24;
              }
            } else if (inBorderRule) {
              // Fine inlaid maple & ebony pinstripe separating border from board well
              const ruleBrass = edgeU > 0.075 && edgeV > 0.122 && centerBar > 0.041;
              if (ruleBrass) {
                r = 212;
                g = 162;
                b = 89;
                rough = 62;
                h = 0.58;
              } else {
                r = 38;
                g = 24;
                b = 16;
                rough = 105;
                h = 0.52;
              }
            } else {
              // Inner tavla playing field: 12 alternating walnut & maple triangular points per side
              const halfU = u < 0.5 ? (u - 0.079) / (0.456 - 0.079) : (u - 0.544) / (0.921 - 0.544);
              const qIdx = Math.floor(Math.max(0, Math.min(5.999, halfU * 6.0)));
              const qf = Math.max(0, Math.min(1, halfU * 6.0 - qIdx));
              const tipX = Math.abs(qf - 0.5) * 2.0; // 0 at point center, 1 at base corners
              const normV = (v - 0.128) / (0.872 - 0.128);
              const distFromEdge = Math.min(normV, 1.0 - normV); // 0 at border, 0.5 at center
              const isTop = normV < 0.5;
              const pointLen = 0.415;
              const pointHalfW = Math.max(0, 1.0 - distFromEdge / pointLen);
              const isInsidePoint = distFromEdge < pointLen && tipX < pointHalfW;
              const isPointOutline =
                distFromEdge < pointLen && Math.abs(tipX - pointHalfW) < 0.055;

              const isLightPoint = (qIdx + (isTop ? 0 : 1)) % 2 === 0;

              if (isPointOutline) {
                r = 42;
                g = 26;
                b = 16;
                rough = 104;
                h = 0.46;
              } else if (isInsidePoint) {
                // Subtle inlaid diamond accent pip near triangle base
                const pipDist = Math.abs(tipX) * 0.9 + Math.abs(distFromEdge - 0.095) * 10.0;
                if (pipDist < 0.28) {
                  r = 216;
                  g = 172;
                  b = 98;
                  rough = 64;
                  h = 0.52;
                } else if (isLightPoint) {
                  r = 214 * woodTone + (n - 0.5) * 14;
                  g = 174 * woodTone + (n - 0.5) * 12;
                  b = 120 * woodTone + (n - 0.5) * 10;
                  rough = 76 + grain * 22;
                  h = 0.49 + grain * 0.04;
                } else {
                  r = 78 * woodTone + (n - 0.5) * 12;
                  g = 44 * woodTone + (n - 0.5) * 8;
                  b = 28 * woodTone + (n - 0.5) * 6;
                  rough = 80 + grain * 24;
                  h = 0.49 + grain * 0.04;
                }
              } else {
                // Warm golden-birch lacquered playing well base
                r = 176 * woodTone + (n - 0.5) * 16;
                g = 132 * woodTone + (n - 0.5) * 14;
                b = 86 * woodTone + (n - 0.5) * 10;
                rough = 74 + grain * 24;
                h = 0.45 + grain * 0.04;
              }
            }
            normalStrength = 2.1;
            break;
          }
          case 'stone_wall': {
            // Dressed ashlar stone blocks with chiseled edge bevels, mortar recesses & baked crevice AO
            const rows = 6;
            const cols = 4;
            const row = Math.floor(v * rows);
            const ux = (u * cols + (row % 2) * 0.5) % cols;
            const vy = v * rows - row;
            const col = Math.floor(ux);
            const fx = ux - col;
            const n = fbm(u, v, 8, 4, 173);
            const micro = fbm(u, v, 28, 2, 181);
            const sid = hash2d(col, row, 179);
            const tempId = hash2d(col, row, 191);

            const chipJitter = (micro - 0.5) * 0.022;
            const edgeX = Math.min(fx, 1 - fx) * 1.35;
            const edgeY = Math.min(vy, 1 - vy);
            const jointDist = Math.min(edgeX, edgeY) + chipJitter;

            if (jointDist < 0.068) {
              // Deep recessed mortar joint with baked crevice AO & optional winter frost shelf
              const depth = smoothstep(0.0, 0.068, Math.max(0, jointDist));
              const mAO = 0.44 + depth * 0.36;
              const frostNoise = fbm(u, v, 14, 2, 197);
              if (vy < 0.072 && frostNoise > 0.52) {
                const fMix = smoothstep(0.52, 0.78, frostNoise) * 0.65;
                r = (114 + fMix * 112) * (0.68 + depth * 0.32);
                g = (116 + fMix * 114) * (0.68 + depth * 0.32);
                b = (120 + fMix * 116) * (0.68 + depth * 0.32);
                rough = 228;
                h = 0.14 + fMix * 0.06;
              } else {
                r = (108 + (micro - 0.5) * 22) * mAO;
                g = (106 + (micro - 0.5) * 20) * mAO;
                b = (102 + (micro - 0.5) * 18) * mAO;
                rough = 244;
                h = 0.09 + micro * 0.05;
              }
            } else {
              // Chiseled edge bevel framing dressed ashlar face
              const bevelLin = Math.min(1, (jointDist - 0.068) / 0.088);
              const bevel = Math.pow(bevelLin, 0.65);
              // Baked crevice AO wrapping around block perimeter + subtle overhang shadow
              const topShadow = smoothstep(0.0, 0.22, vy);
              const perimAO = 0.64 + 0.36 * smoothstep(0.0, 1.0, bevelLin);
              const ao = perimAO * (0.86 + 0.14 * topShadow);

              // Subtle hand-chisel diagonal tooling marks on dressed ashlar faces
              const chisel =
                Math.sin((u * 46.0 + v * 46.0 + sid * 12.0) * Math.PI * 2.0) * 0.5 + 0.5;
              const draftedMargin = smoothstep(0.088, 0.02, bevelLin);
              const tooling = (chisel - 0.5) * (0.045 + draftedMargin * 0.055);

              // Subtle warm limestone vs cool slate ashlar variance
              const warmCool = (tempId - 0.5) * 2.0;
              const tone = 126 + sid * 36 + (n - 0.5) * 24 + (micro - 0.5) * 12 + tooling * 95;
              r = (tone + 8 + warmCool * 11) * ao;
              g = (tone + 4 + warmCool * 4) * ao;
              b = (tone - 2 - warmCool * 8) * ao;

              // Light rime frost catching upper stone edge
              if (vy > 0.84 && n > 0.6) {
                const frost = Math.min(0.45, (n - 0.6) * 1.4) * smoothstep(0.84, 0.94, vy);
                r = r * (1 - frost) + 228 * frost;
                g = g * (1 - frost) + 232 * frost;
                b = b * (1 - frost) + 238 * frost;
              }

              rough = 172 + (1 - bevel) * 44 + (1 - sid) * 26 + (micro - 0.5) * 18;
              h = 0.34 + bevel * 0.44 + n * 0.12 + tooling * 0.18 + (micro - 0.5) * 0.05;
            }
            normalStrength = 5.2;
            break;
          }
          case 'bark': {
            // Deep furrowed winter pine bark ridges with subtle frosted lichen highlights
            const warp = fbm(u, v, 6, 4, 193);
            const fine = fbm(u, v, 24, 2, 199);
            // Interlocking organic pine bark plates curving down the trunk
            const ridgeWave1 = Math.sin((u * 14.0 + warp * 2.2) * Math.PI * 2.0) * 0.5 + 0.5;
            const ridgeWave2 = Math.sin((u * 28.0 - warp * 1.6 + v * 4.0) * Math.PI * 2.0) * 0.5 + 0.5;
            const crossBreak = smoothstep(0.28, 0.72, valueNoise(u * 12, v * 24, 12, 205));
            const rawRidge = ridgeWave1 * 0.68 + ridgeWave2 * 0.32;
            const furrowMask = smoothstep(0.16, 0.62, rawRidge) * (0.72 + 0.28 * crossBreak);

            // Crevice AO deep in fissures vs warm russet flaky pine plates
            const creviceAO = 0.36 + 0.64 * furrowMask;
            const barkPlate = furrowMask * 0.78 + fine * 0.22;
            let br = (42 + barkPlate * 68 + (warp - 0.5) * 20) * creviceAO;
            let bg = (30 + barkPlate * 46 + (warp - 0.5) * 14) * creviceAO;
            let bb = (23 + barkPlate * 32 + (warp - 0.5) * 10) * creviceAO;

            // Subtle winter sage-emerald crustose lichen patches on mid-flanks
            const lichenNoise = fbm(u, v, 12, 3, 211);
            const lichenMask =
              smoothstep(0.61, 0.80, lichenNoise) *
              smoothstep(0.28, 0.72, furrowMask) *
              0.52;
            br = br * (1 - lichenMask) + 114 * lichenMask;
            bg = bg * (1 - lichenMask) + 138 * lichenMask;
            bb = bb * (1 - lichenMask) + 122 * lichenMask;

            // Delicate frosted rime highlight kissing prominent bark ridge crests
            const frostMask =
              smoothstep(0.74, 0.94, ridgeWave1) *
              smoothstep(0.54, 0.78, fine) *
              0.44;
            r = br * (1 - frostMask) + 224 * frostMask;
            g = bg * (1 - frostMask) + 232 * frostMask;
            b = bb * (1 - frostMask) + 238 * frostMask;

            rough = 228 + (1 - furrowMask) * 18 - frostMask * 32 + (fine - 0.5) * 14;
            h = furrowMask * 0.72 + fine * 0.18 + (crossBreak - 0.5) * 0.10;
            normalStrength = 5.8;
            break;
          }
          case 'roof_slate': {
            // Overlapping scalloped winter slate shingles with frosty edge dusting & crisp step normals
            const rows = 8;
            const cols = 6;
            const micro = fbm(u, v, 24, 2, 229);
            const row = Math.floor(v * rows);
            const fy = v * rows - row;
            const rowPrev = (row - 1 + rows) % rows;

            // Upper overlapping row coordinates (staggered half-width)
            const uxPrev = (u * cols + (rowPrev % 2) * 0.5) % cols;
            const colPrev = Math.floor(uxPrev);
            const fxPrev = uxPrev - colPrev;
            const lipPrev =
              0.24 * Math.sin(Math.max(0, Math.min(1, fxPrev)) * Math.PI) + (micro - 0.5) * 0.018;

            // Current row coordinates
            const uxCur = (u * cols + (row % 2) * 0.5) % cols;
            const colCur = Math.floor(uxCur);
            const fxCur = uxCur - colCur;
            const lipCur =
              0.24 * Math.sin(Math.max(0, Math.min(1, fxCur)) * Math.PI) + (micro - 0.5) * 0.018;

            let activeRow = row;
            let activeCol = colCur;
            let localFx = fxCur;
            let distToLip = 1.0 - fy + lipCur;
            let underShadow = 1.0;

            if (fy < lipPrev) {
              // Pixel lies on the scalloped rounded tongue overhanging from the row above
              activeRow = rowPrev;
              activeCol = colPrev;
              localFx = fxPrev;
              distToLip = lipPrev - fy;
              underShadow = 1.0;
            } else {
              // Shaded step-recess crevice shadow directly beneath the upper scalloped lip
              underShadow = 0.48 + 0.52 * smoothstep(0.0, 0.19, fy - lipPrev);
              distToLip = (1.0 - fy) + lipCur;
            }

            const sid = hash2d(activeCol, activeRow, 223);
            const tempId = hash2d(activeCol, activeRow, 233);
            const n = fbm(u, v, 10, 3, 227);
            // Layered slate cleavage micro-striations
            const cleavage =
              Math.sin((u * 18.0 + v * 34.0 + sid * 7.0 + n * 1.4) * Math.PI * 2.0) * 0.5 + 0.5;

            const sideEdge = Math.min(localFx, 1 - localFx);
            const sideAO = 0.62 + 0.38 * smoothstep(0.0, 0.075, sideEdge);
            const lipCreaseAO = 0.72 + 0.28 * smoothstep(0.0, 0.045, distToLip);
            const totalAO = underShadow * sideAO * lipCreaseAO;

            // Cool slate charcoal palette (#1C2128 lifted for lighting with faint blue/plum nuance)
            const tone = 54 + sid * 26 + (n - 0.5) * 18 + (cleavage - 0.5) * 8;
            const coolWarm = (tempId - 0.5) * 10;
            let sr = (tone + 2 + coolWarm * 0.6) * totalAO;
            let sg = (tone + 8 + coolWarm * 0.2) * totalAO;
            let sb = (tone + 18 - coolWarm * 0.5) * totalAO;

            // Frosty winter edge dusting hugging scalloped bottom rims & tucked under overlaps
            const frostEdge = smoothstep(0.14, 0.0, distToLip) * smoothstep(0.32, 0.72, n);
            const frostShelf =
              fy >= lipPrev
                ? smoothstep(0.11, 0.0, fy - lipPrev) * smoothstep(0.38, 0.78, n) * 0.68
                : 0.0;
            const frostMask = Math.min(0.82, frostEdge * 0.78 + frostShelf);

            r = sr * (1 - frostMask) + 230 * frostMask;
            g = sg * (1 - frostMask) + 234 * frostMask;
            b = sb * (1 - frostMask) + 242 * frostMask;

            rough = (156 + sid * 42 + (1 - cleavage) * 16) * (1 - frostMask) + 224 * frostMask;
            // Proud step ramp sloping down-to-lip for razor-crisp overlapping scalloped normals
            const normSlope = Math.max(0, Math.min(1, 1.0 - distToLip / 1.15));
            const bevelLip = smoothstep(0.0, 0.055, distToLip);
            const seamCut = smoothstep(0.0, 0.04, sideEdge);
            h = (0.38 + normSlope * 0.44 + n * 0.08 + cleavage * 0.04) * (0.65 + 0.35 * seamCut) * (0.72 + 0.28 * bevelLip);
            normalStrength = 5.2;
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
