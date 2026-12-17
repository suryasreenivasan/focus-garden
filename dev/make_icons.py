"""Draws the Focus Garden toolbar icons (a sprout in a pot on a rounded tile).

Run from the repo root:  python dev/make_icons.py
Needs Pillow (pip install pillow). Output: icons/icon-{16,32,48,128}.png
"""
from pathlib import Path
from PIL import Image, ImageDraw

S = 1024  # draw big, then shrink for smooth edges
OUT = Path(__file__).resolve().parent.parent / "icons"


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
    d.rounded_rectangle([40, 40, S - 40, S - 40], radius=220, fill="#2f6b3a")
    d.ellipse([140, 120, S - 140, S - 260], fill="#3f8a4c")  # soft sun glow
    # stem
    d.line([(512, 700), (512, 400)], fill="#dcebd5", width=46)
    img = Image.alpha_composite(img, leaf(d, 512, 470, 270, 95, -35, "#bfe3b0"))
    img = Image.alpha_composite(img, leaf(d, 512, 560, 250, 90, -145, "#e6f4dc"))
    d = ImageDraw.Draw(img)
    # pot
    d.rounded_rectangle([290, 640, 734, 720], radius=24, fill="#d98a63")
    d.polygon([(320, 712), (704, 712), (660, 900), (364, 900)], fill="#c8714a")
    return img


def main():
    OUT.mkdir(exist_ok=True)
    big = draw()
    for size in (16, 32, 48, 128):
        big.resize((size, size), Image.LANCZOS).save(OUT / f"icon-{size}.png")
    big.resize((512, 512), Image.LANCZOS).save(OUT.parent / "docs" / "logo.png")
    print("icons written to", OUT)


if __name__ == "__main__":
    main()
