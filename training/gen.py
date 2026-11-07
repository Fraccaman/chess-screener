"""Synthetic training data: render random digital chess boards and slice them into squares.

Each sample is a 32x32 grayscale crop of one square (with small grid misalignment),
labelled with one of 13 classes. Crops are made the same way the browser does it:
grayscale (ITU-R 601 luma) then box-filter downscale.

Run directly to write a few sample boards to out/.
"""
import glob
import io
import os
import random
from functools import lru_cache

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
PNG_DIR = os.path.join(ROOT, "assets", "png")
OUT_DIR = os.path.join(ROOT, "out")

CLASSES = ["empty", "wp", "wn", "wb", "wr", "wq", "wk", "bp", "bn", "bb", "br", "bq", "bk"]
PIECES = CLASSES[1:]
KINGS = (CLASSES.index("wk"), CLASSES.index("bk"))
SIZE = 32

# (light, dark) board colours seen on popular sites; random ones are generated too.
THEMES = [
    ((238, 238, 210), (118, 150, 86)),   # chess.com green
    ((240, 217, 181), (181, 136, 99)),   # lichess brown
    ((222, 227, 230), (140, 162, 173)),  # lichess blue
    ((234, 233, 210), (75, 115, 153)),   # chess.com blue
    ((235, 236, 208), (115, 149, 82)),
    ((237, 214, 176), (184, 135, 98)),   # chess.com brown
    ((232, 235, 239), (125, 135, 150)),  # chess.com gray
    ((255, 255, 221), (134, 166, 102)),
    ((241, 246, 178), (89, 147, 94)),
    ((220, 220, 220), (171, 171, 171)),
    ((255, 255, 255), (200, 200, 200)),
    ((234, 240, 206), (187, 190, 100)),  # olive
    ((207, 210, 230), (125, 129, 190)),  # purple
    ((240, 241, 240), (196, 216, 228)),  # ice
    ((248, 220, 180), (200, 120, 80)),
    ((233, 237, 204), (119, 153, 84)),
    ((208, 208, 208), (112, 112, 112)),
    ((227, 193, 111), (184, 139, 74)),   # wood-ish
]

# (colour, opacity) of square overlays
HIGHLIGHTS = [
    ((255, 255, 51), 0.5),    # chess.com last move
    ((155, 199, 0), 0.41),    # lichess last move
    ((20, 85, 30), 0.5),      # lichess selected
    ((235, 97, 80), 0.8),     # chess.com right-click red
    ((82, 176, 220), 0.8),    # blue
    ((255, 170, 0), 0.8),     # orange
]

FONT_PATHS = ["/System/Library/Fonts/Helvetica.ttc", "/System/Library/Fonts/Supplemental/Arial Bold.ttf"]


# ---------- assets ----------

def load_sets():
    """All complete piece sets under assets/png/<source>/<set>/, keyed by "<source>/<set>"."""
    sets = {}
    for d in sorted(glob.glob(os.path.join(PNG_DIR, "*", "*"))):
        files = {p: os.path.join(d, p + ".png") for p in PIECES}
        if all(os.path.exists(f) for f in files.values()):
            sets[os.path.relpath(d, PNG_DIR)] = {p: Image.open(f).convert("RGBA") for p, f in files.items()}
    return sets


@lru_cache(maxsize=None)
def _sets():
    return load_sets()


@lru_cache(maxsize=None)
def piece_img(pset, piece, size):
    return _sets()[pset][piece].resize((size, size), Image.LANCZOS)


@lru_cache(maxsize=None)
def font(size):
    for path in FONT_PATHS:
        if os.path.exists(path):
            return ImageFont.truetype(path, size)
    return ImageFont.load_default()


# ---------- colours ----------

def jitter_color(c, amt):
    return tuple(int(np.clip(v + random.randint(-amt, amt), 0, 255)) for v in c)


def random_theme():
    if random.random() < 0.7:
        light, dark = random.choice(THEMES)
        return jitter_color(light, 12), jitter_color(dark, 12)
    # random hue pair with lightness contrast
    base = np.array([random.randint(0, 255) for _ in range(3)], dtype=float)
    light = np.clip(base * 0.3 + 255 * 0.7 + np.random.randint(-15, 15, 3), 0, 255)
    dark = np.clip(base * random.uniform(0.5, 0.95), 0, 255)
    return tuple(int(v) for v in light), tuple(int(v) for v in dark)


def texture(img, strength):
    """Add low-frequency + pixel noise to mimic wood/marble boards."""
    w, h = img.size
    a = np.asarray(img).astype(np.float32)
    small = np.random.randn(max(2, h // 40), max(2, w // 40)).astype(np.float32)
    small = ((small - small.min()) / (np.ptp(small) + 1e-6) * 255).astype(np.uint8)
    low = np.asarray(Image.fromarray(small).resize((w, h), Image.BICUBIC)).astype(np.float32)[:, :, None]
    a = a + (low - 128) / 128 * strength + np.random.randn(h, w, 1) * strength * 0.25
    return Image.fromarray(np.clip(a, 0, 255).astype(np.uint8))


# ---------- rendering ----------

def render_board(set_names):
    """Random board screenshot. Returns (grayscale image, square size, margin, 8x8 labels)."""
    S = random.randint(22, 110)
    margin = S

    def square(r, c):
        return [margin + c * S, margin + r * S, margin + (c + 1) * S - 1, margin + (r + 1) * S - 1]

    def centre(r, c):
        return margin + c * S + S / 2, margin + r * S + S / 2

    light, dark = random_theme()
    W = 8 * S + 2 * margin
    ui = tuple(random.randint(20, 240) for _ in range(3)) if random.random() < 0.5 else jitter_color((48, 46, 43), 10)
    img = Image.new("RGB", (W, W), ui)
    d = ImageDraw.Draw(img)
    for r in range(8):
        for c in range(8):
            d.rectangle(square(r, c), fill=light if (r + c) % 2 == 0 else dark)
    if random.random() < 0.25:
        img = texture(img, random.uniform(5, 25))

    labels = random_labels()
    img = draw_highlights(img, labels, square, centre, S)
    if random.random() < 0.6:
        draw_coordinates(img, margin, S, light, dark)
    draw_pieces(img, labels, random.choice(set_names), margin, S)
    draw_move_hints(img, labels, centre, S)

    if random.random() < 0.3:
        img = img.filter(ImageFilter.GaussianBlur(random.uniform(0.3, 1.0)))
    if random.random() < 0.3:
        img = jpeg(img, random.randint(30, 90))
    return img.convert("L"), S, margin, labels


def random_labels():
    """8x8 class indices; piece density varies per board."""
    density = random.uniform(0.15, 0.6)
    labels = np.zeros((8, 8), dtype=np.int64)
    for r in range(8):
        for c in range(8):
            if random.random() < density:
                labels[r, c] = random.randint(1, 12)
    return labels


def draw_highlights(img, labels, square, centre, S):
    """Last-move / selection / annotation squares, and sometimes a check glow on a king."""
    over = Image.new("RGBA", img.size, (0, 0, 0, 0))
    od = ImageDraw.Draw(over)
    for _ in range(random.choice([0, 0, 1, 2, 2, 3])):
        r, c = random.randrange(8), random.randrange(8)
        col, alpha = random.choice(HIGHLIGHTS)
        od.rectangle(square(r, c), fill=col + (int(255 * alpha),))
    if random.random() < 0.1:
        kings = list(zip(*np.where(np.isin(labels, KINGS))))
        if kings:
            cx, cy = centre(*kings[0])
            for i in range(10, 0, -1):
                rr = S * 0.5 * i / 10
                od.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(255, 0, 0, 40))
    return Image.alpha_composite(img.convert("RGBA"), over).convert("RGB")


def draw_coordinates(img, margin, S, light, dark):
    """Rank numbers top-left of the a-file, file letters bottom-right of rank 1."""
    d = ImageDraw.Draw(img)
    fs = max(8, int(S * random.uniform(0.15, 0.25)))
    f = font(fs)
    for i in range(8):
        for r, c, text, top_left in [(i, 0, str(8 - i), True), (7, i, "abcdefgh"[i], False)]:
            col = dark if (r + c) % 2 == 0 else light
            x0, y0 = margin + c * S, margin + r * S
            pos = (x0 + 2, y0 + 1) if top_left else (x0 + S - fs * 0.7, y0 + S - fs * 1.2)
            d.text(pos, text, fill=col, font=f)


def draw_pieces(img, labels, pset, margin, S):
    ps = max(8, int(S * random.uniform(0.82, 1.0)))
    off = (S - ps) // 2
    for r in range(8):
        for c in range(8):
            if labels[r, c]:
                pim = piece_img(pset, PIECES[labels[r, c] - 1], ps)
                img.paste(pim, (margin + c * S + off, margin + r * S + off + random.randint(-1, 1)), pim)


def draw_move_hints(img, labels, centre, S):
    """Move dots on empty squares, capture rings on occupied ones."""
    d = ImageDraw.Draw(img, "RGBA")
    for _ in range(random.choice([0, 0, 0, 2, 5])):
        r, c = random.randrange(8), random.randrange(8)
        cx, cy = centre(r, c)
        if labels[r, c] == 0:
            rr = S * random.uniform(0.12, 0.18)
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=(0, 0, 0, random.randint(25, 90)))
        else:
            rr = S * 0.47
            d.ellipse([cx - rr, cy - rr, cx + rr, cy + rr], outline=(0, 0, 0, random.randint(25, 90)), width=max(2, S // 10))


def jpeg(img, quality):
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=quality)
    return Image.open(io.BytesIO(buf.getvalue())).convert("RGB")


# ---------- dataset ----------

def crops(gray, S, margin, labels, jitter=0.06):
    """Cuts the 64 squares out like the browser would, with simulated detection error."""
    a = Image.fromarray(np.asarray(gray))
    xs, ys = [], []
    # grid error is shared across the board (detection error), plus small per-square noise
    ox, oy = random.uniform(-jitter, jitter) * S, random.uniform(-jitter, jitter) * S
    sc = random.uniform(0.96, 1.04)
    w = S * sc
    for r in range(8):
        for c in range(8):
            x0 = margin + (c * S) * sc + ox + random.uniform(-0.02, 0.02) * S
            y0 = margin + (r * S) * sc + oy + random.uniform(-0.02, 0.02) * S
            box = (round(x0), round(y0), round(x0 + w), round(y0 + w))
            xs.append(np.asarray(a.crop(box).resize((SIZE, SIZE), Image.BOX), dtype=np.uint8))
            ys.append(labels[r, c])
    return xs, ys


def make_dataset(n_boards, set_names, seed):
    """(X uint8 [n*64, SIZE, SIZE], Y int64 [n*64]) from n random boards."""
    random.seed(seed)
    np.random.seed(seed)
    X, Y = [], []
    for _ in range(n_boards):
        x, y = crops(*render_board(set_names))
        X += x
        Y += y
    return np.stack(X), np.array(Y)


def main():
    sets = _sets()
    print(len(sets), "sets:", " ".join(sets))
    random.seed(1)
    os.makedirs(OUT_DIR, exist_ok=True)
    for i in range(4):
        gray, *_ = render_board(list(sets))
        gray.save(os.path.join(OUT_DIR, f"sample{i}.png"))


if __name__ == "__main__":
    main()
