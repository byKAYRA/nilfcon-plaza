import * as THREE from 'three';
import {
  LENS_LABELS,
  type CameraMode,
  type LensFilter,
  type PlacedCamera,
  type Vec3,
} from '@nilfcon/shared';
import { PBRTextureFactory } from '@/engine/PBRTextureFactory';

export interface RecordedClip {
  id: string;
  name: string;
  url: string;
  mimeType: string;
  extension: string;
  durationSec: number;
  sizeBytes: number;
  createdAt: number;
}

export interface MimeSupportInfo {
  supported: boolean;
  mimeType: string;
  extension: string;
  label: string;
}

export interface GroupPhotoPlayerInfo {
  name: string;
  position?: Vec3;
}

export interface GroupPhotoOptions {
  triggerDownload?: boolean;
  filename?: string;
}

const MAX_TRIPOD_CAMERAS = 6;
const DEFAULT_BASE_FOV = 54;
const FIRST_PERSON_FOV = 64;
const FIRST_PERSON_EYE_HEIGHT = 1.54;
const FIRST_PERSON_FORWARD_OFFSET = 0.54;
const FIRST_PERSON_NEAR = 0.08;

const MIME_CANDIDATES: ReadonlyArray<Omit<MimeSupportInfo, 'supported'>> = [
  { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', extension: '.mp4', label: 'MP4 (H.264)' },
  { mimeType: 'video/mp4', extension: '.mp4', label: 'MP4' },
  { mimeType: 'video/webm;codecs=vp9,opus', extension: '.webm', label: 'WebM (VP9)' },
  { mimeType: 'video/webm;codecs=vp8,opus', extension: '.webm', label: 'WebM (VP8)' },
  { mimeType: 'video/webm', extension: '.webm', label: 'WebM' },
];

interface TripodMeshEntry {
  group: THREE.Group;
  head: THREE.Group;
  tallyMat: THREE.MeshStandardMaterial;
  data: PlacedCamera;
}

function detectMimeSupport(): MimeSupportInfo {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    return {
      supported: false,
      mimeType: '',
      extension: '',
      label: 'Desteklenmiyor',
    };
  }
  for (const cand of MIME_CANDIDATES) {
    try {
      if (MediaRecorder.isTypeSupported(cand.mimeType)) {
        return { supported: true, ...cand };
      }
    } catch {
      // Continue trying remaining candidates
    }
  }
  return {
    supported: false,
    mimeType: '',
    extension: '',
    label: 'Desteklenmiyor',
  };
}

function disposeGroup(group: THREE.Group): void {
  const seenGeos = new Set<THREE.BufferGeometry>();
  const seenMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      if (obj.geometry && !seenGeos.has(obj.geometry)) {
        seenGeos.add(obj.geometry);
        obj.geometry.dispose();
      }
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const m of mats) {
        if (m && !seenMats.has(m)) {
          seenMats.add(m);
          m.dispose();
        }
      }
    }
  });
}

function createTripodMesh(cam: PlacedCamera): TripodMeshEntry {
  const group = new THREE.Group();
  group.name = `tripod_${cam.id}`;

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0x1e232a,
    roughness: 0.45,
    metalness: 0.55,
  });
  const legMat = new THREE.MeshStandardMaterial({
    color: 0x2c323b,
    roughness: 0.4,
    metalness: 0.72,
  });
  const brassMat = PBRTextureFactory.createMaterial('brass', 1, 1, {
    metalness: 0.85,
    roughness: 0.3,
  });
  const glassMat = new THREE.MeshStandardMaterial({
    color: 0x112030,
    roughness: 0.08,
    metalness: 0.9,
    emissive: 0x0b1a28,
    emissiveIntensity: 0.35,
  });
  const tallyMat = new THREE.MeshStandardMaterial({
    color: cam.isRecording ? 0xff2a2a : 0x772020,
    emissive: cam.isRecording ? 0xff1e1e : 0x330c0c,
    emissiveIntensity: cam.isRecording ? 2.4 : 0.4,
    roughness: 0.25,
    metalness: 0.1,
  });

  // Three angled tripod legs
  const legGeo = new THREE.CylinderGeometry(0.022, 0.016, 1.48, 8);
  const footGeo = new THREE.CylinderGeometry(0.032, 0.036, 0.04, 8);
  for (let i = 0; i < 3; i++) {
    const angle = (i * Math.PI * 2) / 3;
    const legPivot = new THREE.Group();
    legPivot.rotation.y = angle;
    legPivot.position.set(0, 1.24, 0);

    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(0, -0.64, 0.26);
    leg.rotation.x = -0.34;
    leg.castShadow = true;
    legPivot.add(leg);

    const foot = new THREE.Mesh(footGeo, bodyMat);
    foot.position.set(0, -1.22, 0.51);
    legPivot.add(foot);

    group.add(legPivot);
  }

  // Center column & brass collar
  const col = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.48, 10), legMat);
  col.position.y = 1.22;
  group.add(col);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.072, 0.07, 12), brassMat);
  collar.position.y = 1.28;
  group.add(collar);

  // Tilt head + cinema camera body
  const head = new THREE.Group();
  head.position.y = 1.48;

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.22, 0.36), bodyMat);
  body.castShadow = true;
  head.add(body);

  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.26), legMat);
  handle.position.set(0, 0.145, 0);
  head.add(handle);

  const handlePost = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, 0.04), brassMat);
  handlePost.position.set(0, 0.115, 0.08);
  head.add(handlePost);

  // Lens barrel facing local -Z
  const lensBarrel = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.078, 0.18, 16), bodyMat);
  lensBarrel.rotation.x = Math.PI / 2;
  lensBarrel.position.set(0, 0.0, -0.25);
  head.add(lensBarrel);

  const brassRing = new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 8, 20), brassMat);
  brassRing.position.set(0, 0.0, -0.32);
  head.add(brassRing);

  const lensGlass = new THREE.Mesh(new THREE.CircleGeometry(0.062, 16), glassMat);
  lensGlass.rotation.y = Math.PI;
  lensGlass.position.set(0, 0.0, -0.341);
  head.add(lensGlass);

  // Matte box hood
  const hood = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.18, 0.05), bodyMat);
  hood.position.set(0, 0, -0.345);
  head.add(hood);

  // Side viewfinder
  const vf = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.12), bodyMat);
  vf.position.set(0.14, 0.06, 0.06);
  head.add(vf);

  // Glowing REC tally light on top-front
  const tally = new THREE.Mesh(new THREE.SphereGeometry(0.028, 10, 10), tallyMat);
  tally.position.set(0, 0.135, -0.14);
  head.add(tally);

  group.add(head);
  group.position.set(cam.position.x, cam.position.y, cam.position.z);
  head.rotation.order = 'YXZ';
  head.rotation.y = cam.yaw;
  head.rotation.x = cam.pitch;

  return { group, head, tallyMat, data: cam };
}

export class CameraStudioSystem {
  private readonly scene: THREE.Scene;
  private readonly mainCamera: THREE.PerspectiveCamera;
  private readonly getCanvas: () => HTMLCanvasElement;
  private readonly getAudioStream: () => MediaStream | null;

  private readonly tripods = new Map<string, TripodMeshEntry>();
  private mode: CameraMode = 'third_person';
  private activeTripodId: string | null = null;
  private zoomFov = 50;
  private lens: LensFilter = 'natural';

  private readonly mimeInfo: MimeSupportInfo;
  private recorder: MediaRecorder | null = null;
  private recordedChunks: Blob[] = [];
  private recordStartMs = 0;
  private recordStream: MediaStream | null = null;
  private currentClipName = '';
  private clips: RecordedClip[] = [];
  private stopResolver: ((clip: RecordedClip | null) => void) | null = null;

  private readonly euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly baseNear: number;
  private readonly prevPlayerPos = new THREE.Vector3();
  private hasPrevPlayerPos = false;
  private walkBobPhase = 0;
  private walkBobAmount = 0;

  constructor(
    scene: THREE.Scene,
    mainCamera: THREE.PerspectiveCamera,
    getCanvas: () => HTMLCanvasElement,
    getAudioStream: () => MediaStream | null
  ) {
    this.scene = scene;
    this.mainCamera = mainCamera;
    this.getCanvas = getCanvas;
    this.getAudioStream = getAudioStream;
    this.mimeInfo = detectMimeSupport();
    this.baseNear = mainCamera.near;
  }

  syncCameras(cameras: PlacedCamera[]): void {
    const limited = cameras.slice(0, MAX_TRIPOD_CAMERAS);
    const aliveIds = new Set<string>();

    for (const cam of limited) {
      aliveIds.add(cam.id);
      const existing = this.tripods.get(cam.id);
      if (existing) {
        existing.data = cam;
        existing.group.position.set(cam.position.x, cam.position.y, cam.position.z);
        existing.head.rotation.y = cam.yaw;
        existing.head.rotation.x = cam.pitch;
      } else {
        const entry = createTripodMesh(cam);
        this.tripods.set(cam.id, entry);
        this.scene.add(entry.group);
      }
    }

    for (const [id, entry] of this.tripods.entries()) {
      if (!aliveIds.has(id)) {
        this.scene.remove(entry.group);
        disposeGroup(entry.group);
        this.tripods.delete(id);
        if (this.activeTripodId === id) {
          this.activeTripodId = null;
          if (this.mode === 'tripod_fixed') {
            this.mode = 'third_person';
          }
        }
      }
    }
  }

  getCameras(): PlacedCamera[] {
    return Array.from(this.tripods.values()).map((e) => ({
      ...e.data,
      position: { ...e.data.position },
    }));
  }

  setMode(mode: CameraMode, cameraId?: string): void {
    this.mode = mode;
    if (mode === 'tripod_fixed') {
      if (cameraId && this.tripods.has(cameraId)) {
        this.activeTripodId = cameraId;
      } else if (!this.activeTripodId || !this.tripods.has(this.activeTripodId)) {
        const first = this.tripods.keys().next();
        this.activeTripodId = first.done ? null : first.value;
      }
      if (!this.activeTripodId) {
        this.mode = 'third_person';
      }
    }

    let projDirty = false;
    if (this.mode === 'first_person') {
      this.hasPrevPlayerPos = false;
      this.walkBobAmount = 0;
      const targetNear = Math.min(this.baseNear, FIRST_PERSON_NEAR);
      if (Math.abs(this.mainCamera.near - targetNear) > 0.001) {
        this.mainCamera.near = targetNear;
        projDirty = true;
      }
      const targetFov = this.zoomFov === 50 ? FIRST_PERSON_FOV : this.zoomFov;
      if (Math.abs(this.mainCamera.fov - targetFov) > 0.01) {
        this.mainCamera.fov = targetFov;
        projDirty = true;
      }
    } else {
      this.hasPrevPlayerPos = false;
      if (Math.abs(this.mainCamera.near - this.baseNear) > 0.001) {
        this.mainCamera.near = this.baseNear;
        projDirty = true;
      }
      if (this.mode === 'third_person' && Math.abs(this.mainCamera.fov - DEFAULT_BASE_FOV) > 0.01) {
        this.mainCamera.fov = DEFAULT_BASE_FOV;
        projDirty = true;
      }
    }

    if (projDirty) {
      this.mainCamera.updateProjectionMatrix();
    }
  }

  getMode(): CameraMode {
    return this.mode;
  }

  getActiveTripodId(): string | null {
    return this.activeTripodId;
  }

  setZoomFov(fov: number): void {
    this.zoomFov = Math.max(20, Math.min(90, fov));
  }

  getZoomFov(): number {
    return this.zoomFov;
  }

  setLens(lens: LensFilter): void {
    if (lens in LENS_LABELS) {
      this.lens = lens;
    }
  }

  getLens(): LensFilter {
    return this.lens;
  }

  getLensLabel(): string {
    return LENS_LABELS[this.lens];
  }

  update(
    dt: number,
    time: number,
    playerPos: Vec3,
    playerRotY: number,
    lookYaw: number,
    lookPitch: number
  ): void {
    // Animate tally REC lights on all 3D tripod cameras
    for (const entry of this.tripods.values()) {
      const recording =
        entry.data.isRecording ||
        (this.isRecording() && this.mode === 'tripod_fixed' && this.activeTripodId === entry.data.id);
      if (recording) {
        const pulse = 0.5 + 0.5 * Math.sin(time * 7.5);
        entry.tallyMat.color.setHex(0xff2828);
        entry.tallyMat.emissive.setHex(0xff1414);
        entry.tallyMat.emissiveIntensity = 1.1 + pulse * 2.1;
      } else {
        entry.tallyMat.color.setHex(0x6e2020);
        entry.tallyMat.emissive.setHex(0x2d0b0b);
        entry.tallyMat.emissiveIntensity = 0.35;
      }
      // Hide currently active tripod body right in front of the lens
      entry.group.visible = !(this.mode === 'tripod_fixed' && this.activeTripodId === entry.data.id);
    }

    if (this.mode === 'third_person') return;

    const clampedDt = Math.min(Math.max(dt, 0), 0.1);
    const fovLerp = 1 - Math.exp(-10 * clampedDt);

    if (this.mode === 'first_person') {
      let horizSpeed = 0;
      if (this.hasPrevPlayerPos && clampedDt > 0.0001) {
        const dx = playerPos.x - this.prevPlayerPos.x;
        const dz = playerPos.z - this.prevPlayerPos.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 2.5) {
          horizSpeed = Math.min(12, dist / clampedDt);
        }
      }
      this.prevPlayerPos.set(playerPos.x, playerPos.y, playerPos.z);
      this.hasPrevPlayerPos = true;

      const targetBobAmp = Math.min(1, horizSpeed / 4.2);
      const bobLerp = 1 - Math.exp(-10 * clampedDt);
      this.walkBobAmount += (targetBobAmp - this.walkBobAmount) * bobLerp;
      this.walkBobPhase += clampedDt * (horizSpeed > 0.18 ? 9.4 : 1.8);

      const walkBobY = Math.sin(this.walkBobPhase) * 0.036 * this.walkBobAmount;
      const idleBreathY = Math.sin(time * 2.0) * 0.008 * (1 - this.walkBobAmount);
      const bobY = walkBobY + idleBreathY;
      const swayX = Math.cos(this.walkBobPhase * 0.5) * 0.016 * this.walkBobAmount;
      const roll = Math.cos(this.walkBobPhase * 0.5) * 0.0045 * this.walkBobAmount;

      const sinY = Math.sin(lookYaw);
      const cosY = Math.cos(lookYaw);
      this.mainCamera.position.set(
        playerPos.x + sinY * FIRST_PERSON_FORWARD_OFFSET - cosY * swayX,
        playerPos.y + FIRST_PERSON_EYE_HEIGHT + bobY,
        playerPos.z + cosY * FIRST_PERSON_FORWARD_OFFSET + sinY * swayX
      );
      this.euler.set(-lookPitch, lookYaw + Math.PI, roll, 'YXZ');
      this.mainCamera.quaternion.setFromEuler(this.euler);

      const targetFov = this.zoomFov === 50 ? FIRST_PERSON_FOV : this.zoomFov;
      if (Math.abs(this.mainCamera.fov - targetFov) > 0.01) {
        this.mainCamera.fov += (targetFov - this.mainCamera.fov) * fovLerp;
        this.mainCamera.updateProjectionMatrix();
      }
      return;
    }

    if (this.mode === 'handheld_pov') {
      // Organic breathing/walking sway for realistic handheld camcorder feel.
      // Three.js PerspectiveCamera looks down local -Z, whereas lookYaw points along (+sin, +cos)
      // and positive lookPitch pitches downward in third_person — so align POV via (lookYaw + PI, -lookPitch).
      const bobY = Math.sin(time * 2.4) * 0.025 + Math.sin(time * 5.2) * 0.008;
      const swayX = Math.cos(time * 1.7) * 0.015;
      const roll = Math.sin(time * 1.35) * 0.007;

      const sinY = Math.sin(lookYaw);
      const cosY = Math.cos(lookYaw);
      this.mainCamera.position.set(
        playerPos.x - cosY * swayX + sinY * 0.16,
        playerPos.y + 1.62 + bobY,
        playerPos.z + sinY * swayX + cosY * 0.16
      );
      this.euler.set(-lookPitch, lookYaw + Math.PI, roll, 'YXZ');
      this.mainCamera.quaternion.setFromEuler(this.euler);

      this.mainCamera.fov += (this.zoomFov - this.mainCamera.fov) * fovLerp;
      this.mainCamera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'handheld_vlog') {
      // Selfie/vlog arm holding camera in front and slightly to the side looking back at player + friends behind
      const armDist = 2.05;
      const sideOffset = 0.38;
      const bobY = Math.sin(time * 2.1) * 0.028;
      const dirX = Math.sin(playerRotY);
      const dirZ = Math.cos(playerRotY);
      const rightX = Math.cos(playerRotY);
      const rightZ = -Math.sin(playerRotY);

      const camX = playerPos.x + dirX * armDist + rightX * sideOffset;
      const camY = playerPos.y + 1.72 + bobY;
      const camZ = playerPos.z + dirZ * armDist + rightZ * sideOffset;

      this.mainCamera.position.set(camX, camY, camZ);
      this.mainCamera.lookAt(playerPos.x, playerPos.y + 1.32, playerPos.z);
      this.mainCamera.fov += (Math.min(68, this.zoomFov + 8) - this.mainCamera.fov) * fovLerp;
      this.mainCamera.updateProjectionMatrix();
      return;
    }

    if (this.mode === 'tripod_fixed' && this.activeTripodId) {
      const entry = this.tripods.get(this.activeTripodId);
      if (!entry) return;
      const d = entry.data;
      this.mainCamera.position.set(d.position.x, d.position.y + 1.48, d.position.z);
      this.euler.set(d.pitch, d.yaw, 0, 'YXZ');
      this.mainCamera.quaternion.setFromEuler(this.euler);
      const targetFov = Math.max(20, Math.min(95, d.fov));
      this.mainCamera.fov += (targetFov - this.mainCamera.fov) * fovLerp;
      this.mainCamera.updateProjectionMatrix();
    }
  }

  // ==================== VIDEO RECORDING ====================

  getSupportedMimeInfo(): MimeSupportInfo {
    return { ...this.mimeInfo };
  }

  isRecording(): boolean {
    return this.recorder !== null && this.recorder.state === 'recording';
  }

  getRecordingDurationSec(): number {
    if (!this.isRecording()) return 0;
    return Math.max(0, (performance.now() - this.recordStartMs) / 1000);
  }

  startRecording(label?: string): { ok: boolean; error?: string; mimeInfo?: MimeSupportInfo } {
    if (this.isRecording()) {
      return { ok: false, error: 'Zaten kayıt yapılıyor.' };
    }
    if (!this.mimeInfo.supported) {
      return {
        ok: false,
        error: 'Tarayıcın video kaydını (MediaRecorder) desteklemiyor.',
        mimeInfo: this.getSupportedMimeInfo(),
      };
    }

    const canvas = this.getCanvas();
    if (!canvas || typeof canvas.captureStream !== 'function') {
      return { ok: false, error: 'Canvas görüntü akışı alınamadı.' };
    }

    const videoStream = canvas.captureStream(30);
    const combined = new MediaStream();
    for (const vt of videoStream.getVideoTracks()) {
      combined.addTrack(vt);
    }
    const audioStream = this.getAudioStream();
    if (audioStream) {
      for (const at of audioStream.getAudioTracks()) {
        combined.addTrack(at);
      }
    }

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combined, {
        mimeType: this.mimeInfo.mimeType,
        videoBitsPerSecond: 4_500_000,
      });
    } catch {
      for (const tr of combined.getVideoTracks()) tr.stop();
      return { ok: false, error: 'Video kaydedici başlatılamadı.' };
    }

    this.recordedChunks = [];
    this.recordStream = combined;
    this.recorder = recorder;
    this.recordStartMs = performance.now();
    this.currentClipName =
      label?.trim() || `nilfcon-2027-${new Date().toISOString().slice(11, 19).replace(/:/g, '-')}`;

    recorder.ondataavailable = (ev) => {
      if (ev.data && ev.data.size > 0) {
        this.recordedChunks.push(ev.data);
      }
    };

    recorder.onstop = () => {
      const durationSec = Math.max(0.1, (performance.now() - this.recordStartMs) / 1000);
      const blob = new Blob(this.recordedChunks, { type: this.mimeInfo.mimeType });
      this.recordedChunks = [];

      if (this.recordStream) {
        for (const vt of this.recordStream.getVideoTracks()) vt.stop();
        this.recordStream = null;
      }
      this.recorder = null;

      let clip: RecordedClip | null = null;
      if (blob.size > 0) {
        const url = URL.createObjectURL(blob);
        clip = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
          name: `${this.currentClipName}${this.mimeInfo.extension}`,
          url,
          mimeType: this.mimeInfo.mimeType,
          extension: this.mimeInfo.extension,
          durationSec,
          sizeBytes: blob.size,
          createdAt: Date.now(),
        };
        this.clips.unshift(clip);
      }

      if (this.stopResolver) {
        const resolve = this.stopResolver;
        this.stopResolver = null;
        resolve(clip);
      }
    };

    recorder.start(250);
    return { ok: true, mimeInfo: this.getSupportedMimeInfo() };
  }

  stopRecording(): Promise<RecordedClip | null> {
    if (!this.recorder || this.recorder.state === 'inactive') {
      return Promise.resolve(null);
    }
    return new Promise((resolve) => {
      this.stopResolver = resolve;
      this.recorder?.stop();
    });
  }

  getClips(): RecordedClip[] {
    return this.clips.map((c) => ({ ...c }));
  }

  deleteClip(id: string): boolean {
    const idx = this.clips.findIndex((c) => c.id === id);
    if (idx === -1) return false;
    URL.revokeObjectURL(this.clips[idx].url);
    this.clips.splice(idx, 1);
    return true;
  }

  downloadClip(id: string): boolean {
    const clip = this.clips.find((c) => c.id === id);
    if (!clip) return false;
    const a = document.createElement('a');
    a.href = clip.url;
    a.download = clip.name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    return true;
  }

  // ==================== INSTANT GROUP PHOTO ====================

  captureGroupPhoto(
    playersInfo: GroupPhotoPlayerInfo[],
    turkeyClockText: string,
    options?: GroupPhotoOptions
  ): string {
    const srcCanvas = this.getCanvas();
    const width = Math.max(640, srcCanvas.width || 1280);
    const height = Math.max(360, srcCanvas.height || 720);

    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const ctx = out.getContext('2d');
    if (!ctx) return '';

    // Base frame from WebGL canvas
    ctx.drawImage(srcCanvas, 0, 0, width, height);

    // Subtle warm vignette
    const rad = Math.max(width, height) * 0.72;
    const vig = ctx.createRadialGradient(
      width * 0.5,
      height * 0.46,
      rad * 0.35,
      width * 0.5,
      height * 0.5,
      rad
    );
    vig.addColorStop(0, 'rgba(255, 224, 178, 0.03)');
    vig.addColorStop(0.75, 'rgba(24, 16, 10, 0.14)');
    vig.addColorStop(1, 'rgba(18, 12, 8, 0.52)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, width, height);

    // Soft editorial bottom gradient for postcard stamp legibility
    const stripH = Math.round(height * 0.18);
    const bottomGrad = ctx.createLinearGradient(0, height - stripH, 0, height);
    bottomGrad.addColorStop(0, 'rgba(16, 14, 12, 0)');
    bottomGrad.addColorStop(0.45, 'rgba(16, 14, 12, 0.58)');
    bottomGrad.addColorStop(1, 'rgba(16, 14, 12, 0.86)');
    ctx.fillStyle = bottomGrad;
    ctx.fillRect(0, height - stripH, width, stripH);

    // Fine brass editorial frame
    const pad = Math.round(Math.min(width, height) * 0.025);
    ctx.strokeStyle = 'rgba(212, 162, 89, 0.65)';
    ctx.lineWidth = Math.max(2, Math.round(width * 0.002));
    ctx.strokeRect(pad, pad, width - pad * 2, height - pad * 2);

    // Crisp editorial postcard stamp
    const titleSize = Math.max(18, Math.round(height * 0.036));
    const subSize = Math.max(12, Math.round(height * 0.02));
    ctx.textBaseline = 'bottom';

    const names = playersInfo
      .map((p) => p.name.trim())
      .filter(Boolean)
      .slice(0, 12);

    ctx.font = `600 ${titleSize}px "Georgia", "Times New Roman", serif`;
    ctx.fillStyle = '#F4EFE6';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 8;
    const stampText = `01.01.2027 · NilfCon Yılbaşı Meydanı · Saat ${turkeyClockText}`;
    ctx.fillText(stampText, pad + 18, height - pad - (names.length > 0 ? subSize + 14 : 12));

    if (names.length > 0) {
      ctx.font = `500 ${subSize}px system-ui, -apple-system, sans-serif`;
      ctx.fillStyle = '#D4A259';
      ctx.shadowBlur = 4;
      ctx.fillText(names.join(' · '), pad + 18, height - pad - 10);
    }

    // Corner lens badge (top right)
    ctx.shadowBlur = 0;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.font = `500 ${Math.max(11, Math.round(height * 0.017))}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(244, 239, 230, 0.78)';
    ctx.fillText(`${LENS_LABELS[this.lens]}`, width - pad - 14, pad + 12);
    ctx.textAlign = 'left';

    const dataUrl = out.toDataURL('image/png');

    if (options?.triggerDownload !== false) {
      const a = document.createElement('a');
      a.href = dataUrl;
      a.download =
        options?.filename || `nilfcon-2027-${turkeyClockText.replace(/:/g, '-')}.png`;
      document.body.appendChild(a);
      a.click();
      a.remove();
    }

    return dataUrl;
  }

  dispose(): void {
    if (this.recorder && this.recorder.state !== 'inactive') {
      try {
        this.recorder.stop();
      } catch {
        // Ignore
      }
    }
    this.recorder = null;
    if (this.recordStream) {
      for (const tr of this.recordStream.getVideoTracks()) tr.stop();
      this.recordStream = null;
    }
    for (const clip of this.clips) {
      URL.revokeObjectURL(clip.url);
    }
    this.clips = [];
    for (const entry of this.tripods.values()) {
      this.scene.remove(entry.group);
      disposeGroup(entry.group);
    }
    this.tripods.clear();
  }
}
