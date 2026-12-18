import Cocoa

/// Getting an add-on, and removing one (docs/ADDONS.md §5). Get trusts nothing until it checks out: the feed's signature
/// (the add-on's own format and key, from its catalogue entry: Release.isSignedAddon), then the download's
/// size and SHA-256, then the unpacked app (one of the add-on's bundle ids, the feed's version, an intact code
/// signature). Only then does it go into /Applications (~/Applications when that isn't writable) and open.
extension Addons {
  func get(_ id: String) {
    guard !quiet, let a = addon(id), !a.installed, a.busy == nil else { return }
    guard Self.fits(a.manifest) else { return fail(a, "\(a.name) can’t run on this Mac.", "not for this Mac") }
    a.busy = "get"
    a.progress = nil
    a.error = nil
    changed()
    log("[addons] getting \(id): \(a.entry.feed.absoluteString)")
    var request = URLRequest(url: a.entry.feed, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 30)
    request.setValue("Tidewall/\(Cfg.version)", forHTTPHeaderField: "User-Agent")
    URLSession.shared.dataTask(with: request) { [weak self] data, response, error in
      DispatchQueue.main.async { self?.gotFeed(a, data, response, error) }
    }.resume()
  }

  private func gotFeed(_ a: Addon, _ data: Data?, _ response: URLResponse?, _ error: Error?) {
    let code = (response as? HTTPURLResponse)?.statusCode ?? 0
    guard error == nil, code == 200, let data, let feed = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let release = Release(feed: feed) else {
      let from = Catalogue.source(a.entry)
      return fail(a, error != nil ? "Tidewall couldn’t reach \(from). Check that you’re online, then try again."
                  : code == 404 ? "\(a.name) isn’t available to download yet. Try again later."
                  : "\(from) didn’t answer properly. Try again in a little while.",
                  error.map { $0.localizedDescription } ?? "feed answered \(code)")
    }
    // nothing in the feed is acted on before this
    guard release.isSignedAddon(as: a.entry.signedAs, key: a.entry.publicKey) else {
      return fail(a, "This download of \(a.name) didn’t pass Tidewall’s safety check, so nothing was installed. Try again later.",
                  "feed signature doesn't verify (\(a.entry.signedAs))")
    }
    let os = Self.mac["os"] ?? "0"
    guard !Updater.newer(release.minOS, than: os) else { return fail(a, "\(a.name) \(release.version) needs macOS \(release.minOS) or later.", "minOS") }
    guard release.url.scheme == "https" || testFeed(release.url) else { return fail(a, "Its download address isn’t secure, so nothing was installed.", "not https: \(release.url)") }
    download(a, release)
  }

  private func testFeed(_ url: URL) -> Bool {
    #if TIDEWALL_DEV
    return AddonTest.on && url.host == "127.0.0.1"
    #else
    return false
    #endif
  }

  private func download(_ a: Addon, _ release: Release) {
    a.progress = 0
    changed()
    let stage = staging(a)
    let task = URLSession.shared.downloadTask(with: release.url) { [weak self] file, response, error in
      // checked and unpacked here, off the main thread (the file goes when this returns)
      let outcome: Result<URL, AddonError>
      if let file, error == nil, (response as? HTTPURLResponse)?.statusCode == 200 {
        outcome = Self.unpack(file, release, into: stage, bundleIds: a.entry.bundleIds)
      } else {
        outcome = .failure(AddonError("The download stopped before it finished. Check that you’re online, then try again.",
                                      error?.localizedDescription ?? "status \((response as? HTTPURLResponse)?.statusCode ?? 0)"))
      }
      DispatchQueue.main.async {
        guard let self else { return }
        switch outcome {
        case .success(let app): self.place(a, app, from: stage)
        case .failure(let e):
          try? FileManager.default.removeItem(at: stage)
          self.fail(a, e.message, e.detail)
        }
      }
    }
    var shown = 0.0
    a.watch = task.progress.observe(\.fractionCompleted) { [weak self] p, _ in
      let f = p.fractionCompleted
      DispatchQueue.main.async {
        guard a.busy == "get", f - shown >= 0.04 || f >= 1 else { return }
        shown = f
        a.progress = min(0.99, f)
        self?.changed()
      }
    }
    task.resume()
  }

  /// What went wrong, in plain words for the page (what to do next), and the detail for the log.
  struct AddonError: Error {
    let message: String
    let detail: String
    init(_ m: String, _ d: String) { message = m; detail = d }
  }

  /// The download checked and unpacked: the app inside, if it's this add-on and its code signature is whole.
  private static func unpack(_ zip: URL, _ release: Release, into stage: URL, bundleIds: [String]) -> Result<URL, AddonError> {
    if let why = BundleCheck.mismatch(zip, size: release.size, sha: release.sha) {
      return .failure(AddonError("The download arrived damaged, so nothing was installed. Try again.", why))
    }
    let fm = FileManager.default
    try? fm.removeItem(at: stage)
    try? fm.createDirectory(at: stage, withIntermediateDirectories: true)
    guard runTool("/usr/bin/ditto", ["-x", "-k", zip.path, stage.path]).status == 0 else {
      return .failure(AddonError("The download couldn’t be opened, so nothing was installed. Try again.", "ditto failed"))
    }
    let apps = ((try? fm.contentsOfDirectory(at: stage, includingPropertiesForKeys: nil)) ?? []).filter { $0.pathExtension == "app" }
    guard apps.count == 1, let app = apps.first, let info = Addons.info(app),
          let bid = info["CFBundleIdentifier"] as? String, bundleIds.contains(bid),
          info["CFBundleShortVersionString"] as? String == release.version else {
      return .failure(AddonError("The download wasn’t the app it should be, so nothing was installed.", "bundle id or version"))
    }
    runTool("/usr/bin/xattr", ["-dr", "com.apple.quarantine", app.path])
    guard BundleCheck.codeHash(app) != nil else {
      return .failure(AddonError("The app’s code signature didn’t check out, so nothing was installed.", "codesign --verify failed"))
    }
    return .success(app)
  }

  private func staging(_ a: Addon) -> URL {
    FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0]
      .appendingPathComponent(TestIsolation.on ? "app.tidewall.isolated-test" : "app.tidewall")
      .appendingPathComponent("addon-\(a.id)")
  }

  /// Into Applications (yours, when the Mac's isn't writable), then open it.
  private func place(_ a: Addon, _ app: URL, from stage: URL) {
    let fm = FileManager.default
    var folder = URL(fileURLWithPath: "/Applications")
    if !fm.isWritableFile(atPath: folder.path) { folder = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Applications") }
    #if TIDEWALL_DEV
    if let test = AddonTest.destination { folder = test }
    #endif
    try? fm.createDirectory(at: folder, withIntermediateDirectories: true)
    let target = folder.appendingPathComponent(app.lastPathComponent)
    if fm.fileExists(atPath: target.path) {
      // a copy Launch Services didn't list (left behind, or broken): this add-on's goes; anything else stays
      guard let bid = Self.info(target)?["CFBundleIdentifier"] as? String, a.entry.bundleIds.contains(bid) else {
        try? fm.removeItem(at: stage)
        return fail(a, "There’s already an app called \(app.deletingPathExtension().lastPathComponent) in \(folder.lastPathComponent). Move it out of the way, then try again.",
                    "\(target.path) exists")
      }
      try? fm.trashItem(at: target, resultingItemURL: nil)
    }
    do {
      try fm.moveItem(at: app, to: target)
    } catch {
      try? fm.removeItem(at: stage)
      return fail(a, "Tidewall couldn’t put \(a.name) in \(folder.lastPathComponent). Check there’s room on your Mac, then try again.",
                  error.localizedDescription)
    }
    try? fm.removeItem(at: stage)
    log("[addons] installed \(a.id) at \(target.path)")
    a.busy = nil
    a.progress = nil
    a.watch = nil
    a.url = target
    a.bundleVersion = Self.info(target)?["CFBundleShortVersionString"] as? String
    a.manifest = Catalogue.readManifest(target.appendingPathComponent("Contents/Resources/TidewallAddon.json"))
      .flatMap { $0["id"] as? String == a.id ? $0 : nil } ?? a.entry.manifest
    launch(a)
    changed()
  }

  /// After you say so: it quits, and its app goes to the Trash (its settings stay, so getting it again carries on).
  func uninstall(_ id: String, window: NSWindow?) {
    guard !quiet, let a = addon(id), a.url != nil, a.busy == nil else { return }
    #if TIDEWALL_DEV
    if AddonTest.confirmed { return remove(a) }
    #endif
    let alert = NSAlert()
    alert.messageText = "Uninstall \(a.name)?"
    alert.informativeText = "\(a.name) quits and goes to the Trash. Its settings stay on this Mac, so if you get it again it carries on where it left off."
    // (Cancel is the default: Return never throws an app away)
    alert.addButton(withTitle: "Cancel")
    let trash = alert.addButton(withTitle: "Move to Trash")
    trash.hasDestructiveAction = true
    trash.keyEquivalent = ""
    if let url = a.url { alert.icon = NSWorkspace.shared.icon(forFile: url.path) }
    let answered = { [weak self] (r: NSApplication.ModalResponse) in if r == .alertSecondButtonReturn { self?.remove(a) } }
    if let window, window.isVisible { alert.beginSheetModal(for: window, completionHandler: answered) } else {
      NSApp.activate()
      answered(alert.runModal())
    }
  }

  private func remove(_ a: Addon) {
    guard let url = a.url else { return }
    a.busy = "uninstall"
    a.error = nil
    changed()
    if a.isRunning {
      if a.linked { action(a.id, "quit") } else { a.running?.terminate() }
    }
    var waited = 0.0
    Timer.common(0.25, repeats: true) { [weak self] t in
      guard let self else { return t.invalidate() }
      waited += 0.25
      if a.isRunning {
        if waited == 5, a.linked { a.running?.terminate() }   // it didn't hear: ask the usual way
        if waited < 10 { return }
        t.invalidate()
        return fail(a, "\(a.name) didn’t quit. Quit it from its own menu, then try again.", "still running")
      }
      t.invalidate()
      NSWorkspace.shared.recycle([url]) { _, error in
        DispatchQueue.main.async {
          if let error {
            return self.fail(a, "\(a.name) couldn’t go to the Trash. Drag it there from \(url.deletingLastPathComponent().lastPathComponent) instead.",
                             error.localizedDescription)
          }
          log("[addons] \(a.id) moved to the Trash")
          a.busy = nil
          a.url = nil
          a.bundleVersion = nil
          a.stateVersion = nil
          self.scan()
          self.changed()
        }
      }
    }
  }

  /// `why` is for the page, in plain words with what to do next; `detail` only for the log.
  func fail(_ a: Addon, _ why: String, _ detail: String = "") {
    log("[addons] \(a.id): \(why)\(detail.isEmpty ? "" : " (\(detail))")")
    a.busy = nil
    a.progress = nil
    a.watch = nil
    a.error = why
    changed()
  }
}
