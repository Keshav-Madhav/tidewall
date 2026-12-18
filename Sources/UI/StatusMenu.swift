import Cocoa
import ServiceManagement

/// The menu-bar item. Its menu, most used first, each part only when it has something to say:
///
///   an update ready (Restart to Install), What's New
///   the wall (one row per display only when they show different walls), Pause Wallpaper
///   each installed add-on (docs/ADDONS.md §4). Running, answering and "Tidewall only": its section, a header row with its
///     name and on/off switch (the name opens its panel; the rest of the row, or Return, flips it), the controls its
///     manifest's `menu` names (toggles as checkmarks, choices as submenus), "Open <Name>…" (its own panel, dropped from
///     Tidewall's button), "<Name> Settings…" (its page in the Settings window) and "Show <Name> Icon in Menu Bar" (the
///     way back to its own icon). "Both icons", stopped, or an older version that doesn't answer: those few items inline.
///   Tidewall Settings…, Add-ons… (only while none is installed), Options (rest when idle, open at login, the usage
///     readout), Check for Updates… (not while one waits), Quit Tidewall
///
/// A row's current value (a wall, a choice) is quiet text on the right; a badge is kept for status only ("Not running").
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
  /// The rows of the menu being built that show a value, and the column the values end at.
  private var valueRows: [(item: NSMenuItem, title: String, value: () -> String?)] = []
  private var valueColumn: CGFloat = 0

  /// The menu as it would show now (the status item's; --menu-shot builds it without one).
  private(set) var menu: NSMenu?
  /// --menu-shot: an update ready and unread notes (true), or neither (false), whatever the real state.
  var pretendNotices: Bool?
  /// --menu-shot --menu-values subtitle: values as a second line under the title (macOS 15) instead of on the right.
  var valuesAsSubtitles = false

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
    valueRows = []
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
    layOutValues(in: m)
    menu = m
    item?.menu = m
  }

  private func changed() {
    rebuild()
    app.appWindow.pushState()
  }

  private var updateWaiting: Bool {
    switch pretendNotices.map({ $0 ? Updater.State.ready("1.8.0") : .idle }) ?? app.updater.state {
    case .ready, .downloading, .blocked: return true
    default: return false
    }
  }

  // MARK: notices

  private func notices() -> [NSMenuItem] {
    var items: [NSMenuItem] = []
    switch pretendNotices.map({ $0 ? Updater.State.ready("1.8.0") : .idle }) ?? app.updater.state {
    case .ready(let v):
      let u = ClosureItem("Restart to Install \(v)", symbol: "arrow.down.circle") { [weak self] in self?.app.updater.install() }
      u.attributedTitle = bold(u.title, color: .controlAccentColor)
      items.append(u)
    case .downloading(let v):
      items.append(disabled("Downloading Tidewall \(v)…", symbol: "arrow.down.circle"))
    case .blocked(let v, let why):
      let u = ClosureItem("Move to Applications to Install \(v)", symbol: "arrow.down.circle") { [weak self] in self?.app.updater.install() }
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
      return [submenu("Wall", symbol: "photo.artframe", value: Cfg.label(current), list)]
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
                     value: own ? Cfg.label(Cfg.theme(for: id)) : nil, list)
    }
  }

  /// The main wall on every display (choosing it clears any display's own).
  private func pickForAll(_ theme: String) {
    Cfg.clearDisplayThemes()
    Cfg.theme = theme
    app.reloadAll()
    changed()
  }

  /// Every wall, its picture and its running cost (a column of its own, headed "Cost"), the one in use ticked. The
  /// pictures are drawn the first time it opens, and shown whatever macOS does with menu images (here they're the content).
  private func walls(_ isOn: (String) -> Bool, pick: @escaping (String) -> Void) -> NSMenu {
    let sub = NSMenu()
    sub.delegate = self
    sub.autoenablesItems = false
    let font = NSFont.menuFont(ofSize: 0), small = NSFont.menuFont(ofSize: NSFont.smallSystemFontSize)
    let rows = Cfg.themes.map { (id, title) -> (String, String, String) in
      let parts = title.components(separatedBy: " · ")
      return (id, parts[0], parts.count == 2 ? parts[1].prefix(1).uppercased() + parts[1].dropFirst() : "")
    }
    let width = { (s: String, f: NSFont) in (s as NSString).size(withAttributes: [.font: f]).width }
    let column = ceil((rows.map { width($0.1, font) }.max() ?? 100) + 28 + (rows.map { width($0.2, small) }.max() ?? 50))
    let style = NSMutableParagraphStyle()
    style.tabStops = [NSTextTab(textAlignment: .right, location: column)]
    let head = NSMenuItem(title: "Cost", action: nil, keyEquivalent: "")
    head.isEnabled = false
    let headFont = NSFont.systemFont(ofSize: NSFont.smallSystemFontSize, weight: .semibold)
    head.attributedTitle = NSAttributedString(string: "Wall\tCost", attributes: [.font: headFont, .foregroundColor: NSColor.secondaryLabelColor,
                                                                               .paragraphStyle: style])
    head.setAccessibilityLabel("Walls, with what each costs to run")
    head.image = NSImage(size: NSSize(width: 34, height: 21))   // (a blank the pictures' width: its words line up over theirs)
    head.showsImageAlways()
    sub.addItem(head)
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
      i.setAccessibilityLabel(tier.isEmpty ? name : "\(name), cost \(tier.lowercased())")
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

  /// Running, answering and "Tidewall only": its section. Otherwise a few items inline.
  private func addonSection(_ a: Addons.Addon) -> [NSMenuItem] {
    let settings = ClosureItem("\(a.name) Settings…", symbol: "gearshape") { [weak self] in self?.app.appWindow.show(page: "addon:\(a.id)") }
    guard a.isRunning, a.linked else {
      // stopped, or an older version that doesn't answer (opening it again is all it understands)
      let first = a.isRunning
        ? ClosureItem("Open \(a.name)…", image: app.addons.icon(a)?.menu) { if let url = a.url { NSWorkspace.shared.open(url) } }
        : ClosureItem(a.busy == "start" ? "Starting \(a.name)…" : "Start \(a.name)", image: app.addons.icon(a)?.menu) { [weak self] in
            self?.app.addons.launch(a)
          }
      if !a.isRunning { first.badge = NSMenuItemBadge(string: "Not running") }
      return [first, settings]
    }
    var items: [NSMenuItem] = []
    if a.menuBar == "tidewall" {
      if let power = a.powerKey { items.append(addonHeader(a, power)) } else { items.append(.sectionHeader(title: a.name)) }
      for it in a.menuItems where it["key"] as? String != a.powerKey {
        if let i = it["type"] as? String == "toggle" ? addonToggle(a, it) : addonChoice(a, it) { items.append(i) }
      }
    }
    items.append(openItem(a))
    items.append(settings)
    items.append(iconItem(a))
    return items
  }

  private func openItem(_ a: Addons.Addon) -> NSMenuItem {
    ClosureItem("Open \(a.name)…", image: app.addons.icon(a)?.menu) { [weak self] in self?.app.addons.action(a.id, "open") }
  }

  /// The way back to its own icon (and, in "Both icons", to hiding it again).
  private func iconItem(_ a: Addons.Addon) -> NSMenuItem {
    let i = ClosureItem("Show \(a.name) Icon in Menu Bar") { [weak self] in
      self?.app.addons.set(a.id, "tidewall.menuBar", a.menuBar == "both" ? "tidewall" : "both")
    }
    i.state = a.menuBar == "both" ? .on : .off
    return i
  }

  /// The section's header: its name (opens its panel) and its own on/off switch (the rest of the row, and Return).
  private func addonHeader(_ a: Addons.Addon, _ power: String) -> NSMenuItem {
    let flip: () -> Void = { [weak self] in self?.app.addons.set(a.id, power, !truthy(a.value(power))) }
    let i = ClosureItem(a.name, flip)
    let view = SwitchRow(title: a.name, flip: flip) { [weak self] in self?.app.addons.action(a.id, "open") }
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

  /// A choice: a submenu of its options (strings, or { value, label } pairs), the current one's label on the right.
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
    let current = { options.first { same($0.value, a.value(key)) }?.label }
    let title = Self.titleCase(it["label"] as? String ?? key)
    let i = submenu(title, value: nil, sub)
    valueRows.append((i, title, current))
    let refresh = { [weak self, weak i] in
      for (p, o) in zip(picks, options) { p.state = same(o.value, a.value(key)) ? .on : .off }
      guard let self, let i else { return }
      i.isEnabled = a.holds(it["dependsOn"])
      showValue(i, title, current())
    }
    for (p, o) in zip(picks, options) { p.state = same(o.value, a.value(key)) ? .on : .off }
    i.isEnabled = a.holds(it["dependsOn"])
    live.append(refresh)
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
    var items: [NSMenuItem] = [ClosureItem("Tidewall Settings…", key: ",", image: menuGlyph(size: 16)) { [weak self] in self?.app.appWindow.show() }]
    // nothing installed yet: one quiet way to the catalogue (only when this Mac can run something in it)
    if !app.addons.list.contains(where: \.installed), app.addons.list.contains(where: { Addons.fits($0.manifest) }) {
      items.append(ClosureItem("Add-ons…") { [weak self] in self?.app.appWindow.show(page: "addons") })
    }
    items.append(submenu("Options", symbol: "slider.horizontal.3", options()))
    if !updateWaiting {
      items.append(ClosureItem("Check for Updates…", symbol: "arrow.triangle.2.circlepath") { [weak self] in self?.app.updater.check(manual: true) })
    }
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

  // MARK: values on the right

  /// Each row with a value: the values end in one column, just short of the submenu arrows (or as subtitles).
  private func layOutValues(in m: NSMenu) {
    let font = NSFont.menuFont(ofSize: 0)
    let width = { (s: String) in (s as NSString).size(withAttributes: [.font: font]).width }
    let others = m.items.filter { i in i.view == nil && !i.isSeparatorItem && !valueRows.contains { $0.item === i } }
      .map { width($0.title) + ($0.keyEquivalent.isEmpty ? 0 : 36) }
    let rows = valueRows.map { width($0.title) + 28 + width($0.value() ?? "") }
    valueColumn = ceil(max(rows.max() ?? 0, others.max() ?? 0))
    for r in valueRows { showValue(r.item, r.title, r.value()) }
  }

  private func showValue(_ i: NSMenuItem, _ title: String, _ value: String?) {
    if valuesAsSubtitles {
      i.attributedTitle = nil
      i.title = title
      if #available(macOS 14.4, *) { i.subtitle = value }
      return
    }
    let style = NSMutableParagraphStyle()
    style.tabStops = [NSTextTab(textAlignment: .right, location: valueColumn)]
    let font = NSFont.menuFont(ofSize: 0)
    let t = NSMutableAttributedString(string: title, attributes: [.font: font, .paragraphStyle: style])
    if let value { t.append(NSAttributedString(string: "\t" + value, attributes: [.font: font, .foregroundColor: NSColor.secondaryLabelColor,
                                                                               .paragraphStyle: style])) }
    i.attributedTitle = t
    i.setAccessibilityLabel(value.map { "\(title), \($0)" } ?? title)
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

  /// A submenu item; its value (a current setting) is quiet text on the right, laid out once the menu is built.
  private func submenu(_ title: String, symbol: String? = nil, value: String? = nil, _ sub: NSMenu) -> NSMenuItem {
    let i = NSMenuItem(title: title, action: nil, keyEquivalent: "")
    i.image = symbol.flatMap(Self.symbol)
    i.submenu = sub
    if let value { valueRows.append((i, title, { value })) }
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

/// An add-on section's header row, like the first row of a Control Center module (and of the add-on's own panel): its
/// name in bold, which opens its panel, and an on/off switch, which the rest of the row flips too (the menu stays open).
/// It highlights like any menu item, and its item's action (Return, from the keyboard) flips it. The switch is drawn
/// here: NSSwitch draws itself as in an inactive window inside a menu-bar app's menu, so "on" looked off.
final class SwitchRow: NSView {
  private let title: String
  private let flip: () -> Void
  private let open: () -> Void
  private let font = NSFont.menuFont(ofSize: 0).withWeight(.semibold)

  var isOn = false {
    didSet {
      guard isOn != oldValue else { return }
      needsDisplay = true
      setAccessibilityValue(isOn ? 1 : 0)
    }
  }

  init(title: String, flip: @escaping () -> Void, open: @escaping () -> Void) {
    self.title = title
    self.flip = flip
    self.open = open
    super.init(frame: NSRect(x: 0, y: 0, width: 230, height: 30))
    autoresizingMask = [.width]
    setAccessibilityElement(true)
    setAccessibilityRole(.checkBox)
    setAccessibilitySubrole(.switch)
    setAccessibilityLabel(title)
    setAccessibilityHelp("Its name opens \(title); the switch turns it on or off.")
  }

  required init?(coder: NSCoder) { fatalError() }

  private var highlighted: Bool { enclosingMenuItem?.isHighlighted ?? false }
  private var nameFrame: NSRect {
    let w = (title as NSString).size(withAttributes: [.font: font]).width
    return NSRect(x: 8, y: 0, width: w + 12, height: bounds.height)
  }
  private var switchFrame: NSRect { NSRect(x: bounds.maxX - 14 - 30, y: (bounds.height - 17) / 2, width: 30, height: 17) }

  override func draw(_ r: NSRect) {
    let hl = highlighted
    if hl {
      NSColor.controlAccentColor.setFill()
      NSBezierPath(roundedRect: bounds.insetBy(dx: 5, dy: 0), xRadius: 5, yRadius: 5).fill()
    }
    let text = NSAttributedString(string: title, attributes: [.font: font, .foregroundColor: hl ? NSColor.white : NSColor.labelColor])
    let size = text.size()
    text.draw(at: NSPoint(x: 14, y: (bounds.height - size.height) / 2))
    // the switch
    let b = switchFrame
    let track = NSBezierPath(roundedRect: b, xRadius: b.height / 2, yRadius: b.height / 2)
    (isOn ? (hl ? NSColor.white.withAlphaComponent(0.35) : NSColor.controlAccentColor)
          : (hl ? NSColor.white.withAlphaComponent(0.25) : NSColor.labelColor.withAlphaComponent(0.16))).setFill()
    track.fill()
    let d = b.height - 3, x = isOn ? b.maxX - d - 1.5 : b.minX + 1.5
    NSGraphicsContext.saveGraphicsState()
    let shadow = NSShadow()
    shadow.shadowColor = NSColor(white: 0, alpha: 0.25)
    shadow.shadowBlurRadius = 1.5
    shadow.shadowOffset = NSSize(width: 0, height: -0.5)
    shadow.set()
    NSColor.white.setFill()
    NSBezierPath(ovalIn: NSRect(x: x, y: b.minY + 1.5, width: d, height: d)).fill()
    NSGraphicsContext.restoreGraphicsState()
  }

  override func mouseDown(with e: NSEvent) {}

  override func mouseUp(with e: NSEvent) {
    let p = convert(e.locationInWindow, from: nil)
    guard bounds.contains(p) else { return }
    if nameFrame.contains(p) {
      enclosingMenuItem?.menu?.cancelTracking()
      DispatchQueue.main.async(execute: open)
      return
    }
    isOn.toggle()
    flip()
  }

  override func accessibilityPerformPress() -> Bool {
    isOn.toggle()
    flip()
    return true
  }
}
