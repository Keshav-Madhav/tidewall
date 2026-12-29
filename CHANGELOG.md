# Changelog

## [1.9.1]

### Add-ons (Mac)
- Live previews on an add-on's page. An add-on can now show a live, interactive picture on its page in Settings,
  drawn by the add-on itself, so it looks exactly as it does in its own window. Lidfall 1.0.1 shows its 3D MacBook
  there, playing your effect, with the effect menu, its strength, blur and shadow and Preview Effect beside it, as in
  Lidfall's own window: drag the lid to close it, or drag around it to turn the MacBook. It runs only while the page
  is open and in sight: scroll it away, cover the window or leave the page and it stops drawing, and it ends when you
  leave.
- The add-on contract (docs/ADDONS.md) has a new section on live previews, for future add-ons.

## [1.9.0]

### Add-ons (Mac)
- A second add-on: Lidfall, the desktop that follows your MacBook's lid. Start to close the lid and your desktop goes
  with it, in one of seven effects: it tips back like a card, creases like a map, drains away like water and more.
  Hold the lid still at any angle and your desktop comes back. Get it from the Add-ons page (macOS 14 or later, Apple
  silicon): its page in Settings has every one of its settings, and Tidewall's menu has its switch, its effect, Clear
  when the lid stops and Preview Effect.
- Lidfall is listed only on a Mac with a lid angle sensor, so a desktop Mac, or a MacBook whose lid can't report its
  angle, never sees it. Add-ons can now name the hardware they need, and Tidewall checks for it without opening
  anything.

## [1.8.4]

### Moon Surface
- The shading on a plateau's rim (the night, and the shadows of the craters it lies on) now stays with the land while
  you drag a window: the rim slides over it, and nothing on the rim jumps or flickers when you let go. Dragged into the
  night, the rim takes on the night's lines as it goes, not only once it's dropped.
- The names of your windows' plateaus glide to a new place instead of jumping, and never show twice. A name stays put
  while a crater or the edge of the night passes under it, and takes its little cartouche over the night without
  flickering.
- A window dragged back from off the screen gets its plateau back as it comes, rising out from under the window,
  rather than all at once when you let go.
- Resizing a window is smooth: the wall kept up at about 30 frames a second, with pauses, and now runs at your
  display's full rate.

## [1.8.3]

### Fixes
- After an add-on updates itself, its new menu items now appear straight away. When Afterglow updated itself to 1.2.0
  while Tidewall was running, Full Screen could be missing from Afterglow's part of Tidewall's menu and from its page
  in Settings until Tidewall was restarted. Tidewall now notices the new version the moment it starts.

## [1.8.2]

### Add-ons (Mac)
- Afterglow's new look on the Add-ons page: Afterglow 1.2.0 has a new look, Ember (reds and black), and the page now
  shows its new icon and a preview in Ember, rather than a purple placeholder.
- Full Screen: with Afterglow 1.2.0 or later, Afterglow's part of Tidewall's menu has Full Screen. It fills the
  display your pointer is on with the song: its cover, big lyrics, the light round the edge and its controls. It's
  there whether the menu bar shows Tidewall only or both icons, and on Afterglow's page in Settings, next to Open
  Afterglow. Esc leaves.
- Full Screen gets the keyboard straight away, so Space (play or pause), the arrows and Esc reach Afterglow rather
  than the app you were in.
- Add-ons can now add their own commands to Tidewall's menu and to their page in Settings, so the next ones show up
  without waiting for a Tidewall update.

## [1.8.1]

### Fixes
- Tidewall could freeze (no wallpaper movement, no menu, no quitting) when Finder shows a file on your desktop that
  can't be opened at once: one offloaded to iCloud (Desktop & Documents in iCloud Drive) while the download stalls, or
  one on a network drive that stopped answering. Tidewall looked at each desktop file to fit its icon's shape, and
  waited. It now looks only at pictures, never at a file still in iCloud, and never in a way that can hold up the app.

## [1.8.0]

### Add-ons (Mac)
- Tidewall can now be joined by add-ons: separate apps that also work on their own, and that Tidewall finds, starts
  and sets up for you. The first is Afterglow, the music wallpaper (the song's cover on your desktop, its lyrics, and a
  light round the screen edge to the beat; macOS 15 or later, Apple silicon).
- A new Add-ons page in Settings lists them. Get one from there: it downloads from GitHub, its signature is checked,
  and it goes in your Applications folder. Each add-on you have gets its own page in the sidebar, with every one of
  its settings, a switch, and Start with Tidewall (one login item starts both).
- Menu bar: "Tidewall only" (the default) puts an add-on's quick controls in Tidewall's menu instead of a second
  icon, with Open Afterglow to drop its own panel from Tidewall's icon; "Both icons" keeps each app's own. Show
  Afterglow Icon in Menu Bar brings its icon back at any time, and it comes back by itself if Tidewall quits.

### The menu-bar menu
- Reworked: your wall (per display, each showing the wall it's on) and Pause first, then your add-ons, then Tidewall
  Settings, Options (where the CPU, GPU and memory readout now lives), updates and Quit.

## [1.7.1]

### With Afterglow
- If you also run Afterglow, the music wallpaper (github.com/Keshav-Madhav/afterglow): while a song's cover fills a
  screen, Tidewall treats that screen as hidden, as behind a full-screen app. Its wall rests at once and, after
  a while, is swapped for a still picture, so it uses no energy on a wall nobody can see. When the cover is about to go
  (you pause, the next song has no cover, or Afterglow quits), the wall is drawing again before any of it shows.
  Afterglow only tells Tidewall which screens are covered, never what's playing. Without Afterglow nothing changes.

## [1.7.0]

### Moon Surface (new wall)
- Your desktop as a 19th-century engraved plate of the Moon: craters, walled plains and rilles drawn in hachures, the
  maria finely ruled, a SELENOGRAPHIA cartouche with a key Moon, and a scale of English miles.
- Always bright: a low morning sun lights the plate, with long shadows across the craters near a thin strip of night
  along one edge, where the high rims catch the first light and the craters still in darkness show faintly. The
  region drifts with the real Moon and is named in the cartouche, whose key Moon shows tonight's phase.
- Settings ▸ Light ▸ Real Moon lights it as the Moon is tonight instead: the plate is the region along tonight's
  terminator ("as it is seen on the ninth day of the Moon"), fully lit around full Moon and dark around new Moon.
- Your windows are raised plateaus, each named in Latin after its app (Safari's is TERRA SAFARII); with no room
  beside a plateau, its name runs up its side, as on the old maps. A moving window's plateau follows it every frame,
  however it's moved (a mouse drag, a three-finger trackpad drag, or an app moving its own window), set a little ahead
  so its rim keeps up, with paper under the window so a fast drag never shows a gap.
- Now and then a meteor streaks in and leaves a small fresh crater.
- The plate is drawn once, off the main thread, at your screen's own resolution, and again only every ten minutes or
  so as the Moon moves on; at rest nothing animates at all.

## [1.6.2]

### Windows
- An update that doesn't start properly is taken back, as on the Mac. Before an update goes in, Tidewall keeps its own
  version aside; if the new version's walls aren't up within 3 minutes of it starting, it's stopped and the previous
  version is put back. A version that fails twice on a PC is skipped there until a newer one comes out.

### Marble Run
- A choice of paper: the blueprint (white lines on blue), a whiteprint (blue lines on white), sepia (brown lines on
  cream), graphite (chalk lines on dark grey), or white lines on green or on orange. The whole drawing changes with it: the machines, the marbles, the
  grid, the title block and the parts list.

### Wind Map
- Six more places in the region list: Antarctica, the French Southern Lands, Heard and McDonald Islands, South Georgia
  (in a new Antarctica group), the British Indian Ocean Territory and Saint Helena. Every country and territory on the
  map can now be picked.

### Estate
- The street names no longer blink out for a moment when a display changes resolution or scale. The letters already
  drawn stay up until the new ones come, paused too.

## [1.6.1]

A release of fixes, all over: nothing new to look at, a lot less that can go wrong.

### Every wall
- A wall that hits an error while drawing reports it once and tries again a little later. Before, some walls froze
  for good on their first error and others threw the same error every frame.
- A wall that fails to start loads itself again (three tries at most, spaced out).
- With several displays showing one world, one page leads after a desk change, not all of them at once for a moment.
- Beach, Koi Reef and Meadow no longer jump when the world's clock wraps round, every four and a half hours.

### Walls
- Beach: a full-screen window is judged per display. The kayak sleeps while the wall is paused or resting.
- Koi Reef: the fish carry on through a desk change instead of jumping. The lily pads keep still while paused.
- Meadow: the butterfly sleeps while paused or resting. The grass field costs half as much to work out.
- Marble Run: a shelf that folds away takes its stop block with it.
- Garden Plan: a gate follows its own bed, and the walks cost far less to work out.
- Gallery: the stands fade in instead of popping up.
- Ink Map and Snowfall: resizing a display keeps the land, the falling snow and the snow bank.
- Estate: the walkers in the street stop while the wall is paused.
- Courtyard and Celestial Atlas: a place right on the equator (latitude 0°) is no longer taken for no place at all.
- Wind Map: wide maps (several displays, or a big country) stay within the free weather service's limits, and a
  refused fetch backs off instead of asking again every minute. Places across the date line (Fiji, Tuvalu, New Zealand)
  get their reports. A desk that changes nothing keeps the wind as it is. The Maldives, Mauritius and the Seychelles
  are in the region list.
- Wind Tunnel: a model that fails to load keeps being tried, and the 36-hour rebuild sweeps in over the last picture.
- Circuit Board: the re-route after a drag no longer stalls a frame (the worst frame went from about 95 ms to 7 ms, and
  from about 340 ms to 7 ms on a big display), and the traces it changes fade in and out. Two traces never share a
  cell any more.

### Mac
- Back from a full-screen app: the wall no longer flashes beige before it draws, and a theme or setting changed while
  you were away no longer leaves the still pictures up for good.
- Displays: each display's own wall is kept under its UUID, so it stays with that display. Nothing is rebuilt while a
  screen has no id yet, and an unplugged display is forgotten.
- Plugging in or out, Low Power Mode, a new time zone and a move to a new town reach the walls straight away.
- With fast user switching, the walls rest while another user has the screen.
- Timers keep time while a menu is open or an alert is waiting.
- Memory watch: a wall that's given fresh pages really gets a fresh web process, with several displays too.
- Updates: a newer release replaces one waiting to install, and nothing waits on the main thread. A rollback stops
  only your own copy of Tidewall.
- The log carries the time (UTC), stays under 5 MB as it runs, and counts repeated lines instead of writing each one.

### Windows
- Updates are taken only from a feed signed with Tidewall's update key, as on the Mac, and every package downloaded
  is checked against it. Before, Windows trusted whatever GitHub served.
- Switching walls quickly, one after another, never leaves an old wall behind. If the browser behind the walls dies,
  they're made again.
- After Explorer restarts, the walls come back once, in the right layer, and the desktop icons are followed again.
- Display changes, scale changes and the taskbar's room (auto-hide on or off) are followed in place, without a
  rebuild. Nothing is built while you're away.
- A display's own wall stays with its monitor after a replug or a dock.
- Started while the screen is locked, the walls rest.
- Tidewall's own Settings window counts as a window the walls keep clear of; invisible overlays no longer count.
- Still pictures are taken while the wall is still drawing, never wait forever, and are freed with the wall.
- Your town is named offline, from a bundled list of places, as the Mac names it.
- Memory watch, as on the Mac: a wall's page process that grows far past its settled size gets fresh pages.
- Less waking all day: the pointer is followed only while it moves.
- Settings are written safely, once per burst of changes. The log is buffered, capped and counts repeated lines.

### Settings
- Pause in the sidebar no longer jumps to the Walls page, and a state update no longer loses your place.
- Switches, buttons and tiles say what they are to VoiceOver, and all of them work from the keyboard.
- The sidebar says when the walls are resting, and why.
- The preview keeps the windows you dragged and the display "Show on" names, follows the pointer and window drags as
  the app sends them, gives every preview its own second try, and reloads a wall that loses its WebGL context.

### Site
- The two typefaces are served by the site itself, not by Google Fonts.
- Resizing the window across the narrow layout keeps the page as it was.

## [1.6.0]

### Circuit Board (new wall)
- Your desktop as a real printed circuit board: dark green solder mask, raised copper traces, silver pads and vias,
  white silkscreen. Every window is a fine-pitch chip, its leads on pads all round it. The board's own parts (flash
  chips, regulators, a buck converter, crystals, oscillators, resistor arrays, headers, transistor stages, LEDs, test
  points) fill the open space, and a small autorouter wires them all up: 45° bends only, never crossing, gathering into
  bundles the way a real board's traces do. Windows near each other are joined by buses. Move a window and the board
  re-routes round it; at rest it draws nothing at all. With no windows open, the board's own processor sits in the
  middle and everything wires to it. In green, black, blue or purple.

### Marble Run (new wall)
- Your desktop as an engineer's drawing of a working marble machine: white line work on blueprint paper, slope
  callouts, a title block and a parts list that counts what's on the sheet. The free room round your windows fills with
  machines of different shapes, each with its own lift (a turning screw, a pocket wheel, or two sprockets and a chain)
  carrying marbles up to a rail, where hinged gates send them down switchback lanes, spiral slides, pin cascades and
  loop-the-loops, over ski jumps, pocket wheels, chimes, wave track, funnels and knock-on shelves, and back round.
  Marbles roll under gravity, queue at the gates and knock each other on; every one stays on connected track or flies a
  real arc into something that catches it. Move a window and the machines rebuild round it: lanes fold back and grow
  again, parts close up before their track goes, and a machine that loses its room packs itself away into its lift.
  An empty desk is built and running in a few seconds. At rest only the marbles move: the drawing is redrawn only
  where something changed.

### Koi Reef
- The reef round a window you're dragging keeps right round it: it trailed a fast drag by up to a finger's width.

## [1.5.4]

### Model Railway
- The town round a window you're dragging now moves with the window, every frame. Before, the whole board (that town
  included) was redrawn a few times a second while you dragged, so the town trailed the window by up to a finger's
  width and hopped along after it. The rest of the board still settles in its own time, and when you let go the town
  slips back into it where it is.

## [1.5.3]

### Windows
- The sky over you on Windows too: Courtyard's sun and Celestial Atlas's stars follow where you are (Windows asks once
  whether Tidewall may use your location; it's rounded to about 10 km and stays on your PC). Until then, or if you say
  no, it keeps to your time zone's city, as before.
- Desktop icons are read through Explorer's own shell interface instead of from inside Explorer's memory, which some
  antivirus programs mistook for something malicious. A busy or restarting Explorer no longer holds the walls up either.

### Mac
- After the Mac has been asleep overnight, Tidewall checks where you are again on waking (it only did every six hours
  of being awake).

## [1.5.2]

### Courtyard
- At night your pointer is a little light: a warm pool follows it across the yard, and the windows, pots, well and
  bench throw their shadows away from it. It comes on at dusk with the lanterns; by day it's the arrow's shadow, as
  before.

## [1.5.1]

### The sky over you
- Courtyard's sun and Celestial Atlas's stars now follow where you really are. Until now they used the city of your
  time zone, so all of India saw Kolkata's sun (setting up to an hour before it did for you) and all of China saw
  Shanghai's. macOS asks once whether Tidewall may use your location; it's rounded to about 10 km and stays on your
  Mac. Say no and it keeps to your time zone's city, as before.

### Courtyard
- Your windows cast lantern shadows again at night (1.5.0 had softened them almost away), and the lanterns light a
  little later in the evening.

## [1.5.0]

### A new wall: Courtyard
- A sunlit Mediterranean courtyard seen from above, and your windows cast real shadows in it: from the actual sun at
  your location, long and golden in the morning, short at noon, stretching amber towards evening, then a slow dusk.
  At night the moon takes over, with warm lantern light pooling along the walls.
- Terracotta octagons with little glazed squares, set in recessed joints that catch the light at a low sun; an olive
  tree in the corner whose dappled shade sways; pots of rosemary, lavender, geranium and basil; a wooden bench with a
  cup of tea and a book; an old well; and a ginger cat that naps in whatever sun is left, getting up and moving when
  the shade reaches it.
- Shadows fall on everything: the floor, the pots, the leaves of the olive. They keep up with a window you drag, and
  come and go with windows you open and close. Your pointer casts one too.
- Light on your battery: the sun moves slowly, so the yard is redrawn only where something moves; at night it rests.

### Stage Manager, as you see it
- Every wall now meets Stage Manager's strip as it's drawn: each card turned in perspective, each app's icon at its
  real size (they were plain boxes, the icons twice too big). Snowfall settles snow on each card's sloped top; Koi Reef
  grows a small reef round each card; Garden Plan's bed follows the cards, flowering in the gaps; Model Railway keeps
  its villages out from under them; Gallery's niche fits them and each card casts its own shadow; Courtyard, Celestial
  Atlas, Estate, Ink Map, Meadow, Beach and Wind Map follow their turned shapes too.
- The pointer counts as over the wallpaper in the empty corners round a card or an icon (Lava Lamp and Wind Tunnel
  stopped following it there).

### Fixes
- A window opened or closed from the keyboard (⌘N, ⌘W) reaches the walls at once; it could take a quarter of a second.
- Full-screen apps no longer reshape the walls: switching back to the desktop from one made every wall lay itself out
  round a giant window as it slid away.

## [1.4.3]

### Every wall, polished
Each wall was looked over in thirteen desktop situations (windows dragged, resized, hidden, many, tiny, full screen,
icons, closing), fixed, and then checked side by side against 1.4.2 by reviewers who weren't told which was which,
until every wall came out ahead.
- Ink Map: names stay with their places, a renamed island never shows two names, the compass sails out into open sea,
  fields keep off names and window edges, towns stay put; the map holds still when you leave full screen.
- Marauders: towers, banners and street names stand where you can see them, not under your windows.
- Gallery: paintings hang beside your windows (the wall was often bare), lit from below, and the wall is re-hung when
  windows go.
- Model Railway: cars drive round the village squares, footbridges over the trains, real station names, no ghost
  board when you leave full screen.
- Garden Plan: beds keep their flowers as they change, walks grow from nothing, gardeners use the gates.
- Meadow: every window gets its cloud bank, the same on every load, and a bank shrinks from its edges.
- Koi Reef: reefs retreat like a shoreline, koi swim at different depths, lily pads fit and follow their icons.
- Beach: palms stay put and never stand in the sea, softer sand, no white specks over deep water.
- Lava Lamp: a few big slow blobs and a lit pool.
- Wind Map: report cards ink on and always say something, even with the weather service unreachable.
- Wind Tunnel: icons no longer dam the air, and the model hangs where you can see it.
- Celestial Atlas: names stay put and clear of windows, planet names keep off the title, a gold compass rose, and
  windows bend the starlight very gently at their edges.

### Snowfall
- Your pointer is a little plough: drag it through snow and it heaps up ahead, flick it and the snow is thrown.
- A closed window's snow all falls (a wide one used to lose half), and a deleted icon's snow falls too.
- Snow sits on what you see: on a widget's card and on each icon's picture, not on the empty space round them.
- A proper sleigh crosses the moon, and in the season, lights twinkle along the snow on your windows.

### Smoother while you work
- A wall you can see on another display while you work eases down slowly: in Balanced 18 fps after a minute, 12
  after five, 8 after ten. (It dropped to 12 after 20 s, and looked choppy.)

## [1.4.2]

### Fixed
- A wall that had rebuilt itself many times (one world across several displays, screens covered and uncovered) could
  hold on to a few hundred MB it no longer needed, until you switched walls or modes. Tidewall now notices a wall that
  has grown well past its settled size and gives it a fresh start at a quiet moment.
- Switching walls, modes or the frame rate no longer flashes your plain desktop for a second: each display keeps its
  last frame until the new wall has drawn.

## [1.4.1]

### Fixed
- Open at login is now an ordinary login item: System Settings ▸ General ▸ Login Items lists Tidewall under Open at
  Login, like any app you open at login. Before, macOS filed it under "Allow in the Background" and said Tidewall could
  run in the background, as if it went on after you quit (it never did). If it was on, it stays on.

## [1.4.0]

### Optimize for
- Settings ▸ Optimize for: Performance, Balanced or Quality, on Mac and Windows. Rather than switching one part of a
  wall off, each mode makes every part of it a little leaner or richer: resolution, frame rates at rest, while windows
  move and under the pointer, and each wall's own particles, detail and extra effects. Balanced is the default.

### Lighter at rest, the picture unchanged
- A wall nobody is looking at rests: with no pointer on the wallpaper and no window changing for 20 s it draws at
  12 fps (Performance 10), after two minutes at 8 (Performance 6), and a display your windows mostly cover rests at
  once. The pointer or any window change brings it straight back. Quality never rests deep.
- Balanced rests at 24 fps, gentle motion at film rate, and Lava draws at three quarters of the resolution.
- Together: on battery, walls at rest cost about half what they did in 1.3.1 (measured on six walls, 1.86× less).

### Windows, like the Mac
- Celestial's sky and Wind Map's country follow where you are; Wind Tunnel's model stays clear of your icons; app
  names, monitor names and What's New as on the Mac; walls reload only what changed and refresh when displays change.
- The Settings window follows dark mode and remembers its place; walls rest with the displays off and let go of
  their memory 15 s behind a full-screen app; a wall that crashes restarts (backing off if it keeps crashing), and
  a problem report gathers the same details as on the Mac.
- Walls that span displays draw one world across displays at different scales.

### Snowfall
- Deep snow builds up along the bottom of your desktop, above the Dock or taskbar, with a snowman standing in it.
  In the Christmas season, now and then a sleigh crosses the moon. Fewer far flakes: a cleaner sky.
- Snow sits on a window you drag without lagging behind it, follows rounded corners, builds up steadily, stays on a
  window that comes back, and falls when its window goes instead of hanging in the air.

### Fixed
- Things that got stuck: Ink Map's boat (blinking away, thrown about, pressed against a shore; it now finds the
  channels between islands and waits in a closed bay), the railway's express and freight trains, town cars, Garden's
  gardeners, Marauders' walkers, Ink Map's ship and serpent, Reef's shoals under windows, Beach's kayaks, Meadow's cat,
  Wind Tunnel's ball.
- Meadow's clouds and their shadows sometimes ended in a straight line or a square hole (plainly on Windows).
- Reef's fish swim clear of a window you drag; Meadow's boy and cat keep clear of windows; Marauders', Wind Map,
  Gallery, Railway and Lava each had a small bug fixed (hidden figures, overlapping cards, frame order, station names,
  twin pools).
- Coming back from a full-screen app, the wall could show its catalogue picture with demo windows for a moment.
- Switching walls very fast could leave one throwing an error.
- The Mac download is a disk image (Tidewall.dmg): drag the app to Applications.

## [1.3.1]

### Windows: like the Mac
- Opening Tidewall (the Start menu, the desktop shortcut, the end of the install) shows its window, as on a Mac; it
  only stays in the background when it starts with Windows. Before, it opened nothing you could see.
- The tray menu is the Mac's menu-bar menu: what's new, an update ready to install, a live CPU, GPU and memory
  readout, Open Tidewall…, the wall on each display, Pause, Rest when idle, Start with Windows, Check for Updates….
  A click on the tray icon opens the window.
- On battery (or with Battery saver on), Settings ▸ On battery now applies: Calmer draws at half the rate, Pause
  rests the walls. They rest while the PC sleeps.
- Away a while (paused or locked for 90 s, idle for 10 minutes), or hidden 30 s behind a maximised window, a wall
  becomes a still picture and lets go of its memory (about half of Tidewall's), and comes back when it's wanted.
  Switching walls hands over the same way: the old one stays until the new one is drawn, never a bare desktop.
- Settings shows the GPU Tidewall uses, from Windows' own counters.

### Fixed
- On a PC without Microsoft Edge WebView2 (some Windows 10 installs), Tidewall started but couldn't draw anything,
  and said nothing. The installer now adds WebView2 where it's missing, and Tidewall says so if it's still not there.
- Wind Map washed out to a flat grey for half an hour round sunset, as the paper and the ink met half-way. Twilight
  is now its own colour, a deep slate blue under light ink, and the ink turns dark only as the paper brightens.

## [1.3.0]

### Tidewall for Windows
- Every wall now runs on Windows 10 and 11 too, behind your desktop icons: the windows, the icons and the pointer
  shape the scene just as on a Mac, and the walls that span displays draw one world across them. It lives in the
  system tray, with the same Tidewall window (walls with a live preview, displays, settings), an installer that needs
  no administrator, and updates that install themselves. Download it from the website or the release.
- Wind Tunnel now draws on computers without a working graphics card (a virtual machine, a remote session): it spins
  up on a lighter grid there and fades in, rather than staying blank for over a minute.

### Lighter, the picture unchanged
- Ink Map works out far less while a window moves (its fixed islets once, only the land a change reaches), and draws
  each frame once: about a fifth less CPU and two fifths less GPU during a drag.
- Model Railway no longer redraws the whole board every few seconds to change a signal lamp, and draws its icon
  greens and grass from ready-made pieces: a quarter less CPU and half the GPU while windows move.
- Meadow redraws only the boy's corner between cloud updates (half the GPU at rest); Wind Tunnel shades its model
  only inside its box (half the GPU at rest); Estate, Wind Map, Reef, Snowfall, Gallery and Beach drop work they
  repeated for nothing.
- A calm wall no longer wakes at every display refresh to find it isn't due; a drag or the pointer arriving wakes it
  at once, so the first frames of a move come sooner.
- The menu-bar app watches the pointer at 60 Hz only while a wall follows it (it was 120 Hz on every mouse move), and
  looks for windows only every 2 s while everything rests.

### Fixed
- Garden Plan: closing a window re-planted the flowerbeds of every bed after it.

## [1.2.8]

### Ink Map, first
- New installs open on Ink Map, now first in the menu and in Settings. If you never picked a wall, you keep the one
  you've had.
- Ink Map's fields, trees and mountains are always drawn whole; near a forest's edge or a town they used to be cut in
  two. They fade in as the land grows under them.
- The compass rose sits wholly in open water, never half over a coast or off the edge of the screen, and stays away
  when there's no sea big enough for it.

### Fixed
- Started with no windows open, a wall that waits to hear where your windows are (Ink Map among them) drew nothing
  until the first window appeared.

### Small things
- Tidewall has a website, [tidewall.keshav-madhav.com](https://tidewall.keshav-madhav.com/), linked from Settings › About.
- After an update the log says it installed on the same launch, not the next one.
- The log no longer gets a line every second while you drag a window (they crowded out what a problem report needs).
- A leftover from installing updates with an administrator's password is cleared away.

## [1.2.7]

### Steadier, safer updates
- An update gets three minutes, not one, to start before it's rolled back: a slow Mac's first look at a new app can
  take a while. And a version that fails once is tried again later; only one that fails twice waits for a newer one.
- A new version that started but never reported in could clear away the copy it was meant to be rolled back to, and
  the rollback then quietly kept the broken one. The previous copy now stays until the new one has reported in.
- Installing where only an administrator can write (Tidewall installed from another account) no longer trusts
  anything your own account could change between the password prompt and the install: the install script goes to the
  prompt directly, and the new app is copied somewhere private and checked again before it's put in place.
- A new end-to-end test runs a real update before every release: a full download, a patch, the administrator's path,
  a tampered and an unsigned release (both refused) and a rollback.

### Fixed
- If you came from Driftland, its frame rate (often 30) came across with you and, since 1.2.6, held even transitions
  at 30. It's back to Auto, once (unless you've changed it since).
- The walls now see Tidewall's own Settings window like any other window: Ink Map's boat no longer waits underneath it.
- Wind Map put five seas in the wrong place (the Bering Sea off Scotland, the North Pacific in the Sahara). And when the
  free weather service's daily limit is reached, it now says so, drops "LIVE" from its title and slows its stand-in
  air to a drift, instead of a breeze that looked like a forecast.
- Settings described Frame rate as it was before 1.2.6 ("smooths up to 60"); it now says what Auto does: a calm pace at
  rest, every frame your display shows while a window moves or a scene settles, 60 while the pointer is on the wallpaper.
- An update check that got an unreadable answer said "the update feed answered 200"; it now says the update
  information couldn't be read.

### Under the hood
- The app's code is split from one 2,600-line file into small, focused parts, and the scripts every wall runs moved
  into their own files. Release builds no longer carry the test harness, and a mask every wall had switched off is gone.

## [1.2.6]

### Smoother and sharper
- **As smooth as your display, where it shows.** On Auto, a window being dragged and a scene settling after it get as
  many frames as your screen shows: 120 a second on a ProMotion MacBook, 100 on a 100 Hz monitor (since 1.1.0 they had
  stopped at 60, half of what 1.0 drew). The pointer wandering over the wallpaper gets 60, which looks just as smooth
  for things following it and costs less; at rest every wall keeps its calm rate.
- **Ink Map's boat races smoothly.** Sent to a pointer far away, it got the map's calm 30 frames a second and jumped
  up to 8 points a frame. It now gets every frame the display shows while it races (≈2 points a step at 120), and
  where frames are scarce (a lower Frame rate, Calmer on battery) it sails a little slower instead of jumping.
- **Ink Map's ships glide.** At the map's calm 12 frames a second, the ship stepped 2 pixels a frame; it and the sea
  serpent now sail a little slower, so each step is about a pixel and reads as smooth motion, at no extra cost.
- **Full resolution again.** Beach, Meadow, Koi Reef, Snowfall, Wind Map, Wind Tunnel and Lava Lamp had been drawn at
  1.5× (Lava 1.25×) on retina screens since 1.1.0 to save graphics work, which made them soft. Every wall now draws at
  your display's own resolution (a point or two of GPU and some memory more, measured).
- **Islands, beds and towns settle smoothly again.** Since 1.1.0 a wall drops to a slow "calm" frame rate (12 fps on
  Ink Map) to save power once nothing is happening, and it dropped there as soon as you let go of a window, while the
  islands were still growing into their new shape. Now a wall keeps its full frame rate until its change has settled,
  then rests: Ink Map's morph went from ≈30 fps with stalls of 84 ms to ≈60 fps, and Beach, Garden Plan, Marauders and
  Model Railway hold their full rate through the whole transition. Resting costs no more than before.

### Help
- **Report a Problem** (Tidewall ▸ About). Opens a GitHub issue already filled in with what's needed to fix it:
  Tidewall's and macOS's versions, your Mac model, each display and its wall, and your settings. The end of Tidewall's
  log goes on your clipboard, to paste in if you're happy to (it never goes to GitHub by itself). Your name, folders,
  place and coordinates are taken out of both.

### Updates
- **Skipped a release? Still a small download.** Releases now carry patches from the last few versions, not just the
  one before, so a Mac that was off for a couple of releases still fetches only what changed. (Copies from this version
  on; earlier ones read only the newest patch.)
- **Intel Macs get patches too.** They used to check the downloaded patch against the wrong half of the universal app,
  reject it and fetch the whole release every time.

## [1.2.5]

### Updates
- **Tidewall now has its own signature.** Every release from here on is signed with the same Tidewall certificate, so
  macOS recognises each update as the same app and **keeps the permissions you've given it** (Finder, for the desktop
  icons) instead of asking again after every update. This one update is the last time it asks: macOS is meeting the
  signature for the first time.

## [1.2.3]

### Lighter
- **A display covered since Tidewall started now rests too.** A screen under a maximized window from the moment Tidewall
  opened was never drawn on show, so there was no picture of it to leave in its place, and its page kept running. It now
  shows the wall's own picture through the menu bar and lets the page go. With two maximized monitors beside a laptop:
  ≈480 MB → ≈300 MB.
- **Reaching for the menu bar no longer wakes the wallpaper.** The pointer up in the menu bar or the Dock counts as over a
  window, so opening Tidewall's menu (or any other) doesn't make the scene speed up to follow it.

### Honest numbers
- CPU and GPU in the menu and in Settings are now the **average over the last minute**, not the two seconds after you
  opened the menu, which measured the menu drawing itself and the wallpaper reacting to the pointer on its way there.

### Fixed
- A still picture left on a display no longer stretches when its shape differs from the screen's.
- Switching walls quickly no longer fills the log with framebuffer errors from the preview being let go.

## [1.2.2]

### Updates
- **Updates download only what changed.** A release now also carries a small patch of just the files that differ from
  the release before it (often well under 1 MB instead of 130 MB). Tidewall clones itself, lays the patch over the clone,
  and installs it only if the result is exactly the signed release, bit for bit; otherwise it fetches the whole release as
  before. (This version itself still arrives in full: the next one is the first that can come as a patch.)
- **No more “download it from GitHub”.** A copy macOS runs straight from Downloads now offers **Move to Applications**
  (in About and the menu bar) and updates from there. Where Tidewall can't write to its own folder (a standard account,
  an Applications folder only an administrator can change) it still downloads updates, and Restart to Update asks for an
  administrator's password.

### Walls
- Themes are now called **walls**.

### Steadier
- The live preview can no longer sit on “Loading preview…” forever: a wall that doesn't start is tried once more, then
  the window says so. Switching walls lets go of the old preview's graphics at once, and a wallpaper that keeps losing its
  graphics (the GPU reset, say) waits longer before each reload instead of reloading in a loop.

## [1.2.1]

### Lighter
- **A display under a maximized window rests.** When windows cover everything but the menu bar and the Dock, the
  wallpaper there stops drawing (its last frame still shows through the menu bar); after 30 s the page is let go
  entirely, with a still picture in its place, and it comes straight back when a window moves off. (A full-screen app
  already freed its display.) On a desk with two maximized monitors: ≈12% CPU → ≈5%, ≈355 MB → ≈210 MB.
- **While you work in your apps, the wallpaper does far less.** With the pointer over a window, nothing it does there
  can be seen: Celestial Atlas no longer redraws the whole sky for its little black hole (≈13% CPU → ≈1.5%), Ink Map's
  boat holds its course instead of chasing a pointer it can't reach (≈9% → ≈4.5%), and every theme now hears where the
  pointer is 10 times a second there instead of 60.
- **Ink Map at rest** moves its ships at 12 frames a second (about a point a step), and at 30 while the boat is under
  way (≈7% → ≈4.7% CPU).
- **Frame rate 30, 20 or 15 is now a cap**, not a fixed rate: a calm scene that needs less still draws less (with 30
  picked, Ink Map's sea ran at 30 instead of its own 12, Meadow's clouds at 30 instead of 15). 60 still holds every scene
  at 60.
- Celestial Atlas lets go of its working canvases as soon as the minute's sky is painted.

## [1.2.0]

### Your desktop icons
- **Every theme makes room for your desktop icons**, each in its own way: Model Railway lays a village green with a
  hedge round them, Garden Plan a flagstone terrace, Marauders keeps its towers and street names off them, Gallery
  builds them a niche with shelves and hangs the paintings round it, Ink Map and Beach raise an island under them,
  Meadow a bank of cloud, Koi Reef floats each one on a lily pad, Snowfall settles a little cap of snow on each,
  Celestial Atlas sets them in a dark nebula (and letters the sky round them), Wind Map gives them a cartographer's halo
  of bare paper. Lava Lamp leaves them be.
- **Wind Tunnel ▸ No model · your desktop icons**: the icons are the test pieces, and the air comes from their side
  of the screen so their wakes cross it. Chosen for you when you have icons and haven't picked a model.
- The preview in the Tidewall window shows your icons, so you can see what each theme does with them.
- Settings ▸ **Desktop icons** (off until you turn it on). macOS asks to let Tidewall ask Finder where they are; it
  reads their positions only, never their names. *Until Tidewall's updates are signed with a fixed certificate, macOS
  may ask again after an update.*

### More settings
- **What the wallpaper reacts to**: Windows, Stage Manager, Desktop widgets, Desktop icons and The pointer, each its own
  switch. Off, the scene carries on as if that weren't there (the live preview shows it too).
- **Frame rate** gains **60**, the smoothest.
- **On battery**: Same, Calmer (half the frame rate) or Pause, when your Mac is unplugged or in Low Power Mode.
- **Rest when idle** after 1, 3 or 10 minutes, or never.

### Smoother, and fixed
- **Ink Map and Beach reshape smoothly while you drag a window across several displays.** Each display recomputed the
  whole world's coast on every window update (≈45 ms, three times over), so nothing moved until you let go and then
  the land jumped. Now each display works out only the part of its own screen a change reaches, once a frame, and the
  coast follows the window instead of restarting its morph on every update.
- Ink Map no longer cuts a straight channel of sea into the land of a very wide window (a maximized window on a large
  monitor), and coastlines no longer swell into ink blots where two of them nearly touch.
- Celestial Atlas across several displays: the Milky Way and the paper carry straight on across a seam (each display
  used to darken its own edges and cut the band off).
- Wind Map across several displays: names are placed for the whole map, so one crossing a seam is drawn on both sides
  (it used to be cut off); the map darkens toward its own edges, not each display's; and a forecast one display fetches
  reaches the others at once (they could show a stand-in breeze for half a minute).
- Koi Reef: a rare error while displays change size, which could stop its reef growing for a moment.

## [1.1.0]

### One world across your displays
- **Every theme but Lava Lamp and Wind Tunnel now spans displays.** Show one on several displays and it becomes one
  world: one railway network whose trains run from screen to screen, one lagoon whose koi swim between your monitors,
  one archipelago your boat sails across, one garden whose walks join beds on different screens, one sea of sandy
  islands with kayaks crossing it, one meadow under one drifting sky, one enchanted castle plan, one long museum wall
  with its floor along your lowest displays. The gaps between displays are the edge of the world (nothing is laid
  where you can't see it), and frames and borders run along the outline you can actually see.
- Animated water, waves and clouds keep to one clock across displays, so they meet seamlessly at the edges.
- Ink Map's boat now finds its way round islands to reach you (and when it truly can't, it slips out of sight and
  comes back near your cursor), and its islands now carry their names.
- Celestial Atlas, Snowfall and Wind Map span only the displays that show them (they used to treat the whole desk as
  their canvas, so Celestial on one of three displays drew a third of the sky).
- One page runs what moves and the others follow; if its display is covered or paused, another takes over without a
  jump. Settings ▸ Displays ▸ **One world across displays** turns it off (each display draws its own).

### The app, with several displays
- The sidebar shows **what each display is showing** (a spanning world is one row).
- Themes ▸ **Show on**: All displays, or one of them, with what each is showing now; the live preview follows the
  display you pick (its shape, its windows, its notch).
- Displays: a **picker of every theme** for the selected display, and worlds marked on the map.
- The menu bar has a Theme menu for **each display** when you have several, plus All Displays.

### Lighter
- **Calmer frame pacing.** Every theme now draws at a calm 30 frames a second (slow scenes less: Ink Map's ships and
  Garden Plan's gardeners 20, Model Railway and Lava Lamp 24, Meadow's clouds 15) and at 60 only while you're working
  on the wallpaper itself: the pointer over it, a window being dragged. Before, they drew at the display's refresh,
  up to 120 times a second on a ProMotion display. A frame rate picked in Settings still overrides it.
- **The soft scenes draw a little under retina** (Koi Reef, Beach, Meadow, Snowfall, Wind Map, Wind Tunnel at 1.5×,
  Lava Lamp at 1.25×): they look the same, with roughly half the pixels to draw and noticeably less memory. Ink,
  lettering and sprites stay fully sharp.
- Meadow rebuilds its clouds 15 times a second instead of every frame, and skips frames where nothing moved.
- Watching your windows costs less: a lighter read of the window list, a look four times a second when nothing is
  moving (the moment you touch the mouse it's back to every frame), and the pointer sent at 60 Hz.
- Koi Reef's ripples spread at the same pace at any frame rate.

### Steadier
- Tidewall now always keeps a log at `~/Library/Logs/Tidewall.log`, and if it ever crashes it writes down how
  (the error and where it happened), so a problem can be found and fixed.
- Ink Map's island names were never placed (a label-size bug); they are now.
- Gallery hangs the day's new selection at midnight (it used to wait until a window moved).
- Wind Map's clock keeps the right hour across a daylight-saving change.
- A few rare ways to crash closed off: a menu item that rebuilt its own menu mid-click, a display reconfiguring, the
  usage meter on a system call that fails; and pages share one web process again after you change theme.

## [1.0.4]

- **No more blank screens after sleep.** When displays sleep and wake (external monitors reconnecting after you
  unlock, say), macOS can take a page's GPU drawing surface away, and the wallpaper was left showing a plain
  background (on a spanning theme like Celestial Atlas, a navy screen without its stars). Every theme now notices and
  redraws itself, and Tidewall double-checks each display a few seconds after they wake, unlock or change.
- **What's New**: the Tidewall window has a page of release notes, and after an update the menu bar offers
  "What's New in Tidewall …" until you've looked. When an update is waiting, its notes are shown with
  **Restart to Update**.
- A wallpaper page that reloads (after a GPU reset or a crash) gets your windows again straight away; it used to keep
  ignoring them until one moved.
- **Wind Map works with any arrangement of displays.** With a monitor above your laptop, the map reached past the North
  Pole, the weather service refused it, and the wind stayed "offline" (retrying every minute). Requests the service
  rejects outright now wait hours before trying again, and every display reuses a forecast another one fetched.
- **Changing a display while the wallpaper is paused or resting** no longer leaves it black or half drawn (Koi Reef,
  Lava Lamp, Beach, Wind Tunnel, Ink Map): it redraws at the new size, then pauses again.
- **Model Railway and Garden Plan** stay put when a display switches between HiDPI and native, and Railway no longer
  rebuilds its whole board (roads blinking, trains jumping) on every display change. Its memory use no longer grows
  over days, and it does far less work every frame.
- **Lighter while paused**: Beach and Meadow stop drawing entirely (≈5% CPU → 0.2%); Meadow's butterfly settles when
  your cursor has been still for a while, and the kayak naps between strokes.
- **Celestial Atlas** lines up across displays straight after a change and shows the right minute as soon as it resumes.
- **Desktop widgets** are recognised by every theme on every Mac (Celestial and Model Railway only knew the British
  spelling of Notification Centre).
- Smoother over long uptimes: Koi Reef's caustics no longer jump every 34 minutes, Lava Lamp's light shaft no longer
  snaps every 17, and the Wind Tunnel refreshes its simulation clock while you're away (it degraded after ~2 days).
  The Wind Tunnel also no longer leaks GPU memory when the screen resizes as it loads, and retries a failed start.
- Gallery spreads the collection across 3+ displays instead of hanging the same works twice; Koi Reef recovers from a
  bad frame instead of freezing; Railway's steam puffs keep time at any frame rate.

## [1.0.3]

- **The Tidewall window can be moved again**: drag it by its top edge or the empty top of the sidebar (double-click
  there to zoom, as in any Mac app).
- **Updates live in About** now, next to the version: Check now, Restart to Update, and the Update automatically switch.
- **Pause is remembered** across restarts (including an update installed while the screen is locked), and a wallpaper
  that starts paused still lays itself out around your windows before it freezes.
- **Changing the theme while paused** now shows the new theme straight away (it used to wait until you resumed).
- In the gallery, **Return applies the card you've tabbed to**, and the arrow keys move exactly one row at any width.
- **Plugging a display in or out** updates the open Tidewall window at once.
- The menu bar ticks **every theme that's on a display**; a main display with its own theme reads "Default (…)".
- **Desktop widgets are recognised on every Mac** (by Notification Center's bundle id, not its localised name), so
  they're no longer drawn as ordinary windows in the preview.
- **Open at login** shows when macOS has switched Tidewall off in System Settings ▸ Login Items, and takes you there.
- Two identical monitors are told apart; long display names have a tooltip; the preview can't show a stale frame while
  you browse quickly; switches and theme cards work with VoiceOver; Lava Lamp counts as battery friendly; clearer
  wording for Rest when idle and for the GPU meter while the window is open.

## [1.0.2]

- **Tidewall now updates itself.** It checks GitHub for new versions (at launch and every 6 hours), downloads them in
  the background, verifies each one is a genuine signed Tidewall release, and installs it while your screen is locked.
  Or choose **Restart to Update** in the menu bar. Turn it off in Settings ▸ Updates; **Check for Updates…** is in the
  menu. *Coming from 1.0.1? Download this one by hand and open it: it replaces the running copy and offers to move itself to Applications. Every update after this installs itself.*
- **Opened from Downloads, Tidewall offers to move itself to Applications** (where it can open at login and update
  itself), then carries on from there. It never replaces a newer copy already installed.
- The menu-bar CPU and memory now show what the wallpaper costs; the Tidewall window's own page is listed apart (and
  freed when you close it). Reading GPU use is ~20× cheaper, and the window's meters stop while it's hidden.

## [1.0.1]

- A new menu-bar icon: a window with a tide curling inside it, after the app icon. Clear at menu-bar size in light
  and dark.
- A promo video, in the README and on the release.

## [1.0.0]

The first release as **Tidewall** (formerly Driftland, a fork of Deskland).

### The app
- A real macOS app with its own icon: lives in the menu bar, and in the Dock while its window is open.
- The Tidewall window: every theme with a **live preview** of your own desktop (your screen's shape, your windows,
  Stage Manager and widgets; drag the windows to watch the theme re-flow), variant pickers, per-display themes,
  settings, and what the wallpaper is costing right now. The window's memory is freed when you close it.
- Opening Tidewall again shows the running copy's window instead of starting a second one; the login item follows
  the app if you move it.
- Settings from Driftland are carried over on first launch.

### Themes
- **Model Railway**: a toy railway diorama. Windows become towns with ring roads and houses; one main line loops the
  board with stations and passing loops, branch lines run to outlying villages, country roads cross the line at level
  crossings whose barriers drop for trains. The board redraws only when windows change.
- **Celestial Atlas** shows the sky over the city of your time zone (it was fixed to New Delhi).
- 13 themes in all: Model Railway, Garden Plan, Marauders, Gallery, Ink Map, Celestial Atlas, Snowfall, Lava Lamp,
  Wind Map, Koi Reef, Wind Tunnel, Meadow and Beach.

### Lighter
- All screens share one web process; wallpapers pause after 3 minutes without input and are released to still
  pictures after 10 (or 90 seconds after locking), and come back on the first touch.
