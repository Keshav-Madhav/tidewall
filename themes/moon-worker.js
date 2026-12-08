// Moon Surface: the engraved plate, drawn off the main thread (a Web Worker with an OffscreenCanvas).
//
// One picture holds the land and tonight's light. The land is one world across every display (world points, seeded by
// the user's seed): maria with drawn shores and even ruling, craters from Copernicus down to craterlets, each hachured
// down its slopes (Lehmann's rule: strokes along the slope, wider where steeper and in shade, each tapering thin-swell-
// thin; a short dense ring on the inner walls, longer sparser strokes outside), a younger crater erasing the lines of
// an older one under it; rilles as a pair of tapered banks.
// The light is swept along the sun's direction with a sun that stands higher the further a place is from the
// terminator: long shadows and black floors near it, short ones under a high sun, none near full Moon (where the plate
// shows albedo instead: darker maria, Copernicus's bright rays). Past the terminator the sun's ray rises over the
// ground, so only the highest rims and peaks still catch it: bare paper in the night, as crescents and points. The
// terminator is a hard edge bent by the relief. Shadows are a close cross-hatch (the darkest ink); the night a lighter
// earthshine of single lines; tone comes from line density only. Everything fine is computed per device pixel or drawn
// as a vector at device resolution, never scaled.
'use strict';
const INK = [27, 22, 16];
const TAU = Math.PI * 2, SUN_A = .28;

/* ---------- hashing and noise ---------- */
function ihash(ix, iy, s) {   // a 2D integer hash of (ix, iy, seed): uint32
  let h = (Math.imul(ix | 0, 0x27d4eb2d) + Math.imul(iy | 0, 0x165667b1) + Math.imul(s | 0, 0x9e3779b1)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h ^= Math.imul(iy | 0, 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return h >>> 0;
}
const hash = (ix, iy, s) => ihash(ix, iy, s) / 4294967296;
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o, s) { let t = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { t += a * vnoise(x * f, y * f, s + i * 1013); a *= .5; f *= 2.03; } return t; }
function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const SIN_N = 4096, SINT = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SINT[i] = Math.sin(i / SIN_N * TAU);
const fsin = a => { let t = a * (SIN_N / TAU); t -= Math.floor(t / SIN_N) * SIN_N; const i = t | 0; return SINT[i] + (SINT[i + 1] - SINT[i]) * (t - i); };

/* ---------- the world ----------
   Placed by fixed world cells, each seeded with a 2D hash of (cell, seed): the same places keep the same craters
   whatever the world's size. A candidate gives way to a bigger one (ties by hash) in its own or a neighbouring cell, so
   a cell's craters depend on its neighbours' candidates only. The world's size only filters which are kept. */
const CELL = 512, HCELL = 900, CELL_TRIES = 320;
let CELLS = null;
// the maria: large organic shapes (a warped low-frequency field; a mare where it passes MARE_T)
const MARE_T = .525;
function cellsFor(S) {
  if (!CELLS || CELLS.S !== S) {
    const sM = (S + 101) | 0, sW = (S + 131) | 0, sV = (S + 151) | 0, R = rng(ihash(7, 7, S));
    const cop = { x: 400 + 380 * R(), y: 300 + 240 * R(), r: 86 + 14 * R() };   // Copernicus: one, young, at a fixed place
    const raw = (x, y) => { const wx = x + 110 * (fbm(x / 330 + 3, y / 330 + 1, 3, sW) - .47), wy = y + 110 * (fbm(x / 330 + 7, y / 330 + 5, 3, sV) - .47);
      const d = Math.hypot(x - cop.x, y - cop.y) / (cop.r * 2.6);
      return fbm(wx / 640, wy / 640, 4, sM) - .16 * Math.exp(-d * d); };   // (highland round Copernicus)
    CELLS = { S, cop, raw, mareAt: (x, y) => raw(x, y) > MARE_T, body: new Map(), hero: new Map(), heroOk: new Map(), bodyOk: new Map(), rille: new Map() };
  }
  return CELLS;
}
// a crater: [x, y, r, depth factor, priority, age (0 old .. 1 fresh), its own seed]
function heroCands(C, i, j) {
  const k = i + ',' + j; let out = C.hero.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x4e3a1)), n = 1 + (R() < .4 ? 1 : 0); out = [];
  for (let q = 0; q < n; q++) { const r = 32 + R() * 28, x = (i + .08 + .84 * R()) * HCELL, y = (j + .08 + .84 * R()) * HCELL, kk = .85 + R() * .15, age = R() * .65, s = (R() * 4294967296) >>> 0;
    if (C.mareAt(x, y) && R() < .6) continue;
    if (Math.hypot(x - C.cop.x, y - C.cop.y) < (C.cop.r + r) * 1.3) continue;
    out.push([x, y, r, kk, r + R() * 1e-3, age, s]); }
  C.hero.set(k, out); return out;
}
function heroesIn(C, i, j) {
  const k = i + ',' + j; let out = C.heroOk.get(k); if (out) return out;
  const near = []; for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) near.push(...heroCands(C, a, b));
  out = heroCands(C, i, j).filter(h => !near.some(o => o !== h && o[4] > h[4] && Math.hypot(o[0] - h[0], o[1] - h[1]) < (o[2] + h[2]) * 1.9));
  C.heroOk.set(k, out); return out;
}
function bodyCands(C, i, j) {
  const k = i + ',' + j; let out = C.body.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x2545F491)); out = [];
  for (let q = 0; q < CELL_TRIES; q++) {
    // a real size range: a power law from craterlets of a point and a bit up to the size of a small hero
    const r = Math.min(30, 1.5 * Math.pow(1 - R(), -1 / 1.45)), cx = (i + R()) * CELL, cy = (j + R()) * CELL, a = R(), kk = .7 + R() * .3, age = R(), t = R(), s = (R() * 4294967296) >>> 0;
    if (a < .88 && C.mareAt(cx, cy)) continue;                           // the maria are smooth: few craters
    if (Math.hypot(cx - C.cop.x, cy - C.cop.y) < C.cop.r * 1.3 + r) continue;   // nothing on Copernicus's floor or walls
    out.push([cx, cy, r, kk, r + t * 1e-3, age, s]);
  }
  C.body.set(k, out); return out;
}
function bodyIn(C, i, j) {
  const k = i + ',' + j; let out = C.bodyOk.get(k); if (out) return out;
  const big = [], heroes = [];
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) for (const c of bodyCands(C, a, b)) if (c[2] > 6) big.push(c);
  const h0 = Math.floor((i * CELL - 140) / HCELL), h1 = Math.floor(((i + 1) * CELL + 140) / HCELL), v0 = Math.floor((j * CELL - 140) / HCELL), v1 = Math.floor(((j + 1) * CELL + 140) / HCELL);
  for (let b = v0; b <= v1; b++) for (let a = h0; a <= h1; a++) heroes.push(...heroesIn(C, a, b));
  out = [];
  for (const c of bodyCands(C, i, j)) {
    if (heroes.some(h => Math.hypot(h[0] - c[0], h[1] - c[1]) < h[2] * .92 + c[2] * (c[2] > 6 ? 1 : -.5))) continue;   // (nothing new inside a hero but craterlets)
    if (c[2] > 6 && big.some(o => o !== c && o[4] > c[4] && Math.hypot(o[0] - c[0], o[1] - c[1]) < (o[2] + c[2]) * .9)) continue;
    out.push(c);
  }
  C.bodyOk.set(k, out); return out;
}
function rilleIn(C, i, j) {   // a winding valley across a mare (most hero cells that have one)
  const k = i + ',' + j; if (C.rille.has(k)) return C.rille.get(k);
  const R = rng(ihash(i, j, C.S ^ 0x7111e)); let pts = null;
  if (R() < .75) {
    let best = null;
    for (let t = 0; t < 40; t++) { const x = (i + .1 + .8 * R()) * HCELL, y = (j + .1 + .8 * R()) * HCELL, v = C.raw(x, y); if (!best || v > best[2]) best = [x, y, v]; }
    if (best[2] > MARE_T + .02) {
      const ang = R() * TAU, len = 260 + R() * 200, f1 = 12 + R() * 7, a1 = 22 + R() * 14, p1 = R() * TAU, f2 = 7 + R() * 4, p2 = R() * TAU;
      const ca = Math.cos(ang), sa = Math.sin(ang), n = Math.ceil(len / 2); pts = new Float32Array(2 * (n + 1)); pts.cx = best[0]; pts.cy = best[1];
      for (let q = 0; q <= n; q++) { const s = q / n, al = len * (s - .5) + 10 * Math.sin(s * f2 + p2), of = a1 * Math.sin(s * f1 + p1) * Math.sin(s * Math.PI);
        pts[2 * q] = best[0] + ca * al - sa * of; pts[2 * q + 1] = best[1] + sa * al + ca * of; }
    }
  }
  C.rille.set(k, pts); return pts;
}
let WORLD = null;
function world(m) {
  const S = m.seed >>> 0, x0 = m.OX - 200, y0 = m.OY - 200, x1 = m.OX + m.SW + 200, y1 = m.OY + m.SH + 200;
  const key = [S, Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), Math.round(m.uw), Math.round(m.uh)].join('|');
  if (WORLD && WORLD.key === key) return WORLD;
  const C = cellsFor(S), inWorld = c => c[0] >= 0 && c[1] >= 0 && c[0] <= m.uw && c[1] <= m.uh, reach = c => c[0] + c[2] * 2.4 > x0 && c[0] - c[2] * 2.4 < x1 && c[1] + c[2] * 2.4 > y0 && c[1] - c[2] * 2.4 < y1;
  const cr = [];
  const cp = C.cop, cop = [cp.x, cp.y, cp.r, 1, 999, 1, ihash(3, 3, S)];
  if (inWorld(cop) && reach(cop)) cr.push(cop);
  for (let b = Math.floor((y0 - 180) / HCELL); b <= Math.floor((y1 + 180) / HCELL); b++) for (let a = Math.floor((x0 - 180) / HCELL); a <= Math.floor((x1 + 180) / HCELL); a++)
    for (const h of heroesIn(C, a, b)) if (inWorld(h) && reach(h)) cr.push(h);
  for (let b = Math.floor((y0 - 100) / CELL); b <= Math.floor((y1 + 100) / CELL); b++) for (let a = Math.floor((x0 - 100) / CELL); a <= Math.floor((x1 + 100) / CELL); a++)
    for (const c of bodyIn(C, a, b)) if (inWorld(c) && reach(c)) cr.push(c);
  // oldest first: a younger crater is drawn over (and erases) an older one
  cr.sort((p, q) => p[5] - q[5] || p[4] - q[4]);
  const rilles = [];
  for (let b = Math.floor((y0 - 600) / HCELL); b <= Math.floor((y1 + 600) / HCELL); b++) for (let a = Math.floor((x0 - 600) / HCELL); a <= Math.floor((x1 + 600) / HCELL); a++) {
    const r = rilleIn(C, a, b); if (r && r.cx >= 0 && r.cy >= 0 && r.cx <= m.uw && r.cy <= m.uh) rilles.push(r); }
  return WORLD = { key, cr, rilles, C, S, cop: inWorld(cop) ? cop : null };
}

/* ---------- a crater's shape ---------- */
function craterShape(c) {
  const [, , r, kk, , age, s] = c, R = rng(s), cop = c[4] === 999;
  const D = (r < 10 ? .05 + r / 50 : Math.min(1.15, .14 + r / 78)) * kk * (.5 + .5 * age), rimH = D * (.24 + .1 * age), rimW = .07 + .1 * (1 - age);
  const floor = r >= 12 ? .3 + .2 * Math.min(1, r / 60) : 0, terr = cop ? 3 : r >= 30 ? 2 : r >= 22 && R() < .5 ? 1 : 0;
  const peaks = [];
  const np = cop ? 4 + (R() < .5 ? 1 : 0) : r >= 30 ? 2 + Math.floor(R() * 2) : r >= 14 ? 1 : 0;
  for (let q = 0; q < np; q++) { const a = R() * TAU, d = q === 0 && !cop ? R() * .05 : (.05 + .11 * R()), h = D * (.18 + .14 * R()) * (cop ? 1.25 : 1);
    peaks.push([Math.cos(a) * d * r, Math.sin(a) * d * r, h, r * (.026 + .02 * R())]); }
  return { r, D, rimH, rimW, floor, terr, peaks, age, R };
}

/* ---------- this display's stretch of land, 1 pt a cell (with a margin: shadows reach across the edge) ---------- */
const MARGIN = 80;
let TCACHE = null;
function terrain(m, W) {
  const gx0 = Math.floor(m.OX - MARGIN), gy0 = Math.floor(m.OY - MARGIN), GW = Math.ceil(m.SW + 2 * MARGIN) + 2, GH = Math.ceil(m.SH + 2 * MARGIN) + 2;
  const key = W.key + '|' + gx0 + ',' + gy0 + ',' + GW + ',' + GH;
  if (TCACHE && TCACHE.key === key) return TCACHE;
  TCACHE = null;
  const S = W.S, sB = (S + 202) | 0;
  // the maria's field on a coarse lattice (smooth at this scale; the shore is found on it by interpolation)
  const MC = 6, MW = Math.ceil(GW / MC) + 2, MH = Math.ceil(GH / MC) + 2, raw = new Float32Array(MW * MH), broad = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const x = gx0 + i * MC, y = gy0 + j * MC; raw[j * MW + i] = W.C.raw(x, y); broad[j * MW + i] = .06 * fbm(x / 300, y / 300, 3, sB); }
  const he = new Float32Array(GW * GH), cover = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) { const fy = y / MC, j = Math.floor(fy), ty = fy - j;
    for (let x = 0; x < GW; x++) { const fx = x / MC, i = Math.floor(fx), tx = fx - i, k = j * MW + i;
      he[y * GW + x] = (broad[k] * (1 - tx) + broad[k + 1] * tx) * (1 - ty) + (broad[k + MW] * (1 - tx) + broad[k + MW + 1] * tx) * ty; } }
  // craters: bowls; bigger ones with flat floors, terraced walls and central peaks; old ones softened
  for (const c of W.cr) {
    const [cx, cy] = c, sh = craterShape(c), r = sh.r, R2 = r * 2.2;
    const x0 = Math.max(0, Math.floor(cx - R2 - gx0)), x1 = Math.min(GW - 1, Math.ceil(cx + R2 - gx0)), y0 = Math.max(0, Math.floor(cy - R2 - gy0)), y1 = Math.min(GH - 1, Math.ceil(cy + R2 - gy0));
    if (x0 > x1 || y0 > y1) continue;
    const { D, rimH, rimW, floor, terr, peaks } = sh, fl = -D * .85;
    for (let y = y0; y <= y1; y++) {
      const dy = gy0 + y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = gx0 + x - cx, d = Math.sqrt(dx * dx + dy * dy) / r; if (d > 2.2) continue;
        const e = (d - 1) / (d < 1 ? rimW : rimW * 3.2), ring = rimH * Math.exp(-e * e);
        let v;
        if (d < 1) {
          if (!floor) v = -D * (1 - d * d);
          else { let s = Math.pow(smooth(floor, 1, d), 1.7);   // (a wall steepening toward the crest)
            if (terr) { const t = s * (terr + 1), f = Math.floor(t); s = (f + smooth(.25, .75, t - f)) / (terr + 1); }
            v = fl + D * .85 * s; }
          for (const [px, py, ph, pw] of peaks) { const qx = dx - px, qy = dy - py, q = (qx * qx + qy * qy) / (pw * pw); if (q < 9) v += ph * Math.exp(-q); }
          v += ring; cover[y * GW + x] = 1;
        } else v = ring + rimH * .38 * (2.2 - d) / 1.2 * Math.exp(-(d - 1) * 1.9);
        he[y * GW + x] += v;
      }
    }
  }
  return TCACHE = { key, gx0, gy0, GW, GH, he, cover, raw, MC, MW, MH, strokes: new Map() };
}
function heAt(T, wx, wy) {
  let x = wx - T.gx0, y = wy - T.gy0;
  x = x < 0 ? 0 : x > T.GW - 1.001 ? T.GW - 1.001 : x; y = y < 0 ? 0 : y > T.GH - 1.001 ? T.GH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.GW + i, h = T.he;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + T.GW] * (1 - tx) + h[k + T.GW + 1] * tx) * ty;
}
function rawAt(T, wx, wy) {
  let x = (wx - T.gx0) / T.MC, y = (wy - T.gy0) / T.MC;
  x = x < 0 ? 0 : x > T.MW - 1.001 ? T.MW - 1.001 : x; y = y < 0 ? 0 : y > T.MH - 1.001 ? T.MH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.MW + i, a = T.raw;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + T.MW] * (1 - tx) + a[k + T.MW + 1] * tx) * ty;
}

/* ---------- the engraving's strokes (depend on the land and the sun's side only: kept for every light) ---------- */
// a tapered stroke from (ax, ay) to (bx, by): thin, swelling to w a little past its start, thin again
function lens(p, ax, ay, bx, by, w) {
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w * .5, ny = dx / l * w * .5;
  const m1x = ax + dx * .3, m1y = ay + dy * .3, m2x = ax + dx * .62, m2y = ay + dy * .62;
  p.moveTo(ax, ay); p.lineTo(m1x + nx, m1y + ny); p.lineTo(m2x + nx * .7, m2y + ny * .7); p.lineTo(bx, by); p.lineTo(m2x - nx * .7, m2y - ny * .7); p.lineTo(m1x - nx, m1y - ny); p.closePath();
}
function strokes(m, W, T, side, DW, DH) {
  const key = side + '|' + m.K + '|' + DW + 'x' + DH;
  if (T.strokes.has(key)) return T.strokes.get(key);
  const K = m.K, cv = new OffscreenCanvas(DW, DH), x = cv.getContext('2d');
  x.setTransform(K, 0, 0, K, -Math.round(m.OX * K), -Math.round(m.OY * K)); x.fillStyle = '#000'; x.strokeStyle = '#000'; x.lineCap = 'round';
  const SUN = [-side * Math.cos(SUN_A), -Math.sin(SUN_A)], minW = .7 / K;
  const vx0 = m.OX - 4, vy0 = m.OY - 4, vx1 = m.OX + m.SW + 4, vy1 = m.OY + m.SH + 4;
  const fillW = (p, a) => { x.globalAlpha = a; x.fill(p); };
  // lens strokes thinner than ~0.7 device px are drawn at that and lighter (sub-pixel lines read as grey fuzz)
  const W2 = w => w < minW ? minW : w, A2 = w => w < minW ? w / minW : 1;
  for (const c of W.cr) {
    const [cx, cy] = c, sh = craterShape(c), r = sh.r, R = sh.R, reachR = r * (r < 3.2 ? 1.4 : 1.75);
    if (cx + reachR < vx0 || cx - reachR > vx1 || cy + reachR < vy0 || cy - reachR > vy1) continue;
    const life = .55 + .45 * sh.age;                          // old craters: softer, lighter
    // a younger crater erases the lines of an older one beneath it
    x.globalCompositeOperation = 'destination-out'; x.globalAlpha = 1; x.beginPath(); x.arc(cx, cy, r * (r < 3.2 ? 1.25 : 1.35), 0, TAU); x.fill();
    x.globalCompositeOperation = 'source-over';
    if (r < 3.2) {   // a craterlet: a pit, its shaded inner wall a crescent, the far rim a hair
      const p = new Path2D(), a0 = Math.atan2(SUN[1], SUN[0]);
      p.arc(cx, cy, r * .9, a0 - 1.2, a0 + 1.2); p.arc(cx + SUN[0] * r * .35, cy + SUN[1] * r * .35, r * .62, a0 + 1.0, a0 - 1.0, true); p.closePath();
      fillW(p, .55 * life);
      x.lineWidth = Math.max(minW, .3); x.globalAlpha = .45 * life; x.beginPath(); x.arc(cx, cy, r, a0 + Math.PI - 1.3, a0 + Math.PI + 1.3); x.stroke();
      continue;
    }
    const inner = new Path2D(), outer = new Path2D(), heavy = new Path2D();
    const sc = Math.min(1, .55 + r / 45), terr = sh.terr;
    // the inner walls: a short dense ring (terraced: a ring per step), heaviest on the wall that faces from the sun
    const bands = terr ? Array.from({ length: terr + 1 }, (_, b) => { const f = sh.floor, top = 1 - b * (1 - f) / (terr + 1); return [top, top - (1 - f) / (terr + 1) * .78]; }) : [[1, sh.floor ? sh.floor + (1 - sh.floor) * .15 : .5]];
    for (const [d0, d1] of bands) {
      const rr = r * d0, n = Math.max(10, Math.round(TAU * rr / (r < 8 ? 1.9 : 1.6)));
      const lower = d0 < .99;   // (a terrace below the top: lighter)
      for (let q = 0; q < n; q++) {
        const a = (q + (R() - .5) * .35) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), sh0 = Math.max(0, ux * SUN[0] + uy * SUN[1]), shade = Math.pow(sh0, 1.3);   // (this wall's face looks away from the sun)
        if (shade < .15 && R() < .7) continue;                      // the lit wall: a few hairs
        if (lower && (shade < .3 || R() < .3)) continue;           // (a lower terrace: only where the wall is in shade, a step in it)
        const len = (d0 - d1) * (sh.floor && !terr ? .5 + .25 * R() : .75 + .3 * R()) * (.7 + .3 * shade), w = (.1 + .95 * shade) * sc * life * (lower ? .55 : 1), sx = cx + ux * rr, sy = cy + uy * rr, ex = cx + ux * r * (d0 - len), ey = cy + uy * r * (d0 - len);
        lens(shade > .4 ? heavy : inner, sx, sy, ex, ey, W2(w));
      }
    }
    // the outer slopes: longer, sparser strokes running down and away, heavier on the side turned from the sun
    const no = Math.max(8, Math.round(TAU * r / (r < 8 ? 3.2 : 3.6)));
    for (let q = 0; q < no; q++) {
      const a = (q + (R() - .5) * .8) / no * TAU, ux = Math.cos(a), uy = Math.sin(a), shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1]));
      if (shade < .12 || R() > shade * shade * 1.1) continue;   // (none on the side lit by the sun)
      const d0 = 1.06 + .08 * R(), len = (r < 8 ? .22 : .28) * (.5 + .8 * R()) * (.6 + .6 * shade), w = (.1 + .42 * shade) * sc * life;
      lens(outer, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2(w));
    }
    // central peaks: small hachured cones
    for (const [px, py, ph, pw] of sh.peaks) {
      const n = 7 + Math.round(pw * 1.2), L = Math.max(1.4, pw * 1.6);
      for (let q = 0; q < n; q++) { const a = (q + R() * .5) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1]));
        if (shade < .2 && R() < .8) continue;
        const LL = L * (.55 + .6 * shade);
        lens(shade > .4 ? heavy : inner, cx + px + ux * LL * .12, cy + py + uy * LL * .12, cx + px + ux * LL, cy + py + uy * LL, W2((.15 + .65 * shade) * sc)); }
    }
    fillW(outer, .45 * life); fillW(inner, .48 * life); fillW(heavy, .88 * life);
    // the crest of the far rim, a hair (it catches the sun)
    const far = Math.atan2(-SUN[1], -SUN[0]);
    x.lineWidth = Math.max(minW, .32 * sc); x.globalAlpha = .55 * life; x.beginPath(); x.arc(cx, cy, r * 1.01, far - 1.25, far + 1.25); x.stroke();
  }
  // rilles: a pair of banks, tapered at both ends; the bank whose inner slope faces from the sun hachured into the trough
  for (const pts of W.rilles) {
    const n = pts.length / 2; if (n < 3) continue;
    const bankL = [], bankR = [];
    for (let q = 0; q < n; q++) {
      const s = q / (n - 1), w = 2.6 * Math.pow(Math.sin(Math.PI * s), .6), i0 = Math.max(0, q - 1), i1 = Math.min(n - 1, q + 1);
      let tx = pts[2 * i1] - pts[2 * i0], ty = pts[2 * i1 + 1] - pts[2 * i0 + 1]; const l = Math.hypot(tx, ty) || 1; tx /= l; ty /= l;
      const nx = -ty, ny = tx, px = pts[2 * q], py = pts[2 * q + 1];
      bankL.push([px + nx * w, py + ny * w, nx, ny, w]); bankR.push([px - nx * w, py - ny * w, -nx, -ny, w]);
    }
    const hp = new Path2D(), lp = new Path2D();
    for (const bank of [bankL, bankR]) {
      // the bank: a line that swells and thins with the valley (thinner where it faces the sun)
      const a = [], b = [];
      for (let q = 0; q < n; q++) { const [px, py, nx, ny, w] = bank[q], shade = Math.max(0, -(nx * SUN[0] + ny * SUN[1])), lw = Math.max(minW * .5, (.12 + .26 * shade) * (w / 2.6));
        a.push([px + nx * lw, py + ny * lw]); b.push([px - nx * lw, py - ny * lw]); }
      lp.moveTo(a[0][0], a[0][1]); for (const [px, py] of a) lp.lineTo(px, py); for (let q = b.length - 1; q >= 0; q--) lp.lineTo(b[q][0], b[q][1]); lp.closePath();
      for (let q = 1; q < n - 1; q += 2) { const [ax, ay, nx, ny, w] = bank[q], shade = Math.max(0, -(nx * SUN[0] + ny * SUN[1]));
        if (shade > .2 && w > .6) lens(hp, ax, ay, ax - nx * w * .95, ay - ny * w * .95, W2((.2 + .45 * shade) * (w / 2.6))); }
    }
    fillW(lp, .6); fillW(hp, .75);
  }
  // the maria's shores: one engraved line along the field's contour (marching squares on its lattice)
  const sp = new Path2D(), { raw, MW, MH, MC } = T, gx = i => T.gx0 + i * MC, gy = j => T.gy0 + j * MC;
  for (let j = 0; j < MH - 1; j++) for (let i = 0; i < MW - 1; i++) {
    const a = raw[j * MW + i] - MARE_T, b = raw[j * MW + i + 1] - MARE_T, c = raw[(j + 1) * MW + i + 1] - MARE_T, d = raw[(j + 1) * MW + i] - MARE_T;
    const pts = [];
    if ((a > 0) !== (b > 0)) pts.push([gx(i) + MC * a / (a - b), gy(j)]);
    if ((b > 0) !== (c > 0)) pts.push([gx(i + 1), gy(j) + MC * b / (b - c)]);
    if ((c > 0) !== (d > 0)) pts.push([gx(i) + MC * (1 - c / (c - d)), gy(j + 1)]);
    if ((d > 0) !== (a > 0)) pts.push([gx(i), gy(j) + MC * (1 - d / (d - a))]);
    if (pts.length >= 2) { sp.moveTo(pts[0][0], pts[0][1]); sp.lineTo(pts[1][0], pts[1][1]); if (pts.length === 4) { sp.moveTo(pts[2][0], pts[2][1]); sp.lineTo(pts[3][0], pts[3][1]); } }
  }
  x.globalAlpha = .5; x.lineWidth = Math.max(minW, .36); x.stroke(sp);
  x.globalAlpha = 1;
  // the alpha is all the per-pixel pass needs
  const d = x.getImageData(0, 0, DW, DH).data, a = new Uint8Array(DW * DH);
  for (let i = 0, o = 3; i < a.length; i++, o += 4) a[i] = d[o];
  // the night's drawing: outlines only
  x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, DW, DH); x.setTransform(K, 0, 0, K, -Math.round(m.OX * K), -Math.round(m.OY * K));
  const ol = new Path2D();
  for (const c of W.cr) { const [cx, cy, r] = c; if (r < 2.2 || cx + r < vx0 || cx - r > vx1 || cy + r < vy0 || cy - r > vy1) continue; ol.moveTo(cx + r, cy); ol.arc(cx, cy, r, 0, TAU); }
  x.lineWidth = Math.max(minW, .4); x.globalAlpha = 1; x.stroke(ol); x.stroke(sp);
  const d2 = x.getImageData(0, 0, DW, DH).data, ao = new Uint8Array(DW * DH);
  for (let i = 0, o = 3; i < ao.length; i++, o += 4) ao[i] = d2[o];
  const out = { a, ao };
  if (T.strokes.size > 1) T.strokes.clear();
  T.strokes.set(key, out); return out;
}

/* ---------- engraved line families: analytic, per pixel ----------
   Lines run along (dx, dy); u is the distance across them. Line k sits at k·p, moved by its own small offset and a slow
   wander (never more than 0.2 p). Coverage is the overlap of the line's band with a pixel-wide box. Each line also has
   a random number (T) for where it starts or changes weight: an engraver's lines end at staggered points. */
const FW = 1.2;
function family(dx, dy, p, s, U0, U1) {
  const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  const k0 = Math.floor(U0 / p) - 2, n = Math.ceil(U1 / p) + 2 - k0 + 1;
  const J = new Float32Array(n), A = new Float32Array(n), O = new Float32Array(n), PH = new Float32Array(n), T = new Float32Array(n), T2 = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = k0 + i; J[i] = (hash(k, 1, s) - .5) * .22 * p; A[i] = (.03 + .05 * hash(k, 2, s)) * p; O[i] = TAU / (110 + 220 * hash(k, 3, s)); PH[i] = hash(k, 4, s) * TAU; T[i] = hash(k, 5, s); T2[i] = hash(k, 6, s); }
  return { dx, dy, nx: dy, ny: -dx, p, k0, n, J, A, O, PH, T, T2 };
}
const uRange = (dx, dy, x0, y0, x1, y1) => { const l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l, us = [x0 * nx + y0 * ny, x1 * nx + y0 * ny, x0 * nx + y1 * ny, x1 * nx + y1 * ny]; return [Math.min(...us), Math.max(...us)]; };
// coverage of the two nearest lines. Each line is wide (wA) where dT passes its own threshold (lo + span·T), else
// thin (wB); with gate, a thin line is only there if gate passes its second number (the night's second family)
function coverW(F, X, Y, dT, lo, span, wA, wB, gate) {
  const u = X * F.nx + Y * F.ny, t = X * F.dx + Y * F.dy, kf = u / F.p, k = Math.round(kf), i = k - F.k0;
  if (i < 1 || i >= F.n - 1) return 0;
  const hf = FW * .5; let c = 0;
  for (let q = 0; q < 2; q++) {
    const j = q === 0 ? i : kf > k ? i + 1 : i - 1;
    const w = dT > lo + span * F.T[j] ? wA : gate < 0 || gate > F.T2[j] ? wB : 0; if (w <= 0) continue;
    const d = u - ((j + F.k0) * F.p + F.J[j] + F.A[j] * fsin(t * F.O[j] + F.PH[j])), a = (d - w * .5 > -hf ? d - w * .5 : -hf), b = (d + w * .5 < hf ? d + w * .5 : hf); if (b > a) c += b - a;
  }
  return c >= FW ? 1 : c / FW;
}

/* ---------- the paper ---------- */
let GRAIN = null;
function grain() {
  if (GRAIN) return GRAIN;
  GRAIN = new Float32Array(65536);
  const P = 64, sc = P / 256;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const fx = x * sc, fy = y * sc, xi = Math.floor(fx), yi = Math.floor(fy), xf = fx - xi, yf = fy - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi % P, yi % P, 77), b = hash((xi + 1) % P, yi % P, 77), c = hash(xi % P, (yi + 1) % P, 77), d = hash((xi + 1) % P, (yi + 1) % P, 77);
    GRAIN[y * 256 + x] = (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v - .5) * 4 + (hash(x, y, 78) - .5) * 1.6;
  }
  return GRAIN;
}

/* ---------- the plate: the land under tonight's light ---------- */
function plate(m) {
  const t0 = performance.now(), K = m.K, side = m.side, DW = Math.round(m.SW * K), DH = Math.round(m.SH * K);
  const W = world(m), tA = performance.now(), T = terrain(m, W), tB = performance.now();
  const ST = strokes(m, W, T, side, DW, DH), tC = performance.now();
  const OXd = Math.round(m.OX * K), OYd = Math.round(m.OY * K), S = W.S;
  const A = m.A || 0, NEW = m.newness || 0, kap = m.kappa;
  const termX = wy => { const v = m.uh > 0 ? (wy - m.uh / 2) / (m.uh / 2) : 0; return m.X0 + m.c * (1 - v * v); };
  const dTat = (wx, wy) => side > 0 ? termX(wy) - wx : wx - termX(wy);   // > 0: on the sun's side of the terminator (points)

  // the light: swept along lines running away from the sun, keeping the horizon. The sun's ray climbs by t per point,
  // and t grows with the distance from the terminator (the sun higher); past it t turns negative (the ray rises over
  // the ground: only what stands high enough is still lit)
  const sh = new Uint8Array(DW * DH), q = Math.tan(SUN_A), MK = Math.ceil(64 * K), stepPt = Math.hypot(1, q) / K, boost = A * 2;
  const span = DW + MK;
  for (let y0 = -Math.ceil(q * span) - 1; y0 < DH; y0++) {
    let hz = -1e9, hp = -1e9, started = false;
    for (let i = 0; i < span; i++) {
      const x = side > 0 ? i - MK : DW - 1 + MK - i, y = y0 + q * i;
      if (y < -MK || y > DH + MK) { started = false; continue; }
      const wx = m.OX + (x + .5) / K, wy = m.OY + (y + .5) / K, dT = dTat(wx, wy), h = heAt(T, wx, wy);
      if (!started) { started = true; hz = dT < 0 ? kap * dT * dT * .5 : -1e9; hp = -1e9; }   // (a line that starts in the night starts under the risen ray)
      const t = kap * dT + boost;
      hz = (hz > hp ? hz : hp) - t * stepPt;
      if (x >= 0 && x < DW) { const yy = Math.round(y); if (yy >= 0 && yy < DH) {
        const eps = Math.abs(t) * stepPt + (hp > -1e8 ? Math.abs(h - hp) : 0) + 1e-6, s = (hz - h) / eps;   // (edge: about a device pixel)
        if (s > 0) sh[yy * DW + x] = s >= 1 ? 255 : s * 255; } }
      hp = h;
    }
  }
  const tD = performance.now();

  // the neatline: nothing is engraved in the plate's margin
  const margins = m.margins || [];
  // line families: the shadows' close cross-hatch and the night's single lines share the first
  const box = [OXd - 4, OYd - 4, OXd + DW + 4, OYd + DH + 4], fine = K >= 1.5;
  const P1 = fine ? 3.4 : 4.4, P2 = fine ? 4.1 : 5.2;
  const F1 = family(side * .36, 1, P1, S + 707, ...uRange(side * .36, 1, ...box)), F2 = family(side * .9, -1, P2, S + 717, ...uRange(side * .9, -1, ...box));
  const wS1 = fine ? 2.25 : 2.9, wN1 = fine ? 1.0 : 1.25, wS2 = fine ? 2.0 : 2.5, wN2 = fine ? .85 : 1.05;
  // Copernicus's rays (in the albedo of a high sun)
  const cop = W.cop, rays = [];
  if (A > 0 && cop) { const R = rng(ihash(5, 5, S)); for (let i = 0; i < 16; i++) { const a = R() * TAU; rays.push([Math.cos(a), Math.sin(a), 5 + 9 * R(), cop[2] * (2.6 + 4.5 * R()), R() * 9]); } }
  const rayAt = (wx, wy) => {
    const dx = wx - cop[0], dy = wy - cop[1], d2 = dx * dx + dy * dy, r = cop[2];
    if (d2 < r * r * 1.3 || d2 > r * r * 52) return 0; const d = Math.sqrt(d2); let v = 0;
    for (let i = 0; i < rays.length; i++) { const [cx, cy, w, L, ph] = rays[i], along = dx * cx + dy * cy; if (along <= 0 || along > L) continue;
      const across = (dx * cy - dy * cx) / (w * (.6 + .4 * d / L)); if (across > 3 || across < -3) continue;
      const e = Math.exp(-across * across) * (1 - smooth(L * .55, L, d)) * (.65 + .35 * fsin(d / 37 + ph)); if (e > v) v = e; }
    return v > 0 ? Math.min(1, v * 1.3 * smooth(r * 1.15, r * 1.5, d)) : 0;
  };
  const G = grain(), RP = Math.max(2.1 * K, 3.4), sF = (S + 505) | 0;
  const isRule = Y => { const a = Y / RP + .12 * vnoise(Y / 13, 0, S + 606), b = (Y - 1) / RP + .12 * vnoise((Y - 1) / 13, 0, S + 606); return Math.floor(a) !== Math.floor(b); };
  const ruleA = Math.min(.5, (.068 * RP) * (1 + .7 * A));   // even ruling over the maria (darker under a high sun: their albedo)
  const out = new OffscreenCanvas(DW, DH), x = out.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.globalCompositeOperation = 'source-over';
  const SA = ST.a, SO = ST.ao, BAND = 128, nightA = .36 + .26 * NEW, stip = .03 * A;
  const rowOut = new Uint8Array(DW);
  for (let by = 0; by < DH; by += BAND) {
    const bh = Math.min(BAND, DH - by), img = x.createImageData(DW, bh), d = img.data;
    for (let ry = 0; ry < bh; ry++) {
      const py = by + ry, Y = py + OYd, wy = m.OY + (py + .5) / K, rule = isRule(Y), tx = termX(wy);
      rowOut.fill(0);
      for (const g of margins) if (wy >= g[1] && wy < g[3]) { const a = Math.max(0, Math.floor((g[0] - m.OX) * K)), b = Math.min(DW, Math.ceil((g[2] - m.OX) * K)); for (let i = a; i < b; i++) rowOut[i] = 1; }
      const gyy = Math.min(T.GH - 1, Math.max(0, Math.round(wy - T.gy0)));
      let o = ry * DW * 4;
      for (let px = 0; px < DW; px++, o += 4) {
        const X = px + OXd, g0 = G[((Y & 255) << 8) | (X & 255)], r0 = 241 + g0, g1 = 233 + g0, b0 = 214 + g0 * .9;
        if (rowOut[px]) { d[o] = r0; d[o + 1] = g1; d[o + 2] = b0; d[o + 3] = 255; continue; }
        const wx = m.OX + (px + .5) / K, dT = side > 0 ? tx - wx : wx - tx;
        let ink = 0;
        const ray = rays.length ? rayAt(wx, wy) : 0;
        if (rule || stip) {
          const mr = rawAt(T, wx, wy) - MARE_T;
          if (mr > 0) { if (rule && !T.cover[gyy * T.GW + Math.min(T.GW - 1, Math.max(0, Math.round(wx - T.gx0)))]) ink = ruleA * Math.min(1, mr * 400) * (1 - .85 * ray); }
          else if (stip && hash(X, Y, 919) < stip * (1 - ray)) ink = .45;   // (a high sun: the highlands' faint stipple, cleared by the rays)
        }
        const s = sh[py * DW + px] / 255 * (1 - A), night = dT < 0;
        // the engraving: in the night (unlit, past the terminator) only faint outlines, no shading from a sun that isn't there
        let sa = SA[py * DW + px] / 255;
        if (s > 0 && night) sa = sa * (1 - s) + SO[py * DW + px] / 255 * .3 * s;
        if (sa) { sa *= (1 - .62 * A) * (1 - .8 * ray); ink = ink + sa - ink * sa; }
        if (s > 0) {
          // unlit: a cast shadow (close cross-hatch, the darkest ink) or the night (an earthshine of single lines). An
          // engraver's lines change at staggered points, not at a line: each line has its own place to thin or end
          // (just past the terminator the night is as dark as the shadows that run into it, and its lines thin as they
          // go, over the first fifty points or so: an engraver's swelling line, no straight cut through a crater whose
          // floor is in shadow; deeper in, the earthshine's single light lines)
          const e = dT >= 0 ? 1 : dT <= -52 ? 0 : Math.pow(1 + dT / 52, 1.4);
          const a1 = coverW(F1, X, Y, 1, 0, 0, wN1 * nightA / .96 + (wS1 - wN1 * nightA / .96) * e, 0, -1);
          const a2 = coverW(F2, X, Y, 1, 0, 0, Math.max(wS2 * e, NEW > 0 ? wN2 * .33 * NEW / .9 : 0), 0, -1);
          const u = 1 - (1 - .96 * a1) * (1 - .9 * a2), us = u * s;
          ink = ink + us - ink * us;
        }
        d[o] = r0 + (INK[0] - r0) * ink; d[o + 1] = g1 + (INK[1] - g1) * ink; d[o + 2] = b0 + (INK[2] - b0) * ink; d[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, by);
  }
  const tE = performance.now();
  // the neatlines, round the world's outer edges (snapped to device pixels)
  x.strokeStyle = `rgba(${INK},.9)`;
  for (const r of m.rules || []) {
    const lw = Math.max(1, Math.round(r.w * K)), off = (lw & 1) ? .5 : 0, sx = v => Math.round(v * K - OXd) + off, sy = v => Math.round(v * K - OYd) + off;
    x.lineWidth = lw; x.beginPath();
    if (r.y0 === r.y1) { x.moveTo(Math.round(r.x0 * K - OXd), sy(r.y0)); x.lineTo(Math.round(r.x1 * K - OXd), sy(r.y1)); }
    else { x.moveTo(sx(r.x0), Math.round(r.y0 * K - OYd)); x.lineTo(sx(r.x1), Math.round(r.y1 * K - OYd)); }
    x.stroke();
  }
  const bitmap = out.transferToImageBitmap();
  return { plate: true, gen: m.gen, side, K, bitmap, ms: Math.round(performance.now() - t0),
    split: `world ${(tA - t0).toFixed(0)} land ${(tB - tA).toFixed(0)} strokes ${(tC - tB).toFixed(0)} light ${(tD - tC).toFixed(0)} pixels ${(tE - tD).toFixed(0)}` };
}

self.onmessage = e => {
  const m = e.data;
  if (m.plate) { try { const out = plate(m); self.postMessage(out, [out.bitmap]); } catch (err) { self.postMessage({ plate: true, gen: m.gen, failed: String(err && err.stack || err) }); } }
};
