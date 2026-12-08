import type { Tier } from "../types";

/**
 * Zero-dependency Web Audio mechanical Pachislot & arcade cabinet synthesizer.
 */
class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  unlock(): void {
    if (typeof window === "undefined") return;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => {});
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null;
    this.unlock();
    return this.ctx;
  }

  private tone(
    freq: number,
    durationSec: number,
    type: OscillatorType = "triangle",
    gainPeak = 0.12,
    delaySec = 0,
    endFreq?: number
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freq), now);
    if (endFreq && endFreq > 0) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + durationSec);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.02);
  }

  private noiseBurst(
    durationSec: number,
    filterFreq: number,
    gainPeak = 0.14,
    delaySec = 0,
    q = 1.6
  ): void {
    const ctx = this.getCtx();
    if (!ctx) return;
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / length, 1.4);
    }
    const now = ctx.currentTime + delaySec;
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(filterFreq, now);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now);
  }

  private coinClink(delaySec: number, pitchOffset = 0): void {
    const f1 = 3100 + pitchOffset * 180 + Math.random() * 340;
    const f2 = f1 * 1.41;
    this.tone(f1, 0.11, "sine", 0.055, delaySec);
    this.tone(f2, 0.09, "triangle", 0.035, delaySec + 0.008);
  }

  playPackDispense(): void {
    // Vending chute clunk + foil air-whoosh + center-stage magnetic lock click
    this.noiseBurst(0.05, 820, 0.16, 0, 1.3);
    this.tone(145, 0.08, "triangle", 0.1, 0, 92);
    this.noiseBurst(0.32, 2100, 0.11, 0.06, 0.85);
    this.tone(260, 0.24, "sine", 0.055, 0.08, 520);
    this.noiseBurst(0.045, 3200, 0.11, 0.44, 2.0);
    this.tone(660, 0.09, "triangle", 0.065, 0.44, 440);
  }

  playPackReady(): void {
    // Arcade cabinet relay click + power-ready chime
    this.noiseBurst(0.04, 1800, 0.09, 0, 2.2);
    this.tone(587.33, 0.11, "square", 0.05, 0.02);
    this.tone(880.0, 0.18, "triangle", 0.09, 0.08);
  }

  playLeverPull(): void {
    // Crisp mechanical KA-CHUNK!
    this.noiseBurst(0.055, 950, 0.22, 0, 1.4);
    this.tone(180, 0.07, "sawtooth", 0.12, 0, 82);
    this.noiseBurst(0.06, 2400, 0.16, 0.07, 2.0);
    this.tone(240, 0.08, "triangle", 0.11, 0.07, 110);
  }

  playPackTear(omen: "NONE" | "SSR" | "UR"): void {
    // Crisp foil rip + metallic snap
    this.noiseBurst(0.24, 2400, 0.2, 0, 1.3);
    this.noiseBurst(0.14, 4800, 0.14, 0.08, 1.1);
    this.tone(160, 0.16, "sine", 0.18, 0.04, 62);

    if (omen === "NONE") {
      this.tone(523.25, 0.14, "triangle", 0.08, 0.14, 659.25);
    } else if (omen === "SSR") {
      // Pachislot-style Sakibare golden brass flare
      [392.0, 523.25, 659.25, 783.99].forEach((f, i) => {
        this.tone(f, 0.36, "sawtooth", 0.065, 0.12 + i * 0.048);
      });
      this.coinClink(0.22, 1);
      this.coinClink(0.3, 3);
    } else {
      // UR Sakibare high-voltage crackle + sub impact
      this.noiseBurst(0.18, 4600, 0.22, 0.1, 0.85);
      this.tone(92, 0.48, "sine", 0.24, 0.1, 46);
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        this.tone(f, 0.45, "sawtooth", 0.06, 0.14 + i * 0.045);
      });
    }
  }

  playReelTick(): void {
    this.noiseBurst(0.018, 2200, 0.045, 0, 3.0);
  }

  playReelStop(reelIdx: number, hot = false): void {
    // Tactile arcade stop button CLACK
    this.noiseBurst(0.042, 1600 + reelIdx * 240, 0.18, 0, 2.0);
    this.tone(150, 0.06, "sine", 0.16, 0, 62);
    const notes = hot ? [659.25, 880.0, 1174.66] : [440.0, 523.25, 659.25];
    this.tone(notes[reelIdx] || 523.25, hot ? 0.2 : 0.1, hot ? "sawtooth" : "triangle", hot ? 0.08 : 0.07, 0.006);
  }

  playReachAlert(tier: "SR" | "SSR" | "UR"): void {
    // Classic Pachislot REACH! rising synth horn
    const base = tier === "UR" ? 587.33 : tier === "SSR" ? 523.25 : 440;
    this.tone(base, 0.16, "sawtooth", 0.08, 0, base * 1.25);
    this.tone(base * 1.25, 0.24, "sawtooth", 0.09, 0.12, base * 1.5);
    this.noiseBurst(0.09, 3200, 0.1, 0.02, 2.0);
  }

  playBlackoutFreeze(): void {
    // Authentic Pachislot "PUCHUN" (プチュン / 全消灯) sudden power-cut whine!
    this.noiseBurst(0.09, 3600, 0.24, 0, 1.2);
    this.tone(1400, 0.32, "sine", 0.14, 0.01, 48);
    this.tone(95, 0.42, "sine", 0.26, 0.02, 32);
  }

  playBeatTick(beatIndex: number, totalBeats: number, tier: Tier): void {
    const isFinal = beatIndex >= totalBeats - 1;
    const base = tier === "UR" ? 135 : tier === "SSR" ? 165 : 210;
    this.tone(base * 1.45, 0.13, "sine", 0.22, 0, base * 0.4);
    this.noiseBurst(0.035, isFinal ? 3600 : 2100, isFinal ? 0.18 : 0.11, 0, 2.4);
    this.tone(isFinal ? 1318.5 : 880 + beatIndex * 110, 0.08, "square", isFinal ? 0.09 : 0.055, 0);
  }

  playCardFlip(tier: Tier): void {
    if (tier === "N") {
      this.noiseBurst(0.035, 1900, 0.1, 0, 2.2);
      this.tone(440, 0.08, "triangle", 0.07, 0, 520);
      return;
    }
    if (tier === "R") {
      // Crisp arcade blue bell chime
      this.tone(659.25, 0.14, "triangle", 0.1, 0);
      this.tone(987.77, 0.22, "sine", 0.1, 0.055);
      this.coinClink(0.08, 0);
      this.coinClink(0.15, 2);
      return;
    }
    if (tier === "SR") {
      // Crimson 777 hit + brisk coin cascade
      this.tone(120, 0.26, "sine", 0.2, 0, 54);
      [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
        this.tone(f, 0.34, "sawtooth", 0.065, i * 0.045);
      });
      for (let i = 0; i < 6; i++) this.coinClink(0.12 + i * 0.055, i % 4);
      return;
    }
    if (tier === "SSR") {
      // Golden 777 Jackpot brass fanfare + heavy coin shower!
      this.tone(110, 0.42, "sine", 0.26, 0, 46);
      this.noiseBurst(0.16, 2600, 0.18, 0, 1.3);
      const fanfare = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1567.98];
      fanfare.forEach((f, i) => {
        this.tone(f, 0.56, "sawtooth", 0.075, i * 0.052);
        this.tone(f * 0.5, 0.52, "triangle", 0.08, i * 0.052);
      });
      for (let i = 0; i < 12; i++) this.coinClink(0.16 + i * 0.052, i % 5);
      return;
    }
    // UR GOD JACKPOT SYMPHONY!
    this.tone(92, 0.68, "sine", 0.3, 0, 38);
    this.noiseBurst(0.28, 2800, 0.22, 0, 1.1);
    const notes = [523.25, 659.25, 783.99, 1046.5, 987.77, 1174.66, 1567.98, 2093.0];
    notes.forEach((f, i) => {
      this.tone(f, 0.72, "sawtooth", 0.075, i * 0.058);
      this.tone(f * 0.5, 0.66, "triangle", 0.09, i * 0.058);
    });
    for (let i = 0; i < 18; i++) this.coinClink(0.18 + i * 0.048, i % 6);
  }

  playStow(): void {
    this.noiseBurst(0.03, 1500, 0.07, 0, 2.0);
    this.tone(360, 0.06, "sine", 0.05, 0, 240);
  }

  playSettlement(): void {
    [440, 554.37, 659.25, 880, 1108.73].forEach((f, i) => {
      this.tone(f, 0.36, "triangle", 0.09, i * 0.055);
    });
    for (let i = 0; i < 5; i++) this.coinClink(0.1 + i * 0.06, i);
  }
}

export const sfx = new SoundEngine();
