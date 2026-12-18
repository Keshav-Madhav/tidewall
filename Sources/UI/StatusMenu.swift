import Cocoa
import ServiceManagement

/// The menu-bar item. Its menu, most used first, each part only when it has something to say:
///
///   an update ready, What's New
///   the wall (one row per display when there are several), Pause Wallpaper
///   each add-on (docs/ADDONS.md §4): running and "Tidewall only", its section: a header with its own on/off switch, the
///     controls its manifest's `menu` names (toggles as checkmarks, choices as submenus), "<Name>…" (its own panel,
///     dropped from Tidewall's button) and "<Name> Settings…" (its page in the Settings window); "Both icons", stopped,
///     or an older version that doesn't answer: one small submenu
///   Open Tidewall…, Add-ons… (only while none is installed), Options (rest when idle, open at login, the usage readout),
///     Check for Updates…, Quit Tidewall
final class StatusMenu: NSObject, NSMenuDelegate {
  private unowned let app: App
  private let item: NSStatusItem?
  private var usageTimer: Timer?
  private static let usageTag = 900
  private let mono = NSFont.monospacedDigitSystemFont(ofSize: 12, weight: .regular)
  /// The menu is showing: a rebuild waits for it to close, and the add-on items it shows are brought up to date in place.
  private var showing = 0
  private var rebuildPending = false
  private var live: [() -> Void] = []
  private weak var optionsMenu: NSMenu?
  private var wallMenus: [NSMenu] = []

  /// The menu as it would show now (the status item's; --menu-shot builds it without one).
  private(set) var menu: NSMenu?
  /// --menu-shot: an update ready and unread notes (true), or neither (false), whatever the real state.
  var pretendNotices: Bool?

  init(app: App, inMenuBar: Bool = true) {
    self.app = app
    item = inMenuBar ? NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength) : nil
    super.init()
    item?.button?.image = menuGlyph()
    item?.button?.toolTip = "Tidewall"
  }

  /// Tidewall's button in the menu bar, in screen coordinates: where an add-on's panel drops from in "Tidewall only".
  var anchor: [Double]? {
    guard let f = item?.button?.window?.frame else { return nil }
    return [f.minX, f.minY, f.width, f.height].map(Double.init)
  }

  func rebuild() {
    if showing > 0 {
      rebuildPending = true
      live.forEach { $0() }
      return
    }
    rebuildPending = false
    live = []
    wallMenus = []
    let m = NSMenu()
    m.delegate = self
    m.autoenablesItems = false
    var groups: [[NSMenuItem]] = [notices(), wallpaper()]
    groups += app.addons.list.filter(\.installed).map(addonSection)
    groups.append(tidewall())
    groups.append([ClosureItem("Quit Tidewall", key: "q") { NSApp.terminate(nil) }])
    for g in groups where !g.isEmpty {
      if !m.items.isEmpty { m.addItem(.separator()) }
      g.forEach(m.addItem)
    }
    menu = m
    item?.menu = m
  }

  private func changed() {
    rebuild()
    app.appWindow.pushState()
  }

  // MARK: notices

  private func notices() -> [NSMenuItem] {
    var items: [NSMenuItem] = []
    let state = pretendNotices.map { $0 ? Updater.State.ready("1.8.0") : .idle } ?? app.updater.state
    switch state {
    case .ready(let v):
      let u = ClosureItem("Restart to Update to \(v)", symbol: "arrow.down.circle") { [weak self] in self?.app.updater.install() }
      u.attributedTitle = bold(u.title, color: .controlAccentColor)
      items.append(u)
    case .downloading(let v):
      items.append(disabled("Downloading Tidewall \(v)…", symbol: "arrow.down.circle"))
    case .blocked(let v, let why):
      let u = ClosureItem("Move to Applications to Update to \(v)", symbol: "arrow.down.circle") { [weak self] in self?.app.updater.install() }
      u.toolTip = why
      items.append(u)
    default:
      break
    }
    if pretendNotices ?? Cfg.hasNewNotes {
      let wn = ClosureItem("What’s New in Tidewall \(Cfg.version)…", symbol: "sparkles") { [weak self] in self?.app.appWindow.show(page: "whatsnew") }
      wn.attributedTitle = bold(wn.title)
      items.append(wn)
    }
    return items
  }

  // MARK: the wallpaper

  private func wallpaper() -> [NSMenuItem] {
    var items = wallMenuItems()
    let paused = app.userPaused
    items.append(ClosureItem(paused ? "Resume Wallpaper" : "Pause Wallpaper", symbol: paused ? "play" : "pause") { [unowned self] in
      app.userPaused.toggle()
      app.dispatch(live: false)
      changed()
    })
    return items
  }

  /// One wall everywhere: "Wall ▸" (with several displays, each display's own choice at the end of its list). Displays
  /// showing different walls: a row per display, then All Displays.
  private func wallMenuItems() -> [NSMenuItem] {
    let screens = NSScreen.screens
    let anyOwn = screens.count > 1 && screens.contains { Cfg.hasOwnTheme($0.displayID) }
    guard anyOwn else {
      let current = Cfg.theme(for: screens.first?.displayID ?? 0)
      let list = walls({ $0 == current }) { [unowned self] t in pickForAll(t) }
      if screens.count > 1 {
        list.addItem(.separator())
        list.addItem(.sectionHeader(title: "Each Display"))
        displayItems(screens).forEach(list.addItem)
      }
      return [submenu("Wall", symbol: "photo.artframe", badge: Cfg.label(current), list)]
    }
    return displayItems(screens) + [submenu("All Displays", symbol: "rectangle.on.rectangle",
                                            walls({ _ in false }) { [unowned self] t in pickForAll(t) })]
  }

  /// A display's wall: its own, or the main one's (Default / Same as Main).
  private func displayItems(_ screens: [NSScreen]) -> [NSMenuItem] {
    let names = displayNames()
    return screens.map { s in
      let id = s.displayID, own = Cfg.hasOwnTheme(id)
      let pick = { [unowned self] (theme: String?) in
        Cfg.setTheme(theme, for: id)
        app.reloadWall(id)
        app.resendDesks()
        changed()
      }
      let inherit = ClosureItem(s == screens.first ? "Default (\(Cfg.label(Cfg.theme)))" : "Same as Main (\(Cfg.label(Cfg.theme)))") { pick(nil) }
      inherit.state = own ? .off : .on
      let list = walls({ own && Cfg.theme(for: id) == $0 }) { pick($0) }
      list.insertItem(.separator(), at: 0)
      list.insertItem(inherit, at: 0)
      return submenu(names[id] ?? s.localizedName, symbol: CGDisplayIsBuiltin(id) != 0 ? "laptopcomputer" : "display",
                     badge: own ? Cfg.label(Cfg.theme(for: id)) : nil, list)
    }
  }

  /// The main wall on every display (choosing it clears any display's own).
  private func pickForAll(_ theme: String) {
    Cfg.clearDisplayThemes()
    Cfg.theme = theme
    app.reloadAll()
    changed()
  }

  /// Every wall, its picture and its cost (quiet, in a column on the right), the one in use ticked. The pictures are
  /// drawn the first time it opens, and shown whatever macOS does with menu images (here they're the content).
  private func walls(_ isOn: (String) -> Bool, pick: @escaping (String) -> Void) -> NSMenu {
    let sub = NSMenu()
    sub.delegate = self
    let font = NSFont.menuFont(ofSize: 0), small = NSFont.menuFont(ofSize: NSFont.smallSystemFontSize)
    let rows = Cfg.themes.map { (id, title) -> (String, String, String) in
      let parts = title.components(separatedBy: " · ")
      return (id, parts[0], parts.count == 2 ? parts[1].prefix(1).uppercased() + parts[1].dropFirst() : "")
    }
    let width = { (s: String, f: NSFont) in (s as NSString).size(withAttributes: [.font: f]).width }
    let column = (rows.map { width($0.1, font) }.max() ?? 100) + 28 + (rows.map { width($0.2, small) }.max() ?? 50)
    let style = NSMutableParagraphStyle()
    style.tabStops = [NSTextTab(textAlignment: .right, location: ceil(column))]
    for (id, name, tier) in rows {
      let i = ClosureItem(name) { pick(id) }
      i.state = isOn(id) ? .on : .off
      i.representedObject = id
      i.showsImageAlways()
      let t = NSMutableAttributedString(string: name, attributes: [.font: font, .paragraphStyle: style])
      if !tier.isEmpty {
        t.append(NSAttributedString(string: "\t" + tier, attributes: [.font: small, .foregroundColor: NSColor.secondaryLabelColor,
                                                                        .paragraphStyle: style]))
      }
      i.attributedTitle = t
      sub.addItem(i)
    }
    wallMenus.append(sub)
    return sub
  }

  /// A wall's thumbnail, small and rounded, drawn once.
  private static var thumbs: [String: NSImage] = [:]
  static func thumb(_ id: String) -> NSImage? {
    if let t = thumbs[id] { return t }
    guard let source = NSImage(contentsOf: themesRoot.appendingPathComponent("ui/thumbs/\(id).jpg")) else { return nil }
    let size = NSSize(width: 34, height: 21)
    guard let rep = NSBitmapImageRep(bitmapDataPlanes: nil, pixelsWide: Int(size.width * 2), pixelsHigh: Int(size.height * 2),
                                     bitsPerSample: 8, samplesPerPixel: 4, hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB,
                                     bytesPerRow: 0, bitsPerPixel: 0) else { return nil }
    rep.size = size
    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: rep)
    NSGraphicsContext.current?.imageInterpolation = .high
    let r = NSRect(origin: .zero, size: size)
    NSBezierPath(roundedRect: r, xRadius: 4, yRadius: 4).addClip()
    source.draw(in: r)
    NSColor(white: 0, alpha: 0.18).setStroke()
    let edge = NSBezierPath(roundedRect: r.insetBy(dx: 0.25, dy: 0.25), xRadius: 3.8, yRadius: 3.8)
    edge.lineWidth = 0.5
    edge.stroke()
    NSGraphicsContext.restoreGraphicsState()
    let image = NSImage(size: size)
    image.addRepresentation(rep)
    thumbs[id] = image
    return image
  }

  // MARK: add-ons

  /// Running and "Tidewall only" (and answering): its section. Otherwise one small submenu.
  private func addonSection(_ a: Addons.Addon) -> [NSMenuItem] {
    guard a.isRunning, a.linked, a.menuBar == "tidewall" else { return [addonSubmenu(a)] }
    var items: [NSMenuItem] = []
    if let power = a.powerKey { items.append(addonHeader(a, power)) } else { items.append(.sectionHeader(title: a.name)) }
    for it in a.menuItems where it["key"] as? String != a.powerKey {
      if let i = it["type"] as? String == "toggle" ? addonToggle(a, it) : addonChoice(a, it) { items.append(i) }
    }
    let open = ClosureItem("\(a.name)…") { [weak self] in self?.app.addons.action(a.id, "open") }
    open.image = app.addons.icon(a)?.menu
    items.append(open)
    items.append(ClosureItem("\(a.name) Settings…", symbol: "gearshape") { [weak self] in self?.app.appWindow.show(page: "addon:\(a.id)") })
    return items
  }

  /// The section's header: its name and its own on/off switch, as in its own panel.
  private func addonHeader(_ a: Addons.Addon, _ power: String) -> NSMenuItem {
    let i = NSMenuItem()
    let view = SwitchRow(title: a.name) { [weak self] on in self?.app.addons.set(a.id, power, on) }
    view.isOn = truthy(a.value(power))
    live.append { [weak view] in view?.isOn = truthy(a.value(power)) }
    i.view = view
    return i
  }

  private func addonToggle(_ a: Addons.Addon, _ it: [String: Any]) -> NSMenuItem? {
    guard let key = it["key"] as? String else { return nil }
    let i = ClosureItem(Self.titleCase(it["label"] as? String ?? key)) { [weak self] in
      self?.app.addons.set(a.id, key, !truthy(a.value(key)))
    }
    let refresh = { [weak i] in
      i?.state = truthy(a.value(key)) ? .on : .off
      i?.isEnabled = a.holds(it["dependsOn"])
    }
    refresh()
    live.append(refresh)
    return i
  }

  private func addonChoice(_ a: Addons.Addon, _ it: [String: Any]) -> NSMenuItem? {
    guard let key = it["key"] as? String else { return nil }
    let options = (it["options"] as? [Any] ?? []).map { o -> (value: Any, label: String) in
      if let d = o as? [String: Any] { return (d["value"] ?? NSNull(), d["label"] as? String ?? "\(d["value"] ?? "")") }
      return (o, "\(o)")
    }
    let sub = NSMenu()
    sub.autoenablesItems = false
    let picks = options.map { o -> ClosureItem in
      let p = ClosureItem(o.label) { [weak self] in self?.app.addons.set(a.id, key, o.value) }
      sub.addItem(p)
      return p
    }
    let i = NSMenuItem(title: Self.titleCase(it["label"] as? String ?? key), action: nil, keyEquivalent: "")
    i.submenu = sub
    let refresh = { [weak i] in
      let v = a.value(key)
      for (p, o) in zip(picks, options) { p.state = same(o.value, v) ? .on : .off }
      i?.badge = options.first { same($0.value, v) }.map { NSMenuItemBadge(string: $0.label) }
      i?.isEnabled = a.holds(it["dependsOn"])
    }
    refresh()
    live.append(refresh)
    return i
  }

  /// "Both icons", stopped, or not answering: its name, opening onto Open (or Start) and Settings.
  private func addonSubmenu(_ a: Addons.Addon) -> NSMenuItem {
    let sub = NSMenu()
    if a.isRunning {
      sub.addItem(ClosureItem("Open \(a.name)") { [weak self] in
        guard let self else { return }
        if a.linked { app.addons.action(a.id, "open") } else if let url = a.url { NSWorkspace.shared.open(url) }   // (an older version: as if opened again)
      })
    } else {
      sub.addItem(ClosureItem(a.busy == "start" ? "Starting \(a.name)…" : "Start \(a.name)") { [weak self] in self?.app.addons.launch(a) })
    }
    sub.addItem(ClosureItem("\(a.name) Settings…") { [weak self] in self?.app.appWindow.show(page: "addon:\(a.id)") })
    let i = NSMenuItem(title: a.name, action: nil, keyEquivalent: "")
    i.image = app.addons.icon(a)?.menu
    if !a.isRunning { i.badge = NSMenuItemBadge(string: "Not running") }
    i.submenu = sub
    return i
  }

  /// Menus are in title case (the manifests' labels are in sentence case): "Lyrics style" reads "Lyrics Style".
  static func titleCase(_ s: String) -> String {
    let small: Set<String> = ["a", "an", "the", "and", "but", "or", "nor", "for", "so", "yet", "as", "at", "by", "in", "of", "off",
                              "on", "per", "to", "up", "via", "vs"]
    let words = s.split(separator: " ", omittingEmptySubsequences: false).map(String.init)
    return words.enumerated().map { i, w in
      guard let first = w.first, first.isLowercase else { return w }
      if i > 0 && i < words.count - 1 && small.contains(w) { return w }
      return first.uppercased() + w.dropFirst()
    }.joined(separator: " ")
  }

  // MARK: Tidewall

  private func tidewall() -> [NSMenuItem] {
    var items: [NSMenuItem] = [ClosureItem("Open Tidewall…", key: ",", image: menuGlyph(size: 16)) { [weak self] in self?.app.appWindow.show() }]
    // nothing installed yet: one quiet way to the catalogue (only when this Mac can run something in it)
    if !app.addons.list.contains(where: \.installed), app.addons.list.contains(where: { Addons.fits($0.manifest) }) {
      items.append(ClosureItem("Add-ons…") { [weak self] in self?.app.appWindow.show(page: "addons") })
    }
    items.append(submenu("Options", symbol: "slider.horizontal.3", options()))
    items.append(ClosureItem("Check for Updates…", symbol: "arrow.triangle.2.circlepath") { [weak self] in self?.app.updater.check(manual: true) })
    return items
  }

  /// The switches you set once, and what the wallpaper costs.
  private func options() -> NSMenu {
    let m = NSMenu()
    m.delegate = self
    m.autoenablesItems = false
    let rest = ClosureItem("Rest When Idle") { [unowned self] in
      Cfg.idleMinutes = Cfg.idleMinutes > 0 ? 0 : Cfg.idleLast
      changed()
    }
    rest.state = Cfg.idleMinutes > 0 ? .on : .off
    m.addItem(rest)
    let login = ClosureItem(LoginItem.blocked ? "Open at Login (Allow in System Settings…)" : "Open at Login") { [unowned self] in
      if LoginItem.blocked { return SMAppService.openSystemSettingsLoginItems() }
      if let why = LoginItem.set(!LoginItem.enabled) {
        NSApp.activate()
        let a = NSAlert()
        a.messageText = why
        a.runModal()
      }
      changed()
    }
    login.state = LoginItem.enabled && !LoginItem.blocked ? .on : .off
    m.addItem(login)
    m.addItem(.separator())
    let head = NSMenuItem.sectionHeader(title: "Wallpaper Usage")
    head.tag = Self.usageTag - 1
    m.addItem(head)
    for (i, line) in [("CPU", "–"), ("GPU", "–"), ("Memory", "–"), ("", "")].enumerated() {
      let it = NSMenuItem(title: line.0, action: nil, keyEquivalent: "")
      it.isEnabled = false
      it.tag = Self.usageTag + i
      it.isHidden = line.0.isEmpty
      it.attributedTitle = usageLine(line.0, line.1)
      m.addItem(it)
    }
    optionsMenu = m
    return m
  }

  // MARK: showing

  func menuWillOpen(_ menu: NSMenu) {
    if menu === self.menu { showing += 1 }
    if wallMenus.contains(where: { $0 === menu }) {
      for i in menu.items where i.image == nil { if let id = i.representedObject as? String { i.image = Self.thumb(id) } }
    }
    if menu === optionsMenu { startUsage(menu) }
  }

  func menuDidClose(_ menu: NSMenu) {
    if menu === optionsMenu {
      usageTimer?.invalidate()
      usageTimer = nil
    }
    guard menu === self.menu else { return }
    showing = max(0, showing - 1)
    if showing == 0 && rebuildPending { DispatchQueue.main.async { [weak self] in self?.rebuild() } }
  }

  /// The usage lines, every 2 s while they show. A minute of marks gives an average straight away; just started, a
  /// baseline now and figures 2 s on.
  private func startUsage(_ menu: NSMenu) {
    let ready = app.usage.window >= 10
    if !ready { _ = app.usage.sample() }
    refreshUsage(menu, first: !ready)
    usageTimer?.invalidate()
    usageTimer = Timer.common(2, repeats: true) { [weak self, weak menu] _ in
      if let menu { self?.refreshUsage(menu, first: false) }
    }
  }

  /// Tidewall's own use, the app window's apart (it's freed when the window closes).
  private func refreshUsage(_ menu: NSMenu, first: Bool) {
    var lines: [(String, String)]
    var head = "Wallpaper Usage"
    if first {
      lines = [("CPU", "measuring…"), ("GPU", "measuring…"), ("Memory", "measuring…"), ("", "")]
    } else {
      let s = app.usage.sample()
      let ui = pid_t(app.appWindow.web.map(webPid) ?? -1)
      let windowCPU = s.cpuBy[ui] ?? 0, windowMem = s.memBy[ui] ?? 0
      if app.usage.window >= 30 { head = "Wallpaper Usage, Last Minute" }
      lines = [("CPU", String(format: "%.1f %%", max(0, s.cpu - windowCPU))),
               ("GPU", String(format: "%.1f %%", s.gpu) + (windowMem > 0 ? "*" : "")),
               ("Memory", String(format: "%.0f MB", max(0, s.memMB - windowMem))),
               windowMem > 0 ? ("Settings window*", String(format: "+%.0f MB", windowMem)) : ("", "")]
    }
    menu.item(withTag: Self.usageTag - 1)?.title = head
    for (i, l) in lines.enumerated() {
      guard let it = menu.item(withTag: Self.usageTag + i) else { continue }
      it.isHidden = l.0.isEmpty
      it.attributedTitle = usageLine(l.0, l.1)
      it.toolTip = l.0.hasSuffix("*") || l.1.hasSuffix("*") ? "* Includes the Settings window while it’s open; its memory is freed when you close it." : nil
    }
  }

  /// "CPU ……… 2.1 %": the figures in a column of their own, on the right.
  private func usageLine(_ label: String, _ value: String) -> NSAttributedString {
    let style = NSMutableParagraphStyle()
    style.tabStops = [NSTextTab(textAlignment: .right, location: 190)]
    let t = NSMutableAttributedString(string: label, attributes: [.font: NSFont.menuFont(ofSize: 0), .paragraphStyle: style])
    t.append(NSAttributedString(string: "\t" + value, attributes: [.font: mono, .paragraphStyle: style]))
    return t
  }

  // MARK: pieces

  private func bold(_ s: String, color: NSColor? = nil) -> NSAttributedString {
    var a: [NSAttributedString.Key: Any] = [.font: NSFont.menuFont(ofSize: 0).withWeight(.semibold)]
    if let color { a[.foregroundColor] = color }
    return NSAttributedString(string: s, attributes: a)
  }

  private func disabled(_ title: String, symbol: String? = nil) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    i.isEnabled = false
    i.image = symbol.flatMap(Self.symbol)
    return i
  }

  private func submenu(_ title: String, symbol: String? = nil, badge: String? = nil, _ sub: NSMenu) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    i.image = symbol.flatMap(Self.symbol)
    i.badge = badge.map { NSMenuItemBadge(string: $0) }
    i.submenu = sub
    return i
  }

  static func symbol(_ name: String) -> NSImage? { NSImage(systemSymbolName: name, accessibilityDescription: nil) }
}

extension NSMenuItem {
  /// From macOS 27, AppKit decides whether menu images show (and mostly hides them): the SF Symbols on actions follow
  /// that, but an image that is the content (a wall's picture) asks to be shown. (Set by name: older SDKs lack it.)
  func showsImageAlways() {
    if responds(to: NSSelectorFromString("setPreferredImageVisibility:")) { setValue(1, forKey: "preferredImageVisibility") }
  }
}

/// A menu row with a title and an on/off switch, like the first row of a Control Center module (and of an add-on's own
/// panel): the add-on's section header, its switch its power setting. The menu stays open while it's flipped.
final class SwitchRow: NSView {
  private let label: NSTextField
  private let toggle = MenuSwitch()

  var isOn: Bool {
    get { toggle.isOn }
    set { toggle.isOn = newValue }
  }

  init(title: String, onChange: @escaping (Bool) -> Void) {
    label = NSTextField(labelWithString: title)
    super.init(frame: NSRect(x: 0, y: 0, width: 230, height: 30))
    autoresizingMask = [.width]
    label.font = NSFont.menuFont(ofSize: 0).withWeight(.semibold)
    label.textColor = .labelColor
    toggle.onChange = onChange
    toggle.setAccessibilityLabel(title)
    for v in [label, toggle] as [NSView] {
      v.translatesAutoresizingMaskIntoConstraints = false
      addSubview(v)
    }
    NSLayoutConstraint.activate([
      label.leadingAnchor.constraint(equalTo: leadingAnchor, constant: 14),
      label.centerYAnchor.constraint(equalTo: centerYAnchor),
      toggle.trailingAnchor.constraint(equalTo: trailingAnchor, constant: -14),
      toggle.centerYAnchor.constraint(equalTo: centerYAnchor),
      toggle.widthAnchor.constraint(equalToConstant: 30),
      toggle.heightAnchor.constraint(equalToConstant: 17),
      label.trailingAnchor.constraint(lessThanOrEqualTo: toggle.leadingAnchor, constant: -12),
    ])
  }

  required init?(coder: NSCoder) { fatalError() }
}

/// A small switch drawn here: NSSwitch draws itself as in an inactive window inside a menu-bar app's menu (the app never
/// comes forward), so "on" looked off. This one is the accent colour when on, whatever is active.
final class MenuSwitch: NSView {
  var onChange: ((Bool) -> Void)?
  var isOn = false {
    didSet { if isOn != oldValue { needsDisplay = true } }
  }

  override func draw(_ r: NSRect) {
    let b = bounds.insetBy(dx: 0.5, dy: 0.5)
    let track = NSBezierPath(roundedRect: b, xRadius: b.height / 2, yRadius: b.height / 2)
    (isOn ? NSColor.controlAccentColor : NSColor.labelColor.withAlphaComponent(0.16)).setFill()
    track.fill()
    let d = b.height - 3, x = isOn ? b.maxX - d - 1.5 : b.minX + 1.5
    let knob = NSBezierPath(ovalIn: NSRect(x: x, y: b.minY + 1.5, width: d, height: d))
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = NSColor(white: 0, alpha: 0.25)
    shadow.shadowBlurRadius = 1.5
    shadow.shadowOffset = NSSize(width: 0, height: -0.5)
    shadow.set()
    NSColor.white.setFill()
    knob.fill()
    NSGraphicsContext.restoreGraphicsState()
  }

  override func mouseDown(with e: NSEvent) {}

  override func mouseUp(with e: NSEvent) {
    guard bounds.contains(convert(e.locationInWindow, from: nil)) else { return }
    isOn.toggle()
    onChange?(isOn)
  }

  override func isAccessibilityElement() -> Bool { true }
  override func accessibilityRole() -> NSAccessibility.Role? { .checkBox }
  override func accessibilitySubrole() -> NSAccessibility.Subrole? { .switch }
  override func accessibilityValue() -> Any? { isOn ? 1 : 0 }
  override func accessibilityPerformPress() -> Bool {
    isOn.toggle()
    onChange?(isOn)
    return true
  }
}
