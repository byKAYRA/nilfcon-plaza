import * as THREE from 'three';
import type { ItemUseAction, Vec3 } from '@nilfcon/shared';

interface Particle {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  rotVel: THREE.Vector3;
  gravity: number;
  drag: number;
  age: number;
  life: number;
  startScale: number;
  endScale: number;
  fadeOpacity: boolean;
}

interface Emitter {
  origin: THREE.Vector3;
  remaining: number;
  spawnAccum: number;
  rate: number;
  kind: 'sparkler' | 'steam';
}

interface SnowballProjectile {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  trailAccum: number;
}

interface GlowPulse {
  mesh: THREE.Mesh;
  light: THREE.PointLight;
  age: number;
  life: number;
}

interface FireworkRocket {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  age: number;
  fuse: number;
  trailAccum: number;
}

const MAX_SNOWMEN = 10;
const MAX_GIFTS = 12;

export class ItemEffects {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private particles: Particle[] = [];
  private emitters: Emitter[] = [];
  private snowballs: SnowballProjectile[] = [];
  private glowPulses: GlowPulse[] = [];
  private rockets: FireworkRocket[] = [];
  private snowmen: THREE.Group[] = [];
  private gifts: THREE.Group[] = [];

  // Shared lightweight geometries
  private seedGeo = new THREE.BoxGeometry(0.032, 0.012, 0.055);
  private sparkGeo = new THREE.OctahedronGeometry(0.032);
  private confettiGeo = new THREE.PlaneGeometry(0.09, 0.05);
  private puffGeo = new THREE.SphereGeometry(0.09, 8, 6);
  private snowballGeo = new THREE.SphereGeometry(0.115, 12, 10);
  private frostGeo = new THREE.SphereGeometry(0.042, 6, 5);
  private ringGeo = new THREE.TorusGeometry(0.45, 0.05, 8, 24);

  // Shared materials
  private seedMat = new THREE.MeshStandardMaterial({ color: '#3B312B', roughness: 0.85 });
  private seedTanMat = new THREE.MeshStandardMaterial({ color: '#C8A879', roughness: 0.85 });
  private sparkMat = new THREE.MeshBasicMaterial({ color: '#FFE082' });
  private sparkHotMat = new THREE.MeshBasicMaterial({ color: '#FFF8DC' });
  private snowMat = new THREE.MeshStandardMaterial({ color: '#F3F8FC', roughness: 0.82 });
  private frostMat = new THREE.MeshBasicMaterial({
    color: '#DDF2FF',
    transparent: true,
    opacity: 0.85,
  });
  private steamMat = new THREE.MeshBasicMaterial({
    color: '#F6F4EF',
    transparent: true,
    opacity: 0.42,
    depthWrite: false,
  });
  private confettiColors = ['#C24136', '#D4A259', '#2D5447', '#F4EFE6', '#7FB7BE', '#E07A5F'];
  private confettiMats: THREE.MeshBasicMaterial[];
  private crumbMat = new THREE.MeshStandardMaterial({ color: '#B87B44', roughness: 0.9 });
  private heartMat = new THREE.MeshBasicMaterial({ color: '#E06B7D' });
  private sparkMatCache = new Map<string, THREE.MeshBasicMaterial>();

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.scene.add(this.root);
    this.confettiMats = this.confettiColors.map(
      (color) => new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide })
    );
  }

  public trigger(action: ItemUseAction, origin: Vec3, direction?: Vec3): void {
    const o = new THREE.Vector3(origin.x, origin.y, origin.z);
    const dir = direction
      ? new THREE.Vector3(direction.x, direction.y, direction.z).normalize()
      : new THREE.Vector3(0, 0, 1);

    switch (action) {
      case 'eat_seeds':
        this.spawnSeedShells(o, dir);
        break;
      case 'drink_warm':
        this.emitters.push({
          origin: o.clone().add(new THREE.Vector3(0, 0.12, 0)),
          remaining: 2.2,
          spawnAccum: 0,
          rate: 8,
          kind: 'steam',
        });
        break;
      case 'eat_food':
        this.spawnCrumbs(o);
        break;
      case 'sparkler':
        this.emitters.push({
          origin: o.clone(),
          remaining: 3.6,
          spawnAccum: 0,
          rate: 42,
          kind: 'sparkler',
        });
        break;
      case 'confetti':
        this.spawnConfetti(o, dir);
        break;
      case 'firework_hand':
        this.spawnFireworkRocket(o);
        break;
      case 'party_horn':
        this.spawnPartyHorn(o, dir);
        break;
      case 'snow_spray':
        this.spawnSnowSpray(o, dir);
        break;
      case 'snowball_throw':
        this.spawnSnowball(o, dir);
        break;
      case 'build_snowman':
        this.spawnSnowman(o, dir);
        break;
      case 'throw_gift':
        this.spawnGiftBox(o, dir);
        break;
      case 'hand_warmer':
        this.spawnHandWarmerGlow(o);
        break;
      case 'glowstick':
        this.spawnSparkBurst(o, 12, '#F4A261', 2.4);
        break;
      case 'feed_pet':
        this.spawnFeedPetBurst(o);
        break;
      default:
        break;
    }
  }

  private pushParticle(
    mesh: THREE.Mesh,
    vel: THREE.Vector3,
    life: number,
    options: Partial<{
      gravity: number;
      drag: number;
      rotSpeed: number;
      startScale: number;
      endScale: number;
      fadeOpacity: boolean;
    }> = {}
  ): void {
    const rotSpeed = options.rotSpeed ?? 4;
    this.root.add(mesh);
    this.particles.push({
      mesh,
      vel,
      rotVel: new THREE.Vector3(
        (Math.random() - 0.5) * rotSpeed,
        (Math.random() - 0.5) * rotSpeed,
        (Math.random() - 0.5) * rotSpeed
      ),
      gravity: options.gravity ?? -9.8,
      drag: options.drag ?? 0.98,
      age: 0,
      life,
      startScale: options.startScale ?? 1,
      endScale: options.endScale ?? 0.25,
      fadeOpacity: options.fadeOpacity ?? false,
    });
  }

  private spawnSeedShells(origin: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 16; i++) {
      const m = new THREE.Mesh(this.seedGeo, i % 2 === 0 ? this.seedMat : this.seedTanMat);
      m.position.copy(origin).add(
        new THREE.Vector3((Math.random() - 0.5) * 0.14, 0.1 + Math.random() * 0.1, (Math.random() - 0.5) * 0.14)
      );
      const vel = dir
        .clone()
        .multiplyScalar(1.0 + Math.random() * 1.6)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 1.5,
            1.2 + Math.random() * 1.2,
            (Math.random() - 0.5) * 1.5
          )
        );
      this.pushParticle(m, vel, 1.35 + Math.random() * 0.6, {
        gravity: -6.2,
        drag: 0.94,
        rotSpeed: 12,
        startScale: 1.0,
        endScale: 0.85,
      });
    }
  }

  private spawnCrumbs(origin: THREE.Vector3): void {
    for (let i = 0; i < 10; i++) {
      const m = new THREE.Mesh(this.frostGeo, this.crumbMat);
      m.position.copy(origin).add(new THREE.Vector3(0, 0.08, 0));
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 2.0,
        1.1 + Math.random() * 1.4,
        (Math.random() - 0.5) * 2.0
      );
      this.pushParticle(m, vel, 0.75 + Math.random() * 0.35, {
        gravity: -8.5,
        drag: 0.95,
        startScale: 0.65,
        endScale: 0.1,
      });
    }
  }

  private spawnConfetti(origin: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 42; i++) {
      const mat = this.confettiMats[i % this.confettiMats.length];
      const m = new THREE.Mesh(this.confettiGeo, mat);
      m.position.copy(origin);
      const vel = dir
        .clone()
        .multiplyScalar(1.5 + Math.random() * 2.8)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 3.8,
            2.6 + Math.random() * 3.2,
            (Math.random() - 0.5) * 3.8
          )
        );
      this.pushParticle(m, vel, 2.2 + Math.random() * 1.2, {
        gravity: -3.2,
        drag: 0.92,
        rotSpeed: 14,
        startScale: 0.9 + Math.random() * 0.5,
        endScale: 0.65,
      });
    }
  }

  private spawnPartyHorn(origin: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 18; i++) {
      const mat = this.confettiMats[i % this.confettiMats.length];
      const m = new THREE.Mesh(this.confettiGeo, mat);
      m.position.copy(origin);
      const vel = dir
        .clone()
        .multiplyScalar(3.2 + Math.random() * 2.6)
        .add(
          new THREE.Vector3(
            (Math.random() - 0.5) * 2.1,
            0.8 + Math.random() * 1.8,
            (Math.random() - 0.5) * 2.1
          )
        );
      this.pushParticle(m, vel, 1.4 + Math.random() * 0.5, {
        gravity: -4.2,
        drag: 0.93,
        rotSpeed: 16,
        startScale: 0.9,
        endScale: 0.25,
      });
    }
  }

  private spawnSnowSpray(origin: THREE.Vector3, dir: THREE.Vector3): void {
    for (let i = 0; i < 34; i++) {
      const mat = this.frostMat.clone();
      const m = new THREE.Mesh(this.frostGeo, mat);
      m.position.copy(origin);
      const spread = new THREE.Vector3(
        (Math.random() - 0.5) * 1.8,
        (Math.random() - 0.35) * 1.3,
        (Math.random() - 0.5) * 1.8
      );
      const vel = dir.clone().multiplyScalar(3.4 + Math.random() * 2.8).add(spread);
      this.pushParticle(m, vel, 0.85 + Math.random() * 0.5, {
        gravity: -2.0,
        drag: 0.93,
        startScale: 0.7 + Math.random() * 0.6,
        endScale: 1.4,
        fadeOpacity: true,
      });
    }
  }

  private spawnSparkBurst(origin: THREE.Vector3, count: number, colorHex: string, speed: number): void {
    let mat = this.sparkMatCache.get(colorHex);
    if (!mat) {
      mat = new THREE.MeshBasicMaterial({ color: colorHex });
      this.sparkMatCache.set(colorHex, mat);
    }
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(this.sparkGeo, mat);
      m.position.copy(origin);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const spd = speed * (0.45 + Math.random() * 0.75);
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * spd,
        Math.cos(phi) * spd,
        Math.sin(phi) * Math.sin(theta) * spd
      );
      this.pushParticle(m, vel, 0.55 + Math.random() * 0.45, {
        gravity: -5.5,
        drag: 0.95,
        rotSpeed: 10,
        startScale: 1.1,
        endScale: 0.05,
      });
    }
  }

  private spawnFireworkRocket(origin: THREE.Vector3): void {
    const rocket = new THREE.Mesh(this.sparkGeo, this.sparkHotMat);
    rocket.scale.setScalar(2.0);
    rocket.position.copy(origin);
    this.root.add(rocket);
    this.rockets.push({
      mesh: rocket,
      vel: new THREE.Vector3((Math.random() - 0.5) * 1.4, 12.5, (Math.random() - 0.5) * 1.4),
      age: 0,
      fuse: 0.95 + Math.random() * 0.35,
      trailAccum: 0,
    });
  }

  private spawnSnowball(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const ball = new THREE.Mesh(this.snowballGeo, this.snowMat);
    ball.castShadow = true;
    ball.position.copy(origin).addScaledVector(dir, 0.35);
    this.root.add(ball);
    const vel = dir.clone().multiplyScalar(13.5).add(new THREE.Vector3(0, 4.2, 0));
    this.snowballs.push({
      mesh: ball,
      vel,
      age: 0,
      trailAccum: 0,
    });
  }

  private spawnSnowman(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const pos = origin.clone().addScaledVector(dir, 1.35);
    pos.y = 0;

    const sm = new THREE.Group();
    const bottom = new THREE.Mesh(new THREE.SphereGeometry(0.38, 16, 12), this.snowMat);
    bottom.position.set(0, 0.3, 0);
    bottom.castShadow = true;
    const mid = new THREE.Mesh(new THREE.SphereGeometry(0.27, 16, 12), this.snowMat);
    mid.position.set(0, 0.72, 0);
    mid.castShadow = true;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), this.snowMat);
    head.position.set(0, 1.06, 0);
    head.castShadow = true;
    sm.add(bottom, mid, head);

    // Carrot nose
    const nose = new THREE.Mesh(
      new THREE.ConeGeometry(0.036, 0.19, 10),
      new THREE.MeshStandardMaterial({ color: '#E07030', roughness: 0.7 })
    );
    nose.rotation.x = Math.PI / 2;
    nose.position.set(0, 1.06, 0.25);
    sm.add(nose);

    // Coal eyes + buttons
    const coalMat = new THREE.MeshStandardMaterial({ color: '#1F2328', roughness: 0.9 });
    for (const ox of [-0.07, 0.07]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), coalMat);
      eye.position.set(ox, 1.12, 0.175);
      sm.add(eye);
    }
    for (const by of [0.64, 0.76, 0.86]) {
      const btn = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), coalMat);
      btn.position.set(0, by, 0.26);
      sm.add(btn);
    }

    // Festive red scarf + tiny black hat
    const scarfMat = new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.85 });
    const scarf = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.042, 8, 16), scarfMat);
    scarf.rotation.x = Math.PI / 2;
    scarf.position.set(0, 0.91, 0);
    const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.23, 0.03, 14), coalMat);
    hatBrim.position.set(0, 1.24, 0);
    const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.14, 0.19, 14), coalMat);
    hatTop.position.set(0, 1.34, 0);
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.142, 0.04, 14), scarfMat);
    band.position.set(0, 1.27, 0);
    sm.add(scarf, hatBrim, hatTop, band);

    // Stick arms
    const stickMat = new THREE.MeshStandardMaterial({ color: '#5A3A24', roughness: 0.9 });
    for (const side of [-1, 1]) {
      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.36, 6), stickMat);
      arm.position.set(side * 0.36, 0.78, 0);
      arm.rotation.z = side * -1.05;
      sm.add(arm);
    }

    sm.position.copy(pos);
    sm.rotation.y = Math.atan2(-dir.x, -dir.z);
    this.root.add(sm);
    this.snowmen.push(sm);

    // Keep up to 10 persistent snowmen
    while (this.snowmen.length > MAX_SNOWMEN) {
      const old = this.snowmen.shift();
      if (old) {
        this.root.remove(old);
        this.disposeTree(old);
      }
    }

    // Little snow poof around base
    this.spawnSnowSpray(pos.clone().add(new THREE.Vector3(0, 0.5, 0)), new THREE.Vector3(0, 0.8, 0));
  }

  private spawnGiftBox(origin: THREE.Vector3, dir: THREE.Vector3): void {
    const pos = origin.clone().addScaledVector(dir, 1.0);
    pos.y = 0;

    const gift = new THREE.Group();
    const boxMat = new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.45, metalness: 0.08 });
    const goldMat = new THREE.MeshStandardMaterial({ color: '#D4A259', roughness: 0.28, metalness: 0.78 });

    const box = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.38, 0.46), boxMat);
    box.position.y = 0.19;
    box.castShadow = true;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.1, 0.5), boxMat);
    lid.position.y = 0.41;
    lid.castShadow = true;
    const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.52, 0.48, 0.075), goldMat);
    rib1.position.y = 0.23;
    const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.48, 0.52), goldMat);
    rib2.position.y = 0.23;
    const bow1 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 8, 12), goldMat);
    bow1.position.set(-0.07, 0.5, 0);
    bow1.rotation.z = 0.55;
    const bow2 = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 8, 12), goldMat);
    bow2.position.set(0.07, 0.5, 0);
    bow2.rotation.z = -0.55;

    gift.add(box, lid, rib1, rib2, bow1, bow2);
    gift.position.copy(pos);
    gift.rotation.y = Math.random() * Math.PI * 2;
    this.root.add(gift);
    this.gifts.push(gift);

    while (this.gifts.length > MAX_GIFTS) {
      const old = this.gifts.shift();
      if (old) {
        this.root.remove(old);
        this.disposeTree(old);
      }
    }

    this.spawnSparkBurst(pos.clone().add(new THREE.Vector3(0, 0.45, 0)), 14, '#F2C14E', 2.8);
  }

  private spawnHandWarmerGlow(origin: THREE.Vector3): void {
    const mat = new THREE.MeshBasicMaterial({
      color: '#FFA54F',
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ring = new THREE.Mesh(this.ringGeo, mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.copy(origin);
    this.root.add(ring);

    const light = new THREE.PointLight('#FF9C42', 4.5, 7, 2);
    light.position.copy(origin);
    this.root.add(light);

    this.glowPulses.push({ mesh: ring, light, age: 0, life: 1.1 });
    this.spawnSparkBurst(origin, 12, '#FFD280', 2.2);
  }

  private spawnFeedPetBurst(origin: THREE.Vector3): void {
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(this.sparkGeo, this.heartMat);
      m.position.copy(origin).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.1, (Math.random() - 0.5) * 0.4));
      const vel = new THREE.Vector3(
        (Math.random() - 0.5) * 1.1,
        1.4 + Math.random() * 0.9,
        (Math.random() - 0.5) * 1.1
      );
      this.pushParticle(m, vel, 1.1 + Math.random() * 0.4, {
        gravity: -0.6,
        drag: 0.96,
        startScale: 1.3,
        endScale: 0.1,
      });
    }
  }

  public update(dt: number): void {
    // Active emitters (sparkler fountain & warm drink steam)
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const em = this.emitters[i];
      em.remaining -= dt;
      em.spawnAccum += dt * em.rate;
      while (em.spawnAccum >= 1) {
        em.spawnAccum -= 1;
        if (em.kind === 'sparkler') {
          const m = new THREE.Mesh(
            this.sparkGeo,
            Math.random() < 0.45 ? this.sparkHotMat : this.sparkMat
          );
          m.position.copy(em.origin);
          const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 2.8,
            0.8 + Math.random() * 2.2,
            (Math.random() - 0.5) * 2.8
          );
          this.pushParticle(m, vel, 0.25 + Math.random() * 0.26, {
            gravity: -6.5,
            drag: 0.94,
            rotSpeed: 12,
            startScale: 0.85,
            endScale: 0.05,
          });
        } else {
          const mat = this.steamMat.clone();
          const m = new THREE.Mesh(this.puffGeo, mat);
          m.position.copy(em.origin).add(
            new THREE.Vector3((Math.random() - 0.5) * 0.1, 0, (Math.random() - 0.5) * 0.1)
          );
          const vel = new THREE.Vector3(
            (Math.random() - 0.5) * 0.25,
            0.7 + Math.random() * 0.45,
            (Math.random() - 0.5) * 0.25
          );
          this.pushParticle(m, vel, 0.9 + Math.random() * 0.45, {
            gravity: 0.15,
            drag: 0.98,
            startScale: 0.45,
            endScale: 1.45,
            fadeOpacity: true,
          });
        }
      }
      if (em.remaining <= 0) {
        this.emitters.splice(i, 1);
      }
    }

    // Snowball projectiles
    for (let i = this.snowballs.length - 1; i >= 0; i--) {
      const sb = this.snowballs[i];
      sb.age += dt;
      sb.vel.y -= 9.8 * dt;
      sb.mesh.position.addScaledVector(sb.vel, dt);

      sb.trailAccum += dt * 32;
      while (sb.trailAccum >= 1) {
        sb.trailAccum -= 1;
        const tMat = this.frostMat.clone();
        const trail = new THREE.Mesh(this.frostGeo, tMat);
        trail.position.copy(sb.mesh.position);
        this.pushParticle(trail, new THREE.Vector3(0, 0.1, 0), 0.35, {
          gravity: -0.5,
          drag: 0.95,
          startScale: 0.85,
          endScale: 0.1,
          fadeOpacity: true,
        });
      }

      if (sb.mesh.position.y <= 0.12 || sb.age > 3.2) {
        const hitPos = sb.mesh.position.clone();
        hitPos.y = Math.max(0.14, hitPos.y);
        this.spawnSnowSpray(hitPos, new THREE.Vector3(0, 1, 0));
        this.root.remove(sb.mesh);
        this.snowballs.splice(i, 1);
      }
    }

    // Hand firework rockets
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rk = this.rockets[i];
      rk.age += dt;
      rk.vel.y -= 2.0 * dt;
      rk.mesh.position.addScaledVector(rk.vel, dt);

      rk.trailAccum += dt * 30;
      while (rk.trailAccum >= 1) {
        rk.trailAccum -= 1;
        const spark = new THREE.Mesh(this.sparkGeo, this.sparkMat);
        spark.position.copy(rk.mesh.position);
        this.pushParticle(
          spark,
          new THREE.Vector3((Math.random() - 0.5) * 0.6, -1.2, (Math.random() - 0.5) * 0.6),
          0.35,
          { gravity: -2, startScale: 0.7, endScale: 0.05 }
        );
      }

      if (rk.age >= rk.fuse) {
        const col = this.confettiColors[Math.floor(Math.random() * this.confettiColors.length)];
        this.spawnSparkBurst(rk.mesh.position.clone(), 28, col, 6.2);
        this.spawnSparkBurst(rk.mesh.position.clone(), 16, '#FFF3C4', 3.8);
        this.root.remove(rk.mesh);
        this.rockets.splice(i, 1);
      }
    }

    // Hand warmer glow pulses
    for (let i = this.glowPulses.length - 1; i >= 0; i--) {
      const gp = this.glowPulses[i];
      gp.age += dt;
      const t = gp.age / gp.life;
      if (t >= 1) {
        this.root.remove(gp.mesh);
        this.root.remove(gp.light);
        (gp.mesh.material as THREE.Material).dispose();
        this.glowPulses.splice(i, 1);
      } else {
        gp.mesh.scale.setScalar(0.6 + t * 2.8);
        (gp.mesh.material as THREE.MeshBasicMaterial).opacity = (1 - t) * 0.72;
        gp.light.intensity = (1 - t) * 4.5;
      }
    }

    // Generic particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.root.remove(p.mesh);
        if (p.fadeOpacity && p.mesh.material instanceof THREE.Material) {
          p.mesh.material.dispose();
        }
        this.particles.splice(i, 1);
        continue;
      }

      const t = p.age / p.life;
      p.vel.y += p.gravity * dt;
      p.vel.multiplyScalar(Math.pow(p.drag, dt * 60));
      p.mesh.position.addScaledVector(p.vel, dt);

      if (p.mesh.position.y < 0.025 && p.gravity < 0) {
        p.mesh.position.y = 0.025;
        p.vel.y *= -0.18;
        p.vel.x *= 0.6;
        p.vel.z *= 0.6;
      }

      p.mesh.rotation.x += p.rotVel.x * dt;
      p.mesh.rotation.y += p.rotVel.y * dt;
      p.mesh.rotation.z += p.rotVel.z * dt;

      const s = p.startScale + (p.endScale - p.startScale) * t;
      p.mesh.scale.setScalar(s);

      if (p.fadeOpacity && p.mesh.material instanceof THREE.MeshBasicMaterial) {
        p.mesh.material.opacity = (1 - t) * 0.72;
      }
    }
  }

  private disposeTree(obj: THREE.Object3D): void {
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    obj.traverse((child) => {
      if (child instanceof THREE.Mesh) {
        if (child.geometry !== this.snowballGeo) geos.add(child.geometry);
        const list = Array.isArray(child.material) ? child.material : [child.material];
        for (const m of list) {
          if (m !== this.snowMat) mats.add(m);
        }
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  }

  public dispose(): void {
    for (const p of this.particles) {
      this.root.remove(p.mesh);
      if (p.fadeOpacity && p.mesh.material instanceof THREE.Material) {
        p.mesh.material.dispose();
      }
    }
    this.particles = [];
    for (const gp of this.glowPulses) {
      this.root.remove(gp.mesh);
      this.root.remove(gp.light);
      (gp.mesh.material as THREE.Material).dispose();
    }
    this.glowPulses = [];
    for (const sm of this.snowmen) {
      this.root.remove(sm);
      this.disposeTree(sm);
    }
    this.snowmen = [];
    for (const g of this.gifts) {
      this.root.remove(g);
      this.disposeTree(g);
    }
    this.gifts = [];
    this.emitters = [];
    this.snowballs = [];
    this.rockets = [];

    this.scene.remove(this.root);

    this.seedGeo.dispose();
    this.sparkGeo.dispose();
    this.confettiGeo.dispose();
    this.puffGeo.dispose();
    this.snowballGeo.dispose();
    this.frostGeo.dispose();
    this.ringGeo.dispose();

    this.seedMat.dispose();
    this.seedTanMat.dispose();
    this.sparkMat.dispose();
    this.sparkHotMat.dispose();
    this.snowMat.dispose();
    this.frostMat.dispose();
    this.steamMat.dispose();
    this.crumbMat.dispose();
    this.heartMat.dispose();
    for (const m of this.confettiMats) m.dispose();
    for (const m of this.sparkMatCache.values()) m.dispose();
    this.sparkMatCache.clear();
  }
}
