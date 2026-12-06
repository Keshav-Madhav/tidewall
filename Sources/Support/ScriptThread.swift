import Foundation

/// Where every AppleScript runs: NSAppleScript (an OSA component) isn't thread-safe, so scripts are made and run on this
/// one thread, one at a time, and never on the main thread, as one can wait a long while (Finder busy; an administrator's
/// password prompt) and the walls must carry on meanwhile.
enum ScriptThread {
  private static let loop: CFRunLoop = {
    var loop: CFRunLoop?
    let ready = DispatchSemaphore(value: 0)
    let t = Thread {
      loop = CFRunLoopGetCurrent()
      RunLoop.current.add(NSMachPort(), forMode: .default)
      ready.signal()
      while true { RunLoop.current.run(mode: .default, before: .distantFuture) }
    }
    t.name = "tidewall.applescript"
    t.qualityOfService = .utility
    t.start()
    ready.wait()
    return loop!
  }()

  static func run(_ f: @escaping () -> Void) {
    CFRunLoopPerformBlock(loop, CFRunLoopMode.defaultMode.rawValue, f)
    CFRunLoopWakeUp(loop)
  }
}
