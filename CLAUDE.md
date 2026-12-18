# Tidewall — notes for AI coding assistants

Tidewall is a live wallpaper for macOS and Windows that reshapes itself around the user's windows. Read `README.md` for what it is
and `CONTRIBUTING.md` for the theme contract (messages, required globals) before changing anything.

## Layout

```
Sources/                the native host (AppKit + WebKit, no dependencies), one folder per concern (below)
themes/*.html           one page per theme (HTML + canvas 2D / WebGL2), served over the tidewall:// scheme
site/                   the website (Ink Map running live behind it); tools/build-site.sh → build/site, published
                        to GitHub Pages by .github/workflows/site.yml
themes/host/*.js        injected into every page: frame pacing, GPU-context recovery (early.js), the morph hook (late.js)
themes/<theme>/         that theme's assets (textures, models, data)
themes/ui/index.html    the app window (themes gallery + live preview, displays, settings, about)
themes/ui/thumbs/       gallery thumbnails (tools/thumbs.sh regenerates them)
themes/variants.json    per-theme variants (Wind Map region, Lava Lamp colours, Wind Tunnel model)
assets/                 app icon (Tidewall.icns, icon-1024.png)
tools/                  dev tools: thumbs, page syntax check, memory and GPU measurement
build.sh                → build/Tidewall.app (universal; ad-hoc, or the Tidewall certificate when TIDEWALL_SIGN_ID is set)
windows/                the Windows host (C# .NET 10, WinForms + WebView2): see "Windows" below
```

Inside `Sources/`:

```
main.swift              start-up only: argument overrides, migration, logging, single instance, run
App/                    `App`: lifecycle (idle rest, release to still pictures, covered screens; Afterglow's cover
                        counts as covering: App+Afterglow)
Config/                 `Cfg` (settings, user defaults, the time-zone site), `TestIsolation`, launch arguments
Pages/                  `SchemeHandler` (serves `themes/`), `HostScript` (loads themes/host/*.js into every page)
Walls/                  `Wallpaper` (one desktop-level window + web view per screen; all share one web process via
                        `_setRelatedWebView:`), display frames and pretend displays
Desktop/                `Tracker` (polls `CGWindowListCopyWindowInfo`), desktop icons
UI/                     `AppWindow` (the app window and its JS bridge, `TitlebarDrag`), the menus (`StatusMenu`: the
                        menu-bar menu, add-on sections included)
Addons/                 add-ons (docs/ADDONS.md): `Catalogue` (the add-ons Tidewall knows), `Addons` (finding them, the
                        messages, Start with Tidewall), `Install` (Get from a signed feed, uninstall)
Update/                 `Updater` (signed feed, patches, the swap helper), `Mover` (offers to move into Applications)
Support/                `Usage` (CPU/GPU/memory meter), problem reports, small extensions
System/                 `LoginItem` (a LaunchAgent)
Dev/                    `Bench` and `Choreo`: the test harness behind --bench
```

## Commands

```sh
tools/dev-build.sh      # dev build → ./tidewall (must have no warnings)
./tidewall --ui-only --themes "$PWD/themes" [--appearance light] [--select railway] [--page settings]   # just the app window
./tidewall --bench --themes "$PWD/themes" --theme railway --layout cascade --secs 14 --snapshot out.png  # render one theme
./build.sh                                  # the app
tools/check-pages.sh                        # syntax-check every page's scripts (CI runs this and build.sh)
tools/smooth.sh [--update] [wall …]         # smoothness through a window move + settle vs tools/smooth-baseline.json
tools/regress.sh [--quick] [--update-visuals]   # the regression suite (release.sh runs it): every wall solo and on 3
                                            # pretend displays, picture checks + a contact sheet, Settings stress
tools/update-test.sh [--quick]              # self-update end to end, isolated: full, patch, admin path (no password),
                                            # tampered and unsigned releases refused, rollback (release.sh runs --quick)
./tidewall --print-report                   # what About ▸ Report a Problem sends (scrubbed log tail included)
./tidewall --bench --behind …               # test windows one level below the desktop (behind your wallpaper) and the
                                            # app window never brought forward: tests run unseen while you work
tools/thumbs.sh <theme>                     # regenerate a gallery thumbnail
tools/mem.sh <theme> [--small]              # memory footprint of a theme's page
tools/bench.sh LABEL SECS -- --theme T --layout cascade [--sweep] [--profile]   # cost: CPU + GPU of the app AND the WebKit
                                            # processes that draw ("family"); TIDEWALL_ROOT=<checkout> measures another checkout
./tidewall --bench … --film DIR --film-start S --film-dur S --film-move dx,dy   # promo footage: timestamped 1920 px frames while a window glides
./tidewall --bench … --film DIR --choreo shot.json --timescale 0.4   # scripted desktop (keyframed windows, Stage Manager cards, cursor path)
                                                                       # in slow motion: the page's clocks run 0.4×, so frames play back smooth
./tidewall --ui-only --demo …               # the app window plays a scripted demo (a cursor drags the preview's window)
tools/addon-test.sh                         # the add-on contract end to end with a pretend add-on (never a real one)
./tidewall --menu-shot out.png [--menu-mode tidewall|both|stopped|none] [--menu-sub Wall] [--appearance dark]
                                            # the menu-bar menu (pretend Afterglow), popped up for a moment and pictured
```

There are no unit tests: `tools/regress.sh` is the safety net (JS errors, crashes, pages that never get ready, blank walls; `tools/visual-check.py` compares each wall with `tools/visual-baseline.json`, and after a deliberate visual change, `--update-visuals` once you have looked at the sheet). Beyond that, verify by looking: `--bench --snapshot` (and `--frames DIR --every S` for motion, `--hop S`
for a window moving) and read the image. `--bench` prints `window.__dbg()` every 3 s; themes put their state there.
Run benches one at a time; several at once skew each other. One bench run is noise (GPU % swings 2–4×): compare
before and after back to back, three times each, on mains power, and look at frames/s too (a wall drawing more frames
costs more). Shader early-outs (`continue` in a loop) can make Apple GPUs slower: measure them, don't assume. Quit any running Tidewall before running `./tidewall`
from source, or two wallpapers stack.

## Releasing (and how installed copies update)

1. Add a `## [X.Y.Z]` section to `CHANGELOG.md` (it becomes the release notes and the update's notes). Commit, push.
2. `tools/release.sh X.Y.Z`: checks main is clean and in sync, builds, writes `VERSION`, commits, tags `vX.Y.Z`, pushes.
3. `.github/workflows/release.yml` builds, zips, signs `update.json` with the `TIDEWALL_UPDATE_KEY` secret, verifies it
   against the app's public key, and publishes the release. Installed copies read
   `releases/latest/download/update.json` (launch + every 6 h), download, verify (size, SHA-256, Ed25519, bundle id,
   version, codesign), and swap themselves in while the screen is locked or on "Restart to Update".

- `VERSION` is the only place the version lives (build.sh reads it). `RELEASE=1 ./build.sh` makes a release build;
  a plain `./build.sh` is a development build (compiled with `-D TIDEWALL_DEV`): it never updates itself and is the only
  kind that honours the `TIDEWALL_UPDATE_*` test variables.
- The key lives in the `release` environment (v* tags only). The publish job runs no repo build scripts. The
  "Protect release tags" ruleset means a pushed `vX.Y.Z` tag can't be moved or deleted: a broken release is fixed
  with the next version, never by re-tagging.
- `Mover` (`Sources/Update/Mover.swift`): opened outside an Applications folder, the app offers once to move itself there
  (resolves App Translocation, never downgrades an installed copy). Release builds only; test it in a dev build with
  `TIDEWALL_UPDATE_MOVE_TEST=1 TIDEWALL_UPDATE_MOVE_DEST=/some/dir`.
- The app window's page fills the title-bar strip and WebKit ignores `-webkit-app-region`, so native `TitlebarDrag`
  strips (top 28 pt, sidebar top 52 pt) move the window. `./tidewall --ui-only --themes "$PWD/themes" --hittest` prints
  which view a click lands on across the top (the traffic lights must stay `_NSTheme…Widget`).
- WebGL themes can lose their GPU context when displays sleep/wake or reconnect; they'd then show only their CSS
  background. `themes/host/early.js` wraps `getContext` in every page: a lost context reports and reloads the page, and
  `checkGPUContexts()` re-checks after wake/unlock/display changes. Test with `--bench … --lose-gl-at 6`.
  (Bench switches for checks like this: `--paused`, `--testpause T`, `--reload-at T`, `--lose-gl-at T`,
  `--resize-at T` (the real display-change path) vs `--resize-raw-at T` (the old behaviour), `--cycle S` (every theme,
  S seconds each: a memory soak), `--fakedesk i --stacked`. Theme ids are the menu's, not file names: Beach is `beach`
  (flat.html). Paused pages are nudged to redraw after a resize: `Wallpaper.redrawIfPaused()`.)
- `log` is a shell function on the maintainer's Mac: read the system log with `/usr/bin/log show …`.
- `Updater.publicKeys` = [CI key, offline backup key]. CI verifies against the first. If you ever sign with the backup,
  change that `sed` in release.yml.
- **Never change `Updater.publicKey` or lose the private key**: every existing install would refuse later updates.
  The private key is the repo secret; keep an offline backup (`tools/update-sign.swift keygen` made it once).
- **Code signing**: releases are signed with a self-signed "Tidewall" certificate (SHA-1 1873ADED…5F7A,
  `assets/tidewall-signing-cert.pem`); the .p12 and its password are the `codesign` environment's `TIDEWALL_SIGN_P12`
  / `TIDEWALL_SIGN_PASS`, with a backup in the maintainer's Keychain ("Tidewall code-signing certificate …"). macOS
  keys Tidewall's permissions to this identity: **never ship a release signed with anything else** (CI checks), and
  changing certificates (or moving to an Apple Developer ID) costs every user one more permission prompt.
- **Quality never drops silently** (the user, 2026-11-20, after 1.1.0's pacer had made transitions jumpy and capped
  them at 60 Hz, and seven walls had been drawn at 1.5×): `tools/smooth.sh` (part of regress.sh) measures every wall's
  frame rate through a window move and its settle against `tools/smooth-baseline.json` and fails a wall that got less
  smooth or stays boosted at rest; regress.sh also fails any wall drawing below the screen's pixel scale (`dpr=` in the
  bench line). Only re-record references (`tools/smooth.sh --update`) after a deliberate, looked-at change, never to
  make a slower wall pass. Save power at rest (calm rates), never mid-transition: a wall that's still changing calls
  `window.__twSettle(150)` each frame until it has settled (full rate, and the check verifies it really got it;
  regress.sh fails if one of the transition walls loses the call). A new wall with a layout transition must do the
  same, and be added to that list in regress.sh. Auto's full rate (drags, settles: `__twBoost`/`__twSettle`) is the display's own
  maximum (`NSScreen.maximumFramesPerSecond`); the pointer over the wallpaper (`__twHover`) gets at most 60; at rest the
  wall's calm rate. Prefer making idle motion slow enough that each calm-rate step is ≤ ~1 retina px (an illusion
  of smoothness for free) over raising calm rates; CSS transitions to glide sprites cost more in WebKit (+5 points of
  CPU on Ink Map, measured) than they save. Measure on mains power with Low Power Mode off.
- **Update tests on your own Mac**: give every test app (clients AND the test release) the Info.plist key
  `TidewallIsolatedTest` = true. Development builds then keep to themselves: settings suite `tidewall.isolated-test`,
  log `Tidewall-isolated-test.log`, updater folder `~/Library/Caches/app.tidewall.isolated-test`, no login-item writes,
  no replacing or signalling the running Tidewall, windows below the desktop level. Without it a test copy (a higher
  version) quits your real Tidewall, takes its login item and writes into `app.tidewall`. Release builds ignore the key.
- `tools/update-test.sh` tests updates locally without publishing, all isolated: it builds 90.0.0 and 90.0.1, signs a
  feed with a throwaway key (`TIDEWALL_UPDATE_TESTKEY`), serves it with `python3 -m http.server`, and runs the old copy
  with `TIDEWALL_UPDATE_FEED=http://127.0.0.1:PORT/…json TIDEWALL_UPDATE_INSTALL_NOW=1`. `TIDEWALL_UPDATE_ADMIN_DRYRUN=1`
  walks an administrator's install without a password; Info.plist `TidewallTestNeverAlive` makes a release that never
  comes up (rollback). The swap is a detached helper (its own session and a clean environment). It renames the old app to `.tidewall-update/previous.app` beside it, opens the
  new one and waits up to 3 minutes for `~/Library/Caches/app.tidewall/update-alive`. If that doesn't arrive, it rolls back and
  writes `update-result`, which the next launch reads (`update.failed` in defaults).

## Windows

`windows/` is the Windows host; the walls are the same `themes/` pages (`windows/web/bridge.js` gives them WebKit's
message handlers on WebView2's channel). `src/`: `Program` (single instance; Velopack's install hooks first),
`TidewallApp` (walls per display, tray, idle/lock/covered rest, Explorer-restart recovery, second launch → Settings),
`DesktopLayer` (WorkerW before 24H2, a layered child of Progman from 24H2), `Wallpaper` (one WebView2 per display, one
shared browser environment), `WindowTracker` (WinEvent hooks, coalesced looks capped at the refresh rate),
`DeskIcons` (Explorer's icon list, read in its own memory), `SettingsWindow` (themes/ui with `platform: 'windows'` in
state: a taskbar instead of the menu bar, `.mac-only` rows hidden; `web/frame.js` makes the preview frame talk to the
page around it), `Updater` (Velopack from the GitHub releases, believing only a feed signed with the update key: release.yml signs
each `releases.<rid>.json` into `.sig` with `tools/update-sign.swift sign-feed`, `SignedSource` checks it and every
package against `FeedSignature.PublicKeys`, the Mac's keys, with `Ed25519`), `Display` (`--fakescreens N` splits the main display),
`Covered` (the Mac's covered-area check), `TestRun` (`--test DIR`: windows, a glide, pictures, frame times),
`Usage` (CPU/memory of Tidewall's processes, GPU from Windows' "GPU Engine" counters), `Power` (battery / Battery
saver → Settings ▸ On battery: pace 2 or paused), `Home` (where you are: the time zone's city from `zone.tab`, for
Celestial's sky and Wind Map's country), `World` (span worlds in points, so displays at different scales join up),
`DisplayNames` (monitors' own names), `ProblemReport` (the Mac's report: summary in the issue, scrubbed log on the
clipboard). As on the Mac: opened by hand (not `--background`) or first ever →
the window; away 90 s (paused, locked, asleep) or idle 10 min → every wall a still picture (`Wallpaper.FreezeAsync`),
covered 30 s → that wall; walls are replaced with a hand-over (`Replacing`: the new one starts beneath the old, which
goes when the new one is ready). The tray menu mirrors the Mac's menu-bar menu (`ShowMenuForTest`, `--menu-shot`).

- Build on the Mac: the .NET SDK (`~/.dotnet`; `dotnet publish windows/Tidewall.csproj -r win-arm64|win-x64`).
  `windows/pack.sh VERSION [rids]` makes `Tidewall-<rid>-Setup.exe` and the update packages with Velopack (`vpk`,
  cross-packing from macOS); `release.yml`'s `windows` job does the same for every tag and attaches them.
- `.github/workflows/windows.yml` runs every wall hands-off on Windows Server 2022 (pre-24H2 desktop) and 2025.
  Those runners have no GPU (WebGL on the CPU): frame rates there are a floor, not the real thing.
- Test flags: `--test DIR`, `--settings-shot`, `--fakescreens N`, `--cdp PORT` (drive the pages from outside),
  `TIDEWALL_UPDATE_SOURCE=<folder>` and `TIDEWALL_UPDATE_INSTALL_NOW=1` (updates from a local feed; it must be signed
  too: `TIDEWALL_UPDATE_TESTKEY=<public>` adds a throwaway key, for a local folder only).
- Gotchas: the app's data lives in `%LOCALAPPDATA%\TidewallData`, never `%LOCALAPPDATA%\Tidewall` (the install folder:
  a folder there reads as installed, and uninstalling clears it). Explorer restarting destroys the desktop window the
  walls live in (rebuild on `TaskbarCreated`). Explorer's own windows other than folders (`CabinetWClass`) are shell
  furniture, not app windows. A test machine with no input idles the walls after 3 minutes (synthetic cursor moves
  aren't input). Windows' Widgets and Search run WebView2 too: count Tidewall's processes by `TidewallData`. On a
  software renderer a busy start can lose a WebGL context once (the page reloads itself).
- The app is built with `InvariantGlobalization` (no culture can leak "1,5" into the JSON the walls parse), so .NET
  can't convert time zones or countries: `windows/zone.tab`, `windowsZones.tsv` and `countries.tsv` (tzdb and
  Unicode CLDR tables, embedded) do it. Explorer raises no event when a desktop icon moves; the end of a drag on its
  icon list does (`EVENT_SYSTEM_CAPTUREEND`), and the icons are read again 0.35 s later.
- Testing in the VM: Playwright attached over `--cdp` forces the pages' colour scheme to light; picture dark mode
  without it. Never run anything else in the VM while a suite runs (it stops Tidewall under the suite).

## Rules the project lives by

- **Cost first.** It runs all day. A theme draws its scene once and redraws only when windows change; moving things
  are small compositor-moved canvases; everything stops on `pause` and when nothing moves. Measure before and after
  (`--profile`, `tools/mem.sh`). Never trade away resolution or render quality to save cost; find the waste instead.
- **Everything moves smoothly.** Nothing pops, blinks or teleports when windows change: things ease, grow, slide or
  cross-fade (one 0.3–0.4 s blend beats many small steps).
- **Permissions: only two, both explained.** Window info comes only from `CGWindowListCopyWindowInfo`. Location
  (since 1.5.1, `Locator.swift` / `windows/src/Locator.cs`) is asked once, is optional, is rounded to 0.1° and kept in
  Tidewall's own settings; without it the time zone's city (`/usr/share/zoneinfo/zone.tab`) stands in. Finder
  automation only when desktop icons are turned on. Don't add anything else that needs a permission prompt.
- **Privacy.** Network use is the GitHub update check, Wind Map (Open-Meteo, public weather) and, on the Mac, Apple's
  geocoder for the town name (CLGeocoder). Problem reports scrub the location. Don't add telemetry or other calls.
- **Licences.** Every third-party asset must be redistributable under GPL-3.0-compatible terms and credited in
  `THIRD_PARTY_NOTICES.md`.

## Gotchas (each one cost real time)

- On WKWebView a canvas 2D frame's cost is often the **raster flush**, not the JS: hundreds of scaled `drawImage`
  calls (high-quality downscaling) took 70 ms where the JS took 5. Time it with a readback (`getImageData(0,0,1,1)`)
  after drawing; pre-scale sprites once to their on-screen size.
- `file://` pages get an opaque origin (tainted canvases); that's why pages are served over `tidewall://`. Fetch
  responses over the custom scheme have no HTTP status (`r.ok` is false): check the body instead.
- A theme page must define `FB`, `commit`, `refresh`, `P`, `fieldMs` and `cv`, or the host's probe throws an opaque
  "Script error".
- `requestAnimationFrame` stops when a window is offscreen or occluded; benches turn occlusion detection off.
- Slow-changing GPU fields need half-float textures; 8-bit rounds tiny per-frame steps away.
- Editing code with scripts: a `//` comment inserted mid-line silently swallows the rest of that line (shaders too).
- Every bench reads 30 fps on battery: that's macOS Low Power Mode (`pmset -g`), not a regression.
- Open-Meteo: ~10k calls/day and 600 locations/minute; URLs over ~8 KB get 414. Don't test many Wind Map regions back
  to back.
- Stage Manager shrinks a window that isn't frontmost into its strip; screenshots of it then come out tiny.
- `WKProcessPool` no longer does anything (macOS 12+); process sharing is `_setRelatedWebView:`.
- The app window's messages are only accepted from its main frame (`frameInfo.isMainFrame`): theme pages in the
  preview frame can see `webkit.messageHandlers` too.
