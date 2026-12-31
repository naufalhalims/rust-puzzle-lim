class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext })
          .webkitAudioContext;
      if (AC) {
        this.ctx = new AC();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private beep(
    freq: number,
    duration: number,
    type: OscillatorType = "sine",
    gainVal = 0.08,
    delay = 0
  ) {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  public playGrab() {
    this.beep(320, 0.055, "triangle", 0.05);
  }

  public playSnap(streak = 1) {
    const boost = Math.min(streak - 1, 6) * 45;
    this.beep(520 + boost, 0.09, "triangle", 0.09, 0);
    this.beep(780 + boost, 0.14, "sine", 0.08, 0.045);
    if (typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(18);
      } catch {
        // ignore unsupported
      }
    }
  }

  public playDrop() {
    this.beep(220, 0.06, "sine", 0.04);
  }

  public playPing() {
    this.beep(660, 0.12, "sine", 0.06, 0);
    this.beep(880, 0.14, "sine", 0.05, 0.08);
  }

  public playVictory() {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.beep(n, 0.25, "triangle", 0.09, i * 0.1);
    });
  }
}

export const sound = new SoundEngine();
