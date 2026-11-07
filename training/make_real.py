"""Build realistic test screenshots.

1. lichess board images from the official GIF export (real lichess rendering).
2. chess.com-style boards drawn by the browser from chess.com piece images.
Both get embedded in a fake site layout (side panels, move list, buttons) and
screenshotted with headless Chrome at different window sizes / pixel ratios.
Ground truth FEN (placement only, white's perspective) goes to <name>.fen.
"""
import os
import random
import subprocess
import urllib.parse
import urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "real")
CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"

FENS = [
    "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR",
    "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R",
    "r2q1rk1/pp2bppp/2n1pn2/3p4/2PP4/2N2N2/PP2BPPP/R2QK2R",
    "8/5pk1/6p1/3R4/1r6/6P1/5PK1/8",
    "r1b2rk1/2q1bppp/p2p1n2/np2p3/3PP3/2P2N1P/PPB2PP1/RNBQR1K1",
    "2kr3r/ppp2ppp/2n1b3/2b1p3/4P1n1/2NP1N2/PPP1BPPP/R1B2RK1",
    "8/8/4k3/8/2p5/2P1K3/8/8",
    "r4rk1/1bqnbppp/p2ppn2/1p6/3NP3/1BN1BP2/PPPQ2PP/2KR3R",
    "3r2k1/p4ppp/1p6/2p1q3/2P1n3/1P2P1P1/P3QP1P/3R2K1",
    "rnb1k2r/ppppqppp/5n2/2b1p3/2B1P3/2N2N2/PPPP1PPP/R1BQK2R",
    "6k1/5ppp/8/8/8/8/5PPP/3R2K1",
    "r1bqk2r/pp1nbppp/2p1pn2/3p4/2PP4/2N1PN2/PPQ2PPP/R1B1KB1R",
    "1k6/1pp5/p1n1q3/4p3/4P3/P1Q2N2/1PP3PP/1K6",
    "2r2rk1/pb1nqppp/1p2p3/2ppP3/3P4/2PB1N2/P1Q2PPP/R4RK1",
]

LICHESS_THEMES = ["brown", "blue", "green", "ic", "pink", "purple"]
LICHESS_PIECES = ["cburnett", "merida", "alpha", "pirouetti", "chessnut", "chess7", "reillycraig", "companion", "riohacha", "kosal", "leipzig", "fantasy", "spatial", "california", "pixel", "maestro", "fresca", "cardinal", "gioco", "tatiana", "staunty", "governor", "dubrovny", "icpieces", "shapes", "kiwen-suwi", "horsey", "anarcandy"]
CC_THEMES = [("#ebecd0", "#739552"), ("#f0d9b5", "#b58863"), ("#eae9d2", "#4b7399"), ("#e8ebef", "#7d8796"), ("#edd6b0", "#b88762")]
CC_PIECES = ["neo", "classic", "wood", "glass", "alpha", "bases", "book", "club", "condal", "game_room", "icy_sea", "light", "lolz", "marble", "metal", "modern", "nature", "neon", "newspaper", "ocean", "sky", "space", "tigers", "tournament", "vintage", "3d_wood", "neo_wood", "dash", "8_bit"]


def expand(fen):
    """Placement -> 8 strings of 8 chars, '.' for empty squares."""
    return ["".join("." * int(ch) if ch.isdigit() else ch for ch in row) for row in fen.split("/")]


def page(board_html, dark):
    bg, panel, text = ("#302e2b", "#262522", "#ddd") if dark else ("#f2f2f2", "#fff", "#222")
    moves = " ".join(f"<div>{i}. e4 e5 Nf3 Nc6 Bb5 a6</div>" for i in range(1, 30))
    return f"""<!doctype html><html><body style="margin:0;background:{bg};color:{text};font:14px sans-serif">
<div style="height:56px;background:{panel};display:flex;align-items:center;gap:20px;padding:0 20px">
<b style="font-size:22px">site.org</b><span>Play</span><span>Puzzles</span><span>Learn</span><span>Watch</span></div>
<div style="display:flex;gap:24px;padding:20px">
<div style="width:220px;background:{panel};padding:12px;border-radius:6px">Opponent: player123 (1840)<br><br>Chat<br><br>
<div style="background:#81b64c;color:#fff;padding:8px;border-radius:4px;text-align:center">Rematch</div></div>
<div>{board_html}</div>
<div style="width:300px;background:{panel};padding:12px;border-radius:6px;max-height:600px;overflow:hidden">
<div style="font-size:20px;margin-bottom:8px">5:00 &nbsp; 4:31</div>{moves}</div>
</div></body></html>"""


def cc_board(fen, flipped, size, light, dark, pieces, coords, last):
    rows = expand(fen)
    sq = size / 8
    cells = []
    for r in range(8):
        for c in range(8):
            rr, cc = (7 - r, 7 - c) if flipped else (r, c)
            ch = rows[rr][cc]
            col = light if (r + c) % 2 == 0 else dark
            hl = (rr * 8 + cc) in last
            style = f"position:absolute;left:{c * sq}px;top:{r * sq}px;width:{sq}px;height:{sq}px;background:{col}"
            inner = f'<div style="position:absolute;inset:0;background:rgba(255,255,51,.5)"></div>' if hl else ""
            if ch != ".":
                code = ("w" if ch.isupper() else "b") + ch.lower()
                inner += f'<img src="../assets/png/chesscom/{pieces}/{code}.png" style="position:absolute;inset:0;width:100%;height:100%">'
            if coords and c == 0:
                inner += f'<span style="position:absolute;left:3px;top:1px;font:bold {sq * 0.18}px sans-serif;color:{dark if (r + c) % 2 == 0 else light}">{8 - rr}</span>'
            if coords and r == 7:
                inner += f'<span style="position:absolute;right:3px;bottom:1px;font:bold {sq * 0.18}px sans-serif;color:{dark if (r + c) % 2 == 0 else light}">{"abcdefgh"[cc]}</span>'
            cells.append(f'<div style="{style}">{inner}</div>')
    return f'<div style="position:relative;width:{size}px;height:{size}px">{"".join(cells)}</div>'


def shoot(html_path, png_path, w, h, dpr):
    subprocess.run([CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", f"--window-size={w},{h}",
                    f"--force-device-scale-factor={dpr}", "--allow-file-access-from-files",
                    "--virtual-time-budget=3000", f"--screenshot={png_path}", "file://" + html_path],
                   stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    assert os.path.exists(png_path), png_path


def main():
    random.seed(7)
    os.makedirs(OUT, exist_ok=True)
    for i, fen in enumerate(FENS):
        for kind in ["lichess", "chesscom"]:
            name = f"{kind}{i:02d}"
            flipped = random.random() < 0.3
            dark = random.random() < 0.6
            size = random.choice([360, 400, 480, 560, 640])
            last = set(random.sample(range(64), 2)) if random.random() < 0.6 else set()
            if kind == "lichess":
                theme, piece = random.choice(LICHESS_THEMES), random.choice(LICHESS_PIECES)
                q = {"fen": fen + " w - - 0 1", "color": "black" if flipped else "white", "theme": theme, "piece": piece}
                gif = os.path.join(OUT, name + ".gif")
                url = "https://lichess1.org/export/fen.gif?" + urllib.parse.urlencode(q)
                urllib.request.urlretrieve(url, gif)
                board = f'<img src="{name}.gif" style="width:{size}px;height:{size}px;display:block">'
                desc = f"{theme}/{piece}"
            else:
                light, darkc = random.choice(CC_THEMES)
                piece = random.choice(CC_PIECES)
                board = cc_board(fen, flipped, size, light, darkc, piece, random.random() < 0.8, last)
                desc = piece
            html = os.path.join(OUT, name + ".html")
            with open(html, "w") as f:
                f.write(page(board, dark))
            dpr = random.choice([1, 1, 2])
            shoot(html, os.path.join(OUT, name + ".png"), 1300, 760, dpr)
            with open(os.path.join(OUT, name + ".fen"), "w") as f:
                f.write(f"{fen} {int(flipped)} {desc}\n")
            print(name, desc, "flipped" if flipped else "", f"dpr{dpr}")


if __name__ == "__main__":
    main()
