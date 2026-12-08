import { useEffect, useState } from 'react';

const cache = new Map(), queue = [];
let running = 0;
const pump = () => { while (running < 4 && queue.length) { const { fn, res } = queue.shift(); running++; fn().then(res).finally(() => { running--; pump(); }); } };
export const limited = (fn) => new Promise((res) => { queue.push({ fn, res }); pump(); });

export default function Avatar({ client, entity, id: id0, title, size = 46 }) {
  const id = (client.__acc || '') + '|' + id0;
  const [src, setSrc] = useState(cache.get(id) || '');
  useEffect(() => {
    if (!entity) return;
    if (cache.has(id)) { setSrc(cache.get(id)); return; }
    let live = true;
    limited(async () => {
      try { const b = await client.downloadProfilePhoto(entity, { isBig: false }); return b && b.length ? URL.createObjectURL(new Blob([b], { type: 'image/jpeg' })) : ''; }
      catch { return ''; }
    }).then((u) => { cache.set(id, u); if (live) setSrc(u); });
    return () => { live = false; };
  }, [id, !!entity]);
  return <span className="ava" style={{ width: size, height: size }}>{src ? <img src={src} alt="" /> : <b>{(title.trim()[0] || '?').toUpperCase()}</b>}</span>;
}
