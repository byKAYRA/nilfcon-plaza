import * as THREE from 'three';
import {
  PLAZA_HALF,
  POND_POSITION,
  POND_RADIUS,
  TOWER_POSITION,
  VENUES,
  type VenueId,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';
import { getGoKartTrackPoints } from './VenueArchitectures';

const TERRAIN_SIZE = 360;
const GOKART_TRACK_CLEARANCE = 15.0;

// Sample 200 points along the F1 Go-Kart circuit once for fast terrain & obstacle exclusion
const GOKART_TRACK_SAMPLES: readonly { x: number; z: number }[] = getGoKartTrackPoints(200).map((p) => ({
  x: p.x,
  z: p.z,
}));

const GOKART_TRACK_BOUNDS = (() => {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of GOKART_TRACK_SAMPLES) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  return { minX, maxX, minZ, maxZ };
})();

function getMinDistToGoKartTrack(x: number, z: number): number {
  const pad = 32;
  if (
    x < GOKART_TRACK_BOUNDS.minX - pad ||
    x > GOKART_TRACK_BOUNDS.maxX + pad ||
    z < GOKART_TRACK_BOUNDS.minZ - pad ||
    z > GOKART_TRACK_BOUNDS.maxZ + pad
  ) {
    return Infinity;
  }
  let bestSq = Infinity;
  for (let i = 0; i < GOKART_TRACK_SAMPLES.length; i++) {
    const p = GOKART_TRACK_SAMPLES[i];
    const dx = x - p.x;
    const dz = z - p.z;
    const d2 = dx * dx + dz * dz;
    if (d2 < bestSq) bestSq = d2;
  }
  return Math.sqrt(bestSq);
}

/**
 * Centerline X of the extended northern Sky Parkour corridor for flanking koruluk placement.
 */
function getParkourCenterlineX(z: number): number {
  if (z >= -86) return 24;
  if (z <= -145) return 33;
  const t = (-86 - z) / (-86 - -145);
  return 24 + (33 - 24) * (t * t * (3 - 2 * t));
}

const MAIN_PLAZA_OUTER = 27.5;
const TOWER_DISC_RADIUS = 11.8;

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / Math.max(0.0001, edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function seededRandom(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Authoritative height query for the expanded 320m×320m NilfCon Yılbaşı Meydanı.
 * Completely flat (y = 0) inside the main walkable plaza (r < 128) as well as
 * the entire 4x Karting GP circuit runoff ellipse, rising into sculpted
 * snow-blanketed rolling hills beyond.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distOrigin = Math.hypot(x, z);
  const baseBlend = smoothstep(128, 152, distOrigin);

  // Keep the entire F1 Go-Kart circuit (15m clearance around all 200 track points) & pit infield 100% flat at y = 0
  const trackDist = getMinDistToGoKartTrack(x, z);
  if (trackDist <= GOKART_TRACK_CLEARANCE) return 0;
  const kartBlend = smoothstep(GOKART_TRACK_CLEARANCE, GOKART_TRACK_CLEARANCE + 12.0, trackDist);

  // Keep the extended northern Parkour & Koruluk corridor flat at y = 0
  let parkourBlend = 1.0;
  if (z <= -70 && z >= -340 && x >= -16 && x <= 84) {
    const cx = getParkourCenterlineX(Math.max(-305, Math.min(-86, z)));
    const lat = Math.abs(x - cx);
    parkourBlend = smoothstep(30.0, 46.0, lat);
  }

  const blend = baseBlend * kartBlend * parkourBlend;
  if (blend <= 0.0001) return 0;

  const wave1 = Math.sin(x * 0.032 + 0.4) * Math.cos(z * 0.028 - 0.3) * 6.4;
  const wave2 = Math.sin((x + z) * 0.019 + 1.1) * 5.2;
  const wave3 = Math.cos(x * 0.068 - z * 0.058) * 1.8;
  const rimLift = smoothstep(138, 185, distOrigin) * 14.0;

  const hills = Math.max(0, wave1 * 0.55 + wave2 * 0.6 + wave3 * 0.35 + 4.6 + rimLift);
  return hills * blend;
}

interface WalkwaySegment {
  from: THREE.Vector2;
  to: THREE.Vector2;
  width: number;
  venueId?: VenueId;
}

interface BulbInstanceInfo {
  baseColor: THREE.Color;
  phase: number;
}

export class PlazaTerrain {
  public readonly group = new THREE.Group();
  public readonly nightLightMaterials: THREE.MeshStandardMaterial[] = [];
  public readonly lampLights: THREE.PointLight[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly bulbMeshes: THREE.InstancedMesh[] = [];
  private readonly bulbInfos: BulbInstanceInfo[] = [];
  private readonly lampHalos: { sprite: THREE.Sprite; baseOpacity: number; phase: number }[] = [];
  private readonly baseLampIntensities: number[] = [];
  private readonly walkways: WalkwaySegment[] = [];
  private readonly placedBoulders: { x: number; z: number; radius: number }[] = [];
  private readonly twinkleMat: THREE.MeshStandardMaterial;
  private readonly lanternGlassMat: THREE.MeshStandardMaterial;
  private readonly heroPineBaubleMat: THREE.MeshStandardMaterial;
  private readonly tempBulbColor = new THREE.Color();

  constructor(collision?: SpatialCollision) {
    this.group.name = 'PlazaTerrain';

    this.lanternGlassMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 1.65,
        roughness: 0.25,
        metalness: 0.05,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.lanternGlassMat);

    this.twinkleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#FFBE63'),
        emissiveIntensity: 1.85,
        roughness: 0.2,
        metalness: 0.0,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.twinkleMat);

    this.heroPineBaubleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: new THREE.Color('#FFBE63'),
        emissiveIntensity: 0.55,
        roughness: 0.24,
        metalness: 0.86,
      })
    );
    this.nightLightMaterials.push(this.heroPineBaubleMat);

    this.defineWalkways();
    this.buildSnowTerrain();
    this.buildCobblePlazaAndWalkways();
    this.buildCentralBalustrade(collision);
    this.buildStreetLamps(collision);
    this.buildOverheadStringLights(collision);
    this.buildSnowdriftsAndBoulders(collision);
    this.buildPineForest(collision);
    this.freezeStaticMatrices();
  }

  /**
   * All ground, road, balustrade, street lamp, festoon, boulder, and pine
   * transforms are static after construction. Computing their world matrices
   * once and disabling matrixAutoUpdate skips redundant per-frame matrix math.
   */
  private freezeStaticMatrices(): void {
    this.group.updateMatrixWorld(true);
    this.group.traverse((obj) => {
      obj.matrixAutoUpdate = false;
    });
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

  private createWarmHaloTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size * 0.5;
    const grad = ctx.createRadialGradient(c, c, 2, c, c, c);
    grad.addColorStop(0.0, 'rgba(255, 244, 214, 0.92)');
    grad.addColorStop(0.22, 'rgba(232, 185, 108, 0.48)');
    grad.addColorStop(0.55, 'rgba(212, 162, 89, 0.14)');
    grad.addColorStop(1.0, 'rgba(212, 162, 89, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createScallopedConeGeometry(
    radius: number,
    height: number,
    radialSegs: number,
    heightSegs: number,
    scallopAmp: number,
    droopAmp: number
  ): THREE.BufferGeometry {
    const geo = new THREE.ConeGeometry(radius, height, radialSegs, heightSegs);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const halfH = height * 0.5;
    for (let i = 0; i < pos.count; i++) {
      const vx = pos.getX(i);
      const vy = pos.getY(i);
      const vz = pos.getZ(i);
      const r = Math.hypot(vx, vz);
      if (r < 0.001) continue;
      // 0 at tip, 1 at bottom skirt
      const t = Math.max(0, Math.min(1, (halfH - vy) / height));
      const ang = Math.atan2(vz, vx);
      const lobe = Math.sin(ang * Math.floor(radialSegs * 0.5));
      const flare = 1 + t * t * (0.09 + lobe * scallopAmp);
      const droop = -t * t * droopAmp * (0.55 + 0.45 * Math.max(0, lobe));
      pos.setXYZ(i, vx * flare, vy + droop, vz * flare);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return this.trackGeo(geo);
  }

  private defineWalkways(): void {
    const pond = new THREE.Vector2(POND_POSITION.x, POND_POSITION.z);
    const tower = new THREE.Vector2(TOWER_POSITION.x, TOWER_POSITION.z);

    // Grand north boulevard from pond ring up to CountdownTower & DJ Stage
    this.walkways.push({
      from: new THREE.Vector2(0, POND_POSITION.z - POND_RADIUS),
      to: new THREE.Vector2(0, TOWER_POSITION.z + 4.8),
      width: 7.2,
    });
    this.walkways.push({
      from: new THREE.Vector2(0, TOWER_POSITION.z - 4.8),
      to: new THREE.Vector2(VENUES.dj_stage.center.x, VENUES.dj_stage.center.z + 8.6),
      width: 6.4,
      venueId: 'dj_stage',
    });

    // Wide radiating cobblestone boulevards from pond / tower hub to every venue
    const spokeTargets: { origin: THREE.Vector2; venueId: VenueId; width: number; stopOffset: number }[] = [
      { origin: pond, venueId: 'kahvehane', width: 5.6, stopOffset: 10.2 },
      { origin: pond, venueId: 'iceskating', width: 5.6, stopOffset: 16.4 },
      { origin: pond, venueId: 'arcade', width: 5.8, stopOffset: 8.6 },
      { origin: pond, venueId: 'fairground', width: 5.2, stopOffset: 9.8 },
      { origin: pond, venueId: 'gokart', width: 5.2, stopOffset: 68.5 },
      { origin: tower, venueId: 'boxing', width: 5.0, stopOffset: 8.6 },
      { origin: tower, venueId: 'snowball', width: 5.0, stopOffset: 19.2 },
    ];

    for (const s of spokeTargets) {
      const target = new THREE.Vector2(VENUES[s.venueId].center.x, VENUES[s.venueId].center.z);
      const dir = target.clone().sub(s.origin).normalize();
      const startOffset = s.origin === pond ? POND_RADIUS + 0.15 : 6.2;
      const start = s.origin.clone().addScaledVector(dir, startOffset);
      const end = target.clone().addScaledVector(dir, -s.stopOffset);
      if (start.distanceTo(end) > 1.0) {
        this.walkways.push({
          from: start,
          to: end,
          width: s.width,
          venueId: s.venueId,
        });
      }
    }
  }

  private buildSnowTerrain(): void {
    const geo = this.trackGeo(new THREE.PlaneGeometry(TERRAIN_SIZE, TERRAIN_SIZE, 72, 72));
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, getTerrainHeight(x, z));
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();

    const snowMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 36, 36, {
        roughness: 0.9,
        metalness: 0.02,
      })
    );

    const mesh = new THREE.Mesh(geo, snowMat);
    mesh.receiveShadow = true;
    mesh.name = 'SnowTerrainMesh';
    this.group.add(mesh);

    // Seamless snowy valley floor extension under the extended northern Parkour Koruluk (z in [-338, -176])
    const extGeo = this.trackGeo(new THREE.PlaneGeometry(140, 164, 1, 1));
    extGeo.rotateX(-Math.PI / 2);
    const extMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 14, 16, {
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const extMesh = new THREE.Mesh(extGeo, extMat);
    extMesh.position.set(33, -0.01, -258);
    extMesh.receiveShadow = true;
    extMesh.name = 'ParkourKorulukFloor';
    this.group.add(extMesh);
  }

  private buildCobblePlazaAndWalkways(): void {
    const stoneMat = this.trackMat(
      PBRTextureFactory.createMaterial('stone_wall', 3, 1, {
        roughness: 0.85,
        metalness: 0.04,
      })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 2, 1, {
        roughness: 0.32,
        metalness: 0.86,
      })
    );
    const snowTrimMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 4, 4, {
        roughness: 0.92,
        metalness: 0.02,
      })
    );

    // 1. Main central stone/marble plaza ring around pond (calmer paving detail for smoother look & FPS)
    const ringGeo = this.trackGeo(new THREE.RingGeometry(POND_RADIUS - 0.15, MAIN_PLAZA_OUTER, 56, 1));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      PBRTextureFactory.createMaterial('cobble', 8, 8, {
        roughness: 0.84,
        metalness: 0.04,
        normalScale: new THREE.Vector2(0.42, 0.42),
      })
    );
    const mainRing = new THREE.Mesh(ringGeo, ringMat);
    mainRing.position.set(POND_POSITION.x, 0.032, POND_POSITION.z);
    mainRing.receiveShadow = true;
    this.group.add(mainRing);

    // Decorative inlaid antique brass compass ring + diamond medallions on the central plaza
    const inlayGeo = this.trackGeo(new THREE.RingGeometry(16.2, 16.65, 56));
    inlayGeo.rotateX(-Math.PI / 2);
    const inlay = new THREE.Mesh(inlayGeo, brassMat);
    inlay.position.set(POND_POSITION.x, 0.042, POND_POSITION.z);
    inlay.receiveShadow = true;
    this.group.add(inlay);

    const innerInlayGeo = this.trackGeo(new THREE.RingGeometry(15.96, 16.08, 56));
    innerInlayGeo.rotateX(-Math.PI / 2);
    const innerInlay = new THREE.Mesh(innerInlayGeo, brassMat);
    innerInlay.position.set(POND_POSITION.x, 0.041, POND_POSITION.z);
    innerInlay.receiveShadow = true;
    this.group.add(innerInlay);

    const medallionGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.03, 0.62));
    const medallionInst = new THREE.InstancedMesh(medallionGeo, brassMat, 8);
    const mDummy = new THREE.Object3D();
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      mDummy.position.set(
        POND_POSITION.x + Math.sin(ang) * 16.425,
        0.04,
        POND_POSITION.z + Math.cos(ang) * 16.425
      );
      mDummy.rotation.set(0, ang + Math.PI / 4, 0);
      mDummy.scale.set(1, 1, 1);
      mDummy.updateMatrix();
      medallionInst.setMatrixAt(i, mDummy.matrix);
    }
    medallionInst.instanceMatrix.needsUpdate = true;
    medallionInst.receiveShadow = true;
    this.group.add(medallionInst);

    // Simplified low-poly kerbstone block & snow-cap geometries (lighter vertex & shadow load)
    const kerbGeo = this.trackGeo(new THREE.BoxGeometry(0.34, 0.19, 0.96));
    kerbGeo.translate(0, 0.095, 0);
    const kerbSnowGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.055, 0.82));
    const kerbPlacements: { x: number; y: number; z: number; rotY: number; sx: number; sy: number; sz: number; hasSnow: boolean; tint: number }[] = [];
    const kerbRand = seededRandom(4099);

    // Pond perimeter stone curbing collar (scale Y height, not Z radius)
    const pondCurbGeo = this.trackGeo(new THREE.TorusGeometry(POND_RADIUS + 0.15, 0.26, 6, 40));
    pondCurbGeo.rotateX(Math.PI / 2);
    const pondCurb = new THREE.Mesh(pondCurbGeo, stoneMat);
    pondCurb.scale.set(1, 0.56, 1);
    pondCurb.position.set(POND_POSITION.x, 0.1, POND_POSITION.z);
    pondCurb.castShadow = false;
    pondCurb.receiveShadow = true;
    this.group.add(pondCurb);

    const pondBlockCount = 28;
    const pondBlockCircum = 2 * Math.PI * (POND_RADIUS + 0.22);
    const pondBlockLen = (pondBlockCircum / pondBlockCount) * 0.94;
    for (let i = 0; i < pondBlockCount; i++) {
      const ang = (i / pondBlockCount) * Math.PI * 2;
      kerbPlacements.push({
        x: POND_POSITION.x + Math.sin(ang) * (POND_RADIUS + 0.22),
        y: 0.01,
        z: POND_POSITION.z + Math.cos(ang) * (POND_RADIUS + 0.22),
        rotY: ang + Math.PI / 2,
        sx: 1.25,
        sy: 1.18 + (kerbRand() - 0.5) * 0.05,
        sz: pondBlockLen / 0.96,
        hasSnow: kerbRand() > 0.45,
        tint: 0.88 + kerbRand() * 0.16,
      });
    }

    // Central plaza circle outer stone kerbstones (skipping walkway openings)
    const plazaBlockCount = 64;
    const plazaCircum = 2 * Math.PI * MAIN_PLAZA_OUTER;
    const plazaBlockLen = (plazaCircum / plazaBlockCount) * 0.95;
    for (let i = 0; i < plazaBlockCount; i++) {
      const ang = (i / plazaBlockCount) * Math.PI * 2;
      const kx = POND_POSITION.x + Math.sin(ang) * MAIN_PLAZA_OUTER;
      const kz = POND_POSITION.z + Math.cos(ang) * MAIN_PLAZA_OUTER;
      if (this.isPointOnWalkway(kx, kz, 0.25)) continue;
      kerbPlacements.push({
        x: kx,
        y: -0.02,
        z: kz,
        rotY: ang + Math.PI / 2,
        sx: 1.18,
        sy: 1.0 + (kerbRand() - 0.5) * 0.06,
        sz: plazaBlockLen / 0.96,
        hasSnow: kerbRand() > 0.35,
        tint: 0.86 + kerbRand() * 0.18,
      });
    }

    // 2. Countdown Tower stone terrace disc + edging ring
    const towerDiscGeo = this.trackGeo(new THREE.CircleGeometry(TOWER_DISC_RADIUS, 36));
    towerDiscGeo.rotateX(-Math.PI / 2);
    const towerDiscMat = this.trackMat(
      PBRTextureFactory.createMaterial('cobble', 4, 4, {
        roughness: 0.84,
        metalness: 0.04,
        normalScale: new THREE.Vector2(0.42, 0.42),
      })
    );
    const towerDisc = new THREE.Mesh(towerDiscGeo, towerDiscMat);
    towerDisc.position.set(TOWER_POSITION.x, 0.03, TOWER_POSITION.z);
    towerDisc.receiveShadow = true;
    this.group.add(towerDisc);

    const towerRingGeo = this.trackGeo(
      new THREE.RingGeometry(TOWER_DISC_RADIUS - 0.65, TOWER_DISC_RADIUS + 0.05, 36)
    );
    towerRingGeo.rotateX(-Math.PI / 2);
    const towerRing = new THREE.Mesh(towerRingGeo, stoneMat);
    towerRing.position.set(TOWER_POSITION.x, 0.04, TOWER_POSITION.z);
    towerRing.receiveShadow = true;
    this.group.add(towerRing);

    const towerKerbCount = 32;
    const towerKerbLen = ((2 * Math.PI * (TOWER_DISC_RADIUS + 0.08)) / towerKerbCount) * 0.94;
    for (let i = 0; i < towerKerbCount; i++) {
      const ang = (i / towerKerbCount) * Math.PI * 2;
      const kx = TOWER_POSITION.x + Math.sin(ang) * (TOWER_DISC_RADIUS + 0.08);
      const kz = TOWER_POSITION.z + Math.cos(ang) * (TOWER_DISC_RADIUS + 0.08);
      if (this.isPointOnWalkway(kx, kz, 0.2)) continue;
      kerbPlacements.push({
        x: kx,
        y: -0.02,
        z: kz,
        rotY: ang + Math.PI / 2,
        sx: 1.05,
        sy: 0.94 + (kerbRand() - 0.5) * 0.05,
        sz: towerKerbLen / 0.96,
        hasSnow: kerbRand() > 0.4,
        tint: 0.87 + kerbRand() * 0.18,
      });
    }

    // 3. Radiating stone boulevards with lighter kerbstones
    for (const w of this.walkways) {
      const diff = w.to.clone().sub(w.from);
      const len = diff.length();
      if (len < 0.5) continue;
      const dir = diff.clone().divideScalar(len);
      const mid = w.from.clone().addScaledVector(diff, 0.5);
      const angle = Math.atan2(diff.x, diff.y);

      const rx = Math.max(1, Math.round(w.width * 0.4));
      const ry = Math.max(1, Math.round(len * 0.26));
      const pathMat = this.trackMat(
        PBRTextureFactory.createMaterial('cobble', rx, ry, {
          roughness: 0.84,
          metalness: 0.04,
          normalScale: new THREE.Vector2(0.42, 0.42),
        })
      );
      const pathGeo = this.trackGeo(new THREE.PlaneGeometry(w.width, len));
      pathGeo.rotateX(-Math.PI / 2);
      const pathMesh = new THREE.Mesh(pathGeo, pathMat);
      pathMesh.position.set(mid.x, 0.026, mid.y);
      pathMesh.rotation.y = angle;
      pathMesh.receiveShadow = true;
      this.group.add(pathMesh);

      // Left & right kerbstones (wider 2.2m blocks -> less geometry & cleaner edge)
      const perp = new THREE.Vector2(-dir.y, dir.x);
      const segStep = 2.2;
      const segCount = Math.max(1, Math.floor(len / segStep));
      const actualStep = len / segCount;
      for (const side of [-1, 1]) {
        const curbOffset = (w.width / 2 + 0.19) * side;
        for (let s = 0; s < segCount; s++) {
          const dist = (s + 0.5) * actualStep;
          const cx = w.from.x + dir.x * dist + perp.x * curbOffset;
          const cz = w.from.y + dir.y * dist + perp.y * curbOffset;
          if (getMinDistToGoKartTrack(cx, cz) < GOKART_TRACK_CLEARANCE) continue;
          kerbPlacements.push({
            x: cx,
            y: -0.02,
            z: cz,
            rotY: angle,
            sx: 1.0,
            sy: 0.92 + (kerbRand() - 0.5) * 0.1,
            sz: (actualStep * 0.94) / 0.96,
            hasSnow: kerbRand() > 0.2,
            tint: 0.84 + kerbRand() * 0.24,
          });
        }
      }
    }

    // Batch all carved stone kerbstones & snow caps into 2 InstancedMeshes (minimal draw calls!)
    if (kerbPlacements.length > 0) {
      const kerbInst = new THREE.InstancedMesh(kerbGeo, stoneMat, kerbPlacements.length);
      const snowPlacements = kerbPlacements.filter((k) => k.hasSnow);
      const snowInst = new THREE.InstancedMesh(kerbSnowGeo, snowTrimMat, Math.max(1, snowPlacements.length));
      const dummy = new THREE.Object3D();
      const tintColor = new THREE.Color();

      kerbPlacements.forEach((k, i) => {
        dummy.position.set(k.x, k.y, k.z);
        dummy.rotation.set(0, k.rotY, 0);
        dummy.scale.set(k.sx, k.sy, k.sz);
        dummy.updateMatrix();
        kerbInst.setMatrixAt(i, dummy.matrix);
        tintColor.setRGB(k.tint, k.tint * 0.98, k.tint * 0.94);
        kerbInst.setColorAt(i, tintColor);
      });
      kerbInst.instanceMatrix.needsUpdate = true;
      if (kerbInst.instanceColor) kerbInst.instanceColor.needsUpdate = true;
      kerbInst.castShadow = false;
      kerbInst.receiveShadow = true;
      this.group.add(kerbInst);

      snowPlacements.forEach((k, i) => {
        dummy.position.set(k.x, k.y + 0.21 * k.sy + 0.015, k.z);
        dummy.rotation.set(0, k.rotY, 0);
        dummy.scale.set(k.sx * 0.92, 0.8 + kerbRand() * 0.45, k.sz * 0.88);
        dummy.updateMatrix();
        snowInst.setMatrixAt(i, dummy.matrix);
      });
      snowInst.count = snowPlacements.length;
      snowInst.instanceMatrix.needsUpdate = true;
      snowInst.receiveShadow = true;
      this.group.add(snowInst);
    }

    // Venue welcome cobble aprons so building entrances feel grounded
    const apronIds: { id: VenueId; radius: number }[] = [
      { id: 'kahvehane', radius: 13.5 },
      { id: 'arcade', radius: 13.2 },
      { id: 'fairground', radius: 13.0 },
      { id: 'dj_stage', radius: 14.5 },
      { id: 'boxing', radius: 11.4 },
    ];
    for (const a of apronIds) {
      const c = VENUES[a.id].center;
      const g = this.trackGeo(new THREE.CircleGeometry(a.radius, 28));
      g.rotateX(-Math.PI / 2);
      const m = this.trackMat(
        PBRTextureFactory.createMaterial('cobble', 4, 4, {
          roughness: 0.86,
          normalScale: new THREE.Vector2(0.42, 0.42),
        })
      );
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(c.x, 0.02, c.z);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildCentralBalustrade(collision?: SpatialCollision): void {
    const r = MAIN_PLAZA_OUTER;
    const stoneMat = this.trackMat(
      PBRTextureFactory.createMaterial('stone_wall', 1, 1, {
        roughness: 0.84,
        metalness: 0.05,
      })
    );
    const snowMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 1, 1, {
        roughness: 0.9,
      })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        roughness: 0.34,
        metalness: 0.85,
      })
    );

    const postBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 0.24, 0.68));
    const postShaftGeo = this.trackGeo(new THREE.BoxGeometry(0.5, 0.9, 0.5));
    const postCapGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.14, 0.62));
    const snowCapGeo = this.trackGeo(new THREE.SphereGeometry(0.3, 8, 6));
    const orbGeo = this.trackGeo(new THREE.SphereGeometry(0.12, 10, 8));

    const postCount = 28;
    for (let i = 0; i < postCount; i++) {
      const ang = (i / postCount) * Math.PI * 2;
      const x = POND_POSITION.x + Math.sin(ang) * r;
      const z = POND_POSITION.z + Math.cos(ang) * r;

      // Leave wide generous openings wherever a boulevard crosses the ring
      if (this.isPointOnWalkway(x, z, 2.2)) continue;

      const post = new THREE.Group();
      post.position.set(x, 0, z);
      post.rotation.y = ang;

      const base = new THREE.Mesh(postBaseGeo, stoneMat);
      base.position.y = 0.12;
      base.castShadow = true;
      base.receiveShadow = true;
      post.add(base);

      const shaft = new THREE.Mesh(postShaftGeo, stoneMat);
      shaft.position.y = 0.68;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      post.add(shaft);

      const cap = new THREE.Mesh(postCapGeo, stoneMat);
      cap.position.y = 1.2;
      cap.castShadow = true;
      post.add(cap);

      const snowPuff = new THREE.Mesh(snowCapGeo, snowMat);
      snowPuff.scale.set(1.05, 0.36, 1.05);
      snowPuff.position.y = 1.3;
      post.add(snowPuff);

      if (i % 2 === 0) {
        const orb = new THREE.Mesh(orbGeo, brassMat);
        orb.position.y = 1.44;
        post.add(orb);
      }

      this.group.add(post);

      collision?.addCircle({
        id: `plaza_balustrade_${i}`,
        x,
        z,
        radius: 0.45,
      });
    }
  }

  private buildStreetLamps(collision?: SpatialCollision): void {
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1C2128',
        roughness: 0.44,
        metalness: 0.78,
      })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        roughness: 0.3,
        metalness: 0.88,
      })
    );
    const snowMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 1, 1, { roughness: 0.9 })
    );

    const plinthGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.36, 0.56, 8));
    const plinthLipGeo = this.trackGeo(new THREE.CylinderGeometry(0.26, 0.24, 0.12, 8));
    const lowerShaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.165, 1.48, 8));
    const collarGeo = this.trackGeo(new THREE.TorusGeometry(0.135, 0.032, 6, 12));
    const upperShaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.1, 2.52, 8));
    const ladderBarGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.72, 6));
    const ladderTipGeo = this.trackGeo(new THREE.SphereGeometry(0.036, 8, 6));

    // Shared wrought-iron S-scroll bracket geometry under the lantern crown
    const scrollCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.055, -0.34, 0),
      new THREE.Vector3(0.19, -0.27, 0),
      new THREE.Vector3(0.26, -0.14, 0),
      new THREE.Vector3(0.21, -0.02, 0),
      new THREE.Vector3(0.14, -0.06, 0),
      new THREE.Vector3(0.16, -0.13, 0),
      new THREE.Vector3(0.23, -0.04, 0),
      new THREE.Vector3(0.32, 0.02, 0),
    ]);
    const scrollBracketGeo = this.trackGeo(new THREE.TubeGeometry(scrollCurve, 18, 0.017, 6, false));

    // Smaller lower plinth volute scroll
    const baseScrollCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.14, 0.08, 0),
      new THREE.Vector3(0.23, 0.14, 0),
      new THREE.Vector3(0.22, 0.28, 0),
      new THREE.Vector3(0.15, 0.42, 0),
      new THREE.Vector3(0.11, 0.54, 0),
    ]);
    const baseScrollGeo = this.trackGeo(new THREE.TubeGeometry(baseScrollCurve, 10, 0.015, 5, false));

    // Hexagonal lantern cage geometries
    const lanternTrayGeo = this.trackGeo(new THREE.CylinderGeometry(0.175, 0.095, 0.1, 6));
    const glassGeo = this.trackGeo(new THREE.CylinderGeometry(0.215, 0.145, 0.5, 6));
    const cageStrutGeo = this.trackGeo(new THREE.CylinderGeometry(0.013, 0.011, 0.56, 5));
    const cageMidBandGeo = this.trackGeo(new THREE.TorusGeometry(0.186, 0.014, 5, 6));
    const cageRimGeo = this.trackGeo(new THREE.TorusGeometry(0.228, 0.018, 6, 6));
    const lanternCapGeo = this.trackGeo(new THREE.ConeGeometry(0.33, 0.25, 6));
    const lanternCapTrimGeo = this.trackGeo(new THREE.CylinderGeometry(0.34, 0.315, 0.045, 6));
    const finialBaseGeo = this.trackGeo(new THREE.CylinderGeometry(0.04, 0.07, 0.09, 6));
    const finialGeo = this.trackGeo(new THREE.SphereGeometry(0.056, 8, 6));
    const finialSpikeGeo = this.trackGeo(new THREE.ConeGeometry(0.025, 0.14, 6));
    const roofSnowGeo = this.trackGeo(new THREE.ConeGeometry(0.295, 0.125, 6));

    // Shared warm halo glow sprite material texture
    const haloTex = this.createWarmHaloTexture();
    const haloBaseMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: haloTex,
        color: '#FFD38A',
        transparent: true,
        opacity: 0.45,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    const lampSpots: { x: number; z: number; hasLight: boolean }[] = [
      // Central plaza ring around pond (verified clear of boulevards & firepits)
      { x: -18.5, z: 19.5, hasLight: true },
      { x: 20.5, z: 22.0, hasLight: true },
      { x: -22.5, z: 3.0, hasLight: true },
      { x: 20.5, z: 5.5, hasLight: true },
      // Grand north boulevard (Pond -> Tower, verified clear of balustrade posts)
      { x: -4.8, z: -4.0, hasLight: true },
      { x: 4.8, z: -4.0, hasLight: true },
      { x: -4.8, z: -11.5, hasLight: false },
      { x: 4.8, z: -11.5, hasLight: false },
    ];

    // Add flanking boulevard lamps along all radiating spokes to distant venues
    let realLightsAdded = lampSpots.filter((l) => l.hasLight).length;
    const maxPointLights = 14;

    for (const w of this.walkways) {
      const diff = w.to.clone().sub(w.from);
      const len = diff.length();
      if (len < 16) continue;
      const dir = diff.clone().divideScalar(len);
      const perp = new THREE.Vector2(-dir.y, dir.x);
      const stepDist = 20;
      const count = Math.max(1, Math.floor((len - 10) / stepDist));
      for (let i = 0; i <= count; i++) {
        const d = 7 + i * stepDist;
        if (d > len - 4) break;
        const center = w.from.clone().addScaledVector(dir, d);
        const offset = w.width * 0.5 + 1.05;
        for (const side of [-1, 1]) {
          const lx = center.x + perp.x * offset * side;
          const lz = center.y + perp.y * offset * side;
          // Exclude any lamp within 15m of any F1 Go-Kart track point / inner curb
          if (getMinDistToGoKartTrack(lx, lz) < GOKART_TRACK_CLEARANCE + 1.5) continue;
          // Exclude Buz Pisti (Ice Skating) rental chalet / kiosk footprint
          const iceC = VENUES.iceskating.center;
          if (lx >= iceC.x - 25.0 && lx <= iceC.x - 14.0 && lz >= iceC.z + 2.0 && lz <= iceC.z + 18.0) continue;
          // Exclude Boxing Ring perimeter & NW corner clearance
          const boxC = VENUES.boxing.center;
          if (Math.hypot(lx - boxC.x, lz - boxC.z) < VENUES.boxing.radius + 4.0) continue;
          // Avoid overlapping an existing lamp
          if (lampSpots.some((s) => Math.hypot(s.x - lx, s.z - lz) < 6.0)) continue;
          const giveLight = side === -1 && i === 0 && realLightsAdded < maxPointLights;
          if (giveLight) realLightsAdded++;
          lampSpots.push({ x: lx, z: lz, hasLight: giveLight });
        }
      }
    }

    lampSpots.forEach((spot, idx) => {
      const lamp = new THREE.Group();
      lamp.position.set(spot.x, 0, spot.z);

      const plinth = new THREE.Mesh(plinthGeo, ironMat);
      plinth.position.y = 0.28;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      lamp.add(plinth);

      const plinthLip = new THREE.Mesh(plinthLipGeo, brassMat);
      plinthLip.position.y = 0.58;
      lamp.add(plinthLip);

      const lower = new THREE.Mesh(lowerShaftGeo, ironMat);
      lower.position.y = 1.3;
      lower.castShadow = true;
      lamp.add(lower);

      // Decorative base scrolls around plinth shoulder
      for (let b = 0; b < 4; b++) {
        const bs = new THREE.Mesh(baseScrollGeo, ironMat);
        bs.position.y = 0.54;
        bs.rotation.y = b * (Math.PI / 2);
        lamp.add(bs);
      }

      const collar1 = new THREE.Mesh(collarGeo, brassMat);
      collar1.rotation.x = Math.PI / 2;
      collar1.position.y = 2.04;
      lamp.add(collar1);

      const upper = new THREE.Mesh(upperShaftGeo, ironMat);
      upper.position.y = 3.28;
      upper.castShadow = true;
      lamp.add(upper);

      // Classic Victorian lamplighter crossbar
      const bar = new THREE.Mesh(ladderBarGeo, ironMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.y = 4.18;
      lamp.add(bar);
      for (const side of [-1, 1]) {
        const tip = new THREE.Mesh(ladderTipGeo, brassMat);
        tip.position.set(side * 0.37, 4.18, 0);
        lamp.add(tip);
      }

      const collar2 = new THREE.Mesh(collarGeo, brassMat);
      collar2.scale.setScalar(0.84);
      collar2.rotation.x = Math.PI / 2;
      collar2.position.y = 4.46;
      lamp.add(collar2);

      // 4 decorative wrought-iron scroll brackets under the lantern crown
      for (let s = 0; s < 4; s++) {
        const bracket = new THREE.Mesh(scrollBracketGeo, ironMat);
        bracket.position.y = 4.56;
        bracket.rotation.y = s * (Math.PI / 2);
        lamp.add(bracket);
      }

      // Hexagonal lantern cage assembly
      const tray = new THREE.Mesh(lanternTrayGeo, ironMat);
      tray.position.y = 4.59;
      lamp.add(tray);

      const glass = new THREE.Mesh(glassGeo, this.lanternGlassMat);
      glass.position.y = 4.88;
      lamp.add(glass);

      const midBand = new THREE.Mesh(cageMidBandGeo, ironMat);
      midBand.rotation.x = Math.PI / 2;
      midBand.rotation.z = Math.PI / 6;
      midBand.position.y = 4.88;
      lamp.add(midBand);

      const topRim = new THREE.Mesh(cageRimGeo, brassMat);
      topRim.rotation.x = Math.PI / 2;
      topRim.rotation.z = Math.PI / 6;
      topRim.position.y = 5.13;
      lamp.add(topRim);

      // 6 tapered wrought-iron corner struts framing the hexagonal glass
      for (let c = 0; c < 6; c++) {
        const ang = (c / 6) * Math.PI * 2 + Math.PI / 6;
        const strut = new THREE.Mesh(cageStrutGeo, ironMat);
        const midR = 0.19;
        strut.position.set(Math.cos(ang) * midR, 4.88, Math.sin(ang) * midR);
        strut.rotation.z = -Math.cos(ang) * 0.135;
        strut.rotation.x = Math.sin(ang) * 0.135;
        lamp.add(strut);
      }

      const capTrim = new THREE.Mesh(lanternCapTrimGeo, ironMat);
      capTrim.position.y = 5.15;
      lamp.add(capTrim);

      const cap = new THREE.Mesh(lanternCapGeo, ironMat);
      cap.position.y = 5.29;
      lamp.add(cap);

      const capSnow = new THREE.Mesh(roofSnowGeo, snowMat);
      capSnow.position.y = 5.34;
      lamp.add(capSnow);

      const finialBase = new THREE.Mesh(finialBaseGeo, brassMat);
      finialBase.position.y = 5.44;
      lamp.add(finialBase);

      const finial = new THREE.Mesh(finialGeo, brassMat);
      finial.position.y = 5.52;
      lamp.add(finial);

      const spike = new THREE.Mesh(finialSpikeGeo, brassMat);
      spike.position.y = 5.62;
      lamp.add(spike);

      // Soft warm halo glow sprite visible at dusk/night
      const haloMat = haloBaseMat.clone();
      this.trackMat(haloMat);
      const halo = new THREE.Sprite(haloMat);
      const haloScale = spot.hasLight ? 2.55 : 2.05;
      halo.scale.set(haloScale, haloScale, 1);
      halo.position.set(0, 4.9, 0);
      lamp.add(halo);
      this.lampHalos.push({
        sprite: halo,
        baseOpacity: spot.hasLight ? 0.62 : 0.44,
        phase: idx * 1.13,
      });

      if (spot.hasLight) {
        const pt = new THREE.PointLight('#FFBE6B', 2.6, 22, 2);
        pt.position.set(0, 4.82, 0);
        lamp.add(pt);
        this.lampLights.push(pt);
        this.baseLampIntensities.push(2.6);
      }

      this.group.add(lamp);

      collision?.addCircle({
        id: `street_lamp_${idx}`,
        x: spot.x,
        z: spot.z,
        radius: 0.36,
      });
    });
  }

  private buildOverheadStringLights(collision?: SpatialCollision): void {
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1C2128',
        roughness: 0.5,
        metalness: 0.72,
      })
    );
    const cableMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#14171C',
        roughness: 0.8,
        metalness: 0.2,
      })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        roughness: 0.32,
        metalness: 0.85,
      })
    );

    const poleCount = 8;
    const poleRadius = 25.5;
    const poleHeight = 7.4;
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.085, 0.145, poleHeight, 8));
    const poleCapGeo = this.trackGeo(new THREE.SphereGeometry(0.15, 10, 8));

    const poleTops: THREE.Vector3[] = [];
    for (let i = 0; i < poleCount; i++) {
      const ang = (i / poleCount) * Math.PI * 2 + Math.PI / 8;
      const x = POND_POSITION.x + Math.sin(ang) * poleRadius;
      const z = POND_POSITION.z + Math.cos(ang) * poleRadius;

      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.set(x, poleHeight / 2, z);
      pole.castShadow = true;
      this.group.add(pole);

      const cap = new THREE.Mesh(poleCapGeo, brassMat);
      cap.position.set(x, poleHeight + 0.08, z);
      this.group.add(cap);

      poleTops.push(new THREE.Vector3(x, poleHeight - 0.12, z));

      collision?.addCircle({
        id: `festoon_pole_${i}`,
        x,
        z,
        radius: 0.26,
      });
    }

    // Perimeter octagon festoons + 4 dramatic crisscrossing overhead plaza spans
    const spans: [THREE.Vector3, THREE.Vector3, number][] = [];
    for (let i = 0; i < poleCount; i++) {
      spans.push([poleTops[i], poleTops[(i + 1) % poleCount], 1.25]);
    }
    spans.push([poleTops[0], poleTops[4], 2.2]);
    spans.push([poleTops[1], poleTops[5], 2.2]);
    spans.push([poleTops[2], poleTops[6], 2.2]);
    spans.push([poleTops[3], poleTops[7], 2.2]);

    const bulbPalette = [
      new THREE.Color('#FFD37A'),
      new THREE.Color('#F4EFE6'),
      new THREE.Color('#D4A259'),
      new THREE.Color('#E38C64'),
    ];
    const bulbPositions: THREE.Vector3[] = [];
    const rand = seededRandom(2027);

    for (const [a, b, sag] of spans) {
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= sag;
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      const tubeGeo = this.trackGeo(new THREE.TubeGeometry(curve, 18, 0.024, 5, false));
      const cable = new THREE.Mesh(tubeGeo, cableMat);
      this.group.add(cable);

      const length = a.distanceTo(b);
      const bulbCount = Math.max(10, Math.floor(length / 1.75));
      for (let j = 1; j < bulbCount; j++) {
        const t = j / bulbCount;
        const p = curve.getPoint(t);
        p.y -= 0.12;
        bulbPositions.push(p);
      }
    }

    const bulbGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 8, 6));
    const bulbInst = new THREE.InstancedMesh(bulbGeo, this.twinkleMat, bulbPositions.length);
    const dummy = new THREE.Object3D();

    bulbPositions.forEach((p, idx) => {
      dummy.position.copy(p);
      dummy.scale.setScalar(0.85 + rand() * 0.35);
      dummy.updateMatrix();
      bulbInst.setMatrixAt(idx, dummy.matrix);

      const baseColor = bulbPalette[idx % bulbPalette.length].clone();
      bulbInst.setColorAt(idx, baseColor);
      this.bulbInfos.push({ baseColor, phase: rand() * Math.PI * 2 });
    });

    bulbInst.instanceMatrix.needsUpdate = true;
    if (bulbInst.instanceColor) bulbInst.instanceColor.needsUpdate = true;
    this.group.add(bulbInst);
    this.bulbMeshes.push(bulbInst);
  }

  private buildSnowdriftsAndBoulders(collision?: SpatialCollision): void {
    const rand = seededRandom(777);
    const snowMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 2, 2, {
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    const boulderMat = this.trackMat(
      PBRTextureFactory.createMaterial('stone_wall', 1.5, 1.5, {
        roughness: 0.88,
        metalness: 0.03,
      })
    );

    // Sculpted snowdrift mounds across the spacious 320m winter grounds
    const driftGeo = this.trackGeo(new THREE.SphereGeometry(1, 14, 10));
    const driftCount = 110;
    const driftInst = new THREE.InstancedMesh(driftGeo, snowMat, driftCount);
    const dummy = new THREE.Object3D();

    let placed = 0;
    let attempts = 0;
    while (placed < driftCount && attempts < 1400) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const dist = 32 + rand() * 130;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;
      if (Math.abs(x) > 168 || Math.abs(z) > 168) continue;
      if (this.isInsideExclusion(x, z, 3.2)) continue;

      const y = getTerrainHeight(x, z);
      const sx = 2.4 + rand() * 4.4;
      const sy = 0.45 + rand() * 0.82;
      const sz = 1.9 + rand() * 3.4;
      dummy.position.set(x, y + sy * 0.12, z);
      dummy.rotation.set(0, rand() * Math.PI * 2, 0);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      driftInst.setMatrixAt(placed++, dummy.matrix);
    }
    driftInst.count = placed;
    driftInst.instanceMatrix.needsUpdate = true;
    driftInst.receiveShadow = true;
    this.group.add(driftInst);

    // Frosted boulders (faceted dodecahedrons with subtle snow caps)
    const boulderGeo = this.trackGeo(new THREE.DodecahedronGeometry(1, 1));
    const bPos = boulderGeo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bPos.count; i++) {
      const vx = bPos.getX(i);
      const vy = bPos.getY(i);
      const vz = bPos.getZ(i);
      const n = 0.84 + Math.sin(vx * 3.1 + vz * 2.4) * 0.12 + Math.cos(vy * 4.2) * 0.08;
      bPos.setXYZ(i, vx * n, vy * n * 0.72, vz * n);
    }
    bPos.needsUpdate = true;
    boulderGeo.computeVertexNormals();

    const boulderCapGeo = this.trackGeo(
      new THREE.SphereGeometry(0.95, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.45)
    );
    const boulderCount = 72;
    const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
    const capInst = new THREE.InstancedMesh(boulderCapGeo, snowMat, boulderCount);
    let bPlaced = 0;
    attempts = 0;
    while (bPlaced < boulderCount && attempts < 1200) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const dist = 52 + rand() * 114;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;
      if (Math.abs(x) > 168 || Math.abs(z) > 168) continue;
      if (this.isInsideExclusion(x, z, 3.0)) continue;

      const y = getTerrainHeight(x, z);
      const s = 1.0 + rand() * 2.3;
      const ry = rand() * Math.PI * 2;

      dummy.position.set(x, y + s * 0.25, z);
      dummy.rotation.set(0, ry, 0);
      dummy.scale.set(s * (0.9 + rand() * 0.3), s * 0.85, s * (0.85 + rand() * 0.3));
      dummy.updateMatrix();
      boulderInst.setMatrixAt(bPlaced, dummy.matrix);

      dummy.position.set(x, y + s * 0.42, z);
      dummy.scale.set(s * 0.88, s * 0.48, s * 0.86);
      dummy.updateMatrix();
      capInst.setMatrixAt(bPlaced, dummy.matrix);

      this.placedBoulders.push({ x, z, radius: s * 0.9 });
      if (Math.abs(x) < PLAZA_HALF - 4 && Math.abs(z) < PLAZA_HALF - 4) {
        collision?.addCircle({
          id: `boulder_${bPlaced}`,
          x,
          z,
          radius: s * 0.72,
        });
      }
      bPlaced++;
    }
    boulderInst.count = bPlaced;
    capInst.count = bPlaced;
    boulderInst.instanceMatrix.needsUpdate = true;
    capInst.instanceMatrix.needsUpdate = true;
    boulderInst.castShadow = true;
    boulderInst.receiveShadow = true;
    this.group.add(boulderInst);
    this.group.add(capInst);
  }

  private buildPineForest(collision?: SpatialCollision): void {
    const rand = seededRandom(20261231);
    const maxTrees = 520;

    const barkMat = this.trackMat(
      PBRTextureFactory.createMaterial('bark', 1, 2, {
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    const needleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2D5447',
        roughness: 0.86,
        metalness: 0.02,
      })
    );
    const pineSnowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        roughness: 0.88,
        metalness: 0.03,
      })
    );

    // Taller trunk root embedded 0.65m into terrain so trees never float on steep alpine slopes
    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.4, 2.95, 7));

    // Richer 4-tier sculpted scalloped snow-draped pine silhouettes (shared geometries!)
    const tier1Geo = this.createScallopedConeGeometry(2.3, 2.65, 10, 3, 0.14, 0.24);
    const tier2Geo = this.createScallopedConeGeometry(1.88, 2.45, 10, 3, 0.14, 0.22);
    const tier3Geo = this.createScallopedConeGeometry(1.42, 2.15, 9, 3, 0.13, 0.18);
    const tier4Geo = this.createScallopedConeGeometry(0.92, 1.85, 8, 2, 0.11, 0.14);

    const snow1Geo = this.createScallopedConeGeometry(2.16, 1.05, 10, 2, 0.13, 0.22);
    const snow2Geo = this.createScallopedConeGeometry(1.75, 0.98, 10, 2, 0.13, 0.2);
    const snow3Geo = this.createScallopedConeGeometry(1.3, 0.9, 9, 2, 0.12, 0.16);
    const snow4Geo = this.createScallopedConeGeometry(0.84, 0.85, 8, 2, 0.1, 0.12);

    const baubleGeo = this.trackGeo(new THREE.SphereGeometry(0.115, 7, 6));

    const innerShadowRadius = 92;
    const heroBaubleRadius = 64;
    interface PinePlacement {
      x: number;
      y: number;
      z: number;
      scale: number;
      rotY: number;
      tone: number;
      dist: number;
    }
    const innerTrees: PinePlacement[] = [];
    const outerTrees: PinePlacement[] = [];

    let count = 0;
    let attempts = 0;
    while (count < maxTrees && attempts < 12000) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      // Dense alpine pine framing ring between 90..172m plus scenic groves inside 34..90m
      const dist = rand() < 0.32 ? 34 + rand() * 58 : 88 + rand() * 84;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;

      if (Math.abs(x) > 172 || Math.abs(z) > 172) continue;
      if (this.isInsideExclusion(x, z, 4.2)) continue;
      // Avoid clipping into any placed snow boulder
      let hitsBoulder = false;
      for (const b of this.placedBoulders) {
        if (Math.hypot(x - b.x, z - b.z) < b.radius + 1.8) {
          hitsBoulder = true;
          break;
        }
      }
      if (hitsBoulder) continue;
      // Keep direct sightline corridor from central pond through CountdownTower to DJ stage clear
      if (Math.abs(x) < 16 && z > -76 && z < 20) continue;

      const y = getTerrainHeight(x, z);
      const scale = 0.85 + rand() * 1.1;
      const rotY = rand() * Math.PI * 2;
      const tone = 0.78 + rand() * 0.44;

      const placement: PinePlacement = { x, y, z, scale, rotY, tone, dist };
      if (dist <= innerShadowRadius) {
        innerTrees.push(placement);
      } else {
        outerTrees.push(placement);
      }

      if (Math.abs(x) < PLAZA_HALF - 4 && Math.abs(z) < PLAZA_HALF - 4) {
        collision?.addCircle({
          id: `pine_tree_${count}`,
          x,
          z,
          radius: 0.56 * scale,
        });
      }

      count++;
    }

    const dummy = new THREE.Object3D();
    const shadeColor = new THREE.Color();
    const upperShade = new THREE.Color();

    const populatePineRing = (trees: PinePlacement[], castShadows: boolean): void => {
      if (trees.length === 0) return;

      const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, trees.length);
      const tier1 = new THREE.InstancedMesh(tier1Geo, needleMat, trees.length);
      const tier2 = new THREE.InstancedMesh(tier2Geo, needleMat, trees.length);
      const tier3 = new THREE.InstancedMesh(tier3Geo, needleMat, trees.length);
      const tier4 = new THREE.InstancedMesh(tier4Geo, needleMat, trees.length);
      const snow1 = new THREE.InstancedMesh(snow1Geo, pineSnowMat, trees.length);
      const snow2 = new THREE.InstancedMesh(snow2Geo, pineSnowMat, trees.length);
      const snow3 = new THREE.InstancedMesh(snow3Geo, pineSnowMat, trees.length);
      const snow4 = new THREE.InstancedMesh(snow4Geo, pineSnowMat, trees.length);

      for (let i = 0; i < trees.length; i++) {
        const { x, y, z, scale, rotY, tone } = trees[i];

        dummy.position.set(x, y + 0.82 * scale, z);
        dummy.rotation.set(0, rotY, 0);
        dummy.scale.set(scale, scale, scale);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 2.55 * scale, z);
        dummy.updateMatrix();
        tier1.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 3.4 * scale, z);
        dummy.updateMatrix();
        snow1.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 4.05 * scale, z);
        dummy.rotation.y = rotY + 0.52;
        dummy.updateMatrix();
        tier2.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 4.84 * scale, z);
        dummy.updateMatrix();
        snow2.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 5.42 * scale, z);
        dummy.rotation.y = rotY + 1.05;
        dummy.updateMatrix();
        tier3.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 6.12 * scale, z);
        dummy.updateMatrix();
        snow3.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 6.68 * scale, z);
        dummy.rotation.y = rotY + 1.62;
        dummy.updateMatrix();
        tier4.setMatrixAt(i, dummy.matrix);

        dummy.position.set(x, y + 7.26 * scale, z);
        dummy.updateMatrix();
        snow4.setMatrixAt(i, dummy.matrix);

        shadeColor.setRGB(0.13 * tone, 0.28 * tone, 0.23 * tone);
        upperShade.setRGB(0.17 * tone, 0.34 * tone, 0.27 * tone);
        tier1.setColorAt(i, shadeColor);
        tier2.setColorAt(i, shadeColor);
        tier3.setColorAt(i, upperShade);
        tier4.setColorAt(i, upperShade);
      }

      const meshes = [trunks, tier1, tier2, tier3, tier4, snow1, snow2, snow3, snow4];
      for (const m of meshes) {
        m.count = trees.length;
        m.instanceMatrix.needsUpdate = true;
        if (m.instanceColor) m.instanceColor.needsUpdate = true;
        m.castShadow = false;
        m.receiveShadow = castShadows;
        this.group.add(m);
      }

      if (castShadows) {
        trunks.castShadow = true;
        tier1.castShadow = true;
        tier2.castShadow = true;
      }
    };

    // Only inner visible ring casts shadows; distant outer-ring pines skip shadow pass
    populatePineRing(innerTrees, true);
    populatePineRing(outerTrees, false);

    // ─── Scenic Parkour Pine Grove ('Koruluk') + Warm Wooden Trail Lanterns ───
    // Flanks BOTH sides of the parkour corridor at 12m..26m from the platform centerline
    // with zero trees blocking any platform, and cozy wooden trail lanterns below.
    const korulukRand = seededRandom(20270101);
    const korulukPines: PinePlacement[] = [];
    for (let z = -92; z >= -302; z -= 6.2) {
      const cx = getParkourCenterlineX(z);
      for (const side of [-1, 1]) {
        // Two staggered rows per side for a lush, layered winter pine forest corridor
        const rowOffsets = [13.2 + korulukRand() * 4.8, 19.0 + korulukRand() * 6.8];
        for (const lat of rowOffsets) {
          const tx = cx + side * lat;
          const tz = z + (korulukRand() - 0.5) * 4.4;
          // Stay clear of Snowball Arena & DJ Stage near the southern entrance
          if (tz > -86) continue;
          if (Math.hypot(tx - VENUES.snowball.center.x, tz - VENUES.snowball.center.z) < VENUES.snowball.radius + 5.5) continue;
          if (Math.hypot(tx - VENUES.dj_stage.center.x, tz - VENUES.dj_stage.center.z) < VENUES.dj_stage.radius + 6.5) continue;
          const ty = getTerrainHeight(tx, tz);
          const scale = 0.95 + korulukRand() * 0.95;
          korulukPines.push({
            x: tx,
            y: ty,
            z: tz,
            scale,
            rotY: korulukRand() * Math.PI * 2,
            tone: 0.78 + korulukRand() * 0.4,
            dist: Math.hypot(tx, tz),
          });
          collision?.addCircle({
            id: `koruluk_pine_${korulukPines.length}`,
            x: tx,
            z: tz,
            radius: 0.55 * scale,
          });
        }
      }
    }
    populatePineRing(korulukPines, false);

    // Warm wooden trail lanterns along the ground path underneath the parkour koruluk
    const woodPostMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 1, 2, { roughness: 0.85, metalness: 0.05 })
    );
    const lanternCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.48, metalness: 0.74 })
    );
    const kPostGeo = this.trackGeo(new THREE.BoxGeometry(0.18, 2.55, 0.18));
    const kArmGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.12, 0.12));
    const kGlassGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.11, 0.34, 6));
    const kRoofGeo = this.trackGeo(new THREE.ConeGeometry(0.24, 0.18, 6));
    const kHaloTex = this.createWarmHaloTexture();
    const kHaloBaseMat = this.trackMat(
      new THREE.SpriteMaterial({
        map: kHaloTex,
        color: '#FFD38A',
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );

    let lanternIdx = 0;
    for (let z = -94; z >= -292; z -= 16) {
      const cx = getParkourCenterlineX(z);
      for (const side of [-1, 1]) {
        const lx = cx + side * 7.6;
        const lz = z + (side === 1 ? 4.0 : 0);
        const ly = getTerrainHeight(lx, lz);
        const lg = new THREE.Group();
        lg.position.set(lx, ly, lz);

        const post = new THREE.Mesh(kPostGeo, woodPostMat);
        post.position.y = 1.275;
        lg.add(post);

        const arm = new THREE.Mesh(kArmGeo, woodPostMat);
        arm.position.set(-side * 0.24, 2.42, 0);
        lg.add(arm);

        const glass = new THREE.Mesh(kGlassGeo, this.lanternGlassMat);
        glass.position.set(-side * 0.46, 2.16, 0);
        lg.add(glass);

        const roof = new THREE.Mesh(kRoofGeo, lanternCapMat);
        roof.position.set(-side * 0.46, 2.4, 0);
        lg.add(roof);

        const haloMat = kHaloBaseMat.clone();
        this.trackMat(haloMat);
        const halo = new THREE.Sprite(haloMat);
        halo.scale.set(2.1, 2.1, 1);
        halo.position.set(-side * 0.46, 2.16, 0);
        lg.add(halo);
        this.lampHalos.push({
          sprite: halo,
          baseOpacity: 0.54,
          phase: 100 + lanternIdx * 0.91,
        });

        this.group.add(lg);
        lanternIdx++;
      }
    }

    // Warm subtle golden bauble glints on inner plaza hero pines (single InstancedMesh = 1 draw call!)
    const heroPines = innerTrees.filter((t) => t.dist <= heroBaubleRadius);
    if (heroPines.length > 0) {
      const baubleSpots: { x: number; y: number; z: number; s: number; tone: number }[] = [];
      const tierBaubleSpec = [
        { yOff: 1.95, rad: 1.98, count: 4 },
        { yOff: 3.45, rad: 1.6, count: 3 },
        { yOff: 4.9, rad: 1.18, count: 3 },
        { yOff: 6.18, rad: 0.72, count: 2 },
      ];
      for (const hp of heroPines) {
        for (let ti = 0; ti < tierBaubleSpec.length; ti++) {
          const spec = tierBaubleSpec[ti];
          for (let b = 0; b < spec.count; b++) {
            const ang = hp.rotY + ti * 0.7 + (b / spec.count) * Math.PI * 2 + (rand() - 0.5) * 0.4;
            const r = spec.rad * hp.scale * (0.94 + rand() * 0.08);
            baubleSpots.push({
              x: hp.x + Math.cos(ang) * r,
              y: hp.y + (spec.yOff + (rand() - 0.5) * 0.22) * hp.scale,
              z: hp.z + Math.sin(ang) * r,
              s: (0.78 + rand() * 0.45) * hp.scale,
              tone: 0.85 + rand() * 0.3,
            });
          }
        }
      }

      const baubleInst = new THREE.InstancedMesh(baubleGeo, this.heroPineBaubleMat, baubleSpots.length);
      const bCol = new THREE.Color();
      baubleSpots.forEach((b, i) => {
        dummy.position.set(b.x, b.y, b.z);
        dummy.rotation.set(0, 0, 0);
        dummy.scale.setScalar(b.s);
        dummy.updateMatrix();
        baubleInst.setMatrixAt(i, dummy.matrix);
        bCol.setRGB(0.92 * b.tone, 0.72 * b.tone, 0.38 * b.tone);
        baubleInst.setColorAt(i, bCol);
      });
      baubleInst.count = baubleSpots.length;
      baubleInst.instanceMatrix.needsUpdate = true;
      if (baubleInst.instanceColor) baubleInst.instanceColor.needsUpdate = true;
      baubleInst.castShadow = false;
      baubleInst.receiveShadow = false;
      this.group.add(baubleInst);
    }
  }

  private isPointOnWalkway(x: number, z: number, extraPad = 0): boolean {
    const p = new THREE.Vector2(x, z);
    for (const w of this.walkways) {
      const ab = w.to.clone().sub(w.from);
      const lenSq = ab.lengthSq();
      if (lenSq < 0.001) continue;
      const t = Math.max(0, Math.min(1, p.clone().sub(w.from).dot(ab) / lenSq));
      const closest = w.from.clone().addScaledVector(ab, t);
      if (p.distanceTo(closest) < w.width * 0.5 + extraPad) return true;
    }
    return false;
  }

  private isInsideExclusion(x: number, z: number, pad: number): boolean {
    // Central plaza & pond
    if (Math.hypot(x - POND_POSITION.x, z - POND_POSITION.z) < MAIN_PLAZA_OUTER + 2.5 + pad) return true;
    // CountdownTower plaza
    if (Math.hypot(x - TOWER_POSITION.x, z - TOWER_POSITION.z) < TOWER_DISC_RADIUS + 2.0 + pad) return true;
    // F1 Go-Kart circuit: exclude ALL trees, snowdrifts, boulders & lamps within 15m of ANY track point
    if (getMinDistToGoKartTrack(x, z) < GOKART_TRACK_CLEARANCE + Math.min(pad, 3.0)) return true;
    // Also keep the Go-Kart pit lane, pit garage & grandstand zone clear
    if (x >= -116 && x <= -54 && z >= 18 && z <= 64) return true;
    // Keep Buz Pisti (Ice Skating) rental kiosk footprint clear of trees & boulders
    const iceCenter = VENUES.iceskating.center;
    if (x >= iceCenter.x - 26.5 - pad && x <= iceCenter.x - 13.5 + pad && z >= iceCenter.z + 1.5 - pad && z <= iceCenter.z + 18.5 + pad) {
      return true;
    }
    // Keep Boxing Ring NW corner & perimeter extra clear
    const boxCenter = VENUES.boxing.center;
    if (x >= boxCenter.x - 13.0 - pad && x <= boxCenter.x + 11.0 + pad && z >= boxCenter.z - 13.0 - pad && z <= boxCenter.z + 11.0 + pad) {
      return true;
    }
    // Entire Parkour corridor (x in [0, 68], z in [-325, -72]) — ZERO random trees/boulders may block platforms
    if (x >= 0 && x <= 68 && z >= -325 && z <= -72) return true;
    // All other venues
    for (const id of Object.keys(VENUES) as VenueId[]) {
      if (id === 'plaza' || id === 'gokart') continue;
      const v = VENUES[id];
      const extra =
        id === 'iceskating'
          ? 4.5
          : id === 'dj_stage'
          ? 6.0
          : id === 'snowball'
          ? 3.0
          : 3.5;
      if (Math.hypot(x - v.center.x, z - v.center.z) < v.radius + extra + pad) return true;
    }
    // Radiating boulevards
    if (this.isPointOnWalkway(x, z, pad)) return true;
    return false;
  }

  public update(time: number, nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    const lanternPulse = 0.94 + Math.sin(time * 2.1) * 0.04;
    this.lanternGlassMat.emissiveIntensity = nf <= 0.05 ? 0 : (0.2 + nf * 2.15) * lanternPulse;
    this.twinkleMat.emissiveIntensity = nf <= 0.05 ? 0.04 : 0.24 + nf * 2.25;
    this.heroPineBaubleMat.emissiveIntensity = (0.08 + nf * 0.95) * (0.9 + Math.sin(time * 1.65) * 0.1);

    for (let i = 0; i < this.lampLights.length; i++) {
      const flicker = 0.94 + Math.sin(time * 3.1 + i * 1.7) * 0.06;
      // Streetlamps turn completely off during bright daytime (nf === 0)
      this.lampLights[i].intensity = nf <= 0.05 ? 0 : nf * this.baseLampIntensities[i] * flicker;
    }

    for (let i = 0; i < this.lampHalos.length; i++) {
      const h = this.lampHalos[i];
      const glowFlicker = 0.92 + Math.sin(time * 2.4 + h.phase) * 0.08;
      const op = nf <= 0.05 ? 0 : Math.max(0, nf * h.baseOpacity * glowFlicker);
      (h.sprite.material as THREE.SpriteMaterial).opacity = op;
      h.sprite.visible = op > 0.01;
    }

    for (let i = 0; i < this.nightLightMaterials.length; i++) {
      this.nightLightMaterials[i].emissiveIntensity = nf <= 0.05 ? 0 : nf * 1.35;
    }

    const inst = this.bulbMeshes[0];
    if (inst && inst.instanceColor) {
      const c = this.tempBulbColor;
      const dimScale = 0.45 + nf * 0.72;
      for (let i = 0; i < this.bulbInfos.length; i++) {
        const info = this.bulbInfos[i];
        const tw = 0.86 + Math.sin(time * 1.9 + info.phase) * 0.14;
        c.copy(info.baseColor).multiplyScalar(dimScale * tw);
        inst.setColorAt(i, c);
      }
      inst.instanceColor.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.bulbMeshes.length = 0;
    this.bulbInfos.length = 0;
    this.lampHalos.length = 0;
    this.lampLights.length = 0;
    this.nightLightMaterials.length = 0;
  }
}
