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
  /** Alias for respawnToStart for clean summit/fall handling */
  fell: boolean;
  /** True on the frame the local player reaches the final summit platform */
  finishedSummit: boolean;
  /** Start pad respawn position */
  respawnPos: THREE.Vector3;
}

function paintSkyBannerCanvas(
  canvas: HTMLCanvasElement,
  text: string,
  authorName: string
): void {
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;

  ctx.clearRect(0, 0, w, h);

  // Rich midnight winter sky backdrop gradient
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, '#101624');
  grad.addColorStop(0.5, '#172033');
  grad.addColorStop(1, '#0F1420');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Subtle golden starlight dust speckles
  ctx.fillStyle = 'rgba(244, 214, 146, 0.28)';
  for (let i = 0; i < 42; i++) {
    const sx = ((i * 197 + 43) % (w - 80)) + 40;
    const sy = ((i * 89 + 29) % (h - 60)) + 30;
    const sr = 1.5 + (i % 3) * 1.1;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  // Ornate double antique-gold frame border
  ctx.strokeStyle = '#E5B968';
  ctx.lineWidth = 10;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.strokeStyle = 'rgba(255, 241, 206, 0.45)';
  ctx.lineWidth = 2.5;
  ctx.strokeRect(26, 26, w - 52, h - 52);

  // Corner diamond rivets
  ctx.fillStyle = '#F2C97D';
  for (const cx of [38, w - 38]) {
    for (const cy of [38, h - 38]) {
      ctx.beginPath();
      ctx.moveTo(cx, cy - 10);
      ctx.lineTo(cx + 10, cy);
      ctx.lineTo(cx, cy + 10);
      ctx.lineTo(cx - 10, cy);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  // Header badge
  ctx.fillStyle = '#E8BE70';
  ctx.font = '700 28px "Segoe UI", system-ui, sans-serif';
  ctx.shadowColor = 'rgba(232, 190, 112, 0.55)';
  ctx.shadowBlur = 12;
  ctx.fillText('★  NİLFCON GÖKYÜZÜ MESAJI  ★', w / 2, 68);

  // Main message text (auto-fitted Turkish UTF-8)
  const cleanText = text.trim();
  const maxTextW = w - 130;
  let fontSize = 86;
  ctx.font = `800 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  const measured = ctx.measureText(cleanText).width;
  if (measured > maxTextW && measured > 0) {
    fontSize = Math.max(36, Math.floor((fontSize * maxTextW) / measured));
    ctx.font = `800 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  }
  ctx.fillStyle = '#FFF8EB';
  ctx.shadowColor = 'rgba(255, 206, 118, 0.72)';
  ctx.shadowBlur = 22;
  ctx.fillText(cleanText, w / 2, h * 0.52);

  // Author attribution
  const cleanAuthor = authorName.trim() || 'NilfCon Zirve Şampiyonu';
  ctx.shadowBlur = 8;
  ctx.shadowColor = 'rgba(212, 162, 89, 0.45)';
  ctx.fillStyle = '#D4A259';
  ctx.font = '600 32px "Segoe UI", system-ui, sans-serif';
  ctx.fillText(`— ${cleanAuthor}`, w / 2, h - 62);
  ctx.shadowBlur = 0;
}

/**
 * Pure jump-and-run 3D Sky Parkour course stretching through the northern winter forest ('koruluk')
 * (~200m long, 36 platforms climbing to y = 36m at z = -285, staying inside x ∈ [12, 54], z ∈ [-295, -80]).
 * Also hosts the giant glowing 3D Sky Writing Banner floating high above the central plaza.
 */
export class ParkourCourse {
  public readonly group = new THREE.Group();
  public readonly startPosition = new THREE.Vector3(24, 0.25, -86);
  public readonly summitPosition = new THREE.Vector3(33, 36.0, -285);

  private readonly platforms: ParkourPlatform[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly beaconRings: THREE.Mesh[] = [];

  private readonly skyBannerGroup = new THREE.Group();
  private readonly skyBannerBaseY = 38.0;
  private skyBannerCanvas: HTMLCanvasElement | null = null;
  private skyBannerTexture: THREE.CanvasTexture | null = null;
  private skyBannerFaceMat: THREE.MeshStandardMaterial | null = null;
  private skyBannerGlowMat: THREE.MeshBasicMaterial | null = null;

  private onCourse = false;
  private finishTriggered = false;
  private onSummitReachedCallback: (() => void) | null = null;

  constructor(scene: THREE.Scene, onSummitReached?: () => void) {
    this.group.name = 'NilfConSkyParkour';
    this.onSummitReachedCallback = onSummitReached ?? null;
    this.buildCourse();
    this.buildSkyBanner();
    scene.add(this.group);
  }

  public setOnSummitReached(callback: (() => void) | null): void {
    this.onSummitReachedCallback = callback;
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
        emissiveIntensity: 0.42,
        metalness: 0.78,
        roughness: 0.22,
      })
    );
    const snowCapMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#EEF4F9', roughness: 0.85 })
    );

    // 1. Start Pad (x = 24, z = -86) with wooden entry arch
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

    // 2. 35 climbable platforms (36 total including start pad) reaching z = -285, y = 36.0m
    //    All platforms stay strictly inside x ∈ [12, 54] and z ∈ [-295, -80] (koruluk corridor).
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
      // Section 1: Forest Canopy Entry Hops
      { x: 24.0, y: 1.2, z: -91.4, w: 3.2, d: 3.2, mat: woodMat },
      { x: 26.2, y: 2.2, z: -96.4, w: 2.9, d: 2.9, mat: woodMat },
      { x: 23.2, y: 3.3, z: -101.4, w: 2.8, d: 2.8, mat: pineMat },
      { x: 26.8, y: 4.4, z: -106.4, w: 2.7, d: 2.7, mat: woodMat },
      { x: 25.0, y: 5.4, z: -111.8, w: 2.2, d: 4.0, mat: brassMat }, // narrow timber bridge
      // Section 2: Twin Moving Shuttles
      { x: 25.5, y: 6.5, z: -117.8, w: 2.8, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.0, moveSpeed: 1.3, movePhase: 0 },
      { x: 26.5, y: 7.6, z: -123.6, w: 2.8, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.0, moveSpeed: 1.3, movePhase: Math.PI },
      // First Stone Rest Island
      { x: 28.0, y: 8.6, z: -129.8, w: 4.8, d: 4.8, mat: stoneMat },
      // Section 3: Zig-Zag Treetop Steps
      { x: 32.0, y: 9.7, z: -135.0, w: 2.5, d: 2.5, mat: woodMat },
      { x: 35.8, y: 10.8, z: -140.0, w: 2.5, d: 2.5, mat: pineMat },
      { x: 31.6, y: 11.9, z: -145.2, w: 2.4, d: 2.4, mat: woodMat },
      { x: 35.8, y: 13.0, z: -150.4, w: 2.4, d: 2.4, mat: pineMat },
      // Brass Vertical Elevator #1
      { x: 34.0, y: 14.7, z: -156.2, w: 3.0, d: 3.0, mat: brassMat, moveAxis: 'y', moveAmp: 1.6, moveSpeed: 1.2, movePhase: 0 },
      // Section 4: High Pine Sky Beams
      { x: 33.5, y: 16.8, z: -162.4, w: 1.7, d: 5.0, mat: woodMat },
      { x: 36.8, y: 17.8, z: -168.8, w: 1.7, d: 5.0, mat: woodMat },
      { x: 33.2, y: 18.8, z: -175.0, w: 2.6, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 2.8, moveSpeed: 1.45, movePhase: 0.7 },
      { x: 33.2, y: 19.9, z: -181.0, w: 2.5, d: 2.5, mat: pineMat },
      { x: 29.8, y: 21.0, z: -186.4, w: 2.5, d: 2.5, mat: woodMat },
      { x: 33.6, y: 22.0, z: -192.0, w: 2.6, d: 2.6, mat: crimsonMat, moveAxis: 'z', moveAmp: 2.1, moveSpeed: 1.35, movePhase: 0 },
      // Second Stone Rest Island (Upper Overlook)
      { x: 33.0, y: 23.0, z: -198.4, w: 4.8, d: 4.8, mat: stoneMat },
      // Section 5: Cloudline Stepping Stones
      { x: 29.4, y: 24.0, z: -204.0, w: 2.5, d: 2.5, mat: pineMat },
      { x: 33.4, y: 25.0, z: -209.4, w: 2.5, d: 2.5, mat: woodMat },
      { x: 37.2, y: 26.0, z: -214.8, w: 2.4, d: 2.4, mat: pineMat },
      { x: 33.0, y: 27.0, z: -220.4, w: 2.6, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.1, moveSpeed: 1.45, movePhase: 1.5 },
      { x: 33.0, y: 28.0, z: -226.2, w: 2.6, d: 2.6, mat: crimsonMat, moveAxis: 'x', moveAmp: 3.1, moveSpeed: 1.45, movePhase: 1.5 + Math.PI },
      // Section 6: Final Sky Ascent
      { x: 30.2, y: 29.0, z: -231.8, w: 2.5, d: 2.5, mat: woodMat },
      { x: 34.4, y: 30.0, z: -237.2, w: 1.8, d: 4.8, mat: brassMat },
      { x: 31.8, y: 31.0, z: -243.4, w: 2.5, d: 2.5, mat: pineMat },
      { x: 35.6, y: 32.0, z: -248.8, w: 2.5, d: 2.5, mat: woodMat },
      // Brass Vertical Elevator #2
      { x: 33.0, y: 33.2, z: -254.6, w: 3.0, d: 3.0, mat: brassMat, moveAxis: 'y', moveAmp: 1.4, moveSpeed: 1.25, movePhase: 0.5 },
      { x: 33.0, y: 34.2, z: -260.6, w: 2.6, d: 2.6, mat: crimsonMat, moveAxis: 'z', moveAmp: 2.0, moveSpeed: 1.35, movePhase: 0.4 },
      { x: 29.8, y: 34.8, z: -266.6, w: 2.5, d: 2.5, mat: pineMat },
      { x: 35.8, y: 35.2, z: -272.0, w: 2.5, d: 2.5, mat: woodMat },
      { x: 33.0, y: 35.6, z: -277.6, w: 2.8, d: 2.8, mat: brassMat },
      // Grand Summit Finish Platform! (x = 33, y = 36.0, z = -285)
      { x: 33.0, y: 36.0, z: -285.0, w: 8.0, d: 8.0, mat: goldFinishMat, isFinish: true },
    ];

    for (const s of specs) {
      this.addPlatform(s.x, s.y, s.z, s.w, 0.55, s.d, s.mat, {
        moveAxis: s.moveAxis,
        moveAmp: s.moveAmp,
        moveSpeed: s.moveSpeed,
        movePhase: s.movePhase,
        isFinish: s.isFinish,
      });

      if (s.isFinish) {
        this.summitPosition.set(s.x, s.y, s.z);

        const cap = new THREE.Mesh(
          this.trackGeo(new THREE.BoxGeometry(s.w - 0.7, 0.08, s.d - 0.7)),
          snowCapMat
        );
        cap.position.set(s.x, s.y + 0.04, s.z);
        this.group.add(cap);

        const ring = new THREE.Mesh(
          this.trackGeo(new THREE.TorusGeometry(2.8, 0.15, 12, 36)),
          goldFinishMat
        );
        ring.position.set(s.x, s.y + 2.8, s.z);
        this.group.add(ring);
        this.beaconRings.push(ring);

        // Decorative summit trophy plinth posts at the 4 corners
        const cornerPostGeo = this.trackGeo(new THREE.CylinderGeometry(0.14, 0.18, 2.2, 8));
        const orbGeo = this.trackGeo(new THREE.SphereGeometry(0.24, 10, 8));
        for (const cx of [-3.4, 3.4]) {
          for (const cz of [-3.4, 3.4]) {
            const p = new THREE.Mesh(cornerPostGeo, brassMat);
            p.position.set(s.x + cx, s.y + 1.1, s.z + cz);
            this.group.add(p);
            const orb = new THREE.Mesh(orbGeo, goldFinishMat);
            orb.position.set(s.x + cx, s.y + 2.32, s.z + cz);
            this.group.add(orb);
          }
        }
      }
    }
  }

  private buildSkyBanner(): void {
    this.skyBannerGroup.name = 'NilfConSkyWritingBanner';
    this.skyBannerGroup.position.set(0, this.skyBannerBaseY, -18);
    this.skyBannerGroup.visible = false; // Hidden until someone writes a sky message

    const bannerW = 28.0;
    const bannerH = 7.0;

    const canvas = document.createElement('canvas');
    canvas.width = 1536;
    canvas.height = 384;
    paintSkyBannerCanvas(canvas, '', '');
    this.skyBannerCanvas = canvas;

    const tex = this.trackTex(new THREE.CanvasTexture(canvas));
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    this.skyBannerTexture = tex;

    const faceMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: tex,
        emissiveMap: tex,
        emissive: new THREE.Color('#FFF3D4'),
        emissiveIntensity: 0.95,
        roughness: 0.3,
        metalness: 0.1,
        toneMapped: false,
      })
    );
    this.skyBannerFaceMat = faceMat;

    const goldFrameMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        color: '#D4A259',
        emissive: new THREE.Color('#E8B45A'),
        emissiveIntensity: 0.65,
        metalness: 0.85,
        roughness: 0.24,
      })
    );

    // Structural golden frame backing
    const frameBox = new THREE.Mesh(
      this.trackGeo(new THREE.BoxGeometry(bannerW + 0.7, bannerH + 0.7, 0.36)),
      goldFrameMat
    );
    this.skyBannerGroup.add(frameBox);

    // Front face (facing South / +Z toward the central plaza)
    const faceGeo = this.trackGeo(new THREE.PlaneGeometry(bannerW, bannerH));
    const frontFace = new THREE.Mesh(faceGeo, faceMat);
    frontFace.position.z = 0.2;
    this.skyBannerGroup.add(frontFace);

    // Back face (readable from the northern parkour summit as well)
    const backFace = new THREE.Mesh(faceGeo, faceMat);
    backFace.position.z = -0.2;
    backFace.rotation.y = Math.PI;
    this.skyBannerGroup.add(backFace);

    // Soft additive golden aura glow behind the banner
    const glowCanvas = document.createElement('canvas');
    glowCanvas.width = 256;
    glowCanvas.height = 128;
    const gCtx = glowCanvas.getContext('2d')!;
    const gGrad = gCtx.createRadialGradient(128, 64, 12, 128, 64, 124);
    gGrad.addColorStop(0, 'rgba(255, 214, 130, 0.55)');
    gGrad.addColorStop(0.55, 'rgba(212, 162, 89, 0.2)');
    gGrad.addColorStop(1, 'rgba(212, 162, 89, 0.0)');
    gCtx.fillStyle = gGrad;
    gCtx.fillRect(0, 0, 256, 128);
    const glowTex = this.trackTex(new THREE.CanvasTexture(glowCanvas));
    glowTex.colorSpace = THREE.SRGBColorSpace;

    const glowMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        map: glowTex,
        transparent: true,
        opacity: 0.75,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    this.skyBannerGlowMat = glowMat;

    const glowPlane = new THREE.Mesh(
      this.trackGeo(new THREE.PlaneGeometry(bannerW * 1.38, bannerH * 1.75)),
      glowMat
    );
    glowPlane.position.z = -0.02;
    this.skyBannerGroup.add(glowPlane);

    this.group.add(this.skyBannerGroup);
  }

  /**
   * Displays (or hides if text is empty) the giant glowing 3D Sky Writing Banner
   * floating high over the central plaza.
   */
  public setSkyBanner(text: string, authorName: string): void {
    const trimmed = text.trim();
    if (!trimmed) {
      this.skyBannerGroup.visible = false;
      return;
    }
    if (this.skyBannerCanvas && this.skyBannerTexture) {
      paintSkyBannerCanvas(this.skyBannerCanvas, trimmed, authorName);
      this.skyBannerTexture.needsUpdate = true;
    }
    this.skyBannerGroup.visible = true;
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

    // Gentle hover & warm golden breathing on the Sky Writing Banner
    if (this.skyBannerGroup.visible) {
      this.skyBannerGroup.position.y = this.skyBannerBaseY + Math.sin(time * 0.9) * 0.55;
      this.skyBannerGroup.rotation.z = Math.sin(time * 0.55) * 0.014;
      if (this.skyBannerFaceMat) {
        this.skyBannerFaceMat.emissiveIntensity = 0.88 + Math.sin(time * 1.6) * 0.14;
      }
      if (this.skyBannerGlowMat) {
        this.skyBannerGlowMat.opacity = 0.65 + Math.sin(time * 1.6) * 0.15;
      }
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
            this.onSummitReachedCallback?.();
          }
        }
      }
    }

    // 3. Fall-off detection across the full extended parkour corridor (x ∈ [6, 60], z ∈ [-305, -88])
    let respawnToStart = false;
    if (this.onCourse && supportY === -Infinity) {
      const inParkourCorridor =
        playerPos.z < -88 && playerPos.z > -305 && playerPos.x > 6 && playerPos.x < 60;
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
      fell: respawnToStart,
      finishedSummit: reachedFinish,
      respawnPos: this.startPosition,
    };
  }

  public dispose(): void {
    this.group.parent?.remove(this.group);
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.platforms.length = 0;
    this.beaconRings.length = 0;
    this.skyBannerCanvas = null;
    this.skyBannerTexture = null;
    this.skyBannerFaceMat = null;
    this.skyBannerGlowMat = null;
    this.onSummitReachedCallback = null;
  }
}
