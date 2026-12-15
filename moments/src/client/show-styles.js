// Slideshow renderers, one per style in STYLES (presets.js). show.js owns the photo queue and calls:
//   const r = createRenderer(styleId, stage, { seconds });
//   await r.show({ id, src, name, note, fresh })  draw one photo (src is already loaded)
//   r.title(on)        the title card is covering the stage (pause motion, fade single photos out)
//   r.pause(on)        Space pressed: stop continuous motion
//   r.setCaptions(on)  styles with their own captions (polaroids, wall, filmstrip) toggle them here
//   r.prune(liveIds)   drop photos the family hid or deleted; returns true if anything was removed
//   r.tickMs           ms until show.js should hand over the next photo (short while a wall/strip is filling)
//   r.caption          'box' = show.js draws the caption box, 'own' = the renderer draws captions itself
//   r.destroy()        remove everything this renderer added
// Animations use transform and opacity only. DOM size is fixed (or capped) so a TV can run this for hours.

const reducedMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const rand = (a, b) => a + Math.random() * (b - a);
const capText = (p, max) => {
  const t = [p.name, p.note].filter(Boolean).join(' · ');
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
};
const FRESH_MS = 5000; // white outline on newly shared photos

function el(tag, cls, parent) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (parent) parent.appendChild(e);
  return e;
}

function root(stage, style) {
  const r = el('div', `r-root r-${style}`);
  stage.prepend(r); // before the title card, so the title card stays on top
  return r;
}

// ---------- crossfade / zoom / slide: one photo at a time on two reused layers ----------
function single(kind, stage, { seconds }) {
  const box = root(stage, kind);
  const layers = [0, 1].map(() => {
    const s = el('div', 'slide', box);
    el('div', 'bg', s);
    const fg = el('img', 'fg', s);
    fg.alt = '';
    return s;
  });
  let front = 0;
  let shownOnce = false;
  return {
    caption: 'box',
    get tickMs() { return seconds * 1000; },
    async show(p) {
      front = 1 - front;
      const layer = layers[front];
      const other = layers[1 - front];
      layer.querySelector('.bg').style.backgroundImage = `url("${p.src}")`;
      const fg = layer.querySelector('.fg');
      fg.src = p.src;
      fg.style.animation = 'none';
      if (kind === 'slide') {
        layer.style.transition = 'none';
        layer.style.transform = 'translateX(100%)';
        void layer.offsetWidth;
        layer.style.transition = '';
        layer.style.transform = 'translateX(0)';
        layer.classList.add('on');
        if (shownOnce) other.style.transform = 'translateX(-100%)';
        else other.classList.remove('on');
      } else {
        void fg.offsetWidth; // restart the zoom
        if (kind === 'zoom') {
          fg.style.setProperty('--tx', `${rand(-2, 2).toFixed(2)}%`);
          fg.style.setProperty('--ty', `${rand(-2, 2).toFixed(2)}%`);
          fg.style.animation = `kenburns-strong ${seconds + 2}s linear forwards`;
          fg.style.transformOrigin = 'center';
        } else if (kind === 'crossfade') {
          fg.style.animation = `kenburns ${seconds + 2}s ease-out forwards`;
          fg.style.transformOrigin = `${30 + Math.random() * 40}% ${30 + Math.random() * 40}%`;
        } // 'still' (reduced motion): no zoom
        layer.classList.add('on');
        other.classList.remove('on');
      }
      shownOnce = true;
    },
    title(on) {
      if (!on) return;
      for (const l of layers) l.classList.remove('on');
      shownOnce = false; // after the title the next photo slides in over nothing
    },
    pause() {},
    setCaptions() {},
    prune() { return false; },
    destroy() { box.remove(); },
  };
}

// ---------- polaroids: prints landing on a table, at most 5 on it ----------
const PILE = 5;
function polaroids(stage, { seconds }) {
  const box = root(stage, 'polaroids');
  const pile = []; // { el, id } newest last
  const spare = []; // faded-out prints ready to reuse
  const timers = new Set();
  const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, ms); timers.add(t); };
  const still = reducedMotion();

  function make() {
    if (spare.length) return spare.pop();
    const e = el('div', 'polaroid');
    const img = el('img', 'ph', e);
    img.alt = '';
    el('p', 'pc', e);
    return e;
  }
  function retire(item) {
    item.el.style.opacity = '0';
    later(() => { item.el.remove(); item.el.classList.remove('new'); spare.push(item.el); }, 900);
  }
  return {
    caption: 'own',
    get tickMs() { return seconds * 1000; },
    async show(p) {
      const e = make();
      e.querySelector('.ph').src = p.src;
      e.querySelector('.pc').textContent = capText(p, 70);
      e.classList.toggle('new', !!p.fresh);
      if (p.fresh) later(() => e.classList.remove('new'), FRESH_MS);
      e.style.transition = 'none';
      e.style.opacity = '1';
      box.appendChild(e);
      const W = box.clientWidth, H = box.clientHeight;
      const w = e.offsetWidth, h = e.offsetHeight;
      const x = rand(0.04, 0.96) * Math.max(0, W - w);
      const y = rand(0.02, 0.9) * Math.max(0, H - h);
      const rot = rand(-8, 8);
      e.style.left = `${x}px`;
      e.style.top = `${y}px`;
      e.style.transform = still ? `rotate(${rot}deg)` : `translateY(${-(y + h + 40)}px) rotate(${rot * 3}deg)`;
      void e.offsetWidth;
      e.style.transition = '';
      e.style.transform = `rotate(${rot}deg)`;
      pile.push({ el: e, id: p.id });
      while (pile.length > PILE) retire(pile.shift());
    },
    title() {},
    pause() {},
    setCaptions(on) { box.classList.toggle('no-cap', !on); },
    prune(live) {
      let gone = false;
      for (let i = pile.length - 1; i >= 0; i--) {
        if (!live.has(pile[i].id)) { retire(pile[i]); pile.splice(i, 1); gone = true; }
      }
      return gone;
    },
    destroy() { for (const t of timers) clearTimeout(t); timers.clear(); box.remove(); },
  };
}

// ---------- photo wall: 3x2 grid (2x3 on a portrait phone), one tile swaps at a time ----------
function wall(stage, { seconds, count = () => 6 }) {
  const box = root(stage, 'wall');
  const grid = el('div', 'wall', box);
  const tiles = Array.from({ length: 6 }, () => {
    const t = el('div', 'tile empty', grid);
    const img = el('img', '', t);
    img.alt = '';
    el('p', 'lbl', t);
    return { el: t, img, id: null, timers: [] };
  });
  let k = 0;
  const still = reducedMotion();
  const clear = (t) => { for (const x of t.timers) clearTimeout(x); t.timers = []; };
  return {
    caption: 'own',
    get tickMs() {
      const filled = tiles.filter((t) => t.id).length;
      return filled < Math.min(tiles.length, count()) ? 250 : Math.max(2000, seconds * 1000 / 3);
    },
    async show(p) {
      let t = tiles.find((x) => x.id === p.id) || tiles.find((x) => !x.id);
      if (!t) { k = (k + 1 + Math.floor(Math.random() * 3)) % tiles.length; t = tiles[k]; }
      clear(t);
      const wasEmpty = !t.id;
      t.id = p.id;
      const swap = () => {
        t.img.src = p.src;
        t.el.querySelector('.lbl').textContent = capText(p, 60);
        t.el.classList.remove('empty', 'out');
        t.el.classList.toggle('new', !!p.fresh);
        if (p.fresh) t.timers.push(setTimeout(() => t.el.classList.remove('new'), FRESH_MS));
      };
      if (wasEmpty || still) swap();
      else { t.el.classList.add('out'); t.timers.push(setTimeout(swap, 700)); }
    },
    title() {},
    pause() {},
    setCaptions(on) { box.classList.toggle('no-cap', !on); },
    prune(live) {
      let gone = false;
      for (const t of tiles) {
        if (t.id && !live.has(t.id)) {
          clear(t);
          t.id = null;
          t.el.classList.add('empty');
          t.el.classList.remove('new', 'out');
          t.img.removeAttribute('src');
          gone = true;
        }
      }
      return gone;
    },
    destroy() { for (const t of tiles) clear(t); box.remove(); },
  };
}

// ---------- filmstrip: a row of photos drifting left without stopping ----------
const FILM_MAX = 14; // hard cap on frames in the DOM
function filmstrip(stage) {
  const box = root(stage, 'filmstrip');
  const film = el('div', 'film', box);
  const frames = []; // { el, id }
  const spare = [];
  const still = reducedMotion();
  let x = 0;
  let last = 0;
  let raf = 0;
  let stopped = false; // title card or pause
  let paused = false;
  let covered = false;
  // Speed scales with frame size so a TV looks like the approved preview (45 px/s with 460 px tall frames).
  const speed = () => (still ? 0 : 0.045 * ((frames[0]?.el.offsetHeight || film.clientHeight * 0.78) / 460));
  const gap = () => parseFloat(getComputedStyle(film).columnGap) || 0;

  function tick(now) {
    raf = requestAnimationFrame(tick);
    const dt = last ? Math.min(100, now - last) : 0;
    last = now;
    if (stopped) return;
    x -= dt * speed();
    const first = frames[0];
    if (first && first.el.offsetLeft + first.el.offsetWidth + x < 0) {
      const w = first.el.offsetWidth + gap();
      drop(0);
      x += w;
    }
    film.style.transform = `translate3d(${x}px,0,0)`;
  }
  function drop(i) {
    const [f] = frames.splice(i, 1);
    f.el.remove();
    f.el.classList.remove('new');
    clearTimeout(f.timer);
    spare.push(f.el);
  }
  const rightEdge = () => (frames.length ? frames[frames.length - 1].el.offsetLeft + frames[frames.length - 1].el.offsetWidth + x : 0);
  const sync = () => { stopped = paused || covered; };
  raf = requestAnimationFrame(tick);
  return {
    caption: 'own',
    get tickMs() {
      const ahead = rightEdge() - box.clientWidth * 1.25; // px of film still waiting off the right edge
      if (ahead <= 0 || stopped) return stopped ? 1000 : 80;
      return Math.max(80, ahead / Math.max(speed(), 0.005));
    },
    async show(p) {
      if (frames.length >= FILM_MAX) drop(0);
      let e = spare.pop();
      if (!e) {
        e = el('div', 'f');
        const img = el('img', '', e);
        img.alt = '';
        el('p', 'lbl', e);
      }
      e.querySelector('img').src = p.src;
      e.querySelector('.lbl').textContent = capText(p, 60);
      e.classList.toggle('new', !!p.fresh);
      const f = { el: e, id: p.id, timer: 0 };
      film.appendChild(e);
      frames.push(f);
      if (p.fresh) f.timer = setTimeout(() => e.classList.remove('new'), FRESH_MS + 20000); // visible while it crosses
    },
    title(on) { covered = on; sync(); },
    pause(on) { paused = on; sync(); },
    setCaptions(on) { box.classList.toggle('no-cap', !on); },
    prune(live) {
      let gone = false;
      for (let i = frames.length - 1; i >= 0; i--) {
        if (!live.has(frames[i].id)) {
          const left = frames[i].el.offsetLeft + x;
          const w = frames[i].el.offsetWidth + gap();
          drop(i);
          if (left < 0) x += w; // a frame left of the screen edge was removed: keep the rest still
          gone = true;
        }
      }
      if (gone) film.style.transform = `translate3d(${x}px,0,0)`;
      return gone;
    },
    destroy() { cancelAnimationFrame(raf); for (const f of frames) clearTimeout(f.timer); box.remove(); },
  };
}

export function createRenderer(styleId, stage, opts) {
  if (reducedMotion()) return single('still', stage, opts); // every style falls back to a plain crossfade
  if (styleId === 'polaroids') return polaroids(stage, opts);
  if (styleId === 'wall') return wall(stage, opts);
  if (styleId === 'filmstrip') return filmstrip(stage, opts);
  if (styleId === 'zoom' || styleId === 'slide') return single(styleId, stage, opts);
  return single('crossfade', stage, opts);
}
