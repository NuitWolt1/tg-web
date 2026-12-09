export const GLITCH_MS = 1000;

const mk = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const rnd = (a, b) => a + Math.random() * (b - a);
const rint = (a, b) => Math.floor(rnd(a, b + 1));

/* ───────── видео ─────────
   Пока глитча нет, храним последние кадры (кольцо). Когда он включён, крутим
   петлю из 2–4 последних кадров и портим картинку: волны, разрывы строк,
   вертикальный скролл, RGB-сдвиг, шум, блоки, scanlines, вспышки. */
export function createGlitch(R) {
  const N = 5;
  const ring = Array.from({ length: N }, () => mk(R, R));
  const ringG = ring.map((c) => c.getContext('2d'));
  const tmp = mk(R, R), tg = tmp.getContext('2d');
  const snap = mk(R, R), sg = snap.getContext('2d');
  const live = mk(R, R), lg = live.getContext('2d');
  const trail = mk(R, R), trg = trail.getContext('2d');
  const heavy = R <= 720;

  const tiles = [0, 1, 2].map(() => {
    const c = mk(96, 96), x = c.getContext('2d'), id = x.createImageData(96, 96);
    for (let i = 0; i < id.data.length; i += 4) { const v = (Math.random() * 255) | 0; id.data[i] = id.data[i + 1] = id.data[i + 2] = v; id.data[i + 3] = 255; }
    x.putImageData(id, 0, 0);
    return c;
  });
  const k = Math.max(1, Math.round(R / 180));
  const scan = mk(1, k * 2), sc = scan.getContext('2d');
  sc.fillStyle = 'rgba(0,0,0,.34)'; sc.fillRect(0, k, 1, k);

  let head = 0, count = 0, lastPush = 0;
  let on = false, t0 = 0, trailReady = false;
  const seg = { until: 0, L: 3 };
  const stp = { until: 0, i: 0, live: false, roll: 0, flash: null, tint: null };

  const back = (n) => ring[(head - n + N * 4) % N];

  function render(cv, g, p, now) {
    const e = p < 0.82 ? 1 : Math.max(0, 1 - (p - 0.82) / 0.18);

    lg.drawImage(cv, 0, 0);

    if (now >= seg.until) { seg.until = now + rnd(180, 330); seg.L = rint(2, Math.max(2, Math.min(4, count))); }
    if (now >= stp.until) {
      stp.until = now + rnd(35, 95); stp.i++;
      stp.live = count === 0 || Math.random() < 0.07 + (1 - e) * 0.75;
      stp.roll = Math.random() < 0.38 * e ? rnd(-0.5, 0.5) * R : 0;
      const r = Math.random();
      stp.flash = r < 0.16 * e ? 'rgba(255,255,255,.32)' : r < 0.26 * e ? 'rgba(0,0,0,.45)' : null;
      const q = Math.random();
      stp.tint = q < 0.2 * e ? 'rgba(255,0,90,.18)' : q < 0.36 * e ? 'rgba(0,255,210,.16)' : null;
    }

    const src = stp.live ? live : back(Math.min(count, seg.L - (stp.i % seg.L)));

    // вертикальный скролл (потеря кадровой синхронизации)
    tg.globalCompositeOperation = 'source-over';
    const roll = stp.roll ? stp.roll + rnd(-4, 4) : 0;
    if (roll) {
      tg.drawImage(src, 0, roll);
      tg.drawImage(src, 0, roll > 0 ? roll - R : roll + R);
      tg.fillStyle = '#000';
      tg.fillRect(0, ((roll % R) + R) % R, R, Math.max(2, R * 0.025));
    } else tg.drawImage(src, 0, 0);

    // «плывёт»: волна по строкам + разрывы + пульсация масштаба
    const h = Math.max(2, Math.round(R / 48));
    const phase = now * 0.012, amp = R * 0.03 * e, fr = rnd(1.8, 3.2) * Math.PI * 2;
    const tears = Array.from({ length: rint(1, 3) }, () => ({ y: rnd(0, R), h: rnd(0.03, 0.18) * R, o: rnd(-0.2, 0.2) * R * e }));
    const zoom = 1 + 0.035 * e * Math.sin(now * 0.025);
    g.fillStyle = '#000'; g.fillRect(0, 0, R, R);
    g.save();
    g.translate(R / 2, R / 2); g.scale(zoom, zoom); g.translate(-R / 2, -R / 2);
    for (let y = 0; y < R; y += h) {
      let dx = Math.sin((y / R) * fr + phase) * amp;
      if (Math.random() < 0.08) dx += rnd(-1, 1) * R * 0.04 * e;
      for (const t of tears) if (y >= t.y && y < t.y + t.h) dx += t.o;
      dx = ((dx % R) + R) % R;
      g.drawImage(tmp, 0, y, R, h, dx, y, R, h);
      g.drawImage(tmp, 0, y, R, h, dx - R, y, R, h);
    }
    g.restore();

    // шлейф «плывёт»
    if (heavy && trailReady) {
      g.globalAlpha = 0.32 * e;
      g.drawImage(trail, Math.sin(now * 0.02) * R * 0.012, -R * 0.01 * e);
      g.globalAlpha = 1;
    }

    // RGB-сдвиг: красный канал отдельно от остальных
    const d = R * 0.014 * e * rnd(0.5, 1.4);
    if (d > 0.5) {
      tg.globalCompositeOperation = 'copy'; tg.drawImage(cv, 0, 0);
      tg.globalCompositeOperation = 'multiply'; tg.fillStyle = '#f00'; tg.fillRect(0, 0, R, R);
      tg.globalCompositeOperation = 'source-over';
      g.globalCompositeOperation = 'multiply'; g.fillStyle = '#0ff'; g.fillRect(0, 0, R, R);
      g.globalCompositeOperation = 'lighter';
      g.drawImage(tmp, d * (Math.random() < 0.5 ? 1 : -1), rnd(-1, 1) * d * 0.3);
      g.globalCompositeOperation = 'source-over';
    }

    // блоки-артефакты (как битый цифровой сигнал)
    if (e > 0.25) {
      sg.drawImage(cv, 0, 0);
      for (let i = rint(1, 4); i > 0; i--) {
        const w = rnd(0.1, 0.4) * R, bh = rnd(0.03, 0.14) * R, sx = rnd(0, R - w), sy = rnd(0, R - bh);
        g.drawImage(snap, sx, sy, w, bh, Math.max(0, Math.min(R - w, sx + rnd(-0.25, 0.25) * R)), sy + rnd(-0.05, 0.05) * R, w, bh);
      }
      if (Math.random() < 0.22) {
        g.fillStyle = Math.random() < 0.5 ? '#16ff6e' : '#ff2bd6'; g.globalAlpha = 0.5;
        g.fillRect(rnd(0, R * 0.7), rnd(0, R), rnd(0.1, 0.3) * R, rnd(0.01, 0.04) * R); g.globalAlpha = 1;
      }
    }

    if (stp.tint) { g.globalCompositeOperation = 'screen'; g.fillStyle = stp.tint; g.fillRect(0, 0, R, R); g.globalCompositeOperation = 'source-over'; }

    // снег + полосы помех
    g.imageSmoothingEnabled = false;
    if (heavy) {
      g.globalAlpha = rnd(0.1, 0.3) * e; g.globalCompositeOperation = 'screen';
      g.drawImage(tiles[rint(0, 2)], 0, 0, R, R);
      g.globalCompositeOperation = 'source-over';
    }
    for (let i = rint(1, 3); i > 0; i--) {
      g.globalAlpha = rnd(0.4, 0.9) * e;
      g.drawImage(tiles[rint(0, 2)], 0, rnd(0, R), R, rnd(0.01, 0.08) * R);
    }
    g.globalAlpha = 1; g.imageSmoothingEnabled = true;

    // scanlines (бегут вверх-вниз)
    g.save(); g.translate(0, (now * 0.06) % (k * 2));
    g.fillStyle = g.createPattern(scan, 'repeat'); g.fillRect(0, -k * 2, R, R + k * 4);
    g.restore();

    if (Math.random() < 0.3 * e) { g.fillStyle = 'rgba(255,255,255,.55)'; g.fillRect(0, rnd(0, R), R, Math.max(1, R * 0.004)); }
    if (stp.flash) { g.fillStyle = stp.flash; g.fillRect(0, 0, R, R); }

    if (heavy) { trg.drawImage(cv, 0, 0); trailReady = true; }
  }

  return {
    get active() { return on; },
    start() { on = true; t0 = performance.now(); seg.until = 0; stp.until = 0; stp.i = 0; trailReady = false; },
    // вызывается каждый кадр после того, как на cv нарисована живая картинка
    frame(cv, g) {
      const now = performance.now();
      if (!on) {
        if (now - lastPush >= 33) { lastPush = now; ringG[head].drawImage(cv, 0, 0); head = (head + 1) % N; count = Math.min(N, count + 1); }
        return false;
      }
      const t = now - t0;
      if (t >= GLITCH_MS) { on = false; return false; }
      render(cv, g, t / GLITCH_MS, now);
      return true;
    },
  };
}

/* ───────── звук ─────────
   Worklet: пишет последние 0.5 с в кольцо; при глитче зацикливает короткие
   куски (35–130 мс) много раз, с «плаванием» тона, битcраш, шумом, провалами
   и короткими проблесками живого звука. */
const WORKLET = `
class GlitchProc extends AudioWorkletProcessor {
  constructor() {
    super();
    this.n = Math.floor(sampleRate * 0.5);
    this.buf = new Float32Array(this.n);
    this.w = 0; this.on = false; this.t = 0; this.dur = 0; this.fw = 0;
    this.segLeft = 0; this.kind = 0; this.start = 0; this.len = 1; this.pos = 0;
    this.rate = 1; this.crush = 1; this.hold = 0; this.holdN = 0; this.noise = 0; this.wf = 4;
    this.port.onmessage = (e) => {
      if (e.data.on) { this.on = true; this.t = 0; this.dur = Math.floor(e.data.dur / 1000 * sampleRate); this.segLeft = 0; this.fw = this.w; }
      else this.on = false;
    };
  }
  seg() {
    const p = this.t / this.dur, r = Math.random();
    const liveP = p > 0.82 ? 0.55 : 0.07;
    if (r < liveP) { this.kind = 1; this.segLeft = Math.floor(sampleRate * (0.02 + Math.random() * 0.05)); return; }
    if (r < liveP + 0.1) { this.kind = 3; this.segLeft = Math.floor(sampleRate * (0.015 + Math.random() * 0.03)); return; }
    this.kind = 0;
    this.len = Math.floor(sampleRate * (0.035 + Math.random() * 0.095));
    this.start = (this.fw - this.len + this.n * 2) % this.n;
    this.pos = 0;
    this.rate = [1, 1, 1, 0.7, 1.3, 0.5][Math.floor(Math.random() * 6)];
    this.crush = [1, 1, 3, 6, 10][Math.floor(Math.random() * 5)];
    this.noise = [0, 0, 0.06, 0.2][Math.floor(Math.random() * 4)];
    this.wf = 2 + Math.random() * 8;
    this.segLeft = Math.floor(sampleRate * (0.09 + Math.random() * 0.17));
  }
  process(inputs, outputs) {
    const inp = inputs[0] && inputs[0][0], out = outputs[0], o = out[0];
    for (let i = 0; i < o.length; i++) {
      const x = inp ? inp[i] : 0;
      if (!this.on) { this.buf[this.w] = x; this.w = (this.w + 1) % this.n; o[i] = x; continue; }
      if (this.t >= this.dur) { this.on = false; o[i] = x; continue; }
      if (this.segLeft <= 0) this.seg();
      this.segLeft--; this.t++;
      let y;
      if (this.kind === 1) y = x;
      else if (this.kind === 3) y = 0;
      else {
        this.pos += this.rate * (1 + 0.25 * Math.sin(this.t / sampleRate * 6.2832 * this.wf));
        while (this.pos >= this.len) this.pos -= this.len;
        const fi = this.pos | 0, fr = this.pos - fi;
        const a = this.buf[(this.start + fi) % this.n], b = this.buf[(this.start + fi + 1) % this.n];
        y = a + (b - a) * fr;
        if (this.crush > 1) { if (this.holdN <= 0) { this.hold = y; this.holdN = this.crush; } this.holdN--; y = this.hold; }
        if (this.noise) y += (Math.random() * 2 - 1) * this.noise;
      }
      o[i] = Math.max(-1, Math.min(1, y * 0.95));
    }
    for (let c = 1; c < out.length; c++) out[c].set(o);
    return true;
  }
}
registerProcessor('glitch-proc', GlitchProc);
`;

const AC = () => window.AudioContext || window.webkitAudioContext;

// аудио-цепочка без lo-fi: микрофон → destination
export async function buildPlain(stream) {
  const Ctx = AC();
  if (!Ctx) return null;
  const ctx = new Ctx();
  try { await ctx.resume(); } catch {}
  if (ctx.state !== 'running') { ctx.close().catch(() => {}); return null; }
  const src = ctx.createMediaStreamSource(stream), dest = ctx.createMediaStreamDestination();
  src.connect(dest);
  return { ctx, track: dest.stream.getAudioTracks()[0], bus: src, dest };
}

// вставляет глитч-узел между bus и dest; null, если worklet недоступен
export async function attachGlitchAudio(ctx, bus, dest) {
  try {
    if (!ctx.audioWorklet) return null;
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'application/javascript' }));
    try { await ctx.audioWorklet.addModule(url); } finally { URL.revokeObjectURL(url); }
    const node = new AudioWorkletNode(ctx, 'glitch-proc', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1], channelCount: 1, channelCountMode: 'explicit' });
    bus.disconnect(); bus.connect(node); node.connect(dest);
    return node;
  } catch { return null; }
}
