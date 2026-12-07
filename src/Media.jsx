import { useEffect, useState } from 'react';
import { limited } from './Avatar.jsx';
import { LABEL } from './store.js';

const cache = new Map();
const fmt = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

async function fetchMedia(client, raw, mime) {
  try {
    let b = await client.downloadMedia(raw);
    if (!b?.length && raw.media?.photo) { // запасной путь для фото: берём самый большой размер вручную
      const sz = raw.media.photo.sizes || []; let best = -1, area = -1;
      sz.forEach((s, i) => { const a = (s.w || 0) * (s.h || 0) || s.size || 0; if (s.className !== 'PhotoStrippedSize' && a > area) { area = a; best = i; } });
      if (best >= 0) b = await client.downloadMedia(raw, { thumb: best });
    }
    return b?.length ? URL.createObjectURL(new Blob([b], { type: mime })) : '';
  } catch { return ''; }
}

// Скачивает медиа из Telegram в браузер. Неудачу не запоминает, можно повторить
export function useMedia(client, raw, key, mime) {
  const [u, setU] = useState(cache.get(key) || '');
  const [failed, setFailed] = useState(false);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!raw) return;
    if (cache.get(key)) { setU(cache.get(key)); return; }
    let live = true; setFailed(false);
    limited(() => fetchMedia(client, raw, mime)).then((x) => { if (x) cache.set(key, x); if (live) { setU(x); setFailed(!x); } });
    return () => { live = false; };
  }, [key, !!raw, n]);
  return { u, failed, retry: () => setN((v) => v + 1) };
}
export const useBlob = (...a) => useMedia(...a).u;

function wavBlob(chs, rate) {
  const n = chs[0].length, c = chs.length, buf = new ArrayBuffer(44 + n * c * 2), v = new DataView(buf);
  const w = (o, s) => [...s].forEach((ch, i) => v.setUint8(o + i, ch.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + n * c * 2, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, c, true); v.setUint32(24, rate, true); v.setUint32(28, rate * c * 2, true); v.setUint16(32, c * 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, n * c * 2, true);
  let o = 44;
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) { const x = Math.max(-1, Math.min(1, chs[k][i])); v.setInt16(o, x < 0 ? x * 0x8000 : x * 0x7fff, true); o += 2; }
  return new Blob([buf], { type: 'audio/wav' });
}

// Голосовые Telegram в Ogg/Opus: декодируем в WAV и играем обычным плеером (работает на iPhone)
function OggVoice({ url, dur }) {
  const [src, setSrc] = useState('');
  const [bad, setBad] = useState(false);
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const { OggOpusDecoder } = await import('ogg-opus-decoder');
        const dec = new OggOpusDecoder(); await dec.ready;
        const r = await dec.decodeFile(new Uint8Array(await (await fetch(url)).arrayBuffer())); dec.free();
        const out = URL.createObjectURL(wavBlob(r.channelData.map((c) => c.subarray(0, r.samplesDecoded)), r.sampleRate));
        if (live) setSrc(out);
      } catch { if (live) setBad(true); }
    })();
    return () => { live = false; };
  }, [url]);
  if (bad) return <a href={url} download="voice.ogg">🎤 Не удалось воспроизвести, скачать</a>;
  return src ? <span className="aud"><audio controls preload="auto" src={src} /></span> : <span className="lost">🎤 Готовлю {fmt(dur)}…</span>;
}

export default function Media({ client, raw, m, ck }) {
  const [go, setGo] = useState(false);
  const [big, setBig] = useState(false);
  const tgs = m.k === 'sticker' && m.mime === 'application/x-tgsticker';
  const auto = ['photo', 'sticker', 'voice', 'round', 'audio'].includes(m.k) && !tgs;
  const { u, failed, retry } = useMedia(client, !m.gone && (auto || go) ? raw : null, `${ck}:${m.id}`, m.mime || 'application/octet-stream');

  if (!m.k) return null;
  if (tgs) return <span className="emo">{m.e || '🙂'}</span>;
  if (m.gone || !raw) return <span className="lost">[{(LABEL[m.k] || 'Вложение').replace(/^\S+\s/, '')}{m.gone ? ' удалено' : ''}]</span>;
  if (!auto && !go) return <button type="button" className="load" onClick={() => setGo(true)}>{LABEL[m.k]}: загрузить</button>;
  if (failed) return <button type="button" className="load" onClick={retry}>{LABEL[m.k]}: не загрузилось, повторить</button>;
  if (!u) return <span className="lost">{LABEL[m.k]}…</span>;
  if (m.k === 'photo') return (<>
    <img className="pic" src={u} alt="" onClick={() => setBig(true)} />
    {big && <div className="lb" onClick={() => setBig(false)}><img src={u} alt="" /></div>}
  </>);
  if (m.k === 'sticker') return m.mime === 'video/webm' ? <video className="stk" src={u} autoPlay loop muted playsInline /> : <img className="stk" src={u} alt={m.e} />;
  if (m.k === 'voice' || m.k === 'audio') return /ogg|opus/.test(m.mime || '') ? <OggVoice url={u} dur={m.dur} /> : <span className="aud"><audio controls preload="metadata" src={u} /></span>;
  if (m.k === 'round') return <video className="round" src={u} controls playsInline />;
  if (m.k === 'video') return <video className="pic" src={u} controls playsInline />;
  if (m.k === 'file') return <a href={u} download={m.name}>📎 {m.name}</a>;
  return null;
}
