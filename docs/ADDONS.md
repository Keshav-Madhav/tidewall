# Tidewall add-ons

An add-on is a separate macOS app that also works as part of Tidewall. It runs on its own, with its own menu-bar icon,
settings and updates. When Tidewall is installed too, Tidewall finds it, starts it, shows its settings on the add-on's
own page in Tidewall's Settings window, and (if you like) folds its menu-bar controls into Tidewall's menu. Afterglow is
the first add-on. Tidewall never needs code written for a particular add-on: everything it shows comes from the
add-on's manifest and from the messages below.

The add-on page and every Tidewall feature for add-ons are Mac only.

## 1. The catalogue (Tidewall)

Tidewall ships a catalogue of the add-ons it knows, so it can offer one that isn't installed yet. Each entry:

```json
{ "id": "afterglow", "bundleIds": ["app.afterglow", "local.afterglow"],
  "feed": "https://github.com/Keshav-Madhav/afterglow/releases/latest/download/update.json",
  "publicKey": "<base64 Ed25519 public key that signs the add-on's feed>",
  "manifest": { …the add-on's manifest, as of when this Tidewall was built… } }
```

`bundleIds` lists the current id first; older ids are still recognised. Once an add-on is installed, Tidewall reads the
manifest from the app itself (§2) and ignores the catalogue's copy.

## 2. The manifest (add-on)

`Contents/Resources/TidewallAddon.json` in the add-on's bundle. Its format is documented at the add-ons block of
`themes/ui/index.html` (search "The manifest is a JSON file"): `id`, `name`, `tagline`, `bundleId`, `requires`,
`homepage`, `size`, `license`, `tint`, `features`, `power`, `menu`, `sections` of items (`toggle`, `choice`, `slider`,
`color`, `displays`) with `dependsOn`. Item keys are the add-on's own settings keys.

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

- **hello**: Tidewall posts it at launch, when its add-on settings change, and every 60 s while it runs. Every running
  add-on answers with its **state**. `pid` is Tidewall's process; `menuBar` is what the menu bar shows for each add-on.
- **set**: change one of the add-on's settings. The add-on is the **only writer** of its own settings: it validates
  the value (clamps ranges, ignores unknown keys and wrong types), applies it live, saves it, and posts its **state**.
- **action**: `open` (show its own panel or window; with `anchor`, the screen rect of Tidewall's menu-bar button in
  AppKit screen coordinates, it drops down from there, as if from its own icon: how its panel is reached in "Tidewall
  only" mode, so nothing it shows, like what's playing, ever has to cross to Tidewall), `checkUpdate`, `quit`.
  (`get`, `start` and `uninstall` are Tidewall's own work: §5.)
- **state**: posted by the add-on at launch, after every settings change (from any source: its own panel included),
  and in answer to hello. `values` holds every key its manifest names. Wire formats: colours are `"#rrggbb"` sRGB
  strings; a `displays` value is the list of the display UUID strings it's switched **off** on
  (`CGDisplayCreateUUIDFromDisplayID`).
- Nothing here ever carries what's playing or any other personal data: these notices can be read by any app on the Mac.

## 4. The menu bar

`menuBar` (Tidewall's setting, per add-on; default `"tidewall"`):

- `"tidewall"`: while Tidewall runs, the add-on hides its own menu-bar icon (`menuHidden: true` in its state), and
  Tidewall's menu shows the add-on's section, built from the manifest's `menu` keys, plus "<Name> Settings…", which
  opens Tidewall's Settings window on the add-on's page.
- `"both"`: each app keeps its own icon; Tidewall's menu shows only a small submenu for it.

The add-on watches Tidewall's `pid` (a kernel process source: macOS posts no "terminated" notice for menu-bar apps) and
shows its icon again the moment Tidewall quits or crashes, and after 150 s without a hello. A standalone add-on (no
Tidewall) behaves exactly as if this document didn't exist.

## 5. Tidewall's side

- **Find**: each catalogue entry's bundle ids through Launch Services; running state from `NSRunningApplication`.
- **Start with Tidewall** (per add-on, default on): Tidewall opens the add-on at launch if it isn't running. Tidewall
  is the one login item; the add-on's own start-at-login is for when it's used alone.
- **Get**: fetch the add-on's signed feed, verify its signature with the catalogue's public key, download the zip,
  check its size and SHA-256, check the app's code signature, install it to /Applications (or ~/Applications when
  that isn't writable), and open it.
- **Uninstall**: after a confirmation, quit it and move the app to the Trash (its settings stay, so a reinstall finds
  them).
- **Updates**: each add-on updates itself (its own signed feed). Tidewall shows its version and can ask it to check.

## 6. The add-on's side, in short

Ship the manifest; answer hello with state; apply set; do the actions; hide the icon while governed and come back if
Tidewall goes; post state on every change. Keep working exactly as before when Tidewall isn't there.
