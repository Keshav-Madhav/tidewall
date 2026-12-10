// Moon Surface: the engraved plate, drawn off the main thread (a Web Worker with an OffscreenCanvas).
//
// The land is the Moon's: land x = longitude x deg points, y from latitude, the page choosing where it lies under the
// display (shift, shiftY) so the terminator and the region's named crater fall in the open. The real named craters
// (Copernicus, Ptolemaeus, Gassendi...) at their places and sizes, procedural ones round them on a power law, from old
// walled plains with broken rims down to craterlets, in clusters and chains; the real maria where they lie, ruled
// evenly; rough highland hills and mountain chains; rilles; wrinkle ridges and domes that only a low sun brings out.
// Two layers, as Beer and Madler engraved it. The relief, always there: tapered hachures down the slopes, heavy and close
// on the side turned from the sun, almost none on the sunward side, unevenly laid. The light: the sun's ray climbs with
// the distance from the terminator (itself ragged with the land), so shadows are long near it and short under a high
// sun. Everything unlit is one dark: a single family of diagonal lines, at least 4 device px apart, the night at about
// 42% (the land showing through its lines' weight only as far as the earthshine lights it: a young or old Moon), a
// shadow's lines tapering to its tip (its tail breaking up with the rim's height; a peak's a spire) and swelling toward
// the crest that casts it. Past the terminator the highest rims catch the light: bare paper. The lit ground carries a fine stipple. Near full Moon the plate turns to albedo: no shadows, the maria ruled
// darker and crisp-edged, the young craters' rays as clean breaks.
'use strict';
const INK = [27, 22, 16];
const TAU = Math.PI * 2, SUN_A = .15;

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
// the terminator's own raggedness, in land points (the page works out the same: a plateau's night rim follows it)
const TN_AMP = 60, TN_SCALE = 44;
const tnoise = (lx, ly, S) => TN_AMP * 2 * (fbm(lx / TN_SCALE, ly / TN_SCALE, 3, (S + 515) | 0) - .5) + 110 * (fbm(lx / 260, ly / 260, 2, (S + 525) | 0) - .5) + 70 * (fbm(lx / 15, ly / 15, 2, (S + 535) | 0) - .5) + 90 * (fbm(lx / 34, ly / 34, 2, (S + 545) | 0) - .5);

/* ---------- the world, in land coordinates ----------
   Procedural craters by fixed land cells, each seeded with a 2D hash of (cell, seed); a candidate gives way to a bigger
   one (ties by hash) in its own or a neighbouring cell, so a cell depends only on its neighbours. The named craters are
   given (longitude, latitude, diameter): heroes at their places. */
const CELL = 512, HCELL = 700, PCELL = 1100, MCELL = 900, CELL_TRIES = 430, MARE_T = .525, TRUNC = 1 - Math.pow(48 / 1.6, -1.25);   // (a power law truncated at 48 pt)
// a crater: [x, y, r, depth factor, priority, age (0 old .. 1 fresh), its own seed, kind (0 plain, 1 hero, 2 named,
// 3 young and rayed, 4 dome, 5 old walled plain, 6 a peak of a mountain chain)]
let CELLS = null;
function cellsFor(m) {
  const S = m.seed >>> 0, key = S + '|' + JSON.stringify(m.named || []) + '|' + JSON.stringify(m.maria || []) + '|' + m.deg + '|' + m.phi0 + '|' + m.y0;
  if (!CELLS || CELLS.key !== key) {
    const sM = (S + 101) | 0, sW = (S + 131) | 0, sV = (S + 151) | 0, deg = m.deg, named = [];
    for (const [name, lam, phi, km, fresh] of m.named || []) {
      const r = km / 30.33 * deg / 2, x = lam * deg, y = m.y0 + (m.phi0 - phi) * deg;
      named.push([x, y, r, 1, 1000 + r, fresh ? 1 : .25 + .3 * hash(Math.round(lam * 10), Math.round(phi * 10), 5), ihash(Math.round(lam * 100), Math.round(phi * 100), S), fresh === 2 ? 3 : 2, name]);
    }
    const cops = named.filter(n => n[7] === 3);
    // the real maria (flat-topped swells round their centres), with noise for ragged shores; above MARE_T is mare
    const maria = (m.maria || []).map(([lam, phi, rad, st]) => [lam * deg, m.y0 + (m.phi0 - phi) * deg, 1 / (rad * deg * st), 1 / (rad * deg)]);
    const raw = (x, y) => { const wx = x + 110 * (fbm(x / 330 + 3, y / 330 + 1, 2, sW) - .47), wy = y + 110 * (fbm(x / 330 + 7, y / 330 + 5, 2, sV) - .47);
      const vx = x + 90 * (fbm(x / 170 + 21, y / 170 + 6, 2, sV) - .47) + 55 * (fbm(x / 55 + 9, y / 55 + 3, 2, sW) - .47), vy = y + 90 * (fbm(x / 170 + 2, y / 170 + 17, 2, sW) - .47) + 55 * (fbm(x / 55 + 1, y / 55 + 13, 2, sV) - .47);   // (the maria's own warp: bays and capes)
      const ux = vx + 240 * (fbm(x / 520 + 11, y / 520 + 2, 2, sW) - .47), uy = vy + 240 * (fbm(x / 520 + 4, y / 520 + 9, 2, sV) - .47);
      let g = 0;
      for (const [mx, my, ix, iy] of maria) { const dx = (ux - mx) * ix, dy = (uy - my) * iy, d2 = dx * dx + dy * dy; if (d2 < 4) { const e = Math.exp(-d2 * 1.2); if (e > g) g = e; } }
      let v = .29 + .47 * g + .55 * (fbm(wx / 640, wy / 640, 4, sM) - .5) + .45 * (fbm(x / 95, y / 95, 3, (sM + 7) | 0) - .5) + .3 * (fbm(x / 33, y / 33, 2, (sM + 11) | 0) - .5);
      for (const c of cops) { const d = Math.hypot(x - c[0], y - c[1]) / (c[2] * 2.6); if (d < 2.5) v -= .14 * Math.exp(-d * d); }   // (Copernicus stands on highland)
      return v; };
    CELLS = { key, S, raw, named, mareAt: (x, y) => raw(x, y) > MARE_T, body: new Map(), hero: new Map(), heroOk: new Map(), bodyOk: new Map(), rille: new Map(), plain: new Map(), mons: new Map() };
  }
  return CELLS;
}
const nearNamed = (C, x, y, pad) => C.named.some(n => Math.hypot(x - n[0], y - n[1]) < n[2] * 1.3 + pad);
function heroCands(C, i, j) {
  const k = i + ',' + j; let out = C.hero.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x4e3a1)), n = 1 + (R() < .5 ? 1 : 0); out = [];
  for (let q = 0; q < n; q++) { const r = 28 + R() * 34, x = (i + .08 + .84 * R()) * HCELL, y = (j + .08 + .84 * R()) * HCELL, kk = .85 + R() * .15, age = R() * .6, s = (R() * 4294967296) >>> 0;
    if (C.mareAt(x, y) && R() < .6) continue;
    if (nearNamed(C, x, y, r * 1.2)) continue;
    out.push([x, y, r, kk, r + R() * 1e-3, age, s, 1]); }
  C.hero.set(k, out); return out;
}
function heroesIn(C, i, j) {
  const k = i + ',' + j; let out = C.heroOk.get(k); if (out) return out;
  const near = []; for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) near.push(...heroCands(C, a, b));
  out = heroCands(C, i, j).filter(h => !near.some(o => o !== h && o[4] > h[4] && Math.hypot(o[0] - h[0], o[1] - h[1]) < (o[2] + h[2]) * 1.3));
  C.heroOk.set(k, out); return out;
}
// old walled plains: big, shallow, their rims broken down, overlapping whatever they like (younger craters sit in them)
function plainsIn(C, i, j) {
  const k = i + ',' + j; let out = C.plain.get(k); if (out) return out; out = [];
  const R = rng(ihash(i, j, C.S ^ 0x51a1e)), n = R() < .8 ? 1 + (R() < .45 ? 1 : 0) : 0;
  for (let q = 0; q < n; q++) { const r = 52 + 58 * R(), x = (i + .1 + .8 * R()) * PCELL, y = (j + .1 + .8 * R()) * PCELL, kk = .6 + .3 * R(), age = .03 + .17 * R(), s = (R() * 4294967296) >>> 0;
    if (C.mareAt(x, y) && R() < .85) continue;
    if (nearNamed(C, x, y, r * .4)) continue;
    out.push([x, y, r, kk, r * .5, age, s, 5]); }
  C.plain.set(k, out); return out;
}
// a mountain chain: peaks strung along a wandering line (higher in its middle), with a spur now and then
function montesIn(C, i, j) {
  const k = i + ',' + j; let out = C.mons.get(k); if (out) return out; out = [];
  const R = rng(ihash(i, j, C.S ^ 0x30a7e5));
  if (R() < .8) {
    let x = (i + .15 + .7 * R()) * MCELL, y = (j + .15 + .7 * R()) * MCELL, a = R() * TAU; const n = 9 + Math.floor(R() * 12);
    for (let q = 0; q < n; q++) {
      const r = 4.5 + 7.5 * R() * (1 - 1.2 * Math.abs(q / n - .5)), v = C.raw(x, y);
      if (v < MARE_T + .1 && !nearNamed(C, x, y, 4)) out.push([x, y, r, .7 + .5 * R(), 0, .1 + .2 * R(), (R() * 4294967296) >>> 0, 6]);
      if (R() < .28) { const b = a + (R() < .5 ? 1 : -1) * (1 + .6 * R()), r2 = r * (.5 + .3 * R()), sx = x + Math.cos(b) * r * 1.7, sy = y + Math.sin(b) * r * 1.7;
        if (C.raw(sx, sy) < MARE_T + .1) out.push([sx, sy, r2, .6, 0, .15, (R() * 4294967296) >>> 0, 6]); }
      a += (R() - .5) * .5; const st = r * (1.15 + .6 * R()); x += Math.cos(a) * st; y += Math.sin(a) * st;
    }
  }
  C.mons.set(k, out); return out;
}
function bodyCands(C, i, j) {
  const k = i + ',' + j; let out = C.body.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x2545F491)); out = [];
  const add = (cx, cy, r, kk, age, t, s) => { if (nearNamed(C, cx, cy, r > 3 ? r * .5 : 0)) return; out.push([cx, cy, r, kk, r + t * 1e-3, age, s, 0]); };
  for (let q = 0; q < CELL_TRIES; q++) {
    // a power law from craterlets of a point and a half to craters of 48
    const r = 1.6 * Math.pow(1 - R() * TRUNC, -1 / 1.25), cx = (i + R()) * CELL, cy = (j + R()) * CELL, a = R(), kk = .7 + R() * .3, age = R(), t = R(), s = (R() * 4294967296) >>> 0;
    if (a < .55 && C.mareAt(cx, cy)) continue;                           // the maria hold fewer
    add(cx, cy, r, kk, age, t, s);
  }
  // a cluster, and a chain, now and then
  for (let cl = 0; cl < 2; cl++) if (R() < .45) { const x0 = (i + .1 + .8 * R()) * CELL, y0 = (j + .1 + .8 * R()) * CELL, n = 4 + Math.floor(R() * 10), age = R(), sp = 20 + 50 * R();
    for (let q = 0; q < n; q++) { const a = R() * TAU, d = sp * Math.sqrt(R()); add(x0 + Math.cos(a) * d, y0 + Math.sin(a) * d, 1.4 + 4.5 * Math.pow(R(), 2), .8, age, R(), (R() * 4294967296) >>> 0); } }
  if (R() < .45) { let x0 = (i + .1 + .8 * R()) * CELL, y0 = (j + .1 + .8 * R()) * CELL, a = R() * TAU; const n = 5 + Math.floor(R() * 6), age = R();
    for (let q = 0; q < n; q++) { const r = 1.6 + 3 * R(); add(x0, y0, r, .8, age, R(), (R() * 4294967296) >>> 0); a += (R() - .5) * .3; x0 += Math.cos(a) * r * 2.3; y0 += Math.sin(a) * r * 2.3; } }
  // a dome or two on a mare: low swells that only a low sun shows
  for (let q = 0; q < 2; q++) { const x = (i + R()) * CELL, y = (j + R()) * CELL, r = 8 + 9 * R(); if (C.mareAt(x, y) && R() < .7) out.push([x, y, r, 1, 0, 0, (R() * 4294967296) >>> 0, 4]); }
  C.body.set(k, out); return out;
}
function bodyIn(C, i, j) {
  const k = i + ',' + j; let out = C.bodyOk.get(k); if (out) return out;
  const big = [], heroes = [];
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) for (const c of bodyCands(C, a, b)) if (c[2] > 6 && c[7] !== 4) big.push(c);
  const h0 = Math.floor((i * CELL - 140) / HCELL), h1 = Math.floor(((i + 1) * CELL + 140) / HCELL), v0 = Math.floor((j * CELL - 140) / HCELL), v1 = Math.floor(((j + 1) * CELL + 140) / HCELL);
  for (let b = v0; b <= v1; b++) for (let a = h0; a <= h1; a++) heroes.push(...heroesIn(C, a, b));
  out = [];
  for (const c of bodyCands(C, i, j)) {
    if (c[7] === 4) { out.push(c); continue; }
    if (heroes.some(h => Math.hypot(h[0] - c[0], h[1] - c[1]) < h[2] * .92 + c[2] * (c[2] > 6 ? 1 : -.5))) continue;
    if (c[2] > 6 && big.some(o => o !== c && o[4] > c[4] && Math.hypot(o[0] - c[0], o[1] - c[1]) < (o[2] + c[2]) * .75)) continue;   // (overlaps allowed, not swallowing)
    out.push(c);
  }
  C.bodyOk.set(k, out); return out;
}
function rilleIn(C, i, j) {   // a winding valley across a mare
  const k = i + ',' + j; if (C.rille.has(k)) return C.rille.get(k);
  const R = rng(ihash(i, j, C.S ^ 0x7111e)); let pts = null;
  if (R() < .85) {
    let best = null;
    for (let t = 0; t < 40; t++) { const x = (i + .1 + .8 * R()) * 900, y = (j + .1 + .8 * R()) * 900, v = C.raw(x, y); if (!best || v > best[2]) best = [x, y, v]; }
    if (best[2] > MARE_T + .02) {
      const ang = R() * TAU, len = 260 + R() * 200, f1 = 12 + R() * 7, a1 = 22 + R() * 14, p1 = R() * TAU, f2 = 7 + R() * 4, p2 = R() * TAU;
      const ca = Math.cos(ang), sa = Math.sin(ang), n = Math.ceil(len / 2); pts = new Float32Array(2 * (n + 1));
      for (let q = 0; q <= n; q++) { const s = q / n, al = len * (s - .5) + 10 * Math.sin(s * f2 + p2), of = a1 * Math.sin(s * f1 + p1) * Math.sin(s * Math.PI);
        pts[2 * q] = best[0] + ca * al - sa * of; pts[2 * q + 1] = best[1] + sa * al + ca * of; }
    }
  }
  C.rille.set(k, pts); return pts;
}
let WORLD = null;
function world(m) {
  const C = cellsFor(m), x0 = m.LX - 220, y0 = m.LY - 220, x1 = m.LX + m.SW + 220, y1 = m.LY + m.SH + 220;
  const key = [C.key, Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1)].join('|');
  if (WORLD && WORLD.key === key) return WORLD;
  const reach = c => c[0] + c[2] * 2.6 > x0 && c[0] - c[2] * 2.6 < x1 && c[1] + c[2] * 2.6 > y0 && c[1] - c[2] * 2.6 < y1;
  const cr = [];
  for (const n of C.named) if (reach(n)) {
    cr.push(n);
    if (n[2] >= 22) {   // its secondary craters, in chains running out from it
      const R = rng(n[6] ^ 0x5ec0), nc = 6 + Math.floor(R() * 4);
      for (let q = 0; q < nc; q++) { let a = R() * TAU, d = n[2] * (1.35 + .35 * R()); const k = 4 + Math.floor(R() * 5);
        for (let e = 0; e < k; e++) { const r = (.9 + 1.8 * R()) * Math.min(1.4, n[2] / 40), cx = n[0] + Math.cos(a) * d, cy = n[1] + Math.sin(a) * d;
          cr.push([cx, cy, r, .8, r, Math.min(1, n[5] + .1), (R() * 4294967296) >>> 0, 0]); d += r * 2.4 + 1; a += (R() - .5) * .08; } }
    }
  }
  const cells = (S, pad, f) => { for (let b = Math.floor((y0 - pad) / S); b <= Math.floor((y1 + pad) / S); b++) for (let a = Math.floor((x0 - pad) / S); a <= Math.floor((x1 + pad) / S); a++) for (const c of f(C, a, b)) if (reach(c)) cr.push(c); };
  cells(PCELL, 300, plainsIn); cells(MCELL, 400, montesIn); cells(HCELL, 180, heroesIn); cells(CELL, 100, bodyIn);
  cr.sort((p, q) => p[5] - q[5] || p[4] - q[4]);                       // oldest first: a younger crater is drawn over an older
  const rilles = [];
  for (let b = Math.floor((y0 - 600) / 900); b <= Math.floor((y1 + 600) / 900); b++) for (let a = Math.floor((x0 - 600) / 900); a <= Math.floor((x1 + 600) / 900); a++) {
    const r = rilleIn(C, a, b); if (r) rilles.push(r); }
  return WORLD = { key, cr, rilles, C, S: C.S, cops: C.named.filter(n => n[7] === 3 && reach(n)) };
}

/* ---------- a crater's shape ---------- */
function craterShape(c) {
  const [, , r, kk, , age, s, kind] = c, R = rng(s), hero = kind >= 1 && kind <= 3, cop = kind === 3, old = kind === 5;
  let D = (r < 10 ? .05 + r / 50 : Math.min(1.15, .14 + r / 78)) * kk * (.5 + .5 * age), rimH = D * (.24 + .1 * age), rimW = .07 + .1 * (1 - age);
  let floor = r >= 12 ? .3 + .2 * Math.min(1, r / 60) : 0, terr = cop ? 3 : r >= 34 ? 2 : r >= 22 && R() < .5 ? 1 : 0;
  if (old) { D = (.17 + .1 * R()) * kk; rimH = D * .55; rimW = .2; floor = .74; terr = 0; }
  const peaks = [], np = old ? (R() < .3 ? 1 : 0) : cop ? 3 + (R() < .5 ? 1 : 0) : hero && r >= 26 ? 2 + Math.floor(R() * 2) : r >= 16 ? 1 : 0;
  // central peaks: tall and narrow, so a low sun throws a spire from each
  for (let q = 0; q < np; q++) { const a = R() * TAU, d = q === 0 && !cop ? R() * .05 : (.05 + .1 * R()), h = D * (.34 + .24 * R()) * (cop ? 1.35 : 1);
    peaks.push([Math.cos(a) * d * r, Math.sin(a) * d * r, h, r * (.022 + .016 * R())]); }
  // a scalloped rim for the big ones (an old plain's wanders more): the crest wanders in and out
  const sc = (hero && r >= 22) || old ? [(old ? .05 : .03) + .02 * R(), (old ? 3 : 5) + Math.floor(R() * 4), R() * TAU, .02 + .015 * R(), 11 + Math.floor(R() * 5), R() * TAU] : null;
  // and its height wanders round it (an old one's breaks down to gaps): shadows and their tails break up with it
  const rh = r >= 5 ? [old ? .8 : .45 + .3 * (1 - age), 3 + Math.floor(R() * 3), R() * TAU, 7 + Math.floor(R() * 5), R() * TAU] : null;
  return { r, D, rimH, rimW, floor, terr, peaks, age, R, sc, rh, hero, cop, old };
}
function fatan2(y, x) {   // atan2, to a few thousandths of a radian
  const ax = Math.abs(x), ay = Math.abs(y), a = (ax < ay ? ax : ay) / ((ax > ay ? ax : ay) || 1), q = a * a;
  let r = ((-0.0464964749 * q + 0.15931422) * q - 0.327622764) * q * a + a;
  if (ay > ax) r = 1.57079637 - r; if (x < 0) r = 3.14159274 - r; return y < 0 ? -r : r;
}
const rimAt = (sh, a) => sh.sc ? 1 + sh.sc[0] * Math.sin(sh.sc[1] * a + sh.sc[2]) + sh.sc[3] * Math.sin(sh.sc[4] * a + sh.sc[5]) : 1;
const rimHAt = (sh, a) => sh.rh ? Math.max(.1, 1 + sh.rh[0] * (.6 * Math.sin(sh.rh[1] * a + sh.rh[2]) + .4 * Math.sin(sh.rh[3] * a + sh.rh[4]))) : 1;

// one crater (or dome, or mountain peak) added to the land's heights
function craterInto(he, cover, gx0, gy0, GW, GH, c) {
  const [cx, cy, r0, kk, , , , kind] = c, R2 = r0 * (kind === 6 ? 2.5 : 2.15);
  const x0 = Math.max(0, Math.floor(cx - R2 - gx0)), x1 = Math.min(GW - 1, Math.ceil(cx + R2 - gx0)), y0 = Math.max(0, Math.floor(cy - R2 - gy0)), y1 = Math.min(GH - 1, Math.ceil(cy + R2 - gy0));
  if (x0 > x1 || y0 > y1) return;
  if (kind === 4 || kind === 6) {   // a dome; a mountain's peak
    const hh = kind === 4 ? .07 : .16 * kk, f = kind === 4 ? 1.6 : 1.5;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = gx0 + x - cx, dy = gy0 + y - cy, q = (dx * dx + dy * dy) / (r0 * r0); if (q < 6) he[y * GW + x] += hh * Math.exp(-q * f); }
    return;
  }
  const sh = craterShape(c), { D, rimH, rimW, floor, terr, peaks } = sh, fl = -D * .85, ang = sh.sc || sh.rh;
  // (the rim's wander round the crater, tabled by angle: a sine or two a pixel adds up over the big ones)
  let TA = null, THt = null;
  if (ang) { TA = new Float32Array(257); THt = new Float32Array(257); for (let i = 0; i <= 256; i++) { const a = i / 256 * TAU - Math.PI; TA[i] = rimAt(sh, a); THt[i] = rimHAt(sh, a); } }
  const inv = 1 / r0;
  for (let y = y0; y <= y1; y++) {
    const dy = gy0 + y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = gx0 + x - cx, q2 = (dx * dx + dy * dy) * inv * inv; if (q2 > 4.6) continue; const d0 = Math.sqrt(q2);
      let k = 1, kh = 1;
      if (ang) { const ti = ((fatan2(dy, dx) + Math.PI) * (256 / TAU)) | 0; k = TA[ti]; kh = THt[ti]; }
      const d = d0 / k; if (d > 2.05) continue;
      const e = (d - 1) / (d < 1 ? rimW : rimW * 3.2), rH = rimH * kh, ring = e * e < 11 ? rH * Math.exp(-e * e) : 0;
      let v;
      if (d < 1) {
        if (!floor) v = -D * (1 - d * d);
        else { let s = smooth(floor, 1, d); s *= s;
          if (terr) { const t = s * (terr + 1), f = Math.floor(t); s = (f + smooth(.25, .75, t - f)) / (terr + 1); }
          v = fl + D * .85 * s; }
        for (let pi = 0; pi < peaks.length; pi++) { const pk = peaks[pi], qx = dx - pk[0], qy = dy - pk[1], q = (qx * qx + qy * qy) / (pk[3] * pk[3]); if (q < 9) v += pk[2] * Math.exp(-q); }
        v += ring; cover[y * GW + x] = 1;
      } else v = ring + rH * .38 * (2.05 - d) / 1.05 * Math.exp(-(d - 1) * 1.9);
      he[y * GW + x] += v;
    }
  }
}
/* ---------- this display's stretch of land, 1 pt a cell (with a margin: shadows reach across the edge) ---------- */
const MARGIN = 80;
let TCACHE = null;
function terrain(m, W) {
  const gx0 = Math.floor(m.LX - MARGIN), gy0 = Math.floor(m.LY - MARGIN), GW = Math.ceil(m.SW + 2 * MARGIN) + 2, GH = Math.ceil(m.SH + 2 * MARGIN) + 2;
  const key = W.key + '|' + gx0 + ',' + gy0 + ',' + GW + ',' + GH;
  if (TCACHE && TCACHE.key === key) return TCACHE;
  TCACHE = null;
  const S = W.S, sB = (S + 202) | 0, sRg = (S + 222) | 0, sH = (S + 242) | 0, sMr = (S + 262) | 0;
  const MC = 6, MW = Math.ceil(GW / MC) + 2, MH = Math.ceil(GH / MC) + 2, raw = new Float32Array(MW * MH), broad = new Float32Array(MW * MH), tn = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const x = gx0 + i * MC, y = gy0 + j * MC, rv = W.C.raw(x, y), k = j * MW + i; raw[k] = rv; tn[k] = tnoise(x, y, S);
    // wrinkle ridges: low crests along a noise field's level lines, out on the maria only; and the maria's own small
    // undulations (a tail breaks up on them)
    const rn = fbm(x / 150, y / 150, 3, sRg), mw = smooth(MARE_T + .005, MARE_T + .03, rv), ridge = Math.max(0, 1 - Math.abs(rn - .47) / .018) * mw;
    // the highlands: rough, hill on hill (their slopes carry hachures always, and catch shadows near the terminator)
    const hl = 1 - smooth(.3, MARE_T + .02, rv), hills = hl > 0 ? hl * .24 * (fbm(x / 85, y / 85, 4, sH) - .5) : 0;
    broad[k] = .06 * fbm(x / 300, y / 300, 3, sB) + .05 * ridge + hills + mw * .07 * (fbm(x / 24, y / 24, 2, sMr) - .5); }
  const he = new Float32Array(GW * GH), cover = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) { const fy = y / MC, j = Math.floor(fy), ty = fy - j;
    for (let x = 0; x < GW; x++) { const fx = x / MC, i = Math.floor(fx), tx = fx - i, k = j * MW + i;
      he[y * GW + x] = (broad[k] * (1 - tx) + broad[k + 1] * tx) * (1 - ty) + (broad[k + MW] * (1 - tx) + broad[k + MW + 1] * tx) * ty; } }
  for (const c of W.cr) craterInto(he, cover, gx0, gy0, GW, GH, c);   // (in a function of its own: kept small, the engine optimizes it)
  const bgx = new Float32Array(MW * MH), bgy = new Float32Array(MW * MH);   // the broad land's slope, for its hachures
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const k = j * MW + i, i0 = i > 0 ? k - 1 : k, i1 = i < MW - 1 ? k + 1 : k, j0 = j > 0 ? k - MW : k, j1 = j < MH - 1 ? k + MW : k;
    bgx[k] = (broad[i1] - broad[i0]) / ((i1 - i0) * MC); bgy[k] = (broad[j1] - broad[j0]) / ((j1 - j0) / MW * MC); }
  return TCACHE = { key, gx0, gy0, GW, GH, he, cover, raw, tn, bgx, bgy, MC, MW, MH, strokes: new Map() };
}
function heAt(T, wx, wy) {
  let x = wx - T.gx0, y = wy - T.gy0;
  x = x < 0 ? 0 : x > T.GW - 1.001 ? T.GW - 1.001 : x; y = y < 0 ? 0 : y > T.GH - 1.001 ? T.GH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.GW + i, h = T.he;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + T.GW] * (1 - tx) + h[k + T.GW + 1] * tx) * ty;
}
function gridAt(T, a, wx, wy) {
  let x = (wx - T.gx0) / T.MC, y = (wy - T.gy0) / T.MC;
  x = x < 0 ? 0 : x > T.MW - 1.001 ? T.MW - 1.001 : x; y = y < 0 ? 0 : y > T.MH - 1.001 ? T.MH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.MW + i;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + T.MW] * (1 - tx) + a[k + T.MW + 1] * tx) * ty;
}
const rawAt = (T, wx, wy) => gridAt(T, T.raw, wx, wy);

/* ---------- the relief: hachures down the slopes, whatever the light (they depend on the sun's side only) ---------- */
// a tapered stroke from (ax, ay) to (bx, by): thin, swelling a little past its start, thin again
// (into an array of path strings, made one Path2D at the end: far quicker than a Path2D call a point)
const f2 = v => Math.round(v * 50) / 50;
function lens(p, ax, ay, bx, by, w) {
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w * .5, ny = dx / l * w * .5;
  const m1x = ax + dx * .3, m1y = ay + dy * .3, m2x = ax + dx * .62, m2y = ay + dy * .62;
  p.push(`M${f2(ax)} ${f2(ay)}L${f2(m1x + nx)} ${f2(m1y + ny)}L${f2(m2x + nx * .7)} ${f2(m2y + ny * .7)}L${f2(bx)} ${f2(by)}L${f2(m2x - nx * .7)} ${f2(m2y - ny * .7)}L${f2(m1x - nx)} ${f2(m1y - ny)}Z`);
}
function strokes(m, W, T, side, DW, DH) {
  const key = side + '|' + m.K + '|' + DW + 'x' + DH;
  if (T.strokes.has(key)) return T.strokes.get(key);
  const K = m.K, cv = new OffscreenCanvas(DW, DH), x = cv.getContext('2d');
  x.setTransform(K, 0, 0, K, -m.LX * K, -m.LY * K); x.fillStyle = '#000'; x.strokeStyle = '#000'; x.lineCap = 'round';
  const SUN = [-side * Math.cos(SUN_A), -Math.sin(SUN_A)], minW = .7 / K;
  const vx0 = m.LX - 4, vy0 = m.LY - 4, vx1 = m.LX + m.SW + 4, vy1 = m.LY + m.SH + 4;
  const fillW = (p, a) => { if (Array.isArray(p)) { if (!p.length) return; p = new Path2D(p.join('')); } x.globalAlpha = a; x.fill(p); };
  const W2 = w => w < minW ? minW : w;
  // the land's own slopes first (the craters, drawn over them, erase what lies beneath): short strokes down the fall
  // line, more and heavier where it's steep, heavier again on slopes turned from the sun, few on those facing it
  { const SP = 2.7, sL = (W.S + 909) | 0, hv = [], md = [], lt = [];   // (as path strings)
    for (let gy = Math.floor(vy0 / SP); gy <= Math.ceil(vy1 / SP); gy++) for (let gx = Math.floor(vx0 / SP); gx <= Math.ceil(vx1 / SP); gx++) {
      const hA = ihash(gx, gy, sL), px = (gx + (hA & 1023) / 1023) * SP, py = (gy + ((hA >>> 10) & 1023) / 1023) * SP;
      const gxv = gridAt(T, T.bgx, px, py), gyv = gridAt(T, T.bgy, px, py);
      const g = Math.hypot(gxv, gyv), st = smooth(.0011, .0062, g);
      if (st <= 0) continue;
      const ux = -gxv / g, uy = -gyv / g, shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1])), lit = Math.max(0, ux * SUN[0] + uy * SUN[1]);
      if (((hA >>> 20) & 1023) / 1023 > st * (1.25 - .9 * lit)) continue;
      const L = 1.3 + 2.6 * st * (.6 + .4 * ((hA >>> 4) & 63) / 63), w = (.18 + .5 * st) * (.75 + .6 * shade) * (1 - .3 * lit);
      const p = shade > .5 ? hv : lit > .4 ? lt : md, hw = W2(w) * .5, ax = px - ux * L * .3, ay = py - uy * L * .3, mx = px - ux * L * .05, my = py - uy * L * .05;
      p.push(`M${f2(ax)} ${f2(ay)}L${f2(mx - uy * hw)} ${f2(my + ux * hw)}L${f2(px + ux * L * .7)} ${f2(py + uy * L * .7)}L${f2(mx + uy * hw)} ${f2(my - ux * hw)}Z`);
    }
    fillW(new Path2D(lt.join('')), .42); fillW(new Path2D(md.join('')), .58); fillW(new Path2D(hv.join('')), .8); }
  const CRES = [[], []], HAIR = [];
  for (const c of W.cr) {
    const [cx, cy, , , , , , kind] = c; if (kind === 4) continue;
    if (kind === 6) {   // a mountain's peak: strokes running down from it, heavy and many on the side turned from the sun
      const r = c[2], R = rng(c[6]), L0 = r * 2.1;
      if (cx + L0 < vx0 || cx - L0 > vx1 || cy + L0 < vy0 || cy - L0 > vy1) continue;
      const hv = [], lt = [], n = 8 + Math.round(r * 1.4), g1 = 2 + Math.floor(R() * 3), g2 = R() * TAU;
      for (let q = 0; q < n; q++) {
        const a = (q + (R() - .5) * .9) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), so = -(ux * SUN[0] + uy * SUN[1]), gap = .5 + .5 * Math.sin(a * g1 + g2);
        if (R() > smooth(-.4, .5, so) * (.45 + .7 * gap) + .04) continue;
        const L = r * (.9 + 1.1 * R()) * (.6 + .5 * Math.max(0, so)), w = (.25 + .75 * Math.max(0, so)) * Math.min(1, .6 + r / 14);
        lens(so > .35 ? hv : lt, cx + ux * r * .12, cy + uy * r * .12, cx + ux * L, cy + uy * L, W2(w));
      }
      fillW(lt, .36); fillW(hv, .62); continue;
    }
    const sh = craterShape(c), r = sh.r, R = sh.R, reachR = r * (r < 3.2 ? 1.4 : sh.cop ? 2.6 : sh.hero ? 2.1 : 1.8);
    if (cx + reachR < vx0 || cx - reachR > vx1 || cy + reachR < vy0 || cy - reachR > vy1) continue;
    const life = sh.old ? .6 : .6 + .4 * sh.age;
    if (r < 3.2) {   // a craterlet (gathered up, drawn last): its shaded inner wall, a little crescent; a few hairs on its outer slope away from the sun
      const pts = [], a0 = Math.atan2(SUN[1], SUN[0]), b = life > .8 ? 1 : 0;
      for (let q = 0; q <= 6; q++) { const a = a0 - 1.3 + q / 6 * 2.6; pts.push(`${f2(cx + Math.cos(a) * r * .95)} ${f2(cy + Math.sin(a) * r * .95)}`); }
      for (let q = 6; q >= 0; q--) { const a = a0 - 1.05 + q / 6 * 2.1; pts.push(`${f2(cx + SUN[0] * r * .4 + Math.cos(a) * r * .62)} ${f2(cy + SUN[1] * r * .4 + Math.sin(a) * r * .62)}`); }
      CRES[b].push('M' + pts.join('L') + 'Z');
      if (r > 2) for (let q = -2; q <= 2; q++) { if (R() < .3) continue; const a = a0 + Math.PI + q * .5; lens(HAIR, cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 1.1, cx + Math.cos(a) * r * (1.6 + .4 * R()), cy + Math.sin(a) * r * (1.6 + .4 * R()), W2(.24)); }
      continue;
    }
    // a younger crater erases the lines of an older one beneath it
    x.globalCompositeOperation = 'destination-out'; x.globalAlpha = 1; x.beginPath(); x.arc(cx, cy, r * (sh.old ? 1.1 : sh.hero ? 1.5 : 1.38), 0, TAU); x.fill();
    x.globalCompositeOperation = 'source-over';
    const outer = [], heavy = [], light = [];
    const sc = Math.min(1, .55 + r / 45), terr = sh.terr, g1 = 2 + Math.floor(R() * 4), g2 = R() * TAU, g3 = 5 + Math.floor(R() * 4), g4 = R() * TAU;
    const gapAt = a => .5 + .5 * Math.sin(a * g1 + g2) * Math.sin(a * g3 + g4);   // (strokes laid in loose groups, not evenly)
    // the inner walls: the wall on the sunward side (turned from the sun) hachured down to the floor, close and evenly
    // weighted; the lit far wall only a stroke here and there. A ring per terrace
    const bands = terr ? Array.from({ length: terr + 1 }, (_, b) => { const f = sh.floor, top = 1 - b * (1 - f) / (terr + 1); return [top, top - (1 - f) / (terr + 1) * .8]; }) : [[1, sh.floor ? sh.floor + (1 - sh.floor) * .12 : .45]];
    for (const [d0, d1] of bands) {
      const n = Math.max(14, Math.round(TAU * r * d0 / (r < 8 ? 1.4 : 1.15))), lower = d0 < .99;
      for (let q = 0; q < n; q++) {
        const a = (q + (R() - .5) * .9) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), sIn = ux * SUN[0] + uy * SUN[1], gap = gapAt(a), shaded = sIn > .12;
        if (R() > (shaded ? (.5 + .55 * gap) * (lower ? .75 : 1) : .07 + .1 * gap) * (sh.old ? .6 : 1)) continue;
        const k = rimAt(sh, a), rr = r * d0 * k, len = (d0 - d1) * (sh.floor && !terr ? .45 + .4 * R() : .7 + .35 * R());
        const w = (shaded ? .82 : .3) * sc * life * (lower ? .75 : 1);
        lens(shaded ? heavy : light, cx + ux * rr, cy + uy * rr, cx + ux * r * k * (d0 - len), cy + uy * r * k * (d0 - len), W2(w));
      }
    }
    // the outer slopes, as Beer and Madler laid them: tapered strokes running down and away, heavy and close on the side
    // turned from the sun, thinning round to almost none on the sunward side (its crest stays bright), unevenly spaced
    const no = Math.max(12, Math.round(TAU * r / (r < 8 ? 1.6 : 1.7)));
    for (let q = 0; q < no; q++) {
      const a = (q + (R() - .5) * .9) / no * TAU, ux = Math.cos(a), uy = Math.sin(a), so = -(ux * SUN[0] + uy * SUN[1]), shade = Math.max(0, so);
      if (R() > smooth(-.3, .6, so) * (.35 + .85 * gapAt(a)) * (sh.old ? .5 : 1)) continue;
      const k = rimAt(sh, a), d0 = (1.03 + .06 * R()) * k, len = (sh.hero ? .16 + .3 * R() : r < 8 ? .25 + .3 * R() : .2 + .34 * R()) * (.5 + .7 * shade) * (sh.old ? .7 : 1);
      const w = (.3 + 1.05 * Math.pow(shade, 1.2)) * sc * life;
      lens(shade > .45 ? heavy : shade > .05 ? outer : light, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2(w));
    }
    // a small crater's fine ring of ticks, all the way round (as the plates letter the small ones)
    if (r < 10) { const nt = Math.round(TAU * r / 1.05);
      for (let q = 0; q < nt; q++) { if (R() < .22) continue; const a = (q + (R() - .5) * .7) / nt * TAU, ux = Math.cos(a), uy = Math.sin(a), d0 = 1.04 + .05 * R(), len = .22 + .22 * R();
        lens(light, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2(.2 * sc)); } }
    // a young rayed crater's ejecta: thin tapered strokes running out over its rampart, in loose bundles
    if (sh.cop) {
      const ne = Math.round(TAU * r / 1.5);
      for (let q = 0; q < ne; q++) {
        const a = (q + (R() - .5) * .9) / ne * TAU, bundle = .5 + .5 * Math.sin(a * 9 + r) * Math.sin(a * 4 + 1.7), ux = Math.cos(a), uy = Math.sin(a), so = -(ux * SUN[0] + uy * SUN[1]);
        if (R() > (.3 + .6 * bundle) * (.35 + .65 * smooth(-.6, .4, so))) continue;
        const shade = Math.max(0, so), d0 = (1.28 + .2 * R()) * rimAt(sh, a), len = (.25 + .7 * R() * R()) * (.6 + .5 * bundle);
        lens(shade > .55 ? heavy : light, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2((.16 + .4 * shade) * (.7 + .5 * bundle)));
      }
    }
    // central peaks: small hachured cones, heavier on the side turned from the sun
    for (const [px, py, , pw] of sh.peaks) {
      if (pw < 1.15) continue;                                             // (too small to engrave: a dot in the middle; its spire shows it)
      const n = 9 + Math.round(pw * 1.2), L = pw * 2.1;
      for (let q = 0; q < n; q++) { const a = (q + R() * .5) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1]));
        if (shade < .05 && R() < .6) continue;
        const LL = L * (.55 + .6 * shade);
        lens(shade > .4 ? heavy : light, cx + px + ux * LL * .1, cy + py + uy * LL * .1, cx + px + ux * LL, cy + py + uy * LL, W2((.14 + .7 * shade) * sc)); }
    }
    fillW(light, .45 * life); fillW(outer, .72 * life); fillW(heavy, .95 * life);
  }
  fillW(CRES[0], .5); fillW(CRES[1], .66); fillW(HAIR, .4);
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
    const hp = [], lp = new Path2D();
    for (const bank of [bankL, bankR]) {
      const a = [], b = [];
      for (let q = 0; q < n; q++) { const [px, py, nx, ny, w] = bank[q], shade = Math.max(0, -(nx * SUN[0] + ny * SUN[1])), lw = Math.max(minW * .5, (.12 + .26 * shade) * (w / 2.6));
        a.push([px + nx * lw, py + ny * lw]); b.push([px - nx * lw, py - ny * lw]); }
      lp.moveTo(a[0][0], a[0][1]); for (const [px, py] of a) lp.lineTo(px, py); for (let q = b.length - 1; q >= 0; q--) lp.lineTo(b[q][0], b[q][1]); lp.closePath();
      for (let q = 1; q < n - 1; q += 2) { const [ax, ay, nx, ny, w] = bank[q], shade = Math.max(0, -(nx * SUN[0] + ny * SUN[1]));
        if (shade > .2 && w > .6) lens(hp, ax, ay, ax - nx * w * .95, ay - ny * w * .95, W2((.2 + .45 * shade) * (w / 2.6))); }
    }
    fillW(lp, .6); fillW(hp, .75);
  }
  x.globalAlpha = 1;
  const d = x.getImageData(0, 0, DW, DH).data, a = new Uint8Array(DW * DH);
  for (let i = 0, o = 3; i < a.length; i++, o += 4) a[i] = d[o];
  const out = { a };
  if (T.strokes.size > 1) T.strokes.clear();
  T.strokes.set(key, out); return out;
}

/* ---------- the dark: one family of engraved lines, analytic, per pixel ----------
   Straight, running down to the right at DARK_A (the page lays a plateau's night rim on the very same lines), PD device
   px apart (at least 4), each line moved by its own offset (±10% of the pitch). Coverage: the line's band against a
   box a little over a pixel wide. */
const DARK_A = .49, FW = 1.2;
function family(p, s, U0, U1) {
  const dx = Math.cos(DARK_A), dy = Math.sin(DARK_A), k0 = Math.floor(U0 / p) - 2, n = Math.ceil(U1 / p) + 2 - k0 + 1, J = new Float32Array(n);
  for (let i = 0; i < n; i++) J[i] = (hash(k0 + i, 1, s) - .5) * .2 * p;
  return { nx: dy, ny: -dx, p, k0, n, J };
}
function cover(F, X, Y, w) {
  const u = X * F.nx + Y * F.ny, kf = u / F.p, k = Math.round(kf), i = k - F.k0;
  if (i < 1 || i >= F.n - 1) return 0;
  const hf = FW * .5, hw = w * .5; let c = 0;
  for (let q = 0; q < 2; q++) {
    const j = q === 0 ? i : kf > k ? i + 1 : i - 1;
    const d = u - ((j + F.k0) * F.p + F.J[j]), a = (d - hw > -hf ? d - hw : -hf), b = (d + hw < hf ? d + hw : hf); if (b > a) c += b - a;
  }
  return c >= FW ? 1 : c / FW;
}

/* ---------- the paper ---------- */
let STPT = null;   // (the ground's stipple: a tile of random thresholds, 512 px square)
function stipple() { if (!STPT) { STPT = new Float32Array(262144); for (let i = 0; i < 262144; i++) STPT[i] = hash(i & 511, i >> 9, 919); } return STPT; }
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

/* ---------- the plate: the land under tonight's light ----------
   (its hot loops live in small functions of their own: one big function stays in the engine's slower tiers) */
// the dark's coverage at u (the family F, a line weight w)
function covF(F, u, w) {
  const kf = u * F.ip, k = Math.floor(kf + .5), i = k - F.k0; if (i < 1 || i >= F.n - 1) return 0;
  const p = F.p, J = F.J, hw = w * .5, HF = FW * .5;
  let d = u - (k * p + J[i]), a = d - hw > -HF ? d - hw : -HF, b = d + hw < HF ? d + hw : HF, c = b > a ? b - a : 0;
  const j = kf > k ? i + 1 : i - 1; d = u - ((j + F.k0) * p + J[j]); a = d - hw > -HF ? d - hw : -HF; b = d + hw < HF ? d + hw : HF; if (b > a) c += b - a;
  return c >= FW ? 1 : c / FW;
}
// the crossing lines, for the deepest shadow only
function covXF(L, X, Y, w) {
  const u2 = X * L.xnx + Y * L.xny, k = Math.floor(u2 / L.XP + .5), d = u2 - (k * L.XP + (hash(k, 1, L.XS) - .5) * .2 * L.XP), hw = w * .5, HF = FW * .5;
  const a = d - hw > -HF ? d - hw : -HF, b = d + hw < HF ? d + hw : HF; return b > a ? Math.min(1, (b - a) / FW) : 0;
}
// the distance from the terminator (points, > 0 on the sun's side) at a device pixel, from the tables
function dTpxF(L, x, y, wx) {
  const yy = y < 0 ? 0 : y > L.DH ? L.DH : y | 0, xi = x < 0 ? 0 : x >= L.DW ? L.DW - 1 : x;
  return (L.side > 0 ? L.TR[yy] - wx : wx - L.TR[yy]) + L.TNg[(yy >> 2) * L.gw + (xi >> 2)];
}
// one line of the light's sweep, running away from the sun: the horizon kept, the shadows marked (with how far each
// runs on to its tip, and how far it is from the crest that casts it), the night marked
function sweepLine(L, y0) {
  const { side, DW, DH, MK, q, span, kap, boost, stepPt, sh, bas, tip, night, lineIdx, lineSh, T, OX, OY, K, shift, shiftY, tcap } = L;
  let hz = -1e9, hp = -1e9, started = false, n = 0, fr = 0;
  for (let i = 0; i < span; i++) {
    const x = side > 0 ? i - MK : DW - 1 + MK - i, y = y0 + q * i;
    if (y < -MK || y > DH + MK) { started = false; continue; }
    const wx = OX + (x + .5) / K, wy = OY + (y + .5) / K, dT = dTpxF(L, x, y, wx), h = heAt(T, wx + shift, wy + shiftY);
    if (!started) { started = true; hz = dT < 0 ? kap * dT * dT * .5 : -1e9; hp = -1e9; }
    let t = kap * dT + boost; if (t > tcap) t = tcap + (t - tcap) * .12;   // (bright: the sun held low everywhere, climbing only a little)
    hz = (hz > hp ? hz : hp) - t * stepPt;
    const yy = Math.round(y), inside = x >= 0 && x < DW && yy >= 0 && yy < DH;
    let sv = 0;
    if (hz > h) { const eps = Math.abs(t) * stepPt + (hp > -1e8 ? Math.abs(h - hp) : 0) + 1e-6, s = (hz - h) / eps; sv = s >= 1 ? 255 : s * 255; }
    lineIdx[n] = inside ? yy * DW + x : -1; lineSh[n] = sv; n++;
    fr = sv > 128 ? fr + 1 : 0;
    if (inside) { const idx = yy * DW + x; if (sv) { sh[idx] = sv; bas[idx] = fr * stepPt * 32 > 255 ? 255 : fr * stepPt * 32; } if (dT < 0) night[idx] = 1; }
    hp = h;
  }
  let run = 0;   // (back along the line: the distance to each shadow's tip)
  for (let k = n - 1; k >= 0; k--) { if (lineSh[k] > 128) run++; else run = 0; const idx = lineIdx[k]; if (idx >= 0 && lineSh[k]) tip[idx] = run * stepPt * 8 > 255 ? 255 : run * stepPt * 8; }
}
// a 3-row median down each column (in place, a row of the old values kept): each sweep line works out its own shadows,
// and neighbouring lines that disagree by a pixel or two make streaks along the light; this takes them out, edges kept
function medianRows(a, DW, DH) {
  let prev = a.slice(0, DW), cur = new Uint8Array(DW);
  for (let y = 1; y < DH - 1; y++) {
    const o = y * DW; cur.set(a.subarray(o, o + DW));
    for (let x = 0; x < DW; x++) { const p = prev[x], c = cur[x], n = a[o + DW + x];
      a[o + x] = p > c ? (c > n ? c : p > n ? n : p) : (p > n ? p : c > n ? n : c); }
    const t = prev; prev = cur; cur = t;
  }
}
// one row of the picture
function shadeRow(P, d, py, ry, rowOut) {
  const { DW, OXd, OYd, K, OX, OY, shift, shiftY, T, G, STP, SA, sh, tip, bas, night, RM, A, E, FD, NT, U0, wNight, wMax, PD, ruleA, stip, crisp, S } = P;
  const Y = py + OYd, wy = OY + (py + .5) / K, ly = wy + shiftY, rule = P.isRule(Y), rag = crisp ? 0 : (hash(Y, 3, S + 13) - .5) * .02;   // (the ruling ends raggedly, row by row)
  const gyy = Math.min(T.GH - 1, Math.max(0, Math.round(ly - T.gy0))), Fnx = FD.nx;
  let o = ry * DW * 4, u = OXd * Fnx + Y * FD.ny - Fnx;
  for (let px = 0; px < DW; px++, o += 4) {
    u += Fnx;
    const X = px + OXd, g0 = G[((Y & 255) << 8) | (X & 255)], r0 = 241 + g0, g1 = 233 + g0, b0 = 214 + g0 * .9;
    if (rowOut[px]) { d[o] = r0; d[o + 1] = g1; d[o + 2] = b0; d[o + 3] = 255; continue; }
    const idx = py * DW + px, sa = SA[idx] / 255;
    let ink = 0;
    if (night[idx]) {
      // the night: its lines' weight, swollen a little where the earthshine shows the land's slopes
      // (its craters engraved in it: their strokes laid over the lines as ink, crisp, not the lines swollen)
      ink = NT[((u - U0) * 16 + .5) | 0];
      const es = (E > .55 ? E : .55) * sa;
      if (es > .002) { const k = es * .8; ink = ink + k - ink * k; }
      const lxN = OX + (px + .5) / K + shift - T.gx0, ci = gyy * T.GW + (lxN < 0 ? 0 : lxN > T.GW - 1 ? T.GW - 1 : lxN | 0);
      if (T.cover[ci]) { const xv = covXF(P, X, Y, PD * .14) * .3; ink = ink + xv - ink * xv; }   // (a crater's bowl, faintly crossed)
      const up = idx >= 3 * DW ? sh[idx - 3 * DW] : sh[idx], dn = idx + 3 * DW < sh.length ? sh[idx + 3 * DW] : sh[idx], mx = sh[idx] > up ? (sh[idx] > dn ? sh[idx] : dn) : (up > dn ? up : dn);
      const lit = 1 - mx / 255;   // (a rim catching first light past the terminator, where the rows above and below agree: engraved light, fine lines and its relief)
      if (lit > 0) { const e = covF(FD, u, wNight * .72) * .94, k = e + sa * .85 - e * sa * .85; ink = ink * (1 - lit) + lit * k; }
    } else {
      const s = sh[idx] / 255 * (1 - A);
      if (s < 1) {
        // lit: the maria's ruling (ragged at the shore, broken by rays), the ground's stipple, the relief's hachures
        const lx = OX + (px + .5) / K + shift, ray = RM ? RM[idx] / 255 : 0, st = STP[((Y & 511) << 9) | (X & 511)] < stip;
        if (rule) { const mare = rawAt(T, lx, ly) - MARE_T + rag;
          if (mare > 0) { const sf = smooth(0, .045, mare + (STP[((Y & 511) << 9) | ((X * 7) & 511)] - .5) * .03); if (sf > 0 && !T.cover[gyy * T.GW + Math.min(T.GW - 1, Math.max(0, Math.round(lx - T.gx0)))]) ink = ruleA * sf * (1 - ray); }
          else if (ray < .5 && st) ink = .4; }
        else if (ray < .5 && st && rawAt(T, lx, ly) - MARE_T + rag <= 0) ink = .4;   // (the highland's stipple)
        if (sa) { const k = sa * (1 - .3 * A) * (1 - .85 * ray); ink = ink + k - ink * k; }
        ink *= 1 - s;
      }
      if (s > 0) {   // a shadow: the night's lines, from a fine tip through a lighter body, swelling toward the crest
        // that casts it, crossed only where it's deepest (never a flat fill); a long tail well away from the
        // terminator dies away before it can read as a comet
        const tp = tip[idx] / 8, fb = bas[idx] / 32, dTv = dTpxF(P, px, py, OX + (px + .5) / K), far = (dTv > 60 ? smooth(34, 62, fb) * smooth(60, 120, dTv) : 0) + (1 - (dTv > 60 ? smooth(60, 120, dTv) : 0)) * .55 * smooth(30, 80, fb) * smooth(10, 40, dTv);   // (and near the terminator a long tail pales as it runs: no streaks)
        let w = wNight * (.14 + .44 * smooth(0, 26, tp)) * (1 + .25 * sa); w += (wMax * .8 - w) * (1 - smooth(.8, 4.5, fb)) * smooth(0, 2, tp);
        let cv = covF(FD, u, w) * .96;
        if (fb < 3.5 && tp > 8) { const xv = covXF(P, X, Y, PD * .26 * (1 - smooth(1, 3.5, fb))) * .65; cv = cv + xv - cv * xv; }
        cv *= s * (1 - far); ink = ink + cv - ink * cv; }
    }
    d[o] = r0 + (INK[0] - r0) * ink; d[o + 1] = g1 + (INK[1] - g1) * ink; d[o + 2] = b0 + (INK[2] - b0) * ink; d[o + 3] = 255;
  }
}
function plate(m) {
  const t0 = performance.now(), K = m.K, side = m.side, DW = Math.round(m.SW * K), DH = Math.round(m.SH * K);
  const shift = m.shift || 0, shiftY = m.shiftY || 0;
  m = Object.assign({}, m, { LX: m.OX + shift, LY: m.OY + shiftY });   // the land under this display
  const W = world(m), tA = performance.now(), T = terrain(m, W), tB = performance.now();
  const ST = strokes(m, W, T, side, DW, DH), tC = performance.now();
  const OXd = Math.round(m.OX * K), OYd = Math.round(m.OY * K), S = W.S;
  const A = m.A || 0, kap = m.kappa, E = m.earth || 0;
  const termX = wy => { const v = m.uh > 0 ? (wy - m.uh / 2) / (m.uh / 2) : 0; return m.X0 + m.c * (1 - v * v); };
  // the terminator, tabled: its x row by row, its wander with the land every 4 device px
  const TR = new Float32Array(DH + 2), gw = Math.ceil(DW / 4) + 2, gh = Math.ceil(DH / 4) + 2, TNg = new Float32Array(gw * gh);
  for (let yy = 0; yy < DH + 2; yy++) TR[yy] = termX(m.OY + (yy + .5) / K);
  for (let j = 0; j < gh; j++) for (let i = 0; i < gw; i++) TNg[j * gw + i] = gridAt(T, T.tn, m.OX + (i * 4 + 2) / K + shift, m.OY + (j * 4 + 2) / K + shiftY);

  // the light: swept along lines running away from the sun, keeping the horizon; the sun's ray climbs by t per point,
  // t growing with the distance from the terminator (negative past it: only the highest places still catch it)
  const q = Math.tan(SUN_A), MK = Math.ceil(64 * K), span = DW + MK;
  const L = { side, DW, DH, MK, q, span, kap, tcap: m.tcap > 0 ? m.tcap : 1e9, boost: A * 2, stepPt: Math.hypot(1, q) / K, T, OX: m.OX, OY: m.OY, K, shift, shiftY, TR, TNg, gw,
    sh: new Uint8Array(DW * DH), bas: new Uint8Array(DW * DH), tip: new Uint8Array(DW * DH), night: new Uint8Array(DW * DH), lineIdx: new Int32Array(span), lineSh: new Uint8Array(span) };
  if (A < 1) { for (let y0 = -Math.ceil(q * span) - 1; y0 < DH; y0++) sweepLine(L, y0); medianRows(L.sh, DW, DH); medianRows(L.sh, DW, DH); }   // (a full Moon casts no shadow: nothing to sweep)
  const tD = performance.now();

  const margins = m.margins || [];
  // the dark: the diagonal family, ~42% in the night (the land showing through its lines' weight as far as the
  // earthshine lights it); a shadow's lines from a fine tip, swelling toward the crest that casts it
  const box = [OXd - 4, OYd - 4, OXd + DW + 4, OYd + DH + 4], PD = K >= 1.5 ? 4.6 : 5.2, dnx = Math.sin(DARK_A), dny = -Math.cos(DARK_A);
  const us = [box[0] * dnx + box[1] * dny, box[2] * dnx + box[1] * dny, box[0] * dnx + box[3] * dny, box[2] * dnx + box[3] * dny];
  const FD = family(PD, S + 727, Math.min(...us), Math.max(...us)), wNight = PD * .53, wMax = PD * .9; FD.ip = 1 / FD.p;
  // (the night at its plain weight tabled by u, 1/16 px apart: most of the night is just that)
  const U0 = Math.min(...us) - 4, NU = Math.ceil((Math.max(...us) - U0 + 8) * 16) + 2, NT = new Float32Array(NU);
  for (let i = 0; i < NU; i++) NT[i] = covF(FD, U0 + i / 16, wNight) * .96;
  // the rays of the young named craters (in the albedo of a high sun): crisp-edged breaks, tapering to points
  const rays = [];
  if (A > 0) for (const c of W.cops) { const R = rng(ihash(5, 5, c[6])), big = c[2] >= 38, nr = big ? 30 : 16;
    for (let i = 0; i < nr; i++) { const a = R() * TAU; rays.push([c[0] - shift, c[1] - shiftY, c[2], Math.cos(a), Math.sin(a), (big ? 3 : 2.2) + (big ? 6 : 4) * R(), c[2] * ((big ? 3 : 2.4) + (big ? 7 : 4.6) * R())]); } }
  // drawn once into a mask (anti-aliased: crisp, not glowing), not tested pixel by pixel
  let RM = null;
  if (rays.length) {
    const rc = new OffscreenCanvas(DW, DH), rx = rc.getContext('2d'), Pp = [];
    rx.setTransform(K, 0, 0, K, -m.OX * K, -m.OY * K);
    for (const [cx, cy, r, ux, uy, w, Lr] of rays) {
      if (Math.max(cx, cx + ux * Lr) + w < m.OX || Math.min(cx, cx + ux * Lr) - w > m.OX + m.SW || Math.max(cy, cy + uy * Lr) + w < m.OY || Math.min(cy, cy + uy * Lr) - w > m.OY + m.SH) continue;
      const a0 = r * 1.2, N = 12, sideA = [], sideB = [];
      for (let qq = 0; qq <= N; qq++) { const f = qq / N, al = a0 + (Lr - a0) * f, hw = w * Math.min(1, f * 6) * (1 - f) * 1.15, px = cx + ux * al, py = cy + uy * al;
        sideA.push(`${(px + uy * hw).toFixed(2)} ${(py - ux * hw).toFixed(2)}`); sideB.push(`${(px - uy * hw).toFixed(2)} ${(py + ux * hw).toFixed(2)}`); }
      Pp.push('M' + sideA.join('L') + 'L' + sideB.reverse().join('L') + 'Z');
    }
    if (Pp.length) { rx.fillStyle = '#000'; rx.fill(new Path2D(Pp.join(''))); const d = rx.getImageData(0, 0, DW, DH).data; RM = new Uint8Array(DW * DH); for (let i = 0, o = 3; i < RM.length; i++, o += 4) RM[i] = d[o]; }
  }
  const RP = Math.max(2.1 * K, 3.4), XA = DARK_A + 1.15;
  const P = { DW, DH, OXd, OYd, K, OX: m.OX, OY: m.OY, shift, shiftY, T, G: grain(), STP: stipple(), SA: ST.a, sh: L.sh, tip: L.tip, bas: L.bas, night: L.night, RM, A, E, FD, NT, U0, wNight, wMax, PD, S,
    ruleA: Math.min(.66, (.082 * RP) * (1 + 1.3 * A)), stip: .024 + .03 * A, crisp: A > .5,   // (at full: the maria darker, their edges clean)
    isRule: Y => { const a = Y / RP + .12 * vnoise(Y / 13, 0, S + 606), b = (Y - 1) / RP + .12 * vnoise((Y - 1) / 13, 0, S + 606); return Math.floor(a) !== Math.floor(b); },
    side, TR, TNg, gw, xnx: Math.sin(XA), xny: -Math.cos(XA), XP: PD * 1.1, XS: (S + 737) | 0 };
  const out = new OffscreenCanvas(DW, DH), x = out.getContext('2d'), BAND = 128, rowOut = new Uint8Array(DW);
  for (let by = 0; by < DH; by += BAND) {
    const bh = Math.min(BAND, DH - by), img = x.createImageData(DW, bh), d = img.data;
    for (let ry = 0; ry < bh; ry++) {
      const py = by + ry, wy = m.OY + (py + .5) / K;
      rowOut.fill(0);
      for (const g of margins) if (wy >= g[1] && wy < g[3]) { const a = Math.max(0, Math.floor((g[0] - m.OX) * K)), b = Math.min(DW, Math.ceil((g[2] - m.OX) * K)); for (let i = a; i < b; i++) rowOut[i] = 1; }
      shadeRow(P, d, py, ry, rowOut);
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
  // where the plate shows the night (2-device-px cells): a plateau's rim takes the night's lines exactly there
  const MW2 = Math.ceil(DW / 2), MH2 = Math.ceil(DH / 2), nightMask = new Uint8Array(MW2 * MH2), night = L.night, sh = L.sh;
  for (let y = 0; y < MH2; y++) for (let x2 = 0; x2 < MW2; x2++) { const i = Math.min(DH - 1, 2 * y) * DW + Math.min(DW - 1, 2 * x2); nightMask[y * MW2 + x2] = (night[i] && sh[i] > 128 ? 1 : 0) | (night[i] || sh[i] > 128 ? 2 : 0); }   // (1: the night; 2: dark at all, night or shadow: a rim there takes the dark too)
  // the craters a name must keep clear of (display points)
  const craters = [];
  for (const c of W.cr) { if (c[7] === 4 || c[7] === 6 || c[2] < 5) continue; const cx = c[0] - shift - m.OX, cy = c[1] - shiftY - m.OY; if (cx + c[2] < 0 || cy + c[2] < 0 || cx - c[2] > m.SW || cy - c[2] > m.SH) continue; craters.push([Math.round(cx), Math.round(cy), Math.round(c[2])]); }
  return { plate: true, gen: m.gen, side, K, bitmap, craters, nightMask, MW2, MH2, ms: Math.round(performance.now() - t0),
    split: `world ${(tA - t0).toFixed(0)} land ${(tB - tA).toFixed(0)} relief ${(tC - tB).toFixed(0)} light ${(tD - tC).toFixed(0)} pixels ${(tE - tD).toFixed(0)}` };
}

self.onmessage = e => {
  const m = e.data;
  if (m.plate) { try { const out = plate(m); self.postMessage(out, [out.bitmap, out.nightMask.buffer]); } catch (err) { self.postMessage({ plate: true, gen: m.gen, failed: String(err && err.stack || err) }); } }
};
