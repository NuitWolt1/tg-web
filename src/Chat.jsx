import { useEffect, useRef, useState } from 'react';
import { api, url, wsUrl } from './api.js';
import Avatar from './Avatar.jsx';

const timeOf = (s) => new Date(s * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
const when = (s) => {
  if (!s) return '';
  const t = new Date(s * 1000);
  return t.toDateString() === new Date().toDateString() ? timeOf(s) : t.toLocaleDateString([], { day: 'numeric', month: 'short' });
};
const fmt = (s = 0) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const LABEL = { photo: 'Фото', voice: 'Голосовое', round: 'Видеосообщение', video: 'Видео', audio: 'Аудио', file: 'Файл', sticker: 'Стикер', other: 'Вложение' };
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

function Media({ m, chat }) {
  if (!m.k) return null;
  if (m.gone) return <span className="lost">[{LABEL[m.k]} удалено]</span>;
  const src = url(`/api/media?chat=${encodeURIComponent(chat)}&id=${m.id}`);
  if (m.k === 'photo') return <img className="pic" src={src} loading="lazy" alt="" />;
  if (m.k === 'sticker') return m.mime === 'image/webp' ? <img className="stk" src={src} alt={m.e} /> : <span className="emo">{m.e || '🙂'}</span>;
  if (m.k === 'voice' || m.k === 'audio') return <span className="aud"><audio controls preload="none" src={src} /><small>{fmt(m.dur)}</small></span>;
  if (m.k === 'round') return <video className="round" src={src} controls playsInline preload="metadata" />;
  if (m.k === 'video') return <video className="pic" src={src} controls playsInline preload="metadata" />;
  if (m.k === 'file') return <a href={src} download={m.name}>📎 {m.name}</a>;
  return <span className="lost">[{LABEL.other}]</span>;
}

const b64 = (s) => { const r = atob((s + '='.repeat((4 - (s.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function enablePush(vapid) {
  if (!vapid) throw new Error('На сервере не заданы ключи VAPID');
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) throw new Error('Уведомления недоступны. На iPhone добавь сайт на экран «Домой» (iOS 16.4+)');
  if ((await Notification.requestPermission()) !== 'granted') throw new Error('Разрешение на уведомления не выдано');
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(vapid) });
  await api('/api/push', { sub: sub.toJSON() });
}

export default function Chat({ onLogout }) {
  const [dialogs, setDialogs] = useState([]);
  const [active, setActive] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [tab, setTab] = useState('chats');
  const [me, setMe] = useState(null);
  const [typing, setTyping] = useState({});
  const [quiet, setQuietState] = useState(() => localStorage.getItem('tg-web:quiet') !== '0');
  const [cfg, setCfgState] = useState({ notifyDefault: true, notify: {} });
  const [vapid, setVapid] = useState('');
  const [text, setText] = useState('');
  const [q, setQ] = useState('');
  const [toast, setToast] = useState('');
  const activeRef = useRef(null), quietRef = useRef(quiet), timers = useRef({}), endRef = useRef(null);
  activeRef.current = active; quietRef.current = quiet;

  const say = (t) => { setToast(t); setTimeout(() => setToast(''), 4500); };
  const reloadDialogs = () => api('/api/dialogs').then(setDialogs).catch(() => {});
  const loadMsgs = (c) => api('/api/messages?chat=' + encodeURIComponent(c)).then((r) => { if (activeRef.current?.id === c) setMsgs(r); }).catch(() => {});
  const markRead = (c) => { if (!quietRef.current) api('/api/read', { chat: c }).catch(() => {}); };
  const flagTyping = (id, on) => {
    clearTimeout(timers.current[id]);
    setTyping((t) => { const n = { ...t }; if (on) n[id] = 1; else delete n[id]; return n; });
    if (on) timers.current[id] = setTimeout(() => flagTyping(id, false), 6000);
  };

  useEffect(() => {
    api('/api/me').then(setMe).catch(() => {});
    api('/api/settings').then(setCfgState).catch(() => {});
    api('/api/status').then((s) => setVapid(s.vapid || '')).catch(() => {});
    let ws, stop = false, t, dt;
    const later = () => { clearTimeout(dt); dt = setTimeout(reloadDialogs, 400); };
    const open = () => {
      ws = new WebSocket(wsUrl());
      ws.onopen = () => { reloadDialogs(); if (activeRef.current) loadMsgs(activeRef.current.id); ws.send(JSON.stringify({ type: 'vis', v: !document.hidden })); };
      ws.onmessage = (e) => {
        const ev = JSON.parse(e.data), a = activeRef.current;
        if (ev.type === 'msg') {
          flagTyping(ev.chat, false);
          if (a?.id === ev.chat) { setMsgs((c) => (c.some((x) => x.id === ev.m.id) ? c : [...c, ev.m])); markRead(ev.chat); }
          later();
        } else if (ev.type === 'typing') flagTyping(ev.chat, ev.on);
        else if (ev.type === 'read') setDialogs((ds) => ds.map((d) => (d.id === ev.chat ? { ...d, readMax: ev.maxId } : d)));
        else if (ev.type === 'del') { if (a?.id === ev.chat) setMsgs((c) => c.map((m) => (ev.ids.includes(m.id) ? { ...m, gone: true } : m))); later(); }
      };
      ws.onclose = () => { if (!stop) t = setTimeout(open, 2000); };
    };
    const vis = () => {
      if (!ws || ws.readyState > 1) { clearTimeout(t); open(); }
      else if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'vis', v: !document.hidden }));
    };
    document.addEventListener('visibilitychange', vis);
    open();
    return () => { stop = true; clearTimeout(t); document.removeEventListener('visibilitychange', vis); ws?.close(); };
  }, []);

  useEffect(() => {
    if (!active) return;
    setMsgs([]);
    loadMsgs(active.id).then(() => markRead(active.id));
  }, [active?.id]);
  useEffect(() => { endRef.current?.scrollIntoView(); }, [msgs]);

  const toggleQuiet = () => {
    const v = !quiet; setQuietState(v); localStorage.setItem('tg-web:quiet', v ? '1' : '0');
    if (!v && active) api('/api/read', { chat: active.id }).catch(() => {});
  };
  const permOk = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const notifOn = cfg.notifyDefault && permOk;
  const toggleNotify = async () => {
    try {
      if (!notifOn) await enablePush(vapid);
      setCfgState(await api('/api/settings', { notifyDefault: !notifOn }));
    } catch (e) { say(e.message); }
  };
  const mode = active && cfg.notify[active.id];
  const chatOn = active && (mode === 'on' || (mode !== 'off' && cfg.notifyDefault));
  const toggleChat = async () => {
    if (!chatOn && !permOk) say('Сначала включи уведомления в профиле');
    setCfgState(await api('/api/settings', { chat: active.id, mode: chatOn ? 'off' : 'on' }));
  };

  const send = async (e) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || !active) return;
    setText('');
    try { const s = await api('/api/send', { chat: active.id, text: t }); setMsgs((c) => (c.some((x) => x.id === s.id) ? c : [...c, s])); }
    catch (err) { say(err.message); setText(t); }
  };
  const unlink = async () => { if (confirm('Отвязать Telegram на сервере? Придётся войти заново.')) { await api('/api/logout', {}).catch(() => {}); onLogout(); } };

  const shown = dialogs.filter((d) => d.title.toLowerCase().includes(q.toLowerCase()));
  const readMax = dialogs.find((d) => d.id === active?.id)?.readMax ?? 0;
  const lastOut = [...msgs].reverse().find((m) => m.o && !m.gone)?.id;
  const isUser = dialogs.find((d) => d.id === active?.id)?.user;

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
                <Avatar id={d.id} title={d.title} size={56} />
                <span className="meta">
                  <b>{d.title}{d.del && ' 🗑️'}{cfg.notify[d.id] === 'off' && ' 🔕'}</b>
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
        </>) : (
          <div className="profile">
            <Avatar id="me" title={me?.firstName || '?'} size={108} />
            <h2>{[me?.firstName, me?.lastName].filter(Boolean).join(' ')}</h2>
            <p>{me?.username ? '@' + me.username : 'username не задан'}</p>
            {me?.phone && <p>+{me.phone}</p>}
            <div className="cells">
              <button className="cell" onClick={toggleNotify}>
                <span><b>Уведомления</b><small>Приходят, пока приложение закрыто</small></span>
                <i className={'sw' + (notifOn ? ' on' : '')} />
              </button>
              <button className="cell" onClick={toggleQuiet}>
                <span><b>Тихое чтение</b><small>Собеседник не видит, что ты прочитал</small></span>
                <i className={'sw' + (quiet ? ' on' : '')} />
              </button>
              <div className="cell"><span><b>Архив удалённых</b><small>Чатов с удалёнными: {dialogs.filter((d) => d.del).length}</small></span></div>
            </div>
            <button className="danger" onClick={onLogout}>Выйти на этом устройстве</button>
            <button className="danger" onClick={unlink}>Отвязать Telegram на сервере</button>
          </div>
        )}
        <nav className="tabs">
          <button className={tab === 'chats' ? 'on' : ''} onClick={() => setTab('chats')}><IconChat />Чаты</button>
          <button className={tab === 'profile' ? 'on' : ''} onClick={() => setTab('profile')}><IconUser />Профиль</button>
        </nav>
      </aside>
      <section className="desk">
        {active ? (<>
          <header>
            <button className="ghost back" onClick={() => setActive(null)}>Назад</button>
            <Avatar id={active.id} title={active.title} size={40} />
            <span className="meta">
              <b className="title">{active.title}</b>
              {typing[active.id] && <small className="typing">печатает <Dots /></small>}
            </span>
            <button className="chip bell" onClick={toggleChat} title="Уведомления этого чата">{chatOn ? '🔔' : '🔕'}</button>
            <button className={'chip' + (quiet ? ' on' : '')} onClick={toggleQuiet} title={quiet ? 'Тихое чтение включено' : 'Сообщения помечаются прочитанными'}>
              {quiet ? '🤫 Тихо' : '👁 Видно'}
            </button>
          </header>
          <div className="msgs">
            {msgs.map((m) => {
              const read = m.o && !m.gone && m.id <= readMax;
              const bare = m.k === 'sticker' || m.k === 'round';
              return (
                <div key={m.id} className={'row ' + (m.o ? 'out' : 'in') + (m.gone ? ' gone' : '')}>
                  {m.gone && m.o && <span className="bin" title="Удалено">🗑️</span>}
                  <div className={'tape ' + (m.o ? 'out' : 'in') + (bare && !m.gone ? ' bare' : '')}>
                    {!m.o && !isUser && m.s && <i>{m.s}</i>}
                    <Media m={m} chat={active.id} />
                    {m.t && <span>{m.t}</span>}
                    <footer>
                      {m.id === lastOut && read && <em>прочитано</em>}
                      {m.gone && <em className="del">удалено</em>}
                      <time>{timeOf(m.dt)}</time>
                      {m.o && !m.gone && <span className={'tick' + (read ? ' read' : '')}>{read ? '✓✓' : '✓'}</span>}
                    </footer>
                  </div>
                  {m.gone && !m.o && <span className="bin" title="Удалено">🗑️</span>}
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
      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
