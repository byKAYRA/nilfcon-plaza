import { DEFAULT_DJ_STATE, type DJState } from '@nilfcon/shared';

export type DjTrackId =
  | 'nilfcon_synthwave'
  | 'winter_lofi'
  | 'bosphorus_disco'
  | 'midnight_techno';

interface TrackDefinition {
  id: DjTrackId;
  bpm: number;
  kick: number[];
  snare: number[];
  hat: number[];
  openHat: number[];
  bassNotes: number[]; // MIDI note or 0 for rest (16 steps)
  leadNotes: number[]; // MIDI note or 0 for rest (16 steps)
  chordNotes: number[][]; // 4 bars/beats chords
  darbukaDum?: number[];
  darbukaTek?: number[];
}

const DJ_TRACKS: Record<DjTrackId, TrackDefinition> = {
  nilfcon_synthwave: {
    id: 'nilfcon_synthwave',
    bpm: 118,
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1],
    hat: [1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1, 0],
    openHat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    bassNotes: [45, 45, 0, 45, 45, 0, 45, 48, 41, 41, 0, 41, 43, 0, 43, 40],
    leadNotes: [69, 0, 72, 76, 0, 74, 72, 0, 67, 0, 71, 74, 72, 0, 69, 0],
    chordNotes: [
      [57, 60, 64],
      [53, 57, 60],
      [55, 59, 62],
      [52, 55, 59],
    ],
  },
  winter_lofi: {
    id: 'winter_lofi',
    bpm: 84,
    kick: [1, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 0, 1, 1, 1, 0, 1, 0, 1, 0, 1, 1, 1, 0, 1, 0],
    openHat: [0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1],
    bassNotes: [48, 0, 0, 48, 0, 0, 50, 0, 45, 0, 0, 45, 0, 0, 43, 0],
    leadNotes: [72, 0, 0, 74, 76, 0, 0, 72, 69, 0, 0, 71, 72, 0, 67, 0],
    chordNotes: [
      [60, 64, 67, 71],
      [57, 60, 64, 67],
      [53, 57, 60, 64],
      [55, 59, 62, 65],
    ],
  },
  bosphorus_disco: {
    id: 'bosphorus_disco',
    bpm: 124,
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0],
    hat: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    openHat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1],
    // Hicaz-flavored disco bassline (D - Eb - F# - G)
    bassNotes: [38, 50, 38, 50, 39, 51, 39, 51, 42, 54, 42, 54, 43, 55, 42, 39],
    leadNotes: [62, 0, 63, 66, 67, 0, 66, 63, 62, 0, 69, 67, 66, 63, 62, 0],
    chordNotes: [
      [62, 66, 69],
      [63, 67, 70],
      [62, 66, 69],
      [55, 58, 62],
    ],
    darbukaDum: [1, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 0],
    darbukaTek: [0, 0, 1, 0, 1, 0, 0, 1, 0, 0, 1, 0, 1, 0, 1, 1],
  },
  midnight_techno: {
    id: 'midnight_techno',
    bpm: 132,
    kick: [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0],
    snare: [0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 0],
    hat: [0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0],
    openHat: [0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 0, 1, 0],
    bassNotes: [36, 36, 48, 36, 36, 39, 36, 48, 36, 36, 46, 36, 41, 36, 43, 39],
    leadNotes: [60, 0, 60, 63, 0, 60, 65, 0, 67, 0, 63, 0, 60, 62, 0, 58],
    chordNotes: [
      [48, 55, 60],
      [48, 55, 63],
      [46, 53, 58],
      [43, 50, 55],
    ],
  },
};

function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private sfxGain: GainNode | null = null;
  private djDeckAGain: GainNode | null = null;
  private djDeckBGain: GainNode | null = null;
  private djVolumeGain: GainNode | null = null;
  private djPadGain: GainNode | null = null;
  private djLowPass: BiquadFilterNode | null = null;
  private djHighPass: BiquadFilterNode | null = null;
  private djSpatialGain: GainNode | null = null;
  private djAnalyser: AnalyserNode | null = null;
  private recordDest: MediaStreamAudioDestinationNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private freqData: Uint8Array<ArrayBuffer> | null = null;

  private masterVolume = 0.8;
  private muted = false;
  private djDistance = 24;
  private djState: DJState = { ...DEFAULT_DJ_STATE };

  private stepIndex = 0;
  private nextStepTime = 0;
  private schedulerTimer: number | null = null;
  private disposed = false;

  async unlock(): Promise<void> {
    if (this.disposed) return;
    if (!this.ctx) {
      this.initGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Ignore autoplay rejection until next gesture
      }
    }
    if (this.ctx && this.shouldRunDjSynth()) {
      this.startScheduler();
    }
  }

  private shouldRunDjSynth(): boolean {
    return this.djState.isPlaying && this.djState.mode !== 'youtube';
  }

  private startScheduler(): void {
    if (this.disposed || !this.ctx || this.schedulerTimer !== null) return;
    this.nextStepTime = this.ctx.currentTime + 0.05;
    this.schedulerTimer = window.setInterval(() => this.scheduleDjSteps(), 35);
  }

  private stopScheduler(): void {
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
    if (this.ctx) {
      this.nextStepTime = this.ctx.currentTime + 0.05;
    }
  }

  private syncSchedulerState(): void {
    if (this.ctx && this.shouldRunDjSynth()) {
      this.startScheduler();
    } else {
      this.stopScheduler();
    }
  }

  private initGraph(): void {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const masterGain = ctx.createGain();
    masterGain.gain.value = this.muted ? 0 : this.masterVolume;

    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -10;
    compressor.knee.value = 18;
    compressor.ratio.value = 6;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.14;

    const recordDest = ctx.createMediaStreamDestination();

    masterGain.connect(compressor);
    compressor.connect(ctx.destination);
    compressor.connect(recordDest);

    const sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.9;
    sfxGain.connect(masterGain);

    // DJ chain: DeckA + DeckB -> Volume -> LP -> HP -> Spatial -> Analyser -> Master
    // One-shot FX pads bypass synth volume gate via djPadGain so pads work in YouTube mode & when paused.
    const djDeckAGain = ctx.createGain();
    const djDeckBGain = ctx.createGain();
    const djVolumeGain = ctx.createGain();
    const djPadGain = ctx.createGain();
    djPadGain.gain.value = 0.65;
    const djLowPass = ctx.createBiquadFilter();
    djLowPass.type = 'lowpass';
    djLowPass.Q.value = 1.2;

    const djHighPass = ctx.createBiquadFilter();
    djHighPass.type = 'highpass';
    djHighPass.Q.value = 1.0;

    const djSpatialGain = ctx.createGain();
    const djAnalyser = ctx.createAnalyser();
    djAnalyser.fftSize = 128;
    djAnalyser.smoothingTimeConstant = 0.78;

    djDeckAGain.connect(djVolumeGain);
    djDeckBGain.connect(djVolumeGain);
    djVolumeGain.connect(djLowPass);
    djLowPass.connect(djHighPass);
    djHighPass.connect(djSpatialGain);
    djPadGain.connect(djSpatialGain);
    djSpatialGain.connect(djAnalyser);
    djAnalyser.connect(masterGain);

    this.masterGain = masterGain;
    this.compressor = compressor;
    this.recordDest = recordDest;
    this.sfxGain = sfxGain;
    this.djDeckAGain = djDeckAGain;
    this.djDeckBGain = djDeckBGain;
    this.djVolumeGain = djVolumeGain;
    this.djPadGain = djPadGain;
    this.djLowPass = djLowPass;
    this.djHighPass = djHighPass;
    this.djSpatialGain = djSpatialGain;
    this.djAnalyser = djAnalyser;
    this.freqData = new Uint8Array(new ArrayBuffer(djAnalyser.frequencyBinCount));

    // Pre-bake 2s white noise buffer for percussion, snow, fireworks, sparklers
    const sampleRate = ctx.sampleRate;
    const buffer = ctx.createBuffer(1, sampleRate * 2, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;

    this.applyDjParamsImmediate();
    this.setDjListenerDistance(this.djDistance);
  }

  getRecordAudioStream(): MediaStream | null {
    return this.recordDest?.stream ?? null;
  }

  setMasterVolume(v: number): void {
    this.masterVolume = Math.max(0, Math.min(1, v));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  getMasterVolume(): number {
    return this.masterVolume;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04
      );
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setDjListenerDistance(dist: number): void {
    this.djDistance = Math.max(0, dist);
    if (!this.djSpatialGain || !this.ctx) return;
    // Full volume within 6m, smooth rolloff down to gentle ambient floor 0.06 at 75m+
    const normalized = Math.max(0, (this.djDistance - 6) / 69);
    const attenuation = Math.max(0.06, Math.pow(1 - Math.min(1, normalized), 1.8));
    this.djSpatialGain.gain.setTargetAtTime(attenuation, this.ctx.currentTime, 0.08);
  }

  applyDjState(state: DJState): void {
    this.djState = { ...state };
    if (!this.ctx) return;
    this.applyDjParamsImmediate();
    this.syncSchedulerState();
  }

  private applyDjParamsImmediate(): void {
    if (!this.ctx || !this.djVolumeGain || !this.djLowPass || !this.djHighPass || !this.djDeckAGain || !this.djDeckBGain) {
      return;
    }
    const now = this.ctx.currentTime;
    const synthActive = this.shouldRunDjSynth();

    // Update FX pad bus so manual one-shot pad hits stay responsive in YouTube mode & when paused
    if (this.djPadGain) {
      const padVol = Math.max(0.35, Math.min(1, Number.isFinite(this.djState.volume) ? this.djState.volume : 0.65)) * 0.72;
      this.djPadGain.gain.setTargetAtTime(padVol, now, 0.04);
    }

    if (!synthActive) {
      // Hard-silence procedural synth immediately when in YouTube mode or paused
      this.djVolumeGain.gain.cancelScheduledValues(now);
      this.djVolumeGain.gain.setValueAtTime(0, now);
      this.djDeckAGain.gain.cancelScheduledValues(now);
      this.djDeckAGain.gain.setValueAtTime(0, now);
      this.djDeckBGain.gain.cancelScheduledValues(now);
      this.djDeckBGain.gain.setValueAtTime(0, now);
      return;
    }

    const cf = Math.max(-1, Math.min(1, this.djState.crossfader));
    // Smooth equal-power-ish blend between Deck A (core groove) and Deck B (chords/lead)
    const deckA = cf <= 0 ? 1 : Math.max(0.2, 1 - cf * 0.8);
    const deckB = cf >= 0 ? 1 : Math.max(0.2, 1 + cf * 0.8);
    this.djDeckAGain.gain.setTargetAtTime(deckA, now, 0.05);
    this.djDeckBGain.gain.setTargetAtTime(deckB, now, 0.05);
    this.djVolumeGain.gain.setTargetAtTime(this.djState.volume * 0.6, now, 0.06);
    this.djLowPass.frequency.setTargetAtTime(Math.max(250, Math.min(18000, this.djState.lowPassHz)), now, 0.06);
    this.djHighPass.frequency.setTargetAtTime(Math.max(20, Math.min(2500, this.djState.highPassHz)), now, 0.06);
  }

  private scheduleDjSteps(): void {
    if (!this.ctx || this.ctx.state !== 'running' || !this.shouldRunDjSynth()) {
      if (this.ctx) this.nextStepTime = this.ctx.currentTime + 0.05;
      return;
    }
    const track = DJ_TRACKS[this.djState.trackId as DjTrackId] ?? DJ_TRACKS.nilfcon_synthwave;
    const bpm = Math.max(60, Math.min(180, this.djState.bpm || track.bpm));
    const stepDur = 60 / bpm / 4; // 16th note

    while (this.nextStepTime < this.ctx.currentTime + 0.12) {
      const step = this.stepIndex % 16;
      const bar = Math.floor(this.stepIndex / 16) % track.chordNotes.length;
      const t = this.nextStepTime;

      if (this.djDeckAGain) {
        if (track.kick[step]) this.synthKick(t, this.djDeckAGain, 0.55);
        if (track.snare[step]) this.synthSnare(t, this.djDeckAGain, 0.28);
        if (track.hat[step]) this.synthHat(t, this.djDeckAGain, step % 2 === 0 ? 0.12 : 0.07, false);
        if (track.openHat[step]) this.synthHat(t, this.djDeckAGain, 0.1, true);
        if (track.darbukaDum?.[step]) this.synthDarbuka('dum', t, this.djDeckAGain, 0.3);
        if (track.darbukaTek?.[step]) this.synthDarbuka('tek', t, this.djDeckAGain, 0.2);

        const bass = track.bassNotes[step];
        if (bass > 0) {
          this.synthBass(t, bass, stepDur * 0.9, this.djDeckAGain, track.id === 'midnight_techno');
        }
      }

      if (this.djDeckBGain) {
        if (step === 0) {
          this.synthPadChord(t, track.chordNotes[bar], stepDur * 14, this.djDeckBGain, 0.085);
        }
        const lead = track.leadNotes[step];
        if (lead > 0) {
          this.synthLead(t, lead, stepDur * 1.4, this.djDeckBGain, 0.12);
        }
      }

      this.nextStepTime += stepDur;
      this.stepIndex++;
    }
  }

  getFrequencyBands(count: number): number[] {
    if (!this.djAnalyser || !this.freqData || count <= 0) {
      return new Array<number>(Math.max(0, count)).fill(0);
    }
    this.djAnalyser.getByteFrequencyData(this.freqData);
    const out: number[] = new Array(count).fill(0);
    const binsPerBand = Math.max(1, Math.floor(this.freqData.length / count));
    for (let i = 0; i < count; i++) {
      let sum = 0;
      const start = i * binsPerBand;
      const end = i === count - 1 ? this.freqData.length : start + binsPerBand;
      for (let j = start; j < end; j++) {
        sum += this.freqData[j];
      }
      out[i] = Math.min(1, sum / ((end - start) * 255));
    }
    return out;
  }

  triggerDjPad(index: number): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.djAnalyser) return;
    const t = ctx.currentTime;
    const target = this.djPadGain ?? this.sfxGain ?? ctx.destination;
    const pad = ((Math.floor(index) % 16) + 16) % 16;

    switch (pad) {
      case 0:
        this.synthKick(t, target, 0.9);
        break;
      case 1:
        this.synthSnare(t, target, 0.6);
        break;
      case 2:
        this.synthHat(t, target, 0.35, false);
        break;
      case 3:
        this.synthHat(t, target, 0.35, true);
        break;
      case 4:
        this.synthClap(t, target, 0.55);
        break;
      case 5:
        this.synthDarbuka('tek', t, target, 0.55);
        break;
      case 6:
        this.synthSubDrop(t, target);
        break;
      case 7:
        this.synthBass(t, 45, 0.25, target, true);
        break;
      case 8:
        this.synthPadChord(t, [60, 64, 67, 71], 0.65, target, 0.18);
        break;
      case 9:
        this.synthBrassStab(t, target);
        break;
      case 10:
        this.synthDarbuka('dum', t, target, 0.65);
        break;
      case 11:
        this.synthBell(t, 1046, 0.45, target, 0.25);
        break;
      case 12:
        this.synthAirhorn(t, target);
        break;
      case 13:
        this.synthLaser(t, target);
        break;
      case 14:
        this.synthRiser(t, target);
        break;
      case 15:
        this.synthNoiseBurst(t, 0.55, 1600, 0.28, target);
        break;
    }
  }

  // ==================== SFX METHODS ====================

  playSeedCrack(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthNoiseBurst(t, 0.032, 3400, 0.28, this.sfxGain);
    this.synthNoiseBurst(t + 0.045, 0.025, 4200, 0.22, this.sfxGain);
  }

  playSip(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const src = this.makeNoiseSource();
    if (!src) return;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(600, t);
    bp.frequency.exponentialRampToValueAtTime(1750, t + 0.22);
    bp.Q.value = 3;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.22, t + 0.06);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.28);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    src.start(t);
    src.stop(t + 0.3);
  }

  playCrunch(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      this.synthNoiseBurst(t + i * 0.048, 0.045, 1900 + i * 600, 0.24, this.sfxGain);
    }
  }

  playFootstepSnow(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const pitch = 900 + Math.random() * 550;
    this.synthNoiseBurst(t, 0.09, pitch, 0.085, this.sfxGain);
  }

  playScooterBell(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthBell(t, 1850, 0.42, this.sfxGain, 0.16);
    this.synthBell(t + 0.1, 1860, 0.52, this.sfxGain, 0.18);
  }

  playSparkler(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 7; i++) {
      this.synthNoiseBurst(
        t + i * 0.045 + Math.random() * 0.02,
        0.028,
        4200 + Math.random() * 3200,
        0.1,
        this.sfxGain
      );
    }
  }

  playConfetti(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthKick(t, this.sfxGain, 0.42);
    this.synthNoiseBurst(t + 0.02, 0.32, 2600, 0.22, this.sfxGain);
    this.synthBell(t + 0.06, 987, 0.25, this.sfxGain, 0.1);
  }

  playPartyHorn(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(290, t);
    osc.frequency.exponentialRampToValueAtTime(610, t + 0.12);
    osc.frequency.setValueAtTime(585, t + 0.28);
    osc.frequency.exponentialRampToValueAtTime(420, t + 0.52);

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 2;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.28, t + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.55);

    osc.connect(bp);
    bp.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.58);
  }

  playFireworkWhistle(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, t);
    osc.frequency.exponentialRampToValueAtTime(2450, t + 0.65);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(0.11, t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.7);

    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(t);
    osc.stop(t + 0.72);
  }

  playFireworkPop(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthKick(t, this.sfxGain, 0.85);
    this.synthNoiseBurst(t, 0.75, 1100, 0.34, this.sfxGain);
    for (let i = 0; i < 6; i++) {
      this.synthNoiseBurst(t + 0.1 + i * 0.075, 0.04, 3800 + Math.random() * 2400, 0.14, this.sfxGain);
    }
  }

  playGuitarChord(chordIndex?: number): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const chords = [
      [48, 52, 55, 60, 64], // C
      [43, 47, 50, 55, 59], // G
      [45, 48, 52, 57, 60], // Am
      [41, 45, 48, 53, 57], // F
    ];
    const idx = chordIndex ?? Math.floor(Math.random() * chords.length);
    const notes = chords[((idx % chords.length) + chords.length) % chords.length];
    const t = ctx.currentTime;
    notes.forEach((midi, i) => {
      const start = t + i * 0.032;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(midiToFreq(midi), start);
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(2400, start);
      lp.frequency.exponentialRampToValueAtTime(480, start + 0.9);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.14, start + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, start + 1.05);
      osc.connect(lp);
      lp.connect(g);
      g.connect(this.sfxGain!);
      osc.start(start);
      osc.stop(start + 1.1);
    });
  }

  playDarbukaHit(kind: 'dum' | 'tek' | 'ka' = 'dum'): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    this.synthDarbuka(kind, ctx.currentTime, this.sfxGain, 0.55);
  }

  playBoxingBell(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      this.synthBell(t + i * 0.22, 1320, 0.55, this.sfxGain, 0.25);
      this.synthBell(t + i * 0.22, 2640, 0.35, this.sfxGain, 0.14);
    }
  }

  playPunchHit(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthKick(t, this.sfxGain, 0.65);
    this.synthNoiseBurst(t, 0.08, 900, 0.32, this.sfxGain);
  }

  playSnowballSplat(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthNoiseBurst(t, 0.14, 700, 0.25, this.sfxGain);
    this.synthNoiseBurst(t + 0.02, 0.11, 2200, 0.16, this.sfxGain);
  }

  playTargetDing(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthBell(t, 880, 0.25, this.sfxGain, 0.18);
    this.synthBell(t + 0.08, 1318, 0.35, this.sfxGain, 0.2);
  }

  playCameraShutter(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthNoiseBurst(t, 0.035, 3200, 0.26, this.sfxGain);
    this.synthNoiseBurst(t + 0.055, 0.045, 2200, 0.2, this.sfxGain);
  }

  playChatPing(): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    this.synthBell(t, 740, 0.16, this.sfxGain, 0.1);
  }

  playCountdownTick(isFinal = false): void {
    const ctx = this.ensureReady();
    if (!ctx || !this.sfxGain) return;
    const t = ctx.currentTime;
    if (isFinal) {
      this.synthBell(t, 523.25, 0.85, this.sfxGain, 0.24);
      this.synthBell(t + 0.05, 659.25, 0.85, this.sfxGain, 0.22);
      this.synthBell(t + 0.1, 783.99, 0.95, this.sfxGain, 0.24);
      this.synthBell(t + 0.15, 1046.5, 1.1, this.sfxGain, 0.26);
    } else {
      this.synthBell(t, 880, 0.12, this.sfxGain, 0.18);
    }
  }

  dispose(): void {
    this.disposed = true;
    this.stopScheduler();
    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.masterGain = null;
    this.compressor = null;
    this.sfxGain = null;
    this.djDeckAGain = null;
    this.djDeckBGain = null;
    this.djVolumeGain = null;
    this.djPadGain = null;
    this.djLowPass = null;
    this.djHighPass = null;
    this.djSpatialGain = null;
    this.djAnalyser = null;
    this.recordDest = null;
    this.noiseBuffer = null;
  }

  // ==================== INTERNAL SYNTH HELPERS ====================

  private ensureReady(): AudioContext | null {
    if (this.disposed) return null;
    if (!this.ctx) this.initGraph();
    if (!this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private makeNoiseSource(): AudioBufferSourceNode | null {
    if (!this.ctx || !this.noiseBuffer) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    return src;
  }

  private synthNoiseBurst(
    t: number,
    duration: number,
    freq: number,
    gainVal: number,
    dest: AudioNode
  ): void {
    if (!this.ctx) return;
    const src = this.makeNoiseSource();
    if (!src) return;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(Math.max(0.001, gainVal), t);
    g.gain.exponentialRampToValueAtTime(0.001, t + duration);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(t, Math.random() * 0.5, duration + 0.02);
  }

  private synthKick(t: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, t);
    osc.frequency.exponentialRampToValueAtTime(42, t + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.24);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.26);
  }

  private synthSnare(t: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    this.synthNoiseBurst(t, 0.16, 1850, gainVal, dest);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(210, t);
    osc.frequency.exponentialRampToValueAtTime(110, t + 0.09);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal * 0.65, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.12);
  }

  private synthHat(t: number, dest: AudioNode, gainVal: number, open: boolean): void {
    this.synthNoiseBurst(t, open ? 0.18 : 0.045, open ? 7200 : 8800, gainVal, dest);
  }

  private synthClap(t: number, dest: AudioNode, gainVal: number): void {
    for (let i = 0; i < 3; i++) {
      this.synthNoiseBurst(t + i * 0.012, 0.06, 1600, gainVal * 0.7, dest);
    }
    this.synthNoiseBurst(t + 0.03, 0.18, 1900, gainVal * 0.55, dest);
  }

  private synthBass(t: number, midi: number, dur: number, dest: AudioNode, acid: boolean): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = acid ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(midiToFreq(midi), t);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = acid ? 7 : 2;
    lp.frequency.setValueAtTime(acid ? 1400 : 520, t);
    lp.frequency.exponentialRampToValueAtTime(160, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private synthLead(t: number, midi: number, dur: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(midiToFreq(midi), t);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(2200, t);
    lp.frequency.exponentialRampToValueAtTime(750, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, t);
    g.gain.linearRampToValueAtTime(gainVal, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(lp);
    lp.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private synthPadChord(t: number, notes: number[], dur: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    for (const midi of notes) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(midiToFreq(midi), t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 950;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(gainVal / notes.length, t + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + dur + 0.04);
    }
  }

  private synthDarbuka(kind: 'dum' | 'tek' | 'ka', t: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    if (kind === 'dum') {
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(165, t);
      osc.frequency.exponentialRampToValueAtTime(78, t + 0.12);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.22);
    } else {
      const f = kind === 'tek' ? 2800 : 3400;
      this.synthNoiseBurst(t, 0.065, f, gainVal * 0.75, dest);
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(kind === 'tek' ? 420 : 510, t);
      osc.frequency.exponentialRampToValueAtTime(220, t + 0.05);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(gainVal * 0.45, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.06);
      osc.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.07);
    }
  }

  private synthBell(t: number, freq: number, dur: number, dest: AudioNode, gainVal: number): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, t);
    const overtone = this.ctx.createOscillator();
    overtone.type = 'sine';
    overtone.frequency.setValueAtTime(freq * 2.01, t);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gainVal, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    const go = this.ctx.createGain();
    go.gain.setValueAtTime(gainVal * 0.35, t);
    go.gain.exponentialRampToValueAtTime(0.001, t + dur * 0.6);
    osc.connect(g);
    overtone.connect(go);
    g.connect(dest);
    go.connect(dest);
    osc.start(t);
    overtone.start(t);
    osc.stop(t + dur + 0.02);
    overtone.stop(t + dur + 0.02);
  }

  private synthSubDrop(t: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(140, t);
    osc.frequency.exponentialRampToValueAtTime(30, t + 0.9);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.7, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 1.05);
  }

  private synthBrassStab(t: number, dest: AudioNode): void {
    this.synthPadChord(t, [57, 61, 64, 69], 0.28, dest, 0.5);
  }

  private synthAirhorn(t: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const freqs = [349, 440, 523];
    for (const f of freqs) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(f, t);
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 1800;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      osc.connect(lp);
      lp.connect(g);
      g.connect(dest);
      osc.start(t);
      osc.stop(t + 0.68);
    }
  }

  private synthLaser(t: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(1800, t);
    osc.frequency.exponentialRampToValueAtTime(120, t + 0.28);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.24, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    osc.connect(g);
    g.connect(dest);
    osc.start(t);
    osc.stop(t + 0.32);
  }

  private synthRiser(t: number, dest: AudioNode): void {
    if (!this.ctx) return;
    const src = this.makeNoiseSource();
    if (!src) return;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 3;
    bp.frequency.setValueAtTime(240, t);
    bp.frequency.exponentialRampToValueAtTime(4200, t + 0.85);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.02, t);
    g.gain.linearRampToValueAtTime(0.32, t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
    src.connect(bp);
    bp.connect(g);
    g.connect(dest);
    src.start(t);
    src.stop(t + 0.95);
  }
}
