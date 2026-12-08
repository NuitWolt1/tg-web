import { Close, Minus, Play, Plus, Stop } from './Icons.jsx';

export const SPAM_MAX = 500, DELAY_MIN = 1, DELAY_MAX = 60000, MASS_MAX = 100, MASS_DELAY = 350;
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.round(Number(v)) || lo));

const FMT_MODES = [['off', 'Без стиля'], ['manual', 'Любые стили'], ['bold', 'Только жирным'], ['italic', 'Только курсивом']];
export const STYLES = [['b', 'Жирный', 'f-b'], ['i', 'Курсив', 'f-i'], ['u', 'Подчёркнутый', 'f-u'], ['s', 'Зачёркнутый', 'f-s'], ['m', 'Моно', 'f-m'], ['sp', 'Скрытый', '']];
const FMT_NOTE = {
  off: 'Сообщения и подписи к фото отправляются без форматирования.',
  manual: 'Выбранные стили применяются ко всему сообщению. Моно не сочетается с другими стилями.',
  bold: 'Все сообщения и подписи к фото отправляются жирным.',
  italic: 'Все сообщения и подписи к фото отправляются курсивом.',
};
const TABS = [['msg', 'Сообщение'], ['spam', 'Спам'], ['react', 'Реакции']];

export const stylesOf = (f) => (f.mode === 'bold' ? ['b'] : f.mode === 'italic' ? ['i'] : f.mode === 'manual' ? STYLES.map((x) => x[0]).filter((k) => f.on[k]) : []);
export const previewStyle = (st) => ({
  fontWeight: st.includes('b') ? 700 : undefined,
  fontStyle: st.includes('i') ? 'italic' : undefined,
  textDecoration: [st.includes('u') && 'underline', st.includes('s') && 'line-through'].filter(Boolean).join(' ') || undefined,
  fontFamily: st.includes('m') ? 'ui-monospace, Menlo, monospace' : undefined,
});

const plural = (n, f) => { const a = n % 100, b = n % 10; return f[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b > 1 && b < 5 ? 1 : 2]; };
const grow = (v, d) => { const u = d < 0 ? v - 1 : v; return v + d * (u >= 1000 ? 500 : u >= 100 ? 100 : u >= 10 ? 10 : 1); };

function Stepper({ label, unit, value, min, max, presets, disabled, onChange }) {
  const cur = clamp(value, min, max);
  const set = (v) => onChange(clamp(v, min, max));
  return (
    <div className="stp">
      <span className="stp-l">{label}</span>
      <div className="stp-row">
        <button type="button" className="stp-b" aria-label="Уменьшить" disabled={disabled || cur <= min} onClick={() => set(grow(cur, -1))}><Minus /></button>
        <label className="stp-v">
          <input type="number" inputMode="numeric" min={min} max={max} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)} onBlur={() => set(value)} />
          {unit && <em>{unit}</em>}
        </label>
        <button type="button" className="stp-b" aria-label="Увеличить" disabled={disabled || cur >= max} onClick={() => set(grow(cur, 1))}><Plus /></button>
      </div>
      <div className="chips">
        {presets.map((p) => <button type="button" key={p} className={cur === p ? 'on' : ''} disabled={disabled} onClick={() => set(p)}>{p}</button>)}
      </div>
    </div>
  );
}

const Run = ({ state, idle, onRun, onStop }) => (
  <>
    {state && <div className="prog"><i style={{ width: Math.round((state.done / state.total) * 100) + '%' }} /></div>}
    <button type="button" className={'go' + (state ? ' stop' : '')} onClick={state ? onStop : onRun}>
      {state ? <><Stop fill="currentColor" />Остановить: {state.done} из {state.total}</> : <><Play fill="currentColor" />{idle}</>}
    </button>
  </>
);

export default function Tools({ tab, setTab, onClose, fmt, saveFmt, toggleStyle, silent, saveSilent, spam, saveSpam, spamState, runSpam, stopSpam, mass, saveMass, massState, runMass, stopMass, rxList, quick, quickE, saveQuick }) {
  const emoji = rxList.includes(mass.emoji) ? mass.emoji : rxList[0];
  const massN = clamp(mass.count, 1, MASS_MAX);
  const fast = Number(spam.delay) < 300;
  return (
    <div className="tools" role="dialog" aria-label="Инструменты чата">
      <div className="tools-h">
        <div className="seg grow">
          {TABS.map(([k, l]) => <button type="button" key={k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}{k === 'spam' && spamState ? ' •' : ''}{k === 'react' && massState ? ' •' : ''}</button>)}
        </div>
        <button type="button" className="ib sm" aria-label="Закрыть" onClick={onClose}><Close /></button>
      </div>

      {tab === 'msg' && (
        <div className="tools-b">
          <div className="card">
            <h4>Форматирование</h4>
            <div className="seg wrap">
              {FMT_MODES.map(([k, l]) => <button type="button" key={k} className={fmt.mode === k ? 'on' : ''} onClick={() => saveFmt({ ...fmt, mode: k })}>{l}</button>)}
            </div>
            {fmt.mode === 'manual' && (
              <div className="chips styles">
                {STYLES.map(([k, l, c]) => <button type="button" key={k} className={c + (fmt.on[k] ? ' on' : '')} onClick={() => toggleStyle(k)}>{l}</button>)}
              </div>
            )}
            <p className="note">{FMT_NOTE[fmt.mode]}</p>
          </div>
          <div className="card">
            <h4>Уведомление получателю</h4>
            <div className="seg">
              {[[false, 'Обычное'], [true, 'Без звука']].map(([v, l]) => <button type="button" key={l} className={silent === v ? 'on' : ''} onClick={() => saveSilent(v)}>{l}</button>)}
            </div>
          </div>
        </div>
      )}

      {tab === 'spam' && (
        <div className="tools-b">
          <div className="card">
            <Stepper label="Количество сообщений" value={spam.count} min={1} max={SPAM_MAX} presets={[5, 10, 50, 100, 500]} disabled={!!spamState} onChange={(v) => saveSpam({ ...spam, count: v })} />
            <Stepper label="Задержка между сообщениями" unit="мс" value={spam.delay} min={DELAY_MIN} max={DELAY_MAX} presets={[1, 100, 500, 1000, 3000]} disabled={!!spamState} onChange={(v) => saveSpam({ ...spam, delay: v })} />
          </div>
          <Run state={spamState} idle="Запустить" onRun={runSpam} onStop={stopSpam} />
          <p className={'note' + (fast ? ' warn' : '')}>
            {fast ? 'При задержке меньше 300 мс Telegram быстро ограничит отправку. ' : ''}Текст берётся из поля ввода. Количество от 1 до {SPAM_MAX}, задержка от {DELAY_MIN} мс до 60 с. При ограничении Telegram отправка останавливается.
          </p>
        </div>
      )}

      {tab === 'react' && (
        <div className="tools-b">
          <div className="card">
            <h4>Быстрая реакция</h4>
            <div className="seg">
              {[[true, 'Включена'], [false, 'Выключена']].map(([v, l]) => <button type="button" key={l} className={quick.on === v ? 'on' : ''} onClick={() => saveQuick({ ...quick, on: v })}>{l}</button>)}
            </div>
            {quick.on && (
              <div className="emojis scroll">
                {rxList.map((e) => <button type="button" key={e} className={e === quickE ? 'on' : ''} onClick={() => saveQuick({ ...quick, e })}>{e}</button>)}
              </div>
            )}
            <p className="note">{quick.on ? 'Двойной тап по сообщению ставит выбранную реакцию, повторный двойной тап снимает. Одинарный тап открывает меню с задержкой в четверть секунды.' : 'Одинарный тап по сообщению сразу открывает меню.'}</p>
          </div>
          <div className="card">
            <h4>Реакция</h4>
            <div className="emojis">
              {rxList.map((e) => <button type="button" key={e} className={e === emoji ? 'on' : ''} disabled={!!massState} onClick={() => saveMass({ ...mass, emoji: e })}>{e}</button>)}
            </div>
            <Stepper label="Последних сообщений" value={mass.count} min={1} max={MASS_MAX} presets={[5, 10, 25, 50, 100]} disabled={!!massState} onChange={(v) => saveMass({ ...mass, count: v, emoji })} />
          </div>
          <Run state={massState} idle={'Поставить на ' + massN + ' ' + plural(massN, ['сообщение', 'сообщения', 'сообщений'])} onRun={runMass} onStop={stopMass} />
          <p className="note">Реакция ставится на последние сообщения чата с паузой {MASS_DELAY} мс. Если она уже стоит, сообщение пропускается. Максимум {MASS_MAX} сообщений за запуск.</p>
        </div>
      )}
    </div>
  );
}
