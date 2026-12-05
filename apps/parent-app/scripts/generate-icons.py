#!/usr/bin/env python3
"""Generate SeniorHelper PWA / app icons from the existing white 'S' mark.

Source of truth: assets/notification-icon.png (white bold S, transparent).
The S is re-rendered as text with DejaVu Sans Bold (the same grotesque
bold shape) so the large sizes stay crisp instead of upscaling a 96px
raster. Background is the flagship dark-theme page color #080D18
(theme.ts darkColors.background) — full-bleed squares, as required for
maskable icons and native app icons (the OS applies its own mask).
Glyph height is ~64% of the canvas so it stays inside the maskable
safe zone (center 80%).

Outputs (run from apps/parent-app):
  assets/icon.png            1024x1024  (app.json "icon", native + EAS)
  assets/favicon.png         48x48      (app.json web.favicon)
  public/icon-192.png        192x192    (manifest, purpose "any")
  public/icon-512.png        512x512    (manifest, "any" + "maskable")
  public/apple-touch-icon.png 180x180   (iOS home-screen icon)
"""
import os
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (8, 13, 24, 255)  # #080D18 — dark theme background
FG = (255, 255, 255, 255)
FONT_PATH = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"

TARGETS = [
    ("assets/icon.png", 1024, 0.64),
    ("assets/favicon.png", 48, 0.72),
    ("public/icon-192.png", 192, 0.64),
    ("public/icon-512.png", 512, 0.64),
    ("public/apple-touch-icon.png", 180, 0.64),
]


def render(size: int, glyph_frac: float) -> Image.Image:
    img = Image.new("RGBA", (size, size), BG)
    draw = ImageDraw.Draw(img)
    # Binary-search the font size whose "S" bbox height matches the target.
    target_h = size * glyph_frac
    lo, hi = 1, size * 2
    font = None
    for _ in range(24):
        mid = (lo + hi) // 2
        font = ImageFont.truetype(FONT_PATH, mid)
        bbox = draw.textbbox((0, 0), "S", font=font)
        h = bbox[3] - bbox[1]
        if h < target_h:
            lo = mid
        else:
            hi = mid
    assert font is not None
    bbox = draw.textbbox((0, 0), "S", font=font)
    w, h = bbox[2] - bbox[0], bbox[3] - bbox[1]
    draw.text(((size - w) / 2 - bbox[0], (size - h) / 2 - bbox[1]), "S",
              font=font, fill=FG)
    return img


def main() -> None:
    for rel, size, frac in TARGETS:
        path = os.path.join(HERE, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        render(size, frac).save(path, "PNG")
        print(f"wrote {rel} ({size}x{size})")


if __name__ == "__main__":
    main()
