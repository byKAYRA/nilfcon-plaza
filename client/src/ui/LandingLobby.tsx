import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Eye, EyeOff, Lock, Music, RotateCw, Shuffle, User, Volume2, VolumeX } from 'lucide-react';
import type { AvatarConfig, PetType } from '@nilfcon/shared';
import { ChibiAvatarMesh } from '@/avatar/ChibiAvatarMesh';
import {
  BACK_ACCESSORIES,
  BEARD_STYLES,
  BOTTOM_COLORS,
  BOTTOM_STYLES,
  EYE_COLORS,
  EYE_STYLES,
  EYEBROW_STYLES,
  GLASSES_STYLES,
  HAIR_COLORS,
  HAIR_STYLES,
  HAT_COLORS,
  HAT_STYLES,
  NAMETAG_COLORS,
  NILFCON_TITLES,
  PET_OPTIONS,
  SCARF_COLORS,
  SCARF_STYLES,
  SHOE_COLORS,
  SKIN_TONES,
  TOP_COLORS,
  TOP_STYLES,
  type ColorOption,
  type NamedOption,
} from '@/avatar/AvatarCatalog';
import { getGameActions, useGameStore } from '@/store/useGameStore';

type StudioTab = 'face' | 'hat' | 'outfit' | 'accessory' | 'pet' | 'nametag';

const STUDIO_TABS: { id: StudioTab; label: string }[] = [
  { id: 'face', label: 'Yüz & Saç' },
  { id: 'hat', label: 'Şapka' },
  { id: 'outfit', label: 'Kıyafet' },
  { id: 'accessory', label: 'Aksesuar' },
  { id: 'pet', label: 'Evcil Hayvan' },
  { id: 'nametag', label: 'Nametag' },
];

const PET_EMOJI: Record<PetType, string> = {
  none: '∅',
  tekir: '🐱',
  sarman: '🐈',
  golden: '🐕',
  husky: '🐺',
  fox: '🦊',
  penguin: '🐧',
};

const STUDIO_TITLES = NILFCON_TITLES.filter(
  (t) => t.toLocaleLowerCase('tr-TR') !== 'nilfcon müdavimi'
);

interface PreviewPetPalette {
  body: number;
  belly: number;
  accent: number;
  nose: number;
  scarf: number;
  scale: number;
}

const PREVIEW_PET_PALETTES: Record<Exclude<PetType, 'none'>, PreviewPetPalette> = {
  tekir: { body: 0x7c7872, belly: 0xd9d2c5, accent: 0x3b3834, nose: 0xd48b84, scarf: 0xc24136, scale: 0.94 },
  sarman: { body: 0xd98e3d, belly: 0xf4e3c1, accent: 0xa65f21, nose: 0xd88880, scarf: 0x2d5447, scale: 0.96 },
  golden: { body: 0xd9a75a, belly: 0xf0d6a2, accent: 0xb88136, nose: 0x26201c, scarf: 0xc24136, scale: 1.08 },
  husky: { body: 0x5c6875, belly: 0xf2f4f7, accent: 0x2c343d, nose: 0x1e2124, scarf: 0x2d5447, scale: 1.12 },
  fox: { body: 0xc85828, belly: 0xf4ede4, accent: 0x2b2421, nose: 0x1c1816, scarf: 0xd4a259, scale: 0.98 },
  penguin: { body: 0x26313d, belly: 0xf2f5f8, accent: 0x181f28, nose: 0xe89b32, scarf: 0xc24136, scale: 0.98 },
};

interface PreviewPetRig {
  root: THREE.Group;
  headGroup: THREE.Group;
  tailGroup: THREE.Group;
  isPenguin: boolean;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

function createPreviewPetRig(petType: Exclude<PetType, 'none'>): PreviewPetRig {
  const pal = PREVIEW_PET_PALETTES[petType];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({ color: pal.body, roughness: 0.78 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: pal.belly, roughness: 0.82 });
  const accentMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.75 });
  const noseMat = new THREE.MeshStandardMaterial({ color: pal.nose, roughness: 0.42 });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: petType === 'husky' ? 0x6ea8e5 : 0x161414,
    roughness: 0.16,
    metalness: 0.25,
  });
  const scarfMat = new THREE.MeshStandardMaterial({ color: pal.scarf, roughness: 0.86 });
  materials.push(bodyMat, bellyMat, accentMat, noseMat, eyeMat, scarfMat);

  const root = new THREE.Group();
  root.scale.setScalar(pal.scale);
  const bodyGroup = new THREE.Group();
  root.add(bodyGroup);

  const headGroup = new THREE.Group();
  const tailGroup = new THREE.Group();
  const isPenguin = petType === 'penguin';

  if (isPenguin) {
    const torsoGeo = new THREE.CapsuleGeometry(0.2, 0.24, 8, 16);
    const bellyGeo = new THREE.SphereGeometry(0.175, 14, 12);
    const headGeo = new THREE.SphereGeometry(0.155, 14, 12);
    const beakGeo = new THREE.ConeGeometry(0.045, 0.12, 8);
    beakGeo.rotateX(Math.PI * 0.5);
    const flipperGeo = new THREE.BoxGeometry(0.06, 0.26, 0.12);
    const footGeo = new THREE.BoxGeometry(0.11, 0.045, 0.16);
    const eyeGeo = new THREE.SphereGeometry(0.025, 10, 10);
    const scarfGeo = new THREE.TorusGeometry(0.145, 0.036, 8, 18);
    geometries.push(torsoGeo, bellyGeo, headGeo, beakGeo, flipperGeo, footGeo, eyeGeo, scarfGeo);

    bodyGroup.position.y = 0.28;
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(torso);

    const belly = new THREE.Mesh(bellyGeo, bellyMat);
    belly.scale.set(0.86, 1.15, 0.72);
    belly.position.set(0, -0.02, 0.11);
    bodyGroup.add(belly);

    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.5;
    scarf.position.y = 0.19;
    bodyGroup.add(scarf);

    headGroup.position.set(0, 0.29, 0.01);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.castShadow = true;
    headGroup.add(head);

    const beak = new THREE.Mesh(beakGeo, noseMat);
    beak.position.set(0, -0.015, 0.18);
    headGroup.add(beak);

    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.068, 0.03, 0.13);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(-0.068, 0.03, 0.13);
    headGroup.add(eyeL, eyeR);
    bodyGroup.add(headGroup);

    const flipL = new THREE.Mesh(flipperGeo, accentMat);
    flipL.position.set(0.22, 0.04, 0);
    flipL.rotation.z = -0.22;
    const flipR = new THREE.Mesh(flipperGeo, accentMat);
    flipR.position.set(-0.22, 0.04, 0);
    flipR.rotation.z = 0.22;
    bodyGroup.add(flipL, flipR);

    const footL = new THREE.Mesh(footGeo, noseMat);
    footL.position.set(0.095, -0.25, 0.04);
    const footR = new THREE.Mesh(footGeo, noseMat);
    footR.position.set(-0.095, -0.25, 0.04);
    bodyGroup.add(footL, footR);

    tailGroup.position.set(0, -0.14, -0.18);
    bodyGroup.add(tailGroup);
  } else {
    const isCat = petType === 'tekir' || petType === 'sarman';
    const isFox = petType === 'fox';
    const isGolden = petType === 'golden';

    const torsoGeo = new THREE.CapsuleGeometry(isCat ? 0.13 : 0.155, isCat ? 0.26 : 0.3, 8, 14);
    torsoGeo.rotateX(Math.PI * 0.5);
    const chestGeo = new THREE.SphereGeometry(isCat ? 0.12 : 0.145, 12, 10);
    const headGeo = new THREE.SphereGeometry(isCat ? 0.135 : 0.15, 14, 12);
    const snoutGeo = new THREE.BoxGeometry(isCat ? 0.09 : 0.11, isCat ? 0.065 : 0.08, isFox ? 0.16 : 0.11);
    const noseGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const eyeGeo = new THREE.SphereGeometry(0.024, 10, 10);
    const legGeo = new THREE.CylinderGeometry(0.04, 0.036, isCat ? 0.18 : 0.22, 8);
    const scarfGeo = new THREE.TorusGeometry(isCat ? 0.11 : 0.13, 0.03, 8, 18);
    const tailGeo = new THREE.CapsuleGeometry(isFox ? 0.068 : 0.036, isCat ? 0.26 : isFox ? 0.28 : 0.2, 6, 10);
    tailGeo.rotateX(Math.PI * 0.35);
    geometries.push(torsoGeo, chestGeo, headGeo, snoutGeo, noseGeo, eyeGeo, legGeo, scarfGeo, tailGeo);

    bodyGroup.position.y = isCat ? 0.26 : 0.31;

    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(torso);

    const chest = new THREE.Mesh(chestGeo, bellyMat);
    chest.position.set(0, -0.02, isCat ? 0.14 : 0.16);
    bodyGroup.add(chest);

    if (isCat) {
      const stripeGeo = new THREE.BoxGeometry(0.24, 0.03, 0.055);
      geometries.push(stripeGeo);
      for (let s = 0; s < 3; s++) {
        const stripe = new THREE.Mesh(stripeGeo, accentMat);
        stripe.position.set(0, 0.115, -0.1 + s * 0.1);
        bodyGroup.add(stripe);
      }
    }

    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.32;
    scarf.position.set(0, 0.06, isCat ? 0.19 : 0.21);
    bodyGroup.add(scarf);

    headGroup.position.set(0, 0.14, isCat ? 0.23 : 0.26);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.castShadow = true;
    headGroup.add(head);

    const snout = new THREE.Mesh(snoutGeo, bellyMat);
    snout.position.set(0, -0.038, isFox ? 0.16 : 0.125);
    headGroup.add(snout);

    const nose = new THREE.Mesh(noseGeo, noseMat);
    nose.position.set(0, -0.025, isFox ? 0.235 : 0.175);
    headGroup.add(nose);

    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(0.062, 0.022, 0.12);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(-0.062, 0.022, 0.12);
    headGroup.add(eyeL, eyeR);

    if (isGolden) {
      const floppyGeo = new THREE.BoxGeometry(0.06, 0.14, 0.09);
      geometries.push(floppyGeo);
      const l = new THREE.Mesh(floppyGeo, accentMat);
      l.position.set(0.14, -0.01, 0.01);
      l.rotation.z = -0.25;
      const r = new THREE.Mesh(floppyGeo, accentMat);
      r.position.set(-0.14, -0.01, 0.01);
      r.rotation.z = 0.25;
      headGroup.add(l, r);
    } else {
      const earGeo = new THREE.ConeGeometry(isFox ? 0.062 : 0.052, isFox ? 0.14 : 0.11, 4);
      geometries.push(earGeo);
      const l = new THREE.Mesh(earGeo, isFox ? accentMat : bodyMat);
      l.position.set(0.088, 0.135, 0.01);
      l.rotation.z = -0.22;
      const r = new THREE.Mesh(earGeo, isFox ? accentMat : bodyMat);
      r.position.set(-0.088, 0.135, 0.01);
      r.rotation.z = 0.22;
      headGroup.add(l, r);
    }
    bodyGroup.add(headGroup);

    const legOffsets: [number, number][] = [
      [0.085, 0.14],
      [-0.085, 0.14],
      [0.085, -0.15],
      [-0.085, -0.15],
    ];
    for (const [lx, lz] of legOffsets) {
      const legMesh = new THREE.Mesh(legGeo, isFox ? accentMat : bodyMat);
      legMesh.position.set(lx, -(isCat ? 0.16 : 0.18), lz);
      legMesh.castShadow = true;
      bodyGroup.add(legMesh);
    }

    tailGroup.position.set(0, 0.05, isCat ? -0.22 : -0.25);
    const tailMesh = new THREE.Mesh(
      tailGeo,
      petType === 'husky' ? accentMat : bodyMat
    );
    tailMesh.position.set(0, 0.09, -0.1);
    tailGroup.add(tailMesh);
    if (isFox || petType === 'husky') {
      const tipGeo = new THREE.SphereGeometry(isFox ? 0.06 : 0.04, 10, 10);
      geometries.push(tipGeo);
      const tip = new THREE.Mesh(tipGeo, bellyMat);
      tip.position.set(0, 0.18, -0.22);
      tailGroup.add(tip);
    }
    bodyGroup.add(tailGroup);
  }

  return { root, headGroup, tailGroup, isPenguin, geometries, materials };
}

function disposePreviewPetRig(rig: PreviewPetRig): void {
  for (const g of rig.geometries) g.dispose();
  for (const m of rig.materials) m.dispose();
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

interface TurntableRefs {
  avatarMesh: ChibiAvatarMesh | null;
  petContainer: THREE.Group | null;
  petRig: PreviewPetRig | null;
  petType: PetType;
}

const AvatarTurntableCanvas: React.FC<{ avatar: AvatarConfig; nickname: string }> = ({
  avatar,
  nickname,
}) => {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const refsRef = useRef<TurntableRefs>({
    avatarMesh: null,
    petContainer: null,
    petRig: null,
    petType: 'none',
  });
  const avatarRef = useRef<AvatarConfig>(avatar);
  avatarRef.current = avatar;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const scene = new THREE.Scene();

    const width = Math.max(220, host.clientWidth || 360);
    const height = Math.max(280, host.clientHeight || 420);

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0, 1.38, 4.35);
    camera.lookAt(0, 0.92, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.35));
    renderer.setSize(width, height);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.domElement.className = 'nc-lobby-stage-canvas';
    renderer.domElement.setAttribute('aria-label', '3D Avatar Önizleme — döndürmek için sürükle');
    host.appendChild(renderer.domElement);

    // Warm Editorial Studio Lighting (no neon slop)
    const hemi = new THREE.HemisphereLight('#fff4e2', '#1c242c', 0.95);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight('#ffecd2', 1.85);
    keyLight.position.set(3.2, 5.2, 4.1);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(512, 512);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 14;
    const d = 2.6;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#d4a259', 0.72);
    rimLight.position.set(-3.4, 2.8, -2.6);
    scene.add(rimLight);

    const fillLight = new THREE.DirectionalLight('#b7c9d4', 0.42);
    fillLight.position.set(-2.5, 1.5, 2.5);
    scene.add(fillLight);

    // Turntable group (user drags to rotate 360°)
    const turntable = new THREE.Group();
    scene.add(turntable);

    // Brushed slate & antique brass studio pedestal
    const stageDisposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[] } = {
      geometries: [],
      materials: [],
    };

    const baseGeo = new THREE.CylinderGeometry(1.18, 1.28, 0.14, 48);
    const baseMat = new THREE.MeshStandardMaterial({
      color: '#1b2027',
      roughness: 0.62,
      metalness: 0.25,
    });
    const baseMesh = new THREE.Mesh(baseGeo, baseMat);
    baseMesh.position.y = -0.07;
    baseMesh.receiveShadow = true;
    turntable.add(baseMesh);

    const rimGeo = new THREE.TorusGeometry(1.185, 0.022, 12, 64);
    rimGeo.rotateX(Math.PI / 2);
    const rimMat = new THREE.MeshStandardMaterial({
      color: '#d4a259',
      roughness: 0.34,
      metalness: 0.78,
    });
    const rimMesh = new THREE.Mesh(rimGeo, rimMat);
    rimMesh.position.y = -0.002;
    turntable.add(rimMesh);

    const topGeo = new THREE.CircleGeometry(1.12, 48);
    topGeo.rotateX(-Math.PI / 2);
    const topMat = new THREE.MeshStandardMaterial({
      color: '#252b34',
      roughness: 0.84,
      metalness: 0.08,
    });
    const topMesh = new THREE.Mesh(topGeo, topMat);
    topMesh.position.y = 0.002;
    topMesh.receiveShadow = true;
    turntable.add(topMesh);

    stageDisposables.geometries.push(baseGeo, rimGeo, topGeo);
    stageDisposables.materials.push(baseMat, rimMat, topMat);

    // Live Chibi Avatar Mesh
    const avatarMesh = new ChibiAvatarMesh(avatarRef.current);
    avatarMesh.group.position.set(-0.22, 0, 0.05);
    avatarMesh.group.rotation.y = 0.12;
    avatarMesh.setAnimation('idle');
    turntable.add(avatarMesh.group);

    // Dedicated Pet container right next to the avatar
    const petContainer = new THREE.Group();
    petContainer.position.set(0.68, 0, 0.26);
    petContainer.rotation.y = -0.28;
    turntable.add(petContainer);

    const refs = refsRef.current;
    refs.avatarMesh = avatarMesh;
    refs.petContainer = petContainer;

    if (avatarRef.current.pet !== 'none') {
      const rig = createPreviewPetRig(avatarRef.current.pet);
      petContainer.add(rig.root);
      refs.petRig = rig;
      refs.petType = avatarRef.current.pet;
      avatarMesh.group.position.x = -0.22;
    } else {
      refs.petRig = null;
      refs.petType = 'none';
      avatarMesh.group.position.x = 0;
    }

    // 360° pointer drag turntable interaction
    let yaw = 0.22;
    let targetYaw = 0.22;
    let isDragging = false;
    let lastX = 0;
    let idleSpinDelay = 0;
    let activePointerId: number | null = null;

    const onPointerDown = (e: PointerEvent) => {
      activePointerId = e.pointerId;
      isDragging = true;
      lastX = e.clientX;
      idleSpinDelay = 2.6;
      renderer.domElement.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!isDragging || activePointerId !== e.pointerId) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      targetYaw += dx * 0.011;
      idleSpinDelay = 2.6;
    };

    const onPointerUp = (e: PointerEvent) => {
      if (activePointerId !== e.pointerId) return;
      isDragging = false;
      activePointerId = null;
      try {
        renderer.domElement.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture was already released.
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerup', onPointerUp);
    renderer.domElement.addEventListener('pointercancel', onPointerUp);

    // Responsive sizing via ResizeObserver
    const resize = () => {
      const w = Math.max(200, host.clientWidth);
      const h = Math.max(240, host.clientHeight);
      camera.aspect = w / h;
      // Slightly zoom out on narrow portrait viewports so avatar + pet always fit cleanly
      camera.position.z = w < 340 ? 4.95 : w / h > 1.05 ? 4.05 : 4.35;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };

    const observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();

    let rafId = 0;
    let lastTime = performance.now();
    let lastRender = 0;
    let elapsed = 0;

    const animate = (now: number) => {
      rafId = window.requestAnimationFrame(animate);
      // Throttle turntable preview to ~30fps when idle (full 60fps while dragging) to keep lobby ultra-responsive
      const minInterval = isDragging ? 14 : 30;
      if (now - lastRender < minInterval) return;
      lastRender = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      elapsed += dt;

      if (!isDragging) {
        if (idleSpinDelay > 0) {
          idleSpinDelay -= dt;
        } else {
          targetYaw += dt * 0.24;
        }
      }

      yaw += (targetYaw - yaw) * Math.min(1, dt * 10);
      turntable.rotation.y = yaw;

      avatarMesh.update(dt, elapsed, 0);

      const petRig = refs.petRig;
      if (petRig) {
        if (petRig.isPenguin) {
          petRig.root.rotation.z = Math.sin(elapsed * 3.2) * 0.055;
          petRig.headGroup.rotation.y = Math.sin(elapsed * 1.4) * 0.16;
        } else {
          petRig.tailGroup.rotation.y = Math.sin(elapsed * 6.2) * 0.34;
          petRig.headGroup.rotation.y = Math.sin(elapsed * 1.1) * 0.14;
          petRig.headGroup.rotation.x = Math.sin(elapsed * 1.9) * 0.04;
        }
      }

      renderer.render(scene, camera);
    };

    rafId = window.requestAnimationFrame(animate);

    return () => {
      window.cancelAnimationFrame(rafId);
      observer.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('pointercancel', onPointerUp);

      if (refs.petRig) {
        petContainer.remove(refs.petRig.root);
        disposePreviewPetRig(refs.petRig);
        refs.petRig = null;
      }
      refs.petContainer = null;
      refs.petType = 'none';

      avatarMesh.dispose();
      refs.avatarMesh = null;

      for (const g of stageDisposables.geometries) g.dispose();
      for (const m of stageDisposables.materials) m.dispose();

      renderer.dispose();
      renderer.domElement.remove();
    };
  }, []);

  // Only rebuild 3D avatar mesh when visual 3D traits change (typing petName/title/nametagColor won't stutter!)
  const visualAvatarSig = useMemo(() => {
    const { petName: _pn, title: _t, nametagColor: _nc, pet: _p, ...meshFields } = avatar;
    return JSON.stringify(meshFields);
  }, [avatar]);

  // Push live avatar edits into the 3D scene immediately without remounting WebGL
  useEffect(() => {
    const refs = refsRef.current;
    if (refs.avatarMesh) {
      refs.avatarMesh.updateConfig(avatarRef.current);
      refs.avatarMesh.group.position.x = avatarRef.current.pet === 'none' ? 0 : -0.22;
    }
  }, [visualAvatarSig]);

  useEffect(() => {
    const refs = refsRef.current;
    if (refs.avatarMesh) {
      refs.avatarMesh.group.position.x = avatar.pet === 'none' ? 0 : -0.22;
    }
    if (refs.petContainer && refs.petType !== avatar.pet) {
      if (refs.petRig) {
        refs.petContainer.remove(refs.petRig.root);
        disposePreviewPetRig(refs.petRig);
        refs.petRig = null;
      }
      if (avatar.pet !== 'none') {
        const nextRig = createPreviewPetRig(avatar.pet);
        refs.petContainer.add(nextRig.root);
        refs.petRig = nextRig;
      }
      refs.petType = avatar.pet;
    }
  }, [avatar.pet]);

  const activePetOption = useMemo(
    () => PET_OPTIONS.find((p) => p.id === avatar.pet),
    [avatar.pet]
  );

  const displayPetName =
    avatar.pet !== 'none'
      ? avatar.petName.trim() || activePetOption?.defaultName || activePetOption?.label || ''
      : '';

  return (
    <div className="nc-lobby-stage">
      <div className="nc-lobby-stage-top">
        <span className="nc-lobby-stage-name" style={{ color: avatar.nametagColor }}>
          {nickname.trim() || 'Misafir'}
        </span>
        {avatar.title.trim() && (
          <span className="nc-lobby-stage-title">{avatar.title.trim()}</span>
        )}
      </div>

      <div ref={hostRef} className="nc-lobby-stage-mount" />

      <div className="nc-lobby-stage-bottom">
        <span className="nc-lobby-drag-hint">
          <RotateCw size={12} />
          360° Döndür
        </span>
        {displayPetName && (
          <span className="nc-lobby-pet-badge">
            <span>{PET_EMOJI[avatar.pet]}</span>
            <span>{displayPetName}</span>
          </span>
        )}
      </div>
    </div>
  );
};

export interface LandingLobbyProps {
  onJoin?: (payload: { password: string; nickname: string }) => void;
  onOpenAvatarStudio?: () => void;
}

export const LandingLobby: React.FC<LandingLobbyProps> = ({ onJoin }) => {
  const nickname = useGameStore((s) => s.nickname);
  const avatar = useGameStore((s) => s.avatar);
  const authError = useGameStore((s) => s.authError);
  const isConnecting = useGameStore((s) => s.isConnecting);
  const musicMuted = useGameStore((s) => s.musicMuted);
  const soundMuted = useGameStore((s) => s.soundMuted);
  const setNickname = useGameStore((s) => s.setNickname);
  const updateAvatarPatch = useGameStore((s) => s.updateAvatarPatch);
  const setAuthError = useGameStore((s) => s.setAuthError);
  const toggleMusicMuted = useGameStore((s) => s.toggleMusicMuted);
  const toggleSoundMuted = useGameStore((s) => s.toggleSoundMuted);

  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [tab, setTab] = useState<StudioTab>('face');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = nickname.trim();
    const cleanPass = password.trim();

    if (!cleanPass) {
      setAuthError('Lütfen NilfCon giriş şifresini yazın.');
      return;
    }
    if (cleanName.length < 2) {
      setAuthError('Lütfen en az 2 karakterli bir takma ad girin.');
      return;
    }

    setAuthError(null);
    if (onJoin) {
      onJoin({ password: cleanPass, nickname: cleanName });
    } else {
      getGameActions().onJoinPlaza?.({
        password: cleanPass,
        nickname: cleanName,
        avatar,
      });
    }
  };

  const handleRandomize = () => {
    const pet = pickRandom(PET_OPTIONS);
    const topColor = pickRandom(TOP_COLORS).value;
    const scarfColor = pickRandom(SCARF_COLORS).value;
    updateAvatarPatch({
      skinTone: pickRandom(SKIN_TONES).value,
      hairStyle: Math.floor(Math.random() * HAIR_STYLES.length),
      hairColor: pickRandom(HAIR_COLORS).value,
      eyeStyle: Math.floor(Math.random() * EYE_STYLES.length),
      eyeColor: pickRandom(EYE_COLORS).value,
      eyebrowStyle: Math.floor(Math.random() * EYEBROW_STYLES.length),
      beardStyle: Math.random() < 0.32 ? 1 + Math.floor(Math.random() * (BEARD_STYLES.length - 1)) : 0,
      glassesStyle: Math.random() < 0.35 ? 1 + Math.floor(Math.random() * (GLASSES_STYLES.length - 1)) : 0,
      blush: Math.random() < 0.8,
      hatStyle: Math.random() < 0.82 ? 1 + Math.floor(Math.random() * (HAT_STYLES.length - 1)) : 0,
      hatColor: pickRandom(HAT_COLORS).value,
      topStyle: Math.floor(Math.random() * TOP_STYLES.length),
      topColor,
      topAccent: scarfColor,
      bottomStyle: Math.floor(Math.random() * BOTTOM_STYLES.length),
      bottomColor: pickRandom(BOTTOM_COLORS).value,
      shoeColor: pickRandom(SHOE_COLORS).value,
      scarfStyle: Math.random() < 0.78 ? 1 + Math.floor(Math.random() * (SCARF_STYLES.length - 1)) : 0,
      scarfColor,
      backAccessory: Math.random() < 0.5 ? 1 + Math.floor(Math.random() * (BACK_ACCESSORIES.length - 1)) : 0,
      pet: pet.id,
      petName: avatar.petName.trim() || pet.defaultName,
      nametagColor: pickRandom(NAMETAG_COLORS).value,
      chibiScale: Number((0.94 + Math.random() * 0.12).toFixed(2)),
    });
  };

  const renderSwatches = (
    label: string,
    colors: ColorOption[],
    value: string,
    onChange: (hex: string) => void
  ) => (
    <div className="nc-lobby-field-group">
      <div className="nc-label">{label}</div>
      <div className="nc-swatch-row">
        {colors.map((c) => (
          <button
            key={`${label}-${c.value}`}
            type="button"
            title={c.label}
            aria-label={`${label} ${c.label}`}
            className={`nc-swatch ${value.toLowerCase() === c.value.toLowerCase() ? 'is-active' : ''}`}
            style={{ background: c.value }}
            onClick={() => onChange(c.value)}
          />
        ))}
      </div>
    </div>
  );

  const renderStyleGrid = (
    label: string,
    options: NamedOption[],
    selected: number,
    onSelect: (id: number) => void
  ) => (
    <div className="nc-lobby-field-group">
      <div className="nc-label">{label}</div>
      <div className="nc-lobby-style-grid">
        {options.map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`nc-btn nc-btn-sm ${selected === opt.id ? 'nc-btn-active' : 'nc-btn-ghost'}`}
            style={{ justifyContent: 'flex-start', padding: '0 8px', fontSize: 11.5 }}
            onClick={() => onSelect(opt.id)}
          >
            <span className="nc-mono" style={{ fontSize: 9.5, opacity: 0.6 }}>
              {String(opt.id + 1).padStart(2, '0')}
            </span>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{opt.label}</span>
          </button>
        ))}
      </div>
    </div>
  );

  return (
    <div className="nc-lobby nc-scroll" role="region" aria-label="NilfCon 2027 Giriş Ekranı">
      <div className="nc-lobby-split">
        {/* LEFT COLUMN: Editorial Crest + Login Form */}
        <form className="nc-lobby-left" onSubmit={handleSubmit} noValidate>
          <div className="nc-lobby-crest">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 6 }}>
              <div className="nc-eyebrow">Kuzey–Boğaz Kış Festivali</div>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className={`nc-btn nc-btn-sm ${musicMuted ? 'nc-btn-crimson' : 'nc-btn-ghost'}`}
                  title={musicMuted ? 'Müziği Aç' : 'Müziği Kapat'}
                  onClick={toggleMusicMuted}
                  style={{ padding: '0 9px', height: 28, fontSize: 11 }}
                >
                  <Music size={12} />
                  {musicMuted ? 'Müzik Kapalı' : 'Müzik Kapat'}
                </button>
                <button
                  type="button"
                  className={`nc-btn nc-btn-sm ${soundMuted ? 'nc-btn-crimson' : 'nc-btn-ghost'}`}
                  aria-label={soundMuted ? 'Sesi Aç' : 'Tüm Sesi Kapat'}
                  title={soundMuted ? 'Sesi Aç' : 'Tüm Sesi Kapat'}
                  onClick={toggleSoundMuted}
                  style={{ padding: '0 7px', height: 28 }}
                >
                  {soundMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                </button>
              </div>
            </div>
            <h1 className="nc-lobby-title">NilfCon · 2027</h1>
            <p className="nc-lobby-subtitle">Yılbaşı Meydanı &amp; Buluşma Alanı</p>
          </div>

          <div className="nc-lobby-form-fields">
            <div>
              <label htmlFor="nc-lobby-password" className="nc-label">
                Giriş Şifresi
              </label>
              <div className="nc-lobby-input-wrap">
                <Lock size={15} className="nc-lobby-input-icon is-brass" />
                <input
                  id="nc-lobby-password"
                  type={showPassword ? 'text' : 'password'}
                  className="nc-input"
                  style={{ paddingLeft: 34, paddingRight: 42 }}
                  placeholder="Meydan şifresini girin"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (authError) setAuthError(null);
                  }}
                />
                <button
                  type="button"
                  className="nc-lobby-pass-toggle"
                  aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="nc-lobby-nickname" className="nc-label">
                Takma Ad
              </label>
              <div className="nc-lobby-input-wrap">
                <User size={15} className="nc-lobby-input-icon" />
                <input
                  id="nc-lobby-nickname"
                  type="text"
                  maxLength={20}
                  className="nc-input"
                  style={{ paddingLeft: 34 }}
                  placeholder="Örn: Deniz, Kaan, Zeynep"
                  value={nickname}
                  onChange={(e) => {
                    setNickname(e.target.value);
                    if (authError) setAuthError(null);
                  }}
                />
              </div>
            </div>

            {authError && (
              <div className="nc-error-box" role="alert">
                <span>{authError}</span>
              </div>
            )}

            <button
              type="submit"
              className="nc-btn nc-btn-primary nc-lobby-enter-btn"
              disabled={isConnecting}
            >
              {isConnecting ? 'Bağlanıyor…' : 'Meydana Gir'}
            </button>
          </div>
        </form>

        {/* CENTER AREA: Big Live 360° 3D Chibi Avatar + Pet Turntable */}
        <div className="nc-lobby-center">
          <AvatarTurntableCanvas avatar={avatar} nickname={nickname} />
        </div>

        {/* RIGHT PANEL: Always-Open Full Avatar Stüdyosu */}
        <aside className="nc-lobby-studio" aria-label="Avatar Stüdyosu">
          <div className="nc-lobby-studio-head">
            <div>
              <div className="nc-eyebrow" style={{ fontSize: 9.5 }}>
                Canlı Tasarım
              </div>
              <h2 className="nc-lobby-studio-title">Avatar Stüdyosu</h2>
            </div>
            <button
              type="button"
              className="nc-btn nc-btn-sm nc-btn-ghost"
              onClick={handleRandomize}
              title="Rastgele görünüm oluştur"
            >
              <Shuffle size={13} />
              Rastgele
            </button>
          </div>

          <div className="nc-lobby-tabs nc-scroll" role="tablist" aria-label="Avatar Sekmeleri">
            {STUDIO_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                className={`nc-tab nc-lobby-tab ${tab === t.id ? 'nc-tab-active' : ''}`}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="nc-lobby-studio-body nc-scroll">
            {tab === 'face' && (
              <>
                {renderSwatches('Ten Rengi', SKIN_TONES, avatar.skinTone, (skinTone) =>
                  updateAvatarPatch({ skinTone })
                )}
                {renderStyleGrid('Saç Modeli', HAIR_STYLES, avatar.hairStyle, (hairStyle) =>
                  updateAvatarPatch({ hairStyle })
                )}
                {renderSwatches('Saç Rengi', HAIR_COLORS, avatar.hairColor, (hairColor) =>
                  updateAvatarPatch({ hairColor })
                )}
                {renderStyleGrid('Göz Stili', EYE_STYLES, avatar.eyeStyle, (eyeStyle) =>
                  updateAvatarPatch({ eyeStyle })
                )}
                {renderSwatches('Göz Rengi', EYE_COLORS, avatar.eyeColor, (eyeColor) =>
                  updateAvatarPatch({ eyeColor })
                )}
                {renderStyleGrid('Kaş Stili', EYEBROW_STYLES, avatar.eyebrowStyle, (eyebrowStyle) =>
                  updateAvatarPatch({ eyebrowStyle })
                )}
                {renderStyleGrid('Sakal & Bıyık', BEARD_STYLES, avatar.beardStyle, (beardStyle) =>
                  updateAvatarPatch({ beardStyle })
                )}
                <label className="nc-lobby-check">
                  <input
                    type="checkbox"
                    checked={avatar.blush}
                    onChange={(e) => updateAvatarPatch({ blush: e.target.checked })}
                  />
                  <span>Soğuktan kızarmış yanak allığı</span>
                </label>
              </>
            )}

            {tab === 'hat' && (
              <>
                {renderStyleGrid('Şapka & Başlık', HAT_STYLES, avatar.hatStyle, (hatStyle) =>
                  updateAvatarPatch({ hatStyle })
                )}
                {renderSwatches('Şapka Rengi', HAT_COLORS, avatar.hatColor, (hatColor) =>
                  updateAvatarPatch({ hatColor })
                )}
              </>
            )}

            {tab === 'outfit' && (
              <>
                {renderStyleGrid('Üst Kıyafet', TOP_STYLES, avatar.topStyle, (topStyle) =>
                  updateAvatarPatch({ topStyle })
                )}
                {renderSwatches('Üst Ana Renk', TOP_COLORS, avatar.topColor, (topColor) =>
                  updateAvatarPatch({ topColor })
                )}
                {renderSwatches('Üst Detay Rengi', TOP_COLORS, avatar.topAccent, (topAccent) =>
                  updateAvatarPatch({ topAccent })
                )}
                {renderStyleGrid('Alt Kıyafet', BOTTOM_STYLES, avatar.bottomStyle, (bottomStyle) =>
                  updateAvatarPatch({ bottomStyle })
                )}
                {renderSwatches('Alt Renk', BOTTOM_COLORS, avatar.bottomColor, (bottomColor) =>
                  updateAvatarPatch({ bottomColor })
                )}
                {renderSwatches('Ayakkabı Rengi', SHOE_COLORS, avatar.shoeColor, (shoeColor) =>
                  updateAvatarPatch({ shoeColor })
                )}
                <div className="nc-lobby-field-group">
                  <label htmlFor="nc-lobby-chibi-scale" className="nc-label">
                    Chibi Boyu: <span className="nc-mono">{avatar.chibiScale.toFixed(2)}x</span>
                  </label>
                  <input
                    id="nc-lobby-chibi-scale"
                    type="range"
                    className="nc-range"
                    min={0.92}
                    max={1.08}
                    step={0.01}
                    value={avatar.chibiScale}
                    style={{
                      ['--attr-min' as string]: 0.92,
                      ['--attr-max' as string]: 1.08,
                      ['--control-value' as string]: avatar.chibiScale,
                    }}
                    onChange={(e) => updateAvatarPatch({ chibiScale: Number(e.target.value) })}
                  />
                </div>
              </>
            )}

            {tab === 'accessory' && (
              <>
                {renderStyleGrid('Gözlük', GLASSES_STYLES, avatar.glassesStyle, (glassesStyle) =>
                  updateAvatarPatch({ glassesStyle })
                )}
                {renderStyleGrid('Atkı & Boyunluk', SCARF_STYLES, avatar.scarfStyle, (scarfStyle) =>
                  updateAvatarPatch({ scarfStyle })
                )}
                {renderSwatches('Atkı Rengi', SCARF_COLORS, avatar.scarfColor, (scarfColor) =>
                  updateAvatarPatch({ scarfColor })
                )}
                {renderStyleGrid(
                  'Sırt Aksesuarı',
                  BACK_ACCESSORIES,
                  avatar.backAccessory,
                  (backAccessory) => updateAvatarPatch({ backAccessory })
                )}
              </>
            )}

            {tab === 'pet' && (
              <>
                <div className="nc-lobby-field-group">
                  <div className="nc-label">Evcil Hayvan Seçimi</div>
                  <div className="nc-lobby-pet-grid">
                    {PET_OPTIONS.map((pet) => {
                      const active = avatar.pet === pet.id;
                      return (
                        <button
                          key={pet.id}
                          type="button"
                          className={`nc-lobby-pet-card ${active ? 'is-active' : ''}`}
                          onClick={() => {
                            const patch: Partial<AvatarConfig> = { pet: pet.id };
                            if (pet.id !== 'none' && !avatar.petName.trim()) {
                              patch.petName = pet.defaultName;
                            }
                            updateAvatarPatch(patch);
                          }}
                        >
                          <span className="nc-lobby-pet-icon" aria-hidden="true">
                            {PET_EMOJI[pet.id]}
                          </span>
                          <span className="nc-lobby-pet-name">{pet.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="nc-lobby-field-group">
                  <label htmlFor="nc-lobby-pet-name" className="nc-label">
                    Evcil Hayvan İsmi
                  </label>
                  <input
                    id="nc-lobby-pet-name"
                    type="text"
                    maxLength={16}
                    className="nc-input"
                    disabled={avatar.pet === 'none'}
                    placeholder={
                      avatar.pet === 'none'
                        ? 'Önce bir evcil hayvan seç'
                        : 'Örn: Pamuk, Boncuk, Kar, Fındık'
                    }
                    value={avatar.petName}
                    onChange={(e) => updateAvatarPatch({ petName: e.target.value })}
                  />
                </div>
              </>
            )}

            {tab === 'nametag' && (
              <>
                {renderSwatches(
                  'İsim Etiketi Rengi',
                  NAMETAG_COLORS,
                  avatar.nametagColor,
                  (nametagColor) => updateAvatarPatch({ nametagColor })
                )}

                <div className="nc-lobby-field-group">
                  <label htmlFor="nc-lobby-title-input" className="nc-label">
                    Özel Ünvan (İsteğe bağlı)
                  </label>
                  <input
                    id="nc-lobby-title-input"
                    type="text"
                    maxLength={28}
                    className="nc-input"
                    placeholder="Boş bırakılabilir"
                    value={avatar.title}
                    onChange={(e) => updateAvatarPatch({ title: e.target.value })}
                  />
                </div>

                <div className="nc-lobby-field-group">
                  <div className="nc-label">Ünvan Önerileri</div>
                  <div className="nc-lobby-title-chips">
                    <button
                      type="button"
                      className={`nc-btn nc-btn-sm ${avatar.title === '' ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                      onClick={() => updateAvatarPatch({ title: '' })}
                    >
                      Yok
                    </button>
                    {STUDIO_TITLES.map((t) => (
                      <button
                        key={t}
                        type="button"
                        className={`nc-btn nc-btn-sm ${avatar.title === t ? 'nc-btn-active' : 'nc-btn-ghost'}`}
                        onClick={() => updateAvatarPatch({ title: t })}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
};
