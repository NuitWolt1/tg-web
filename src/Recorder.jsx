import { useEffect, useRef, useState } from 'react';
import { Mic } from './Icons.jsx';

const pick = (list) => list.find((t) => window.MediaRecorder?.isTypeSupported(t));
const fmt = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Запись голосового (mode="voice") или кружка (mode="round"); качество и fps берутся из opts
export default function Recorder({ mode, opts, onDone, onCancel }) {
  const { res, fps } = opts;
  const vid = useRef(null), st = useRef({});
  const [sec, setSec] = useState(0);
  const [err, setErr] = useState('');

  const stopAll = () => { const s = st.current; clearInterval(s.timer); cancelAnimationFrame(s.raf); s.media?.getTracks().forEach((t) => t.stop()); };
  const finish = (send) => {
    const s = st.current, dur = Math.max(1, Math.round((Date.now() - s.t0) / 1000));
    const end = () => { stopAll(); if (send && s.chunks.length) onDone({ blob: new Blob(s.chunks, { type: s.rec.mimeType }), mode, dur, res }); else onCancel(); };
    if (s.rec && s.rec.state !== 'inactive') { s.rec.onstop = end; s.rec.stop(); } else end();
  };

  useEffect(() => {
    const s = st.current; s.t0 = Date.now(); s.chunks = [];
    (async () => {
      try {
        const media = await navigator.mediaDevices.getUserMedia(mode === 'round'
          ? { video: { facingMode: 'user', width: { ideal: res }, height: { ideal: res }, frameRate: { ideal: fps } }, audio: true }
          : { audio: true });
        s.media = media; let src = media;
        if (mode === 'round') {
          const v = vid.current; v.srcObject = media; await v.play();
          const cv = document.createElement('canvas'); cv.width = cv.height = res;
          const g = cv.getContext('2d');
          const draw = () => { const m = Math.min(v.videoWidth, v.videoHeight); if (m) g.drawImage(v, (v.videoWidth - m) / 2, (v.videoHeight - m) / 2, m, m, 0, 0, res, res); s.raf = requestAnimationFrame(draw); };
          draw(); src = cv.captureStream(fps); media.getAudioTracks().forEach((t) => src.addTrack(t));
        }
        const type = mode === 'round' ? pick(['video/mp4', 'video/webm;codecs=vp8,opus', 'video/webm']) : pick(['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']);
        const bits = Math.max(2e5, Math.min(8e6, res * res * fps * 0.06));
        s.rec = new MediaRecorder(src, { ...(type ? { mimeType: type } : {}), ...(mode === 'round' ? { videoBitsPerSecond: bits } : {}) });
        s.rec.ondataavailable = (e) => e.data.size && s.chunks.push(e.data);
        s.rec.start(500); s.t0 = Date.now();
        s.timer = setInterval(() => { const n = Math.round((Date.now() - s.t0) / 1000); setSec(n); if (n >= 59) finish(true); }, 500);
      } catch { setErr('Нет доступа к ' + (mode === 'round' ? 'камере или микрофону' : 'микрофону')); }
    })();
    return stopAll;
  }, []);

  return (
    <div className="rec"><div className="recbox">
      {mode === 'round' ? <video ref={vid} className="round big" muted playsInline /> : <div className="mic"><Mic width={44} height={44} /></div>}
      <p>{err || <><span className="dot" /> {fmt(sec)}</>}</p>
      {mode === 'round' && !err && <small className="hint">{res}p, {fps} к/с</small>}
      <div className="recbtn">
        <button type="button" className="ghost" onClick={() => finish(false)}>Отмена</button>
        {!err && <button type="button" onClick={() => finish(true)}>Отправить</button>}
      </div>
    </div></div>
  );
}
