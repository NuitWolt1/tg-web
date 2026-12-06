const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const { spawnSync } = require('child_process');
const express = require('express');
const { WebSocketServer } = require('ws');
const webpush = require('web-push');
const { TelegramClient, Api } = require('telegram');
const { StringSession } = require('telegram/sessions');
const { NewMessage, Raw } = require('telegram/events');
const { getPeerId } = require('telegram/Utils');
let ffmpeg = null; try { ffmpeg = require('ffmpeg-static'); } catch {}

const { APP_PASSWORD, ORIGIN, VAPID_PUBLIC, VAPID_PRIVATE } = process.env;
if (!APP_PASSWORD) { console.error('Задай переменную APP_PASSWORD'); process.exit(1); }
const TOKEN = crypto.createHash('sha256').update(APP_PASSWORD + ':tg-web').digest('hex');
const VAPID = !!(VAPID_PUBLIC && VAPID_PRIVATE);
if (VAPID) webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:admin@example.com', VAPID_PUBLIC, VAPID_PRIVATE);

// ---------- хранилище (JSON-файл на постоянном диске) ----------
const DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DIR, { recursive: true });
const FILE = path.join(DIR, 'db.json');
let db = { auth: null, chats: {}, notify: {}, notifyDefault: true, subs: [] };
try { db = { ...db, ...JSON.parse(fs.readFileSync(FILE, 'utf8')) }; } catch {}
if (!db.auth && process.env.TG_SESSION && process.env.API_ID) db.auth = { apiId: process.env.API_ID, apiHash: process.env.API_HASH, session: process.env.TG_SESSION };
let tmr; const persist = () => { clearTimeout(tmr); tmr = setTimeout(() => fs.writeFileSync(FILE, JSON.stringify(db)), 800); };

// ---------- архив сообщений и удалённые ----------
const chatOf = (c) => (db.chats[c] ||= { m: [], d: [] });
function remember(c, list) {
  const v = chatOf(c), by = new Map(v.m.map((x) => [x.id, x])), d = new Set(v.d);
  list.forEach((x) => by.set(x.id, { ...by.get(x.id), ...x, s: x.s || by.get(x.id)?.s || '' }));
  const all = [...by.values()].sort((a, b) => a.id - b.id);
  v.m = [...all.filter((x) => d.has(x.id)), ...all.filter((x) => !d.has(x.id)).slice(-300)].sort((a, b) => a.id - b.id);
  persist();
}
function mark(c, ids) {
  const v = chatOf(c), have = new Set(v.m.map((x) => x.id)), d = new Set(v.d);
  const add = ids.filter((i) => have.has(i) && !d.has(i));
  if (add.length) { v.d = [...d, ...add].slice(-500); persist(); }
  return add;
}
function markAny(ids, only) {
  const out = [];
  for (const c of only ? [only] : Object.keys(db.chats).filter((x) => !x.startsWith('-100'))) { const a = mark(c, ids); if (a.length) out.push([c, a]); }
  return out;
}
function reconcile(c, liveIds) {
  if (!liveIds.length) return;
  const lo = Math.min(...liveIds), hi = Math.max(...liveIds), live = new Set(liveIds), d = new Set(chatOf(c).d);
  const gone = chatOf(c).m.filter((x) => !d.has(x.id) && x.id >= lo && x.id <= hi && !live.has(x.id)).map((x) => x.id);
  if (gone.length) mark(c, gone);
}

// ---------- сообщение -> простой объект ----------
const secs = (d) => (d?.getTime ? Math.floor(d.getTime() / 1000) : d);
const LABEL = { photo: '📷 Фото', voice: '🎤 Голосовое', round: '📹 Видеосообщение', video: '🎬 Видео', audio: '🎵 Аудио', file: '📎 Файл', sticker: 'Стикер', other: '📎 Вложение' };
function norm(m) {
  const o = { id: m.id, t: m.message || '', o: !!m.out, dt: secs(m.date), s: m.sender?.firstName || '' };
  const md = m.media;
  if (md?.photo) { o.k = 'photo'; o.mime = 'image/jpeg'; }
  else if (md?.document) {
    const d = md.document, a = d.attributes || [], f = (C) => a.find((x) => x instanceof Api[C]);
    const st = f('DocumentAttributeSticker'), au = f('DocumentAttributeAudio'), vi = f('DocumentAttributeVideo'), fn = f('DocumentAttributeFilename');
    o.mime = d.mimeType; o.size = Number(d.size);
    if (st) { o.k = 'sticker'; o.e = st.alt; }
    else if (vi?.roundMessage) o.k = 'round';
    else if (au?.voice) { o.k = 'voice'; o.dur = au.duration; }
    else if (vi) o.k = 'video';
    else if (au) { o.k = 'audio'; o.dur = au.duration; }
    else { o.k = 'file'; o.name = fn?.fileName || 'файл'; }
  } else if (md) o.k = 'other';
  return o;
}
const preview = (m) => { if (!m) return ''; const n = norm(m); return n.t || (n.k === 'sticker' ? (n.e || '') + ' Стикер' : LABEL[n.k] || ''); };

// ---------- Telegram ----------
let tg = null, pending = null, dlgs = [], dlgAt = 0;
const ents = new Map();
const clients = new Set();
const broadcast = (o) => { const s = JSON.stringify(o); clients.forEach((w) => w.readyState === 1 && w.send(s)); };

async function refresh(force) {
  if (!force && Date.now() - dlgAt < 3000) return dlgs;
  const ds = await tg.getDialogs({ limit: 100 });
  dlgAt = Date.now();
  dlgs = ds.map((d) => { const id = String(d.id); ents.set(id, d.entity); return {
    id, title: d.title || 'Без названия', last: preview(d.message), date: secs(d.message?.date), unread: d.unreadCount,
    readMax: d.dialog?.readOutboxMaxId || 0, user: d.entity?.className === 'User', del: !!db.chats[id]?.d.length }; });
  return dlgs;
}
const ent = async (c) => { if (!ents.has(c)) await refresh(true); if (!ents.has(c)) throw new Error('Чат не найден'); return ents.get(c); };

async function push(c, n, m) {
  if (!VAPID || !db.subs.length || [...clients].some((w) => w.vis)) return;
  const mode = db.notify[c];
  if (mode === 'off' || (mode !== 'on' && !db.notifyDefault)) return;
  const ch = await m.getChat().catch(() => null);
  const title = ch?.title || [ch?.firstName, ch?.lastName].filter(Boolean).join(' ') || 'Новое сообщение';
  const who = ch?.className === 'User' ? '' : (n.s ? n.s + ': ' : '');
  const body = who + (n.t || (n.k === 'sticker' ? (n.e || '') + ' Стикер' : LABEL[n.k] || ''));
  const payload = JSON.stringify({ title, body, chat: c });
  for (const s of [...db.subs]) webpush.sendNotification(s, payload).catch((e) => {
    if ([404, 410].includes(e.statusCode)) { db.subs = db.subs.filter((x) => x.endpoint !== s.endpoint); persist(); }
  });
}

async function onReady() {
  tg.addEventHandler(async (ev) => {
    const m = ev.message, c = String(m.chatId), n = norm(m);
    remember(c, [n]);
    broadcast({ type: 'msg', chat: c, m: n });
    if (!m.out) push(c, n, m).catch(() => {});
  }, new NewMessage({}));
  const stop = (a) => !(a instanceof Api.SendMessageCancelAction);
  const del = (l) => l.forEach(([c, ids]) => broadcast({ type: 'del', chat: c, ids }));
  tg.addEventHandler((u) => {
    if (u instanceof Api.UpdateReadHistoryOutbox) broadcast({ type: 'read', chat: String(getPeerId(u.peer)), maxId: u.maxId });
    else if (u instanceof Api.UpdateUserTyping) broadcast({ type: 'typing', chat: String(u.userId), on: stop(u.action) });
    else if (u instanceof Api.UpdateChatUserTyping) broadcast({ type: 'typing', chat: String(getPeerId(new Api.PeerChat({ chatId: u.chatId }))), on: stop(u.action) });
    else if (u instanceof Api.UpdateChannelUserTyping) broadcast({ type: 'typing', chat: String(getPeerId(new Api.PeerChannel({ channelId: u.channelId }))), on: stop(u.action) });
    else if (u instanceof Api.UpdateDeleteMessages) del(markAny(u.messages));
    else if (u instanceof Api.UpdateDeleteChannelMessages) del(markAny(u.messages, String(getPeerId(new Api.PeerChannel({ channelId: u.channelId })))));
  }, new Raw({ types: [Api.UpdateReadHistoryOutbox, Api.UpdateUserTyping, Api.UpdateChatUserTyping, Api.UpdateChannelUserTyping, Api.UpdateDeleteMessages, Api.UpdateDeleteChannelMessages] }));
  // сверка после перезапуска сервера
  for (const d of (await refresh(true)).slice(0, 25)) {
    try {
      const live = (await tg.getMessages(ents.get(d.id), { limit: 40 })).map(norm);
      reconcile(d.id, live.map((x) => x.id)); remember(d.id, live);
    } catch {}
    await new Promise((r) => setTimeout(r, 200));
  }
}

const mkClient = (a) => new TelegramClient(new StringSession(a.session || ''), Number(a.apiId), a.apiHash, { connectionRetries: 10, useWSS: true });
async function boot() {
  if (!db.auth?.session) return;
  try { tg = mkClient(db.auth); await tg.connect(); if (await tg.checkAuthorization()) await onReady(); else tg = null; }
  catch (e) { console.error('Не удалось подключиться к Telegram:', e.message); tg = null; }
}

// ---------- HTTP ----------
const app = express();
app.use(express.json({ limit: '1mb' }));
app.use((req, res, next) => {
  res.set({ 'Access-Control-Allow-Origin': ORIGIN || '*', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS' });
  req.method === 'OPTIONS' ? res.sendStatus(204) : next();
});
const okToken = (k) => k && k.length === TOKEN.length && crypto.timingSafeEqual(Buffer.from(k), Buffer.from(TOKEN));
const wrap = (fn) => (q, r) => fn(q, r).catch((e) => r.status(400).json({ error: e.errorMessage || e.message }));

const fails = new Map();
app.post('/api/auth', (req, res) => {
  const f = fails.get(req.ip) || { n: 0, t: Date.now() };
  if (Date.now() - f.t > 600000) { f.n = 0; f.t = Date.now(); }
  if (f.n >= 10) return res.status(429).json({ error: 'Слишком много попыток, подожди 10 минут' });
  const a = crypto.createHash('sha256').update(String(req.body.password || '')).digest(), b = crypto.createHash('sha256').update(APP_PASSWORD).digest();
  if (!crypto.timingSafeEqual(a, b)) { f.n++; fails.set(req.ip, f); return res.status(401).json({ error: 'Неверный пароль' }); }
  res.json({ token: TOKEN });
});
app.use('/api', (req, res, next) => (okToken((req.headers.authorization || '').replace('Bearer ', '') || req.query.k) ? next() : res.status(401).json({ error: 'Нет доступа' })));

app.get('/api/status', wrap(async (q, r) => r.json({ authorized: !!tg, vapid: VAPID ? VAPID_PUBLIC : '' })));

app.post('/api/login/start', wrap(async (q, r) => {
  const { apiId, apiHash, phone } = q.body;
  const client = mkClient({ apiId, apiHash }); await client.connect();
  const res = await client.sendCode({ apiId: Number(apiId), apiHash }, phone);
  pending = { client, apiId, apiHash, phone, hash: res.phoneCodeHash }; r.json({ ok: true });
}));
const finish = async (r) => { db.auth = { apiId: pending.apiId, apiHash: pending.apiHash, session: pending.client.session.save() }; persist(); tg = pending.client; pending = null; r.json({ ok: true }); onReady().catch(console.error); };
app.post('/api/login/code', wrap(async (q, r) => {
  if (!pending) throw new Error('Сначала запроси код');
  try { await pending.client.invoke(new Api.auth.SignIn({ phoneNumber: pending.phone, phoneCodeHash: pending.hash, phoneCode: q.body.code })); }
  catch (e) { if (e.errorMessage === 'SESSION_PASSWORD_NEEDED') return r.json({ needPassword: true }); throw e; }
  await finish(r);
}));
app.post('/api/login/password', wrap(async (q, r) => {
  if (!pending) throw new Error('Сначала запроси код');
  let err = null;
  await pending.client.signInWithPassword({ apiId: Number(pending.apiId), apiHash: pending.apiHash }, { password: async () => q.body.password, onError: async (e) => { err = e; return true; } }).catch(() => {});
  if (err) throw err;
  await finish(r);
}));

const need = (q, r, next) => (tg ? next() : r.status(409).json({ error: 'Telegram не подключён' }));
app.use('/api', need);
app.get('/api/me', wrap(async (q, r) => { const m = await tg.getMe(); r.json({ firstName: m.firstName, lastName: m.lastName, username: m.username, phone: m.phone }); }));
app.get('/api/dialogs', wrap(async (q, r) => r.json(await refresh())));
app.get('/api/messages', wrap(async (q, r) => {
  const c = String(q.query.chat), live = (await tg.getMessages(await ent(c), { limit: 60 })).map(norm).reverse(), ids = live.map((x) => x.id);
  reconcile(c, ids); remember(c, live);
  const v = chatOf(c), d = new Set(v.d), have = new Set(ids), lo = live.length >= 60 ? ids[0] : 0;
  const ghosts = v.m.filter((x) => d.has(x.id) && !have.has(x.id) && x.id >= lo);
  r.json([...live, ...ghosts].sort((a, b) => a.dt - b.dt || a.id - b.id).map((x) => (d.has(x.id) ? { ...x, gone: true } : x)));
}));
app.post('/api/send', wrap(async (q, r) => {
  const s = await tg.sendMessage(await ent(String(q.body.chat)), { message: q.body.text });
  const n = { ...norm(s), o: true }; remember(String(q.body.chat), [n]); r.json(n);
}));
app.post('/api/read', wrap(async (q, r) => { await tg.markAsRead(await ent(String(q.body.chat))); r.json({ ok: true }); }));

const avatars = new Map();
app.get('/api/avatar', wrap(async (q, r) => {
  const c = String(q.query.chat); let b = avatars.get(c);
  if (b === undefined) {
    const e = c === 'me' ? await tg.getMe() : await ent(c);
    b = await tg.downloadProfilePhoto(e, { isBig: false }).catch(() => null); b = b && b.length ? b : null; avatars.set(c, b);
  }
  if (!b) return r.sendStatus(404);
  r.set({ 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, max-age=86400' }).send(b);
}));

const media = new Map();
const toMp3 = (buf) => { if (!ffmpeg) return null; const x = spawnSync(ffmpeg, ['-i', 'pipe:0', '-vn', '-f', 'mp3', '-b:a', '64k', 'pipe:1'], { input: buf, maxBuffer: 80e6 }); return x.status === 0 ? x.stdout : null; };
app.get('/api/media', wrap(async (q, r) => {
  const c = String(q.query.chat), id = Number(q.query.id), key = c + ':' + id; let it = media.get(key);
  if (!it) {
    const [m] = await tg.getMessages(await ent(c), { ids: [id] });
    if (!m?.media) return r.sendStatus(404);
    let buf = await tg.downloadMedia(m), mime = norm(m).mime || 'image/jpeg';
    if (/ogg|opus/.test(mime)) { const mp3 = toMp3(buf); if (mp3) { buf = mp3; mime = 'audio/mpeg'; } } // iPhone не играет ogg
    it = { buf, mime }; media.set(key, it); if (media.size > 20) media.delete(media.keys().next().value);
  }
  const total = it.buf.length, rg = /bytes=(\d*)-(\d*)/.exec(q.headers.range || '');
  r.set({ 'Content-Type': it.mime, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, max-age=86400' });
  if (rg) { const s = rg[1] ? +rg[1] : 0, e = rg[2] ? Math.min(+rg[2], total - 1) : total - 1; r.status(206).set({ 'Content-Range': `bytes ${s}-${e}/${total}`, 'Content-Length': e - s + 1 }).end(it.buf.subarray(s, e + 1)); }
  else r.set('Content-Length', total).end(it.buf);
}));

const settings = () => ({ notifyDefault: db.notifyDefault, notify: db.notify });
app.get('/api/settings', (q, r) => r.json(settings()));
app.post('/api/settings', (q, r) => {
  const { notifyDefault, chat, mode } = q.body;
  if (typeof notifyDefault === 'boolean') db.notifyDefault = notifyDefault;
  if (chat) { if (mode === 'on' || mode === 'off') db.notify[chat] = mode; else delete db.notify[chat]; }
  persist(); r.json(settings());
});
app.post('/api/push', (q, r) => { const s = q.body.sub; if (s?.endpoint) { db.subs = [...db.subs.filter((x) => x.endpoint !== s.endpoint), s]; persist(); } r.json({ ok: true }); });
app.post('/api/logout', wrap(async (q, r) => {
  try { await tg.invoke(new Api.auth.LogOut()); } catch {}
  db.auth = null; tg = null; persist(); r.json({ ok: true });
}));

// ---------- WebSocket ----------
const server = http.createServer(app), wss = new WebSocketServer({ noServer: true });
server.on('upgrade', (req, socket, head) => {
  const u = new URL(req.url, 'http://x');
  if (u.pathname !== '/ws' || !okToken(u.searchParams.get('k'))) return socket.destroy();
  wss.handleUpgrade(req, socket, head, (ws) => {
    clients.add(ws); ws.vis = true;
    ws.on('message', (d) => { try { const j = JSON.parse(d); if (j.type === 'vis') ws.vis = !!j.v; } catch {} });
    ws.on('close', () => clients.delete(ws));
  });
});
setInterval(() => clients.forEach((w) => w.ping()), 25000);
server.listen(process.env.PORT || 3000, () => { console.log('Сервер запущен'); boot(); });
