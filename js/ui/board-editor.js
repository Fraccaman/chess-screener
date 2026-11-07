// Clickable board plus a piece palette for correcting the recognised position.
import { FILES, PIECES, fileOf, isDarkSquare, rankOf, squareName } from '../chess.js';
import { h, pieceImg } from './dom.js';

const ERASER = '';

export class BoardEditor {
  /**
   * @param {HTMLElement} boardEl
   * @param {HTMLElement} paletteEl
   * @param {object} handlers
   * @param {(i: number, piece: string) => void} handlers.onSet  put `piece` ('' = empty) on square i
   * @param {() => void} handlers.onClear  empty the whole board
   */
  constructor(boardEl, paletteEl, { onSet, onClear }) {
    this.tool = 'wp';
    this.board = [];
    this.onSet = onSet;
    this.squares = Array.from({ length: 64 }, (_, i) => this.#makeSquare(i));
    boardEl.replaceChildren(...this.squares);
    this.toolButtons = this.#makePalette(paletteEl, onClear);
    this.#renderPalette();
  }

  /** @param {string[]} board FEN-order pieces  @param {(i: number) => boolean} isUncertain */
  render(board, isUncertain) {
    this.board = board;
    board.forEach((p, i) => {
      const sq = this.squares[i];
      const children = p ? [pieceImg(p)] : [];
      if (fileOf(i) === 0) children.push(h('span', { className: 'coord r', textContent: 8 - rankOf(i) }));
      if (rankOf(i) === 7) children.push(h('span', { className: 'coord f', textContent: FILES[fileOf(i)] }));
      sq.replaceChildren(...children);
      sq.classList.toggle('low', isUncertain(i));
    });
  }

  #makeSquare(i) {
    const sq = h('div', { className: isDarkSquare(i) ? 'sq dark' : 'sq', title: squareName(i) });
    sq.addEventListener('click', () => {
      // clicking a square that already holds the selected piece clears it
      this.onSet(i, this.board[i] === this.tool ? ERASER : this.tool);
    });
    sq.addEventListener('contextmenu', e => {
      e.preventDefault();
      this.onSet(i, ERASER);
    });
    return sq;
  }

  // 7 columns: white pieces + eraser on row 1, black pieces + clear-board on row 2.
  #makePalette(el, onClear) {
    const tools = [...PIECES.slice(0, 6), ERASER, ...PIECES.slice(6)];
    const buttons = tools.map(p => {
      const b = p
        ? h('button', { type: 'button', title: p }, pieceImg(p))
        : h('button', { type: 'button', title: 'Eraser', textContent: '✕' });
      b.dataset.p = p;
      b.addEventListener('click', () => { this.tool = p; this.#renderPalette(); });
      return b;
    });
    const clear = h('button', { type: 'button', title: 'Clear board', textContent: '⟲' });
    clear.addEventListener('click', onClear);
    el.replaceChildren(...buttons, clear);
    return buttons;
  }

  #renderPalette() {
    for (const b of this.toolButtons) b.classList.toggle('active', b.dataset.p === this.tool);
  }
}
