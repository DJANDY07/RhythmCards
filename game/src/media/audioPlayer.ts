/**
 * Lightweight preview audio controller supporting instant playback from
 * preloaded Blob/stream URLs and smooth 15s fade-out or 30s full playback.
 */
class PreviewPlayer {
  private audio: HTMLAudioElement | null = null;
  private fadeTimer: number | null = null;
  private stopTimer: number | null = null;
  private currentCardId: string | null = null;
  private listeners = new Set<() => void>();

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn();
  }

  getPlayingCardId(): string | null {
    return this.currentCardId;
  }

  stop(): void {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }
    if (this.stopTimer !== null) {
      window.clearTimeout(this.stopTimer);
      this.stopTimer = null;
    }
    if (this.audio) {
      this.audio.pause();
      this.audio.onended = null;
      this.audio.onerror = null;
      this.audio.src = "";
      this.audio = null;
    }
    if (this.currentCardId !== null) {
      this.currentCardId = null;
      this.emit();
    }
  }

  play(cardId: string, url: string, durationSec: 15 | 30 = 15): void {
    this.stop();
    const audio = new Audio(url);
    audio.volume = 0.78;
    this.audio = audio;
    this.currentCardId = cardId;
    this.emit();

    audio.onended = () => this.stop();
    audio.onerror = () => this.stop();
    void audio.play().catch(() => {
      this.stop();
    });

    if (durationSec === 15) {
      const fadeStartMs = 12_500;
      const fadeDurationMs = 2_500;
      this.stopTimer = window.setTimeout(() => {
        const started = performance.now();
        const startVol = audio.volume;
        this.fadeTimer = window.setInterval(() => {
          const p = Math.min(1, (performance.now() - started) / fadeDurationMs);
          audio.volume = Math.max(0, startVol * (1 - p));
          if (p >= 1) {
            this.stop();
          }
        }, 60);
      }, fadeStartMs);
    }
  }
}

export const previewPlayer = new PreviewPlayer();
