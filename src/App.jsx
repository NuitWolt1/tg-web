import { useEffect, useState } from 'react';
import Login from './Login.jsx';
import Chat from './Chat.jsx';
import { api, getCfg, clearCfg } from './api.js';

export default function App() {
  const [view, setView] = useState(getCfg() ? 'boot' : 'login');
  const [step, setStep] = useState('server');

  useEffect(() => {
    if (view !== 'boot') return;
    api('/api/status')
      .then((s) => { if (s.authorized) setView('chat'); else { setStep('creds'); setView('login'); } })
      .catch(() => setView('login'));
  }, []);

  if (view === 'boot') return <div className="boot">Подключаюсь…</div>;
  if (view === 'chat') return <Chat onLogout={() => { clearCfg(); setStep('server'); setView('login'); }} />;
  return <Login step={step} onReady={() => setView('chat')} />;
}
