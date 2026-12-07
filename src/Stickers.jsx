import { useEffect, useState } from 'react';
import { Api } from 'telegram';
import bigInt from 'big-integer';
import { useBlob } from './Media.jsx';

function Thumb({ client, doc, onPick }) {
  const u = useBlob(client, doc, 'st' + String(doc.id), 'image/webp');
  return <button type="button" className="sk" onClick={() => onPick(doc)}>{u && <img src={u} alt="" />}</button>;
}

export default function Stickers({ client, onPick }) {
  const [sets, setSets] = useState([]);
  const [cur, setCur] = useState(0);
  const [docs, setDocs] = useState([]);
  const [err, setErr] = useState('');

  useEffect(() => {
    client.invoke(new Api.messages.GetAllStickers({ hash: bigInt.zero }))
      .then((r) => setSets((r.sets || []).slice(0, 12))).catch(() => setErr('Не удалось загрузить стикеры'));
  }, []);
  useEffect(() => {
    const s = sets[cur];
    if (!s) return;
    setDocs([]);
    client.invoke(new Api.messages.GetStickerSet({ stickerset: new Api.InputStickerSetID({ id: s.id, accessHash: s.accessHash }), hash: 0 }))
      .then((r) => setDocs(r.documents.filter((d) => d.mimeType === 'image/webp').slice(0, 48))).catch(() => setErr('Не удалось открыть набор'));
  }, [sets, cur]);

  return (
    <div className="pick">
      <div className="tabsrow">{sets.map((s, i) => <button type="button" key={String(s.id)} className={i === cur ? 'on' : ''} onClick={() => setCur(i)}>{s.title.slice(0, 10)}</button>)}</div>
      {err ? <p className="hint">{err}</p> : <div className="grid">{docs.map((d) => <Thumb key={String(d.id)} client={client} doc={d} onPick={onPick} />)}</div>}
      {!err && !sets.length && <p className="hint">Нет добавленных наборов стикеров</p>}
    </div>
  );
}
