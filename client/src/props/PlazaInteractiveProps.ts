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
  headlightMat: THREE.MeshStandardMaterial;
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
  private treeStarMesh: THREE.Mesh | null = null;
  private treePosition: Vec3 = { x: -17, y: 0, z: -8 };
  private worldAnchors: WorldAnchor[] = [];

  constructor(scene: THREE.Scene, collision: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.scene.add(this.root);

    this.buildGrandChristmasTree();
    this.buildPlazaBenches();
    this.buildFirePits();
    this.buildElectricScooters();
    this.buildVendorStalls();
    this.buildWorldAnchors();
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
      ...this.scooters.map((sc) => ({
        id: sc.id,
        label: 'Elektrikli Scootera Bin',
        position: new THREE.Vector3(sc.position.x, 1.45, sc.position.z),
        kind: 'scooter',
      })),
    ];
  }

  public getWorldAnchors(): WorldAnchor[] {
    return this.worldAnchors.map((a) => ({
      id: a.id,
      label: a.label,
      position: a.position.clone(),
      kind: a.kind,
    }));
  }

  private buildGrandChristmasTree(): void {
    const pos = this.treePosition;
    const tree = new THREE.Group();
    tree.position.set(pos.x, pos.y, pos.z);

    const snowMat = PBRTextureFactory.createMaterial('snow', 2, 2);
    const barkMat = PBRTextureFactory.createMaterial('bark', 1, 2);
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.8, roughness: 0.28 });
    const stoneMat = PBRTextureFactory.createMaterial('stone_wall', 3, 1);

    // Circular raised stone planter bed
    const plinth = new THREE.Mesh(new THREE.CylinderGeometry(3.1, 3.35, 0.55, 24), stoneMat);
    plinth.position.y = 0.275;
    plinth.receiveShadow = true;
    plinth.castShadow = true;
    const snowCap = new THREE.Mesh(new THREE.CylinderGeometry(2.95, 3.05, 0.14, 24), snowMat);
    snowCap.position.y = 0.56;
    tree.add(plinth, snowCap);

    // Trunk
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.62, 1.8, 12), barkMat);
    trunk.position.y = 1.4;
    trunk.castShadow = true;
    tree.add(trunk);

    // Layered pine tiers with slight snow dusting
    const pineMat = new THREE.MeshStandardMaterial({ color: '#1F4A37', roughness: 0.88, metalness: 0.02 });
    const pineDarkMat = new THREE.MeshStandardMaterial({ color: '#17382A', roughness: 0.9, metalness: 0.02 });
    const tiers = [
      { y: 2.5, r: 3.1, h: 2.6 },
      { y: 4.15, r: 2.45, h: 2.4 },
      { y: 5.7, r: 1.9, h: 2.1 },
      { y: 7.05, r: 1.38, h: 1.85 },
      { y: 8.2, r: 0.86, h: 1.45 },
    ];

    const baubleColors = ['#E04338', '#F2C14E', '#7FB7BE', '#F4EFE6'];
    const baubleGeo = new THREE.SphereGeometry(0.14, 12, 10);

    tiers.forEach((t, idx) => {
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(t.r, t.h, 14),
        idx % 2 === 0 ? pineMat : pineDarkMat
      );
      cone.position.y = t.y;
      cone.rotation.y = idx * 0.4;
      cone.castShadow = true;
      cone.receiveShadow = true;
      tree.add(cone);

      // Gold garland torus ring wrapped around each tier
      const garland = new THREE.Mesh(
        new THREE.TorusGeometry(t.r * 0.78, 0.055, 8, 28),
        brassMat
      );
      garland.rotation.x = Math.PI / 2 + 0.06;
      garland.position.y = t.y - t.h * 0.25;
      tree.add(garland);

      // Glowing baubles around outer skirt
      const count = 8 + Math.max(0, 3 - idx) * 2;
      for (let b = 0; b < count; b++) {
        const ang = (b / count) * Math.PI * 2 + idx * 0.55;
        const br = t.r * 0.82;
        const col = baubleColors[(b + idx) % baubleColors.length];
        const bMat = new THREE.MeshStandardMaterial({
          color: col,
          roughness: 0.22,
          metalness: 0.55,
          emissive: col,
          emissiveIntensity: 0.35,
        });
        this.treeBaubles.push(bMat);
        const bauble = new THREE.Mesh(baubleGeo, bMat);
        bauble.position.set(Math.cos(ang) * br, t.y - t.h * 0.3 + (b % 2) * 0.14, Math.sin(ang) * br);
        tree.add(bauble);
      }
    });

    // Radiant star topper
    this.treeStarMat = new THREE.MeshStandardMaterial({
      color: '#FFE082',
      emissive: '#FFC107',
      emissiveIntensity: 1.8,
      roughness: 0.2,
      metalness: 0.8,
    });
    const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.52, 0), this.treeStarMat);
    star.position.y = 9.25;
    star.scale.set(1, 1.3, 0.45);
    this.treeStarMesh = star;
    tree.add(star);

    // Subtle warm tree halo light
    const treeLight = new THREE.PointLight('#FFC966', 3.5, 18, 1.6);
    treeLight.position.set(0, 5.2, 0);
    tree.add(treeLight);

    // Gift boxes piled neatly around base
    const giftDefs = [
      { x: 1.6, z: 1.2, s: 0.72, col: '#C24136', rib: '#D4A259' },
      { x: -1.45, z: 1.3, s: 0.65, col: '#2D5447', rib: '#F4EFE6' },
      { x: 1.8, z: -0.9, s: 0.58, col: '#D4A259', rib: '#C24136' },
      { x: -1.6, z: -1.0, s: 0.8, col: '#6E2630', rib: '#D4A259' },
      { x: 0.2, z: 2.0, s: 0.56, col: '#23344A', rib: '#D4A259' },
      { x: -0.2, z: -1.9, s: 0.62, col: '#C24136', rib: '#F4EFE6' },
    ];
    for (const gd of giftDefs) {
      const box = new THREE.Mesh(
        new THREE.BoxGeometry(gd.s, gd.s * 0.82, gd.s),
        new THREE.MeshStandardMaterial({ color: gd.col, roughness: 0.45 })
      );
      box.position.set(gd.x, 0.62 + gd.s * 0.41, gd.z);
      box.rotation.y = Math.atan2(gd.x, gd.z) + 0.4;
      box.castShadow = true;
      const rib = new THREE.Mesh(
        new THREE.BoxGeometry(gd.s + 0.03, gd.s * 0.84, 0.09),
        new THREE.MeshStandardMaterial({ color: gd.rib, roughness: 0.3, metalness: 0.5 })
      );
      rib.position.copy(box.position);
      rib.rotation.copy(box.rotation);
      tree.add(box, rib);
    }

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
    const ironMat = new THREE.MeshStandardMaterial({ color: '#24292E', roughness: 0.5, metalness: 0.72 });
    const snowMat = PBRTextureFactory.createMaterial('snow', 1, 1);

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

      // Seat planks centered EXACTLY on local z=0 centerline, top surface at y=0.48
      for (const pz of [-0.18, 0.0, 0.18]) {
        const plank = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.075, 0.15), woodMat);
        plank.position.set(0, 0.4425, pz);
        plank.castShadow = true;
        plank.receiveShadow = true;
        bench.add(plank);
      }

      // Backrest planks
      for (const by of [0.69, 0.89]) {
        const back = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.13, 0.06), woodMat);
        back.position.set(0, by, -0.30);
        back.rotation.x = -0.18;
        back.castShadow = true;
        back.receiveShadow = true;
        bench.add(back);
      }

      // Cast-iron legs & snowy armrests
      for (const lx of [-0.88, 0.88]) {
        const legFront = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.44, 0.08), ironMat);
        legFront.position.set(lx, 0.22, 0.18);
        legFront.castShadow = true;
        const legBack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.92, 0.08), ironMat);
        legBack.position.set(lx, 0.46, -0.27);
        legBack.castShadow = true;
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.06, 0.56), ironMat);
        arm.position.set(lx, 0.64, -0.02);
        const armSnow = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.032, 0.46), snowMat);
        armSnow.position.set(lx, 0.68, -0.02);
        bench.add(legFront, legBack, arm, armSnow);
      }

      // Subtle snow dusting along top backrest
      const backSnow = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.038, 0.07), snowMat);
      backSnow.position.set(0, 0.97, -0.33);
      bench.add(backSnow);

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
  }

  private buildFirePits(): void {
    const stoneMat = PBRTextureFactory.createMaterial('stone_wall', 2, 1);
    const logMat = PBRTextureFactory.createMaterial('bark', 1, 1);
    const stoolWoodMat = PBRTextureFactory.createMaterial('wood_dark', 1, 1);

    const locations: Vec3[] = [
      { x: 16, y: 0, z: 18 },
      { x: -16, y: 0, z: 22 },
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
    const bodyColors = ['#2D5447', '#C24136', '#D4A259', '#2D5447', '#385C7A', '#C95A3A'];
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

    const tireMat = new THREE.MeshStandardMaterial({ color: '#1A1E24', roughness: 0.88 });
    const metalMat = new THREE.MeshStandardMaterial({ color: '#2F3640', roughness: 0.35, metalness: 0.72 });
    const brassMat = new THREE.MeshStandardMaterial({ color: '#D4A259', roughness: 0.25, metalness: 0.85 });

    placements.forEach((p, idx) => {
      const grp = new THREE.Group();
      const accentMat = new THREE.MeshStandardMaterial({
        color: bodyColors[idx % bodyColors.length],
        roughness: 0.42,
        metalness: 0.25,
      });

      // Deck
      const deck = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.07, 1.05), accentMat);
      deck.position.set(0, 0.16, 0);
      deck.castShadow = true;
      grp.add(deck);

      // Front & rear wheels
      for (const wz of [-0.46, 0.46]) {
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.08, 16), tireMat);
        wheel.rotation.z = Math.PI / 2;
        wheel.position.set(0, 0.14, wz);
        wheel.castShadow = true;
        grp.add(wheel);

        const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.09, 12), brassMat);
        hub.rotation.z = Math.PI / 2;
        hub.position.set(0, 0.14, wz);
        grp.add(hub);
      }

      // Stem column
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 1.08, 10), metalMat);
      stem.position.set(0, 0.68, 0.42);
      stem.rotation.x = -0.14;
      stem.castShadow = true;
      grp.add(stem);

      // Handlebar + grips
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.62, 10), metalMat);
      bar.rotation.z = Math.PI / 2;
      bar.position.set(0, 1.19, 0.34);
      grp.add(bar);
      for (const gx of [-0.27, 0.27]) {
        const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.14, 10), accentMat);
        grip.rotation.z = Math.PI / 2;
        grip.position.set(gx, 1.19, 0.34);
        grp.add(grip);
      }

      // Headlight
      const headlightMat = new THREE.MeshStandardMaterial({
        color: '#FFF4C4',
        emissive: '#FFE8A3',
        emissiveIntensity: 0.9,
        roughness: 0.15,
      });
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.055, 10, 8), headlightMat);
      lamp.position.set(0, 1.09, 0.43);
      grp.add(lamp);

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
        headlightMat,
      });
    });
  }

  private buildVendorStalls(): void {
    const woodMat = PBRTextureFactory.createMaterial('wood_plank', 2, 1);
    const darkWoodMat = PBRTextureFactory.createMaterial('wood_dark', 1, 1);
    const tentMat = PBRTextureFactory.createMaterial('tent_stripe', 2, 1);
    const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.8, roughness: 0.28 });
    const snowMat = PBRTextureFactory.createMaterial('snow', 1, 1);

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

      // Counter base
      const base = new THREE.Mesh(new THREE.BoxGeometry(2.6, 1.05, 1.35), woodMat);
      base.position.y = 0.525;
      base.castShadow = true;
      base.receiveShadow = true;
      grp.add(base);

      // Counter top overhang
      const counter = new THREE.Mesh(new THREE.BoxGeometry(2.85, 0.1, 1.55), darkWoodMat);
      counter.position.y = 1.08;
      counter.castShadow = true;
      grp.add(counter);

      // Corner awning posts
      for (const px of [-1.25, 1.25]) {
        for (const pz of [-0.6, 0.6]) {
          const post = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 1.65, 8), darkWoodMat);
          post.position.set(px, 1.88, pz);
          post.castShadow = true;
          grp.add(post);
        }
      }

      // Striped canopy roof + snow lip
      const roof = new THREE.Mesh(new THREE.BoxGeometry(3.05, 0.16, 1.9), tentMat);
      roof.position.set(0, 2.75, 0.05);
      roof.rotation.x = 0.16;
      roof.castShadow = true;
      const roofSnow = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.08, 1.8), snowMat);
      roofSnow.position.set(0, 2.86, 0.05);
      roofSnow.rotation.x = 0.16;
      grp.add(roof, roofSnow);

      // Glowing brass stall lantern hanging under canopy
      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.12, 0.12, 0.24, 8),
        new THREE.MeshStandardMaterial({
          color: '#FFF3C4',
          emissive: accentHex,
          emissiveIntensity: 1.5,
          roughness: 0.2,
        })
      );
      lantern.position.set(0, 2.38, 0.55);
      grp.add(lantern);

      const stallLight = new THREE.PointLight(accentHex, 2.2, 9, 2);
      stallLight.position.set(0, 2.2, 0.8);
      grp.add(stallLight);

      // Decorative accent bowl / kettle / boxes on counter
      const accentMat = new THREE.MeshStandardMaterial({ color: accentHex, roughness: 0.45 });
      if (id === 'stall_cekirdek') {
        const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.24, 0.22, 12), brassMat);
        bowl.position.set(-0.5, 1.24, 0);
        const conePile = new THREE.Mesh(new THREE.ConeGeometry(0.28, 0.34, 10), new THREE.MeshStandardMaterial({ color: '#E2D1B3', roughness: 0.9 }));
        conePile.position.set(0.55, 1.3, 0);
        grp.add(bowl, conePile);
      } else if (id === 'stall_salep') {
        const copperMat = new THREE.MeshStandardMaterial({ color: '#B87333', roughness: 0.28, metalness: 0.85 });
        const samovar = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.26, 0.58, 14), copperMat);
        samovar.position.set(-0.6, 1.42, 0);
        const samovarCap = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), copperMat);
        samovarCap.position.set(-0.6, 1.72, 0);
        const brazier = new THREE.Mesh(
          new THREE.BoxGeometry(0.85, 0.18, 0.55),
          new THREE.MeshStandardMaterial({ color: '#3B2820', emissive: '#D85A2A', emissiveIntensity: 0.42 })
        );
        brazier.position.set(0.45, 1.22, 0);
        // Classic copper cart spoked wheels on both sides
        const tireMat = new THREE.MeshStandardMaterial({ color: '#1A1E24', roughness: 0.85 });
        for (const wx of [-1.42, 1.42]) {
          const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.44, 0.045, 8, 18), tireMat);
          wheel.rotation.y = Math.PI / 2;
          wheel.position.set(wx, 0.46, 0);
          const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.1, 10), copperMat);
          hub.rotation.z = Math.PI / 2;
          hub.position.set(wx, 0.46, 0);
          grp.add(wheel, hub);
        }
        grp.add(samovar, samovarCap, brazier);
      } else {
        // Equipment & gift stall boxes (maytap / konfeti)
        for (const ox of [-0.65, 0, 0.65]) {
          const box = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.34, 0.42), ox === 0 ? brassMat : accentMat);
          box.position.set(ox, 1.3, 0);
          grp.add(box);
        }
      }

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
      { x: 18, y: 0, z: -4 },
      Math.atan2(POND_POSITION.x - 18, POND_POSITION.z - -4),
      'Çekirdekçi (Taze Çekirdek Al)',
      'refill',
      'cekirdek',
      '#D4A259'
    );
    makeStall(
      'stall_salep',
      { x: -20, y: 0, z: 10 },
      Math.atan2(POND_POSITION.x - -20, POND_POSITION.z - 10),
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

  public getNearestScooter(pos: Vec3, maxDist = 2.8): ScooterRecord | null {
    let best: ScooterRecord | null = null;
    let bestD2 = maxDist * maxDist;
    for (const sc of this.scooters) {
      if (sc.mounted) continue;
      const dx = sc.position.x - pos.x;
      const dz = sc.position.z - pos.z;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD2) {
        bestD2 = d2;
        best = sc;
      }
    }
    return best;
  }

  public mountScooter(id: string): boolean {
    const sc = this.scooters.find((s) => s.id === id);
    if (!sc || sc.mounted) return false;
    sc.mounted = true;
    sc.group.visible = false;
    return true;
  }

  public releaseScooter(id: string, dropPos?: Vec3, dropRotY?: number): void {
    const sc = this.scooters.find((s) => s.id === id);
    if (!sc) return;
    sc.mounted = false;
    if (dropPos) {
      sc.position = { x: dropPos.x, y: 0, z: dropPos.z };
      sc.group.position.set(dropPos.x, 0, dropPos.z);
    } else {
      sc.position = { ...sc.homePosition };
      sc.group.position.set(sc.homePosition.x, 0, sc.homePosition.z);
    }
    if (typeof dropRotY === 'number') {
      sc.rotationY = dropRotY;
      sc.group.rotation.y = dropRotY;
    } else {
      sc.rotationY = sc.homeRotationY;
      sc.group.rotation.y = sc.homeRotationY;
    }
    sc.group.visible = true;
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
          position: { ...sc.position },
        },
        2.6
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

    // Christmas tree twinkling baubles & rotating star
    this.treeBaubles.forEach((mat, i) => {
      const twinkle = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(time * 2.4 + i * 0.9));
      mat.emissiveIntensity = (0.2 + night * 0.9) * twinkle;
    });
    if (this.treeStarMesh && this.treeStarMat) {
      this.treeStarMesh.rotation.y = time * 0.65;
      this.treeStarMat.emissiveIntensity = 1.2 + night * 1.6 + Math.sin(time * 3.2) * 0.35;
    }

    // Scooter headlight glow increases at night
    for (const sc of this.scooters) {
      sc.headlightMat.emissiveIntensity = 0.35 + night * 2.1;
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
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();

    this.scene.remove(this.root);
    this.collision.removeByPrefix('prop_');
  }
}
