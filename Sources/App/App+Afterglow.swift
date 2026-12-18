import Cocoa

/// Afterglow, the same author's music wallpaper, draws just above Tidewall (below the desktop icons). While a song's
/// cover is fully up it hides the whole desktop, the wall with it, and it says which screens on the distributed
/// notification `app.afterglow.covers`: `displays` (display ids, none when nothing is hidden) and `for` (seconds that
/// holds; it's renewed every 10 s, so a crash can't leave a wall resting under a cover that's gone for longer). Only
/// display ids are sent, never what's playing. It must be posted with deliverImmediately: AppKit holds distributed
/// notifications back from an app that isn't active, and Tidewall almost never is.
///
/// A screen it hides counts as covered, as behind a full-screen app: the wall rests at once and is let go to a still
/// picture after a while. It comes back as soon as the cover is going to go: on a pause, at the start of Afterglow's 6 s
/// hold, so the wall is drawing again before any of it shows; when the next song has no cover or covers are turned off,
/// as the 1.2 s fade starts; when Afterglow quits, at once (a still picture shows until the page has drawn, as after a
/// full-screen app).
/// Benches ignore it unless asked (`--afterglow`, which also lets a bench cover and let go of its screens as the app
/// does), so a running Afterglow can't skew a measurement.
extension App {
  static let afterglowBench = benchMode && args.contains("--afterglow")

  func listenForAfterglow() {
    guard !benchMode || App.afterglowBench else { return }
    DistributedNotificationCenter.default().addObserver(forName: .init("app.afterglow.covers"), object: nil, queue: .main) { [weak self] n in
      let ids = Set((n.userInfo?["displays"] as? [NSNumber] ?? []).map(\.uint32Value))
      let hold = min(120, max(1, (n.userInfo?["for"] as? NSNumber)?.doubleValue ?? 25))
      self?.setAfterglow(ids, until: ProcessInfo.processInfo.systemUptime + hold)
    }
  }

  /// The screens Afterglow's cover hides now.
  var underAfterglow: Set<CGDirectDisplayID> {
    ProcessInfo.processInfo.systemUptime < afterglowUntil ? afterglow : []
  }

  private func setAfterglow(_ ids: Set<CGDirectDisplayID>, until: Double) {
    let was = underAfterglow
    afterglow = ids
    afterglowUntil = ids.isEmpty ? 0 : until
    afterglowTimer?.invalidate()
    afterglowTimer = nil
    if !ids.isEmpty {
      afterglowTimer = Timer.common(until - ProcessInfo.processInfo.systemUptime + 0.1, repeats: false) { [weak self] _ in
        guard let self else { return }
        afterglowTimer = nil
        log("afterglow: not heard from in time: walls back")
        dispatch(live: false)
      }
    }
    if ids != was {
      log(ids.isEmpty ? "afterglow: its cover is going: walls back" : "afterglow: its cover hides screen(s) \(ids.sorted()): resting there")
      dispatch(live: false)
    }
  }
}
