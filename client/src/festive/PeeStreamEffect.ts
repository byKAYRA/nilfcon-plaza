import * as THREE from 'three';
import type { Vec3 } from '@nilfcon/shared';

interface Droplet {
  mesh: THREE.Mesh;
  vel: THREE.Vector3;
  life: number;
  active: boolean;
}

interface StainDecal {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  active: boolean;
}

/**
 * Hold-to-pee comedic effect: emits a golden arc of droplets and leaves
 * temporary fading yellow snow/ground stains wherever the stream lands!
 */
export class PeeStreamEffect {
  private readonly group = new THREE.Group();
  private readonly droplets: Droplet[] = [];
  private readonly stains: StainDecal[] = [];
  private readonly dropGeo: THREE.SphereGeometry;
  private readonly dropMat: THREE.MeshBasicMaterial;
  private readonly stainGeo: THREE.CircleGeometry;
  private readonly stainTex: THREE.CanvasTexture;
  private nextStainIdx = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = 'NilfConPeeStream';
    this.dropGeo = new THREE.SphereGeometry(0.036, 6, 6);
    this.dropMat = new THREE.MeshBasicMaterial({
      color: '#F5D042',
      transparent: true,
      opacity: 0.9,
    });

    // Soft radial puddle stain texture
    const c = document.createElement('canvas');
    c.width = 64;
    c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
    grad.addColorStop(0, 'rgba(235, 198, 42, 0.85)');
    grad.addColorStop(0.55, 'rgba(224, 185, 36, 0.55)');
    grad.addColorStop(1, 'rgba(224, 185, 36, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    this.stainTex = new THREE.CanvasTexture(c);
    this.stainTex.colorSpace = THREE.SRGBColorSpace;

    this.stainGeo = new THREE.CircleGeometry(0.32, 16);
    this.stainGeo.rotateX(-Math.PI / 2);

    // Pre-allocate pools (0 runtime allocation / 0 stutter!)
    for (let i = 0; i < 64; i++) {
      const mesh = new THREE.Mesh(this.dropGeo, this.dropMat);
      mesh.visible = false;
      this.group.add(mesh);
      this.droplets.push({ mesh, vel: new THREE.Vector3(), life: 0, active: false });
    }
    for (let i = 0; i < 45; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: this.stainTex,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.stainGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.stains.push({ mesh, mat, age: 0, maxAge: 18, active: false });
    }

    scene.add(this.group);
  }

  public emit(origin: Vec3, forward: Vec3): void {
    // Spawn 2 droplets per emit tick
    let spawned = 0;
    for (const d of this.droplets) {
      if (d.active) continue;
      d.active = true;
      d.life = 0.65;
      d.mesh.position.set(
        origin.x + forward.x * 0.25,
        origin.y + 0.56,
        origin.z + forward.z * 0.25
      );
      const spread = (Math.random() - 0.5) * 0.16;
      d.vel.set(
        forward.x * (2.2 + Math.random() * 0.45) + spread,
        0.55 + Math.random() * 0.22,
        forward.z * (2.2 + Math.random() * 0.45) + spread
      );
      d.mesh.visible = true;
      spawned += 1;
      if (spawned >= 2) break;
    }
  }

  private placeStain(x: number, y: number, z: number): void {
    const s = this.stains[this.nextStainIdx];
    this.nextStainIdx = (this.nextStainIdx + 1) % this.stains.length;
    s.active = true;
    s.age = 0;
    s.maxAge = 18;
    const scale = 0.72 + Math.random() * 0.58;
    s.mesh.position.set(x, Math.max(0.03, y + 0.03), z);
    s.mesh.scale.set(scale, 1, scale);
    s.mesh.visible = true;
    s.mat.opacity = 0.85;
  }

  public update(dt: number, getGroundHeight: (x: number, z: number) => number): void {
    for (const d of this.droplets) {
      if (!d.active) continue;
      d.life -= dt;
      d.vel.y -= 9.5 * dt;
      d.mesh.position.addScaledVector(d.vel, dt);

      const gy = getGroundHeight(d.mesh.position.x, d.mesh.position.z);
      if (d.mesh.position.y <= gy + 0.04 || d.life <= 0) {
        if (d.mesh.position.y <= gy + 0.12) {
          this.placeStain(d.mesh.position.x, gy, d.mesh.position.z);
        }
        d.active = false;
        d.mesh.visible = false;
      }
    }

    for (const s of this.stains) {
      if (!s.active) continue;
      s.age += dt;
      if (s.age >= s.maxAge) {
        s.active = false;
        s.mesh.visible = false;
      } else if (s.age > s.maxAge - 4) {
        s.mat.opacity = 0.85 * ((s.maxAge - s.age) / 4);
      }
    }
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    this.dropGeo.dispose();
    this.dropMat.dispose();
    this.stainGeo.dispose();
    this.stainTex.dispose();
    for (const s of this.stains) s.mat.dispose();
  }
}
