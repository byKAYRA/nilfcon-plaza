import * as THREE from 'three';
import type { MemoryPhoto, Vec3 } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

const BOARD_POSITION: Vec3 = { x: -14, y: 0, z: -20 };
const MAX_POLAROIDS = 6;

export interface PhotoBoardAnchor {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
}

interface PolaroidSlot {
  group: THREE.Group;
  canvas: HTMLCanvasElement;
  tex: THREE.CanvasTexture;
  mat: THREE.MeshBasicMaterial;
  photoId: string | null;
}

function createArchBannerTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#14171C';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 8;
  ctx.strokeRect(10, 10, canvas.width - 20, canvas.height - 20);

  ctx.fillStyle = '#D4A259';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 104px Georgia, "Times New Roman", serif';
  ctx.fillText('2027', canvas.width / 2, 86);

  ctx.fillStyle = '#F4EFE6';
  ctx.font = '600 22px system-ui, -apple-system, sans-serif';
  ctx.fillText('NİLFCON HATIRA KÖŞESİ', canvas.width / 2, 148);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function createCorkTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#8F643E';
  ctx.fillRect(0, 0, 256, 256);

  // Fine organic cork grain
  for (let i = 0; i < 1800; i++) {
    const x = (Math.sin(i * 12.9898) * 43758.5453) % 1;
    const y = (Math.sin(i * 78.233) * 43758.5453) % 1;
    const px = Math.abs(x) * 256;
    const py = Math.abs(y) * 256;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(62, 39, 22, 0.35)' : i % 2 === 0 ? 'rgba(181, 134, 86, 0.32)' : 'rgba(116, 79, 48, 0.3)';
    ctx.fillRect(px, py, 2 + (i % 3), 2 + ((i + 1) % 2));
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 1);
  tex.needsUpdate = true;
  return tex;
}

function paintPolaroidPlaceholder(canvas: HTMLCanvasElement, label = 'Anı Bırak'): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = '#F4EFE6';
  ctx.fillRect(0, 0, w, h);

  // Inner photo frame
  const pad = 16;
  const imgH = 198;
  const grad = ctx.createLinearGradient(0, pad, w, pad + imgH);
  grad.addColorStop(0, '#1C2128');
  grad.addColorStop(1, '#2D5447');
  ctx.fillStyle = grad;
  ctx.fillRect(pad, pad, w - pad * 2, imgH);

  // Subtle decorative stars/frame mark
  ctx.strokeStyle = 'rgba(212, 162, 89, 0.55)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad + 12, pad + 12, w - (pad + 12) * 2, imgH - 24);

  ctx.fillStyle = '#D4A259';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 28px Georgia, serif';
  ctx.fillText('2027', w / 2, pad + imgH / 2 - 12);

  ctx.fillStyle = 'rgba(244, 239, 230, 0.8)';
  ctx.font = '500 16px system-ui, sans-serif';
  ctx.fillText(label, w / 2, pad + imgH / 2 + 22);

  // Bottom handwritten caption strip
  ctx.fillStyle = '#252B34';
  ctx.font = 'italic 18px Georgia, serif';
  ctx.fillText('NilfCon Meydanı', w / 2, h - 28);
}

function paintPolaroidPhoto(
  canvas: HTMLCanvasElement,
  img: HTMLImageElement,
  photo: MemoryPhoto
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = '#F4EFE6';
  ctx.fillRect(0, 0, w, h);

  const pad = 16;
  const boxW = w - pad * 2;
  const boxH = 198;

  // Cover-fit aspect crop into polaroid frame
  const naturalW = img.naturalWidth || img.width;
  const naturalH = img.naturalHeight || img.height;
  if (naturalW > 0 && naturalH > 0) {
    const srcRatio = naturalW / naturalH;
    const dstRatio = boxW / boxH;
    let sx = 0;
    let sy = 0;
    let sw = naturalW;
    let sh = naturalH;
    if (srcRatio > dstRatio) {
      sw = naturalH * dstRatio;
      sx = (naturalW - sw) / 2;
    } else {
      sh = naturalW / dstRatio;
      sy = (naturalH - sh) / 2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, pad, pad, boxW, boxH);
  }

  // Warm subtle border vignette
  ctx.strokeStyle = 'rgba(20, 23, 28, 0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(pad, pad, boxW, boxH);

  const rawCaption = (photo.caption || photo.authorName || 'NilfCon Anısı').trim();
  const caption = rawCaption.length > 22 ? `${rawCaption.slice(0, 21)}…` : rawCaption;

  ctx.fillStyle = '#1C2128';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'italic 17px Georgia, serif';
  ctx.fillText(caption, w / 2, h - 34);

  if (photo.authorName) {
    const author = photo.authorName.slice(0, 18);
    ctx.fillStyle = '#8C5B35';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillText(`— ${author}`, w / 2, h - 14);
  }
}

export class MemoryPhotoBoard {
  private readonly scene: THREE.Scene;
  private readonly collision?: SpatialCollision;
  private readonly root = new THREE.Group();
  private readonly slots: PolaroidSlot[] = [];
  private readonly bulbs: THREE.MeshBasicMaterial[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private disposed = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.root.name = 'Festive_MemoryPhotoBoard';
    this.scene.add(this.root);

    this.buildArchAndBoard();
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

  private buildArchAndBoard(): void {
    const g = new THREE.Group();
    g.position.set(BOARD_POSITION.x, BOARD_POSITION.y, BOARD_POSITION.z);
    // Face southeast toward the central pond & plaza promenade
    g.rotation.y = Math.atan2(0 - BOARD_POSITION.x, 12 - BOARD_POSITION.z);

    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 2));
    const woodPlankMat = this.trackMat(PBRTextureFactory.createMaterial('wood_plank', 2, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.84, roughness: 0.28 })
    );
    const pineMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#2D5447', roughness: 0.88, metalness: 0.02 })
    );
    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.65 })
    );
    const snowMat = this.trackMat(PBRTextureFactory.createMaterial('snow', 1.5, 1));

    // Low wooden deck runner beneath arch
    const deck = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.6, 0.14, 1.8)), woodPlankMat);
    deck.position.set(0, 0.07, 0);
    deck.receiveShadow = true;
    g.add(deck);

    // Tall outer wooden photo arch posts ("2027")
    const pillarGeo = this.trackGeo(new THREE.BoxGeometry(0.28, 3.85, 0.28));
    for (const sx of [-2.45, 2.45]) {
      const pillar = new THREE.Mesh(pillarGeo, woodDarkMat);
      pillar.position.set(sx, 2.0, 0);
      pillar.castShadow = true;
      g.add(pillar);

      const foot = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.46, 0.28, 0.46)), brassMat);
      foot.position.set(sx, 0.22, 0);
      g.add(foot);
    }

    // Top arch beam + snow trim
    const topBeam = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.5, 0.26, 0.42)), woodDarkMat);
    topBeam.position.set(0, 3.92, 0);
    topBeam.castShadow = true;
    g.add(topBeam);

    const snowCap = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(5.38, 0.1, 0.36)), snowMat);
    snowCap.position.set(0, 4.08, 0);
    g.add(snowCap);

    // Illuminated "2027" wooden sign above the arch
    const bannerTex = this.trackTex(createArchBannerTexture());
    const bannerMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: bannerTex,
        emissiveMap: bannerTex,
        emissive: '#FFFFFF',
        emissiveIntensity: 0.62,
        roughness: 0.35,
      })
    );
    const banner = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(3.2, 1.15, 0.14)), bannerMat);
    banner.position.set(0, 4.55, 0.04);
    banner.castShadow = true;
    g.add(banner);

    // Warm string bulb garland along top beam & posts
    const bulbGeo = this.trackGeo(new THREE.SphereGeometry(0.055, 8, 6));
    const bulbPositions: [number, number, number][] = [];
    for (let i = 0; i < 9; i++) {
      const bx = -2.0 + i * 0.5;
      const sag = -Math.sin((i / 8) * Math.PI) * 0.22;
      bulbPositions.push([bx, 3.74 + sag, 0.24]);
    }
    for (let j = 0; j < 4; j++) {
      const by = 1.1 + j * 0.78;
      bulbPositions.push([-2.26, by, 0.18]);
      bulbPositions.push([2.26, by, 0.18]);
    }

    bulbPositions.forEach(([bx, by, bz], idx) => {
      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({ color: idx % 2 === 0 ? '#FFE3A3' : '#D4A259' })
      );
      const mesh = new THREE.Mesh(bulbGeo, mat);
      mesh.position.set(bx, by, bz);
      g.add(mesh);
      this.bulbs.push(mat);
    });

    // Subtle forest-pine garland swag across top corners
    const garlandGeo = this.trackGeo(new THREE.CylinderGeometry(0.09, 0.09, 1.5, 7));
    for (const sx of [-1.7, 1.7]) {
      const swag = new THREE.Mesh(garlandGeo, pineMat);
      swag.rotation.z = Math.PI / 2 + (sx < 0 ? -0.18 : 0.18);
      swag.position.set(sx, 3.78, 0.18);
      g.add(swag);
    }

    // Physical 3D cork/timber Memory Board nested cleanly inside the arch frame
    const boardFrame = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(4.15, 2.38, 0.16)), woodDarkMat);
    boardFrame.position.set(0, 1.98, -0.04);
    boardFrame.castShadow = true;
    boardFrame.receiveShadow = true;
    g.add(boardFrame);

    const corkTex = this.trackTex(createCorkTexture());
    const corkMat = this.trackMat(
      new THREE.MeshStandardMaterial({ map: corkTex, roughness: 0.96, metalness: 0.0 })
    );
    const corkSurface = new THREE.Mesh(this.trackGeo(new THREE.PlaneGeometry(3.86, 2.1)), corkMat);
    corkSurface.position.set(0, 1.98, 0.045);
    g.add(corkSurface);

    // 6 pinned Polaroid photo slots (2 rows x 3 columns) with subtle organic tilts
    const polaroidGeo = this.trackGeo(new THREE.PlaneGeometry(0.98, 1.12));
    const pinGeo = this.trackGeo(new THREE.SphereGeometry(0.032, 8, 6));
    const tilts = [0.06, -0.04, 0.08, -0.07, 0.05, -0.05];

    for (let i = 0; i < MAX_POLAROIDS; i++) {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const px = (col - 1) * 1.22;
      const py = row === 0 ? 2.48 : 1.46;

      const slotGroup = new THREE.Group();
      slotGroup.position.set(px, py, 0.065 + (i % 2) * 0.004);
      slotGroup.rotation.z = tilts[i % tilts.length];

      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 288;
      paintPolaroidPlaceholder(canvas, i === 0 ? '[E] Fotoğraf As' : 'Boş Çerçeve');

      const tex = this.trackTex(new THREE.CanvasTexture(canvas));
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.flipY = true;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.generateMipmaps = false;
      tex.needsUpdate = true;

      const mat = this.trackMat(
        new THREE.MeshBasicMaterial({
          map: tex,
          color: 0xffffff,
          toneMapped: false,
        })
      );

      const card = new THREE.Mesh(polaroidGeo, mat);
      slotGroup.add(card);

      // Little crimson or brass pushpin
      const pin = new THREE.Mesh(pinGeo, i % 2 === 0 ? crimsonMat : brassMat);
      pin.position.set(0, 0.5, 0.02);
      slotGroup.add(pin);

      g.add(slotGroup);
      this.slots.push({ group: slotGroup, canvas, tex, mat, photoId: null });
    }

    // Subtle warm gallery light washing the cork board
    const boardLight = new THREE.PointLight('#F2C57C', 2.4, 9.5, 1.8);
    boardLight.position.set(0, 3.25, 1.25);
    g.add(boardLight);

    this.root.add(g);

    this.collision?.addBox({
      id: 'festive_memory_board',
      minX: BOARD_POSITION.x - 2.6,
      maxX: BOARD_POSITION.x + 2.6,
      minZ: BOARD_POSITION.z - 0.8,
      maxZ: BOARD_POSITION.z + 0.8,
      maxY: 4.5,
    });
  }

  syncPhotos(photos: MemoryPhoto[]): void {
    if (this.disposed) return;

    // Show the 6 most recent photos
    // Server prepends newest photos via unshift(), so index 0..MAX_POLAROIDS-1 are the latest photos
    const recent = photos.slice(0, MAX_POLAROIDS);

    for (let i = 0; i < MAX_POLAROIDS; i++) {
      const slot = this.slots[i];
      const photo = recent[i];

      if (!photo) {
        if (slot.photoId !== null) {
          slot.photoId = null;
          paintPolaroidPlaceholder(slot.canvas, i === 0 ? '[E] Fotoğraf As' : 'Boş Çerçeve');
          slot.tex.colorSpace = THREE.SRGBColorSpace;
          slot.tex.flipY = true;
          slot.tex.needsUpdate = true;
          slot.mat.needsUpdate = true;
        }
        continue;
      }

      if (slot.photoId === photo.id) continue;
      slot.photoId = photo.id;

      // Paint editorial placeholder immediately while image decodes
      paintPolaroidPlaceholder(slot.canvas, photo.authorName || 'Yükleniyor...');
      slot.tex.colorSpace = THREE.SRGBColorSpace;
      slot.tex.flipY = true;
      slot.tex.needsUpdate = true;
      slot.mat.needsUpdate = true;

      const img = new Image();
      if (!/^(data:|blob:)/i.test(photo.dataUrl)) {
        img.crossOrigin = 'anonymous';
      }
      img.onload = () => {
        if (this.disposed || slot.photoId !== photo.id) return;
        paintPolaroidPhoto(slot.canvas, img, photo);
        slot.tex.colorSpace = THREE.SRGBColorSpace;
        slot.tex.flipY = true;
        slot.tex.needsUpdate = true;
        slot.mat.needsUpdate = true;
      };
      img.onerror = () => {
        if (this.disposed || slot.photoId !== photo.id) return;
        paintPolaroidPlaceholder(slot.canvas, photo.caption || photo.authorName || 'Anı');
        slot.tex.colorSpace = THREE.SRGBColorSpace;
        slot.tex.flipY = true;
        slot.tex.needsUpdate = true;
        slot.mat.needsUpdate = true;
      };
      img.src = photo.dataUrl;
    }
  }

  getAnchor(): PhotoBoardAnchor {
    return {
      id: 'memory_photo_board',
      label: 'Anı Panosuna Fotoğraf As [E]',
      position: { x: BOARD_POSITION.x, y: 1.5, z: BOARD_POSITION.z },
      radius: 4.0,
    };
  }

  update(_dt: number, time: number): void {
    if (this.disposed) return;
    // Gentle warm bulb shimmer on the 2027 arch
    for (let i = 0; i < this.bulbs.length; i++) {
      const shimmer = 0.72 + 0.28 * Math.sin(time * 2.4 + i * 0.85);
      const col = this.bulbs[i].color;
      if (i % 2 === 0) {
        col.setRGB(1.0 * shimmer, 0.89 * shimmer, 0.64 * shimmer);
      } else {
        col.setRGB(0.83 * shimmer, 0.63 * shimmer, 0.35 * shimmer);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.slots.length = 0;
    this.bulbs.length = 0;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.collision?.removeByPrefix('festive_memory_board');
    this.scene.remove(this.root);
  }
}
