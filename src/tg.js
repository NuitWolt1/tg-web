import { TelegramClient, Api } from 'telegram';
import { StringSession } from 'telegram/sessions';

const KEY = 'tg-web:v1';
export const loadSaved = () => { try { return JSON.parse(localStorage.getItem(KEY)) || null; } catch { return null; } };
export const save = (data) => localStorage.setItem(KEY, JSON.stringify(data));
export const clearSaved = () => localStorage.removeItem(KEY);

export const makeClient = (apiId, apiHash, session = '', accId = '') => {
  const c = new TelegramClient(new StringSession(session), Number(apiId), apiHash, { connectionRetries: 5, useWSS: true });
  c.__acc = accId;
  return c;
};

// Несколько аккаунтов: { active, list: [{ id, ns, apiId, apiHash, session, name, phone }] }.
// ns: префикс локального архива аккаунта. У первого (перенесённого из старой версии) он пустой, данные остаются на месте.
const ACC = 'tg-web:accounts';
export const saveAccounts = (a) => localStorage.setItem(ACC, JSON.stringify(a));
export function loadAccounts() {
  try { const a = JSON.parse(localStorage.getItem(ACC)); if (a && Array.isArray(a.list)) return a; } catch {}
  const old = loadSaved();
  if (old?.session) {
    const a = { active: 'a0', list: [{ id: 'a0', ns: '', apiId: old.apiId, apiHash: old.apiHash, session: old.session }] };
    saveAccounts(a); clearSaved();
    return a;
  }
  return { active: null, list: [] };
}
export const newAccountId = () => 'a' + Date.now().toString(36);

export async function requestCode(client, apiId, apiHash, phone) {
  await client.connect();
  const res = await client.sendCode({ apiId: Number(apiId), apiHash }, phone);
  return res.phoneCodeHash;
}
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
  await client.signInWithPassword({ apiId: Number(apiId), apiHash }, { password: async () => password, onError: async (e) => { err = e; return true; } }).catch(() => {});
  if (err) throw err;
}
export const sessionString = (client) => client.session.save();
