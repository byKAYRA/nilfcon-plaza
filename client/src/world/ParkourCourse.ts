import * as THREE from 'three';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

interface ParkourPlatform {
  mesh: THREE.Mesh;
  baseX: number;
  baseY: number;
  baseZ: number;
  halfW: number;
  halfH: number;
  halfD: number;
  curX: number;
  curY: number;
  curZ: number;
  prevX: number;
  prevY: number;
  prevZ: number;
  moveAxis?: 'x' | 'y' | 'z';
  moveAmp?: number;
  moveSpeed?: number;
  movePhase?: number;
  isFinish?: boolean;
}

export interface ParkourStepResult {
  supportY: number;
  carryDx: number;
  carryDy: number;
  carryDz: number;
  respawnToStart: boolean;
  reachedFinish: boolean;
}

/**
 * Pure jump-and-run 3D Sky Parkour course stretching far behind the plaza (~155m long, climbing to y=26m).
 * ZERO UI prompts or interaction buttons — just walk over and start jumping!
 * Falling off after starting automatically teleports the player cleanly back to the start pad.
 */
export class ParkourCourse {
  public readonly group = new THREE.Group();
  public readonly startPosition = new THREE.Vector3(24, 0.25, -86);

  private readonly platforms: ParkourPlatform[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly beaconRings: THREE.Mesh[] = [];
  private onCourse = false;
  private finishTriggered = false;

  constructor(scene: THREE.Scene) {
    this.group.name = 'NilfConSkyParkour';
    this.buildCourse();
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

  private addPlatform(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: THREE.Material,
    opts?: {
      moveAxis?: 'x' | 'y' | 'z';
      moveAmp?: number;
      moveSpeed?: number;
      movePhase?: number;
      isFinish?: boolean;
    }
  ): void {
    const geo = this.trackGeo(new THREE.BoxGeometry(w, h, d));
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y - h / 2, z);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);

    this.platforms.push({
      mesh,
      baseX: x,
      baseY: y,
      baseZ: z,
      halfW: w / 2,
      halfH: h / 2,
      halfD: d / 2,
      curX: x,
      curY: y,
      curZ: z,
      prevX: x,
      prevY: y,
      prevZ: z,
      ...opts,
    });
  }

  private buildCourse(): void {
    const woodMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 1, 1));
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 1, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.72, roughness: 0.28 })
    );
    const pineMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.65, metalness: 0.08 })
    );
    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.55, metalness: 0.1 })
    );
    const goldFinishMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: new THREE.Color('#D4A259'),
        emissiveIntensity: 0.35,
        metalness: 0.78,
        roughness: 0.22,
      })
    );
    const snowCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#EEF4F9', roughness: 0.85 })
    );

    // 1. Start Pad (x=24, z=-86) with subtle wooden arch pillars (no text/button!)
    this.addPlatform(24, 0.25, -86, 5.4, 0.5, 5.4, stoneMat);
    for (const sx of [-2.3, 2.3]) {
      const post = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.22, 3.6, 10)), woodMat);
      post.position.set(24 + sx, 1.8, -88.2);
      post.castShadow = true;
      this.group.add(post);
    }
    const crossBar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.2, 0.32, 0.32)), brassMat);
    crossBar.position.set(24, 3.6, -88.2);
    this.group.add(crossBar);

    // 2. Opening ascending wooden hops heading North (-Z) and curving gently East (+X)
    const specs: Array<{
      x: number;
      y: number;
      z: number;
      w: number;
      d: number;
      mat: THREE.Material;
      moveAxis?: 'x' | 'y' | 'z';
      moveAmp?: number;
      moveSpeed?: number;
      movePhase?: number;
      isFinish?: boolean;
    }> = [
      { x: 24, y: 1.2, z: -91.5, w: 3.2, d: 3.2, mat: woodMat },
      { x: 26.2, y: 2.3, z: -96.2, w: 2.8, d: 2.8, mat: woodMat },
      { x: 23.0, y: 3.5, z: -101.0, w: 2.7, d: 2.7, mat: pineMat },
      { x: 26.5, y: 4.7, z: -105.8, w: 2.6, d: 2.6, mat: woodMat },
      { x: 24.5, y: 5.8, z: -111.0, w: 2.2, d: 3.8, mat: brassMat }, // narrow bridge
      // Moving horizontal hop section
      { x: 24.5, y: 6.9, z: -117.2, w: 2.8, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.2, moveSpeed: 1.35, movePhase: 0 },
      { x: 24.5, y: 8.0, z: -123.2, w: 2.8, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.2, moveSpeed: 1.35, movePhase: Math.PI },
      // Mid rest island
      { x: 25.0, y: 9.0, z: -129.5, w: 4.6, d: 4.6, mat: stoneMat },
      // Zig-zag high stepping blocks
      { x: 29.5, y: 10.1, z: -134.5, w: 2.4, d: 2.4, mat: woodMat },
      { x: 34.2, y: 11.2, z: -139.0, w: 2.4, d: 2.4, mat: pineMat },
      { x: 30.2, y: 12.4, z: -144.0, w: 2.3, d: 2.3, mat: woodMat },
      { x: 35.0, y: 13.5, z: -149.0, w: 2.3, d: 2.3, mat: pineMat },
      // Elevator vertical platform
      { x: 35.0, y: 15.2, z: -155.0, w: 3.0, d: 3.0, mat: brassMat, moveAxis: 'y', moveAmp: 1.7, moveSpeed: 1.25, movePhase: 0 },
      // Sky beams stretching even further out!
      { x: 35.0, y: 17.5, z: -161.2, w: 1.6, d: 5.0, mat: woodMat },
      { x: 38.5, y: 18.4, z: -167.8, w: 1.6, d: 5.0, mat: woodMat },
      { x: 34.8, y: 19.3, z: -174.4, w: 2.5, d: 2.5, mat: crimsonMat, moveAxis: 'x', moveAmp: 2.8, moveSpeed: 1.5, movePhase: 0.8 },
      { x: 34.8, y: 20.5, z: -180.6, w: 2.4, d: 2.4, mat: pineMat },
      { x: 31.2, y: 21.7, z: -186.2, w: 2.4, d: 2.4, mat: woodMat },
      { x: 35.2, y: 22.9, z: -191.8, w: 2.5, d: 2.5, mat: crimsonMat, moveAxis: 'z', moveAmp: 2.2, moveSpeed: 1.4, movePhase: 0 },
      { x: 35.2, y: 24.1, z: -198.2, w: 2.4, d: 2.4, mat: brassMat },
      // Grand Summit Finish Platform!
      { x: 35.2, y: 25.2, z: -206.0, w: 7.4, d: 7.4, mat: goldFinishMat, isFinish: true },
    ];

    for (const s of specs) {
      this.addPlatform(s.x, s.y, s.z, s.w, 0.55, s.d, s.mat, {
        moveAxis: s.moveAxis,
        moveAmp: s.moveAmp,
        moveSpeed: s.moveSpeed,
        movePhase: s.movePhase,
        isFinish: s.isFinish,
      });

      // Decorative subtle snow trim on finish summit + glowing brass ring beacon
      if (s.isFinish) {
        const cap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(s.w - 0.6, 0.08, s.d - 0.6)), snowCapMat);
        cap.position.set(s.x, s.y + 0.04, s.z);
        this.group.add(cap);

        const ring = new THREE.Mesh(
          this.trackGeo(new THREE.TorusGeometry(2.6, 0.14, 12, 36)),
          goldFinishMat
        );
        ring.position.set(s.x, s.y + 2.6, s.z);
        this.group.add(ring);
        this.beaconRings.push(ring);
      }
    }
  }

  public update(time: number, playerPos: THREE.Vector3, playerVelY: number): ParkourStepResult {
    // 1. Animate moving platforms
    for (const p of this.platforms) {
      p.prevX = p.curX;
      p.prevY = p.curY;
      p.prevZ = p.curZ;
      if (p.moveAxis && p.moveAmp && p.moveSpeed) {
        const offset = Math.sin(time * p.moveSpeed + (p.movePhase ?? 0)) * p.moveAmp;
        p.curX = p.baseX + (p.moveAxis === 'x' ? offset : 0);
        p.curY = p.baseY + (p.moveAxis === 'y' ? offset : 0);
        p.curZ = p.baseZ + (p.moveAxis === 'z' ? offset : 0);
        p.mesh.position.set(p.curX, p.curY - p.halfH, p.curZ);
      }
    }
    for (const r of this.beaconRings) {
      r.rotation.y = time * 1.1;
    }

    // 2. Check if player is standing on / landing on any parkour platform
    let supportY = -Infinity;
    let carryDx = 0;
    let carryDy = 0;
    let carryDz = 0;
    let reachedFinish = false;

    for (let i = 0; i < this.platforms.length; i++) {
      const p = this.platforms[i];
      const inX = Math.abs(playerPos.x - p.curX) <= p.halfW + 0.36;
      const inZ = Math.abs(playerPos.z - p.curZ) <= p.halfD + 0.36;
      if (!inX || !inZ) continue;

      // Landing / standing check
      if (playerPos.y >= p.curY - 0.55 && playerPos.y <= p.curY + 0.85 && playerVelY <= 1.2) {
        if (p.curY > supportY) {
          supportY = p.curY;
          carryDx = p.curX - p.prevX;
          carryDy = p.curY - p.prevY;
          carryDz = p.curZ - p.prevZ;
          if (i >= 1) this.onCourse = true;
          if (i === 0) {
            this.onCourse = false;
            this.finishTriggered = false;
          }
          if (p.isFinish && !this.finishTriggered) {
            this.finishTriggered = true;
            reachedFinish = true;
          }
        }
      }
    }

    // 3. Fall-off detection: once on the parkour course, falling below y=0.65 teleports cleanly to Start!
    let respawnToStart = false;
    if (this.onCourse && supportY === -Infinity) {
      const inParkourCorridor = playerPos.z < -88 && playerPos.x > 8 && playerPos.x < 56;
      if (inParkourCorridor && playerPos.y < 0.75) {
        this.onCourse = false;
        this.finishTriggered = false;
        respawnToStart = true;
      } else if (!inParkourCorridor && playerPos.y <= 0.3) {
        this.onCourse = false;
      }
    }

    return {
      supportY,
      carryDx,
      carryDy,
      carryDz,
      respawnToStart,
      reachedFinish,
    };
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.platforms.length = 0;
  }
}
