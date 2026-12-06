import Cocoa
import WebKit

extension NSFont {
  func withWeight(_ w: NSFont.Weight) -> NSFont { NSFont.systemFont(ofSize: pointSize, weight: w) }
}

extension NSImage {
  @discardableResult
  func writePNG(to path: String) -> Bool {
    guard let tiff = tiffRepresentation, let rep = NSBitmapImageRep(data: tiff),
          let png = rep.representation(using: .png, properties: [:]) else { return false }
    return (try? png.write(to: URL(fileURLWithPath: path))) != nil
  }
}

/// A web view's content process id (a private property, so guarded: -1 if it ever goes away).
func webPid(_ w: WKWebView) -> Int {
  guard w.responds(to: NSSelectorFromString("_webProcessIdentifier")) else { return -1 }
  return (w.value(forKey: "_webProcessIdentifier") as? Int) ?? -1
}

/// A web view that draws nothing behind its page (the window or the view under it shows through). There's no public
/// switch for it: the private setter is checked for first, since a missing one would throw, and AppKit's exceptions crash.
func clearBackground(_ w: WKWebView) {
  guard w.responds(to: NSSelectorFromString("_setDrawsBackground:")) || w.responds(to: NSSelectorFromString("setDrawsBackground:")) else {
    return log("web view: no drawsBackground setter (its page draws on white)")
  }
  w.setValue(false, forKey: "drawsBackground")
}

/// Keeps a web view rendering while its window is covered or behind the desktop (tests run there). A private call,
/// guarded: it does nothing if it ever goes away.
func keepDrawingWhenOccluded(_ w: WKWebView) {
  let sel = NSSelectorFromString("_setWindowOcclusionDetectionEnabled:")
  guard w.responds(to: sel), let imp = class_getMethodImplementation(type(of: w), sel) else { return }
  typealias SetEnabled = @convention(c) (AnyObject, Selector, Bool) -> Void
  unsafeBitCast(imp, to: SetEnabled.self)(w, sel, false)
}
