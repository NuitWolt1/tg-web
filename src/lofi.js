const WORKLET = `
class Crush extends AudioWorkletProcessor {
  constructor(o) {
    super();
    const p = o.processorOptions;
    this.hold = p.hold;
    this.step = 2 / Math.pow(2, p.bits);
    this.noise = p.noise;
    this.n = 0;
    this.v = 0;
  }
  process(inputs, outputs) {
    const i = inputs[0][0], out = outputs[0];
    if (!i) return true;
    for (let k = 0; k < i.length; k++) {
      if (this.n++ % this.hold === 0) this.v = i[k];
      const y = Math.round(this.v / this.step) * this.step + (Math.random() * 2 - 1) * this.noise;
      for (let c = 0; c < out.length; c++) out[c][k] = y;
    }
    return true;
  }
}
registerProcessor('crush', Crush);
`;

export const qualityScore = (res) => Math.min(1, Math.max(0, Math.log2(res / 144) / Math.log2(1080 / 144)));

export const lofiLabel = (q) => (q >= 0.99 ? '' : q >= 0.7 ? 'слегка сжатый' : q >= 0.55 ? 'как по городскому телефону' : q >= 0.3 ? 'как на старом телефоне' : 'как на кнопочном телефоне');

const filter = (ctx, type, f) => {
  const n = ctx.createBiquadFilter();
  n.type = type; n.frequency.value = f;
  return n;
};

const curve = (k) => {
  const c = new Float32Array(1024);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh(k * ((i * 2) / (c.length - 1) - 1)) / Math.tanh(k);
  return c;
};

export async function buildLofi(stream, q) {
  if (q >= 0.99) return null;
  const bad = 1 - q;
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  const ctx = new Ctx();
  try { await ctx.resume(); } catch {}
  if (ctx.state !== 'running') { ctx.close().catch(() => {}); return null; }
  const src = ctx.createMediaStreamSource(stream);
  const hp = filter(ctx, 'highpass', 80 + bad * 420);
  const lp = 20000 * Math.pow(0.13, bad);
  const lp1 = filter(ctx, 'lowpass', lp), lp2 = filter(ctx, 'lowpass', lp);
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve(1 + bad * 4);
  const gain = ctx.createGain();
  gain.gain.value = 1 + bad * 0.3;
  const dest = ctx.createMediaStreamDestination();
  src.connect(hp); hp.connect(lp1); lp1.connect(lp2);
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    await ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const crush = new AudioWorkletNode(ctx, 'crush', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], processorOptions: { hold: 1 + Math.round(bad * 7), bits: 16 - Math.round(bad * 10), noise: bad * 0.01 } });
    lp2.connect(crush); crush.connect(shaper);
  } catch { lp2.connect(shaper); }
  shaper.connect(gain); gain.connect(dest);
  return { ctx, track: dest.stream.getAudioTracks()[0] };
}
