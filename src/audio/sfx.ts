/**
 * Procedural Web Audio API SFX Engine for Bumper Cars Arena.
 * Zero external audio assets; all effects are synthesized in real time.
 */

type AudioContextCtor = typeof AudioContext;

interface TurboHumNodes {
  oscLow: OscillatorNode;
  oscHarmonic: OscillatorNode;
  filter: BiquadFilterNode;
  gain: GainNode;
}

export class SfxEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private turboHum: TurboHumNodes | null = null;
  private readonly masterVolume = 0.7;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') {
      return null;
    }

    if (!this.ctx) {
      const win = window as unknown as {
        AudioContext?: AudioContextCtor;
        webkitAudioContext?: AudioContextCtor;
      };
      const Ctor = win.AudioContext ?? win.webkitAudioContext;
      if (!Ctor) {
        return null;
      }

      this.ctx = new Ctor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
      this.noiseBuffer = this.createNoiseBuffer(this.ctx, 1.5);
    }

    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // Ignore autoplay rejection until user gesture occurs.
      });
    }

    return this.ctx;
  }

  private createNoiseBuffer(ctx: AudioContext, durationSec: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * durationSec));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private getOutputNode(): AudioNode | null {
    const ctx = this.ensureContext();
    if (!ctx || !this.masterGain) {
      return null;
    }
    return this.masterGain;
  }

  /**
   * Unlocks/resumes the AudioContext on first user interaction.
   */
  public unlock(): void {
    const ctx = this.ensureContext();
    if (ctx && ctx.state === 'suspended') {
      void ctx.resume().catch(() => {
        // Browser may still block if not inside a direct gesture handler.
      });
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.setTurboHum(false);
    }
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.015,
      );
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Metallic bumper impact + sub punch proportional to collision intensity (0..1+).
   */
  public playCollision(intensity = 0.65): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const clamped = Math.max(0.15, Math.min(1.4, intensity));
    const now = ctx.currentTime;

    // Low body thud
    const subOsc = ctx.createOscillator();
    const subGain = ctx.createGain();
    subOsc.type = 'triangle';
    subOsc.frequency.setValueAtTime(145 + clamped * 45, now);
    subOsc.frequency.exponentialRampToValueAtTime(38, now + 0.14);

    subGain.gain.setValueAtTime(0.001, now);
    subGain.gain.linearRampToValueAtTime(0.32 * clamped, now + 0.008);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    subOsc.connect(subGain);
    subGain.connect(out);
    subOsc.start(now);
    subOsc.stop(now + 0.17);

    // Metallic clang overtone
    const metalOsc = ctx.createOscillator();
    const metalGain = ctx.createGain();
    metalOsc.type = 'square';
    const baseClang = 520 + clamped * 380;
    metalOsc.frequency.setValueAtTime(baseClang, now);
    metalOsc.frequency.exponentialRampToValueAtTime(baseClang * 0.48, now + 0.09);

    metalGain.gain.setValueAtTime(0.001, now);
    metalGain.gain.linearRampToValueAtTime(0.11 * clamped, now + 0.004);
    metalGain.gain.exponentialRampToValueAtTime(0.001, now + 0.1);

    metalOsc.connect(metalGain);
    metalGain.connect(out);
    metalOsc.start(now);
    metalOsc.stop(now + 0.11);

    // Brief spark transient
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1800 + clamped * 900, now);
      filter.Q.value = 1.6;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.14 * clamped, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.08);
    }
  }

  /**
   * Grenade explosion: filtered white noise burst + sub-bass boom.
   */
  public playExplosion(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;

    // Sub-bass boom
    const boomOsc = ctx.createOscillator();
    const boomGain = ctx.createGain();
    boomOsc.type = 'sine';
    boomOsc.frequency.setValueAtTime(115, now);
    boomOsc.frequency.exponentialRampToValueAtTime(26, now + 0.45);

    boomGain.gain.setValueAtTime(0.001, now);
    boomGain.gain.linearRampToValueAtTime(0.55, now + 0.015);
    boomGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);

    boomOsc.connect(boomGain);
    boomGain.connect(out);
    boomOsc.start(now);
    boomOsc.stop(now + 0.52);

    // Filtered white noise blast
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;

      const lowpass = ctx.createBiquadFilter();
      lowpass.type = 'lowpass';
      lowpass.frequency.setValueAtTime(2400, now);
      lowpass.frequency.exponentialRampToValueAtTime(140, now + 0.58);

      const noiseGain = ctx.createGain();
      noiseGain.gain.setValueAtTime(0.001, now);
      noiseGain.gain.linearRampToValueAtTime(0.45, now + 0.012);
      noiseGain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

      noise.connect(lowpass);
      lowpass.connect(noiseGain);
      noiseGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.64);
    }
  }

  /**
   * Energetic ascending turbo ignition sweep.
   */
  public playTurboStart(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.28);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(600, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.25);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.22, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.34);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.36);
  }

  /**
   * Subtle continuous turbine hum while Turbo is active, with safe teardown.
   */
  public setTurboHum(active: boolean): void {
    if (!active || this.muted) {
      if (this.turboHum && this.ctx) {
        const nodes = this.turboHum;
        this.turboHum = null;
        const now = this.ctx.currentTime;
        try {
          nodes.gain.gain.cancelScheduledValues(now);
          nodes.gain.gain.setValueAtTime(
            Math.max(0.0001, nodes.gain.gain.value),
            now
          );
          nodes.gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.08);
        } catch {
          // Ignore gain automation errors on teardown.
        }
        try {
          nodes.oscLow.stop(now + 0.09);
        } catch {
          // Ignore if low oscillator was already stopped.
        }
        try {
          nodes.oscHarmonic.stop(now + 0.09);
        } catch {
          // Ignore if harmonic oscillator was already stopped.
        }
      }
      return;
    }

    if (this.turboHum) return;

    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const oscLow = ctx.createOscillator();
    const oscHarmonic = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    oscLow.type = 'sawtooth';
    oscLow.frequency.setValueAtTime(74, now);

    oscHarmonic.type = 'triangle';
    oscHarmonic.frequency.setValueAtTime(148, now);

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(280, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.09);

    oscLow.connect(filter);
    oscHarmonic.connect(filter);
    filter.connect(gain);
    gain.connect(out);

    oscLow.start(now);
    oscHarmonic.start(now);

    this.turboHum = { oscLow, oscHarmonic, filter, gain };
  }

  /**
   * Heavy resonant metallic anchor drop.
   */
  public playAnchorActivate(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;

    const low = ctx.createOscillator();
    const lowGain = ctx.createGain();
    low.type = 'triangle';
    low.frequency.setValueAtTime(110, now);
    low.frequency.exponentialRampToValueAtTime(42, now + 0.35);

    lowGain.gain.setValueAtTime(0.001, now);
    lowGain.gain.linearRampToValueAtTime(0.42, now + 0.01);
    lowGain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);

    low.connect(lowGain);
    lowGain.connect(out);
    low.start(now);
    low.stop(now + 0.4);

    // Metallic bell resonance
    const ringFreqs = [330, 495];
    for (const freq of ringFreqs) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.14, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
      osc.connect(gain);
      gain.connect(out);
      osc.start(now);
      osc.stop(now + 0.44);
    }
  }

  /**
   * High-contrast warning beep before arena border shrinks.
   */
  public playArenaWarning(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'square';
    osc.frequency.setValueAtTime(880, now);
    osc.frequency.setValueAtTime(1100, now + 0.07);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.13, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.17);
  }

  /**
   * Low rumble/crackle as arena outer blocks break off.
   */
  public playArenaShrink(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;

    const rumble = ctx.createOscillator();
    const rumbleGain = ctx.createGain();
    rumble.type = 'sawtooth';
    rumble.frequency.setValueAtTime(85, now);
    rumble.frequency.exponentialRampToValueAtTime(32, now + 0.45);

    const rumbleFilter = ctx.createBiquadFilter();
    rumbleFilter.type = 'lowpass';
    rumbleFilter.frequency.setValueAtTime(240, now);

    rumbleGain.gain.setValueAtTime(0.001, now);
    rumbleGain.gain.linearRampToValueAtTime(0.28, now + 0.03);
    rumbleGain.gain.exponentialRampToValueAtTime(0.001, now + 0.48);

    rumble.connect(rumbleFilter);
    rumbleFilter.connect(rumbleGain);
    rumbleGain.connect(out);
    rumble.start(now);
    rumble.stop(now + 0.5);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.setValueAtTime(420, now);
      bandpass.Q.value = 1.1;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.001, now);
      nGain.gain.linearRampToValueAtTime(0.24, now + 0.025);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.42);

      noise.connect(bandpass);
      bandpass.connect(nGain);
      nGain.connect(out);
      noise.start(now);
      noise.stop(now + 0.44);
    }
  }

  /**
   * Descending whistle tone when a car falls off the arena.
   */
  public playFall(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(95, now + 0.58);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.6);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  /**
   * Bright arcade arpeggio when collecting a power-up.
   */
  public playPickup(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];

    notes.forEach((freq, idx) => {
      const start = now + idx * 0.045;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.2, start + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.15);
    });
  }

  /**
   * Short triumphant arcade fanfare on victory.
   */
  public playVictory(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const sequence: Array<{ freq: number; offset: number; dur: number }> = [
      { freq: 523.25, offset: 0.0, dur: 0.12 },
      { freq: 659.25, offset: 0.11, dur: 0.12 },
      { freq: 783.99, offset: 0.22, dur: 0.12 },
      { freq: 1046.5, offset: 0.34, dur: 0.42 },
    ];

    for (const note of sequence) {
      const start = now + note.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(note.freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.24, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + note.dur);

      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  /**
   * Descending minor chord on defeat.
   */
  public playDefeat(): void {
    if (this.muted) return;
    const out = this.getOutputNode();
    const ctx = this.ctx;
    if (!ctx || !out) return;

    const now = ctx.currentTime;
    const sequence: Array<{ freq: number; offset: number; dur: number }> = [
      { freq: 392.0, offset: 0.0, dur: 0.18 },
      { freq: 349.23, offset: 0.16, dur: 0.18 },
      { freq: 311.13, offset: 0.32, dur: 0.2 },
      { freq: 261.63, offset: 0.5, dur: 0.45 },
    ];

    for (const note of sequence) {
      const start = now + note.offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(note.freq, start);

      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(950, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.16, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + note.dur);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + note.dur + 0.02);
    }
  }

  public dispose(): void {
    this.setTurboHum(false);
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      this.masterGain = null;
      this.noiseBuffer = null;
      if (ctx.state !== 'closed') {
        void ctx.close().catch(() => {
          // Ignore close errors on teardown.
        });
      }
    }
  }
}

export const sfx = new SfxEngine();
