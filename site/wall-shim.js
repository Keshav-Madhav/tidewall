// Lets a wall run inside a web page: the embedding page plays Tidewall's part (it says where the "windows" are)
(() => {
  if (window.top === window) return;
  const pd = parseFloat(new URLSearchParams(location.search).get('pdpr'));
  if (pd > 0) try { Object.defineProperty(window, 'devicePixelRatio', { get: () => pd, configurable: true }); } catch (_) {}
  // messages go only to, and are taken only from, the page this wall is embedded in, where the browser can say which
  let up = '*';
  try { up = (location.ancestorOrigins && location.ancestorOrigins[0]) || new URL(document.referrer).origin; } catch (_) {}
  if (!up || up === 'null') up = '*';
  const ls = [];
  window.chrome = window.chrome || {};
  window.chrome.webview = { postMessage: m => parent.postMessage({ __twFrom: typeof m === 'string' ? m : JSON.stringify(m) }, up),
    addEventListener: (t, f) => { if (t === 'message') ls.push(f); }, removeEventListener: () => {} };
  addEventListener('message', e => { if (e.source === parent && (up === '*' || e.origin === up) && e.data && e.data.__tw !== undefined) for (const f of ls) f({ data: e.data.__tw }); });
  window.__opaque = true;
  // A lost WebGL context (a GPU reset, the graphics switching, a night in a background tab) would leave the wall showing
  // only its background for good: reload it once it can be seen, never in a loop (each loss within two minutes waits
  // longer), as the app's wallpapers do (themes/host/early.js)
  let timer = 0;
  const losses = () => { try { return JSON.parse(sessionStorage.__twLost || '[]').filter(t => Date.now() - t < 120000); } catch (_) { return []; } };
  const reload = () => { if (!document.hidden) return location.reload();
    document.addEventListener('visibilitychange', function seen() { if (!document.hidden) { document.removeEventListener('visibilitychange', seen); location.reload(); } }); };
  const lost = () => { const r = losses(); r.push(Date.now()); try { sessionStorage.__twLost = JSON.stringify(r); } catch (_) {}
    clearTimeout(timer); timer = setTimeout(reload, r.length > 3 ? 30000 : r.length > 1 ? 8000 : 2500); };
  const back = () => { if (losses().length <= 3) { clearTimeout(timer); timer = setTimeout(reload, 0); } };
  const gc = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...a) {
    const c = gc.call(this, type, ...a);
    if (c && String(type).indexOf('webgl') === 0 && !this.__twWatched) {
      this.__twWatched = true;
      this.addEventListener('webglcontextlost', e => { if (this.isConnected) { e.preventDefault(); lost(); } });
      this.addEventListener('webglcontextrestored', () => { if (this.isConnected) back(); });
    }
    return c;
  };
})();
