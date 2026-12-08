import { useState } from 'react';
import { makeClient, requestCode, submitCode, submitPassword, sessionString, newAccountId } from './tg.js';

export default function Login({ onReady, creds, onCancel }) {
  const [step, setStep] = useState('creds'); // creds | code | password
  const [f, setF] = useState({ apiId: creds?.apiId || '', apiHash: creds?.apiHash || '', phone: '', code: '', password: '' });
  const [accId] = useState(newAccountId);
  const [hash, setHash] = useState('');
  const [client, setClient] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const finish = (c) => onReady(c, { id: accId, apiId: f.apiId.trim(), apiHash: f.apiHash.trim(), session: sessionString(c) });
  const run = (fn) => async (e) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await fn(); } catch (err) { setError(err.errorMessage || err.message || String(err)); }
    setBusy(false);
  };
  const sendCode = run(async () => {
    const c = makeClient(f.apiId.trim(), f.apiHash.trim(), '', accId);
    setHash(await requestCode(c, f.apiId.trim(), f.apiHash.trim(), f.phone.trim())); setClient(c); setStep('code');
  });
  const sendCodeBack = run(async () => {
    const r = await submitCode(client, f.phone.trim(), hash, f.code.trim());
    if (r === 'password') setStep('password'); else finish(client);
  });
  const sendPassword = run(async () => { await submitPassword(client, f.apiId.trim(), f.apiHash.trim(), f.password); finish(client); });

  return (
    <main className="login">
      <form onSubmit={step === 'creds' ? sendCode : step === 'code' ? sendCodeBack : sendPassword}>
        <h1>{onCancel ? 'Добавить аккаунт' : 'Вход в Telegram'}</h1>
        {step === 'creds' && (<>
          <p className="hint">{creds ? 'api_id и api_hash подставлены из текущего аккаунта, подойдут те же. ' : ''}api_id и api_hash берутся на <a href="https://my.telegram.org/apps" target="_blank" rel="noreferrer">my.telegram.org/apps</a>. Всё хранится только в этом браузере.</p>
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
          <label>Пароль<input value={f.password} onChange={set('password')} type="password" autoFocus required /></label>
          <button disabled={busy}>Войти</button>
        </>)}
        {error && <p className="error">{error}</p>}
        {onCancel && <button type="button" className="ghost" onClick={() => { client?.disconnect().catch(() => {}); onCancel(); }}>Отмена</button>}
      </form>
    </main>
  );
}
