import * as THREE from 'three';
import {
  TOWER_POSITION,
  getCountdownSnapshot,
  type CountdownSnapshot,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

const SCREEN_PX_W = 1024;
const SCREEN_PX_H = 540;
const SCREEN_WORLD_W = 7.2;
const SCREEN_WORLD_H = 3.8;
const SCREEN_CENTER_Y = 5.4; // bottom = 3.5m, top = 7.3m (eye-level giant display!)

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/**
 * Dynamically scales font size so rendered text NEVER overflows maxWidth.
 */
function drawFittedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
  initialPx: number,
  fontWeight: string,
  fontFamily: string,
  minPx = 16
): number {
  let px = initialPx;
  ctx.font = `${fontWeight} ${px}px ${fontFamily}`;
  const measured = ctx.measureText(text).width;
  if (measured > maxWidth && measured > 0) {
    px = Math.max(minPx, Math.floor((initialPx * maxWidth) / measured));
    ctx.font = `${fontWeight} ${px}px ${fontFamily}`;
  }
  ctx.fillText(text, x, y);
  return px;
}

export class CountdownTower {
  public readonly group = new THREE.Group();
  public readonly nightLightMaterials: THREE.MeshStandardMaterial[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly ledCanvas: HTMLCanvasElement;
  private readonly ledCtx: CanvasRenderingContext2D;
  private readonly ledTexture: THREE.CanvasTexture;
  private readonly ledMaterial: THREE.MeshStandardMaterial;

  private readonly outerBrassRing = new THREE.Group();
  private readonly innerBrassRing = new THREE.Group();
  private readonly starBeacon = new THREE.Group();
  private readonly starLight: THREE.PointLight;
  private readonly screenWashLights: THREE.PointLight[] = [];
  private readonly warmWindowMat: THREE.MeshStandardMaterial;
  private readonly starMat: THREE.MeshStandardMaterial;
  private readonly ringPipMat: THREE.MeshStandardMaterial;

  private lastDrawKey = '';
  private elapsed = 0;

  constructor(collision?: SpatialCollision) {
    this.group.name = 'CountdownTower';
    this.group.position.set(TOWER_POSITION.x, TOWER_POSITION.y, TOWER_POSITION.z);

    // Crisp 1024×540 dynamic 4-sided LED CanvasTexture
    this.ledCanvas = document.createElement('canvas');
    this.ledCanvas.width = SCREEN_PX_W;
    this.ledCanvas.height = SCREEN_PX_H;
    this.ledCtx = this.ledCanvas.getContext('2d')!;
    this.ledTexture = new THREE.CanvasTexture(this.ledCanvas);
    this.ledTexture.colorSpace = THREE.SRGBColorSpace;
    this.ledTexture.anisotropy = 8;
    this.textures.push(this.ledTexture);

    this.ledMaterial = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.ledTexture,
        emissiveMap: this.ledTexture,
        emissive: new THREE.Color('#F4EFE6'),
        emissiveIntensity: 1.35,
        roughness: 0.22,
        metalness: 0.14,
        toneMapped: false,
      })
    );

    this.warmWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 1.5,
        roughness: 0.28,
        metalness: 0.05,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.warmWindowMat);

    this.starMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#FFD266'),
        emissiveIntensity: 2.6,
        roughness: 0.15,
        metalness: 0.85,
        toneMapped: false,
      })
    );

    this.ringPipMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 1.85,
        roughness: 0.2,
        metalness: 0.4,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.ringPipMat);

    this.starLight = new THREE.PointLight('#D4A259', 4.8, 42, 1.5);
    this.starLight.position.set(0, 21.8, 0);
    this.group.add(this.starLight);

    this.buildArchitecture();
    this.renderLedScreen(getCountdownSnapshot(Date.now()), false, 0);

    // Collision footprint matching stepped stone plinth
    collision?.addBox({
      id: 'countdown_tower_base',
      minX: TOWER_POSITION.x - 4.45,
      maxX: TOWER_POSITION.x + 4.45,
      minZ: TOWER_POSITION.z - 4.45,
      maxZ: TOWER_POSITION.z + 4.45,
      maxY: 22.8,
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

  private buildArchitecture(): void {
    const stoneMat = this.trackMat(
      PBRTextureFactory.createMaterial('stone_wall', 2.5, 2.5, {
        roughness: 0.84,
        metalness: 0.05,
      })
    );
    const plasterMat = this.trackMat(
      PBRTextureFactory.createMaterial('brick_plaster', 2, 2, {
        roughness: 0.86,
        metalness: 0.02,
      })
    );
    const darkWoodMat = this.trackMat(
      PBRTextureFactory.createMaterial('wood_dark', 1.5, 3, {
        roughness: 0.72,
        metalness: 0.08,
      })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 2, 2, {
        roughness: 0.28,
        metalness: 0.88,
      })
    );
    const slateMat = this.trackMat(
      PBRTextureFactory.createMaterial('roof_slate', 3, 2, {
        roughness: 0.68,
        metalness: 0.14,
      })
    );
    const snowMat = this.trackMat(
      PBRTextureFactory.createMaterial('snow', 2.5, 2.5, {
        roughness: 0.9,
        metalness: 0.02,
      })
    );
    const ironMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#1C2128',
        roughness: 0.45,
        metalness: 0.78,
      })
    );
    const pineMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#2D5447',
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    const crimsonRibbonMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#C24136',
        roughness: 0.48,
        metalness: 0.14,
      })
    );
    const carvedStoneMat = this.trackMat(
      PBRTextureFactory.createMaterial('stone_wall', 1.2, 1.2, {
        color: '#DDD6C9',
        roughness: 0.76,
        metalness: 0.06,
      })
    );
    const icicleMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#DCEEF6',
        emissive: new THREE.Color('#9AC8DB'),
        emissiveIntensity: 0.18,
        roughness: 0.08,
        metalness: 0.16,
        transparent: true,
        opacity: 0.78,
      })
    );

    const freeze = (obj: THREE.Object3D): void => {
      obj.updateMatrix();
      obj.matrixAutoUpdate = false;
    };

    // Helper: create a curved carved timber corbel bracket
    const corbelShape = new THREE.Shape();
    corbelShape.moveTo(0, 0);
    corbelShape.lineTo(0, 0.78);
    corbelShape.lineTo(0.68, 0.78);
    corbelShape.quadraticCurveTo(0.58, 0.48, 0.38, 0.44);
    corbelShape.quadraticCurveTo(0.22, 0.32, 0.16, 0.12);
    corbelShape.lineTo(0.12, 0);
    corbelShape.closePath();
    const corbelGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(corbelShape, {
        depth: 0.14,
        bevelEnabled: true,
        bevelThickness: 0.025,
        bevelSize: 0.025,
        bevelSegments: 2,
      })
    );
    corbelGeo.translate(0, 0, -0.07);
    // Rotate so bracket protrudes along +Z with top flush along +Y
    corbelGeo.rotateY(-Math.PI / 2);

    // ─── 1. Multi-tier Stone Plinth (y = 0 .. 1.6m) ─────────────────────────
    const step1 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.9, 0.5, 8.9)), stoneMat);
    step1.position.y = 0.25;
    step1.castShadow = true;
    step1.receiveShadow = true;
    freeze(step1);
    this.group.add(step1);

    const step2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.9, 0.5, 7.9)), stoneMat);
    step2.position.y = 0.75;
    step2.castShadow = true;
    step2.receiveShadow = true;
    freeze(step2);
    this.group.add(step2);

    // Carved chamfered stone water-table trim ring crowning step2
    const waterTable = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.42, 0.14, 7.42)), carvedStoneMat);
    waterTable.position.y = 1.04;
    waterTable.receiveShadow = true;
    freeze(waterTable);
    this.group.add(waterTable);

    const plinthCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.1, 0.6, 7.1)), stoneMat);
    plinthCore.position.y = 1.3;
    plinthCore.castShadow = true;
    plinthCore.receiveShadow = true;
    freeze(plinthCore);
    this.group.add(plinthCore);

    // Subtle snow cushions on step ledges
    const snowStripGeo = this.trackGeo(new THREE.BoxGeometry(9.0, 0.08, 0.48));
    for (let i = 0; i < 4; i++) {
      const strip = new THREE.Mesh(snowStripGeo, snowMat);
      const ang = (i * Math.PI) / 2;
      strip.rotation.y = ang;
      strip.position.set(Math.sin(ang) * 4.24, 0.52, Math.cos(ang) * 4.24);
      freeze(strip);
      this.group.add(strip);
    }

    // 4 ornate corner brass-capped bollards with carved collars
    const bollardGeo = this.trackGeo(new THREE.CylinderGeometry(0.2, 0.28, 1.05, 8));
    const bollardCollarGeo = this.trackGeo(new THREE.CylinderGeometry(0.25, 0.25, 0.1, 8));
    const finialGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bx = sx * 3.92;
        const bz = sz * 3.92;
        const bollard = new THREE.Mesh(bollardGeo, stoneMat);
        bollard.position.set(bx, 1.02, bz);
        bollard.castShadow = true;
        freeze(bollard);
        this.group.add(bollard);

        const collar = new THREE.Mesh(bollardCollarGeo, carvedStoneMat);
        collar.position.set(bx, 1.48, bz);
        freeze(collar);
        this.group.add(collar);

        const cap = new THREE.Mesh(finialGeo, brassMat);
        cap.position.set(bx, 1.64, bz);
        freeze(cap);
        this.group.add(cap);
      }
    }

    // ─── 2. Lower Pedestal Base Supporting Eye-Level Screens (y = 1.6 .. 3.2m) ─
    const baseHall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.9, 1.65, 6.9)), stoneMat);
    baseHall.position.y = 2.42;
    baseHall.castShadow = true;
    baseHall.receiveShadow = true;
    freeze(baseHall);
    this.group.add(baseHall);

    // Instanced chamfered stone corner quoins up base & upper shaft corners
    const quoinShape = new THREE.Shape();
    quoinShape.moveTo(-0.34, -0.15);
    quoinShape.lineTo(0.34, -0.15);
    quoinShape.lineTo(0.34, 0.15);
    quoinShape.lineTo(-0.34, 0.15);
    quoinShape.closePath();
    const quoinGeo = this.trackGeo(
      new THREE.ExtrudeGeometry(quoinShape, {
        depth: 0.42,
        bevelEnabled: true,
        bevelThickness: 0.045,
        bevelSize: 0.04,
        bevelSegments: 2,
      })
    );
    quoinGeo.translate(0, 0, -0.21);

    const quoinMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    // Base pedestal corner quoins (alternating long/short courses)
    const baseQuoinYs = [1.74, 2.08, 2.42, 2.76, 3.06];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        baseQuoinYs.forEach((qy, idx) => {
          const isLongX = idx % 2 === 0;
          dummy.position.set(sx * 3.44, qy, sz * 3.44);
          dummy.rotation.set(0, isLongX ? 0 : Math.PI / 2, 0);
          dummy.scale.set(isLongX ? 1.05 : 0.85, 0.9, isLongX ? 0.85 : 1.05);
          dummy.updateMatrix();
          quoinMatrices.push(dummy.matrix.clone());
        });
      }
    }
    // Upper belfry shaft corner quoins flanking the tall columns
    const shaftQuoinYs = [8.55, 9.15, 9.75, 10.35, 10.95, 11.55, 12.15, 12.75, 13.35, 13.88];
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        shaftQuoinYs.forEach((qy, idx) => {
          const isLongX = idx % 2 === 0;
          dummy.position.set(sx * 2.42, qy, sz * 2.42);
          dummy.rotation.set(0, isLongX ? 0 : Math.PI / 2, 0);
          dummy.scale.set(isLongX ? 0.92 : 0.72, 1.15, isLongX ? 0.72 : 0.92);
          dummy.updateMatrix();
          quoinMatrices.push(dummy.matrix.clone());
        });
      }
    }

    const quoinInst = new THREE.InstancedMesh(quoinGeo, carvedStoneMat, quoinMatrices.length);
    quoinMatrices.forEach((mat, i) => quoinInst.setMatrixAt(i, mat));
    quoinInst.instanceMatrix.needsUpdate = true;
    quoinInst.castShadow = true;
    quoinInst.receiveShadow = true;
    freeze(quoinInst);
    this.group.add(quoinInst);

    // Brass base ledge directly beneath the giant screens + carved stone apron moulding
    const baseStoneBand = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.32, 0.16, 7.32)), carvedStoneMat);
    baseStoneBand.position.y = 3.16;
    freeze(baseStoneBand);
    this.group.add(baseStoneBand);

    const baseCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.65, 0.26, 7.65)), darkWoodMat);
    baseCornice.position.y = 3.28;
    baseCornice.castShadow = true;
    freeze(baseCornice);
    this.group.add(baseCornice);

    // Warm base accent plaques on each facade framed by carved stone arch mouldings & pilasters
    const plaqueGeo = this.trackGeo(new THREE.BoxGeometry(2.6, 0.56, 0.14));
    const basePilasterGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 1.38, 0.22));
    const baseArchGeo = this.trackGeo(new THREE.TorusGeometry(1.42, 0.1, 7, 16, Math.PI));
    const keystoneGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 0.34, 0.24));
    for (let side = 0; side < 4; side++) {
      const f = new THREE.Group();
      f.rotation.y = (side * Math.PI) / 2;

      const plaque = new THREE.Mesh(plaqueGeo, brassMat);
      plaque.position.set(0, 2.38, 3.48);
      freeze(plaque);
      f.add(plaque);

      const glow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.22, 0.16)), this.warmWindowMat);
      glow.position.set(0, 2.38, 3.5);
      freeze(glow);
      f.add(glow);

      for (const px of [-1.52, 1.52]) {
        const pil = new THREE.Mesh(basePilasterGeo, carvedStoneMat);
        pil.position.set(px, 2.35, 3.48);
        freeze(pil);
        f.add(pil);
      }

      // Shallow carved stone arch moulding cradling the plaque
      const baseArch = new THREE.Mesh(baseArchGeo, carvedStoneMat);
      baseArch.scale.set(1.06, 0.32, 1.0);
      baseArch.position.set(0, 2.66, 3.46);
      freeze(baseArch);
      f.add(baseArch);

      const baseKey = new THREE.Mesh(keystoneGeo, carvedStoneMat);
      baseKey.position.set(0, 3.06, 3.48);
      freeze(baseKey);
      f.add(baseKey);

      freeze(f);
      this.group.add(f);
    }

    // ─── 3. Eye-Level Monumental 4-Sided LED Screen Housing (y = 3.4 .. 7.8m) ─
    // Core sized slightly narrower than 7.2m so frames protrude cleanly on all 4 sides!
    const screenCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.0, 4.45, 7.0)), ironMat);
    screenCore.position.y = 5.58;
    screenCore.castShadow = true;
    screenCore.receiveShadow = true;
    freeze(screenCore);
    this.group.add(screenCore);

    // Heavy corner timber & brass pilasters flanking the 4 giant screens
    const cornerPillarGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 4.8, 0.68));
    const strapGeo = this.trackGeo(new THREE.BoxGeometry(0.76, 0.16, 0.76));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(cornerPillarGeo, darkWoodMat);
        pillar.position.set(sx * 3.56, 5.55, sz * 3.56);
        pillar.castShadow = true;
        freeze(pillar);
        this.group.add(pillar);

        for (const sy of [3.55, 5.4, 7.35]) {
          const strap = new THREE.Mesh(strapGeo, brassMat);
          strap.position.set(sx * 3.56, sy, sz * 3.56);
          freeze(strap);
          this.group.add(strap);
        }
      }
    }

    const brassBorderGeo = this.trackGeo(new THREE.BoxGeometry(SCREEN_WORLD_W + 0.36, SCREEN_WORLD_H + 0.36, 0.18));
    const bezelGeo = this.trackGeo(new THREE.BoxGeometry(SCREEN_WORLD_W + 0.18, SCREEN_WORLD_H + 0.18, 0.2));
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(SCREEN_WORLD_W, SCREEN_WORLD_H));
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(SCREEN_WORLD_W + 0.55, 0.26, 0.72));
    const hoodSnowGeo = this.trackGeo(new THREE.BoxGeometry(SCREEN_WORLD_W + 0.6, 0.14, 0.66));
    const bracePlateGeo = this.trackGeo(new THREE.BoxGeometry(0.22, 0.12, 0.22));
    const diagBraceGeo = this.trackGeo(new THREE.BoxGeometry(0.11, 0.86, 0.14));

    const icicleMatrices: THREE.Matrix4[] = [];
    const pushIcicle = (x: number, y: number, z: number, len: number, rad: number, yaw = 0): void => {
      dummy.position.set(x, y - len * 0.5, z);
      dummy.rotation.set(Math.PI, yaw, 0);
      dummy.scale.set(rad, len, rad);
      dummy.updateMatrix();
      icicleMatrices.push(dummy.matrix.clone());
    };

    for (let side = 0; side < 4; side++) {
      const sg = new THREE.Group();
      sg.rotation.y = (side * Math.PI) / 2;

      const brassFrame = new THREE.Mesh(brassBorderGeo, brassMat);
      brassFrame.position.set(0, SCREEN_CENTER_Y, 3.58);
      freeze(brassFrame);
      sg.add(brassFrame);

      const bezel = new THREE.Mesh(bezelGeo, ironMat);
      bezel.position.set(0, SCREEN_CENTER_Y, 3.62);
      freeze(bezel);
      sg.add(bezel);

      // Giant eye-level LED display (7.2m × 3.8m, bottom ~3.5m, top ~7.3m)
      const screen = new THREE.Mesh(screenGeo, this.ledMaterial);
      screen.position.set(0, SCREEN_CENTER_Y, 3.74);
      freeze(screen);
      sg.add(screen);

      // Protective pitched snow hood over each LED screen
      const hood = new THREE.Mesh(hoodGeo, darkWoodMat);
      hood.position.set(0, 7.62, 3.82);
      hood.rotation.x = 0.22;
      freeze(hood);
      sg.add(hood);

      const hoodSnow = new THREE.Mesh(hoodSnowGeo, snowMat);
      hoodSnow.position.set(0, 7.77, 3.84);
      hoodSnow.rotation.x = 0.22;
      freeze(hoodSnow);
      sg.add(hoodSnow);

      // Diagonal timber support corbels & carved brackets beneath each LED screen hood
      for (const bx of [-3.32, -1.15, 1.15, 3.32]) {
        const corbel = new THREE.Mesh(corbelGeo, darkWoodMat);
        corbel.position.set(bx, 6.76, 3.52);
        freeze(corbel);
        sg.add(corbel);

        const strut = new THREE.Mesh(diagBraceGeo, darkWoodMat);
        strut.position.set(bx, 7.18, 3.84);
        strut.rotation.x = 0.62;
        freeze(strut);
        sg.add(strut);

        const bolt = new THREE.Mesh(bracePlateGeo, brassMat);
        bolt.position.set(bx, 7.46, 4.02);
        bolt.rotation.x = 0.22;
        freeze(bolt);
        sg.add(bolt);
      }

      // Subtle glistening icicles along each hood eave (world-space)
      const ang = (side * Math.PI) / 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const toWorld = (lx: number, lz: number): [number, number] => [
        lx * cosA + lz * sinA,
        -lx * sinA + lz * cosA,
      ];
      for (let i = 0; i < 11; i++) {
        const lx = -3.4 + i * 0.68 + ((i + side) % 2 === 0 ? 0.08 : -0.06);
        const [wx, wz] = toWorld(lx, 4.14);
        const len = 0.22 + ((i * 37 + side * 13) % 10) * 0.032;
        const rad = 0.038 + (i % 3) * 0.008;
        pushIcicle(wx, 7.48, wz, len, rad, i * 0.7);
      }

      // Subtle glowing wash light on south & north faces
      if (side === 0 || side === 2) {
        const wl = new THREE.PointLight('#FFBE63', 2.1, 22, 2);
        wl.position.set(0, SCREEN_CENTER_Y, 5.2);
        sg.add(wl);
        this.screenWashLights.push(wl);
      }

      freeze(sg);
      this.group.add(sg);
    }

    // ─── 4. Mid Balcony Cornice & Wrought-Iron Railing (y = 7.8 .. 9.0m) ────
    const midCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.7, 0.45, 7.7)), stoneMat);
    midCornice.position.y = 7.98;
    midCornice.castShadow = true;
    midCornice.receiveShadow = true;
    freeze(midCornice);
    this.group.add(midCornice);

    const midSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.9, 0.14, 7.9)), snowMat);
    midSnow.position.y = 8.26;
    freeze(midSnow);
    this.group.add(midSnow);

    const railBarGeo = this.trackGeo(new THREE.BoxGeometry(7.2, 0.08, 0.08));
    const railPostGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.85, 0.08));
    const wreathMedallionGeo = this.trackGeo(new THREE.TorusGeometry(0.42, 0.12, 8, 18));
    const bowLoopGeo = this.trackGeo(new THREE.TorusGeometry(0.11, 0.04, 6, 10));
    for (let side = 0; side < 4; side++) {
      const rg = new THREE.Group();
      rg.rotation.y = (side * Math.PI) / 2;
      const topBar = new THREE.Mesh(railBarGeo, ironMat);
      topBar.position.set(0, 9.02, 3.56);
      freeze(topBar);
      rg.add(topBar);
      for (let p = -3; p <= 3; p++) {
        const post = new THREE.Mesh(railPostGeo, ironMat);
        post.position.set(p * 1.12, 8.62, 3.56);
        freeze(post);
        rg.add(post);
      }

      // Festive pine-and-crimson-bow medallion centered on each balcony rail
      const medallion = new THREE.Mesh(wreathMedallionGeo, pineMat);
      medallion.position.set(0, 8.65, 3.66);
      freeze(medallion);
      rg.add(medallion);

      const bowL = new THREE.Mesh(bowLoopGeo, crimsonRibbonMat);
      bowL.position.set(-0.1, 8.28, 3.74);
      bowL.rotation.z = 0.45;
      freeze(bowL);
      rg.add(bowL);
      const bowR = new THREE.Mesh(bowLoopGeo, crimsonRibbonMat);
      bowR.position.set(0.1, 8.28, 3.74);
      bowR.rotation.z = -0.45;
      freeze(bowR);
      rg.add(bowR);
      const bowKnot = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.065, 7, 6)), brassMat);
      bowKnot.position.set(0, 8.28, 3.76);
      freeze(bowKnot);
      rg.add(bowKnot);

      // Icicles beneath mid-balcony stone cornice
      const ang = (side * Math.PI) / 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      for (let i = 0; i < 9; i++) {
        const lx = -3.3 + i * 0.825;
        const wx = lx * cosA + 3.82 * sinA;
        const wz = -lx * sinA + 3.82 * cosA;
        pushIcicle(wx, 7.78, wz, 0.18 + ((i * 19 + side * 7) % 6) * 0.03, 0.034, i * 0.5);
      }

      freeze(rg);
      this.group.add(rg);
    }

    // ─── 5. Upper Clockwork Belfry Shaft (y = 8.3 .. 14.2m) ─────────────────
    const upperShaft = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.9, 5.8, 4.9)), plasterMat);
    upperShaft.position.y = 11.2;
    upperShaft.castShadow = true;
    upperShaft.receiveShadow = true;
    freeze(upperShaft);
    this.group.add(upperShaft);

    const tallColGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 6.0, 10));
    const tallColTrimGeo = this.trackGeo(new THREE.CylinderGeometry(0.39, 0.39, 0.22, 10));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * 2.55;
        const cz = sz * 2.55;
        const col = new THREE.Mesh(tallColGeo, darkWoodMat);
        col.position.set(cx, 11.25, cz);
        col.castShadow = true;
        freeze(col);
        this.group.add(col);

        for (const ty of [8.7, 11.3, 13.9]) {
          const ring = new THREE.Mesh(tallColTrimGeo, brassMat);
          ring.position.set(cx, ty, cz);
          freeze(ring);
          this.group.add(ring);
        }
      }
    }

    // Arched glowing stained-amber windows with carved stone voussoir arch mouldings
    const portalFrameGeo = this.trackGeo(new THREE.BoxGeometry(2.1, 3.2, 0.28));
    const windowGlassGeo = this.trackGeo(new THREE.BoxGeometry(1.56, 2.6, 0.14));
    const archTopGeo = this.trackGeo(new THREE.CircleGeometry(0.78, 16, 0, Math.PI));
    const archTrimGeo = this.trackGeo(new THREE.TorusGeometry(0.86, 0.1, 8, 18, Math.PI));
    const stoneArchMouldGeo = this.trackGeo(new THREE.TorusGeometry(1.06, 0.13, 8, 22, Math.PI));
    const voussoirGeo = this.trackGeo(new THREE.BoxGeometry(0.24, 0.3, 0.22));
    const sillGeo = this.trackGeo(new THREE.BoxGeometry(2.52, 0.2, 0.44));
    const sillCorbelGeo = this.trackGeo(new THREE.BoxGeometry(0.26, 0.3, 0.3));
    const mullionVGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 3.0, 0.18));
    const mullionHGeo = this.trackGeo(new THREE.BoxGeometry(1.66, 0.08, 0.18));
    const crestGeo = this.trackGeo(new THREE.CylinderGeometry(0.42, 0.42, 0.14, 16));

    const voussoirMatrices: THREE.Matrix4[] = [];
    for (let side = 0; side < 4; side++) {
      const facade = new THREE.Group();
      facade.rotation.y = (side * Math.PI) / 2;

      const frame = new THREE.Mesh(portalFrameGeo, darkWoodMat);
      frame.position.set(0, 10.9, 2.48);
      freeze(frame);
      facade.add(frame);

      const glass = new THREE.Mesh(windowGlassGeo, this.warmWindowMat);
      glass.position.set(0, 10.72, 2.54);
      freeze(glass);
      facade.add(glass);

      const archGlass = new THREE.Mesh(archTopGeo, this.warmWindowMat);
      archGlass.position.set(0, 12.02, 2.62);
      freeze(archGlass);
      facade.add(archGlass);

      const trim = new THREE.Mesh(archTrimGeo, brassMat);
      trim.position.set(0, 12.02, 2.63);
      freeze(trim);
      facade.add(trim);

      // Outer carved stone arch moulding surrounding the brass window arch
      const stoneArch = new THREE.Mesh(stoneArchMouldGeo, carvedStoneMat);
      stoneArch.position.set(0, 12.02, 2.56);
      freeze(stoneArch);
      facade.add(stoneArch);

      // Carved stone window sill + twin under-sill corbels
      const sill = new THREE.Mesh(sillGeo, carvedStoneMat);
      sill.position.set(0, 9.3, 2.62);
      freeze(sill);
      facade.add(sill);
      for (const sx of [-0.96, 0.96]) {
        const sc = new THREE.Mesh(sillCorbelGeo, carvedStoneMat);
        sc.position.set(sx, 9.06, 2.56);
        freeze(sc);
        facade.add(sc);
      }

      // Compute world-space matrices for 9 carved stone voussoirs + oversized apex keystone
      const angSide = (side * Math.PI) / 2;
      const cosS = Math.cos(angSide);
      const sinS = Math.sin(angSide);
      for (let v = 0; v <= 8; v++) {
        const a = (v / 8) * Math.PI;
        const lx = Math.cos(a) * 1.1;
        const ly = 12.02 + Math.sin(a) * 1.1;
        const lz = v === 4 ? 2.66 : 2.6;
        dummy.position.set(lx * cosS + lz * sinS, ly, -lx * sinS + lz * cosS);
        dummy.rotation.set(0, angSide, a - Math.PI / 2);
        const isKey = v === 4;
        dummy.scale.set(isKey ? 1.25 : 0.92, isKey ? 1.45 : 0.95, isKey ? 1.25 : 0.95);
        dummy.updateMatrix();
        voussoirMatrices.push(dummy.matrix.clone());
      }

      const mv = new THREE.Mesh(mullionVGeo, darkWoodMat);
      mv.position.set(0, 10.9, 2.6);
      freeze(mv);
      facade.add(mv);

      for (const my of [10.2, 11.2, 12.0]) {
        const mh = new THREE.Mesh(mullionHGeo, darkWoodMat);
        mh.position.set(0, my, 2.6);
        freeze(mh);
        facade.add(mh);
      }

      const crest = new THREE.Mesh(crestGeo, brassMat);
      crest.rotation.x = Math.PI / 2;
      crest.position.set(0, 13.38, 2.58);
      freeze(crest);
      facade.add(crest);

      freeze(facade);
      this.group.add(facade);
    }

    const voussoirInst = new THREE.InstancedMesh(voussoirGeo, carvedStoneMat, voussoirMatrices.length);
    voussoirMatrices.forEach((m, i) => voussoirInst.setMatrixAt(i, m));
    voussoirInst.instanceMatrix.needsUpdate = true;
    freeze(voussoirInst);
    this.group.add(voussoirInst);

    // ─── 6. Upper Gallery, Festive Wreath Ring & Ornate Brass Clockwork Rings ─
    const upperCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.9, 0.42, 5.9)), stoneMat);
    upperCap.position.y = 14.32;
    upperCap.castShadow = true;
    freeze(upperCap);
    this.group.add(upperCap);

    const upperSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.05, 0.14, 6.05)), snowMat);
    upperSnow.position.y = 14.58;
    freeze(upperSnow);
    this.group.add(upperSnow);

    // Lush festive pine-and-gold-ribbon wreath ring hugging the gallery drum perimeter
    const wreathCore = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(2.68, 0.22, 10, 40)),
      pineMat
    );
    wreathCore.rotation.x = Math.PI / 2;
    wreathCore.position.y = 14.84;
    freeze(wreathCore);
    this.group.add(wreathCore);

    // Instanced evergreen pine tufts giving the wreath organic depth & fullness
    const tuftGeo = this.trackGeo(new THREE.ConeGeometry(0.18, 0.36, 6));
    const tuftCount = 64;
    const tuftInst = new THREE.InstancedMesh(tuftGeo, pineMat, tuftCount);
    for (let i = 0; i < tuftCount; i++) {
      const a = (i / tuftCount) * Math.PI * 2;
      const radialJ = 2.68 + ((i % 3) - 1) * 0.11;
      const yJ = 14.84 + ((i % 2 === 0 ? 1 : -1) * 0.08);
      dummy.position.set(Math.sin(a) * radialJ, yJ, Math.cos(a) * radialJ);
      dummy.rotation.set(Math.PI * 0.45 * Math.cos(a), a, Math.PI * 0.45 * (i % 2 === 0 ? 1 : -1));
      dummy.scale.set(0.95, 1.0 + (i % 3) * 0.15, 0.95);
      dummy.updateMatrix();
      tuftInst.setMatrixAt(i, dummy.matrix);
    }
    tuftInst.instanceMatrix.needsUpdate = true;
    freeze(tuftInst);
    this.group.add(tuftInst);

    // Wrapped diagonal gold ribbon bands spiraling neatly around the wreath ring
    const ribbonWrapGeo = this.trackGeo(new THREE.TorusGeometry(0.24, 0.045, 7, 14));
    const ribbonWrapInst = new THREE.InstancedMesh(ribbonWrapGeo, brassMat, 24);
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      dummy.position.set(Math.sin(a) * 2.68, 14.84, Math.cos(a) * 2.68);
      dummy.rotation.set(0.45, a + Math.PI / 2, 0.35);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      ribbonWrapInst.setMatrixAt(i, dummy.matrix);
    }
    ribbonWrapInst.instanceMatrix.needsUpdate = true;
    freeze(ribbonWrapInst);
    this.group.add(ribbonWrapInst);

    // Instanced festive crimson & warm gold baubles nestled in the wreath ring
    const baubleGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    const baubleCount = 24;
    const baubleCrimsonInst = new THREE.InstancedMesh(baubleGeo, crimsonRibbonMat, baubleCount / 2);
    const baubleGoldInst = new THREE.InstancedMesh(baubleGeo, brassMat, baubleCount / 2);
    for (let i = 0; i < baubleCount; i++) {
      const a = (i / baubleCount) * Math.PI * 2 + 0.13;
      const r = 2.86;
      const by = 14.82 + (i % 2 === 0 ? 0.08 : -0.06);
      dummy.position.set(Math.sin(a) * r, by, Math.cos(a) * r);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.setScalar(0.9 + (i % 3) * 0.14);
      dummy.updateMatrix();
      if (i % 2 === 0) {
        baubleCrimsonInst.setMatrixAt(i / 2, dummy.matrix);
      } else {
        baubleGoldInst.setMatrixAt(Math.floor(i / 2), dummy.matrix);
      }
    }
    baubleCrimsonInst.instanceMatrix.needsUpdate = true;
    baubleGoldInst.instanceMatrix.needsUpdate = true;
    freeze(baubleCrimsonInst);
    freeze(baubleGoldInst);
    this.group.add(baubleCrimsonInst, baubleGoldInst);

    // Glistening icicles beneath upper gallery cornice & main pitched roof snow eaves
    for (let side = 0; side < 4; side++) {
      const ang = (side * Math.PI) / 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      for (let i = 0; i < 8; i++) {
        const lx = -2.45 + i * 0.7;
        pushIcicle(lx * cosA + 2.95 * sinA, 14.12, -lx * sinA + 2.95 * cosA, 0.22 + ((i * 11 + side * 5) % 5) * 0.04, 0.036, i * 0.4);
      }
      for (let i = 0; i < 7; i++) {
        const lx = -2.1 + i * 0.7;
        pushIcicle(lx * cosA + 2.66 * sinA, 16.26, -lx * sinA + 2.66 * cosA, 0.2 + ((i * 17 + side * 3) % 5) * 0.038, 0.035, i * 0.6);
      }
    }

    const icicleInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.ConeGeometry(1, 1, 6)),
      icicleMat,
      icicleMatrices.length
    );
    icicleMatrices.forEach((m, i) => icicleInst.setMatrixAt(i, m));
    icicleInst.instanceMatrix.needsUpdate = true;
    freeze(icicleInst);
    this.group.add(icicleInst);

    const galleryDrum = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.15, 2.25, 1.55, 8)), plasterMat);
    galleryDrum.position.y = 15.36;
    galleryDrum.castShadow = true;
    freeze(galleryDrum);
    this.group.add(galleryDrum);

    const colGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 1.65, 8));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(colGeo, brassMat);
      col.position.set(Math.sin(ang) * 2.55, 15.36, Math.cos(ang) * 2.55);
      freeze(col);
      this.group.add(col);
    }

    // ─── Rotating Outer Brass Clockwork Ring with Gear Teeth & Filigree ─────
    this.outerBrassRing.position.y = 15.5;
    const outerTorus = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(3.25, 0.14, 12, 48)),
      brassMat
    );
    outerTorus.rotation.x = Math.PI / 2;
    freeze(outerTorus);
    this.outerBrassRing.add(outerTorus);

    // Secondary lower filigree rim & decorative brass gear teeth
    const outerFiligree = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(3.12, 0.055, 8, 48)),
      ironMat
    );
    outerFiligree.rotation.x = Math.PI / 2;
    outerFiligree.position.y = -0.18;
    freeze(outerFiligree);
    this.outerBrassRing.add(outerFiligree);

    const gearToothGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.22, 0.16));
    const gearTeethCount = 36;
    const gearTeethInst = new THREE.InstancedMesh(gearToothGeo, brassMat, gearTeethCount);
    for (let i = 0; i < gearTeethCount; i++) {
      const ang = (i / gearTeethCount) * Math.PI * 2;
      dummy.position.set(Math.sin(ang) * 3.38, -0.02, Math.cos(ang) * 3.38);
      dummy.rotation.set(0, ang, 0);
      dummy.scale.set(1, i % 3 === 0 ? 1.35 : 0.72, 1);
      dummy.updateMatrix();
      gearTeethInst.setMatrixAt(i, dummy.matrix);
    }
    gearTeethInst.instanceMatrix.needsUpdate = true;
    freeze(gearTeethInst);
    this.outerBrassRing.add(gearTeethInst);

    const tickGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.34, 0.18));
    const pipGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    const miniCogGeo = this.trackGeo(new THREE.TorusGeometry(0.24, 0.045, 6, 12));
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const tick = new THREE.Mesh(tickGeo, brassMat);
      tick.position.set(Math.sin(ang) * 3.25, 0, Math.cos(ang) * 3.25);
      tick.rotation.y = ang;
      freeze(tick);
      this.outerBrassRing.add(tick);

      const pip = new THREE.Mesh(pipGeo, this.ringPipMat);
      pip.position.set(Math.sin(ang) * 3.52, 0, Math.cos(ang) * 3.52);
      freeze(pip);
      this.outerBrassRing.add(pip);

      // Cardinal mini interlocking clockwork gear rings
      if (i % 3 === 0) {
        const cog = new THREE.Mesh(miniCogGeo, brassMat);
        cog.position.set(Math.sin(ang) * 3.22, 0.24, Math.cos(ang) * 3.22);
        cog.rotation.y = ang;
        freeze(cog);
        this.outerBrassRing.add(cog);
      }
    }
    this.group.add(this.outerBrassRing);

    // ─── Rotating Inner Brass Ring with Escapement Fins & Cardinal Pointers ─
    this.innerBrassRing.position.y = 15.72;
    const innerTorus = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(2.85, 0.085, 10, 40)),
      brassMat
    );
    innerTorus.rotation.x = Math.PI / 2;
    freeze(innerTorus);
    this.innerBrassRing.add(innerTorus);

    const innerUpperRim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(2.92, 0.04, 8, 40)),
      ironMat
    );
    innerUpperRim.rotation.x = Math.PI / 2;
    innerUpperRim.position.y = 0.2;
    freeze(innerUpperRim);
    this.innerBrassRing.add(innerUpperRim);

    const spokeGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.55, 0.08));
    const pointerGeo = this.trackGeo(new THREE.OctahedronGeometry(0.16, 0));
    const innerRatchetInst = new THREE.InstancedMesh(
      this.trackGeo(new THREE.BoxGeometry(0.08, 0.14, 0.14)),
      brassMat,
      24
    );
    for (let i = 0; i < 24; i++) {
      const ang = (i / 24) * Math.PI * 2;
      dummy.position.set(Math.sin(ang) * 2.78, 0.08, Math.cos(ang) * 2.78);
      dummy.rotation.set(0, ang, 0.38);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      innerRatchetInst.setMatrixAt(i, dummy.matrix);
    }
    innerRatchetInst.instanceMatrix.needsUpdate = true;
    freeze(innerRatchetInst);
    this.innerBrassRing.add(innerRatchetInst);

    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(spokeGeo, brassMat);
      spoke.position.set(Math.sin(ang) * 2.85, 0, Math.cos(ang) * 2.85);
      spoke.rotation.z = 0.25;
      spoke.rotation.y = ang;
      freeze(spoke);
      this.innerBrassRing.add(spoke);

      if (i % 2 === 0) {
        const ptr = new THREE.Mesh(pointerGeo, brassMat);
        ptr.position.set(Math.sin(ang) * 3.05, 0.18, Math.cos(ang) * 3.05);
        ptr.rotation.y = ang;
        ptr.scale.set(0.65, 0.65, 1.8);
        freeze(ptr);
        this.innerBrassRing.add(ptr);
      }
    }
    this.group.add(this.innerBrassRing);

    // ─── 7. Steep Pitched Slate Roof with Snow Cap & Dormers ────────────────
    const roofBaseCornice = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.95, 2.75, 0.35, 8)), darkWoodMat);
    roofBaseCornice.position.y = 16.22;
    freeze(roofBaseCornice);
    this.group.add(roofBaseCornice);

    const roofCone = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(3.65, 4.15, 4)), slateMat);
    roofCone.position.y = 18.28;
    roofCone.rotation.y = Math.PI / 4;
    roofCone.castShadow = true;
    roofCone.receiveShadow = true;
    freeze(roofCone);
    this.group.add(roofCone);

    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(3.72, 1.85, 4)), snowMat);
    roofSnow.position.y = 19.5;
    roofSnow.rotation.y = Math.PI / 4;
    freeze(roofSnow);
    this.group.add(roofSnow);

    const eaveSnowGeo = this.trackGeo(new THREE.BoxGeometry(5.25, 0.22, 0.52));
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const es = new THREE.Mesh(eaveSnowGeo, snowMat);
      es.position.set(Math.sin(ang) * 2.48, 16.38, Math.cos(ang) * 2.48);
      es.rotation.y = ang;
      freeze(es);
      this.group.add(es);

      const dormer = new THREE.Group();
      dormer.rotation.y = ang;
      const dBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 1.0, 0.9)), darkWoodMat);
      dBox.position.set(0, 17.42, 1.55);
      freeze(dBox);
      dormer.add(dBox);
      const dGlass = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.54, 0.62)), this.warmWindowMat);
      dGlass.position.set(0, 17.42, 2.01);
      freeze(dGlass);
      dormer.add(dGlass);
      const dRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.75, 0.62, 4)), snowMat);
      dRoof.position.set(0, 18.18, 1.55);
      dRoof.rotation.y = Math.PI / 4;
      freeze(dRoof);
      dormer.add(dRoof);
      freeze(dormer);
      this.group.add(dormer);
    }

    // ─── 8. Spire & Glowing Top Star Beacon ─────────────────────────────────
    const spire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.22, 1.55, 10)), brassMat);
    spire.position.y = 20.72;
    freeze(spire);
    this.group.add(spire);

    const spireOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), brassMat);
    spireOrb.position.y = 20.22;
    freeze(spireOrb);
    this.group.add(spireOrb);

    this.starBeacon.position.y = 21.82;
    const starCore = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.52, 0)), this.starMat);
    freeze(starCore);
    this.starBeacon.add(starCore);

    const rayGeo = this.trackGeo(new THREE.OctahedronGeometry(0.18, 0));
    const rayDirs: [number, number, number][] = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    for (const [rx, ry, rz] of rayDirs) {
      const ray = new THREE.Mesh(rayGeo, this.starMat);
      ray.scale.set(rx ? 3.2 : 0.75, ry ? 3.6 : 0.75, rz ? 3.2 : 0.75);
      ray.position.set(rx * 0.42, ry * 0.42, rz * 0.42);
      freeze(ray);
      this.starBeacon.add(ray);
    }

    const halo = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.95, 0.045, 8, 28)),
      this.ringPipMat
    );
    freeze(halo);
    this.starBeacon.add(halo);
    this.group.add(this.starBeacon);
  }

  private renderLedScreen(snapshot: CountdownSnapshot, isCelebrating: boolean, pulsePhase: number): void {
    const ctx = this.ledCtx;
    const w = SCREEN_PX_W;
    const h = SCREEN_PX_H;
    const celebrate = snapshot.isNewYear || isCelebrating;

    // Editorial Craft palette backdrop (#14171C, #1C2128, #F4EFE6, #D4A259, #2D5447, #C24136)
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (celebrate) {
      bg.addColorStop(0, '#2B1813');
      bg.addColorStop(0.5, '#14171C');
      bg.addColorStop(1, '#2D1C14');
    } else if (snapshot.isFinalMinute) {
      bg.addColorStop(0, '#2C1414');
      bg.addColorStop(0.5, '#14171C');
      bg.addColorStop(1, '#241214');
    } else {
      bg.addColorStop(0, '#1C2128');
      bg.addColorStop(0.5, '#14171C');
      bg.addColorStop(1, '#1A2622');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle crisp LED matrix scanlines
    ctx.fillStyle = 'rgba(244, 239, 230, 0.025)';
    for (let y = 0; y < h; y += 8) {
      ctx.fillRect(0, y, w, 1);
    }

    // Double brass editorial border frame
    ctx.strokeStyle = celebrate ? '#D4A259' : snapshot.isFinalMinute ? '#C24136' : '#D4A259';
    ctx.lineWidth = 10;
    drawRoundedRect(ctx, 20, 20, w - 40, h - 40, 24);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(244, 239, 230, 0.35)';
    ctx.lineWidth = 2.5;
    drawRoundedRect(ctx, 36, 36, w - 72, h - 72, 16);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const sansFont = '"Segoe UI", system-ui, sans-serif';
    const monoFont = 'ui-monospace, "Consolas", monospace';
    const safeWidth = w - 132;

    if (celebrate) {
      const flash = Math.sin(pulsePhase * 4) > -0.2;
      ctx.save();
      ctx.strokeStyle = 'rgba(212, 162, 89, 0.25)';
      ctx.lineWidth = 4;
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + pulsePhase * 0.25;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(ang) * 110, h / 2 + Math.sin(ang) * 80);
        ctx.lineTo(w / 2 + Math.cos(ang) * 410, h / 2 + Math.sin(ang) * 215);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = flash ? '#F4EFE6' : '#D4A259';
      ctx.shadowColor = '#D4A259';
      ctx.shadowBlur = 24;
      drawFittedText(ctx, 'MUTLU YILLAR NİLFCON 2027!', w / 2, h / 2 - 22, safeWidth, 74, 'bold', sansFont, 32);
      ctx.shadowBlur = 0;

      ctx.fillStyle = 'rgba(212, 162, 89, 0.18)';
      drawRoundedRect(ctx, 220, h - 118, w - 440, 58, 12);
      ctx.fill();
      ctx.fillStyle = '#F4EFE6';
      drawFittedText(
        ctx,
        `TÜRKİYE SAATİ  ${snapshot.turkeyClockText}  UTC+3`,
        w / 2,
        h - 89,
        w - 470,
        30,
        '600',
        monoFont,
        18
      );
    } else if (snapshot.isFinalTenSeconds) {
      const totalSec = Math.max(0, Math.ceil(snapshot.remainingMs / 1000));
      ctx.fillStyle = '#C24136';
      drawFittedText(ctx, 'SON SANİYELER!', w / 2, 102, safeWidth, 50, 'bold', sansFont, 26);

      ctx.fillStyle = '#F4EFE6';
      ctx.shadowColor = '#C24136';
      ctx.shadowBlur = 32;
      drawFittedText(ctx, String(totalSec), w / 2, h / 2 + 12, safeWidth, 236, 'bold', monoFont, 96);
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#D4A259';
      drawFittedText(ctx, 'NİLFCON 2027', w / 2, h - 86, safeWidth, 34, 'bold', sansFont, 20);
    } else {
      // Crisp editorial header
      ctx.fillStyle = '#D4A259';
      drawFittedText(ctx, '★  NİLFCON YILBAŞI 2027  ★', w / 2, 98, safeWidth, 40, 'bold', sansFont, 22);

      // Subtle divider rule
      ctx.strokeStyle = 'rgba(212, 162, 89, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(120, 140);
      ctx.lineTo(w - 120, 140);
      ctx.stroke();

      const pad = (n: number) => String(n).padStart(2, '0');
      const hasDays = snapshot.days > 0;
      const digits = hasDays
        ? `${pad(snapshot.days)} : ${pad(snapshot.hours)} : ${pad(snapshot.minutes)} : ${pad(snapshot.seconds)}`
        : `${pad(snapshot.hours)} : ${pad(snapshot.minutes)} : ${pad(snapshot.seconds)}`;
      const labels = hasDays ? ['GÜN', 'SAAT', 'DAK', 'SAN'] : ['SAAT', 'DAK', 'SAN'];

      ctx.shadowColor = snapshot.isFinalMinute ? '#C24136' : 'rgba(212, 162, 89, 0.65)';
      ctx.shadowBlur = 20;
      ctx.fillStyle = snapshot.isFinalMinute ? '#FF9B8C' : '#F4EFE6';
      const usedPx = drawFittedText(
        ctx,
        digits,
        w / 2,
        h / 2 - 14,
        safeWidth,
        hasDays ? 128 : 158,
        'bold',
        monoFont,
        52
      );
      ctx.shadowBlur = 0;

      // Measure actual digit string width to align GÜN / SAAT / DAK / SAN precisely
      ctx.font = `bold ${usedPx}px ${monoFont}`;
      const renderedW = ctx.measureText(digits).width;
      const segmentStep = renderedW / labels.length;
      const startX = w / 2 - renderedW / 2 + segmentStep / 2;

      ctx.fillStyle = '#D4A259';
      const labelFontSize = Math.min(30, Math.max(20, Math.round(usedPx * 0.24)));
      ctx.font = `700 ${labelFontSize}px ${sansFont}`;
      labels.forEach((lbl, idx) => {
        ctx.fillText(lbl, startX + idx * segmentStep, h / 2 + 84);
      });

      // Authoritative Turkey Time footer pill
      ctx.fillStyle = 'rgba(45, 84, 71, 0.42)';
      drawRoundedRect(ctx, 210, h - 116, w - 420, 56, 12);
      ctx.fill();
      ctx.strokeStyle = 'rgba(212, 162, 89, 0.55)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#F4EFE6';
      drawFittedText(
        ctx,
        `TR SAATİ  ${snapshot.turkeyClockText}  UTC+3`,
        w / 2,
        h - 88,
        w - 460,
        30,
        '600',
        monoFont,
        18
      );
    }

    this.ledTexture.needsUpdate = true;
  }

  public update(
    dt: number,
    serverNowMs: number,
    nightFactor: number,
    isCelebrating = false
  ): void {
    this.elapsed += dt;
    const nf = Math.max(0, Math.min(1, nightFactor));
    const snapshot = getCountdownSnapshot(serverNowMs);
    const celebrate = snapshot.isNewYear || isCelebrating;

    const flashBucket = celebrate ? Math.floor(this.elapsed * 3) : 0;
    const drawKey = `${snapshot.formatted}|${snapshot.turkeyClockText}|${celebrate ? 1 : 0}|${flashBucket}`;
    if (drawKey !== this.lastDrawKey) {
      this.lastDrawKey = drawKey;
      this.renderLedScreen(snapshot, isCelebrating, this.elapsed);
    }

    const ringSpeed = celebrate ? 1.8 : snapshot.isFinalMinute ? 0.95 : 0.28;
    this.outerBrassRing.rotation.y += dt * ringSpeed;
    this.innerBrassRing.rotation.y -= dt * ringSpeed * 1.35;

    this.starBeacon.rotation.y += dt * (celebrate ? 2.4 : 0.65);
    const starPulse = celebrate
      ? 1.15 + Math.sin(this.elapsed * 8.0) * 0.16
      : 1.0 + Math.sin(this.elapsed * 2.2) * 0.04;
    this.starBeacon.scale.setScalar(starPulse);

    this.starMat.emissiveIntensity = celebrate
      ? 3.8 + Math.sin(this.elapsed * 10) * 1.2
      : 1.6 + nf * 1.8;
    this.starLight.intensity = celebrate
      ? 7.5 + Math.sin(this.elapsed * 8) * 2.5
      : 1.4 + nf * 4.2;

    this.warmWindowMat.emissiveIntensity = 0.25 + nf * 1.7;
    this.ringPipMat.emissiveIntensity = celebrate
      ? 3.0 + Math.sin(this.elapsed * 6) * 0.8
      : 0.45 + nf * 1.8;
    this.ledMaterial.emissiveIntensity = 0.95 + nf * 0.52;

    for (const wl of this.screenWashLights) {
      wl.intensity = 0.4 + nf * 1.85;
    }
  }

  public dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.screenWashLights.length = 0;
    this.nightLightMaterials.length = 0;
  }
}
