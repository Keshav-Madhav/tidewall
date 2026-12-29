import Cocoa
import WebKit

/// Runs in every frame of the app window. The preview frame (a real theme page) gets the host surface it expects, but
/// its messages go to the page around it, which plays host: a pretend desktop with windows you can drag.
private let frameShim = """
(() => {
  if (window.top === window) return;
  // the preview is shown small: render at the pixels it's shown at, not at the full desktop's retina size
  const pd = parseFloat(new URLSearchParams(location.search).get('pdpr'));
  if (pd > 0) try { Object.defineProperty(window, 'devicePixelRatio', { get: () => pd, configurable: true }); } catch (_) {}
  // messages go only to, and are taken only from, the page around this frame
  const up = (location.ancestorOrigins && location.ancestorOrigins[0]) || '*';
  const ls = [];
  window.chrome = window.chrome || {};
  window.chrome.webview = { postMessage: m => parent.postMessage({ __twFrom: typeof m === 'string' ? m : JSON.stringify(m) }, up),
    addEventListener: (t, f) => { if (t === 'message') ls.push(f); }, removeEventListener: () => {} };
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
"""

/// The app window: themes with a live preview, the displays and the settings, as an HTML page (themes/ui) in a native,
/// translucent window. Its bridge to the page is in AppWindow+Bridge.swift.
final class AppWindow: NSObject, NSWindowDelegate, WKScriptMessageHandler, WKNavigationDelegate {
  private static let pageURL = URL(string: "tidewall://app/ui/index.html")!

  weak var app: App?
  var window: NSWindow?
  var web: WKWebView?
  /// The display the preview shows (Show on): a desktop pushed by the app, after a change, is that display's, not the main one's.
  var deskShown: CGDirectDisplayID?
  var pendingPage: String?
  let previewLines = LineLimiter()   // what the preview's page logs (AppWindow+Bridge)
  private var usageTimer: Timer?
  /// An add-on's live preview on its page (Addons/AddonLive.swift).
  let live = AddonLive()

  init(app: App) { self.app = app }

  func show(page: String? = nil) {
    if !benchBehind { NSApp.setActivationPolicy(.regular) }
    let fresh = window == nil
    if fresh { build() }
    if benchBehind, let w = window {
      keepBehind(w)
    } else {
      window?.makeKeyAndOrderFront(nil)
      NSApp.activate()
    }
    guard let page else { return }
    if fresh {
      pendingPage = page
    } else {
      showPage(page)
    }
  }

  /// Tests drive the window unseen (dev): behind the wallpaper, never key or active, with WebKit's occlusion detection
  /// off (a private call) so the page still renders.
  private func keepBehind(_ w: NSWindow) {
    w.level = behindLevel
    w.orderBack(nil)
    if let wv = web { keepDrawingWhenOccluded(wv) }
  }

  private func build() {
    let configuration = webConfiguration()
    let w = makeWindow()
    let backdrop = NSVisualEffectView()
    backdrop.material = .sidebar
    backdrop.blendingMode = .behindWindow
    backdrop.state = .followsWindowActiveState
    w.contentView = backdrop
    let wv = WKWebView(frame: backdrop.bounds, configuration: configuration)
    wv.autoresizingMask = [.width, .height]
    wv.navigationDelegate = self
    clearBackground(wv)
    backdrop.addSubview(wv)
    addTitlebarDragStrips(to: backdrop)
    wv.load(URLRequest(url: Self.pageURL))
    window = w
    web = wv
    live.addons = app?.addons
    NotificationCenter.default.addObserver(self, selector: #selector(seen), name: NSWindow.didChangeOcclusionStateNotification, object: w)
    _ = app?.usage.sample()
    startUsageTimer()
  }

  /// The window can be seen, or not (covered, minimised, on another Space): an add-on's live preview draws only while it can.
  @objc private func seen() {
    guard let w = window else { return }
    live.window(seen: benchBehind || (w.occlusionState.contains(.visible) && !w.isMiniaturized))   // (tests drive it behind the wallpaper)
  }

  /// A web process of its own: the preview can never stall the wallpapers, and it ends with the window.
  private func webConfiguration() -> WKWebViewConfiguration {
    let configuration = WKWebViewConfiguration()
    configuration.setURLSchemeHandler(SchemeHandler(), forURLScheme: "tidewall")
    let ucc = configuration.userContentController
    ucc.addUserScript(WKUserScript(source: frameShim, injectionTime: .atDocumentStart, forMainFrameOnly: false))
    ucc.add(WeakHandler(self), name: "ui")
    ucc.add(WeakHandler(self), name: "host")
    return configuration
  }

  private func makeWindow() -> NSWindow {
    let w = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 1180, height: 780),
                     styleMask: [.titled, .closable, .miniaturizable, .resizable, .fullSizeContentView],
                     backing: .buffered, defer: false)
    w.title = "Tidewall"
    w.titlebarAppearsTransparent = true
    w.titleVisibility = .hidden
    w.toolbar = NSToolbar(identifier: "tidewall")
    w.toolbarStyle = .unified
    w.minSize = NSSize(width: 960, height: 640)
    w.isReleasedWhenClosed = false
    w.delegate = self
    w.center()
    w.setFrameAutosaveName("TidewallWindow")
    return w
  }

  /// The page fills the window, title-bar area included, and WebKit ignores -webkit-app-region (an Electron-only
  /// feature): without these strips the window can't be dragged. 28 pt across the top, and the sidebar's empty top.
  private func addTitlebarDragStrips(to view: NSView) {
    let width = view.bounds.width, height = view.bounds.height
    let strips: [(NSRect, NSView.AutoresizingMask)] = [
      (NSRect(x: 0, y: height - 28, width: width, height: 28), [.width, .minYMargin]),
      (NSRect(x: 0, y: height - 52, width: 222, height: 52), [.minYMargin]),
    ]
    for (frame, resizing) in strips {
      let strip = TitlebarDrag(frame: frame)
      strip.autoresizingMask = resizing
      view.addSubview(strip)
    }
  }

  private func startUsageTimer() {
    usageTimer = Timer.common(2, repeats: true) { [weak self] _ in
      guard let w = self?.window, w.occlusionState.contains(.visible), !w.isMiniaturized else { return }
      self?.pushUsage()
    }
  }

  /// The page, its live preview and all their memory go with the window.
  func windowWillClose(_ n: Notification) {
    usageTimer?.invalidate()
    usageTimer = nil
    live.stop()
    NotificationCenter.default.removeObserver(self, name: NSWindow.didChangeOcclusionStateNotification, object: window)
    DispatchQueue.main.async { [weak self] in
      guard let self else { return }
      web?.configuration.userContentController.removeAllScriptMessageHandlers()
      web?.removeFromSuperview()
      web = nil
      window = nil
      NSApp.setActivationPolicy(.accessory)
      if args.contains("--ui-only") && !args.contains("--closetest") { NSApp.terminate(nil) }
    }
  }

  func webViewWebContentProcessDidTerminate(_ w: WKWebView) {
    log("[ui] web process ended; reloading")
    live.stop()
    w.load(URLRequest(url: Self.pageURL))
  }
}

/// A see-through strip over the page's title-bar area that behaves like a title bar: drag moves the window,
/// double-click does what System Settings ▸ Desktop & Dock says (zoom, minimise or nothing).
final class TitlebarDrag: NSView {
  override var mouseDownCanMoveWindow: Bool { true }

  override func mouseDown(with e: NSEvent) {
    guard let w = window else { return }
    if e.clickCount == 2 {
      switch UserDefaults.standard.string(forKey: "AppleActionOnDoubleClick") ?? "Maximize" {
      case "Minimize": w.performMiniaturize(nil)
      case "None": break
      default: w.performZoom(nil)
      }
      return
    }
    w.performDrag(with: e)
  }
}
