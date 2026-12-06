const KEY = 'tg-web:srv';
let cfg = null;
try { cfg = JSON.parse(localStorage.getItem(KEY)); } catch {}

export const getCfg = () => cfg;
export const setCfg = (c) => { cfg = c; localStorage.setItem(KEY, JSON.stringify(c)); };
export const clearCfg = () => { cfg = null; localStorage.removeItem(KEY); };
export const url = (p) => `${cfg.url}${p}${p.includes('?') ? '&' : '?'}k=${cfg.token}`;
export const wsUrl = () => `${cfg.url.replace(/^http/, 'ws')}/ws?k=${cfg.token}`;

export async function api(path, body) {
  const r = await fetch(cfg.url + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + cfg.token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Ошибка ' + r.status);
  return j;
}

export async function signIn(base, password) {
  const u = base.trim().replace(/\/+$/, '');
  const r = await fetch(u + '/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || 'Ошибка ' + r.status);
  setCfg({ url: u, token: j.token });
}
