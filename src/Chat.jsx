import { useEffect, useRef, useState } from 'react';
import { NewMessage } from 'telegram/events';
import { clearSaved } from './tg.js';

const timeOf = (d) => new Date((d?.getTime ? d.getTime() : d * 1000)).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const textOf = (m) => m.message || (m.media ? '📎 Медиа' : m.action ? 'Служебное сообщение' : '');
const initial = (s = '?') => (s.trim()[0] || '?').toUpperCase();

export default function Chat({ client, onLogout }) {
  const [dialogs, setDialogs] = useState([]);
  const [active, setActive] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const activeRef = useRef(null);
  const endRef = useRef(null);
  activeRef.current = active;

  const loadDialogs = async () => {
    const ds = await client.getDialogs({ limit: 60 });
    setDialogs(ds.map((d) => ({
      id: String(d.id), entity: d.entity, title: d.title || 'Без названия',
      last: d.message ? textOf(d.message) : '', unread: d.unreadCount, date: d.message?.date,
    })));
  };

  useEffect(() => {
    loadDialogs();
    const handler = async (ev) => {
      const m = ev.message;
      if (String(m.chatId) === activeRef.current?.id) {
        setMsgs((cur) => (cur.some((x) => x.id === m.id) ? cur : [...cur, m]));
        client.markAsRead(activeRef.current.entity).catch(() => {});
      }
      loadDialogs();
    };
    client.addEventHandler(handler, new NewMessage({}));
    return () => client.removeEventHandler(handler, new NewMessage({}));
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
    try { await client.invoke({ className: 'auth.LogOut' }); } catch {}
    clearSaved(); onLogout();
  };

  const shown = dialogs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));

  return (
    <div className={'app' + (active ? ' open' : '')}>
      <aside>
        <header>
          <input placeholder="Поиск по чатам" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="ghost" onClick={logout} title="Выйти">Выйти</button>
        </header>
        <ul>
          {shown.map((d) => (
            <li key={d.id} className={d.id === active?.id ? 'on' : ''} onClick={() => setActive(d)}>
              <span className="ava">{initial(d.title)}</span>
              <span className="meta">
                <b>{d.title}</b>
                <small>{d.last}</small>
              </span>
              {d.unread > 0 && <span className="badge">{d.unread}</span>}
            </li>
          ))}
          {!shown.length && <li className="empty">Чатов не найдено</li>}
        </ul>
      </aside>
      <section>
        {active ? (<>
          <header>
            <button className="ghost back" onClick={() => setActive(null)}>Назад</button>
            <b>{active.title}</b>
          </header>
          <div className="msgs">
            {msgs.map((m) => (
              <div key={m.id} className={'bubble ' + (m.out ? 'out' : 'in')}>
                {!m.out && m.sender?.firstName && active.entity?.className !== 'User' && <i>{m.sender.firstName}</i>}
                <span>{textOf(m)}</span>
                <time>{timeOf(m.date)}</time>
              </div>
            ))}
            <div ref={endRef} />
          </div>
          <form className="composer" onSubmit={send}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Сообщение" />
            <button>Отправить</button>
          </form>
        </>) : <div className="blank">Выбери чат слева</div>}
      </section>
    </div>
  );
}
