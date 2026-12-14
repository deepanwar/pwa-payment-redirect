"""Generate the PWA icons (plain PNGs) into public/. Run: npm run icons"""
from pathlib import Path
from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / "public"
BG, FG = (15, 82, 186), (255, 255, 255)


def icon(size: int, maskable: bool = False) -> Image.Image:
    img = Image.new("RGB", (size, size), BG)
    d = ImageDraw.Draw(img)
    pad = size * (0.30 if maskable else 0.20)  # maskable keeps art in the safe zone
    w = size - 2 * pad
    # a simple "card" glyph with an arrow → "pay"
    d.rounded_rectangle([pad, pad + w * 0.15, pad + w, pad + w * 0.85], radius=w * 0.1, outline=FG, width=max(2, int(size * 0.03)))
    d.rectangle([pad, pad + w * 0.32, pad + w, pad + w * 0.42], fill=FG)
    cx, cy, a = pad + w * 0.72, pad + w * 0.64, w * 0.1
    d.polygon([(cx - a, cy - a), (cx + a, cy), (cx - a, cy + a)], fill=FG)
    return img


for name, size, mask in [
    ("pwa-192x192.png", 192, False),
    ("pwa-512x512.png", 512, False),
    ("maskable-512x512.png", 512, True),
    ("apple-touch-icon.png", 180, False),
]:
    icon(size, mask).save(OUT / name)
    print("wrote", OUT / name)
