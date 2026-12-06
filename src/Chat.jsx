import { useEffect, useMemo, useRef, useState } from 'react';
import { Api } from 'telegram';
import { NewMessage, Raw } from 'telegram/events';
import { getPeerId } from 'telegram/Utils';
import { clearSaved } from './tg.js';
import * as store from './store.js';
import Avatar from './Avatar.jsx';

const timeOf = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const textOf = (m) => m.t || (m.mm ? '[медиа]' : '');
const preview = (m) => m?.message || (m?.media ? '[медиа]' : '');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const Dots = () => <span className="dots"><i /><i /><i /></span>;
const NOGHOST = { ids: new Set(), recs: [] };
const when = (d) => {
  if (!d) return '';
  const t = new Date(d?.getTime ? d.getTime() : d * 1000);
  return t.toDateString() === new Date().toDateString()
    ? t.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : t.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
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

export default function Chat({ client, onLogout }) {
  const [dialogs, setDialogs] = useState([]);
  const [active, setActive] = useState(null);
  const [tab, setTab] = useState('chats');
  const [me, setMe] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [ghost, setGhost] = useState(NOGHOST);
  const [delChats, setDelChats] = useState(() => store.chatsWithDeleted());
  const [typing, setTyping] = useState({});
  const [quiet, setQuietState] = useState(store.getQuiet);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const activeRef = useRef(null);
  const quietRef = useRef(quiet);
  const timers = useRef({});
  const endRef = useRef(null);
  activeRef.current = active;
  quietRef.current = quiet;

  const flagTyping = (id, on) => {
    clearTimeout(timers.current[id]);
    setTyping((t) => { const n = { ...t }; if (on) n[id] = 1; else delete n[id]; return n; });
    if (on) timers.current[id] = setTimeout(() => flagTyping(id, false), 6000);
  };

  const readIfLoud = (entity) => { if (!quietRef.current) client.markAsRead(entity).catch(() => {}); };

  const afterDelete = (changed) => {
    if (!changed.length) return;
    setDelChats(store.chatsWithDeleted());
    const a = activeRef.current;
    if (a && changed.includes(a.id)) setGhost(store.ghostsOf(a.id));
  };

  const loadDialogs = async () => {
    const ds = await client.getDialogs({ limit: 60 });
    const list = ds.map((d) => ({
      id: String(d.id), entity: d.entity, title: d.title || 'Без названия',
      last: preview(d.message), date: d.message?.date, unread: d.unreadCount, readMax: d.dialog?.readOutboxMaxId ?? 0,
    }));
    setDialogs(list);
    return list;
  };

  // Тихая сверка: что исчезло с момента прошлого визита, и пополнение архива свежими сообщениями
  const sync = async (list) => {
    for (const d of list.slice(0, 25)) {
      try {
        const live = await client.getMessages(d.entity, { limit: 40 });
        const liveIds = live.map((m) => m.id);
        const changed = [];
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
      } catch { /* пропускаем чат */ }
      await sleep(200);
    }
  };

  useEffect(() => {
    client.getMe().then(setMe).catch(() => {});
    loadDialogs().then(sync);
    const onMsg = (ev) => {
      const m = ev.message; const cid = String(m.chatId); const p = store.plain(m);
      store.remember(cid, [p]);
      flagTyping(cid, false);
      if (cid === activeRef.current?.id) {
        setMsgs((cur) => (cur.some((x) => x.id === p.id) ? cur : [...cur, p]));
        readIfLoud(activeRef.current.entity);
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
    client.addEventHandler(onMsg, e1);
    client.addEventHandler(onRaw, e2);
    return () => { client.removeEventHandler(onMsg, e1); client.removeEventHandler(onRaw, e2); };
  }, []);

  useEffect(() => {
    if (!active) return;
    setMsgs([]); setGhost(store.ghostsOf(active.id));
    client.getMessages(active.entity, { limit: 60 }).then((r) => {
      const p = [...r].reverse().map(store.plain);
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

  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !active) return;
    setText('');
    const sent = await client.sendMessage(active.entity, { message: t });
    const p = { ...store.plain(sent), o: true };
    store.remember(active.id, [p]);
    setMsgs((cur) => (cur.some((x) => x.id === p.id) ? cur : [...cur, p]));
  };

  const logout = async () => {
    try { await client.invoke(new Api.auth.LogOut()); } catch {}
    store.clearStore(); clearSaved(); onLogout();
  };

  const shown = dialogs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  const readMax = dialogs.find((d) => d.id === active?.id)?.readMax ?? 0;
  const lastOut = [...all].reverse().find((m) => m.o && !ghost.ids.has(m.id))?.id;
  const isUser = active?.entity?.className === 'User';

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
                  <b>{d.title}{delChats.has(d.id) && ' 🗑️'}</b>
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
            {me && <Avatar client={client} entity={me} id="me" title={me.firstName || '?'} size={108} />}
            <h2>{[me?.firstName, me?.lastName].filter(Boolean).join(' ')}</h2>
            <p>{me?.username ? '@' + me.username : 'username не задан'}</p>
            {me?.phone && <p>+{me.phone}</p>}
            <div className="cells">
              <button className="cell" onClick={toggleQuiet}>
                <span><b>Тихое чтение</b><small>Собеседник не видит, что ты прочитал</small></span>
                <i className={'sw' + (quiet ? ' on' : '')} />
              </button>
              <div className="cell">
                <span><b>Архив удалённых</b><small>{st.n} сообщений, чатов: {st.c}</small></span>
              </div>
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
            <button className={'chip' + (quiet ? ' on' : '')} onClick={toggleQuiet}
              title={quiet ? 'Тихое чтение: собеседник не увидит, что ты прочитал' : 'Сообщения помечаются прочитанными'}>
              {quiet ? '🤫 Тихо' : '👁 Видно'}
            </button>
          </header>
          <div className="msgs">
            {all.map((m) => {
              const gone = ghost.ids.has(m.id);
              const read = m.o && !gone && m.id <= readMax;
              return (
                <div key={m.id} className={'row ' + (m.o ? 'out' : 'in') + (gone ? ' gone' : '')}>
                  {gone && m.o && <span className="bin" title="Удалено">🗑️</span>}
                  <div className={'tape ' + (m.o ? 'out' : 'in')}>
                    {!m.o && !isUser && m.s && <i>{m.s}</i>}
                    <span>{textOf(m)}</span>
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
          <form className="composer" onSubmit={send}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Сообщение" />
            <button>Отправить</button>
          </form>
        </>) : <div className="blank">Выбери чат, чтобы начать</div>}
      </section>
    </div>
  );
}
