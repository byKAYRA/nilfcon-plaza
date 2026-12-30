import type { DJState } from '@nilfcon/shared';

interface YTPlayerVars {
  autoplay?: 0 | 1;
  controls?: 0 | 1;
  disablekb?: 0 | 1;
  fs?: 0 | 1;
  iv_load_policy?: 1 | 3;
  modestbranding?: 0 | 1;
  playsinline?: 0 | 1;
  rel?: 0 | 1;
  enablejsapi?: 0 | 1;
  origin?: string;
}

interface YTPlayerEvent {
  target: YTPlayer;
  data?: number;
}

interface YTPlayer {
  loadVideoById(options: { videoId: string; startSeconds?: number }): void;
  cueVideoById(options: { videoId: string; startSeconds?: number }): void;
  playVideo(): void;
  pauseVideo(): void;
  stopVideo(): void;
  seekTo(seconds: number, allowSeekAhead: boolean): void;
  setVolume(volume: number): void;
  getVolume(): number;
  mute(): void;
  unMute(): void;
  isMuted(): boolean;
  setPlaybackRate(suggestedRate: number): void;
  getPlaybackRate(): number;
  getCurrentTime(): number;
  getPlayerState(): number;
  destroy(): void;
}

interface YTNamespace {
  Player: new (
    element: HTMLElement | string,
    options: {
      width?: string | number;
      height?: string | number;
      videoId?: string;
      playerVars?: YTPlayerVars;
      events?: {
        onReady?: (event: YTPlayerEvent) => void;
        onStateChange?: (event: YTPlayerEvent) => void;
        onError?: (event: YTPlayerEvent) => void;
      };
    }
  ) => YTPlayer;
  PlayerState?: {
    UNSTARTED: number;
    ENDED: number;
    PLAYING: number;
    PAUSED: number;
    BUFFERING: number;
    CUED: number;
  };
}

interface YTWindow extends Window {
  YT?: YTNamespace;
  onYouTubeIframeAPIReady?: () => void;
}

const YT_SCRIPT_ID = 'nilfcon-yt-iframe-api';
const YT_SCRIPT_SRC = 'https://www.youtube.com/iframe_api';

const STATE_PLAYING = 1;
const STATE_BUFFERING = 3;
const STATE_CUED = 5;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalizeRate(rate: number): number {
  if (!Number.isFinite(rate)) return 1;
  return clamp(rate, 0.75, 1.5);
}

/**
 * Spatialized, lazy-loaded YouTube IFrame API audio synchronizer for the NilfCon DJ Stage.
 * - Never injects the YouTube script or creates an iframe when youtubeVideoId is null or isPlaying is false.
 * - Queues pending DJState while initializing so the first pasted link starts immediately once ready.
 * - Smoothly attenuates volume based on listener distance across the 320m plaza.
 */
export class YouTubeAudioSync {
  private container: HTMLDivElement | null = null;
  private hostEl: HTMLDivElement | null = null;
  private player: YTPlayer | null = null;

  private apiCallbackBound = false;
  private playerCreating = false;
  private playerReady = false;
  private disposed = false;

  private pendingDj: DJState | null = null;
  private pendingServerNowMs = 0;

  private currentVideoId: string | null = null;
  private currentMode: DJState['mode'] = 'preset';
  private isPlaying = false;
  private playbackRate = 1;
  private bpm = 118;
  private djVolume = 0.65;

  private masterVolume = 0.8;
  private muted = false;
  private listenerDistance = 28;
  private spatialGain = 0.6;
  private duckGain = 1.0;
  private duckTimer: number | null = null;
  private scratchTimers: number[] = [];

  private lastAppliedVolume = -1;
  private lastAppliedMuted: boolean | null = null;
  private lastSeekAtMs = 0;
  private lastRateApplied = 1;

  private energyClockSec = 0;
  private lastEnergySampleMs = 0;
  private smoothedEnergy = 0;

  /**
   * Synchronizes the hidden YouTube player with the authoritative DJState and server clock.
   */
  public sync(dj: DJState, serverNowMs: number): void {
    if (this.disposed) return;

    // Always queue latest state snapshot so initializing player picks up the freshest command
    this.pendingDj = { ...dj };
    this.pendingServerNowMs = serverNowMs;
    this.currentMode = dj.mode;
    this.isPlaying = dj.isPlaying;
    this.playbackRate = normalizeRate(dj.playbackRate);
    this.bpm = clamp(Number.isFinite(dj.bpm) ? dj.bpm : 118, 60, 180);
    this.djVolume = clamp(Number.isFinite(dj.volume) ? dj.volume : 0.65, 0, 1);

    const hasYouTubeTrack = dj.mode === 'youtube' && Boolean(dj.youtubeVideoId);

    if (!hasYouTubeTrack) {
      if (this.playerReady && this.player) {
        try {
          const st = this.player.getPlayerState();
          if (st === STATE_PLAYING || st === STATE_BUFFERING) {
            this.player.pauseVideo();
          }
          this.player.mute();
        } catch {
          // Ignore transient IFrame errors
        }
      }
      this.currentVideoId = null;
      this.lastAppliedMuted = true;
      return;
    }

    const videoId = dj.youtubeVideoId as string;

    // Do not inject script or build iframe on initial mount while paused
    if (!this.player) {
      if (!dj.isPlaying) {
        return;
      }
      this.ensureApiAndPlayer(videoId);
      return;
    }

    // Still initializing: pendingDj is already queued and will fire inside onReady
    if (!this.playerReady) {
      return;
    }

    const targetSec = this.computeTargetSeconds(dj, serverNowMs);

    try {
      if (this.currentVideoId !== videoId) {
        if (dj.isPlaying) {
          this.loadAndPlay(videoId, targetSec, this.playbackRate);
        } else {
          this.currentVideoId = videoId;
          this.lastSeekAtMs = performance.now();
          this.player.cueVideoById({ videoId, startSeconds: targetSec });
          this.applyVolumeNow();
          this.applyPlaybackRate(this.playbackRate);
        }
        return;
      }

      this.applyVolumeNow();

      if (Math.abs(this.lastRateApplied - this.playbackRate) > 0.01) {
        this.applyPlaybackRate(this.playbackRate);
      }

      const playerState = this.player.getPlayerState();
      const nowPerf = performance.now();

      if (dj.isPlaying) {
        if (playerState !== STATE_PLAYING && playerState !== STATE_BUFFERING) {
          if (!this.muted) {
            this.player.unMute();
            this.lastAppliedMuted = false;
          }
          this.player.setVolume(this.computeTargetVolume());
          this.player.playVideo();
        }
        const currentTime = this.safeGetCurrentTime();
        if (currentTime !== null && Math.abs(currentTime - targetSec) > 2.2 && nowPerf - this.lastSeekAtMs > 2500) {
          this.lastSeekAtMs = nowPerf;
          this.player.seekTo(targetSec, true);
        }
      } else {
        if (playerState === STATE_PLAYING || playerState === STATE_BUFFERING) {
          this.player.pauseVideo();
        }
        const currentTime = this.safeGetCurrentTime();
        if (currentTime !== null && Math.abs(currentTime - targetSec) > 0.85 && nowPerf - this.lastSeekAtMs > 2000) {
          this.lastSeekAtMs = nowPerf;
          this.player.seekTo(targetSec, true);
        }
      }
    } catch {
      // Ignore transient YouTube IFrame API errors
    }
  }

  /**
   * Smoothly scales YouTube volume based on listener distance to the DJ stage (320m plaza).
   */
  public setListenerDistance(dist: number): void {
    this.listenerDistance = Math.max(0, Number.isFinite(dist) ? dist : 0);
    // Punchy full level within 12m, smooth falloff across 12..140m down to gentle ambient whisper
    const normalized = clamp((this.listenerDistance - 12) / 128, 0, 1);
    const curve = Math.pow(1 - normalized, 1.85);
    this.spatialGain = normalized >= 1 ? 0.02 : Math.max(0.03, curve);
    this.applyVolumeNow();
  }

  /**
   * Updates the global master volume and mute toggle.
   */
  public setMasterVolume(vol: number, muted: boolean): void {
    this.masterVolume = clamp(Number.isFinite(vol) ? vol : 0.8, 0, 1);
    this.muted = Boolean(muted);
    this.applyVolumeNow();
  }

  /**
   * Temporarily lowers YouTube music volume so DJ FX pads & scratch punch clearly above the song.
   */
  public duckTemporarily(durationMs = 520, floor = 0.28): void {
    if (this.disposed) return;
    if (this.duckTimer !== null) {
      window.clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    this.duckGain = clamp(floor, 0.05, 1);
    this.applyVolumeNow();
    this.duckTimer = window.setTimeout(() => {
      this.duckTimer = null;
      this.duckGain = 1.0;
      this.applyVolumeNow();
    }, Math.max(120, durationMs));
  }

  /**
   * Manipulates the actual playing YouTube track during a DJ scratch:
   * rapid volume chop + short rewind jump + brief tempo whip back to live groove.
   */
  public triggerScratch(style: 'forward' | 'back' | 'wikki' = 'wikki'): void {
    if (this.disposed || !this.player || !this.playerReady) return;
    if (this.currentMode !== 'youtube' || !this.currentVideoId || !this.isPlaying) return;

    for (const id of this.scratchTimers) window.clearTimeout(id);
    this.scratchTimers.length = 0;

    try {
      const cur = this.safeGetCurrentTime();
      const baseRate = normalizeRate(this.playbackRate);

      // Step 1: Immediate turntable grab (duck + quick rewind slice + speed whip)
      this.duckGain = 0.22;
      this.applyVolumeNow();
      if (cur !== null && cur > 0.3) {
        const backOffset = style === 'forward' ? 0.16 : 0.42;
        this.lastSeekAtMs = performance.now();
        this.player.seekTo(Math.max(0, cur - backOffset), true);
      }
      this.applyPlaybackRate(Math.min(1.5, Math.max(1.25, baseRate * 1.35)));

      // Step 2: Mid-scratch chop rhythm (actual song vocal/beat stutters through)
      this.scratchTimers.push(
        window.setTimeout(() => {
          if (this.disposed) return;
          this.duckGain = 0.88;
          this.applyVolumeNow();
        }, 90)
      );

      if (style === 'wikki') {
        this.scratchTimers.push(
          window.setTimeout(() => {
            if (this.disposed) return;
            this.duckGain = 0.24;
            this.applyVolumeNow();
            const t2 = this.safeGetCurrentTime();
            if (t2 !== null && t2 > 0.25) {
              this.lastSeekAtMs = performance.now();
              this.player?.seekTo(Math.max(0, t2 - 0.26), true);
            }
          }, 180)
        );
      }

      // Step 3: Release turntable back to normal speed & full volume
      this.scratchTimers.push(
        window.setTimeout(() => {
          if (this.disposed) return;
          this.applyPlaybackRate(baseRate);
          this.duckGain = 1.0;
          this.applyVolumeNow();
        }, style === 'wikki' ? 350 : 210)
      );
    } catch {
      // Ignore transient YouTube IFrame errors
    }
  }

  /**
   * Returns a smooth animated beat pulse estimate (0..1) for driving 3D equalizer bars
   * when YouTube audio is playing (cross-origin IFrame audio cannot be read by Web Audio AnalyserNode).
   */
  public getEnergyEstimate(): number {
    const nowMs = performance.now();
    const dt =
      this.lastEnergySampleMs > 0
        ? clamp((nowMs - this.lastEnergySampleMs) / 1000, 0.001, 0.1)
        : 0.016;
    this.lastEnergySampleMs = nowMs;

    const active = this.currentMode === 'youtube' && Boolean(this.currentVideoId) && this.isPlaying;
    if (!active) {
      this.smoothedEnergy += (0 - this.smoothedEnergy) * Math.min(1, dt * 6);
      return this.smoothedEnergy;
    }

    const effectiveBpm = this.bpm * this.playbackRate;
    this.energyClockSec = (this.energyClockSec + dt * (effectiveBpm / 60)) % 1024;

    const beatFrac = this.energyClockSec % 1;
    const kick = Math.pow(Math.max(0, 1 - beatFrac * 2.35), 2.1);
    const groove = 0.24 + Math.abs(Math.sin(this.energyClockSec * Math.PI * 0.5)) * 0.34;
    const shimmer = 0.08 * Math.sin(this.energyClockSec * Math.PI * 4.0) + 0.08;
    const loudness = clamp(this.djVolume * (this.muted ? 0.35 : 1), 0.2, 1);
    const target = clamp((groove + kick * 0.48 + shimmer) * loudness, 0.08, 1);

    this.smoothedEnergy += (target - this.smoothedEnergy) * Math.min(1, dt * 11);
    return this.smoothedEnergy;
  }

  public dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    if (this.duckTimer !== null) {
      window.clearTimeout(this.duckTimer);
      this.duckTimer = null;
    }
    for (const id of this.scratchTimers) window.clearTimeout(id);
    this.scratchTimers.length = 0;
    this.playerReady = false;
    this.playerCreating = false;
    this.pendingDj = null;
    this.currentVideoId = null;

    if (this.player) {
      try {
        this.player.stopVideo();
      } catch {
        // Ignore
      }
      try {
        this.player.destroy();
      } catch {
        // Ignore
      }
      this.player = null;
    }

    if (this.container && this.container.parentNode) {
      this.container.parentNode.removeChild(this.container);
    }
    this.container = null;
    this.hostEl = null;
  }

  private computeTargetVolume(): number {
    return Math.round(clamp(this.djVolume * this.masterVolume * this.spatialGain * this.duckGain, 0, 1) * 100);
  }

  private computeTargetSeconds(dj: DJState, serverNowMs: number): number {
    const baseOffset = Math.max(0, Number.isFinite(dj.playbackOffsetSec) ? dj.playbackOffsetSec : 0);
    const rate = normalizeRate(dj.playbackRate);
    if (!dj.isPlaying || dj.playbackStartedAtMs <= 0) {
      return baseOffset;
    }
    const elapsedSec = Math.max(0, (serverNowMs - dj.playbackStartedAtMs) / 1000);
    return baseOffset + elapsedSec * rate;
  }

  private loadAndPlay(videoId: string, startSeconds: number, rate: number): void {
    if (!this.player || !this.playerReady) return;
    this.currentVideoId = videoId;
    this.lastSeekAtMs = performance.now();

    const targetVol = this.computeTargetVolume();
    const clampedRate = normalizeRate(rate);

    this.player.loadVideoById({ videoId, startSeconds });
    if (this.muted) {
      this.player.mute();
      this.lastAppliedMuted = true;
    } else {
      this.player.unMute();
      this.lastAppliedMuted = false;
    }
    this.player.setVolume(targetVol);
    this.lastAppliedVolume = targetVol;
    this.player.setPlaybackRate(clampedRate);
    this.lastRateApplied = clampedRate;
    this.player.playVideo();
  }

  private ensureApiAndPlayer(initialVideoId: string): void {
    if (this.disposed || this.player || this.playerCreating) return;

    const win = window as YTWindow;
    if (win.YT && typeof win.YT.Player === 'function') {
      this.createPlayer(win.YT, initialVideoId);
      return;
    }

    if (!this.apiCallbackBound) {
      this.apiCallbackBound = true;
      const previousReady = win.onYouTubeIframeAPIReady;
      win.onYouTubeIframeAPIReady = () => {
        if (typeof previousReady === 'function') {
          try {
            previousReady();
          } catch {
            // Ignore external listener failure
          }
        }
        if (this.disposed) return;
        const yt = win.YT;
        if (!yt || typeof yt.Player !== 'function') return;

        // Only create player if the queued state still requests active YouTube playback
        const latest = this.pendingDj;
        if (!latest || latest.mode !== 'youtube' || !latest.youtubeVideoId || !latest.isPlaying) {
          return;
        }
        this.createPlayer(yt, latest.youtubeVideoId);
      };
    }

    if (!document.getElementById(YT_SCRIPT_ID)) {
      const script = document.createElement('script');
      script.id = YT_SCRIPT_ID;
      script.src = YT_SCRIPT_SRC;
      script.async = true;
      script.defer = true;
      const firstScript = document.getElementsByTagName('script')[0];
      if (firstScript && firstScript.parentNode) {
        firstScript.parentNode.insertBefore(script, firstScript);
      } else {
        document.head.appendChild(script);
      }
    }
  }

  private createPlayer(yt: YTNamespace, initialVideoId: string): void {
    if (this.disposed || this.player || this.playerCreating) return;
    this.playerCreating = true;

    if (!this.container) {
      const wrapper = document.createElement('div');
      wrapper.setAttribute('aria-hidden', 'true');
      wrapper.style.position = 'fixed';
      wrapper.style.left = '-9999px';
      wrapper.style.top = '-9999px';
      wrapper.style.width = '200px';
      wrapper.style.height = '200px';
      wrapper.style.overflow = 'hidden';
      wrapper.style.opacity = '0.01';
      wrapper.style.pointerEvents = 'none';
      wrapper.style.zIndex = '-1';

      const inner = document.createElement('div');
      inner.style.width = '200px';
      inner.style.height = '200px';
      wrapper.appendChild(inner);
      document.body.appendChild(wrapper);

      this.container = wrapper;
      this.hostEl = inner;
    }

    if (!this.hostEl) {
      this.playerCreating = false;
      return;
    }

    const origin =
      typeof window !== 'undefined' && window.location && window.location.origin
        ? window.location.origin
        : undefined;

    this.currentVideoId = initialVideoId;

    try {
      this.player = new yt.Player(this.hostEl, {
        width: 200,
        height: 200,
        videoId: initialVideoId,
        playerVars: {
          autoplay: 1,
          controls: 0,
          disablekb: 1,
          fs: 0,
          iv_load_policy: 3,
          modestbranding: 1,
          playsinline: 1,
          rel: 0,
          enablejsapi: 1,
          ...(origin ? { origin } : {}),
        },
        events: {
          onReady: () => {
            this.playerCreating = false;
            if (this.disposed) return;
            this.playerReady = true;
            this.lastAppliedVolume = -1;
            this.lastAppliedMuted = null;

            const latest = this.pendingDj;
            if (latest && latest.mode === 'youtube' && latest.youtubeVideoId) {
              const targetSec = this.computeTargetSeconds(latest, this.pendingServerNowMs);
              if (latest.isPlaying) {
                try {
                  this.loadAndPlay(latest.youtubeVideoId, targetSec, normalizeRate(latest.playbackRate));
                } catch {
                  // Ignore transient IFrame errors
                }
              } else {
                this.currentVideoId = latest.youtubeVideoId;
                this.applyVolumeNow();
                try {
                  this.player?.cueVideoById({ videoId: latest.youtubeVideoId, startSeconds: targetSec });
                } catch {
                  // Ignore
                }
              }
            } else {
              this.applyVolumeNow();
            }
          },
          onStateChange: (event: YTPlayerEvent) => {
            if (this.disposed || !this.player || !this.playerReady) return;
            const st = event.data;
            const shouldPlay =
              this.currentMode === 'youtube' && Boolean(this.currentVideoId) && this.isPlaying;
            try {
              if (st === STATE_PLAYING && shouldPlay) {
                this.applyVolumeNow();
                this.applyPlaybackRate(this.playbackRate);
              } else if (st === STATE_CUED && shouldPlay) {
                if (!this.muted) {
                  this.player.unMute();
                  this.lastAppliedMuted = false;
                }
                const targetVol = this.computeTargetVolume();
                this.player.setVolume(targetVol);
                this.lastAppliedVolume = targetVol;
                this.applyPlaybackRate(this.playbackRate);
                this.player.playVideo();
              }
            } catch {
              // Ignore transient IFrame errors
            }
          },
          onError: () => {
            // Non-fatal: e.g., embedding disabled by video owner
          },
        },
      });
    } catch {
      this.playerCreating = false;
      this.player = null;
    }
  }

  private applyPlaybackRate(rate: number): void {
    if (!this.player || !this.playerReady) return;
    const clamped = normalizeRate(rate);
    try {
      this.player.setPlaybackRate(clamped);
      this.lastRateApplied = clamped;
    } catch {
      // Ignore unsupported rate errors
    }
  }

  private applyVolumeNow(): void {
    if (!this.player || !this.playerReady) return;

    const shouldPlayAudible =
      this.currentMode === 'youtube' && Boolean(this.currentVideoId) && this.isPlaying;
    const effectiveMuted = this.muted || !shouldPlayAudible;
    const targetVol = this.computeTargetVolume();

    try {
      if (this.lastAppliedMuted !== effectiveMuted) {
        if (effectiveMuted) {
          this.player.mute();
        } else {
          this.player.unMute();
        }
        this.lastAppliedMuted = effectiveMuted;
      }

      if (this.lastAppliedVolume !== targetVol) {
        this.player.setVolume(targetVol);
        this.lastAppliedVolume = targetVol;
      }
    } catch {
      // Ignore transient IFrame errors
    }
  }

  private safeGetCurrentTime(): number | null {
    if (!this.player || !this.playerReady) return null;
    try {
      const t = this.player.getCurrentTime();
      return Number.isFinite(t) ? t : null;
    } catch {
      return null;
    }
  }
}
