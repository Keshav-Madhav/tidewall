// Moon Surface: the engraved plate, drawn off the main thread (a Web Worker with an OffscreenCanvas).
//
// The land is the Moon's: the plate shows a band of it whose longitude follows the terminator (land x = longitude x deg
// points, y from latitude), with the real named craters (Copernicus, Eratosthenes, Ptolemaeus...) at their places and
// sizes and procedural ones round them, from heroes down to craterlets, in clusters and chains; the real maria where
// they lie (ragged-shored), ruled evenly, their ruling ending raggedly; rough highland hills; rilles as tapered banks;
// wrinkle ridges and domes that only a low sun brings out.
// Two layers, as Beer and Madler engraved it: the relief, always there (hachures down every slope, tapered thin-swell-
// thin, weighted by steepness, lighter where the slope faces the sun and heavier where it is turned from it), and the
// light: the sun's ray climbs with the distance from the terminator, so shadows are long near it and short under a high
// sun. Everything unlit (the night, crater shadows, the plateaus' cast shadows) is one dark: a single family of lines
// along the sun's direction at least 4 device px apart, the night flat at about 42% and showing the land only through
// its lines' weight, a shadow's lines tapering to its tip and solid at the crest that casts it. Past the terminator the highest rims catch the light: bare paper. Near full Moon the
// plate turns to albedo: no shadows, the maria's ruling heavier, Copernicus's rays as crisp breaks in it.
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
const SIN_N = 4096, SINT = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SINT[i] = Math.sin(i / SIN_N * TAU);
const fsin = a => { let t = a * (SIN_N / TAU); t -= Math.floor(t / SIN_N) * SIN_N; const i = t | 0; return SINT[i] + (SINT[i + 1] - SINT[i]) * (t - i); };

/* ---------- the world, in land coordinates ----------
   Procedural craters by fixed land cells, each seeded with a 2D hash of (cell, seed); a candidate gives way to a bigger
   one (ties by hash) in its own or a neighbouring cell, so a cell depends only on its neighbours. The named craters are
   given (longitude, latitude, diameter): heroes at their places. */
const CELL = 512, HCELL = 700, CELL_TRIES = 340, MARE_T = .525, TRUNC = 1 - Math.pow(32 / 1.6, -1.3);   // (a power law truncated at 32 pt: no pile at the top)
// a crater: [x, y, r, depth factor, priority, age (0 old .. 1 fresh), its own seed, kind (0 plain, 1 hero, 2 named, 3 Copernicus-like, 4 dome)]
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
    const raw = (x, y) => { const wx = x + 110 * (fbm(x / 330 + 3, y / 330 + 1, 3, sW) - .47), wy = y + 110 * (fbm(x / 330 + 7, y / 330 + 5, 3, sV) - .47);
      const vx = x + 90 * (fbm(x / 170 + 21, y / 170 + 6, 2, sV) - .47), vy = y + 90 * (fbm(x / 170 + 2, y / 170 + 17, 2, sW) - .47);   // (the maria's own warp: bays and capes)
      const ux = vx + 240 * (fbm(x / 520 + 11, y / 520 + 2, 3, sW) - .47), uy = vy + 240 * (fbm(x / 520 + 4, y / 520 + 9, 3, sV) - .47);
      let g = 0;
      for (const [mx, my, ix, iy] of maria) { const dx = (ux - mx) * ix, dy = (uy - my) * iy, d2 = dx * dx + dy * dy; if (d2 < 3) { const e = Math.exp(-d2 * d2); if (e > g) g = e; } }
      let v = .29 + .47 * g + .55 * (fbm(wx / 640, wy / 640, 4, sM) - .5) + .45 * (fbm(x / 95, y / 95, 3, (sM + 7) | 0) - .5);
      for (const c of cops) { const d = Math.hypot(x - c[0], y - c[1]) / (c[2] * 2.6); if (d < 2.5) v -= .14 * Math.exp(-d * d); }   // (Copernicus stands on highland)
      return v; };
    CELLS = { key, S, raw, named, mareAt: (x, y) => raw(x, y) > MARE_T, body: new Map(), hero: new Map(), heroOk: new Map(), bodyOk: new Map(), rille: new Map() };
  }
  return CELLS;
}
const nearNamed = (C, x, y, pad) => C.named.some(n => Math.hypot(x - n[0], y - n[1]) < n[2] * 1.3 + pad);
function heroCands(C, i, j) {
  const k = i + ',' + j; let out = C.hero.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x4e3a1)), n = 1 + (R() < .45 ? 1 : 0); out = [];
  for (let q = 0; q < n; q++) { const r = 26 + R() * 26, x = (i + .08 + .84 * R()) * HCELL, y = (j + .08 + .84 * R()) * HCELL, kk = .85 + R() * .15, age = R() * .6, s = (R() * 4294967296) >>> 0;
    if (C.mareAt(x, y) && R() < .6) continue;
    if (nearNamed(C, x, y, r * 1.2)) continue;
    out.push([x, y, r, kk, r + R() * 1e-3, age, s, 1]); }
  C.hero.set(k, out); return out;
}
function heroesIn(C, i, j) {
  const k = i + ',' + j; let out = C.heroOk.get(k); if (out) return out;
  const near = []; for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) near.push(...heroCands(C, a, b));
  out = heroCands(C, i, j).filter(h => !near.some(o => o !== h && o[4] > h[4] && Math.hypot(o[0] - h[0], o[1] - h[1]) < (o[2] + h[2]) * 1.6));
  C.heroOk.set(k, out); return out;
}
function bodyCands(C, i, j) {
  const k = i + ',' + j; let out = C.body.get(k); if (out) return out;
  const R = rng(ihash(i, j, C.S ^ 0x2545F491)); out = [];
  const add = (cx, cy, r, kk, age, t, s) => { if (nearNamed(C, cx, cy, r > 3 ? r * .5 : 0)) return; out.push([cx, cy, r, kk, r + t * 1e-3, age, s, 0]); };
  for (let q = 0; q < CELL_TRIES; q++) {
    // a power law from craterlets of a point and a half to craters of 60
    const r = 1.6 * Math.pow(1 - R() * TRUNC, -1 / 1.3), cx = (i + R()) * CELL, cy = (j + R()) * CELL, a = R(), kk = .7 + R() * .3, age = R(), t = R(), s = (R() * 4294967296) >>> 0;
    if (a < .55 && C.mareAt(cx, cy)) continue;                           // the maria hold fewer
    add(cx, cy, r, kk, age, t, s);
  }
  // a cluster, and a chain, now and then
  if (R() < .4) { const x0 = (i + .1 + .8 * R()) * CELL, y0 = (j + .1 + .8 * R()) * CELL, n = 5 + Math.floor(R() * 5), age = R();
    for (let q = 0; q < n; q++) add(x0 + (R() - .5) * 46, y0 + (R() - .5) * 46, 1.5 + 3.5 * Math.pow(R(), 1.5), .8, age, R(), (R() * 4294967296) >>> 0); }
  if (R() < .35) { let x0 = (i + .1 + .8 * R()) * CELL, y0 = (j + .1 + .8 * R()) * CELL, a = R() * TAU; const n = 5 + Math.floor(R() * 6), age = R();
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
    if (c[2] > 6 && big.some(o => o !== c && o[4] > c[4] && Math.hypot(o[0] - c[0], o[1] - c[1]) < (o[2] + c[2]) * .9)) continue;
    out.push(c);
  }
  C.bodyOk.set(k, out); return out;
}
function rilleIn(C, i, j) {   // a winding valley across a mare
  const k = i + ',' + j; if (C.rille.has(k)) return C.rille.get(k);
  const R = rng(ihash(i, j, C.S ^ 0x7111e)); let pts = null;
  if (R() < .75) {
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
  const C = cellsFor(m), x0 = m.LX - 220, y0 = m.OY - 220, x1 = m.LX + m.SW + 220, y1 = m.OY + m.SH + 220;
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
  for (let b = Math.floor((y0 - 180) / HCELL); b <= Math.floor((y1 + 180) / HCELL); b++) for (let a = Math.floor((x0 - 180) / HCELL); a <= Math.floor((x1 + 180) / HCELL); a++)
    for (const h of heroesIn(C, a, b)) if (reach(h)) cr.push(h);
  for (let b = Math.floor((y0 - 100) / CELL); b <= Math.floor((y1 + 100) / CELL); b++) for (let a = Math.floor((x0 - 100) / CELL); a <= Math.floor((x1 + 100) / CELL); a++)
    for (const c of bodyIn(C, a, b)) if (reach(c)) cr.push(c);
  cr.sort((p, q) => p[5] - q[5] || p[4] - q[4]);                       // oldest first: a younger crater is drawn over an older
  const rilles = [];
  for (let b = Math.floor((y0 - 600) / 900); b <= Math.floor((y1 + 600) / 900); b++) for (let a = Math.floor((x0 - 600) / 900); a <= Math.floor((x1 + 600) / 900); a++) {
    const r = rilleIn(C, a, b); if (r) rilles.push(r); }
  return WORLD = { key, cr, rilles, C, S: C.S, cops: C.named.filter(n => n[7] === 3 && reach(n)) };
}

/* ---------- a crater's shape ---------- */
function craterShape(c) {
  const [, , r, kk, , age, s, kind] = c, R = rng(s), hero = kind >= 1 && kind <= 3, cop = kind === 3;
  const D = (r < 10 ? .05 + r / 50 : Math.min(1.15, .14 + r / 78)) * kk * (.5 + .5 * age), rimH = D * (.24 + .1 * age), rimW = .07 + .1 * (1 - age);
  const floor = r >= 12 ? .3 + .2 * Math.min(1, r / 60) : 0, terr = cop ? 3 : r >= 34 ? 2 : r >= 22 && R() < .5 ? 1 : 0;
  const peaks = [], np = cop ? 3 + (R() < .5 ? 1 : 0) : hero && r >= 26 ? 2 + Math.floor(R() * 2) : r >= 18 ? 1 : 0;
  for (let q = 0; q < np; q++) { const a = R() * TAU, d = q === 0 && !cop ? R() * .05 : (.05 + .1 * R()), h = D * (.22 + .16 * R()) * (cop ? 1.3 : 1);
    peaks.push([Math.cos(a) * d * r, Math.sin(a) * d * r, h, r * (.028 + .02 * R())]); }
  // a scalloped rim for the big ones: the crest wanders in and out
  const sc = hero && r >= 22 ? [.03 + .02 * R(), 5 + Math.floor(R() * 4), R() * TAU, .02 + .015 * R(), 11 + Math.floor(R() * 5), R() * TAU] : null;
  return { r, D, rimH, rimW, floor, terr, peaks, age, R, sc, hero, cop };
}
const rimAt = (sh, a) => sh.sc ? 1 + sh.sc[0] * Math.sin(sh.sc[1] * a + sh.sc[2]) + sh.sc[3] * Math.sin(sh.sc[4] * a + sh.sc[5]) : 1;

/* ---------- this display's stretch of land, 1 pt a cell (with a margin: shadows reach across the edge) ---------- */
const MARGIN = 80;
let TCACHE = null;
function terrain(m, W) {
  const gx0 = Math.floor(m.LX - MARGIN), gy0 = Math.floor(m.OY - MARGIN), GW = Math.ceil(m.SW + 2 * MARGIN) + 2, GH = Math.ceil(m.SH + 2 * MARGIN) + 2;
  const key = W.key + '|' + gx0 + ',' + gy0 + ',' + GW + ',' + GH;
  if (TCACHE && TCACHE.key === key) return TCACHE;
  TCACHE = null;
  const S = W.S, sB = (S + 202) | 0, sRg = (S + 222) | 0, sH = (S + 242) | 0;
  const MC = 6, MW = Math.ceil(GW / MC) + 2, MH = Math.ceil(GH / MC) + 2, raw = new Float32Array(MW * MH), broad = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const x = gx0 + i * MC, y = gy0 + j * MC, rv = W.C.raw(x, y); raw[j * MW + i] = rv;
    // wrinkle ridges: low crests along a noise field's level lines, out on the maria only
    const rn = fbm(x / 150, y / 150, 3, sRg), ridge = Math.max(0, 1 - Math.abs(rn - .47) / .018) * smooth(MARE_T + .005, MARE_T + .03, rv);
    // the highlands: rough, hill on hill (their slopes carry hachures always, and catch shadows near the terminator)
    const hl = 1 - smooth(.3, MARE_T + .02, rv), hills = hl > 0 ? hl * .34 * (fbm(x / 85, y / 85, 4, sH) - .5) : 0;
    broad[j * MW + i] = .06 * fbm(x / 300, y / 300, 3, sB) + .05 * ridge + hills; }
  const he = new Float32Array(GW * GH), cover = new Uint8Array(GW * GH);
  for (let y = 0; y < GH; y++) { const fy = y / MC, j = Math.floor(fy), ty = fy - j;
    for (let x = 0; x < GW; x++) { const fx = x / MC, i = Math.floor(fx), tx = fx - i, k = j * MW + i;
      he[y * GW + x] = (broad[k] * (1 - tx) + broad[k + 1] * tx) * (1 - ty) + (broad[k + MW] * (1 - tx) + broad[k + MW + 1] * tx) * ty; } }
  for (const c of W.cr) {
    const [cx, cy, r0, , , , , kind] = c, R2 = r0 * 2.3;
    const x0 = Math.max(0, Math.floor(cx - R2 - gx0)), x1 = Math.min(GW - 1, Math.ceil(cx + R2 - gx0)), y0 = Math.max(0, Math.floor(cy - R2 - gy0)), y1 = Math.min(GH - 1, Math.ceil(cy + R2 - gy0));
    if (x0 > x1 || y0 > y1) continue;
    if (kind === 4) {   // a dome
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const dx = gx0 + x - cx, dy = gy0 + y - cy, q = (dx * dx + dy * dy) / (r0 * r0); if (q < 4) he[y * GW + x] += .07 * Math.exp(-q * 1.6); }
      continue;
    }
    const sh = craterShape(c), { D, rimH, rimW, floor, terr, peaks } = sh, fl = -D * .85;
    for (let y = y0; y <= y1; y++) {
      const dy = gy0 + y - cy;
      for (let x = x0; x <= x1; x++) {
        const dx = gx0 + x - cx, rr = sh.sc ? r0 * rimAt(sh, Math.atan2(dy, dx)) : r0, d = Math.sqrt(dx * dx + dy * dy) / rr; if (d > 2.2) continue;
        const e = (d - 1) / (d < 1 ? rimW : rimW * 3.2), ring = rimH * Math.exp(-e * e);
        let v;
        if (d < 1) {
          if (!floor) v = -D * (1 - d * d);
          else { let s = Math.pow(smooth(floor, 1, d), 1.7);
            if (terr) { const t = s * (terr + 1), f = Math.floor(t); s = (f + smooth(.25, .75, t - f)) / (terr + 1); }
            v = fl + D * .85 * s; }
          for (const [px, py, ph, pw] of peaks) { const qx = dx - px, qy = dy - py, q = (qx * qx + qy * qy) / (pw * pw); if (q < 9) v += ph * Math.exp(-q); }
          v += ring; cover[y * GW + x] = 1;
        } else v = ring + rimH * .38 * (2.2 - d) / 1.2 * Math.exp(-(d - 1) * 1.9);
        he[y * GW + x] += v;
      }
    }
  }
  const bgx = new Float32Array(MW * MH), bgy = new Float32Array(MW * MH);   // the broad land's slope, for its hachures
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) { const k = j * MW + i, i0 = i > 0 ? k - 1 : k, i1 = i < MW - 1 ? k + 1 : k, j0 = j > 0 ? k - MW : k, j1 = j < MH - 1 ? k + MW : k;
    bgx[k] = (broad[i1] - broad[i0]) / ((i1 - i0) * MC); bgy[k] = (broad[j1] - broad[j0]) / ((j1 - j0) / MW * MC); }
  return TCACHE = { key, gx0, gy0, GW, GH, he, cover, raw, bgx, bgy, MC, MW, MH, strokes: new Map() };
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
function rawAt(T, wx, wy) {
  let x = (wx - T.gx0) / T.MC, y = (wy - T.gy0) / T.MC;
  x = x < 0 ? 0 : x > T.MW - 1.001 ? T.MW - 1.001 : x; y = y < 0 ? 0 : y > T.MH - 1.001 ? T.MH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.MW + i, a = T.raw;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + T.MW] * (1 - tx) + a[k + T.MW + 1] * tx) * ty;
}

/* ---------- the relief: hachures down every slope, whatever the light (they depend on the sun's side only) ---------- */
// a tapered stroke from (ax, ay) to (bx, by): thin, swelling a little past its start, thin again
function lens(p, ax, ay, bx, by, w) {
  const dx = bx - ax, dy = by - ay, l = Math.hypot(dx, dy) || 1, nx = -dy / l * w * .5, ny = dx / l * w * .5;
  const m1x = ax + dx * .3, m1y = ay + dy * .3, m2x = ax + dx * .62, m2y = ay + dy * .62;
  p.moveTo(ax, ay); p.lineTo(m1x + nx, m1y + ny); p.lineTo(m2x + nx * .7, m2y + ny * .7); p.lineTo(bx, by); p.lineTo(m2x - nx * .7, m2y - ny * .7); p.lineTo(m1x - nx, m1y - ny); p.closePath();
}
function strokes(m, W, T, side, DW, DH) {
  const key = side + '|' + m.K + '|' + DW + 'x' + DH;
  if (T.strokes.has(key)) return T.strokes.get(key);
  const K = m.K, cv = new OffscreenCanvas(DW, DH), x = cv.getContext('2d');
  x.setTransform(K, 0, 0, K, -m.LX * K, -m.OY * K); x.fillStyle = '#000'; x.strokeStyle = '#000'; x.lineCap = 'round';
  const SUN = [-side * Math.cos(SUN_A), -Math.sin(SUN_A)], minW = .7 / K;
  const vx0 = m.LX - 4, vy0 = m.OY - 4, vx1 = m.LX + m.SW + 4, vy1 = m.OY + m.SH + 4;
  const fillW = (p, a) => { x.globalAlpha = a; x.fill(p); };
  const W2 = w => w < minW ? minW : w;
  // the land's own slopes first (the craters, drawn over them, erase what lies beneath): short strokes down the fall
  // line, more and heavier where it's steep, heavier again on slopes turned from the sun
  { const SP = 2.7, sL = (W.S + 909) | 0, hv = [], md = [], lt = [], f2 = v => Math.round(v * 50) / 50;   // (as path strings: far quicker than a Path2D call a point)
    for (let gy = Math.floor(vy0 / SP); gy <= Math.ceil(vy1 / SP); gy++) for (let gx = Math.floor(vx0 / SP); gx <= Math.ceil(vx1 / SP); gx++) {
      const hA = ihash(gx, gy, sL), px = (gx + (hA & 1023) / 1023) * SP, py = (gy + ((hA >>> 10) & 1023) / 1023) * SP;
      const gxv = gridAt(T, T.bgx, px, py), gyv = gridAt(T, T.bgy, px, py);
      const g = Math.hypot(gxv, gyv), st = smooth(.0011, .0062, g);
      if (st <= 0 || ((hA >>> 20) & 1023) / 1023 > st * 1.15) continue;
      const ux = -gxv / g, uy = -gyv / g, shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1])), lit = Math.max(0, ux * SUN[0] + uy * SUN[1]);
      const L = 1.3 + 2.6 * st * (.6 + .4 * ((hA >>> 4) & 63) / 63), w = (.18 + .5 * st) * (.75 + .6 * shade) * (1 - .3 * lit);
      const p = shade > .5 ? hv : lit > .4 ? lt : md, hw = W2(w) * .5, ax = px - ux * L * .3, ay = py - uy * L * .3, mx = px - ux * L * .05, my = py - uy * L * .05;
      p.push(`M${f2(ax)} ${f2(ay)}L${f2(mx - uy * hw)} ${f2(my + ux * hw)}L${f2(px + ux * L * .7)} ${f2(py + uy * L * .7)}L${f2(mx + uy * hw)} ${f2(my - ux * hw)}Z`);
    }
    fillW(new Path2D(lt.join('')), .42); fillW(new Path2D(md.join('')), .58); fillW(new Path2D(hv.join('')), .8); }
  for (const c of W.cr) {
    const [cx, cy, , , , , , kind] = c; if (kind === 4) continue;
    const sh = craterShape(c), r = sh.r, R = sh.R, reachR = r * (r < 3.2 ? 1.4 : sh.cop ? 2.6 : sh.hero ? 2.1 : 1.8);
    if (cx + reachR < vx0 || cx - reachR > vx1 || cy + reachR < vy0 || cy - reachR > vy1) continue;
    const life = .6 + .4 * sh.age;
    // a younger crater erases the lines of an older one beneath it
    x.globalCompositeOperation = 'destination-out'; x.globalAlpha = 1; x.beginPath(); x.arc(cx, cy, r * (r < 3.2 ? 1.3 : sh.hero ? 1.5 : 1.38), 0, TAU); x.fill();
    x.globalCompositeOperation = 'source-over';
    if (r < 3.2) {   // a craterlet: its shaded inner wall, a little crescent; a few hairs on its outer slope away from the sun
      const p = new Path2D(), a0 = Math.atan2(SUN[1], SUN[0]);
      p.arc(cx, cy, r * .95, a0 - 1.3, a0 + 1.3); p.arc(cx + SUN[0] * r * .4, cy + SUN[1] * r * .4, r * .62, a0 + 1.05, a0 - 1.05, true); p.closePath();
      fillW(p, .62 * life);
      if (r > 2) { const o = new Path2D(); for (let q = -2; q <= 2; q++) { const a = a0 + Math.PI + q * .5; lens(o, cx + Math.cos(a) * r * 1.1, cy + Math.sin(a) * r * 1.1, cx + Math.cos(a) * r * 1.8, cy + Math.sin(a) * r * 1.8, W2(.22)); } fillW(o, .4 * life); }
      continue;
    }
    const inner = new Path2D(), outer = new Path2D(), heavy = new Path2D(), light = new Path2D();
    const sc = Math.min(1, .55 + r / 45), terr = sh.terr;
    // the inner walls: a short dense ring of strokes down the slope, all round (lighter where it faces the sun); a ring per terrace
    const bands = terr ? Array.from({ length: terr + 1 }, (_, b) => { const f = sh.floor, top = 1 - b * (1 - f) / (terr + 1); return [top, top - (1 - f) / (terr + 1) * .8]; }) : [[1, sh.floor ? sh.floor + (1 - sh.floor) * .12 : .45]];
    for (const [d0, d1] of bands) {
      const n = Math.max(14, Math.round(TAU * r * d0 / (r < 8 ? 1.45 : 1.2))), lower = d0 < .99;
      for (let q = 0; q < n; q++) {
        const a = (q + (R() - .5) * .6) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), sh0 = ux * SUN[0] + uy * SUN[1], shade = Math.max(0, sh0), lit = Math.max(0, -sh0);
        if (lower && R() < .25 + .4 * lit) continue;
        if (lit > .5 && R() < .3) continue;                          // (the lit wall: lighter, a little sparser)
        const k = rimAt(sh, a), rr = r * d0 * k;
        const len = (d0 - d1) * (sh.floor && !terr ? .45 + .4 * R() : .7 + .35 * R()) * (.75 + .35 * shade), w = (.3 + .95 * Math.pow(shade, 1.2)) * sc * life * (lower ? .7 : 1) * (1 - .25 * lit);
        const sx = cx + ux * rr, sy = cy + uy * rr, ex = cx + ux * r * k * (d0 - len), ey = cy + uy * r * k * (d0 - len);
        lens(shade > .45 ? heavy : lit > .3 ? light : inner, sx, sy, ex, ey, W2(w));
      }
    }
    // the outer slopes: longer, sparser strokes running down and away, all round, heavier on the side turned from the sun
    const no = Math.max(14, Math.round(TAU * r / (r < 8 ? 1.45 : 1.35)));
    for (let q = 0; q < no; q++) {
      const a = (q + (R() - .5) * .8) / no * TAU, ux = Math.cos(a), uy = Math.sin(a), sh0 = -(ux * SUN[0] + uy * SUN[1]), shade = Math.max(0, sh0), lit = Math.max(0, -sh0);
      if (lit > .4 && R() < .35) continue;
      const k = rimAt(sh, a), d0 = (1.03 + .07 * R()) * k, len = (sh.hero ? .13 + .2 * R() : r < 8 ? .2 + .22 * R() : .16 + .26 * R()) * (.7 + .45 * shade);
      const w = (.28 + .7 * Math.pow(shade, 1.1)) * sc * life * (1 - .25 * lit);
      lens(shade > .55 ? heavy : lit > .3 ? light : outer, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2(w));
    }
    // a young rayed crater's ejecta: thin tapered strokes running out over its rampart, in loose bundles
    if (sh.cop) {
      const ne = Math.round(TAU * r / 1.5);
      for (let q = 0; q < ne; q++) {
        const a = (q + (R() - .5) * .9) / ne * TAU, bundle = .5 + .5 * Math.sin(a * 9 + r) * Math.sin(a * 4 + 1.7); if (R() > .35 + .6 * bundle) continue;
        const ux = Math.cos(a), uy = Math.sin(a), shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1])), d0 = (1.28 + .2 * R()) * rimAt(sh, a), len = (.25 + .7 * R() * R()) * (.6 + .5 * bundle);
        lens(shade > .55 ? heavy : light, cx + ux * r * d0, cy + uy * r * d0, cx + ux * r * (d0 + len), cy + uy * r * (d0 + len), W2((.16 + .4 * shade) * (.7 + .5 * bundle)));
      }
    }
    // central peaks: small hachured cones, heavier on the side turned from the sun
    for (const [px, py, , pw] of sh.peaks) {
      if (pw < 1.15) continue;                                             // (too small to engrave: a dot in the middle; its shadow still shows it)
      const n = 9 + Math.round(pw * 1.2), L = pw * 1.9;
      for (let q = 0; q < n; q++) { const a = (q + R() * .5) / n * TAU, ux = Math.cos(a), uy = Math.sin(a), shade = Math.max(0, -(ux * SUN[0] + uy * SUN[1]));
        const LL = L * (.55 + .6 * shade);
        lens(shade > .4 ? heavy : light, cx + px + ux * LL * .1, cy + py + uy * LL * .1, cx + px + ux * LL, cy + py + uy * LL, W2((.14 + .7 * shade) * sc)); }
    }
    fillW(light, .52 * life); fillW(outer, .72 * life); fillW(inner, .8 * life); fillW(heavy, .95 * life);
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

/* ---------- engraved line families: analytic, per pixel ----------
   Lines run along (dx, dy); u is the distance across them. Line k sits at k·p, moved by its own offset (±10% of p)
   and a slow wander. Coverage is the overlap of the line's band with a pixel-wide box. */
const FW = 1.2;
function family(dx, dy, p, s, U0, U1) {
  const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  const k0 = Math.floor(U0 / p) - 2, n = Math.ceil(U1 / p) + 2 - k0 + 1;
  const J = new Float32Array(n), A = new Float32Array(n), O = new Float32Array(n), PH = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = k0 + i; J[i] = (hash(k, 1, s) - .5) * .2 * p; A[i] = (.008 + .012 * hash(k, 2, s)) * p; O[i] = TAU / (160 + 260 * hash(k, 3, s)); PH[i] = hash(k, 4, s) * TAU; }
  return { dx, dy, nx: dy, ny: -dx, p, k0, n, J, A, O, PH };
}
const uRange = (dx, dy, x0, y0, x1, y1) => { const l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l, us = [x0 * nx + y0 * ny, x1 * nx + y0 * ny, x0 * nx + y1 * ny, x1 * nx + y1 * ny]; return [Math.min(...us), Math.max(...us)]; };
function cover(F, X, Y, w) {
  const u = X * F.nx + Y * F.ny, t = X * F.dx + Y * F.dy, kf = u / F.p, k = Math.round(kf), i = k - F.k0;
  if (i < 1 || i >= F.n - 1) return 0;
  const hf = FW * .5, hw = w * .5; let c = 0;
  for (let q = 0; q < 2; q++) {
    const j = q === 0 ? i : kf > k ? i + 1 : i - 1;
    const d = u - ((j + F.k0) * F.p + F.J[j] + F.A[j] * fsin(t * F.O[j] + F.PH[j])), a = (d - hw > -hf ? d - hw : -hf), b = (d + hw < hf ? d + hw : hf); if (b > a) c += b - a;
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
  m = Object.assign({}, m, { LX: m.OX + (m.shift || 0) });             // the land under this display
  const shift = m.shift || 0;
  const W = world(m), tA = performance.now(), T = terrain(m, W), tB = performance.now();
  const ST = strokes(m, W, T, side, DW, DH), tC = performance.now();
  const OXd = Math.round(m.OX * K), OYd = Math.round(m.OY * K), S = W.S;
  const A = m.A || 0, NEW = m.newness || 0, kap = m.kappa;
  const termX = wy => { const v = m.uh > 0 ? (wy - m.uh / 2) / (m.uh / 2) : 0; return m.X0 + m.c * (1 - v * v); };
  const dTat = (wx, wy) => side > 0 ? termX(wy) - wx : wx - termX(wy);   // > 0: on the sun's side of the terminator (points)

  // the light: swept along lines running away from the sun, keeping the horizon; the sun's ray climbs by t per point,
  // t growing with the distance from the terminator (negative past it: only the highest places still catch it). For
  // each shadowed pixel, how far its shadow still runs before the floor is lit again (its lines taper to that tip)
  const sh = new Uint8Array(DW * DH), tip = new Uint8Array(DW * DH), bas = new Uint8Array(DW * DH), q = Math.tan(SUN_A), MK = Math.ceil(64 * K), stepPt = Math.hypot(1, q) / K, boost = A * 2;
  const span = DW + MK, lineIdx = new Int32Array(span), lineSh = new Uint8Array(span);
  if (A < 1) for (let y0 = -Math.ceil(q * span) - 1; y0 < DH; y0++) {   // (a full Moon casts no shadow: nothing to sweep)
    let hz = -1e9, hp = -1e9, started = false, n = 0, fr = 0;
    for (let i = 0; i < span; i++) {
      const x = side > 0 ? i - MK : DW - 1 + MK - i, y = y0 + q * i;
      if (y < -MK || y > DH + MK) { started = false; continue; }
      const wx = m.OX + (x + .5) / K, wy = m.OY + (y + .5) / K, dT = dTat(wx, wy), h = heAt(T, wx + shift, wy);
      if (!started) { started = true; hz = dT < 0 ? kap * dT * dT * .5 : -1e9; hp = -1e9; }
      const t = kap * dT + boost;
      hz = (hz > hp ? hz : hp) - t * stepPt;
      let sv = 0;
      if (hz > h) { const eps = Math.abs(t) * stepPt + (hp > -1e8 ? Math.abs(h - hp) : 0) + 1e-6, s = (hz - h) / eps; sv = s >= 1 ? 255 : s * 255; }
      const yy = Math.round(y), inside = x >= 0 && x < DW && yy >= 0 && yy < DH;
      lineIdx[n] = inside ? yy * DW + x : -1; lineSh[n] = sv; n++;
      fr = sv > 128 ? fr + 1 : 0;
      if (inside && sv) { const idx = yy * DW + x; sh[idx] = sv; bas[idx] = fr * stepPt * 32 > 255 ? 255 : fr * stepPt * 32; }
      hp = h;
    }
    // back along the line: the distance to each shadow's tip
    let run = 0;
    for (let k = n - 1; k >= 0; k--) { if (lineSh[k] > 128) run++; else run = 0; const idx = lineIdx[k]; if (idx >= 0 && lineSh[k]) tip[idx] = run * stepPt * 8 > 255 ? 255 : run * stepPt * 8; }
  }
  const tD = performance.now();

  const margins = m.margins || [];
  // the dark: one family of lines along the sun's direction, at least 4 device px apart (a little more on a 1x screen),
  // ~42% luminance: the night, the crater shadows and the plateaus' cast shadows all share it
  const box = [OXd - 4, OYd - 4, OXd + DW + 4, OYd + DH + 4], fine = K >= 1.5;
  const PD = fine ? 4.6 : 5.2, ax = side * Math.cos(SUN_A), ay = Math.sin(SUN_A);
  const FD = family(ax, ay, PD, S + 727, ...uRange(ax, ay, ...box));
  const wNight = PD * .59 * (1 + .12 * NEW), wMax = PD * .9;
  // the rays of the fresh named craters (in the albedo of a high sun): crisp-edged breaks, tapering to points
  const rays = [];
  if (A > 0) for (const c of W.cops) { const R = rng(ihash(5, 5, c[6])); for (let i = 0; i < 18; i++) { const a = R() * TAU; rays.push([c[0] - shift, c[1], c[2], Math.cos(a), Math.sin(a), 2.5 + 5 * R(), c[2] * (2.4 + 4.6 * R())]); } }
  // drawn once into a mask (anti-aliased: crisp, not glowing), not tested pixel by pixel
  let RM = null;
  if (rays.length) {
    const rc = new OffscreenCanvas(DW, DH), rx = rc.getContext('2d'), P = [];
    rx.setTransform(K, 0, 0, K, -m.OX * K, -m.OY * K);
    for (const [cx, cy, r, ux, uy, w, L] of rays) {
      if (Math.max(cx, cx + ux * L) + w < m.OX || Math.min(cx, cx + ux * L) - w > m.OX + m.SW || Math.max(cy, cy + uy * L) + w < m.OY || Math.min(cy, cy + uy * L) - w > m.OY + m.SH) continue;
      const a0 = r * 1.2, N = 12, sideA = [], sideB = [];
      for (let q = 0; q <= N; q++) { const f = q / N, al = a0 + (L - a0) * f, hw = w * Math.min(1, f * 6) * (1 - f) * 1.15, px = cx + ux * al, py = cy + uy * al;
        sideA.push(`${(px + uy * hw).toFixed(2)} ${(py - ux * hw).toFixed(2)}`); sideB.push(`${(px - uy * hw).toFixed(2)} ${(py + ux * hw).toFixed(2)}`); }
      P.push('M' + sideA.join('L') + 'L' + sideB.reverse().join('L') + 'Z');
    }
    if (P.length) { rx.fillStyle = '#000'; rx.fill(new Path2D(P.join(''))); const d = rx.getImageData(0, 0, DW, DH).data; RM = new Uint8Array(DW * DH); for (let i = 0, o = 3; i < RM.length; i++, o += 4) RM[i] = d[o]; }
  }
  const G = grain(), RP = Math.max(2.1 * K, 3.4);
  const isRule = Y => { const a = Y / RP + .12 * vnoise(Y / 13, 0, S + 606), b = (Y - 1) / RP + .12 * vnoise((Y - 1) / 13, 0, S + 606); return Math.floor(a) !== Math.floor(b); };
  const ruleA = Math.min(.5, (.068 * RP) * (1 + .7 * A));
  const out = new OffscreenCanvas(DW, DH), x = out.getContext('2d');
  const SA = ST.a, BAND = 128, stip = .03 * A;
  const rowOut = new Uint8Array(DW);
  for (let by = 0; by < DH; by += BAND) {
    const bh = Math.min(BAND, DH - by), img = x.createImageData(DW, bh), d = img.data;
    for (let ry = 0; ry < bh; ry++) {
      const py = by + ry, Y = py + OYd, wy = m.OY + (py + .5) / K, rule = isRule(Y), tx = termX(wy), rag = (hash(Y, 3, S + 13) - .5) * .02;   // (the ruling ends raggedly, row by row)
      rowOut.fill(0);
      for (const g of margins) if (wy >= g[1] && wy < g[3]) { const a = Math.max(0, Math.floor((g[0] - m.OX) * K)), b = Math.min(DW, Math.ceil((g[2] - m.OX) * K)); for (let i = a; i < b; i++) rowOut[i] = 1; }
      const gyy = Math.min(T.GH - 1, Math.max(0, Math.round(wy - T.gy0)));
      let o = ry * DW * 4;
      for (let px = 0; px < DW; px++, o += 4) {
        const X = px + OXd, g0 = G[((Y & 255) << 8) | (X & 255)], r0 = 241 + g0, g1 = 233 + g0, b0 = 214 + g0 * .9;
        if (rowOut[px]) { d[o] = r0; d[o + 1] = g1; d[o + 2] = b0; d[o + 3] = 255; continue; }
        const wx = m.OX + (px + .5) / K, lx = wx + shift, dT = side > 0 ? tx - wx : wx - tx, idx = py * DW + px;
        const s = sh[idx] / 255 * (1 - A), sa = SA[idx] / 255;
        let ink = 0, mare = -1;
        if (s < 1) {
          // lit: the maria's ruling (ragged at the shore, broken by rays), the relief's hachures
          const ray = RM ? RM[idx] / 255 : 0;
          if (rule) { mare = rawAt(T, lx, wy) - MARE_T + rag;
            if (mare > 0) { if (!T.cover[gyy * T.GW + Math.min(T.GW - 1, Math.max(0, Math.round(lx - T.gx0)))]) ink = ruleA * (1 - ray); }
            else if (stip && ray < .5 && hash(X, Y, 919) < stip) ink = .45; }
          else if (stip && ray < .5 && hash(X, Y, 919) < stip && rawAt(T, lx, wy) - MARE_T + rag <= 0) ink = .45;   // (the highland's stipple)
          if (sa) { const k = sa * (1 - .35 * A) * (1 - .7 * ray); ink = ink + k - ink * k; }
          ink *= 1 - s;
        }
        if (s > 0) {
          // unlit: the one dark. In the night flat (its lines a little heavier on the relief's slopes and the maria: the
          // land shows only through their weight); a shadow's lines swell from its tapered tip to solid
          let w;
          if (dT < 0) { if (mare < -.9) mare = rawAt(T, lx, wy) - MARE_T; w = wNight * (1 + .6 * sa + (mare > 0 ? .06 : 0)); }
          else { const tp = tip[idx] / 8, fb = bas[idx] / 32;   // (from a fine tip, swelling into the dark, and solid at the crest that casts it)
            w = wNight * (.3 + .78 * smooth(0, 9, tp)) * (1 + .2 * sa); w += (PD * 1.05 - w) * (1 - smooth(.9, 2.4, fb)) * smooth(0, 1.2, tp); }
          const u = cover(FD, X, Y, w < wMax ? w : wMax) * .97 * s;
          ink = ink + u - ink * u;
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
  // the craters a name must keep clear of (display points)
  const craters = [];
  for (const c of W.cr) { if (c[7] === 4 || c[2] < 5) continue; const cx = c[0] - shift - m.OX, cy = c[1] - m.OY; if (cx + c[2] < 0 || cy + c[2] < 0 || cx - c[2] > m.SW || cy - c[2] > m.SH) continue; craters.push([Math.round(cx), Math.round(cy), Math.round(c[2])]); }
  return { plate: true, gen: m.gen, side, K, bitmap, craters, ms: Math.round(performance.now() - t0),
    split: `world ${(tA - t0).toFixed(0)} land ${(tB - tA).toFixed(0)} relief ${(tC - tB).toFixed(0)} light ${(tD - tC).toFixed(0)} pixels ${(tE - tD).toFixed(0)}` };
}

self.onmessage = e => {
  const m = e.data;
  if (m.plate) { try { const out = plate(m); self.postMessage(out, [out.bitmap]); } catch (err) { self.postMessage({ plate: true, gen: m.gen, failed: String(err && err.stack || err) }); } }
};
