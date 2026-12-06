import Cocoa

/// Where every window is, from the window list (which needs no permission): a look 4 times a second while nothing moves,
/// at 120 Hz from the moment the mouse moves or an app activates, hides, launches or quits, or a ⌘ shortcut is pressed.
final class Tracker {
  var onUpdate: (_ rects: [CGRect], _ live: Bool) -> Void = { _, _ in }
  var onCursor: (CGPoint) -> Void = { _ in }
  private(set) var owners: [String] = []
  private(set) var polls = 0
  private(set) var pollMs = 0.0

  static var idle = false
  static var allHidden = false
  /// Some page on a showing screen follows the pointer (else the mouse moving needs no ticks of ours).
  static var wantsCursor = true
  /// Stage Manager thumbnails and badges seen in the last read (macOS draws them tilted), and desktop widgets.
  static var stageRects = Set<RectKey>()
  static var widgetRects = Set<RectKey>()
  /// Notification Center as the window list names it (the spelling follows this Mac's language).
  static let notificationCentreNames: Set<String> = ["Notification Centre", "Notification Center"]

  /// An app whose windows are desktop widgets: Notification Center, or Xcode's widget simulator.
  static func isWidgetApp(_ owner: String) -> Bool { notificationCentreNames.contains(owner) || owner == "WidgetKit Simulator" }
  private static var widgetPid: [pid_t: Bool] = [:]

  private static let idleInterval = 0.25
  /// A window opened or closed from the keyboard (⌘N, ⌘W) is news nothing sends us, and at 4 looks a second it reached
  /// the walls up to a quarter second late. Watching keys needs a permission we don't ask for, but the system's clock of
  /// the last key press doesn't: read 30 times a second (microseconds), it sets off 120 Hz looks for half a second after
  /// a ⌘ shortcut, and one look just after any other key (Esc or Return closing a panel), at most 8 a second.
  private static var watchKeys: Bool { Cfg.reactWindows && !idle && !allHidden }
  private var restTick: Double { Self.watchKeys ? min(slowInterval, 1.0 / 30) : slowInterval }
  private var lastKeyAt = 0.0, keyLookAt = 0.0

  private let me = ProcessInfo.processInfo.processIdentifier
  private var timer: Timer?
  private var fastTimer = false
  private var timerInterval = 0.0
  private var mouseMonitor: Any?
  private var last: [CGRect] = []
  private var lastPoll = 0.0
  private var burstUntil = 0.0
  private var mouseUntil = 0.0
  private var pressUntil = 0.0
  private var lastCursor = CGPoint(x: -1, y: -1)
  private var lastCursorT = 0.0
  private var wasDragging = false
  private var activity: NSObjectProtocol?
  private var lastFastT = 0.0

  private struct PollStats { var since = 0.0, polls = 0, updates = 0, maxGap = 0.0 }
  private var stats = PollStats()

  func start() {
    schedule(interval: restTick)
    let mouse: NSEvent.EventTypeMask = [.mouseMoved, .leftMouseDown, .leftMouseDragged, .leftMouseUp]
    mouseMonitor = NSEvent.addGlobalMonitorForEvents(matching: mouse) { [weak self] e in
      guard let self, !Self.idle else { return }
      // the pointer just moving: ticks only to pass it on (at the 60 the pages take), and none if no page wants it;
      // a press (a drag may start) watches the windows at 120 Hz
      if e.type == .mouseMoved { guard Self.wantsCursor else { return } } else { pressUntil = now() + 0.4 }
      mouseUntil = now() + 0.4
      schedule(interval: e.type == .mouseMoved && now() >= pressUntil ? Self.cursorInterval : Self.fastInterval)
    }
    let nc = NSWorkspace.shared.notificationCenter
    for n in [NSWorkspace.didActivateApplicationNotification, NSWorkspace.activeSpaceDidChangeNotification,
              NSWorkspace.didHideApplicationNotification, NSWorkspace.didUnhideApplicationNotification,
              NSWorkspace.didLaunchApplicationNotification, NSWorkspace.didTerminateApplicationNotification] {
      nc.addObserver(forName: n, object: nil, queue: .main) { [weak self] _ in self?.burst(1.2) }
    }
  }

  func burst(_ s: Double) {
    burstUntil = max(burstUntil, now() + s)
    lastPoll = 0
    schedule(interval: Self.fastInterval)
  }

  func forceResend() {
    last = [CGRect(x: -1, y: -1, width: 0, height: 0)]
    lastPoll = 0
  }

  private func now() -> Double { ProcessInfo.processInfo.systemUptime }

  /// Every screen covered: a look twice a second is plenty; resting (paused, locked, asleep, idle), every 2 s.
  private var slowInterval: Double { Self.idle ? 2 : Self.allHidden ? 0.5 : Self.idleInterval }
  private static let fastInterval = 1.0 / 120, cursorInterval = 1.0 / 60

  /// Ticks every `interval`; a faster timer already running stays (a press beats the pointer moving).
  private func schedule(interval: Double) {
    let fast = interval < restTick
    if timer != nil && (interval == timerInterval || (fast && fastTimer && timerInterval < interval)) { return }
    timer?.invalidate()
    fastTimer = fast
    timerInterval = interval
    let t = Timer(timeInterval: interval, repeats: true) { [weak self] _ in self?.tick() }
    t.tolerance = fast ? 0.002 : min(0.03, interval * 0.25)
    RunLoop.main.add(t, forMode: .common)
    timer = t
  }

  private func tick() {
    let t = now()
    trackCursor(at: t)
    var keyLook = false
    if Self.watchKeys {
      let at = t - CGEventSource.secondsSinceLastEventType(.combinedSessionState, eventType: .keyDown)
      if lastKeyAt == 0 { lastKeyAt = at }
      else if at > lastKeyAt + 0.001 {
        lastKeyAt = at
        if CGEventSource.flagsState(.combinedSessionState).contains(.maskCommand) { burst(0.5) }
        else if keyLookAt == 0 { keyLookAt = max(t + 0.05, lastPoll + 0.125) }
      }
      if keyLookAt > 0 && t >= keyLookAt { keyLookAt = 0; keyLook = true }
    }
    let dragging = NSEvent.pressedMouseButtons & 1 != 0 || SimInput.pressed
    let fast = dragging || t < burstUntil
    if !fast && t > mouseUntil && (fastTimer || timerInterval != restTick) { schedule(interval: restTick) }
    else if !fast && t > pressUntil && timerInterval == Self.fastInterval {   // the press is over, the pointer still moving
      timer?.invalidate(); timer = nil
      schedule(interval: Self.wantsCursor ? Self.cursorInterval : restTick)
    }
    holdLowLatency(fast, at: t)
    // fast: every tick, as the page paces itself to its own fps
    guard fast || keyLook || t - lastPoll >= (Self.idle ? 2 : slowInterval) else { return }
    if fast && lastPoll > 0 { stats.maxGap = max(stats.maxGap, t - lastPoll) }
    lastPoll = t

    let started = DispatchTime.now().uptimeNanoseconds
    let found = Self.read(excluding: me)
    let rects = found.map { $0.0 }
    pollMs += Double(DispatchTime.now().uptimeNanoseconds - started) / 1e6
    polls += 1

    if rects == last {
      if wasDragging && !dragging { onUpdate(rects, false) }
      wasDragging = dragging
      return
    }
    wasDragging = dragging
    last = rects
    owners = found.map { $0.1 }
    if !dragging { burst(0.6) }   // things animate (Stage Manager, minimising): keep watching
    onUpdate(rects, dragging)     // live while your hand is on a window; changes made by macOS always glide
    stats.updates += 1
    logStats(at: t)
  }

  /// The pointer, at most 60 times a second: the pages draw at most 60 fps while you work, so more is only overhead.
  private func trackCursor(at t: Double) {
    guard t - lastCursorT >= 1.0 / 60 - 0.004 else { return }   // (slack: a tick a hair early mustn't halve the rate)
    let m = SimInput.point ?? NSEvent.mouseLocation
    guard m != lastCursor else { return }
    lastCursor = m
    lastCursorT = t
    if let h = NSScreen.screens.first?.frame.height { onCursor(CGPoint(x: m.x, y: h - m.y)) }
  }

  private func holdLowLatency(_ fast: Bool, at t: Double) {
    if fast && activity == nil {
      activity = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .latencyCritical],
                                                       reason: "tracking moving windows")
    } else if !fast, let a = activity, t - lastFastT > 2 {
      ProcessInfo.processInfo.endActivity(a)
      activity = nil
    }
    if fast { lastFastT = t }
  }

  /// Polling while windows move: every second in a test run, every half minute otherwise (in a problem report's log
  /// tail, a line a second of dragging buried everything else).
  private func logStats(at t: Double) {
    guard t - stats.since >= (benchMode ? 1 : 30) else { return }
    let rate = Double(polls - stats.polls) / (t - stats.since)
    log(String(format: "HOST polls/s=%.0f updates=%d maxGap=%dms", rate, stats.updates, Int(stats.maxGap * 1000)))
    stats = PollStats(since: t, polls: polls)
  }

  // MARK: reading the window list

  /// Windows, Stage Manager's strip and desktop widgets at least 40 pt each way, with their owners' names.
  private static func read(excluding me: pid_t) -> [(CGRect, String)] {
    stageRects.removeAll()
    widgetRects.removeAll()
    // Read straight from the CF list, a field at a time: bridging the whole list into Swift dictionaries cost more than
    // the list itself, several times a second. System windows on other layers are dropped before anything else is read.
    let options: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    guard let list = CGWindowListCopyWindowInfo(options, kCGNullWindowID) else { return [] }
    var out: [(CGRect, String)] = []
    for i in 0..<CFArrayGetCount(list) {
      let w = unsafeBitCast(CFArrayGetValueAtIndex(list, i), to: CFDictionary.self)
      guard let layer = (field(w, kCGWindowLayer) as? NSNumber)?.intValue, layer <= 0,
            let pid = (field(w, kCGWindowOwnerPID) as? NSNumber)?.int32Value, pid != me || layer == 0,
            let b = field(w, kCGWindowBounds), CFGetTypeID(b) == CFDictionaryGetTypeID(),
            let r = CGRect(dictionaryRepresentation: unsafeBitCast(b, to: CFDictionary.self)), r.width >= 40, r.height >= 40
      else { continue }
      let owner = field(w, kCGWindowOwnerName) as? String ?? ""
      let alpha = (field(w, kCGWindowAlpha) as? NSNumber)?.doubleValue ?? 1
      // desktop widgets live on a layer below the windows
      let widget = layer < 0 && (isWidgetOwner(pid) || notificationCentreNames.contains(owner))
      guard layer == 0 || widget, alpha > 0.05 else { continue }
      // Stage Manager thumbnails and their apps' proxies share a rect: keep one, named after the app
      if let same = out.firstIndex(where: { $0.0 == r }) {
        if out[same].1 == "WindowManager" { out[same].1 = owner }
        stageRects.insert(r.key)
      } else {
        out.append((r, owner))
      }
      if owner == "WindowManager" { stageRects.insert(r.key) }
      if widget { widgetRects.insert(r.key) }
    }
    return out
  }

  private static func field(_ d: CFDictionary, _ key: CFString) -> AnyObject? {
    CFDictionaryGetValue(d, Unmanaged.passUnretained(key).toOpaque())
      .map { Unmanaged<AnyObject>.fromOpaque($0).takeUnretainedValue() }
  }

  private static func isWidgetOwner(_ pid: pid_t) -> Bool {
    if let known = widgetPid[pid] { return known }
    let isWidget = NSRunningApplication(processIdentifier: pid)?.bundleIdentifier == "com.apple.notificationcenterui"
    widgetPid[pid] = isWidget
    return isWidget
  }
}

/// A window's box as a set key, edge for edge. (Keyed by the box's description, it cost a string format per window,
/// per wall, at up to 120 looks a second.)
struct RectKey: Hashable {
  let x, y, w, h: CGFloat
}

extension CGRect {
  var key: RectKey { RectKey(x: origin.x, y: origin.y, w: size.width, h: size.height) }
}

/// Whether less than 1 pt² of a screen shows past the windows: the uncovered area by coordinate compression, stopping
/// as soon as the answer is known. A handful of rects take microseconds, and a 2 pt sliver between windows still counts
/// (no sampling to miss it).
func isCovered(_ screen: CGRect, _ rects: [CGRect]) -> Bool {
  let rs = rects.map { $0.intersection(screen) }.filter { !$0.isNull && $0.width > 0 && $0.height > 0 }
  if rs.isEmpty { return Double(screen.width * screen.height) < 1 }
  if rs.contains(where: { $0.contains(screen) }) { return true }
  let xs = Array(Set(rs.flatMap { [$0.minX, $0.maxX] } + [screen.minX, screen.maxX])).sorted()
  let ys = Array(Set(rs.flatMap { [$0.minY, $0.maxY] } + [screen.minY, screen.maxY])).sorted()
  var free = 0.0
  for i in 0..<(xs.count - 1) {
    for j in 0..<(ys.count - 1) {
      let centre = CGPoint(x: (xs[i] + xs[i + 1]) / 2, y: (ys[j] + ys[j + 1]) / 2)
      if !rs.contains(where: { $0.contains(centre) }) { free += Double((xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j])); if free >= 1 { return false } }
    }
  }
  return free < 1
}

