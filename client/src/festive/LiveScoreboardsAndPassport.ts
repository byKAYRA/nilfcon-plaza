import * as THREE from 'three';
import type { LeaderboardEntry, PlazaMiniEventState, Vec3 } from '@nilfcon/shared';
import type { SpatialCollision } from '@/engine/EngineCore';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

const PLINTH_POSITION: Vec3 = { x: 7.5, y: 0, z: -21 };
const PASSPORT_STORAGE_KEY = 'nilfcon_2027_passport_stamps_v1';

export interface PassportStampDef {
  id: string;
  title: string;
  description: string;
  icon: string;
  rewardTickets: number;
}

export const PASSPORT_STAMPS: PassportStampDef[] = [
  {
    id: 'wish_lantern',
    title: 'Dilek Ustası',
    description: 'Meydandan gökyüzüne bir dilek feneri sal.',
    icon: 'lantern',
    rewardTickets: 25,
  },
  {
    id: 'chain_halay',
    title: 'Halay Başı',
    description: 'Bir zincirleme halaya katıl veya başlat.',
    icon: 'users',
    rewardTickets: 30,
  },
  {
    id: 'memory_photo',
    title: 'Anı Fotoğrafçısı',
    description: '2027 Anı Panosu’na bir fotoğraf sabitle.',
    icon: 'camera',
    rewardTickets: 30,
  },
  {
    id: 'fire_jam',
    title: 'Ateş Başı Müzisyeni',
    description: 'Ateş başı akustik jam çemberinde yer al.',
    icon: 'flame',
    rewardTickets: 20,
  },
  {
    id: 'boxing_gong',
    title: 'Ring Gongçusu',
    description: 'Boks ringindeki pirinç gongu çal veya kum torbasına vur.',
    icon: 'bell',
    rewardTickets: 20,
  },
  {
    id: 'kahvehane_tea',
    title: 'Veranda Müdavimi',
    description: 'Kahvehane masasında oyuna ya da veranda taburesine otur.',
    icon: 'coffee',
    rewardTickets: 25,
  },
  {
    id: 'raffle_entry',
    title: 'Şanslı Bilet',
    description: 'Yılbaşı çekiliş küresine adını yazdır.',
    icon: 'ticket',
    rewardTickets: 35,
  },
  {
    id: 'mini_event_star',
    title: 'Meydan Şampiyonu',
    description: 'Canlı bir meydan mini-etkinliğine katıl.',
    icon: 'crown',
    rewardTickets: 45,
  },
];

export function loadPassportStamps(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem(PASSPORT_STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const validIds = new Set(PASSPORT_STAMPS.map((s) => s.id));
    return parsed.filter((id): id is string => typeof id === 'string' && validIds.has(id));
  } catch {
    return [];
  }
}

export function grantPassportStamp(stampId: string): {
  granted: boolean;
  stamps: string[];
  rewardTickets: number;
} {
  const def = PASSPORT_STAMPS.find((s) => s.id === stampId);
  const current = loadPassportStamps();
  if (!def || current.includes(stampId)) {
    return { granted: false, stamps: current, rewardTickets: 0 };
  }
  const updated = [...current, stampId];
  if (typeof window !== 'undefined') {
    try {
      window.sessionStorage.setItem(PASSPORT_STORAGE_KEY, JSON.stringify(updated));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return { granted: true, stamps: updated, rewardTickets: def.rewardTickets };
}

export interface ScoreboardAnchor {
  id: string;
  label: string;
  position: Vec3;
  radius: number;
}

interface FlareParticle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  velocity: THREE.Vector3;
  age: number;
  life: number;
  phase: 'ascend' | 'burst';
}

function drawLeaderboardCanvas(
  canvas: HTMLCanvasElement,
  title: string,
  entries: LeaderboardEntry[],
  miniEvent: PlazaMiniEventState | null
): void {
  const ctx = canvas.getContext('2d')!;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = '#14171C';
  ctx.fillRect(0, 0, w, h);

  // Editorial brass frame
  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 10;
  ctx.strokeRect(10, 10, w - 20, h - 20);

  ctx.strokeStyle = 'rgba(212, 162, 89, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(24, 24, w - 48, h - 48);

  // Header (fit cleanly within board width so long Turkish titles never clip)
  ctx.fillStyle = '#D4A259';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 34px Georgia, serif';
  ctx.fillText(title.toUpperCase(), w / 2, 74, w - 88);

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(46, 112);
  ctx.lineTo(w - 46, 112);
  ctx.stroke();

  // Top 5 entries
  const shown = entries.slice(0, 5);
  if (shown.length === 0) {
    ctx.fillStyle = 'rgba(244, 239, 230, 0.72)';
    ctx.font = 'italic 26px Georgia, serif';
    ctx.fillText('İlk skorları bekliyoruz...', w / 2, 260);
    ctx.font = '500 20px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(212, 162, 89, 0.85)';
    ctx.fillText('Meydan oyunlarına katıl, tacı kap!', w / 2, 310);
  } else {
    shown.forEach((entry, idx) => {
      const y = 166 + idx * 68;
      const isLeader = idx === 0;

      ctx.fillStyle = isLeader ? 'rgba(212, 162, 89, 0.16)' : 'rgba(28, 33, 40, 0.9)';
      ctx.beginPath();
      ctx.roundRect(42, y - 24, w - 84, 52, 8);
      ctx.fill();

      ctx.textAlign = 'left';
      ctx.fillStyle = isLeader ? '#D4A259' : '#F4EFE6';
      ctx.font = isLeader ? 'bold 28px Georgia, serif' : 'bold 24px system-ui, sans-serif';
      const prefix = isLeader ? '♛ 1.' : `${idx + 1}.`;
      ctx.fillText(prefix, 58, y + 2);

      const safeName = entry.name.length > 14 ? `${entry.name.slice(0, 13)}…` : entry.name;
      ctx.fillStyle = '#F4EFE6';
      ctx.font = '600 24px system-ui, sans-serif';
      ctx.fillText(safeName, 128, y + 2);

      ctx.textAlign = 'right';
      ctx.fillStyle = '#D4A259';
      ctx.font = 'bold 24px system-ui, sans-serif';
      ctx.fillText(`${entry.score} ${entry.label}`.trim(), w - 58, y + 2);
    });
  }

  // Footer: active mini-event callout or passport reminder
  ctx.fillStyle = miniEvent?.active ? '#C24136' : '#2D5447';
  ctx.beginPath();
  ctx.roundRect(40, h - 102, w - 80, 58, 10);
  ctx.fill();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#F4EFE6';
  ctx.font = 'bold 22px system-ui, sans-serif';
  if (miniEvent?.active) {
    ctx.fillText(`CANLI ETKİNLİK: ${miniEvent.title}`, w / 2, h - 73, w - 104);
  } else {
    ctx.fillText('8-DAMGALI NİLFCON 2027 PASAPORTU', w / 2, h - 73, w - 104);
  }
}

export class LiveScoreboardsAndPassport {
  private readonly scene: THREE.Scene;
  private readonly collision?: SpatialCollision;
  private readonly root = new THREE.Group();
  private readonly crownMesh: THREE.Mesh;
  private readonly flareContainer = new THREE.Group();
  private readonly flares: FlareParticle[] = [];

  private readonly boardCanvas: HTMLCanvasElement;
  private readonly boardTex: THREE.CanvasTexture;
  private readonly flareGeo: THREE.SphereGeometry;
  private readonly beaconMat: THREE.MeshBasicMaterial;
  private readonly beaconRing: THREE.Mesh;

  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];

  private title = 'Canlı Meydan Skorları';
  private entries: LeaderboardEntry[] = [];
  private miniEvent: PlazaMiniEventState | null = null;
  private lastMiniEventStartedAt = 0;
  private disposed = false;

  constructor(scene: THREE.Scene, collision?: SpatialCollision) {
    this.scene = scene;
    this.collision = collision;
    this.root.name = 'Festive_LiveScoreboard';
    this.root.add(this.flareContainer);
    this.scene.add(this.root);

    this.boardCanvas = document.createElement('canvas');
    this.boardCanvas.width = 512;
    this.boardCanvas.height = 640;
    drawLeaderboardCanvas(this.boardCanvas, this.title, this.entries, this.miniEvent);
    this.boardTex = this.trackTex(new THREE.CanvasTexture(this.boardCanvas));
    this.boardTex.colorSpace = THREE.SRGBColorSpace;

    this.flareGeo = this.trackGeo(new THREE.SphereGeometry(0.14, 8, 6));

    this.beaconMat = this.trackMat(
      new THREE.MeshBasicMaterial({
        color: '#C24136',
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    const beaconGeo = this.trackGeo(new THREE.RingGeometry(1.15, 1.48, 32));
    beaconGeo.rotateX(-Math.PI / 2);
    this.beaconRing = new THREE.Mesh(beaconGeo, this.beaconMat);
    this.beaconRing.position.set(PLINTH_POSITION.x, 0.04, PLINTH_POSITION.z);
    this.root.add(this.beaconRing);

    this.crownMesh = this.buildPlinth();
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

  private buildPlinth(): THREE.Mesh {
    const g = new THREE.Group();
    g.position.set(PLINTH_POSITION.x, PLINTH_POSITION.y, PLINTH_POSITION.z);
    // Face slightly toward pond & central plaza
    g.rotation.y = Math.atan2(0 - PLINTH_POSITION.x, 12 - PLINTH_POSITION.z);

    const woodDarkMat = this.trackMat(PBRTextureFactory.createMaterial('wood_dark', 1, 2));
    const brassMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, { metalness: 0.88, roughness: 0.24 })
    );
    const stoneMat = this.trackMat(PBRTextureFactory.createMaterial('stone_wall', 2, 1));
    const slateMat = this.trackMat(PBRTextureFactory.createMaterial('roof_slate', 1.5, 1));

    // Grounded stone & brass pedestal base
    const step = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.55, 0.24, 1.15)), stoneMat);
    step.position.y = 0.12;
    step.receiveShadow = true;
    step.castShadow = true;
    g.add(step);

    const baseCollar = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.2, 0.56, 0.72)), woodDarkMat);
    baseCollar.position.y = 0.52;
    baseCollar.castShadow = true;
    g.add(baseCollar);

    const brassTrim = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.3, 0.08, 0.8)), brassMat);
    brassTrim.position.y = 0.82;
    g.add(brassTrim);

    // Tall editorial brass-framed signboard housing
    const housing = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.08, 2.52, 0.24)), brassMat);
    housing.position.y = 2.08;
    housing.castShadow = true;
    g.add(housing);

    // Crisp leaderboard CanvasTexture screen (front & back so readable from behind tower too)
    const screenMat = this.trackMat(
      new THREE.MeshStandardMaterial({
        map: this.boardTex,
        emissiveMap: this.boardTex,
        emissive: '#FFFFFF',
        emissiveIntensity: 0.5,
        roughness: 0.35,
      })
    );
    const screenGeo = this.trackGeo(new THREE.PlaneGeometry(1.9, 2.34));
    const front = new THREE.Mesh(screenGeo, screenMat);
    front.position.set(0, 2.08, 0.128);
    const back = new THREE.Mesh(screenGeo, screenMat);
    back.position.set(0, 2.08, -0.128);
    back.rotation.y = Math.PI;
    g.add(front, back);

    // Pitched copper/slate hood protecting the brass plinth
    const hood = new THREE.Mesh(this.trackGeo(new THREE.BoxGeometry(2.42, 0.18, 0.92)), slateMat);
    hood.position.y = 3.42;
    hood.castShadow = true;
    g.add(hood);

    // Slowly rotating golden crown finial atop the plinth
    const crownGeo = this.trackGeo(new THREE.CylinderGeometry(0.28, 0.22, 0.28, 6, 1, false));
    const crownMat = this.trackMat(
      PBRTextureFactory.createMaterial('brass', 1, 1, {
        metalness: 0.94,
        roughness: 0.16,
        emissive: '#D4A259',
        emissiveIntensity: 0.42,
      })
    );
    const crown = new THREE.Mesh(crownGeo, crownMat);
    crown.position.set(0, 3.82, 0);
    g.add(crown);

    // Warm gallery point light
    const light = new THREE.PointLight('#F2C57C', 2.0, 9, 1.8);
    light.position.set(0, 3.2, 0.85);
    g.add(light);

    this.root.add(g);

    this.collision?.addBox({
      id: 'festive_live_scoreboard',
      minX: PLINTH_POSITION.x - 1.35,
      maxX: PLINTH_POSITION.x + 1.35,
      minZ: PLINTH_POSITION.z - 0.75,
      maxZ: PLINTH_POSITION.z + 0.75,
      maxY: 3.6,
    });

    return crown;
  }

  private launchSignalFlare(): void {
    const rocketMat = new THREE.MeshBasicMaterial({
      color: '#D4A259',
      transparent: true,
      opacity: 1,
    });
    const rocket = new THREE.Mesh(this.flareGeo, rocketMat);
    rocket.position.set(PLINTH_POSITION.x, 3.8, PLINTH_POSITION.z);
    rocket.scale.setScalar(1.35);
    this.flareContainer.add(rocket);

    this.flares.push({
      mesh: rocket,
      mat: rocketMat,
      velocity: new THREE.Vector3(
        (Math.random() - 0.5) * 1.4,
        15.5 + Math.random() * 2.5,
        (Math.random() - 0.5) * 1.4
      ),
      age: 0,
      life: 1.15,
      phase: 'ascend',
    });
  }

  private spawnFlareBurst(origin: THREE.Vector3): void {
    const palette = ['#D4A259', '#C24136', '#F4EFE6'];
    const count = 24;
    for (let i = 0; i < count; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: palette[i % palette.length],
        transparent: true,
        opacity: 1,
      });
      const mesh = new THREE.Mesh(this.flareGeo, mat);
      mesh.position.copy(origin);
      mesh.scale.setScalar(0.85);
      this.flareContainer.add(mesh);

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = 3.2 + Math.random() * 4.2;

      this.flares.push({
        mesh,
        mat,
        velocity: new THREE.Vector3(
          Math.sin(phi) * Math.cos(theta) * speed,
          Math.cos(phi) * speed + 1.2,
          Math.sin(phi) * Math.sin(theta) * speed
        ),
        age: 0,
        life: 1.55 + Math.random() * 0.55,
        phase: 'burst',
      });
    }
  }

  setLeaderboard(title: string, entries: LeaderboardEntry[]): void {
    if (this.disposed) return;
    this.title = title || 'Canlı Meydan Skorları';
    this.entries = entries ? [...entries] : [];
    drawLeaderboardCanvas(this.boardCanvas, this.title, this.entries, this.miniEvent);
    this.boardTex.needsUpdate = true;
  }

  setMiniEvent(event: PlazaMiniEventState | null): void {
    if (this.disposed) return;
    const isNewActivation =
      event?.active === true && event.startedAtMs !== this.lastMiniEventStartedAt;
    this.miniEvent = event ? { ...event } : null;

    if (isNewActivation && event) {
      this.lastMiniEventStartedAt = event.startedAtMs;
      this.launchSignalFlare();
    }

    drawLeaderboardCanvas(this.boardCanvas, this.title, this.entries, this.miniEvent);
    this.boardTex.needsUpdate = true;
  }

  getAnchor(): ScoreboardAnchor {
    return {
      id: 'live_scoreboard_passport',
      label: 'Skorlar & 2027 Pasaportu',
      position: { x: PLINTH_POSITION.x, y: 1.6, z: PLINTH_POSITION.z },
      radius: 3.4,
    };
  }

  update(dt: number, time: number): void {
    if (this.disposed) return;
    const safeDt = Math.max(0, Math.min(0.08, dt));

    // Rotating golden crown atop the plinth
    this.crownMesh.rotation.y = time * 0.9;
    this.crownMesh.position.y = 3.82 + Math.sin(time * 2.2) * 0.06;

    // Auto-clear expired plaza mini-event locally as well as via server sync
    if (this.miniEvent?.active && this.miniEvent.endsAtMs > 0 && Date.now() >= this.miniEvent.endsAtMs) {
      this.miniEvent = {
        active: false,
        kind: null,
        title: '',
        startedAtMs: 0,
        endsAtMs: 0,
      };
    }

    // Crimson event beacon pulse when a plaza mini-event is live
    if (this.miniEvent?.active) {
      const pulse = 0.9 + Math.sin(time * 4.5) * 0.22;
      this.beaconRing.scale.set(pulse, 1, pulse);
      this.beaconMat.opacity = 0.35 + 0.3 * Math.sin(time * 4.5);
    } else {
      this.beaconMat.opacity = 0;
    }

    // Signal flare physics
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const p = this.flares[i];
      p.age += safeDt;

      if (p.phase === 'ascend') {
        p.velocity.y -= 3.2 * safeDt;
        p.mesh.position.addScaledVector(p.velocity, safeDt);
        if (p.age >= p.life) {
          const burstPos = p.mesh.position.clone();
          this.flareContainer.remove(p.mesh);
          p.mat.dispose();
          this.flares.splice(i, 1);
          this.spawnFlareBurst(burstPos);
        }
      } else {
        p.velocity.multiplyScalar(1 - 1.15 * safeDt);
        p.velocity.y -= 3.6 * safeDt;
        p.mesh.position.addScaledVector(p.velocity, safeDt);
        const fade = Math.max(0, 1 - p.age / p.life);
        p.mat.opacity = fade;
        p.mesh.scale.setScalar(0.35 + fade * 0.65);

        if (p.age >= p.life) {
          this.flareContainer.remove(p.mesh);
          p.mat.dispose();
          this.flares.splice(i, 1);
        }
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const p of this.flares) {
      this.flareContainer.remove(p.mesh);
      p.mat.dispose();
    }
    this.flares.length = 0;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
    this.collision?.removeByPrefix('festive_live_scoreboard');
    this.scene.remove(this.root);
  }
}
