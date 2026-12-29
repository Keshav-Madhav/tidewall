import Cocoa

/// Tidewall's side of the add-on contract (docs/ADDONS.md): finds each catalogue add-on through Launch Services, starts
/// the ones set to start with Tidewall, says hello (at launch, when its add-on settings change, every 60 s), keeps each
/// add-on's last state (what it says its settings are), and passes on what the Settings window and the menu change.
/// Getting and removing one is in AddonInstaller.swift.
///
/// A test run never talks to a real add-on: benches, --ui-only windows and isolated test copies are quiet (they find and
/// listen, but never post, start, install or remove anything) unless --addon-test swaps the catalogue for a pretend one.
final class Addons: NSObject {
  final class Addon {
    let entry: CatalogueEntry
    var id: String { entry.id }
    /// The installed app (nil: not installed), and its version.
    var url: URL?
    /// The installed bundle as last read (Addons.stamp): an update put in its place at the same path changes it.
    var stamp: String?
    /// The installed bundle's version, and the one the running add-on says it is (what's shown once it has said).
    var bundleVersion: String?
    var stateVersion: String?
    var version: String? { linked ? stateVersion ?? bundleVersion : bundleVersion }
    /// Its own manifest (Contents/Resources/TidewallAddon.json), else the catalogue's copy.
    var manifest: [String: Any]
    var running: NSRunningApplication?
    /// The process last seen running (nil: none), so a quit is noticed after the fact.
    var pid: pid_t?
    /// It answered this process with a state: it speaks the contract (an older version runs but never answers).
    var linked = false
    var runningSince = 0.0
    /// Its settings as it last said (every key its manifest names), kept between launches so a stopped add-on's page
    /// shows them rather than defaults.
    var values: [String: Any] = [:]
    var menuHidden = false
    /// Tidewall's own work on it now: "get", "uninstall" or "start"; how far (0…1); what went wrong last.
    var busy: String?
    var progress: Double?
    var error: String?
    var watch: NSKeyValueObservation?   // a download's progress
    var exitWatch: DispatchSourceProcess?

    init(_ entry: CatalogueEntry) {
      self.entry = entry
      manifest = entry.manifest
      values = Cfg.d.dictionary(forKey: "addon.\(entry.id).values") ?? [:]
    }

    var name: String { manifest["name"] as? String ?? entry.id.capitalized }
    var installed: Bool { url != nil }
    var isRunning: Bool { pretendRunning ?? running.map { !$0.isTerminated } ?? false }
    /// What Tidewall's menu shows for it: "tidewall" (its section; its own icon hides) or "both" (a small submenu).
    var menuBar: String { pretendMenuBar ?? Cfg.addonMenuBar(id) }
    /// --menu-shot's pretend add-on (development builds): running or not, and its menu-bar mode, as it says.
    var pretendRunning: Bool?
    var pretendMenuBar: String?
    /// Running, but not (yet) heard from: "waiting" for its first state, then "no" (an older version).
    var talk: String {
      guard isRunning else { return "" }
      if linked { return "yes" }
      return ProcessInfo.processInfo.systemUptime - runningSince < 6 ? "waiting" : "no"
    }

    /// Every settings item its manifest describes: its power switch first.
    var items: [[String: Any]] {
      let power = (manifest["power"] as? [String: Any]).map { p -> [String: Any] in
        var it = p
        it["type"] = "toggle"
        if it["label"] == nil { it["label"] = name }
        return it
      }
      let sections = manifest["sections"] as? [[String: Any]] ?? []
      return (power.map { [$0] } ?? []) + sections.flatMap { $0["items"] as? [[String: Any]] ?? [] }
    }

    func item(_ key: String) -> [String: Any]? { items.first { $0["key"] as? String == key } }

    /// A setting's value now (its default when the add-on hasn't said).
    func value(_ key: String) -> Any? { values[key] ?? item(key)?["default"] }

    /// Whether an item's dependsOn holds (docs: a key, { key, is } / { key, not }, or a list of them, all holding).
    func holds(_ dependsOn: Any?) -> Bool {
      switch dependsOn {
      case nil: return true
      case let list as [Any]: return list.allSatisfy(holds)
      case let key as String: return truthy(value(key))
      case let d as [String: Any]:
        let v = value(d["key"] as? String ?? "")
        if let want = d["is"] { return same(v, want) }
        if let not = d["not"] { return !same(v, not) }
        return truthy(v)
      default: return true
      }
    }

    /// The manifest's `menu` keys that Tidewall's menu can show: toggles and choices (anything else is left out).
    var menuItems: [[String: Any]] {
      (manifest["menu"] as? [String] ?? []).compactMap { key in
        guard let it = item(key), ["toggle", "choice"].contains(it["type"] as? String ?? "") else { return nil }
        return it
      }
    }

    var powerKey: String? { (manifest["power"] as? [String: Any])?["key"] as? String }

    /// The manifest's `actions`: what else it does when asked (Afterglow's `fullscreen`, "Full Screen"), each an item in
    /// its menu section and a button on its page. A plain-word name and a label each, at most four; the contract's own
    /// actions and Tidewall's are left out, and so is anything malformed.
    var actions: [(action: String, label: String, help: String?)] {
      var seen = Set<String>()
      let list = (manifest["actions"] as? [Any] ?? []).compactMap { $0 as? [String: Any] }.compactMap { d -> (String, String, String?)? in
        guard let name = d["action"] as? String, !name.isEmpty, name.count <= 40,
              name.allSatisfy({ $0.isASCII && ($0.isLetter || $0.isNumber || $0 == "-") }), !Addons.ownActions.contains(name),
              let label = (d["label"] as? String)?.trimmingCharacters(in: .whitespacesAndNewlines), !label.isEmpty, label.count <= 40,
              seen.insert(name).inserted else { return nil }
        return (name, label, d["help"] as? String)
      }
      return Array(list.prefix(4))
    }

    func has(action: String) -> Bool { actions.contains { $0.action == action } }
  }

  /// The contract's own actions (open, checkUpdate, quit) and Tidewall's own work on an add-on (get, start, uninstall,
  /// its homepage): a manifest's `actions` can't name these.
  static let ownActions: Set<String> = ["open", "checkUpdate", "quit", "get", "start", "uninstall", "homepage"]

  private(set) var list: [Addon] = []
  /// Something about an add-on changed (the menu and the Settings window then redraw).
  var onChange: (() -> Void)?
  /// Tidewall's menu-bar button, in screen coordinates: where `open` drops an add-on's panel from (Tidewall only).
  var anchor: () -> [Double]? = { nil }
  /// Finds and listens, but never posts, starts, installs or removes (test runs).
  let quiet: Bool
  private var timer: Timer?
  private var runningWatch: NSKeyValueObservation?
  private var changePending = false
  private var icons: [String: (path: String, data: String, menu: NSImage)] = [:]

  override init() {
    #if TIDEWALL_DEV
    quiet = !AddonTest.on && (benchMode || args.contains("--ui-only") || TestIsolation.on || args.contains("--menu-shot"))
    #else
    quiet = false
    #endif
    super.init()
    // an add-on that needs hardware this Mac doesn't have (Lidfall on a Mac with no lid) isn't offered at all
    list = Catalogue.entries.filter { Self.hasHardware($0.manifest) }.map(Addon.init)
  }

  func addon(_ id: String) -> Addon? { list.first { $0.id == id } }

  // MARK: start-up

  /// Find what's installed and running, listen for states, say hello, and keep at it every minute.
  func start() {
    DistributedNotificationCenter.default().addObserver(self, selector: #selector(received(_:)), name: .init(Self.stateName),
                                                        object: nil, suspensionBehavior: .deliverImmediately)
    DistributedNotificationCenter.default().addObserver(self, selector: #selector(requested(_:)), name: .init(Self.requestName),
                                                        object: nil, suspensionBehavior: .deliverImmediately)
    // any app starting or quitting (an add-on is a menu-bar app: macOS posts no launch or quit notice for those)
    runningWatch = NSWorkspace.shared.observe(\.runningApplications) { [weak self] _, _ in
      DispatchQueue.main.async { self?.refreshRunning() }
    }
    scan()
    hello()
    timer = Timer.common(60, repeats: true, tolerance: 5) { [weak self] _ in
      self?.scan()
      self?.hello()
    }
  }

  /// At launch: each installed add-on set to start with Tidewall that isn't running yet.
  func startWithTidewall() {
    for a in list where a.installed && !a.isRunning && Cfg.addonStart(a.id) { launch(a) }
  }

  // MARK: finding them

  /// Which add-ons are installed (Launch Services), where, which version, and with which manifest.
  func scan() {
    var changed = refreshRunning(notify: false)
    for a in list where reread(a, at: locate(a)) { changed = true }
    if changed { self.changed() }
  }

  /// Reads an add-on's bundle again (its version and its manifest) if it isn't the one last read: another path, or a
  /// new bundle at the same path. An add-on that updates itself keeps its path (its updater renames the new copy into
  /// place and opens it, as Afterglow 1.1.0 → 1.2.0 did), so only the bundle itself says it changed. True if it did.
  @discardableResult
  func reread(_ a: Addon, at url: URL?) -> Bool {
    let stamp = url.map(Self.stamp)
    guard url != a.url || stamp != a.stamp else { return false }
    let was = a.bundleVersion, samePath = url != nil && url == a.url
    a.url = url
    a.stamp = stamp
    a.bundleVersion = url.flatMap { Self.info($0)?["CFBundleShortVersionString"] as? String }
    a.manifest = url.flatMap { ownManifest($0, id: a.id) } ?? a.entry.manifest
    if samePath { log("[addons] \(a.id): a new bundle in its place (\(was ?? "?") → \(a.bundleVersion ?? "?")), its manifest read again") }
    return true
  }

  /// What tells one copy of a bundle from another at the same path: the version it says, and the file number, size and
  /// date of the bundle folder (a copy renamed into place is another folder), its Info.plist and its manifest.
  static func stamp(_ app: URL) -> String {
    let files = [app, app.appendingPathComponent("Contents/Info.plist"), app.appendingPathComponent("Contents/Resources/TidewallAddon.json")]
    let marks = files.map { f -> String in
      guard let at = try? FileManager.default.attributesOfItem(atPath: f.path) else { return "-" }
      let date = (at[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0
      return "\((at[.systemFileNumber] as? NSNumber)?.int64Value ?? 0):\((at[.size] as? NSNumber)?.int64Value ?? 0):\(date)"
    }
    return ([info(app)?["CFBundleShortVersionString"] as? String ?? "?"] + marks).joined(separator: " ")
  }

  /// Where an add-on is installed: the copy that's running, else the best copy Launch Services knows (never one in the
  /// Trash): one that is an add-on at all (ships its manifest: an older copy from before it joined Tidewall doesn't, and
  /// can't be told anything), then one in an Applications folder, then the newest version, then the newest copy.
  private func locate(_ a: Addon) -> URL? {
    if let r = a.running, !r.isTerminated, let u = r.bundleURL, !u.path.contains("/.Trash/") { return u }
    let apps = ["/Applications/", NSHomeDirectory() + "/Applications/"]
    let found = a.entry.bundleIds.flatMap { NSWorkspace.shared.urlsForApplications(withBundleIdentifier: $0) }
      .filter { !$0.path.contains("/.Trash/") && FileManager.default.fileExists(atPath: $0.path) }
      .map { u -> (url: URL, addon: Bool, apps: Bool, version: String, date: Date) in
        (u, ownManifest(u, id: a.entry.id) != nil, apps.contains { u.path.hasPrefix($0) },
         Self.info(u)?["CFBundleShortVersionString"] as? String ?? "0",
         (try? u.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast)
      }
    return found.max { x, y in
      x.addon != y.addon ? !x.addon : x.apps != y.apps ? !x.apps
        : x.version != y.version ? Updater.newer(y.version, than: x.version) : x.date < y.date
    }?.url
  }

  /// The manifest the app ships, if it's for this add-on.
  private func ownManifest(_ app: URL, id: String) -> [String: Any]? {
    guard let m = Catalogue.readManifest(app.appendingPathComponent("Contents/Resources/TidewallAddon.json")),
          m["id"] as? String == id else { return nil }
    return m
  }

  static func info(_ app: URL) -> NSDictionary? { NSDictionary(contentsOf: app.appendingPathComponent("Contents/Info.plist")) }

  /// Which add-ons run now. True if that changed. The process last seen is followed by its pid while it lives (asking
  /// by bundle id now and then came back empty for a running one); any other is found by its bundle ids.
  @discardableResult
  private func refreshRunning(notify: Bool = true) -> Bool {
    var changed = false
    for a in list {
      // the process is alive (the kernel says): it runs, whatever AppKit's list says. That list can lose a menu-bar
      // app for a moment while its details change (seen 5 s after starting Afterglow), which read as "stopped"; when
      // it really ends, the exit watch calls here and this check fails
      if let p = a.pid, a.running != nil, kill(p, 0) == 0 || errno == EPERM { continue }
      let known = a.pid.flatMap { NSRunningApplication(processIdentifier: $0) }.flatMap { $0.isTerminated ? nil : $0 }
      let now = known ?? a.entry.bundleIds.lazy.flatMap { NSRunningApplication.runningApplications(withBundleIdentifier: $0) }
        .first { !$0.isTerminated }
      guard now?.processIdentifier != a.pid else { continue }
      changed = true
      if let now { adopt(a, now) } else {
        log("[addons] \(a.id) stopped")
        a.pid = nil
        a.running = nil
        a.linked = false
        a.menuHidden = false
        a.exitWatch?.cancel()
        a.exitWatch = nil
      }
    }
    if changed && notify { self.changed() }
    return changed
  }

  /// A process of the add-on's, newly seen (found, or heard from): watched until it ends (the kernel says, crash or not).
  private func adopt(_ a: Addon, _ app: NSRunningApplication) {
    let pid = app.processIdentifier
    a.pid = pid
    a.running = app
    a.linked = false
    a.menuHidden = false
    a.runningSince = ProcessInfo.processInfo.systemUptime
    log("[addons] \(a.id) is running (pid \(pid))")
    // its bundle, read again: a new process may be a new version at the same path (it updated itself)
    if let u = app.bundleURL, !u.path.contains("/.Trash/"), reread(a, at: u) { changed() }
    if a.busy == "start" { a.busy = nil }
    a.exitWatch?.cancel()
    let watch = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
    watch.setEventHandler { [weak self] in self?.refreshRunning() }
    watch.resume()
    a.exitWatch = watch
    hello()
    // not heard from in 6 s: an older version, which the page and menu then say
    DispatchQueue.main.asyncAfter(deadline: .now() + 6.2) { [weak self] in self?.changed() }
  }

  // MARK: messages (docs/ADDONS.md §3)

  static let helloName = "app.tidewall.addon.hello"
  static let setName = "app.tidewall.addon.set"
  static let actionName = "app.tidewall.addon.action"
  static let stateName = "app.tidewall.addon.state"
  static let requestName = "app.tidewall.addon.request"

  private func post(_ name: String, _ info: [String: Any]) {
    guard !quiet else { return }
    DistributedNotificationCenter.default().postNotificationName(.init(name), object: nil, userInfo: info, deliverImmediately: true)
  }

  static let previewName = "app.tidewall.addon.preview"
  /// Its live preview (AddonLive, §7): draw for this socket, or (nil) stop. (A development build's --ui-only window, quiet
  /// otherwise, asks real add-ons for it with --addon-live: a way to look at one's preview in a test window.)
  func postPreview(_ id: String, socket: String?) {
    #if TIDEWALL_DEV
    guard !quiet || args.contains("--addon-live") else { return }
    #else
    guard !quiet else { return }
    #endif
    let info: [String: Any] = socket.map { ["id": id, "socket": $0] } ?? ["id": id, "stop": true]
    DistributedNotificationCenter.default().postNotificationName(.init(Self.previewName), object: nil, userInfo: info, deliverImmediately: true)
  }

  /// Every running add-on answers with its state.
  func hello() {
    post(Self.helloName, ["pid": Int(getpid()), "menuBar": Dictionary(uniqueKeysWithValues: list.map { ($0.id, $0.menuBar) })])
  }

  @objc private func received(_ n: Notification) {
    guard let info = n.userInfo, let id = info["id"] as? String, let a = addon(id),
          let pid = (info["pid"] as? NSNumber)?.int32Value else { return }
    // only from the add-on's own process (any app can post these)
    guard let app = NSRunningApplication(processIdentifier: pid), !app.isTerminated,
          let bid = app.bundleIdentifier, a.entry.bundleIds.contains(bid) else {
      return log("[addons] a state for \(id) from pid \(pid), which isn't \(id): ignored")
    }
    var changed = !a.linked || a.pid != pid
    let fresh = a.pid != pid
    if fresh { adopt(a, app) }   // (which says hello)
    // its first word: it may have started listening only after the hello it was sent, so it gets another (which says
    // whether to hide its icon)
    if !a.linked {
      a.linked = true
      if !fresh { hello() }
    }
    if a.busy == "start" { a.busy = nil; changed = true }
    if let v = info["version"] as? String, v != a.stateVersion {
      a.stateVersion = v
      changed = true
      // a version that isn't the bundle's Tidewall read: it updated itself, and its bundle (its manifest) may be new
      if v != a.bundleVersion, let u = app.bundleURL ?? a.url, !u.path.contains("/.Trash/") { reread(a, at: u) }
    }
    let hidden = info["menuHidden"] as? Bool ?? false
    if hidden != a.menuHidden { a.menuHidden = hidden; changed = true }
    if let raw = info["values"] as? [String: Any] {
      let keys = Set(a.items.compactMap { $0["key"] as? String })
      let values = raw.filter { keys.contains($0.key) && JSONSerialization.isValidJSONObject([$0.value]) }
      if !NSDictionary(dictionary: values).isEqual(to: a.values) {
        a.values = values
        Cfg.d.set(values, forKey: "addon.\(id).values")
        changed = true
      }
    }
    if changed { self.changed() }
  }

  /// request `openPanel`: the add-on was opened again (Finder, Spotlight) while its icon is hidden. Its panel drops from
  /// Tidewall's button, as from the menu’s "Open <Name>". Only for a catalogue add-on that's running.
  @objc private func requested(_ n: Notification) {
    guard let id = n.userInfo?["id"] as? String, let a = addon(id), a.isRunning,
          n.userInfo?["request"] as? String == "openPanel" else { return }
    log("[addons] \(id) asks for its panel")
    action(id, "open")
  }

  /// One change from the Settings window or the menu: an add-on's own setting (checked against its manifest, then
  /// passed on: the add-on is its only writer), or Tidewall's own for it (tidewall.start, tidewall.menuBar).
  func set(_ id: String, _ key: String, _ value: Any?) {
    guard let a = addon(id) else { return }
    switch key {
    case "tidewall.start":
      Cfg.setAddonStart(id, value as? Bool ?? true)
    case "tidewall.menuBar":
      Cfg.setAddonMenuBar(id, value as? String == "both" ? "both" : "tidewall")
      hello()   // it hides or shows its icon now
    default:
      guard a.isRunning, let item = a.item(key), let v = Self.coerce(value, to: item) else {
        return log("[addons] \(id).\(key): not a setting it has, or not a value it takes")
      }
      a.values[key] = v
      post(Self.setName, ["id": id, "key": key, "value": v])
    }
    changed()
  }

  /// A value as the item takes it, or nil if it can't be one.
  static func coerce(_ value: Any?, to item: [String: Any]) -> Any? {
    let isBool = { (v: Any?) in (v as? NSNumber).map { CFGetTypeID($0) == CFBooleanGetTypeID() } ?? false }
    switch item["type"] as? String {
    case "toggle":
      return isBool(value) ? value : nil
    case "choice":
      let options = (item["options"] as? [Any] ?? []).map { ($0 as? [String: Any])?["value"] ?? $0 }
      return options.first { same($0, value) }
    case "slider":
      guard let n = (value as? NSNumber)?.doubleValue, n.isFinite, !isBool(value) else { return nil }
      let lo = (item["min"] as? NSNumber)?.doubleValue ?? 0, hi = (item["max"] as? NSNumber)?.doubleValue ?? 1
      return min(hi, max(lo, n))
    case "color":
      guard let s = value as? String, s.count == 7, s.hasPrefix("#"), s.dropFirst().allSatisfy(\.isHexDigit) else { return nil }
      return s.lowercased()
    case "displays":
      guard let l = value as? [Any], l.allSatisfy({ $0 is String }), l.count < 64 else { return nil }
      return l
    default:
      return nil
    }
  }

  /// open (with the anchor when its icon is hidden: its panel drops from Tidewall's), checkUpdate, quit, or one its
  /// manifest's `actions` names (anything else isn't sent).
  func action(_ id: String, _ action: String) {
    guard let a = addon(id), a.isRunning else { return }
    guard ["open", "checkUpdate", "quit"].contains(action) || a.has(action: action) else {
      return log("[addons] \(id) has no action \(action)")
    }
    // an older version can't hear it: its releases page instead
    if action == "checkUpdate", !a.linked, let home = (a.manifest["homepage"] as? String).flatMap(URL.init(string:)), home.scheme == "https" {
      NSWorkspace.shared.open(home.host?.hasSuffix("github.com") == true ? home.appendingPathComponent("releases/latest") : home)
      return
    }
    var info: [String: Any] = ["id": id, "action": action]
    if action == "open", a.menuBar == "tidewall", let rect = anchor() { info["anchor"] = rect }
    if action != "quit" { yieldActivation(to: a, for: action) }
    post(Self.actionName, info)
  }

  /// Lets the add-on come forward for what it was just asked to do (its panel, Full Screen, an update's alert). From macOS
  /// 14 an app can make itself active only when the active app yields to it: without this its activate() is refused, and
  /// the keys typed next (Full Screen's Space and Esc) go on to whatever had them. Nothing comes forward unless the add-on
  /// asks to.
  private func yieldActivation(to a: Addon, for action: String) {
    guard !quiet, let app = a.running, !app.isTerminated else { return }
    NSApp.yieldActivation(to: app)
    log("[addons] \(a.id) \(action): yielded activation to pid \(app.processIdentifier)")
  }

  /// Opens the add-on (not in front: it's a menu-bar app; it answers the hello it gets with its state).
  func launch(_ a: Addon) {
    guard !quiet, let url = a.url, !a.isRunning else { return }
    a.busy = "start"
    changed()
    let cfg = NSWorkspace.OpenConfiguration()
    cfg.activates = false
    cfg.addsToRecentItems = false
    cfg.promptsUserIfNeeded = false
    NSWorkspace.shared.openApplication(at: url, configuration: cfg) { [weak self] app, error in
      DispatchQueue.main.async {
        if let error { log("[addons] couldn't start \(a.id): \(error.localizedDescription)"); a.error = "\(a.name) didn’t start. Open it from your Applications folder." }
        else { log("[addons] started \(a.id)") }
        if app == nil || error != nil { a.busy = nil }
        self?.refreshRunning()
        self?.changed()
      }
    }
    // never "starting…" for ever
    DispatchQueue.main.asyncAfter(deadline: .now() + 15) { [weak self] in
      if a.busy == "start" { a.busy = nil; self?.changed() }
    }
  }

  /// Coalesced: a burst of states (several add-ons answering one hello) redraws once.
  func changed() {
    guard !changePending else { return }
    changePending = true
    DispatchQueue.main.async { [weak self] in
      self?.changePending = false
      self?.onChange?()
    }
  }

  // MARK: for the Settings window and the menu

  /// What the Settings window draws (themes/ui/index.html, "add-ons"): one entry per catalogue add-on.
  var pageState: [[String: Any]] {
    list.map { a in
      var o: [String: Any] = ["manifest": a.manifest, "running": a.isRunning, "talk": a.talk, "values": a.values,
                              "start": Cfg.addonStart(a.id), "menuBar": a.menuBar, "from": Catalogue.source(a.entry)]
      if a.installed, let v = a.version { o["version"] = v }
      if let i = icon(a) { o["icon"] = i.data }
      if let b = a.busy { o["busy"] = b }
      if let p = a.progress { o["progress"] = p }
      if let e = a.error { o["error"] = e }
      return o
    }
  }

  /// This Mac, for "can it run here": its macOS version, its processor, and the hardware an add-on may ask for.
  static var mac: [String: Any] {
    let v = ProcessInfo.processInfo.operatingSystemVersion
    var arm: Int32 = 0
    var size = MemoryLayout<Int32>.size
    let isArm = sysctlbyname("hw.optional.arm64", &arm, &size, nil, 0) == 0 && arm == 1
    return ["os": "\(v.majorVersion).\(v.minorVersion)\(v.patchVersion > 0 ? ".\(v.patchVersion)" : "")", "arch": isArm ? "arm64" : "x86_64",
            "hardware": hardware]
  }

  /// The hardware a manifest's `requires.hardware` can name, that this Mac has. "lidAngle": a MacBook's lid angle
  /// sensor (HID usage page 0x20, usage 0x8A), found by an IORegistry match alone: nothing is opened or read.
  static let hardware: [String] = {
    #if TIDEWALL_DEV
    if let p = argValue("--pretend-hardware") { return p == "none" ? [] : p.split(separator: ",").map(String.init) }   // (a Mac without them)
    #endif
    var has: [String] = []
    if let m = IOServiceMatching("IOHIDDevice") as NSMutableDictionary? {
      m["PrimaryUsagePage"] = 0x20
      m["PrimaryUsage"] = 0x8A
      var it: io_iterator_t = 0
      if IOServiceGetMatchingServices(kIOMainPortDefault, m, &it) == KERN_SUCCESS {
        let s = IOIteratorNext(it)
        if s != 0 { has.append("lidAngle"); IOObjectRelease(s) }
        IOObjectRelease(it)
      }
    }
    return has
  }()

  /// Whether this Mac has the hardware an add-on asks for (none asked: yes).
  static func hasHardware(_ manifest: [String: Any]) -> Bool {
    let need = (manifest["requires"] as? [String: Any])?["hardware"] as? [String] ?? []
    return need.allSatisfy(hardware.contains)
  }

  /// Whether this Mac meets an add-on's `requires`.
  static func fits(_ manifest: [String: Any]) -> Bool {
    let r = manifest["requires"] as? [String: Any] ?? [:], mac = Self.mac
    if let os = r["macOS"] as? String, Updater.newer(os, than: mac["os"] as? String ?? "0") { return false }
    if let arch = r["arch"] as? [String], !arch.contains(mac["arch"] as? String ?? "") { return false }
    return hasHardware(manifest)
  }

  /// The app's own icon: a data: URL for the page, and a 16 pt image for the menu.
  /// (None when the app has no icon of its own: macOS's generic one would stand in, and the page's placeholder in the
  /// add-on's tint says more.)
  func icon(_ a: Addon) -> (data: String, menu: NSImage)? {
    guard let url = a.url, let info = Self.info(url), info["CFBundleIconFile"] != nil || info["CFBundleIconName"] != nil else { return nil }
    if let c = icons[a.id], c.path == url.path { return (c.data, c.menu) }
    let image = NSWorkspace.shared.icon(forFile: url.path)
    let px = 144
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: px, pixelsHigh: px, bitsPerSample: 8, samplesPerPixel: 4,
                                     hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    image.draw(in: NSRect(x: 0, y: 0, width: px, height: px))
    NSGraphicsContext.restoreGraphicsState()
    guard let png = rep.representation(using: .png, properties: [:]) else { return nil }
    let menu = image.copy() as? NSImage ?? image
    menu.size = NSSize(width: 16, height: 16)
    let c = (path: url.path, data: "data:image/png;base64," + png.base64EncodedString(), menu: menu)
    icons[a.id] = c
    return (c.data, c.menu)
  }
}

/// Two property-list values the same (a choice's value, a dependsOn's `is`).
func same(_ a: Any?, _ b: Any?) -> Bool {
  guard let a, let b else { return a == nil && b == nil }
  return (a as AnyObject).isEqual(b)
}

func truthy(_ v: Any?) -> Bool {
  switch v {
  case let b as Bool: return b
  case let n as NSNumber: return n.boolValue
  case let s as String: return !s.isEmpty
  case let l as [Any]: return !l.isEmpty
  default: return false
  }
}
