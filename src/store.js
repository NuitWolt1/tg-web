import { Api } from 'telegram';

const P = 'tg-web:';
const get = (k, d) => { try { return JSON.parse(localStorage.getItem(P + k)) ?? d; } catch { return d; } };
const set = (k, v) => { try { localStorage.setItem(P + k, JSON.stringify(v)); } catch {} };
let ns = '';
export const setNs = (v) => { ns = v || ''; };
const load = (c) => get(ns + 'c:' + c, { m: [], d: [] });
const known = () => get(ns + 'chats', []);
const save = (c, v) => { set(ns + 'c:' + c, v); const k = known(); if (!k.includes(c)) set(ns + 'chats', [...k, c]); };

export const LABEL = { photo: 'Фото', voice: 'Голосовое', round: 'Видеосообщение', video: 'Видео', audio: 'Аудио', file: 'Файл', sticker: 'Стикер', other: 'Вложение' };

export function kindOf(m) {
  const md = m.media;
  if (!md) return {};
  if (md.photo) return { k: 'photo', mime: 'image/jpeg' };
  if (md.document) {
    const d = md.document, a = d.attributes || [], f = (C) => a.find((x) => x instanceof Api[C]);
    const st = f('DocumentAttributeSticker'), au = f('DocumentAttributeAudio'), vi = f('DocumentAttributeVideo'), fn = f('DocumentAttributeFilename');
    const b = { mime: d.mimeType };
    if (st) return { ...b, k: 'sticker', e: st.alt };
    if (vi?.roundMessage) return { ...b, k: 'round' };
    if (au?.voice) return { ...b, k: 'voice', dur: au.duration };
    if (vi) return { ...b, k: 'video' };
    if (au) return { ...b, k: 'audio', dur: au.duration };
    return { ...b, k: 'file', name: fn?.fileName || 'файл' };
  }
  return { k: 'other' };
}

const ENT = { MessageEntityBold: 'b', MessageEntityItalic: 'i', MessageEntityUnderline: 'u', MessageEntityStrike: 's', MessageEntityCode: 'm', MessageEntityPre: 'pre', MessageEntitySpoiler: 'sp', MessageEntityTextUrl: 'a', MessageEntityUrl: 'url' };
export const entsOf = (m) => {
  const r = (m.entities || []).filter((e) => ENT[e.className]).map((e) => ({ k: ENT[e.className], o: e.offset, l: e.length, ...(e.url ? { u: e.url } : {}) }));
  return r.length ? r : undefined;
};
export const reactsOf = (rs) => {
  const r = (rs?.results || []).filter((x) => x.reaction?.emoticon).map((x) => ({ e: x.reaction.emoticon, n: x.count, c: x.chosenOrder != null }));
  return r.length ? r : undefined;
};

export const plain = (m) => ({
  id: m.id,
  t: m.message || (m.media ? '' : m.action ? '[служебное]' : ''),
  o: !!m.out,
  dt: m.date?.getTime ? Math.floor(m.date.getTime() / 1000) : m.date,
  s: m.sender?.firstName || '',
  en: entsOf(m),
  r: reactsOf(m.reactions),
  rp: m.replyTo?.replyToMsgId,
  ...kindOf(m),
});
export const previewOf = (m) => { if (!m) return ''; const p = plain(m); return p.t || (p.k === 'sticker' ? (p.e || '') + ' Стикер' : LABEL[p.k] || ''); };

export function remember(c, list) {
  if (!list.length) return;
  const v = load(c), by = new Map(v.m.map((x) => [x.id, x])), d = new Set(v.d);
  list.forEach((x) => by.set(x.id, { ...by.get(x.id), ...x, s: x.s || by.get(x.id)?.s || '' }));
  const all = [...by.values()].sort((a, b) => a.id - b.id);
  v.m = [...all.filter((x) => d.has(x.id)), ...all.filter((x) => !d.has(x.id)).slice(-300)].sort((a, b) => a.id - b.id);
  save(c, v);
}
export function patch(c, id, f) {
  const v = load(c), i = v.m.findIndex((x) => x.id === id);
  if (i < 0) return;
  v.m[i] = { ...v.m[i], ...f };
  save(c, v);
}
export const storedIds = (c, n = 100) => { const v = load(c), d = new Set(v.d); return v.m.filter((x) => !d.has(x.id)).slice(-n).map((x) => x.id); };
function mark(c, ids) {
  const v = load(c), have = new Set(v.m.map((x) => x.id)), d = new Set(v.d);
  const add = ids.filter((id) => have.has(id) && !d.has(id));
  if (!add.length) return false;
  v.d = [...d, ...add].slice(-500); save(c, v);
  return true;
}
export function markDeleted(ids, chat = null) {
  const chats = chat ? [chat] : known().filter((c) => !c.startsWith('-100'));
  return chats.filter((c) => mark(c, ids));
}
export function reconcile(c, liveIds) {
  if (!liveIds.length) return false;
  const lo = Math.min(...liveIds), hi = Math.max(...liveIds), live = new Set(liveIds);
  const gone = storedIds(c, 500).filter((id) => id >= lo && id <= hi && !live.has(id));
  return gone.length ? mark(c, gone) : false;
}
export const ghostsOf = (c) => { const v = load(c), d = new Set(v.d); return { ids: d, recs: v.m.filter((x) => d.has(x.id)) }; };
export const chatsWithDeleted = () => new Set(known().filter((c) => load(c).d.length));
export const deletedStats = () => { const k = known().map((c) => load(c).d.length).filter(Boolean); return { n: k.reduce((a, b) => a + b, 0), c: k.length }; };
export const clearStore = () => Object.keys(localStorage).filter((k) => k.startsWith(P + ns + 'c:') || k === P + ns + 'chats').forEach((k) => localStorage.removeItem(k));
export const getQuiet = () => localStorage.getItem(P + 'quiet') !== '0';
export const setQuiet = (v) => localStorage.setItem(P + 'quiet', v ? '1' : '0');
export const getNotif = () => get('notif', { all: false, mode: {} });
export const setNotif = (v) => set('notif', v);
export const getRound = () => get('round', { res: 360, fps: 30 });
export const setRound = (v) => set('round', v);
export const getFmt = () => get('fmt', { mode: 'off', on: {} });
export const setFmt = (v) => set('fmt', v);
export const getSpam = () => get('spam', { count: 10, delay: 1000 });
export const setSpam = (v) => set('spam', v);
export const getSilent = () => get('silent', false);
export const setSilent = (v) => set('silent', v);
export const getMass = () => get('mass', { count: 10, emoji: '👍' });
export const setMass = (v) => set('mass', v);
export const getQuick = () => get('quick', { on: true, e: '👍' });
export const setQuick = (v) => set('quick', v);
export const getRecent = () => get('recent', []);
export const setRecent = (v) => set('recent', v);
