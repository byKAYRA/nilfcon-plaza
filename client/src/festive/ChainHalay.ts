import * as THREE from 'three';
import type { PlayerState, Vec3 } from '@nilfcon/shared';

const JOIN_RING_RADIUS = 1.45;
const JOIN_DETECT_RADIUS = 4.2;
const FOLLOWER_SPACING = 1.15;

export interface JoinableHalayLeader {
  leaderId: string;
  leaderName: string;
  distance: number;
  joinPosition: Vec3;
  chainLength: number;
}

export interface HalayFollowerTarget {
  playerId: string;
  position: Vec3;
  rotationY: number;
  stepBounce: number;
}

interface LeaderRingVisual {
  group: THREE.Group;
  outerRing: THREE.Mesh;
  innerRing: THREE.Mesh;
  ringMat: THREE.MeshBasicMaterial;
  badgeMesh: THREE.Mesh;
  badgeMat: THREE.MeshBasicMaterial;
  connectorLine: THREE.Line;
  connectorGeo: THREE.BufferGeometry;
}

function createJoinBadgeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 384;
  canvas.height = 96;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = 'rgba(20, 23, 28, 0.9)';
  ctx.beginPath();
  ctx.roundRect(6, 6, canvas.width - 12, canvas.height - 12, 18);
  ctx.fill();

  ctx.strokeStyle = '#D4A259';
  ctx.lineWidth = 4;
  ctx.stroke();

  ctx.fillStyle = '#D4A259';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = 'bold 30px system-ui, -apple-system, sans-serif';
  ctx.fillText('HALAYA KATIL [E]', canvas.width / 2, canvas.height / 2 + 1);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function isPlayerDoingHalay(p: PlayerState): boolean {
  return p.activeDance === 'halay' || p.animState === 'emote_halay';
}

export class ChainHalay {
  private readonly scene: THREE.Scene;
  private readonly root = new THREE.Group();
  private readonly rings = new Map<string, LeaderRingVisual>();
  private readonly followerTargets = new Map<string, HalayFollowerTarget>();

  private readonly outerRingGeo: THREE.RingGeometry;
  private readonly innerRingGeo: THREE.RingGeometry;
  private readonly badgeGeo: THREE.PlaneGeometry;
  private readonly badgeTex: THREE.CanvasTexture;
  private readonly lineMat: THREE.LineBasicMaterial;

  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    this.root.name = 'Festive_ChainHalay';
    this.scene.add(this.root);

    this.outerRingGeo = new THREE.RingGeometry(JOIN_RING_RADIUS - 0.14, JOIN_RING_RADIUS, 36);
    this.outerRingGeo.rotateX(-Math.PI / 2);

    this.innerRingGeo = new THREE.RingGeometry(JOIN_RING_RADIUS - 0.45, JOIN_RING_RADIUS - 0.36, 36);
    this.innerRingGeo.rotateX(-Math.PI / 2);

    this.badgeGeo = new THREE.PlaneGeometry(1.9, 0.48);
    this.badgeTex = createJoinBadgeTexture();

    this.lineMat = new THREE.LineBasicMaterial({
      color: '#D4A259',
      transparent: true,
      opacity: 0.78,
    });
  }

  private getOrCreateRing(leaderId: string): LeaderRingVisual {
    const existing = this.rings.get(leaderId);
    if (existing) return existing;

    const group = new THREE.Group();
    const ringMat = new THREE.MeshBasicMaterial({
      color: '#D4A259',
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });

    const outerRing = new THREE.Mesh(this.outerRingGeo, ringMat);
    outerRing.position.y = 0.045;
    group.add(outerRing);

    const innerMat = ringMat.clone();
    innerMat.color = new THREE.Color('#F4EFE6');
    innerMat.opacity = 0.55;
    const innerRing = new THREE.Mesh(this.innerRingGeo, innerMat);
    innerRing.position.y = 0.04;
    group.add(innerRing);

    const badgeMat = new THREE.MeshBasicMaterial({
      map: this.badgeTex,
      transparent: true,
      opacity: 0.96,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const badgeMesh = new THREE.Mesh(this.badgeGeo, badgeMat);
    badgeMesh.position.set(0, 0.32, 0);
    badgeMesh.rotation.x = -Math.PI * 0.18;
    group.add(badgeMesh);

    const connectorGeo = new THREE.BufferGeometry();
    connectorGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(3 * 2), 3));
    const connectorLine = new THREE.Line(connectorGeo, this.lineMat);
    connectorLine.frustumCulled = false;

    this.root.add(group);
    this.root.add(connectorLine);

    const visual: LeaderRingVisual = {
      group,
      outerRing,
      innerRing,
      ringMat,
      badgeMesh,
      badgeMat,
      connectorLine,
      connectorGeo,
    };
    this.rings.set(leaderId, visual);
    return visual;
  }

  private removeRing(leaderId: string): void {
    const v = this.rings.get(leaderId);
    if (!v) return;
    this.root.remove(v.group);
    this.root.remove(v.connectorLine);
    v.ringMat.dispose();
    (v.innerRing.material as THREE.Material).dispose();
    v.badgeMat.dispose();
    v.connectorGeo.dispose();
    this.rings.delete(leaderId);
  }

  private computeJoinPoint(leader: PlayerState, followers: PlayerState[], time: number, bpm: number): Vec3 {
    const safeBpm = Math.max(60, Math.min(180, bpm || 118));
    const beatPhase = (time * safeBpm) / 60;
    const index = followers.length + 1;
    const backDist = index * FOLLOWER_SPACING + 0.55;
    const backAngle = leader.rotationY + Math.PI;
    const sway = Math.sin(beatPhase * Math.PI * 0.5 - index * 0.55) * 0.52;

    const dirX = Math.sin(backAngle);
    const dirZ = Math.cos(backAngle);
    const perpX = Math.cos(backAngle);
    const perpZ = -Math.sin(backAngle);

    return {
      x: leader.position.x + dirX * backDist + perpX * sway,
      y: leader.position.y,
      z: leader.position.z + dirZ * backDist + perpZ * sway,
    };
  }

  update(_dt: number, time: number, bpm: number, players: PlayerState[]): void {
    if (this.disposed) return;

    const safeBpm = Math.max(60, Math.min(180, bpm || 118));
    const beatPhase = (time * safeBpm) / 60;
    const pulse = 0.5 + 0.5 * Math.sin(beatPhase * Math.PI * 2);

    // Group active halay leaders and their followers
    const leaders = new Map<string, PlayerState>();
    const followersByLeader = new Map<string, PlayerState[]>();

    for (const p of players) {
      if (!p.connected) continue;
      if (!isPlayerDoingHalay(p)) continue;

      if (!p.halayLeaderId || p.halayLeaderId === p.id) {
        leaders.set(p.id, p);
      } else {
        const list = followersByLeader.get(p.halayLeaderId) ?? [];
        list.push(p);
        followersByLeader.set(p.halayLeaderId, list);
      }
    }

    // Recompute snake-chain targets synced to BPM
    this.followerTargets.clear();
    const activeLeaderIds = new Set<string>();

    for (const [leaderId, leader] of leaders.entries()) {
      activeLeaderIds.add(leaderId);
      const followers = followersByLeader.get(leaderId) ?? [];
      followers.sort((a, b) => a.id.localeCompare(b.id));

      const linePoints: number[] = [
        leader.position.x,
        leader.position.y + 0.92,
        leader.position.z,
      ];

      const backAngle = leader.rotationY + Math.PI;
      const dirX = Math.sin(backAngle);
      const dirZ = Math.cos(backAngle);
      const perpX = Math.cos(backAngle);
      const perpZ = -Math.sin(backAngle);

      followers.forEach((f, idx) => {
        const step = idx + 1;
        const dist = step * FOLLOWER_SPACING;
        const snakeSway = Math.sin(beatPhase * Math.PI * 0.5 - step * 0.62) * 0.48;
        const tx = leader.position.x + dirX * dist + perpX * snakeSway;
        const tz = leader.position.z + dirZ * dist + perpZ * snakeSway;
        const bounce = Math.abs(Math.sin(beatPhase * Math.PI - step * 0.4)) * 0.14;

        this.followerTargets.set(f.id, {
          playerId: f.id,
          position: { x: tx, y: leader.position.y + bounce, z: tz },
          rotationY: leader.rotationY + Math.sin(beatPhase * Math.PI * 0.5 - step * 0.62) * 0.25,
          stepBounce: bounce,
        });

        linePoints.push(tx, leader.position.y + 0.92 + bounce, tz);
      });

      const joinPos = this.computeJoinPoint(leader, followers, time, safeBpm);
      const visual = this.getOrCreateRing(leaderId);
      visual.group.position.set(joinPos.x, joinPos.y, joinPos.z);

      const scale = 0.92 + pulse * 0.16;
      visual.outerRing.scale.set(scale, 1, scale);
      visual.innerRing.scale.set(1.06 - pulse * 0.08, 1, 1.06 - pulse * 0.08);
      visual.outerRing.rotation.z = time * 0.6;
      visual.ringMat.opacity = 0.58 + pulse * 0.34;
      visual.badgeMesh.position.y = 0.3 + pulse * 0.07;

      // Update golden shoulder-link ribbon line connecting the snake chain
      if (linePoints.length >= 6) {
        visual.connectorLine.visible = true;
        visual.connectorGeo.setAttribute(
          'position',
          new THREE.Float32BufferAttribute(linePoints, 3)
        );
        visual.connectorGeo.computeBoundingSphere();
      } else {
        visual.connectorLine.visible = false;
      }
    }

    // Clean up rings for leaders no longer doing halay
    for (const leaderId of this.rings.keys()) {
      if (!activeLeaderIds.has(leaderId)) {
        this.removeRing(leaderId);
      }
    }
  }

  getFollowerTargets(): HalayFollowerTarget[] {
    return Array.from(this.followerTargets.values());
  }

  getFollowerTarget(playerId: string): HalayFollowerTarget | null {
    return this.followerTargets.get(playerId) ?? null;
  }

  getNearbyJoinableLeader(
    localPos: Vec3,
    localId: string,
    players: PlayerState[]
  ): JoinableHalayLeader | null {
    let best: JoinableHalayLeader | null = null;

    for (const p of players) {
      if (!p.connected || p.id === localId) continue;
      const isLeader = !p.halayLeaderId || p.halayLeaderId === p.id;
      if (!isPlayerDoingHalay(p) || !isLeader) continue;

      const followers = players.filter(
        (other) => other.connected && other.id !== p.id && other.halayLeaderId === p.id && isPlayerDoingHalay(other)
      );

      // Measure proximity to either the tail join ring or the leader directly
      const joinPos = this.computeJoinPoint(p, followers, performance.now() / 1000, 118);
      const dJoin = Math.hypot(localPos.x - joinPos.x, localPos.z - joinPos.z);
      const dLeader = Math.hypot(localPos.x - p.position.x, localPos.z - p.position.z);
      const dist = Math.min(dJoin, dLeader);

      if (dist <= JOIN_DETECT_RADIUS && (!best || dist < best.distance)) {
        best = {
          leaderId: p.id,
          leaderName: p.name,
          distance: dist,
          joinPosition: joinPos,
          chainLength: followers.length + 1,
        };
      }
    }

    return best;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const id of Array.from(this.rings.keys())) {
      this.removeRing(id);
    }
    this.followerTargets.clear();
    this.outerRingGeo.dispose();
    this.innerRingGeo.dispose();
    this.badgeGeo.dispose();
    this.badgeTex.dispose();
    this.lineMat.dispose();
    this.scene.remove(this.root);
  }
}
