import * as THREE from 'three';
import {
  BloomEffect,
  EffectComposer,
  EffectPass,
  RenderPass,
  SMAAEffect,
  ToneMappingEffect,
  ToneMappingMode,
  VignetteEffect,
} from 'postprocessing';
import { PLAZA_HALF, type QualityPreset } from '@nilfcon/shared';
import { PBRTextureFactory } from './PBRTextureFactory';

export interface ColliderBox {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY?: number;
  maxY?: number;
  walkable?: boolean;
}

export interface ColliderCircle {
  id: string;
  x: number;
  z: number;
  radius: number;
  minY?: number;
  maxY?: number;
  walkable?: boolean;
}

export class SpatialCollision {
  private boxes: ColliderBox[] = [];
  private circles: ColliderCircle[] = [];

  clear(): void {
    this.boxes = [];
    this.circles = [];
  }

  addBox(box: ColliderBox): void {
    this.boxes.push(box);
  }

  addCircle(circle: ColliderCircle): void {
    this.circles.push(circle);
  }

  removeByPrefix(prefix: string): void {
    this.boxes = this.boxes.filter((b) => !b.id.startsWith(prefix));
    this.circles = this.circles.filter((c) => !c.id.startsWith(prefix));
  }

  /**
   * True 3D height-aware collision & climbable/walkable top-surface resolver.
   * Any collider whose top (`maxY`) is within step/jump reach lets the player
   * land and walk ON TOP of it instead of hitting an invisible wall!
   */
  resolve3D(
    x: number,
    y: number,
    z: number,
    playerRadius = 0.48,
    maxBound = PLAZA_HALF - 8,
    stepHeight = 0.42
  ): { x: number; z: number; supportY: number } {
    let rx = Math.max(-maxBound, Math.min(maxBound, x));
    let rz = Math.max(-maxBound, Math.min(maxBound, z));
    let supportY = -Infinity;

    for (let pass = 0; pass < 2; pass++) {
      for (const c of this.circles) {
        const minY = c.minY ?? 0;
        const maxY = c.maxY ?? 99;
        const walkable = c.walkable !== false;
        const dx = rx - c.x;
        const dz = rz - c.z;
        const minDist = c.radius + playerRadius;
        const d2 = dx * dx + dz * dz;
        if (d2 < minDist * minDist) {
          if (walkable && y >= maxY - stepHeight) {
            if (d2 <= (c.radius + 0.25) * (c.radius + 0.25)) {
              supportY = Math.max(supportY, maxY);
            }
          } else if (y + 1.5 > minY) {
            const d = Math.sqrt(d2) || 0.001;
            rx = c.x + (dx / d) * minDist;
            rz = c.z + (dz / d) * minDist;
          }
        }
      }

      for (const b of this.boxes) {
        const minY = b.minY ?? 0;
        const maxY = b.maxY ?? 99;
        const walkable = b.walkable !== false;
        const closestX = Math.max(b.minX, Math.min(rx, b.maxX));
        const closestZ = Math.max(b.minZ, Math.min(rz, b.maxZ));
        const dx = rx - closestX;
        const dz = rz - closestZ;
        const d2 = dx * dx + dz * dz;
        if (d2 < playerRadius * playerRadius) {
          if (walkable && y >= maxY - stepHeight) {
            if (
              rx >= b.minX - 0.22 &&
              rx <= b.maxX + 0.22 &&
              rz >= b.minZ - 0.22 &&
              rz <= b.maxZ + 0.22
            ) {
              supportY = Math.max(supportY, maxY);
            }
          } else if (y + 1.5 > minY) {
            if (d2 > 0.00001) {
              const d = Math.sqrt(d2);
              const push = playerRadius - d;
              rx += (dx / d) * push;
              rz += (dz / d) * push;
            } else {
              const left = Math.abs(rx - b.minX);
              const right = Math.abs(b.maxX - rx);
              const top = Math.abs(rz - b.minZ);
              const bottom = Math.abs(b.maxZ - rz);
              const m = Math.min(left, right, top, bottom);
              if (m === left) rx = b.minX - playerRadius;
              else if (m === right) rx = b.maxX + playerRadius;
              else if (m === top) rz = b.minZ - playerRadius;
              else rz = b.maxZ + playerRadius;
            }
          }
        }
      }
    }

    return { x: rx, z: rz, supportY };
  }

  resolve(x: number, z: number, playerRadius = 0.52, maxBound = PLAZA_HALF - 8): { x: number; z: number } {
    const r = this.resolve3D(x, 0, z, playerRadius, maxBound, 0);
    return { x: r.x, z: r.z };
  }
}

export function detectIsMobile(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const narrow = window.innerWidth <= 900;
  return coarse || narrow;
}

export function detectDefaultQuality(): QualityPreset {
  return 'balanced';
}

export class EngineCore {
  public readonly renderer: THREE.WebGLRenderer;
  public readonly scene: THREE.Scene;
  public readonly camera: THREE.PerspectiveCamera;
  public readonly collision = new SpatialCollision();
  public composer: EffectComposer | null = null;
  private bloomEffect: BloomEffect | null = null;
  private quality: QualityPreset;
  private container: HTMLElement;
  private smoothedFps = 60;
  private currentFps = 60;
  private fpsWarmupFrames = 0;
  private shadowRefreshTimer = 0;
  private scaleDownHold = 0;
  private scaleUpHold = 0;
  private scaleCooldown = 0;
  private maxDprCap = 2;
  private minDprCap = 0.85;
  private dprCap = 2;

  constructor(container: HTMLElement, initialQuality?: QualityPreset) {
    this.container = container;
    this.quality = initialQuality ?? detectDefaultQuality();

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#131b26');
    this.scene.fog = new THREE.FogExp2('#182436', 0.0085);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(58, w / Math.max(1, h), 0.12, 480);
    this.camera.position.set(0, 7.5, 22);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !detectIsMobile(),
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false, // Prevents per-frame ANGLE framebuffer copy judder (snapshot renders on demand)
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.18;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.info.autoReset = true;

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    PBRTextureFactory.setMaxAnisotropy(maxAniso);

    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.touchAction = 'none';

    this.applyQuality(this.quality);
    this.resize();
  }

  private setupPostProcessing(useBloom: boolean, useSmaa: boolean): void {
    if (this.composer) {
      this.composer.dispose();
      this.composer = null;
      this.bloomEffect = null;
    }
    if (!useBloom && !useSmaa) return;

    try {
      const composer = new EffectComposer(this.renderer, {
        frameBufferType: THREE.HalfFloatType,
      });
      composer.addPass(new RenderPass(this.scene, this.camera));

      const effects: ConstructorParameters<typeof EffectPass>[1][] = [];
      if (useBloom) {
        this.bloomEffect = new BloomEffect({
          mipmapBlur: true,
          resolutionScale: 0.35,
          luminanceThreshold: 1.08,
          luminanceSmoothing: 0.14,
          intensity: 0.38,
        });
        effects.push(this.bloomEffect);
      }
      if (useSmaa) {
        effects.push(new SMAAEffect());
      }
      effects.push(new VignetteEffect({ darkness: 0.28, offset: 0.42 }));
      effects.push(new ToneMappingEffect({ mode: ToneMappingMode.ACES_FILMIC }));

      composer.addPass(new EffectPass(this.camera, ...effects));
      this.composer = composer;
    } catch {
      this.composer = null;
      this.bloomEffect = null;
    }
  }

  applyQuality(preset: QualityPreset): void {
    this.quality = preset;
    const isMobile = detectIsMobile();

    if (preset === 'ultra') {
      this.maxDprCap = Math.min(window.devicePixelRatio || 1, 1.75);
      this.minDprCap = Math.min(this.maxDprCap, 1.0);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      this.setupPostProcessing(true, true);
    } else if (preset === 'high') {
      this.maxDprCap = Math.min(window.devicePixelRatio || 1, isMobile ? 1.25 : 1.5);
      this.minDprCap = Math.min(this.maxDprCap, 0.85);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.setupPostProcessing(true, false);
    } else if (preset === 'balanced') {
      this.maxDprCap = Math.min(window.devicePixelRatio || 1, isMobile ? 1.0 : 1.25);
      this.minDprCap = Math.min(this.maxDprCap, 0.75);
      this.renderer.shadowMap.enabled = true;
      this.renderer.shadowMap.type = THREE.PCFShadowMap;
      this.setupPostProcessing(false, false);
    } else {
      this.maxDprCap = 0.9;
      this.minDprCap = 0.7;
      this.renderer.shadowMap.enabled = false;
      this.setupPostProcessing(false, false);
    }
    this.renderer.shadowMap.needsUpdate = true;

    this.dprCap = this.maxDprCap;
    this.scaleDownHold = 0;
    this.scaleUpHold = 0;
    this.scaleCooldown = 2.0;

    this.renderer.setPixelRatio(this.dprCap);
    this.resize();
  }

  getQuality(): QualityPreset {
    return this.quality;
  }

  getFps(): number {
    return this.currentFps;
  }

  getDrawCalls(): number {
    return this.renderer.info.render.calls;
  }

  resize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
  }

  render(dt: number): void {
    if (dt > 0 && dt < 0.5) {
      const instantFps = Math.min(144, 1 / dt);
      // Smooth EMA (zero per-frame array allocation)
      const alpha = Math.min(1, dt * 3.5);
      this.smoothedFps =
        this.fpsWarmupFrames < 6
          ? instantFps
          : this.smoothedFps + (instantFps - this.smoothedFps) * alpha;
      this.fpsWarmupFrames++;
      this.currentFps = Math.round(this.smoothedFps);

      // Hysteresis-based dynamic resolution scaling (only triggers on sustained low FPS < 36 so high-FPS GPUs never stall from canvas resize)
      if (this.scaleCooldown > 0) {
        this.scaleCooldown = Math.max(0, this.scaleCooldown - dt);
      } else if (this.fpsWarmupFrames >= 45) {
        let nextDpr = this.dprCap;
        if (this.smoothedFps < 36 && this.dprCap > this.minDprCap + 0.005) {
          this.scaleDownHold += dt;
          this.scaleUpHold = 0;
          if (this.scaleDownHold >= 3.0) {
            const step = this.smoothedFps < 26 ? 0.15 : 0.08;
            nextDpr = Math.max(this.minDprCap, Math.round((this.dprCap - step) * 100) / 100);
            this.scaleDownHold = 0;
            this.scaleCooldown = 4.0;
          }
        } else if (this.smoothedFps >= 58 && this.dprCap < this.maxDprCap - 0.005) {
          this.scaleUpHold += dt;
          this.scaleDownHold = 0;
          if (this.scaleUpHold >= 5.0) {
            nextDpr = Math.min(this.maxDprCap, Math.round((this.dprCap + 0.05) * 100) / 100);
            this.scaleUpHold = 0;
            this.scaleCooldown = 5.0;
          }
        } else {
          this.scaleDownHold = Math.max(0, this.scaleDownHold - dt * 0.5);
          this.scaleUpHold = Math.max(0, this.scaleUpHold - dt * 0.5);
        }

        if (nextDpr !== this.dprCap) {
          this.dprCap = nextDpr;
          this.renderer.setPixelRatio(this.dprCap);
          this.composer?.setSize(
            this.container.clientWidth || window.innerWidth,
            Math.max(1, this.container.clientHeight || window.innerHeight)
          );
        }
      }
    }

    // Throttle dynamic shadow map refreshes (~20 Hz) to cut GPU shadow-pass cost dramatically
    if (this.renderer.shadowMap.enabled) {
      this.shadowRefreshTimer += dt;
      if (this.shadowRefreshTimer >= 0.05) {
        this.shadowRefreshTimer = 0;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    // Throttle dynamic shadow map refreshes (~20 Hz) to cut GPU shadow-pass cost dramatically
    if (this.renderer.shadowMap.enabled) {
      this.shadowRefreshTimer += dt;
      if (this.shadowRefreshTimer >= 0.05) {
        this.shadowRefreshTimer = 0;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }

    if (this.composer) {
      this.composer.render(dt);
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }

  setBloomIntensity(intensity: number): void {
    if (this.bloomEffect) {
      this.bloomEffect.intensity = intensity;
    }
  }

  getCanvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  dispose(): void {
    this.composer?.dispose();
    this.renderer.dispose();
    PBRTextureFactory.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
