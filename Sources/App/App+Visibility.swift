import Cocoa

/// Deciding, on every window change, what each page should do: follow the windows, rest, or be let go.
///
/// - A page rests (keeps its last frame, draws nothing) while paused, asleep, locked, idle, paused on battery, or when
///   nothing of it shows but through the menu bar and Dock.
/// - A screen covered by a full-screen app for 15 s, or but for its menu bar and Dock (a maximized window) for 30 s,
///   swaps its page for a still picture of it as it was covered. Afterglow's song cover over a whole screen counts as
///   a full-screen app (App+Afterglow).
/// - Away for a while (paused, locked or asleep 90 s, idle at the desk 10 minutes), every page is let go, all of its
///   memory with it, and a still picture stays on each screen until you're back.
extension App {
  func dispatch(live: Bool) {
    let hiddenByAfterglow = underAfterglow
    if (!benchMode || App.afterglowBench) && !live { updateCoveredScreens(hiddenByAfterglow) }
    scheduleCoverCheck()
    let resting = userPaused || asleep || idleRest
    let wasIdle = Tracker.idle
    Tracker.idle = resting || power.paused
    if wasIdle && !Tracker.idle { tracker.burst(0) }                    // back: a fresh look now, not at the next 2 s rest tick
    if resting { scheduleRelease() } else { cancelRelease() }
    if restReason != shownRestReason {
      shownRestReason = restReason
      appWindow.pushState()
    }

    let screens = NSScreen.screens
    let hidden = screens.allSatisfy { dormant.contains($0.displayID) || coveredSince[$0.displayID] != nil }
    if hidden != Tracker.allHidden {
      Tracker.allHidden = hidden
      log(hidden ? "everything covered: idling" : "something visible again")
    }

    // What's the same for every wall, worked out once a look (it was per wall and per window, up to 120 times a
    // second, each time reading the screens and the settings again): the windows the scene reshapes around, and each
    // screen's usable part.
    let sizes = screens.map(\.frame.size), reactions = Reactions()
    let reshapes = lastRects.indices.map { reacts($0, reactions) && !isFullScreenApp(lastRects[$0], sizes) }
    let mainHeight = screens.first?.frame.height
    var usable: [CGDirectDisplayID: CGRect] = [:]
    for s in screens { usable[s.displayID] = usableFrame(s, mainHeight: mainHeight) }

    let now = ProcessInfo.processInfo.systemUptime
    for w in walls.values {
      let world = Cfg.spanThemes.contains(Cfg.theme(for: w.screenID)) ? worldFrames(for: w.screenID) : [w.cgFrame]
      let shown = lastRects.indices.filter { i in reshapes[i] && world.contains { lastRects[i].intersects($0) } }
      w.realRects = lastRects.filter { $0.intersects(w.cgFrame) }
      let usableHere = usable[w.screenID] ?? w.cgFrame
      w.usable = benchMode ? nil : usableHere
      let here = lastRects.indices.filter { lastRects[$0].intersects(w.cgFrame) }
      w.setPointerShapes(here.map { lastRects[$0] }, owners: here.map(owner))
      // never pause while windows move: a sliver of the scene may still show and must keep up
      let onlyBehindBars = !live && isCovered(benchMode ? w.cgFrame : usableHere, w.realRects)
      // (under Afterglow's cover nothing of it shows, however the windows move)
      let pause = resting || power.paused || onlyBehindBars || hiddenByAfterglow.contains(w.screenID)
      if !pause && w.ready && w.seenSince == nil { w.seenSince = now }
      w.update(rects: shown.map { lastRects[$0] }, owners: shown.map(owner), live: live, pause: pause)
    }
    Tracker.wantsCursor = Cfg.reactCursor && walls.values.contains { $0.paused == false && $0.wantsCursor }
  }

  private func owner(_ i: Int) -> String { i < lastOwners.count ? lastOwners[i] : "" }

  /// A window exactly the size of a whole display (`sizes`), menu bar and all: a full-screen app on a Space of its
  /// own. Your desktop can't be seen behind it, so the walls aren't told about it (it still counts for covering a
  /// screen). They were: switching back from a full-screen app, every wall laid itself out round one giant window as it
  /// slid away, then again round your desktop, both mid-animation (matched by size alone: it slides sideways as Spaces
  /// change).
  private func isFullScreenApp(_ r: CGRect, _ sizes: [CGSize]) -> Bool {
    sizes.contains { abs($0.width - r.width) < 2 && abs($0.height - r.height) < 2 }
  }

  /// Settings ▸ The wallpaper reacts to, read once a look.
  private struct Reactions {
    let windows = Cfg.reactWindows, stage = Cfg.reactStage, widgets = Cfg.reactWidgets
  }

  /// Whether the scene reshapes around this window.
  private func reacts(_ i: Int, _ r: Reactions) -> Bool {
    let key = lastRects[i].key
    if Tracker.stageRects.contains(key) { return r.stage }
    if Tracker.widgetRects.contains(key) || Tracker.isWidgetApp(owner(i)) { return r.widgets }
    return r.windows
  }

  /// The part of a display windows can use: below the menu bar, beside the Dock (`mainHeight`: the main display's).
  func usableFrame(_ s: NSScreen, mainHeight: CGFloat? = nil) -> CGRect {
    let h = mainHeight ?? NSScreen.screens.first?.frame.height ?? s.frame.maxY, v = s.visibleFrame
    return CGRect(x: v.minX, y: h - v.maxY, width: v.width, height: v.height)
  }

  // MARK: covered screens

  private func updateCoveredScreens(_ hiddenByAfterglow: Set<CGDirectDisplayID>) {
    let now = ProcessInfo.processInfo.systemUptime
    for s in NSScreen.screens {
      let id = s.displayID
      // Afterglow's cover over the whole screen counts as a full-screen app (App+Afterglow)
      let hidden = hiddenByAfterglow.contains(id)
      let covered = hidden || isCovered(usableFrame(s), lastRects)       // (the usable part lies inside the whole screen)
      let full = hidden || covered && isCovered(s.cgFrame, lastRects)
      if covered {
        if coveredSince[id] == nil {
          coveredSince[id] = now
          if let w = walls[id] { keepStill(id, w) }
        }
      } else {
        coveredSince[id] = nil
        pendingStills[id] = nil
      }

      if covered, let since = coveredSince[id], now - since > (full ? 15 : 30), let w = walls[id] {
        if full {
          // the picture taken as it was covered stays behind the full-screen app, so coming back the new page takes
          // over from it (with none, the bare window showed beige until the page had drawn)
          if pendingStills[id] == nil, hidden, w.ready {
            // Under Afterglow's cover the page is still drawn (macOS doesn't count it hidden), so a page too new for a
            // picture as the cover came (one rebuilt as a song paused, then played on) gives one now
            takeStillThenRelease(id, w)
            continue
          }
          if let img = pendingStills[id] { releaseToStill(id, w, img) } else {
            w.close()
            walls[id] = nil
            dormant.insert(id)
          }
          log("screen \(id) fully covered: released its page\(stills[id] != nil ? " (a still picture behind)" : "")")
        } else if let img = pendingStills[id] {
          releaseToStill(id, w, img)
          log("screen \(id) covered but for its menu bar: a still picture, page released")
        }
        // (covered since it opened, there's no picture of your own desktop: the page stays, paused. The theme's
        // catalogue thumbnail stood in once, and its demo windows showed when you came back to the desktop)
      } else if !covered, dormant.contains(id), !releasedAway {
        dormant.remove(id)
        buildWalls()
        log("screen \(id) uncovered: page restored")
      }
    }
  }

  /// Covered screens are only let go after a while, and nothing else may call dispatch meanwhile: look again then.
  private func scheduleCoverCheck() {
    guard coverTimer == nil, !coveredSince.isEmpty else { return }
    coverTimer = Timer.common(16, repeats: false) { [weak self] _ in
      self?.coverTimer = nil
      self?.dispatch(live: false)
    }
  }

  /// The moment a display is covered (a full-screen app, or a window over all but its menu bar and Dock): a picture of
  /// its page as last seen. A page covered all along has nothing worth keeping (WebKit doesn't render a hidden window).
  private func keepStill(_ id: CGDirectDisplayID, _ w: Wallpaper) {
    guard let t = w.seenSince, ProcessInfo.processInfo.systemUptime - t > 5 else { return }
    w.web.takeSnapshot(with: nil) { [weak self] img, _ in
      if let self, let img, coveredSince[id] != nil { pendingStills[id] = img }
    }
  }

  private func takeStillThenRelease(_ id: CGDirectDisplayID, _ w: Wallpaper) {
    let now = ProcessInfo.processInfo.systemUptime
    if let asked = takingStill[id], now - asked < 5 { return }   // (one that never answers is asked again, 5 s on)
    takingStill[id] = now
    w.web.takeSnapshot(with: nil) { [weak self] img, _ in
      guard let self else { return }
      takingStill[id] = nil
      guard walls[id] === w, coveredSince[id] != nil else { return }   // uncovered, or a new page, meanwhile
      if let img { releaseToStill(id, w, img) } else {
        w.close()
        walls[id] = nil
        dormant.insert(id)
      }
      log("screen \(id) under Afterglow's cover: released its page\(img != nil ? " (a still picture behind)" : "")")
    }
  }

  private func releaseToStill(_ id: CGDirectDisplayID, _ w: Wallpaper, _ img: NSImage) {
    walls[id] = nil
    dormant.insert(id)
    pendingStills[id] = nil
    stills[id]?.close()
    stills[id] = StillWall(frame: w.window.frame, image: img)
    w.close()
  }

  // MARK: away

  private func scheduleRelease() {
    guard awayTimer == nil, !walls.isEmpty else { return }
    let wait = userPaused || asleep ? Double(devValue("--away") ?? "90") ?? 90 : Double(devValue("--idleaway") ?? "600") ?? 600
    awayTimer = Timer.common(wait, repeats: false) { [weak self] _ in
      guard let self, userPaused || asleep || idleRest else { return }
      releaseToStills()
    }
  }

  private func cancelRelease() {
    awayTimer?.invalidate()
    awayTimer = nil
    if releasedAway {
      releasedAway = false
      log("back: rebuilding pages")
      buildWalls()
    }
  }

  /// Every page let go, each screen left showing its last frame as a still picture.
  private func releaseToStills() {
    let released = walls
    walls = [:]
    releasedAway = true
    for (id, w) in released {
      w.web.takeSnapshot(with: nil) { [weak self] img, _ in
        defer { w.close() }
        guard let self, let img, releasedAway else { return }
        stills[id]?.close()
        stills[id] = StillWall(frame: w.window.frame, image: img)
        #if TIDEWALL_DEV
        if let path = argValue("--stilldump") { img.writePNG(to: path) }
        #endif
      }
    }
    log("away: released every page (still pictures on show)")
  }

  /// While the pages are let go, a new theme or setting must still show: new pages now, each opened behind its screen's
  /// still picture and taking over once it has drawn, and the away timer lets them go again later. True when it built
  /// them: they open with the new settings already, so they needn't be made fresh again. (It only cleared the flag
  /// once: nothing was built, and coming back built nothing either, so the stills stayed up for good.)
  @discardableResult
  func comeBackIfAway() -> Bool {
    guard releasedAway else { return false }
    releasedAway = false
    awayTimer?.invalidate()
    awayTimer = nil
    log("away: new pages for a change of theme or setting (the still pictures stay up until they draw)")
    buildWalls()
    DispatchQueue.main.async { [weak self] in self?.dispatch(live: false) }
    return true
  }
}
