import { useState } from 'react';
import { api, signIn, getCfg } from './api.js';

export default function Login({ step: first, onReady }) {
  const [step, setStep] = useState(first); // server | creds | code | password
  const [f, setF] = useState({ url: getCfg()?.url || '', password: '', apiId: '', apiHash: '', phone: '', code: '', tgPass: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const run = (fn) => async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(err.message || String(err)); }
    setBusy(false);
  };
  const connect = run(async () => {
    await signIn(f.url, f.password);
    const s = await api('/api/status');
    if (s.authorized) onReady(); else setStep('creds');
  });
  const start = run(async () => { await api('/api/login/start', { apiId: f.apiId.trim(), apiHash: f.apiHash.trim(), phone: f.phone.trim() }); setStep('code'); });
  const code = run(async () => { const r = await api('/api/login/code', { code: f.code.trim() }); if (r.needPassword) setStep('password'); else onReady(); });
  const pass = run(async () => { await api('/api/login/password', { password: f.tgPass }); onReady(); });

  return (
    <main className="login">
      <form onSubmit={{ server: connect, creds: start, code, password: pass }[step]}>
        <h1>{step === 'server' ? 'Подключение к серверу' : 'Вход в Telegram'}</h1>
        {step === 'server' && (<>
          <p className="hint">Адрес твоего сервера и пароль, который ты задал в APP_PASSWORD.</p>
          <label>Адрес сервера<input value={f.url} onChange={set('url')} placeholder="https://…" type="url" required /></label>
          <label>Пароль<input value={f.password} onChange={set('password')} type="password" required /></label>
          <button disabled={busy}>Подключиться</button>
        </>)}
        {step === 'creds' && (<>
          <p className="hint">api_id и api_hash берутся на <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">my.telegram.org/apps</a>. Они сохранятся на сервере.</p>
          <label>api_id<input value={f.apiId} onChange={set('apiId')} inputMode="numeric" required /></label>
          <label>api_hash<input value={f.apiHash} onChange={set('apiHash')} required /></label>
          <label>Номер телефона<input value={f.phone} onChange={set('phone')} placeholder="+31…" type="tel" required /></label>
          <button disabled={busy}>Получить код</button>
        </>)}
        {step === 'code' && (<>
          <p className="hint">Код пришёл в Telegram на другом устройстве (или по SMS).</p>
          <label>Код<input value={f.code} onChange={set('code')} inputMode="numeric" autoFocus required /></label>
          <button disabled={busy}>Войти</button>
        </>)}
        {step === 'password' && (<>
          <p className="hint">Включена двухфакторная защита. Введи облачный пароль.</p>
          <label>Пароль<input value={f.tgPass} onChange={set('tgPass')} type="password" autoFocus required /></label>
          <button disabled={busy}>Войти</button>
        </>)}
        {error && <p className="error">{error}</p>}
      </form>
    </main>
  );
}
