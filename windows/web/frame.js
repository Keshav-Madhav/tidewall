// Runs in every frame of the Settings window (as the macOS app's frame shim does). The preview frame is a real wall page:
// it gets the host surface it expects, but its messages go to the page around it, which plays host (a pretend desktop
// with windows you can drag).
(() => {
  if (window.top === window) return;
  // the preview is shown small: render at the pixels it's shown at, not at the full desktop's size
  const pd = parseFloat(new URLSearchParams(location.search).get('pdpr'));
  if (pd > 0) try { Object.defineProperty(window, 'devicePixelRatio', { get: () => pd, configurable: true }); } catch (_) {}
  // messages go only to, and are taken only from, the page around this frame
  const up = (location.ancestorOrigins && location.ancestorOrigins[0]) || '*';
  const ls = [];
  const shim = { postMessage: m => parent.postMessage({ __twFrom: typeof m === 'string' ? m : JSON.stringify(m) }, up),
    addEventListener: (t, f) => { if (t === 'message') ls.push(f); }, removeEventListener: () => {} };
  const chrome = window.chrome || (window.chrome = {});
  try { Object.defineProperty(chrome, 'webview', { get: () => shim, configurable: true }); } catch (_) { chrome.webview = shim; }
  addEventListener('message', e => {
    if (e.source !== parent || !e.data || (up !== '*' && e.origin !== up)) return;
    if (e.data.__twFree) free();
    else if (e.data.__tw !== undefined) for (const f of ls) f({ data: e.data.__tw });
  });
  window.__opaque = true;
  // each WebGL context remembered on its canvas: the window lets go of them the moment this preview is replaced (free),
  // and one lost any other way (displays sleeping and waking, a GPU switch) reloads the preview once it can be seen,
  // never in a loop (each loss within two minutes waits longer), as wallpapers do (themes/host/early.js)
  let freeing = false, timer = 0;
  const losses = () => { try { return JSON.parse(sessionStorage.__twLost || '[]').filter(t => Date.now() - t < 120000); } catch (_) { return []; } };
  const reload = () => { if (!document.hidden) return location.reload();
    document.addEventListener('visibilitychange', function seen() { if (!document.hidden) { document.removeEventListener('visibilitychange', seen); location.reload(); } }); };
  const lost = () => { const r = losses(); r.push(Date.now()); try { sessionStorage.__twLost = JSON.stringify(r); } catch (_) {}
    clearTimeout(timer); timer = setTimeout(reload, r.length > 3 ? 30000 : r.length > 1 ? 8000 : 2500); };
  const back = () => { if (losses().length <= 3) { clearTimeout(timer); timer = setTimeout(reload, 0); } };
  const free = window.__twFree = () => { freeing = true; clearTimeout(timer);
    document.querySelectorAll('canvas').forEach(c => { const x = c.__twGL && c.__twGL.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }); };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) {
    const c = gc.call(this, type, ...a);
    if (c && String(type).indexOf('webgl') === 0 && !this.__twGL) {
      this.__twGL = c;
      this.addEventListener('webglcontextlost', e => { if (!freeing && this.isConnected) { e.preventDefault(); lost(); } });
      this.addEventListener('webglcontextrestored', () => { if (!freeing && this.isConnected) back(); });
    }
    return c;
  };
})();
