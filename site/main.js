// The page around the live wall (mounted first thing, in index.html, so the map is drawing while the rest loads).
const WALLS = [
  ['inkmap', 'Ink Map', 'very low', 'A pen-and-ink archipelago: every window becomes an island, and a little boat sails to your cursor.'],
  ['railway', 'Model Railway', 'very low', 'A toy railway diorama: windows become towns, and trains run between them.'],
  ['garden', 'Garden Plan', 'very low', "A landscape architect's planting plan: windows become flowerbeds and gardeners tend the paths."],
  ['estate', 'Marauders', 'very low', 'An enchanted castle plan on parchment; footprints follow your cursor.'],
  ['gallery', 'Gallery', 'none', 'A museum wall: every window hangs in a real frame, among public-domain masterpieces.'],
  ['celestial', 'Celestial Atlas', 'none', "Tonight's real sky over your city, as an antique star chart. Windows are black holes."],
  ['courtyard', 'Courtyard', 'low', 'A sunlit courtyard seen from above: your windows cast real shadows from your own sun, the moon and lanterns light it at night, and after dark your pointer is a little light.'],
  ['snow', 'Snowfall', 'low', 'A painted moonlit valley. Snow settles on the tops of your windows.'],
  ['lava', 'Lava Lamp', 'low', 'Soft-body wax with real buoyancy, heat and coalescence, in nine colourways.'],
  ['wind', 'Wind Map', 'medium', 'Live surface wind over your country, on hand-inked relief that follows day and night.'],
  ['reef', 'Koi Reef', 'medium', 'A sunlit lagoon that grows and recedes around your windows; koi and reef fish.'],
  ['beach', 'Beach', 'medium', 'Painted sand and a turquoise sea that laps around your windows.'],
  ['meadow', 'Meadow', 'high', 'A painted meadow that parts around your windows.'],
  ['circuit', 'Circuit Board', 'low', 'A real printed circuit board: windows become chips, and an autorouter wires every part to them, re-routing as you move.'],
  ['marble', 'Marble Run', 'low', 'An engineer\'s drawing of a working marble machine: lifts, spirals, jumps and wheels fill the room round your windows, and rebuild as you move them.'],
  ['moon', 'Moon Surface', 'very low', 'An engraved plate of the Moon in a low morning sun, drifting with the real Moon; your windows are plateaus named in Latin after their apps.'],
  ['tunnel', 'Wind Tunnel', 'high', 'A real fluid simulation: smoke streams past museum-scanned models and around your windows.'],
];
const strip = document.getElementById('strip');
for (const [id, name, cost, line] of WALLS) {
  const f = document.createElement('figure');
  const img = new Image();
  img.src = `shots/${id}.jpg`; img.alt = `${name}, with two windows on it`; img.loading = 'lazy'; img.decoding = 'async';
  const cap = document.createElement('figcaption');
  const top = document.createElement('div'); top.className = 'name';
  const n = document.createElement('b'); n.textContent = name;
  const c = document.createElement('span'); c.textContent = `${cost} cost`;
  top.append(n, c);
  const p = document.createElement('p'); p.textContent = line;
  // every wall runs live behind this page too: try it here
  const t = document.createElement('button'); t.type = 'button'; t.className = 'try'; t.dataset.wall = id; t.dataset.name = name;
  t.addEventListener('click', () => tryWall(id, name));
  cap.append(top, p, t); f.append(img, cap); strip.append(f);
}
const live = document.getElementById('live');
// each button says which wall it is (sixteen "Try it live" read alike to a screen reader)
function markTry(id) {
  for (const b of document.querySelectorAll('.try')) {
    const on = b.dataset.wall === id, name = b.dataset.name;
    b.textContent = on ? 'Behind this page' : 'Try it live'; b.disabled = on; b.classList.toggle('on', on);
    b.setAttribute('aria-label', on ? `${name} is running behind this page` : `Try ${name} live behind this page`);
  }
}
function tryWall(id, name) {
  window.tide.swap(id === 'beach' ? 'flat' : id);
  markTry(id);
  if (live) live.textContent = name;
}
markTry('inkmap');
const step = dir => strip.scrollBy({ left: dir * (strip.firstElementChild.getBoundingClientRect().width + 18), behavior: 'smooth' });
document.getElementById('prev').addEventListener('click', () => step(-1));
document.getElementById('next').addEventListener('click', () => step(1));
strip.addEventListener('keydown', e => {
  if (e.key === 'ArrowRight') { e.preventDefault(); step(1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); step(-1); }
});

const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
// panels move only with a mouse or trackpad, in a window wider than the phone layout (style.css: max-width 760px): on a
// touch screen a drag would fight the scroll (and moving windows isn't what a phone is for), so there they ride the
// page. Followed as it changes: a window resized across 760 px, a tablet's trackpad coming and going.
const narrowQ = matchMedia('(max-width: 760px)'), fineQ = matchMedia('(hover: hover) and (pointer: fine)');
const wall = window.tide;
if (reduce) { let t; addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => wall.update(false), 200); }, { passive: true }); }

const head = document.getElementById('head'), hint = document.getElementById('hint');
const hintDrag = hint.lastChild.textContent;                         // (only the words after the wall's name: `live` is held above)
let panels = null;                                                    // the draggables, while panels can be moved
function setDraggable(on) {
  hint.lastChild.textContent = on ? hintDrag : '. Try another wall below.';
  if (!!panels === on) return;
  if (on) {
    // the hero panel is a window you can move (and focus, and move with the arrow keys)
    head.style.top = ''; head.style.transform = '';
    const r = head.getBoundingClientRect(), hero = head.parentElement.getBoundingClientRect();
    head.style.top = (r.top - hero.top) + 'px'; head.style.transform = 'none';   // (centred with a transform: fix it in pixels)
    head.tabIndex = 0; head.setAttribute('aria-label', 'Drag this panel, or move it with the arrow keys, and the map makes room for it');
    panels = [TW.draggable(head, {
      within: head.parentElement,
      onStart: () => { hint.style.opacity = 0; },
      onMove: () => wall.update(true), onDrop: () => wall.update(false),
    })];
    // the panels below are windows too: moved by their grip (so the film's controls and the walls' strip still work as
    // they look); a double-click on the grip puts one back
    for (const id of ['film', 'walls', 'perf', 'addons', 'end']) {
      const el = document.getElementById(id), grip = el.querySelector('.grip');
      const d = TW.draggable(el, { within: document.body, handle: '.grip', onMove: () => wall.update(true), onDrop: () => wall.update(false) });
      el.style.touchAction = '';                                     // (only the grip takes the pointer: the page still scrolls)
      const back = () => { d.moveTo(0, 0); wall.update(false); };
      grip.addEventListener('dblclick', back);
      panels.push({ moveTo: d.moveTo, get x() { return d.x; }, get y() { return d.y; }, destroy() { d.destroy(); grip.removeEventListener('dblclick', back); } });
    }
  } else {
    // back to the page's own layout: no pixel position, no transform, not a stop for the Tab key
    for (const d of panels) d.destroy();
    panels = null;
    head.style.top = ''; head.style.transform = '';
    head.removeAttribute('tabindex'); head.removeAttribute('aria-label');
  }
}
const follow = () => { setDraggable(!narrowQ.matches && fineQ.matches); wall.update(false); };
narrowQ.addEventListener('change', follow); fineQ.addEventListener('change', follow);
// a resized window: panels moved earlier are kept inside it
let fit = 0;
addEventListener('resize', () => { if (!panels || fit) return; fit = requestAnimationFrame(() => { fit = 0; if (panels) for (const d of panels) d.moveTo(d.x, d.y); wall.update(false); }); });
follow();   // the page has laid out: tell the map where its panels are

// the film plays only while you can see it
const video = document.getElementById('video');
if (!reduce) new IntersectionObserver(([e]) => { if (e.isIntersecting) video.play().catch(() => {}); else video.pause(); }, { threshold: 0.4 }).observe(video);

// the Download button in the corner hands over the file for this computer: the Mac app by default, the Windows
// installer on Windows (the Arm one where the browser says so; the x64 one runs on Arm too, emulated)
{
  const get = document.getElementById('get'), base = 'https://github.com/Keshav-Madhav/tidewall/releases/latest/download/';
  const ua = navigator.userAgentData, win = ua ? ua.platform === 'Windows' : /Windows/.test(navigator.userAgent);
  if (get && win) {
    get.href = base + 'Tidewall-win-x64-Setup.exe';
    if (ua && ua.getHighEntropyValues) ua.getHighEntropyValues(['architecture']).then(v => { if (v.architecture === 'arm') get.href = base + 'Tidewall-win-arm64-Setup.exe'; }).catch(() => {});
  }
}

// Afterglow's trailer, in its guest card: our button over the poster until it's clicked, then the browser's own
// controls, with sound. Nothing plays by itself. When it ends it goes back to the poster and the button.
{
  const film = document.getElementById('ag-video'), play = document.querySelector('.ag-play');
  if (film && play) {
    const box = film.parentElement;
    const rest = () => { box.classList.remove('is-on'); play.inert = false; film.controls = false; };
    rest(); play.hidden = false;
    play.addEventListener('click', () => {
      box.classList.add('is-on'); play.inert = true; film.controls = true; film.muted = false;
      film.play().catch(() => {});                                     // (if it can't start, the controls are there to try again)
      film.focus({ preventScroll: true });                             // the keyboard now drives the video
    });
    film.addEventListener('ended', () => {
      const had = box.contains(document.activeElement);
      if (document.fullscreenElement === film) document.exitFullscreen().catch(() => {});
      film.load(); rest();                                             // back to the poster
      if (had) play.focus({ preventScroll: true });
    });
  }
}
