"""Convert <dir>/*.png to raw RGBA files that evaluate.mjs can read without an image decoder.

Usage: python to_raw.py <dir>
Format: uint32 LE width, uint32 LE height, then width*height*4 RGBA bytes.
"""
import glob
import os
import struct
import sys

from PIL import Image

MAX_DIM = 2000  # same cap as the site (js/vision/image.js)


def to_raw(png_path):
    im = Image.open(png_path).convert("RGBA")
    if max(im.size) > MAX_DIM:
        s = MAX_DIM / max(im.size)
        im = im.resize((round(im.width * s), round(im.height * s)), Image.LANCZOS)
    with open(os.path.splitext(png_path)[0] + ".rgba", "wb") as f:
        f.write(struct.pack("<II", *im.size) + im.tobytes())


def main():
    for path in sorted(glob.glob(os.path.join(sys.argv[1], "*.png"))):
        to_raw(path)


if __name__ == "__main__":
    main()
