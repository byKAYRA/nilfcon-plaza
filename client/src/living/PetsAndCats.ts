import * as THREE from 'three';
import type { PetType, Vec3 } from '@nilfcon/shared';
import { getTerrainHeight } from '../world/PlazaTerrain';

const PET_FOOT_OFFSET = 0.025;
const FOUNTAIN_AVOID_RADIUS = 5.2;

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
  tekir: { body: 0x7c7872, belly: 0xe6dfd2, accent: 0x34312d, nose: 0xd48b84, earInner: 0xe8aba5, scarf: 0xc24136, scale: 0.92 },
  sarman: { body: 0xd98e3d, belly: 0xf4efe6, accent: 0x9c571d, nose: 0xd88880, earInner: 0xebb0a4, scarf: 0x2d5447, scale: 0.94 },
  golden: { body: 0xd9a75a, belly: 0xf4e7cc, accent: 0xb07932, nose: 0x26201c, earInner: 0xd49d88, scarf: 0xc24136, scale: 1.08 },
  husky: { body: 0x56626f, belly: 0xf4f5f7, accent: 0x252c35, nose: 0x1c1f22, earInner: 0xdba6a4, scarf: 0x2d5447, scale: 1.12 },
  fox: { body: 0xc85828, belly: 0xf4efe6, accent: 0x28211e, nose: 0x1a1614, earInner: 0xd99b92, scarf: 0xd4a259, scale: 0.98 },
  penguin: { body: 0x222c38, belly: 0xf4efe6, accent: 0x14171c, nose: 0xe89b32, earInner: 0xf5cf6b, scarf: 0xc24136, scale: 0.96 },
};

function freezeRigStatic(mesh: THREE.Mesh): THREE.Mesh {
  mesh.updateMatrix();
  mesh.matrixAutoUpdate = false;
  return mesh;
}

function makeEarTwitchState(): EarTwitchState {
  return {
    cooldown: 1.4 + Math.random() * 3.2,
    age: 0,
    duration: 0.24,
    side: 1,
  };
}

function createPetRig(petType: Exclude<PetType, 'none'>, isCompanion = false): PetRig {
  const pal = SPECIES_PALETTES[petType];
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const bodyMat = new THREE.MeshStandardMaterial({ color: pal.body, roughness: 0.78 });
  const bellyMat = new THREE.MeshStandardMaterial({ color: pal.belly, roughness: 0.85 });
  const accentMat = new THREE.MeshStandardMaterial({ color: pal.accent, roughness: 0.74 });
  const noseMat = new THREE.MeshStandardMaterial({
    color: pal.nose,
    roughness: petType === 'penguin' ? 0.16 : 0.34,
    metalness: petType === 'penguin' ? 0.12 : 0.04,
  });
  const earInnerMat = new THREE.MeshStandardMaterial({ color: pal.earInner, roughness: 0.84 });
  const eyeMat = new THREE.MeshStandardMaterial({
    color: petType === 'husky' ? 0x6ea8e5 : 0x161414,
    roughness: 0.12,
    metalness: 0.28,
  });
  const glintMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.08,
    metalness: 0.0,
    emissive: 0xfff8e8,
    emissiveIntensity: 0.35,
  });
  const scarfMat = new THREE.MeshStandardMaterial({ color: pal.scarf, roughness: 0.86 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xd4a259, roughness: 0.24, metalness: 0.88 });
  const collarMat = new THREE.MeshStandardMaterial({ color: petType === 'husky' || petType === 'sarman' ? 0xc24136 : 0x2d5447, roughness: 0.62, metalness: 0.08 });
  materials.push(bodyMat, bellyMat, accentMat, noseMat, earInnerMat, eyeMat, glintMat, scarfMat, brassMat, collarMat);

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
  const glintGeo = new THREE.SphereGeometry(0.0085, 6, 6);
  geometries.push(glintGeo);

  const addCompanionBellCollar = (yPos: number, zPos: number, radius: number, rotX: number): void => {
    if (!isCompanion) return;
    const strapGeo = new THREE.TorusGeometry(radius, 0.015, 8, 18);
    const bellGeo = new THREE.SphereGeometry(0.032, 10, 8);
    const bellLoopGeo = new THREE.TorusGeometry(0.014, 0.005, 6, 10);
    const bellSeamGeo = new THREE.BoxGeometry(0.044, 0.008, 0.012);
    geometries.push(strapGeo, bellGeo, bellLoopGeo, bellSeamGeo);

    const strap = new THREE.Mesh(strapGeo, collarMat);
    strap.rotation.x = rotX;
    strap.position.set(0, yPos, zPos);
    bodyGroup.add(freezeRigStatic(strap));

    const bellY = yPos - (isPenguin ? 0.038 : 0.055);
    const bellZ = zPos + radius + (isPenguin ? 0.014 : 0.004);
    const loop = new THREE.Mesh(bellLoopGeo, brassMat);
    loop.position.set(0, bellY + 0.03, bellZ);
    const bell = new THREE.Mesh(bellGeo, brassMat);
    bell.position.set(0, bellY, bellZ);
    const seam = new THREE.Mesh(bellSeamGeo, accentMat);
    seam.position.set(0, bellY - 0.012, bellZ + 0.025);
    bodyGroup.add(freezeRigStatic(loop), freezeRigStatic(bell), freezeRigStatic(seam));
  };

  if (isPenguin) {
    // Adorable handcrafted tuxedo winter penguin chick with glossy beak
    const beakTipMat = new THREE.MeshStandardMaterial({ color: 0xc24136, roughness: 0.16, metalness: 0.12 });
    const blushMat = new THREE.MeshStandardMaterial({ color: 0xe89c94, roughness: 0.85 });
    materials.push(beakTipMat, blushMat);

    const torsoGeo = new THREE.CapsuleGeometry(0.20, 0.24, 8, 16);
    const bellyGeo = new THREE.SphereGeometry(0.175, 14, 12);
    const chestBibGeo = new THREE.SphereGeometry(0.125, 12, 10);
    const headGeo = new THREE.SphereGeometry(0.155, 14, 12);
    const facePatchGeo = new THREE.SphereGeometry(0.088, 10, 8);
    const beakUpperGeo = new THREE.ConeGeometry(0.044, 0.135, 8);
    beakUpperGeo.rotateX(Math.PI * 0.5);
    const beakLowerGeo = new THREE.ConeGeometry(0.032, 0.095, 6);
    beakLowerGeo.rotateX(Math.PI * 0.5);
    const flipperGeo = new THREE.BoxGeometry(0.056, 0.26, 0.115);
    const flipperInnerGeo = new THREE.BoxGeometry(0.02, 0.20, 0.082);
    const footGeo = new THREE.BoxGeometry(0.11, 0.044, 0.165);
    const eyeGeo = new THREE.SphereGeometry(0.026, 8, 8);
    const blushGeo = new THREE.SphereGeometry(0.024, 8, 6);
    const scarfGeo = new THREE.TorusGeometry(0.145, 0.036, 8, 16);
    const tailGeo = new THREE.ConeGeometry(0.068, 0.12, 6);
    tailGeo.rotateX(-Math.PI * 0.42);
    geometries.push(
      torsoGeo,
      bellyGeo,
      chestBibGeo,
      headGeo,
      facePatchGeo,
      beakUpperGeo,
      beakLowerGeo,
      flipperGeo,
      flipperInnerGeo,
      footGeo,
      eyeGeo,
      blushGeo,
      scarfGeo,
      tailGeo
    );

    baseBodyY = 0.28;
    bodyGroup.position.y = baseBodyY;
    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(freezeRigStatic(torso));

    // Tuxedo belly with sculpted upper cream transition
    const belly = new THREE.Mesh(bellyGeo, bellyMat);
    belly.scale.set(0.88, 1.18, 0.72);
    belly.position.set(0, -0.02, 0.112);
    bodyGroup.add(belly);
    chestMesh = belly;

    const chestBib = new THREE.Mesh(chestBibGeo, bellyMat);
    chestBib.scale.set(0.95, 0.85, 0.52);
    chestBib.position.set(0, 0.135, 0.115);
    bodyGroup.add(freezeRigStatic(chestBib));

    // Crisp tuxedo tail stub
    const tailStub = new THREE.Mesh(tailGeo, accentMat);
    tailStub.position.set(0, 0.01, -0.04);
    tailGroup.add(freezeRigStatic(tailStub));

    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.5;
    scarf.position.y = 0.19;
    bodyGroup.add(freezeRigStatic(scarf));

    addCompanionBellCollar(0.155, 0.008, 0.156, Math.PI * 0.5);

    baseHeadPos.set(0, 0.29, 0.01);
    headGroup.position.copy(baseHeadPos);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.castShadow = true;
    headGroup.add(freezeRigStatic(head));

    // Crisp tuxedo cheek patches framing eyes
    for (const side of [-1, 1]) {
      const fp = new THREE.Mesh(facePatchGeo, bellyMat);
      fp.scale.set(0.85, 0.9, 0.52);
      fp.position.set(side * 0.062, -0.002, 0.105);
      headGroup.add(freezeRigStatic(fp));

      const blush = new THREE.Mesh(blushGeo, blushMat);
      blush.scale.set(1.15, 0.65, 0.4);
      blush.position.set(side * 0.095, -0.018, 0.12);
      headGroup.add(freezeRigStatic(blush));

      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.068, 0.032, 0.134);
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(side * 0.062, 0.044, 0.156);
      headGroup.add(freezeRigStatic(eye), freezeRigStatic(glint));
    }

    // Glossy dual-tone sculpted penguin beak
    const beakUpper = new THREE.Mesh(beakUpperGeo, noseMat);
    beakUpper.scale.set(1.0, 0.72, 1.0);
    beakUpper.position.set(0, -0.008, 0.185);
    beakUpper.rotation.x = 0.06;
    const beakLower = new THREE.Mesh(beakLowerGeo, beakTipMat);
    beakLower.scale.set(0.92, 0.65, 1.0);
    beakLower.position.set(0, -0.025, 0.168);
    headGroup.add(freezeRigStatic(beakUpper), freezeRigStatic(beakLower));
    bodyGroup.add(headGroup);

    const flipL = new THREE.Mesh(flipperGeo, accentMat);
    flipL.position.set(0.22, 0.04, 0);
    flipL.rotation.z = -0.22;
    const flipLIn = new THREE.Mesh(flipperInnerGeo, bellyMat);
    flipLIn.position.set(-0.024, -0.01, 0.012);
    flipL.add(freezeRigStatic(flipLIn));

    const flipR = new THREE.Mesh(flipperGeo, accentMat);
    flipR.position.set(-0.22, 0.04, 0);
    flipR.rotation.z = 0.22;
    const flipRIn = new THREE.Mesh(flipperInnerGeo, bellyMat);
    flipRIn.position.set(0.024, -0.01, 0.012);
    flipR.add(freezeRigStatic(flipRIn));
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
    const isTekir = petType === 'tekir';
    const isSarman = petType === 'sarman';
    const isHusky = petType === 'husky';
    const isFox = petType === 'fox';
    const isGolden = petType === 'golden';

    const torsoGeo = new THREE.CapsuleGeometry(isCat ? 0.13 : 0.155, isCat ? 0.26 : 0.30, 8, 14);
    torsoGeo.rotateX(Math.PI * 0.5);
    const chestGeo = new THREE.SphereGeometry(isCat ? 0.125 : 0.15, 12, 10);
    const underbellyGeo = new THREE.CapsuleGeometry(isCat ? 0.088 : 0.105, isCat ? 0.22 : 0.26, 6, 10);
    underbellyGeo.rotateX(Math.PI * 0.5);
    const headGeo = new THREE.SphereGeometry(isCat ? 0.135 : 0.15, 14, 12);
    const snoutGeo = new THREE.BoxGeometry(isCat ? 0.092 : 0.112, isCat ? 0.065 : 0.08, isFox ? 0.165 : 0.112);
    const noseGeo = new THREE.SphereGeometry(0.024, 8, 6);
    const eyeGeo = new THREE.SphereGeometry(0.025, 8, 8);
    const legGeo = new THREE.CylinderGeometry(0.04, 0.036, isCat ? 0.18 : 0.22, 8);
    const pawGeo = new THREE.SphereGeometry(0.04, 8, 6);
    const scarfGeo = new THREE.TorusGeometry(isCat ? 0.11 : 0.13, 0.03, 8, 16);
    const tailLen = isCat ? 0.26 : isFox ? 0.28 : 0.22;
    const tailRadius = isFox ? 0.068 : isHusky ? 0.052 : 0.036;
    const tailTilt = -Math.PI * 0.32;
    const tailGeo = new THREE.CapsuleGeometry(tailRadius, tailLen, 6, 10);
    tailGeo.rotateX(tailTilt);

    geometries.push(torsoGeo, chestGeo, underbellyGeo, headGeo, snoutGeo, noseGeo, eyeGeo, legGeo, pawGeo, scarfGeo, tailGeo);

    baseBodyY = isCat ? 0.26 : 0.31;
    bodyGroup.position.y = baseBodyY;

    const torso = new THREE.Mesh(torsoGeo, bodyMat);
    torso.castShadow = true;
    bodyGroup.add(freezeRigStatic(torso));

    // Soft cream belly/chest ruff (plush across Sarman/Golden/Fox/Husky/Tekir)
    const chest = new THREE.Mesh(chestGeo, bellyMat);
    chest.position.set(0, -0.02, isCat ? 0.14 : 0.162);
    bodyGroup.add(chest);
    chestMesh = chest;

    if (isSarman || isGolden || isFox || isHusky || isTekir) {
      const underbelly = new THREE.Mesh(underbellyGeo, bellyMat);
      underbelly.scale.set(1.0, 0.72, 1.0);
      underbelly.position.set(0, isCat ? -0.065 : -0.082, 0.01);
      bodyGroup.add(freezeRigStatic(underbelly));
    }

    // Plush layered chest ruff tufts for Sarman, Golden, Fox & Husky
    if (isSarman || isGolden || isFox || isHusky) {
      const ruffGeo = new THREE.SphereGeometry(isHusky ? 0.095 : isGolden ? 0.085 : 0.072, 10, 8);
      geometries.push(ruffGeo);
      const ruffCenter = new THREE.Mesh(ruffGeo, bellyMat);
      ruffCenter.scale.set(1.15, 0.92, 0.72);
      ruffCenter.position.set(0, isCat ? -0.01 : 0.005, isCat ? 0.225 : 0.268);
      bodyGroup.add(freezeRigStatic(ruffCenter));
      for (const side of [-1, 1]) {
        const ruffSide = new THREE.Mesh(ruffGeo, bellyMat);
        ruffSide.scale.set(0.82, 0.78, 0.65);
        ruffSide.position.set(side * (isCat ? 0.072 : 0.088), isCat ? 0.018 : 0.032, isCat ? 0.205 : 0.242);
        bodyGroup.add(freezeRigStatic(ruffSide));
      }
    }

    // Tabby dorsal & flank stripes for Tekir & Sarman (curved arcs hugging the rounded torso)
    if (isCat) {
      const spineStripeGeo = new THREE.CapsuleGeometry(0.015, 0.24, 4, 8);
      spineStripeGeo.rotateX(Math.PI * 0.5);
      const stripeArcGeo = new THREE.TorusGeometry(0.128, 0.013, 6, 16, Math.PI * 0.68);
      geometries.push(spineStripeGeo, stripeArcGeo);
      const spine = new THREE.Mesh(spineStripeGeo, accentMat);
      spine.position.set(0, 0.122, -0.01);
      bodyGroup.add(freezeRigStatic(spine));
      const stripeCount = isTekir ? 4 : 3;
      for (let s = 0; s < stripeCount; s++) {
        const stripe = new THREE.Mesh(stripeArcGeo, accentMat);
        const sz = isTekir ? -0.14 + s * 0.092 : -0.10 + s * 0.10;
        stripe.position.set(0, 0, sz);
        stripe.rotation.z = Math.PI * 0.16;
        bodyGroup.add(freezeRigStatic(stripe));
      }
    }

    // Festive knitted winter scarf collar + tiny brass bell collar on companion pets
    const scarf = new THREE.Mesh(scarfGeo, scarfMat);
    scarf.rotation.x = Math.PI * 0.32;
    scarf.position.set(0, 0.06, isCat ? 0.19 : 0.21);
    bodyGroup.add(freezeRigStatic(scarf));

    addCompanionBellCollar(0.038, isCat ? 0.205 : 0.228, isCat ? 0.114 : 0.135, Math.PI * 0.32);

    // Head
    baseHeadPos.set(0, 0.14, isCat ? 0.23 : 0.26);
    headGroup.position.copy(baseHeadPos);
    const head = new THREE.Mesh(headGeo, bodyMat);
    head.castShadow = true;
    headGroup.add(freezeRigStatic(head));

    const snout = new THREE.Mesh(snoutGeo, bellyMat);
    snout.position.set(0, -0.038, isFox ? 0.16 : 0.125);
    headGroup.add(freezeRigStatic(snout));

    const nose = new THREE.Mesh(noseGeo, noseMat);
    nose.position.set(0, -0.025, isFox ? 0.235 : 0.175);
    headGroup.add(freezeRigStatic(nose));

    // Breed-specific facial markings!
    if (isTekir || isSarman) {
      // Classic tabby cheek stripes + forehead 'M' dorsal mark
      const cheekStripeGeo = new THREE.BoxGeometry(0.056, 0.015, 0.018);
      const browStripeGeo = new THREE.BoxGeometry(0.018, 0.056, 0.018);
      geometries.push(cheekStripeGeo, browStripeGeo);
      for (const side of [-1, 1]) {
        for (let ci = 0; ci < 2; ci++) {
          const cs = new THREE.Mesh(cheekStripeGeo, accentMat);
          cs.position.set(side * 0.105, -0.012 - ci * 0.024, 0.088);
          cs.rotation.y = side * -0.68;
          cs.rotation.z = side * (ci === 0 ? 0.14 : -0.06);
          headGroup.add(freezeRigStatic(cs));
        }
        const mSide = new THREE.Mesh(browStripeGeo, accentMat);
        mSide.position.set(side * 0.03, 0.095, 0.102);
        mSide.rotation.z = side * 0.26;
        mSide.rotation.x = -0.35;
        headGroup.add(freezeRigStatic(mSide));
      }
      const mMid = new THREE.Mesh(browStripeGeo, accentMat);
      mMid.position.set(0, 0.098, 0.108);
      mMid.rotation.x = -0.35;
      headGroup.add(freezeRigStatic(mMid));
    }

    if (isHusky) {
      // Classic Husky dark forehead cap & symmetrical eye mask + white brow pips
      const maskGeo = new THREE.SphereGeometry(0.096, 12, 10);
      const pipGeo = new THREE.SphereGeometry(0.02, 8, 6);
      geometries.push(maskGeo, pipGeo);
      const crownCap = new THREE.Mesh(maskGeo, accentMat);
      crownCap.scale.set(1.32, 0.92, 0.95);
      crownCap.position.set(0, 0.072, 0.018);
      headGroup.add(freezeRigStatic(crownCap));

      const blaze = new THREE.Mesh(new THREE.BoxGeometry(0.038, 0.11, 0.05), bellyMat);
      geometries.push(blaze.geometry);
      blaze.position.set(0, 0.035, 0.125);
      blaze.rotation.x = -0.22;
      headGroup.add(freezeRigStatic(blaze));

      for (const side of [-1, 1]) {
        const maskPatch = new THREE.Mesh(maskGeo, accentMat);
        maskPatch.scale.set(0.62, 0.48, 0.42);
        maskPatch.position.set(side * 0.068, 0.026, 0.115);
        const browPip = new THREE.Mesh(pipGeo, bellyMat);
        browPip.scale.set(1.15, 0.65, 0.55);
        browPip.position.set(side * 0.056, 0.072, 0.125);
        const cheekFluff = new THREE.Mesh(maskGeo, bellyMat);
        cheekFluff.scale.set(0.68, 0.56, 0.58);
        cheekFluff.position.set(side * 0.096, -0.04, 0.075);
        headGroup.add(freezeRigStatic(maskPatch), freezeRigStatic(browPip), freezeRigStatic(cheekFluff));
      }
    }

    if (isFox) {
      // Soft cream cheek ruffs framing the fox face
      const cheekGeo = new THREE.SphereGeometry(0.072, 10, 8);
      geometries.push(cheekGeo);
      for (const side of [-1, 1]) {
        const cheek = new THREE.Mesh(cheekGeo, bellyMat);
        cheek.scale.set(1.12, 0.72, 0.78);
        cheek.position.set(side * 0.098, -0.035, 0.078);
        headGroup.add(freezeRigStatic(cheek));
      }
    }

    if (isGolden) {
      // Soft cream brow dots & fluffy cheek puffs for golden pup
      const dotGeo = new THREE.SphereGeometry(0.018, 8, 6);
      geometries.push(dotGeo);
      for (const side of [-1, 1]) {
        const brow = new THREE.Mesh(dotGeo, bellyMat);
        brow.scale.set(1.2, 0.7, 0.55);
        brow.position.set(side * 0.055, 0.068, 0.124);
        headGroup.add(freezeRigStatic(brow));
      }
    }

    // Glossy eyes with crisp catchlight glints
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(eyeGeo, eyeMat);
      eye.position.set(side * 0.062, 0.022, isHusky ? 0.132 : 0.122);
      const glint = new THREE.Mesh(glintGeo, glintMat);
      glint.position.set(side * 0.056, 0.034, isHusky ? 0.155 : 0.144);
      headGroup.add(freezeRigStatic(eye), freezeRigStatic(glint));
    }

    // Ears with soft pink inner-ear accents!
    if (isGolden) {
      // Floppy golden retriever ears with soft warm inner lining
      earBaseZ = 0.25;
      const floppyGeo = new THREE.BoxGeometry(0.06, 0.145, 0.092);
      const innerFlapGeo = new THREE.BoxGeometry(0.018, 0.11, 0.066);
      geometries.push(floppyGeo, innerFlapGeo);
      const l = new THREE.Mesh(floppyGeo, accentMat);
      l.position.set(0.142, -0.012, 0.01);
      l.rotation.z = -earBaseZ;
      const lIn = new THREE.Mesh(innerFlapGeo, earInnerMat);
      lIn.position.set(-0.026, -0.008, 0.0);
      l.add(freezeRigStatic(lIn));

      const r = new THREE.Mesh(floppyGeo, accentMat);
      r.position.set(-0.142, -0.012, 0.01);
      r.rotation.z = earBaseZ;
      const rIn = new THREE.Mesh(innerFlapGeo, earInnerMat);
      rIn.position.set(0.026, -0.008, 0.0);
      r.add(freezeRigStatic(rIn));

      headGroup.add(l, r);
      earL = l;
      earR = r;
    } else {
      // Pointed alert ears (cats, husky, fox) with soft pink inner-ear cones
      earBaseZ = 0.22;
      const earRadius = isFox ? 0.064 : 0.052;
      const earHeight = isFox ? 0.145 : 0.115;
      const earGeo = new THREE.ConeGeometry(earRadius, earHeight, 4);
      const innerEarGeo = new THREE.ConeGeometry(earRadius * 0.62, earHeight * 0.72, 4);
      geometries.push(earGeo, innerEarGeo);

      const l = new THREE.Mesh(earGeo, isFox ? accentMat : isHusky ? accentMat : bodyMat);
      l.position.set(0.088, 0.135, 0.01);
      l.rotation.z = -earBaseZ;
      const lIn = new THREE.Mesh(innerEarGeo, earInnerMat);
      lIn.position.set(0, -0.008, 0.018);
      l.add(freezeRigStatic(lIn));

      const r = new THREE.Mesh(earGeo, isFox ? accentMat : isHusky ? accentMat : bodyMat);
      r.position.set(-0.088, 0.135, 0.01);
      r.rotation.z = earBaseZ;
      const rIn = new THREE.Mesh(innerEarGeo, earInnerMat);
      rIn.position.set(0, -0.008, 0.018);
      r.add(freezeRigStatic(rIn));

      headGroup.add(l, r);
      earL = l;
      earR = r;
    }

    bodyGroup.add(headGroup);

    // 4 animated legs with cute rounded paws (cream socks for cats/husky/fox)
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
      pivot.add(freezeRigStatic(legMesh));

      const pawMat = isFox ? accentMat : bellyMat;
      const paw = new THREE.Mesh(pawGeo, pawMat);
      paw.scale.set(1.0, 0.65, 1.18);
      paw.position.set(0, -(isCat ? 0.165 : 0.205), 0.016);
      pivot.add(freezeRigStatic(paw));

      bodyGroup.add(pivot);
      legs.push(pivot);
    }

    // Articulated wagging tail with species markings (anchored cleanly at rump origin)
    const dirY = Math.cos(tailTilt);
    const dirZ = Math.sin(tailTilt);
    tailGroup.position.set(0, 0.045, isCat ? -0.195 : -0.22);
    const tailMesh = new THREE.Mesh(tailGeo, isFox ? bodyMat : isHusky ? accentMat : bodyMat);
    tailMesh.position.set(0, tailLen * 0.5 * dirY, tailLen * 0.5 * dirZ);
    tailGroup.add(freezeRigStatic(tailMesh));

    if (isCat) {
      // Tabby tail rings aligned along the tail axis
      const ringGeo = new THREE.TorusGeometry(tailRadius + 0.002, 0.008, 6, 12);
      geometries.push(ringGeo);
      for (let ri = 0; ri < 2; ri++) {
        const dist = tailLen * (ri === 0 ? 0.42 : 0.72);
        const ring = new THREE.Mesh(ringGeo, ri === 1 && isSarman ? bellyMat : accentMat);
        ring.position.set(0, dist * dirY, dist * dirZ);
        ring.rotation.x = Math.PI * 0.5 + tailTilt;
        tailGroup.add(freezeRigStatic(ring));
      }
    }

    if (isFox || isHusky || isSarman) {
      const tipRadius = isFox ? tailRadius + 0.002 : isHusky ? tailRadius + 0.001 : tailRadius + 0.001;
      const tipGeo = new THREE.SphereGeometry(tipRadius, 10, 8);
      geometries.push(tipGeo);
      const tip = new THREE.Mesh(tipGeo, bellyMat);
      const tipDist = tailLen + (isFox ? 0.006 : 0.004);
      tip.position.set(0, tipDist * dirY, tipDist * dirZ);
      if (isFox) {
        tip.scale.set(1.0, 1.24, 1.0);
        tip.rotation.x = tailTilt;
      }
      tailGroup.add(freezeRigStatic(tip));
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
      const startY = getTerrainHeight(s.x, s.z) + PET_FOOT_OFFSET;
      const rig = createPetRig(s.kind);
      rig.root.position.set(s.x, startY, s.z);
      const yaw = Math.random() * Math.PI * 2;
      rig.root.rotation.y = yaw;
      this.group.add(rig.root);

      this.plazaCats.push({
        rig,
        anchor: new THREE.Vector3(s.x, startY, s.z),
        pos: new THREE.Vector3(s.x, startY, s.z),
        target: new THREE.Vector3(s.x, startY, s.z),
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
    const desiredY = Math.max(getTerrainHeight(desiredX, desiredZ), ownerPos.y) + PET_FOOT_OFFSET;

    const existing = this.ownerPets.get(ownerId);
    if (existing && existing.petType === pet) {
      existing.targetPos.set(desiredX, desiredY, desiredZ);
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

    const rig = createPetRig(pet, true);
    rig.root.position.set(desiredX, desiredY, desiredZ);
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
      pos: new THREE.Vector3(desiredX, desiredY, desiredZ),
      yaw: ownerRotY,
      targetPos: new THREE.Vector3(desiredX, desiredY, desiredZ),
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
      rig.chestMesh.scale.set(0.88 * (1 + chestBreathY * 1.1), 1.18 * (1 + chestBreathY * 0.8), 0.72 * (1 + chestBreathY * 1.4));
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

      const groundY = getTerrainHeight(entry.pos.x, entry.pos.z) + PET_FOOT_OFFSET;
      entry.pos.y = Math.max(entry.pos.y, groundY);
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
          let tx = cat.anchor.x + Math.cos(angle) * dist;
          let tz = cat.anchor.z + Math.sin(angle) * dist;
          const fountainDist = Math.hypot(tx, tz);
          if (fountainDist < FOUNTAIN_AVOID_RADIUS) {
            const safeDist = Math.max(0.01, fountainDist);
            tx = (tx / safeDist) * FOUNTAIN_AVOID_RADIUS;
            tz = (tz / safeDist) * FOUNTAIN_AVOID_RADIUS;
          }
          cat.target.set(tx, getTerrainHeight(tx, tz) + PET_FOOT_OFFSET, tz);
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

      cat.pos.y = getTerrainHeight(cat.pos.x, cat.pos.z) + PET_FOOT_OFFSET;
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
