import * as THREE from 'three';
import type { Vec3, WishLantern } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

const MAX_ACTIVE_LANTERNS = 40;
const STAND_POSITION: Vec3 = { x: -25.5, y: 0, z: -9.5 };
const MAX_ALTITUDE = 48;
const RISE_SPEED_BASE = 0.85;

export interface LanternStandAnchor {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
}

interface ActiveLanternEntry {
  data: WishLantern;
  group: THREE.Group;
  bodyMat: THREE.MeshStandardMaterial;
  flameMat: THREE.MeshBasicMaterial;
  ageOffset: number;
  phase: number;
  driftSeed: number;
  speedMul: number;
  hasLabel: boolean;
}

const PALETTE_LANTERNS = ['#F4D19B', '#E8A75A', '#D4A259', '#E07A5F', '#C95A42', '#F4EFE6'];

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function createSignTexture(title: string, subtitle: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 176;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14171C';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.strokeStyle = 'rgba(212, 162, 89, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(20, 20, canvas.width - 40, canvas.height - 40);

  ctx.fillStyle = '#F4EFE6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 42px Georgia, "Times New Roman", serif';
  ctx.fillText(title, canvas.width / 2, 68);

  ctx.fillStyle = '#D4A259';
  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  ctx.fillText(subtitle, canvas.width / 2, 122);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createWishBadgeTexture(authorName: string, text: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 320;
  canvas.height = 104;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(20, 23, 28, 0.88)';
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 14);
  ctx.fill();

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 3;
  ctx.stroke();

  const clippedText = text.length > 26 ? `${text.slice(0, 25)}…` : text;
  const clippedAuthor = authorName.length > 18 ? `${authorName.slice(0, 17)}…` : authorName;

  ctx.fillStyle = '#F4EFE6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 20px Georgia, serif';
  ctx.fillText(`"${clippedText}"`, canvas.width / 2, 42);

  ctx.fillStyle = '#D4A259';
  ctx.font = '600 15px system-ui, sans-serif';
  ctx.fillText(`— ${clippedAuthor}`, canvas.width / 2, 74);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class WishLanterns {
  private readonly scene: THREE.Scene;
  private readonly collision?: SpatialCollision;
  private readonly root = new THREE.Group();
  private readonly lanternContainer = new THREE.Group();
  private readonly entries = new Map<string, ActiveLanternEntry>();
  private readonly standLanterns: THREE.Group[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly lanternBodyGeo: THREE.BufferGeometry;
  private readonly lanternRimGeo: THREE.BufferGeometry;
  private readonly lanternFlameGeo: THREE.BufferGeometry;
  private readonly lanternTagGeo: THREE.BufferGeometry;
  private readonly badgePlaneGeo: THREE.BufferGeometry;
  private readonly rimMat: THREE.MeshStandardMaterial;
  private readonly tagMat: THREE.MeshStandardMaterial;

  private disposed = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.root.name = 'Festive_WishLanterns';
    this.root.add(this.lanternContainer);
    this.scene.add(this.root);

    // Shared lightweight geometries for rising lanterns
    const bodyPts = [
      new THREE.Vector2(0.14, 0),
      new THREE.Vector2(0.24, 0.12),
      new THREE.Vector2(0.28, 0.38),
      new THREE.Vector2(0.22, 0.62),
      new THREE.Vector2(0.08, 0.68),
    ];
    this.lanternBodyGeo = this.trackGeo(new THREE.LatheGeometry(bodyPts, 10));
    this.lanternRimGeo = this.trackGeo(new THREE.TorusGeometry(0.14, 0.015, 6, 12));
    this.lanternFlameGeo = this.trackGeo(new THREE.SphereGeometry(0.065, 8, 6));
    this.lanternTagGeo = this.trackGeo(new THREE.BoxGeometry(0.06, 0.18, 0.01));
    this.badgePlaneGeo = this.trackGeo(new THREE.PlaneGeometry(1.75, 0.56));

    this.rimMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#4A3121', roughness: 0.85, metalness: 0.1 })
    );
    this.tagMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        emissive: '#D4A259',
        emissiveIntensity: 0.15,
        roughness: 0.9,
      })
    );

    this.buildLaunchStand();
  }

  private trackGeo<T extends THREE.BufferGeometry>(g: T): T {
    this.geometries.push(g);
    return g;
  }

  private trackMat<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  private trackTex<T extends THREE.Texture>(t: T): T {
    this.textures.push(t);
    return t;
  }

  private buildLaunchStand(): void {
    const stand = new THREE.Group();
    stand.name = 'WishLantern_Stand';
    stand.position.set(STAND_POSITION.x, STAND_POSITION.y, STAND_POSITION.z);
    // Face slightly toward center pond & plaza promenade
    stand.rotation.y = Math.atan2(0 - STAND_POSITION.x, 0 - STAND_POSITION.z);

    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 2));
    const woodPlankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.82, roughness: 0.28 })
    );
    const roofSlateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 2, 1));
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 1.5, 1));

    // Raised timber platform
    const base = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 0.22, 1.85)), woodDarkMat);
    base.position.y = 0.11;
    base.receiveShadow = true;
    base.castShadow = true;
    stand.add(base);

    // Corner posts
    const postGeo = this.trackGeo(new THREE.CylinderGeometry(0.065, 0.08, 2.65, 8));
    const postXs = [-1.35, 1.35];
    const postZs = [-0.62, 0.62];
    for (const px of postXs) {
      for (const pz of postZs) {
        const post = new THREE.Mesh(postGeo, woodDarkMat);
        post.position.set(px, 1.52, pz);
        post.castShadow = true;
        stand.add(post);

        const collar = new THREE.Mesh(
          this.trackGeo(new THREE.CylinderGeometry(0.095, 0.095, 0.1, 8)),
          brassMat
        );
        collar.position.set(px, 0.27, pz);
        stand.add(collar);
      }
    }

    // Timber counter table with folded lanterns and brass inkstand
    const counterTop = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.65, 0.1, 1.1)), woodPlankMat);
    counterTop.position.set(0, 0.98, 0.08);
    counterTop.castShadow = true;
    counterTop.receiveShadow = true;
    stand.add(counterTop);

    const counterFront = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.55, 0.72, 0.12)), woodDarkMat);
    counterFront.position.set(0, 0.58, 0.56);
    counterFront.castShadow = true;
    stand.add(counterFront);

    // Crimson cloth runner on counter
    const clothMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.92, metalness: 0.02 })
    );
    const runner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.4, 0.02, 0.72)), clothMat);
    runner.position.set(0, 1.04, 0.08);
    stand.add(runner);

    // Stack of ready-to-launch paper lanterns on counter
    const stackColors = ['#F4EFE6', '#D4A259', '#E07A5F'];
    stackColors.forEach((col, i) => {
      const m = this.trackMat(
        new THREE.MeshStandardMaterial({
          color: col,
          emissive: col,
          emissiveIntensity: 0.12,
          roughness: 0.85,
        })
      );
      const disc = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.18, 0.2, 0.07, 10)), m);
      disc.position.set(-0.78, 1.08 + i * 0.075, 0.1);
      stand.add(disc);
    });

    // Brass writing tray & candle
    const tray = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.03, 0.3)), brassMat);
    tray.position.set(0.62, 1.05, 0.1);
    stand.add(tray);

    const waxMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.7 })
    );
    const candle = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.04, 0.045, 0.18, 8)), waxMat);
    candle.position.set(0.62, 1.15, 0.1);
    stand.add(candle);

    const candleFlameMat = this.trackMat(
      new THREE.MeshBasicMaterial({ color: '#FFCF70' })
    );
    const candleFlame = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.035, 6, 6)), candleFlameMat);
    candleFlame.position.set(0.62, 1.26, 0.1);
    stand.add(candleFlame);

    // Sloped slate canopy with snow cap
    const roof = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.65, 0.16, 2.25)), roofSlateMat);
    roof.position.set(0, 2.86, 0);
    roof.rotation.x = 0.08;
    roof.castShadow = true;
    stand.add(roof);

    const snowCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.52, 0.1, 2.1)), snowMat);
    snowCap.position.set(0, 2.97, 0);
    snowCap.rotation.x = 0.08;
    stand.add(snowCap);

    // Fascia signboard
    const signTex = this.trackTex(createSignTexture('DİLEK FENERİ', '[E] Dilek Tut & Gökyüzüne Sal'));
    const signMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: signTex,
        emissiveMap: signTex,
        emissive: '#FFFFFF',
        emissiveIntensity: 0.45,
        roughness: 0.4,
      })
    );
    const signBoard = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.55, 0.72, 0.09)), signMat);
    signBoard.position.set(0, 2.48, 0.7);
    stand.add(signBoard);

    // Hanging sample lanterns swaying softly along the eaves
    const sampleXs = [-1.05, 0, 1.05];
    sampleXs.forEach((sx, idx) => {
      const sample = this.createLanternVisual(PALETTE_LANTERNS[idx % PALETTE_LANTERNS.length], false);
      sample.group.position.set(sx, 2.02 - (idx === 1 ? 0.1 : 0), 0.92);
      sample.group.scale.setScalar(0.75);
      stand.add(sample.group);
      this.standLanterns.push(sample.group);
    });

    // Warm intimate stand light
    const light = new THREE.PointLight('#F2B25C', 2.2, 11, 1.7);
    light.position.set(0, 2.2, 0.65);
    stand.add(light);

    this.root.add(stand);

    this.collision?.addBox({
      id: 'festive_wish_lantern_stand',
      minX: STAND_POSITION.x - 1.65,
      maxX: STAND_POSITION.x + 1.65,
      minZ: STAND_POSITION.z - 1.05,
      maxZ: STAND_POSITION.z + 1.05,
      maxY: 3.1,
    });
  }

  private createLanternVisual(
    colorHex: string,
    includeGlowSprite = true
  ): {
    group: THREE.Group;
    bodyMat: THREE.MeshStandardMaterial;
    flameMat: THREE.MeshBasicMaterial;
  } {
    const group = new THREE.Group();
    const safeColor = colorHex || '#E8A75A';

    const bodyMat = new THREE.MeshStandardMaterial({
      color: safeColor,
      emissive: safeColor,
      emissiveIntensity: 0.95,
      roughness: 0.68,
      metalness: 0.0,
      transparent: true,
      opacity: 0.94,
    });

    const body = new THREE.Mesh(this.lanternBodyGeo, bodyMat);
    group.add(body);

    const rim = new THREE.Mesh(this.lanternRimGeo, this.rimMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.015;
    group.add(rim);

    const flameMat = new THREE.MeshBasicMaterial({
      color: '#FFF0C2',
      transparent: true,
      opacity: 0.95,
    });
    const flame = new THREE.Mesh(this.lanternFlameGeo, flameMat);
    flame.position.y = 0.14;
    group.add(flame);

    if (includeGlowSprite) {
      const tag = new THREE.Mesh(this.lanternTagGeo, this.tagMat);
      tag.position.y = -0.14;
      group.add(tag);
    }

    return { group, bodyMat, flameMat };
  }

  syncLanterns(lanterns: WishLantern[]): void {
    if (this.disposed) return;

    // Keep the most recent MAX_ACTIVE_LANTERNS
    const slice = lanterns.length > MAX_ACTIVE_LANTERNS
      ? lanterns.slice(lanterns.length - MAX_ACTIVE_LANTERNS)
      : lanterns;

    const incomingIds = new Set<string>();
    for (const item of slice) {
      incomingIds.add(item.id);
      if (this.entries.has(item.id)) continue;

      const seed = hashString(item.id);
      const color = item.color || PALETTE_LANTERNS[Math.floor(seed * PALETTE_LANTERNS.length)];
      const visual = this.createLanternVisual(color, true);

      let hasLabel = false;
      if (item.text && item.text.trim().length > 0) {
        const badgeTex = createWishBadgeTexture(item.authorName || 'Misafir', item.text.trim());
        const badgeMat = new THREE.MeshBasicMaterial({
          map: badgeTex,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const badge = new THREE.Mesh(this.badgePlaneGeo, badgeMat);
        badge.position.set(0, -0.44, 0);
        badge.name = 'wish_badge';
        visual.group.add(badge);
        hasLabel = true;
      }

      const ageSec = Math.max(0, (Date.now() - item.createdAt) / 1000);
      const originX = Number.isFinite(item.origin?.x) ? item.origin.x : STAND_POSITION.x;
      const originY = Number.isFinite(item.origin?.y) ? item.origin.y : 1.55;
      const originZ = Number.isFinite(item.origin?.z) ? item.origin.z : STAND_POSITION.z;

      visual.group.position.set(originX, originY, originZ);
      this.lanternContainer.add(visual.group);

      this.entries.set(item.id, {
        data: {
          ...item,
          origin: { x: originX, y: originY, z: originZ },
        },
        group: visual.group,
        bodyMat: visual.bodyMat,
        flameMat: visual.flameMat,
        ageOffset: Math.min(ageSec, 32),
        phase: seed * Math.PI * 2,
        driftSeed: seed * 2 - 1,
        speedMul: 0.8 + (hashString(`${item.id}:spd`) * 0.45),
        hasLabel,
      });
    }

    // Remove lanterns no longer in server list
    for (const [id, entry] of this.entries.entries()) {
      if (!incomingIds.has(id)) {
        this.disposeEntry(entry);
        this.entries.delete(id);
      }
    }
  }

  private disposeEntry(entry: ActiveLanternEntry): void {
    this.lanternContainer.remove(entry.group);
    entry.bodyMat.dispose();
    entry.flameMat.dispose();
    const badge = entry.group.getObjectByName('wish_badge') as THREE.Mesh | undefined;
    if (badge) {
      const mat = badge.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  }

  getStandAnchor(): LanternStandAnchor {
    return {
      id: 'wish_lantern_stand',
      label: 'Dilek Feneri Sal [E]',
      position: { x: STAND_POSITION.x, y: 1.2, z: STAND_POSITION.z },
      radius: 3.2,
    };
  }

  update(dt: number, time: number): void {
    if (this.disposed) return;

    // Gentle sway on stand sample lanterns
    this.standLanterns.forEach((grp, idx) => {
      grp.rotation.z = Math.sin(time * 1.45 + idx * 1.7) * 0.08;
      grp.rotation.x = Math.cos(time * 1.1 + idx * 2.1) * 0.05;
    });

    // Update rising wish lanterns with smooth wind turbulence
    const safeDt = Math.max(0, Math.min(0.1, dt));
    for (const entry of this.entries.values()) {
      entry.ageOffset += safeDt;
      const cycleDuration = MAX_ALTITUDE / (RISE_SPEED_BASE * entry.speedMul);
      const localAge = entry.ageOffset % cycleDuration;
      const progress = localAge / cycleDuration;

      const y = entry.data.origin.y + 0.6 + localAge * RISE_SPEED_BASE * entry.speedMul;
      const windX =
        Math.sin(time * 0.38 + entry.phase + y * 0.09) * 1.65 +
        entry.driftSeed * localAge * 0.22;
      const windZ =
        Math.cos(time * 0.31 + entry.phase * 1.3 + y * 0.08) * 1.35 +
        Math.sin(entry.phase * 2.7) * localAge * 0.16;

      entry.group.position.set(
        entry.data.origin.x + windX,
        y,
        entry.data.origin.z + windZ
      );

      // Slight tilt into wind
      entry.group.rotation.z = Math.sin(time * 1.1 + entry.phase) * 0.08;
      entry.group.rotation.x = Math.cos(time * 0.9 + entry.phase) * 0.06;
      entry.group.rotation.y = time * 0.18 * (entry.driftSeed >= 0 ? 1 : -1) + entry.phase;

      // Fade in at launch and gently out high in the winter sky
      const fadeIn = Math.min(1, localAge / 1.2);
      const fadeOut = progress > 0.78 ? Math.max(0, (1 - progress) / 0.22) : 1;
      const alpha = fadeIn * fadeOut;

      const flicker = 0.85 + Math.sin(time * 9.5 + entry.phase * 5) * 0.1 + Math.sin(time * 17.3 + entry.phase) * 0.05;
      entry.bodyMat.opacity = alpha * 0.94;
      entry.bodyMat.emissiveIntensity = (0.78 + flicker * 0.26) * alpha;
      entry.flameMat.opacity = alpha * 0.95;

      // Gently hide distant wish card once very high
      if (entry.hasLabel) {
        const badge = entry.group.getObjectByName('wish_badge') as THREE.Mesh | undefined;
        if (badge) {
          const mat = badge.material as THREE.MeshBasicMaterial;
          const badgeFade = progress < 0.35 ? alpha * (1 - progress / 0.35) : 0;
          mat.opacity = Math.max(0, badgeFade * 0.92);
          badge.visible = badgeFade > 0.03;
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const entry of this.entries.values()) {
      this.disposeEntry(entry);
    }
    this.entries.clear();
    this.standLanterns.length = 0;

    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;

    this.collision?.removeByPrefix('festive_wish_lantern_');
    this.scene.remove(this.root);
  }
}
