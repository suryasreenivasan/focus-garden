"""Draws the Focus Garden toolbar icons (a sprout in a pot on a rounded tile).

Run from the repo root:  python dev/make_icons.py
Needs Pillow (pip install pillow). Output: icons/icon-{16,32,48,128}.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

S = 1024  # draw big, then shrink for smooth edges
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "extension" / "icons"


def leaf(d, cx, cy, w, h, angle, fill):
    """Draw a pointed leaf as a rotated lens shape."""
    layer = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    # lens = intersection of two circles, approximated by a polygon
    import math
    pts = []
    n = 60
    for i in range(n + 1):
        t = math.pi * i / n
        pts.append((w * (i / n), -h * math.sin(t)))
    for i in range(n + 1):
        t = math.pi * i / n
        pts.append((w * (1 - i / n), h * math.sin(t)))
    a = math.radians(angle)
    rot = [(cx + x * math.cos(a) - y * math.sin(a), cy + x * math.sin(a) + y * math.cos(a)) for x, y in pts]
    ld.polygon(rot, fill=fill)
    return layer


def draw():
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([40, 40, S - 40, S - 40], radius=230, fill="#ffe3ea", outline="#5a3f33", width=26)
    d.ellipse([150, 110, S - 150, S - 290], fill="#fff6ec")  # soft glow
    # stem
    d.line([(512, 640), (512, 380)], fill="#5a3f33", width=70)
    d.line([(512, 640), (512, 380)], fill="#6cbf6a", width=40)
    img = Image.alpha_composite(img, leaf(d, 512, 450, 280, 110, -35, "#5a3f33"))
    img = Image.alpha_composite(img, leaf(d, 512, 450, 250, 92, -35, "#8fd48a"))
    img = Image.alpha_composite(img, leaf(d, 512, 520, 260, 104, -145, "#5a3f33"))
    img = Image.alpha_composite(img, leaf(d, 512, 520, 232, 88, -145, "#74c472"))
    d = ImageDraw.Draw(img)
    # pot with a face
    d.polygon([(300, 640), (724, 640), (672, 900), (352, 900)], fill="#f3a683", outline="#5a3f33", width=24)
    d.rounded_rectangle([262, 590, 762, 690], radius=50, fill="#e88f6c", outline="#5a3f33", width=24)
    d.ellipse([408, 742, 448, 782], fill="#5a3f33")
    d.ellipse([576, 742, 616, 782], fill="#5a3f33")
    d.arc([474, 760, 550, 820], start=20, end=160, fill="#5a3f33", width=16)
    d.ellipse([350, 790, 410, 822], fill="#f590a6")
    d.ellipse([614, 790, 674, 822], fill="#f590a6")
    return img


def main():
    OUT.mkdir(exist_ok=True)
    big = draw()
    for size in (16, 32, 48, 128):
        big.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    big.resize((512, 512), Image.LANCZOS).save(ROOT / "docs" / "logo.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
