import Cocoa
import IOSurface
import WebKit

/// An add-on's live preview on its page in the Settings window (docs/ADDONS.md §7). The add-on's manifest asks for a
/// rectangle (`livePreview`: width and height in points); the page leaves an empty slot that size on the add-on's page
/// and says where it is, and how much of the page around it can be seen, whenever that changes (as it scrolls, as the
/// window resizes). A native view sits there above the page and shows the frames the add-on draws: Tidewall makes a
/// Unix socket and shared memory, tells the add-on (`app.tidewall.addon.preview` {id, socket}), and the add-on connects
/// and draws into the memory. The pointer over the view goes to the add-on (a scroll goes on to the page); the add-on
/// says what the pointer looks like. So an add-on shows exactly what its own window shows, drawn by its own code, and
/// Tidewall needs no code of its own for any add-on.
///
/// Nothing of it runs unless an add-on page with a live preview is showing: leaving the page, closing the window, the
/// add-on quitting or a minute with the window out of sight ends it (the socket closes; `{id, stop: true}` is posted
/// too). While the slot is scrolled out of sight or the window is covered, the add-on is told so (and draws nothing).
/// Each add-on's first frame is kept (Caches/addon-live/<id>-<scale>x-<appearance>.png) and shown the moment its page
/// opens next time, until its first new frame comes, so the preview is there with the page.
///
/// The socket carries a line of JSON each way per message. Tidewall: `start` {width, height, scale, dark, shm, stride,
/// slots} on connecting, then `visible` {on}, `dark` {on}, `pointer` {kind: down, drag, up, move or exit, x, y (points
/// from the slot's top left), clicks}, `magnify` {by}, `released` {slot}. The add-on: `hello` {version}, `mapped`,
/// `frame` {slot}, `cursor` {name: arrow, openHand, closedHand, pointingHand, crosshair or turn}. The memory (`shm`, a
/// POSIX shared memory name, unlinked once the add-on says `mapped`) holds `slots` frames of width × scale by height ×
/// scale pixels, BGRA, premultiplied, sRGB, `stride` bytes a row, the first 16384 bytes in. A slot is the add-on's to
/// draw into until it sends `frame`, and Tidewall's until it sends `released`.
final class AddonLive: NSObject {
  /// What the page asks for: the add-on, where its slot is and how much of the page around it can be seen (points from
  /// the web view's top left), and the page's appearance.
  struct Want: Equatable { var id: String, rect: CGRect, clip: CGRect, dark: Bool }

  weak var addons: Addons?
  private var session: Session?
  private var windowSeen = true
  /// When each add-on's preview last ended on its own (it quit, or never connected): it isn't asked again at once.
  private var ended: [String: Double] = [:]
  private var outOfSight: Timer?

  /// What the page last asked for, and its web view: the preview starts again from it when the window is seen again
  /// after a minute away, or a few seconds after the add-on's drawing ended by itself (the page says nothing new then).
  private var lastWant: Want?
  private weak var lastWeb: WKWebView?

  /// The page's slot moved, appeared or went (nil).
  func update(_ want: Want?, web: WKWebView) {
    (lastWant, lastWeb) = (want, web)
    guard let want, let a = addons?.addon(want.id), a.isRunning, a.linked, let size = Self.size(a.manifest) else { return stop() }
    if let s = session, s.id != want.id || s.size != size || s.scale != scale(web) { _ = s; stop() }
    if session == nil {
      if let t = ended[want.id], ProcessInfo.processInfo.systemUptime - t < 5 { return }
      guard let s = Session(id: want.id, size: size, scale: scale(web), dark: want.dark, owner: self) else { return log("[addons] \(want.id): no live preview (couldn't make its socket or memory)") }
      session = s
      web.superview?.addSubview(s.clip, positioned: .above, relativeTo: web)
      addons?.postPreview(want.id, socket: s.path)
      log("[addons] \(want.id): live preview asked for (\(Int(size.width))×\(Int(size.height)) at \(s.scale)x)")
    }
    session?.place(want, in: web)
    session?.seen(windowSeen)
  }

  /// The window can (or can't) be seen. A minute out of sight ends the preview; the page starts it again when it's back.
  func window(seen: Bool) {
    windowSeen = seen
    session?.seen(seen)
    outOfSight?.invalidate()
    outOfSight = seen ? nil : Timer.common(60, repeats: false) { [weak self] _ in self?.stop() }
    if seen, session == nil { again() }
  }

  /// The last thing the page asked for, asked again.
  private func again() {
    guard let w = lastWant, let web = lastWeb else { return }
    update(w, web: web)
  }

  func stop() {
    guard let s = session else { return }
    session = nil
    addons?.postPreview(s.id, socket: nil)
    s.end()
  }

  /// (the session) it ended by itself: the add-on closed the socket or never came
  fileprivate func lost(_ s: Session, _ why: String) {
    guard session === s else { return }
    log("[addons] \(s.id): live preview ended (\(why))")
    ended[s.id] = ProcessInfo.processInfo.systemUptime
    session = nil
    s.end()
    DispatchQueue.main.asyncAfter(deadline: .now() + 5.2) { [weak self] in if self?.session == nil, self?.lastWant?.id == s.id { self?.again() } }
  }

  private func scale(_ web: WKWebView) -> Int { Int((web.window?.backingScaleFactor ?? 2).rounded()) }

  #if TIDEWALL_DEV
  /// (tools/addon-test.sh) the pointer, as if over the slot; the frame it shows now, to a PNG, and what it is.
  func testPointer(_ kind: String, _ p: CGPoint, clicks: Int) { session?.pointer(kind, p, clicks: clicks) }
  func shot(_ path: String) -> String {
    guard let s = session?.lastShown else { return "none" }
    s.lock(options: .readOnly, seed: nil)
    defer { s.unlock(options: .readOnly, seed: nil) }
    let w = s.width, h = s.height, px = s.baseAddress.assumingMemoryBound(to: UInt8.self), o = (h / 2) * s.bytesPerRow + (w / 2) * 4
    let center = String(format: "%02x%02x%02x", px[o + 2], px[o + 1], px[o])
    let corner = String(format: "%02x%02x%02x", px[8 * s.bytesPerRow + 32 + 2], px[8 * s.bytesPerRow + 32 + 1], px[8 * s.bytesPerRow + 32])
    if let cs = CGColorSpace(name: CGColorSpace.sRGB), let c = CGContext(data: s.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: s.bytesPerRow, space: cs,
                                                                         bitmapInfo: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue),
       let img = c.makeImage(), let d = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, "public.png" as CFString, 1, nil) {
      CGImageDestinationAddImage(d, img, nil)
      CGImageDestinationFinalize(d)
    }
    return "\(w)x\(h) center=\(center) corner=\(corner) view=\(Int(session?.slot.frame.width ?? 0))x\(Int(session?.slot.frame.height ?? 0))"
  }
  #endif

  /// The size a manifest asks for, if it's one Tidewall shows (it fits the add-on's card: 160…720 by 120…540 points).
  static func size(_ m: [String: Any]) -> CGSize? {
    guard let l = m["livePreview"] as? [String: Any], let w = (l["width"] as? NSNumber)?.doubleValue, let h = (l["height"] as? NSNumber)?.doubleValue,
          (160...720).contains(w), (120...540).contains(h) else { return nil }
    return CGSize(width: w.rounded(), height: h.rounded())
  }

  // MARK: one preview

  fileprivate final class Session {
    let id: String, size: CGSize, scale: Int
    let path: String
    let clip = LiveClip(), slot = LiveSlot()
    private let dir: String, shmName: String
    private var listener: Int32 = -1, conn: Int32 = -1
    private var acceptSource: DispatchSourceRead?, readSource: DispatchSourceRead?
    private var buffer = Data()
    private var base: UnsafeMutableRawPointer?, length = 0
    private let stride: Int, slots = 3
    private let pw: Int, ph: Int
    private var surfaces: [IOSurface] = [], next = 0
    /// The surface the view shows now.
    private(set) var lastShown: IOSurface?
    private var dark: Bool
    private var visible: Bool?
    private var frames = 0
    private weak var owner: AddonLive?
    private var waiting: Timer?

    init?(id: String, size: CGSize, scale: Int, dark: Bool, owner: AddonLive) {
      (self.id, self.size, self.scale, self.dark, self.owner) = (id, size, scale, dark, owner)
      pw = Int(size.width) * scale
      ph = Int(size.height) * scale
      stride = (pw * 4 + 255) / 256 * 256
      // a folder only this user can open, for the socket
      var tmpl = Array((NSTemporaryDirectory() + "tw-live.XXXXXX").utf8CString)
      guard let d = mkdtemp(&tmpl) else { return nil }
      dir = String(cString: d)
      path = dir + "/s"
      shmName = "/twl.\(getpid()).\(UInt32.random(in: 0...UInt32.max))"
      guard path.utf8.count < 104 else { rmdir(dir); return nil }
      listener = Darwin.socket(AF_UNIX, SOCK_STREAM, 0)
      var addr = sockaddr_un()
      addr.sun_family = sa_family_t(AF_UNIX)
      let bytes = Array(path.utf8)
      withUnsafeMutableBytes(of: &addr.sun_path) { p in p.copyBytes(from: bytes); p[bytes.count] = 0 }
      addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
      let bound = withUnsafePointer(to: &addr) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.bind(listener, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } } == 0
      guard listener >= 0, bound, Darwin.listen(listener, 1) == 0 else { cleanUp(); return nil }
      // the frames' memory
      let fd = tw_shm_create(shmName, O_RDWR | O_CREAT | O_EXCL, 0o600)
      guard fd >= 0 else { cleanUp(); return nil }
      let page = Int(getpagesize())
      length = (16384 + stride * ph * slots + page - 1) / page * page
      if ftruncate(fd, off_t(length)) == 0, let p = mmap(nil, length, PROT_READ | PROT_WRITE, MAP_SHARED, fd, 0), p != MAP_FAILED { base = p }
      Darwin.close(fd)
      guard base != nil else { cleanUp(); return nil }
      // two surfaces the view shows in turn (a surface set again as it is wouldn't be drawn again), sRGB
      let srgb = CGColorSpace(name: CGColorSpace.sRGB)?.copyPropertyList()
      for _ in 0..<2 {
        guard let s = IOSurface(properties: [.width: pw, .height: ph, .bytesPerElement: 4, .pixelFormat: kCVPixelFormatType_32BGRA]) else { cleanUp(); return nil }
        if let srgb { IOSurfaceSetValue(s as IOSurfaceRef, kIOSurfaceColorSpace, srgb) }
        surfaces.append(s)
      }
      slot.session = self
      slot.layer?.contentsScale = CGFloat(scale)
      clip.addSubview(slot)
      if let poster = poster(dark: dark) { slot.show(poster) }
      let a = DispatchSource.makeReadSource(fileDescriptor: listener, queue: .main)
      a.setEventHandler { [weak self] in self?.accepted() }
      a.resume()
      acceptSource = a
      waiting = Timer.common(8, repeats: false) { [weak self] _ in
        guard let self, self.conn < 0 else { return }
        self.owner?.lost(self, "it never connected")
      }
    }

    /// Where the slot is and how much of the page can be seen, in the web view's points from its top left.
    func place(_ w: Want, in web: WKWebView) {
      guard let host = web.superview else { return }
      let h = web.frame.height
      func flip(_ r: CGRect) -> CGRect { CGRect(x: web.frame.minX + r.minX, y: web.frame.minY + h - r.maxY, width: r.width, height: r.height) }
      let c = flip(w.clip)
      if clip.superview !== host { host.addSubview(clip, positioned: .above, relativeTo: web) }
      CATransaction.begin()
      CATransaction.setDisableActions(true)
      clip.frame = c
      slot.frame = CGRect(x: w.rect.minX - w.clip.minX, y: w.rect.minY - w.clip.minY, width: w.rect.width, height: w.rect.height)   // (clip is flipped)
      CATransaction.commit()
      if w.dark != dark { dark = w.dark; send(["t": "dark", "on": dark]) }
      inSight = w.rect.intersects(w.clip)
      tellVisible()
    }
    private var inSight = true, windowSeen = true
    func seen(_ s: Bool) { windowSeen = s; tellVisible() }
    private func tellVisible() {
      let v = inSight && windowSeen
      guard v != visible else { return }
      visible = v
      send(["t": "visible", "on": v])
    }

    private func accepted() {
      let c = Darwin.accept(listener, nil, nil)
      guard c >= 0 else { return }
      guard conn < 0 else { Darwin.close(c); return }                 // (one add-on, once)
      // only a process of this user's
      var uid = uid_t(), gid = gid_t()
      guard getpeereid(c, &uid, &gid) == 0, uid == getuid() else { Darwin.close(c); return }
      conn = c
      waiting?.invalidate()
      var on: Int32 = 1
      setsockopt(c, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
      let r = DispatchSource.makeReadSource(fileDescriptor: c, queue: .main)
      r.setEventHandler { [weak self] in self?.readable() }
      r.resume()
      readSource = r
      acceptSource?.cancel(); acceptSource = nil
      send(["t": "start", "width": Int(size.width), "height": Int(size.height), "scale": scale, "dark": dark, "shm": shmName, "stride": stride, "slots": slots])
      if let v = visible { send(["t": "visible", "on": v]) }
    }

    private func readable() {
      var chunk = [UInt8](repeating: 0, count: 16384)
      let n = Darwin.read(conn, &chunk, chunk.count)
      if n <= 0 { owner?.lost(self, "the add-on closed it"); return }
      buffer.append(contentsOf: chunk[0..<n])
      if buffer.count > 1 << 20 { owner?.lost(self, "too much from the add-on"); return }
      while let i = buffer.firstIndex(of: 10) {
        let line = buffer[buffer.startIndex..<i]
        buffer.removeSubrange(buffer.startIndex...i)
        guard let m = try? JSONSerialization.jsonObject(with: line) as? [String: Any] else { continue }
        heard(m)
      }
    }

    private func heard(_ m: [String: Any]) {
      switch m["t"] as? String {
      case "hello": log("[addons] \(id): live preview connected (version \(m["version"] as? String ?? "?"))")
      case "mapped": shm_unlink(shmName)
      case "frame":
        guard let k = (m["slot"] as? NSNumber)?.intValue, (0..<slots).contains(k) else { return }
        show(k)
        send(["t": "released", "slot": k])
      case "cursor": slot.cursorName = m["name"] as? String ?? "arrow"
      default: break
      }
    }

    /// A frame the add-on drew: copied into the next surface, which the view then shows.
    private func show(_ k: Int) {
      guard let base else { return }
      let s = surfaces[next]
      next = (next + 1) % surfaces.count
      s.lock(options: [], seed: nil)
      let dst = s.baseAddress, rowBytes = s.bytesPerRow, src = base + 16384 + k * stride * ph
      if rowBytes == stride { memcpy(dst, src, stride * ph) }
      else { for y in 0..<ph { memcpy(dst + y * rowBytes, src + y * stride, pw * 4) } }
      s.unlock(options: [], seed: nil)
      slot.show(s)
      lastShown = s
      frames += 1
      if frames == 1 {
        log("[addons] \(id): live preview's first frame shown")
        keepPoster(src)
      }
    }

    func send(_ m: [String: Any]) {
      guard conn >= 0, var d = try? JSONSerialization.data(withJSONObject: m) else { return }
      d.append(10)
      d.withUnsafeBytes { p in
        var off = 0
        while off < p.count { let w = Darwin.write(conn, p.baseAddress! + off, p.count - off); if w <= 0 { break }; off += w }
      }
    }
    func pointer(_ kind: String, _ p: CGPoint, clicks: Int) { send(["t": "pointer", "kind": kind, "x": Double(p.x), "y": Double(p.y), "clicks": clicks]) }

    // the first frame kept, and shown at once next time
    private var posterURL: URL {
      let base = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
        .appendingPathComponent(TestIsolation.on ? "app.tidewall.isolated-test" : "app.tidewall", isDirectory: true).appendingPathComponent("addon-live", isDirectory: true)
      return base.appendingPathComponent("\(id)-\(scale)x-\(dark ? "dark" : "light").png")
    }
    private func poster(dark: Bool) -> CGImage? {
      guard let src = CGImageSourceCreateWithURL(posterURL as CFURL, nil), let img = CGImageSourceCreateImageAtIndex(src, 0, nil),
            img.width == pw, img.height == ph else { return nil }
      return img
    }
    private func keepPoster(_ src: UnsafeMutableRawPointer) {
      #if TIDEWALL_DEV
      if benchMode { return }                                    // (a test's add-on keeps nothing in your caches)
      #endif
      let data = Data(bytes: src, count: stride * ph), url = posterURL, (w, h, st) = (pw, ph, stride)
      DispatchQueue.global(qos: .utility).async {
        guard let provider = CGDataProvider(data: data as CFData), let cs = CGColorSpace(name: CGColorSpace.sRGB),
              let img = CGImage(width: w, height: h, bitsPerComponent: 8, bitsPerPixel: 32, bytesPerRow: st, space: cs,
                                bitmapInfo: CGBitmapInfo(rawValue: CGBitmapInfo.byteOrder32Little.rawValue | CGImageAlphaInfo.premultipliedFirst.rawValue),
                                provider: provider, decode: nil, shouldInterpolate: true, intent: .defaultIntent) else { return }
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        guard let d = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil) else { return }
        CGImageDestinationAddImage(d, img, nil)
        CGImageDestinationFinalize(d)
      }
    }

    func end() {
      waiting?.invalidate()
      clip.removeFromSuperview()
      slot.session = nil
      cleanUp()
    }

    private func cleanUp() {
      readSource?.cancel(); readSource = nil
      acceptSource?.cancel(); acceptSource = nil
      if conn >= 0 { Darwin.close(conn); conn = -1 }
      if listener >= 0 { Darwin.close(listener); listener = -1 }
      shm_unlink(shmName)
      if let base { munmap(base, length) }
      base = nil
      unlink(path); rmdir(dir)
    }
  }
}

/// The part of the page the live preview can be seen through: its view is cut to it (above, the window's top; below
/// and beside, the page's own edges).
final class LiveClip: NSView {
  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    layer?.masksToBounds = true
  }
  required init?(coder: NSCoder) { fatalError() }
  override var isFlipped: Bool { true }
  // (only the slot takes the pointer: the rest of the clip is the page's)
  override func hitTest(_ p: NSPoint) -> NSView? { let v = super.hitTest(p); return v === self ? nil : v }
}

/// The live preview itself: the add-on's frames, and the pointer passed on to it (a scroll goes on to the page).
final class LiveSlot: NSView {
  fileprivate weak var session: AddonLive.Session?
  /// What the add-on says the pointer looks like over it.
  var cursorName = "arrow" { didSet { if inside { cursor.set() } } }
  private var inside = false

  override init(frame: NSRect) {
    super.init(frame: frame)
    wantsLayer = true
    layer?.contentsGravity = .resize
    layer?.actions = ["contents": NSNull()]
  }
  required init?(coder: NSCoder) { fatalError() }
  override var isFlipped: Bool { true }

  func show(_ contents: Any) {
    CATransaction.begin()
    CATransaction.setDisableActions(true)
    layer?.contents = contents
    CATransaction.commit()
  }

  private var cursor: NSCursor {
    switch cursorName {
    case "openHand": return .openHand
    case "closedHand": return .closedHand
    case "pointingHand": return .pointingHand
    case "crosshair": return .crosshair
    case "turn": return LiveSlot.turn
    default: return .arrow
    }
  }
  /// Turning arrows: a drag here turns what's shown round.
  static let turn: NSCursor = {
    let img = NSImage(size: NSSize(width: 24, height: 24), flipped: false) { r in
      guard let sym = NSImage(systemSymbolName: "rotate.3d", accessibilityDescription: nil)?
        .withSymbolConfiguration(NSImage.SymbolConfiguration(pointSize: 15, weight: .semibold)) else { return false }
      let s = sym.size, at = NSRect(x: (r.width - s.width) / 2, y: (r.height - s.height) / 2, width: s.width, height: s.height)
      func tinted(_ c: NSColor) -> NSImage { NSImage(size: s, flipped: false) { b in sym.draw(in: b); c.set(); b.fill(using: .sourceAtop); return true } }
      let rim = tinted(.black), body = tinted(.white)
      for (dx, dy) in [(-1.0, 0.0), (1, 0), (0, -1), (0, 1), (-0.7, -0.7), (0.7, 0.7), (-0.7, 0.7), (0.7, -0.7)] { rim.draw(in: at.offsetBy(dx: dx, dy: dy)) }
      body.draw(in: at)
      return true
    }
    return NSCursor(image: img, hotSpot: NSPoint(x: 12, y: 12))
  }()

  private func at(_ e: NSEvent) -> CGPoint { convert(e.locationInWindow, from: nil) }
  override func mouseDown(with e: NSEvent) { session?.pointer("down", at(e), clicks: e.clickCount) }
  override func mouseDragged(with e: NSEvent) { session?.pointer("drag", at(e), clicks: e.clickCount) }
  override func mouseUp(with e: NSEvent) { session?.pointer("up", at(e), clicks: e.clickCount) }
  override func mouseMoved(with e: NSEvent) { inside = true; session?.pointer("move", at(e), clicks: 0); cursor.set() }
  override func mouseEntered(with e: NSEvent) { inside = true; session?.pointer("move", at(e), clicks: 0); cursor.set() }
  override func mouseExited(with e: NSEvent) { inside = false; session?.pointer("exit", at(e), clicks: 0); NSCursor.arrow.set() }
  override func cursorUpdate(with e: NSEvent) { cursor.set() }
  override func magnify(with e: NSEvent) { session?.send(["t": "magnify", "by": Double(e.magnification)]) }
  // a scroll scrolls the page, as it would anywhere else on it
  override func scrollWheel(with e: NSEvent) { (superview?.superview?.subviews.first { $0 is WKWebView })?.scrollWheel(with: e) }
  override func acceptsFirstMouse(for event: NSEvent?) -> Bool { true }
  override func updateTrackingAreas() {
    super.updateTrackingAreas()
    trackingAreas.forEach(removeTrackingArea)
    addTrackingArea(NSTrackingArea(rect: .zero, options: [.mouseMoved, .mouseEnteredAndExited, .cursorUpdate, .activeAlways, .inVisibleRect], owner: self))
  }
}
