import { useState } from 'react';
import { url } from './api.js';

export default function Avatar({ id, title, size = 46 }) {
  const [bad, setBad] = useState(false);
  return (
    <span className="ava" style={{ width: size, height: size }}>
      {bad ? <b>{(title.trim()[0] || '?').toUpperCase()}</b>
        : <img src={url('/api/avatar?chat=' + encodeURIComponent(id))} alt="" loading="lazy" onError={() => setBad(true)} />}
    </span>
  );
}
