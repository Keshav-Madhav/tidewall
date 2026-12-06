import Foundation

/// Tidewall's log: ~/Library/Logs/Tidewall.log for the released app (main.swift's keepLogFile points stdout at it),
/// the terminal or a test's file otherwise.
let logFile = FileManager.default.homeDirectoryForCurrentUser
  .appendingPathComponent("Library/Logs/\(TestIsolation.on ? "Tidewall-isolated-test.log" : "Tidewall.log")")

/// Set once stdout is that file: each line then starts with the time, in UTC (a problem report carries the log's tail,
/// and must not give away a time zone). A test run's output (tools/bench.sh reads it) stays as it is.
var logStamped = false
private var logCheckedAt = 0

func log(_ s: String) {
  guard logStamped else {
    print(s)
    fflush(stdout)
    return
  }
  var t = time(nil), utc = tm()
  gmtime_r(&t, &utc)
  // looked at once a minute, not only at launch: a Mac that's never restarted kept one log growing
  if t - logCheckedAt >= 60 {
    logCheckedAt = t
    trimLog()
  }
  print(String(format: "%04d-%02d-%02dT%02d:%02d:%02dZ ", utc.tm_year + 1900, utc.tm_mon + 1, utc.tm_mday, utc.tm_hour,
               utc.tm_min, utc.tm_sec) + s)
  fflush(stdout)
}

/// A log file (stdout, when it's a file) past 5 MB starts over from its last 1 MB, at a line's start.
func trimLog() {
  var st = stat()
  guard fstat(STDOUT_FILENO, &st) == 0, (st.st_mode & S_IFMT) == S_IFREG, st.st_size > 5_000_000 else { return }
  fflush(stdout)
  // (stdout is open for writing only: the tail is read through the file's path)
  var path = [CChar](repeating: 0, count: Int(MAXPATHLEN))
  let keep = 1_000_000
  var tail = [UInt8](repeating: 0, count: keep)
  var n = -1
  if fcntl(STDOUT_FILENO, F_GETPATH, &path) == 0 {
    let fd = open(path, O_RDONLY)
    if fd >= 0 {
      n = pread(fd, &tail, keep, st.st_size - off_t(keep))
      close(fd)
    }
  }
  let start = n > 0 ? (tail[..<n].firstIndex(of: 10).map { $0 + 1 } ?? n) : 0
  ftruncate(STDOUT_FILENO, 0)
  // (opened to append: what's written next lands after the tail)
  if n > start { tail[start..<n].withUnsafeBytes { _ = write(STDOUT_FILENO, $0.baseAddress, n - start) } }
}

/// What one page writes to the log, kept in bounds: the same line at most once a minute (a wall stuck in an error it
/// retries every second, or every frame, grew the log by ~10 MB a day), and at most 30 lines a minute in all. A line
/// left out comes back with its count the next time it's logged.
final class LineLimiter {
  private var seen: [String: (at: Double, more: Int)] = [:]
  private var minuteStart = 0.0, inMinute = 0, dropped = 0

  /// The lines to log for this one (none, it, or it after a note of what was left out).
  func pass(_ line: String) -> [String] {
    let now = ProcessInfo.processInfo.systemUptime, key = String(line.prefix(200))
    if let s = seen[key], now - s.at < 60 {
      seen[key]?.more += 1
      return []
    }
    var out: [String] = []
    if now - minuteStart >= 60 {
      if dropped > 0 { out.append("(\(dropped) more lines left out in the last minute)") }
      minuteStart = now
      inMinute = 0
      dropped = 0
    }
    guard inMinute < 30 else {
      dropped += 1
      return out
    }
    inMinute += 1
    let more = seen[key]?.more ?? 0
    if seen.count > 100 { seen = seen.filter { now - $0.value.at < 60 } }   // (lines that stopped coming)
    seen[key] = (now, 0)
    out.append(more > 0 ? "\(line) (repeated \(more) times since it was last logged)" : line)
    return out
  }

  /// The counts still owed (the page is going): one line for each line repeated since it was last logged.
  func flush() -> [String] {
    defer { seen = [:]; dropped = 0 }
    return seen.filter { $0.value.more > 0 }.map { "(repeated \($0.value.more) times since it was last logged) \($0.key)" }
      + (dropped > 0 ? ["(\(dropped) more lines left out in the last minute)"] : [])
  }
}
