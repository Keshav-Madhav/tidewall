#!/bin/bash
# The add-on contract (docs/ADDONS.md) end to end, with a pretend add-on and never the real Afterglow: a development
# Tidewall runs behind your wallpaper (--bench --behind) with --addon-test, so its catalogue is one pretend add-on,
# "testaddon" (tools/addon-test/: PretendAddon.swift and its manifest), which logs every message it hears.
#   1. installed, not running: Tidewall starts it (Start with Tidewall); hello, state, set and action arrive with the
#      right userInfo, from the Settings page and from the menu-bar menu ("Test Add-on…" carries the button's anchor);
#      its manifest's action (and only that: never a built-in, repeated or malformed one) is an item in its menu section
#      in both menu-bar modes and a button on its page, and choosing it yields activation to the add-on, then posts it;
#      the page shows a change the add-on made itself; switching the menu bar to "Both icons" says hello again;
#      Uninstall quits it and moves it to the Trash
#   2. Get: a feed signed with a throwaway key, served on 127.0.0.1; the app is checked, installed (into a test
#      folder, never Applications), opened, and answers; then removed again
#   3. Get from a feed signed with another key: refused, nothing installed
#   4. it updates itself in place, as an add-on's own updater does (Afterglow 1.1.0 → 1.2.0 while Tidewall ran): the
#      running copy's manifest has no action; it quits, a newer copy is renamed into the same path and opened, and
#      within seconds the menu and the page offer the new copy's action
#   5. its live preview (§7): its page leaves a slot of its manifest's size; Tidewall asks it to draw, it connects and
#      draws a test pattern that shows in the slot; a press and a drag reach it and what it draws then shows; scrolled out
#      of sight it's told so; leaving the page ends it, and coming back starts it again
# Usage: tools/addon-test.sh   (KEEP=1 keeps the work folder). It adds a Tidewall icon to the menu bar for a few seconds.
set -uo pipefail
cd "$(dirname "$0")/.."
[ -x ./tidewall ] || bash tools/dev-build.sh || exit 1
LSREG=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
# (in build/, not a temporary folder: Launch Services doesn't list apps that live in one)
mkdir -p build
T=$(mktemp -d "$PWD/build/addon-test.XXXXXX")
NAME="Tidewall Test Add-on"
export TIDEWALL_ADDON_BUNDLE="app.tidewall.testaddon.r$RANDOM$RANDOM"   # (its own each run: a copy an earlier run left can't stand in)
APP="$T/build/$NAME.app"
LOG="$T/addon.log"
FAILS=0
HTTP=""
cleanup() {
  [ -n "$HTTP" ] && kill "$HTTP" 2>/dev/null
  pkill -f "$NAME.app/Contents/MacOS/PretendAddon" 2>/dev/null
  for d in "$APP" "$T/apps/$NAME.app" "$T/inplace/$NAME.app" "$T/inplace/.update/"*.app; do "$LSREG" -u "$d" 2>/dev/null; done
  rm -rf "$HOME/.Trash/$NAME"*.app   # (what Uninstall moved there: this test's own apps only)
  [ "${KEEP:-}" = 1 ] && echo "kept $T" || rm -rf "$T"
}
trap cleanup EXIT
check() {   # check NAME FILE PATTERN
  if grep -qE -- "$3" "$2"; then echo "  ok   $1"; else echo "  FAIL $1   (no /$3/ in $(basename "$2"))"; FAILS=$((FAILS + 1)); fi
}
refute() {  # refute NAME FILE PATTERN
  if grep -qE -- "$3" "$2"; then echo "  FAIL $1   (/$3/ in $(basename "$2"))"; FAILS=$((FAILS + 1)); else echo "  ok   $1"; fi
}

echo "== building the pretend add-on"
mkdir -p "$T/feed" "$T/apps"
swiftc -O tools/addon-test/PretendAddon.swift -o "$T/PretendAddon" -target arm64-apple-macos14 || exit 1
make_app() {   # make_app APP VERSION MANIFEST: the pretend add-on's bundle
  mkdir -p "$1/Contents/MacOS" "$1/Contents/Resources"
  cp "$T/PretendAddon" "$1/Contents/MacOS/PretendAddon"
  cp "$3" "$1/Contents/Resources/TidewallAddon.json"
  cat > "$1/Contents/Info.plist" <<PL
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleIdentifier</key><string>$TIDEWALL_ADDON_BUNDLE</string>
  <key>CFBundleName</key><string>$NAME</string>
  <key>CFBundleExecutable</key><string>PretendAddon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>$2</string>
  <key>LSUIElement</key><true/>
  <key>TestLog</key><string>$LOG</string>
</dict></plist>
PL
  codesign --force --sign - "$1" >/dev/null 2>&1
}
make_app "$APP" 2.0 tools/addon-test/TidewallAddon.json || exit 1
(cd "$T/build" && ditto -c -k --keepParent "$NAME.app" "$T/feed/addon.zip")
"$LSREG" -f "$APP"
MANIFEST="$PWD/tools/addon-test/TidewallAddon.json"
RUN=(./tidewall --bench --behind --theme gallery --nowin --addon-test "$MANIFEST")

echo "== 1. start, hello, state, set, action, uninstall"
cat > "$T/steps1.json" <<'J'
[{"at": 7, "ui": "JSON.stringify(S.addons.map(a => [a.manifest.id, a.version, a.running, a.talk, a.menuBar]))"},
 {"at": 7.5, "ui": "go('addon:testaddon'); send({t:'addonSet',id:'testaddon',key:'glow',value:0.25}); send({t:'addonSet',id:'testaddon',key:'tint',value:'#12AB34'}); send({t:'addonSet',id:'testaddon',key:'nope',value:1}); send({t:'addonSet',id:'testaddon',key:'glow',value:'x'}); 'PAGE-SET sent'"},
 {"at": 12, "ui": "'PAGE-ACTS ' + [...document.querySelectorAll('#adList .ad-acts .btn')].map(b => b.textContent).join('|') + (send({t:'addonAction',id:'testaddon',action:'fullscreen'}), send({t:'addonAction',id:'testaddon',action:'selfdestruct'}), '')"},
 {"at": 12.5, "ui": "'PAGE-VALUES ' + JSON.stringify(AD.testaddon.values)"},
 {"at": 13, "ui": "send({t:'addonSet',id:'testaddon',key:'tidewall.menuBar',value:'both'}); 'PAGE-MB both'"},
 {"at": 14.5, "shot": "SHOT1"},
 {"at": 15.5, "ui": "send({t:'addonAction',id:'testaddon',action:'uninstall'}); 'PAGE-UNINSTALL'"},
 {"at": 20.5, "ui": "'PAGE-AFTER ' + JSON.stringify(S.addons.map(a => [a.version || null, a.running]))"}]
J
sed -i '' "s#SHOT1#$T/page1#" "$T/steps1.json"
TIDEWALL_ADDON_CONFIRM=yes "${RUN[@]}" --secs 21.5 --addon-test-menu --addon-menu-at 9.5 --addon-toggle-at 10.5 --addon-header-at 11 \
  --addon-action-at 9.8,14 --uisteps "$T/steps1.json" > "$T/run1.log" 2>&1 &
TW=$!
wait $TW
touch "$LOG"
check "Tidewall started it"                       "$LOG" "^LAUNCHED"
check "hello: pid (a number) and menuBar"         "$LOG" "^HELLO pid=$TW Number menuBar=\{testaddon:tidewall\} Dictionary"
check "the page saw it running and answering"     "$T/run1.log" '\["testaddon","2.0",true,"yes","tidewall"\]'
check "set from the page: a number"               "$LOG" "^SET glow 0.25 Number"
check "set from the page: a colour, lower-cased"  "$LOG" "^SET tint #12ab34 String"
refute "a key it doesn't have isn't passed on"    "$LOG" "^SET nope"
refute "a value of the wrong type isn't passed on" "$LOG" "^SET glow x"
check "the menu's \"Open Test Add-on\": anchor" "$LOG" "^ACTION open anchor=\[[-0-9.]+,[-0-9.]+,[0-9.]+,[0-9.]+\] Array"
[ "$(grep -c '^ACTION open anchor=\[' "$LOG")" -ge 2 ] && echo "  ok   its request for its panel: open + anchor" \
  || { echo "  FAIL its request for its panel: no second open with an anchor"; FAILS=$((FAILS + 1)); }
check "the menu's header row (Return): its on/off" "$LOG" "^SET enabled false Bool"
check "the menu's checkmark: a Bool"              "$LOG" "^SET lyrics false Bool"
check "its action in the menu (Tidewall only), after Open" "$T/run1.log" "addon-test: menu \(tidewall, [^)]*\) items: .*\[Test Add-on\] .*\| Open Test Add-on \| Full Screen \| Test Add-on Settings…"
check "…and in Both icons"                        "$T/run1.log" "addon-test: menu \(both, [^)]*\) items: .*\| Open Test Add-on \| Full Screen \| Test Add-on Settings…"
refute "built-in, repeated or malformed actions: no item" "$T/run1.log" "addon-test: menu .*items: .*(Quit It|Bad|Again|Nolabel)"
# (both menus and the page: each time, Tidewall yields activation to the add-on's process, then posts the action)
YIELDS=$(grep -cE "\[addons\] testaddon fullscreen: yielded activation to pid [0-9]+" "$T/run1.log")
[ "$YIELDS" -ge 3 ] && echo "  ok   chosen: Tidewall yields activation to it ($YIELDS times)" \
  || { echo "  FAIL chosen 3 times, yielded activation $YIELDS times"; FAILS=$((FAILS + 1)); }
[ "$(grep -c '^ACTION fullscreen anchor=none' "$LOG")" -ge 3 ] && echo "  ok   …then posts it (both menus and the page)" \
  || { echo "  FAIL the action wasn't posted three times (both menus, the page)"; FAILS=$((FAILS + 1)); }
check "the page: a button for it, beside Open"    "$T/run1.log" "PAGE-ACTS Open Test Add-on\|Full screen\|Check for updates"
refute "an action it doesn't name isn't sent"     "$LOG" "^ACTION selfdestruct"
check "the page shows the add-on's own change"    "$T/run1.log" 'PAGE-VALUES .*"motion":"Still"'
check "…and the changes made in Tidewall"         "$T/run1.log" 'PAGE-VALUES .*"glow":0.25'
check "Both icons: hello again, saying so"        "$LOG" "^HELLO pid=$TW Number menuBar=\{testaddon:both\} Dictionary"
refute "Tidewall's own settings stay its own"     "$LOG" "^SET tidewall"
check "uninstall: asked to quit"                  "$LOG" "^ACTION quit"
check "uninstall: gone to the Trash"              "$T/run1.log" "testaddon moved to the Trash"
check "the page: not installed any more"          "$T/run1.log" 'PAGE-AFTER \[\[null,false\]\]'
[ -e "$APP" ] && { echo "  FAIL the app is still at $APP"; FAILS=$((FAILS + 1)); }

echo "== 2. Get from a signed feed"
KEYS=$(swift tools/update-sign.swift keygen) || exit 1
PRIV=$(echo "$KEYS" | awk '/^private/ {print $NF}'); PUB=$(echo "$KEYS" | awk '/^public/ {print $NF}')
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1])')
echo "A pretend release." > "$T/notes.txt"
TIDEWALL_ADDON_KEY="$PRIV" swift tools/update-sign.swift sign-addon testaddon-update-v1 "$T/feed/addon.zip" 2.0 "http://127.0.0.1:$PORT/addon.zip" "$T/notes.txt" > "$T/feed/update.json" || exit 1
swift tools/update-sign.swift verify-addon testaddon-update-v1 "$T/feed/addon.zip" "$T/feed/update.json" "$PUB" | sed 's/^/  /'
python3 -m http.server "$PORT" --bind 127.0.0.1 -d "$T/feed" > "$T/http.log" 2>&1 &
HTTP=$!
sleep 1
: > "$LOG"
cat > "$T/steps2.json" <<'J'
[{"at": 4, "ui": "go('addons'); send({t:'addonAction',id:'testaddon',action:'get'}); 'PAGE-GET ' + JSON.stringify(S.addons.map(a => [a.version || null, a.running]))"},
 {"at": 12, "ui": "'PAGE-GOT ' + page + ' ' + JSON.stringify(S.addons.map(a => [a.version || null, a.running, a.talk]))"},
 {"at": 12.5, "shot": "SHOT2"},
 {"at": 13, "ui": "send({t:'addonAction',id:'testaddon',action:'uninstall'}); 'PAGE-UNINSTALL'"},
 {"at": 18, "ui": "'PAGE-AFTER ' + JSON.stringify(S.addons.map(a => [a.version || null, a.running]))"}]
J
sed -i '' "s#SHOT2#$T/page2#" "$T/steps2.json"
TIDEWALL_ADDON_FEED="http://127.0.0.1:$PORT/update.json" TIDEWALL_ADDON_TESTKEY="$PUB" TIDEWALL_ADDON_DEST="$T/apps" TIDEWALL_ADDON_CONFIRM=yes \
  "${RUN[@]}" --secs 19 --uisteps "$T/steps2.json" > "$T/run2.log" 2>&1
check "not installed at first"                    "$T/run2.log" 'PAGE-GET \[\[null,false\]\]'
check "installed into the test folder"            "$T/run2.log" "installed testaddon at $T/apps/$NAME.app"
check "opened, and it answers"                    "$LOG" "^LAUNCHED"
check "the page: installed, running, its page"    "$T/run2.log" 'PAGE-GOT addon:testaddon \[\["2.0",true,"yes"\]\]'
check "removed again"                             "$T/run2.log" 'PAGE-AFTER \[\[null,false\]\]'

echo "== 3. a feed signed with another key"
KEYS2=$(swift tools/update-sign.swift keygen); PUB2=$(echo "$KEYS2" | awk '/^public/ {print $NF}')
cat > "$T/steps3.json" <<'J'
[{"at": 4, "ui": "send({t:'addonAction',id:'testaddon',action:'get'}); 'PAGE-GET'"},
 {"at": 8, "ui": "'PAGE-ERR ' + JSON.stringify(S.addons.map(a => [a.version || null, a.error || '']))"}]
J
TIDEWALL_ADDON_FEED="http://127.0.0.1:$PORT/update.json" TIDEWALL_ADDON_TESTKEY="$PUB2" TIDEWALL_ADDON_DEST="$T/apps" \
  "${RUN[@]}" --secs 9 --uisteps "$T/steps3.json" > "$T/run3.log" 2>&1
check "refused, and says why"                     "$T/run3.log" "PAGE-ERR \[\[null,\"This download of Test Add-on didn’t pass Tidewall’s safety check"
[ -e "$T/apps/$NAME.app" ] && { echo "  FAIL it was installed anyway"; FAILS=$((FAILS + 1)); }

echo "== 4. it updates itself in place"
UPD="$T/inplace/$NAME.app"
python3 -c 'import json, sys; m = json.load(sys.stdin); m.pop("actions"); print(json.dumps(m))' < "$MANIFEST" > "$T/manifest-old.json"
make_app "$UPD" 2.0 "$T/manifest-old.json" || exit 1           # what runs: its manifest has no action
make_app "$T/staged/$NAME.app" 2.1 "$MANIFEST" || exit 1         # the update, downloaded and unpacked: it has one
"$LSREG" -f "$UPD"
: > "$LOG"
cat > "$T/steps4.json" <<'J'
[{"at": 6.5, "ui": "'PAGE-OLD ' + JSON.stringify(S.addons.map(a => [a.version, a.running, adActs(a.manifest).map(x => x.label)]))"},
 {"at": 14.5, "ui": "'PAGE-NEW ' + JSON.stringify(S.addons.map(a => [a.version, a.running, adActs(a.manifest).map(x => x.label)]))"}]
J
"${RUN[@]}" --secs 15.5 --addon-test-menu --addon-menu-list-at 6,14 --uisteps "$T/steps4.json" > "$T/run4.log" 2>&1 &
TW=$!
sleep 8.5
# as Afterglow's updater does: it quits, the new copy is renamed into its place (the old one beside it), and it's opened
pkill -f "$UPD/Contents/MacOS/PretendAddon"
for _ in 1 2 3 4 5 6 7 8 9 10; do pgrep -f "$UPD/Contents/MacOS/PretendAddon" >/dev/null || break; sleep 0.2; done
mkdir -p "$T/inplace/.update" && mv "$UPD" "$T/inplace/.update/previous.app" && mv "$T/staged/$NAME.app" "$UPD" && open -g "$UPD"
wait $TW
check "the running copy: its own manifest, no action" "$T/run4.log" "addon-test: menu \(tidewall, version 2.0\) items: .*\| Open Test Add-on \| Test Add-on Settings…"
check "…on the page too"                          "$T/run4.log" 'PAGE-OLD \[\["2.0",true,\[\]\]\]'
check "the new copy started (the same path)"      "$LOG" "^LAUNCHED pid=[0-9]+ version=2.1"
check "within seconds the menu has its action"    "$T/run4.log" "addon-test: menu \(tidewall, version 2.1\) items: .*\| Open Test Add-on \| Full Screen \| Test Add-on Settings…"
check "…and the page"                             "$T/run4.log" 'PAGE-NEW \[\["2.1",true,\["Full screen"\]\]\]'

echo "== 5. its live preview (§7)"
"$LSREG" -u "$UPD" 2>/dev/null; rm -rf "$T/inplace"
# (its manifest with a live preview: its size, what VoiceOver says, how to use it, and the setting it shows)
python3 -c 'import json, sys; m = json.load(sys.stdin); m["livePreview"] = {"width": 320, "height": 200, "label": "The pretend add-on'"'"'s test pattern.", "hint": "Press it to change its colour.", "caption": "motion"}; print(json.dumps(m))' < "$MANIFEST" > "$T/manifest-live.json"
make_app "$APP" 2.0 "$T/manifest-live.json" || exit 1
"$LSREG" -f "$APP"
: > "$LOG"
cat > "$T/steps5.json" <<'J'
[{"at": 6, "ui": "go('addon:testaddon'); 'PAGE-LIVE ' + JSON.stringify(adLiveSize(AD.testaddon.manifest))"},
 {"at": 8.5, "ui": "'PAGE-SLOT ' + JSON.stringify([...document.querySelectorAll('.ad-live')].map(e => [e.dataset.live, Math.round(e.getBoundingClientRect().width), Math.round(e.getBoundingClientRect().height), e.getAttribute('aria-label')])) + ' HERO ' + JSON.stringify([...document.querySelectorAll('.ad-hero-k, .ad-hero select, .ad-hero-tx p, .ad-hero-acts .btn')].map(e => e.matches('select') ? e.selectedOptions[0].textContent : e.textContent)) + ' ACTS ' + [...document.querySelectorAll('#adList .ad-acts .btn')].map(b => b.textContent).join('|')"},
 {"at": 9, "liveShot": "SHOT5a"},
 {"at": 9.5, "ui": "send({t:'addonLiveTest',kind:'down',x:40,y:30,clicks:1}); send({t:'addonLiveTest',kind:'drag',x:60,y:35,clicks:1}); send({t:'addonLiveTest',kind:'up',x:60,y:35,clicks:1}); 'PAGE-POINTER sent'"},
 {"at": 10.5, "liveShot": "SHOT5b"},
 {"at": 11, "ui": "$('#addon').style.paddingBottom = '3000px'; $('#main').scrollTop = 4000; 'PAGE-SCROLLED'"},
 {"at": 12, "ui": "$('#addon').style.paddingBottom = ''; $('#main').scrollTop = 0; go('addons'); 'PAGE-LEFT'"},
 {"at": 14, "ui": "go('addon:testaddon'); 'PAGE-BACK'"},
 {"at": 17, "liveShot": "SHOT5c"},
 {"at": 17.5, "ui": "go('settings'); 'PAGE-SETTINGS'"}]
J
sed -i '' "s#SHOT5a#$T/live-a.png#; s#SHOT5b#$T/live-b.png#; s#SHOT5c#$T/live-c.png#" "$T/steps5.json"
./tidewall --bench --behind --theme gallery --nowin --addon-test "$T/manifest-live.json" --secs 19.5 --uisteps "$T/steps5.json" > "$T/run5.log" 2>&1
check "the page reads its livePreview"            "$T/run5.log" 'PAGE-LIVE \{"w":320,"h":200,"label":"The pretend add-on'"'"'s test pattern.","hint":"Press it to change its colour.","caption":"motion","controls":\[\]\}'
check "…and leaves a slot that size, labelled"     "$T/run5.log" 'PAGE-SLOT \[\["testaddon",320,200,"The pretend add-on'"'"'s test pattern. Press it to change its colour."\]\]'
check "…beside it: its caption, hint and action"   "$T/run5.log" 'HERO \["Motion","(Music|Still)","Press it to change its colour.","Full screen"\] ACTS Open Test Add-on\|Check for updates'
check "Tidewall asks it to draw (a socket)"       "$LOG" "^LIVE asked"
check "…it connects and gets the frames' memory"  "$LOG" "^LIVE start 320x200@[12] dark=(true|false) slots=3"
check "its frame is shown in the slot"            "$T/run5.log" "LIVESHOT (640x400|320x200) center=ffffff corner=2cb3a8"
check "a press and a drag over it reach it"       "$LOG" "^LIVE pointer down 40 30 1"
check "…the drag too"                             "$LOG" "^LIVE pointer drag 60 35 1"
check "what it drew after the press is shown"     "$T/run5.log" "LIVESHOT (640x400|320x200) center=ffffff corner=d02cc8"
check "scrolled out of sight: told so"            "$LOG" "^LIVE visible false"
check "leaving the page ends it"                  "$LOG" "^LIVE (stop|closed)"
check "…and shows again"                          "$T/run5.log" "LIVESHOT .* center=ffffff"
[ "$(grep -c '^LIVE asked' "$LOG")" -ge 2 ] && echo "  ok   asked twice (once each time its page opened)" \
  || { echo "  FAIL asked $(grep -c '^LIVE asked' "$LOG") times, not twice"; FAILS=$((FAILS + 1)); }

if [ $FAILS = 0 ]; then echo "add-on contract: all passed"; else echo "add-on contract: $FAILS failed (KEEP=1 keeps the logs)"; exit 1; fi
