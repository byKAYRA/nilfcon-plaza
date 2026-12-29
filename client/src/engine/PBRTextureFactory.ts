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

function heightToNormal(height: Float32Array, size: number, strength: number): HTMLCanvasElement {
  const [canvas, ctx] = makeCanvas(size);
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    const ym = (y - 1 + size) % size;
    const yp = (y + 1) % size;
    for (let x = 0; x < size; x++) {
      const xm = (x - 1 + size) % size;
      const xp = (x + 1) % size;
      const dx = (height[y * size + xp] - height[y * size + xm]) * strength;
      const dy = (height[yp * size + x] - height[ym * size + x]) * strength;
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

  setMaxAnisotropy(val: number): void {
    this.maxAnisotropy = Math.max(1, Math.min(16, val));
    for (const set of this.cache.values()) {
      set.map.anisotropy = this.maxAnisotropy;
      set.normalMap.anisotropy = this.maxAnisotropy;
      set.roughnessMap.anisotropy = this.maxAnisotropy;
    }
  }

  getSet(kind: TextureKind, repeatX = 1, repeatY = 1, size = 256): PBRMaterialSet {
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
            const fu = uShift - Math.floor(uShift);
            const cellId = hash2d(Math.floor(uShift), rowIdx, 41);
            const edgeX = Math.min(fu, 1 - fu);
            const edgeY = Math.min(vShift, 1 - vShift);
            const mortar = Math.min(edgeX * 1.15, edgeY);
            const n = fbm(u, v, 8, 4, 11);
            if (mortar < 0.09) {
              // Snowy frost mortar
              const snowMix = 0.55 + n * 0.35;
              r = 185 + snowMix * 45;
              g = 192 + snowMix * 45;
              b = 200 + snowMix * 45;
              rough = 225;
              h = 0.12 + n * 0.08;
            } else {
              const bevel = Math.min(1, (mortar - 0.09) / 0.14);
              const tone = 88 + cellId * 38 + (n - 0.5) * 28;
              r = tone + 8;
              g = tone + 5;
              b = tone + 3;
              // Occasional dusting of snow on stone tops
              if (n > 0.67 && bevel > 0.6) {
                const s = (n - 0.67) * 2.1;
                r = r * (1 - s) + 230 * s;
                g = g * (1 - s) + 236 * s;
                b = b * (1 - s) + 244 * s;
                rough = 210;
              } else {
                rough = 140 + (1 - cellId) * 65;
              }
              h = 0.35 + bevel * 0.45 + n * 0.2;
            }
            normalStrength = 4.6;
            break;
          }
          case 'snow': {
            const n1 = fbm(u, v, 4, 4, 21);
            const n2 = fbm(u, v, 16, 2, 77);
            const sparkle = hash2d(x, y, 103) > 0.996 ? 1 : 0;
            const lum = 226 + (n1 - 0.5) * 24 + (n2 - 0.5) * 12;
            r = Math.min(255, lum - 4 + sparkle * 30);
            g = Math.min(255, lum + sparkle * 30);
            b = Math.min(255, lum + 11 + sparkle * 30);
            rough = sparkle ? 25 : Math.round(180 + n1 * 45);
            h = n1 * 0.75 + n2 * 0.25;
            normalStrength = 1.8;
            break;
          }
          case 'wood_plank':
          case 'wood_dark': {
            const planks = 5;
            const py = (v * planks) % 1;
            const pid = Math.floor(v * planks);
            const seam = py < 0.04 || py > 0.96;
            const grain = Math.sin((v * 58 + fbm(u, v, 4, 3, pid * 7 + 3) * 4.5) * Math.PI) * 0.5 + 0.5;
            const tone = hash2d(pid, 1, 55);
            const base = kind === 'wood_dark' ? [68, 46, 34] : [138, 96, 64];
            if (seam) {
              r = base[0] * 0.35;
              g = base[1] * 0.35;
              b = base[2] * 0.35;
              rough = 235;
              h = 0.05;
            } else {
              const f = 0.78 + grain * 0.28 + (tone - 0.5) * 0.2;
              r = base[0] * f;
              g = base[1] * f;
              b = base[2] * f;
              rough = Math.round(160 + (1 - grain) * 55);
              h = 0.45 + grain * 0.35 + tone * 0.1;
            }
            normalStrength = 3.5;
            break;
          }
          case 'brick_plaster': {
            const n = fbm(u, v, 6, 4, 33);
            const brickBand = Math.abs(Math.sin(v * Math.PI * 10));
            const row = Math.floor(v * 10);
            const col = Math.floor((u * 6 + (row % 2) * 0.5) % 6);
            const bx = ((u * 6 + (row % 2) * 0.5) % 1);
            const isBrick = v > 0.65 && brickBand > 0.16 && bx > 0.05 && bx < 0.95;
            if (isBrick) {
              const bid = hash2d(col, row, 19);
              r = 135 + bid * 35 + (n - 0.5) * 18;
              g = 72 + bid * 18 + (n - 0.5) * 12;
              b = 58 + bid * 16 + (n - 0.5) * 12;
              rough = 205;
              h = 0.65 + n * 0.2;
            } else if (v > 0.65) {
              r = 192;
              g = 186;
              b = 176;
              rough = 225;
              h = 0.3;
            } else {
              r = 225 - n * 24;
              g = 212 - n * 24;
              b = 190 - n * 22;
              rough = 200 + n * 30;
              h = 0.4 + n * 0.18;
            }
            normalStrength = 3.4;
            break;
          }
          case 'brass': {
            const brush = fbm(u, v, 12, 3, 61);
            const streak = Math.sin(u * Math.PI * 24 + brush * 2.5) * 0.5 + 0.5;
            r = 202 + streak * 26;
            g = 158 + streak * 22;
            b = 82 + streak * 18;
            rough = Math.round(62 + (1 - streak) * 58);
            h = 0.5 + streak * 0.12;
            normalStrength = 1.4;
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
            const n = fbm(u, v, 4, 4, 91);
            const scratch1 = Math.abs(Math.sin((u * 3 + v * 7 + n * 0.4) * Math.PI));
            const scratch2 = Math.abs(Math.sin((u * 9 - v * 2 + n * 0.3) * Math.PI));
            const blade = (scratch1 < 0.035 || scratch2 < 0.025) ? 1 : 0;
            r = 166 + n * 34 + blade * 42;
            g = 208 + n * 26 + blade * 28;
            b = 228 + n * 20 + blade * 16;
            rough = blade ? 165 : Math.round(28 + n * 44);
            h = blade ? 0.25 : 0.65 + n * 0.12;
            normalStrength = 1.7;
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

        aImg.data[pi] = Math.max(0, Math.min(255, Math.round(r)));
        aImg.data[pi + 1] = Math.max(0, Math.min(255, Math.round(g)));
        aImg.data[pi + 2] = Math.max(0, Math.min(255, Math.round(b)));
        aImg.data[pi + 3] = 255;

        const rv = Math.max(0, Math.min(255, Math.round(rough)));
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
