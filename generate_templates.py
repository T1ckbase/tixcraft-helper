"""
Generate the full 1-bit glyph template bank.

Target image configuration (matching images/):
  - Size: 120 x 100
  - Background: #026CDF (rgb(2, 108, 223))
  - Foreground: #FFFFFF (rgb(255, 255, 255))
  - Length: 4 lowercase letters (a-z)
  - startX = 10, baselineY = round(100 * 27 / 40) = 68
  - padding = 2, offset = -2
  - angle in [-10..10], fontSize in [20..76]

Usage:
  uv run generate_templates.py
"""

import math
import os
import struct
import time

import freetype

DIR = os.path.dirname(os.path.abspath(__file__))
FONT_PATH = os.path.join(DIR, 'fonts/SpicyRice-Regular.ttf')
OUT_DIR = os.path.join(DIR, 'extension')
OUT_BIN = os.path.join(OUT_DIR, 'templates.bin')

CHARS = 'abcdefghijklmnopqrstuvwxyz'
FS_MIN = 20
FS_MAX = 76
ANG_MIN = -10
ANG_MAX = 10
IMG_W = 120
IMG_H = 100
START_X = 10
BASELINE_Y = round(IMG_H * 27 / 40)  # 68
PADDING = 2
OFFSET = -2


def main():
    t0 = time.time()
    face = freetype.Face(FONT_PATH)

    # Measure 30pt unrotated metrics per character
    face.set_char_size(0, 30 * 64, 96, 96)
    face.set_transform(freetype.Matrix(65536, 0, 0, 65536), freetype.Vector(0, 0))
    char_adv30 = []
    char_h30 = []
    for ch in CHARS:
        face.load_char(ch, freetype.FT_LOAD_DEFAULT)
        cb = face.glyph.get_glyph().get_cbox(freetype.FT_GLYPH_BBOX_GRIDFIT)
        adv = round(face.glyph.advance.x / 64.0)
        h = round((cb.yMax - cb.yMin) / 64.0)
        char_adv30.append(adv)
        char_h30.append(h)

    num_chars = len(CHARS)
    num_sizes = FS_MAX - FS_MIN + 1
    num_angles = ANG_MAX - ANG_MIN + 1
    total_glyphs = num_chars * num_sizes * num_angles

    meta = bytearray()
    bitmaps = bytearray()

    min_left = min_top = min_dx = 999
    max_left = max_top = max_dx = -999
    max_w = max_h = 0

    for ch in CHARS:
        for fs in range(FS_MIN, FS_MAX + 1):
            face.set_char_size(0, fs * 64, 96, 96)
            face.set_transform(freetype.Matrix(65536, 0, 0, 65536), freetype.Vector(0, 0))
            face.load_char(ch, freetype.FT_LOAD_DEFAULT)
            adv = face.glyph.advance.x
            y_min = face.glyph.get_glyph().get_cbox(freetype.FT_GLYPH_BBOX_GRIDFIT).yMin

            for ang in range(ANG_MIN, ANG_MAX + 1):
                rad = math.radians(ang)
                ca = math.cos(rad)
                sa = math.sin(rad)
                mat = freetype.Matrix(
                    round(ca * 65536),
                    round(-sa * 65536),
                    round(sa * 65536),
                    round(ca * 65536),
                )
                face.set_transform(mat, freetype.Vector(0, 0))
                face.load_char(ch, freetype.FT_LOAD_RENDER)

                slot = face.glyph
                bm = slot.bitmap
                w, h = bm.width, bm.rows
                left, top = slot.bitmap_left, slot.bitmap_top
                dx = round((adv * ca - y_min * sa) / 64.0) + OFFSET

                min_left = min(min_left, left)
                max_left = max(max_left, left)
                min_top = min(min_top, top)
                max_top = max(max_top, top)
                min_dx = min(min_dx, dx)
                max_dx = max(max_dx, dx)
                max_w = max(max_w, w)
                max_h = max(max_h, h)

                assert -128 <= left <= 127, f'left overflow: {left}'
                assert -128 <= top <= 127, f'top overflow: {top}'
                assert 0 <= w <= 255 and 0 <= h <= 255, f'dim overflow: {w}x{h}'
                assert -128 <= dx <= 127, f'dx overflow: {dx}'

                meta.extend(struct.pack('<bbBBb', left, top, w, h, dx))

                raw = bytes(bm.buffer)
                row_bytes = (w + 7) >> 3
                for r in range(h):
                    row_off = r * w
                    for b_idx in range(row_bytes):
                        byte_val = 0
                        base_c = b_idx << 3
                        end_c = min(w, base_c + 8)
                        for c in range(base_c, end_c):
                            if raw[row_off + c] >= 128:
                                byte_val |= 1 << (c - base_c)
                        bitmaps.append(byte_val)

    header = struct.pack(
        '<4sBBbbBBBB I',
        b'TPL1',
        FS_MIN,
        FS_MAX,
        ANG_MIN,
        ANG_MAX,
        num_chars,
        BASELINE_Y,
        START_X,
        0,
        total_glyphs,
    )
    char_metrics = bytes(char_adv30) + bytes(char_h30)
    payload = header + char_metrics + bytes(meta) + bytes(bitmaps)

    os.makedirs(OUT_DIR, exist_ok=True)
    with open(OUT_BIN, 'wb') as f:
        f.write(payload)

    elapsed = time.time() - t0
    print(
        f'Generated {total_glyphs} glyphs ({num_chars} chars x {num_sizes} sizes [{FS_MIN}..{FS_MAX}] x {num_angles} angles [{ANG_MIN}..{ANG_MAX}]) in {elapsed:.2f}s'
    )
    print(
        f'Ranges: left=[{min_left}..{max_left}], top=[{min_top}..{max_top}], w<={max_w}, h<={max_h}, dx=[{min_dx}..{max_dx}]'
    )
    print(f'Output: {OUT_BIN} ({len(payload) / 1024:.1f} KB / {len(payload) / 1024 / 1024:.2f} MB)')


if __name__ == '__main__':
    main()
