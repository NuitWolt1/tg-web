import { useEffect, useRef, useState } from 'react';
import { Flip, Glitch, Mic } from './Icons.jsx';
import { audioBitrate, buildLofi, lofiLabel, qualityScore } from './lofi.js';
import { GLITCH_MS, attachGlitchAudio, buildPlain, createGlitch } from './glitch.js';

const pick = (list) => list.find((t) => window.MediaRecorder?.isTypeSupported(t));
const fmt = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function Recorder({ mode, opts, onDone, onCancel }) {
  const { res, fps } = opts;
  const vid = useRef(null), ov = useRef(null), st = useRef({});
  const [sec, setSec] = useState(0);
  const [err, setErr] = useState('');
  const [note, setNote] = useState('');
  const [facing, setFacing] = useState('user');
  const [canFlip, setCanFlip] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sound, setSound] = useState('');
  const [gl, setGl] = useState(false);

  const stopAll = () => { const s = st.current; clearInterval(s.timer); clearTimeout(s.glt); cancelAnimationFrame(s.raf); s.media?.getTracks().forEach((t) => t.stop()); s.cam?.getTracks().forEach((t) => t.stop()); s.ctx?.close().catch(() => {}); };
  const finish = (send) => {
    const s = st.current, dur = Math.max(1, Math.round((Date.now() - s.t0) / 1000));
    const end = () => { stopAll(); if (send && s.chunks.length) onDone({ blob: new Blob(s.chunks, { type: s.rec.mimeType }), mode, dur, res }); else onCancel(); };
    if (s.rec && s.rec.state !== 'inactive') { s.rec.onstop = end; s.rec.stop(); } else end();
  };

  const glitch = () => {
    const s = st.current;
    if (!s.fx || s.fx.active) return;
    s.fx.start(); s.gnode?.port.postMessage({ on: true, dur: GLITCH_MS });
    setGl(true); try { navigator.vibrate?.([40, 30, 40, 30, 80]); } catch {}
    clearTimeout(s.glt); s.glt = setTimeout(() => setGl(false), GLITCH_MS + 60);
  };

  const openCam = (face) => navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: face }, width: { ideal: res }, height: { ideal: res }, frameRate: { ideal: fps } } });
  const flip = async () => {
    const s = st.current;
    if (s.busy) return;
    s.busy = true; setBusy(true); setNote('');
    const prev = s.facing, next = prev === 'environment' ? 'user' : 'environment';
    s.cam?.getTracks().forEach((t) => t.stop());
    let cam = null, face = next;
    try { cam = await openCam(next); } catch { try { cam = await openCam(prev); face = prev; } catch { cam = null; } }
    if (cam) {
      s.cam = cam; s.facing = cam.getVideoTracks()[0]?.getSettings().facingMode || face; setFacing(s.facing);
      vid.current.srcObject = cam; await vid.current.play().catch(() => {});
      if (face === prev) setNote('Не удалось переключить камеру');
    } else setNote('Камера недоступна');
    s.busy = false; setBusy(false);
  };

  useEffect(() => {
    const s = st.current; s.t0 = Date.now(); s.chunks = [];
    (async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia(mode === 'round'
          ? { video: { facingMode: 'user', width: { ideal: res }, height: { ideal: res }, frameRate: { ideal: fps } }, audio: true }
          : { audio: true });
        s.media = media; let src = media, abps;
        if (mode === 'round') {
          s.cam = new MediaStream(media.getVideoTracks());
          s.facing = media.getVideoTracks()[0]?.getSettings().facingMode || 'user'; setFacing(s.facing);
          navigator.mediaDevices.enumerateDevices().then((d) => setCanFlip(d.filter((x) => x.kind === 'videoinput').length > 1)).catch(() => {});
          const v = vid.current; v.srcObject = s.cam; await v.play();
          let audio = media.getAudioTracks(), chain = null;
          const q = qualityScore(res);
          if (opts.lofi !== false && q < 0.99) {
            abps = audioBitrate(q);
            const lf = await buildLofi(new MediaStream(audio), q).catch(() => null);
            if (lf) { chain = lf; s.ctx = lf.ctx; audio = [lf.track]; }
            setSound(lf ? 'Звук: ' + lofiLabel(q) : 'Звук: обработка недоступна на этом устройстве');
          }
          if (!chain && audio.length) {
            const pl = await buildPlain(new MediaStream(audio)).catch(() => null);
            if (pl) { chain = pl; s.ctx = pl.ctx; audio = [pl.track]; }
          }
          if (chain) s.gnode = await attachGlitchAudio(chain.ctx, chain.bus, chain.dest);
          const cv = document.createElement('canvas'); cv.width = cv.height = res;
          const g = cv.getContext('2d');
          s.fx = createGlitch(res);
          const o = ov.current, og = o?.getContext('2d');
          if (o) o.width = o.height = Math.min(res, 480);
          const draw = () => {
            const m = Math.min(v.videoWidth, v.videoHeight);
            if (m) {
              g.drawImage(v, (v.videoWidth - m) / 2, (v.videoHeight - m) / 2, m, m, 0, 0, res, res);
              const on = s.fx.frame(cv, g);
              if (og) { if (on) og.drawImage(cv, 0, 0, o.width, o.height); if (on !== s.fxOn) { s.fxOn = on; o.style.opacity = on ? 1 : 0; } }
            }
            s.raf = requestAnimationFrame(draw);
          };
          draw(); src = cv.captureStream(fps); audio.forEach((t) => src.addTrack(t));
        }
        const type = mode === 'round' ? pick(['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']) : pick(['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']);
        const bits = Math.max(2e4, Math.min(8e6, res * res * fps * 0.06));
        s.rec = new MediaRecorder(src, { ...(type ? { mimeType: type } : {}), ...(mode === 'round' ? { videoBitsPerSecond: bits, ...(abps ? { audioBitsPerSecond: abps } : {}) } : {}) });
        s.rec.ondataavailable = (e) => e.data.size && s.chunks.push(e.data);
        s.rec.start(500); s.t0 = Date.now();
        s.timer = setInterval(() => { const n = Math.round((Date.now() - s.t0) / 1000); setSec(n); if (n >= 59) finish(true); }, 500);
      } catch { setErr('Нет доступа к ' + (mode === 'round' ? 'камере или микрофону' : 'микрофону')); }
    })();
    return stopAll;
  }, []);

  return (
    <div className="rec"><div className="recbox">
      {mode === 'round'
        ? <div className={'rview' + (gl ? ' gl' : '')}>
            <video ref={vid} className={'round big' + (facing === 'user' ? ' mirror' : '')} muted playsInline />
            <canvas ref={ov} className={'round big glov' + (facing === 'user' ? ' mirror' : '')} />
          </div>
        : <div className="mic"><Mic width={44} height={44} /></div>}
      <p>{err || <><span className="dot" /> {fmt(sec)}</>}</p>
      {mode === 'round' && !err && <small className="hint">{note || res + 'p, ' + fps + ' к/с, ' + (facing === 'environment' ? 'задняя камера' : 'фронтальная камера')}</small>}
      {mode === 'round' && !err && sound && <small className="hint">{sound}</small>}
      <div className="recbtn">
        <button type="button" className="ghost" onClick={() => finish(false)}>Отмена</button>
        {mode === 'round' && canFlip && !err && <button type="button" className="ib" onClick={flip} disabled={busy} aria-label="Переключить камеру" title="Переключить камеру"><Flip /></button>}
        {mode === 'round' && !err && <button type="button" className={'ib glbtn' + (gl ? ' act' : '')} onClick={glitch} disabled={gl} aria-label="Глитч на 1 секунду" title="Глитч на 1 секунду"><Glitch /></button>}
        {!err && <button type="button" onClick={() => finish(true)}>Отправить</button>}
      </div>
    </div></div>
  );
}
