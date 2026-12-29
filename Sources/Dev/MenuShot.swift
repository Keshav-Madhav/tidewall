#if TIDEWALL_DEV
import Cocoa

/// --menu-shot PNG [--menu-mode tidewall|both|stopped|none] [--menu-sub TITLE] [--menu-notices]
/// [--appearance light|dark]:
/// the real menu-bar menu, built with a pretend add-on (Afterglow, from the catalogue), popped up for a moment, its own
/// window captured (never the screen), and gone again within a second. --menu-sub pops up one of its submenus instead
/// ("Wall", "Options", "Lyrics Style"…). Nothing is posted, started or saved.
/// --menu-addon ID pretends that add-on instead of the catalogue's first; --menu-text prints the menu as text (titles,
/// check marks, badges, submenus indented) and shows nothing at all: for reviewing a section from a terminal.
enum MenuShot {
  private static var keep: StatusMenu?
  private static var backdrop: NSWindow?

  static func run(_ app: App, to path: String) {
    if let a = argValue("--appearance") { NSApp.appearance = NSAppearance(named: a == "light" ? .aqua : .darkAqua) }
    let mode = argValue("--menu-mode") ?? "tidewall"
    let pick = argValue("--menu-addon").flatMap { id in app.addons.list.first { $0.id == id } } ?? app.addons.list.first
    if let a = pick {
      if mode != "none" {
        // the real app's icon, if it's installed here (only read)
        a.url = a.entry.bundleIds.lazy.compactMap { NSWorkspace.shared.urlForApplication(withBundleIdentifier: $0) }.first
          ?? URL(fileURLWithPath: "/Applications/\(a.name).app")
        a.pretendRunning = mode != "stopped"
        a.pretendMenuBar = mode == "both" ? "both" : "tidewall"
        a.linked = mode != "stopped"
        a.values = a.id == "afterglow" ? ["enabled": true, "lyrics": true, "lyricsStyle": "Shuffle", "motion": "Flow", "showCover": true]
          : [String: Any](uniqueKeysWithValues: a.menuItems.compactMap { it in (it["key"] as? String).map { ($0, it["default"] ?? NSNull()) } })
      } else {
        a.url = nil
      }
    }
    let menu = StatusMenu(app: app, inMenuBar: false)
    keep = menu
    menu.pretendNotices = args.contains("--menu-notices")
    menu.rebuild()
    guard var shown = menu.menu else { exit(1) }
    if args.contains("--menu-text") {
      func dump(_ m: NSMenu, _ depth: Int) {
        for i in m.items {
          let pad = String(repeating: "    ", count: depth)
          if i.isSeparatorItem { print(pad + "────────"); continue }
          if i.isSectionHeader { print(pad + "[\(i.title)]"); continue }
          let mark = i.state == .on ? "✓ " : "  "
          let title = i.view.map { _ in "\(i.title)   (a switch row: name, switch on the right)" } ?? i.title
          let extra = [i.badge.map { "badge: \($0.stringValue ?? "")" }, i.isEnabled ? nil : "dimmed", i.image != nil ? "icon" : nil,
                       i.keyEquivalent.isEmpty ? nil : "⌘\(i.keyEquivalent)"].compactMap { $0 }
          print(pad + mark + title + (extra.isEmpty ? "" : "   {" + extra.joined(separator: ", ") + "}"))
          if let sub = i.submenu { dump(sub, depth + 1) }
        }
      }
      dump(shown, 0)
      exit(0)
    }
    if let title = argValue("--menu-sub") {
      guard let sub = shown.items.first(where: { $0.title.components(separatedBy: "\t").first == title })?.submenu else {
        print("no submenu called \(title)")
        exit(1)
      }
      shown = sub
    }
    // A menu is translucent: it's shot over a wall of the user's own (a window of this process, just below it), as it
    // would be seen on the desktop, and nothing else on the screen is in the picture.
    // (somewhere the pointer isn't: under it, an item would show highlighted)
    let size = shown.size, mouse = NSEvent.mouseLocation
    let spots = NSScreen.screens.flatMap { s -> [NSPoint] in
      let f = s.visibleFrame
      return [NSPoint(x: f.maxX - size.width - 160, y: f.maxY - 150), NSPoint(x: f.minX + 160, y: f.maxY - 150)]
    }
    let at = spots.first { !NSRect(x: $0.x - 40, y: $0.y - size.height - 40, width: size.width + 80, height: size.height + 80).contains(mouse) }
      ?? spots[0]
    let back = NSWindow(contentRect: NSRect(x: at.x - 140, y: at.y - size.height - 160, width: size.width + 280, height: size.height + 280),
                        styleMask: .borderless, backing: .buffered, defer: false)
    back.level = NSWindow.Level(rawValue: NSWindow.Level.popUpMenu.rawValue - 1)
    back.isOpaque = true
    back.hasShadow = false
    back.contentView = Desk(frame: back.contentView?.bounds ?? .zero)
    back.orderFrontRegardless()
    backdrop = back
    Timer.common(0.5, repeats: false) { _ in
      capture(path, under: CGWindowID(back.windowNumber))
      shown.cancelTrackingWithoutAnimation()
    }
    Timer.common(1.0, repeats: false) { _ in shown.cancelTrackingWithoutAnimation() }   // (gone within a second, whatever happens)
    if args.contains("--menu-active") { NSApp.activate(ignoringOtherApps: true) }
    DispatchQueue.main.async {
      shown.popUp(positioning: nil, at: at, in: nil)
      back.orderOut(nil)
      exit(0)
    }
  }

  /// A plain desktop: a soft gradient in the appearance's tones (a wall's picture under a translucent menu distracted).
  private final class Desk: NSView {
    override func draw(_ r: NSRect) {
      let dark = effectiveAppearance.bestMatch(from: [.aqua, .darkAqua]) == .darkAqua
      let g = dark ? NSGradient(starting: NSColor(srgbRed: 0.20, green: 0.23, blue: 0.29, alpha: 1), ending: NSColor(srgbRed: 0.09, green: 0.10, blue: 0.13, alpha: 1))
                   : NSGradient(starting: NSColor(srgbRed: 0.80, green: 0.85, blue: 0.91, alpha: 1), ending: NSColor(srgbRed: 0.93, green: 0.92, blue: 0.90, alpha: 1))
      g?.draw(in: bounds, angle: -70)
    }
  }

  /// This process's menu window (the largest, if a submenu is open too) over the backdrop, and only those two windows.
  private static func capture(_ path: String, under backdrop: CGWindowID) {
    let all = CGWindowListCopyWindowInfo([.optionOnScreenOnly], kCGNullWindowID) as? [[String: Any]] ?? []
    let bounds = { (w: [String: Any]) -> CGRect in
      (w[kCGWindowBounds as String] as? NSDictionary).flatMap { CGRect(dictionaryRepresentation: $0) } ?? .zero
    }
    let mine = all.filter { ($0[kCGWindowOwnerPID as String] as? Int32) == getpid() && ($0[kCGWindowNumber as String] as? CGWindowID) != backdrop
      && ($0[kCGWindowLayer as String] as? Int ?? 0) > 0 }
    guard let w = mine.max(by: { bounds($0).width * bounds($0).height < bounds($1).width * bounds($1).height }),
          let id = w[kCGWindowNumber as String] as? CGWindowID else { return print("menu-shot: no menu window") }
    // (deprecated in the macOS 14 SDK, so looked up at run time: it still captures this process's own windows)
    typealias CreateImage = @convention(c) (CGRect, CFArray, CGWindowImageOption) -> Unmanaged<CGImage>?
    var ids: [UnsafeRawPointer?] = [UnsafeRawPointer(bitPattern: UInt(id)), UnsafeRawPointer(bitPattern: UInt(backdrop))]
    guard let list = CFArrayCreate(nil, &ids, ids.count, nil),
          let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImageFromArray"),
          let image = unsafeBitCast(sym, to: CreateImage.self)(bounds(w).insetBy(dx: 40, dy: 40), list, [.bestResolution])?
            .takeRetainedValue() else { return print("menu-shot: couldn't capture window \(id)") }
    if args.contains("--menu-debug") {
      print("menu window", bounds(w), "backdrop", all.first { ($0[kCGWindowNumber as String] as? CGWindowID) == backdrop }.map(bounds) ?? .zero,
            "screens", NSScreen.screens.map(\.cgFrame), "main", NSScreen.main?.cgFrame ?? .zero)
    }
    let rep = NSBitmapImageRep(cgImage: image)
    guard let png = rep.representation(using: .png, properties: [:]), (try? png.write(to: URL(fileURLWithPath: path))) != nil else {
      return print("menu-shot: couldn't write \(path)")
    }
    print("menu-shot: \(path) \(image.width)×\(image.height)")
  }
}
#endif
