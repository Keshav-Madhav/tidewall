import Cocoa

let args = CommandLine.arguments

/// The value after a flag: `--theme reef` gives "reef".
func argValue(_ k: String) -> String? {
  guard let i = args.firstIndex(of: k), i + 1 < args.count else { return nil }
  return args[i + 1]
}

/// A test switch (--theme, --fps, --tier, --solo, --stock, …): read in development builds only, so a release build
/// ignores them all (tools/*.sh pass them to the ./tidewall development build).
func devValue(_ k: String) -> String? {
  #if TIDEWALL_DEV
  return argValue(k)
  #else
  return nil
  #endif
}

func devFlag(_ k: String) -> Bool {
  #if TIDEWALL_DEV
  return args.contains(k)
  #else
  return false
  #endif
}

/// A test run (--bench, development builds only): no updates, login item, menu or saved settings.
#if TIDEWALL_DEV
let benchMode = args.contains("--bench")
#else
let benchMode = false
#endif

/// --behind (dev): every test window sits behind the real wallpaper and the app never comes forward, so the regression
/// suite runs while you work. The pages still render: bench turns WebKit's occlusion detection off. (--ui-only --behind
/// too: the app window alone, unseen, as when a check looks at an add-on's page.)
#if TIDEWALL_DEV
let benchBehind = ((benchMode || args.contains("--ui-only")) && args.contains("--behind")) || TestIsolation.on
#else
let benchBehind = false
#endif

/// One level below the desktop's own: under whichever wallpaper is showing, Tidewall's or the system's.
let behindLevel = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)

/// --snapshot pictures not yet written (dev); the run waits for them.
var shotsPending = 0

/// --stock: the baseline, with the native pixel ratio, and the theme's own pacing.
let stock = devFlag("--stock")

let themesRoot: URL = {
  if let p = argValue("--themes") { return URL(fileURLWithPath: p).standardized }
  return Bundle.main.resourceURL!.appendingPathComponent("themes").standardized
}()
