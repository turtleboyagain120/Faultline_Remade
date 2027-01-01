#!/usr/bin/env python3
"""FAULTLINE: REMADE - tools/gen_assets.py

Deterministically generates the project's raster assets (Pillow only):
  - animation/frames/sheet_pickups.png   (5 x 24px cells: ammo, heart,
    shield, coin, grapple) completing the 30-resource animation dataset
  - assets/textures/title_logo.png       (vector-stroke FAULTLINE mark)
  - assets/textures/cover.png            (key art / cover)
  - assets/textures/icon.png             (app icon)
Everything is drawn from code - no fonts, no external references, no
randomness - so the output is byte-reproducible.

Palette (style guide): cyan #4df7ff player, red #ff2d55 threat,
orange #ff7a30 elite, gold #ffd166 pickup, gray #303942, ink #061116.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent

CYAN = (77, 247, 255)
RED = (255, 45, 85)
ORANGE = (255, 122, 48)
GOLD = (255, 209, 102)
GRAY = (48, 57, 66)
INK = (6, 17, 22)

# ------------------------------------------------------------------ *
# Glyph strokes for the logo (line-segment vector font)
# ------------------------------------------------------------------ *
GLYPHS = {
    "F": [(0, 0, 0, 10), (0, 0, 7, 0), (0, 5, 5, 5)],
    "A": [(0, 10, 3.5, 0), (3.5, 0, 7, 10), (1.2, 7, 5.8, 7)],
    "U": [(0, 0, 0, 8), (0, 8, 3.5, 10), (3.5, 10, 7, 8), (7, 8, 7, 0)],
    "L": [(0, 0, 0, 10), (0, 10, 7, 10)],
    "T": [(0, 0, 7, 0), (3.5, 0, 3.5, 10)],
    "I": [(3.5, 0, 3.5, 10)],
    "N": [(0, 10, 0, 0), (0, 0, 7, 10), (7, 10, 7, 0)],
    "E": [(0, 0, 0, 10), (0, 0, 7, 0), (0, 5, 5.5, 5), (0, 10, 7, 10)],
    "R": [(0, 10, 0, 0), (0, 0, 5, 0), (5, 0, 7, 2.5), (7, 2.5, 5, 5), (5, 5, 0, 5), (2.5, 5, 7, 10)],
    "M": [(0, 10, 0, 0), (0, 0, 3.5, 5), (3.5, 5, 7, 0), (7, 0, 7, 10)],
    "D": [(0, 0, 0, 10), (0, 0, 4.5, 0), (4.5, 0, 7, 2.5), (7, 2.5, 7, 7.5), (7, 7.5, 4.5, 10), (4.5, 10, 0, 10)],
    ":": [(3.5, 4, 3.5, 4.6), (3.5, 6, 3.5, 6.6)],
    "V": [(0, 0, 3.5, 10), (3.5, 10, 7, 0)],
    "H": [(0, 0, 0, 10), (7, 0, 7, 10), (0, 5, 7, 5)],
    "P": [(0, 10, 0, 0), (0, 0, 7, 0), (7, 0, 7, 5), (7, 5, 0, 5)],
    "Y": [(0, 0, 3.5, 5), (7, 0, 3.5, 5), (3.5, 5, 3.5, 10)],
    "O": [(0, 0, 7, 0), (7, 0, 7, 10), (7, 10, 0, 10), (0, 10, 0, 0)],
    "S": [(7, 0, 0, 0), (0, 0, 0, 5), (0, 5, 7, 5), (7, 5, 7, 10), (7, 10, 0, 10)],
    "+": [(3.5, 2, 3.5, 8), (0, 5, 7, 5)],
    "0": [(0, 0, 7, 0), (7, 0, 7, 10), (7, 10, 0, 10), (0, 10, 0, 0), (0, 10, 7, 0)],
    "1": [(3.5, 0, 3.5, 10), (1, 2, 3.5, 0)],
    "2": [(0, 0, 7, 0), (7, 0, 7, 5), (7, 5, 0, 5), (0, 5, 0, 10), (0, 10, 7, 10)],
    "3": [(0, 0, 7, 0), (7, 0, 7, 10), (7, 10, 0, 10), (0, 5, 5, 5)],
    "4": [(0, 0, 0, 5), (0, 5, 7, 5), (7, 0, 7, 10)],
    "5": [(7, 0, 0, 0), (0, 0, 0, 5), (0, 5, 7, 5), (7, 5, 7, 10), (7, 10, 0, 10)],
    "6": [(7, 0, 0, 0), (0, 0, 0, 10), (0, 10, 7, 10), (7, 10, 7, 5), (7, 5, 0, 5)],
    "7": [(0, 0, 7, 0), (7, 0, 3.5, 10)],
    "8": [(0, 0, 7, 0), (7, 0, 7, 10), (7, 10, 0, 10), (0, 10, 0, 0), (0, 5, 7, 5)],
    "9": [(7, 5, 0, 5), (0, 5, 0, 0), (0, 0, 7, 0), (7, 0, 7, 10), (7, 10, 0, 10)],
}

def draw_text(draw, text, x, y, scale, color, width, glow=True):
    """Vector-stroke text. x,y = top-left in px; scale = px per glyph unit."""
    cursor = x
    for ch in text:
        if ch == " ":
            cursor += 4 * scale
            continue
        strokes = GLYPHS.get(ch)
        if not strokes:
            cursor += 8 * scale
            continue
        for (x1, y1, x2, y2) in strokes:
            draw.line(
                [(cursor + x1 * scale, y + y1 * scale), (cursor + x2 * scale, y + y2 * scale)],
                fill=color, width=width)
        cursor += 9 * scale
    return cursor


# ------------------------------------------------------------------ *
# 1) Pickups sheet: 5 cells x 24px, completing the 30-resource dataset
# ------------------------------------------------------------------ *
def gen_pickups_sheet():
    img = Image.new("RGBA", (120, 24), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)

    def cell(i):
        x0 = i * 24
        d.rounded_rectangle([x0 + 1, 1, x0 + 22, 22], radius=3, fill=(0, 0, 0, 0))
        return x0

    # 0: ammo (gold crate + band)
    x = cell(0)
    d.rectangle([x + 5, 7, x + 19, 17], fill=(20, 26, 33, 255))
    d.rectangle([x + 5, 10, x + 19, 12], fill=GOLD + (200,))
    d.rectangle([x + 5, 7, x + 19, 17], outline=GOLD + (255,), width=1)
    d.line([x + 11, 7, x + 11, 17], fill=(160, 120, 40, 255), width=1)

    # 1: heart (red)
    x = cell(1)
    cx, cy = x + 12, 12
    d.polygon([(cx, 17), (cx - 6, 10), (cx - 6, 8), (cx - 3, 5), (cx, 8), (cx + 3, 5), (cx + 6, 8), (cx + 6, 10)],
              fill=RED + (235,))
    d.line([(cx - 4, 8), (cx - 2, 10)], fill=(255, 200, 210, 200), width=1)

    # 2: shield (cyan ring + core)
    x = cell(2)
    cx, cy = x + 12, 12
    d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], outline=CYAN + (255,), width=2)
    d.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=CYAN + (140,))

    # 3: coin (gold disc + rim)
    x = cell(3)
    cx, cy = x + 12, 12
    d.ellipse([cx - 7, cy - 7, cx + 7, cy + 7], outline=GOLD + (255,), width=2)
    d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], outline=GOLD + (120,), width=1)
    d.line([(cx - 2, cy), (cx + 2, cy)], fill=GOLD + (200,), width=1)

    # 4: grapple (cyan hook)
    x = cell(4)
    cx, cy = x + 12, 12
    d.line([(cx + 4, 5), (cx + 4, 14)], fill=CYAN + (255,), width=2)
    d.arc([cx - 2, 9, cx + 4, 17], start=200, end=20, fill=CYAN + (255,), width=2)
    d.line([(cx - 2, 13), (cx - 5, 16)], fill=CYAN + (255,), width=2)
    d.ellipse([(cx + 3, 3), (cx + 6, 6)], outline=GRAY + (255,), width=1)

    img.save(ROOT / "animation/frames/sheet_pickups.png")
    print("wrote animation/frames/sheet_pickups.png (120x24, 5 frames)")


# ------------------------------------------------------------------ *
# 2) Title logo (transparent PNG, vector strokes + glow)
# ------------------------------------------------------------------ *
def gen_logo():
    W, H = 960, 256
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    base = ImageDraw.Draw(img)
    # draw_text advances 9 units per glyph and the last glyph is 7 units wide.
    # scale 11 fits FAULTLINE (79 units = 869 px) inside 960 px with margins.
    scale = 11

    def center_w(text, s):
        return len(text) * 9 * s - 2 * s

    # FAULTLINE
    text = "FAULTLINE"
    tw = center_w(text, scale)
    x = (W - tw) / 2
    y = 26
    draw_text(base, text, x, y, scale, (240, 252, 255, 255), 6)
    # REMADE
    text2 = "REMADE"
    s2 = scale * 0.62
    tw2 = center_w(text2, s2)
    x2 = (W - tw2) / 2
    y2 = y + 10 * scale + 24
    draw_text(base, text2, x2, y2, s2, CYAN + (255,), 4)
    # guard: both lines and the crack must stay inside the canvas
    bottom = y2 + 10 * s2
    if x < 12 or x + tw > W - 12 or y < 12 or bottom > H - 12:
        raise ValueError(f"logo text does not fit: x={x:.1f} tw={tw:.1f} bottom={bottom:.1f}")
    # fault crack through the mark
    crack = [
        (x - 22, y + 10),
        (x + tw * 0.18, y + 38),
        (x + tw * 0.32, y + 26),
        (x + tw * 0.50, y + 56),
        (x + tw * 0.66, y + 34),
        (x + tw * 0.82, y + 60),
        (x + tw + 22, y + 44),
    ]
    base.line(crack, fill=(77, 247, 255, 90), width=3)

    # glow pass
    glow = img.filter(ImageFilter.GaussianBlur(7))
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.alpha_composite(glow)
    out.alpha_composite(img)
    out.save(ROOT / "assets/textures/title_logo.png")
    print(f"wrote assets/textures/title_logo.png ({W}x{H})")


# ------------------------------------------------------------------ *
# 3) Cover art (1280x720)
# ------------------------------------------------------------------ *
def gen_cover():
    W, H = 1280, 720
    img = Image.new("RGB", (W, H), INK)
    d = ImageDraw.Draw(img, "RGBA")

    # sky gradient
    for y in range(H):
        t = y / H
        c = (int(4 + 6 * t), int(10 + 14 * t), int(16 + 26 * t))
        d.line([(0, y), (W, y)], fill=c)

    # moon
    d.ellipse([1050, 60, 1120, 130], fill=(190, 220, 235, 60))

    # skyline bands (far -> near)
    import random as _r  # local, deterministic seed
    rng = _r.Random(20261230)
    for band, base_y in [(3, 430), (2, 470), (1, 520)]:
        x = -40
        while x < W + 40:
            bw = 60 + rng.randint(0, 110)
            bh = 90 + rng.randint(0, 200) + (3 - band) * 60
            top = base_y - bh
            shade = 8 + (3 - band) * 7
            d.rectangle([x, top, x + bw, H], fill=(shade, shade + 6, shade + 12))
            # lit windows
            for wy in range(int(top) + 10, base_y - 8, 16):
                for wx in range(int(x) + 6, int(x + bw) - 6, 12):
                    if rng.random() < 0.10:
                        warm = rng.random() < 0.75
                        col = (255, 209, 102, 70) if warm else (77, 247, 255, 60)
                        d.rectangle([wx, wy, wx + 4, wy + 6], fill=col)
            # red antenna beacons
            if rng.random() < 0.22:
                ax = x + bw // 2
                d.line([(ax, top), (ax, top - 26)], fill=(60, 70, 80), width=2)
                d.ellipse([ax - 2, top - 30, ax + 2, top - 26], fill=(255, 45, 85, 220))
            x += bw + rng.randint(8, 30)

    # rooftop platform the actors stand on
    d.rectangle([0, 520, W, H], fill=(9, 15, 22))
    d.line([(0, 520), (W, 520)], fill=(48, 57, 66), width=3)
    d.line([(0, 521), (W, 521)], fill=(77, 247, 255, 70), width=1)

    # rain
    for i in range(700):
        rx = rng.randint(0, W)
        ry = rng.randint(0, H)
        ln = rng.randint(8, 18)
        d.line([(rx, ry), (rx - 3, ry + ln)], fill=(140, 190, 220, 26), width=1)

    # --- the hero (cyan runner) mid-wall-jump ---
    def stickman(x, y, color, wgt, pose):
        (hip, chest, head, alu, all_, aru, arl, llu, lll, lru, lrl) = pose
        d.line([chest, head], fill=color, width=wgt)
        d.line([hip, chest], fill=color, width=wgt)
        d.line([chest, alu], fill=color, width=int(wgt * 0.9))
        d.line([alu, all_], fill=color, width=int(wgt * 0.8))
        d.line([chest, aru], fill=color, width=int(wgt * 0.9))
        d.line([aru, arl], fill=color, width=int(wgt * 0.8))
        d.line([hip, llu], fill=color, width=wgt)
        d.line([llu, lll], fill=color, width=int(wgt * 0.85))
        d.line([hip, lru], fill=color, width=wgt)
        d.line([lru, lrl], fill=color, width=int(wgt * 0.85))
        d.ellipse([head[0] - 9, head[1] - 9, head[0] + 9, head[1] + 9], fill=color)

    hero_x, hero_y = 400, 518
    hero_pose = (
        (hero_x, hero_y - 42),          # hip
        (hero_x - 4, hero_y - 76),      # chest
        (hero_x - 8, hero_y - 96),      # head
        (hero_x + 18, hero_y - 60), (hero_x + 44, hero_y - 44),    # left arm reaching
        (hero_x - 26, hero_y - 58), (hero_x - 52, hero_y - 78),    # right arm back
        (hero_x + 20, hero_y - 14), (hero_x + 34, hero_y + 24),    # left leg kick
        (hero_x - 22, hero_y - 12), (hero_x - 48, hero_y + 10),    # right leg tucked
    )
    stickman(hero_x, hero_y, CYAN + (255,), 7, hero_pose)
    # hero weapon line
    d.line([(hero_x + 44, hero_y - 44), (hero_x + 84, hero_y - 56)], fill=(210, 235, 245, 255), width=4)

    # --- the twin (red) opposing ---
    twin_x, twin_y = 880, 518
    twin_pose = (
        (twin_x, twin_y - 42), (twin_x + 4, twin_y - 76), (twin_x + 8, twin_y - 96),
        (twin_x - 24, twin_y - 62), (twin_x - 48, twin_y - 40),
        (twin_x + 26, twin_y - 58), (twin_x + 52, twin_y - 42),
        (twin_x - 20, twin_y - 14), (twin_x - 34, twin_y + 26),
        (twin_x + 22, twin_y - 12), (twin_x + 46, twin_y + 14),
    )
    stickman(twin_x, twin_y, RED + (255,), 7, twin_pose)

    # lightning bolt between them
    bolt = [(640, 0), (616, 120), (648, 150), (620, 300), (656, 330), (636, 470)]
    d.line(bolt, fill=(200, 230, 255, 120), width=3)

    # title block
    draw_text(d, "FAULTLINE", 232, 84, 13, (240, 252, 255), 8)
    draw_text(d, "REMADE", 462, 236, 7.4, CYAN, 5)
    draw_text(d, "2.0.0", 874, 258, 4.6, GOLD, 3)

    # badges
    d.rounded_rectangle([232, 330, 420, 366], radius=6, outline=GOLD + (200,), width=2)
    draw_text(d, "TEEN", 250, 338, 2.8, GOLD, 3)
    d.rounded_rectangle([440, 330, 648, 366], radius=6, outline=CYAN + (170,), width=2)
    draw_text(d, "HTML5 + PYTHON", 447, 341, 1.7, CYAN, 2)

    # glow pass
    glow = img.filter(ImageFilter.GaussianBlur(4)).convert("RGBA")
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.alpha_composite(glow.point(lambda p: p // 3))
    out.alpha_composite(img.convert("RGBA"))
    out.convert("RGB").save(ROOT / "assets/textures/cover.png")
    print("wrote assets/textures/cover.png (1280x720)")


# ------------------------------------------------------------------ *
# 4) Icon (64x64)
# ------------------------------------------------------------------ *
def gen_icon():
    S = 64
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([1, 1, S - 2, S - 2], radius=12, fill=INK + (255,), outline=GRAY, width=2)
    # fault crack mark
    d.line([(14, 20), (30, 30), (24, 40), (44, 50)], fill=CYAN + (255,), width=3)
    # tiny runner
    hx, hy = 44, 44
    d.line([(hx, hy - 18), (hx + 2, hy - 6)], fill=CYAN + (255,), width=3)
    d.ellipse([hx - 3, hy - 27, hx + 5, hy - 19], fill=CYAN + (255,))
    d.line([(hx, hy - 4), (hx - 6, hy + 8)], fill=CYAN + (220,), width=2)
    d.line([(hx, hy - 4), (hx + 7, hy + 7)], fill=CYAN + (220,), width=2)
    img.save(ROOT / "assets/textures/icon.png")
    print("wrote assets/textures/icon.png (64x64)")


def main():
    gen_pickups_sheet()
    gen_logo()
    gen_cover()
    gen_icon()
    print("all assets generated deterministically")


if __name__ == "__main__":
    main()
