import * as THREE from 'three';
import type { ChaosState } from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';
import type { SpatialCollision } from '@/engine/EngineCore';

/**
 * Plaza "NilfCon Yılbaşı Çanı" — 3D swinging brass bell in a timber-and-stone arch.
 * Ringing triggers a 25-second random chaos mode (5-minute per-player cooldown enforced on server).
 */
export class NewYearBellChaos {
  public readonly group = new THREE.Group();
  public readonly position = new THREE.Vector3(11.5, 0, -8);

  private readonly bellPivot = new THREE.Group();
  private readonly glowRing: THREE.Mesh;
  private readonly glowMat: THREE.MeshBasicMaterial;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];

  private swingEnergy = 0;
  private chaosActive = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.group.name = 'NilfConNewYearBell';
    this.group.position.copy(this.position);

    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 1, 1));
    const woodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 2));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.22 })
    );
    const roofMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2, 1));

    // Low climbable stone base
    const base = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(1.5, 1.75, 0.36, 16)), stoneMat);
    base.position.y = 0.18;
    base.castShadow = true;
    base.receiveShadow = true;
    this.group.add(base);

    // Timber belfry posts
    for (const sx of [-1.05, 1.05]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.24, 3.6, 0.24)), woodMat);
      post.position.set(sx, 2.0, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      this.group.add(post);
    }

    // Crossbeam & pitched roof
    const beam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.6, 0.26, 0.34)), woodMat);
    beam.position.set(0, 3.7, 0);
    beam.castShadow = true;
    this.group.add(beam);

    const roof = new THREE.Mesh(this.trackGeo(new THREE.ConeGeometry(1.95, 1.1, 4)), roofMat);
    roof.position.set(0, 4.35, 0);
    roof.rotation.y = Math.PI / 4;
    roof.castShadow = true;
    this.group.add(roof);

    // Swinging Brass Bell
    this.bellPivot.position.set(0, 3.55, 0);
    const bellBody = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.28, 0.62, 0.95, 20)), brassMat);
    bellBody.position.y = -0.68;
    bellBody.castShadow = true;
    this.bellPivot.add(bellBody);

    const bellRim = new THREE.Mesh(this.trackGeo(new THREE.TorusGeometry(0.6, 0.07, 10, 24)), brassMat);
    bellRim.rotation.x = Math.PI / 2;
    bellRim.position.y = -1.14;
    this.bellPivot.add(bellRim);

    const clapper = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.14, 12, 12)), brassMat);
    clapper.position.y = -1.24;
    this.bellPivot.add(clapper);
    this.group.add(this.bellPivot);

    // Floor pulse ring
    this.glowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#D4A259',
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const ringGeo = this.trackGeo(new THREE.RingGeometry(1.65, 2.0, 32));
    ringGeo.rotateX(-Math.PI / 2);
    this.glowRing = new THREE.Mesh(ringGeo, this.glowMat);
    this.glowRing.position.y = 0.04;
    this.group.add(this.glowRing);

    collision?.addCircle({
      id: 'new_year_bell_base',
      x: this.position.x,
      z: this.position.z,
      radius: 1.55,
      maxY: 0.36,
      walkable: true,
    });

    scene.add(this.group);
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  public getAnchor(): { id: string; label: string; position: THREE.Vector3 } {
    return {
      id: 'new_year_bell',
      label: 'Yılbaşı Çanını Çal (Kaos)',
      position: new THREE.Vector3(this.position.x, 3.1, this.position.z),
    };
  }

  public syncChaos(chaos: ChaosState): void {
    if (chaos.active && !this.chaosActive) {
      this.swingEnergy = 1.0;
    }
    this.chaosActive = chaos.active;
  }

  public triggerRingAnimation(): void {
    this.swingEnergy = 1.0;
  }

  public update(dt: number, time: number): void {
    if (this.swingEnergy > 0.005) {
      this.swingEnergy = Math.max(0, this.swingEnergy - dt * 0.38);
      this.bellPivot.rotation.z = Math.sin(time * 9.5) * 0.58 * this.swingEnergy;
    } else {
      this.bellPivot.rotation.z = Math.sin(time * 1.4) * 0.03;
    }

    if (this.chaosActive) {
      const pulse = 1 + Math.sin(time * 6) * 0.14;
      this.glowRing.scale.setScalar(pulse);
      this.glowMat.opacity = 0.55 + Math.sin(time * 8) * 0.2;
      this.glowMat.color.set('#E07A5F');
    } else {
      this.glowRing.scale.setScalar(1);
      this.glowMat.opacity = 0.22;
      this.glowMat.color.set('#D4A259');
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
  }
}
