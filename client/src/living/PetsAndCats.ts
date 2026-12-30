import * as THREE from 'three';
import type { PetType, Vec3 } from '@nilfcon/shared';

interface PetRig {
  root: THREE.Group;
  bodyGroup: THREE.Group;
  chestMesh: THREE.Object3D;
  headGroup: THREE.Group;
  tailGroup: THREE.Group;
  earL: THREE.Object3D | null;
  earR: THREE.Object3D | null;
  earBaseZ: number;
  baseBodyY: number;
  baseHeadPos: THREE.Vector3;
  legs: THREE.Object3D[];
  isPenguin: boolean;
  geometries: THREE.BufferGeometry[];
  materials: THREE.Material[];
}

interface EarTwitchState {
  cooldown: number;
  age: number;
  duration: number;
  side: -1 | 0 | 1; // -1 left, 1 right, 0 both
}

interface OwnerPetEntry {
  ownerId: string;
  petType: Exclude<PetType, 'none'>;
  petName: string;
  rig: PetRig;
  labelSprite: THREE.Sprite;
  labelTex: THREE.CanvasTexture;
  pos: THREE.Vector3;
  yaw: number;
  targetPos: THREE.Vector3;
  targetOwnerYaw: number;
  sitBlend: number;
  runBlend: number;
  walkPhase: number;
  breathPhase: number;
  earTwitch: EarTwitchState;
  loveTimer: number;
  lastSeenAt: number;
}

interface PlazaCatEntry {
  rig: PetRig;
  anchor: THREE.Vector3;
  pos: THREE.Vector3;
  target: THREE.Vector3;
  yaw: number;
  state: 'sleep' | 'walk' | 'sit';
  stateTimer: number;
  walkPhase: number;
  sitBlend: number;
  sleepBlend: number;
  purrPhase: number;
  earTwitch: EarTwitchState;
}

interface HeartParticle {
  active: boolean;
  kind: 0 | 1; // 0 = floating heart, 1 = golden sparkle star
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  age: number;
  maxAge: number;
  phase: number;
  size: number;
}

const MAX_HEARTS = 140;

const HEART_VERT = /* glsl */ `
attribute float aAlpha;
attribute float aKind;
attribute float aSize;
varying float vAlpha;
varying float vKind;

void main() {
  vAlpha = aAlpha;
  vKind = aKind;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = clamp(aSize * (250.0 / max(1.5, -mv.z)), 7.0, 34.0);
  gl_Position = projectionMatrix * mv;
}
`;

const HEART_FRAG = /* glsl */ `
varying float vAlpha;
varying float vKind;

void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;

  if (vKind > 0.5) {
    // 4-point Editorial Craft golden sparkle star (#D4A259 -> #FFF4D2)
    vec2 ap = abs(p);
    float star = exp(-ap.x * 8.5) * exp(-ap.y * 2.2) + exp(-ap.y * 8.5) * exp(-ap.x * 2.2);
    float core = exp(-dot(p, p) * 9.0);
    float mask = clamp(star * 0.95 + core, 0.0, 1.0);
    if (mask < 0.06) discard;
    vec3 col = mix(vec3(0.83, 0.64, 0.35), vec3(1.0, 0.96, 0.84), clamp(core + star * 0.45, 0.0, 1.0));
    gl_FragColor = vec4(col, mask * vAlpha);
    return;
  }

  // Crisp SDF heart with warm crimson-rose editorial gradient & soft sheen
  p.y = -p.y;
  p.y += 0.16;
  p.x *= 1.14;
  float a = p.x * p.x + pow(p.y - sqrt(max(0.0, abs(p.x)) * 0.85), 2.0);
  if (a > 0.44) discard;
  float edge = smoothstep(0.44, 0.22, a);
  float sheen = exp(-dot(p - vec2(-0.18, 0.14), p - vec2(-0.18, 0.14)) * 18.0) * 0.45;
  vec3 col = mix(vec3(0.76, 0.25, 0.21), vec3(1.0, 0.58, 0.66), clamp(p.y + 0.55, 0.0, 1.0));
  col += vec3(1.0, 0.92, 0.88) * sheen;
  gl_FragColor = vec4(col, edge * vAlpha);
}
`;

interface SpeciesPalette {
  body: number;
  belly: number;
  accent: number;
  nose: number;
  earInner: number;
  scarf: number;
  scale: number;
}

const SPECIES_PALETTES: Record<Exclude<PetType, 'none'>, SpeciesPalette> = {
  tekir: { body: 0x7c7872, belly: 0xd9d2c5, accent: 0x3b3834, nose: 0xd48b84, earInner: 0xe3aba5, scarf: 0xc24136, scale: 0.92 },
  sarman: { body: 0xd98e3d, belly: 0xf4e3c1, accent: 0xa65f21, nose: 0xd88880, earInner: 0xebb09f, scarf: 0x2d5447, scale: 0.94 },
  golden: { body: 0xd9a75a, belly: 0xf0d6a2, accent: 0xb88136, nose: 0x26201c, earInner: 0xa87638, scarf: 0xc24136, scale: 1.08 },
  husky: { body: 0x5c6875, belly: 0xf2f4f7, accent: 0x2c343d, nose: 0x1e2124, earInner: 0xcfa9a5, scarf: 0x2d5447, scale: 1.12 },
  fox: { body: 0xc85828, belly: 0xf4ede4, accent: 0x2b2421, nose: 0x1c1816, earInner: 0x332924, scarf: 0xd4a259, scale: 0.98 },
  penguin: { body: 0x26313d, belly: 0xf2f5f8, accent: 0x181f28, nose: 0xe89b32, earInner: 0xf5cf6b, scarf: 0xc24136, scale: 0.96 },
};

function makeEarTwitchState(): EarTwitchState {
  return {
    cooldown: 1.4 + Math.random() * 3.2,
    age: 0,
    duration: 0.24,
    side: 1,
  };
}

function createPetRig(petType: Exclude<PetType, 'none'>): PetRig {
  const pal = SPECIES_PALETTES[petType];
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
  const legs: THREE.Object3D[] = [];
  let earL: THREE.Object3D | null = null;
  let earR: THREE.Object3D | null = null;
  let earBaseZ = 0.22;
  let chestMesh: THREE.Object3D;
  let baseBodyY = 0.28;
  const baseHeadPos = new THREE.Vector3();

  const isPenguin = petType === 'penguin';

  if (isPenguin) {
    // Adorable waddling winter penguin chick
    const torsoGeo = new THREE.CapsuleGeometry(0.20, 0.24, 8, 14);
    const bellyGeo = new THREE.SphereGeometry(0.175, 12, 10);
    const headGeo = new THREE.SphereGeometry(0.155, 12, 10);
    const beakGeo = new THREE.ConeGeometry(0.045, 0.12, 6);
    beakGeo.rotateX(Math.PI * 0.5);
    const flipperGeo = new THREE.BoxGeometry(0.06, 0.26, 0.12);
    const footGeo = new THREE.BoxGeometry(0.11, 0.045, 0.16);
    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const scarfGeo = new THREE.TorusGeometry(0.145, 0.036, 8, 16);
    geometries.push(torsoGeo, bellyGeo, headGeo, beakGeo, flipperGeo, footGeo, eyeGeo, scarfGeo);

    baseBodyY = 0.28;
    bodyGroup.position.y = baseBodyY;
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(torso);

    const belly = new THREE.Mesh(bellyGeo, bellyMat);
    belly.scale.set(0.86, 1.15, 0.72);
    belly.position.set(0, -0.02, 0.11);
    bodyGroup.add(belly);
    chestMesh = belly;

    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.5;
    scarf.position.y = 0.19;
    bodyGroup.add(scarf);

    baseHeadPos.set(0, 0.29, 0.01);
    headGroup.position.copy(baseHeadPos);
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
    legs.push(footL, footR, flipL, flipR);

    tailGroup.position.set(0, -0.14, -0.18);
    bodyGroup.add(tailGroup);
  } else {
    // Stylized quadruped (cats, golden pup, husky, winter fox)
    const isCat = petType === 'tekir' || petType === 'sarman';
    const isFox = petType === 'fox';
    const isGolden = petType === 'golden';

    const torsoGeo = new THREE.CapsuleGeometry(isCat ? 0.13 : 0.155, isCat ? 0.26 : 0.30, 8, 12);
    torsoGeo.rotateX(Math.PI * 0.5);
    const chestGeo = new THREE.SphereGeometry(isCat ? 0.12 : 0.145, 10, 8);
    const headGeo = new THREE.SphereGeometry(isCat ? 0.135 : 0.15, 12, 10);
    const snoutGeo = new THREE.BoxGeometry(isCat ? 0.09 : 0.11, isCat ? 0.065 : 0.08, isFox ? 0.16 : 0.11);
    const noseGeo = new THREE.SphereGeometry(0.024, 6, 6);
    const eyeGeo = new THREE.SphereGeometry(0.024, 8, 8);
    const legGeo = new THREE.CylinderGeometry(0.04, 0.036, isCat ? 0.18 : 0.22, 8);
    const scarfGeo = new THREE.TorusGeometry(isCat ? 0.11 : 0.13, 0.03, 8, 16);
    const tailGeo = new THREE.CapsuleGeometry(isFox ? 0.068 : 0.036, isCat ? 0.26 : isFox ? 0.28 : 0.20, 6, 8);
    tailGeo.rotateX(Math.PI * 0.35);

    geometries.push(torsoGeo, chestGeo, headGeo, snoutGeo, noseGeo, eyeGeo, legGeo, scarfGeo, tailGeo);

    baseBodyY = isCat ? 0.26 : 0.31;
    bodyGroup.position.y = baseBodyY;

    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(torso);

    const chest = new THREE.Mesh(chestGeo, bellyMat);
    chest.position.set(0, -0.02, isCat ? 0.14 : 0.16);
    bodyGroup.add(chest);
    chestMesh = chest;

    // Tabby stripes for tekir & sarman
    if (isCat) {
      const stripeGeo = new THREE.BoxGeometry(0.24, 0.03, 0.055);
      geometries.push(stripeGeo);
      for (let s = 0; s < 3; s++) {
        const stripe = new THREE.Mesh(stripeGeo, accentMat);
        stripe.position.set(0, 0.115, -0.1 + s * 0.1);
        bodyGroup.add(stripe);
      }
    }

    // Festive knitted winter scarf collar
    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.32;
    scarf.position.set(0, 0.06, isCat ? 0.19 : 0.21);
    bodyGroup.add(scarf);

    // Head
    baseHeadPos.set(0, 0.14, isCat ? 0.23 : 0.26);
    headGroup.position.copy(baseHeadPos);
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

    // Ears
    if (isGolden) {
      // Floppy golden retriever ears
      earBaseZ = 0.25;
      const floppyGeo = new THREE.BoxGeometry(0.06, 0.14, 0.09);
      geometries.push(floppyGeo);
      const l = new THREE.Mesh(floppyGeo, accentMat);
      l.position.set(0.14, -0.01, 0.01);
      l.rotation.z = -earBaseZ;
      const r = new THREE.Mesh(floppyGeo, accentMat);
      r.position.set(-0.14, -0.01, 0.01);
      r.rotation.z = earBaseZ;
      headGroup.add(l, r);
      earL = l;
      earR = r;
    } else {
      // Pointed alert ears (cats, husky, fox)
      earBaseZ = 0.22;
      const earGeo = new THREE.ConeGeometry(isFox ? 0.062 : 0.052, isFox ? 0.14 : 0.11, 4);
      geometries.push(earGeo);
      const l = new THREE.Mesh(earGeo, isFox ? accentMat : bodyMat);
      l.position.set(0.088, 0.135, 0.01);
      l.rotation.z = -earBaseZ;
      const r = new THREE.Mesh(earGeo, isFox ? accentMat : bodyMat);
      r.position.set(-0.088, 0.135, 0.01);
      r.rotation.z = earBaseZ;
      headGroup.add(l, r);
      earL = l;
      earR = r;
    }

    bodyGroup.add(headGroup);

    // 4 animated legs
    const legOffsets: [number, number][] = [
      [0.085, 0.14],
      [-0.085, 0.14],
      [0.085, -0.15],
      [-0.085, -0.15],
    ];
    for (const [lx, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, -0.08, lz);
      const legMesh = new THREE.Mesh(legGeo, isFox ? accentMat : bodyMat);
      legMesh.position.y = -(isCat ? 0.08 : 0.10);
      legMesh.castShadow = true;
      pivot.add(legMesh);
      bodyGroup.add(pivot);
      legs.push(pivot);
    }

    // Articulated wagging tail
    tailGroup.position.set(0, 0.05, isCat ? -0.22 : -0.25);
    const tailMesh = new THREE.Mesh(tailGeo, isFox ? bodyMat : petType === 'husky' ? accentMat : bodyMat);
    tailMesh.position.set(0, 0.09, -0.10);
    tailGroup.add(tailMesh);
    if (isFox || petType === 'husky') {
      const tipGeo = new THREE.SphereGeometry(isFox ? 0.06 : 0.04, 8, 8);
      geometries.push(tipGeo);
      const tip = new THREE.Mesh(tipGeo, bellyMat);
      tip.position.set(0, 0.18, -0.22);
      tailGroup.add(tip);
    }
    bodyGroup.add(tailGroup);
  }

  return {
    root,
    bodyGroup,
    chestMesh,
    headGroup,
    tailGroup,
    earL,
    earR,
    earBaseZ,
    baseBodyY,
    baseHeadPos,
    legs,
    isPenguin,
    geometries,
    materials,
  };
}

function disposePetRig(rig: PetRig): void {
  for (const g of rig.geometries) g.dispose();
  for (const m of rig.materials) m.dispose();
}

function makePetLabelTexture(name: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  ctx.font = '600 24px system-ui, -apple-system, sans-serif';
  const text = name.slice(0, 18);
  const w = Math.min(240, Math.max(88, ctx.measureText(text).width + 32));
  const x = (canvas.width - w) * 0.5;

  ctx.fillStyle = 'rgba(20, 23, 28, 0.78)';
  ctx.beginPath();
  ctx.roundRect(x, 12, w, 40, 20);
  ctx.fill();

  ctx.strokeStyle = 'rgba(212, 162, 89, 0.78)';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.fillStyle = '#F4EFE6';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, canvas.width * 0.5, 32);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export class PetsAndCats {
  private readonly scene: THREE.Scene;
  private readonly group: THREE.Group;
  private readonly ownerPets = new Map<string, OwnerPetEntry>();
  private readonly plazaCats: PlazaCatEntry[] = [];

  // Love heart & golden sparkle particle pool
  private readonly heartPoints: THREE.Points<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly heartPosArr: Float32Array;
  private readonly heartAlphaArr: Float32Array;
  private readonly heartKindArr: Float32Array;
  private readonly heartSizeArr: Float32Array;
  private readonly hearts: HeartParticle[] = [];
  private heartCursor = 0;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'nilfcon_pets_and_cats';
    this.scene.add(this.group);

    // Heart & sparkle burst points
    this.heartPosArr = new Float32Array(MAX_HEARTS * 3);
    this.heartAlphaArr = new Float32Array(MAX_HEARTS);
    this.heartKindArr = new Float32Array(MAX_HEARTS);
    this.heartSizeArr = new Float32Array(MAX_HEARTS);
    for (let i = 0; i < MAX_HEARTS; i++) {
      this.heartPosArr[i * 3 + 1] = -999;
      this.hearts.push({
        active: false,
        kind: 0,
        pos: new THREE.Vector3(0, -999, 0),
        vel: new THREE.Vector3(),
        age: 0,
        maxAge: 1.4,
        phase: Math.random() * Math.PI * 2,
        size: 1.0,
      });
    }
    const heartGeo = new THREE.BufferGeometry();
    heartGeo.setAttribute('position', new THREE.BufferAttribute(this.heartPosArr, 3));
    heartGeo.setAttribute('aAlpha', new THREE.BufferAttribute(this.heartAlphaArr, 1));
    heartGeo.setAttribute('aKind', new THREE.BufferAttribute(this.heartKindArr, 1));
    heartGeo.setAttribute('aSize', new THREE.BufferAttribute(this.heartSizeArr, 1));
    const heartMat = new THREE.ShaderMaterial({
      vertexShader: HEART_VERT,
      fragmentShader: HEART_FRAG,
      transparent: true,
      depthWrite: false,
    });
    this.heartPoints = new THREE.Points(heartGeo, heartMat);
    this.heartPoints.frustumCulled = false;
    this.heartPoints.renderOrder = 6;
    this.group.add(this.heartPoints);

    // Spawn 5 autonomous plaza cats resting/wandering lazily near kahvehane veranda, benches & fire pit
    const catSpots: { x: number; z: number; kind: 'tekir' | 'sarman'; state: 'sleep' | 'sit' | 'walk' }[] = [
      { x: -23.5, z: -2.2, kind: 'tekir', state: 'sleep' }, // Kahvehane veranda left
      { x: -22.8, z: 3.6, kind: 'sarman', state: 'sit' }, // Kahvehane veranda right
      { x: -10.8, z: 11.4, kind: 'tekir', state: 'walk' }, // West plaza bench
      { x: 10.6, z: 10.8, kind: 'sarman', state: 'sleep' }, // East plaza bench
      { x: -12.4, z: -10.5, kind: 'sarman', state: 'sit' }, // Near fire pit warmth
    ];

    for (const s of catSpots) {
      const rig = createPetRig(s.kind);
      rig.root.position.set(s.x, 0, s.z);
      const yaw = Math.random() * Math.PI * 2;
      rig.root.rotation.y = yaw;
      this.group.add(rig.root);

      this.plazaCats.push({
        rig,
        anchor: new THREE.Vector3(s.x, 0, s.z),
        pos: new THREE.Vector3(s.x, 0, s.z),
        target: new THREE.Vector3(s.x, 0, s.z),
        yaw,
        state: s.state,
        stateTimer: 4 + Math.random() * 8,
        walkPhase: Math.random() * Math.PI * 2,
        sitBlend: s.state === 'sit' ? 1 : 0,
        sleepBlend: s.state === 'sleep' ? 1 : 0,
        purrPhase: Math.random() * Math.PI * 2,
        earTwitch: makeEarTwitchState(),
      });
    }
  }

  public syncOwnerPet(
    ownerId: string,
    pet: PetType,
    petName: string,
    ownerPos: Vec3,
    ownerRotY: number
  ): void {
    if (pet === 'none') {
      this.removeOwnerPet(ownerId);
      return;
    }

    const cleanName = (petName || 'Dost').trim() || 'Dost';
    // Behind-and-side follow offset relative to owner orientation
    const sideX = Math.cos(ownerRotY) * 1.15 - Math.sin(ownerRotY) * 0.95;
    const sideZ = -Math.sin(ownerRotY) * 1.15 - Math.cos(ownerRotY) * 0.95;
    const desiredX = ownerPos.x + sideX;
    const desiredZ = ownerPos.z + sideZ;

    const existing = this.ownerPets.get(ownerId);
    if (existing && existing.petType === pet) {
      existing.targetPos.set(desiredX, ownerPos.y, desiredZ);
      existing.targetOwnerYaw = ownerRotY;
      existing.lastSeenAt = performance.now();
      if (existing.petName !== cleanName) {
        existing.petName = cleanName;
        existing.labelTex.dispose();
        const newTex = makePetLabelTexture(cleanName);
        existing.labelTex = newTex;
        existing.labelSprite.material.map = newTex;
        existing.labelSprite.material.needsUpdate = true;
      }
      return;
    }

    if (existing) {
      this.removeOwnerPet(ownerId);
    }

    const rig = createPetRig(pet);
    rig.root.position.set(desiredX, ownerPos.y, desiredZ);
    rig.root.rotation.y = ownerRotY;

    const labelTex = makePetLabelTexture(cleanName);
    const labelMat = new THREE.SpriteMaterial({
      map: labelTex,
      transparent: true,
      depthWrite: false,
    });
    const labelSprite = new THREE.Sprite(labelMat);
    labelSprite.scale.set(1.25, 0.31, 1);
    labelSprite.position.set(0, pet === 'penguin' ? 0.92 : 0.86, 0);
    rig.root.add(labelSprite);

    this.group.add(rig.root);

    this.ownerPets.set(ownerId, {
      ownerId,
      petType: pet,
      petName: cleanName,
      rig,
      labelSprite,
      labelTex,
      pos: new THREE.Vector3(desiredX, ownerPos.y, desiredZ),
      yaw: ownerRotY,
      targetPos: new THREE.Vector3(desiredX, ownerPos.y, desiredZ),
      targetOwnerYaw: ownerRotY,
      sitBlend: 0,
      runBlend: 0,
      walkPhase: Math.random() * Math.PI * 2,
      breathPhase: Math.random() * Math.PI * 2,
      earTwitch: makeEarTwitchState(),
      loveTimer: 0,
      lastSeenAt: performance.now(),
    });
  }

  public removeOwnerPet(ownerId: string): void {
    const entry = this.ownerPets.get(ownerId);
    if (!entry) return;
    this.group.remove(entry.rig.root);
    entry.labelSprite.material.dispose();
    entry.labelTex.dispose();
    disposePetRig(entry.rig);
    this.ownerPets.delete(ownerId);
  }

  public triggerLoveBurst(ownerId: string): void {
    const entry = this.ownerPets.get(ownerId);
    if (!entry) return;
    entry.loveTimer = 1.85;
    this.spawnHearts(entry.pos.x, entry.pos.y + 0.72, entry.pos.z, 10, 10);
  }

  private spawnHearts(x: number, y: number, z: number, heartCount: number, sparkleCount = 8): void {
    const total = heartCount + sparkleCount;
    for (let i = 0; i < total; i++) {
      const isSparkle = i >= heartCount;
      const idx = this.heartCursor;
      this.heartCursor = (this.heartCursor + 1) % MAX_HEARTS;
      const h = this.hearts[idx];
      h.active = true;
      h.kind = isSparkle ? 1 : 0;

      const angle = (i / Math.max(1, total)) * Math.PI * 2 + Math.random() * 0.6;
      const radius = isSparkle ? 0.25 + Math.random() * 0.45 : 0.14 + Math.random() * 0.34;
      h.pos.set(
        x + Math.cos(angle) * radius,
        y + Math.random() * 0.28,
        z + Math.sin(angle) * radius
      );
      const radialSpeed = isSparkle ? 0.55 + Math.random() * 0.55 : 0.35 + Math.random() * 0.45;
      h.vel.set(
        Math.cos(angle) * radialSpeed,
        isSparkle ? 1.3 + Math.random() * 0.95 : 1.05 + Math.random() * 0.85,
        Math.sin(angle) * radialSpeed
      );
      h.age = 0;
      h.maxAge = isSparkle ? 0.95 + Math.random() * 0.55 : 1.35 + Math.random() * 0.6;
      h.phase = Math.random() * Math.PI * 2;
      h.size = isSparkle ? 0.78 + Math.random() * 0.5 : 0.92 + Math.random() * 0.42;
    }
  }

  private stepEarTwitch(state: EarTwitchState, dt: number, excited: boolean): { left: number; right: number } {
    if (state.cooldown > 0) {
      state.cooldown -= dt * (excited ? 1.8 : 1.0);
      if (state.cooldown <= 0) {
        state.age = 0;
        state.duration = 0.22 + Math.random() * 0.14;
        const r = Math.random();
        state.side = r < 0.42 ? -1 : r < 0.84 ? 1 : 0;
      }
      return { left: 0, right: 0 };
    }

    state.age += dt;
    if (state.age >= state.duration) {
      state.cooldown = 1.6 + Math.random() * 3.8;
      return { left: 0, right: 0 };
    }

    // Quick double-flick envelope: sharp flick back then springy settle
    const u = state.age / state.duration;
    const flick = Math.sin(u * Math.PI) * (1 + 0.35 * Math.sin(u * Math.PI * 3));
    return {
      left: state.side <= 0 ? flick : 0,
      right: state.side >= 0 ? flick : 0,
    };
  }

  private animateRig(
    rig: PetRig,
    speed: number,
    sitBlend: number,
    runBlend: number,
    sleepBlend: number,
    walkPhase: number,
    time: number,
    dt: number,
    earTwitch: EarTwitchState,
    isExcited: boolean
  ): void {
    const awakeFactor = 1 - sleepBlend;

    // 1. Lively breathing chest bob (awake rhythmic breath + deeper cozy sleeping purr)
    const breathRate = THREE.MathUtils.lerp(3.2 + runBlend * 2.4, 1.9, sleepBlend);
    const breathWave = Math.sin(time * breathRate);
    const breathAmp = THREE.MathUtils.lerp(0.024 + runBlend * 0.012, 0.044, sleepBlend);
    const chestBreathY = breathWave * breathAmp;

    // 2. Walk bounce + happy hop-bounce when owner runs + love burst joy hop
    const walkBounce = speed > 0.2 ? Math.abs(Math.sin(walkPhase)) * (rig.isPenguin ? 0.045 : 0.05) * awakeFactor : 0;
    const happyRunHop =
      runBlend > 0.02
        ? Math.pow(Math.abs(Math.sin(walkPhase * 0.95)), 0.85) * (rig.isPenguin ? 0.095 : 0.125) * runBlend * awakeFactor
        : 0;
    const exciteHop = isExcited ? Math.abs(Math.sin(time * 12.5)) * 0.15 : 0;

    // 3. Body vertical placement & posture (curled-up cozy drop for sleeping cats)
    const sleepDrop = sleepBlend * 0.115;
    const sitDrop = sitBlend * 0.055 * awakeFactor;
    const breathBobY = breathWave * (0.008 + sleepBlend * 0.006);

    rig.bodyGroup.position.y = rig.baseBodyY - sitDrop - sleepDrop + walkBounce + happyRunHop + exciteHop + breathBobY;

    // Pitch rock during happy running gallop, gentle sit lean, curled flat when sleeping
    const runPitch = Math.cos(walkPhase * 0.95) * 0.13 * runBlend * awakeFactor;
    rig.bodyGroup.rotation.x = -sitBlend * 0.24 * awakeFactor + runPitch;

    // Breathing scale on body & chest (cozy wider curl when sleeping)
    rig.bodyGroup.scale.set(
      1 + chestBreathY * 0.45 + sleepBlend * 0.09,
      1 + chestBreathY - sleepBlend * 0.08,
      1 + chestBreathY * 0.35 - sleepBlend * 0.10
    );
    if (rig.isPenguin) {
      rig.chestMesh.scale.set(0.86 * (1 + chestBreathY * 1.1), 1.15 * (1 + chestBreathY * 0.8), 0.72 * (1 + chestBreathY * 1.4));
    } else {
      rig.chestMesh.scale.set(1 + chestBreathY * 1.2, 1 + chestBreathY * 1.4, 1 + chestBreathY * 1.4);
    }

    // 4. Legs / flippers animation (with cozy tucked paws when sleeping)
    if (rig.isPenguin) {
      const waddleAmp = 0.16 + runBlend * 0.11;
      rig.bodyGroup.rotation.z = speed > 0.2 ? Math.sin(walkPhase) * waddleAmp : 0;
      if (rig.legs.length >= 4) {
        const stride = Math.sin(walkPhase) * (0.4 + runBlend * 0.25) * Math.min(1, speed);
        rig.legs[0].rotation.x = stride;
        rig.legs[1].rotation.x = -stride;
        const flapBonus = isExcited
          ? 0.48 + Math.sin(time * 16) * 0.22
          : runBlend * (0.28 + Math.abs(Math.sin(walkPhase)) * 0.24) + Math.abs(Math.sin(walkPhase)) * 0.16;
        rig.legs[2].rotation.z = -0.22 - flapBonus;
        rig.legs[3].rotation.z = 0.22 + flapBonus;
      }
    } else {
      // Gentle curled side lean when sleeping
      rig.bodyGroup.rotation.z = sleepBlend * 0.14;
      const moveAmp = (0.58 + runBlend * 0.26) * Math.min(1, speed / 2.2) * (1 - sitBlend) * awakeFactor;
      // Blend from diagonal trot to playful bounding gallop when running fast
      const swingA = Math.sin(walkPhase) * moveAmp;
      const gallopFront = Math.sin(walkPhase) * moveAmp;
      const gallopBack = Math.sin(walkPhase + Math.PI * 0.85) * moveAmp;
      if (rig.legs.length === 4) {
        const fL = THREE.MathUtils.lerp(swingA, gallopFront, runBlend * 0.7);
        const fR = THREE.MathUtils.lerp(-swingA, gallopFront * 0.9, runBlend * 0.7);
        const bL = THREE.MathUtils.lerp(-swingA, gallopBack, runBlend * 0.7);
        const bR = THREE.MathUtils.lerp(swingA, gallopBack * 0.9, runBlend * 0.7);

        // Tuck legs snugly underneath torso when curled up asleep
        rig.legs[0].rotation.x = THREE.MathUtils.lerp(fL, -1.25, sleepBlend);
        rig.legs[1].rotation.x = THREE.MathUtils.lerp(fR, -1.25, sleepBlend);
        rig.legs[2].rotation.x = THREE.MathUtils.lerp(bL, 1.18, sleepBlend);
        rig.legs[3].rotation.x = THREE.MathUtils.lerp(bR, 1.18, sleepBlend);
      }
    }

    // 5. Articulated tail: joyful high wag when running/excited, wrapped cozily around flank when sleeping
    const wagSpeed = isExcited ? 16.5 : runBlend > 0.2 ? 13.5 : speed > 0.2 ? 9.5 : 4.2;
    const wagAmp = isExcited ? 0.56 : runBlend > 0.2 ? 0.44 : speed > 0.2 ? 0.34 : 0.22;
    const awakeTailY = Math.sin(time * wagSpeed) * wagAmp;
    const sleepTailWrapY = 1.32 + Math.sin(time * 1.3) * 0.06;
    rig.tailGroup.rotation.y = THREE.MathUtils.lerp(awakeTailY, sleepTailWrapY, sleepBlend);
    rig.tailGroup.rotation.x = THREE.MathUtils.lerp(runBlend * 0.28 + (isExcited ? 0.25 : 0), -0.45, sleepBlend);

    // 6. Head posture: alert breathing bob when awake, curled warmly onto front paws when sleeping
    const awakeHeadX = sitBlend * 0.14 + Math.sin(time * 1.4) * 0.04 - runBlend * 0.12 - breathWave * 0.025;
    const awakeHeadY = Math.sin(time * 0.75) * 0.08 * sitBlend;
    const awakeHeadZ = Math.sin(time * 0.9 + walkPhase * 0.1) * 0.085;

    const sleepHeadX = 0.44 + breathWave * 0.035;
    const sleepHeadY = -0.68 + Math.sin(time * 0.7) * 0.04;
    const sleepHeadZ = 0.38;

    rig.headGroup.rotation.set(
      THREE.MathUtils.lerp(awakeHeadX, sleepHeadX, sleepBlend),
      THREE.MathUtils.lerp(awakeHeadY, sleepHeadY, sleepBlend),
      THREE.MathUtils.lerp(awakeHeadZ, sleepHeadZ, sleepBlend)
    );
    rig.headGroup.position.set(
      rig.baseHeadPos.x + sleepBlend * 0.055,
      rig.baseHeadPos.y - sleepBlend * 0.085 + breathWave * 0.007,
      rig.baseHeadPos.z - sleepBlend * 0.065
    );

    // 7. Playful independent ear twitches & emotive ear posture
    if (rig.earL && rig.earR) {
      const twitch = this.stepEarTwitch(earTwitch, dt, isExcited || runBlend > 0.3);
      const earBounce = runBlend * Math.sin(walkPhase * 1.9) * 0.11;
      const sleepFold = sleepBlend * 0.26;
      const perkForward = (isExcited ? -0.14 : 0) - runBlend * 0.08;

      rig.earL.rotation.x = perkForward + sleepFold + twitch.left * 0.34 * awakeFactor + earBounce;
      rig.earR.rotation.x = perkForward + sleepFold + twitch.right * 0.34 * awakeFactor - earBounce * 0.6;
      rig.earL.rotation.z = -rig.earBaseZ - twitch.left * 0.18 * awakeFactor - sleepBlend * 0.18;
      rig.earR.rotation.z = rig.earBaseZ + twitch.right * 0.18 * awakeFactor + sleepBlend * 0.18;
    }
  }

  public update(dt: number, time: number, localPlayerPos: Vec3): void {
    const safeDt = Math.max(0.0001, Math.min(dt, 0.05));

    // --- 1. Owner Follow Pets ---
    for (const entry of this.ownerPets.values()) {
      const dx = entry.targetPos.x - entry.pos.x;
      const dz = entry.targetPos.z - entry.pos.z;
      const dist = Math.hypot(dx, dz);

      let speed = 0;
      if (dist > 14) {
        // Snap smoothly if owner teleported
        entry.pos.copy(entry.targetPos);
      } else if (dist > 0.35) {
        const moveFactor = 1 - Math.exp(-safeDt * Math.min(6.5, 2.5 + dist * 0.9));
        const stepX = dx * moveFactor;
        const stepZ = dz * moveFactor;
        entry.pos.x += stepX;
        entry.pos.z += stepZ;
        entry.pos.y = THREE.MathUtils.lerp(entry.pos.y, entry.targetPos.y, moveFactor);
        speed = Math.hypot(stepX, stepZ) / safeDt;
        const desiredYaw = Math.atan2(dx, dz);
        let diff = desiredYaw - entry.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.yaw += diff * (1 - Math.exp(-safeDt * 8));
      } else {
        let diff = entry.targetOwnerYaw - entry.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        entry.yaw += diff * (1 - Math.exp(-safeDt * 3.5));
      }

      const isMoving = speed > 0.35;
      entry.sitBlend = THREE.MathUtils.lerp(entry.sitBlend, isMoving ? 0 : 1, safeDt * 4.5);

      // Smoothly ramp runBlend when owner sprints/runs so pet does a joyful hop-bounce
      const targetRun = THREE.MathUtils.clamp((speed - 2.3) / 2.6, 0, 1);
      entry.runBlend = THREE.MathUtils.lerp(entry.runBlend, targetRun, 1 - Math.exp(-safeDt * 5.5));

      if (isMoving) {
        entry.walkPhase += safeDt * Math.min(19, 6 + speed * 3.2);
      }
      entry.loveTimer = Math.max(0, entry.loveTimer - safeDt);

      entry.rig.root.position.copy(entry.pos);
      entry.rig.root.rotation.y = entry.yaw;
      this.animateRig(
        entry.rig,
        speed,
        entry.sitBlend,
        entry.runBlend,
        0,
        entry.walkPhase,
        time + entry.breathPhase,
        safeDt,
        entry.earTwitch,
        entry.loveTimer > 0
      );
    }

    // --- 2. Autonomous Plaza Cats ---
    for (const cat of this.plazaCats) {
      cat.stateTimer -= safeDt;
      if (cat.stateTimer <= 0) {
        const r = Math.random();
        if (r < 0.45) {
          cat.state = 'sleep';
          cat.stateTimer = 8 + Math.random() * 10;
        } else if (r < 0.74) {
          cat.state = 'sit';
          cat.stateTimer = 4 + Math.random() * 6;
        } else {
          cat.state = 'walk';
          const angle = Math.random() * Math.PI * 2;
          const dist = 1.2 + Math.random() * 2.8;
          cat.target.set(cat.anchor.x + Math.cos(angle) * dist, 0, cat.anchor.z + Math.sin(angle) * dist);
          cat.stateTimer = 3.5 + Math.random() * 4.5;
        }
      }

      let speed = 0;
      if (cat.state === 'walk') {
        const dx = cat.target.x - cat.pos.x;
        const dz = cat.target.z - cat.pos.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.25) {
          const walkSpd = 0.85;
          cat.pos.x += (dx / d) * walkSpd * safeDt;
          cat.pos.z += (dz / d) * walkSpd * safeDt;
          speed = walkSpd;
          const desiredYaw = Math.atan2(dx, dz);
          let diff = desiredYaw - cat.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          cat.yaw += diff * Math.min(1, safeDt * 5);
          cat.walkPhase += safeDt * 7.5;
        } else {
          cat.state = 'sit';
          cat.stateTimer = 4 + Math.random() * 5;
        }
      } else if (cat.state === 'sit') {
        // Gently look toward nearby player if passing close
        const pdx = localPlayerPos.x - cat.pos.x;
        const pdz = localPlayerPos.z - cat.pos.z;
        if (pdx * pdx + pdz * pdz < 22) {
          const desiredYaw = Math.atan2(pdx, pdz);
          let diff = desiredYaw - cat.yaw;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          cat.yaw += diff * Math.min(1, safeDt * 2.4);
        }
      }

      const targetSit = cat.state === 'sit' ? 1 : 0;
      const targetSleep = cat.state === 'sleep' ? 1 : 0;
      cat.sitBlend = THREE.MathUtils.lerp(cat.sitBlend, targetSit, 1 - Math.exp(-safeDt * 3.5));
      cat.sleepBlend = THREE.MathUtils.lerp(cat.sleepBlend, targetSleep, 1 - Math.exp(-safeDt * 2.4));

      cat.rig.root.position.copy(cat.pos);
      cat.rig.root.rotation.y = cat.yaw;
      this.animateRig(
        cat.rig,
        speed,
        cat.sitBlend,
        0,
        cat.sleepBlend,
        cat.walkPhase,
        time + cat.purrPhase,
        safeDt,
        cat.earTwitch,
        false
      );
    }

    // --- 3. Love Heart & Golden Sparkle Float Pool ---
    let heartDirty = false;
    for (let i = 0; i < MAX_HEARTS; i++) {
      const h = this.hearts[i];
      const i3 = i * 3;
      if (!h.active) {
        if (this.heartAlphaArr[i] !== 0) {
          this.heartAlphaArr[i] = 0;
          heartDirty = true;
        }
        continue;
      }

      heartDirty = true;
      h.age += safeDt;
      if (h.age >= h.maxAge) {
        h.active = false;
        this.heartPosArr[i3 + 1] = -999;
        this.heartAlphaArr[i] = 0;
        continue;
      }

      const t = h.age / h.maxAge;
      const swirlAmp = h.kind === 1 ? 0.65 : 0.42;
      h.pos.x += (h.vel.x + Math.sin(time * 4.2 + h.phase) * swirlAmp) * safeDt;
      h.pos.y += h.vel.y * safeDt;
      h.pos.z += (h.vel.z + Math.cos(time * 3.8 + h.phase) * swirlAmp) * safeDt;
      h.vel.x *= Math.pow(0.95, safeDt * 60);
      h.vel.z *= Math.pow(0.95, safeDt * 60);
      h.vel.y *= Math.pow(0.965, safeDt * 60);

      // Smooth pop-in scale & dreamy twinkle fade-out
      const popIn = Math.min(1, t * 6.5);
      const scaleCurve = popIn * (1.08 - t * 0.32);
      const twinkle = h.kind === 1 ? 0.72 + 0.28 * Math.sin(time * 18 + h.phase * 3) : 1.0;
      const fadeOut = Math.pow(1 - t, 1.4);

      this.heartPosArr[i3] = h.pos.x;
      this.heartPosArr[i3 + 1] = h.pos.y;
      this.heartPosArr[i3 + 2] = h.pos.z;
      this.heartKindArr[i] = h.kind;
      this.heartSizeArr[i] = h.size * scaleCurve;
      this.heartAlphaArr[i] = popIn * fadeOut * twinkle;
    }

    if (heartDirty) {
      this.heartPoints.geometry.attributes.position.needsUpdate = true;
      this.heartPoints.geometry.attributes.aAlpha.needsUpdate = true;
      this.heartPoints.geometry.attributes.aKind.needsUpdate = true;
      this.heartPoints.geometry.attributes.aSize.needsUpdate = true;
    }
  }

  public dispose(): void {
    for (const ownerId of Array.from(this.ownerPets.keys())) {
      this.removeOwnerPet(ownerId);
    }
    for (const cat of this.plazaCats) {
      this.group.remove(cat.rig.root);
      disposePetRig(cat.rig);
    }
    this.plazaCats.length = 0;

    this.group.remove(this.heartPoints);
    this.heartPoints.geometry.dispose();
    this.heartPoints.material.dispose();

    this.scene.remove(this.group);
  }
}
