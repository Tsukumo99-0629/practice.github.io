// 音：ポータルの火花のパチパチ音／唸り、開閉の風切り音、動画音声の距離減衰
export class AudioEngine {
  init() {
    if (this.ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = (this.ctx = new AC());
    this.master = ctx.createGain();
    this.master.gain.value = 0.9;
    this.master.connect(ctx.destination);

    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

    // パチパチ（帯域ノイズを細かく変調）
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 2600;
    bp.Q.value = 0.6;
    this.crackle = ctx.createGain();
    this.crackle.gain.value = 0;
    src.connect(bp).connect(this.crackle).connect(this.master);
    src.start();
    // 低い唸り
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = 62;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 260;
    this.hum = ctx.createGain();
    this.hum.gain.value = 0;
    osc.connect(lp).connect(this.hum).connect(this.master);
    osc.start();
  }

  resume() {
    this.ctx?.state === 'suspended' && this.ctx.resume();
  }

  attachVideo(video) {
    if (!this.ctx || this.videoGain) return;
    try {
      const s = this.ctx.createMediaElementSource(video);
      this.videoGain = this.ctx.createGain();
      this.videoPan = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      s.connect(this.videoGain);
      if (this.videoPan) this.videoGain.connect(this.videoPan).connect(this.master);
      else this.videoGain.connect(this.master);
    } catch (e) {
      console.warn('動画音声の WebAudio 接続に失敗（通常再生にフォールバック）', e);
    }
  }

  whoosh(strength = 1) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(180, t);
    bp.frequency.exponentialRampToValueAtTime(2400, t + 0.5);
    bp.frequency.exponentialRampToValueAtTime(300, t + 1.2);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.7 * strength, t + 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.3);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 1.4);
  }

  /** level: ポータルの音量(0-1), video: {gain, pan} */
  update(level, video) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const burst = Math.random() < 0.35 ? Math.random() : Math.random() * 0.25;
    this.crackle.gain.setTargetAtTime(level * 0.35 * burst, t, 0.008);
    this.hum.gain.setTargetAtTime(level * 0.05, t, 0.1);
    if (this.videoGain && video) {
      this.videoGain.gain.setTargetAtTime(video.gain, t, 0.08);
      if (this.videoPan) this.videoPan.pan.setTargetAtTime(video.pan || 0, t, 0.08);
    }
  }
}
