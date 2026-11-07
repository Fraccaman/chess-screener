// Chess position helpers.
//
// A board is an array of 64 piece codes ('' for empty, otherwise colour + kind, e.g. 'wp',
// 'bk') in FEN order: index 0 = a8, 7 = h8, 56 = a1, 63 = h1.

export const FILES = 'abcdefgh';
export const PIECES = ['wk', 'wq', 'wr', 'wb', 'wn', 'wp', 'bk', 'bq', 'br', 'bb', 'bn', 'bp'];
export const CASTLING_FLAGS = 'KQkq';

export const emptyBoard = () => Array(64).fill('');
export const rankOf = i => i >> 3;
export const fileOf = i => i & 7;
export const isDarkSquare = i => (rankOf(i) + fileOf(i)) % 2 === 1;
export const squareName = i => FILES[fileOf(i)] + (8 - rankOf(i));
export const opponent = side => (side === 'w' ? 'b' : 'w');
export const sideName = side => (side === 'w' ? 'White' : 'Black');
export const isPawn = p => p.endsWith('p');

/** Board as seen from the other side. */
export const rotate180 = board => [...board].reverse();

// ---------- FEN / PGN ----------

export function boardToFenPlacement(board) {
  const rows = [];
  for (let r = 0; r < 8; r++) {
    let row = '';
    let empty = 0;
    for (const p of board.slice(r * 8, r * 8 + 8)) {
      if (!p) { empty++; continue; }
      if (empty) { row += empty; empty = 0; }
      row += p[0] === 'w' ? p[1].toUpperCase() : p[1];
    }
    if (empty) row += empty;
    rows.push(row);
  }
  return rows.join('/');
}

/** Parses the placement field of a FEN. Returns null if it is malformed. */
export function fenPlacementToBoard(placement) {
  const rows = placement.trim().split('/');
  if (rows.length !== 8) return null;
  const board = [];
  for (const row of rows) {
    const start = board.length;
    for (const ch of row) {
      if (/[1-8]/.test(ch)) board.push(...Array(+ch).fill(''));
      else if (/[pnbrqk]/i.test(ch)) board.push((ch === ch.toUpperCase() ? 'w' : 'b') + ch.toLowerCase());
      else return null;
    }
    if (board.length - start !== 8) return null;
  }
  return board;
}

/** Full FEN. En passant and move counters cannot be known from a picture. */
export function buildFen(board, turn, castling) {
  return `${boardToFenPlacement(board)} ${turn} ${castling || '-'} - 0 1`;
}

/** Splits a FEN into its placement board, side to move and castling rights. */
export function parseFen(fen) {
  const [placement = '', turn, castling = ''] = fen.trim().split(/\s+/);
  const board = fenPlacementToBoard(placement);
  if (!board) return null;
  return { board, turn: turn === 'b' ? 'b' : 'w', castling: castling === '-' ? '' : castling };
}

const pgnDate = (d = new Date()) =>
  [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('.');

/** A PGN with no moves that starts from `fen`. */
export function buildPgn(fen, tags = {}) {
  const all = {
    Event: 'Position from screenshot',
    Site: '?',
    Date: pgnDate(),
    Round: '?',
    White: '?',
    Black: '?',
    Result: '*',
    ...tags,
    SetUp: '1',
    FEN: fen,
  };
  const head = Object.entries(all)
    .map(([k, v]) => `[${k} "${String(v).replace(/"/g, '\\"')}"]`)
    .join('\n');
  return `${head}\n\n*\n`;
}

// ---------- rules ----------

/** Castling rights still possible given where kings and rooks stand. */
export function possibleCastling(board) {
  let s = '';
  if (board[60] === 'wk') {
    if (board[63] === 'wr') s += 'K';
    if (board[56] === 'wr') s += 'Q';
  }
  if (board[4] === 'bk') {
    if (board[7] === 'br') s += 'k';
    if (board[0] === 'br') s += 'q';
  }
  return s;
}

const KNIGHT_STEPS = [[1, 2], [2, 1], [-1, 2], [-2, 1], [1, -2], [2, -1], [-1, -2], [-2, -1]];
const KING_STEPS = [[1, 1], [1, 0], [1, -1], [0, 1], [0, -1], [-1, 1], [-1, 0], [-1, -1]];
const ORTHOGONAL = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAGONAL = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Is square `sq` attacked by side `by` ('w' | 'b')? */
export function isAttacked(board, sq, by) {
  const r = rankOf(sq), c = fileOf(sq);
  const at = (rr, cc) => (rr >= 0 && rr < 8 && cc >= 0 && cc < 8 ? board[rr * 8 + cc] : null);
  const hits = (steps, piece) => steps.some(([dr, dc]) => at(r + dr, c + dc) === by + piece);
  const slides = (dirs, kinds) => dirs.some(([dr, dc]) => {
    for (let i = 1; ; i++) {
      const p = at(r + dr * i, c + dc * i);
      if (p === null) return false;
      if (p) return p[0] === by && kinds.includes(p[1]);
    }
  });
  // a white pawn attacks diagonally "up" the board, i.e. from the row below the target
  const pawnRow = by === 'w' ? 1 : -1;
  return hits([[pawnRow, -1], [pawnRow, 1]], 'p')
    || hits(KNIGHT_STEPS, 'n')
    || hits(KING_STEPS, 'k')
    || slides(ORTHOGONAL, 'rq')
    || slides(DIAGONAL, 'bq');
}

export function inCheck(board, side) {
  const k = board.indexOf(side + 'k');
  return k >= 0 && isAttacked(board, k, opponent(side));
}

/** Human-readable problems that make the position illegal. */
export function validate(board, turn) {
  const issues = [];
  const count = p => board.filter(x => x === p).length;
  const kings = { w: count('wk'), b: count('bk') };
  for (const side of 'wb') {
    if (kings[side] !== 1) issues.push(`${sideName(side)} has ${kings[side]} kings`);
  }
  const backRanks = [...board.slice(0, 8), ...board.slice(56)];
  if (backRanks.some(isPawn)) issues.push('Pawn on the first or last rank');
  if (count('wp') > 8) issues.push('More than 8 white pawns');
  if (count('bp') > 8) issues.push('More than 8 black pawns');
  const waiting = opponent(turn);
  if (kings.w === 1 && kings.b === 1 && inCheck(board, waiting)) {
    issues.push(`${sideName(waiting)} is in check but it is not their move`);
  }
  return issues;
}
