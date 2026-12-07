import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { Api } from 'telegram';
import { CustomFile } from 'telegram/client/uploads';
import { NewMessage, Raw } from 'telegram/events';
import { getPeerId } from 'telegram/Utils';
import { clearSaved } from './tg.js';
import * as store from './store.js';
import Avatar from './Avatar.jsx';
import Media from './Media.jsx';
import Recorder from './Recorder.jsx';
import Stickers from './Stickers.jsx';
import Rich from './Rich.jsx';

const timeOf = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const when = (d) => {
  if (!d) return '';
  const t = new Date(d?.getTime ? d.getTime() : d * 1000);
  return t.toDateString() === new Date().toDateString() ? t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const ENT = { b: Api.MessageEntityBold, i: Api.MessageEntityItalic, u: Api.MessageEntityUnderline, s: Api.MessageEntityStrike, m: Api.MessageEntityCode, sp: Api.MessageEntitySpoiler };
const FMT_MODES = [['off', 'Без стиля'], ['manual', 'Любые стили'], ['bold', 'Только жирным'], ['italic', 'Только курсивом']];
const STYLES = [['b', 'Жирный', 'f-b'], ['i', 'Курсив', 'f-i'], ['u', 'Подчёркнутый', 'f-u'], ['s', 'Зачёркнутый', 'f-s'], ['m', 'Моно', 'f-m'], ['sp', 'Скрытый', '']];
const stylesOf = (f) => (f.mode === 'bold' ? ['b'] : f.mode === 'italic' ? ['i'] : f.mode === 'manual' ? STYLES.map((x) => x[0]).filter((k) => f.on[k]) : []);
const previewStyle = (st) => ({
  fontWeight: st.includes('b') ? 700 : undefined,
  fontStyle: st.includes('i') ? 'italic' : undefined,
  textDecoration: [st.includes('u') && 'underline', st.includes('s') && 'line-through'].filter(Boolean).join(' ') || undefined,
  fontFamily: st.includes('m') ? 'ui-monospace, Menlo, monospace' : undefined,
});
const snip = (m) => (m.t || (m.k === 'sticker' ? 'Стикер' : m.k ? 'Вложение' : '')).slice(0, 80);
const SPAM_MAX = 500, DELAY_MIN = 100, DELAY_MAX = 60000;
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));
const REACTIONS = ['👍', '❤️', '🔥', '🎉', '😁', '😢', '👎'];
const nextReacts = (r = [], e, drop) => {
  const list = r.map((x) => (x.c ? { ...x, c: false, n: x.n - 1 } : x)).filter((x) => x.n > 0);
  if (!drop) {
    const i = list.findIndex((x) => x.e === e);
    if (i >= 0) list[i] = { ...list[i], n: list[i].n + 1, c: true }; else list.push({ e, n: 1, c: true });
  }
  return list.length ? list : undefined;
};
const floodText = (err) => (err.seconds ? 'Лимит Telegram. Подожди ' + err.seconds + ' с' : err.errorMessage || err.message);
const Dots = () => <span className="dots"><i /><i /><i /></span>;
const Logo = () => (
  <svg viewBox="0 0 48 48" width="34" height="34" aria-label="Логотип">
    <defs><linearGradient id="lg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" style={{ stopColor: 'var(--c1)' }} /><stop offset=".5" style={{ stopColor: 'var(--c2)' }} /><stop offset="1" style={{ stopColor: 'var(--c3)' }} />
    </linearGradient></defs>
    <circle cx="24" cy="24" r="20" fill="none" stroke="url(#lg)" strokeWidth="3" />
    <path d="M14.5 25.5 33.5 17l-5.5 15.5-4.5-5.5z" fill="url(#lg)" />
  </svg>
);
const ico = { width: 18, height: 18, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' };
const IconChat = () => <svg {...ico}><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" /></svg>;
const IconTools = () => <svg {...ico}><path d="M4 6h8M18 6h2M4 12h2M12 12h8M4 18h10M20 18h0" /><circle cx="15" cy="6" r="2.4" /><circle cx="9" cy="12" r="2.4" /><circle cx="17" cy="18" r="2.4" /></svg>;
const IconUser = () => <svg {...ico}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
const NOGHOST = { ids: new Set(), recs: [] };
// id чата в том же виде, в каком его отдаёт список диалогов
const eid = (e) => (e.className === 'User' ? String(e.id) : e.className === 'Channel' ? '-100' + e.id : '-' + e.id);
const pid = (p) => (p?.userId != null ? String(p.userId) : p?.chatId != null ? '-' + p.chatId : p?.channelId != null ? '-100' + p.channelId : null);
const nameOf = (e) => e.title || [e.firstName, e.lastName].filter(Boolean).join(' ') || e.username || 'Без имени';
const kindLabel = (e) => (e.bot ? 'бот' : e.className === 'User' ? 'пользователь' : e.broadcast ? 'канал' : 'группа');
// правила папок Telegram: явно добавленные чаты, затем типы чатов и исключения
const inFolder = (d, f) => {
  if ([...(f.includePeers || []), ...(f.pinnedPeers || [])].some((p) => pid(p) === d.id)) return true;
  if ((f.excludePeers || []).some((p) => pid(p) === d.id)) return false;
  const byType = (f.contacts && d.kind === 'user' && d.contact) || (f.nonContacts && d.kind === 'user' && !d.contact)
    || (f.groups && d.kind === 'group') || (f.broadcasts && d.kind === 'channel') || (f.bots && d.kind === 'bot');
  if (!byType) return false;
  if (f.excludeMuted && d.muted) return false;
  if (f.excludeRead && !d.unread && !d.mark) return false;
  if (f.excludeArchived && d.archived) return false;
  return true;
};

const notify = async (title, body, tag) => {
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) await reg.showNotification(title, { body, icon: '/icon-192.png', tag, renotify: true });
    else new Notification(title, { body, tag });
  } catch {}
};

export default function Chat({ client, onLogout }) {
  const [dialogs, setDialogs] = useState([]);
  const [active, setActive] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [ghost, setGhost] = useState(NOGHOST);
  const [delChats, setDelChats] = useState(() => store.chatsWithDeleted());
  const [tab, setTab] = useState('chats');
  const [me, setMe] = useState(null);
  const [typing, setTyping] = useState({});
  const [quiet, setQuietState] = useState(store.getQuiet);
  const [nt, setNt] = useState(store.getNotif);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [pickOpen, setPickOpen] = useState(false);
  const [rec, setRec] = useState(null);
  const [rs, setRs] = useState(store.getRound);
  const [fmt, setFmt] = useState(store.getFmt);
  const [spam, setSpam] = useState(store.getSpam);
  const [spamState, setSpamState] = useState(null);
  const [tools, setTools] = useState(false);
  const [rx, setRx] = useState(null);
  const [rxList, setRxList] = useState(REACTIONS);
  const spamRef = useRef(null);
  const inputRef = useRef(null);
  const [replyTo, setReplyTo] = useState(null);
  const [editing, setEditing] = useState(null);
  const [silent, setSilentState] = useState(store.getSilent);
  const fileRef = useRef(null);
  const [toast, setToast] = useState('');
  const [folders, setFolders] = useState([]);
  const [folder, setFolder] = useState('all');
  const [people, setPeople] = useState([]);
  const [hits, setHits] = useState([]);
  const [searching, setSearching] = useState(false);
  const searchTok = useRef(0);
  const activeRef = useRef(null), quietRef = useRef(quiet), ntRef = useRef(nt), dialogsRef = useRef([]);
  const raw = useRef(new Map()), timers = useRef({}), endRef = useRef(null);
  activeRef.current = active; quietRef.current = quiet; ntRef.current = nt; dialogsRef.current = dialogs;

  const say = (t) => { setToast(t); setTimeout(() => setToast(''), 4500); };
  const flagTyping = (id, on) => {
    clearTimeout(timers.current[id]);
    setTyping((t) => { const n = { ...t }; if (on) n[id] = 1; else delete n[id]; return n; });
    if (on) timers.current[id] = setTimeout(() => flagTyping(id, false), 6000);
  };
  const readIfLoud = (entity) => { if (!quietRef.current) client.markAsRead(entity).catch(() => {}); };
  const isOn = (c) => { const n = ntRef.current, m = n.mode[c]; return m === 'on' || (m !== 'off' && n.all); };
  const afterDelete = (changed) => {
    if (!changed.length) return;
    setDelChats(store.chatsWithDeleted());
    const a = activeRef.current;
    if (a && changed.includes(a.id)) setGhost(store.ghostsOf(a.id));
  };
  const keep = (cid, m) => raw.current.set(cid + ':' + m.id, m);

  const loadDialogs = async () => {
    const ds = await client.getDialogs({ limit: 100 });
    const list = ds.map((d) => {
      const en = d.entity;
      return {
        id: String(d.id), entity: en, title: d.title || 'Без названия', last: store.previewOf(d.message),
        date: d.message?.date, unread: d.unreadCount, readMax: d.dialog?.readOutboxMaxId ?? 0, user: en?.className === 'User',
        username: en?.username || '', kind: en?.className === 'User' ? (en.bot ? 'bot' : 'user') : en?.broadcast ? 'channel' : 'group',
        contact: !!en?.contact, muted: (d.dialog?.notifySettings?.muteUntil || 0) > Date.now() / 1000, archived: !!d.archived, mark: !!d.dialog?.unreadMark,
      };
    });
    setDialogs(list);
    return list;
  };

  const sync = async (list) => {
    for (const d of list.slice(0, 25)) {
      try {
        const live = await client.getMessages(d.entity, { limit: 40 });
        const liveIds = live.map((m) => m.id), changed = [];
        if (store.reconcile(d.id, liveIds)) changed.push(d.id);
        const lo = liveIds.length ? Math.min(...liveIds) : Infinity;
        const old = store.storedIds(d.id, 100).filter((id) => id < lo);
        if (old.length) {
          const r = await client.getMessages(d.entity, { ids: old });
          if (r.length === old.length) {
            const gone = old.filter((id, i) => !r[i] || r[i].className === 'MessageEmpty');
            if (gone.length && !(gone.length === old.length && old.length >= 5) && store.markDeleted(gone, d.id).length) changed.push(d.id);
          }
        }
        store.remember(d.id, live.map(store.plain));
        afterDelete(changed);
      } catch {}
      await sleep(200);
    }
  };

  useEffect(() => {
    client.getMe().then(setMe).catch(() => {});
    client.invoke(new Api.messages.GetDialogFilters()).then((r) => {
      const arr = Array.isArray(r) ? r : r.filters || [];
      setFolders(arr.filter((f) => f.className === 'DialogFilter' || f.className === 'DialogFilterChatlist')
        .map((f) => ({ id: String(f.id), title: typeof f.title === 'string' ? f.title : f.title?.text || 'Папка', f })));
    }).catch(() => {});
    client.invoke(new Api.messages.GetAvailableReactions({ hash: 0 })).then((r) => {
      const list = (r.reactions || []).filter((x) => !x.inactive && !x.premium).map((x) => x.reaction).slice(0, 24);
      if (list.length) setRxList(list);
    }).catch(() => {});
    loadDialogs().then(sync);
    const onMsg = (ev) => {
      const m = ev.message, cid = String(m.chatId), p = store.plain(m);
      store.remember(cid, [p]); keep(cid, m);
      flagTyping(cid, false);
      if (cid === activeRef.current?.id) { setMsgs((cur) => (cur.some((x) => x.id === p.id) ? cur : [...cur, p])); readIfLoud(activeRef.current.entity); }
      if (!m.out && typeof Notification !== 'undefined' && Notification.permission === 'granted' && isOn(cid) && (document.hidden || cid !== activeRef.current?.id)) {
        const d = dialogsRef.current.find((x) => x.id === cid);
        const who = d && !d.user && p.s ? p.s + ': ' : '';
        notify(d?.title || 'Новое сообщение', who + (p.t || (p.k === 'sticker' ? (p.e || '') + ' Стикер' : store.LABEL[p.k] || '')), cid);
      }
      loadDialogs();
    };
    const onRaw = (u) => {
      const stop = (a) => !(a instanceof Api.SendMessageCancelAction);
      if (u instanceof Api.UpdateReadHistoryOutbox) {
        const id = String(getPeerId(u.peer));
        setDialogs((ds) => ds.map((d) => (d.id === id ? { ...d, readMax: u.maxId } : d)));
      } else if (u instanceof Api.UpdateUserTyping) flagTyping(String(u.userId), stop(u.action));
      else if (u instanceof Api.UpdateChatUserTyping) flagTyping(String(getPeerId(new Api.PeerChat({ chatId: u.chatId }))), stop(u.action));
      else if (u instanceof Api.UpdateChannelUserTyping) flagTyping(String(getPeerId(new Api.PeerChannel({ channelId: u.channelId }))), stop(u.action));
      else if (u instanceof Api.UpdateMessageReactions) putReacts(String(getPeerId(u.peer)), u.msgId, store.reactsOf(u.reactions));
      else if ((u instanceof Api.UpdateEditMessage || u instanceof Api.UpdateEditChannelMessage) && u.message?.className === 'Message') putEdit(String(getPeerId(u.message.peerId)), store.plain(u.message));
      else if (u instanceof Api.UpdateDeleteMessages) afterDelete(store.markDeleted(u.messages));
      else if (u instanceof Api.UpdateDeleteChannelMessages) afterDelete(store.markDeleted(u.messages, String(getPeerId(new Api.PeerChannel({ channelId: u.channelId })))));
    };
    const e1 = new NewMessage({});
    const e2 = new Raw({ types: [Api.UpdateReadHistoryOutbox, Api.UpdateUserTyping, Api.UpdateChatUserTyping, Api.UpdateChannelUserTyping, Api.UpdateDeleteMessages, Api.UpdateDeleteChannelMessages, Api.UpdateMessageReactions, Api.UpdateEditMessage, Api.UpdateEditChannelMessage] });
    client.addEventHandler(onMsg, e1); client.addEventHandler(onRaw, e2);
    return () => { client.removeEventHandler(onMsg, e1); client.removeEventHandler(onRaw, e2); };
  }, []);

  useEffect(() => {
    stopSpam(); cancelCtx(); setRx(null);
    if (!active) return;
    setMsgs([]); setGhost(store.ghostsOf(active.id));
    client.getMessages(active.entity, { limit: 60 }).then((r) => {
      const rev = [...r].reverse(); rev.forEach((m) => keep(active.id, m));
      const p = rev.map(store.plain);
      if (store.reconcile(active.id, p.map((x) => x.id))) afterDelete([active.id]);
      store.remember(active.id, p);
      setMsgs(p); setGhost(store.ghostsOf(active.id));
      readIfLoud(active.entity);
    });
  }, [active?.id]);

  const all = useMemo(() => {
    const have = new Set(msgs.map((m) => m.id));
    return [...msgs, ...ghost.recs.filter((g) => !have.has(g.id))].sort((a, b) => a.dt - b.dt || a.id - b.id);
  }, [msgs, ghost]);
  useEffect(() => { endRef.current?.scrollIntoView(); }, [all]);

  // глубокий поиск: люди и каналы (по имени и @username) плюс сообщения по всем чатам
  useEffect(() => {
    const t = q.trim().replace(/^@/, '');
    const tok = ++searchTok.current;
    if (t.length < 2) { setPeople([]); setHits([]); setSearching(false); return; }
    setSearching(true);
    const h = setTimeout(async () => {
      let pe = [], hi = [];
      try {
        const r = await client.invoke(new Api.contacts.Search({ q: t, limit: 25 }));
        pe = [...(r.users || []), ...(r.chats || [])].filter((e) => !/Empty|Forbidden/.test(e.className) && (e.title || e.firstName || e.username));
      } catch {}
      try {
        const r = await client.invoke(new Api.messages.SearchGlobal({ q: t, filter: new Api.InputMessagesFilterEmpty(), minDate: 0, maxDate: 0, offsetRate: 0, offsetPeer: new Api.InputPeerEmpty(), offsetId: 0, limit: 20 }));
        const map = new Map([...(r.users || []), ...(r.chats || [])].filter((e) => e.className).map((e) => [eid(e), e]));
        hi = (r.messages || []).filter((m) => m.message).map((m) => ({ m, e: map.get(pid(m.peerId)) })).filter((x) => x.e);
      } catch {}
      if (tok === searchTok.current) { setPeople(pe); setHits(hi); setSearching(false); }
    }, 450);
    return () => clearTimeout(h);
  }, [q]);
  const openEntity = (e) => {
    const id = eid(e);
    setActive(dialogs.find((d) => d.id === id) || { id, entity: e, title: nameOf(e), last: '', user: e.className === 'User', readMax: 0 });
    setQ('');
  };

  const toggleQuiet = () => {
    const v = !quiet; setQuietState(v); store.setQuiet(v);
    if (!v && active) client.markAsRead(active.entity).catch(() => {});
  };
  const saveNt = (v) => { setNt(v); store.setNotif(v); };
  const permOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const toggleNotif = async () => {
    if (nt.all) return saveNt({ ...nt, all: false });
    if (typeof Notification === 'undefined') return say('Уведомления недоступны. На iPhone добавь сайт на экран «Домой» (iOS 16.4+)');
    if ((await Notification.requestPermission()) !== 'granted') return say('Разрешение на уведомления не выдано');
    await navigator.serviceWorker?.register('/sw.js').catch(() => {});
    saveNt({ ...nt, all: true });
  };
  const chatOn = active && isOn(active.id);
  const toggleChat = () => {
    if (!chatOn && !permOk) say('Сначала включи уведомления в профиле');
    saveNt({ ...nt, mode: { ...nt.mode, [active.id]: chatOn ? 'off' : 'on' } });
  };

  const push = (sent, chat = active) => {
    const p = { ...store.plain(sent), o: true };
    keep(chat.id, sent); store.remember(chat.id, [p]);
    if (activeRef.current?.id === chat.id) setMsgs((c) => (c.some((x) => x.id === p.id) ? c : [...c, p]));
  };
  const entsFor = (st, len) => (st.length ? st.map((k) => new ENT[k]({ offset: 0, length: len })) : undefined);
  const sendText = (chat, t, st, replyId) => client.sendMessage(chat.entity, { message: t, formattingEntities: entsFor(st, t.length), silent: silent || undefined, replyTo: replyId });
  const saveSilent = (v) => { setSilentState(v); store.setSilent(v); };
  const saveFmt = (v) => { setFmt(v); store.setFmt(v); };
  const saveSpam = (v) => { setSpam(v); store.setSpam(v); };
  const toggleStyle = (k) => {
    const on = { ...fmt.on };
    if (on[k]) delete on[k];
    else { if (k === 'm') Object.keys(on).forEach((x) => delete on[x]); else delete on.m; on[k] = true; }
    saveFmt({ ...fmt, on });
  };
  function stopSpam() {
    if (spamRef.current) spamRef.current.stop = true;
    spamRef.current = null; setSpamState(null);
  }
  const runSpam = async () => {
    const t = text.trim();
    if (!active) return;
    if (!t) return say('Введи текст сообщения в поле ввода');
    const total = clamp(spam.count, 1, SPAM_MAX), delay = clamp(spam.delay, DELAY_MIN, DELAY_MAX);
    const chat = active, st = stylesOf(fmt), job = { stop: false };
    saveSpam({ count: total, delay });
    spamRef.current = job; setSpamState({ done: 0, total });
    let sent = 0;
    while (sent < total && !job.stop) {
      try { push(await sendText(chat, t, st), chat); } catch (err) { say(floodText(err)); break; }
      sent += 1;
      if (!job.stop) setSpamState({ done: sent, total });
      if (sent < total) await sleep(delay);
    }
    if (spamRef.current === job) { spamRef.current = null; setSpamState(null); }
  };
  function putReacts(cid, id, r) {
    store.patch(cid, id, { r });
    if (activeRef.current?.id === cid) setMsgs((c) => c.map((x) => (x.id === id ? { ...x, r } : x)));
  }
  const react = async (m, e) => {
    const chat = active, drop = (m.r || []).some((x) => x.c && x.e === e);
    setRx(null);
    try {
      await client.invoke(new Api.messages.SendReaction({ peer: chat.entity, msgId: m.id, reaction: drop ? [] : [new Api.ReactionEmoji({ emoticon: e })] }));
      putReacts(chat.id, m.id, nextReacts(m.r, e, drop));
    } catch (err) { say(err.errorMessage === 'REACTION_INVALID' ? 'Эта реакция недоступна в этом чате' : err.errorMessage || err.message); }
  };
  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !active) return;
    if (editing) return saveEdit(t);
    const rt = replyTo;
    setText(''); setReplyTo(null);
    try { push(await sendText(active, t, stylesOf(fmt), rt?.id)); } catch (err) { say(err.errorMessage || err.message); setText(t); setReplyTo(rt); }
  };
  function cancelCtx() {
    setReplyTo(null);
    if (editing) { setEditing(null); setText(''); }
  }
  function putEdit(cid, p) {
    const f = { t: p.t, en: p.en, r: p.r };
    store.patch(cid, p.id, f);
    if (activeRef.current?.id === cid) setMsgs((c) => c.map((x) => (x.id === p.id ? { ...x, ...f } : x)));
  }
  const focusInput = () => setTimeout(() => inputRef.current?.focus(), 0);
  const startReply = (m) => { setRx(null); setEditing(null); setReplyTo({ id: m.id, t: snip(m), who: m.o ? 'Вы' : m.s || active.title }); focusInput(); };
  const startEdit = (m) => { setRx(null); setReplyTo(null); setEditing(m); setText(m.t); focusInput(); };
  const saveEdit = async (t) => {
    const chat = active, m = editing;
    try {
      const res = await client.editMessage(chat.entity, { message: m.id, text: t, formattingEntities: entsFor(stylesOf(fmt), t.length) });
      putEdit(chat.id, store.plain(res));
      setEditing(null); setText('');
    } catch (err) { say(err.errorMessage === 'MESSAGE_NOT_MODIFIED' ? 'Текст не изменился' : err.errorMessage || err.message); }
  };
  const copyText = async (m) => {
    setRx(null);
    try { await navigator.clipboard.writeText(m.t); say('Скопировано'); } catch { say('Не удалось скопировать'); }
  };
  const remove = async (m) => {
    const chat = active;
    setRx(null);
    try {
      await client.deleteMessages(chat.entity, [m.id], { revoke: !!m.o });
      afterDelete(store.markDeleted([m.id], chat.id));
    } catch (err) { say(err.errorMessage || err.message); }
  };
  const sendSticker = async (doc) => {
    setPickOpen(false);
    try { push(await client.sendFile(active.entity, { file: doc })); } catch (err) { say('Не удалось отправить стикер'); }
  };
  const saveRs = (v) => { setRs(v); store.setRound(v); };
  const pickFile = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f || !active) return;
    try {
      say('Отправляю…');
      const buf = Buffer.from(await f.arrayBuffer());
      push(await client.sendFile(active.entity, { file: new CustomFile(f.name || 'file', buf.length, '', buf), caption: text.trim() || undefined, formattingEntities: text.trim() ? entsFor(stylesOf(fmt), text.trim().length) : undefined }));
      setText(''); setToast('');
    } catch (err) { say('Не удалось отправить: ' + (err.errorMessage || err.message)); }
  };
  const sendRec = async ({ blob, mode, dur, res }) => {
    setRec(null);
    try {
      const round = mode === 'round', type = blob.type.split(';')[0] || (round ? 'video/mp4' : 'audio/mp4');
      const name = round ? 'round.' + (type.includes('mp4') ? 'mp4' : 'webm') : 'voice.' + (type.includes('mp4') ? 'm4a' : 'webm');
      const buf = Buffer.from(await blob.arrayBuffer());
      const file = new CustomFile(name, buf.length, '', buf);
      const attributes = round
        ? [new Api.DocumentAttributeVideo({ roundMessage: true, duration: dur, w: res, h: res })]
        : [new Api.DocumentAttributeAudio({ voice: true, duration: dur })];
      push(await client.sendFile(active.entity, { file, voiceNote: !round, videoNote: round, attributes }));
    } catch (err) { say('Не удалось отправить: ' + (err.errorMessage || err.message)); }
  };

  const logout = async () => {
    try { await client.invoke(new Api.auth.LogOut()); } catch {}
    store.clearStore(); clearSaved(); onLogout();
  };

  const searchOn = q.trim().length >= 2;
  const qs = q.trim().toLowerCase().replace(/^@/, '');
  const curFolder = folders.find((f) => f.id === folder);
  const shown = searchOn
    ? dialogs.filter((d) => d.title.toLowerCase().includes(qs) || d.username.toLowerCase().includes(qs))
    : dialogs.filter((d) => !curFolder || inFolder(d, curFolder.f));
  const folderTabs = folders.map((f) => ({ ...f, unread: dialogs.filter((d) => inFolder(d, f.f)).reduce((a, d) => a + (d.unread || 0), 0) }));
  const knownIds = new Set(dialogs.map((d) => d.id));
  const peopleShown = people.filter((e) => !knownIds.has(eid(e)));
  const row = (d) => (
    <li key={d.id} className={d.id === active?.id ? 'on' : ''} onClick={() => { setActive(d); if (searchOn) setQ(''); }}>
      <Avatar client={client} entity={d.entity} id={d.id} title={d.title} size={56} />
      <span className="meta">
        <b>{d.title}{delChats.has(d.id) && ' 🗑️'}{nt.mode[d.id] === 'off' && ' 🔕'}</b>
        {typing[d.id] ? <small className="typing">печатает <Dots /></small> : <small>{d.last}</small>}
      </span>
      <span className="side">
        <time>{when(d.date)}</time>
        {d.unread > 0 && <span className="badge">{d.unread}</span>}
      </span>
    </li>
  );
  const readMax = dialogs.find((d) => d.id === active?.id)?.readMax ?? 0;
  const lastOut = [...all].reverse().find((m) => m.o && !ghost.ids.has(m.id))?.id;
  const isUser = active?.entity?.className === 'User';
  const notifOn = nt.all && permOk;
  const byId = new Map(all.map((x) => [x.id, x]));

  return (
    <div className={'app' + (active ? ' open' : '')}>
      <aside>
        <header className="top">
          <h1 className="me">{me ? (me.username ? '@' + me.username : me.firstName) : '…'}</h1>
          <span className="logo"><Logo /></span>
        </header>
        <div className="bar" />
        {tab === 'chats' ? (<>
          <div className="search"><input placeholder="Чаты, @username, сообщения" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!searchOn && folders.length > 0 && (
            <div className="folders">
              <button className={folder === 'all' ? 'on' : ''} onClick={() => setFolder('all')}>Все</button>
              {folderTabs.map((f) => (
                <button key={f.id} className={folder === f.id ? 'on' : ''} onClick={() => setFolder(f.id)}>{f.title}{f.unread > 0 && <i>{f.unread}</i>}</button>
              ))}
            </div>
          )}
          <ul>
            {searchOn && shown.length > 0 && <li className="hd">Чаты</li>}
            {shown.map(row)}
            {searchOn && peopleShown.length > 0 && <li className="hd">Люди и каналы</li>}
            {searchOn && peopleShown.map((e) => (
              <li key={'p' + eid(e)} onClick={() => openEntity(e)}>
                <Avatar client={client} entity={e} id={eid(e)} title={nameOf(e)} size={56} />
                <span className="meta"><b>{nameOf(e)}</b><small>{kindLabel(e)}{e.username && ' @' + e.username}</small></span>
              </li>
            ))}
            {searchOn && hits.length > 0 && <li className="hd">Сообщения</li>}
            {searchOn && hits.map((h) => (
              <li key={'m' + eid(h.e) + h.m.id} onClick={() => openEntity(h.e)}>
                <Avatar client={client} entity={h.e} id={eid(h.e)} title={nameOf(h.e)} size={56} />
                <span className="meta"><b>{nameOf(h.e)}</b><small>{h.m.message}</small></span>
                <span className="side"><time>{when(h.m.date)}</time></span>
              </li>
            ))}
            {searchOn && searching && <li className="empty">Ищу…</li>}
            {searchOn && !searching && !shown.length && !peopleShown.length && !hits.length && <li className="empty">Ничего не найдено</li>}
            {!searchOn && !shown.length && <li className="empty">Чатов не найдено</li>}
          </ul>
        </>) : (() => { const st = store.deletedStats(); return (
          <div className="profile">
            <Avatar client={client} entity={me} id="me" title={me?.firstName || '?'} size={108} />
            <h2>{[me?.firstName, me?.lastName].filter(Boolean).join(' ')}</h2>
            <p>{me?.username ? '@' + me.username : 'username не задан'}</p>
            {me?.phone && <p>+{me.phone}</p>}
            <div className="cells">
              <button className="cell" onClick={toggleNotif}>
                <span><b>Уведомления</b><small>Работают, пока приложение открыто или только свёрнуто</small></span>
                <i className={'sw' + (notifOn ? ' on' : '')} />
              </button>
              <button className="cell" onClick={toggleQuiet}>
                <span><b>Тихое чтение</b><small>Собеседник не видит, что ты прочитал</small></span>
                <i className={'sw' + (quiet ? ' on' : '')} />
              </button>
              <div className="cell col">
                <span><b>Видеосообщения</b><small>Качество и частота кадров кружка. Чем выше, тем тяжелее файл</small></span>
                <div className="pills">
                  {[144, 240, 360, 480, 720, 1080].map((r) => <button key={r} className={rs.res === r ? 'on' : ''} onClick={() => saveRs({ ...rs, res: r })}>{r}p</button>)}
                </div>
                <label className="rng"><span>Частота кадров</span><b>{rs.fps} к/с</b>
                  <input type="range" min="1" max="60" value={rs.fps} onChange={(e) => saveRs({ ...rs, fps: +e.target.value })} />
                </label>
              </div>
              <div className="cell"><span><b>Архив удалённых</b><small>{st.n} сообщений, чатов: {st.c}</small></span></div>
            </div>
            <button className="danger" onClick={logout}>Выйти из аккаунта</button>
          </div>); })()}
        <nav className="tabs">
          <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}><IconChat />Чаты</button>
          <button className={tab === 'profile' ? 'on' : ''} onClick={() => setTab('profile')}><IconUser />Профиль</button>
        </nav>
      </aside>
      <section className="desk">
        {active ? (<>
          <header>
            <button className="ghost back" onClick={() => setActive(null)}>Назад</button>
            <Avatar client={client} entity={active.entity} id={active.id} title={active.title} size={40} />
            <span className="meta">
              <b className="title">{active.title}</b>
              {typing[active.id] && <small className="typing">печатает <Dots /></small>}
            </span>
            <button className="chip bell" onClick={toggleChat} title="Уведомления этого чата">{chatOn ? '🔔' : '🔕'}</button>
            <button className={'chip' + (quiet ? ' on' : '')} onClick={toggleQuiet}>{quiet ? '🤫 Тихо' : '👁 Видно'}</button>
          </header>
          <div className="msgs">
            {all.map((m) => {
              const gone = ghost.ids.has(m.id), read = m.o && !gone && m.id <= readMax, bare = (m.k === 'sticker' || m.k === 'round') && !gone;
              const qt = m.rp ? byId.get(m.rp) : null;
              const tapMsg = (ev) => {
                if (gone || ev.target.closest('a, button, audio, video, input, .pic, .spoiler:not(.open)')) return;
                setRx((c) => (c === m.id ? null : m.id));
              };
              return (
                <Fragment key={m.id}>
                  <div className={'row ' + (m.o ? 'out' : 'in') + (gone ? ' gone' : '')}>
                    {gone && m.o && <span className="bin" title="Удалено">🗑️</span>}
                    <div className={'tape ' + (m.o ? 'out' : 'in') + (bare ? ' bare' : '')} onClick={tapMsg}>
                      {!m.o && !isUser && m.s && <i>{m.s}</i>}
                      {qt && <div className="quote"><b>{qt.o ? 'Вы' : qt.s || active.title}</b><small>{snip(qt)}</small></div>}
                      <Media client={client} raw={raw.current.get(active.id + ':' + m.id)} m={{ ...m, gone }} ck={active.id} />
                      {m.t && <span><Rich t={m.t} en={m.en} /></span>}
                      {m.r && !gone && (
                        <div className="rx">
                          {m.r.map((x) => <button type="button" key={x.e} className={'rc' + (x.c ? ' me' : '')} onClick={() => react(m, x.e)}>{x.e} {x.n}</button>)}
                        </div>
                      )}
                      <footer>
                        {m.id === lastOut && read && <em>прочитано</em>}
                        {gone && <em className="del">удалено</em>}
                        <time>{timeOf(m.dt)}</time>
                        {m.o && !gone && <span className={'tick' + (read ? ' read' : '')}>{read ? '✓✓' : '✓'}</span>}
                      </footer>
                    </div>
                    {gone && !m.o && <span className="bin" title="Удалено">🗑️</span>}
                  </div>
                  {rx === m.id && (
                    <div className={'menu ' + (m.o ? 'out' : 'in')} ref={(el) => el?.scrollIntoView({ block: 'nearest' })}>
                      <div className="rxbar">
                        {rxList.map((e) => <button type="button" key={e} className={(m.r || []).some((x) => x.c && x.e === e) ? 'on' : ''} onClick={() => react(m, e)}>{e}</button>)}
                      </div>
                      <div className="acts">
                        <button type="button" onClick={() => startReply(m)}>Ответить</button>
                        {m.t && <button type="button" onClick={() => copyText(m)}>Копировать</button>}
                        {m.o && m.t && <button type="button" onClick={() => startEdit(m)}>Изменить</button>}
                        {(m.o || isUser) && <button type="button" className="del" onClick={() => remove(m)}>{m.o ? 'Удалить у всех' : 'Удалить у меня'}</button>}
                      </div>
                    </div>
                  )}
                </Fragment>
              );
            })}
            <div ref={endRef} />
          </div>
          {pickOpen && <Stickers client={client} onPick={sendSticker} />}
          {tools && (
            <div className="tools">
              <div className="tgroup">
                <b>Форматирование</b>
                <div className="pills">
                  {FMT_MODES.map(([k, l]) => <button type="button" key={k} className={fmt.mode === k ? 'on' : ''} onClick={() => saveFmt({ ...fmt, mode: k })}>{l}</button>)}
                </div>
                {fmt.mode === 'manual' && (
                  <div className="pills">
                    {STYLES.map(([k, l, c]) => <button type="button" key={k} className={c + (fmt.on[k] ? ' on' : '')} onClick={() => toggleStyle(k)}>{l}</button>)}
                  </div>
                )}
              </div>
              <div className="tgroup">
                <b>Уведомление получателю</b>
                <div className="pills">
                  {[[false, 'Обычное'], [true, 'Без звука']].map(([v, l]) => <button type="button" key={l} className={silent === v ? 'on' : ''} onClick={() => saveSilent(v)}>{l}</button>)}
                </div>
              </div>
              <div className="tgroup">
                <b>Спам</b>
                <div className="two">
                  <label><span>Количество</span>
                    <input type="number" inputMode="numeric" min="1" max={SPAM_MAX} value={spam.count} disabled={!!spamState} onChange={(e) => saveSpam({ ...spam, count: e.target.value })} />
                  </label>
                  <label><span>Задержка, мс</span>
                    <input type="number" inputMode="numeric" min={DELAY_MIN} max={DELAY_MAX} step="100" value={spam.delay} disabled={!!spamState} onChange={(e) => saveSpam({ ...spam, delay: e.target.value })} />
                  </label>
                </div>
                {spamState
                  ? <button type="button" className="danger" onClick={stopSpam}>Остановить: отправлено {spamState.done} из {spamState.total}</button>
                  : <button type="button" onClick={runSpam}>Запустить</button>}
                <small>Текст берётся из поля ввода. Количество от 1 до {SPAM_MAX}, задержка от {DELAY_MIN} мс. При ограничении Telegram отправка остановится</small>
              </div>
            </div>
          )}
          {(replyTo || editing) && (
            <div className="ctx">
              <span><b>{editing ? 'Изменение сообщения' : 'Ответ: ' + replyTo.who}</b><small>{editing ? snip(editing) : replyTo.t}</small></span>
              <button type="button" className="ghost" onClick={cancelCtx}>Отмена</button>
            </div>
          )}
          <form className="composer" onSubmit={send}>
            <button type="button" className="ib" onClick={() => setPickOpen((p) => !p)} title="Стикеры">😊</button>
            <button type="button" className="ib" onClick={() => fileRef.current?.click()} title="Фото и файлы">📎</button>
            <button type="button" className={'ib' + (tools || spamState || fmt.mode !== 'off' ? ' act' : '')} onClick={() => setTools((v) => !v)} title="Форматирование и спам"><IconTools /></button>
            <input ref={fileRef} type="file" accept="image/*,video/*" hidden onChange={pickFile} />
            <input ref={inputRef} value={text} style={previewStyle(stylesOf(fmt))} onChange={(e) => setText(e.target.value)} placeholder="Сообщение" />
            {text.trim() ? <button>Отправить</button> : (<>
              <button type="button" className="ib" onClick={() => setRec('voice')} title="Голосовое">🎤</button>
              <button type="button" className="ib" onClick={() => setRec('round')} title="Видеосообщение">⭕</button>
            </>)}
          </form>
        </>) : <div className="blank">Выбери чат, чтобы начать</div>}
      </section>
      {rec && <Recorder mode={rec} opts={rs} onDone={sendRec} onCancel={() => setRec(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
