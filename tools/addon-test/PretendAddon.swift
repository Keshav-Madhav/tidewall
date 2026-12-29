// A pretend add-on for tools/addon-test.sh: it speaks the add-on side of docs/ADDONS.md §3 as "testaddon" and logs
// everything it hears, with the types it arrived as, to the file its Info.plist names (TestLog). It never answers or
// posts for any other id, so the real add-ons on the Mac are left alone. Its live preview (§7): a test pattern, a
// colour that changes with each press, and every message logged as LIVE ….
import Cocoa

let id = "testaddon"
let logPath = Bundle.main.object(forInfoDictionaryKey: "TestLog") as? String ?? "/dev/null"
/// Its bundle's own version (a copy updated in place says the new one).
let myVersion = Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "2.0"
func log(_ s: String) {
  guard let h = FileHandle(forWritingAtPath: logPath) ?? {
    FileManager.default.createFile(atPath: logPath, contents: nil)
    return FileHandle(forWritingAtPath: logPath)
  }() else { return }
  h.seekToEndOfFile()
  h.write((s + "\n").data(using: .utf8)!)
  try? h.close()
}
func show(_ v: Any) -> String {
  switch v {
  case let n as NSNumber where CFGetTypeID(n) == CFBooleanGetTypeID(): return "\(n.boolValue) Bool"
  case let n as NSNumber: return "\(n) Number"
  case let s as String: return "\(s) String"
  case let a as [Any]: return "[\(a.map { "\($0)" }.joined(separator: ","))] Array"
  case let d as [String: Any]: return "{\(d.keys.sorted().map { "\($0):\(d[$0]!)" }.joined(separator: ","))} Dictionary"
  default: return "\(v) \(type(of: v))"
  }
}

final class Pretend: NSObject {
  var values: [String: Any] = ["enabled": true, "lyrics": true, "motion": "Music", "glow": 0.6, "tint": "#b63cff", "hidden": [String]()]
  var menuHidden = false
  let dnc = DistributedNotificationCenter.default()

  func start() {
    for (name, sel) in [("app.tidewall.addon.hello", #selector(hello(_:))), ("app.tidewall.addon.set", #selector(set(_:))),
                        ("app.tidewall.addon.action", #selector(action(_:))), ("app.tidewall.addon.preview", #selector(preview(_:)))] {
      dnc.addObserver(self, selector: sel, name: .init(name), object: nil, suspensionBehavior: .deliverImmediately)
    }
    log("LAUNCHED pid=\(getpid()) version=\(myVersion)")
    state()
    // opened again from Finder while its icon is hidden, as it were: it asks Tidewall for its panel
    DispatchQueue.main.asyncAfter(deadline: .now() + 3) { [self] in
      log("REQUEST openPanel")
      dnc.postNotificationName(.init("app.tidewall.addon.request"), object: nil, userInfo: ["id": id, "request": "openPanel"],
                               deliverImmediately: true)
    }
    // a change made in its own panel, as it were: Tidewall's page must show it
    DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [self] in
      values["motion"] = "Still"
      log("OWN motion=Still")
      state()
    }
  }

  func state() {
    dnc.postNotificationName(.init("app.tidewall.addon.state"), object: nil,
                             userInfo: ["id": id, "pid": Int(getpid()), "version": myVersion, "values": values, "menuHidden": menuHidden],
                             deliverImmediately: true)
  }

  @objc func hello(_ n: Notification) {
    let u = n.userInfo ?? [:]
    log("HELLO pid=\(show(u["pid"] ?? "none")) menuBar=\(show(u["menuBar"] ?? "none"))")
    menuHidden = (u["menuBar"] as? [String: String])?[id] == "tidewall"
    state()
  }

  @objc func set(_ n: Notification) {
    let u = n.userInfo ?? [:]
    guard u["id"] as? String == id, let key = u["key"] as? String, let v = u["value"] else { return }
    log("SET \(key) \(show(v))")
    guard values[key] != nil else { return log("REFUSED \(key)") }
    values[key] = v
    state()
  }

  @objc func action(_ n: Notification) {
    let u = n.userInfo ?? [:]
    guard u["id"] as? String == id, let a = u["action"] as? String else { return }
    log("ACTION \(a) anchor=\(u["anchor"].map(show) ?? "none")")
    if a == "quit" { log("QUIT"); exit(0) }
  }
}

// MARK: the live preview (§7)

/// shm_open(name, O_RDWR): opening, it takes no mode (variadic in C, which Swift can't call: two arguments are enough).
typealias ShmOpen = @convention(c) (UnsafePointer<CChar>, Int32) -> Int32
final class Live {
  let fd: Int32
  var source: DispatchSourceRead?
  var buffer = Data()
  var base: UnsafeMutableRawPointer?, length = 0
  var w = 0, h = 0, stride = 0, slots = 0, presses = 0
  var free: [Bool] = []

  init?(path: String) {
    fd = socket(AF_UNIX, SOCK_STREAM, 0)
    var addr = sockaddr_un()
    addr.sun_family = sa_family_t(AF_UNIX)
    let bytes = Array(path.utf8)
    guard bytes.count < 104 else { return nil }
    withUnsafeMutableBytes(of: &addr.sun_path) { p in p.copyBytes(from: bytes); p[bytes.count] = 0 }
    addr.sun_len = UInt8(MemoryLayout<sockaddr_un>.size)
    guard withUnsafePointer(to: &addr, { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }) == 0 else { return nil }
    let s = DispatchSource.makeReadSource(fileDescriptor: fd, queue: .main)
    s.setEventHandler { [weak self] in self?.readable() }
    s.resume()
    source = s
    send(["t": "hello", "version": myVersion])
  }

  func readable() {
    var chunk = [UInt8](repeating: 0, count: 8192)
    let n = read(fd, &chunk, chunk.count)
    if n <= 0 { log("LIVE closed"); source?.cancel(); source = nil; close(fd); return }
    buffer.append(contentsOf: chunk[0..<n])
    while let i = buffer.firstIndex(of: 10) {
      let line = buffer[buffer.startIndex..<i]
      buffer.removeSubrange(buffer.startIndex...i)
      guard let m = try? JSONSerialization.jsonObject(with: line) as? [String: Any], let t = m["t"] as? String else { continue }
      let num = { (k: String) in (m[k] as? NSNumber)?.doubleValue ?? -1 }
      switch t {
      case "start":
        log("LIVE start \(Int(num("width")))x\(Int(num("height")))@\(Int(num("scale"))) dark=\(m["dark"] as? Bool ?? false) slots=\(Int(num("slots")))")
        (w, h, stride, slots) = (Int(num("width") * num("scale")), Int(num("height") * num("scale")), Int(num("stride")), Int(num("slots")))
        free = Array(repeating: true, count: slots)
        guard let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "shm_open"), let name = m["shm"] as? String else { return }
        let f = unsafeBitCast(sym, to: ShmOpen.self)(name, O_RDWR)
        var st = stat()
        guard f >= 0, fstat(f, &st) == 0 else { return log("LIVE no memory") }
        length = Int(st.st_size)
        base = mmap(nil, length, PROT_READ | PROT_WRITE, MAP_SHARED, f, 0)
        close(f)
        send(["t": "mapped"])
        draw()
      case "released": if (0..<slots).contains(Int(num("slot"))) { free[Int(num("slot"))] = true }
      case "pointer":
        log("LIVE pointer \(m["kind"] as? String ?? "?") \(Int(num("x"))) \(Int(num("y"))) \(Int(num("clicks")))")
        if m["kind"] as? String == "down" { presses += 1; draw(); send(["t": "cursor", "name": "closedHand"]) }
      default: log("LIVE \(t) \((m["on"] as? Bool).map { "\($0)" } ?? "")")
      }
    }
  }

  /// The test pattern: teal (magenta after an odd number of presses), with a white square in the middle.
  func draw() {
    guard let base, let k = free.firstIndex(of: true) else { return }
    free[k] = false
    let px = (base + 16384 + k * stride * h).assumingMemoryBound(to: UInt8.self)
    let c: (UInt8, UInt8, UInt8) = presses % 2 == 0 ? (0xa8, 0xb3, 0x2c) : (0xc8, 0x2c, 0xd0)    // (B, G, R)
    for y in 0..<h { for x in 0..<w {
      let o = y * stride + x * 4, mid = abs(x - w / 2) < w / 8 && abs(y - h / 2) < h / 8
      (px[o], px[o + 1], px[o + 2], px[o + 3]) = mid ? (255, 255, 255, 255) : (c.0, c.1, c.2, 255)
    } }
    send(["t": "frame", "slot": k])
    log("LIVE frame \(k) presses=\(presses)")
  }

  func send(_ m: [String: Any]) {
    guard source != nil, var d = try? JSONSerialization.data(withJSONObject: m) else { return }
    d.append(10)
    d.withUnsafeBytes { p in _ = write(fd, p.baseAddress!, p.count) }
  }
}

extension Pretend {
  @objc func preview(_ n: Notification) {
    let u = n.userInfo ?? [:]
    guard u["id"] as? String == id else { return }
    if u["stop"] as? Bool == true { log("LIVE stop"); return }
    guard let path = u["socket"] as? String else { return }
    log("LIVE asked")
    live = Live(path: path)
    if live == nil { log("LIVE couldn't connect") }
  }
}
var live: Live?

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let pretend = Pretend()
pretend.start()
app.run()
