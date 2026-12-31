import * as THREE from 'three';
import { VENUES, type VenueId } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

export const GOKART_TRACK_CENTER = {
  x: VENUES.gokart.center.x,
  y: VENUES.gokart.center.y,
  z: VENUES.gokart.center.z,
} as const;

export const BOXING_RING_ROTATION_Y = Math.PI / 4;
export const BOXING_BAG_FRAME_LOCAL = { x: 6.2, z: 2.0 } as const;
export const BOXING_BAG_HANG_OFFSET_X = -0.35;
export const BOXING_BAG_CENTER_Y = 1.85;

/**
 * Authoritative world position of the Boxing Ring heavy punching bag center.
 * Shared so VenueArchitectures and BoxingController always reference the exact same spot.
 */
export function getBoxingHeavyBagPosition(): THREE.Vector3 {
  const c = VENUES.boxing.center;
  const w = localToWorld(
    c.x,
    c.z,
    BOXING_RING_ROTATION_Y,
    BOXING_BAG_FRAME_LOCAL.x + BOXING_BAG_HANG_OFFSET_X,
    BOXING_BAG_FRAME_LOCAL.z
  );
  return new THREE.Vector3(w.x, BOXING_BAG_CENTER_Y, w.z);
}

/**
 * Closed-loop centerline points for the extended iconic F1-style NilfCon Karting GP circuit (~505m lap).
 * Flat at y = 0, centered around (-88, 0, 72) in the south/southwest outer zone
 * (zero overlap with Kahvehane, Arcade, or central plaza buildings).
 *
 * Features:
 * - Long main start/finish straight along z = 38 (heading +X East)
 * - Turn 1 heavy braking hairpin (NE corner)
 * - Sweeping high-speed S-curves / Esses (East-Mid)
 * - Fast back straight along z = 148 (South edge)
 * - Technical chicane complex & sweeping final bends (West side)
 */
export function getGoKartTrackPoints(segments = 64): THREE.Vector3[] {
  const cx = GOKART_TRACK_CENTER.x;
  const cz = GOKART_TRACK_CENTER.z;

  const controlOffsets: readonly [number, number][] = [
    [0, -34],      // Start/Finish straight center (z = 38, heading +X East)
    [24, -34],     // Main straight east
    [48, -34],     // T1 braking zone
    [58, -22],     // T1 hairpin entry
    [54, -4],      // T1 hairpin exit
    [34, 4],       // T2 Esses entry
    [24, 19],      // T3 Esses left apex
    [46, 33],      // T4 Esses right apex
    [60, 50],      // T5 fast sweeper
    [52, 69],      // T6 onto fast back straight
    [26, 76],      // Back straight east
    [-4, 76],      // Back straight mid
    [-34, 76],     // Back straight west
    [-58, 67],     // T7 braking into west chicane
    [-66, 47],     // T8 chicane outer left
    [-40, 31],     // T9 technical chicane inner apex
    [-63, 13],     // T10 chicane exit left
    [-66, -12],    // T11 fast sweeping left
    [-54, -28],    // T12 final corner onto main straight
    [-36, -34],    // Main straight entry
    [-18, -34],    // Main straight west half
  ];

  const ctrl = controlOffsets.map(([dx, dz]) => new THREE.Vector3(cx + dx, 0, cz + dz));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 0.5);

  // Sample densely, apply 6 gentle Laplacian smoothing passes so even the tightest
  // apex radius stays >= 6.5m (zero inner-edge asphalt fold for 10.2m track width!).
  const sampleCount = 224;
  let dense = curve.getSpacedPoints(sampleCount).slice(0, sampleCount);
  for (let pass = 0; pass < 6; pass++) {
    dense = dense.map((p, i) => {
      const prev = dense[(i - 1 + sampleCount) % sampleCount];
      const next = dense[(i + 1) % sampleCount];
      return new THREE.Vector3(
        prev.x * 0.25 + p.x * 0.5 + next.x * 0.25,
        0,
        prev.z * 0.25 + p.z * 0.5 + next.z * 0.25
      );
    });
  }

  if (segments === sampleCount) {
    return dense;
  }

  const out: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const f = (i / segments) * sampleCount;
    const i0 = Math.floor(f) % sampleCount;
    const i1 = (i0 + 1) % sampleCount;
    const t = f - Math.floor(f);
    out.push(new THREE.Vector3().lerpVectors(dense[i0], dense[i1], t));
  }
  return out;
}

export interface VenueTrigger {
  id: VenueId;
  name: string;
  shortName: string;
  label: string;
  position: THREE.Vector3;
  radius: number;
  color: string;
  parkedKartPositions?: THREE.Vector3[];
}

export interface WorldAnchor {
  id: string;
  label: string;
  position: THREE.Vector3;
  kind: string;
}

interface SignOptions {
  bg?: string;
  bgBottom?: string;
  border?: string;
  titleColor?: string;
  subtitleColor?: string;
  width?: number;
  height?: number;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  origin: THREE.Vector3;
  phase: number;
  speed: number;
  driftX: number;
  driftZ: number;
  maxRise: number;
  baseScale: number;
}

interface AnimatedBanner {
  mesh: THREE.Mesh;
  baseRotY: number;
  phase: number;
}

interface MovingSpotRig {
  head: THREE.Group;
  light: THREE.SpotLight;
  beam: THREE.Mesh;
  beamMat: THREE.MeshBasicMaterial;
  baseColor: THREE.Color;
  phase: number;
  homeTargetX: number;
}

function localToWorld(
  originX: number,
  originZ: number,
  rotY: number,
  lx: number,
  lz: number
): { x: number; z: number } {
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  return {
    x: originX + lx * cos + lz * sin,
    z: originZ - lx * sin + lz * cos,
  };
}

function addLocalWallBox(
  collision: SpatialCollision | undefined,
  id: string,
  originX: number,
  originZ: number,
  rotY: number,
  minLX: number,
  maxLX: number,
  minLZ: number,
  maxLZ: number,
  maxY: number
): void {
  if (!collision) return;
  const p1 = localToWorld(originX, originZ, rotY, minLX, minLZ);
  const p2 = localToWorld(originX, originZ, rotY, maxLX, maxLZ);
  collision.addBox({
    id,
    minX: Math.min(p1.x, p2.x),
    maxX: Math.max(p1.x, p2.x),
    minZ: Math.min(p1.z, p2.z),
    maxZ: Math.max(p1.z, p2.z),
    maxY,
  });
}

function drawFittedCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  initialPx: number,
  weight: string,
  minPx = 18
): void {
  let px = initialPx;
  ctx.font = `${weight} ${px}px "Segoe UI", system-ui, sans-serif`;
  const w = ctx.measureText(text).width;
  if (w > maxWidth && w > 0) {
    px = Math.max(minPx, Math.floor((initialPx * maxWidth) / w));
    ctx.font = `${weight} ${px}px "Segoe UI", system-ui, sans-serif`;
  }
  ctx.fillText(text, x, y);
}

function paintSignCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  subtitle: string,
  opts: SignOptions = {}
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;

  const bg = opts.bg ?? '#1C2128';
  const bgBottom = opts.bgBottom ?? '#14171C';
  const border = opts.border ?? '#D4A259';
  const titleColor = opts.titleColor ?? '#F4EFE6';
  const subtitleColor = opts.subtitleColor ?? '#D4A259';

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(244, 239, 230, 0.35)';
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.fillStyle = border;
  const rivetInset = 22;
  for (const rx of [rivetInset, w - rivetInset]) {
    for (const ry of [rivetInset, h - rivetInset]) {
      ctx.beginPath();
      ctx.arc(rx, ry, 5, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = titleColor;
  ctx.shadowColor = 'rgba(212, 162, 89, 0.38)';
  ctx.shadowBlur = 10;

  const safeW = w - 68;
  if (subtitle) {
    drawFittedCanvasText(ctx, title, w / 2, h * 0.4, safeW, Math.round(h * 0.31), 'bold', 22);
    ctx.shadowBlur = 0;
    ctx.fillStyle = subtitleColor;
    drawFittedCanvasText(ctx, subtitle, w / 2, h * 0.72, safeW, Math.round(h * 0.16), '600', 14);
  } else {
    drawFittedCanvasText(ctx, title, w / 2, h * 0.52, safeW, Math.round(h * 0.36), 'bold', 24);
  }
  ctx.shadowBlur = 0;
}

function makeSignTexture(title: string, subtitle = '', opts: SignOptions = {}): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = opts.width ?? 640;
  canvas.height = opts.height ?? 180;
  paintSignCanvas(canvas, title, subtitle, opts);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function freezeObj(obj: THREE.Object3D): void {
  obj.updateMatrix();
  obj.matrixAutoUpdate = false;
}

function makeTurkishCarpetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;

  // Rich Editorial Craft Anatolian kilim base (deep madder crimson)
  ctx.fillStyle = '#7F2822';
  ctx.fillRect(0, 0, 512, 512);

  // Outer charcoal-navy & antique-gold borders
  ctx.strokeStyle = '#1C2128';
  ctx.lineWidth = 34;
  ctx.strokeRect(17, 17, 478, 478);

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 6;
  ctx.strokeRect(36, 36, 440, 440);

  // Forest pine geometric inner guard border with repeating cream/gold lozenges
  ctx.strokeStyle = '#2D5447';
  ctx.lineWidth = 28;
  ctx.strokeRect(56, 56, 400, 400);

  ctx.fillStyle = '#F4EFE6';
  for (let i = 0; i <= 10; i++) {
    const pos = 56 + i * 40;
    for (const [dx, dy] of [
      [pos, 56],
      [pos, 456],
      [56, pos],
      [456, pos],
    ]) {
      ctx.beginPath();
      ctx.moveTo(dx, dy - 7);
      ctx.lineTo(dx + 7, dy);
      ctx.lineTo(dx, dy + 7);
      ctx.lineTo(dx - 7, dy);
      ctx.closePath();
      ctx.fill();
    }
  }

  // Inner cream pinstripe
  ctx.strokeStyle = '#F4EFE6';
  ctx.lineWidth = 3;
  ctx.strokeRect(76, 76, 360, 360);

  // Field corner spandrels (dark charcoal & gold accents)
  ctx.fillStyle = '#1C2128';
  const sp = 74;
  for (const [cx, cy, sx, sy] of [
    [78, 78, 1, 1],
    [434, 78, -1, 1],
    [78, 434, 1, -1],
    [434, 434, -1, -1],
  ]) {
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + sx * sp, cy);
    ctx.lineTo(cx, cy + sy * sp);
    ctx.closePath();
    ctx.fill();
  }

  // Subtle woven diamond lattice across crimson field
  ctx.strokeStyle = 'rgba(212, 162, 89, 0.2)';
  ctx.lineWidth = 2;
  for (let gx = 80; gx <= 432; gx += 32) {
    ctx.beginPath();
    ctx.moveTo(gx, 80);
    ctx.lineTo(gx, 432);
    ctx.stroke();
  }
  for (let gy = 80; gy <= 432; gy += 32) {
    ctx.beginPath();
    ctx.moveTo(80, gy);
    ctx.lineTo(432, gy);
    ctx.stroke();
  }

  // Central octagonal Anatolian star medallion
  const drawDiamond = (rX: number, rY: number, fill: string, stroke?: string, lw = 3): void => {
    ctx.beginPath();
    ctx.moveTo(256, 256 - rY);
    ctx.lineTo(256 + rX, 256);
    ctx.lineTo(256, 256 + rY);
    ctx.lineTo(256 - rX, 256);
    ctx.closePath();
    ctx.fillStyle = fill;
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  drawDiamond(128, 128, '#1C2128', '#D4A259', 5);
  drawDiamond(104, 104, '#C24136', '#F4EFE6', 3);
  drawDiamond(74, 74, '#2D5447', '#D4A259', 4);

  // 8-point Anatolian star inside center medallion
  ctx.fillStyle = '#F4EFE6';
  ctx.save();
  ctx.translate(256, 256);
  for (let k = 0; k < 2; k++) {
    ctx.rotate(k === 1 ? Math.PI / 4 : 0);
    ctx.fillRect(-30, -30, 60, 60);
  }
  ctx.restore();
  drawDiamond(24, 24, '#D4A259', '#14171C', 2.5);

  // Flanking floral rosettes above/below medallion
  for (const ry of [126, 386]) {
    ctx.fillStyle = '#D4A259';
    ctx.beginPath();
    ctx.arc(256, ry, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#1C2128';
    ctx.beginPath();
    ctx.arc(256, ry, 9, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeFairgroundCarpetTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 512, 512);

  // Warm radial compass medallion painted on big-top plank floor
  const segs = 12;
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2;
    const a1 = ((i + 1) / segs) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(256, 256);
    ctx.arc(256, 256, 232, a0, a1);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? 'rgba(127, 40, 34, 0.86)' : 'rgba(45, 84, 71, 0.84)';
    ctx.fill();
  }

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(256, 256, 228, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#F4EFE6';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(256, 256, 172, 0, Math.PI * 2);
  ctx.stroke();

  // Inner antique gold ring & star
  ctx.fillStyle = '#1C2128';
  ctx.beginPath();
  ctx.arc(256, 256, 86, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 7;
  ctx.stroke();

  ctx.fillStyle = '#D4A259';
  ctx.save();
  ctx.translate(256, 256);
  for (let i = 0; i < 8; i++) {
    ctx.rotate(Math.PI / 4);
    ctx.beginPath();
    ctx.moveTo(0, -66);
    ctx.lineTo(14, -18);
    ctx.lineTo(-14, -18);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeSpeakerGrilleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#171B21';
  ctx.fillRect(0, 0, 256, 256);

  ctx.fillStyle = '#090B0E';
  const step = 12;
  for (let y = 0; y < 256; y += step) {
    const offset = ((y / step) % 2) * (step / 2);
    for (let x = -step; x < 256 + step; x += step) {
      ctx.beginPath();
      ctx.arc(x + offset, y, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // Subtle metallic highlight border
  ctx.strokeStyle = '#39414C';
  ctx.lineWidth = 8;
  ctx.strokeRect(4, 4, 248, 248);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeCheckeredBannerTexture(cols = 16, rows = 2): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const cw = c.width / cols;
  const ch = c.height / rows;
  for (let x = 0; x < cols; x++) {
    for (let y = 0; y < rows; y++) {
      ctx.fillStyle = (x + y) % 2 === 0 ? '#F4EFE6' : '#14171C';
      ctx.fillRect(x * cw, y * ch, cw, ch);
    }
  }
  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 6;
  ctx.strokeRect(0, 3, c.width, c.height - 6);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class VenueArchitectures {
  public readonly group = new THREE.Group();
  public readonly eqBars: THREE.Mesh[] = [];
  public readonly spotLights: THREE.SpotLight[] = [];
  public readonly spotBeams: THREE.Mesh[] = [];
  public readonly gantryLights: THREE.MeshStandardMaterial[] = [];
  public readonly nightLightMaterials: THREE.MeshStandardMaterial[] = [];
  public readonly warmPointLights: THREE.PointLight[] = [];

  public readonly parkedKarts: THREE.Group[] = [];
  public readonly parkedKartPositions: THREE.Vector3[] = [];
  public readonly grandstandSeats: {
    id: string;
    label: string;
    position: THREE.Vector3;
    rotationY: number;
  }[] = [];
  public readonly deckCenter = new THREE.Vector3(0, 1.12, -68.6);
  public gongPosition = new THREE.Vector3();
  public heavyBagPosition = new THREE.Vector3();

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly smokePuffs: SmokePuff[] = [];
  private readonly banners: AnimatedBanner[] = [];
  private readonly movingSpots: MovingSpotRig[] = [];
  private readonly speakerMeshes: THREE.Mesh[] = [];
  private readonly eqMaterials: THREE.MeshStandardMaterial[] = [];
  private readonly basePointIntensities: number[] = [];
  private readonly rinkBulbInsts: THREE.InstancedMesh[] = [];
  private readonly timingBeacon = new THREE.Group();

  private readonly warmWindowMat: THREE.MeshStandardMaterial;
  private readonly warmBulbMat: THREE.MeshStandardMaterial;
  private readonly emberMat: THREE.MeshStandardMaterial;

  private djSignCanvas: HTMLCanvasElement | null = null;
  private djSignTexture: THREE.CanvasTexture | null = null;
  private lastDjSignName = '__UNSET__';

  constructor(collision?: SpatialCollision) {
    this.group.name = 'VenueArchitectures';

    this.warmWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 1.45,
        roughness: 0.28,
        metalness: 0.05,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    this.nightLightMaterials.push(this.warmWindowMat);

    this.warmBulbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#FFBE63'),
        emissiveIntensity: 1.85,
        roughness: 0.2,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.warmBulbMat);

    this.emberMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#E07A5F',
        emissive: new THREE.Color('#C24136'),
        emissiveIntensity: 2.2,
        roughness: 0.4,
        toneMapped: false,
      })
    );

    this.buildKahvehane(collision);
    this.buildGoKartCircuit(collision);
    this.buildIceSkatingRink(collision);
    this.buildBoxingRing(collision);
    this.buildSnowballArena(collision);
    this.buildFairground(collision);
    this.buildArcadeHall(collision);
    this.buildDJStage(collision);
    // Vendor stalls are handled by PlazaInteractiveProps — intentionally NOT built here.
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.textures.push(tex);
    return tex;
  }

  private addWarmLight(
    parent: THREE.Object3D,
    color: string,
    intensity: number,
    distance: number,
    x: number,
    y: number,
    z: number
  ): THREE.PointLight {
    const pt = new THREE.PointLight(color, intensity, distance, 2);
    pt.position.set(x, y, z);
    parent.add(pt);
    this.warmPointLights.push(pt);
    this.basePointIntensities.push(intensity);
    return pt;
  }

  private createSignBoard(
    title: string,
    subtitle: string,
    w: number,
    h: number,
    opts?: SignOptions
  ): THREE.Group {
    const g = new THREE.Group();
    const tex = this.trackTex(makeSignTexture(title, subtitle, opts));
    const faceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color('#F4EFE6'),
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.14,
      })
    );
    this.nightLightMaterials.push(faceMat);

    const frameMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { roughness: 0.32, metalness: 0.85 })
    );
    const frame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w + 0.18, h + 0.18, 0.16)), frameMat);
    frame.castShadow = true;
    g.add(frame);

    const front = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(w, h)), faceMat);
    front.position.z = 0.088;
    g.add(front);

    const back = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(w, h)), faceMat);
    back.position.z = -0.088;
    back.rotation.y = Math.PI;
    g.add(back);

    return g;
  }

  private spawnSmokeCluster(
    parent: THREE.Object3D,
    origin: THREE.Vector3,
    count: number,
    color: string,
    baseScale: number,
    maxRise: number
  ): void {
    const mat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color,
        transparent: true,
        opacity: 0.36,
        roughness: 1,
        depthWrite: false,
      })
    );
    const geo = this.trackGeo(new THREE.SphereGeometry(0.32, 8, 6));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      parent.add(m);
      this.smokePuffs.push({
        mesh: m,
        origin: origin.clone(),
        phase: i / count,
        speed: 0.22 + (i % 3) * 0.04,
        driftX: 0.65 + (i % 2) * 0.25,
        driftZ: -0.25 + (i % 3) * 0.18,
        maxRise,
        baseScale,
      });
    }
  }

  private sharedIcicleMat: THREE.MeshStandardMaterial | null = null;
  private sharedIcicleGeo: THREE.ConeGeometry | null = null;
  private sharedPennantGeo: THREE.BufferGeometry | null = null;

  private getIcicleAssets(): { geo: THREE.ConeGeometry; mat: THREE.MeshStandardMaterial } {
    if (!this.sharedIcicleMat) {
      this.sharedIcicleMat = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#DCEEF6',
          emissive: new THREE.Color('#9AC8DB'),
          emissiveIntensity: 0.16,
          roughness: 0.08,
          metalness: 0.16,
          transparent: true,
          opacity: 0.78,
        })
      );
    }
    if (!this.sharedIcicleGeo) {
      this.sharedIcicleGeo = this.trackGeo(new THREE.ConeGeometry(1, 1, 6));
    }
    return { geo: this.sharedIcicleGeo, mat: this.sharedIcicleMat };
  }

  private getPennantGeo(): THREE.BufferGeometry {
    if (!this.sharedPennantGeo) {
      const shape = new THREE.Shape();
      shape.moveTo(-0.18, 0);
      shape.lineTo(0.18, 0);
      shape.quadraticCurveTo(0.12, -0.22, 0, -0.34);
      shape.quadraticCurveTo(-0.12, -0.22, -0.18, 0);
      this.sharedPennantGeo = this.trackGeo(new THREE.ShapeGeometry(shape));
    }
    return this.sharedPennantGeo;
  }

  private createIcicleInstancedMesh(
    items: { x: number; y: number; z: number; len: number; rad: number; yaw?: number }[]
  ): THREE.InstancedMesh {
    const { geo, mat } = this.getIcicleAssets();
    const inst = new THREE.InstancedMesh(geo, mat, items.length);
    const dummy = new THREE.Object3D();
    items.forEach((it, idx) => {
      dummy.position.set(it.x, it.y - it.len * 0.5, it.z);
      dummy.rotation.set(Math.PI, it.yaw ?? idx * 0.6, 0);
      dummy.scale.set(it.rad, it.len, it.rad);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
    });
    inst.instanceMatrix.needsUpdate = true;
    freezeObj(inst);
    return inst;
  }

  private pushIcicleLine(
    out: { x: number; y: number; z: number; len: number; rad: number; yaw?: number }[],
    ax: number,
    ay: number,
    az: number,
    bx: number,
    by: number,
    bz: number,
    count: number,
    seed = 0
  ): void {
    for (let i = 0; i < count; i++) {
      const t = count === 1 ? 0.5 : i / (count - 1);
      const len = 0.18 + ((i * 29 + seed * 13) % 7) * 0.036;
      const rad = 0.032 + ((i + seed) % 3) * 0.008;
      out.push({
        x: ax + (bx - ax) * t,
        y: ay + (by - ay) * t,
        z: az + (bz - az) * t,
        len,
        rad,
        yaw: i * 0.8 + seed,
      });
    }
  }

  private createHangingCopperLantern(
    copperMat: THREE.Material,
    brassMat: THREE.Material,
    ironMat: THREE.Material,
    bracketDirZ = 0
  ): THREE.Group {
    const lg = new THREE.Group();
    if (bracketDirZ !== 0) {
      // Wall bracket arm extending toward bracketDirZ
      const plate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.36, 0.05)), ironMat);
      plate.position.set(0, 0.36, -bracketDirZ * 0.28);
      freezeObj(plate);
      lg.add(plate);
      const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.05, 0.05, 0.34)), ironMat);
      arm.position.set(0, 0.44, -bracketDirZ * 0.12);
      freezeObj(arm);
      lg.add(arm);
    }
    const chain = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 0.26, 5)), ironMat);
    chain.position.y = 0.32;
    freezeObj(chain);
    lg.add(chain);
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.24, 0.2, 6)), copperMat);
    roof.position.y = 0.16;
    freezeObj(roof);
    lg.add(roof);
    const core = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.14, 0.11, 0.32, 6)), this.warmBulbMat);
    core.position.y = -0.06;
    freezeObj(core);
    lg.add(core);
    // Openwork brass cage bars
    const strutGeo = this.trackGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 4));
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const strut = new THREE.Mesh(strutGeo, brassMat);
      strut.position.set(Math.cos(a) * 0.15, -0.06, Math.sin(a) * 0.15);
      freezeObj(strut);
      lg.add(strut);
    }
    const base = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.14, 0.18, 6)), copperMat);
    base.rotation.x = Math.PI;
    base.position.y = -0.3;
    freezeObj(base);
    lg.add(base);
    freezeObj(lg);
    return lg;
  }

  private buildBuntingInstanced(
    parent: THREE.Object3D,
    spans: [THREE.Vector3, THREE.Vector3, number, number][], // [start, end, sag, count]
    cordMat: THREE.Material
  ): void {
    const pennantMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#FFFFFF',
        roughness: 0.72,
        metalness: 0.05,
        side: THREE.DoubleSide,
      })
    );
    const palette = [
      new THREE.Color('#C24136'),
      new THREE.Color('#2D5447'),
      new THREE.Color('#D4A259'),
      new THREE.Color('#F4EFE6'),
    ];
    const total = spans.reduce((acc, s) => acc + s[3], 0);
    if (total === 0) return;
    const inst = new THREE.InstancedMesh(this.getPennantGeo(), pennantMat, total);
    const dummy = new THREE.Object3D();
    let idx = 0;
    for (const [a, b, sag, count] of spans) {
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= sag;
      const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
      const cord = new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(curve, 12, 0.018, 4, false)), cordMat);
      freezeObj(cord);
      parent.add(cord);

      const dir = b.clone().sub(a);
      const yaw = Math.atan2(dir.x, dir.z) + Math.PI / 2;
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count;
        const p = curve.getPoint(t);
        dummy.position.copy(p);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.setScalar(0.95);
        dummy.updateMatrix();
        inst.setMatrixAt(idx, dummy.matrix);
        inst.setColorAt(idx, palette[(idx + i) % palette.length]);
        idx++;
      }
    }
    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    freezeObj(inst);
    parent.add(inst);
  }

  // ─── 1. NİLFCON KAHVEHANESİ (-64, 0, 0) — Enterable 18m×14m interior ──────
  private buildKahvehane(collision?: SpatialCollision): void {
    const c = VENUES.kahvehane.center;
    const rotY = Math.PI / 2; // local +Z faces East (+X) toward plaza; local -X faces South (+Z)
    const g = new THREE.Group();
    g.name = 'Venue_Kahvehane';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotY;

    const plasterMat = this.trackMat(PBRTextureFactory.createMaterial('brick_plaster', 3, 1.5));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 5, 4));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 4, 2.5));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 3, 3));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 3, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.3 })
    );
    const copperMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { color: '#C97B4B', metalness: 0.88, roughness: 0.26 })
    );
    const awningMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 5, 1));
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.45, metalness: 0.78 })
    );

    const wallH = 4.5;
    const wallT = 0.45;
    const halfW = 9.0; // 18m wide
    const halfD = 7.0; // 14m deep

    // Interior warm wood plank floor (walkable, flush with ground)
    const floor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.6, 0.14, 14.6)), plankMat);
    floor.position.set(0, 0.05, 0);
    floor.receiveShadow = true;
    g.add(floor);

    // Ornate warm Turkish geometric carpet plane on the interior wood floor
    const carpetTex = this.trackTex(makeTurkishCarpetTexture());
    const carpetMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: carpetTex,
        roughness: 0.94,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const carpet = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(10.6, 6.8)), carpetMat);
    carpet.rotation.x = -Math.PI / 2;
    carpet.position.set(0, 0.128, 0.25);
    carpet.receiveShadow = true;
    freezeObj(carpet);
    g.add(carpet);

    // Subtle cream fringe borders along both ends of the Turkish carpet
    const fringeMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#E8DEC8', roughness: 0.95 }));
    const fringeGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.012, 6.72));
    for (const fx of [-5.39, 5.39]) {
      const fringe = new THREE.Mesh(fringeGeo, fringeMat);
      fringe.position.set(fx, 0.126, 0.25);
      freezeObj(fringe);
      g.add(fringe);
    }

    // Subtle stone perimeter entry threshold facing East plaza
    const eastThreshold = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.12, 1.4)), stoneMat);
    eastThreshold.position.set(0, 0.04, halfD + 0.55);
    eastThreshold.receiveShadow = true;
    g.add(eastThreshold);

    // Subtle stone threshold facing South side door
    const southThreshold = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 0.12, 4.6)), stoneMat);
    southThreshold.position.set(-halfW - 0.55, 0.04, 0);
    southThreshold.receiveShadow = true;
    g.add(southThreshold);

    // Back wall (local z = -7, full 18m wide)
    const backWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.0 + wallT, wallH, wallT)), plasterMat);
    backWall.position.set(0, wallH / 2, -halfD);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    g.add(backWall);

    // North wall (local x = +9, full 14m deep)
    const northWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT, wallH, 14.0)), plasterMat);
    northWall.position.set(halfW, wallH / 2, 0);
    northWall.castShadow = true;
    northWall.receiveShadow = true;
    g.add(northWall);

    // East front wall (local z = +7) with WIDE 4.8m OPEN doorway (x: -2.4..2.4)
    const frontSegW = 6.6;
    for (const side of [-1, 1]) {
      const seg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(frontSegW, wallH, wallT)), plasterMat);
      seg.position.set(side * (2.4 + frontSegW / 2), wallH / 2, halfD);
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);

      // Razor-sharp facade windows (outer & inner) with zero Z-fighting:
      // glass offset ±0.07m from wall faces, hollow 4-bar frame + muntin crossbars cleanly in front.
      const wx = side * 5.7;
      const wy = 2.35;
      const wallOuterZ = halfD + wallT * 0.5;
      const wallInnerZ = halfD - wallT * 0.5;
      for (const dir of [1, -1]) {
        const baseZ = dir > 0 ? wallOuterZ : wallInnerZ;
        const winGlass = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(2.24, 1.54, 0.04)),
          this.warmWindowMat
        );
        winGlass.position.set(wx, wy, baseZ + dir * 0.07);
        g.add(winGlass);

        const frameZ = baseZ + dir * 0.095;
        // Top & bottom window frame bars
        const hBarGeo = this.trackGeo(new THREE.BoxGeometry(2.58, 0.16, 0.08));
        const topBar = new THREE.Mesh(hBarGeo, darkWoodMat);
        topBar.position.set(wx, wy + 0.85, frameZ);
        g.add(topBar);
        const botBar = new THREE.Mesh(hBarGeo, darkWoodMat);
        botBar.position.set(wx, wy - 0.85, frameZ);
        g.add(botBar);
        // Left & right window frame jambs
        const vBarGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 1.86, 0.08));
        const leftBar = new THREE.Mesh(vBarGeo, darkWoodMat);
        leftBar.position.set(wx - 1.21, wy, frameZ);
        g.add(leftBar);
        const rightBar = new THREE.Mesh(vBarGeo, darkWoodMat);
        rightBar.position.set(wx + 1.21, wy, frameZ);
        g.add(rightBar);

        // Crisp muntin crossbars clearly offset outside the glass pane
        const muntinZ = baseZ + dir * 0.105;
        const vMuntin = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(0.06, 1.54, 0.04)),
          darkWoodMat
        );
        vMuntin.position.set(wx, wy, muntinZ);
        g.add(vMuntin);
        const hMuntin = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(2.24, 0.06, 0.04)),
          darkWoodMat
        );
        hMuntin.position.set(wx, wy, muntinZ);
        g.add(hMuntin);

        // Traditional carved wooden window shutters with brass hinges (exterior face)
        if (dir > 0) {
          const shutterPanelGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 1.82, 0.07));
          const slatGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.055, 0.04));
          const hingeGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.06, 0.04));
          const latchGeo = this.trackGeo(new THREE.SphereGeometry(0.032, 6, 5));
          for (const shSide of [-1, 1]) {
            const sx = wx + shSide * 1.69;
            const sh = new THREE.Mesh(shutterPanelGeo, darkWoodMat);
            sh.position.set(sx, wy, baseZ + 0.095);
            sh.castShadow = true;
            freezeObj(sh);
            g.add(sh);

            // Recessed horizontal louver slats
            for (let sl = -3; sl <= 3; sl++) {
              const slat = new THREE.Mesh(slatGeo, brassMat);
              slat.position.set(sx, wy + sl * 0.21, baseZ + 0.13);
              slat.rotation.x = 0.28;
              slat.scale.set(0.95, 0.85, 0.5);
              freezeObj(slat);
              g.add(slat);
            }

            // Twin brass strap hinges linking shutter edge to window jamb
            for (const hy of [wy + 0.58, wy - 0.58]) {
              const hinge = new THREE.Mesh(hingeGeo, brassMat);
              hinge.position.set(sx - shSide * 0.34, hy, baseZ + 0.145);
              freezeObj(hinge);
              g.add(hinge);
            }

            const latch = new THREE.Mesh(latchGeo, brassMat);
            latch.position.set(sx + shSide * 0.24, wy - 0.04, baseZ + 0.15);
            freezeObj(latch);
            g.add(latch);
          }
        }
      }
    }
    // East doorway wooden header beam (high at y=3.65 so player walks straight through!)
    const eastLint = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.9, wallT + 0.12)), darkWoodMat);
    eastLint.position.set(0, 4.05, halfD);
    g.add(eastLint);
    for (const dx of [-2.45, 2.45]) {
      const jamb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 3.65, wallT + 0.14)), darkWoodMat);
      jamb.position.set(dx, 1.825, halfD);
      g.add(jamb);
    }

    // Hanging copper entrance lanterns flanking East front doorway
    for (const lx of [-2.88, 2.88]) {
      const lan = this.createHangingCopperLantern(copperMat, brassMat, ironMat, 1);
      lan.position.set(lx, 2.95, halfD + 0.52);
      g.add(lan);
    }

    // South side wall (local x = -9) with WIDE 3.8m OPEN doorway (z: -1.9..1.9)
    const southSegD = 5.1;
    for (const side of [-1, 1]) {
      const seg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT, wallH, southSegD)), plasterMat);
      seg.position.set(-halfW, wallH / 2, side * (1.9 + southSegD / 2));
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);
    }
    const southLint = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT + 0.12, 0.9, 4.2)), darkWoodMat);
    southLint.position.set(-halfW, 4.05, 0);
    g.add(southLint);
    for (const dz of [-1.95, 1.95]) {
      const jamb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT + 0.14, 3.65, 0.28)), darkWoodMat);
      jamb.position.set(-halfW, 1.825, dz);
      g.add(jamb);
    }
    // Hanging copper lanterns flanking South side doorway
    for (const lz of [-2.35, 2.35]) {
      const sLan = this.createHangingCopperLantern(copperMat, brassMat, ironMat, 1);
      sLan.rotation.y = -Math.PI / 2;
      sLan.position.set(-halfW - 0.52, 2.95, lz);
      g.add(sLan);
    }

    // Corner Ottoman dark-timber pilasters
    const cornerGeo = this.trackGeo(new THREE.BoxGeometry(0.55, 4.65, 0.55));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const post = new THREE.Mesh(cornerGeo, darkWoodMat);
        post.position.set(sx * halfW, 2.32, sz * halfD);
        post.castShadow = true;
        g.add(post);
      }
    }

    // ─── Cozy Interior: Soba Stove, Tea Counter & Hanging Brass Lanterns ────
    // Traditional cast-iron stove (soba) tucked near back-left corner
    const stove = new THREE.Group();
    stove.position.set(-6.6, 0.12, -5.0);
    const hearth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 0.1, 1.9)), stoneMat);
    hearth.position.y = 0.05;
    stove.add(hearth);
    const stoveBody = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.52, 0.58, 1.35, 12)), ironMat);
    stoveBody.position.y = 0.78;
    stoveBody.castShadow = true;
    stove.add(stoveBody);
    const stoveDoor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.46, 0.12)), this.emberMat);
    stoveDoor.position.set(0, 0.68, 0.52);
    stove.add(stoveDoor);
    const flue = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 3.4, 8)), ironMat);
    flue.position.y = 3.1;
    stove.add(flue);
    this.addWarmLight(stove, '#FFD28A', 4.4, 18, 0, 1.2, 0.8);
    g.add(stove);

    // Traditional tea counter (çay ocağı) along the back wall
    const counter = new THREE.Group();
    counter.position.set(2.4, 0.12, -5.65);
    const cBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.2, 1.12, 1.25)), darkWoodMat);
    cBase.position.y = 0.56;
    cBase.castShadow = true;
    cBase.receiveShadow = true;
    counter.add(cBase);
    const cTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.4, 0.1, 1.4)), plankMat);
    cTop.position.y = 1.16;
    counter.add(cTop);
    // Gleaming copper samovar (semaver)
    const samovar = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 0.92, 14)), copperMat);
    samovar.position.set(-1.6, 1.66, 0);
    counter.add(samovar);
    const samCap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.25, 10, 8)), copperMat);
    samCap.position.set(-1.6, 2.18, 0);
    counter.add(samCap);
    // Tulip tea glasses row on counter
    const teaMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', emissive: '#6E1810', emissiveIntensity: 0.4, roughness: 0.2 })
    );
    const glassGeo = this.trackGeo(new THREE.CylinderGeometry(0.055, 0.038, 0.16, 8));
    for (let i = 0; i < 6; i++) {
      const gl = new THREE.Mesh(glassGeo, teaMat);
      gl.position.set(0.2 + i * 0.38, 1.29, 0.25);
      counter.add(gl);
    }
    g.add(counter);

    // Interior ceiling cross-beams & 4 warm hanging brass lanterns
    for (const bx of [-4.5, 0, 4.5]) {
      const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.26, 0.3, 14.0)), darkWoodMat);
      beam.position.set(bx, 4.45, 0);
      g.add(beam);
    }
    for (const lx of [-4.2, 4.2]) {
      for (const lz of [-2.4, 2.4]) {
        const cord = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.85, 5)), ironMat);
        cord.position.set(lx, 4.02, lz);
        g.add(cord);
        const globe = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), this.warmBulbMat);
        globe.position.set(lx, 3.55, lz);
        g.add(globe);
      }
    }
    // Bright warm ceiling lights illuminating the entire Kahvehane interior
    this.addWarmLight(g, '#FFE7B8', 7.2, 26, -3.6, 3.45, 0.2);
    this.addWarmLight(g, '#FFE7B8', 7.2, 26, 3.6, 3.45, 0.2);
    this.addWarmLight(g, '#FFD89B', 4.8, 20, 0, 3.3, -3.8);

    // Exterior striped crimson-cream awning over front entrance
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(17.6, 0.16, 3.2)), awningMat);
    awning.position.set(0, 3.9, halfD + 1.5);
    awning.rotation.x = 0.24;
    awning.castShadow = true;
    g.add(awning);
    const awningSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(17.4, 0.1, 2.6)), snowMat);
    awningSnow.position.set(0, 4.04, halfD + 1.38);
    awningSnow.rotation.x = 0.24;
    g.add(awningSnow);

    // Veranda wooden support posts (flanking wide open center path!)
    const vPostGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 3.45, 0.24));
    for (const px of [-8.2, -3.4, 3.4, 8.2]) {
      const post = new THREE.Mesh(vPostGeo, darkWoodMat);
      post.position.set(px, 1.72, halfD + 2.75);
      post.castShadow = true;
      g.add(post);
    }

    // ─── Upper Cumba Story & Grand Snow-Capped Slate Roof (above y = 4.6m) ───
    const upperBand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.8, 0.28, 14.8)), darkWoodMat);
    upperBand.position.set(0, 4.62, 0);
    g.add(upperBand);

    const upperBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.2, 2.9, 14.2)), plasterMat);
    upperBody.position.set(0, 6.2, 0);
    upperBody.castShadow = true;
    upperBody.receiveShadow = true;
    g.add(upperBody);

    // Iconic projecting central Turkish cumba overlooking plaza
    const cumba = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.2, 2.6, 1.4)), plasterMat);
    cumba.position.set(0, 6.1, halfD + 0.7);
    cumba.castShadow = true;
    g.add(cumba);

    // Traditional curved Ottoman timber corbel brackets (eliböğründe) under the cumba bay
    const cumbaCorbelShape = new THREE.Shape();
    cumbaCorbelShape.moveTo(0, 0);
    cumbaCorbelShape.lineTo(0, 0.92);
    cumbaCorbelShape.lineTo(1.32, 0.92);
    cumbaCorbelShape.bezierCurveTo(1.22, 0.56, 0.65, 0.45, 0.36, 0.16);
    cumbaCorbelShape.quadraticCurveTo(0.18, 0.02, 0.1, 0);
    cumbaCorbelShape.closePath();
    const cumbaCorbelGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(cumbaCorbelShape, {
        depth: 0.16,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.02,
        bevelSegments: 2,
      })
    );
    cumbaCorbelGeo.translate(0, 0, -0.08);
    cumbaCorbelGeo.rotateY(-Math.PI / 2);

    const corbelPinGeo = this.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 6));
    corbelPinGeo.rotateZ(Math.PI / 2);
    for (const cx of [-2.75, -1.38, 0, 1.38, 2.75]) {
      const cb = new THREE.Mesh(cumbaCorbelGeo, darkWoodMat);
      cb.position.set(cx, 3.88, halfD + 0.04);
      cb.castShadow = true;
      freezeObj(cb);
      g.add(cb);

      const pin = new THREE.Mesh(corbelPinGeo, brassMat);
      pin.position.set(cx, 4.62, halfD + 0.95);
      freezeObj(pin);
      g.add(pin);
    }

    const cumbaFrontZ = halfD + 1.4;
    for (const wx of [-1.8, 0, 1.8]) {
      const cw = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.15, 1.5, 0.04)), this.warmWindowMat);
      cw.position.set(wx, 6.1, cumbaFrontZ + 0.07);
      g.add(cw);
      // Hollow 4-bar perimeter frame + muntin crossbars (zero Z-fighting)
      const chBarGeo = this.trackGeo(new THREE.BoxGeometry(1.38, 0.12, 0.07));
      const cTop = new THREE.Mesh(chBarGeo, darkWoodMat);
      cTop.position.set(wx, 6.91, cumbaFrontZ + 0.095);
      g.add(cTop);
      const cBot = new THREE.Mesh(chBarGeo, darkWoodMat);
      cBot.position.set(wx, 5.29, cumbaFrontZ + 0.095);
      g.add(cBot);
      const cvBarGeo = this.trackGeo(new THREE.BoxGeometry(0.12, 1.72, 0.07));
      const cLeft = new THREE.Mesh(cvBarGeo, darkWoodMat);
      cLeft.position.set(wx - 0.63, 6.1, cumbaFrontZ + 0.095);
      g.add(cLeft);
      const cRight = new THREE.Mesh(cvBarGeo, darkWoodMat);
      cRight.position.set(wx + 0.63, 6.1, cumbaFrontZ + 0.095);
      g.add(cRight);
      const cmV = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.05, 1.5, 0.04)), darkWoodMat);
      cmV.position.set(wx, 6.1, cumbaFrontZ + 0.105);
      g.add(cmV);
      const cmH = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.15, 0.05, 0.04)), darkWoodMat);
      cmH.position.set(wx, 6.1, cumbaFrontZ + 0.105);
      g.add(cmH);
    }

    // Flanking carved shutters on outer edges of the cumba bay
    const cumbaShGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 1.66, 0.07));
    for (const csx of [-2.82, 2.82]) {
      const sh = new THREE.Mesh(cumbaShGeo, darkWoodMat);
      sh.position.set(csx, 6.1, cumbaFrontZ + 0.09);
      freezeObj(sh);
      g.add(sh);
      for (const hy of [6.62, 5.58]) {
        const hb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.05, 0.04)), brassMat);
        hb.position.set(csx + (csx > 0 ? -0.16 : 0.16), hy, cumbaFrontZ + 0.13);
        freezeObj(hb);
        g.add(hb);
      }
    }

    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.8, 4.4, 4)), slateMat);
    roof.scale.set(1.12, 1, 0.88);
    roof.position.set(0, 9.8, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);

    // Properly sloped snow blanket hugging the exact roof pitch (no flat horizontal overhang!)
    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.86, 4.34, 4)), snowMat);
    roofSnow.scale.set(1.12, 1, 0.88);
    roofSnow.position.set(0, 9.91, 0);
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Terracotta barrel ridge tiles down all 4 hip ridges + terracotta roof apex finial
    const terracottaMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#A84A35',
        roughness: 0.72,
        metalness: 0.04,
      })
    );
    const hipApex = new THREE.Vector3(0, 12.0, 0);
    // Scaled 4-sided pyramid corners after rotation.y=PI/4 & scale(1.12,1,0.88)
    const hipCorners: THREE.Vector3[] = [
      new THREE.Vector3(10.93, 7.6, 8.59),
      new THREE.Vector3(-10.93, 7.6, 8.59),
      new THREE.Vector3(-10.93, 7.6, -8.59),
      new THREE.Vector3(10.93, 7.6, -8.59),
    ];
    const ridgeTileGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.92, 8, 1, false, 0, Math.PI));
    const tilesPerHip = 14;
    const ridgeTileInst = new THREE.InstancedMesh(ridgeTileGeo, terracottaMat, tilesPerHip * 4);
    const rDummy = new THREE.Object3D();
    let rtIdx = 0;
    for (const corner of hipCorners) {
      const dir = hipApex.clone().sub(corner).normalize();
      for (let t = 0; t < tilesPerHip; t++) {
        const p = corner.clone().lerp(hipApex, (t + 0.5) / tilesPerHip);
        rDummy.position.copy(p);
        rDummy.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
        rDummy.scale.set(1, 1.08, 1);
        rDummy.updateMatrix();
        ridgeTileInst.setMatrixAt(rtIdx++, rDummy.matrix);
      }
    }
    ridgeTileInst.instanceMatrix.needsUpdate = true;
    freezeObj(ridgeTileInst);
    g.add(ridgeTileInst);

    // Ornate terracotta & brass crest finial at roof apex
    const finialBase = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.52, 0.36, 8)), terracottaMat);
    finialBase.position.set(0, 12.08, 0);
    freezeObj(finialBase);
    g.add(finialBase);
    const finialOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), brassMat);
    finialOrb.position.set(0, 12.42, 0);
    freezeObj(finialOrb);
    g.add(finialOrb);

    // Horizontal terracotta eave drip tile edge trims along front & back eaves
    const eaveTileGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.14, 21.8, 8, 1, false, 0, Math.PI));
    eaveTileGeo.rotateZ(Math.PI / 2);
    for (const ez of [-8.55, 8.55]) {
      const et = new THREE.Mesh(eaveTileGeo, terracottaMat);
      et.position.set(0, 7.64, ez);
      freezeObj(et);
      g.add(et);
    }

    // Frosted glistening crystal icicles along awning eave, cumba ledge & roof eaves
    const kIcicles: { x: number; y: number; z: number; len: number; rad: number; yaw?: number }[] = [];
    this.pushIcicleLine(kIcicles, -8.4, 3.5, halfD + 3.05, 8.4, 3.5, halfD + 3.05, 22, 1);
    this.pushIcicleLine(kIcicles, -10.2, 7.56, 8.58, 10.2, 7.56, 8.58, 20, 3);
    this.pushIcicleLine(kIcicles, -10.2, 7.56, -8.58, 10.2, 7.56, -8.58, 16, 7);
    this.pushIcicleLine(kIcicles, -10.9, 7.56, -8.0, -10.9, 7.56, 8.0, 14, 11);
    this.pushIcicleLine(kIcicles, 10.9, 7.56, -8.0, 10.9, 7.56, 8.0, 14, 15);
    g.add(this.createIcicleInstancedMesh(kIcicles));

    // Brick chimney matching interior stove with animated smoke puffs
    const chimney = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.05, 2.8, 1.05)), plasterMat);
    chimney.position.set(-6.6, 9.9, -5.0);
    chimney.castShadow = true;
    g.add(chimney);
    const chimCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.28, 0.24, 1.28)), stoneMat);
    chimCap.position.set(-6.6, 11.35, -5.0);
    g.add(chimCap);
    this.spawnSmokeCluster(g, new THREE.Vector3(-6.6, 11.65, -5.0), 6, '#F4EFE6', 1.45, 5.2);

    // Crisp red-brass 3D sign mounted cleanly on the front veranda fascia (unobstructed by awning & cumba!)
    const sign = this.createSignBoard(
      'NİLFCON KAHVEHANESİ',
      'Okey · Tavla · Pişti · Batak',
      7.4,
      1.85,
      { bg: '#6E1F1B', bgBottom: '#3C100F', border: '#D4A259', titleColor: '#F4EFE6' }
    );
    sign.position.set(0, 4.55, halfD + 2.98);
    g.add(sign);

    this.addWarmLight(g, '#FFBE6B', 3.4, 24, 0, 3.6, 1.5);
    this.addWarmLight(g, '#FFBE6B', 2.4, 18, 0, 3.4, halfD + 2.8);
    this.group.add(g);

    // Doorway-aware 4-wall SpatialCollision (East & South doors left WIDE OPEN!)
    const t = wallT * 0.5;
    addLocalWallBox(collision, 'kahve_wall_back', c.x, c.z, rotY, -halfW - t, halfW + t, -halfD - t, -halfD + t, 8.0);
    addLocalWallBox(collision, 'kahve_wall_north', c.x, c.z, rotY, halfW - t, halfW + t, -halfD - t, halfD + t, 8.0);
    // East front wall split around x = -2.4..2.4 doorway
    addLocalWallBox(collision, 'kahve_wall_east_s', c.x, c.z, rotY, -halfW - t, -2.4, halfD - t, halfD + t, 8.0);
    addLocalWallBox(collision, 'kahve_wall_east_n', c.x, c.z, rotY, 2.4, halfW + t, halfD - t, halfD + t, 8.0);
    // South side wall split around z = -1.9..1.9 doorway
    addLocalWallBox(collision, 'kahve_wall_south_w', c.x, c.z, rotY, -halfW - t, -halfW + t, -halfD - t, -1.9, 8.0);
    addLocalWallBox(collision, 'kahve_wall_south_e', c.x, c.z, rotY, -halfW - t, -halfW + t, 1.9, halfD + t, 8.0);
    // Interior stove & tea counter tucked away from walking lanes & tables
    const stoveWorld = localToWorld(c.x, c.z, rotY, -6.6, -5.0);
    collision?.addCircle({ id: 'kahve_stove', x: stoveWorld.x, z: stoveWorld.z, radius: 0.9 });
    addLocalWallBox(collision, 'kahve_counter', c.x, c.z, rotY, -1.2, 6.0, -6.35, -4.95, 1.4);
  }

  // ─── 2. NİLFCON KARTİNG GP (-88, 0, 72) — 4x larger + 4 parked 3D karts ───
  private createParkedGoKart(bodyColor: string): THREE.Group {
    const kart = new THREE.Group();
    const bodyMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.28, metalness: 0.48 })
    );
    const accentMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.38, metalness: 0.15 })
    );
    const chassisMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.52, metalness: 0.72 })
    );
    const rubberMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.92, metalness: 0.05 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 })
    );
    const chromeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#DDE3EA', roughness: 0.14, metalness: 0.96 })
    );
    const seatMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#242930', roughness: 0.82 })
    );

    // Lower carbon-style floorpan chassis with subtle front splitter & rear diffuser
    const pan = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.18, 0.11, 2.38)), chassisMat);
    pan.position.set(0, 0.22, -0.02);
    pan.castShadow = true;
    kart.add(pan);

    // Sculpted F1-style tapered nose cone
    const nose = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.56, 0.24, 1.05)), bodyMat);
    nose.position.set(0, 0.36, 0.74);
    nose.rotation.x = 0.2;
    nose.castShadow = true;
    kart.add(nose);

    const noseTip = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.11, 0.24, 0.42, 6)), bodyMat);
    noseTip.rotation.x = Math.PI / 2 + 0.15;
    noseTip.scale.set(1.25, 1, 0.56);
    noseTip.position.set(0, 0.29, 1.24);
    kart.add(noseTip);

    // Ivory center racing stripe & brass nose badge
    const noseStripe = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.04, 0.92)), accentMat);
    noseStripe.position.set(0, 0.48, 0.76);
    noseStripe.rotation.x = 0.2;
    kart.add(noseStripe);

    // Sculpted multi-plane F1-style front wing with endplates & pylons
    const fwMain = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.66, 0.045, 0.36)), chassisMat);
    fwMain.position.set(0, 0.16, 1.28);
    fwMain.castShadow = true;
    kart.add(fwMain);
    const fwFlap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.58, 0.04, 0.18)), bodyMat);
    fwFlap.position.set(0, 0.23, 1.18);
    fwFlap.rotation.x = 0.26;
    kart.add(fwFlap);
    const fwTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.62, 0.03, 0.06)), brassMat);
    fwTrim.position.set(0, 0.18, 1.44);
    kart.add(fwTrim);
    for (const sx of [-0.82, 0.82]) {
      const endplate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.045, 0.26, 0.42)), bodyMat);
      endplate.position.set(sx, 0.25, 1.27);
      endplate.castShadow = true;
      kart.add(endplate);
    }
    for (const px of [-0.14, 0.14]) {
      const pylon = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.04, 0.16, 0.16)), chassisMat);
      pylon.position.set(px, 0.22, 1.18);
      kart.add(pylon);
    }

    // Sculpted F1 sidepods with dark radiator intakes & undercut bargeboards
    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.26, 1.08)), bodyMat);
      pod.position.set(sx * 0.56, 0.36, -0.14);
      pod.castShadow = true;
      kart.add(pod);

      const podSlope = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.46)), bodyMat);
      podSlope.position.set(sx * 0.55, 0.42, -0.78);
      podSlope.rotation.x = -0.22;
      kart.add(podSlope);

      const intake = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.16, 0.08)), chassisMat);
      intake.position.set(sx * 0.56, 0.38, 0.39);
      kart.add(intake);

      const barge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.04, 0.22, 0.38)), accentMat);
      barge.position.set(sx * 0.72, 0.28, 0.22);
      kart.add(barge);
    }

    // Rear engine cowling, shark-fin dorsal spine & roll hoop airbox
    const cowl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.54, 0.32, 0.74)), bodyMat);
    cowl.position.set(0, 0.48, -0.78);
    cowl.castShadow = true;
    kart.add(cowl);

    const sharkFin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.04, 0.28, 0.62)), bodyMat);
    sharkFin.position.set(0, 0.74, -0.78);
    kart.add(sharkFin);

    // Sculpted roll hoop / safety halo arc + dorsal airbox intake + T-cam
    const rollHoop = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.22, 0.04, 8, 16, Math.PI)), chromeMat);
    rollHoop.position.set(0, 0.76, -0.44);
    kart.add(rollHoop);
    const airbox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 0.2, 0.28)), bodyMat);
    airbox.position.set(0, 0.86, -0.48);
    kart.add(airbox);
    const tCam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.04, 0.05)), brassMat);
    tCam.position.set(0, 1.0, -0.48);
    kart.add(tCam);

    // Rear multi-strake diffuser + dual chrome exhaust pipes with dark bores
    const diffuser = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.84, 0.14, 0.28)), chassisMat);
    diffuser.position.set(0, 0.24, -1.16);
    diffuser.rotation.x = -0.22;
    kart.add(diffuser);
    for (const dx of [-0.32, -0.16, 0.16, 0.32]) {
      const strake = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.025, 0.14, 0.22)), brassMat);
      strake.position.set(dx, 0.24, -1.22);
      kart.add(strake);
    }
    const rainLight = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 0.08, 0.04)), this.emberMat);
    rainLight.position.set(0, 0.32, -1.28);
    kart.add(rainLight);

    for (const ex of [-0.21, 0.21]) {
      const pipe = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.056, 0.064, 0.44, 12)), chromeMat);
      pipe.rotation.x = Math.PI / 2 - 0.18;
      pipe.position.set(ex, 0.48, -1.18);
      kart.add(pipe);
      const flange = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.056, 0.012, 6, 12)), chromeMat);
      flange.position.set(ex, 0.518, -1.39);
      kart.add(flange);
      const bore = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(0.044, 10)), chassisMat);
      bore.rotation.y = Math.PI;
      bore.position.set(ex, 0.518, -1.4);
      kart.add(bore);
    }

    // F1-style twin-plane DRS rear wing with sculpted endplates & central swan-neck pylon
    const rwMain = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.36, 0.05, 0.28)), bodyMat);
    rwMain.position.set(0, 0.88, -1.12);
    rwMain.rotation.x = 0.14;
    rwMain.castShadow = true;
    kart.add(rwMain);
    const rwDrs = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.36, 0.045, 0.16)), accentMat);
    rwDrs.position.set(0, 0.99, -1.2);
    rwDrs.rotation.x = 0.34;
    kart.add(rwDrs);
    for (const sx of [-0.68, 0.68]) {
      const rEnd = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.045, 0.44, 0.38)), bodyMat);
      rEnd.position.set(sx, 0.86, -1.14);
      rEnd.castShadow = true;
      kart.add(rEnd);
      const rTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.052, 0.06, 0.34)), brassMat);
      rTrim.position.set(sx, 1.0, -1.14);
      kart.add(rTrim);
    }
    for (const sx of [-0.26, 0.26]) {
      const strut = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.05, 0.42, 0.12)), chassisMat);
      strut.position.set(sx, 0.68, -1.08);
      kart.add(strut);
    }

    // Contoured racing bucket seat with side bolsters, headrest & harness straps
    const seatCushion = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.1, 0.42)), seatMat);
    seatCushion.position.set(0, 0.31, -0.08);
    kart.add(seatCushion);
    const seatBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.48, 0.54, 0.12)), seatMat);
    seatBack.position.set(0, 0.55, -0.32);
    seatBack.rotation.x = -0.26;
    kart.add(seatBack);
    for (const bs of [-1, 1]) {
      const bolster = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.38, 0.24)), seatMat);
      bolster.position.set(bs * 0.25, 0.48, -0.22);
      bolster.rotation.x = -0.22;
      kart.add(bolster);
      const strap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.36, 0.03)), brassMat);
      strap.position.set(bs * 0.11, 0.58, -0.25);
      strap.rotation.x = -0.26;
      kart.add(strap);
    }
    const headrest = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 0.1)), bodyMat);
    headrest.position.set(0, 0.78, -0.38);
    kart.add(headrest);

    // F1-style steering wheel & quick-release column
    const steerCol = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.028, 0.036, 0.5, 8)), chromeMat);
    steerCol.rotation.x = 0.65;
    steerCol.position.set(0, 0.56, 0.32);
    kart.add(steerCol);
    const steerPlate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 0.14, 0.035)), chassisMat);
    steerPlate.rotation.x = -0.9;
    steerPlate.position.set(0, 0.71, 0.15);
    kart.add(steerPlate);
    for (const gx of [-0.12, 0.12]) {
      const grip = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.024, 0.024, 0.14, 8)), rubberMat);
      grip.rotation.x = -0.9;
      grip.position.set(gx, 0.71, 0.15);
      kart.add(grip);
    }
    const dashLed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 0.04, 0.04)), brassMat);
    dashLed.rotation.x = -0.9;
    dashLed.position.set(0, 0.74, 0.13);
    kart.add(dashLed);

    // 4 wide slick racing wheels with brass rims & center-lock wheel nuts
    const wheelPositions: [number, number, number, number][] = [
      [-0.72, 0.24, 0.78, 0.23],
      [0.72, 0.24, 0.78, 0.23],
      [-0.78, 0.28, -0.78, 0.28],
      [0.78, 0.28, -0.78, 0.28],
    ];
    for (const [wx, wy, wz, wr] of wheelPositions) {
      const tire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(wr, wr, 0.27, 16)), rubberMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(wx, wy, wz);
      tire.castShadow = true;
      kart.add(tire);

      const rim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(wr * 0.56, wr * 0.56, 0.29, 12)), brassMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(wx, wy, wz);
      kart.add(rim);

      const nut = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.045, 0.045, 0.32, 6)), chromeMat);
      nut.rotation.z = Math.PI / 2;
      nut.position.set(wx, wy, wz);
      kart.add(nut);
    }

    return kart;
  }

  private buildGoKartCircuit(collision?: SpatialCollision): void {
    const g = new THREE.Group();
    g.name = 'Venue_GoKart';

    const pts = getGoKartTrackPoints(224);
    const halfWidth = 5.1; // Generous 10.2m wide F1 racing lane!
    const asphaltMat = this.trackMat(
      PBRTextureFactory.createMaterial('asphalt', 1, 80, {
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    const pitAsphaltMat = this.trackMat(
      PBRTextureFactory.createMaterial('asphalt', 1, 10, {
        color: '#2B3038',
        roughness: 0.9,
        metalness: 0.05,
      })
    );
    const curbRedMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.65 }));
    const curbWhiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.7 }));
    const tireBlackMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.92 }));
    const tireAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.85 }));
    const steelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1C2128', metalness: 0.75, roughness: 0.42 }));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 2));

    const n = pts.length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const normals: number[] = [];

    for (let i = 0; i <= n; i++) {
      const p = pts[i % n];
      const next = pts[(i + 1) % n];
      const prev = pts[(i - 1 + n) % n];
      const tangent = next.clone().sub(prev).normalize();
      const perp = new THREE.Vector3(-tangent.z, 0, tangent.x);

      const left = p.clone().addScaledVector(perp, -halfWidth);
      const right = p.clone().addScaledVector(perp, halfWidth);
      left.y = 0.06;
      right.y = 0.06;

      positions.push(left.x, left.y, left.z, right.x, right.y, right.z);
      const vCoord = i / n;
      uvs.push(0, vCoord, 1, vCoord);
      normals.push(0, 1, 0, 0, 1, 0);

      if (i < n) {
        const a = i * 2;
        const b = a + 1;
        const cIdx = a + 2;
        const d = a + 3;
        indices.push(a, b, cIdx, b, d, cIdx);
      }
    }

    const trackGeo = this.trackGeo(new THREE.BufferGeometry());
    trackGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    trackGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    trackGeo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    trackGeo.setIndex(indices);
    const roadMesh = new THREE.Mesh(trackGeo, asphaltMat);
    roadMesh.receiveShadow = true;
    g.add(roadMesh);

    // Instanced alternating red/white curbs & outer tire barrier clusters
    const curbGeo = this.trackGeo(new THREE.BoxGeometry(0.82, 0.17, 2.25));
    const curbRedInst = new THREE.InstancedMesh(curbGeo, curbRedMat, n * 2);
    const curbWhiteInst = new THREE.InstancedMesh(curbGeo, curbWhiteMat, n * 2);
    let rIdx = 0;
    let wIdx = 0;

    const tireGeo = this.trackGeo(new THREE.TorusGeometry(0.44, 0.19, 7, 12));
    tireGeo.rotateX(Math.PI / 2);
    const maxTires = 640;
    const tireBlackInst = new THREE.InstancedMesh(tireGeo, tireBlackMat, maxTires);
    const tireRedInst = new THREE.InstancedMesh(tireGeo, tireAccentMat, maxTires);
    let tbIdx = 0;
    let trIdx = 0;

    const dummy = new THREE.Object3D();

    for (let i = 0; i < n; i++) {
      const p = pts[i];
      const next = pts[(i + 1) % n];
      const prev = pts[(i - 1 + n) % n];
      const tangent = next.clone().sub(prev).normalize();
      const perp = new THREE.Vector3(-tangent.z, 0, tangent.x);
      const yaw = Math.atan2(tangent.x, tangent.z);

      // Leave clean inner curb opening along the pit lane apron on main straight
      const isPitOpening = i >= n - 18 || i <= 18;
      for (const side of [-1, 1]) {
        // Skip south/inside curb (side > 0) along pit lane entrance/exit apron
        if (side > 0 && isPitOpening) continue;
        const cp = p.clone().addScaledVector(perp, side * (halfWidth + 0.4));
        dummy.position.set(cp.x, 0.085, cp.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if ((i + (side > 0 ? 1 : 0)) % 2 === 0 && rIdx < n * 2) {
          curbRedInst.setMatrixAt(rIdx++, dummy.matrix);
        } else if (wIdx < n * 2) {
          curbWhiteInst.setMatrixAt(wIdx++, dummy.matrix);
        }
      }

      // Outer tire barrier stacks (leave pedestrian entrance gap near start gantry at index 0)
      if (i % 3 === 0 && i > 7 && i < n - 7) {
        // Outer side is -perp along main straight (north) & around the clockwise loop
        const tp = p.clone().addScaledVector(perp, -(halfWidth + 1.38));
        for (let stack = 0; stack < 2; stack++) {
          dummy.position.set(tp.x, 0.21 + stack * 0.36, tp.z);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          if ((i + stack) % 6 === 0 && trIdx < maxTires) {
            tireRedInst.setMatrixAt(trIdx++, dummy.matrix);
          } else if (tbIdx < maxTires) {
            tireBlackInst.setMatrixAt(tbIdx++, dummy.matrix);
          }
        }
      }
    }

    curbRedInst.count = rIdx;
    curbWhiteInst.count = wIdx;
    tireBlackInst.count = tbIdx;
    tireRedInst.count = trIdx;
    for (const inst of [curbRedInst, curbWhiteInst, tireBlackInst, tireRedInst]) {
      inst.instanceMatrix.needsUpdate = true;
      inst.receiveShadow = true;
      g.add(inst);
    }

    // ─── 5 Trackside Sector / Checkpoint Marker Pylons aligned to the spline ─
    const cpPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 3.2, 8));
    const cpCapGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.32, 0.32));
    for (let cp = 1; cp < 6; cp++) {
      const idx = Math.floor((cp / 6) * n) % n;
      const p = pts[idx];
      const next = pts[(idx + 1) % n];
      const prev = pts[(idx - 1 + n) % n];
      const tan = next.clone().sub(prev).normalize();
      const perp = new THREE.Vector3(-tan.z, 0, tan.x);
      const cpYaw = Math.atan2(tan.x, tan.z);
      for (const side of [-1, 1]) {
        const mp = p.clone().addScaledVector(perp, side * (halfWidth + 1.05));
        const post = new THREE.Mesh(cpPostGeo, steelMat);
        post.position.set(mp.x, 1.6, mp.z);
        post.rotation.y = cpYaw;
        post.castShadow = true;
        freezeObj(post);
        g.add(post);

        const cap = new THREE.Mesh(cpCapGeo, this.warmBulbMat);
        cap.position.set(mp.x, 3.28, mp.z);
        freezeObj(cap);
        g.add(cap);
      }
    }

    // Checkered Start/Finish line + F1 5-light gantry at pts[0] (long North main straight facing plaza!)
    const startPt = pts[0];
    const startTan = pts[1].clone().sub(pts[n - 1]).normalize();
    const startYaw = Math.atan2(startTan.x, startTan.z);

    const startGroup = new THREE.Group();
    startGroup.position.set(startPt.x, 0, startPt.z);
    startGroup.rotation.y = startYaw;

    const chkC = document.createElement('canvas');
    chkC.width = 256;
    chkC.height = 64;
    const chkCtx = chkC.getContext('2d')!;
    for (let cx = 0; cx < 16; cx++) {
      for (let cy = 0; cy < 4; cy++) {
        chkCtx.fillStyle = (cx + cy) % 2 === 0 ? '#F4EFE6' : '#14171C';
        chkCtx.fillRect(cx * 16, cy * 16, 16, 16);
      }
    }
    const chkTex = this.trackTex(new THREE.CanvasTexture(chkC));
    chkTex.colorSpace = THREE.SRGBColorSpace;
    const chkLine = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(halfWidth * 1.98, 2.0)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: chkTex, roughness: 0.78 }))
    );
    chkLine.rotation.x = -Math.PI / 2;
    chkLine.position.y = 0.145;
    startGroup.add(chkLine);

    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 6.4, 0.6)), steelMat);
      leg.position.set(sx * (halfWidth + 1.15), 3.2, 0);
      leg.castShadow = true;
      startGroup.add(leg);

      // Stone pedestal plinth & brass base collar anchoring gantry legs
      const legPlinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.12, 0.72, 1.12)), stoneMat);
      legPlinth.position.set(sx * (halfWidth + 1.15), 0.36, 0);
      legPlinth.castShadow = true;
      freezeObj(legPlinth);
      startGroup.add(legPlinth);

      // Diagonal gusset brace tying leg to overhead bridge
      const gusset = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 1.4, 0.38)), steelMat);
      gusset.position.set(sx * (halfWidth + 0.52), 5.6, 0);
      gusset.rotation.z = sx * 0.72;
      freezeObj(gusset);
      startGroup.add(gusset);
    }
    const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(halfWidth * 2 + 3.1, 0.88, 0.8)), steelMat);
    bridge.position.set(0, 6.25, 0);
    bridge.castShadow = true;
    startGroup.add(bridge);

    // Checkered Start/Finish Banner Arch spanning overhead
    const checkerArchTex = this.trackTex(makeCheckeredBannerTexture(18, 2));
    const checkerArchMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: checkerArchTex,
        roughness: 0.55,
        metalness: 0.08,
        side: THREE.DoubleSide,
      })
    );
    const archSpanR = halfWidth + 1.15;
    const archBand = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(archSpanR, 0.24, 8, 36, Math.PI)),
      steelMat
    );
    archBand.scale.set(1, 0.42, 1);
    archBand.position.set(0, 6.45, 0);
    freezeObj(archBand);
    startGroup.add(archBand);

    // Vertical checkered banner wraps on both gantry faces
    const chkWrapFront = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(halfWidth * 2 + 2.6, 0.72)),
      checkerArchMat
    );
    chkWrapFront.position.set(0, 6.25, 0.42);
    freezeObj(chkWrapFront);
    startGroup.add(chkWrapFront);
    const chkWrapBack = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(halfWidth * 2 + 2.6, 0.72)),
      checkerArchMat
    );
    chkWrapBack.position.set(0, 6.25, -0.42);
    chkWrapBack.rotation.y = Math.PI;
    freezeObj(chkWrapBack);
    startGroup.add(chkWrapBack);

    // Checkered vertical pillar sleeves + festive corner flagpoles
    const pillarWrapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: checkerArchTex, roughness: 0.6 })
    );
    for (const sx of [-1, 1]) {
      const sleeve = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.68, 2.2, 0.68)), pillarWrapMat);
      sleeve.position.set(sx * (halfWidth + 1.15), 2.8, 0);
      freezeObj(sleeve);
      startGroup.add(sleeve);

      const fPole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.1, 6)), steelMat);
      fPole.position.set(sx * (halfWidth + 1.15), 7.65, 0);
      freezeObj(fPole);
      startGroup.add(fPole);
      const pennant = new THREE.Mesh(
        this.trackGeo(new THREE.PlaneGeometry(1.15, 0.56, 3, 1)),
        sx < 0 ? curbRedMat : this.trackMat(new THREE.MeshStandardMaterial({ color: '#D4A259', side: THREE.DoubleSide, roughness: 0.5 }))
      );
      pennant.position.set(sx * (halfWidth + 1.15) + sx * 0.58, 8.35, 0);
      startGroup.add(pennant);
      this.banners.push({ mesh: pennant, baseRotY: 0, phase: sx * 1.1 });
    }

    for (let l = 0; l < 5; l++) {
      const pod = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.64, 0.94, 0.42)), steelMat);
      const lx = (l - 2) * 1.16;
      pod.position.set(lx, 5.38, 0);
      startGroup.add(pod);

      const lm = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#2B1414',
          emissive: new THREE.Color('#C24136'),
          emissiveIntensity: 0.08,
          roughness: 0.25,
          toneMapped: false,
        })
      );
      this.gantryLights.push(lm);

      const lensGeo = this.trackGeo(new THREE.CircleGeometry(0.21, 12));
      const fLens = new THREE.Mesh(lensGeo, lm);
      fLens.position.set(lx, 5.38, 0.23);
      startGroup.add(fLens);
      const bLens = new THREE.Mesh(lensGeo, lm);
      bLens.position.set(lx, 5.38, -0.23);
      bLens.rotation.y = Math.PI;
      startGroup.add(bLens);
    }

    const gpSign = this.createSignBoard('NİLFCON KARTİNG GP', 'F1 Pisti · Başlangıç / Bitiş', 6.8, 1.4, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    gpSign.position.set(0, 7.36, 0);
    startGroup.add(gpSign);
    g.add(startGroup);

    // ─── Dedicated Pit Lane Apron + Pit Wall (south side of main straight) ──
    const pitCenterX = GOKART_TRACK_CENTER.x;
    const pitLaneZ = startPt.z + halfWidth + 4.4; // z ≈ 47.5, cleanly beside main straight
    const pitLane = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(50.0, 0.12, 8.2)), pitAsphaltMat);
    pitLane.position.set(pitCenterX, 0.04, pitLaneZ);
    pitLane.receiveShadow = true;
    g.add(pitLane);

    // Pit divider curb wall with glowing brass cap and finished bollard end caps
    const pitWallZ = startPt.z + halfWidth + 0.48;
    const pitWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(26.0, 0.65, 0.45)), curbWhiteMat);
    pitWall.position.set(pitCenterX, 0.34, pitWallZ);
    pitWall.castShadow = true;
    pitWall.receiveShadow = true;
    g.add(pitWall);
    const pitWallCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(26.0, 0.12, 0.52)), curbRedMat);
    pitWallCap.position.set(pitCenterX, 0.71, pitWallZ);
    g.add(pitWallCap);

    const pitEndCapGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 0.84, 12));
    const pitEndCapTopGeo = this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8));
    for (const endDir of [-1, 1]) {
      const endX = pitCenterX + endDir * 13.0;
      const endCap = new THREE.Mesh(pitEndCapGeo, steelMat);
      endCap.position.set(endX, 0.42, pitWallZ);
      endCap.castShadow = true;
      endCap.receiveShadow = true;
      g.add(endCap);
      const endTop = new THREE.Mesh(pitEndCapTopGeo, curbRedMat);
      endTop.position.set(endX, 0.86, pitWallZ);
      g.add(endTop);
    }

    // Painted pit stall divider lines (8 pit boxes across the 50m pit lane)
    const stallLineGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.02, 4.6));
    for (let s = 0; s < 9; s++) {
      const line = new THREE.Mesh(stallLineGeo, curbWhiteMat);
      line.position.set(pitCenterX - 18.0 + s * 4.5, 0.11, pitLaneZ + 1.3);
      g.add(line);
    }

    // ─── 8 Detailed Parked 3D F1 Go-Karts Lined Along the Pit Lane ─────────
    const kartColors = [
      '#C24136', // NilfCon Kırmızısı
      '#2D5447', // Çam Yeşili
      '#D4A259', // Antik Pirinç
      '#324A5F', // Boğaz Çeliği
      '#9C4A2F', // Bakır Kestane
      '#F4EFE6', // Kış Fildişi
      '#6B3FA0', // Gece Moru
      '#2A9D8F', // Kış Turkuazı
    ];
    const pitKartSlots: readonly [number, number][] = [
      [pitCenterX - 15.75, pitLaneZ + 1.3],
      [pitCenterX - 11.25, pitLaneZ + 1.3],
      [pitCenterX - 6.75, pitLaneZ + 1.3],
      [pitCenterX - 2.25, pitLaneZ + 1.3],
      [pitCenterX + 2.25, pitLaneZ + 1.3],
      [pitCenterX + 6.75, pitLaneZ + 1.3],
      [pitCenterX + 11.25, pitLaneZ + 1.3],
      [pitCenterX + 15.75, pitLaneZ + 1.3],
    ];
    pitKartSlots.forEach(([kx, kz], kIdx) => {
      const pos = new THREE.Vector3(kx, 0.1, kz);
      const kart = this.createParkedGoKart(kartColors[kIdx % kartColors.length]);
      kart.position.copy(pos);
      kart.rotation.y = Math.PI / 2; // Facing East (+X) out of pit lane toward Turn 1!
      g.add(kart);

      this.parkedKarts.push(kart);
      this.parkedKartPositions.push(pos.clone());
    });

    // Infield pit garage & 2-story Race Control Timing Tower behind pit lane (z ≈ 56.5)
    const pit = new THREE.Group();
    const pitGarageZ = 56.5;
    pit.position.set(pitCenterX, 0, pitGarageZ);
    pit.rotation.y = Math.PI; // Open bay & glowing windows face North toward pit lane & main straight!

    const pitBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(20.0, 3.8, 7.2)), stoneMat);
    pitBase.position.y = 1.9;
    pitBase.castShadow = true;
    pitBase.receiveShadow = true;
    pit.add(pitBase);

    const pitBay = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.8, 2.55, 0.2)), this.warmWindowMat);
    pitBay.position.set(0, 1.55, 3.68);
    pit.add(pitBay);

    const pitRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(21.2, 0.4, 8.4)), darkWoodMat);
    pitRoof.position.y = 3.98;
    pitRoof.castShadow = true;
    pit.add(pitRoof);
    const pitSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(21.0, 0.18, 8.2)), snowMat);
    pitSnow.position.y = 4.24;
    pit.add(pitSnow);

    const towerBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.0, 6.8, 4.0)), steelMat);
    towerBase.position.set(-12.2, 3.4, 0);
    towerBase.castShadow = true;
    pit.add(towerBase);
    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.8, 2.5, 4.8)), this.warmWindowMat);
    cabin.position.set(-12.2, 8.0, 0);
    pit.add(cabin);
    const cabinRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.3, 0.38, 5.3)), steelMat);
    cabinRoof.position.set(-12.2, 9.42, 0);
    pit.add(cabinRoof);
    const cabinSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.2, 5.2)), snowMat);
    cabinSnow.position.set(-12.2, 9.7, 0);
    pit.add(cabinSnow);

    this.timingBeacon.position.set(-12.2, 10.25, 0);
    const bPole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 0.9, 6)), steelMat);
    this.timingBeacon.add(bPole);
    const bBulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 8, 6)), this.emberMat);
    bBulb.position.y = 0.5;
    this.timingBeacon.add(bBulb);
    pit.add(this.timingBeacon);

    this.addWarmLight(pit, '#FFBE6B', 3.2, 26, 0, 3.4, 5.8);
    g.add(pit);

    // ─── Covered Spectator Grandstand Overlooking Main Straight ─────────────
    // Positioned cleanly North of the main straight, East of the start gantry
    // so the plaza-to-start-line pedestrian approach remains 100% open!
    const gsX = pitCenterX + 19; // x = -69
    const gsZ = 24.6; // North of tire barrier (z ≈ 31.5) & South of Kahvehane (z ≈ 10)
    const gsW = 18.0;
    const gsD = 5.4;
    const grandstand = new THREE.Group();
    grandstand.name = 'GoKart_Grandstand';
    grandstand.position.set(gsX, 0, gsZ);

    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.28 })
    );
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 4, 2));
    const pineBenchMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.72 }));

    // Stone stepped foundation plinth
    const gsPlinth = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW + 0.6, 0.45, gsD + 0.4)), stoneMat);
    gsPlinth.position.y = 0.225;
    gsPlinth.castShadow = true;
    gsPlinth.receiveShadow = true;
    freezeObj(gsPlinth);
    grandstand.add(gsPlinth);

    // 4 tiered wooden spectator benches with alternating festival cushions
    const benchColors = [curbRedMat, pineBenchMat, curbRedMat, pineBenchMat];
    for (let row = 0; row < 4; row++) {
      const ry = 0.72 + row * 0.62;
      const rz = 1.45 - row * 1.15;
      const riser = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW - 0.6, 0.56 + row * 0.62, 1.05)), stoneMat);
      riser.position.set(0, (0.56 + row * 0.62) * 0.5 + 0.2, rz);
      riser.castShadow = true;
      riser.receiveShadow = true;
      freezeObj(riser);
      grandstand.add(riser);

      const plank = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW - 0.5, 0.11, 0.52)), darkWoodMat);
      plank.position.set(0, ry + 0.12, rz);
      plank.castShadow = true;
      freezeObj(plank);
      grandstand.add(plank);

      const cushion = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW - 0.9, 0.06, 0.44)), benchColors[row]);
      cushion.position.set(0, ry + 0.2, rz);
      freezeObj(cushion);
      grandstand.add(cushion);

      const backrest = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW - 0.6, 0.28, 0.08)), darkWoodMat);
      backrest.position.set(0, ry + 0.46, rz - 0.28);
      freezeObj(backrest);
      grandstand.add(backrest);

      // Register interactive spectator seats on rows 0, 1, 2 facing South (+Z) toward the main straight
      if (row <= 2) {
        const seatCols = row === 0 ? [-6.0, 0, 6.0] : row === 1 ? [-4.0, 4.0] : [0];
        seatCols.forEach((lx, cIdx) => {
          this.grandstandSeats.push({
            id: `gp_tribune_r${row + 1}_c${cIdx + 1}`,
            label: `GP Tribünü · Sıra ${row + 1}`,
            position: new THREE.Vector3(gsX + lx, ry + 0.22, gsZ + rz),
            rotationY: 0, // Face South (+Z) directly overlooking the main straight & start gantry
          });
        });
      }
    }

    // Back wall windshield & steel framing
    const gsBackWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW, 5.2, 0.28)), stoneMat);
    gsBackWall.position.set(0, 2.85, -gsD * 0.5 + 0.14);
    gsBackWall.castShadow = true;
    freezeObj(gsBackWall);
    grandstand.add(gsBackWall);

    // Side & rear structural steel canopy columns + wrought-iron front safety rail
    const colGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 5.4, 0.28));
    for (const cx of [-8.8, -4.4, 0, 4.4, 8.8]) {
      const rearCol = new THREE.Mesh(colGeo, steelMat);
      rearCol.position.set(cx, 2.95, -gsD * 0.5 + 0.18);
      freezeObj(rearCol);
      grandstand.add(rearCol);

      if (cx === -8.8 || cx === 8.8 || cx === 0) {
        const frontCol = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 5.75, 0.24)), steelMat);
        frontCol.position.set(cx, 3.05, gsD * 0.5 - 0.2);
        frontCol.castShadow = true;
        freezeObj(frontCol);
        grandstand.add(frontCol);
      }
    }

    // Front wrought-iron balustrade overlooking main straight
    const frontRailTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW - 0.4, 0.08, 0.08)), steelMat);
    frontRailTop.position.set(0, 1.48, gsD * 0.5 - 0.22);
    freezeObj(frontRailTop);
    grandstand.add(frontRailTop);
    const frontRailPostGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 1.05, 0.06));
    for (let px = -8; px <= 8; px += 2) {
      const fp = new THREE.Mesh(frontRailPostGeo, steelMat);
      fp.position.set(px, 0.96, gsD * 0.5 - 0.22);
      freezeObj(fp);
      grandstand.add(fp);
    }

    // Side end balustrades & small access steps
    for (const sx of [-1, 1]) {
      for (let st = 0; st < 2; st++) {
        const step = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.6, 0.22, 1.4)), stoneMat);
        step.position.set(sx * (gsW * 0.5 + 0.45 + st * 0.55), 0.34 - st * 0.16, 1.6);
        freezeObj(step);
        grandstand.add(step);
      }
    }

    // Cantilevered pitched slate canopy roof with thick snow cap & brass fascia trim
    const gsRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW + 1.4, 0.28, gsD + 1.9)), slateMat);
    gsRoof.position.set(0, 5.75, 0.35);
    gsRoof.rotation.x = 0.16;
    gsRoof.castShadow = true;
    gsRoof.receiveShadow = true;
    freezeObj(gsRoof);
    grandstand.add(gsRoof);

    const gsSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW + 1.2, 0.16, gsD + 1.6)), snowMat);
    gsSnow.position.set(0, 5.95, 0.35);
    gsSnow.rotation.x = 0.16;
    freezeObj(gsSnow);
    grandstand.add(gsSnow);

    const gsTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(gsW + 1.45, 0.14, 0.12)), brassMat);
    gsTrim.position.set(0, 5.22, gsD * 0.5 + 1.22);
    freezeObj(gsTrim);
    grandstand.add(gsTrim);

    // Grandstand header sign facing South toward track & viewers
    const gsSign = this.createSignBoard('TRİBÜN A · NİLFCON GP', 'Ana Düzlük Seyirci Tribünü', 6.4, 1.15, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    gsSign.position.set(0, 6.28, gsD * 0.5 + 0.9);
    grandstand.add(gsSign);

    // Warm brass canopy pendant lamps + frosted icicles along front canopy lip
    for (const lx of [-6.2, -2.0, 2.0, 6.2]) {
      const bulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.16, 8, 6)), this.warmBulbMat);
      bulb.position.set(lx, 5.18, 1.6);
      freezeObj(bulb);
      grandstand.add(bulb);
    }
    const gsIcicles: { x: number; y: number; z: number; len: number; rad: number; yaw?: number }[] = [];
    this.pushIcicleLine(gsIcicles, -gsW * 0.5, 5.16, gsD * 0.5 + 1.22, gsW * 0.5, 5.16, gsD * 0.5 + 1.22, 20, 9);
    grandstand.add(this.createIcicleInstancedMesh(gsIcicles));

    this.addWarmLight(grandstand, '#FFBE6B', 2.4, 22, 0, 4.6, 2.4);
    g.add(grandstand);

    this.group.add(g);

    // Collision on infield pit garage & covered grandstand (track lane remains 100% open!)
    collision?.addBox({
      id: 'gokart_pit_garage',
      minX: pitCenterX - 10.5,
      maxX: pitCenterX + 14.8,
      minZ: pitGarageZ - 4.0,
      maxZ: pitGarageZ + 4.0,
      maxY: 10.5,
    });
    collision?.addBox({
      id: 'gokart_grandstand',
      minX: gsX - gsW * 0.5 - 0.4,
      maxX: gsX + gsW * 0.5 + 0.4,
      minZ: gsZ - gsD * 0.5 - 0.3,
      maxZ: gsZ + gsD * 0.5 + 0.3,
      maxY: 6.8,
    });
  }

  // ─── 3. NİLFCON BUZ PATENİ PİSTİ (68, 0, 4) — Grand oval 16×20m ───────────
  private buildIceSkatingRink(collision?: SpatialCollision): void {
    const c = VENUES.iceskating.center;
    const g = new THREE.Group();
    g.name = 'Venue_IceSkating';
    g.position.set(c.x, c.y, c.z);

    const rx = 16.0;
    const rz = 20.0;

    const iceMat = this.trackMat(
      PBRTextureFactory.createMaterial('ice', 5, 6, {
        roughness: 0.14,
        metalness: 0.18,
      })
    );
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2.5, 2));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const ironMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1C2128', metalness: 0.72, roughness: 0.44 }));
    const rimCapMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.45 }));
    const glassBoardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#E6F4F9',
        transparent: true,
        opacity: 0.34,
        roughness: 0.1,
        metalness: 0.22,
      })
    );

    const iceDisc = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1, 1, 0.14, 56)), iceMat);
    iceDisc.scale.set(rx, 1, rz);
    iceDisc.position.y = 0.05;
    iceDisc.receiveShadow = true;
    g.add(iceDisc);

    // Center NilfCon snowflake crest disc on ice
    const crestC = document.createElement('canvas');
    crestC.width = 512;
    crestC.height = 512;
    const ctx = crestC.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(45, 84, 71, 0.72)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(256, 256, 210, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(194, 65, 54, 0.20)';
    ctx.beginPath();
    ctx.arc(256, 256, 198, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(244, 239, 230, 0.88)';
    ctx.lineWidth = 8;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(a) * 35, 256 + Math.sin(a) * 35);
      ctx.lineTo(256 + Math.cos(a) * 165, 256 + Math.sin(a) * 165);
      ctx.stroke();
    }
    ctx.fillStyle = '#1C2128';
    ctx.font = 'bold 58px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NİLFCON', 256, 240);
    ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#C24136';
    ctx.fillText('2027', 256, 290);

    const crestTex = this.trackTex(new THREE.CanvasTexture(crestC));
    crestTex.colorSpace = THREE.SRGBColorSpace;
    const crestDisc = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(5.4, 40)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: crestTex, transparent: true, roughness: 0.2 }))
    );
    crestDisc.rotation.x = -Math.PI / 2;
    crestDisc.position.y = 0.135;
    g.add(crestDisc);

    // Oval wooden + glass dasher boards (leave WIDE open entrance gate on west side facing plaza!)
    const segs = 44;
    const boardGeo = this.trackGeo(new THREE.BoxGeometry(2.75, 0.95, 0.22));
    const capGeo = this.trackGeo(new THREE.BoxGeometry(2.8, 0.1, 0.3));
    const glassGeo = this.trackGeo(new THREE.BoxGeometry(2.7, 0.65, 0.08));

    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const x = Math.cos(ang) * rx;
      const z = Math.sin(ang) * rz;
      // Wide open west entrance gate (x < 0, |z| < 4.2m)
      if (x < -rx * 0.72 && Math.abs(z) < 4.2) continue;

      const tx = -Math.sin(ang) * rx;
      const tz = Math.cos(ang) * rz;
      const yaw = Math.atan2(tx, tz) + Math.PI / 2;

      const seg = new THREE.Group();
      seg.position.set(x, 0, z);
      seg.rotation.y = yaw;

      const board = new THREE.Mesh(boardGeo, plankMat);
      board.position.y = 0.48;
      board.castShadow = true;
      seg.add(board);

      const cap = new THREE.Mesh(capGeo, rimCapMat);
      cap.position.y = 0.98;
      seg.add(cap);

      const glass = new THREE.Mesh(glassGeo, glassBoardMat);
      glass.position.y = 1.35;
      seg.add(glass);

      g.add(seg);

      // Solid perimeter barrier collision so players cannot walk through glass dasher boards (West gate stays open)
      collision?.addCircle({
        id: `iceskating_barrier_${i}`,
        x: c.x + x,
        z: c.z + z,
        radius: 1.38,
        maxY: 2.2,
        walkable: false,
      });
    }

    // 8 perimeter light poles grounded on carved snow-capped stone pedestals + festoon bulbs
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 })
    );
    const poleTops: THREE.Vector3[] = [];
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 8));
    const pedGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.68, 0.76));
    const pedSnowGeo = this.trackGeo(new THREE.BoxGeometry(0.84, 0.12, 0.84));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(ang) * (rx + 0.85);
      const pz = Math.sin(ang) * (rz + 0.85);
      const ped = new THREE.Mesh(pedGeo, stoneMat);
      ped.position.set(px, 0.34, pz);
      ped.castShadow = true;
      freezeObj(ped);
      g.add(ped);
      const pSnow = new THREE.Mesh(pedSnowGeo, snowMat);
      pSnow.position.set(px, 0.72, pz);
      freezeObj(pSnow);
      g.add(pSnow);
      const pole = new THREE.Mesh(poleGeo, ironMat);
      pole.position.set(px, 3.6, pz);
      pole.castShadow = true;
      freezeObj(pole);
      g.add(pole);
      poleTops.push(new THREE.Vector3(px, 7.0, pz));
    }

    // Decorative snow-capped stone pedestals & brass lantern posts flanking wide West entrance gate
    for (const gz of [-4.6, 4.6]) {
      const gx = -rx - 0.32;
      const gPed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.15, 1.48, 1.15)), stoneMat);
      gPed.position.set(gx, 0.74, gz);
      gPed.castShadow = true;
      freezeObj(gPed);
      g.add(gPed);
      const gCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.32, 0.18, 1.32)), darkWoodMat);
      gCap.position.set(gx, 1.54, gz);
      freezeObj(gCap);
      g.add(gCap);
      const gSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.36, 0.12, 1.36)), snowMat);
      gSnow.position.set(gx, 1.66, gz);
      freezeObj(gSnow);
      g.add(gSnow);
      const gPost = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.1, 1.15, 8)), ironMat);
      gPost.position.set(gx, 2.24, gz);
      freezeObj(gPost);
      g.add(gPost);
      const gOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8)), this.warmBulbMat);
      gOrb.position.set(gx, 2.95, gz);
      freezeObj(gOrb);
      g.add(gOrb);
      const gFin = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.26, 0.24, 6)), brassMat);
      gFin.position.set(gx, 3.24, gz);
      freezeObj(gFin);
      g.add(gFin);

      collision?.addCircle({
        id: `ice_gate_post_${gz > 0 ? 's' : 'n'}`,
        x: c.x + gx,
        z: c.z + gz,
        radius: 0.72,
        maxY: 3.4,
        walkable: false,
      });
    }

    const cableMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.85 }));
    const bulbPts: THREE.Vector3[] = [];
    const rinkSpans: [number, number][] = [
      [0, 4],
      [1, 5],
      [2, 6],
      [3, 7],
      [0, 2],
      [4, 6],
    ];
    for (const [aIdx, bIdx] of rinkSpans) {
      const a = poleTops[aIdx];
      const b = poleTops[bIdx];
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= 1.45;
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      g.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(curve, 16, 0.022, 5, false)), cableMat));
      for (let k = 1; k < 12; k++) {
        const bp = curve.getPoint(k / 12);
        bp.y -= 0.12;
        bulbPts.push(bp);
      }
    }
    const bulbInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.SphereGeometry(0.12, 7, 5)),
      this.warmBulbMat,
      bulbPts.length
    );
    const dummy = new THREE.Object3D();
    const icePalette = [new THREE.Color('#F4EFE6'), new THREE.Color('#FFD88A'), new THREE.Color('#D4A259')];
    bulbPts.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);
      bulbInst.setColorAt(idx, icePalette[idx % icePalette.length]);
    });
    bulbInst.instanceMatrix.needsUpdate = true;
    if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
    g.add(bulbInst);
    this.rinkBulbInsts.push(bulbInst);

    // Cozy skate rental chalet booth rotated 180° (-Math.PI / 2) so its open counter,
    // striped awning, glowing storefront, and bench face DIRECTLY toward the central plaza!
    const chalet = new THREE.Group();
    chalet.position.set(-rx - 4.2, 0, 7.6);
    chalet.rotation.y = -Math.PI / 2;

    const cBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.0, 3.2, 4.0)), plankMat);
    cBody.position.y = 1.6;
    cBody.castShadow = true;
    chalet.add(cBody);
    const cWin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 1.4, 0.06)), this.warmWindowMat);
    cWin.position.set(0, 1.7, 2.08);
    chalet.add(cWin);
    const cCounter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.2, 0.16, 0.85)), darkWoodMat);
    cCounter.position.set(0, 1.05, 2.42);
    chalet.add(cCounter);

    const cAwningMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 3, 1));
    const cAwning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.8, 0.12, 1.5)), cAwningMat);
    cAwning.position.set(0, 2.72, 2.65);
    cAwning.rotation.x = 0.28;
    cAwning.castShadow = true;
    chalet.add(cAwning);

    // Wrap PI/4-rotated pyramid roof inside a scaled parent Group so the roof stays a crisp symmetric rectangle (no parallelogram skew!)
    const cRoofWrap = new THREE.Group();
    cRoofWrap.position.y = 4.3;
    cRoofWrap.scale.set(1.12, 1, 0.82);
    const cRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(5.0, 2.25, 4)), slateMat);
    cRoof.rotation.y = Math.PI / 4;
    cRoof.castShadow = true;
    cRoofWrap.add(cRoof);
    const cSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(5.04, 2.22, 4)), snowMat);
    cSnow.position.y = 0.08;
    cSnow.rotation.y = Math.PI / 4;
    cRoofWrap.add(cSnow);
    chalet.add(cRoofWrap);

    // Decorative chalet corner timber posts
    const chCornerGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 3.28, 0.28));
    for (const sx of [-3.0, 3.0]) {
      for (const sz of [-2.0, 2.0]) {
        const cp = new THREE.Mesh(chCornerGeo, darkWoodMat);
        cp.position.set(sx, 1.64, sz);
        freezeObj(cp);
        chalet.add(cp);
      }
    }

    // Frosted icicles flush along chalet awning lip and all 4 rectangular roof eaves (x = ±3.96, z = ±2.90, y = 3.17)
    const chIcicles: { x: number; y: number; z: number; len: number; rad: number; yaw?: number }[] = [];
    this.pushIcicleLine(chIcicles, -2.3, 2.48, 3.36, 2.3, 2.48, 3.36, 9, 2);
    this.pushIcicleLine(chIcicles, -3.76, 3.17, 2.86, 3.76, 3.17, 2.86, 11, 5);
    this.pushIcicleLine(chIcicles, -3.76, 3.17, -2.86, 3.76, 3.17, -2.86, 10, 8);
    this.pushIcicleLine(chIcicles, -3.92, 3.17, -2.72, -3.92, 3.17, 2.72, 8, 12);
    this.pushIcicleLine(chIcicles, 3.92, 3.17, -2.72, 3.92, 3.17, 2.72, 8, 14);
    chalet.add(this.createIcicleInstancedMesh(chIcicles));

    // Mount Buz Pisti sign cleanly flush against the front roof fascia (eave reaches z = 2.90m)
    const sign = this.createSignBoard('NİLFCON BUZ PİSTİ', 'Paten Kiralama & Serbest Kayış', 5.8, 1.45, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 3.62, 3.08);
    chalet.add(sign);
    const chSignBeamGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.16, 2.2));
    for (const bx of [-2.4, 2.4]) {
      const bm = new THREE.Mesh(chSignBeamGeo, darkWoodMat);
      bm.position.set(bx, 3.68, 3.16);
      freezeObj(bm);
      chalet.add(bm);
    }

    const bench = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 0.14, 0.6)), darkWoodMat);
    bench.position.set(0, 0.48, 3.55);
    chalet.add(bench);

    this.addWarmLight(chalet, '#F4EFE6', 2.4, 20, 0, 2.6, 4.0);
    g.add(chalet);
    this.addWarmLight(g, '#F4EFE6', 2.8, 30, 0, 6.2, 0);
    this.group.add(g);

    collision?.addBox({
      id: 'iceskating_chalet',
      minX: c.x - rx - 6.3,
      maxX: c.x - rx - 2.1,
      minZ: c.z + 4.5,
      maxZ: c.z + 10.7,
      maxY: 6.0,
    });
  }

  // ─── 4. NİLFCON BOKS RİNGİ (-60, 0, -56) ──────────────────────────────────
  private buildBoxingRing(collision?: SpatialCollision): void {
    const c = VENUES.boxing.center;
    const rotY = BOXING_RING_ROTATION_Y; // Face SE toward central plaza
    const g = new THREE.Group();
    g.name = 'Venue_Boxing';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotY;

    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 2, 1));
    const steelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1C2128', metalness: 0.82, roughness: 0.36 }));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.9, roughness: 0.24 }));
    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.55 }));
    const emeraldMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.55 }));
    const ivoryMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.6 }));

    // Canvas ring mat texture
    const matC = document.createElement('canvas');
    matC.width = 512;
    matC.height = 512;
    const mCtx = matC.getContext('2d')!;
    mCtx.fillStyle = '#E6E0D6';
    mCtx.fillRect(0, 0, 512, 512);
    mCtx.strokeStyle = '#1C2128';
    mCtx.lineWidth = 22;
    mCtx.strokeRect(24, 24, 464, 464);
    mCtx.strokeStyle = '#C24136';
    mCtx.lineWidth = 10;
    mCtx.beginPath();
    mCtx.arc(256, 256, 120, 0, Math.PI * 2);
    mCtx.stroke();
    mCtx.fillStyle = '#14171C';
    mCtx.font = 'bold 54px "Segoe UI", system-ui, sans-serif';
    mCtx.textAlign = 'center';
    mCtx.textBaseline = 'middle';
    mCtx.fillText('NİLFCON', 256, 244);
    mCtx.fillStyle = '#C24136';
    mCtx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    mCtx.fillText('BOKS RİNGİ', 256, 294);
    const matTex = this.trackTex(new THREE.CanvasTexture(matC));
    matTex.colorSpace = THREE.SRGBColorSpace;

    // Elevated ring platform (9×9m)
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(9.2, 0.9, 9.2)), darkWoodMat);
    base.position.y = 0.45;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const canvasTop = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(8.9, 0.12, 8.9)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.72 }))
    );
    canvasTop.position.y = 0.94;
    canvasTop.receiveShadow = true;
    g.add(canvasTop);

    // Wide accessible entry stairs on plaza-facing front (+Z)
    for (let s = 0; s < 3; s++) {
      const stair = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 0.3, 0.56)), steelMat);
      stair.position.set(0, 0.15 + s * 0.3, 5.55 - s * 0.42);
      stair.castShadow = true;
      stair.receiveShadow = true;
      g.add(stair);
    }

    const cornerDefs = [
      { x: -4.2, z: 4.2, mat: redMat },
      { x: 4.2, z: -4.2, mat: emeraldMat },
      { x: -4.2, z: -4.2, mat: ivoryMat },
      { x: 4.2, z: 4.2, mat: ivoryMat },
    ];
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 2.6, 12));
    for (const cp of cornerDefs) {
      const post = new THREE.Mesh(postGeo, cp.mat);
      post.position.set(cp.x, 1.9, cp.z);
      post.castShadow = true;
      g.add(post);

      const cap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.2, 10, 8)), brassMat);
      cap.position.set(cp.x, 3.25, cp.z);
      g.add(cap);
    }

    const ropeMats = [emeraldMat, ivoryMat, redMat];
    const ropeHeights = [1.5, 2.04, 2.58];
    const ropeGeo = this.trackGeo(new THREE.CylinderGeometry(0.042, 0.042, 8.4, 8));
    ropeGeo.rotateZ(Math.PI / 2);

    for (let r = 0; r < 3; r++) {
      const ry = ropeHeights[r];
      const rm = ropeMats[r];
      for (let side = 0; side < 4; side++) {
        const rope = new THREE.Mesh(ropeGeo, rm);
        const ang = (side * Math.PI) / 2;
        rope.position.set(Math.sin(ang) * 4.12, ry, Math.cos(ang) * 4.12);
        rope.rotation.y = ang;
        g.add(rope);
      }
    }

    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 6.8, 0.26));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 1));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const pedGeo = this.trackGeo(new THREE.BoxGeometry(0.95, 0.72, 0.95));
    const pedSnowGeo = this.trackGeo(new THREE.BoxGeometry(1.06, 0.14, 1.06));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx * 4.75, 3.4, sz * 4.75);
        leg.castShadow = true;
        freezeObj(leg);
        g.add(leg);

        // Snow-capped carved stone pedestal footing for each overhead truss corner
        const ped = new THREE.Mesh(pedGeo, stoneMat);
        ped.position.set(sx * 4.75, 0.36, sz * 4.75);
        ped.castShadow = true;
        freezeObj(ped);
        g.add(ped);
        const pSnow = new THREE.Mesh(pedSnowGeo, snowMat);
        pSnow.position.set(sx * 4.75, 0.78, sz * 4.75);
        freezeObj(pSnow);
        g.add(pSnow);
      }
    }

    // Brass corner turnbuckle hardware & platform apron trim plates
    const apronTrimGeo = this.trackGeo(new THREE.BoxGeometry(9.32, 0.12, 0.08));
    for (let side = 0; side < 4; side++) {
      const a = (side * Math.PI) / 2;
      const trim = new THREE.Mesh(apronTrimGeo, brassMat);
      trim.position.set(Math.sin(a) * 4.62, 0.88, Math.cos(a) * 4.62);
      trim.rotation.y = a;
      freezeObj(trim);
      g.add(trim);
    }
    const tbGeo = this.trackGeo(new THREE.CylinderGeometry(0.035, 0.035, 0.42, 6));
    tbGeo.rotateZ(Math.PI / 2);
    for (const cp of cornerDefs) {
      for (const ry of ropeHeights) {
        const tb = new THREE.Mesh(tbGeo, brassMat);
        tb.position.set(cp.x * 0.94, ry, cp.z * 0.94);
        tb.rotation.y = Math.atan2(cp.x, cp.z) + Math.PI / 2;
        freezeObj(tb);
        g.add(tb);
      }
    }
    const trussH = this.trackGeo(new THREE.BoxGeometry(9.9, 0.38, 0.38));
    for (const sz of [-4.75, 4.75]) {
      const beam = new THREE.Mesh(trussH, steelMat);
      beam.position.set(0, 6.8, sz);
      g.add(beam);
    }
    for (const sx of [-4.75, 4.75]) {
      const beam = new THREE.Mesh(trussH, steelMat);
      beam.rotation.y = Math.PI / 2;
      beam.position.set(sx, 6.8, 0);
      g.add(beam);
    }
    for (const lx of [-2.0, 2.0]) {
      for (const lz of [-2.0, 2.0]) {
        const bulb = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.38, 0.34, 10)), this.warmBulbMat);
        bulb.position.set(lx, 6.38, lz);
        g.add(bulb);
      }
    }

    // Brass gong stand on pedestal (exposed world position!)
    const gongLocal = { x: -5.6, z: 3.1 };
    const bellStand = new THREE.Group();
    bellStand.position.set(gongLocal.x, 0, gongLocal.z);
    const ped = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.72, 1.2, 0.72)), darkWoodMat);
    ped.position.y = 0.6;
    bellStand.add(ped);
    const bell = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.09, 0.28, 0.34, 14)), brassMat);
    bell.position.y = 1.38;
    bellStand.add(bell);
    g.add(bellStand);
    const gongW = localToWorld(c.x, c.z, rotY, gongLocal.x, gongLocal.z);
    this.gongPosition.set(gongW.x, 1.38, gongW.z);

    // Scoreboard above front truss
    const score = this.createSignBoard('NİLFCON BOKS RİNGİ', 'RAUND 1 · HAZIR', 5.2, 1.5, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#C24136',
      titleColor: '#F4EFE6',
    });
    score.position.set(0, 7.25, 4.85);
    g.add(score);

    // Dedicated Solo Training Corner right beside the ring's SE corner (no rope/post/stair clipping!)
    const bagLocal = BOXING_BAG_FRAME_LOCAL;
    const bagHangX = BOXING_BAG_HANG_OFFSET_X;
    const bagFrame = new THREE.Group();
    bagFrame.name = 'BoxingTrainingCorner';
    bagFrame.position.set(bagLocal.x, 0, bagLocal.z);

    // Dark rubberized gym mat grounding the dedicated training corner
    const trainingMat = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(2.6, 0.06, 2.6)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#1A1E24', roughness: 0.92, metalness: 0.04 }))
    );
    trainingMat.position.set(-0.15, 0.03, 0);
    trainingMat.receiveShadow = true;
    bagFrame.add(trainingMat);

    const bfBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.75, 0.16, 1.75)), steelMat);
    bfBase.position.y = 0.08;
    bagFrame.add(bfBase);
    const bfPost = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.2, 3.05, 0.2)), steelMat);
    bfPost.position.set(0.65, 1.525, 0);
    bfPost.castShadow = true;
    bagFrame.add(bfPost);
    const bfArm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.18, 0.18, 0.18)), steelMat);
    bfArm.position.set(0.12, 2.96, 0);
    bagFrame.add(bfArm);
    const bfChain = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.42, 6)), brassMat);
    bfChain.position.set(bagHangX, 2.74, 0);
    bagFrame.add(bfChain);
    const heavyBag = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.32, 1.38, 14)), redMat);
    heavyBag.name = 'BoxingHeavyBagStatic';
    heavyBag.position.set(bagHangX, BOXING_BAG_CENTER_Y, 0);
    heavyBag.castShadow = true;
    bagFrame.add(heavyBag);
    g.add(bagFrame);
    this.heavyBagPosition.copy(getBoxingHeavyBagPosition());

    this.addWarmLight(g, '#F4EFE6', 3.4, 24, 0, 5.8, 0);
    // Subtle warm light illuminating the east/plaza-facing entrance stairs
    this.addWarmLight(g, '#FFCF88', 2.8, 16, 0, 2.8, 6.0);
    this.group.add(g);

    collision?.addBox({
      id: 'boxing_ring_platform',
      minX: c.x - 4.75,
      maxX: c.x + 4.75,
      minZ: c.z - 4.75,
      maxZ: c.z + 4.75,
      maxY: 3.5,
    });
  }

  // ─── 5. NİLFCON KARTOPU ARENASI (64, 0, -56) — 2x larger (r ≈ 20m) ────────
  private buildSnowballArena(collision?: SpatialCollision): void {
    const c = VENUES.snowball.center;
    // Align entrance arch and snow wall gap DIRECTLY toward central plaza walkway {x: 0, z: 12}
    const rotY = Math.atan2(0 - c.x, 12 - c.z);
    const g = new THREE.Group();
    g.name = 'Venue_Snowball';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotY;

    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 3, 3));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 1.8, 1.8));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2, 2));
    const redBannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.75, side: THREE.DoubleSide })
    );
    const pineBannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.75, side: THREE.DoubleSide })
    );
    const carrotMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#E07A5F', roughness: 0.65 }));
    const coalMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.85 }));

    const arenaR = 20.0;
    // Low circular packed-snow perimeter bank segments leaving wide 9m open entrance facing plaza (+Z)
    const rimCount = 24;
    const bankGeo = this.trackGeo(new THREE.BoxGeometry(5.1, 1.25, 1.4));
    for (let i = 0; i < rimCount; i++) {
      const ang = (i / rimCount) * Math.PI * 2;
      const rx = Math.sin(ang) * arenaR;
      const rz = Math.cos(ang) * arenaR;
      // Leave generous open front entrance (z > 0, |x| < 5.6)
      if (rz > arenaR * 0.7 && Math.abs(rx) < 5.8) continue;

      const bank = new THREE.Mesh(bankGeo, snowMat);
      bank.position.set(rx, 0.55, rz);
      bank.rotation.y = ang;
      bank.castShadow = true;
      bank.receiveShadow = true;
      g.add(bank);
    }

    // Expanded tactical sculpted snow forts & barricade walls across 40m arena
    const walls: { x: number; z: number; w: number; rotY: number }[] = [
      { x: 0, z: -2.0, w: 8.2, rotY: 0 },
      { x: -8.6, z: 2.2, w: 6.4, rotY: 0.35 },
      { x: 8.6, z: 2.2, w: 6.4, rotY: -0.35 },
      { x: -7.5, z: -8.8, w: 6.8, rotY: -0.22 },
      { x: 7.5, z: -8.8, w: 6.8, rotY: 0.22 },
      { x: 0, z: -12.6, w: 7.2, rotY: 0 },
      { x: -12.4, z: -3.2, w: 5.2, rotY: 0.9 },
      { x: 12.4, z: -3.2, w: 5.2, rotY: -0.9 },
    ];
    for (let wi = 0; wi < walls.length; wi++) {
      const w = walls[wi];
      const wall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w.w, 1.35, 1.05)), snowMat);
      wall.position.set(w.x, 0.68, w.z);
      wall.rotation.y = w.rotY;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
      const ridge = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.5, 0.54, w.w * 0.96, 8)), snowMat);
      ridge.rotation.z = Math.PI / 2;
      ridge.rotation.y = w.rotY;
      ridge.position.set(w.x, 1.35, w.z);
      g.add(ridge);

      // Solid snow-fort barricade colliders along each tactical cover wall
      const segCount = Math.max(2, Math.round(w.w / 1.8));
      for (let si = 0; si < segCount; si++) {
        const u = segCount === 1 ? 0 : (si / (segCount - 1) - 0.5) * (w.w - 1.1);
        const lx = w.x + Math.cos(w.rotY) * u;
        const lz = w.z - Math.sin(w.rotY) * u;
        const wp = localToWorld(c.x, c.z, rotY, lx, lz);
        collision?.addCircle({
          id: `snowball_wall_${wi}_${si}`,
          x: wp.x,
          z: wp.z,
          radius: 0.72,
          maxY: 1.5,
          walkable: false,
        });
      }
    }

    // Two elevated wooden watchtowers flanking arena back corners
    const towerSpecs = [
      { id: 'snowball_tw_left', x: -13.5, z: -10.5, bannerMat: redBannerMat },
      { id: 'snowball_tw_right', x: 13.5, z: -10.5, bannerMat: pineBannerMat },
    ];
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.28 })
    );
    const twPedGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.56, 0.68));
    const twPedSnowGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.12, 0.76));
    const xBraceGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 3.6, 0.11));
    for (const ts of towerSpecs) {
      const tw = new THREE.Group();
      tw.position.set(ts.x, 0, ts.z);

      for (const lx of [-1.25, 1.25]) {
        for (const lz of [-1.25, 1.25]) {
          const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.26, 4.8, 0.26)), darkWoodMat);
          leg.position.set(lx, 2.4, lz);
          leg.castShadow = true;
          freezeObj(leg);
          tw.add(leg);

          // Snow-capped stone footings grounding each watchtower corner leg
          const footing = new THREE.Mesh(twPedGeo, stoneMat);
          footing.position.set(lx, 0.28, lz);
          footing.castShadow = true;
          freezeObj(footing);
          tw.add(footing);
          const fSnow = new THREE.Mesh(twPedSnowGeo, snowMat);
          fSnow.position.set(lx, 0.6, lz);
          freezeObj(fSnow);
          tw.add(fSnow);
        }
      }
      // Timber cross-bracing on front & back watchtower bays
      for (const sz of [-1.25, 1.25]) {
        for (const dir of [-1, 1]) {
          const brace = new THREE.Mesh(xBraceGeo, darkWoodMat);
          brace.position.set(0, 2.25, sz);
          brace.rotation.z = dir * 0.62;
          freezeObj(brace);
          tw.add(brace);
        }
      }
      const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 0.28, 3.4)), plankMat);
      deck.position.y = 4.4;
      deck.castShadow = true;
      tw.add(deck);

      for (let side = 0; side < 4; side++) {
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 0.92, 0.16)), plankMat);
        const a = (side * Math.PI) / 2;
        rail.position.set(Math.sin(a) * 1.5, 4.98, Math.cos(a) * 1.5);
        rail.rotation.y = a;
        tw.add(rail);
      }

      const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.85, 1.85, 4)), slateMat);
      roof.position.y = 7.05;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      tw.add(roof);
      const rSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.92, 0.8, 4)), snowMat);
      rSnow.position.y = 7.55;
      rSnow.rotation.y = Math.PI / 4;
      tw.add(rSnow);

      const lantern = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.36, 0.48, 0.36)), this.warmWindowMat);
      lantern.position.set(0, 5.85, 0);
      tw.add(lantern);

      const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.07, 2.8, 6)), darkWoodMat);
      pole.position.set(0, 8.7, 0);
      tw.add(pole);

      const banner = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.9, 0.85, 4, 1)), ts.bannerMat);
      banner.position.set(0.95, 9.35, 0);
      tw.add(banner);
      this.banners.push({ mesh: banner, baseRotY: 0, phase: ts.x * 0.4 });

      g.add(tw);

      const twWorld = localToWorld(c.x, c.z, rotY, ts.x, ts.z);
      collision?.addCircle({ id: ts.id, x: twWorld.x, z: twWorld.z, radius: 2.0 });
    }

    // 5 charming multi-part snowman decoys
    const snowmanSpots = [
      { x: -10.5, z: 6.2, scarf: redBannerMat },
      { x: 10.5, z: 6.0, scarf: pineBannerMat },
      { x: 0, z: -15.5, scarf: redBannerMat },
      { x: -5.2, z: -5.2, scarf: pineBannerMat },
      { x: 5.2, z: -5.2, scarf: redBannerMat },
    ];
    for (let smIdx = 0; smIdx < snowmanSpots.length; smIdx++) {
      const sm = snowmanSpots[smIdx];
      const m = new THREE.Group();
      m.position.set(sm.x, 0, sm.z);
      const s1 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.68, 12, 10)), snowMat);
      s1.position.y = 0.56;
      s1.castShadow = true;
      m.add(s1);
      const s2 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.49, 12, 10)), snowMat);
      s2.position.y = 1.44;
      s2.castShadow = true;
      m.add(s2);
      const s3 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.34, 12, 10)), snowMat);
      s3.position.y = 2.08;
      s3.castShadow = true;
      m.add(s3);
      const scarf = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.33, 0.08, 6, 14)), sm.scarf);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = 1.8;
      m.add(scarf);
      const nose = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.065, 0.36, 8)), carrotMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 2.08, 0.42);
      m.add(nose);
      for (const ex of [-0.12, 0.12]) {
        const eye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.04, 6, 5)), coalMat);
        eye.position.set(ex, 2.2, 0.3);
        m.add(eye);
      }
      const hatBrim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.4, 0.4, 0.06, 12)), coalMat);
      hatBrim.position.y = 2.38;
      m.add(hatBrim);
      const hatTop = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.26, 0.42, 12)), coalMat);
      hatTop.position.y = 2.6;
      m.add(hatTop);
      g.add(m);

      const smWorld = localToWorld(c.x, c.z, rotY, sm.x, sm.z);
      collision?.addCircle({
        id: `snowball_snowman_${smIdx}`,
        x: smWorld.x,
        z: smWorld.z,
        radius: 0.78,
        maxY: 2.6,
        walkable: false,
      });
    }

    // Wide open timber entrance arch anchored on snow-capped stone pedestals
    for (const ax of [-5.2, 5.2]) {
      const gPed = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.22, 1.38, 1.22)), stoneMat);
      gPed.position.set(ax, 0.69, arenaR - 0.6);
      gPed.castShadow = true;
      freezeObj(gPed);
      g.add(gPed);
      const gSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.36, 0.16, 1.36)), snowMat);
      gSnow.position.set(ax, 1.44, arenaR - 0.6);
      freezeObj(gSnow);
      g.add(gSnow);

      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 4.8, 0.46)), darkWoodMat);
      post.position.set(ax, 2.4, arenaR - 0.6);
      post.castShadow = true;
      freezeObj(post);
      g.add(post);

      const postCollar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 0.16, 0.58)), brassMat);
      postCollar.position.set(ax, 4.58, arenaR - 0.6);
      freezeObj(postCollar);
      g.add(postCollar);

      const finialOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), this.warmBulbMat);
      finialOrb.position.set(ax, 5.02, arenaR - 0.6);
      freezeObj(finialOrb);
      g.add(finialOrb);
    }
    // Decorative snow-capped stone corner posts anchoring the front snow barricade walls
    for (const [bx, bz] of [
      [-11.8, 3.3],
      [11.8, 3.3],
      [-4.2, -2.0],
      [4.2, -2.0],
    ]) {
      const bollard = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.32, 0.4, 1.42, 8)), stoneMat);
      bollard.position.set(bx, 0.71, bz);
      bollard.castShadow = true;
      freezeObj(bollard);
      g.add(bollard);
      const bCap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.36, 10, 8)), snowMat);
      bCap.scale.set(1, 0.48, 1);
      bCap.position.set(bx, 1.48, bz);
      freezeObj(bCap);
      g.add(bCap);
    }
    const lintelBeam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.86, 0.34, 0.48)), darkWoodMat);
    lintelBeam.position.set(0, 4.58, arenaR - 0.6);
    lintelBeam.castShadow = true;
    freezeObj(lintelBeam);
    g.add(lintelBeam);

    const sign = this.createSignBoard('NİLFCON KARTOPU ARENASI', 'Kırmızı Takım vs Çam Takımı', 8.6, 1.58, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 5.38, arenaR - 0.6);
    g.add(sign);

    this.addWarmLight(g, '#F4EFE6', 2.8, 30, 0, 5.5, -2.5);
    this.group.add(g);
  }

  // ─── 6. NİLFCON KIŞ PANAYIRI (62, 0, 60) — Enterable 18m×16m striped tent ──
  private buildFairground(collision?: SpatialCollision): void {
    const c = VENUES.fairground.center;
    const rotY = (-Math.PI * 3) / 4; // Face NW toward central plaza
    const g = new THREE.Group();
    g.name = 'Venue_Fairground';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotY;

    const stripeMat = this.trackMat(
      PBRTextureFactory.createMaterial('tent_stripe', 4, 1, { side: THREE.DoubleSide })
    );
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 4, 4));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 }));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.55 }));

    const rx = 9.0; // 18m wide
    const rz = 8.0; // 16m deep

    // Interior warm plank floor disc + ornate glowing radial festival medallion inlay
    const floor = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1, 1, 0.14, 24)), plankMat);
    floor.scale.set(rx + 0.3, 1, rz + 0.3);
    floor.position.set(0, 0.05, 0);
    floor.receiveShadow = true;
    g.add(floor);

    const fairCarpetTex = this.trackTex(makeFairgroundCarpetTexture());
    const fairCarpetMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: fairCarpetTex,
        emissiveMap: fairCarpetTex,
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.18,
        transparent: true,
        roughness: 0.84,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const fairMedallion = new THREE.Mesh(this.trackGeo(new THREE.CircleGeometry(6.2, 32)), fairCarpetMat);
    fairMedallion.rotation.x = -Math.PI / 2;
    fairMedallion.position.set(0, 0.128, 0);
    fairMedallion.receiveShadow = true;
    freezeObj(fairMedallion);
    g.add(fairMedallion);

    // Warm brass floor accent ring inset around the medallion
    const floorRingMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.45,
        roughness: 0.32,
        metalness: 0.78,
      })
    );
    this.nightLightMaterials.push(floorRingMat);
    const floorRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(6.25, 0.06, 6, 40)), floorRingMat);
    floorRing.rotation.x = Math.PI / 2;
    floorRing.position.set(0, 0.13, 0);
    freezeObj(floorRing);
    g.add(floorRing);

    // Individual draped tent wall panels around perimeter, leaving WIDE open front arch (local +Z)!
    const wallPanels = 20;
    const wallH = 4.2;
    const panelGeo = this.trackGeo(new THREE.BoxGeometry(2.95, wallH, 0.2));
    for (let i = 0; i < wallPanels; i++) {
      const ang = (i / wallPanels) * Math.PI * 2;
      const lx = Math.sin(ang) * rx;
      const lz = Math.cos(ang) * rz;
      // Wide open front arch facing plaza (+Z): skip panels inside |x| < 3.9 && z > 0
      if (lz > 0 && Math.abs(lx) < 3.9) continue;

      const panel = new THREE.Mesh(panelGeo, stripeMat);
      panel.position.set(lx, wallH / 2, lz);
      panel.rotation.y = Math.atan2(lx / rx, lz / rz);
      panel.castShadow = true;
      panel.receiveShadow = true;
      g.add(panel);

      const pw = localToWorld(c.x, c.z, rotY, lx, lz);
      collision?.addCircle({ id: `fairground_wall_${i}`, x: pw.x, z: pw.z, radius: 1.05 });
    }

    // Dramatic red-cream striped conical big-top roof (DoubleSide so interior looks gorgeous!)
    const tentCone = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.08, 5.2, 24)), stripeMat);
    tentCone.scale.set(rx, 1, rz);
    tentCone.position.set(0, 6.65, 0);
    tentCone.castShadow = true;
    g.add(tentCone);

    const tentSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.42, 1.8, 16)), snowMat);
    tentSnow.scale.set(rx, 1, rz);
    tentSnow.position.set(0, 8.38, 0);
    g.add(tentSnow);

    const finial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.38, 12, 10)), brassMat);
    finial.position.set(0, 9.4, 0);
    g.add(finial);
    const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.06, 1.6, 6)), brassMat);
    pole.position.set(0, 10.25, 0);
    g.add(pole);
    const flag = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.6, 0.68, 4, 1)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#D4A259', side: THREE.DoubleSide, roughness: 0.5 }))
    );
    flag.position.set(0.8, 10.75, 0);
    g.add(flag);
    this.banners.push({ mesh: flag, baseRotY: 0, phase: 2.2 });

    // Wide glowing open entrance arch (radius 3.8m -> 7.6m wide walkable arch!)
    const archGeo = this.trackGeo(new THREE.TorusGeometry(3.8, 0.28, 10, 28, Math.PI));
    const arch = new THREE.Mesh(archGeo, darkWoodMat);
    arch.position.set(0, 2.7, rz + 0.45);
    g.add(arch);
    for (const ax of [-3.8, 3.8]) {
      const p = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.32, 2.9, 10)), darkWoodMat);
      p.position.set(ax, 1.45, rz + 0.45);
      p.castShadow = true;
      g.add(p);
    }
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI;
      const bulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.12, 7, 5)), this.warmBulbMat);
      bulb.position.set(Math.cos(a) * 3.8, 2.7 + Math.sin(a) * 3.8, rz + 0.72);
      g.add(bulb);
    }
    // Mount main Fairground sign cleanly ABOVE & IN FRONT of the entrance arch + light bulbs (arch top y=6.78, bulbs z=rz+0.72)
    const sign = this.createSignBoard('NİLFCON KIŞ PANAYIRI', 'Atış Poligonu & Halka Atma', 6.8, 1.5, {
      bg: '#6E1F1B',
      bgBottom: '#3C100F',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 7.52, rz + 1.15);
    g.add(sign);

    // Ornate brass plaque corner rosettes & crown surround on main fairground sign
    const rosetteGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    for (const rxOff of [-3.52, 3.52]) {
      for (const ryOff of [-0.84, 0.84]) {
        const ros = new THREE.Mesh(rosetteGeo, brassMat);
        ros.position.set(rxOff, 7.52 + ryOff, rz + 1.23);
        freezeObj(ros);
        g.add(ros);
      }
      const sidePil = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 1.88, 0.22)), darkWoodMat);
      sidePil.position.set(rxOff, 7.52, rz + 1.13);
      freezeObj(sidePil);
      g.add(sidePil);
    }

    // Festive scalloped pennant bunting flags strung around big-top eave scallops
    const cordMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.85 }));
    const eaveSpans: [THREE.Vector3, THREE.Vector3, number, number][] = [];
    const eavePoles = 12;
    const eavePts: THREE.Vector3[] = [];
    for (let i = 0; i < eavePoles; i++) {
      const a = (i / eavePoles) * Math.PI * 2;
      eavePts.push(new THREE.Vector3(Math.sin(a) * (rx + 0.55), 4.22, Math.cos(a) * (rz + 0.55)));
    }
    for (let i = 0; i < eavePoles; i++) {
      const p0 = eavePts[i];
      const p1 = eavePts[(i + 1) % eavePoles];
      // Leave dramatic arch opening unobstructed at front center
      if (p0.z > 5.0 && p1.z > 5.0 && Math.abs(p0.x + p1.x) < 4.5) continue;
      eaveSpans.push([p0, p1, 0.52, 7]);
    }
    this.buildBuntingInstanced(g, eaveSpans, cordMat);

    // Side Shooting Gallery Counter & Ring Toss Booth flanking outside entrance
    const shooter = new THREE.Group();
    shooter.position.set(-7.6, 0, rz + 0.9);
    shooter.rotation.y = 0.55;
    const scBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 1.1, 1.3)), plankMat);
    scBase.position.y = 0.55;
    scBase.castShadow = true;
    shooter.add(scBase);
    const scBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 2.7, 0.2)), darkWoodMat);
    scBack.position.set(0, 1.35, -0.75);
    shooter.add(scBack);
    const scAwning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.0, 0.14, 1.9)), stripeMat);
    scAwning.position.set(0, 2.65, 0.15);
    scAwning.rotation.x = 0.22;
    shooter.add(scAwning);
    // Carved timber gable trim & miniature brass plaque above shooting gallery
    const scTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.12, 0.16, 0.12)), darkWoodMat);
    scTrim.position.set(0, 2.46, 1.06);
    freezeObj(scTrim);
    shooter.add(scTrim);
    const scPlaque = this.createSignBoard('ATIŞ POLİGONU', '', 2.2, 0.48, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
      width: 320,
      height: 80,
    });
    scPlaque.position.set(0, 2.86, 1.24);
    shooter.add(scPlaque);
    for (let t = -1; t <= 1; t++) {
      const target = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 0.08, 14)), redMat);
      target.rotation.x = Math.PI / 2;
      target.position.set(t * 1.05, 1.65, -0.62);
      shooter.add(target);
      const bull = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.11, 0.11, 0.09, 10)),
        this.trackMat(new THREE.MeshStandardMaterial({ color: '#F4EFE6' }))
      );
      bull.rotation.x = Math.PI / 2;
      bull.position.set(t * 1.05, 1.65, -0.61);
      shooter.add(bull);
    }
    g.add(shooter);

    const toss = new THREE.Group();
    toss.position.set(7.6, 0, rz + 0.9);
    toss.rotation.y = -0.55;
    const tBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 1.0, 1.4)), plankMat);
    tBase.position.y = 0.5;
    toss.add(tBase);
    const tossPlaque = this.createSignBoard('HALKA ATMA', '', 2.0, 0.44, {
      bg: '#2D5447',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
      width: 320,
      height: 80,
    });
    tossPlaque.position.set(0, 0.52, 0.78);
    toss.add(tossPlaque);
    const bottleColors = ['#2D5447', '#E07A5F', '#D4A259', '#C24136'];
    for (let bx = 0; bx < 4; bx++) {
      const bMat = this.trackMat(
        new THREE.MeshStandardMaterial({ color: bottleColors[bx], roughness: 0.22, metalness: 0.1 })
      );
      const bottle = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.11, 0.38, 10)), bMat);
      bottle.position.set((bx - 1.5) * 0.45, 1.19, 0);
      toss.add(bottle);
    }
    const tossRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.16, 0.03, 6, 12)), brassMat);
    tossRing.rotation.x = Math.PI / 2;
    tossRing.position.set(0.4, 1.03, 0.42);
    toss.add(tossRing);
    g.add(toss);

    // Interior festive string chandelier inside the big top
    const chRing = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(3.2, 0.06, 8, 24)), brassMat);
    chRing.rotation.x = Math.PI / 2;
    chRing.position.y = 4.6;
    g.add(chRing);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const bulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6)), this.warmBulbMat);
      bulb.position.set(Math.cos(a) * 3.2, 4.42, Math.sin(a) * 3.2);
      g.add(bulb);
    }

    this.addWarmLight(g, '#FFBE6B', 3.4, 26, 0, 4.2, 0.5);
    this.group.add(g);
  }

  // ─── 7. NİLFCON ARCADE SALONU (0, 0, 68) — Enterable 18m×14m chalet ───────
  private buildArcadeHall(collision?: SpatialCollision): void {
    const c = VENUES.arcade.center;
    const rotY = Math.PI; // local +Z faces North (-Z) toward central plaza
    const g = new THREE.Group();
    g.name = 'Venue_Arcade';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = rotY;

    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 3, 1));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 5, 4));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 4, 2.5));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 3, 3));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.3 }));
    const spruceMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.65 }));

    const wallH = 4.6;
    const wallT = 0.45;
    const halfW = 9.0; // 18m wide
    const halfD = 7.0; // 14m deep

    // Interior warm wood plank floor
    const floor = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.6, 0.14, 14.6)), plankMat);
    floor.position.set(0, 0.05, 0);
    floor.receiveShadow = true;
    g.add(floor);

    // Subtle warm emissive bounce on Arcade walls so interior reads cozy instead of pitch black
    const arcadeWallMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_plank', 5, 4, {
        emissive: new THREE.Color('#3A2818'),
        emissiveIntensity: 0.24,
      })
    );

    // Warm glowing inlaid brass-and-amber interior floor accents leading to prize desk
    const inlayMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.42,
        roughness: 0.34,
        metalness: 0.72,
      })
    );
    this.nightLightMaterials.push(inlayMat);
    const runnerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#234237',
        roughness: 0.88,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    const runner = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(3.4, 11.4)), runnerMat);
    runner.rotation.x = -Math.PI / 2;
    runner.position.set(0, 0.126, 0.9);
    runner.receiveShadow = true;
    freezeObj(runner);
    g.add(runner);
    for (const sx of [-1.74, 1.74]) {
      const strip = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.1, 0.015, 11.4)), inlayMat);
      strip.position.set(sx, 0.128, 0.9);
      freezeObj(strip);
      g.add(strip);
    }
    const centerDiamond = new THREE.Mesh(this.trackGeo(new THREE.RingGeometry(1.15, 1.32, 4)), inlayMat);
    centerDiamond.rotation.x = -Math.PI / 2;
    centerDiamond.position.set(0, 0.13, 0.4);
    freezeObj(centerDiamond);
    g.add(centerDiamond);

    const northThreshold = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.0, 0.12, 1.5)), stoneMat);
    northThreshold.position.set(0, 0.04, halfD + 0.55);
    northThreshold.receiveShadow = true;
    g.add(northThreshold);

    // Back wall (local z = -7)
    const backWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.0 + wallT, wallH, wallT)), arcadeWallMat);
    backWall.position.set(0, wallH / 2, -halfD);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    g.add(backWall);

    // Left & right side walls
    for (const side of [-1, 1]) {
      const sWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT, wallH, 14.0)), arcadeWallMat);
      sWall.position.set(side * halfW, wallH / 2, 0);
      sWall.castShadow = true;
      sWall.receiveShadow = true;
      g.add(sWall);
    }

    // North front wall (local z = +7) with WIDE 5.2m OPEN doorway (x: -2.6..2.6)
    const segW = 6.4;
    for (const side of [-1, 1]) {
      const seg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(segW, wallH, wallT)), arcadeWallMat);
      seg.position.set(side * (2.6 + segW / 2), wallH / 2, halfD);
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);

      // Warm chalet front windows (offset forward of frame plane to eliminate Z-fighting)
      const wx = side * 5.8;
      const wFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.1, 2.2, 0.22)), darkWoodMat);
      wFrame.position.set(wx, 2.4, halfD + 0.18);
      g.add(wFrame);
      const wGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.75, 1.85, 0.08)), this.warmWindowMat);
      wGlass.position.set(wx, 2.4, halfD + 0.27);
      g.add(wGlass);
    }

    // Doorway timber framing & high header
    const lintel = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.9, wallT + 0.12)), darkWoodMat);
    lintel.position.set(0, 4.15, halfD);
    g.add(lintel);
    for (const dx of [-2.65, 2.65]) {
      const jamb = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.3, 3.7, wallT + 0.14)), darkWoodMat);
      jamb.position.set(dx, 1.85, halfD);
      g.add(jamb);
    }

    // Exposed corner timbers
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const col = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 4.75, 0.45)), darkWoodMat);
        col.position.set(sx * halfW, 2.38, sz * halfD);
        g.add(col);
      }
    }

    // Back-wall ticket / prize counter tucked cleanly at rear of hall
    const prizeDesk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 1.15, 1.25)), spruceMat);
    prizeDesk.position.set(0, 0.64, -5.85);
    prizeDesk.castShadow = true;
    g.add(prizeDesk);
    const prizeTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.0, 0.1, 1.4)), brassMat);
    prizeTop.position.set(0, 1.24, -5.85);
    g.add(prizeTop);

    // Interior warm brass pendant lamps
    for (const lx of [-4.5, 0, 4.5]) {
      for (const lz of [-2.2, 2.2]) {
        const lamp = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), this.warmBulbMat);
        lamp.position.set(lx, 3.85, lz);
        g.add(lamp);
      }
    }

    // Front brass-framed chalet awning with carved timber support corbels
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.6, 0.18, 2.6)), brassMat);
    awning.position.set(0, 3.95, halfD + 1.25);
    awning.rotation.x = 0.24;
    g.add(awning);
    const awningSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.4, 0.1, 2.2)), snowMat);
    awningSnow.position.set(0, 4.1, halfD + 1.18);
    awningSnow.rotation.x = 0.24;
    g.add(awningSnow);

    // Carved timber awning brackets & decorative gable trim framing the roof eaves
    const aBracketGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.92, 0.18));
    for (const bx of [-5.2, -2.95, 2.95, 5.2]) {
      const br = new THREE.Mesh(aBracketGeo, darkWoodMat);
      br.position.set(bx, 3.45, halfD + 0.72);
      br.rotation.x = 0.65;
      freezeObj(br);
      g.add(br);
    }

    // Carved timber eave fascia boards framing front & back gable edges
    const fasciaGeo = this.trackGeo(new THREE.BoxGeometry(19.8, 0.26, 0.22));
    for (const fz of [-8.42, 8.42]) {
      const fascia = new THREE.Mesh(fasciaGeo, darkWoodMat);
      fascia.position.set(0, 4.68, fz);
      freezeObj(fascia);
      g.add(fascia);
    }
    const sideFasciaGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.26, 17.0));
    for (const fx of [-9.82, 9.82]) {
      const sf = new THREE.Mesh(sideFasciaGeo, darkWoodMat);
      sf.position.set(fx, 4.68, 0);
      freezeObj(sf);
      g.add(sf);
    }

    // Festive scalloped pennant bunting flags strung across chalet front eaves & awning wings
    const arcadeCordMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.85 }));
    this.buildBuntingInstanced(
      g,
      [
        [new THREE.Vector3(-9.4, 4.55, 8.2), new THREE.Vector3(-5.8, 3.72, halfD + 2.38), 0.34, 7],
        [new THREE.Vector3(5.8, 3.72, halfD + 2.38), new THREE.Vector3(9.4, 4.55, 8.2), 0.34, 7],
        [new THREE.Vector3(-5.6, 3.68, halfD + 2.42), new THREE.Vector3(0, 3.88, halfD + 2.42), 0.28, 9],
        [new THREE.Vector3(0, 3.88, halfD + 2.42), new THREE.Vector3(5.6, 3.68, halfD + 2.42), 0.28, 9],
      ],
      arcadeCordMat
    );

    // Brass kickplate on prize desk
    const kick = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.86, 0.16, 0.08)), brassMat);
    kick.position.set(0, 0.14, -5.2);
    freezeObj(kick);
    g.add(kick);

    // Steeply pitched overhanging chalet slate roof with properly sloped snow blanket
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.8, 4.5, 4)), slateMat);
    roof.scale.set(1.12, 1, 0.88);
    roof.position.y = 6.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);
    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.86, 4.44, 4)), snowMat);
    roofSnow.scale.set(1.12, 1, 0.88);
    roofSnow.position.y = 7.01;
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Marquee sign lifted clear up & forward outside the scaled/rotated chalet roof eave
    const signY = 5.55;
    const signZ = halfD + 3.95;
    const sign = this.createSignBoard('NİLFCON ARCADE SALONU', 'Langırt & Hava Hokeyi', 7.4, 1.65, {
      bg: '#2D5447',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
      subtitleColor: '#D4A259',
    });
    sign.position.set(0, signY, signZ);
    g.add(sign);

    // Ornate brass corner rosettes, framing pilasters & horizontal timber mounting beams back to facade
    const aRosGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));
    const aMountBeamGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 0.18, 2.6));
    for (const sx of [-3.84, 3.84]) {
      for (const sy of [-0.92, 0.92]) {
        const ros = new THREE.Mesh(aRosGeo, brassMat);
        ros.position.set(sx, signY + sy, signZ + 0.09);
        freezeObj(ros);
        g.add(ros);
      }
      const pil = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.2, 2.02, 0.24)), darkWoodMat);
      pil.position.set(sx, signY, signZ - 0.03);
      freezeObj(pil);
      g.add(pil);

      const mountBeam = new THREE.Mesh(aMountBeamGeo, darkWoodMat);
      mountBeam.position.set(sx, signY, signZ - 1.32);
      freezeObj(mountBeam);
      g.add(mountBeam);
    }

    for (const lx of [-2.95, 2.95]) {
      const porchLamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.48, 0.32)), this.warmWindowMat);
      porchLamp.position.set(lx, 2.75, halfD + 0.55);
      g.add(porchLamp);
    }

    this.addWarmLight(g, '#FFD294', 5.2, 26, 0, 3.8, 0.8);
    this.addWarmLight(g, '#FFBE6B', 3.0, 18, -5.2, 3.3, -1.5);
    this.addWarmLight(g, '#FFBE6B', 3.0, 18, 5.2, 3.3, -1.5);
    this.addWarmLight(g, '#FFBE6B', 2.6, 18, 0, 3.4, halfD + 2.5);
    this.group.add(g);

    // Doorway-aware 5-segment wall SpatialCollision (North door WIDE OPEN!)
    const t = wallT * 0.5;
    addLocalWallBox(collision, 'arcade_wall_back', c.x, c.z, rotY, -halfW - t, halfW + t, -halfD - t, -halfD + t, 8.0);
    addLocalWallBox(collision, 'arcade_wall_left', c.x, c.z, rotY, -halfW - t, -halfW + t, -halfD - t, halfD + t, 8.0);
    addLocalWallBox(collision, 'arcade_wall_right', c.x, c.z, rotY, halfW - t, halfW + t, -halfD - t, halfD + t, 8.0);
    addLocalWallBox(collision, 'arcade_wall_front_l', c.x, c.z, rotY, -halfW - t, -2.6, halfD - t, halfD + t, 8.0);
    addLocalWallBox(collision, 'arcade_wall_front_r', c.x, c.z, rotY, 2.6, halfW + t, halfD - t, halfD + t, 8.0);
    addLocalWallBox(collision, 'arcade_prize_desk', c.x, c.z, rotY, -3.5, 3.5, -6.55, -5.15, 1.4);
  }

  // ─── 8. NİLFCON DJ SAHNESİ (0, 0, -68) — Dynamic DJ Name Sign ────────────
  private buildDJStage(collision?: SpatialCollision): void {
    const c = VENUES.dj_stage.center;
    const g = new THREE.Group();
    g.name = 'Venue_DJStage';
    g.position.set(c.x, c.y, c.z);

    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.62, metalness: 0.35 }));
    const trussMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2F3640', roughness: 0.38, metalness: 0.85 }));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 }));
    const grilleMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.72, metalness: 0.55 }));

    // Elevated concert stage platform (18×9m, y = 1.1m)
    const stageDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.0, 1.1, 9.0)), deckMat);
    stageDeck.position.y = 0.55;
    stageDeck.castShadow = true;
    stageDeck.receiveShadow = true;
    g.add(stageDeck);

    const frontTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.1, 0.14, 0.14)), brassMat);
    frontTrim.position.set(0, 1.08, 4.52);
    g.add(frontTrim);

    // Side stage entry stairs
    for (const side of [-1, 1]) {
      for (let s = 0; s < 3; s++) {
        const stair = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.2, 0.36, 1.9)), deckMat);
        stair.position.set(side * (9.6 + s * 0.45), 0.9 - s * 0.35, 2.2);
        g.add(stair);
      }
    }

    // Crowd barrier rails leaving wide open center dance floor gap
    const railBarGeo = this.trackGeo(new THREE.BoxGeometry(5.2, 0.08, 0.08));
    const railPostGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 1.0, 0.08));
    for (const sx of [-1, 1]) {
      const rx = sx * 5.6;
      const bar = new THREE.Mesh(railBarGeo, trussMat);
      bar.position.set(rx, 0.96, 7.6);
      g.add(bar);
      for (const px of [-2.4, 0, 2.4]) {
        const post = new THREE.Mesh(railPostGeo, trussMat);
        post.position.set(rx + px, 0.5, 7.6);
        g.add(post);
      }
    }

    // Clean open flat stage area preserved for DJ3DDeckManager's single wide flat desk
    // centered at this.deckCenter (0, 1.12, -68.6) — no duplicate overlapping boxes!

    // Backdrop truss frame
    for (const px of [-7.6, 7.6]) {
      const tower = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.58, 8.2, 0.58)), trussMat);
      tower.position.set(px, 5.2, -3.0);
      tower.castShadow = true;
      g.add(tower);
    }
    const topTruss = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.0, 0.7, 0.7)), trussMat);
    topTruss.position.set(0, 9.2, -3.0);
    g.add(topTruss);

    const backWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14.2, 6.8, 0.3)), deckMat);
    backWall.position.set(0, 4.6, -3.15);
    g.add(backWall);

    // 16 audio-reactive LED equalizer bars (warm gold -> amber -> terracotta -> crimson palette!)
    const barCount = 16;
    const barGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 1.0, 0.16));
    barGeo.translate(0, 0.5, 0);
    const barPalette = [
      new THREE.Color('#D4A259'),
      new THREE.Color('#E3A857'),
      new THREE.Color('#E07A5F'),
      new THREE.Color('#C24136'),
      new THREE.Color('#2D5447'),
    ];

    for (let i = 0; i < barCount; i++) {
      const distCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2);
      const col = distCenter < 0.28
        ? barPalette[0].clone()
        : distCenter < 0.55
        ? barPalette[1].clone()
        : distCenter < 0.78
        ? barPalette[2].clone()
        : distCenter < 0.92
        ? barPalette[3].clone()
        : barPalette[4].clone();
      const bm = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col.clone(),
          emissiveIntensity: 1.75,
          roughness: 0.2,
          toneMapped: false,
        })
      );
      this.eqMaterials.push(bm);

      const bar = new THREE.Mesh(barGeo, bm);
      bar.position.set((i - (barCount - 1) / 2) * 0.8, 1.45, -2.92);
      bar.scale.y = 1.6 + Math.sin(i * 0.7) * 0.9;
      g.add(bar);
      this.eqBars.push(bar);
    }

    // Left & right speaker stacks with recessed woofer cones, flared horn tweeters & metallic grilles
    const spkGrilleTex = this.trackTex(makeSpeakerGrilleTexture());
    const spkGrilleFaceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: spkGrilleTex,
        roughness: 0.42,
        metalness: 0.72,
      })
    );
    const coneRubberMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#101318', roughness: 0.88 }));
    const coneDishMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.58, metalness: 0.25 }));
    const surroundGeo = this.trackGeo(new THREE.TorusGeometry(0.46, 0.055, 8, 20));
    const dishGeo = this.trackGeo(new THREE.CylinderGeometry(0.44, 0.14, 0.12, 18));
    dishGeo.rotateX(Math.PI / 2);
    const dustCapGeo = this.trackGeo(new THREE.SphereGeometry(0.15, 12, 8));
    const cornerBumpGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.16, 0.16));

    for (const sx of [-7.0, 7.0]) {
      const sub = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 2.35, 1.45)), grilleMat);
      sub.position.set(sx, 2.28, 1.6);
      sub.castShadow = true;

      // Perforated metallic front grille recess plate
      const subFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.72, 2.16)), spkGrilleFaceMat);
      subFace.position.z = 0.732;
      freezeObj(subFace);
      sub.add(subFace);

      // Dual recessed large woofer cones (upper & lower)
      for (const wy of [-0.54, 0.54]) {
        const sur = new THREE.Mesh(surroundGeo, coneRubberMat);
        sur.position.set(0, wy, 0.75);
        freezeObj(sur);
        sub.add(sur);
        const dish = new THREE.Mesh(dishGeo, coneDishMat);
        dish.position.set(0, wy, 0.72);
        freezeObj(dish);
        sub.add(dish);
        const cap = new THREE.Mesh(dustCapGeo, brassMat);
        cap.scale.set(1, 1, 0.52);
        cap.position.set(0, wy, 0.745);
        freezeObj(cap);
        sub.add(cap);
      }

      // Bolted brass corner bumpers
      for (const cx of [-0.9, 0.9]) {
        for (const cy of [-1.12, 1.12]) {
          const bump = new THREE.Mesh(cornerBumpGeo, brassMat);
          bump.position.set(cx, cy, 0.68);
          freezeObj(bump);
          sub.add(bump);
        }
      }
      g.add(sub);

      const mid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.65, 2.8, 1.25)), grilleMat);
      mid.position.set(sx, 4.88, 1.6);
      mid.castShadow = true;

      const midFace = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.48, 2.6)), spkGrilleFaceMat);
      midFace.position.z = 0.632;
      freezeObj(midFace);
      mid.add(midFace);

      // Dual mid-range cones + upper flared compression horn tweeter
      for (const my of [-0.62, 0.14]) {
        const sur = new THREE.Mesh(surroundGeo, coneRubberMat);
        sur.scale.setScalar(0.76);
        sur.position.set(0, my, 0.648);
        freezeObj(sur);
        mid.add(sur);
        const dish = new THREE.Mesh(dishGeo, coneDishMat);
        dish.scale.setScalar(0.76);
        dish.position.set(0, my, 0.625);
        freezeObj(dish);
        mid.add(dish);
        const cap = new THREE.Mesh(dustCapGeo, brassMat);
        cap.scale.set(0.72, 0.72, 0.42);
        cap.position.set(0, my, 0.648);
        freezeObj(cap);
        mid.add(cap);
      }
      const horn = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.02, 0.44, 0.14)), deckMat);
      horn.position.set(0, 0.92, 0.62);
      freezeObj(horn);
      mid.add(horn);
      const hornInner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.84, 0.28, 0.16)), brassMat);
      hornInner.position.set(0, 0.92, 0.628);
      freezeObj(hornInner);
      mid.add(hornInner);

      for (const cx of [-0.78, 0.78]) {
        for (const cy of [-1.34, 1.34]) {
          const bump = new THREE.Mesh(cornerBumpGeo, brassMat);
          bump.scale.setScalar(0.88);
          bump.position.set(cx, cy, 0.58);
          freezeObj(bump);
          mid.add(bump);
        }
      }
      g.add(mid);
      this.speakerMeshes.push(sub, mid);
    }

    // 4 moving stage spotlights + warm volumetric beam cones
    const spotColors = ['#D4A259', '#F4EFE6', '#C24136', '#E07A5F'];
    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.3, 13.0, 16, 1, true));
    beamGeo.translate(0, -6.5, 0);

    for (let i = 0; i < 4; i++) {
      const hx = (i - 1.5) * 3.8;
      const head = new THREE.Group();
      head.position.set(hx, 8.8, -2.25);

      const housing = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.25, 0.32, 0.56, 10)), trussMat);
      housing.rotation.x = Math.PI / 2;
      head.add(housing);

      const baseCol = new THREE.Color(spotColors[i]);
      const beamMat = this.trackMat(
        new THREE.MeshBasicMaterial({
          color: baseCol,
          transparent: true,
          opacity: 0.14,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          side: THREE.DoubleSide,
        })
      );
      const beam = new THREE.Mesh(beamGeo, beamMat);
      beam.rotation.x = -0.55;
      head.add(beam);

      const light = new THREE.SpotLight(baseCol, 5.2, 36, Math.PI / 6, 0.6, 1.4);
      light.position.set(0, 0, 0);
      const targetObj = new THREE.Object3D();
      targetObj.position.set(hx, 0, 8.0);
      g.add(targetObj);
      light.target = targetObj;
      head.add(light);

      g.add(head);
      this.spotLights.push(light);
      this.spotBeams.push(beam);
      this.movingSpots.push({
        head,
        light,
        beam,
        beamMat,
        baseColor: baseCol,
        phase: i * 1.35,
        homeTargetX: hx,
      });
    }

    // ─── Dynamic Overhead DJ Stage Sign (updated via setDjSignName!) ────────
    this.djSignCanvas = document.createElement('canvas');
    this.djSignCanvas.width = 1024;
    this.djSignCanvas.height = 220;
    this.djSignTexture = this.trackTex(new THREE.CanvasTexture(this.djSignCanvas));
    this.djSignTexture.colorSpace = THREE.SRGBColorSpace;
    this.djSignTexture.anisotropy = 8;

    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.djSignTexture,
        emissiveMap: this.djSignTexture,
        emissive: new THREE.Color('#F4EFE6'),
        emissiveIntensity: 0.85,
        roughness: 0.3,
        metalness: 0.12,
      })
    );
    this.nightLightMaterials.push(signMat);

    const signGroup = new THREE.Group();
    signGroup.position.set(0, 10.35, -2.7);
    const sFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.8, 2.05, 0.22)), brassMat);
    sFrame.castShadow = true;
    signGroup.add(sFrame);
    const sFront = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(8.5, 1.82)), signMat);
    sFront.position.z = 0.12;
    signGroup.add(sFront);
    const sBack = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(8.5, 1.82)), signMat);
    sBack.position.z = -0.12;
    sBack.rotation.y = Math.PI;
    signGroup.add(sBack);
    g.add(signGroup);

    this.setDjSignName(null);

    this.addWarmLight(g, '#D4A259', 2.8, 24, 0, 4.8, 2.5);
    this.group.add(g);

    collision?.addBox({
      id: 'dj_stage_platform',
      minX: c.x - 9.1,
      maxX: c.x + 9.1,
      minZ: c.z - 4.6,
      maxZ: c.z + 4.6,
      maxY: 1.08,
      walkable: true,
    });
  }

  /**
   * Dynamically updates the giant overhead DJ stage sign CanvasTexture.
   * Shows `DJ (İSİM)` when a DJ holds the booth, or `NİLFCON DJ SAHNESİ` when empty.
   */
  public setDjSignName(name: string | null): void {
    const clean = (name ?? '').trim();
    const key = clean || '__EMPTY__';
    if (key === this.lastDjSignName || !this.djSignCanvas || !this.djSignTexture) return;
    this.lastDjSignName = key;

    if (clean) {
      paintSignCanvas(
        this.djSignCanvas,
        `DJ ${clean.toLocaleUpperCase('tr-TR')}`,
        'CANLI PERFORMANS · NİLFCON SAHNESİ',
        {
          bg: '#6E1F1B',
          bgBottom: '#14171C',
          border: '#D4A259',
          titleColor: '#F4EFE6',
          subtitleColor: '#D4A259',
        }
      );
    } else {
      paintSignCanvas(
        this.djSignCanvas,
        'NİLFCON DJ SAHNESİ',
        'Yılbaşı 2027 · Kabin Boş',
        {
          bg: '#1C2128',
          bgBottom: '#14171C',
          border: '#D4A259',
          titleColor: '#F4EFE6',
          subtitleColor: '#D4A259',
        }
      );
    }
    this.djSignTexture.needsUpdate = true;
  }

  public getWorldAnchors(): WorldAnchor[] {
    const snowballRotY = Math.atan2(0 - VENUES.snowball.center.x, 12 - VENUES.snowball.center.z);
    const snowballGateW = localToWorld(
      VENUES.snowball.center.x,
      VENUES.snowball.center.z,
      snowballRotY,
      0,
      19.4
    );
    return [
      { id: 'kahvehane_entry', label: 'Kahvehane Girişi', position: new THREE.Vector3(VENUES.kahvehane.center.x + 10.5, 0, VENUES.kahvehane.center.z), kind: 'entrance' },
      { id: 'kahvehane_interior', label: 'Kahvehane İçi', position: new THREE.Vector3(VENUES.kahvehane.center.x, 0.14, VENUES.kahvehane.center.z), kind: 'interior' },
      { id: 'arcade_entry', label: 'Arcade Girişi', position: new THREE.Vector3(VENUES.arcade.center.x, 0, VENUES.arcade.center.z - 10.2), kind: 'entrance' },
      { id: 'arcade_interior', label: 'Arcade İçi', position: new THREE.Vector3(VENUES.arcade.center.x, 0.14, VENUES.arcade.center.z), kind: 'interior' },
      { id: 'fairground_entry', label: 'Panayır Çadırı Girişi', position: new THREE.Vector3(VENUES.fairground.center.x - 6.8, 0, VENUES.fairground.center.z - 6.8), kind: 'entrance' },
      { id: 'fairground_interior', label: 'Panayır Çadırı İçi', position: new THREE.Vector3(VENUES.fairground.center.x, 0.14, VENUES.fairground.center.z), kind: 'interior' },
      { id: 'dj_deck', label: 'DJ Masası', position: this.deckCenter.clone(), kind: 'stage' },
      { id: 'boxing_gong', label: 'Boks Gongu', position: this.gongPosition.clone(), kind: 'prop' },
      { id: 'boxing_bag', label: 'Kum Torbası', position: this.heavyBagPosition.clone(), kind: 'prop' },
      { id: 'gokart_start', label: 'Karting Başlangıç Çizgisi', position: new THREE.Vector3(GOKART_TRACK_CENTER.x, 0, GOKART_TRACK_CENTER.z - 34), kind: 'track' },
      { id: 'iceskating_gate', label: 'Buz Pisti Kapısı', position: new THREE.Vector3(VENUES.iceskating.center.x - 16.5, 0, VENUES.iceskating.center.z), kind: 'entrance' },
      { id: 'snowball_gate', label: 'Kartopu Arenası Girişi', position: new THREE.Vector3(snowballGateW.x, 0, snowballGateW.z), kind: 'entrance' },
    ];
  }

  public getVenueTriggers(): VenueTrigger[] {
    const snowballRotY = Math.atan2(0 - VENUES.snowball.center.x, 12 - VENUES.snowball.center.z);
    const snowballGateW = localToWorld(
      VENUES.snowball.center.x,
      VENUES.snowball.center.z,
      snowballRotY,
      0,
      18.2
    );
    const ids: VenueId[] = [
      'kahvehane',
      'gokart',
      'iceskating',
      'boxing',
      'snowball',
      'fairground',
      'arcade',
      'dj_stage',
    ];
    return ids.map((id) => {
      const meta = VENUES[id];
      let px = meta.center.x;
      let pz = meta.center.z;
      let radius = 6.2;

      if (id === 'kahvehane') {
        px += 8.6;
        radius = 6.8;
      } else if (id === 'arcade') {
        pz -= 8.4;
        radius = 6.8;
      } else if (id === 'dj_stage') {
        pz += 7.4;
        radius = 7.2;
      } else if (id === 'iceskating') {
        px -= 16.8;
        radius = 7.2;
      } else if (id === 'gokart') {
        pz -= 34;
        radius = 9.5;
      } else if (id === 'snowball') {
        px = snowballGateW.x;
        pz = snowballGateW.z;
        radius = 8.0;
      } else if (id === 'fairground') {
        px -= 6.2;
        pz -= 6.2;
        radius = 7.2;
      } else if (id === 'boxing') {
        px += 4.2;
        pz += 4.2;
        radius = 6.4;
      }

      const trig: VenueTrigger = {
        id: meta.id,
        name: meta.name,
        shortName: meta.shortName,
        label: meta.interactionLabel,
        position: new THREE.Vector3(px, 0, pz),
        radius,
        color: meta.color,
      };
      if (id === 'gokart') {
        trig.parkedKartPositions = this.parkedKartPositions.map((p) => p.clone());
      }
      return trig;
    });
  }

  public update(
    dt: number,
    time: number,
    nightFactor: number,
    audioLevels?: number[],
    djStrobe = false
  ): void {
    const nf = Math.max(0, Math.min(1, nightFactor));

    // 1. DJ equalizer bars reactivity
    let bassEnergy = 0;
    for (let i = 0; i < this.eqBars.length; i++) {
      let level: number;
      if (audioLevels && audioLevels.length > 0) {
        const srcIdx = Math.min(
          audioLevels.length - 1,
          Math.floor((i / this.eqBars.length) * audioLevels.length)
        );
        level = Math.max(0.08, Math.min(1.0, audioLevels[srcIdx]));
      } else {
        const wave = Math.abs(Math.sin(time * 3.8 + i * 0.55));
        const pulse = Math.abs(Math.sin(time * 1.9 + i * 0.28));
        level = 0.14 + wave * 0.5 * (0.65 + pulse * 0.35);
      }
      if (i < 4) bassEnergy += level;
      const targetH = 0.35 + level * 4.8;
      this.eqBars[i].scale.y += (targetH - this.eqBars[i].scale.y) * Math.min(1, dt * 14);
      this.eqMaterials[i].emissiveIntensity = 0.9 + level * 1.55;
    }
    bassEnergy /= 4;

    const spScale = 1 + bassEnergy * 0.045;
    for (const sp of this.speakerMeshes) {
      sp.scale.set(spScale, 1 + bassEnergy * 0.025, spScale);
    }

    // 2. Moving stage spotlights & volumetric cones
    for (let i = 0; i < this.movingSpots.length; i++) {
      const rig = this.movingSpots[i];
      const sway = Math.sin(time * (djStrobe ? 3.2 : 0.95) + rig.phase) * 0.55;
      const tilt = 0.52 + Math.cos(time * 0.7 + rig.phase) * 0.18;
      rig.head.rotation.y = sway;
      rig.beam.rotation.x = -tilt;
      rig.light.target.position.set(rig.homeTargetX + sway * 12, 0, 8.2 + Math.cos(time + i) * 2.8);

      if (djStrobe) {
        const strobe = Math.sin(time * 24 + i * 1.6) > 0.25 ? 1 : 0.08;
        rig.light.intensity = (2.0 + nf * 6.5) * strobe;
        rig.beamMat.opacity = (0.08 + nf * 0.22) * strobe;
        rig.light.color.setHex(strobe > 0.5 ? 0xf4efe6 : rig.baseColor.getHex());
        rig.beamMat.color.copy(rig.light.color);
      } else {
        rig.light.intensity = 1.4 + nf * 5.2;
        rig.beamMat.opacity = 0.04 + nf * 0.14;
        rig.light.color.copy(rig.baseColor);
        rig.beamMat.color.copy(rig.baseColor);
      }
    }

    // 3. F1 Start Gantry 5-light launch cycle
    const cycle = (time * 0.65) % 7.0;
    for (let i = 0; i < this.gantryLights.length; i++) {
      const lm = this.gantryLights[i];
      if (cycle >= 5.2 && cycle < 6.4) {
        lm.emissive.setHex(0x2d8a64);
        lm.emissiveIntensity = 2.6;
      } else if (cycle < 5.2 && i < Math.floor(cycle)) {
        lm.emissive.setHex(0xc24136);
        lm.emissiveIntensity = 2.4;
      } else {
        lm.emissive.setHex(0xc24136);
        lm.emissiveIntensity = 0.08;
      }
    }

    this.timingBeacon.rotation.y += dt * 1.4;

    // 4. Kahvehane chimney smoke puffs
    for (const puff of this.smokePuffs) {
      puff.phase = (puff.phase + dt * puff.speed) % 1;
      const t = puff.phase;
      puff.mesh.position.set(
        puff.origin.x + puff.driftX * t * 1.4 + Math.sin(time * 1.2 + t * 4) * 0.22,
        puff.origin.y + puff.maxRise * t,
        puff.origin.z + puff.driftZ * t
      );
      puff.mesh.scale.setScalar(puff.baseScale * (0.45 + t * 1.35));
    }

    // 5. Fluttering banners
    for (const b of this.banners) {
      b.mesh.rotation.y = b.baseRotY + Math.sin(time * 3.1 + b.phase) * 0.24;
      b.mesh.rotation.z = Math.cos(time * 2.2 + b.phase) * 0.06;
    }

    // 6. Night lighting intensity modulation
    this.warmWindowMat.emissiveIntensity = 0.24 + nf * 1.65;
    this.warmBulbMat.emissiveIntensity = 0.25 + nf * 2.05;
    this.emberMat.emissiveIntensity = 1.9 + Math.sin(time * 6.5) * 0.35;

    for (let i = 0; i < this.warmPointLights.length; i++) {
      this.warmPointLights[i].intensity = 0.08 + nf * this.basePointIntensities[i];
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.eqBars.length = 0;
    this.eqMaterials.length = 0;
    this.spotLights.length = 0;
    this.spotBeams.length = 0;
    this.movingSpots.length = 0;
    this.gantryLights.length = 0;
    this.warmPointLights.length = 0;
    this.nightLightMaterials.length = 0;
    this.smokePuffs.length = 0;
    this.banners.length = 0;
    this.speakerMeshes.length = 0;
    this.rinkBulbInsts.length = 0;
    this.parkedKarts.length = 0;
    this.parkedKartPositions.length = 0;
    this.grandstandSeats.length = 0;
    this.djSignCanvas = null;
    this.djSignTexture = null;
    this.sharedIcicleMat = null;
    this.sharedIcicleGeo = null;
    this.sharedPennantGeo = null;
  }
}
