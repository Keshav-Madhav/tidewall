// Runs in every wallpaper page before the page's own scripts. The app calls it with
// { fps, opaque, cap, maxHz, profile, tier, res }: the frame rate picked in Settings (0 = Auto), whether the scene covers
// every pixel, the theme's sharpness cap, the display's refresh rate, whether to time each frame, and Settings ▸
// Optimize for (0 Performance, 1 Balanced, 2 Quality) with its resolution factor (the host scales its messages the same).
(HOST => {
  const post = m => webkit.messageHandlers.host.postMessage(m);

  // Optimize for: every part of a wall a little leaner (Performance) or a little richer (Quality), rather than one part
  // gone: resolution, frame rates at rest / moving / under the pointer, and factors each wall applies to its own
  // particle counts (count), simulation detail (sim) and optional effects (fx: 0 lean, 1 normal, 2 extra).
  const RES = HOST.res > 0 && HOST.res < 1 ? HOST.res : 1;
  const Q = Object.freeze([
    { tier: 0, res: RES, calm: 20, deep: [15, 10, 6], live: 45, hover: 30, count: .65, sim: .7, fx: 0 },
    { tier: 1, res: 1, calm: 24, deep: [18, 12, 8], live: 0, hover: 60, count: 1, sim: 1, fx: 1 },   // (24 at rest: gentle motion reads smooth at film rate)
    { tier: 2, res: 1, calm: 60, deep: null, live: 0, hover: 0, count: 1, sim: 1, fx: 2 },
  ][HOST.tier === 0 || HOST.tier === 2 ? HOST.tier : 1]);
  window.__twQ = Q;

  // One display on its own, until span.js replaces it: a page torn down mid-load (switching walls fast) can lose
  // span.js while its own script still runs, and a wall that spans must then carry on as one display, not throw.
  window.Span = {
    world: false, x: 0, y: 0, i: 0, n: 1, get uw() { return innerWidth; }, get uh() { return innerHeight; },
    get main() { return [0, 0, innerWidth, innerHeight]; }, frames() { return [[0, 0, innerWidth, innerHeight]]; },
    gaps() { return []; }, edges() { return []; }, leader() { return true; }, secs(wrap = 16384) { return (Date.now() / 1000) % wrap; },
    desk() { }, paused() { }, post() { }, on() { },
  };

  // The theme's sharpness cap: the page sees a devicePixelRatio no higher than it (the host scales its messages the same).
  // (and Performance's resolution factor on top: every wall sizes its canvases by this, so they all draw fewer pixels)
  if (HOST.cap < 8 || RES < 1) {
    const pd = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio') || Object.getOwnPropertyDescriptor(Window.prototype, 'devicePixelRatio');
    const real = pd && pd.get ? () => pd.get.call(window) : () => 2;
    const cap = HOST.cap < 8 ? HOST.cap : 8;
    try { Object.defineProperty(window, 'devicePixelRatio', { get: () => Math.min(real(), cap) * RES, configurable: true }); } catch (_) {}
  }

  // A WebGL page whose context is lost (displays sleeping and waking, a monitor reconnecting, a GPU switch) would show
  // only its CSS background for good. When a canvas in the document loses its context, tell the host and reload,
  // sooner if the context comes back by itself (its textures and buffers are gone either way).
  (() => {
    const getContext = HTMLCanvasElement.prototype.getContext, watched = [];
    let timer = 0;
    const lost = () => {
      try { post('JSERR webgl context lost; reloading the page'); } catch (_) {}
      // a page that keeps losing it waits longer each time, so a loss can never become a reload loop
      let recent = 0;
      try {
        const r = JSON.parse(sessionStorage.__twLost || '[]').filter(x => Date.now() - x < 120000);
        r.push(Date.now());
        sessionStorage.__twLost = JSON.stringify(r);
        recent = r.length;
      } catch (_) {}
      clearTimeout(timer);
      timer = setTimeout(() => location.reload(), recent > 3 ? 30000 : recent > 1 ? 8000 : 2500);
    };
    HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
      const ctx = getContext.call(this, type, ...rest);
      if (ctx && String(type).startsWith('webgl') && !this.__twWatched) {
        this.__twWatched = true;
        watched.push(new WeakRef(this));
        this.addEventListener('webglcontextlost', e => { if (this.isConnected) { e.preventDefault(); lost(); } });
        this.addEventListener('webglcontextrestored', () => { if (this.isConnected) { clearTimeout(timer); location.reload(); } });
      }
      return ctx;
    };
    // asked by the host after the displays wake
    window.__twGLLost = () => watched.some(ref => {
      const c = ref.deref();
      if (!c || !c.isConnected) return false;
      const g = getContext.call(c, 'webgl2') || getContext.call(c, 'webgl');
      return !!(g && g.isContextLost());
    });
  })();

  // The WebView2 surface the pages were written against.
  const listeners = [];
  window.chrome = window.chrome || {};
  window.chrome.webview = {
    postMessage: m => post(typeof m === 'string' ? m : JSON.stringify(m)),
    addEventListener: (t, f) => { if (t === 'message') listeners.push(f); },
    removeEventListener: () => {},
  };
  // Errors reach the host's log, but a wall stuck on a repeatable one must not fill it: the same message at most once a
  // minute (then how many times it came meanwhile), and no more than 20 different ones a minute. Walls report theirs
  // through window.__twReport as well.
  const seen = new Map(); let minute = 0, inMinute = 0;
  const report = msg => {
    const now = Date.now(), k = String(msg).slice(0, 200), s0 = seen.get(k);
    if (now - minute > 60000) { minute = now; inMinute = 0; }
    if (s0 && now - s0.at < 60000) { s0.n++; return; }
    if (++inMinute > 20) return;
    seen.set(k, { at: now, n: 0 }); if (seen.size > 200) seen.delete(seen.keys().next().value);
    try { post(s0 && s0.n ? `${msg} (and ${s0.n} more like it in the last minute)` : String(msg)); } catch (_) { }
  };
  window.__twReport = report;
  // (each listener on its own: one that throws on a message must not keep the others, or the rest of the host's batch, from theirs)
  window.__hostSend = s => { for (const f of listeners) { try { f({ data: s }); } catch (err) { report('JSERR handle ' + (err && err.message) + ' ' + String((err && err.stack) || '').split('\n')[1]); } } };
  // A wall whose own script dies in its first seconds (a shader that won't compile, a GPU that wasn't ready at a busy
  // start) is left a blank page: it loads again after a growing wait, three times in ten minutes at the most, never a loop
  const bootAt = performance.now();
  const bootFailed = () => {
    let recent = 0;
    try { const r = JSON.parse(sessionStorage.__twBoot || '[]').filter(x => Date.now() - x < 600000); recent = r.length; if (recent >= 3) return; r.push(Date.now()); sessionStorage.__twBoot = JSON.stringify(r); } catch (_) { return; }
    report('JSERR the page failed while starting; loading it again');
    setTimeout(() => location.reload(), [3000, 10000, 30000][recent] || 30000);
  };
  addEventListener('error', e => { report('JSERR ' + e.message + ' ' + (e.filename || '').split('/').pop() + ':' + e.lineno);
    if (performance.now() - bootAt < 8000 && e.filename && e.filename.split('?')[0] === location.href.split('?')[0]) bootFailed(); });
  addEventListener('unhandledrejection', e => report('JSERR async ' + ((e.reason && (e.reason.message || e.reason)) || 'rejected')));
  window.__opaque = HOST.opaque;
  if (HOST.profile) window.__prof = { n: 0, ms: 0, t0: performance.now() };

  // WebGL contexts: no depth or stencil buffers (no theme uses them); opaque when the scene covers every pixel, so
  // WindowServer copies instead of blending; and always the low-power GPU, so a wallpaper never wakes a discrete one.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, opts) {
    if (type === 'webgl2' && !window.__gl) {
      window.__gl = getContext.call(this, type, Object.assign({}, opts,
        { stencil: false, depth: false, alpha: window.__opaque === false, powerPreference: 'low-power' }));
      return window.__gl;
    }
    return getContext.call(this, type, String(type).startsWith('webgl') ? Object.assign({ powerPreference: 'low-power' }, opts) : opts);
  };

  // Frame pacing. Left alone every page would draw at the display's refresh and the slow ambient ones would wake 120
  // times a second to skip most frames. Instead a page rests at a calm rate (24 in Balanced, or less if it asks: window.__twCalm),
  // gets every frame the display shows while a window is dragged or the scene settles (window.__twSettle: a morph,
  // beds easing, a cross-fade; tools/smooth.sh measures it), and 60 while the pointer is over the wallpaper (120 there
  // cost 3-5 points of CPU, and the pointer can wander for minutes). A rate picked in Settings replaces all of it:
  // 60 holds every scene at 60, 30/20/15 cap it. Between frames the page sleeps on a timer rather than every vsync.
  const pick = HOST.fps;
  const CALM = pick > 0 ? pick : Q.calm;
  const LIVE = pick > 0 ? pick : Q.live || Math.max(60, HOST.maxHz);
  const HOVER = Math.min(LIVE, Q.hover || LIVE);
  // Deep rest: while you're working in your apps (the pointer hasn't been on the wallpaper, and no window has moved,
  // opened or closed) a wall eases down in steps rather than at once: in Balanced 18 fps after a minute, 12 after five,
  // 8 after ten (Performance 15 / 10 / 6). The pointer arriving or any window changing brings it straight back. A rate
  // picked in Settings, or Quality, never deep-rests. A display your windows mostly cover (over three quarters of it:
  // only slivers of the wall show) goes to the second step at once. (The steps were 12 after 20 s and 8 after two
  // minutes: a wall you could still see on another display turned choppy while you worked.)
  const DEEP_AT = [60000, 300000, 600000]; let attentionAt = performance.now(), covered = 0;
  const calmRate = () => { if (pick >= 60) return pick;
    const r = Math.min(CALM, window.__twCalm || CALM);
    if (pick > 0 || !Q.deep) return r;
    const away = performance.now() - attentionAt;
    let step = DEEP_AT.filter(t => away > t).length;
    if (covered > .75) step = Math.max(step, 2);
    // (the last step only for walls that don't already slow themselves: Ink Map, resting at 12 on its own, cost more at 8)
    if (step === 3 && window.__twCalm <= Q.deep[1]) step = 2;
    return step ? Math.min(r, Q.deep[step - 1]) : r; };
  // how much of this display your windows cover, on a coarse grid (their rects are in the page's device pixels)
  const coverage = s => { try { const m = JSON.parse(s), W = innerWidth * devicePixelRatio, H = innerHeight * devicePixelRatio; let hit = 0;
      for (let j = 0; j < 12; j++) for (let i = 0; i < 16; i++) { const x = (i + .5) * W / 16, y = (j + .5) * H / 12;
        if ((m.r || []).some(([l, t, r, b]) => x >= l && x < r && y >= t && y < b)) hit++; }
      return hit / 192; } catch (_) { return 0; } };
  let boostUntil = 0, hoverUntil = 0, settleUntil = 0;
  let paceK = 1;   // 2 on battery when Settings says calmer
  const extend = (until, ms) => Math.max(until, performance.now() + ms);

  // fast movers keep each step small by moving no faster than the frames they can get allow
  window.__twMaxRate = () => LIVE / paceK;
  window.__twHover = ms => { const was = rateNow(); hoverUntil = extend(hoverUntil, ms); if (rateNow() > was) hurry(); };
  window.__twBoost = ms => { const was = rateNow(); boostUntil = extend(boostUntil, ms); if (rateNow() > was) hurry(); };
  window.__twSettle = ms => { settleUntil = extend(settleUntil, ms); window.__twBoost(ms); };
  window.__twSettling = () => performance.now() < settleUntil;

  const deliver = window.__hostSend;
  window.__hostSend = s => {
    if (s.startsWith('{"t":"pace"')) { try { paceK = +JSON.parse(s).k || 1; } catch (_) { } return; }
    const pointer = s.startsWith('{"t":"cursor"') && s.charCodeAt(13) === 44;   // {"t":"cursor", (not cursorOff)
    if (s.startsWith('{"t":"dicons"')) window.__dicons = s;                     // read by the bench probes
    if (pointer) window.__twOver = s.indexOf('"w":1') >= 0;                     // over a window, not the wallpaper
    if ((pointer && !window.__twOver) || s.startsWith('{"t":"windows"') || window.__live) attentionAt = performance.now();   // (out of deep rest)
    if (s.startsWith('{"t":"windows"')) covered = coverage(s);
    if (window.__live) window.__twBoost(900);
    else if (pointer && !window.__twOver) window.__twHover(900);
    deliver(s);
  };

  const raf = window.requestAnimationFrame.bind(window);
  let due = 0, lastT = -1, go = false;
  function rateNow() { const now = performance.now(); return now < boostUntil ? LIVE : now < hoverUntil ? Math.max(HOVER, calmRate()) : calmRate(); }
  // A loop that isn't due for a while sleeps on a timer rather than waking at every vsync to find it isn't due yet.
  // A drag or the pointer arriving wakes the sleepers at once: the first frames of a move never wait out a calm step.
  const sleeping = new Map();
  const sleep = (tick, wait) => { const id = setTimeout(() => { sleeping.delete(id); raf(tick); }, wait); sleeping.set(id, tick); };
  function hurry() {
    due = Math.min(due, performance.now());   // (a loop not running yet must not wait out the calm step either)
    if (!sleeping.size) return;
    for (const [id, tick] of sleeping) { clearTimeout(id); raf(tick); }
    sleeping.clear();
  }
  let rafSeq = 0; const pending = new Set(), cancelled = new Set();
  window.cancelAnimationFrame = id => { if (pending.delete(id)) cancelled.add(id); };
  window.requestAnimationFrame = cb => {
    const id = ++rafSeq, wait = due - performance.now() - 6; pending.add(id);
    if (wait > 4) sleep(tick, wait); else raf(tick);
    return id;
    function tick(t) {
    if (cancelled.has(id)) { cancelled.delete(id); return; }
    if (t !== lastT) {
      lastT = t;
      const step = paceK * 1000 / rateNow();
      go = t + 2 >= due;
      if (go) due = due + step < t ? t + step : due + step;          // back from a rest: the next frame is a step away, not the next vsync
    }
    if (!go) {
      const wait = due - t - 6;
      if (wait > 4) sleep(tick, wait); else raf(tick);
      return;
    }
    pending.delete(id);
    if (!window.__prof) return cb(t);
    const start = performance.now();
    cb(t);
    window.__prof.n++;
    window.__prof.ms += performance.now() - start;
    }
  };
})
