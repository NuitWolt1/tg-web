import { useEffect, useMemo, useRef, useState } from 'react';
import { limited } from './Avatar.jsx';
import { LABEL } from './store.js';

const cache = new Map();
const fmt = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// Скачивает медиа из Telegram прямо в браузер и отдаёт blob-ссылку
export function useBlob(client, raw, key, mime) {
  const [u, setU] = useState(cache.get(key) || '');
  useEffect(() => {
    if (!raw || cache.has(key)) { if (cache.has(key)) setU(cache.get(key)); return; }
    let live = true;
    limited(async () => {
      try { const b = await client.downloadMedia(raw); return b && b.length ? URL.createObjectURL(new Blob([b], { type: mime })) : ''; }
      catch { return ''; }
    }).then((x) => { cache.set(key, x); if (live) setU(x); });
    return () => { live = false; };
  }, [key, !!raw]);
  return u;
}

// Ogg/Opus не играет в Safari: декодируем сами
function OpusPlayer({ url, dur }) {
  const [state, setState] = useState('idle');
  const ctx = useRef(null), src = useRef(null);
  const toggle = async () => {
    if (state === 'play') { src.current?.stop(); setState('idle'); return; }
    try {
      setState('load');
      const { OggOpusDecoder } = await import('ogg-opus-decoder');
      const dec = new OggOpusDecoder(); await dec.ready;
      const out = await dec.decodeFile(new Uint8Array(await (await fetch(url)).arrayBuffer())); dec.free();
      ctx.current ||= new (window.AudioContext || window.webkitAudioContext)();
      const buf = ctx.current.createBuffer(out.channelData.length, out.samplesDecoded, out.sampleRate);
      out.channelData.forEach((d, i) => buf.copyToChannel(d, i));
      const s = ctx.current.createBufferSource(); s.buffer = buf; s.connect(ctx.current.destination);
      s.onended = () => setState('idle'); s.start(); src.current = s; setState('play');
    } catch { setState('idle'); }
  };
  return <button type="button" className="opus" onClick={toggle}>{state === 'play' ? '⏸' : state === 'load' ? '…' : '▶'} {fmt(dur)}</button>;
}

export default function Media({ client, raw, m, ck }) {
  const [go, setGo] = useState(false);
  const tgs = m.k === 'sticker' && m.mime === 'application/x-tgsticker';
  const auto = ['photo', 'sticker', 'voice', 'round', 'audio'].includes(m.k) && !tgs;
  const u = useBlob(client, !m.gone && (auto || go) ? raw : null, `${ck}:${m.id}`, m.mime || 'application/octet-stream');
  const native = useMemo(() => !/ogg|opus/.test(m.mime || '') || !!document.createElement('audio').canPlayType('audio/ogg; codecs=opus'), [m.mime]);

  if (!m.k) return null;
  if (tgs) return <span className="emo">{m.e || '🙂'}</span>;
  if (m.gone || !raw) return <span className="lost">[{(LABEL[m.k] || 'Вложение').replace(/^\S+\s/, '')}{m.gone ? ' удалено' : ''}]</span>;
  if (!auto && !go) return <button type="button" className="load" onClick={() => setGo(true)}>{LABEL[m.k]}: загрузить</button>;
  if (!u) return <span className="lost">{LABEL[m.k]}…</span>;
  if (m.k === 'photo') return <img className="pic" src={u} alt="" />;
  if (m.k === 'sticker') return m.mime === 'video/webm' ? <video className="stk" src={u} autoPlay loop muted playsInline /> : <img className="stk" src={u} alt={m.e} />;
  if (m.k === 'voice' || m.k === 'audio') return native ? <span className="aud"><audio controls preload="metadata" src={u} /></span> : <OpusPlayer url={u} dur={m.dur} />;
  if (m.k === 'round') return <video className="round" src={u} controls playsInline />;
  if (m.k === 'video') return <video className="pic" src={u} controls playsInline />;
  if (m.k === 'file') return <a href={u} download={m.name}>📎 {m.name}</a>;
  return null;
}
