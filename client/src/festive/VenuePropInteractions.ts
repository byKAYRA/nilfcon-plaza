import * as THREE from 'three';
import { VENUES, type Vec3 } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export interface VenuePropAnchor {
  id: string;
  kind: 'gong' | 'heavy_bag' | 'stool';
  label: string;
  position: Vec3;
  rotationY?: number;
  radius: number;
}

export class VenuePropInteractions {
  private readonly scene: THREE.Scene;
  private readonly collision?: SpatialCollision;
  private readonly root = new THREE.Group();

  private readonly gongPivot = new THREE.Group();
  private readonly gongMalletPivot = new THREE.Group();
  private readonly bagPivot = new THREE.Group();
  private readonly gongPos: Vec3;
  private readonly bagPos: Vec3;
  private readonly stoolAnchors: VenuePropAnchor[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  // Spring physics states
  private gongAngle = 0;
  private gongAngVel = 0;
  private gongShimmer = 0;
  private malletTimer = 0;
  private gongMat: THREE.MeshStandardMaterial | null = null;
  private gongGlowRingMat: THREE.MeshBasicMaterial | null = null;
  private gongGlowRing: THREE.Mesh | null = null;

  private bagAngleZ = 0;
  private bagAngVelZ = 0;
  private bagAngleX = 0;
  private bagAngVelX = 0;

  private disposed = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.root.name = 'Festive_VenuePropInteractions';
    this.scene.add(this.root);

    const bx = VENUES.boxing.center.x;
    const bz = VENUES.boxing.center.z;

    // Place clearly beside the architectural boxing ring without clipping truss, stairs, or walkways
    this.gongPos = { x: bx - 7.5, y: 0, z: bz - 2.5 };
    this.bagPos = { x: bx + 9.0, y: 0, z: bz - 1.5 };

    this.buildBoxingBrassGong();
    this.buildSwingingHeavyBag();
    this.buildKahvehaneSpectatorStools();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private buildBoxingBrassGong(): void {
    const g = new THREE.Group();
    g.name = 'Boxing_BrassGong';
    g.position.set(this.gongPos.x, this.gongPos.y, this.gongPos.z);
    g.rotation.y = Math.PI * 0.42;

    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 2));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        metalness: 0.9,
        roughness: 0.22,
        emissive: '#D4A259',
        emissiveIntensity: 0.08,
      })
    );
    this.gongMat = brassMat;

    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.78 })
    );

    // Traditional A-frame timber gong stand
    const postGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 2.35, 0.14));
    for (const sx of [-0.95, 0.95]) {
      const post = new THREE.Mesh(postGeo, woodDarkMat);
      post.position.set(sx, 1.17, 0);
      post.castShadow = true;
      g.add(post);

      const foot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.22, 0.14, 0.95)), woodDarkMat);
      foot.position.set(sx, 0.07, 0);
      foot.castShadow = true;
      g.add(foot);
    }

    const crossbar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.38, 0.18, 0.18)), woodDarkMat);
    crossbar.position.set(0, 2.28, 0);
    crossbar.castShadow = true;
    g.add(crossbar);

    // Brass decorative end caps
    const capGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.22, 0.22));
    for (const sx of [-1.22, 1.22]) {
      const cap = new THREE.Mesh(capGeo, brassMat);
      cap.position.set(sx, 2.28, 0);
      g.add(cap);
    }

    // Swinging gong pivot hanging from crossbar
    this.gongPivot.position.set(0, 2.22, 0);
    const cordMat = this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.85 }));
    const cordGeo = this.trackGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.56, 6));
    for (const cx of [-0.28, 0.28]) {
      const cord = new THREE.Mesh(cordGeo, cordMat);
      cord.position.set(cx, -0.28, 0);
      this.gongPivot.add(cord);
    }

    const gongDisc = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.62, 0.62, 0.07, 28)),
      brassMat
    );
    gongDisc.rotation.x = Math.PI / 2;
    gongDisc.position.set(0, -0.92, 0);
    gongDisc.castShadow = true;
    this.gongPivot.add(gongDisc);

    // Central raised boss + outer concentric rim
    const boss = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.18, 14, 10)), brassMat);
    boss.scale.set(1, 1, 0.45);
    boss.position.set(0, -0.92, 0.035);
    this.gongPivot.add(boss);

    const rim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.61, 0.04, 8, 28)), brassMat);
    rim.position.set(0, -0.92, 0);
    this.gongPivot.add(rim);

    // Expanding acoustic soundwave ring on strike
    this.gongGlowRingMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#D4A259',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.gongGlowRing = new THREE.Mesh(
      this.trackGeo(new THREE.RingGeometry(0.62, 0.72, 32)),
      this.gongGlowRingMat
    );
    this.gongGlowRing.position.set(0, -0.92, 0.06);
    this.gongPivot.add(this.gongGlowRing);

    g.add(this.gongPivot);

    // Hanging red-tipped mallet beside gong
    this.gongMalletPivot.position.set(0.76, 1.35, 0.25);
    const stick = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.02, 0.024, 0.48, 6)), woodDarkMat);
    stick.rotation.z = Math.PI / 2;
    stick.position.set(-0.24, 0, 0);
    const head = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.09, 10, 8)), crimsonMat);
    head.position.set(-0.48, 0, 0);
    this.gongMalletPivot.add(stick, head);
    g.add(this.gongMalletPivot);

    this.root.add(g);

    this.collision?.addBox({
      id: 'festive_boxing_gong',
      minX: this.gongPos.x - 0.85,
      maxX: this.gongPos.x + 0.85,
      minZ: this.gongPos.z - 0.85,
      maxZ: this.gongPos.z + 0.85,
      maxY: 2.5,
    });
  }

  private buildSwingingHeavyBag(): void {
    const g = new THREE.Group();
    g.name = 'Boxing_InteractiveHeavyBag';
    g.position.set(this.bagPos.x, this.bagPos.y, this.bagPos.z);
    g.rotation.y = -Math.PI * 0.65;

    const steelMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#1C2128', roughness: 0.48, metalness: 0.72 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.85, roughness: 0.25 })
    );
    const leatherMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#9E3228', roughness: 0.62, metalness: 0.06 })
    );
    const bandMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.8 })
    );

    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.55, 0.14, 1.55)), steelMat);
    base.position.y = 0.07;
    base.receiveShadow = true;
    g.add(base);

    const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.16, 2.85, 0.16)), steelMat);
    post.position.set(-0.58, 1.46, 0);
    post.castShadow = true;
    g.add(post);

    const arm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.12, 0.14, 0.16)), steelMat);
    arm.position.set(-0.08, 2.82, 0);
    arm.castShadow = true;
    g.add(arm);

    const brace = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.66, 0.1, 0.1)), brassMat);
    brace.position.set(-0.34, 2.52, 0);
    brace.rotation.z = 0.78;
    g.add(brace);

    // Swinging pendulum pivot attached directly under arm hook
    this.bagPivot.position.set(0.36, 2.75, 0);

    const chain = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.025, 0.025, 0.45, 6)), brassMat);
    chain.position.y = -0.22;
    this.bagPivot.add(chain);

    const bagBody = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.29, 0.28, 1.28, 16)),
      leatherMat
    );
    bagBody.position.y = -1.06;
    bagBody.castShadow = true;
    this.bagPivot.add(bagBody);

    const capTop = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.29, 14, 8)), leatherMat);
    capTop.scale.set(1, 0.35, 1);
    capTop.position.y = -0.43;
    const capBot = capTop.clone();
    capBot.position.y = -1.69;
    this.bagPivot.add(capTop, capBot);

    // Editorial cream stripe band
    const band = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.298, 0.298, 0.16, 16)),
      bandMat
    );
    band.position.y = -0.82;
    this.bagPivot.add(band);

    g.add(this.bagPivot);
    this.root.add(g);

    this.collision?.addCircle({
      id: 'festive_boxing_bag_post',
      x: this.bagPos.x + 0.35,
      z: this.bagPos.z + 0.25,
      radius: 0.42,
    });
  }

  private buildKahvehaneSpectatorStools(): void {
    const kc = VENUES.kahvehane.center;
    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.82, roughness: 0.28 })
    );
    const cushionMats = [
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.9 })),
      this.trackMat(new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.9 })),
    ];

    const legGeo = this.trackGeo(new THREE.CylinderGeometry(0.032, 0.024, 0.46, 6));
    const seatGeo = this.trackGeo(new THREE.CylinderGeometry(0.24, 0.22, 0.06, 14));
    const cushionGeo = this.trackGeo(new THREE.CylinderGeometry(0.21, 0.22, 0.06, 14));
    const rimGeo = this.trackGeo(new THREE.TorusGeometry(0.23, 0.015, 6, 18));

    // 4 interior kahvehane tabure placed cleanly INSIDE the East front wall (wall is at dx = 7.0)
    // flanking the doorway and well clear of the Okey/Tavla/Card tables
    const offsets = [
      { dx: 5.4, dz: -6.2, label: 'Kahvehane Taburesi 1' },
      { dx: 5.4, dz: -4.9, label: 'Kahvehane Taburesi 2' },
      { dx: 5.4, dz: 4.9, label: 'Kahvehane Taburesi 3' },
      { dx: 5.4, dz: 6.2, label: 'Kahvehane Taburesi 4' },
    ];

    offsets.forEach((o, idx) => {
      const stool = new THREE.Group();
      const wx = kc.x + o.dx;
      const wz = kc.z + o.dz;
      stool.position.set(wx, 0, wz);

      // Four splayed wooden legs
      for (let i = 0; i < 4; i++) {
        const ang = (i / 4) * Math.PI * 2 + Math.PI / 4;
        const leg = new THREE.Mesh(legGeo, woodDarkMat);
        leg.position.set(Math.cos(ang) * 0.14, 0.23, Math.sin(ang) * 0.14);
        leg.rotation.z = -Math.cos(ang) * 0.08;
        leg.rotation.x = Math.sin(ang) * 0.08;
        leg.castShadow = true;
        stool.add(leg);
      }

      const seat = new THREE.Mesh(seatGeo, woodDarkMat);
      seat.position.y = 0.46;
      seat.castShadow = true;
      seat.receiveShadow = true;
      stool.add(seat);

      const rim = new THREE.Mesh(rimGeo, brassMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.y = 0.46;
      stool.add(rim);

      const cushion = new THREE.Mesh(cushionGeo, cushionMats[idx % 2]);
      cushion.position.y = 0.51;
      stool.add(cushion);

      this.root.add(stool);

      // Walkable stool cushion surface so seated players rest cleanly ON TOP of the stool!
      this.collision?.addCircle({
        id: `kahvehane_stool_col_${idx + 1}`,
        x: wx,
        z: wz,
        radius: 0.28,
        maxY: 0.55,
        walkable: true,
      });

      this.stoolAnchors.push({
        id: `kahvehane_spectator_stool_${idx + 1}`,
        kind: 'stool',
        label: `Tabureye Otur (${o.label}) [E]`,
        position: { x: wx, y: 0.55, z: wz },
        rotationY: -Math.PI / 2,
        radius: 1.5,
      });
    });
  }

  hitGong(): void {
    this.gongAngVel += 5.4;
    this.gongShimmer = 1.0;
    this.malletTimer = 0.38;
  }

  punchBag(impulseX = 1.0, impulseZ = 0.35): void {
    this.bagAngVelZ += (impulseX >= 0 ? -1 : 1) * (6.2 + Math.random() * 1.4);
    this.bagAngVelX += impulseZ * 3.8 + (Math.random() - 0.5) * 1.2;
  }

  getAnchors(): VenuePropAnchor[] {
    return [
      {
        id: 'boxing_brass_gong',
        kind: 'gong',
        label: 'Boks Gongunu Çal [E]',
        position: { x: this.gongPos.x, y: 1.35, z: this.gongPos.z },
        radius: 2.6,
      },
      {
        id: 'boxing_heavy_bag',
        kind: 'heavy_bag',
        label: 'Kum Torbasına Vur [E]',
        position: { x: this.bagPos.x, y: 1.35, z: this.bagPos.z },
        radius: 2.6,
      },
      ...this.stoolAnchors,
    ];
  }

  update(dt: number, time: number): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(0.05, dt));

    // Gong damped pendulum + shimmer ring
    const gongSpring = -16.5 * this.gongAngle - 2.3 * this.gongAngVel;
    this.gongAngVel += gongSpring * safeDt;
    this.gongAngle += this.gongAngVel * safeDt;

    const microVib = this.gongShimmer > 0.01 ? Math.sin(time * 58) * this.gongShimmer * 0.025 : 0;
    this.gongPivot.rotation.x = this.gongAngle + microVib;

    if (this.gongShimmer > 0) {
      this.gongShimmer = Math.max(0, this.gongShimmer - safeDt * 0.85);
      if (this.gongMat) {
        this.gongMat.emissiveIntensity = 0.08 + this.gongShimmer * 0.72;
      }
      if (this.gongGlowRing && this.gongGlowRingMat) {
        const expand = 1 + (1 - this.gongShimmer) * 1.8;
        this.gongGlowRing.scale.set(expand, expand, 1);
        this.gongGlowRingMat.opacity = this.gongShimmer * 0.75;
      }
    } else if (this.gongGlowRingMat) {
      this.gongGlowRingMat.opacity = 0;
    }

    if (this.malletTimer > 0) {
      this.malletTimer = Math.max(0, this.malletTimer - safeDt);
      const swing = Math.sin((this.malletTimer / 0.38) * Math.PI);
      this.gongMalletPivot.rotation.z = swing * 0.85;
    } else {
      this.gongMalletPivot.rotation.z = Math.sin(time * 1.2) * 0.04;
    }

    // Heavy bag dual-axis damped pendulum physics
    const kBag = 14.0;
    const dampBag = 2.05;
    const accZ = -kBag * this.bagAngleZ - dampBag * this.bagAngVelZ;
    const accX = -kBag * this.bagAngleX - dampBag * this.bagAngVelX;
    this.bagAngVelZ += accZ * safeDt;
    this.bagAngVelX += accX * safeDt;
    this.bagAngleZ += this.bagAngVelZ * safeDt;
    this.bagAngleX += this.bagAngVelX * safeDt;

    // Gentle idle breeze sway when nearly still
    const idleZ = Math.sin(time * 1.1) * 0.012;
    this.bagPivot.rotation.z = this.bagAngleZ + idleZ;
    this.bagPivot.rotation.x = this.bagAngleX;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.stoolAnchors.length = 0;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.collision?.removeByPrefix('festive_boxing_');
    this.scene.remove(this.root);
  }
}
