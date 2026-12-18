# Tidewall add-ons

An add-on is a separate macOS app that also works as part of Tidewall. It runs on its own, with its own menu-bar icon,
settings and updates. When Tidewall is installed too, Tidewall finds it, starts it, shows its settings on the add-on's
own page in Tidewall's Settings window, and (if you like) folds its menu-bar controls into Tidewall's menu. Afterglow is
the first add-on. Tidewall never needs code written for a particular add-on: everything it shows comes from the
add-on's manifest, its catalogue entry and the messages below.

The add-on page and every Tidewall feature for add-ons are Mac only.

## 1. The catalogue (Tidewall)

Tidewall ships a catalogue of the add-ons it knows (`Sources/Addons/Catalogue.swift`), so it can offer one that isn't
installed yet. Each entry:

| Field | Afterglow's | |
|---|---|---|
| `id` | `afterglow` | the manifest's `id`, and the `id` in every message |
| `bundleIds` | `["app.afterglow", "local.afterglow"]` | the current id first; older ones are still recognised |
| `feed` | `https://github.com/Keshav-Madhav/afterglow/releases/latest/download/update.json` | its signed release feed (§5, Get) |
| `signedAs` | `afterglow-update-v1` | the first line of the message its feed's signature covers: the feed's format |
| `publicKey` | `g+uEypoLKXNDWPkPU2MCXSPiDhfESRIHzcbn70FzKnQ=` | the Ed25519 key (base64) its feed is signed with |
| manifest | `themes/ui/addons/afterglow.json` | a copy of its manifest, as of when this Tidewall was built |

The feed format (`signedAs`) and key are part of each add-on's entry: every add-on signs its releases its own way, with
its own key, and Tidewall checks exactly that. Once an add-on is installed, Tidewall reads the manifest from the app
itself (§2) and ignores the catalogue's copy.

## 2. The manifest (add-on)

`Contents/Resources/TidewallAddon.json` in the add-on's bundle. Its format is documented at the add-ons block of
`themes/ui/index.html` (search "The manifest is a JSON file"): `id`, `name`, `tagline`, `bundleId`, `requires`,
`homepage`, `size`, `license`, `tint`, `features`, `power`, `menu`, `sections` of items (`toggle`, `choice`, `slider`,
`color`, `displays`) with `dependsOn`. Item keys are the add-on's own settings keys.

- `power` is its own on/off: the first row of its card, and the switch in its header in Tidewall's menu.
- `menu` names the controls Tidewall's menu shows for it. Only toggles (checkmarks) and choices (submenus, the current
  option beside the name) can be there; anything else in the list is left out. Tidewall's menu puts labels in title case.
- A `displays` value is a list of display UUID strings (`CGDisplayCreateUUIDFromDisplayID`, `CFUUIDCreateString`), the
  displays it's switched **off** on: never display ids (they change when a display is plugged in again).

## 3. Messages

Distributed notifications (`DistributedNotificationCenter`), posted with `deliverImmediately: true` and observed with
`suspensionBehavior: .deliverImmediately` on both sides (AppKit holds notices back from an inactive app, and both apps
are almost always inactive). `userInfo` holds property-list values only.

| Name | From | userInfo |
|---|---|---|
| `app.tidewall.addon.hello` | Tidewall | `{ "pid": Int, "menuBar": { "<id>": "tidewall" \| "both" } }` |
| `app.tidewall.addon.set` | Tidewall | `{ "id": String, "key": String, "value": Any }` |
| `app.tidewall.addon.action` | Tidewall | `{ "id": String, "action": String, "anchor"?: [x, y, w, h] }` |
| `app.tidewall.addon.state` | add-on | `{ "id": String, "pid": Int, "version": String, "values": { key: value }, "menuHidden": Bool }` |
| `app.tidewall.show` | add-on | `{ "page": "addons", "id"?: String }` |

- **hello**: Tidewall posts it at launch, when its add-on settings change, every 60 s while it runs, when it sees an
  add-on's process start, and at once in answer to the first state from an add-on process it hasn't heard from (a new
  launch: it may have started listening after the hello it was sent, and would keep its icon for up to 60 s). Every
  running add-on answers with its **state**. `pid` is Tidewall's process; `menuBar` names every add-on in Tidewall's
  catalogue, installed or not, with what the menu bar shows for it. An add-on not named in `menuBar` keeps its icon and
  doesn't follow that Tidewall (Afterglow ignores such a hello), so a test copy of Tidewall whose catalogue doesn't name
  it never governs it.
- **set**: change one of the add-on's settings. Tidewall only passes on keys the add-on's manifest names, with values of
  the item's kind (a toggle's Bool, one of a choice's option values, a slider's number clamped to its range, a colour's
  `"#rrggbb"`, a displays list of strings). The add-on is still the **only writer** of its own settings: it validates
  the value (clamps ranges, ignores unknown keys and wrong types), applies it live, saves it, and posts its **state**.
  Tidewall's own settings for it (Start with Tidewall, Menu bar) never go out as a set.
- **action**: `open` (show its own panel or window; with `anchor`, the screen rect of Tidewall's menu-bar button in
  AppKit screen coordinates, it drops down from there, as if from its own icon: how its panel is reached in "Tidewall
  only" mode, so nothing it shows, like what's playing, ever has to cross to Tidewall), `checkUpdate`, `quit`.
  (`get`, `start` and `uninstall` are Tidewall's own work: §5.)
- **state**: posted by the add-on at launch, after every settings change (from any source: its own panel included),
  and in answer to hello. `values` holds every key its manifest names. Wire formats: colours are `"#rrggbb"` sRGB
  strings; a `displays` value is the list of display UUID strings it's switched **off** on. Tidewall takes a state only
  from a running process whose bundle id is one of the entry's `bundleIds`.
- **show** (`app.tidewall.show`): an add-on's own "Open in Tidewall". `page: "addons"` with its `id` opens Tidewall's
  Settings window on that add-on's page; without an id, on the catalogue. (Posted with no userInfo, as a second copy of
  Tidewall does, it just brings the window up.)
- Nothing here ever carries what's playing or any other personal data: these notices can be read by any app on the Mac.

## 4. The menu bar

`menuBar` (Tidewall's setting, per add-on; default `"tidewall"`):

- `"tidewall"`: while Tidewall runs, the add-on hides its own menu-bar icon (`menuHidden: true` in its state), and
  Tidewall's menu has the add-on's section: a header with its name and an on/off switch (its `power` key), the controls
  its manifest's `menu` names (toggles as checkmarks, choices as submenus), "<Name>…" (sends `open` with the anchor:
  Tidewall never shows what's playing), and "<Name> Settings…", which opens Tidewall's Settings window on the add-on's
  page.
- `"both"`: each app keeps its own icon; Tidewall's menu has only a small submenu for it (Open, Settings…).
- An add-on that's installed but stopped, or running but not answering (a version from before this contract), gets the
  small submenu too (Start or Open, Settings…). Nothing installed: one quiet "Add-ons…" item.

The add-on watches Tidewall's `pid` (a kernel process source: macOS posts no "terminated" notice for menu-bar apps) and
shows its icon again the moment Tidewall quits or crashes, and after 150 s without a hello. A standalone add-on (no
Tidewall) behaves exactly as if this document didn't exist.

## 5. Tidewall's side

`Sources/Addons/`: `Catalogue` (§1), `Addons` (finding, messages, start), `Install` (Get, uninstall).

- **Find**: each entry's bundle ids through Launch Services (the copy that's running; else one in /Applications or
  ~/Applications; else the newest version; never one in the Trash; Launch Services doesn't list apps in temporary
  folders). Running: `NSRunningApplication`, then that process by its pid, with a kernel exit watch. Checked again
  every minute, and whenever any app starts or quits.
- **Start with Tidewall** (per add-on, default on): Tidewall opens the add-on at launch if it isn't running (through
  Launch Services, not brought forward). Tidewall is the one login item; the add-on's own start-at-login is for when
  it's used alone.
- **Get**: fetch the entry's `feed`, an `update.json` with `version`, `url`, `sha256`, `size`, `signature`,
  `minimumSystemVersion` and `notes`. Nothing in it is used until its `signature` (base64 Ed25519, with the entry's
  `publicKey`) verifies over the UTF-8 message
  `"<signedAs>\n<version>\n<sha256, lower-case hex>\n<size>\n<minimumSystemVersion>\n<SHA-256 of notes, lower-case hex>"`
  (Afterglow's: `afterglow-update-v1\n…`, the message its own updater checks; `tools/update-sign.swift sign-addon`
  makes one). A `signedAs` beginning `tidewall-update` is refused: a Tidewall release can never pass for an add-on.
  Then: this Mac meets `minimumSystemVersion`; the zip (https only) has that size and SHA-256; it holds exactly one app
  at its top level, with one of the entry's bundle ids and the feed's version; its code signature verifies
  (`codesign --verify --deep --strict`). It goes into /Applications (~/Applications when that isn't writable) and opens.
- **Uninstall**: after a confirmation, quit it (`quit`, then the usual Apple event if it doesn't hear) and move the app
  to the Trash (its settings stay, so a reinstall finds them).
- **Updates**: each add-on updates itself (its own signed feed). Tidewall shows its version and can ask it to check.
- **The Settings window** (`themes/ui/index.html`): each installed add-on has a sidebar entry (its icon, a status dot)
  under a quiet divider, then Add-ons, the catalogue (a tile each: installed, its page; available, Get; can't run here,
  why). An add-on's page (`show` with page `addon:<id>`) is its card (on/off, Start with Tidewall, Menu bar, Open, Check
  for updates, Uninstall) and all its settings; not installed, what it does and Get.
- **Tests**: `tools/addon-test.sh` runs this whole contract against a pretend add-on (`tools/addon-test/`), never a real
  one: a development Tidewall with `--addon-test` has only that add-on in its catalogue. `./tidewall --menu-shot PNG
  [--menu-mode tidewall|both|stopped|none] [--menu-sub TITLE] [--menu-notices] [--appearance dark]` pictures the
  menu-bar menu with a pretend Afterglow.

## 6. The add-on's side, in short

Ship the manifest; answer hello with state; apply set; do the actions; hide the icon while governed and come back if
Tidewall goes; post state on every change; sign releases in the format its catalogue entry says. Keep working exactly
as before when Tidewall isn't there.
