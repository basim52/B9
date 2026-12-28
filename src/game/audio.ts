import type { WeatherType } from './types';

/**
 * Procedural Web Audio API Stadium Soundscape & Football SFX Engine.
 * Zero external audio files — generates authentic crowd ambience, stadium drums/chants,
 * goal roars, crowd gasps/boos, referee pea-whistles, ball kicks, post clangs, and net swishes.
 */
export class StadiumAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private crowdGain: GainNode | null = null;
  private crowdMidFilter: BiquadFilterNode | null = null;
  private crowdHighFilter: BiquadFilterNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private crowdSource: AudioBufferSourceNode | null = null;
  private rainGain: GainNode | null = null;
  private rainFilter: BiquadFilterNode | null = null;
  private rainSource: AudioBufferSourceNode | null = null;
  private drumTimer: number | null = null;
  private drumStep = 0;

  private muted = false;
  private volume = 0.72;
  private excitement = 0.2;
  private isLiveMatch = false;
  private isRaining = false;
  private weather: WeatherType = 'clear';
  private initialized = false;

  public unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.setupGraph();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  private setupGraph(): void {
    if (!this.ctx || this.initialized) return;
    this.initialized = true;

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = this.muted ? 0 : this.volume;
    this.masterGain.connect(this.ctx.destination);

    // Create 4 seconds of rich pink-ish noise for realistic stadium crowd bed
    const sampleRate = this.ctx.sampleRate;
    const length = sampleRate * 4;
    const buffer = this.ctx.createBuffer(2, length, sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buffer.getChannelData(ch);
      let b0 = 0,
        b1 = 0,
        b2 = 0,
        b3 = 0,
        b4 = 0,
        b5 = 0,
        b6 = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        b0 = 0.99886 * b0 + white * 0.0555179;
        b1 = 0.99332 * b1 + white * 0.0750759;
        b2 = 0.96900 * b2 + white * 0.1538520;
        b3 = 0.86650 * b3 + white * 0.3104856;
        b4 = 0.55000 * b4 + white * 0.5329522;
        b5 = -0.7616 * b5 - white * 0.0168980;
        data[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.08;
        b6 = white * 0.115926;
      }
      // Smooth loop crossfade on last 2048 samples
      const fade = 2048;
      for (let i = 0; i < fade; i++) {
        const t = i / fade;
        data[length - fade + i] = data[length - fade + i] * (1 - t) + data[i] * t;
      }
    }
    this.noiseBuffer = buffer;

    // Continuous crowd ambience chain
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const midFilter = this.ctx.createBiquadFilter();
    midFilter.type = 'bandpass';
    midFilter.frequency.value = 460;
    midFilter.Q.value = 0.85;

    const highFilter = this.ctx.createBiquadFilter();
    highFilter.type = 'bandpass';
    highFilter.frequency.value = 1180;
    highFilter.Q.value = 1.1;

    const crowdGain = this.ctx.createGain();
    crowdGain.gain.value = 0.24;

    // Slow breathing LFO so stadium murmur feels alive
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.18;
    lfoGain.gain.value = 0.04;
    lfo.connect(lfoGain);
    lfoGain.connect(crowdGain.gain);
    lfo.start();

    source.connect(midFilter);
    source.connect(highFilter);
    midFilter.connect(crowdGain);
    highFilter.connect(crowdGain);
    crowdGain.connect(this.masterGain);
    source.start();

    this.crowdSource = source;
    this.crowdMidFilter = midFilter;
    this.crowdHighFilter = highFilter;
    this.crowdGain = crowdGain;

    // Continuous filtered rain layer (silent unless weather === 'rain')
    const rainSource = this.ctx.createBufferSource();
    rainSource.buffer = this.noiseBuffer;
    rainSource.loop = true;
    const rainHp = this.ctx.createBiquadFilter();
    rainHp.type = 'bandpass';
    rainHp.frequency.value = 2600;
    rainHp.Q.value = 0.55;
    const rainGain = this.ctx.createGain();
    rainGain.gain.value = this.weatherAmbienceGain();
    rainSource.connect(rainHp);
    rainHp.connect(rainGain);
    this.rainFilter = rainHp;
    rainGain.connect(this.masterGain);
    rainSource.start();
    this.rainSource = rainSource;
    this.rainGain = rainGain;

    this.startStadiumDrums();
  }

  private startStadiumDrums(): void {
    if (this.drumTimer !== null) window.clearInterval(this.drumTimer);
    // Authentic ultras rhythmic stadium drum & chant pattern (105 BPM eighth notes)
    this.drumTimer = window.setInterval(() => {
      if (!this.ctx || !this.masterGain || this.muted || !this.isLiveMatch) return;
      if (this.ctx.state !== 'running') return;

      // 1 = bass drum, 2 = crowd clap/chant pulse; high excitement fills gaps
      const pattern =
        this.excitement > 0.65 ? [1, 2, 1, 2, 2, 1, 2, 2] : [1, 0, 1, 0, 2, 0, 1, 2];
      const hit = pattern[this.drumStep % pattern.length];
      this.drumStep++;

      // Play drums periodically in waves (16 beats on, 16 beats rest unless excitement high)
      const inWave = this.drumStep % 48 < 30 || this.excitement > 0.45;
      if (!inWave) return;

      const intensity = 0.2 + this.excitement * 0.38;
      if (hit === 1) {
        this.triggerStadiumDrum(intensity);
      } else if (hit === 2) {
        this.triggerCrowdClap(intensity * 0.75);
      }

      // Melodic low stadium chant swell on beat 0
      if (this.drumStep % 16 === 1 && Math.random() < 0.65 + this.excitement * 0.3) {
        this.triggerChantSwell(0.12 + this.excitement * 0.17);
      }
    }, 280);
  }

  private triggerStadiumDrum(gainAmt: number): void {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.16);
    g.gain.setValueAtTime(gainAmt * 0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  private triggerCrowdClap(gainAmt: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1400;
    filter.Q.value = 1.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainAmt * 0.35, now + 0.015);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 0.14);
  }

  private triggerChantSwell(gainAmt: number): void {
    if (!this.ctx || !this.masterGain || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 4.2;
    const notes = [290, 340, 390, 340];
    const baseFreq = notes[Math.floor(Math.random() * notes.length)];
    formant.frequency.setValueAtTime(baseFreq, now);
    formant.frequency.linearRampToValueAtTime(baseFreq * 1.15, now + 0.45);
    formant.frequency.linearRampToValueAtTime(baseFreq * 0.96, now + 1.05);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(gainAmt, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.15);

    src.connect(formant);
    formant.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 2, 1.2);
  }

  public setLiveMatch(live: boolean): void {
    this.isLiveMatch = live;
    this.setCrowdExcitement(live ? 0.28 : 0.12);
  }

  public setRaining(raining: boolean): void {
    this.setWeather(raining ? 'rain' : 'clear');
  }

  private weatherAmbienceGain(): number {
    // Rain hisses, snow whispers, fog muffles the bowl to a soft murmur.
    return this.weather === 'rain'
      ? 0.24
      : this.weather === 'snow'
        ? 0.07
        : this.weather === 'fog'
          ? 0.045
          : 0.0;
  }

  public setWeather(weather: WeatherType): void {
    this.weather = weather;
    this.isRaining = weather === 'rain';
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(
        this.weatherAmbienceGain(),
        this.ctx.currentTime,
        0.4,
      );
    }
    if (this.rainFilter && this.ctx) {
      const freq = weather === 'fog' ? 750 : weather === 'snow' ? 3400 : 2600;
      this.rainFilter.frequency.setTargetAtTime(freq, this.ctx.currentTime, 0.4);
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public setCrowdExcitement(level: number): void {
    this.excitement = Math.max(0, Math.min(1, level));
    if (!this.ctx || !this.crowdGain || !this.crowdMidFilter || !this.crowdHighFilter) return;
    const now = this.ctx.currentTime;
    const targetGain = this.isLiveMatch ? 0.25 + this.excitement * 0.58 : 0.11;
    this.crowdGain.gain.setTargetAtTime(targetGain, now, 0.22);
    this.crowdMidFilter.frequency.setTargetAtTime(410 + this.excitement * 480, now, 0.25);
    this.crowdHighFilter.frequency.setTargetAtTime(1000 + this.excitement * 1300, now, 0.25);
  }

  public playGoalRoar(isHomeGoal: boolean): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;

    // 1. Massive crowd eruption
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(1750, now + 0.35);
    filter.frequency.exponentialRampToValueAtTime(920, now + 3.4);
    filter.Q.value = 0.7;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(isHomeGoal ? 1.35 : 0.85, now + 0.14);
    g.gain.setValueAtTime(isHomeGoal ? 1.1 : 0.65, now + 1.8);
    g.gain.exponentialRampToValueAtTime(0.001, now + 4.2);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 4.3);

    // 2. Celebratory stadium horn fanfare for home goals
    if (isHomeGoal) {
      const chord = [261.63, 329.63, 392.0, 523.25];
      chord.forEach((freq, idx) => {
        if (!this.ctx || !this.masterGain) return;
        const osc = this.ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, now + idx * 0.04);

        const lp = this.ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 1100;

        const hg = this.ctx.createGain();
        hg.gain.setValueAtTime(0.001, now + idx * 0.04);
        hg.gain.linearRampToValueAtTime(0.055, now + idx * 0.04 + 0.1);
        hg.gain.exponentialRampToValueAtTime(0.001, now + 1.55);

        osc.connect(lp);
        lp.connect(hg);
        hg.connect(this.masterGain);
        osc.start(now + idx * 0.04);
        osc.stop(now + 1.6);
      });
    }
  }

  /** Rising roar as a dangerous attack builds — excitement 0..1 scales it. */
  public playCrowdSurge(excitement = 0.7): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const level = Math.max(0.3, Math.min(1, excitement));
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(1250, now + 0.55);
    filter.frequency.exponentialRampToValueAtTime(760, now + 1.7);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.34 + level * 0.42, now + 0.5);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.8);
    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 1.85);
    // Drums answer the surge
    this.triggerStadiumDrum(0.5);
    window.setTimeout(() => this.triggerCrowdClap(0.4), 180);
  }

  public playCrowdGasp(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const formant = this.ctx.createBiquadFilter();
    formant.type = 'bandpass';
    formant.Q.value = 2.8;
    formant.frequency.setValueAtTime(760, now);
    formant.frequency.exponentialRampToValueAtTime(340, now + 1.05);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.68, now + 0.14);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.2);

    src.connect(formant);
    formant.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 1.25);
  }

  public playCrowdBoo(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(310, now);
    filter.frequency.linearRampToValueAtTime(240, now + 1.1);
    filter.Q.value = 3.2;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.58, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.35);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random() * 1.5, 1.4);
  }

  public playApplause(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1600;
    filter.Q.value = 0.9;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.42, now + 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, now + 1.45);

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random(), 1.5);
  }

  public playWhistle(kind: 'short' | 'long' | 'foul' | 'fulltime' = 'short'): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;

    const blast = (offset: number, duration: number, pitch = 2840) => {
      if (!this.ctx || !this.masterGain) return;
      const start = this.ctx.currentTime + offset;
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      osc1.type = 'sine';
      osc2.type = 'triangle';
      osc1.frequency.setValueAtTime(pitch, start);
      osc2.frequency.setValueAtTime(pitch * 1.062, start);

      // Authentic pea-whistle 36Hz flutter
      const mod = this.ctx.createOscillator();
      const modGain = this.ctx.createGain();
      mod.frequency.value = 36;
      modGain.gain.value = 115;
      mod.connect(modGain);
      modGain.connect(osc1.frequency);

      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, start);
      g.gain.linearRampToValueAtTime(0.18, start + 0.025);
      g.gain.setValueAtTime(0.16, start + Math.max(0.03, duration - 0.04));
      g.gain.exponentialRampToValueAtTime(0.001, start + duration);

      osc1.connect(g);
      osc2.connect(g);
      g.connect(this.masterGain);

      osc1.start(start);
      osc2.start(start);
      mod.start(start);
      osc1.stop(start + duration + 0.02);
      osc2.stop(start + duration + 0.02);
      mod.stop(start + duration + 0.02);
    };

    if (kind === 'short') {
      blast(0, 0.24, 2860);
    } else if (kind === 'long') {
      blast(0, 0.56, 2790);
    } else if (kind === 'foul') {
      blast(0, 0.48, 2940);
    } else {
      // Iconic full-time / half-time triple whistle
      blast(0, 0.22, 2860);
      blast(0.32, 0.22, 2860);
      blast(0.66, 0.72, 2810);
    }
  }

  public playKick(power = 0.6): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const p = Math.max(0.25, Math.min(1, power));

    // Leather ball thump
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(165 + p * 60, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.11);

    g.gain.setValueAtTime(0.32 * p, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.14);

    // Subtle boot contact snap
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 900;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.16 * p, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
      n.connect(hp);
      hp.connect(ng);
      ng.connect(this.masterGain);
      n.start(now, Math.random(), 0.06);
    }
  }

  public playPostHit(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    [420, 895, 1340].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.16 / (i + 1), now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.45);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now);
      osc.stop(now + 0.48);
    });
  }

  public playNetSwish(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2100;
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random(), 0.3);
  }

  public playSkillWhoosh(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || !this.noiseBuffer || this.muted) return;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(520, now);
    bp.frequency.exponentialRampToValueAtTime(1950, now + 0.18);
    bp.frequency.exponentialRampToValueAtTime(640, now + 0.36);
    bp.Q.value = 2.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.01, now);
    g.gain.linearRampToValueAtTime(0.28, now + 0.12);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    src.connect(bp);
    bp.connect(g);
    g.connect(this.masterGain);
    src.start(now, Math.random(), 0.4);
  }

  public dispose(): void {
    if (this.drumTimer !== null) {
      window.clearInterval(this.drumTimer);
      this.drumTimer = null;
    }
    try {
      this.crowdSource?.stop();
      this.rainSource?.stop();
      this.ctx?.close();
    } catch {
      // Ignore audio cleanup errors
    }
    this.ctx = null;
    this.initialized = false;
  }
}
