// Runs the site's recognition code on <dir>/*.rgba and compares with ground truth.
//
// Usage: node evaluate.mjs [dir=real]
// Each <name>.rgba (see to_raw.py) needs a <name>.fen: "<placement> <flipped 0|1> <description>".
// Writes the detected grids to <dir>/grids.json.
import fs from 'node:fs';
import path from 'node:path';
import { boardToFenPlacement } from '../js/chess.js';
import { parseModel } from '../js/vision/classify.js';
import { prepare } from '../js/vision/image.js';
import { findGrid, recognize } from '../js/vision/recognize.js';

const dir = process.argv[2] || 'real';
const root = path.resolve(import.meta.dirname, '..');
const read = f => fs.readFileSync(path.join(root, 'model', f));
const model = parseModel(JSON.parse(read('pieces.json')), read('pieces.bin').buffer.slice(0));

/** Placement → 64 chars, '.' for empty squares. */
const expand = placement => placement.replace(/\d/g, d => '.'.repeat(+d)).replaceAll('/', '');

function loadRgba(file) {
  const buf = fs.readFileSync(file);
  const width = buf.readUInt32LE(0), height = buf.readUInt32LE(4);
  return prepare({ data: new Uint8ClampedArray(buf.buffer, buf.byteOffset + 8, width * height * 4), width, height });
}

let perfect = 0, total = 0, wrongSquares = 0;
const grids = {};
for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.rgba')).sort()) {
  const img = loadRgba(path.join(dir, f));
  const [fen, flip, desc] = fs.readFileSync(path.join(dir, f.replace('.rgba', '.fen')), 'utf8').trim().split(' ');
  total++;

  const t0 = performance.now();
  const grid = findGrid(img);
  const detectMs = performance.now() - t0;
  if (!grid) { console.log(f, 'NO GRID'); continue; }

  const res = recognize(model, img, grid);
  const got = boardToFenPlacement(res.board);
  const [exp, act] = [expand(fen), expand(got)];
  let wrong = 0;
  for (let i = 0; i < 64; i++) if (exp[i] !== act[i]) wrong++;
  wrongSquares += wrong;
  const ok = got === fen && res.flipped === (flip === '1');
  if (ok) perfect++;
  grids[f] = grid;

  const g = `(${grid.x.toFixed(1)},${grid.y.toFixed(1)},${grid.sx.toFixed(2)},${grid.sy.toFixed(2)})`;
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${f.padEnd(18)} ${desc.padEnd(20)} grid=${g} det=${detectMs.toFixed(0)}ms `
    + `wrong=${wrong} flip=${res.flipped}/${flip} turn=${res.turn} ${ok ? '' : got}`);
}
fs.writeFileSync(path.join(dir, 'grids.json'), JSON.stringify(grids));
console.log(`\n${perfect}/${total} boards perfect, ${wrongSquares} wrong squares`);
