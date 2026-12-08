import type { GameCard, GameCatalog } from "../types";
import { previewPlayer } from "./audioPlayer";

export interface BgmTrack {
  cardId: string;
  url: string;
  title: string;
  artist: string;
}

export interface BgmSnapshot {
  enabled: boolean;
  playing: boolean;
  waitingForGesture: boolean;
  suspended: boolean;
  volume: number;
  loungeFx: boolean;
  currentTrack: BgmTrack | null;
  poolSize: number;
}

function isPermanentBgmUrl(card: GameCard): string | null {
  if (!card.preview || !card.preview[0]) return null;
  const [url, source] = card.preview;
  // Prefer permanent Apple iTunes CDN streams (which also serve Access-Control-Allow-Origin: *)
  if (source === "deezer" || url.includes("dzcdn.net")) return null;
  return url;
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Generates a soft, short, heavily damped stereo lounge impulse response
 * (carpeted atrium / elevator ceiling speaker — smooth airy distance without busy echo bounce).
 */
function createLoungeImpulse(ctx: AudioContext, durationSec = 1.35, decay = 3.6): AudioBuffer {
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * durationSec);
  const buffer = ctx.createBuffer(2, length, rate);
  const attackSamples = Math.floor(rate * 0.025);

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch);
    let lpState = 0;
    let lpState2 = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * (i < attackSamples ? i / attackSamples : 1);
      const white = Math.random() * 2 - 1;
      const coeff = 0.14 * (1 - t * 0.65) + 0.035;
      lpState += coeff * (white - lpState);
      lpState2 += coeff * (lpState - lpState2);
      data[i] = lpState2 * env * 0.72;
    }
  }
  return buffer;
}

/**
 * Ambient random BGM player built on verified permanent iTunes preview streams
 * already present in game-catalog.json (zero bundled audio files).
 *
 * Includes a real-time Web Audio API "Distant Lounge / Elevator Echo" DSP chain:
 * warm ceiling-speaker band-pass EQ + lush damped stereo atrium reverb + subtle
 * distant corridor echo tap, with instant click-free A/B toggle.
 */
class AmbientBgmPlayer {
  private pool: BgmTrack[] = [];
  private queue: BgmTrack[] = [];
  private failedIds = new Set<string>();
  private currentTrack: BgmTrack | null = null;

  // Persistent single audio element so Web Audio MediaElementSource stays cleanly connected
  // across tracks and reverb tails decay naturally between songs!
  private audio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private loungeMixGain: GainNode | null = null;
  private bypassMixGain: GainNode | null = null;
  private dspAttached = false;
  private loadSeq = 0;

  private enabled = true;
  private volume = 0.22;
  private loungeFx = true;
  private playing = false;
  private waitingForGesture = false;
  private suspendReasons = new Set<string>();

  private fadeInterval: number | null = null;
  private resumeTimeout: number | null = null;
  private monitorInterval: number | null = null;
  private fadingOutEnd = false;
  private consecutiveErrors = 0;
  private gestureListenerAttached = false;
  private listeners = new Set<() => void>();
  private previewSubscribed = false;

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  getSnapshot(): BgmSnapshot {
    return {
      enabled: this.enabled,
      playing: this.playing,
      waitingForGesture: this.waitingForGesture,
      suspended: this.suspendReasons.size > 0,
      volume: this.volume,
      loungeFx: this.loungeFx,
      currentTrack: this.currentTrack,
      poolSize: this.pool.length,
    };
  }

  private ensureAudioAndDsp(): HTMLAudioElement {
    if (!this.audio) {
      const audio = new Audio();
      audio.crossOrigin = "anonymous";
      audio.preload = "auto";
      this.audio = audio;

      audio.onended = () => {
        if (this.audio !== audio) return;
        this.playing = false;
        this.clearFade();
        this.clearMonitor();
        if (this.enabled && this.suspendReasons.size === 0) {
          void this.startRandomTrack();
        } else {
          this.emit();
        }
      };

      audio.onerror = () => {
        if (this.audio !== audio || !this.currentTrack) return;
        this.playing = false;
        this.clearFade();
        this.clearMonitor();
        this.failedIds.add(this.currentTrack.cardId);
        this.consecutiveErrors += 1;
        if (this.consecutiveErrors < 5 && this.enabled && this.suspendReasons.size === 0) {
          void this.startRandomTrack();
        } else {
          this.emit();
        }
      };
    }

    if (!this.dspAttached && typeof window !== "undefined") {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          const source = ctx.createMediaElementSource(this.audio);

          // Master output gain (used for smooth fade-in, fade-out & volume slider)
          const masterGain = ctx.createGain();
          masterGain.gain.value = 0;

          // --- PATH A: Direct Bypass (when Lounge Echo is toggled off) ---
          const bypassMix = ctx.createGain();
          bypassMix.gain.value = this.loungeFx ? 0 : 1;
          source.connect(bypassMix);
          bypassMix.connect(masterGain);

          // --- PATH B: Quiet Distant Lounge / Elevator Ceiling Speaker DSP ---
          // 1. Cozy ceiling-speaker band-pass EQ (trims sub-bass rumble & harsh highs)
          const hp = ctx.createBiquadFilter();
          hp.type = "highpass";
          hp.frequency.value = 280;
          hp.Q.value = 0.7;

          const lp = ctx.createBiquadFilter();
          lp.type = "lowpass";
          lp.frequency.value = 2050;
          lp.Q.value = 0.8;

          const warmth = ctx.createBiquadFilter();
          warmth.type = "peaking";
          warmth.frequency.value = 820;
          warmth.Q.value = 0.9;
          warmth.gain.value = 1.2;

          source.connect(hp);
          hp.connect(lp);
          lp.connect(warmth);

          const loungeBus = ctx.createGain();
          loungeBus.gain.value = this.loungeFx ? 1 : 0;

          // 2. Gentle filtered direct signal (clean & unobtrusive)
          const dryGain = ctx.createGain();
          dryGain.gain.value = 0.56;
          warmth.connect(dryGain);
          dryGain.connect(loungeBus);

          // 3. Soft, short damped room ambience (no discrete slapback delay clutter)
          const preDelay = ctx.createDelay(0.1);
          preDelay.delayTime.value = 0.018;
          const convolver = ctx.createConvolver();
          convolver.buffer = createLoungeImpulse(ctx, 1.35, 3.6);
          const wetReverbGain = ctx.createGain();
          wetReverbGain.gain.value = 0.32;

          warmth.connect(preDelay);
          preDelay.connect(convolver);
          convolver.connect(wetReverbGain);
          wetReverbGain.connect(loungeBus);

          loungeBus.connect(masterGain);
          masterGain.connect(ctx.destination);

          this.audio.volume = 1;
          this.audioCtx = ctx;
          this.masterGain = masterGain;
          this.loungeMixGain = loungeBus;
          this.bypassMixGain = bypassMix;
          this.dspAttached = true;
        }
      } catch {
        // Gracefully fall back to standard HTMLAudioElement volume if Web Audio fails
        this.dspAttached = false;
      }
    }

    return this.audio;
  }

  private getCurrentOutputLevel(): number {
    if (this.dspAttached && this.masterGain) {
      return this.masterGain.gain.value;
    }
    return this.audio ? this.audio.volume : 0;
  }

  private setOutputLevel(level: number): void {
    const safe = Math.max(0, Math.min(1, level));
    if (this.dspAttached && this.masterGain && this.audioCtx) {
      this.masterGain.gain.setTargetAtTime(safe, this.audioCtx.currentTime, 0.02);
    } else if (this.audio) {
      this.audio.volume = safe;
    }
  }

  private setOutputLevelImmediate(level: number): void {
    const safe = Math.max(0, Math.min(1, level));
    if (this.dspAttached && this.masterGain && this.audioCtx) {
      this.masterGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.masterGain.gain.setValueAtTime(safe, this.audioCtx.currentTime);
    } else if (this.audio) {
      this.audio.volume = safe;
    }
  }

  private effectiveTargetGain(): number {
    // Keep ambient BGM gently tucked in the background (lounge mode slightly softer & further away)
    return Math.min(0.8, this.loungeFx && this.dspAttached ? this.volume * 0.52 : this.volume * 0.72);
  }

  initPool(catalog: GameCatalog): void {
    const tracks: BgmTrack[] = [];
    for (const card of Object.values(catalog.cards)) {
      if (this.failedIds.has(card.id)) continue;
      const url = isPermanentBgmUrl(card);
      if (url) {
        tracks.push({
          cardId: card.id,
          url,
          title: card.title,
          artist: card.artist || "未知署名",
        });
      }
    }
    this.pool = tracks;
    if (this.queue.length === 0 && tracks.length > 0) {
      this.queue = shuffleArray(tracks);
    }

    if (!this.previewSubscribed) {
      this.previewSubscribed = true;
      previewPlayer.subscribe(() => {
        const previewActive = previewPlayer.getPlayingCardId() !== null;
        this.setSuspended("preview", previewActive);
      });
    }

    this.emit();
    if (this.enabled && !this.playing && this.suspendReasons.size === 0 && this.pool.length > 0) {
      this.armGestureUnlock();
      void this.tryStartOrResume();
    }
  }

  setEnabled(enabled: boolean): void {
    if (this.enabled === enabled) return;
    this.enabled = enabled;
    this.clearResumeTimer();
    if (!enabled) {
      this.waitingForGesture = false;
      this.pauseAudioImmediately();
    } else {
      this.consecutiveErrors = 0;
      if (this.suspendReasons.size === 0 && this.pool.length > 0) {
        this.armGestureUnlock();
        void this.tryStartOrResume();
      }
    }
    this.emit();
  }

  setVolume(vol: number): void {
    const clamped = Math.max(0.05, Math.min(0.85, vol));
    this.volume = clamped;
    if (this.audio && this.playing && this.fadeInterval === null) {
      this.setOutputLevel(this.effectiveTargetGain());
    }
    this.emit();
  }

  setLoungeFx(enabled: boolean): void {
    if (this.loungeFx === enabled) return;
    this.loungeFx = enabled;
    if (this.dspAttached && this.audioCtx && this.loungeMixGain && this.bypassMixGain) {
      const now = this.audioCtx.currentTime;
      this.loungeMixGain.gain.cancelScheduledValues(now);
      this.bypassMixGain.gain.cancelScheduledValues(now);
      this.loungeMixGain.gain.setTargetAtTime(enabled ? 1 : 0, now, 0.045);
      this.bypassMixGain.gain.setTargetAtTime(enabled ? 0 : 1, now, 0.045);
      if (this.playing && this.fadeInterval === null) {
        this.setOutputLevel(this.effectiveTargetGain());
      }
    }
    this.emit();
  }

  setSuspended(reason: string, active: boolean): void {
    const had = this.suspendReasons.has(reason);
    if (had === active) return;
    if (active) {
      this.suspendReasons.add(reason);
      this.clearResumeTimer();
      this.fadeOutAndPause(180);
    } else {
      this.suspendReasons.delete(reason);
      if (this.suspendReasons.size === 0 && this.enabled && this.pool.length > 0) {
        this.clearResumeTimer();
        const delayMs = reason === "preview" ? 1150 : 700;
        this.resumeTimeout = window.setTimeout(() => {
          this.resumeTimeout = null;
          if (this.enabled && this.suspendReasons.size === 0) {
            void this.tryStartOrResume();
          }
        }, delayMs);
      }
    }
    this.emit();
  }

  toggleManualPlay(): boolean {
    if (this.enabled && this.playing) {
      this.setEnabled(false);
      return false;
    }
    previewPlayer.stop();
    this.suspendReasons.delete("preview");
    this.enabled = true;
    this.consecutiveErrors = 0;
    this.clearResumeTimer();
    void this.tryStartOrResume(true);
    this.emit();
    return true;
  }

  nextTrackImmediate(): void {
    if (this.pool.length === 0) return;
    previewPlayer.stop();
    this.suspendReasons.delete("preview");
    this.enabled = true;
    this.consecutiveErrors = 0;
    this.clearResumeTimer();
    void this.startRandomTrack();
  }

  private clearFade(): void {
    if (this.fadeInterval !== null) {
      window.clearInterval(this.fadeInterval);
      this.fadeInterval = null;
    }
  }

  private clearResumeTimer(): void {
    if (this.resumeTimeout !== null) {
      window.clearTimeout(this.resumeTimeout);
      this.resumeTimeout = null;
    }
  }

  private clearMonitor(): void {
    if (this.monitorInterval !== null) {
      window.clearInterval(this.monitorInterval);
      this.monitorInterval = null;
    }
  }

  private armGestureUnlock(): void {
    if (this.gestureListenerAttached || typeof window === "undefined") return;
    this.gestureListenerAttached = true;
    const onGesture = () => {
      window.removeEventListener("pointerdown", onGesture, true);
      window.removeEventListener("keydown", onGesture, true);
      this.gestureListenerAttached = false;
      if (this.waitingForGesture && this.enabled && this.suspendReasons.size === 0) {
        this.waitingForGesture = false;
        void this.tryStartOrResume();
      }
    };
    window.addEventListener("pointerdown", onGesture, true);
    window.addEventListener("keydown", onGesture, true);
  }

  private pickNextTrack(): BgmTrack | null {
    const validPool = this.pool.filter((t) => !this.failedIds.has(t.cardId));
    if (validPool.length === 0) return null;

    while (this.queue.length > 0) {
      const candidate = this.queue.pop()!;
      if (
        !this.failedIds.has(candidate.cardId) &&
        (validPool.length === 1 || candidate.cardId !== this.currentTrack?.cardId)
      ) {
        return candidate;
      }
    }
    this.queue = shuffleArray(validPool);
    const next = this.queue.pop() || validPool[0];
    if (validPool.length > 1 && next.cardId === this.currentTrack?.cardId && this.queue.length > 0) {
      const alt = this.queue.pop()!;
      this.queue.unshift(next);
      return alt;
    }
    return next;
  }

  private pauseAudioImmediately(): void {
    this.clearFade();
    this.clearMonitor();
    this.setOutputLevelImmediate(0);
    if (this.audio) {
      this.audio.pause();
    }
    this.playing = false;
  }

  private fadeOutAndPause(durationMs: number): void {
    this.clearFade();
    this.clearMonitor();
    const audio = this.audio;
    if (!audio || audio.paused) {
      this.playing = false;
      return;
    }
    const startVol = this.getCurrentOutputLevel();
    const startMs = performance.now();
    this.playing = false;
    this.fadeInterval = window.setInterval(() => {
      const p = Math.min(1, (performance.now() - startMs) / durationMs);
      this.setOutputLevelImmediate(startVol * (1 - p));
      if (p >= 1) {
        this.clearFade();
        audio.pause();
      }
    }, 30);
  }

  private fadeInToTarget(audio: HTMLAudioElement, durationMs: number): void {
    this.clearFade();
    const startMs = performance.now();
    const startVol = this.getCurrentOutputLevel();
    this.fadeInterval = window.setInterval(() => {
      if (audio !== this.audio || audio.paused) {
        this.clearFade();
        return;
      }
      const target = this.effectiveTargetGain();
      const p = Math.min(1, (performance.now() - startMs) / durationMs);
      this.setOutputLevelImmediate(startVol + (target - startVol) * p);
      if (p >= 1) {
        this.setOutputLevelImmediate(target);
        this.clearFade();
      }
    }, 45);
  }

  private startEndMonitor(audio: HTMLAudioElement): void {
    this.clearMonitor();
    this.fadingOutEnd = false;
    this.monitorInterval = window.setInterval(() => {
      if (audio !== this.audio || audio.paused) {
        this.clearMonitor();
        return;
      }
      const dur = Number.isFinite(audio.duration) && audio.duration > 4 ? audio.duration : 29.5;
      const remaining = dur - audio.currentTime;
      if (!this.fadingOutEnd && remaining <= 2.4) {
        this.fadingOutEnd = true;
        this.clearFade();
        const startVol = this.getCurrentOutputLevel();
        const startMs = performance.now();
        const fadeMs = Math.max(400, Math.min(2100, remaining * 900));
        this.fadeInterval = window.setInterval(() => {
          if (audio !== this.audio || audio.paused) {
            this.clearFade();
            return;
          }
          const p = Math.min(1, (performance.now() - startMs) / fadeMs);
          this.setOutputLevelImmediate(startVol * (1 - p));
          if (p >= 1) {
            this.clearFade();
          }
        }, 45);
      }
    }, 200);
  }

  private async tryStartOrResume(forceNewIfEnded = false): Promise<void> {
    if (!this.enabled || this.suspendReasons.size > 0 || this.pool.length === 0) return;

    const existing = this.audio;
    if (
      existing &&
      this.currentTrack &&
      !forceNewIfEnded &&
      !existing.ended &&
      existing.src &&
      (!Number.isFinite(existing.duration) || existing.currentTime < existing.duration - 3.5)
    ) {
      if (this.audioCtx?.state === "suspended") {
        void this.audioCtx.resume().catch(() => {});
      }
      this.setOutputLevelImmediate(0);
      try {
        await existing.play();
        this.playing = true;
        this.waitingForGesture = false;
        this.fadeInToTarget(existing, 1200);
        this.startEndMonitor(existing);
        this.emit();
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "NotAllowedError") {
          this.waitingForGesture = true;
          this.armGestureUnlock();
          this.emit();
          return;
        }
      }
    }

    await this.startRandomTrack();
  }

  private async startRandomTrack(): Promise<void> {
    if (!this.enabled || this.suspendReasons.size > 0) return;
    const track = this.pickNextTrack();
    if (!track) return;

    const seq = ++this.loadSeq;
    const audio = this.ensureAudioAndDsp();
    if (this.audioCtx?.state === "suspended") {
      void this.audioCtx.resume().catch(() => {});
    }

    this.clearFade();
    this.clearMonitor();
    audio.pause();
    this.setOutputLevelImmediate(0);
    this.currentTrack = track;
    this.playing = false;
    this.emit();

    audio.src = track.url;
    audio.currentTime = 0;

    try {
      await audio.play();
      if (seq !== this.loadSeq || !this.enabled || this.suspendReasons.size > 0) {
        audio.pause();
        return;
      }
      this.consecutiveErrors = 0;
      this.playing = true;
      this.waitingForGesture = false;
      this.fadeInToTarget(audio, 1300);
      this.startEndMonitor(audio);
      this.emit();
    } catch (err) {
      if (seq !== this.loadSeq) return;
      if (err instanceof DOMException && err.name === "NotAllowedError") {
        this.waitingForGesture = true;
        this.armGestureUnlock();
        this.emit();
      } else {
        this.failedIds.add(track.cardId);
        this.consecutiveErrors += 1;
        if (this.consecutiveErrors < 5 && this.enabled && this.suspendReasons.size === 0) {
          void this.startRandomTrack();
        } else {
          this.emit();
        }
      }
    }
  }
}

export const bgmPlayer = new AmbientBgmPlayer();
