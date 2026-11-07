// Entry point: wires the page together.
import {
  CASTLING_FLAGS, buildFen, buildPgn, emptyBoard, parseFen, possibleCastling, rotate180, validate,
} from './chess.js';
import { BoardEditor } from './ui/board-editor.js';
import { $, $$, h, nextFrame } from './ui/dom.js';
import { GridOverlay } from './ui/grid-overlay.js';
import { setupImageInput } from './ui/image-input.js';
import { loadModel } from './vision/classify.js';
import { MAX_DIM, prepare } from './vision/image.js';
import { findGrid, recognize } from './vision/recognize.js';

/** Squares the classifier is less sure about than this get outlined. */
const LOW_CONFIDENCE = 0.85;

const state = {
  model: null,
  img: null,     // { data, w, h, g } from vision/image.js
  grid: null,    // { x, y, sx, sy } in image pixels
  board: emptyBoard(),
  conf: Array(64).fill(1),
  turn: 'w',
};

const ui = {
  status: $('#status'),
  result: $('#result'),
  drop: $('#drop'),
  fen: $('#fen'),
  pgn: $('#pgn'),
  issues: $('#issues'),
  turnReason: $('#turnReason'),
  flipped: $('#flipped'),
  lichess: $('#lichess'),
  chesscom: $('#chesscom'),
  castling: Object.fromEntries([...CASTLING_FLAGS].map(k => [k, $('#c' + k)])),
};

const overlay = new GridOverlay($('#view'), grid => {
  state.grid = grid;
  runRecognition();
});

const editor = new BoardEditor($('#board'), $('#palette'), {
  onSet(i, piece) {
    state.board[i] = piece;
    state.conf[i] = 1;
    update();
  },
  onClear() {
    setPosition(emptyBoard());
    update();
  },
});

const modelReady = loadModel('model/pieces')
  .then(m => { state.model = m; })
  .catch(err => setStatus(`Could not load the recognition model: ${err.message}`, true));

function setStatus(msg, error = false) {
  ui.status.textContent = msg;
  ui.status.classList.toggle('error', error);
}

// ---------- image → position ----------

async function loadImage(blob) {
  if (!blob?.type.startsWith('image/')) return setStatus('That is not an image.', true);
  setStatus('Reading image…');
  let bitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    return setStatus('Could not read that image.', true);
  }
  const canvas = downscale(bitmap, MAX_DIM);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  state.img = prepare(ctx.getImageData(0, 0, canvas.width, canvas.height));
  state.grid = null;

  ui.result.hidden = false;
  ui.drop.classList.add('compact');
  overlay.setImage(canvas);
  setStatus('Looking for the board…');
  await nextFrame();
  const grid = findGrid(state.img);
  if (grid) {
    state.grid = grid;
    return runRecognition();
  }
  const { w, h } = state.img;
  const side = Math.min(w, h) * 0.1;
  state.grid = { x: w * 0.1, y: h * 0.1, sx: side, sy: side };
  overlay.setGrid(state.grid);
  setStatus('No board found automatically. Drag a box around the board on the image.', true);
}

function downscale(bitmap, maxDim) {
  const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
  const canvas = h('canvas', {
    width: Math.round(bitmap.width * scale),
    height: Math.round(bitmap.height * scale),
  });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
}

async function redetect() {
  if (!state.img) return;
  const grid = findGrid(state.img);
  if (!grid) return setStatus('Still no board found; drag a box around it.', true);
  state.grid = grid;
  await runRecognition();
}

async function runRecognition() {
  overlay.setGrid(state.grid);
  await modelReady;
  if (!state.model) return;
  setStatus('Recognising pieces…');
  await nextFrame();
  const t0 = performance.now();
  const res = recognize(state.model, state.img, state.grid);
  const ms = Math.round(performance.now() - t0);

  setPosition(res.board, res.conf);
  setTurn(res.turn);
  ui.flipped.checked = res.flipped;
  ui.turnReason.textContent = res.turnReason ? `(guessed: ${res.turnReason})` : '(not detectable, please check)';
  update();

  const low = state.conf.filter(c => c < LOW_CONFIDENCE).length;
  setStatus(`Done in ${ms} ms. ` + (low
    ? `${low} square${low > 1 ? 's' : ''} uncertain (orange), please check.`
    : 'Please double-check the position.'));
  ui.result.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- position & controls ----------

/** Replaces the board and resets castling rights to whatever is still possible. */
function setPosition(board, conf = Array(64).fill(1)) {
  state.board = board;
  state.conf = conf;
  const possible = possibleCastling(board);
  for (const [k, cb] of Object.entries(ui.castling)) {
    cb.checked = possible.includes(k);
    cb.disabled = !cb.checked;
  }
}

function setTurn(turn) {
  state.turn = turn;
  $(`input[name=turn][value=${turn}]`).checked = true;
}

/** Castling string from the checkboxes; rights that became impossible are switched off. */
function readCastling() {
  const possible = possibleCastling(state.board);
  let flags = '';
  for (const [k, cb] of Object.entries(ui.castling)) {
    cb.disabled = !possible.includes(k);
    if (cb.disabled) cb.checked = false;
    if (cb.checked) flags += k;
  }
  return flags;
}

/** Re-renders everything derived from the state. */
function update() {
  editor.render(state.board, i => state.conf[i] < LOW_CONFIDENCE);
  const fen = buildFen(state.board, state.turn, readCastling());
  if (document.activeElement !== ui.fen) ui.fen.value = fen;
  ui.pgn.value = buildPgn(fen);
  ui.lichess.href = 'https://lichess.org/analysis/standard/' + fen.replaceAll(' ', '_');
  ui.chesscom.href = 'https://www.chess.com/analysis?fen=' + encodeURIComponent(fen);
  ui.issues.replaceChildren(...validate(state.board, state.turn).map(text => h('li', { textContent: text })));
}

for (const radio of $$('input[name=turn]')) {
  radio.addEventListener('change', () => {
    state.turn = radio.value;
    ui.turnReason.textContent = '';
    update();
  });
}

for (const cb of Object.values(ui.castling)) cb.addEventListener('change', update);

ui.flipped.addEventListener('change', () => {
  setPosition(rotate180(state.board), rotate180(state.conf));
  update();
});

ui.fen.addEventListener('change', () => {
  const parsed = parseFen(ui.fen.value);
  if (!parsed) return setStatus('That FEN is not valid.', true);
  setPosition(parsed.board);
  setTurn(parsed.turn);
  if (parsed.castling) {
    for (const [k, cb] of Object.entries(ui.castling)) {
      if (!cb.disabled) cb.checked = parsed.castling.includes(k);
    }
  }
  setStatus('');
  update();
});

// ---------- export ----------

async function copy(text, button) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    return setStatus('Copy failed; select the text and copy it manually.', true);
  }
  const label = button.textContent;
  button.textContent = 'Copied';
  setTimeout(() => { button.textContent = label; }, 1200);
}

function download(text, filename, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  h('a', { href: url, download: filename }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

$('#copyFen').addEventListener('click', e => copy(ui.fen.value, e.currentTarget));
$('#copyPgn').addEventListener('click', e => copy(ui.pgn.value, e.currentTarget));
$('#dlPgn').addEventListener('click', () => download(ui.pgn.value, 'position.pgn', 'application/x-chess-pgn'));
$('#redetect').addEventListener('click', redetect);

const pickFile = setupImageInput(loadImage);
$('#another').addEventListener('click', pickFile);

update();

// exposed for automated tests
window.__chessScreener = { state, loadImage };
