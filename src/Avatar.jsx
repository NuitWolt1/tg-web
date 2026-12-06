import { useEffect, useState } from 'react';

const cache = new Map();
const queue = [];
let running = 0;
const pump = () => {
  while (running < 4 && queue.length) {
    const { fn, res } = queue.shift();
    running++;
    fn().then(res).finally(() => { running--; pump(); });
  }
};
const limited = (fn) => new Promise((res) => { queue.push({ fn, res }); pump(); });

export default function Avatar({ client, entity, id, title, size = 46 }) {
  const [src, setSrc] = useState(cache.get(id) || '');

  useEffect(() => {
    if (cache.has(id)) { setSrc(cache.get(id)); return; }
    let live = true;
    limited(async () => {
      try {
        const b = await client.downloadProfilePhoto(entity, { isBig: false });
        return b && b.length ? URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })) : '';
      } catch { return ''; }
    }).then((u) => { cache.set(id, u); if (live) setSrc(u); });
    return () => { live = false; };
  }, [id]);

  const tilt = ((Number(String(id).slice(-1)) || 0) % 5) - 2;
  return (
    <span className="ava" style={{ width: size, height: size, '--tilt': tilt + 'deg' }}>
      {src ? <img src={src} alt="" /> : <b>{(title.trim()[0] || '?').toUpperCase()}</b>}
    </span>
  );
}
