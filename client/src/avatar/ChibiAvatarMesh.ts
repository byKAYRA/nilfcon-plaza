import * as THREE from 'three';
import type { AnimationState, AvatarConfig, DanceType } from '@nilfcon/shared';

function disposeObjectTree(root: THREE.Object3D): void {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();

  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh || obj instanceof THREE.Line || obj instanceof THREE.Points) {
      if (obj.geometry) geometries.add(obj.geometry);
      const matList = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of matList) {
        if (!mat) continue;
        materials.add(mat);
        if (mat instanceof THREE.MeshStandardMaterial || mat instanceof THREE.MeshBasicMaterial || mat instanceof THREE.MeshPhysicalMaterial) {
          if (mat.map) textures.add(mat.map);
        }
      }
    }
  });

  for (const geo of geometries) geo.dispose();
  for (const mat of materials) mat.dispose();
  for (const tex of textures) tex.dispose();
}

function makeStd(
  color: string | number,
  roughness = 0.72,
  metalness = 0.04,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    ...extra,
  });
}

function darkenColor(hex: string, factor: number): string {
  const c = new THREE.Color(hex);
  c.multiplyScalar(factor);
  return `#${c.getHexString()}`;
}

export class ChibiAvatarMesh {
  public readonly group = new THREE.Group();
  public readonly rightHandSocket = new THREE.Group();
  public readonly leftHandSocket = new THREE.Group();

  private config: AvatarConfig;
  private animState: AnimationState = 'idle';
  private danceStyle: DanceType | null = null;
  private equippedItemId: string | null = null;
  private flashlightOn = false;
  private speaking = false;
  private frozen = false;
  private onScooter = false;
  private scooterLedOn = false;
  private djMode = false;
  private hasCrown = false;
  private lastGroupRotY = 0;
  private scooterLean = 0;
  private scooterWheelAngle = 0;

  // Rig pivots
  private rootBob = new THREE.Group();
  private bodyPivot = new THREE.Group();
  private headPivot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();
  private outfitGroup = new THREE.Group();
  private hairGroup = new THREE.Group();
  private hatGroup = new THREE.Group();
  private scarfGroup = new THREE.Group();
  private scarfTailPivot: THREE.Group | null = null;
  private wackyTpTailPivot: THREE.Group | null = null;
  private wackySproutPivot: THREE.Group | null = null;
  private wackyUfoPivot: THREE.Group | null = null;
  private wackyUfoOrbMat: THREE.MeshStandardMaterial | null = null;
  private wackyGooglyPupilL: THREE.Mesh | null = null;
  private wackyGooglyPupilR: THREE.Mesh | null = null;
  private wackyMiniTwinPivot: THREE.Group | null = null;
  private wackyTeapotSteamPivot: THREE.Group | null = null;
  private backGroup = new THREE.Group();
  private glassesGroup = new THREE.Group();
  private beardGroup = new THREE.Group();
  private rightItemGroup = new THREE.Group();
  private leftItemGroup = new THREE.Group();
  private freezeShell: THREE.Mesh | null = null;

  // Always-on contact blob shadow disc
  private contactShadow: THREE.Mesh;
  private contactShadowTex: THREE.CanvasTexture;

  // Zero-stutter cached item meshes & persistent pre-allocated lights
  private itemMeshCache = new Map<string, THREE.Object3D>();
  private itemSharedMats: {
    gold: THREE.MeshStandardMaterial;
    dark: THREE.MeshStandardMaterial;
    red: THREE.MeshStandardMaterial;
    cream: THREE.MeshStandardMaterial;
    green: THREE.MeshStandardMaterial;
    wood: THREE.MeshStandardMaterial;
  };
  private readonly persistentFlashlightSpot: THREE.SpotLight;
  private readonly persistentFlashlightTarget: THREE.Object3D;
  private readonly persistentGlowLight: THREE.PointLight;

  // Pre-built toggleable attachments
  private scooterGroup = new THREE.Group();
  private scooterLedGroup = new THREE.Group();
  private scooterFrontWheel = new THREE.Group();
  private scooterRearWheel = new THREE.Group();
  private djHeadphonesGroup = new THREE.Group();
  private crownGroup = new THREE.Group();
  private handkerchiefPivot = new THREE.Group();

  // Dynamic face canvas
  private faceCanvas: HTMLCanvasElement;
  private faceTexture: THREE.CanvasTexture;
  private faceMaterial: THREE.MeshStandardMaterial;
  private skinMaterial: THREE.MeshStandardMaterial;
  private headMesh: THREE.Mesh;
  private earLeft: THREE.Mesh;
  private earRight: THREE.Mesh;

  // Special item dynamic refs
  private recLedMat: THREE.MeshStandardMaterial | null = null;
  private sparklerTipMesh: THREE.Mesh | null = null;
  private flashlightLensMat: THREE.MeshStandardMaterial | null = null;
  private flashlightCone: THREE.Mesh | null = null;

  // Blink / face timing
  private blinkTimer = 2.6;
  private blinkProgress = 0;
  private isBlinking = false;
  private lastMouthOpen = false;
  private lastSmileMode = false;
  private lastFaceBlink = false;

  // Reusable math vectors
  private tmpVec = new THREE.Vector3();

  constructor(config: AvatarConfig) {
    this.config = { ...config };

    this.group.add(this.rootBob);
    this.rootBob.add(this.bodyPivot);

    // Dynamic curved face patch canvas (256px backing buffer = 4x faster GPU upload on blink)
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 256;
    this.faceCanvas.height = 256;
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.colorSpace = THREE.SRGBColorSpace;
    this.faceTexture.anisotropy = 4;

    this.skinMaterial = makeStd(config.skinTone, 0.62, 0.02);
    this.faceMaterial = new THREE.MeshStandardMaterial({
      map: this.faceTexture,
      roughness: 0.6,
      metalness: 0.02,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });

    // Legs (compact cute chibi legs)
    this.leftLegPivot.position.set(-0.14, 0.34, 0);
    this.rightLegPivot.position.set(0.14, 0.34, 0);
    this.bodyPivot.add(this.leftLegPivot, this.rightLegPivot);

    // Arms (stubby bouncy chibi arms)
    this.leftArmPivot.position.set(-0.34, 0.72, 0);
    this.rightArmPivot.position.set(0.34, 0.72, 0);
    this.bodyPivot.add(this.leftArmPivot, this.rightArmPivot);

    // Body groups
    this.bodyPivot.add(this.outfitGroup, this.scarfGroup, this.backGroup);

    // Oversized rounded chibi head (~0.47 radius -> ~1:1.6 head-to-body silhouette!)
    this.headPivot.position.set(0, 0.84, 0);
    this.bodyPivot.add(this.headPivot);

    const headGeo = new THREE.SphereGeometry(0.47, 32, 24);
    this.headMesh = new THREE.Mesh(headGeo, this.skinMaterial);
    this.headMesh.position.set(0, 0.42, 0);
    this.headMesh.scale.set(1.04, 0.94, 0.98);
    this.headMesh.castShadow = true;
    this.headMesh.receiveShadow = true;
    this.headPivot.add(this.headMesh);

    // Curved front face decal aligned to +Z (u=0.5 => phi=PI/2 => x=0, z=+r)
    const facePatchGeo = new THREE.SphereGeometry(
      0.474,
      28,
      22,
      Math.PI * 0.5 - 0.88,
      1.76,
      Math.PI * 0.25,
      Math.PI * 0.52
    );
    const facePatch = new THREE.Mesh(facePatchGeo, this.faceMaterial);
    facePatch.position.set(0, 0.42, 0);
    facePatch.scale.set(1.04, 0.94, 0.98);
    facePatch.userData.noShadow = true;
    this.headPivot.add(facePatch);

    // Cute tiny rounded ears
    const earGeo = new THREE.SphereGeometry(0.11, 16, 12);
    this.earLeft = new THREE.Mesh(earGeo, this.skinMaterial);
    this.earLeft.position.set(-0.47, 0.4, 0.02);
    this.earLeft.scale.set(0.65, 1.0, 0.85);
    this.earLeft.castShadow = true;
    this.earLeft.receiveShadow = true;
    this.earRight = new THREE.Mesh(earGeo, this.skinMaterial);
    this.earRight.position.set(0.47, 0.4, 0.02);
    this.earRight.scale.set(0.65, 1.0, 0.85);
    this.earRight.castShadow = true;
    this.earRight.receiveShadow = true;
    this.headPivot.add(this.earLeft, this.earRight);

    // Subtle 3D button nose
    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.044, 14, 10), this.skinMaterial);
    nose.position.set(0, 0.36, 0.465);
    nose.scale.set(1.1, 0.82, 0.72);
    nose.castShadow = true;
    nose.receiveShadow = true;
    this.headPivot.add(nose);

    // Head accessory groups
    this.headPivot.add(this.beardGroup, this.glassesGroup, this.hairGroup, this.hatGroup);

    // Pre-built DJ studio headphones & floating golden mini crown
    this.buildDjHeadphones();
    this.buildCrown();
    this.headPivot.add(this.djHeadphonesGroup, this.crownGroup);

    // Attach hand sockets inside arms
    this.rightHandSocket.position.set(0.03, -0.34, 0.06);
    this.leftHandSocket.position.set(-0.03, -0.34, 0.06);
    this.rightArmPivot.add(this.rightHandSocket);
    this.leftArmPivot.add(this.leftHandSocket);
    this.rightHandSocket.add(this.rightItemGroup);
    this.leftHandSocket.add(this.leftItemGroup);

    // Shared materials for cached handheld item meshes
    this.itemSharedMats = {
      gold: makeStd('#D4A259', 0.28, 0.86),
      dark: makeStd('#262B33', 0.5, 0.25),
      red: makeStd('#C24136', 0.55, 0.1),
      cream: makeStd('#F4EFE6', 0.8),
      green: makeStd('#2D5447', 0.65, 0.08),
      wood: makeStd('#8D5A34', 0.78),
    };

    // Pre-allocate ONE persistent SpotLight (flashlight) and ONE persistent PointLight (glow/sparkler)
    // Intensity starts at 0 and lights are NEVER added/removed/disposed when switching items!
    this.persistentFlashlightSpot = new THREE.SpotLight('#FFF1C7', 0, 20, Math.PI * 0.22, 0.48, 1.35);
    this.persistentFlashlightSpot.position.set(0.04, -0.14, 0.18);
    this.persistentFlashlightTarget = new THREE.Object3D();
    // Compensates for rightArmPivot rArmX = -0.98 rad so the SpotLight shines straight forward (+Z) onto the path ahead!
    this.persistentFlashlightTarget.position.set(0.04, -6.68, 4.39);
    this.persistentFlashlightSpot.target = this.persistentFlashlightTarget;
    this.rightHandSocket.add(this.persistentFlashlightSpot, this.persistentFlashlightTarget);

    this.persistentGlowLight = new THREE.PointLight('#FFC966', 0, 6.0, 2);
    this.persistentGlowLight.position.set(0.02, 0.32, 0.16);
    this.rightHandSocket.add(this.persistentGlowLight);

    // Pre-built fluttering white handkerchief for Halay dance
    this.buildHalayHandkerchief();
    this.rightHandSocket.add(this.handkerchiefPivot);

    // Pre-warm core item meshes so even the very first switch takes 0ms with zero stutter
    for (const coreId of [
      'el_feneri',
      'el_kamerasi',
      'maytap',
      'cay',
      'cekirdek',
      'salep',
      'mini_fisek',
      'konfeti',
      'megafon',
      'gitar',
      'darbuka',
      'kartopu_paketi',
    ]) {
      this.getOrCreateItemMesh(coreId).visible = false;
    }

    // Soft radial-gradient contact blob shadow disc (always-on in every quality mode)
    const { mesh: shadowMesh, tex: shadowTex } = this.createContactShadow();
    this.contactShadow = shadowMesh;
    this.contactShadowTex = shadowTex;
    this.group.add(this.contactShadow);

    // Pre-built mounted 3D electric scooter (hidden by default)
    this.buildMountedScooter();
    this.group.add(this.scooterGroup);

    // Frozen icy shell (shown when hit by snowball)
    const freezeGeo = new THREE.CylinderGeometry(0.56, 0.62, 1.56, 10);
    const freezeMat = new THREE.MeshPhysicalMaterial({
      color: '#B8E3FF',
      transparent: true,
      opacity: 0.42,
      roughness: 0.12,
      metalness: 0.08,
      transmission: 0.25,
      emissive: '#4FA3D1',
      emissiveIntensity: 0.18,
    });
    this.freezeShell = new THREE.Mesh(freezeGeo, freezeMat);
    this.freezeShell.position.set(0, 0.8, 0);
    this.freezeShell.visible = false;
    this.group.add(this.freezeShell);

    // Build initial appearance
    this.rebuildAppearance();
    this.redrawFace(false, false, false);
  }

  private createContactShadow(): { mesh: THREE.Mesh; tex: THREE.CanvasTexture } {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const grad = ctx.createRadialGradient(64, 64, 6, 64, 64, 62);
      grad.addColorStop(0, 'rgba(12, 14, 18, 0.56)');
      grad.addColorStop(0.45, 'rgba(12, 14, 18, 0.30)');
      grad.addColorStop(0.78, 'rgba(12, 14, 18, 0.08)');
      grad.addColorStop(1, 'rgba(12, 14, 18, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 128, 128);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const mat = new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.92,
    });
    const geo = new THREE.CircleGeometry(0.58, 28);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, 0.025, 0.02);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = 1;
    mesh.userData.noShadow = true;
    return { mesh, tex };
  }

  private buildMountedScooter(): void {
    const g = this.scooterGroup;
    g.visible = false;

    const frameMat = makeStd('#1C2128', 0.38, 0.78);
    const deckMat = makeStd('#2D5447', 0.45, 0.22);
    const gripMat = makeStd('#14171C', 0.92, 0.04);
    const brassMat = makeStd('#D4A259', 0.25, 0.88);
    const redAccent = makeStd('#C24136', 0.45, 0.2);
    const tireMat = makeStd('#181B20', 0.88, 0.05);

    // Main painted deck + dark grip tape top
    const deck = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.068, 1.12), deckMat);
    deck.position.set(0, 0.16, 0.0);
    g.add(deck);

    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.015, 0.96), gripMat);
    grip.position.set(0, 0.198, -0.02);
    g.add(grip);

    // Side brushed brass trim rails
    for (const sx of [-0.185, 0.185]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.04, 1.02), brassMat);
      rail.position.set(sx, 0.16, 0);
      g.add(rail);
    }

    // Two spinning wheels (front & rear)
    const buildWheel = (pivot: THREE.Group, zPos: number): void => {
      pivot.position.set(0, 0.145, zPos);
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.145, 0.082, 20), tireMat);
      tire.rotation.z = Math.PI / 2;
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.095, 0.086, 14), brassMat);
      rim.rotation.z = Math.PI / 2;
      const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.096, 10), frameMat);
      hub.rotation.z = Math.PI / 2;
      // Spoke bar so wheel rotation reads clearly!
      const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.17, 0.026), frameMat);
      const spoke2 = new THREE.Mesh(new THREE.BoxGeometry(0.092, 0.026, 0.17), frameMat);
      pivot.add(tire, rim, hub, spoke, spoke2);
      g.add(pivot);
    };
    buildWheel(this.scooterFrontWheel, 0.50);
    buildWheel(this.scooterRearWheel, -0.50);

    // Rear fender + crimson brake LED bar
    const rearFender = new THREE.Mesh(
      new THREE.CylinderGeometry(0.168, 0.168, 0.11, 14, 1, true, 0, Math.PI * 0.9),
      frameMat
    );
    rearFender.rotation.z = Math.PI / 2;
    rearFender.rotation.x = -Math.PI * 0.45;
    rearFender.position.set(0, 0.15, -0.50);
    rearFender.material.side = THREE.DoubleSide;
    g.add(rearFender);

    const brakeLed = new THREE.Mesh(
      new THREE.BoxGeometry(0.14, 0.04, 0.03),
      makeStd('#E04338', 0.2, 0.1, { emissive: '#FF3B2F', emissiveIntensity: 2.0 })
    );
    brakeLed.position.set(0, 0.23, -0.62);
    g.add(brakeLed);

    // Folding neck collar + angled stem column
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.064, 0.14, 12), brassMat);
    collar.position.set(0, 0.26, 0.47);
    collar.rotation.x = -0.18;
    g.add(collar);

    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.04, 0.94, 12), frameMat);
    stem.position.set(0, 0.69, 0.39);
    stem.rotation.x = -0.18;
    g.add(stem);

    // Compact brass dash screen
    const dash = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.05, 0.08), frameMat);
    dash.position.set(0, 1.13, 0.31);
    dash.rotation.x = -0.35;
    const screen = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.012, 0.055),
      makeStd('#F4EFE6', 0.2, 0.1, { emissive: '#D4A259', emissiveIntensity: 0.7 })
    );
    screen.position.set(0, 1.158, 0.305);
    screen.rotation.x = -0.35;
    g.add(dash, screen);

    // Wide handlebar + ergonomic terracotta grips
    const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.68, 12), frameMat);
    bar.rotation.z = Math.PI / 2;
    bar.position.set(0, 1.11, 0.31);
    g.add(bar);
    for (const gx of [-0.29, 0.29]) {
      const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.15, 10), redAccent);
      grip.rotation.z = Math.PI / 2;
      grip.position.set(gx, 1.11, 0.31);
      const endCap = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.038, 0.02, 10), brassMat);
      endCap.rotation.z = Math.PI / 2;
      endCap.position.set(gx + Math.sign(gx) * 0.08, 1.11, 0.31);
      g.add(grip, endCap);
    }

    // Optional subtle glowing LED strips along left & right edges of the scooter deck (off by default)
    const ledGroup = this.scooterLedGroup;
    ledGroup.visible = this.scooterLedOn;
    const ledStripMat = makeStd('#FFE8A3', 0.15, 0.05, {
      emissive: '#FFCC66',
      emissiveIntensity: 2.2,
    });
    const ledHaloMat = new THREE.MeshBasicMaterial({
      color: '#FFD97D',
      transparent: true,
      opacity: 0.32,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const ledStripGeo = new THREE.BoxGeometry(0.012, 0.016, 0.96);
    const ledHaloGeo = new THREE.PlaneGeometry(0.055, 0.96);
    ledHaloGeo.rotateX(-Math.PI / 2);
    for (const side of [-1, 1]) {
      const strip = new THREE.Mesh(ledStripGeo, ledStripMat);
      strip.position.set(side * 0.197, 0.144, 0);
      strip.userData.noShadow = true;
      const halo = new THREE.Mesh(ledHaloGeo, ledHaloMat);
      halo.position.set(side * 0.185, 0.123, 0);
      halo.userData.noShadow = true;
      ledGroup.add(strip, halo);
    }
    g.add(ledGroup);

    this.enableShadowsRecursively(g);
  }

  private buildDjHeadphones(): void {
    const g = this.djHeadphonesGroup;
    g.visible = false;

    const charcoalMat = makeStd('#1C2128', 0.42, 0.38);
    const brassMat = makeStd('#D4A259', 0.24, 0.88);
    const padMat = makeStd('#F4EFE6', 0.86, 0.04);
    const glowAccent = makeStd('#D4A259', 0.2, 0.5, { emissive: '#D4A259', emissiveIntensity: 0.85 });

    // Oversized studio headband arch wrapping cleanly over chibi head
    const arch = new THREE.Mesh(new THREE.TorusGeometry(0.535, 0.046, 12, 28, Math.PI), charcoalMat);
    arch.position.set(0, 0.44, 0);
    arch.scale.set(1.04, 0.99, 1);
    g.add(arch);

    const cushionTop = new THREE.Mesh(new THREE.TorusGeometry(0.505, 0.03, 8, 22, Math.PI * 0.65), padMat);
    cushionTop.position.set(0, 0.44, 0);
    cushionTop.rotation.z = Math.PI * 0.175;
    g.add(cushionTop);

    for (const side of [-1, 1]) {
      // Brass swivel yoke
      const yoke = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.14, 0.055), brassMat);
      yoke.position.set(side * 0.55, 0.49, 0.02);
      g.add(yoke);

      // Oversized round earcup shell
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.145, 0.09, 20), charcoalMat);
      cup.rotation.z = Math.PI / 2;
      cup.position.set(side * 0.545, 0.38, 0.02);
      g.add(cup);

      // Cream ear cushion pad against head
      const pad = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.038, 10, 20), padMat);
      pad.rotation.y = Math.PI / 2;
      pad.position.set(side * 0.495, 0.38, 0.02);
      g.add(pad);

      // Outer brushed brass ring + glowing trim disc
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.018, 8, 20), brassMat);
      ring.rotation.y = Math.PI / 2;
      ring.position.set(side * 0.592, 0.38, 0.02);
      g.add(ring);

      const plate = new THREE.Mesh(new THREE.CircleGeometry(0.088, 18), glowAccent);
      plate.rotation.y = side > 0 ? Math.PI / 2 : -Math.PI / 2;
      plate.position.set(side * 0.596, 0.38, 0.02);
      g.add(plate);
    }

    this.enableShadowsRecursively(g);
  }

  private buildCrown(): void {
    const g = this.crownGroup;
    g.visible = false;
    g.position.set(0, 1.24, 0);

    const goldMat = makeStd('#D4A259', 0.2, 0.92, { emissive: '#D4A259', emissiveIntensity: 0.42 });
    const rubyMat = makeStd('#C24136', 0.18, 0.3, { emissive: '#C24136', emissiveIntensity: 0.3 });
    const emeraldMat = makeStd('#2D5447', 0.18, 0.3, { emissive: '#2D5447', emissiveIntensity: 0.3 });

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.21, 0.12, 18, 1, true), goldMat);
    band.material.side = THREE.DoubleSide;
    g.add(band);

    const rimBottom = new THREE.Mesh(new THREE.TorusGeometry(0.21, 0.018, 8, 20), goldMat);
    rimBottom.rotation.x = Math.PI / 2;
    rimBottom.position.y = -0.055;
    g.add(rimBottom);

    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2;
      const spire = new THREE.Mesh(new THREE.ConeGeometry(0.056, 0.15, 6), goldMat);
      spire.position.set(Math.cos(ang) * 0.225, 0.11, Math.sin(ang) * 0.225);
      const pearl = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 8), goldMat);
      pearl.position.set(Math.cos(ang) * 0.225, 0.195, Math.sin(ang) * 0.225);
      const gem = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), i % 2 === 0 ? rubyMat : emeraldMat);
      gem.position.set(Math.cos(ang) * 0.235, 0.0, Math.sin(ang) * 0.235);
      g.add(spire, pearl, gem);
    }

    // Subtle floating brass halo underneath
    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(0.28, 0.008, 6, 28),
      makeStd('#FFE8A3', 0.2, 0.5, { emissive: '#D4A259', emissiveIntensity: 0.9 })
    );
    halo.rotation.x = Math.PI / 2;
    halo.position.y = -0.1;
    g.add(halo);
  }

  private buildHalayHandkerchief(): void {
    const p = this.handkerchiefPivot;
    p.visible = false;
    p.position.set(0.04, 0.02, 0.08);

    const clothMat = makeStd('#F4EFE6', 0.85, 0.02, { side: THREE.DoubleSide });
    const trimMat = makeStd('#D4A259', 0.4, 0.6, { side: THREE.DoubleSide });

    const corner = new THREE.Mesh(new THREE.PlaneGeometry(0.24, 0.28), clothMat);
    corner.position.set(0, -0.14, 0);
    corner.rotation.x = 0.25;
    p.add(corner);

    const hem = new THREE.Mesh(new THREE.BoxGeometry(0.245, 0.024, 0.01), trimMat);
    hem.position.set(0, -0.27, 0.035);
    p.add(hem);
  }

  private enableShadowsRecursively(root: THREE.Object3D): void {
    root.traverse((obj) => {
      if (obj instanceof THREE.Mesh && !obj.userData.noShadow) {
        obj.castShadow = true;
        obj.receiveShadow = true;
      }
    });
  }

  public updateConfig(config: AvatarConfig): void {
    this.config = { ...config };
    this.rebuildAppearance();
    this.redrawFace(this.isBlinking, this.speaking, this.isHappyAnim());
  }

  public setAnimation(state: AnimationState): void {
    this.animState = state;
    this.updateAttachmentVisibility();
  }

  public setOnScooter(active: boolean): void {
    this.onScooter = active;
    if (!active) this.scooterLean = 0;
    this.updateAttachmentVisibility();
  }

  public setScooterLed(active: boolean): void {
    this.scooterLedOn = active;
    this.scooterLedGroup.visible = active;
  }

  public setDjMode(active: boolean): void {
    const wasDj = this.djMode || this.animState === 'dj';
    this.djMode = active;
    if (!active) {
      if (this.animState === 'dj') {
        this.animState = 'idle';
      }
      if (wasDj) {
        this.resetPoseToRest();
      }
    }
    this.updateAttachmentVisibility();
  }

  public setCrown(active: boolean): void {
    this.hasCrown = active;
    this.crownGroup.visible = active;
  }

  public setBigHead(active: boolean): void {
    const s = active ? 1.85 : 1.0;
    this.headPivot.scale.set(s, s, s);
  }

  public setDanceStyle(dance: DanceType | null): void {
    const hadDance =
      this.danceStyle !== null ||
      this.animState === 'emote_dance' ||
      this.animState === 'emote_halay' ||
      this.animState === 'emote_clap';
    this.danceStyle = dance;
    if (dance === null) {
      if (
        this.animState === 'emote_dance' ||
        this.animState === 'emote_halay' ||
        this.animState === 'emote_clap'
      ) {
        this.animState = 'idle';
      }
      if (hadDance) {
        this.resetPoseToRest();
      }
    }
    this.updateAttachmentVisibility();
  }

  private resetPoseToRest(): void {
    this.rootBob.position.set(0, 0, 0);
    this.bodyPivot.position.set(0, 0, 0);
    this.bodyPivot.rotation.set(0, 0, 0);
    this.headPivot.position.set(0, 0.84, 0);
    this.headPivot.rotation.set(0, 0, 0);
    this.leftArmPivot.position.set(-0.34, 0.72, 0);
    this.leftArmPivot.rotation.set(0.06, 0, -0.14);
    this.rightArmPivot.position.set(0.34, 0.72, 0);
    this.rightArmPivot.rotation.set(
      this.equippedItemId ? -0.58 : 0.06,
      0,
      this.equippedItemId ? 0.08 : 0.14
    );
    this.leftLegPivot.position.set(-0.14, 0.34, 0);
    this.leftLegPivot.rotation.set(0, 0, 0);
    this.rightLegPivot.position.set(0.14, 0.34, 0);
    this.rightLegPivot.rotation.set(0, 0, 0);
  }

  private updateAttachmentVisibility(): void {
    this.scooterGroup.visible = this.onScooter || this.animState === 'scooter';
    this.djHeadphonesGroup.visible = this.djMode || this.animState === 'dj';
    const isHalay =
      this.animState === 'emote_halay' ||
      (this.danceStyle === 'halay' &&
        (this.animState === 'emote_dance' || this.animState === 'idle'));
    this.handkerchiefPivot.visible = isHalay;
  }

  public setSpeaking(active: boolean): void {
    this.speaking = active;
  }

  public setFrozen(frozen: boolean): void {
    this.frozen = frozen;
    if (this.freezeShell) {
      this.freezeShell.visible = frozen;
    }
  }

  public setFlashlightOn(on: boolean): void {
    this.flashlightOn = on;
    this.applyFlashlightVisuals();
  }

  public setEquippedItem(itemId: string | null): void {
    if (this.equippedItemId === itemId) return;
    this.equippedItemId = itemId;
    this.switchEquippedItemZeroStutter(itemId);
  }

  public getWorldHandPosition(hand: 'right' | 'left' = 'right', target?: THREE.Vector3): THREE.Vector3 {
    const out = target ?? this.tmpVec;
    const socket = hand === 'right' ? this.rightHandSocket : this.leftHandSocket;
    this.group.updateMatrixWorld(true);
    return socket.getWorldPosition(out);
  }

  public getRightHandWorldTransform(
    targetPos?: THREE.Vector3,
    targetQuat?: THREE.Quaternion
  ): { position: THREE.Vector3; quaternion: THREE.Quaternion } {
    this.group.updateMatrixWorld(true);
    const position = this.rightHandSocket.getWorldPosition(targetPos ?? new THREE.Vector3());
    const quaternion = this.rightHandSocket.getWorldQuaternion(targetQuat ?? new THREE.Quaternion());
    return { position, quaternion };
  }

  private clearGroup(grp: THREE.Group): void {
    const children = [...grp.children];
    for (const child of children) {
      grp.remove(child);
      disposeObjectTree(child);
    }
  }

  private rebuildAppearance(): void {
    const c = this.config;
    const scale = Math.max(0.92, Math.min(1.08, c.chibiScale || 1));
    this.rootBob.scale.setScalar(scale);
    this.skinMaterial.color.set(c.skinTone);

    // Detach hand sockets before clearing arm pivots so equipped item meshes are preserved
    this.rightArmPivot.remove(this.rightHandSocket);
    this.leftArmPivot.remove(this.leftHandSocket);

    this.clearGroup(this.outfitGroup);
    this.clearGroup(this.leftLegPivot);
    this.clearGroup(this.rightLegPivot);
    this.clearGroup(this.leftArmPivot);
    this.clearGroup(this.rightArmPivot);
    this.clearGroup(this.scarfGroup);
    this.clearGroup(this.backGroup);
    this.clearGroup(this.hairGroup);
    this.clearGroup(this.hatGroup);
    this.clearGroup(this.glassesGroup);
    this.clearGroup(this.beardGroup);

    // Re-attach hand sockets after clearing arm pivots
    this.rightArmPivot.add(this.rightHandSocket);
    this.leftArmPivot.add(this.leftHandSocket);
    this.scarfTailPivot = null;
    this.wackyTpTailPivot = null;
    this.wackySproutPivot = null;
    this.wackyUfoPivot = null;
    this.wackyUfoOrbMat = null;
    this.wackyGooglyPupilL = null;
    this.wackyGooglyPupilR = null;
    this.wackyMiniTwinPivot = null;
    this.wackyTeapotSteamPivot = null;

    this.buildLegsAndBoots();
    this.buildTorsoOutfit();
    this.buildArmsAndMittens();
    this.buildScarf();
    this.buildBackAccessory();
    this.buildBeard();
    this.buildGlasses();
    this.buildHair();
    this.buildHat();

    // Ensure every body/head/hat/outfit/leg/arm/scarf/back mesh casts & receives shadows
    this.enableShadowsRecursively(this.bodyPivot);
  }

  private buildLegsAndBoots(): void {
    const { bottomStyle, bottomColor, shoeColor, skinTone, topAccent } = this.config;
    const legMat = makeStd(bottomColor, 0.78);
    const bootMat = makeStd(shoeColor, 0.52, 0.08);
    const bootTrimMat = makeStd(darkenColor(shoeColor, 0.76), 0.58, 0.1);
    const soleMat = makeStd('#1C2128', 0.88);
    const furMat = makeStd('#F4EFE6', 0.92);
    const brassMat = makeStd('#D4A259', 0.28, 0.86);
    const laceMat = makeStd('#3A2E28', 0.82);
    const skinMat = makeStd(skinTone, 0.62);

    // Smooth rounded stadium/pill footprint helper (zero sharp box corners or z-fighting)
    const makeRoundedSoleGeo = (
      width: number,
      length: number,
      height: number,
      bevel = 0.004
    ): THREE.BufferGeometry => {
      const r = width * 0.5;
      const halfStraight = Math.max(0.001, (length - width) * 0.5);
      const shape = new THREE.Shape();
      shape.absarc(0, halfStraight, r, 0, Math.PI, false);
      shape.absarc(0, -halfStraight, r, Math.PI, Math.PI * 2, false);
      shape.closePath();
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.002, height - bevel * 2),
        bevelEnabled: bevel > 0,
        bevelThickness: bevel,
        bevelSize: bevel,
        bevelSegments: 2,
        curveSegments: 14,
      });
      // Map shape (X, Y) -> world (X, -Z) and extrusion +Z -> world +Y, bottom resting at local y = 0
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, bevel, 0);
      return geo;
    };

    // Shared sculpted geometries reused across both legs/boots
    const legGeo = new THREE.CapsuleGeometry(0.105, 0.12, 8, 14);
    const soleGeo = makeRoundedSoleGeo(0.194, 0.286, 0.032, 0.004);
    const weltGeo = makeRoundedSoleGeo(0.186, 0.276, 0.012, 0.002);
    const footCapsuleGeo = new THREE.CapsuleGeometry(0.085, 0.096, 10, 18);
    footCapsuleGeo.rotateX(Math.PI / 2);
    const ankleShaftGeo = new THREE.CylinderGeometry(0.085, 0.091, 0.112, 18);
    const heelCounterGeo = new THREE.CylinderGeometry(0.093, 0.094, 0.046, 16, 1, false, Math.PI * 0.62, Math.PI * 0.76);
    const cuffTorusGeo = new THREE.TorusGeometry(0.091, 0.028, 12, 22);
    const laceGeo = new THREE.CapsuleGeometry(0.007, 0.046, 6, 8);
    laceGeo.rotateZ(Math.PI / 2);
    const eyeletGeo = new THREE.SphereGeometry(0.0105, 8, 6);
    const rivetGeo = new THREE.SphereGeometry(0.012, 8, 6);

    const freezeStatic = (m: THREE.Mesh): THREE.Mesh => {
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      return m;
    };

    const buildLeg = (pivot: THREE.Group, isLeft: boolean): void => {
      const footX = isLeft ? -0.01 : 0.01;
      const outerSign = isLeft ? -1 : 1;

      // Short chunky thigh/shin
      const upperMat = bottomStyle === 9 ? skinMat : legMat;
      const legMesh = new THREE.Mesh(legGeo, upperMat);
      legMesh.position.set(0, -0.1, 0);
      legMesh.castShadow = true;
      pivot.add(freezeStatic(legMesh));

      if (bottomStyle === 9) {
        // Shorts cuff + cozy sock
        const shortCuff = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.118, 0.12, 14), legMat);
        shortCuff.position.set(0, -0.02, 0);
        pivot.add(freezeStatic(shortCuff));
        const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.094, 0.094, 0.11, 14), furMat);
        sock.position.set(0, -0.175, 0);
        pivot.add(freezeStatic(sock));
      } else if (bottomStyle === 2) {
        // Puffy snow pants cuff
        const puff = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.034, 8, 16), legMat);
        puff.rotation.x = Math.PI / 2;
        puff.position.set(0, -0.162, 0);
        pivot.add(freezeStatic(puff));
      } else if (bottomStyle === 4 || bottomStyle === 8) {
        // Plaid/pajama stripe accent
        const stripe = new THREE.Mesh(
          new THREE.CylinderGeometry(0.11, 0.11, 0.05, 14),
          makeStd(topAccent, 0.8)
        );
        stripe.position.set(0, -0.12, 0);
        pivot.add(freezeStatic(stripe));
      }

      // 1. Flat dark rubber sole with smooth rounded pill footprint (y: -0.340 .. -0.308)
      const sole = new THREE.Mesh(soleGeo, soleMat);
      sole.position.set(footX, -0.34, 0.044);
      pivot.add(freezeStatic(sole));

      // 2. Stitched brass welt trim resting cleanly atop the sole (y: -0.308 .. -0.296)
      const welt = new THREE.Mesh(weltGeo, brassMat);
      welt.position.set(footX, -0.308, 0.044);
      pivot.add(freezeStatic(welt));

      // 3. Smooth sculpted rounded foot & toe dome (tucked cleanly inside sole/welt with zero sharp edges)
      const footDome = new THREE.Mesh(footCapsuleGeo, bootMat);
      footDome.position.set(footX, -0.272, 0.044);
      footDome.scale.set(1.02, 0.62, 1.0);
      footDome.castShadow = true;
      pivot.add(freezeStatic(footDome));

      // 4. Clean cylindrical ankle shaft rising from welt into cuff (y: -0.296 .. -0.184)
      const ankle = new THREE.Mesh(ankleShaftGeo, bootMat);
      ankle.position.set(footX, -0.24, 0.002);
      ankle.castShadow = true;
      pivot.add(freezeStatic(ankle));

      // 5. Subtle darker sculpted heel counter wrapping the back of the boot
      const heelCounter = new THREE.Mesh(heelCounterGeo, bootTrimMat);
      heelCounter.position.set(footX, -0.273, 0.002);
      pivot.add(freezeStatic(heelCounter));

      // 6. Subtle outer brass ankle rivet
      const rivet = new THREE.Mesh(rivetGeo, brassMat);
      rivet.position.set(footX + outerSign * 0.09, -0.244, 0.004);
      pivot.add(freezeStatic(rivet));

      // 7. Rounded front instep laces + brass eyelets flush on the vamp
      const laceSpecs: [number, number][] = [
        [-0.218, 0.091],
        [-0.244, 0.097],
      ];
      for (const [ly, lz] of laceSpecs) {
        const lace = new THREE.Mesh(laceGeo, laceMat);
        lace.position.set(footX, ly, lz);
        pivot.add(freezeStatic(lace));
        for (const ex of [-0.028, 0.028]) {
          const eyelet = new THREE.Mesh(eyeletGeo, brassMat);
          eyelet.position.set(footX + ex, ly, lz - 0.002);
          pivot.add(freezeStatic(eyelet));
        }
      }

      // 8. Clean plush rounded upper fur cuff sealing the leg-to-boot transition
      const cuff = new THREE.Mesh(cuffTorusGeo, furMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(footX, -0.186, 0.002);
      pivot.add(freezeStatic(cuff));
    };

    buildLeg(this.leftLegPivot, true);
    buildLeg(this.rightLegPivot, false);

    // Skirt option (bottomStyle 5)
    if (bottomStyle === 5) {
      const skirt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.41, 0.24, 20),
        legMat
      );
      skirt.position.set(0, 0.34, 0);
      skirt.castShadow = true;
      this.outfitGroup.add(skirt);

      const hem = new THREE.Mesh(
        new THREE.TorusGeometry(0.4, 0.018, 8, 24),
        makeStd(topAccent, 0.78)
      );
      hem.rotation.x = Math.PI / 2;
      hem.position.set(0, 0.225, 0);
      this.outfitGroup.add(hem);
    }
  }

  private buildTorsoOutfit(): void {
    const { topStyle, topColor, topAccent, bottomColor } = this.config;
    const bodyMat = makeStd(topColor, topStyle === 6 ? 0.36 : 0.78, topStyle === 6 ? 0.22 : 0.04);
    const bodyShadeMat = makeStd(darkenColor(topColor, 0.84), topStyle === 6 ? 0.42 : 0.82, topStyle === 6 ? 0.2 : 0.04);
    const accentMat = makeStd(topAccent, 0.72, 0.05);
    const darkMat = makeStd('#1C2128', 0.55, 0.15);
    const goldMat = makeStd('#D4A259', 0.24, 0.88);
    const creamMat = makeStd('#F4EFE6', 0.88);

    const freezeStatic = (m: THREE.Mesh): THREE.Mesh => {
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      return m;
    };

    // Shared small craft detail geometries
    const btnGeo = new THREE.CylinderGeometry(0.022, 0.022, 0.014, 12);
    btnGeo.rotateX(Math.PI / 2);
    const btnBackGeo = new THREE.CylinderGeometry(0.026, 0.026, 0.008, 12);
    btnBackGeo.rotateX(Math.PI / 2);
    const lapelGeo = new THREE.BoxGeometry(0.095, 0.175, 0.036);
    const pocketFlapGeo = new THREE.BoxGeometry(0.115, 0.032, 0.028);
    const zipPullGeo = new THREE.BoxGeometry(0.022, 0.046, 0.022);

    const addBrassButton = (x: number, y: number, z: number, mat: THREE.Material = goldMat): void => {
      const back = new THREE.Mesh(btnBackGeo, darkMat);
      back.position.set(x, y, z - 0.004);
      const btn = new THREE.Mesh(btnGeo, mat);
      btn.position.set(x, y, z + 0.003);
      this.outfitGroup.add(freezeStatic(back), freezeStatic(btn));
    };

    const addCollarLapels = (mat: THREE.Material, y = 0.71, z = 0.255, spread = 0.088): void => {
      for (const side of [-1, 1]) {
        const lapel = new THREE.Mesh(lapelGeo, mat);
        lapel.position.set(side * spread, y, z);
        lapel.rotation.z = side * -0.32;
        lapel.rotation.y = side * -0.22;
        lapel.rotation.x = -0.14;
        this.outfitGroup.add(freezeStatic(lapel));
      }
      const neckFold = new THREE.Mesh(new THREE.TorusGeometry(0.172, 0.028, 8, 20, Math.PI * 1.25), mat);
      neckFold.rotation.x = Math.PI / 2;
      neckFold.rotation.z = Math.PI * 0.875;
      neckFold.position.set(0, 0.805, -0.02);
      this.outfitGroup.add(freezeStatic(neckFold));
    };

    // Cute plump pear-shaped chibi torso
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.255, 0.325, 0.48, 20), bodyMat);
    torso.position.set(0, 0.56, 0);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.outfitGroup.add(freezeStatic(torso));

    const torsoTop = new THREE.Mesh(new THREE.SphereGeometry(0.26, 20, 14), bodyMat);
    torsoTop.position.set(0, 0.76, 0);
    torsoTop.scale.set(1.06, 0.52, 0.92);
    this.outfitGroup.add(freezeStatic(torsoTop));

    const torsoBottom = new THREE.Mesh(new THREE.SphereGeometry(0.322, 20, 14), bodyMat);
    torsoBottom.position.set(0, 0.34, 0);
    torsoBottom.scale.set(1.0, 0.34, 0.92);
    this.outfitGroup.add(freezeStatic(torsoBottom));

    // Style-specific details
    if (topStyle === 0 || topStyle === 9) {
      // Puffer jacket / ski coat quilted bands + storm placket + brass zipper & collar lapels
      for (const y of [0.44, 0.56, 0.68]) {
        const rib = new THREE.Mesh(
          new THREE.TorusGeometry(0.28 + (0.68 - y) * 0.16, 0.032, 8, 22),
          bodyMat
        );
        rib.rotation.x = Math.PI / 2;
        rib.position.set(0, y, 0);
        rib.scale.set(1.02, 0.9, 1);
        this.outfitGroup.add(freezeStatic(rib));
      }
      const placket = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.47, 0.026), bodyShadeMat);
      placket.position.set(0, 0.56, 0.278);
      this.outfitGroup.add(freezeStatic(placket));
      const zipMat = topStyle === 9 ? accentMat : goldMat;
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.46, 0.032), zipMat);
      zip.position.set(0, 0.56, 0.292);
      this.outfitGroup.add(freezeStatic(zip));
      const pull = new THREE.Mesh(zipPullGeo, goldMat);
      pull.position.set(0, 0.72, 0.308);
      this.outfitGroup.add(freezeStatic(pull));
      addCollarLapels(topStyle === 9 ? accentMat : bodyShadeMat, 0.725, 0.258, 0.086);
      // Warm hand-warmer welt pockets
      for (const sx of [-0.155, 0.155]) {
        const flap = new THREE.Mesh(pocketFlapGeo, bodyShadeMat);
        flap.position.set(sx, 0.46, 0.255);
        flap.rotation.y = sx > 0 ? 0.45 : -0.45;
        flap.rotation.z = sx > 0 ? -0.14 : 0.14;
        this.outfitGroup.add(freezeStatic(flap));
        addBrassButton(sx, 0.46, 0.264);
      }
    } else if (topStyle === 2) {
      // Hoodie front pocket + ribbed hem + brass-aglet drawstrings + hood behind neck
      const hem = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.024, 8, 22), bodyShadeMat);
      hem.rotation.x = Math.PI / 2;
      hem.position.set(0, 0.355, 0);
      hem.scale.set(1, 0.92, 1);
      this.outfitGroup.add(freezeStatic(hem));
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.08), bodyShadeMat);
      pocket.position.set(0, 0.44, 0.275);
      this.outfitGroup.add(freezeStatic(pocket));
      const eyeletGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.014, 8);
      eyeletGeo.rotateX(Math.PI / 2);
      for (const sx of [-0.07, 0.07]) {
        const eyelet = new THREE.Mesh(eyeletGeo, goldMat);
        eyelet.position.set(sx, 0.76, 0.268);
        const str = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.18, 6), creamMat);
        str.position.set(sx, 0.675, 0.278);
        const aglet = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.032, 6), goldMat);
        aglet.position.set(sx, 0.585, 0.278);
        this.outfitGroup.add(freezeStatic(eyelet), freezeStatic(str), freezeStatic(aglet));
      }
      const hood = new THREE.Mesh(new THREE.TorusGeometry(0.23, 0.075, 10, 18, Math.PI * 1.1), bodyMat);
      hood.position.set(0, 0.82, -0.09);
      hood.rotation.x = Math.PI * 0.45;
      hood.rotation.z = -Math.PI * 0.05;
      this.outfitGroup.add(freezeStatic(hood));
    } else if (topStyle === 3) {
      // Long winter kaban with sculpted lapels, double-breasted brass buttons, pocket flaps & belt
      const coatHem = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 0.16, 20), bodyMat);
      coatHem.position.set(0, 0.28, 0);
      this.outfitGroup.add(freezeStatic(coatHem));
      const trim = new THREE.Mesh(new THREE.TorusGeometry(0.355, 0.016, 8, 22), bodyShadeMat);
      trim.rotation.x = Math.PI / 2;
      trim.position.set(0, 0.208, 0);
      this.outfitGroup.add(freezeStatic(trim));
      addCollarLapels(bodyShadeMat, 0.715, 0.258, 0.092);
      const belt = new THREE.Mesh(new THREE.TorusGeometry(0.3, 0.026, 8, 22), darkMat);
      belt.rotation.x = Math.PI / 2;
      belt.position.set(0, 0.46, 0);
      belt.scale.set(1.0, 0.92, 1);
      this.outfitGroup.add(freezeStatic(belt));
      const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.074, 0.062, 0.03), goldMat);
      buckle.position.set(0, 0.46, 0.285);
      const buckleIn = new THREE.Mesh(new THREE.BoxGeometry(0.044, 0.034, 0.034), darkMat);
      buckleIn.position.set(0, 0.46, 0.285);
      this.outfitGroup.add(freezeStatic(buckle), freezeStatic(buckleIn));
      for (const by of [0.56, 0.665]) {
        for (const bx of [-0.072, 0.072]) {
          addBrassButton(bx, by, 0.285);
        }
      }
      for (const sx of [-0.16, 0.16]) {
        const flap = new THREE.Mesh(pocketFlapGeo, bodyShadeMat);
        flap.position.set(sx, 0.37, 0.27);
        flap.rotation.y = sx > 0 ? 0.42 : -0.42;
        this.outfitGroup.add(freezeStatic(flap));
      }
    } else if (topStyle === 4 || topStyle === 10) {
      // Plaid / heritage flannel shirt with folded collar, placket & buttons
      for (const y of [0.43, 0.56, 0.69]) {
        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(0.275 + (0.69 - y) * 0.15, 0.295 + (0.69 - y) * 0.15, 0.045, 20),
          accentMat
        );
        band.position.set(0, y, 0);
        band.scale.set(1.01, 1, 0.93);
        this.outfitGroup.add(freezeStatic(band));
      }
      const placket = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.44, 0.022), bodyShadeMat);
      placket.position.set(0, 0.56, 0.28);
      this.outfitGroup.add(freezeStatic(placket));
      addCollarLapels(accentMat, 0.745, 0.252, 0.072);
      for (const by of [0.47, 0.585, 0.7]) {
        addBrassButton(0, by, 0.292, topStyle === 10 ? goldMat : creamMat);
      }
    } else if (topStyle === 5) {
      // Quilted puffer vest over cream inner sweater + brass zipper + collar stand
      const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.285, 0.345, 0.36, 18), accentMat);
      vest.position.set(0, 0.55, 0);
      vest.scale.set(1.02, 1, 0.95);
      this.outfitGroup.add(freezeStatic(vest));
      const ribMid = new THREE.Mesh(new THREE.TorusGeometry(0.312, 0.024, 8, 20), accentMat);
      ribMid.rotation.x = Math.PI / 2;
      ribMid.position.set(0, 0.55, 0);
      ribMid.scale.set(1.02, 0.94, 1);
      this.outfitGroup.add(freezeStatic(ribMid));
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.024, 0.35, 0.03), goldMat);
      zip.position.set(0, 0.55, 0.305);
      const pull = new THREE.Mesh(zipPullGeo, darkMat);
      pull.position.set(0, 0.67, 0.32);
      this.outfitGroup.add(freezeStatic(zip), freezeStatic(pull));
      addCollarLapels(accentMat, 0.735, 0.258, 0.088);
    } else if (topStyle === 6) {
      // Leather jacket diagonal brass zip + snapped lapels
      const tee = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.36, 0.06), creamMat);
      tee.position.set(0, 0.58, 0.255);
      this.outfitGroup.add(freezeStatic(tee));
      addCollarLapels(bodyMat, 0.695, 0.268, 0.092);
      for (const sx of [-0.115, 0.115]) {
        addBrassButton(sx, 0.72, 0.286);
      }
      const zip = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.36, 0.03), goldMat);
      zip.position.set(0.08, 0.54, 0.286);
      zip.rotation.z = 0.08;
      const pull = new THREE.Mesh(zipPullGeo, goldMat);
      pull.position.set(0.09, 0.68, 0.302);
      this.outfitGroup.add(freezeStatic(zip), freezeStatic(pull));
    } else if (topStyle === 11) {
      // Velvet blazer with sculpted lapels, brass buttons & pocket square
      const shirtV = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 12), creamMat);
      shirtV.rotation.x = Math.PI;
      shirtV.position.set(0, 0.69, 0.255);
      this.outfitGroup.add(freezeStatic(shirtV));
      addCollarLapels(bodyShadeMat, 0.69, 0.262, 0.092);
      addBrassButton(0, 0.51, 0.288);
      addBrassButton(0, 0.415, 0.302);
      const pocketSq = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.02), goldMat);
      pocketSq.position.set(0.125, 0.635, 0.282);
      this.outfitGroup.add(freezeStatic(pocketSq));
    } else if (topStyle === 12) {
      // Winter overalls with chest pocket & brass hardware
      const bibMat = makeStd(bottomColor, 0.78);
      const bib = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.24, 0.08), bibMat);
      bib.position.set(0, 0.56, 0.255);
      const bibPocket = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.08, 0.022), makeStd(darkenColor(bottomColor, 0.85), 0.82));
      bibPocket.position.set(0, 0.56, 0.296);
      this.outfitGroup.add(freezeStatic(bib), freezeStatic(bibPocket));
      for (const sx of [-0.11, 0.11]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.3, 0.28), bibMat);
        strap.position.set(sx, 0.68, 0.08);
        this.outfitGroup.add(freezeStatic(strap));
        addBrassButton(sx, 0.65, 0.295);
      }
    } else if (topStyle === 13) {
      // Cozy knit holiday sweater with mini pine tree, tiny baubles, ribbed collar & hem
      const tree = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.22, 4), makeStd('#2D5447', 0.8));
      tree.position.set(0, 0.54, 0.295);
      tree.scale.set(1.0, 1.0, 0.25);
      this.outfitGroup.add(freezeStatic(tree));
      const star = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.032),
        makeStd('#D4A259', 0.22, 0.75, { emissive: '#D4A259', emissiveIntensity: 0.32 })
      );
      star.position.set(0, 0.665, 0.3);
      this.outfitGroup.add(freezeStatic(star));
      const baubleGeo = new THREE.SphereGeometry(0.015, 8, 6);
      const redMat = makeStd('#C24136', 0.32, 0.45);
      for (const [bx, by] of [[-0.04, 0.50], [0.045, 0.48], [0.0, 0.57]]) {
        const bauble = new THREE.Mesh(baubleGeo, bx === 0 ? goldMat : redMat);
        bauble.position.set(bx, by, 0.312);
        this.outfitGroup.add(freezeStatic(bauble));
      }
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.026, 8, 22), creamMat);
      rim.rotation.x = Math.PI / 2;
      rim.position.set(0, 0.36, 0);
      this.outfitGroup.add(freezeStatic(rim));
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.165, 0.034, 8, 18), creamMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.8, 0);
      this.outfitGroup.add(freezeStatic(collar));
    } else {
      // Classic cozy knit cardigan/sweater with ribbed hem, shawl collar lapels & brass buttons
      const hem = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.027, 8, 22), accentMat);
      hem.rotation.x = Math.PI / 2;
      hem.position.set(0, 0.35, 0);
      hem.scale.set(1, 0.92, 1);
      this.outfitGroup.add(freezeStatic(hem));
      const collar = new THREE.Mesh(new THREE.TorusGeometry(0.162, 0.033, 8, 18), accentMat);
      collar.rotation.x = Math.PI / 2;
      collar.position.set(0, 0.8, 0);
      this.outfitGroup.add(freezeStatic(collar));
      const placket = new THREE.Mesh(new THREE.BoxGeometry(0.046, 0.38, 0.018), bodyShadeMat);
      placket.position.set(0, 0.555, 0.278);
      this.outfitGroup.add(freezeStatic(placket));
      addCollarLapels(accentMat, 0.725, 0.245, 0.072);
      for (const by of [0.46, 0.565, 0.67]) {
        addBrassButton(0, by, 0.289);
      }
    }
  }

  private buildArmsAndMittens(): void {
    const { topStyle, topColor, topAccent, scarfColor } = this.config;
    const sleeveColor = topStyle === 5 ? '#F4EFE6' : topColor;
    const sleeveMat = makeStd(sleeveColor, 0.78);
    const mittenMat = makeStd(scarfColor || topAccent, 0.85);
    const mittenTrimMat = makeStd(darkenColor(scarfColor || topAccent, 0.82), 0.88);
    const cuffMat = makeStd('#F4EFE6', 0.92);
    const cuffBandMat = makeStd(topAccent, 0.82);
    const brassMat = makeStd('#D4A259', 0.26, 0.86);

    const freezeStatic = (m: THREE.Mesh): THREE.Mesh => {
      m.updateMatrix();
      m.matrixAutoUpdate = false;
      return m;
    };

    const sleeveGeo = new THREE.CapsuleGeometry(0.092, 0.19, 8, 14);
    const cuffOuterGeo = new THREE.TorusGeometry(0.088, 0.026, 8, 16);
    const cuffRibGeo = new THREE.CylinderGeometry(0.098, 0.093, 0.056, 14);
    const cuffBeadGeo = new THREE.SphereGeometry(0.026, 8, 6);
    const cuffBtnGeo = new THREE.SphereGeometry(0.013, 8, 6);
    const mittenGeo = new THREE.SphereGeometry(0.088, 14, 12);
    const thumbGeo = new THREE.SphereGeometry(0.034, 10, 8);
    const mittenBandGeo = new THREE.TorusGeometry(0.078, 0.014, 6, 14);

    const buildArm = (pivot: THREE.Group, isLeft: boolean): void => {
      const sign = isLeft ? -1 : 1;
      const sleeve = new THREE.Mesh(sleeveGeo, sleeveMat);
      sleeve.position.set(sign * 0.03, -0.14, 0.01);
      sleeve.rotation.z = sign * 0.16;
      sleeve.castShadow = true;
      pivot.add(freezeStatic(sleeve));

      // Cozy cuffed sleeve (turned-back band + plush trim + tiny brass cuff button)
      const cuffRib = new THREE.Mesh(cuffRibGeo, cuffBandMat);
      cuffRib.position.set(sign * 0.044, -0.228, 0.018);
      cuffRib.rotation.z = sign * 0.14;
      pivot.add(freezeStatic(cuffRib));

      const cuff = new THREE.Mesh(cuffOuterGeo, cuffMat);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.set(sign * 0.046, -0.26, 0.02);
      pivot.add(freezeStatic(cuff));

      for (let bi = 0; bi < 6; bi++) {
        const ang = (bi / 6) * Math.PI * 2;
        const bead = new THREE.Mesh(cuffBeadGeo, cuffMat);
        bead.position.set(sign * 0.046 + Math.cos(ang) * 0.084, -0.26, 0.02 + Math.sin(ang) * 0.084);
        pivot.add(freezeStatic(bead));
      }

      const cuffBtn = new THREE.Mesh(cuffBtnGeo, brassMat);
      cuffBtn.position.set(sign * 0.118, -0.228, 0.024);
      pivot.add(freezeStatic(cuffBtn));

      // Cute round mitten hand with stitched wrist trim
      const mittenBand = new THREE.Mesh(mittenBandGeo, mittenTrimMat);
      mittenBand.rotation.x = Math.PI / 2;
      mittenBand.position.set(sign * 0.048, -0.292, 0.032);
      pivot.add(freezeStatic(mittenBand));

      const mitten = new THREE.Mesh(mittenGeo, mittenMat);
      mitten.position.set(sign * 0.048, -0.32, 0.035);
      mitten.scale.set(0.95, 1.0, 1.05);
      mitten.castShadow = true;
      pivot.add(freezeStatic(mitten));

      const thumb = new THREE.Mesh(thumbGeo, mittenMat);
      thumb.position.set(sign * 0.01, -0.30, 0.095);
      pivot.add(freezeStatic(thumb));
    };

    buildArm(this.leftArmPivot, true);
    buildArm(this.rightArmPivot, false);
  }

  private buildScarf(): void {
    const { scarfStyle, scarfColor, topAccent } = this.config;
    if (scarfStyle === 0) return;

    const scarfMat = makeStd(scarfColor, 0.88);
    const accentMat = makeStd(scarfStyle === 4 ? topAccent : darkenColor(scarfColor, 0.8), 0.88);

    if (scarfStyle === 6) {
      // Cute bowtie / fular
      const leftBow = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.12, 4), scarfMat);
      leftBow.rotation.z = -Math.PI / 2;
      leftBow.position.set(-0.075, 0.8, 0.285);
      const rightBow = new THREE.Mesh(new THREE.ConeGeometry(0.075, 0.12, 4), scarfMat);
      rightBow.rotation.z = Math.PI / 2;
      rightBow.position.set(0.075, 0.8, 0.285);
      const knot = new THREE.Mesh(new THREE.SphereGeometry(0.04, 10, 8), accentMat);
      knot.position.set(0, 0.8, 0.29);
      this.scarfGroup.add(leftBow, rightBow, knot);
      return;
    }

    const matToUse = scarfStyle === 5 ? makeStd('#F2ECE1', 0.96) : scarfMat;
    const thickness = scarfStyle === 3 ? 0.095 : scarfStyle === 5 ? 0.09 : 0.072;

    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.245, thickness, 12, 24), matToUse);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 0.825, 0);
    ring.scale.set(1.06, 1.0, 0.9);
    ring.castShadow = true;
    this.scarfGroup.add(ring);

    if (scarfStyle === 4) {
      // Plaid stripe around scarf
      const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.252, 0.04, 8, 22), accentMat);
      stripe.rotation.x = Math.PI / 2;
      stripe.position.set(0, 0.825, 0.015);
      stripe.scale.set(1.06, 1.0, 0.9);
      this.scarfGroup.add(stripe);
    }

    if (scarfStyle === 1 || scarfStyle === 2 || scarfStyle === 4) {
      const tailLen = scarfStyle === 2 ? 0.42 : 0.28;
      const tailPivot = new THREE.Group();
      tailPivot.position.set(0.11, 0.78, 0.23);

      const tail = new THREE.Mesh(new THREE.BoxGeometry(0.125, tailLen, 0.045), scarfMat);
      tail.position.set(0, -tailLen / 2, 0);
      tail.rotation.z = 0.08;
      tail.castShadow = true;
      tailPivot.add(tail);

      // Stripes/fringe at end
      const band = new THREE.Mesh(new THREE.BoxGeometry(0.128, 0.05, 0.048), accentMat);
      band.position.set(0, -tailLen + 0.06, 0);
      tailPivot.add(band);

      for (const fx of [-0.04, 0, 0.04]) {
        const fringe = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.05, 6), accentMat);
        fringe.position.set(fx, -tailLen - 0.02, 0);
        tailPivot.add(fringe);
      }

      this.scarfGroup.add(tailPivot);
      this.scarfTailPivot = tailPivot;
    }
  }

  private buildBackAccessory(): void {
    const backAccessory = Math.max(0, Math.min(11, Math.floor(this.config.backAccessory || 0)));
    const { topAccent, hatColor, skinTone, topColor, scarfColor } = this.config;
    if (backAccessory === 0) return;

    const mainMat = makeStd(hatColor || '#C24136', 0.72);
    const accentMat = makeStd(topAccent || '#D4A259', 0.65, 0.15);
    const goldMat = makeStd('#D4A259', 0.3, 0.85);
    const darkMat = makeStd('#2B2F36', 0.6, 0.2);

    if (backAccessory === 1) {
      // Cozy winter backpack
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.38, 0.2), mainMat);
      pack.position.set(0, 0.58, -0.34);
      pack.castShadow = true;
      this.backGroup.add(pack);
      const flap = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.12, 0.22), accentMat);
      flap.position.set(0, 0.72, -0.34);
      this.backGroup.add(flap);
      const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.06), accentMat);
      pocket.position.set(0, 0.48, -0.45);
      this.backGroup.add(pocket);
    } else if (backAccessory === 2) {
      // Sleek angled feathered angel wings
      const wingMat = makeStd('#FAF6EE', 0.52, 0.06, { emissive: '#FFF5E0', emissiveIntensity: 0.14 });
      const featherTipMat = makeStd('#F2ECE1', 0.58, 0.04, { emissive: '#FFF2D6', emissiveIntensity: 0.1 });

      const wingShape = new THREE.Shape();
      wingShape.moveTo(0, 0.04);
      wingShape.quadraticCurveTo(0.14, 0.2, 0.42, 0.24);
      wingShape.quadraticCurveTo(0.56, 0.2, 0.58, 0.12);
      wingShape.quadraticCurveTo(0.46, 0.06, 0.49, 0.02);
      wingShape.quadraticCurveTo(0.36, -0.02, 0.4, -0.08);
      wingShape.quadraticCurveTo(0.24, -0.14, 0.18, -0.22);
      wingShape.quadraticCurveTo(0.08, -0.14, 0, -0.06);
      wingShape.closePath();

      const wingGeo = new THREE.ExtrudeGeometry(wingShape, {
        depth: 0.028,
        bevelEnabled: true,
        bevelThickness: 0.008,
        bevelSize: 0.008,
        bevelSegments: 2,
      });

      const featherShape = new THREE.Shape();
      featherShape.moveTo(0, 0);
      featherShape.quadraticCurveTo(0.12, 0.045, 0.24, 0.0);
      featherShape.quadraticCurveTo(0.12, -0.032, 0, 0);
      const featherGeo = new THREE.ExtrudeGeometry(featherShape, {
        depth: 0.014,
        bevelEnabled: true,
        bevelThickness: 0.004,
        bevelSize: 0.004,
        bevelSegments: 1,
      });

      const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, 0.04), goldMat);
      clasp.position.set(0, 0.64, -0.27);
      this.backGroup.add(clasp);

      const featherSpecs: [number, number, number, number][] = [
        [0.14, 0.07, 0.22, 1.05],
        [0.12, -0.01, 0.04, 0.92],
        [0.09, -0.08, -0.16, 0.78],
      ];

      for (const side of [-1, 1]) {
        const wingPivot = new THREE.Group();
        wingPivot.position.set(side * 0.07, 0.64, -0.275);
        wingPivot.rotation.y = side * -0.44;
        wingPivot.rotation.z = side * 0.14;
        if (side < 0) wingPivot.scale.x = -1;

        const mainWing = new THREE.Mesh(wingGeo, wingMat);
        mainWing.position.z = -0.014;
        wingPivot.add(mainWing);

        for (const [fx, fy, rz, sc] of featherSpecs) {
          const feather = new THREE.Mesh(featherGeo, featherTipMat);
          feather.position.set(fx, fy, 0.01);
          feather.rotation.z = rz;
          feather.scale.setScalar(sc);
          wingPivot.add(feather);
        }

        this.backGroup.add(wingPivot);
      }
    } else if (backAccessory === 3) {
      // Winter sled / skis crossed on back
      const woodMat = makeStd('#8E5A36', 0.72);
      for (const side of [-1, 1]) {
        const ski = new THREE.Mesh(new THREE.BoxGeometry(0.11, 1.02, 0.03), side < 0 ? woodMat : mainMat);
        ski.position.set(0, 0.66, -0.32);
        ski.rotation.z = side * 0.22;
        this.backGroup.add(ski);
      }
    } else if (backAccessory === 4) {
      // Guitar case on back
      const caseMat = makeStd('#4A3123', 0.58);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.1, 14), caseMat);
      body.rotation.x = Math.PI / 2;
      body.position.set(0, 0.5, -0.34);
      const neck = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.44, 0.09), caseMat);
      neck.position.set(0, 0.85, -0.34);
      this.backGroup.add(body, neck);
    } else if (backAccessory === 5) {
      // Royal cape
      const cape = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.68, 0.04), mainMat);
      cape.position.set(0, 0.48, -0.32);
      cape.rotation.x = 0.18;
      this.backGroup.add(cape);
      const trim = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.08, 0.05), makeStd('#F4EFE6', 0.9));
      trim.position.set(0, 0.16, -0.38);
      trim.rotation.x = 0.18;
      this.backGroup.add(trim);
    } else if (backAccessory === 6) {
      // Santa gift sack
      const sack = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), makeStd('#B53429', 0.86));
      sack.scale.set(1.0, 1.15, 0.88);
      sack.position.set(0.06, 0.62, -0.38);
      this.backGroup.add(sack);
      const tie = new THREE.Mesh(new THREE.TorusGeometry(0.09, 0.025, 8, 12), goldMat);
      tie.rotation.x = Math.PI / 2;
      tie.position.set(0.06, 0.88, -0.36);
      this.backGroup.add(tie);
    } else if (backAccessory === 7) {
      // Mini retro jetpack
      for (const side of [-1, 1]) {
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.42, 12), darkMat);
        tank.position.set(side * 0.13, 0.6, -0.34);
        this.backGroup.add(tank);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 8), accentMat);
        cap.position.set(side * 0.13, 0.81, -0.34);
        this.backGroup.add(cap);
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.075, 0.08, 10), goldMat);
        nozzle.position.set(side * 0.13, 0.36, -0.34);
        this.backGroup.add(nozzle);
      }
    } else if (backAccessory === 8) {
      // Camping lantern pack
      const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.18), makeStd('#3E5443', 0.82));
      pack.position.set(0, 0.56, -0.32);
      this.backGroup.add(pack);
      const lantern = new THREE.Mesh(
        new THREE.CylinderGeometry(0.065, 0.065, 0.14, 10),
        makeStd('#FFE39B', 0.25, 0.1, { emissive: '#FFB84D', emissiveIntensity: 0.9 })
      );
      lantern.position.set(0, 0.78, -0.44);
      this.backGroup.add(lantern);
      const cap = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.06, 10), goldMat);
      cap.position.set(0, 0.88, -0.44);
      this.backGroup.add(cap);
    } else if (backAccessory === 9) {
      // Mini İkiz Chibi (Among Us Mini Crewmate piggyback buddy!)
      const harnessMat = makeStd('#1C2128', 0.78);
      for (const sx of [-0.14, 0.14]) {
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.34, 0.38), harnessMat);
        strap.position.set(sx, 0.62, -0.14);
        this.backGroup.add(strap);
        const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.056, 0.04, 0.03), goldMat);
        buckle.position.set(sx, 0.64, -0.33);
        this.backGroup.add(buckle);
      }

      const miniPivot = new THREE.Group();
      miniPivot.position.set(0, 0.64, -0.42);

      const miniBodyMat = makeStd(topColor || '#2D5447', 0.76);
      const miniSkinMat = makeStd(skinTone || '#F1C7A3', 0.62);
      const miniHatMat = makeStd(hatColor || '#C24136', 0.78);
      const miniScarfMat = makeStd(scarfColor || '#D4A259', 0.85);
      const eyeDotMat = makeStd('#14171C', 0.25, 0.2);
      const blushMat = makeStd('#E07A5F', 0.85);

      const miniTorso = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.128, 0.2, 14), miniBodyMat);
      miniTorso.position.set(0, -0.02, 0);
      miniPivot.add(miniTorso);

      const miniScarf = new THREE.Mesh(new THREE.TorusGeometry(0.102, 0.028, 8, 16), miniScarfMat);
      miniScarf.rotation.x = Math.PI / 2;
      miniScarf.position.set(0, 0.085, 0);
      miniPivot.add(miniScarf);

      const miniHead = new THREE.Mesh(new THREE.SphereGeometry(0.185, 18, 14), miniSkinMat);
      miniHead.position.set(0, 0.23, 0);
      miniHead.scale.set(1.04, 0.94, 0.98);
      miniPivot.add(miniHead);

      // Cute tiny beanie on mini twin
      const miniBeanie = new THREE.Mesh(
        new THREE.SphereGeometry(0.195, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.54),
        miniHatMat
      );
      miniBeanie.position.set(0, 0.24, 0);
      const miniPom = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 8), makeStd('#F4EFE6', 0.94));
      miniPom.position.set(0, 0.445, 0);
      miniPivot.add(miniBeanie, miniPom);

      // Expressive mini eyes & rosy cheeks (facing backward so players behind see its cute face!)
      for (const side of [-1, 1]) {
        const eye = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), eyeDotMat);
        eye.position.set(side * 0.068, 0.23, -0.175);
        const glint = new THREE.Mesh(new THREE.SphereGeometry(0.008, 6, 6), makeStd('#F4EFE6', 0.2));
        glint.position.set(side * 0.062, 0.239, -0.195);
        const cheek = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), blushMat);
        cheek.scale.set(1.1, 0.65, 0.4);
        cheek.position.set(side * 0.105, 0.195, -0.155);
        // Stubby arms hugging forward onto player's shoulders
        const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.09, 6, 8), miniBodyMat);
        arm.position.set(side * 0.135, 0.02, 0.08);
        arm.rotation.x = Math.PI * 0.45;
        arm.rotation.z = side * -0.22;
        // Dangling little boots
        const boot = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.065, 0.095), darkMat);
        boot.position.set(side * 0.062, -0.155, -0.02);
        miniPivot.add(eye, glint, cheek, arm, boot);
      }

      this.backGroup.add(miniPivot);
      this.wackyMiniTwinPivot = miniPivot;
    } else if (backAccessory === 10) {
      // Çaydanlık Jetpack (Double copper Turkish teapot jetpack!)
      const copperMat = makeStd('#C86D3B', 0.28, 0.84);
      const brassMat = makeStd('#D4A259', 0.24, 0.88);
      const emberMat = makeStd('#FFB04A', 0.2, 0.1, { emissive: '#FF7B29', emissiveIntensity: 1.5 });

      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.36, 0.05), darkMat);
      plate.position.set(0, 0.58, -0.3);
      this.backGroup.add(plate);

      // Bottom larger copper water kettle
      const lowerPot = new THREE.Mesh(new THREE.SphereGeometry(0.17, 18, 14), copperMat);
      lowerPot.scale.set(1.05, 0.86, 1.0);
      lowerPot.position.set(0, 0.5, -0.44);
      const lowerBase = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.16, 0.06, 16), brassMat);
      lowerBase.position.set(0, 0.36, -0.44);
      const lowerHandle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 8, 16, Math.PI), darkMat);
      lowerHandle.rotation.z = Math.PI / 2;
      lowerHandle.position.set(0.17, 0.5, -0.44);
      const lowerSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.032, 0.16, 10), copperMat);
      lowerSpout.position.set(-0.18, 0.56, -0.44);
      lowerSpout.rotation.z = 0.72;
      this.backGroup.add(lowerPot, lowerBase, lowerHandle, lowerSpout);

      // Upper smaller brass demlik teapot
      const upperPot = new THREE.Mesh(new THREE.SphereGeometry(0.125, 16, 12), brassMat);
      upperPot.scale.set(1.04, 0.84, 1.0);
      upperPot.position.set(0, 0.73, -0.44);
      const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.11, 0.05, 14), copperMat);
      collar.position.set(0, 0.63, -0.44);
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.1, 0.05, 14), copperMat);
      lid.position.set(0, 0.845, -0.44);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), darkMat);
      knob.position.set(0, 0.885, -0.44);
      const upperHandle = new THREE.Mesh(new THREE.TorusGeometry(0.068, 0.015, 8, 14, Math.PI), darkMat);
      upperHandle.rotation.z = Math.PI / 2;
      upperHandle.position.set(0.13, 0.74, -0.44);
      const upperSpout = new THREE.Mesh(new THREE.CylinderGeometry(0.013, 0.025, 0.14, 10), brassMat);
      upperSpout.position.set(-0.14, 0.77, -0.44);
      upperSpout.rotation.z = 0.68;
      this.backGroup.add(upperPot, collar, lid, knob, upperHandle, upperSpout);

      // Twin jet nozzles + glowing tea-fire thrusters
      for (const sx of [-0.09, 0.09]) {
        const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.058, 0.08, 10), darkMat);
        nozzle.position.set(sx, 0.31, -0.44);
        const glow = new THREE.Mesh(new THREE.ConeGeometry(0.046, 0.09, 10), emberMat);
        glow.rotation.x = Math.PI;
        glow.position.set(sx, 0.24, -0.44);
        this.backGroup.add(nozzle, glow);
      }

      // Animated steam puffs floating from the spouts
      const steamPivot = new THREE.Group();
      steamPivot.position.set(-0.22, 0.84, -0.44);
      const steamMat = new THREE.MeshStandardMaterial({
        color: '#F4EFE6',
        transparent: true,
        opacity: 0.72,
        roughness: 0.95,
      });
      const puffSpecs: [number, number, number, number][] = [
        [0, 0, 0, 0.038],
        [-0.03, 0.07, 0.01, 0.05],
        [-0.01, 0.15, -0.01, 0.062],
      ];
      for (const [px, py, pz, r] of puffSpecs) {
        const puff = new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), steamMat);
        puff.position.set(px, py, pz);
        steamPivot.add(puff);
      }
      this.backGroup.add(steamPivot);
      this.wackyTeapotSteamPivot = steamPivot;
    } else if (backAccessory === 11) {
      // Dev Kardan Adam Çantası (Goofy smiling snowman backpack!)
      const snowMat = makeStd('#F4EFE6', 0.92);
      const coalMat = makeStd('#14171C', 0.75);
      const carrotMat = makeStd('#E86F24', 0.65);
      const scarfMat = makeStd('#C24136', 0.86);
      const twigMat = makeStd('#5C3A28', 0.9);

      // Plump lower snowball + goofy upper head
      const bodyBall = new THREE.Mesh(new THREE.SphereGeometry(0.245, 18, 14), snowMat);
      bodyBall.scale.set(1.04, 0.96, 0.9);
      bodyBall.position.set(0, 0.52, -0.42);
      const headBall = new THREE.Mesh(new THREE.SphereGeometry(0.175, 18, 14), snowMat);
      headBall.position.set(0, 0.84, -0.41);
      this.backGroup.add(bodyBall, headBall);

      // Red knit scarf around snowman neck
      const neckScarf = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.038, 8, 18), scarfMat);
      neckScarf.rotation.x = Math.PI / 2;
      neckScarf.position.set(0, 0.71, -0.41);
      const scarfEnd = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.16, 0.032), scarfMat);
      scarfEnd.position.set(0.12, 0.62, -0.53);
      scarfEnd.rotation.z = 0.18;
      this.backGroup.add(neckScarf, scarfEnd);

      // Coal belly buttons
      for (const by of [0.46, 0.57]) {
        const btn = new THREE.Mesh(new THREE.SphereGeometry(0.024, 8, 8), coalMat);
        btn.position.set(0, by, -0.635);
        this.backGroup.add(btn);
      }

      // Goofy mismatched eyes, carrot nose, crooked coal smile (facing backward!)
      const eyeL = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), coalMat);
      eyeL.position.set(-0.062, 0.885, -0.57);
      const eyeR = new THREE.Mesh(new THREE.SphereGeometry(0.019, 8, 8), coalMat);
      eyeR.position.set(0.066, 0.868, -0.57);
      const carrot = new THREE.Mesh(new THREE.ConeGeometry(0.032, 0.14, 10), carrotMat);
      carrot.rotation.x = -Math.PI / 2;
      carrot.rotation.z = 0.12;
      carrot.position.set(0, 0.84, -0.63);
      this.backGroup.add(eyeL, eyeR, carrot);

      const smileDots: [number, number][] = [
        [-0.072, 0.79],
        [-0.034, 0.77],
        [0.012, 0.768],
        [0.056, 0.782],
        [0.088, 0.808],
      ];
      for (const [sx, sy] of smileDots) {
        const dot = new THREE.Mesh(new THREE.SphereGeometry(0.013, 6, 6), coalMat);
        dot.position.set(sx, sy, -0.568);
        this.backGroup.add(dot);
      }

      // Stick twig arms sticking out comically
      for (const side of [-1, 1]) {
        const twig = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.28, 6), twigMat);
        twig.position.set(side * 0.28, 0.6, -0.42);
        twig.rotation.z = side * -1.15;
        this.backGroup.add(twig);
      }

      // Jaunty miniature charcoal top hat with brass ribbon
      const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.15, 0.022, 16), coalMat);
      hatBrim.position.set(0.02, 0.99, -0.41);
      hatBrim.rotation.z = -0.14;
      const hatTop = new THREE.Mesh(new THREE.CylinderGeometry(0.095, 0.088, 0.14, 14), coalMat);
      hatTop.position.set(0.03, 1.06, -0.41);
      hatTop.rotation.z = -0.14;
      const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.092, 0.091, 0.03, 14), goldMat);
      hatBand.position.set(0.023, 1.015, -0.41);
      hatBand.rotation.z = -0.14;
      this.backGroup.add(hatBrim, hatTop, hatBand);
    }
  }

  private buildBeard(): void {
    const { beardStyle, hairColor } = this.config;
    if (beardStyle === 0 || beardStyle === 1) return; // 1 = stubble drawn on face canvas

    const mat = makeStd(beardStyle === 5 ? '#F2ECE1' : hairColor, 0.88);
    if (beardStyle === 2) {
      // Handlebar mustache
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.1, 6, 8), mat);
        m.position.set(side * 0.09, 0.285, 0.445);
        m.rotation.z = side * 1.15;
        this.beardGroup.add(m);
      }
    } else if (beardStyle === 3) {
      // Goatee
      const g = new THREE.Mesh(new THREE.ConeGeometry(0.085, 0.14, 10), mat);
      g.rotation.x = Math.PI;
      g.position.set(0, 0.14, 0.4);
      this.beardGroup.add(g);
    } else if (beardStyle === 4 || beardStyle === 5) {
      // Full beard / Santa beard
      const len = beardStyle === 5 ? 0.34 : 0.22;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.24, 16, 12), mat);
      b.scale.set(1.18, len / 0.24, 0.72);
      b.position.set(0, 0.18 - (beardStyle === 5 ? 0.06 : 0), 0.32);
      this.beardGroup.add(b);
    }
  }

  private buildGlasses(): void {
    const glassesStyle = Math.max(0, Math.min(9, Math.floor(this.config.glassesStyle || 0)));
    if (glassesStyle === 0) return;

    const frameMat = makeStd(glassesStyle === 6 ? '#D4A259' : glassesStyle === 2 ? '#252930' : '#4B443E', 0.28, 0.75);
    const lensMat = new THREE.MeshStandardMaterial({
      color: glassesStyle === 3 ? '#1A2029' : glassesStyle === 4 ? '#E07A5F' : '#BFDFFF',
      transparent: true,
      opacity: glassesStyle === 3 ? 0.88 : glassesStyle === 4 ? 0.72 : 0.28,
      roughness: 0.08,
      metalness: 0.3,
    });

    if (glassesStyle === 7) {
      // Şaşı Googly Gözler (Oversized wobbly cartoon googly eyes!)
      const rimMat = makeStd('#1C2128', 0.45, 0.2);
      const whiteDomeMat = makeStd('#FAF7F0', 0.22, 0.04);
      const pupilMat = makeStd('#14171C', 0.14, 0.15);

      const leftDome = new THREE.Mesh(new THREE.SphereGeometry(0.148, 18, 14), whiteDomeMat);
      leftDome.scale.set(1.0, 1.04, 0.46);
      leftDome.position.set(-0.165, 0.435, 0.455);
      const leftRim = new THREE.Mesh(new THREE.TorusGeometry(0.148, 0.018, 8, 22), rimMat);
      leftRim.position.set(-0.165, 0.435, 0.462);

      // Intentionally slightly smaller right googly eye for extra comedic derpiness
      const rightDome = new THREE.Mesh(new THREE.SphereGeometry(0.128, 18, 14), whiteDomeMat);
      rightDome.scale.set(1.0, 1.04, 0.46);
      rightDome.position.set(0.165, 0.445, 0.455);
      const rightRim = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.018, 8, 22), rimMat);
      rightRim.position.set(0.165, 0.445, 0.462);

      const pupilL = new THREE.Mesh(new THREE.SphereGeometry(0.056, 12, 10), pupilMat);
      pupilL.scale.set(1, 1, 0.42);
      pupilL.position.set(-0.145, 0.45, 0.525);
      const pupilR = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), pupilMat);
      pupilR.scale.set(1, 1, 0.42);
      pupilR.position.set(0.145, 0.425, 0.515);

      const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.022), rimMat);
      bridge.position.set(0, 0.44, 0.475);
      for (const side of [-1, 1]) {
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.3), rimMat);
        arm.position.set(side * 0.3, 0.44, 0.32);
        arm.rotation.y = side * -0.42;
        this.glassesGroup.add(arm);
      }

      this.glassesGroup.add(leftDome, leftRim, rightDome, rightRim, pupilL, pupilR, bridge);
      this.wackyGooglyPupilL = pupilL;
      this.wackyGooglyPupilR = pupilR;
      return;
    }

    if (glassesStyle === 8) {
      // Piksel Thug-Life (Classic 8-bit Deal-With-It shades!)
      const pxBlack = makeStd('#14171C', 0.22, 0.18);
      const pxGlint = makeStd('#F4EFE6', 0.12, 0.05, { emissive: '#F4EFE6', emissiveIntensity: 0.22 });

      // Top continuous pixel bar
      const topBar = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.048, 0.045), pxBlack);
      topBar.position.set(0, 0.495, 0.472);
      this.glassesGroup.add(topBar);

      for (const side of [-1, 1]) {
        const cx = side * 0.168;
        // Stair-stepped 8-bit pixel lens blocks
        const row1 = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.045, 0.045), pxBlack);
        row1.position.set(cx, 0.452, 0.472);
        const row2 = new THREE.Mesh(new THREE.BoxGeometry(0.19, 0.045, 0.045), pxBlack);
        row2.position.set(cx, 0.408, 0.472);
        const row3 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.036, 0.045), pxBlack);
        row3.position.set(cx, 0.37, 0.472);

        // Signature diagonal white pixel glints
        const glint1 = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.012), pxGlint);
        glint1.position.set(cx - 0.05, 0.46, 0.495);
        const glint2 = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.036, 0.012), pxGlint);
        glint2.position.set(cx - 0.012, 0.422, 0.495);

        // Chunky pixel temple arm
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.042, 0.34), pxBlack);
        arm.position.set(side * 0.31, 0.485, 0.31);
        arm.rotation.y = side * -0.38;

        this.glassesGroup.add(row1, row2, row3, glint1, glint2, arm);
      }
      return;
    }

    if (glassesStyle === 9) {
      // 2027 Parti Gözlüğü (Festive brushed-brass 2027 New Year's glasses!)
      const brassParty = makeStd('#D4A259', 0.22, 0.88, { emissive: '#D4A259', emissiveIntensity: 0.22 });
      const rubyAccent = makeStd('#C24136', 0.3, 0.35);
      const partyLens = new THREE.MeshStandardMaterial({
        color: '#F5D08A',
        transparent: true,
        opacity: 0.34,
        roughness: 0.1,
        metalness: 0.35,
      });

      // Helper to add a crisp brass segment
      const seg = (w: number, h: number, x: number, y: number, rz = 0): void => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.032), brassParty);
        m.position.set(x, y, 0.478);
        m.rotation.z = rz;
        this.glassesGroup.add(m);
      };

      // Eye-framing '0' (left eye) and stylized '2' / round lens (right eye) with 2-0-2-7 silhouette!
      // Far-left '2'
      seg(0.11, 0.026, -0.315, 0.515);
      seg(0.026, 0.075, -0.273, 0.48);
      seg(0.11, 0.026, -0.315, 0.445);
      seg(0.026, 0.075, -0.357, 0.408);
      seg(0.11, 0.026, -0.315, 0.372);

      // Left eye '0' ring + lens
      const ring0 = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 8, 20), brassParty);
      ring0.position.set(-0.145, 0.442, 0.478);
      const lensL = new THREE.Mesh(new THREE.CircleGeometry(0.095, 16), partyLens);
      lensL.position.set(-0.145, 0.442, 0.472);
      this.glassesGroup.add(ring0, lensL);

      // Bridge connecting 0 and 2
      seg(0.075, 0.024, 0.0, 0.445);

      // Right eye framed '2' + tinted lens
      const ringR = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.02, 8, 20), brassParty);
      ringR.position.set(0.145, 0.442, 0.478);
      const lensR = new THREE.Mesh(new THREE.CircleGeometry(0.095, 16), partyLens);
      lensR.position.set(0.145, 0.442, 0.472);
      this.glassesGroup.add(ringR, lensR);
      // Small '2' bar crest atop right eye ring
      seg(0.12, 0.024, 0.145, 0.545);

      // Far-right '7'
      seg(0.12, 0.028, 0.315, 0.515);
      seg(0.028, 0.165, 0.325, 0.442, -0.36);

      // Festive crimson corner stars + brass temple arms
      for (const side of [-1, 1]) {
        const star = new THREE.Mesh(new THREE.OctahedronGeometry(0.028), rubyAccent);
        star.position.set(side * 0.38, 0.52, 0.485);
        const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.024, 0.32), brassParty);
        arm.position.set(side * 0.34, 0.45, 0.32);
        arm.rotation.y = side * -0.42;
        this.glassesGroup.add(star, arm);
      }
      return;
    }

    if (glassesStyle === 4) {
      // Ski goggles resting on face
      const band = new THREE.Mesh(new THREE.TorusGeometry(0.47, 0.04, 8, 24), makeStd('#2B3038', 0.78));
      band.rotation.x = Math.PI / 2;
      band.position.set(0, 0.45, 0);
      band.scale.set(1.04, 0.99, 1);
      this.glassesGroup.add(band);

      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.18, 0.12), lensMat);
      visor.position.set(0, 0.45, 0.45);
      this.glassesGroup.add(visor);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.21, 0.09), makeStd('#F0EBE1', 0.6));
      frame.position.set(0, 0.45, 0.42);
      this.glassesGroup.add(frame);
      return;
    }

    if (glassesStyle === 6) {
      // Gold monocle on right eye
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.115, 0.014, 8, 20), frameMat);
      rim.position.set(0.16, 0.43, 0.468);
      const lens = new THREE.Mesh(new THREE.CircleGeometry(0.105, 16), lensMat);
      lens.position.set(0.16, 0.43, 0.468);
      const chain = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.26, 6), frameMat);
      chain.position.set(0.28, 0.31, 0.43);
      chain.rotation.z = 0.25;
      this.glassesGroup.add(rim, lens, chain);
      return;
    }

    const isSquare = glassesStyle === 2;
    const isHeart = glassesStyle === 5;
    for (const side of [-1, 1]) {
      const x = side * 0.165;
      if (isSquare) {
        const rim = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.19, 0.025), frameMat);
        rim.position.set(x, 0.43, 0.455);
        const lens = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.15, 0.03), lensMat);
        lens.position.set(x, 0.43, 0.456);
        this.glassesGroup.add(rim, lens);
      } else {
        const color = isHeart ? makeStd('#D44862', 0.4, 0.2) : frameMat;
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.118, 0.016, 8, 20), color);
        rim.position.set(x, 0.43, 0.46);
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.11, 18), lensMat);
        lens.position.set(x, 0.43, 0.458);
        this.glassesGroup.add(rim, lens);
      }
      // Side temple arm
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.022, 0.32), frameMat);
      arm.position.set(side * 0.285, 0.44, 0.32);
      arm.rotation.y = side * -0.45;
      this.glassesGroup.add(arm);
    }
    const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.02, 0.02), frameMat);
    bridge.position.set(0, 0.435, 0.472);
    this.glassesGroup.add(bridge);
  }

  private buildHair(): void {
    const { hairStyle, hairColor, hatStyle } = this.config;
    if (hairStyle === 15) return; // Bald

    const hairMat = makeStd(hairColor, 0.8);
    // Slightly flatten top cap when wearing a covering hat
    const coveredByHat = [1, 2, 3, 6, 7, 9, 11, 12, 13, 15, 18].includes(hatStyle);

    // Base hair dome wrapping back & sides (tucked cleanly inside covering hats)
    const domeScaleY = coveredByHat ? 0.66 : 0.96;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(
        coveredByHat ? 0.472 : 0.495,
        24,
        18,
        0,
        Math.PI * 2,
        0,
        coveredByHat ? Math.PI * 0.54 : Math.PI * 0.62
      ),
      hairMat
    );
    dome.position.set(0, coveredByHat ? 0.36 : 0.43, coveredByHat ? -0.02 : -0.04);
    dome.scale.set(coveredByHat ? 0.99 : 1.04, domeScaleY, coveredByHat ? 0.95 : 1.0);
    this.hairGroup.add(dome);

    // Cute sideburn wisps framing chibi cheeks
    if (hairStyle !== 0) {
      for (const side of [-1, 1]) {
        const wisp = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.2, 6, 10), hairMat);
        wisp.position.set(side * 0.42, 0.34, 0.16);
        wisp.rotation.z = side * -0.15;
        this.hairGroup.add(wisp);
      }
    }

    // Front bangs (unless bald or buzzcut) — tucked below brim when covered by hat
    if (hairStyle !== 0 && hairStyle !== 13) {
      for (const bx of [-0.22, -0.08, 0.08, 0.22]) {
        const bang = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 8), hairMat);
        if (coveredByHat) {
          bang.position.set(bx, 0.585 - Math.abs(bx) * 0.14, 0.33);
          bang.scale.set(0.95, 0.52, 0.55);
        } else {
          bang.position.set(bx, 0.71 - Math.abs(bx) * 0.18, 0.36);
          bang.scale.set(1.05, 0.75, 0.7);
        }
        this.hairGroup.add(bang);
      }
    }

    // Distinctive silhouette extras per hair style
    switch (hairStyle) {
      case 1: // Dağınık Kısa
        if (!coveredByHat) {
          for (let i = 0; i < 4; i++) {
            const tuft = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.22, 8), hairMat);
            tuft.position.set((i - 1.5) * 0.15, 0.88, 0.06 - (i % 2) * 0.14);
            tuft.rotation.z = (i - 1.5) * -0.25;
            this.hairGroup.add(tuft);
          }
        }
        break;
      case 2: // Klasik Yandan
        if (!coveredByHat) {
          const sweep = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 10), hairMat);
          sweep.position.set(0.14, 0.84, 0.2);
          sweep.scale.set(1.4, 0.55, 0.9);
          sweep.rotation.z = -0.25;
          this.hairGroup.add(sweep);
        }
        break;
      case 3: // Kıvırcık Bulut
      case 12: { // Afro Hacimli
        const baseRadius = hairStyle === 12 ? 0.26 : 0.17;
        const radius = coveredByHat ? baseRadius * 0.68 : baseRadius;
        const count = hairStyle === 12 ? 12 : 9;
        for (let i = 0; i < count; i++) {
          const ang = (i / count) * Math.PI * 2;
          const puff = new THREE.Mesh(new THREE.SphereGeometry(radius, 12, 10), hairMat);
          const puffY = coveredByHat ? 0.46 + (i % 2) * 0.06 : 0.62 + (i % 2) * 0.14;
          puff.position.set(Math.cos(ang) * 0.36, puffY, Math.sin(ang) * 0.32 - 0.05);
          this.hairGroup.add(puff);
        }
        break;
      }
      case 4: // Omuzda Küt
      case 9: { // Kâküllü Bob
        for (const side of [-1, 1]) {
          const sideHair = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.44, 0.34), hairMat);
          sideHair.position.set(side * 0.42, 0.25, -0.02);
          this.hairGroup.add(sideHair);
        }
        const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.42, 0.22), hairMat);
        backHair.position.set(0, 0.26, -0.34);
        this.hairGroup.add(backHair);
        break;
      }
      case 5: // Uzun Dalgalı
      case 14: { // Kışlık Dalga
        const backWave = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.44, 0.72, 16), hairMat);
        backWave.position.set(0, 0.12, -0.26);
        backWave.scale.set(1.05, 1, 0.58);
        this.hairGroup.add(backWave);
        break;
      }
      case 6: { // At Kuyruğu
        const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.14, 0.38, 8, 12), hairMat);
        tail.position.set(0, 0.35, -0.52);
        tail.rotation.x = 0.45;
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.028, 8, 14), makeStd(this.config.topAccent, 0.6));
        band.position.set(0, 0.52, -0.45);
        this.hairGroup.add(tail, band);
        break;
      }
      case 7: // Çift Topuz
        if (!coveredByHat) {
          for (const side of [-1, 1]) {
            const bun = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 12), hairMat);
            bun.position.set(side * 0.42, 0.86, -0.06);
            this.hairGroup.add(bun);
          }
        }
        break;
      case 8: // Yüksek Topuz
        if (!coveredByHat) {
          const bun = new THREE.Mesh(new THREE.SphereGeometry(0.22, 14, 12), hairMat);
          bun.position.set(0, 0.96, -0.14);
          this.hairGroup.add(bun);
        }
        break;
      case 10: // Süper Dikenli
        if (!coveredByHat) {
          for (let i = 0; i < 6; i++) {
            const spike = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.32, 7), hairMat);
            const ang = (i / 6) * Math.PI * 2;
            spike.position.set(Math.cos(ang) * 0.2, 0.88, Math.sin(ang) * 0.18 - 0.02);
            spike.rotation.z = -Math.cos(ang) * 0.45;
            spike.rotation.x = Math.sin(ang) * 0.45;
            this.hairGroup.add(spike);
          }
        }
        break;
      case 11: { // Örgülü İkili
        for (const side of [-1, 1]) {
          for (let k = 0; k < 4; k++) {
            const bead = new THREE.Mesh(new THREE.SphereGeometry(0.085 - k * 0.008, 10, 8), hairMat);
            bead.position.set(side * 0.46, 0.34 - k * 0.12, 0.02);
            this.hairGroup.add(bead);
          }
          const tie = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 6, 12), makeStd(this.config.topAccent, 0.6));
          tie.rotation.x = Math.PI / 2;
          tie.position.set(side * 0.46, -0.05, 0.02);
          this.hairGroup.add(tie);
        }
        break;
      }
      case 13: // Geriye Taranmış
        if (!coveredByHat) {
          const back = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), hairMat);
          back.position.set(0, 0.78, -0.18);
          back.scale.set(1.2, 0.55, 1.0);
          this.hairGroup.add(back);
        }
        break;
    }
  }

  private buildHat(): void {
    const hatStyle = Math.max(0, Math.min(23, Math.floor(this.config.hatStyle || 0)));
    const { hatColor, topAccent } = this.config;
    if (hatStyle === 0) return;

    const hatMat = makeStd(hatColor, 0.8);
    const whiteFur = makeStd('#F4EFE6', 0.96);
    const goldMat = makeStd('#D4A259', 0.26, 0.88);
    const accentMat = makeStd(topAccent || '#D4A259', 0.72);
    const darkMat = makeStd('#23272D', 0.72);

    switch (hatStyle) {
      case 1: // Klasik Bere
      case 11: // Ponponlu Bere
      case 12: { // Kar Gözlüklü Bere
        // Snug knit dome sitting cleanly from forehead hairline (y ≈ 0.61) over crown (y ≈ 0.935)
        const beanie = new THREE.Mesh(
          new THREE.SphereGeometry(0.518, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.40),
          hatMat
        );
        beanie.position.set(0, 0.44, -0.01);
        beanie.scale.set(1.055, 0.97, 1.01);
        beanie.castShadow = true;
        this.hatGroup.add(beanie);

        const brim = new THREE.Mesh(new THREE.TorusGeometry(0.468, 0.068, 12, 26), hatMat);
        brim.rotation.x = Math.PI / 2;
        brim.position.set(0, 0.62, -0.01);
        brim.scale.set(1.055, 1.0, 1);
        this.hatGroup.add(brim);

        if (hatStyle === 11 || hatStyle === 12) {
          const pom = new THREE.Mesh(new THREE.SphereGeometry(0.108, 14, 12), hatStyle === 11 ? whiteFur : accentMat);
          pom.position.set(0, 0.965, -0.02);
          this.hatGroup.add(pom);
        }
        if (hatStyle === 12) {
          const goggleFrame = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.13, 0.1), darkMat);
          goggleFrame.position.set(0, 0.695, 0.44);
          goggleFrame.rotation.x = -0.18;
          const goggleLens = new THREE.Mesh(
            new THREE.BoxGeometry(0.42, 0.092, 0.11),
            makeStd('#E07A5F', 0.12, 0.55)
          );
          goggleLens.position.set(0, 0.695, 0.45);
          goggleLens.rotation.x = -0.18;
          this.hatGroup.add(goggleFrame, goggleLens);
        }
        break;
      }
      case 2: { // Noel Şapkası
        const redMat = makeStd('#C24136', 0.85);
        const cap = new THREE.Mesh(
          new THREE.SphereGeometry(0.512, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.39),
          redMat
        );
        cap.position.set(0, 0.45, -0.01);
        cap.scale.set(1.055, 0.96, 1.01);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.468, 0.08, 12, 26), whiteFur);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(0, 0.625, -0.01);
        rim.scale.set(1.055, 1.0, 1);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.36, 0.56, 20), redMat);
        cone.position.set(0.08, 0.98, -0.04);
        cone.rotation.z = -0.38;
        cone.rotation.x = -0.16;
        const pom = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 12), whiteFur);
        pom.position.set(0.19, 1.24, -0.09);
        this.hatGroup.add(cap, rim, cone, pom);
        break;
      }
      case 3: { // Kasket
        const crown = new THREE.Mesh(
          new THREE.SphereGeometry(0.516, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.40),
          hatMat
        );
        crown.position.set(0, 0.45, -0.01);
        crown.scale.set(1.055, 0.97, 1.015);
        const topBtn = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), accentMat);
        topBtn.scale.set(1.0, 0.55, 1.0);
        topBtn.position.set(0, 0.945, -0.01);
        const bill = new THREE.Mesh(
          new THREE.CylinderGeometry(0.37, 0.40, 0.032, 20, 1, false, -Math.PI * 0.5, Math.PI),
          hatMat
        );
        bill.position.set(0, 0.625, 0.32);
        bill.rotation.x = 0.12;
        bill.scale.set(1.14, 1, 0.86);
        this.hatGroup.add(crown, topBtn, bill);
        break;
      }
      case 4: { // Altın Taç
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.31, 0.275, 0.15, 18, 1, true), goldMat);
        band.position.set(0, 0.85, 0);
        band.material.side = THREE.DoubleSide;
        const rimBottom = new THREE.Mesh(new THREE.TorusGeometry(0.275, 0.018, 8, 22), goldMat);
        rimBottom.rotation.x = Math.PI / 2;
        rimBottom.position.set(0, 0.778, 0);
        this.hatGroup.add(band, rimBottom);
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const pt = new THREE.Mesh(new THREE.ConeGeometry(0.068, 0.16, 6), goldMat);
          pt.position.set(Math.cos(ang) * 0.295, 0.99, Math.sin(ang) * 0.295);
          const gem = new THREE.Mesh(
            new THREE.SphereGeometry(0.03, 8, 8),
            makeStd(i % 2 === 0 ? '#C24136' : '#2D5447', 0.2, 0.2)
          );
          gem.position.set(Math.cos(ang) * 0.31, 0.85, Math.sin(ang) * 0.31);
          this.hatGroup.add(pt, gem);
        }
        break;
      }
      case 5: { // Kışlık Kulaklık / Earmuffs
        const arch = new THREE.Mesh(new THREE.TorusGeometry(0.51, 0.036, 10, 24, Math.PI), darkMat);
        arch.position.set(0, 0.43, 0);
        arch.scale.set(1.03, 0.94, 1);
        this.hatGroup.add(arch);
        for (const side of [-1, 1]) {
          const muff = new THREE.Mesh(new THREE.SphereGeometry(0.155, 16, 12), hatMat);
          muff.scale.set(0.58, 1.0, 1.0);
          muff.position.set(side * 0.52, 0.41, 0.02);
          this.hatGroup.add(muff);
        }
        break;
      }
      case 6: { // Sarı Baret
        const yellow = makeStd('#E8B931', 0.34, 0.1);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.505, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.4),
          yellow
        );
        dome.position.set(0, 0.46, -0.01);
        dome.scale.set(1.04, 0.98, 1.0);
        const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.505, 0.044, 8, 20, Math.PI * 0.68), yellow);
        ridge.rotation.y = Math.PI / 2;
        ridge.rotation.z = Math.PI * 0.16;
        ridge.position.set(0, 0.47, -0.01);
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.52, 0.545, 0.034, 24), yellow);
        brim.position.set(0, 0.625, 0.025);
        brim.scale.set(1.03, 1, 1.06);
        this.hatGroup.add(dome, ridge, brim);
        break;
      }
      case 7: { // Fötr Şapka
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.66, 0.04, 24), hatMat);
        brim.position.set(0, 0.645, 0);
        brim.scale.set(1.04, 1, 1.08);
        const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.37, 0.445, 0.31, 22), hatMat);
        crown.position.set(0, 0.805, 0);
        crown.scale.set(1.04, 1, 1.01);
        const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.435, 0.445, 0.065, 22), accentMat);
        ribbon.position.set(0, 0.685, 0);
        ribbon.scale.set(1.04, 1, 1.01);
        this.hatGroup.add(brim, crown, ribbon);
        break;
      }
      case 8: { // Bandana
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.445, 0.052, 10, 26), hatMat);
        band.rotation.x = Math.PI / 2;
        band.position.set(0, 0.62, -0.01);
        band.scale.set(1.04, 0.97, 1);
        const knot = new THREE.Mesh(new THREE.SphereGeometry(0.072, 10, 8), hatMat);
        knot.position.set(0, 0.62, -0.46);
        for (const side of [-1, 1]) {
          const tail = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.16, 0.02), hatMat);
          tail.position.set(side * 0.055, 0.54, -0.48);
          tail.rotation.z = side * 0.35;
          tail.rotation.x = 0.25;
          this.hatGroup.add(tail);
        }
        this.hatGroup.add(band, knot);
        break;
      }
      case 9: { // Penguen Bere
        const penguinBlack = makeStd('#222A36', 0.82);
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.505, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.39),
          penguinBlack
        );
        dome.position.set(0, 0.44, -0.01);
        dome.scale.set(1.04, 0.96, 0.99);
        const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.455, 0.055, 10, 26), penguinBlack);
        cuff.rotation.x = Math.PI / 2;
        cuff.position.set(0, 0.62, -0.01);
        cuff.scale.set(1.04, 0.98, 1);
        const beak = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.135, 10), makeStd('#E08A3A', 0.55));
        beak.rotation.x = Math.PI / 2;
        beak.position.set(0, 0.72, 0.46);
        this.hatGroup.add(dome, cuff, beak);
        for (const side of [-1, 1]) {
          const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.062, 10, 8), whiteFur);
          eyeW.position.set(side * 0.145, 0.77, 0.425);
          const eyeB = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 8), darkMat);
          eyeB.position.set(side * 0.145, 0.77, 0.468);
          this.hatGroup.add(eyeW, eyeB);
        }
        break;
      }
      case 10: { // Geyik Boynuzu
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.49, 0.034, 8, 22, Math.PI), makeStd('#5C3A28', 0.8));
        band.position.set(0, 0.45, 0);
        band.scale.set(1.02, 0.92, 1);
        this.hatGroup.add(band);
        const antlerMat = makeStd('#6B4423', 0.84);
        for (const side of [-1, 1]) {
          const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.042, 0.4, 8), antlerMat);
          stem.position.set(side * 0.29, 0.96, 0);
          stem.rotation.z = side * -0.42;
          const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.21, 8), antlerMat);
          branch.position.set(side * 0.39, 1.04, 0.04);
          branch.rotation.z = side * 0.45;
          this.hatGroup.add(stem, branch);
        }
        break;
      }
      case 13: { // Kulaklı Kalpak
        const base = new THREE.Mesh(new THREE.CylinderGeometry(0.48, 0.5, 0.26, 22), hatMat);
        base.position.set(0, 0.75, -0.01);
        base.scale.set(1.04, 1, 0.99);
        const crownCap = new THREE.Mesh(
          new THREE.SphereGeometry(0.48, 22, 12, 0, Math.PI * 2, 0, Math.PI * 0.32),
          hatMat
        );
        crownCap.position.set(0, 0.65, -0.01);
        crownCap.scale.set(1.04, 0.62, 0.99);
        const frontFur = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.22, 8, 12), whiteFur);
        frontFur.rotation.z = Math.PI / 2;
        frontFur.scale.set(1.0, 1.0, 0.55);
        frontFur.position.set(0, 0.74, 0.45);
        this.hatGroup.add(base, crownCap, frontFur);
        for (const side of [-1, 1]) {
          const flap = new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.2, 8, 12), whiteFur);
          flap.scale.set(0.65, 1.0, 1.25);
          flap.position.set(side * 0.505, 0.48, 0.01);
          flap.rotation.z = side * -0.08;
          this.hatGroup.add(flap);
        }
        break;
      }
      case 14: { // Yılbaşı Çanı Tacı
        const band = new THREE.Mesh(new THREE.TorusGeometry(0.495, 0.032, 8, 22, Math.PI), makeStd('#C24136', 0.6));
        band.position.set(0, 0.45, 0);
        band.scale.set(1.02, 0.92, 1);
        this.hatGroup.add(band);
        for (const side of [-1, 1]) {
          const bell = new THREE.Mesh(new THREE.ConeGeometry(0.072, 0.12, 12), goldMat);
          bell.position.set(side * 0.25, 0.92, 0.05);
          bell.rotation.z = side * -0.28;
          const ball = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), goldMat);
          ball.position.set(side * 0.26, 0.85, 0.05);
          this.hatGroup.add(bell, ball);
        }
        break;
      }
      case 15: { // Silindir Şapka
        const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.64, 0.042, 24), darkMat);
        brim.position.set(0, 0.65, 0);
        brim.scale.set(1.03, 1, 1.0);
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.455, 0.43, 0.46, 22), darkMat);
        top.position.set(0, 0.89, 0);
        top.scale.set(1.03, 1, 0.99);
        const ribbon = new THREE.Mesh(new THREE.CylinderGeometry(0.442, 0.435, 0.078, 22), makeStd('#C24136', 0.5));
        ribbon.position.set(0, 0.705, 0);
        ribbon.scale.set(1.03, 1, 0.99);
        this.hatGroup.add(brim, top, ribbon);
        break;
      }
      case 16: { // Sahanda Yumurta (Fried egg sizzling on head!)
        const eggWhiteMat = makeStd('#FAF5EA', 0.42, 0.02);
        const crispyRimMat = makeStd('#D4A259', 0.78, 0.04);
        const yolkMat = makeStd('#F4A51C', 0.16, 0.08, { emissive: '#D48010', emissiveIntensity: 0.12 });
        const pepperMat = makeStd('#23201E', 0.9);
        const herbMat = makeStd('#2D5447', 0.85);

        const whiteBlobs: [number, number, number, number, number][] = [
          [0, 0.885, 0, 0.3, 0.055],
          [-0.17, 0.86, 0.11, 0.17, 0.045],
          [0.19, 0.855, -0.09, 0.18, 0.045],
          [-0.13, 0.855, -0.15, 0.16, 0.042],
          [0.15, 0.86, 0.16, 0.15, 0.042],
        ];
        for (const [bx, by, bz, r, sy] of whiteBlobs) {
          const blob = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), eggWhiteMat);
          blob.scale.set(1.0, sy / r, 1.0);
          blob.position.set(bx, by, bz);
          this.hatGroup.add(blob);
        }

        // Subtle golden crispy fried edge
        const crispyEdge = new THREE.Mesh(new THREE.TorusGeometry(0.285, 0.016, 6, 22), crispyRimMat);
        crispyEdge.rotation.x = Math.PI / 2;
        crispyEdge.position.set(0.01, 0.875, 0.01);
        crispyEdge.scale.set(1.06, 0.96, 1);
        this.hatGroup.add(crispyEdge);

        // Plump sunny-side-up yolk + glossy specular highlight
        const yolk = new THREE.Mesh(new THREE.SphereGeometry(0.145, 18, 14), yolkMat);
        yolk.scale.set(1.0, 0.56, 1.0);
        yolk.position.set(0.03, 0.93, 0.02);
        const shine = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), makeStd('#FFFDF7', 0.1));
        shine.scale.set(1.2, 0.45, 0.8);
        shine.position.set(-0.015, 1.005, 0.07);
        this.hatGroup.add(yolk, shine);

        // Black pepper & parsley flecks
        const specks: [number, number, number, boolean][] = [
          [-0.14, 0.908, 0.08, false],
          [0.18, 0.902, -0.04, true],
          [-0.08, 0.906, -0.14, false],
          [0.12, 0.905, 0.14, true],
        ];
        for (const [sx, sy, sz, isHerb] of specks) {
          const sp = new THREE.Mesh(
            new THREE.BoxGeometry(0.022, 0.01, 0.022),
            isHerb ? herbMat : pepperMat
          );
          sp.position.set(sx, sy, sz);
          sp.rotation.y = sx * 4;
          this.hatGroup.add(sp);
        }
        break;
      }
      case 17: { // Tuvalet Kağıdı (Toilet paper roll with fluttering paper tail!)
        const paperMat = makeStd('#F4EFE6', 0.92, 0.01);
        const cardboardMat = makeStd('#B5895A', 0.88);
        const innerVoidMat = makeStd('#2B231D', 0.95);
        const perfMat = makeStd('#D8D0C2', 0.95);

        const rollGroup = new THREE.Group();
        rollGroup.position.set(0, 0.99, -0.01);
        rollGroup.rotation.z = -0.08;

        const roll = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.3, 24), paperMat);
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.305, 16), cardboardMat);
        const innerHole = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.31, 14), innerVoidMat);
        rollGroup.add(roll, tube, innerHole);

        // Subtle quilted paper rings
        for (const ry of [-0.07, 0.07]) {
          const ridge = new THREE.Mesh(new THREE.TorusGeometry(0.241, 0.008, 6, 22), perfMat);
          ridge.rotation.x = Math.PI / 2;
          ridge.position.y = ry;
          rollGroup.add(ridge);
        }

        // Fluttering perforated toilet paper tail draped cleanly outward past the side of the head!
        const tailPivot = new THREE.Group();
        tailPivot.position.set(0.24, 0.05, -0.04);
        const sheet1 = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.24, 0.22), paperMat);
        sheet1.position.set(0.12, -0.06, 0);
        sheet1.rotation.z = 0.82;
        const perfLine = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.012, 0.222), perfMat);
        perfLine.position.set(0.21, -0.14, 0);
        perfLine.rotation.z = 0.6;
        const sheet2 = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.22, 0.22), paperMat);
        sheet2.position.set(0.27, -0.25, 0);
        sheet2.rotation.z = 0.22;
        tailPivot.add(sheet1, perfLine, sheet2);
        rollGroup.add(tailPivot);

        this.hatGroup.add(rollGroup);
        this.wackyTpTailPivot = tailPivot;
        break;
      }
      case 18: { // Trafik Konisi (Orange-white safety cone!)
        const coneOrange = makeStd('#EC5D1A', 0.52, 0.06);
        const stripeWhite = makeStd('#F4EFE6', 0.32, 0.12, { emissive: '#FFF4DC', emissiveIntensity: 0.16 });
        const rubberBase = makeStd('#1C2128', 0.88, 0.05);

        const coneGroup = new THREE.Group();
        coneGroup.position.set(0, 0.79, 0);
        coneGroup.rotation.z = 0.06;
        coneGroup.rotation.x = -0.04;

        const base = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.055, 0.62), rubberBase);
        const baseTrim = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.022, 0.56), coneOrange);
        baseTrim.position.y = 0.038;
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.32, 0.62, 20), coneOrange);
        body.position.y = 0.35;
        const stripeLow = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.25, 0.11, 20), stripeWhite);
        stripeLow.position.y = 0.23;
        const stripeHigh = new THREE.Mesh(new THREE.CylinderGeometry(0.122, 0.165, 0.1, 20), stripeWhite);
        stripeHigh.position.y = 0.44;

        coneGroup.add(base, baseTrim, body, stripeLow, stripeHigh);
        this.hatGroup.add(coneGroup);
        break;
      }
      case 19: { // Kafada Filiz (Cute sprouting plant leaf!)
        const soilMat = makeStd('#5C3A28', 0.94);
        const stemMat = makeStd('#3E7E4F', 0.72);
        const leafMat = makeStd('#4CA867', 0.58);
        const leafDarkMat = makeStd('#2D5447', 0.68);

        const mound = new THREE.Mesh(new THREE.SphereGeometry(0.1, 12, 8), soilMat);
        mound.scale.set(1.2, 0.46, 1.2);
        mound.position.set(0, 0.875, 0);
        this.hatGroup.add(mound);

        const sproutPivot = new THREE.Group();
        sproutPivot.position.set(0, 0.875, 0);

        const stem1 = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.032, 0.18, 8), stemMat);
        stem1.position.set(0, 0.09, 0);
        stem1.rotation.z = 0.08;
        const stem2 = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.022, 0.15, 8), stemMat);
        stem2.position.set(-0.015, 0.22, 0);
        stem2.rotation.z = -0.14;
        sproutPivot.add(stem1, stem2);

        // Two plump stylized cartoon leaves fanning symmetrically
        for (const side of [-1, 1]) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.135, 14, 10), side < 0 ? leafMat : leafDarkMat);
          leaf.scale.set(1.38, 0.24, 0.76);
          leaf.position.set(side * 0.155, 0.305, 0);
          leaf.rotation.z = side * 0.38;
          leaf.rotation.y = side * -0.18;
          sproutPivot.add(leaf);
        }

        const dewBud = new THREE.Mesh(
          new THREE.SphereGeometry(0.03, 10, 8),
          makeStd('#D4A259', 0.22, 0.6, { emissive: '#D4A259', emissiveIntensity: 0.35 })
        );
        dewBud.position.set(0, 0.295, 0);
        sproutPivot.add(dewBud);

        this.hatGroup.add(sproutPivot);
        this.wackySproutPivot = sproutPivot;
        break;
      }
      case 20: { // Peynir Dilimi (Swiss cheese wedge with holes!)
        const cheeseMat = makeStd('#F2C14E', 0.64, 0.04);
        const rindMat = makeStd('#D4A259', 0.76, 0.05);
        const holeMat = makeStd('#B87B1E', 0.88, 0.02);

        const wedgeShape = new THREE.Shape();
        wedgeShape.moveTo(0, 0);
        wedgeShape.lineTo(0.48, 0.16);
        wedgeShape.lineTo(0.48, -0.16);
        wedgeShape.closePath();

        const wedgeGeo = new THREE.ExtrudeGeometry(wedgeShape, {
          depth: 0.24,
          bevelEnabled: true,
          bevelThickness: 0.018,
          bevelSize: 0.016,
          bevelSegments: 2,
        });
        wedgeGeo.center();

        const cheeseGroup = new THREE.Group();
        cheeseGroup.position.set(0, 0.96, 0.02);
        cheeseGroup.rotation.x = -Math.PI / 2;
        cheeseGroup.rotation.z = 0.42;
        cheeseGroup.rotation.y = -0.12;

        const wedge = new THREE.Mesh(wedgeGeo, cheeseMat);
        cheeseGroup.add(wedge);

        // Golden cheese rind along the back arc
        const rind = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.34, 0.26), rindMat);
        rind.position.set(0.245, 0, 0);
        cheeseGroup.add(rind);

        // Classic cartoon Swiss cheese holes on top & sides
        const holes: [number, number, number, number][] = [
          [0.04, 0.03, 0.125, 0.048],
          [0.14, -0.06, 0.125, 0.038],
          [-0.08, -0.01, 0.125, 0.03],
          [0.11, 0.11, 0.02, 0.042],
          [0.02, -0.08, -0.02, 0.036],
        ];
        for (const [hx, hy, hz, hr] of holes) {
          const hole = new THREE.Mesh(new THREE.SphereGeometry(hr, 10, 8), holeMat);
          hole.scale.set(1, 1, 0.48);
          hole.position.set(hx, hy, hz);
          cheeseGroup.add(hole);
        }

        this.hatGroup.add(cheeseGroup);
        break;
      }
      case 21: { // Mini UFO Anteni (Glowing alien saucer/antenna!)
        const saucerMetal = makeStd('#2C3542', 0.28, 0.82);
        const alienDomeMat = new THREE.MeshStandardMaterial({
          color: '#7CE8B5',
          transparent: true,
          opacity: 0.68,
          roughness: 0.12,
          metalness: 0.15,
          emissive: '#38B87C',
          emissiveIntensity: 0.45,
        });
        const orbMat = makeStd('#B6FFE0', 0.15, 0.1, { emissive: '#4CE09B', emissiveIntensity: 1.4 });
        this.wackyUfoOrbMat = orbMat;

        // Antenna mount anchored snugly on top of head
        const basePad = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 0.05, 14), darkMat);
        basePad.position.set(0, 0.875, 0);
        const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.22, 8), goldMat);
        mast.position.set(0, 0.985, 0);
        this.hatGroup.add(basePad, mast);

        // Hovering mini UFO saucer pivot!
        const ufoPivot = new THREE.Group();
        ufoPivot.position.set(0, 1.12, 0);

        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.34, 0.08, 22), saucerMetal);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 8, 24), goldMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.y = -0.02;
        const dome = new THREE.Mesh(
          new THREE.SphereGeometry(0.17, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
          alienDomeMat
        );
        dome.position.y = 0.03;
        const alienCore = new THREE.Mesh(new THREE.SphereGeometry(0.068, 12, 10), orbMat);
        alienCore.position.y = 0.09;

        ufoPivot.add(disc, rim, dome, alienCore);

        // 6 glowing UFO rim beacons
        for (let i = 0; i < 6; i++) {
          const ang = (i / 6) * Math.PI * 2;
          const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), orbMat);
          bulb.position.set(Math.cos(ang) * 0.31, -0.018, Math.sin(ang) * 0.31);
          ufoPivot.add(bulb);
        }

        // Translucent tractor beam cone shining onto head
        const beamMat = new THREE.MeshBasicMaterial({
          color: '#6CF2B8',
          transparent: true,
          opacity: 0.16,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const beam = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.28, 16, 1, true), beamMat);
        beam.position.y = -0.17;
        beam.userData.noShadow = true;
        ufoPivot.add(beam);

        this.hatGroup.add(ufoPivot);
        this.wackyUfoPivot = ufoPivot;
        break;
      }
      case 22: { // Muz Kabuğu (Peeled cartoon banana peel!)
        const peelYellow = makeStd('#F2C94C', 0.48, 0.04);
        const peelInner = makeStd('#FAF2D8', 0.78);
        const stemBrown = makeStd('#4A3123', 0.86);

        // Central banana crown seated snugly on head + brown stem tip
        const apex = new THREE.Mesh(new THREE.SphereGeometry(0.11, 14, 10), peelYellow);
        apex.scale.set(1.05, 0.82, 1.05);
        apex.position.set(0, 0.91, 0);
        const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.04, 0.12, 10), stemBrown);
        stem.position.set(0.02, 1.01, -0.01);
        stem.rotation.z = -0.22;
        this.hatGroup.add(apex, stem);

        // 4 curved drooping banana peel petals draping flat over the rounded head
        for (let i = 0; i < 4; i++) {
          const ang = (i / 4) * Math.PI * 2 + Math.PI * 0.25;
          const petalGroup = new THREE.Group();
          petalGroup.position.set(0, 0.905, 0);
          petalGroup.rotation.y = ang;

          const upper = new THREE.Mesh(new THREE.BoxGeometry(0.032, 0.3, 0.14), peelYellow);
          upper.position.set(0.17, -0.055, 0);
          upper.rotation.z = 1.08;
          const inner = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.27, 0.12), peelInner);
          inner.position.set(0.16, -0.072, 0);
          inner.rotation.z = 1.08;
          const tip = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.2, 6), peelYellow);
          tip.scale.set(0.38, 1.0, 1.0);
          tip.position.set(0.355, -0.175, 0);
          tip.rotation.z = 2.05;
          const tipSpot = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), stemBrown);
          tipSpot.position.set(0.43, -0.215, 0);

          petalGroup.add(upper, inner, tip, tipSpot);
          this.hatGroup.add(petalGroup);
        }
        break;
      }
      case 23: { // Peynirli Tost / Döner Külahı (Wacky winter snack hat!)
        const paperWrap = makeStd('#F4EFE6', 0.88);
        const stripeRed = makeStd('#C24136', 0.72);
        const toastGold = makeStd('#D4A259', 0.74);
        const donerMeat = makeStd('#7C4326', 0.78);
        const meltyCheese = makeStd('#F2C14E', 0.36, 0.05);
        const lettuceGreen = makeStd('#2D5447', 0.74);

        const snackGroup = new THREE.Group();
        snackGroup.position.set(0.02, 0.94, 0.02);
        snackGroup.rotation.z = -0.18;
        snackGroup.rotation.x = 0.06;

        // Street-food paper cone wrapper
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.24, 0.44, 18), paperWrap);
        cone.rotation.x = Math.PI;
        cone.position.y = 0.06;
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.195, 0.165, 0.07, 18), stripeRed);
        band.position.y = 0.11;
        const goldBand = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.155, 0.026, 18), goldMat);
        goldBand.position.y = 0.065;
        snackGroup.add(cone, band, goldBand);

        // Toasted golden bread/lavash slices + savory döner & melty cheese stuffing
        const toastL = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.055), toastGold);
        toastL.position.set(-0.04, 0.28, 0.08);
        toastL.rotation.x = 0.22;
        const toastR = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.055), toastGold);
        toastR.position.set(0.04, 0.28, -0.08);
        toastR.rotation.x = -0.22;
        const meatMound = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), donerMeat);
        meatMound.scale.set(1.1, 0.78, 0.9);
        meatMound.position.set(0, 0.3, 0);
        snackGroup.add(toastL, toastR, meatMound);

        // Dripping melty kaşar cheese corners
        for (const sx of [-0.13, 0.12]) {
          const cheeseSlice = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.08, 0.14), meltyCheese);
          cheeseSlice.position.set(sx, 0.26, sx * 0.35);
          cheeseSlice.rotation.z = sx * -1.4;
          snackGroup.add(cheeseSlice);
        }

        // Crisp lettuce & tomato slices peeking out the top
        for (const lx of [-0.14, 0, 0.14]) {
          const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.068, 10, 8), lettuceGreen);
          leaf.scale.set(1.1, 0.45, 0.9);
          leaf.position.set(lx, 0.36, 0.04);
          snackGroup.add(leaf);
        }
        const tomato = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.068, 0.028, 14), stripeRed);
        tomato.rotation.x = Math.PI * 0.38;
        tomato.position.set(0.06, 0.39, 0.06);
        snackGroup.add(tomato);

        this.hatGroup.add(snackGroup);
        break;
      }
    }
  }

  private redrawFace(blinking: boolean, mouthOpen: boolean, happy: boolean): void {
    const ctx = this.faceCanvas.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.faceCanvas.width, this.faceCanvas.height);
    ctx.setTransform(0.5, 0, 0, 0.5, 0, 0);

    const { eyeStyle, eyeColor, eyebrowStyle, beardStyle, blush } = this.config;

    // Soft warm cheek shading (always a whisper of vinyl-figure warmth, richer when blush is enabled)
    for (const cx of [144, 368]) {
      const outerGrad = ctx.createRadialGradient(cx, 310, 8, cx, 312, 74);
      outerGrad.addColorStop(0, blush ? 'rgba(226, 114, 104, 0.52)' : 'rgba(218, 126, 98, 0.20)');
      outerGrad.addColorStop(0.58, blush ? 'rgba(232, 134, 120, 0.26)' : 'rgba(218, 138, 110, 0.08)');
      outerGrad.addColorStop(1, 'rgba(232, 134, 120, 0)');
      ctx.fillStyle = outerGrad;
      ctx.beginPath();
      ctx.ellipse(cx, 312, 72, 46, 0, 0, Math.PI * 2);
      ctx.fill();

      if (blush) {
        // Inner warm rosy core + delicate porcelain sheen fleck
        const coreGrad = ctx.createRadialGradient(cx, 308, 2, cx, 308, 34);
        coreGrad.addColorStop(0, 'rgba(218, 92, 92, 0.42)');
        coreGrad.addColorStop(1, 'rgba(218, 92, 92, 0)');
        ctx.fillStyle = coreGrad;
        ctx.beginPath();
        ctx.ellipse(cx, 308, 36, 22, 0, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = 'rgba(255, 244, 232, 0.34)';
        ctx.beginPath();
        ctx.ellipse(cx + (cx < 256 ? -12 : 12), 299, 10, 5, cx < 256 ? -0.25 : 0.25, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Subtle warm under-nose shadow + gentle nose bridge highlight for collectible figurine depth
    const noseShadow = ctx.createRadialGradient(256, 306, 2, 256, 306, 26);
    noseShadow.addColorStop(0, 'rgba(138, 72, 54, 0.22)');
    noseShadow.addColorStop(1, 'rgba(138, 72, 54, 0)');
    ctx.fillStyle = noseShadow;
    ctx.beginPath();
    ctx.ellipse(256, 306, 24, 14, 0, 0, Math.PI * 2);
    ctx.fill();

    const noseGlow = ctx.createRadialGradient(256, 286, 1, 256, 286, 22);
    noseGlow.addColorStop(0, 'rgba(255, 246, 235, 0.46)');
    noseGlow.addColorStop(0.55, 'rgba(255, 238, 220, 0.16)');
    noseGlow.addColorStop(1, 'rgba(255, 238, 220, 0)');
    ctx.fillStyle = noseGlow;
    ctx.beginPath();
    ctx.ellipse(256, 286, 20, 12, 0, 0, Math.PI * 2);
    ctx.fill();

    // Stubble texture if beardStyle === 1
    if (beardStyle === 1) {
      ctx.fillStyle = 'rgba(42, 32, 26, 0.20)';
      for (let i = 0; i < 65; i++) {
        const ang = (i / 65) * Math.PI;
        const rx = 256 + Math.cos(ang) * (100 + (i % 5) * 8);
        const ry = 355 + Math.sin(ang) * (62 + (i % 3) * 10);
        ctx.beginPath();
        ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Softer crafted eyebrows (subtle feathered under-stroke + softly tapered brow arc)
    if (eyebrowStyle !== 5) {
      const browBaseW = eyebrowStyle === 1 ? 17 : eyebrowStyle === 2 ? 7.5 : 12;
      const yBase = eyebrowStyle === 3 ? 132 : 154;
      const traceBrow = (ex: number, side: number): void => {
        ctx.beginPath();
        if (eyebrowStyle === 4) {
          ctx.moveTo(ex - side * 42, yBase + 15);
          ctx.quadraticCurveTo(ex, yBase + 1, ex + side * 40, yBase - 11);
        } else if (eyebrowStyle === 3) {
          ctx.arc(ex, yBase + 22, 42, Math.PI * 1.18, Math.PI * 1.82);
        } else {
          ctx.moveTo(ex - 42, yBase + 5);
          ctx.quadraticCurveTo(ex, yBase - 17, ex + 42, yBase + 5);
        }
      };

      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const side of [-1, 1]) {
        const ex = 256 + side * 98;
        // Soft feathered warm shadow halo beneath the brow
        ctx.save();
        ctx.globalAlpha = 0.26;
        ctx.strokeStyle = darkenColor(this.config.hairColor, 0.78);
        ctx.lineWidth = browBaseW + 6;
        traceBrow(ex, side);
        ctx.stroke();

        // Main softly opaque brow stroke
        ctx.globalAlpha = 0.84;
        ctx.strokeStyle = this.config.hairColor;
        ctx.lineWidth = browBaseW;
        traceBrow(ex, side);
        ctx.stroke();

        // Delicate upper warm edge highlight
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = '#F4EFE6';
        ctx.lineWidth = Math.max(2, browBaseW * 0.28);
        traceBrow(ex, side);
        ctx.stroke();
        ctx.restore();
      }
    }

    // Eyes with glossy dual specular catchlights & subtle iris depth
    const drawEye = (cx: number, cy: number, side: number): void => {
      if (blinking || eyeStyle === 1 || (eyeStyle === 4 && side === 1)) {
        // Cute curved happy closed eye arc with soft brow-side lash taper
        ctx.save();
        ctx.globalAlpha = 0.2;
        ctx.strokeStyle = '#4A2B24';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.arc(cx, cy + 16, 40, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = '#241B18';
        ctx.lineWidth = 13;
        ctx.beginPath();
        ctx.arc(cx, cy + 16, 40, Math.PI * 1.18, Math.PI * 1.82);
        ctx.stroke();
        ctx.restore();
        return;
      }

      if (eyeStyle === 7) {
        // Cute minimalist dot eyes with glossy dual catchlights
        ctx.fillStyle = '#241B18';
        ctx.beginPath();
        ctx.ellipse(cx, cy, 22, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.arc(cx - 7, cy - 9, 8.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 250, 240, 0.82)';
        ctx.beginPath();
        ctx.arc(cx + 7, cy + 8, 3.8, 0, Math.PI * 2);
        ctx.fill();
        return;
      }

      const rX = eyeStyle === 2 ? 48 : 40;
      const rY = eyeStyle === 2 ? 58 : eyeStyle === 3 ? 34 : eyeStyle === 6 ? 38 : 48;

      // Soft warm socket halo around eye
      const socketGrad = ctx.createRadialGradient(cx, cy + 2, rX * 0.65, cx, cy + 2, rX + 14);
      socketGrad.addColorStop(0, 'rgba(120, 72, 58, 0)');
      socketGrad.addColorStop(0.75, 'rgba(120, 72, 58, 0.14)');
      socketGrad.addColorStop(1, 'rgba(120, 72, 58, 0)');
      ctx.fillStyle = socketGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy + 2, rX + 14, rY + 12, 0, 0, Math.PI * 2);
      ctx.fill();

      // Sclera with delicate upper lid tint
      const scleraGrad = ctx.createLinearGradient(cx, cy - rY, cx, cy + rY);
      scleraGrad.addColorStop(0, '#E8E3DC');
      scleraGrad.addColorStop(0.28, '#FFFDF9');
      scleraGrad.addColorStop(1, '#F6F1EA');
      ctx.fillStyle = scleraGrad;
      ctx.beginPath();
      ctx.ellipse(cx, cy, rX, rY, 0, 0, Math.PI * 2);
      ctx.fill();

      // Iris with rich vertical gradient (deep shaded upper rim -> luminous lower crescent)
      const irisRX = rX * 0.74;
      const irisRY = rY * 0.78;
      const irisY = cy + 4;
      const irisGrad = ctx.createLinearGradient(cx, irisY - irisRY, cx, irisY + irisRY);
      irisGrad.addColorStop(0, darkenColor(eyeColor, 0.56));
      irisGrad.addColorStop(0.5, eyeColor);
      irisGrad.addColorStop(1, new THREE.Color(eyeColor).lerp(new THREE.Color('#F4EFE6'), 0.34).getStyle());
      ctx.fillStyle = irisGrad;
      ctx.beginPath();
      ctx.ellipse(cx, irisY, irisRX, irisRY, 0, 0, Math.PI * 2);
      ctx.fill();

      // Soft dark limbal ring framing the iris
      ctx.strokeStyle = darkenColor(eyeColor, 0.42);
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.ellipse(cx, irisY, irisRX - 1, irisRY - 1, 0, 0, Math.PI * 2);
      ctx.stroke();

      // Lower translucent bounce crescent glow inside the iris
      const bounceGrad = ctx.createRadialGradient(cx, irisY + irisRY * 0.48, 2, cx, irisY + irisRY * 0.45, irisRX * 0.7);
      bounceGrad.addColorStop(0, 'rgba(255, 245, 224, 0.52)');
      bounceGrad.addColorStop(1, 'rgba(255, 245, 224, 0)');
      ctx.fillStyle = bounceGrad;
      ctx.beginPath();
      ctx.ellipse(cx, irisY + irisRY * 0.38, irisRX * 0.62, irisRY * 0.34, 0, 0, Math.PI * 2);
      ctx.fill();

      // Deep glossy pupil
      ctx.fillStyle = '#141318';
      ctx.beginPath();
      ctx.ellipse(cx, irisY + 1, rX * 0.41, rY * 0.45, 0, 0, Math.PI * 2);
      ctx.fill();

      // Dual specular glossy chibi catchlights
      if (eyeStyle === 5) {
        // Primary star sparkle
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        for (let i = 0; i < 8; i++) {
          const ang = (i / 8) * Math.PI * 2;
          const rr = i % 2 === 0 ? 18 : 7;
          const px = cx + Math.cos(ang) * rr;
          const py = cy + Math.sin(ang) * rr;
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
        // Secondary warm lower glint
        ctx.fillStyle = 'rgba(255, 246, 226, 0.88)';
        ctx.beginPath();
        ctx.arc(cx + 12, cy + 15, 5.5, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // Primary crisp oval top-left specular window highlight
        ctx.fillStyle = '#FFFFFF';
        ctx.beginPath();
        ctx.ellipse(cx - 12, cy - 13, 13.5, 11.5, -0.35, 0, Math.PI * 2);
        ctx.fill();
        // Secondary glossy rim-bounce highlight (lower right)
        ctx.fillStyle = 'rgba(255, 248, 236, 0.92)';
        ctx.beginPath();
        ctx.arc(cx + 12, cy + 12, 6.2, 0, Math.PI * 2);
        ctx.fill();
        // Micro pinpoint catchlight for vinyl-doll gloss
        ctx.fillStyle = 'rgba(255, 255, 255, 0.78)';
        ctx.beginPath();
        ctx.arc(cx - 17, cy + 4, 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Soft upper lash shadow + crisp lash line
      ctx.strokeStyle = 'rgba(36, 27, 24, 0.24)';
      ctx.lineWidth = 17;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(cx, cy + 8, rX + 1, Math.PI * 1.14, Math.PI * 1.86);
      ctx.stroke();

      ctx.strokeStyle = '#241B18';
      ctx.lineWidth = 10.5;
      ctx.beginPath();
      ctx.arc(cx, cy + 6, rX + 2, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();

      // Delicate lower waterline accent
      ctx.strokeStyle = 'rgba(92, 56, 48, 0.22)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy - 3, rX - 1, Math.PI * 0.24, Math.PI * 0.76);
      ctx.stroke();

      // Sleepy eyelid clip
      if (eyeStyle === 3) {
        ctx.fillStyle = this.config.skinTone;
        ctx.fillRect(cx - rX - 6, cy - rY - 8, rX * 2 + 12, rY * 0.62);
      }
    };

    drawEye(158, 224, -1);
    drawEye(354, 224, 1);

    // Mouth
    const my = 360;
    if (mouthOpen) {
      ctx.fillStyle = '#7D2F32';
      ctx.beginPath();
      ctx.ellipse(256, my, 36, 28, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#E07A82';
      ctx.beginPath();
      ctx.ellipse(256, my + 12, 22, 11, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4A2424';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.ellipse(256, my, 36, 28, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (happy) {
      ctx.fillStyle = '#8F363B';
      ctx.beginPath();
      ctx.arc(256, my - 10, 42, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#E07A82';
      ctx.beginPath();
      ctx.ellipse(256, my + 16, 20, 9, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#4A2424';
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(256, my - 10, 42, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.closePath();
      ctx.stroke();
    } else {
      ctx.strokeStyle = '#5C3128';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(256, my - 16, 36, 0.18 * Math.PI, 0.82 * Math.PI);
      ctx.stroke();
    }

    this.faceTexture.needsUpdate = true;
  }

  private switchEquippedItemZeroStutter(id: string | null): void {
    // Toggle visibility only on cached meshes — ZERO allocation, ZERO light add/remove, ZERO shader recompile!
    for (const obj of this.itemMeshCache.values()) {
      obj.visible = false;
    }

    if (id) {
      const mesh = this.getOrCreateItemMesh(id);
      mesh.visible = true;
    }

    // Update persistent pre-allocated glow light parameters (never added/removed)
    if (id === 'maytap') {
      this.persistentGlowLight.color.set('#FFC966');
      this.persistentGlowLight.position.set(0.02, 0.36, 0.16);
      this.persistentGlowLight.distance = 5.5;
      this.persistentGlowLight.intensity = 1.4;
    } else if (id === 'glowstick') {
      this.persistentGlowLight.color.set('#F4A261');
      this.persistentGlowLight.position.set(0.02, 0.18, 0.12);
      this.persistentGlowLight.distance = 4.2;
      this.persistentGlowLight.intensity = 0.85;
    } else if (id === 'el_isiticisi') {
      this.persistentGlowLight.color.set('#FF8844');
      this.persistentGlowLight.position.set(0.02, 0.04, 0.12);
      this.persistentGlowLight.distance = 3.0;
      this.persistentGlowLight.intensity = 0.55;
    } else if (id === 'mini_fisek') {
      this.persistentGlowLight.color.set('#FF9E44');
      this.persistentGlowLight.position.set(0.02, 0.30, 0.12);
      this.persistentGlowLight.distance = 4.5;
      this.persistentGlowLight.intensity = 0.45;
    } else {
      this.persistentGlowLight.intensity = 0;
    }

    this.applyFlashlightVisuals();
  }

  private getOrCreateItemMesh(id: string): THREE.Object3D {
    const cached = this.itemMeshCache.get(id);
    if (cached) return cached;

    const itemRoot = new THREE.Group();
    const {
      gold: goldMat,
      dark: darkMat,
      red: redMat,
      cream: creamMat,
      green: greenMat,
      wood: woodMat,
    } = this.itemSharedMats;

    switch (id) {
      case 'el_kamerasi': {
        const cam = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.14, 0.26), darkMat);
        cam.add(body);
        const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.056, 0.068, 0.12, 16), makeStd('#16191F', 0.2, 0.7));
        lens.rotation.x = Math.PI / 2;
        lens.position.set(0, 0, 0.17);
        cam.add(lens);
        const glass = new THREE.Mesh(new THREE.CircleGeometry(0.046, 16), makeStd('#5B8FB9', 0.06, 0.8));
        glass.position.set(0, 0, 0.232);
        cam.add(glass);
        // Flip-out LCD screen
        const screen = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.1, 0.15), makeStd('#3A6073', 0.15, 0.1, { emissive: '#62A8C9', emissiveIntensity: 0.45 }));
        screen.position.set(-0.13, 0.01, -0.02);
        screen.rotation.y = 0.25;
        cam.add(screen);
        // Top mic handle
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.18), darkMat);
        handle.position.set(0, 0.095, 0);
        cam.add(handle);
        // Glowing red tally REC LED!
        this.recLedMat = makeStd('#FF2A2A', 0.2, 0.1, { emissive: '#FF1A1A', emissiveIntensity: 2.2 });
        const recLed = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), this.recLedMat);
        recLed.position.set(0.06, 0.055, 0.135);
        cam.add(recLed);
        cam.position.set(0.04, 0.02, 0.16);
        itemRoot.add(cam);
        break;
      }
      case 'el_feneri': {
        const torch = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.036, 0.24, 14), greenMat);
        body.rotation.x = Math.PI / 2;
        torch.add(body);
        const bezel = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.048, 0.07, 14), goldMat);
        bezel.rotation.x = Math.PI / 2;
        bezel.position.set(0, 0, 0.13);
        torch.add(bezel);
        this.flashlightLensMat = makeStd('#FFF4C4', 0.1, 0.1, { emissive: '#FFE8A3', emissiveIntensity: 0 });
        const lens = new THREE.Mesh(new THREE.CircleGeometry(0.058, 14), this.flashlightLensMat);
        lens.position.set(0, 0, 0.166);
        torch.add(lens);

        // Soft volumetric beam cone (uses persistent SpotLight pre-allocated on rightHandSocket!)
        const coneGeo = new THREE.ConeGeometry(1.5, 5.2, 16, 1, true);
        coneGeo.translate(0, -2.6, 0);
        coneGeo.rotateX(-Math.PI / 2);
        const coneMat = new THREE.MeshBasicMaterial({
          color: '#FFF1C7',
          transparent: true,
          opacity: 0.12,
          side: THREE.DoubleSide,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
        });
        const cone = new THREE.Mesh(coneGeo, coneMat);
        cone.position.set(0, 0, 0.18);
        cone.visible = false;
        cone.userData.noShadow = true;
        torch.add(cone);

        this.flashlightCone = cone;
        // Compensate for raised arm pitch (rArmX = -0.98) so flashlight & beam point cleanly forward (+Z) instead of upward!
        torch.position.set(0.04, -0.04, 0.10);
        torch.rotation.x = 1.05;
        itemRoot.add(torch);
        break;
      }
      case 'cekirdek': {
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.26, 12), makeStd('#E2D1B3', 0.9));
        cone.rotation.x = Math.PI * 1.1;
        cone.position.set(0.02, 0.04, 0.12);
        const seeds = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 8), makeStd('#3A312C', 0.85));
        seeds.position.set(0.02, 0.13, 0.14);
        seeds.scale.set(1.0, 0.65, 1.0);
        itemRoot.add(cone, seeds);
        break;
      }
      case 'salep':
      case 'hot_chocolate': {
        const cupColor = id === 'salep' ? '#F4EFE6' : '#4A2C2A';
        const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.068, 0.18, 14), makeStd(cupColor, 0.6));
        cup.position.set(0.02, 0.02, 0.12);
        const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.073, 0.07, 14), goldMat);
        sleeve.position.set(0.02, 0.02, 0.12);
        const top = new THREE.Mesh(
          new THREE.CircleGeometry(0.076, 12),
          makeStd(id === 'salep' ? '#EADCC8' : '#3C2015', 0.3)
        );
        top.rotation.x = -Math.PI / 2;
        top.position.set(0.02, 0.112, 0.12);
        itemRoot.add(cup, sleeve, top);
        break;
      }
      case 'cay': {
        // Classic Turkish tulip ince belli tea glass + saucer
        const saucer = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.09, 0.018, 16), creamMat);
        saucer.position.set(0.02, -0.05, 0.12);
        const glassBottom = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.052, 0.07, 12), makeStd('#B5382A', 0.15, 0.1));
        glassBottom.position.set(0.02, -0.005, 0.12);
        const glassTop = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.042, 0.07, 12), makeStd('#C84433', 0.15, 0.1));
        glassTop.position.set(0.02, 0.06, 0.12);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.058, 0.006, 6, 16), goldMat);
        rim.rotation.x = Math.PI / 2;
        rim.position.set(0.02, 0.095, 0.12);
        itemRoot.add(saucer, glassBottom, glassTop, rim);
        break;
      }
      case 'kestane': {
        const bag = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.2, 0.1), makeStd('#B38452', 0.92));
        bag.position.set(0.02, 0.02, 0.12);
        for (const ox of [-0.04, 0, 0.04]) {
          const nut = new THREE.Mesh(new THREE.SphereGeometry(0.036, 10, 8), makeStd('#5C3A21', 0.45));
          nut.position.set(0.02 + ox, 0.12, 0.12);
          itemRoot.add(nut);
        }
        itemRoot.add(bag);
        break;
      }
      case 'elma_sekeri': {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.26, 8), woodMat);
        stick.position.set(0.02, 0.08, 0.12);
        const apple = new THREE.Mesh(new THREE.SphereGeometry(0.09, 14, 12), makeStd('#C92A2A', 0.12, 0.1));
        apple.position.set(0.02, 0.22, 0.12);
        itemRoot.add(stick, apple);
        break;
      }
      case 'kurabiye': {
        const cookie = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.028, 12), makeStd('#B87B44', 0.85));
        cookie.rotation.x = Math.PI * 0.4;
        cookie.position.set(0.02, 0.05, 0.14);
        itemRoot.add(cookie);
        break;
      }
      case 'yilbasi_pastasi': {
        const plate = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.1, 0.018, 14), creamMat);
        plate.position.set(0.02, -0.02, 0.13);
        const slice = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.1, 0.1), creamMat);
        slice.position.set(0.02, 0.035, 0.13);
        const berry = new THREE.Mesh(new THREE.SphereGeometry(0.026, 8, 8), redMat);
        berry.position.set(0.02, 0.1, 0.13);
        itemRoot.add(plate, slice, berry);
        break;
      }
      case 'maytap': {
        const stick = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.42, 8), makeStd('#7C7670', 0.5, 0.5));
        stick.position.set(0.02, 0.16, 0.1);
        stick.rotation.x = 0.25;
        this.sparklerTipMesh = new THREE.Mesh(
          new THREE.OctahedronGeometry(0.055),
          makeStd('#FFF3C4', 0.1, 0, { emissive: '#FFB703', emissiveIntensity: 3.0 })
        );
        this.sparklerTipMesh.position.set(0.02, 0.36, 0.15);
        // Uses persistentGlowLight pre-allocated on rightHandSocket!
        itemRoot.add(stick, this.sparklerTipMesh);
        break;
      }
      case 'konfeti': {
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.045, 0.3, 14), goldMat);
        tube.rotation.x = Math.PI * 0.38;
        tube.position.set(0.02, 0.05, 0.14);
        const band = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.052, 0.08, 14), redMat);
        band.rotation.x = Math.PI * 0.38;
        band.position.set(0.02, 0.07, 0.17);
        itemRoot.add(tube, band);
        break;
      }
      case 'mini_fisek': {
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.042, 0.26, 12), redMat);
        body.position.set(0.02, 0.1, 0.1);
        const cone = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.11, 12), goldMat);
        cone.position.set(0.02, 0.28, 0.1);
        itemRoot.add(body, cone);
        break;
      }
      case 'parti_dudugu': {
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.24, 12), goldMat);
        horn.rotation.x = -Math.PI / 2;
        horn.position.set(0.02, 0.02, 0.16);
        itemRoot.add(horn);
        break;
      }
      case 'kartopu_paketi': {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(0.095, 14, 12), makeStd('#F2F7FB', 0.88));
        ball.position.set(0.02, 0.02, 0.12);
        itemRoot.add(ball);
        break;
      }
      case 'kar_spreyi': {
        const can = new THREE.Mesh(new THREE.CylinderGeometry(0.052, 0.052, 0.22, 12), makeStd('#CFE4F2', 0.3, 0.6));
        can.position.set(0.02, 0.04, 0.1);
        const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.048, 0.045, 12), creamMat);
        cap.position.set(0.02, 0.16, 0.1);
        itemRoot.add(can, cap);
        break;
      }
      case 'glowstick': {
        const stick = new THREE.Mesh(
          new THREE.CylinderGeometry(0.024, 0.024, 0.38, 10),
          makeStd('#FFE5B4', 0.15, 0, { emissive: '#F4A261', emissiveIntensity: 2.2 })
        );
        stick.position.set(0.02, 0.14, 0.1);
        itemRoot.add(stick);
        break;
      }
      case 'megafon': {
        const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.16, 0.05), darkMat);
        handle.position.set(0.02, -0.05, 0.09);
        const horn = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 16), redMat);
        horn.rotation.x = -Math.PI / 2;
        horn.position.set(0.02, 0.06, 0.22);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 20), goldMat);
        rim.position.set(0.02, 0.06, 0.375);
        itemRoot.add(handle, horn, rim);
        break;
      }
      case 'durbun': {
        for (const ox of [-0.055, 0.055]) {
          const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.036, 0.18, 12), darkMat);
          barrel.rotation.x = Math.PI / 2;
          barrel.position.set(0.02 + ox, 0.02, 0.14);
          const ring = new THREE.Mesh(new THREE.TorusGeometry(0.044, 0.008, 6, 14), goldMat);
          ring.position.set(0.02 + ox, 0.02, 0.225);
          itemRoot.add(barrel, ring);
        }
        break;
      }
      case 'gitar': {
        const gGroup = new THREE.Group();
        const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.19, 0.09, 16), makeStd('#B66E41', 0.52));
        body.rotation.x = Math.PI / 2;
        const hole = new THREE.Mesh(new THREE.CircleGeometry(0.06, 14), darkMat);
        hole.position.set(0, 0.02, 0.048);
        const neck = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.44, 0.04), woodMat);
        neck.position.set(0, 0.36, 0.01);
        gGroup.add(body, hole, neck);
        gGroup.position.set(-0.18, 0.02, 0.22);
        gGroup.rotation.z = -0.82;
        itemRoot.add(gGroup);
        break;
      }
      case 'darbuka': {
        const top = new THREE.Mesh(new THREE.CylinderGeometry(0.125, 0.075, 0.16, 16), goldMat);
        top.position.set(-0.14, 0.06, 0.18);
        const bottom = new THREE.Mesh(new THREE.CylinderGeometry(0.068, 0.105, 0.14, 16), goldMat);
        bottom.position.set(-0.14, -0.08, 0.18);
        const skin = new THREE.Mesh(new THREE.CircleGeometry(0.12, 16), creamMat);
        skin.rotation.x = -Math.PI / 2;
        skin.position.set(-0.14, 0.142, 0.18);
        itemRoot.add(top, bottom, skin);
        break;
      }
      case 'semsiye': {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 1.32, 8), woodMat);
        shaft.position.set(0.02, 0.62, 0.08);
        const canopy = new THREE.Mesh(
          new THREE.SphereGeometry(0.68, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.42),
          makeStd('#2D5447', 0.72, 0.05, { side: THREE.DoubleSide })
        );
        canopy.position.set(0.02, 0.76, 0.08);
        const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 8), goldMat);
        tip.position.set(0.02, 1.48, 0.08);
        const trim = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.018, 6, 22), redMat);
        trim.rotation.x = Math.PI / 2;
        trim.position.set(0.02, 0.94, 0.08);
        itemRoot.add(shaft, canopy, tip, trim);
        break;
      }
      case 'pusula': {
        const caseMesh = new THREE.Mesh(new THREE.CylinderGeometry(0.072, 0.072, 0.028, 16), goldMat);
        caseMesh.rotation.x = Math.PI * 0.28;
        caseMesh.position.set(0.02, 0.03, 0.12);
        const dial = new THREE.Mesh(new THREE.CircleGeometry(0.058, 16), creamMat);
        dial.rotation.x = -Math.PI * 0.22;
        dial.position.set(0.02, 0.046, 0.125);
        itemRoot.add(caseMesh, dial);
        break;
      }
      case 'tripod_seti': {
        const legBase = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.055, 0.36, 10), darkMat);
        legBase.position.set(0.02, 0.04, 0.12);
        const head = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.08, 0.12), goldMat);
        head.position.set(0.02, 0.24, 0.12);
        itemRoot.add(legBase, head);
        break;
      }
      case 'hediye_paketi': {
        const box = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.2, 0.22), redMat);
        box.position.set(-0.08, 0.04, 0.18);
        const rib1 = new THREE.Mesh(new THREE.BoxGeometry(0.23, 0.21, 0.04), goldMat);
        rib1.position.set(-0.08, 0.04, 0.18);
        const rib2 = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.21, 0.23), goldMat);
        rib2.position.set(-0.08, 0.04, 0.18);
        itemRoot.add(box, rib1, rib2);
        break;
      }
      case 'el_isiticisi': {
        const pad = new THREE.Mesh(
          new THREE.SphereGeometry(0.075, 12, 10),
          makeStd('#E07A5F', 0.4, 0.1, { emissive: '#FF8844', emissiveIntensity: 0.7 })
        );
        pad.scale.set(1.0, 0.55, 0.85);
        pad.position.set(0.02, 0.02, 0.1);
        itemRoot.add(pad);
        break;
      }
      case 'altin_anahtar': {
        const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.24, 8), goldMat);
        shaft.rotation.x = Math.PI / 2;
        shaft.position.set(0.02, 0.02, 0.14);
        const ring = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.016, 8, 14), goldMat);
        ring.position.set(0.02, 0.02, 0.02);
        itemRoot.add(shaft, ring);
        break;
      }
      case 'nilfcon_rozeti': {
        const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 0.022, 16), greenMat);
        disc.rotation.x = Math.PI / 2;
        disc.position.set(0.02, 0.04, 0.12);
        const rim = new THREE.Mesh(new THREE.TorusGeometry(0.08, 0.014, 8, 16), goldMat);
        rim.position.set(0.02, 0.04, 0.12);
        itemRoot.add(disc, rim);
        break;
      }
      case 'mama': {
        const bone = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.05), creamMat);
        bone.position.set(0.02, 0.02, 0.12);
        for (const ox of [-0.09, 0.09]) {
          for (const oy of [-0.025, 0.025]) {
            const knob = new THREE.Mesh(new THREE.SphereGeometry(0.032, 8, 8), creamMat);
            knob.position.set(0.02 + ox, 0.02 + oy, 0.12);
            itemRoot.add(knob);
          }
        }
        itemRoot.add(bone);
        break;
      }
      default: {
        // Fallback cute mini box for any other item (e.g. scooter_anahtari, kardan_adam_kiti, panayir_bileti)
        const fob = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.05), goldMat);
        fob.position.set(0.02, 0.02, 0.12);
        itemRoot.add(fob);
        break;
      }
    }

    itemRoot.visible = false;
    this.rightItemGroup.add(itemRoot);
    this.itemMeshCache.set(id, itemRoot);
    return itemRoot;
  }

  private applyFlashlightVisuals(): void {
    const active = this.flashlightOn && this.equippedItemId === 'el_feneri';
    this.persistentFlashlightSpot.intensity = active ? 9.5 : 0;
    if (this.flashlightLensMat) {
      this.flashlightLensMat.emissiveIntensity = active ? 3.2 : 0;
    }
    if (this.flashlightCone) {
      this.flashlightCone.visible = active;
    }
  }

  private isHappyAnim(): boolean {
    return (
      this.animState === 'emote_dance' ||
      this.animState === 'emote_cheer' ||
      this.animState === 'emote_halay' ||
      this.animState === 'emote_wave' ||
      this.animState === 'emote_clap' ||
      this.animState === 'eat_seeds' ||
      this.animState === 'drink' ||
      (this.danceStyle !== null && this.animState === 'idle')
    );
  }

  public update(dt: number, time: number, speed: number): void {
    // Blinking state machine
    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0 && !this.isBlinking) {
      this.isBlinking = true;
      this.blinkProgress = 0;
    }
    if (this.isBlinking) {
      this.blinkProgress += dt;
      if (this.blinkProgress >= 0.14) {
        this.isBlinking = false;
        this.blinkTimer = 2.6 + Math.random() * 2.8;
      }
    }

    const mouthOpen =
      this.speaking ||
      (this.animState === 'eat_seeds' && Math.sin(time * 12) > 0.25) ||
      (this.animState === 'drink' && Math.sin(time * 6) > 0.3);
    const smile = this.isHappyAnim();

    if (
      mouthOpen !== this.lastMouthOpen ||
      smile !== this.lastSmileMode ||
      this.isBlinking !== this.lastFaceBlink
    ) {
      this.lastMouthOpen = mouthOpen;
      this.lastSmileMode = smile;
      this.lastFaceBlink = this.isBlinking;
      this.redrawFace(this.isBlinking, mouthOpen, smile);
    }

    // Dynamic REC LED blink on El Kamerası (only when equipped)
    if (this.recLedMat && this.equippedItemId === 'el_kamerasi') {
      const pulse = Math.sin(time * 6.5) > 0 ? 2.6 : 0.25;
      this.recLedMat.emissiveIntensity = pulse;
    }

    // Sizzling flicker on Yanan Maytap via persistent pre-allocated PointLight
    if (this.equippedItemId === 'maytap' && this.sparklerTipMesh) {
      const f = 0.85 + Math.sin(time * 38) * 0.2 + Math.cos(time * 53) * 0.15;
      this.sparklerTipMesh.scale.setScalar(0.85 + (f - 0.8) * 0.9);
      this.sparklerTipMesh.rotation.y += dt * 10;
      this.persistentGlowLight.intensity = 1.1 + f * 0.7;
    }

    // Floating golden crown gentle bob & spin
    if (this.hasCrown) {
      this.crownGroup.position.y = 1.24 + Math.sin(time * 2.8) * 0.045;
      this.crownGroup.rotation.y = time * 0.85;
    }

    // Freeze shell gentle shimmer
    if (this.freezeShell && this.frozen) {
      this.freezeShell.rotation.y = Math.sin(time * 1.4) * 0.04;
    }

    // Track turn rate for electric scooter lean
    let yawDelta = this.group.rotation.y - this.lastGroupRotY;
    while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
    while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
    this.lastGroupRotY = this.group.rotation.y;
    const yawRate = dt > 0.0001 ? yawDelta / dt : 0;

    // Reset default pose targets
    let bobY = Math.sin(time * 2.4) * 0.022;
    let bodyPitch = 0;
    let bodyRoll = 0;
    let headPitch = Math.sin(time * 1.7) * 0.025;
    let headYaw = Math.sin(time * 0.9) * 0.03;
    let lArmX = 0.06;
    let lArmZ = -0.14;
    let rArmX = 0.06;
    let rArmZ = 0.14;
    let lLegX = 0;
    let rLegX = 0;

    // Raise right arm slightly when holding an item
    if (this.equippedItemId) {
      rArmX = -0.58;
      rArmZ = 0.08;
      if (this.equippedItemId === 'el_kamerasi') {
        rArmX = -1.18;
        rArmZ = 0.02;
      } else if (this.equippedItemId === 'el_feneri') {
        rArmX = -0.98;
      } else if (this.equippedItemId === 'semsiye') {
        rArmX = -0.45;
        rArmZ = 0.16;
      }
    }

    const walkAmp = Math.min(1, speed / 4.2);
    const activeScooter = this.onScooter || this.animState === 'scooter';

    // Determine effective dance override when in dance/halay/clap/idle
    const canApplyDanceStyle =
      this.danceStyle !== null &&
      (this.animState === 'emote_dance' ||
        this.animState === 'emote_halay' ||
        this.animState === 'emote_clap' ||
        this.animState === 'idle');

    if (activeScooter) {
      bobY = 0.17 + Math.sin(time * 10) * 0.012;
      bodyPitch = 0.12 + Math.min(0.08, speed * 0.01);
      const targetLean = Math.max(-0.22, Math.min(0.22, yawRate * 0.09 * Math.min(1, speed / 3 + 0.25)));
      this.scooterLean += (targetLean - this.scooterLean) * Math.min(1, dt * 10);
      bodyRoll = this.scooterLean;
      this.scooterGroup.rotation.z = this.scooterLean * 0.85;
      lArmX = -1.06;
      rArmX = -1.06;
      lArmZ = -0.08;
      rArmZ = 0.08;
      lLegX = 0.08;
      rLegX = -0.18;
      headPitch = -0.06;
      // Spin both scooter wheels proportional to forward speed!
      this.scooterWheelAngle += dt * (speed / 0.145);
      this.scooterFrontWheel.rotation.x = this.scooterWheelAngle;
      this.scooterRearWheel.rotation.x = this.scooterWheelAngle;
    } else if (canApplyDanceStyle && this.danceStyle) {
      switch (this.danceStyle) {
        case 'halay': {
          bobY = Math.abs(Math.sin(time * 6.8)) * 0.095;
          bodyRoll = Math.sin(time * 3.4) * 0.13;
          lArmX = -1.35;
          rArmX = -1.55 + Math.sin(time * 6.8) * 0.18;
          lArmZ = -0.82;
          rArmZ = 0.82 + Math.sin(time * 6.8) * 0.22;
          lLegX = Math.sin(time * 6.8) * 0.44;
          rLegX = -Math.sin(time * 6.8) * 0.44;
          headYaw = Math.sin(time * 3.4) * 0.16;
          break;
        }
        case 'breakdance': {
          const beat = time * 8.4;
          bobY = -0.08 + Math.abs(Math.sin(beat)) * 0.16;
          bodyPitch = 0.28 + Math.sin(beat * 0.5) * 0.14;
          bodyRoll = Math.sin(beat * 0.5) * 0.34;
          lArmX = -1.8 + Math.sin(beat) * 0.9;
          rArmX = -1.8 - Math.sin(beat) * 0.9;
          lArmZ = -0.55 - Math.cos(beat) * 0.35;
          rArmZ = 0.55 + Math.cos(beat) * 0.35;
          lLegX = -0.65 + Math.sin(beat) * 0.58;
          rLegX = -0.65 - Math.sin(beat) * 0.58;
          headPitch = -0.18;
          headYaw = Math.cos(beat * 0.5) * 0.32;
          break;
        }
        case 'robot': {
          // Crisp quantized mechanical steps
          const step = Math.floor(time * 4.5);
          const odd = step % 2 === 0 ? 1 : -1;
          bobY = (step % 4 === 0 ? 0.04 : 0);
          bodyRoll = odd * 0.06;
          headYaw = odd * 0.36;
          headPitch = (step % 3 === 0 ? -0.14 : 0.08);
          lArmX = step % 2 === 0 ? -1.52 : -0.42;
          rArmX = step % 2 === 0 ? -0.42 : -1.52;
          lArmZ = step % 4 < 2 ? -0.52 : -0.12;
          rArmZ = step % 4 < 2 ? 0.12 : 0.52;
          lLegX = odd * 0.22;
          rLegX = -odd * 0.22;
          break;
        }
        case 'disco': {
          const g = time * 6.8;
          bobY = Math.abs(Math.sin(g)) * 0.13;
          bodyRoll = Math.sin(g * 0.5) * 0.2;
          const up = Math.sin(g * 0.5) >= 0;
          rArmX = up ? -2.45 : -0.45;
          rArmZ = up ? 0.62 : 0.2;
          lArmX = up ? -0.5 : -2.45;
          lArmZ = up ? -0.25 : -0.62;
          lLegX = Math.sin(g) * 0.3;
          rLegX = -Math.sin(g) * 0.3;
          headYaw = Math.sin(g * 0.5) * 0.28;
          headPitch = -Math.abs(Math.sin(g)) * 0.1;
          break;
        }
        case 'kolbasti': {
          // Energetic rapid Black Sea folk dance!
          const k = time * 11.2;
          bobY = Math.abs(Math.sin(k)) * 0.14;
          bodyRoll = Math.sin(k * 0.5) * 0.22;
          bodyPitch = 0.08 + Math.sin(k) * 0.06;
          lArmX = -1.65 + Math.sin(k) * 0.62;
          rArmX = -1.65 + Math.cos(k) * 0.62;
          lArmZ = -0.68 - Math.abs(Math.sin(k * 0.5)) * 0.35;
          rArmZ = 0.68 + Math.abs(Math.cos(k * 0.5)) * 0.35;
          lLegX = Math.sin(k) * 0.56;
          rLegX = -Math.sin(k) * 0.56;
          headYaw = Math.sin(k * 0.5) * 0.24;
          break;
        }
        case 'clap': {
          bobY = Math.abs(Math.sin(time * 8.2)) * 0.06;
          lArmX = -1.18;
          rArmX = -1.18;
          lArmZ = 0.26 + Math.abs(Math.sin(time * 11.5)) * 0.22;
          rArmZ = -0.26 - Math.abs(Math.sin(time * 11.5)) * 0.22;
          headPitch = Math.sin(time * 8.2) * 0.08;
          break;
        }
      }
    } else {
      switch (this.animState) {
        case 'walk':
        case 'run': {
          const freq = this.animState === 'run' ? 12.5 : 8.2;
          const swing = (this.animState === 'run' ? 0.78 : 0.56) * Math.max(0.35, walkAmp);
          bobY = Math.abs(Math.sin(time * freq)) * (this.animState === 'run' ? 0.11 : 0.065);
          bodyPitch = this.animState === 'run' ? 0.16 : 0.06;
          bodyRoll = Math.sin(time * freq) * 0.055;
          lLegX = Math.sin(time * freq) * swing;
          rLegX = -Math.sin(time * freq) * swing;
          lArmX = -Math.sin(time * freq) * swing * 0.72;
          if (!this.equippedItemId) {
            rArmX = Math.sin(time * freq) * swing * 0.72;
          }
          headPitch = -bodyPitch * 0.5;
          break;
        }
        case 'jump': {
          bobY = 0.18;
          bodyPitch = -0.06;
          lArmX = -1.4;
          // Keep flashlight / camera aimed steadily forward while jumping
          if (this.equippedItemId !== 'el_feneri' && this.equippedItemId !== 'el_kamerasi') {
            rArmX = -1.4;
          }
          lLegX = -0.35;
          rLegX = 0.28;
          break;
        }
        case 'sit': {
          bobY = -0.22;
          lLegX = -1.35;
          rLegX = -1.35;
          lArmX = -0.22;
          if (!this.equippedItemId) rArmX = -0.22;
          break;
        }
        case 'skate': {
          const glide = Math.sin(time * 3.8);
          bobY = Math.abs(glide) * 0.04;
          bodyRoll = glide * 0.14;
          lArmZ = -0.58;
          rArmZ = 0.58;
          lLegX = glide * 0.42;
          rLegX = -glide * 0.42;
          break;
        }
        case 'eat_seeds': {
          bobY = -0.02 + Math.sin(time * 6) * 0.012;
          rArmX = -1.25 + Math.sin(time * 9) * 0.22;
          headPitch = 0.1 + Math.sin(time * 9) * 0.06;
          break;
        }
        case 'drink': {
          rArmX = -1.45 + Math.sin(time * 3.5) * 0.12;
          headPitch = -0.12;
          break;
        }
        case 'emote_wave': {
          bobY = Math.abs(Math.sin(time * 5)) * 0.04;
          rArmX = -2.35;
          rArmZ = 0.55 + Math.sin(time * 10) * 0.36;
          headYaw = 0.18;
          break;
        }
        case 'emote_dance': {
          bobY = Math.abs(Math.sin(time * 7.5)) * 0.12;
          bodyRoll = Math.sin(time * 3.75) * 0.18;
          lArmX = -1.6 + Math.sin(time * 7.5) * 0.75;
          rArmX = -1.6 - Math.sin(time * 7.5) * 0.75;
          lLegX = Math.sin(time * 7.5) * 0.35;
          rLegX = -Math.sin(time * 7.5) * 0.35;
          headYaw = Math.sin(time * 3.75) * 0.25;
          break;
        }
        case 'emote_clap': {
          bobY = Math.abs(Math.sin(time * 8.2)) * 0.06;
          lArmX = -1.15;
          rArmX = -1.15;
          lArmZ = 0.28 + Math.abs(Math.sin(time * 11)) * 0.18;
          rArmZ = -0.28 - Math.abs(Math.sin(time * 11)) * 0.18;
          break;
        }
        case 'emote_halay': {
          bobY = Math.abs(Math.sin(time * 6.5)) * 0.09;
          bodyRoll = Math.sin(time * 3.25) * 0.12;
          lArmX = -1.35;
          rArmX = -1.55 + Math.sin(time * 6.5) * 0.16;
          lArmZ = -0.78;
          rArmZ = 0.78 + Math.sin(time * 6.5) * 0.2;
          lLegX = Math.sin(time * 6.5) * 0.42;
          rLegX = -Math.sin(time * 6.5) * 0.42;
          break;
        }
        case 'emote_salute': {
          rArmX = -2.0;
          rArmZ = -0.35;
          headPitch = -0.05;
          break;
        }
        case 'emote_cheer': {
          bobY = Math.abs(Math.sin(time * 9.5)) * 0.16;
          lArmX = -2.6 + Math.sin(time * 9.5) * 0.22;
          rArmX = -2.6 - Math.sin(time * 9.5) * 0.22;
          break;
        }
        case 'dj': {
          // Smooth DJ head-bob + deck-scratch right hand + earcup/fader left hand
          const beat = time * 8.2;
          bobY = Math.abs(Math.sin(beat)) * 0.08;
          bodyRoll = Math.sin(beat * 0.5) * 0.09;
          headPitch = Math.sin(beat) * 0.16;
          headYaw = Math.sin(beat * 0.5) * 0.14;
          lArmX = Math.sin(beat * 0.25) > 0.2 ? -1.9 : -1.25;
          lArmZ = Math.sin(beat * 0.25) > 0.2 ? -0.46 : -0.18;
          rArmX = -1.1 + Math.sin(beat * 2) * 0.16;
          rArmZ = 0.12 + Math.cos(beat * 2) * 0.18;
          break;
        }
        case 'boxing': {
          bobY = Math.abs(Math.sin(time * 9)) * 0.06;
          bodyRoll = Math.sin(time * 4.5) * 0.1;
          lArmX = -1.5 + Math.max(0, Math.sin(time * 11)) * -0.5;
          rArmX = -1.5 + Math.max(0, -Math.sin(time * 11)) * -0.5;
          break;
        }
        case 'kart': {
          bobY = -0.18;
          lLegX = -1.2;
          rLegX = -1.2;
          lArmX = -1.1;
          rArmX = -1.1;
          break;
        }
        case 'hold_camera': {
          rArmX = -1.3;
          lArmX = -1.05;
          headPitch = -0.04;
          break;
        }
      }
    }

    // Subtle DJ head-bob when djMode flag is enabled while idling
    if (this.djMode && this.animState === 'idle') {
      headPitch = Math.sin(time * 7.8) * 0.1;
      bobY = Math.abs(Math.sin(time * 7.8)) * 0.04;
    }

    // Smoothly damp joints
    const lerp = Math.min(1, dt * 14);
    this.rootBob.position.y += (bobY - this.rootBob.position.y) * lerp;
    this.bodyPivot.rotation.x += (bodyPitch - this.bodyPivot.rotation.x) * lerp;
    this.bodyPivot.rotation.z += (bodyRoll - this.bodyPivot.rotation.z) * lerp;
    this.headPivot.rotation.x += (headPitch - this.headPivot.rotation.x) * lerp;
    this.headPivot.rotation.y += (headYaw - this.headPivot.rotation.y) * lerp;

    this.leftArmPivot.rotation.x += (lArmX - this.leftArmPivot.rotation.x) * lerp;
    this.leftArmPivot.rotation.z += (lArmZ - this.leftArmPivot.rotation.z) * lerp;
    this.rightArmPivot.rotation.x += (rArmX - this.rightArmPivot.rotation.x) * lerp;
    this.rightArmPivot.rotation.z += (rArmZ - this.rightArmPivot.rotation.z) * lerp;

    this.leftLegPivot.rotation.x += (lLegX - this.leftLegPivot.rotation.x) * lerp;
    this.rightLegPivot.rotation.x += (rLegX - this.rightLegPivot.rotation.x) * lerp;

    // Grounded contact blob shadow responds smoothly to jump height & scooter mode
    const lift = Math.max(0, this.rootBob.position.y);
    const baseScale = activeScooter ? 1.18 : Math.max(0.68, 1.0 - lift * 0.45);
    this.contactShadow.scale.set(
      activeScooter ? 0.96 : baseScale,
      1,
      activeScooter ? 1.42 : baseScale
    );
    const shadowMat = this.contactShadow.material as THREE.MeshBasicMaterial;
    shadowMat.opacity = Math.max(0.32, 0.92 - lift * 0.55);

    // Fluttering white handkerchief wave during Halay
    if (this.handkerchiefPivot.visible) {
      this.handkerchiefPivot.rotation.z = Math.sin(time * 9.5) * 0.48;
      this.handkerchiefPivot.rotation.x = 0.25 + Math.cos(time * 7.2) * 0.28;
    }

    // Fluttering scarf tail!
    if (this.scarfTailPivot) {
      const wind = Math.min(1, speed / 5);
      this.scarfTailPivot.rotation.x = 0.08 + wind * 0.55 + Math.sin(time * (4.2 + wind * 6)) * (0.08 + wind * 0.14);
      this.scarfTailPivot.rotation.z = Math.sin(time * (2.9 + wind * 4)) * (0.06 + wind * 0.12);
    }

    // Playful wacky cosmetic animations!
    if (this.wackyTpTailPivot) {
      const wind = Math.min(1, speed / 4.5);
      this.wackyTpTailPivot.rotation.z = 0.08 + wind * 0.42 + Math.sin(time * (5.2 + wind * 6)) * (0.12 + wind * 0.16);
      this.wackyTpTailPivot.rotation.x = Math.cos(time * (3.8 + wind * 4)) * (0.08 + wind * 0.1);
    }
    if (this.wackySproutPivot) {
      const bounce = Math.min(1, speed / 4.5);
      this.wackySproutPivot.rotation.z = Math.sin(time * (3.4 + bounce * 5.5)) * (0.12 + bounce * 0.16);
      this.wackySproutPivot.rotation.x = Math.cos(time * (2.6 + bounce * 4.5)) * (0.08 + bounce * 0.12);
    }
    if (this.wackyUfoPivot) {
      this.wackyUfoPivot.position.y = 1.12 + Math.sin(time * 3.8) * 0.042;
      this.wackyUfoPivot.rotation.y = time * 1.6;
      this.wackyUfoPivot.rotation.z = Math.sin(time * 2.4) * 0.09;
      if (this.wackyUfoOrbMat) {
        this.wackyUfoOrbMat.emissiveIntensity = 1.1 + Math.sin(time * 6.5) * 0.55;
      }
    }
    if (this.wackyGooglyPupilL && this.wackyGooglyPupilR) {
      const wobbleRate = 3.2 + Math.min(1, speed / 4) * 6.5;
      this.wackyGooglyPupilL.position.x = -0.165 + Math.cos(time * wobbleRate) * 0.045;
      this.wackyGooglyPupilL.position.y = 0.435 + Math.sin(time * wobbleRate * 1.3) * 0.045;
      this.wackyGooglyPupilR.position.x = 0.165 + Math.sin(time * wobbleRate * 1.15) * 0.038;
      this.wackyGooglyPupilR.position.y = 0.445 + Math.cos(time * wobbleRate * 0.9) * 0.038;
    }
    if (this.wackyMiniTwinPivot) {
      const pace = Math.min(1, speed / 4.2);
      this.wackyMiniTwinPivot.position.y = 0.64 + Math.abs(Math.sin(time * (3.6 + pace * 6.5))) * (0.025 + pace * 0.045);
      this.wackyMiniTwinPivot.rotation.z = Math.sin(time * (2.8 + pace * 4.5)) * (0.07 + pace * 0.1);
    }
    if (this.wackyTeapotSteamPivot) {
      this.wackyTeapotSteamPivot.position.y = 0.84 + Math.sin(time * 4.2) * 0.035;
      this.wackyTeapotSteamPivot.rotation.y = time * 1.2;
    }
  }

  public dispose(): void {
    disposeObjectTree(this.group);
    this.faceTexture.dispose();
    this.faceMaterial.dispose();
    this.skinMaterial.dispose();
    this.contactShadowTex.dispose();
  }
}
