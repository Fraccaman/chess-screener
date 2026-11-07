// Shared image helpers.
//
// An "image" here is { data, w, h, g }: RGBA bytes plus a grayscale copy.
// A "grid" is { x, y, sx, sy }: top-left corner and square size, in image pixels.

/** Longest side images are scaled down to before processing. */
export const MAX_DIM = 2000;

/** Wraps canvas ImageData (or anything shaped like it) for the vision code. */
export function prepare({ data, width: w, height: h }) {
  return { data, w, h, g: toGray(data, w, h) };
}

/** Grayscale using the same luma as PIL's convert("L"), which training uses. */
export function toGray(data, w, h) {
  const g = new Float32Array(w * h);
  for (let i = 0, j = 0; i < g.length; i++, j += 4) {
    g[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000;
  }
  return g;
}

export const argmax = a => a.indexOf(Math.max(...a));
export const sortNumbers = a => [...a].sort((x, y) => x - y);
/** Upper median (no averaging), so the result is always one of the inputs. */
export const median = a => sortNumbers(a)[a.length >> 1];

/**
 * Pixel indices (y * w + x) of sample points inside square (r, c) of `grid`.
 * `points` are [fx, fy] fractions of the square; samples are clamped to the image.
 */
export function squareSamples(w, h, grid, r, c, points) {
  return points.map(([fx, fy]) => {
    const x = Math.min(w - 1, Math.max(0, Math.round(grid.x + (c + fx) * grid.sx)));
    const y = Math.min(h - 1, Math.max(0, Math.round(grid.y + (r + fy) * grid.sy)));
    return y * w + x;
  });
}

/** Integer pixel box [x0, y0, x1, y1] of square (r, c), rounded like PIL's crop. */
export function squareBox(grid, r, c) {
  return [
    Math.round(grid.x + c * grid.sx),
    Math.round(grid.y + r * grid.sy),
    Math.round(grid.x + (c + 1) * grid.sx),
    Math.round(grid.y + (r + 1) * grid.sy),
  ];
}
