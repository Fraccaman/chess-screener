# Chess Screener

Upload, paste or photograph a screenshot of a digital chess board (chess.com, lichess, …) and get the position as **FEN** and **PGN**. Static site: everything runs in the browser, nothing is uploaded anywhere.

A single image shows a position, not the moves that led to it, so the PGN is a game that *starts* from that position (`[SetUp "1"]` + `[FEN "..."]`). Every chess app/engine can import it.

## How it works

1. **Board detection** ([js/vision/detect.js](js/vision/detect.js)) – along each internal grid line the brightness gradient flips sign every square. Column/row gradient profiles are scanned for 7 evenly spaced lines; candidates are ranked by how checkerboard-like their squares are. You can drag/resize the grid manually if it's off.
2. **Piece recognition** ([js/vision/classify.js](js/vision/classify.js)) – each square is cut out, converted to 32×32 grayscale and classified (empty + 12 pieces) by a small CNN (~155k parameters, 620 KB) written in plain JS.
3. **Clean-up & guesses** ([js/vision/recognize.js](js/vision/recognize.js)) – one king per side, no pawns on back ranks, orientation (which side is at the bottom), side to move (king in check, or last-move highlight), castling rights from king/rook placement.
4. **Editor** – fix any square, toggle side to move/castling, then copy FEN/PGN or open in lichess/chess.com analysis.

## Retraining the model

Training data is synthetic: random boards rendered with ~77 piece sets (lichess sets + chess.com sets), many board colours, highlights, coordinates, move dots, blur, JPEG artefacts and grid misalignment.

```bash
cd training
# piece sets (not committed)
git clone --depth 1 --filter=blob:none --sparse https://github.com/lichess-org/lila.git assets/lila
git -C assets/lila sparse-checkout set public/piece
# rasterise lichess SVGs to assets/png/lichess/<set>/<wp|bk|..>.png (rsvg-convert),
# optionally add more sets as assets/png/<source>/<set>/*.png
uv venv .venv && uv pip install --python .venv torch numpy pillow
.venv/bin/python train.py --boards 6000 --epochs 12          # writes ../model/pieces.{json,bin}
.venv/bin/python train.py --holdout                           # measure accuracy on unseen piece sets
```

Testing on realistic screenshots: `make_real.py` builds fake site pages around real lichess board renders and chess.com-style boards and screenshots them with headless Chrome; `to_raw.py real` + `node evaluate.mjs real` run the site's own JS on them and compare with ground truth.

## Credits

Piece images in the UI: cburnett (lichess), GPLv2+. Training used lichess piece sets ([lila](https://github.com/lichess-org/lila), various open licences) and chess.com piece images; the images themselves are not redistributed, only the trained weights.
