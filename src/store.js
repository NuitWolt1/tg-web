const P = 'tg-web:';
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(P + k)) ?? d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} };
const load = (c) => get('c:' + c, { m: [], d: [] });
const known = () => get('chats', []);
const save = (c, v) => { set('c:' + c, v); const k = known(); if (!k.includes(c)) set('chats', [...k, c]); };

export const plain = (m) => ({
  id: m.id,
  t: m.message || (m.media ? '' : m.action ? '[служебное]' : ''),
  mm: !!m.media,
  o: !!m.out,
  dt: m.date?.getTime ? Math.floor(m.date.getTime() / 1000) : m.date,
  s: m.sender?.firstName || '',
});

export function remember(c, list) {
  if (!list.length) return;
  const v = load(c);
  const by = new Map(v.m.map((x) => [x.id, x]));
  list.forEach((x) => by.set(x.id, { ...by.get(x.id), ...x, s: x.s || by.get(x.id)?.s || '' }));
  const d = new Set(v.d);
  const all = [...by.values()].sort((a, b) => a.id - b.id);
  v.m = [...all.filter((x) => d.has(x.id)), ...all.filter((x) => !d.has(x.id)).slice(-300)].sort((a, b) => a.id - b.id);
  save(c, v);
}

export const storedIds = (c, n = 100) => {
  const v = load(c); const d = new Set(v.d);
  return v.m.filter((x) => !d.has(x.id)).slice(-n).map((x) => x.id);
};

function mark(c, ids) {
  const v = load(c); const have = new Set(v.m.map((x) => x.id)); const d = new Set(v.d);
  const add = ids.filter((id) => have.has(id) && !d.has(id));
  if (!add.length) return false;
  v.d = [...d, ...add].slice(-500); save(c, v);
  return true;
}

// ids удалённых сообщений; chat = null для личных чатов и обычных групп (там Telegram не говорит, в каком чате)
export function markDeleted(ids, chat = null) {
  const chats = chat ? [chat] : known().filter((c) => !c.startsWith('-100'));
  return chats.filter((c) => mark(c, ids));
}

// Если сообщение было в архиве, лежит в диапазоне свежей загрузки, но сервер его не отдал, значит удалено
export function reconcile(c, liveIds) {
  if (!liveIds.length) return false;
  const lo = Math.min(...liveIds), hi = Math.max(...liveIds), live = new Set(liveIds);
  const gone = storedIds(c, 500).filter((id) => id >= lo && id <= hi && !live.has(id));
  return gone.length ? mark(c, gone) : false;
}

export const ghostsOf = (c) => { const v = load(c); const d = new Set(v.d); return { ids: d, recs: v.m.filter((x) => d.has(x.id)) }; };
export const chatsWithDeleted = () => new Set(known().filter((c) => load(c).d.length));
export const clearStore = () => Object.keys(localStorage).filter((k) => k.startsWith(P + 'c:') || k === P + 'chats').forEach((k) => localStorage.removeItem(k));
export const getQuiet = () => localStorage.getItem(P + 'quiet') !== '0';
export const setQuiet = (v) => localStorage.setItem(P + 'quiet', v ? '1' : '0');
export const deletedStats = () => { const k = known().map((c) => load(c).d.length).filter(Boolean); return { n: k.reduce((a, b) => a + b, 0), c: k.length }; };
