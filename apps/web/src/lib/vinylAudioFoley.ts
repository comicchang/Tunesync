/**
 * Pure Web Audio API tactile vinyl foley synthesizer for TurntablePlatter:
 * - Real-time velocity-tracked DJ vinyl scratch ("wikki-wikki" groove sweep) while rubbing the disc
 * - Subtle warm mechanical stylus thump + micro-crackle when dropping/lifting the tonearm
 *
 * Zero external audio assets; lazily unlocks AudioContext strictly inside user pointer gestures.
 */

class VinylAudioFoley {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  // Active scratch synth nodes (alive only while pointer is rubbing the platter)
  private scratchNoiseSrc: AudioBufferSourceNode | null = null;
  private scratchOsc: OscillatorNode | null = null;
  private scratchOscGain: GainNode | null = null;
  private scratchBandpass: BiquadFilterNode | null = null;
  private scratchMasterGain: GainNode | null = null;
  private scratchIdleTimer: number | null = null;

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const Ctor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!Ctor) return null;
        this.ctx = new Ctor();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      if (!this.noiseBuffer) {
        const sr = this.ctx.sampleRate;
        const len = sr * 2;
        const buf = this.ctx.createBuffer(1, len, sr);
        const data = buf.getChannelData(0);
        // Pinkish vinyl groove noise + occasional crisp dust micro-pops
        let b0 = 0;
        let b1 = 0;
        let b2 = 0;
        for (let i = 0; i < len; i++) {
          const white = Math.random() * 2 - 1;
          b0 = 0.997 * b0 + white * 0.029;
          b1 = 0.985 * b1 + white * 0.032;
          b2 = 0.95 * b2 + white * 0.048;
          let sample = (b0 + b1 + b2 + white * 0.14) * 0.9;
          if (Math.random() < 0.0012) {
            sample += (Math.random() * 2 - 1) * 0.55;
          }
          data[i] = Math.max(-1, Math.min(1, sample));
        }
        this.noiseBuffer = buf;
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /**
   * Subtle warm stylus drop sound (soft 68Hz cartridge thump + brief vinyl groove settle).
   */
  public playNeedleDrop(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    try {
      // Soft low cartridge thump
      const osc = ctx.createOscillator();
      const thumpGain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(92, now);
      osc.frequency.exponentialRampToValueAtTime(38, now + 0.055);
      thumpGain.gain.setValueAtTime(0.0001, now);
      thumpGain.gain.linearRampToValueAtTime(0.14, now + 0.005);
      thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.065);
      osc.connect(thumpGain).connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.075);

      // Brief vinyl static settle crackle
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2200, now);
      bp.Q.setValueAtTime(1.4, now);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.0001, now);
      nGain.gain.linearRampToValueAtTime(0.07, now + 0.006);
      nGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
      src.connect(bp).connect(nGain).connect(ctx.destination);
      src.start(now, Math.random());
      src.stop(now + 0.095);
    } catch {
      // ignore
    }
  }

  /**
   * Subtle dry mechanical click when lifting the tonearm off the record.
   */
  public playNeedleLift(): void {
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    try {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.setValueAtTime(1800, now);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.055, now + 0.004);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
      src.connect(hp).connect(gain).connect(ctx.destination);
      src.start(now, Math.random());
      src.stop(now + 0.04);
    } catch {
      // ignore
    }
  }

  /**
   * Arm the real-time scratch synth when the user grabs the vinyl platter.
   */
  public startScratch(): void {
    this.stopScratch();
    const ctx = this.ensureContext();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    try {
      // Filtered vinyl friction noise
      const noiseSrc = ctx.createBufferSource();
      noiseSrc.buffer = this.noiseBuffer;
      noiseSrc.loop = true;

      // Subtle harmonic groove chirp oscillator (gives classic pitched vinyl-rub character)
      const osc = ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(190, now);

      const oscGain = ctx.createGain();
      oscGain.gain.setValueAtTime(0.18, now);

      // Resonant sweeping bandpass filter modulated by angular speed
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(650, now);
      bp.Q.setValueAtTime(3.2, now);

      // Warm output lowpass to keep scratch silky and never harsh
      const warmth = ctx.createBiquadFilter();
      warmth.type = 'lowpass';
      warmth.frequency.setValueAtTime(3400, now);

      const master = ctx.createGain();
      master.gain.setValueAtTime(0.0001, now);

      noiseSrc.connect(bp);
      osc.connect(oscGain).connect(bp);
      bp.connect(warmth).connect(master).connect(ctx.destination);

      noiseSrc.start(now, Math.random());
      osc.start(now);

      this.scratchNoiseSrc = noiseSrc;
      this.scratchOsc = osc;
      this.scratchOscGain = oscGain;
      this.scratchBandpass = bp;
      this.scratchMasterGain = master;
    } catch {
      this.stopScratch();
    }
  }

  /**
   * Modulate scratch pitch, filter cutoff, and gain from live angular speed (deg/sec).
   */
  public updateScratch(velocityDegPerSec: number): void {
    if (!this.ctx || !this.scratchMasterGain || !this.scratchBandpass || !this.scratchOsc) return;
    const now = this.ctx.currentTime;
    const absVel = Math.abs(velocityDegPerSec);
    // Normalize speed: gentle rub (~40 deg/s) -> crisp flick (~380+ deg/s)
    const norm = Math.max(0, Math.min(1, (absVel - 12) / 340));
    const directionBias = velocityDegPerSec >= 0 ? 1.0 : 0.86;

    const targetGain = norm > 0.01 ? 0.025 + norm * 0.17 : 0.0001;
    const targetCutoff = (340 + norm * 2150) * directionBias;
    const targetPitch = (115 + norm * 520) * directionBias;

    try {
      this.scratchMasterGain.gain.setTargetAtTime(targetGain, now, 0.016);
      this.scratchBandpass.frequency.setTargetAtTime(targetCutoff, now, 0.018);
      this.scratchOsc.frequency.setTargetAtTime(targetPitch, now, 0.018);
      if (this.scratchOscGain) {
        this.scratchOscGain.gain.setTargetAtTime(0.08 + norm * 0.22, now, 0.02);
      }
    } catch {
      // ignore
    }

    // Auto-silence smoothly if user pauses finger while still holding the platter
    if (this.scratchIdleTimer !== null) {
      window.clearTimeout(this.scratchIdleTimer);
    }
    this.scratchIdleTimer = window.setTimeout(() => {
      if (this.ctx && this.scratchMasterGain) {
        try {
          this.scratchMasterGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.022);
        } catch {
          // ignore
        }
      }
    }, 55);
  }

  /**
   * Smoothly fade out and release scratch nodes when user releases the vinyl platter.
   */
  public stopScratch(): void {
    if (this.scratchIdleTimer !== null) {
      window.clearTimeout(this.scratchIdleTimer);
      this.scratchIdleTimer = null;
    }
    const ctx = this.ctx;
    const noiseSrc = this.scratchNoiseSrc;
    const osc = this.scratchOsc;
    const master = this.scratchMasterGain;

    this.scratchNoiseSrc = null;
    this.scratchOsc = null;
    this.scratchOscGain = null;
    this.scratchBandpass = null;
    this.scratchMasterGain = null;

    if (!ctx || !master) return;
    const now = ctx.currentTime;
    try {
      master.gain.cancelScheduledValues(now);
      master.gain.setTargetAtTime(0.0001, now, 0.018);
      window.setTimeout(() => {
        try {
          noiseSrc?.stop();
          osc?.stop();
          noiseSrc?.disconnect();
          osc?.disconnect();
          master.disconnect();
        } catch {
          // ignore
        }
      }, 95);
    } catch {
      // ignore
    }
  }
}

export const vinylAudioFoley = new VinylAudioFoley();
