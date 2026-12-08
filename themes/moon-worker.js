// Moon Surface: the engraved plate and its night, drawn off the main thread (a Web Worker with an OffscreenCanvas).
//
// The land is one world across every display (world points, seeded by the user's seed); each page asks for its own
// slice at its own device resolution. Everything fine is drawn per device pixel, never scaled afterwards:
//   - paper, ruled maria (horizontal rules snapped to pixel rows, spacing varied so it never beats) and the cast
//     shadows' hatching are computed pixel by pixel, the hatch lines as analytically antialiased bands whose spacing
//     and run wander a little line by line (a ruling engine's slight irregularity: no regular beat with the pixel grid);
//   - hachures, crater rims and the plate's rules are short strokes on top;
//   - the night is a separate picture: two families of hatch lines that taper in across the terminator, with the
//     highest rims and peaks just past it catching the light.
'use strict';
const INK = [27, 22, 16];
const TAU = Math.PI * 2, SUN_A = .28, TAN_E = .026;

/* ---------- hashing and noise (world coordinates: the same land on every display) ---------- */
function hash(ix, iy, s) {
  let h = Math.imul(ix | 0, 0x27d4eb2d) ^ Math.imul(iy | 0, 0x165667b1) ^ Math.imul(s | 0, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b); h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function vnoise(x, y, s) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi, s), b = hash(xi + 1, yi, s), c = hash(xi, yi + 1, s), d = hash(xi + 1, yi + 1, s);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function fbm(x, y, o, s) { let t = 0, a = .5, f = 1; for (let i = 0; i < o; i++) { t += a * vnoise(x * f, y * f, s + i * 1013); a *= .5; f *= 2.03; } return t; }
function rng(seed) { let a = seed >>> 0; return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
// a sine table: the hatch lines' slow wander is evaluated per pixel
const SIN_N = 4096, SINT = new Float32Array(SIN_N + 1);
for (let i = 0; i <= SIN_N; i++) SINT[i] = Math.sin(i / SIN_N * TAU);
const fsin = a => { let t = a * (SIN_N / TAU); t -= Math.floor(t / SIN_N) * SIN_N; const i = t | 0; return SINT[i] + (SINT[i + 1] - SINT[i]) * (t - i); };

/* ---------- the world: craters (a few heroes, then a power law, kept apart), maria, rilles ----------
   Placed by fixed world cells, each hashed with (cell, seed): the same places keep the same craters whatever the
   world's size (a resize or another display only adds or takes away land at the edges). A candidate gives way to a
   bigger one (ties by hash) in its own or a neighbouring cell, so a cell's craters depend on its neighbours'
   candidates only, never on the order cells are made in. The world's size only filters which are kept. */
const CELL = 512, HCELL = 900, CELL_TRIES = Math.round(CELL * CELL / 1000), CELL_CAP = Math.round(CELL * CELL * 6.2e-4);
let CELLS = null;   // per seed: candidate lists by cell
function cellsFor(S) {
  if (!CELLS || CELLS.S !== S) {
    const sM = (S + 101) | 0;
    CELLS = { S, body: new Map(), hero: new Map(), heroOk: new Map(), bodyOk: new Map(), rille: new Map(), mareAt: (x, y) => smooth(.47, .58, fbm(x / 430 + 5, y / 430 + 3, 3, sM)) };
  }
  return CELLS;
}
// one cell's candidates, before giving way: [x, y, r, depth factor, priority]
function heroCands(C, i, j) {
  const k = i + ',' + j; let out = C.hero.get(k); if (out) return out;
  const R = rng(hash(i, j, C.S ^ 0x4e3a1)), n = 2 + (R() < .35 ? 1 : 0); out = [];
  for (let q = 0; q < n; q++) { const big = q === 0 && R() < .45, r = big ? 54 + R() * 12 : 30 + R() * 22;
    out.push([(i + .08 + .84 * R()) * HCELL, (j + .08 + .84 * R()) * HCELL, r, .9 + R() * .1, r + R() * 1e-3]); }
  C.hero.set(k, out); return out;
}
function heroesIn(C, i, j) {   // a hero cell's heroes, kept apart from bigger ones nearby
  const k = i + ',' + j; let out = C.heroOk.get(k); if (out) return out;
  const near = []; for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) near.push(...heroCands(C, a, b));
  out = heroCands(C, i, j).filter(h => !near.some(o => o !== h && o[4] > h[4] && Math.hypot(o[0] - h[0], o[1] - h[1]) < (o[2] + h[2]) * 2.1));
  C.heroOk.set(k, out); return out;
}
function bodyCands(C, i, j) {
  const k = i + ',' + j; let out = C.body.get(k); if (out) return out;
  const R = rng(hash(i, j, C.S ^ 0x2545F491)); out = [];
  for (let q = 0; q < CELL_TRIES; q++) {
    const r = 2 + 46 * Math.pow(R(), 5.5), cx = (i + R()) * CELL, cy = (j + R()) * CELL, a = R(), b = R(), t = R();
    if (r > 5 && a < .7 && C.mareAt(cx, cy) > .5) continue;
    out.push([cx, cy, r, .7 + b * .3, r + t * 1e-3]);
  }
  C.body.set(k, out); return out;
}
function bodyIn(C, i, j) {
  const k = i + ',' + j; let out = C.bodyOk.get(k); if (out) return out;
  const big = [], heroes = [];
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) for (const c of bodyCands(C, a, b)) if (c[2] > 9) big.push(c);
  const h0 = Math.floor((i * CELL - 140) / HCELL), h1 = Math.floor(((i + 1) * CELL + 140) / HCELL), v0 = Math.floor((j * CELL - 140) / HCELL), v1 = Math.floor(((j + 1) * CELL + 140) / HCELL);
  for (let b = v0; b <= v1; b++) for (let a = h0; a <= h1; a++) heroes.push(...heroesIn(C, a, b));
  out = [];
  for (const c of bodyCands(C, i, j)) {
    if (out.length >= CELL_CAP) break;
    if (c[2] > 9 && (heroes.some(h => Math.hypot(h[0] - c[0], h[1] - c[1]) < (h[2] + c[2]) * .95) || big.some(o => o !== c && o[4] > c[4] && Math.hypot(o[0] - c[0], o[1] - c[1]) < (o[2] + c[2]) * .95))) continue;
    out.push(c);
  }
  C.bodyOk.set(k, out); return out;
}
function rilleIn(C, i, j) {   // a winding valley across the maria, most hero cells have one
  const k = i + ',' + j; if (C.rille.has(k)) return C.rille.get(k);
  const R = rng(hash(i, j, C.S ^ 0x7111e)); let pts = null;
  if (R() < .9) {
    let best = null;
    for (let t = 0; t < 48; t++) { const x = (i + .1 + .8 * R()) * HCELL, y = (j + .1 + .8 * R()) * HCELL, v = C.mareAt(x, y); if (!best || v > best[2]) best = [x, y, v]; }
    const ang = R() * TAU, len = 300 + R() * 200, f1 = 15 + R() * 8, f2 = 9 + R() * 4, a1 = 30 + R() * 16, a2 = 18 + R() * 12, p1 = R() * TAU, p2 = R() * TAU;
    const ca = Math.cos(ang), sa = Math.sin(ang), n = Math.ceil(len); pts = new Float32Array(2 * (n + 1)); pts.cx = best[0]; pts.cy = best[1];
    for (let q = 0; q <= n; q++) { const s = q / n, al = len * (s - .5) + a2 * .6 * Math.sin(s * f2 + p2), of = a1 * Math.sin(s * f1 + p1);
      pts[2 * q] = best[0] + ca * al - sa * of; pts[2 * q + 1] = best[1] + sa * al + ca * of; }
  }
  C.rille.set(k, pts); return pts;
}
// the craters and rilles reaching this display (with a margin), inside the world
let WORLD = null;
function world(m) {
  const S = m.seed >>> 0, x0 = m.OX - 200, y0 = m.OY - 200, x1 = m.OX + m.SW + 200, y1 = m.OY + m.SH + 200;
  const key = [S, Math.round(x0), Math.round(y0), Math.round(x1), Math.round(y1), Math.round(m.uw), Math.round(m.uh)].join('|');
  if (WORLD && WORLD.key === key) return WORLD;
  const C = cellsFor(S), inWorld = c => c[0] >= 0 && c[1] >= 0 && c[0] <= m.uw && c[1] <= m.uh, reach = c => c[0] + c[2] * 2.6 > x0 && c[0] - c[2] * 2.6 < x1 && c[1] + c[2] * 2.6 > y0 && c[1] - c[2] * 2.6 < y1;
  const cr = [];
  for (let b = Math.floor((y0 - 180) / HCELL); b <= Math.floor((y1 + 180) / HCELL); b++) for (let a = Math.floor((x0 - 180) / HCELL); a <= Math.floor((x1 + 180) / HCELL); a++)
    for (const h of heroesIn(C, a, b)) if (inWorld(h) && reach(h)) cr.push(h);
  for (let b = Math.floor((y0 - 130) / CELL); b <= Math.floor((y1 + 130) / CELL); b++) for (let a = Math.floor((x0 - 130) / CELL); a <= Math.floor((x1 + 130) / CELL); a++)
    for (const c of bodyIn(C, a, b)) if (inWorld(c) && reach(c)) cr.push(c);
  const rilles = [];
  for (let b = Math.floor((y0 - 600) / HCELL); b <= Math.floor((y1 + 600) / HCELL); b++) for (let a = Math.floor((x0 - 600) / HCELL); a <= Math.floor((x1 + 600) / HCELL); a++) {
    const r = rilleIn(C, a, b); if (r && r.cx >= 0 && r.cy >= 0 && r.cx <= m.uw && r.cy <= m.uh) rilles.push(r); }
  return WORLD = { key, cr, rilles, mareAt: C.mareAt, S };
}

/* ---------- this display's stretch of land, 1 pt a cell (with a margin: shadows and slopes reach across the edge) ---------- */
const MARGIN = 72;
function terrain(m, W) {
  const gx0 = Math.floor(m.OX - MARGIN), gy0 = Math.floor(m.OY - MARGIN), GW = Math.ceil(m.SW + 2 * MARGIN) + 2, GH = Math.ceil(m.SH + 2 * MARGIN) + 2;
  const S = W.S, sB = (S + 202) | 0, sD = (S + 303) | 0, sE = (S + 404) | 0;
  // the maria and the broad swell of the land are smooth at this scale: a coarse lattice, filled in between
  const MC = 8, MW = Math.ceil(GW / MC) + 2, MH = Math.ceil(GH / MC) + 2, mare = new Float32Array(MW * MH), broad = new Float32Array(MW * MH);
  for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
    const x = gx0 + i * MC, y = gy0 + j * MC, mm = W.mareAt(x, y), base = fbm(x / 260, y / 260, 5, sB) * .9 + fbm(x / 34, y / 34, 3, sD) * .1;
    mare[j * MW + i] = mm; broad[j * MW + i] = .1 * (base * (1 - mm) + (base * .18 - .22) * mm);   // (only a tenth of it stands in the relief)
  }
  const he = new Float32Array(GW * GH);
  for (let y = 0; y < GH; y++) {
    const fy = y / MC, j = Math.floor(fy), ty = fy - j;
    for (let x = 0; x < GW; x++) { const fx = x / MC, i = Math.floor(fx), tx = fx - i, k = j * MW + i;
      he[y * GW + x] = (broad[k] * (1 - tx) + broad[k + 1] * tx) * (1 - ty) + (broad[k + MW] * (1 - tx) + broad[k + MW + 1] * tx) * ty; }
  }
  // craters: simple bowls; the big ones with flat floors, terraced walls and central peaks; ejecta all round
  for (const [cx, cy, r, kk] of W.cr) {
    const R2 = r * 2.6;
    const x0 = Math.max(0, Math.floor(cx - R2 - gx0)), x1 = Math.min(GW - 1, Math.ceil(cx + R2 - gx0)), y0 = Math.max(0, Math.floor(cy - R2 - gy0)), y1 = Math.min(GH - 1, Math.ceil(cy + R2 - gy0));
    if (x0 > x1 || y0 > y1) continue;
    const D = Math.min(.6, .05 + r / 75) * kk, rim = D * .32, big = r >= 16;
    for (let y = y0; y <= y1; y++) {
      const wy = gy0 + y, dy = wy - cy;
      for (let x = x0; x <= x1; x++) {
        const wx = gx0 + x, d = Math.sqrt((wx - cx) * (wx - cx) + dy * dy) / r; if (d > 2.6) continue;
        const e = (d - 1) / .1, ring = rim * Math.exp(-e * e);
        let v;
        if (d < 1) {
          if (!big) v = -D * (1 - d * d);
          else { const fl = -D * .82; v = d < .5 ? fl : fl + D * .82 * smooth(.5, 1, d) + D * .035 * Math.sin((d - .5) * 38) * smooth(.5, .62, d);
            const pk = d / .11; v += D * .55 * Math.exp(-pk * pk); }
          v += ring;
        } else v = ring + rim * .42 * (2.6 - d) / 1.6 * (.45 + vnoise(wx / 3.5, wy / 3.5, sE)) * Math.exp(-(d - 1) * 1.6);
        he[y * GW + x] += v;
      }
    }
  }
  // rilles: cut where the mare is
  let near = null;
  for (const pts of W.rilles) {
    for (let k = 0; k < pts.length; k += 2) {
      const px = pts[k] - gx0, py = pts[k + 1] - gy0; if (px < -6 || py < -6 || px > GW + 6 || py > GH + 6) continue;
      if (!near) { near = new Float32Array(GW * GH); near.fill(9); }
      for (let y = Math.max(0, Math.floor(py - 5)); y <= Math.min(GH - 1, Math.ceil(py + 5)); y++) for (let x = Math.max(0, Math.floor(px - 5)); x <= Math.min(GW - 1, Math.ceil(px + 5)); x++) {
        const d = Math.hypot(x - px, y - py), i = y * GW + x; if (d < near[i]) near[i] = d; }
    }
  }
  if (near) for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x, d = near[i]; if (d >= 4.5) continue;
    const fy = y / MC, j = Math.floor(fy), ty = fy - j, fx = x / MC, ii = Math.floor(fx), tx = fx - ii, k = j * MW + ii;
    const mm = (mare[k] * (1 - tx) + mare[k + 1] * tx) * (1 - ty) + (mare[k + MW] * (1 - tx) + mare[k + MW + 1] * tx) * ty;
    he[i] -= .7 * mm * Math.pow(1 - d / 4.5, 1.5); }
  return { gx0, gy0, GW, GH, he, mare, MC, MW, MH };
}
// the relief at a world point (bilinear)
function heAt(T, wx, wy) {
  let x = wx - T.gx0, y = wy - T.gy0;
  x = x < 0 ? 0 : x > T.GW - 1.001 ? T.GW - 1.001 : x; y = y < 0 ? 0 : y > T.GH - 1.001 ? T.GH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.GW + i, h = T.he;
  return (h[k] * (1 - tx) + h[k + 1] * tx) * (1 - ty) + (h[k + T.GW] * (1 - tx) + h[k + T.GW + 1] * tx) * ty;
}
function mareAtT(T, wx, wy) {
  let x = (wx - T.gx0) / T.MC, y = (wy - T.gy0) / T.MC;
  x = x < 0 ? 0 : x > T.MW - 1.001 ? T.MW - 1.001 : x; y = y < 0 ? 0 : y > T.MH - 1.001 ? T.MH - 1.001 : y;
  const i = x | 0, j = y | 0, tx = x - i, ty = y - j, k = j * T.MW + i, a = T.mare;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + T.MW] * (1 - tx) + a[k + T.MW + 1] * tx) * ty;
}

/* ---------- engraved line families: analytic, per pixel ----------
   Lines run along (dx, dy); u is the distance across them. Line k sits at k·p, moved by its own small offset and a
   slow wander along its length (never more than 0.2 p, so neighbours never touch). Coverage is the overlap of the
   line's band with a pixel-wide box (a little wider than a pixel: softer, no stair-step beat). */
const FW = 1.2;
function family(dx, dy, p, w, s, U0, U1) {
  const l = Math.hypot(dx, dy); dx /= l; dy /= l;
  const k0 = Math.floor(U0 / p) - 2, n = Math.ceil(U1 / p) + 2 - k0 + 1;
  const J = new Float32Array(n), A = new Float32Array(n), O = new Float32Array(n), PH = new Float32Array(n);
  for (let i = 0; i < n; i++) { const k = k0 + i; J[i] = (hash(k, 1, s) - .5) * .22 * p; A[i] = (.03 + .05 * hash(k, 2, s)) * p; O[i] = TAU / (110 + 220 * hash(k, 3, s)); PH[i] = hash(k, 4, s) * TAU; }
  return { dx, dy, nx: dy, ny: -dx, p, w, k0, n, J, A, O, PH };
}
// the corners of a box, across a family: the range of u to prepare lines for
const uRange = (dx, dy, x0, y0, x1, y1) => { const l = Math.hypot(dx, dy), nx = dy / l, ny = -dx / l, us = [x0 * nx + y0 * ny, x1 * nx + y0 * ny, x0 * nx + y1 * ny, x1 * nx + y1 * ny]; return [Math.min(...us), Math.max(...us)]; };
function cover(F, X, Y, w) {
  const u = X * F.nx + Y * F.ny, t = X * F.dx + Y * F.dy, kf = u / F.p, k = Math.round(kf), i = k - F.k0;
  if (i < 1 || i >= F.n - 1) return 0;
  const hw = w * .5, hf = FW * .5;
  let d = u - (k * F.p + F.J[i] + F.A[i] * fsin(t * F.O[i] + F.PH[i]));
  let a = Math.max(-hf, d - hw), b = Math.min(hf, d + hw), c = b > a ? b - a : 0;
  const j = kf > k ? i + 1 : i - 1;   // the neighbour on this side may reach too
  d = u - ((j + F.k0) * F.p + F.J[j] + F.A[j] * fsin(t * F.O[j] + F.PH[j]));
  a = Math.max(-hf, d - hw); b = Math.min(hf, d + hw); if (b > a) c += b - a;
  return c >= FW ? 1 : c / FW;
}

/* ---------- the paper ---------- */
let GRAIN = null;
function grain() {   // a 256-px tile of fine smooth noise (periodic), ±3 levels
  if (GRAIN) return GRAIN;
  GRAIN = new Float32Array(65536);
  const P = 64, sc = P / 256;
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) {
    const fx = x * sc, fy = y * sc, xi = Math.floor(fx), yi = Math.floor(fy), xf = fx - xi, yf = fy - yi, u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = hash(xi % P, yi % P, 77), b = hash((xi + 1) % P, yi % P, 77), c = hash(xi % P, (yi + 1) % P, 77), d = hash((xi + 1) % P, (yi + 1) % P, 77);
    const n = a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v, w = hash(x, y, 78);
    GRAIN[y * 256 + x] = (n - .5) * 5 + (w - .5) * 2.2;
  }
  return GRAIN;
}

/* ---------- the plate ---------- */
function plate(m) {
  const t0 = performance.now(), K = m.K, side = m.side, DW = Math.round(m.SW * K), DH = Math.round(m.SH * K);
  const W = world(m), tA = performance.now(), T = terrain(m, W), tB = performance.now();
  const OXd = Math.round(m.OX * K), OYd = Math.round(m.OY * K), S = W.S;
  const SUN = [-side * Math.cos(SUN_A), -Math.sin(SUN_A)];   // toward the sun: the left (waxing) or right (waning), a little above

  // cast shadows, from the crater relief only: swept along lines running away from the sun, keeping the horizon
  const sh = new Uint8Array(DW * DH), q = Math.tan(SUN_A), MK = Math.ceil(64 * K), stepPt = Math.hypot(1, q) / K, drop = stepPt * TAN_E, invE = K / .02;
  const span = DW + MK;
  for (let y0 = -Math.ceil(q * span) - 1; y0 < DH; y0++) {
    let hz = -1e9, hp = -1e9;
    for (let i = 0; i < span; i++) {
      const x = side > 0 ? i - MK : DW - 1 + MK - i, y = y0 + q * i;
      if (y < -MK || y > DH + MK) { hz = hp = -1e9; continue; }
      const h = heAt(T, m.OX + (x + .5) / K, m.OY + (y + .5) / K);
      hz = (hz > hp ? hz : hp) - drop;
      if (x >= 0 && x < DW) { const yy = Math.round(y); if (yy >= 0 && yy < DH) { const s = (hz - h) * invE; if (s > 0) sh[yy * DW + x] = s >= 1 ? 255 : s * 255; } }
      hp = h;
    }
  }
  const tC = performance.now();

  // paper, ruled maria and the shadows' hatching, pixel by pixel, a band at a time
  const cv = new OffscreenCanvas(DW, DH), x = cv.getContext('2d');
  const G = grain(), sF = (S + 505) | 0;
  // foxing: faint brown stains, on a coarse lattice (world points)
  const FC = 12, FWc = Math.ceil(m.SW / FC) + 3, FHc = Math.ceil(m.SH / FC) + 3, fox = new Float32Array(FWc * FHc), fx0 = Math.floor(m.OX / FC) * FC, fy0 = Math.floor(m.OY / FC) * FC;
  for (let j = 0; j < FHc; j++) for (let i = 0; i < FWc; i++) fox[j * FWc + i] = -Math.max(0, fbm((fx0 + i * FC) / 150, (fy0 + j * FC) / 150, 3, sF) - .62) * 30;
  // the maria's rules: one device row each, every ~2.1 pt (never closer than ~3.4 px), the spacing wandering a little
  const RP = Math.max(2.1 * K, 3.4), ruleA = .0557 * RP / 1;   // the same tone at every pixel density
  const isRule = Y => { const a = Y / RP + .32 * vnoise(Y / 9, 0, S + 606), b = (Y - 1) / RP + .32 * vnoise((Y - 1) / 9, 0, S + 606); return Math.floor(a) !== Math.floor(b); };
  const Fs = family(side * .36, 1, 3.4, 1.1, S + 707, ...uRange(side * .36, 1, OXd - 4, OYd - 4, OXd + DW + 4, OYd + DH + 4));
  const BAND = 128;
  for (let by = 0; by < DH; by += BAND) {
    const bh = Math.min(BAND, DH - by), img = x.createImageData(DW, bh), d = img.data;
    for (let ry = 0; ry < bh; ry++) {
      const py = by + ry, Y = py + OYd, rule = isRule(Y), wy = m.OY + (py + .5) / K;
      const gfy = (wy - fy0) / FC, gj = Math.min(FHc - 2, Math.max(0, Math.floor(gfy))), gty = gfy - gj;
      let o = ry * DW * 4;
      for (let px = 0; px < DW; px++, o += 4) {
        const X = px + OXd, wx = m.OX + (px + .5) / K;
        const gfx = (wx - fx0) / FC, gi = Math.min(FWc - 2, Math.max(0, Math.floor(gfx))), gtx = gfx - gi, fk = gj * FWc + gi;
        const fo = (fox[fk] * (1 - gtx) + fox[fk + 1] * gtx) * (1 - gty) + (fox[fk + FWc] * (1 - gtx) + fox[fk + FWc + 1] * gtx) * gty;
        const g = G[((Y & 255) << 8) | (X & 255)] + fo;
        let A = 0;
        if (rule) { const mm = smooth(.35, .75, mareAtT(T, wx, wy)); if (mm > 0) A = ruleA * mm; }
        const s = sh[py * DW + px];
        if (s) { const a = .82 * cover(Fs, X, Y, Fs.w) * s / 255; A = A + a - A * a; }
        const r0 = 240 + g, g0 = 232 + g, b0 = 212 + g * .9;
        d[o] = r0 + (INK[0] - r0) * A; d[o + 1] = g0 + (INK[1] - g0) * A; d[o + 2] = b0 + (INK[2] - b0) * A; d[o + 3] = 255;
      }
    }
    x.putImageData(img, 0, by);
  }
  const tD = performance.now();

  // hachures: short strokes down the slopes, heavier where the slope turns from the sun; batched by weight and tone
  x.setTransform(K, 0, 0, K, -m.OX * K, -m.OY * K); x.lineCap = 'round';
  const GS = 2.4, sH = (S + 808) | 0, NA = 4, NWt = 5, paths = [], dots = new Path2D();
  for (let i = 0; i < NA * NWt; i++) paths.push(new Path2D());
  const i0 = Math.floor((m.OX - 6) / GS), i1 = Math.ceil((m.OX + m.SW + 6) / GS), j0 = Math.floor((m.OY - 6) / GS), j1 = Math.ceil((m.OY + m.SH + 6) / GS);
  const minW = .55 / K;   // thinner than ~half a device pixel reads as grey fuzz: thicker and lighter instead
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
    const px = i * GS + 1.2 + (hash(i, j, sH) - .5) * 1.6, py = j * GS + 1.2 + (hash(i, j, sH + 1) - .5) * 1.6;
    const gx = (heAt(T, px + 1, py) - heAt(T, px - 1, py)) / 2, gy = (heAt(T, px, py + 1) - heAt(T, px, py - 1)) / 2, gl = Math.hypot(gx, gy), s = gl * 40;
    if (s < .42) { if (hash(i, j, sH + 2) < .008) dots.rect(px, py, .7, .7); continue; }
    const ux = gx / gl, uy = gy / gl, facing = Math.max(0, -(ux * SUN[0] + uy * SUN[1]));
    if (hash(i, j, sH + 3) > Math.min(1, s * .7) * (.35 + .65 * facing)) continue;
    const len = 1.2 + 2.6 * Math.min(1, s * .45);
    let wgt = .22 + .55 * facing * Math.min(1, s * .6), alpha = .45 + .45 * facing;
    if (wgt < minW) { alpha *= wgt / minW; wgt = minW; }
    const ai = clamp(Math.round((alpha - .2) / .7 * (NA - 1)), 0, NA - 1), wi = clamp(Math.round((wgt - minW) / Math.max(.01, .77 - minW) * (NWt - 1)), 0, NWt - 1);
    const p = paths[ai * NWt + wi]; p.moveTo(px - ux * len * .5, py - uy * len * .5); p.lineTo(px + ux * len * .5, py + uy * len * .5);
  }
  for (let ai = 0; ai < NA; ai++) for (let wi = 0; wi < NWt; wi++) {
    x.globalAlpha = .2 + .7 * ai / (NA - 1); x.lineWidth = minW + (Math.max(minW, .77) - minW) * wi / (NWt - 1); x.strokeStyle = `rgb(${INK})`; x.stroke(paths[ai * NWt + wi]);
  }
  x.globalAlpha = .55; x.fillStyle = `rgb(${INK})`; x.fill(dots); x.globalAlpha = 1;
  const tE = performance.now();

  // rims inked on the far side (it faces the sun); the bigger craters' a little heavier
  const far = Math.atan2(-SUN[1], -SUN[0]), sR = (S + 909) | 0;
  for (const [cx, cy, r] of W.cr) {
    if (r < 4 || cx + r < m.OX - 4 || cx - r > m.OX + m.SW + 4 || cy + r < m.OY - 4 || cy - r > m.OY + m.SH + 4) continue;
    x.strokeStyle = `rgba(${INK},${Math.min(.7, .3 + r / 70)})`; x.lineWidth = Math.max(Math.min(.9, .35 + r / 90), .5 / K); x.beginPath();
    for (let a = far - 1.35, f = true; a <= far + 1.35; a += Math.min(.05, 2 / r), f = false) {
      const rr = r * (1 + (vnoise((cx + Math.cos(a) * 3) / 1, (cy + Math.sin(a) * 3) / 1, sR) - .5) * .06), qx = cx + Math.cos(a) * rr, qy = cy + Math.sin(a) * rr;
      if (f) x.moveTo(qx, qy); else x.lineTo(qx, qy);
    }
    x.stroke();
  }
  // the plate's rules, round the world's outer edges (snapped to device pixels)
  x.setTransform(1, 0, 0, 1, 0, 0); x.strokeStyle = `rgba(${INK},.9)`;
  for (const r of m.rules || []) {
    const lw = Math.max(1, Math.round(r.w * K)), off = (lw & 1) ? .5 : 0, sx = v => Math.round(v * K - OXd) + off, sy = v => Math.round(v * K - OYd) + off;
    x.lineWidth = lw; x.beginPath();
    if (r.y0 === r.y1) { x.moveTo(Math.round(r.x0 * K - OXd), sy(r.y0)); x.lineTo(Math.round(r.x1 * K - OXd), sy(r.y1)); }
    else { x.moveTo(sx(r.x0), Math.round(r.y0 * K - OYd)); x.lineTo(sx(r.x1), Math.round(r.y1 * K - OYd)); }
    x.stroke();
  }
  const tF = performance.now();
  const bitmap = cv.transferToImageBitmap();
  return { plate: true, gen: m.gen, side: m.side, K: m.K, bitmap, ms: Math.round(performance.now() - t0),
    split: `world ${(tA - t0).toFixed(0)} land ${(tB - tA).toFixed(0)} shadows ${(tC - tB).toFixed(0)} paper ${(tD - tC).toFixed(0)} hachures ${(tE - tD).toFixed(0)} rims ${(tF - tE).toFixed(0)}` };
}

/* ---------- the night: cross-hatching that tapers in across the terminator; the high places just past it lit ---------- */
function night(m) {
  const t0 = performance.now(), K = m.K, side = m.side, W = world(m), S = W.S;
  const DW = Math.round(m.SW * K), DH = Math.round(m.SH * K), nx0 = m.nx0, nx1 = m.nx1, NW = nx1 - nx0;
  const OXd = Math.round(m.OX * K), OYd = Math.round(m.OY * K);
  const termX = wy => { const v = (wy - m.uh / 2) / (m.uh / 2); return m.X0 + m.c * (1 - v * v); };
  const into = (wx, wy) => side > 0 ? wx - termX(wy) : termX(wy) - wx;      // > 0: night (points)
  const cv = new OffscreenCanvas(NW, DH), x = cv.getContext('2d');
  const box = [OXd + nx0 - 4, OYd - 4, OXd + nx1 + 4, OYd + DH + 4];
  // the first family is the shadows' own (the same lines: no beat between them); the second crosses it
  const F1 = family(side * .36, 1, 3.4, 1.15, S + 707, ...uRange(side * .36, 1, ...box));
  const F2 = family(side * .9, -1, 4.1, 1.15, S + 717, ...uRange(side * .9, -1, ...box));
  const PEN = m.pen, BAND = 128, A0 = .82;
  for (let by = 0; by < DH; by += BAND) {
    const bh = Math.min(BAND, DH - by), img = x.createImageData(NW, bh), d = img.data;
    for (let ry = 0; ry < bh; ry++) {
      const py = by + ry, Y = py + OYd, wy = m.OY + (py + .5) / K, tx = termX(wy);
      let o = ry * NW * 4;
      for (let px = nx0; px < nx1; px++, o += 4) {
        const wx = m.OX + (px + .5) / K, dn = side > 0 ? wx - tx : tx - wx;
        if (dn <= -PEN) continue;
        const ns = smooth(-PEN, PEN, dn), w = .25 + .9 * ns, X = px + OXd;
        const a1 = A0 * Math.min(1, ns * 3) * cover(F1, X, Y, w), a2 = A0 * Math.min(1, ns * 1.6) * cover(F2, X, Y, w * .95);
        const A = a1 + a2 - a1 * a2;
        if (A <= 0) continue;
        d[o] = INK[0]; d[o + 1] = INK[1]; d[o + 2] = INK[2]; d[o + 3] = A * 255;
      }
    }
    x.putImageData(img, 0, by);
  }
  const tA = performance.now();
  // past the edge, the highest rims and peaks still catch the sun: the far rim's crest as an arc of light, the central
  // peaks as points; near new Moon only a few of the highest stand out, faintly
  x.setTransform(K, 0, 0, K, -m.OX * K - nx0, -m.OY * K); x.lineCap = 'round';
  const far = Math.atan2(Math.sin(SUN_A), side * Math.cos(SUN_A)), REACH = m.reach;
  const lv = [new Path2D(), new Path2D(), new Path2D()], dots = [];
  const vx0 = m.OX + nx0 / K - 70, vx1 = m.OX + nx1 / K + 70, vy0 = m.OY - 70, vy1 = m.OY + m.SH + 70;
  for (const [cx, cy, r, k] of W.cr) {
    if (r < 5 || cx < vx0 || cx > vx1 || cy < vy0 || cy > vy1) continue;
    const D = Math.min(.6, .05 + r / 75) * k, dc = into(cx, cy);
    if (dc < -r - PEN || (dc > r + m.glow && !(m.faint > 0 && r >= 26))) continue;
    let run = null;
    const flush = () => { if (run && run.n > 1) { const p = lv[clamp(Math.round(run.b * 2.2), 0, 2)]; p.moveTo(run.pts[0], run.pts[1]); for (let q = 2; q < run.pts.length; q += 2) p.lineTo(run.pts[q], run.pts[q + 1]); } run = null; };
    for (let a = far - 1.25; a <= far + 1.25; a += Math.min(.08, 2.6 / r)) {
      const px = cx + Math.cos(a) * r, py = cy + Math.sin(a) * r, hgt = D * .32 * (1 - Math.abs(a - far) / 2.2), dd = into(px, py), reach = Math.min(m.glow, hgt * REACH);
      if (dd > PEN * .1 && dd < reach) { const b = 1 - dd / reach; if (!run) run = { pts: [], n: 0, b: 0 }; run.pts.push(px, py); run.n++; run.b = Math.max(run.b, b); }
      else flush();
    }
    flush();
    if (r >= 16) { const hp = D * .55, dd = into(cx, cy), reach = Math.min(m.glow, hp * REACH);
      if (dd > PEN * .25 && dd < reach) { const b = 1 - dd / reach; dots.push([cx, cy, 1 + hp * 6 * Math.min(1, .4 + b), Math.min(1, .35 + b * 1.2)]); }
      else if (m.faint > 0 && dd >= reach && r >= 26) dots.push([cx, cy, 1.1 + hp * 3, .5 * m.faint]); }
  }
  x.strokeStyle = 'rgb(244,237,219)';
  for (let i = 0; i < 3; i++) { x.globalAlpha = .7 + .15 * i; x.lineWidth = 1.1 + .75 * i; x.stroke(lv[i]); }
  x.fillStyle = 'rgb(244,237,219)';
  for (const [px, py, rr, a] of dots) { x.globalAlpha = a; x.beginPath(); x.arc(px, py, rr, 0, TAU); x.fill(); }
  x.globalAlpha = 1;
  const bitmap = cv.transferToImageBitmap();
  return { night: true, gen: m.gen, K: m.K, small: m.small, bitmap, nx0, ms: Math.round(performance.now() - t0), split: `hatch ${(tA - t0).toFixed(0)}` };
}

self.onmessage = e => {
  const m = e.data;
  if (m.plate) { try { const out = plate(m); self.postMessage(out, [out.bitmap]); } catch (err) { self.postMessage({ plate: true, gen: m.gen, failed: String(err && err.stack || err) }); } return; }
  if (m.night) { try { const out = night(m); self.postMessage(out, [out.bitmap]); } catch (err) { self.postMessage({ night: true, gen: m.gen, failed: String(err && err.stack || err) }); } }
};
