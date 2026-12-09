export const qualityScore = (res) => Math.min(1, Math.max(-0.5, Math.log2(res / 144) / Math.log2(1080 / 144)));

export const lofiLabel = (q) => (q >= 0.99 ? '' : q < 0 ? 'ужасный' : q >= 0.7 ? 'чуть хуже обычного' : q >= 0.55 ? 'заметно хуже' : q >= 0.3 ? 'плохой' : 'очень плохой');

export const audioBitrate = (q) => Math.max(6000, Math.round(12000 * Math.pow(64000 / 12000, q)));

const filter = (ctx, type, f, extra = {}) => {
  const n = ctx.createBiquadFilter();
  n.type = type; n.frequency.value = f;
  Object.entries(extra).forEach(([k, v]) => { n[k].value = v; });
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
  const lp = 20000 * Math.pow(0.15, bad);
  const src = ctx.createMediaStreamSource(stream);
  const hp = filter(ctx, 'highpass', 80 + bad * 320);
  const lp1 = filter(ctx, 'lowpass', lp), lp2 = filter(ctx, 'lowpass', lp);
  const mid = filter(ctx, 'peaking', 1800, { Q: 0.9, gain: bad * 5 });
  const shaper = ctx.createWaveShaper();
  shaper.curve = curve(1 + bad * 1.5);
  const gain = ctx.createGain();
  gain.gain.value = 1 + bad * 0.25;
  const dest = ctx.createMediaStreamDestination();
  const bus = ctx.createGain();
  src.connect(hp); hp.connect(lp1); lp1.connect(lp2); lp2.connect(mid); mid.connect(shaper); shaper.connect(gain); gain.connect(bus); bus.connect(dest);
  const buf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  noise.buffer = buf; noise.loop = true;
  const nf = filter(ctx, 'lowpass', lp), ng = ctx.createGain();
  ng.gain.value = bad * 0.01;
  noise.connect(nf); nf.connect(ng); ng.connect(bus);
  noise.start();
  return { ctx, track: dest.stream.getAudioTracks()[0], bus, dest };
}
