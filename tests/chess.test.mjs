// Unit tests for js/chess.js. Run: node --test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boardToFenPlacement, buildFen, buildPgn, fenPlacementToBoard, inCheck, isAttacked, parseFen,
  possibleCastling, rotate180, squareName, validate,
} from '../js/chess.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';
const board = placement => fenPlacementToBoard(placement);

test('FEN placement round-trips', () => {
  for (const fen of [START, '8/8/8/8/8/8/8/8', 'r3k2r/8/8/8/8/8/8/R3K2R', '8/5pk1/6p1/3R4/1r6/6P1/5PK1/8']) {
    assert.equal(boardToFenPlacement(board(fen)), fen);
  }
});

test('malformed placements are rejected', () => {
  for (const bad of ['', '8/8/8', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBN', '9/8/8/8/8/8/8/8', 'x7/8/8/8/8/8/8/8']) {
    assert.equal(fenPlacementToBoard(bad), null, bad);
  }
});

test('board indexing is FEN order', () => {
  const b = board(START);
  assert.equal(b[0], 'br');
  assert.equal(b[60], 'wk');
  assert.equal(squareName(0), 'a8');
  assert.equal(squareName(63), 'h1');
});

test('parseFen reads turn and castling', () => {
  assert.deepEqual(parseFen(`${START} b Kq - 0 1`), { board: board(START), turn: 'b', castling: 'Kq' });
  assert.equal(parseFen(`${START} w - - 0 1`).castling, '');
  assert.equal(parseFen('nonsense'), null);
});

test('buildFen and buildPgn', () => {
  const fen = buildFen(board(START), 'w', 'KQkq');
  assert.equal(fen, `${START} w KQkq - 0 1`);
  assert.equal(buildFen(board(START), 'b', ''), `${START} b - - 0 1`);
  const pgn = buildPgn(fen);
  assert.match(pgn, /\[SetUp "1"\]\n\[FEN "rnbqkbnr\/.* w KQkq - 0 1"\]\n\n\*\n$/);
  assert.match(pgn, /\[Date "\d{4}\.\d\d\.\d\d"\]/);
});

test('rotate180 flips the board', () => {
  const b = rotate180(board(START));
  assert.equal(b[0], 'wr');
  assert.equal(b[3], 'wk');
});

test('possibleCastling follows king and rook placement', () => {
  assert.equal(possibleCastling(board(START)), 'KQkq');
  assert.equal(possibleCastling(board('r3k3/8/8/8/8/8/8/4K2R')), 'Kq');
  assert.equal(possibleCastling(board('8/8/8/8/8/8/8/R5KR')), '');
});

test('attacks and check', () => {
  const b = board('4k3/8/8/8/8/8/3p4/R3K3'); // black pawn d2 attacks e1
  assert.ok(inCheck(b, 'w'));
  assert.ok(!inCheck(b, 'b'));
  assert.ok(isAttacked(b, 0, 'w')); // rook a1 sees a8
  assert.ok(!isAttacked(board('4k3/8/8/8/8/8/P7/R3K3'), 0, 'w')); // own pawn blocks
  assert.ok(inCheck(board('4k3/8/3N4/8/8/8/8/4K3'), 'b')); // knight d6
  assert.ok(inCheck(board('4k3/8/8/8/B7/8/8/4K3'), 'b')); // bishop a4
  assert.ok(inCheck(board('4k3/3P4/8/8/8/8/8/4K3'), 'b')); // white pawn d7
});

test('validate reports illegal positions', () => {
  assert.deepEqual(validate(board(START), 'w'), []);
  assert.deepEqual(validate(board('8/8/8/8/8/8/8/8'), 'w'), ['White has 0 kings', 'Black has 0 kings']);
  assert.ok(validate(board('P3k3/8/8/8/8/8/8/4K3'), 'w').includes('Pawn on the first or last rank'));
  assert.ok(validate(board('4k3/8/8/8/8/8/8/4K2r'), 'b').includes('White is in check but it is not their move'));
});
