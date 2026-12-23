// Shared canvas plumbing: sizing for the screen's pixel ratio, one
// requestAnimationFrame loop, and pausing when hidden, off screen, or when
// the user asks for reduced motion.

const reduced = matchMedia('(prefers-reduced-motion: reduce)');
const dark = matchMedia('(prefers-color-scheme: dark)');

/**
 * draw(ctx, {w, h, dt, still, dark}) is called per frame. `still` is true when
 * a single representative frame is wanted instead of motion.
 */
export function startLoop(canvas, draw) {
  const ctx = canvas.getContext('2d');
  let w = 0, h = 0, raf = 0, last = 0, onScreen = true, stopped = false;

  const paint = (dt, still) => {
    if (!w || !h) return;
    ctx.setTransform(canvas.width / w, 0, 0, canvas.height / h, 0, 0);
    ctx.clearRect(0, 0, w, h);
    draw(ctx, { w, h, dt, still, dark: dark.matches });
  };
  const tick = (now) => {
    raf = requestAnimationFrame(tick);
    const dt = last ? Math.min(0.1, (now - last) / 1000) : 0;
    last = now;
    paint(dt, false);
  };
  const sync = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
    if (stopped) return;
    if (reduced.matches) paint(0, true);
    else if (!document.hidden && onScreen) raf = requestAnimationFrame(tick);
  };
  const resize = () => {
    const r = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    w = r.width;
    h = r.height;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    paint(0, reduced.matches);
  };

  const ro = new ResizeObserver(resize);
  const io = new IntersectionObserver((es) => { onScreen = es[es.length - 1].isIntersecting; sync(); });
  ro.observe(canvas);
  io.observe(canvas);
  document.addEventListener('visibilitychange', sync);
  reduced.addEventListener('change', sync);
  dark.addEventListener('change', sync);
  resize();
  sync();

  return {
    /** Redraw after new data; the running loop picks changes up by itself. */
    refresh() { if (reduced.matches) paint(0, true); },
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', sync);
      reduced.removeEventListener('change', sync);
      dark.removeEventListener('change', sync);
    },
  };
}

/** Repeatable pseudo-random number in 0..1. */
export const rand = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
