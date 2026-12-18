import Cocoa

/// Afterglow, the same author's music wallpaper, draws just above Tidewall (below the desktop icons). While a song's
/// cover is fully up it hides the whole desktop, the wall with it, and it says which screens on the distributed
/// notification `app.afterglow.covers`: `displays` (display ids, none when nothing is hidden) and `for` (seconds that
/// holds; it's renewed every 10 s, so a crash can't leave a wall resting under a cover that's gone for longer). Only
/// display ids are sent, never what's playing. Tidewall asks for it to be delivered at once (AppKit holds distributed
/// notifications back from an app that isn't active, and Tidewall almost never is), and Afterglow posts it that way too.
/// If Afterglow stops without a word (a crash), its cover is gone at once and so is the claim: its process is watched
/// while it holds one (macOS posts no "terminated" notice for a menu-bar app). The time limit is the fallback.
///
/// A screen it hides counts as covered, as behind a full-screen app: the wall rests at once and is let go to a still
/// picture after a while. It comes back as soon as the cover is going to go: on a pause, at the start of Afterglow's 6 s
/// hold, so the wall is drawing again before any of it shows; when the next song has no cover or covers are turned off,
/// as the 1.2 s fade starts; when Afterglow quits, at once (a still picture shows until the page has drawn, as after a
/// full-screen app).
/// Benches ignore it unless asked, so a running Afterglow can't skew a measurement: `--afterglow` turns it on, and with
/// it the covered-screen rules benches otherwise skip (a bench layout whose pretend windows cover a screen is let go too).
extension App {
  static let afterglowBench = benchMode && args.contains("--afterglow")
  /// Afterglow's bundle ids, its current one and the one before (the add-on catalogue's).
  private static var afterglowIDs: [String] { Catalogue.afterglowBundleIds }

  func listenForAfterglow() {
    guard !benchMode || App.afterglowBench else { return }
    DistributedNotificationCenter.default().addObserver(self, selector: #selector(afterglowCovers(_:)),
      name: .init("app.afterglow.covers"), object: nil, suspensionBehavior: .deliverImmediately)
  }

  @objc private func afterglowCovers(_ n: Notification) {
    let ids = Set((n.userInfo?["displays"] as? [NSNumber] ?? []).map(\.uint32Value))
    let hold = min(120, max(1, (n.userInfo?["for"] as? NSNumber)?.doubleValue ?? 25))
    setAfterglow(ids, until: ProcessInfo.processInfo.systemUptime + hold)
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
    if ids.isEmpty { afterglowStops.forEach { $0.cancel() }; afterglowStops = [] } else { watchAfterglowStop() }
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

  /// The kernel says when Afterglow's process ends, crash or not. Only while it holds a claim, so nothing is watched for
  /// anyone without it. Another Afterglow still running (a second copy) keeps the claim to its renewals and time limit.
  private func watchAfterglowStop() {
    guard afterglowStops.isEmpty else { return }
    for a in App.afterglowIDs.flatMap(NSRunningApplication.runningApplications(withBundleIdentifier:)) where !a.isTerminated {
      let pid = a.processIdentifier
      let s = DispatchSource.makeProcessSource(identifier: pid, eventMask: .exit, queue: .main)
      s.setEventHandler { [weak self, weak s] in
        guard let self else { return }
        s?.cancel()
        afterglowStops.removeAll { $0 === s }
        let others = App.afterglowIDs.flatMap(NSRunningApplication.runningApplications(withBundleIdentifier:))
          .contains { !$0.isTerminated && $0.processIdentifier != pid }
        guard afterglowUntil > 0, !others else { return }
        log("afterglow: stopped without a word")
        setAfterglow([], until: 0)
      }
      s.resume()
      afterglowStops.append(s)
    }
  }
}
