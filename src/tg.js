import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions';

const KEY = 'tg-web:v1';

export const loadSaved = () => {
  try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; }
};
export const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
export const clearSaved = () => localStorage.removeItem(KEY);

export function makeClient(apiId, apiHash, session = '') {
  return new TelegramClient(new StringSession(session), Number(apiId), apiHash, {
    connectionRetries: 5,
    useWSS: true,
  });
}

export async function requestCode(client, apiId, apiHash, phone) {
  await client.connect();
  const res = await client.sendCode({ apiId: Number(apiId), apiHash }, phone);
  return res.phoneCodeHash;
}

// Возвращает 'ok' или 'password' (нужен облачный пароль 2FA)
export async function submitCode(client, phone, phoneCodeHash, code) {
  try {
    await client.invoke(new Api.auth.SignIn({ phoneNumber: phone, phoneCodeHash, phoneCode: code }));
    return 'ok';
  } catch (e) {
    if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') return 'password';
    throw e;
  }
}

export async function submitPassword(client, apiId, apiHash, password) {
  let err = null;
  await client.signInWithPassword(
    { apiId: Number(apiId), apiHash },
    { password: async () => password, onError: async (e) => { err = e; return true; } }
  ).catch(() => {});
  if (err) throw err;
}

export const sessionString = (client) => client.session.save();
