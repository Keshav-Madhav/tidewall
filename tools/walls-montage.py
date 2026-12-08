#!/usr/bin/env python3
"""The README's picture of every wall (docs/themes.jpg): the app's own gallery thumbnails (themes/ui/thumbs, made by
tools/thumbs.sh), five to a row, each named underneath, in the README table's order.
usage: tools/walls-montage.py            (needs Pillow; run from anywhere)"""
import os
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WALLS = [('railway', 'Model Railway'), ('garden', 'Garden Plan'), ('estate', 'Marauders'), ('gallery', 'Gallery'), ('inkmap', 'Ink Map'),
         ('celestial', 'Celestial Atlas'), ('courtyard', 'Courtyard'), ('snow', 'Snowfall'), ('lava', 'Lava Lamp'), ('wind', 'Wind Map'),
         ('reef', 'Koi Reef'), ('tunnel', 'Wind Tunnel'), ('meadow', 'Meadow'), ('beach', 'Beach'), ('circuit', 'Circuit Board'), ('marble', 'Marble Run'), ('moon', 'Moon Surface')]
PER_ROW, TW, TH, GAP, M, ROW = 5, 400, 250, 18, 18, 302
BG, INK = (246, 246, 244), (38, 38, 42)

def font(size):
    for path in ('/System/Library/Fonts/SFNS.ttf', '/System/Library/Fonts/Helvetica.ttc'):
        if os.path.exists(path): return ImageFont.truetype(path, size)
    return ImageFont.load_default()

rows = [WALLS[i:i + PER_ROW] for i in range(0, len(WALLS), PER_ROW)]
W = 2 * M + PER_ROW * TW + (PER_ROW - 1) * GAP
H = M + len(rows) * ROW + 4
img = Image.new('RGB', (W, H), BG); d = ImageDraw.Draw(img); f = font(22)
S = 3                                                      # rounded corners drawn 3x and reduced, for smooth edges
mask = Image.new('L', (TW * S, TH * S), 0); ImageDraw.Draw(mask).rounded_rectangle((0, 0, TW * S - 1, TH * S - 1), 12 * S, fill=255)
mask = mask.resize((TW, TH), Image.LANCZOS)
for r, row in enumerate(rows):
    x0 = (W - (len(row) * TW + (len(row) - 1) * GAP)) // 2
    for c, (wid, name) in enumerate(row):
        x, y = x0 + c * (TW + GAP), M + r * ROW
        tile = Image.open(os.path.join(ROOT, 'themes', 'ui', 'thumbs', wid + '.jpg')).convert('RGB').resize((TW, TH), Image.LANCZOS)
        img.paste(tile, (x, y), mask)
        d.text((x + 4, y + TH + 11), name, font=f, fill=INK)
out = os.path.join(ROOT, 'docs', 'themes.jpg')
img.save(out, quality=86, optimize=True, progressive=True)
print('wrote', out, img.size)
