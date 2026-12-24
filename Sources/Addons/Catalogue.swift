import Foundation

/// The add-ons this Tidewall knows (docs/ADDONS.md §1), so it can find one that's installed and offer one that isn't.
/// Each entry's manifest (and the images it names: its preview, and the icon shown before it's installed) are copies in
/// themes/ui/addons/<id>/, laid out as the add-on's own Contents/Resources, as of when this Tidewall was built: once the
/// add-on is installed, the manifest in its own bundle wins (and the app's own icon).
struct CatalogueEntry {
  let id: String
  /// The current bundle id first; older ones are still recognised.
  let bundleIds: [String]
  /// The add-on's own signed release feed (an update.json: docs/ADDONS.md §5, Get), the first line of the message its
  /// signature covers (its own: never one of Tidewall's, so nothing signed for one can pass for the other), and the
  /// base64 Ed25519 public key it's signed with.
  let feed: URL
  let signedAs: String
  let publicKey: String

  var manifest: [String: Any] { Catalogue.manifest(id) }
}

enum Catalogue {
  /// Afterglow's release key's public half (its Sources/Update.swift, Updater.publicKey: the same key signs the
  /// updates it installs itself).
  static let afterglowPublicKey = "g+uEypoLKXNDWPkPU2MCXSPiDhfESRIHzcbn70FzKnQ="

  /// Afterglow's ids: its own from 1.x (`app.afterglow`), and the one it had before (`local.afterglow`).
  static let afterglowBundleIds = ["app.afterglow", "local.afterglow"]

  static let afterglow = CatalogueEntry(
    id: "afterglow", bundleIds: afterglowBundleIds,
    feed: URL(string: "https://github.com/Keshav-Madhav/afterglow/releases/latest/download/update.json")!,
    signedAs: "afterglow-update-v1", publicKey: afterglowPublicKey)

  /// Lidfall's release key's public half (its Sources/Update.swift, Update.publicKey).
  static let lidfallPublicKey = "20VY56bm9n49YSbaFKLc+du4La+bx6LNLZM7OlDd8kI="

  /// Lidfall: the desktop follows a MacBook's lid. Its manifest asks for the lid sensor (`requires.hardware`), so a Mac
  /// without one never lists it (Addons.hardware).
  static let lidfall = CatalogueEntry(
    id: "lidfall", bundleIds: ["app.lidfall"],
    feed: URL(string: "https://github.com/Keshav-Madhav/lidfall/releases/latest/download/update.json")!,
    signedAs: "lidfall-update-v1", publicKey: lidfallPublicKey)

  /// Every add-on Tidewall knows. (A development build's --addon-test swaps in a pretend add-on, and only that one, so a
  /// test never talks to a real add-on on this Mac.)
  static var entries: [CatalogueEntry] {
    #if TIDEWALL_DEV
    if let test = AddonTest.entry { return [test] }
    #endif
    return [afterglow, lidfall]
  }

  static func entry(_ id: String) -> CatalogueEntry? { entries.first { $0.id == id } }

  /// Where an entry's downloads come from, as people know it ("GitHub").
  static func source(_ e: CatalogueEntry) -> String {
    let host = e.feed.host ?? ""
    return host.hasSuffix("github.com") ? "GitHub" : host.isEmpty ? "the web" : host
  }

  /// The catalogue's copy of a manifest (read once).
  static func manifest(_ id: String) -> [String: Any] {
    if let m = manifests[id] { return m }
    var url = themesRoot.appendingPathComponent("ui/addons/\(id)/TidewallAddon.json")
    #if TIDEWALL_DEV
    if let path = AddonTest.manifestPath, id == AddonTest.id { url = URL(fileURLWithPath: path) }
    #endif
    let m = readManifest(url) ?? ["id": id, "name": id.capitalized]
    manifests[id] = m
    return m
  }
  private static var manifests: [String: [String: Any]] = [:]

  /// A manifest file, if it's one: a JSON object whose id is a plain word.
  static func readManifest(_ url: URL) -> [String: Any]? {
    guard let data = try? Data(contentsOf: url), data.count < 512 * 1024,
          let m = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let id = m["id"] as? String, !id.isEmpty, id.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "-" }) else { return nil }
    return m
  }
}

#if TIDEWALL_DEV
/// --addon-test MANIFEST (development builds): the catalogue is one pretend add-on, "testaddon" (bundle id
/// app.tidewall.testaddon, or TIDEWALL_ADDON_BUNDLE: each test run its own), described by MANIFEST, so tools/addon-test.sh can run the whole contract (start, hello,
/// state, set, action, Get, uninstall) without the real Afterglow hearing a word. Its feed and key come from
/// TIDEWALL_ADDON_FEED and TIDEWALL_ADDON_TESTKEY, and Get installs into TIDEWALL_ADDON_DEST, never Applications.
enum AddonTest {
  static let id = "testaddon"
  static let manifestPath = argValue("--addon-test")
  static var on: Bool { manifestPath != nil }
  static let env = ProcessInfo.processInfo.environment

  static let entry: CatalogueEntry? = manifestPath.map { _ in
    CatalogueEntry(id: id, bundleIds: [env["TIDEWALL_ADDON_BUNDLE"] ?? "app.tidewall.testaddon"],
                   feed: URL(string: env["TIDEWALL_ADDON_FEED"] ?? "http://127.0.0.1:1/none.json")!,
                   signedAs: "testaddon-update-v1", publicKey: env["TIDEWALL_ADDON_TESTKEY"] ?? "")
  }

  /// Where Get installs in a test (never Applications).
  static var destination: URL? { env["TIDEWALL_ADDON_DEST"].map { URL(fileURLWithPath: $0) } }
  /// Uninstall asks first; a test answers yes.
  static var confirmed: Bool { env["TIDEWALL_ADDON_CONFIRM"] == "yes" }
}
#endif
