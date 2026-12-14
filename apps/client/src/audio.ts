import { settings, onSettings } from './settings.ts';

/** Minimal WebAudio sound manager: lazily decoded buffers, positional falloff, crossfaded music. */
class AudioManager {
  ctx?: AudioContext;
  private master?: GainNode;
  private sfxBus?: GainNode;
  private musicBus?: GainNode;
  private buffers = new Map<string, Promise<AudioBuffer | null>>();
  private music?: { id: string; src: AudioBufferSourceNode; gain: GainNode };
  private last = new Map<string, number>();
  listener = { x: 0, z: 0 };

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    this.ctx = new AudioContext();
    this.master = this.ctx.createGain();
    this.sfxBus = this.ctx.createGain();
    this.musicBus = this.ctx.createGain();
    this.sfxBus.connect(this.master);
    this.musicBus.connect(this.master);
    this.master.connect(this.ctx.destination);
    this.applyVolumes();
    onSettings(() => this.applyVolumes());
  }

  private applyVolumes() {
    if (!this.master) return;
    this.master.gain.value = settings.master;
    this.sfxBus!.gain.value = settings.sfx;
    this.musicBus!.gain.value = settings.music;
  }

  private load(id: string) {
    let p = this.buffers.get(id);
    if (!p) {
      p = fetch(`/audio/${id}.mp3`).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject())).then((b) => this.ctx!.decodeAudioData(b)).catch(() => null);
      this.buffers.set(id, p);
    }
    return p;
  }

  preload(ids: string[]) { if (this.ctx) ids.forEach((i) => this.load(i)); }

  async play(id: string | undefined, opts: { volume?: number; x?: number; z?: number; rate?: number; throttle?: number } = {}) {
    if (!id || !this.ctx) return;
    const now = performance.now();
    if (now - (this.last.get(id) ?? 0) < (opts.throttle ?? 40)) return;
    this.last.set(id, now);
    let vol = opts.volume ?? 1;
    if (opts.x !== undefined && opts.z !== undefined) {
      const d = Math.hypot(opts.x - this.listener.x, opts.z - this.listener.z);
      vol *= Math.max(0, 1 - Math.max(0, d - 8) / 40);
      if (vol < 0.03) return;
    }
    const buf = await this.load(id);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = (opts.rate ?? 1) * (0.94 + Math.random() * 0.12);
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g).connect(this.sfxBus!);
    src.start();
  }

  async playMusic(id: string) {
    if (!this.ctx || this.music?.id === id) return;
    const buf = await this.load(`music_${id}`);
    if (!buf || !this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.music) {
      const old = this.music;
      old.gain.gain.setTargetAtTime(0, t, 0.6);
      setTimeout(() => old.src.stop(), 3000);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(1, t, 0.8);
    src.connect(gain).connect(this.musicBus!);
    src.start();
    this.music = { id, src, gain };
  }
}

export const audio = new AudioManager();
