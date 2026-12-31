import * as THREE from 'three';
import type { RaffleState, Vec3 } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

const RAFFLE_POSITION: Vec3 = { x: 8.5, y: 0, z: 29.0 };
const DROP_START_Y = 26;
const DROP_LAND_Y = 0.42;

export interface RaffleAnchor {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
}

interface TicketParticle {
  mesh: THREE.Mesh;
  axis: THREE.Vector3;
  radius: number;
  speed: number;
  phase: number;
}

function drawStatusCanvas(
  canvas: HTMLCanvasElement,
  state: RaffleState
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = '#14171C';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.fillStyle = '#D4A259';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText('YILBAŞI ÇEKİLİŞİ', w / 2, 50);

  ctx.strokeStyle = 'rgba(212, 162, 89, 0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(42, 78);
  ctx.lineTo(w - 42, 78);
  ctx.stroke();

  const count = state.participants.length;
  let statusLine = 'Katılım Bekleniyor';
  let subLine =
    count < 2
      ? `${count} Katılımcı · En az 2 kişi gerekir`
      : `${count} Katılımcı`;
  let statusColor = '#F4EFE6';

  if (state.status === 'open') {
    statusLine = 'KATILIM AÇIK (Sol Tık / E Tuşu)';
    subLine =
      count < 2
        ? `${count} Bilet · En az 2 kişi gerekir`
        : `${count} Bilet Sepette`;
    statusColor = '#D4A259';
  } else if (state.status === 'drawing') {
    statusLine = 'KÜRE DÖNÜYOR...';
    subLine = state.prizeLabel || 'Sürpriz Hediye';
    statusColor = '#F4EFE6';
  } else if (state.status === 'done' && state.winnerName) {
    statusLine = `TEBRİKLER: ${state.winnerName.slice(0, 16)}`;
    subLine = state.prizeLabel || 'Paraşütlü Hediye Yolda!';
    statusColor = '#D4A259';
  }

  ctx.fillStyle = statusColor;
  ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
  ctx.fillText(statusLine, w / 2, 118);

  ctx.fillStyle = 'rgba(244, 239, 230, 0.8)';
  ctx.font = '500 22px system-ui, -apple-system, sans-serif';
  ctx.fillText(subLine, w / 2, 162);
}

export class NewYearRaffle {
  private readonly scene: THREE.Scene;
  private readonly collision?: SpatialCollision;
  private readonly root = new THREE.Group();
  private readonly globePivot = new THREE.Group();
  private readonly crankPivot = new THREE.Group();
  private readonly parachuteGroup = new THREE.Group();
  private readonly beaconRing: THREE.Mesh;
  private readonly tickets: TicketParticle[] = [];

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private readonly statusCanvas: HTMLCanvasElement;
  private readonly statusTex: THREE.CanvasTexture;
  private readonly beaconMat: THREE.MeshBasicMaterial;

  private state: RaffleState = {
    status: 'idle',
    participants: [],
    winnerId: null,
    winnerName: null,
    prizeLabel: 'Yılbaşı Hediye Sandığı',
    updatedAt: 0,
  };

  private globeSpinSpeed = 0.25;
  private dropActive = false;
  private dropY = DROP_START_Y;
  private dropVelY = 0;
  private lastWinnerUpdatedAt = 0;
  private landBounceTime = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.root.name = 'Festive_NewYearRaffle';
    this.scene.add(this.root);

    this.statusCanvas = document.createElement('canvas');
    this.statusCanvas.width = 512;
    this.statusCanvas.height = 210;
    drawStatusCanvas(this.statusCanvas, this.state);
    this.statusTex = this.trackTex(new THREE.CanvasTexture(this.statusCanvas));
    this.statusTex.colorSpace = THREE.SRGBColorSpace;

    this.beaconMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#D4A259',
        transparent: true,
        opacity: 0.0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const beaconGeo = this.trackGeo(new THREE.RingGeometry(0.95, 1.32, 32));
    beaconGeo.rotateX(-Math.PI / 2);
    this.beaconRing = new THREE.Mesh(beaconGeo, this.beaconMat);
    this.beaconRing.position.set(RAFFLE_POSITION.x + 2.6, 0.04, RAFFLE_POSITION.z - 0.8);
    this.root.add(this.beaconRing);

    this.buildRaffleStation();
    this.buildParachuteGiftBox();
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

  private buildRaffleStation(): void {
    const station = new THREE.Group();
    station.position.set(RAFFLE_POSITION.x, RAFFLE_POSITION.y, RAFFLE_POSITION.z);
    // Face toward pond & plaza center
    station.rotation.y = Math.atan2(0 - RAFFLE_POSITION.x, 12 - RAFFLE_POSITION.z);

    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 1));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.86, roughness: 0.24 })
    );
    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.65, metalness: 0.08 })
    );
    const creamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.82 })
    );

    // Ornate octagonal dark-wood plinth
    const plinthLower = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(1.18, 1.32, 0.3, 8)),
      woodDarkMat
    );
    plinthLower.position.y = 0.15;
    plinthLower.castShadow = true;
    plinthLower.receiveShadow = true;
    station.add(plinthLower);

    const plinthUpper = new THREE.Mesh(
      this.trackGeo(new THREE.CylinderGeometry(0.92, 1.05, 0.72, 8)),
      woodDarkMat
    );
    plinthUpper.position.y = 0.66;
    plinthUpper.castShadow = true;
    station.add(plinthUpper);

    const brassTrim = new THREE.Mesh(
      this.trackGeo(new THREE.TorusGeometry(0.95, 0.045, 8, 24)),
      brassMat
    );
    brassTrim.rotation.x = Math.PI / 2;
    brassTrim.position.y = 1.02;
    station.add(brassTrim);

    // Side brass cradle arms holding the raffle globe
    const armGeo = this.trackGeo(new THREE.BoxGeometry(0.1, 1.18, 0.12));
    for (const sx of [-0.94, 0.94]) {
      const arm = new THREE.Mesh(armGeo, brassMat);
      arm.position.set(sx, 1.62, 0);
      arm.castShadow = true;
      station.add(arm);

      const finial = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.095, 10, 8)), brassMat);
      finial.position.set(sx, 2.22, 0);
      station.add(finial);
    }

    // Crank handle on right cradle arm
    this.crankPivot.position.set(1.06, 1.98, 0);
    const crankArm = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.06, 0.36, 0.06)), brassMat);
    crankArm.position.y = 0.16;
    const crankGrip = new THREE.Mesh(this.trackGeo(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 8)), crimsonMat);
    crankGrip.rotation.z = Math.PI / 2;
    crankGrip.position.set(0.1, 0.32, 0);
    this.crankPivot.add(crankArm, crankGrip);
    station.add(this.crankPivot);

    // Rotating ornate brass & glass raffle globe
    this.globePivot.position.set(0, 1.98, 0);

    // Crossed brass meridian rings
    const ringGeo = this.trackGeo(new THREE.TorusGeometry(0.76, 0.032, 8, 28));
    const r1 = new THREE.Mesh(ringGeo, brassMat);
    const r2 = new THREE.Mesh(ringGeo, brassMat);
    r2.rotation.y = Math.PI / 2;
    const r3 = new THREE.Mesh(ringGeo, brassMat);
    r3.rotation.x = Math.PI / 2;
    const r4 = new THREE.Mesh(ringGeo, brassMat);
    r4.rotation.y = Math.PI / 4;
    const r5 = new THREE.Mesh(ringGeo, brassMat);
    r5.rotation.y = -Math.PI / 4;
    this.globePivot.add(r1, r2, r3, r4, r5);

    // Translucent warm-tinted wire-mesh / glass shell
    const glassMat = this.trackMat(
      new THREE.MeshPhysicalMaterial({
        color: '#F4EFE6',
        transparent: true,
        opacity: 0.18,
        roughness: 0.12,
        metalness: 0.05,
        depthWrite: false,
      })
    );
    const glassSphere = new THREE.Mesh(this.trackGeo(new THREE.SphereGeometry(0.73, 18, 14)), glassMat);
    this.globePivot.add(glassSphere);

    // Tumbling cream & crimson raffle ticket slips inside globe
    const ticketGeo = this.trackGeo(new THREE.BoxGeometry(0.14, 0.016, 0.085));
    for (let i = 0; i < 18; i++) {
      const mat = i % 3 === 0 ? crimsonMat : i % 3 === 1 ? brassMat : creamMat;
      const mesh = new THREE.Mesh(ticketGeo, mat);
      const axis = new THREE.Vector3(
        Math.sin(i * 1.9),
        Math.cos(i * 1.3),
        Math.sin(i * 2.7 + 0.5)
      ).normalize();
      this.globePivot.add(mesh);
      this.tickets.push({
        mesh,
        axis,
        radius: 0.16 + (i % 5) * 0.1,
        speed: 0.8 + (i % 4) * 0.35,
        phase: i * 0.65,
      });
    }

    station.add(this.globePivot);

    // Crisp status plaque on front of pedestal
    const plaqueMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.statusTex,
        emissiveMap: this.statusTex,
        emissive: '#FFFFFF',
        emissiveIntensity: 0.42,
        roughness: 0.4,
      })
    );
    const plaque = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(1.72, 0.72, 0.07)), plaqueMat);
    plaque.position.set(0, 0.68, 0.94);
    plaque.rotation.x = -0.18;
    station.add(plaque);

    // Subtle brass halo light above the globe
    const light = new THREE.PointLight('#F2C16B', 2.0, 10, 1.8);
    light.position.set(0, 3.05, 0.55);
    station.add(light);

    this.root.add(station);

    this.collision?.addCircle({
      id: 'festive_new_year_raffle',
      x: RAFFLE_POSITION.x,
      z: RAFFLE_POSITION.z,
      radius: 1.45,
    });
  }

  private buildParachuteGiftBox(): void {
    const g = this.parachuteGroup;
    g.name = 'Raffle_ParachuteGift';
    g.visible = false;

    const crimsonMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C24136', roughness: 0.55, metalness: 0.05 })
    );
    const creamMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#F4EFE6', roughness: 0.78 })
    );
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        metalness: 0.85,
        roughness: 0.25,
        emissive: '#D4A259',
        emissiveIntensity: 0.28,
      })
    );
    const ropeMat = this.trackMat(
      new THREE.MeshStandardMaterial({ color: '#C9B79C', roughness: 0.9 })
    );

    // Gift crate
    const box = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.84, 0.76, 0.84)), crimsonMat);
    box.castShadow = true;
    g.add(box);

    // Gold crossed ribbons + lid
    const ribbonH = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.88, 0.14, 0.88)), brassMat);
    ribbonH.position.y = 0.04;
    const ribbonX = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.87, 0.8, 0.14)), brassMat);
    const ribbonZ = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.14, 0.8, 0.87)), brassMat);
    const lid = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(0.92, 0.14, 0.92)), creamMat);
    lid.position.y = 0.42;
    g.add(ribbonH, ribbonX, ribbonZ, lid);

    // Bow on top
    const bowGeo = this.trackGeo(new THREE.TorusGeometry(0.14, 0.04, 6, 12));
    const bow1 = new THREE.Mesh(bowGeo, brassMat);
    bow1.position.set(-0.1, 0.56, 0);
    bow1.rotation.z = 0.5;
    const bow2 = new THREE.Mesh(bowGeo, brassMat);
    bow2.position.set(0.1, 0.56, 0);
    bow2.rotation.z = -0.5;
    g.add(bow1, bow2);

    // Alternating crimson/cream parachute canopy panels
    const panelCount = 8;
    const canopyY = 3.15;
    for (let i = 0; i < panelCount; i++) {
      const startAngle = (i / panelCount) * Math.PI * 2;
      const segGeo = this.trackGeo(
        new THREE.SphereGeometry(1.55, 4, 8, startAngle, (Math.PI * 2) / panelCount, 0, Math.PI * 0.46)
      );
      const segMat = i % 2 === 0 ? crimsonMat : creamMat;
      const matDouble = segMat.clone();
      matDouble.side = THREE.DoubleSide;
      this.materials.push(matDouble);
      const seg = new THREE.Mesh(segGeo, matDouble);
      seg.position.y = canopyY - 0.85;
      seg.castShadow = true;
      g.add(seg);
    }

    // 4 suspension ropes
    const ropeGeo = this.trackGeo(new THREE.CylinderGeometry(0.015, 0.015, 2.45, 4));
    const corners = [
      [-1.02, -1.02],
      [1.02, -1.02],
      [-1.02, 1.02],
      [1.02, 1.02],
    ];
    for (const [cx, cz] of corners) {
      const rope = new THREE.Mesh(ropeGeo, ropeMat);
      rope.position.set(cx * 0.62, 1.48, cz * 0.62);
      rope.lookAt(cx * 0.25, 0.45, cz * 0.25);
      rope.rotateX(Math.PI / 2);
      g.add(rope);
    }

    this.parachuteGroup.position.set(RAFFLE_POSITION.x + 3.5, DROP_START_Y, RAFFLE_POSITION.z - 0.6);
    this.root.add(this.parachuteGroup);
  }

  syncState(state: RaffleState): void {
    if (this.disposed) return;

    const prevStatus = this.state.status;
    this.state = {
      ...state,
      participants: state.participants ? [...state.participants] : [],
    };

    drawStatusCanvas(this.statusCanvas, this.state);
    this.statusTex.needsUpdate = true;

    // Trigger dramatic parachute gift drop whenever a new winner is drawn
    if (
      state.status === 'done' &&
      state.winnerName &&
      (prevStatus !== 'done' || state.updatedAt !== this.lastWinnerUpdatedAt)
    ) {
      this.lastWinnerUpdatedAt = state.updatedAt;
      this.dropActive = true;
      this.dropY = DROP_START_Y;
      this.dropVelY = 0;
      this.landBounceTime = 0;
      this.parachuteGroup.visible = true;
    }

    if (state.status === 'idle') {
      this.dropActive = false;
      this.parachuteGroup.visible = false;
      this.beaconMat.opacity = 0;
    }
  }

  getAnchor(): RaffleAnchor {
    const count = this.state.participants.length;
    const label =
      this.state.status === 'open'
        ? count < 2
          ? `Yılbaşı Çekilişine Katıl (${count}/2 min)`
          : `Yılbaşı Çekilişine Katıl (${count})`
        : this.state.status === 'drawing'
          ? 'Çekiliş Yapılıyor...'
          : count < 2 && this.state.status === 'idle'
            ? 'Yılbaşı Çekilişi (En az 2 kişi)'
            : 'Yılbaşı Çekilişi';
    return {
      id: 'new_year_raffle',
      label,
      position: { x: RAFFLE_POSITION.x, y: 1.4, z: RAFFLE_POSITION.z },
      radius: 3.4,
    };
  }

  update(dt: number, time: number): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(0.1, dt));

    // Smoothly accelerate globe during drawing
    const targetSpeed =
      this.state.status === 'drawing'
        ? 4.6
        : this.state.status === 'open'
          ? 0.9
          : this.state.status === 'done'
            ? 0.35
            : 0.2;
    this.globeSpinSpeed += (targetSpeed - this.globeSpinSpeed) * Math.min(1, safeDt * 2.8);

    this.globePivot.rotation.x += this.globeSpinSpeed * safeDt;
    this.crankPivot.rotation.x += this.globeSpinSpeed * safeDt * 1.4;

    // Tumbling tickets inside the brass globe
    const tumbleIntensity = Math.min(1, this.globeSpinSpeed / 2.2);
    for (const tk of this.tickets) {
      const ang = time * tk.speed * (0.6 + tumbleIntensity * 2.1) + tk.phase;
      const r = tk.radius * (0.75 + 0.25 * Math.sin(ang * 1.3));
      const x = Math.cos(ang) * r;
      const y = (this.globeSpinSpeed > 1.2 ? Math.sin(ang * 1.7) * r : -0.35 + Math.abs(Math.sin(ang)) * 0.28);
      const z = Math.sin(ang * 0.9) * r * 0.7;
      tk.mesh.position.set(x, y, z);
      tk.mesh.rotation.set(ang * tk.axis.x, ang * tk.axis.y, ang * tk.axis.z);
    }

    // Animated parachute gift descent
    if (this.parachuteGroup.visible) {
      if (this.dropActive) {
        const targetFallSpeed = 3.2;
        this.dropVelY += (targetFallSpeed - this.dropVelY) * Math.min(1, safeDt * 2.2);
        this.dropY = Math.max(DROP_LAND_Y, this.dropY - this.dropVelY * safeDt);

        const swayAmp = this.dropY > DROP_LAND_Y + 0.2 ? 0.85 : 0;
        this.parachuteGroup.position.set(
          RAFFLE_POSITION.x + 2.6 + Math.sin(time * 1.6) * swayAmp,
          this.dropY,
          RAFFLE_POSITION.z - 0.8 + Math.cos(time * 1.25) * swayAmp * 0.5
        );
        this.parachuteGroup.rotation.z = Math.sin(time * 1.6) * (this.dropY > DROP_LAND_Y + 0.2 ? 0.14 : 0);
        this.parachuteGroup.rotation.y = Math.sin(time * 0.7) * 0.25;

        // Golden landing ring pulsing on the snow
        const progress = 1 - (this.dropY - DROP_LAND_Y) / (DROP_START_Y - DROP_LAND_Y);
        const pulse = 0.85 + Math.sin(time * 5.0) * 0.2;
        this.beaconRing.scale.set(pulse, 1, pulse);
        this.beaconMat.opacity = 0.25 + progress * 0.55;

        if (this.dropY <= DROP_LAND_Y) {
          this.dropActive = false;
          this.landBounceTime = 0.001;
        }
      } else {
        this.landBounceTime += safeDt;
        const settleBounce =
          this.landBounceTime < 1.2
            ? Math.abs(Math.sin(this.landBounceTime * 9)) * Math.exp(-this.landBounceTime * 3) * 0.35
            : 0;
        this.parachuteGroup.position.set(
          RAFFLE_POSITION.x + 2.6,
          DROP_LAND_Y + settleBounce,
          RAFFLE_POSITION.z - 0.8
        );
        this.parachuteGroup.rotation.z *= 0.9;
        const pulse = 0.95 + Math.sin(time * 3.2) * 0.1;
        this.beaconRing.scale.set(pulse, 1, pulse);
        this.beaconMat.opacity = 0.45 + Math.sin(time * 3.2) * 0.18;
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.tickets.length = 0;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.collision?.removeByPrefix('festive_new_year_raffle');
    this.scene.remove(this.root);
  }
}
