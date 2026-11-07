// Image → position. Ties together detection, classification and the guesses we can make
// from the picture (orientation, side to move).
import { inCheck, isDarkSquare, isPawn, rotate180, sideName } from '../chess.js';
import { classifyBoard } from './classify.js';
import { detectBoard } from './detect.js';
import { argmax, median, squareSamples } from './image.js';

const KINGS = ['wk', 'bk'];
const PAWNS = ['wp', 'bp'];
/** RGB distance from the usual square tone above which a square counts as highlighted. */
const HIGHLIGHT_DIST = 28;

export const findGrid = img => detectBoard(img.g, img.w, img.h);

/**
 * Recognises the position under `grid`.
 * Returns { board, conf, flipped, turn, turnReason, highlights? } with board and conf
 * in FEN order. `flipOverride` forces the orientation; null means guess it.
 */
export function recognize(model, img, grid, flipOverride = null) {
  const { classes } = model;
  const screenProbs = classifyBoard(model, img, grid);
  const screen = screenProbs.map(p => classes[argmax(p)]).map(c => (c === 'empty' ? '' : c));
  const flipped = flipOverride ?? guessFlipped(screen);

  const probs = flipped ? rotate180(screenProbs) : screenProbs;
  const raw = flipped ? rotate180(screen) : screen;
  const conf = probs.map(p => Math.max(...p));
  const board = cleanup(raw, probs, classes);
  return { board, conf, flipped, ...guessTurn(board, img, grid, flipped) };
}

/** White pieces normally sit lower in the picture than black ones. */
function guessFlipped(screen) {
  const meanRow = side => {
    const rows = screen.flatMap((p, i) => (p[0] === side ? [i >> 3] : []));
    return rows.length ? rows.reduce((a, b) => a + b, 0) / rows.length : 3.5;
  };
  return meanRow('w') < meanRow('b');
}

/** Fixes impossible results: at most one king per side, no pawns on back ranks. */
function cleanup(board, probs, classes) {
  board = [...board];
  // most likely class at square i, ignoring `banned` ones
  const bestExcept = (i, banned) => {
    let best = 0;
    probs[i].forEach((v, k) => { if (!banned.includes(classes[k]) && v > probs[i][best]) best = k; });
    return best === 0 ? '' : classes[best];
  };

  for (const king of KINGS) {
    const squares = board.flatMap((p, i) => (p === king ? [i] : []));
    if (squares.length < 2) continue;
    const k = classes.indexOf(king);
    squares.sort((a, b) => probs[b][k] - probs[a][k]);
    for (const i of squares.slice(1)) board[i] = bestExcept(i, KINGS);
  }

  for (let c = 0; c < 8; c++) {
    for (const i of [c, 56 + c]) {
      if (isPawn(board[i])) board[i] = bestExcept(i, PAWNS);
    }
  }
  return board;
}

/** Side to move: the side in check, else the opposite of whoever made the highlighted move. */
function guessTurn(board, img, grid, flipped) {
  const wCheck = inCheck(board, 'w'), bCheck = inCheck(board, 'b');
  if (wCheck !== bCheck) {
    const side = wCheck ? 'w' : 'b';
    return { turn: side, turnReason: `${sideName(side)} is in check` };
  }

  let highlights = highlightedSquares(img, grid);
  if (highlights.length >= 2 && highlights.length <= 4) {
    if (flipped) highlights = highlights.map(i => 63 - i);
    const movers = new Set(highlights.map(i => board[i]).filter(Boolean).map(p => p[0]));
    if (movers.size === 1) {
      const [moved] = movers;
      return { turn: moved === 'w' ? 'b' : 'w', turnReason: 'from the last-move highlight', highlights };
    }
  }
  return { turn: 'w', turnReason: null };
}

// Sample points on each square's border ring (centre skipped: pieces live there).
const RING = [[0.1, 0.1], [0.5, 0.06], [0.9, 0.1], [0.06, 0.5], [0.94, 0.5], [0.1, 0.9], [0.5, 0.94], [0.9, 0.9], [0.3, 0.06], [0.7, 0.94]];

/** Screen-order squares whose colour differs from the usual light/dark tone. */
function highlightedSquares(img, grid) {
  const colors = squareColors(img, grid);
  const usual = [false, true].map(dark => {
    const group = colors.filter((_, i) => isDarkSquare(i) === dark);
    return [0, 1, 2].map(k => median(group.map(c => c[k])));
  });
  return colors.flatMap((c, i) => {
    const m = usual[+isDarkSquare(i)];
    return Math.hypot(c[0] - m[0], c[1] - m[1], c[2] - m[2]) > HIGHLIGHT_DIST ? [i] : [];
  });
}

/** Per-channel median RGB of each square's border ring, in screen order. */
function squareColors(img, grid) {
  const colors = [];
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const px = squareSamples(img.w, img.h, grid, r, c, RING);
      colors.push([0, 1, 2].map(k => median(px.map(i => img.data[i * 4 + k]))));
    }
  }
  return colors;
}
