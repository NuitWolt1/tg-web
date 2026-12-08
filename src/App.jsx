import { useEffect, useRef, useState } from 'react';
import Login from './Login.jsx';
import Chat from './Chat.jsx';
import * as store from './store.js';
import { loadAccounts, saveAccounts, makeClient } from './tg.js';

const nameOf = (u) => [u?.firstName, u?.lastName].filter(Boolean).join(' ') || u?.username || '';

export default function App() {
  const [accs, setAccs] = useState(loadAccounts);
  const [client, setClient] = useState(null);
  const [booting, setBooting] = useState(!!accs.active);
  const [adding, setAdding] = useState(false);
  const ref = useRef({ accs, client: null, seq: 0 });
  ref.current.accs = accs;

  const commit = (next) => { ref.current.accs = next; saveAccounts(next); setAccs(next); return next; };

  const drop = async (c) => { if (!c) return; try { await c.disconnect(); await c.destroy?.(); } catch {} };

  // Подключает аккаунт id. Если сессия умерла, убирает его и пробует следующий.
  const activate = async (id, base = ref.current.accs) => {
    const seq = ++ref.current.seq;
    const old = ref.current.client; ref.current.client = null;
    setClient(null); setAdding(false);
    const a = base.list.find((x) => x.id === id);
    if (!a) { setBooting(false); commit({ ...base, active: null }); return; }
    setBooting(true);
    await drop(old);
    let c = null;
    try {
      c = makeClient(a.apiId, a.apiHash, a.session, a.id);
      await c.connect();
      if (!(await c.checkAuthorization())) { await drop(c); c = null; }
    } catch { await drop(c); c = null; }
    if (seq !== ref.current.seq) { await drop(c); return; }
    if (c) {
      store.setNs(a.ns);
      ref.current.client = c;
      commit({ ...base, active: a.id });
      setClient(c); setBooting(false);
    } else {
      const left = { ...base, list: base.list.filter((x) => x.id !== a.id) };
      commit(left);
      if (left.list.length) activate(left.list[0].id, left); else setBooting(false);
    }
  };

  useEffect(() => { if (accs.active) activate(accs.active); }, []);

  const added = async (c, creds) => {
    ++ref.current.seq;
    const old = ref.current.client;
    const first = !ref.current.accs.list.length;
    const acc = { id: creds.id, ns: first ? '' : creds.id + ':', apiId: creds.apiId, apiHash: creds.apiHash, session: creds.session };
    commit({ active: acc.id, list: [...ref.current.accs.list, acc] });
    setBooting(true); setClient(null); setAdding(false);
    await drop(old);
    store.setNs(acc.ns);
    ref.current.client = c;
    setClient(c); setBooting(false);
  };

  const onMe = (u) => {
    const id = ref.current.accs.active;
    const cur = ref.current.accs;
    const a = cur.list.find((x) => x.id === id);
    if (!a) return;
    const name = nameOf(u), phone = u?.phone || '';
    if (a.name === name && a.phone === phone) return;
    commit({ ...cur, list: cur.list.map((x) => (x.id === id ? { ...x, name, phone } : x)) });
  };

  const loggedOut = () => {
    const cur = ref.current.accs;
    const left = { ...cur, list: cur.list.filter((x) => x.id !== cur.active) };
    commit(left);
    ref.current.client = null; setClient(null);
    if (left.list.length) activate(left.list[0].id, left); else setBooting(false);
  };

  if (booting) return <div className="boot">Подключаюсь…</div>;
  if (adding || !client) {
    const last = accs.list[accs.list.length - 1];
    return <Login onReady={added} creds={last && { apiId: last.apiId, apiHash: last.apiHash }} onCancel={client ? () => setAdding(false) : undefined} />;
  }
  return <Chat key={accs.active} client={client} accounts={accs.list} activeId={accs.active}
    onSwitch={(id) => activate(id)} onAdd={() => setAdding(true)} onMe={onMe} onLogout={loggedOut} />;
}
