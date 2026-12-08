export function createTapper(gap = 280) {
  let last = { id: null, t: 0, timer: 0 };
  return (id, single, dbl) => {
    const now = Date.now();
    clearTimeout(last.timer);
    if (dbl && last.id === id && now - last.t < gap) {
      last = { id: null, t: 0, timer: 0 };
      dbl();
      return;
    }
    last = { id, t: now, timer: dbl ? setTimeout(single, gap) : 0 };
    if (!dbl) single();
  };
}
