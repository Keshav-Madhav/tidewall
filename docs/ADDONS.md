# Tidewall add-ons

An add-on is a separate macOS app that also works as part of Tidewall. It runs on its own, with its own menu-bar icon,
settings and updates. When Tidewall is installed too, Tidewall finds it, starts it, shows its settings on the add-on's
own page in Tidewall's Settings window (with a live picture it draws itself, if it likes), and (if you like) folds its menu-bar controls into Tidewall's menu. Afterglow is
the first add-on; Lidfall (the desktop follows a MacBook's lid) the second. Tidewall never needs code written for a particular add-on: everything it shows comes from the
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
| copies | `themes/ui/addons/afterglow/` | its `TidewallAddon.json`, its `preview` image and its `icon`, laid out as in its bundle's Resources, as of when this Tidewall was built: what the page shows before it's installed |

Lidfall's entry: `id` `lidfall`, `bundleIds` `["app.lidfall"]`, `feed`
`https://github.com/Keshav-Madhav/lidfall/releases/latest/download/update.json`, `signedAs` `lidfall-update-v1`,
`publicKey` `20VY56bm9n49YSbaFKLc+du4La+bx6LNLZM7OlDd8kI=`, copies in `themes/ui/addons/lidfall/`.

The catalogue's copy of a manifest is the add-on's own, plus what only the catalogue needs: `disclosure` and `icon`
(§2). Refresh it whenever the add-on releases a new manifest or look (copy the manifest, keep those two keys, copy its
preview and icon).

The feed format (`signedAs`) and key are part of each add-on's entry: every add-on signs its releases its own way, with
its own key, and Tidewall checks exactly that. Once an add-on is installed, Tidewall reads the manifest from the app
itself (§2) and ignores the catalogue's copy.

## 2. The manifest (add-on)

`Contents/Resources/TidewallAddon.json` in the add-on's bundle. Its format is documented at the add-ons block of
`themes/ui/index.html` (search "The manifest is a JSON file"): `id`, `name`, `tagline`, `bundleId`, `requires`,
`homepage`, `size`, `license`, `tint`, `features`, `power`, `menu`, `actions`, `sections` of items (`toggle`, `choice`,
`slider`, `color`, `displays`) with `dependsOn`. Item keys are the add-on's own settings keys.

- `power` is its own on/off: the switch in its card's title row (as on System Settings' Bluetooth page), and in its
  header in Tidewall's menu.
- `requires`: `macOS` (the oldest it runs on), `arch` (`["arm64"]`, `["x86_64"]`; left out: any) and `hardware`
  (optional): what the Mac must have, from a list Tidewall knows. Today one word, `"lidAngle"`: a MacBook's lid angle
  sensor, found by an IORegistry match on HID usage page 0x20, usage 0x8A (nothing is opened). A Mac without the
  hardware never lists the add-on at all (`Addons.hardware`, the page's `adFits`): not in the catalogue, not in the
  menu, not offered for Get. A Mac that's too old, or the wrong processor, still lists it, saying what it needs.
- `preview` (optional): an image file's name (`Preview.jpg`), in its Resources beside the manifest: the picture on its
  page before it's installed (a quiet placeholder while there's none). `icon` (optional): an image file's name
  (`Icon.png`, 256 px, drawn as a macOS app icon), beside it too: its icon before it's installed (installed, the app's
  own icon is shown; with neither, a placeholder in its `tint`). Afterglow's own manifest has no `icon`: the
  catalogue's copy adds it. `disclosure` (optional): one sentence said next to Get, after Tidewall's own ("Downloads
  from GitHub, checks its signature, puts it in Applications and opens it."): what it will ask for and what it looks up
  (Afterglow: your Mac's sound, Apple and lrclib.net).
- A choice's `options` are plain values, or `{ "value", "label" }` pairs when what's stored isn't what's shown (Afterglow's
  Light: "Music" reads "Beat"), optionally with a `help` line saying what that option does (shown beside a live preview
  whose caption is that choice, §7). Slider words (`midText`, `less`, `more`) standing alone are shown capitalised.
- `menu` names the controls Tidewall's menu shows for it. Only toggles (checkmarks) and choices (submenus, the current
  option beside the name) can be there; anything else in the list is left out. Tidewall's menu puts labels in title case.
- `actions` (optional): what else the add-on does when asked, `[{ "action": "fullscreen", "label": "Full Screen",
  "help": "…" }]` (Afterglow's). Each is an item in its section of Tidewall's menu, after Open (in "Tidewall only" and
  "Both icons" alike; labels in title case), and a button beside Open on its page (`help` is its tooltip); choosing one
  sends the action (§3). `action` is a plain word (letters, digits, `-`) and can't be one of the contract's own (`open`,
  `checkUpdate`, `quit`) or Tidewall's (`get`, `start`, `uninstall`, `homepage`); at most four are shown, and a repeated
  or malformed one is left out. Tidewall sends no action a manifest doesn't name.
- `livePreview` (optional): `{ "width": 520, "height": 392, "label": "…", "hint": "…", "caption": "effect",
  "controls": ["strength", …] }`, a live, interactive picture the add-on draws itself, shown under its card while it
  runs (§7). Points, from 160 by 120 up to 720 by 540; `label` is what VoiceOver says for it, `hint` (optional) how to
  use it, shown beside it; `caption` (optional) the key of the setting it shows, as its control beside it (a choice's
  menu: Lidfall's Effect), with the chosen option's `help` when a choice's option is `{ "value", "label", "help" }`;
  `controls` (optional) up to four more keys (sliders or toggles) as compact controls beside it (Lidfall's Strength,
  Blur and Shadow). Those settings aren't listed again in its settings below. The add-on's `actions` sit beside it
  too, with their `help`, rather than in its card's row of buttons.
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
| `app.tidewall.addon.request` | add-on | `{ "id": String, "request": "openPanel" }` |
| `app.tidewall.show` | add-on | `{ "page": "addons", "id"?: String }` |
| `app.tidewall.addon.preview` | Tidewall | `{ "id": String, "socket": String }` or `{ "id": String, "stop": true }` (§7) |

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
  only" mode, so nothing it shows, like what's playing, ever has to cross to Tidewall), `checkUpdate`, `quit`, and
  any its manifest's `actions` names (Afterglow's `fullscreen`: Full Screen on the display with the pointer, or closes
  it). (`get`, `start` and `uninstall` are Tidewall's own work: §5.)
  - **Keyboard focus.** From macOS 14 an app can make itself active only when the active app yields to it (cooperative
    activation): an add-on's `NSApp.activate()` in answer to an action is otherwise refused, and the keys typed next
    (Full Screen's Space, Esc and arrows) go on to whatever had them. So before posting any action but `quit`, Tidewall
    calls `NSApp.yieldActivation(to:)` with the add-on's running process (`NSRunningApplication`). That activates
    nothing by itself: an add-on that wants the keyboard then calls `NSApp.activate()` (Afterglow's Full Screen does;
    its panel is a non-activating panel, which takes the keyboard without it, so the yield is harmless there).
- **state**: posted by the add-on at launch, after every settings change (from any source: its own panel included),
  and in answer to hello. `values` holds every key its manifest names. Wire formats: colours are `"#rrggbb"` sRGB
  strings; a `displays` value is the list of display UUID strings it's switched **off** on. Tidewall takes a state only
  from a running process whose bundle id is one of the entry's `bundleIds`.
- **request** `openPanel`: the add-on was opened again (Finder, Spotlight) while its icon is hidden. Tidewall answers
  with `open`, with its menu-bar button's rect as `anchor`, exactly as its menu's "Open <Name>" does. Honoured only for a
  catalogue add-on that's running.
- **show** (`app.tidewall.show`): an add-on's own "Open in Tidewall". `page: "addons"` with its `id` opens Tidewall's
  Settings window on that add-on's page; without an id, on the catalogue. (Posted with no userInfo, as a second copy of
  Tidewall does, it just brings the window up.)
- Nothing here ever carries what's playing or any other personal data: these notices can be read by any app on the Mac.

## 4. The menu bar

`menuBar` (Tidewall's setting, per add-on; default `"tidewall"`):

- `"tidewall"`: while Tidewall runs, the add-on hides its own menu-bar icon (`menuHidden: true` in its state), and
  Tidewall's menu has the add-on's section: a header row with its name and an on/off switch (its `power` key; the whole
  row, and Return, flip it), the controls its manifest's `menu` names (toggles as checkmarks, choices as submenus with
  the current option's label as their subtitle), "Open <Name>" (sends `open` with the
  anchor: Tidewall never shows what's playing), an item per manifest action ("Full Screen"), "<Name> Settings…"
  (Tidewall's Settings window on the add-on's page), and "Show <Name> Icon in Menu Bar", the way back to its own icon (it
  sets `"both"`).
- `"both"`: each app keeps its own icon; Tidewall's menu has "Open <Name>", its actions ("Full Screen"), "<Name>
  Settings…" and "Show <Name> Icon in Menu Bar" (ticked: unticking hides it again), inline.
- An add-on that's installed but stopped ("Start <Name>", with a "Not running" badge), or running but not answering (a
  version from before this contract: "Open <Name>" opens the app again), has those two items inline. Nothing
  installed: one quiet "Add-ons…" item.

The add-on watches Tidewall's `pid` (a kernel process source: macOS posts no "terminated" notice for menu-bar apps) and
shows its icon again the moment Tidewall quits or crashes, and after 150 s without a hello. A standalone add-on (no
Tidewall) behaves exactly as if this document didn't exist.

## 5. Tidewall's side

`Sources/Addons/`: `Catalogue` (§1), `Addons` (finding, messages, start), `Install` (Get, uninstall).

- **Find**: each entry's bundle ids through Launch Services (the copy that's running; else one in /Applications or
  ~/Applications; else the newest version; never one in the Trash; Launch Services doesn't list apps in temporary
  folders). Running: `NSRunningApplication`, then that process by its pid, with a kernel exit watch. Checked again
  every minute, and whenever any app starts or quits.
- **Updated in place**: an add-on updates itself (§5, Updates) by renaming the new copy into the old one's path and
  opening it, so neither the path nor a new process says it's new. Tidewall reads the bundle again (its version and
  manifest: new `menu` controls, `actions`, settings) whenever it adopts a process, whenever a state says a version it
  hasn't read from the bundle, and every minute, whenever the bundle's stamp changed (the version it says, and the file
  number, size and date of the bundle folder, its Info.plist and its manifest). So an update's new menu items show at
  once. tools/addon-test.sh §4 does exactly this with the pretend add-on.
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
  Get starts on the add-on's page (a catalogue tile's "Get…" opens it), where what Get does and the add-on's
  `disclosure` are said next to the button. A failure is said in plain words, with what to do next, and Get becomes
  Try Again.
- **Uninstall**: after a confirmation (Cancel is the default), quit it (`quit`, then the usual Apple event if it doesn't hear) and move the app
  to the Trash (its settings stay, so a reinstall finds them).
- **Updates**: each add-on updates itself (its own signed feed). Tidewall shows its version and can ask it to check.
- **Actions**: `Addons.action` sends `open`, `checkUpdate`, `quit` and the actions the add-on's manifest names (the
  menu's items and the page's buttons for them), nothing else, and only while it runs. Before every one but `quit` it
  yields activation to the add-on's process (`NSApp.yieldActivation(to:)`, §3, Keyboard focus), so what the add-on
  brings forward gets the keyboard.
- **The Settings window** (`themes/ui/index.html`): under a quiet divider, Add-ons (the catalogue: a tile each;
  installed, its page; available, Get…, then Get's progress or Try Again; can't run here, what it needs) and below it an
  entry per installed add-on (its icon; a hollow grey ring while it isn't running). Status words: Running / Not
  running for the app; On / Off only for its power switch. Row labels are the manifest's own; a group whose first row
  is called what the group is doesn't print its title again. An add-on's page (`show` with page `addon:<id>`) is its card
  (its on/off in the title row, Start with Tidewall, Menu bar, Open and its actions, Check for updates, Uninstall) and
  all its settings; not installed, its icon (the catalogue's), what it does, its preview, what Get does, and Get. An
  older version that doesn't answer: Check for updates opens its download page, and the Menu bar choice waits for an
  update. An app icon is drawn bare (it has its own shape and margin), never framed in the placeholder's tile.
- **Tests**: `tools/addon-test.sh` runs this whole contract against a pretend add-on (`tools/addon-test/`), never a real
  one: a development Tidewall with `--addon-test` has only that add-on in its catalogue (its manifest has an action,
  and a built-in, a repeated and a malformed one that must not show). `./tidewall --menu-shot PNG [--menu-mode
  tidewall|both|stopped|none] [--menu-sub TITLE] [--menu-notices] [--appearance dark]` pictures the menu-bar menu with
  a pretend Afterglow (the catalogue's: its actions included). `./tidewall --print-addons [--pretend-hardware none]`
  prints the hardware this Mac has and which catalogue add-ons it lists (none: as a Mac without a lid sensor sees it).

## 6. The add-on's side, in short

Ship the manifest; answer hello with state; apply set; do the actions; hide the icon while governed and come back if
Tidewall goes; post state on every change; sign releases in the format its catalogue entry says; with `livePreview`,
draw its frames when asked (§7). Keep working exactly as before when Tidewall isn't there.

## 7. Live preview (optional)

An add-on whose manifest has `livePreview` gets a live picture on its card in Tidewall's Settings, drawn by the add-on
itself: whatever its own window shows (Lidfall: its 3D MacBook closing its lid with the chosen effect on its screen, which
you can drag and turn). Tidewall draws nothing of it and knows nothing about it.

- **The slot.** On the add-on's page, while it runs and answers, the page leaves an empty slot of that size under its
  card, with a panel beside it holding its caption, controls, hint and actions (`themes/ui/index.html`, `adHero`), and tells the host where it is
  and how much of the page round it can be seen, whenever that changes (`addonLive`). The add-on draws the whole
  rectangle, its own background included (pixels it leaves clear show the page). The host (`Sources/Addons/AddonLive.swift`) keeps a native view
  over the slot, cut to the visible page, and shows the add-on's frames in it.
- **Starting.** Tidewall makes a Unix stream socket in a folder only this user can open, and POSIX shared memory for the
  frames, and posts `app.tidewall.addon.preview` `{ id, socket }`. The add-on connects (Tidewall takes only a process of
  the same user) and the socket then carries a line of JSON each way per message:

  | From | Message |
  |---|---|
  | Tidewall | `{ "t": "start", "width", "height", "scale", "dark", "shm", "stride", "slots" }`, once, as the add-on connects |
  | Tidewall | `{ "t": "visible", "on": Bool }`: draw only while true (the slot scrolled out of sight, the window covered or minimised: false) |
  | Tidewall | `{ "t": "dark", "on": Bool }`: the page's appearance changed |
  | Tidewall | `{ "t": "pointer", "kind": "down" \| "drag" \| "up" \| "move" \| "exit", "x", "y", "clicks" }`: points from the slot's top left |
  | Tidewall | `{ "t": "magnify", "by": Number }`: a pinch |
  | Tidewall | `{ "t": "released", "slot": Int }`: done with that frame |
  | add-on | `{ "t": "hello", "version": String }` |
  | add-on | `{ "t": "mapped" }`: it has the memory (Tidewall then unlinks its name) |
  | add-on | `{ "t": "frame", "slot": Int }`: a new frame is in that slot |
  | add-on | `{ "t": "cursor", "name": "arrow" \| "openHand" \| "closedHand" \| "pointingHand" \| "crosshair" \| "turn" }`: the pointer's shape over it |

- **Frames.** The shared memory (`shm`, a POSIX shared memory name: `shm_open` it read-write without creating) holds
  `slots` frames of `width × scale` by `height × scale` pixels, BGRA, 8 bits, premultiplied alpha, sRGB, `stride` bytes
  a row (a multiple of 256), the first 16384 bytes in and each after the last. A slot is the add-on's to draw into until
  it sends `frame`, and Tidewall's until it sends `released`; Tidewall copies a frame out as soon as it comes. Pixels
  outside the add-on's own shape are left clear (Lidfall's rounded corners): the card shows through.
- **The pointer.** Presses, drags and moves over the slot go to the add-on (scrolling goes on to the page); it answers
  with the cursor's shape. A double-click is a `down` with `clicks: 2`.
- **What it costs.** Nothing while no add-on page with a live preview is showing: leaving the page, closing the window
  or a minute with it out of sight ends it (the socket closes and `{ id, stop: true }` is posted; the add-on ends its
  drawing process), and so does the add-on quitting. While the slot can't be seen, `visible` is false and the add-on
  draws nothing. Each add-on's first frame is kept (Caches/addon-live) and shown the moment its page opens next time,
  until its first new frame comes.
- **Tests.** `tools/addon-test.sh` §5: the pretend add-on draws a test pattern into the slot, and the host passes it a
  press and a drag. `./tidewall --ui-only --behind --page addon:<id> --addon-live` (a development build) shows a real
  add-on's page with its live preview, behind your wallpaper.
