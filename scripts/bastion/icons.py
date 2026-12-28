"""Draw the Bastion mark as PNG and ICO files with the standard library only.

The mark lives on a 32x32 grid (the same as the SVGs in rebrand.py): an orange disc of
radius 16 and a white keep. Shapes are filled by scanline with 4x4 supersampling.
"""

from __future__ import annotations

import pathlib
import struct
import zlib

ORANGE = (0xF0, 0x5A, 0x28)
WHITE = (0xFF, 0xFF, 0xFF)
INK = (0x14, 0x13, 0x1E)
KEEP = [(10, 22), (10, 12), (16, 9), (22, 12), (22, 22), (18, 22), (18, 17), (14, 17), (14, 22)]
SS = 4


def _spans_polygon(poly: list[tuple[float, float]], y: float) -> list[tuple[float, float]]:
    xs = []
    for (x1, y1), (x2, y2) in zip(poly, poly[1:] + poly[:1]):
        if (y1 <= y < y2) or (y2 <= y < y1):
            xs.append(x1 + (y - y1) * (x2 - x1) / (y2 - y1))
    xs.sort()
    return list(zip(xs[0::2], xs[1::2]))


def _spans_disc(cx: float, cy: float, r: float, y: float) -> list[tuple[float, float]]:
    d = r * r - (y - cy) ** 2
    if d <= 0:
        return []
    h = d**0.5
    return [(cx - h, cx + h)]


def _coverage(width: int, height: int, spans_at) -> list[list[float]]:
    cov = [[0.0] * width for _ in range(height)]
    for py in range(height):
        row = cov[py]
        for sy in range(SS):
            for a, b in spans_at(py + (sy + 0.5) / SS):
                for sx_idx in range(max(0, int(a * SS - 0.5)), min(width * SS, int(b * SS + 0.5) + 1)):
                    x = (sx_idx + 0.5) / SS
                    if a <= x < b:
                        row[sx_idx // SS] += 1
    n = SS * SS
    return [[v / n for v in row] for row in cov]


def _encode(width: int, height: int, raw: bytes) -> bytes:
    def chunk(tag: bytes, data: bytes) -> bytes:
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


def png(size: int, full_bleed: bool = False, keep_scale: float = 1.0) -> bytes:
    """The app icon at `size` px. full_bleed: an orange square instead of a disc."""
    k = size / 32
    c = 16 * k
    poly = [((x - 16) * keep_scale * k + c, (y - 16) * keep_scale * k + c) for x, y in KEEP]
    keep = _coverage(size, size, lambda y: _spans_polygon(poly, y))
    disc = None if full_bleed else _coverage(size, size, lambda y: _spans_disc(c, c, c, y))
    out = bytearray()
    for py in range(size):
        out.append(0)
        for px in range(size):
            a_bg = 1.0 if full_bleed else disc[py][px]  # type: ignore[index]
            w = keep[py][px]
            rgb = [ORANGE[i] * (1 - w) + WHITE[i] * w for i in range(3)]
            alpha = max(a_bg, w)
            out += bytes(int(round(v)) for v in rgb) + bytes([int(round(alpha * 255))])
    return _encode(size, size, bytes(out))


def mark(width: int, height: int, colour: tuple[int, int, int] = INK) -> bytes:
    """The keep alone, in one colour on transparency, fitted inside width x height."""
    xs = [x for x, _ in KEEP]
    ys = [y for _, y in KEEP]
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    scale = min(width / w, height / h)
    ox = (width - w * scale) / 2 - min(xs) * scale
    oy = (height - h * scale) / 2 - min(ys) * scale
    poly = [(x * scale + ox, y * scale + oy) for x, y in KEEP]
    keep = _coverage(width, height, lambda y: _spans_polygon(poly, y))
    out = bytearray()
    for py in range(height):
        out.append(0)
        for px in range(width):
            out += bytes(colour) + bytes([int(round(keep[py][px] * 255))])
    return _encode(width, height, bytes(out))


def ico(sizes: tuple[int, ...] = (16, 32, 48)) -> bytes:
    images = [png(s) for s in sizes]
    header = struct.pack("<HHH", 0, 1, len(images))
    offset = 6 + 16 * len(images)
    entries = b""
    for s, data in zip(sizes, images):
        entries += struct.pack("<BBBBHHII", s % 256, s % 256, 0, 0, 1, 32, len(data), offset)
        offset += len(data)
    return header + entries + b"".join(images)


# Same names and sizes as the files they replace, so nothing that links to them changes.
FILES = {
    "public/favicon.ico": ico,
    "public/favicon.png": lambda: png(64),
    "public/favicon-local.png": lambda: png(64),
    "public/apple-touch-icon.png": lambda: png(180, full_bleed=True),
    "public/apple-touch-icon-local.png": lambda: png(180, full_bleed=True),
    "resources/images/serveros-mark-ink.png": lambda: mark(114, 128),
}


def apply(root: pathlib.Path) -> int:
    changed = 0
    for name, make in FILES.items():
        data = make()
        path = root / name
        if not path.exists() or path.read_bytes() != data:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            changed += 1
    return changed
