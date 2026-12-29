import * as THREE from 'three';
import {
  TOWER_POSITION,
  getCountdownSnapshot,
  type CountdownSnapshot,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

const SCREEN_W = 640;
const SCREEN_H = 384;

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

    // Dynamic 4-sided LED CanvasTexture
    this.ledCanvas = document.createElement('canvas');
    this.ledCanvas.width = SCREEN_W;
    this.ledCanvas.height = SCREEN_H;
    this.ledCtx = this.ledCanvas.getContext('2d')!;
    this.ledTexture = new THREE.CanvasTexture(this.ledCanvas);
    this.ledTexture.colorSpace = THREE.SRGBColorSpace;
    this.ledTexture.anisotropy = 4;
    this.textures.push(this.ledTexture);

    this.ledMaterial = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.ledTexture,
        emissiveMap: this.ledTexture,
        emissive: new THREE.Color('#ffffff'),
        emissiveIntensity: 1.35,
        roughness: 0.22,
        metalness: 0.15,
        toneMapped: false,
      })
    );

    this.warmWindowMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffe0a3',
        emissive: new THREE.Color('#ffaa42'),
        emissiveIntensity: 1.5,
        roughness: 0.28,
        metalness: 0.05,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.warmWindowMat);

    this.starMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#fff6cc',
        emissive: new THREE.Color('#ffd358'),
        emissiveIntensity: 2.8,
        roughness: 0.15,
        metalness: 0.85,
        toneMapped: false,
      })
    );

    this.ringPipMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#ffe9aa',
        emissive: new THREE.Color('#ffbf47'),
        emissiveIntensity: 1.9,
        roughness: 0.2,
        metalness: 0.4,
        toneMapped: false,
      })
    );
    this.nightLightMaterials.push(this.ringPipMat);

    this.starLight = new THREE.PointLight('#ffd270', 4.5, 36, 1.5);
    this.starLight.position.set(0, 22.0, 0);
    this.group.add(this.starLight);

    this.buildArchitecture();
    this.renderLedScreen(getCountdownSnapshot(Date.now()), false, 0);

    // Register tower collision footprint matching stepped stone plinth
    collision?.addBox({
      id: 'countdown_tower_base',
      minX: TOWER_POSITION.x - 4.35,
      maxX: TOWER_POSITION.x + 4.35,
      minZ: TOWER_POSITION.z - 4.35,
      maxZ: TOWER_POSITION.z + 4.35,
      maxY: 22.5,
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
        color: '#20262e',
        roughness: 0.45,
        metalness: 0.78,
      })
    );

    // ─── 1. Multi-tier Stone Plinth (y = 0 .. 1.9m) ─────────────────────────
    const step1 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(8.8, 0.55, 8.8)), stoneMat);
    step1.position.y = 0.275;
    step1.castShadow = true;
    step1.receiveShadow = true;
    this.group.add(step1);

    const step2 = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.7, 0.55, 7.7)), stoneMat);
    step2.position.y = 0.825;
    step2.castShadow = true;
    step2.receiveShadow = true;
    this.group.add(step2);

    const plinthCore = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.7, 0.8, 6.7)), stoneMat);
    plinthCore.position.y = 1.5;
    plinthCore.castShadow = true;
    plinthCore.receiveShadow = true;
    this.group.add(plinthCore);

    // Snow cushions on step corners
    const snowStripGeo = this.trackGeo(new THREE.BoxGeometry(8.9, 0.08, 0.5));
    for (let i = 0; i < 4; i++) {
      const strip = new THREE.Mesh(snowStripGeo, snowMat);
      const ang = (i * Math.PI) / 2;
      strip.rotation.y = ang;
      strip.position.set(Math.sin(ang) * 4.18, 0.57, Math.cos(ang) * 4.18);
      this.group.add(strip);
    }

    // 4 ornate corner brass-capped bollards
    const bollardGeo = this.trackGeo(new THREE.CylinderGeometry(0.2, 0.28, 1.15, 8));
    const finialGeo = this.trackGeo(new THREE.SphereGeometry(0.18, 10, 8));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const bx = sx * 3.85;
        const bz = sz * 3.85;
        const bollard = new THREE.Mesh(bollardGeo, stoneMat);
        bollard.position.set(bx, 1.12, bz);
        bollard.castShadow = true;
        this.group.add(bollard);

        const cap = new THREE.Mesh(finialGeo, brassMat);
        cap.position.set(bx, 1.78, bz);
        this.group.add(cap);
      }
    }

    // ─── 2. Lower Masonry & Timber Arch Hall (y = 1.9 .. 7.8m) ──────────────
    const lowerHall = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 5.9, 5.6)), stoneMat);
    lowerHall.position.y = 4.85;
    lowerHall.castShadow = true;
    lowerHall.receiveShadow = true;
    this.group.add(lowerHall);

    // Heavy dark timber corner pilasters & mid horizontal bands
    const cornerPillarGeo = this.trackGeo(new THREE.BoxGeometry(0.68, 6.1, 0.68));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const pillar = new THREE.Mesh(cornerPillarGeo, darkWoodMat);
        pillar.position.set(sx * 2.75, 4.9, sz * 2.75);
        pillar.castShadow = true;
        this.group.add(pillar);

        // Brass strap collar
        const strap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.76, 0.16, 0.76)), brassMat);
        strap.position.set(sx * 2.75, 3.8, sz * 2.75);
        this.group.add(strap);
      }
    }

    // Arched glowing stained-amber windows & brass portals on all 4 facades
    const portalFrameGeo = this.trackGeo(new THREE.BoxGeometry(2.3, 3.6, 0.32));
    const windowGlassGeo = this.trackGeo(new THREE.BoxGeometry(1.72, 2.95, 0.14));
    const archTopGeo = this.trackGeo(new THREE.CircleGeometry(0.86, 16, 0, Math.PI));
    const archTrimGeo = this.trackGeo(new THREE.TorusGeometry(0.95, 0.11, 8, 18, Math.PI));
    const mullionVGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 3.4, 0.2));
    const mullionHGeo = this.trackGeo(new THREE.BoxGeometry(1.85, 0.08, 0.2));

    for (let side = 0; side < 4; side++) {
      const facade = new THREE.Group();
      facade.rotation.y = (side * Math.PI) / 2;

      const frame = new THREE.Mesh(portalFrameGeo, darkWoodMat);
      frame.position.set(0, 3.85, 2.82);
      frame.castShadow = true;
      facade.add(frame);

      const glass = new THREE.Mesh(windowGlassGeo, this.warmWindowMat);
      glass.position.set(0, 3.65, 2.89);
      facade.add(glass);

      const archGlass = new THREE.Mesh(archTopGeo, this.warmWindowMat);
      archGlass.position.set(0, 5.12, 2.97);
      facade.add(archGlass);

      const trim = new THREE.Mesh(archTrimGeo, brassMat);
      trim.position.set(0, 5.12, 2.98);
      facade.add(trim);

      const mv = new THREE.Mesh(mullionVGeo, darkWoodMat);
      mv.position.set(0, 3.85, 2.95);
      facade.add(mv);

      for (const my of [3.2, 4.25, 5.1]) {
        const mh = new THREE.Mesh(mullionHGeo, darkWoodMat);
        mh.position.set(0, my, 2.95);
        facade.add(mh);
      }

      // Decorative NilfCon crest medallion above arch
      const crest = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.45, 0.45, 0.14, 16)), brassMat);
      crest.rotation.x = Math.PI / 2;
      crest.position.set(0, 6.72, 2.92);
      facade.add(crest);

      this.group.add(facade);
    }

    // Mid-level projecting cornice & snow ledge (y = 7.8m)
    const midCornice = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(6.8, 0.48, 6.8)), stoneMat);
    midCornice.position.y = 7.95;
    midCornice.castShadow = true;
    midCornice.receiveShadow = true;
    this.group.add(midCornice);

    const midSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(7.0, 0.14, 7.0)), snowMat);
    midSnow.position.y = 8.24;
    this.group.add(midSnow);

    // Wrought-iron balcony railing wrapping the mid ledge
    const railBarGeo = this.trackGeo(new THREE.BoxGeometry(6.5, 0.08, 0.08));
    const railPostGeo = this.trackGeo(new THREE.BoxGeometry(0.08, 0.85, 0.08));
    for (let side = 0; side < 4; side++) {
      const rg = new THREE.Group();
      rg.rotation.y = (side * Math.PI) / 2;
      const topBar = new THREE.Mesh(railBarGeo, ironMat);
      topBar.position.set(0, 9.0, 3.22);
      rg.add(topBar);
      for (let p = -3; p <= 3; p++) {
        const post = new THREE.Mesh(railPostGeo, ironMat);
        post.position.set(p * 1.02, 8.6, 3.22);
        rg.add(post);
      }
      this.group.add(rg);
    }

    // ─── 3. Upper Belfry Shaft & 4-Sided LED Countdown Screens (y = 8.2 .. 14.5m) ─
    const upperShaft = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.75, 6.2, 4.75)), plasterMat);
    upperShaft.position.y = 11.3;
    upperShaft.castShadow = true;
    upperShaft.receiveShadow = true;
    this.group.add(upperShaft);

    // 4 arched timber & brass corner columns rising into upper gallery
    const tallColGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.34, 6.45, 10));
    const tallColTrimGeo = this.trackGeo(new THREE.CylinderGeometry(0.39, 0.39, 0.22, 10));
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        const cx = sx * 2.48;
        const cz = sz * 2.48;
        const col = new THREE.Mesh(tallColGeo, darkWoodMat);
        col.position.set(cx, 11.35, cz);
        col.castShadow = true;
        this.group.add(col);

        for (const ty of [8.6, 11.4, 14.2]) {
          const ring = new THREE.Mesh(tallColTrimGeo, brassMat);
          ring.position.set(cx, ty, cz);
          this.group.add(ring);
        }
      }
    }

    // 4-sided high-contrast LED countdown display frames
    const bezelGeo = this.trackGeo(new THREE.BoxGeometry(4.25, 2.72, 0.24));
    const brassBorderGeo = this.trackGeo(new THREE.BoxGeometry(4.42, 2.88, 0.14));
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(3.96, 2.38));
    const hoodGeo = this.trackGeo(new THREE.BoxGeometry(4.55, 0.24, 0.58));
    const hoodSnowGeo = this.trackGeo(new THREE.BoxGeometry(4.6, 0.12, 0.54));

    for (let side = 0; side < 4; side++) {
      const sg = new THREE.Group();
      sg.rotation.y = (side * Math.PI) / 2;

      const brassFrame = new THREE.Mesh(brassBorderGeo, brassMat);
      brassFrame.position.set(0, 11.55, 2.42);
      sg.add(brassFrame);

      const bezel = new THREE.Mesh(bezelGeo, ironMat);
      bezel.position.set(0, 11.55, 2.46);
      sg.add(bezel);

      const screen = new THREE.Mesh(screenGeo, this.ledMaterial);
      screen.position.set(0, 11.55, 2.6);
      sg.add(screen);

      // Protective pitched snow hood over each LED screen
      const hood = new THREE.Mesh(hoodGeo, darkWoodMat);
      hood.position.set(0, 13.06, 2.65);
      hood.rotation.x = 0.22;
      sg.add(hood);

      const hoodSnow = new THREE.Mesh(hoodSnowGeo, snowMat);
      hoodSnow.position.set(0, 13.21, 2.66);
      hoodSnow.rotation.x = 0.22;
      sg.add(hoodSnow);

      // Subtle glowing wash light on north & south faces (2 lights total for perf)
      if (side === 0 || side === 2) {
        const wl = new THREE.PointLight('#ffbd63', 1.8, 16, 2);
        wl.position.set(0, 11.55, 3.8);
        sg.add(wl);
        this.screenWashLights.push(wl);
      }

      this.group.add(sg);
    }

    // ─── 4. Upper Gallery & Rotating Antique Brass Progress Ring (y = 14.4 .. 16.3m) ─
    const upperCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.8, 0.42, 5.8)), stoneMat);
    upperCap.position.y = 14.55;
    upperCap.castShadow = true;
    this.group.add(upperCap);

    const upperSnow = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.95, 0.14, 5.95)), snowMat);
    upperSnow.position.y = 14.82;
    this.group.add(upperSnow);

    const galleryDrum = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.15, 2.25, 1.55, 8)), plasterMat);
    galleryDrum.position.y = 15.6;
    galleryDrum.castShadow = true;
    this.group.add(galleryDrum);

    // 8 slender brass gallery arches/columns
    const colGeo = this.trackGeo(new THREE.CylinderGeometry(0.11, 0.13, 1.65, 8));
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const col = new THREE.Mesh(colGeo, brassMat);
      col.position.set(Math.sin(ang) * 2.55, 15.6, Math.cos(ang) * 2.55);
      this.group.add(col);
    }

    // Outer rotating antique brass progress ring
    this.outerBrassRing.position.y = 15.72;
    const outerTorus = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(3.25, 0.14, 12, 48)),
      brassMat
    );
    outerTorus.rotation.x = Math.PI / 2;
    this.outerBrassRing.add(outerTorus);

    const tickGeo = this.trackGeo(new THREE.BoxGeometry(0.16, 0.34, 0.18));
    const pipGeo = this.trackGeo(new THREE.SphereGeometry(0.11, 8, 6));
    for (let i = 0; i < 12; i++) {
      const ang = (i / 12) * Math.PI * 2;
      const tx = Math.sin(ang) * 3.25;
      const tz = Math.cos(ang) * 3.25;

      const tick = new THREE.Mesh(tickGeo, brassMat);
      tick.position.set(tx, 0, tz);
      tick.rotation.y = ang;
      this.outerBrassRing.add(tick);

      const pip = new THREE.Mesh(pipGeo, this.ringPipMat);
      pip.position.set(Math.sin(ang) * 3.46, 0, Math.cos(ang) * 3.46);
      this.outerBrassRing.add(pip);
    }
    this.group.add(this.outerBrassRing);

    // Inner counter-rotating filigree ring
    this.innerBrassRing.position.y = 15.95;
    const innerTorus = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(2.85, 0.075, 10, 40)),
      brassMat
    );
    innerTorus.rotation.x = Math.PI / 2;
    innerTorus.rotation.y = 0.2;
    this.innerBrassRing.add(innerTorus);
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const spoke = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.08, 0.55, 0.08)), brassMat);
      spoke.position.set(Math.sin(ang) * 2.85, 0, Math.cos(ang) * 2.85);
      spoke.rotation.z = 0.25;
      spoke.rotation.y = ang;
      this.innerBrassRing.add(spoke);
    }
    this.group.add(this.innerBrassRing);

    // ─── 5. Steep Pitched Slate Roof with Snow Cap & Dormers (y = 16.3 .. 20.4m) ─
    const roofBaseCornice = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(2.95, 2.75, 0.35, 8)), darkWoodMat);
    roofBaseCornice.position.y = 16.45;
    this.group.add(roofBaseCornice);

    const roofCone = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(3.65, 4.15, 4)), slateMat);
    roofCone.position.y = 18.5;
    roofCone.rotation.y = Math.PI / 4;
    roofCone.castShadow = true;
    roofCone.receiveShadow = true;
    this.group.add(roofCone);

    // Overhanging sculpted snow cap on pitched roof
    const roofSnow = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(3.72, 1.85, 4)), snowMat);
    roofSnow.position.y = 19.72;
    roofSnow.rotation.y = Math.PI / 4;
    this.group.add(roofSnow);

    const eaveSnowGeo = this.trackGeo(new THREE.BoxGeometry(5.25, 0.22, 0.52));
    for (let i = 0; i < 4; i++) {
      const ang = (i * Math.PI) / 2;
      const es = new THREE.Mesh(eaveSnowGeo, snowMat);
      es.position.set(Math.sin(ang) * 2.48, 16.6, Math.cos(ang) * 2.48);
      es.rotation.y = ang;
      this.group.add(es);

      // Charming lit dormer windows peeking out of roof slopes
      const dormer = new THREE.Group();
      dormer.rotation.y = ang;
      const dBox = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 1.0, 0.9)), darkWoodMat);
      dBox.position.set(0, 17.65, 1.55);
      dormer.add(dBox);
      const dGlass = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(0.54, 0.62)), this.warmWindowMat);
      dGlass.position.set(0, 17.65, 2.01);
      dormer.add(dGlass);
      const dRoof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(0.75, 0.62, 4)), snowMat);
      dRoof.position.set(0, 18.4, 1.55);
      dRoof.rotation.y = Math.PI / 4;
      dormer.add(dRoof);
      this.group.add(dormer);
    }

    // ─── 6. Spire & Glowing Top Star Beacon (y = 20.4 .. 22.8m) ─────────────
    const spire = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.06, 0.22, 1.55, 10)), brassMat);
    spire.position.y = 20.95;
    this.group.add(spire);

    const spireOrb = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.28, 12, 10)), brassMat);
    spireOrb.position.y = 20.45;
    this.group.add(spireOrb);

    // Multi-point 3D glowing star beacon
    this.starBeacon.position.y = 22.05;
    const starCore = new THREE.Mesh(this.trackGeo(new THREE.OctahedronGeometry(0.52, 0)), this.starMat);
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
      this.starBeacon.add(ray);
    }

    const halo = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.95, 0.045, 8, 28)),
      this.ringPipMat
    );
    this.starBeacon.add(halo);
    this.group.add(this.starBeacon);
  }

  private renderLedScreen(snapshot: CountdownSnapshot, isCelebrating: boolean, pulsePhase: number): void {
    const ctx = this.ledCtx;
    const w = SCREEN_W;
    const h = SCREEN_H;
    const celebrate = snapshot.isNewYear || isCelebrating;

    // Deep obsidian-navy LED backdrop gradient
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    if (celebrate) {
      bg.addColorStop(0, '#2a1308');
      bg.addColorStop(0.5, '#190d0a');
      bg.addColorStop(1, '#2d1607');
    } else if (snapshot.isFinalMinute) {
      bg.addColorStop(0, '#2a0b10');
      bg.addColorStop(0.5, '#13070b');
      bg.addColorStop(1, '#240a0e');
    } else {
      bg.addColorStop(0, '#0d1829');
      bg.addColorStop(0.5, '#09101c');
      bg.addColorStop(1, '#141e30');
    }
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle LED scanline/dot grid texture
    ctx.fillStyle = 'rgba(255,255,255,0.03)';
    for (let y = 0; y < h; y += 8) {
      ctx.fillRect(0, y, w, 1);
    }

    // Ornate golden outer border frame
    ctx.strokeStyle = celebrate ? '#ffd566' : snapshot.isFinalMinute ? '#ff6f5c' : '#d4a259';
    ctx.lineWidth = 8;
    drawRoundedRect(ctx, 14, 14, w - 28, h - 28, 18);
    ctx.stroke();

    ctx.strokeStyle = 'rgba(255,230,170,0.4)';
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, 26, 26, w - 52, h - 52, 12);
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (celebrate) {
      // Sparkling festive burst lines
      const flash = Math.sin(pulsePhase * 4) > -0.2;
      ctx.save();
      ctx.strokeStyle = 'rgba(255,212,92,0.28)';
      ctx.lineWidth = 3;
      for (let i = 0; i < 16; i++) {
        const ang = (i / 16) * Math.PI * 2 + pulsePhase * 0.25;
        ctx.beginPath();
        ctx.moveTo(w / 2 + Math.cos(ang) * 70, h / 2 + Math.sin(ang) * 55);
        ctx.lineTo(w / 2 + Math.cos(ang) * 260, h / 2 + Math.sin(ang) * 160);
        ctx.stroke();
      }
      ctx.restore();

      ctx.fillStyle = flash ? '#ffe27a' : '#ffbf47';
      ctx.shadowColor = '#ffaa2b';
      ctx.shadowBlur = 24;
      ctx.font = 'bold 58px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('MUTLU YILLAR', w / 2, h / 2 - 42);
      ctx.font = 'bold 72px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('NİLFCON 2027!', w / 2, h / 2 + 44);
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#f5e1b8';
      ctx.font = '600 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(`TÜRKİYE SAATİ: ${snapshot.turkeyClockText} (UTC+3)`, w / 2, h - 54);
    } else if (snapshot.isFinalTenSeconds) {
      const totalSec = Math.max(0, Math.ceil(snapshot.remainingMs / 1000));
      ctx.fillStyle = '#ff8a6b';
      ctx.font = 'bold 34px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('SON SANİYELER!', w / 2, 74);

      ctx.fillStyle = '#ffe599';
      ctx.shadowColor = '#ff5a36';
      ctx.shadowBlur = 32;
      ctx.font = 'bold 168px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(String(totalSec), w / 2, h / 2 + 12);
      ctx.shadowBlur = 0;

      ctx.fillStyle = '#d4a259';
      ctx.font = '600 24px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('NİLFCON 2027', w / 2, h - 56);
    } else {
      // Header bar
      ctx.fillStyle = '#d4a259';
      ctx.font = 'bold 28px "Segoe UI", system-ui, sans-serif';
      ctx.fillText('★ NİLFCON YILBAŞI 2027 ★', w / 2, 68);

      const pad = (n: number) => String(n).padStart(2, '0');
      const hasDays = snapshot.days > 0;
      const digits = hasDays
        ? `${pad(snapshot.days)} : ${pad(snapshot.hours)} : ${pad(snapshot.minutes)} : ${pad(snapshot.seconds)}`
        : `${pad(snapshot.hours)} : ${pad(snapshot.minutes)} : ${pad(snapshot.seconds)}`;
      const labels = hasDays
        ? ['GÜN', 'SAAT', 'DAK', 'SAN']
        : ['SAAT', 'DAK', 'SAN'];

      ctx.shadowColor = snapshot.isFinalMinute ? '#ff4e38' : '#ffb94d';
      ctx.shadowBlur = 18;
      ctx.fillStyle = snapshot.isFinalMinute ? '#ff9980' : '#ffefcf';
      ctx.font = hasDays
        ? 'bold 84px ui-monospace, "Consolas", monospace'
        : 'bold 104px ui-monospace, "Consolas", monospace';
      ctx.fillText(digits, w / 2, h / 2 - 4);
      ctx.shadowBlur = 0;

      // Turkish sub-labels aligned below digits
      ctx.fillStyle = '#b9c6d8';
      ctx.font = '600 21px "Segoe UI", system-ui, sans-serif';
      const spacing = hasDays ? 132 : 162;
      const startX = w / 2 - ((labels.length - 1) * spacing) / 2;
      labels.forEach((lbl, idx) => {
        ctx.fillText(lbl, startX + idx * spacing, h / 2 + 66);
      });

      // Live Turkey Time footer (UTC+3 authoritative)
      ctx.fillStyle = 'rgba(212, 162, 89, 0.2)';
      drawRoundedRect(ctx, 130, h - 84, w - 260, 44, 10);
      ctx.fill();

      ctx.fillStyle = '#ffd996';
      ctx.font = '600 22px ui-monospace, "Consolas", monospace';
      ctx.fillText(`TR SAATİ  ${snapshot.turkeyClockText}  UTC+3`, w / 2, h - 62);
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

    // Redraw LED canvas only when displayed state/second changes (or flashing during celebration)
    const flashBucket = celebrate ? Math.floor(this.elapsed * 3) : 0;
    const drawKey = `${snapshot.formatted}|${snapshot.turkeyClockText}|${celebrate ? 1 : 0}|${flashBucket}`;
    if (drawKey !== this.lastDrawKey) {
      this.lastDrawKey = drawKey;
      this.renderLedScreen(snapshot, isCelebrating, this.elapsed);
    }

    // Rotate antique brass clockwork rings
    const ringSpeed = celebrate ? 1.8 : snapshot.isFinalMinute ? 0.95 : 0.28;
    this.outerBrassRing.rotation.y += dt * ringSpeed;
    this.innerBrassRing.rotation.y -= dt * ringSpeed * 1.35;

    // Star beacon shimmer & celebration flare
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
    this.ledMaterial.emissiveIntensity = 0.95 + nf * 0.55;

    for (const wl of this.screenWashLights) {
      wl.intensity = 0.35 + nf * 1.65;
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
