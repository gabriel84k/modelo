// Motor de Audio Ambiental 100% Procedural (Web Audio API — 0 archivos externos, opt-in)

export class AmbientAudioEngine {
  constructor() {
    this.enabled = false;
    this.ctx = null;
    this.masterGain = null;
    this.breezeGain = null;
    this.waterGain = null;
    this.fireGain = null;
    this._initialized = false;
  }

  _ensureInit() {
    if (this._initialized) return true;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return false;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = 0.0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 3-second seamless brown/pink noise buffer
    const sampleRate = ctx.sampleRate;
    const len = sampleRate * 3;
    const noiseBuf = ctx.createBuffer(1, len, sampleRate);
    const data = noiseBuf.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.03 * white) / 1.03;
      data[i] = lastOut * 2.8;
    }

    // Crackle noise buffer (sparse crisp pops for campfire)
    const fireBuf = ctx.createBuffer(1, len, sampleRate);
    const fdata = fireBuf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const r = Math.random();
      fdata[i] = r > 0.9965 ? (Math.random() * 2 - 1) * 0.95 : (Math.random() * 2 - 1) * 0.04;
    }

    // 1. Forest Breeze (soft low-pass brown noise)
    const breezeSrc = ctx.createBufferSource();
    breezeSrc.buffer = noiseBuf;
    breezeSrc.loop = true;
    const breezeFilter = ctx.createBiquadFilter();
    breezeFilter.type = "lowpass";
    breezeFilter.frequency.value = 260;
    const breezeGain = ctx.createGain();
    breezeGain.gain.value = 0.055;
    breezeSrc.connect(breezeFilter).connect(breezeGain).connect(master);
    breezeSrc.start();
    this.breezeGain = breezeGain;

    // 2. River / Lagoon Water Shimmer (band-pass filtered noise)
    const waterSrc = ctx.createBufferSource();
    waterSrc.buffer = noiseBuf;
    waterSrc.loop = true;
    const waterFilter = ctx.createBiquadFilter();
    waterFilter.type = "bandpass";
    waterFilter.frequency.value = 920;
    waterFilter.Q.value = 1.1;
    const waterGain = ctx.createGain();
    waterGain.gain.value = 0.0;
    waterSrc.connect(waterFilter).connect(waterGain).connect(master);
    waterSrc.start();
    this.waterGain = waterGain;

    // 3. Warm Campfire Crackle (band/high-pass crackle buffer)
    const fireSrc = ctx.createBufferSource();
    fireSrc.buffer = fireBuf;
    fireSrc.loop = true;
    const fireFilter = ctx.createBiquadFilter();
    fireFilter.type = "bandpass";
    fireFilter.frequency.value = 1950;
    fireFilter.Q.value = 0.85;
    const fireGain = ctx.createGain();
    fireGain.gain.value = 0.0;
    fireSrc.connect(fireFilter).connect(fireGain).connect(master);
    fireSrc.start();
    this.fireGain = fireGain;

    this._initialized = true;
    return true;
  }

  setEnabled(bool) {
    const next = Boolean(bool);
    if (next) {
      if (!this._ensureInit()) return false;
      if (this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
    }
    this.enabled = next;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(next ? 1.0 : 0.0, this.ctx.currentTime, 0.18);
    }
    return this.enabled;
  }

  toggle() {
    return this.setEnabled(!this.enabled);
  }

  update(px, py, worldW = 1200, worldH = 800, nearCampfire = false) {
    if (!this.enabled || !this.ctx || !this.waterGain || !this.fireGain) return;

    // Distance to River 1 (horizontal), River 2 (vertical), River 3 (SE), and Grand Lagoon
    const r1y = 485 + Math.sin(px * 0.0045) * 42;
    const d1 = Math.abs(py - r1y);

    const r2x = 415 + Math.sin(py * 0.006) * 38;
    const d2 = Math.abs(px - r2x);

    const r3StartX = Math.max(790, worldW * 0.62);
    const rt = Math.max(0, Math.min(1, py / Math.max(1, worldH)));
    const r3x = r3StartX + rt * (worldW - 190 - r3StartX) + Math.sin(py * 0.007) * 32;
    const d3 = Math.abs(px - r3x);

    const glDist = Math.hypot((px - (worldW - 185)) / 1.25, py - (worldH - 140)) - 110;
    const minWaterDist = Math.min(d1, d2, d3, Math.max(0, glDist));

    const waterProximity = Math.max(0, Math.min(1, 1 - (minWaterDist - 22) / 110));
    const targetWaterGain = waterProximity * 0.095;
    const targetFireGain = nearCampfire ? 0.075 : 0.0;

    const now = this.ctx.currentTime;
    this.waterGain.gain.setTargetAtTime(targetWaterGain, now, 0.25);
    this.fireGain.gain.setTargetAtTime(targetFireGain, now, 0.2);
  }

  playChime(kind = "collect") {
    if (!this.enabled || !this.ctx) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    const presets = {
      collect: [587.33, 880.0], // D5 -> A5
      donate: [523.25, 659.25], // C5 -> E5
      build: [440.0, 554.37], // A4 -> C#5
      mission: [523.25, 659.25, 783.99, 1046.5], // C5 major arpeggio
      fireworks: [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98], // Sparkling festive chord
    };
    const notes = presets[kind] || presets.collect;
    const now = this.ctx.currentTime;
    const step = kind === "fireworks" ? 0.055 : 0.075;

    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = kind === "build" ? "triangle" : "sine";
      const t0 = now + idx * step;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.26);
      osc.connect(gain).connect(this.masterGain || this.ctx.destination);
      osc.start(t0);
      osc.stop(t0 + 0.28);
    });
  }

  playLuteMelody() {
    if (!this._ensureInit() || !this.ctx) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    // 3 charming 5-note pentatonic folk lute/harp arpeggios
    const motifs = [
      [293.66, 369.99, 440.0, 587.33, 493.88], // D major pentatonic
      [392.0, 440.0, 493.88, 587.33, 659.25], // G major pentatonic
      [329.63, 392.0, 440.0, 523.25, 587.33], // A minor folk
    ];
    const notes = motifs[Math.floor(Math.random() * motifs.length)];
    const now = this.ctx.currentTime;

    const filter = this.ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 1850;
    filter.connect(this.ctx.destination);

    notes.forEach((freq, idx) => {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = "triangle";
      const t0 = now + idx * 0.135;
      osc.frequency.setValueAtTime(freq, t0);
      gain.gain.setValueAtTime(0.0001, t0);
      gain.gain.exponentialRampToValueAtTime(0.14, t0 + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.44);
      osc.connect(gain).connect(filter);
      osc.start(t0);
      osc.stop(t0 + 0.46);
    });
  }
}
