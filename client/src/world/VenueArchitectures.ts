import * as THREE from 'three';
import { VENUES, type VenueId } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

export const GOKART_TRACK_CENTER = { x: -46, y: 0, z: 38 } as const;

/**
 * Closed-loop centerline points for the NilfCon Karting GP asphalt circuit.
 * Sweeping oval with a gentle flowing chicane (~21.5m x 15.5m outer reach),
 * staying cleanly inside the plaza world boundary and away from other venues.
 */
export function getGoKartTrackPoints(segments = 64): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < segments; i++) {
    const t = (i / segments) * Math.PI * 2;
    const rx = 19.6 + Math.sin(t * 2) * 1.4;
    const rz = 13.6 + Math.cos(t * 2) * 1.1;
    // Slight chicane kink on the far back straight (around t = PI)
    const chicane = Math.sin(t * 4) * 0.95;
    const x = GOKART_TRACK_CENTER.x + Math.cos(t) * rx;
    const z = GOKART_TRACK_CENTER.z + Math.sin(t) * (rz + chicane * 0.45);
    pts.push(new THREE.Vector3(x, 0, z));
  }
  return pts;
}

export interface VenueTrigger {
  id: VenueId;
  name: string;
  shortName: string;
  label: string;
  position: THREE.Vector3;
  radius: number;
  color: string;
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

function makeSignTexture(
  title: string,
  subtitle = '',
  opts: SignOptions = {}
): THREE.CanvasTexture {
  const w = opts.width ?? 512;
  const h = opts.height ?? 160;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = opts.bg ?? '#2b1815';
  const bgBottom = opts.bgBottom ?? '#1a0f0e';
  const border = opts.border ?? '#d4a259';
  const titleColor = opts.titleColor ?? '#ffefd1';
  const subtitleColor = opts.subtitleColor ?? '#e0be7c';

  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, bg);
  grad.addColorStop(1, bgBottom);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Brass double border & corner rivets
  ctx.strokeStyle = border;
  ctx.lineWidth = 8;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255,235,180,0.45)';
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
  ctx.shadowColor = 'rgba(255,190,90,0.45)';
  ctx.shadowBlur = 10;

  if (subtitle) {
    ctx.font = `bold ${Math.round(h * 0.30)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(title, w / 2, h * 0.41);
    ctx.shadowBlur = 0;
    ctx.fillStyle = subtitleColor;
    ctx.font = `600 ${Math.round(h * 0.16)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(subtitle, w / 2, h * 0.72);
  } else {
    ctx.font = `bold ${Math.round(h * 0.34)}px "Segoe UI", system-ui, sans-serif`;
    ctx.fillText(title, w / 2, h * 0.52);
  }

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

  constructor(collision?: SpatialCollision) {
    this.group.name = 'VenueArchitectures';

    this.warmWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffe2aa',
        emissive: new THREE.Color('#ffaa44'),
        emissiveIntensity: 1.55,
        roughness: 0.28,
        metalness: 0.05,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.warmWindowMat);

    this.warmBulbMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fff3d4',
        emissive: new THREE.Color('#ffbe58'),
        emissiveIntensity: 1.85,
        roughness: 0.2,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.warmBulbMat);

    this.emberMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ff9642',
        emissive: new THREE.Color('#ff4d1a'),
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
    // Vendor stalls are built interactively by PlazaInteractiveProps to avoid duplicate meshes and tree/firepit overlaps.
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
        emissive: new THREE.Color('#fff2d6'),
        emissiveIntensity: 0.65,
        roughness: 0.35,
        metalness: 0.15,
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
        opacity: 0.38,
        roughness: 1,
        depthWrite: false,
      })
    );
    const geo = this.trackGeo(new THREE.SphereGeometry(0.28, 8, 6));
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(origin);
      parent.add(m);
      this.smokePuffs.push({
        mesh: m,
        origin: origin.clone(),
        phase: (i / count) * 1.0,
        speed: 0.24 + (i % 3) * 0.04,
        driftX: 0.55 + (i % 2) * 0.25,
        driftZ: -0.25 + (i % 3) * 0.18,
        maxRise,
        baseScale,
      });
    }
  }

  // ─── 1. NİLFCON KAHVEHANESİ (-34, 0, 0) ────────────────────────────────────
  private buildKahvehane(collision?: SpatialCollision): void {
    const c = VENUES.kahvehane.center;
    const g = new THREE.Group();
    g.name = 'Venue_Kahvehane';
    g.position.set(c.x, c.y, c.z);
    // Local +Z faces East (+X) toward the central plaza!
    g.rotation.y = Math.PI / 2;

    const plasterMat = this.trackMat(PBRTextureFactory.createMaterial('brick_plaster', 2.4, 2));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 3, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 3, 2));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2.5, 2.5));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 1));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.3 }));
    const awningMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 3.5, 1));
    const feltMat = this.trackMat(PBRTextureFactory.createMaterial('felt_green', 1, 1));
    const tavlaMat = this.trackMat(PBRTextureFactory.createMaterial('tavla_wood', 1, 1));

    // Raised timber veranda deck
    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.6, 0.36, 10.6)), plankMat);
    deck.position.set(0, 0.18, 0.4);
    deck.castShadow = true;
    deck.receiveShadow = true;
    g.add(deck);

    // Front veranda steps facing plaza
    const step = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 0.18, 0.7)), stoneMat);
    step.position.set(0, 0.09, 6.0);
    step.receiveShadow = true;
    g.add(step);

    // Ground floor masonry/brick body
    const lowerBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.2, 3.6, 6.4)), plasterMat);
    lowerBody.position.set(0, 2.16, -1.5);
    lowerBody.castShadow = true;
    lowerBody.receiveShadow = true;
    g.add(lowerBody);

    // Second story projecting slightly + traditional Turkish cumba (bay window)
    const upperBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.6, 3.25, 7.0)), plasterMat);
    upperBody.position.set(0, 5.58, -1.2);
    upperBody.castShadow = true;
    upperBody.receiveShadow = true;
    g.add(upperBody);

    // Iconic projecting central cumba bay window with curved wooden brackets
    const cumba = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.4, 2.95, 1.35)), plasterMat);
    cumba.position.set(0, 5.45, 2.85);
    cumba.castShadow = true;
    g.add(cumba);

    // Wooden brackets (eliböğründe) supporting the cumba
    const bracketGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 1.15, 0.95));
    for (const bx of [-1.75, -0.6, 0.6, 1.75]) {
      const br = new THREE.Mesh(bracketGeo, darkWoodMat);
      br.position.set(bx, 3.65, 2.5);
      br.rotation.x = 0.55;
      g.add(br);
    }

    // Timber Ottoman facade framing strips
    for (const fx of [-5.15, -2.2, 2.2, 5.15]) {
      const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 6.8, 0.24)), darkWoodMat);
      beam.position.set(fx, 3.7, 1.72);
      g.add(beam);
    }
    const band = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.9, 0.22, 7.3)), darkWoodMat);
    band.position.set(0, 3.96, -1.2);
    g.add(band);

    // Warm glowing arched/latticed windows (ground + cumba + flanks)
    const winGeo = this.trackGeo(new THREE.BoxGeometry(1.55, 1.65, 0.14));
    const winFrameGeo = this.trackGeo(new THREE.BoxGeometry(1.75, 1.85, 0.18));
    for (const wx of [-3.5, 3.5]) {
      // Ground windows
      const f1 = new THREE.Mesh(winFrameGeo, darkWoodMat);
      f1.position.set(wx, 2.25, 1.72);
      g.add(f1);
      const w1 = new THREE.Mesh(winGeo, this.warmWindowMat);
      w1.position.set(wx, 2.25, 1.76);
      g.add(w1);

      // Upper windows
      const f2 = new THREE.Mesh(winFrameGeo, darkWoodMat);
      f2.position.set(wx, 5.55, 2.32);
      g.add(f2);
      const w2 = new THREE.Mesh(winGeo, this.warmWindowMat);
      w2.position.set(wx, 5.55, 2.36);
      g.add(w2);
    }
    // Cumba panoramic 3-pane warm glowing windows
    for (const wx of [-1.25, 0, 1.25]) {
      const cw = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 1.65, 0.12)), this.warmWindowMat);
      cw.position.set(wx, 5.45, 3.54);
      g.add(cw);
      const cf = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.08, 1.78, 0.08)), darkWoodMat);
      cf.position.set(wx, 5.45, 3.52);
      g.add(cf);
    }

    // Welcoming double doorway with brass handles
    const doorFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.35, 2.85, 0.28)), darkWoodMat);
    doorFrame.position.set(0, 1.78, 1.72);
    g.add(doorFrame);
    const doorGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.85, 2.25, 0.12)), this.warmWindowMat);
    doorGlass.position.set(0, 1.88, 1.78);
    g.add(doorGlass);
    for (const hx of [-0.14, 0.14]) {
      const handle = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.06, 8, 6)), brassMat);
      handle.position.set(hx, 1.45, 1.9);
      g.add(handle);
    }

    // Striped crimson-cream awning over front veranda
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.8, 0.16, 3.0)), awningMat);
    awning.position.set(0, 3.55, 3.15);
    awning.rotation.x = 0.28;
    awning.castShadow = true;
    g.add(awning);
    const awningSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.7, 0.09, 2.4)), snowMat);
    awningSnow.position.set(0, 3.68, 3.0);
    awningSnow.rotation.x = 0.28;
    g.add(awningSnow);

    // Veranda wooden support posts
    const vPostGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 3.05, 0.22));
    for (const px of [-4.8, -2.15, 2.15, 4.8]) {
      const post = new THREE.Mesh(vPostGeo, darkWoodMat);
      post.position.set(px, 1.88, 4.45);
      post.castShadow = true;
      g.add(post);
    }

    // Pitched slate roof with generous overhanging snow cap
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(8.5, 3.25, 4)), slateMat);
    roof.scale.set(1.06, 1, 0.8);
    roof.position.set(0, 8.8, -0.9);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);

    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(8.62, 1.35, 4)), snowMat);
    roofSnow.scale.set(1.06, 1, 0.8);
    roofSnow.position.set(0, 9.8, -0.9);
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Brick chimney with animated drifting smoke puffs
    const chimney = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 2.4, 0.95)), plasterMat);
    chimney.position.set(3.2, 9.2, -1.8);
    chimney.castShadow = true;
    g.add(chimney);
    const chimCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.18, 0.22, 1.18)), stoneMat);
    chimCap.position.set(3.2, 10.45, -1.8);
    g.add(chimCap);
    this.spawnSmokeCluster(g, new THREE.Vector3(3.2, 10.75, -1.8), 6, '#e8eef5', 1.35, 4.8);

    // Outdoor veranda café tables + stools + tulip tea glasses
    const tableSpots = [
      { x: -3.5, z: 3.4, game: 'okey' },
      { x: 3.5, z: 3.4, game: 'tavla' },
      { x: -3.4, z: 5.0, game: 'felt' },
      { x: 3.4, z: 5.0, game: 'okey' },
    ];
    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 0.72, 6));
    const topGeo = this.trackGeo(new THREE.BoxGeometry(1.05, 0.08, 0.85));
    const stoolGeo = this.trackGeo(new THREE.BoxGeometry(0.36, 0.06, 0.36));
    const sLegGeo = this.trackGeo(new THREE.CylinderGeometry(0.03, 0.03, 0.4, 5));
    const teaGlassGeo = this.trackGeo(new THREE.CylinderGeometry(0.035, 0.025, 0.1, 8));
    const teaMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#b53122', emissive: '#59110a', emissiveIntensity: 0.35, roughness: 0.2 }));

    for (const ts of tableSpots) {
      const tb = new THREE.Group();
      tb.position.set(ts.x, 0.36, ts.z);
      const tMat = ts.game === 'tavla' ? tavlaMat : ts.game === 'felt' ? feltMat : plankMat;
      const top = new THREE.Mesh(topGeo, tMat);
      top.position.y = 0.74;
      top.castShadow = true;
      tb.add(top);
      const leg = new THREE.Mesh(legGeo, darkWoodMat);
      leg.position.y = 0.36;
      tb.add(leg);

      // Tiny Turkish tea glasses
      const glass = new THREE.Mesh(teaGlassGeo, teaMat);
      glass.position.set(0.28, 0.83, 0.18);
      tb.add(glass);

      // Little wooden stools (tabure)
      for (const sx of [-0.72, 0.72]) {
        const stool = new THREE.Mesh(stoolGeo, darkWoodMat);
        stool.position.set(sx, 0.42, 0);
        tb.add(stool);
        const sleg = new THREE.Mesh(sLegGeo, darkWoodMat);
        sleg.position.set(sx, 0.2, 0);
        tb.add(sleg);
      }
      g.add(tb);
    }

    // Crisp red-brass 3D sign
    const sign = this.createSignBoard(
      'NİLFCON KAHVEHANESİ',
      'Okey · Tavla · Pişti · Batak',
      6.4,
      1.75,
      { bg: '#6e1f1b', bgBottom: '#3c100f', border: '#e0b15e', titleColor: '#fff2d8' }
    );
    sign.position.set(0, 7.65, 3.6);
    g.add(sign);

    this.addWarmLight(g, '#ffad52', 3.2, 18, 0, 3.2, 4.6);
    this.group.add(g);

    // Collision box for building core (leave front veranda steps open for approach!)
    collision?.addBox({
      id: 'kahvehane_core',
      minX: c.x - 4.8,
      maxX: c.x + 1.4,
      minZ: c.z - 5.2,
      maxZ: c.z + 5.2,
      maxY: 10.5,
    });
  }

  // ─── 2. NİLFCON KARTİNG GP (-46, 0, 38) ────────────────────────────────────
  private buildGoKartCircuit(collision?: SpatialCollision): void {
    const g = new THREE.Group();
    g.name = 'Venue_GoKart';

    const pts = getGoKartTrackPoints(72);
    const halfWidth = 3.55;
    const asphaltMat = this.trackMat(
      PBRTextureFactory.createMaterial('asphalt', 1, 22, {
        roughness: 0.88,
        metalness: 0.04,
      })
    );
    const curbRedMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c4322a', roughness: 0.65 }));
    const curbWhiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#eef1f5', roughness: 0.7 }));
    const tireBlackMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1e2126', roughness: 0.92 }));
    const tireAccentMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c83b32', roughness: 0.85 }));
    const steelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2b333d', metalness: 0.75, roughness: 0.42 }));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 2));

    // Build seamless ribbon geometry with road UVs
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

      // Gentle subtle banking on outer rim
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
        // Counter-clockwise winding viewed from above so normal faces +Y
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

    // Instanced alternating red/white rumble curbs & outer tire barriers
    const curbGeo = this.trackGeo(new THREE.BoxGeometry(0.62, 0.14, 1.45));
    const curbRedInst = new THREE.InstancedMesh(curbGeo, curbRedMat, n);
    const curbWhiteInst = new THREE.InstancedMesh(curbGeo, curbWhiteMat, n);
    let rIdx = 0;
    let wIdx = 0;

    const tireGeo = this.trackGeo(new THREE.TorusGeometry(0.36, 0.16, 7, 12));
    tireGeo.rotateX(Math.PI / 2);
    const maxTires = 180;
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

      // Alternating inner & outer curbs
      for (const side of [-1, 1]) {
        const cp = p.clone().addScaledVector(perp, side * (halfWidth + 0.3));
        dummy.position.set(cp.x, 0.08, cp.z);
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        if ((i + (side > 0 ? 1 : 0)) % 2 === 0 && rIdx < n) {
          curbRedInst.setMatrixAt(rIdx++, dummy.matrix);
        } else if (wIdx < n) {
          curbWhiteInst.setMatrixAt(wIdx++, dummy.matrix);
        }
      }

      // Outer tire barrier stacks (leave subtle gap near start/pit side for pedestrian access)
      if (i % 2 === 0 && Math.abs(i - 0) > 3 && i < n - 3) {
        const tp = p.clone().addScaledVector(perp, halfWidth + 1.05);
        for (let stack = 0; stack < 2; stack++) {
          dummy.position.set(tp.x, 0.18 + stack * 0.32, tp.z);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          if ((i + stack) % 4 === 0 && trIdx < maxTires) {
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

    // Checkered Start/Finish line + F1 5-light gantry at track index 0
    const startPt = pts[0];
    const startTan = pts[1].clone().sub(pts[n - 1]).normalize();
    const startYaw = Math.atan2(startTan.x, startTan.z);

    const startGroup = new THREE.Group();
    startGroup.position.set(startPt.x, 0, startPt.z);
    startGroup.rotation.y = startYaw;

    // Checkered line canvas texture
    const chkC = document.createElement('canvas');
    chkC.width = 256;
    chkC.height = 64;
    const chkCtx = chkC.getContext('2d')!;
    for (let cx = 0; cx < 16; cx++) {
      for (let cy = 0; cy < 4; cy++) {
        chkCtx.fillStyle = (cx + cy) % 2 === 0 ? '#f4f6f8' : '#181c22';
        chkCtx.fillRect(cx * 16, cy * 16, 16, 16);
      }
    }
    const chkTex = this.trackTex(new THREE.CanvasTexture(chkC));
    chkTex.colorSpace = THREE.SRGBColorSpace;
    const chkLine = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(halfWidth * 1.98, 1.5)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: chkTex, roughness: 0.78 }))
    );
    chkLine.rotation.x = -Math.PI / 2;
    chkLine.position.y = 0.13;
    startGroup.add(chkLine);

    // Gantry steel pillars & overhead truss bridge
    for (const sx of [-1, 1]) {
      const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.45, 5.4, 0.45)), steelMat);
      leg.position.set(sx * (halfWidth + 0.9), 2.7, 0);
      leg.castShadow = true;
      startGroup.add(leg);
    }
    const bridge = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(halfWidth * 2 + 2.4, 0.72, 0.65)), steelMat);
    bridge.position.set(0, 5.3, 0);
    bridge.castShadow = true;
    startGroup.add(bridge);

    // 5 animated F1-style start gantry lights
    for (let l = 0; l < 5; l++) {
      const pod = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 0.85, 0.36)), steelMat);
      const lx = (l - 2) * 0.9;
      pod.position.set(lx, 4.55, 0);
      startGroup.add(pod);

      const lm = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: '#331212',
          emissive: new THREE.Color('#ff2b2b'),
          emissiveIntensity: 0.08,
          roughness: 0.25,
          toneMapped: false,
        })
      );
      this.gantryLights.push(lm);

      const lensGeo = this.trackGeo(new THREE.CircleGeometry(0.18, 12));
      const fLens = new THREE.Mesh(lensGeo, lm);
      fLens.position.set(lx, 4.55, 0.19);
      startGroup.add(fLens);
      const bLens = new THREE.Mesh(lensGeo, lm);
      bLens.position.set(lx, 4.55, -0.19);
      bLens.rotation.y = Math.PI;
      startGroup.add(bLens);
    }

    const gpSign = this.createSignBoard('NİLFCON KARTİNG GP', 'Başlangıç / Bitiş', 4.8, 1.15, {
      bg: '#1c2430',
      bgBottom: '#10151c',
      border: '#d4a259',
    });
    gpSign.position.set(0, 6.25, 0);
    startGroup.add(gpSign);
    g.add(startGroup);

    // Pit garage & timing tower inside the track infield!
    const pit = new THREE.Group();
    pit.position.set(GOKART_TRACK_CENTER.x - 1.5, 0, GOKART_TRACK_CENTER.z - 2.0);
    const pitBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(10.5, 3.2, 5.2)), stoneMat);
    pitBase.position.y = 1.6;
    pitBase.castShadow = true;
    pitBase.receiveShadow = true;
    pit.add(pitBase);

    const pitBay = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.6, 2.3, 0.2)), this.warmWindowMat);
    pitBay.position.set(0, 1.35, 2.58);
    pit.add(pitBay);

    const pitRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.4, 0.35, 6.2)), darkWoodMat);
    pitRoof.position.y = 3.35;
    pitRoof.castShadow = true;
    pit.add(pitRoof);
    const pitSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.3, 0.16, 6.1)), snowMat);
    pitSnow.position.y = 3.58;
    pit.add(pitSnow);

    // Two-story Race Control Timing Tower beside pit garage
    const towerBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.1, 5.2, 3.1)), steelMat);
    towerBase.position.set(7.4, 2.6, 0);
    towerBase.castShadow = true;
    pit.add(towerBase);

    const cabin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 2.1, 3.8)), this.warmWindowMat);
    cabin.position.set(7.4, 6.25, 0);
    pit.add(cabin);
    const cabinRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.2, 0.35, 4.2)), steelMat);
    cabinRoof.position.set(7.4, 7.45, 0);
    pit.add(cabinRoof);
    const cabinSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.15, 0.18, 4.15)), snowMat);
    cabinSnow.position.set(7.4, 7.7, 0);
    pit.add(cabinSnow);

    this.timingBeacon.position.set(7.4, 8.2, 0);
    const bPole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.08, 0.8, 6)), steelMat);
    this.timingBeacon.add(bPole);
    const bBulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 8, 6)), this.emberMat);
    bBulb.position.y = 0.45;
    this.timingBeacon.add(bBulb);
    pit.add(this.timingBeacon);

    this.addWarmLight(pit, '#ffd182', 2.8, 18, 0, 2.8, 4.2);
    g.add(pit);
    this.group.add(g);

    // Collision only on infield pit garage & timing tower so drivers can race freely!
    collision?.addBox({
      id: 'gokart_pit_garage',
      minX: GOKART_TRACK_CENTER.x - 7.0,
      maxX: GOKART_TRACK_CENTER.x + 8.0,
      minZ: GOKART_TRACK_CENTER.z - 4.8,
      maxZ: GOKART_TRACK_CENTER.z + 0.8,
      maxY: 8.5,
    });
  }

  // ─── 3. NİLFCON BUZ PATENİ PİSTİ (35, 0, 2) ────────────────────────────────
  private buildIceSkatingRink(collision?: SpatialCollision): void {
    const c = VENUES.iceskating.center;
    const g = new THREE.Group();
    g.name = 'Venue_IceSkating';
    g.position.set(c.x, c.y, c.z);

    const rx = 10.2;
    const rz = 13.0;

    const iceMat = this.trackMat(
      PBRTextureFactory.createMaterial('ice', 3.5, 4.5, {
        roughness: 0.14,
        metalness: 0.18,
      })
    );
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2.5, 2));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const ironMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#242c36', metalness: 0.72, roughness: 0.44 }));
    const rimCapMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#b93a32', roughness: 0.45 }));
    const glassBoardMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#c8ecff',
        transparent: true,
        opacity: 0.34,
        roughness: 0.1,
        metalness: 0.25,
      })
    );

    // Grand oval ice surface
    const iceDisc = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1, 1, 0.14, 48)), iceMat);
    iceDisc.scale.set(rx, 1, rz);
    iceDisc.position.y = 0.05;
    iceDisc.receiveShadow = true;
    g.add(iceDisc);

    // Painted center NilfCon snowflake crest disc on ice
    const crestC = document.createElement('canvas');
    crestC.width = 512;
    crestC.height = 512;
    const ctx = crestC.getContext('2d')!;
    ctx.clearRect(0, 0, 512, 512);
    ctx.strokeStyle = 'rgba(28, 76, 108, 0.75)';
    ctx.lineWidth = 14;
    ctx.beginPath();
    ctx.arc(256, 256, 210, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = 'rgba(182, 54, 46, 0.22)';
    ctx.beginPath();
    ctx.arc(256, 256, 198, 0, Math.PI * 2);
    ctx.fill();
    // Stylized snowflake rays
    ctx.strokeStyle = 'rgba(255,255,255,0.85)';
    ctx.lineWidth = 8;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath();
      ctx.moveTo(256 + Math.cos(a) * 35, 256 + Math.sin(a) * 35);
      ctx.lineTo(256 + Math.cos(a) * 165, 256 + Math.sin(a) * 165);
      ctx.stroke();
    }
    ctx.fillStyle = '#14334a';
    ctx.font = 'bold 58px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('NİLFCON', 256, 240);
    ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = '#a8332b';
    ctx.fillText('2027', 256, 290);

    const crestTex = this.trackTex(new THREE.CanvasTexture(crestC));
    crestTex.colorSpace = THREE.SRGBColorSpace;
    const crestDisc = new THREE.Mesh(
      this.trackGeo(new THREE.CircleGeometry(3.8, 36)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: crestTex, transparent: true, roughness: 0.2 }))
    );
    crestDisc.rotation.x = -Math.PI / 2;
    crestDisc.position.y = 0.135;
    g.add(crestDisc);

    // Oval wooden + translucent glass perimeter dasher boards (leave wide entry gap facing plaza at -X!)
    const segs = 36;
    const boardGeo = this.trackGeo(new THREE.BoxGeometry(2.15, 0.95, 0.22));
    const capGeo = this.trackGeo(new THREE.BoxGeometry(2.2, 0.1, 0.3));
    const glassGeo = this.trackGeo(new THREE.BoxGeometry(2.1, 0.65, 0.08));

    for (let i = 0; i < segs; i++) {
      const ang = (i / segs) * Math.PI * 2;
      const x = Math.cos(ang) * rx;
      const z = Math.sin(ang) * rz;
      // Wide west entrance gate toward central plaza (x < 0, |z| < 2.8)
      if (x < -rx * 0.72 && Math.abs(z) < 2.8) continue;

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

    // 6 perimeter light poles + overhead crisscrossing festoon bulbs
    const poleTops: THREE.Vector3[] = [];
    const poleGeo = this.trackGeo(new THREE.CylinderGeometry(0.08, 0.12, 6.2, 8));
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + Math.PI / 6;
      const px = Math.cos(ang) * (rx + 0.7);
      const pz = Math.sin(ang) * (rz + 0.7);
      const pole = new THREE.Mesh(poleGeo, ironMat);
      pole.position.set(px, 3.1, pz);
      pole.castShadow = true;
      g.add(pole);
      poleTops.push(new THREE.Vector3(px, 6.0, pz));
    }

    const cableMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1b2026', roughness: 0.85 }));
    const bulbPts: THREE.Vector3[] = [];
    const rinkSpans: [number, number][] = [
      [0, 3],
      [1, 4],
      [2, 5],
      [0, 1],
      [3, 4],
    ];
    for (const [aIdx, bIdx] of rinkSpans) {
      const a = poleTops[aIdx];
      const b = poleTops[bIdx];
      const mid = a.clone().lerp(b, 0.5);
      mid.y -= 1.15;
      const curve = new THREE.CatmullRomCurve3([a, mid, b]);
      g.add(new THREE.Mesh(this.trackGeo(new THREE.TubeGeometry(curve, 14, 0.02, 5, false)), cableMat));
      for (let k = 1; k < 10; k++) {
        const bp = curve.getPoint(k / 10);
        bp.y -= 0.12;
        bulbPts.push(bp);
      }
    }
    const bulbInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.SphereGeometry(0.11, 7, 5)),
      this.warmBulbMat,
      bulbPts.length
    );
    const dummy = new THREE.Object3D();
    const icePalette = [new THREE.Color('#d8f4ff'), new THREE.Color('#ffe8b6'), new THREE.Color('#9ee0ff')];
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

    // Cozy skate rental chalet booth on west-south edge facing plaza
    const chalet = new THREE.Group();
    chalet.position.set(-rx - 2.6, 0, 5.2);
    chalet.rotation.y = Math.PI / 2;

    const cBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 3.0, 3.6)), plankMat);
    cBody.position.y = 1.5;
    cBody.castShadow = true;
    chalet.add(cBody);

    const cWin = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 1.3, 0.14)), this.warmWindowMat);
    cWin.position.set(0, 1.65, 1.82);
    chalet.add(cWin);

    const cCounter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.6, 0.14, 0.72)), darkWoodMat);
    cCounter.position.set(0, 1.0, 2.1);
    chalet.add(cCounter);

    const cRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(4.4, 2.1, 4)), slateMat);
    cRoof.scale.set(1.08, 1, 0.85);
    cRoof.position.y = 4.0;
    cRoof.rotation.y = Math.PI / 4;
    cRoof.castShadow = true;
    chalet.add(cRoof);
    const cSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(4.5, 0.9, 4)), snowMat);
    cSnow.scale.set(1.08, 1, 0.85);
    cSnow.position.y = 4.55;
    cSnow.rotation.y = Math.PI / 4;
    chalet.add(cSnow);

    const sign = this.createSignBoard('NİLFCON BUZ PİSTİ', 'Paten Kiralama & Serbest Kayış', 5.2, 1.35, {
      bg: '#16384d',
      bgBottom: '#0d2230',
      border: '#a5dff2',
      titleColor: '#eefaff',
    });
    sign.position.set(0, 3.1, 2.2);
    chalet.add(sign);

    // Bench outside rental chalet
    const bench = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 0.14, 0.55)), darkWoodMat);
    bench.position.set(0, 0.48, 3.15);
    chalet.add(bench);

    this.addWarmLight(chalet, '#a8e6ff', 2.4, 16, 0, 2.4, 3.6);
    g.add(chalet);
    this.addWarmLight(g, '#b8ecff', 2.6, 22, 0, 5.5, 0);
    this.group.add(g);

    collision?.addBox({
      id: 'iceskating_chalet',
      minX: c.x - rx - 4.7,
      maxX: c.x - rx - 0.5,
      minZ: c.z + 2.4,
      maxZ: c.z + 8.0,
      maxY: 5.5,
    });
  }

  // ─── 4. NİLFCON BOKS RİNGİ (-32, 0, -32) ───────────────────────────────────
  private buildBoxingRing(collision?: SpatialCollision): void {
    const c = VENUES.boxing.center;
    const g = new THREE.Group();
    g.name = 'Venue_Boxing';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = Math.PI / 4; // Face SE toward central plaza

    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 2, 1));
    const steelMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2b313a', metalness: 0.82, roughness: 0.36 }));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.9, roughness: 0.24 }));
    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c42e28', roughness: 0.55 }));
    const blueMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#2259a8', roughness: 0.55 }));
    const whiteMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#e9eef4', roughness: 0.6 }));

    // Canvas ring mat texture with NilfCon emblem
    const matC = document.createElement('canvas');
    matC.width = 512;
    matC.height = 512;
    const mCtx = matC.getContext('2d')!;
    mCtx.fillStyle = '#d7dce3';
    mCtx.fillRect(0, 0, 512, 512);
    mCtx.strokeStyle = '#1f2836';
    mCtx.lineWidth = 22;
    mCtx.strokeRect(24, 24, 464, 464);
    mCtx.strokeStyle = '#b83227';
    mCtx.lineWidth = 10;
    mCtx.beginPath();
    mCtx.arc(256, 256, 118, 0, Math.PI * 2);
    mCtx.stroke();
    mCtx.fillStyle = '#1c2430';
    mCtx.font = 'bold 54px "Segoe UI", system-ui, sans-serif';
    mCtx.textAlign = 'center';
    mCtx.textBaseline = 'middle';
    mCtx.fillText('NİLFCON', 256, 244);
    mCtx.fillStyle = '#b83227';
    mCtx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
    mCtx.fillText('BOKS RİNGİ', 256, 294);
    const matTex = this.trackTex(new THREE.CanvasTexture(matC));
    matTex.colorSpace = THREE.SRGBColorSpace;

    // Elevated ring platform (8x8m, height 0.9m)
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.2, 0.86, 8.2)), darkWoodMat);
    base.position.y = 0.43;
    base.castShadow = true;
    base.receiveShadow = true;
    g.add(base);

    const canvasTop = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(7.9, 0.1, 7.9)),
      this.trackMat(new THREE.MeshStandardMaterial({ map: matTex, roughness: 0.72 }))
    );
    canvasTop.position.y = 0.9;
    canvasTop.receiveShadow = true;
    g.add(canvasTop);

    // Entry stairs facing front
    for (let s = 0; s < 3; s++) {
      const stair = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.9, 0.28, 0.5)), steelMat);
      stair.position.set(0, 0.14 + s * 0.28, 4.95 - s * 0.38);
      g.add(stair);
    }

    // 4 colored corner posts (red, blue, 2 white neutral)
    const cornerDefs = [
      { x: -3.7, z: 3.7, mat: redMat },
      { x: 3.7, z: -3.7, mat: blueMat },
      { x: -3.7, z: -3.7, mat: whiteMat },
      { x: 3.7, z: 3.7, mat: whiteMat },
    ];
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.16, 0.18, 2.5, 12));
    for (const cp of cornerDefs) {
      const post = new THREE.Mesh(postGeo, cp.mat);
      post.position.set(cp.x, 1.85, cp.z);
      post.castShadow = true;
      g.add(post);

      const cap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8)), brassMat);
      cap.position.set(cp.x, 3.15, cp.z);
      g.add(cap);
    }

    // 3 rows of tensioned boxing ropes (red/white/blue)
    const ropeMats = [blueMat, whiteMat, redMat];
    const ropeHeights = [1.45, 1.98, 2.52];
    const ropeGeo = this.trackGeo(new THREE.CylinderGeometry(0.038, 0.038, 7.4, 8));
    ropeGeo.rotateZ(Math.PI / 2);

    for (let r = 0; r < 3; r++) {
      const ry = ropeHeights[r];
      const rm = ropeMats[r];
      for (let side = 0; side < 4; side++) {
        const rope = new THREE.Mesh(ropeGeo, rm);
        const ang = (side * Math.PI) / 2;
        rope.position.set(Math.sin(ang) * 3.62, ry, Math.cos(ang) * 3.62);
        rope.rotation.y = ang;
        g.add(rope);
      }
    }

    // Towering overhead metal truss lighting rig
    const legGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 6.2, 0.24));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const leg = new THREE.Mesh(legGeo, steelMat);
        leg.position.set(sx * 4.25, 3.1, sz * 4.25);
        leg.castShadow = true;
        g.add(leg);
      }
    }
    const trussH = this.trackGeo(new THREE.BoxGeometry(8.9, 0.36, 0.36));
    for (const sz of [-4.25, 4.25]) {
      const beam = new THREE.Mesh(trussH, steelMat);
      beam.position.set(0, 6.2, sz);
      g.add(beam);
    }
    for (const sx of [-4.25, 4.25]) {
      const beam = new THREE.Mesh(trussH, steelMat);
      beam.rotation.y = Math.PI / 2;
      beam.position.set(sx, 6.2, 0);
      g.add(beam);
    }
    // Overhead arena lamps
    for (const lx of [-1.8, 1.8]) {
      for (const lz of [-1.8, 1.8]) {
        const bulb = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.22, 0.35, 0.32, 10)), this.warmBulbMat);
        bulb.position.set(lx, 5.8, lz);
        g.add(bulb);
      }
    }

    // Brass ring bell stand on pedestal
    const bellStand = new THREE.Group();
    bellStand.position.set(-4.85, 0, 2.8);
    const ped = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.65, 1.15, 0.65)), darkWoodMat);
    ped.position.y = 0.575;
    bellStand.add(ped);
    const bell = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.08, 0.24, 0.28, 14)), brassMat);
    bell.position.y = 1.3;
    bellStand.add(bell);
    g.add(bellStand);

    // Digital scoreboard pillar
    const score = this.createSignBoard('NİLFCON BOKS RİNGİ', 'RAUND 1 · HAZIR', 4.6, 1.45, {
      bg: '#1e1316',
      bgBottom: '#120b0d',
      border: '#d9534f',
      titleColor: '#ffe7d6',
    });
    score.position.set(0, 6.65, 4.35);
    g.add(score);

    // Solo training heavy punching bag frame beside the ring
    const bagFrame = new THREE.Group();
    bagFrame.position.set(6.2, 0, 0.8);
    const bfBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.6, 0.16, 1.6)), steelMat);
    bfBase.position.y = 0.08;
    bagFrame.add(bfBase);
    const bfPost = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.18, 2.8, 0.18)), steelMat);
    bfPost.position.set(-0.6, 1.4, 0);
    bagFrame.add(bfPost);
    const bfArm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.05, 0.16, 0.16)), steelMat);
    bfArm.position.set(-0.1, 2.75, 0);
    bagFrame.add(bfArm);
    const heavyBag = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.28, 1.25, 14)), redMat);
    heavyBag.position.set(0.32, 1.75, 0);
    heavyBag.castShadow = true;
    bagFrame.add(heavyBag);
    g.add(bagFrame);

    this.addWarmLight(g, '#fff0d4', 3.4, 20, 0, 5.2, 0);
    this.group.add(g);

    collision?.addBox({
      id: 'boxing_ring_platform',
      minX: c.x - 4.4,
      maxX: c.x + 4.4,
      minZ: c.z - 4.4,
      maxZ: c.z + 4.4,
      maxY: 3.5,
    });
  }

  // ─── 5. NİLFCON KARTOPU ARENASI (34, 0, -32) ───────────────────────────────
  private buildSnowballArena(collision?: SpatialCollision): void {
    const c = VENUES.snowball.center;
    const g = new THREE.Group();
    g.name = 'Venue_Snowball';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = -Math.PI / 4; // Face SW toward central plaza

    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 1.8, 1.8));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2, 2));
    const redBannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#c4362d', roughness: 0.75, side: THREE.DoubleSide })
    );
    const pineBannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#245846', roughness: 0.75, side: THREE.DoubleSide })
    );
    const carrotMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#e67525', roughness: 0.65 }));
    const coalMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.85 }));

    // Sculpted tactical snow barricade walls (red side vs pine side)
    const walls: { x: number; z: number; w: number; rotY: number }[] = [
      { x: 0, z: -2.8, w: 5.4, rotY: 0 },
      { x: -4.2, z: 0.6, w: 4.0, rotY: 0.35 },
      { x: 4.2, z: 0.6, w: 4.0, rotY: -0.35 },
      { x: -2.6, z: -6.2, w: 4.2, rotY: -0.2 },
      { x: 2.6, z: -6.2, w: 4.2, rotY: 0.2 },
    ];
    for (const w of walls) {
      const wall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(w.w, 1.12, 0.82)), snowMat);
      wall.position.set(w.x, 0.56, w.z);
      wall.rotation.y = w.rotY;
      wall.castShadow = true;
      wall.receiveShadow = true;
      g.add(wall);
      const ridge = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.42, 0.44, w.w * 0.96, 8)), snowMat);
      ridge.rotation.z = Math.PI / 2;
      ridge.rotation.y = w.rotY;
      ridge.position.set(w.x, 1.12, w.z);
      g.add(ridge);
    }

    // Two elevated wooden watchtowers flanking arena back corners
    const towerSpecs = [
      { x: -7.6, z: -5.8, bannerMat: redBannerMat },
      { x: 7.6, z: -5.8, bannerMat: pineBannerMat },
    ];
    for (const ts of towerSpecs) {
      const tw = new THREE.Group();
      tw.position.set(ts.x, 0, ts.z);

      for (const lx of [-1.05, 1.05]) {
        for (const lz of [-1.05, 1.05]) {
          const leg = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 4.2, 0.22)), darkWoodMat);
          leg.position.set(lx, 2.1, lz);
          leg.castShadow = true;
          tw.add(leg);
        }
      }
      const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 0.24, 2.8)), plankMat);
      deck.position.y = 3.8;
      deck.castShadow = true;
      tw.add(deck);

      // Parapet railings
      for (let side = 0; side < 4; side++) {
        const rail = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 0.85, 0.14)), plankMat);
        const a = (side * Math.PI) / 2;
        rail.position.set(Math.sin(a) * 1.25, 4.35, Math.cos(a) * 1.25);
        rail.rotation.y = a;
        tw.add(rail);
      }

      const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.35, 1.65, 4)), slateMat);
      roof.position.y = 6.2;
      roof.rotation.y = Math.PI / 4;
      roof.castShadow = true;
      tw.add(roof);
      const rSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.42, 0.72, 4)), snowMat);
      rSnow.position.y = 6.68;
      rSnow.rotation.y = Math.PI / 4;
      tw.add(rSnow);

      // Hanging glowing lantern
      const lantern = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 0.42, 0.32)), this.warmWindowMat);
      lantern.position.set(0, 5.15, 0);
      tw.add(lantern);

      // Fluttering team banner flagpole
      const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.06, 2.4, 6)), darkWoodMat);
      pole.position.set(0, 7.6, 0);
      tw.add(pole);

      const banner = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(1.55, 0.72, 4, 1)), ts.bannerMat);
      banner.position.set(0.8, 8.2, 0);
      tw.add(banner);
      this.banners.push({ mesh: banner, baseRotY: 0, phase: ts.x * 0.4 });

      g.add(tw);
    }

    // 3 charming multi-part snowman decoys
    const snowmanSpots = [
      { x: -6.2, z: 2.2, scarf: redBannerMat },
      { x: 6.2, z: 2.0, scarf: pineBannerMat },
      { x: 0, z: -8.2, scarf: redBannerMat },
    ];
    for (const sm of snowmanSpots) {
      const m = new THREE.Group();
      m.position.set(sm.x, 0, sm.z);
      const s1 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.62, 12, 10)), snowMat);
      s1.position.y = 0.52;
      s1.castShadow = true;
      m.add(s1);
      const s2 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.45, 12, 10)), snowMat);
      s2.position.y = 1.32;
      s2.castShadow = true;
      m.add(s2);
      const s3 = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.31, 12, 10)), snowMat);
      s3.position.y = 1.92;
      s3.castShadow = true;
      m.add(s3);
      // Scarf & nose & coal eyes & top hat
      const scarf = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.3, 0.075, 6, 14)), sm.scarf);
      scarf.rotation.x = Math.PI / 2;
      scarf.position.y = 1.66;
      m.add(scarf);
      const nose = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.06, 0.34, 8)), carrotMat);
      nose.rotation.x = Math.PI / 2;
      nose.position.set(0, 1.92, 0.38);
      m.add(nose);
      for (const ex of [-0.11, 0.11]) {
        const eye = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.036, 6, 5)), coalMat);
        eye.position.set(ex, 2.02, 0.27);
        m.add(eye);
      }
      const hatBrim = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 12)), coalMat);
      hatBrim.position.y = 2.18;
      m.add(hatBrim);
      const hatTop = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.22, 0.24, 0.38, 12)), coalMat);
      hatTop.position.y = 2.38;
      m.add(hatTop);
      g.add(m);
    }

    // Timber entrance arch with sign
    for (const ax of [-3.4, 3.4]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.34, 3.9, 0.34)), darkWoodMat);
      post.position.set(ax, 1.95, 5.2);
      post.castShadow = true;
      g.add(post);
    }
    const sign = this.createSignBoard('NİLFCON KARTOPU ARENASI', 'Kırmızı Takım vs Çam Takımı', 6.4, 1.4, {
      bg: '#1c3044',
      bgBottom: '#101d2b',
      border: '#9cc4e4',
      titleColor: '#f2f9ff',
    });
    sign.position.set(0, 4.15, 5.2);
    g.add(sign);

    this.addWarmLight(g, '#b8d8ff', 2.2, 18, 0, 4.5, -2.5);
    this.group.add(g);

    // Watchtower circle colliders
    collision?.addCircle({ id: 'snowball_tw_left', x: c.x - 1.3, z: c.z - 9.4, radius: 1.75 });
    collision?.addCircle({ id: 'snowball_tw_right', x: c.x + 9.4, z: c.z + 1.3, radius: 1.75 });
  }

  // ─── 6. NİLFCON KIŞ PANAYIRI (34, 0, 34) ───────────────────────────────────
  private buildFairground(collision?: SpatialCollision): void {
    const c = VENUES.fairground.center;
    const g = new THREE.Group();
    g.name = 'Venue_Fairground';
    g.position.set(c.x, c.y, c.z);
    g.rotation.y = (-Math.PI * 3) / 4; // Face NW toward central plaza

    const stripeMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 2.5, 1));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 }));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2, 2));
    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#c83c32', roughness: 0.55 }));

    // Iconic red-cream striped conical fairground tent
    const tentWalls = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(5.6, 5.9, 3.6, 20, 1, true)), stripeMat);
    tentWalls.position.set(0, 1.8, -1.6);
    tentWalls.castShadow = true;
    tentWalls.receiveShadow = true;
    g.add(tentWalls);

    const tentCone = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(6.8, 4.4, 20)), stripeMat);
    tentCone.position.set(0, 5.75, -1.6);
    tentCone.castShadow = true;
    g.add(tentCone);

    // Subtle snow dusting crown near tent peak
    const tentSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(2.6, 1.5, 16)), snowMat);
    tentSnow.position.set(0, 7.25, -1.6);
    g.add(tentSnow);

    // Brass finial ball & festive pennant
    const finial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.32, 12, 10)), brassMat);
    finial.position.set(0, 8.1, -1.6);
    g.add(finial);
    const pole = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.05, 0.05, 1.3, 6)), brassMat);
    pole.position.set(0, 8.85, -1.6);
    g.add(pole);
    const flag = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(1.3, 0.58, 4, 1)),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#d6a449', side: THREE.DoubleSide, roughness: 0.5 }))
    );
    flag.position.set(0.65, 9.25, -1.6);
    g.add(flag);
    this.banners.push({ mesh: flag, baseRotY: 0, phase: 2.2 });

    // Glowing arched entrance gate framing tent opening
    const archGeo = this.trackGeo(new THREE.TorusGeometry(2.6, 0.24, 10, 24, Math.PI));
    const arch = new THREE.Mesh(archGeo, darkWoodMat);
    arch.position.set(0, 2.5, 4.4);
    g.add(arch);
    for (const ax of [-2.6, 2.6]) {
      const p = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.28, 2.7, 10)), darkWoodMat);
      p.position.set(ax, 1.35, 4.4);
      p.castShadow = true;
      g.add(p);
    }
    // Marquee bulbs curving over entrance arch
    for (let i = 0; i <= 10; i++) {
      const a = (i / 10) * Math.PI;
      const bulb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.11, 7, 5)), this.warmBulbMat);
      bulb.position.set(Math.cos(a) * 2.6, 2.5 + Math.sin(a) * 2.6, 4.65);
      g.add(bulb);
    }
    const sign = this.createSignBoard('NİLFCON KIŞ PANAYIRI', 'Atış Poligonu & Halka Atma', 5.8, 1.4, {
      bg: '#7d201c',
      bgBottom: '#42100e',
      border: '#ffd36b',
      titleColor: '#fff4da',
    });
    sign.position.set(0, 5.45, 4.5);
    g.add(sign);

    // Side Shooting Gallery Counter with bullseye targets
    const shooter = new THREE.Group();
    shooter.position.set(-5.8, 0, 3.6);
    shooter.rotation.y = 0.45;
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
        this.trackMat(new THREE.MeshStandardMaterial({ color: '#fff4da' }))
      );
      bull.rotation.x = Math.PI / 2;
      bull.position.set(t * 1.05, 1.65, -0.61);
      shooter.add(bull);
    }
    g.add(shooter);

    // Ring Toss Bottle Stand on opposite side
    const toss = new THREE.Group();
    toss.position.set(5.8, 0, 3.6);
    toss.rotation.y = -0.45;
    const tBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 1.0, 1.4)), plankMat);
    tBase.position.y = 0.5;
    toss.add(tBase);
    const bottleColors = ['#3fa382', '#e07a5f', '#5ca4d6', '#e6b84c'];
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

    this.addWarmLight(g, '#ffb85c', 3.0, 20, 0, 3.2, 2.2);
    this.group.add(g);

    collision?.addCircle({ id: 'fairground_tent', x: c.x + 1.1, z: c.z + 1.1, radius: 5.5 });
  }

  // ─── 7. NİLFCON ARCADE SALONU (0, 0, 40) ────────────────────────────────────
  private buildArcadeHall(collision?: SpatialCollision): void {
    const c = VENUES.arcade.center;
    const g = new THREE.Group();
    g.name = 'Venue_Arcade';
    g.position.set(c.x, c.y, c.z);
    // Face North (-Z) directly toward central pond & plaza
    g.rotation.y = Math.PI;

    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2.2, 1));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2.5, 2));
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 2));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 3, 2));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 2.5, 2));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.3 }));
    const tealGlowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#8cf0e4',
        emissive: new THREE.Color('#2cd4c1'),
        emissiveIntensity: 1.4,
        roughness: 0.25,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(tealGlowMat);

    // Stone lower foundation & warm timber Alpine chalet hall
    const foundation = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.6, 1.05, 8.2)), stoneMat);
    foundation.position.y = 0.525;
    foundation.castShadow = true;
    foundation.receiveShadow = true;
    g.add(foundation);

    const hall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(11.0, 4.4, 7.6)), plankMat);
    hall.position.y = 3.25;
    hall.castShadow = true;
    hall.receiveShadow = true;
    g.add(hall);

    // Exposed chalet cross-timber corner braces
    for (const sx of [-5.55, 5.55]) {
      const col = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.32, 5.4, 0.32)), darkWoodMat);
      col.position.set(sx, 2.7, 3.82);
      g.add(col);
    }

    // Steeply pitched overhanging chalet slate roof with thick snow eaves
    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(8.9, 3.8, 4)), slateMat);
    roof.scale.set(1.14, 1, 0.85);
    roof.position.y = 7.2;
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    g.add(roof);

    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(9.05, 1.65, 4)), snowMat);
    roofSnow.scale.set(1.14, 1, 0.85);
    roofSnow.position.y = 8.35;
    roofSnow.rotation.y = Math.PI / 4;
    g.add(roofSnow);

    // Glowing warm doorway + brass-framed front awning
    const awning = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.16, 2.1)), brassMat);
    awning.position.set(0, 3.65, 4.7);
    awning.rotation.x = 0.24;
    g.add(awning);
    const awningSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.6, 0.1, 1.8)), snowMat);
    awningSnow.position.set(0, 3.8, 4.65);
    awningSnow.rotation.x = 0.24;
    g.add(awningSnow);

    const doorFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.9, 3.0, 0.3)), darkWoodMat);
    doorFrame.position.set(0, 1.5, 3.85);
    g.add(doorFrame);
    const doorGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.3, 2.5, 0.12)), this.warmWindowMat);
    doorGlass.position.set(0, 1.6, 3.92);
    g.add(doorGlass);

    // Large glowing chalet windows with visible interior silhouette tables!
    for (const side of [-1, 1]) {
      const wx = side * 3.6;
      const wFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 2.15, 0.24)), darkWoodMat);
      wFrame.position.set(wx, 2.35, 3.85);
      g.add(wFrame);
      const wGlass = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.45, 1.85, 0.1)), this.warmWindowMat);
      wGlass.position.set(wx, 2.35, 3.9);
      g.add(wGlass);

      // Subtle silhouette shapes of air hockey / foosball tables inside window
      const silTable = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 0.72, 0.06)), darkWoodMat);
      silTable.position.set(wx, 1.82, 3.97);
      g.add(silTable);
      if (side > 0) {
        const puckGlow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.15, 0.1, 0.07)), tealGlowMat);
        puckGlow.position.set(wx, 2.18, 3.98);
        g.add(puckGlow);
      }
    }

    // Marquee sign above awning
    const sign = this.createSignBoard('NİLFCON ARCADE SALONU', 'Langırt & Hava Hokeyi', 6.4, 1.55, {
      bg: '#14332a',
      bgBottom: '#0b1e19',
      border: '#5ae6d0',
      titleColor: '#e8fffb',
      subtitleColor: '#a6f2e6',
    });
    sign.position.set(0, 4.95, 4.2);
    g.add(sign);

    // Front welcoming porch lanterns
    for (const lx of [-2.1, 2.1]) {
      const lamp = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.28, 0.42, 0.28)), this.warmWindowMat);
      lamp.position.set(lx, 2.65, 4.45);
      g.add(lamp);
    }

    this.addWarmLight(g, '#ffbe6b', 2.8, 18, 0, 3.2, 5.5);
    this.group.add(g);

    collision?.addBox({
      id: 'arcade_hall_body',
      minX: c.x - 5.8,
      maxX: c.x + 5.8,
      minZ: c.z - 4.0,
      maxZ: c.z + 4.1,
      maxY: 9.0,
    });
  }

  // ─── 8. NİLFCON DJ SAHNESİ (0, 0, -40) ────────────────────────────────────
  private buildDJStage(collision?: SpatialCollision): void {
    const c = VENUES.dj_stage.center;
    const g = new THREE.Group();
    g.name = 'Venue_DJStage';
    g.position.set(c.x, c.y, c.z);
    // Local +Z faces South toward CountdownTower & Central Plaza!

    const deckMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#1b2029', roughness: 0.62, metalness: 0.35 }));
    const trussMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#39424f', roughness: 0.38, metalness: 0.85 }));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.25 }));
    const grilleMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#171a20', roughness: 0.72, metalness: 0.55 }));

    // Elevated stage platform (16 x 8.5m, y = 1.1m)
    const stageDeck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.0, 1.1, 8.5)), deckMat);
    stageDeck.position.y = 0.55;
    stageDeck.castShadow = true;
    stageDeck.receiveShadow = true;
    g.add(stageDeck);

    // Front glowing brass stage edge trim
    const frontTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(16.1, 0.14, 0.14)), brassMat);
    frontTrim.position.set(0, 1.08, 4.26);
    g.add(frontTrim);

    // Side stage entry stairs
    for (const side of [-1, 1]) {
      for (let s = 0; s < 3; s++) {
        const stair = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.1, 0.36, 1.8)), deckMat);
        stair.position.set(side * (8.5 + s * 0.45), 0.9 - s * 0.35, 2.2);
        g.add(stair);
      }
    }

    // Crowd barrier rail set 3.2m in front of stage (leaving wide open center gap!)
    const railBarGeo = this.trackGeo(new THREE.BoxGeometry(4.8, 0.08, 0.08));
    const railPostGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 1.0, 0.08));
    for (const sx of [-1, 1]) {
      const rx = sx * 4.9;
      const bar = new THREE.Mesh(railBarGeo, trussMat);
      bar.position.set(rx, 0.96, 7.2);
      g.add(bar);
      for (const px of [-2.2, 0, 2.2]) {
        const post = new THREE.Mesh(railPostGeo, trussMat);
        post.position.set(rx + px, 0.5, 7.2);
        g.add(post);
      }
    }

    // Central curved DJ booth desk with dual turntables & glowing LED buttons
    const booth = new THREE.Group();
    booth.position.set(0, 1.1, 1.35);
    const desk = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.2, 1.15, 1.35)), deckMat);
    desk.position.y = 0.575;
    desk.castShadow = true;
    booth.add(desk);
    const deskTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.3, 0.1, 1.4)), brassMat);
    deskTrim.position.y = 1.16;
    booth.add(deskTrim);

    // Dual turntables
    for (const tx of [-1.15, 1.15]) {
      const platter = new THREE.Mesh(
        this.trackGeo(new THREE.CylinderGeometry(0.42, 0.44, 0.08, 20)),
        this.trackMat(new THREE.MeshStandardMaterial({ color: '#111419', metalness: 0.65, roughness: 0.25 }))
      );
      platter.position.set(tx, 1.24, 0.05);
      booth.add(platter);
      const glowRing = new THREE.Mesh(
        this.trackGeo(new THREE.TorusGeometry(0.43, 0.025, 6, 20)),
        this.trackMat(new THREE.MeshStandardMaterial({ color: '#7ef0ff', emissive: '#1cc8e8', emissiveIntensity: 1.9, toneMapped: false }))
      );
      glowRing.rotation.x = Math.PI / 2;
      glowRing.position.set(tx, 1.25, 0.05);
      booth.add(glowRing);
    }

    // Front DJ booth glowing nameplate
    const djPlate = this.createSignBoard('NİLFCON DJ', 'CANLI PERFORMANS', 3.4, 0.72, {
      bg: '#1c1220',
      bgBottom: '#0e0812',
      border: '#ff8a5c',
      titleColor: '#ffe8d4',
    });
    djPlate.position.set(0, 0.65, 0.72);
    booth.add(djPlate);
    g.add(booth);

    // Massive backdrop truss frame
    for (const px of [-6.8, 6.8]) {
      const tower = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.55, 7.6, 0.55)), trussMat);
      tower.position.set(px, 4.9, -2.8);
      tower.castShadow = true;
      g.add(tower);
    }
    const topTruss = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(14.4, 0.65, 0.65)), trussMat);
    topTruss.position.set(0, 8.6, -2.8);
    g.add(topTruss);

    // Backdrop dark LED screen wall
    const backWall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(12.8, 6.2, 0.28)), deckMat);
    backWall.position.set(0, 4.3, -2.95);
    g.add(backWall);

    // 16 live audio-reactive LED equalizer bars (exposed as this.eqBars!)
    const barCount = 16;
    const barGeo = this.trackGeo(new THREE.BoxGeometry(0.56, 1.0, 0.16));
    // Shift origin to bottom of bar so scaling Y grows cleanly upward!
    barGeo.translate(0, 0.5, 0);

    for (let i = 0; i < barCount; i++) {
      const u = i / (barCount - 1);
      const col = new THREE.Color().setHSL(0.48 - u * 0.45, 0.92, 0.58);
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
      bar.position.set((i - (barCount - 1) / 2) * 0.72, 1.45, -2.72);
      bar.scale.y = 1.6 + Math.sin(i * 0.7) * 0.9;
      g.add(bar);
      this.eqBars.push(bar);
    }

    // Left & right towering speaker stacks
    for (const sx of [-6.2, 6.2]) {
      const sub = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.75, 2.2, 1.4)), grilleMat);
      sub.position.set(sx, 2.2, 1.5);
      sub.castShadow = true;
      g.add(sub);
      const mid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.55, 2.6, 1.2)), grilleMat);
      mid.position.set(sx, 4.65, 1.5);
      mid.castShadow = true;
      g.add(mid);
      this.speakerMeshes.push(sub, mid);
    }

    // 4 moving stage spotlights + translucent volumetric light beam cones (exposed!)
    const spotColors = ['#ff6b4a', '#ffd166', '#4ecdc4', '#ff7b9c'];
    const beamGeo = this.trackGeo(new THREE.ConeGeometry(2.1, 11.5, 16, 1, true));
    beamGeo.translate(0, -5.75, 0);

    for (let i = 0; i < 4; i++) {
      const hx = (i - 1.5) * 3.4;
      const head = new THREE.Group();
      head.position.set(hx, 8.2, -2.1);

      const housing = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.52, 10)), trussMat);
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

      const light = new THREE.SpotLight(baseCol, 5.0, 32, Math.PI / 6, 0.6, 1.4);
      light.position.set(0, 0, 0);
      const targetObj = new THREE.Object3D();
      targetObj.position.set(hx, 0, 7.5);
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

    const stageSign = this.createSignBoard('NİLFCON DJ SAHNESİ', 'Yılbaşı 2027 · Canlı Müzik', 7.4, 1.55, {
      bg: '#2b1224',
      bgBottom: '#140814',
      border: '#ffb85c',
      titleColor: '#fff1d9',
    });
    stageSign.position.set(0, 9.6, -2.55);
    g.add(stageSign);

    this.addWarmLight(g, '#ff9c6e', 2.6, 20, 0, 4.5, 2.2);
    this.group.add(g);

    collision?.addBox({
      id: 'dj_stage_platform',
      minX: c.x - 8.1,
      maxX: c.x + 8.1,
      minZ: c.z - 4.3,
      maxZ: c.z + 4.3,
      maxY: 9.5,
    });
  }

  // ─── 9. PLAZA VENDOR STALLS (Çekirdekçi, Kestane & Salep, Hediye Standı) ────
  private buildVendorStalls(collision?: SpatialCollision): void {
    const darkWoodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1.5, 1.5));
    const plankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const brassMat = this.trackMat(PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.9, roughness: 0.24 }));
    const copperMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { color: '#d88255', metalness: 0.9, roughness: 0.26 })
    );
    const stripeMat = this.trackMat(PBRTextureFactory.createMaterial('tent_stripe', 2.5, 1));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 1.5, 1.5));
    const redMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#b83227', roughness: 0.52 }));
    const greenMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#245846', roughness: 0.55 }));

    // A. Çekirdekçi Kiosku (-13.2, 0, 12.2)
    const cekirdek = new THREE.Group();
    cekirdek.position.set(-13.2, 0, 12.2);
    cekirdek.rotation.y = Math.PI * 0.72;
    const ckBase = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.8, 1.15, 1.7)), darkWoodMat);
    ckBase.position.y = 0.575;
    ckBase.castShadow = true;
    cekirdek.add(ckBase);
    for (const px of [-1.25, 1.25]) {
      const p = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 2.45, 0.14)), darkWoodMat);
      p.position.set(px, 1.22, -0.7);
      cekirdek.add(p);
    }
    const ckRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 0.16, 2.2)), stripeMat);
    ckRoof.position.set(0, 2.5, 0.1);
    ckRoof.rotation.x = 0.22;
    cekirdek.add(ckRoof);
    const ckSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.15, 0.08, 1.9)), snowMat);
    ckSnow.position.set(0, 2.6, 0.06);
    ckSnow.rotation.x = 0.22;
    cekirdek.add(ckSnow);
    const ckLamp = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.15, 8, 6)), this.warmBulbMat);
    ckLamp.position.set(0, 2.15, 0.55);
    cekirdek.add(ckLamp);
    const ckSign = this.createSignBoard('ÇEKİRDEKÇİ', 'Taze Kavrulmuş', 2.6, 0.68, {
      bg: '#4a2417',
      border: '#d9ad5b',
    });
    ckSign.position.set(0, 2.95, 0.55);
    cekirdek.add(ckSign);
    this.addWarmLight(cekirdek, '#ffbd66', 1.8, 10, 0, 2.1, 0.8);
    this.group.add(cekirdek);
    collision?.addCircle({ id: 'stall_cekirdekci', x: -13.2, z: 12.2, radius: 1.6 });

    // B. Kestane & Salep Copper Cart (13.2, 0, 11.8)
    const kestane = new THREE.Group();
    kestane.position.set(13.2, 0, 11.8);
    kestane.rotation.y = -Math.PI * 0.72;
    const cartBody = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.5, 0.95, 1.25)), redMat);
    cartBody.position.y = 0.82;
    cartBody.castShadow = true;
    kestane.add(cartBody);
    // Spoked wooden wheels
    for (const wx of [-1.05, 1.05]) {
      for (const wz of [-0.66, 0.66]) {
        const wheel = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.32, 0.055, 6, 14)), darkWoodMat);
        wheel.position.set(wx, 0.36, wz);
        kestane.add(wheel);
      }
    }
    // Glowing orange charcoal ember grate
    const grate = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.95, 0.14, 0.78)), this.emberMat);
    grate.position.set(-0.55, 1.35, 0);
    kestane.add(grate);
    // Gleaming copper salep samovar
    const samovar = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.24, 0.3, 0.85, 14)), copperMat);
    samovar.position.set(0.68, 1.72, 0);
    samovar.castShadow = true;
    kestane.add(samovar);
    const samCap = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.22, 10, 8)), copperMat);
    samCap.position.set(0.68, 2.18, 0);
    kestane.add(samCap);
    // Canopy
    const kRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.9, 0.14, 1.8)), stripeMat);
    kRoof.position.set(0, 2.65, 0);
    kestane.add(kRoof);
    for (const kx of [-1.2, 1.2]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 1.35, 6)), brassMat);
      post.position.set(kx, 1.98, 0.55);
      kestane.add(post);
    }
    const kSign = this.createSignBoard('KESTANE & SALEP', 'Sıcak Kış Lezzeti', 2.8, 0.68, {
      bg: '#6d1d17',
      border: '#f0b662',
    });
    kSign.position.set(0, 3.05, 0.55);
    kestane.add(kSign);
    this.spawnSmokeCluster(kestane, new THREE.Vector3(-0.55, 1.55, 0), 4, '#fff2e6', 0.65, 1.6);
    this.addWarmLight(kestane, '#ff7733', 2.2, 11, -0.5, 1.65, 0.2);
    this.group.add(kestane);
    collision?.addCircle({ id: 'stall_kestane', x: 13.2, z: 11.8, radius: 1.5 });

    // C. NilfCon Ekipman & Hediye Standı (14.4, 0, -10.2)
    const gift = new THREE.Group();
    gift.position.set(14.4, 0, -10.2);
    gift.rotation.y = -Math.PI * 0.28;
    const gCounter = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.4, 1.1, 1.8)), plankMat);
    gCounter.position.y = 0.55;
    gCounter.castShadow = true;
    gift.add(gCounter);
    for (const px of [-1.5, 1.5]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 2.65, 0.16)), darkWoodMat);
      post.position.set(px, 1.32, -0.75);
      gift.add(post);
    }
    const gRoof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.8, 0.22, 2.4)), greenMat);
    gRoof.position.set(0, 2.68, 0.05);
    gRoof.rotation.x = 0.18;
    gift.add(gRoof);
    const gSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.75, 0.1, 2.2)), snowMat);
    gSnow.position.set(0, 2.82, 0.02);
    gSnow.rotation.x = 0.18;
    gift.add(gSnow);

    // Stacked wrapped gift boxes with gold ribbon trims
    const boxColors = [redMat, greenMat, brassMat];
    for (let i = 0; i < 3; i++) {
      const box = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.42, 0.42, 0.42)), boxColors[i]);
      box.position.set(-0.9 + i * 0.85, 1.32, 0.15);
      gift.add(box);
    }
    const gSign = this.createSignBoard('NİLFCON EKİPMAN & HEDİYE', 'Fener · Kamera · Skuter', 3.4, 0.78, {
      bg: '#1c3c31',
      border: '#e5bc66',
    });
    gSign.position.set(0, 3.25, 0.72);
    gift.add(gSign);
    this.addWarmLight(gift, '#ffd27d', 2.0, 12, 0, 2.2, 0.9);
    this.group.add(gift);
    collision?.addCircle({ id: 'stall_gift', x: 14.4, z: -10.2, radius: 1.85 });
  }

  public getVenueTriggers(): VenueTrigger[] {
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
      if (id === 'kahvehane') {
        px += 6.2;
      } else if (id === 'arcade') {
        pz -= 5.8;
      } else if (id === 'dj_stage') {
        pz += 6.2;
      } else if (id === 'iceskating') {
        px -= 10.6;
      } else if (id === 'gokart') {
        px += 19.6;
      }
      return {
        id: meta.id,
        name: meta.name,
        shortName: meta.shortName,
        label: meta.interactionLabel,
        position: new THREE.Vector3(px, 0, pz),
        radius: id === 'gokart' ? 5.5 : 4.2,
        color: meta.color,
      };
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
        // Energetic musical idle wave
        const wave = Math.abs(Math.sin(time * 3.8 + i * 0.55));
        const pulse = Math.abs(Math.sin(time * 1.9 + i * 0.28));
        level = 0.16 + wave * 0.55 * (0.65 + pulse * 0.35);
      }
      if (i < 4) bassEnergy += level;
      const targetH = 0.35 + level * 4.4;
      this.eqBars[i].scale.y += (targetH - this.eqBars[i].scale.y) * Math.min(1, dt * 14);
      this.eqMaterials[i].emissiveIntensity = 0.95 + level * 1.65;
    }
    bassEnergy = bassEnergy / 4;

    // Speaker subtle bass punch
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
      rig.light.target.position.set(rig.homeTargetX + sway * 11, 0, 7.5 + Math.cos(time + i) * 2.5);

      if (djStrobe) {
        const strobe = Math.sin(time * 24 + i * 1.6) > 0.25 ? 1 : 0.08;
        rig.light.intensity = (2.0 + nf * 6.5) * strobe;
        rig.beamMat.opacity = (0.08 + nf * 0.22) * strobe;
        rig.light.color.setHex(strobe > 0.5 ? 0xffffff : rig.baseColor.getHex());
        rig.beamMat.color.copy(rig.light.color);
      } else {
        rig.light.intensity = 1.4 + nf * 5.2;
        rig.beamMat.opacity = 0.04 + nf * 0.14;
        rig.light.color.copy(rig.baseColor);
        rig.beamMat.color.copy(rig.baseColor);
      }
    }

    // 3. F1 Start Gantry 5-light race cycle (1..5 red fill -> green launch!)
    const cycle = (time * 0.65) % 7.0;
    for (let i = 0; i < this.gantryLights.length; i++) {
      const lm = this.gantryLights[i];
      if (cycle >= 5.2 && cycle < 6.4) {
        lm.emissive.setHex(0x28e86b);
        lm.emissiveIntensity = 2.6;
      } else if (cycle < 5.2 && i < Math.floor(cycle)) {
        lm.emissive.setHex(0xff2b2b);
        lm.emissiveIntensity = 2.4;
      } else {
        lm.emissive.setHex(0xff2b2b);
        lm.emissiveIntensity = 0.08;
      }
    }

    // Timing tower beacon pulse
    this.timingBeacon.rotation.y += dt * 1.4;

    // 4. Kahvehane chimney smoke & Kestane cart steam puffs
    for (const puff of this.smokePuffs) {
      puff.phase = (puff.phase + dt * puff.speed) % 1;
      const t = puff.phase;
      puff.mesh.position.set(
        puff.origin.x + puff.driftX * t * 1.4 + Math.sin(time * 1.2 + t * 4) * 0.22,
        puff.origin.y + puff.maxRise * t,
        puff.origin.z + puff.driftZ * t
      );
      const s = puff.baseScale * (0.45 + t * 1.35);
      puff.mesh.scale.setScalar(s);
    }

    // 5. Fluttering banners in winter breeze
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
  }
}
