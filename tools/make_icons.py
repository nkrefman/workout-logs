"""Draw the app icon (a dumbbell) at the sizes phones ask for. usage: python3 tools/make_icons.py"""
import os
import struct
import zlib

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "static")
BG, FG = (194, 65, 12), (255, 255, 255)
# rounded bars on a 100 x 100 square: x0, y0, x1, y1, radius
BARS = [(26, 46.5, 74, 53.5, 1), (30, 31, 38, 69, 3.5), (62, 31, 70, 69, 3.5), (20.5, 37, 27.5, 63, 3), (72.5, 37, 79.5, 63, 3)]


def inside(x, y):
    for x0, y0, x1, y1, r in BARS:
        dx, dy = max(x0 + r - x, 0, x - (x1 - r)), max(y0 + r - y, 0, y - (y1 - r))
        if x0 <= x <= x1 and y0 <= y <= y1 and dx * dx + dy * dy <= r * r:
            return True
    return False


def png(size, ss=4):
    raw = bytearray()
    for py in range(size):
        raw.append(0)
        for px in range(size):
            a = sum(inside((px + (i + .5) / ss) * 100 / size, (py + (j + .5) / ss) * 100 / size) for i in range(ss) for j in range(ss)) / ss / ss
            raw += bytes(round(b + (f - b) * a) for b, f in zip(BG, FG))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(bytes(raw), 9)) + chunk(b"IEND", b"")


for n in (180, 192, 512):
    with open(os.path.join(OUT, f"icon-{n}.png"), "wb") as f:
        f.write(png(n))
