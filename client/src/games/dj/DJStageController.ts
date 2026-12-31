import * as THREE from 'three';
import { VENUES, type DJState } from '@nilfcon/shared';
import type { SoundEngine } from '@/audio/SoundEngine';

export interface DJStageRig {
  eqBars: THREE.Mesh[];
  spotLights: THREE.SpotLight[];
  spotBeams: THREE.Mesh[];
  group?: THREE.Object3D;
}

interface FogPuff {
  sprite: THREE.Sprite;
  baseX: number;
  baseY: number;
  baseZ: number;
  phase: number;
  driftSpeed: number;
  driftRadiusX: number;
  driftRadiusZ: number;
  baseScale: number;
}

const STAGE_PALETTE = [
  new THREE.Color('#D4A259'), // antique brass
  new THREE.Color('#E07A5F'), // warm ember
  new THREE.Color('#4C8E78'), // alpine pine highlight
  new THREE.Color('#F4EFE6'), // frost paper
];

const STROBE_FLASH_COLOR = new THREE.Color('#FFF6E5');

function createSoftFogTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createRadialGradient(
      size / 2,
      size / 2,
      4,
      size / 2,
      size / 2,
      size / 2
    );
    grad.addColorStop(0, 'rgba(244, 239, 230, 0.55)');
    grad.addColorStop(0.42, 'rgba(218, 210, 198, 0.25)');
    grad.addColorStop(1, 'rgba(218, 210, 198, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Animates the live NilfCon DJ Stage at VENUES.dj_stage.center ({ x: 0, y: 0, z: -40 }):
 * - Drives eqBars heights & emissive pulse from SoundEngine.getFrequencyBands()
 * - Sweeps rotating concert spotlight cones & colors
 * - Pulses strobe flashes synced to BPM subdivisions
 * - Emits & drifts stage fog puffs when DJState.fogActive is enabled
 */
export class DJStageController {
  public readonly center = new THREE.Vector3(
    VENUES.dj_stage.center.x,
    VENUES.dj_stage.center.y,
    VENUES.dj_stage.center.z
  );
  public readonly fxGroup = new THREE.Group();

  private readonly rig: DJStageRig;
  private readonly soundEngine: SoundEngine | null;
  private readonly fogTexture: THREE.CanvasTexture;
  private readonly fogMaterial: THREE.SpriteMaterial;
  private readonly fogPuffs: FogPuff[] = [];
  private readonly strobeLight: THREE.PointLight;
  private readonly smoothedBars: number[] = [];
  private readonly spotHomeX: number[] = [];

  private fogOpacity = 0;
  private padFlashEnergy = 0;
  private padFlashColor = new THREE.Color('#D4A259');
  private beatPhase = 0;
  private disposed = false;

  constructor(
    rig: DJStageRig,
    soundEngine: SoundEngine | null = null,
    parentScene?: THREE.Scene | THREE.Object3D
  ) {
    this.rig = rig;
    this.soundEngine = soundEngine;

    this.fxGroup.name = 'DJStageControllerFX';
    this.fxGroup.position.copy(this.center);

    // Initialize EQ smoother & spotlight home offsets
    for (let i = 0; i < rig.eqBars.length; i++) {
      this.smoothedBars.push(0.2);
    }
    for (let i = 0; i < rig.spotLights.length; i++) {
      this.spotHomeX.push((i - (rig.spotLights.length - 1) / 2) * 3.4);
    }

    // Overhead warm strobe pulse light
    this.strobeLight = new THREE.PointLight('#FFF4DC', 0, 30, 1.5);
    this.strobeLight.position.set(0, 7.6, 1.8);
    this.fxGroup.add(this.strobeLight);

    // Drifting low-lying stage fog particles
    this.fogTexture = createSoftFogTexture();
    this.fogMaterial = new THREE.SpriteMaterial({
      map: this.fogTexture,
      color: '#EDE6DA',
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });

    const puffCount = 22;
    for (let i = 0; i < puffCount; i++) {
      const sprite = new THREE.Sprite(this.fogMaterial);
      const lane = (i / (puffCount - 1)) * 2 - 1;
      const baseX = lane * 7.8 + (Math.sin(i * 2.1) * 1.1);
      const baseY = 0.75 + (i % 3) * 0.45;
      const baseZ = 2.8 + (i % 4) * 1.65;
      const baseScale = 3.2 + (i % 5) * 0.75;
      sprite.position.set(baseX, baseY, baseZ);
      sprite.scale.set(baseScale * 1.65, baseScale * 0.72, 1);
      this.fxGroup.add(sprite);

      this.fogPuffs.push({
        sprite,
        baseX,
        baseY,
        baseZ,
        phase: i * 0.73,
        driftSpeed: 0.28 + (i % 4) * 0.08,
        driftRadiusX: 1.4 + (i % 3) * 0.55,
        driftRadiusZ: 0.85 + (i % 2) * 0.5,
        baseScale,
      });
    }

    if (parentScene) {
      parentScene.add(this.fxGroup);
    }
  }

  /**
   * Triggers a crisp visual burst when any player hits a live DJ sampler pad.
   */
  public triggerPadPulse(padIndex: number): void {
    this.padFlashEnergy = 1.0;
    const colIdx = ((Math.floor(padIndex) % STAGE_PALETTE.length) + STAGE_PALETTE.length) % STAGE_PALETTE.length;
    this.padFlashColor.copy(STAGE_PALETTE[colIdx]);
  }

  /**
   * Advances EQ bars, spotlight cones, strobe flashes, and drifting fog particles.
   */
  public update(dtSec: number, elapsedSec: number, djState: DJState, nightFactor = 0.7): void {
    if (this.disposed) return;

    const dt = Math.max(0.001, Math.min(0.1, dtSec));
    const nf = Math.max(0, Math.min(1, nightFactor));
    const bpm = Math.max(60, Math.min(180, djState.bpm || 118));
    const beatsPerSec = bpm / 60;

    if (djState.isPlaying) {
      this.beatPhase = (this.beatPhase + dt * beatsPerSec) % 1024;
    }

    const beatPulse = djState.isPlaying
      ? Math.pow(Math.max(0, 1 - (this.beatPhase % 1) * 2.2), 2)
      : 0;

    this.padFlashEnergy = Math.max(0, this.padFlashEnergy - dt * 3.8);

    // 1. Live audio-reactive EQ bars from SoundEngine.getFrequencyBands()
    const barCount = this.rig.eqBars.length;
    const rawBands =
      barCount > 0 && this.soundEngine
        ? this.soundEngine.getFrequencyBands(barCount)
        : [];
    const hasRealEnergy = rawBands.some((v) => v > 0.03);

    for (let i = 0; i < barCount; i++) {
      const bar = this.rig.eqBars[i];
      let level: number;

      if (hasRealEnergy && rawBands.length > 0) {
        level = Math.max(0.06, Math.min(1, rawBands[i] ?? 0));
      } else if (djState.isPlaying) {
        // Gentle BPM-locked fallback when muted / autoplay blocked
        const wave = Math.abs(Math.sin(this.beatPhase * Math.PI + i * 0.48));
        level = 0.14 + wave * 0.42 + beatPulse * 0.28;
      } else {
        level = 0.08 + Math.abs(Math.sin(elapsedSec * 1.4 + i * 0.4)) * 0.08;
      }

      level = Math.min(1.0, level + this.padFlashEnergy * 0.35);

      const prev = this.smoothedBars[i] ?? 0.15;
      const smooth = prev + (level - prev) * Math.min(1, dt * 15);
      this.smoothedBars[i] = smooth;
      bar.scale.y = 0.38 + smooth * 4.55;

      const mat = bar.material as THREE.MeshStandardMaterial | undefined;
      if (mat && 'emissive' in mat) {
        const pal = STAGE_PALETTE[i % STAGE_PALETTE.length];
        mat.color.copy(pal);
        mat.emissive.copy(pal);
        if (this.padFlashEnergy > 0.1) {
          mat.emissive.lerp(this.padFlashColor, this.padFlashEnergy * 0.45);
        }
        mat.emissiveIntensity = (0.75 + smooth * 1.85) * (0.65 + nf * 0.55);
      }
    }

    // 2. Strobe pulse synchronized to BPM eighth/sixteenth subdivisions
    const strobeOn =
      djState.strobeActive &&
      (Math.sin(this.beatPhase * Math.PI * 8) > 0.35 || this.padFlashEnergy > 0.55);
    const strobeAndFog = djState.strobeActive && djState.fogActive;
    if (djState.strobeActive) {
      this.strobeLight.intensity = strobeOn
        ? strobeAndFog
          ? 3.2 + nf * 3.8
          : 8.5 + nf * 10
        : 0.25;
      this.strobeLight.color.copy(STROBE_FLASH_COLOR);
    } else if (this.padFlashEnergy > 0.04) {
      this.strobeLight.intensity = this.padFlashEnergy * 6.5;
      this.strobeLight.color.copy(this.padFlashColor);
    } else {
      this.strobeLight.intensity = 0;
    }

    // 3. Rotating concert spotlight cones
    const spotCount = Math.min(this.rig.spotLights.length, this.rig.spotBeams.length);
    const sweepRate = djState.strobeActive ? 2.8 : djState.isPlaying ? 0.95 * (bpm / 118) : 0.35;
    for (let i = 0; i < spotCount; i++) {
      const light = this.rig.spotLights[i];
      const beam = this.rig.spotBeams[i];
      const head = beam.parent ?? light.parent;
      const phase = i * 1.45;
      const sway = Math.sin(elapsedSec * sweepRate + phase) * 0.62;
      const tilt = 0.52 + Math.cos(elapsedSec * (sweepRate * 0.72) + phase) * 0.2;

      if (head && head !== this.rig.group) {
        head.rotation.y = sway;
      }
      beam.rotation.x = -tilt;
      if (light.target) {
        const homeX = this.spotHomeX[i] ?? 0;
        light.target.position.set(
          homeX + sway * 11.5,
          0,
          7.4 + Math.cos(elapsedSec * 0.8 + i) * 2.8
        );
      }

      const baseCol = STAGE_PALETTE[i % STAGE_PALETTE.length];
      const beamMat = beam.material as THREE.MeshBasicMaterial | undefined;

      if (djState.strobeActive) {
        const col = strobeOn ? STROBE_FLASH_COLOR : baseCol;
        light.color.copy(col);
        light.intensity = strobeOn
          ? strobeAndFog
            ? 3.2 + nf * 3.4
            : 7.5 + nf * 8.5
          : 0.5;
        if (beamMat) {
          beamMat.color.copy(col);
          beamMat.opacity = strobeOn ? (strobeAndFog ? 0.11 : 0.28) : 0.03;
        }
      } else {
        light.color.copy(baseCol);
        light.intensity = (1.6 + nf * 5.0) * (1 + beatPulse * 0.28 + this.padFlashEnergy * 0.35);
        if (beamMat) {
          beamMat.color.copy(baseCol);
          beamMat.opacity = (0.05 + nf * 0.14) * (1 + beatPulse * 0.35);
        }
      }
    }

    // 4. Drifting stage fog puffs (smooth fade in/out)
    const targetFog = djState.fogActive ? (djState.strobeActive ? 0.22 : 0.38) : 0;
    this.fogOpacity += (targetFog - this.fogOpacity) * Math.min(1, dt * 1.9);
    this.fogMaterial.opacity = this.fogOpacity;
    this.fogMaterial.color.set(djState.strobeActive && strobeOn ? '#EDE4D6' : '#EAE2D5');

    const fogVisible = this.fogOpacity > 0.01;
    for (let i = 0; i < this.fogPuffs.length; i++) {
      const puff = this.fogPuffs[i];
      puff.sprite.visible = fogVisible;
      if (!fogVisible) continue;
      const t = elapsedSec * puff.driftSpeed + puff.phase;
      puff.sprite.position.set(
        puff.baseX + Math.sin(t) * puff.driftRadiusX,
        puff.baseY + Math.sin(t * 1.35) * 0.22,
        puff.baseZ + Math.cos(t * 0.85) * puff.driftRadiusZ
      );
      const breathe = 1 + Math.sin(t * 0.9) * 0.16;
      puff.sprite.scale.set(
        puff.baseScale * 1.65 * breathe,
        puff.baseScale * 0.72 * breathe,
        1
      );
    }
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.fxGroup.removeFromParent();
    this.fogMaterial.dispose();
    this.fogTexture.dispose();
    this.fogPuffs.length = 0;
  }
}
