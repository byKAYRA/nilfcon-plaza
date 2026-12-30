import type { SoundEngine } from '@/audio/SoundEngine';

const JAM_BPM = 96;
const STEPS_PER_BAR = 8; // Eighth-note groove
const BAR_CHORD_COUNT = 4;

// Acoustic Turkish campfire progression patterns
const GUITAR_STRUM_STEPS = [0, 3, 6];
const DARBUKA_DUM_STEPS = [0, 4];
const DARBUKA_TEK_STEPS = [2, 6];
const CLAP_SLAP_STEPS = [2, 5, 7];

export class AcousticFireJam {
  private jamIntensity = 0;
  private lastGlobalStep = -1;
  private beatPulse = 0;

  update(
    dt: number,
    serverNowMs: number,
    playersNearFireCount: number,
    soundEngine: SoundEngine | null
  ): void {
    const safeDt = Math.max(0, Math.min(0.1, dt));
    const count = Math.max(0, Math.floor(playersNearFireCount));

    // Smooth intensity ramp: 1 player = subtle warm guitar, 2 = +darbuka, 3+ = full campfire jam
    const targetIntensity =
      count === 0 ? 0 : Math.min(1, 0.34 + (count - 1) * 0.24);
    const rampRate = targetIntensity > this.jamIntensity ? 1.8 : 0.9;
    this.jamIntensity += (targetIntensity - this.jamIntensity) * Math.min(1, safeDt * rampRate);
    this.beatPulse = Math.max(0, this.beatPulse - safeDt * 3.8);

    if (count === 0) {
      this.lastGlobalStep = -1;
      return;
    }

    // Shared beat clock locked to serverNowMs so everyone around the fire hears the exact same bar
    const stepDurMs = (60_000 / JAM_BPM) / 2; // 8th note duration
    const globalStep = Math.floor(serverNowMs / stepDurMs);

    if (globalStep === this.lastGlobalStep) return;
    this.lastGlobalStep = globalStep;

    const stepInBar = ((globalStep % STEPS_PER_BAR) + STEPS_PER_BAR) % STEPS_PER_BAR;
    const barIndex = Math.floor(globalStep / STEPS_PER_BAR) % BAR_CHORD_COUNT;

    if (stepInBar === 0 || stepInBar === 4) {
      this.beatPulse = Math.min(1, 0.45 + this.jamIntensity * 0.55);
    }

    if (!soundEngine || soundEngine.isMuted()) return;

    // Layer 1 (1+ players near fire): Warm acoustic guitar chords
    if (GUITAR_STRUM_STEPS.includes(stepInBar)) {
      soundEngine.playGuitarChord(barIndex);
    }

    // Layer 2 (2+ players near fire): Darbuka dum & tek rhythm
    if (count >= 2) {
      if (DARBUKA_DUM_STEPS.includes(stepInBar)) {
        soundEngine.playDarbukaHit('dum');
        this.beatPulse = Math.max(this.beatPulse, 0.85);
      } else if (DARBUKA_TEK_STEPS.includes(stepInBar)) {
        soundEngine.playDarbukaHit('tek');
      }
    }

    // Layer 3 (3+ players near fire): Crowd slap / clap groove accents
    if (count >= 3 && CLAP_SLAP_STEPS.includes(stepInBar)) {
      soundEngine.playDarbukaHit('ka');
      this.beatPulse = Math.max(this.beatPulse, 1.0);
    }
  }

  getJamIntensity(): number {
    return this.jamIntensity;
  }

  getBeatPulse(): number {
    return this.beatPulse;
  }
}
