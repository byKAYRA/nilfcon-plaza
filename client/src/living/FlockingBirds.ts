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
  isGliding: boolean;
  beatsRemaining: number;
  glideTimer: number;
  wingBlend: number;
  prevYaw: number;
  bankAngle: number;
  pitchAngle: number;
  spookTimer: number;
  spookIntensity: number;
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

  private readonly prevPlayerPos = new THREE.Vector3();
  private hasPrevPlayerPos = false;
  private smoothedPlayerSpeed = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'nilfcon_flocking_birds';
    this.scene.add(this.group);

    // Shared geometries for refined pigeons & seagulls
    const bodyGeo = new THREE.ConeGeometry(0.155, 0.56, 8);
    bodyGeo.rotateX(Math.PI * 0.5);
    const chestGeo = new THREE.SphereGeometry(0.132, 8, 7);
    const headGeo = new THREE.SphereGeometry(0.098, 8, 7);
    const eyeGeo = new THREE.SphereGeometry(0.014, 5, 5);
    const collarGeo = new THREE.TorusGeometry(0.095, 0.024, 6, 12);
    collarGeo.rotateX(Math.PI * 0.36);
    const beakGeo = new THREE.ConeGeometry(0.032, 0.11, 5);
    beakGeo.rotateX(Math.PI * 0.5);
    const beakTipGeo = new THREE.ConeGeometry(0.021, 0.048, 5);
    beakTipGeo.rotateX(Math.PI * 0.5);
    const tailCenterGeo = new THREE.BoxGeometry(0.11, 0.02, 0.24);
    const tailSideGeo = new THREE.BoxGeometry(0.095, 0.018, 0.21);
    const tailBandGeo = new THREE.BoxGeometry(0.24, 0.023, 0.048);
    const innerWingGeo = new THREE.BoxGeometry(0.40, 0.03, 0.22);
    const secondaryWingGeo = new THREE.BoxGeometry(0.32, 0.022, 0.14);
    const wingBarGeo = new THREE.BoxGeometry(0.34, 0.034, 0.032);
    const outerWingGeo = new THREE.BoxGeometry(0.30, 0.02, 0.13);
    const primaryTipGeo = new THREE.BoxGeometry(0.18, 0.014, 0.046);

    this.ownedGeometries.push(
      bodyGeo,
      chestGeo,
      headGeo,
      eyeGeo,
      collarGeo,
      beakGeo,
      beakTipGeo,
      tailCenterGeo,
      tailSideGeo,
      tailBandGeo,
      innerWingGeo,
      secondaryWingGeo,
      wingBarGeo,
      outerWingGeo,
      primaryTipGeo
    );

    // Pigeon materials (warm slate, sleek teal-bronze iridescent collar band, crisp dark tips)
    const pigeonBodyMat = new THREE.MeshStandardMaterial({ color: 0x737f8c, roughness: 0.72 });
    const pigeonBreastMat = new THREE.MeshStandardMaterial({ color: 0x8d97a1, roughness: 0.76 });
    const pigeonNeckMat = new THREE.MeshStandardMaterial({ color: 0x3b6e67, roughness: 0.38, metalness: 0.32 });
    const pigeonCollarBandMat = new THREE.MeshStandardMaterial({ color: 0x2d5447, roughness: 0.32, metalness: 0.42 });
    const pigeonWingMat = new THREE.MeshStandardMaterial({ color: 0x5c6773, roughness: 0.74 });
    const pigeonTipMat = new THREE.MeshStandardMaterial({ color: 0x1c2128, roughness: 0.78 });
    const pigeonBeakMat = new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 0.55 });

    // Seagull materials (warm parchment white, slate coverts, crisp orange-tipped beak)
    const gullBodyMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.64 });
    const gullWingMat = new THREE.MeshStandardMaterial({ color: 0xc8d2dc, roughness: 0.68 });
    const gullTipMat = new THREE.MeshStandardMaterial({ color: 0x2d3642, roughness: 0.76 });
    const beakMat = new THREE.MeshStandardMaterial({ color: 0xe8b94a, roughness: 0.46 });
    const beakOrangeTipMat = new THREE.MeshStandardMaterial({ color: 0xc24136, roughness: 0.42 });
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x14171c, roughness: 0.22 });

    this.ownedMaterials.push(
      pigeonBodyMat,
      pigeonBreastMat,
      pigeonNeckMat,
      pigeonCollarBandMat,
      pigeonWingMat,
      pigeonTipMat,
      pigeonBeakMat,
      gullBodyMat,
      gullWingMat,
      gullTipMat,
      beakMat,
      beakOrangeTipMat,
      eyeMat
    );

    const freezeStatic = (mesh: THREE.Mesh): THREE.Mesh => {
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
      return mesh;
    };

    for (let i = 0; i < BIRD_COUNT; i++) {
      const species: BirdAgent['species'] = i < 14 ? 'pigeon' : 'seagull';
      const isGull = species === 'seagull';
      const scale = isGull ? 1.18 + Math.random() * 0.2 : 0.78 + Math.random() * 0.16;

      const root = new THREE.Group();
      root.scale.setScalar(scale);

      const body = new THREE.Mesh(bodyGeo, isGull ? gullBodyMat : pigeonBodyMat);
      body.castShadow = true;
      root.add(freezeStatic(body));

      // Rounded breast contour for sleeker airborne silhouette
      const chest = new THREE.Mesh(chestGeo, isGull ? gullBodyMat : pigeonBreastMat);
      chest.scale.set(0.95, 0.84, 1.32);
      chest.position.set(0, -0.015, 0.085);
      root.add(freezeStatic(chest));

      const head = new THREE.Mesh(headGeo, isGull ? gullBodyMat : pigeonNeckMat);
      head.position.set(0, 0.042, 0.245);
      root.add(freezeStatic(head));

      // Sleek iridescent neck collar band on pigeons
      if (!isGull) {
        const collar = new THREE.Mesh(collarGeo, pigeonCollarBandMat);
        collar.position.set(0, 0.025, 0.175);
        root.add(freezeStatic(collar));
      }

      // Crisp eyes
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(eyeGeo, eyeMat);
        eye.position.set(side * 0.072, 0.062, 0.282);
        root.add(freezeStatic(eye));
      }

      // Crisp beak (seagulls get an authentic orange-crimson tipped beak!)
      const beak = new THREE.Mesh(beakGeo, isGull ? beakMat : pigeonBeakMat);
      beak.position.set(0, 0.028, 0.355);
      root.add(freezeStatic(beak));
      if (isGull) {
        const beakTip = new THREE.Mesh(beakTipGeo, beakOrangeTipMat);
        beakTip.position.set(0, 0.024, 0.405);
        beakTip.rotation.x = 0.1;
        root.add(freezeStatic(beakTip));
      }

      // Layered fanned tail feathers (center + angled left & right rectrices)
      const tailGroup = new THREE.Group();
      tailGroup.position.set(0, 0.018, -0.27);
      const tailBaseMat = isGull ? gullBodyMat : pigeonWingMat;
      const tailCenter = new THREE.Mesh(tailCenterGeo, tailBaseMat);
      tailCenter.position.set(0, 0.004, -0.09);
      const tailL = new THREE.Mesh(tailSideGeo, isGull ? gullBodyMat : pigeonWingMat);
      tailL.position.set(0.082, 0, -0.072);
      tailL.rotation.y = -0.34;
      const tailR = new THREE.Mesh(tailSideGeo, isGull ? gullBodyMat : pigeonWingMat);
      tailR.position.set(-0.082, 0, -0.072);
      tailR.rotation.y = 0.34;
      tailGroup.add(freezeStatic(tailCenter), freezeStatic(tailL), freezeStatic(tailR));

      if (!isGull) {
        // Signature dark subterminal pigeon tail band
        const tailBand = new THREE.Mesh(tailBandGeo, pigeonTipMat);
        tailBand.position.set(0, 0.004, -0.158);
        tailGroup.add(freezeStatic(tailBand));
      }
      tailGroup.updateMatrix();
      tailGroup.matrixAutoUpdate = false;
      root.add(tailGroup);

      // Build symmetrical wings with layered secondaries, pigeon wingbars & fanned primary wingtips
      const buildWing = (side: 1 | -1): THREE.Group => {
        const wing = new THREE.Group();
        wing.position.set(side * 0.08, 0.04, 0.02);

        const inner = new THREE.Mesh(innerWingGeo, isGull ? gullWingMat : pigeonWingMat);
        inner.position.set(side * 0.20, 0, 0.01);
        wing.add(freezeStatic(inner));

        // Layered secondary trailing-edge feather row
        const secondary = new THREE.Mesh(secondaryWingGeo, isGull ? gullBodyMat : pigeonBodyMat);
        secondary.position.set(side * 0.22, -0.01, -0.115);
        secondary.rotation.y = side * 0.08;
        wing.add(freezeStatic(secondary));

        // Signature dark twin wingbar on pigeons
        if (!isGull) {
          const bar = new THREE.Mesh(wingBarGeo, pigeonTipMat);
          bar.position.set(side * 0.19, 0.004, -0.065);
          wing.add(freezeStatic(bar));
        }

        // Angled outer wing section
        const outer = new THREE.Mesh(outerWingGeo, isGull ? gullTipMat : pigeonTipMat);
        outer.position.set(side * 0.50, -0.016, -0.036);
        outer.rotation.y = side * -0.2;
        wing.add(freezeStatic(outer));

        // Three distinct layered primary flight feather tips fanned out for crisp sky silhouettes
        for (let fi = 0; fi < 3; fi++) {
          const tip = new THREE.Mesh(primaryTipGeo, isGull ? gullTipMat : pigeonTipMat);
          tip.position.set(side * (0.64 - fi * 0.035), -0.02 - fi * 0.004, -0.015 - fi * 0.056);
          tip.rotation.y = side * (-0.1 - fi * 0.18);
          wing.add(freezeStatic(tip));
        }

        return wing;
      };

      const wingL = buildWing(1);
      const wingR = buildWing(-1);
      root.add(wingL, wingR);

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
      const initialYaw = Math.atan2(vel.x, vel.z);

      root.position.copy(pos);
      this.group.add(root);

      const startGliding = Math.random() < (isGull ? 0.45 : 0.25);

      this.birds.push({
        species,
        root,
        wingL,
        wingR,
        pos,
        vel,
        acc: new THREE.Vector3(),
        flapPhase: Math.random() * Math.PI * 2,
        flapSpeed: isGull ? 6.4 + Math.random() * 1.1 : 10.2 + Math.random() * 2.2,
        isGliding: startGliding,
        beatsRemaining: 3 + Math.floor(Math.random() * 2), // 3–4 beats before gliding
        glideTimer: startGliding
          ? isGull
            ? 1.4 + Math.random() * 1.6
            : 0.65 + Math.random() * 0.65
          : 0,
        wingBlend: startGliding ? 0 : 1,
        prevYaw: initialYaw,
        bankAngle: 0,
        pitchAngle: 0,
        spookTimer: 0,
        spookIntensity: 0,
        maxSpeed: isGull ? 7.4 : 6.6,
        prefAlt,
      });
    }
  }

  public update(dt: number, time: number, playerPos: Vec3, nightFactor: number): void {
    const safeDt = Math.max(0.0001, Math.min(dt, 0.05));
    const sepRadius = 2.8;
    const neighborRadius = 8.5;
    const calmNightMul = 1 - nightFactor * 0.34;

    // Track player movement speed so running near low birds triggers a smooth scatter ascent
    if (this.hasPrevPlayerPos) {
      const pdx = playerPos.x - this.prevPlayerPos.x;
      const pdz = playerPos.z - this.prevPlayerPos.z;
      const instantSpeed = Math.min(14, Math.hypot(pdx, pdz) / safeDt);
      this.smoothedPlayerSpeed = THREE.MathUtils.lerp(
        this.smoothedPlayerSpeed,
        instantSpeed,
        1 - Math.exp(-safeDt * 6)
      );
    } else {
      this.hasPrevPlayerPos = true;
    }
    this.prevPlayerPos.set(playerPos.x, playerPos.y, playerPos.z);

    const playerRunFactor = THREE.MathUtils.clamp((this.smoothedPlayerSpeed - 1.8) / 4.2, 0, 1);
    const scatterRadius = 9.5 + playerRunFactor * 3.8;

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

      // Smooth scatter ascent when player runs or walks close underneath
      const px = b.pos.x - playerPos.x;
      const pz = b.pos.z - playerPos.z;
      const pHoriz = Math.hypot(px, pz);
      const scatterAltCeiling = 10.5 + playerRunFactor * 2.5;
      if (pHoriz < scatterRadius && b.pos.y < scatterAltCeiling) {
        const proximity = (scatterRadius - pHoriz) / scatterRadius;
        const smoothPush = proximity * proximity * (3 - 2 * proximity); // smoothstep curve
        const runBoost = 1 + playerRunFactor * 0.75;
        const invDist = 1 / Math.max(0.6, pHoriz);
        const dirX = px * invDist;
        const dirZ = pz * invDist;
        // Arc slightly tangentially while climbing so scatter fans out gracefully
        const curveSign = i % 2 === 0 ? 1 : -1;
        b.acc.x += (dirX * 0.85 - dirZ * 0.35 * curveSign) * smoothPush * 11.5 * runBoost;
        b.acc.z += (dirZ * 0.85 + dirX * 0.35 * curveSign) * smoothPush * 11.5 * runBoost;
        b.acc.y += smoothPush * (7.5 + playerRunFactor * 5.0);
        b.spookTimer = Math.max(b.spookTimer, 1.5 + playerRunFactor * 0.85);
        b.isGliding = false;
        b.beatsRemaining = Math.max(b.beatsRemaining, 4);
      }

      b.spookTimer = Math.max(0, b.spookTimer - safeDt);
      const targetSpook = b.spookTimer > 0 ? Math.min(1, b.spookTimer * 0.9) : 0;
      b.spookIntensity = THREE.MathUtils.lerp(
        b.spookIntensity,
        targetSpook,
        1 - Math.exp(-safeDt * (targetSpook > b.spookIntensity ? 6.0 : 2.4))
      );

      // Soft altitude spring (rises smoothly during scatter ascent, calmer & higher at night)
      const scatterLift = b.spookIntensity * 4.8;
      const targetAlt = b.prefAlt + nightFactor * 4.5 + scatterLift + Math.sin(time * 0.4 + i) * 1.1;
      b.acc.y += (targetAlt - b.pos.y) * (0.9 + b.spookIntensity * 0.45);

      // Integrate velocity & clamp speed smoothly
      b.vel.addScaledVector(b.acc, safeDt);
      const minSpd = (b.species === 'seagull' ? 3.8 : 3.2) * calmNightMul;
      const maxSpd = b.maxSpeed * (1 + b.spookIntensity * 0.46) * calmNightMul;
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

      // Compute heading & realistic turn-driven banking roll (rotation.z)
      const yaw = Math.atan2(b.vel.x, b.vel.z);
      let dYaw = yaw - b.prevYaw;
      while (dYaw > Math.PI) dYaw -= Math.PI * 2;
      while (dYaw < -Math.PI) dYaw += Math.PI * 2;
      b.prevYaw = yaw;

      const yawRate = THREE.MathUtils.clamp(dYaw / safeDt, -2.8, 2.8);
      // Lateral acceleration projected onto bird's local left axis (+X in local space)
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const lateralAcc = b.acc.x * cosY - b.acc.z * sinY;
      const targetBank = THREE.MathUtils.clamp(-yawRate * 0.44 - lateralAcc * 0.032, -0.68, 0.68);
      b.bankAngle = THREE.MathUtils.lerp(b.bankAngle, targetBank, 1 - Math.exp(-safeDt * 6.2));

      const horiz = Math.hypot(b.vel.x, b.vel.z) || 0.001;
      const targetPitch = THREE.MathUtils.clamp(-Math.atan2(b.vel.y, horiz) * 0.68, -0.52, 0.52);
      b.pitchAngle = THREE.MathUtils.lerp(b.pitchAngle, targetPitch, 1 - Math.exp(-safeDt * 7.0));

      // Alternating flap-and-glide rhythm: 3–4 beats of flapping followed by graceful glide
      const isClimbingSteeply = b.vel.y > 0.75;
      if (b.spookIntensity > 0.15 || isClimbingSteeply) {
        b.isGliding = false;
      }

      if (b.isGliding) {
        b.glideTimer -= safeDt;
        if (b.glideTimer <= 0) {
          b.isGliding = false;
          b.beatsRemaining = 3 + Math.floor(Math.random() * 2); // 3 or 4 wingbeats
          // Start next flap near top of downstroke for natural transition
          b.flapPhase = 0.25;
        }
      } else {
        const flapMul = 1 + b.spookIntensity * 0.62 + (isClimbingSteeply ? 0.22 : 0);
        const prevCycle = Math.floor(b.flapPhase / (Math.PI * 2));
        b.flapPhase += b.flapSpeed * flapMul * safeDt;
        const nextCycle = Math.floor(b.flapPhase / (Math.PI * 2));

        if (nextCycle > prevCycle && b.spookIntensity <= 0.15 && !isClimbingSteeply) {
          b.beatsRemaining -= nextCycle - prevCycle;
          if (b.beatsRemaining <= 0) {
            b.isGliding = true;
            b.glideTimer =
              b.species === 'seagull'
                ? 1.7 + Math.random() * 1.6
                : 0.75 + Math.random() * 0.75;
          }
        }
      }

      const targetWingBlend = b.isGliding ? 0 : 1;
      b.wingBlend = THREE.MathUtils.lerp(b.wingBlend, targetWingBlend, 1 - Math.exp(-safeDt * 7.5));

      // Asymmetric wingbeat (stronger downstroke, softer recovery) blended smoothly with dihedral glide
      const rawWave = Math.sin(b.flapPhase) + 0.2 * Math.sin(b.flapPhase * 2);
      const flapAngle = rawWave * 0.64 + 0.08;
      const glideAngle = (b.species === 'seagull' ? 0.13 : 0.16) + Math.sin(time * 2.1 + i) * 0.035;
      const wingZ = THREE.MathUtils.lerp(glideAngle, flapAngle, b.wingBlend);

      b.wingL.rotation.z = wingZ;
      b.wingR.rotation.z = -wingZ;
      // Subtle wing sweep back while gliding
      const sweepY = (1 - b.wingBlend) * 0.12;
      b.wingL.rotation.y = -sweepY;
      b.wingR.rotation.y = sweepY;

      // Subtle micro body lift pulse synchronized with wing downstroke
      const bodyLiftPulse = -Math.sin(b.flapPhase) * 0.035 * b.wingBlend;
      b.root.position.set(b.pos.x, b.pos.y + bodyLiftPulse, b.pos.z);
      b.root.rotation.set(b.pitchAngle, yaw, b.bankAngle, 'YXZ');
    }
  }

  public dispose(): void {
    this.scene.remove(this.group);
    for (const g of this.ownedGeometries) g.dispose();
    for (const m of this.ownedMaterials) m.dispose();
  }
}
