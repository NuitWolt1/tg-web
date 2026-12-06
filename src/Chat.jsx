import { useEffect, useRef, useState } from 'react';
import { Api } from 'telegram';
import { NewMessage, Raw } from 'telegram/events';
import { getPeerId } from 'telegram/Utils';
import { clearSaved } from './tg.js';
import Avatar from './Avatar.jsx';

const timeOf = (d) => new Date(d?.getTime ? d.getTime() : d * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const textOf = (m) => m.message || (m.media ? '[медиа]' : m.action ? '[служебное]' : '');
const Dots = () => <span className="dots"><i /><i /><i /></span>;

export default function Chat({ client, onLogout }) {
  const [dialogs, setDialogs] = useState([]);
  const [active, setActive] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [typing, setTyping] = useState({});
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const activeRef = useRef(null);
  const timers = useRef({});
  const endRef = useRef(null);
  activeRef.current = active;

  const flagTyping = (id, on) => {
    clearTimeout(timers.current[id]);
    setTyping((t) => { const n = { ...t }; if (on) n[id] = 1; else delete n[id]; return n; });
    if (on) timers.current[id] = setTimeout(() => flagTyping(id, false), 6000);
  };

  const loadDialogs = async () => {
    const ds = await client.getDialogs({ limit: 60 });
    setDialogs(ds.map((d) => ({
      id: String(d.id), entity: d.entity, title: d.title || 'Без названия',
      last: d.message ? textOf(d.message) : '', unread: d.unreadCount,
      readMax: d.dialog?.readOutboxMaxId ?? 0,
    })));
  };

  useEffect(() => {
    loadDialogs();
    const onMsg = (ev) => {
      const m = ev.message;
      const cid = String(m.chatId);
      flagTyping(cid, false);
      if (cid === activeRef.current?.id) {
        setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        client.markAsRead(activeRef.current.entity).catch(() => {});
      }
      loadDialogs();
    };
    const onRaw = (u) => {
      if (u instanceof Api.UpdateReadHistoryOutbox) {
        const id = String(getPeerId(u.peer));
        setDialogs((ds) => ds.map((d) => (d.id === id ? { ...d, readMax: u.maxId } : d)));
      } else if (u instanceof Api.UpdateUserTyping) {
        flagTyping(String(u.userId), !(u.action instanceof Api.SendMessageCancelAction));
      } else if (u instanceof Api.UpdateChatUserTyping) {
        flagTyping(String(getPeerId(new Api.PeerChat({ chatId: u.chatId }))), !(u.action instanceof Api.SendMessageCancelAction));
      } else if (u instanceof Api.UpdateChannelUserTyping) {
        flagTyping(String(getPeerId(new Api.PeerChannel({ channelId: u.channelId }))), !(u.action instanceof Api.SendMessageCancelAction));
      }
    };
    const e1 = new NewMessage({});
    const e2 = new Raw({ types: [Api.UpdateReadHistoryOutbox, Api.UpdateUserTyping, Api.UpdateChatUserTyping, Api.UpdateChannelUserTyping] });
    client.addEventHandler(onMsg, e1);
    client.addEventHandler(onRaw, e2);
    return () => { client.removeEventHandler(onMsg, e1); client.removeEventHandler(onRaw, e2); };
  }, []);

  useEffect(() => {
    if (!active) return;
    setMsgs([]);
    client.getMessages(active.entity, { limit: 60 }).then((r) => {
      setMsgs([...r].reverse());
      client.markAsRead(active.entity).catch(() => {});
    });
  }, [active?.id]);

  useEffect(() => { endRef.current?.scrollIntoView(); }, [msgs]);

  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !active) return;
    setText('');
    const sent = await client.sendMessage(active.entity, { message: t });
    setMsgs((cur) => (cur.some((x) => x.id === sent.id) ? cur : [...cur, sent]));
  };

  const logout = async () => {
    try { await client.invoke(new Api.auth.LogOut()); } catch {}
    clearSaved(); onLogout();
  };

  const shown = dialogs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  const readMax = dialogs.find((d) => d.id === active?.id)?.readMax ?? 0;
  const lastOut = [...msgs].reverse().find((m) => m.out)?.id;
  const isUser = active?.entity?.className === 'User';

  return (
    <div className={'app' + (active ? ' open' : '')}>
      <aside>
        <header>
          <input placeholder="Найти чат" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="ghost" onClick={logout}>Выйти</button>
        </header>
        <ul>
          {shown.map((d) => (
            <li key={d.id} className={d.id === active?.id ? 'on' : ''} onClick={() => setActive(d)}>
              <Avatar client={client} entity={d.entity} id={d.id} title={d.title} />
              <span className="meta">
                <b>{d.title}</b>
                {typing[d.id] ? <small className="typing">печатает <Dots /></small> : <small>{d.last}</small>}
              </span>
              {d.unread > 0 && <span className="badge">{d.unread}</span>}
            </li>
          ))}
          {!shown.length && <li className="empty">Чатов не найдено</li>}
        </ul>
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
          </header>
          <div className="msgs">
            {msgs.map((m) => {
              const read = m.out && m.id <= readMax;
              return (
                <div key={m.id} className={'tape ' + (m.out ? 'out' : 'in')}>
                  {!m.out && !isUser && m.sender?.firstName && <i>{m.sender.firstName}</i>}
                  <span>{textOf(m)}</span>
                  <footer>
                    {m.id === lastOut && read && <em>прочитано</em>}
                    <time>{timeOf(m.date)}</time>
                    {m.out && <span className={'tick' + (read ? ' read' : '')}>{read ? '✓✓' : '✓'}</span>}
                  </footer>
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
