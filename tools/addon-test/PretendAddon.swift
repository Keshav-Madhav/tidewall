// A pretend add-on for tools/addon-test.sh: it speaks the add-on side of docs/ADDONS.md §3 as "testaddon" and logs
// everything it hears, with the types it arrived as, to the file its Info.plist names (TestLog). It never answers or
// posts for any other id, so the real add-ons on the Mac are left alone.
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
                        ("app.tidewall.addon.action", #selector(action(_:)))] {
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

let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let pretend = Pretend()
pretend.start()
app.run()
