import * as THREE from 'three';
import { POND_POSITION, type Vec3 } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export type InteractableKind = 'scooter' | 'bench' | 'firepit' | 'refill' | 'shop' | 'tree';

export interface PlazaInteractable {
  id: string;
  kind: InteractableKind;
  label: string;
  position: Vec3;
  itemId?: string;
}

export interface ScooterRecord {
  id: string;
  group: THREE.Group;
  position: Vec3;
  rotationY: number;
  homePosition: Vec3;
  homeRotationY: number;
  mounted: boolean;
  hasLed: boolean;
  ledMat: THREE.MeshStandardMaterial | null;
}

export interface MountScooterResult {
  mounted: boolean;
  id: string | null;
  hasLed: boolean;
}

interface BenchRecord {
  id: string;
  position: Vec3;
  rotationY: number;
  seatPosition: Vec3;
}

export interface WorldAnchor {
  id: string;
  label: string;
  position: THREE.Vector3;
  kind: string;
}

interface FirePitSeatRecord {
  position: Vec3;
  rotationY: number;
}

interface FirePitRecord {
  id: string;
  position: Vec3;
  light: THREE.PointLight;
  flames: THREE.Mesh[];
  embers: { mesh: THREE.Mesh; baseOffset: THREE.Vector3; phase: number; speed: number }[];
  warmRing: THREE.Mesh;
  warmRingMat: THREE.MeshBasicMaterial;
  warmBurstTimer: number;
  warmBurstDuration: number;
  seats: FirePitSeatRecord[];
  nextSeatIndex: number;
}

interface SteamPuff {
  sprite: THREE.Sprite;
  mat: THREE.SpriteMaterial;
  origin: THREE.Vector3;
  phase: number;
  speed: number;
  driftX: number;
  baseScale: number;
}

interface CoalGlowRef {
  mat: THREE.MeshStandardMaterial;
  baseIntensity: number;
  phase: number;
}

export class PlazaInteractiveProps {
  private readonly scene: THREE.Scene;
  private readonly collision: SpatialCollision;
  private readonly root = new THREE.Group();

  private scooters: ScooterRecord[] = [];
  private benches: BenchRecord[] = [];
  private firePits: FirePitRecord[] = [];
  private stalls: PlazaInteractable[] = [];
  private treeBaubles: THREE.MeshStandardMaterial[] = [];
  private treeStarMat: THREE.MeshStandardMaterial | null = null;
  private treeStarMesh: THREE.Object3D | null = null;
  private treeStarHaloMat: THREE.SpriteMaterial | null = null;
  private lanternHalos: { mat: THREE.SpriteMaterial; baseOpacity: number; phase: number }[] = [];
  private steamPuffs: SteamPuff[] = [];
  private coalGlows: CoalGlowRef[] = [];
  private customTextures: THREE.Texture[] = [];
  private treePosition: Vec3 = { x: -13.5, y: 0, z: -5.0 };
  private worldAnchors: WorldAnchor[] = [];
  private glowTex: THREE.CanvasTexture;
  private steamTex: THREE.CanvasTexture;

  constructor(scene: THREE.Scene, collision: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.scene.add(this.root);

    this.glowTex = this.createSoftGlowTexture();
    this.steamTex = this.createSteamPuffTexture();

    this.buildGrandChristmasTree();
    this.buildPlazaBenches();
    this.buildFirePits();
    this.buildElectricScooters();
    this.buildVendorStalls();
    this.buildWorldAnchors();
  }

  private trackTex<T extends THREE.Texture>(tex: T): T {
    this.customTextures.push(tex);
    return tex;
  }

  private createSoftGlowTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 2, c, c, c);
    g.addColorStop(0.0, 'rgba(255, 245, 218, 0.92)');
    g.addColorStop(0.28, 'rgba(232, 184, 106, 0.45)');
    g.addColorStop(0.62, 'rgba(212, 162, 89, 0.12)');
    g.addColorStop(1.0, 'rgba(212, 162, 89, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createSteamPuffTexture(): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const c = size * 0.5;
    const g = ctx.createRadialGradient(c, c, 4, c, c, c);
    g.addColorStop(0.0, 'rgba(244, 239, 230, 0.55)');
    g.addColorStop(0.42, 'rgba(244, 239, 230, 0.24)');
    g.addColorStop(0.75, 'rgba(244, 239, 230, 0.07)');
    g.addColorStop(1.0, 'rgba(244, 239, 230, 0.0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createGripTapeTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 256;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#14171C';
    ctx.fillRect(0, 0, 128, 256);
    // Subtle mineral grit speckles
    for (let i = 0; i < 1600; i++) {
      const gx = (i * 73) % 128;
      const gy = (i * 197 + Math.floor(i / 128) * 29) % 256;
      const b = 32 + ((i * 37) % 34);
      ctx.fillStyle = `rgb(${b},${b + 2},${b + 5})`;
      ctx.fillRect(gx, gy, 2, 2);
    }
    // Fine brass inlay pinstripe border
    ctx.strokeStyle = '#D4A259';
    ctx.lineWidth = 4;
    ctx.strokeRect(10, 12, 108, 232);
    // Subtle chevron traction bars
    ctx.fillStyle = 'rgba(244,239,230,0.09)';
    for (let y = 34; y < 224; y += 22) {
      ctx.fillRect(22, y, 84, 5);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createDisplayLedTexture(): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 96;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#14171C';
    ctx.fillRect(0, 0, 128, 96);
    ctx.strokeStyle = '#D4A259';
    ctx.lineWidth = 5;
    ctx.strokeRect(6, 6, 116, 84);
    ctx.fillStyle = '#F4EFE6';
    ctx.font = 'bold 42px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('18', 56, 56);
    ctx.fillStyle = '#D4A259';
    ctx.font = 'bold 16px monospace';
    ctx.fillText('KM', 96, 54);
    // Battery indicator segments
    for (let i = 0; i < 4; i++) {
      ctx.fillStyle = i < 3 ? '#3E8E6E' : '#2D5447';
      ctx.fillRect(22 + i * 22, 68, 17, 10);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return this.trackTex(tex);
  }

  private createScallopedPineCone(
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
      if (Math.hypot(vx, vz) < 0.001) continue;
      const t = Math.max(0, Math.min(1, (halfH - vy) / height));
      const ang = Math.atan2(vz, vx);
      const lobe = Math.sin(ang * Math.floor(radialSegs * 0.5));
      const flare = 1 + t * t * (0.1 + lobe * scallopAmp);
      const droop = -t * t * droopAmp * (0.55 + 0.45 * Math.max(0, lobe));
      pos.setXYZ(i, vx * flare, vy + droop, vz * flare);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
    return geo;
  }

  private createBeveledSlatGeometry(width: number, height: number, depth: number): THREE.BufferGeometry {
    const hw = depth * 0.5;
    const hh = height * 0.5;
    const r = Math.min(0.014, height * 0.28, depth * 0.16);
    const shape = new THREE.Shape();
    shape.moveTo(-hw + r, -hh);
    shape.lineTo(hw - r, -hh);
    shape.quadraticCurveTo(hw, -hh, hw, -hh + r);
    shape.lineTo(hw, hh - r);
    shape.quadraticCurveTo(hw, hh, hw - r, hh);
    shape.lineTo(-hw + r, hh);
    shape.quadraticCurveTo(-hw, hh, -hw, hh - r);
    shape.lineTo(-hw, -hh + r);
    shape.quadraticCurveTo(-hw, -hh, -hw + r, -hh);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: width,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 3,
    });
    // Align extruded length along X axis centered at origin
    geo.translate(0, 0, -width * 0.5);
    geo.rotateY(Math.PI / 2);
    return geo;
  }

  private createFivePointStarGeometry(outerR: number, innerR: number, depth: number): THREE.BufferGeometry {
    const shape = new THREE.Shape();
    const pts = 5;
    for (let i = 0; i < pts * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const ang = (i / (pts * 2)) * Math.PI * 2 + Math.PI / 2;
      const x = Math.cos(ang) * r;
      const y = Math.sin(ang) * r;
      if (i === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      bevelEnabled: true,
      bevelThickness: depth * 0.55,
      bevelSize: outerR * 0.06,
      bevelSegments: 2,
    });
    geo.translate(0, 0, -depth * 0.5);
    return geo;
  }

  private createScallopedAwningValance(width: number, drop: number, scallops: number): THREE.BufferGeometry {
    const hw = width * 0.5;
    const step = width / scallops;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, drop * 0.5);
    shape.lineTo(hw, drop * 0.5);
    shape.lineTo(hw, 0);
    for (let i = scallops - 1; i >= 0; i--) {
      const xMid = -hw + (i + 0.5) * step;
      const xLeft = -hw + i * step;
      shape.quadraticCurveTo(xMid, -drop * 0.85, xLeft, 0);
    }
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.045,
      bevelEnabled: false,
      curveSegments: 6,
    });
    geo.translate(0, 0, -0.0225);
    // Normalize UVs across width so tent_stripe texture stripes cleanly along the valance
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, (pos.getX(i) + hw) / width, (pos.getY(i) + drop * 0.5) / (drop * 1.4));
    }
    uv.needsUpdate = true;
    return geo;
  }

  private createRibbonedGiftBox(
    w: number,
    h: number,
    d: number,
    boxMat: THREE.Material,
    ribbonMat: THREE.Material
  ): THREE.Group {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h * 0.78, d), boxMat);
    body.position.y = h * 0.39;
    body.castShadow = true;
    body.receiveShadow = true;
    g.add(body);

    const lid = new THREE.Mesh(new THREE.BoxGeometry(w * 1.07, h * 0.26, d * 1.07), boxMat);
    lid.position.y = h * 0.87;
    lid.castShadow = true;
    lid.receiveShadow = true;
    g.add(lid);

    const rw = Math.max(0.05, Math.min(w, d) * 0.14);
    const rX = new THREE.Mesh(new THREE.BoxGeometry(w * 1.09, h + 0.02, rw), ribbonMat);
    rX.position.y = h * 0.5;
    const rZ = new THREE.Mesh(new THREE.BoxGeometry(rw, h + 0.02, d * 1.09), ribbonMat);
    rZ.position.y = h * 0.5;
    g.add(rX, rZ);

    // Sculpted double-loop bow on top
    const loopR = Math.max(0.045, Math.min(w, d) * 0.14);
    const loopGeo = new THREE.TorusGeometry(loopR, loopR * 0.28, 6, 12);
    for (let i = 0; i < 4; i++) {
      const loop = new THREE.Mesh(loopGeo, ribbonMat);
      const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
      loop.position.set(Math.cos(ang) * loopR * 0.72, h + loopR * 0.55, Math.sin(ang) * loopR * 0.72);
      loop.rotation.y = -ang;
      loop.rotation.x = 0.55;
      g.add(loop);
    }
    const knot = new THREE.Mesh(new THREE.SphereGeometry(loopR * 0.42, 8, 6), ribbonMat);
    knot.position.y = h + loopR * 0.35;
    g.add(knot);
    return g;
  }

  private freezeStaticSubtree(obj: THREE.Object3D, skip?: Set<THREE.Object3D>): void {
    obj.updateMatrixWorld(true);
    obj.traverse((node) => {
      if (skip?.has(node)) return;
      node.matrixAutoUpdate = false;
    });
  }

  private buildWorldAnchors(): void {
    this.worldAnchors = [
      {
        id: 'grand_tree',
        label: 'NilfCon Yılbaşı Ağacı',
        position: new THREE.Vector3(this.treePosition.x, 3.2, this.treePosition.z),
        kind: 'tree',
      },
      ...this.benches.map((b) => ({
        id: b.id,
        label: 'Banka Otur',
        position: new THREE.Vector3(b.position.x, 1.35, b.position.z),
        kind: 'bench',
      })),
      ...this.firePits.map((fp, i) => ({
        id: fp.id,
        label: `Ateş Başı ${i + 1}`,
        position: new THREE.Vector3(fp.position.x, 1.85, fp.position.z),
        kind: 'firepit',
      })),
      ...this.stalls.map((st) => ({
        id: st.id,
        label:
          st.id === 'stall_cekirdek'
            ? 'Çekirdekçi'
            : st.id === 'stall_salep'
              ? 'Kestane & Salep'
              : 'NilfCon Ekipman & Hediye',
        position: new THREE.Vector3(st.position.x, 2.75, st.position.z),
        kind: st.kind,
      })),
    ];
  }

  public getWorldAnchors(): WorldAnchor[] {
    const anchors: WorldAnchor[] = this.worldAnchors.map((a) => ({
      id: a.id,
      label: a.label,
      position: a.position.clone(),
      kind: a.kind,
    }));

    // Dynamically emit anchors ONLY for unmounted scooters at their LIVE world position
    for (const sc of this.scooters) {
      if (sc.mounted) continue;
      anchors.push({
        id: sc.id,
        label: 'Elektrikli Scootera Bin',
        position: new THREE.Vector3(
          sc.group.position.x,
          sc.group.position.y + 1.3,
          sc.group.position.z
        ),
        kind: 'scooter',
      });
    }

    return anchors;
  }

  private buildGrandChristmasTree(): void {
    const pos = this.treePosition;
    const tree = new THREE.Group();
    tree.position.set(pos.x, pos.y, pos.z);

    const snowMat = PBRTextureFactory.createMaterial('snow', 2, 2);
    const barkMat = PBRTextureFactory.createMaterial('bark', 1, 2);
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.24 });
    const stoneMat = PBRTextureFactory.createMaterial('stone_wall', 3, 1);

    // Circular raised stone planter bed with beveled coping rim & antique brass band
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.08, 3.35, 0.52, 28), stoneMat);
    plinth.position.y = 0.26;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    const coping = new THREE.Mesh(new THREE.CylinderGeometry(3.24, 3.24, 0.12, 28), stoneMat);
    coping.position.y = 0.54;
    coping.castShadow = true;
    coping.receiveShadow = true;
    const brassBand = new THREE.Mesh(new THREE.TorusGeometry(3.245, 0.032, 8, 36), brassMat);
    brassBand.rotation.x = Math.PI / 2;
    brassBand.position.y = 0.54;
    const snowCap = new THREE.Mesh(new THREE.CylinderGeometry(2.96, 3.06, 0.16, 28), snowMat);
    snowCap.position.y = 0.62;
    snowCap.receiveShadow = true;
    tree.add(plinth, coping, brassBand, snowCap);

    // Flared pine trunk
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.68, 2.0, 12), barkMat);
    trunk.position.y = 1.45;
    trunk.castShadow = true;
    tree.add(trunk);

    // Lush 6-tier sculpted scalloped pine boughs with snow-draped rim fringes
    const pineMat = new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.86, metalness: 0.02 });
    const pineDarkMat = new THREE.MeshStandardMaterial({ color: '#1B3B30', roughness: 0.9, metalness: 0.02 });
    const tiers = [
      { y: 2.35, r: 3.3, h: 2.45 },
      { y: 3.65, r: 2.82, h: 2.25 },
      { y: 4.88, r: 2.32, h: 2.05 },
      { y: 6.02, r: 1.84, h: 1.85 },
      { y: 7.08, r: 1.35, h: 1.65 },
      { y: 8.05, r: 0.86, h: 1.45 },
    ];

    const ornamentSpots: { pos: THREE.Vector3; scale: number; col: THREE.Color }[] = [];
    const ornamentPalette = [
      new THREE.Color('#C24136'), // Festival Vermilion
      new THREE.Color('#D4A259'), // Antique Gold
      new THREE.Color('#2D5447'), // Deep Emerald
      new THREE.Color('#F4EFE6'), // Warm Ivory Pearl
      new THREE.Color('#C24136'),
      new THREE.Color('#D4A259'),
    ];
    const fairyPositions: THREE.Vector3[] = [];

    tiers.forEach((t, idx) => {
      const segs = Math.max(12, 20 - idx);
      const coneGeo = this.createScallopedPineCone(t.r, t.h, segs, 3, 0.13, 0.22);
      const cone = new THREE.Mesh(coneGeo, idx % 2 === 0 ? pineMat : pineDarkMat);
      cone.position.y = t.y;
      cone.rotation.y = idx * 0.42;
      cone.castShadow = true;
      cone.receiveShadow = true;
      tree.add(cone);

      // Soft scalloped snow drape crowning each bough tier
      const snowGeo = this.createScallopedPineCone(t.r * 0.94, t.h * 0.36, segs, 2, 0.12, 0.14);
      const snowDrape = new THREE.Mesh(snowGeo, snowMat);
      snowDrape.position.y = t.y + t.h * 0.34;
      snowDrape.rotation.y = idx * 0.42;
      snowDrape.receiveShadow = true;
      tree.add(snowDrape);

      // Gather glossy ornament positions around each tier outer skirt
      const count = 24 - idx * 2;
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + idx * 0.55;
        const rowShift = b % 2 === 0 ? 0.16 : -0.02;
        const br = t.r * (0.91 - rowShift * 0.5);
        const by = t.y - t.h * 0.38 + rowShift + ((b * 37) % 10) * 0.012;
        ornamentSpots.push({
          pos: new THREE.Vector3(Math.cos(ang) * br, by, Math.sin(ang) * br),
          scale: 0.9 + (idx === 0 ? 0.2 : 0) - idx * 0.045,
          col: ornamentPalette[(b + idx) % ornamentPalette.length],
        });
      }
    });

    // Continuous spiralling golden tinsel garland sweeping all 6 tiers
    const spiralPts: THREE.Vector3[] = [];
    const turns = 5.5;
    const totalPts = 96;
    for (let i = 0; i <= totalPts; i++) {
      const u = i / totalPts;
      const ang = u * turns * Math.PI * 2;
      const y = 1.48 + u * 6.95;
      const baseR = 3.12 * (1 - u * 0.78);
      const drapeWave = Math.sin(u * turns * 6 * Math.PI) * 0.09;
      spiralPts.push(new THREE.Vector3(Math.cos(ang) * (baseR + 0.06), y - Math.abs(drapeWave), Math.sin(ang) * (baseR + 0.06)));
      if (i % 1 === 0 && i > 0 && i < totalPts) {
        fairyPositions.push(new THREE.Vector3(Math.cos(ang) * (baseR + 0.14), y + 0.04 - Math.abs(drapeWave), Math.sin(ang) * (baseR + 0.14)));
      }
    }
    const garlandCurve = new THREE.CatmullRomCurve3(spiralPts);
    const garlandMesh = new THREE.Mesh(new THREE.TubeGeometry(garlandCurve, 130, 0.052, 7, false), brassMat);
    tree.add(garlandMesh);

    // Instanced glossy red/gold/emerald ornaments (1 draw call for 100+ ornaments!)
    const ornamentGeo = new THREE.SphereGeometry(0.135, 12, 10);
    const ornamentMat = new THREE.MeshStandardMaterial({
      color: '#FFFFFF',
      roughness: 0.18,
      metalness: 0.72,
    });
    const ornamentInst = new THREE.InstancedMesh(ornamentGeo, ornamentMat, ornamentSpots.length);
    const dummy = new THREE.Object3D();
    ornamentSpots.forEach((o, i) => {
      dummy.position.copy(o.pos);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(o.scale);
      dummy.updateMatrix();
      ornamentInst.setMatrixAt(i, dummy.matrix);
      ornamentInst.setColorAt(i, o.col);
    });
    ornamentInst.instanceMatrix.needsUpdate = true;
    if (ornamentInst.instanceColor) ornamentInst.instanceColor.needsUpdate = true;
    tree.add(ornamentInst);

    // Instanced warm twinkling fairy bulbs tracing the golden garland spiral
    const fairyMatA = new THREE.MeshStandardMaterial({
      color: '#FFF4D2',
      emissive: '#FFBE63',
      emissiveIntensity: 1.4,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    });
    const fairyMatB = new THREE.MeshStandardMaterial({
      color: '#FFE5B4',
      emissive: '#E07A5F',
      emissiveIntensity: 1.1,
      roughness: 0.2,
      metalness: 0.1,
      toneMapped: false,
    });
    this.treeBaubles.push(fairyMatA, fairyMatB);

    const fairyGeo = new THREE.SphereGeometry(0.062, 8, 6);
    const evenFairies = fairyPositions.filter((_, i) => i % 2 === 0);
    const oddFairies = fairyPositions.filter((_, i) => i % 2 === 1);
    const fairyInstA = new THREE.InstancedMesh(fairyGeo, fairyMatA, evenFairies.length);
    const fairyInstB = new THREE.InstancedMesh(fairyGeo, fairyMatB, oddFairies.length);
    evenFairies.forEach((p, i) => {
      dummy.position.copy(p);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      fairyInstA.setMatrixAt(i, dummy.matrix);
    });
    oddFairies.forEach((p, i) => {
      dummy.position.copy(p);
      dummy.scale.setScalar(0.92);
      dummy.updateMatrix();
      fairyInstB.setMatrixAt(i, dummy.matrix);
    });
    fairyInstA.instanceMatrix.needsUpdate = true;
    fairyInstB.instanceMatrix.needsUpdate = true;
    tree.add(fairyInstA, fairyInstB);

    // Radiant 3D multi-point star topper (crossed beveled 5-point stars + golden core + soft halo)
    this.treeStarMat = new THREE.MeshStandardMaterial({
      color: '#FFE082',
      emissive: '#D4A259',
      emissiveIntensity: 1.9,
      roughness: 0.18,
      metalness: 0.85,
      toneMapped: false,
    });
    const starGroup = new THREE.Group();
    starGroup.position.y = 9.22;
    const starGeo = this.createFivePointStarGeometry(0.68, 0.28, 0.14);
    const starA = new THREE.Mesh(starGeo, this.treeStarMat);
    const starB = new THREE.Mesh(starGeo, this.treeStarMat);
    starB.rotation.y = Math.PI / 2;
    starB.scale.setScalar(0.84);
    const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.24, 0), this.treeStarMat);
    starGroup.add(starA, starB, core);
    this.treeStarMesh = starGroup;
    tree.add(starGroup);

    this.treeStarHaloMat = new THREE.SpriteMaterial({
      map: this.glowTex,
      color: '#FFE09A',
      transparent: true,
      opacity: 0.72,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
    const starHalo = new THREE.Sprite(this.treeStarHaloMat);
    starHalo.scale.set(2.8, 2.8, 1);
    starHalo.position.set(0, 9.22, 0);
    tree.add(starHalo);

    // Subtle warm tree halo light
    const treeLight = new THREE.PointLight('#FFC966', 3.5, 18, 1.6);
    treeLight.position.set(0, 5.2, 0);
    tree.add(treeLight);

    // Detailed ribbon-wrapped gift boxes with lids & sculpted bows piled around base
    const giftDefs = [
      { x: 1.62, z: 1.24, w: 0.74, h: 0.62, d: 0.7, col: '#C24136', rib: '#D4A259' },
      { x: -1.48, z: 1.32, w: 0.68, h: 0.56, d: 0.64, col: '#2D5447', rib: '#F4EFE6' },
      { x: 1.84, z: -0.92, w: 0.6, h: 0.5, d: 0.56, col: '#D4A259', rib: '#C24136' },
      { x: -1.62, z: -1.04, w: 0.82, h: 0.68, d: 0.78, col: '#1C2128', rib: '#D4A259' },
      { x: 0.22, z: 2.02, w: 0.58, h: 0.48, d: 0.58, col: '#F4EFE6', rib: '#C24136' },
      { x: -0.22, z: -1.94, w: 0.64, h: 0.54, d: 0.6, col: '#C24136', rib: '#F4EFE6' },
      { x: 2.15, z: 0.2, w: 0.48, h: 0.42, d: 0.48, col: '#2D5447', rib: '#D4A259' },
      { x: -2.06, z: 0.22, w: 0.52, h: 0.46, d: 0.52, col: '#D4A259', rib: '#1C2128' },
    ];
    const boxMatCache = new Map<string, THREE.MeshStandardMaterial>();
    const getGiftMat = (hex: string, isRibbon: boolean): THREE.MeshStandardMaterial => {
      const key = `${hex}_${isRibbon ? 1 : 0}`;
      let m = boxMatCache.get(key);
      if (!m) {
        m = new THREE.MeshStandardMaterial({
          color: hex,
          roughness: isRibbon ? 0.28 : 0.48,
          metalness: isRibbon ? 0.58 : 0.05,
        });
        boxMatCache.set(key, m);
      }
      return m;
    };
    for (const gd of giftDefs) {
      const gift = this.createRibbonedGiftBox(
        gd.w,
        gd.h,
        gd.d,
        getGiftMat(gd.col, false),
        getGiftMat(gd.rib, true)
      );
      gift.position.set(gd.x, 0.7, gd.z);
      gift.rotation.y = Math.atan2(gd.x, gd.z) + 0.42;
      tree.add(gift);
    }

    this.freezeStaticSubtree(tree, new Set<THREE.Object3D>([starGroup]));
    this.root.add(tree);
    this.collision.addCircle({
      id: 'prop_grand_tree',
      x: pos.x,
      z: pos.z,
      radius: 3.35,
    });
  }

  private buildPlazaBenches(): void {
    const woodMat = PBRTextureFactory.createMaterial('wood_plank', 2, 1);
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.44, metalness: 0.78 });
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.24 });
    const snowMat = PBRTextureFactory.createMaterial('snow', 1, 1);

    // Shared beveled timber slat geometries (4 seat slats, 3 backrest slats)
    const seatSlatGeo = this.createBeveledSlatGeometry(2.08, 0.056, 0.115);
    const backSlatGeo = this.createBeveledSlatGeometry(2.08, 0.098, 0.046);
    const footPadGeo = new THREE.CylinderGeometry(0.052, 0.068, 0.03, 8);
    const centerStrapGeo = new THREE.BoxGeometry(0.032, 0.025, 0.52);

    // Curved wrought-iron scrollwork side frame curves (shared across all 8 benches!)
    const frontLegCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, 0.28),
      new THREE.Vector3(0, 0.12, 0.23),
      new THREE.Vector3(0, 0.31, 0.22),
      new THREE.Vector3(0, 0.45, 0.25),
      new THREE.Vector3(0, 0.62, 0.22),
      new THREE.Vector3(0, 0.66, 0.14),
    ]);
    const backSpineCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.02, -0.32),
      new THREE.Vector3(0, 0.16, -0.24),
      new THREE.Vector3(0, 0.42, -0.24),
      new THREE.Vector3(0, 0.68, -0.29),
      new THREE.Vector3(0, 0.94, -0.36),
      new THREE.Vector3(0, 0.98, -0.42),
    ]);
    const armCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.66, 0.20),
      new THREE.Vector3(0, 0.675, 0.06),
      new THREE.Vector3(0, 0.655, -0.14),
      new THREE.Vector3(0, 0.63, -0.27),
    ]);
    const seatRailCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.425, 0.25),
      new THREE.Vector3(0, 0.42, 0.0),
      new THREE.Vector3(0, 0.425, -0.25),
    ]);
    const underScrollCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.18, 0.21),
      new THREE.Vector3(0, 0.31, 0.11),
      new THREE.Vector3(0, 0.24, -0.02),
      new THREE.Vector3(0, 0.33, -0.14),
      new THREE.Vector3(0, 0.18, -0.22),
    ]);
    const armScrollCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0.46, 0.16),
      new THREE.Vector3(0, 0.56, 0.17),
      new THREE.Vector3(0, 0.63, 0.11),
      new THREE.Vector3(0, 0.56, 0.04),
      new THREE.Vector3(0, 0.51, 0.08),
    ]);

    const frontLegGeo = new THREE.TubeGeometry(frontLegCurve, 14, 0.024, 6, false);
    const backSpineGeo = new THREE.TubeGeometry(backSpineCurve, 16, 0.025, 6, false);
    const armGeo = new THREE.TubeGeometry(armCurve, 12, 0.024, 6, false);
    const seatRailGeo = new THREE.TubeGeometry(seatRailCurve, 8, 0.022, 6, false);
    const underScrollGeo = new THREE.TubeGeometry(underScrollCurve, 14, 0.015, 5, false);
    const armScrollGeo = new THREE.TubeGeometry(armScrollCurve, 12, 0.014, 5, false);

    // Pillowed snow cushion geometry for armrests & backrest crest
    const armSnowGeo = new THREE.CapsuleGeometry(0.036, 0.34, 5, 8);
    armSnowGeo.rotateX(Math.PI / 2);
    const backSnowGeo = new THREE.CapsuleGeometry(0.032, 1.82, 5, 10);
    backSnowGeo.rotateZ(Math.PI / 2);

    // Shared brass rivet InstancedMesh across all 8 benches
    const rivetPositions: THREE.Vector3[] = [];
    const seatZs = [-0.195, -0.065, 0.065, 0.195];
    const backSpecs = [
      { y: 0.625, z: -0.275 },
      { y: 0.765, z: -0.305 },
      { y: 0.905, z: -0.335 },
    ];

    // 8 benches arranged neatly around the pond promenade (radius 13.8m) avoiding all walkways & firepits
    const ringRadius = 13.8;
    const angles = [0.46, 1.34, 2.16, 2.68, -0.46, -1.36, -2.16, -2.68];

    angles.forEach((ang, idx) => {
      const x = POND_POSITION.x + Math.sin(ang) * ringRadius;
      const z = POND_POSITION.z + Math.cos(ang) * ringRadius;
      // Face cleanly inward toward the pond
      const rotY = Math.atan2(POND_POSITION.x - x, POND_POSITION.z - z);

      const bench = new THREE.Group();
      bench.position.set(x, 0, z);
      bench.rotation.y = rotY;
      bench.updateMatrix();

      // 4 beveled seat slats centered EXACTLY on local z=0, top surface at y=0.48
      for (const pz of seatZs) {
        const plank = new THREE.Mesh(seatSlatGeo, woodMat);
        // bevelSize 0.008 -> half height with bevel = 0.028 + 0.008 = 0.036; top = 0.444 + 0.036 = 0.48
        plank.position.set(0, 0.444, pz);
        plank.castShadow = true;
        plank.receiveShadow = true;
        bench.add(plank);
        for (const lx of [-0.9, 0, 0.9]) {
          rivetPositions.push(
            new THREE.Vector3(lx, 0.481, pz).applyMatrix4(bench.matrix)
          );
        }
      }

      // 3 reclined beveled backrest slats
      for (const bs of backSpecs) {
        const back = new THREE.Mesh(backSlatGeo, woodMat);
        back.position.set(0, bs.y, bs.z);
        back.rotation.x = -0.21;
        back.castShadow = true;
        back.receiveShadow = true;
        bench.add(back);
        for (const lx of [-0.9, 0.9]) {
          rivetPositions.push(
            new THREE.Vector3(lx, bs.y, bs.z + 0.034).applyMatrix4(bench.matrix)
          );
        }
      }

      // Center wrought-iron stiffening strap under seat slats
      const centerStrap = new THREE.Mesh(centerStrapGeo, ironMat);
      centerStrap.position.set(0, 0.415, 0);
      bench.add(centerStrap);

      // Curved wrought-iron scrollwork side frames & soft snow armrest cushions
      for (const lx of [-0.9, 0.9]) {
        const frame = new THREE.Group();
        frame.position.x = lx;

        const fl = new THREE.Mesh(frontLegGeo, ironMat);
        fl.castShadow = true;
        const bs = new THREE.Mesh(backSpineGeo, ironMat);
        bs.castShadow = true;
        const arm = new THREE.Mesh(armGeo, ironMat);
        const rail = new THREE.Mesh(seatRailGeo, ironMat);
        const us = new THREE.Mesh(underScrollGeo, ironMat);
        const as = new THREE.Mesh(armScrollGeo, ironMat);

        const fpFront = new THREE.Mesh(footPadGeo, ironMat);
        fpFront.position.set(0, 0.015, 0.28);
        const fpBack = new THREE.Mesh(footPadGeo, ironMat);
        fpBack.position.set(0, 0.015, -0.32);

        const armSnow = new THREE.Mesh(armSnowGeo, snowMat);
        armSnow.position.set(0, 0.692, -0.02);
        armSnow.scale.set(1.0, 0.62, 1.0);

        frame.add(fl, bs, arm, rail, us, as, fpFront, fpBack, armSnow);
        bench.add(frame);
      }

      // Soft rounded snow drift resting along top backrest edge
      const backSnow = new THREE.Mesh(backSnowGeo, snowMat);
      backSnow.position.set(0, 0.972, -0.352);
      backSnow.scale.set(1, 0.68, 0.9);
      bench.add(backSnow);

      this.freezeStaticSubtree(bench);
      this.root.add(bench);
      // Low jumpable bench surface (no invisible tall border!)
      this.collision.addCircle({
        id: `prop_bench_${idx}`,
        x,
        z,
        radius: 0.72,
        maxY: 0.52,
        walkable: true,
      });

      // Exact wooden seat plank centerline (y = 0.48, ZERO forward offset into the air!)
      this.benches.push({
        id: `bench_${idx}`,
        position: { x, y: 0, z },
        rotationY: rotY,
        seatPosition: {
          x,
          y: 0.48,
          z,
        },
      });
    });

    // Single InstancedMesh for all bench brass rivets (1 draw call!)
    if (rivetPositions.length > 0) {
      const rivetGeo = new THREE.SphereGeometry(0.014, 6, 5);
      const rivetInst = new THREE.InstancedMesh(rivetGeo, brassMat, rivetPositions.length);
      const dummy = new THREE.Object3D();
      rivetPositions.forEach((p, i) => {
        dummy.position.copy(p);
        dummy.scale.set(1, 0.55, 1);
        dummy.updateMatrix();
        rivetInst.setMatrixAt(i, dummy.matrix);
      });
      rivetInst.instanceMatrix.needsUpdate = true;
      rivetInst.matrixAutoUpdate = false;
      rivetInst.updateMatrix();
      this.root.add(rivetInst);
    }
  }

  private buildFirePits(): void {
    const stoneMat = PBRTextureFactory.createMaterial('stone_wall', 2, 1);
    const logMat = PBRTextureFactory.createMaterial('bark', 1, 1);
    const stoolWoodMat = PBRTextureFactory.createMaterial('wood_dark', 1, 1);

    const locations: Vec3[] = [
      { x: 19.5, y: 0, z: 17.5 },
      { x: -12.0, y: 0, z: 29.0 },
    ];

    locations.forEach((loc, idx) => {
      const pit = new THREE.Group();
      pit.position.set(loc.x, loc.y, loc.z);

      // Stone ring rim
      const base = new THREE.Mesh(new THREE.CylinderGeometry(1.18, 1.32, 0.38, 16), stoneMat);
      base.position.y = 0.19;
      base.castShadow = true;
      base.receiveShadow = true;
      pit.add(base);

      // Dark glowing ember bed
      const ash = new THREE.Mesh(
        new THREE.CylinderGeometry(0.86, 0.86, 0.08, 14),
        new THREE.MeshStandardMaterial({
          color: '#2A1812',
          emissive: '#FF5722',
          emissiveIntensity: 0.65,
          roughness: 0.95,
        })
      );
      ash.position.y = 0.38;
      pit.add(ash);

      // Crossed firewood logs
      for (let l = 0; l < 4; l++) {
        const log = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 0.92, 8), logMat);
        const ang = (l / 4) * Math.PI * 2 + 0.3;
        log.position.set(Math.cos(ang) * 0.18, 0.52, Math.sin(ang) * 0.18);
        log.rotation.z = Math.cos(ang) * 0.55;
        log.rotation.x = Math.sin(ang) * 0.55;
        pit.add(log);
      }

      // Layered animated flame cones
      const flames: THREE.Mesh[] = [];
      const flameSpecs = [
        { r: 0.42, h: 0.95, col: '#FF5E1A', y: 0.82 },
        { r: 0.28, h: 0.78, col: '#FF9E2C', y: 0.88 },
        { r: 0.17, h: 0.56, col: '#FFE066', y: 0.86 },
      ];
      for (const spec of flameSpecs) {
        const fm = new THREE.Mesh(
          new THREE.ConeGeometry(spec.r, spec.h, 8),
          new THREE.MeshBasicMaterial({
            color: spec.col,
            transparent: true,
            opacity: 0.9,
          })
        );
        fm.position.y = spec.y;
        pit.add(fm);
        flames.push(fm);
      }

      // Warm flickering fire PointLight
      const light = new THREE.PointLight('#FF8F3D', 5.2, 16, 1.8);
      light.position.set(0, 1.65, 0);
      pit.add(light);

      // Rising ember specks
      const emberGeo = new THREE.OctahedronGeometry(0.036);
      const emberMat = new THREE.MeshBasicMaterial({ color: '#FFC966' });
      const embers: FirePitRecord['embers'] = [];
      for (let e = 0; e < 8; e++) {
        const em = new THREE.Mesh(emberGeo, emberMat);
        const ang = Math.random() * Math.PI * 2;
        const dist = Math.random() * 0.45;
        const baseOffset = new THREE.Vector3(Math.cos(ang) * dist, 0.9, Math.sin(ang) * dist);
        em.position.copy(baseOffset);
        pit.add(em);
        embers.push({
          mesh: em,
          baseOffset,
          phase: Math.random() * Math.PI * 2,
          speed: 0.65 + Math.random() * 0.6,
        });
      }

      // 3 cozy wooden fireside sitting stools placed around each firepit facing inward
      const stoolRadius = 2.28;
      const seatColors = ['#C24136', '#2D5447', '#D4A259'];
      const brassBandMat = PBRTextureFactory.createMaterial('brass', 1, 1, {
        metalness: 0.78,
        roughness: 0.32,
      });
      const seats: FirePitSeatRecord[] = [];
      for (let s = 0; s < 3; s++) {
        const ang = Math.PI * 0.18 + (s / 3) * Math.PI * 2;
        const sx = Math.cos(ang) * stoolRadius;
        const sz = Math.sin(ang) * stoolRadius;
        const worldX = loc.x + sx;
        const worldZ = loc.z + sz;
        const seatRotY = Math.atan2(loc.x - worldX, loc.z - worldZ);

        const stoolGroup = new THREE.Group();
        stoolGroup.position.set(sx, 0, sz);
        stoolGroup.rotation.y = Math.atan2(-sx, -sz);

        const stump = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.35, 0.38, 12), logMat);
        stump.position.y = 0.19;
        stump.castShadow = true;
        stump.receiveShadow = true;

        const brassBand = new THREE.Mesh(new THREE.TorusGeometry(0.335, 0.014, 8, 18), brassBandMat);
        brassBand.rotation.x = Math.PI / 2;
        brassBand.position.y = 0.28;

        const woodCap = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.34, 0.06, 14), stoolWoodMat);
        woodCap.position.y = 0.41;
        woodCap.castShadow = true;
        woodCap.receiveShadow = true;

        const cushionMat = new THREE.MeshStandardMaterial({
          color: seatColors[s % seatColors.length],
          roughness: 0.88,
          metalness: 0.02,
        });
        const cushion = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.325, 0.04, 14), cushionMat);
        cushion.position.y = 0.46;
        cushion.castShadow = true;
        cushion.receiveShadow = true;

        stoolGroup.add(stump, brassBand, woodCap, cushion);
        pit.add(stoolGroup);

        this.collision.addCircle({
          id: `prop_firepit_${idx}_stool_${s}`,
          x: worldX,
          z: worldZ,
          radius: 0.36,
          maxY: 0.5,
          walkable: true,
        });

        seats.push({
          position: { x: worldX, y: 0.48, z: worldZ },
          rotationY: seatRotY,
        });
      }

      // Expanding warm pulse ring shown during triggerFireWarmBurst()
      const warmRingMat = new THREE.MeshBasicMaterial({
        color: '#FFB84D',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const warmRingGeo = new THREE.RingGeometry(1.15, 1.48, 32);
      warmRingGeo.rotateX(-Math.PI / 2);
      const warmRing = new THREE.Mesh(warmRingGeo, warmRingMat);
      warmRing.position.y = 0.09;
      warmRing.visible = false;
      pit.add(warmRing);

      this.root.add(pit);
      // Low climbable stone firepit rim
      this.collision.addCircle({
        id: `prop_firepit_${idx}`,
        x: loc.x,
        z: loc.z,
        radius: 1.22,
        maxY: 0.55,
        walkable: true,
      });

      this.firePits.push({
        id: `firepit_${idx}`,
        position: loc,
        light,
        flames,
        embers,
        warmRing,
        warmRingMat,
        warmBurstTimer: 0,
        warmBurstDuration: 1.35,
        seats,
        nextSeatIndex: 0,
      });
    });
  }

  public triggerFireWarmBurst(id: string): void {
    const fp = this.firePits.find((p) => p.id === id) ?? this.firePits[0];
    if (!fp) return;
    fp.warmBurstTimer = fp.warmBurstDuration;
    fp.warmRing.visible = true;
    fp.warmRing.scale.setScalar(1);
    fp.warmRingMat.opacity = 0.65;
  }

  private buildElectricScooters(): void {
    const bodyColors = ['#2D5447', '#C24136', '#D4A259', '#2D5447', '#1C2128', '#C24136'];
    const placements: { x: number; z: number; rotY: number }[] = [
      // West-south main walkway entrance rack
      { x: -6.0, z: 32.5, rotY: 0.16 },
      { x: -4.7, z: 32.5, rotY: 0.16 },
      { x: -3.4, z: 32.5, rotY: 0.16 },
      // East-south main walkway entrance rack
      { x: 3.4, z: 32.5, rotY: -0.16 },
      { x: 4.7, z: 32.5, rotY: -0.16 },
      { x: 6.0, z: 32.5, rotY: -0.16 },
    ];

    const tireMat = new THREE.MeshStandardMaterial({ color: '#14171C', roughness: 0.9 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.34, metalness: 0.8 });
    const mudguardMat = new THREE.MeshStandardMaterial({
      color: '#1C2128',
      roughness: 0.36,
      metalness: 0.78,
      side: THREE.DoubleSide,
    });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#D4A259', roughness: 0.25, metalness: 0.88 });
    const gripTex = this.createGripTapeTexture();
    const gripTapeMat = new THREE.MeshStandardMaterial({ map: gripTex, roughness: 0.95, metalness: 0.04 });
    const ledTex = this.createDisplayLedTexture();
    const ledScreenMat = new THREE.MeshStandardMaterial({
      map: ledTex,
      emissive: '#D4A259',
      emissiveMap: ledTex,
      emissiveIntensity: 0.85,
      roughness: 0.18,
    });
    const tailLightMat = new THREE.MeshStandardMaterial({
      color: '#C24136',
      emissive: '#C24136',
      emissiveIntensity: 1.0,
      roughness: 0.2,
    });

    // Shared scooter component geometries
    const tireGeo = new THREE.CylinderGeometry(0.145, 0.145, 0.072, 18);
    tireGeo.rotateZ(Math.PI / 2);
    const rimGeo = new THREE.CylinderGeometry(0.095, 0.095, 0.076, 14);
    rimGeo.rotateZ(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.045, 0.045, 0.095, 10);
    hubGeo.rotateZ(Math.PI / 2);
    const mudguardGeo = new THREE.CylinderGeometry(0.168, 0.168, 0.096, 14, 1, true, -Math.PI * 0.45, Math.PI * 0.9);
    mudguardGeo.rotateZ(Math.PI / 2);
    mudguardGeo.rotateX(-Math.PI * 0.5);
    const forkBladeGeo = new THREE.BoxGeometry(0.022, 0.3, 0.036);
    const shockCollarGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.08, 8);
    const deckGeo = new THREE.BoxGeometry(0.32, 0.068, 1.02);
    const gripPadGeo = new THREE.BoxGeometry(0.285, 0.012, 0.94);
    const sideTrimGeo = new THREE.BoxGeometry(0.018, 0.024, 0.96);
    const ledStripGeo = new THREE.BoxGeometry(0.014, 0.016, 0.92);
    const stemGeo = new THREE.CylinderGeometry(0.028, 0.036, 1.04, 12);
    const barGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.62, 10);
    barGeo.rotateZ(Math.PI / 2);
    const gripGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.135, 10);
    gripGeo.rotateZ(Math.PI / 2);
    const displayBodyGeo = new THREE.BoxGeometry(0.15, 0.032, 0.1);
    const displayFaceGeo = new THREE.PlaneGeometry(0.125, 0.082);
    displayFaceGeo.rotateX(-Math.PI / 2);

    placements.forEach((p, idx) => {
      const grp = new THREE.Group();
      const hasLed = idx % 2 === 0;
      const accentMat = new THREE.MeshStandardMaterial({
        color: bodyColors[idx % bodyColors.length],
        roughness: 0.38,
        metalness: 0.28,
      });

      // Deck chassis + detailed textured grip-tape + antique brass side trim strips
      const deck = new THREE.Mesh(deckGeo, accentMat);
      deck.position.set(0, 0.156, -0.02);
      deck.castShadow = true;
      grp.add(deck);

      const gripPad = new THREE.Mesh(gripPadGeo, gripTapeMat);
      gripPad.position.set(0, 0.194, -0.02);
      grp.add(gripPad);

      for (const sx of [-0.162, 0.162]) {
        const trim = new THREE.Mesh(sideTrimGeo, brassMat);
        trim.position.set(sx, 0.154, -0.02);
        grp.add(trim);
      }

      // Glowing deck side-edge LED strips ONLY on selected scooters (idx % 2 === 0)
      let ledMat: THREE.MeshStandardMaterial | null = null;
      if (hasLed) {
        ledMat = new THREE.MeshStandardMaterial({
          color: '#7CF6DF',
          emissive: '#38E8C6',
          emissiveIntensity: 1.2,
          roughness: 0.16,
          toneMapped: false,
        });
        for (const sx of [-0.168, 0.168]) {
          const ledStrip = new THREE.Mesh(ledStripGeo, ledMat);
          ledStrip.position.set(sx, 0.136, -0.02);
          grp.add(ledStrip);
        }
      }

      // Kickstand neatly tucked underneath left side
      const kickstand = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.22, 6), metalMat);
      kickstand.position.set(-0.15, 0.075, -0.18);
      kickstand.rotation.z = 0.35;
      grp.add(kickstand);

      // Front & rear wheels + hubs + curved mudguards
      for (const wz of [-0.46, 0.46]) {
        const wheel = new THREE.Mesh(tireGeo, tireMat);
        wheel.position.set(0, 0.145, wz);
        wheel.castShadow = true;
        const rim = new THREE.Mesh(rimGeo, accentMat);
        rim.position.set(0, 0.145, wz);
        const hub = new THREE.Mesh(hubGeo, brassMat);
        hub.position.set(0, 0.145, wz);
        const guard = new THREE.Mesh(mudguardGeo, mudguardMat);
        guard.position.set(0, 0.145, wz);
        guard.rotation.x = wz > 0 ? -0.32 : 0.25;
        grp.add(wheel, rim, hub, guard);
      }

      // Glowing crimson rear taillight bar mounted on rear mudguard
      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.022, 0.018), tailLightMat);
      tail.position.set(0, 0.23, -0.61);
      grp.add(tail);

      // Front suspension fork (twin blades, shock collars, steering crown clamp)
      for (const fx of [-0.056, 0.056]) {
        const blade = new THREE.Mesh(forkBladeGeo, metalMat);
        blade.position.set(fx, 0.28, 0.44);
        blade.rotation.x = -0.15;
        blade.castShadow = true;
        const shock = new THREE.Mesh(shockCollarGeo, brassMat);
        shock.position.set(fx, 0.245, 0.445);
        shock.rotation.x = -0.15;
        grp.add(blade, shock);
      }
      const crown = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.036, 0.072), metalMat);
      crown.position.set(0, 0.42, 0.42);
      grp.add(crown);

      // Steering stem column + folding latch collar
      const stem = new THREE.Mesh(stemGeo, metalMat);
      stem.position.set(0, 0.72, 0.39);
      stem.rotation.x = -0.14;
      stem.castShadow = true;
      grp.add(stem);

      const latch = new THREE.Mesh(new THREE.CylinderGeometry(0.046, 0.046, 0.075, 10), brassMat);
      latch.position.set(0, 0.52, 0.415);
      latch.rotation.x = -0.14;
      grp.add(latch);

      // Handlebar + ergonomic grips + brake lever
      const bar = new THREE.Mesh(barGeo, metalMat);
      bar.position.set(0, 1.21, 0.32);
      grp.add(bar);
      for (const gx of [-0.265, 0.265]) {
        const grip = new THREE.Mesh(gripGeo, accentMat);
        grip.position.set(gx, 1.21, 0.32);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 6), brassMat);
        cap.position.set(gx + Math.sign(gx) * 0.07, 1.21, 0.32);
        grp.add(grip, cap);
      }
      const brakeLever = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.014, 0.022), brassMat);
      brakeLever.position.set(-0.19, 1.19, 0.365);
      brakeLever.rotation.y = 0.25;
      grp.add(brakeLever);

      // Steering stem LED digital speedometer display console
      const displayGroup = new THREE.Group();
      displayGroup.position.set(0, 1.225, 0.325);
      displayGroup.rotation.x = 0.42;
      const dispBody = new THREE.Mesh(displayBodyGeo, metalMat);
      const dispFace = new THREE.Mesh(displayFaceGeo, ledScreenMat);
      dispFace.position.y = 0.018;
      displayGroup.add(dispBody, dispFace);
      grp.add(displayGroup);

      // Freeze static child transforms while keeping scooter root movable for mount/release
      grp.traverse((child) => {
        if (child !== grp) {
          child.updateMatrix();
          child.matrixAutoUpdate = false;
        }
      });

      grp.position.set(p.x, 0, p.z);
      grp.rotation.y = p.rotY;
      this.root.add(grp);

      this.scooters.push({
        id: `scooter_${idx}`,
        group: grp,
        position: { x: p.x, y: 0, z: p.z },
        rotationY: p.rotY,
        homePosition: { x: p.x, y: 0, z: p.z },
        homeRotationY: p.rotY,
        mounted: false,
        hasLed,
        ledMat,
      });
    });
  }

  private buildVendorStalls(): void {
    const woodMat = PBRTextureFactory.createMaterial('wood_plank', 2, 1);
    const darkWoodMat = PBRTextureFactory.createMaterial('wood_dark', 1, 1);
    const tentMat = PBRTextureFactory.createMaterial('tent_stripe', 2, 1);
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.24 });
    const copperMat = new THREE.MeshStandardMaterial({ color: '#B87333', roughness: 0.3, metalness: 0.84 });
    const ironMat = new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.46, metalness: 0.78 });
    const snowMat = PBRTextureFactory.createMaterial('snow', 1, 1);
    const glassMat = new THREE.MeshStandardMaterial({
      color: '#F4EFE6',
      roughness: 0.12,
      metalness: 0.15,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
    });

    const frontValanceGeo = this.createScallopedAwningValance(3.12, 0.24, 9);
    const sideValanceGeo = this.createScallopedAwningValance(1.88, 0.21, 5);
    const beadGeo = new THREE.SphereGeometry(0.026, 6, 5);

    const makeHangingLantern = (parent: THREE.Group, lx: number, ly: number, lz: number, glowHex: string, phase: number): void => {
      const lGrp = new THREE.Group();
      lGrp.position.set(lx, ly, lz);

      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, Math.max(0.08, 2.66 - ly), 5), brassMat);
      chain.position.y = (Math.max(0.08, 2.66 - ly)) * 0.5 + 0.14;
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.145, 0.11, 6), ironMat);
      cap.position.y = 0.15;
      const glass = new THREE.Mesh(
        new THREE.CylinderGeometry(0.095, 0.075, 0.22, 6),
        new THREE.MeshStandardMaterial({
          color: '#FFF3D1',
          emissive: glowHex,
          emissiveIntensity: 1.6,
          roughness: 0.2,
          toneMapped: false,
        })
      );
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.06, 0.05, 6), brassMat);
      base.position.y = -0.13;
      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.028, 6, 5), brassMat);
      finial.position.y = -0.175;

      const haloMat = new THREE.SpriteMaterial({
        map: this.glowTex,
        color: glowHex,
        transparent: true,
        opacity: 0.52,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const halo = new THREE.Sprite(haloMat);
      halo.scale.set(1.25, 1.25, 1);
      this.lanternHalos.push({ mat: haloMat, baseOpacity: 0.54, phase });

      lGrp.add(chain, cap, glass, base, finial, halo);
      parent.add(lGrp);
    };

    const makeSteamStream = (
      parent: THREE.Group,
      localOrigin: THREE.Vector3,
      count: number,
      baseScale: number,
      speedBase: number
    ): THREE.Object3D[] => {
      const sprites: THREE.Object3D[] = [];
      for (let i = 0; i < count; i++) {
        const mat = new THREE.SpriteMaterial({
          map: this.steamTex,
          color: '#F4EFE6',
          transparent: true,
          opacity: 0.35,
          depthWrite: false,
        });
        const sp = new THREE.Sprite(mat);
        sp.position.copy(localOrigin);
        sp.scale.setScalar(baseScale);
        parent.add(sp);
        sprites.push(sp);
        this.steamPuffs.push({
          sprite: sp,
          mat,
          origin: localOrigin.clone(),
          phase: (i / count) * 1.6,
          speed: speedBase + (i % 3) * 0.08,
          driftX: ((i % 2 === 0 ? 1 : -1) * 0.06),
          baseScale,
        });
      }
      return sprites;
    };

    const makeStall = (
      id: string,
      pos: Vec3,
      rotY: number,
      label: string,
      kind: InteractableKind,
      itemId: string,
      accentHex: string
    ): void => {
      const grp = new THREE.Group();
      grp.position.set(pos.x, pos.y, pos.z);
      grp.rotation.y = rotY;
      const dynamicNodes = new Set<THREE.Object3D>();

      // Paneled timber counter base with pilasters & wainscot trim
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.02, 1.35), woodMat);
      base.position.y = 0.51;
      base.castShadow = true;
      base.receiveShadow = true;
      grp.add(base);

      const plinthTrim = new THREE.Mesh(new THREE.BoxGeometry(2.72, 0.11, 1.47), darkWoodMat);
      plinthTrim.position.y = 0.055;
      grp.add(plinthTrim);

      for (const px of [-1.26, 0, 1.26]) {
        const pilaster = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.98, 1.42), darkWoodMat);
        pilaster.position.set(px, 0.51, 0);
        grp.add(pilaster);
      }

      // Overhanging dark-wood counter top with antique brass edge molding
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.88, 0.095, 1.58), darkWoodMat);
      counter.position.y = 1.065;
      counter.castShadow = true;
      counter.receiveShadow = true;
      const counterBrass = new THREE.Mesh(new THREE.BoxGeometry(2.91, 0.025, 1.61), brassMat);
      counterBrass.position.y = 1.095;
      grp.add(counter, counterBrass);

      // Corner turned awning posts with brass foot collars & curved knee braces
      for (const px of [-1.25, 1.25]) {
        for (const pz of [-0.6, 0.6]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.06, 1.68, 8), darkWoodMat);
          post.position.set(px, 1.88, pz);
          post.castShadow = true;
          const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.072, 0.08, 8), brassMat);
          collar.position.set(px, 1.15, pz);
          grp.add(post, collar);
        }
        // Subtle timber eaves knee-brace on front corners
        const brace = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.34, 0.05), darkWoodMat);
        brace.position.set(px - Math.sign(px) * 0.14, 2.48, 0.6);
        brace.rotation.z = Math.sign(px) * 0.72;
        grp.add(brace);
      }

      // Pitched striped canopy roof + scalloped awning valances + snow pillow cap
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.12, 0.14, 1.94), tentMat);
      roof.position.set(0, 2.75, 0.05);
      roof.rotation.x = 0.15;
      roof.castShadow = true;
      const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(3.04, 0.085, 1.82), snowMat);
      roofSnow.position.set(0, 2.86, 0.04);
      roofSnow.rotation.x = 0.15;
      grp.add(roof, roofSnow);

      const frontVal = new THREE.Mesh(frontValanceGeo, tentMat);
      frontVal.position.set(0, 2.51, 0.99);
      grp.add(frontVal);

      for (let b = 0; b < 9; b++) {
        const bx = -1.56 + (b + 0.5) * (3.12 / 9);
        const bead = new THREE.Mesh(beadGeo, brassMat);
        bead.position.set(bx, 2.38, 0.995);
        grp.add(bead);
      }

      for (const sx of [-1.54, 1.54]) {
        const sideVal = new THREE.Mesh(sideValanceGeo, tentMat);
        sideVal.rotation.y = Math.PI / 2;
        sideVal.position.set(sx, 2.56, 0.05);
        grp.add(sideVal);
      }

      const stallLight = new THREE.PointLight(accentHex, 2.4, 10, 2);
      stallLight.position.set(0, 2.22, 0.85);
      grp.add(stallLight);

      if (id === 'stall_cekirdek') {
        // Çekirdekçi: warm glass display counter, brass seed basin, stacked golden sunflower-seed paper cones & brass scoop
        makeHangingLantern(grp, 0, 2.28, 0.62, '#D4A259', 0.4);

        // Framed warm glass sneeze-guard display case
        const caseW = 2.15;
        const caseH = 0.54;
        const caseD = 0.72;
        const caseZ = 0.18;
        const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(caseW, caseH, 0.025), glassMat);
        frontGlass.position.set(0, 1.38, caseZ + caseD * 0.5);
        const topGlass = new THREE.Mesh(new THREE.BoxGeometry(caseW, 0.025, caseD), glassMat);
        topGlass.position.set(0, 1.11 + caseH, caseZ);
        grp.add(frontGlass, topGlass);
        for (const sx of [-caseW * 0.5, caseW * 0.5]) {
          const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(0.025, caseH, caseD), glassMat);
          sideGlass.position.set(sx, 1.38, caseZ);
          const railV = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, caseH + 0.02, 6), brassMat);
          railV.position.set(sx, 1.38, caseZ + caseD * 0.5);
          grp.add(sideGlass, railV);
        }
        const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, caseW + 0.04, 6), brassMat);
        topRail.rotation.z = Math.PI / 2;
        topRail.position.set(0, 1.11 + caseH, caseZ + caseD * 0.5);
        const ledStrip = new THREE.Mesh(
          new THREE.BoxGeometry(caseW - 0.14, 0.018, 0.03),
          new THREE.MeshStandardMaterial({
            color: '#FFE9B8',
            emissive: '#D4A259',
            emissiveIntensity: 1.5,
            toneMapped: false,
          })
        );
        ledStrip.position.set(0, 1.11 + caseH - 0.02, caseZ + caseD * 0.38);
        grp.add(topRail, ledStrip);

        // Ornate brass bowl brimming with dark-gold sunflower seeds
        const seedMat = new THREE.MeshStandardMaterial({ color: '#3B2F23', roughness: 0.9 });
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.22, 0.2, 16), brassMat);
        bowl.position.set(-0.56, 1.21, 0.15);
        const seedMound = new THREE.Mesh(new THREE.SphereGeometry(0.33, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.45), seedMat);
        seedMound.position.set(-0.56, 1.26, 0.15);
        seedMound.scale.set(1, 0.55, 1);
        grp.add(bowl, seedMound);

        // Handcrafted brass scoop with turned dark-wood handle resting in the seed mound
        const scoopGrp = new THREE.Group();
        scoopGrp.position.set(-0.48, 1.36, 0.22);
        scoopGrp.rotation.set(-0.48, 0.42, -0.35);
        const scoopBrassMat = brassMat.clone();
        scoopBrassMat.side = THREE.DoubleSide;
        const scoopCup = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.042, 0.16, 10, 1, false, 0, Math.PI), scoopBrassMat);
        scoopCup.rotation.x = Math.PI / 2;
        const scoopHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.18, 8), darkWoodMat);
        scoopHandle.rotation.x = Math.PI / 2;
        scoopHandle.position.z = -0.15;
        scoopGrp.add(scoopCup, scoopHandle);
        grp.add(scoopGrp);

        // Tiered brass rack of stacked golden sunflower-seed paper cones (külah)
        const paperMat = new THREE.MeshStandardMaterial({ color: '#E8D5B0', roughness: 0.88 });
        const coneGeo = new THREE.ConeGeometry(0.072, 0.22, 10);
        coneGeo.rotateX(Math.PI);
        const seedTopGeo = new THREE.SphereGeometry(0.068, 8, 6);
        const rackPlate = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.04, 0.42), darkWoodMat);
        rackPlate.position.set(0.48, 1.13, 0.16);
        grp.add(rackPlate);
        for (let row = 0; row < 2; row++) {
          const count = row === 0 ? 4 : 3;
          for (let i = 0; i < count; i++) {
            const cx = 0.48 + (i - (count - 1) * 0.5) * 0.175;
            const cz = 0.25 - row * 0.17;
            const cone = new THREE.Mesh(coneGeo, paperMat);
            cone.position.set(cx, 1.25 + row * 0.09, cz);
            const seedTop = new THREE.Mesh(seedTopGeo, seedMat);
            seedTop.position.set(cx, 1.35 + row * 0.09, cz);
            seedTop.scale.set(1, 0.52, 1);
            grp.add(cone, seedTop);
          }
        }
      } else if (id === 'stall_salep') {
        // Kestane & Salep Cart: spoked wooden wheels, hammered copper roasting drum with glowing coal grate, tall copper salep samovar & rising steam
        makeHangingLantern(grp, 0, 2.28, 0.62, '#E07A5F', 1.7);

        // Detailed spoked wooden cart wheels (10 tapered spokes + iron tire + brass hubcap)
        const rimGeo = new THREE.TorusGeometry(0.45, 0.036, 8, 24);
        const tireGeo = new THREE.TorusGeometry(0.485, 0.016, 6, 24);
        const spokeGeo = new THREE.CylinderGeometry(0.014, 0.02, 0.84, 6);
        for (const wx of [-1.42, 1.42]) {
          const wheelGrp = new THREE.Group();
          wheelGrp.position.set(wx, 0.49, 0);
          wheelGrp.rotation.y = Math.PI / 2;

          const woodRim = new THREE.Mesh(rimGeo, darkWoodMat);
          woodRim.castShadow = true;
          const ironTire = new THREE.Mesh(tireGeo, ironMat);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.12, 12), copperMat);
          hub.rotation.x = Math.PI / 2;
          const hubCap = new THREE.Mesh(new THREE.SphereGeometry(0.052, 8, 6), brassMat);
          hubCap.position.z = wx > 0 ? 0.062 : -0.062;
          wheelGrp.add(woodRim, ironTire, hub, hubCap);

          for (let s = 0; s < 5; s++) {
            const sp = new THREE.Mesh(spokeGeo, woodMat);
            sp.rotation.z = (s / 5) * Math.PI;
            wheelGrp.add(sp);
          }
          grp.add(wheelGrp);
        }

        // Rear carved wooden push handles
        for (const hz of [-0.36, 0.36]) {
          const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.038, 0.56, 8), darkWoodMat);
          handle.rotation.z = Math.PI / 2;
          handle.position.set(-1.62, 0.96, hz);
          const tip = new THREE.Mesh(new THREE.SphereGeometry(0.042, 8, 6), brassMat);
          tip.position.set(-1.9, 0.96, hz);
          grp.add(handle, tip);
        }

        // Tall hammered copper salep samovar with stepped base, belly band, domed lid, handles & spigot
        const sx = -0.68;
        const samovarBase = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.25, 0.14, 14), brassMat);
        samovarBase.position.set(sx, 1.18, 0.04);
        const samovarBody = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.2, 0.48, 16), copperMat);
        samovarBody.position.set(sx, 1.48, 0.04);
        samovarBody.castShadow = true;
        const bellyBand = new THREE.Mesh(new THREE.TorusGeometry(0.232, 0.016, 6, 18), brassMat);
        bellyBand.rotation.x = Math.PI / 2;
        bellyBand.position.set(sx, 1.56, 0.04);
        const samovarLid = new THREE.Mesh(new THREE.SphereGeometry(0.235, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.5), copperMat);
        samovarLid.position.set(sx, 1.72, 0.04);
        const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.072, 0.24, 10), copperMat);
        chimney.position.set(sx, 1.98, 0.04);
        const chimneyCrown = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.014, 6, 12), brassMat);
        chimneyCrown.rotation.x = Math.PI / 2;
        chimneyCrown.position.set(sx, 2.09, 0.04);
        // Twin curved brass handles
        for (const side of [-1, 1]) {
          const handle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.014, 6, 10, Math.PI), brassMat);
          handle.position.set(sx + side * 0.24, 1.56, 0.04);
          handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
          grp.add(handle);
        }
        // Spigot tap + drip tray + 2 ceramic salep cups dusted with cinnamon
        const spigot = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.16, 8), brassMat);
        spigot.rotation.x = Math.PI / 2;
        spigot.position.set(sx, 1.32, 0.28);
        const spigotValve = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.018, 0.018), brassMat);
        spigotValve.position.set(sx, 1.355, 0.34);
        const dripTray = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.12, 0.025, 12), brassMat);
        dripTray.position.set(sx, 1.125, 0.36);
        const cupMat = new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.32 });
        const salepTopMat = new THREE.MeshStandardMaterial({ color: '#D6B994', roughness: 0.85 });
        for (const ox of [-0.07, 0.12]) {
          const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.036, 0.085, 10), cupMat);
          cup.position.set(sx + ox + 0.18, 1.155, 0.42);
          const liquid = new THREE.Mesh(new THREE.CircleGeometry(0.039, 10), salepTopMat);
          liquid.rotation.x = -Math.PI / 2;
          liquid.position.set(sx + ox + 0.18, 1.199, 0.42);
          grp.add(cup, liquid);
        }
        grp.add(samovarBase, samovarBody, bellyBand, samovarLid, chimney, chimneyCrown, spigot, spigotValve, dripTray);

        // Hammered copper roasting drum with glowing coal grate & crank handle
        const rx = 0.56;
        const fireTray = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.16, 0.56), ironMat);
        fireTray.position.set(rx, 1.19, 0.04);
        const coalMat = new THREE.MeshStandardMaterial({
          color: '#2B1610',
          emissive: '#FF5E1A',
          emissiveIntensity: 0.95,
          roughness: 0.92,
        });
        this.coalGlows.push({ mat: coalMat, baseIntensity: 0.95, phase: 0.6 });
        const coalBed = new THREE.Mesh(new THREE.BoxGeometry(0.8, 0.05, 0.44), coalMat);
        coalBed.position.set(rx, 1.265, 0.04);
        grp.add(fireTray, coalBed);
        // Iron grate bars over the glowing embers
        for (let i = -3; i <= 3; i++) {
          const grateBar = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.46, 5), ironMat);
          grateBar.rotation.x = Math.PI / 2;
          grateBar.position.set(rx + i * 0.11, 1.298, 0.04);
          grp.add(grateBar);
        }
        // Copper roasting drum cradled above coal grate
        for (const side of [-0.42, 0.42]) {
          const bracket = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.28, 0.08), ironMat);
          bracket.position.set(rx + side, 1.4, 0.04);
          grp.add(bracket);
        }
        const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.72, 16), copperMat);
        drum.rotation.z = Math.PI / 2;
        drum.position.set(rx, 1.5, 0.04);
        drum.castShadow = true;
        grp.add(drum);
        for (const bx of [-0.24, 0, 0.24]) {
          const band = new THREE.Mesh(new THREE.TorusGeometry(0.188, 0.012, 6, 18), brassMat);
          band.rotation.y = Math.PI / 2;
          band.position.set(rx + bx, 1.5, 0.04);
          grp.add(band);
        }
        // Roasting drum crank handle
        const crankArm = new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.16, 0.025), ironMat);
        crankArm.position.set(rx + 0.44, 1.56, 0.04);
        const crankGrip = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.12, 8), darkWoodMat);
        crankGrip.rotation.z = Math.PI / 2;
        crankGrip.position.set(rx + 0.51, 1.63, 0.04);
        grp.add(crankArm, crankGrip);

        // Rising animated steam puffs above samovar chimney & roasting drum
        for (const sp of makeSteamStream(grp, new THREE.Vector3(sx, 2.12, 0.04), 5, 0.24, 0.5)) dynamicNodes.add(sp);
        for (const sp of makeSteamStream(grp, new THREE.Vector3(rx, 1.68, 0.04), 4, 0.22, 0.42)) dynamicNodes.add(sp);
      } else {
        // NilfCon Ekipman & Hediye Stand: 3 hanging brass lanterns, stacked ribboned gift boxes & miniature festive display shelf
        makeHangingLantern(grp, -0.78, 2.34, 0.62, '#D4A259', 2.4);
        makeHangingLantern(grp, 0.0, 2.22, 0.62, '#FFE0A3', 3.1);
        makeHangingLantern(grp, 0.78, 2.34, 0.62, '#C24136', 3.8);

        // Stacked ribbon-wrapped gift boxes across counter front
        const giftColors: [string, string, number, number, number, number, number, number, number][] = [
          ['#C24136', '#D4A259', -0.82, 1.11, 0.28, 0.38, 0.3, 0.34, 0.18],
          ['#2D5447', '#F4EFE6', -0.8, 1.41, 0.28, 0.26, 0.22, 0.26, -0.22],
          ['#D4A259', '#C24136', -0.34, 1.11, 0.3, 0.32, 0.24, 0.32, 0.08],
          ['#1C2128', '#D4A259', 0.76, 1.11, 0.26, 0.4, 0.28, 0.36, -0.15],
          ['#F4EFE6', '#C24136', 0.78, 1.39, 0.26, 0.24, 0.22, 0.24, 0.3],
        ];
        for (const [col, rib, gx, gy, gz, w, h, d, ry] of giftColors) {
          const gBox = this.createRibbonedGiftBox(
            w,
            h,
            d,
            new THREE.MeshStandardMaterial({ color: col, roughness: 0.46 }),
            new THREE.MeshStandardMaterial({ color: rib, roughness: 0.28, metalness: 0.56 })
          );
          gBox.position.set(gx, gy, gz);
          gBox.rotation.y = ry;
          grp.add(gBox);
        }

        // Miniature festive display shelf at back of counter
        const shelfGrp = new THREE.Group();
        shelfGrp.position.set(0.02, 1.11, -0.34);
        for (const sx of [-0.72, 0.72]) {
          const side = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.86, 0.28), darkWoodMat);
          side.position.set(sx, 0.43, 0);
          shelfGrp.add(side);
        }
        const shelfBack = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.86, 0.04), woodMat);
        shelfBack.position.set(0, 0.43, -0.13);
        shelfGrp.add(shelfBack);
        for (const sy of [0.34, 0.74]) {
          const plank = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.045, 0.3), darkWoodMat);
          plank.position.set(0, sy, 0);
          shelfGrp.add(plank);
        }
        // Sparkler bundles (maytap), confetti tubes & miniature ornaments on shelves
        const miniRed = new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.3 });
        const miniGreen = new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.3 });
        for (let i = 0; i < 4; i++) {
          const tx = -0.48 + i * 0.32;
          const tube = new THREE.Mesh(
            new THREE.CylinderGeometry(0.042, 0.042, 0.2, 8),
            i % 2 === 0 ? miniRed : brassMat
          );
          tube.position.set(tx, 0.47, 0);
          shelfGrp.add(tube);

          const orb = new THREE.Mesh(
            new THREE.SphereGeometry(0.055, 8, 6),
            i % 2 === 0 ? brassMat : miniGreen
          );
          orb.position.set(tx, 0.82, 0.02);
          shelfGrp.add(orb);
        }
        // Small center brass bell jar / snow globe on lower shelf
        const globeBase = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.1, 0.05, 12), brassMat);
        globeBase.position.set(0, 0.04, 0.04);
        const globeGlass = new THREE.Mesh(new THREE.SphereGeometry(0.085, 12, 10), glassMat);
        globeGlass.position.set(0, 0.13, 0.04);
        const miniTree = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 7), miniGreen);
        miniTree.position.set(0, 0.11, 0.04);
        shelfGrp.add(globeBase, globeGlass, miniTree);
        grp.add(shelfGrp);
      }

      this.freezeStaticSubtree(grp, dynamicNodes);
      this.root.add(grp);
      // Accurate rotated axis-aligned collision footprint
      const c = Math.abs(Math.cos(rotY));
      const s = Math.abs(Math.sin(rotY));
      const halfW = 1.45 * c + 0.9 * s;
      const halfD = 1.45 * s + 0.9 * c;
      this.collision.addBox({
        id: `prop_${id}`,
        minX: pos.x - halfW,
        maxX: pos.x + halfW,
        minZ: pos.z - halfD,
        maxZ: pos.z + halfD,
      });

      this.stalls.push({
        id,
        kind,
        label,
        position: { x: pos.x, y: 1.2, z: pos.z },
        itemId,
      });
    };

    makeStall(
      'stall_cekirdek',
      { x: 16.5, y: 0, z: -3.5 },
      Math.atan2(POND_POSITION.x - 16.5, POND_POSITION.z - -3.5),
      'Çekirdekçi (Taze Çekirdek Al)',
      'refill',
      'cekirdek',
      '#D4A259'
    );
    makeStall(
      'stall_salep',
      { x: -21.0, y: 0, z: 16.0 },
      Math.atan2(POND_POSITION.x - -21.0, POND_POSITION.z - 16.0),
      'Kestane & Salep (Sıcak Salep / Kestane Al)',
      'refill',
      'salep',
      '#E07A5F'
    );
    makeStall(
      'stall_nilfcon_shop',
      { x: 14, y: 0, z: -18 },
      Math.atan2(POND_POSITION.x - 14, POND_POSITION.z - -18),
      'NilfCon Ekipman & Hediye (Maytap / Konfeti)',
      'shop',
      'maytap',
      '#C24136'
    );
  }

  public getNearestScooter(pos: Vec3, maxDist = 3.5): ScooterRecord | null {
    let best: ScooterRecord | null = null;
    let bestD2 = maxDist * maxDist;
    for (const sc of this.scooters) {
      if (sc.mounted) continue;
      const dx = sc.group.position.x - pos.x;
      const dz = sc.group.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = sc;
      }
    }
    return best;
  }

  public getMountedScooterHasLed(id?: string | null): boolean {
    if (id) {
      const sc = this.scooters.find((s) => s.id === id);
      return Boolean(sc?.hasLed);
    }
    const mounted = this.scooters.find((s) => s.mounted);
    return Boolean(mounted?.hasLed);
  }

  public getScooterHasLed(id: string): boolean {
    const sc = this.scooters.find((s) => s.id === id);
    return Boolean(sc?.hasLed);
  }

  public mountScooter(id: string): boolean;
  public mountScooter(playerPos: Vec3, maxDist?: number): MountScooterResult;
  public mountScooter(
    idOrPos: string | Vec3,
    maxDist = 3.5
  ): boolean | MountScooterResult {
    if (typeof idOrPos === 'string') {
      const sc = this.scooters.find((s) => s.id === idOrPos);
      if (!sc || sc.mounted) return false;
      sc.mounted = true;
      sc.group.visible = false;
      return true;
    }

    const nearest = this.getNearestScooter(idOrPos, maxDist);
    if (!nearest) {
      return { mounted: false, id: null, hasLed: false };
    }
    nearest.mounted = true;
    nearest.group.visible = false;
    return { mounted: true, id: nearest.id, hasLed: nearest.hasLed };
  }

  public releaseScooter(id: string, dropPos?: Vec3, dropRotY?: number): void;
  public releaseScooter(dropPos: Vec3, dropRotY?: number): void;
  public releaseScooter(
    idOrPos: string | Vec3,
    dropPosOrRotY?: Vec3 | number,
    dropRotY?: number
  ): void {
    let sc: ScooterRecord | undefined;
    let dropPos: Vec3 | undefined;
    let yaw: number | undefined;

    if (typeof idOrPos === 'string') {
      sc = this.scooters.find((s) => s.id === idOrPos);
      dropPos = typeof dropPosOrRotY === 'object' ? dropPosOrRotY : undefined;
      yaw = dropRotY;
    } else {
      sc = this.scooters.find((s) => s.mounted);
      dropPos = idOrPos;
      yaw = typeof dropPosOrRotY === 'number' ? dropPosOrRotY : undefined;
    }
    if (!sc) return;

    sc.mounted = false;
    if (dropPos) {
      sc.position = { x: dropPos.x, y: 0, z: dropPos.z };
      sc.group.position.set(dropPos.x, 0, dropPos.z);
    } else {
      sc.position = { ...sc.homePosition };
      sc.group.position.set(sc.homePosition.x, 0, sc.homePosition.z);
    }
    if (typeof yaw === 'number') {
      sc.rotationY = yaw;
      sc.group.rotation.y = yaw;
    } else {
      sc.rotationY = sc.homeRotationY;
      sc.group.rotation.y = sc.homeRotationY;
    }
    sc.group.visible = true;
    sc.group.updateMatrix();
    sc.group.updateMatrixWorld(true);
    // Keep world label anchor synced to where the scooter was parked!
    const anchor = this.worldAnchors.find((a) => a.id === sc.id);
    if (anchor) {
      anchor.position.set(sc.position.x, 1.3, sc.position.z);
    }
  }

  public getBenchSeat(id: string): { position: Vec3; rotationY: number } | null {
    const b = this.benches.find((entry) => entry.id === id);
    if (!b) return null;
    return { position: { ...b.seatPosition }, rotationY: b.rotationY };
  }

  public getFirepitSeat(id: string): { position: Vec3; rotationY: number } | null {
    const fp = this.firePits.find((entry) => entry.id === id);
    if (!fp || fp.seats.length === 0) return null;
    const seat = fp.seats[fp.nextSeatIndex % fp.seats.length];
    fp.nextSeatIndex = (fp.nextSeatIndex + 1) % fp.seats.length;
    return { position: { ...seat.position }, rotationY: seat.rotationY };
  }

  public getInteractables(pos: Vec3): PlazaInteractable[] {
    const candidates: { item: PlazaInteractable; dist: number }[] = [];

    const addIfNear = (item: PlazaInteractable, maxRange: number): void => {
      const dist = Math.hypot(item.position.x - pos.x, item.position.z - pos.z);
      if (dist <= maxRange) {
        candidates.push({ item, dist });
      }
    };

    for (const sc of this.scooters) {
      if (sc.mounted) continue;
      addIfNear(
        {
          id: sc.id,
          kind: 'scooter',
          label: 'Elektrikli Scootera Bin',
          position: {
            x: sc.group.position.x,
            y: sc.group.position.y,
            z: sc.group.position.z,
          },
        },
        3.5
      );
    }

    for (const b of this.benches) {
      addIfNear(
        {
          id: b.id,
          kind: 'bench',
          label: 'Banka Otur',
          position: { ...b.position },
        },
        2.4
      );
    }

    for (const fp of this.firePits) {
      addIfNear(
        {
          id: fp.id,
          kind: 'firepit',
          label: 'Ateş Başında Isın',
          position: { ...fp.position },
        },
        3.4
      );
    }

    for (const stall of this.stalls) {
      addIfNear(stall, 3.8);
    }

    addIfNear(
      {
        id: 'grand_tree',
        kind: 'tree',
        label: 'NilfCon Yılbaşı Ağacı (Hediye Bak)',
        position: { ...this.treePosition },
      },
      5.2
    );

    candidates.sort((a, b) => a.dist - b.dist);
    return candidates.map((c) => c.item);
  }

  public update(dt: number, time: number, nightFactor: number): void {
    const night = Math.max(0, Math.min(1, nightFactor));

    // Animated fire pits + warm burst feedback
    this.firePits.forEach((fp, idx) => {
      let burstBoost = 0;
      if (fp.warmBurstTimer > 0) {
        fp.warmBurstTimer = Math.max(0, fp.warmBurstTimer - dt);
        const progress = 1 - fp.warmBurstTimer / fp.warmBurstDuration;
        burstBoost = Math.sin(progress * Math.PI);
        fp.warmRing.scale.setScalar(1 + progress * 2.2);
        fp.warmRingMat.opacity = (1 - progress) * 0.58;
        if (fp.warmBurstTimer <= 0) {
          fp.warmRing.visible = false;
          fp.warmRingMat.opacity = 0;
        }
      }

      const flicker =
        0.88 +
        Math.sin(time * 9.2 + idx * 1.7) * 0.14 +
        Math.cos(time * 16.5 + idx * 2.3) * 0.08;
      fp.light.intensity = (3.4 + night * 3.8 + burstBoost * 5.2) * flicker;
      fp.flames.forEach((flame, fi) => {
        const s = flicker + fi * 0.04 + burstBoost * 0.42;
        flame.scale.set(
          0.95 + Math.sin(time * (11 + fi * 3) + idx) * 0.08 + burstBoost * 0.18,
          s,
          0.95 + Math.cos(time * (12 + fi * 2.5) + idx) * 0.08 + burstBoost * 0.18
        );
        flame.rotation.y += dt * (fi % 2 === 0 ? 1.2 : -1.5) * (1 + burstBoost * 1.6);
      });
      fp.embers.forEach((em) => {
        const speedMul = 1 + burstBoost * 1.8;
        const cycle = (time * em.speed * speedMul + em.phase) % 1.8;
        const t = cycle / 1.8;
        em.mesh.position.set(
          em.baseOffset.x + Math.sin(time * 3 + em.phase) * (0.14 + burstBoost * 0.25),
          em.baseOffset.y + t * (1.9 + burstBoost * 1.2),
          em.baseOffset.z + Math.cos(time * 2.6 + em.phase) * (0.14 + burstBoost * 0.25)
        );
        em.mesh.scale.setScalar((1 - t) * (1.15 + burstBoost * 0.65));
      });
    });

    // Christmas tree twinkling fairy lights & rotating multi-point star halo
    this.treeBaubles.forEach((mat, i) => {
      const twinkle = 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.2 + i * 2.1));
      mat.emissiveIntensity = (0.28 + night * 1.35) * twinkle;
    });
    if (this.treeStarMesh && this.treeStarMat) {
      this.treeStarMesh.rotation.y = time * 0.55;
      this.treeStarMat.emissiveIntensity = 1.15 + night * 1.45 + Math.sin(time * 3.0) * 0.25;
    }
    if (this.treeStarHaloMat) {
      this.treeStarHaloMat.opacity = (0.18 + night * 0.62) * (0.9 + Math.sin(time * 2.6) * 0.1);
    }

    // Stall hanging lantern halos
    for (const h of this.lanternHalos) {
      h.mat.opacity = Math.max(0.08, (0.14 + night * h.baseOpacity) * (0.92 + Math.sin(time * 2.5 + h.phase) * 0.08));
    }

    // Coal grate ember glow under roasting drum
    for (const cg of this.coalGlows) {
      cg.mat.emissiveIntensity = cg.baseIntensity * (0.85 + Math.sin(time * 6.4 + cg.phase) * 0.18);
    }

    // Rising translucent steam puffs above salep samovar & roasting drum
    for (const p of this.steamPuffs) {
      const cycle = (time * p.speed + p.phase) % 1.6;
      const t = cycle / 1.6;
      p.sprite.position.set(
        p.origin.x + Math.sin(time * 1.8 + p.phase * 4.0) * 0.08 + p.driftX * t * 2.2,
        p.origin.y + t * 0.92,
        p.origin.z + Math.cos(time * 1.5 + p.phase * 3.0) * 0.06
      );
      const s = p.baseScale * (0.7 + t * 1.75);
      p.sprite.scale.set(s, s, 1);
      p.mat.opacity = Math.sin(t * Math.PI) * 0.34;
    }

    // Deck side-edge LED strips glow brightly at dusk & night (only on scooters with hasLed)
    for (const sc of this.scooters) {
      if (sc.ledMat) {
        sc.ledMat.emissiveIntensity = 0.55 + night * 1.95;
      }
    }
  }

  public dispose(): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.root.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        if (obj.geometry) geos.add(obj.geometry);
        const list = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of list) {
          if (m) mats.add(m);
        }
      } else if (obj instanceof THREE.Sprite) {
        if (obj.material) mats.add(obj.material);
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
    for (const t of this.customTextures) t.dispose();
    this.customTextures.length = 0;

    this.scene.remove(this.root);
    this.collision.removeByPrefix('prop_');
  }
}
