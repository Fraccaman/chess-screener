// The uploaded image on a canvas, with the detected grid drawn on top.
// The grid can be dragged to move it, or resized from a corner (or by dragging outside it).

const LINE_COLOR = 'rgba(255, 60, 60, 0.9)';
const HANDLE_COLOR = 'rgb(255, 60, 60)';
const HANDLE_CSS_PX = 14;
const MIN_SIZE = 16;

const corners = g => {
  const x1 = g.x + 8 * g.sx, y1 = g.y + 8 * g.sy;
  return [[g.x, g.y], [x1, g.y], [g.x, y1], [x1, y1]];
};
const contains = (g, x, y) => x >= g.x && x <= g.x + 8 * g.sx && y >= g.y && y <= g.y + 8 * g.sy;

export class GridOverlay {
  /**
   * @param {HTMLCanvasElement} canvas
   * @param {(grid) => void} onCommit called when the user lets go after moving the grid
   */
  constructor(canvas, onCommit) {
    this.canvas = canvas;
    this.onCommit = onCommit;
    this.source = null;
    this.grid = null;
    this.drag = null;
    canvas.addEventListener('pointerdown', e => this.#onDown(e));
    canvas.addEventListener('pointermove', e => this.#onMove(e));
    canvas.addEventListener('pointerup', () => this.#onUp());
    canvas.addEventListener('pointercancel', () => this.#onUp());
  }

  /** @param {CanvasImageSource & {width: number, height: number}} source */
  setImage(source) {
    this.source = source;
    this.grid = null;
    this.draw();
  }

  setGrid(grid) {
    this.grid = grid && { x: grid.x, y: grid.y, sx: grid.sx, sy: grid.sy };
    this.draw();
  }

  draw() {
    const { canvas, source, grid: g } = this;
    if (!source) return;
    canvas.width = source.width;
    canvas.height = source.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(source, 0, 0);
    if (!g) return;

    ctx.lineWidth = Math.max(1.5, source.width / 500);
    ctx.strokeStyle = LINE_COLOR;
    ctx.beginPath();
    for (let i = 0; i <= 8; i++) {
      ctx.moveTo(g.x + i * g.sx, g.y); ctx.lineTo(g.x + i * g.sx, g.y + 8 * g.sy);
      ctx.moveTo(g.x, g.y + i * g.sy); ctx.lineTo(g.x + 8 * g.sx, g.y + i * g.sy);
    }
    ctx.stroke();
    ctx.fillStyle = HANDLE_COLOR;
    const r = this.#handleRadius() * 0.6;
    for (const [cx, cy] of corners(g)) {
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Corner handles stay the same size on screen whatever the image resolution.
  #handleRadius() {
    const shown = this.canvas.getBoundingClientRect().width || this.canvas.width;
    return HANDLE_CSS_PX * (this.canvas.width / shown);
  }

  #toImageCoords(e) {
    const r = this.canvas.getBoundingClientRect();
    return [
      ((e.clientX - r.left) * this.canvas.width) / r.width,
      ((e.clientY - r.top) * this.canvas.height) / r.height,
    ];
  }

  #onDown(e) {
    const g = this.grid;
    if (!g) return;
    const [px, py] = this.#toImageCoords(e);
    const cs = corners(g);
    const hit = cs.findIndex(([cx, cy]) => Math.hypot(px - cx, py - cy) <= this.#handleRadius());
    if (hit >= 0) this.drag = { mode: 'resize', anchor: cs[3 - hit] }; // opposite corner stays put
    else if (contains(g, px, py)) this.drag = { mode: 'move', dx: px - g.x, dy: py - g.y };
    else this.drag = { mode: 'resize', anchor: [px, py] }; // draw a new box from here
    this.canvas.setPointerCapture(e.pointerId);
  }

  #onMove(e) {
    const { drag, grid: g } = this;
    if (!drag) return;
    const [px, py] = this.#toImageCoords(e);
    if (drag.mode === 'move') {
      g.x = px - drag.dx;
      g.y = py - drag.dy;
    } else {
      const [ax, ay] = drag.anchor;
      const size = Math.max(MIN_SIZE, (Math.abs(px - ax) + Math.abs(py - ay)) / 2);
      g.sx = g.sy = size / 8;
      g.x = px < ax ? ax - size : ax;
      g.y = py < ay ? ay - size : ay;
    }
    this.draw();
  }

  #onUp() {
    if (!this.drag) return;
    this.drag = null;
    this.onCommit(this.grid);
  }
}
