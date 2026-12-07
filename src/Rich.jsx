import { Fragment, useState } from 'react';

const Spoiler = ({ children }) => {
  const [open, setOpen] = useState(false);
  return <span className={'spoiler' + (open ? ' open' : '')} onClick={() => setOpen(true)}>{children}</span>;
};

const href = (s) => (/^[a-z][a-z0-9+.-]*:/i.test(s) ? s : 'https://' + s);

const wrap = (e, node, t) => {
  switch (e.k) {
    case 'b': return <span className="f-b">{node}</span>;
    case 'i': return <span className="f-i">{node}</span>;
    case 'u': return <span className="f-u">{node}</span>;
    case 's': return <span className="f-s">{node}</span>;
    case 'm': return <span className="f-m">{node}</span>;
    case 'pre': return <span className="f-m f-pre">{node}</span>;
    case 'sp': return <Spoiler>{node}</Spoiler>;
    case 'a': return <a href={e.u} target="_blank" rel="noreferrer">{node}</a>;
    case 'url': return <a href={href(t.slice(e.o, e.o + e.l))} target="_blank" rel="noreferrer">{node}</a>;
    default: return node;
  }
};

export default function Rich({ t, en }) {
  if (!en?.length) return t;
  const cuts = [...new Set([0, t.length, ...en.flatMap((e) => [e.o, e.o + e.l])])].filter((x) => x >= 0 && x <= t.length).sort((a, b) => a - b);
  const out = [];
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i], b = cuts[i + 1];
    let node = t.slice(a, b);
    en.filter((e) => e.o <= a && e.o + e.l >= b).forEach((e) => { node = wrap(e, node, t); });
    out.push(<Fragment key={a}>{node}</Fragment>);
  }
  return out;
}
