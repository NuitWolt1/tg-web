import { useEffect, useMemo, useRef, useState } from 'react';
import { Api } from 'telegram';
import { NewMessage, Raw } from 'telegram/events';
import { getPeerId } from 'telegram/Utils';
import { clearSaved } from './tg.js';
import * as store from './store.js';
import Avatar from './Avatar.jsx';
import Media from './Media.jsx';
import Recorder from './Recorder.jsx';
import Stickers from './Stickers.jsx';

const timeOf = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const when = (d) => {
  if (!d) return '';
  const t = new Date(d?.getTime ? d.getTime() : d * 1000);
  return t.toDateString() === new Date().toDateString() ? t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : t.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
const IconUser = () => <svg {...ico}><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></svg>;
const NOGHOST = { ids: new Set(), recs: [] };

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
  const [toast, setToast] = useState('');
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
    const ds = await client.getDialogs({ limit: 60 });
    const list = ds.map((d) => ({
      id: String(d.id), entity: d.entity, title: d.title || 'Без названия', last: store.previewOf(d.message),
      date: d.message?.date, unread: d.unreadCount, readMax: d.dialog?.readOutboxMaxId ?? 0, user: d.entity?.className === 'User',
    }));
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
      else if (u instanceof Api.UpdateDeleteMessages) afterDelete(store.markDeleted(u.messages));
      else if (u instanceof Api.UpdateDeleteChannelMessages) afterDelete(store.markDeleted(u.messages, String(getPeerId(new Api.PeerChannel({ channelId: u.channelId })))));
    };
    const e1 = new NewMessage({});
    const e2 = new Raw({ types: [Api.UpdateReadHistoryOutbox, Api.UpdateUserTyping, Api.UpdateChatUserTyping, Api.UpdateChannelUserTyping, Api.UpdateDeleteMessages, Api.UpdateDeleteChannelMessages] });
    client.addEventHandler(onMsg, e1); client.addEventHandler(onRaw, e2);
    return () => { client.removeEventHandler(onMsg, e1); client.removeEventHandler(onRaw, e2); };
  }, []);

  useEffect(() => {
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

  const push = (sent) => { const p = { ...store.plain(sent), o: true }; keep(active.id, sent); store.remember(active.id, [p]); setMsgs((c) => (c.some((x) => x.id === p.id) ? c : [...c, p])); };
  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !active) return;
    setText('');
    try { push(await client.sendMessage(active.entity, { message: t })); } catch (err) { say(err.errorMessage || err.message); setText(t); }
  };
  const sendSticker = async (doc) => {
    setPickOpen(false);
    try { push(await client.sendFile(active.entity, { file: doc })); } catch (err) { say('Не удалось отправить стикер'); }
  };
  const sendRec = async ({ blob, mode, dur }) => {
    setRec(null);
    try {
      const round = mode === 'round', type = blob.type.split(';')[0] || (round ? 'video/mp4' : 'audio/mp4');
      const name = round ? 'round.' + (type.includes('mp4') ? 'mp4' : 'webm') : 'voice.' + (type.includes('mp4') ? 'm4a' : 'webm');
      const file = new File([blob], name, { type });
      const attributes = round
        ? [new Api.DocumentAttributeVideo({ roundMessage: true, duration: dur, w: 384, h: 384 })]
        : [new Api.DocumentAttributeAudio({ voice: true, duration: dur })];
      push(await client.sendFile(active.entity, { file, voiceNote: !round, videoNote: round, attributes }));
    } catch (err) { say('Не удалось отправить: ' + (err.errorMessage || err.message)); }
  };

  const logout = async () => {
    try { await client.invoke(new Api.auth.LogOut()); } catch {}
    store.clearStore(); clearSaved(); onLogout();
  };

  const shown = dialogs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  const readMax = dialogs.find((d) => d.id === active?.id)?.readMax ?? 0;
  const lastOut = [...all].reverse().find((m) => m.o && !ghost.ids.has(m.id))?.id;
  const isUser = active?.entity?.className === 'User';
  const notifOn = nt.all && permOk;

  return (
    <div className={'app' + (active ? ' open' : '')}>
      <aside>
        <header className="top">
          <h1 className="me">{me ? (me.username ? '@' + me.username : me.firstName) : '…'}</h1>
          <span className="logo"><Logo /></span>
        </header>
        <div className="bar" />
        {tab === 'chats' ? (<>
          <div className="search"><input placeholder="Найти чат" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          <ul>
            {shown.map((d) => (
              <li key={d.id} className={d.id === active?.id ? 'on' : ''} onClick={() => setActive(d)}>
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
            ))}
            {!shown.length && <li className="empty">Чатов не найдено</li>}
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
              return (
                <div key={m.id} className={'row ' + (m.o ? 'out' : 'in') + (gone ? ' gone' : '')}>
                  {gone && m.o && <span className="bin" title="Удалено">🗑️</span>}
                  <div className={'tape ' + (m.o ? 'out' : 'in') + (bare ? ' bare' : '')}>
                    {!m.o && !isUser && m.s && <i>{m.s}</i>}
                    <Media client={client} raw={raw.current.get(active.id + ':' + m.id)} m={{ ...m, gone }} ck={active.id} />
                    {m.t && <span>{m.t}</span>}
                    <footer>
                      {m.id === lastOut && read && <em>прочитано</em>}
                      {gone && <em className="del">удалено</em>}
                      <time>{timeOf(m.dt)}</time>
                      {m.o && !gone && <span className={'tick' + (read ? ' read' : '')}>{read ? '✓✓' : '✓'}</span>}
                    </footer>
                  </div>
                  {gone && !m.o && <span className="bin" title="Удалено">🗑️</span>}
                </div>
              );
            })}
            <div ref={endRef} />
          </div>
          {pickOpen && <Stickers client={client} onPick={sendSticker} />}
          <form className="composer" onSubmit={send}>
            <button type="button" className="ib" onClick={() => setPickOpen((p) => !p)} title="Стикеры">😊</button>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Сообщение" />
            {text.trim() ? <button>Отправить</button> : (<>
              <button type="button" className="ib" onClick={() => setRec('voice')} title="Голосовое">🎤</button>
              <button type="button" className="ib" onClick={() => setRec('round')} title="Видеосообщение">⭕</button>
            </>)}
          </form>
        </>) : <div className="blank">Выбери чат, чтобы начать</div>}
      </section>
      {rec && <Recorder mode={rec} onDone={sendRec} onCancel={() => setRec(null)} />}
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
