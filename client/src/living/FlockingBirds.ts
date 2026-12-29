import * as THREE from 'three';
import type { Vec3 } from '@nilfcon/shared';

interface BirdAgent {
  species: 'pigeon' | 'seagull';
  root: THREE.Group;
  wingL: THREE.Group;
  wingR: THREE.Group;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  acc: THREE.Vector3;
  flapPhase: number;
  flapSpeed: number;
  glideTimer: number;
  spookTimer: number;
  maxSpeed: number;
  prefAlt: number;
}

const BIRD_COUNT = 24;

export class FlockingBirds {
  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly birds: BirdAgent[] = [];
  private readonly ownedGeometries: THREE.BufferGeometry[] = [];
  private readonly ownedMaterials: THREE.Material[] = [];

  private readonly sepVec = new THREE.Vector3();
  private readonly aliVec = new THREE.Vector3();
  private readonly cohVec = new THREE.Vector3();
  private readonly diffVec = new THREE.Vector3();
  private readonly targetVec = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'nilfcon_flocking_birds';
    this.scene.add(this.group);

    // Shared geometries for stylized pigeons & seagulls
    const bodyGeo = new THREE.ConeGeometry(0.16, 0.56, 7);
    bodyGeo.rotateX(Math.PI * 0.5);
    const headGeo = new THREE.SphereGeometry(0.10, 7, 6);
    const beakGeo = new THREE.ConeGeometry(0.032, 0.11, 5);
    beakGeo.rotateX(Math.PI * 0.5);
    const tailGeo = new THREE.BoxGeometry(0.22, 0.025, 0.20);
    const innerWingGeo = new THREE.BoxGeometry(0.42, 0.03, 0.22);
    const outerWingGeo = new THREE.BoxGeometry(0.32, 0.022, 0.15);

    this.ownedGeometries.push(bodyGeo, headGeo, beakGeo, tailGeo, innerWingGeo, outerWingGeo);

    // Pigeon materials
    const pigeonBodyMat = new THREE.MeshStandardMaterial({ color: 0x6f7b87, roughness: 0.72 });
    const pigeonNeckMat = new THREE.MeshStandardMaterial({ color: 0x4c7c77, roughness: 0.45, metalness: 0.25 });
    const pigeonWingMat = new THREE.MeshStandardMaterial({ color: 0x56616c, roughness: 0.75 });
    const pigeonTipMat = new THREE.MeshStandardMaterial({ color: 0x2c343d, roughness: 0.8 });

    // Seagull materials
    const gullBodyMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.65 });
    const gullWingMat = new THREE.MeshStandardMaterial({ color: 0xcbd5e0, roughness: 0.7 });
    const gullTipMat = new THREE.MeshStandardMaterial({ color: 0x394452, roughness: 0.75 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xe8a33a, roughness: 0.5 });

    this.ownedMaterials.push(
      pigeonBodyMat,
      pigeonNeckMat,
      pigeonWingMat,
      pigeonTipMat,
      gullBodyMat,
      gullWingMat,
      gullTipMat,
      beakMat
    );

    for (let i = 0; i < BIRD_COUNT; i++) {
      const species: BirdAgent['species'] = i < 14 ? 'pigeon' : 'seagull';
      const isGull = species === 'seagull';
      const scale = isGull ? 1.18 + Math.random() * 0.2 : 0.76 + Math.random() * 0.16;

      const root = new THREE.Group();
      root.scale.setScalar(scale);

      const body = new THREE.Mesh(bodyGeo, isGull ? gullBodyMat : pigeonBodyMat);
      body.castShadow = true;
      root.add(body);

      const head = new THREE.Mesh(headGeo, isGull ? gullBodyMat : pigeonNeckMat);
      head.position.set(0, 0.04, 0.24);
      root.add(head);

      const beak = new THREE.Mesh(beakGeo, beakMat);
      beak.position.set(0, 0.025, 0.35);
      root.add(beak);

      const tail = new THREE.Mesh(tailGeo, isGull ? gullBodyMat : pigeonTipMat);
      tail.position.set(0, 0.02, -0.32);
      root.add(tail);

      const wingL = new THREE.Group();
      wingL.position.set(0.08, 0.04, 0.02);
      const innerL = new THREE.Mesh(innerWingGeo, isGull ? gullWingMat : pigeonWingMat);
      innerL.position.set(0.21, 0, 0);
      const outerL = new THREE.Mesh(outerWingGeo, isGull ? gullTipMat : pigeonTipMat);
      outerL.position.set(0.52, -0.02, -0.04);
      outerL.rotation.y = -0.18;
      wingL.add(innerL, outerL);
      root.add(wingL);

      const wingR = new THREE.Group();
      wingR.position.set(-0.08, 0.04, 0.02);
      const innerR = new THREE.Mesh(innerWingGeo, isGull ? gullWingMat : pigeonWingMat);
      innerR.position.set(-0.21, 0, 0);
      const outerR = new THREE.Mesh(outerWingGeo, isGull ? gullTipMat : pigeonTipMat);
      outerR.position.set(-0.52, -0.02, -0.04);
      outerR.rotation.y = 0.18;
      wingR.add(innerR, outerR);
      root.add(wingR);

      const orbitA = (i / BIRD_COUNT) * Math.PI * 2 + Math.random() * 0.5;
      const orbitR = isGull ? 18 + Math.random() * 14 : 9 + Math.random() * 12;
      const prefAlt = isGull ? 12 + Math.random() * 6 : 6.2 + Math.random() * 5.2;

      const pos = new THREE.Vector3(
        Math.cos(orbitA) * orbitR,
        prefAlt + (Math.random() - 0.5) * 2.5,
        Math.sin(orbitA) * orbitR - 4
      );
      const speed = isGull ? 5.6 + Math.random() * 1.4 : 4.6 + Math.random() * 1.4;
      const vel = new THREE.Vector3(-Math.sin(orbitA) * speed, 0, Math.cos(orbitA) * speed);

      root.position.copy(pos);
      this.group.add(root);

      this.birds.push({
        species,
        root,
        wingL,
        wingR,
        pos,
        vel,
        acc: new THREE.Vector3(),
        flapPhase: Math.random() * Math.PI * 2,
        flapSpeed: isGull ? 6.2 + Math.random() * 1.2 : 10.5 + Math.random() * 2.5,
        glideTimer: Math.random() * 3.0,
        spookTimer: 0,
        maxSpeed: isGull ? 7.4 : 6.6,
        prefAlt,
      });
    }
  }

  public update(dt: number, time: number, playerPos: Vec3, nightFactor: number): void {
    const safeDt = Math.max(0, Math.min(dt, 0.05));
    const sepRadius = 2.8;
    const neighborRadius = 8.5;
    const calmNightMul = 1 - nightFactor * 0.34;

    for (let i = 0; i < this.birds.length; i++) {
      const b = this.birds[i];
      b.acc.set(0, 0, 0);
      this.sepVec.set(0, 0, 0);
      this.aliVec.set(0, 0, 0);
      this.cohVec.set(0, 0, 0);
      let sepCount = 0;
      let neighborCount = 0;

      for (let j = 0; j < this.birds.length; j++) {
        if (i === j) continue;
        const other = this.birds[j];
        this.diffVec.subVectors(b.pos, other.pos);
        const dSq = this.diffVec.lengthSq();
        if (dSq > 0.0001 && dSq < neighborRadius * neighborRadius) {
          const d = Math.sqrt(dSq);
          // Same-species cohesion feels much more natural
          const speciesW = b.species === other.species ? 1.0 : 0.4;
          if (d < sepRadius) {
            this.sepVec.addScaledVector(this.diffVec, 1 / (d * d));
            sepCount++;
          }
          this.aliVec.addScaledVector(other.vel, speciesW);
          this.cohVec.addScaledVector(other.pos, speciesW);
          neighborCount += speciesW;
        }
      }

      if (sepCount > 0) {
        this.sepVec.divideScalar(sepCount).normalize().multiplyScalar(b.maxSpeed).sub(b.vel);
        b.acc.addScaledVector(this.sepVec, 2.2);
      }
      if (neighborCount > 0) {
        this.aliVec.divideScalar(neighborCount).normalize().multiplyScalar(b.maxSpeed).sub(b.vel);
        b.acc.addScaledVector(this.aliVec, 0.9);
        this.cohVec.divideScalar(neighborCount).sub(b.pos).normalize().multiplyScalar(b.maxSpeed).sub(b.vel);
        b.acc.addScaledVector(this.cohVec, 0.72);
      }

      // Gentle circular patrol around plaza pond & clock tower
      const centerZ = -4;
      const radialX = b.pos.x;
      const radialZ = b.pos.z - centerZ;
      const radialDist = Math.hypot(radialX, radialZ) || 1;
      const desiredR = b.species === 'seagull' ? 24 : 15;
      const tangentDir = b.species === 'seagull' ? 1 : -1;

      this.targetVec.set((-radialZ / radialDist) * tangentDir, 0, (radialX / radialDist) * tangentDir);
      b.acc.addScaledVector(this.targetVec, 2.4);

      if (radialDist > desiredR + 12) {
        b.acc.x -= (radialX / radialDist) * 4.5;
        b.acc.z -= (radialZ / radialDist) * 4.5;
      } else if (radialDist < 6.5) {
        b.acc.x += (radialX / radialDist) * 3.8;
        b.acc.z += (radialZ / radialDist) * 3.8;
      }

      // Soft altitude spring (slightly higher & calmer circling at night)
      const targetAlt = b.prefAlt + nightFactor * 4.5 + Math.sin(time * 0.4 + i) * 1.1;
      b.acc.y += (targetAlt - b.pos.y) * 0.9;

      // Scatter upward when player walks close underneath
      const px = b.pos.x - playerPos.x;
      const pz = b.pos.z - playerPos.z;
      const pHoriz = Math.hypot(px, pz);
      if (pHoriz < 9.5 && b.pos.y < 10.5) {
        const push = (9.5 - pHoriz) / 9.5;
        b.acc.x += (px / Math.max(0.5, pHoriz)) * push * 14;
        b.acc.z += (pz / Math.max(0.5, pHoriz)) * push * 14;
        b.acc.y += push * 12;
        b.spookTimer = 1.6;
      }

      b.spookTimer = Math.max(0, b.spookTimer - safeDt);

      // Integrate velocity & clamp speed
      b.vel.addScaledVector(b.acc, safeDt);
      const minSpd = (b.species === 'seagull' ? 3.8 : 3.2) * calmNightMul;
      const maxSpd = (b.spookTimer > 0 ? b.maxSpeed * 1.48 : b.maxSpeed) * calmNightMul;
      const spd = b.vel.length();
      if (spd > maxSpd) b.vel.multiplyScalar(maxSpd / spd);
      else if (spd < minSpd && spd > 0.001) b.vel.multiplyScalar(minSpd / spd);

      b.pos.addScaledVector(b.vel, safeDt);
      if (b.pos.y < 3.6) {
        b.pos.y = 3.6;
        b.vel.y = Math.abs(b.vel.y) + 0.8;
      } else if (b.pos.y > 26) {
        b.pos.y = 26;
        b.vel.y = -Math.abs(b.vel.y);
      }

      // Orient bird along flight vector with natural banking roll
      b.root.position.copy(b.pos);
      const yaw = Math.atan2(b.vel.x, b.vel.z);
      const horiz = Math.hypot(b.vel.x, b.vel.z) || 0.001;
      const pitch = -Math.atan2(b.vel.y, horiz) * 0.65;
      const bank = THREE.MathUtils.clamp(-b.acc.x * 0.045 + b.acc.z * 0.025, -0.45, 0.45);
      b.root.rotation.set(pitch, yaw, bank, 'YXZ');

      // Flapping vs graceful gliding animation
      b.glideTimer -= safeDt;
      if (b.glideTimer < -1.8) {
        b.glideTimer = 1.6 + Math.random() * 2.4;
      }
      const isGliding = b.species === 'seagull' && b.glideTimer < 0 && b.spookTimer <= 0 && b.vel.y <= 0.2;
      if (isGliding) {
        const targetFlap = 0.08 + Math.sin(time * 2.0 + i) * 0.04;
        b.wingL.rotation.z = THREE.MathUtils.lerp(b.wingL.rotation.z, targetFlap, safeDt * 6);
        b.wingR.rotation.z = THREE.MathUtils.lerp(b.wingR.rotation.z, -targetFlap, safeDt * 6);
      } else {
        const flapMul = b.spookTimer > 0 ? 1.55 : 1.0;
        b.flapPhase += b.flapSpeed * flapMul * safeDt;
        const flapAngle = Math.sin(b.flapPhase) * 0.72 + 0.08;
        b.wingL.rotation.z = flapAngle;
        b.wingR.rotation.z = -flapAngle;
      }
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
  }
}
