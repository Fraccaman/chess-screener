// Finds the chessboard grid in a screenshot.
//
// Idea: on a digital board every internal grid line separates alternating light/dark
// squares, so along that line the horizontal gradient flips sign every square.
// Summing positive and negative gradients per column and taking min(pos, neg) gives a
// profile that peaks on board lines and stays low on ordinary one-sided edges.
// We then look for 7 evenly spaced peaks (the internal lines), in x and in y,
// and pick the candidate grid whose squares look most like a checkerboard.
import { isDarkSquare } from '../chess.js';
import { median, sortNumbers, squareSamples } from './image.js';

/** Returns the best grid { x, y, sx, sy, score } for a grayscale image, or null. */
export function detectBoard(g, w, h) {
  const minDim = Math.min(w, h);
  const dmin = Math.max(6, minDim / 50);
  const dmax = minDim / 8;
  const { col, row } = profiles(g, w, h, 0, w, 0, h);
  const xs = periodic(col, dmin, dmax);
  const ys = periodic(row, dmin, dmax);

  let best = null;
  const consider = grid => {
    if (grid.x < -1 || grid.y < -1 || grid.x + 8 * grid.sx > w + 1 || grid.y + 8 * grid.sy > h + 1) return;
    const score = checkerScore(g, w, h, grid);
    if (!best || score > best.score) best = { ...grid, score };
  };
  const gridOf = (cx, cy) => ({ x: cx.o, y: cy.o, sx: cx.d, sy: cy.d });

  for (const cx of xs) {
    for (const cy of ys) {
      if (Math.abs(cx.d - cy.d) <= 0.08 * Math.max(cx.d, cy.d)) consider(gridOf(cx, cy));
    }
  }
  // If only one axis is clean (e.g. lots of UI clutter beside the board), refine the
  // other axis inside the band found by the first.
  for (const cx of xs.slice(0, 3)) {
    const band = profiles(g, w, h, Math.max(0, Math.floor(cx.o)), Math.min(w, Math.ceil(cx.o + 8 * cx.d)), 0, h);
    for (const cy of periodic(band.row, cx.d * 0.94, cx.d * 1.06, 0, h, 3)) consider(gridOf(cx, cy));
  }
  for (const cy of ys.slice(0, 3)) {
    const band = profiles(g, w, h, 0, w, Math.max(0, Math.floor(cy.o)), Math.min(h, Math.ceil(cy.o + 8 * cy.d)));
    for (const cx of periodic(band.col, cy.d * 0.94, cy.d * 1.06, 0, w, 3)) consider(gridOf(cx, cy));
  }
  if (!best) return null;

  // Off by one square is the typical failure: try the neighbours.
  const b0 = best;
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      if (i || j) consider({ x: b0.x + i * b0.sx, y: b0.y + j * b0.sy, sx: b0.sx, sy: b0.sy });
    }
  }

  // Final refinement: re-run both axes restricted to the board area, with fine steps.
  const pad = Math.round(best.sx * 0.5);
  const bx0 = Math.max(0, Math.floor(best.x - pad)), bx1 = Math.min(w, Math.ceil(best.x + 8 * best.sx + pad));
  const by0 = Math.max(0, Math.floor(best.y - pad)), by1 = Math.min(h, Math.ceil(best.y + 8 * best.sy + pad));
  const p = profiles(g, w, h, bx0, bx1, by0, by1);
  const grid = gridOf(refine(p.col, best.x, best.sx), refine(p.row, best.y, best.sy));
  grid.score = checkerScore(g, w, h, grid);
  return grid.score >= best.score * 0.9 ? grid : best;
}

/** How checkerboard-like the squares under `grid` look. Higher is better. */
export function checkerScore(g, w, h, grid) {
  const tones = squareTones(g, w, h, grid);
  const L = tones.filter((_, i) => !isDarkSquare(i));
  const D = tones.filter((_, i) => isDarkSquare(i));
  const mL = median(L), mD = median(D);
  const expected = i => (isDarkSquare(i) ? mD : mL);
  const spread = median(tones.map((v, i) => Math.abs(v - expected(i))));
  // a8 (top-left) is always a light square, whichever side is at the bottom
  const sign = mL > mD ? 1 : 0.3;
  // Every square should match its group's tone; a grid shifted by one square puts a
  // row/column of background in, which the medians alone would shrug off.
  const tol = Math.max(10, 0.25 * Math.abs(mL - mD));
  const inliers = tones.filter((v, i) => Math.abs(v - expected(i)) <= tol).length;
  const frac = inliers / 64;
  return (sign * frac * frac * Math.abs(mL - mD)) / (spread + 4);
}

// ---------- internals ----------

/** Two-sided gradient energy per column (`col`) and per row (`row`) within a box. */
function profiles(g, w, h, x0, x1, y0, y1) {
  const colPos = new Float32Array(w + 1), colNeg = new Float32Array(w + 1);
  const rowPos = new Float32Array(h + 1), rowNeg = new Float32Array(h + 1);
  for (let y = y0; y < y1; y++) {
    const row = y * w;
    for (let x = x0; x < x1 - 1; x++) {
      const d = g[row + x + 1] - g[row + x];
      if (d > 0) colPos[x + 1] += d; else colNeg[x + 1] -= d;
    }
  }
  for (let y = y0; y < y1 - 1; y++) {
    const row = y * w;
    for (let x = x0; x < x1; x++) {
      const d = g[row + w + x] - g[row + x];
      if (d > 0) rowPos[y + 1] += d; else rowNeg[y + 1] -= d;
    }
  }
  return { col: smooth(pairMin(colPos, colNeg)), row: smooth(pairMin(rowPos, rowNeg)) };
}

function pairMin(a, b) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = Math.min(a[i], b[i]);
  return out;
}

// Boundaries at fractional positions smear over 2 pixels; spread the energy a bit.
function smooth(a) {
  const out = new Float32Array(a.length);
  for (let i = 0; i < a.length; i++) {
    out[i] = a[i] + 0.5 * ((i > 0 ? a[i - 1] : 0) + (i < a.length - 1 ? a[i + 1] : 0));
  }
  return out;
}

/**
 * Best (offset o, spacing d) such that o + k*d, k = 1..7, all hit strong lines in
 * profile H. Returns the top candidates after non-max suppression.
 */
function periodic(H, dmin, dmax, lo = 0, hi = H.length - 1, topK = 6) {
  const KEEP = 2000;
  let cands = [];
  let floor = 0;
  const vals = new Float32Array(7), sorted = new Float32Array(7);
  for (let d = dmin; d <= dmax; d += 0.5) {
    for (let o = lo; o + 8 * d <= hi + 1; o++) {
      for (let k = 1; k <= 7; k++) vals[k - 1] = H[Math.round(o + k * d)];
      // median of 7 via insertion sort (hot loop: no allocations)
      for (let i = 0; i < 7; i++) {
        const v = vals[i];
        let j = i - 1;
        while (j >= 0 && sorted[j] > v) { sorted[j + 1] = sorted[j]; j--; }
        sorted[j + 1] = v;
      }
      const med = sorted[3];
      if (med <= 0) continue;
      // capping at 2x median stops one strong UI edge from dominating
      let s = 0;
      for (let k = 0; k < 7; k++) s += Math.min(vals[k], 2 * med);
      // the outer border usually is not a two-sided edge; penalise if it is
      const border = (H[Math.round(o)] + H[Math.min(H.length - 1, Math.round(o + 8 * d))]) / 2;
      s -= 0.5 * Math.max(0, border - med);
      if (s <= floor) continue;
      cands.push({ o, d, s });
      if (cands.length > KEEP * 2) {
        cands.sort((a, b) => b.s - a.s);
        cands = cands.slice(0, KEEP);
        floor = cands[KEEP - 1].s;
      }
    }
  }
  cands.sort((a, b) => b.s - a.s);
  const out = [];
  for (const c of cands) {
    if (out.every(p => Math.abs(p.o - c.o) > p.d * 0.3 || Math.abs(p.d - c.d) > p.d * 0.06)) {
      out.push(c);
      if (out.length >= topK) break;
    }
  }
  return out;
}

/** Fine search around (o0, d0) for the offset/spacing whose 7 lines are strongest. */
function refine(H, o0, d0) {
  let best = { o: o0, d: d0, s: -1 };
  for (let d = d0 * 0.98; d <= d0 * 1.02; d += 0.05) {
    for (let o = o0 - 3; o <= o0 + 3; o += 0.25) {
      let s = 0;
      for (let k = 1; k <= 7; k++) {
        const i = Math.round(o + k * d);
        if (i >= 0 && i < H.length) s += H[i];
      }
      if (s > best.s) best = { o, d, s };
    }
  }
  return best;
}

// Sample points on each square's border ring (centre skipped: pieces live there).
const RING = [[0.1, 0.1], [0.5, 0.08], [0.9, 0.1], [0.08, 0.5], [0.92, 0.5], [0.1, 0.9], [0.5, 0.92], [0.9, 0.9]];

/** Gray tone of each square's border ring (mean of the two middle samples). */
function squareTones(g, w, h, grid) {
  const tones = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = sortNumbers(squareSamples(w, h, grid, r, c, RING).map(i => g[i]));
      tones.push((v[3] + v[4]) / 2);
    }
  }
  return tones;
}
