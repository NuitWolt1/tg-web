import { useEffect, useState } from 'react';
import Login from './Login.jsx';
import Chat from './Chat.jsx';
import { loadSaved, makeClient, clearSaved } from './tg.js';

export default function App() {
  const [client, setClient] = useState(null);
  const [booting, setBooting] = useState(!!loadSaved());

  useEffect(() => {
    const s = loadSaved();
    if (!s) return;
    (async () => {
      try {
        const c = makeClient(s.apiId, s.apiHash, s.session);
        await c.connect();
        if (await c.checkAuthorization()) setClient(c); else clearSaved();
      } catch { /* остаёмся на экране входа */ }
      setBooting(false);
    })();
  }, []);

  if (booting) return <div className="boot">Подключаюсь…</div>;
  return client ? <Chat client={client} onLogout={() => setClient(null)} /> : <Login onReady={setClient} />;
}
