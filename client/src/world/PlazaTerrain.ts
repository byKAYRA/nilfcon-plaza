import * as THREE from 'three';
import {
  PLAZA_SIZE,
  POND_POSITION,
  POND_RADIUS,
  TOWER_POSITION,
  VENUES,
  type VenueId,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

const GOKART_CENTER_X = -46;
const GOKART_CENTER_Z = 38;
const GOKART_FLAT_RX = 27.5;
const GOKART_FLAT_RZ = 21.5;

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
 * Authoritative height query for the NilfCon Yılbaşı Meydanı terrain.
 * Completely flat (y = 0) inside the main plaza & venue footprints (r < 62)
 * as well as the extended GoKart GP circuit ellipse, rising into gentle
 * snow-blanketed rolling hills beyond.
 */
export function getTerrainHeight(x: number, z: number): number {
  const distOrigin = Math.hypot(x, z);
  const baseBlend = smoothstep(62, 92, distOrigin);

  // Keep the entire GoKart track & runoff area flat
  const gdx = (x - GOKART_CENTER_X) / GOKART_FLAT_RX;
  const gdz = (z - GOKART_CENTER_Z) / GOKART_FLAT_RZ;
  const gDist = Math.hypot(gdx, gdz);
  const kartBlend = smoothstep(0.95, 1.38, gDist);

  const blend = baseBlend * kartBlend;
  if (blend <= 0.0001) return 0;

  const wave1 = Math.sin(x * 0.042 + 0.4) * Math.cos(z * 0.038 - 0.3) * 5.2;
  const wave2 = Math.sin((x + z) * 0.025 + 1.1) * 4.4;
  const wave3 = Math.cos(x * 0.085 - z * 0.072) * 1.45;
  const rimLift = smoothstep(82, 140, distOrigin) * 11.5;

  const hills = Math.max(0, wave1 * 0.55 + wave2 * 0.6 + wave3 * 0.35 + 4.8 + rimLift);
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
  private readonly bulbMeshes: THREE.InstancedMesh[] = [];
  private readonly bulbInfos: BulbInstanceInfo[] = [];
  private readonly baseLampIntensities: number[] = [];
  private readonly walkways: WalkwaySegment[] = [];
  private readonly twinkleMat: THREE.MeshStandardMaterial;
  private readonly lanternGlassMat: THREE.MeshStandardMaterial;

  constructor(collision?: SpatialCollision) {
    this.group.name = 'PlazaTerrain';

    this.lanternGlassMat = new THREE.MeshStandardMaterial({
      color: '#ffdf9e',
      emissive: new THREE.Color('#ffaa44'),
      emissiveIntensity: 1.6,
      roughness: 0.25,
      metalness: 0.05,
      toneMapped: false,
    });
    this.materials.push(this.lanternGlassMat);
    this.nightLightMaterials.push(this.lanternGlassMat);

    this.twinkleMat = new THREE.MeshStandardMaterial({
      color: '#fff4da',
      emissive: new THREE.Color('#ffbd59'),
      emissiveIntensity: 1.85,
      roughness: 0.2,
      metalness: 0.0,
      toneMapped: false,
    });
    this.materials.push(this.twinkleMat);
    this.nightLightMaterials.push(this.twinkleMat);

    this.defineWalkways();
    this.buildSnowTerrain();
    this.buildCobblePlazaAndWalkways();
    this.buildCentralBalustrade(collision);
    this.buildStreetLamps(collision);
    this.buildOverheadStringLights(collision);
    this.buildSnowdriftsAndBoulders(collision);
    this.buildPineForest(collision);
  }

  private trackGeo<T extends THREE.BufferGeometry>(geo: T): T {
    this.geometries.push(geo);
    return geo;
  }

  private trackMat<T extends THREE.Material>(mat: T): T {
    this.materials.push(mat);
    return mat;
  }

  private defineWalkways(): void {
    const pond = new THREE.Vector2(POND_POSITION.x, POND_POSITION.z);
    const tower = new THREE.Vector2(TOWER_POSITION.x, TOWER_POSITION.z);

    // Grand north boulevard from pond ring up to the CountdownTower & DJ Stage
    this.walkways.push({
      from: new THREE.Vector2(0, POND_POSITION.z - POND_RADIUS),
      to: new THREE.Vector2(0, TOWER_POSITION.z + 4.4),
      width: 6.2,
    });
    this.walkways.push({
      from: new THREE.Vector2(0, TOWER_POSITION.z - 4.4),
      to: new THREE.Vector2(VENUES.dj_stage.center.x, VENUES.dj_stage.center.z + 5.8),
      width: 5.4,
      venueId: 'dj_stage',
    });

    // Radiating spokes from central plaza ring & tower hub to every venue
    const spokeTargets: { origin: THREE.Vector2; venueId: VenueId; width: number; stopOffset: number }[] = [
      { origin: pond, venueId: 'kahvehane', width: 4.4, stopOffset: 7.5 },
      { origin: pond, venueId: 'iceskating', width: 4.4, stopOffset: 10.5 },
      { origin: pond, venueId: 'arcade', width: 4.6, stopOffset: 7.2 },
      { origin: pond, venueId: 'fairground', width: 4.0, stopOffset: 7.0 },
      { origin: pond, venueId: 'gokart', width: 4.0, stopOffset: 16.5 },
      { origin: tower, venueId: 'boxing', width: 3.8, stopOffset: 6.8 },
      { origin: tower, venueId: 'snowball', width: 3.8, stopOffset: 7.6 },
    ];

    for (const s of spokeTargets) {
      const target = new THREE.Vector2(VENUES[s.venueId].center.x, VENUES[s.venueId].center.z);
      const dir = target.clone().sub(s.origin).normalize();
      const startOffset = s.origin === pond ? POND_RADIUS + 0.2 : 6.0;
      const start = s.origin.clone().addScaledVector(dir, startOffset);
      const end = target.clone().addScaledVector(dir, -s.stopOffset);
      this.walkways.push({
        from: start,
        to: end,
        width: s.width,
        venueId: s.venueId,
      });
    }
  }

  private buildSnowTerrain(): void {
    const terrainSize = PLAZA_SIZE + 120; // 300x300m rolling winter bowl
    const geo = this.trackGeo(new THREE.PlaneGeometry(terrainSize, terrainSize, 128, 128));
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
      PBRTextureFactory.createMaterial('snow', 28, 28, {
        roughness: 0.9,
        metalness: 0.02,
      })
    );

    const mesh = new THREE.Mesh(geo, snowMat);
    mesh.receiveShadow = true;
    mesh.name = 'SnowTerrainMesh';
    this.group.add(mesh);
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

    // 1. Main central cobblestone plaza ring around pond
    const mainPlazaOuter = 22.8;
    const ringGeo = this.trackGeo(new THREE.RingGeometry(POND_RADIUS - 0.15, mainPlazaOuter, 72, 2));
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = this.trackMat(
      PBRTextureFactory.createMaterial('cobble', 9, 9, {
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    const mainRing = new THREE.Mesh(ringGeo, ringMat);
    mainRing.position.set(POND_POSITION.x, 0.032, POND_POSITION.z);
    mainRing.receiveShadow = true;
    this.group.add(mainRing);

    // Decorative inlaid brass & stone compass ring on the central plaza
    const inlayGeo = this.trackGeo(new THREE.RingGeometry(14.1, 14.48, 72));
    inlayGeo.rotateX(-Math.PI / 2);
    const inlay = new THREE.Mesh(inlayGeo, brassMat);
    inlay.position.set(POND_POSITION.x, 0.042, POND_POSITION.z);
    inlay.receiveShadow = true;
    this.group.add(inlay);

    // Pond perimeter dressed stone curbing collar
    const pondCurbGeo = this.trackGeo(
      new THREE.TorusGeometry(POND_RADIUS + 0.15, 0.34, 10, 64)
    );
    pondCurbGeo.rotateX(Math.PI / 2);
    const pondCurb = new THREE.Mesh(pondCurbGeo, stoneMat);
    pondCurb.scale.set(1, 1, 0.62);
    pondCurb.position.set(POND_POSITION.x, 0.12, POND_POSITION.z);
    pondCurb.castShadow = true;
    pondCurb.receiveShadow = true;
    this.group.add(pondCurb);

    // 2. Countdown Tower cobblestone terrace disc
    const towerDiscGeo = this.trackGeo(new THREE.CircleGeometry(10.2, 48));
    towerDiscGeo.rotateX(-Math.PI / 2);
    const towerDiscMat = this.trackMat(
      PBRTextureFactory.createMaterial('cobble', 4.5, 4.5, {
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    const towerDisc = new THREE.Mesh(towerDiscGeo, towerDiscMat);
    towerDisc.position.set(TOWER_POSITION.x, 0.03, TOWER_POSITION.z);
    towerDisc.receiveShadow = true;
    this.group.add(towerDisc);

    const towerRingGeo = this.trackGeo(new THREE.RingGeometry(9.6, 10.25, 48));
    towerRingGeo.rotateX(-Math.PI / 2);
    const towerRing = new THREE.Mesh(towerRingGeo, stoneMat);
    towerRing.position.set(TOWER_POSITION.x, 0.04, TOWER_POSITION.z);
    towerRing.receiveShadow = true;
    this.group.add(towerRing);

    // 3. Radiating cobblestone walkways with dressed stone curbs
    const curbGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 0.16, 1));
    const curbSnowGeo = this.trackGeo(new THREE.BoxGeometry(0.32, 0.05, 1));

    for (const w of this.walkways) {
      const diff = w.to.clone().sub(w.from);
      const len = diff.length();
      if (len < 0.5) continue;
      const mid = w.from.clone().addScaledVector(diff, 0.5);
      const angle = Math.atan2(diff.x, diff.y);

      const rx = Math.max(1, Math.round(w.width * 0.55));
      const ry = Math.max(1, Math.round(len * 0.38));
      const pathMat = this.trackMat(
        PBRTextureFactory.createMaterial('cobble', rx, ry, {
          roughness: 0.86,
          metalness: 0.04,
        })
      );
      const pathGeo = this.trackGeo(new THREE.PlaneGeometry(w.width, len));
      pathGeo.rotateX(-Math.PI / 2);
      const pathMesh = new THREE.Mesh(pathGeo, pathMat);
      pathMesh.position.set(mid.x, 0.026, mid.y);
      pathMesh.rotation.y = angle;
      pathMesh.receiveShadow = true;
      this.group.add(pathMesh);

      // Left & right stone curbs
      const perp = new THREE.Vector2(-diff.y, diff.x).normalize();
      for (const side of [-1, 1]) {
        const curbOffset = (w.width / 2 + 0.14) * side;
        const cx = mid.x + perp.x * curbOffset;
        const cz = mid.y + perp.y * curbOffset;
        const curb = new THREE.Mesh(curbGeo, stoneMat);
        curb.scale.set(1, 1, len);
        curb.position.set(cx, 0.06, cz);
        curb.rotation.y = angle;
        curb.receiveShadow = true;
        this.group.add(curb);

        const cap = new THREE.Mesh(curbSnowGeo, snowTrimMat);
        cap.scale.set(1, 1, len * 0.98);
        cap.position.set(cx, 0.155, cz);
        cap.rotation.y = angle;
        cap.receiveShadow = true;
        this.group.add(cap);
      }
    }

    // Venue welcome cobble aprons so transitions feel seamless
    const apronIds: { id: VenueId; radius: number }[] = [
      { id: 'kahvehane', radius: 9.8 },
      { id: 'arcade', radius: 9.5 },
      { id: 'fairground', radius: 9.2 },
      { id: 'dj_stage', radius: 10.6 },
      { id: 'boxing', radius: 8.6 },
    ];
    for (const a of apronIds) {
      const c = VENUES[a.id].center;
      const g = this.trackGeo(new THREE.CircleGeometry(a.radius, 36));
      g.rotateX(-Math.PI / 2);
      const m = this.trackMat(
        PBRTextureFactory.createMaterial('cobble', 4, 4, { roughness: 0.88 })
      );
      const mesh = new THREE.Mesh(g, m);
      mesh.position.set(c.x, 0.022, c.z);
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  private buildCentralBalustrade(collision?: SpatialCollision): void {
    const r = 22.8;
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

    const postBaseGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.22, 0.62));
    const postShaftGeo = this.trackGeo(new THREE.BoxGeometry(0.46, 0.86, 0.46));
    const postCapGeo = this.trackGeo(new THREE.BoxGeometry(0.58, 0.14, 0.58));
    const snowCapGeo = this.trackGeo(new THREE.SphereGeometry(0.28, 8, 6));
    const orbGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 10, 8));

    const postCount = 24;
    for (let i = 0; i < postCount; i++) {
      const ang = (i / postCount) * Math.PI * 2;
      const x = POND_POSITION.x + Math.sin(ang) * r;
      const z = POND_POSITION.z + Math.cos(ang) * r;

      // Leave generous openings wherever a walkway crosses the plaza perimeter
      if (this.isPointOnWalkway(x, z, 1.5)) continue;

      const post = new THREE.Group();
      post.position.set(x, 0, z);
      post.rotation.y = ang;

      const base = new THREE.Mesh(postBaseGeo, stoneMat);
      base.position.y = 0.11;
      base.castShadow = true;
      base.receiveShadow = true;
      post.add(base);

      const shaft = new THREE.Mesh(postShaftGeo, stoneMat);
      shaft.position.y = 0.65;
      shaft.castShadow = true;
      shaft.receiveShadow = true;
      post.add(shaft);

      const cap = new THREE.Mesh(postCapGeo, stoneMat);
      cap.position.y = 1.15;
      cap.castShadow = true;
      post.add(cap);

      const snowPuff = new THREE.Mesh(snowCapGeo, snowMat);
      snowPuff.scale.set(1.05, 0.36, 1.05);
      snowPuff.position.y = 1.25;
      post.add(snowPuff);

      if (i % 2 === 0) {
        const orb = new THREE.Mesh(orbGeo, brassMat);
        orb.position.y = 1.38;
        post.add(orb);
      }

      this.group.add(post);

      collision?.addCircle({
        id: `plaza_balustrade_${i}`,
        x,
        z,
        radius: 0.42,
      });
    }
  }

  private buildStreetLamps(collision?: SpatialCollision): void {
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#20262e',
        roughness: 0.46,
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

    // Shared geometries for lamps
    const plinthGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.32, 0.55, 8));
    const lowerShaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.16, 1.4, 8));
    const collarGeo = this.trackGeo(new THREE.TorusGeometry(0.13, 0.032, 6, 10));
    const upperShaftGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.1, 2.35, 8));
    const glassGeo = this.trackGeo(new THREE.CylinderGeometry(0.19, 0.13, 0.44, 6));
    const lanternCapGeo = this.trackGeo(new THREE.ConeGeometry(0.29, 0.24, 6));
    const finialGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 8, 6));
    const roofSnowGeo = this.trackGeo(new THREE.ConeGeometry(0.26, 0.12, 6));

    // Curated positions flanking major avenues & central ring
    const lampSpots: { x: number; z: number; hasLight: boolean }[] = [
      // Flanking north boulevard from pond to CountdownTower
      { x: -4.2, z: -6.5, hasLight: true },
      { x: 4.2, z: -6.5, hasLight: true },
      { x: -4.8, z: -13.5, hasLight: false },
      { x: 4.8, z: -13.5, hasLight: false },
      // South & diagonal plaza ring lamps
      { x: -12.5, z: 16.0, hasLight: true },
      { x: 12.5, z: 16.0, hasLight: true },
      { x: -17.8, z: 4.5, hasLight: true },
      { x: 17.8, z: 4.5, hasLight: true },
      // Kahvehane walkway
      { x: -21.5, z: -2.2, hasLight: false },
      { x: -26.5, z: 4.2, hasLight: false },
      // Ice skating walkway
      { x: 21.5, z: 6.2, hasLight: false },
      // Arcade walkway
      { x: -3.8, z: 24.5, hasLight: true },
      { x: 3.8, z: 24.5, hasLight: false },
      // Fairground & Karting approaches
      { x: 18.5, z: 22.5, hasLight: false },
      { x: -19.5, z: 21.5, hasLight: false },
      // Boxing & Snowball approaches
      { x: -16.5, z: -24.5, hasLight: false },
      { x: 16.5, z: -24.5, hasLight: false },
      // DJ Stage boulevard
      { x: -4.2, z: -28.0, hasLight: true },
      { x: 4.2, z: -28.0, hasLight: true },
    ];

    lampSpots.forEach((spot, idx) => {
      const lamp = new THREE.Group();
      lamp.position.set(spot.x, 0, spot.z);

      const plinth = new THREE.Mesh(plinthGeo, ironMat);
      plinth.position.y = 0.275;
      plinth.castShadow = true;
      plinth.receiveShadow = true;
      lamp.add(plinth);

      const lower = new THREE.Mesh(lowerShaftGeo, ironMat);
      lower.position.y = 1.25;
      lower.castShadow = true;
      lamp.add(lower);

      const collar1 = new THREE.Mesh(collarGeo, brassMat);
      collar1.rotation.x = Math.PI / 2;
      collar1.position.y = 1.95;
      lamp.add(collar1);

      const upper = new THREE.Mesh(upperShaftGeo, ironMat);
      upper.position.y = 3.12;
      upper.castShadow = true;
      lamp.add(upper);

      const collar2 = new THREE.Mesh(collarGeo, brassMat);
      collar2.scale.setScalar(0.85);
      collar2.rotation.x = Math.PI / 2;
      collar2.position.y = 4.25;
      lamp.add(collar2);

      // Victorian lantern cage base
      const glass = new THREE.Mesh(glassGeo, this.lanternGlassMat);
      glass.position.y = 4.55;
      lamp.add(glass);

      const cap = new THREE.Mesh(lanternCapGeo, ironMat);
      cap.position.y = 4.88;
      lamp.add(cap);

      const capSnow = new THREE.Mesh(roofSnowGeo, snowMat);
      capSnow.position.y = 4.94;
      lamp.add(capSnow);

      const finial = new THREE.Mesh(finialGeo, brassMat);
      finial.position.y = 5.06;
      lamp.add(finial);

      if (spot.hasLight) {
        const pt = new THREE.PointLight('#ffba66', 2.4, 18, 2);
        pt.position.set(0, 4.5, 0);
        lamp.add(pt);
        this.lampLights.push(pt);
        this.baseLampIntensities.push(2.4);
      }

      this.group.add(lamp);

      collision?.addCircle({
        id: `street_lamp_${idx}`,
        x: spot.x,
        z: spot.z,
        radius: 0.34,
      });
    });
  }

  private buildOverheadStringLights(collision?: SpatialCollision): void {
    const poleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#252c35',
        roughness: 0.5,
        metalness: 0.72,
      })
    );
    const cableMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1b1f26',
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
    const poleRadius = 21.0;
    const poleHeight = 6.9;
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.14, poleHeight, 8));
    const poleCapGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 10, 8));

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

      poleTops.push(new THREE.Vector3(x, poleHeight - 0.1, z));

      collision?.addCircle({
        id: `festoon_pole_${i}`,
        x,
        z,
        radius: 0.25,
      });
    }

    // Perimeter octagon festoons + 4 dramatic crisscrossing overhead plaza spans
    const spans: [THREE.Vector3, THREE.Vector3, number][] = [];
    for (let i = 0; i < poleCount; i++) {
      spans.push([poleTops[i], poleTops[(i + 1) % poleCount], 1.15]);
    }
    spans.push([poleTops[0], poleTops[4], 1.9]);
    spans.push([poleTops[1], poleTops[5], 1.9]);
    spans.push([poleTops[2], poleTops[6], 1.9]);
    spans.push([poleTops[3], poleTops[7], 1.9]);

    const bulbPalette = [
      new THREE.Color('#ffd37a'),
      new THREE.Color('#ffe8b6'),
      new THREE.Color('#ffb562'),
      new THREE.Color('#ff8e66'),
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
      const bulbCount = Math.max(8, Math.floor(length / 1.55));
      for (let j = 1; j < bulbCount; j++) {
        const t = j / bulbCount;
        const p = curve.getPoint(t);
        p.y -= 0.12;
        bulbPositions.push(p);
      }
    }

    const bulbGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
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

    // Sculpted snowdrift mounds around plaza borders & hill transition
    const driftGeo = this.trackGeo(new THREE.SphereGeometry(1, 14, 10));
    const driftCount = 68;
    const driftInst = new THREE.InstancedMesh(driftGeo, snowMat, driftCount);
    const dummy = new THREE.Object3D();

    let placed = 0;
    let attempts = 0;
    while (placed < driftCount && attempts < 600) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const dist = 24 + rand() * 88;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;
      if (this.isInsideExclusion(x, z, 3.0)) continue;

      const y = getTerrainHeight(x, z);
      const sx = 2.0 + rand() * 3.8;
      const sy = 0.42 + rand() * 0.72;
      const sz = 1.6 + rand() * 3.0;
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

    const boulderCapGeo = this.trackGeo(new THREE.SphereGeometry(0.95, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.45));
    const boulderCount = 46;
    const boulderInst = new THREE.InstancedMesh(boulderGeo, boulderMat, boulderCount);
    const capInst = new THREE.InstancedMesh(boulderCapGeo, snowMat, boulderCount);
    let bPlaced = 0;
    attempts = 0;
    while (bPlaced < boulderCount && attempts < 600) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      const dist = 48 + rand() * 75;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;
      if (this.isInsideExclusion(x, z, 2.8)) continue;

      const y = getTerrainHeight(x, z);
      const s = 0.9 + rand() * 2.1;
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

      if (Math.abs(x) < 82 && Math.abs(z) < 82) {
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
    const maxTrees = 360;

    const barkMat = this.trackMat(
      PBRTextureFactory.createMaterial('bark', 1, 2, {
        roughness: 0.92,
        metalness: 0.02,
      })
    );
    const needleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1e4234',
        roughness: 0.86,
        metalness: 0.02,
      })
    );
    const pineSnowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ecf3fb',
        roughness: 0.88,
        metalness: 0.03,
      })
    );

    const trunkGeo = this.trackGeo(new THREE.CylinderGeometry(0.18, 0.34, 2.2, 7));
    const tier1Geo = this.trackGeo(new THREE.ConeGeometry(2.15, 2.8, 7));
    const tier2Geo = this.trackGeo(new THREE.ConeGeometry(1.65, 2.45, 7));
    const tier3Geo = this.trackGeo(new THREE.ConeGeometry(1.08, 2.15, 7));

    const snow1Geo = this.trackGeo(new THREE.ConeGeometry(2.02, 1.05, 7));
    const snow2Geo = this.trackGeo(new THREE.ConeGeometry(1.52, 0.95, 7));
    const snow3Geo = this.trackGeo(new THREE.ConeGeometry(0.98, 0.92, 7));

    const trunks = new THREE.InstancedMesh(trunkGeo, barkMat, maxTrees);
    const tier1 = new THREE.InstancedMesh(tier1Geo, needleMat, maxTrees);
    const tier2 = new THREE.InstancedMesh(tier2Geo, needleMat, maxTrees);
    const tier3 = new THREE.InstancedMesh(tier3Geo, needleMat, maxTrees);
    const snow1 = new THREE.InstancedMesh(snow1Geo, pineSnowMat, maxTrees);
    const snow2 = new THREE.InstancedMesh(snow2Geo, pineSnowMat, maxTrees);
    const snow3 = new THREE.InstancedMesh(snow3Geo, pineSnowMat, maxTrees);

    const dummy = new THREE.Object3D();
    const shadeColor = new THREE.Color();

    let count = 0;
    let attempts = 0;
    while (count < maxTrees && attempts < 4500) {
      attempts++;
      const ang = rand() * Math.PI * 2;
      // Richer framing ring between 54..132m plus sparse scenic clusters inside 28..54m
      const dist = rand() < 0.18 ? 27 + rand() * 30 : 54 + rand() * 78;
      const x = Math.sin(ang) * dist;
      const z = Math.cos(ang) * dist;

      if (this.isInsideExclusion(x, z, 3.8)) continue;
      // Keep direct sightline corridor between central pond and CountdownTower completely clear
      if (Math.abs(x) < 12 && z > -26 && z < 16) continue;

      const y = getTerrainHeight(x, z);
      const scale = 0.78 + rand() * 0.92;
      const rotY = rand() * Math.PI * 2;

      dummy.position.set(x, y + 1.0 * scale, z);
      dummy.rotation.set(0, rotY, 0);
      dummy.scale.set(scale, scale, scale);
      dummy.updateMatrix();
      trunks.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 2.85 * scale, z);
      dummy.updateMatrix();
      tier1.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 3.82 * scale, z);
      dummy.updateMatrix();
      snow1.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 4.45 * scale, z);
      dummy.rotation.y = rotY + 0.45;
      dummy.updateMatrix();
      tier2.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 5.3 * scale, z);
      dummy.updateMatrix();
      snow2.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 5.95 * scale, z);
      dummy.rotation.y = rotY + 0.9;
      dummy.updateMatrix();
      tier3.setMatrixAt(count, dummy.matrix);

      dummy.position.set(x, y + 6.7 * scale, z);
      dummy.updateMatrix();
      snow3.setMatrixAt(count, dummy.matrix);

      // Subtle foliage tint diversity
      const tone = 0.8 + rand() * 0.42;
      shadeColor.setRGB(0.11 * tone, 0.27 * tone, 0.20 * tone);
      tier1.setColorAt(count, shadeColor);
      tier2.setColorAt(count, shadeColor);
      tier3.setColorAt(count, shadeColor);

      if (Math.abs(x) < 82 && Math.abs(z) < 82) {
        collision?.addCircle({
          id: `pine_tree_${count}`,
          x,
          z,
          radius: 0.55 * scale,
        });
      }

      count++;
    }

    const meshes = [trunks, tier1, tier2, tier3, snow1, snow2, snow3];
    for (const m of meshes) {
      m.count = count;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.receiveShadow = true;
      this.group.add(m);
    }
    trunks.castShadow = true;
    tier1.castShadow = true;
    tier2.castShadow = true;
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
    if (Math.hypot(x - POND_POSITION.x, z - POND_POSITION.z) < 24.5 + pad) return true;
    // CountdownTower plaza
    if (Math.hypot(x - TOWER_POSITION.x, z - TOWER_POSITION.z) < 11.5 + pad) return true;
    // GoKart track full ellipse + runoff
    const gdx = (x - GOKART_CENTER_X) / (GOKART_FLAT_RX + pad);
    const gdz = (z - GOKART_CENTER_Z) / (GOKART_FLAT_RZ + pad);
    if (gdx * gdx + gdz * gdz < 1.0) return true;
    // All other venues
    for (const id of Object.keys(VENUES) as VenueId[]) {
      if (id === 'plaza' || id === 'gokart') continue;
      const v = VENUES[id];
      const extra = id === 'iceskating' ? 3.5 : id === 'dj_stage' ? 4.0 : 2.5;
      if (Math.hypot(x - v.center.x, z - v.center.z) < v.radius + extra + pad) return true;
    }
    // Walkways
    if (this.isPointOnWalkway(x, z, pad)) return true;
    return false;
  }

  public update(time: number, nightFactor: number): void {
    const nf = Math.max(0, Math.min(1, nightFactor));
    const lanternPulse = 0.94 + Math.sin(time * 2.1) * 0.04;
    this.lanternGlassMat.emissiveIntensity = (0.18 + nf * 2.15) * lanternPulse;
    this.twinkleMat.emissiveIntensity = 0.22 + nf * 2.25;

    for (let i = 0; i < this.lampLights.length; i++) {
      const flicker = 0.95 + Math.sin(time * 3.1 + i * 1.7) * 0.05;
      this.lampLights[i].intensity = (0.04 + nf * this.baseLampIntensities[i]) * flicker;
    }

    // Subtle organic sparkle across overhead festoon bulbs
    const inst = this.bulbMeshes[0];
    if (inst && inst.instanceColor) {
      const c = new THREE.Color();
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
    this.geometries.length = 0;
    this.materials.length = 0;
    this.bulbMeshes.length = 0;
    this.bulbInfos.length = 0;
    this.lampLights.length = 0;
    this.nightLightMaterials.length = 0;
  }
}
