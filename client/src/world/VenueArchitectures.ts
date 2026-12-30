import * as THREE from 'three';
import { VENUES, type VenueId } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

export const GOKART_TRACK_CENTER = {
  x: VENUES.gokart.center.x,
  y: VENUES.gokart.center.y,
  z: VENUES.gokart.center.z,
} as const;

/**
 * Closed-loop centerline points for the HUGE iconic F1-style NilfCon Karting GP circuit.
 * Footprint (~127m × 102m outer barriers) centered around (-88, 0, 72),
 * keeping every point & barrier cleanly inside x ∈ [-154, -22], z ∈ [22, 138]
 * (zero overlap with Kahvehane, Arcade, or PLAZA_HALF = 160).
 *
 * Features:
 * - Long main start/finish straight along z = 38 (heading +X East)
 * - Turn 1 tight braking hairpin (NE corner)
 * - Sweeping high-speed S-curves / Esses (East-Mid)
 * - Fast back straight along z = 124 (South edge)
 * - Technical chicane complex (West side)
 */
export function getGoKartTrackPoints(segments = 64): THREE.Vector3[] {
  const cx = GOKART_TRACK_CENTER.x;
  const cz = GOKART_TRACK_CENTER.z;

  const controlOffsets: readonly [number, number][] = [
    [0, -34],     // Start/Finish straight center (z = 38, heading +X East)
    [22, -34],    // Main straight
    [44, -34],    // T1 braking zone
    [57, -23],    // T1 tight hairpin entry
    [54, -6],     // T1 exit
    [39, -2],     // T2 Esses entry
    [32, 9],      // T3 Esses left apex
    [45, 19],     // T4 Esses right apex
    [56, 30],     // T5 fast sweeper
    [51, 45],     // T6 onto back straight
    [30, 52],     // Back straight east end
    [0, 52],      // Back straight mid
    [-30, 52],    // Back straight west end
    [-51, 43],    // T7 braking into chicane
    [-55, 24],    // T8 chicane left
    [-43, 10],    // T9 chicane right apex
    [-54, -7],    // T10 chicane exit left
    [-53, -24],   // T11 final sweeping bend
    [-40, -34],   // Exit onto main straight
    [-20, -34],   // Main straight west half
  ];

  const ctrl = controlOffsets.map(([dx, dz]) => new THREE.Vector3(cx + dx, 0, cz + dz));
  const curve = new THREE.CatmullRomCurve3(ctrl, true, 'centripetal', 0.5);

  // Sample densely, apply 6 gentle Laplacian smoothing passes so even the tightest
  // apex radius stays >= 6.2m (zero inner-edge asphalt fold for 10.2m track width!).
  const sampleCount = 192;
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
    this.addWarmLight(stove, '#D4A259', 2.8, 16, 0, 1.0, 0.8);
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
        const globe = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), this.warmBulbMat);
        globe.position.set(lx, 3.55, lz);
        g.add(globe);
      }
    }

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

    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.8, 4.4, 4)), slateMat);
    roof.scale.set(1.12, 1, 0.88);
    roof.position.set(0, 9.8, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);

    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.95, 1.8, 4)), snowMat);
    roofSnow.scale.set(1.12, 1, 0.88);
    roofSnow.position.set(0, 11.1, 0);
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Brick chimney matching interior stove with animated smoke puffs
    const chimney = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.05, 2.8, 1.05)), plasterMat);
    chimney.position.set(-6.6, 9.9, -5.0);
    chimney.castShadow = true;
    g.add(chimney);
    const chimCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.28, 0.24, 1.28)), stoneMat);
    chimCap.position.set(-6.6, 11.35, -5.0);
    g.add(chimCap);
    this.spawnSmokeCluster(g, new THREE.Vector3(-6.6, 11.65, -5.0), 6, '#F4EFE6', 1.45, 5.2);

    // Crisp red-brass 3D sign above front doorway
    const sign = this.createSignBoard(
      'NİLFCON KAHVEHANESİ',
      'Okey · Tavla · Pişti · Batak',
      7.4,
      1.85,
      { bg: '#6E1F1B', bgBottom: '#3C100F', border: '#D4A259', titleColor: '#F4EFE6' }
    );
    sign.position.set(0, 5.05, halfD + 1.55);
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
      new THREE.MeshStandardMaterial({ color: bodyColor, roughness: 0.34, metalness: 0.42 })
    );
    const chassisMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.55, metalness: 0.68 })
    );
    const rubberMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.92, metalness: 0.05 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 })
    );
    const seatMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#242930', roughness: 0.82 })
    );

    // Lower floorpan chassis
    const pan = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.18, 0.14, 2.25)), chassisMat);
    pan.position.y = 0.24;
    pan.castShadow = true;
    kart.add(pan);

    // Sculpted aerodynamic nose cone
    const nose = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 0.28, 0.88)), bodyMat);
    nose.position.set(0, 0.4, 0.72);
    nose.rotation.x = 0.18;
    nose.castShadow = true;
    kart.add(nose);

    // Front bumper bar
    const frontBumper = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.36, 0.14, 0.16)), chassisMat);
    frontBumper.position.set(0, 0.28, 1.24);
    kart.add(frontBumper);

    // Sidepods
    for (const sx of [-1, 1]) {
      const pod = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.28, 1.15)), bodyMat);
      pod.position.set(sx * 0.66, 0.36, -0.05);
      pod.castShadow = true;
      kart.add(pod);
    }

    // Rear engine cowling & dual brass exhausts
    const cowl = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.68, 0.34, 0.62)), bodyMat);
    cowl.position.set(0, 0.5, -0.78);
    cowl.castShadow = true;
    kart.add(cowl);

    for (const ex of [-0.22, 0.22]) {
      const pipe = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.42, 8)), brassMat);
      pipe.rotation.x = Math.PI / 2 - 0.18;
      pipe.position.set(ex, 0.48, -1.16);
      kart.add(pipe);
    }

    // Rear wing spoiler
    const wing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.32, 0.06, 0.32)), bodyMat);
    wing.position.set(0, 0.86, -1.04);
    wing.rotation.x = 0.16;
    wing.castShadow = true;
    kart.add(wing);
    for (const sx of [-0.42, 0.42]) {
      const strut = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.38, 0.14)), chassisMat);
      strut.position.set(sx, 0.68, -1.02);
      kart.add(strut);
    }

    // Bucket seat & steering wheel
    const seatBack = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.54, 0.52, 0.14)), seatMat);
    seatBack.position.set(0, 0.56, -0.34);
    seatBack.rotation.x = -0.24;
    kart.add(seatBack);
    const steerCol = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.032, 0.038, 0.52, 8)), chassisMat);
    steerCol.rotation.x = 0.65;
    steerCol.position.set(0, 0.58, 0.32);
    kart.add(steerCol);
    const steerWheel = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.14, 0.025, 6, 12)), rubberMat);
    steerWheel.rotation.x = -0.9;
    steerWheel.position.set(0, 0.72, 0.16);
    kart.add(steerWheel);

    // 4 wide slick racing wheels with brass rims
    const wheelPositions: [number, number, number, number][] = [
      [-0.7, 0.24, 0.78, 0.23],
      [0.7, 0.24, 0.78, 0.23],
      [-0.76, 0.28, -0.78, 0.28],
      [0.76, 0.28, -0.78, 0.28],
    ];
    for (const [wx, wy, wz, wr] of wheelPositions) {
      const tire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(wr, wr, 0.26, 14)), rubberMat);
      tire.rotation.z = Math.PI / 2;
      tire.position.set(wx, wy, wz);
      tire.castShadow = true;
      kart.add(tire);

      const rim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(wr * 0.55, wr * 0.55, 0.28, 10)), brassMat);
      rim.rotation.z = Math.PI / 2;
      rim.position.set(wx, wy, wz);
      kart.add(rim);
    }

    return kart;
  }

  private buildGoKartCircuit(collision?: SpatialCollision): void {
    const g = new THREE.Group();
    g.name = 'Venue_GoKart';

    const pts = getGoKartTrackPoints(192);
    const halfWidth = 5.1; // Generous 10.2m wide F1 racing lane!
    const asphaltMat = this.trackMat(
      PBRTextureFactory.createMaterial('asphalt', 1, 64, {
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
      left.y = 0.05;
      right.y = 0.14;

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
    const maxTires = 480;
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

      // Leave clean inner curb opening along the pit lane apron on main straight (i near 176..191 and 0..16)
      const isPitOpening = i >= 178 || i <= 14;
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
    }
    const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(halfWidth * 2 + 3.1, 0.88, 0.8)), steelMat);
    bridge.position.set(0, 6.25, 0);
    bridge.castShadow = true;
    startGroup.add(bridge);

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

    // Pit divider curb wall with glowing brass cap
    const pitWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(26.0, 0.65, 0.45)), curbWhiteMat);
    pitWall.position.set(pitCenterX, 0.34, startPt.z + halfWidth + 0.48);
    pitWall.castShadow = true;
    pitWall.receiveShadow = true;
    g.add(pitWall);
    const pitWallCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(26.0, 0.12, 0.52)), curbRedMat);
    pitWallCap.position.set(pitCenterX, 0.71, startPt.z + halfWidth + 0.48);
    g.add(pitWallCap);

    // Painted pit stall divider lines
    const stallLineGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.02, 4.6));
    for (let s = 0; s < 5; s++) {
      const line = new THREE.Mesh(stallLineGeo, curbWhiteMat);
      line.position.set(pitCenterX - 10.0 + s * 5.0, 0.11, pitLaneZ + 1.4);
      g.add(line);
    }

    // ─── 4 Detailed Parked 3D Go-Karts Right Beside the Pit Lane ────────────
    const kartColors = ['#C24136', '#2D5447', '#D4A259', '#324A5F'];
    const pitKartSlots: readonly [number, number][] = [
      [pitCenterX - 7.5, pitLaneZ + 1.4],
      [pitCenterX - 2.5, pitLaneZ + 1.4],
      [pitCenterX + 2.5, pitLaneZ + 1.4],
      [pitCenterX + 7.5, pitLaneZ + 1.4],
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
    this.group.add(g);

    // Collision only on infield pit garage & timing tower so drivers race freely!
    collision?.addBox({
      id: 'gokart_pit_garage',
      minX: pitCenterX - 10.5,
      maxX: pitCenterX + 14.8,
      minZ: pitGarageZ - 4.0,
      maxZ: pitGarageZ + 4.0,
      maxY: 10.5,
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
    }

    // 8 perimeter light poles + warm crisscrossing overhead festoon bulbs
    const poleTops: THREE.Vector3[] = [];
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.14, 7.2, 8));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const px = Math.cos(ang) * (rx + 0.85);
      const pz = Math.sin(ang) * (rz + 0.85);
      const pole = new THREE.Mesh(poleGeo, ironMat);
      pole.position.set(px, 3.6, pz);
      pole.castShadow = true;
      g.add(pole);
      poleTops.push(new THREE.Vector3(px, 7.0, pz));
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

    const cRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(5.0, 2.25, 4)), slateMat);
    cRoof.scale.set(1.12, 1, 0.85);
    cRoof.position.y = 4.3;
    cRoof.rotation.y = Math.PI / 4;
    cRoof.castShadow = true;
    chalet.add(cRoof);
    const cSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(5.1, 0.95, 4)), snowMat);
    cSnow.scale.set(1.12, 1, 0.85);
    cSnow.position.y = 4.9;
    cSnow.rotation.y = Math.PI / 4;
    chalet.add(cSnow);

    const sign = this.createSignBoard('NİLFCON BUZ PİSTİ', 'Paten Kiralama & Serbest Kayış', 5.8, 1.45, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 3.45, 2.45);
    chalet.add(sign);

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
    const rotY = Math.PI / 4; // Face SE toward central plaza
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
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx * 4.75, 3.4, sz * 4.75);
        leg.castShadow = true;
        g.add(leg);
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

    // Solo training heavy punching bag stand cleanly outside the ring's SE corner (no rope/post/stair clipping!)
    const bagLocal = { x: 6.2, z: 2.0 };
    const bagHangX = -0.35;
    const bagFrame = new THREE.Group();
    bagFrame.position.set(bagLocal.x, 0, bagLocal.z);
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
    heavyBag.position.set(bagHangX, 1.85, 0);
    heavyBag.castShadow = true;
    bagFrame.add(heavyBag);
    g.add(bagFrame);
    const bagW = localToWorld(c.x, c.z, rotY, bagLocal.x + bagHangX, bagLocal.z);
    this.heavyBagPosition.set(bagW.x, 1.85, bagW.z);

    this.addWarmLight(g, '#F4EFE6', 3.4, 24, 0, 5.8, 0);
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
    for (const w of walls) {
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
    }

    // Two elevated wooden watchtowers flanking arena back corners
    const towerSpecs = [
      { id: 'snowball_tw_left', x: -13.5, z: -10.5, bannerMat: redBannerMat },
      { id: 'snowball_tw_right', x: 13.5, z: -10.5, bannerMat: pineBannerMat },
    ];
    for (const ts of towerSpecs) {
      const tw = new THREE.Group();
      tw.position.set(ts.x, 0, ts.z);

      for (const lx of [-1.25, 1.25]) {
        for (const lz of [-1.25, 1.25]) {
          const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.26, 4.8, 0.26)), darkWoodMat);
          leg.position.set(lx, 2.4, lz);
          leg.castShadow = true;
          tw.add(leg);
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
    for (const sm of snowmanSpots) {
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
    }

    // Wide open timber entrance arch aligned cleanly with the snow wall gap toward {x:0, z:12}
    for (const ax of [-5.2, 5.2]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 4.8, 0.46)), darkWoodMat);
      post.position.set(ax, 2.4, arenaR - 0.6);
      post.castShadow = true;
      g.add(post);
    }
    const sign = this.createSignBoard('NİLFCON KARTOPU ARENASI', 'Kırmızı Takım vs Çam Takımı', 8.6, 1.58, {
      bg: '#1C2128',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 5.1, arenaR - 0.6);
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

    // Interior warm plank floor disc
    const floor = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1, 1, 0.14, 24)), plankMat);
    floor.scale.set(rx + 0.3, 1, rz + 0.3);
    floor.position.set(0, 0.05, 0);
    floor.receiveShadow = true;
    g.add(floor);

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
    const sign = this.createSignBoard('NİLFCON KIŞ PANAYIRI', 'Atış Poligonu & Halka Atma', 6.8, 1.5, {
      bg: '#6E1F1B',
      bgBottom: '#3C100F',
      border: '#D4A259',
      titleColor: '#F4EFE6',
    });
    sign.position.set(0, 6.85, rz + 0.6);
    g.add(sign);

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

    const northThreshold = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.0, 0.12, 1.5)), stoneMat);
    northThreshold.position.set(0, 0.04, halfD + 0.55);
    northThreshold.receiveShadow = true;
    g.add(northThreshold);

    // Back wall (local z = -7)
    const backWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(18.0 + wallT, wallH, wallT)), plankMat);
    backWall.position.set(0, wallH / 2, -halfD);
    backWall.castShadow = true;
    backWall.receiveShadow = true;
    g.add(backWall);

    // Left & right side walls
    for (const side of [-1, 1]) {
      const sWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(wallT, wallH, 14.0)), plankMat);
      sWall.position.set(side * halfW, wallH / 2, 0);
      sWall.castShadow = true;
      sWall.receiveShadow = true;
      g.add(sWall);
    }

    // North front wall (local z = +7) with WIDE 5.2m OPEN doorway (x: -2.6..2.6)
    const segW = 6.4;
    for (const side of [-1, 1]) {
      const seg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(segW, wallH, wallT)), plankMat);
      seg.position.set(side * (2.6 + segW / 2), wallH / 2, halfD);
      seg.castShadow = true;
      seg.receiveShadow = true;
      g.add(seg);

      // Warm chalet front windows
      const wx = side * 5.8;
      const wFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.1, 2.2, 0.22)), darkWoodMat);
      wFrame.position.set(wx, 2.4, halfD + 0.18);
      g.add(wFrame);
      const wGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.75, 1.85, 0.12)), this.warmWindowMat);
      wGlass.position.set(wx, 2.4, halfD + 0.22);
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

    // Front brass-framed chalet awning
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.6, 0.18, 2.6)), brassMat);
    awning.position.set(0, 3.95, halfD + 1.25);
    awning.rotation.x = 0.24;
    g.add(awning);
    const awningSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.4, 0.1, 2.2)), snowMat);
    awningSnow.position.set(0, 4.1, halfD + 1.18);
    awningSnow.rotation.x = 0.24;
    g.add(awningSnow);

    // Steeply pitched overhanging chalet slate roof with thick snow cap
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(13.8, 4.5, 4)), slateMat);
    roof.scale.set(1.12, 1, 0.88);
    roof.position.y = 6.9;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);
    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(14.0, 1.85, 4)), snowMat);
    roofSnow.scale.set(1.12, 1, 0.88);
    roofSnow.position.y = 8.22;
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Marquee sign above awning (Editorial Craft emerald + brass!)
    const sign = this.createSignBoard('NİLFCON ARCADE SALONU', 'Langırt & Hava Hokeyi', 7.4, 1.65, {
      bg: '#2D5447',
      bgBottom: '#14171C',
      border: '#D4A259',
      titleColor: '#F4EFE6',
      subtitleColor: '#D4A259',
    });
    sign.position.set(0, 5.25, halfD + 1.35);
    g.add(sign);

    for (const lx of [-2.95, 2.95]) {
      const porchLamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.48, 0.32)), this.warmWindowMat);
      porchLamp.position.set(lx, 2.75, halfD + 0.55);
      g.add(porchLamp);
    }

    this.addWarmLight(g, '#FFBE6B', 3.4, 24, 0, 3.6, 0.8);
    this.addWarmLight(g, '#FFBE6B', 2.4, 18, 0, 3.4, halfD + 2.5);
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

    // Left & right speaker stacks
    for (const sx of [-7.0, 7.0]) {
      const sub = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 2.35, 1.45)), grilleMat);
      sub.position.set(sx, 2.28, 1.6);
      sub.castShadow = true;
      g.add(sub);
      const mid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.65, 2.8, 1.25)), grilleMat);
      mid.position.set(sx, 4.88, 1.6);
      mid.castShadow = true;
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
    this.djSignCanvas = null;
    this.djSignTexture = null;
  }
}
